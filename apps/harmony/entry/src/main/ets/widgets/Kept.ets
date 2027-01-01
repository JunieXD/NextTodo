import { Files, named, read, remove, write } from './Files';

/** What the widgets keep (docs/harmonyos.md#实现), each file written by one process: the app's
 * (`AppKept`, the page's lists), or the extension's (each card's `Card`, its fetched lists); `Listed` and
 * `CardsListed` by both, each its own. */

/** The most tasks a card lists, the rest only counted, as on Android. */
export const MOST_LISTED = 40;

/** `2026-11-20`, with `18:00` or not. */
export interface Dated {
  date: string;
  time?: string;
}

/** A due date, as the web app's `Due`; with `repeat` should it repeat, and the start of its span, `from`, should it have
 * one (docs/design/dates.md#时段). */
export interface Due extends Dated {
  repeat?: Object;
  from?: SpanStart;
}

/** Where a span starts, with a time or not as its due date has one or not. */
export type SpanStart = Dated;

/** The deadline of a task after one that it is to make (docs/design/dates.md#后续的截止), or, `from`, the start of its span;
 * and that task's tags. */
export interface DueBy extends Dated {
  from?: boolean;
  tags?: string[];
}

/** A task as the `next` tool's data has it, and the page's `widgetTasks`, one that can't be done yet `waiting`; not `editable` on a
 * card's list, only to view. */
export interface Task {
  id: string;
  title: string;
  /** Its folder's path, `/` for the top level. */
  folder: string;
  due?: Due;
  due_by?: DueBy;
  completions?: Completions;
  /** Which step it is along its dependencies, `[2, 5]`. */
  step?: number[];
  tags?: string[];
  badges?: TitleBadge[];
  waiting?: boolean;
  editable?: boolean;
  /** Done today, a repeating one is listed again from this day on, as the app gives it (docs/design.md#接下来). */
  back_on?: string;
}

/** What a plugin puts right after a task's title (docs/design/plugins/runtime.md), as the tools give it: its text, in its
 * `color`, `primary`, `error`, `warn` or `neutral`. */
export interface TitleBadge {
  plugin: string;
  text: string;
  color: string;
}

/** A plugin's mark on a day of the month, the first plugin's, as the `agenda` tool gives it. */
export interface PluginMark {
  date: string;
  plugin: string;
  text: string;
  color: string;
}

export interface Completions {
  count: number;
  /** The last day it was done. */
  last: string;
}

/** A time of a repeating task, as `Occurrence` in `apps/web/src/api/types`: the one due on `due` after it
 * was done `completions` times. */
export interface Occurrence {
  due: string;
  completions: number;
}

/** The time a task due `due`, done as `completions` say, is due now, should it repeat. */
export function occurrence(due?: Due, completions?: Completions): Occurrence | undefined {
  return due?.repeat !== undefined ? { due: due.date, completions: completions?.count ?? 0 } : undefined;
}

/** A task on a day of the agenda, as the `agenda` tool's data and the page's `widgetAgenda` have it
 * (docs/agent.md#工具): due then, or `later`, a time a repeating one is due after the one due now, its
 * `due` still that one's; `status` `ready` to do now. Not `mine` in a shared folder, someone else's
 * (docs/design/sharing.md); not `editable` there, only to view. Of those ended, `done_on` the day that
 * time of it was done. */
export interface Entry {
  id: string;
  title: string;
  folder: string;
  due: Due;
  completions?: Completions;
  status?: string;
  tags?: string[];
  mine?: boolean;
  editable?: boolean;
  later?: boolean;
  done_on?: string;
  badges?: TitleBadge[];
  /** Of a later time of a repeating one, the day it is due and where its span starts, should it have one. */
  later_due?: string;
  later_from?: SpanStart;
}

/** The due date of this time of `e`, as it is listed: a later time's own, its span moved with it. */
export function timeDue(e: Entry): Due {
  return e.later === true ? { date: e.later_due ?? e.due.date, time: e.due.time, from: e.later_from } : e.due;
}

/** What is due on `date`, and what was and has ended (`done`). */
export interface AgendaDay {
  date: string;
  tasks: Entry[];
  done?: EndedEntry[];
}

