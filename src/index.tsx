import { definePlugin, routerHook } from "@decky/api";
import { ButtonItem, DropdownItem, PanelSection, PanelSectionRow, SliderField, staticClasses, TextField, ToggleField } from "@decky/ui";
import { FC, useEffect, useRef, useState } from "react";
import { FaMapSigns } from "react-icons/fa";
import { version } from "../package.json";
import { copyText } from "./clipboard";
import { Coach, CoachId, getCoaches, getNotes, guide, MARK_SECONDS, NAMES, State, useGuide } from "./guide";
import { canDrawOverGames, Overlay } from "./Overlay";

const MODELS = [
  { data: "claude-opus-5-6", label: "Opus 5.6（最准）" },
  { data: "claude-sonnet-5-6", label: "Sonnet 5.6（均衡）" },
  { data: "claude-haiku-5-5", label: "Haiku 5.5（最省）" },
];
const SIGN_IN = { claude: "claude auth login", codex: "codex login" };
const coachStatus = ({ id, name, state, problem }: Coach) =>
  state === "ready" ? `${name}：可以使用`
    : state === "missing" ? `${name}：未安装`
    : state === "signed_out" ? `${name}：未登录，请在桌面模式的终端运行 ${SIGN_IN[id]}`
    : `${name}：${problem ?? "没有正常响应"}`;
const DEPTHS = [
  { data: "answer", label: "直接给答案" },
  { data: "point", label: "只标注关键位置" },
  { data: "nudge", label: "轻微提示" },
];
const EFFORTS = [
  { data: "low", label: "快速" },
  { data: "medium", label: "仔细" },
  { data: "high", label: "深入（最慢）" },
];
const PLACES = [
  { data: "top-center", label: "顶部居中" },
  { data: "middle-left", label: "左侧中间" },
  { data: "bottom-left", label: "左下角" },
  { data: "bottom-right", label: "右下角" },
  { data: "top-left", label: "左上角" },
  { data: "top-right", label: "右上角" },
];
const LANGUAGES = [
  { data: "", label: "跟随游戏" },
  { data: "zh-Hans", label: "简体中文" }, { data: "zh-Hant", label: "繁體中文" }, { data: "en", label: "English" },
  { data: "ja", label: "日本語" }, { data: "ko", label: "한국어" }, { data: "de", label: "Deutsch" },
  { data: "es", label: "Español" }, { data: "fr", label: "Français" }, { data: "pt-BR", label: "Português (Brasil)" },
  { data: "ru", label: "Русский" }, { data: "vi", label: "Tiếng Việt" },
];
const AUTO_LIMITS = [{ data: 0, label: "不限" }, ...[10, 20, 30, 60].map((n) => ({ data: n, label: `${n} 次` }))];
const pauseText = ({ why, until }: NonNullable<State["paused"]>) => {
  const time = until && new Date(until);
  const when = time && (time.toDateString() === new Date().toDateString()
    ? time.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })
    : time.toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }));
  return `已暂停：${why === "plan" ? "主教练的用量剩得不多，留给你手动提问" : "这一小时看画面的次数用完了"}${when ? `，${when} 恢复` : ""}`;
};
const HOTKEYS = [...["L4", "L5", "R4", "R5"].map((b) => ({ data: b, label: b })), { data: "none", label: "关闭" }];

const UPDATE_URL = "https://github.com/tunogya/skydeck/releases/latest/download/skydeck.zip";

const Update: FC = () => {
  const place = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<boolean>();
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(undefined), 3000);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async () => place.current && setCopied(await copyText(UPDATE_URL, place.current));
  return (
    <PanelSection title={`更新（当前 v${version}）`}>
      <PanelSectionRow>
        <div ref={place}>
          <ButtonItem layout="below" onClick={copy}
            description={copied === false ? `没能复制，请手动输入：${UPDATE_URL}` : "到 Decky 设置的 Developer 页面，粘贴到从 URL 安装"}>
            {copied ? "已复制" : "复制更新地址"}
          </ButtonItem>
        </div>
      </PanelSectionRow>
    </PanelSection>
  );
};

const Panel: FC = () => {
  const state = useGuide();
  return <GamePanel key={JSON.stringify(state.game)} state={state} />;
};

