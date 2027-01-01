// Changes to the settings that go with the account.

import type { BuiltIn } from "../../api/types/BuiltIn";
import type { Enabled } from "../../api/types/Enabled";
import type { Prefs } from "../../api/types/Prefs";
import { tr } from "../../i18n";
import { same } from "../data";
import { MAX_TAG_STYLES } from "../tags";
import { type Cx, type OpOf, push, Rejected } from "./cx";
import { setPlugin } from "./plugins";

export function prefsSet(cx: Cx, op: OpOf<"prefs.set">) {
  const was = cx.d.prefs;
  if (!was) throw new Rejected("invalid", tr("服务器尚不支持保存此设置"));
  // In the order the server writes them, for `same`.
  const to = <T,>(was: T | undefined, now: T | null | undefined) => (now === undefined || (op.if_unset && was !== undefined) ? was : (now ?? undefined));
  const prefs = {
    language: to(was.language, op.language),
    reminders: to(was.reminders, op.reminders),
    accent: to(was.accent, op.accent),
    theme: to(was.theme, op.theme),
    // One of NextTodo's own themes picked puts it back.
    plugin_theme: op.theme !== undefined && op.plugin_theme === undefined && !op.if_unset ? undefined : to(was.plugin_theme, op.plugin_theme),
    week_start: to(was.week_start, op.week_start),
    time_grid: to(was.time_grid, op.time_grid),
    time_grid_hours: to(was.time_grid_hours, op.time_grid_hours),
    holiday_region: to(was.holiday_region, op.holiday_region),
    task_colors: to(was.task_colors, op.task_colors),
    countdown_all: to(to(was.countdown_all, op.countdown), op.countdown_all),
    keep_done: to(was.keep_done, op.keep_done),
    log_days: to(was.log_days, op.log_days),
    keep_chains: to(was.keep_chains, op.keep_chains),
    rest_repeats: to(was.rest_repeats, op.rest_repeats),
    add_to: to(was.add_to, op.add_to),
    new_tasks: to(was.new_tasks, op.new_tasks),
    root_sort_by: to(was.root_sort_by, op.root_sort_by),
    root_name: to(was.root_name, op.root_name),
    root_color: to(was.root_color, op.root_color),
    root_icon: to(was.root_icon, op.root_icon),
    hidden_from_next: to(was.hidden_from_next, op.hidden_from_next),
    calendar_only_mine: to(was.calendar_only_mine, op.calendar_only_mine),
    tidy_prompts: to(was.tidy_prompts, op.tidy_prompts),
    recap_prompts: to(was.recap_prompts, op.recap_prompts),
    ai_pictures: to(was.ai_pictures, op.ai_pictures),
    tag_styles: to(was.tag_styles, op.tag_styles),
    filters: to(was.filters, op.filters),
    fixed_time_zone: to(was.fixed_time_zone, op.fixed_time_zone),
    time_zone: to(was.time_zone, op.time_zone),
    system_language: to(was.system_language, op.system_language),
  } satisfies Record<keyof Prefs, unknown>;
  checkStyles(prefs, "invalid");
  if (!same(was, prefs)) push(cx, { kind: "prefs", before: was, after: prefs });
  // Older apps' switches, now the built-in plugins' (docs/design/plugins.md#内置插件).
  const all = (on: boolean): Enabled => (on ? "all" : "none");
  const older: [BuiltIn, Enabled | undefined][] = [
    ["lunar", op.lunar === undefined ? undefined : all(op.lunar !== false)],
    ["holidays", op.holidays === undefined ? undefined : all(op.holidays !== false)],
    ["countdown", op.countdown === true ? "all" : undefined],
  ];
  for (const [b, on] of older) if (on && !(op.if_unset && cx.d.plugins.has(b))) setPlugin(cx, cx.d.plugins.get(b), { id: b, on });
}

export function checkStyles(prefs: Prefs, code: "invalid" | "conflict") {
  if ((prefs.tag_styles?.length ?? 0) > MAX_TAG_STYLES) throw new Rejected(code, tr("设置中的标签最多 {{MAX_TAG_STYLES}} 个", { MAX_TAG_STYLES }));
}
