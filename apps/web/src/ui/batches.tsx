// A long list a hundred rows at a time: thousands at once took seconds on a phone (docs/web.md#长列表).

import { type ReactNode, useEffect, useRef } from "react";
import { useNear } from "./hooks";
import { useDrawn } from "./places";

/** How many rows a long list draws at first, and more each time their end comes near. */
export const ROWS_AT_ONCE = 100;

/** The end of a list not drawn whole yet, `onNear` drawing more. Anew each time, by its key: still near after a short
 * batch, it goes on. Marked as no row of the list, for drags (views/drag.ts). */
export function More({ onNear }: { onNear(): void }) {
  const end = useRef<HTMLDivElement>(null);
  const near = useNear(end);
  useEffect(() => {
    if (near) onNear();
  }, [near, onNear]);
  return <div ref={end} data-more="" />;
}

/** `children`, a list's rows, each with its key: the first of them, at least down to the one at `to`, and more as
 * their end comes near; on a page, with a `name` of its own there, as many as when the page was left. */
export function Batches({ name, to = -1, children }: { name?: string; to?: number; children: ReactNode[] }) {
  const [shown, setShown] = useDrawn(ROWS_AT_ONCE, name);
  if (to >= shown) setShown(to + ROWS_AT_ONCE);
  return (
    <>
      {children.slice(0, shown)}
      {children.length > shown && <More key={shown} onNear={() => setShown(shown + ROWS_AT_ONCE)} />}
    </>
  );
}
