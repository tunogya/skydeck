import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Run the real Guide with Steam, React and Decky's RPC bridge replaced at the module boundary.
const compile = name => ts.transpileModule(readFileSync(new URL(`../src/${name}.ts`, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const outputText = compile("guide"), notesText = compile("steamNotes");

function setup(t, overrides = {}) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1e12 });
  const router = { MainRunningApp: { appid: 1, display_name: "Game" } };
  const requests = [], shots = [], cancelled = [], events = {}, noted = [], talked = [];
  const rpc = {
    get_settings: async () => ({ captions: true }),
    analyze: (game, question, auto, run, language, title, covered, shot, watch) => new Promise(resolve => requests.push({ game, question, auto, run, title, shot, watch, resolve })),
    cancel: async run => cancelled.push(run),
    take_shot: async covered => { shots.push(covered); return { shot: shots.length }; },
    warm_up: async () => {},
    stop_worker: async () => {},
    start_talk: async () => { talked.push("start"); return {}; },
    stop_talk: async () => { talked.push("stop"); return { question: "/voice" }; },
    cancel_talk: async () => { talked.push("cancel"); },
    look: async () => ({ changed: true, settled: true }),
    ...overrides,
  };
  const modules = {
    "@decky/api": {
      callable: name => rpc[name],
      addEventListener: (name, fn) => { events[name] = fn; },
      removeEventListener: name => { delete events[name]; },
    },
    "@decky/ui": { Router: router, Navigation: { CloseSideMenus() {} } },
    react: {},
    "./steamNotes": { startNewNote() {}, noteTitle: async () => "Ironclad", noteReplies: async (game, replies, title, scene, question) => { noted.push([game.name, replies.map(r => `${r.who ?? "coach"}: ${r.hint}`), title, scene, question]); } },
  };
  const exports = {};
  runInNewContext(outputText, {
    exports, require: name => modules[name], console, setTimeout, clearTimeout, setInterval, clearInterval,
    Date, SteamClient: { Settings: { GetCurrentLanguage: async () => "english" } },
  });
  const guide = exports.guide;
  guide.start();
  t.after(() => guide.stop());
  const tap = async () => { events.button(true); t.mock.timers.tick(100); events.button(false); t.mock.timers.tick(200); await nextTurn(); await nextTurn(); };
  const hold = async () => { events.button(true); t.mock.timers.tick(350); await nextTurn(); await nextTurn(); };
  const say = async () => { await hold(); t.mock.timers.tick(1000); events.button(false); await nextTurn(); await nextTurn(); };
  return { router, guide, requests, shots, cancelled, events, noted, talked, tap, hold, say };
}

test("after a cancel the next one waits for the backend", async t => {
  const { guide, requests, cancelled, events, tap } = setup(t);
  await tap();
  const first = requests[0];
  events.captured(false, {}, ["codex"], first.run);
  guide.dismiss();
  await tap();
  assert.deepEqual(cancelled, [first.run]);
  assert.equal(requests.length, 1);
  first.resolve({ cancelled: true });
  await nextTurn();
  assert.equal(requests.length, 2);
  events.captured(false, {}, ["codex"], first.run);
  events.partial(first.run, "en", "stale", []);
  events.second(first.run, "codex", "en", "stale", true, "error");
  assert.equal(guide.state.phase, "thinking");
  assert.equal(guide.state.hint, "");
  assert.equal(guide.state.problems.codex, undefined);
  requests[1].resolve({ hint: "fresh" });
  await nextTurn();
  assert.equal(guide.state.hint, "fresh");
});

test("a cancel before dispatch sends no screenshot", async t => {
  const { guide, requests, events } = setup(t);
  const task = guide.ask();
  guide.dismiss();
  await task;
  assert.equal(requests.length, 0);
  assert.equal(guide.state.phase, "idle");
});

test("a switch during analysis drops the result before the next timer tick", async t => {
  const { router, guide, requests } = setup(t);
  const task = guide.ask();
  await nextTurn();
  router.MainRunningApp = { appid: 2, display_name: "Other" };
  requests[0].resolve({ hint: "old", marks: [{ step: 1 }] });
  await task;
  assert.equal(guide.state.phase, "idle");
  assert.equal(guide.state.lastHint, "");
  assert.equal(guide.state.marks.length, 0);
});

test("a new AppID clears hints and stops other coaches even with the same name", async t => {
  const { router, guide, requests, events, cancelled } = setup(t);
  const task = guide.ask();
  await nextTurn();
  const { run, resolve } = requests[0];
  events.captured(false, {}, ["codex"], run);
  events.second(run, "codex", "en", "still thinking", false, "");
  resolve({ hint: "old", marks: [{ step: 1 }] });
  await task;
  assert.equal(guide.state.lastHint, "old");
  router.MainRunningApp.appid = 2;
  t.mock.timers.tick(1000);
  assert.deepEqual(cancelled, [run]);
  assert.equal(guide.state.game.id, 2);
  assert.equal(guide.state.hint, "");
  assert.equal(guide.state.lastHint, "");
  assert.equal(guide.state.voices.length, 0);
  assert.equal(guide.state.marks.length, 0);
});

test("switching during an auto screenshot prevents analysis of the new game", async t => {
  const { promise, resolve } = Promise.withResolvers();
  const { router, guide, requests } = setup(t, { look: () => promise });
  guide.setWatch("shops");
  t.mock.timers.tick(3000);
  assert.equal(guide.state.looking, true);
  router.MainRunningApp = { appid: 2, display_name: "Other" };
  resolve({ changed: true, settled: true });
  await nextTurn();
  assert.equal(guide.state.watch, "");
  assert.equal(requests.length, 0);
});

