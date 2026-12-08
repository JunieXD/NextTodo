// In the glass theme, the marker of what is picked among a row of buttons, a segmented control's or the
// tab bar's, is a lens a finger can drag across them, which lets go onto the nearest
// (docs/ui/themes.md#玻璃): the row's `--drag` is where it is meanwhile. The theme is the page's, as the CSS
// has it.

/** How far a finger goes before it drags rather than taps. */
const SLOP = 6;

/** The row's ref: makes a lens of its marker for as long as it is on the page. */
export function lens(el: HTMLElement | null) {
  if (!el) return;
  const buttons = () => [...el.querySelectorAll<HTMLButtonElement>(":scope > button")];
  // Where the lens's middle is, along the row, a button wide; and which button that is.
  const at = (x: number) => {
    const box = el.getBoundingClientRect();
    const n = buttons().length;
    const width = box.width / n;
    const left = Math.min(Math.max(x - box.left - width / 2, 0), box.width - width);
    return { left, i: Math.round(left / width) };
  };
  let pressed: { x: number; id: number } | undefined;
  let dragging = false;
  const end = () => {
    pressed = undefined;
    dragging = false;
    el.classList.remove("dragging");
    el.style.removeProperty("--drag");
  };
  const down = (e: PointerEvent) => {
    if (e.button === 0 && document.documentElement.dataset.theme === "glass") pressed = { x: e.clientX, id: e.pointerId };
  };
  const move = (e: PointerEvent) => {
    if (pressed?.id !== e.pointerId || (!dragging && Math.abs(e.clientX - pressed.x) < SLOP)) return;
    if (!dragging) {
      dragging = true;
      el.setPointerCapture(e.pointerId);
      el.classList.add("dragging");
    }
    el.style.setProperty("--drag", `${at(e.clientX).left}px`);
  };
  const up = (e: PointerEvent) => {
    if (pressed?.id !== e.pointerId) return;
    const picked = dragging && buttons()[at(e.clientX).i];
    end();
    if (!picked) return;
    // The keys go on from where the lens let go.
    picked.focus({ preventScroll: true });
    picked.click();
  };
  el.addEventListener("pointerdown", down);
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", end);
  return () => {
    end();
    el.removeEventListener("pointerdown", down);
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", up);
    el.removeEventListener("pointercancel", end);
  };
}
