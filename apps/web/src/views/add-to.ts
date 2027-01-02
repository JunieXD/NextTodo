// Where the quick add bars that have a folder to pick put a task (docs/ui.md#其他): the folder last
// picked, kept on this device for each user, apart for “接下来”, for the calendar, for each page of a filter and, of
// those in it, for each folder's own; or, on those but the folders', one fixed in the settings, going with the account
// (`prefs.ts`), which picking another overrides until the next add.

import { useSyncExternalStore } from "react";
import type { FilterPageId } from "../api/types/FilterPageId";
import type { FolderId } from "../api/types/FolderId";
import type { Board } from "../domain/board";
import { inCard } from "../api/http";
import { type FilterPage, type NextFilter, type PagedFilter, narrowsFolders, pagedFilters } from "../next-filter";
import { keep, onKept } from "../kept";
import { prefsOf } from "../prefs";
import { useSession } from "../session";

/** The page a bar is on, or what filter's. */
export type AddsOn = FilterPage | PagedFilter;

const own = (user: string, page: FilterPageId | FolderId | "root") => `nexttodo.addTo:${user}:${page}`;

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

/** The folder in `folder` last picked on its page, which may be gone since or moved out of it. */
const useAddIn = (user: string, folder: FolderId | null | undefined) =>
  parse(useSyncExternalStore(onKept, () => (folder === undefined ? null : localStorage.getItem(own(user, folder ?? "root")))));

/** Keeps `f`, in `folder`, as picked on its page; `folder` itself, what a bar there starts from, as none. */
const pickAddIn = (user: string, folder: FolderId | null, f: FolderId | null) => keep(own(user, folder ?? "root"), f === folder ? null : JSON.stringify(f));

/** As a folder is fixed: the bars it is for go on from it, not from the ones last picked. */
export function unpickAddTo(board: Board) {
  const pages: AddsOn[] = ["next", "calendar", ...pagedFilters(prefsOf(board).filters)];
  for (const page of pages) keep(picked(page, board.me), null);
}

/** After a bar on `page` has added to `used`: a folder picked over the fixed one was for that once. Not
 * one another window has picked since. */
export function addedTo(board: Board, page: AddsOn, used: FolderId | null) {
  if (fixedAddTo(board) !== undefined && localStorage.getItem(picked(page, board.me)) === JSON.stringify(used)) keep(picked(page, board.me), null);
}

/** The folder the bar on `page`, or on the page of `folder`, adds to, and picking another (docs/ui.md#其他): the one `set` for what is in
 * it, wherever that was picked. Until one is picked or fixed, the first folder the page's `filter` lists, so that a new task shows there; in
 * a folder, itself or the one in it last picked. */
export function useInto(board: Board, page: AddsOn, folder: FolderId | null | undefined, filter: NextFilter, set: FolderId | null | undefined, onSet: (f: FolderId | null) => void) {
  const { store } = useSession();
  const chosen = set !== undefined && board.inTree(set) && board.editable(set) ? set : undefined;
  const target = useAddTo(board, page, narrowsFolders(filter) ? board.folderTree().find((f) => filter.folders.includes(f) && board.editable(f)) : undefined);
  const last = useAddIn(board.me, folder);
  if (folder === undefined) {
    const pick = (f: FolderId | null) => {
      pickAddTo(board.me, page, f);
      onSet(f);
    };
    return { into: chosen !== undefined ? chosen : (target ?? null), picks: true, opens: true, pick };
  }
  const inside = board.folderTree().filter((f) => (inCard || board.inSubtree(f, folder)) && board.editable(f));
  const into = chosen !== undefined ? chosen : last !== undefined && inside.includes(last) ? last : folder;
  return {
    into,
    /** Whether there is more than one to pick, or it goes elsewhere. */
    picks: inside.length > 1 || into !== folder,
    /** Whether the picker has a use all the same, for a new folder in this one. */
    opens: inside.length > 0,
    pick(f: FolderId | null) {
      // As it is by now: the folder may have just been made.
      if (store.getView().board.inSubtree(f, folder)) pickAddIn(board.me, folder, f);
      onSet(f);
    },
  };
}
