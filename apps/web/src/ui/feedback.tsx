// Snackbar, confirmation and input dialogs, modal panels and tips, all inside the app's root element
// so that the phone and desktop styles apply to them.

import { Dialog, Tooltip } from "radix-ui";
import { type ReactElement, type ReactNode, type RefObject, createContext, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "../api/http";
import { NextTodo } from "../native";
import type { Checked } from "../domain/text";
import { useBack } from "./back";
import { Icon, X } from "./icons";
import { ringed, useFocusBack } from "./focus";
import { useHeldLayout } from "./hooks";
import { composing } from "./keys";
import { useLeave } from "./leave";
import { pressedOutside } from "./over";
import { goesSideways, takeMoves } from "./sideways";
import { UserError, tr } from "../i18n";

export const RootContext = createContext<HTMLElement | null>(null);
/** Within the root, clear of the system's bars and the banners: menus and popovers stay inside it. */
export const SafeAreaContext = createContext<HTMLElement | null>(null);

/** What to tell the user of `e`, which made `what` fail, as docs/ui.md#文案 has it: that `what` failed,
 * then the server's reason; a message written for the user, by the app's native part or this page,
 * says it all. Others go to the console, where they help: to the user
 * they mean little. */
export function forUser(what: string, e: unknown): string {
  if (e instanceof ApiError) return tr("{{what}}失败：{{message}}", { what, message: e.message });
  const said = saidToUser(e);
  if (said) return said;
  console.warn("told the user of a failure", e);
  return tr("{{what}}失败，请稍后重试", { what });
}

/** The message of `e` if it was written for the user: one of this page's or of the app's native part
 * (`UserError`). */
export function saidToUser(e: unknown): string | null {
  return e instanceof UserError ? e.message : null;
}

/** What went wrong talking to the server, shown at the top of the page. */
export function useFailure(): [string, (e: unknown) => void] {
  const [error, setError] = useState("");
  return [
    error,
    (e: unknown) => {
      if (!(e instanceof ApiError)) throw e;
      setError(e.message);
    },
  ];
}

export interface Snack {
  text: string;
  action?: string;
  onAction?: () => void;
  /** Tells of what was done elsewhere or came later, not of what the user has just done: it stays
   * longer, and shows with undo snackbars off too. */
  news?: boolean;
  /** Another button before the action, 查看 say, the two on a line of their own under the text. */
  more?: { label: string; onClick: () => void };
  /** News that other news doesn't take the place of while it shows: what this device can't run any more. */
  first?: boolean;
  /** It goes as this aborts, what it tells of being over. */
  until?: AbortSignal;
  /** Called once it is drawn: one another took the place of before then never was. */
  onShown?: () => void;
}

/** Android's quick add card has gone from sight, its page going on with what was added in it: what it would show,
 * how that failed, a notification tells (docs/android.md#快速添加小窗). The page goes with the card. */
let cardGone = false;

export const goneFromSight = () => {
  cardGone = true;
};

/** Kept "off" on this device, where what the user has just done comes with no snackbar to undo it. */
export const UNDO_SNACKS = "nexttodo.undoSnacks";

interface Confirm {
  title: string;
  body: string;
  /** Text to read in full, such as the other side's version, in a box that scrolls. */
  detail?: string;
  ok: string;
  /** The other answer, which closing the dialog gives too; "取消" unless said. */
  cancel?: string;
  danger?: boolean;
  /** Where `ok` goes: a link opened outside the app, by the click on it as by one on a link in the page. */
  link?: string;
}

/** A question with more than one way to go on, and cancel. */
interface Choose {
  title: string;
  body: string;
  options: string[];
}

/** A field of a dialog asking for text. */
interface Field {
  label: string;
  value?: string;
  placeholder?: string;
  /** How much of `value`, from its start, is selected as it opens: a file's name before its extension. */
  select?: number;
  /** A line under the input, saying more of what happens. */
  hint?: string;
  /** Cleans the input or says what is wrong with it. */
  check: (s: string) => Checked;
}

interface Prompt extends Field {
  title: string;
  ok: string;
}

/** A dialog asking for several texts at once. */
interface Prompts {
  title: string;
  fields: Field[];
  ok: string;
}

interface Feedback {
  snack(s: Snack | string): void;
  /** The user has made a change: the snackbar offering to undo the one before goes, that one no longer
   * being the last. */
  committed(): void;
  confirm(c: Confirm): Promise<boolean>;
  /** Which of the options, by index; `null` when cancelled. */
  choose(c: Choose): Promise<number | null>;
  prompt(p: Prompt): Promise<string | null>;
  /** Likewise several, answered together: in the order of the fields. */
  prompts(p: Prompts): Promise<string[] | null>;
}

const FeedbackContext = createContext<Feedback>(null!);

export const useFeedback = () => useContext(FeedbackContext);

/** What `children` would say in a snackbar goes to `to`, for the dialog they are in to say itself. */
export function SnackInto({ to, children }: { to(s: Snack): void; children: ReactNode }) {
  const feedback = useFeedback();
  return <FeedbackContext value={{ ...feedback, snack: (s) => to(typeof s === "string" ? { text: s } : s) }}>{children}</FeedbackContext>;
}

type Open =
  | (Confirm & { kind: "confirm"; resolve(ok: boolean): void })
  | (Choose & { kind: "choose"; resolve(chosen: number | null): void })
  | (Prompts & { kind: "prompt"; resolve(values: string[] | null): void });

/** `outside`: the app has been opened from outside, to quick add or to a task. */
export function FeedbackProvider({ outside, children }: { outside: boolean; children: ReactNode }) {
  const [snack, setSnack] = useState<(Snack & { key: number }) | null>(null);
  /** The snack shown, as `snack` is once rendered: what is asked for meanwhile goes by it. */
  const showing = useRef<Snack | null>(null);
  const show = (s: (Snack & { key: number }) | null) => {
    showing.current = s;
    setSnack(s);
  };
  const [open, setOpen] = useState<Open | null>(null);
  /** Answers the dialog open as cancelled. */
  const cancel = useRef<() => void>(undefined);
  /** `outside` as last seen: a dialog asked for meanwhile is answered as cancelled at once. */
  const away = useRef(outside);
  const feedback = useMemo<Feedback>(() => {
    const prompts = (p: Prompts) =>
      new Promise<string[] | null>((resolve) => {
        cancel.current?.();
        if (away.current) return resolve(null);
        cancel.current = () => resolve(null);
        setOpen({ ...p, kind: "prompt", resolve });
      });
    return {
      snack(s) {
        const shown = typeof s === "string" ? { text: s } : s;
        if (shown.action === tr("撤销") && !shown.news && localStorage.getItem(UNDO_SNACKS) === "off") return;
        if (cardGone) return void NextTodo.notifyRefused({ text: shown.text });
        if (shown.news && !shown.first && showing.current?.first) return;
        const now = { ...shown, key: Date.now() };
        show(now);
        shown.until?.addEventListener("abort", () => showing.current === now && show(null));
      },
      committed() {
        if (showing.current?.action === tr("撤销")) show(null);
      },
      // A dialog asked for while another is open takes its place, which is answered as cancelled.
      confirm: (c) =>
        new Promise((resolve) => {
          cancel.current?.();
          if (away.current) return resolve(false);
          cancel.current = () => resolve(false);
          setOpen({ ...c, kind: "confirm", resolve });
        }),
      choose: (c) =>
        new Promise((resolve) => {
          cancel.current?.();
          if (away.current) return resolve(null);
          cancel.current = () => resolve(null);
          setOpen({ ...c, kind: "choose", resolve });
        }),
      prompt: (p) => prompts({ title: p.title, fields: [p], ok: p.ok }).then((values) => values?.[0] ?? null),
      prompts,
    };
  }, []);
  // Opened from outside, the dialog makes way, as cancelled. It leaves in this very render, so that
  // its focus trap does not keep the focus from where it has gone, such as to quick add.
  if (outside && open) setOpen(null);
  useEffect(() => {
    away.current = outside;
    if (outside) cancel.current?.();
  }, [outside]);
  // As the page goes, locked say, so does the dialog, unanswered: what waits for the answer has an edit to save, maybe.
  const gone = useEffectEvent(() => cancel.current?.());
  useEffect(() => () => gone(), []);
  const close = () => show(null);
  const act = () => {
    close();
    snack?.onAction?.();
  };
  const more = snack?.more && {
    label: snack.more.label,
    onClick() {
      close();
      snack.more!.onClick();
    },
  };
  return (
    <FeedbackContext value={feedback}>
      <Outside value={outside}>{children}</Outside>
      {snack && <Snackbar key={snack.key} text={snack.text} action={snack.action} ms={snack.news ? 8000 : snack.action ? 5000 : 3000} onAction={act} more={more} onClose={close} onShown={snack.onShown} />}
      {open?.kind === "confirm" && <ConfirmDialog {...open} close={(ok) => (setOpen(null), open.resolve(ok))} />}
      {open?.kind === "choose" && <ChooseDialog {...open} close={(chosen) => (setOpen(null), open.resolve(chosen))} />}
      {open?.kind === "prompt" && <PromptDialog {...open} close={(values) => (setOpen(null), open.resolve(values))} />}
    </FeedbackContext>
  );
}

/** On a phone, keeps the snackbar over `ref`, what floats over the bottom of the page, however tall it
 * grows: the quick add bar, or the graph's 连线 and the bar under it. */
export function useFloor(ref: RefObject<HTMLElement | null>, on: boolean) {
  useLayoutEffect(() => {
    if (!on) return;
    const el = ref.current!;
    const root = document.documentElement.style;
    const measure = () => root.setProperty("--floor", `${el.offsetHeight}px`);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => {
      resized.disconnect();
      root.removeProperty("--floor");
    };
  }, [ref, on]);
}

/** A new one comes in over the one it replaces as that fades. It closes after `ms`, or before with
 * the ×, or swiped away sideways, as a notification is. */
function Snackbar(p: { text: string; action?: string; ms: number; onAction(): void; more?: Snack["more"]; onClose(): void; onShown?: () => void }) {
  const { text, action, ms, onAction, more, onClose, onShown } = p;
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => onShown?.(), [onShown]);
  useLeave([el]);
  useGoing(el, ms, onClose);
  const acting = action && <button onClick={onAction}>{action}</button>;
  const closing = (
    <Tip label={tr("关闭")}>
      <button className="snack-close" onClick={onClose}>
        <Icon of={X} size={18} />
      </button>
    </Tip>
  );
  return (
    <div ref={el} className={`snackbar enter${more ? " two" : ""}`} role="status" data-over>
      <span>{text}</span>
      {more ? (
        <div className="snack-actions">
          <button onClick={more.onClick}>{more.label}</button>
          {acting}
          {closing}
        </div>
      ) : (
        <>
          {acting}
          {closing}
        </>
      )}
    </div>
  );
}

