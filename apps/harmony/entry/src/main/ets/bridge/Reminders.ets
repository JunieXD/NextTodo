import { abilityAccessCtrl, Permissions } from '@kit.AbilityKit';
import { calendarManager } from '@kit.CalendarKit';
import { Shell } from '../shell/Shell';
import { words } from './Words';

/** A reminder as `deviceReminders` in `apps/web/src/mobile.ts` gives it, `at` in ms. The rest of it is
 * for marking the task done from the reminder, which the calendar can't offer (docs/harmonyos.md#提醒). */
interface Reminder {
  task: string;
  at: number;
  title: string;
  body: string;
  note?: string;
}

/** The daily digests as `apps/web/src/mobile.ts` gives them, and whether they hide what they are of. */
interface Digests {
  hide: boolean;
  list: Digest[];
}

interface Digest {
  at: number;
  tasks: Left[];
}

interface Left {
  title: string;
}

const PERMISSIONS: Permissions[] = ['ohos.permission.READ_CALENDAR', 'ohos.permission.WRITE_CALENDAR'];

/** The name the reminders' calendar is found by; the user sees its display name. */
const ACCOUNT = 'NextTodo reminders';

/** The app icon's green. */
const GREEN = '#2E8E6C';

/** A reminder as an event in the reminders' calendar: at its time, the calendar reminding then. */
function event(identifier: string, at: number, title: string, description: string): calendarManager.Event {
  return {
    type: calendarManager.EventType.NORMAL,
    identifier,
    title,
    description,
    startTime: at,
    endTime: at,
    reminderTime: [0],
  };
}

/** Writes the reminders and daily digests in the reminders' calendar, which shows them as they come
 * (docs/harmonyos.md#提醒): those to come; those no longer listed go. The first time there are some, asks
 * for the calendar. */
export async function setReminders(list: Reminder[], digests: Digests): Promise<void> {
  const say = words();
  const wanted = new Map<string, calendarManager.Event>();
  for (const r of list) {
    const id = `${r.task} ${r.at}`;
    wanted.set(id, event(id, r.at, r.title, r.note === undefined ? r.body : `${r.body}\n${r.note}`));
  }
  for (const d of digests.list) {
    const id = `digest ${d.at}`;
    // Not getIntPluralStringValueSync, which HarmonyOS 5 has not.
    const title = say.getPluralStringValueSync($r('app.plural.digest_title').id, d.tasks.length);
    const titles = digests.hide ? '' : d.tasks.map((t) => t.title).join(say.getStringSync($r('app.string.list_separator').id));
    wanted.set(id, event(id, d.at, title, titles));
  }
  if (wanted.size > 0 && !allowed()) {
    await ask();
  }
  if (!allowed()) {
    return;
  }
  const calendars = calendarManager.getCalendarManager(Shell.context);
  const found = await remindersCalendar(calendars);
  if (found === undefined && wanted.size === 0) {
    return;
  }
  const calendar = found ?? await createCalendar(calendars);
  // Named, as before API 20 the identifier comes only when asked for; a field left empty does not come.
  // Fields go only with a filter: all times.
  const all = calendarManager.EventFilter.filterByTime(0, Number.MAX_SAFE_INTEGER);
  const written = await calendar.getEvents(all, ['id', 'identifier', 'title', 'description']);
  // Calendar Kit turns down an empty list.
  const gone = written.filter((e) => !wanted.has(e.identifier ?? '')).map((e) => e.id as number);
  if (gone.length > 0) {
    await calendar.deleteEvents(gone);
  }
  const now = Date.now();
  const added: calendarManager.Event[] = [];
  for (const w of wanted.values()) {
    const e = written.find((e) => e.identifier === w.identifier);
    if (e === undefined) {
      if (w.startTime > now) {
        added.push(w);
      }
    } else if ((e.title ?? '') !== w.title || (e.description ?? '') !== w.description) {
      // Those come already too: their content hidden since, say.
      w.id = e.id;
      await calendar.updateEvent(w);
    }
  }
  if (added.length > 0) {
    await calendar.addEvents(added);
  }
}

async function remindersCalendar(calendars: calendarManager.CalendarManager): Promise<calendarManager.Calendar | undefined> {
  return (await calendars.getAllCalendars()).find((c) => c.getAccount().name === ACCOUNT);
}

async function createCalendar(calendars: calendarManager.CalendarManager): Promise<calendarManager.Calendar> {
  const displayName = words().getStringSync($r('app.string.reminders_calendar').id);
  const calendar = await calendars.createCalendar({ name: ACCOUNT, type: calendarManager.CalendarType.LOCAL, displayName });
  await calendar.setConfig({ enableReminder: true, color: GREEN });
  return calendar;
}

/** Takes away the reminders' calendar and every reminder in it; while the calendar is not allowed, the
 * next session's first update does. */
export async function clearReminders(): Promise<void> {
  if (!allowed()) {
    return;
  }
  const calendars = calendarManager.getCalendarManager(Shell.context);
  const calendar = await remindersCalendar(calendars);
  if (calendar !== undefined) {
    await calendars.deleteCalendar(calendar);
  }
}

/** Whether the reminders can be written in the calendar. */
export function allowed(): boolean {
  const atManager = abilityAccessCtrl.createAtManager();
  const token = Shell.context.applicationInfo.accessTokenId;
  return PERMISSIONS.every((p) => atManager.checkAccessTokenSync(token, p) === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED);
}

/** Asks for the calendar, unless the system no longer does, having been turned down: whether it is allowed. */
export async function ask(): Promise<boolean> {
  await abilityAccessCtrl.createAtManager().requestPermissionsFromUser(Shell.context, PERMISSIONS);
  return allowed();
}
