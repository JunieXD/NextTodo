// On a phone, the tab bar's 更多 item, and the grid of the pages in 更多 it opens to go to another, as a phone's home
// screen has (docs/ui/pages.md#更多).

import { ChevronUp } from "lucide-react";
import { Dialog } from "radix-ui";
import { type RefObject, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { tr } from "../i18n";
import { useBack } from "../ui/back";
import { RootContext } from "../ui/feedback";
import { haptic } from "../ui/haptics";
import { useBuiltIn } from "../session";
import { Ellipsis, Icon } from "../ui/icons";
import { lensDragged } from "../ui/lens";
import { SLOP, edgeStep, hearDrags, moved } from "./drag";
import { settingsUrl } from "./nav";
import { keyAt } from "./page-order";
import { type Page, PageIcon, isPage, isPlugins, pageKey, pageTitle, useTabPages } from "./pages";
import { named } from "./PluginPages";

/** The tab bar's item: page `of`, which a tap opens, or with none “更多”. On a page behind it (`on`), or with none, a tap
 * opens the grid, as a long press does anywhere: the finger slid on to a page, letting go opens it. With `others` behind
 * it than the page it shows, an arrow up tells of them. In the grid, the page one is on goes to its top (`onAgain`). */
export function MoreTab({ of, size, others, on, onOpen, onAgain }: { of?: Page; size: number; others: boolean; on: boolean; onOpen(p: Page): void; onAgain(p: Page): void }) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // Where across the screen the grid grows from: the item's middle.
  const [from, setFrom] = useState(0);
  const show = useCallback(() => {
    const box = button.current!.getBoundingClientRect();
    setFrom(box.left + box.width / 2);
    setOpen(true);
  }, []);
  useEffect(() => {
    let pointed: HTMLElement | null = null;
    const point = (tile: HTMLElement | null) => {
      if (pointed) delete pointed.dataset.pointed;
      pointed = tile;
      if (tile) tile.dataset.pointed = "";
    };
    return hearDrags(button.current!, ".tab", {
      // Held only, a mouse's drag being no long press; and not once the finger drags the glass controls' lens along
      // the bar (ui/lens.ts), to another page.
      can: (tab, held) => held && !lensDragged(tab.parentElement!),
      lift: show,
      move: (x, y) => point(document.elementFromPoint(x, y)?.closest<HTMLElement>(".page-tile") ?? null),
      end(drop) {
        const tile = pointed;
        point(null);
        if (drop) tile?.click();
      },
    }).stop;
  }, [show]);
  return (
    <>
      <button ref={button} className={`tab${on ? " on" : ""}`} onClick={() => (on || !of ? show() : onOpen(of))}>
        <span className="tab-ic">
          {of ? <PageIcon p={of} size={size} /> : <Icon of={Ellipsis} size={size} />}
          {of && others && (
            <span className="tab-up">
              <Icon of={ChevronUp} size={12} width={2.4} />
            </span>
          )}
        </span>
        <span className="tab-label">{of ? pageTitle(of) : tr("更多")}</span>
      </button>
      <MoreGrid open={open} from={from} item={button} onPick={(p, here) => (here ? onAgain(p) : onOpen(p))} onClose={() => setOpen(false)} />
    </>
  );
}

