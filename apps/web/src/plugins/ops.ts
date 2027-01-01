// What a plugin hands `nt.apply` (docs/design/plugins/permissions.md), or a folder's file has (folder-file.ts), read as the server
// reads it: by the schema made from the Rust types, its text checked as the app checks what is typed. Loaded as a plugin first
// writes.

import type { Schema, Validator } from "@cfworker/json-schema";
import type { Due } from "../api/types/Due";
import type { Filter } from "../api/types/Filter";
import type { Op } from "../api/types/Op";
import type { Permission } from "../api/types/Permission";
import type { Repeat } from "../api/types/Repeat";
import { mediaType } from "../attach";
import { MAX_OPS } from "../domain/apply";
import { readFolderColor } from "../domain/folder-color";
import { checkKey } from "../domain/keys";
import { type Checked, checkDate, checkDescription, checkFileName, checkFolderName, checkTag, checkTime, checkTitle, readPauseNote } from "../domain/text";
import { tr } from "../i18n";
import type { PluginOp } from "./api";

/** What the ops a plugin may hand in need. */
export type Needed = Extract<Permission, "write" | "attach" | "settings" | "share" | "ai">;

/** The permission each op a plugin may hand in needs: `write` but in its own folders (docs/design/plugins/permissions.md). */
export const NEEDS: Record<PluginOp["op"], Needed> = {
  "folder.create": "write",
  "folder.update": "write",
  "folder.delete": "write",
  "task.create": "write",
  "task.update": "write",
  "task.drop": "write",
  "task.delete": "write",
  "dep.add": "write",
  "dep.remove": "write",
  "tag.rename": "write",
  "tag.delete": "write",
  "completion.update": "write",
  "completion.delete": "write",
  "completion.restore": "write",
  "completion.undo": "write",
  "attachment.update": "attach",
  "attachment.delete": "attach",
  "prefs.set": "settings",
  "share.add": "share",
  "share.remove": "share",
  "share.role": "share",
  "ai_job.create": "ai",
  "ai_job.retry": "ai",
  "ai_job.delete": "ai",
};

const PLUGINS = new Set(Object.keys(NEEDS));

/** `check`, but that what the server makes good itself, as `mended`, is let by: nothing else in the same change goes by this text. */
const loose = (check: (s: string) => Checked, mended: (s: string) => string) => (s: string): Checked => {
  const c = check(s);
  return c.ok && c.value === mended(s) ? { ok: true, value: s } : c;
};

/** Text the server checks as it reads it, by the type, which the schema names in `format`. */
const TEXT: Record<string, (s: string) => Checked> = {
  Title: checkTitle,
  Name: checkFolderName,
  Description: checkDescription,
  Tag: checkTag,
  Date: checkDate,
  Time: checkTime,
  PauseNote: loose(readPauseNote, (s) => s.trim()),
  FileName: loose(checkFileName, (s) => s.trim()),
  MediaType: (s) => ({ ok: true, value: mediaType(s) }),
  SortKey: checkKey,
  FolderColor: loose(
    (s) => {
      const value = readFolderColor(s);
      return value ? { ok: true, value } : { ok: false, error: tr("应为预设的颜色的名字，或 #rrggbb") };
    },
    (s) => s.toLowerCase(),
  ),
};

type OpSchema = { oneOf: (Schema & { properties: { op: { const: string } } })[]; $defs: Record<string, Schema> };

/** What the validator says of a value whose parts are wrong, before what is wrong with them. */
const LEADING = new Set(["properties", "items", "prefixItems", "$ref", "anyOf", "oneOf", "allOf"]);

type Failed = { ok: false; code: "forbidden" | "invalid"; message: string };
export type Read<T = PluginOp> = { ok: true; ops: T[] } | Failed;

export const V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const short = (s: string) => ([...s].length > 40 ? `${[...s].slice(0, 40).join("")}…` : s);

const invalid = (message: string): Failed => ({ ok: false, code: "invalid", message });

/** What the schema can't say of a repeat and `Repeat::try_from` checks: a shift's days are in its cycle, weeks in turn
 * have some day. */
const misfit = (r: Repeat | undefined) =>
  r?.cycle_from && r.unit === "day" && r.days?.some((d) => d > r.every)
    ? tr("轮班的第几天应在 1 到一轮的天数之间")
    : r?.weeks?.every((w) => w.length === 0)
      ? tr("重复的周几至少选一天")
      : null;

type Readers = { ops(ops: unknown, kinds: Set<string>): Read<Op>; value(type: string, v: unknown): ReadValue<unknown> };

export type ReadValue<T> = { ok: true; value: T } | { ok: false; message: string };

let readers: Promise<Readers> | undefined;

/** `ops`, what a plugin handed in, as ops it may apply, or why not. */
export const readOps = (ops: unknown): Promise<Read> => readOpsOf(ops, PLUGINS) as Promise<Read>;

/** `ops`, from outside, as ops of `kinds` alone, or why not. */
export function readOpsOf(ops: unknown, kinds: Set<string>): Promise<Read<Op>> {
  readers ??= load();
  return readers.then((r) => r.ops(ops, kinds));
}

