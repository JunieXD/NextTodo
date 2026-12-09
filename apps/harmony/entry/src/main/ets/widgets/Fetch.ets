import { BusinessError } from '@kit.BasicServicesKit';
import { resourceManager } from '@kit.LocalizationKit';
import { http } from '@kit.NetworkKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { isoDay } from './Due';
import { Files } from './Files';
import { app, card, cards, Chosen, dataOf, keepList, Session, Task } from './Kept';
import { MOST } from './NextList';
import { languageOf, speaking } from './Say';

/** The server turned a request down: `message` its words for the user. */
export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }

  /** Whether it may pass, asked again later: a timeout, a limit, or the server failing. */
  get passing(): boolean {
    return this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

class Refusal {
  message?: string;
}

/** The system's codes for a request that did not reach the server: its name not found, no connection, no
 * answer in time. */
const OFFLINE = [2300006, 2300007, 2300028];

/** Whether `e` says the server was out of reach. */
export const offline = (e: Error): boolean => OFFLINE.includes((e as BusinessError).code);

/** What to tell the user of `e`, which made `what` fail, as docs/ui.md#文案 has it: why, in the server's
 * words, or as out of reach; else to try again later, the cause going to the log. */
export function forUser(say: resourceManager.ResourceManager, what: string, e: Error): string {
  hilog.warn(0, 'NextTodo', '%{public}s failed: %{public}s', what, `${(e as BusinessError).code} ${e.message}`);
  if (e instanceof HttpError) {
    return say.getStringSync($r('app.string.failed_because').id, what, e.message);
  }
  return say.getStringSync(offline(e) ? $r('app.string.failed_offline').id : $r('app.string.failed_retry').id, what);
}

/** Posts `body` to the server's `path` in `session`, the server writing for the user in the app's
 * language: its answer. A request that does not reach it fails as the system says. */
export async function post(session: Session, path: string, body: Object): Promise<string> {
  const say = speaking(Files.context.resourceManager, app().language);
  const header: Record<string, string> = {
    'Authorization': `Bearer ${session.token}`,
    'Accept-Language': languageOf(say),
    'Content-Type': 'application/json',
  };
  const request = http.createHttp();
  try {
    const answer = await request.request(`${session.server}/api/v1${path}`, {
      method: http.RequestMethod.POST,
      header: header,
      extraData: JSON.stringify(body),
      connectTimeout: 10_000,
      readTimeout: 10_000,
      expectDataType: http.HttpDataType.STRING,
      // Local mode's server is in the app: the system's proxy would get the token (docs/local.md#页面直连).
      usingProxy: session.epoch === undefined,
    });
    const text = answer.result as string;
    if (answer.responseCode < 200 || answer.responseCode > 299) {
      let message: string | undefined = undefined;
      try {
        message = (JSON.parse(text) as Refusal).message;
      } catch (e) {
        // Not the server's own answer: a proxy's, say.
      }
      throw new HttpError(answer.responseCode, message ?? say.getStringSync($r('app.string.server_error').id, answer.responseCode));
    }
    return text;
  } finally {
    request.destroy();
  }
}

class NextArgs {
  limit: number = MOST;
  today: string;
  time: string;
  folders?: string[];
  tags?: string[];

  /** Asking for what `filter` lets through, the day and the time here: starts go by them
   * (docs/design/dates.md#开始时间). */
  constructor(filter: Chosen, now: Date) {
    this.today = isoDay(now);
    this.time = `${now.getHours()}`.padStart(2, '0') + ':' + `${now.getMinutes()}`.padStart(2, '0');
    this.folders = filter.folders;
    this.tags = filter.tags;
  }
}

interface Read {
  data: NextData;
  seq: number;
}

interface NextData {
  tasks: Task[];
  total: number;
  next_start?: string;
}

/** Fetches the lists of the “接下来” cards `ids`, all by default, from the server when signed in: one for
 * each filter they have, kept by this process as each card's. A folder listed that has been renamed or
 * deleted elsewhere leaves the list as it is until the app hands over the paths as they are now. */
export async function fetchLists(ids: string[] = cards()): Promise<void> {
  const kept = app();
  const session = kept.session;
  if (session === undefined) {
    return;
  }
  const next = ids.filter((id) => card(id)?.kind === 'next');
  // By the filter, as JSON: the same for those with none.
  const filters = new Map<string, string[]>();
  for (const id of next) {
    const key = JSON.stringify(kept.filters[id] ?? new Object());
    filters.set(key, [...(filters.get(key) ?? []), id]);
  }
  for (const by of filters.values()) {
    const filter: Chosen = kept.filters[by[0]] ?? {};
    let read: Read;
    try {
      read = JSON.parse(await post(session, '/tools/next', new NextArgs(filter, new Date()))) as Read;
    } catch (e) {
      if (e instanceof HttpError && e.status === 404 && filter.folders !== undefined) {
        continue;
      }
      throw e as Error;
    }
    const tasks = read.data.tasks;
    for (const id of by) {
      keepList(id, {
        chosen: filter.chosen,
        data: dataOf(session),
        seq: read.seq,
        at: Date.now(),
        tasks: tasks,
        more: read.data.total - tasks.length,
        nextStart: read.data.next_start,
      });
    }
  }
}