/** How far a swipe takes the snackbar away, as a part of its width; or how fast it goes outwards as
 * the finger lifts, in px per ms, over the moves of the last `RECENT` ms since it last turned. */
const AWAY = 1 / 3;
const FLICK = 0.5;
const RECENT = 100;

/** Calls `close` `ms` after the snackbar `el` shows, or once it is swiped away: a finger moving it
 * sideways takes it along, fading; let go far or fast enough, it goes on out, otherwise it comes
 * back, as it does when the system takes the touch away. The time waits while it is held, and starts
 * again as it comes back, as on Android. Its buttons do not take the end of a swipe for a tap. */
function useGoing(ref: RefObject<HTMLElement | null>, ms: number, close: () => void) {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    const el = ref.current!;
    let s: { x: number; y: number; dx: number; active: boolean; moves: { dx: number; at: number }[] } | null = null;
    let swiped = false;
    // Unmounted, it may still be on screen, leaving: it is no longer the one `close` closes.
    let mounted = true;
    let timer = setTimeout(() => latest.current(), ms);
    const down = () => (swiped = false);
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      s = { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, active: false, moves: [{ dx: 0, at: e.timeStamp }] };
    };
    const move = (e: TouchEvent) => {
      if (!s) return;
      const dx = e.touches[0].clientX - s.x;
      const last = s.moves.at(-1)!;
      // Turned back, it goes as fast as it has since: flung out and pulled back, it is not flung.
      if ((dx - last.dx) * (last.dx - s.moves[0].dx) < 0) s.moves = [last];
      s.moves.push({ dx, at: e.timeStamp });
      if (!s.active) {
        const sideways = goesSideways(dx, e.touches[0].clientY - s.y);
        if (sideways === null) return;
        if (!sideways) return void (s = null);
        s.active = swiped = true;
        clearTimeout(timer);
        el.classList.add("swiping");
      }
      s.dx = dx;
      el.style.transform = `translateX(${dx}px)`;
      el.style.opacity = String(Math.max(0, 1 - Math.abs(dx) / el.offsetWidth));
    };
    const end = (e: TouchEvent) => {
      const ended = s;
      s = null;
      if (!ended?.active) return;
      el.classList.remove("swiping");
      const width = el.offsetWidth;
      // How fast it went at the end, whatever came before: held a while, it can still be flung.
      const [from] = ended.moves.filter((m) => e.timeStamp - m.at <= RECENT);
      const speed = from ? (Math.sign(ended.dx) * (ended.dx - from.dx)) / Math.max(e.timeStamp - from.at, 1) : 0;
      // Taken away by the system, the touch was not let go of.
      if (e.type === "touchend" && (Math.abs(ended.dx) > width * AWAY || speed > FLICK)) {
        el.style.transform = `translateX(${Math.sign(ended.dx) * width}px)`;
        el.style.opacity = "0";
        // Gone once it is out, as `useLeave` waits: a transition cut short ends too.
        void Promise.allSettled(el.getAnimations().map((a) => a.finished)).then(() => mounted && latest.current());
      } else {
        el.style.transform = "";
        el.style.opacity = "";
        timer = setTimeout(() => latest.current(), ms);
      }
    };
    const click = (e: MouseEvent) => swiped && e.stopPropagation();
    el.addEventListener("pointerdown", down);
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: true });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    el.addEventListener("click", click, true);
    const release = takeMoves(el, () => !!s?.active);
    return () => {
      mounted = false;
      clearTimeout(timer);
      release();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
      el.removeEventListener("click", click, true);
    };
  }, [ref, ms]);
}

