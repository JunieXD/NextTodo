// The app's pages (docs/ui/pages.md): its own, “接下来”, 已完成, 日历, 文件夹 and 设置, the plugins' pages here and those of the
// filters kept, and among them in the sidebar the plugins' panels there, as this device arranges them for each user in the
// sidebar and on a phone's tab bar (page-order.ts).

import { CalendarOff, CalendarRange, Inbox, Snail, Star, Sunrise, UserRound } from "lucide-react";
import { useCallback, useLayoutEffect, useRef } from "react";
import { v7 as uuidv7 } from "uuid";
import { Redirect, useLocation, useSearchParams } from "wouter";
import { beside } from "../api/http";
import type { Filter } from "../api/types/Filter";
import type { FilterPageId } from "../api/types/FilterPageId";
import { inPanel } from "../desktop";
import { type PluginPageOf, keyOf, pagesOf, useRunning } from "../plugins/here";
import { tr } from "../i18n";
import { keep, read, useKept } from "../kept";
import type { Board } from "../domain/board";
import { MAX_FILTERS, type PagedFilter, pagedFilters, sameFilter, savedFilter } from "../next-filter";
import { usePageNames } from "../page-names";
import { prefsOf } from "../prefs";
import { useBuiltIn, usePrefs, useSetPrefs, useView } from "../session";
import { useFeedback } from "../ui/feedback";
import { useWide } from "../ui/hooks";
import { CalendarDays, CircleCheck, Done, Folder, Hourglass, Icon, ListFilter, Settings, Tag, Today } from "../ui/icons";
import { leadEmoji } from "../domain/text";
import { EmojiGlyph } from "./folder-look";
import { filterAt, filterUrl, folderUrl, pluginPageUrl, settingsUrl } from "./nav";
import { KEPT, type Kept, type KeptTabs, MORE, OWN, type Own, type Place, SIDEBAR, TABS, arranged, arrangedAs, behindAs, filterKey, isPanelKey, keyAt, panelKey, tabsOf } from "./page-order";
import { type PanelOf, panelsAt, useKeptPanels } from "./PluginPanels";
import { PluginIcon, named } from "./PluginPages";

/** A page here: NextTodo's own, a plugin's, or a filter's. */
export type Page = Own | PluginPageOf | PagedFilter;

/** Among the pages: one, a plugin's panel in the sidebar, or 更多. */
export type Entry = Page | PanelOf | typeof MORE;

const ICONS: Record<Own, typeof Folder> = { next: CircleCheck, done: Done, calendar: CalendarDays, folders: Folder, settings: Settings };
const DUE_ICONS = { today: Today, tomorrow: Sunrise, week: CalendarRange, none: CalendarOff };

export const isPanel = (e: Entry): e is PanelOf => typeof e !== "string" && "panel" in e;
export const isPlugins = (e: Entry): e is PluginPageOf => typeof e !== "string" && "plugin" in e && !isPanel(e);
export const isPage = (e: Entry): e is Page => e !== MORE && !isPanel(e);

export const pageKey = (e: Entry): string => (typeof e === "string" ? e : isPanel(e) ? panelKey(e.key) : isPlugins(e) ? keyOf(e) : filterKey(e.page));

const OWN_URLS: Record<Own, () => string> = { next: () => "/", done: () => "/done", calendar: () => "/calendar", folders: () => folderUrl(null), settings: () => settingsUrl() };

export function pageUrl(p: Page): string {
  if (typeof p !== "string") return isPlugins(p) ? pluginPageUrl(p.plugin.id, p.page.id) : filterUrl(p.page);
  return OWN_URLS[p]();
}

const OWN_TITLES: Record<Own, string> = { next: tr("接下来"), done: tr("已完成"), calendar: tr("日历"), folders: tr("文件夹"), settings: tr("设置") };

/** What page `p` is called beside its icon: a filter without the emoji that is it. */
export function pageTitle(p: Page): string {
  if (typeof p !== "string") return isPlugins(p) ? named(p).title : (leadEmoji(p.name)?.rest ?? p.name);
  return OWN_TITLES[p];
}

/** A filter's icon, by the first of what it picks by that has one (docs/ui/pages.md#图标). */
function filterIcon({ due, folders, direct, starred, tags, state, idle, assignee }: PagedFilter) {
  if (due) return DUE_ICONS[due];
  if (direct && (!folders?.length || (folders.length === 1 && folders[0] === null))) return Inbox;
  if (starred) return Star;
  if (tags?.length) return Tag;
  return state === "waiting" ? Hourglass : assignee !== undefined ? UserRound : idle ? Snail : ListFilter;
}

