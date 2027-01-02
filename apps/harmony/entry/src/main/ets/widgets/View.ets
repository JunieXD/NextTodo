/** What a card page draws, all worked out by the app's process or the extension's (docs/harmonyos.md#实现):
 * the page only lays it out. Handed over as JSON, as `view`. */

/** A card's, of any kind: `next`, `agenda`, `week`, `timeline`, `month`, `card`. */
export interface CardView {
  kind: string;
  /** The colours as the system is light, and as it is dark: the card is drawn in both, each showing only in
   * its mode, as nothing may be running to draw it again when the system turns dark. A row has its own. */
  light: Tone;
  dark: Tone;
  /** The header's: the title, none when the look leaves it out, and the buttons. */
  title?: string;
  /** What the title switches among (docs/android/widgets.md#切换文件夹), all the card lists first; none for nothing to. */
  folders?: FolderRow[];
  refresh: boolean;
  add: boolean;
  /** What the “接下来” card's + opens: the folder it shows, or the only one it lists, or the page it shows, to add there. */
  adds?: string;
  /** What the title, the note and the count of more tasks open: `nexttodo://home`. */
  opens: string;
  /** How much larger or smaller than standard the text is. */
  scale: number;
  /** In place of the list: signed out, or nothing to show. */
  note?: string;
  /** The tasks of the “接下来” card, and of the “日程” card's days. */
  groups?: DayGroup[];
  /** The “一周” card's. */
  week?: WeekView;
  /** The “时间轴” card's. */
  timeline?: TimelineView;
  /** The “月历” card's. */
  month?: MonthView;
  /** The “插件卡片” card's. */
  plugin?: PluginCardView;
  /** Past the tasks listed, `另有 3 项`. */
  more?: string;
  /** What went wrong, at the bottom until the card is drawn again: a completion turned down, a refresh that
   * failed. */
  told?: string;
}

/** What a card can be switched to: a folder, its dot in its colour, or all the card lists; `shown` now or not. */
export interface FolderRow {
  id?: string;
  name: string;
  shown: boolean;
  light?: string;
  dark?: string;
}

export interface Tone {
  background: string;
  text: string;
  secondary: string;
  divider: string;
  /** A task's title ticked off. */
  done: string;
  overdue: string;
  primary: string;
  onPrimary: string;
  todayColumn: string;
}

/** A task in a list, laid out for its card (`laid`): beside its title its step, its badges and when it is due, or that under it, after its folder. */
export interface TaskRow {
  task: string;
  title: string;
  /** How many lines its title may take, and how high the row is with them; how wide the title may be. */
  lines: number;
  high: number;
  wide: number;
  /** What a tap opens: it, or a row of a plugin's card, by the plugin. */
  opens: string;
  /** With a circle, or `bare` where that would be: dashed for one that can't be done now; filled for one ticked off, shown done while it is being
   * completed, or a card's row that is done. */
  circle: boolean;
  bare: boolean;
  dashed: boolean;
  filled: boolean;
  ticked: boolean;
  /** What completing it takes, as the app's `complete` call has it; none where that can't be. */
  complete?: string;
  /** Its step along its dependencies, `2/5`. */
  step?: string;
  badges: BadgeView[];
  beside?: string;
  folder?: string;
  under?: string;
  /** `晚于后续`, in the colour of today, after when it is due. */
  late?: string;
  light: RowTone;
  dark: RowTone;
}

/** A plugin's badge after a task's title (docs/design/plugins/runtime.md): its text, in its colours by day and by night. */
export interface BadgeView {
  text: string;
  light: BadgeTone;
  dark: BadgeTone;
}

export interface BadgeTone {
  text: string;
  ground: string;
}

/** Someone else's task fainter (docs/design/sharing.md); a time past in red. */
export interface RowTone {
  title: string;
  secondary: string;
  due: string;
  late: string;
  /** The circle, and the tick on it filled. */
  mark: string;
  onMark: string;
}

/** Tasks, under a day's name or, in red, `已逾期`, should they have a title. */
export interface DayGroup {
  title?: string;
  overdue: boolean;
  rows: TaskRow[];
}

/** What a calendar's card turns through, week by week or month by month: `at` the index of this one, which has `today`,
 * `2026-12-09`; this one alone, should the look leave out the header that turns them. */
export interface Turns {
  at: number;
  today: string;
}

/** The weeks of the “一周” and “时间轴” cards, seven days each. */
export interface WeeksView extends Turns {
  weeks: DayHead[][];
}

/** The “一周” card's, with what each of the days lists. */
export interface WeekView extends WeeksView {
  lists: DayLists;
}

/** A day over a column of the week: what day of the week, `三`, or `今`; its number; 休 or 班. */
export interface DayHead {
  date: string;
  weekday: string;
  number: string;
  holiday?: string;
  light: DayTone;
  dark: DayTone;
}

