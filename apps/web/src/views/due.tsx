// The dialog of a task's dates and reminders (docs/ui/dialogs.md): its due date and how it repeats (repeat-rows.tsx), the
// start of its span, and when it can be done from, each with a month to pick the day in and a row for the time
// (day-time.tsx). What each change comes to is worked out in domain/dates-draft.ts.

import { type ReactNode, useState } from "react";
import type { Repeat } from "../api/types/Repeat";
import type { TaskFields } from "../domain/apply";
import { same } from "../domain/data";
import { formatDue, isoDate, momentOf, startLabel, upperFirst } from "../domain/dates";
import {
  type DatesDraft,
  type DatesTab,
  type Dated,
  MAX_AHEAD,
  backFrom,
  bound,
  datesDraft,
  dueAfter,
  dueOn,
  fieldsOf,
  freshThatDay,
  fromOn,
  hasSpan,
  problemOf,
  settable,
  settledOn,
  startBack,
  startOn,
  timingOf,
  withDue,
  withFrom,
  withFromThatDay,
  withReminders,
  withRepeat,
  withStart,
  without,
} from "../domain/dates-draft";
import { daysBefore, nextDue, plus, sameRule, usual } from "../domain/repeat";
import { ruleOf } from "../domain/repeat-draft";
import { tr } from "../i18n";
import { dueDefaults, fromDefaults, startDefaults } from "../remind-settings";
import { useView } from "../session";
import { Seg, Stepper } from "../ui/controls";
import { Modal, useFeedback } from "../ui/feedback";
import { useNow, usePicks } from "../ui/hooks";
import { Icon, Onward } from "../ui/icons";
import { Calendar, Controls, TimeRow } from "./day-time";
import { Reminders } from "./remind";
import { RepeatRows } from "./repeat-rows";
import { useQuickDays } from "./reschedule";

interface EditorProps {
  task: Dated;
  tab: DatesTab;
  prereqs: boolean;
  endedAs: string | null;
  adding?: { day?: string; time?: string };
  onSave(fields: TaskFields): void;
  onClose(): void;
}

/** The dialog setting a task's due date and how it repeats, the start of its span, when it can be done from
 * and its reminders together, open on `tab`. `task` is the task as it is, or as it is being `adding`, from an add box:
 * opened on a calendar's day and time, the due starts there. With `prereqs` the due date may count from
 * when they are done; a task `endedAs` “已完成” or “已放弃” doesn't repeat. A side not set is set by picking a day.
 * `onSave` is given what changed; adding, the due always, for the draft to keep what the dialog showed. Set anew
 * elsewhere while it is open, a repeating task done on another device and on to its next time say, it starts over from
 * what is set now, saying so: what it opened on is not written back over that. */
export function DatesEditor(props: EditorProps) {
  const [of, setOf] = useState({ task: props.task, anew: 0 });
  if (!same(settable(of.task), settable(props.task))) setOf({ task: props.task, anew: of.anew + 1 });
  return <Dates key={of.anew} {...props} anew={of.anew > 0} />;
}

/** The dialog on the dates as they are as it is drawn first; `anew`, in place of others changed elsewhere. */
function Dates(props: EditorProps & { anew: boolean }) {
  const now = useNow();
  const { board } = useView();
  // As it opened: what changes elsewhere meanwhile, to its prerequisites or its being done, is left as it is.
  const [{ task: t, tab: opened, prereqs, endedAs, adding }] = useState(props);
  const { onSave, onClose } = props;
  const [tab, setTab] = useState(opened);
  const [d, change] = useState(() => datesDraft(t, opened, adding, { due: dueDefaults(board), from: fromDefaults(board), start: startDefaults(board) }, new Date()));
  const repeatOf = (d: DatesDraft) => ruleOf(d.repeat, t.due, isoDate(now)).repeat;
  const movedOnce = useMovedOnce(t, now);
  // Said once saving is tried, until it is put right.
  const [tried, setTried] = useState(false);
  const wrong = tried && problemOf(d, repeatOf(d), tab);
  const save = async (d: DatesDraft) => {
    const repeat = repeatOf(d);
    const problem = problemOf(d, repeat, tab);
    if (problem) return (setTried(true), setTab(problem[0]));
    const due = bound(d);
    const saved = repeat && due && !adding ? await movedOnce(repeat, due) : repeat;
    if (repeat && !saved) return;
    const fields = fieldsOf(d, saved, t, !!adding);
    if (Object.keys(fields).length) onSave(fields);
    onClose();
  };
  const pickTime = usePicks(d, change);
  const reminders = <Reminders task={timingOf(d, t)} now={now} update={(f) => change((d) => withReminders(d, f))} />;
  const pane = { d, t, now, reminders, change };
  return (
    <Modal
      title={tr("日期和提醒")}
      onClose={onClose}
      head={
        <Seg<DatesTab>
          label={tr("日期")}
          items={[
            ["due", tr("截止")],
            ["from", tr("开始")],
            ["start", tr("可做", { context: "tab" })],
          ]}
          value={tab}
          onChange={setTab}
        />
      }
      footer={
        <>
          {wrong && (
            <p className="form-error" role="alert">
              {wrong[1]}
            </p>
          )}
          {(tab === "due" ? (t.due_after ?? t.due) : tab === "from" ? t.due?.from : t.start) && (
            <button className="text-btn danger-text" onClick={() => void save(without(d, tab))}>
              {tab === "due" ? tr("清除截止时间") : tab === "from" ? tr("清除开始") : tr("清除可做时间")}
            </button>
          )}
          <button className="filled-btn" onClick={() => void save(d)}>
            {adding ? tr("确定") : tr("保存")}
          </button>
        </>
      }
    >
      {props.anew && (
        <p className="group-note" role="status">
          {tr("日期已在别处修改，以下为最新设置")}
        </p>
      )}
      {tab === "due" ? (
        <DuePane
          {...pane}
          pickTime={pickTime}
          prereqs={prereqs}
          endedAs={endedAs}
          // A day most dues are set to, saved at once with whatever else the dialog has.
          onSettle={(on) => (change(dueOn(d, on)), void save(dueOn(d, on)))}
          onFrom={() => setTab("from")}
        />
      ) : tab === "from" ? (
        <FromPane {...pane} onDue={() => setTab("due")} />
      ) : (
        <StartPane {...pane} />
      )}
    </Modal>
  );
}

