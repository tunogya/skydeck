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
export interface NotedGame { id: number; name: string; shortcut: boolean }

const ID = "skydeck"; // the only note we ever touch
const TITLE = "Skydeck";
const KEEP = 30; // replies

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
  // Saving replaces every note of the game, so nothing is saved unless the list was read properly.
  const list = await notes.GetGameNotesList(parent);
  if (!Array.isArray(list)) throw new Error("Steam gave no list of notes");
  const old = list.find((n) => n.id === ID);
  const { not_persisted: _, ...note } = old ?? { ...notes.NewNote(parent, TITLE), id: ID }; // the player may rename it
  note.content = addReply(note.content, who, hint, question, at);
  note.time_modified = Math.floor(at.getTime() / 1000);
  const withNote = (all: Note[]) => all.some((n) => n.id === ID) ? all.map((n) => n.id === ID ? note : n) : [...all, note];
  const result = await notes.SaveGameNotes(parent, withNote(list));
  if (result !== 1) throw new Error(`Steam did not save the notes: ${result}`);
  try {
    const key = shortcut ? ["GameNotes", "NotesForShortcut", name.trim()] : ["GameNotes", "NotesByAppID", id];
    findCache()?.setQueryData(key, (shown) => shown && withNote(shown));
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
