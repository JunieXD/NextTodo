import { useEffect, useRef, useState } from "react";
import { type Dropped, draggingFiles, dropped } from "../attach";

/** What is dragged in anywhere on the page but on the details, which take it for their task, for `take`
 * as it is dropped; while files are dragged there, `on`. None while `off`. */
export function useDropAnywhere(take: (d: Dropped) => void, off: boolean) {
  const [on, setOn] = useState(false);
  const latest = useRef(take);
  useEffect(() => {
    latest.current = take;
  });
  useEffect(() => {
    if (off) return;
    const ours = (e: DragEvent) => draggingFiles(e) && !(e.target instanceof Element && e.target.closest(".detail"));
    // Entering an element leaves the one before; out of the page once as many as went in are left.
    let depth = 0;
    const enter = (e: DragEvent) => draggingFiles(e) && depth++;
    const leave = (e: DragEvent) => draggingFiles(e) && --depth === 0 && setOn(false);
    const over = (e: DragEvent) => {
      setOn(ours(e));
      if (ours(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      depth = 0;
      setOn(false);
      if (!ours(e)) return;
      e.preventDefault();
      latest.current(dropped(e.dataTransfer));
    };
    document.addEventListener("dragenter", enter);
    document.addEventListener("dragleave", leave);
    document.addEventListener("dragover", over);
    document.addEventListener("drop", drop);
    return () => {
      document.removeEventListener("dragenter", enter);
      document.removeEventListener("dragleave", leave);
      document.removeEventListener("dragover", over);
      document.removeEventListener("drop", drop);
      setOn(false);
    };
  }, [off]);
  return on;
}
