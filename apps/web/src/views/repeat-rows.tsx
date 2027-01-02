// How a task repeats, in the dialog of its dates (due.tsx): a row with the menu of repeats, and under it what the rule
// picked has to set.

import { Popover } from "radix-ui";
import { useContext, useRef, useState } from "react";
import type { Repeat } from "../api/types/Repeat";
import type { RepeatFrom } from "../api/types/RepeatFrom";
import { formatDue, isoDate, nthWeekdayCircle, nthWeekdayLong, upperFirst } from "../domain/dates";
import { regionName } from "../domain/holidays";
import { dayName, lunarText } from "../domain/lunar";
import { monthDays } from "../domain/repeat";
import { MIN_MINUTES, type RepeatDraft, type RepeatMenu, type Rule, clockOf, byEvery, byMenu, byUnit, inTurns, onDays, onMonthday, onNth, onShift, presets } from "../domain/repeat-draft";
import { tr } from "../i18n";
import { useBuiltIn } from "../session";
import { useBack } from "../ui/back";
import { Seg, Select, Stepper, Switch } from "../ui/controls";
import { RootContext, SafeAreaContext } from "../ui/feedback";
import { unlessTaken } from "../ui/focus";
import { Fold, RowFold } from "../ui/fold";
import { useNow, usePicks } from "../ui/hooks";
import { UpDown } from "../ui/icons";
import { useReveal } from "../ui/reveal";
import { Calendar, Controls } from "./day-time";
import { useMarkedRegion } from "./daynote";

/** The units of a repeat every `n` of them. */
const units = (n: number): [RepeatDraft["unit"], string][] => [
  ["minute", tr("分钟", { count: n })],
  ["hour", tr("小时", { count: n })],
  ["day", tr("天", { count: n })],
  ["week", tr("周", { count: n })],
  ["month", tr("个月", { count: n })],
  ["year", tr("年", { count: n })],
];

interface RowsProps {
  draft: RepeatDraft;
  /** What `draft` comes to. */
  rule: Rule;
  onChange(f: (d: RepeatDraft) => RepeatDraft): void;
}

/** The rows of `draft`, of a task that repeats as `was`; one `endedAs` “已完成” or “已放弃” doesn't. */
export function RepeatRows({ draft: d, rule, was, endedAs, onChange }: RowsProps & { was: Repeat | undefined; endedAs: string | null }) {
  // From the repeat's row, just above its settings.
  const [settings, reveal] = useReveal<HTMLDivElement>((fold) => fold.previousElementSibling);
  /** Changes the rule for another, what that has to set brought into sight. */
  const start = (f: (d: RepeatDraft) => RepeatDraft) => (onChange(f), reveal());
  const { repeat, by } = rule;
  return (
    <>
      <Select<RepeatMenu>
        label={tr("重复")}
        look="row"
        items={[
          ["off", endedAs ? tr("{{endedAs}}的事项不能重复", { endedAs }) : tr("不重复")],
          ["day", tr("每天")],
          ["workdays", tr("每个工作日")],
          ["week", tr("每周")],
          ...(rule.named ? [["days", rule.named] satisfies [RepeatMenu, string]] : []),
          ["month", tr("每月")],
          ["year", tr("每年")],
          ["custom", tr("自定义")],
        ]}
        value={rule.menu}
        disabled={endedAs !== null}
        // For the type: "days" is listed only while it is the value, which isn't picked anew.
        onChange={(menu) => menu !== "days" && start((d) => byMenu(d, menu))}
      />
      <Fold ref={settings} open={repeat !== null}>
        {d.kind === "custom" && <CustomRows draft={d} rule={rule} onChange={onChange} onStart={start} />}
        {by === "cycle" && <CycleRows draft={d} rule={rule} onChange={onChange} />}
        {by === "week" && <WeekRows draft={d} rule={rule} onChange={onChange} />}
        {by === "month" && <MonthRows draft={d} rule={rule} was={was} onChange={onChange} onStart={start} onOpen={reveal} />}
        {repeat && (
          <>
            <Controls name={tr("下一次从")}>
              {clockOf(d) === null ? (
                <Seg<RepeatFrom>
                  label={tr("下一次从")}
                  small
                  items={[
                    ["due", tr("截止日期算")],
                    ["done", tr("完成那天算")],
                  ]}
                  value={d.from}
                  onChange={(from) => onChange((d) => ({ ...d, from }))}
                />
              ) : (
                <span className="row-value">{tr("完成的时刻算")}</span>
              )}
            </Controls>
            <DateRow name={tr("重复到")} value={d.until} min={d.date} none={tr("永不结束")} onChange={(until) => onChange((d) => ({ ...d, until }))} />
          </>
        )}
      </Fold>
    </>
  );
}

/** The region whose days off a rule can go by: the one it does, or where the days off are marked
 * (docs/design/repeat.md#节日和放假). */
function useRegion(d: RepeatDraft) {
  const marked = useMarkedRegion();
  return d.legal ?? marked ?? null;
}

