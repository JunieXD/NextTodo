// The AI's report on the days the recap shows (docs/ui/recap.md#ai-总结): asked for in a dialog, written in the
// background like a tidying, and shown in a card above the recap until deleted.

import { CircleAlert, Copy, ImageDown, LoaderCircle, RotateCw, Sparkles } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { v7 as uuidv7 } from "uuid";
import { useLocation } from "wouter";
import type { AiJob } from "../api/types/AiJob";
import type { RecapOf } from "../api/types/RecapOf";
import { aiReady } from "../ai";
import type { Board } from "../domain/board";
import { dateOf, isoDate, isoTime, localTime } from "../domain/dates";
import { checkJobText } from "../domain/text";
import { tr } from "../i18n";
import { keptFilter, narrows, type NextFilter } from "../next-filter";
import { useCommit, useSession, useUndo } from "../session";
import { copyText } from "../ui/clipboard";
import { forUser, Modal, useFeedback } from "../ui/feedback";
import { Cut } from "../ui/fold";
import { Icon, Trash2 } from "../ui/icons";
import { isSendKey, useEnterSends } from "../ui/keys";
import { Description, inPlain } from "../ui/lazy-markdown";
import { pictureOf } from "../ui/picture";
import { saveFile } from "./attachments";
import { useShowPath } from "./detail-text";
import { settingsUrl } from "./nav";
import { PromptChips, PromptList } from "./quick-prompts";

/** The latest report asked for on the days from `from` to `to`. */
export const reportOn = (board: Board, from: string, to: string): AiJob | undefined =>
  board.snapshot.ai_jobs.filter((j) => j.recap?.from === from && j.recap.to === to).sort((a, b) => b.created_at - a.created_at)[0];

/** Asks for a report on some days, by the dialog, or opens the settings where a model is chosen till one is;
 * `panel` is the dialog. `send` asks for it again as it was asked. */
export function useAskReport(): {
  ask(of: Omit<RecapOf, "filter">, filter: NextFilter, title: string, text?: string): void;
  send(of: RecapOf, text: string): void;
  panel: ReactNode;
} {
  const { user } = useSession();
  const commit = useCommit();
  const { snack } = useFeedback();
  const [, navigate] = useLocation();
  const [asking, setAsking] = useState<{ of: RecapOf; title: string; narrowed: boolean; text: string } | null>(null);
  const ask = async (of: Omit<RecapOf, "filter">, filter: NextFilter, title: string, text = "") => {
    if (!(await aiReady(user.id))) {
      snack(tr("请先选择 AI 整理使用的模型"));
      return navigate(settingsUrl("ai"));
    }
    const narrowed = narrows(filter);
    setAsking({ of: { ...of, ...(narrowed && { filter: keptFilter(filter) }) }, title, narrowed, text });
  };
  // The one asked for before on the same days goes as this one comes (docs/ai.md#回顾总结).
  const send = (of: RecapOf, text: string) => {
    const op = { op: "ai_job.create", id: uuidv7(), kind: "recap", text, local_time: localTime(new Date()), recap: of } as const;
    if (commit([op])) snack(tr("已提交，生成后在这里查看"));
  };
  return {
    ask: (of, filter, title, text) => void ask(of, filter, title, text),
    send,
    panel: asking && (
      <ReportRequest title={asking.title} narrowed={asking.narrowed} hint={hintOf(asking.of)} initial={asking.text} onSubmit={(text) => send(asking.of, text)} onClose={() => setAsking(null)} />
    ),
  };
}

/** What a report `of` some days is of when nothing is asked of it: what was done, what is yet to be, or, where none of the
 * days have begun, their plan. */
const hintOf = ({ todo, from }: RecapOf) =>
  !todo ? tr("写要求，空着就总结分析这段时间的完成情况") : from > isoDate(new Date()) ? tr("写要求，空着就写这段时间的计划") : tr("写要求，空着就总结这段时间做完的和还要做的");

/** What the report is to say, in a box of many lines saying `hint` while empty, sent by the keys set on the device; quick
 * instructions put in what they say, and their list, in its place, changes them. */