/** The grid, growing from `from` across the screen; closed, the focus goes back to `item`, which opens it. */
function MoreGrid({ open, from, item, onPick, onClose }: { open: boolean; from: number; item: RefObject<HTMLButtonElement | null>; onPick(p: Page, here: boolean): void; onClose(): void }) {
  const root = useContext(RootContext);
  const [, navigate] = useLocation();
  useBack("dialog", open ? onClose : null);
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal container={root}>
        <Dialog.Overlay className="grid-scrim" />
        <Dialog.Content
          className="menu more-grid"
          aria-describedby={undefined}
          style={{ transformOrigin: `calc(${from}px - var(--grid-x)) 100%` }}
          // Back to the item, which is no `Dialog.Trigger`; none when the tab bar went meanwhile, as the window widened.
          onCloseAutoFocus={(e) => (e.preventDefault(), item.current?.focus({ preventScroll: true }))}
        >
          <div className="more-grid-head">
            <Dialog.Title className="more-grid-title">{tr("更多")}</Dialog.Title>
            <button className="text-btn" onClick={() => (navigate(settingsUrl("pages")), onClose())}>
              {tr("管理")}
            </button>
          </div>
          <Tiles onPick={(p, here) => (onPick(p, here), onClose())} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The pages behind 更多 shown, a tile each in their order here: a tap picks one, `here` the one open; a long press lifts it
 * to put it elsewhere, the others making way, let go out of the panel to put it back. */
function Tiles({ onPick }: { onPick(p: Page, here: boolean): void }) {
  const [location] = useLocation();
  const { shown, arrange, done } = useTabPages();
  const pages = shown.more.filter(isPage);
  const at = keyAt(location, { next: useBuiltIn("next"), calendar: useBuiltIn("calendar"), done });
  const list = useRef<HTMLDivElement>(null);
  const latest = useRef({ pages, arrange });
  useEffect(() => {
    latest.current = { pages, arrange };
  });
  useEffect(() => {
    const el = list.current!;
    const panel = el.parentElement!;
    let l: {
      tiles: HTMLElement[];
      keys: string[];
      /** Where each tile was in the list, which scrolls under them. */
      slots: { x: number; y: number }[];
      from: number;
      to: number;
      ghost: HTMLElement;
      startX: number;
      startY: number;
      /** Not yet moved from where it was lifted: it stays in its place, the list not scrolling at its edges, till then. */
      still: boolean;
      x: number;
      y: number;
      frame: number;
    } | null = null;
    // The tile nearest the finger makes way, or none out of the panel; the copy of the lifted one follows it.
    const layout = () => {
      const s = l!;
      const [box, edge] = [el.getBoundingClientRect(), panel.getBoundingClientRect()];
      const out = s.x < edge.left || s.x > edge.right || s.y < edge.top || s.y > edge.bottom;
      const [x, y] = [s.x - box.left + el.scrollLeft, s.y - box.top + el.scrollTop];
      const off = (i: number) => Math.hypot(s.slots[i].x - x, s.slots[i].y - y);
      const to = out || s.still ? s.from : s.slots.reduce((best, _, i) => (off(i) < off(best) ? i : best), 0);
      if (to !== s.to) haptic("tick");
      s.to = to;
      s.ghost.style.transform = `translate(${s.x - s.startX}px, ${s.y - s.startY}px)`;
      moved(s.tiles.length, s.from, s.to).forEach((t, k) => {
        const [a, b] = [s.slots[k], s.slots[t]];
        s.tiles[t].style.transform = k === t ? "" : `translate(${a.x - b.x}px, ${a.y - b.y}px)`;
      });
    };
    const scroll = () => {
      const step = l!.still ? 0 : edgeStep(el, l!.x, l!.y);
      if (step) el.scrollTop += step;
      layout();
      l!.frame = requestAnimationFrame(scroll);
    };
    const drags = hearDrags(el, ".page-tile", {
      can: () => true,
      lift(tile, x, y) {
        const tiles = [...el.children] as HTMLElement[];
        const box = el.getBoundingClientRect();
        const boxes = tiles.map((t) => t.getBoundingClientRect());
        const from = tiles.indexOf(tile);
        // Over the panel, which would cut it off at its edges.
        const ghost = tile.cloneNode(true) as HTMLElement;
        ghost.classList.add("tile-ghost");
        ghost.setAttribute("aria-hidden", "true");
        Object.assign(ghost.style, { left: `${boxes[from].left}px`, top: `${boxes[from].top}px`, width: `${boxes[from].width}px` });
        el.closest(".app")!.append(ghost);
        tile.dataset.lifted = "";
        el.classList.add("reordering");
        l = {
          tiles,
          keys: latest.current.pages.map(pageKey),
          slots: boxes.map((b) => ({ x: b.left + b.width / 2 - box.left + el.scrollLeft, y: b.top + b.height / 2 - box.top + el.scrollTop })),
          from,
          to: from,
          ghost,
          startX: x,
          startY: y,
          still: true,
          x,
          y,
          frame: 0,
        };
        layout();
        l.frame = requestAnimationFrame(scroll);
      },
      move(x, y) {
        const s = l!;
        if (Math.hypot(x - s.startX, y - s.startY) > SLOP) s.still = false;
        s.x = x;
        s.y = y;
        layout();
      },
      end(drop) {
        const { tiles, keys, from, to, ghost, frame } = l!;
        l = null;
        cancelAnimationFrame(frame);
        ghost.remove();
        delete tiles[from].dataset.lifted;
        el.classList.remove("reordering");
        for (const t of tiles) t.style.transform = "";
        if (drop && to !== from) latest.current.arrange(moved(keys.length, from, to).map((i) => keys[i]));
      },
    });
    // Pages come or go meanwhile, from another device say: no drop.
    const changed = new MutationObserver(() => drags.cancel());
    changed.observe(el, { childList: true });
    return () => {
      changed.disconnect();
      drags.stop();
    };
  }, []);
  const titles = pages.map(pageTitle);
  return (
    <div className="page-tiles" ref={list}>
      {pages.map((p, i) => {
        const key = pageKey(p);
        // A plugin's page, its plugin's name under a title another page has too.
        const twin = isPlugins(p) && titles.some((t, j) => j !== i && t === titles[i]);
        return (
          <button key={key} className={`page-tile${at === key ? " on" : ""}`} onClick={() => onPick(p, at === key)}>
            <span className="page-tile-ic">
              <PageIcon p={p} size={26} />
            </span>
            <span className="page-tile-title">{titles[i]}</span>
            {twin && <span className="page-tile-sub">{named(p).name}</span>}
          </button>
        );
      })}
    </div>
  );
}
