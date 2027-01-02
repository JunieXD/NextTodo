// What the user calls plugins' pages on this device (docs/ui/pages.md#排列): their own titles may be too long for a phone's tab bar.

import { keep, read, useKept } from "./kept";
import { useView } from "./session";

/** By the page as `keyOf` (plugins/here.ts) has it. */
export type PageNames = Record<string, string>;

/** Where they are kept, before the user's id. */
const NAMES = "nexttodo.pageNames:";

/** The names given, and how to give page `key` one: none for its own title. */
export function usePageNames(): [PageNames, (key: string, name: string) => void] {
  const under = NAMES + useView().board.me;
  const [kept] = useKept(under);
  const rename = (key: string, name: string) => {
    // Onto what is kept by now: another window may have named another.
    const { [key]: _, ...others } = read<PageNames>(under) ?? {};
    keep(under, JSON.stringify(name ? { ...others, [key]: name } : others));
  };
  return [kept ? (JSON.parse(kept) as PageNames) : {}, rename];
}
