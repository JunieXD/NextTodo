import { formInfo } from '@kit.FormKit';
import { resourceManager } from '@kit.LocalizationKit';
import { Colors } from './Colors';
import { day, deadline, isoDay, label, midnight, overdue, today, upperFirst } from './Due';
import { AppKept, Card, Completing, DueBy, ended, hidden, Listed, listOf, Occurrence, occurrence, Task } from './Kept';
import { languageOf } from './Say';
import { NextView, RowTone, TaskRow, Tone } from './View';

/** The “接下来” card (docs/android/widgets.md#接下来, docs/harmonyos.md#小组件): what can be done now. */

/** The most tasks it lists, the rest only counted, as on Android. */
export const MOST = 20;

/** A task ticked off and being completed in the session `token`, at its time `at` should it repeat, with
 * where it was in each card's list, by the card's id: it stays there, shown done, whatever lists come
 * meanwhile. Kept in the app's process, which completes it. */
export interface Ticked {
  at?: Occurrence;
  token: string;
  rows: Map<string, Placed>;
}

export interface Placed {
  index: number;
  task: Task;
}

const SCALES: Record<string, number> = { 'small': 0.88, 'standard': 1, 'large': 1.15 };

/** Whether two times of a task are one, none being a task that does not repeat. */
export const same = (a?: Occurrence, b?: Occurrence): boolean => a?.due === b?.due && a?.completions === b?.completions;

/** What the card lists of `list`, the first of its tasks but those done from a card, with those being
 * completed where they were; and how many more there are. */
export function listed(id: string, kept: AppKept, list: Listed | undefined, ticking: Map<string, Ticked>): Placed[] {
  const tasks = (list?.tasks ?? []).filter((t) => !hidden(kept.done, t.id, occurrence(t), list?.seq));
  const shown = tasks.slice(0, MOST);
  const back = Array.from(ticking.values()).filter((t) => t.token === kept.session?.token && t.rows.has(id))
    .map((t) => t.rows.get(id) as Placed).sort((a, b) => a.index - b.index);
  for (const b of back) {
    if (!shown.some((t) => t.id === b.task.id && same(occurrence(t), occurrence(b.task)))) {
      shown.splice(Math.min(b.index, shown.length), 0, b.task);
    }
  }
  return shown.map((task, index): Placed => ({ index, task }));
}

