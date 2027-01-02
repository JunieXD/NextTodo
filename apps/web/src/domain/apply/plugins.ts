// Changes to plugins and to what they keep.

import { BUILT_INS } from "../../api/types/BUILT_INS";
import type { CardFace } from "../../api/types/CardFace";
import type { CardRow } from "../../api/types/CardRow";
import type { Enabled } from "../../api/types/Enabled";
import type { FileId } from "../../api/types/FileId";
import type { Package } from "../../api/types/Package";
import type { Plugin } from "../../api/types/Plugin";
import type { PluginBadge } from "../../api/types/PluginBadge";
import type { PluginCard } from "../../api/types/PluginCard";
import type { PluginData } from "../../api/types/PluginData";
import type { PluginId } from "../../api/types/PluginId";
import type { PluginMark } from "../../api/types/PluginMark";
import type { Previous } from "../../api/types/Previous";
import { tr } from "../../i18n";
import { cmp } from "../board";
import { badgeKey, cardKey, dataKey, markKey, same } from "../data";
import { patched } from "../patch";
import { MAX_UNTIL } from "../dates";
import { builtIn, defaultOn } from "../plugins";
import { type Cx, type OpOf, push, Rejected } from "./cx";
import { deleteFolder, disowned, updateFolder } from "./folders";
import { ownerIn, seenTask } from "./places";

export function pluginEnable(cx: Cx, op: OpOf<"plugin.enable">) {
  const [b, was] = [builtIn(op.plugin), cx.d.plugins.get(op.plugin)];
  if (!b && !was) throw new Rejected("not_found", tr("未安装该插件"));
  if (b && BUILT_INS[b].server && op.on !== "all" && op.on !== "none") {
    throw new Rejected("invalid", tr("该插件由服务端运行，仅可在所有设备上启用（all）或停用（none）"));
  }
  const on = checkedOn(cx, op.on);
  if (on !== "none") checkNotBlocked(was);
  // Turned on, what it may do is agreed to.
  const package_ = was?.package && on !== "none" ? { ...was.package, unconfirmed: undefined } : was?.package;
  setPlugin(cx, was, { ...was, id: op.plugin, on, package: package_ });
}

export function pluginScope(cx: Cx, op: OpOf<"plugin.scope">) {
  if (builtIn(op.plugin)) throw new Rejected("invalid", tr("内置插件没有可读写的范围"));
  const was = cx.d.plugins.get(op.plugin);
  if (!was) throw new Rejected("not_found", tr("未安装该插件"));
  const { scope: _, ...rest } = was;
  setPlugin(cx, was, op.folders ? { ...rest, scope: op.folders } : rest);
}

export function pluginAutoUpdate(cx: Cx, op: OpOf<"plugin.auto_update">) {
  if (builtIn(op.plugin) || op.plugin.startsWith("file/")) throw new Rejected("invalid", tr("只有从 GitHub 安装的插件会自动更新"));
  const was = cx.d.plugins.get(op.plugin);
  if (!was) throw new Rejected("not_found", tr("未安装该插件"));
  const { auto_update: _, ...rest } = was;
  setPlugin(cx, was, op.on ? rest : { ...rest, auto_update: false });
}

export function pluginAi(cx: Cx, op: OpOf<"plugin.ai">) {
  if (builtIn(op.plugin)) throw new Rejected("invalid", tr("内置插件无需设置 AI 使用"));
  const was = cx.d.plugins.get(op.plugin);
  if (!was) throw new Rejected("not_found", tr("未安装该插件"));
  const { ai: _, ...rest } = was;
  setPlugin(cx, was, op.use === "confirm" ? rest : { ...rest, ai: op.use });
}

