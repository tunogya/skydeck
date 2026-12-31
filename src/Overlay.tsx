import * as DeckyUI from "@decky/ui";
import { FC, useEffect, useRef, useState } from "react";
import { Area, guide, Mark, useGuide } from "./guide";

// Steam's own hook that keeps its UI layer composited over the running game.
// "Notification" is the level toasts use: visible, but the game keeps the input.
const NOTIFICATION = 1;
type CompositionHook = (level: number) => void;
const isCompositionHook = (v: unknown) => {
  if (typeof v !== "function") return false;
  const src = v.toString();
  return src.includes("AddMinimumCompositionStateRequest")
    && src.includes("RemoveMinimumCompositionStateRequest")
    && !src.includes("m_mapCompositionStateRequests");
};
const useComposition: CompositionHook | undefined =
  DeckyUI.findModuleExport(isCompositionHook) ?? (DeckyUI as any).findVar?.(isCompositionHook);
export const canDrawOverGames = !!useComposition;

const KeepComposited: FC = () => {
  useComposition?.(NOTIFICATION);
  return null;
};

const Tick: FC = () => {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => setOn((v) => !v), 50);
    return () => clearInterval(timer);
  }, []);
  return <div style={{ position: "fixed", left: 0, top: 0, width: 1, height: 1, pointerEvents: "none", zIndex: 7002, background: on ? "#111" : "#000" }} />;
};

const COLOR = "#ffd23f";
const EDGE = "rgba(0,0,0,.75)";
const pct = (v: number) => `${v * 100}%`;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

// Everything we draw carries this class, so that changes underneath it are not mistaken for the game's.
const INK = "skydeck-ink";
const inkAreas = (root: HTMLElement | null): Area[] => {
  const all = root?.getBoundingClientRect();
  if (!root || !all?.width || !all.height) return [];
  return Array.from(root.querySelectorAll(`.${INK}`), (el): Area => {
    const r = el.getBoundingClientRect();
    return [(r.left - all.left) / all.width, (r.top - all.top) / all.height,
      (r.right - all.left) / all.width, (r.bottom - all.top) / all.height];
  });
};

const Label: FC<{ x: number; y: number; text: string }> = ({ x, y, text }) => (
  <div className={INK} style={{
    position: "absolute", left: pct(clamp(x, 0.07, 0.93)), top: pct(clamp(y, 0.01, 0.93)),
    transform: "translateX(-50%)", padding: "2px 8px", borderRadius: 6, whiteSpace: "nowrap",
    background: COLOR, color: "#111", fontSize: 17, fontWeight: 700, lineHeight: "24px",
  }}>{text}</div>
);

const Step: FC<{ x: number; y: number; step: number }> = ({ x, y, step }) => (
  <div className={INK} style={{
    position: "absolute", left: pct(clamp(x, 0.02, 0.98)), top: pct(clamp(y, 0.03, 0.97)),
    transform: "translate(-50%, -50%)", minWidth: 36, height: 36, boxSizing: "border-box", borderRadius: 18,
    border: `3px solid ${COLOR}`, background: "#111", color: COLOR,
    fontSize: 22, fontWeight: 800, lineHeight: "30px", textAlign: "center",
  }}>{step}</div>
);

const Shape: FC<{ mark: Mark }> = ({ mark: { type, label, x1, y1, x2, y2, step } }) => {
  if (type === "arrow") {
    const line = { x1: pct(x1), y1: pct(y1), x2: pct(x2), y2: pct(y2), strokeLinecap: "round" as const };
    return <>
      <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" }}>
        <defs>
          <marker id="skydeck-tip" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M0 0L10 5L0 10z" fill={COLOR} stroke={EDGE} strokeWidth="0.6" />
          </marker>
        </defs>
        <line className={INK} {...line} stroke={EDGE} strokeWidth={9} />
        <line {...line} stroke={COLOR} strokeWidth={5} markerEnd="url(#skydeck-tip)" />
      </svg>
      {label && <Label x={x1} y={y1 + (y1 > y2 ? 0.015 : -0.05)} text={label} />}
      {step && <Step x={x1} y={y1} step={step} />}
    </>;
  }
  return <>
    <div className={INK} style={{
      position: "absolute", left: pct(x1), top: pct(y1), width: pct(x2 - x1), height: pct(y2 - y1),
      margin: -6, padding: 6, boxSizing: "content-box",
      border: `4px solid ${COLOR}`, borderRadius: type === "circle" ? "50%" : 10,
      boxShadow: `0 0 0 2px ${EDGE}, inset 0 0 0 2px ${EDGE}`,
    }} />
    {label && <Label x={(x1 + x2) / 2} y={y1 > 0.08 ? y1 - 0.06 : y2 + 0.02} text={label} />}
    {step && <Step x={x1} y={y1} step={step} />}
  </>;
};

export const Overlay: FC = () => {
  const { phase, hint, spoken, marks, looking } = useGuide();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    guide.inkAreas = () => inkAreas(root.current);
    return () => { guide.inkAreas = () => []; };
  }, []);
  if (phase === "idle") return looking ? <Tick /> : null;
  // Nothing may cover the screenshot, but gamescope only takes one when a new frame
  // arrives, and a still menu never sends any. One faint blinking pixel does.
  if (phase === "capturing") return <Tick />;
  const text = hint || (phase === "thinking" ? "Claude 正在看画面…" : "");
  // Keep the hint away from what it points at.
  const low = marks.filter((m) => Math.max(m.y1, m.y2) > 0.78).length;
  const high = marks.filter((m) => Math.min(m.y1, m.y2) < 0.2).length;
  return (
    <div id="skydeck-overlay" ref={root} style={{ position: "fixed", inset: 0, zIndex: 7002, pointerEvents: "none" }}>
      <KeepComposited />
      {looking && <Tick />}
      {marks.map((mark, i) => <Shape key={i} mark={mark} />)}
      {text && <div className={INK} style={{
        position: "absolute", left: "50%", transform: "translateX(-50%)", maxWidth: "76%",
        ...(low > high ? { top: 28 } : { bottom: 56 }),
        padding: "10px 18px", borderRadius: 12, background: "rgba(12,14,18,.88)",
        borderLeft: `5px solid ${phase === "error" ? "#ff6b6b" : COLOR}`,
        color: "#fff", fontSize: 20, lineHeight: "28px", fontWeight: 500,
      }}>
        {spoken && <div style={{ fontSize: 15, lineHeight: "22px", opacity: 0.7 }}>你问：{spoken}</div>}
        {text}
      </div>}
    </div>
  );
};
