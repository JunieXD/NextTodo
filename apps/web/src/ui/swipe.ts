import { type RefObject, useEffect, useEffectEvent, useRef } from "react";
import { flushSync } from "react-dom";
import { useKept } from "../kept";
import type { SwipeAction } from "../plugins/api";
import { still } from "./motion";
import { goesSideways, takeMoves } from "./sideways";

/** What swiping a task row each way does, as set on this device: nothing until set, as a row is easily
 * swiped by mistake (docs/ui.md#交互细节). */
export const SWIPE_ACTIONS: readonly SwipeAction[] = ["done", "reschedule", "move", "star", "copy", "more", "delete"];
export function useSwipeAction(side: "left" | "right"): [SwipeAction | null, (a: SwipeAction | null) => void] {
  const [kept, keep] = useKept(side === "left" ? "nexttodo.swipeLeft" : "nexttodo.swipeRight");
  return [SWIPE_ACTIONS.find((a) => a === kept) ?? null, (a) => keep(a ?? "none")];
}

let many = false;

/** Keeps whether more than one finger has been on the screen since the first of those on it touched it: a
 * pinch, whose fingers each move as a swipe would, turns and swipes nothing. A browser zooming the page
 * takes them away first; Android's WebView doesn't. */
export function watchPinches() {
  addEventListener(
    "touchstart",
    (e) => {
      many = e.touches.length > 1;
    },
    { capture: true, passive: true },
  );
}

/** Whether `e` is of a finger of a pinch going on, or just ended (`watchPinches`); a pen's never is. */
export const pinching = (e: { pointerType: string }) => e.pointerType === "touch" && many;

/** What a sideways swipe does: `take` as it starts, `move` as it goes on, `dx` px from where it began, and `end` as it is let go, `far`
 * a quarter of the way across or flicked; or as it is taken away, never far. */
export interface Sideways {
  take(): void;
  move(dx: number): void;
  end(dx: number, far: boolean): void;
}

/** Swiping sideways across `el`, with these handlers on it too, `does` so; nothing where it is `null`. One that `starts` turns down, by what
 * it began on and which way it goes, is none.
 *
 * What it began on takes no click from it; a browser may send none, so a key's click (`detail` 0) still counts. Not in what
 * they open, a panel or a menu, whose events come by React's tree, nor on a task row swiped the way it does something,
 * which keeps those moves (rows.tsx). Up and down, the page scrolls. One finger, or pen, at a time: once sideways, that
 * one; a second finger down, none, as when the browser takes the touch. */
export function useSideways(el: RefObject<HTMLElement | null>, does: Sideways | null, starts?: (on: Element, dx: number) => boolean) {
  type Swipe = { id: number; x: number; y: number; at: number; dx: number; sideways: boolean };
  const swipe = useRef<Swipe | null>(null);
  const swept = useRef(false);
  // After each time it is drawn, as `el` may be another then.
  useEffect(() => (does ? takeMoves(el.current!, () => !!swipe.current?.sideways) : undefined));
  if (!does) return {};
  const { take, move, end } = does;
  const mine = (e: React.PointerEvent) => (swipe.current?.id === e.pointerId ? swipe.current : null);
  const handlers = {
    onPointerDown(e: React.PointerEvent) {
      // Not yet sideways, a pen may have been let go outside unseen: the new one is the one.
      if (swipe.current?.sideways) return;
      swept.current = false;
      if (e.pointerType !== "mouse" && el.current!.contains(e.target as Node)) swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, dx: 0, sideways: false };
    },
    onPointerMove(e: React.PointerEvent) {
      const s = mine(e);
      if (!s) return;
      if (pinching(e)) return handlers.onPointerCancel(e);
      const [dx, dy] = [e.clientX - s.x, e.clientY - s.y];
      if (!s.sideways) {
        // A pen let go outside, and back over them unpressed.
        if (e.buttons === 0) {
          swipe.current = null;
          return;
        }
        const sideways = goesSideways(dx, dy);
        if (sideways === null) return;
        if (!sideways || (starts && !starts(e.target as Element, dx))) {
          swipe.current = null;
          return;
        }
        s.sideways = true;
        // A pen let go outside still lets go here. One a plugin's frame tells of has no pointer here (plugins/host.tsx).
        if (e.isTrusted) el.current!.setPointerCapture(e.pointerId);
        take();
      }
      s.dx = dx;
      move(dx);
    },
    onPointerUp(e: React.PointerEvent) {
      const s = mine(e);
      if (!s) return;
      if (pinching(e)) return handlers.onPointerCancel(e);
      swipe.current = null;
      if (!s.sideways) return;
      swept.current = true;
      const fast = Math.abs(s.dx) > 30 && Math.abs(s.dx) / (e.timeStamp - s.at) > 0.5;
      end(s.dx, fast || Math.abs(s.dx) > el.current!.offsetWidth / 4);
    },
    onPointerCancel(e: React.PointerEvent) {
      const s = mine(e);
      if (!s) return;
      swipe.current = null;
      if (s.sideways) end(s.dx, false);
    },
    onClickCapture(e: React.MouseEvent) {
      if (swept.current && e.detail > 0) e.stopPropagation();
      swept.current = false;
    },
  };
  return handlers;
}

