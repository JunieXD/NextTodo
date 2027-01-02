// Markdown as plain text, to paste where it isn't read as such (docs/ui.md#其他): without the characters that are Markdown's own, as the preview's
// parser has them. Lists, quotes and tables keep theirs, which say as much there; loaded with the preview, large as the parser is.

import { CHARACTER, type Node, at, formatOf, inside, parsed, said, shownBy } from "./md-formats";

export function plainText(markdown: string): string {
  const text = markdown.replace(/\r\n?/g, "\n");
  const root = parsed(text);
  /** Where the links written by name go: of two of a name the first, as in the preview. */
  const defined = new Map<string, string>();
  const define = (n: Node) => {
    if (n.type === "definition" && !defined.has(n.identifier!)) defined.set(n.identifier!, n.url!);
    n.children?.forEach(define);
  };
  define(root);
  /** What is written otherwise, and as what. */
  const changes: [from: number, to: number, as: string][] = [];
  const put = (from: number, to: number, as = "") => void (from < to && changes.push([from, to, as]));
  /** Where a link or a picture, which ends at `to`, goes, to stand after its `words`: nothing where they say so, or it is an attachment,
   * named by them. */
  const goes = (n: Node, words: string, to: number) => {
    const url = n.url ?? defined.get(n.identifier!) ?? "";
    if (/^attachment:/.test(url) || [url, url.replace(/^(?:https?:\/\/|mailto:)/, "")].includes(words)) return "";
    // Apart from what comes next, which would be taken for more of it.
    return `${words && " "}${url}${/[^\s!-/:-@[-`{-~]/.test(text.charAt(to)) ? " " : ""}`;
  };
  const show = (n: Node): void => {
    const [from, to] = at(n);
    const source = text.slice(from, to);
    if (n.type === "text") {
      let left = n.value!;
      for (const { 0: c, index } of source.matchAll(CHARACTER)) {
        const is = shownBy(c, left);
        if (is !== c && is !== "\n") put(from + index, from + index + c.length, is);
        if (left.startsWith(is)) left = left.slice(is.length);
      }
    } else if (n.type === "break") {
      if (source[0] === "\\") put(from, from + 1);
    } else if (n.type === "inlineCode") put(from, to, n.value);
    else if (n.type === "code") {
      const opening = /^(?:`{3,}|~{3,})[^\n]*\n?/.exec(source)?.[0];
      if (!opening) return;
      const line = text.lastIndexOf("\n", from - 1) + 1;
      put(/^[ \t>]*$/.test(text.slice(line, from)) ? line : from, from + opening.length);
      // Closed, it has a line more than it says; never closed, its last may look as if it did.
      const rest = source.slice(opening.length);
      if (n.value ? rest.split("\n").length > n.value.split("\n").length : rest.trim()) put(to - /\n?[^\n]*$/.exec(rest)![0].length, to);
    } else if (n.type === "image" || n.type === "imageReference") put(from, to, (n.alt ?? "") + goes(n, n.alt ?? "", to));
    else if (n.type === "definition") put(from, to + 1);
    else if (n.children) {
      const link = n.type === "link" || n.type === "linkReference";
      // Written bare, or between `<` and `>`: nothing in it is escaped.
      if (link && source[0] !== "[") return put(from, to, said(n));
      const parts = inside(n, text);
      if (link || n.type === "heading" || formatOf(n)) {
        const end = parts.length ? at(parts.at(-1)!)[1] : from;
        if (parts.length) put(from, at(parts[0])[0]);
        put(end, to, link ? goes(n, said(n), to) : "");
      }
      if (n.type === "listItem" && /^[*+]/.test(source)) put(from, from + 1, "-");
      parts.forEach(show);
    }
  };
  root.children!.forEach(show);
  let on = 0;
  const out = changes.sort(([a], [b]) => a - b).map(([from, to, as]) => {
    const kept = text.slice(on, from);
    on = to;
    return kept + as;
  });
  return out.join("") + text.slice(on);
}
