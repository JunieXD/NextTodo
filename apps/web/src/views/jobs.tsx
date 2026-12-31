// AI organizing on screen: the jobs waiting, being organized or failed, and tidyings with suggestions,
// at the top of their folder and of what is next; and what can be done with each. See
// docs/ai.md#整理请求.

import { CircleAlert, FilePlus, Lightbulb, LoaderCircle, Play, RotateCw, Sparkles } from "lucide-react";
import { useState } from "react";
import { v7 as uuidv7 } from "uuid";
import { useAiVision } from "../ai";
import type { AiJob } from "../api/types/AiJob";
import { isPicture, seesAny } from "../attach";
import { callsLeft, failureOf, hasInstead } from "../domain/calls";
import { asIs, filesOf, firstLine, originalTaskOps } from "../domain/jobs";
import type { Board } from "../domain/board";
import { blank, checkJobText } from "../domain/text";
import { jobReminders } from "../remind-settings";
import { useCommit, useConnection, useSession, useUndo, useView } from "../session";
import { Modal, useFeedback } from "../ui/feedback";
import { Icon, Puzzle, Trash2 } from "../ui/icons";
import { ContextMenu, type MenuItem } from "../ui/menu";
import { Calls, pluginNamed, useCallActions, useRunCalls } from "./calls";
import { Fact, PathMeta } from "./rows";
import { Suggestions } from "./suggestions";
import { useFolderPaths } from "../widget";
import { tr } from "../i18n";

/** A job's row's title: its text's first line; with none, what its files are (docs/ai.md#附件); for a
 * tidying, what it is; for one plugins are to do something of, what. */
function heading(j: AiJob, board: Board): string {
  if (j.tasks) return j.tasks.length > 1 ? tr("修改 {{count}} 项", { count: j.tasks.length }) : tr("修改“{{title}}”", { title: board.task(j.tasks[0])?.title ?? tr("已删除的事项") });
  if (j.kind === "tidy") return tr("整理已有事项");
  if (j.plugins) {
    const calls = callsLeft(j);
    return calls.length === 1 ? calls[0].summary : calls.length ? tr("{{count}} 个插件动作", { count: calls.length }) : (j.plugins.cannot?.[0] ?? "");
  }
  const line = firstLine(j);
  if (line) return line;
  const files = filesOf(j, board);
  if (!files.length) return tr("无原文");
  if (files.length === 1) return files[0].name;
  return files.every((a) => isPicture(a.type)) ? tr("{{count}} 张图片", { count: files.length }) : tr("{{count}} 个附件", { count: files.length });
}

function status(j: AiJob, board: Board): string {
  if (j.state === "waiting") return j.tasks ? tr("等待修改") : tr("等待整理");
  if (j.state === "running") return j.plugins ? tr("正在执行") : j.tasks ? tr("正在修改") : tr("正在整理");
  if (j.state === "ready") {
    const calls = callsLeft(j);
    const failed = calls.map(failureOf).find((f) => f !== null);
    if (failed) return failed.unsure ? failed.why : tr("执行失败：{{why}}", { why: failed.why });
    if (j.plugins && j.kind === "organize") return [calls.length ? [...new Set(calls.map((c) => pluginNamed(board, c.plugin)))].join(tr("、")) : tr("插件无法处理"), firstLine(j)].filter(Boolean).join(" · ");
    const [suggested, asked] = [j.suggestions!.length, calls.length];
    if (suggested && asked) return tr("{{suggestions}}、{{calls}}，待确认", { suggestions: tr("{{count}} 条建议", { count: suggested }), calls: tr("{{count}} 个插件动作", { count: asked }) });
    if (asked) return tr("{{count}} 个插件动作，待确认", { count: asked });
    return suggested ? tr("{{count}} 条建议，待确认", { count: suggested }) : (j.plugins?.cannot?.[0] ?? tr("无需修改"));
  }
  return j.tasks ? tr("修改失败：{{error}}", { error: j.error }) : tr("整理失败：{{error}}", { error: j.error });
}

