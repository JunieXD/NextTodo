// The box a description is written in (docs/ui.md#其他), as NextTodo's own (description-box.tsx) and plugins'
// `nt-editor` have it: as tall as what is written in it, the line with the cursor in sight, and what the keys and the
// buttons below it do. Of no framework: plugins' frames load it too.

import { ends } from "./ends";
import { type Edit, type ListKind, continueList, indentList, toggleList } from "./md-lists";

/** Makes `box` as tall as what is written in it, measured on `copy`, as wide: the box itself, cut short to
 * be measured, would cut short what scrolls around it, which would jump. */
export function fit(box: HTMLTextAreaElement, copy: HTMLTextAreaElement) {
  copy.value = box.value;
  box.style.height = `${copy.scrollHeight}px`;
}

/** Scrolls what `box` is in, as little as it takes, to bring the line with the cursor in sight: `copy`,
 * measured up to the cursor, is put on that line for it. */
export function reveal(box: HTMLTextAreaElement, copy: HTMLTextAreaElement) {
  const { lineHeight, paddingBottom } = getComputedStyle(box);
  const line = parseFloat(lineHeight);
  copy.value = box.value.slice(0, box.selectionEnd);
  copy.style.top = `${box.offsetTop + copy.scrollHeight - parseFloat(paddingBottom) - line}px`;
  copy.style.height = `${line}px`;
  copy.scrollIntoView({ block: "nearest" });
  copy.style.height = "";
}

/** Makes `e` in `area` through the browser, heard as typing is (`input`, by React too). */
function apply(area: HTMLTextAreaElement, e: Edit) {
  area.focus();
  area.setSelectionRange(e.from, e.to);
  if (e.text) document.execCommand("insertText", false, e.text);
  else if (e.from < e.to) document.execCommand("delete");
  area.setSelectionRange(...e.select);
}

const mac = /Mac|iPhone|iPad/.test(navigator.userAgent);

/** What words are formatted in, by md-formats.ts. */
export type Format = "bold" | "mark" | "strike" | "italic" | "underline";

/** Formats the words selected from `from` to `to` in `text`, or no more. */
export type Toggle = (text: string, from: number, to: number, format: Format) => Promise<Edit | null>;

/** The keys of each format, with ⌘, or Ctrl where it isn't a Mac. */
const KEYS: Record<Format, string> = { bold: "B", italic: "I", underline: "U", strike: "⇧X", mark: "⇧H" };

export const isFormat = (name: string): name is Format => Object.hasOwn(KEYS, name);

/** Those as they are written, `⇧⌘X` or `Ctrl + Shift + X`; and undo's. */
export const keysOf = (what: Format | "undo") => {
  const keys = what === "undo" ? "Z" : KEYS[what];
  return mac ? keys.replace(/.$/, "⌘$&") : `Ctrl + ${keys.replace("⇧", "Shift + ")}`;
};

/** The buttons below the box, `row`, scroll sideways where they don't all fit, by a wheel too, until the function given back is
 * called, fading out on the side with more. */
export function sideways(row: HTMLElement) {
  const wheel = (e: WheelEvent) => {
    const was = row.scrollLeft;
    if (!e.deltaX && !e.ctrlKey) row.scrollLeft += e.deltaY * (e.deltaMode ? 16 : 1);
    if (row.scrollLeft !== was) e.preventDefault();
  };
  const stop = ends(row, true)!;
  row.addEventListener("wheel", wheel, { passive: false });
  return () => {
    stop();
    row.removeEventListener("wheel", wheel);
  };
}

/** What words are shown in as they are written: their format, or what else they are; or the `sign`s of it, Markdown's own characters. */
export type Look = Format | "heading" | "link" | "code" | "quote" | "done" | "sign" | "composing";

/** Where each is in a text, in the order they start, one before those within it (md-looks.ts). */
export type Looks = [from: number, to: number, as: Look][];

