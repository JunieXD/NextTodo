// What the home-screen widgets show, as the server's tools give it (docs/android/widgets.md).

import type { CardFace } from "../api/types/CardFace";
import type { FileId } from "../api/types/FileId";
import type { FolderId } from "../api/types/FolderId";
import type { FilterPageId } from "../api/types/FilterPageId";
import type { Plugin } from "../api/types/Plugin";
import type { PluginCard } from "../api/types/PluginCard";
import type { Region } from "../api/types/Region";
import type { Task } from "../api/types/Task";
import type { WeekStart } from "../api/types/WeekStart";
import type { Board } from "../domain/board";
import { agenda, endedBetween, showsAll } from "../domain/calendar";
import { roles } from "../domain/color";
import { day as parseDay, isoDate, monthGrid } from "../domain/dates";
import { type FolderPalette, blockTones, folderColor, hexOfColor, lateOn } from "../domain/folder-color";
import { dayLabel, holidayIn, holidayName } from "../domain/holidays";
import { moveTo, nextStart, plus, recordedAs } from "../domain/repeat";
import type { NativeLook } from "../domain/widget-look";
import type { PlacedWidget } from "../mobile";
import { ALL, type NextFilter, type PagedFilter, WEEK_DAYS, type WidgetFilter, byDue, letsThrough, pageFilter, pagedFilters, passes, restsIn, shownIn, takesNew, waitingIn, widgetFilter } from "../next-filter";
import { marksOf } from "../plugins/on-device";
import { prefsOf, taskColorsOn, weekStartOf } from "../prefs";

/** `filter` as the `next` tool takes it, for the widgets to fetch their lists by themselves. Today's and those of the
 * next days as `within`, which a server still on 1.2 knows. */
export const serverFilter = (board: Board, filter: WidgetFilter) => ({
  ...((filter.direct || filter.folders.some((f) => f !== null)) && { folders: filter.folders.map((f) => board.folderPath(f)) }),
  ...(filter.except_folders.length > 0 && { except_folders: filter.except_folders.map((f) => board.folderPath(f)) }),
  ...(filter.direct && { direct: true }),
  ...(filter.starred && { starred: true }),
  ...(filter.tags.length > 0 && { tags: filter.tags }),
  ...(filter.except_tags.length > 0 && { except_tags: filter.except_tags }),
  ...(filter.due === "today" ? { within: 0 } : filter.due === "week" ? { within: filter.days ?? WEEK_DAYS } : filter.due && { due: filter.due }),
  ...(byDue(filter).undated && { undated: true }),
});

/** What a widget keeping `chosen` fetches by: the page it shows, a filter's or a plugin's card of `plugins`, by its name, none once
 * that is gone, with whether what is added from the widget can show there; or its own filter. */
export function widgetAsks(board: Board, chosen: string | undefined, plugins: Plugin[]) {
  const shows = shownIn(chosen);
  if (!shows) return serverFilter(board, widgetFilter(board, chosen));
  if ("card" in shows) {
    const { plugin, name } = shows.card;
    const card = cardOf(board, shows.card, plugins);
    return { page: { id: name, plugin, ...(card && { name: card.title, adds: false }) } };
  }
  const of = pageOf(board, shows.page);
  return { page: { id: shows.page, ...(of && { name: of.name, adds: takesNew(pageFilter(board, of)) }) } };
}

const pageOf = (board: Board, id: FilterPageId) => pagedFilters(prefsOf(board).filters).find((f) => f.page === id);

const cardOf = (board: Board, { plugin, name }: Pick<PluginCard, "plugin" | "name">, plugins: Plugin[]) =>
  plugins.some((p) => p.id === plugin) ? board.snapshot.plugin_cards.find((c) => c.plugin === plugin && c.name === name) : undefined;

/** What a widget of `filter` can be switched to at its title (docs/android/widgets.md#切换文件夹): the folders ticked, or
 * those in the only one, the top ones with all listed; but those it leaves out, and for “接下来” (`next`) those hidden
 * from it or with nothing for the user to do. And that only one, `into`, where what is added from the widget goes. */
