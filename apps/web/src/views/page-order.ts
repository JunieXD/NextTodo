// How a device arranges the app's pages (docs/ui/pages.md#排列), which views/pages.tsx shows: apart, to be tested on its own. In
// two places, each arranged by itself: the sidebar, and a phone's tab bar. Each in two parts: what is in the place itself, and
// the others, in its 更多: a group in the sidebar, on the tab bar an item they are behind, while that is on.

import { keysFrom, read } from "../kept";
import { addedAt, attachmentsAt, filterAt } from "./nav";

/** NextTodo's own pages. */
export type Own = "next" | "done" | "calendar" | "folders" | "settings";

export const OWN: Own[] = ["next", "done", "calendar", "folders", "settings"];

export type Place = "sidebar" | "tabs";

/** 更多, kept among those in the place itself. */
export const MORE = "more";

/** The most the tab bar shows, 更多 among them; the sidebar has room for any. */
export const MAX = 5;

const isOwn = (k: string): k is Own => (OWN as string[]).includes(k);

/** The key of a plugin's panel in the sidebar, kept as `key` (PluginPanels.tsx): among the pages there, but no page. */
export const panelKey = (key: string) => `panel ${key}`;
export const isPanelKey = (k: string) => k.startsWith("panel ");

/** The page of the filter whose page's id is `page`. */
export const filterKey = (page: string) => `filter ${page}`;

const isPlugins = (k: string) => !isOwn(k) && !isPanelKey(k) && !k.startsWith(filterKey(""));

/** The key of the page the main window shows at `location`, its own pages' too: 已完成 where it is a page of its own there (`on.done`),
 * else it is “接下来”'s, as the tasks just added are, or with that off here 文件夹's; at an address of no page here, the calendar's
 * while it is off among them, “接下来”, which goes home while it is off too (views/pages.tsx). */
export function keyAt(location: string, on: { next: boolean; calendar: boolean; done: boolean }): string {
  if (location === "/done" && on.done) return "done";
  if (location === "/done" || addedAt(location) !== undefined) return on.next ? "next" : "folders";
  if (location === "/calendar" && on.calendar) return "calendar";
  if (location.startsWith("/folders") || attachmentsAt(location) !== undefined) return "folders";
  if (location.startsWith("/settings")) return "settings";
  const filter = filterAt(location);
  if (filter !== undefined) return filterKey(filter);
  const [, plugin, page] = /^\/plugins\/(.+)\/([^/]+)$/.exec(location) ?? [];
  return plugin ? `${plugin} ${page}` : "next";
}

/** What is kept of a place's pages on this device for each user, each by `pageKey`: those in the place itself, 更多 among them; the
 * order of the others, of those not here now too, which keep their place; and those not shown there. */
export interface Kept {
  first: string[];
  order: string[];
  hidden: string[];
}

/** The tab bar's besides: whether it has 更多, till turned on or off as `tabsOf` has it; the page behind it opened last, which
 * it shows; and whether the pages have their names under their icons, as they do till turned off. */
export interface KeptTabs extends Kept {
  more?: boolean;
  last?: string;
  named?: boolean;
}

/** As they are till arranged. The sidebar has 设置 at its foot, whatever the order; “接下来” has 已完成 on it, where the tab bar is. */
export const SIDEBAR: Kept = { first: ["next", "done", "calendar", MORE, "folders"], order: [], hidden: [] };
export const TABS: KeptTabs = { first: ["next", "calendar", "folders", MORE, "settings"], order: [], hidden: ["done"] };

type Parts = { first: string[]; more: string[] };

/** The pages `here`, by key, in the two parts `kept` has them: 更多 among the first, the others in their order, those never put in
 * it last. */
export function arranged(kept: Kept, here: string[]): Parts {
  const first = kept.first.filter((k) => k === MORE || here.includes(k));
  const at = (k: string) => (kept.order.includes(k) ? kept.order.indexOf(k) : kept.order.length);
  return { first, more: here.filter((k) => !first.includes(k)).sort((a, b) => at(a) - at(b)) };
}

