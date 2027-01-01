"""Can the coach keep quiet? Asks a real AI about store screenshots with a standing request ("help me when ...").

Uses the plan: one question per case, 42 in all. Downloads the pictures from Steam; nothing of the game or the plugin is touched.
    python3 tests/watch_live.py claude        (or codex)
"""
import asyncio, json, logging, os, subprocess, sys, tempfile, time, types

TMP = tempfile.mkdtemp()
async def emit(*a): pass
sys.modules["decky"] = types.SimpleNamespace(DECKY_USER_HOME=os.path.expanduser("~"), DECKY_PLUGIN_RUNTIME_DIR=TMP,
    DECKY_PLUGIN_SETTINGS_DIR=TMP + "/settings", logger=logging.getLogger("t"), emit=emit)
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import main

APPS = {"sts2": 2868840, "balatro": 2379780, "hades2": 1145350, "stardew": 413150, "monstertrain2": 2742830, "civ6": 289070, "celeste": 504230}
CARD, SHOP, CHOICE = "选牌加进牌组的时候帮我挑一张", "进商店时提醒我留 50 块钱", "遇到要在几个选项里选一个的事件时，帮我选"
# The pictures were looked at by hand. Left out: ones where a person could argue either way.
DUE = [(CARD, "monstertrain2", [1]), (CHOICE, "sts2", [4, 5]), (CHOICE, "monstertrain2", [4]), (SHOP, "stardew", [7]), (SHOP, "monstertrain2", [8]),
       ("开补充包的时候帮我选", "balatro", [8]), ("选路线的时候帮我看走哪边", "monstertrain2", [6]), ("战斗轮到我出牌时，告诉我先出哪张", "sts2", [0]),
       ("战斗轮到我出牌时，告诉我先出哪张", "monstertrain2", [0, 2])]
QUIET = [(CARD, "sts2", [0, 1, 2, 3, 5]), (CARD, "monstertrain2", [0, 2, 5, 7, 8]), (CARD, "balatro", [0, 2, 6]),
         (SHOP, "stardew", [0, 1, 2, 4, 6]), (SHOP, "monstertrain2", [1, 5]), (SHOP, "balatro", [0, 2]),
         (CHOICE, "hades2", [1, 2, 6]), (CHOICE, "celeste", [0, 3, 6]), (CHOICE, "civ6", [3]), ("战斗轮到我出牌时，告诉我先出哪张", "sts2", [4, 5])]

WATCH = main.adapt(main.SYSTEM_PROMPT,
    ('{"lang": string,', '{"due": boolean, "lang": string,'),
    ("- First work out", "- due: nobody pressed a button. The player is playing and left you one standing request, given in the message. true only if this screenshot clearly shows the very moment it speaks of, so that help is of use right now. "
     "false for anything else: another kind of screen, a moment that only resembles it, one that is coming or just over, or when you can't tell. "
     "Most screenshots are not the moment, and an unwanted hint is worse than a missed one. When due is false, leave every other value empty and give no advice, however useful it seems. When it is true, do what was asked and nothing else.\n- First work out"))
main.PROMPTS["watch"] = WATCH
schema = main.ANSWER_SCHEMA
main.SCHEMAS["watch"] = {**schema, "required": ["due", *schema["required"]], "properties": {"due": {"type": "boolean"}, **schema["properties"]}}


def fetch(name):
    url = f"https://store.steampowered.com/api/appdetails?appids={APPS[name]}&l=schinese&filters=basic,screenshots"
    data = json.loads(subprocess.check_output(["curl", "-sf", url]))[str(APPS[name])]["data"]
    return data["name"], [s["path_full"] for s in data["screenshots"]]


async def go(coach):
    games = {name: fetch(name) for name in APPS}
    cases = [(w, g, i, due) for due, group in ((True, DUE), (False, QUIET)) for w, g, nums in group for i in nums]
    results, stop = [], False

    async def lane(mine):
        nonlocal stop
        worker = main.WORKERS[coach](main.DEFAULTS["model"] if coach == "claude" else "", "low", "", "watch")
        await worker.start()
        try:
            for watch, game, number, due in mine:
                if stop:
                    return
                name, urls = games[game]
                path = f"{TMP}/{game}_{number}.jpg"
                subprocess.run(["curl", "-sf", "-o", path, urls[number]], check=True)
                jpeg = subprocess.check_output(["ffmpeg", "-v", "error", "-i", path, "-vf", "scale=1280:-2", "-q:v", "3", "-f", "mjpeg", "-"])
                width, height = main.jpeg_size(jpeg)
                text = (f"Screenshot size: {width}x{height} pixels. Game: {name}.\nLanguage used so far: none yet. Language of Steam: schinese.\n"
                        f"The player's standing request: {watch}")
                if worker.used and not await worker.forget():
                    await worker.stop(); await worker.start()
                started = time.monotonic()
                async def on_text(_): pass
                raw = await worker.ask(jpeg, text, on_text)
                answer = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])
                ok = answer["due"] is due
                results.append((due, ok))
                print("ok   " if ok else "WRONG", "due  " if due else "quiet", f"{time.monotonic() - started:4.1f}s", f"{game}_{number}", watch, "->", answer["due"], answer.get("hint", ""), flush=True)
                if any(left[0] <= 30 for left in worker.left.values()):
                    stop = True
                    print("stopping: 30% or less of the plan is left", worker.left)
        finally:
            await worker.stop()

    await asyncio.gather(*(lane(cases[n::2]) for n in range(2)))
    for due, label in ((False, "should be quiet"), (True, "should speak")):
        oks = [ok for d, ok in results if d is due]
        print(f"{coach}: {label}: {sum(oks)}/{len(oks)} right")

if __name__ == "__main__":
    asyncio.run(go(sys.argv[1]))
