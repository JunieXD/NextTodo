import { formInfo } from '@kit.FormKit';
import { resourceManager } from '@kit.LocalizationKit';
import { Colors } from './Colors';
import { badgeViews, foldersOf, low, scaleOf, signedIn, titleOf, toneOf } from './Frame';
import { AppKept, Card, Chosen, Completing, folderShown, Listed, listOf, MOST_LISTED } from './Kept';
import { Asking, isoDay, momentOf, SaidBar, SaidBlock, SaidDay, SaidDays, SaidDot, SaidHours, SaidList, SaidMonth, SaidMonthDay, SaidTask, SaidWeek, Ticked } from './Said';
import { badgesTaken, DAYS_HIGH, headerHeight, laid, ListRow, titleLines, titleRow } from './Titles';
import { AcrossBar, Bar, Block, BlockTone, CardView, DayGroup, DayHead, DayList, DayLists, DayTone, IndexedGroup, IndexedList, MonthDay, MonthPage, MonthTone, MonthWeek, RowTone, TaskRow, TimeRow } from './View';

/** What the cards with a list show (docs/android/widgets.md, docs/harmonyos.md#小组件): “接下来”, “日程”, “一周”, “时间轴” and “月历”, of what the core says of
 * it (`Asking`), laid out for the card. */

/** What a card shows, and when that comes to be otherwise. */
export interface Shown {
  view: CardView;
  until?: Date;
}

/** What drawing a card takes. */
export class Drawing {
  id: string;
  card: Card;
  kept: AppKept;
  say: resourceManager.ResourceManager;
  now: Date;
  told?: string;
  list?: Listed;
  asking: Asking;
  light: Colors;
  dark: Colors;

  constructor(id: string, card: Card, kept: AppKept, say: resourceManager.ResourceManager, now: Date, ticking: Map<string, Ticked>, told?: string) {
    this.id = id;
    this.card = card;
    this.kept = kept;
    this.say = say;
    this.now = now;
    this.told = told;
    this.list = signedIn(kept) ? listOf(id, kept) : undefined;
    // With titles, one being completed is not kept among those due on the month: it may have come as ended meanwhile.
    const titled = card.kind === 'month' && (kept.titled?.[id] ?? true);
    this.asking = new Asking(id, kept, this.list, say, now, titled || !signedIn(kept) ? new Map<string, Ticked>() : ticking);
    this.light = new Colors(kept.look, kept.colors, false);
    this.dark = new Colors(kept.look, kept.colors, true);
  }

  /** What is someone else's fainter. */
  colors(dark: boolean, mine: boolean): Colors {
    return mine ? (dark ? this.dark : this.light) : new Colors(this.kept.look, this.kept.colors, dark, true);
  }

  word(r: Resource): string {
    return this.say.getStringSync(r.id);
  }

  /** What every card with a list has alike. */
  frame(name: Resource | undefined, add: boolean, opens: string): CardView {
    const look = this.kept.look;
    return {
      kind: this.card.kind,
      light: toneOf(this.light),
      dark: toneOf(this.dark),
      title: name === undefined ? undefined : titleOf(this.id, this.card, this.kept, name, this.say),
      folders: name === undefined ? undefined : foldersOf(this.id, this.card, this.kept, this.say),
      refresh: look.refresh && !low(this.card),
      add: add && look.add && !low(this.card),
      opens: opens,
      scale: scaleOf(look),
      note: signedIn(this.kept) ? undefined : this.word($r('app.string.open_to_sign_in')),
      told: this.told,
    };
  }
}

/** What a card's list is like, as on Android: with `circles`, which tick its tasks off; when one is due is said `under` its title, with its folder, where tasks
 * take two lines. */
interface Style {
  circles: boolean;
  under: boolean;
}

const NEXT: Style = { circles: true, under: true };
const AGENDA: Style = { circles: false, under: false };
const DAY: Style = { circles: true, under: false };

