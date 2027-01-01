import { formInfo } from '@kit.FormKit';
import { resourceManager } from '@kit.LocalizationKit';
import { Colors } from './Colors';
import { AppKept, Card, ended, folderShown, Look } from './Kept';
import { SaidBadge } from './Said';
import { BadgeTone, BadgeView, FolderRow, Tone } from './View';

/** What the cards of every kind have alike (docs/android/widgets.md): the header, the size, the colours. */

const SCALES: Record<string, number> = { 'small': 0.88, 'standard': 1, 'large': 1.15 };

export const scaleOf = (look: Look): number => SCALES[look.size] ?? 1;

/** How many rows high a card of `dimension` is. */
export const rowsOf = (dimension: number): number =>
  dimension === formInfo.FormDimension.Dimension_1_2 ? 1 : dimension === formInfo.FormDimension.Dimension_4_4 ? 4 : 2;

/** A row high, 1×2: no room for the header. */
export const low = (c: Card): boolean => c.dimension === formInfo.FormDimension.Dimension_1_2;

/** 2 cells wide or less: no room right of the title. */
export const narrow = (c: Card): boolean => low(c) || c.dimension === formInfo.FormDimension.Dimension_2_2;

/** Whether the cards can show the session's data: signed in, and the extension has not found it ended. */
export function signedIn(kept: AppKept): boolean {
  const token = kept.session?.token;
  return token !== undefined && ended()?.token !== token;
}

/** The header's title of the card `id`, of `c`: none when the look leaves it out or there is no room; the folder it is
 * switched to; the name the app gave it; the page it shows; the one folder it lists, not the root, with no tags; or else the
 * name of its kind, `name`. */
export function titleOf(id: string, c: Card, kept: AppKept, name: Resource, say: resourceManager.ResourceManager): string | undefined {
  const filter = kept.filters[id];
  const folders = filter?.folders;
  if (!kept.look.title || low(c)) {
    return undefined;
  }
  const last = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
  const shown = folderShown(id, kept);
  if (shown !== undefined) {
    return last(shown.path);
  }
  return kept.names?.[id] ?? filter?.page?.name ?? (folders?.length === 1 && folders[0] !== '/' && filter?.tags === undefined && filter?.except_tags === undefined && filter?.starred !== true ?
    last(folders[0]) : say.getStringSync(name.id));
}

/** What the title of the card `id`, of `c`, switches among: all it lists, and its folders; none with no title or none of
 * those. */
export function foldersOf(id: string, c: Card, kept: AppKept, say: resourceManager.ResourceManager): FolderRow[] | undefined {
  const folders = kept.switches?.[id]?.folders ?? [];
  if (folders.length === 0 || !kept.look.title || low(c)) {
    return undefined;
  }
  const shown = folderShown(id, kept)?.id;
  const light = new Colors(kept.look, kept.colors, false);
  const dark = new Colors(kept.look, kept.colors, true);
  const all: FolderRow = { name: say.getStringSync($r('app.string.all_folders').id), shown: shown === undefined };
  return [all, ...folders.map((f): FolderRow => ({ id: f.id, name: f.name, shown: f.id === shown, light: light.mark(f.path), dark: dark.mark(f.path) }))];
}

export function toneOf(colors: Colors): Tone {
  return {
    background: colors.background,
    text: colors.text,
    secondary: colors.secondary,
    divider: colors.divider,
    done: colors.done,
    overdue: colors.overdue,
    primary: colors.primary,
    onPrimary: colors.onPrimary,
    todayColumn: colors.todayColumn,
  };
}

/** The badges plugins put after a task's title (docs/design/plugins/runtime.md), in the colours of `look` and `palettes`,
 * by day and by night. */
export function badgeViews(badges: SaidBadge[], look: Look, palettes: Object | undefined): BadgeView[] {
  const light = new Colors(look, palettes, false);
  const dark = new Colors(look, palettes, true);
  const tone = (c: Colors, color: string): BadgeTone => ({ text: c.badge(color), ground: c.badgeGround(color) });
  return badges.map((b): BadgeView => ({ text: b.text, light: tone(light, b.color), dark: tone(dark, b.color) }));
}
