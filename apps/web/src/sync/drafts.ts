// What was typed into the quick add bar and not added yet, for each user, so that it outlasts
// leaving the page and closing the app; with the files pasted or dropped there, whose bytes are kept
// in IndexedDB (`files.ts`). One draft whichever page the bar is on, at the place `DRAFT`, and one for each of a computer's
// desktop widgets, in sight beside the main window, at a place of its own (views/add-draft.ts). In localStorage, to be there as the box appears; deleted with the user's
// other data on the device (persist.ts).
//
// A change turned down for a file (docs/web.md#附件) is noted here by its id before it leaves the
// outbox: the outbox drops it on opening should it still be there, and the tab that uploads takes it
// out of the other tabs too, after which the id goes. An AI job's text and files come back here with
// it, in the same write.

import type { MutationId } from "../api/types/MutationId";
import type { Due } from "../api/types/Due";
import type { FilterPageId } from "../api/types/FilterPageId";
import type { FolderId } from "../api/types/FolderId";
import type { Op } from "../api/types/Op";
import type { TaskId } from "../api/types/TaskId";
import { forgetOthers } from "../kept";

const PREFIX = "drafts:";

/** The place of the main window's draft, the computer's panel's and the phones' quick add card's with it. */
export const DRAFT = "next";

/** Tells this page's add boxes that a draft changed, whoever changed it: a file goes on being saved as the box it was put in is left for
 * another page's. Other tabs hear of it from `storage` events. */
const changes = new EventTarget();

/** Calls `f` when the user's drafts change, here or in another tab. */
export function onDrafts(f: () => void): () => void {
  const other = (e: StorageEvent) => e.key?.startsWith(PREFIX) && f();
  changes.addEventListener("change", f);
  addEventListener("storage", other);
  return () => {
    changes.removeEventListener("change", f);
    removeEventListener("storage", other);
  };
}

/** A file waiting in an add box to go with what is added there. */
export interface Staged {
  id: string;
  name: string;
  type: string;
  size: number;
  /** Why it could not go, after the server turned it down. */
  error?: string;
}

type Create = Extract<Op, { op: "task.create" }>;

/** What is set in an add box for the task to add, besides its title (docs/ui.md#其他): as it is added
 * with; the tasks to come `before` it, of which those `made` there are added with it; the times written
 * in the text to be `plain` words; the `lines` it was pasted as, each to be offered as a task; whether 明天 written there after midnight is `today` (docs/design/dates.md#写在标题里的时间);
 * and the folder picked to go `into`, the root `null`, `on` the page picked there (`pageOf`). */
export type Setting = Partial<Pick<Create, "due_after" | "start" | "start_time" | "start_reminders" | "remind_at" | "starred" | "tags" | "description" | "assignees">> & {
  /** None, `null`, once cleared in the dialog of dates, or set to come after the prerequisites
   * (`due_after`). */
  due?: Due | null;
  before?: TaskId[];
  made?: { id: TaskId; title: string; folder: FolderId | null }[];
  plain?: string[];
  lines?: string[];
  today?: boolean;
  into?: { folder: FolderId | null; on: string };
};

interface Drafts {
  text: Record<string, string>;
  files: Record<string, Staged[]>;
  set: Record<string, Setting>;
  /** Changes turned down for a file, until they are out of the outbox and the other tabs. */
  withdrawn: MutationId[];
}

/** The user's drafts as they are kept, for `draftIn`: the same until one changes (`onDrafts`). */
export const draftsOf = (userId: string) => localStorage.getItem(PREFIX + userId);

function parse(kept: string | null): Drafts {
  const raw = JSON.parse(kept ?? "{}");
  // Before files, the drafts were just the text by place; before settings, without them.
  return gathered("text" in raw ? { set: {}, ...raw } : { text: raw, files: {}, set: {}, withdrawn: [] });
}

const read = (userId: string) => parse(draftsOf(userId));

/** The one at `place` among `kept`. */
export function draftIn(kept: string | null, place: string): { text: string; files: Staged[]; set: Setting } {
  const d = parse(kept);
  return { text: d.text[place] ?? "", files: d.files[place] ?? [], set: d.set[place] ?? {} };
}

/** `d` with the drafts of each page, as versions before 1.11 kept them, put together in the one: a line of each, and all else that was written for
 * them, their files, descriptions and the tasks to come before; what is set is the first's that has it. It goes to the first's folder, or the one
 * picked for it, kept bare then. */