/** What a tap on `t` opens: the task, or a row of a card of `plugin`. */
function opensOf(t: SaidTask, plugin: string | undefined): string {
  if (t.card === undefined) {
    return `nexttodo://task/${t.id}`;
  }
  return `nexttodo://plugin/${plugin}` + (t.card.page === undefined ? '' : `?page=${encodeURIComponent(t.card.page)}&item=${encodeURIComponent(t.id)}`);
}

/** The rows of `list` on the card of `d`, `over` them so much of its height. A task takes a line on one as `low`, or where its circle's colour tells its folder.
 * Of a plugin's card, that is the `plugin`'s. */
function groupsOf(d: Drawing, list: SaidList, style: Style, lowCard: boolean, over: number, plugin?: string): DayGroup[] {
  const look = d.kept.look;
  const scale = scaleOf(look);
  const tasks = list.groups.flatMap((g) => g.rows);
  // The grey circle of what can't be done now tells no folder; nor has a card's row one.
  const told = style.circles && tasks.every((t) => t.card === undefined) && tasks.every((t) => t.path === '/' || t.circle !== 'dashed') && d.light.byFolder(tasks.map((t) => t.path));
  const oneLine = look.folders === 'show' ? false : look.folders === 'hide' ? true : lowCard || told;
  const tone = (t: SaidTask, dark: boolean): RowTone => {
    const c = d.colors(dark, t.mine);
    return {
      title: t.ticked ? c.done : t.faint ? c.secondary : c.text,
      secondary: c.secondary,
      due: t.tone === 'overdue' ? c.overdue : t.tone === 'today' ? c.today : c.secondary,
      late: c.today,
      mark: t.circle === 'dashed' ? c.rail : c.mark(t.path),
      onMark: c.onMark(t.path),
    };
  };
  const row = (t: SaidTask): TaskRow => {
    const badges = badgeViews(t.badges, look, d.kept.colors);
    const way = laid(t, badgesTaken(badges, scale), d.card, oneLine, style.circles, style.under, scale);
    return {
      task: t.id,
      title: t.title,
      lines: 1,
      high: way.high,
      wide: way.wide,
      opens: opensOf(t, plugin),
      circle: style.circles,
      bare: t.circle === 'none',
      dashed: t.circle === 'dashed',
      filled: t.ticked || t.circle === 'ticked',
      ticked: t.ticked,
      // A card's row is the plugin's to turn, and no page runs here to ask it: the circle opens it, as the rest.
      complete: style.circles && t.circle === 'tick' && t.card === undefined ? JSON.stringify(new Completing(t.id, t.title, t.occurrence)) : undefined,
      step: way.step ? t.step : undefined,
      badges: badges.slice(0, way.badges),
      beside: way.beside,
      folder: oneLine ? undefined : t.folder,
      under: way.under,
      late: way.warns ? t.late : undefined,
      light: tone(t, false),
      dark: tone(t, true),
    };
  };
  const groups = list.groups.map((g): DayGroup => ({ title: g.title, overdue: g.overdue, rows: g.rows.map(row) }));
  if (list.more === 0) {
    // Their titles on two lines, should there be room for that.
    const rows = groups.flatMap((g): ListRow[] => [...(g.title === undefined ? [] : [titleRow(scale)]), ...g.rows.map((r): ListRow => ({ high: r.high + 1, title: r.title, wide: r.wide }))]);
    const lines = titleLines(rows, d.card, scale, over);
    let at = 0;
    for (const g of groups) {
      at += g.title === undefined ? 0 : 1;
      for (const r of g.rows) {
        r.high += (lines[at] - 1) * 20 * scale;
        r.lines = lines[at];
        at++;
      }
    }
  }
  return groups;
}

