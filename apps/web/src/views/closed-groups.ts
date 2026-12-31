// Which groups are folded away, of “接下来” by when due or by folder (docs/design.md#接下来), of each page of a filter apart
// (docs/ui/pages.md#筛选页面), of the panel its filter is picked in (docs/ui/next.md#接下来的筛选), the calendar's overdue ones (docs/ui/calendar.md), of the change log, of the tags, the plugins, the reminders and the widgets in the settings and of the plugins' pages in
// the sidebar, kept on this device for each user. The menu bar panel and other tabs hear changes by `storage`.

import { useSyncExternalStore } from "react";
import type { FilterPageId } from "../api/types/FilterPageId";
import type { DueKind } from "../domain/dates";
import { keep, onKept } from "../kept";

/** A group of “接下来”: by when its tasks are due, or with none. */
export type DueGroup = DueKind | "none";

/** A group of a filter's page: a day by how far away it is, 1 tomorrow; those that can't be done yet, and those paused; and,
 * not grouped, all the others. */
export type PageGroup = `in:${number}` | "waiting" | "paused" | "all";

/** A group of “接下来” by folder: by its ID, `root` for the root. */
export type FolderGroup = `folder:${string}`;

/** A group of the filter's panel; `badges:` and a plugin's ID for its badges. */
export type FilterGroup = "tags" | "folders" | "shared" | `badges:${string}`;

/** The overdue ones in the calendar's lists, the day's and the agenda. */
export type CalendarGroup = "calendar-overdue";

/** A group of the change log, by when (docs/ui/history.md). */
export type LogGroup = "log-today" | "log-yesterday" | "log-earlier";

/** A group of the user's tags in the settings, by its name, none for those in none; on a filter's page by tag, a tag. */
export type TagsGroup = `tag:${string}`;

/** A group of the plugins in the settings (docs/ui/settings.md#插件), and of the page of one, whichever. */
export type PluginsGroup = "plugins-built-in" | "plugins-installed" | "plugins-panels" | "plugin-about";

/** On the reminders' page, Android's other ways to notice them, and those the server sends them by (docs/ui/settings.md). */
export type RemindGroup = "remind-ways" | "remind-channels";

/** What few change of the widgets' look (docs/android/widgets.md#小组件的设置). */
export type WidgetGroup = "widget-more";

/** The plugins' pages in the sidebar (docs/ui/plugins.md#页面); what one of them has under its item there, by the page. */
export type SidebarGroup = "sidebar-more" | `sidebar:${string}`;

type Named = DueGroup | PageGroup | FolderGroup | FilterGroup | CalendarGroup | LogGroup | TagsGroup | PluginsGroup | RemindGroup | WidgetGroup | SidebarGroup;
/** A group folded away; or, of those `useGroupOpen` is for, one opened. */
type Group = Named | `open:${Named}`;

const PREFIX = "nexttodo.closedGroups:";

const under = (user: string, page?: FilterPageId) => PREFIX + user + (page ? `:${page}` : "");
const parse = (saved: string | null) => new Set<Group>(saved ? JSON.parse(saved) : []);

/** Those of the page of a filter, `page`, or of all else. */
export const useClosedGroups = (user: string, page?: FilterPageId) => parse(useSyncExternalStore(onKept, () => localStorage.getItem(under(user, page))));

export function setGroupClosed(user: string, group: Group, closed: boolean, page?: FilterPageId) {
  const key = under(user, page);
  const all = parse(localStorage.getItem(key));
  if (closed) all.add(group);
  else all.delete(group);
  keep(key, all.size ? JSON.stringify([...all]) : null);
}

/** Whether `group` is open, as it is at `first` till the user turns it, then as turned, whatever `first` has become; and turning it. */
export function useGroupOpen(user: string, group: Named, first = true): [open: boolean, turn: () => void] {
  const turned = useClosedGroups(user);
  const open = first ? !turned.has(group) : turned.has(`open:${group}`);
  // Both ways, as `first` may be the other by then.
  const turn = () => {
    setGroupClosed(user, group, open);
    setGroupClosed(user, `open:${group}`, !open);
  };
  return [open, turn];
}
