import { addEventListener, callable, removeEventListener } from "@decky/api";
import { Navigation, Router } from "@decky/ui";
import { useEffect, useState } from "react";

export interface Mark {
  type: "circle" | "box" | "arrow";
  label: string;
  // fractions of the screen, 0..1
  x1: number; y1: number; x2: number; y2: number;
  step?: number; // order to do things in
}
export interface Settings {
  model: string;
  effort: string;
  hotkey: string;
  duration: number;
  interval: number;
  goals: Record<string, string>;
}
interface Answer {
  hint?: string; marks?: Mark[]; seconds?: number;
  error?: string; busy?: boolean; unchanged?: boolean;
}
export interface State {
  phase: "idle" | "capturing" | "thinking" | "showing" | "error";
  hint: string;
  marks: Mark[];
  seconds?: number;
  auto: boolean;
  settings?: Settings;
}

const getSettings = callable<[], Settings>("get_settings");
const setSetting = callable<[key: string, value: unknown], Settings>("set_setting");
const analyze = callable<[game: string, question: string, auto: boolean], Answer>("analyze");
const warmUp = callable<[game: string], Answer>("warm_up");
const stopWorker = callable<[], void>("stop_worker");

export const currentGame = () => Router.MainRunningApp?.display_name ?? "";
const KEEP_SECONDS = 120; // numbered steps take a while to carry out; a tap still closes them
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Guide {
  state: State = { phase: "idle", hint: "", marks: [], auto: false };
  private listeners = new Set<() => void>();
  private hideTimer?: ReturnType<typeof setTimeout>;
  private autoTimer?: ReturnType<typeof setTimeout>;
  private asking = false;
  private run = 0; // answers to a cancelled run are dropped

  start() {
    addEventListener("captured", this.onCaptured);
    addEventListener("button", this.onButton);
    getSettings().then((settings) => this.set({ settings })).catch(console.error);
  }

  stop() {
    this.run++;
    clearTimeout(this.hideTimer);
    clearTimeout(this.autoTimer);
    removeEventListener("captured", this.onCaptured);
    removeEventListener("button", this.onButton);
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

  private onButton = (kind: "hold" | "tap") => {
    if (kind === "hold") this.ask();
    else if (this.state.phase !== "idle") this.dismiss();
  };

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

  ask = async (question = "", auto = false) => {
    if (this.asking) return;
    this.asking = true;
    clearTimeout(this.hideTimer);
    const run = ++this.run;
    // Our own drawing must be gone before the screenshot is taken.
    const wasVisible = this.state.phase !== "idle";
    this.set({ phase: "capturing", hint: "", marks: [] });
    if (wasVisible) await sleep(200);
    let answer: Answer;
    try {
      answer = await analyze(currentGame(), question, auto);
    } catch (e) {
      answer = { error: "插件后端没有响应" };
      console.error("[Skydeck]", e);
    } finally {
      this.asking = false;
    }
    if (run !== this.run) return;
    if (answer.unchanged) return this.set({ phase: "idle" });
    if (answer.busy) return this.show("error", "上一次分析还没结束，请稍等", [], undefined, 3);
    if (answer.error) {
      if (auto) this.setAuto(false);
      return this.show("error", answer.error, [], undefined, 6);
    }
    this.show("showing", answer.hint ?? "", answer.marks ?? [], answer.seconds,
      !auto && answer.marks?.some((m) => m.step) ? KEEP_SECONDS : undefined);
  };

  show(phase: "showing" | "error", hint: string, marks: Mark[], seconds?: number, duration = this.state.settings?.duration ?? 12) {
    clearTimeout(this.hideTimer);
    this.set({ phase, hint, marks, seconds });
    this.hideTimer = setTimeout(this.dismiss, duration * 1000);
  }

  demo = () => {
    Navigation.CloseSideMenus();
    this.show("showing", "这是测试图层：文字、圆圈、方框和箭头都应该能看到", [
      { type: "circle", label: "圆圈", x1: 0.12, y1: 0.35, x2: 0.27, y2: 0.6 },
      { type: "box", label: "方框", x1: 0.42, y1: 0.38, x2: 0.6, y2: 0.58 },
      { type: "arrow", label: "箭头", x1: 0.72, y1: 0.65, x2: 0.86, y2: 0.42 },
    ]);
  };

  // Auto mode is never saved: it uses up the Claude plan, so it starts off every time.
  setAuto = (auto: boolean) => {
    clearTimeout(this.autoTimer);
    this.set({ auto });
    if (auto) {
      warmUp(currentGame()).catch(console.error);
      this.autoTimer = setTimeout(this.autoTick, 3000);
    } else {
      stopWorker().catch(console.error);
    }
  };

  private autoTick = async () => {
    if (!currentGame()) return this.setAuto(false);
    // Wait for the current hint to go away, so the overlay never flickers.
    if (this.state.phase === "idle") await this.ask("", true);
    if (this.state.auto) {
      const wait = this.state.phase === "idle" ? this.state.settings?.interval ?? 30 : this.state.settings?.duration ?? 12;
      this.autoTimer = setTimeout(this.autoTick, (wait + 0.5) * 1000);
    }
  };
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
