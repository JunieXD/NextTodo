// What unfolds into place and folds away: the completed tasks at the bottom of a folder, the folders
// in the tree (docs/ui.md#交互细节); Markdown cut short till unfolded.

import { ChevronDown, ChevronUp } from "lucide-react";
import { type HTMLAttributes, type ReactNode, type Ref, useLayoutEffect, useRef, useState } from "react";
import { tr } from "../i18n";
import { Downward, Icon, Onward } from "./icons";
import { useReveal } from "./reveal";

type State = "open" | "opening" | "closing" | "closed";

/** `children` while `open`: unfolding as it opens, folding away before they go. Open when it comes,
 * with the page say, or opened `instant`, to scroll into it at once, they are just there. */
export function Fold({ open, instant = false, children, ref }: { open: boolean; instant?: boolean; children: ReactNode; ref?: Ref<HTMLDivElement> }) {
  const [state, setState] = useState<State>(open ? "open" : "closed");
  if (open && instant && state !== "open") setState("open");
  else if (open !== (state === "open" || state === "opening")) setState(open ? "opening" : "closing");
  if (state === "closed") return null;
  return (
    <div ref={ref} className={`fold ${state}`} onAnimationEnd={(e) => e.target === e.currentTarget && setState(open ? "open" : "closed")}>
      <div>{children}</div>
    </div>
  );
}

/** A row folding the rest of a list away, the tasks done say, `label` saying how many, and them under it while it is
 * `open`; or a setting's, `value` what it is set to, over what sets it. */
export function RowFold({ label, value, open, instant, onToggle, children }: { label: string; value?: string; open: boolean; instant?: boolean; onToggle(): void; children: ReactNode }) {
  return (
    <>
      <button className={`row fold-row${value === undefined ? "" : " pick"}${open ? " open" : ""}`} aria-expanded={open} onClick={onToggle}>
        <div className="row-inner">
          {value === undefined ? (
            label
          ) : (
            <>
              <span className="row-name">{label}</span>
              <span className="row-value long">{value}</span>
            </>
          )}
          <Onward />
        </div>
      </button>
      <Fold open={open} instant={instant}>
        {children}
      </Fold>
    </>
  );
}

/** A group's title, after it `count`, how many it holds, as those that fold away have it; `children`, a button say, at its end. */
export function GroupTitle({ as: Heading = "h2", label, count, className = "", children }: { as?: "h2" | "h3"; label: string; count?: string; className?: string; children?: ReactNode }) {
  return (
    <Heading className={`group-title ${className}`}>
      <span>{label}</span>
      {count && <span className="fold-count">{count}</span>}
      {children}
    </Heading>
  );
}

/** A group's title that folds it away and back, as “接下来”'s groups: after it `count`, how many it holds,
 * folded or not, or `folded`, what it holds, cut short where there is no room, only when folded (what is ticked in a filter's group, seen
 * when open); before the arrow, which stays at the end, in line with the others', a `menu` or a button. An `h2`, or `as` a
 * heading a level down. */
export function FoldTitle({
  as: Heading = "h2",
  label,
  open,
  count,
  folded,
  className = "",
  menu,
  onToggle,
  ...rest
}: { as?: "h2" | "h3"; label: string; open: boolean; count?: string; folded?: string; className?: string; menu?: ReactNode; onToggle(): void } & HTMLAttributes<HTMLHeadingElement>) {
  return (
    <Heading className={`group-title folds ${className}`} {...rest}>
      <button type="button" className="fold-title" aria-expanded={open} onClick={onToggle}>
        {label}
        {count && <span className="fold-count">{count}</span>}
        {!open && folded && <span className="fold-held">{folded}</span>}
      </button>
      {/* The title is pressed here too, but for the button. */}
      <span className="fold-end">
        {menu}
        <Downward />
      </span>
    </Heading>
  );
}

/** The fields of a dialog that most leave as they are, folded away under a title saying `what` they are (docs/ui.md#先列常用的): open to
 * begin with where one of them was `set`, and opened by each error, `wrong`, that one of them may be the cause of. */
export function MoreFields({ what, set, wrong, children }: { what: string[]; set: boolean; wrong: object | null; children: ReactNode }) {
  const [open, setOpen] = useState(set);
  const [told, setTold] = useState<object | null>(null);
  const [section, reveal] = useReveal<HTMLElement>();
  if (wrong !== told) {
    setTold(wrong);
    if (wrong) {
      setOpen(true);
      reveal();
    }
  }
  return (
    <section ref={section}>
      <FoldTitle
        className="more-fields"
        label={tr("更多选项")}
        open={open}
        folded={what.join(tr("、"))}
        onToggle={() => {
          setOpen(!open);
          if (!open) reveal();
        }}
      />
      <Fold open={open}>{children}</Fold>
    </section>
  );
}

/** `children`, a block of Markdown (`.md`), cut short to the height the page's style gives it in `.folded`, fading out
 * in `.cut` where it is cut, till “展开” under it unfolds it, or `unfolded` turns true; not kept unfolded. Measured
 * again as `source`, what it shows, changes. */
export function Cut({ source, unfolded = false, children }: { source: string; unfolded?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // Unfolded as it comes, it can be folded: measured once it is.
  const [long, setLong] = useState(unfolded);
  const [open, setOpen] = useState(unfolded);
  const [asked, setAsked] = useState(unfolded);
  if (unfolded !== asked) {
    setAsked(unfolded);
    if (unfolded) {
      setOpen(true);
      setLong(true);
    }
  }
  // Measured cut short as it is drawn now: once its Markdown has come, and as wide as the page is.
  useLayoutEffect(() => {
    if (open) return;
    const md = box.current!.firstElementChild!;
    const measure = () => setLong(md.scrollHeight > md.clientHeight);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(md);
    return () => resized.disconnect();
  }, [source, open]);
  return (
    <>
      <div ref={box} className={open ? undefined : long ? "folded cut" : "folded"}>
        {children}
      </div>
      {long && (
        <button type="button" className="desc-fold" onClick={() => setOpen(!open)}>
          {open ? tr("收起") : tr("展开")}
          <Icon of={open ? ChevronUp : ChevronDown} size={16} />
        </button>
      )}
    </>
  );
}