/** Turning what the element given `el` shows, days of a month or a week, or months of a year, by
 * `turn`. `step(by, from)` turns it, the next ones coming in from the side they are on, from `from`
 * px that way (docs/ui/calendar.md): from beside the ones turned away from, or, as a swipe leaves
 * them, from where that would put them.
 *
 * Swiped sideways across it, with `handlers` on it too (`useSideways`), they follow the finger. Let go far
 * enough, they turn as with the arrows, the next ones coming in where they would be beside these; else these
 * go back. Taken up while they still slide, they go on from where they are, the turn going by the finger alone. */
export function useSwipeTurn(turn: (by: number) => void) {
  const el = useRef<HTMLDivElement>(null);
  const slideIn = (from: number) => {
    const e = el.current!;
    e.getAnimations().forEach((a) => a.cancel());
    if (from === 0 || still()) return;
    e.animate([{ transform: `translateX(${from}px)` }, { transform: "none" }], { duration: 220, easing: "cubic-bezier(.2, .8, .2, 1)" });
  };
  const step = (by: number, from: number) => {
    flushSync(() => turn(by));
    slideIn(from);
  };
  /** How far aside they were as the swipe took them up. */
  const from = useRef(0);
  const handlers = useSideways(el, {
    take() {
      from.current = new DOMMatrix(getComputedStyle(el.current!).transform).m41;
      el.current!.getAnimations().forEach((a) => a.cancel());
    },
    move: (dx) => void (el.current!.style.transform = `translateX(${from.current + dx}px)`),
    end(dx, far) {
      el.current!.style.transform = "";
      if (!far) return slideIn(from.current + dx);
      const by = dx < 0 ? 1 : -1;
      step(by, by * el.current!.offsetWidth + from.current + dx);
    },
  });
  return { el, step, handlers };
}

/** How far a touchpad's swipe goes, in px, before it turns the page; and how long, in ms, after its last move the next is
 * another swipe. */
const WHEEL_TURNS = 30;
const WHEEL_REST = 100;

/** Turns what `el` shows by `turn`, as its arrows do, with a touchpad swiped sideways, once a swipe, or a wheel with Shift
 * held, once a notch (docs/ui/calendar.md). Not while something in it is dragged. */
export function useWheelTurn(el: RefObject<HTMLElement | null>, turn: (by: number) => void) {
  const latest = useEffectEvent(turn);
  useEffect(() => {
    const e = el.current!;
    let at = 0;
    /** How far this swipe has gone, `null` once it has turned the page. */
    let gone: number | null = 0;
    /** Since it turned the page, the fastest it went, and the slowest after that: on lifting the fingers it only slows
     * down, so faster again it is the next swipe. */
    let [fast, slow] = [0, 0];
    const wheel = (w: WheelEvent) => {
      // Pinched, or with ⌘ held, it zooms.
      if (w.ctrlKey || w.metaKey) return;
      const dx = w.shiftKey && !w.deltaX ? w.deltaY : w.deltaX;
      if (!dx || (!w.shiftKey && Math.abs(dx) <= Math.abs(w.deltaY))) return;
      // Nor does the browser go back or forward by it.
      w.preventDefault();
      const by = Math.abs(dx);
      if (w.timeStamp - at > WHEEL_REST || (slow < fast / 3 && by > 2 * slow + 5)) [gone, fast, slow] = [0, 0, 0];
      at = w.timeStamp;
      if (gone === null) {
        if (by > fast) [fast, slow] = [by, by];
        else slow = Math.min(slow, by);
        return;
      }
      gone += dx;
      if (!w.shiftKey && Math.abs(gone) < WHEEL_TURNS) return;
      const to = gone > 0 ? 1 : -1;
      gone = null;
      [fast, slow] = [by, by];
      if (!e.querySelector("[data-lifted], .tg-drop")) latest(to);
    };
    e.addEventListener("wheel", wheel, { passive: false });
    return () => e.removeEventListener("wheel", wheel);
  }, [el]);
}