test("a question delayed by the side menu cannot cross games", async t => {
  const { router, guide, requests } = setup(t);
  const task = guide.askFromMenu("secret");
  router.MainRunningApp = undefined;
  t.mock.timers.tick(700);
  await task;
  assert.equal(requests.length, 0);
});

test("a typed question survives an old hint expiring while the side menu closes", async t => {
  const { guide, requests } = setup(t);
  const first = guide.ask();
  await nextTurn();
  requests[0].resolve({ hint: "old" });
  await first;
  t.mock.timers.tick(119_700); // the hint stays for 120 s
  const typed = guide.askFromMenu("typed");
  t.mock.timers.tick(700);
  await nextTurn();
  assert.equal(requests[1]?.question, "typed");
  requests[1].resolve({ hint: "new" });
  await typed;
  assert.equal(guide.state.hint, "new");
});

test("switching off watching cancels an automatic request but leaves manual ones alone", async t => {
  const { guide, requests, cancelled, events } = setup(t);
  guide.setWatch("shops");
  t.mock.timers.tick(3000);
  await nextTurn();
  const auto = requests[0];
  assert.equal(auto.auto, true);
  events.captured(true, {}, [], auto.run);
  guide.setWatch("");
  assert.deepEqual(cancelled, [auto.run]);
  auto.resolve({ hint: "stale" });
  await nextTurn();
  assert.equal(guide.state.lastHint, "");
  guide.setWatch("shops");
  const manual = guide.ask();
  await nextTurn();
  guide.setWatch("");
  assert.deepEqual(cancelled, [auto.run]);
  requests[1].resolve({ hint: "requested" });
  await manual;
  assert.equal(guide.state.hint, "requested");
});

test("the replies of every AI go to the Steam notes, unless switched off or dismissed", async t => {
  const { guide, requests, events, noted } = setup(t, { get_settings: async () => ({ captions: true, coach: "claude", steam_notes: true }) });
  await nextTurn();
  const first = guide.ask("why?");
  await nextTurn();
  events.captured(false, {}, ["codex"], requests[0].run);
  events.second(requests[0].run, "codex", "en", "half", false, "");
  events.second(requests[0].run, "codex", "en", "half of it", true, "");
  assert.equal(noted.length, 0); // the coach has yet to name the scene
  assert.equal(requests[0].title, "Ironclad");
  requests[0].resolve({ hint: "because", title: "Silent", scene: "Shop" });
  await first;
  events.second(requests[0].run, "codex", "en", "late", true, "");
  assert.equal(JSON.stringify(noted), JSON.stringify([["Game", ["coach: because", "Codex: half of it"], "Silent", "Shop", "why?"], ["Game", ["Codex: late"], "", "", ""]]));
  const dismissed = guide.ask();
  t.mock.timers.tick(200); // our drawing leaves the screen first
  await nextTurn();
  events.captured(false, {}, ["codex"], requests[1].run);
  events.second(requests[1].run, "codex", "en", "seen", true, "");
  guide.dismiss();
  requests[1].resolve({ hint: "late" });
  await dismissed;
  guide.state.settings.steam_notes = false;
  const off = guide.ask();
  t.mock.timers.tick(200);
  await nextTurn();
  requests[2].resolve({ hint: "off" });
  await off;
  assert.deepEqual(Array.from(noted[2][1]), ["Codex: seen"]); // it was on the screen before the tap
  assert.equal(noted.length, 3);
});

/** Steam's store of notes and its page cache, as far as the plugin uses them (Steam client 1797911173). */
function steam(notes, { found = true, result = 1 } = {}) {
  const saved = [], cached = new Map();
  class Base {
    NewNote(parent, title) { return { id: "x", title, content: "", not_persisted: true, ...("appid" in parent ? parent : { shortcut_name: parent.shortcut }) }; }
    async GetGameNotesList() {
      if (!notes) throw "Error loading notes: 2";
      return notes.slice();
    }
    async SaveGameNotes(parent, list) { saved.push(list); if (result === 1) notes = list; return result; }
  }
  class Store extends Base { static Get() { return new Store(); } SyncFromServer() {} }
  const client = { setQueryData: (key, update) => cached.set(key.join("/"), update(cached.get(key.join("/")))) };
  const exports = {};
  runInNewContext(notesText, { exports, console, Date, document: { getElementById: () => ({}) }, require: () => ({
    findVar: filter => found ? [null, {}, class { static Get() {} }, Store].find(filter) : undefined,
    getReactRoot: () => ({ memoizedProps: { client } }), findInReactTree: (node, filter) => filter(node) ? node : undefined,
  }) });
  return { ...exports, notes: () => notes, saved, cached };
}

const text = content => content.replaceAll(/\d\d-\d\d \d\d:\d\d/g, "TIME").replaceAll("[/p]", "\n").replaceAll("[p]", "");

