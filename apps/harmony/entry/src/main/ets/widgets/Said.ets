import { resourceManager } from '@kit.LocalizationKit';
import server from 'libnexttodo_harmony.so';
import { AppKept, folderShown, Listed, Occurrence, writtenText } from './Kept';
import { languageOf } from './Say';

/** What the core says of a card's list by the clock here (crates/core/src/widgets.rs), the same rules on every phone: what is left to do is
 * to draw it. */

/** When a task is due, as it is written, and `short`, where there is little room, unless it says nothing then. */
export interface When {
  text: string;
  short?: string;
}

export interface SaidBadge {
  text: string;
  color: string;
}

/** What a row of a plugin's card opens, its page `page`, or the plugin. */
export interface OfCard {
  page?: string;
}

/** A task in a list, or a row of a plugin's `card`: its `circle` to `tick`, only to `view`, or `dashed`; of a card's row, `ticked` already or `none` too; what is said before when it is due, and, `late`, of one due later than
 * a task after it; its `tone` `overdue`, `today` or `later`. */
export interface SaidTask {
  id: string;
  title: string;
  path: string;
  folder?: string;
  occurrence?: Occurrence;
  step?: string;
  badges: SaidBadge[];
  mine: boolean;
  circle: string;
  ticked: boolean;
  faint: boolean;
  also?: string;
  due?: When;
  tone: string;
  late?: string;
  card?: OfCard;
}

export interface SaidGroup {
  title?: string;
  overdue: boolean;
  rows: SaidTask[];
}

/** A list, of a day called `title`, and how many `more` there are; or what it says with none. */
export interface SaidList {
  title?: string;
  groups: SaidGroup[];
  more: number;
  more_text?: string;
  nothing?: string;
  until?: string;
}

export interface SaidDot {
  path: string;
  mine: boolean;
  overdue: boolean;
}

export interface SaidDay {
  date: string;
  weekday: string;
  number: number;
  today: boolean;
  holiday?: string;
  dots: SaidDot[];
}

export interface SaidDays {
  days: SaidDay[];
  lists: Record<string, SaidList>;
  until: string;
}

/** What is drawn as one: a task, `id`, or several; its `state` `overdue`, `ready`, `waiting`, `later` or `done`. */
export interface SaidBlock {
  id?: string;
  text: string;
  path?: string;
  mine: boolean;
  state: string;
}

export interface SaidHour {
  text: string;
  now: boolean;
  hour?: number;
  cells: (SaidBlock | null)[];
}

export interface SaidHours {
  days: SaidDay[];
  rows: SaidHour[];
  until: string;
}

/** What is written with a day: in the colour of a `tag`, or a plugin's `color`, or else a festival's. */
export interface SaidNote {
  text: string;
  say: string;
  tag?: string;
  color?: string;
  festive: boolean;
}

/** `across`, a bar over its days where there is room for those. */
export interface SaidTitle extends SaidBlock {
  across: boolean;
}

/** A task over several days of a week, from its day `a` to `b`, in `lane`. */
export interface SaidBar extends SaidBlock {
  lane: number;
  a: number;
  b: number;
  starts: boolean;
  ends: boolean;
}

export interface SaidMonthDay {
  date: string;
  number: number;
  today: boolean;
  in_month: boolean;
  holiday?: string;
  note?: SaidNote;
  dots: SaidDot[];
  all?: SaidBlock;
  titles: SaidTitle[];
}

export interface SaidWeek {
  days: SaidMonthDay[];
  bars: SaidBar[];
}

export interface SaidMonth {
  title: string;
  weekdays: string[];
  weeks: SaidWeek[];
  lists: Record<string, SaidList>;
  overdue?: string;
  until: string;
}

/** The days the cards' data is to have. */
export interface Span {
  from: string;
  days: number;
}

/** What is asked: `Show` in crates/core/src/widgets.rs. */
export interface ShowDays {
  whole: boolean;
  by: number;
  days: number;
  lists: string[] | null;
}

export interface ShowHours {
  whole: boolean;
  by: number;
}

export interface ShowMonth {
  by: number;
  lists: string[] | null;
}

export interface Show {
  days?: ShowDays;
  hours?: ShowHours;
  month?: ShowMonth;
}

class Countdown {
  all: boolean = false;
  tags: string[] = [];
}

class Within {
  path: string;
  direct: boolean;

  constructor(path: string, direct: boolean) {
    this.path = path;
    this.direct = direct;
  }
}

/** A card's list as it was, with what was `done` from a card by then that it still has: a newer one, not shown yet, lets go of what it is as of. */
export interface Stilled {
  list: Listed;
  done: Record<string, number | null>;
}

