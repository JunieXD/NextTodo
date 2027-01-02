import { window } from '@kit.ArkUI';
import { deviceInfo } from '@kit.BasicServicesKit';
import { formInfo, formProvider } from '@kit.FormKit';
import { Shell } from '../shell/Shell';
import { clock } from '../widgets/Clock';
import { draw, tell, ticking } from '../widgets/Draw';
import { fetchLists, forUser } from '../widgets/Fetch';
import { named, remove, removePictures, write, writePicture } from '../widgets/Files';
import {
  app, AppKept, card, cards, Chosen, Completing, dataOf, FilterPage, forgetCards, keepCards, keepList, listOf, Look, Picked, Pictured, PictureButton,
  PluginCard, settle, Switch, updateApp, writtenText,
} from '../widgets/Kept';
import { Stilled, Ticked } from '../widgets/Said';
import { widthOf } from '../widgets/Titles';
import { complete, flush, Refused, Sent, takeOver } from './Changes';
import { openLocal, writeOut } from './Local';
import { localOn, session } from './Preferences';
import { Args } from './Plugin';
import { words } from './Words';
import { failed } from '../widgets/RunLog';

/** The cards on the home screen, as the app's page sees them (docs/harmonyos.md#小组件): it hands their lists,
 * colours and look to them through the files of `widgets/`, and completes the tasks ticked off on them. */

/** As `PlacedWidget` in `apps/web/src/mobile.ts`: its id the system's, a 64-bit number as a string. */
class PlacedWidget {
  id: string;
  kind: string;
  name?: string;
  filter?: string;
  card?: Picked;
  later?: boolean;
  titled?: boolean;
  ended?: boolean;
  size?: Size;

  constructor(id: string, kind: string, name?: string, filter?: string, card?: Picked, shows?: Shows, size?: Size) {
    this.id = id;
    this.kind = kind;
    this.name = name;
    this.filter = filter;
    this.card = card;
    this.later = shows?.later;
    this.titled = shows?.titled;
    this.ended = shows?.ended;
    this.size = size;
  }
}

interface Size {
  width: number;
  height: number;
}

interface Shows {
  later: boolean;
  titled?: boolean;
  ended?: boolean;
}

/** Whether the system has a page to add cards from (`addWidget`): from HarmonyOS 5.1 (API 18) on. */
export const addsCards: boolean = deviceInfo.sdkApiVersion >= 18;

class PlacedWidgets {
  widgets: PlacedWidget[];
  adds: boolean = addsCards;

  constructor(widgets: PlacedWidget[]) {
    this.widgets = widgets;
  }
}

class Answered {
  answered: boolean = true;
}

/** The cards on the home screen, in the order they were put there, each with what it lists. */
export async function widgets(): Promise<PlacedWidgets> {
  const kept = app();
  const placed = cards().filter((id) => !card(id)?.offered).map((id) => {
    const c = card(id);
    const kind = c?.kind ?? '';
    return new PlacedWidget(id, kind, kept.names?.[id], kept.filters[id]?.chosen, kept.picked?.[id],
      kind === 'next' || kind === 'card' ? undefined : showsOf(id, kept, kind === 'month'),
      c !== undefined && kind === 'card' ? { width: Math.round(widthOf(c)), height: Math.round(c.height) } : undefined);
  }).filter((w) => w.kind !== '');
  placed.sort((a, b) => (card(a.id)?.placed ?? 0) - (card(b.id)?.placed ?? 0));
  return new PlacedWidgets(placed);
}

/** Opens the system's page of the app's cards at `kind`'s, in the size it is put up in (`form_config.json`), over the app; until
 * it is closed again, a card put up or not. */