export function pluginInstall(cx: Cx, op: OpOf<"plugin.install">) {
  // Whether its file is there and is the user's, its id the one its name or where it was downloaded from
  // gives, and the release it is, only the server knows.
  if (builtIn(op.plugin)) throw new Rejected("invalid", tr("内置插件无需安装"));
  const was = cx.d.plugins.get(op.plugin);
  const had = was?.package;
  const pending = had?.pending?.file === op.file ? had.pending : undefined;
  const on = op.on !== undefined ? checkedOn(cx, op.on) : (was?.on ?? defaultOn(op.manifest));
  // Turned on, what it may do is agreed to; left off, one imported is still to be.
  const unconfirmed = had?.unconfirmed && on === "none" ? true : undefined;
  const package_: Package =
    had?.file === op.file
      ? { ...had, manifest: op.manifest, size: op.size, unconfirmed }
      : {
          manifest: op.manifest,
          file: op.file,
          size: op.size,
          installed_at: had?.installed_at ?? cx.now,
          updated_at: cx.now,
          generation: had?.generation ?? op.file,
          ...(pending && { release: pending.release }),
          ...(unconfirmed && { unconfirmed }),
          // Not one the blocklist has, which going back would turn on again.
          ...(had && !had.blocked && { previous: previousOf(cx, op.plugin, had) }),
        };
  const after = { id: op.plugin, on, package: package_, ...(was?.scope && { scope: was.scope }), ...(was?.auto_update === false && { auto_update: false }), ...(was?.ai && { ai: was.ai }) };
  if (on !== "none") checkNotBlocked(after);
  setPlugin(cx, was, after);
}

export function pluginRollback(cx: Cx, op: OpOf<"plugin.rollback">) {
  const was = cx.d.plugins.get(op.plugin);
  const had = was?.package;
  if (!was || !had) throw new Rejected("not_found", tr("未安装该插件"));
  const previous = had.previous;
  if (!previous) throw new Rejected("conflict", tr("该插件无可退回的版本"));
  if (op.generation === had.generation) throw new Rejected("invalid", tr("generation 须为新生成的 ID"));
  const data = new Map(Object.entries(previous.data));
  for (const d of [...cx.d.plugin_data.values()]) {
    if (d.plugin === op.plugin && !data.has(d.key)) push(cx, { kind: "plugin_data", before: d, after: null });
  }
  for (const [key, value] of data) {
    const before = cx.d.plugin_data.get(dataKey(op.plugin, key));
    if (!before || !same(before.value, value)) push(cx, { kind: "plugin_data", before: before ?? null, after: { plugin: op.plugin, key, value } });
  }
  for (const b of [...cx.d.plugin_badges.values()]) {
    if (b.plugin === op.plugin && !Object.hasOwn(previous.badges, b.task)) push(cx, { kind: "plugin_badge", before: b, after: null });
  }
  for (const [task, badge] of Object.entries(previous.badges)) {
    // On the tasks still there.
    if (!cx.d.tasks.has(task)) continue;
    const before = cx.d.plugin_badges.get(badgeKey(op.plugin, task));
    const after: PluginBadge = { plugin: op.plugin, task, ...badge };
    if (!same(before, after)) push(cx, { kind: "plugin_badge", before: before ?? null, after });
  }
  const marks = previous.marks ?? {};
  for (const m of [...cx.d.plugin_marks.values()]) {
    if (m.plugin === op.plugin && !Object.hasOwn(marks, m.day)) push(cx, { kind: "plugin_mark", before: m, after: null });
  }
  for (const [day, mark] of Object.entries(marks)) {
    const before = cx.d.plugin_marks.get(markKey(op.plugin, day));
    const after: PluginMark = { plugin: op.plugin, day, ...mark };
    if (!same(before, after)) push(cx, { kind: "plugin_mark", before: before ?? null, after });
  }
  const cards = previous.cards ?? {};
  for (const k of [...cx.d.plugin_cards.values()]) {
    if (k.plugin === op.plugin && !Object.hasOwn(cards, k.name)) push(cx, { kind: "plugin_card", before: k, after: null });
  }
  for (const [name, card] of Object.entries(cards)) {
    const before = cx.d.plugin_cards.get(cardKey(op.plugin, name));
    const after: PluginCard = { plugin: op.plugin, name, ...card };
    if (!same(before, after)) push(cx, { kind: "plugin_card", before: before ?? null, after });
  }
  const package_: Package = {
    manifest: previous.manifest,
    file: previous.file,
    size: previous.size,
    installed_at: had.installed_at,
    updated_at: cx.now,
    generation: op.generation,
    ...(previous.release && { release: previous.release }),
    ...(had.unconfirmed && { unconfirmed: true }),
    ...(had.pending && { pending: had.pending }),
    ...(had.blocked && { blocked: had.blocked }),
    declined: had.manifest.version,
  };
  setPlugin(cx, was, { ...was, package: package_ });
}

