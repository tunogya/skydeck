import { addEventListener, removeEventListener } from "@decky/api";
import * as DeckyUI from "@decky/ui";
import { CSSProperties, FC, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { hintFont, isRightToLeft, loadHintFont, neededFonts, } from "./font";
import { Area, CoachId, guide, Lane, Left, Mark, useGuide } from "./guide";
import { EDGE_WIDTH, sketch, Stroke } from "./sketch";
import { DOT, microphoneWave, waveHeights } from "./wave";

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
const EDGE = "rgba(0,0,0,.6)";
const pct = (v: number) => `${v * 100}%`;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

// Opaque overlays hide the game. The hollow outlines are sent separately so we can check inside them.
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

/** Counts up while the coach thinks. Otherwise it stands still, which costs no frames. */
const useSteps = (mood: Mood) => {
  const [step, setStep] = useState(0);
  useEffect(() => {
    setStep(0);
    if (mood !== "thinking") return;
    const timer = setInterval(() => setStep((n) => n + 1), POSE_MS);
    return () => clearInterval(timer);
  }, [mood]);
  return step;
};

const Crab: FC<{ color: string; mood: Mood }> = ({ color, mood }) => {
  const step = useSteps(mood);
  return (
    <svg width="54" height="36" viewBox="0 0 18 12" shapeRendering="crispEdges"
      style={{ flexShrink: 0, opacity: mood === "resting" ? 0.4 : 0.7, transition: "opacity .3s" }}>
      <path fill={color} fillRule="evenodd" d={crabPath(mood === "thinking" ? WORKING[step % WORKING.length] : {})} />
    </svg>
  );
};

// The Codex logo, whole and unchanged. While its AI works a logo only breathes: brighter and fainter in turn.
// Path from @lobehub/icons-static-svg (MIT).
const CODEX_LOGO = "M8.086.457a6.105 6.105 0 013.046-.415c1.333.153 2.521.72 3.564 1.7a.117.117 0 00.107.029c1.408-.346 2.762-.224 4.061.366l.063.03.154.076c1.357.703 2.33 1.77 2.918 3.198.278.679.418 1.388.421 2.126a5.655 5.655 0 01-.18 1.631.167.167 0 00.04.155 5.982 5.982 0 011.578 2.891c.385 1.901-.01 3.615-1.183 5.14l-.182.22a6.063 6.063 0 01-2.934 1.851.162.162 0 00-.108.102c-.255.736-.511 1.364-.987 1.992-1.199 1.582-2.962 2.462-4.948 2.451-1.583-.008-2.986-.587-4.21-1.736a.145.145 0 00-.14-.032c-.518.167-1.04.191-1.604.185a5.924 5.924 0 01-2.595-.622 6.058 6.058 0 01-2.146-1.781c-.203-.269-.404-.522-.551-.821a7.74 7.74 0 01-.495-1.283 6.11 6.11 0 01-.017-3.064.166.166 0 00.008-.074.115.115 0 00-.037-.064 5.958 5.958 0 01-1.38-2.202 5.196 5.196 0 01-.333-1.589 6.915 6.915 0 01.188-2.132c.45-1.484 1.309-2.648 2.577-3.493.282-.188.55-.334.802-.438.286-.12.573-.22.861-.304a.129.129 0 00.087-.087A6.016 6.016 0 015.635 2.31C6.315 1.464 7.132.846 8.086.457zm-.804 7.85a.848.848 0 00-1.473.842l1.694 2.965-1.688 2.848a.849.849 0 001.46.864l1.94-3.272a.849.849 0 00.007-.854l-1.94-3.393zm5.446 6.24a.849.849 0 000 1.695h4.848a.849.849 0 000-1.696h-4.848z";
const LOGOS = { codex: CODEX_LOGO };

const BREATH = [0.55, 0.7, 0.85, 0.7, 0.55, 0.4];

const Logo: FC<{ path: string; color: string; mood: Mood }> = ({ path, color, mood }) => {
  const step = useSteps(mood);
  return (
    <svg width="36" height="36" viewBox="0 0 24 24"
      style={{ flexShrink: 0, opacity: mood === "resting" ? 0.4 : mood !== "thinking" ? 0.7 : BREATH[step % BREATH.length] }}>
      <path fill={color} fillRule="evenodd" clipRule="evenodd" d={path} />
    </svg>
  );
};

/** CSS fills the gaps between microphone samples, without rendering React on each frame. */
const Wave: FC<{ color: string }> = ({ color }) => {
  const [heights, setHeights] = useState(() => waveHeights());
  useEffect(() => {
    const advance = microphoneWave();
    const onLevel = (level: number) => setHeights(advance(level));
    addEventListener("level", onLevel);
    return () => { removeEventListener("level", onLevel); };
  }, []);
  return (
    <div style={{ width: 54, height: 36, flexShrink: 0, contain: "strict", display: "flex", alignItems: "center", justifyContent: "center", gap: 3, opacity: 0.9 }}>
      {heights.map((height, i) =>
        <div key={i} style={{
          width: DOT, height, borderRadius: DOT / 2, background: color,
          transition: `height ${height === DOT ? 190 : 120}ms cubic-bezier(0.22, 0.7, 0.32, 1)`,
        }} />)}
    </div>
  );
};

const Sign: FC<{ of: CoachId; colors: Lane }> = ({ of, colors }) => of === "claude"
  ? <svg width="42" height="28" viewBox="0 0 18 12" shapeRendering="crispEdges" style={{ flexShrink: 0 }}>
    <path fill={colors.crab} stroke="none" fillRule="evenodd" d={crabPath({})} />
  </svg>
  : <svg width="30" height="30" viewBox="0 0 24 24" style={{ flexShrink: 0 }}>
    <path fill={colors.logo} stroke="none" fillRule="evenodd" clipRule="evenodd" d={LOGOS[of]} />
  </svg>;

const captionStyle = (lang: string, colors: Lane): CSSProperties => ({
  display: "flex", alignItems: "center", gap: 10, fontFamily: hintFont(lang), color: colors.text, fontSize: 29, fontWeight: 400,
  lineHeight: "36px", WebkitTextStroke: `3px ${colors.edge}d9`, paintOrder: "stroke fill",
});

interface CaptionProps { run: number; text: string; lang: string; lane: number; colors: Lane; sign?: CoachId; onRead: () => void }

/** The hint slides by once, right to left, or the other way for a script that runs that way. Words still being written join at the end.
 * With several AIs each has a lane of its own, and its sign in front of the words. It crosses the whole picture, so besides a fitting colour it has an edge. */
const Caption: FC<CaptionProps> = (
  { text, lang, lane: number, colors, sign, onRead }) => {
  const rtl = isRightToLeft(lang);
  const words = useRef<HTMLDivElement>(null);
  const read = useRef(onRead); // another one once the next question is asked
  read.current = onRead;
  useEffect(() => {
    const el = words.current;
    const lane = el?.parentElement;
    if (!el || !lane) return;
    const far = 14000; // longer than any hint, so that the speed does not depend on the text
    const speed = lane.clientWidth / 7; // pixels per second
    const slide = el.animate(
      [{ transform: "translateX(0)" }, { transform: `translateX(${rtl ? far : -far}px)` }], { duration: far / speed * 1000 });
    const timer = setInterval(() => {
      const [now, all] = [el.getBoundingClientRect(), lane.getBoundingClientRect()];
      if (rtl ? now.left > all.right : now.right < all.left) read.current();
    }, 250);
    return () => { slide.cancel(); clearInterval(timer); };
  }, [rtl]);
  return (
    // The whole lane counts as ours: the words move while a screenshot is being taken.
    <div className={INK} style={{ position: "absolute", left: 0, right: 0, top: `${14 + 6 * number}%`, height: 36 }}>
      <div ref={words} lang={lang || "zh-CN"} dir={rtl ? "rtl" : "ltr"} style={{
        position: "absolute", [rtl ? "right" : "left"]: "100%", whiteSpace: "nowrap", ...captionStyle(lang, colors),
      }}>
        {sign && <Sign of={sign} colors={colors} />}
        <span>{text}</span>
      </div>
    </div>
  );
};

/** The same words standing still, in the middle of their lane. Long ones take several lines and push the lanes below
 * further down. Standing still costs the game no frames. */
const Pinned: FC<CaptionProps> = ({ text, lang, colors, sign, onRead }) => {
  useEffect(() => {
    const timer = setTimeout(onRead, Math.min(3000 + text.length * 120, 12000));
    return () => clearTimeout(timer);
  }, [text]);
  return (
    <div className={INK} lang={lang || "zh-CN"} dir={isRightToLeft(lang) ? "rtl" : "ltr"} style={{ ...captionStyle(lang, colors), overflowWrap: "anywhere" }}>
      {sign && <Sign of={sign} colors={colors} />}
      <span>{text}</span>
    </div>
  );
};

const LOW = 25; // percent; with more than this left nobody needs to know

/** What is left of the plan, if that is little. Goes away by itself when the limit starts anew. */
const useLow = (left: Left[]) => {
  const [, again] = useState(0);
  const now = Date.now() / 1000;
  const low = left.filter(([percent, resets]) => percent <= LOW && (!resets || resets > now));
  const next = Math.min(...low.map(([, resets]) => resets ?? Infinity));
  useEffect(() => {
    if (next === Infinity) return;
    const timer = setTimeout(() => again((n) => n + 1), Math.min((next - Date.now() / 1000) * 1000 + 500, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  });
  return low.length ? Math.ceil(Math.min(...low.map(([percent]) => percent))) : undefined;
};

type Mood = "resting" | "listening" | "thinking" | "failed";

/** The crab, or the logo of the coach in use, has one fixed place at the edge of the screen. What went wrong stands
 * next to it, or below it at the top centre, so that it never moves itself. */
const Mascot: FC<{ coach: CoachId; place: string; mood: Mood; color: string; logo: string; text: string; queued: number; left: Left[] }> = (
  { coach, place, mood, color, logo, text, queued, left }) => {
  const low = useLow(left);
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
      {mood === "listening" ? <Wave color={coach === "claude" ? color : logo} />
        : coach === "claude" ? <Crab color={color} mood={mood} /> : <Logo path={LOGOS[coach]} color={logo} mood={mood} />}
      {queued > 0 && <div className={INK} style={{
        fontSize: 15, lineHeight: "18px", whiteSpace: "nowrap", opacity: 0.8, color: coach === "claude" ? color : logo,
        ...(centre ? { position: "absolute", right: `calc(50% + ${coach === "claude" || mood === "listening" ? 33 : 24}px)`, top: 9 } : {}),
      }}>+{queued}</div>}
      {low !== undefined && <div className={INK} style={{
        fontSize: 15, lineHeight: "18px", whiteSpace: "nowrap", opacity: 0.8, color: coach === "claude" ? color : logo,
        // at the top centre it hangs on the side, so that the sign stays in the middle
        ...(centre ? { position: "absolute", left: `calc(50% + ${coach === "claude" || mood === "listening" ? 33 : 24}px)`, top: 9 } : {}),
      }}>剩 {low}%</div>}
      {text && <div>{text}</div>}
    </div>
  );
};

const Label: FC<{ x: number; y: number; text: string; lang: string; color: string }> = ({ x, y, text, lang, color }) => (
  <div className={INK} lang={lang || "zh-CN"} style={{
    position: "absolute", left: pct(clamp(x, 0.07, 0.93)), top: pct(clamp(y, 0.01, 0.93)), transform: "translateX(-50%)",
    whiteSpace: "nowrap", ...captionStyle(lang, { text: color, edge: "#1c0f0a", crab: color, logo: color }), fontSize: 25, lineHeight: "30px",
  }}>{text}</div>
);

// A blot of the pen with the number in it.
const BLOT = "M1 15C2 6 10 0 20 1C31 1 39 8 38 19C38 30 31 38 20 38C9 39 0 27 1 15Z";
const Step: FC<{ x: number; y: number; step: number; color: string }> = ({ x, y, step, color }) => (
  <div className={INK} style={{
    position: "absolute", left: pct(clamp(x, 0.02, 0.98)), top: pct(clamp(y, 0.03, 0.97)), transform: "translate(-50%, -50%)",
    width: 39, height: 39, color: "#1c0f0a", fontFamily: hintFont(""), fontSize: 28, lineHeight: "39px", textAlign: "center",
  }}>
    <svg width="39" height="39" viewBox="0 0 39 39" style={{ position: "absolute", left: 0, top: 0, overflow: "visible", transform: `rotate(${step * 70}deg)` }}>
      <path d={BLOT} fill={color} stroke={EDGE} strokeWidth="1.5" />
    </svg>
    <span style={{ position: "relative" }}>{step}</span>
  </div>
);

const SCREEN = [1280, 800]; // what the lines are made for; other screens stretch them

/** One after the other, each stroke appears along the way the pen went, which takes the game a few frames. Then it stands still. */
const Strokes: FC<{ strokes: Stroke[]; width: number; height: number; color: string }> = ({ strokes, width, height, color }) => {
  const svg = useRef<SVGSVGElement>(null);
  const [id] = useState(() => `skydeck-${Math.random().toString(36).slice(2)}`);
  const [drawn, setDrawn] = useState(false);
  useLayoutEffect(() => {
    setDrawn(false);
    let delay = 0;
    const running = Array.from(svg.current?.querySelectorAll("mask path") ?? [], (path, i) => {
      const one = path.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: strokes[i].ms, delay, easing: "ease-out", fill: "backwards" });
      delay += strokes[i].ms;
      return one;
    });
    const last = running[running.length - 1];
    if (last) last.onfinish = () => setDrawn(true);
    return () => running.forEach((one) => one.cancel());
  }, [strokes]);
  const mask = (i: number) => drawn ? undefined : `url(#${id}-${i})`;
  return (
    <svg ref={svg} width="100%" height="100%" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" style={{ display: "block", overflow: "visible" }}>
      {!drawn && strokes.map(({ spine }, i) => (
        <mask key={i} id={`${id}-${i}`} maskUnits="userSpaceOnUse" x={-300} y={-300} width={width + 600} height={height + 600}>
          <path d={spine} pathLength={1} fill="none" stroke="#fff" strokeWidth="16" strokeLinejoin="round" strokeDasharray="1 1" />
        </mask>
      ))}
      {/* the edges first, so that none crosses a line */}
      {strokes.map(({ shape }, i) => <path key={`e${i}`} d={shape} mask={mask(i)} fill="none" stroke={EDGE} strokeWidth={2 * EDGE_WIDTH} strokeLinejoin="round" />)}
      {strokes.map(({ shape }, i) => <path key={`f${i}`} d={shape} mask={mask(i)} fill={color} />)}
    </svg>
  );
};

