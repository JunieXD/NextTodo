// A finger to the right over a plugin's page drawing NextTodo's sidebar out, where the plugin has it so (docs/design/plugins/runtime.md#左栏):
// the page under it is another document, so what the finger does is told to NextTodo, which takes it as if over the frame.

import { goesSideways, keepsSideways, takeMoves, taken } from "../ui/sideways";
import type { FromFrame } from "./protocol";

/** Listens for it, telling it by `send`; gives how to turn it on, or off again. */
export function sidebarSwipe(send: (m: FromFrame) => void): (on: boolean) => void {
  let on = false;
  /** The finger down, and where; `going`, once it goes sideways for this. */
  let finger: { id: number; x: number; y: number; going: boolean } | null = null;
  let release: (() => void) | undefined;
  const over = (how: "up" | "cancel", dx = 0) => {
    if (finger?.going) send({ nt: "swipe", dx, how });
    finger = null;
  };
  addEventListener("pointerdown", (e) => {
    // A second one: a pinch, which is no swipe.
    if (finger) return over("cancel");
    if (on && e.isPrimary && e.pointerType !== "mouse" && !taken(e)) finger = { id: e.pointerId, x: e.clientX, y: e.clientY, going: false };
  });
  addEventListener("pointermove", (e) => {
    if (finger?.id !== e.pointerId) return;
    const [dx, dy] = [e.clientX - finger.x, e.clientY - finger.y];
    if (!finger.going) {
      const sideways = goesSideways(dx, dy);
      if (sideways === null) return;
      if (!sideways || dx < 0 || taken(e) || keepsSideways(e.target as Element, document.documentElement)) return void (finger = null);
      finger.going = true;
      send({ nt: "swipe", dx: 0, how: "down" });
    }
    send({ nt: "swipe", dx, how: "move" });
  });
  addEventListener("pointerup", (e) => finger?.id === e.pointerId && over("up", e.clientX - finger.x));
  addEventListener("pointercancel", (e) => finger?.id === e.pointerId && over("cancel"));
  return (to) => {
    on = to;
    // For the browser to leave it to these, and take up and down alone.
    document.documentElement.style.touchAction = to ? "pan-y pinch-zoom" : "";
    release?.();
    release = to ? takeMoves(document.documentElement, () => !!finger?.going) : undefined;
  };
}
