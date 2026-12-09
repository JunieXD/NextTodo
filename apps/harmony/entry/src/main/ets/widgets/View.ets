/** What a card page draws, all worked out by the app's process or the extension's (docs/harmonyos.md#实现):
 * the page only lays it out. Handed over as JSON, as `view`. */

/** The “接下来” card's. */
export interface NextView {
  /** The colours as the system is light, and as it is dark: the card is drawn in both, each showing only in
   * its mode, as nothing may be running to draw it again when the system turns dark. */
  light: Tone;
  dark: Tone;
  /** The header's: the title, none when the look leaves it out, and the buttons. */
  title?: string;
  refresh: boolean;
  add: boolean;
  /** How much larger or smaller than standard the text is. */
  scale: number;
  /** Whether a task takes a line, its folder left out. */
  oneLine: boolean;
  /** Too narrow for anything right of the title. */
  narrow: boolean;
  /** In place of the list: signed out, or nothing to do. */
  note?: string;
  rows: TaskRow[];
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
  /** Each row's, in order. */
  rows: RowTone[];
}

export interface RowTone {
  /** The folder, the due date and the like. */
  meta: string;
  late: string;
  /** The circle, and the tick on it filled. */
  mark: string;
  onMark: string;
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
}
