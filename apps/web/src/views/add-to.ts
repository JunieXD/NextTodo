// Where the quick add bars that have a folder to pick put a task (docs/ui.md#其他): the folder last
// picked, kept on this device for each user, apart for “接下来”, for the calendar, for each page of a filter and, of
// those in it, for each folder's own; or, fixed in the settings, going with the account (`prefs.ts`), that one, which
// picking another overrides until the next add; a folder's page then adds to that folder.

import { useSyncExternalStore } from "react";
import type { FilterPageId } from "../api/types/FilterPageId";
import type { FolderId } from "../api/types/FolderId";
import type { Board } from "../domain/board";
import { inCard } from "../api/http";
import { type FilterPage, type NextFilter, type PagedFilter, narrowsFolders } from "../next-filter";
import { keep, keysFrom, onKept } from "../kept";
import { prefsOf } from "../prefs";

/** The page a bar is on, or what filter's. */
export type AddsOn = FilterPage | PagedFilter;

const own = (user: string, page: FilterPageId | FolderId | "root" | "") => `nexttodo.addTo:${user}:${page}`;

const picked = (page: AddsOn, user: string) => (typeof page === "string" ? `${page === "next" ? "nexttodo.addTo" : "nexttodo.calendarAddTo"}:${user}` : own(user, page.page));

const parse = (saved: string | null): FolderId | null | undefined => (saved === null ? undefined : JSON.parse(saved));

/** The folder fixed in the settings, still there or not; undefined when the bars go on from the one
 * last picked. */
export function fixedAddTo(board: Board): FolderId | null | undefined {
  const to = prefsOf(board).add_to;
  return to ? to.folder : undefined;
}

/** The folder picked on `page`, or else the one fixed, if it is still there, in the folder tree, and the user can add
 * to it; else `listed`, one the page's filter picks, for a new task to show there. On a filter's own page that goes
 * before the one fixed: a task added there is for that page. Undefined for the bar's own default. */
export function useAddTo(board: Board, page: AddsOn, listed?: FolderId | null): FolderId | null | undefined {
  const last = parse(useSyncExternalStore(onKept, () => localStorage.getItem(picked(page, board.me))));
  const fixed = fixedAddTo(board);
  return [last, ...(typeof page === "string" ? [fixed, listed] : [listed, fixed])].find((f) => f !== undefined && board.inTree(f) && board.editable(f));
}

export const pickAddTo = (user: string, page: AddsOn, f: FolderId | null) => keep(picked(page, user), JSON.stringify(f));

/** The folder in `folder` last picked on its page, which may be gone since or moved out of it; none while one is fixed. */
function useAddIn(board: Board, folder: FolderId | null | undefined): FolderId | null | undefined {
  const last = parse(useSyncExternalStore(onKept, () => (folder === undefined ? null : localStorage.getItem(own(board.me, folder ?? "root")))));
  return fixedAddTo(board) === undefined ? last : undefined;
}

/** Keeps `f`, in `folder`, as picked on its page; `folder` itself, what a bar there starts from, as none. */
const pickAddIn = (user: string, folder: FolderId | null, f: FolderId | null) => keep(own(user, folder ?? "root"), f === folder ? null : JSON.stringify(f));

/** As a folder is fixed: the bars go on from it, not from the ones last picked. */
export function unpickAddTo(user: string) {
  for (const key of [picked("next", user), picked("calendar", user), ...keysFrom(own(user, ""))]) keep(key, null);
}

/** After a bar on `page` has added to `used`: a folder picked over the fixed one was for that once. Not
 * one another window has picked since. */
export function addedTo(board: Board, page: AddsOn, used: FolderId | null) {
  if (fixedAddTo(board) !== undefined && localStorage.getItem(picked(page, board.me)) === JSON.stringify(used)) keep(picked(page, board.me), null);
}

/** The folder the bar on `page`, or on the page of `folder`, adds to, and picking another (docs/ui.md#其他). Until one is
 * picked or fixed, the first folder the page's `filter` lists, so that a new task shows there; in a folder, itself or one
 * in it, once `set`, for one add alone: from the quick add card, opened from a widget showing one, any. */
export function useInto(board: Board, page: AddsOn, folder: FolderId | null | undefined, filter: NextFilter, set: FolderId | null | undefined, onSet: (f: FolderId | null | undefined) => void) {
  const target = useAddTo(board, page, narrowsFolders(filter) ? board.folderTree().find((f) => filter.folders.includes(f) && board.editable(f)) : undefined);
  const last = useAddIn(board, folder);
  if (folder === undefined) return { into: target ?? null, picks: true, pick: (f: FolderId | null) => pickAddTo(board.me, page, f) };
  const inside = board.folderTree().filter((f) => (inCard || board.inSubtree(f, folder)) && board.editable(f));
  const within = set !== undefined ? set : last;
  return {
    into: within !== undefined && inside.includes(within) ? within : folder,
    /** Whether there is more than one to pick. */
    picks: inside.length > 1,
    pick(f: FolderId | null) {
      // Once only while a folder is fixed, and for one not in this one, from the quick add card.
      const kept = fixedAddTo(board) === undefined && board.inSubtree(f, folder);
      if (kept) pickAddIn(board.me, folder, f);
      onSet(kept || f === folder ? undefined : f);
    },
  };
}