export function pluginRemove(cx: Cx, op: OpOf<"plugin.remove">) {
  if (builtIn(op.plugin)) throw new Rejected("invalid", tr("内置插件不可删除，可停用"));
  for (const b of [...cx.d.plugin_badges.values()]) if (b.plugin === op.plugin) push(cx, { kind: "plugin_badge", before: b, after: null });
  for (const m of [...cx.d.plugin_marks.values()]) if (m.plugin === op.plugin) push(cx, { kind: "plugin_mark", before: m, after: null });
  for (const k of [...cx.d.plugin_cards.values()]) if (k.plugin === op.plugin) push(cx, { kind: "plugin_card", before: k, after: null });
  // Kept from a removal before, the data goes now unless kept again.
  if (!op.keep_data) for (const d of [...cx.d.plugin_data.values()]) if (d.plugin === op.plugin) push(cx, { kind: "plugin_data", before: d, after: null });
  // Its hidden folders go with its data, the others stay as the user's own: as the rules have it, which
  // plugins' folders bar nothing to.
  const unbarred = cx.unbarred;
  cx.unbarred = true;
  // By ID, as the server goes through them, to name copies alike.
  const theirs = [...cx.d.folders.values()].filter((f) => f.plugin?.id === op.plugin && ownerIn(cx, f.id) === cx.me);
  for (const { id } of theirs.sort((x, y) => cmp(x.id, y.id))) {
    const f = cx.d.folders.get(id);
    if (f?.plugin?.access === "hidden") {
      if (!op.keep_data) deleteFolder(cx, id);
    } else if (f) {
      updateFolder(cx, f, disowned(cx, f));
    }
  }
  cx.unbarred = unbarred;
  const was = cx.d.plugins.get(op.plugin);
  if (was) push(cx, { kind: "plugin", before: was, after: null });
}

export function pluginSet(cx: Cx, op: OpOf<"plugin.set">) {
  checkInstalled(cx, op.plugin, op.generation);
  const was = cx.d.plugin_data.get(dataKey(op.plugin, op.key));
  if (op.value === null) {
    if (was) push(cx, { kind: "plugin_data", before: was, after: null });
    return;
  }
  const after: PluginData = { plugin: op.plugin, key: op.key, value: op.value, ...(cx.id && { rev: cx.id }) };
  const others = [...cx.d.plugin_data.values()].filter((d) => d.plugin === op.plugin && d.key !== op.key);
  if (others.reduce((n, d) => n + dataSize(d), dataSize(after)) > PLUGIN_DATA_MAX) {
    throw new Rejected("invalid", tr("插件的数据不可超过 5 MB"));
  }
  if (!was || !same(was.value, op.value)) push(cx, { kind: "plugin_data", before: was ?? null, after });
}

/** As `plugin.set`, of the value change `op.rev` set. */
export function pluginPatch(cx: Cx, { op: _, rev, patch, ...op }: OpOf<"plugin.patch">) {
  const was = cx.d.plugin_data.get(dataKey(op.plugin, op.key));
  if (was?.rev !== rev) throw new Rejected("stale", tr("该数据已被其他改动修改，请重新读取后再试"));
  pluginSet(cx, { ...op, op: "plugin.set", value: patched(was.value, patch) });
}

export function pluginBadge(cx: Cx, op: OpOf<"plugin.badge">) {
  checkInstalled(cx, op.plugin, op.generation);
  // Their own, as seeing the task is enough.
  if (!seenTask(cx, op.task)) throw new Rejected("not_found", tr("事项不存在"));
  const was = cx.d.plugin_badges.get(badgeKey(op.plugin, op.task));
  if (!op.badge) {
    if (was) push(cx, { kind: "plugin_badge", before: was, after: null });
    return;
  }
  const said = (given: string) => {
    const text = trim(given);
    if (!text || [...text].length > 8 || /[\n\r]/.test(text)) throw new Rejected("invalid", tr("小标签的文字应为 1 到 8 个字，仅一行"));
    return text;
  };
  const text = said(op.badge.text);
  const { place, html, rank } = op.badge;
  if (html !== undefined && (!html || bytes(html) > 1024)) throw new Rejected("invalid", tr("小标签的 html 应为 1 到 1024 字节"));
  const times = op.badge.times && Object.fromEntries(Object.entries(op.badge.times).map(([due, t]) => [due, said(t)]));
  if (times && (!Object.keys(times).length || Object.keys(times).length > 60)) throw new Rejected("invalid", tr("小标签的 times 应写 1 到 60 天"));
  const after: PluginBadge = { plugin: op.plugin, task: op.task, text, color: op.badge.color, ...(place && { place }), ...(html !== undefined && { html }), ...(rank !== undefined && { rank }), ...(times && { times }) };
  if (!same(was, after)) push(cx, { kind: "plugin_badge", before: was ?? null, after });
}

