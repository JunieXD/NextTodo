// When the quick add bar is in use (docs/ui.md#收起快速添加栏): out of the + it folds into, and its buttons unfolded.

import { type RefObject, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { inCard } from "../api/http";
import { inPanel, inWidget } from "../desktop";
import { useBarFolded } from "../prefs";
import { useBack } from "../ui/back";
import { useDesktopLook } from "../widget";

/** Whether the quick add bar, `inCalendar` or on another page, is folded into a +: as set for this device, or for the
 * desktop's widgets in theirs; never in the menu bar's panel or the quick add card, there to add with. */
function useFolds(inCalendar: boolean): boolean {
  const [folded] = useBarFolded();
  const look = useDesktopLook();
  if (inWidget) return !look.quickAdd;
  return !inPanel && !inCard && (folded === "everywhere" || (folded === "calendar" && inCalendar));
}

/** Whether the bar folds into its +, and is out of it: once called, by the +, files dropped in, a time tapped in the
 * calendar (`writing` counting up), or from elsewhere (`asked`), until a press or the focus goes elsewhere in the page. */
export function useOut(inCalendar: boolean, writing: number, asked: boolean) {
  const folds = useFolds(inCalendar);
  const [out, setOut] = useState(false);
  const [called, setCalled] = useState(0);
  const calls = writing + called;
  // Not for taps before it was shown, as when the panel comes back to the calendar.
  const [heard, setHeard] = useState(calls);
  if (calls !== heard) {
    setHeard(calls);
    setOut(true);
  }
  if (folds && !out && asked) setOut(true);
  // Set to fold meanwhile, from another window say, it folds: called before, it was only written in.
  const [folding, setFolding] = useState(folds);
  if (folds !== folding) {
    setFolding(folds);
    setOut(false);
  }
  return { folds, out, setOut, calls, call: () => setCalled((n) => n + 1) };
}

/** Whether the bar's `form` is in use: from when the focus comes in. With nothing in it (`idle`), until a tap, or the focus,
 * goes elsewhere in the page (not to a menu or a dialog the bar opened; away from the page, to choose a file say, does
 * not count), or the keyboard goes down: then its field, `area`, loses the focus too, so that on a phone the
 * keyboard and the buttons come and go together, and `leave` clears it. With something in it, the buttons stay anyway. Not
 * in use on the tap itself: the buttons coming in would move the field from under the finger, and
 * the tap, landing beside it, send the keyboard down. `gone`, out of sight for now. */
export function useInUse(p: { form: RefObject<HTMLFormElement | null>; area: RefObject<HTMLTextAreaElement | null>; bar: ReturnType<typeof useOut>; gone: boolean; hide: boolean; idle: boolean; leave(): void }) {
  const { form, area, gone, idle } = p;
  const { folds, out, setOut, calls } = p.bar;
  const took = useRef(calls);
  useEffect(() => {
    if (calls === took.current) return;
    took.current = calls;
    area.current?.focus();
  }, [area, calls]);
  // WebKit leaves the focus in a field hidden under it, where it would still count as typed in.
  useEffect(() => {
    if (gone && form.current!.contains(document.activeElement)) area.current!.blur();
  }, [form, area, gone]);
  // Narrower than this, the buttons beside the field would leave it a few characters: they go below
  // it, and only while it is in use.
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const el = form.current!;
    const measure = () => setNarrow(el.clientWidth < 480);
    // Before the first paint too: the observer's first word comes a frame late, and the buttons would
    // flash as each page opens.
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  }, [form]);
  const [active, setActive] = useState(false);
  // The quick add card is in use whenever it is up.
  const shuts = narrow && !inCard;
  /** Back into its +, what is in it kept. */
  const fold = () => (setOut(false), setActive(false));
  useBack("panel", folds && out && !p.hide ? fold : null);
  const left = useEffectEvent(() => {
    setOut(false);
    if (folds) setActive(false);
    if (!idle) return;
    p.leave();
    setActive(false);
    area.current!.blur();
  });
  useEffect(() => {
    if (!active) return;
    const outside = (e: Event) =>
      e.target instanceof Element && !form.current!.contains(e.target) && !e.target.closest('[role="menu"], [role="dialog"], [role="listbox"]');
    // A press elsewhere folds the buttons once it is over, not as it starts: they would move what is
    // under the pointer, and the click would land beside it. The focus going to what was pressed is part
    // of the press. `null` while nothing is pressed.
    let elsewhere: boolean | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const down = (e: Event) => void (elsewhere = outside(e));
    // Over with its click, or as a touch turns into scrolling; a mouse's once let go, after its click if
    // any: none comes on a disabled button, nor for the right button in WebKit before Safari 18.2.
    const over = () => {
      if (elsewhere) left();
      elsewhere = null;
    };
    const up = (e: PointerEvent) => void (e.pointerType === "mouse" && (timer = setTimeout(over)));
    // A touch let go with no click, as a drag ends, left the focus where it was.
    const typed = () => void (elsewhere = null);
    // A press elsewhere that gives the field the focus, as one on the time grid does, doesn't leave it.
    const focused = (e: Event) => (outside(e) ? elsewhere === null && left() : (elsewhere = null));
    addEventListener("pointerdown", down, true);
    addEventListener("pointerup", up, true);
    addEventListener("click", over, true);
    addEventListener("pointercancel", over, true);
    addEventListener("keydown", typed, true);
    addEventListener("focusin", focused, true);
    return () => {
      clearTimeout(timer);
      removeEventListener("pointerdown", down, true);
      removeEventListener("pointerup", up, true);
      removeEventListener("click", over, true);
      removeEventListener("pointercancel", over, true);
      removeEventListener("keydown", typed, true);
      removeEventListener("focusin", focused, true);
    };
  }, [form, active]);
  // The keyboard gone down, where the buttons fold: the page has back the height it had as the field
  // took the focus, after the keyboard took some of it. Turned meanwhile, it can't tell, and leaves it.
  const lowered = useEffectEvent(() => idle && left());
  useEffect(() => {
    if (!active || !shuts) return;
    const view = visualViewport!;
    const { width, height } = view;
    let up = false;
    const resized = () => {
      if (view.width !== width) return view.removeEventListener("resize", resized);
      if (view.height < height - 100) up = true;
      else if (up && document.activeElement === area.current) lowered();
    };
    view.addEventListener("resize", resized);
    return () => view.removeEventListener("resize", resized);
  }, [area, active, shuts]);
  return {
    /** Its buttons under the field, rather than beside it. */
    layered: narrow || inCard,
    /** Its buttons folded away. */
    shut: shuts && !active && idle,
    enter: () => setActive(true),
    fold,
  };
}
