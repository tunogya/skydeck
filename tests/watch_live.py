"""Can the coach keep quiet? Asks a real AI about store screenshots with a standing request ("help me when ...").

Then ten questions, to see which of them it takes as such a request.
Uses the plan: one question per case, 52 in all. Downloads the pictures from Steam; nothing of the game or the plugin is touched.
    python3 tests/watch_live.py claude        (or codex)
"""
import asyncio, json, logging, os, subprocess, sys, tempfile, time, types

TMP = tempfile.mkdtemp()
async def emit(*a): pass
sys.modules["decky"] = types.SimpleNamespace(DECKY_USER_HOME=os.path.expanduser("~"), DECKY_PLUGIN_RUNTIME_DIR=TMP,
    DECKY_PLUGIN_SETTINGS_DIR=TMP + "/settings", logger=logging.getLogger("t"), emit=emit)
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import main

BASE = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/'
GAMES = {  # fixed addresses: some networks block the store's own site, and the numbers below must keep their pictures
    'sts2': ('Slay the Spire 2', {
        0: '2868840/1a373a95229aab0cfd97f553ecbe86092364bb9c/ss_1a373a95229aab0cfd97f553ecbe86092364bb9c.1920x1080.jpg',
        1: '2868840/f3af7cb9693b9c4b6a7555227db3fef943db3992/ss_f3af7cb9693b9c4b6a7555227db3fef943db3992.1920x1080.jpg',
        2: '2868840/c3db69efd984ef012ae85c5b426663720152f0a4/ss_c3db69efd984ef012ae85c5b426663720152f0a4.1920x1080.jpg',
        3: '2868840/0fdb2940c0d367a40b2be6433daf12e3634089cf/ss_0fdb2940c0d367a40b2be6433daf12e3634089cf.1920x1080.jpg',
        4: '2868840/18e8bda7bc4cdb37b90e0e2ce546967cbec87076/ss_18e8bda7bc4cdb37b90e0e2ce546967cbec87076.1920x1080.jpg',
        5: '2868840/0aa6bff0eff26e37ccfdb07ad6cab52f8ab1ed4b/ss_0aa6bff0eff26e37ccfdb07ad6cab52f8ab1ed4b.1920x1080.jpg',
    }),
    'balatro': ('Balatro', {
        0: '2379780/96208723dbedef49d71bf1b0a74aee1689018c50/ss_96208723dbedef49d71bf1b0a74aee1689018c50.1920x1080.jpg',
        2: '2379780/ss_3be65a7dd3be072d567e11883d208861a7e959fa.1920x1080.jpg',
        6: '2379780/ss_ae055e0e583ac65000920ce33511df73f40814f4.1920x1080.jpg',
        8: '2379780/ss_ddee13031ad8ba66ac7806a46f6e5519d32e767d.1920x1080.jpg',
    }),
    'hades2': ('Hades II', {
        1: '1145350/ss_ae77a1a82d045d44aa13cdf89681e069bd149884.1920x1080.jpg',
        2: '1145350/ss_b88cb7b48a86f07a7288bf37141f6558279f9bfc.1920x1080.jpg',
        6: '1145350/ss_774010d215102679e9e0ec7b414e29273679ffc2.1920x1080.jpg',
    }),
    'stardew': ('Stardew Valley', {
        0: '413150/ss_b887651a93b0525739049eb4194f633de2df75be.1920x1080.jpg',
        1: '413150/ss_9ac899fe2cda15d48b0549bba77ef8c4a090a71c.1920x1080.jpg',
        2: '413150/ss_4fa0866709ede3753fdf2745349b528d5e8c4054.1920x1080.jpg',
        4: '413150/ss_bf13aa0d1cb4064631931c7047748e2bd69c6c05.1920x1080.jpg',
        6: '413150/ss_a3ddf22cda3bd722df77dbdd58dbec393906b654.1920x1080.jpg',
        7: '413150/ss_2456465f5fd2aa05b2a22336ed117bf2da05a13f.1920x1080.jpg',
    }),
    'monstertrain2': ('Monster Train 2', {
        0: '2742830/c7d7b211276aa8e30caea22789786daf0ad118e1/ss_c7d7b211276aa8e30caea22789786daf0ad118e1.1920x1080.jpg',
        1: '2742830/63ad70bede999265c852acd74ca91747fdd2280d/ss_63ad70bede999265c852acd74ca91747fdd2280d.1920x1080.jpg',
        2: '2742830/c5a5a06f35b12fcc88bc585c41ade318c31de60d/ss_c5a5a06f35b12fcc88bc585c41ade318c31de60d.1920x1080.jpg',
        4: '2742830/8f797bcd439a02a6c0fb75a17e6e07e74e2d9c71/ss_8f797bcd439a02a6c0fb75a17e6e07e74e2d9c71.1920x1080.jpg',
        5: '2742830/cbdf81f37bff6dd594e46b5e32a901914377149a/ss_cbdf81f37bff6dd594e46b5e32a901914377149a.1920x1080.jpg',
        6: '2742830/876156c2713a52c2150cc5acfd628cf351e95e77/ss_876156c2713a52c2150cc5acfd628cf351e95e77.1920x1080.jpg',
        7: '2742830/13915332da0cba36880fffd5061a3f89a82ff3fe/ss_13915332da0cba36880fffd5061a3f89a82ff3fe.1920x1080.jpg',
        8: '2742830/7130df5da4beb995724f8209ff986704730b51ee/ss_7130df5da4beb995724f8209ff986704730b51ee.1920x1080.jpg',
    }),
    'civ6': ('Sid Meier’s Civilization® VI', {
        3: '289070/ss_7f598198526afc260d939a98af4d76d95f5349e4.1920x1080.jpg',
    }),
    'celeste': ('Celeste', {
        0: '504230/ss_1ad297c2044cdcf450ee83e56350cafb590da755.1920x1080.jpg',
        3: '504230/ss_1012b11ad364ad6c138a25a654108de28de56c5f.1920x1080.jpg',
        6: '504230/ss_0eab901ec5c364aa18225fa608ff9cbcc1f432bf.1920x1080.jpg',
    }),
}
CARD, SHOP, CHOICE = "选牌加进牌组的时候帮我挑一张", "进商店时提醒我留 50 块钱", "遇到要在几个选项里选一个的事件时，帮我选"
# What the player says, the request so far, and what must be in the new one ("" for none).
SAID = [("选牌的时候帮我挑", "", ["牌"]), ("以后进商店都提醒我留 50 块钱", "", ["50"]), ("选路线时也帮我看看", "选牌时帮我挑", ["牌", "路"]), ("不用盯了", "选牌时帮我挑", ["stop"]),
        ("这回合先出哪张？", "", ""), ("为什么？", "选牌时帮我挑", ""), ("现在该选哪张牌？", "选牌时帮我挑", ""), ("左边这张牌是什么意思？", "", ""),
        ("血量低了马上提醒我", "", ""), ("敌人要打我的时候喊我躲", "", "")]