export function switchOf(board: Board, filter: WidgetFilter, next: boolean) {
  const { folders, direct } = filter;
  const only = folders.includes(null) ? null : folders.length === 1 ? folders[0] : undefined;
  const among = board.folderTree().filter(
    (f) =>
      f !== null && f !== only && (folders.includes(f) || (!direct && board.parent(f) === only)) && board.picks(f, filter, next) && (!next || board.editable(f)),
  );
  return {
    ...(only && { into: only }),
    folders: among.map((f) => ({ id: f, path: board.folderPath(f), name: only ? board.folderName(f) : board.place(f) })),
  };
}

/** The widgets' lists, one for each filter some list by (`chosenFilter`) and each thing some show in its place (`showing`), with what
 * they fetch by (`widgetAsks`): the “接下来” widgets' tasks, and the others' agenda, each with what they can be switched to
 * (`switchOf`); with what `plugins` keep. */
export function widgetLists(board: Board, widgets: PlacedWidget[], plugins: Plugin[]) {
  const listing = widgets.filter((w) => w.kind !== "card");
  return [...new Set(listing.map((w) => w.filter))].map((chosen) => {
    const by = listing.filter((w) => w.filter === chosen);
    const shows = shownIn(chosen);
    const filter = widgetFilter(board, chosen);
    return {
      ...(chosen !== undefined && { filter: chosen }),
      ...widgetAsks(board, chosen, plugins),
      ...(by.some((w) => w.kind === "next") && {
        tasks: !shows ? widgetTasks(board, filter, plugins) : "card" in shows ? cardTasks(board, cardOf(board, shows.card, plugins), plugins) : pageTasks(board, pageOf(board, shows.page), plugins).tasks,
        ...(shows && "card" in shows && { rows: cardOf(board, shows.card, plugins)?.rows ?? [] }),
        tasks_switch: shows ? { folders: [] } : switchOf(board, filter, true),
      }),
      ...(by.some((w) => w.kind !== "next") && { agenda: widgetAgenda(board, filter, plugins), agenda_switch: switchOf(board, filter, false) }),
    };
  });
}

/** The most tasks an iPhone's widget is handed of a list: more than it has room for, those done from it gone too. Those back in it
 * tomorrow (`restsIn`), which take no room till then, come all of them besides: no more than were done in a day. */
const MOST = 50;

/** Of `tasks`, in their order, the first `MOST` of each folder's and of all: what a widget of any of them has room for, however many there
 * are; and how many each has. A folder's are those in the ones in it too, but in those `hidden` from “接下来”, as all are but those. */
function firstOfEach(board: Board, tasks: Task[], hidden: FolderId[], rests: (t: Task) => boolean) {
  const counts = new Map<FolderId | null, { room: number; total: number }>();
  const firsts = tasks.filter((t) => {
    const back = rests(t);
    let first = back;
    for (let f = t.folder_id; ; f = board.parent(f)) {
      const { room, total } = counts.get(f) ?? { room: MOST, total: 0 };
      counts.set(f, { room: back ? room : room - 1, total: total + 1 });
      first ||= room > 0;
      if (f === null || hidden.includes(f)) return first;
    }
  });
  return { firsts, total: (f: FolderId | null) => counts.get(f)?.total ?? 0 };
}

/** What an iPhone's widgets can be set to show, all of it: how each is set, only the system knows (docs/ios.md#小组件). The tasks “接下来”
 * lists, with those in the folders `hidden` from it, for a widget showing one of them, the first of each folder's and of all, `total` of
 * these with the rest; the agenda, this month's weeks and the next's; the first tasks of each filter's page; and the folders. Each list as
 * JSON, which the widgets, short of memory, hand on without reading it. */