function gathered(d: Drafts): Drafts {
  const own = (p: string) => p === DRAFT || p.startsWith("widget-");
  const places = [DRAFT, ...new Set([d.text, d.files, d.set].flatMap(Object.keys).filter((p) => !own(p)))];
  if (places.length === 1) return d;
  const first = places.find((p) => d.text[p] || d.files[p] || d.set[p])!;
  const { into } = d.set[first] ?? {};
  const sets = places.flatMap((p) => d.set[p] ?? []);
  // Each line of what was pasted there, or the line it was.
  const lines = sets.some((s) => s.lines) ? places.flatMap((p) => d.set[p]?.lines ?? d.text[p]?.split("\n") ?? []) : [];
  const all = <K extends "before" | "made" | "tags" | "plain">(key: K) => [...new Set(sets.flatMap((s): unknown[] => s[key] ?? []))] as NonNullable<Setting[K]>;
  const set: Setting = {
    ...Object.assign({}, ...[...sets].reverse()),
    description: sets.flatMap((s) => s.description || []).join("\n\n"),
    ...{ before: all("before"), made: all("made"), tags: all("tags"), plain: all("plain"), lines },
  };
  const picked = into as FolderId | null | undefined | Setting["into"];
  const folder = first === "root" ? null : first;
  const goes = own(first) || first === "calendar" || first.startsWith("filter:") ? into : { folder: picked === undefined ? folder : (picked as FolderId | null), on: first };
  const text = places.flatMap((p) => d.text[p] || []).join("\n");
  const files = places.flatMap((p) => d.files[p] ?? []);
  const others = <T>(by: Record<string, T>) => Object.fromEntries(Object.entries(by).filter(([p]) => p !== DRAFT && own(p)));
  return {
    ...d,
    text: { ...others(d.text), ...(text && { [DRAFT]: text }) },
    files: { ...others(d.files), ...(files.length && { [DRAFT]: files }) },
    set: { ...others(d.set), [DRAFT]: bare({ ...set, into: goes }) },
  };
}

/** `s` without what is unset or empty in it. */
const bare = (s: Setting): Setting => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length) && v !== ""));

function write(userId: string, d: Drafts) {
  const empty = !Object.keys(d.text).length && !Object.keys(d.files).length && !Object.keys(d.set).length && !d.withdrawn.length;
  if (empty) localStorage.removeItem(PREFIX + userId);
  else localStorage.setItem(PREFIX + userId, JSON.stringify(d));
  changes.dispatchEvent(new Event("change"));
}

/** The page a quick add bar is on, for the folder picked there to be known by (`Setting.into`): the calendar, whichever day; a folder's; one
 * `of` a filter; or what is next. */
export const pageOf = (folder?: FolderId | null, on?: string, of?: FilterPageId) =>
  on !== undefined ? "calendar" : of ? `filter:${of}` : folder === undefined ? "next" : (folder ?? "root");

export const draft = (userId: string, place: string) => read(userId).text[place] ?? "";

/** Puts `text` after the draft, to go into `folder` if given: a plugin's `nt.ui.quickAdd`. */
export function addToDraft(userId: string, text: string, folder?: FolderId | null) {
  keepDraft(userId, DRAFT, [draft(userId, DRAFT), text].filter(Boolean).join(" "));
  if (folder !== undefined) keepSetting(userId, DRAFT, { ...setting(userId, DRAFT), into: { folder, on: pageOf(folder) } });
}

export function keepDraft(userId: string, place: string, text: string) {
  const d = read(userId);
  if (text) d.text[place] = text;
  else delete d.text[place];
  write(userId, d);
}

export const stagedFiles = (userId: string, place: string): Staged[] => read(userId).files[place] ?? [];

export function keepStaged(userId: string, place: string, files: Staged[]) {
  const d = read(userId);
  if (files.length) d.files[place] = files;
  else delete d.files[place];
  write(userId, d);
}

export const setting = (userId: string, place: string): Setting => read(userId).set[place] ?? {};

/** Keeps `s` without what is unset or empty in it. */
export function keepSetting(userId: string, place: string, s: Setting) {
  const d = read(userId);
  const kept = bare(s);
  if (Object.keys(kept).length) d.set[place] = kept;
  else delete d.set[place];
  write(userId, d);
}

/** The files staged anywhere: their bytes stay on the device. */
export const allStaged = (userId: string): Staged[] => Object.values(read(userId).files).flat();

/** Notes change `id` as withdrawn, turned down for a file; an AI job's text and files go `back` to the
 * draft, after what is there, in the same write, for its folder unless another is picked. */
export function withdraw(userId: string, id: MutationId, back?: { folder: FolderId | null; text: string; files: Staged[] }) {
  const d = read(userId);
  if (d.withdrawn.includes(id)) return;
  if (back) {
    const { folder, text, files } = back;
    d.text[DRAFT] = d.text[DRAFT] ? `${d.text[DRAFT]}\n${text}` : text;
    d.files[DRAFT] = [...(d.files[DRAFT] ?? []), ...files];
    d.set[DRAFT] = { into: { folder, on: pageOf(folder) }, ...d.set[DRAFT] };
  }
  d.withdrawn.push(id);
  write(userId, d);
}

export const withdrawn = (userId: string): MutationId[] => read(userId).withdrawn;

/** Those changes are out of the outbox now. */
export function withdrawnGone(userId: string, ids: MutationId[]) {
  if (!ids.length) return;
  const d = read(userId);
  d.withdrawn = d.withdrawn.filter((id) => !ids.includes(id));
  write(userId, d);
}

export const forgetDrafts = (userId: string) => localStorage.removeItem(PREFIX + userId);

/** Deletes the drafts of everyone but `users`. */
export const forgetOtherDrafts = (users: string[]) => forgetOthers(PREFIX, users);