export function PageIcon({ p, size }: { p: Page; size: number }) {
  if (typeof p === "string") return <Icon of={ICONS[p]} size={size} />;
  if (isPlugins(p)) return <PluginIcon k={p.plugin.package!} path={p.page.icon} size={size} />;
  const named = leadEmoji(p.name);
  return named ? <EmojiGlyph of={named.emoji} size={size} /> : <Icon of={filterIcon(p)} size={size} />;
}

/** How this device arranges the pages of `place`, `standard` till changed, and how to change it. */
function useKeptPages<K extends Kept>(place: Place, standard: K): [K, (change: Partial<K>) => void] {
  const { board } = useView();
  const key = KEPT[place] + board.me;
  const [kept] = useKept(key);
  // Onto what is kept as it is changed: another window may have changed something else just before.
  const change = useCallback((change: Partial<K>) => keep(key, JSON.stringify({ ...standard, ...read<K>(key), ...change })), [key, standard]);
  return [{ ...standard, ...(kept && JSON.parse(kept)) }, change];
}

/** The pages here by key, a plugin's panels in the sidebar after its pages; and which are there to show: not “接下来” nor the calendar
 * with their plugins off here, nor a panel turned off. */
function useHere() {
  const plugins = useRunning();
  const [names] = usePageNames();
  const [{ hidden: off }] = useKeptPanels();
  const filters = pagedFilters(usePrefs().filters);
  const builtIn: Partial<Record<string, boolean>> = { next: useBuiltIn("next"), calendar: useBuiltIn("calendar") };
  const theirs = plugins.flatMap((p) => [...pagesOf(p, names), ...panelsAt([p], "sidebar", [])]);
  const pages = new Map<string, Page | PanelOf>([...OWN, ...theirs, ...filters].map((p) => [pageKey(p), p]));
  return { pages, there: (k: string) => builtIn[k] ?? !(isPanelKey(k) && off.some((key) => panelKey(key) === k)) };
}

/** What a place has of the pages: those `here`, in the two parts as the settings list them, those not shown too; and those `shown`,
 * 更多 only with any in it. */
function placed(pages: Map<string, Page | PanelOf>, kept: Kept, here: string[], { first, more }: { first: string[]; more: string[] }, shows: (k: string) => boolean, group = true) {
  const entry = (k: string): Entry => (k === MORE ? k : pages.get(k)!);
  const behind = more.filter(shows);
  return {
    kept,
    here,
    first: first.map(entry),
    more: more.map((k) => pages.get(k)!),
    shows,
    shown: { first: first.filter((k) => (k === MORE ? group && behind.length > 0 : shows(k))).map(entry), more: behind.map((k) => pages.get(k)!) },
  };
}

/** The sidebar's pages and panels, but for 设置, at its foot. */
export function useSidebarPages() {
  const { pages, there } = useHere();
  const [kept, change] = useKeptPages("sidebar", SIDEBAR);
  const here = [...pages.keys()].filter((k) => k !== "settings");
  return { ...placed(pages, kept, here, arranged(kept, here), (k) => there(k) && !kept.hidden.includes(k)), change };
}

/** The pages of a phone's tab bar: whether it has 更多, `on`, and whether one not shown on it `fits`; and `last`, the page 更多 shows
 * while none behind it is open: the one opened last, else the one it took the place of, else its only one. */
export function useTabPages() {
  const { pages, there } = useHere();
  const [kept, change] = useKeptPages<KeptTabs>("tabs", TABS);
  const here = [...pages.keys()].filter((k) => !isPanelKey(k));
  const shows = (k: string) => there(k) && !kept.hidden.includes(k);
  const { on, past, fits, ...parts } = tabsOf(kept, here, shows);
  const all = placed(pages, kept, here, parts, shows, on);
  const behind = all.shown.more.map(pageKey);
  const last = [kept.last, past[0]].find((k) => k !== undefined && behind.includes(k)) ?? (behind.length === 1 ? behind[0] : undefined);
  return {
    ...all,
    change,
    on,
    fits,
    last: last === undefined ? undefined : (pages.get(last) as Page),
    /** Whether each has its name under its icon. */
    named: kept.named !== false,
    /** Whether 已完成 is a page of its own there, rather than one gone into from another. */
    done: shows("done") && (parts.first.includes("done") || on),
    /** Puts the pages behind 更多 shown, by key, in the order `now`. */
    arrange: (now: string[]) => change(behindAs(kept, here, { more: parts.more, past }, now)),
  };
}

