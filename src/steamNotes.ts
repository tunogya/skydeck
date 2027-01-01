import * as DeckyUI from "@decky/ui";

/** As Steam keeps its notes: one list for each game, the content in Steam's BBCode. */
interface Note { id: string; title: string; content: string; appid?: number; shortcut_name?: string; not_persisted?: boolean }
type Parent = { appid: number } | { shortcut: string };
/** Steam's own keeper of game notes. It has a copy of them in memory, so writing past it (SteamClient.GameNotes)
 * would stay invisible, and Steam would overwrite it with that copy at the next edit. */
interface Store {
  NewNote(parent: Parent, title: string): Note;
  GetGameNotesList(parent: Parent): Promise<Note[]>;
  SaveGameNote(note: Note, title: string, content: string): Promise<string>;
}
/** Steam's cache of what its pages show (TanStack Query); they would otherwise keep an old list for half an hour. */
interface Cache { setQueryData(key: unknown[], update: (notes?: Note[]) => Note[] | undefined): void }
export interface NotedGame { id: number; name: string; shortcut: boolean }

const ID = "skydeck"; // the only note we ever touch
const TITLE = "Skydeck";
const KEEP = 30; // replies

const isStore = (v: any) => typeof v === "function" && typeof v.Get === "function"
  && typeof v.prototype?.SaveGameNote === "function" && typeof v.prototype.SyncFromServer === "function";
let store: Store | undefined;
const findStore = (): Store | undefined => store ??= DeckyUI.findModuleExport(isStore)?.Get();

let cache: Cache | undefined;
const findCache = (): Cache | undefined => cache ??= DeckyUI.findInReactTree(DeckyUI.getReactRoot(document.getElementById("root")!),
  (node) => typeof node?.memoizedProps?.client?.setQueryData === "function")?.memoizedProps.client;

const escape = (text: string) => text.replace(/[\\[\]]/g, "\\$&");
const paragraphs = (text: string) => text.split(/\s*\n\s*/).filter(Boolean).map((line) => `[p]${line}[/p]`).join("");
const two = (n: number) => String(n).padStart(2, "0");

/** The newest reply first. Each begins with a bold line, which is also how older ones are told apart. */
export const addReply = (content: string, who: string, hint: string, question = "", at = new Date()) => {
  const when = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`;
  const reply = `[p][b]${when} · ${who}[/b][/p]`
    + (question.trim() ? `[p][i]${escape(question.trim().replace(/\s+/g, " "))}[/i][/p]` : "") + paragraphs(escape(hint));
  return [reply, ...content.split(/(?=\[p\]\[b\])/).filter(Boolean)].slice(0, KEEP).join("");
};

const write = async ({ id, name, shortcut }: NotedGame, who: string, hint: string, question: string, at: Date) => {
  const notes = findStore();
  if (!notes) throw new Error("Steam's store of game notes was not found");
  const parent: Parent = shortcut ? { shortcut: name.trim() } : { appid: id };
  const old = (await notes.GetGameNotesList(parent)).find((n) => n.id === ID);
  const { not_persisted: _, ...note } = old ?? { ...notes.NewNote(parent, TITLE), id: ID };
  const content = addReply(old?.content ?? "", who, hint, question, at);
  const title = old?.title || TITLE; // the player may rename it
  await notes.SaveGameNote(note, title, content);
  try {
    const key = shortcut ? ["GameNotes", "NotesForShortcut", name.trim()] : ["GameNotes", "NotesByAppID", id];
    findCache()?.setQueryData(key, (list) => list && [...list.filter((n) => n.id !== ID), { ...note, title, content }]);
  } catch (e) {
    console.error("[Skydeck] the notes page may show an old list", e);
  }
};

let last: Promise<unknown> = Promise.resolve();
/** Write a reply down in the game's Steam notes, one after the other. */
export const noteReply = (game: NotedGame, who: string, hint: string, question = ""): Promise<void> => {
  const at = new Date();
  const mine = last.then(() => write(game, who, hint, question, at));
  last = mine.catch(() => {});
  return mine;
};
