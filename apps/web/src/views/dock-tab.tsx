// What stays in sight of a desktop widget in the screen's edge where that is set to a tab (docs/desktop.md#桌面小组件, 贴边收起): its name
// and how much there is to do on it.

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { type Hex, inkOn } from "../domain/color";
import { dockTab } from "../desktop";
import { scale } from "../zoom";

/** Upright at the sides, on its side at the top: the app is told how large each is, to leave as much in sight. In `color`, the
 * widget's own without. */
export function DockTab({ name, count, color }: { name: string; count?: number; color: Hex | null }) {
  const side = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const size = (e: HTMLElement) => [e.offsetWidth * scale(), e.offsetHeight * scale()] as const;
    const tell = () => {
      const [[out, along], [across, down]] = [size(side.current!), size(top.current!)];
      void dockTab({ side: [out, along], top: [down, across] });
    };
    const sized = new ResizeObserver(tell);
    for (const e of [side, top]) sized.observe(e.current!);
    // Zoomed, they are as large in the page's pixels.
    addEventListener("resize", tell);
    return () => {
      sized.disconnect();
      removeEventListener("resize", tell);
      void dockTab(null);
    };
  }, []);
  useEffect(() => {
    const { style } = document.documentElement;
    if (!color) return;
    style.setProperty("--dock-color", color);
    style.setProperty("--dock-on", inkOn(color));
    return () => {
      for (const v of ["--dock-color", "--dock-on"]) style.removeProperty(v);
    };
  }, [color]);
  const inside = (
    <>
      <span className="dock-name">{name}</span>
      {count !== undefined && <span className="dock-count">{count > 99 ? "99+" : count}</span>}
    </>
  );
  return createPortal(
    <>
      <div ref={side} className="dock-tab side" aria-hidden>
        {inside}
      </div>
      <div ref={top} className="dock-tab top" aria-hidden>
        {inside}
      </div>
    </>,
    document.body,
  );
}
