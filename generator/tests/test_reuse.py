import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from src.config import Order, Settings
from src.pipeline import generate


class ReuseTest(unittest.TestCase):
    def test_names_and_personalization(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            scenes = root / "scenes"
            scenes.mkdir()
            (scenes / "intro.mp4").write_bytes(b"original")
            cfg = Settings(_env_file=None, state=root, generation_mode="local",
                           allow_paid_api_calls=True, enable_lipsync=False,
                           elevenlabs_api_key="dummy", elevenlabs_voice_id="dummy",
                           usd_per_1000_chars=0.08, brl_per_usd=5, max_daily_cost_usd=1,
                           max_cost_per_order_usd=1)
            def run(number, name="Miguel", age=5, wish="uma bola", pron=""):
                order = Order(order_id=str(number), child_name=name, child_age=age,
                              gift_wish=wish, pronunciation=pron)
                return generate(cfg, order)

            def render(cfg, order, tmp, intro, captions, tracks):
                out = tmp / "final.mp4"
                out.write_text(order.child_name)
                return out

            def fit(raw, dest, delay):
                dest.write_bytes(raw.read_bytes())
                return 1

            with (
                patch("src.pipeline.httpx.Client"),
                patch("src.pipeline.SCENES", scenes),
                patch("src.reuse.ASSETS", root / "assets"),
                patch("src.reuse.validate"),
                patch("src.pipeline.duration", return_value=5),
                patch("src.pipeline.fit_audio", side_effect=fit),
                patch("src.pipeline.ElevenLabs.generate", side_effect=lambda text: (text.encode(), {})),
                patch("src.pipeline.render", side_effect=render) as renderer,
            ):
                first, stats = run(1)
                self.assertEqual(stats["calls"], 3)
                second, stats = run(2, " Miguel ")
                self.assertNotEqual(first, second)
                self.assertTrue(stats["film_hit"])
                self.assertEqual(renderer.call_count, 1)
                self.assertEqual(stats["calls"], 0)
                third, stats = run(3, "MIGUEL")
                self.assertEqual(stats["hits"], 3)
                self.assertEqual(third.read_text(), "MIGUEL")
                self.assertFalse(stats["film_hit"])
                self.assertEqual(run(4, age=6)[1]["hits"], 2)
                self.assertEqual(run(5, wish="uma boneca")[1]["hits"], 2)
                self.assertEqual(run(6, pron="Miguél")[1]["hits"], 1)
                self.assertEqual(run(7, name="Mí guel")[1]["hits"], 1)
                (scenes / "intro.mp4").write_bytes(b"changed")
                self.assertFalse(run(8)[1]["film_hit"])
                for cached in (root / "cache/films").glob("*.mp4"):
                    cached.write_bytes(b"broken")
                self.assertFalse(run(9)[1]["film_hit"])
