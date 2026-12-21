import io
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

from src.cli import doctor
from src.config import Review, Settings


class DoctorTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.cfg = Settings(
            _env_file=None, generation_mode="local", allow_paid_api_calls=True,
            generator_token="private-token", lipsync_provider="varg",
            varg_api_key="private-varg", elevenlabs_api_key="private-voice",
            elevenlabs_voice_id="voice", max_cost_per_order_usd=1,
            max_daily_cost_usd=2, usd_per_1000_chars=0.1, brl_per_usd=5,
            state=Path(tmp.name),
        )

    def test_local_ignores_worker_and_lists_all_errors(self):
        self.cfg.max_daily_cost_usd = self.cfg.brl_per_usd = 0
        output = io.StringIO()
        with (
            redirect_stdout(output), patch("src.cli.client") as worker,
            patch("src.cli.run", return_value=b" ass libx264 aac "),
            patch("src.cli.probe", return_value={"format": {"duration": 8}}),
            patch("src.cli.duration", return_value=1),
            patch("src.cli.httpx.head") as head,
        ):
            head.return_value.status_code = 200
            with self.assertRaisesRegex(Review, "doctor"):
                doctor(self.cfg)
            worker.assert_not_called()
        self.assertIn("FALHA MAX_DAILY_COST_USD", output.getvalue())
        self.assertIn("FALHA BRL_PER_USD", output.getvalue())
        self.assertNotIn("private-", output.getvalue())
        with self.assertRaisesRegex(Review, "budget"):
            self.cfg.check_paid()

    def test_provider_specific_checks(self):
        self.cfg.check_paid()
        self.cfg.enable_lipsync = True
        self.cfg.lipsync_provider = "sync"
        self.cfg.usd_per_sync_second = 0
        self.assertIn("USD_PER_SYNC_SECOND", str(self.cfg.paid_issues()))
        self.cfg.elevenlabs_voice_id = "bad id"
        with self.assertRaisesRegex(Review, "paid_disabled"):
            self.cfg.check_paid()

    def test_old_varg_env_uses_original_scene(self):
        from src.config import Order
        from src.pipeline import generate
        from src.render import SCENES

        self.assertFalse(self.cfg.enable_lipsync)
        order = Order(order_id="example", child_name="Miguel", child_age=6)

        def render(cfg, order, tmp, intro, captions, tracks):
            self.assertEqual(intro, SCENES / "intro.mp4")
            self.assertIn(0, tracks)
            result = tmp / "final.mp4"
            result.write_bytes(b"video")
            return result

        with (
            patch("src.pipeline.httpx.Client"),
            patch("src.pipeline.Varg") as varg,
            patch("src.pipeline.Sync") as sync,
            patch("src.pipeline.ElevenLabs.generate", return_value=(b"audio", {})),
            patch("src.pipeline.duration", return_value=5),
            patch("src.pipeline.fit_audio", return_value=1),
            patch("src.pipeline.render", side_effect=render),
        ):
            _, stats = generate(self.cfg, order)
            varg.assert_not_called()
            sync.assert_not_called()
            self.assertEqual(stats["seconds"], 0)
            self.assertEqual(stats["calls"], 3)
            self.assertEqual(stats["misses"], 3)
            _, cached = generate(self.cfg, order)
            self.assertEqual(cached["hits"], 3)
