// Where new things go in the manual order: the keys they are sorted by.

import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import type { FolderId } from "../api/types/FolderId";
import type { Prefs } from "../api/types/Prefs";
import { tr } from "../i18n";
import { type Board, cmp } from "./board";
import type { Checked } from "./text";

/** `n` keys in order after everything in `keys`, for things new or moved to the end. */
export function lastKeys(keys: string[], n: number): string[] {
  return generateNKeysBetween(keys.reduce<string | null>((max, k) => (max === null || cmp(k, max) > 0 ? k : max), null), null, n);
}

/** A key after everything in `keys`, for something new at the end. */
export const lastKey = (keys: string[]): string => lastKeys(keys, 1)[0];

const SMALLEST_INTEGER = "A" + "0".repeat(26);

/** A key before `key`, as SortKey::before has it: the library would give the smallest integer, which is
 * no key. */
function keyBefore(key: string): string {
  const less = generateKeyBetween(null, key);
  return less === SMALLEST_INTEGER ? `${less}V` : less;
}

/** `n` keys in order before everything in `keys`, for tasks new at the top. */
export function firstKeys(keys: string[], n: number): string[] {
  const first = keys.reduce<string | null>((min, k) => (min === null || cmp(k, min) < 0 ? k : min), null);
  if (first === null) return generateNKeysBetween(null, null, n);
  const made: string[] = [];
  let key = first;
  while (made.length < n) made.unshift((key = keyBefore(key)));
  return made;
}

/** `n` keys in order for tasks new among `keys`: before them or after, as `prefs` have new tasks. */
export const newKeys = (keys: string[], n: number, prefs: Prefs | undefined): string[] =>
  prefs?.new_tasks === "bottom" ? lastKeys(keys, n) : firstKeys(keys, n);

/** `n` keys in order for tasks new in `folder`, before the others there or after them. */
export const newTaskKeys = (board: Board, folder: FolderId | null, n: number): string[] =>
  newKeys(board.contents(folder).map((t) => t.sort_key), n, board.snapshot.prefs);

/** `s` as a key, or why it is none, as `SortKey` in crates/core/src/sort_key.rs reads it. */
export function checkKey(s: string): Checked {
  const head = s.charCodeAt(0);
  // How long its integer part is, by the first character: `a`–`z` are 2–27, `A`–`Z` are 27–2.
  const integer = head < 97 ? 92 - head : head - 95;
  const ok = /^[a-zA-Z][a-zA-Z0-9]*$/.test(s) && integer <= s.length && s !== SMALLEST_INTEGER && !s.slice(integer).endsWith("0");
  return ok ? { ok: true, value: s } : { ok: false, error: tr("顺序键“{{s}}”格式错误", { s }) };
}
