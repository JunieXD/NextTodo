/** Marks `el` with `data-before` and `data-after` while there is more of what it scrolls past that end, down or `across`: it fades out there
 * (styles/controls.css), there being no scroll bars to say so. An element's ref, or called with it: what it gives back ends it. */
export function ends(el: HTMLElement | null, across = false) {
  if (!el) return;
  const say = () => {
    const [at, room, all] = across ? [el.scrollLeft, el.clientWidth, el.scrollWidth] : [el.scrollTop, el.clientHeight, el.scrollHeight];
    el.toggleAttribute("data-before", at > 1);
    el.toggleAttribute("data-after", at < all - room - 1);
  };
  const sized = new ResizeObserver(say);
  sized.observe(el);
  const changed = new MutationObserver(say);
  changed.observe(el, { childList: true, subtree: true });
  el.addEventListener("scroll", say, { passive: true });
  return () => {
    sized.disconnect();
    changed.disconnect();
    el.removeEventListener("scroll", say);
  };
}