test("one note reads on within a scene and leaves the player's notes alone", async () => {
  const own = { id: "abc", appid: 7, title: "Mine", content: "[p][b]x[/b][/p]" };
  const { noteReplies, notes: read, saved, cached } = steam([own]);
  const draft = { id: "new", appid: 7, title: "Draft", content: "", not_persisted: true };
  cached.set("GameNotes/NotesByAppID/7", [own, draft]); // Steam keeps what is not saved yet only here
  const game = { id: 7, name: "Game", shortcut: false };
  await Promise.all([
    noteReplies(game, [{ hint: "play [A]\nthen \\B" }, { who: "Codex", hint: "agreed" }], "", "Elite"),
    noteReplies(game, [{ hint: "it hits hard" }], "", "Elite", "why [now]?"),
    noteReplies(game, [{ who: "Codex", hint: "late" }]),
    noteReplies(game, [{ hint: "buy it" }], "", "Shop"),
  ]);
  const notes = read();
  assert.equal(notes.length, 2);
  assert.deepEqual(notes[0], own);
  assert.equal(notes[1].title, "Skydeck");
  assert.equal(text(notes[1].content), "[b]TIME · Shop[/b]\nbuy it\n[b]TIME · Elite[/b]\nplay \\[A]\nthen \\\\B\nCodex: agreed\n[i]why \\[now]?[/i]\nit hits hard\nCodex: late\n");
  assert.ok(saved.flat().every(n => !("not_persisted" in n)));
  assert.deepEqual(Array.from(cached.get("GameNotes/NotesByAppID/7"), n => n.id.slice(0, 7)), ["abc", "new", "skydeck"]);
});

test("the Steam note keeps to its size, also of a game that is not from Steam", async () => {
  const { noteReplies, notes: read } = steam([]);
  const game = { id: 3e9, name: " My Game ", shortcut: true };
  for (let i = 0; i < 25; i++) await noteReplies(game, [{ hint: `reply ${i}.` }], "", `scene ${i}`);
  const notes = read();
  assert.equal(notes[0].shortcut_name, "My Game");
  const scenes = () => read()[0].content.split("[b]").length - 1;
  assert.equal(scenes(), 20);
  for (let i = 0; i < 100; i++) await noteReplies(game, [{ hint: "x".repeat(300) }], "", "long fight");
  assert.ok(read()[0].content.length <= 20000 && scenes() > 1);
});

test("nothing is saved when Steam's notes can't be found or read, and a refused save is reported", async () => {
  const game = { id: 1, name: "G", shortcut: false };
  for (const [notes, how, saves] of [[[], { found: false }, 0], [undefined, {}, 0], [[], { result: 2 }, 1]]) {
    const { noteReplies, saved } = steam(notes, how);
    await assert.rejects(noteReplies(game, [{ hint: "x" }]));
    assert.equal(saved.length, saves);
  }
});

test("a Steam note lasts as long as its title, and the player may rename it", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1e12 });
  const ours = { id: "skydeck", appid: 7, title: "Skydeck", content: "", time_modified: 1 };
  const { noteReplies, noteTitle, startNewNote, notes: read } = steam([{ id: "a", title: "Mine", content: "", time_modified: 9 }, ours]);
  const game = { id: 7, name: "Game", shortcut: false };
  const say = (title, hint) => { t.mock.timers.tick(1000); return noteReplies(game, [{ hint }], title); };
  const list = () => Array.from(read(), n => `${n.title}: ${(n.content.match(/\[p\]\w+/g) ?? []).map(x => x.slice(3)).join(" ")}`);
  assert.equal(await noteTitle(game), ""); // a title of the past that says nothing
  await say("Ironclad", "one");
  assert.equal(await noteTitle(game), "Ironclad");
  await say("Ironclad", "two");
  await say("", "three");
  assert.deepEqual(list(), ["Mine: ", "Ironclad: one two three"]);
  read()[1].title = "My run";
  await say("Ironclad", "four");
  assert.equal(await noteTitle(game), "My run");
  await say("Silent", "five");
  assert.deepEqual(list(), ["Mine: ", "My run: one two three four", "Silent: five"]);
  startNewNote(game);
  await say("Silent", "six");
  assert.deepEqual(list().slice(2), ["Silent: five", "Silent: six"]);
  const again = steam(read()); // after a restart
  assert.equal(await again.noteTitle(game), "Silent");
  await again.noteReplies(game, [{ hint: "seven" }], "Silent");
  assert.equal(again.notes().length, 4);
  assert.match(again.notes()[3].content, /seven.*six/);
  await again.noteReplies(game, [{ hint: "x" }], "Silent");
  again.notes().pop(); // the player deletes it
  await again.noteReplies(game, [{ hint: "eight" }], "Silent");
  assert.equal(again.notes().length, 4);
});

test("a press while watching asks unseen asks right away", async t => {
  const { guide, requests, cancelled, events, tap } = setup(t);
  guide.setWatch("shops");
  t.mock.timers.tick(3000);
  await nextTurn();
  events.captured(true, {}, [], requests[0].run);
  await tap();
  requests[0].resolve({ cancelled: true });
  await nextTurn();
  assert.deepEqual(cancelled, [requests[0].run]);
  assert.equal(requests[1].auto, false);
});

