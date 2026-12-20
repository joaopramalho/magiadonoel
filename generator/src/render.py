"""Single video encode, using FFmpeg/libass in a private job directory."""

import itertools
import json
import re
import shutil
import subprocess
from fractions import Fraction

from PIL import ImageFont

from .config import ASSETS, Review

SCENES = ASSETS / "scenes"
AUDIO = ASSETS / "audio"
TEMPLATES = ASSETS / "templates"


def run(args, cwd=None):
    try:
        return subprocess.run(
            [str(x) for x in args],
            cwd=cwd,
            check=True,
            capture_output=True,
            timeout=900,
        ).stdout
    except (subprocess.SubprocessError, OSError) as exc:
        raise RuntimeError("media") from exc


def ff(*args, cwd=None):
    return run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-y", *args], cwd)


def probe(path):
    return json.loads(
        run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_format",
                "-show_streams",
                "-of",
                "json",
                path,
            ]
        )
    )


def duration(path):
    info = probe(path)
    audio = next((x for x in info["streams"] if x["codec_type"] == "audio"), None)
    if not audio:
        raise Review("bad_audio")
    return float(audio.get("duration", info["format"]["duration"]))


def validate(path, settings, final=True):
    if not 10000 < path.stat().st_size < settings.max_video_mb * 1000000:
        raise Review("size")
    info = probe(path)
    v = next((s for s in info["streams"] if s["codec_type"] == "video"), {})
    if (
        abs(float(v.get("duration", 0)) - (40 if final else 8)) > 0.09
        or abs(v["width"] / v["height"] - 9 / 16) > 0.01
    ):
        raise Review("bad_video")
    if final:
        a = next((s for s in info["streams"] if s["codec_type"] == "audio"), {})
        if (
            (
                v["width"],
                v["height"],
                v["codec_name"],
                v["pix_fmt"],
                Fraction(v["avg_frame_rate"]),
                a.get("codec_name"),
                a.get("sample_rate"),
            )
            != (1080, 1920, "h264", "yuv420p", 24, "aac", "48000")
            or abs(duration(path) - float(v["duration"])) > 0.06
            or abs(float(v["start_time"]) - float(a["start_time"])) > 0.05
        ):
            raise Review("streams")
        with path.open("rb") as file:
            if b"moov" not in file.read(262144):
                raise Review("faststart")
    ff("-threads", 3, "-i", path, "-f", "null", "-")


def fit_audio(path, dest, delay=0):
    seconds = duration(path)
    speed = max(1, seconds / (7.95 - delay))
    if speed > 1.15:
        raise Review("too_long")
    filters = ["aresample=48000"]
    if speed > 1:
        filters.append(f"atempo={speed:.6f}")
    filters.extend(
        ["asetpts=N/SR/TB", f"adelay={round(delay * 1000)}:all=1", "apad=whole_dur=8"]
    )
    ff("-i", path, "-af", ",".join(filters), "-ac", 1, dest)
    if duration(dest) > 8.001:
        raise Review("too_long")
    return speed


def wrap(text, font, width):
    lines = []
    for word in text.split():
        if font.getlength(word) > width:
            if lines:
                lines.append("")
            for c in word:
                if not lines or font.getlength(lines[-1] + c) > width:
                    lines.append(c)
                else:
                    lines[-1] += c
        elif lines and font.getlength(lines[-1] + " " + word) <= width:
            lines[-1] += " " + word
        else:
            lines.append(word)
    return lines


def layout(text, box):
    for size in range(box["size"], 11, -1):
        font = ImageFont.truetype(str(ASSETS / "fonts" / (box["font"] + ".ttf")), size)
        if size > 16 and any(
            font.getlength(w) > box["width"] * 0.93 for w in text.split()
        ):
            continue
        lines = wrap(text, font, box["width"] * 0.93)
        if (
            len(lines) * size * 1.16 <= box["height"]
            and max(font.getlength(l) for l in lines) <= box["width"]
        ):
            return size, lines
    raise Review("layout")


def timecode(t):
    return f"0:00:{t:05.2f}"


def dialogue(a, b, style, tags, msg):
    return f"Dialogue: 0,{timecode(a)},{timecode(b)},{style},,0,0,0,,{{{tags}}}{msg}"