type Framed = { title: string; close(): void; children: ReactNode };

/** A dialog over all else, for a question: its title, and `children` with the answers. One there as the page mounts waits for the page's
 * element, which it goes in. */
export function DialogFrame(props: Framed) {
  const root = useContext(RootContext);
  return root && <DialogIn root={root} {...props} />;
}

function DialogIn({ root, title, close, children }: Framed & { root: HTMLElement }) {
  const scrim = useRef<HTMLDivElement>(null);
  const { back } = useFocusBack();
  useHeldLayout();
  useLeave([scrim]);
  useBack("dialog", close);
  return (
    <Dialog.Root open onOpenChange={(o) => !o && close()}>
      <Dialog.Portal container={root}>
        <Dialog.Overlay ref={scrim} className="dialog-scrim enter">
          <Dialog.Content className="dialog" role="alertdialog" aria-describedby={undefined} onCloseAutoFocus={back} onInteractOutside={pressedOutside}>
            <Dialog.Title asChild>
              <h3>{title}</h3>
            </Dialog.Title>
            {children}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A question to agree to or not: `useFeedback().confirm`, but to stay until it is answered. */
export function ConfirmDialog({ title, body, detail, ok, cancel = tr("取消"), danger, link, close }: Confirm & { close(ok: boolean): void }) {
  return (
    <DialogFrame title={title} close={() => close(false)}>
      <p>{body}</p>
      {detail !== undefined && <pre className="dialog-detail">{detail || tr("（空）")}</pre>}
      <div className="dialog-actions">
        <button className="text-btn" onClick={() => close(false)}>
          {cancel}
        </button>
        {link === undefined ? (
          <button className={`text-btn${danger ? " danger-text" : ""}`} onClick={() => close(true)}>
            {ok}
          </button>
        ) : (
          <a className="text-btn" href={link} target="_blank" rel="noreferrer" onClick={() => close(true)}>
            {ok}
          </a>
        )}
      </div>
    </DialogFrame>
  );
}

/** Its answers stacked, for they say more than a word each. */
function ChooseDialog({ title, body, options, close }: Choose & { close(chosen: number | null): void }) {
  return (
    <DialogFrame title={title} close={() => close(null)}>
      <p>{body}</p>
      <div className="dialog-actions stacked">
        {options.map((o, i) => (
          <button key={o} className="text-btn" onClick={() => close(i)}>
            {o}
          </button>
        ))}
        <button className="text-btn" onClick={() => close(null)}>
          {tr("取消")}
        </button>
      </div>
    </DialogFrame>
  );
}

function PromptDialog({ title, fields, ok, close }: Prompts & { close(values: string[] | null): void }) {
  const [texts, setTexts] = useState(() => fields.map((f) => f.value ?? ""));
  const [errors, setErrors] = useState<string[]>([]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const checked = fields.map((f, i) => f.check(texts[i]));
    const values = checked.flatMap((c) => (c.ok ? [c.value] : []));
    if (values.length === fields.length) close(values);
    else setErrors(checked.map((c) => (c.ok ? "" : c.error)));
  };
  return (
    <DialogFrame title={title} close={() => close(null)}>
      <form onSubmit={submit}>
        {fields.map((f, i) => (
          <FieldInput
            key={f.label}
            {...f}
            first={i === 0}
            text={texts[i]}
            error={errors[i] ?? ""}
            onText={(t) => {
              setTexts(texts.map((was, j) => (j === i ? t : was)));
              setErrors([]);
            }}
          />
        ))}
        <div className="dialog-actions">
          <button type="button" className="text-btn" onClick={() => close(null)}>
            {tr("取消")}
          </button>
          <button className="text-btn">{ok}</button>
        </div>
      </form>
    </DialogFrame>
  );
}

function FieldInput({ label, value = "", placeholder, select, hint, first, text, error, onText }: Omit<Field, "check"> & { first: boolean; text: string; error: string; onText(t: string): void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <label className={`field${error ? " error" : ""}`}>
      {label}
      <input
        ref={input}
        autoFocus={first}
        // Taking the focus untouched, also back from a menu that opened the dialog and closed behind
        // it, the part is selected; after the dialog's own selecting it all, which comes next.
        onFocus={() => select !== undefined && text === value && queueMicrotask(() => input.current?.setSelectionRange(0, select))}
        value={text} placeholder={placeholder} onChange={(e) => onText(e.target.value)} />
      {error ? <span className="hint error-text">{error}</span> : hint && <span className="hint">{hint}</span>}
    </label>
  );
}

/** How many panels are shown. */
let modals = 0;
/** How each of the panels one is in closes, the outermost first. */
const InModals = createContext<(() => void)[]>([]);

/** Whether the app has just been opened from outside, to quick add or to a task. */
const Outside = createContext(false);

/** Closes the panels this is in, the innermost first: as what is in them opens a page they would cover. */
export function useCloseModals() {
  const within = useContext(InModals);
  return () => [...within].reverse().forEach((close) => close());
}

/** A panel for choosing or settings: a bottom sheet on phones, a centred card on desktops. Back goes
 * to `onBack` when given, such as the page the panel came from, otherwise closes it. `focus` is what
 * takes the focus as it opens, rather than its ×: also when a menu opened the panel, where a field's
 * `autoFocus` loses it. `wide` for reading, wider on desktops; `head`, what is picked first, stands in its
 * title's place, which still names it; `footer`, its buttons, stays below the content as it scrolls. */
export function Modal(p: ModalProps) {
  // One open when the app is opened from outside makes way for what that opens, in that very render, as those of
  // `FeedbackProvider` do.
  const outside = useContext(Outside);
  const [was, setWas] = useState(outside);
  if (was && !outside) setWas(false);
  const leaves = outside && !was;
  const close = useEffectEvent(p.onClose);
  useEffect(() => {
    if (leaves) close();
  }, [leaves]);
  return leaves ? null : <ModalPanel {...p} />;
}

interface ModalProps {
  title: string;
  onClose(): void;
  onBack?: () => void;
  focus?: RefObject<HTMLElement | null>;
  wide?: boolean;
  head?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

function ModalPanel({ title, onClose, onBack, focus, wide, head, footer, children }: ModalProps) {
  const root = useContext(RootContext);
  const scrim = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const x = useRef<HTMLButtonElement>(null);
  // Shown in place of another, as one page of the settings for the next, the panel stays put and its
  // content moves on, or back to the first page. Not over those it is in, as a plugin's dialog opens one of its own.
  const within = useContext(InModals);
  const [replacing] = useState(() => modals > within.length);
  const { own, back } = useFocusBack(replacing);
  useLayoutEffect(() => {
    // For the styles of what is over it.
    const count = (by: number) => document.documentElement.toggleAttribute("data-modal", (modals += by) > 0);
    count(1);
    return () => void count(-1);
  }, []);
  useHeldLayout();
  useLeave([scrim, panel], () => modals > within.length);
  useBack("dialog", onBack ?? onClose);
  const closing = useRef(onClose);
  useEffect(() => {
    closing.current = onClose;
  });
  const inside = useMemo(() => [...within, () => closing.current()], [within]);
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal container={root}>
        <Dialog.Overlay ref={scrim} className={`modal-scrim${replacing ? "" : " enter"}`} />
        <Dialog.Content
          ref={(el) => {
            panel.current = el;
            own(el);
          }}
          className={`modal${wide ? " wide" : ""} ${replacing ? (onBack ? "forth" : "back") : "enter"}`}
          aria-describedby={undefined}
          // Without scrolling: the panel is still sliding in, and the app would scroll to where it is now.
          onOpenAutoFocus={(e) => (e.preventDefault(), (focus ?? x).current!.focus({ preventScroll: true }))}
          onCloseAutoFocus={back}
          onInteractOutside={pressedOutside}
          // Not while an input method composes, which Esc ends; else a step back where there is one, as
          // the back key takes.
          onEscapeKeyDown={(e) => {
            if (composing(e)) return e.preventDefault();
            if (!onBack) return;
            e.preventDefault();
            onBack();
          }}
        >
          <div className="modal-head">
            <Dialog.Title asChild>
              <h3 className={head ? "sr-only" : undefined}>{title}</h3>
            </Dialog.Title>
            {head}
            <Tip label={tr("关闭")}>
              <Dialog.Close ref={x} className="icon-btn">
                <Icon of={X} />
              </Dialog.Close>
            </Tip>
          </div>
          <div className="modal-body">
            <InModals.Provider value={inside}>{children}</InModals.Provider>
          </div>
          {footer && <div className="actions modal-foot">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Says what a button without words does, in a bubble on hovering it with a mouse; also its name for
 * screen readers. */
export function Tip({ label, keys, children }: { label: string; keys?: string; children: ReactElement }) {
  const root = useContext(RootContext);
  const safe = useContext(SafeAreaContext);
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        asChild
        aria-label={label}
        // Focused from the keyboard, it shows too; not as a panel opens and focuses its first button.
        onFocus={(e) => ringed(e.currentTarget) || e.preventDefault()}
      >
        {children}
      </Tooltip.Trigger>
      <Tooltip.Portal container={root}>
        <Tooltip.Content className="tip" sideOffset={6} collisionBoundary={safe} collisionPadding={8}>
          {label}
          {keys && <kbd>{keys}</kbd>}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
