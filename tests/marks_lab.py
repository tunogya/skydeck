"""Temporary: which way of asking gives Gemini models the best boxes? Real questions, for the Deck only."""
import asyncio, json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_main as t
main = t.main
IMG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../docs/concept.jpg")
THINGS = [
    {"紫色的怪物": (877, 428, 1040, 526), "结束第 1 回合按钮": (1075, 607, 1210, 661), "左下角写着 3/3 的红色能量": (68, 593, 150, 676), "右上角的齿轮": (1221, 48, 1264, 86)},
    {"手牌里最大的那张打击": (307, 472, 520, 760), "右上角的卷轴地图": (1123, 45, 1158, 87), "左下角的抽牌堆": (12, 698, 70, 749), "右下角的弃牌堆": (1210, 698, 1268, 750)},
]
font = t.subprocess.check_output(["fc-match", "-f", "%{file}", "sans"], text=True)
ruler = ["scale=1280:800"]
for i in range(1, 10):
    x, y = i * 128, i * 80
    ruler += [f"drawbox=x={x}:y=0:w=1:h=800:color=white@0.35:t=fill", f"drawbox=x=0:y={y}:w=1280:h=1:color=white@0.35:t=fill"]
    for px, py in ((x + 2, 2), (x + 2, 784), (2, y + 2), (1244, y + 2)):
        ruler.append(f"drawtext=fontfile={font}:text={i * 100}:fontsize=14:fontcolor=white:box=1:boxcolor=black@0.6:x={px}:y={py}")
VARIANTS = {  # model, effort, picture filter, extra words
    "base": ("", "low", "scale=1280:800", ""),
    "hydrogen": ("gemini-hydrogen", "low", "scale=1280:800", ""),
    "high": ("", "high", "scale=1280:800", ""),
    "double": ("", "low", "scale=2560:1600", ""),
    "ruler": ("", "low", ",".join(ruler), " The thin lines and the numbers 100 to 900 at the edges are a ruler laid over the screenshot, not part of the game: they show the 0-1000 coordinates. Read positions off it."),
    "square": ("", "low", "scale=1280:800,pad=1280:1280:0:240", ""),
}

def overlap(a, b):
    both = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return both / sum([(r[2] - r[0]) * (r[3] - r[1]) for r in (a, b)], -both)

async def nothing(text): pass

async def go(names):
    table = []
    for name in names:
        model, effort, picture, extra = VARIANTS[name]
        if model:  # names differ between versions: take what this account offers
            ids = [m["id"] for m in await main.AntigravityWorker().models()]
            print("models:", ids)
            model = next((i for i in ids if "hydrogen" in i), "")
        w, found = main.AntigravityWorker(model, effort), []
        try:
            await w.start()
            print(f"== {name}: {w.model_used}, {effort}")
            jpeg = await main.run("/usr/bin/ffmpeg", "-v", "error", "-i", IMG, "-vf", picture, "-q:v", "3", "-frames:v", "1", "-f", "mjpeg", "-")
            width, height = main.jpeg_size(jpeg)
            for things in THINGS * 2:
                if w.used: await w.forget()
                began = asyncio.get_running_loop().time()
                text = await w.ask(jpeg, f"Screenshot size: {width}x{height} pixels. Game: Test.{extra}\nLanguage used so far: none yet. Language of Steam: schinese.\nThe player asks: 请依次圈出并用 step 编号：" + "；".join(f"{i}. {n}" for i, n in enumerate(things, 1)), nothing)
                took = asyncio.get_running_loop().time() - began
                marks = {m.get("step"): m.get("box_2d") for m in json.loads(re.search(r"\{.*\}", text, re.S)[0]).get("marks", [])}
                line = []
                for i, want in enumerate(things.values(), 1):
                    y1, x1, y2, x2 = marks.get(i) or (0, 0, 0, 0)
                    got = (x1 * 1.28, y1 * .8, x2 * 1.28, y2 * .8) if name != "square" else (x1 * 1.28, y1 * 1.28 - 240, x2 * 1.28, y2 * 1.28 - 240)
                    found.append(overlap(got, want))
                    line.append(f"{found[-1]:.2f} ({(got[0] + got[2] - want[0] - want[2]) / 2:+.0f},{(got[1] + got[3] - want[1] - want[3]) / 2:+.0f})")
                print(f"  {took:.1f} s ", "  ".join(line))
            table.append(f"{name:9} mean {sum(found) / len(found):.2f} worst {min(found):.2f}")
        except Exception as e:
            table.append(f"{name:9} failed: {e!r}")
        finally:
            left = None
            try:
                await asyncio.wait_for(w.read_left(), 5); left = w.left
            except Exception: pass
            await w.stop()
            print("  plan left:", left)
    print("\n".join(table))
asyncio.run(go(sys.argv[1:] or list(VARIANTS)))