export function pluginMark(cx: Cx, op: OpOf<"plugin.mark">) {
  checkInstalled(cx, op.plugin, op.generation);
  const was = cx.d.plugin_marks.get(markKey(op.plugin, op.day));
  if (!op.mark) {
    if (was) push(cx, { kind: "plugin_mark", before: was, after: null });
    return;
  }
  const text = trim(op.mark.text);
  if (!text || [...text].length > 4 || /[\n\r]/.test(text)) throw new Rejected("invalid", tr("日历上的标记应为 1 到 4 个字，仅一行"));
  if (!was && [...cx.d.plugin_marks.values()].filter((m) => m.plugin === op.plugin).length >= MARKS_MAX) {
    throw new Rejected("invalid", tr("每个插件最多标记 2000 天"));
  }
  const after: PluginMark = { plugin: op.plugin, day: op.day, text, color: op.mark.color };
  if (!same(was, after)) push(cx, { kind: "plugin_mark", before: was ?? null, after });
}

export function pluginCard(cx: Cx, op: OpOf<"plugin.card">) {
  checkInstalled(cx, op.plugin, op.generation);
  if (![...op.name].length || [...op.name].length > 32) throw new Rejected("invalid", tr("卡片的名字应为 1 到 32 个字"));
  const was = cx.d.plugin_cards.get(cardKey(op.plugin, op.name));
  if (!op.card) {
    if (was) push(cx, { kind: "plugin_card", before: was, after: null });
    return;
  }
  const face = faceOf(op.card);
  const later = op.card.later?.map((l) => ({ at: l.at, ...faceOf(l) }));
  if (later && (!later.length || later.length > 12 || later.some((l, i) => l.at < 0 || l.at > MAX_UNTIL || (i > 0 && l.at <= later[i - 1].at)))) throw new Rejected("invalid", tr("卡片的 later 应写 1 到 12 个时刻，从早到晚"));
  const { tasks } = op.card;
  if (tasks && tasks.length > 40) throw new Rejected("invalid", tr("卡片的 tasks 最多 40 个事项"));
  const rows = op.card.rows?.map(rowOf);
  if (rows && (rows.length > 40 || new Set(rows.map((r) => r.id)).size < rows.length)) throw new Rejected("invalid", tr("卡片的 rows 最多 40 行，id 不能重复"));
  if (!was && [...cx.d.plugin_cards.values()].filter((k) => k.plugin === op.plugin).length >= CARDS_MAX) throw new Rejected("invalid", tr("每个插件最多 8 张卡片"));
  const after: PluginCard = { plugin: op.plugin, name: op.name, ...face, ...(later && { later }), ...(tasks && { tasks }), ...(rows && { rows }) };
  if (!same(was, after)) push(cx, { kind: "plugin_card", before: was ?? null, after });
}

/** What `card` says, as the server keeps it. */
function faceOf(card: CardFace): CardFace {
  const [title, text, value] = [trim(card.title), trim(card.text), card.value === undefined ? undefined : trim(card.value)];
  if (!title || [...title].length > 20 || /[\n\r]/.test(title)) throw new Rejected("invalid", tr("卡片的标题应为 1 到 20 个字，仅一行"));
  if (!text || [...text].length > 200) throw new Rejected("invalid", tr("卡片的说明应为 1 到 200 个字"));
  if (value !== undefined && (!value || [...value].length > 12 || /[\n\r]/.test(value))) throw new Rejected("invalid", tr("卡片的值应为 1 到 12 个字，仅一行"));
  const { progress, html } = card;
  if (progress !== undefined && !(progress >= 0 && progress <= 1)) throw new Rejected("invalid", tr("进度应为 0 到 1 的数"));
  if (html !== undefined && (!html || bytes(html) > 16384)) throw new Rejected("invalid", tr("卡片的 html 应为 1 到 16384 字节"));
  return { title, text, ...(value !== undefined && { value }), ...(progress !== undefined && { progress }), ...(html !== undefined && { html }) };
}