/** A task ticked off and being completed in the session `token`, at its time `occurrence` should it repeat; with the `lists` of the cards, by
 * their ids, as they were, which they show meanwhile, for it to stay where it is whatever comes. `done`, it is gone from them, while others
 * are being completed still. Kept in the app's process, which completes it. */
export interface Ticked {
  occurrence?: Occurrence;
  token: string;
  lists: Map<string, Stilled>;
  done: boolean;
}

class TickedTask {
  task: string;
  occurrence?: Occurrence;

  constructor(task: string, occurrence?: Occurrence) {
    this.task = task;
    this.occurrence = occurrence;
  }
}

/** By which a task done from a card is known: itself, and the time of it should it repeat. */
export const doneKey = (task: string, at?: Occurrence): string => at === undefined ? task : `${task} ${at.due} ${at.completions}`;

const two = (n: number): string => `${n}`.padStart(2, '0');

/** `2026-11-20`, the day `t` is here; and the time, `18:05`. */
export const isoDay = (t: Date): string => `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}`;
export const isoTime = (t: Date): string => `${two(t.getHours())}:${two(t.getMinutes())}`;

/** `2026-12-03T00:00`, or `2026-11-16 20:05`, or a day alone as it begins, by the clock here. */
export function momentOf(at: string): Date {
  const date = at.slice(0, 10).split('-').map(Number);
  const time = at.length > 10 ? at.slice(11).split(':').map(Number) : [0, 0];
  return new Date(date[0], date[1] - 1, date[2], time[0], time[1]);
}

/** What is asked of a card's list, and of how to say it. */
class Ask {
  show: Show | string;
  today: string;
  time: string;
  language: string;
  countdown: Countdown = new Countdown();
  within?: Within;
  seq?: number;
  done: Record<string, number | null> = {};
  ticked: TickedTask[] = [];
  most: number;
  no_later: boolean = false;
  no_ended: boolean = false;

  constructor(show: Show | string, now: Date, language: string, most: number) {
    this.show = show;
    this.today = isoDay(now);
    this.time = isoTime(now);
    this.language = language;
    this.most = most;
  }
}

/** Asks the core of the lists of a card: what it `shows` of them at `now`, of each at most `most` tasks. */
export class Asking {
  private id: string;
  private kept: AppKept;
  private list: Listed | undefined;
  private done: Record<string, number | null>[];
  private now: Date;
  private language: string;
  private ticking: [string, Ticked][];

  /** Of the card `id`, its list `list`, as it was while tasks `ticking` are completed. */
  constructor(id: string, kept: AppKept, list: Listed | undefined, say: resourceManager.ResourceManager, now: Date, ticking: Map<string, Ticked>) {
    this.id = id;
    this.kept = kept;
    this.now = now;
    this.language = languageOf(say);
    this.ticking = Array.from(ticking.entries()).filter((e) => e[1].token === kept.session?.token && e[1].lists.has(id));
    const still = this.ticking.length > 0 ? this.ticking[0][1].lists.get(id) : undefined;
    this.list = still?.list ?? list;
    this.done = still === undefined ? [kept.done] : [still.done, kept.done];
  }

  says<T>(show: Show | string, most: number): T {
    const kept = this.kept;
    const ask = new Ask(show, this.now, this.language, most);
    if (kept.look.due === 'follow') {
      ask.countdown.all = kept.countdown;
      ask.countdown.tags = kept.countdownTags ?? [];
    } else {
      ask.countdown.all = kept.look.due === 'countdown';
    }
    const folder = folderShown(this.id, kept);
    ask.within = folder === undefined ? undefined : new Within(folder.path, kept.filters[this.id]?.direct === true);
    ask.seq = this.list?.seq;
    for (const done of this.done) {
      for (const key of Object.keys(done)) {
        ask.done[key] = done[key];
      }
    }
    for (const t of this.ticking) {
      if (t[1].done) {
        ask.done[doneKey(t[0], t[1].occurrence)] = null;
      } else {
        ask.ticked.push(new TickedTask(t[0], t[1].occurrence));
      }
    }
    ask.no_later = kept.later?.[this.id] === false;
    ask.no_ended = kept.titled?.[this.id] !== false && kept.ended?.[this.id] === false;
    return JSON.parse(server.says(JSON.stringify(ask), this.list?.list ?? '{"tasks":[],"overdue":[],"days":[]}', writtenText() ?? null)) as T;
  }
}

/** The days of the agenda the cards keep: from the first of last month's six weeks to the last of the month
 * after next's, which the “月历” card turns through, as the app's `agendaSpan`. */
export const span = (now: Date): Span => JSON.parse(server.says(JSON.stringify(new Ask('span', now, 'zh', 0)), '{}', writtenText() ?? null)) as Span;
