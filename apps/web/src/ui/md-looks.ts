// How a description looks as it is written (docs/ui.md#其他): what its words are shown in, and which of its characters are Markdown's own.
// Read by the preview's parser, as the formats are (md-formats.ts), and loaded with it.

import type { Look, Looks } from "./md-edit";
import { type Node, at, formatOf, inside, parsed } from "./md-formats";

/** A `>` going on with a quote on a line of a paragraph in it. */
const QUOTED = /\n[ \t]*(?:>[ \t]*)+/g;
/** A backslash that takes what is after it for itself. */
const ESCAPE = /\\(?=[!-/:-@[-`{-~])/g;

/** The looks of `text`, in the order they start, each before those within it. */
export function looks(text: string): Looks {
  const out: Looks = [];
  const look = (from: number, to: number, as: Look) => from < to && out.push([from, to, as]);
  /** Markdown's own characters from `from` to `to`, without the spaces around them. */
  const sign = (from: number, to: number) => {
    const s = text.slice(from, to);
    if (s.trim()) look(from + s.search(/\S/), to - (s.length - s.trimEnd().length), "sign");
  };
  /** `n`, whose own characters are those before, between and after what is in it, the rest shown `as`. */
  const within = (n: Node, quoted: boolean, as?: Look) => {
    const [from, to] = at(n);
    const parts = inside(n, text);
    if (!parts.length) return sign(from, to);
    const [start, end] = [at(parts[0])[0], at(parts.at(-1)!)[1]];
    sign(from, start);
    if (as) look(start, end, as);
    parts.forEach((part, i) => {
      if (i) sign(at(parts[i - 1])[1], at(part)[0]);
      // The items in a ticked one are ticked on their own.
      if (n.type === "listItem" && n.checked && part.type !== "list") look(...at(part), "done");
      show(part, quoted);
    });
    sign(end, to);
  };
  const show = (n: Node, quoted: boolean): void => {
    const [from, to] = at(n);
    const source = text.slice(from, to);
    if (n.type === "text") {
      const signs = [...source.matchAll(ESCAPE), ...(quoted ? source.matchAll(QUOTED) : [])].sort((a, b) => a.index - b.index);
      for (const m of signs) sign(from + m.index, from + m.index + m[0].length);
    } else if (n.type === "inlineCode") {
      const ticks = /^`+/.exec(source)![0].length;
      sign(from, from + ticks);
      look(from + ticks, to - ticks, "code");
      sign(to - ticks, to);
    } else if (n.type === "code") {
      const lines = /^(?:`{3,}|~{3,})[^\n]*/.exec(source);
      if (!lines) return;
      sign(from, from + lines[0].length);
      const last = source.lastIndexOf("\n") + 1;
      if (last > lines[0].length && /^[ \t>]*(?:`{3,}|~{3,})[ \t]*$/.test(source.slice(last))) sign(from + last, to);
    } else if (n.type === "image" || n.type === "imageReference") {
      const alt = n.alt && source.startsWith(n.alt, 2) ? 2 + n.alt.length : 2;
      sign(from, from + 2);
      look(from + 2, from + alt, "link");
      sign(from + alt, to);
    } else if (n.type === "thematicBreak" || n.type === "definition") sign(from, to);
    else if (n.type === "footnoteReference") look(from, to, "link");
    else if (n.children) {
      within(n, quoted || n.type === "blockquote", n.type === "heading" ? "heading" : n.type === "blockquote" ? "quote" : /^link/.test(n.type) ? "link" : formatOf(n));
    }
  };
  parsed(text).children!.forEach((n) => show(n, false));
  return out;
}
