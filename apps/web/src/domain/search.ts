// What a search finds (docs/design.md#搜索). A twin of crates/core/src/search.rs, but for the pinyin, which only the
// web app has; both are checked against `fixtures/search.json`.

import type { Attachment } from "../api/types/Attachment";
import type { Folder } from "../api/types/Folder";
import type { Tag } from "../api/types/Tag";
import type { Task } from "../api/types/Task";
import type { Board } from "./board";
import { readsAs } from "./pinyin";
import { takeTags } from "./tags";

/** What a search looks for: tasks with each of the tags written in it as `#早上`, and each of its words in the
 * title, the description or the name of an attachment; and folders with each word in the name or the description. One
 * that is a task's `number`, `#42` or `@alice#42`, finds that task too, before the others. */
export interface Query {
  tags: Tag[];
  words: string[];
  number?: string;
}

export function searching(query: string): Query {
  const [text, tags] = takeTags(query);
  const [, user = "", n] = /^(?:@([^#]+))?#?\s*(\d+)$/.exec(query.trim()) ?? [];
  return { tags, words: text.toLowerCase().split(/\s+/).filter(Boolean), ...(n && { number: `${user && `@${user.trim().toLowerCase()}`}#${Number(n)}` }) };
}

/** Whether the task labelled `label`, `#42` or `@alice#42`, has the number looked for: 0 for the very one, 1 for another's
 * by that number, whose it is not having been said. */
export function numbers({ number }: Query, label: string): 0 | 1 | null {
  if (number === undefined) return null;
  if (label.toLowerCase() === number) return 0;
  return number.startsWith("#") && label.endsWith(number) ? 1 : null;
}

const written = (name: string, typed: string) => name.toLowerCase().includes(typed.toLowerCase());

/** Whether `name` has `typed` in it, any case, or some of it is read so: a name among others found as it is typed. */
export const holds = (name: string, typed: string) => written(name, typed) || readsAs(name.toLowerCase(), typed.toLowerCase());

/** Whether attachment `a`'s name has one of the words looked for. */
export const names = (q: Query, a: Attachment) => q.words.some((w) => holds(a.name, w));

/** The tasks of `tasks` that `q` finds, in the board's order: the one by its number, done or not, then the open ones,
 * then the finished ones, and of each those with every word as it is written before those with some only read so. */
export function find(board: Board, q: Query, tasks: Task[]): Task[] {
  const by = (as: typeof holds) => (t: Task) =>
    q.tags.every((g) => t.tags?.includes(g)) &&
    q.words.every((w) => as(t.title, w) || written(t.description, w) || board.attachments(t.id).some((a) => as(a.name, w)));
  const exact = new Set(tasks.filter(by(written)));
  const numbered = (t: Task) => (q.number === undefined ? null : numbers(q, board.label(t)));
  // Those in archived folders after the rest, open or ended.
  const rank = (t: Task) => numbered(t) ?? 2 + (t.done_at === null ? 0 : 4) + (board.archived(t.folder_id) ? 2 : 0) + (exact.has(t) ? 0 : 1);
  return board.sort(tasks.filter((t) => numbered(t) !== null || exact.has(t) || by(holds)(t))).sort((a, b) => rank(a) - rank(b));
}

/** Those of `folders` that `q` finds, by the name alone first, as it is written, then only read so. Folders have no
 * tags. */
export function findFolders(q: Query, folders: Folder[]): Folder[] {
  if (q.tags.length) return [];
  const ways: ((f: Folder, w: string) => boolean)[] = [(f, w) => written(f.name, w), (f, w) => holds(f.name, w), (f, w) => holds(f.name, w) || written(f.description, w)];
  const found = ways.map((way) => folders.filter((f) => q.words.every((w) => way(f, w))));
  return [...new Set(found.flat())];
}
