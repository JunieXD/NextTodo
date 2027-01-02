/** Whether a finger going sideways on `e` is for it: a field, the graph, a control dragged that way, or what scrolls. */
export function goesAlong(e: Element) {
  if (e.matches("input, textarea, .graph-wrap, .seg")) return true;
  const { touchAction, overflowX } = getComputedStyle(e);
  return touchAction === "none" || (e.scrollWidth > e.clientWidth && /auto|scroll/.test(overflowX));
}

/** Whether one on `at` in `page` is for that, or what it is in. */
export function keepsSideways(at: Element, page: Element) {
  for (let e: Element | null = at; e && e !== page; e = e.parentElement) if (goesAlong(e)) return true;
  return false;
}

/** On an event of a finger something has taken for itself. By the event, which a plugin's frame has one of for its two scripts, and for what is in
 * a closed shadow root, where no one else can see what it is on. */
const TAKEN = Symbol.for("nexttodo.taken");
export const take = (e: Event & { [TAKEN]?: true }) => void (e[TAKEN] = true);
export const taken = (e: Event) => TAKEN in e;

/** Whether this is WebKit on an iPhone or iPad. */
const apple = () => CSS.supports("-webkit-touch-callout", "none");

/** Whether a finger now `dx` and `dy` from where it touched goes sideways, not up or down; `null` while it can't be said yet, too near for it.
 * Chromium tells of its moves from 8 px on, and is to be told at the first of them whether it is taken (`takeMoves`). */
export function goesSideways(dx: number, dy: number): boolean | null {
  const [x, y] = [Math.abs(dx), Math.abs(dy)];
  return x === y || Math.hypot(x, y) < (apple() ? 10 : 8) ? null : x > y;
}

/** Takes a finger's moves on `el` from the browser while they are `ours`, from the first it tells of. Chromium on a phone goes by them too,
 * though `touch-action` leaves it nothing to scroll that way: let go of at some speed, it flicks on unseen, and for half a second or more a
 * tap only stops that, no click coming of it. It then waits for this from the touch's start on, before it scrolls too: so only on what there is
 * something to swipe on, and not in WebKit, which does no such thing. Gives how to stop. */
export function takeMoves(el: HTMLElement, ours: () => boolean): () => void {
  if (apple()) return () => {};
  const move = (e: Event) => ours() && e.preventDefault();
  el.addEventListener("touchmove", move, { passive: false });
  return () => el.removeEventListener("touchmove", move);
}
