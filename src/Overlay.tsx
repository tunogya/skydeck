import * as DeckyUI from "@decky/ui";
import { FC, useEffect, useRef, useState } from "react";
import { Area, currentGame, guide, Mark, useGuide } from "./guide";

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

const YELLOW = "#ffd23f"; // for marks that come without a colour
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

// While Claude thinks: a busy crab and words from nowhere, straight on the picture.
const WORDS = [
  "Blorptating", "Quibblifying", "Zorbulating", "Snorfluxing", "Glimmerfuzzing", "Wobbulating",
  "Fnordling", "Skronkifying", "Plinkerating", "Vexulating", "Gribbleweaving", "Thrumbling",
  "Xylofizzing", "Murmurgating", "Splorping", "Quantumbling", "Dribblecasting", "Zibberating",
  "Froobulating", "Krangling", "Nebuloodling", "Whiffleplexing", "Moogulating", "Squonking",
];

// Claude Code's crab on a grid of 18 x 12, one flat colour. The eyes are holes the game shows through.
// What it does while it works, one pose per POSE_MS. Blocks only jump from place to place, as in a
// terminal, so each pose costs the game a single frame.
const POSE_MS = 240;
interface Pose { lift?: number; squat?: boolean; arms?: number; look?: number; blink?: boolean; foot?: number }
const walk = (look: number): Pose[] => [0, 1, 0, 1].map((foot) => ({ look, foot }));
const SQUAT: Pose = { squat: true, arms: 1 };
const JUMP: Pose = { lift: 2, arms: -3 };
const WORKING: Pose[] = [
  ...walk(0), ...walk(-1), ...walk(1), { blink: true }, {}, SQUAT, JUMP, SQUAT, JUMP, SQUAT, {},
];

const crabPath = ({ lift = 0, squat, arms = 0, look = 0, blink, foot }: Pose) => {
  const block = (x: number, y: number, width: number, height: number) => `M${x} ${y}h${width}v${height}h${-width}z`;
  const top = 2 - lift + (squat ? 1 : 0);
  return [
    block(3, top, 12, 8),
    ...[1, 15].map((x) => block(x, top + 4 + arms, 2, 2)),
    ...[5, 12].map((x) => block(x + look, top + (blink ? 3 : 2), 1, blink ? 0.67 : 2)),
    ...[4, 6, 11, 13].map((x, i) => block(x, top + 8, 1, squat || i % 2 === foot ? 1 : 2)),
  ].join("");
};

const Crab: FC<{ color: string; mood: Mood }> = ({ color, mood }) => {
  const [step, setStep] = useState(0);
  useEffect(() => {
    setStep(0);
    if (mood !== "thinking") return; // otherwise it stands still, which costs no frames
    const timer = setInterval(() => setStep((n) => n + 1), POSE_MS);
    return () => clearInterval(timer);
  }, [mood]);
  return (
    <svg width="54" height="36" viewBox="0 0 18 12" shapeRendering="crispEdges"
      style={{ flexShrink: 0, opacity: mood === "resting" ? 0.4 : 0.7, transition: "opacity .3s" }}>
      <path fill={color} fillRule="evenodd" d={crabPath(mood === "thinking" ? WORKING[step % WORKING.length] : {})} />
    </svg>
  );
};

// A made-up word pops out letter by letter, stays a moment, and makes way for the next one.
const LETTER_MS = 90;
const HOLD_MS = 2200;
const Mutter: FC = () => {
  const [word, setWord] = useState(() => Math.floor(Math.random() * WORDS.length));
  const [shown, setShown] = useState(1);
  const letters = `${WORDS[word]}…`;
  const done = shown > letters.length; // one step more than letters: the last one has to land too
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!done) return setShown(shown + 1);
      setWord((word + 1 + Math.floor(Math.random() * (WORDS.length - 1))) % WORDS.length);
      setShown(1);
    }, done ? HOLD_MS : LETTER_MS);
    return () => clearTimeout(timer);
  }, [shown, word]);
  // Letters still to come already take their place, so that nothing shifts while it grows.
  return <div style={{ whiteSpace: "nowrap" }}>{Array.from(letters, (letter, i) => (
    <span key={i} style={{
      position: "relative", top: i === shown - 1 ? -4 : 0, visibility: i < shown ? "visible" : "hidden",
    }}>{letter}</span>
  ))}</div>;
};

/** The hint slides by once, right to left. Words still being written join at the end.
 * It crosses the whole picture, so besides a fitting colour it has an edge. */
const Caption: FC<{ text: string; color: string; edge: string }> = ({ text, color, edge }) => {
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
        position: "absolute", left: "100%", whiteSpace: "nowrap", 
        color, fontSize: 26, fontWeight: 600, lineHeight: "36px", WebkitTextStroke: `4px ${edge}d9`, paintOrder: "stroke fill",
      }}>
        {text}
      </div>
    </div>
  );
};

type Mood = "resting" | "thinking" | "failed";