/** A row of a card, as the server keeps it. */
function rowOf({ id, title, text, value, done, open }: CardRow): CardRow {
  const line = (s: string | undefined, most: number, wrong: string) => {
    const t = s === undefined ? undefined : trim(s);
    if (t !== undefined && (!t || [...t].length > most || /[\n\r]/.test(t))) throw new Rejected("invalid", wrong);
    return t;
  };
  if (!id || [...id].length > 64) throw new Rejected("invalid", tr("卡片每一行的 id 应为 1 到 64 个字"));
  const said = {
    title: line(title, 100, tr("卡片每一行的标题应为 1 到 100 个字，仅一行"))!,
    text: line(text, 60, tr("卡片每一行的说明应为 1 到 60 个字，仅一行")),
    value: line(value, 12, tr("卡片的值应为 1 到 12 个字，仅一行")),
  };
  return { id, title: said.title, ...(said.text !== undefined && { text: said.text }), ...(said.value !== undefined && { value: said.value }), ...(done !== undefined && { done }), ...(open !== undefined && { open }) };
}

/** Plugin `id`'s version `k` as it is now, with its data, badges, marks and cards, to go back to. */
function previousOf(cx: Cx, id: PluginId, k: Package): Previous {
  const data = Object.fromEntries([...cx.d.plugin_data.values()].filter((d) => d.plugin === id).map((d) => [d.key, d.value]));
  const badges = Object.fromEntries([...cx.d.plugin_badges.values()].filter((b) => b.plugin === id).map(({ plugin: _, task, ...badge }) => [task, badge]));
  const marks = Object.fromEntries([...cx.d.plugin_marks.values()].filter((m) => m.plugin === id).map((m) => [m.day, { text: m.text, color: m.color }]));
  const cards = Object.fromEntries([...cx.d.plugin_cards.values()].filter((c) => c.plugin === id).map(({ plugin: _, name, ...card }) => [name, card]));
  return { manifest: k.manifest, file: k.file, size: k.size, ...(k.release && { release: k.release }), data, badges, marks, cards };
}

/** Checks that plugin `p` may be turned on: the blocklist has not its version. */
function checkNotBlocked(p: Plugin | undefined) {
  if (p?.package?.blocked) throw new Rejected("invalid", tr("该插件在停用名单上，无法启用"));
}

/** Checks that plugin `id` is installed, its data that of `generation`. */
function checkInstalled(cx: Cx, id: PluginId, generation: FileId) {
  const k = cx.d.plugins.get(id)?.package;
  if (!k) throw new Rejected("not_found", tr("未安装该插件"));
  if (k.generation !== generation) throw new Rejected("conflict", tr("插件的数据已被替换，本次改动未保存"));
}

export function setPlugin(cx: Cx, was: Plugin | undefined, p: Plugin) {
  if (!same(was, p)) push(cx, { kind: "plugin", before: was ?? null, after: p });
}

/** `on` as `Enabled` keeps it: the devices listed in order, each once, the user's. */
function checkedOn(cx: Cx, on: Enabled): Enabled {
  if (!Array.isArray(on)) return on;
  if (on.length === 0) throw new Rejected("invalid", tr("设备 ID 的列表不可为空；不在任何设备上启用时用 none"));
  for (const id of on) {
    if (!cx.d.devices?.has(id)) throw new Rejected("not_found", tr("设备 {{id}} 不在设备列表中", { id }));
  }
  return [...new Set(on)].sort();
}

/** The most a plugin keeps, as `PLUGIN_DATA_MAX` in crates/core/src/model/plugin.rs has it and counts it. */
const PLUGIN_DATA_MAX = 5 << 20;

/** The most days a plugin marks, as `MARKS_MAX` in crates/core/src/model/plugin.rs has it. */
const MARKS_MAX = 2000;

/** The most cards a plugin has, as `CARDS_MAX` in crates/core/src/model/plugin.rs has it. */
const CARDS_MAX = 8;

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** `s` without the white space at its ends as the server's checks trim it, by Rust's `str::trim`: JavaScript's `trim`
 * also takes U+FEFF and leaves U+0085. */
const trim = (s: string) => s.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "");

const sizes = new WeakMap<object, number>();

/** Counted once: every change waiting to be sent is made again with each new one, and a plugin may keep a lot. */
export function dataSize(d: { key: string; value: unknown }) {
  let size = sizes.get(d);
  if (size === undefined) sizes.set(d, (size = bytes(d.key) + bytes(JSON.stringify(d.value))));
  return size;
}
