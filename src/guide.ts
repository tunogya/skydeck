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
  talk_key: string; // one press to speak, the next to ask; "none" until the player picks one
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
  lang?: string; hint?: string; title?: string; scene?: string; heard?: string; depth?: Depth; marks?: Mark[]; seconds?: number;
  error?: string; busy?: boolean; cancelled?: boolean;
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
interface Look { changed?: boolean; settled?: boolean; skip?: boolean; error?: string }
/** x1, y1, x2, y2 as fractions of the screen */
export type Area = [number, number, number, number];
export interface State {
  game: { id: number; name: string; shortcut: boolean }; // shortcut: added to Steam by the player
  phase: "idle" | "capturing" | "thinking" | "showing" | "error";
  voice?: "recording" | "writing"; // a spoken question on its way, whatever else is going on
  notice?: string; // why it came to nothing
  queued: number; // questions that wait until the coach is free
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
  lane: number; // that of the coach's caption; the others follow below
  passing: Passing[];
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
const analyze = callable<[game: string, question: string, auto: boolean, run: number, steamLang: string, noteTitle: string, covered: Area[]], Answer>("analyze");
const look = callable<[covered: Area[]], Look>("look");
const cancel = callable<[run: number], void>("cancel");
export const getCoaches = callable<[], Coach[]>("get_coaches");
export const getNotes = callable<[game: string], string>("get_notes");
const clearMemory = callable<[game: string], string>("clear_notes");
/** One press instead of typing; the backend knows them by these names. */
export const FOLLOW_UPS: Record<string, string> = { "/more": "再多说一点", "/why": "为什么？", "/other": "还有别的办法吗？" };
/** Those that fit the last hint, the one for two presses first: more of it as long as something is held back, then why. */
export const followUps = ({ lastDepth }: State) => Object.keys(FOLLOW_UPS).filter((id) => id !== "/more" || (lastDepth ?? "answer") !== "answer");
/** Starts the name of a recording that the backend keeps for the coach to hear. */
const VOICE = "/voice";
const TALK_MAX_MS = 20_000; // as in the backend
const startTalk = callable<[game: string], { error?: string }>("start_talk");
const stopTalk = callable<[], { question?: string; error?: string; cancelled?: boolean }>("stop_talk");
const cancelTalk = callable<[], void>("cancel_talk");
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
const QUEUE_MAX = 3; // each one uses up some of the plan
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
  state: State = { game: currentGame(), phase: "idle", lang: "", hint: "", lastHint: "", queued: 0, hintRead: false, words: true, run: 0, marks: [], auto: false, looking: false,
    others: [], voices: [], lane: 0, passing: [], lastVoices: [], problems: {}, left: {},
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
  private queue: string[] = [];
  private waiting = new Set<CoachId>(); // other AIs that are not done with this run
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private talk?: { stopping: boolean; timer?: ReturnType<typeof setTimeout> }; // from the first press until the question is known
  private answeredAt = 0;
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
    addEventListener("talk", this.onTalk);
    getSettings().then(this.apply).catch(console.error);
  }

  stop() {
    clearInterval(this.gameTimer);
    this.clear();
    if (this.state.auto) this.setAuto(false);
    clearTimeout(this.autoTimer);
    removeEventListener("captured", this.onCaptured);
    removeEventListener("partial", this.onPartial);
    removeEventListener("second", this.onSecond);
    removeEventListener("left", this.onLeft);
    removeEventListener("button", this.onButton);
    removeEventListener("talk", this.onTalk);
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
    this.waiting = new Set(others);
    this.set({ colors, others });
    if (this.state.phase === "capturing") this.set({ phase: auto ? "idle" : "thinking" });
  };

  private onPartial = (run: number, lang: string, hint: string, marks: Mark[]) => {
    if (!this.current(run) || !this.asking || this.screen === "replaced") return;
    this.set({ phase: "thinking", lang, hint, marks: this.screen === "moving" ? [] : marks });
  };

