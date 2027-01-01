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
  const requests = [], cancelled = [], events = {}, noted = [], talked = [];
  const rpc = {
    get_settings: async () => ({ captions: true }),
    analyze: (game, question, auto, run, language, title, covered) => new Promise(resolve => requests.push({ game, question, auto, run, title, covered, resolve })),
    cancel: async run => cancelled.push(run),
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
  return { router, guide, requests, cancelled, events, noted, talked };
}

test("after a cancel the next one waits for the backend", async t => {
  const { guide, requests, cancelled, events } = setup(t);
  events.button();
  await nextTurn();
  const first = requests[0];
  events.captured(false, {}, ["codex"], first.run);
  guide.dismiss();
  t.mock.timers.tick(1000); events.button();
  await nextTurn();
  assert.deepEqual(cancelled, [first.run]);
  assert.equal(requests.length, 1);
  first.resolve({ cancelled: true });
  await nextTurn();
  assert.equal(requests.length, 2);
  events.captured(false, {}, ["codex"], first.run);
  events.partial(first.run, "en", "stale", []);
  events.second(first.run, "codex", "en", "stale", true, "error");
  assert.equal(guide.state.phase, "capturing");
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
  guide.setAuto(true);
  t.mock.timers.tick(3000);
  assert.equal(guide.state.looking, true);
  router.MainRunningApp = { appid: 2, display_name: "Other" };
  resolve({ changed: true, settled: true });
  await nextTurn();
  assert.equal(guide.state.auto, false);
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

test("switching off automatic guidance cancels an automatic request but leaves manual ones alone", async t => {
  const { guide, requests, cancelled, events } = setup(t);
  guide.setAuto(true);
  t.mock.timers.tick(3000);
  await nextTurn();
  const auto = requests[0];
  assert.equal(auto.auto, true);
  events.captured(true, {}, [], auto.run);
  guide.setAuto(false);
  assert.deepEqual(cancelled, [auto.run]);
  auto.resolve({ hint: "stale" });
  await nextTurn();
  assert.equal(guide.state.lastHint, "");
  guide.setAuto(true);
  const manual = guide.ask();
  await nextTurn();
  guide.setAuto(false);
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

test("a follow-up button sends its name and is noted in words", async t => {
  const { guide, requests, noted } = setup(t, { get_settings: async () => ({ captions: false, steam_notes: true }) });
  await nextTurn();
  const asked = guide.askFromMenu("/why");
  t.mock.timers.tick(700);
  await nextTurn();
  assert.equal(requests[0].question, "/why");
  requests[0].resolve({ hint: "since it hits hard", scene: "Elite" });
  await asked;
  assert.equal(noted[0][4], "为什么？");
  assert.equal(guide.state.words, true); // an answer in words, also with the captions off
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

test("one press asks or clears the marks, two quick ones ask why", async t => {
  const { guide, requests, cancelled, events } = setup(t);
  const press = async (...gaps) => {
    for (const gap of gaps) { t.mock.timers.tick(gap); events.button(); }
    await nextTurn();
  };
  await press(1000, 200); // nothing to ask about yet: the second belongs to the first
  assert.equal(requests.length, 1);
  assert.equal(cancelled.length, 0);
  requests[0].resolve({ hint: "defend", marks: [{}] });
  await nextTurn();
  await press(1000); // clears the marks
  assert.equal(guide.state.phase, "idle");
  await press(1000); // may still become two
  assert.equal(requests.length, 1);
  t.mock.timers.tick(400);
  await nextTurn();
  assert.deepEqual([requests.length, requests[1]?.question], [2, ""]);
  requests[1].resolve({ hint: "attack" });
  await nextTurn();
  await press(1000, 200);
  t.mock.timers.tick(1000);
  await nextTurn();
  assert.deepEqual([requests.length, requests[2]?.question], [3, "/why"]);
  requests[2].resolve({ hint: "it hits hard", marks: [{}] });
  await nextTurn();
  await press(1000);
  await press(11 * 60_000); // too long ago to ask on, so there is no need to wait
  assert.deepEqual([requests.length, requests[3].question], [4, ""]);
});

test("a press while automatic guidance asks unseen asks right away", async t => {
  const { guide, requests, cancelled, events } = setup(t);
  guide.setAuto(true);
  t.mock.timers.tick(3000);
  await nextTurn();
  events.captured(true, {}, [], requests[0].run);
  events.button();
  requests[0].resolve({ cancelled: true });
  await nextTurn();
  assert.deepEqual(cancelled, [requests[0].run]);
  assert.equal(requests[1].auto, false);
});

test("two presses give away a bit more until the answer is out, then ask why", async t => {
  const { guide, requests, events } = setup(t, { get_settings: async () => ({ captions: false, depth: "nudge" }) });
  await nextTurn();
  const ids = [];
  events.button();
  for (const depth of ["nudge", "point", "answer"]) {
    await nextTurn();
    requests.at(-1).resolve({ hint: depth, depth });
    await nextTurn();
    assert.equal(guide.state.words, true); // a nudge is words, also with the captions off
    t.mock.timers.tick(1000); events.button();
    t.mock.timers.tick(200); events.button();
    await nextTurn();
    ids.push(requests.at(-1).question);
  }
  assert.deepEqual(ids, ["/more", "/more", "/why"]);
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

test("automatic guidance looks no more often than is of use", async t => {
  let looks = 0, now = { changed: false, settled: true };
  const { guide, requests } = setup(t, { look: async () => { looks++; return now; } });
  guide.setAuto(true);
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

test("automatic guidance pauses at the hourly limit and when the plan runs low", async t => {
  const { guide, requests, events } = setup(t, { get_settings: async () => ({ captions: true, coach: "claude", interval: 10, auto_limit: 2 }) });
  const answer = async () => { requests.at(-1).resolve({ hint: "x" }); await nextTurn(); guide.dismiss(); };
  await nextTurn();
  guide.setAuto(true);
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

test("one press speaks and the next asks; what was heard goes to the notes", async t => {
  const { guide, requests, events, noted, talked } = setup(t, { get_settings: async () => ({ captions: true, steam_notes: true }) });
  await nextTurn();
  events.talk();
  await nextTurn();
  assert.equal(guide.state.voice, "recording");
  events.talk(); events.talk();
  await nextTurn();
  t.mock.timers.tick(200);
  await nextTurn();
  assert.deepEqual(talked, ["start", "stop"]);
  assert.equal(requests[0].question, "/voice");
  requests[0].resolve({ hint: "left", heard: "which way" });
  await nextTurn();
  assert.equal(guide.state.hint, "left");
  assert.equal(noted[0][4], "which way");
});

test("talking ends by itself, and the other button or another game gives it up", async t => {
  const { router, guide, requests, events, talked } = setup(t);
  events.talk();
  await nextTurn();
  events.button();
  assert.equal(guide.state.voice, undefined);
  t.mock.timers.tick(25_000);
  await nextTurn();
  assert.deepEqual(talked, ["start", "cancel"]);
  events.talk();
  await nextTurn();
  router.MainRunningApp = { appid: 2, display_name: "Other" };
  t.mock.timers.tick(1000);
  assert.deepEqual(talked, ["start", "cancel", "start", "cancel"]);
  events.talk();
  await nextTurn();
  t.mock.timers.tick(20_000);
  await nextTurn();
  t.mock.timers.tick(200);
  await nextTurn();
  assert.equal(talked.at(-1), "stop");
  assert.equal(requests.length, 1);
});

test("a question that could not be heard says why and asks nothing", async t => {
  const { guide, requests, events } = setup(t, { stop_talk: async () => ({ error: "没听清" }) });
  events.talk();
  await nextTurn();
  events.talk();
  await nextTurn();
  assert.deepEqual([guide.state.phase, guide.state.voice, guide.state.notice], ["idle", undefined, "没听清"]);
  t.mock.timers.tick(4000);
  assert.equal(guide.state.notice, undefined);
  assert.equal(requests.length, 0);
});

test("the last answer stays while the player speaks and goes when the next question is asked", async t => {
  const { guide, requests, events } = setup(t);
  events.button();
  await nextTurn();
  requests[0].resolve({ hint: "old", marks: [{ step: 1 }] });
  await nextTurn();
  const { run } = guide.state;
  events.talk();
  await nextTurn();
  t.mock.timers.tick(10_000);
  assert.deepEqual([guide.state.phase, guide.state.hint, guide.state.marks.length, guide.state.run], ["showing", "old", 1, run]); // the same run: the caption slides on
  guide.onHintRead();
  events.talk();
  await nextTurn();
  assert.deepEqual([guide.state.phase, guide.state.hint, guide.state.marks.length], ["capturing", "", 0]);
  assert.equal(guide.state.passing.length, 0); // it had been read
  t.mock.timers.tick(200);
  await nextTurn();
  assert.equal(requests.length, 2);
});

test("a caption still sliding goes on during the next question, and the new one takes a free lane", async t => {
  const { guide, requests, events } = setup(t);
  const lanes = () => [guide.state.lane, [...guide.state.passing].map(p => [p.text, p.lane])];
  const say = async (n, hint) => {
    events.talk();
    await nextTurn();
    events.talk();
    await nextTurn();
    t.mock.timers.tick(200);
    await nextTurn();
    requests[n].resolve({ hint, marks: [] });
    await nextTurn();
  };
  guide.inkAreas = () => [[0, .14, 1, .19]];
  await say(0, "one");
  assert.deepEqual(requests[0].covered, [[0, .14, 1, .19]]); // the caption may be on the screenshot
  assert.deepEqual(lanes(), [0, []]);
  await say(1, "two");
  assert.deepEqual(lanes(), [1, [["one", 0]]]);
  await say(2, "three");
  assert.deepEqual(lanes(), [2, [["one", 0], ["two", 1]]]);
  const [{ run, lane }] = guide.state.passing;
  guide.onPassed(run, lane);
  guide.onHintRead();
  assert.deepEqual([guide.state.phase, ...lanes()], ["idle", 0, [["two", 1]]]);
  await say(3, "four");
  assert.deepEqual(lanes(), [0, [["two", 1]]]);
});

test("no press takes a caption away, and with nothing but captions on the screen it asks", async t => {
  const { guide, router, requests, events } = setup(t);
  const passing = () => [...guide.state.passing].map(p => p.text);
  const press = async () => { t.mock.timers.tick(1000); events.button(); await nextTurn(); };
  await press();
  requests[0].resolve({ hint: "one", marks: [{ step: 1 }] });
  await nextTurn();
  await press(); // the marks go
  assert.deepEqual([guide.state.phase, guide.state.marks.length, ...passing()], ["idle", 0, "one"]);
  await press(); // asks, once it is clear that no second press follows
  t.mock.timers.tick(400);
  await nextTurn();
  assert.equal(requests.length, 2);
  events.captured(false, {}, [], requests[1].run);
  events.partial(requests[1].run, "", "two", []);
  guide.dismiss();
  assert.deepEqual([guide.state.phase, ...passing()], ["idle", "one", "two"]);
  requests[1].resolve({ cancelled: true });
  await nextTurn();
  await press();
  t.mock.timers.tick(400);
  await nextTurn();
  events.captured(false, {}, [], requests[2].run);
  events.partial(requests[2].run, "", "three", []);
  requests[2].resolve({ error: "failed" });
  await nextTurn();
  assert.deepEqual([guide.state.phase, guide.state.hint, ...passing()], ["error", "failed", "one", "two", "three"]);
  t.mock.timers.tick(6000);
  await press();
  t.mock.timers.tick(400);
  await nextTurn();
  requests[3].resolve({ hint: "four", marks: [] });
  await nextTurn();
  assert.equal(guide.state.phase, "showing");
  await press(); // only words: no need to close anything first
  t.mock.timers.tick(400);
  await nextTurn();
  assert.equal(requests.length, 5);
  assert.deepEqual(passing(), ["one", "two", "three", "four"]);
  router.MainRunningApp = { appid: 2, display_name: "Other" };
  t.mock.timers.tick(1000);
  assert.deepEqual(passing(), []); // not about this game
});

test("questions during an analysis wait in line and end nothing", async t => {
  const { guide, requests, cancelled, events, talked } = setup(t, { get_settings: async () => ({ captions: true, both: true }), look: async () => ({}) });
  const press = async (button = "button") => { t.mock.timers.tick(1000); events[button](); await nextTurn(); };
  const answer = async (n, hint) => { requests[n].resolve({ hint, marks: [{}] }); await nextTurn(); t.mock.timers.tick(200); await nextTurn(); };
  await press();
  events.captured(false, {}, ["codex"], requests[0].run);
  await press();
  events.partial(requests[0].run, "", "one", []);
  await press("talk");
  assert.deepEqual([guide.state.phase, guide.state.hint, guide.state.voice, guide.state.queued], ["thinking", "one", "recording", 1]);
  await press("talk");
  await press(); await press();
  assert.deepEqual([guide.state.queued, requests.length, cancelled.length], [3, 1, 0]); // and no more than that
  await answer(0, "one");
  assert.equal(requests.length, 1); // the other AI is not done yet
  events.second(requests[0].run, "codex", "", "also", true, "");
  await nextTurn(); t.mock.timers.tick(200); await nextTurn();
  assert.deepEqual([requests.length, requests[1].question, guide.state.queued], [2, "", 2]);
  assert.deepEqual([...guide.state.passing].map(p => p.text), ["one", "also"]);
  await press("talk"); // speaking holds the line up
  await answer(1, "two");
  assert.equal(requests.length, 2);
  await press(); // given up
  t.mock.timers.tick(200); await nextTurn();
  assert.deepEqual([requests.length, requests[2].question, talked.at(-1)], [3, "/voice", "cancel"]);
  requests[2].resolve({ error: "failed" });
  await nextTurn();
  assert.deepEqual([guide.state.phase, guide.state.queued], ["error", 0]); // the rest would fail as well
  t.mock.timers.tick(10_000); await nextTurn();
  assert.equal(requests.length, 3);
});

test("another game empties the line", async t => {
  const { guide, router, requests, events } = setup(t);
  events.button();
  await nextTurn();
  t.mock.timers.tick(1000); events.button();
  assert.equal(guide.state.queued, 1);
  router.MainRunningApp = { appid: 2, display_name: "Other" };
  t.mock.timers.tick(1000);
  requests[0].resolve({ cancelled: true });
  await nextTurn(); t.mock.timers.tick(200); await nextTurn();
  assert.deepEqual([guide.state.queued, requests.length], [0, 1]);
});