/** A task that has ended on a day of the agenda, as it is now: no longer due, a repeating one, should its
 * time due have been taken away since. */
export interface EndedEntry {
  id: string;
  title: string;
  folder: string;
  due?: Due | null;
  status?: string;
  tags?: string[];
  mine?: boolean;
  done_on?: string;
}

/** What is overdue, and what is due each day that has some; the plugins' marks on the days. */
export interface Agenda {
  overdue: Entry[];
  days: AgendaDay[];
  plugin_marks?: PluginMark[];
}

/** A task to complete, as a card's circle asks the app to: at its time `occurrence` should it repeat. */
export class Completing {
  task: string;
  title: string;
  occurrence?: Occurrence;

  constructor(task: string, title: string, occurrence?: Occurrence) {
    this.task = task;
    this.title = title;
    this.occurrence = occurrence;
  }
}

/** How the widgets look, as `WidgetLook` in `apps/web/src/domain/widget-look.ts`. */
export interface Look {
  background: string;
  opacity: number;
  text: string;
  title: boolean;
  refresh: boolean;
  add: boolean;
  size: string;
  week: string;
  folders: string;
  due: string;
}

export const LOOK: Look = {
  background: 'system',
  opacity: 100,
  text: 'auto',
  title: true,
  refresh: true,
  add: true,
  size: 'standard',
  week: 'today',
  folders: 'auto',
  due: 'follow',
};

/** The server and the session's token, as the app keeps them; in local mode, the epoch of the database
 * (docs/local.md#数据代号). */
export interface Session {
  server: string;
  token: string;
  epoch?: string;
}

/** Whose data the lists in `s` are of, as their changes' numbers go on within it: the session's, by its
 * token; in local mode the database's, by its epoch, which outlasts the app's sessions, a new one each time
 * it starts. */
export const dataOf = (s: Session): string => s.epoch === undefined ? s.token : `local ${s.epoch}`;

/** What a card lists, as the page picked it: `chosen` as `chosenFilter` gives it, none for all; the paths
 * of its folders and its tags, and of those taken out, whether only those `direct`ly in the folders and only the
 * `starred`, and for a “接下来” card `within` or `due`, and `undated`, as the `next` tool takes them; or in place of them all
 * the `page` it shows, by `showingPage`. */
export interface Chosen {
  chosen?: string;
  folders?: string[];
  except_folders?: string[];
  direct?: boolean;
  starred?: boolean;
  tags?: string[];
  except_tags?: string[];
  within?: number;
  due?: string;
  undated?: boolean;
  page?: FilterPage;
}

/** The page a “接下来” card shows (docs/android/widgets.md#显示内容), a filter's, or the tasks of the card of a `plugin` called `id`: by
 * its `name`, none once it is gone, with whether what is added from the card can show there. */
export interface FilterPage {
  id: string;
  plugin?: string;
  name?: string;
  adds?: boolean;
}

/** What a card can be switched to at its title (docs/android/widgets.md#切换文件夹), as the page gives it (`switchOf` in
 * `apps/web/src/mobile/widget-data.ts`): its `folders`; and `into`, the only one it lists, where what is added from it
 * goes. */
export interface Switch {
  into?: string;
  folders: SwitchFolder[];
}

/** By its `name` where they are listed, under it or with those it is in. */
export interface SwitchFolder {
  id: string;
  path: string;
  name: string;
}

/** The folder a card was switched to, by its ID, none for all it lists, and when. */
export interface Turned {
  to?: string;
  at: number;
}

/** What a plugin's card says, with how the plugin draws it itself, `html`, should it. */
export interface CardFace {
  title: string;
  text: string;
  value?: string;
  progress?: number;
  html?: string;
}

/** What it says from `at` on, in milliseconds since 1970. */
export interface LaterCard extends CardFace {
  at: number;
}

/** A card a plugin puts up (docs/design/plugins/runtime.md#卡片), as the `cards` tool's data has it, with what it says later, the first
 * first. */
export interface PluginCard extends CardFace {
  plugin: string;
  name: string;
  later?: LaterCard[];
}

/** What `c` says at `now`: the last of what it says later whose time has come, or as it was put up. */
export function faceAt(c: PluginCard, now: number): CardFace {
  const come = (c.later ?? []).filter((l) => l.at <= now);
  return come.length > 0 ? come[come.length - 1] : c;
}

