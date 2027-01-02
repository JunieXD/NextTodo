// Buttons of the user's own at the top of a task's details, of what its 更多 has (docs/ui.md#详情): which, kept on this device, and
// picking them in the settings.

import { type ReactNode, useState } from "react";
import type { Task } from "../api/types/Task";
import { useKept } from "../kept";
import { usePluginsHere } from "../plugins/here";
import { useBuiltIn } from "../session";
import { Action, CheckRow } from "../ui/controls";
import { Modal, Tip, useFeedback } from "../ui/feedback";
import { Icon } from "../ui/icons";
import { tr } from "../i18n";
import { PluginIcon } from "./PluginPages";
import { said } from "./plugin-switches";
import { menuKey } from "./plugin-menus";
import { OWN_BUTTONS, type OwnButton, type RowActions, useTaskMenu } from "./rows";

/** At most so many: the path before them has the rest of the row. On a narrow phone those it has no room for are left out (`.d-own`). */
const MAX = 3;
const BUTTONS = "nexttodo.detailButtons";

/** What there is to pick here, by the `key` of its item in the menu, and which of it is picked, `MAX` at most. What is kept of a plugin off here
 * stays and takes no place: on again, it is picked only should there be one. */
function useOwnButtons() {
  const [kept, keep] = useKept(BUTTONS);
  const ai = useBuiltIn("ai");
  const choices: { key: string; label: string; icon: ReactNode }[] = [
    ...(Object.keys(OWN_BUTTONS) as OwnButton[])
      .filter((key) => key !== "ai" || ai)
      .map((key) => ({ key, label: OWN_BUTTONS[key][1], icon: <Icon of={OWN_BUTTONS[key][0]} /> })),
    ...usePluginsHere().flatMap((p) =>
      (p.package!.manifest.menus ?? []).filter((m) => m.on === "task").map((m) => ({ key: menuKey(p.id, m.id), label: said(m.title), icon: <PluginIcon k={p.package!} path={p.package!.manifest.icon} /> })),
    ),
  ];
  const keys: string[] = kept ? JSON.parse(kept) : [];
  const picked = keys.filter((key) => choices.some((c) => c.key === key)).slice(0, MAX);
  return { choices, keys, picked, keep: (keys: string[]) => keep(JSON.stringify(keys)) };
}

/** Those at the top of `task`'s details, of them what can be done with it now, in the menu's order. */
export function OwnButtons(of: { task: Task; now: Date; actions: RowActions }) {
  const { picked } = useOwnButtons();
  return picked.length > 0 && <Buttons keys={picked} {...of} />;
}

function Buttons({ keys, task, now, actions }: { keys: string[]; task: Task; now: Date; actions: RowActions }) {
  const { menu, picker } = useTaskMenu(task, now, actions, { details: true });
  return (
    <>
      <div className="d-own">
        {menu
          .filter(({ key }) => key !== undefined && keys.includes(key))
          .map((i) => (
            <Tip key={i.key} label={i.label}>
              <button className={`icon-btn${i.danger ? " danger-text" : ""}`} onClick={i.onSelect}>
                {i.picture ?? <Icon of={i.icon} />}
              </button>
            </Tip>
          ))}
      </div>
      {picker}
    </>
  );
}

/** The row in the settings that picks them. */
export function OwnButtonsRow() {
  const { choices, keys, picked, keep } = useOwnButtons();
  const [open, setOpen] = useState(false);
  const { snack } = useFeedback();
  const toggle = (key: string) => {
    if (picked.includes(key)) return keep(keys.filter((k) => k !== key));
    if (picked.length === MAX) return snack(tr("最多选择 {{MAX}} 个", { MAX }));
    keep([...keys.filter((k) => k !== key), key]);
  };
  const labels = choices.filter((c) => picked.includes(c.key)).map((c) => c.label);
  return (
    <>
      <Action label={tr("顶部的按钮")} value={labels.join(tr("、")) || tr("无")} onClick={() => setOpen(true)} />
      {open && (
        <Modal title={tr("详情顶部的按钮")} onClose={() => setOpen(false)}>
          <div className="group settings">
            {choices.map(({ key, label, icon }) => (
              <CheckRow key={key} ticked={picked.includes(key)} onTick={() => toggle(key)} name={label}>
                {icon}
                <span className="folder-main">{label}</span>
              </CheckRow>
            ))}
          </div>
          <p className="group-note">{tr("最多 {{MAX}} 个，显示在标星的左侧。仅对这台设备生效", { MAX })}</p>
        </Modal>
      )}
    </>
  );
}
