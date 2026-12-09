/** What a card page draws, all worked out by the app's process or the extension's (docs/harmonyos.md#实现):
 * the page only lays it out. Handed over as JSON, as `view`. */

/** A card's, of any kind: `next`, `agenda`. */
export interface CardView {
  kind: string;
  /** The colours as the system is light, and as it is dark: the card is drawn in both, each showing only in
   * its mode, as nothing may be running to draw it again when the system turns dark. A row has its own. */
  light: Tone;
  dark: Tone;
  /** The header's: the title, none when the look leaves it out, and the buttons. */
  title?: string;
  refresh: boolean;
  add: boolean;
  /** What the title, the note and the count of more tasks open: `nexttodo://home`. */
  opens: string;
  /** How much larger or smaller than standard the text is. */
  scale: number;
  /** Whether a task takes a line, its folder left out. */
  oneLine: boolean;
  /** Too narrow for anything right of the title. */
  narrow: boolean;
  /** In place of the list: signed out, or nothing to show. */
  note?: string;
  /** The “接下来” card's tasks. */
  rows?: TaskRow[];
  /** The “日程” card's days. */
  days?: DayGroup[];
  /** Past the tasks listed, `另有 3 项`. */
  more?: string;
  /** What went wrong, at the bottom until the card is drawn again: a completion turned down, a refresh that
   * failed. */
  told?: string;
}

export interface Tone {
  background: string;
  text: string;
  secondary: string;
  divider: string;
  /** A task's title ticked off. */
  done: string;
  overdue: string;
}

export interface TaskRow {
  task: string;
  title: string;
  /** Ticked off, shown done while it is being completed. */
  ticked: boolean;
  /** Its step along its dependencies, `2/5`. */
  step?: string;
  /** The folder, the due date and the like, `学习 · 明天`. */
  meta: string;
  /** `晚于后续`, in the colour of today. */
  late?: string;
  /** What completing it takes, as the app's `complete` call has it. */
  complete: string;
  light: RowTone;
  dark: RowTone;
}

export interface RowTone {
  /** The folder, the due date and the like. */
  meta: string;
  late: string;
  /** The circle, and the tick on it filled. */
  mark: string;
  onMark: string;
}

/** A day's tasks, under `今天`; what is overdue, under `已逾期`, in red. */
export interface DayGroup {
  title: string;
  overdue: boolean;
  rows: DueRow[];
}

/** A task due on its day: `之后的一次` should it be a later time of a repeating one; when, the time of day,
 * or the day for one overdue; its folder on a line of its own. */
export interface DueRow {
  task: string;
  title: string;
  later?: string;
  time?: string;
  folder?: string;
  light: DueTone;
  dark: DueTone;
}

/** Someone else's task fainter (docs/design/sharing.md); a time past in red. */
export interface DueTone {
  text: string;
  secondary: string;
  time: string;
}