/** Tells how a text looks, now or later. */
export type Read = (text: string) => Looks | Promise<Looks>;

/** `looks` of `was`, each where its words are in `now`, what changed between the two being one stretch: it is of a look only within its
 * words, not at either end. */
export function moved(looks: Looks, was: string, now: string): Looks {
  const most = Math.min(was.length, now.length);
  let from = 0;
  while (from < most && was[from] === now[from]) from++;
  let same = 0;
  while (same < most - from && was[was.length - 1 - same] === now[now.length - 1 - same]) same++;
  const [to, by] = [was.length - same, now.length - was.length];
  return looks.flatMap(([a, b, as]): Looks => {
    const start = a >= to ? a + by : Math.min(a, to + by);
    const end = b <= from ? b : b >= to ? b + by : from;
    return start < end ? [[start, end, as]] : [];
  });
}

/** Puts `text` in `layer`, each of `looks` in an element of its class. */
function dress(layer: HTMLElement, text: string, looks: Looks) {
  const whole = document.createDocumentFragment();
  // Those begun and not ended yet, each in the one before.
  const open: { to: number; in: ParentNode }[] = [{ to: text.length, in: whole }];
  let on = 0;
  const write = (to: number) => {
    if (on < to) open.at(-1)!.in.append(text.slice(on, to));
    on = Math.max(on, to);
  };
  const end = (at: number) => {
    for (let last = open.at(-1)!; open.length > 1 && last.to <= at; last = open.at(-1)!) {
      write(last.to);
      open.pop();
    }
  };
  for (const [from, to, as] of looks) {
    end(from);
    write(from);
    const el = document.createElement("span");
    el.className = `look-${as}`;
    open.at(-1)!.in.append(el);
    open.push({ to: Math.min(to, open.at(-1)!.to), in: el });
  }
  end(text.length);
  write(text.length);
  layer.replaceChildren(whole);
}

/** A text up to this long is read again at each letter; a longer one, which may take a phone longer than a letter does, once typing rests. */
const AT_ONCE = 2000;
const REST = 200;

/** Shows what is written in `box` in `under`, a layer under it, as `read` says it looks, now or later; until then what was read before goes
 * along with what is typed. The box's own words are not seen, only its cursor and what is selected (`.md-look` in sheets.css). What an input
 * method composes goes in `over`, one over it: the box may colour what is behind that. Until `stop`. */
export function showing(box: HTMLTextAreaElement, under: HTMLElement, over: HTMLElement, read: Read) {
  let text = "";
  let looks: Looks = [];
  // What an input method composes, and where it began: a word typed before, taken up again, ends there.
  let composed = "";
  let began = 0;
  let timer = 0;
  let stopped = false;
  const put = (now: Looks) => {
    looks = now;
    const at = composed ? [began, box.selectionEnd - composed.length].find((at) => at >= 0 && text.startsWith(composed, at)) : undefined;
    const composing: Looks = at === undefined ? [] : [[at, at + composed.length, "composing"]];
    dress(under, text, [...looks, ...composing].sort((a, b) => a[0] - b[0] || b[1] - a[1]));
    dress(over, composing.length ? text : "", composing);
  };
  const look = () => {
    const [of, found] = [text, read(text)];
    if (Array.isArray(found)) return put(found);
    put(looks);
    void found.then((found) => !stopped && text === of && put(found));
  };
  const begin = () => {
    began = box.selectionStart;
  };
  const composing = (e: CompositionEvent) => {
    composed = e.type === "compositionend" ? "" : e.data;
    put(looks);
  };
  box.addEventListener("compositionstart", begin);
  box.addEventListener("compositionupdate", composing);
  box.addEventListener("compositionend", composing);
  return {
    /** Once what is written has changed, by typing or from elsewhere. */
    draw() {
      if (box.value === text) return;
      looks = moved(looks, text, box.value);
      text = box.value;
      clearTimeout(timer);
      if (text.length <= AT_ONCE) return look();
      put(looks);
      timer = window.setTimeout(look, REST);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      box.removeEventListener("compositionstart", begin);
      box.removeEventListener("compositionupdate", composing);
      box.removeEventListener("compositionend", composing);
    },
  };
}