def typeset(text, box, final=False):
    size, lines = layout(text, box)
    font = ImageFont.truetype(str(ASSETS / "fonts" / (box["font"] + ".ttf")), size)
    family = font.getname()[0]
    offset = 32 if final else 16
    rx, ry = box.get("perspective", [0, 0])
    color = bytes.fromhex(box["color"][1:])[::-1].hex()
    keys = box.get("keyframes", [[0, 0, 0], [8, 0, 0]])
    for (a, x, y), (b, u, v) in itertools.pairwise(keys):
        start = max(a, box["start"])
        if b <= start:
            continue

        def pos(t, p, q, a=a, b=b):
            return round(p + (q - p) * (t - a) / (b - a))

        px = box["x"] + pos(start, x, u)
        py = box["y"] + pos(start, y, v)
        for j, line in enumerate(lines):
            dy = round((j - (len(lines) - 1) / 2) * size * 1.16)
            fx = rf"\move({px},{py + dy},{box['x'] + u},{box['y'] + v + dy})\fn{family}\fs{size * 1.16:.1f}\1c&H{color}&\frz{box.get('rotation', 0)}\frx{rx}\fry{ry}"
            fade = round(box["duration"] * 1000) if final else 120
            fx += (
                rf"\fad({fade if start == box['start'] else 0},{260 if b == 8 else 0})"
            )
            if final:
                fx += r"\bord3\3c&H0D2038&\shad4\blur0.5"
            else:
                fx += rf"\bord0.4\3c&H{color}&"
                width = box["width"]

                def clip(t, j=j, x=x, u=u, width=width, pos=pos):
                    phase = max(
                        0, min(1, (t - box["start"]) / box["duration"] * len(lines) - j)
                    )
                    return round(box["x"] + pos(t, x, u) + width * (phase - 0.5))

                when = box["start"] + box["duration"] * j / len(lines)
                end = when + box["duration"] / len(lines)
                if start < end:
                    t0 = max(0, round((when - start) * 1000))
                    t1 = max(1, round((min(b, end) - start) * 1000))
                    fx += rf"\clip(0,0,{clip(start)},1920)\t({t0},{t1},\clip(0,0,{clip(min(b, end))},1920))"
            yield dialogue(offset + start, offset + b, "Body", fx, line)


def captions(index, text, alignment, speed, delay, length):
    start = index * 8 + delay
    times = alignment.get("character_start_times_seconds", [])
    ends = alignment.get("character_end_times_seconds", [])
    actual = "".join(alignment.get("characters", []))
    valid = len(times) == len(ends) == len(actual) > 0
    if valid:
        text = actual
    text = re.sub(r"[{}\\\r\n]", " ", text)
    font = ImageFont.truetype(str(ASSETS / "fonts/dm-sans.ttf"), 51)
    lines = wrap(text, font, 905)
    cursor = 0
    for i in range(0, len(lines), 2):
        group = lines[i : i + 2]
        at = cursor
        for line in group:
            for token in line.split():
                cursor = text.index(token, cursor) + len(token)
        a = times[at] if valid else length * at / len(text)
        b = ends[cursor - 1] if valid else length * cursor / len(text)
        yield dialogue(
            start + a / speed,
            min(index * 8 + 7.99, start + b / speed),
            "Caption",
            r"\fad(60,80)",
            r"\N".join(group),
        )


