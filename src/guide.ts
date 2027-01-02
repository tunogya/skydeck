import { addEventListener, callable, removeEventListener } from "@decky/api";
import { Navigation, Router } from "@decky/ui";
import { useEffect, useState } from "react";
import type { Kind, Mood, Point } from "./sketch";
import { noteReplies, noteTitle, Reply, startNewNote } from "./steamNotes";

export interface Mark {
  type: Kind;
  label: string;
  // fractions of the screen, 0..1
  x1: number; y1: number; x2: number; y2: number;
  about?: Area; // what an arrow or a cross is about, since these stand beside or on top of it
  points?: Point[]; // along which a drag or a route goes
  mood?: Mood;
  step?: number; // order to do things in
  color?: string; // fits the picture around it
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
  crab: string; // where it lives, such as "top-center"
  crab_idle: boolean;
  marks: boolean; // circles, boxes, numbers and arrows; these or the captions are always on
  captions: boolean;
  pinned: boolean; // captions stand still instead of sliding by
  depth: Depth; // how much a first answer gives away
  steam_notes: boolean; // write the replies down in the game's Steam notes
  language: string; // to answer in; empty: that of the game
  watch_every: number; // seconds at least between two looks of the coach
  auto_limit: number; // of those in an hour; 0: any number
  goals: Record<string, string>;
  games?: Record<string, Partial<Settings>>; // by name, those with their own values for some of the above
}
interface Answer {
  lang?: string; hint?: string; title?: string; scene?: string; heard?: string; watch?: string; marks?: Mark[]; seconds?: number;
  quiet?: boolean; // not the moment the player spoke of
  error?: string; unheard?: boolean; busy?: boolean; cancelled?: boolean;
}
/** Chosen by the backend to stand out from what is behind the words on the last screenshot. */
export interface Colors { crab: string; logo: string; error: string; lanes: Lane[] }
/** One for each of the captions. */
export interface Lane { text: string; edge: string; crab: string; logo: string }
/** What an AI that is not the main coach has to say. */
export interface Second { coach: CoachId; lang: string; hint: string; done: boolean; read: boolean }
/** A caption that has lost its place to something newer, and still slides on until it has left the screen. */
export interface Passing { run: number; lane: number; text: string; lang: string; sign?: CoachId }
/** What is left of a limit of someone's plan: percent, and when it starts anew, in seconds since 1970. */
export type Left = [percent: number, resets: number | null];
type Screen = "same" | "moving" | "replaced";
interface Look { changed?: boolean; targetChanged?: boolean; settled?: boolean; skip?: boolean; error?: string }
/** x1, y1, x2, y2 as fractions of the screen */
export type Area = [number, number, number, number];
export interface State {
  game: { id: number; name: string; shortcut: boolean }; // shortcut: added to Steam by the player
  phase: "idle" | "capturing" | "thinking" | "showing" | "error";
  recording: boolean; // the microphone is on, whatever else is going on
  snapping: boolean; // a screenshot for a question is being taken: no marks on it
  notice?: string; // why a press came to nothing
  queued: number; // questions that wait until the coach is free
  lang: string; // language code of the hint and the labels; empty for our own texts
  hint: string;
  lastHint: string; // stays readable in the quick access menu
  hintRead: boolean; // the hint has slid across the screen, or stood there long enough
  words: boolean; // the hint may be shown; with captions switched off, only when nothing else would be
  run: number;
  activeCoach?: CoachId; // the one answering, even if the player has since switched
  marks: Mark[];
  fading: boolean; // the marks are about to go
  others: CoachId[]; // the AIs that were asked besides the coach; each has a lane in this order
  voices: Second[];
  lane: number; // that of the coach's caption; the others follow below
  passing: Passing[];
  lastVoices: Second[];
  notesFailed?: boolean; // the last reply could not be written to the Steam notes
  problems: Partial<Record<CoachId, string>>; // of those others
  left: Partial<Record<CoachId, Left[]>>; // as of the last answer
  seconds?: number;
  colors: Colors;
  watch: string; // what the player wants to be told about when it comes; empty: nothing
  paused?: { why: "limit" | "plan"; until?: number }; // the coach gets no pictures for that now
  looking: boolean; // a screenshot is being taken while our drawing may stay up
  settings?: Settings; // as they are for this game
}

