import { BusinessError } from '@kit.BasicServicesKit';
import { resourceManager } from '@kit.LocalizationKit';
import { http } from '@kit.NetworkKit';
import { clock } from './Clock';
import { Files } from './Files';
import { app, card, cards, Chosen, dataOf, folderShown, keepCards, keepList, Listed, MOST_LISTED, Picked, PluginCard, Session } from './Kept';
import { isoDay, isoTime, Span, span } from './Said';
import { languageOf, speaking } from './Say';
import { failed } from './RunLog';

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
  failed(e instanceof HttpError ? `told the user of a failure, ${e.status}` : 'told the user of a failure', e);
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

/** What the tools take of every card: what `filter` lets through, the day and the time here, which starts go
 * by (docs/design/dates.md#可做时间). */
class ToolArgs {
  today: string;
  time: string;
  folders?: string[];
  except_folders?: string[];
  /** Only when set, as `plugins`. */
  direct?: boolean;
  starred?: boolean;
  tags?: string[];
  except_tags?: string[];
  /** Only with some: servers before it turn down arguments they don't know. */
  plugins?: string[];

  constructor(filter: Chosen, now: Date, plugins: string[]) {
    this.today = isoDay(now);
    this.time = isoTime(now);
    this.folders = filter.folders;
    this.except_folders = filter.except_folders;
    this.direct = filter.direct;
    this.starred = filter.starred;
    this.tags = filter.tags;
    this.except_tags = filter.except_tags;
    this.plugins = plugins.length > 0 ? plugins : undefined;
  }
}

class NextArgs extends ToolArgs {
  within?: number;
  due?: string;
  undated?: boolean;
  /** The page of a filter, by its name, with what can't be done yet, as it lists; or a plugin's card. */
  filter?: string;
  waiting?: boolean;
  card?: Picked;
  limit: number;

  constructor(filter: Chosen, now: Date, limit: number, plugins: string[]) {
    super(filter, now, plugins);
    this.within = filter.within;
    this.due = filter.due;
    this.undated = filter.undated;
    const page = filter.page;
    if (page?.plugin !== undefined) {
      this.card = { plugin: page.plugin, name: page.id };
    } else if (page !== undefined) {
      this.filter = page.name;
      this.waiting = true;
    }
    this.limit = limit;
  }
}

/** The agenda the cards keep (`span`), with what has ended, for the “月历” card. */
class AgendaArgs extends ToolArgs {
  from: string;
  days: number;
  done: boolean = true;

  constructor(filter: Chosen, now: Date, kept: Span, plugins: string[]) {
    super(filter, now, plugins);
    this.from = kept.from;
    this.days = kept.days;
  }
}

class CardsArgs {
  plugins: string[];
  /** Only where the server gives it: those before turn down arguments they don't know. */
  html?: boolean;

  constructor(plugins: string[], html: boolean) {
    this.plugins = plugins;
    this.html = html ? true : undefined;
  }
}

interface Read<T> {
  data: T;
  seq: number;
}

/** When the next task starts, of all. */
interface Starts {
  next_start?: string;
}

/** The most tasks the server gives. */
const SERVER_MOST = 500;

/** The list of the cards of the filter `filter`, “接下来” ones or not (`next`), as the server has it now, with the
 * badges and marks of `plugins`; of the “接下来” ones', the first tasks, or `all` it gives. */
async function fetchList(session: Session, next: boolean, filter: Chosen, plugins: string[], all: boolean): Promise<Listed> {
  const now = clock(app().zone);
  const answer = next ? await post(session, '/tools/next', new NextArgs(filter, now, all ? SERVER_MOST : MOST_LISTED, plugins)) :
    await post(session, '/tools/agenda', new AgendaArgs(filter, now, span(now), plugins));
  const read = JSON.parse(answer) as Read<Starts>;
  return { chosen: filter.chosen, data: dataOf(session), seq: read.seq, at: Date.now(), list: JSON.stringify(read.data), nextStart: read.data.next_start };
}

/** When the next task starts, of all, for the cards that tick tasks off or show which can be: the `next`
 * tool's, which the agenda has not. */
async function nextStart(session: Session): Promise<string | undefined> {
  const empty: Chosen = {};
  return (JSON.parse(await post(session, '/tools/next', new NextArgs(empty, clock(app().zone), 1, []))) as Read<Starts>).data.next_start;
}

/** Whether `a` and `b` are the same plugins: others handed over meanwhile, what was fetched is of those before. */
const samePlugins = (a: string[], b: string[]): boolean => a.length === b.length && a.every((p, i) => p === b[i]);

/** Fetches the lists of the cards `ids`, all by default, from the server when signed in: one for each kind
 * of list and filter they have, kept by this process as each card's; and, for the “插件卡片” cards, the cards of
 * the plugins on the device, should there be any. A folder listed, or a page shown, that has been renamed or deleted elsewhere leaves
 * the list as it is until the app hands over the paths as they are now. */
export async function fetchLists(ids: string[] = cards()): Promise<void> {
  const kept = app();
  const session = kept.session;
  if (session === undefined) {
    return;
  }
  // The session's, not another's handed over meanwhile.
  const plugins = kept.plugins ?? [];
  // By the kind of list and the filter, as JSON: the same for those with none.
  const lists = new Map<string, string[]>();
  for (const id of ids) {
    const c = card(id);
    if (c !== undefined && c.kind !== 'card') {
      const key = `${c.kind === 'next'} ${JSON.stringify(kept.filters[id] ?? new Object())}`;
      lists.set(key, [...(lists.get(key) ?? []), id]);
    }
  }
  // Those that tick tasks off, or show which can be.
  const start = ids.map((id) => card(id)?.kind).some((k) => k === 'week' || k === 'timeline' || k === 'month') ? await nextStart(session) : undefined;
  const here = kept.cardPlugins ?? [];
  if (here.length > 0 && ids.some((id) => card(id)?.kind === 'card')) {
    const read = JSON.parse(await post(session, '/tools/cards', new CardsArgs(here, kept.cardsHtml === true))) as Read<PluginCard[]>;
    if (samePlugins(app().cardPlugins ?? [], here)) {
      keepCards({ data: dataOf(session), seq: read.seq, at: Date.now(), cards: read.data });
    }
  }
  for (const by of lists.values()) {
    const filter: Chosen = kept.filters[by[0]] ?? {};
    const next = card(by[0])?.kind === 'next';
    // Gone, there is nothing to ask for.
    if (filter.page !== undefined && filter.page.name === undefined) {
      continue;
    }
    let list: Listed;
    try {
      // A card switched to a folder finds that folder's among them.
      list = await fetchList(session, next, filter, plugins, by.some((id) => folderShown(id, kept) !== undefined));
    } catch (e) {
      if (e instanceof HttpError && e.status === 404 && (filter.folders !== undefined || filter.except_folders !== undefined || filter.page !== undefined)) {
        continue;
      }
      throw e as Error;
    }
    if (!next) {
      list.nextStart = start;
    }
    if (!samePlugins(app().plugins ?? [], plugins)) {
      return;
    }
    by.forEach((id) => keepList(id, list));
  }
}
