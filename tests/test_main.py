import asyncio, json, os, sys, tempfile, types, unittest

TMP = tempfile.mkdtemp()
events = []
async def emit(*a): events.append(a)
import logging
sys.modules["decky"] = types.SimpleNamespace(
    DECKY_USER_HOME=os.path.expanduser("~"), DECKY_PLUGIN_RUNTIME_DIR=TMP,
    DECKY_PLUGIN_SETTINGS_DIR=TMP + "/settings", logger=logging.getLogger("t"), emit=emit)
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import main


class Unit(unittest.TestCase):
    def test_parse(self):
        r = main.parse_answer('```json\n{"hint":"走左边","marks":[{"type":"circle","label":"门","x1":640,"y1":400,"x2":320,"y2":2000},'
                              '{"type":"star","x1":1,"y1":1,"x2":9,"y2":9},{"type":"box","x1":5}, 3]}\n```', 1280, 800)
        self.assertEqual(r["marks"], [{"type": "circle", "label": "门", "x1": .25, "y1": .5, "x2": .5, "y2": 1}])

    def test_arrow_keeps_direction(self):
        m = main.parse_answer('{"hint":"","marks":[{"type":"arrow","x1":800,"y1":800,"x2":0,"y2":0}]}', 1600, 800)["marks"][0]
        self.assertEqual((m["x1"], m["y1"], m["x2"], m["y2"]), (.5, 1, 0, 0))

    def test_bad_answers(self):
        for bad in ("no", "{}", "{oops}", '{"hint":"","marks":[]}'):
            with self.assertRaises(main.GuideError):
                main.parse_answer(bad, 1280, 800)

    def test_steps(self):
        def marks(steps):
            m = [{"type": "box", "x1": 0, "y1": 0, "x2": 9, "y2": 9, "step": s} for s in steps]
            return main.parse_answer(json.dumps({"hint": "x", "marks": m}), 10, 10)["marks"]
        self.assertEqual([m["step"] for m in marks(range(1, 12))], list(range(1, main.MAX_MARKS + 1)))
        for m in marks((0, -1, "2", True, None, 1.5)):
            self.assertNotIn("step", m)

    def test_changed(self):
        self.assertTrue(main.changed(None, b"aa"))
        self.assertFalse(main.changed(b"\x10\x10", b"\x11\x10"))
        self.assertTrue(main.changed(b"\x10\x10", b"\x60\x10"))

    def test_buttons(self):
        r = bytearray(64); r[10] = 1
        self.assertTrue(main.Buttons.pressed(r, "R5")); self.assertFalse(main.Buttons.pressed(r, "L5"))

    def test_settings(self):
        async def go():
            p = main.Plugin(); p.settings = dict(main.DEFAULTS)
            await p.set_setting("model", "evil"); await p.set_setting("effort", "evil"); await p.set_setting("x", 1); await p.set_setting("duration", 20)
            return p._load()
        got = asyncio.run(go())
        self.assertEqual((got["duration"], got["model"], got["effort"], "x" in got), (20, main.MODELS[0], "low", False))


@unittest.skipUnless(os.environ.get("LIVE"), "set LIVE=1 to ask the real Claude (uses your plan)")
class Live(unittest.TestCase):
    """A drawn picture instead of the screen: a red door at (900,200)-(1100,600)."""

    def test_live(self):
        async def fake_capture():
            jpeg = await main.run("/usr/bin/ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                                  "color=c=0x305030:s=1280x800,drawbox=x=900:y=200:w=200:h=400:color=red:t=fill",
                                  "-frames:v", "1", "-f", "mjpeg", "-")
            return (jpeg, *main.jpeg_size(jpeg), bytes(640))

        async def go():
            p = main.Plugin(); await p._main()
            real, main.capture = main.capture, fake_capture
            try:
                self.assertEqual(await p.warm_up("Test"), {})
                await asyncio.sleep(3)
                first = p.worker
                for _ in range(2):
                    r = await p.analyze("Test", "红色的门在哪里？请圈出来")
                    print(r)
                    m = r["marks"][0]
                    for k, want in (("x1", 900/1280), ("y1", .25), ("x2", 1100/1280), ("y2", .75)):
                        self.assertAlmostEqual(m[k], want, delta=.04)
                self.assertIs(p.worker, first)
                self.assertEqual(await p.analyze("Test", "", True), {"unchanged": True})
                self.assertEqual(events.count(("captured", False)), 2)
            finally:
                main.capture = real
                pid = p.worker.proc.pid
                await p._unload()
            self.assertFalse(os.path.exists(f"/proc/{pid}"))
        asyncio.run(go())


if __name__ == "__main__":
    unittest.main()