const getSettings = callable<[], Settings>("get_settings");
const setSetting = callable<[key: string, value: unknown, game: string], Settings>("set_setting");
const analyze = callable<[game: string, question: string, auto: boolean, run: number, steamLang: string, noteTitle: string, covered: Area[], shot: number | null, watch: string], Answer>("analyze");
const look = callable<[covered: Area[], targets: Area[], slides: Area[]], Look>("look");
const cancel = callable<[run: number], void>("cancel");
export const getCoaches = callable<[], Coach[]>("get_coaches");
export const getNotes = callable<[game: string], string>("get_notes");
const clearMemory = callable<[game: string], string>("clear_notes");
const TALK_MAX_MS = 20_000; // as in the backend
const startTalk = callable<[game: string], { error?: string }>("start_talk");
const stopTalk = callable<[], Spoken>("stop_talk");
const cancelTalk = callable<[], void>("cancel_talk");
const takeShot = callable<[covered: Area[]], Shot>("take_shot");
/** The name of a recording that the backend keeps, or why there is none. */
interface Spoken { question?: string; error?: string }
interface Shot { shot?: number; error?: string }
/** A question with what was on the screen when the player asked it. */
interface Task { question: string | Promise<Spoken>; shot: Promise<Shot> }
/** From the moment the button goes down. The recording starts at once, so that the first word is not lost. */
interface Hold { since: number; started: Promise<{ error?: string }>; shot: Promise<Shot>; timer?: ReturnType<typeof setTimeout> }
const LANE: Lane = { text: "#ffffff", edge: "#1c0f0a", crab: "#d97757", logo: "#ffffff" };
const warmUp = callable<[game: string], Answer>("warm_up");
const stopWorker = callable<[], void>("stop_worker");

const currentGame = () => {
  const app = Router.MainRunningApp;
  return { id: app?.appid ?? 0, name: app?.display_name ?? "", shortcut: !!(app as { BIsShortcut?(): boolean } | undefined)?.BIsShortcut?.() };
};
/** Only for a game that shows no text: the coach otherwise reads the language off the screen. */
const steamLanguage = async (): Promise<string> => {
  try {
    return (await SteamClient.Settings.GetCurrentLanguage()) || "schinese";
  } catch {
    return "schinese"; // like the menu
  }
};
const TASKS_MAX = 3; // the one being answered and those that wait; the last should not take much longer than 20 seconds
const KEEP_SECONDS = 120; // upper bound for pinned comments
export const MARK_SECONDS = 5; // from when the last one was drawn
const FADE_MS = 400; // of these
const TITLE_MS = 1500; // the answer matters more than the title of a note
const HOLD_MS = 350; // a press that lasts longer is for speaking
const SPEAK_MS = 800; // but nobody says anything in less than this
const LOOK_MS = 2000; // pause between two looks at the screen
const MARK_LOOK_MS = 900; // only while a target is visible
const MOVING_MS = 8000; // when the picture never settles, ask anyway after this long
// Slow down only when nothing new needs guidance and no marks need tracking.
const idleLookDelay = (stillMs: number) =>
  stillMs >= 120_000 ? 15_000 : stillMs >= 30_000 ? 10_000 : stillMs >= 10_000 ? 5000 : LOOK_MS;