def subtitles(order, config, voices):
    age = (
        "Menos de 1 ano"
        if not order.child_age
        else f"{order.child_age} ano" + ("s" if order.child_age > 1 else "")
    )
    texts = {
        "left": order.child_name,
        "age": age,
        "right": "Sua conquista" if order.achievement else "Para você",
        "story": (
            order.achievement[:1].upper() + order.achievement[1:].rstrip(".!?") + "!"
        )
        if order.achievement
        else "Nunca deixe de sonhar!",
        "farewell": f"Feliz Natal, {order.child_name}!",
    }
    parts = [(TEMPLATES / "header.ass").read_text()]
    for key, text in texts.items():
        parts.extend(typeset(text, config[key], key == "farewell"))
    for line in (TEMPLATES / "captions.ass").read_text().splitlines():
        scene = int(float(line.split(",")[1].split(":")[-1]) // 8)
        if scene not in voices:
            parts.append(line)
    for i, data in voices.items():
        parts.extend(captions(i, *data))
    return "\n".join(parts) + "\n"


def render(settings, order, tmp, intro, voices, tracks):
    cfg = json.loads((TEMPLATES / "layout.json").read_text())
    (tmp / "film.ass").write_text(subtitles(order, cfg, voices))
    shutil.copytree(ASSETS / "fonts", tmp / "fonts")
    inputs = []
    filters = []

    def add(path):
        n = len(inputs)
        inputs.append(["-threads", "2", "-i", path])
        return n

    for i, path in enumerate(
        [
            intro,
            SCENES / "letter.mp4",
            SCENES / "book.mp4",
            SCENES / "elves.mp4",
            SCENES / "outro_synced.mp4",
        ]
    ):
        add(path)
        fade = ("fade=in:d=0.12," if i else "fade=in:d=0.22,") + (
            "fade=out:st=7.88:d=0.12" if i < 4 else "fade=out:st=7.68:d=0.32"
        )
        filters.append(
            f"[{i}:v]fps=24,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=0.3,trim=end_frame=192,setpts=N/24/TB,{fade}[v{i}]"
        )
    if cfg.get("overlay"):
        n = add(ASSETS / "overlays" / cfg["overlay"])
        filters.extend(
            [
                f"[{n}:v]scale=1080:1920[magic]",
                "[v2][magic]overlay=eof_action=pass[book]",
            ]
        )
    book = "book" if cfg.get("overlay") else "v2"
    filters.append(
        f"[v0][v1][{book}][v3][v4]concat=n=5:v=1:a=0,settb=1/24,setpts=N,ass=film.ass:fontsdir=fonts[v]"
    )
    for i, path in enumerate(
        [tracks[0], AUDIO / "cartinha.mp3", tracks[2], tracks[3], None]
    ):
        n = add(path) if path else 4
        delay = 50 if i == 1 else 0
        filters.append(
            f"[{n}:a]aresample=48000,aformat=channel_layouts=mono,adelay={delay},apad,atrim=end_sample=384000,asetpts=N/SR/TB[a{i}]"
        )
    filters.append("[a0][a1][a2][a3][a4]concat=n=5:v=0:a=1,asplit[voice][side]")
    n = add(AUDIO / "music.wav")
    filters.append(
        f"[{n}:a]aresample=48000,volume={cfg['music_gain']},afade=in:d=0.4,afade=out:st=38.4:d=1.6[music]"
    )
    filters.append(
        "[music][side]sidechaincompress=threshold=0.025:ratio=3:attack=20:release=450[bed]"
    )
    mix = "[voice][bed]"
    for effect in cfg["effects"]:
        n = add(AUDIO / effect["file"])
        filters.append(
            f"[{n}:a]volume={effect['gain']},adelay={round(effect['at'] * 1000)}:all=1[fx{n}]"
        )
        mix += f"[fx{n}]"
    filters.append(
        mix
        + f"amix=inputs={2 + len(cfg['effects'])}:duration=first:normalize=0,loudnorm=I=-16:TP=-1.8:LRA=9,aresample=48000,apad,atrim=end_sample=1920000[a]"
    )
    target = tmp / "final.mp4"

    def encode(codec):
        ff(
            *(arg for group in inputs for arg in group),
            "-filter_complex_threads",
            2,
            "-filter_complex",
            ";".join(filters),
            "-map",
            "[v]",
            "-map",
            "[a]",
            *codec,
            "-r",
            24,
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-ar",
            48000,
            "-b:a",
            "160k",
            "-movflags",
            "+faststart",
            target,
            cwd=tmp,
        )

    if settings.video_encoder == "h264_videotoolbox":
        try:
            encode(["-c:v", "h264_videotoolbox", "-b:v", "8M"])
            validate(target, settings)
            return target
        except (RuntimeError, Review):
            pass
    encode(
        [
            "-c:v",
            "libx264",
            "-threads",
            "4",
            "-preset",
            "veryfast",
            "-crf",
            20,
            "-maxrate",
            "14M",
            "-bufsize",
            "24M",
        ]
    )
    validate(target, settings)
    return target