const Shape: FC<{ mark: Mark; lang: string }> = ({ lang, mark: { type, label, x1, y1, x2, y2, points, mood, step, color = YELLOW } }) => {
  const [width, height] = [Math.max((x2 - x1) * SCREEN[0], 1), Math.max((y2 - y1) * SCREEN[1], 1)];
  const above = y1 > 0.1;
  const strokes = useMemo(() => sketch({
    kind: type, width, height, mood, above, seed: Math.round(x1 * 1e3) * 1009 + Math.round(y1 * 1e3),
    points: points?.map(([x, y]) => [(x - x1) * SCREEN[0], (y - y1) * SCREEN[1]]),
  }), [type, x1, y1, width, height, mood, JSON.stringify(points)]);
  const outside = type === "circle" || type === "box" || type === "underline";
  const [startX, startY] = points ? [points[0][0] - 0.03, points[0][1] - 0.045] : [x1 - 0.008, y1 - 0.012];
  const under = (mood === "alarm") === above; // the label keeps out of the way of the three strokes
  return <>
    {/* An arrow or a cross covers what is under it, so it counts as our own drawing. Lines around or below a thing do not: the
      * thing is looked at. A drag or a route counts only where the pen went. */}
    <div className={outside || points ? undefined : INK}
      style={{ position: "absolute", left: pct(x1), top: pct(type === "underline" ? Math.min(y1, 0.96 - (y2 - y1)) : y1), width: pct(x2 - x1), height: pct(y2 - y1) }}>
      <Strokes strokes={strokes} width={width} height={height} color={color} />
      {points && strokes.flatMap((stroke, n) => stroke.points.map(([x, y], i) =>
        <div key={`${n} ${i}`} className={INK} style={{ position: "absolute", left: pct(x / width), top: pct(y / height), width: 12, height: 12, margin: -6 }} />))}
    </div>
    {label && <Label x={(x1 + x2) / 2} y={under ? y2 + 0.025 : y1 - 0.065} text={label} lang={lang} color={color} />}
    {step && <Step x={startX} y={startY} step={step} color={color} />}
  </>;
};