/** The crab has one fixed place at the edge of the screen. What it has to say stands next to it,
 * or below it at the top centre, so that the crab itself never moves. */
const Mascot: FC<{ place: string; mood: Mood; color: string; text: string }> = ({ place, mood, color, text }) => {
  const right = place.endsWith("right");
  const centre = place === "top-center";
  const horizontal = centre ? { left: "50%", transform: "translateX(-50%)", width: "max-content" }
    : right ? { right: 20 } : { left: 20 };
  const vertical = place.startsWith("middle") ? { top: "50%", transform: "translateY(-50%)" }
    : centre ? { top: 8 } : place.startsWith("top") ? { top: 20 } : { bottom: 20 };
  return (
    <div className={INK} style={{
      position: "absolute", ...horizontal, ...vertical,
      display: "flex", flexDirection: centre ? "column" : right ? "row-reverse" : "row", alignItems: "center", gap: centre ? 2 : 10, maxWidth: "76%",
      color, fontSize: 22, fontWeight: 600, lineHeight: "30px",
    }}>
      <Crab color={color} mood={mood} />
      {mood === "thinking" ? <Mutter /> : text && <div>{text}</div>}
    </div>
  );
};

/** Is a game running? Steam has no event for it that we could use here. */
const useInGame = () => {
  const [inGame, setInGame] = useState(() => !!currentGame());
  useEffect(() => {
    const timer = setInterval(() => setInGame(!!currentGame()), 3000);
    return () => clearInterval(timer);
  }, []);
  return inGame;
};

const Label: FC<{ x: number; y: number; text: string; color: string }> = ({ x, y, text, color }) => (
  <div className={INK} style={{
    position: "absolute", left: pct(clamp(x, 0.07, 0.93)), top: pct(clamp(y, 0.01, 0.93)),
    transform: "translateX(-50%)", padding: "2px 8px", borderRadius: 6, whiteSpace: "nowrap",
    background: color, color: "#111", fontSize: 17, fontWeight: 700, lineHeight: "24px",
  }}>{text}</div>
);

const Step: FC<{ x: number; y: number; step: number; color: string }> = ({ x, y, step, color }) => (
  <div className={INK} style={{
    position: "absolute", left: pct(clamp(x, 0.02, 0.98)), top: pct(clamp(y, 0.03, 0.97)),
    transform: "translate(-50%, -50%)", minWidth: 36, height: 36, boxSizing: "border-box", borderRadius: 18,
    border: `3px solid ${color}`, background: "#111", color,
    fontSize: 22, fontWeight: 800, lineHeight: "30px", textAlign: "center",
  }}>{step}</div>
);

const Shape: FC<{ mark: Mark }> = ({ mark: { type, label, x1, y1, x2, y2, step, color = YELLOW } }) => {
  return <>
    <div className={INK} style={{
      position: "absolute", left: pct(x1), top: pct(y1), width: pct(x2 - x1), height: pct(y2 - y1),
      margin: -6, padding: 6, boxSizing: "content-box",
      border: `4px solid ${color}`, borderRadius: type === "circle" ? "50%" : 10,
      boxShadow: `0 0 0 2px ${EDGE}, inset 0 0 0 2px ${EDGE}`,
    }} />
    {label && <Label x={(x1 + x2) / 2} y={y1 > 0.08 ? y1 - 0.06 : y2 + 0.02} text={label} color={color} />}
    {step && <Step x={x1} y={y1} step={step} color={color} />}
  </>;
};

export const Overlay: FC = () => {
  const { phase, hint, hintRead, run, marks, colors, looking, settings } = useGuide();
  const inGame = useInGame();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    guide.inkAreas = () => inkAreas(root.current);
    return () => { guide.inkAreas = () => []; };
  }, []);
  const atRest = inGame && !!settings?.crab_idle;
  const busy = phase === "thinking" || phase === "showing" || phase === "error";
  const mood: Mood = phase === "thinking" ? phase : phase === "error" ? "failed" : "resting";
  const caption = hint && !hintRead && (phase === "thinking" || phase === "showing");
  // gamescope only takes a screenshot when a new frame arrives, and a still menu never sends
  // any. One faint blinking pixel does.
  const tick = looking || phase === "capturing";
  if (!atRest && !busy) return tick ? <Tick /> : null;
  // The screenshot for Claude is taken while "capturing": only the crab may be on it.
  return (
    <div id="skydeck-overlay" ref={root} style={{ position: "fixed", inset: 0, zIndex: 7002, pointerEvents: "none" }}>
      <KeepComposited />
      {tick && <Tick />}
      {marks.map((mark, i) => <Shape key={i} mark={mark} />)}
      <Mascot place={settings?.crab ?? "top-center"} mood={mood} color={phase === "error" ? colors.error : colors.crab}
        text={phase === "error" ? hint : ""} />
      {caption && <Caption key={run} text={hint} color={colors.hint} edge={colors.edge} />}
    </div>
  );
};