/** What a day lists when picked, on the “一周” card and the “月历” card without titles, or what it says with nothing to:
 * as the “日程” card's. */
export interface DayList {
  groups: DayGroup[];
  /** `周四 12月10日` over `这天无截止的事项`. */
  title: string;
  note?: string;
  more?: string;
}

/** What each day lists: by its date, its groups' rows the indexes of theirs in `rows`, each there once. A later time of a
 * repeating task is the same row on each of its days, and there are some hundred days. */
export interface DayLists {
  rows: TaskRow[];
  days: Record<string, IndexedList>;
}

export interface IndexedList {
  groups: IndexedGroup[];
  title: string;
  note?: string;
  more?: string;
}

export interface IndexedGroup {
  title?: string;
  overdue: boolean;
  rows: number[];
}

/** The dots of up to three tasks due on a day, red for one overdue; the circle of 休 or 班 and its letter,
 * and the same on the day picked. */
export interface DayTone {
  dots: string[];
  holiday?: string[];
  picked?: string[];
}

/** The “时间轴” card's, with the rows of each week: what is due on each day with no time, should anything be, then the
 * hours; and the month each week starts in, `1月`, none of this one, where today tells. */
export interface TimelineView extends WeeksView {
  rows: TimeRow[][];
  months: string[];
}

/** An hour, `09:00`, its label `9:00` in the primary colour as it is `now`; or, with no hour, `全天`. Its
 * cells, one for each day, empty or with a block. */
export interface TimeRow {
  label: string;
  hour?: string;
  now: boolean;
  cells: (Block | null)[];
}

/** What is due in a cell: one task's title, `task` opening it, or `3 项`, `bold`, opening the day; as many
 * `lines` at most; an `outline` alone for a later time. */
export interface Block {
  text: string;
  bold: boolean;
  lines: number;
  task?: string;
  outline: boolean;
  light: BlockTone;
  dark: BlockTone;
}

export interface BlockTone {
  ground: string;
  text: string;
}

/** The months of the “月历” card, from last month to the month after next, and what is overdue, `逾期 3`, should
 * anything be. */
export interface MonthView extends Turns {
  months: MonthPage[];
  weekdays: string[];
  overdue?: string;
  /** Without titles, what each day of the months lists. */
  lists?: DayLists;
}

/** A month: `11月`, its first day, and its weeks, four to six; how high a day's number is, under which the lanes
 * of the tasks across days go, each `lane` high. Without titles, how high a week is, `row`, over the list. */
export interface MonthPage {
  title: string;
  first: string;
  weeks: MonthWeek[];
  number: number;
  lane: number;
  row?: number;
}

/** A week of the month: its days, and its tasks across days over them. */
export interface MonthWeek {
  days: MonthDay[];
  across: AcrossBar[];
}

/** A task across days in a week, in `lane`: from its day `a` there to `b`, 0 to 6, and whether it `starts` and
 * `ends` within the week, rounded and a margin in there; its title from the left. */
export interface AcrossBar {
  lane: number;
  a: number;
  b: number;
  starts: boolean;
  ends: boolean;
  bar: Bar;
}

/** A day of the month's weeks, `inMonth` or of the months beside it: its number, today's in a disc; what is
 * written with it, a tag marked or its festival, solar term or lunar day; 休 or 班; and what is due on it in
 * lines, under the `lanes` it keeps for the tasks across days, with how many `more`, `+2`, or else dots. */
export interface MonthDay {
  date: string;
  number: string;
  inMonth: boolean;
  text?: string;
  holiday?: string;
  lanes: number;
  bars: Bar[];
  more?: string;
  light: MonthTone;
  dark: MonthTone;
}

export interface MonthTone {
  number: string;
  text: string;
  holiday?: string[];
  dots: string[];
}

/** A title on a day, or `3 项`, on the ground of what it is, as the time grid's blocks; one done struck. */
export interface Bar {
  text: string;
  done: boolean;
  light: BlockTone;
  dark: BlockTone;
}

/** A plugin's card as the “插件卡片” card draws it, as much as fits (docs/android/widgets.md#插件卡片): its title, should
 * there be room, its value, as many `lines` of its text, and its progress, should it fit; `padding` above and below. */
export interface PluginCardView {
  title?: string;
  value?: string;
  text: string;
  lines: number;
  progress?: number;
  padding: number;
  /** In place of all of it, as the plugin draws it: the names of the pictures by day and by night, and the buttons on them. */
  day?: string;
  night?: string;
  buttons?: PluginCardButton[];
}

/** A button on a plugin's card: what it `opens`, what it is read out as, and where it is, in shares of the card's sides. */
export interface PluginCardButton {
  opens: string;
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
}