function ReportRequest({ title, narrowed, hint, initial, onSubmit, onClose }: { title: string; narrowed: boolean; hint: string; initial: string; onSubmit(text: string): void; onClose(): void }) {
  const [text, setText] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [enterSends] = useEnterSends();
  const [error, setError] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => area.current?.setSelectionRange(initial.length, initial.length), [initial]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const c = checkJobText(text);
    if (!c.ok) return setError(c.error);
    onSubmit(c.value);
    onClose();
  };
  const form = useId();
  if (editing) return <PromptList kind="recap_prompts" onBack={() => setEditing(false)} onClose={onClose} />;
  return (
    <Modal
      title={tr("AI 总结")}
      onClose={onClose}
      focus={area}
      footer={
        <>
          <button type="button" className="text-btn" onClick={onClose}>
            {tr("取消")}
          </button>
          <button className="filled-btn" form={form}>
            {tr("生成")}
          </button>
        </>
      }
    >
      <form id={form} onSubmit={submit}>
        <p className="group-note">{narrowed ? tr("{{period}} · 按当前的筛选", { period: title }) : title}</p>
        <label className={`field${error ? " error" : ""}`}>
          {tr("要求")}
          <textarea
            ref={area}
            className="job-text"
            rows={4}
            value={text}
            placeholder={hint}
            aria-invalid={error ? true : undefined}
            onChange={(e) => (setText(e.target.value), setError(""))}
            onKeyDown={(e) => {
              if (isSendKey(e, enterSends)) {
                e.preventDefault();
                e.currentTarget.form!.requestSubmit();
              }
            }}
          />
          {error ? (
            <span className="hint error-text" role="alert">
              {error}
            </span>
          ) : (
            <span className="hint">{tr("把这段时间的事项发给模型，在后台生成")}</span>
          )}
        </label>
        <PromptChips kind="recap_prompts" box={area} onEdit={() => setEditing(true)} />
      </form>
    </Modal>
  );
}

/** Report `job` on the days the recap shows, called `title` there: being written, failed, or written, cut short till
 * unfolded, or `unfolded` once its link is opened. `onAgain` asks what to write in its place, starting with what it was
 * asked; `onRetry`, failed, asks for it again as it was. */
export function RecapReport({
  job,
  title,
  now,
  unfolded,
  onAgain,
  onRetry,
}: {
  job: AiJob;
  title: string;
  now: Date;
  unfolded: boolean;
  onAgain(text: string): void;
  onRetry(): void;
}) {
  const commit = useCommit();
  const undo = useUndo();
  const { snack } = useFeedback();
  const showPath = useShowPath();
  const card = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (unfolded) card.current!.scrollIntoView({ block: "start" });
  }, [unfolded]);
  const remove = (said: string) => {
    const r = commit([{ op: "ai_job.delete", id: job.id }]);
    if (r) snack({ text: said, action: tr("撤销"), onAction: () => undo(r.id) });
  };
  const button = (icon: typeof Copy, label: string, onClick: () => void, danger = false) => (
    <button type="button" className={`text-btn${danger ? " danger-text" : ""}`} onClick={onClick}>
      <Icon of={icon} size={16} />
      {label}
    </button>
  );
  const report = job.state === "ready" ? job.report! : null;
  const exported = async () => {
    const of = job.recap!;
    const picture = await pictureOf(words.current!, card.current!, tr("AI 总结 · {{period}}", { period: title }), "NextTodo");
    return saveFile({ id: uuidv7(), name: tr("AI 总结 {{from}} 至 {{to}}.png", { from: of.from, to: of.to }), type: "image/png" }, picture);
  };
  return (
    <div ref={card} className={`group recap-report ${job.state}`}>
      <div className="recap-report-head">
        <Icon of={job.state === "failed" ? CircleAlert : job.state === "ready" ? Sparkles : LoaderCircle} size={18} />
        <span className="recap-report-name">
          {job.state === "failed" ? tr("AI 总结失败") : job.state === "ready" ? tr("AI 总结") : tr("AI 总结 · 正在生成…")}
        </span>
        {report !== null && <span className="recap-report-at">{`${dateOf(new Date(job.updated_at), now)} ${isoTime(new Date(job.updated_at))}`}</span>}
        {(job.state === "waiting" || job.state === "running") && (
          <button type="button" className="text-btn" onClick={() => remove(tr("已取消 AI 总结"))}>
            {tr("取消")}
          </button>
        )}
      </div>
      {job.state === "failed" && <p className="recap-report-error">{job.error}</p>}
      {report !== null && (
        <Cut source={report} unfolded={unfolded}>
          <div ref={words} className="md">
            <Description source={report} onPath={showPath} />
          </div>
        </Cut>
      )}
      {(report !== null || job.state === "failed") && (
        <div className="recap-report-actions">
          {report !== null && button(Copy, tr("复制"), () => void copyText(inPlain((plain) => plain(report))).then(() => snack(tr("已复制")), () => snack(tr("复制失败"))))}
          {report !== null &&
            button(ImageDown, tr("导出图片"), () =>
              void exported().then(
                (where) => where && snack(where),
                (e: unknown) => snack(forUser(tr("导出图片"), e)),
              ),
            )}
          {report !== null ? button(RotateCw, tr("重新生成"), () => onAgain(job.text)) : button(RotateCw, tr("重试"), onRetry)}
          {button(Trash2, tr("删除"), () => remove(tr("已删除")), true)}
        </div>
      )}
    </div>
  );
}
