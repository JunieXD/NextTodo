// The home-screen widgets: how each is set, and what they are handed (docs/android/widgets.md, docs/ios.md#小组件).

import { app, beside, inCard } from "../api/http";
import { windowless } from "../capacitor";
import type { CardHtml } from "../api/types/CardHtml";
import type { FileId } from "../api/types/FileId";
import type { Plugin } from "../api/types/Plugin";
import type { PluginId } from "../api/types/PluginId";
import type { Tag } from "../api/types/Tag";
import { builtInHere, markedRegion } from "../builtins";
import type { Board } from "../domain/board";
import type { FolderPalette } from "../domain/folder-color";
import { countdownTags, markedTags } from "../domain/tags";
import { type NativeLook, TEXT_SCALES, type WidgetLook, widgetColors } from "../domain/widget-look";
import { type PlacedWidget, setsWidgets } from "../mobile";
import { NextTodo } from "../native";
import { type WidgetFilter, chosenFilter, nextFilter, widgetFilter } from "../next-filter";
import { pluginsHere } from "../plugins/on-device";
import { sheetText, readPackage } from "../plugins/package";
import { pausedNow } from "../plugins/safety";
import { prefsOf, weekStartOf } from "../prefs";
import { givesCardHtml } from "../server-update";
import type { Session } from "../signed-in";
import type { PublicVariables } from "../theme";
import { installedName } from "../views/plugin-switches";
import { type PictureButton, cardButtons, cardPicture } from "./card-picture";
import { inTurn, session } from "./session";
import { type Calendars, type CardLook, everyList, facesOf, labelledFrom, nativeColors, serverFilter, widgetAsks, widgetCards, widgetDays, widgetLists } from "./widget-data";

/** Has the “插件卡片” widget `id` show card `name` of `plugin`. */
export async function setWidgetCard(id: PlacedWidget["id"], plugin: PluginId, name: string) {
  await NextTodo.setWidgetCard({ id, plugin, name });
  // Its picture, on HarmonyOS.
  session()?.changed();
}

/** Has the widgets look as `look` says. */
export async function setWidgetLook(look: WidgetLook) {
  await NextTodo.setWidgetLook(look);
  // The cards' pictures, on HarmonyOS.
  session()?.changed();
}

/** Has the widget `id` list what `chosen`, as `chosenFilter` or `showing` gives it, has, and hands it its list. */
export async function setWidgetFilter(board: Board, id: PlacedWidget["id"], chosen: string | undefined) {
  await NextTodo.setWidgetFilter({ id, filter: chosen, ...widgetAsks(board, chosen, pluginsHere(board, pausedNow())) });
  session()?.changed();
}

/** A tag renamed `from` → `to` keeps its place in the widgets' filters, as in the app's (`retagFilter`).
 * Returns how to put them back as they were, as the renaming is undone, each unless changed since. A
 * failure goes to `failed`. */
export function retagWidgets(board: Board, from: Tag, to: Tag, failed: (e: unknown) => void): () => void {
  if (!setsWidgets) return () => {};
  const renamed = (tags: Tag[], a: Tag, b: Tag) => [...new Set(tags.map((g) => (g === a ? b : g)))];
  const retag = (f: WidgetFilter, a: Tag, b: Tag) => ({ ...f, tags: renamed(f.tags, a, b), except_tags: renamed(f.except_tags, a, b) });
  // In turn, as another renaming may follow before this one is through.
  const done = inTurn(async () => {
    const { widgets } = await NextTodo.widgets();
    const had = widgets.filter((w) => {
      const f = widgetFilter(board, w.filter);
      return f.tags.includes(from) || f.except_tags.includes(from);
    });
    for (const w of had) await setWidgetFilter(board, w.id, chosenFilter(retag(widgetFilter(board, w.filter), from, to)));
    return had;
  });
  done.catch(failed);
  return () =>
    void inTurn(async () => {
      const had = await done;
      const now = new Map((await NextTodo.widgets()).widgets.map((w) => [w.id, w.filter]));
      for (const w of had) if (now.get(w.id) === chosenFilter(retag(widgetFilter(board, w.filter), from, to))) await setWidgetFilter(board, w.id, w.filter);
    }).catch(failed);
}

/** The widgets with their filters, those put there before they each had one taking “接下来”'s
 * (docs/android/widgets.md#小组件的设置). */
