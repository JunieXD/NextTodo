// The recap view of “已完成” (docs/ui/recap.md): what was done over some days, what of them is overdue and what is yet to be
// done.

import { ChevronLeft, ChevronRight, Copy, Sparkles } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { useLocation, useSearchParams } from "wouter";
import type { AiJobId } from "../api/types/AiJobId";
import type { Task } from "../api/types/Task";
import { type Board, nowOf } from "../domain/board";
import { dateOf, day, daysOf, isoDate, monthTitle, weekdayName, yearTitle } from "../domain/dates";
import { type Period, type Planned, type Recap, type Recapped, periodOf, planned, recap } from "../domain/recap";
import { tr } from "../i18n";
import { useKept } from "../kept";
import { passes, setShown, useFilter, useShown } from "../next-filter";
import { useBuiltIn, useView, useWeekStart } from "../session";
import { copyText } from "../ui/clipboard";
import { Seg } from "../ui/controls";
import { Tip, useFeedback } from "../ui/feedback";
import { Cut, GroupTitle } from "../ui/fold";
import { Icon } from "../ui/icons";
import { Description, type Plain, inPlain } from "../ui/lazy-markdown";
import { useTaskActions } from "./actions";
import { useOpenAttachment } from "./attachments";
import { useDoneView } from "./done-view";
import { useShowPath } from "./detail-text";
import { FilterButton } from "./filter";
import { DatePicker } from "./pickers";
import { RecapReport, reportOn, useAskReport } from "./recap-report";
import { Occurrence } from "./rows";

type Kind = Period | "custom";

/** What the arrows say, going a period back or on. */
const TURNS: Record<Period, [string, string]> = {
  day: [tr("前一天"), tr("后一天")],
  week: [tr("上一周"), tr("下一周")],
  month: [tr("上个月"), tr("下个月")],
  quarter: [tr("上一季度"), tr("下一季度")],
  year: [tr("上一年"), tr("下一年")],
};

const PERIODS: Period[] = ["day", "week", "month", "quarter", "year"];

const KINDS: [Kind, string][] = [
  ["day", tr("日")],
  ["week", tr("周")],
  ["month", tr("月")],
  ["quarter", tr("季")],
  ["year", tr("年")],
  ["custom", tr("自定义")],
];

/** How the days from `from` to `to` are called, as a period of `kind`: a name, or the two ends of the days. */
function titleOf(kind: Kind, { from, to }: { from: string; to: string }, now: Date): string | [string, string] {
  const d = day(from);
  switch (kind) {
    case "day":
      return tr("{{date}} {{weekday}}", { date: dateOf(d, now), weekday: weekdayName(d) });
    case "month":
      return monthTitle(d.getFullYear(), d.getMonth());
    case "quarter":
      return tr("{{year}}年第{{n}}季度", { year: d.getFullYear(), n: Math.floor(d.getMonth() / 3) + 1 });
    case "year":
      return yearTitle(d.getFullYear());
    case "week":
      return daysOf(d, day(to), now);
    default:
      return [dateOf(d, now), dateOf(day(to), now)];
  }
}

/** Those of `list` in one folder together, in its order, which is by folder. */
function byFolder<T extends { task: Task }>(list: T[]): T[][] {
  const groups: T[][] = [];
  for (const x of list) {
    const last = groups[groups.length - 1];
    if (last?.[0].task.folder_id === x.task.folder_id) last.push(x);
    else groups.push([x]);
  }
  return groups;
}

/** When `p` is first due over the days, with the time, if any. */
const dueOf = (p: Planned, now: Date) => [dateOf(day(p.first), now), p.task.due!.time].filter(Boolean).join(" ");

/** The recap as text to paste into a report: done by folder, how many times for those done more than once;
 * then what is overdue; then what is yet to be done, by folder, `plan` where that is all there can be; each with its
 * description under it, made `plain`, but for none. */
function recapText(board: Board, title: string, r: Recap, todo: Planned[], plan: boolean, plain: Plain | null, now: Date): string {
  const lines = [plan ? tr("计划：{{period}}", { period: title }) : tr("回顾：{{period}}", { period: title })];
  const under = (t: Task) => (plain ? plain(t.description).split("\n").filter((l) => l.trim()).map((l) => `  ${l}`) : []);
  const times = ({ task: { title }, count }: { task: Task; count: number }) => tr("- {{title}}（{{count}} 次）", { title, count });
  if (r.done.length) {
    lines.push("", tr("完成 {{count}} 项", { count: r.done.length }));
    for (const list of byFolder(r.done)) {
      lines.push(board.place(list[0].task.folder_id));
      for (const d of list) lines.push(d.count > 1 ? times(d) : `- ${d.task.title}`, ...under(d.task));
    }
  }
  if (r.overdue.length) {
    lines.push("", tr("已逾期 {{count}} 项", { count: r.overdue.length }));
    for (const t of r.overdue) lines.push(tr("- {{title}}（截止 {{date}}）", { title: t.title, date: dateOf(day(t.due!.date), now) }), ...under(t));
  }
  if (todo.length) {
    lines.push("", tr("待办 {{count}} 项", { count: todo.length }));
    for (const list of byFolder(todo)) {
      lines.push(board.place(list[0].task.folder_id));
      for (const p of list) lines.push(p.count > 1 ? times(p) : tr("- {{title}}（截止 {{date}}）", { title: p.task.title, date: dueOf(p, now) }), ...under(p.task));
    }
  }
  return lines.join("\n");
}

