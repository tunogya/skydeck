import { addEventListener, callable, removeEventListener } from "@decky/api";
import { Navigation, Router } from "@decky/ui";
import { useEffect, useState } from "react";

export interface Mark {
  type: "circle" | "box";
  label: string;
  // fractions of the screen, 0..1
  x1: number; y1: number; x2: number; y2: number;
  step?: number; // order to do things in
}
export interface Settings {
  model: string;
  effort: string;
  hotkey: string;
  voice_key: string;
  crab: string; // where it lives: "middle-left" or a corner
  crab_idle: boolean;
  interval: number;
  goals: Record<string, string>;
}
interface Answer {
  hint?: string; marks?: Mark[]; seconds?: number;
  error?: string; busy?: boolean; cancelled?: boolean;
}
type Screen = "same" | "moving" | "replaced";
interface Look { changed?: boolean; settled?: boolean; error?: string }
/** x1, y1, x2, y2 as fractions of the screen */
export type Area = [number, number, number, number];
export interface State {
  phase: "idle" | "listening" | "capturing" | "thinking" | "showing" | "error";
  hint: string;
  lastHint: string; // stays readable in the quick access menu
  hintRead: boolean; // the hint has slid across the screen
  run: number;
  marks: Mark[];
  seconds?: number;
  auto: boolean;
  looking: boolean; // a screenshot is being taken while our drawing may stay up
  settings?: Settings;
}

const getSettings = callable<[], Settings>("get_settings");
const setSetting = callable<[key: string, value: unknown], Settings>("set_setting");
const analyze = callable<[game: string, question: string, auto: boolean, run: number, spoken: boolean], Answer>("analyze");
const look = callable<[covered: Area[]], Look>("look");
const cancel = callable<[run: number], void>("cancel");
export interface VoiceStatus { installed: boolean; installing?: boolean; error?: string }
export const voiceStatus = callable<[], VoiceStatus>("voice_status");
export const installVoice = callable<[], VoiceStatus>("install_voice");
export const removeVoice = callable<[], VoiceStatus>("remove_voice");
export const getNotes = callable<[game: string], string>("get_notes");
export const clearNotes = callable<[game: string], string>("clear_notes");
const warmUp = callable<[game: string], Answer>("warm_up");
const stopWorker = callable<[], void>("stop_worker");