const GamePanel: FC<{ state: State }> = ({ state }) => {
  const { settings, watch, lastHint, seconds, lastVoices, problems, notesFailed, game: { name: game } } = state;
  const [question, setQuestion] = useState("");
  const [wish, setWish] = useState("");
  const [goal, setGoal] = useState<string>();
  const [notes, setNotes] = useState("");
  const [coaches, setCoaches] = useState<Coach[]>();
  useEffect(() => { getCoaches().then(setCoaches).catch(console.error); }, []);
  useEffect(() => { getNotes(game).then(setNotes).catch(console.error); }, [game, lastHint]);
  if (!settings) return <PanelSection title="正在加载…" />;

  const own = !!settings.games?.[game];
  // The coach in use stays on the list even when something is wrong with it.
  const coachOptions = (coaches ?? [{ id: settings.coach, name: NAMES[settings.coach], state: "ready" } as Coach])
    .filter((c) => c.state === "ready" || c.id === settings.coach).map((c) => ({ data: c.id, label: c.name }));
  const others = coaches?.filter((c) => c.state === "ready" && c.id !== settings.coach) ?? [];
  const canHear = !coaches || coaches.some((c) => c.id === "codex" && c.state === "ready");
  const inUse = [settings.coach, ...(settings.both && settings.captions ? others.map((c) => c.id) : [])];
  const modelOf = (id: CoachId) => {
    const key = id === "claude" ? "model" : `${id}_model` as const;
    const found = coaches?.find((c) => c.id === id)?.models ?? [];
    const chosen = settings[key];
    const options = id === "claude" ? MODELS : [
      { data: "", label: `${NAMES[id]} 默认` }, ...found.map((m) => ({ data: m.id, label: m.name })),
      ...(chosen && !found.some((m) => m.id === chosen) ? [{ data: chosen, label: chosen }] : []),
    ];
    return <PanelSectionRow key={id}>
      <DropdownItem label={inUse.length > 1 ? `${NAMES[id]} 模型` : "模型"} rgOptions={options} selectedOption={chosen}
        onChange={(o) => guide.save(key, o.data)} />
    </PanelSectionRow>;
  };

  return <>
    <PanelSection title={game || "没有运行中的游戏"}>
      {!canDrawOverGames && <PanelSectionRow>当前 Steam 版本里没找到图层接口，提示可能无法显示在游戏上。</PanelSectionRow>}
      {/* the button does both better; these are for a Deck where it can't */}
      {settings.hotkey === "none" && <PanelSectionRow>
        <ButtonItem layout="below" onClick={() => guide.askFromMenu()}>下一步该做什么？</ButtonItem>
      </PanelSectionRow>}
      {(settings.hotkey === "none" || !canHear) && <PanelSectionRow>
        <TextField label="问一个问题" value={question} onChange={(e) => setQuestion(e.target.value)} />
        <ButtonItem layout="below" disabled={!question.trim()} onClick={() => guide.askFromMenu(question)}>提问</ButtonItem>
      </PanelSectionRow>}
      {lastHint && <PanelSectionRow>{lastHint}{seconds ? `（${seconds} 秒）` : ""}</PanelSectionRow>}
      {lastVoices.map((v) => <PanelSectionRow key={v.coach}>{NAMES[v.coach]}：{v.hint}</PanelSectionRow>)}
      <PanelSectionRow>
        {watch
          ? <ButtonItem label={`正在盯着：${watch}`} layout="below" onClick={() => guide.setWatch("")}
              description={state.paused ? pauseText(state.paused) : "到时候才提示。看画面会持续消耗用量"}>不用盯了</ButtonItem>
          : <>
            <TextField label="帮我盯着" description="例如“选牌时帮我挑”。也可以按住快捷键说" disabled={!game} value={wish} onChange={(e) => setWish(e.target.value)} />
            <ButtonItem layout="below" disabled={!game || !wish.trim()} onClick={() => { guide.setWatch(wish); setWish(""); }}>开始盯</ButtonItem>
          </>}
      </PanelSectionRow>
    </PanelSection>

    <PanelSection title="指导方式">
      {game && <PanelSectionRow>
        <ToggleField label="这个游戏单独设置" checked={own} onChange={(on) => guide.save("own", on)}
          description={own ? "下面这一组只用于这个游戏。关闭后改回通用的，单独的设置会清掉" : "打开后，下面这一组可以只为这个游戏修改"} />
      </PanelSectionRow>}
      <PanelSectionRow>
        <DropdownItem label="主教练" rgOptions={coachOptions} selectedOption={settings.coach}
          description={<>{coaches ? coaches.map((c) => <div key={c.id}>{coachStatus(c)}</div>) : "正在检测已安装的 AI…"}</>}
          onChange={(o) => guide.save("coach", o.data)} />
      </PanelSectionRow>
      {inUse.map(modelOf)}
      <PanelSectionRow>
        <DropdownItem label="思考强度" description="需要算数或规划时调高，会更慢、更耗用量" rgOptions={EFFORTS} selectedOption={settings.effort}
          onChange={(o) => guide.save("effort", o.data)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <DropdownItem label="提示深度" description="想自己思考，就选后两种。看完还想知道更多，长按快捷键说“再多说一点”" rgOptions={DEPTHS} selectedOption={settings.depth}
          onChange={(o) => guide.save("depth", o.data)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <ToggleField label="标注" checked={settings.marks} disabled={!settings.captions} onChange={(on) => guide.save("marks", on)}
          description={settings.captions ? `目标明显变化、移走或切换场景时自动清除标注，最多显示 ${MARK_SECONDS} 秒` : "弹幕已关闭，标注需要保持打开"} />
      </PanelSectionRow>
      <PanelSectionRow>
        <ToggleField label="弹幕" checked={settings.captions} disabled={!settings.marks} onChange={(on) => guide.save("captions", on)}
          description={settings.marks ? "关闭后只显示标注。没有可标注的位置，或者你打字提问时，仍会用文字回答" : "标注已关闭，弹幕需要保持打开"} />
      </PanelSectionRow>
      <PanelSectionRow>
        <ToggleField label="固定弹幕" description="弹幕停在画面上方不滑动，直到下一次提问，最多停两分钟"
          checked={settings.pinned} onChange={(on) => guide.save("pinned", on)} />
      </PanelSectionRow>
      {others.length > 0 && settings.captions && <PanelSectionRow>
        <ToggleField label="多个 AI 一起发弹幕" checked={settings.both} onChange={(on) => guide.save("both", on)}
          description={<>
            <div>手动提问时，所有可用的 AI 都会回答，各自消耗用量。只有主教练会在画面上添加标注</div>
            {settings.both && others.map((c) => problems[c.id] && <div key={c.id}>上次没发出来：{problems[c.id]}</div>)}
          </>} />
      </PanelSectionRow>}
    </PanelSection>

    {game && <PanelSection title="这个游戏">
      <PanelSectionRow>
        <TextField label="我在这个游戏里的目标" value={goal ?? settings.goals[game] ?? ""}
          onChange={(e) => setGoal(e.target.value)}
          onBlur={() => goal !== undefined && guide.save("goals", { ...settings.goals, [game]: goal })} />
      </PanelSectionRow>
      {notes && <PanelSectionRow>
        <ButtonItem layout="below" description="主教练记下的牌组、任务等要点。开新的一局，或者它记错了，可以清空。之后的回复会写进一条新的 Steam 笔记" onClick={() => guide.clearMemory().then(setNotes)}>
          清空 AI 对这个游戏的记忆
        </ButtonItem>
      </PanelSectionRow>}
    </PanelSection>}

    <PanelSection title="通用设置">
      <PanelSectionRow>
        <ToggleField label="回复写进 Steam 笔记" checked={settings.steam_notes} onChange={(on) => guide.save("steam_notes", on)}
          description={<>
            <div>同一局或同一章的问答写在一条笔记里，标题由主教练取，会随 Steam 云同步</div>
            {settings.steam_notes && notesFailed && <div>上次没写进去，可能是这个 Steam 版本不支持</div>}
          </>} />
      </PanelSectionRow>
      <PanelSectionRow>
        <DropdownItem label="回答语言" description="弹幕、标签和笔记用的语言" rgOptions={LANGUAGES} selectedOption={settings.language}
          onChange={(o) => guide.save("language", o.data)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <DropdownItem label="快捷键" rgOptions={HOTKEYS} selectedOption={settings.hotkey}
          description={`短按：看当前画面给建议。${canHear ? `长按：说出问题，松开发送，最长 20 秒。录音由 Codex 来听，会发给 OpenAI，消耗 Codex 用量${settings.coach === "codex" ? "" : "；主教练是 Claude 时，要先写成文字，多等几秒"}` : "长按说话需要先安装并登录 Codex"}`}
          onChange={(o) => guide.save("hotkey", o.data)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <DropdownItem label="Agent 的位置" rgOptions={PLACES} selectedOption={settings.crab}
          onChange={(o) => guide.save("crab", o.data)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <ToggleField label="一直显示 Agent" description="关闭后只在工作时出现。常驻可能略微增加耗电"
          checked={settings.crab_idle} onChange={(on) => guide.save("crab_idle", on)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <SliderField label="盯画面的间隔" description="帮你盯着时，两次看画面之间至少隔这么久。越短越及时，也越耗用量" value={settings.watch_every} min={10} max={120} step={10} showValue valueSuffix=" 秒"
          onChange={(v) => guide.save("watch_every", v)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <DropdownItem label="每小时看画面上限" description="帮你盯着时，到了上限就暂停，手动提问不受影响" rgOptions={AUTO_LIMITS} selectedOption={settings.auto_limit}
          onChange={(o) => guide.save("auto_limit", o.data)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <ButtonItem layout="below" onClick={guide.demo}>测试图层</ButtonItem>
      </PanelSectionRow>
    </PanelSection>

    <Update />
  </>;
};

export default definePlugin(() => {
  guide.start();
  routerHook.addGlobalComponent("SkydeckOverlay", Overlay);
  return {
    name: "Skydeck",
    titleView: <div className={staticClasses.Title}>Skydeck</div>,
    content: <Panel />,
    icon: <FaMapSigns />,
    guide,
    onDismount() {
      guide.stop();
      routerHook.removeGlobalComponent("SkydeckOverlay");
    },
  };
});
