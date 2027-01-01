// What slides in from the left over a phone's page, as its sidebar does (docs/ui/pages.md#手机上的左栏), by itself or drawn out by a
// finger: a tap beside it, swiping it back to the left, back and Esc close it.

import { Dialog } from "radix-ui";
import { type ReactNode, type Ref, useContext, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { useBack } from "./back";
import { RootContext } from "./feedback";
import { useFocusBack } from "./focus";
import { useLeave } from "./leave";
import { pressedOutside } from "./over";
import { useSideways } from "./swipe";

/** A finger drawing it out: `to` so many px of it, and `end` with it let go, to open or go back. */
export interface Drawing {
  to(px: number): void;
  end(open: boolean): void;
}

/** With `drawing`, given as it opens, it is out only as far as that takes it. */
export function Drawer({ label, drawing, onClose, children }: { label: string; drawing?: Ref<Drawing>; onClose(): void; children: ReactNode }) {
  const root = useContext(RootContext);
  const scrim = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { own, back } = useFocusBack();
  useBack("dialog", onClose);
  useLeave([scrim, panel]);
  /** Out to the left by `px`, the page lighter with it. */
  const out = (px: number) => {
    panel.current!.style.transform = px ? `translateX(${-px}px)` : "";
    scrim.current!.style.opacity = px ? `${1 - px / panel.current!.offsetWidth}` : "";
  };
  const enter = drawing ? "" : " enter";
  useImperativeHandle(drawing, () => ({
    to: (px) => out(Math.max(panel.current!.offsetWidth - px, 0)),
    end(open) {
      panel.current!.classList.remove("dragging");
      if (open) out(0);
      else onClose();
    },
  }));
  useLayoutEffect(() => {
    if (!drawing) return;
    panel.current!.classList.add("dragging");
    out(panel.current!.offsetWidth);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as it opens
  }, []);
  const swipe = useSideways(panel, {
    take: () => panel.current!.classList.add("dragging"),
    move: (dx) => out(Math.max(-dx, 0)),
    end(dx, far) {
      panel.current!.classList.remove("dragging");
      // Closed, it goes on from where it was let go.
      if (far && dx < 0) onClose();
      else out(0);
    },
  });
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal container={root}>
        <Dialog.Overlay ref={scrim} className={`scrim${enter}`} />
        <Dialog.Content
          ref={(el) => {
            panel.current = el;
            own(el);
          }}
          className={`drawer${enter}`}
          aria-describedby={undefined}
          {...swipe}
          onCloseAutoFocus={back}
          onInteractOutside={pressedOutside}
        >
          <Dialog.Title className="sr-only">{label}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