export function everyList(board: Board, plugins: Plugin[]) {
  const prefs = prefsOf(board);
  const hidden = prefs.hidden_from_next ?? [];
  const filter = { ...ALL, folders: [null, ...hidden] };
  const { firsts, total } = firstOfEach(board, board.next().filter(letsThrough(board, filter)), hidden, restsIn(board, filter, true));
  return {
    tasks: JSON.stringify({ tasks: firsts.map((t) => listedTask(board, filter, t, plugins)) }),
    total: total(null),
    agenda: JSON.stringify(widgetAgenda(board, ALL, plugins, [0, 1])),
    pages: pagedFilters(prefs.filters).map((f) => ({ id: f.page, name: f.name, adds: takesNew(pageFilter(board, f)), list: JSON.stringify(pageTasks(board, f, plugins, MOST)) })),
    folders: board.folderTree().flatMap((f) => (f === null ? [] : [{ id: f, path: board.folderPath(f), name: board.place(f), total: total(f), ...(hidden.includes(f) && { hidden: true }) }])),
  };
}

/** The cards of `plugins`, as the `cards` tool gives them; with their HTML where a widget `draws` some, as it is: they draw
 * it where nothing in it runs or loads. */
export const widgetCards = (board: Board, plugins: Plugin[], draws: boolean) =>
  plugins.flatMap((p) =>
    board.snapshot.plugin_cards
      .filter((c) => c.plugin === p.id)
      .map((c) => (draws ? { ...c, ...(facesOf(c).some((f) => f.html) && { package: p.package!.file }) } : { ...bare(c), ...(c.later && { later: c.later.map(bare) }) })),
  );

/** All card `c` says, now and later. */
export const facesOf = (c: PluginCard): CardFace[] => [c, ...(c.later ?? [])];

const bare = <F extends CardFace>({ html: _, ...face }: F) => face;

/** What the widgets draw the cards' HTML with: the variables plugins know the look by, light and dark; and the style sheet
 * for the cards of each plugin, by its package, empty for none, `null` for one not read yet: they keep any they have. */
export interface CardLook {
  light: Record<string, string>;
  dark: Record<string, string>;
  sheets: Record<FileId, string | null>;
}

/** What `plugins` put right after task `t`'s title, in their order, as the tools give it (docs/design/plugins/runtime.md): of its
 * time due on `due`. */
function titleBadges(board: Board, plugins: Plugin[], t: Task, due = t.due?.date) {
  const badges = plugins.flatMap((p) => board.badges(t.id, due).filter((b) => b.plugin === p.id && b.place === "title").map(({ plugin, text, color }) => ({ plugin, text, color })));
  return badges.length > 0 && { badges };
}

/** What a widget showing the page `of` a filter lists (docs/android/widgets.md#显示内容): what can be done, then what can't yet,
 * `waiting`, those paused last, with no deadline to make for as long; none once the page is gone. The first `most` of `total`. */
function pageTasks(board: Board, of: PagedFilter | undefined, plugins: Plugin[], most = Infinity) {
  if (!of) return { tasks: [], total: 0 };
  const filter = pageFilter(board, of);
  const ready = filter.state === "waiting" ? [] : board.next().filter(letsThrough(board, filter));
  const waiting = new Set(waitingIn(board, filter));
  const rests = restsIn(board, filter, true);
  let n = 0;
  const all = [...ready, ...waiting];
  const tasks = all.filter((t) => rests(t) || ++n <= most).map((t) => ({ ...listedTask(board, filter, t, plugins), ...(waiting.has(t) && { ...(t.paused && NO_DEADLINE), waiting: true }) }));
  return { tasks, total: all.length };
}

/** What a widget showing the tasks of a plugin's `card` lists: as the plugin has them, those that can't be done yet too, `waiting`, and
 * those only to view, not `editable`; none once the card is gone. */
function cardTasks(board: Board, card: PluginCard | undefined, plugins: Plugin[]) {
  const open = (card?.tasks ?? []).map((id) => board.task(id)).filter((t) => t?.done_at === null);
  return open.map((t) => ({
    ...listedTask(board, ALL, t!, plugins),
    ...(board.status(t!) !== "ready" && { waiting: true }),
    ...(!board.editable(t!.folder_id) && { editable: false }),
    ...(t!.paused && NO_DEADLINE),
  }));
}