async function placedWidgets(board: Board): Promise<PlacedWidget[]> {
  const { widgets } = await NextTodo.widgets();
  const next = nextFilter(board);
  for (const w of widgets) if (w.inherits) await NextTodo.setWidgetFilter({ id: w.id, filter: chosenFilter(next), ...serverFilter(board, next) });
  return widgets.map((w) => (w.inherits ? { id: w.id, kind: w.kind, filter: chosenFilter(next) } : w));
}

/** The look here, light and dark, and the presets' colours, the widgets take their colours from, and the look as plugins
 * know it: given as the app starts. */
let look: () => NativeLook;
let palette: () => FolderPalette;
let variables: () => PublicVariables;

/** The widgets take their colours from `read` and `presets`, and what they draw of plugins' from `known`, anew each time
 * the look `changes`, as it is being picked too. */
export function paintWith(read: () => NativeLook, presets: () => FolderPalette, known: () => PublicVariables, changes: (l: () => void) => void) {
  look = read;
  palette = presets;
  variables = known;
  changes(() => session()?.changed());
}

/** What a card its plugin draws itself says, now or later, by its `html` and the `package` that is of, on the “插件卡片” widget `id`,
 * `size` large, on HarmonyOS. */
interface DrawnCard {
  id: PlacedWidget["id"];
  size: { width: number; height: number };
  plugin: PluginId;
  html: CardHtml;
  package: FileId;
}

/** What `widgets` show of the cards `plugins` draw themselves, with what they are to show later, there being no page to draw it then. */
const drawnCards = (board: Board, widgets: PlacedWidget[], plugins: Plugin[]): DrawnCard[] =>
  widgets.flatMap(({ id, card, size }) => {
    const from = plugins.find((p) => p.id === card?.plugin);
    const shown = board.snapshot.plugin_cards.find((c) => c.plugin === card?.plugin && c.name === card.name);
    if (!size || !from || !shown) return [];
    return [...new Set(facesOf(shown).flatMap((f) => f.html ?? []))].map((html) => ({ id, size, plugin: from.id, html, package: from.package!.file }));
  });

/** One drawn: a picture by day and one by night, as `data:` addresses, and the buttons on it that open the app. */
interface CardPicture extends Pick<DrawnCard, "id" | "plugin" | "html"> {
  day: string;
  night: string;
  buttons: PictureButton[];
}

/** `cards` drawn, `dress` telling with what and `worn` how the widgets look: not one whose style sheet is not read yet. */
async function picturesOf(cards: DrawnCard[], dress: CardLook, worn: WidgetLook): Promise<CardPicture[]> {
  const pictures: CardPicture[] = [];
  for (const { id, size, plugin, html, package: file } of cards) {
    const sheet = dress.sheets[file];
    if (sheet === null) continue;
    const drawn = (night: boolean) => {
      const c = widgetColors(worn, night, look());
      const inks = worn.text !== "auto" && { "--nt-text": c.text, "--nt-text-variant": c.secondary, "--nt-outline": c.done, "--nt-outline-variant": c.divider };
      return { html, sheet, variables: { ...dress[c.tone], ...inks }, ...size, scale: TEXT_SCALES[worn.size] };
    };
    pictures.push({ id, plugin, html, day: await cardPicture(drawn(false)), night: await cardPicture(drawn(true)), buttons: cardButtons(drawn(false)) });
  }
  return pictures;
}

/** Hands the widgets what they show of `board`, the local copy `signedIn` has as of the change `seq`: what lasts them
 * longer than the lists do, only as it changes. */