const STATE_ICONS = { waiting: Sparkles, running: LoaderCircle, failed: CircleAlert, ready: Lightbulb };

/** What can be done with a job, here and in its details. */
function useJobActions() {
  const { board } = useView();
  const commit = useCommit();
  const undo = useUndo();
  const { snack } = useFeedback();
  return {
    retry(j: AiJob, text?: string) {
      const reminders = jobReminders(board);
      commit([{ op: "ai_job.retry", id: j.id, ...(text !== undefined && text !== j.text && { text }), ...(reminders && { reminders }) }]);
    },
    remove(j: AiJob) {
      const r = commit([{ op: "ai_job.delete", id: j.id }]);
      if (r) snack({ text: tr("已删除整理请求"), action: tr("撤销"), onAction: () => undo(r.id) });
    },
    /** Adds the text as it is, its title as `asIs` has it, all of it the description when there is more,
     * with the job's files. */
    addAsIs(j: AiJob, board: Board) {
      const { title, ops } = originalTaskOps(j, board, uuidv7());
      const r = commit(ops);
      if (r) snack({ text: tr("已添加“{{title}}”", { title }), action: tr("撤销"), onAction: () => undo(r.id) });
    },
  };
}

/** Rows for `jobs`, inside a group; `path` shows each one's folder, and `within` that they are in the details of the task they
 * are to change. */
export function JobRows({ jobs, board, path, within }: { jobs: AiJob[]; board: Board; path?: boolean; within?: boolean }) {
  const actions = useJobActions();
  const [open, setOpen] = useState<AiJob | null>(null);
  // The job as it is now, or gone.
  const shown = open && board.snapshot.ai_jobs.find((j) => j.id === open.id);
  const close = () => setOpen(null);
  return (
    <>
      {jobs.map((j) => (
        <JobRow key={j.id} job={j} board={board} path={path} within={within} onOpen={() => setOpen(j)} />
      ))}
      {shown &&
        (shown.plugins && shown.kind === "organize" ? (
          <Calls job={shown} board={board} onRemove={() => actions.remove(shown)} onClose={close} />
        ) : shown.state === "ready" ? (
          <Suggestions job={shown} board={board} onRetry={() => actions.retry(shown)} onClose={close} />
        ) : (
          <JobDetails job={shown} board={board} onClose={close} />
        ))}
    </>
  );
}

function JobRow({ job: j, board, path, within, onOpen }: { job: AiJob; board: Board; path?: boolean; within?: boolean; onOpen(): void }) {
  const actions = useJobActions();
  const run = useRunCalls();
  const { asTasks } = useCallActions();
  const paths = useFolderPaths();
  const failed = j.state === "failed";
  // What is for plugins alone, but for what they can't do.
  const calls = j.kind === "organize" && j.plugins && j.state === "ready" ? callsLeft(j) : null;
  // One that may have been done is looked at first.
  const one = calls?.length === 1 && !failureOf(calls[0])?.unsure ? calls[0] : null;
  const again = one && failureOf(one) ? tr("重试") : tr("执行");
  const menu: MenuItem[] = [
    ...(one ? [{ icon: Play, label: again, onSelect: () => void run(j, [one]) }] : calls?.length ? [{ icon: Puzzle, label: tr("查看"), onSelect: onOpen }] : []),
    ...(calls && hasInstead(j) ? [{ icon: FilePlus, label: tr("改为事项"), onSelect: () => asTasks(j) }] : []),
    ...(failed ? [{ icon: RotateCw, label: tr("重试"), onSelect: () => actions.retry(j) }] : []),
    ...(failed && j.kind === "organize" && asIs(j, board) ? [{ icon: FilePlus, label: tr("按原文添加"), onSelect: () => actions.addAsIs(j, board) }] : []),
    ...(j.state === "ready" && !calls
      ? [
          { icon: Lightbulb, label: tr("查看建议"), onSelect: onOpen },
          { icon: RotateCw, label: tr("重新整理"), onSelect: () => actions.retry(j) },
        ]
      : []),
    { icon: Trash2, label: tr("删除"), danger: true, onSelect: () => actions.remove(j) },
  ];
  return (
    <ContextMenu items={menu}>
      <div className={`row job ${j.state}`} onClick={onOpen}>
        <div className="row-inner">
          <span className="job-ic">
            <Icon of={calls ? Puzzle : STATE_ICONS[j.state]} size={20} />
          </span>
          <button type="button" className="task-main">
            <span className="task-title">{within ? tr("AI 修改") : heading(j, board)}</span>
            <span className="task-meta">
              {path && paths && j.folder_id && <PathMeta board={board} folder={j.folder_id} />}
              <Fact className="job-status">{status(j, board)}</Fact>
            </span>
          </button>
          {failed && (
            <button
              type="button"
              className="text-btn"
              onClick={(e) => {
                e.stopPropagation();
                actions.retry(j);
              }}
            >
              {tr("重试")}
            </button>
          )}
          {j.state === "ready" && (
            <button
              type="button"
              className="text-btn"
              onClick={(e) => {
                if (!calls || (calls.length && !one)) return;
                e.stopPropagation();
                if (one) void run(j, [one]);
                else actions.remove(j);
              }}
            >
              {one ? again : calls && !calls.length ? tr("知道了") : tr("查看")}
            </button>
          )}
        </div>
      </div>
    </ContextMenu>
  );
}