export const currentGame = () => Router.MainRunningApp?.display_name ?? "";
const KEEP_SECONDS = 120; // marks stay while the player acts on them; a tap closes them sooner
const LOOK_MS = 2000; // pause between two looks at the screen
const MOVING_MS = 8000; // when the picture never settles, ask anyway after this long
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Guide {
  state: State = { phase: "idle", hint: "", lastHint: "", hintRead: false, run: 0, marks: [], auto: false, looking: false };
  private listeners = new Set<() => void>();
  private hideTimer?: ReturnType<typeof setTimeout>;
  private autoTimer?: ReturnType<typeof setTimeout>;
  private asking = false;
  private lastAsked = 0;
  private autoAnswer = false; // the answer on screen came from auto mode
  private changedSince = 0;
  private failedLooks = 0;
  private screen: Screen = "same"; // compared with the screenshot being analysed
  /** Where our own drawing is, so that it does not count as a change. Set by the overlay. */
  inkAreas: () => Area[] = () => [];
  private run = 0; // answers to a cancelled run are dropped

  start() {
    addEventListener("captured", this.onCaptured);
    addEventListener("partial", this.onPartial);
    addEventListener("button", this.onButton);
    addEventListener("voice", this.onVoice);
    getSettings().then((settings) => this.set({ settings })).catch(console.error);
  }

  stop() {
    this.run++;
    clearTimeout(this.hideTimer);
    clearTimeout(this.autoTimer);
    removeEventListener("captured", this.onCaptured);
    removeEventListener("partial", this.onPartial);
    removeEventListener("button", this.onButton);
    removeEventListener("voice", this.onVoice);
    this.listeners.clear();
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  private onCaptured = (auto: boolean) => {
    if (this.state.phase === "capturing") this.set({ phase: auto ? "idle" : "thinking" });
  };

  private onPartial = (run: number, hint: string, marks: Mark[]) => {
    if (run !== this.run || !this.asking || this.screen === "replaced") return;
    this.set({ phase: "thinking", hint, marks: this.screen === "moving" ? [] : marks });
  };

  private onButton = (kind: "hold" | "tap") => {
    if (kind === "hold") this.ask();
    else if (this.state.phase !== "idle") this.dismiss();
  };

  private onVoice = (step: "listening" | "recognizing" | "question" | "nothing" | "error", text: string) => {
    if (step === "listening") {
      clearTimeout(this.hideTimer);
      if (this.asking) cancel(this.run).catch(console.error); // the new question matters more
      this.run++;
      this.autoAnswer = false;
      const key = this.state.settings?.voice_key ?? "";
      this.set({ phase: "listening", hint: `正在听，松开 ${key} 结束`, marks: [] });
    } else if (step === "recognizing") this.set({ phase: "listening", hint: "" });
    else if (step === "question") this.askSpoken(text).catch(console.error);
    else if (step === "nothing") this.show("error", "没有听清，请按住再说一次", [], undefined, 3);
    else this.show("error", text, [], undefined, 6);
  };

  private async askSpoken(text: string) {
    const run = this.run;
    for (let i = 0; this.asking && i < 50; i++) await sleep(100); // the cancelled question is still ending
    if (run === this.run) await this.ask(text, false, false, true);
  }

  async save<K extends keyof Settings>(key: K, value: Settings[K]) {
    this.set({ settings: await setSetting(key, value) });
  }

  dismiss = () => {
    this.run++;
    clearTimeout(this.hideTimer);
    this.set({ phase: "idle", hint: "", marks: [] });
  };

  /** From the quick access menu: get the menu off the screen first. */
  askFromMenu = async (question = "") => {
    Navigation.CloseSideMenus();
    await sleep(700);
    await this.ask(question);
  };

  /** `again`: this repeats a question whose screen changed; it is not repeated a second time. */
  ask = async (question = "", auto = false, again = false, spoken = false): Promise<void> => {
    if (this.asking) return;
    this.asking = true;
    this.lastAsked = Date.now();
    clearTimeout(this.hideTimer);
    const run = ++this.run;
    // Our own drawing must be gone before the screenshot is taken.
    const wasVisible = this.state.phase !== "idle";
    this.set({ phase: "capturing", run, hintRead: false, hint: "", marks: [] });
    if (wasVisible) await sleep(200);
    this.screen = "same" as Screen; // changes while we wait
    let answer: Answer;
    try {
      const answering = analyze(currentGame(), question, auto, run, spoken);
      this.watchScreen(run, !again).catch(console.error);
      answer = await answering;
    } catch (e) {
      answer = { error: "插件后端没有响应" };
      console.error("[Skydeck]", e);
    } finally {
      this.asking = false;
    }
    if (run !== this.run) return;
    if (answer.busy) return this.show("error", "上一次分析还没结束，请稍等", [], undefined, 3);
    if (answer.error) {
      if (auto) this.setAuto(false);
      return this.show("error", answer.error, [], undefined, 6);
    }
    if (answer.cancelled || this.screen === "replaced") {
      if (auto) return this.dismiss(); // the auto loop looks again when it is due
      return this.ask(question, false, true, spoken);
    }
    // While everything moves, the words still help but the marks would point at the wrong place.
    const marks = this.screen === "moving" ? [] : answer.marks ?? [];
    this.autoAnswer = auto;
    this.set({ lastHint: answer.hint ?? "" });
    this.show("showing", answer.hint ?? "", marks, answer.seconds);
    if (!auto && marks.length && !marks.some((m) => m.step)) this.dropOldMarks(run).catch(console.error);
    if (this.state.hintRead) this.onHintRead(); // it was a short one
  };

  /** While Claude is thinking, notice that the question is out of date. */
  private async watchScreen(run: number, mayCancel: boolean) {
    const current = () => this.asking && run === this.run;
    while (current()) {
      await sleep(LOOK_MS);
      if (!current() || this.state.phase === "capturing") continue;
      const now = await this.look();
      if (!current() || now.error) continue;
      this.screen = now.changed ? "moving" : "same";
      if (now.changed && now.settled && mayCancel) {
        this.screen = "replaced";
        this.set({ hint: "", marks: [] });
        await cancel(run);
        return;
      }
    }
  }

  /** Marks point at things on one picture. Numbered ones stay: each step the player takes changes it. */
  private async dropOldMarks(run: number) {
    const current = () => run === this.run && this.state.phase === "showing" && this.state.marks.length > 0;
    while (current()) {
      await sleep(LOOK_MS);
      if (!current()) return;
      const now = await this.look();
      if (!current() || now.error) return;
      if (now.changed && now.settled) {
        if (this.state.hintRead) this.dismiss();
        else this.set({ marks: [] });
      }
    }
  }

  private async look(): Promise<Look> {
    this.set({ looking: true });
    try {
      return await look(this.inkAreas());
    } finally {
      this.set({ looking: false });
    }
  }

  show(phase: "showing" | "error", hint: string, marks: Mark[], seconds?: number, duration = KEEP_SECONDS) {
    clearTimeout(this.hideTimer);
    this.set({ phase, hint, marks, seconds });
    this.hideTimer = setTimeout(this.dismiss, duration * 1000);
  }

  /** The hint has left the screen; without marks nothing is left to show. */
  onHintRead = () => {
    this.set({ hintRead: true });
    if (this.state.phase === "showing" && !this.state.marks.length) this.dismiss();
  };

  demo = () => {
    Navigation.CloseSideMenus();
    this.set({ run: ++this.run, hintRead: false });
    this.show("showing", "这是测试图层：字幕滑过后，圆圈和方框会留在画面上，短按快捷键关闭", [
      { type: "circle", label: "圆圈", x1: 0.12, y1: 0.35, x2: 0.27, y2: 0.6 },
      { type: "box", label: "方框", x1: 0.42, y1: 0.38, x2: 0.6, y2: 0.58 },
    ]);
  };

  // Auto mode is never saved: it uses up the Claude plan, so it starts off every time.
  setAuto = (auto: boolean) => {
    clearTimeout(this.autoTimer);
    this.set({ auto });
    this.changedSince = this.failedLooks = 0;
    if (auto) {
      warmUp(currentGame()).catch(console.error);
      this.autoTimer = setTimeout(this.autoTick, 3000);
    } else {
      stopWorker().catch(console.error);
    }
  };

  private autoTick = async () => {
    if (!currentGame()) return this.setAuto(false);
    try {
      // An answer the player asked for stays until it is closed or times out.
      if (!this.asking && (this.state.phase === "idle" || this.autoAnswer)) await this.askIfChanged();
    } catch (e) {
      console.error("[Skydeck]", e);
    }
    if (this.state.auto) this.autoTimer = setTimeout(this.autoTick, LOOK_MS);
  };

  private async askIfChanged() {
    const run = this.run;
    const now = await this.look();
    if (!this.state.auto || this.asking || run !== this.run) return;
    if (now.error) {
      if (++this.failedLooks < 3) return;
      this.setAuto(false);
      return this.show("error", now.error, [], undefined, 6);
    }
    this.failedLooks = 0;
    if (!now.changed) {
      this.changedSince = 0;
      return;
    }
    this.changedSince ||= Date.now();
    // Wait for animations to end, but some games never stand still.
    if (!now.settled && Date.now() - this.changedSince < MOVING_MS) return;
    if (now.settled && this.state.phase === "showing") {
      if (this.state.hintRead) this.dismiss();
      else this.set({ marks: [] }); // let the sentence finish
    }
    if (this.state.phase === "showing" && !this.state.hintRead) return; // the sentence is still passing by
    if (Date.now() - this.lastAsked < (this.state.settings?.interval ?? 30) * 1000) return;
    this.changedSince = 0;
    await this.ask("", true);
  }
}

export const guide = new Guide();

export function useGuide(): State {
  const [state, setState] = useState(guide.state);
  useEffect(() => {
    setState(guide.state);
    return guide.subscribe(() => setState(guide.state));
  }, []);
  return state;
}