/** Gives the repeat to save of `t`, due on `date` by the rule `r`: the same as before, moved to another day this time
 * only, should that be asked for (docs/design/repeat.md#重复); null when not answered. */
function useMovedOnce({ due }: Dated, now: Date) {
  const { choose } = useFeedback();
  return async (r: Repeat, date: string): Promise<Repeat | null> => {
    const was = due?.repeat;
    if (!was || r.from !== "due" || !sameRule(r, was)) return r;
    if (date === due.date) return was.moved_from ? { ...r, moved_from: was.moved_from } : r;
    const from = usual(due);
    const once = from === date ? r : { ...r, moved_from: from };
    const today = isoDate(new Date());
    const [onceNext, allNext] = [nextDue(once, date, today), nextDue(r, date, today)];
    if (onceNext === allNext) return r;
    const then = (next: string | null) => (next ? tr("下一次在{{v1}}", { v1: formatDue({ date: next }, now) }) : tr("这是最后一次"));
    const chosen = await choose({
      title: tr("仅修改本次？"),
      body: tr("仅修改本次，{{v1}}；修改本次及以后，{{v2}}。", { v1: then(onceNext), v2: then(allNext) }),
      options: [tr("仅修改本次"), tr("修改本次及以后")],
    });
    return chosen === null ? null : chosen === 0 ? once : r;
  };
}

/** A side of the dialog: the dates `d` it sets of `t`, over the row of their `reminders`. */
interface PaneProps {
  d: DatesDraft;
  t: Dated;
  now: Date;
  reminders: ReactNode;
  change(f: (d: DatesDraft) => DatesDraft): void;
}

type DuePaneProps = PaneProps & { pickTime: PaneProps["change"]; prereqs: boolean; endedAs: string | null; onSettle(on: string): void; onFrom(): void };

function DuePane({ d, t, now, reminders, change, pickTime, prereqs, endedAs, onSettle, onFrom }: DuePaneProps) {
  const today = isoDate(now);
  const quickDays = useQuickDays(today);
  const { due, from, start } = d;
  const rule = ruleOf(d.repeat, t.due, today);
  // By the day only: a repeat, and the start of a span, go by it.
  const byDay = due.on && (rule.repeat !== null || hasSpan(d));
  const settled = settledOn(d, t);
  // As it can be done from a time of its day, not before it.
  const earliest = start.on && (due.after ? due.days === 0 : d.repeat.date === start.date) ? start.time || undefined : undefined;
  return (
    <>
      {(prereqs || t.due_after) && (
        <>
          <div className="due-mode">
            <Seg<"date" | "after">
              label={tr("截止方式")}
              items={[
                ["date", tr("按日期")],
                ["after", tr("前置完成后")],
              ]}
              value={due.after ? "after" : "date"}
              disabled={byDay ? ["after"] : undefined}
              onChange={(m) => change((d) => dueAfter(d, m === "after"))}
            />
          </div>
          {due.on && rule.repeat && <p className="group-note">{tr("重复的事项按日期算截止")}</p>}
        </>
      )}
      {due.after ? (
        <>
          <div className="group settings">
            <Controls name={tr("几天内")}>
              <Stepper label={tr("几天内")} min={0} max={365} value={due.days} onChange={(days) => change((d) => ({ ...d, due: { ...d.due, days } }))} />
            </Controls>
          </div>
          <p className="group-note">
            {tr("从前置全部完成之日起算，0 表示当天")}
            {settled && (
              <>
                <br />
                {tr("已定下：{{v1}}", { v1: formatDue({ date: settled }, now) })}
              </>
            )}
          </p>
        </>
      ) : (
        <>
          <div className="quick-days">
            {quickDays.map(([icon, label, on]) => (
              <button key={label} type="button" className="chip" disabled={start.on && on < start.date} onClick={() => onSettle(on)}>
                <Icon of={icon} size={16} />
                {label}
              </button>
            ))}
          </div>
          <Calendar value={due.on ? d.repeat.date : ""} min={start.on ? start.date : undefined} onChange={(on) => change((d) => dueOn(d, on))} />
        </>
      )}
      <div className="group settings">
        {due.on && <TimeRow value={due.time} extra={(t.due_after ?? t.due)?.time} min={earliest} onChange={(to) => pickTime((d) => withDue(d, to))} optional />}
        {due.on && !due.after && due.time && <FromRow d={d} t={t} now={now} elsewhere={from.on ? from.days > 0 : due.time === "00:00"} onChange={(to) => change((d) => withFromThatDay(d, to))} onFrom={onFrom} />}
        {reminders}
        {due.on && !due.after && (
          <RepeatRows draft={d.repeat} rule={rule} was={t.due?.repeat} endedAs={endedAs} onChange={(f) => change((d) => withRepeat(d, f(d.repeat), momentOf(now)))} />
        )}
      </div>
    </>
  );
}