/** The tab bar's of the pages `here`, `shows` which of them are shown on it, and whether it has 更多, `on`. Those `past` its room, of a
 * plugin back on here or making room for 更多, are first of the others. And whether page `k`, not shown on it, `fits`. */
export function tabsOf(kept: KeptTabs, here: string[], shows: (k: string) => boolean): Parts & { on: boolean; past: string[]; fits(k: string): boolean } {
  const { first, more } = arranged(kept, here);
  const drawn = first.filter((k) => k !== MORE && shows(k));
  const { on, past } = roomFor(drawn, more.filter(shows), kept.more);
  const parts = { first: first.filter((k) => !past.includes(k)), more: [...past, ...more] };
  return { ...parts, on, past, fits: (k) => !roomFor([...drawn, k], more.filter((m) => m !== k && shows(m)), kept.more).past.length };
}

/** Whether the tab bar has 更多, with the pages `drawn` on it and those shown `behind`: turned on or off (`more`), or till then with
 * a plugin's page behind it. It takes a place only with a page behind it. Those `past` the room are the last of the plugins', the
 * filters' and 已完成, which “接下来” has on it too: with NextTodo's own others and 更多 the bar is full. */
function roomFor(drawn: string[], behind: string[], more?: boolean): { on: boolean; past: string[] } {
  const over = (room: number) => (drawn.length > room ? drawn.filter((k) => !isOwn(k) || k === "done").slice(room - drawn.length) : []);
  const others = [...over(MAX), ...behind];
  const on = more ?? others.some(isPlugins);
  return { on, past: over(on && others.length ? MAX - 1 : MAX) };
}

/** What to keep for the pages `here` to be in the parts `now` from now on: those not here keep theirs, after the others. */
export function arrangedAs(kept: Kept, here: string[], now: Parts): Pick<Kept, "first" | "order"> {
  const absent = (keys: string[]) => keys.filter((k) => k !== MORE && !here.includes(k));
  return { first: [...now.first, ...absent(kept.first)], order: [...now.more, ...absent(kept.order)] };
}

/** What to keep for the pages shown behind 更多, of the tab bar's others `more`, to be in the order `now`: those not shown keep their places
 * among them, and those `past` its room theirs on the bar, for when there is room again, unless moved among the others. */
export function behindAs(kept: Kept, here: string[], { more, past }: { more: string[]; past: string[] }, now: string[]): Pick<Kept, "first" | "order"> {
  const next = now.values();
  const sorted = more.map((k) => (now.includes(k) ? next.next().value! : k));
  const moved = past.filter((k, i) => sorted[i] !== k);
  return { ...arrangedAs(kept, here, { first: [], more: sorted }), first: kept.first.filter((k) => !moved.includes(k)) };
}

/** Where row `from` of the settings' list of `place` may go, as places in the list without it: the list being the first part's
 * heading, its keys `first`, the other heading and the others, `more`; over the first heading, 0, is first under it. 更多, and in
 * the sidebar the folders, whose tree is no page to list in it, in the first part alone; into that only what `fits`. */
export function placesOf(place: Place, { first, more }: Parts, from: number, fits: boolean): number[] {
  const within = from <= first.length;
  // The other heading, in the list without the row: the places up to it are the first part's.
  const heading = within ? first.length : first.length + 1;
  const row = first[from - 1];
  const stays = row === MORE || (place === "sidebar" && row === "folders");
  return [...Array(first.length + more.length + 2).keys()].filter((p) => (stays ? p <= heading : p > heading || within || fits));
}

/** Where a page goes let go in the sidebar right after row `after`, none for first: in which part, and after which page there,
 * none for its first. The rows are those of the pages, by key, and the heading of the group of the others, `more`, by `MORE`:
 * after that it is the group's first, but with the group folded the next after it. */
