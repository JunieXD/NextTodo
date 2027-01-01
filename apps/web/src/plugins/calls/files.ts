// `nt.files`.

import { v7 as uuidv7 } from "uuid";
import { addOps, bytesOf, plan } from "../../attach";
import { seenBy } from "../../domain/plugins";
import { tr, UserError } from "../../i18n";
import { dropFiles } from "../../sync/files";
import { forUser } from "../../ui/feedback";
import { pickFiles, saveFile } from "../../views/attachments";
import { type CallsOf, asked, denied, device, Refused, text, wrote } from "./asking";

export const fileCalls = {
  "files.attach": async ({ plugin, user, files, store, may, live, writing, commit }, args) => {
    writing();
    await wrote(plugin.id);
    if (!may("attach")) throw denied("attach");
    const [task, blob, name] = [text(args[0], 36), args[1], args[2]];
    if (!(blob instanceof Blob) || typeof name !== "string") throw new Refused("invalid", tr("应为事项 ID、文件和名字"));
    if (!live()) return;
    // Checked again once kept: the task may have moved meanwhile.
    const reached = () => !plugin.scope || seenBy(store.getView().all, user.id, plugin.id, true, plugin.scope).tasks.some((t) => t.id === task);
    const unreached = () => new Refused("forbidden", tr("插件只能修改选定的文件夹中的事项"));
    if (!reached()) throw unreached();
    // Named as one added in the app is, among those the task has.
    let refused = "";
    const [planned] = plan([new File([blob], name, { type: blob.type })], store.getView().board.attachments(task).map((a) => a.name), (why) => (refused = why));
    if (!planned) throw new Refused("invalid", refused);
    const bytes = await bytesOf(planned).catch((e: unknown) => {
      throw e instanceof UserError ? new Refused("invalid", e.message) : e;
    });
    await files.keep(planned.id, bytes).catch((e: unknown) => {
      throw new Refused("failed", forUser(tr("添加附件"), e));
    });
    if (!live()) return void dropFiles(user.id, [planned.id]);
    try {
      if (!reached()) throw unreached();
      commit(addOps([{ id: planned.id, name: planned.name, type: planned.type, size: bytes.size }], { task_id: task }));
    } catch (e) {
      void dropFiles(user.id, [planned.id]);
      throw e;
    }
    return planned.id;
  },
  "files.read": async ({ plugin, user, files, store, may }, args) => {
    const id = text(args[0], 36);
    const seen = () => seenBy(store.getView().all, user.id, plugin.id, may("read"), plugin.scope).attachments.find((a) => a.id === id);
    const a = seen();
    if (!a) throw new Refused("not_found", tr("附件不存在"));
    const blob = await asked(tr("读取附件"), files.blob(a));
    // Moved out of its reach as it was read.
    if (seen()?.file !== a.file) throw new Refused("not_found", tr("附件不存在"));
    return blob;
  },
  "files.open": ({ tapped }, args) => {
    tapped();
    const o: { accept?: unknown; multiple?: unknown } = typeof args[0] === "object" && args[0] !== null ? args[0] : {};
    const { accept = "", multiple = false } = o;
    if (typeof accept !== "string" || typeof multiple !== "boolean") throw new Refused("invalid", tr("选项应为 {accept, multiple}"));
    return device(tr("选择文件"), pickFiles(accept, multiple));
  },
  "files.save": async ({ signal, tapped }, args) => {
    tapped();
    const file = args[0];
    if (!(file instanceof Blob)) throw new Refused("invalid", tr("应为文件和名字"));
    const as = { id: uuidv7(), name: text(args[1], 255), type: file.type || "application/octet-stream" };
    await device(tr("保存文件"), saveFile(as, file, signal));
  },
} satisfies CallsOf;