/** The “接下来” card: what can be done now, or is on a page. */
function next(d: Drawing): Shown {
  const filter = d.kept.filters[d.id];
  const page = filter?.page;
  const into = folderShown(d.id, d.kept)?.id ?? d.kept.switches?.[d.id]?.into;
  const view = d.frame($r('app.string.widget_next'), page?.adds !== false, page === undefined ? 'nexttodo://home' :
    page.name === undefined ? `nexttodo://page/settings/widget?widget=${d.id}` : page.plugin !== undefined ? `nexttodo://plugin/${page.plugin}` : `nexttodo://page/filters/${page.id}`);
  view.adds = 'nexttodo://page/' + (page !== undefined ? `filters/${page.id}` : into !== undefined ? `folders/${into}` : '') + '?add';
  const list = d.asking.says<SaidList>('next', MOST_LISTED);
  if (view.note === undefined && list.groups.length === 0 && list.more === 0) {
    view.note = d.word(nothing(filter));
  }
  if (view.note === undefined) {
    view.groups = groupsOf(d, list, NEXT, d.card.dimension !== formInfo.FormDimension.Dimension_4_4, headerHeight(view.title, view.refresh || view.add), page?.plugin);
    view.more = list.more_text;
  }
  const times = list.until === undefined ? [] : [momentOf(list.until)];
  if (filter?.within !== undefined || filter?.due === 'tomorrow' || page !== undefined) {
    // It lists some days only, as a page may, which the next day's come into.
    times.push(new Date(d.now.getFullYear(), d.now.getMonth(), d.now.getDate() + 1));
  }
  return { view: view, until: first(d, times) };
}

/** What a card says with nothing to list, by the page it shows, or when `filter` has its tasks due. */
function nothing(filter: Chosen | undefined): Resource {
  if (filter?.page !== undefined) {
    return filter.page.name !== undefined ? $r('app.string.nothing_picked') : filter.page.plugin === undefined ? $r('app.string.page_gone') : $r('app.string.card_gone');
  }
  if (filter?.undated) {
    return $r('app.string.nothing_picked');
  }
  if (filter?.due === 'tomorrow') {
    return $r('app.string.nothing_due_tomorrow');
  }
  if (filter?.due === 'none') {
    return $r('app.string.nothing_undated');
  }
  if (filter?.within === undefined) {
    return $r('app.string.nothing_ready');
  }
  return filter.within === 0 ? $r('app.string.nothing_due_today') :
    filter.within === 7 ? $r('app.string.nothing_due_in_week') : $r('app.string.nothing_picked');
}

/** The first of `times` to come, or when the next task starts, which can be done from then. */
function first(d: Drawing, times: Date[], starts: boolean = true): Date | undefined {
  const start = starts ? d.list?.nextStart : undefined;
  return [...times, ...(start === undefined ? [] : [momentOf(start)])].filter((t) => t.getTime() > d.now.getTime()).sort((a, b) => a.getTime() - b.getTime())[0];
}

/** The “日程” card: what is overdue, and due each of the next days. */
function agenda(d: Drawing): Shown {
  const view = d.frame($r('app.string.widget_agenda'), false, 'nexttodo://calendar');
  const list = d.asking.says<SaidList>('agenda', MOST_LISTED);
  view.note = view.note ?? list.nothing;
  if (view.note === undefined) {
    view.groups = groupsOf(d, list, AGENDA, d.card.dimension !== formInfo.FormDimension.Dimension_4_4, headerHeight(view.title, view.refresh));
    view.more = list.more_text;
  }
  return { view: view, until: first(d, [momentOf(list.until ?? '')], false) };
}

/** The weeks the arrows turn through, from this one, as on Android: the data has them all. With no header to turn them, this one alone. */
const weeksOf = (d: Drawing): number[] => d.kept.look.title ? [-4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8] : [0];

const whole = (d: Drawing): boolean => d.kept.look.week === 'week';

function headOf(d: Drawing, day: SaidDay, dots: boolean): DayHead {
  const tone = (dark: boolean): DayTone => {
    const c = d.colors(dark, true);
    const holiday = day.holiday;
    return {
      dots: dots ? dotsOf(d, day.dots, dark) : [],
      holiday: holiday === undefined ? undefined : c.holiday(holiday === 'off', false),
      picked: holiday === undefined ? undefined : c.holiday(holiday === 'off', true),
    };
  };
  return { date: day.date, weekday: day.weekday, number: `${day.number}`, holiday: holidayOf(d, day.holiday), light: tone(false), dark: tone(true) };
}

