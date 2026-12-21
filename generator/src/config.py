import os
import re
import unicodedata
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
os.umask(0o077)


class Review(Exception):
    """Stop without automatic retry."""


class Order(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    order_id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,80}$")
    child_name: str = Field(min_length=1, max_length=60)
    child_age: int = Field(ge=0, le=17)
    pronunciation: str = Field(default="", max_length=110)
    achievement: str = Field(default="", max_length=110)
    gift_wish: str = Field(default="", max_length=110)
    locale: Literal["pt-BR"] = "pt-BR"

    @field_validator(
        "child_name", "pronunciation", "achievement", "gift_wish", mode="before"
    )
    @classmethod
    def clean(cls, v, info):
        if v is None and info.field_name in ("achievement", "gift_wish"):
            return ""
        if not isinstance(v, str) or any(
            unicodedata.category(c).startswith("C") for c in v
        ):
            raise ValueError("texto inválido")
        v = unicodedata.normalize("NFC", " ".join(v.split()))
        if any(c in v for c in r"{}\[]<>") or (v and not any(c.isalpha() for c in v)):
            raise ValueError("texto inválido")
        if info.field_name == "child_name" and any(
            not (c.isalpha() or c in " ’'-") for c in v
        ):
            raise ValueError("nome inválido")
        return v


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT / ".env",
        extra="ignore",
        env_ignore_empty=True,
        allow_inf_nan=False,
    )
    environment: str = "development"
    generation_mode: Literal["mock", "local", "worker"] = "mock"
    allow_paid_api_calls: bool = False
    elevenlabs_api_key: SecretStr = SecretStr("")
    elevenlabs_voice_id: str = ""
    elevenlabs_model_id: str = "eleven_v3"
    stability: float = Field(0.5, ge=0, le=1)
    similarity: float = Field(0.8, ge=0, le=1)
    style: float = Field(0, ge=0, le=1)
    speed: float = Field(1, ge=0.7, le=1.2)
    language: Literal["pt"] = "pt"
    output_format: str = Field("mp3_44100_128", pattern=r"^mp3_\d+_\d+$")
    enable_lipsync: bool = False
    lipsync_provider: Literal["sync", "varg"] = "sync"
    varg_api_key: SecretStr = SecretStr("")
    varg_download_hosts: str = "s3.varg.ai"
    varg_max_credits: int = Field(50, gt=0)
    sync_api_key: SecretStr = SecretStr("")
    sync_model: Literal["lipsync-2"] = "lipsync-2"
    sync_download_hosts: str = ""
    sync_timeout: int = Field(600, gt=0)
    cloudflare_api_url: str = "http://127.0.0.1:8787"
    generator_token: SecretStr = SecretStr("")
    generator_id: str = Field("mac-m4", pattern=r"^[a-zA-Z0-9_-]{1,64}$")
    poll_interval_seconds: int = Field(5, ge=1, le=30)
    max_concurrent_jobs: int = Field(1, ge=1, le=1)
    max_paid_retries: int = Field(0, ge=0, le=3)
    max_cost_per_order_usd: float = 0
    max_daily_cost_usd: float = 0
    usd_per_1000_chars: float = 0
    usd_per_sync_second: float = 0
    brl_per_usd: float = 0
    retention_days: int = Field(7, ge=1, le=90)
    video_width: int = Field(1080, ge=1080, le=1080)
    video_height: int = Field(1920, ge=1920, le=1920)
    video_fps: int = Field(24, ge=24, le=24)
    video_encoder: Literal["libx264", "h264_videotoolbox"] = "libx264"
    max_video_mb: int = Field(90, ge=1, le=95)
    state: Path = ROOT

    @property
    def mock(self):
        return self.generation_mode == "mock" or (
            self.generation_mode == "worker" and not self.allow_paid_api_calls
        )

    def paid_issues(self):
        """Share validation with doctor without exposing configuration values."""
        if self.mock:
            return {}
        issues = {}
        if not self.allow_paid_api_calls:
            issues["ALLOW_PAID_API_CALLS deve ser true"] = "paid_disabled"
        keys = ["elevenlabs_api_key"]
        if self.enable_lipsync:
            keys.append(self.lipsync_provider + "_api_key")
        for name in keys:
            if not getattr(self, name).get_secret_value().strip():
                issues[name.upper() + " ausente"] = "paid_disabled"
        hosts = self.lipsync_provider + "_download_hosts"
        if self.enable_lipsync and not getattr(self, hosts).strip():
            issues[hosts.upper() + " ausente"] = "paid_disabled"
        if not re.fullmatch(r"[\w-]+", self.elevenlabs_voice_id):
            issues["ELEVENLABS_VOICE_ID ausente ou inválido"] = "paid_disabled"
        prices = ["max_cost_per_order_usd", "max_daily_cost_usd", "usd_per_1000_chars", "brl_per_usd"]
        if self.enable_lipsync and self.lipsync_provider == "sync":
            prices.append("usd_per_sync_second")
        for name in prices:
            if getattr(self, name) <= 0:
                issues[name.upper() + " deve ser maior que zero"] = "budget"
        return issues

    def check_paid(self):
        issues = self.paid_issues()
        if issues:
            raise Review(next(iter(issues.values())))
