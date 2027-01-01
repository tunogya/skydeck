import { addEventListener, callable, removeEventListener } from "@decky/api";
import { Navigation, Router } from "@decky/ui";
import { useEffect, useState } from "react";
import { noteReplies, noteTitle, Reply, startNewNote } from "./steamNotes";

export interface Mark {
  type: "circle" | "box";
  label: string;
  // fractions of the screen, 0..1
  x1: number; y1: number; x2: number; y2: number;
  step?: number; // order to do things in
  color?: string; // fits the picture around it
  do?: "tap" | "drag" | "drop"; // how the virtual mouse can carry the step out; a drag ends at the next step
}
export type CoachId = "claude" | "codex";
export const NAMES: Record<CoachId, string> = { claude: "Claude", codex: "Codex" };
/** An AI program that Skydeck can use, as found on this Deck. */
export interface Coach {
  id: CoachId; name: string;
  state: "ready" | "missing" | "signed_out" | "broken";
  problem?: string; models?: { id: string; name: string }[];
}
/** From a light nudge, over pointing at what matters, to the full answer. */
export type Depth = "nudge" | "point" | "answer";
export interface Settings {
  coach: CoachId; // who looks at the game and answers; draws the marks
  both: boolean; // the others, if they are ready, add a caption each
  model: string; // of Claude
  codex_model: string; // empty: Codex's own default
  effort: string;
  hotkey: string;
  act_key: string; // carries out the next step; "none": Skydeck never touches the game
  crab: string; // where it lives, such as "top-center"
  crab_idle: boolean;
  marks: boolean; // circles, boxes and numbers; these or the captions are always on
  captions: boolean;
  pinned: boolean; // captions stand still instead of sliding by
  depth: Depth; // how much a first answer gives away
  steam_notes: boolean; // write the replies down in the game's Steam notes
  language: string; // to answer in; empty: that of the game
  interval: number;
  auto_limit: number; // automatic questions in an hour; 0: any number
  goals: Record<string, string>;
  games?: Record<string, Partial<Settings>>; // by name, those with their own values for some of the above
}
interface Answer {
  lang?: string; hint?: string; title?: string; scene?: string; depth?: Depth; marks?: Mark[]; seconds?: number;
  error?: string; busy?: boolean; cancelled?: boolean;
}
/** Chosen by the backend to stand out from what is behind the words on the last screenshot. */
export interface Colors { crab: string; logo: string; error: string; lanes: [Lane, Lane] }
/** One for each of the captions. */
export interface Lane { text: string; edge: string; crab: string; logo: string }
/** What an AI that is not the main coach has to say. */
export interface Second { coach: CoachId; lang: string; hint: string; done: boolean; read: boolean }
/** What is left of a limit of someone's plan: percent, and when it starts anew, in seconds since 1970. */
export type Left = [percent: number, resets: number | null];
type Screen = "same" | "moving" | "replaced";
interface Look { changed?: boolean; settled?: boolean; skip?: boolean; error?: string }
/** x1, y1, x2, y2 as fractions of the screen */
export type Area = [number, number, number, number];
export interface State {
  game: { id: number; name: string; shortcut: boolean }; // shortcut: added to Steam by the player
  phase: "idle" | "capturing" | "thinking" | "showing" | "error";
  lang: string; // language code of the hint and the labels; empty for our own texts
  hint: string;
  lastDepth?: Depth; // of lastHint
  lastHint: string; // stays readable in the quick access menu
  hintRead: boolean; // the hint has slid across the screen, or stood there long enough
  words: boolean; // the hint may be shown; with captions switched off, only when nothing else would be
  run: number;
  marks: Mark[];
  others: CoachId[]; // the AIs that were asked besides the coach; each has a lane in this order
  voices: Second[];
  lastVoices: Second[];
  notesFailed?: boolean; // the last reply could not be written to the Steam notes
  problems: Partial<Record<CoachId, string>>; // of those others
  left: Partial<Record<CoachId, Left[]>>; // as of the last answer
  seconds?: number;
  colors: Colors;
  auto: boolean;
  paused?: { why: "limit" | "plan"; until?: number }; // automatic guidance asks nothing for now
  looking: boolean; // a screenshot is being taken while our drawing may stay up
  settings?: Settings; // as they are for this game
}

