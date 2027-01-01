import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Run the real Guide with Steam, React and Decky's RPC bridge replaced at the module boundary.
const source = readFileSync(new URL("../src/guide.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function setup(t, overrides = {}) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const router = { MainRunningApp: { appid: 1, display_name: "Game" } };
  const requests = [], cancelled = [], events = {};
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
  };
  const exports = {};
  runInNewContext(outputText, {
    exports, require: name => modules[name], console, setTimeout, clearTimeout, setInterval, clearInterval,
    SteamClient: { Settings: { GetCurrentLanguage: async () => "english" } },
  });
  const guide = exports.guide;
  guide.start();
  t.after(() => guide.stop());
  return { router, guide, requests, cancelled, events };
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
