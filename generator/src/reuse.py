"""Local film cache. Never cache customer credentials, links or order ids."""
import hashlib
import os
import shutil
from pathlib import Path

from .config import ASSETS, Review
from .render import validate
from .storage import fingerprint


def canonical_name(name):
    # Preserve accents and deliberate mixed-case spelling, including McKenzie.
    def word(part):
        if part.islower() or part.isupper():
            return part.title()
        return part
    return " ".join(word(p) for p in name.split())


def file_hash(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def film_key(cfg, order, intro, tracks, captions):
    files = {}
    for folder in ("fonts", "overlays", "templates", "scenes", "audio"):
        for path in sorted((ASSETS / folder).rglob("*")):
            if path.is_file():
                files[path.relative_to(ASSETS).as_posix()] = file_hash(path)
    return fingerprint(
        "film-v1", cfg.mock, cfg.video_encoder, cfg.enable_lipsync,
        order.model_dump(exclude={"order_id"}), files,
        file_hash(Path(__file__).with_name("render.py")), file_hash(intro),
        {i: file_hash(path) for i, path in tracks.items()}, captions,
    )


def reuse_film(cfg, order, tmp, intro, tracks, captions, render):
    folder = cfg.state / "cache" / "films"
    target = tmp / "final.mp4"
    try:
        folder.mkdir(exist_ok=True)
        key = film_key(cfg, order, intro, tracks, captions)
    except OSError:
        return render(cfg, order, tmp, intro, captions, tracks), False
    cached = folder / (key + ".mp4")
    if cached.is_file():
        try:
            if file_hash(cached) == cached.with_suffix(".sha256").read_text():
                validate(cached, cfg)
                shutil.copyfile(cached, target)
                return target, True
        except (OSError, Review, ValueError, RuntimeError, KeyError):
            pass
    target = render(cfg, order, tmp, intro, captions, tracks)
    try:
        # Keep at most 10 recent films, respecting normal retention as well.
        for path in sorted(folder.glob("*.mp4"), key=lambda f: f.stat().st_mtime, reverse=True)[9:]:
            path.unlink(missing_ok=True)
            path.with_suffix(".sha256").unlink(missing_ok=True)
        if shutil.disk_usage(folder).free > 10**9 + target.stat().st_size:
            temp = folder / (key + ".partial")
            shutil.copyfile(target, temp)
            os.replace(temp, cached)
            cached.with_suffix(".sha256").write_text(file_hash(target))
    except OSError:
        pass  # A cache write must never block delivery.
    return target, False