test("a game's own settings hold for that game alone", async t => {
  const stored = { coach: "claude", captions: true, marks: true, games: { Game: { coach: "codex", marks: false } } };
  const saved = [];
  const { guide, router } = setup(t, {
    get_settings: async () => stored,
    set_setting: async (...args) => { saved.push(args); return { ...stored, games: {} }; },
  });
  await nextTurn();
  assert.deepEqual([guide.state.settings.coach, guide.state.settings.marks], ["codex", false]);
  router.MainRunningApp = { appid: 2, display_name: "Other" };
  t.mock.timers.tick(1000);
  assert.deepEqual([guide.state.settings.coach, guide.state.settings.marks], ["claude", true]);
  router.MainRunningApp = { appid: 1, display_name: "Game" };
  t.mock.timers.tick(1000);
  assert.equal(guide.state.settings.coach, "codex");
  await guide.save("own", false);
  assert.deepEqual(saved, [["own", false, "Game"]]);
  assert.equal(guide.state.settings.coach, "claude");
});

/** Lets time pass in steps of a second, as the real timers would. */
const pass = async (t, seconds) => {
  for (let i = 0; i < seconds; i++) { t.mock.timers.tick(1000); await nextTurn(); }
};

test("watching looks no more often than is of use", async t => {
  let looks = 0, now = { changed: false, settled: true };
  const { guide, requests } = setup(t, { look: async () => { looks++; return now; }, get_settings: async () => ({ captions: true, watch_every: 30 }) });
  guide.setWatch("shops");
  await pass(t, 60);
  assert.ok(looks >= 10 && looks <= 16, `${looks} looks at a still picture in a minute`);
  now = { changed: true, settled: true, skip: true };
  await pass(t, 20);
  assert.equal(requests.length, 0);
  now = { changed: true, settled: true };
  await pass(t, 8);
  assert.equal(requests.length, 1);
  guide.dismiss();
  requests[0].resolve({ cancelled: true });
  await nextTurn();
  looks = 0;
  await pass(t, 12); // it may not ask again yet
  assert.equal(looks, 0);
});

test("long idle periods slow down checks, motion and manual questions restore fast checks", async t => {
  const looks = [];
  let picture = { changed: false, settled: true };
  const { guide, tap, requests } = setup(t, {
    get_settings: async () => ({ captions: true, watch_every: 10 }),
    look: async () => { looks.push(Date.now()); return picture; },
  });
  guide.setWatch("shops");
  await pass(t, 180);
  const gaps = looks.slice(1).map((at, i) => at - looks[i]);
  assert.deepEqual([...new Set(gaps)], [2000, 5000, 10000, 15000]);
  assert.equal(gaps.at(-1), 15000);
  assert.equal(requests.length, 0);
  picture = { changed: true, settled: false };
  await pass(t, 10); // 183 s, then 185 s, 187 s, 189 s
  assert.equal(looks.at(-1) - looks.at(-2), 2000);
  picture = { changed: false, settled: true };
  await pass(t, 140);
  const before = looks.length;
  await tap();
  assert.equal(requests.length, 1);
  requests[0].resolve({ hint: "ok" });
  await nextTurn();
  guide.dismiss();
  await pass(t, 4);
  assert.ok(looks.length > before);
});

test("only visible comments need fonts, once per document and subset", () => {
  const exports = {};
  const require = name => ({ default: Buffer.from(name).toString("base64") });
  runInNewContext(compile("font"), { exports, require, atob, console });
  const { neededFonts, loadHintFont } = exports;
  class FontFace {
    constructor(family, bytes) {
      this.family = family;
      assert.match(Buffer.from(bytes).toString(), /smiley-sans/);
    }
    async load() {}
  }
  const doc = { defaultView: { FontFace }, fonts: new Set() };
  const show = (...captions) => loadHintFont(doc, neededFonts(captions));
  show();
  show({ lang: "ja", text: "左" }, { lang: "zh-Hant", text: "開門" });
  assert.equal(doc.fonts.size, 0);
  show({ lang: "en", text: "Go left…" });
  assert.deepEqual([...doc.fonts].map(f => f.family), ["Skydeck Latin"]);
  show({ lang: "en", text: "Use 火球" });
  show({ lang: "zh", text: "火球" });
  assert.equal(doc.fonts.size, 5);
});

test("watching pauses at the hourly limit and when the plan runs low", async t => {
  const { guide, requests, events } = setup(t, { get_settings: async () => ({ captions: true, coach: "claude", watch_every: 10, auto_limit: 2 }) });
  const answer = async () => { requests.at(-1).resolve({ hint: "x" }); await nextTurn(); guide.dismiss(); };
  await nextTurn();
  guide.setWatch("shops");
  await pass(t, 4);
  await answer();
  await pass(t, 14);
  assert.equal(requests.length, 2);
  await answer();
  await pass(t, 60);
  assert.deepEqual([requests.length, guide.state.paused.why], [2, "limit"]);
  const manual = guide.ask(); // the player still can
  await nextTurn();
  await answer(); await manual;
  assert.equal(requests.length, 3);
  t.mock.timers.tick(3600_000);
  await pass(t, 14);
  assert.deepEqual([requests.length, guide.state.paused], [4, undefined]);
  const soon = Date.now() / 1000 + 100;
  events.left("claude", [[9, soon], [80, null]]);
  await answer();
  await pass(t, 60);
  assert.deepEqual([requests.length, guide.state.paused.why, guide.state.paused.until], [4, "plan", soon * 1000]);
  await pass(t, 50);
  assert.equal(requests.length, 5);
});

