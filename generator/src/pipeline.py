import base64
import json
import os
import shutil
import tempfile
import time
from pathlib import Path

import httpx

from .config import ROOT, Review
from .providers import ElevenLabs, Sync, offline
from .render import AUDIO, SCENES, duration, fit_audio, render, validate
from .varg import Varg
from .reuse import canonical_name, reuse_film
from .storage import Cache, Ledger, digest, fingerprint, locked, purge

VERSION = "1.0"
SCRIPT = "pt-1"
AGES = [
    "zero",
    "um",
    "dois",
    "três",
    "quatro",
    "cinco",
    "seis",
    "sete",
    "oito",
    "nove",
    "dez",
    "onze",
    "doze",
    "treze",
    "quatorze",
    "quinze",
    "dezesseis",
    "dezessete",
]


def scripts(order):
    name = order.child_name
    age = order.child_age
    years = (
        "Menos de um aninho"
        if age == 0
        else "Um aninho"
        if age == 1
        else AGES[age].capitalize() + " aninhos"
    )
    feat = order.achievement.rstrip("!.?")
    wish = order.gift_wish.rstrip("!.?")
    if wish.startswith(("Um ", "Uma ", "O ", "A ")):
        wish = wish[0].lower() + wish[1:]
    intro = f"{name}? É você mesmo? Ho, ho, ho! Finalmente consegui falar com você!"
    if len(intro) > 86:
        intro = f"{name}? Ho, ho, ho! Que alegria!"
    book = f"{years}! Que alegria ter você aqui, {name}!"
    if feat:
        phrase = feat[:1].lower() + feat[1:]
        book = f"{years}! E já {phrase}! Que orgulho de você, {name}!"
        if len(book) > 90 or not phrase.startswith(
            ("aprendeu", "foi ", "ajudou", "fez ", "demonstrou")
        ):
            book = f"{years}! {feat}! Que orgulho!"
        if len(book) > 98:
            book = f"{feat}!"
    elves = "Meus elfinhos estão preparando o Natal com muito carinho. Que alegria!"
    if wish:
        elves = f"E um dos meus elfinhos me contou um segredinho... Você sonha em ganhar {wish}, não é?"
        if len(elves) > 96 or not wish.lower().startswith(("um ", "uma ", "o ", "a ")):
            elves = f"Seu sonho de Natal: {wish}!"
    return {0: intro, 2: book, 3: elves}


def cached_settings(s):
    return s.model_dump(
        include={
            "elevenlabs_voice_id",
            "elevenlabs_model_id",
            "stability",
            "similarity",
            "style",
            "speed",
            "language",
            "output_format",
            "sync_model",
            "lipsync_provider",
        }
    )


def voice_key(cfg, text, pronunciation):
    return fingerprint(
        VERSION, SCRIPT, cfg.mock, cached_settings(cfg), text, pronunciation
    )


def generate(cfg, order, remote=None, http=None):
    with locked(cfg.state / "cache"):
        purge(cfg)
        ledger = Ledger(cfg, order.order_id)
        try:
            if remote:
                ledger.guard = remote.guard
            with (
                tempfile.TemporaryDirectory(
                    prefix="job-", dir=cfg.state / "temp"
                ) as folder,
                httpx.Client(timeout=90) as default,
            ):
                return process(
                    cfg, order, ledger, Path(folder), remote, http or default
                )
        finally:
            if remote:
                remote.metrics = ledger.stats()
            ledger.db.close()


