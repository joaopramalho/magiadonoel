import json

import httpx
import pytest
from PIL import ImageFont
from pydantic import ValidationError

from src.config import ASSETS, ROOT, Order, Review, Settings
from src.pipeline import generate, scripts, voice_key
from src.providers import ElevenLabs, Sync, offline
from src.render import (
    AUDIO,
    TEMPLATES,
    captions,
    duration,
    ff,
    fit_audio,
    layout,
    probe,
    subtitles,
)
from src.storage import Cache, Ledger, purge
from src.worker import Job


@pytest.fixture(autouse=True)
def offline_only(monkeypatch):
    def block(*args, **kwargs):
        pytest.fail("network disabled")

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", block)


@pytest.fixture
def cfg(tmp_path):
    s = Settings(
        _env_file=None,
        state=tmp_path,
        generation_mode="mock",
        allow_paid_api_calls=False,
        video_encoder="libx264",
    )
    purge(s)
    return s


@pytest.fixture
def paid(cfg):
    return Settings(
        _env_file=None,
        state=cfg.state,
        generation_mode="local",
        allow_paid_api_calls=True,
        elevenlabs_api_key="dummy",
        enable_lipsync=True,
        sync_api_key="dummy",
        elevenlabs_voice_id="fake",
        sync_download_hosts="media.invalid",
        max_daily_cost_usd=2,
        max_cost_per_order_usd=1,
        usd_per_1000_chars=1,
        usd_per_sync_second=0.1,
        brl_per_usd=5,
        max_paid_retries=0,
    )


@pytest.fixture
def order():
    return Order.model_validate_json((ROOT / "fixtures/miguel.json").read_bytes())


def test_film(cfg, order):
    path, stats = generate(cfg, order)
    assert stats["mock"] and stats["calls"] == 0 and stats["misses"] == 3
    assert float(probe(path)["format"]["duration"]) == 40
    assert not list((cfg.state / "temp").iterdir())


@pytest.mark.parametrize(
    "fields",
    [
        {"achievement": ""},
        {"gift_wish": None},
        {"child_name": "Ana Júlia"},
        {"child_name": "João"},
        {"child_name": "Maria Aparecida Vitória de Albuquerque das Neves"},
        {
            "achievement": "aprendeu a patinar e a andar de bicicleta sem rodinhas e ajudou os amigos da escola a aprender também"
        },
        {"achievement": "M" * 110},
    ],
)
def test_layout(order, fields):
    data = Order.model_validate(order.model_dump() | fields)
    cfg = json.loads((TEMPLATES / "layout.json").read_text())
    lines = subtitles(
        data, cfg, {i: (text, {}, 1, 0, 7) for i, text in scripts(data).items()}
    )
    if not data.achievement:
        assert "bicicleta" not in lines and all(
            word in lines for word in ["Nunca", "deixe de", "sonhar!"]
        )
    if not data.gift_wish:
        assert "telescópio" not in lines
    for key, text in [
        ("left", data.child_name),
        ("story", data.achievement or "Teste"),
    ]:
        box = cfg[key]
        size, words = layout(text, box)
        font = ImageFont.truetype(str(ASSETS / "fonts" / (box["font"] + ".ttf")), size)
        assert all(font.getlength(w) <= box["width"] for w in words)
        assert size * len(words) * 1.16 <= box["height"]


@pytest.mark.parametrize(
    "fields",
    [
        {"order_id": "../escape"},
        {"child_name": "{abc}"},
        {"child_age": 18},
        {"gift_wish": "a\\N"},
    ],
)
def test_invalid(order, fields):
    with pytest.raises(ValidationError):
        Order.model_validate(order.model_dump() | fields)


def test_alignment():
    data = {
        "characters": list("Oi"),
        "character_start_times_seconds": [0.3, 0.4],
        "character_end_times_seconds": [0.4, 0.8],
    }
    assert "0:00:16.30,0:00:16.80" in next(captions(2, "Oi", data, 1, 0, 8))


def test_audio(tmp_path):
    raw = tmp_path / "raw.wav"
    out = tmp_path / "out.wav"
    offline("Olá, João!", raw)
    assert duration(raw) > 0
    ff("-i", AUDIO / "music.wav", "-t", 8.5, raw)
    assert 1 < fit_audio(raw, out) < 1.15 and duration(out) == 8
    with pytest.raises(Review, match="too_long"):
        fit_audio(AUDIO / "music.wav", out)
    with pytest.raises(RuntimeError):
        ff("-i", tmp_path / "missing.mp4", out)