const getSettings = callable<[], Settings>("get_settings");
const setSetting = callable<[key: string, value: unknown, game: string], Settings>("set_setting");
const analyze = callable<[game: string, question: string, auto: boolean, run: number, steamLang: string, noteTitle: string, canAct: boolean], Answer>("analyze");
const look = callable<[covered: Area[]], Look>("look");
const act = callable<[run: number, step: number, app: number], { error?: string; stale?: boolean; stopped?: boolean }>("act");
const cancel = callable<[run: number], void>("cancel");
export const getCoaches = callable<[], Coach[]>("get_coaches");
export const getNotes = callable<[game: string], string>("get_notes");
const clearMemory = callable<[game: string], string>("clear_notes");
/** One press instead of typing; the backend knows them by these names. */
export const FOLLOW_UPS: Record<string, string> = { "/more": "再多说一点", "/why": "为什么？", "/other": "还有别的办法吗？" };
/** Those that fit the last hint, the one for two presses first: more of it as long as something is held back, then why. */
export const followUps = ({ lastDepth }: State) => Object.keys(FOLLOW_UPS).filter((id) => id !== "/more" || (lastDepth ?? "answer") !== "answer");
const LANE: Lane = { text: "#ffffff", edge: "#1c0f0a", crab: "#d97757", logo: "#ffffff" };
const warmUp = callable<[game: string], Answer>("warm_up");
const stopWorker = callable<[], void>("stop_worker");