export async function addWidget(args: Args): Promise<Answered> {
  const kind = args['kind'] as string;
  const dimension = kind === 'card' ? formInfo.FormDimension.Dimension_2_2
    : kind === 'next' || kind === 'agenda' ? formInfo.FormDimension.Dimension_2_4 : formInfo.FormDimension.Dimension_4_4;
  const parameters: Record<string, Object> = {
    'ohos.extra.param.key.form_dimension': dimension,
    'ohos.extra.param.key.form_name': kind,
    'ohos.extra.param.key.module_name': 'entry',
  };
  formProvider.openFormManager({ bundleName: Shell.context.abilityInfo.bundleName, abilityName: 'Widgets', parameters: parameters });
  await new Promise<void>((resolve) => {
    // It takes the focus from the window, which has it again then.
    const heard = (event: window.WindowEventType): void => {
      if (event === window.WindowEventType.WINDOW_ACTIVE) {
        Shell.window.off('windowEvent', heard);
        resolve();
      }
    };
    Shell.window.on('windowEvent', heard);
  });
  return new Answered();
}

/** Has the cards `ids` list all they do again, whatever folder each was switched to. */
function unswitch(kept: AppKept, ids: string[]): void {
  const since = kept.since ?? {};
  ids.forEach((id) => {
    since[id] = Date.now();
  });
  kept.since = since;
}

/** Has the card `id` list what `filter` lets through, as `chosenFilter` gives it, its fetches asking for
 * what it has as the tools take it (`Chosen`): the next list the page hands over is of it. */
export async function setWidgetFilter(args: Args): Promise<undefined> {
  const id = `${args['id']}`;
  updateApp((k) => {
    unswitch(k, [id]);
    k.filters[id] = {
      chosen: args['filter'] as string | undefined,
      folders: args['folders'] as string[] | undefined,
      except_folders: args['except_folders'] as string[] | undefined,
      direct: args['direct'] as boolean | undefined,
      starred: args['starred'] as boolean | undefined,
      tags: args['tags'] as string[] | undefined,
      except_tags: args['except_tags'] as string[] | undefined,
      within: args['within'] as number | undefined,
      due: args['due'] as string | undefined,
      undated: args['undated'] as boolean | undefined,
      page: args['page'] as FilterPage | undefined,
    };
  });
  // Its title may change.
  await draw([id]);
  return undefined;
}

/** Gives the card `id` the name `name`, none for its kind's (docs/android/widgets.md#小组件的设置). */
export async function setWidgetName(args: Args): Promise<undefined> {
  const id = `${args['id']}`;
  const name = args['name'] as string | undefined;
  updateApp((k) => {
    const was = k.names ?? {};
    const names: Record<string, string> = {};
    for (const other of Object.keys(was)) {
      if (other !== id) {
        names[other] = was[other];
      }
    }
    if (name !== undefined) {
      names[id] = name;
    }
    k.names = names;
  });
  await draw([id]);
  return undefined;
}

/** What the calendar's card `id` shows, all by default; a `month`'s, whether it writes titles and with them what has ended too. */
function showsOf(id: string, kept: AppKept, month: boolean): Shows {
  const later = kept.later?.[id] ?? true;
  return month ? { later: later, titled: kept.titled?.[id] ?? true, ended: kept.ended?.[id] ?? true } : { later: later };
}

/** Has the calendar's card `id` show, or not, those of `later`, `titled` and `ended` that are given (`showsOf`). */
export async function setWidgetShows(args: Args): Promise<undefined> {
  const id = `${args['id']}`;
  const to = (kept: Record<string, boolean> | undefined, part: string): Record<string, boolean> => {
    const all = kept ?? {};
    if (args[part] !== undefined) {
      all[id] = args[part] as boolean;
    }
    return all;
  };
  updateApp((k) => {
    k.later = to(k.later, 'later');
    k.titled = to(k.titled, 'titled');
    k.ended = to(k.ended, 'ended');
  });
  await draw([id]);
  return undefined;
}

/** Has the “插件卡片” card `id` show card `name` of `plugin` (docs/android/widgets.md#插件卡片). */
export async function setWidgetCard(args: Args): Promise<undefined> {
  const id = `${args['id']}`;
  const picked: Picked = { plugin: args['plugin'] as string, name: args['name'] as string };
  updateApp((k) => {
    const all = k.picked ?? {};
    all[id] = picked;
    k.picked = all;
  });
  await draw([id]);
  return undefined;
}