/** A button on a plugin's card as the page drew it, that opens the plugin's page `page` or the window of its `shortcut`, on `item` of it,
 * or a `task`: what it is read out as, and its left, top, right and bottom, as shares of the card's sides (`PictureButton` in
 * `apps/web/src/mobile/card-picture.ts`). */
export interface PictureButton {
  page: string | null;
  item: string | null;
  shortcut: string | null;
  task: string | null;
  label: string;
  at: number[];
}

/** What a card says, its `html`, its `plugin`'s, as the page drew it for one “插件卡片” card, by day and by night: the names of the
 * pictures (`Files.picture`); and the buttons on them. */
export interface Pictured {
  plugin: string;
  html: string;
  day: string;
  night: string;
  buttons: PictureButton[];
}

/** The card a “插件卡片” card shows: the plugin's ID, and the card's name. */
export interface Picked {
  plugin: string;
  name: string;
}

/** The app's: written by the app's process alone, as the page hands things over. */
export interface AppKept {
  session?: Session;
  /** The page's language, `zh`; empty for the system's. */
  language: string;
  /** The time zone the account has fixed; none for the phone's (`clock`). */
  zone?: string;
  look: Look;
  /** The palettes as the page gives them (`nativeColors`); emerald's till then. */
  colors?: Object;
  /** Whether the app writes every task's due date as the days left (“倒数日”). */
  countdown: boolean;
  /** The tags whose tasks' due dates the app writes as the days left; none before the app said. */
  countdownTags?: string[];
  /** Each card's, by its id. */
  filters: Record<string, Chosen>;
  /** What each card can be switched to, by its id; none before the page gave any. */
  switches?: Record<string, Switch>;
  /** When each card, by its id, was last to list all it does again, whatever it was switched to till then: with another
   * filter, with no title to switch it back at, signed out. */
  since?: Record<string, number>;
  /** The plugins whose badges and marks the cards draw, which they fetch with: those on the device that have some. */
  plugins?: string[];
  /** The plugins on the device, whose cards the “插件卡片” cards show and fetch. */
  cardPlugins?: string[];
  /** Each card's name the app gave it, by its id, its title (docs/android/widgets.md#小组件的设置); none for its kind's. */
  names?: Record<string, string>;
  /** Whether each of the calendar's cards shows the later times of repeating tasks, and a “月历” one titles, and with them what has
   * ended, by its id (docs/android/widgets.md#小组件的设置); those not here do. */
  later?: Record<string, boolean>;
  titled?: Record<string, boolean>;
  ended?: Record<string, boolean>;
  /** Each “插件卡片” card's card, by its id, once picked; none before the card widget. */
  picked?: Record<string, Picked>;
  /** What each of them last had drawn, by its id: all its card says, now and later. */
  pictures?: Record<string, Pictured[]>;
  /** Whether the server gives the cards with their HTML. */
  cardsHtml?: boolean;
  /** Tasks done from a card, which lists from before the change that did each still have: hidden from
   * them, by the change's `seq`, or by none while it waits to be sent (docs/android.md#原生发出的改动). A
   * repeating task's by its time, `<id> 2026-11-25 3`. */
  done: Record<string, number | null>;
}

export function app(): AppKept {
  return read<AppKept>('app') ?? { language: '', look: LOOK, countdown: false, filters: {}, done: {} };
}

/** Changes the app's file: the app's process alone. */
export function updateApp(change: (kept: AppKept) => void): void {
  const kept = app();
  change(kept);
  write('app', kept);
}

/** A card on the home screen: which kind (`next`, …), how big, as `formInfo.FormDimension` has it, and when
 * it was put there; how wide and high, in vp, as the system said then or as it was last resized, which its lines and a
 * plugin's picture go by, no width where 1.2 put it there; what it was switched to; and whether it is `offered` alone,
 * shown in a page of the system's to add cards from. */
export interface Card {
  kind: string;
  dimension: number;
  placed: number;
  width?: number;
  height: number;
  turned?: Turned;
  offered?: boolean;
}

export const card = (id: string): Card | undefined => read<Card>(`card-${id}`);

/** The cards on the home screen, by id. */
export const cards = (): string[] => named('card-');

