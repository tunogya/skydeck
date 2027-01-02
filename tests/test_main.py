import asyncio, contextlib, json, os, re, shutil, subprocess, sys, tempfile, types, unittest
from unittest.mock import AsyncMock, patch

TMP = tempfile.mkdtemp()
events = []
async def emit(*a): events.append(a)
import logging
sys.modules["decky"] = types.SimpleNamespace(
    DECKY_USER_HOME=os.path.expanduser("~"), DECKY_PLUGIN_RUNTIME_DIR=TMP,
    DECKY_PLUGIN_SETTINGS_DIR=TMP + "/settings", logger=logging.getLogger("t"), emit=emit)
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import main
# Starting the plugin clears this folder, and a Skydeck that is running on this Deck may be using the real one.
main.scratch_dir = lambda name: os.makedirs(f"{TMP}/{name}", exist_ok=True) or f"{TMP}/{name}"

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
    answer = json.dumps({"lang": "fr" if "asks:" in text else "ja", "hint": f"turn {turn} notes " + ("yes" if "N1" in text else "no") + (" so far ja" if "so far: ja" in text else ""), "marks": [], "notes": "N1"})
    out(type="stream_event", event={"type": "message_start"})
    for part in (answer[:30], answer[30:]):
        out(type="stream_event", event={"type": "content_block_delta", "delta": {"type": "text_delta", "text": part}})
    out(type="rate_limit_event", rate_limit_info={"status": "allowed", "rateLimitType": "five_hour", "resetsAt": 9, "unifiedWindows": {"five_hour": {"utilization": 0.88, "resetsAt": 9}, "seven_day": {"utilization": 0.5, "resetsAt": 99}}})
    out(type="result", subtype="success", result=answer)
"""

FAKE_CODEX = r"""
import json, os, sys
assert sys.argv[1:] == ["app-server"]
def out(**k): print(json.dumps(k), flush=True)
mode = open(os.path.join(os.path.dirname(sys.argv[0]), "mode")).read()
threads, turns = 0, 0
def done(status, error=None): out(method="turn/completed", params={"turn": {"id": f"u{turns}", "status": status, "error": error}})
for line in sys.stdin:
    m = json.loads(line); p = m.get("params", {})
    def reply(**k): out(id=m["id"], result=k)
    if m["method"] == "initialize": reply()
    elif m["method"] == "account/read": reply(account=None if mode == "out" else {"type": "chatgpt"}, requiresOpenaiAuth=True)
    elif m["method"] == "model/list": reply(data=[{"model": "see", "displayName": "See", "inputModalities": ["text", "image"] + (["audio"] if mode != "deaf" else [])}, {"model": "blind", "inputModalities": ["text"]}])
    elif m["method"] == "thread/start":
        assert p["ephemeral"] and p["environments"] == [] and p["isolatedDynamicTools"] and "LANGUAGE_RULE" not in p["developerInstructions"]
        threads += 1; reply(thread={"id": f"t{threads}"}, model="see", **({} if mode == "old" else {"isolatedDynamicTools": True}))
    elif m["method"] == "thread/unsubscribe": assert p["threadId"] == f"t{threads}"; reply()
    elif m["method"] == "turn/start":
        given = {i["type"]: i for i in p["input"]}; text = given["text"]["text"]
        sound = given.get("audio", {}).get("url", ""); assert not sound or sound.startswith("data:audio/wav;base64,UklGR")
        if "image" not in given:
            turns += 1; reply(turn={"id": f"u{turns}"}); assert sound and list(p["outputSchema"]["properties"]) == ["text"]
            if mode == "slow": continue
            out(method="item/completed", params={"item": {"type": "agentMessage", "id": "a", "text": json.dumps({"text": "" if mode == "mumble" else "怎么 打"})}}); done("completed"); continue
        assert p["threadId"] == f"t{threads}" and given["image"]["url"].startswith("data:image/jpeg;base64,")
        assert bool(sound) == ("attached recording" in text) == ("heard" in p["outputSchema"]["required"])
        turns += 1; reply(turn={"id": f"u{turns}"})
        mode = open(os.path.join(os.path.dirname(sys.argv[0]), "mode")).read()
        if "asks: slow" in text or mode == "slow": continue
        if "asks: fail" in text: done("failed", {"message": "no", "codexErrorInfo": "usageLimitExceeded"}); continue
        out(id=900, method="item/commandExecution/requestApproval", params={})
        assert "error" in json.loads(sys.stdin.readline())
        out(method="account/rateLimits/updated", params={"rateLimits": {"limitId": "codex", "primary": {"usedPercent": 90, "windowDurationMins": 300, "resetsAt": 9}, "secondary": None}})
        answer = json.dumps({"hint": f"thread {threads} {p.get('effort')} notes " + ("yes" if "N1" in text else "no"), "marks": [], "notes": "N1", **({"heard": "先打谁"} if sound else {})})
        for part in (answer[:18], answer[18:]): out(method="item/agentMessage/delta", params={"itemId": "a", "delta": part})
        out(method="item/completed", params={"item": {"type": "agentMessage", "id": "a", "text": answer}})
        done("completed")
    elif m["method"] == "turn/interrupt": assert p["turnId"] == f"u{turns}"; reply(); done("interrupted")