  private onSecond = (run: number, coach: CoachId, lang: string, hint: string, done: boolean, problem: string) => {
    if (!this.current(run) || this.screen === "replaced" || this.state.settings?.captions === false) return;
    if (done) {
      this.waiting.delete(coach);
      this.set({ problems: { ...this.state.problems, [coach]: problem } });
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
      ...(phase !== "error" && words && hint && !hintRead ? [{ run, lane, text: hint, lang, sign: sign(settings?.coach ?? "claude") }] : []),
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

  /** One press asks, or clears the marks. While the coach works on an answer, the next question waits in line. Two quick ones ask on about the last hint. */
  private onButton = () => {
    const now = Date.now();
    const twice = now - this.lastPress < TWICE_MS;
    this.lastPress = twice ? 0 : now;
    if (twice) {
      clearTimeout(this.pressTimer);
      if (this.canAskOn) this.ask(followUps(this.state)[0]);
      return; // otherwise it is part of the first press, which has done its work
    }
    const working = this.asking === "manual" || this.waiting.size > 0 || this.state.phase === "thinking";
    // The last hint is not the one the player is waiting for.
    this.canAskOn = !working && !!this.state.lastHint && now - this.answeredAt < ASK_ON_MS;
    if (this.talk && !this.talk.stopping) return this.endVoice(true); // gives up the recording
    if (working || this.talk) return void this.enqueue("");
    // Captions go by themselves, so with nothing else on the screen there is nothing to end.
    const onlyWords = this.state.phase === "showing" && !this.state.marks.length && !this.pinned();
    const busy = !this.asking && this.state.phase !== "idle" && !onlyWords;
    if (busy || onlyWords || this.asking) this.dismiss(); // automatic guidance may be asking without showing it
    if (busy) return;
    if (this.canAskOn) this.pressTimer = setTimeout(() => this.ask(), TWICE_MS); // a second press may follow
    else this.ask();
  };

  /** Asked at once, or as soon as the coach and the microphone are free. Each gets a screenshot of its own, taken then. */
  private enqueue(question: string) {
    if (this.queue.length >= QUEUE_MAX) return;
    this.queue.push(question);
    if (this.asking === "auto" && this.state.phase !== "thinking") this.dismiss(); // not on the screen yet
    return this.next();
  }

  private async next() {
    this.set({ queued: this.queue.length });
    if (this.asking || this.talk || this.waiting.size || !this.queue.length) return;
    const question = this.queue.shift()!;
    this.set({ queued: this.queue.length });
    await this.ask(question);
  }

  private endVoice(cancel = false) {
    clearTimeout(this.talk?.timer);
    this.talk = undefined;
    this.set({ voice: undefined });
    if (cancel) cancelTalk().catch(console.error);
    this.next().catch(console.error);
  }

  /** One press to speak, the next to ask. The other button gives up. */
  private onTalk = () => {
    if (this.talk) this.endTalk(this.talk).catch(console.error);
    else this.beginTalk().catch(console.error);
  };

  private async beginTalk() {
    this.syncGame();
    clearTimeout(this.pressTimer);
    const talk: NonNullable<Guide["talk"]> = this.talk = { stopping: false };
    this.set({ voice: "recording", notice: undefined }); // an answer on the screen or on its way stays
    const { game } = this.state;
    let error: string | undefined;
    try {
      ({ error } = await startTalk(game.name));
    } catch (e) {
      console.error("[Skydeck]", e);
      error = "插件后端没有响应";
    }
    if (this.talk !== talk) return;
    if (error) return this.failTalk(error);
    if (talk.stopping) return;
    talk.timer = setTimeout(() => this.endTalk(talk).catch(console.error), TALK_MAX_MS);
    if (!this.asking && this.state.settings?.coach === "codex") warmUp(game.name).catch(console.error); // it takes seconds, which pass while the player speaks
  }

  private async endTalk(talk: NonNullable<Guide["talk"]>) {
    if (talk.stopping) return;
    talk.stopping = true;
    clearTimeout(talk.timer);
    this.set({ voice: "writing" });
    let result: Awaited<ReturnType<typeof stopTalk>>;
    try {
      result = await stopTalk();
    } catch (e) {
      console.error("[Skydeck]", e);
      result = { error: "插件后端没有响应" };
    }
    if (this.syncGame() || this.talk !== talk) return;
    if (result.error) return this.failTalk(result.error);
    this.talk = undefined;
    this.set({ voice: undefined });
    await (result.question ? this.enqueue(result.question) : this.next());
  }

  private failTalk(error: string) {
    clearTimeout(this.noticeTimer);
    this.set({ notice: error });
    this.noticeTimer = setTimeout(() => this.set({ notice: undefined }), 4000);
    this.endVoice();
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
    if (before?.marks && !settings.marks) this.set({ marks: [] });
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
    clearTimeout(this.pressTimer);
    this.set({ phase: "idle", hint: "", marks: [], others: [], voices: [], lane: 0, passing: this.sliding() });
  };

  /** Everything off the screen at once: it is about another game, or the plugin stops. */
  private clear() {
    this.queue = [];
    clearTimeout(this.noticeTimer);
    this.dismiss();
    this.set({ notice: undefined, queued: 0 });
    if (this.talk) this.endVoice(true);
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
    if (this.state.game === game) await this.enqueue(question);
  };

  /** `again`: this repeats a question whose screen changed; it is not repeated a second time. */
  ask = async (question = "", auto = false, again = false): Promise<void> => {
    if (this.syncGame() && (auto || again)) return;
    if (this.asking || this.talk) return;
    clearTimeout(this.pressTimer);
    if (this.state.others.length) cancel(this.run).catch(console.error);
    this.asking = auto ? "auto" : "manual";
    this.lastAsked = Date.now();
    clearTimeout(this.hideTimer);
    const run = ++this.run;
    this.question = question.startsWith(VOICE) ? "" : FOLLOW_UPS[question] ?? question;
    this.unnoted = [];
    this.waiting.clear();
    // Words still sliding by go on undisturbed, and the new ones take a free lane. The coach is told to overlook them.
    const passing = this.sliding();
    const taken = (lane: number) => passing.some((p) => p.lane === lane);
    let lane = 0;
    while (taken(lane) || (this.state.settings?.both && taken(lane + 1))) lane++;
    // The rest of our drawing must be gone before the screenshot is taken.
    const wasVisible = this.state.phase !== "idle";
    const words = this.state.settings?.captions !== false || !!question.trim() || (this.state.settings?.depth ?? "answer") !== "answer";
    this.set({ phase: "capturing", run, hintRead: false, words, hint: "", marks: [], others: [], voices: [], lane, passing, lastVoices: [] });
    if (wasVisible) await sleep(200);
    let answer: Answer;
    try {
      // Accept a new hold immediately, but don't send it until the old analyze() has finished.
      if (this.pending) await this.pending.answer.catch(() => {});
      const [language, title] = await Promise.all([steamLanguage(), this.noteTitle()]);
      if (!this.current(run)) return;
      this.screen = "same" as Screen; // changes while we wait
      this.pending = { run, answer: analyze(this.state.game.name, question, auto, run, language, title, this.inkAreas()) };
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
      this.queue = []; // they would most likely fail as well
      this.set({ queued: 0 });
      return this.show("error", answer.error, [], undefined, 6);
    }
    if (answer.cancelled || this.screen === "replaced") {
      if (auto) { // the auto loop looks again when it is due
        this.dismiss();
        return this.next();
      }
      return this.ask(question, false, true);
    }
    // While everything moves, the words still help but the marks would point at the wrong place.
    const marks = this.screen === "moving" ? [] : answer.marks ?? [];
    this.autoAnswer = auto;
    if (question.startsWith(VOICE)) this.question = answer.heard ?? "";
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
    this.next().catch(console.error);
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
        this.set({ hint: "", marks: [], voices: [], passing: this.sliding() });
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
    this.set({ run: ++this.run, hintRead: !captions, words: captions, others: [], voices: [] });
    this.show("showing", `这是测试图层：弹幕${pinned ? "会停在这里" : "滑过一次就消失"}${marks ? "，圈注会留在画面上" : ""}${pinned ? "，按一下快捷键关闭" : marks ? "，按一下快捷键清掉圈注" : ""}`, !marks ? [] : [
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
      if (this.asking === "auto") {
        this.dismiss();
        this.next().catch(console.error);
      }
      stopWorker().catch(console.error);
    }
  };

  private autoTick = async () => {
    if (!this.state.auto || this.syncGame()) return;
    const timer = this.autoTimer;
    try {
      // An answer the player asked for stays until it is closed or times out.
      if (!this.asking && !this.talk && (this.state.phase === "idle" || this.autoAnswer) && this.worthLooking()) await this.askIfChanged();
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
    if (!this.state.auto || this.asking || this.talk || !this.current(run)) return;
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
