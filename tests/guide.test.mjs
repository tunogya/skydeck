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
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const router = { MainRunningApp: { appid: 1, display_name: "Game" } };
  const requests = [], cancelled = [], events = {}, noted = [];
  const rpc = {
    get_settings: async () => ({ captions: true }),
    analyze: (game, question, auto, run) => new Promise(resolve => requests.push({ game, question, auto, run, resolve })),
    cancel: async run => cancelled.push(run),
    warm_up: async () => {},
    stop_worker: async () => {},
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
    "./steamNotes": { noteReplies: async (game, replies, scene, question) => { noted.push([game.name, replies.map(r => `${r.who ?? "coach"}: ${r.hint}`), scene, question]); } },
  };
  const exports = {};
  runInNewContext(outputText, {
    exports, require: name => modules[name], console, setTimeout, clearTimeout, setInterval, clearInterval,
    SteamClient: { Settings: { GetCurrentLanguage: async () => "english" } },
  });
  const guide = exports.guide;
  guide.start();
  t.after(() => guide.stop());
  return { router, guide, requests, cancelled, events, noted };
}

test("tap cancels and a new hold waits for the backend without losing the request", async t => {
  const { guide, requests, cancelled, events } = setup(t);
  events.button("hold");
  await nextTurn();
  const first = requests[0];
  events.captured(false, {}, ["codex"], first.run);
  events.button("tap");
  events.button("hold");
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

test("tap before dispatch sends no screenshot", async t => {
  const { guide, requests, events } = setup(t);
  const task = guide.ask();
  events.button("tap");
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
  requests[0].resolve({ hint: "because", scene: "Shop" });
  await first;
  events.second(requests[0].run, "antigravity", "en", "late", true, "");
  assert.equal(JSON.stringify(noted), JSON.stringify([["Game", ["coach: because", "Codex: half of it"], "Shop", "why?"], ["Game", ["Antigravity: late"], "", ""]]));
  const dismissed = guide.ask();
  t.mock.timers.tick(200); // our drawing leaves the screen first
  await nextTurn();
  events.captured(false, {}, ["codex"], requests[1].run);
  events.second(requests[1].run, "codex", "en", "seen", true, "");
  events.button("tap");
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
  runInNewContext(notesText, { exports, console, document: { getElementById: () => ({}) }, require: () => ({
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
    noteReplies(game, [{ hint: "play [A]\nthen \\B" }, { who: "Codex", hint: "agreed" }], "Elite"),
    noteReplies(game, [{ hint: "it hits hard" }], "Elite", "why [now]?"),
    noteReplies(game, [{ who: "Antigravity", hint: "late" }]),
    noteReplies(game, [{ hint: "buy it" }], "Shop"),
  ]);
  const notes = read();
  assert.equal(notes.length, 2);
  assert.deepEqual(notes[0], own);
  assert.equal(notes[1].title, "Skydeck");
  assert.equal(text(notes[1].content), "[b]TIME · Shop[/b]\nbuy it\n[b]TIME · Elite[/b]\nplay \\[A]\nthen \\\\B\nCodex: agreed\n[i]why \\[now]?[/i]\nit hits hard\nAntigravity: late\n");
  assert.ok(saved.flat().every(n => !("not_persisted" in n)));
  assert.deepEqual(Array.from(cached.get("GameNotes/NotesByAppID/7"), n => n.id), ["abc", "new", "skydeck"]);
});

test("the Steam note keeps to its size, also of a game that is not from Steam", async () => {
  const { noteReplies, notes: read } = steam([]);
  const game = { id: 3e9, name: " My Game ", shortcut: true };
  for (let i = 0; i < 25; i++) await noteReplies(game, [{ hint: `reply ${i}.` }], `scene ${i}`);
  const notes = read();
  assert.equal(notes[0].shortcut_name, "My Game");
  const scenes = () => read()[0].content.split("[b]").length - 1;
  assert.equal(scenes(), 20);
  for (let i = 0; i < 100; i++) await noteReplies(game, [{ hint: "x".repeat(300) }], "long fight");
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
  assert.equal(noted[0][3], "为什么？");
  assert.equal(guide.state.words, true); // an answer in words, also with the captions off
});
