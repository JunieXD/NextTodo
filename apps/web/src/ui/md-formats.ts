// Formatting words in a description's Markdown (docs/ui.md#其他): what the buttons below the box and their keys do to the text. It is
// read as the preview reads it, by the same parser, which alone knows what is formatted and what no mark goes in; and what is written is
// read again, to be sure it shows what was meant. Loaded with the preview, large as the parser is; plugins' frames ask for it
// (`nt-editor`).

import remarkParse from "remark-parse";
import { unified } from "unified";
import type { Format } from "./md-edit";
import type { Edit } from "./md-lists";
import { reading } from "./Markdown";

/** Of the syntax tree, what is needed here and where its looks are told (md-looks.ts). */
export interface Node {
  type: string;
  url?: string;
  identifier?: string;
  value?: string;
  alt?: string | null;
  checked?: boolean | null;
  children?: Node[];
  data?: { hName?: string };
  position?: { start: { offset?: number }; end: { offset?: number } };
}

const parser = unified().use(remarkParse).use(reading).freeze();
export const parsed = (text: string) => parser.runSync(parser.parse(text)) as Node;

/** The nodes that show words in a format. */
const FORMATS: Record<string, Format> = { strong: "bold", emphasis: "italic", delete: "strike", mark: "mark", u: "underline" };

type Marks = Record<Format, [open: string, close: string]>;
/** What each has before its words and after. Of those on the same words, the first goes around the others: tags are read beside any
 * character, and `==` beside most, Markdown's own marks not beside some. */
const MARKS: Marks = { underline: ["<u>", "</u>"], mark: ["==", "=="], strike: ["~~", "~~"], bold: ["**", "**"], italic: ["*", "*"] };
const ORDER = Object.keys(MARKS) as Format[];

/** How it is written: with which `marks`; the format that goes on the `longest` around the others, or always the first; links written
 * bare so, or not, `wrapped`. */
interface Way {
  marks: Marks;
  longest: boolean;
  wrapped: boolean;
}
/** Other marks for bold and italic: stars side by side may be taken for others. */
const STARS: Marks[] = [MARKS, { ...MARKS, italic: ["_", "_"] }, { ...MARKS, bold: ["__", "__"] }];
/** The first that shows what is meant is taken: a mark after a bare link would be part of it, and one beside a letter isn't taken for one
 * with another right after it. */
const WAYS: Way[] = STARS.flatMap((marks) => [true, false].flatMap((longest) => [false, true].map((wrapped) => ({ marks, longest, wrapped }))));