const currentGame = () => {
  const app = Router.MainRunningApp;
  return { id: app?.appid ?? 0, name: app?.display_name ?? "", shortcut: !!(app as { BIsShortcut?(): boolean } | undefined)?.BIsShortcut?.() };
};
// Steam's own numbers for what its store says about a game.
const AGAINST_OTHERS = [8, 20, 36]; // has Valve's anti-cheat, MMO, online PvP
/** Why the virtual mouse must stay off in this game, if so. Steam's list isn't documented, so without one the answer is no. */
export const noActing = (id: number): string | undefined => {
  const kinds = (globalThis as { appStore?: { GetAppOverviewByAppID(id: number): { store_category?: number[] } | null } })
    .appStore?.GetAppOverviewByAppID(id)?.store_category;
  if (!kinds?.length) return "Steam 没有说明这个游戏能不能联机对战";
  return Array.from(kinds).some((k) => AGAINST_OTHERS.includes(k)) ? "这个游戏可以联机对战" : undefined;
};
/** Only for a game that shows no text: the coach otherwise reads the language off the screen. */
const steamLanguage = async (): Promise<string> => {
  try {
    return (await SteamClient.Settings.GetCurrentLanguage()) || "schinese";
  } catch {
    return "schinese"; // like the menu
  }
};
const KEEP_SECONDS = 120; // marks stay while the player acts on them; a tap closes them sooner
const TITLE_MS = 1500; // the answer matters more than the title of a note
const TWICE_MS = 400; // between two presses
const ASK_ON_MS = 10 * 60_000; // later, two presses are more likely meant for the game
const LOOK_MS = 2000; // pause between two looks at the screen
const MOVING_MS = 8000; // when the picture never settles, ask anyway after this long
const CALM_LOOKS = 5; // after this many looks at the same picture, look less often
const CALM_MS = 5000;
const HOUR_MS = 3600_000;
const PLAN_STOP = 10; // percent left of the plan at which the rest is kept for the player's own questions
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Guide {
  state: State = { game: currentGame(), phase: "idle", lang: "", hint: "", lastHint: "", hintRead: false, words: true, run: 0, marks: [], auto: false, looking: false,
    others: [], voices: [], lastVoices: [], problems: {}, left: {},
    colors: { crab: "#d97757", logo: "#ffffff", error: "#ff6b6b", lanes: [LANE, LANE] } };
  private listeners = new Set<() => void>();
  private hideTimer?: ReturnType<typeof setTimeout>;
  private autoTimer?: ReturnType<typeof setTimeout>;
  private gameTimer?: ReturnType<typeof setInterval>;
  private asking: "auto" | "manual" | false = false;
  private pending?: { run: number; answer: Promise<Answer> }; // a dismissed request may still be releasing the backend
  private lastAsked = 0;
  private stored?: Settings; // for all games
  private lastPress = 0;
  private pressTimer?: ReturnType<typeof setTimeout>;
  private canAskOn = false;
  private answeredAt = 0;
  private acting = false;
  private question = ""; // of the current run
  private unnoted?: Reply[]; // what the others said before the coach has named the scene; afterwards undefined
  private autoAnswer = false; // the answer on screen came from auto mode
  private changedSince = 0;
  private failedLooks = 0;
  private calmLooks = 0; // in a row with nothing new
  private nextLook = 0;
  private autoAsked: number[] = []; // when, in the last hour; all games together
  private screen: Screen = "same"; // compared with the screenshot being analysed
  /** Where our own drawing is, so that it does not count as a change. Set by the overlay. */
  inkAreas: () => Area[] = () => [];
  private run = 0; // answers to a cancelled run are dropped

  start() {
    this.syncGame();
    this.gameTimer = setInterval(this.syncGame, 1000);
    addEventListener("captured", this.onCaptured);
    addEventListener("partial", this.onPartial);
    addEventListener("second", this.onSecond);
    addEventListener("left", this.onLeft);
    addEventListener("button", this.onButton);
    addEventListener("act", this.onAct);
    getSettings().then(this.apply).catch(console.error);
  }

  stop() {
    clearInterval(this.gameTimer);
    this.dismiss();
    if (this.state.auto) this.setAuto(false);
    clearTimeout(this.autoTimer);
    removeEventListener("captured", this.onCaptured);
    removeEventListener("partial", this.onPartial);
    removeEventListener("second", this.onSecond);
    removeEventListener("left", this.onLeft);
    removeEventListener("button", this.onButton);
    removeEventListener("act", this.onAct);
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

  // Steam may switch apps without ever reporting an empty MainRunningApp.
  private syncGame = () => {
    const game = currentGame();
    if (game.id === this.state.game.id && game.name === this.state.game.name) return false;
    this.dismiss();
    if (this.state.auto) this.setAuto(false);
    this.lastAsked = 0;
    this.autoAnswer = false;
    this.set({ game, lastHint: "", seconds: undefined, lastVoices: [], problems: {} });
    if (this.stored) this.apply(this.stored);
    return true;
  };

  private current(run: number) {
    return run === this.run && !this.syncGame();
  }

  private onCaptured = (auto: boolean, colors: Colors, others: CoachId[], run: number) => {
    if (!this.current(run) || !this.asking) return;
    this.set({ colors, others });
    if (this.state.phase === "capturing") this.set({ phase: auto ? "idle" : "thinking" });
  };

  private onPartial = (run: number, lang: string, hint: string, marks: Mark[]) => {
    if (!this.current(run) || !this.asking || this.screen === "replaced") return;
    this.set({ phase: "thinking", lang, hint, marks: this.screen === "moving" ? [] : marks });
  };

  private onSecond = (run: number, coach: CoachId, lang: string, hint: string, done: boolean, problem: string) => {
    if (!this.current(run) || this.screen === "replaced" || this.state.settings?.captions === false) return;
    if (done) this.set({ problems: { ...this.state.problems, [coach]: problem } });
    const rest = (voices: Second[]) => voices.filter((v) => v.coach !== coach);
    const { voices, lastVoices } = this.state;
    const read = voices.some((v) => v.coach === coach && v.read);
    const now: Second[] = done && !hint ? [] : [{ coach, lang, hint, done, read }];
    this.set({ voices: [...rest(voices), ...now], ...(done ? { lastVoices: [...rest(lastVoices), ...now] } : {}) });
    if (!done || !hint) return this.rest();
    if (this.unnoted) this.unnoted.push({ who: NAMES[coach], hint });
    else this.note([{ who: NAMES[coach], hint }]);
    this.rest();
  };

  /** Captions pass quickly; the Steam notes keep them. */
  private note(replies: Reply[], title = "", scene = "", question = "") {
    const { game, settings } = this.state;
    if (!replies.length || !settings?.steam_notes || !game.name) return;
    noteReplies(game, replies, title, scene, question).then(() => this.set({ notesFailed: false }), (e) => {
      console.error("[Skydeck] could not write the Steam notes", e);
      this.set({ notesFailed: true });
    });
  }

  private async noteTitle() {
    const { game, settings } = this.state;
    if (!settings?.steam_notes || !game.name) return "";
    return Promise.race([noteTitle(game).catch(() => ""), sleep(TITLE_MS).then(() => "")]);
  }

  /** For a new run: the coach forgets the old one, and its replies go to a new note. */
  clearMemory = () => {
    startNewNote(this.state.game);
    return clearMemory(this.state.game.name);
  };

  /** The coach is done, or will not answer any more: write down what there is. */
  private noteAll(own: Reply[] = [], title = "", scene = "") {
    const replies = [...own, ...this.unnoted ?? []];
    this.unnoted = undefined;
    this.note(replies, title, scene, this.question);
  }

  private onLeft = (coach: CoachId, left: Left[]) => this.set({ left: { ...this.state.left, [coach]: left } });

  onSecondRead = (coach: CoachId) => {
    this.set({ voices: this.state.voices.map((v) => v.coach === coach ? { ...v, read: true } : v) });
    this.rest();
  };

  /** Is another AI still thinking, or its caption still on the way? */
  private talking() {
    return this.state.voices.some((v) => !(v.done && v.read));
  }

  /** Is there a pinned caption? It stays until the player closes it, the next question or the time limit. */
  private pinned(own = true) {
    const { settings, hint, words, voices } = this.state;
    return !!settings?.pinned && ((own && words && !!hint) || voices.some((v) => v.hint));
  }

  /** Close once nothing is left to show. */
  private rest() {
    const { phase, hintRead, marks } = this.state;
    if (phase === "showing" && hintRead && !marks.length && !this.talking() && !this.pinned()) this.dismiss();
  }

  /** One press asks, or ends what is going on. Two quick ones ask on about the last hint. */
  private onButton = () => {
    const now = Date.now();
    const twice = now - this.lastPress < TWICE_MS;
    this.lastPress = twice ? 0 : now;
    if (twice) {
      clearTimeout(this.pressTimer);
      if (this.canAskOn) this.ask(followUps(this.state)[0]);
      return; // otherwise it is part of the first press, which has just asked or cancelled
    }
    // Not while an answer is being written: the last hint is not the one the player is waiting for.
    this.canAskOn = this.asking !== "manual" && !!this.state.lastHint && now - this.answeredAt < ASK_ON_MS;
    const busy = this.asking === "manual" || this.state.phase !== "idle";
    if (busy || this.asking) this.dismiss(); // automatic guidance may be asking without showing it
    if (busy) return;
    if (this.canAskOn) this.pressTimer = setTimeout(() => this.ask(), TWICE_MS); // a second press may follow
    else this.ask();
  };

  /** One press, one step: the next one that the virtual mouse can do. */
  private onAct = async () => {
    const { game, settings, phase, marks, run, hint, lang, seconds } = this.state;
    if (this.acting || this.asking || phase !== "showing" || !marks.length || this.syncGame()) return;
    if ((settings?.act_key ?? "none") === "none") return;
    const reason = noActing(game.id);
    if (reason) return this.show("error", `不代为操作：${reason}`, [], undefined, 4);
    const first = Math.min(...marks.map((m) => m.step ?? Infinity));
    const mark = marks.find((m) => m.step === first);
    if (!mark?.do || mark.do === "drop") {
      this.show("error", "这一步请你自己来，做完再重新提问", marks, undefined, KEEP_SECONDS);
      await sleep(3000);
      if (this.current(run) && this.state.phase === "error") this.show("showing", hint, marks, seconds, KEEP_SECONDS, lang);
      return;
    }
    this.acting = true;
    clearTimeout(this.hideTimer);
    try {
      // Our own drawing would hide what the backend has to recognise.
      this.set({ phase: "capturing", hintRead: true, hint: "", marks: [], voices: [] });
      await sleep(200);
      if (!this.current(run)) return;
      const done = await act(run, first, game.id);
      if (!this.current(run)) return;
      if (done.error) return this.show("error", done.error, [], undefined, 5);
      if (done.stopped) return this.dismiss();
      if (done.stale) {
        this.acting = false;
        return void this.ask(); // the next press then does a step of the new answer
      }
      const rest = marks.filter((m) => m.step === undefined || m.step > (mark.do === "drag" ? first + 1 : first));
      if (!rest.some((m) => m.step)) return this.dismiss();
      this.show("showing", hint, rest, seconds, KEEP_SECONDS, lang);
    } catch (e) {
      console.error("[Skydeck]", e);
      if (this.current(run)) this.show("error", "插件后端没有响应", [], undefined, 5);
    } finally {
      this.acting = false;
    }
  };

  private apply = (stored: Settings) => {
    this.stored = stored;
    this.set({ settings: { ...stored, ...stored.games?.[this.state.game.name] } });
  };

  /** "own": whether this game has its own settings. They start as what is in force. */
  async save<K extends keyof Settings>(key: K | "own", value: Settings[K] | boolean) {
    const before = this.state.settings;
    this.apply(await setSetting(key, value, this.state.game.name));
    const settings = this.state.settings!;
    // What was just switched off also leaves the screen.
    if (before?.marks && !settings.marks) this.set({ marks: [] });
    if (before?.captions && !settings.captions) this.set({ words: false, hintRead: true, voices: [] });
    this.rest();
  }

  dismiss = () => {
    this.noteAll();
    if (this.pending?.run === this.run || this.state.others.length || this.acting) cancel(this.run).catch(console.error);
    this.run++;
    this.asking = false;
    clearTimeout(this.hideTimer);
    clearTimeout(this.pressTimer);
    this.set({ phase: "idle", hint: "", marks: [], others: [], voices: [] });
  };

  /** From the quick access menu: get the menu off the screen first. */
  askFromMenu = async (question = "") => {
    this.syncGame();
    const { game } = this.state;
    Navigation.CloseSideMenus();
    await sleep(700);
    this.syncGame();
    // Compare the game, not the run: an old hint that expires meanwhile must not swallow the question.
    if (this.state.game === game) await this.ask(question);
  };

  /** `again`: this repeats a question whose screen changed; it is not repeated a second time. */
  ask = async (question = "", auto = false, again = false): Promise<void> => {
    if (this.syncGame() && (auto || again)) return;
    if (this.asking) return;
    clearTimeout(this.pressTimer);
    if (this.state.others.length) cancel(this.run).catch(console.error);
    this.asking = auto ? "auto" : "manual";
    this.lastAsked = Date.now();
    clearTimeout(this.hideTimer);
    const run = ++this.run;
    this.question = FOLLOW_UPS[question] ?? question;
    this.unnoted = [];
    // Our own drawing must be gone before the screenshot is taken.
    const wasVisible = this.state.phase !== "idle";
    const words = this.state.settings?.captions !== false || !!question.trim() || (this.state.settings?.depth ?? "answer") !== "answer";
    this.set({ phase: "capturing", run, hintRead: false, words, hint: "", marks: [], others: [], voices: [], lastVoices: [] });
    if (wasVisible) await sleep(200);
    let answer: Answer;
    try {
      // Accept a new hold immediately, but don't send it until the old analyze() has finished.
      if (this.pending) await this.pending.answer.catch(() => {});
      const [language, title] = await Promise.all([steamLanguage(), this.noteTitle()]);
      if (!this.current(run)) return;
      this.screen = "same" as Screen; // changes while we wait
      this.pending = { run, answer: analyze(this.state.game.name, question, auto, run, language, title, this.state.settings?.act_key !== "none" && !noActing(this.state.game.id)) };
      this.watchScreen(run, !again).catch(console.error);
      answer = await this.pending.answer;
    } catch (e) {
      answer = { error: "插件后端没有响应" };
      console.error("[Skydeck]", e);
    } finally {
      if (this.pending?.run === run) this.pending = undefined;
      if (run === this.run) this.asking = false;
    }
    if (!this.current(run)) return;
    if (answer.busy) return this.show("error", "上一次分析还没结束，请稍等", [], undefined, 3);
    if (answer.error) {
      this.noteAll();
      if (auto) this.setAuto(false);
      return this.show("error", answer.error, [], undefined, 6);
    }
    if (answer.cancelled || this.screen === "replaced") {
      if (auto) return this.dismiss(); // the auto loop looks again when it is due
      return this.ask(question, false, true);
    }
    // While everything moves, the words still help but the marks would point at the wrong place.
    const marks = this.screen === "moving" ? [] : answer.marks ?? [];
    this.autoAnswer = auto;
    this.answeredAt = Date.now();
    this.set({ lastHint: answer.hint ?? "", lastDepth: answer.depth });
    this.noteAll(answer.hint ? [{ hint: answer.hint }] : [], answer.title, answer.scene);
    if (!this.state.words) {
      if (marks.length || auto) this.set({ hintRead: true });
      else this.set({ words: true }); // the player pressed the button and would see nothing at all
    }
    this.show("showing", answer.hint ?? "", marks, answer.seconds, KEEP_SECONDS, answer.lang);
    if (!auto && marks.length && !marks.some((m) => m.step)) this.dropOldMarks(run).catch(console.error);
    if (this.state.hintRead) this.onHintRead(); // it was a short one
  };

  /** While the coach is thinking, notice that the question is out of date. */
  private async watchScreen(run: number, mayCancel: boolean) {
    const current = () => this.asking && this.current(run);
    while (current()) {
      await sleep(LOOK_MS);
      if (!current() || this.state.phase === "capturing") continue;
      const now = await this.look();
      if (!current() || now.error) continue;
      this.screen = now.changed ? "moving" : "same";
      if (now.changed && now.settled && mayCancel) {
        this.screen = "replaced";
        this.set({ hint: "", marks: [], voices: [] });
        await cancel(run);
        return;
      }
    }
  }

  /** Marks point at things on one picture. Numbered ones stay: each step the player takes changes it. */
  private async dropOldMarks(run: number) {
    const current = () => this.current(run) && this.state.phase === "showing" && this.state.marks.length > 0;
    while (current()) {
      await sleep(LOOK_MS);
      if (!current()) return;
      const now = await this.look();
      if (!current() || now.error) return;
      if (now.changed && now.settled) {
        if (this.state.hintRead && !this.talking() && !this.pinned()) this.dismiss();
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

  show(phase: "showing" | "error", hint: string, marks: Mark[], seconds?: number, duration = KEEP_SECONDS, lang = "") {
    clearTimeout(this.hideTimer);
    this.set({ phase, lang, hint, marks, seconds });
    this.hideTimer = setTimeout(phase === "error" ? this.endError : this.dismiss, duration * 1000);
  }

  /** The coach failed, but the others may still have something to say. */
  private endError = () => {
    if (this.talking() || this.pinned(false)) this.show("showing", "", []), this.onHintRead();
    else this.dismiss();
  };

  /** The hint has left the screen, or a pinned one has been there long enough. */
  onHintRead = () => {
    this.set({ hintRead: true });
    this.rest();
  };

  demo = () => {
    this.dismiss();
    Navigation.CloseSideMenus();
    const { marks = true, captions = true, pinned = false } = this.state.settings ?? {};
    this.set({ run: ++this.run, hintRead: !captions, words: captions, others: [], voices: [] });
    this.show("showing", `这是测试图层：弹幕${pinned ? "会停在这里" : "滑过一次就消失"}${marks ? "，圈注会留在画面上" : ""}，按一下快捷键关闭`, !marks ? [] : [
      { type: "circle", label: "圆圈", x1: 0.12, y1: 0.35, x2: 0.27, y2: 0.6 },
      { type: "box", label: "方框", x1: 0.42, y1: 0.38, x2: 0.6, y2: 0.58 },
    ]);
  };

  // Auto mode is never saved: it uses up the plan, so it starts off every time.
  setAuto = (auto: boolean) => {
    if (auto && (this.syncGame() || !this.state.game.name)) return;
    clearTimeout(this.autoTimer);
    this.set({ auto, paused: undefined });
    this.changedSince = this.failedLooks = this.calmLooks = this.nextLook = 0;
    if (auto) {
      warmUp(this.state.game.name).catch(console.error);
      this.autoTimer = setTimeout(this.autoTick, 3000);
    } else {
      if (this.asking === "auto") this.dismiss();
      stopWorker().catch(console.error);
    }
  };

  private autoTick = async () => {
    if (!this.state.auto || this.syncGame()) return;
    const timer = this.autoTimer;
    try {
      // An answer the player asked for stays until it is closed or times out.
      if (!this.asking && !this.acting && (this.state.phase === "idle" || this.autoAnswer) && this.worthLooking()) await this.askIfChanged();
    } catch (e) {
      console.error("[Skydeck]", e);
    }
    if (this.state.auto && timer === this.autoTimer) this.autoTimer = setTimeout(this.autoTick, LOOK_MS);
  };

  /** A screenshot costs some work, so take none while its result would change nothing. */
  private worthLooking() {
    const now = Date.now();
    const paused = this.checkPause(now);
    if (this.state.phase !== "idle") return true; // old marks must go as soon as the picture changes
    const due = this.lastAsked + (this.state.settings?.interval ?? 30) * 1000;
    return !paused && now >= due - MOVING_MS && now >= this.nextLook;
  }

  private checkPause(now: number) {
    const { settings, left, paused: before } = this.state;
    const limit = settings?.auto_limit ?? 0;
    this.autoAsked = this.autoAsked.filter((at) => now - at < HOUR_MS);
    const low = (left[settings?.coach ?? "claude"] ?? []).filter(([percent, resets]) => percent <= PLAN_STOP && (!resets || resets * 1000 > now));
    const paused: State["paused"] = low.length
      ? { why: "plan", until: low.every(([, resets]) => resets) ? Math.max(...low.map(([, resets]) => resets! * 1000)) : undefined }
      : limit && this.autoAsked.length >= limit ? { why: "limit", until: this.autoAsked[this.autoAsked.length - limit] + HOUR_MS } : undefined;
    if (paused?.why !== before?.why || paused?.until !== before?.until) this.set({ paused });
    return !!paused;
  }

  private async askIfChanged() {
    const run = this.run;
    const now = await this.look();
    if (!this.state.auto || this.asking || !this.current(run)) return;
    if (now.error) {
      if (++this.failedLooks < 3) return;
      this.setAuto(false);
      return this.show("error", now.error, [], undefined, 6);
    }
    this.failedLooks = 0;
    this.calmLooks = now.changed && !now.skip ? 0 : this.calmLooks + 1;
    this.nextLook = this.calmLooks < CALM_LOOKS ? 0 : Date.now() + CALM_MS;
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
    if (now.skip || this.checkPause(Date.now())) return;
    this.autoAsked.push(Date.now());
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
