// Menus of actions, alike whether a "…" button or a right click opens them; and the browser's own menu
// only where it helps, on text.

import { Check, type LucideIcon } from "lucide-react";
import { DropdownMenu, Slot } from "radix-ui";
import { Fragment, type ReactElement, type ReactNode, useContext, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBack } from "./back";
import { ends } from "./ends";
import { RootContext, SafeAreaContext, Tip } from "./feedback";
import { unlessTaken, useFocusBack } from "./focus";
import { Back, Ellipsis, Icon, Onward } from "./icons";

/** Something to do, or a page of more: choosing it shows `items` in the menu's place, under a way back
 * (docs/ui.md#其他). */
export type MenuItem = {
  /** What a button of the user's own for it is kept by (views/detail-buttons.tsx), where there may be one. */
  key?: string;
  icon: LucideIcon;
  /** Shown in place of `icon`: a plugin's own. */
  picture?: ReactElement;
  label: string;
  /** After the label, lighter: which day it is, say. */
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Of items that are a choice, whether it is the one chosen: then it is ticked. */
  checked?: boolean;
  /** Set off by a line from the items before it. */
  apart?: boolean;
  /** In the row of icons at the top, its label under its icon. */
  row?: boolean;
} & ({ onSelect(): void; items?: never } | { items: MenuItem[]; onSelect?: never });

const { Item, Group, Separator } = DropdownMenu;

/** `items` as a menu shows them, the row of icons first; or the page of one of them, or of one on that, the way back above
 * it. */
function Items({ items }: { items: MenuItem[] }) {
  // The pages gone into, by their labels, which are the menu's own: one gone meanwhile, as 以后再做 of a task done elsewhere,
  // is left.
  const [path, setPath] = useState<string[]>([]);
  const pages: (MenuItem & { items: MenuItem[] })[] = [];
  for (const label of path) {
    const page = (pages.at(-1)?.items ?? items).find((item): item is MenuItem & { items: MenuItem[] } => item.label === label && !!item.items);
    if (!page) break;
    pages.push(page);
  }
  const page = pages.at(-1);
  const shown = page?.items ?? items;
  const at = pages.map((p) => p.label);
  const props = (item: MenuItem, className: string) => ({
    className: `${className}${item.danger ? " danger-text" : ""}`,
    disabled: item.disabled,
    // Left open for the page.
    onSelect: (e: Event) => (item.items ? (e.preventDefault(), setPath([...at, item.label])) : item.onSelect()),
    ...(item.checked !== undefined && { role: "menuitemradio", "aria-checked": item.checked }),
  });
  const row = shown.filter((item) => item.row);
  // Keyed by the page: those of the other one are let go, the focus on the menu again.
  return (
    <Fragment key={at.join("\n")}>
      {page && (
        <>
          <Item className="menu-item menu-back" onSelect={(e) => (e.preventDefault(), setPath(at.slice(0, -1)))}>
            <Icon of={Back} />
            {page.label}
          </Item>
          <Separator className="menu-line" />
        </>
      )}
      <div className="menu-scroll" ref={ends}>
        {row.length > 0 && (
          <>
            <Group className="menu-row">
              {row.map((item) => (
                <Item key={item.label} {...props(item, "menu-tile")}>
                  <Icon of={item.icon} />
                  <span>{item.label}</span>
                </Item>
              ))}
            </Group>
            <Separator className="menu-line" />
          </>
        )}
        {shown
          .filter((item) => !item.row)
          .map((item, n) => (
            <Fragment key={n}>
              {item.apart && <Separator className="menu-line" />}
              <Item {...props(item, "menu-item")}>
                {item.picture ?? <Icon of={item.icon} />}
                {item.label}
                {item.hint && <span className="menu-hint">{item.hint}</span>}
                {item.checked && (
                  <span className="tick">
                    <Icon of={Check} size={18} />
                  </span>
                )}
                {item.items && (
                  <span className="tick more">
                    <Onward />
                  </span>
                )}
              </Item>
            </Fragment>
          ))}
      </div>
    </Fragment>
  );
}

/** A place on the page a menu hangs from: a box, or a point right-clicked, of no size. */
export type Rect = { x: number; y: number; width: number; height: number };

/** Kept between a menu and the ends of the screen. */
const EDGE = { top: 8, bottom: 8 };

/** Props for an element right-clicking which calls `open` with the point. Only with a mouse, also on a computer with a
 * touch screen: a long press of a finger or pen picks a row up to drag it, and the browser's menu that comes of one
 * opens nothing; with the menu key too. Of one inside another, the inner opens. `off`: right-clicking does what it
 * does elsewhere, as while tasks are being chosen. */
export function useRightClick(open: (at: Rect) => void, off?: boolean) {
  const touched = useRef(false);
  return {
    onPointerDown: (e: React.PointerEvent) => void (touched.current = e.pointerType !== "mouse"),
    onKeyDown: () => void (touched.current = false),
    onContextMenu: (e: React.MouseEvent) => {
      if (off || touched.current || e.defaultPrevented) return;
      e.preventDefault();
      open({ x: e.clientX, y: e.clientY, width: 0, height: 0 });
    },
  };
}

