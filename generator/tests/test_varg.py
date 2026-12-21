import json
import tempfile
import unittest
from pathlib import Path

import httpx

from src.config import Review, Settings
from src.storage import Ledger
from src.varg import Varg


class VargTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        (root / "cache").mkdir()
        self.sample = root / "input"
        self.sample.write_bytes(b"sample")
        self.cfg = Settings(_env_file=None, state=root, generation_mode="local",
                            enable_lipsync=True, lipsync_provider="varg", varg_api_key="test", varg_max_credits=50,
                            allow_paid_api_calls=True, elevenlabs_voice_id="voice",
                            elevenlabs_api_key="test", max_daily_cost_usd=1,
                            max_cost_per_order_usd=0.6, usd_per_1000_chars=0.08, brl_per_usd=5)
        self.log = []
        self.quote = {"total_credits": 50, "total_usd": 0.50, "items": [
            {"model": "sync_v2", "capability": "video", "credits": 50, "valid": True}
        ]}
        self.balance = 200
        self.url = "https://s3.varg.ai/o/out.mp4"
        http = httpx.Client(transport=httpx.MockTransport(self.respond))
        self.addCleanup(http.close)
        self.client = Varg(self.cfg, http)

    def respond(self, r):
        p = r.url.path
        self.log.append(p)
        if r.url.host != "api.varg.ai":
            self.assertNotIn("Authorization", r.headers)
            return httpx.Response(200, content=b"video")
        self.assertEqual(r.headers["Authorization"], "Bearer test")
        if p == "/v2/files":
            self.assertEqual(r.content, b"sample")
            data = {"url": "https://s3.varg.ai/o/input"}
        elif p == "/v2/estimate":
            item, = json.loads(r.content)["items"]
            self.assertEqual(item["tool"], "video")
            self.payload = {"model": item["model"], **item["params"]}
            self.assertEqual(self.payload["model"], "sync_v2")
            self.assertEqual(len(self.payload["files"]), 2)
            data = self.quote
        elif p == "/v2/billing/balance":
            data = {"available": self.balance}
        elif p == "/v2/tools/video/call":
            self.assertEqual(json.loads(r.content), self.payload)
            data = {"id": "job_123"}
        elif p == "/v2/jobs/job_123":
            data = {"status": "completed", "output": {"outputs": [{"url": self.url}]}}
        else:
            self.fail(p)
        return httpx.Response(200, json=data)

    def create(self):
        return self.client.create(self.sample, self.sample, "key")

    def test_generation(self):
        out = self.sample.with_suffix(".mp4")
        self.client.download(self.create(), out)
        self.assertEqual(out.read_bytes(), b"video")

    def test_denied(self):
        self.cfg.allow_paid_api_calls = False
        with self.assertRaises(Review):
            self.create()
        self.assertFalse(self.log)

    def test_budget(self):
        self.quote["total_credits"] = self.quote["items"][0]["credits"] = 51
        with self.assertRaisesRegex(Review, "varg_budget"):
            self.create()
        self.assertNotIn("/v2/tools/video/call", self.log)

    def test_unpriced_or_inconsistent(self):
        for bad in ({"valid": False, "credits": 0}, {"credits": 0},
                    {"credits": 49}, {"model": "other"}, {"credits": True}):
            self.quote["items"][0] = {"model": "sync_v2", **bad}
            self.quote["total_credits"] = 0 if bad.get("credits") == 0 else 50
            with self.assertRaises(Review):
                self.create()
        self.assertNotIn("/v2/tools/video/call", self.log)

    def test_unknown_format(self):
        for self.quote in ({}, None, {"credits": 50}, {"items": []}):
            with self.assertRaisesRegex(Review, "varg_quote_format"):
                self.create()
        self.assertNotIn("/v2/tools/video/call", self.log)

    def test_quote_only(self):
        _, cost = self.client.quote(self.sample, self.sample)
        self.assertEqual(cost, 50)
        self.assertEqual(self.log, ["/v2/files", "/v2/files", "/v2/estimate"])

    def test_no_balance(self):
        self.balance = 49
        with self.assertRaisesRegex(Review, "varg_balance"):
            self.create()
        self.assertNotIn("/v2/tools/video/call", self.log)

    def test_external_host(self):
        self.url = "https://invalid.example/out"
        with self.assertRaisesRegex(Review, "download_host"):
            self.client.download("job_123", self.sample)

    def test_release_before_submission(self):
        ledger = Ledger(self.cfg, "test")
        self.addCleanup(ledger.db.close)
        row, _ = ledger.reserve("intro", seconds=8)
        ledger.release_unsubmitted(row)
        self.assertEqual(ledger.stats()["usd"], 0)
        row, _ = ledger.reserve("intro", seconds=8)
        ledger.set(row, "started", "job_123")
        ledger.release_unsubmitted(row)
        self.assertEqual(ledger.stats()["usd"], 0.5)

    def test_resume(self):
        ledger = Ledger(self.cfg, "test")
        self.addCleanup(ledger.db.close)
        row, _ = ledger.reserve("intro", seconds=8)
        ledger.set(row, "started", "job_123")
        self.assertEqual(ledger.reserve("intro", seconds=8), (row, "job_123"))
        self.assertEqual(ledger.stats()["usd"], 0.5)
        with self.assertRaisesRegex(Review, "budget"):
            ledger.reserve("other", seconds=8)
