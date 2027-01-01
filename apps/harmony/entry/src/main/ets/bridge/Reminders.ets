import { systemDateTime } from '@kit.BasicServicesKit';
import { calendarManager } from '@kit.CalendarKit';
import { HttpError, post } from '../widgets/Fetch';
import { alone, read, write } from '../widgets/Files';
import { app, Occurrence, Session } from '../widgets/Kept';
import { log } from '../widgets/RunLog';
import { refreshing } from '../refresh/Schedule';
import { allowed, ask, deleteCalendar, deleteCalendars, deleteEvents, identifiers, makeCalendar, ownCalendars, writeEvents } from './Calendars';
import { session } from './Preferences';
import { remind } from './Server';
import { words } from './Words';

/** What the rules every phone shares (docs/reminders.md) say of the reminders, as JSON: `at` in ms. The rest of one is for marking the
 * task done from it, which the calendar can't offer (docs/harmonyos.md#提醒). */
interface Reminder {
  task: string;
  at: number;
  occurrence?: Occurrence;
  title: string;
  body: string;
  note?: string;
  /** When it was put off to, elsewhere. */
  until?: number;
}

interface Digest {
  at: number;
  tasks: Left[];
}

interface Left {
  title: string;
}

/** A plugin's notification as `deviceNotices` in `apps/web/src/plugins/here.ts` gives it: `key`, which it is;
 * `from`, the plugin's name, none where the content is hidden. Tapping it opens the calendar, not `open`. */
interface Notice {
  key: string;
  at: number;
  title: string;
  body: string;
  from?: string;
}

interface Came {
  reminders: Reminder[];
  digest: Digest | null;
  notices: Notice[];
}

interface Moment extends Came {
  at: number;
}

/** What stays of what came; `hide`, whether the content is hidden. */
interface Stays {
  reminders: Reminder[];
  digests: Digest[];
  notices: Notice[];
  hide: boolean;
}

/** `came`: to show now, the calendar not having been given them in time. */
interface Reply {
  kept: string;
  came: Came;
  stays: Stays;
  ahead: Moment[];
}

/** What is kept of the reminders, for the app's process and the one that refreshes them (docs/harmonyos.md#在后台取最新的): what the rules
 * gave to have the next time; when those that came too late for the calendar show instead, by their identifiers; how the lists handed over
 * say what they are of and when the daily digest comes, which fetching them asks for; after how many minutes a reminder comes again; and
 * how many lists there have been, one fetched meanwhile being behind them. */
interface Keeping {
  kept?: string;
  late?: Record<string, number>;
  telling?: string;
  digestTime?: string;
  again?: number;
  handed: number;
}

const FILE = 'reminders';

const keeping = (): Keeping => read<Keeping>(FILE) ?? { handed: 0 };

/** Does `f` with what is kept of the reminders, and their calendar with it, to itself: the page hands lists over as the other process takes
 * those it fetched. */
const keep = (f: (k: Keeping) => Promise<void>): Promise<void> => alone(FILE, () => f(keeping()));

/** The name the reminders' calendar is found by; the user sees its display name. */
const ACCOUNT = 'NextTodo reminders';

/** The app icon's green. */
export const GREEN = '#2E8E6C';

/** How many times a task's reminder comes again after its time, `again` minutes apart, should it be on: fewer than
 * Android's 5, as seeing it doesn't stop it, the calendar not telling. */
const AGAIN_TIMES = 3;

/** How many moments to come the calendar is given at most. */
const MOST = 1000;

/** A reminder as an event in the reminders' calendar: at its time, the calendar reminding then, and `again`
 * minutes apart after it, should it be given, as the calendar does for a negative time. */
function event(identifier: string, at: number, title: string, description: string, again?: number): calendarManager.Event {
  const times: number[] = [0];
  if (again !== undefined) {
    for (let i = 1; i <= AGAIN_TIMES; i++) {
      times.push(-again * i);
    }
  }
  return {
    type: calendarManager.EventType.NORMAL,
    identifier,
    title,
    description,
    startTime: at,
    endTime: at,
    reminderTime: times,
  };
}

/** The lists the page hands over, as JSON, of its copy as of the change `seq`. */
export interface Lists {
  reminders: string;
  digest: string;
  notices: string;
  made: number;
  seq: number;
  again?: number;
  telling: string;
  digestTime?: string;
}

/** Takes the lists handed over, and has the calendar remind of them. The first time there are some, asks for the calendar. */
export async function setReminders(lists: Lists): Promise<void> {
  const none = lists.reminders === '[]' && lists.notices === '[]' && (JSON.parse(lists.digest) as DigestList).list.length === 0;
  if (!none && !allowed()) {
    await ask();
  }
  await keep(async (k) => {
    k.telling = lists.telling;
    k.digestTime = lists.digestTime;
    k.again = lists.again;
    // Local mode's server is in the app.
    refreshing(session()?.epoch === undefined);
    // Coming again is the calendar's.
    await take(k, `"do":"handed","reminders":${lists.reminders},"digest":${lists.digest},"notices":${lists.notices},"made":${lists.made},"seq":${lists.seq}`);
  });
}

