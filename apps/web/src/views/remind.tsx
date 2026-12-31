// A task's reminders in its detail (docs/ui/dialogs.md): the row saying them all, its menu ticking them by
// what they go by, and the dialog adding one not on it; the rows choosing those of several tasks at once (docs/ui/batch.md)
// and the default ones in the settings; and the rows choosing one.

import { Bell } from "../ui/icons";
import { type ReactNode, useState } from "react";
import type { Remind } from "../api/types/Remind";
import type { RemindAt } from "../api/types/RemindAt";
import type { RemindBefore } from "../api/types/RemindBefore";
import type { RemindOn } from "../api/types/RemindOn";
import type { Task } from "../api/types/Task";
import {
  DAY_REMINDERS,
  MAX_REMIND,
  MAX_REMINDERS,
  MAX_REMIND_DAYS,
  REMINDERS,
  REMIND_UNITS,
  type RemindUnit,
  inOrder,
  isoDate,
  remindAtLabel,
  remindAtTime,
  remindLabel,
  remindersLabel,
  fromRemindLabel,
  startInOrder,
  startRemindLabel,
  timesInOrder,
} from "../domain/dates";
import type { TaskFields } from "../domain/apply";
import { type Picked, type RemindBy, type Timing, type Together, alike, pickFields, pickedOf, remindable, reminderLabels } from "../domain/reminders";
import { MultiSelect, Seg, Select, Stepper } from "../ui/controls";
import { Modal, useFeedback } from "../ui/feedback";
import { Calendar, Controls, TimeRow } from "./day-time";
import { tr } from "../i18n";

/** A reminder added, by what it goes by. */
type Added = { by: RemindBy; r: Remind } | { by: "at"; r: RemindAt };

/** The units of a reminder `n` of them ahead. */
const aheadUnits = (n: number) => (["minute", "hour", "day"] as const).map((u): [RemindUnit, string] => [u, REMIND_UNITS[u].name(n)]);
const LATER = "later";
const remindKey = (r: Remind) => ("before" in r ? `${r.before}` : `${r.days} ${r.time}`);
const atKey = (r: RemindAt) => `at ${r.date} ${r.time}`;

/** A task's reminders, of all kinds, ticked in their menu and saved at once by `update`: a row, or the
 * chip of them in the details, whose menu `chip.open` holds (`MultiSelect`); without any, the chip shows
 * only while that is open. */
/** `text`, what the chip says, as the reminders are by default; `later`, when the user is reminded once more, put off or
 * asked for, ticked too, which unticking calls off. */