const dotsOf = (d: Drawing, dots: SaidDot[], dark: boolean): string[] =>
  dots.map((dot) => dot.overdue ? d.colors(dark, dot.mine).overdue : d.colors(dark, dot.mine).mark(dot.path));

const holidayOf = (d: Drawing, holiday?: string): string | undefined =>
  holiday === undefined ? undefined : d.word(holiday === 'off' ? $r('app.string.day_off_mark') : $r('app.string.workday_mark'));

/** What the days list when picked, `over` it so much of the card's height: each row once. A later time of a repeating task is the same on each of its days, and
 * there are some hundred days. */
function listsOf(d: Drawing, lists: Record<string, SaidList>, lowCard: boolean, over: number): DayLists {
  const rows: TaskRow[] = [];
  const at = new Map<string, number>();
  const index = (row: TaskRow): number => {
    const key = JSON.stringify(row);
    if (!at.has(key)) {
      at.set(key, rows.length);
      rows.push(row);
    }
    return at.get(key) as number;
  };
  const days: Record<string, IndexedList> = {};
  for (const date of Object.keys(lists)) {
    const list = lists[date];
    days[date] = {
      groups: groupsOf(d, list, DAY, lowCard, over).map((g): IndexedGroup => ({ title: g.title, overdue: g.overdue, rows: g.rows.map(index) })),
      title: list.title ?? '', note: list.nothing, more: list.more_text,
    };
  }
  return { rows: rows, days: days };
}

/** How many characters the lists of all the weeks come to at most, handed over at once to turn to without asking: the system takes
 * 10 MB, and one may be three bytes. */
const MOST_HANDED = 3_000_000;

/** The “一周” card: seven days to pick one of, and what is due on it, to tick off. Which week it shows, and which day is picked, the card page keeps. */
function week(d: Drawing): Shown {
  const view = d.frame($r('app.string.widget_week'), true, 'nexttodo://calendar');
  const weeks = weeksOf(d);
  const over = headerHeight(view.title, view.refresh || view.add) + DAYS_HIGH * view.scale;
  const ask = (most: number): SaidDays => d.asking.says<SaidDays>({ days: { whole: whole(d), by: weeks[0], days: 7 * weeks.length, lists: null } }, most);
  let said = ask(MOST_LISTED);
  let lists = listsOf(d, said.lists, false, over);
  for (let most = MOST_LISTED / 2; most >= 1 && JSON.stringify(lists).length > MOST_HANDED; most = Math.floor(most / 2)) {
    said = ask(most);
    lists = listsOf(d, said.lists, false, over);
  }
  if (view.note === undefined) {
    view.week = { weeks: weeks.map((_, w) => said.days.slice(7 * w, 7 * w + 7).map((day) => headOf(d, day, true))), at: weeks.indexOf(0), today: isoDay(d.now), lists: lists };
  }
  return { view: view, until: first(d, [momentOf(said.until)]) };
}

/** The “时间轴” card: the seven days of the “一周” card side by side, what is due on them by the hour. */
function timeline(d: Drawing): Shown {
  const today = isoDay(d.now);
  const view = d.frame($r('app.string.widget_timeline'), true, `nexttodo://calendar/time/${today}`);
  const weeks = weeksOf(d);
  const said = weeks.map((by) => d.asking.says<SaidHours>({ hours: { whole: whole(d), by: by } }, MOST_LISTED));
  const month = new Intl.DateTimeFormat(d.word($r('app.string.language')), { month: 'short' });
  if (view.note === undefined) {
    // No day is picked, nor dotted: the grid shows all of a week's.
    view.timeline = {
      weeks: said.map((s) => s.days.map((day) => headOf(d, day, false))), at: weeks.indexOf(0), today: today,
      rows: said.map((s) => s.rows.map((r): TimeRow => ({
        label: r.text, hour: r.hour === undefined ? undefined : `${r.hour}`.padStart(2, '0') + ':00', now: r.now, cells: r.cells.map((b) => b === null ? null : blockOf(d, b, r.hour === undefined ? 1 : 2)),
      }))),
      months: said.map((s, i) => weeks[i] === 0 ? '' : month.format(momentOf(s.days[0].date))),
    };
  }
  return { view: view, until: first(d, [momentOf(said[weeks.indexOf(0)].until)]) };
}