type StartProps = RowsProps & { onStart: RowsProps["onChange"] };

/** 自定义: the rules many have, and every so many of a unit. */
function CustomRows({ draft: d, onChange, onStart }: StartProps) {
  const today = isoDate(useNow());
  const pickEvery = usePicks(d, onChange);
  return (
    <>
      <Controls name={tr("常用")}>
        {presets(useRegion(d), today).map(([name, use]) => (
          <button key={name} type="button" className="chip" onClick={() => onStart(use)}>
            {name}
          </button>
        ))}
      </Controls>
      {/* “每 2 周”: “间隔 2 周” could be read as every third. */}
      <Controls name={tr("频率")}>
        <span className="controls-lead">
          {tr("每")}
          <Stepper label={tr("频率")} {...(d.unit === "minute" ? { min: MIN_MINUTES, step: 5 } : { min: 1 })} value={d.every} max={d.unit === "year" ? 30 : 365} onChange={(every) => pickEvery((d) => byEvery(d, every, today))} />
        </span>
        <Select<RepeatDraft["unit"]> label={tr("频率的单位")} look="text" items={units(d.every)} value={d.unit} onChange={(unit) => onStart((d) => byUnit(d, unit))} />
      </Controls>
    </>
  );
}

/** 轮班: which days of the cycle, and once some are picked, which day it starts from. */
function CycleRows({ rule: { n, days, cycleFrom }, onChange }: RowsProps) {
  return (
    <>
      <Controls name={tr("第几天")}>
        <Days
          label={tr("第几天")}
          texts={CYCLE_DAYS.slice(0, n)}
          name={(t) => tr("第 {{t}} 天", { t })}
          value={days.filter((d) => d <= n)}
          onChange={(days) => onChange((d) => onShift(d, days, n))}
        />
      </Controls>
      {cycleFrom && <DateRow name={tr("从哪天算第 1 天")} value={cycleFrom} onChange={(first) => onChange((d) => onShift(d, days, n, first))} />}
    </>
  );
}

/** Which days of the week, of each week where they take turns, and whether by the days off. */
function WeekRows({ draft: d, rule: { days, weeks }, onChange }: RowsProps) {
  const today = isoDate(useNow());
  const region = useRegion(d);
  const week = { texts: WEEKDAYS.map(nthWeekdayCircle), name: (_: string, i: number) => nthWeekdayLong(i) };
  return (
    <>
      {weeks ? (
        weeks.map((row, w) => (
          <Controls key={w} name={WEEKS[w]}>
            <Days
              label={WEEKS[w]}
              {...week}
              value={row}
              keep={weeks.flat().length === row.length}
              onChange={(days) => onChange((d) => inTurns(d, weeks.map((r, i) => (i === w ? days : r)), today))}
            />
          </Controls>
        ))
      ) : (
        <Controls name={tr("周几")}>
          <Days label={tr("周几")} {...week} value={days} onChange={(days) => onChange((d) => onDays(d, days, true))} />
        </Controls>
      )}
      {region && (
        <Switch
          label={region === "CN" ? tr("按调休") : tr("{{v1}}（{{v2}}）", { v1: tr("按调休"), v2: regionName(region) })}
          sub={tr("放假的日子当周末，补班的日子当工作日")}
          on={d.legal !== null}
          onChange={(on) => onChange((d) => ({ ...d, legal: on ? region : null }))}
        />
      )}
    </>
  );
}

