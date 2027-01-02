/** Whether a finger going sideways on `at` in `page` is for that: a field, the graph, a control dragged that way, or what scrolls. */
export function keepsSideways(at: Element, page: Element) {
  for (let e: Element | null = at; e && e !== page; e = e.parentElement) {
    if (e.matches("input, textarea, .graph-wrap, .seg")) return true;
    const { touchAction, overflowX } = getComputedStyle(e);
    if (touchAction === "none" || (e.scrollWidth > e.clientWidth && /auto|scroll/.test(overflowX))) return true;
  }
  return false;
}