/** `v`, what a plugin handed in, as a value of `type` of the ops' schema (`Due`, `Repeat`), or why not. */
export function readValue<T>(type: "Due" | "Repeat", v: unknown): Promise<ReadValue<T>> {
  readers ??= load();
  return readers.then((r) => r.value(type, v) as ReadValue<T>);
}

/** `v`, what a plugin handed `nt.filter.set`, as a saved filter without its name, or why not. */
export function readFilter(v: unknown): Promise<ReadValue<Omit<Filter, "name">>> {
  readers ??= load();
  return readers.then((r) => r.value(UNNAMED, v) as ReadValue<Omit<Filter, "name">>);
}

/** `Filter` but its name, in the schema. */
const UNNAMED = "UnnamedFilter";

async function load(): Promise<Readers> {
  const [{ Validator, format }, { default: raw }] = await Promise.all([import("@cfworker/json-schema"), import("../api/types/Op.schema.json?raw")]);
  const { oneOf, $defs }: OpSchema = JSON.parse(raw);
  // Any text, as the schema has them.
  for (const type of ["SortKey", "FolderColor"]) $defs[type].format = type;
  const filter = $defs.Filter as Schema & { properties: Record<string, Schema> };
  $defs[UNNAMED] = { ...filter, properties: Object.fromEntries(Object.entries(filter.properties).filter(([k]) => k !== "name")), required: [] };
  const schemas = new Map<string, Validator>(oneOf.map((s) => [s.properties.op.const, new Validator({ ...s, $defs }, "2020-12")]));
  // What was wrong with the text last found wrong, as the app says it. Text the server would clean up, a
  // tag given with its `#` say, is turned down for what it is to be: else the server keeps other than
  // this device has, and what the same change goes on to do differs.
  let why = "";
  const ours: Record<string, (s: string) => boolean> = {};
  for (const [type, check] of Object.entries(TEXT))
    ours[type] = (s) => {
      const c = check(s);
      if (!c.ok) why = c.error;
      else if (c.value !== s) why = tr("应写作“{{value}}”", { value: short(c.value) });
      return c.ok && c.value === s;
    };
  // The ids, which the schema writes as any UUID: the server takes UUIDv7 only, and this device keeps them as the
  // server writes them, in lower case.
  ours.uuid = (s) => {
    if (V7.test(s)) return true;
    why = tr("ID 应为 nt.id() 生成的 UUIDv7");
    return false;
  };
  // With the app's formats only while an op is checked: the same library checks the params of plugins' actions by
  // the standard ones (actions.ts).
  const validate = (schema: Validator, op: unknown) => {
    const standard = { ...format };
    Object.assign(format, ours);
    try {
      return schema.validate(op);
    } finally {
      for (const name of Object.keys(ours)) delete format[name];
      Object.assign(format, standard);
    }
  };
  /** What `errors` say is wrong, at the first that is not just leading to another, of those given outermost first. */
  const wrong = (errors: { keyword: string; instanceLocation: string; error: string }[]) => {
    const e = errors.find((e) => !LEADING.has(e.keyword)) ?? errors[0];
    const at = e.instanceLocation.slice(2).replaceAll("/", ".");
    return (at ? `${at} ` : "") + (e.keyword === "format" && why ? why : e.error);
  };
  const values = new Map<string, Validator>();
  const value = (type: string, v: unknown): ReadValue<unknown> => {
    let schema = values.get(type);
    if (!schema) values.set(type, (schema = new Validator({ $ref: `#/$defs/${type}`, $defs }, "2020-12")));
    why = "";
    const { valid, errors } = validate(schema, v);
    if (!valid) return { ok: false, message: wrong(errors) };
    const m = misfit(type === "Repeat" ? (v as Repeat) : type === "Due" ? (v as Due).repeat : undefined);
    return m ? { ok: false, message: m } : { ok: true, value: v };
  };
  const ops = (ops: unknown, kinds: Set<string>): Read<Op> => {
    if (!Array.isArray(ops)) return invalid(tr("应为一组操作"));
    if (ops.length > MAX_OPS) return invalid(tr("每次最多 {{max}} 个操作，本次有 {{count}} 个", { count: ops.length, max: MAX_OPS }));
    const list: unknown[] = ops;
    for (const [i, op] of list.entries()) {
      const name = typeof op === "object" && op !== null && "op" in op && typeof op.op === "string" ? op.op : "";
      const schema = schemas.get(name);
      if (!schema) return invalid(tr("第 {{n}} 个不是操作", { n: i + 1 }));
      if (!kinds.has(name)) return { ok: false, code: "forbidden", message: tr("插件不可提交 {{op}}", { op: name }) };
      why = "";
      const { valid, errors } = validate(schema, op);
      const m = valid ? misfit((op as { due?: Due | null }).due?.repeat) : null;
      if (!valid || m) return invalid(tr("第 {{n}} 个操作 {{op}} 有误：{{why}}", { n: i + 1, op: name, why: m ? `due.repeat ${m}` : wrong(errors) }));
    }
    // As the schemas have just found them.
    return { ok: true, ops: list as Op[] };
  };
  return { ops, value };
}