/** How a block is drawn: of a task in its folder's colours, or of several by what is in them alone; a later time's `later` is its ground. */
function blockTone(d: Drawing, b: SaidBlock, dark: boolean, later: (c: Colors) => string): BlockTone {
  const c = d.colors(dark, b.mine);
  if (b.state === 'done') {
    return { ground: c.ended(b.path), text: c.secondary };
  } else if (b.state === 'later') {
    return { ground: later(c), text: c.later(b.path) };
  }
  const tones = b.state === 'overdue' ? c.late(b.path) : b.state === 'ready' ? c.ready(b.path) : c.waiting(b.path);
  return { ground: tones[0], text: tones[1] };
}

/** A block of the time grid, `lines` at most: a ring for a later time. */
const blockOf = (d: Drawing, b: SaidBlock, lines: number): Block => ({
  text: b.text, bold: b.id === undefined, lines: lines, task: b.id, outline: b.state === 'later',
  light: blockTone(d, b, false, (c) => c.rail), dark: blockTone(d, b, true, (c) => c.rail),
});

/** A title on a day of the month, or how many, on the ground of what it is, as the time grid's blocks: faint for a later time. */
const barOf = (d: Drawing, b: SaidBlock): Bar => ({
  text: b.text, done: b.state === 'done', light: blockTone(d, b, false, (c) => c.divider), dark: blockTone(d, b, true, (c) => c.divider),
});

/** The months the arrows of the “月历” card turn through, from this one. */
const MONTHS = [-1, 0, 1, 2];

/** As the card page draws them: the header, lower than the other cards' to leave the weeks the height; with
 * no title, the other cards', or just a gap with no buttons either; the weekdays' row; below the weeks; above
 * a day's number. */
const HEAD = 38;
const PLAIN_HEAD = 36;
const NO_HEAD = 10;
const WEEKDAYS = 14;
const BOTTOM = 4;
const CELL_TOP = 2;

/** Without titles, as on Android: a day's note and dots under its number, with what is under those; the least the list
 * under the month has, the day and two tasks; and the most tasks in it. */
const NOTE = 11;
const DOTS = 11;
const LIST_LEAST = 96;
const LISTED = 20;

/** The lines of a day at most, its number's line apart, as on Android. */
const MOST_LINES = 9;

/** The “月历” card: the month's weeks and the titles of what is due on their days, done ones struck, or a dot each and what is due on the day picked under
 * them. Which month it shows, and which day is picked, the card page keeps. */
function month(d: Drawing): Shown {
  const titled = d.kept.titled?.[d.id] ?? true;
  const view = d.frame(undefined, true, `nexttodo://calendar/month/${isoDay(d.now)}`);
  const months = d.kept.look.title ? MONTHS : [0];
  const said = months.map((by) => d.asking.says<SaidMonth>({ month: { by: by, lists: titled ? [] : null } }, LISTED));
  const now = said[months.indexOf(0)];
  if (view.note === undefined) {
    const lists: Record<string, SaidList> = {};
    for (const s of said) {
      for (const date of Object.keys(s.lists)) {
        lists[date] = s.lists[date];
      }
    }
    view.month = {
      months: said.map((s) => pageOf(d, s, titled)), at: months.indexOf(0), today: isoDay(d.now), weekdays: now.weekdays, overdue: now.overdue,
      lists: titled ? undefined : listsOf(d, lists, false, d.card.height),
    };
  }
  return { view: view, until: first(d, [momentOf(now.until)]) };
}