export function Reminders({
  task: t,
  now,
  update,
  text,
  chip,
  later,
}: {
  task: Timing;
  now: Date;
  update(fields: TaskFields): void;
  text?: string;
  chip?: { open: boolean; onOpenChange(open: boolean): void };
  later?: { when: string; onCancel(): void };
}) {
  const { snack } = useFeedback();
  const [adding, setAdding] = useState(false);
  const timing = t.due_after ?? t.due;
  const span = t.due?.from;
  const have = pickedOf(t);
  // Those by a due date, a start or when it can be done from that the menu offers, with those it has, from
  // the time back.
  const offered = (time: string | undefined, its: Remind[]) => inOrder([...(time ? REMINDERS.map((before) => ({ before })) : DAY_REMINDERS), ...its], time).reverse();
  const due = (timing ? offered(timing.time, have.due) : []).map((r) => ({ value: `due ${remindKey(r)}`, text: remindLabel(r), r }));
  const from = (span ? offered(span.time, have.from) : []).map((r) => ({ value: `from ${remindKey(r)}`, text: fromRemindLabel(r), r }));
  const start = (t.start ? offered(t.start_time, have.start) : []).map((r) => ({ value: `start ${remindKey(r)}`, text: startRemindLabel(r), r }));
  const at = have.at.map((r) => ({ value: atKey(r), text: remindAtLabel(r, now), r, ...(remindAtTime(r) < now && { note: tr("已过") }) }));
  const groups = [
    ...(later ? [{ label: tr("稍后提醒"), options: [{ value: LATER, text: later.when }] }] : []),
    ...firstShown([...(timing ? [{ by: "due" as const, options: due }] : []), ...(span ? [{ by: "from" as const, options: from }] : []), ...(t.start ? [{ by: "start" as const, options: start }] : [])]),
    ...(at.length ? [{ label: tr("指定时间"), options: at }] : []),
  ];
  const save = (to: Picked) => {
    if (to.due.length + to.from.length + to.start.length + to.at.length > MAX_REMINDERS) return snack(tr("提醒最多 {{MAX_REMINDERS}} 个", { MAX_REMINDERS }));
    const fields = pickFields(t, to);
    if (Object.keys(fields).length) update(fields);
  };
  const pick = (values: string[]) => {
    if (later && !values.includes(LATER)) later.onCancel();
    const of = <R,>(options: { value: string; r: R }[]) => options.filter((o) => values.includes(o.value)).map((o) => o.r);
    save({ due: inOrder(of(due), timing?.time), from: inOrder(of(from), span?.time), start: startInOrder(of(start)), at: of(at) });
  };
  const add = (a: Added) =>
    save(
      a.by === "at"
        ? { ...have, at: timesInOrder([...have.at, a.r]) }
        : a.by === "start"
          ? { ...have, start: startInOrder([...have.start, a.r]) }
          : a.by === "from"
            ? { ...have, from: inOrder([...have.from, a.r], span?.time) }
            : { ...have, due: inOrder([...have.due, a.r], timing?.time) },
    );
  const value = [
    ...(later ? [LATER] : []),
    ...have.due.map((r) => `due ${remindKey(r)}`),
    ...have.from.map((r) => `from ${remindKey(r)}`),
    ...have.start.map((r) => `start ${remindKey(r)}`),
    ...have.at.map(atKey),
  ];
  return (
    <>
      {/* A chip only with some, or while its menu is open; the dialog adding one stays when it closes. */}
      {(!chip || chip.open || value.length > 0) && (
        <MultiSelect
          label={tr("提醒")}
          chip={chip && { icon: Bell, ...chip }}
          text={text ?? remindersLabel(reminderLabels(t, now))}
          groups={groups}
          value={value}
          onChange={pick}
          none={tr("不提醒")}
          more={[tr("自定义…"), () => setAdding(true)]}
        />
      )}
      {adding && (
        <CustomReminder
          kinds={[
            ...(timing ? [{ by: "due" as const, timed: !!timing.time }] : []),
            ...(span ? [{ by: "from" as const, timed: !!span.time }] : []),
            ...(t.start ? [{ by: "start" as const, timed: !!t.start_time }] : []),
          ]}
          now={now}
          onAdd={add}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
}

const NAMES = { due: tr("截止时间"), from: tr("开始"), start: tr("可做时间"), at: tr("指定时间") };

/** The menu's lists of reminders by a due date, a start or when it can be done from: the first there is on it, the others, as long, each
 * on a page of its own. */
const firstShown = <O,>(lists: ({ by: RemindBy } & O)[]) => lists.map(({ by, ...list }, i) => (i ? { ...list, page: PAGES[by] } : { ...list, label: GROUPS[by] }));
const GROUPS = { due: tr("截止"), from: tr("开始"), start: tr("可做时间") };
const PAGES = { due: tr("按截止时间"), from: tr("按开始时间"), start: tr("按可做时间") };

/** “自定义提醒”: one reminder by what the task has of `kinds`, with a time or not, or at a time of its own. */
function CustomReminder({
  kinds,
  now,
  onAdd,
  onClose,
}: {
  kinds: { by: Exclude<Added["by"], "at">; timed: boolean }[];
  now: Date;
  onAdd(added: Added): void;
  onClose(): void;
}) {
  const [by, setBy] = useState<Added["by"]>(kinds[0]?.by ?? "at");
  const [byDay, setByDay] = useState(false);
  const [beforeRows, before] = useRemindBefore();
  const [onDayRows, onDay] = useRemindOn();
  const own = useRemindAt(now, { date: isoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)), time: "09:00" });
  const timed = kinds.find((k) => k.by === by)?.timed ?? false;
  const ahead = timed && !byDay;
  const add = () => {
    if (by === "at" && own.refuses()) return;
    onAdd(by === "at" ? { by, r: own.at } : { by, r: ahead ? before : onDay });
    onClose();
  };
  return (
    <Modal
      title={tr("自定义提醒")}
      onClose={onClose}
      footer={
        <>
          {by === "at" && own.error}
          <button className="text-btn" onClick={onClose}>
            {tr("取消")}
          </button>
          <button className="filled-btn" onClick={add}>
            {tr("添加")}
          </button>
        </>
      }
    >
      {kinds.length > 0 && (
        <div className="due-mode">
          <Seg<Added["by"]> label={tr("参照时间")} items={[...kinds.map((k): [Added["by"], string] => [k.by, NAMES[k.by]]), ["at", NAMES.at]]} value={by} onChange={setBy} />
        </div>
      )}
      {by === "at" ? (
        own.rows
      ) : (
        <>
          {timed && (
            <div className="due-mode">
              <Seg<"ahead" | "day">
                label={tr("提醒方式")}
                items={[
                  ["ahead", tr("提前多久")],
                  ["day", tr("按日子")],
                ]}
                value={byDay ? "day" : "ahead"}
                onChange={(k) => setByDay(k === "day")}
              />
            </div>
          )}
          <div className="group settings">{ahead ? beforeRows : onDayRows}</div>
        </>
      )}
    </Modal>
  );
}

/** What reminders go by, but for those at a time of their own, and the way one by it is written. */
const KINDS = [
  { by: "due", label: remindLabel },
  { by: "from", label: fromRemindLabel },
  { by: "start", label: startRemindLabel },
] as const;

/** A row choosing the reminders of more tasks than one, by what is at a time in them or by what is on a day alone: the menu of
 * `presets` and of those they `have`, by each of `KINDS` there, `null` where not all have the same; ordered as for one at `time`.
 * “自定义…” opens a dialog of which it goes by and the rows of `custom`, adding its reminder. `onChange` is told of the kinds changed. */
export function RemindPick<R extends Remind>(p: {
  label: string;
  presets: R[];
  have: Partial<Record<RemindBy, R[] | null>>;
  time: string | undefined;
  onChange(to: Partial<Record<RemindBy, R[]>>): void;
  custom: [ReactNode, R];
}) {
  const kinds = KINDS.filter((k) => p.have[k.by] !== undefined);
  const [adding, setAdding] = useState(false);
  const [by, setBy] = useState<RemindBy>(kinds[0].by);
  const { snack } = useFeedback();
  const have = (b: RemindBy) => inOrder(p.have[b] ?? [], p.time);
  // A task given a due date, a start or when it can be done from gets them all, and can't be saved with more.
  const set = (to: Partial<Record<RemindBy, R[]>>) =>
    kinds.reduce((n, k) => n + (to[k.by] ?? have(k.by)).length, 0) > MAX_REMINDERS ? snack(tr("提醒最多 {{MAX_REMINDERS}} 个", { MAX_REMINDERS })) : p.onChange(to);
  // From the time back.
  const listed = (b: RemindBy) => inOrder([...p.presets, ...have(b)], p.time).reverse();
  const key = (b: RemindBy, r: Remind) => `${b} ${JSON.stringify(r)}`;
  const pick = (keys: string[]) => {
    const to = kinds.map((k) => [k.by, inOrder(listed(k.by).filter((r) => keys.includes(key(k.by, r))), p.time)] as const);
    // None at all is none of each kind, of one not all the same too.
    set(Object.fromEntries(to.filter(([b, now]) => !keys.length || JSON.stringify(now) !== JSON.stringify(have(b)))));
  };
  const mixed = kinds.some((k) => p.have[k.by] === null);
  return (
    <>
      <MultiSelect
        label={p.label}
        text={mixed ? tr("各不相同") : remindersLabel(kinds.flatMap((k) => have(k.by).map(k.label)))}
        groups={firstShown(kinds.map((k) => ({ by: k.by, mixed: p.have[k.by] === null, options: listed(k.by).map((r) => ({ value: key(k.by, r), text: k.label(r) })) })))}
        value={kinds.flatMap((k) => have(k.by).map((r) => key(k.by, r)))}
        onChange={pick}
        none={tr("不提醒")}
        more={[tr("自定义…"), () => setAdding(true)]}
      />
      {adding && (
        <Modal
          title={tr("自定义提醒")}
          onClose={() => setAdding(false)}
          footer={
            <>
              <button className="text-btn" onClick={() => setAdding(false)}>
                {tr("取消")}
              </button>
              <button className="filled-btn" onClick={() => (set({ [by]: inOrder([...have(by), p.custom[1]], p.time) }), setAdding(false))}>
                {tr("添加")}
              </button>
            </>
          }
        >
          {kinds.length > 1 && (
            <div className="due-mode">
              <Seg<RemindBy> label={tr("参照时间")} items={kinds.map((k): [RemindBy, string] => [k.by, NAMES[k.by]])} value={by} onChange={setBy} />
            </div>
          )}
          <div className="group settings">{p.custom[0]}</div>
        </Modal>
      )}
    </>
  );
}

/** Sets the reminders of `tasks` at once (docs/ui/batch.md), those with a time and those on a day alone in a row each. */
export function RemindTogether({ tasks, onDone, onClose }: { tasks: Task[]; onDone(to: Together): void; onClose(): void }) {
  const [to, setTo] = useState<Together>({ timed: {}, dated: {} });
  const before = useRemindBefore();
  const on = useRemindOn();
  const [timed, dated] = [remindable(tasks, true).length, remindable(tasks, false).length];
  return (
    <Modal
      title={tr("提醒")}
      onClose={onClose}
      footer={
        <>
          <button className="text-btn" onClick={onClose}>
            {tr("取消")}
          </button>
          <button className="filled-btn" onClick={() => (onDone(to), onClose())}>
            {tr("确定")}
          </button>
        </>
      }
    >
      <div className="group settings">
        {timed > 0 && (
          <RemindPick
            label={tr("有时间的 {{count}} 项", { count: timed })}
            presets={REMINDERS.map((before) => ({ before }))}
            have={{ ...alike(tasks, true), ...to.timed }}
            time="00:00"
            onChange={(changed) => setTo({ ...to, timed: { ...to.timed, ...changed } })}
            custom={before}
          />
        )}
        {dated > 0 && (
          <RemindPick
            label={tr("仅有日期的 {{count}} 项", { count: dated })}
            presets={DAY_REMINDERS}
            have={{ ...alike(tasks, false), ...to.dated }}
            time={undefined}
            onChange={(changed) => setTo({ ...to, dated: { ...to.dated, ...changed } })}
            custom={on}
          />
        )}
      </div>
    </Modal>
  );
}

/** The month and the row choosing a day and a time, `first` to begin with, and that reminder. One that has passed, by the
 * clock then, it `refuses` when picked, saying so by `error` until another is chosen. */
export function useRemindAt(now: Date, first: RemindAt): { rows: ReactNode; at: RemindAt; refuses(): boolean; error: ReactNode } {
  const [date, setDate] = useState(first.date);
  const [time, setTime] = useState(first.time);
  const [past, setPast] = useState<string | null>(null);
  const chosen = `${date} ${time}`;
  return {
    rows: (
      <>
        <Calendar value={date} min={isoDate(now)} onChange={setDate} />
        <div className="group settings">
          <TimeRow label={tr("时间")} value={time} onChange={setTime} />
        </div>
      </>
    ),
    at: { date, time },
    refuses() {
      const passed = remindAtTime({ date, time }) < new Date();
      if (passed) setPast(chosen);
      return passed;
    },
    error: past === chosen && (
      <p className="form-error" role="alert">
        {tr("该时间已过")}
      </p>
    ),
  };
}

/** The rows choosing a reminder so far ahead of the time, and that reminder. */
export function useRemindBefore(): [ReactNode, RemindBefore] {
  const [ahead, setAhead] = useState<[number, RemindUnit]>([10, "minute"]);
  const rows = (
    <Controls name={tr("提前")}>
      <Stepper label={tr("提前多少")} min={1} value={ahead[0]} max={MAX_REMIND / REMIND_UNITS[ahead[1]].minutes} onChange={(n) => setAhead([n, ahead[1]])} />
      <Select<RemindUnit>
        label={tr("提前的单位")}
        look="text"
        items={aheadUnits(ahead[0])}
        value={ahead[1]}
        onChange={(u) => setAhead([Math.min(ahead[0], MAX_REMIND / REMIND_UNITS[u].minutes), u])}
      />
    </Controls>
  );
  return [rows, { before: ahead[0] * REMIND_UNITS[ahead[1]].minutes }];
}

/** The rows choosing a reminder on the day, or days before it, at a time, and that reminder. */
export function useRemindOn(): [ReactNode, RemindOn] {
  const [onDay, setOnDay] = useState<[number, string]>([1, "09:00"]);
  const rows = (
    <>
      <Controls name={tr("提前几天")}>
        <Stepper label={tr("提前几天")} min={0} value={onDay[0]} max={MAX_REMIND_DAYS} onChange={(n) => setOnDay([n, onDay[1]])} />
      </Controls>
      <TimeRow label={tr("时间")} value={onDay[1]} onChange={(t) => setOnDay([onDay[0], t])} />
    </>
  );
  return [rows, { days: onDay[0], time: onDay[1] }];
}
