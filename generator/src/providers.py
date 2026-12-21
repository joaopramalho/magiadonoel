"""Provider boundaries. Only a budget reservation may authorize a paid POST."""

import base64
import ctypes as ct
import re
import time
import wave
from pathlib import Path
from typing import Protocol

import httpx

from .config import Review


class LipSync(Protocol):
    def create(self, video: Path, audio: Path, key: str) -> str: ...
    def download(self, external_id: str, dest: Path) -> None: ...


class ElevenLabs:
    def __init__(self, cfg, http):
        self.cfg = cfg
        self.http = http

    def generate(self, text):
        s = self.cfg
        s.check_paid()
        if s.mock:
            raise Review("paid_disabled")
        response = self.http.post(
            f"https://api.elevenlabs.io/v1/text-to-speech/{s.elevenlabs_voice_id}/with-timestamps",
            headers={"xi-api-key": s.elevenlabs_api_key.get_secret_value()},
            params={"output_format": s.output_format},
            json={
                "text": text,
                "model_id": s.elevenlabs_model_id,
                "language_code": s.language,
                "voice_settings": {
                    "stability": s.stability,
                    "similarity_boost": s.similarity,
                    "style": s.style,
                    "speed": s.speed,
                },
            },
        )
        data = response.raise_for_status().json()
        return base64.b64decode(data["audio_base64"], validate=True), data.get(
            "alignment"
        ) or {}


class Sync:
    base = "https://api.sync.so/v2"

    def __init__(self, cfg, http, ledger=None):
        self.cfg = cfg
        self.http = http
        self.ledger = ledger
        self.headers = {"x-api-key": cfg.sync_api_key.get_secret_value()}

    def create(self, video, audio, key):
        self.cfg.check_paid()
        if self.cfg.mock or not self.cfg.enable_lipsync:
            raise Review("paid_disabled")
        with video.open("rb") as v, audio.open("rb") as a:
            r = self.http.post(
                self.base + "/generate",
                headers={**self.headers, "Idempotency-Key": key},
                data={"model": self.cfg.sync_model},
                files={
                    "video": ("source.mp4", v, "video/mp4"),
                    "audio": ("voice.wav", a, "audio/wav"),
                },
            )
        return r.raise_for_status().json()["id"]

    def count_get(self):
        if self.ledger:
            self.ledger.guard()
            self.ledger.extra += 1

    def download(self, external_id, dest):
        if not re.fullmatch("[a-zA-Z0-9_-]{1,128}", external_id):
            raise Review("sync_id")
        until = time.monotonic() + self.cfg.sync_timeout
        while time.monotonic() < until:
            self.count_get()
            status = (
                self.http.get(
                    f"{self.base}/generate/{external_id}", headers=self.headers
                )
                .raise_for_status()
                .json()["status"]
            )
            if status == "COMPLETED":
                break
            if status not in ("PROCESSING", "PENDING"):
                raise Review("sync_failed")
            time.sleep(5)
        else:
            raise TimeoutError("sync_timeout")
        self.count_get()
        url = httpx.URL(
            self.http.get(
                f"{self.base}/generations/{external_id}/download", headers=self.headers
            )
            .raise_for_status()
            .text.strip()
        )
        if (
            url.scheme != "https"
            or url.host not in self.cfg.sync_download_hosts.split(",")
            or url.userinfo
            or url.port
        ):
            raise Review("download_host")
        self.count_get()
        with (
            self.http.stream("GET", url, follow_redirects=False) as r,
            dest.open("wb") as out,
        ):
            r.raise_for_status()
            for data in r.iter_bytes(65536):
                if out.tell() + len(data) > 95000000:
                    raise Review("size")
                out.write(data)


def offline(text, dest):
    """eSpeak synchronous retrieval. Test speech only, no network or credentials."""
    import espeakng_loader as loader

    lib = loader.load_library()
    rate = lib.espeak_Initialize(
        2, 0, str(Path(loader.get_data_path()).parent).encode(), 0x8000
    )
    if rate <= 0 or lib.espeak_SetVoiceByName(b"pt-br"):
        raise Review("mock_voice")
    chunks = []

    @ct.CFUNCTYPE(ct.c_int, ct.c_void_p, ct.c_int, ct.c_void_p)
    def collect(samples, count, events):
        if samples:
            chunks.append(ct.string_at(samples, count * 2))
        return 0

    lib.espeak_SetSynthCallback(collect)
    data = text.encode()
    if lib.espeak_Synth(data, len(data) + 1, 0, 1, 0, 1, None, None):
        raise Review("mock_voice")
    with wave.open(str(dest), "wb") as w:
        w.setparams((1, 2, rate, 0, "NONE", "NONE"))
        w.writeframes(b"".join(chunks))