test("the microphone starts as dots, carries a pulse outwards and settles back into dots", () => {
  const wave = {};
  runInNewContext(compile("wave"), { exports: wave });
  const next = wave.microphoneWave(), dots = wave.waveHeights();
  assert.ok(dots.every(height => height === wave.DOT));
  assert.deepEqual(next(0.04), dots);
  const pulse = next(1), centre = Math.floor(dots.length / 2);
  assert.ok(pulse[centre] > 20);
  assert.equal(pulse[centre + 2], wave.DOT);
  const echo = next(0);
  assert.equal(echo[centre], wave.DOT);
  assert.ok(echo[centre - 2] > wave.DOT && echo[centre + 2] > wave.DOT);
  next(0);
  next(0);
  assert.deepEqual(next(0), dots);
  for (let i = 0; i < 30; i++) assert.ok(next(1).every(height => height >= wave.DOT && height <= 36));
});

test("a short press asks about the picture, and its recording is thrown away", async t => {
  const { guide, requests, shots, talked, events } = setup(t);
  events.button(true);
  await nextTurn();
  assert.deepEqual([shots.length, requests.length, guide.state.recording], [1, 0, false]); // the picture of that moment
  t.mock.timers.tick(200);
  events.button(false);
  await nextTurn(); await nextTurn();
  assert.deepEqual([requests[0].question, requests[0].shot, guide.state.phase], ["", 1, "thinking"]);
  t.mock.timers.tick(1000);
  assert.deepEqual([...talked, guide.state.recording], ["start", "cancel", false]);
});

test("a long press speaks; what was heard goes to the notes", async t => {
  const { guide, requests, shots, noted, talked, events, hold } = setup(t, { get_settings: async () => ({ captions: false, steam_notes: true }) });
  await nextTurn();
  await hold();
  assert.equal(guide.state.recording, true);
  t.mock.timers.tick(5000);
  events.button(false);
  await nextTurn(); await nextTurn();
  assert.deepEqual([...talked, guide.state.recording, shots.length], ["start", "stop", false, 1]);
  assert.deepEqual([requests[0].question, requests[0].shot], ["/voice", 1]);
  requests[0].resolve({ hint: "left", heard: "which way" });
  await nextTurn();
  assert.deepEqual([guide.state.hint, guide.state.words], ["left", true]); // an answer in words, also with the captions off
  assert.equal(noted[0][4], "which way");
});

test("speaking ends by itself, a press too short for words is ignored, another game gives it up", async t => {
  const { router, guide, requests, events, talked, hold } = setup(t);
  await hold();
  t.mock.timers.tick(200);
  events.button(false);
  await nextTurn(); await nextTurn();
  assert.deepEqual([...talked, requests.length, guide.state.notice, guide.state.phase], ["start", "cancel", 0, undefined, "idle"]);
  await hold();
  router.MainRunningApp = { appid: 2, display_name: "Other" };
  t.mock.timers.tick(1000);
  events.button(false);
  await nextTurn();
  assert.deepEqual([...talked.slice(2), guide.state.recording, requests.length], ["start", "cancel", false, 0]);
  await hold();
  t.mock.timers.tick(20_000);
  await nextTurn(); await nextTurn();
  events.button(false);
  await nextTurn();
  assert.deepEqual([talked.at(-1), requests.length], ["stop", 1]);
});

test("a question that could not be heard says why and keeps the others", async t => {
  let answers = [{ error: "silence" }, { question: "/voice2" }];
  const { guide, requests, tap, say } = setup(t, { stop_talk: async () => answers.shift() });
  await say();
  assert.deepEqual([guide.state.phase, guide.state.notice, requests.length], ["idle", "silence", 0]);
  t.mock.timers.tick(4000);
  assert.equal(guide.state.notice, undefined);
  await say(); await tap();
  requests[0].resolve({ error: "mumbled", unheard: true }); // found out only when it was written down
  await nextTurn(); await nextTurn();
  assert.deepEqual([guide.state.notice, requests.length, requests[1]?.question], ["mumbled", 2, ""]);
});

test("without Codex a long press says so, and a short one works", async t => {
  const { guide, requests, events, tap, hold } = setup(t, { start_talk: async () => ({ error: "needs Codex" }) });
  await tap();
  assert.deepEqual([requests.length, guide.state.notice], [1, undefined]);
  await hold();
  assert.deepEqual([guide.state.notice, guide.state.recording], ["needs Codex", false]);
  t.mock.timers.tick(1000);
  events.button(false);
  await nextTurn();
  assert.deepEqual([requests.length, guide.state.queued], [1, 0]);
});

test("marks are out of sight only while the picture is taken, and stay while the player speaks", async t => {
  const { guide, requests, shots, events, tap } = setup(t, { look: async () => ({}) });
  await tap();
  requests[0].resolve({ hint: "old", marks: [{ step: 1 }] });
  await nextTurn();
  const { run } = guide.state;
  events.button(true);
  assert.deepEqual([guide.state.snapping, shots.length], [true, 1]);
  t.mock.timers.tick(350);
  await nextTurn(); await nextTurn();
  assert.deepEqual([guide.state.snapping, shots.length, guide.state.recording], [false, 2, true]);
  assert.deepEqual([guide.state.phase, guide.state.hint, guide.state.marks.length, guide.state.run], ["showing", "old", 1, run]); // the same run: the caption slides on
  t.mock.timers.tick(3000);
  events.button(false);
  assert.deepEqual([guide.state.phase, guide.state.marks.length], ["thinking", 0]);
});

