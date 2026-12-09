import { resourceManager } from '@kit.LocalizationKit';
import { dated, MOST, sameTime, titled } from './AgendaList';
import { Colors } from './Colors';
import { day, isoDay, label, midnight, overdue, upperFirst } from './Due';
import { countdown, folderName, scaleOf, signedIn, titleOf, toneOf } from './Frame';
import { AppKept, Card, Completing, Entry, listOf, occurrence, writtenDays } from './Kept';
import { PlacedEntry, same, Ticked } from './NextList';
import { languageOf } from './Say';
import { CardView, Circle, DayGroup, DayTone, DueRow, DueTone, Mark, WeekDay } from './View';

/** The “一周” card (docs/android/widgets.md#一周, docs/harmonyos.md#小组件): seven days to pick one of, and
 * what is due on it, to tick off. Which day is picked the card page keeps. */

/** What the card lists: what is overdue, and what is due each day from today. */
interface Lists {
  overdue: Entry[];
  due: Map<string, Entry[]>;
}

/** The tasks ticked off in the session and being completed, where they were in the card `id`'s lists. */
function placedIn(id: string, kept: AppKept, ticking: Map<string, Ticked>): PlacedEntry[] {
  return Array.from(ticking.values()).filter((t) => t.token === kept.session?.token && t.entries.has(id))
    .map((t) => t.entries.get(id) as PlacedEntry).sort((a, b) => a.index - b.index);
}

/** What the card `id` lists at `now`: the tasks ticked off stay where they were, whatever lists come
 * meanwhile, as on the “接下来” card. */
function lists(id: string, kept: AppKept, now: Date, ticking: Map<string, Ticked>): Lists {
  const today = isoDay(now);
  const placed = placedIn(id, kept, ticking);
  const all = dated(kept, listOf(id, kept), today, placed.map((p) => p.entry));
  const listed = all.flatMap((d) => d.entries);
  const overdue = all[0].entries;
  const due = new Map<string, Entry[]>();
  all.slice(1).forEach((d) => due.set(d.date as string, d.entries));
  for (const p of placed.filter((p) => !listed.some((e) => sameTime(e, p.entry)))) {
    const into = p.entry.due.date < today ? overdue : due.get(p.entry.due.date) ?? [];
    into.splice(Math.min(p.index, into.length), 0, p.entry);
    if (p.entry.due.date >= today) {
      due.set(p.entry.due.date, into);
    }
  }
  return { overdue: overdue, due: due };
}

/** Where `c` is in the card `id`'s lists, the time due now of its task: with what is overdue, or due on
 * its day. */
export function placeOf(id: string, kept: AppKept, now: Date, ticking: Map<string, Ticked>, c: Completing): PlacedEntry | undefined {
  const l = lists(id, kept, now, ticking);
  for (const list of [l.overdue, ...Array.from(l.due.values())]) {
    const index = list.findIndex((e) => e.id === c.task && e.later !== true && same(occurrence(e.due, e.completions), c.occurrence));
    if (index >= 0) {
      return { index: index, entry: list[index] };
    }
  }
  return undefined;
}

/** The days of the week from Sunday, named as short as still tells them apart: the narrow names in Chinese,
 * `五`; in English, where two are `T`, the short ones, `Fri`. */
function weekdays(language: string): string[] {
  // 2026-11-01 is a Sunday.
  const names = (style: 'narrow' | 'short'): string[] => [0, 1, 2, 3, 4, 5, 6]
    .map((i) => new Intl.DateTimeFormat(language, { weekday: style }).format(new Date(2026, 10, 1 + i)));
  const narrow = names('narrow');
  return new Set(narrow).size === 7 ? narrow : names('short');
}