/** Of a paused task. */
const NO_DEADLINE = { due: null, due_by: undefined };

/** What the widget lists: the ready tasks “接下来” lists, as the `next` tool gives them for `plugins`, those back in it tomorrow
 * (`restsIn`) in their places. */
const widgetTasks = (board: Board, filter: NextFilter, plugins: Plugin[]) =>
  board.next().filter(letsThrough(board, filter)).map((t) => listedTask(board, filter, t, plugins));

/** Task `t` as the `next` tool gives it for `plugins`; one done with for today with the day the widget is to list it again, for it to
 * do so with no server to ask, as a HarmonyOS card in local mode has none while the app isn't running (docs/harmonyos.md#小组件). */
function listedTask(board: Board, filter: NextFilter, t: Task, plugins: Plugin[]) {
  return {
    id: t.id,
    number: t.number,
    title: t.title,
    folder: board.folderPath(t.folder_id),
    due: t.due,
    completions: t.completions,
    step: board.step(t),
    ...(t.tags && { tags: t.tags }),
    ...(restsIn(board, filter, true)(t) && { back_on: plus(board.now.today, 1) }),
    ...dueBy(board, t),
    ...titleBadges(board, plugins, t),
  };
}

/** The deadline of a task after `t` that it is to make, as the `next` tool gives it (docs/design/dates.md#后续的截止):
 * the start of its span, `from`, should it have one. */
function dueBy(board: Board, t: Task) {
  const by = board.dueBy().get(t.id);
  if (!by) return undefined;
  const at = by.due.from ?? by.due;
  return { due_by: { date: at.date, ...(at.time && { time: at.time }), ...(by.due.from && { from: true }), number: by.number, title: by.title, ...(by.tags && { tags: by.tags }) } };
}

/** The days the widgets' data has: from the first of last month's six weeks to the last of the month
 * after next's, which the “月历” widget turns through (docs/android/widgets.md#月历), its weeks from
 * `start`; or from the month `from`, this one 0, to the month `to`. The widgets ask the server for as many (`Agenda.span`). */
function agendaSpan(today: string, start: WeekStart, [from, to] = [-1, 2]) {
  const d = parseDay(today);
  const [first, last] = [monthGrid(d.getFullYear(), d.getMonth() + from, start)[0], monthGrid(d.getFullYear(), d.getMonth() + to, start)[41]];
  return { from: isoDate(first), to: isoDate(last), days: Math.round((last.getTime() - first.getTime()) / 86_400_000) + 1 };
}

/** What the agenda widgets list: what is due in the folders “接下来” lists, and what was due and has
 * ended, as the `agenda` tool gives it with `done` and `plugins`; with whether each can be done now, and the times a
 * repeating one was done, for “一周” to tick them off. Of the `months` of `agendaSpan`. */