test("a missed look is retried and motion clears numbered annotations without cutting off the comment", async t => {
  let looks = 0;
  const { guide, requests, tap } = setup(t, {
    look: async () => ++looks === 1 ? { error: "temporary" } : { changed: true, settled: false },
  });
  await tap();
  requests[0].resolve({ hint: "keep reading", marks: [{ step: 1 }, {}] });
  await nextTurn();
  await pass(t, 1);
  assert.equal(guide.state.marks.length, 2);
  await pass(t, 1);
  assert.deepEqual([guide.state.marks.length, guide.state.hint, guide.state.phase], [0, "keep reading", "showing"]);
  await pass(t, 4);
  assert.equal(looks, 2);
});

test("a stationary target stays until it moves, even when the rest of the scene never changes", async t => {
  let moved = false;
  const { guide, requests, tap } = setup(t, {
    look: async () => ({ changed: false, targetChanged: moved, settled: true }),
  });
  await tap();
  requests[0].resolve({ hint: "stay", marks: [{ x1: 0.1, y1: 0.1, x2: 0.2, y2: 0.2 }] });
  await nextTurn();
  await pass(t, 3);
  assert.equal(guide.state.marks.length, 1);
  moved = true;
  await pass(t, 1);
  assert.deepEqual([guide.state.marks.length, guide.state.hint], [0, "stay"]);
});

test("an arrow goes once its map slides, and only the map is watched for that", async t => {
  const looks = [];
  const { guide, requests, tap } = setup(t, {
    look: async (covered, targets, slides) => { looks.push([targets, slides]); return { changed: false, targetChanged: looks.length > 1, settled: true }; },
  });
  await tap();
  requests[0].resolve({ hint: "further up", marks: [{ type: "up", x1: 0.9, y1: 0.4, x2: 0.96, y2: 0.5, about: [0.2, 0, 1, 1] }, { type: "cross", x1: 0.3, y1: 0.1, x2: 0.33, y2: 0.15, about: [0.1, 0.1, 0.3, 0.4] }] });
  await nextTurn();
  await pass(t, 1);
  assert.equal(JSON.stringify(looks[0]), "[[[0.1,0.1,0.3,0.4]],[[0.2,0,1,1]]]");
  assert.equal(guide.state.marks.length, 2);
  await pass(t, 1);
  assert.equal(guide.state.marks.length, 0);
});

test("local motion clears streamed steps for good while the full picture stays the same", async t => {
  const mark = { x1: 0.5, y1: 0.4, x2: 0.6, y2: 0.7, step: 1 };
  const looks = [];
  const { guide, requests, events, tap } = setup(t, {
    look: async (covered, targets) => {
      looks.push(targets);
      return { changed: false, targetChanged: true, settled: true };
    },
  });
  await tap();
  const { run, resolve } = requests[0];
  events.partial(run, "en", "first", [mark]);
  await pass(t, 2);
  assert.deepEqual([...looks[0][0]], [0.5, 0.4, 0.6, 0.7]);
  assert.equal(guide.state.marks.length, 0);
  events.partial(run, "en", "next", [mark]);
  resolve({ hint: "final", marks: [mark] });
  await nextTurn();
  assert.deepEqual([guide.state.marks.length, guide.state.hint], [0, "final"]);
});

test("local changes clear automatic annotations without asking again", async t => {
  let looks = 0;
  const { guide, requests } = setup(t, {
    look: async () => ({ changed: ++looks === 1, settled: true, targetChanged: looks > 1 }),
  });
  guide.setWatch("shops");
  await pass(t, 3);
  requests[0].resolve({ hint: "keep", marks: [{ step: 1 }] });
  await nextTurn();
  await pass(t, 2);
  assert.deepEqual([guide.state.marks.length, guide.state.hint, requests.length], [0, "keep", 1]);
});

test("annotations fade 5 seconds after the last one was added even with a slow stream and a stuck look", async t => {
  const { guide, requests, tap, events } = setup(t, {
    look: () => new Promise(() => {}),
    get_settings: async () => ({ marks: true, captions: true, pinned: true }),
  });
  await tap();
  const { run, resolve } = requests[0];
  events.partial(run, "en", "first", [{ step: 1 }]);
  await pass(t, 4);
  events.partial(run, "en", "second", [{ step: 1 }, { step: 2 }]);
  await pass(t, 4);
  events.partial(run, "en", "second and more words", [{ step: 1 }, { step: 2 }]); // no further mark
  assert.deepEqual([guide.state.marks.length, guide.state.fading], [2, false]);
  t.mock.timers.tick(700);
  assert.deepEqual([guide.state.marks.length, guide.state.fading], [2, true]);
  t.mock.timers.tick(500);
  assert.deepEqual([guide.state.marks.length, guide.state.fading], [0, false]);
  events.partial(run, "en", "more", [{}]);
  assert.equal(guide.state.marks.length, 0);
  resolve({ hint: "final", marks: [{ step: 1 }] });
  await nextTurn();
  guide.onHintRead();
  assert.deepEqual([guide.state.marks.length, guide.state.hint, guide.state.phase], [0, "final", "showing"]);
});

