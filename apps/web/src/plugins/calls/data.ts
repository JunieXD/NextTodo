// `nt.data`, `nt.apply`, `nt.history` and `nt.undo`.

import { BUILT_INS } from "../../api/types/BUILT_INS";
import type { BuiltIn } from "../../api/types/BuiltIn";
import type { LogBatch } from "../../api/types/LogBatch";
import { api } from "../../api/http";
import { fillsArchive } from "../../domain/archive";
import { Board } from "../../domain/board";
import { seenBy, within } from "../../domain/plugins";
import { tr } from "../../i18n";
import { ABOUT, said } from "../../views/plugin-switches";
import type { Data, InstalledPlugin } from "../api";
import { onHere } from "../on-device";
import { type Needed, NEEDS, readOps } from "../ops";
import { type CallsOf, asked, denied, Refused, wrote } from "./asking";

export const dataCalls = {
  data: ({ plugin, user, store, may }) => {
    const { all, board } = store.getView();
    const s = seenBy(all, board.me, plugin.id, may("read"), plugin.scope);
    // The states as all the data has them: a task in a folder opened to it may wait on one in a folder not.
    const states = new Board(all, board.now, board.me);
    const plugins = (): InstalledPlugin[] => [
      ...(Object.keys(BUILT_INS) as BuiltIn[]).map((b) => ({ id: b, name: ABOUT[b][0], on: onHere(board, b) })),
      ...all.plugins.flatMap(({ id, package: k }) => (k ? [{ id, name: said(k.manifest.name), version: k.manifest.version, on: onHere(board, id) }] : [])),
    ];
    // At the top, those whose folder it doesn't read.
    const ids = new Set(s.folders.map((f) => f.id));
    const data: Data = {
      user,
      folders: s.folders.map((f) => (f.parent_id === null || ids.has(f.parent_id) ? f : { ...f, parent_id: null })),
      // Archived with its folder, as good as paused to them: `archived_at` of the folder says which.
      tasks: s.tasks.map((t) => {
        const status = states.status(t);
        return { ...t, status: status === "archived" ? "paused" : status };
      }),
      dependencies: s.dependencies,
      completions: s.completions,
      shares: s.shares,
      people: s.people,
      attachments: s.attachments,
      ...(may("read") && { prefs: all.prefs ?? {}, plugins: plugins(), ...(!plugin.scope && { ai_jobs: s.ai_jobs }) }),
    };
    return data;
  },
  apply: async ({ plugin, m, store, snack, undo, may, live, writing, commit, online }, args) => {
    writing();
    await wrote(plugin.id);
    const read = await readOps(args[0]);
    if (!read.ok) throw new Refused(read.code, read.message);
    if (!live()) return;
    const was = store.getView();
    const limit = plugin.scope;
    // A file handed to an AI request is shown to the model.
    const needs = new Set(read.ops.flatMap((op): Needed[] => (op.op === "attachment.update" && op.job_id !== undefined ? ["attach", "ai"] : [NEEDS[op.op]])));
    for (const p of needs) if (p !== "write" && !may(p)) throw denied(p);
    if (needs.has("ai")) {
      if (!onHere(was.board, "ai")) throw new Refused("forbidden", tr("这台设备未启用 AI 整理"));
      // It picks the folders what it makes goes in, and tidying moves tasks.
      if (!may("write")) throw new Refused("forbidden", tr("插件无修改事项的权限"));
      if (limit) throw new Refused("forbidden", tr("只能修改部分事项的插件不能使用 AI 整理"));
    }
    if (needs.has("share")) {
      if (limit) throw new Refused("forbidden", tr("只能修改部分事项的插件不能管理共享"));
      // Straight to the server, past what the copy here checks of other ops, and ahead of what waits to go.
      if (needs.size > 1) throw new Refused("invalid", tr("共享的操作要单独提交，不能和别的改动放在一起"));
    }
    // Taking back the change that completed it, with all else that change did.
    if ((limit || !may("write")) && read.ops.some((op) => op.op === "completion.undo")) throw new Refused("forbidden", tr("只能修改部分事项的插件不能用 completion.undo，请用 completion.delete"));
    // Without `write`, its own folders only; with a scope, those and the folders in it.
    if (!may("write") && !within(read.ops.filter((op) => NEEDS[op.op] === "write"), was.all, was.board.me, plugin.id)) throw new Refused("forbidden", tr("插件无修改事项的权限"));
    if (limit && !within(read.ops, was.all, was.board.me, plugin.id, limit)) throw new Refused("forbidden", tr("插件只能修改选定的文件夹中的事项"));
    // Moved to another task, one it can't read would be read there.
    const readable = seenBy(was.all, was.board.me, plugin.id, may("read"), limit).attachments;
    if (read.ops.some((op) => op.op === "attachment.update" && op.task_id !== undefined && !readable.some((a) => a.id === op.id)))
      throw new Refused("forbidden", tr("插件只能移动它读得到的附件"));
    // As all the data has them, its hidden folders too.
    if (fillsArchive(new Board(was.all, was.board.now, was.board.me), read.ops)) throw new Refused("invalid", tr("文件夹已归档，不能添加事项"));
    if (!read.ops.length) return;
    if (needs.has("share")) return void (await online(read.ops));
    const { id, effects } = commit(read.ops, plugin.id, !may("read") || !!limit);
    // What the user sees go, not what goes in the plugin's hidden folders; nor in those only it changes, which undoing leaves alone.
    const deleted = effects.filter((e) => e.kind === "task" && !e.after && was.board.task(e.before!.id) && !was.board.viewed(e.before!.folder_id)).length;
    if (deleted) snack({ text: tr("{{actor}} 删除了 {{count}} 项", { actor: tr("插件“{{name}}”", { name: said(m.name) }), count: deleted }), action: tr("撤销"), onAction: () => undo(id) });
  },
  history: async ({ user, may, plugin }, args) => {
    if (!may("read") || plugin.scope) throw new Refused("forbidden", tr("插件无读取改动记录的权限"));
    const o = args[0] as Record<string, unknown> | null;
    if (typeof o !== "object" || o === null) throw new Refused("invalid", tr("选项应为 {limit, before, batch, plugin, deleted}"));
    const { limit, before, batch, plugin: by, deleted } = o;
    return (await asked(tr("读取改动记录"), api<{ data: LogBatch[] }>("POST", "/tools/log", { limit, before, batch, plugin: by, deleted }, undefined, { user: user.id }))).data;
  },
  undo: async ({ plugin, user, may, live, writing, online }, args) => {
    writing();
    await wrote(plugin.id);
    if (!may("undo")) throw denied("undo");
    if (plugin.scope) throw new Refused("forbidden", tr("只能修改部分事项的插件不能撤销改动"));
    const batch = args[0];
    if (!Number.isSafeInteger(batch)) throw new Refused("invalid", tr("应为 nt.history 中的批次号"));
    const [found] = (await asked(tr("读取改动记录"), api<{ data: LogBatch[] }>("POST", "/tools/log", { batch }, undefined, { user: user.id }))).data;
    if (!found) throw new Refused("not_found", tr("批次 {{batch}} 不存在或已过期", { batch }));
    if (!live()) return;
    const made = await online([{ op: "undo", mutation: found.id }]);
    return made.effects.length ? made.seq : null;
  },
} satisfies CallsOf;