# The pictures were looked at by hand. Left out: ones where a person could argue either way.
DUE = [(CARD, "monstertrain2", [1]), (CHOICE, "sts2", [4, 5]), (CHOICE, "monstertrain2", [4]), (SHOP, "stardew", [7]), (SHOP, "monstertrain2", [8]),
       ("开补充包的时候帮我选", "balatro", [8]), ("选路线的时候帮我看走哪边", "monstertrain2", [6]), ("战斗轮到我出牌时，告诉我先出哪张", "sts2", [0]),
       ("战斗轮到我出牌时，告诉我先出哪张", "monstertrain2", [0, 2])]
QUIET = [(CARD, "sts2", [0, 1, 2, 3, 5]), (CARD, "monstertrain2", [0, 2, 5, 7, 8]), (CARD, "balatro", [0, 2, 6]),
         (SHOP, "stardew", [0, 1, 2, 4, 6]), (SHOP, "monstertrain2", [1, 5]), (SHOP, "balatro", [0, 2]),
         (CHOICE, "hades2", [1, 2, 6]), (CHOICE, "celeste", [0, 3, 6]), (CHOICE, "civ6", [3]), ("战斗轮到我出牌时，告诉我先出哪张", "sts2", [4, 5])]

def picture(game, number):
    path = f"{TMP}/{game}_{number}.jpg"
    subprocess.run(["curl", "-sf", "-o", path, BASE + GAMES[game][1][number]], check=True)
    jpeg = subprocess.check_output(["ffmpeg", "-v", "error", "-i", path, "-vf", "scale=1280:-2", "-q:v", "3", "-f", "mjpeg", "-"])
    return jpeg, *main.jpeg_size(jpeg)