/** What starts a line before its words: a quote's mark, a heading's, an item's of a list with its box. */
const LEAD = /^[ \t]*(?:>[ \t]*)*(?:#{1,6}[ \t]+|(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/;
/** A character: one escaped, one by its name; the end of a line, with what starts the next. */
export const CHARACTER = /\n[ \t]*(?:>[ \t]*)*|\\[!-/:-@[-`{-~]|&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]*);|[\s\S]/giu;
const FIRST = new RegExp(CHARACTER.source, "iu");

/** What is formatted whole, from `from` to `to` in the text: a character, code, a picture, a link. What it `shows`, and `in` which formats;
 * none goes past the `end` of a line. A `link` has where it goes to and its `words`; one with some of them formatted is two ends, its words
 * between them, each by itself. One written bare is written `as` one that isn't where a mark after it would be part of it. */
interface Atom {
  from: number;
  to: number;
  shows: string;
  in: ReadonlySet<Format>;
  end?: true;
  link?: string;
  words?: string[];
  as?: string;
}

/** Words in a format, from `start` to `end` between their marks, with these from `from` to `to`. */
interface Span {
  format: Format;
  from: number;
  start: number;
  end: number;
  to: number;
}

export const at = (n: Node): [number, number] => [n.position!.start.offset!, n.position!.end.offset!];
export const said = (n: Node): string => n.value ?? n.children?.map(said).join("") ?? "";
/** What the character written as `c` shows, `left` being what its words have left to say: `&nope;`, no character's name, as it is. */
export const shownBy = (c: string, left: string) =>
  c[0] === "\n" ? "\n" : c.length < 2 ? c : c[0] === "\\" ? c[1] : c[0] === "&" && left && !left.startsWith(c) ? String.fromCodePoint(left.codePointAt(0)!) : c;
const blank = (a: Atom) => !a.end && !a.shows.trim();
export const formatOf = (n: Node) => (n.children?.length ? FORMATS[n.data?.hName ?? n.type] : undefined);

/** `nodes`, whose words are from `from` to `to` in `text`, each with its place there: an address of mail and what is around it have none,
 * found only once the rest is read. */
function placed(nodes: Node[], text: string, from: number, to: number): Node[] {
  let on = from;
  return nodes.map((n) => {
    if (n.position) {
      on = at(n)[1];
      return n;
    }
    const start = on;
    for (let left = said(n); left && on < to; ) {
      const [c] = text.slice(on).match(FIRST)!;
      const is = shownBy(c, left);
      // Of the spaces at the end of a line it says nothing.
      if (left.startsWith(is)) left = left.slice(is.length);
      on += c.length;
    }
    return { ...n, position: { start: { offset: start }, end: { offset: on } } };
  });
}

const MARK = /^(?:<u>|\*\*(?!\*)|__(?!_)|==|~~|[*_~])/;
/** What is before the words of a heading, a table's cell or a format. */
const BEFORE: Record<string, RegExp | undefined> = {
  heading: /^#{1,6}[ \t]+/,
  tableCell: /^\|[ \t]*/,
  ...Object.fromEntries(["marked", ...Object.keys(FORMATS)].map((type) => [type, MARK])),
};

/** What is in `of`, each with its place in `text`. */
export function inside(of: Node, text: string): Node[] {
  const [start, end] = at(of);
  const before = BEFORE[of.type]?.exec(text.slice(start, start + 200));
  return placed(of.children!, text, start + (before?.[0].length ?? 0), end);
}

/** `text` as the preview has it: the `runs` of words to format, a paragraph, a heading or a table's cell each; and what is formatted in
 * them. */
function read(text: string): { runs: Atom[][]; spans: Span[] } {
  const [runs, spans]: [Atom[][], Span[]] = [[], []];
  const within = (of: Node, run: Atom[], formats: ReadonlySet<Format>) => {
    const nodes = inside(of, text);
    nodes.forEach((n, i) => {
      const [from, to] = at(n);
      const source = text.slice(from, to);
      const format = formatOf(n);
      if (n.type === "text") {
        for (const { 0: c, index } of source.matchAll(CHARACTER)) run.push({ from: from + index, to: from + index + c.length, shows: c, in: formats, ...(c[0] === "\n" && { end: true }) });
      } else if (format) {
        const words = run.length;
        within(n, run, new Set([...formats, format]));
        spans.push({ format, from, start: run[words].from, end: run.at(-1)!.to, to });
      } else if (n.type === "link" || n.type === "linkReference") {
        const link = n.url ?? n.identifier!;
        const words: Atom[] = [];
        within(n, words, formats);
        const as = /^[<[]/.test(source) ? undefined : /^[a-z][a-z\d+.-]*:/i.test(source) ? `<${source}>` : `[${source}](${link})`;
        if (words.every((w) => w.in === formats)) run.push({ from, to, shows: said(n), in: formats, link, words: words.map((w) => w.shows), ...(as && { as }) });
        else {
          const edge = (from: number, to: number, link: string) => run.push({ from, to, shows: "", in: formats, end: true, link });
          edge(from, at(n.children![0])[0], link);
          run.push(...words);
          edge(at(n.children!.at(-1)!)[1], to, "");
        }
      } else run.push({ from, to, shows: source, in: formats, ...(n.type === "break" && { end: true }) });
      // After a line break, what starts the next line is of neither.
      const next = i + 1 < nodes.length ? at(nodes[i + 1])[0] : to;
      if (next > to) run.push({ from: to, to: next, shows: "", in: formats, end: true });
    });
  };
  const blocks = (n: Node) => {
    // Cells past the headings aren't shown.
    if (n.type === "table") return n.children!.forEach((row) => row.children!.slice(0, n.children![0].children!.length).forEach(blocks));
    if (n.type !== "paragraph" && n.type !== "heading" && n.type !== "tableCell") return n.children?.forEach(blocks);
    runs.push([]);
    within(n, runs.at(-1)!, new Set());
  };
  blocks(parsed(text));
  return { runs, spans };
}

type Read = ReturnType<typeof read>;

/** `atoms` written out, each format's marks right beside its words. Where each is then, from and to; and the formats each is in, the spaces
 * at the ends of the words in one being in it no more. */
function written(text: string, atoms: Atom[], { marks, longest, wrapped }: Way): { text: string; places: [number, number][]; formats: Set<Format>[] } {
  const formats = atoms.map((a) => new Set(a.end ? [] : a.in));
  /** Where those in `f` from `i` on end. */
  const until = (i: number, f: Format) => {
    while (formats[i]?.has(f)) i++;
    return i;
  };
  for (const f of ORDER)
    for (let i = 0; i < atoms.length; i++) {
      let [a, b] = [i, (i = until(i, f))];
      while (a < b && blank(atoms[a])) formats[a++].delete(f);
      while (a < b && blank(atoms[b - 1])) formats[--b].delete(f);
    }
  let out = "";
  const places: [number, number][] = [];
  const open: Format[] = [];
  const mark = (m: string) => {
    const last = atoms[places.length - 1];
    if (wrapped && last?.as && out.length === places.at(-1)![1]) {
      const [from] = places.at(-1)!;
      out = out.slice(0, from) + last.as;
      places[places.length - 1] = [from, out.length];
    }
    out += m;
  };
  const close = (goes: (f: Format) => boolean) => {
    const first = open.findIndex(goes);
    if (first >= 0) for (const f of open.splice(first).reverse()) mark(marks[f][1]);
  };
  atoms.forEach((a, i) => {
    close((f) => !formats[i].has(f));
    const opens = blank(a) ? [] : ORDER.filter((f) => formats[i].has(f) && !open.includes(f)).sort((a, b) => (longest ? until(i, b) - until(i, a) : 0));
    for (const f of opens) {
      mark(marks[f][0]);
      open.push(f);
    }
    places.push([out.length, (out += text.slice(a.from, a.to)).length]);
  });
  close(() => true);
  return { text: out, places, formats };
}

/** What `runs` show, the words of it in which formats. */
function shown(runs: Atom[][], formats: (a: Atom) => ReadonlySet<Format> = (a) => a.in): string {
  const word = (w: string, a: Atom) => [w, ...ORDER.filter((f) => w.trim() && formats(a).has(f))];
  const show = (a: Atom) => (a.words ? [[a.link], ...a.words.map((w) => word(w, a)), [""]] : a.link !== undefined ? [[a.link]] : a.end ? [] : [word(a.shows, a)]);
  return JSON.stringify(runs.map((run) => run.flatMap(show)).filter((run) => run.length));
}

/** `picked`, some of each run side by side, in `format` or, all of them so already, not; and where each atom goes. Null where nothing written
 * in Markdown shows that. */
function changed(text: string, { runs, spans }: Read, picked: Atom[][], format: Format): { edit: Edit; place(a: Atom): [number, number] } | null {
  const chosen = new Set(picked.flat());
  const off = [...chosen].every((a) => a.end || blank(a) || a.in.has(format));
  // Each with what is beside it in whatever format: one with it, maybe, or around it. The rest of the text stays as it is.
  const parts = picked.map((atoms) => {
    let [a, b] = [atoms[0].from, atoms.at(-1)!.to];
    for (let s: Span | undefined; (s = spans.find((s) => s.from <= b && s.to >= a && (s.from < a || s.to > b))); ) [a, b] = [Math.min(a, s.from), Math.max(b, s.to)];
    return { a, b, atoms: runs.find((run) => run.includes(atoms[0]))!.filter((x) => x.from >= a && x.to <= b) };
  });
  const now = (a: Atom) => (chosen.has(a) ? { ...a, in: new Set(off ? [...a.in].filter((f) => f !== format) : [...a.in, format]) } : a);
  for (const way of WAYS) {
    const places = new Map<Atom, [number, number]>();
    const formats = new Map<Atom, ReadonlySet<Format>>();
    let out = "";
    parts.forEach(({ a, atoms }, i) => {
      if (i) out += text.slice(parts[i - 1].b, a);
      const w = written(text, atoms.map(now), way);
      const start = parts[0].a + out.length;
      atoms.forEach((x, n) => {
        places.set(x, [start + w.places[n][0], start + w.places[n][1]]);
        formats.set(x, w.formats[n]);
      });
      out += w.text;
    });
    const [from, to] = [parts[0].a, parts.at(-1)!.b];
    if (shown(read(text.slice(0, from) + out + text.slice(to)).runs) !== shown(runs, (a) => formats.get(a) ?? a.in)) continue;
    const place = (a: Atom) => places.get(a)!;
    return { edit: { from, to, text: out, select: [place(picked[0][0])[0], place(picked.at(-1)!.at(-1)!)[1]] }, place };
  }
  return null;
}

/** `atoms` but for those at either end that `goes`, and line ends there. */
function trimmed(atoms: Atom[], goes: (a: Atom) => boolean): Atom[] {
  const stays = (a: Atom) => !a.end && !goes(a);
  return atoms.slice(atoms.findIndex(stays), atoms.findLastIndex(stays) + 1);
}

/** A letter, of nobody's. */
const LETTER = "\uE000";

/** With nothing selected, at `c`, as a letter typed there would be: in the format with a pair of marks put in around the cursor, taken back
 * with nothing typed yet; at the end of words in it, in it no more, the cursor past the mark, or again; within them the words go from
 * it. Null where a letter shows no format, as in code, or makes something else of the line, as of one that sets a table's columns. */
function atCaret(text: string, c: number, format: Format): Edit | null {
  const line = text.lastIndexOf("\n", c - 1) + 1;
  const on = Math.max(c, line + LEAD.exec(text.slice(line).split("\n", 1)[0])![0].length);
  const typed = text.slice(0, on) + LETTER + text.slice(on);
  const now = read(typed);
  const letter = now.runs.flat().find((a) => a.shows === LETTER);
  // What was typed before, without marks put in around the cursor and nothing in them yet.
  let [a, b] = [on, on];
  for (let m; (m = ORDER.map((f) => MARKS[f]).find(([open, close]) => text.slice(0, a).endsWith(open) && text.startsWith(close, b))); ) [a, b] = [a - m[0].length, b + m[1].length];
  if (!letter || shown(now.runs.map((run) => run.filter((x) => x !== letter))) !== shown(read(text.slice(0, a) + text.slice(b)).runs)) return null;
  const s = now.spans.find((s) => s.format === format && s.from < letter.from && s.to > letter.to);
  const words = s ? now.runs.flat().filter((x) => x.from >= s.start && x.to <= s.end) : [letter];
  const done = changed(typed, now, [words.at(-1) === letter ? [letter] : words], format);
  if (!done) return null;
  const [to] = done.place(letter);
  return { from: done.edit.from, to: done.edit.to - 1, text: done.edit.text.replace(LETTER, ""), select: [to, to] };
}

/** Has what is selected from `from` to `to` in `format`, or, all of it so already, not: each paragraph's, line's and cell's words by
 * themselves. With nothing selected, `atCaret`. Null where there is nothing to format. */
export function toggleFormat(text: string, from: number, to: number, format: Format): Edit | null {
  if (from === to) return atCaret(text, from, format);
  const now = read(text);
  const picks = (goes: (a: Atom) => boolean) => now.runs.map((run) => trimmed(run.filter((a) => a.from < to && a.to > from), goes)).filter((p) => p.length);
  // Right beside a letter Markdown takes no mark for one after punctuation: that is left out then.
  for (const goes of [blank, (a: Atom) => /^[\s\p{P}\p{S}]*$/u.test(a.shows)]) {
    const picked = picks(goes);
    const done = picked.length ? changed(text, now, picked, format) : null;
    if (done) return done.edit;
  }
  return null;
}