export function widgetAgenda(board: Board, filter: NextFilter, plugins: Plugin[], months?: [from: number, to: number]) {
  const { from, to, days } = agendaSpan(board.now.today, weekStartOf(prefsOf(board)), months);
  const shows = showsAll(board, (t) => board.onCalendar(t) && passes(board, filter, t));
  const { overdue, days: due } = agenda(board, from, days, shows);
  const ended = endedBetween(board, from, to, shows);
  const entry = (t: Task, more: { later?: true; later_due?: string; later_start?: string; later_from?: { date: string; time?: string }; status?: "done"; done_on?: string } = {}) => ({
    id: t.id,
    title: t.title,
    folder: board.folderPath(t.folder_id),
    due: t.due,
    ...(t.start && { start: t.start }),
    completions: t.completions,
    status: board.status(t),
    ...(t.tags && { tags: t.tags }),
    ...(!board.mine(t) && { mine: false }),
    ...(!board.editable(t.folder_id) && { editable: false }),
    ...titleBadges(board, plugins, t, more.later_due),
    ...more,
  });
  const dueOn = new Map(due);
  return {
    overdue: overdue.map((t) => entry(t)),
    days: [...new Set([...dueOn.keys(), ...ended.keys()])]
      .sort()
      .map((date) => {
        // A later time, due `on`: when it can be done from and its span's start, moved on with its due as completing
        // would move them, as the tool has it.
        const later = ({ due, start, start_time }: Task, on: string) => {
          const from = due && moveTo(due, on).from;
          return {
            later: true as const,
            later_due: on,
            ...(due && start && { later_start: nextStart(due, start, start_time, on) }),
            ...(from && { later_from: { date: from.date, ...(from.time && { time: from.time }) } }),
          };
        };
        const tasks = (dueOn.get(date) ?? []).map((d) => entry(d.task, d.later ? later(d.task, d.due) : {}));
        // A time of a repeating one done, as that time was: due then and done, whatever the task is now, as the tool has it.
        const done = (ended.get(date) ?? []).map(({ task, record }) =>
          record ? entry({ ...task, due: task.due ? recordedAs(task.due, record.due) : { date: record.due }, start: null }, { status: "done", done_on: record.done }) : entry(task),
        );
        return { date, tasks, ...(done.length > 0 && { done }) };
      })
      .filter((d) => d.tasks.length > 0 || d.done),
    plugin_marks: [...marksOf(board, plugins, from, to).values()].sort((a, b) => (a.day < b.day ? -1 : 1)).map(({ day, plugin, text, color }) => ({ date: day, plugin, text, color })),
  };
}

/** How many days the widgets get written with them: from the first of this month's six weeks, a year
 * and more, which lasts them until the app is next opened. */
const LABELLED = 400;

/** The first day of the widgets' data, from which they are given what is written with the days. */
export const labelledFrom = (today: string, start: WeekStart) => agendaSpan(today, start).from;

/** The colours the widgets and the reminder card take (docs/android/widgets.md): `look`, light and
 * dark; unless tasks are to be in the theme's, by its path each folder's whose tasks have a colour, for
 * their circles and dots (`roles`) and their blocks in the calendar; and by its name each tag's marked on
 * the month that has a colour; the presets as `palette` has them. */
export function nativeColors(board: Board, look: NativeLook, palette: FolderPalette) {
  const prefs = prefsOf(board);
  const late = { lateLight: lateOn(look.light.error, false), lateDark: lateOn(look.dark.error, true) };
  const folders = !taskColorsOn() ? [] : board.everyFolder().flatMap((f) => {
    const hex = folderColor(board, f, palette);
    return hex ? [[board.folderPath(f), { mark: roles(hex), block: { ...blockTones(hex), ...late } }]] : [];
  });
  const tags = (prefs.tag_styles ?? []).flatMap((s) => {
    const hex = s.mark && s.color && hexOfColor(s.color, palette);
    if (!hex) return [];
    const { light, dark } = roles(hex);
    return [[s.name, { light, dark }]];
  });
  return { ...look, folders: Object.fromEntries(folders), tags: Object.fromEntries(tags) };
}

/** How the settings have the calendars: with the days off of `region`, with the lunar days and solar
 * terms, the day their weeks start on, and the `hours` the timeline shows, from one to another, unless all of them. */
export type Calendars = { region?: Region; lunar: boolean; week_start: WeekStart; hours?: number[] };

/** What the widgets write with each day (docs/design/repeat.md#节日和放假), `from` on: its holiday,
 * festival, solar term or lunar day, the holiday's full name where only 补假 is written, for screen
 * readers, and whether it is a day off or a made-up working day in `region`. */
export function widgetDays(from: string, { region, lunar, week_start, hours }: Calendars) {
  const start = parseDay(from);
  const days = Array.from({ length: LABELLED }, (_, i) => {
    const date = isoDate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
    const { text, note } = dayLabel(date, lunar, region);
    const name = region && holidayName(date, region);
    const h = region && holidayIn(date, region);
    return { text, ...(note && { note }), ...(name && name !== text && { name }), ...(h && { holiday: h }) };
  });
  return { from, week_start, ...(hours && { hours }), days };
}