const FAILS_MAX = 3; // in a row; a standing request should outlive a short loss of the network
const HOUR_MS = 3600_000;
const PLAN_STOP = 10; // percent left of the plan at which the rest is kept for the player's own questions
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Guide {
  state: State = { game: currentGame(), phase: "idle", lang: "", hint: "", lastHint: "", queued: 0, recording: false, snapping: false, hintRead: false, words: true, run: 0, marks: [], fading: false, watch: "", looking: false,
    others: [], voices: [], lane: 0, passing: [], lastVoices: [], problems: {}, left: {},
    colors: { crab: "#d97757", logo: "#ffffff", error: "#ff6b6b", lanes: [LANE, LANE] } };
  private listeners = new Set<() => void>();
  private hideTimer?: ReturnType<typeof setTimeout>;
  private markTimer?: ReturnType<typeof setTimeout>;
  private marksExpired = false;
  private marksShown = 0; // the most at a time in this run
  private autoTimer?: ReturnType<typeof setTimeout>;
  private gameTimer?: ReturnType<typeof setInterval>;
  private asking: "auto" | "manual" | false = false;
  private pending?: { run: number; answer: Promise<Answer> }; // a dismissed request may still be releasing the backend
  private lastAsked = 0;
  private stored?: Settings; // for all games
  private hold?: Hold;
  private snaps = 0;
  private queue: Task[] = [];
  private waiting = new Set<CoachId>(); // other AIs that are not done with this run
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private question = ""; // of the current run
  private unnoted?: Reply[]; // what the others said before the coach has named the scene; afterwards undefined
  private autoAnswer = false; // the answer on screen may give way to the next moment
  private changedSince = 0;
  private failedLooks = 0;
  private failedAsks = 0;
  private calmSince?: number;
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
    getSettings().then(this.apply).catch(console.error);
  }

  stop() {
    clearInterval(this.gameTimer);
    this.clear();
    if (this.state.watch) this.setWatch("");
    clearTimeout(this.autoTimer);
    removeEventListener("captured", this.onCaptured);
    removeEventListener("partial", this.onPartial);
    removeEventListener("second", this.onSecond);
    removeEventListener("left", this.onLeft);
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

  // Steam may switch apps without ever reporting an empty MainRunningApp.
  private syncGame = () => {
    const game = currentGame();
    if (game.id === this.state.game.id && game.name === this.state.game.name) return false;
    this.clear();
    if (this.state.watch) this.setWatch("");
    this.lastAsked = 0;
    this.autoAnswer = false;
    this.set({ game, lastHint: "", seconds: undefined, lastVoices: [], problems: {} });
    if (this.stored) this.apply(this.stored);
    return true;
  };

  private current(run: number) {
    return run === this.run && !this.syncGame();
  }

  private onCaptured = (auto: boolean, colors: Colors, others: CoachId[], run: number, activeCoach?: CoachId) => {
    if (!this.current(run) || !this.asking) return;
    this.waiting = new Set(others);
    this.set({ colors, others, activeCoach });
    if (this.state.phase === "capturing") this.set({ phase: auto ? "idle" : "thinking" });
  };

  private onPartial = (run: number, lang: string, hint: string, marks: Mark[]) => {
    if (!this.current(run) || !this.asking || this.screen === "replaced") return;
    this.set({ phase: "thinking", lang, hint, marks: this.visibleMarks(marks) });
  };

  private onSecond = (run: number, coach: CoachId, lang: string, hint: string, done: boolean, problem: string) => {
    if (!this.current(run) || this.screen === "replaced") return;
    if (done) {
      this.waiting.delete(coach);
      this.set({ problems: { ...this.state.problems, [coach]: problem } });
    }
    // Hiding the caption must not swallow the event that releases the next question.
    if (this.state.settings?.captions === false) {
      if (done) {
        this.rest();
        this.next().catch(console.error);
      }
      return;
    }
    const rest = (voices: Second[]) => voices.filter((v) => v.coach !== coach);
    const { voices, lastVoices } = this.state;
    const read = voices.some((v) => v.coach === coach && v.read);
    const now: Second[] = done && !hint ? [] : [{ coach, lang, hint, done, read }];
    this.set({ voices: [...rest(voices), ...now], ...(done ? { lastVoices: [...rest(lastVoices), ...now] } : {}) });
    if (!done) return this.rest();
    if (!hint) {
      this.rest();
      return void this.next().catch(console.error);
    }
    if (this.unnoted) this.unnoted.push({ who: NAMES[coach], hint });
    else this.note([{ who: NAMES[coach], hint }]);
    this.rest();
    this.next().catch(console.error);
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

  /** An earlier caption has left the screen. */
  onPassed = (run: number, lane: number) => {
    this.set({ passing: this.state.passing.filter((p) => p.run !== run || p.lane !== lane) });
  };

  /** Everything that slides by right now. Nothing the player does takes it away; it goes on until it has left the screen.
   * Pinned captions never leave by themselves, so they are not among these. */
  private sliding(others = this.state.others, voices = this.state.voices): Passing[] {
    const { settings, phase, words, hint, hintRead, lang, run, lane, passing } = this.state;
    if (settings?.pinned) return [];
    const sign = (coach: CoachId) => others.length ? coach : undefined;
    return [
      ...passing,
      ...(phase !== "error" && words && hint && !hintRead ? [{ run, lane, text: hint, lang, sign: sign(this.state.activeCoach ?? settings?.coach ?? "claude") }] : []),
      ...voices.filter((v) => v.hint && !v.read && others.includes(v.coach))
        .map((v) => ({ run, lane: lane + 1 + others.indexOf(v.coach), text: v.hint, lang: v.lang, sign: v.coach })),
    ];
  }

  /** Is another AI still thinking, or its caption still on the way? */
  private talking() {
    return this.waiting.size > 0 || this.state.voices.some((v) => !(v.done && v.read));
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

  /** A short press asks about the picture, a long one takes down what the player says until it ends. */
  private onButton = (down: boolean) => {
    if (!down) return this.letGo();
    if (this.hold) return;
    this.syncGame();
    if (this.full()) return;
    const hold: Hold = this.hold = {
      since: Date.now(), shot: this.snap(),
      started: startTalk(this.state.game.name).catch((e) => {
        console.error("[Skydeck]", e);
        return { error: "插件后端没有响应" };
      }),
    };
    hold.timer = setTimeout(() => this.beginTalk(hold).catch(console.error), HOLD_MS);
  };

  private letGo() {
    const { hold } = this;
    if (!hold || this.syncGame()) return;
    this.hold = undefined;
    clearTimeout(hold.timer);
    this.set({ recording: false });
    const length = Date.now() - hold.since;
    if (length < SPEAK_MS) cancelTalk().catch(console.error);
    if (length < HOLD_MS) this.enqueue("", hold.shot)?.catch(console.error);
    else if (length >= SPEAK_MS) this.endTalk(hold).catch(console.error);
  }

  private async beginTalk(hold: Hold) {
    const { error } = await hold.started;
    if (this.hold !== hold) return;
    if (error) {
      this.hold = undefined;
      return this.tell(error);
    }
    this.set({ recording: true, notice: undefined });
    hold.timer = setTimeout(() => this.letGo(), TALK_MAX_MS - (Date.now() - hold.since));
    const { settings, game } = this.state;
    if (!this.asking && settings?.coach === "codex") warmUp(game.name).catch(console.error); // it takes seconds, which pass while the player speaks
  }

  private async endTalk(hold: Hold) {
    const spoken = stopTalk().catch((e): Spoken => {
      console.error("[Skydeck]", e);
      return { error: "插件后端没有响应" };
    });
    await this.enqueue(spoken, hold.shot);
  }

  /** No more questions at a time than TASKS_MAX. */
  private full() {
    // A menu question can arrive between button down and button up.
    const now = this.queue.length + Number(!!this.hold) + (this.asking === "manual" || this.waiting.size ? 1 : 0);
    if (now < TASKS_MAX) return false;
    this.tell(`最多同时处理 ${TASKS_MAX} 个问题，请稍等`);
    return true;
  }

  private tell(notice: string) {
    clearTimeout(this.noticeTimer);
    this.set({ notice });
    this.noticeTimer = setTimeout(() => this.set({ notice: undefined }), 4000);
  }

  /** What is on the screen now. Marks would hide the game, so they are out of sight meanwhile. */
  private async snap(): Promise<Shot> {
    const { game } = this.state;
    this.snaps++;
    const marked = this.state.marks.length > 0;
    this.set({ snapping: true });
    try {
      if (marked) await sleep(200);
      if (this.syncGame() || this.state.game !== game) return {};
      return await takeShot(this.inkAreas());
    } catch (e) {
      console.error("[Skydeck]", e);
      return { error: "插件后端没有响应" };
    } finally {
      this.set({ snapping: --this.snaps > 0 });
    }
  }

  /** Asked at once, or when the questions before it are answered. Nothing that is being answered is cancelled for it. */
  private enqueue(question: Task["question"], shot: Task["shot"]) {
    this.queue.push({ question, shot });
    if (this.asking === "auto" && this.state.phase !== "thinking") this.dismiss(); // not on the screen yet
    return this.next();
  }

  private async next() {
    const task = this.asking || this.waiting.size ? undefined : this.queue.shift();
    this.set({ queued: this.queue.length });
    if (task) await this.ask(task.question, false, task.shot);
  }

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
    if (before?.marks && !settings.marks) this.expireMarks();
    if (!before?.pinned && settings.pinned) this.set({ passing: [] });
    if (before?.captions && !settings.captions) this.set({ words: false, hintRead: true, voices: [], passing: [] });
    this.rest();
  }

  /** End the answer. Captions slide on. */
  dismiss = () => {
    this.noteAll();
    if (this.pending?.run === this.run || this.state.others.length) cancel(this.run).catch(console.error);
    this.run++;
    this.asking = false;
    this.waiting.clear();
    clearTimeout(this.hideTimer);
    this.resetMarks();
    this.set({ phase: "idle", activeCoach: undefined, hint: "", marks: [], others: [], voices: [], lane: 0, passing: this.sliding() });
  };

  /** Everything off the screen at once: it is about another game, or the plugin stops. */
  private clear() {
    this.queue = [];
    clearTimeout(this.noticeTimer);
    this.dismiss();
    if (this.hold) {
      clearTimeout(this.hold.timer);
      this.hold = undefined;
      cancelTalk().catch(console.error);
    }
    this.set({ notice: undefined, queued: 0, recording: false });
    this.set({ passing: [] });
  }

  /** From the quick access menu: get the menu off the screen first. */
  askFromMenu = async (question = "") => {
    this.syncGame();
    const { game } = this.state;
    Navigation.CloseSideMenus();
    await sleep(700);
    this.syncGame();
    // Compare the game, not the run: an old hint that expires meanwhile must not swallow the question.
    if (this.state.game === game && !this.full()) await this.enqueue(question, this.snap());
  };

  ask = async (question: Task["question"] = "", auto = false, shot?: Task["shot"]): Promise<void> => {
    if (this.syncGame() && (auto || shot)) return;
    if (this.asking) return;
    if (!auto) shot ??= this.snap();
    if (this.waiting.size) cancel(this.run).catch(console.error);
    this.asking = auto ? "auto" : "manual";
    this.lastAsked = Date.now();
    this.calmSince = undefined;
    this.changedSince = 0;
    if (!auto && this.state.watch) { // don't carry a long idle delay past a button press
      clearTimeout(this.autoTimer);
      this.autoTimer = setTimeout(this.autoTick, LOOK_MS);
    }
    clearTimeout(this.hideTimer);
    this.resetMarks();
    const run = ++this.run;
    this.question = typeof question === "string" ? question : "";
    this.unnoted = [];
    this.waiting.clear();
    // Words still sliding by go on undisturbed, and the new ones take a free lane. The coach is told to overlook them.
    const passing = this.sliding();
    const taken = (lane: number) => passing.some((p) => p.lane === lane);
    let lane = 0;
    while (taken(lane) || (this.state.settings?.both && taken(lane + 1))) lane++;
    // An automatic question takes its screenshot now. The rest of our drawing must be gone by then.
    const wasVisible = this.state.phase !== "idle";
    const words = this.state.settings?.captions !== false || !!question || (this.state.settings?.depth ?? "answer") !== "answer";
    this.set({ phase: auto ? "capturing" : "thinking", run, activeCoach: undefined, hintRead: false, words, hint: "", marks: [], others: [], voices: [], lane, passing, lastVoices: [] });
    if (auto && wasVisible) await sleep(200);
    let answer: Answer;
    try {
      // Accept a new hold immediately, but don't send it until the old analyze() has finished.
      if (this.pending) await this.pending.answer.catch(() => {});
      const [language, title, spoken, taken] = await Promise.all([steamLanguage(), this.noteTitle(),
        typeof question === "string" ? { question } as Spoken : question, shot]);
      if (!this.current(run)) return;
      this.screen = "same" as Screen; // changes while we wait
      const problem = spoken.error ? { error: spoken.error, unheard: true } : taken?.error ? { error: taken.error } : undefined;
      this.pending = { run, answer: problem ? Promise.resolve(problem) : analyze(this.state.game.name, spoken.question ?? "", auto, run, language, title, auto ? this.inkAreas() : [], taken?.shot ?? null, this.state.watch) };
      this.watchScreen(run, auto).catch(console.error);
      answer = await this.pending.answer;
    } catch (e) {
      answer = { error: "插件后端没有响应" };
      console.error("[Skydeck]", e);
    } finally {
      if (this.pending?.run === run) this.pending = undefined;
      if (run === this.run) this.asking = false;
    }
    if (!this.current(run)) return;
    if (answer.error && answer.unheard) { // that says nothing about the other questions
      this.tell(answer.error);
      this.dismiss();
      return this.next();
    }
    if (answer.busy) answer = { error: "上一次分析还没结束，请稍等" };
    if (answer.error) {
      this.noteAll();
      if (auto && ++this.failedAsks < FAILS_MAX) {
        this.dismiss();
        return this.next();
      }
      if (auto) this.setWatch("");
      this.queue = []; // they would most likely fail as well
      this.set({ queued: 0 });
      return this.show("error", answer.error, [], undefined, 6);
    }
    if (answer.cancelled || this.screen === "replaced") {
      this.dismiss(); // the auto loop looks again when it is due
      return this.next();
    }
    if (auto) this.failedAsks = 0;
    if (answer.quiet) {
      this.dismiss();
      return this.next();
    }
    const watch = auto ? "" : answer.watch ?? "";
    if (watch) this.setWatch(watch === "stop" ? "" : watch, false);
    // While everything moves, the words still help but the marks would point at the wrong place.
    const marks = this.visibleMarks(answer.marks ?? []);
    this.autoAnswer = auto || !!watch; // a pinned confirmation must not hold up what it confirms
    if (answer.heard) this.question = answer.heard;
    this.set({ lastHint: answer.hint ?? "" });
    this.noteAll(answer.hint ? [{ hint: answer.hint }] : [], answer.title, answer.scene);
    if (!this.state.words) {
      if (marks.length || auto) this.set({ hintRead: true });
      else this.set({ words: true }); // the player pressed the button and would see nothing at all
    }
    this.show("showing", answer.hint ?? "", marks, answer.seconds, KEEP_SECONDS, answer.lang);
    if (!auto && marks.length) this.dropOldMarks(run).catch(console.error);
    if (this.state.hintRead || !answer.hint) this.onHintRead();
    this.next().catch(console.error);
  };

  /** While the coach is thinking, notice that the picture is out of date. Only an automatic question is given up for that. */
  private async watchScreen(run: number, mayCancel: boolean) {
    const current = () => this.asking && this.current(run);
    while (current()) {
      await sleep(this.state.marks.length ? MARK_LOOK_MS : LOOK_MS);
      if (!current() || this.state.phase === "capturing") continue;
      const now = await this.look();
      if (!current() || now.error) continue;
      this.screen = now.changed ? "moving" : "same";
      if ((now.changed || now.targetChanged) && this.state.marks.length) this.expireMarks();
      if (now.changed && now.settled && mayCancel) {
        this.screen = "replaced";
        this.set({ hint: "", marks: [], voices: [], passing: this.sliding() });
        await cancel(run);
        return;
      }
    }
  }

  private resetMarks() {
    clearTimeout(this.markTimer);
    this.markTimer = undefined;
    this.marksExpired = false;
    this.marksShown = 0;
    if (this.state.fading) this.set({ marks: [], fading: false });
  }

  /** Streaming updates and the final answer share one deadline, which starts anew only when another mark is added. */
  private visibleMarks(marks: Mark[]) {
    if (this.marksExpired || this.state.settings?.marks === false || this.screen === "moving") return [];
    if (marks.length > this.marksShown) {
      const run = this.run;
      this.marksShown = marks.length;
      clearTimeout(this.markTimer);
      if (this.state.fading) this.set({ fading: false });
      this.markTimer = setTimeout(() => {
        if (!this.current(run)) return;
        this.set({ fading: true });
        this.markTimer = setTimeout(() => {
          if (this.current(run)) this.expireMarks();
        }, FADE_MS);
      }, MARK_SECONDS * 1000 - FADE_MS);
    }
    return marks;
  }

  private expireMarks() {
    clearTimeout(this.markTimer);
    this.markTimer = undefined;
    this.marksExpired = true;
    this.set({ marks: [], fading: false });
    this.rest();
  }

  /** A changed screen makes even numbered annotations unreliable. */
  private async dropOldMarks(run: number) {
    const current = () => this.current(run) && this.state.phase === "showing" && this.state.marks.length > 0;
    while (current()) {
      await sleep(MARK_LOOK_MS);
      if (!current()) return;
      if (this.state.snapping || this.state.looking) continue;
      const now = await this.look();
      if (!current()) return;
      if (now.changed || now.targetChanged) this.expireMarks();
    }
  }

  private async look(): Promise<Look> {
    this.set({ looking: true });
    try {
      const targets: Area[] = [], slides: Area[] = [];
      for (const { type, x1, y1, x2, y2, about, points } of this.state.marks) {
        if (type === "drag" && points) targets.push(...points.map(([x, y]): Area => [x - 0.03, y - 0.05, x + 0.03, y + 0.05]));
        else if (type === "route") slides.push([x1, y1, x2, y2].map((v, i) => Math.min(Math.max(v + (i < 2 ? -0.05 : 0.05), 0), 1)) as Area);
        else (["up", "down", "left", "right"].includes(type) ? slides : targets).push(about ?? [x1, y1, x2, y2]);
      }
      return await look(this.inkAreas(), targets, slides);
    } catch (e) {
      console.error("[Skydeck]", e);
      return { error: "插件后端没有响应" };
    } finally {
      this.set({ looking: false });
    }
  }

  show(phase: "showing" | "error", hint: string, marks: Mark[], seconds?: number, duration = KEEP_SECONDS, lang = "") {
    clearTimeout(this.hideTimer);
    // What went wrong takes the place of the coach's words, which may still be on their way.
    const passing = phase === "error" ? this.sliding([], []) : this.state.passing;
    this.set({ phase, lang, hint, marks, seconds, passing });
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
    this.clear();
    Navigation.CloseSideMenus();
    const { marks = true, captions = true, pinned = false } = this.state.settings ?? {};
    this.screen = "same";
    this.set({ run: ++this.run, hintRead: !captions, words: captions, others: [], voices: [] });
    this.show("showing", `这是测试图层：弹幕${pinned ? "会停在这里" : "滑过一次就消失"}${marks ? `，标注会在 ${MARK_SECONDS} 秒后消失` : ""}`, !marks ? [] : this.visibleMarks([
      { type: "circle", mood: "delight", label: "惊喜", x1: 0.1, y1: 0.45, x2: 0.2, y2: 0.62 },
      { type: "box", mood: "alarm", label: "危险", x1: 0.3, y1: 0.48, x2: 0.46, y2: 0.62 },
      { type: "drag", label: "", x1: 0.55, y1: 0.6, x2: 0.8, y2: 0.6, points: [[0.55, 0.6], [0.8, 0.6]] },
      { type: "route", label: "", x1: 0.1, y1: 0.74, x2: 0.45, y2: 0.9, points: [[0.1, 0.9], [0.2, 0.8], [0.32, 0.86], [0.45, 0.74]] },
      { type: "up", label: "向上看", x1: 0.9, y1: 0.43, x2: 0.96, y2: 0.56, about: [0.7, 0.2, 0.98, 0.8] },
    ]));
  };

  /** What to watch for; empty: nothing any more. Never saved: it uses up the plan, so every game starts without.
   * `start`: nobody is being asked, so get the AI going, or let it go. */
  setWatch = (watch: string, start = true) => {
    watch = watch.trim();
    if (watch && (this.syncGame() || !this.state.game.name)) return;
    clearTimeout(this.autoTimer);
    this.set({ watch, paused: undefined });
    this.changedSince = this.failedLooks = this.failedAsks = 0;
    this.calmSince = undefined;
    if (watch) {
      if (start) warmUp(this.state.game.name).catch(console.error);
      this.autoTimer = setTimeout(this.autoTick, 3000);
    } else {
      if (this.asking === "auto") {
        this.dismiss();
        this.next().catch(console.error);
      }
      if (start) stopWorker().catch(console.error);
    }
  };

  private autoTick = async () => {
    if (!this.state.watch || this.syncGame()) return;
    const timer = this.autoTimer;
    try {
      // An answer the player asked for stays until it is closed or times out.
      if (!this.asking && !this.hold && (this.state.phase === "idle" || this.autoAnswer) && this.worthLooking()) await this.askIfChanged();
    } catch (e) {
      console.error("[Skydeck]", e);
    }
    if (this.state.watch && timer === this.autoTimer) {
      const delay = this.state.marks.length && this.autoAnswer ? MARK_LOOK_MS
        : this.calmSince !== undefined && this.state.phase === "idle" && !this.state.paused
        ? idleLookDelay(Date.now() - this.calmSince) : LOOK_MS;
      this.autoTimer = setTimeout(this.autoTick, delay);
    }
  };

  /** A screenshot costs some work, so take none while its result would change nothing. */
  private worthLooking() {
    const now = Date.now();
    const paused = this.checkPause(now);
    if (this.state.phase !== "idle") return true; // old marks must go as soon as the picture changes
    const due = this.lastAsked + (this.state.settings?.watch_every ?? 10) * 1000;
    return !paused && now >= due - MOVING_MS;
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
    if (!this.state.watch || this.asking || this.hold || !this.current(run)) return;
    if (now.error) {
      this.calmSince = undefined;
      if (++this.failedLooks < 3) return;
      this.setWatch("");
      return this.show("error", now.error, [], undefined, 6);
    }
    this.failedLooks = 0;
    if (now.settled === false || (now.changed && !now.skip)) this.calmSince = undefined;
    else this.calmSince ??= Date.now();
    if (!now.changed) {
      this.changedSince = 0;
      if (now.targetChanged && this.state.marks.length) this.expireMarks();
      return;
    }
    this.changedSince ||= Date.now();
    if (this.state.marks.length) this.expireMarks();
    // Wait for animations to end, but some games never stand still.
    if (!now.settled && Date.now() - this.changedSince < MOVING_MS) return;
    if (now.settled && this.state.phase === "showing" && this.state.hintRead) this.dismiss();
    if (this.state.phase === "showing" && !this.state.hintRead) return; // the sentence is still passing by
    if (Date.now() - this.lastAsked < (this.state.settings?.watch_every ?? 10) * 1000) return;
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