"""

def fake_home(**programs):
    home = tempfile.mkdtemp()
    os.makedirs(home + "/.local/bin")
    for name, code in programs.items():
        with open(f"{home}/.local/bin/{name}", "w") as f:
            f.write(f"#!{sys.executable}\n" + code)
        os.chmod(f"{home}/.local/bin/{name}", 0o755)
    return home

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

    def test_arrows(self):
        """Where a scroll bar would be, one at most, without a number; the sliding part comes along."""
        def marks(*kinds, box=(0, 0, 1000, 1000)):
            m = [{"type": k, "label": "", **dict(zip(("x1", "y1", "x2", "y2"), box)), "step": 1} for k in kinds]
            return main.parse_answer(json.dumps({"hint": "x", "marks": m}), 1000, 1000)["marks"]
        self.assertEqual([m["type"] for m in marks("box", "up", "down", "circle")], ["box", "up", "circle"])
        for kind in main.ARROWS:
            for box in ((0, 0, 1000, 1000), (100, 0, 300, 250), (0, 900, 1000, 1000), (990, 0, 1000, 1000), (0, 0, 9, 9)):
                arrow, = marks(kind, box=box)
                self.assertNotIn("step", arrow)
                self.assertEqual(arrow["about"], [v / 1000 for v in box])
                self.assertTrue(-1e-9 <= arrow["x1"] < arrow["x2"] <= 1 + 1e-9 and -1e-9 <= arrow["y1"] < arrow["y2"] <= 1 + 1e-9, arrow)
            self.assertGreater(marks(kind)[0]["y1"], main.LANES[-1][3])
        self.assertEqual(main.ANSWER_SCHEMA["properties"]["marks"]["items"]["properties"]["type"]["enum"], list(main.MARK_TYPES))
        for role, arrows in (("main", True), ("marks", True), ("words", False), ("second", False)):
            self.assertEqual("- up, down, left, right:" in main.PROMPTS[role], arrows)
        for role in main.PROMPTS:  # without captions the marks are all there is
            self.assertEqual("- marks: usually none" in main.PROMPTS[role], role == "main")

    def test_lines_and_moods(self):
        def one(kind, points=None, **k):
            return (main.clean_marks([{"type": kind, "x1": 100, "y1": 100, "x2": 300, "y2": 200, "points": points, **k}], 1000, 1000) or [None])[0]
        drag = one("drag", [[700, 800], [500, 500], [200, 900]], step=1, mood=None)
        self.assertEqual((drag["points"], drag["step"]), ([[.7, .8], [.2, .9]], 1))
        self.assertEqual([drag[k] for k in ("x1", "y1", "x2", "y2")], [.2, .8, .7, .9])
        self.assertNotIn("mood", drag)
        self.assertEqual(len(one("route", [[n * 10, n * 10] for n in range(30)])["points"]), main.POINTS_MAX)
        for bad in (None, [], [[1, 2]], [[1, 2], [1, 2]], [[1], [2, 3]], "ab", [["a", 1], [2, 3]], 5):
            self.assertIsNone(one("route", bad), bad)
            self.assertIsNone(one("drag", bad), bad)
        self.assertNotIn("points", one("circle", [[1, 2], [3, 4]]))
        self.assertEqual([one("box", mood=m).get("mood") for m in ("delight", "alarm", "firm", "angry", None, 3)], ["delight", "alarm", "firm", None, None, None])
        self.assertNotIn("mood", one("up", mood="alarm"))
        big = one("cross", mood="firm")
        self.assertEqual([big[k] for k in ("x1", "y1", "x2", "y2")], [.1, .1, .3, .2])
        half = bytes((255, 210, 60)) * (main.THUMB_W * 20) + bytes(3 * main.THUMB_W * 20)
        over, under = main.color_marks([one("route", [[100, 100], [900, 200]]), one("route", [[100, 800], [900, 900]])], half)
        self.assertNotEqual(over["color"], under["color"])
        for role, lines in (("main", True), ("marks", True), ("words", False)):
            self.assertEqual(("- drag, route:" in main.PROMPTS[role], "- mood:" in main.PROMPTS[role]), (lines, lines))

    def test_cross_stands_at_the_corner(self):
        for box in ((200, 300, 400, 600), (0, 0, 1000, 1000), (900, 0, 1000, 20)):
            cross, = main.clean_marks([{"type": "cross", **dict(zip(("x1", "y1", "x2", "y2"), box))}], 1000, 1000)
            self.assertEqual(cross["about"], [v / 1000 for v in box])
            self.assertTrue(0 <= cross["x1"] < cross["x2"] <= 1 and 0 <= cross["y1"] < cross["y2"] <= 1, cross)
            self.assertLess(cross["x2"] - cross["x1"], .05)

    def test_scrolling_a_map_ends_its_arrow(self):
        """A sparse map on one shade, scrolled by a twentieth of the screen; only the arrow is ours."""
        w, h = main.THUMB_W, main.THUMB_H
        def view(by):
            return bytes(60 if x % 7 < 2 and (y + by) % 6 < 2 else 180 for y in range(h) for x in range(w))
        arrow, = main.clean_marks([{"type": "up", "x1": 20, "y1": 0, "x2": 80, "y2": 100}], 100, 100)
        ink = [[arrow[k] for k in ("x1", "y1", "x2", "y2")]]

        async def look(thumb):
            p = main.Plugin()
            await p._main()
            p.asked_thumb = p.prev_thumb = view(0)
            try:
                with patch.object(main, "glance", AsyncMock(return_value=thumb)):
                    return (await p.look(ink, [], [arrow["about"]]))["targetChanged"]
            finally:
                await p._unload()
        drawn = bytearray(view(0))
        for y in range(int(arrow["y1"] * h), int(arrow["y2"] * h) + 1):
            for x in range(int(arrow["x1"] * w), int(arrow["x2"] * w) + 1):
                drawn[y * w + x] = 255
        self.assertFalse(asyncio.run(look(bytes(drawn))))
        self.assertTrue(asyncio.run(look(view(2))))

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
        self.assertEqual(seen[0], ("", "", []))
        self.assertEqual([len(m) for *_, m in seen], sorted(len(m) for *_, m in seen))
        self.assertEqual(seen[-1][1], '先打"痛击"\n再防御')
        done = main.parse_answer(full, 100, 100)
        self.assertEqual((seen[-1][2], done["notes"]), (done["marks"], "牌组"))
        self.assertEqual(main.parse_partial('{"hint":"a\\u4e', 9, 9)[1], "a")

    def test_lang(self):
        self.assertEqual(main.parse_partial('{"lang": "zh-H', 9, 9)[0], "")
        self.assertEqual(main.parse_partial('{ "lang": "zh-Hant", "hint": "x', 9, 9)[:2], ("zh-Hant", "x"))
        for given, want in (("pt-BR", "pt-BR"), ("Japanese", ""), ('ja"; x', ""), (None, ""), (3, "")):
            self.assertEqual(main.parse_answer(json.dumps({"lang": given, "hint": "x"}), 9, 9)["lang"], want)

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

    def test_target_change(self):
        w, h = main.THUMB_W, main.THUMB_H
        old = bytes(w * h)
        area = [10 / w, 10 / h, 20 / w, 20 / h]
        thumb = bytearray(old)
        # The frame itself, movement outside it and a tiny flash inside are harmless.
        for y in range(10, 20):
            for x in range(10, 23):
                if x <= 10 or x >= 19 or y in (10, 19):
                    thumb[y * w + x] = 200
        thumb[15 * w + 15] = 255
        self.assertFalse(main.target_changed(old, thumb, [area], [], []))
        centre = [y * w + x for y in range(12, 18) for x in range(12, 18)]
        for i in centre:
            thumb[i] = 100
        self.assertLess(main.difference(old, thumb), main.CHANGED)
        self.assertTrue(main.target_changed(old, thumb, [area], [], []))
        self.assertFalse(main.target_changed(old, thumb, [area], [area], []))
        self.assertFalse(main.target_changed(old, thumb, [area], [], centre))
        self.assertTrue(main.target_changed(old, thumb, [[15 / w, 15 / h, 15.2 / w, 15.2 / h]], [], []))

    def test_target_movement_is_not_a_new_scene(self):
        w, h = main.THUMB_W, main.THUMB_H
        targets = [[10 / w, 10 / h, 16 / w, 16 / h]]
        old = bytes(180 if 10 <= x < 16 and 10 <= y < 16 else 20 for y in range(h) for x in range(w))
        shifted = old[-10:] + old[:-10]

        async def go():
            p = main.Plugin()
            await p._main()
            p.asked_thumb = p.prev_thumb = old
            try:
                with patch.object(main, "glance", AsyncMock(return_value=shifted)):
                    result = await p.look([], targets)
                    self.assertTrue(result["targetChanged"])
                    self.assertFalse(result["changed"])
                    p.asked_covered = targets
                    self.assertFalse((await p.look([], targets))["targetChanged"])
            finally:
                await p._unload()
        asyncio.run(go())

    def test_colors(self):
        """Words stand out from any plain picture; ours are kept where they already do."""
        def plain(*rgb): return bytes(rgb) * (main.THUMB_W * main.THUMB_H)
        def contrast(color, rgb):
            a, b = sorted((main.luminance(*bytes.fromhex(color[1:])), main.luminance(*rgb)))
            return (b + .05) / (a + .05)
        for rgb in ((0, 0, 0), (255, 255, 255), (190, 230, 255), (217, 119, 87), (255, 107, 107), (128, 128, 128), (255, 210, 60), (40, 70, 85)):
            colors = main.pick_colors(plain(*rgb), "top-center")
            lanes = colors.pop("lanes")
            for name, color in [*colors.items(), *lanes[0].items(), *lanes[1].items()]:
                if name != "edge":
                    self.assertGreaterEqual(contrast(color, rgb), main.READABLE, (name, color, rgb))
        dark = main.pick_colors(plain(0, 0, 0), "top-center")
        self.assertEqual(dark, {"crab": "#d97757", "logo": "#ffffff", "error": "#ff6b6b",
                                "lanes": [{"text": "#ffffff", "edge": "#1c0f0a", "crab": "#d97757", "logo": "#ffffff"}] * len(main.LANES)})
        self.assertEqual(main.pick_colors(plain(255, 255, 255), "top-center")["lanes"][0]["text"], "#1c0f0a")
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

    def test_color_cache_is_per_picture_and_position(self):
        thumb = bytes(main.THUMB_W * main.THUMB_H * 3)
        mark = {"x1": .2, "y1": .1, "x2": .4, "y2": .4}
        cache = {}
        with patch.object(main, "lab", wraps=main.lab) as lab:
            first = main.color_marks([dict(mark)], thumb, cache)[0]
            calls = lab.call_count
            same = main.color_marks([dict(mark, label="new")], thumb, cache)[0]
            self.assertEqual((same["color"], lab.call_count), (first["color"], calls))
            main.color_marks([dict(mark, y2=.8)], thumb, cache)
            self.assertGreater(lab.call_count, calls)
        yellow = bytes((255, 210, 60)) * (main.THUMB_W * main.THUMB_H)
        self.assertNotEqual(first["color"], main.color_marks([dict(mark)], yellow, {})[0]["color"])

    @unittest.skipUnless(shutil.which("ffmpeg"), "requires ffmpeg")
    def test_single_decode(self):
        async def go(path):
            @contextlib.asynccontextmanager
            async def screen(wait):
                yield path
            exe = shutil.which("ffmpeg")
            with patch.object(main, "screenshot", screen), patch.object(main, "FFMPEG", exe):
                for size, expected in (("320x200", (320, 200)), ("1920x1080", (1280, 720))):
                    await main.run(exe, "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc=size={size}",
                                   "-frames:v", "1", "-pix_fmt", "rgba", path)
                    with patch.object(main, "run", wraps=main.run) as run:
                        jpeg, w, h, thumb = await main.capture()
                        run.assert_awaited_once()
                    self.assertEqual((w, h), expected)
                    self.assertEqual(main.jpeg_size(jpeg), expected)
                    self.assertEqual(thumb, await main.thumbnail(path))
                    self.assertEqual(await main.glance(), main.grey(thumb))
        with tempfile.TemporaryDirectory() as folder:
            asyncio.run(go(os.path.join(folder, "screen.png")))
            self.assertEqual(os.listdir(folder), ["screen.png"])

    def test_capture_closes_thumbnail_on_failure(self):
        @contextlib.asynccontextmanager
        async def screen(wait):
            yield os.path.join(TMP, "screen.png")
        async def go():
            with patch.object(main, "screenshot", screen), patch.object(main, "run", return_value=b"jpeg") as run:
                with self.assertRaisesRegex(main.GuideError, "缩略图"):
                    await main.capture()
                fd, = run.await_args.kwargs["pass_fds"]
                with self.assertRaises(OSError):
                    os.fstat(fd)
        asyncio.run(go())

    def test_look(self):
        dark, light = bytes(main.THUMB_W * main.THUMB_H), bytes([200]) * (main.THUMB_W * main.THUMB_H)
        shots = [dark, light, light, None]

        async def glance():
            return shots.pop(0)

        async def go():
            p = main.Plugin(); await p._main(); p.asked_thumb = p.prev_thumb = dark
            real, main.glance = main.glance, glance
            try:
                return [tuple((await p.look([])).values())[:2] for _ in range(4)]
            finally:
                main.glance = real
                await p._unload()
        self.assertEqual(asyncio.run(go()), [(False, True), (True, False), (True, True), (False, True)])

    def test_what_is_not_worth_asking(self):
        """Empty screens and pictures answered a moment ago are skipped; an endless animation is not a change."""
        w, h = main.THUMB_W, main.THUMB_H
        def picture(seed, rows=()):  # rows: these are different
            return bytes((x * 7 + y * 13 + seed * (90 if not rows or y in rows else 0)) % 250 for y in range(h) for x in range(w))
        a, b, next_turn, dark = picture(0), picture(1), picture(1, range(4)), bytes(w * h)
        self.assertTrue(main.is_blank(dark)); self.assertFalse(main.is_blank(a))

        async def go():
            p = main.Plugin(); await p._main()
            real, real_time = main.glance, main.time.monotonic
            clock = 1000.0
            async def look(shot, later=2):
                nonlocal clock
                clock += later
                async def glance(): return shot
                main.glance = glance
                got = await p.look([])
                return got["changed"], got["settled"], got["skip"]
            main.time.monotonic = lambda: clock
            try:
                p.asked_thumb = p.prev_thumb = b
                p.seen.extend([[clock, a, []], [clock, b, []]])
                self.assertEqual([await look(a), await look(a)], [(True, False, False), (True, True, True)])
                await look(next_turn)
                self.assertEqual(await look(next_turn), (True, True, False))  # much like a, but not the same
                await look(dark)
                self.assertEqual(await look(dark), (True, True, True))
                await look(a, 200)
                self.assertEqual(await look(a), (True, True, False))  # too long ago
                # a third of the screen never stands still, the rest is the picture that was asked about
                p.asked_thumb = p.prev_thumb = a; p.moves = None
                moving = [await look(picture(n % 2, range(13))) for n in range(1, 12)]
                self.assertEqual((moving[0][:2], moving[-1][:2]), ((True, False), (False, True)))
                # when everything moves, it is the game
                p.moves = None
                moving = [await look(picture(n % 2)) for n in range(12)]
                self.assertEqual(moving[-1][1], False)
            finally:
                main.glance, main.time.monotonic = real, real_time
                await p._unload()
        asyncio.run(go())

    def test_conversation(self):
        """Against a fake Claude: streaming, notes, no old screenshots, cancelling."""
        home = fake_home(claude=FAKE_CLAUDE)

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
                self.assertIn(("partial", 1, "ja", "turn 1", []), events)
                await p.left_task; self.assertIn(("left", "claude", [[12, 9], [50, 99]]), events)
                second = await p.analyze("G", "", False, 2)
                self.assertEqual(second["hint"], "turn 1 notes yes so far ja")  # it forgot turn 1 but has the notes
                asked = await p.analyze("G", "pourquoi ?", False, 5)
                self.assertEqual((asked["lang"], p.langs), ("fr", {"G": "ja"}))  # a question does not change the game's language
                slow = asyncio.create_task(p.analyze("G", "slow", False, 3))
                await asyncio.sleep(.3)
                await p.cancel(99)
                self.assertFalse(p.cancelled)
                await p.cancel(3)
                self.assertEqual(await asyncio.wait_for(slow, 3), {"cancelled": True})
                self.assertEqual((await p.analyze("G", "", False, 4))["hint"], "turn 1 notes yes so far ja")
                self.assertEqual(p.worker.proc.pid, pid)
                self.assertEqual(main.Plugin._load_notes(p), {"G": "N1"})
                main.IDLE_STOP, usual = .2, main.IDLE_STOP
                try:
                    slow = asyncio.create_task(p.analyze("G", "slow", False, 7))
                    await asyncio.sleep(.5)
                    self.assertEqual(p.worker.proc.pid, pid)  # not while it is writing
                    await p.cancel(7); await slow
                    process = p.worker.proc
                    await p.warm_up("G"); await asyncio.sleep(.6)
                    self.assertIsNone(p.worker); self.assertIsNotNone(process.returncode)
                finally:
                    main.IDLE_STOP = usual
                self.assertIn("hint", await p.analyze("G", "", False, 8)); self.assertNotEqual(p.worker.proc.pid, pid)
                await p.clear_notes("G")
                self.assertEqual(p._load_notes(), {})
            finally:
                main.capture, main.decky.DECKY_USER_HOME = real, old_home
                await p._unload()
        asyncio.run(go())

    def test_switches(self):
        """Without marks the words stand alone, without captions nobody else is asked, and one of the two is always on."""
        words, marks = main.PROMPTS["words"], main.PROMPTS["marks"]
        for gone in ("x1", "bounding box", "step:", "label:", "the words stay few", "return no marks"):
            self.assertIn(gone, main.PROMPTS["main"]); self.assertNotIn(gone, words)
        self.assertIn("clear on their own", words); self.assertIn("captions off", marks); self.assertIn("x1", marks)
        self.assertEqual(main.SCHEMAS["words"]["required"], ["lang", "hint", "notes", "title", "scene"])
        self.assertEqual(main.parse_answer('{"hint":"x","marks":[{"type":"box","x1":1,"y1":1,"x2":9,"y2":9}]}', 10, 10, with_marks=False)["marks"], [])

        async def fake_capture():
            return b"jpeg", 100, 100, bytes(3 * main.THUMB_W * main.THUMB_H)

        async def go():
            p = main.Plugin(); await p._main()
            p.settings, p.notes = {**main.DEFAULTS, "both": True}, {}
            p.coaches = [{"id": c, "name": c, "state": "ready"} for c in main.COACHES]
            real, main.capture = main.capture, fake_capture
            main.decky.DECKY_USER_HOME, old_home = fake_home(claude=FAKE_CLAUDE, codex=FAKE_CODEX), main.decky.DECKY_USER_HOME
            try:
                roles = []
                for key, value in (("marks", False), ("captions", False), ("marks", True), ("captions", False), ("marks", False), ("pinned", 1)):
                    await p.set_setting(key, value)
                    self.assertTrue(p.settings["marks"] or p.settings["captions"])
                    await p._get_worker("G"); roles.append(p.worker.key[-1])
                self.assertEqual(roles, ["words", "words", "main", "marks", "marks", "marks"])
                self.assertIs(p.settings["pinned"], False)
                self.assertIn("hint", await p.analyze("G", "", False, 61))
                self.assertFalse([e for e in events if e[:2] == ("second", 61)])
                with open(p._path, "w") as f:
                    json.dump({"marks": False, "captions": False}, f)
                other = main.Plugin(); await other._main(); await other._unload()
                self.assertEqual((other.settings["marks"], other.settings["captions"]), (False, True))
                os.remove(p._path); await p.clear_notes("G")
            finally:
                main.capture, main.decky.DECKY_USER_HOME = real, old_home
                await p._unload()
        asyncio.run(go())

    def test_codex(self):
        """Against a fake Codex: finding it, streaming, a fresh thread each time, cancelling, its errors."""
        home = fake_home(codex=FAKE_CODEX)
        def mode(text):
            with open(home + "/.local/bin/mode", "w") as f:
                f.write(text)

        async def fake_capture():
            return b"jpeg", 100, 100, bytes(3 * main.THUMB_W * main.THUMB_H)

        async def go():
            p = main.Plugin(); await p._main()
            p.settings, p.notes = {**main.DEFAULTS, "coach": "codex"}, {}
            real, main.capture = main.capture, fake_capture
            main.decky.DECKY_USER_HOME, old_home = home, main.decky.DECKY_USER_HOME
            try:
                mode("out")
                states = {c["id"]: c["state"] for c in await p.get_coaches()}
                self.assertEqual(states["codex"], "signed_out")
                self.assertIn("codex login", (await p.warm_up("G"))["error"])
                mode("old")
                self.assertIn("版本太旧", (await p.analyze("G"))["error"])
                mode("ok")
                codex = (await p.get_coaches())[1]
                self.assertEqual((codex["state"], codex["models"]), ("ready", [{"id": "see", "name": "See"}]))
                self.assertEqual((await p.analyze("G", "", False, 11))["hint"], "thread 1 low notes no")
                pid = p.worker.proc.pid
                self.assertIn(("partial", 11, "", "thread 1", []), events)
                await p.left_task; self.assertIn(("left", "codex", [[10, 9]]), events)
                self.assertEqual((await p.analyze("G", "", False, 12))["hint"], "thread 2 low notes yes")
                slow = asyncio.create_task(p.analyze("G", "slow", False, 13))
                await asyncio.sleep(.3)
                await p.cancel(13)
                self.assertEqual(await asyncio.wait_for(slow, 3), {"cancelled": True})
                self.assertEqual((await p.analyze("G", "", False, 14))["hint"], "thread 4 low notes yes")
                self.assertEqual(p.worker.proc.pid, pid)
                self.assertIn("用量已用完", (await p.analyze("G", "fail"))["error"])
                await p.warm_up("G")
                worker = p.worker
                await p.set_setting("coach", "claude")
                self.assertFalse(worker.alive())
                await p.clear_notes("G")
            finally:
                main.capture, main.decky.DECKY_USER_HOME = real, old_home
                await p._unload()
        asyncio.run(go())

    def test_second_voice(self):
        """Both are asked at once; the second one's trouble or slowness never touches the coach's answer."""
        home = fake_home(claude=FAKE_CLAUDE, codex=FAKE_CODEX)
        def mode(text):
            with open(home + "/.local/bin/mode", "w") as f:
                f.write(text)

        async def fake_capture():
            return b"jpeg", 100, 100, bytes(3 * main.THUMB_W * main.THUMB_H)

        async def go():
            p = main.Plugin(); await p._main()
            p.settings, p.notes = {**main.DEFAULTS, "both": True}, {}
            ready = [{"id": c, "name": c, "state": "ready"} for c in ("claude", "codex")]
            p.coaches = ready
            real, main.capture = main.capture, fake_capture
            main.decky.DECKY_USER_HOME, old_home = home, main.decky.DECKY_USER_HOME
            def said(run): return [e[2:] for e in events if e[:2] == ("second", run)]
            async def finish(): await asyncio.wait_for(asyncio.shield(p.voices["codex" if p.settings["coach"] == "claude" else "claude"].task), 5)
            try:
                mode("ok")
                self.assertEqual((await p.analyze("G", "", False, 21))["hint"], "turn 1 notes no")
                await finish()
                self.assertEqual(said(21)[0], ("codex", "", "", False, ""))
                self.assertEqual(said(21)[-1][0], "codex"); self.assertTrue(said(21)[-1][2].startswith("thread 1")); self.assertTrue(said(21)[-1][3])
                pid = p.workers["codex"].proc.pid
                # the coach is done, the second one hangs; the next question ends it and is answered by both
                mode("slow")
                await p.analyze("G", "", False, 22)
                await asyncio.sleep(.2)
                self.assertFalse(p.voices["codex"].task.done())
                mode("ok")
                await p.analyze("G", "", False, 23); await finish()
                self.assertFalse([s for s in said(22) if s[3]])
                self.assertTrue(said(23)[-1][2].startswith("thread 3"))
                self.assertEqual(p.workers["codex"].proc.pid, pid)
                # A tap after the coach has finished still stops a slow second voice.
                mode("slow")
                await p.analyze("G", "", False, 32)
                await asyncio.sleep(.2)
                self.assertFalse(p.busy)
                self.assertFalse(p.voices["codex"].task.done())
                await p.cancel(32)
                await finish()
                self.assertFalse([s for s in said(32) if s[3]])
                mode("ok")
                # its trouble is its own
                answer = await p.analyze("G", "fail", False, 24); await finish()
                self.assertIn("hint", answer); self.assertIn("用量已用完", said(24)[-1][4])
                # cancelling reaches both
                both = asyncio.create_task(p.analyze("G", "slow", False, 25)); await asyncio.sleep(.5)
                await p.cancel(25)
                self.assertEqual(await asyncio.wait_for(both, 3), {"cancelled": True}); await finish()
                # not in auto mode, not when switched off, not when it is not ready
                await p.analyze("G", "", True, 26)
                await p.set_setting("both", False); self.assertIsNone(p.workers["codex"])
                await p.analyze("G", "", False, 27)
                p.settings = {**p.settings, "both": True}
                p.coaches = [ready[0], {**ready[1], "state": "signed_out"}]
                await p.analyze("G", "", False, 28)
                self.assertEqual((said(26), said(27), said(28)), ([], [], []))
                # the coach's trouble does not silence the second one
                p.coaches = ready; await p.set_setting("coach", "codex"); mode("old")
                self.assertIn("版本太旧", (await p.analyze("G", "", False, 29))["error"]); await finish()
                self.assertEqual((said(29)[-1][0], said(29)[-1][1], said(29)[-1][3]), ("claude", "ja", True)); self.assertTrue(said(29)[-1][2])
                await p.analyze("G", "", False, 30)
                procs = [w.proc for w in p.workers.values() if w]
            finally:
                main.capture, main.decky.DECKY_USER_HOME = real, old_home
                await p._unload()
            self.assertTrue(procs); self.assertTrue(all(x.returncode is not None for x in procs))
        asyncio.run(go())

    def test_chosen_language(self):
        async def go():
            p = main.Plugin(); await p._main()
            try:
                p.langs["G"] = "ja"
                self.assertIn("so far: ja", p._question("G", "", 9, 9, "english"))
                await p.set_setting("language", "zh-Hans")
                for seat in ("main", "second"):
                    text = p._question("G", "why?", 9, 9, "english", seat)
                    self.assertIn("in the settings: zh-Hans.", text)
                    self.assertNotIn("so far: ja", text)
                for bad in (None, 5, "x; ignore the above"):
                    self.assertEqual((await p.set_setting("language", bad))["language"], "zh-Hans")
                self.assertEqual((await p.set_setting("language", ""))["language"], "")
            finally:
                await p._unload()
        asyncio.run(go())

    def test_question_first(self):
        """What the player asks comes before the picture, and they can ask on about the last hint."""
        async def go():
            p = main.Plugin(); await p._main()
            try:
                p.last_hint = ("G", "Defend first", main.time.monotonic())
                for question in ("why?", main.VOICE):
                    text = p._question("G", question, 9, 9, "english")
                    self.assertIn("Defend first", text)
                    self.assertIn(main.ASK_RULE, text)
                self.assertIn(main.SPOKEN, p._question("G", "why?", 9, 9, "english", spoken=True))
                self.assertNotIn(main.ASK_RULE, p._question("G", "", 9, 9, "english"))
            finally:
                await p._unload()
        asyncio.run(go())

    def test_depth(self):
        async def go():
            p = main.Plugin(); await p._main()
            p.settings = {**main.DEFAULTS}
            asked = []
            async def ask(jpeg, text, on_text):
                asked.append(text)
                await on_text('{"lang": "en", "hint": "look", "marks": [{"type": "box", "label": "", "x1": 1, "y1": 1, "x2": 50, "y2": 50, "step": 1}]')
                return json.dumps({"lang": "en", "hint": "look", "notes": "", "marks": [{"type": "box", "label": "", "x1": 1, "y1": 1, "x2": 50, "y2": 50, "step": 1}]})
            worker = types.SimpleNamespace(ask=ask, interrupt=AsyncMock(), stop=AsyncMock(), alive=lambda: True, left={}, key=("claude",))
            shot = b"jpeg", 100, 100, bytes(3 * main.THUMB_W * main.THUMB_H)
            try:
                with patch.object(main, "capture", return_value=shot), patch.object(p, "_get_worker", return_value=worker):
                    self.assertEqual((await p.set_setting("depth", "all"))["depth"], "answer")
                    full = await p.analyze("G")
                    self.assertEqual(full["marks"][0]["step"], 1)
                    self.assertFalse([x for x in main.LIMITS.values() if x in asked[-1]])
                    await p.set_setting("depth", "nudge")
                    del events[:]
                    first = await p.analyze("G", run_id=5)
                    self.assertEqual(first["marks"], [])
                    self.assertEqual([e[4] for e in events if e[0] == "partial"], [[]])  # nothing flashes up either
                    self.assertIn(main.LIMITS["nudge"], asked[-1])
                    del events[:]
                    await p.set_setting("depth", "point")
                    second = await p.analyze("G")
                    self.assertFalse([m for e in events if e[0] == "partial" for m in e[4] if "step" in m])
                    self.assertEqual((len(second["marks"]), "step" in second["marks"][0]), (1, False))
                    self.assertIn(main.LIMITS["nudge"], p._question("G", "", 9, 9, "english", "second"))  # the others can't point
            finally:
                await p._unload()
        asyncio.run(go())

    def test_scene(self):
        self.assertEqual(main.parse_answer('{"hint": "x", "scene": " Act 1:\\n elite "}', 9, 9)["scene"], "Act 1: elite")
        self.assertEqual(main.parse_answer('{"hint": "x", "scene": 3}', 9, 9)["scene"], "")
        async def go():
            p = main.Plugin(); await p._main()
            try:
                p.scene, p.note_title = ("G", "Shop", main.time.monotonic()), "Silent, act 2"
                self.assertIn("The title so far: Silent, act 2", p._question("G", "", 9, 9, "english"))
                self.assertNotIn("Silent", p._question("G", "", 9, 9, "english", "second"))
                self.assertIn("The scene so far: Shop", p._question("G", "", 9, 9, "english"))
                self.assertNotIn("Shop", p._question("G", "", 9, 9, "english", "second"))
                self.assertNotIn("Shop", p._question("H", "", 9, 9, "english"))
                p.scene = ("G", "Shop", main.time.monotonic() - main.SCENE_KEEP)
                self.assertNotIn("Shop", p._question("G", "", 9, 9, "english"))
            finally:
                await p._unload()
        asyncio.run(go())

    def test_coach_cache(self):
        async def go():
            p = main.Plugin(); await p._main()
            try:
                async def find(key):
                    return {"state": "missing"}
                with patch.object(main, "find_claude", return_value={"state": "ready"}) as claude, \
                     patch.object(main, "find_by_starting", side_effect=find) as others:
                    await asyncio.gather(p.get_coaches(), p.get_coaches(), p.get_coaches())
                    self.assertEqual(claude.await_count, 1)
                    self.assertEqual(others.await_count, 1)
                    self.assertLess(p.coaches_until["codex"], p.coaches_until["claude"])
                    p.coaches_until["codex"] = 0
                    found = await p.get_coaches()
                    self.assertEqual([c["id"] for c in found], list(main.COACHES))
                    self.assertEqual(claude.await_count, 1)
                    self.assertEqual(others.await_count, 2)
                    others.assert_awaited_with("codex")
            finally:
                await p._unload()
        asyncio.run(go())

    def test_second_idle_independently_of_main(self):
        async def go():
            p = main.Plugin(); await p._main()
            stopped = asyncio.Event()
            primary = p.workers["main"] = types.SimpleNamespace(stop=AsyncMock())
            other = p.workers["codex"] = types.SimpleNamespace(stop=AsyncMock(side_effect=stopped.set))
            try:
                p.busy = True
                p.voices["codex"] = types.SimpleNamespace(task=asyncio.get_running_loop().create_future())
                await p._stop_idle("codex")
                other.stop.assert_not_awaited()
                timer = p.idle_timers["codex"]
                p._watch_idle()
                self.assertIs(p.idle_timers["codex"], timer)
                self.assertLess(timer.when(), p.idle_timers["main"].when())
                p.voices["codex"].task.set_result(None)
                with patch.object(main, "SECOND_IDLE_STOP", 0):
                    p._watch_idle("codex")
                    await asyncio.wait_for(stopped.wait(), 1)
                self.assertTrue(timer.cancelled())
                self.assertIsNone(p.workers["codex"])
                primary.stop.assert_not_awaited()
            finally:
                await p._unload()
            self.assertFalse(p.idle_timers)
        asyncio.run(go())

    def test_expired_coach_without_opening_menu(self):
        async def go():
            p = main.Plugin(); await p._main()
            p.settings = {**main.DEFAULTS, "both": True}
            p.coaches = [{"id": "codex", "state": "signed_out"}]
            p.coaches_until["codex"] = main.time.monotonic() + 30
            shot = b"jpeg", 100, 100, bytes(3 * main.THUMB_W * main.THUMB_H)
            worker = types.SimpleNamespace(ask=AsyncMock(return_value='{"hint":"ok"}'), key=("claude",), left={})
            try:
                with patch.object(main, "find_program", return_value="mock"), patch.object(main, "find_claude") as claude, \
                     patch.object(main, "find_by_starting", return_value={"state": "ready"}) as codex, \
                     patch.object(main, "capture", return_value=shot), patch.object(p, "_get_worker", return_value=worker):
                    self.assertFalse(await p._available("codex"))
                    codex.assert_not_awaited()
                    p.coaches_until["codex"] = 0
                    await p.analyze("G", run_id=91)
                    await p.voices["codex"].task
                    self.assertEqual(worker.ask.await_count, 2)
                    codex.assert_awaited_once_with("codex")
                    p.coaches_until["codex"] = 0
                    codex.return_value = {"state": "signed_out"}
                    self.assertEqual(await asyncio.gather(p._available("codex"), p._available("codex")), [False, False])
                    self.assertEqual(codex.await_count, 2)
                    claude.assert_not_awaited()
            finally:
                await p._unload()
        asyncio.run(go())

    def test_settings_follow_the_picture(self):
        async def go():
            p = main.Plugin(); await p._main()
            old = {**main.DEFAULTS, "language": "en", "games": {"G": {
                "coach": "codex", "codex_model": "see", "both": True, "depth": "point", "effort": "high"}}}
            new = {**main.DEFAULTS, "language": "ja"}
            async def capture():
                p.settings = new
                return b"jpeg", 100, 100, bytes(3 * main.THUMB_W * main.THUMB_H)
            def worker(coach):
                def make(*args):
                    return types.SimpleNamespace(key=(coach, *args), left={}, used=False, alive=lambda: True,
                                                 start=AsyncMock(), stop=AsyncMock(), ask=AsyncMock(return_value='{"hint":"ok"}'))
                return make
            try:
                with patch.object(main, "capture", capture), patch.object(main, "find_program", return_value="mock"), \
                     patch.object(p, "_available", return_value=True), patch.dict(main.WORKERS, {c: worker(c) for c in main.COACHES}):
                    p.settings = old
                    shot = (await p.take_shot())["shot"]
                    await p.analyze("G", shot=shot, run_id=92)
                    await p.voices["claude"].task
                    self.assertEqual(p.worker.key, ("codex", "see", "high", "G", "main"))
                    self.assertEqual(p.workers["claude"].key, ("claude", old["model"], "high", "G", "second"))
                    for seat, depth in (("main", "point"), ("claude", "nudge")):
                        text = p.workers[seat].ask.await_args.args[1]
                        self.assertIn("settings: en", text)
                        self.assertIn(main.LIMITS[depth], text)
                    await p.analyze("G", run_id=93)
                    self.assertEqual(p.worker.key[0], "claude")
                    self.assertIn("settings: ja", p.worker.ask.await_args.args[1])
                    self.assertFalse(p.voices)
                    p.settings = old
                    # Nobody asked: silence, unless the coach says that the moment has come.
                    def look(answer, **how):
                        p.worker.ask.return_value, p.settings = answer, old
                        return p.analyze("G", auto=True, run_id=94, watch="shops", **how)
                    await p.warm_up("G")
                    known = p.langs.get("G"), p.last_hint
                    for silent in ('{"due": false, "hint": "buy!"}', '{"hint": "buy!"}', '{"due": false, "hint": ""}'):
                        self.assertEqual(await look(silent), {"quiet": True})
                    self.assertEqual((p.langs.get("G"), p.last_hint), known)
                    answer = await look('{"due": true, "lang": "fr", "hint": "buy!", "watch": "stop"}')
                    self.assertEqual((answer["hint"], answer["watch"], p.langs.get("G")), ("buy!", "", known[0]))
                    self.assertEqual(p.worker.key[0], "codex")
                    call = p.worker.ask.await_args
                    self.assertIn("settings: en", call.args[1]); self.assertIn("standing request: shops", call.args[1])
                    self.assertEqual(call.kwargs, {"first": {"due": "boolean"}})
                    p.settings = old
                    p.worker.ask.return_value = '{"hint": "ok", "watch": "shops and fights"}'
                    self.assertEqual((await p.analyze("G", "fights too", run_id=95, watch="shops"))["watch"], "shops and fights")
                    call = p.worker.ask.await_args
                    self.assertIn("so far: shops", call.args[1]); self.assertEqual(call.kwargs, {"last": {"watch": "string"}})
            finally:
                await p._unload()
        asyncio.run(go())

    def test_cancel_during_capture(self):
        async def go():
            p = main.Plugin(); await p._main()
            async def capture():
                await p.cancel(71)
                return b"jpeg", 100, 100, bytes(3 * main.THUMB_W * main.THUMB_H)
            try:
                with patch.object(main, "capture", capture), patch.object(p, "_get_worker") as worker:
                    self.assertEqual(await p.analyze("G", run_id=71), {"cancelled": True})
                    worker.assert_not_awaited()
                    self.assertFalse(p.busy)
            finally:
                await p._unload()
        asyncio.run(go())

    def test_unresponsive_interrupt(self):
        async def go():
            p = main.Plugin(); await p._main()
            p.settings = {**main.DEFAULTS}
            started = asyncio.Event()
            async def hang(*args):
                started.set()
                await asyncio.Future()
            worker = types.SimpleNamespace(ask=hang, interrupt=AsyncMock(), stop=AsyncMock(), left={}, key=("claude",))
            p.workers["main"] = worker
            shot = b"jpeg", 100, 100, bytes(3 * main.THUMB_W * main.THUMB_H)
            try:
                with patch.object(main, "capture", return_value=shot), patch.object(p, "_get_worker", return_value=worker), \
                     patch.object(main, "CANCEL_GRACE", .01):
                    task = asyncio.create_task(p.analyze("G", run_id=72))
                    await asyncio.wait_for(started.wait(), 1)
                    await p.cancel(72)
                    self.assertEqual(await asyncio.wait_for(task, 1), {"cancelled": True})
                    worker.interrupt.assert_awaited_once()
                    worker.stop.assert_awaited_once()
                    self.assertIsNone(p.worker)
                    self.assertFalse(p.busy)
            finally:
                await p._unload()
        asyncio.run(go())

    def test_find_claude(self):
        async def state(**programs):
            main.decky.DECKY_USER_HOME, old_home = fake_home(**programs), main.decky.DECKY_USER_HOME
            try:
                return (await main.find_claude())["state"]
            finally:
                main.decky.DECKY_USER_HOME = old_home
        async def go():
            return [await state(claude=code) for code in (
                "print('{\"loggedIn\": true}')", "print('{\"loggedIn\": false}'); exit(1)", "print('what?'); exit(1)")]
        self.assertEqual(asyncio.run(go()), ["ready", "signed_out", "ready"])

    def test_left(self):
        self.assertEqual(main.claude_left({"status": "allowed", "rateLimitType": "five_hour"}), {})  # not told
        self.assertEqual(main.claude_left({"status": "allowed_warning", "rateLimitType": "seven_day", "utilization": .8, "resetsAt": 5}), {"seven_day": [20, 5]})
        self.assertEqual(main.claude_left({"status": "rejected", "rateLimitType": "five_hour", "resetsAt": 5}), {"five_hour": [0, 5]})
        self.assertEqual(main.codex_left({"limitId": "other", "primary": {"usedPercent": 99}}), {})

    def test_codex_problem(self):
        self.assertIn("codex login", main.codex_problem({"message": "x", "codexErrorInfo": {"httpConnectionFailed": {"httpStatusCode": 401}}}))
        self.assertIn("换一个", main.codex_problem({"message": "The model x is not supported", "codexErrorInfo": "badRequest"}))
        self.assertIn("boom", main.codex_problem({"message": "boom", "codexErrorInfo": None}))

    def test_buttons(self):
        r = bytearray(64); r[10] = 1
        self.assertTrue(main.Buttons.pressed(r, "R5")); self.assertFalse(main.Buttons.pressed(r, "L5"))

    def test_every_press_counts_once(self):
        """Down and up, however long it is held; also two that arrive in one read; not one held from before. One that is held when the controller goes counts as let go."""
        def report(down):
            r = bytearray(64); r[0], r[2], r[10] = 1, 9, down
            return bytes(r)
        seen = []
        out, into = os.pipe()
        os.set_blocking(out, False)
        buttons = main.Buttons(lambda: "R5", seen.append)
        for down in (1, 1, 0, 1, 1, 1, 0, 1, 0, 1):
            os.write(into, report(down))
        buttons.stopping.wait = lambda _=None: buttons.stopping.set()  # one round
        try:
            buttons.watch([out])
        finally:
            os.close(out); os.close(into)
        self.assertEqual(seen, [True, False] * 3)

    def test_talk(self):
        """Codex as the coach hears the recording itself; for Claude it writes the question down and is gone afterwards."""
        home = fake_home(codex=FAKE_CODEX, claude=FAKE_CLAUDE, parecord="""