/** The whole text, or what a tidying asks for, and how the job stands; a failed one's text can be
 * changed before retrying. */
function JobDetails({ job: j, board, onClose }: { job: AiJob; board: Board; onClose(): void }) {
  const actions = useJobActions();
  const { snack } = useFeedback();
  const { user } = useSession();
  const [text, setText] = useState(j.text);
  const failed = j.state === "failed";
  const tidy = j.kind === "tidy";
  const files = filesOf(j, board);
  const pictures = failed && !tidy && files.some((a) => isPicture(a.type));
  const online = useConnection() === "online";
  const vision = useAiVision(user.id, pictures && online);
  // With no text, the task is named after the first file.
  const named = asIs({ ...j, text: "" }, board) !== "";
  /** Does `act` with the text as it stands in the box, which may be empty when `empty` says the job's
   * files are enough: pictures the model sees, or a first file to name the task. */
  const withText = (act: (text: string) => void, empty: boolean) => () => {
    const c = checkJobText(text);
    if (!c.ok) return snack(c.error);
    if (!c.value.trim() && !empty) return snack(tidy ? tr("要求不能为空") : tr("内容不能为空"));
    act(c.value);
    onClose();
  };
  return (
    <Modal
      title={j.tasks ? tr("AI 修改") : tr("AI 整理")}
      onClose={onClose}
      footer={
        <>
          <button className="text-btn danger-text" onClick={() => (actions.remove(j), onClose())}>
            {tr("删除")}
          </button>
          {failed && (
            <>
              {!tidy && (!blank(text) || named) && (
                <button className="tonal-btn" onClick={withText((text) => actions.addAsIs({ ...j, text }, board), named)}>
                  {tr("按原文添加")}
                </button>
              )}
              <button className="filled-btn" onClick={withText((text) => actions.retry(j, text), !!j.tasks || (pictures && vision !== undefined && seesAny(files, vision)))}>
                {tr("重试")}
              </button>
            </>
          )}
        </>
      }
    >
      <p className={`job-detail-status ${j.state}`}>{status(j, board)}</p>
      <label className="field">
        {tidy ? tr("要求") : tr("原文")}
        <textarea className="job-text" value={text} readOnly={!failed} onChange={(e) => setText(e.target.value)} rows={8} />
      </label>
      {!failed && <p className="empty">{j.tasks ? tr("失败后可以改了要求再试。") : j.state === "running" ? tr("正在整理，完成后可修改。") : tidy ? tr("等待整理；整理失败后可修改要求并重试。") : tr("等待整理；整理失败后可修改原文并重试。")}</p>}
    </Modal>
  );
}
