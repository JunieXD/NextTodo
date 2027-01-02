// What Android's back button does: close what is on top (a dialog or menu, then the task's details
// or linking in the graph) or step out of a folder; with nothing left, leave the app. Pages side by
// side, such as the tabs, are not steps back.

import { useEffect, useRef } from "react";

/** Where a step is, from the bottom: the page, a panel over it, a dialog or menu over everything.
 * Back takes the top layer's latest step, whenever each was mounted. */
const LAYERS = ["page", "panel", "dialog"] as const;
type Layer = (typeof LAYERS)[number];

const steps: { layer: number; take: () => void }[] = [];

/** What hears whether there is a step to take, and what it was told last. */
let hears: ((any: boolean) => void) | undefined;
let told = false;

/** Has `f` hear whether there is a step to take, now and as that changes: the iPhone app takes a swipe from the screen's edge
 * only then, which is the page's own else. */
export function onSteps(f: (any: boolean) => void) {
  hears = f;
  f((told = steps.length > 0));
}

/** Once all drawn together is: a dialog in another's place leaves none for a moment. */
const tell = () =>
  queueMicrotask(() => {
    if (told !== steps.length > 0) hears?.((told = steps.length > 0));
  });

/** While `step` is given, back calls it before the steps below it. */
export function useBack(layer: Layer, step: (() => void) | null) {
  const latest = useRef(step);
  useEffect(() => {
    latest.current = step;
  });
  const on = step !== null;
  useEffect(() => {
    if (!on) return;
    const entry = { layer: LAYERS.indexOf(layer), take: () => latest.current?.() };
    steps.push(entry);
    tell();
    return () => {
      steps.splice(steps.indexOf(entry), 1);
      tell();
    };
  }, [on, layer]);
}

/** Whether something is open on `layer`, such as a dialog or a menu. */
export const opened = (layer: Layer) => steps.some((s) => s.layer === LAYERS.indexOf(layer));

/** Takes the step on top, if it is on layer `least` or over it; false when there is none. */
export function back(least: Layer = "page"): boolean {
  const top = steps.reduce<(typeof steps)[number] | undefined>((top, s) => (!top || s.layer >= top.layer ? s : top), undefined);
  if (!top || top.layer < LAYERS.indexOf(least)) return false;
  top.take();
  return true;
}