interface DigestList {
  list: Digest[];
}

/** What the rules have the reminders do after `event`; kept in `k`. */
function told(k: Keeping, event: string): Reply {
  const now = Date.now();
  const reply = JSON.parse(remind(k.kept ?? null, `{"now":${now},"on_time":true,"ahead":{"most":${MOST}},${event}}`)) as Reply;
  k.kept = reply.kept;
  k.late = lately(reply, k.late ?? {}, now);
  write(FILE, k);
  return reply;
}

/** `Keeping.late` after `reply`: those just come show the next minute, or the one after where that is about to begin, the calendar having
 * still to set its alarm; those of `before` as they did, for as long as they stay. */
function lately(reply: Reply, before: Record<string, number>, now: number): Record<string, number> {
  const late: Record<string, number> = {};
  const stays = reply.stays;
  for (const id of [...stays.reminders.map(reminderId), ...stays.digests.map(digestId), ...stays.notices.map(noticeId)]) {
    if (before[id] !== undefined) {
      late[id] = before[id];
    }
  }
  const came = reply.came;
  for (const id of [...came.reminders.map(reminderId), ...(came.digest === null ? [] : [digestId(came.digest)]), ...came.notices.map(noticeId)]) {
    late[id] = Math.ceil((now + 30_000) / 60_000) * 60_000;
  }
  return late;
}

/** Tells the rules of lists that came, and writes what comes of them in the calendar. */
async function take(k: Keeping, event: string): Promise<void> {
  k.handed++;
  await remindOf(told(k, event), k.late!, k.again);
}

/** What fetching the lists asks for. */
class Asked {
  zone: string = app().zone ?? systemDateTime.getTimezoneSync();
  now: number = Date.now();
  telling: string;
  digest: string | null;

  constructor(telling: string, digest: string | null) {
    this.telling = telling;
    this.digest = digest;
  }
}

interface Fetched {
  reminders: Object;
  digest: Object;
  seq: number;
}

/** Takes the lists as the server has them now, in the process that refreshes them (`refresh/Refresh.ets`), unless the page hands some over
 * meanwhile, or takes them away. */
export async function refreshReminders(): Promise<void> {
  const asked = keeping();
  const s: Session | undefined = session();
  if (asked.telling === undefined || s === undefined || s.epoch !== undefined || !allowed()) {
    return;
  }
  const still = (f: (k: Keeping) => Promise<void>): Promise<void> => keep(async (k) => {
    if (k.handed === asked.handed) {
      await f(k);
    }
  });
  let got: Fetched;
  try {
    got = JSON.parse(await post(s, '/reminders', new Asked(asked.telling, asked.digestTime ?? null))) as Fetched;
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) {
      // Signed out from elsewhere: nothing of theirs reminds here any more.
      await still((k) => clear(k, 0));
    }
    throw e as Error;
  }
  await still((k) => take(k, `"do":"fetched","reminders":${JSON.stringify(got.reminders)},"digest":${JSON.stringify(got.digest)},"seq":${got.seq}`));
}

/** A reminder, and when it shows. */
class Shown {
  r: Reminder;
  at: number;

  constructor(r: Reminder, at: number) {
    this.r = r;
    this.at = at;
  }
}

/** Writes what the rules say in the reminders' calendar, which shows it as it comes (docs/harmonyos.md#提醒): what is to come, those too late
 * for it as `late` says; what is gone goes. A task's comes `again` should the setting be on; several of one moment are one event, for the
 * calendar to remind once. */