/** A card's list as one process last had it: of the filter `chosen`, of the `data` a session has, as of the
 * server's change `seq`, written at `at`; a “接下来” card's `tasks`, with how many `more` tasks there are
 * past them, and when the next task starts, `2026-11-16 20:05`, as `next_start` has it; the other cards'
 * `agenda`. */
export interface Listed {
  chosen?: string;
  data: string;
  seq?: number;
  at: number;
  tasks?: Task[];
  more?: number;
  nextStart?: string;
  agenda?: Agenda;
}

const listFile = (owner: string, id: string): string => `list-${owner}-${id}`;

/** Keeps `list` as the card `id`'s, unless the one this process has of the same filter and data is as of
 * a later change: the page's copy can be behind the server's. Whether it did. */
export function keepList(id: string, list: Listed): boolean {
  const had = read<Listed>(listFile(Files.owner, id));
  if (had !== undefined && had.data === list.data && had.chosen === list.chosen && had.seq !== undefined &&
    list.seq !== undefined && list.seq < had.seq) {
    return false;
  }
  write(listFile(Files.owner, id), list);
  return true;
}

export const forgetList = (id: string): void => remove(listFile(Files.owner, id));

/** The plugins' cards as one process last had them, as a list (`Listed`): of the `data` a session has, as of the
 * server's change `seq`, written at `at`. */
export interface CardsListed {
  data: string;
  seq?: number;
  at: number;
  cards: PluginCard[];
}

const cardsFile = (owner: string): string => `plugin-cards-${owner}`;

/** Keeps `list` as this process's cards, unless those it has of the same data are as of a later change, as `keepList`
 * keeps a list. */
export function keepCards(list: CardsListed): void {
  const had = read<CardsListed>(cardsFile(Files.owner));
  if (had === undefined || had.data !== list.data || had.seq === undefined || list.seq === undefined || list.seq >= had.seq) {
    write(cardsFile(Files.owner), list);
  }
}

/** This process's cards gone: signed out. */
export const forgetCards = (): void => remove(cardsFile(Files.owner));

/** The plugins' cards of the session's data, the later of the two processes', as `listOf` picks a list: of the plugins
 * on the device, not one turned off here meanwhile, which cards fetched as of a later change than the app's copy may
 * have. */
export function cardsOf(kept: AppKept): PluginCard[] {
  const data = kept.session === undefined ? undefined : dataOf(kept.session);
  const lists = [read<CardsListed>(cardsFile('app')), read<CardsListed>(cardsFile('card'))]
    .filter((l) => l !== undefined && l.data === data) as CardsListed[];
  const here = kept.cardPlugins ?? [];
  return (lists.sort((a, b) => (b.seq ?? -1) - (a.seq ?? -1) || b.at - a.at)[0]?.cards ?? []).filter((c) => here.includes(c.plugin));
}

/** The folder the card `id` is switched to, none for all it lists: also once the folder is gone. */
export function folderShown(id: string, kept: AppKept): SwitchFolder | undefined {
  const turned = card(id)?.turned;
  return turned === undefined || turned.at < (kept.since?.[id] ?? 0) ? undefined : kept.switches?.[id]?.folders.find((f) => f.id === turned.to);
}

/** Whether the card `id` shows what is in a folder, by its path: the one it is switched to, and those in it unless it lists
 * only what is directly in folders; any, not switched. */
export function showing(id: string, kept: AppKept): (folder: string) => boolean {
  const path = folderShown(id, kept)?.path;
  const direct = kept.filters[id]?.direct === true;
  return (folder: string): boolean => path === undefined || folder === path || !direct && folder.startsWith(`${path}/`);
}

/** `list` with what is in the folders `has` lets through, and of the days, the `later` times of repeating tasks and what has `ended`
 * or not. How many more tasks there are is not known of it. */
function within(list: Listed, has: (folder: string) => boolean, later: boolean, ended: boolean): Listed {
  const agenda = list.agenda;
  return {
    chosen: list.chosen,
    data: list.data,
    seq: list.seq,
    at: list.at,
    tasks: list.tasks?.filter((t) => has(t.folder)),
    nextStart: list.nextStart,
    agenda: agenda === undefined ? undefined : {
      overdue: agenda.overdue.filter((e) => has(e.folder)),
      days: agenda.days.map((d): AgendaDay => ({
        date: d.date, tasks: d.tasks.filter((e) => has(e.folder) && (later || e.later !== true)), done: ended ? d.done?.filter((e) => has(e.folder)) : undefined,
      })),
      plugin_marks: agenda.plugin_marks,
    },
  };
}

