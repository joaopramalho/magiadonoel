import argparse
import json
import logging
import shutil
import sys
from pathlib import Path

import httpx

from .config import ASSETS, ROOT, Order, Review, Settings
from .pipeline import generate
from .render import AUDIO, SCENES, duration, probe, run
from .worker import awake, client, serve


def doctor(s):
    problems = []

    def check(label, fn):
        try:
            if not fn():
                raise ValueError()
            print("OK", label)
        except (ValueError, RuntimeError, KeyError, OSError, Review, httpx.HTTPError):
            problems.append(label)
            print("FALHA", label)

    check("Python 3.11+ e bibliotecas", lambda: sys.version_info >= (3, 11))
    check("FFprobe", lambda: run(["ffprobe", "-version"]))
    check("FFmpeg com libass", lambda: b" ass " in run(["ffmpeg", "-filters"]))
    encoders = run(["ffmpeg", "-encoders"]) if shutil.which("ffmpeg") else b""
    check("H.264 e AAC", lambda: b"libx264" in encoders and b" aac " in encoders)
    print("VideoToolbox:", b"h264_videotoolbox" in encoders)
    scenes = ["intro", "letter", "book", "elves", "outro_synced"]
    if s.enable_lipsync and s.mock:
        scenes.append("intro_mock")
    for name in scenes:
        check(
            name,
            lambda name=name: (
                abs(float(probe(SCENES / (name + ".mp4"))["format"]["duration"]) - 8)
                < 0.1
            ),
        )
    for name in [
        "conquista.mp3",
        "segredo.mp3",
        "cartinha.mp3",
        "Intro-8s.wav",
        "music.wav",
        "chime.wav",
    ]:
        check(name, lambda name=name: duration(AUDIO / name) > 0)
    for name in ["lora", "dm-sans", "great-vibes"]:
        check(name, lambda name=name: (ASSETS / "fonts" / (name + ".ttf")).is_file())
    import tempfile

    for name in ("output", "cache", "temp"):

        def writable(name=name):
            path = s.state / name
            path.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=path):
                return True

        check(name, writable)
    check("Espaço livre > 1 GB", lambda: shutil.disk_usage(s.state).free > 10**9)
    print("Modo:", s.generation_mode, "mock:", s.mock)
    print("Lip sync:", s.lipsync_provider if s.enable_lipsync else "desativado")
    if not s.mock:
        issues = s.paid_issues()
        for label in issues:
            problems.append(label)
            print("FALHA", label)
        if not issues:
            print("OK Configuração local de credenciais e limites")
        urls = ["https://api.elevenlabs.io"]
        if s.enable_lipsync:
            urls.append("https://api.varg.ai" if s.lipsync_provider == "varg" else "https://api.sync.so")
        for url in urls:
            check("Conectividade " + url, lambda url=url: httpx.head(url, timeout=5).status_code < 500)
    if s.generation_mode == "worker" or (s.generation_mode == "mock" and s.generator_token):

        def health():
            with client(s) as http:
                return http.post("health").status_code == 200

        check("Worker e autenticação", health)
    if problems:
        raise Review("doctor")


def main():
    args = argparse.ArgumentParser()
    args.add_argument("mode", choices=["doctor", "demo", "generate", "worker"])
    args.add_argument("--input", type=Path, default=ROOT / "fixtures/miguel.json")
    args.add_argument("--once", action="store_true")
    a = args.parse_args()
    s = Settings()
    if a.mode == "doctor":
        return doctor(s)
    if a.mode == "worker":
        return serve(
            s.model_copy(
                update={
                    "generation_mode": "worker",
                    "allow_paid_api_calls": s.generation_mode == "worker"
                    and s.allow_paid_api_calls,
                }
            ),
            a.once,
        )
    if a.mode == "demo":
        s = s.model_copy(
            update={"generation_mode": "mock", "allow_paid_api_calls": False}
        )
    if s.generation_mode == "worker":
        raise Review("use_worker")
    order = Order.model_validate_json(a.input.read_bytes())
    with awake():
        path, stats = generate(s, order)
    print(path, json.dumps(stats))


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    try:
        main()
    except Exception as e:  # noqa: BLE001 - Never print provider URLs or personal data.
        sys.exit("Falha: " + (str(e) if isinstance(e, Review) else type(e).__name__))
