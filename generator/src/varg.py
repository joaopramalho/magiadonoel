"""Varg Sync v2. Upload directly, never send the API token to media hosts."""
import math
import re
import time

import httpx

from .config import Review, Settings


def credits(value):
    if type(value) not in (int, float) or not math.isfinite(value) or value < 0:
        raise Review("varg_credits")
    return value


class Varg:
    base = "https://api.varg.ai/v2"

    def __init__(self, cfg, http, ledger=None):
        self.cfg = cfg
        self.http = http
        self.ledger = ledger

    def api(self, method, path, **kwargs):
        if self.ledger:
            self.ledger.guard()
            self.ledger.extra += 1
        token = self.cfg.varg_api_key.get_secret_value().strip()
        if not token:
            raise Review("varg_key")
        headers = {"Authorization": "Bearer " + token, **kwargs.pop("headers", {})}
        res = self.http.request(method, self.base + path, headers=headers,
                                follow_redirects=False, **kwargs)
        if res.status_code in (401, 403):
            raise Review("varg_key")
        if res.status_code == 402:
            raise Review("varg_balance")
        return res.raise_for_status().json()

    def balance(self):
        return credits(self.api("GET", "/billing/balance")["available"])

    def media(self, raw):
        url = httpx.URL(raw)
        hosts = {h.strip().lower() for h in self.cfg.varg_download_hosts.split(",")}
        if (url.scheme != "https" or not url.host or url.host not in hosts
                or url.userinfo or url.port):
            raise Review("download_host")
        return str(url)

    def upload(self, path, mime):
        with path.open("rb") as stream:
            result = self.api("POST", "/files", content=stream, headers={
                "Content-Type": mime, "Content-Length": str(path.stat().st_size)})
        return {"url": self.media(result["url"])}

    def quote(self, video, audio):
        payload = {"model": "sync_v2", "prompt": "talking head, natural lip sync",
                   "files": [self.upload(video, "video/mp4"), self.upload(audio, "audio/wav")]}
        # Varg SDK examples/api/05-estimate-cost.mjs, single-item batch.
        item = {"tool": "video", "model": payload["model"],
                "params": {"prompt": payload["prompt"], "files": payload["files"]}}
        try:
            result = self.api("POST", "/estimate", json={"items": [item]})
        except ValueError as exc:
            raise Review("varg_quote_format") from exc
        items = result.get("items") if isinstance(result, dict) else None
        if not isinstance(items, list) or len(items) != 1 or not isinstance(items[0], dict):
            raise Review("varg_quote_format")
        priced = items[0]
        if (priced.get("valid", True) is not True or priced.get("model") != payload["model"]
                or priced.get("capability", "video") != "video"):
            raise Review("varg_quote_invalid")
        total = credits(result.get("total_credits"))
        if total == 0 or total != credits(priced.get("credits")):
            raise Review("varg_quote_invalid")
        return payload, total

    def create(self, video, audio, key):
        self.cfg.check_paid()
        if self.cfg.mock or not self.cfg.enable_lipsync or self.cfg.lipsync_provider != "varg":
            raise Review("paid_disabled")
        payload, cost = self.quote(video, audio)
        if cost > self.cfg.varg_max_credits:
            raise Review("varg_budget")
        if self.balance() < cost:
            raise Review("varg_balance")
        return self.api("POST", "/tools/video/call", json=payload)["id"]

    def download(self, external_id, dest):
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", external_id):
            raise Review("sync_id")
        deadline = time.monotonic() + self.cfg.sync_timeout
        while time.monotonic() < deadline:
            job = self.api("GET", "/jobs/" + external_id)
            if job["status"] == "completed":
                break
            if job["status"] in ("failed", "cancelled", "canceled"):
                raise Review("sync_failed")
            time.sleep(4)
        else:
            raise TimeoutError("sync_timeout")
        url = self.media(job["output"]["outputs"][0]["url"])
        if self.ledger:
            self.ledger.guard()
        with self.http.stream("GET", url, follow_redirects=False) as response:
            response.raise_for_status()
            with dest.open("wb") as out:
                for chunk in response.iter_bytes(65536):
                    if out.tell() + len(chunk) > self.cfg.max_video_mb * 1_000_000:
                        raise Review("size")
                    out.write(chunk)


def preview():
    from .config import ASSETS
    cfg = Settings()
    with httpx.Client(timeout=90) as http:
        client = Varg(cfg, http)
        print("Saldo disponível em créditos:", client.balance())
        _, cost = client.quote(ASSETS / "scenes/intro.mp4", ASSETS / "audio/Intro-8s.wav")
        print("Estimativa em créditos:", cost, "| Limite configurado:", cfg.varg_max_credits)


if __name__ == "__main__":
    try:
        preview()
    except Review as e:
        raise SystemExit(str(e)) from None
    except httpx.HTTPStatusError as e:
        raise SystemExit(f"Varg HTTP {e.response.status_code}") from None
    except Exception as e:
        raise SystemExit("Varg: " + type(e).__name__) from None
