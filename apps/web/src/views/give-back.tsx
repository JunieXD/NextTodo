// What the user wrote that can't be saved, the box it was written in gone: shown in full to be copied, being nowhere else (docs/design.md#详情).

import { useSyncExternalStore } from "react";
import type { Mutation } from "../api/types/Mutation";
import { tr } from "../i18n";
import { useSession } from "../session";
import { copyText } from "../ui/clipboard";
import { ConfirmDialog, useFeedback } from "../ui/feedback";

interface Unsaved {
  user: string;
  title: string;
  /** Why it wasn't, unless that is said already. */
  why?: string;
  text: string;
}

/** What isn't copied or let go yet: still there once the page, locked meanwhile say, is back. */
let left: Unsaved[] = [];
const tell = new Set<() => void>();
const keep = (to: Unsaved[]) => {
  left = to;
  tell.forEach((f) => f());
};
const listen = (f: () => void) => {
  tell.add(f);
  return () => void tell.delete(f);
};

/** Has `text`, which wasn't saved, given back, with what is there already for the same reason. */
export function useGiveBack() {
  const { user } = useSession();
  return ({ title, why, text }: Omit<Unsaved, "user">) => {
    const alike = left.find((u) => u.user === user.id && u.title === title && u.why === why);
    keep(alike ? left.map((u) => (u === alike ? { ...u, text: `${u.text}\n\n${text}` } : u)) : [...left, { user: user.id, title, why, text }]);
  };
}

/** What is given back, a reason at a time, whatever else is asked meanwhile. */
export function GivenBack({ outside }: { outside: boolean }) {
  const { user } = useSession();
  const { snack } = useFeedback();
  const first = useSyncExternalStore(listen, () => left).find((u) => u.user === user.id);
  if (!first || outside) return null;
  const { title, why, text } = first;
  // Unless there is more of it by then.
  const done = () => keep(left.filter((u) => u !== first));
  const copy = () =>
    copyText(text).then(
      () => {
        snack(tr("已复制全文"));
        done();
      },
      () => snack(tr("无法复制，请选中文字后复制")),
    );
  return (
    <ConfirmDialog
      title={title}
      body={why ? tr("{{why}}。关闭后无法找回，请先复制。", { why }) : tr("关闭后无法找回，请先复制。")}
      detail={text}
      ok={tr("复制全文")}
      cancel={tr("关闭")}
      close={(ok) => (ok ? void copy() : done())}
    />
  );
}

/** What the user wrote in `m`, titles and descriptions: none in what a plugin did, and in folders copied or imported, which are still where
 * they came from. */
export const written = ({ ops, plugin }: Mutation) =>
  plugin || ops.some((op) => op.op === "folder.create")
    ? ""
    : ops
        .flatMap((op) => (op.op === "task.create" || op.op === "task.update" ? [op.title, op.description] : op.op === "folder.update" ? [op.description] : []))
        .filter((text) => text?.trim())
        .join("\n\n");
