// Where what a search looks for is, marked: in what it found, and in the details of what is opened while it shows (docs/design.md#搜索).

import { useLayoutEffect, useSyncExternalStore } from "react";
import { type Query, hits, searching } from "../domain/search";

/** `text` with what `q` looks for marked; `read` too, what is read so, as a title is found by pinyin. Without `q`, as it is. */
export function Hits({ q, text, read }: { q: Query | null; text: string; read?: boolean }) {
  const spots = q ? hits(q, text, read) : [];
  if (!spots.length) return text;
  return (
    <>
      {spots.map(({ from, to }, i) => [
        text.slice(spots[i - 1]?.to ?? 0, from),
        <mark key={from} className="hit">
          {text.slice(from, to)}
        </mark>,
      ])}
      {text.slice(spots.at(-1)!.to)}
    </>
  );
}

/** Of the HTML syntax tree, what marking needs. */
type Html = { type: string; value?: string; tagName?: string; properties?: object; children?: Html[] };

/** The same in a description shown as Markdown: of each run of words of one format. */
export function marked(q: Query) {
  const within = (node: Html): Html[] => {
    if (node.children) node.children = node.children.flatMap(within);
    if (node.type !== "text") return [node];
    let at = 0;
    const parts = hits(q, node.value!).flatMap(({ from, to }): Html[] => {
      const before = { type: "text", value: node.value!.slice(at, from) };
      at = to;
      return [before, { type: "element", tagName: "mark", properties: { className: ["hit"] }, children: [{ type: "text", value: node.value!.slice(from, to) }] }];
    });
    return [...parts, { type: "text", value: node.value!.slice(at) }].filter((n) => n.value !== "");
  };
  return () => (tree: Html) => void within(tree);
}

let looked: Query | null = null;
const listeners = new Set<() => void>();
const look = (q: Query | null) => {
  looked = q;
  for (const l of listeners) l();
};
const listen = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Has the details opened while this shows mark what `query` looks for. */
export function useLookFor(query: string) {
  useLayoutEffect(() => {
    look(searching(query));
    return () => look(null);
  }, [query]);
}

/** What the search over the page looks for, while there is one. */
export const useLookedFor = () => useSyncExternalStore(listen, () => looked);
