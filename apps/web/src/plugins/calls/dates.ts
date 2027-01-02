// `nt.dates` and `nt.format`.

import type { Due } from "../../api/types/Due";
import type { Repeat } from "../../api/types/Repeat";
import { timesBetween } from "../../domain/calendar";
import { dateOf, day, dueLabel } from "../../domain/dates";
import { festival, holidayIn, holidayName, solarTerm } from "../../domain/holidays";
import { lunarDate, lunarText } from "../../domain/lunar";
import { nextDue } from "../../domain/repeat";
import { MAX_DESCRIPTION, checkDate, checkDescription, checkTime } from "../../domain/text";
import { tr } from "../../i18n";
import type { Toggle } from "../../ui/md-edit";
import type { CalendarDay } from "../api";
import { readValue } from "../ops";
import { type CallsOf, checked, Refused } from "./asking";

function due(v: unknown): Due {
  const d = v as Partial<Due> | null;
  if (typeof d !== "object" || d === null) throw new Refused("invalid", tr("截止应为 {date, time?}"));
  return { date: checked(d.date, checkDate), ...(d.time !== undefined && { time: checked(d.time, checkTime) }) };
}

/** `v`, of `type` in the ops' schema. */
async function value<T>(type: "Due" | "Repeat", v: unknown): Promise<T> {
  const read = await readValue<T>(type, v);
  if (!read.ok) throw new Refused("invalid", read.message);
  return read.value;
}

export const dateCalls = {
  "dates.next": async (_, args) => nextDue(await value<Repeat>("Repeat", args[0]), checked(args[1], checkDate), checked(args[2], checkDate)),
  "dates.times": async (_, args) => timesBetween(await value<Due>("Due", args[0]), checked(args[1], checkDate), checked(args[2], checkDate)),
  "dates.day": ({ store }, args) => {
    const date = checked(args[0], checkDate);
    const region = store.getView().all.prefs?.holiday_region ?? "CN";
    const [l, f, term, off, name] = [lunarDate(date), festival(date), solarTerm(date), holidayIn(date, region), holidayName(date, region)];
    const d: CalendarDay = {
      ...(l && { lunar: { ...l, text: lunarText(l) } }),
      ...(f && { festival: f }),
      ...(term && { solarTerm: term }),
      ...(off && { holiday: off }),
      ...(name && { holidayName: name }),
    };
    return d;
  },
  "format.date": (_, args) => dateOf(day(checked(args[0], checkDate)), new Date()),
  "format.due": (_, args) => dueLabel(due(args[0]), new Date(), args[1] === true),
  "format.markdown": async (_, args) => (await import("../markdown")).markdownHtml(checked(args[0], checkDescription)),
  // One longer than a description may be is shown as it is.
  "format.looks": async (_, args) => {
    const text = args[0] as string;
    return text.length > MAX_DESCRIPTION ? [] : (await import("../../ui/md-looks")).looks(text);
  },
  "format.toggle": async (_, args) => (await import("../../ui/md-formats")).toggleFormat(...(args as Parameters<Toggle>)),
} satisfies CallsOf;