def test_cache(cfg):
    ledger = Ledger(cfg, "sample")
    cache = Cache(ledger, None)

    def create(p):
        p.write_text("123")

    def check(p):
        int(p.read_text())

    def get():
        return cache.fetch("voices/item.json", check, create)

    path = get()
    assert get() == path
    path.write_text("broken")
    assert get().read_text() == "123"
    assert (ledger.hits, ledger.misses) == (1, 2)
    assert voice_key(cfg, "a", "") != voice_key(cfg, "a", "á")
    with pytest.raises(Review):
        ledger.reserve("a", chars=1)
    ledger.db.close()


def test_restart(paid):
    ledger = Ledger(paid, "case")
    row, _ = ledger.reserve("sync", seconds=8)
    ledger.set(row, "started", "job1")
    ledger.reserve("voice", chars=10)
    ledger.db.close()
    again = Ledger(paid, "case")
    assert again.reserve("sync", seconds=8) == (row, "job1")
    with pytest.raises(Review, match="uncertain"):
        again.reserve("voice", chars=10)
    assert again.stats()["calls"] == 2
    again.set(row, "failed")
    with pytest.raises(Review, match="retry_limit"):
        again.reserve("sync", seconds=8)
    again.db.close()


def test_budget(paid):
    for i in range(2):
        ledger = Ledger(paid, str(i))
        ledger.reserve(str(i), chars=950)
        with pytest.raises(Review, match="budget"):
            ledger.reserve("new", chars=60)
        ledger.db.close()
    with pytest.raises(Review, match="budget"):
        Ledger(paid, "third").reserve("third", seconds=8)


@pytest.mark.parametrize("status,reason", [(429, "voice_failed"), (0, "uncertain")])
def test_voice_disconnect(paid, order, status, reason):
    def reply(req):
        if not status:
            raise httpx.ConnectError("offline")
        return httpx.Response(status)

    with httpx.Client(transport=httpx.MockTransport(reply)) as http:
        with pytest.raises(Review, match=reason):
            generate(paid, order, http=http)
        with pytest.raises(Review, match="retry_limit" if status else "uncertain"):
            generate(paid, order, http=http)


def test_sync_error(paid, tmp_path):
    with (
        httpx.Client(
            transport=httpx.MockTransport(
                lambda req: httpx.Response(200, json={"status": "FAILED"})
            )
        ) as http,
        pytest.raises(Review, match="sync_failed"),
    ):
        Sync(paid, http).download("fake", tmp_path / "out")


def test_providers(paid, tmp_path):
    def reply(req):
        if req.url.host == "api.elevenlabs.io":
            return httpx.Response(
                200,
                json={"audio_base64": "T2k=", "alignment": {"characters": ["O", "i"]}},
            )
        if req.url.host == "media.invalid":
            assert "x-api-key" not in req.headers
            return httpx.Response(200, content=b"example")
        if req.method == "POST":
            assert (
                req.headers["Idempotency-Key"] == "key" and b"lipsync-2" in req.content
            )
            return httpx.Response(201, json={"id": "abc"})
        if req.url.path.endswith("download"):
            return httpx.Response(200, text="https://media.invalid/output")
        return httpx.Response(200, json={"status": "COMPLETED"})

    with httpx.Client(transport=httpx.MockTransport(reply)) as http:
        assert ElevenLabs(paid, http).generate("Oi")[0] == b"Oi"
        sync = Sync(paid, http)
        sample = tmp_path / "sample"
        sample.write_bytes(b"fake")
        job = sync.create(sample, sample, "key")
        sync.download(job, tmp_path / "out")
        assert (tmp_path / "out").read_bytes() == b"example"
        paid.sync_download_hosts = "other.invalid"
        with pytest.raises(Review, match="download_host"):
            sync.download(job, tmp_path / "out")


def test_upload(tmp_path):
    with httpx.Client(
        base_url="https://test.invalid/",
        transport=httpx.MockTransport(
            lambda req: httpx.Response(409 if req.method == "POST" else 503)
        ),
    ) as http:
        task = Job(http, {"id": "sample", "lease": "abc"})
        path = tmp_path / "video"
        path.write_bytes(b"file")
        with pytest.raises(httpx.HTTPError):
            task.store(None, path)
        with pytest.raises(httpx.HTTPError):
            task.post("heartbeat")
        with pytest.raises(RuntimeError):
            task.guard()


def test_example_settings():
    s = Settings(
        _env_file=ROOT / ".env.example",
        generation_mode="mock",
        allow_paid_api_calls=False,
    )
    assert s.mock and s.video_fps == 24 and s.max_concurrent_jobs == 1
    with pytest.raises(ValidationError):
        Settings(_env_file=None, max_concurrent_jobs=2)
