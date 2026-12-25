// What is done with a task, at the bottom of its details, in reach of the thumb (docs/ui.md#详情).

import { CalendarArrowRight, FolderInput, type LucideIcon } from "lucide-react";
import { useContext } from "react";
import { createPortal } from "react-dom";
import type { Task } from "../api/types/Task";
import { useView } from "../session";
import { Ellipsis, Icon } from "../ui/icons";
import { type MenuItem, MenuButton } from "../ui/menu";
import { SheetFoot } from "../ui/Sheet";
import { tr } from "../i18n";
import { type RowActions, useTaskMenu } from "./rows";

/** 以后再做, 移动 (`onMove`) and 更多, then what its check does, `onToggle`, named `toggle`; those that can be, for one only viewed
 * nothing but 更多, with 稍后提醒, 复制标题 and its plugins' items. `away` while the keyboard is up. */
export function DetailBar({ task: t, now, actions, away, toggle, onToggle, onMove }: { task: Task; now: Date; actions: RowActions; away: boolean; toggle: string; onToggle?: () => void; onMove?: () => void }) {
  const { board } = useView();
  const { menu, later, picker } = useTaskMenu(t, now, actions, { details: true });
  const foot = useContext(SheetFoot);
  if (!onToggle && !onMove && !later && !menu.length) return null;
  const body = (icon: LucideIcon, label: string) => (
    <>
      <Icon of={icon} size={22} />
      <span className="tab-label">{label}</span>
    </>
  );
  const open = (items: MenuItem[], icon: LucideIcon, label: string) => (
    <MenuButton className="d-act" align="start" items={items}>
      {body(icon, label)}
    </MenuButton>
  );
  const bar = !away && (
    <div className="d-bar">
      {later && open(later, CalendarArrowRight, tr("以后再做"))}
      {onMove && (
        <button type="button" className="d-act" onClick={onMove}>
          {body(FolderInput, tr("移动"))}
        </button>
      )}
      {menu.length > 0 && open(menu, Ellipsis, tr("更多"))}
      {onToggle && (
        <button type="button" className={board.status(t) === "ready" ? "filled-btn" : "tonal-btn"} onClick={onToggle}>
          {toggle}
        </button>
      )}
    </div>
  );
  return (
    <>
      {foot === undefined ? bar : foot && createPortal(bar, foot)}
      {picker}
    </>
  );
}