/** The address of the first page shown but 设置, of a phone's tab bar before the sidebar: in place of 更多 the first in it, or the one
 * it shows on the tab bar; 文件夹 without any. */
export function useHome(): string {
  const wide = useWide();
  const side = useSidebarPages();
  const tabs = useTabPages();
  const onTabs = [...tabs.shown.first.flatMap((e) => (e === MORE ? (tabs.last ?? []) : e)), ...(tabs.on ? tabs.shown.more : [])];
  const all = [...(wide ? [] : onTabs), ...side.shown.first.flatMap((e) => (e === MORE ? side.shown.more : e))];
  return pageUrl(all.find((p) => isPage(p) && p !== "settings") ?? "folders");
}

/** The page of a filter `location` asks for: none where it asks for none; `null` where that filter is gone or no
 * longer a page. */
export function useFilterPageAt(location: string): PagedFilter | null | undefined {
  const page = filterAt(location);
  const filters = pagedFilters(usePrefs().filters);
  return page === undefined ? undefined : (filters.find((f) => f.page === page) ?? null);
}

/** Gives the page of a filter just made one its place in the sidebar, before 更多 and the folders; the tab bar has it behind 更多,
 * last, as any page new here (docs/ui/pages.md#添加). */
export function usePlacePage(): (page: FilterPageId) => void {
  const { first, more, here, kept, change } = useSidebarPages();
  return (page) => {
    const keys = first.map(pageKey);
    const at = keys.findIndex((k) => k === MORE || k === "folders");
    change(arrangedAs(kept, here, { first: [...keys.slice(0, at), filterKey(page), ...keys.slice(at)], more: more.map(pageKey) }));
  };
}

/** What picks the starred tasks, as a page (docs/design/tags.md#星标). */
export const STARRED: Filter = { name: tr("标星", { context: "filter" }), starred: true };

/** The filter kept that picks what the common one `f` does, by whatever name; else `f`, named so that it can be kept. */
export function ownFilter(board: Board, f: Filter): Filter {
  const saved = prefsOf(board).filters ?? [];
  return saved.find((x) => sameFilter(savedFilter(board, x), savedFilter(board, f))) ?? { ...f, name: freeName(saved, f.name) };
}

/** `name`, or beside another of the filters `saved` so named, numbered. */
function freeName(saved: Filter[], name: string, n = 1): string {
  const numbered = n > 1 ? `${name} ${n}` : name;
  return saved.some((x) => x.name === numbered) ? freeName(saved, name, n + 1) : numbered;
}

/** Keeps filter `f` as a page, or one kept by its name already; whether it is. */
export function useAddPage() {
  const saved = usePrefs().filters ?? [];
  const setPrefs = useSetPrefs();
  const place = usePlacePage();
  const { snack } = useFeedback();
  return (f: Filter) => {
    const kept = saved.some((x) => x.name === f.name);
    if (!kept && saved.length >= MAX_FILTERS) {
      snack(tr("最多保存 {{MAX_FILTERS}} 个筛选", { MAX_FILTERS }));
      return false;
    }
    const page = uuidv7();
    if (!setPrefs({ filters: kept ? saved.map((x) => (x.name === f.name ? { ...x, page } : x)) : [...saved, { ...f, page }] })) return false;
    place(page);
    snack(tr("已将“{{name}}”添加到左栏", { name: f.name }));
    return true;
  };
}

/** As the main window opens at `/`, the app's address without more, home, which may be another page than “接下来”. */
export function OpenHome() {
  const [location, navigate] = useLocation();
  const [params] = useSearchParams();
  const home = useHome();
  const opened = useRef(location === "/" && !params.toString());
  useLayoutEffect(() => {
    if (opened.current && home !== "/") navigate(home, { replace: true });
    opened.current = false;
  }, [home, navigate]);
  return null;
}

/** Whether the main window at `location` goes home at once: at an address of “接下来” with it off here. What takes an
 * address's parameters waits till it is there, not to send it back. */
export function useGoingHome(location: string): boolean {
  const next = useBuiltIn("next");
  const calendar = useBuiltIn("calendar");
  return !next && keyAt(location, { next, calendar, done: true }) === "next" && !inPanel && !beside;
}

/** In place of “接下来” off here: home, with the address's parameters; quick add, to the root's. */
export function NextGone() {
  const [params] = useSearchParams();
  const home = useHome();
  const search = params.toString();
  return <Redirect to={params.has("add") ? `${folderUrl(null)}?${search}` : search ? `${home}?${search}` : home} replace />;
}