export function widgetFeed(signedIn: Session) {
  // What the widgets were last given to write with the days: from which day, and whether marking days off.
  let labelled: string | undefined;
  // And the colours they were last given, as JSON.
  let painted: string | undefined;
  // And what to draw plugins' cards with, or on HarmonyOS all their pictures were drawn of, as JSON.
  let dressed: string | undefined;
  // The style sheets those go with, by their packages: `null` for one on its way, which comes as a change of its own. Not
  // waited for: a server out of reach would hold up the lists and the reminders too.
  const sheets: CardLook["sheets"] = {};
  const sheetOf = (p: Plugin) => {
    const { file, manifest } = p.package!;
    if (!(file in sheets)) {
      const css = manifest.cards?.css;
      sheets[file] = css ? null : "";
      if (css)
        readPackage(signedIn, file, css, (bytes) => {
          sheets[file] = sheetText(bytes);
          session()?.changed();
          // What it is there for, maybe: a card just put on the home screen waits to be drawn.
          if (windowless) session()?.now();
        });
    }
    return sheets[file];
  };
  // And which due dates they were last told to write as the days left, as JSON.
  let counted: string | undefined;
  /** Hands those on the home screen their lists and cards. */
  const placed = async (board: Board, plugins: Plugin[], more: { seq: number; nextStart?: string; plugins: PluginId[] }) => {
    const widgets = await placedWidgets(board);
    // The cards as the plugins draw them, where a widget shows one; not from the quick add card, which goes as soon as it can.
    const draws = widgets.some((w) => w.kind === "card");
    let dress = dressed;
    let drawing: { cardLook?: string; cardPictures?: string } = {};
    if (draws && !inCard) {
      const own = plugins.filter((p) => board.snapshot.plugin_cards.some((c) => c.plugin === p.id && facesOf(c).some((f) => f.html)));
      const cardLook: CardLook = { ...variables(), sheets: Object.fromEntries(own.map((p) => [p.package!.file, sheetOf(p)])) };
      const worn = app === "harmony" ? await NextTodo.widgetLook() : undefined;
      const cards = worn && drawnCards(board, widgets, own);
      dress = JSON.stringify([cardLook, worn, cards]);
      if (dress !== dressed) drawing = worn && cards ? { cardPictures: JSON.stringify(await picturesOf(cards, cardLook, worn)) } : { cardLook: JSON.stringify(cardLook) };
    }
    await NextTodo.updateWidgets({
      lists: JSON.stringify(widgetLists(board, widgets, plugins)),
      cards: JSON.stringify(widgetCards(board, plugins, draws)),
      cardsHtml: givesCardHtml(),
      // All of them: one may put a card up on another device.
      names: JSON.stringify(Object.fromEntries(plugins.map((p) => [p.id, installedName(p.package!.manifest)]))),
      acting: plugins.filter((p) => p.package!.manifest.background).map((p) => p.id),
      ...more,
      ...drawing,
    });
    dressed = dress;
  };
  return async (board: Board, seq: number) => {
    const start = board.nextStart();
    const plugins = pluginsHere(board, pausedNow());
    // The widgets fetch with the plugins whose badges and marks they draw: only those that have some, for a server
    // from before, which turns `plugins` down, to be asked as before where there are none.
    const drawn = plugins.filter((p) => board.snapshot.plugin_badges.some((b) => b.plugin === p.id && b.place === "title") || board.snapshot.plugin_marks.some((m) => m.plugin === p.id));
    const more = { seq, nextStart: start ? [start.date, start.time].filter(Boolean).join(" ") : undefined, plugins: drawn.map((p) => p.id) };
    if (app === "ios") await NextTodo.updateLists({ lists: JSON.stringify(everyList(board, plugins)), ...more });
    else await placed(board, plugins, more);
    // Not a page beside the app's, whose copy may be behind: the days last the widgets 400 days.
    if (beside) return;
    const prefs = prefsOf(board);
    const calendars: Calendars = { region: markedRegion(board), lunar: builtInHere(board, "lunar"), week_start: weekStartOf(prefs), hours: prefs.time_grid_hours?.split("-").map(Number) };
    const from = labelledFrom(board.now.today, calendars.week_start);
    const marks = markedTags(prefs.tag_styles ?? []);
    const days = JSON.stringify({ from, ...calendars, marks });
    if (days !== labelled) {
      await NextTodo.updateDays({ days: JSON.stringify({ ...widgetDays(from, calendars), marks }) });
      labelled = days;
    }
    const colors = JSON.stringify(nativeColors(board, look(), palette()));
    if (colors !== painted) {
      await NextTodo.updateColors({ colors });
      painted = colors;
    }
    const counting = builtInHere(board, "countdown");
    const countdown = { on: counting && prefs.countdown_all === true, tags: counting ? countdownTags(prefs.tag_styles ?? []) : [] };
    if (JSON.stringify(countdown) !== counted) {
      await NextTodo.updateCountdown(countdown);
      counted = JSON.stringify(countdown);
    }
  };
}