async function remindOf(reply: Reply, late: Record<string, number>, again?: number): Promise<void> {
  const stays = reply.stays;
  // A task's next come, the one before is over.
  const past = stays.reminders.filter((r) => !stays.reminders.some((o) => o.task === r.task && o.at > r.at));
  const shown = past.map((r) => new Shown(r, late[reminderId(r)] ?? r.until ?? r.at));
  const digests = stays.digests.slice();
  const notices = stays.notices.slice();
  for (const m of reply.ahead) {
    m.reminders.forEach((r) => shown.push(new Shown(r, m.at)));
    m.notices.forEach((n) => notices.push(n));
    if (m.digest !== null) {
      digests.push(m.digest);
    }
  }
  const count = shown.length + digests.length + notices.length;
  log(`reminders for the calendar: ${count}, allowed ${allowed()}`);
  if (!allowed()) {
    return;
  }
  const own = await ownCalendars(ACCOUNT);
  if (own.length === 0 && count === 0) {
    return;
  }
  const say = words();
  const calendars = own.length > 0 ? own : [await makeCalendar(ACCOUNT, say.getStringSync($r('app.string.reminders_calendar').id), GREEN, true)];
  const now = Date.now();
  const written: Set<string>[] = [];
  for (const c of calendars) {
    written.push(await identifiers(c));
  }
  const wanted = new Map<string, calendarManager.Event>();
  const moments = new Map<number, Reminder[]>();
  for (const s of shown) {
    moments.set(s.at, [...(moments.get(s.at) ?? []), s.r]);
  }
  moments.forEach((those: Reminder[], at: number) => {
    const together = `together ${at}`;
    // Shown already, they stay the event or events they were, however many are left: one written now would come too late.
    if (at > now ? those.length > 1 : written.some((ids) => ids.has(together))) {
      // All alike with their content hidden.
      const lines = new Set(those.map((r) => r.body === '' ? r.title : `${r.title} · ${r.body}`));
      const title = say.getPluralStringValueSync($r('app.plural.reminders_together').id, those.length);
      wanted.set(together, event(together, at, title, Array.from(lines).join('\n'), again));
      return;
    }
    for (const r of those) {
      const id = reminderId(r);
      wanted.set(id, event(id, at, r.title, r.note === undefined ? r.body : `${r.body}\n${r.note}`, again));
    }
  });
  for (const d of digests) {
    const id = digestId(d);
    // Not getIntPluralStringValueSync, which HarmonyOS 5 has not.
    const title = say.getPluralStringValueSync($r('app.plural.digest_title').id, d.tasks.length);
    const titles = stays.hide ? '' : d.tasks.map((t) => t.title).join(say.getStringSync($r('app.string.list_separator').id));
    wanted.set(id, event(id, late[id] ?? d.at, title, titles));
  }
  for (const n of notices) {
    const id = noticeId(n);
    wanted.set(id, event(id, late[id] ?? n.at, n.title, n.from === undefined ? n.body : `${n.from}\n${n.body}`.trim()));
  }
  // A reminder past its time is too late to write, but one written stays where it is, rewritten should it change
  // (its content hidden since, say), and so does what the calendar's notification made of it (put off till
  // later, say), in a copy too. The others go in the first; a copy left holding none goes.
  const home = (w: calendarManager.Event): number =>
    w.startTime > now ? 0 : Math.max(0, written.findIndex((ids) => w.identifier !== undefined && ids.has(w.identifier)));
  const all = Array.from(wanted.values());
  for (let i = 0; i < calendars.length; i++) {
    const here = all.filter((w) => home(w) === i);
    if (i > 0 && here.length === 0) {
      await deleteCalendars([calendars[i]]);
    } else {
      await writeEvents(calendars[i], here, (w) => i === 0 && w.startTime > now);
    }
  }
}

/** How the identifiers of the reminders of `task` start, of its time `at` should it repeat: those of its
 * next time differ, though they may come at the same time. */
const of = (task: string, at?: Occurrence): string => at === undefined ? `${task} ` : `${task} ${at.due} ${at.completions} `;

const reminderId = (r: Reminder): string => `${of(r.task, r.occurrence)}${r.at}`;

const digestId = (d: Digest): string => `digest ${d.at}`;

const noticeId = (n: Notice): string => `notice ${n.at} ${n.key}`;

/** The reminders of `task`, of its time `at` should it repeat, go: it is being done here, by the change `id` (docs/android.md#原生发出的改动).
 * From the calendar at once, where this process reaches it; one written with others of its moment goes as the next lists come. */
export const completing = (id: string, task: string, at?: Occurrence): Promise<void> => keep(async (k) => {
  told(k, `"do":"done","id":"${id}","task":"${task}","occurrence":${at === undefined ? 'null' : JSON.stringify(at)}`);
  if (!allowed()) {
    return;
  }
  // In copies of the calendar too, which only an update with all the reminders takes away.
  for (const calendar of await ownCalendars(ACCOUNT)) {
    await deleteEvents(calendar, (e) => e.identifier?.startsWith(of(task, at)) === true);
  }
});

/** The change `id` became the change `seq` on the server; or, with none, was turned down. */
export const answered = (id: string, seq?: number): Promise<void> => keep(async (k) => {
  told(k, seq === undefined ? `"do":"refused","id":"${id}"` : `"do":"sent","id":"${id}","seq":${seq}`);
});

/** Takes away the reminders' calendar and every reminder in it, and all kept of them; while the calendar is not allowed, the
 * next session's first update does. `made`, the latest of the plugins' notifications on the device then, where the page says. */
export const clearReminders = (made: number = 0): Promise<void> => keep((k) => clear(k, made));

async function clear(k: Keeping, made: number): Promise<void> {
  const left: Keeping = { kept: k.kept, handed: k.handed + 1 };
  told(left, `"do":"cleared","made":${made}`);
  try {
    if (allowed()) {
      await deleteCalendar(ACCOUNT);
    }
  } finally {
    // Last: the system ends the process that refreshes them at once, should this be it.
    refreshing(false);
  }
}
