// What changed in the value a plugin keeps under a key, as JSON Patch (RFC 6902) says it, with `add`, `remove` and `replace` alone
// (docs/design/plugins/data.md#只传改动). The server makes and takes the same (crates/core/src/patch.rs); `fixtures/patch.json` has both
// do so.

import type { Edit } from "../api/types/Edit";
import type { Effect } from "../api/types/Effect";
import type { MutationId } from "../api/types/MutationId";
import { type Data, dataKey, same } from "./data";

type Items = Record<string, unknown>;

const isItems = (v: unknown): v is Items => typeof v === "object" && v !== null && !Array.isArray(v);

/** What makes `b` of `a`, both JSON. */
export function diff(a: unknown, b: unknown, path = ""): Edit[] {
  if (Array.isArray(a) && Array.isArray(b)) {
    // Alike at both ends, what differs is between: one put in or taken out moves the rest along.
    const most = Math.min(a.length, b.length);
    let head = 0;
    while (head < most && same(a[head], b[head])) head++;
    let tail = 0;
    while (tail < most - head && same(a[a.length - 1 - tail], b[b.length - 1 - tail])) tail++;
    const [from, to] = [a.length - tail, b.length - tail];
    const both = Math.min(from, to);
    const edits: Edit[] = [];
    for (let i = head; i < both; i++) edits.push(...diff(a[i], b[i], `${path}/${i}`));
    for (let i = from - 1; i >= both; i--) edits.push({ op: "remove", path: `${path}/${i}` });
    for (let i = both; i < to; i++) edits.push({ op: "add", path: `${path}/${i}`, value: b[i] });
    return edits;
  }
  if (isItems(a) && isItems(b)) {
    const at = (key: string) => `${path}/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;
    return [
      ...Object.keys(a).filter((key) => !Object.hasOwn(b, key)).map((key): Edit => ({ op: "remove", path: at(key) })),
      ...Object.keys(b).flatMap((key): Edit[] => (Object.hasOwn(a, key) ? diff(a[key], b[key], at(key)) : [{ op: "add", path: at(key), value: b[key] }])),
    ];
  }
  return same(a, b) ? [] : [{ op: "replace", path, value: b }];
}

/** `value` with `edits` made, which are of it: sharing what they leave alone, `value` as it was. */
export const patched = (value: unknown, edits: Edit[]): unknown =>
  edits.reduce((v, e) => edited(v, e.path.split("/").slice(1).map((key) => key.replaceAll("~1", "/").replaceAll("~0", "~")), e), value);

function edited(v: unknown, [key, ...rest]: string[], e: Edit): unknown {
  if (key === undefined) return e.op === "remove" ? null : e.value;
  const inner = (x: unknown) => (rest.length ? [edited(x, rest, e)] : e.op === "remove" ? [] : [e.value]);
  if (Array.isArray(v)) {
    const i = Number(key);
    return [...v.slice(0, i), ...inner(v[i]), ...v.slice(rest.length || e.op !== "add" ? i + 1 : i)];
  }
  const items = v as Items;
  return Object.fromEntries([...Object.entries(items).filter(([k]) => k !== key), ...inner(items[key]).map((x) => [key, x])]);
}

/** Whether what `effects` say they changed of values plugins keep is of those `d` has, or has after those before. */
export function fits(d: Data, effects: Effect[]): boolean {
  const revs = new Map<string, MutationId | undefined>();
  return effects.every((e) => {
    if (e.kind !== "plugin_data") return true;
    const { plugin, key } = (e.after ?? e.before)!;
    const at = dataKey(plugin, key);
    const rev = revs.has(at) ? revs.get(at) : d.plugin_data.get(at)?.rev;
    revs.set(at, e.after?.rev);
    return !e.after?.patch || rev === e.before!.rev;
  });
}

/** What one change did to `d`, `effects`, with the values its patches come to. */
export const whole = (d: Data, effects: Effect[]): Effect[] =>
  effects.map((e) => {
    if (e.kind !== "plugin_data" || !e.after?.patch) return e;
    const { patch, ...after } = e.after;
    return { ...e, after: { ...after, value: patched(d.plugin_data.get(dataKey(after.plugin, after.key))!.value, patch) } };
  });