def process(cfg, order, ledger, tmp, remote, http):
    cfg.check_paid()
    started = time.monotonic()

    def stage(step):
        if remote:
            remote.progress(step, ledger.stats())

    stage("generating_voice")
    voice = ElevenLabs(cfg, http)
    cache = Cache(ledger, remote)
    # Normalize only the spoken name. Preserve the requested spelling on screen.
    spoken_order = order.model_copy(update={"child_name": canonical_name(order.child_name)})
    scripts_by_scene = scripts(spoken_order)
    sample = type(order).model_validate_json(
        (ROOT / "fixtures/miguel.json").read_text()
    )
    examples = scripts(sample)
    tracks = {}
    captions = {}
    base = SCENES / "intro.mp4"
    keys = {}
    for i, text in scripts_by_scene.items():
        pron = order.pronunciation if i in (0, 2) else ""
        spoken = text.replace(spoken_order.child_name, pron, 1) if pron and i == 0 else text
        if i == 2 and pron and text.endswith(", " + spoken_order.child_name + "!"):
            spoken = text[: -len(spoken_order.child_name) - 1] + pron + "!"
        is_example = cfg.mock and text == examples[i] and not pron
        raw = tmp / f"raw{i}.wav"
        key = voice_key(cfg, spoken, pron)
        keys[i] = key

        def create(path, is_example=is_example, i=i, spoken=spoken, raw=raw, key=key):
            row = None
            if cfg.mock:
                if is_example:
                    media = (
                        AUDIO
                        / {0: "Intro-8s.wav", 2: "conquista.mp3", 3: "segredo.mp3"}[i]
                    ).read_bytes()
                else:
                    offline(spoken, raw)
                    media = raw.read_bytes()
                alignment = {}
            else:
                row, _ = ledger.reserve(key, chars=len(spoken))
                try:
                    media, alignment = voice.generate(spoken)
                except httpx.HTTPStatusError as e:
                    if e.response.status_code in (400, 401, 403, 422, 429):
                        ledger.set(row, "rejected")
                    raise Review("voice_failed") from e
                except Exception as e:
                    raise Review("uncertain") from e
            path.write_text(
                json.dumps(
                    {
                        "audio": base64.b64encode(media).decode(),
                        "sha": digest(media),
                        "alignment": alignment,
                    }
                )
            )
            return row

        def check(path, raw=raw):
            payload = json.loads(path.read_bytes())
            blob = base64.b64decode(payload["audio"], validate=True)
            if digest(blob) != payload["sha"] or not isinstance(
                payload["alignment"], dict
            ):
                raise ValueError()
            raw.write_bytes(blob)
            if not 0.2 < duration(raw) < 60:
                raise Review("bad_audio")

        entry = cache.fetch("voices/" + key + ".json", check, create)
        tracks[i] = tmp / f"voice{i}.wav"
        delay = 0 if i == 0 and is_example else 0.05
        speed = fit_audio(raw, tracks[i], delay)
        if not is_example:
            alignment = (
                json.loads(entry.read_bytes())["alignment"] if spoken == text else {}
            )
            captions[i] = (text, alignment, speed, delay, duration(raw))
    intro = base
    if cfg.enable_lipsync:
        sync = (Varg if cfg.lipsync_provider == "varg" else Sync)(cfg, http, ledger)
        stage("generating_lipsync")
        intro_key = fingerprint(
            VERSION,
            keys[0],
            digest(base.read_bytes()),
            digest(tracks[0].read_bytes()),
            cfg.sync_model,
        )

        def create_intro(path):
            if cfg.mock:
                shutil.copyfile(
                    SCENES / "intro_mock.mp4"
                    if scripts_by_scene[0] == examples[0] and not order.pronunciation
                    else base,
                    path,
                )
                return
            row, external = ledger.reserve(intro_key, seconds=8)
            if not external:
                try:
                    external = sync.create(base, tracks[0], intro_key)
                except Review as exc:
                    if str(exc) in ("varg_budget", "varg_balance", "varg_quote_format",
                                    "varg_key", "varg_credits", "varg_quote_invalid", "download_host"):
                        ledger.release_unsubmitted(row)
                    raise
                except Exception as exc:
                    raise Review("uncertain") from exc
                ledger.set(row, "started", external)
            if remote:
                remote.progress("generating_lipsync", ledger.stats(), external)
            try:
                sync.download(external, path)
            except Review as exc:
                if str(exc) == "sync_failed":
                    ledger.set(row, "failed")
                raise
            return row

        intro = cache.fetch(
            "intros/" + intro_key + ".mp4", lambda p: validate(p, cfg, False), create_intro
        )
    stage("rendering")
    target, film_hit = reuse_film(cfg, order, tmp, intro, tracks, captions, render)
    stage("uploading")
    result = cfg.state / "output" / (order.order_id + ".mp4")
    os.replace(target, result)
    return result, {
        **ledger.stats(),
        "runtime": round(time.monotonic() - started, 2),
        "mock": cfg.mock,
        "film_hit": film_hit,
    }