export function spotAfter(after: string | undefined, more: string[], folded: boolean): { part: keyof Parts; after?: string } {
  if (after === MORE) return folded ? { part: "first", after } : { part: "more" };
  return { part: after !== undefined && more.includes(after) ? "more" : "first", after };
}

/** The two parts with page `key` at `spot` of them. */
export function putAt(now: Parts, key: string, { part, after }: ReturnType<typeof spotAfter>): Parts {
  const parts = { first: now.first.filter((k) => k !== key), more: now.more.filter((k) => k !== key) };
  parts[part].splice(after === undefined ? 0 : parts[part].indexOf(after) + 1, 0, key);
  return parts;
}

/** Where each place's are kept, before the user's id. */
export const KEPT: Record<Place, string> = { sidebar: "nexttodo.sidebar:", tabs: "nexttodo.tabbar:" };

/** Till 1.8 the two places had one order, of 1.2 under a name of its own: `bar` the first part of both, with the sidebar's 更多, `more`,
 * and the tab bar's, `tab`; on a phone the sidebar had the tab bar's first, then the others, and the tree of folders last. */
interface Was {
  bar?: string[];
  order: string[];
  hidden: string[];
  tab?: boolean;
  last?: string | null;
}
const WAS = "nexttodo.pages:";
const WAS_12 = "nexttodo.pluginPages:";

/** Takes over how each user here arranged the pages till 1.8, once: each place as it was. */
export function takeOverPages(wide: boolean) {
  for (const key of [...keysFrom(WAS_12), ...keysFrom(WAS)]) {
    const [user, old, was] = [key.slice(key.indexOf(":") + 1), key.startsWith(WAS_12), read<Was>(key)];
    // Another window may have just done it.
    if (!was) continue;
    const { bar = ["next", "calendar", MORE, "folders", "tab", "settings"], order, hidden, tab, last } = was;
    // The tab bar's 更多 was the only one in 1.2; not put anywhere since, it was where the page was that it took the place of on a full bar,
    // the last but NextTodo's own, or before 设置.
    const pages = bar.filter((k) => k !== MORE);
    const gave = pages.length >= MAX ? pages.findLast((k) => !isOwn(k)) : undefined;
    const mine = bar.includes("tab") ? pages.map((k) => (k === "tab" ? MORE : k)) : old ? bar : before(pages, MORE, gave ?? "settings");
    const own = ["next", "calendar", "folders", "settings"].filter((k) => !bar.includes(k) && !order.includes(k));
    const tabs: KeptTabs = { first: [...mine, ...own], order, hidden: [...hidden, ...TABS.hidden], ...(tab !== undefined && { more: tab }), ...(last && { last }) };
    // A computer's sidebar had the tree last in 1.2 too, wherever it was put.
    const side = [...bar, ...own].filter((k) => k !== "tab" && k !== "settings");
    const rest = side.filter((k) => k !== "folders");
    const listed = !wide ? [...rest.filter((k) => k !== MORE), MORE] : old ? rest : side;
    const first = before(listed.includes("folders") ? listed : [...listed, "folders"], MORE, "folders");
    const others = order.filter((k) => k !== "folders" && k !== "settings");
    const withDone = (keys: string[]) => keys.flatMap((k) => (k === "next" ? [k, "done"] : [k]));
    localStorage.setItem(KEPT.tabs + user, JSON.stringify(tabs));
    localStorage.setItem(KEPT.sidebar + user, JSON.stringify({ first: withDone(first), order: withDone(others), hidden } satisfies Kept));
    localStorage.removeItem(key);
  }
}

/** `keys` with `key`, should they lack it, before `at`, or last. */
const before = (keys: string[], key: string, at: string) =>
  keys.includes(key) ? keys : keys.includes(at) ? keys.flatMap((k) => (k === at ? [key, k] : [k])) : [...keys, key];