function pageOf(d: Drawing, said: SaidMonth, titled: boolean): MonthPage {
  const look = d.kept.look;
  const scale = scaleOf(look);
  const weeks = said.weeks.length;
  const high = d.card.height - (look.title ? HEAD : look.refresh || look.add ? PLAIN_HEAD : NO_HEAD) - WEEKDAYS * scale - BOTTOM;
  // A day's number takes a line of 12 large text; a title one of 10, and a little.
  const room = high / weeks - 16 * scale - CELL_TOP - 1;
  const lane = 14 * scale + 2;
  const lines = titled ? Math.max(0, Math.min(MOST_LINES, Math.floor(room / lane))) : 0;
  // Without titles, the list has what the weeks leave it, which have less written on their days for it.
  const least = CELL_TOP + 16 * scale + DOTS;
  const row = Math.min(least + NOTE * scale, Math.max(least, (high - LIST_LEAST * scale) / weeks));
  const noted = titled || row >= least + NOTE * scale;
  const days = said.weeks.flatMap((w) => w.days);
  return {
    title: said.title, first: days.find((day) => day.in_month)?.date ?? '', number: 16 * scale, lane: lane, row: titled ? undefined : row,
    weeks: said.weeks.map((w) => weekOf(d, w, lines, noted, lines === 0 && (!titled || room >= 7))),
  };
}

/** A week in so many `lines` a day: its tasks over several days as bars, a lane a line, under a day's number; none where a day has room for a line only, as the
 * app's, which would say “+1” on each day instead. */
function weekOf(d: Drawing, week: SaidWeek, lines: number, noted: boolean, dots: boolean): MonthWeek {
  const bars = lines > 1 ? week.bars : [];
  return {
    days: week.days.map((day, i) => dayOf(d, day, bars.filter((b) => b.a <= i && i <= b.b), lines, noted, dots)),
    across: bars.filter((b) => b.lane < lines - 1).map((b: SaidBar): AcrossBar => ({ lane: b.lane, a: b.a, b: b.b, starts: b.starts, ends: b.ends, bar: barOf(d, b) })),
  };
}

function dayOf(d: Drawing, day: SaidMonthDay, over: SaidBar[], lines: number, noted: boolean, dots: boolean): MonthDay {
  const kept = Math.max(0, ...over.filter((b) => b.lane < lines - 1).map((b) => b.lane + 1));
  const hidden = over.filter((b) => b.lane >= lines - 1).length;
  const titles = day.titles.filter((t) => lines <= 1 || !t.across);
  let bars: SaidBlock[] = [];
  let more = 0;
  if (lines === 1 && day.all !== undefined) {
    bars = [day.all];
  } else if (lines > 0) {
    // The last line says how many more there are, those across it not drawn too.
    const left = lines - kept;
    bars = titles.slice(0, hidden === 0 && titles.length <= left ? titles.length : Math.max(0, left - 1));
    more = titles.length - bars.length + hidden;
  }
  const note = day.note;
  const tone = (dark: boolean): MonthTone => {
    const c = d.colors(dark, true);
    return {
      number: day.in_month ? c.text : c.done,
      text: !day.in_month ? c.done : note?.tag !== undefined ? c.tag(note.tag) : note?.color !== undefined ? c.badge(note.color) : note?.festive ? c.primary : c.secondary,
      holiday: day.holiday === undefined ? undefined : c.holiday(day.holiday === 'off', false, !day.in_month),
      dots: dots ? dotsOf(d, day.dots, dark) : [],
    };
  };
  return {
    date: day.date, number: `${day.number}`, inMonth: day.in_month, text: noted ? note?.text : undefined, holiday: holidayOf(d, day.holiday), lanes: kept,
    bars: bars.map((b) => barOf(d, b)), more: more > 0 ? `+${more}` : undefined, light: tone(false), dark: tone(true),
  };
}

/** What the card of `d` shows. */
export const shownOf = (d: Drawing): Shown => d.card.kind === 'next' ? next(d) : d.card.kind === 'week' ? week(d) : d.card.kind === 'timeline' ? timeline(d) :
  d.card.kind === 'month' ? month(d) : agenda(d);