test("strokes keep to the pen: 4 to 8 pixels wide, 150 to 350 ms, the same each time", () => {
  const exports = {};
  runInNewContext(compile("sketch"), { exports });
  const kinds = ["circle", "box", "underline", "cross", "up", "down", "left", "right", "drag", "route"];
  const count = {};
  for (const kind of kinds) for (const mood of [undefined, "delight", "alarm", "firm"]) for (const [width, height] of [[1, 1], [40, 30], [300, 60], [1280, 800]]) {
    const points = [[0, height], [width / 2, height / 3], [width, 0]];
    const make = () => exports.sketch({ kind, width, height, seed: 7, points, mood });
    const strokes = make();
    assert.equal(JSON.stringify(strokes), JSON.stringify(make()));
    count[`${kind} ${mood}`] = strokes.length;
    for (const { shape, spine, ms } of strokes) {
      assert.doesNotMatch(shape + spine, /NaN|Infinity/);
      assert.ok(ms >= 150 && ms <= 350);
      const sides = shape.slice(1, -1).split("L").map(p => p.split(" ").map(Number)), n = spine.split("L").length;
      for (let i = 0; i < n; i++) { // left side, three points of the cap, right side backwards, the other cap
        const [a, b] = [sides[i], sides[2 * n + 2 - i]], wide = Math.hypot(a[0] - b[0], a[1] - b[1]);
        assert.ok(wide > 3.8 && wide < 8.2, `${kind} ${mood} ${width}: ${wide}`);
      }
    }
  }
  assert.deepEqual([count["circle undefined"], count["circle alarm"], count["cross firm"], count["drag undefined"]], [1, 4, 2, 3]);
});

test("a new answer gets its own annotation deadline even with comments off", async t => {
  const { guide, requests, tap } = setup(t, {
    get_settings: async () => ({ marks: true, captions: false }),
    look: async () => ({ changed: false, settled: true }),
  });
  await tap();
  requests[0].resolve({ marks: [{}] });
  await nextTurn();
  await pass(t, 3);
  await tap();
  requests[1].resolve({ marks: [{ step: 2 }] });
  await nextTurn();
  await pass(t, 4);
  assert.equal(guide.state.marks[0].step, 2);
  await pass(t, 2);
  assert.deepEqual([guide.state.marks.length, guide.state.phase], [0, "idle"]);
});

test("watching clears annotations before a moving picture settles", async t => {
  let looks = 0;
  const { guide, requests } = setup(t, { look: async () => ({ changed: true, settled: ++looks === 1 }) });
  guide.setWatch("shops");
  await pass(t, 3);
  requests[0].resolve({ hint: "text", marks: [{ step: 1 }] });
  await nextTurn();
  assert.equal(guide.state.marks.length, 1);
  await pass(t, 2);
  assert.deepEqual([guide.state.marks.length, guide.state.hint, requests.length], [0, "text", 1]);
});

test("captions slide on whatever the player does, and new ones take a free lane", async t => {
  const { guide, router, requests, events, tap } = setup(t, { look: async () => ({}) });
  const passing = () => [...guide.state.passing].map(p => [p.text, p.lane]);
  const answer = async (n, reply) => { requests[n].resolve({ marks: [], ...reply }); await nextTurn(); await nextTurn(); };
  await tap(); await answer(0, { hint: "one" });
  assert.deepEqual([guide.state.lane, ...passing()], [0]);
  await tap(); await answer(1, { hint: "two", marks: [{ step: 1 }] });
  assert.deepEqual([guide.state.lane, ...passing()], [1, ["one", 0]]);
  await tap();
  events.captured(false, {}, [], requests[2].run);
  events.partial(requests[2].run, "", "three", []);
  await answer(2, { error: "failed" });
  assert.deepEqual([guide.state.phase, guide.state.hint, ...passing()], ["error", "failed", ["one", 0], ["two", 1], ["three", 2]]);
  const [{ run, lane }] = guide.state.passing;
  guide.onPassed(run, lane);
  await tap(); await answer(3, { hint: "four" });
  assert.deepEqual([guide.state.lane, ...passing()], [0, ["two", 1], ["three", 2]]);
  router.MainRunningApp = { appid: 2, display_name: "Other" };
  t.mock.timers.tick(1000);
  assert.deepEqual(passing(), []); // not about this game
});

test("questions wait in line with their own pictures, cancel nothing, and three are the most", async t => {
  const { guide, requests, shots, cancelled, events, tap, say } = setup(t, { get_settings: async () => ({ captions: true, both: true }) }); // here every look finds another picture
  const answer = async (n, hint) => { requests[n].resolve({ hint, marks: [{}] }); await nextTurn(); await nextTurn(); };
  await tap();
  events.captured(false, {}, ["codex"], requests[0].run);
  events.partial(requests[0].run, "", "one", []);
  await say();
  assert.deepEqual([guide.state.phase, guide.state.hint, guide.state.queued], ["thinking", "one", 1]);
  await tap();
  assert.equal(guide.state.notice, undefined);
  await tap();
  assert.match(guide.state.notice, /最多同时处理 3 个/);
  await pass(t, 5); // the picture has changed since, which is no reason to give up
  assert.deepEqual([guide.state.queued, shots.length, requests.length, cancelled.length], [2, 3, 1, 0]);
  await answer(0, "one");
  assert.deepEqual([requests.length, guide.state.marks.length], [1, 0]); // the other AI is not done yet; marks would be in the wrong place
  events.second(requests[0].run, "codex", "", "also", true, "");
  await nextTurn(); await nextTurn();
  assert.deepEqual([requests[1].question, requests[1].shot, guide.state.queued], ["/voice", 2, 1]);
  assert.deepEqual([...guide.state.passing].map(p => p.text), ["one", "also"]);
  await answer(1, "two");
  assert.deepEqual([requests[2].question, requests[2].shot, guide.state.queued], ["", 3, 0]);
  await tap();
  await answer(2, "three");
  requests[3].resolve({ error: "failed" });
  await nextTurn();
  assert.deepEqual([guide.state.phase, cancelled.length], ["error", 0]);
});

