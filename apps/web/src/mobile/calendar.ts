// The tasks with a deadline in the system calendar (docs/android.md#写入系统日历).

import { useEffect, useSyncExternalStore } from "react";
import { phoneApp } from "../api/http";
import type { FolderId } from "../api/types/FolderId";
import type { Board, FolderPicks } from "../domain/board";
import { tr } from "../i18n";
import type { CalendarTarget } from "../mobile";
import { NextTodo } from "../native";
import { inTurn, session } from "./session";

/** What the system calendar shows when it is written to: the open tasks with a deadline in the folders
 * `picks` picks (the root is all of them; those out of the folder tree are none, as `CalendarFolders` shows them), the user's and those in plugins' view-only folders but those a plugin leaves off
 * calendars (docs/design/plugins/folders.md), and where each is. */
export function calendarEvents(board: Board, picks: FolderPicks) {
  const folders = picks.folders.filter((f) => board.inTree(f));
  return board.snapshot.tasks.flatMap((t) =>
    board.active(t) &&
    t.due &&
    (board.mine(t) || board.viewed(t.folder_id)) &&
    board.shows(t.folder_id, "calendar") &&
    board.picks(t.folder_id, { ...picks, folders }, false)
      ? [{ task: t.id, title: t.title, due: t.due, description: t.folder_id ? tr("{{v1}}\n来自 NextTodo", { v1: board.place(t.folder_id) }) : tr("来自 NextTodo") }]
      : [],
  );
}

/** Where the tasks with a deadline are written, as of the changes asked before; with `calendars`, the
 * calendars on the phone they could be written into too, read along. */
export const calendarState = (calendars: boolean) =>
  inTurn(async () => ({ ...(await NextTodo.calendar()), calendars: calendars ? (await NextTodo.calendars()).calendars : null }));

/** Whether they are written here, as last read or set: one for all that shows it, unknown until read. */
let on: boolean | null = null;
const watchers = new Set<() => void>();
const watch = (f: () => void) => (watchers.add(f), () => void watchers.delete(f));
const tell = (now: boolean) => {
  on = now;
  for (const f of watchers) f();
};
export const readCalendarOn = async () => tell((await calendarState(false)).target !== undefined);

/** Writes the tasks with a deadline to `target` from now on, or nowhere without one. */
export const setCalendar = (target: CalendarTarget | undefined) =>
  inTurn(async () => {
    await NextTodo.setCalendar({ target });
    tell(target !== undefined);
    await session()?.writeCalendar?.();
  });

/** In a phone's app, whether the tasks with a deadline are written into a system calendar here. */
export function useCalendarOn(): boolean | null {
  const now = useSyncExternalStore(watch, () => on);
  useEffect(() => {
    if (phoneApp && on === null) void readCalendarOn();
  }, []);
  return now;
}

/** The folders, each with those inside it, whose tasks the calendar gets on this phone, by user: the
 * root, which is all of them, until others are picked; one that has gone matches nothing. Kept on signing out, as the calendar
 * is: signing in again would otherwise write the folders left out. */
const FOLDERS = "calendar-folders:";
const EXCEPT = "calendar-except-folders:";

export const calendarFolders = (userId: string): FolderPicks => ({
  folders: JSON.parse(localStorage.getItem(FOLDERS + userId) ?? "[null]") as (FolderId | null)[],
  except_folders: JSON.parse(localStorage.getItem(EXCEPT + userId) ?? "[]") as FolderId[],
});

export function setCalendarFolders(userId: string, picks: FolderPicks) {
  localStorage.setItem(FOLDERS + userId, JSON.stringify(picks.folders));
  localStorage.setItem(EXCEPT + userId, JSON.stringify(picks.except_folders));
  return inTurn(async () => await session()?.writeCalendar?.());
}
