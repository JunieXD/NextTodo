// What slides in from the left over a phone's page, as its sidebar does (docs/ui/pages.md#手机上的左栏), by itself or drawn out by a
// finger: a tap beside it, swiping back to the left on it or beside it, back and Esc close it.

import { Dialog } from "radix-ui";
import { type ReactNode, type Ref, useContext, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { useBack } from "./back";
import { RootContext } from "./feedback";
import { useFocusBack } from "./focus";
import { useLeave } from "./leave";
import { pressedOutside } from "./over";
import { type Sideways, useSideways } from "./swipe";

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
  /** Whether a finger has it, which both keep up with. */
  const held = (on: boolean) => [panel, scrim].forEach((part) => part.current!.classList.toggle("dragging", on));
  const enter = drawing ? "" : " enter";
  useImperativeHandle(drawing, () => ({
    to: (px) => out(Math.max(panel.current!.offsetWidth - px, 0)),
    end(open) {
      held(false);
      if (open) out(0);
      else onClose();
    },
  }));
  useLayoutEffect(() => {
    if (!drawing) return;
    held(true);
    out(panel.current!.offsetWidth);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as it opens
  }, []);
  const closing: Sideways = {
    take: () => held(true),
    move: (dx) => out(Math.max(-dx, 0)),
    end(dx, far) {
      held(false);
      // Closed, it goes on from where it was let go.
      if (far && dx < 0) onClose();
      else out(0);
    },
  };
  const [on, beside] = [useSideways(panel, closing), useSideways(scrim, closing)];
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal container={root}>
        <Dialog.Overlay ref={scrim} className={`scrim beside-drawer${enter}`} {...beside} />
        <Dialog.Content
          ref={(el) => {
            panel.current = el;
            own(el);
          }}
          className={`drawer${enter}`}
          aria-describedby={undefined}
          {...on}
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