/** What the card `id`, of `card`, shows at `now`. */
export function weekView(id: string, card: Card, kept: AppKept, say: resourceManager.ResourceManager, now: Date,
  ticking: Map<string, Ticked>, told?: string): CardView {
  const look = kept.look;
  const shows = signedIn(kept);
  const today = isoDay(now);
  const written = writtenDays();
  const sunday = written?.week_start === 'sunday';
  const first = look.week === 'week' ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() - (sunday ? 0 : 1) + 7) % 7) :
    midnight(now);
  const dates = [0, 1, 2, 3, 4, 5, 6].map((i) => isoDay(new Date(first.getFullYear(), first.getMonth(), first.getDate() + i)));
  const none: Lists = { overdue: [], due: new Map<string, Entry[]>() };
  const l = shows ? lists(id, kept, now, ticking) : none;
  const ticked = Array.from(ticking.entries()).filter((e) => e[1].token === kept.session?.token);
  const counting = countdown(kept);
  const language = languageOf(say);
  const names = weekdays(language);
  const light = new Colors(look, kept.colors, false);
  const dark = new Colors(look, kept.colors, true);
  const colorsOf = (e: Entry, isDark: boolean): Colors => new Colors(look, kept.colors, isDark, e.mine === false);
  // Past days list what was due then and is open still, which the overdue has.
  const dueOn = (date: string): Entry[] => date < today ? l.overdue.filter((e) => e.due.date === date) : l.due.get(date) ?? [];
  const mark = (e: Entry, isDark: boolean, dashed: boolean): Mark => {
    const colors = colorsOf(e, isDark);
    return { mark: dashed ? colors.rail : colors.mark(e.folder), onMark: colors.onMark(e.folder) };
  };
  const row = (e: Entry, on: string, oneLine: boolean): DueRow => {
    const at = occurrence(e.due, e.completions);
    const todo = e.status === 'ready' && e.later !== true;
    const circle: Circle = {
      dashed: !todo,
      ticked: ticked.some((t) => t[0] === e.id && e.later !== true && same(t[1].at, at)),
      complete: todo && e.editable !== false ? JSON.stringify(new Completing(e.id, e.title, at)) : undefined,
      light: mark(e, false, !todo),
      dark: mark(e, true, !todo),
    };
    const tone = (isDark: boolean): DueTone => {
      const colors = colorsOf(e, isDark);
      // A later time is due when the one now is done: it is late only by that one, which is not its own.
      return { text: colors.text, secondary: colors.secondary, time: e.later !== true && overdue(e.due, now) ? colors.overdue : colors.secondary };
    };
    return {
      task: e.id,
      title: e.title,
      later: e.later === true ? say.getStringSync($r('app.string.a_later_time').id) : undefined,
      // Overdue from a day before the one it is listed on, it says which.
      time: e.later !== true && e.due.date < on ? upperFirst(label(e.due, now, counting, say, language)) : e.due.time,
      folder: oneLine || e.folder === '/' ? undefined : folderName(e.folder),
      circle: circle,
      light: tone(false),
      dark: tone(true),
    };
  };
  const dayTone = (date: string, holiday: string | undefined, colors: Colors, isDark: boolean): DayTone => ({
    dots: dueOn(date).slice(0, 3).map((e) => e.later !== true && overdue(e.due, now) ? colorsOf(e, isDark).overdue : colorsOf(e, isDark).mark(e.folder)),
    holiday: holiday === undefined ? undefined : colors.holiday(holiday === 'off', false),
    picked: holiday === undefined ? undefined : colors.holiday(holiday === 'off', true),
  });
  const weekDay = (date: string): WeekDay => {
    const late = date === today ? l.overdue : [];
    const entries = [...late, ...dueOn(date)];
    const shown = entries.slice(0, MOST);
    // The grey circle of what waits, or of a later time, tells no folder.
    const told = shown.every((e) => e.folder === '/' || e.status === 'ready' && e.later !== true) && light.byFolder(shown.map((e) => e.folder));
    const oneLine = look.folders === 'show' ? false : look.folders === 'hide' ? true : told;
    const groups: DayGroup[] = [];
    if (shown.length > 0 && late.length > 0) {
      groups.push({ title: titled(undefined, now, say, language), overdue: true, rows: shown.slice(0, late.length).map((e) => row(e, date, oneLine)) });
    }
    if (shown.length > late.length) {
      groups.push({ title: titled(date, now, say, language), overdue: false, rows: shown.slice(late.length).map((e) => row(e, date, oneLine)) });
    }
    const index = written === undefined ? -1 : Math.round((day(date).getTime() - day(written.from).getTime()) / 86_400_000);
    const holiday = index >= 0 && written !== undefined && index < written.days.length ? written.days[index].holiday : undefined;
    return {
      date: date,
      weekday: date === today ? say.getStringSync($r('app.string.today_in_week').id) : names[day(date).getDay()],
      number: `${day(date).getDate()}`,
      holiday: holiday === undefined ? undefined : say.getStringSync(holiday === 'off' ? $r('app.string.day_off_mark').id : $r('app.string.workday_mark').id),
      groups: groups,
      oneLine: oneLine,
      title: titled(date, now, say, language),
      note: entries.length > 0 ? undefined : say.getStringSync(date < today ? $r('app.string.nothing_open_on_day').id : $r('app.string.nothing_due_on_day').id),
      more: entries.length > MOST ? say.getPluralStringValueSync($r('app.plural.more').id, entries.length - MOST) : undefined,
      light: dayTone(date, holiday, light, false),
      dark: dayTone(date, holiday, dark, true),
    };
  };
  return {
    kind: 'week',
    light: toneOf(light),
    dark: toneOf(dark),
    title: titleOf(id, card, kept, $r('app.string.widget_week'), say),
    refresh: look.refresh,
    add: look.add,
    opens: 'nexttodo://calendar',
    scale: scaleOf(look),
    oneLine: false,
    narrow: false,
    note: shows ? undefined : say.getStringSync($r('app.string.open_to_sign_in').id),
    week: shows ? { days: dates.map(weekDay), today: today } : undefined,
    told: told,
  };
}