import os, signal, sys
open(os.path.join(os.path.dirname(sys.argv[0]), "args"), "w").write(" ".join(sys.argv[1:]))
loud = open(os.path.join(os.path.dirname(sys.argv[0]), "loud")).read()
os.write(1, (b"\\x00\\x10" if loud == "yes" else b"\\x01\\x00") * 16000)
signal.pause()
""", pactl="""
print("1\\tbluez_input.AA\\tx\\n2\\talsa_output.a.monitor\\tx\\n3\\talsa_input.deck\\tx")
""")
        def put(name, text):
            with open(f"{home}/.local/bin/{name}", "w") as f:
                f.write(text)
        put("mode", "ok"); put("loud", "yes")

        async def fake_capture():
            return b"jpeg", 100, 100, bytes(3 * main.THUMB_W * main.THUMB_H)

        async def say(p):
            ready = asyncio.Event()
            levels = []
            def on_level(level):
                p._on_level(level)
                levels.append(level)
                if len(levels) == 10:  # the fake microphone has delivered one second
                    ready.set()
            p.recorder.on_level = on_level
            self.assertEqual(await p.start_talk("G"), {})
            await asyncio.wait_for(ready.wait(), 5)
            return await p.stop_talk()

        async def go():
            p = main.Plugin(); await p._main()
            p.settings, p.notes = {**main.DEFAULTS, "coach": "codex"}, {}
            p.coaches = [{"id": c, "state": "ready"} for c in main.COACHES]
            os.makedirs(main.decky.DECKY_PLUGIN_SETTINGS_DIR, exist_ok=True)
            real, main.capture = main.capture, fake_capture
            main.decky.DECKY_USER_HOME, old_home = home, main.decky.DECKY_USER_HOME
            try:
                spoken = await say(p)
                self.assertRegex(spoken.get("question", ""), r"^/voice\d+$", spoken)
                levels = [e[1] for e in events if e[0] == "level"]
                self.assertTrue(levels and all(l == 1 for l in levels), levels)
                self.assertEqual(main.Recorder.level(bytes(3200)), 0)
                with open(home + "/.local/bin/args") as f:
                    self.assertIn("--device=alsa_input.deck", f.read())
                first, second = list(p.sounds)[0], (await say(p))["question"]
                answer = await p.analyze("G", first, False, 71)
                self.assertEqual((answer["heard"], "error" in answer, list(p.sounds), p.langs), ("先打谁", False, [second], {}))  # the other one still waits
                self.assertIn("再说一次", (await p.analyze("G", first, False, 72))["error"])
                put("mode", "deaf"); await p.stop_worker(); self.assertRegex((await say(p))["question"], r"^/voice\d+$")
                self.assertIn("听不了语音", (await p.analyze("G", list(p.sounds)[-1], False, 73))["error"])
                put("mode", "ok"); put("loud", "no"); self.assertIn("没有录到声音", (await say(p))["error"]); put("loud", "yes")
                await p.start_talk("G"); await p.cancel_talk(); self.assertIsNone(p.recorder.proc)
                p.settings["coach"] = "claude"
                p.sounds.clear()
                one, two = (await say(p))["question"], (await say(p))["question"]  # the second does not spoil the first
                p.settings = {**p.settings, "codex_model": "see"}
                shot = (await p.take_shot())["shot"]
                p.settings = {**p.settings, "coach": "codex", "codex_model": ""}
                answer = await p.analyze("G", one, False, 74, shot=shot)
                self.assertEqual(answer.get("heard"), "怎么 打", answer); self.assertIsNotNone(p.listener)  # it is needed once more
                self.assertEqual((p.worker.key[0], (await p.listener).model), ("claude", "see"))
                p.settings = {**p.settings, "coach": "claude"}
                self.assertEqual((await p.analyze("G", two, False, 75)).get("heard"), "怎么 打"); self.assertIsNone(p.listener)
                put("mode", "mumble"); unheard = await p.analyze("G", (await say(p))["question"], False, 76)
                self.assertTrue(unheard["unheard"], unheard); self.assertIsNone(p.listener)
                put("mode", "slow"); question = (await say(p))["question"]
                listening = asyncio.Event()
                ask = main.CodexWorker.ask
                async def started(worker, *args):
                    listening.set()
                    return await ask(worker, *args)
                with patch.object(main.CodexWorker, "ask", started):
                    asking = asyncio.create_task(p.analyze("G", question, False, 77))
                    await asyncio.wait_for(listening.wait(), 5)
                    worker = await p.listener
                    await p.cancel(77)
                    self.assertEqual(await asyncio.wait_for(asking, 4), {"cancelled": True}); self.assertFalse(worker.alive())
                shot = (await p.take_shot([(0, 0, 1, .1)]))["shot"]
                self.assertIn("截图", (await p.analyze("G", "", False, 78, shot=99))["error"])
                await p.analyze("G", "", False, 79, shot=shot); self.assertEqual((p.shots, p.asked_covered), ({}, [(0, 0, 1, .1)]))
                p.coaches = [{"id": "codex", "state": "missing"}]
                self.assertIn("Codex", (await p.start_talk("G"))["error"])
                for stored, now in (({"hotkey": "R5", "talk_key": "L4"}, "R5"), ({"hotkey": "none", "talk_key": "L4"}, "L4")):
                    with open(p._path, "w") as f:  # from when speaking had a button of its own
                        json.dump(stored, f)
                    self.assertEqual(p._load(), {"hotkey": now})
                self.assertEqual((await p.set_setting("hotkey", "L4"))["hotkey"], "L4"); self.assertEqual((await p.set_setting("hotkey", 3))["hotkey"], "L4")
            finally:
                main.capture, main.decky.DECKY_USER_HOME = real, old_home
                await p._unload()
                if os.path.exists(p._path):
                    os.remove(p._path)
        asyncio.run(go())

    def test_dropped_features_leave_nothing(self):
        """Files and settings of voice and Antigravity go; the player's own data stays."""
        async def go():
            for name in ("voice-1", "voice-1.part", "other"):
                os.makedirs(os.path.join(TMP, name), exist_ok=True)
            open(TMP + "/voice-1/model.onnx", "w").close()
            os.makedirs(TMP + "/settings", exist_ok=True)
            with open(TMP + "/settings/settings.json", "w") as f:
                json.dump({"hotkey": "R4", "voice_key": "L4", "coach": "antigravity", "antigravity_model": "x",
                           "games": {"G": {"coach": "antigravity", "depth": "nudge"}, "H": {"coach": "codex"}}}, f)
            p = main.Plugin(); await p._main(); await p._unload()
            self.assertEqual([p._for(g)["coach"] for g in ("", "G", "H")], ["claude", "claude", "codex"])
            self.assertEqual(p._for("G")["depth"], "nudge")
            return p.settings
        settings = asyncio.run(go())
        self.assertEqual([os.path.exists(os.path.join(TMP, n)) for n in ("voice-1", "voice-1.part", "other")], [False, False, True])
        self.assertEqual((settings["hotkey"], "voice_key" in settings or "antigravity_model" in settings), ("R4", False))

    def test_settings(self):
        async def go():
            p = main.Plugin(); p.settings = dict(main.DEFAULTS)
            await p.set_setting("model", "evil"); await p.set_setting("effort", "evil"); await p.set_setting("x", 1); await p.set_setting("auto_limit", 7); await p.set_setting("coach", "evil"); await p.set_setting("watch_every", 20)
            return p._load()
        got = asyncio.run(go())
        self.assertEqual((got["watch_every"], got["model"], got["effort"], got["coach"], "x" in got), (20, main.MODELS[0], "low", "claude", False))

    def test_settings_of_one_game(self):
        """They start as what is in force, change alone, and are gone once the player drops them."""
        async def go():
            p = main.Plugin(); p.settings = dict(main.DEFAULTS); stops = []
            async def stop_worker(): stops.append(1)
            p.stop_worker = stop_worker
            await p.set_setting("depth", "point", "A")  # no game has its own yet
            await p.set_setting("own", True, "A"); await p.set_setting("own", True, "")
            await p.set_setting("games", {"B": {"coach": "evil"}}, "A")
            self.assertEqual((list(p.settings["games"]), len(stops)), (["A"], 1))
            await p.set_setting("coach", "codex", "A"); await p.set_setting("effort", "evil", "A")
            await p.set_setting("marks", False, "A"); await p.set_setting("captions", False, "A")  # one of them stays
            await p.set_setting("captions", False, "B")  # for all the others
            await p.set_setting("depth", "nudge", "B"); await p.set_setting("watch_every", 60, "A")
            def of(game): s = p._for(game); return s["coach"], s["depth"], s["marks"], s["captions"], s["watch_every"]
            self.assertEqual(of("A"), ("codex", "point", False, True, 60))
            self.assertEqual(of("B"), ("claude", "nudge", True, False, 60))
            self.assertEqual(p._for("A")["depth"], "point")
            p.settings = {**main.DEFAULTS, **p._load()}  # after a restart
            self.assertEqual(of("A"), ("codex", "point", False, True, 60))
            await p.set_setting("own", False, "A")
            self.assertEqual(of("A"), of("B"))
        asyncio.run(go())