/** Right-clicking `children` opens a menu of `items`, as `useRightClick` has it. */
export function ContextMenu({ items, off, children }: { items: MenuItem[]; off?: boolean; children: ReactElement }) {
  const [at, setAt] = useState<Rect | null>(null);
  return (
    <>
      <Slot.Root {...useRightClick(setAt, off)}>{children}</Slot.Root>
      {at && <OpenMenu items={items} at={at} onClose={() => setAt(null)} />}
    </>
  );
}

/** Radix opens a menu as its button goes down. A finger's opens it, with `open`, once the tap is done,
 * as the system's menus do: the press shows, and a scroll or a long press begun on it opens nothing. A
 * click with no pointer behind it, from a screen reader say, opens it too. Props for the button and
 * for the menu. */
export function useTapOpens(open: () => void) {
  // A finger come down on the button, to open the menu once the tap is done.
  const tap = useRef(false);
  return {
    trigger: {
      onPointerDown(e: React.PointerEvent) {
        tap.current = e.pointerType !== "mouse";
        if (tap.current) e.preventDefault();
      },
      onClick(e: React.MouseEvent) {
        if (tap.current || !(e.nativeEvent as PointerEvent).pointerType) open();
        tap.current = false;
      },
    },
    // A tap on the button while the menu is open comes down outside it: it closes the menu, and its
    // click opens nothing.
    content: { onPointerDownOutside: () => (tap.current = false), onCloseAutoFocus: unlessTaken },
  };
}

/** A button opening a menu of `items`: by default a "…" one, which `label` names. */
export function MenuButton({
  label,
  items,
  className = "icon-btn",
  align = "end",
  disabled,
  children = <Icon of={Ellipsis} />,
}: {
  items: MenuItem[];
  className?: string;
  align?: "start" | "end";
  disabled?: boolean;
} & ({ label: string; children?: ReactNode } | { label?: undefined; children: ReactNode })) {
  const root = useContext(RootContext);
  const safe = useContext(SafeAreaContext);
  const [menu, setMenu] = useState(false);
  const tap = useTapOpens(() => setMenu(true));
  useBack("dialog", menu ? () => setMenu(false) : null);
  const trigger = (
    <DropdownMenu.Trigger
      className={className}
      disabled={disabled}
      onPointerDown={tap.trigger.onPointerDown}
      onClick={(e) => {
        e.stopPropagation();
        tap.trigger.onClick(e);
      }}
    >
      {children}
    </DropdownMenu.Trigger>
  );
  return (
    <DropdownMenu.Root open={menu} onOpenChange={setMenu}>
      {label ? <Tip label={label}>{trigger}</Tip> : trigger}
      <DropdownMenu.Portal container={root}>
        <DropdownMenu.Content
          className="menu"
          collisionBoundary={safe}
          collisionPadding={EDGE}
          align={align}
          sideOffset={4}
          {...tap.content}
          // Rendered elsewhere, its clicks still reach what holds the button in React, such as a row
          // that opens on a click.
          onClick={(e) => e.stopPropagation()}
        >
          <Items items={items} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** A menu of `items` opened by something other than a button of its own, as a row's swipe: below the
 * end of what holds it, which places it; or of box `at` on the page, from the point right-clicked on down
 * as context menus are. */
export function OpenMenu({ items, at, onClose }: { items: MenuItem[]; at?: Rect; onClose(): void }) {
  const root = useContext(RootContext);
  const safe = useContext(SafeAreaContext);
  useBack("dialog", onClose);
  const { back } = useFocusBack();
  const point = !!at && !at.width && !at.height;
  const menu = (
    <DropdownMenu.Root open onOpenChange={(open) => !open && onClose()}>
      <DropdownMenu.Trigger asChild>
        <span className={point ? "menu-anchor at-point" : "menu-anchor"} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={root}>
        <DropdownMenu.Content
          className={point ? "menu" : "menu over"}
          collisionBoundary={safe}
          collisionPadding={EDGE}
          align={point ? "start" : "end"}
          sideOffset={point ? 2 : 4}
          // Not to the anchor, which is not to be focused.
          onCloseAutoFocus={back}
          onClick={(e) => e.stopPropagation()}
        >
          <Items items={items} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
  return at ? createPortal(<div className="choose-at" style={{ left: at.x, top: at.y, width: at.width, height: at.height }}>{menu}</div>, root ?? document.body) : menu;
}

/** Whether `target` is in the text selected, which the browser's menu copies. */
export function inSelection(target: Node) {
  const selection = getSelection();
  return !!selection && !selection.isCollapsed && selection.containsNode(target, true);
}

/** Keeps the browser's menu to what it is good for, copying and pasting: in text fields, on selected
 * text and on links. Elsewhere there is the app's menu or none. */
export function limitBrowserMenu() {
  addEventListener("contextmenu", (e) => {
    const target = e.target as Element;
    if (target.closest("input, textarea, [contenteditable], a[href]") || inSelection(target)) return;
    e.preventDefault();
  });
}