/** The list the card `id` shows of the two processes': of the session's data, and of the filter it has should
 * one be, the one as of the later change, the later written of two as of the same; of the folder it is switched to, but for
 * what it is set not to show. */
export function listOf(id: string, kept: AppKept): Listed | undefined {
  const data = kept.session === undefined ? undefined : dataOf(kept.session);
  const chosen = kept.filters[id]?.chosen;
  const lists = [read<Listed>(listFile('app', id)), read<Listed>(listFile('card', id))]
    .filter((l) => l !== undefined && l.data === data) as Listed[];
  // Another filter chosen, it shows the one before until a list of this one comes.
  const of = lists.some((l) => l.chosen === chosen) ? lists.filter((l) => l.chosen === chosen) : lists;
  const list = of.sort((a, b) => (b.seq ?? -1) - (a.seq ?? -1) || b.at - a.at)[0] as Listed | undefined;
  const later = kept.later?.[id] ?? true;
  const ended = kept.titled?.[id] === false || (kept.ended?.[id] ?? true);
  return list === undefined || folderShown(id, kept) === undefined && later && ended ? list : within(list, showing(id, kept), later, ended);
}

const doneKey = (task: string, at?: Occurrence): string => at === undefined ? task : `${task} ${at.due} ${at.completions}`;

/** Whether the tasks done from a card hide `task`, at its time `at`, from a list as of the change `seq`. */
export function hidden(done: Record<string, number | null>, task: string, at: Occurrence | undefined, seq?: number): boolean {
  return [task, doneKey(task, at)].some((key) => {
    const by = done[key];
    return by === null || by !== undefined && (seq === undefined || seq < by);
  });
}

/** `done` with `task` at its time `at` hidden, done by the change `seq`, or by one not sent yet without it. */
export function hide(done: Record<string, number | null>, task: string, at: Occurrence | undefined, seq: number | null): Record<string, number | null> {
  const key = doneKey(task, at);
  const was = done[key];
  // The latest of its completions, should it be completed twice.
  done[key] = seq === null || was === undefined || was === null ? seq : Math.max(seq, was);
  return done;
}

/** `done` but those `gone` says. */
function without(done: Record<string, number | null>, gone: (key: string, by: number | null) => boolean): Record<string, number | null> {
  const kept: Record<string, number | null> = {};
  for (const key of Object.keys(done)) {
    if (!gone(key, done[key])) {
      kept[key] = done[key];
    }
  }
  return kept;
}

/** `done` with `task` at its time `at` shown again, the server having turned its completion down. */
export const unhide = (done: Record<string, number | null>, task: string, at: Occurrence | undefined): Record<string, number | null> =>
  without(done, (key) => key === doneKey(task, at));

/** `done` but those done by a change no later than `seq`: the lists are as of it. */
export const settle = (done: Record<string, number | null>, seq: number): Record<string, number | null> =>
  without(done, (key, by) => by !== null && by <= seq);

/** What the page writes with each day (`widgetDays` in `apps/web/src/mobile/widget-data.ts`), from `from` on, the day
 * the weeks start on, `monday` or `sunday`, and the hours the timeline shows, from one to another, if the user picked some. */
export interface Days {
  from: string;
  week_start: string;
  hours?: number[];
  days: DayLabel[];
  /** The tags marked on the month, in order. */
  marks?: string[];
}

/** A day's holiday, festival, solar term or lunar day (docs/design/repeat.md#节日和放假): `note` in the colour
 * of a festival; with the holiday's full `name` for screen readers; a day `off` or a made up `work` day. */
export interface DayLabel {
  text: string;
  note?: boolean;
  name?: string;
  holiday?: string;
}

export const writtenDays = (): Days | undefined => read<Days>('days');

/** The session the extension's fetch found ended, until the app signs in again: written by the extension. */
export interface Ended {
  token: string;
}

export const ended = (): Ended | undefined => read<Ended>('ended');
