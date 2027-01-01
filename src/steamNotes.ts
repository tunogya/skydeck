import * as DeckyUI from "@decky/ui";

/** As Steam keeps its notes: one list for each game, the content in Steam's BBCode. */
interface Note { id: string; title: string; content: string; time_modified?: number; appid?: number; shortcut_name?: string; not_persisted?: boolean }
type Parent = { appid: number } | { shortcut: string };
/** Steam's own keeper of game notes. It also queues the sync to the Steam Cloud. */
interface Store {
  NewNote(parent: Parent, title: string): Note;
  GetGameNotesList(parent: Parent): Promise<Note[]>;
  SaveGameNotes(parent: Parent, notes: Note[]): Promise<number>; // replaces the whole list; 1 is success
}
/** Steam's cache of what its pages show (TanStack Query). Steam saves from it, so a reply that is missing there would
 * stay invisible and be overwritten at the player's next edit. */
interface Cache { setQueryData(key: unknown[], update: (notes?: Note[]) => Note[] | undefined): void }
/** `who` only for an AI that is not the main coach. */
export interface Reply { who?: string; hint: string }
export interface NotedGame { id: number; name: string; shortcut: boolean }

const ID = "skydeck"; // what the ids of our notes begin with; we never touch any other
const TITLE = "Skydeck"; // until the coach has found a better one
const KEEP = 20; // scenes
const SCENE_ROOM = 4000, ROOM = 20000; // characters, so that the note stays quick to open and to sync
const SCENE_MS = 30 * 60_000; // after such a pause a new scene begins in any case

const isStore = (v: any) => typeof v === "function" && typeof v.Get === "function"
  && typeof v.prototype?.SaveGameNotes === "function" && typeof v.prototype.SyncFromServer === "function";
let store: Store | undefined;
/** The class is not exported, only a variable inside its module. */
const findStore = (): Store | undefined => store ??= DeckyUI.findVar?.(isStore)?.Get();

let cache: Cache | undefined;
const findCache = (): Cache | undefined => cache ??= DeckyUI.findInReactTree(DeckyUI.getReactRoot(document.getElementById("root")!),
  (node) => typeof node?.memoizedProps?.client?.setQueryData === "function")?.memoizedProps.client;

const escape = (text: string) => text.replace(/[\\[]/g, "\\$&");
const paragraphs = (text: string) => text.split(/\s*\n\s*/).filter(Boolean).map((line) => `[p]${line}[/p]`).join("");
const two = (n: number) => String(n).padStart(2, "0");

/** Each scene begins with a bold line, which is also how scenes are told apart. The newest is on top, and what is
 * said in it reads on downwards. */
export const addReplies = (content: string, replies: Reply[], question: string, scene: string, goesOn: boolean, at: Date) => {
  const said = (question.trim() ? `[p][i]${escape(question.trim().replace(/\s+/g, " "))}[/i][/p]` : "")
    + replies.map(({ who, hint }) => paragraphs(escape(who ? `${who}: ${hint}` : hint))).join("");
  let scenes = content.split(/(?=\[p\]\[b\])/).filter(Boolean);
  if (goesOn && scenes.length && scenes[0].length + said.length < SCENE_ROOM) scenes[0] += said;
  else {
    const when = `${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`;
    scenes = [`[p][b]${when}${scene && ` · ${escape(scene)}`}[/b][/p]${said}`, ...scenes].slice(0, KEEP);
  }
  while (scenes.length > 1 && scenes.join("").length > ROOM) scenes.pop();
  return scenes.join("");
};

let now: { note: string; scene: string; at: number } | undefined; // the scene on top of the note
const open = new Map<string, { id: string; title: string } | undefined>(); // by game: our note that is being added to

const parentOf = ({ id, name, shortcut }: NotedGame): Parent => shortcut ? { shortcut: name.trim() } : { appid: id };
/** Our latest note of the game. */
const remember = (game: string, list: Note[]) => {
  if (open.has(game)) return;
  const [latest] = list.filter((n) => n.id.startsWith(ID)).sort((a, b) => (b.time_modified ?? 0) - (a.time_modified ?? 0));
  open.set(game, latest && { id: latest.id, title: latest.title });
};

/** What the note is called that the next reply would go to, for the coach to say whether it still fits; "" if it has no
 * real title yet. Read from Steam once for each game. */
export const noteTitle = async (noted: NotedGame): Promise<string> => {
  const parent = parentOf(noted), game = JSON.stringify(parent);
  if (!open.has(game)) {
    const list = await findStore()?.GetGameNotesList(parent);
    if (Array.isArray(list)) remember(game, list);
  }
  const title = open.get(game)?.title ?? "";
  return title === TITLE ? "" : title;
};
/** The next reply starts a note of its own. */
export const startNewNote = (noted: NotedGame) => { open.set(JSON.stringify(parentOf(noted)), undefined); };

const write = async (noted: NotedGame, replies: Reply[], title: string, scene: string, question: string, at: Date) => {
  const notes = findStore();
  if (!notes) throw new Error("Steam's store of game notes was not found");
  const parent = parentOf(noted), game = JSON.stringify(parent);
  // Saving replaces every note of the game, so nothing is saved unless the list was read properly.
  const list = await notes.GetGameNotesList(parent);
  if (!Array.isArray(list)) throw new Error("Steam gave no list of notes");
  remember(game, list);
  const before = open.get(game);
  // The same title, or none: read on. A note without a real title gets it now.
  const old = before && (!title || title === before.title || before.title === TITLE) ? list.find((n) => n.id === before.id) : undefined;
  const { not_persisted: _, ...note } = old ?? { ...notes.NewNote(parent, title || TITLE), id: ID + at.getTime().toString(36) };
  if (title && note.title === TITLE) note.title = title; // but one that the player gave it stays
  const goesOn = now?.note === note.id && at.getTime() - now.at < SCENE_MS && (!scene || scene === now.scene);
  note.content = addReplies(note.content, replies, question, scene, goesOn, at);
  note.time_modified = Math.floor(at.getTime() / 1000);
  const withNote = (all: Note[]) => all.some((n) => n.id === note.id) ? all.map((n) => n.id === note.id ? note : n) : [...all, note];
  const result = await notes.SaveGameNotes(parent, withNote(list));
  if (result !== 1) throw new Error(`Steam did not save the notes: ${result}`);
  open.set(game, { id: note.id, title: note.title });
  now = { note: note.id, scene: goesOn ? now!.scene : scene, at: at.getTime() };
  try {
    const key = "shortcut" in parent ? ["GameNotes", "NotesForShortcut", parent.shortcut] : ["GameNotes", "NotesByAppID", parent.appid];
    findCache()?.setQueryData(key, (shown) => shown && withNote(shown));
  } catch (e) {
    console.error("[Skydeck] the notes page may show an old list", e);
  }
};

let last: Promise<unknown> = Promise.resolve();
/** Write down in the game's Steam notes what was asked and said, one call after the other. Without a title or a scene
 * it goes to the note and the scene that are open. */
export const noteReplies = (game: NotedGame, replies: Reply[], title = "", scene = "", question = ""): Promise<void> => {
  const at = new Date();
  const mine = last.then(() => write(game, replies, title, scene, question, at));
  last = mine.catch(() => {});
  return mine;
};