/** Which days of the month, in a row saying them, over what sets them: by its days or the lunar one's, or by the days of its weeks. */
function MonthRows({ draft: { from, lunar, nth }, rule: { repeat, days: goesBy, lunarDay }, was, onChange, onStart, onOpen }: StartProps & { was: Repeat | undefined; onOpen(): void }) {
  // By the lunar calendar where that is on, or kept as the task has it (docs/design/plugins.md#内置插件).
  const lunarOffered = useBuiltIn("lunar") || !!was?.lunar;
  // Counted from the day done with none picked, it goes by that day, whichever it is.
  const days = from === "done" && !repeat!.days ? [] : goesBy;
  const [open, setOpen] = useState(false);
  const turn = () => {
    setOpen(!open);
    if (!open) onOpen();
  };
  return (
    <RowFold label={tr("哪天")} value={days.length ? monthDays({ days, nth, lunar }) : tr("完成那天")} open={open} onToggle={turn}>
      {lunarOffered && (
        <Switch
          label={tr("按农历")}
          sub={lunarDay ? tr("截止日期是农历{{v1}}", { v1: lunarText(lunarDay) }) : tr("截止日期超出农历的范围")}
          on={lunar}
          onChange={(on) => onStart((d) => onMonthday(d, on))}
        />
      )}
      {!lunar && (
        <Controls name={tr("按")}>
          <Seg<"days" | "nth">
            label={tr("按")}
            small
            items={[
              ["days", tr("几号")],
              ["nth", tr("第几个周几")],
            ]}
            value={nth ? "nth" : "days"}
            onChange={(by) => onStart((d) => (by === "nth" ? onNth(d) : onMonthday(d, false)))}
          />
        </Controls>
      )}
      {lunar ? (
        <Controls name={tr("几号")}>
          <Days label={tr("几号")} lunar texts={LUNAR_DAYS} name={(t) => t} value={days} onChange={(days) => onChange((d) => ({ ...d, days }))} />
        </Controls>
      ) : nth ? (
        <>
          <Controls name={tr("第几个")}>
            <Days
              label={tr("第几个")}
              nth
              texts={["1", "2", "3", "4", tr("最后", { context: "nth" })]}
              name={(_, i) => [tr("第一个"), tr("第二个"), tr("第三个"), tr("第四个"), tr("最后一个")][i]}
              value={nth.map((o) => (o === -1 ? 5 : o))}
              onChange={(nth) => onChange((d) => onNth(d, nth.map((i) => (i === 5 ? -1 : i)), days))}
            />
          </Controls>
          <Controls name={tr("周几")}>
            <Days label={tr("周几")} texts={WEEKDAYS.map(nthWeekdayCircle)} name={(_, i) => nthWeekdayLong(i)} value={days} onChange={(days) => onChange((d) => onNth(d, nth, days))} />
          </Controls>
        </>
      ) : (
        <Controls name={tr("几号")}>
          <Days label={tr("几号")} texts={[...MONTHDAYS, tr("最后一天")]} name={(t, i) => (i < 30 ? tr("{{t}} 号", { t }) : t)} value={days} onChange={(days) => onChange((d) => onDays(d, days, false))} />
        </Controls>
      )}
    </RowFold>
  );
}

/** A row named `name` with the day picked on its right, from `min` on if given; `none` the text for none, picked too. */
function DateRow<T extends string | null>({ name, value, min, none, onChange }: { name: string; value: T; min?: string; none?: string; onChange(day: string | T): void }) {
  const root = useContext(RootContext);
  const safe = useContext(SafeAreaContext);
  const now = useNow();
  const [open, setOpen] = useState(false);
  useBack("dialog", open ? () => setOpen(false) : null);
  const content = useRef<HTMLDivElement>(null);
  // Opened, the day picked, or the first of the month shown that can be, takes the focus for the
  // arrow keys.
  const show = (e: Event) => {
    e.preventDefault();
    content.current!.querySelector<HTMLElement>('.cal-days [tabindex="0"]')!.focus({ preventScroll: true });
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen} modal>
      <Popover.Trigger className="row pick">
        <div className="row-inner">
          {name}
          <span className="row-value">{value ? upperFirst(formatDue({ date: value }, now)) : none}</span>
          <UpDown />
        </div>
      </Popover.Trigger>
      <Popover.Portal container={root}>
        <Popover.Content ref={content} className="menu until-menu" align="end" sideOffset={4} collisionBoundary={safe} collisionPadding={8} onOpenAutoFocus={show} onCloseAutoFocus={unlessTaken}>
          <Calendar value={value ?? ""} min={min} onChange={onChange} onPicked={() => setOpen(false)} />
          {none && (
            <button className="menu-item" onClick={() => (onChange(null as T), setOpen(false))}>
              {none}
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
/** Weeks in turn, from this one on. */
const WEEKS = [tr("本周"), tr("下周"), tr("第 3 周"), tr("第 4 周")];
/** The 1st to the 30th; the 31st is the last day of every month. */
const MONTHDAYS = Array.from({ length: 30 }, (_, i) => String(i + 1));
const LUNAR_DAYS = Array.from({ length: 30 }, (_, i) => dayName(i + 1));
const CYCLE_DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1));

/** The days a repeat falls on, seven a line: Monday 1 to Sunday 7, the 1st to the 30th and the last, 初一 to 三十 of a
 * `lunar` month, or the `nth` weeks of a month, the first to the fourth and the last. `texts` are on the buttons, `name`
 * says them in full. The last one picked stays, unless others are picked elsewhere: `keep` false. */
function Days(p: {
  label: string;
  lunar?: boolean;
  nth?: boolean;
  texts: string[];
  name(text: string, i: number): string;
  value: number[];
  keep?: boolean;
  onChange(days: number[]): void;
}) {
  return (
    <span className={p.lunar ? "days lunar" : p.nth ? "days nth" : "days"} role="group" aria-label={p.label}>
      {p.texts.map((text, i) => {
        const on = p.value.includes(i + 1);
        return (
          <button
            key={text}
            aria-pressed={on}
            aria-label={p.name(text, i)}
            disabled={on && p.value.length === 1 && (p.keep ?? true)}
            onClick={() => p.onChange(on ? p.value.filter((d) => d !== i + 1) : [...p.value, i + 1].sort((a, b) => a - b))}
          >
            <span>{text}</span>
          </button>
        );
      })}
    </span>
  );
}
