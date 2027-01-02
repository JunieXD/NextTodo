// What a plugin has on its pages' items in the sidebar (docs/design/plugins/runtime.md#左栏), kept with its data under
// keys of NextTodo's own, to sync, be backed up and go back a version as that does. Checked as the plugin gives it, and
// as it is read, as another client may have written it.

import type { FolderIcon } from "../api/types/FolderIcon";
import type { PluginData } from "../api/types/PluginData";
import { readFolderColor } from "../domain/folder-color";
import { blank } from "../domain/text";
import { tr } from "../i18n";
import type { SidebarContent, SidebarItem } from "./api";

/** What NextTodo's own keys among a plugin's data start with: `nt.storage` neither lists nor takes them. */
export const OWN_KEYS = "nt:";
const PREFIX = `${OWN_KEYS}sidebar `;

/** The key of what is on the item of page `page`. */
export const sidebarKey = (page: string) => PREFIX + page;

const MOST_ITEMS = 20;

/** Whether `v` is text of 1 to `max` characters on one line. */
const isLine = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= 2 * max && [...v].length <= max && !blank(v) && !/[\r\n]/.test(v);

/** `v` as `nt.sidebar.set` takes it, or why it isn't: with `isIcon`, which icons there are, as a plugin gives it; without, as
 * kept, by a newer version say, whose colours and icons this one doesn't know: left out here, or as it is drawn. */
export function readSidebar(v: unknown, isIcon?: (code: string) => boolean): { ok: true; value: SidebarContent } | { ok: false; error: string } {
  const no = (error: string) => ({ ok: false, error }) as const;
  const c = v as Partial<Record<keyof SidebarContent, unknown>> | null;
  if (typeof c !== "object" || c === null || Array.isArray(c)) return no(tr("左栏的内容应为 {value?, items?} 或 null"));
  if (c.value !== undefined && !isLine(c.value, 12)) return no(tr("value 应为一行文字，1 到 12 个字"));
  if (c.items !== undefined && !(Array.isArray(c.items) && c.items.length <= MOST_ITEMS)) return no(tr("items 最多 {{MOST_ITEMS}} 条", { MOST_ITEMS }));
  const items: SidebarItem[] = [];
  for (const i of (c.items ?? []) as (Partial<Record<keyof SidebarItem, unknown>> | null)[]) {
    if (!isLine(i?.id, 64) || items.some(({ id }) => id === i.id)) return no(tr("每条的 id 应为 1 到 64 个字，不能重复"));
    if (!isLine(i.title, 30)) return no(tr("每条的 title 应为一行文字，1 到 30 个字"));
    if (i.value !== undefined && !isLine(i.value, 12)) return no(tr("value 应为一行文字，1 到 12 个字"));
    const color = readFolderColor(i.color);
    const icon = typeof i.icon === "string" && (!isIcon || isIcon(i.icon)) ? (i.icon as FolderIcon) : null;
    if (isIcon && i.color !== undefined && !color) return no(tr("color 应为文件夹的颜色：预设的名字或 #rrggbb"));
    if (isIcon && i.icon !== undefined && !icon) return no(tr("icon 应为文件夹的图标之一"));
    items.push({ id: i.id, title: i.title, ...(i.value !== undefined && { value: i.value }), ...(color && { color }), ...(icon && { icon }) });
  }
  return { ok: true, value: { ...(c.value !== undefined && { value: c.value }), ...(items.length > 0 && { items }) } };
}

/** What the plugins whose data is among `data` have on their pages' items, by the page as `keyOf` (here.ts) has
 * it. */
export function sidebarContents(data: PluginData[]): Map<string, SidebarContent> {
  const contents = new Map<string, SidebarContent>();
  for (const { plugin, key, value } of data) {
    if (!key.startsWith(PREFIX)) continue;
    const read = readSidebar(value);
    if (read.ok) contents.set(`${plugin} ${key.slice(PREFIX.length)}`, read.value);
  }
  return contents;
}