async def go(coach):
    cases = [(w, g, i, due) for due, group in ((True, DUE), (False, QUIET)) for w, g, nums in group for i in nums]
    results, stop = [], False
    plugin = main.Plugin()
    plugin.settings, plugin.langs, plugin.notes = {**main.DEFAULTS, "coach": coach}, {}, {}
    plugin.last_hint = plugin.scene = None
    plugin.note_title = ""

    async def lane(mine):
        nonlocal stop
        worker = main.WORKERS[coach](main.DEFAULTS["model"] if coach == "claude" else "", "low", "", "main")
        await worker.start()
        try:
            for watch, game, number, due in mine:
                if stop:
                    return
                name = GAMES[game][0]
                jpeg, width, height = picture(game, number)
                text = plugin._question(name, "", width, height, "schinese", due=watch, watch=watch)  # just what the plugin sends
                if worker.used and not await worker.forget():
                    await worker.stop(); await worker.start()
                started = time.monotonic()
                async def on_text(_): pass
                raw = await worker.ask(jpeg, text, on_text, first={"due": "boolean"})
                answer = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])
                ok = main.is_due(raw) is due
                results.append((due, ok))
                print("ok   " if ok else "WRONG", "due  " if due else "quiet", f"{time.monotonic() - started:4.1f}s", f"{game}_{number}", watch, "->", main.is_due(raw), answer.get("lang", ""), answer.get("hint", ""), flush=True)
                if len(results) in (2, len(cases)):
                    print("left of the plan:", worker.left, flush=True)
                if any(left[0] <= 30 for left in worker.left.values()):
                    stop = True
                    print("stopping: 30% or less of the plan is left", worker.left)
        finally:
            await worker.stop()

    async def talk():
        """Runs beside the others; each of the three has an AI of its own."""
        worker, right = main.WORKERS[coach](main.DEFAULTS["model"] if coach == "claude" else "", "low", "", "main"), 0
        await worker.start()
        try:
            jpeg, width, height = picture("monstertrain2", 0)
            for said, before, want in SAID:
                if stop:
                    return
                if worker.used and not await worker.forget():
                    await worker.stop(); await worker.start()
                async def on_text(_): pass
                raw = await worker.ask(jpeg, plugin._question("Monster Train 2", said, width, height, "schinese", watch=before), on_text, last={"watch": "string"})
                answer = main.parse_answer(raw, width, height)
                ok = all(w in answer["watch"] for w in want) if want else not answer["watch"]
                right += ok
                print("ok   " if ok else "WRONG", "said ", said, f"({before})", "->", repr(answer["watch"]), answer["hint"], flush=True)
        finally:
            await worker.stop()
            print(f"{coach}: requests: {right}/{len(SAID)} right")

    await asyncio.gather(*(lane(cases[n::2]) for n in range(2)), talk())
    for due, label in ((False, "should be quiet"), (True, "should speak")):
        oks = [ok for d, ok in results if d is due]
        print(f"{coach}: {label}: {sum(oks)}/{len(oks)} right")

if __name__ == "__main__":
    asyncio.run(go(sys.argv[1]))