/** A list the page hands over (`widgetLists`): the tasks of those with the filter `filter`, what they fetch by
 * (`Chosen`), and what they can be switched to. */
interface PageList {
  filter?: string;
  folders?: string[];
  except_folders?: string[];
  direct?: boolean;
  starred?: boolean;
  tags?: string[];
  except_tags?: string[];
  within?: number;
  due?: string;
  undated?: boolean;
  page?: FilterPage;
  /** In the shape of the `next` tool's data's, and the `agenda` tool's data. */
  tasks?: Object[];
  /** Of a plugin's card, what it lists of its own before them. */
  rows?: Object[];
  tasks_switch?: Switch;
  agenda?: Object;
  agenda_switch?: Switch;
}

class PageTasks {
  tasks: Object[];
  rows?: Object[];

  constructor(tasks: Object[], rows?: Object[]) {
    this.tasks = tasks;
    this.rows = rows;
  }
}

/** What a card says, its `html`, its `plugin`'s, drawn for the “插件卡片” card `id`, by day and by night, as `data:` addresses, with the
 * buttons on it (`CardPicture` in `apps/web/src/mobile/widgets.ts`). */
interface PagePicture {
  id: string;
  plugin: string;
  html: string;
  day: string;
  night: string;
  buttons: PictureButton[];
}

/** The pictures of the cards `ids`: those `given`, written for them to show; of the others, the ones they `had`. */
function pictures(ids: string[], given: PagePicture[], had: Record<string, Pictured[]>): Record<string, Pictured[]> {
  const at = Date.now();
  const png = (url: string): string => url.slice(url.indexOf(',') + 1);
  const drawn: Record<string, Pictured[]> = {};
  for (const id of ids) {
    const written = given.filter((g) => g.id === id).map((p, i): Pictured => {
      // Another name each time, which the system goes by to read a picture again.
      const name = `picture-${id}-${at}-${i}`;
      writePicture(`${name}-day`, png(p.day));
      writePicture(`${name}-night`, png(p.night));
      return { plugin: p.plugin, html: p.html, day: `${name}-day`, night: `${name}-night`, buttons: p.buttons };
    });
    if (written.length > 0) {
      drawn[id] = written;
    } else if (had[id] !== undefined) {
      drawn[id] = had[id];
    }
  }
  return drawn;
}

/** The page's lists, `lists` as JSON, as of the change `seq` its copy has, and when the next task starts:
 * each card takes that of its filter, unless the one it has is as of a later change; and the plugins' cards, `cards`
 * as JSON, which the “插件卡片” cards take likewise, of the plugins on the device, `names` as JSON, with those of
 * `cardPictures`, as JSON too, that are drawn anew. */