/** Beside the time it is due, when the span starts that day; one on a day before is set, its day too, on a side of its own, which
 * `onFrom` turns to. */
function FromRow({ d, t, now, elsewhere, onChange, onFrom }: Pick<PaneProps, "d" | "t" | "now"> & { elsewhere: boolean; onChange(time: string): void; onFrom(): void }) {
  const { from } = d;
  const none = tr("不设开始");
  if (!elsewhere) return <TimeRow label={tr("开始")} value={from.on ? from.time : ""} extra={t.due?.from?.time} none={none} first={freshThatDay(d)} onChange={onChange} optional />;
  return (
    <button type="button" className="row pick" onClick={onFrom}>
      <div className="row-inner">
        {tr("开始")}
        <span className="row-value">{from.on ? formatDue({ date: plus(d.repeat.date, -from.days), ...(from.time && { time: from.time }) }, now) : none}</span>
        <Onward />
      </div>
    </button>
  );
}

function FromPane({ d, t, now, reminders, change, onDue }: PaneProps & { onDue(): void }) {
  const { due, from } = d;
  const date = bound(d);
  return (
    <>
      <p className="group-note">
        {date === null
          ? tr("从开始到截止是它的时段，日历照这段画")
          : tr("从开始到截止（{{due}}）是它的时段，日历照这段画", { due: formatDue({ date, ...(due.time && { time: due.time }) }, now) })}
      </p>
      {date === null ? (
        <div className="cal-off">
          <div inert>
            <Calendar value="" onChange={() => {}} />
          </div>
          {due.on ? (
            <p>{tr("前置完成后截止的不能设开始")}</p>
          ) : (
            <button className="tonal-btn" onClick={onDue}>
              {tr("先设截止")}
            </button>
          )}
        </div>
      ) : (
        <Calendar value={from.on ? plus(date, -from.days) : ""} onChange={(on) => change((d) => fromOn(d, on))} />
      )}
      <div className="group settings">
        {hasSpan(d) && due.time && <TimeRow value={from.time} extra={t.due?.from?.time} onChange={(to) => change((d) => withFrom(d, to))} />}
        {reminders}
      </div>
    </>
  );
}

function StartPane({ d, t, now, reminders, change }: PaneProps) {
  const { due, start } = d;
  const date = bound(d);
  const back = backFrom(d);
  // On the day of the due date, not after its time.
  const latest = due.on && (due.after ? due.days === 0 : start.date === d.repeat.date) ? due.time || undefined : undefined;
  return (
    <>
      <p className="group-note">{tr("可做时间之前不在“接下来”中显示")}</p>
      {date !== null && (
        <div className="due-mode">
          <Seg<"date" | "before">
            label={tr("可做方式")}
            items={[
              ["date", tr("按日期")],
              ["before", tr("截止前")],
            ]}
            value={back !== null ? "before" : "date"}
            onChange={(m) => change((d) => startBack(d, date, m === "before"))}
          />
        </div>
      )}
      {back === null ? (
        <Calendar value={start.on ? start.date : ""} max={date ?? undefined} onChange={(on) => change((d) => startOn(d, on))} />
      ) : (
        <>
          <div className="group settings">
            <Controls name={tr("提前几天")}>
              <Stepper label={tr("提前几天")} min={0} max={MAX_AHEAD} value={daysBefore(start.date, back)} onChange={(n) => change((d) => ({ ...d, start: { ...d.start, date: plus(back, -n) } }))} />
            </Controls>
          </div>
          <p className="group-note">{start.date === back ? tr("截止当天起可做") : upperFirst(startLabel(start.date, undefined, now))}</p>
        </>
      )}
      <div className="group settings">
        {start.on && <TimeRow value={start.time} extra={t.start_time} max={latest} onChange={(to) => change((d) => withStart(d, to))} optional />}
        {reminders}
      </div>
    </>
  );
}