export function RecapBody({ now }: { now: Date }) {
  const { board } = useView();
  const weekStart = useWeekStart();
  const actions = useTaskActions();
  const { snack } = useFeedback();
  const [kept, keepKind] = useKept("nexttodo.recapPeriod");
  const keptKind = (KINDS.find(([k]) => k === kept)?.[0] ?? "week") as Kind;
  // A day of the period shown: today's till it is turned from.
  const [turned, setTurned] = useState<string | null>(null);
  // The page's minute, which the board may not have caught up with yet.
  const at = nowOf(now);
  const today = at.today;
  const [custom, setCustom] = useState(() => ({ from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: today }));
  // A report's link: its days shown, by the period they make if any, and it unfolded; followed once the report is
  // here written or failed, as it was when the link was made, which a copy of the board from before may not have yet.
  const [, keepView] = useDoneView();
  const [location, navigate] = useLocation();
  const linked = useSearchParams()[0].get("report");
  const [followed, setFollowed] = useState<{ id: string; kind: Kind } | null>(null);
  const of = linked === null ? undefined : board.snapshot.ai_jobs.find((j) => j.id === linked && (j.state === "ready" || j.state === "failed"))?.recap;
  // Followed till the link is taken off the address, to be followed again when it comes back.
  if (!linked && followed) setFollowed(null);
  if (linked && of && followed?.id !== linked) {
    const k = [keptKind, ...PERIODS].find((k) => k !== "custom" && periodOf(k, of.from, weekStart).from === of.from && periodOf(k, of.from, weekStart).to === of.to) ?? "custom";
    if (k !== "custom") setTurned(of.from);
    else setCustom({ from: of.from, to: of.to });
    setFollowed({ id: linked, kind: k });
  }
  const unfolded = followed && (followed.id as AiJobId);
  const left = useEffectEvent((to: Kind) => {
    keepKind(to);
    keepView("recap");
    navigate(location, { replace: true });
  });
  useEffect(() => {
    if (followed) left(followed.kind);
  }, [followed]);
  // The period a link being followed shows, kept as it is left.
  const kind = followed?.kind ?? keptKind;
  const [picking, setPicking] = useState<"from" | "to" | null>(null);
  const filter = useFilter(board, "recap");
  const listing = useShown(board.me, "todo");
  const described = useShown(board.me, "descriptions");
  const showPath = useShowPath();
  const attachment = useOpenAttachment();
  const span = kind === "custom" ? custom : periodOf(kind, turned ?? today, weekStart);
  const keep = (t: Task) => passes(board, filter, t);
  const got = recap(board, span.from, span.to, (ms) => isoDate(new Date(ms)), keep, at);
  const ahead = planned(board, span.from, span.to, keep, at);
  const todo = listing ? ahead : [];
  // Of days still to come there is nothing to look back on.
  const plan = listing && span.from > today;
  const ai = useBuiltIn("ai");
  const asker = useAskReport();
  const asked = { ...span, ...(listing && { todo: true }) };
  const job = reportOn(board, span.from, span.to);
  const title = titleOf(kind, span, now);
  const named = typeof title === "string" ? title : title.join(" – ");
  const pick = (which: "from" | "to", d: string) => {
    setPicking(null);
    // Two days the wrong way round are taken the right way.
    setCustom((c) => {
      const to = { ...c, [which]: d };
      return to.from <= to.to ? to : { from: to.to, to: to.from };
    });
  };
  const copy = () => copyText(inPlain((plain) => recapText(board, named, got, todo, plan, described ? plain : null, now))).then(() => snack(tr("已复制")), () => snack(tr("复制失败")));
  const row = (t: Task, meta: string, done: boolean, path = !done) => (
    <Fragment key={t.id}>
      <Occurrence task={t} done={done} path={path} meta={meta} onOpen={() => actions.open(t)} />
      {described && t.description.trim() && (
        <div className="recap-note">
          <Cut source={t.description}>
            <div className="md">
              <Description source={t.description} attachments={board.attachments(t.id)} onAttachment={(a) => void attachment.open(a, t.id)} onPath={showPath} />
            </div>
          </Cut>
        </div>
      )}
    </Fragment>
  );
  const part = (name: string, count: number, look = "") => <GroupTitle className={`recap-part${look}`} label={name} count={tr("{{count}} 项", { count })} />;
  const folders = <T extends { task: Task }>(list: T[], item: (x: T) => ReactNode) =>
    byFolder(list).map((group) => {
      const folder = group[0].task.folder_id;
      return (
        <section key={folder ?? "root"}>
          <GroupTitle as="h3" label={board.place(folder)} count={tr("{{count}} 项", { count: group.length })} />
          <div className="group">{group.map(item)}</div>
        </section>
      );
    });
  const doneRow = (d: Recapped) => row(d.task, d.count > 1 ? tr("{{count}} 次", { count: d.count }) : kind === "day" ? "" : dateOf(day(d.last), now), true);
  const todoRow = (p: Planned) => row(p.task, p.count > 1 ? tr("{{count}} 次", { count: p.count }) : tr("截止 {{date}}", { date: dueOf(p, now) }), false, false);
  return (
    <div className="recap">
      <Seg
        label={tr("时间段")}
        items={KINDS}
        value={kind}
        onChange={(k) => {
          keepKind(k);
          setTurned(null);
        }}
      />
      <div className="cal-bar">
        {kind === "custom" ? (
          <span className="recap-days">
            <button type="button" className="text-btn" onClick={() => setPicking("from")}>
              {dateOf(day(custom.from), now)}
            </button>
            {" – "}
            <button type="button" className="text-btn" onClick={() => setPicking("to")}>
              {dateOf(day(custom.to), now)}
            </button>
          </span>
        ) : (
          <span aria-live="polite" aria-atomic="true" className="recap-title">
            {typeof title === "string" ? title : [<span key="from">{title[0]}</span>, "\u00a0– ", <span key="to">{title[1]}</span>]}
          </span>
        )}
        <div className="cal-tools">
          {kind !== "custom" && (
            <button type="button" className="text-btn go-today" disabled={span.from <= today && today <= span.to} onClick={() => setTurned(null)}>
              {tr("今天")}
            </button>
          )}
          <FilterButton page="recap" bare small />
          <Tip label={tr("复制为文字")}>
            <button type="button" className="icon-btn sm" onClick={() => void copy()}>
              <Icon of={Copy} size={18} />
            </button>
          </Tip>
          {ai && (
            <Tip label={tr("AI 总结")}>
              <button type="button" className="icon-btn sm" onClick={() => asker.ask(asked, filter, named)}>
                <Icon of={Sparkles} size={18} />
              </button>
            </Tip>
          )}
          {kind !== "custom" && (
            <>
              <Tip label={TURNS[kind][0]}>
                <button type="button" className="icon-btn sm turn" onClick={() => setTurned(periodOf(kind, turned ?? today, weekStart, -1).from)}>
                  <Icon of={ChevronLeft} size={18} />
                </button>
              </Tip>
              <Tip label={TURNS[kind][1]}>
                <button type="button" className="icon-btn sm turn" onClick={() => setTurned(periodOf(kind, turned ?? today, weekStart, 1).from)}>
                  <Icon of={ChevronRight} size={18} />
                </button>
              </Tip>
            </>
          )}
        </div>
      </div>
      {job && (
        <RecapReport
          key={job.id}
          job={job}
          title={named}
          now={now}
          unfolded={unfolded === job.id}
          onAgain={(text) => asker.ask(asked, filter, named, text)}
          onRetry={() => asker.send(job.recap!, job.text)}
        />
      )}
      {asker.panel}
      {!got.done.length && !got.overdue.length && !todo.length ? (
        <div className="empty">
          <p>{listing ? tr("这段时间没有完成的事项，也没有待办。") : tr("这段时间没有完成的事项。")}</p>
          {ahead.length > 0 && (
            <button type="button" className="text-btn" onClick={() => setShown(board.me, "todo", true)}>
              {tr("显示 {{count}} 项待办", { count: ahead.length })}
            </button>
          )}
        </div>
      ) : (
        got.done.length > 0 && part(tr("完成"), got.done.length)
      )}
      {folders(got.done, doneRow)}
      {got.overdue.length > 0 && (
        <>
          {part(tr("已逾期"), got.overdue.length, " overdue")}
          <div className="group">{got.overdue.map((t) => row(t, tr("截止 {{date}}", { date: dateOf(day(t.due!.date), now) }), false))}</div>
        </>
      )}
      {todo.length > 0 && (
        <>
          {part(tr("待办"), todo.length)}
          {folders(todo, todoRow)}
        </>
      )}
      {attachment.viewer}
      {picking && <DatePicker title={picking === "from" ? tr("开始日期") : tr("结束日期")} value={custom[picking]} onClose={() => setPicking(null)} onPick={(d) => pick(picking, d)} />}
    </div>
  );
}