test("a held question reserves the last slot while a menu question arrives", async t => {
  const { guide, requests, events, tap, hold, shots } = setup(t);
  await tap(); await tap(); await hold();
  const menu = guide.askFromMenu("extra");
  t.mock.timers.tick(700);
  await menu;
  assert.match(guide.state.notice, /最多同时处理 3 个/);
  assert.equal(shots.length, 3);
  requests[0].resolve({ hint: "first" }); // the line can advance while recording
  await nextTurn();
  events.button(false);
  await nextTurn();
  requests[1].resolve({ hint: "second" });
  await nextTurn();
  assert.deepEqual([requests[2].question, requests[2].shot, guide.state.queued], ["/voice", 3, 0]);
});

test("switching off captions still lets a second coach finish and release the queue", async t => {
  const { guide, requests, events, tap, noted } = setup(t, {
    get_settings: async () => ({ captions: true, both: true, steam_notes: true }),
    set_setting: async () => ({ captions: false, both: true, steam_notes: true }),
  });
  await tap(); await tap();
  const first = requests[0];
  events.captured(false, {}, ["codex"], first.run, "claude");
  first.resolve({ hint: "main", marks: [{ step: 1 }] });
  await nextTurn();
  await guide.save("captions", false);
  events.second(first.run, "codex", "en", "partial", false, "");
  assert.deepEqual([guide.state.voices.length, requests.length], [0, 1]);
  events.second(first.run, "codex", "en", "done", true, "");
  await nextTurn();
  assert.deepEqual([requests.length, requests[1].shot, guide.state.queued, noted.length], [2, 2, 0, 1]);
});

test("a release before the game timer ticks cannot send an old picture to the new game", async t => {
  const { router, events, talked, requests, hold } = setup(t);
  await hold();
  t.mock.timers.tick(500);
  router.MainRunningApp = { appid: 2, display_name: "Other" };
  events.button(false);
  await nextTurn();
  assert.deepEqual([talked.at(-1), requests.length], ["cancel", 0]);
});

test("the coach that received the picture keeps its sign after a settings change", async t => {
  const { guide, requests, events, tap } = setup(t, {
    get_settings: async () => ({ captions: true, both: true, coach: "claude" }),
    set_setting: async () => ({ captions: true, both: true, coach: "codex" }),
  });
  await tap(); await tap();
  const first = requests[0];
  events.captured(false, {}, ["codex"], first.run, "claude");
  await guide.save("coach", "codex");
  assert.equal(guide.state.activeCoach, "claude");
  first.resolve({ hint: "main" });
  events.second(first.run, "codex", "en", "second", true, "");
  await nextTurn();
  assert.deepEqual(Array.from(guide.state.passing, p => p.sign), ["claude", "codex"]);
});

test("an error and another game empty the line", async t => {
  const { guide, router, requests, tap } = setup(t);
  await tap(); await tap(); await tap();
  requests[0].resolve({ error: "failed" }); // the rest would most likely fail as well
  await nextTurn(); await nextTurn();
  assert.deepEqual([guide.state.queued, requests.length], [0, 1]);
  await tap(); await tap();
  router.MainRunningApp = { appid: 2, display_name: "Other" };
  t.mock.timers.tick(1000);
  requests[1].resolve({ cancelled: true });
  await nextTurn(); await nextTurn();
  assert.deepEqual([guide.state.queued, requests.length], [0, 2]);
});

test("a standing request comes from an answer, stays quiet until its moment, and ends the same way", async t => {
  const { guide, requests, noted, tap } = setup(t);
  await tap();
  requests[0].resolve({ hint: "ok, shops", watch: "shops", marks: [] });
  await nextTurn();
  assert.equal(guide.state.watch, "shops");
  assert.equal(guide.state.hint, "ok, shops");
  guide.onHintRead();
  await pass(t, 16);
  assert.deepEqual([requests.length, requests[1].auto, requests[1].watch], [2, true, "shops"]);
  requests[1].resolve({ quiet: true });
  await nextTurn();
  assert.deepEqual([guide.state.phase, guide.state.hint, guide.state.watch, guide.state.lastHint], ["idle", "", "shops", "ok, shops"]);
  assert.equal(noted.length, 1 - Number(!guide.state.settings.steam_notes)); // silence is not written down
  await pass(t, 12);
  assert.equal(requests.length, 3);
  requests[2].resolve({ hint: "keep 50", watch: "stop" }); // only the player ends it
  await nextTurn();
  assert.deepEqual([guide.state.hint, guide.state.watch], ["keep 50", "shops"]);
  await tap();
  requests[3].resolve({ hint: "done", watch: "stop" });
  await nextTurn();
  assert.equal(guide.state.watch, "");
  await pass(t, 60);
  assert.equal(requests.length, 4);
});

test("a standing request outlives two failures, not three", async t => {
  const { guide, requests } = setup(t);
  guide.setWatch("shops");
  for (const left of ["shops", "shops", ""]) {
    await pass(t, 14);
    requests.at(-1).resolve({ error: "offline" });
    await nextTurn();
    assert.equal(guide.state.watch, left);
    assert.equal(guide.state.phase, left ? "idle" : "error");
  }
  assert.equal(requests.length, 3);
});