/** What the card `id`, of `card`, shows at `now`. */
export function nextView(id: string, card: Card, kept: AppKept, say: resourceManager.ResourceManager, now: Date,
  ticking: Map<string, Ticked>, told?: string): NextView {
  const look = kept.look;
  const token = kept.session?.token;
  const signedIn = token !== undefined && ended()?.token !== token;
  const list = signedIn ? listOf(id, kept) : undefined;
  const rows = listed(id, kept, list, ticking).map((p) => p.task);
  const total = (list?.tasks ?? []).filter((t) => !hidden(kept.done, t.id, occurrence(t), list?.seq)).length;
  const more = Math.max(0, total - rows.length) + (list?.more ?? 0);
  const folders = kept.filters[id]?.folders;
  const countdown = look.due === 'follow' ? kept.countdown : look.due === 'countdown';
  // A row high, no header: no room for it.
  const low = card.dimension === formInfo.FormDimension.Dimension_1_2;
  const narrow = low || card.dimension === formInfo.FormDimension.Dimension_2_2;
  const auto = card.dimension !== formInfo.FormDimension.Dimension_4_4 || new Colors(look, kept.colors, false).byFolder(rows.map((t) => t.folder));
  const oneLine = look.folders === 'show' ? false : look.folders === 'hide' ? true : auto;
  const ticked = Array.from(ticking.entries()).filter((e) => e[1].token === token);
  const language = languageOf(say);
  const row = (t: Task): TaskRow => {
    const at = occurrence(t);
    // Not when catching up left it due today still: today's time is to do (docs/design/repeat.md#重复).
    const doneToday = t.completions?.last === isoDay(now) && t.due !== undefined && day(t.due.date).getTime() > midnight(now).getTime() ?
      say.getStringSync($r('app.string.done_today').id) : undefined;
    // Its own deadline, or else that of a task after it it is to make (docs/design/dates.md#后续的截止).
    const dueText = t.due !== undefined ? upperFirst(label(t.due, now, countdown, say, language)) :
      t.due_by !== undefined ? say.getStringSync($r('app.string.follow_up_due').id, label(t.due_by, now, countdown, say, language)) : undefined;
    const folder = t.folder !== '/' && !oneLine ? t.folder.slice(1).split('/').join(' / ') : undefined;
    return {
      task: t.id,
      title: t.title,
      ticked: ticked.some((e) => e[0] === t.id && same(e[1].at, at)),
      step: t.step === undefined ? undefined : `${t.step[0]}/${t.step[1]}`,
      meta: [folder, doneToday, dueText].filter((s) => s !== undefined).join(' · '),
      late: t.due !== undefined && t.due_by !== undefined ? say.getStringSync($r('app.string.later_than_follow_up').id) : undefined,
      complete: JSON.stringify(new Completing(t.id, t.title, at)),
    };
  };
  let note: string | undefined = undefined;
  if (!signedIn) {
    note = say.getStringSync($r('app.string.open_to_sign_in').id);
  } else if (rows.length === 0 && more === 0) {
    note = say.getStringSync($r('app.string.nothing_ready').id);
  }
  const shown = note === undefined ? rows : [];
  const tone = (dark: boolean): Tone => {
    const colors = new Colors(look, kept.colors, dark);
    return {
      background: colors.background,
      text: colors.text,
      secondary: colors.secondary,
      divider: colors.divider,
      done: colors.done,
      rows: shown.map((t): RowTone => {
        const due: DueBy | undefined = t.due ?? t.due_by;
        return {
          meta: due !== undefined && overdue(due, now) ? colors.overdue : due !== undefined && today(due, now) ? colors.today : colors.secondary,
          late: colors.today,
          mark: colors.mark(t.folder),
          onMark: colors.onMark(t.folder),
        };
      }),
    };
  };
  return {
    light: tone(false),
    dark: tone(true),
    // The one folder it lists, with no tags.
    title: !look.title || low ? undefined : folders?.length === 1 && kept.filters[id]?.tags === undefined ?
      folders[0].slice(folders[0].lastIndexOf('/') + 1) : say.getStringSync($r('app.string.widget_next').id),
    refresh: look.refresh && !low,
    add: look.add && !low,
    scale: SCALES[look.size] ?? 1,
    oneLine,
    narrow,
    note,
    rows: shown.map(row),
    more: note === undefined && more > 0 ? say.getPluralStringValueSync($r('app.plural.more').id, more) : undefined,
    told: told,
  };
}

/** When what the card `id` says next comes to be otherwise: as a task it lists falls due, at the next
 * midnight, should it say anything of the time, or as the next task starts. */
export function changesAt(id: string, kept: AppKept, now: Date, ticking: Map<string, Ticked>): Date | undefined {
  const list = listOf(id, kept);
  const tasks = listed(id, kept, list, ticking).map((p) => p.task);
  const times: Date[] = [];
  for (const t of tasks) {
    const due = t.due ?? t.due_by;
    if (due !== undefined) {
      times.push(deadline(due));
    }
  }
  if (tasks.some((t) => t.due !== undefined || t.due_by !== undefined || t.completions !== undefined)) {
    times.push(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  }
  if (list?.nextStart !== undefined) {
    const parts = list.nextStart.split(' ');
    times.push(deadline(parts.length === 2 ? { date: parts[0], time: parts[1] } : { date: parts[0], time: '00:00' }));
  }
  const later = times.filter((t) => t.getTime() > now.getTime()).sort((a, b) => a.getTime() - b.getTime());
  return later[0];
}