export async function updateWidgets(args: Args): Promise<undefined> {
  const lists = JSON.parse(args['lists'] as string) as PageList[];
  const seq = args['seq'] as number | undefined;
  const now = session();
  const ids = cards();
  updateApp((k) => {
    k.session = now;
    k.plugins = args['plugins'] as string[];
    k.cardPlugins = Object.keys(JSON.parse(args['names'] as string) as Record<string, string>);
    k.cardsHtml = args['cardsHtml'] as boolean;
    // Those of cards gone go.
    const filters: Record<string, Chosen> = {};
    const switches: Record<string, Switch> = {};
    const picked: Record<string, Picked> = {};
    const names: Record<string, string> = {};
    const later: Record<string, boolean> = {};
    const titled: Record<string, boolean> = {};
    const ended: Record<string, boolean> = {};
    const since: Record<string, number> = {};
    for (const id of ids) {
      const shows = k.picked?.[id];
      if (shows !== undefined) {
        picked[id] = shows;
      }
      const name = k.names?.[id];
      if (name !== undefined) {
        names[id] = name;
      }
      if (k.later?.[id] === false) {
        later[id] = false;
      }
      if (k.titled?.[id] === false) {
        titled[id] = false;
      }
      if (k.ended?.[id] === false) {
        ended[id] = false;
      }
      const at = k.since?.[id];
      if (at !== undefined) {
        since[id] = at;
      }
    }
    k.picked = picked;
    k.names = names;
    k.later = later;
    k.titled = titled;
    k.ended = ended;
    k.since = since;
    k.pictures = pictures(ids, JSON.parse(args['cardPictures'] as string | undefined ?? '[]') as PagePicture[], k.pictures ?? {});
    const listing = ids.filter((id) => card(id)?.kind !== 'card');
    for (const id of listing) {
      const chosen = k.filters[id];
      const list = lists.find((l) => l.filter === chosen?.chosen);
      // A “接下来” card's tasks, the others' agenda.
      const next = card(id)?.kind === 'next';
      const tasks = next ? list?.tasks : undefined;
      const agenda = next ? undefined : list?.agenda;
      if (now !== undefined && list !== undefined && (tasks !== undefined || agenda !== undefined)) {
        // The paths of its folders as they are now.
        filters[id] = {
          chosen: list.filter,
          folders: list.folders,
          except_folders: list.except_folders,
          direct: list.direct,
          starred: list.starred,
          tags: list.tags,
          except_tags: list.except_tags,
          within: list.within,
          due: list.due,
          undated: list.undated,
          page: list.page,
        };
        const to = next ? list.tasks_switch : list.agenda_switch;
        if (to !== undefined) {
          switches[id] = to;
        }
        keepList(id, {
          chosen: list.filter,
          data: dataOf(now),
          seq: seq,
          at: Date.now(),
          list: JSON.stringify(agenda ?? new PageTasks(tasks ?? [], list.rows)),
          nextStart: args['nextStart'] as string | undefined,
        });
      } else if (chosen !== undefined) {
        filters[id] = chosen;
      }
    }
    k.filters = filters;
    k.switches = switches;
    if (seq !== undefined) {
      k.done = settle(k.done, seq);
    }
  });
  named('list-app-').filter((id) => !ids.includes(id)).forEach((id) => remove(`list-app-${id}`));
  if (now !== undefined) {
    keepCards({ data: dataOf(now), seq: seq, at: Date.now(), cards: JSON.parse(args['cards'] as string) as PluginCard[] });
  }
  await draw();
  removePictures(Object.values(app().pictures ?? {}).flat().flatMap((p) => [p.day, p.night]));
  return undefined;
}

/** Empties the cards: signed out. */
export async function clearWidgets(): Promise<undefined> {
  updateApp((k) => {
    k.session = undefined;
    k.done = {};
    k.plugins = undefined;
    k.cardPlugins = undefined;
    k.switches = undefined;
    unswitch(k, cards());
    k.pictures = undefined;
  });
  named('list-app-').forEach((id) => remove(`list-app-${id}`));
  forgetCards();
  await draw();
  removePictures([]);
  return undefined;
}

/** What is written with each day (`widgetDays`), `days` as JSON: for the cards that show days. */
export async function updateDays(args: Args): Promise<undefined> {
  const days = JSON.parse(args['days'] as string) as Object;
  // The app hands them over each time it starts: drawn again only as they change, as on Android.
  if (JSON.stringify(days) === writtenText()) {
    return undefined;
  }
  write('days', days);
  await draw();
  return undefined;
}

export async function updateColors(args: Args): Promise<undefined> {
  updateApp((k) => {
    k.colors = JSON.parse(args['colors'] as string) as Object;
  });
  await draw();
  return undefined;
}

export async function updateCountdown(args: Args): Promise<undefined> {
  updateApp((k) => {
    k.countdown = args['on'] as boolean;
    k.countdownTags = args['tags'] as string[];
  });
  await draw();
  return undefined;
}

