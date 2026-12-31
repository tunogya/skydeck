import * as DeckyUI from "@decky/ui";
import { FC, ReactNode, useEffect, useRef, useState } from "react";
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

// While Claude thinks: a pulsing star and a word from nowhere, straight on the picture.
const ORANGE = "#ff8a5c";
const WORDS = [
  "Blorptating", "Quibblifying", "Zorbulating", "Snorfluxing", "Glimmerfuzzing", "Wobbulating",
  "Fnordling", "Skronkifying", "Plinkerating", "Vexulating", "Gribbleweaving", "Thrumbling",
  "Xylofizzing", "Murmurgating", "Splorping", "Quantumbling", "Dribblecasting", "Zibberating",
  "Froobulating", "Krangling", "Nebuloodling", "Whiffleplexing", "Moogulating", "Squonking",
];
const PULSE = [0.25, 0.45, 0.65, 0.85, 1, 0.85, 0.65, 0.45]; // size of the star, frame by frame

const RED = "#ff6b6b";
// No box behind our words: a dark outline keeps them readable on any picture.
const OUTLINE = { WebkitTextStroke: "4px rgba(20,12,8,.85)", paintOrder: "stroke fill" } as const;

const Star: FC<{ color: string; pulsing?: boolean }> = ({ color, pulsing }) => {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!pulsing) return;
    const timer = setInterval(() => setFrame((f) => (f + 1) % PULSE.length), 120);
    return () => clearInterval(timer);
  }, [pulsing]);
  const size = 10 * (pulsing ? PULSE[frame] : 0.85);
  const rays = [30, 90, 150].map((turn) => <line key={turn} x1={-size} x2={size} y1="0" y2="0" transform={`rotate(${turn})`} />);
  return (
    <svg width="28" height="28" viewBox="-14 -14 28 28" strokeLinecap="round" style={{ flexShrink: 0 }}>
      <g stroke="rgba(20,12,8,.85)" strokeWidth="7">{rays}</g>
      <g stroke={color} strokeWidth="3.4">{rays}</g>
    </svg>
  );
};

const Words: FC<{ star: string; pulsing?: boolean; color?: string; children: ReactNode }> =
  ({ star, pulsing, color = "#fff", children }) => (
    <div className={INK} style={{
      position: "absolute", left: "50%", transform: "translateX(-50%)", bottom: 56,
      display: "flex", gap: 10, width: "max-content", maxWidth: "76%",
      color, fontSize: 22, fontWeight: 600, lineHeight: "30px", ...OUTLINE,
    }}>
      <Star color={star} pulsing={pulsing} />
      <div>{children}</div>
    </div>
  );

/** The hint slides by once, right to left. Words still being written join at the end. */
const Caption: FC<{ text: string }> = ({ text }) => {
  const words = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = words.current;
    const lane = el?.parentElement;
    if (!el || !lane) return;
    const far = 8000; // longer than any hint, so that the speed does not depend on the text
    const speed = lane.clientWidth / 7; // pixels per second
    const slide = el.animate(
      [{ transform: "translateX(0)" }, { transform: `translateX(${-far}px)` }], { duration: far / speed * 1000 });
    const timer = setInterval(() => {
      if (el.getBoundingClientRect().right < lane.getBoundingClientRect().left) guide.onHintRead();
    }, 250);
    return () => { slide.cancel(); clearInterval(timer); };
  }, []);
  return (
    // The whole lane counts as ours: the words move while a screenshot is being taken.
    <div className={INK} style={{ position: "absolute", left: 0, right: 0, top: "14%", height: 36 }}>
      <div ref={words} style={{
        position: "absolute", left: "100%", whiteSpace: "nowrap", display: "flex", gap: 10, alignItems: "center",
        color: "#fff", fontSize: 26, fontWeight: 600, lineHeight: "36px", ...OUTLINE,
      }}>
        <Star color={ORANGE} />{text}
      </div>
    </div>
  );
};

const Thinking: FC<{ text?: string }> = ({ text }) => {
  const [word] = useState(() => WORDS[Math.floor(Math.random() * WORDS.length)]);
  return <Words star={ORANGE} color={ORANGE} pulsing>{text || `${word}…`}</Words>;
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
  const { phase, hint, hintRead, run, marks, looking } = useGuide();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    guide.inkAreas = () => inkAreas(root.current);
    return () => { guide.inkAreas = () => []; };
  }, []);
  if (phase === "idle") return looking ? <Tick /> : null;
  // Nothing may cover the screenshot, but gamescope only takes one when a new frame
  // arrives, and a still menu never sends any. One faint blinking pixel does.
  if (phase === "capturing") return <Tick />;
  const caption = hint && !hintRead && (phase === "thinking" || phase === "showing");
  return (
    <div id="skydeck-overlay" ref={root} style={{ position: "fixed", inset: 0, zIndex: 7002, pointerEvents: "none" }}>
      <KeepComposited />
      {looking && <Tick />}
      {marks.map((mark, i) => <Shape key={i} mark={mark} />)}
      {(phase === "listening" || (phase === "thinking" && !hint)) && <Thinking text={hint} />}
      {caption && <Caption key={run} text={hint} />}
      {phase === "error" && <Words star={RED}>{hint}</Words>}
    </div>
  );
};
