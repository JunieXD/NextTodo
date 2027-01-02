// Chinese found by its pinyin (docs/design.md#搜索), the web app's own: agents write what they look for.

import { PINYIN } from "./pinyin-table";
import type { Span } from "./text";

let kept: Map<string, string[]> | undefined;
/** How a character is read, each way. */
function readings(c: string): string[] {
  if (!kept) {
    kept = new Map();
    for (const line of PINYIN.split("\n")) {
      const [reading, chars] = line.split(" ");
      for (const c of chars) kept.set(c, [...(kept.get(c) ?? []), reading]);
    }
  }
  return kept.get(c) ?? [];
}

/** What of `text` is read as `typed`, the first of it that is, both in lower case: two letters or more, one alone being the start of
 * something in nearly any text. Each character by its whole pinyin or the first letter of it, the last by as much of
 * it as is typed; letters and digits as they are, spaces skipped. */
export function readAs(text: string, typed: string): Span | null {
  if (!/^[a-z0-9]{2,}$/.test(typed) || !/[a-z]/.test(typed)) return null;
  // How much of `typed` the characters up to the one at hand are read as, each way, and from which on: every one can be the first. Of two
  // from which as much is, the later.
  let read = new Map<number, number>();
  let to = 0;
  for (const c of text) {
    const at = to;
    to += c.length;
    if (c === " ") continue;
    const next = new Map<number, number>();
    const add = (n: number, from: number) => next.set(n, Math.max(from, next.get(n) ?? 0));
    for (const [n, from] of read.set(0, at)) {
      if (c === typed[n]) add(n + 1, from);
      for (const r of readings(c)) {
        if (r.startsWith(typed.slice(n))) return { from, to };
        if (typed.startsWith(r, n)) add(n + r.length, from);
        if (typed[n] === r[0]) add(n + 1, from);
      }
    }
    const from = next.get(typed.length);
    if (from !== undefined) return { from, to };
    read = next;
  }
  return null;
}