export const widgetLook = async (): Promise<Look> => app().look;

export async function setWidgetLook(args: Args): Promise<undefined> {
  const look: Look = {
    background: args['background'] as string,
    opacity: args['opacity'] as number,
    text: args['text'] as string,
    title: args['title'] as boolean,
    refresh: args['refresh'] as boolean,
    add: args['add'] as boolean,
    size: args['size'] as string,
    week: args['week'] as string,
    folders: args['folders'] as string,
    due: args['due'] as string,
  };
  updateApp((k) => {
    k.look = look;
    if (!look.title) {
      // Nowhere to switch back.
      unswitch(k, cards());
    }
  });
  await draw();
  return undefined;
}

/** The page's language, which the cards speak too. */
export async function speak(language: string): Promise<void> {
  updateApp((k) => {
    k.language = language;
  });
  await draw();
}

/** The time zone the page goes by, which the cards do too; `undefined` for the phone's. */
export async function goBy(zone: string | undefined): Promise<void> {
  updateApp((k) => {
    k.zone = zone;
  });
  await draw();
}

/** The changes the cards made for `user` and could not send yet, which the page takes in; sent from here
 * too, as soon as can be. */
export async function takeChanges(args: Args): Promise<Changes> {
  const changes = new Changes(await takeOver(args['user'] as string));
  flush().catch((e: Error) => failed('changes not sent', e));
  return changes;
}

class Changes {
  changes: string;

  constructor(changes: string) {
    this.changes = changes;
  }
}

/** How long a task ticked off stays in the list, as in the app (`apps/web/src/views/marks.tsx`). */
const LINGER_MS = 1200;

/** Completes the task a card's circle was tapped for (docs/android.md#原生发出的改动), the system having
 * started the app's process in the background should it not be running: in local mode, the server first.
 * The task shows done at once, and stays a moment before it goes, as in the app; the lists are fetched
 * again after. Turned down, it shows again, and the cards say why. */
export async function completeFromCard(c: Completing): Promise<void> {
  if (localOn()) {
    await openLocal();
  }
  const now = session();
  if (now === undefined) {
    return;
  }
  updateApp((k) => {
    k.session = now;
  });
  const kept = app();
  const start = Date.now();
  const lists = new Map<string, Stilled>();
  for (const id of cards()) {
    // As it is shown, should others be completed already.
    const still = Array.from(ticking.values()).find((t) => t.token === now.token && t.lists.has(id))?.lists.get(id);
    const list = listOf(id, kept);
    if (still !== undefined) {
      lists.set(id, still);
    } else if (list !== undefined) {
      lists.set(id, { list: list, done: kept.done });
    }
  }
  const mine: Ticked = { occurrence: c.occurrence, token: now.token, lists: lists, done: false };
  ticking.set(c.task, mine);
  await draw();
  let outcome: Sent | Refused | undefined = undefined;
  try {
    const done = await complete(c);
    if (!(done instanceof Refused)) {
      await new Promise<void>((linger) => setTimeout(linger, LINGER_MS - (Date.now() - start)));
      mine.done = true;
    }
    outcome = done instanceof Sent || done instanceof Refused ? done : undefined;
  } finally {
    // Done, it is gone from the lists shown while others are being completed; then they are as they are kept. Signed in again, the same
    // task may have been ticked off in the new session meanwhile.
    if (!mine.done && ticking.get(c.task) === mine) {
      ticking.delete(c.task);
    }
    if (Array.from(ticking.values()).every((t) => t.done)) {
      ticking.clear();
    }
  }
  if (outcome instanceof Refused) {
    tell(outcome.message);
  } else if (outcome instanceof Sent) {
    // It goes, or comes back with its next time.
    await fetchLists().catch((e: Error) => tell(forUser(words(), words().getStringSync($r('app.string.refreshing').id), e)));
  }
  await draw();
  if (localOn()) {
    // Syncing through a drive, into it: the app may not come to the front to do so.
    writeOut();
  }
}
