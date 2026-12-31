import { addEventListener, definePlugin, removeEventListener, routerHook } from "@decky/api";
import { ButtonItem, DropdownItem, PanelSection, PanelSectionRow, SliderField, staticClasses, TextField, ToggleField } from "@decky/ui";
import { FC, useEffect, useState } from "react";
import { FaMapSigns } from "react-icons/fa";
import { clearNotes, currentGame, getNotes, guide, installVoice, removeVoice, useGuide, voiceStatus, VoiceStatus } from "./guide";
import { canDrawOverGames, Overlay } from "./Overlay";

const MODELS = [
  { data: "claude-opus-5-6", label: "Opus 5.6（最准）" },
  { data: "claude-sonnet-5-6", label: "Sonnet 5.6（均衡）" },
  { data: "claude-haiku-5-5", label: "Haiku 5.5（最省）" },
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
const keys = (verb: string) =>
  [...["L4", "L5", "R4", "R5"].map((b) => ({ data: b, label: `${verb} ${b}` })), { data: "none", label: "关闭" }];

const VoicePanel: FC = () => {
  const { settings } = useGuide();
  const [status, setStatus] = useState<VoiceStatus>();
  const [percent, setPercent] = useState(0);
  useEffect(() => {
    voiceStatus().then(setStatus).catch(console.error);
    const onProgress = (value: number) => {
      setPercent(value);
      // Also covers a panel that was closed and opened again during the download.
      setStatus((s) => s?.installed ? s : { installed: false, installing: true });
    };
    addEventListener("voice_download", onProgress);
    return () => { removeEventListener("voice_download", onProgress); };
  }, []);
  if (!settings || !status) return null;
  const install = () => {
    setPercent(0);
    setStatus({ installed: false, installing: true });
    installVoice().then(setStatus).catch(console.error);
  };
  return <PanelSection title="语音提问">
    {status.error && <PanelSectionRow>{status.error}</PanelSectionRow>}
    {!status.installed && <PanelSectionRow>
      <ButtonItem layout="below" disabled={status.installing} onClick={install}
        description="约 290 MB，只需下载一次。在本机识别，录音不会上传，识别出的文字会发给 Claude">
        {status.installing ? `正在下载 ${percent}%` : "下载语音识别"}
      </ButtonItem>
    </PanelSectionRow>}
    {status.installed && <>
      <PanelSectionRow>
        <DropdownItem label="语音键" description="按住说话，松开提问，最长 20 秒。游戏也会收到这个按键"
          rgOptions={keys("按住").filter((o) => o.data === "none" || o.data !== settings.hotkey)} selectedOption={settings.voice_key}
          onChange={(o) => guide.save("voice_key", o.data)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <ButtonItem layout="below" onClick={() => removeVoice().then(setStatus)}>删除语音识别</ButtonItem>
      </PanelSectionRow>
    </>}
  </PanelSection>;
};

const Panel: FC = () => {
  const { settings, auto, lastHint, seconds } = useGuide();
  const [question, setQuestion] = useState("");
  const game = currentGame();
  const [goal, setGoal] = useState<string>();
  const [notes, setNotes] = useState("");
  useEffect(() => { getNotes(game).then(setNotes).catch(console.error); }, [game, lastHint]);
  if (!settings) return <PanelSection title="正在加载…" />;

  return <>
    <PanelSection title={game || "没有运行中的游戏"}>
      {!canDrawOverGames && <PanelSectionRow>当前 Steam 版本里没找到图层接口，提示可能无法显示在游戏上。</PanelSectionRow>}
      <PanelSectionRow>
        <ButtonItem layout="below" onClick={() => guide.askFromMenu()}>下一步该做什么？</ButtonItem>
      </PanelSectionRow>
      <PanelSectionRow>
        <TextField label="问一个问题" value={question} onChange={(e) => setQuestion(e.target.value)} />
        <ButtonItem layout="below" disabled={!question.trim()} onClick={() => guide.askFromMenu(question)}>提问</ButtonItem>
      </PanelSectionRow>
      {lastHint && <PanelSectionRow>{lastHint}{seconds ? `（${seconds} 秒）` : ""}</PanelSectionRow>}
      <PanelSectionRow>
        <ToggleField label="自动指导" description="画面变化并停稳后自动分析，会持续消耗 Claude 用量"
          checked={auto} disabled={!game} onChange={guide.setAuto} />
      </PanelSectionRow>
    </PanelSection>

    {notes && <PanelSection title="游戏笔记">
      <PanelSectionRow><div style={{ fontSize: 14, lineHeight: "20px", whiteSpace: "pre-wrap" }}>{notes}</div></PanelSectionRow>
      <PanelSectionRow>
        <ButtonItem layout="below" description="开新的一局后，Claude 记错了可以清空" onClick={() => clearNotes(game).then(setNotes)}>清空笔记</ButtonItem>
      </PanelSectionRow>
    </PanelSection>}

    <VoicePanel />

    <PanelSection title="设置">
      {game && <PanelSectionRow>
        <TextField label="我在这个游戏里的目标" value={goal ?? settings.goals[game] ?? ""}
          onChange={(e) => setGoal(e.target.value)}
          onBlur={() => goal !== undefined && guide.save("goals", { ...settings.goals, [game]: goal })} />
      </PanelSectionRow>}
      <PanelSectionRow>
        <DropdownItem label="快捷键" description="长按提问，短按关闭提示" rgOptions={keys("长按")} selectedOption={settings.hotkey}
          onChange={(o) => guide.save("hotkey", o.data)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <DropdownItem label="小螃蟹的位置" rgOptions={PLACES} selectedOption={settings.crab}
          onChange={(o) => guide.save("crab", o.data)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <ToggleField label="一直显示小螃蟹" description="关闭后只在工作时出现。常驻可能略微增加耗电"
          checked={settings.crab_idle} onChange={(on) => guide.save("crab_idle", on)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <DropdownItem label="模型" rgOptions={MODELS} selectedOption={settings.model}
          onChange={(o) => guide.save("model", o.data)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <DropdownItem label="思考强度" description="需要算数或规划时调高，会更慢、更耗用量" rgOptions={EFFORTS} selectedOption={settings.effort}
          onChange={(o) => guide.save("effort", o.data)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <SliderField label="自动指导间隔" description="两次自动分析之间至少隔这么久" value={settings.interval} min={10} max={120} step={10} showValue valueSuffix=" 秒"
          onChange={(v) => guide.save("interval", v)} />
      </PanelSectionRow>
      <PanelSectionRow>
        <ButtonItem layout="below" onClick={guide.demo}>测试图层</ButtonItem>
      </PanelSectionRow>
    </PanelSection>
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