export type Showing = ReturnType<typeof showing>;

type Snapshot = { text: string; select: [number, number] };

/** Typing, which goes into one step of undo while it keeps on in one place without a pause. */
const TYPING = /^(insertText|deleteContentBackward|deleteContentForward)$/;
const PAUSE = 1000;

/** What the keys and the buttons below `area` do to what is written in it, until `stop`: Enter going on with a list,
 * Tab moving items, those of the formats, should `toggle` have them, and undo and redo of the box's own, by the button and the keys, as the
 * document's would take back what was typed in other boxes too, as a task's title. `undoable` hears whether there is anything to undo. */
export function editing(area: HTMLTextAreaElement, undoable: (can: boolean) => void, toggle?: Toggle) {
  const past: Snapshot[] = [];
  const future: Snapshot[] = [];
  const now = (): Snapshot => ({ text: area.value, select: [area.selectionStart, area.selectionEnd] });
  // The text as its last change here left it: one changed from elsewhere since, as an attachment's
  // reference put in, is a step too.
  let seen = now();
  // When typing last went into the step on top, and whether it put in or took out; -Infinity when
  // the next starts a step.
  let typed = -Infinity;
  let kind = "";
  // What it was before an input method began composing, while it does.
  let composed: Snapshot | null = null;
  // While it changes the text itself, which is no step of the user's.
  let quiet = false;
  let stopped = false;
  const step = (s: Snapshot) => {
    past.push(s);
    future.length = 0;
    undoable(true);
  };
  // Ends what an input method composes, a step once it has put something in: as it finishes, or
  // before a button or undo changes the text under it.
  const settle = () => {
    if (composed && area.value !== composed.text && past.at(-1)?.text !== composed.text) step(composed);
    composed = null;
  };
  const sync = () => {
    if (area.value === seen.text) return;
    step(seen);
    seen = now();
    typed = -Infinity;
  };
  const record = () => {
    sync();
    if (past.at(-1)?.text !== area.value) step(now());
  };
  const edit = (e: Edit) => {
    settle();
    sync();
    if (area.value.slice(e.from, e.to) === e.text) {
      area.focus();
      return area.setSelectionRange(...e.select);
    }
    record();
    quiet = true;
    apply(area, e);
    quiet = false;
    seen = now();
    typed = -Infinity;
  };
  const restore = (from: Snapshot[], to: Snapshot[]) => {
    settle();
    sync();
    const s = from.pop();
    if (!s) return;
    to.push(now());
    quiet = true;
    apply(area, { from: 0, to: area.value.length, text: s.text, select: s.select });
    quiet = false;
    seen = now();
    typed = -Infinity;
    undoable(past.length > 0);
  };
  const indent = (by: 1 | -1) => {
    const next = indentList(area.value, area.selectionStart, area.selectionEnd, by);
    if (next) edit(next);
    return !!next;
  };
  // One press after another, those on the same words each going by what the ones before made of them, `on.at`: none once more was typed,
  // the cursor went elsewhere or the box was closed.
  let turn = Promise.resolve();
  let on = { at: seen };
  const same = (a: Snapshot, b: Snapshot) => a.text === b.text && String(a.select) === String(b.select);
  const format = (f: Format) => {
    if (!same(now(), on.at)) on = { at: now() };
    const mine = on;
    const still = () => !stopped && mine === on && same(now(), mine.at);
    const press = async () => {
      const { text, select } = mine.at;
      const next = still() ? await toggle!(text, ...select, f) : null;
      if (!next || !still()) return;
      edit(next);
      mine.at = now();
    };
    return (turn = turn.then(press, press));
  };
  const before = (e: InputEvent) => {
    if (quiet) return;
    // By the line break Enter would make, which Enter only confirming what an input method was
    // composing doesn't.
    if ((e.inputType === "insertLineBreak" || e.inputType === "insertParagraph") && area.selectionStart === area.selectionEnd) {
      const next = continueList(area.value, area.selectionStart);
      if (next) {
        e.preventDefault();
        return edit(next);
      }
    }
    // What an input method composes is one step, from where it started.
    if (e.isComposing || e.inputType === "insertCompositionText") return;
    const typing = TYPING.test(e.inputType);
    const was = kind;
    kind = e.inputType.slice(0, 6);
    const moved = area.selectionStart !== seen.select[0] || area.selectionEnd !== seen.select[1];
    if (!typing || moved || e.timeStamp - typed > PAUSE || kind !== was) record();
    else sync();
    typed = typing ? e.timeStamp : -Infinity;
  };
  const composing = () => {
    sync();
    composed = now();
  };
  const composedDone = () => {
    settle();
    typed = -Infinity;
  };
  const changed = () => {
    seen = now();
  };
  const keys = (e: KeyboardEvent) => {
    // Tab moves items in a level, and with Shift out; elsewhere, and where they can't move, it moves
    // the focus, as it does: it never keeps it in the box.
    if (e.key === "Tab" && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing) {
      if (indent(e.shiftKey ? -1 : 1)) e.preventDefault();
      return;
    }
    const key = e.key.toLowerCase();
    const pressed = (e.shiftKey ? "⇧" : "") + key.toUpperCase();
    const f = toggle && !e.altKey && !e.isComposing && e.metaKey === mac && e.ctrlKey !== mac && (Object.keys(KEYS) as Format[]).find((f) => KEYS[f] === pressed);
    if (f) {
      e.preventDefault();
      return void format(f);
    }
    const undo = (e.metaKey || e.ctrlKey) && !e.altKey && key === "z";
    if (!undo && !(e.ctrlKey && !e.metaKey && key === "y")) return;
    e.preventDefault();
    if (undo && !e.shiftKey) restore(past, future);
    else restore(future, past);
  };
  // The browser's own undo, from its menu, goes to whichever box was edited last: while this one has
  // the focus, it is this one's.
  const history = (e: InputEvent) => {
    if ((e.inputType !== "historyUndo" && e.inputType !== "historyRedo") || !area.matches(":focus")) return;
    e.preventDefault();
    if (e.inputType === "historyUndo") restore(past, future);
    else restore(future, past);
  };
  area.addEventListener("beforeinput", before);
  area.addEventListener("compositionstart", composing);
  area.addEventListener("compositionend", composedDone);
  area.addEventListener("input", changed);
  area.addEventListener("keydown", keys);
  document.addEventListener("beforeinput", history, true);
  return {
    /** After whatever changed the text from elsewhere. */
    sync,
    list: (kind: ListKind) => edit(toggleList(area.value, area.selectionStart, area.selectionEnd, kind)),
    indent,
    format,
    /** `text` in place of what is selected, the cursor after it. */
    insert: (text: string) => {
      const from = area.selectionStart;
      edit({ from, to: area.selectionEnd, text, select: [from + text.length, from + text.length] });
    },
    /** `text` in place of all that is written, the cursor after it. */
    replace: (text: string) => edit({ from: 0, to: area.value.length, text, select: [text.length, text.length] }),
    undo: () => restore(past, future),
    stop() {
      stopped = true;
      area.removeEventListener("beforeinput", before);
      area.removeEventListener("compositionstart", composing);
      area.removeEventListener("compositionend", composedDone);
      area.removeEventListener("input", changed);
      area.removeEventListener("keydown", keys);
      document.removeEventListener("beforeinput", history, true);
    },
  };
}

export type Editing = ReturnType<typeof editing>;
