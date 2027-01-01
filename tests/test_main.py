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

FAKE_CLAUDE = r"""
import json, sys
def out(**k): print(json.dumps(k), flush=True)
turn = 0
for line in sys.stdin:
    m = json.loads(line)
    if m["type"] == "control_request":
        out(type="result", subtype="error_during_execution", is_error=True); continue
    c = m["message"]["content"]
    if c == "/clear":
        turn = 0; out(type="conversation_reset"); out(type="result", subtype="success", result=""); continue
    turn += 1
    text = c[1]["text"]
    if "asks: slow" in text: continue
    answer = json.dumps({"hint": f"turn {turn} notes " + ("yes" if "N1" in text else "no"), "marks": [], "notes": "N1"})
    out(type="stream_event", event={"type": "message_start"})
    for part in (answer[:16], answer[16:]):
        out(type="stream_event", event={"type": "content_block_delta", "delta": {"type": "text_delta", "text": part}})
    out(type="result", subtype="success", result=answer)
"""

class Unit(unittest.TestCase):
    def test_parse(self):
        r = main.parse_answer('```json\n{"hint":"走左边","marks":[{"type":"circle","label":"门","x1":640,"y1":400,"x2":320,"y2":2000},'
                              '{"type":"star","x1":1,"y1":1,"x2":9,"y2":9},{"type":"box","x1":5}, 3]}\n```', 1280, 800)
        self.assertEqual(r["marks"], [{"type": "circle", "label": "门", "x1": .25, "y1": .5, "x2": .5, "y2": 1}])

    def test_corners_in_any_order(self):
        m = main.parse_answer('{"hint":"","marks":[{"type":"box","x1":800,"y1":800,"x2":0,"y2":0}]}', 1600, 800)["marks"][0]
        self.assertEqual((m["x1"], m["y1"], m["x2"], m["y2"]), (0, 0, .5, 1))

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

    def test_partial(self):
        full = '{"hint":"先打\\"痛击\\"\\n再防御","marks":[{"type":"box","label":"a","x1":0,"y1":0,"x2":50,"y2":50,"step":1},{"type":"box","label":"b","x1":50,"y1":0,"x2":100,"y2":50,"step":2}],"notes":"牌组"}'
        seen = [main.parse_partial(full[:i], 100, 100) for i in range(len(full) + 1)]
        self.assertEqual(seen[0], ("", []))
        self.assertEqual([len(m) for _, m in seen], sorted(len(m) for _, m in seen))
        self.assertEqual(seen[-1][0], '先打"痛击"\n再防御')
        done = main.parse_answer(full, 100, 100)
        self.assertEqual((seen[-1][1], done["notes"]), (done["marks"], "牌组"))
        self.assertEqual(main.parse_partial('{"hint":"a\\u4e', 9, 9)[0], "a")

    def test_difference(self):
        w, h = main.THUMB_W, main.THUMB_H
        old = bytes(w * h)
        new = bytearray(old)
        for y in range(10, 20):
            for x in range(10, 30):
                new[y * w + x] = 200
        self.assertEqual(main.difference(None, old), 1)
        self.assertEqual(main.difference(old, bytes([10]) * (w * h)), 0)
        self.assertGreaterEqual(main.difference(old, bytes(new)), 200 / (w * h))
        self.assertEqual(main.difference(old, bytes(new), [[10 / w, 10 / h, 30 / w, 20 / h]]), 0)
        self.assertEqual(main.difference(old, bytes(new), [[0, 0, 1, 1]]), 0)

    def test_colors(self):
        """Words stand out from any plain picture; ours are kept where they already do."""
        def plain(*rgb): return bytes(rgb) * (main.THUMB_W * main.THUMB_H)
        def contrast(color, rgb):
            a, b = sorted((main.luminance(*bytes.fromhex(color[1:])), main.luminance(*rgb)))
            return (b + .05) / (a + .05)
        for rgb in ((0, 0, 0), (255, 255, 255), (190, 230, 255), (217, 119, 87), (255, 107, 107), (128, 128, 128), (255, 210, 60), (40, 70, 85)):
            for name, color in main.pick_colors(plain(*rgb), "top-center").items():
                if name != "edge":
                    self.assertGreaterEqual(contrast(color, rgb), main.READABLE, (name, color, rgb))
        dark = main.pick_colors(plain(0, 0, 0), "top-center")
        self.assertEqual(dark, {"crab": "#d97757", "error": "#ff6b6b", "hint": "#ffffff", "edge": "#1c0f0a"})
        self.assertEqual(main.pick_colors(plain(255, 255, 255), "top-center")["hint"], "#1c0f0a")
        half = bytes(3 * main.THUMB_W * 20) + b"\xff" * (3 * main.THUMB_W * 20)  # dark above, bright below
        self.assertNotEqual(main.pick_colors(half, "top-left")["error"], main.pick_colors(half, "bottom-left")["error"])
        self.assertEqual(len(main.grey(half)), main.THUMB_W * main.THUMB_H)

    def test_mark_colors(self):
        """Yellow unless the edge lies on something like it; a mark keeps its colour when more arrive."""
        def plain(*rgb): return bytes(rgb) * (main.THUMB_W * main.THUMB_H)
        mark = {"type": "box", "label": "", "x1": .2, "y1": .2, "x2": .5, "y2": .6}
        def color(thumb, **k): return main.color_marks([{**mark, **k}], thumb)[0]["color"]
        self.assertEqual(color(plain(20, 30, 25)), main.MARK_COLORS[0])
        for rgb in ((255, 210, 60), (255, 190, 80), (230, 200, 120), (255, 255, 255), (60, 220, 255), (255, 106, 213), (141, 255, 90)):
            got = color(plain(*rgb))
            self.assertGreaterEqual(main.math.dist(main.lab(*bytes.fromhex(got[1:])), main.lab(*rgb)), main.DISTINCT, rgb)
        half = bytes(3 * main.THUMB_W * 20) + bytes((255, 210, 60)) * (main.THUMB_W * 20)
        low = {**mark, "y1": .6, "y2": .9}
        alone, both = main.color_marks([dict(mark, y2=.4)], half), main.color_marks([dict(mark, y2=.4), low], half)
        self.assertEqual(alone[0], both[0]); self.assertNotEqual(both[0]["color"], both[1]["color"])
        self.assertTrue(color(half, x1=1, x2=1, y1=1, y2=1))  # a point in the last corner

    def test_look(self):
        dark, light = bytes(main.THUMB_W * main.THUMB_H), bytes([200]) * (main.THUMB_W * main.THUMB_H)
        shots = [dark, light, light, None]

        async def glance():
            return shots.pop(0)

        async def go():
            p = main.Plugin(); await p._main(); p.asked_thumb = p.prev_thumb = dark
            real, main.glance = main.glance, glance
            try:
                return [tuple((await p.look([])).values()) for _ in range(4)]
            finally:
                main.glance = real
                await p._unload()
        self.assertEqual(asyncio.run(go()), [(False, True), (True, False), (True, True), (False, True)])

    def test_conversation(self):
        """Against a fake Claude: streaming, notes, no old screenshots, cancelling."""
        home = tempfile.mkdtemp()
        os.makedirs(home + "/.local/bin")
        exe = home + "/.local/bin/claude"
        with open(exe, "w") as f:
            f.write(f"#!{sys.executable}\n" + FAKE_CLAUDE)
        os.chmod(exe, 0o755)

        async def fake_capture():
            return b"jpeg", 100, 100, bytes(3 * main.THUMB_W * main.THUMB_H)

        async def go():
            p = main.Plugin(); await p._main()
            real, main.capture = main.capture, fake_capture
            main.decky.DECKY_USER_HOME, old_home = home, main.decky.DECKY_USER_HOME
            try:
                first = await p.analyze("G", "", False, 1)
                pid = p.worker.proc.pid
                self.assertEqual((first["hint"], p.notes["G"]), ("turn 1 notes no", "N1"))
                self.assertNotIn("notes", first)
                self.assertIn(("partial", 1, "turn 1", []), events)
                second = await p.analyze("G", "", False, 2)
                self.assertEqual(second["hint"], "turn 1 notes yes")  # it forgot turn 1 but has the notes
                slow = asyncio.create_task(p.analyze("G", "slow", False, 3))
                await asyncio.sleep(.3)
                await p.cancel(99)
                self.assertFalse(p.cancelled)
                await p.cancel(3)
                self.assertEqual(await asyncio.wait_for(slow, 3), {"cancelled": True})
                self.assertEqual((await p.analyze("G", "", False, 4))["hint"], "turn 1 notes yes")
                self.assertEqual(p.worker.proc.pid, pid)
                self.assertEqual(main.Plugin._load_notes(p), {"G": "N1"})
                await p.clear_notes("G")
                self.assertEqual(p._load_notes(), {})
            finally:
                main.capture, main.decky.DECKY_USER_HOME = real, old_home
                await p._unload()
        asyncio.run(go())

    def test_buttons(self):
        r = bytearray(64); r[10] = 1
        self.assertTrue(main.Buttons.pressed(r, "R5")); self.assertFalse(main.Buttons.pressed(r, "L5"))

    def test_old_voice_files_are_removed(self):
        """Files and the setting of the dropped voice feature go; the player's own data stays."""
        async def go():
            for name in ("voice-1", "voice-1.part", "other"):
                os.makedirs(os.path.join(TMP, name), exist_ok=True)
            open(TMP + "/voice-1/model.onnx", "w").close()
            os.makedirs(TMP + "/settings", exist_ok=True)
            with open(TMP + "/settings/settings.json", "w") as f:
                json.dump({"hotkey": "R4", "voice_key": "L4"}, f)
            p = main.Plugin(); await p._main(); await p._unload()
            return p.settings
        settings = asyncio.run(go())
        self.assertEqual([os.path.exists(os.path.join(TMP, n)) for n in ("voice-1", "voice-1.part", "other")], [False, False, True])
        self.assertEqual((settings["hotkey"], "voice_key" in settings), ("R4", False))

    def test_settings(self):
        async def go():
            p = main.Plugin(); p.settings = dict(main.DEFAULTS)
            await p.set_setting("model", "evil"); await p.set_setting("effort", "evil"); await p.set_setting("x", 1); await p.set_setting("interval", 20)
            return p._load()
        got = asyncio.run(go())
        self.assertEqual((got["interval"], got["model"], got["effort"], "x" in got), (20, main.MODELS[0], "low", False))


@unittest.skipUnless(os.environ.get("LIVE"), "set LIVE=1 to ask the real Claude (uses your plan)")
class Live(unittest.TestCase):
    """A drawn picture instead of the screen: a red door at (900,200)-(1100,600)."""

    def test_live(self):
        async def fake_capture():
            jpeg = await main.run("/usr/bin/ffmpeg", "-v", "error", "-f", "lavfi", "-i",
                                  "color=c=0x305030:s=1280x800,drawbox=x=900:y=200:w=200:h=400:color=red:t=fill",
                                  "-frames:v", "1", "-f", "mjpeg", "-")
            return (jpeg, *main.jpeg_size(jpeg), bytes(3 * main.THUMB_W * main.THUMB_H))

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
                self.assertEqual(len([e for e in events if e[0] == "captured"]), 2)
            finally:
                main.capture = real
                pid = p.worker.proc.pid
                await p._unload()
            self.assertFalse(os.path.exists(f"/proc/{pid}"))
        asyncio.run(go())


if __name__ == "__main__":
    unittest.main()