@unittest.skipUnless(os.environ.get("LIVE"), "set LIVE=1 to ask the real Claude, LIVE=codex for the other (uses your plan)")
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
            p.settings = {**main.DEFAULTS, "coach": os.environ["LIVE"] if os.environ["LIVE"] in main.COACHES else "claude"}
            real, main.capture = main.capture, fake_capture
            try:
                self.assertEqual(await p.warm_up("Test"), {})
                await asyncio.sleep(3)
                first = p.worker
                for _ in range(2):
                    r = await p.analyze("Test", "红色的门在哪里？请圈出来")
                    await p.left_task
                    print(r, "left:", p.left)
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

    def test_live_switches(self):
        """Words alone, then marks alone. Two questions; read the printed answers."""
        font = subprocess.check_output(["fc-match", "-f", "%{file}", "Noto Sans CJK SC"], text=True)
        things = [("生命 15/70   能量 2", 60, 60), ("哥布林 12/40", 300, 180), ("准备攻击 18", 300, 220), ("哥布林 6/40", 800, 180), ("准备攻击 9", 800, 220),
                  ("打击 (1)", 200, 560), ("造成 6 点伤害", 200, 600), ("防御 (1)", 560, 560), ("获得 5 点格挡", 560, 600), ("结束回合", 1050, 680)]

        async def fake_capture():
            draw = [f"drawbox=x={x}:y=270:w=150:h=180:color=green:t=fill" for x in (300, 800)]
            for i, (text, x, y) in enumerate(things):
                with open(f"{TMP}/{i}.txt", "w") as f:
                    f.write(text)
                draw.append(f"drawtext=fontfile={font}:textfile={TMP}/{i}.txt:fontsize=28:fontcolor=white:x={x}:y={y}")
            jpeg = await main.run("/usr/bin/ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=0x305030:s=1280x800," + ",".join(draw),
                                  "-frames:v", "1", "-f", "mjpeg", "-")
            return (jpeg, *main.jpeg_size(jpeg), bytes(3 * main.THUMB_W * main.THUMB_H))

        async def go():
            answers = []
            real, main.capture = main.capture, fake_capture
            try:
                for off in ("marks", "captions"):
                    p = main.Plugin(); await p._main()
                    p._save_notes = lambda game, text: None
                    p.notes, p.settings = {}, {**main.DEFAULTS, "coach": os.environ["LIVE"] if os.environ["LIVE"] in main.COACHES else "claude", off: False}
                    try:
                        answers.append(await p.analyze("Test"))
                    finally:
                        await p._unload()
                    print("without", off, answers[-1])
            finally:
                main.capture = real
            self.assertTrue(answers[0]["hint"]); self.assertEqual(answers[0]["marks"], []); self.assertTrue(answers[1]["marks"])
        asyncio.run(go())

    def test_live_marks(self):
        """Marks sit on the right things in two full screens: a real game and a drawn shop. Four questions, sixteen things."""
        here = os.path.dirname(os.path.abspath(__file__))
        scenes = [  # the boxes of the first are read off the picture by eye, in pixels at 1280 x 800
            (here + "/../docs/concept.jpg", {"紫色的怪物": (877, 428, 1040, 526), "结束第 1 回合按钮": (1075, 607, 1210, 661),
                                             "左下角写着 3/3 的红色能量": (68, 593, 150, 676), "右上角的齿轮": (1221, 48, 1264, 86)}),
            (here + "/../docs/concept.jpg", {"手牌里最大的那张打击": (307, 472, 520, 760), "右上角的卷轴地图": (1123, 45, 1158, 87),
                                             "左下角的抽牌堆": (12, 698, 70, 749), "右下角的弃牌堆": (1210, 698, 1268, 750)}),
            (here + "/shop.jpg", {"匕首那一格": (638, 362, 730, 460), "离开商店按钮": (1090, 720, 1230, 768),
                                  "红药水那一格": (538, 150, 630, 248), "整条体力条": (30, 198, 290, 228)}),
            (here + "/shop.jpg", {"护符那一格": (1038, 468, 1130, 566), "购买按钮": (840, 700, 960, 748),
                                  "药水标签": (694, 84, 800, 122), "铁剑那一格": (338, 150, 430, 248)}),
        ]

        def overlap(a, b):
            both = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
            return both / sum([(r[2] - r[0]) * (r[3] - r[1]) for r in (a, b)], -both)

        async def go():
            p = main.Plugin(); await p._main()
            p.notes, p.settings = {}, {**main.DEFAULTS, "coach": os.environ["LIVE"] if os.environ["LIVE"] in main.COACHES else "claude"}
            p._save_notes = lambda game, text: None
            real, found = main.capture, []
            try:
                for file, things in scenes:
                    async def fake_capture():
                        jpeg = await main.run("/usr/bin/ffmpeg", "-v", "error", "-i", file, "-vf", "scale=1280:800", "-q:v", "3",
                                              "-frames:v", "1", "-f", "mjpeg", "-")
                        return (jpeg, *main.jpeg_size(jpeg), bytes(3 * main.THUMB_W * main.THUMB_H))
                    main.capture = fake_capture
                    r = await p.analyze("Test", "请依次圈出并用 step 编号：" + "；".join(f"{i}. {name}" for i, name in enumerate(things, 1)))
                    print(r.get("seconds"), r.get("error", ""), r.get("hint"))
                    marks = {m.get("step"): (m["x1"] * 1280, m["y1"] * 800, m["x2"] * 1280, m["y2"] * 800) for m in r.get("marks", [])}
                    for i, (name, want) in enumerate(things.items(), 1):
                        got = marks.get(i, (0, 0, 0, 0))
                        found.append(overlap(got, want))
                        off = [round((got[k] + got[k + 2] - want[k] - want[k + 2]) / 2) for k in (0, 1)]
                        print(f"  overlap {found[-1]:.2f}, centre off by {off}", name, "want", want, "got", [round(v) for v in got])
            finally:
                main.capture = real
                await p._unload()
            print(f"mean overlap {sum(found) / len(found):.2f}, worst {min(found):.2f}")
            self.assertGreater(min(found), .4)
            self.assertGreater(sum(found) / len(found), .7)
        asyncio.run(go())

    def test_live_language(self):
        """The answer is in the language of the game, whatever Steam's own language is. Ten short questions."""
        font = subprocess.check_output(["fc-match", "-f", "%{file}", "Noto Sans CJK SC"], text=True)
        scenes = {
            "en": ["Enemy turn in 1", "Goblin  HP 12/40  Intends to attack for 18", "Your HP 15/70   Energy 2", "Strike: deal 12 damage (1)", "Defend: gain 9 block (1)", "End turn"],
            "ja": ["敵のターンまで 1", "ゴブリン  体力 12/40  18ダメージの攻撃を予定", "あなたの体力 15/70   エナジー 2", "ストライク：12ダメージを与える (1)", "防御：ブロック9を得る (1)", "ターン終了"],
            "ru": ["Ход врага через 1", "Гоблин  ОЗ 12/40  Готовит атаку на 18", "Ваши ОЗ 15/70   Энергия 2", "Удар: наносит 12 урона (1)", "Защита: даёт 9 блока (1)", "Конец хода"],
            "zh-Hant": ["敵人回合倒數 1", "哥布林  生命 12/40  準備攻擊，造成 18 點傷害", "你的生命 15/70   能量 2", "打擊：造成 12 點傷害 (1)", "防禦：獲得 9 點格擋 (1)", "結束回合"],
            "mixed": ["SLAY KNIGHT  v1.2  Early Access", "哥布林  生命 12/40  准备攻击，造成 18 点伤害", "你的生命 15/70   能量 2", "打击：造成 12 点伤害 (1)", "防御：获得 9 点格挡 (1)", "结束回合   Press Start"],
            "none": [],
        }
        scripts = {"en": "[a-z]{3}", "ja": "[ぁ-ヿ]", "ru": "[а-я]{3}", "zh": "[\u4e00-\u9fff]"}

        async def go():
            p = main.Plugin(); await p._main()
            p.notes, p.settings = {}, {**main.DEFAULTS, "coach": os.environ["LIVE"] if os.environ["LIVE"] in main.COACHES else "claude"}
            p._save_notes = lambda game, text: p.notes.__setitem__(game, text)
            real, wrong = main.capture, []

            async def ask(game, scene, want, question="", steam="schinese"):
                draw = ["drawbox=x=900:y=250:w=200:h=300:color=red:t=fill"]
                for i, line in enumerate(scenes[scene]):
                    with open(f"{TMP}/{i}.txt", "w") as f:
                        f.write(line)
                    draw.append(f"drawtext=fontfile={font}:textfile={TMP}/{i}.txt:fontsize=32:fontcolor=white:x=80:y={100 + 100 * i}")

                async def fake_capture():
                    jpeg = await main.run("/usr/bin/ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=0x305030:s=1280x800," + ",".join(draw),
                                          "-frames:v", "1", "-f", "mjpeg", "-")
                    return (jpeg, *main.jpeg_size(jpeg), bytes(3 * main.THUMB_W * main.THUMB_H))
                main.capture = fake_capture
                r = await p.analyze(game, question, False, 0, steam)
                labels = [m["label"] for m in r.get("marks", []) if m["label"]]
                good = r.get("lang", "").split("-")[0] == want.split("-")[0] and re.search(scripts[want.split("-")[0]], r["hint"], re.I)
                print("ok " if good else "BAD", f"{scene=} {want=} {steam=} {question=}", r.get("lang"), r.get("seconds"), r.get("hint"), labels, r.get("error", ""), "| notes:", p.notes.get(game))
                if not good:
                    wrong.append((scene, want))
            try:
                await ask("A", "ja", "ja")
                await ask("A", "none", "ja")  # a picture without words does not change it
                await ask("A", "ja", "zh", "我应该先防御还是先攻击？为什么？")
                await ask("A", "ja", "ja")  # nor does a question
                await ask("A", "en", "en")  # the player switched the game's language
                await ask("B", "en", "en")
                await ask("C", "ru", "ru")
                await ask("D", "zh-Hant", "zh-Hant", steam="english")
                await ask("E", "mixed", "zh", steam="english")
                await ask("F", "none", "en", steam="english")
            finally:
                main.capture = real
                await p._unload()
            self.assertEqual(wrong, [])
        asyncio.run(go())


if __name__ == "__main__":
    unittest.main()
