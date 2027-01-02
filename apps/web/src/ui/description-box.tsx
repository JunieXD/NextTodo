// The box a description is written in, a task's, a new one's or a folder's: as tall as what is written in
// it, the line with the cursor in sight as it is written, and the buttons of lists and formats below it.

import { Bold, Highlighter, Italic, ListIndentDecrease, ListIndentIncrease, ListOrdered, type LucideIcon, SquareCheck, Strikethrough, Underline } from "lucide-react";
import { type ComponentProps, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { tr } from "../i18n";
import { Tip } from "./feedback";
import { BulletList, Icon, Undo2 } from "./icons";
import { ahead } from "./later";
import { type Editing, type Format, type Looks, type Read, type Showing, type Toggle, editing, fit, keysOf, reveal, showing, sideways } from "./md-edit";

let looks: ((text: string) => Looks) | undefined;
const load = () =>
  import("./md-looks").then(
    (m) => (looks = m.looks),
    // Words are seen as they are written then, which the formats below the box, missing with it, tell of.
    () => (looks = () => []),
  );
ahead(load);
/** How a text looks, at once if `load` is done. */
const read: Read = (text) => looks?.(text) ?? load().then((looks) => looks(text));

/** The box and the buttons below it, in a group with `writing`. Opens `initial` tall, as what it
 * takes the place of, until fitted: what scrolls around it is not cut short meanwhile. With `start`,
 * focused as it opens, the cursor there. `version` changes as its undo starts again from what is in it;
 * 完成, with `onDone`, ends the writing. */
export function DescriptionBox({
  area,
  text,
  onText,
  initial,
  start,
  version,
  onDone,
  ...on
}: {
  area: RefObject<HTMLTextAreaElement | null>;
  text: string;
  onText(text: string): void;
  initial?: number;
  start?: number;
  version?: number;
  onDone?(): void;
} & Pick<ComponentProps<"textarea">, "onFocus" | "onBlur" | "onPaste" | "onDrop">) {
  const copy = useRef<HTMLTextAreaElement>(null);
  const under = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const shown = useRef<Showing>(null);
  /** Whether it was last written in by a key or a button, which brings the cursor in sight. */
  const typed = useRef(false);
  useLayoutEffect(() => {
    shown.current = showing(area.current!, under.current!, over.current!, read);
    return shown.current.stop;
  }, [area]);
  useLayoutEffect(() => {
    const [box, measure] = [area.current!, copy.current!];
    shown.current!.draw();
    fit(box, measure);
    if (!typed.current) return;
    typed.current = false;
    // Once the edit has put the cursor where it goes, as a button does after putting the text in.
    queueMicrotask(() => reveal(box, measure));
  });
  useLayoutEffect(() => {
    if (start === undefined) return;
    const box = area.current!;
    box.focus({ preventScroll: true });
    box.setSelectionRange(start, start);
    reveal(box, copy.current!);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as it opens
  }, []);
  // Wrapped anew as it is narrowed or widened: the copy is as wide, and only its width changes.
  useEffect(() => {
    const [box, measure] = [area.current!, copy.current!];
    const sized = new ResizeObserver(() => fit(box, measure));
    sized.observe(measure);
    return () => sized.disconnect();
  }, [area]);
  return (
    <>
      <div className="md-box">
        <div ref={under} className="md-edit md-look" aria-hidden />
        <textarea
          ref={area}
          className="md-edit"
          style={{ height: initial }}
          value={text}
          placeholder={tr("添加描述，支持 Markdown")}
          aria-label={tr("描述")}
          onChange={(e) => {
            typed.current = true;
            onText(e.target.value);
          }}
          {...on}
        />
        <textarea ref={copy} className="md-edit md-copy" />
        <div ref={over} className="md-edit md-look md-over" aria-hidden />
      </div>
      <Buttons key={version} area={area} onDone={onDone} />
    </>
  );
}

const formats = () => import("./md-formats");
const toggle: Toggle = async (...of) => (await formats()).toggleFormat(...of);

/** The buttons below the box, which leave the focus, and the keyboard, where they are; and what the keys do in it
 * (`editing`). 完成, with `onDone`, ends the writing. */
function Buttons({ area, onDone }: { area: RefObject<HTMLTextAreaElement | null>; onDone?: () => void }) {
  const [undoable, setUndoable] = useState(false);
  const act = useRef<Editing>(null);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => sideways(row.current!), []);
  useEffect(() => {
    act.current = editing(area.current!, setUndoable, toggle);
    // To be there by the first of them used.
    void formats();
    return act.current.stop;
  }, [area]);
  // After whatever changed the text from elsewhere.
  useEffect(() => act.current!.sync());
  const button = (label: string, icon: LucideIcon, onClick: () => void, keys?: string, disabled = false) => (
    <Tip label={label} keys={keys}>
      <button type="button" className="icon-btn" disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
        <Icon of={icon} />
      </button>
    </Tip>
  );
  const format = (f: Format, label: string, icon: LucideIcon) => button(label, icon, () => void act.current!.format(f), keysOf(f));
  return (
    <div className="md-tools">
      <div className="md-row" ref={row}>
        {button(tr("清单"), SquareCheck, () => act.current!.list("check"))}
        {button(tr("列表"), BulletList, () => act.current!.list("bullet"))}
        {button(tr("编号"), ListOrdered, () => act.current!.list("number"))}
        {button(tr("减少缩进"), ListIndentDecrease, () => act.current!.indent(-1))}
        {button(tr("增加缩进"), ListIndentIncrease, () => act.current!.indent(1))}
        {format("bold", tr("粗体"), Bold)}
        {format("mark", tr("高亮"), Highlighter)}
        {format("strike", tr("删除线"), Strikethrough)}
        {format("italic", tr("斜体"), Italic)}
        {format("underline", tr("下划线"), Underline)}
      </div>
      <span className="md-end">
        {button(tr("撤销"), Undo2, () => act.current!.undo(), keysOf("undo"), !undoable)}
        {onDone && (
          <button type="button" className="text-btn" onMouseDown={(e) => e.preventDefault()} onClick={onDone}>
            {tr("完成")}
          </button>
        )}
      </span>
    </div>
  );
}
