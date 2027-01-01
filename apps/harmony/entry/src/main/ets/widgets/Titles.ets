import { display } from '@kit.ArkUI';
import { narrow } from './Frame';
import { Card } from './Kept';
import { SaidTask } from './Said';
import { BadgeView } from './View';

/** How far a card's content keeps from its sides, and where a title starts after a circle, as `Card.ets` draws them. */
const EDGE = 14;
const CIRCLE = 36;

/** A line of a title, and of what is smaller beside or under it. */
const TITLE_LINE = 20;
const SMALL_LINE = 16;

/** A row of a card's list as it is laid out: `high` with its title on one line, for which there is `wide`; none, of a
 * day's name say. */
export interface ListRow {
  high: number;
  title?: string;
  wide: number;
}

/** How high the header is, as `Card.ets` draws it. */
export const headerHeight = (title: string | undefined, buttons: boolean): number => title !== undefined ? 46 : buttons ? 36 : 10;

/** About how wide `text` is, `size` large: what works a card out can't measure it. */
function wide(text: string | undefined, size: number): number {
  let ems = 0;
  for (const c of text ?? '') {
    ems += c.codePointAt(0)! >= 0x2E80 ? 1 : 0.56;
  }
  return ems * size;
}

/** What a text beside the title takes of its line, `space` before it. */
const taken = (text: string | undefined, space: number, scale: number): number => text === undefined || text === '' ? 0 : space + wide(text, 12 * scale);

/** What each of `badges` takes. */
export const badgesTaken = (badges: BadgeView[], scale: number): number[] => badges.map((b) => taken(b.text, 6 + 12 * scale, scale));

/** How wide `c` is; not known, about as much of a phone's screen as the columns its size names, of four. */
export function widthOf(c: Card): number {
  const screen = display.getDefaultDisplaySync();
  return c.width ?? (screen.width / screen.densityPixels - 32) * (narrow(c) ? 0.5 : 1);
}

/** How high the days of the “一周” card are, over its list. */
export const DAYS_HIGH = 62;

/** The row of a day's name. */
export const titleRow = (scale: number): ListRow => ({ high: (10 + SMALL_LINE) * scale + 2, wide: 0 });

/** How much of a title what is beside it leaves, in times the size of its letters, as on Android: enough to read it by, or for when it is due written short the
 * least to tell it by, two or three characters and “…”. */
const READ = 6;
const LEAST = 3.5;

/** How a task's row is laid out: whether its step is beside its title, and how many of its badges, and when it is due there, or under it, and whether that is said
 * to be later than a task after it. */
export interface Laid {
  high: number;
  /** The title's. */
  wide: number;
  step: boolean;
  badges: number;
  beside?: string;
  under?: string;
  warns: boolean;
}

/** Lays `t` out on card `c`, each of its badges taking so much, as Android's `Laid` (Tasks.kt): what is beside its title leaves that enough (`READ`, `LEAST`). When it is due
 * goes there, whole, or short; or else under it, before its folder; where tasks take two lines, always so with `under`. */
export function laid(t: SaidTask, badges: number[], c: Card, oneLine: boolean, circles: boolean, under: boolean, scale: number): Laid {
  const width = widthOf(c) - EDGE * 2 - (circles ? CIRCLE : 0);
  const title = wide(t.title, 15 * scale);
  let left = width;
  const spare = (letters: number): number => left - Math.min(title, 15 * scale * letters);
  const takes = (space: number, letters: number): boolean => {
    const fits = spare(letters) >= space;
    left -= fits ? space : 0;
    return fits;
  };
  const warning = taken(t.late, 6, scale);
  const whole = [t.also, t.due?.text].filter((s) => s !== undefined).join(' · ');
  const short = t.due?.short ?? '';
  const beside = !oneLine && under ? undefined : [whole, short].find((text, i) => text !== '' && takes(taken(text, 8, scale) + warning, i === 0 ? READ : LEAST));
  // Under it, each as wide as the last but less: at last without the warning.
  const lines = beside !== undefined ? [] : [[whole, true], [t.due?.text ?? '', true], [short, true], [short, false]] as [string, boolean][];
  const line = lines.find((l) => l[0] !== '' && taken(l[0], 0, scale) + (l[1] ? warning : 0) <= width);
  const step = t.step !== undefined && takes(taken(t.step, 6, scale), READ);
  // Those that fit in their order in half of what the title has with them, as the app cuts them off.
  let half = Math.min(left / 2, spare(READ));
  let marked = 0;
  while (marked < badges.length && badges[marked] <= half) {
    half -= badges[marked];
    left -= badges[marked];
    marked++;
  }
  const second = line !== undefined || !oneLine && t.folder !== undefined;
  const high = Math.max((TITLE_LINE + (second ? SMALL_LINE : 0) + (oneLine ? 7 : 8) * 2) * scale, circles ? CIRCLE : 0);
  return { high: high, wide: left, step: step, badges: marked, beside: beside, under: line?.[0], warns: t.late !== undefined && (beside !== undefined || line?.[1] === true) };
}

/** How many lines the title of each of `rows` gets on card `c`, as on Android (docs/android/widgets.md#接下来): a second for
 * those that don't fit on one, from the first on, as long as the card still holds all the rows, `over` its list so much of
 * its height; else one, cut off. */
export function titleLines(rows: ListRow[], c: Card, scale: number, over: number): number[] {
  let left = c.height - over - rows.reduce((n, r) => n + r.high, 0);
  return rows.map((r) => {
    if (r.title === undefined || left < TITLE_LINE * scale || wide(r.title, 15 * scale) <= r.wide) {
      return 1;
    }
    left -= TITLE_LINE * scale;
    return 2;
  });
}