export const Overlay: FC = () => {
  const { game, phase, lang, hint, hintRead, words, run, activeCoach, marks, fading, colors, looking, settings, recording, snapping, notice, queued, others, voices, lane: first, passing, left } = useGuide();
  const root = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    guide.inkAreas = () => inkAreas(root.current);
    return () => { guide.inkAreas = () => []; };
  }, []);
  const atRest = !!game.name && !!settings?.crab_idle;
  const busy = recording || !!notice || phase === "thinking" || phase === "showing" || phase === "error";
  const problem = notice || (phase === "error" ? hint : "");
  const mood: Mood = recording ? "listening" : phase === "thinking" ? "thinking" : problem ? "failed" : "resting";
  const coach = activeCoach ?? settings?.coach ?? "claude";
  const own = coach === "claude" ? colors.crab : colors.logo;
  const pinned = !!settings?.pinned;
  const inLane = (lane: number) => colors.lanes[Math.min(lane, colors.lanes.length - 1)];
  // The earlier ones stay first, so that they slide on undisturbed.
  const captions: CaptionProps[] = passing.map((p) => ({ ...p, colors: inLane(p.lane), onRead: () => guide.onPassed(p.run, p.lane) }));
  const sign = (id: CoachId) => others.length ? id : undefined;
  if (words && hint && (pinned || !hintRead) && (phase === "thinking" || phase === "showing"))
    captions.push({ run, text: hint, lang, lane: first, colors: inLane(first), sign: sign(coach), onRead: guide.onHintRead });
  if (busy) for (const v of voices) {
    const lane = first + others.indexOf(v.coach) + 1;
    if (v.hint && (pinned || !v.read) && lane > first)
      captions.push({ run, text: v.hint, lang: v.lang, lane, colors: inLane(lane), sign: v.coach, onRead: () => guide.onSecondRead(v.coach) });
  }
  const fonts = neededFonts([...captions, ...marks.flatMap(({ label, step }) => [{ lang, text: label }, { lang: "", text: step ? `${step}` : "" }])]);
  const attach = useCallback((el: HTMLDivElement | null) => {
    root.current = el;
    if (el) loadHintFont(el.ownerDocument, fonts);
  }, [fonts]);
  // gamescope only takes a screenshot when a new frame arrives, and a still menu never sends
  // any. One faint blinking pixel does.
  const tick = looking || snapping || phase === "capturing";
  if (!atRest && !busy && !passing.length) return tick ? <Tick /> : null;
  // The screenshot for the coach is taken while "capturing": only the crab or logo and earlier captions may be on it.
  return (
    <div id="skydeck-overlay" ref={attach} style={{ position: "fixed", inset: 0, zIndex: 7002, pointerEvents: "none" }}>
      <KeepComposited />
      {tick && <Tick />}
      <div style={{ position: "absolute", inset: 0, opacity: fading ? 0 : 1, transition: fading ? "opacity .4s" : undefined }}>
        {!snapping && marks.map((mark, i) => <Shape key={i} mark={mark} lang={lang} />)}
      </div>
      <Mascot coach={coach} place={settings?.crab ?? "top-center"} mood={mood} logo={colors.logo}
        color={problem ? colors.error : own} queued={queued}
        text={problem} left={left[coach] ?? []} />
      {!pinned && captions.map((c) => <Caption key={`${c.run} ${c.lane}`} {...c} />)}
      {pinned && captions.length > 0 && <div style={{
        position: "absolute", left: "10%", right: "10%", top: "14%", display: "flex", flexDirection: "column", alignItems: "center", gap: 12,
      }}>
        {/* every AI that was asked has its place from the start, so that a late answer does not move the others */}
        {[coach, ...others].map((_, lane) => {
          const c = captions.find((one) => one.run === run && one.lane === first + lane);
          return <div key={`${run} ${lane}`} style={{ minHeight: 36 }}>{c && <Pinned {...c} />}</div>;
        })}
      </div>}
    </div>
  );
};
