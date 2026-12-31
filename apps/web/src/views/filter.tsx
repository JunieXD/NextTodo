// What “接下来” and the calendar list, by when it is due, by folder, by the star, by tag and by plugins' badges
// (docs/ui/next.md#接下来的筛选, docs/design/tags.md#星标, docs/design/tags.md#筛选, docs/design/plugins/runtime.md): the button in their
// title rows, its panel, and the filters kept to switch to, which may be pages too (docs/ui/pages.md#筛选页面).

import { Pencil } from "lucide-react";
import { Fragment, type ReactNode, useId, useState } from "react";
import { v7 as uuidv7 } from "uuid";
import type { Filter } from "../api/types/Filter";
import type { FilterDue } from "../api/types/FilterDue";
import type { FilterState } from "../api/types/FilterState";
import type { FolderId } from "../api/types/FolderId";
import type { Plugin } from "../api/types/Plugin";
import type { PluginBadge } from "../api/types/PluginBadge";
import type { Tag } from "../api/types/Tag";
import type { TagGroup } from "../api/types/TagGroup";
import { type Board, type FolderPicks, cmp } from "../domain/board";
import { holds } from "../domain/search";
import { grouped } from "../domain/tags";
import { type Checked, checkFilterName, cutFilterName } from "../domain/text";
import { widgetLabel } from "../desktop";
import {
  ALL,
  type BadgePicks,
  type FilterPage,
  MAX_FILTERS,
  NO_FILTER,
  type NextFilter,
  WEEK_DAYS,
  type PagedFilter,
  type Shown,
  type Ticks,
  badgeFilters,
  dueName,
  type ByDue,
  editedFilter,
  filterName,
  filterParts,
  keptFilter,
  listTick,
  leftOut,
  narrows,
  pickedBy,
  savedFilter,
  savedOne,
  setFilter,
  stillPicked,
  setShown,
  tickList,
  useFilter,
  useShown,
  moreParts,
  pageOnly,
  stateName,
} from "../next-filter";
import { usePaused } from "../plugins/safety";
import { prefsOf } from "../prefs";
import { usePrefs, useSession, useSetPrefs, useView } from "../session";
import { CheckRow, Seg, Select, Stepper, Switch } from "../ui/controls";
import { Modal, Tip, useFeedback } from "../ui/feedback";
import { Fold, FoldTitle } from "../ui/fold";
import { useReveal } from "../ui/reveal";
import { Icon, ListFilter, Onward, Plus, Search, X } from "../ui/icons";
import { type FilterGroup, useGroupOpen } from "./closed-groups";
import { BadgeTag } from "./badges";
import { NameField, NameInput } from "./name-field";
import { usePlacePage } from "./pages";
import { FolderCheckRows, folderGroups } from "./pickers";
import { said } from "./plugin-switches";
import { TagDot, useTagColor, useTags } from "./tags";
import { tr } from "../i18n";

/** More tags than this, the panel can search them. */
const SEARCHED = 12;

/** What a phone's “接下来” is filtered by, under its title, whose row has no room for it; a tap lets all through again. */
export function FilterNote() {
  const { board } = useView();
  const filter = useFilter(board, "next");
  const saved = usePrefs().filters ?? [];
  if (!narrows(filter)) return null;
  const name = filterName(board, filter, saved, true);
  return (
    <Tip label={tr("取消筛选“{{name}}”", { name })}>
      <button className="next-filter filter-note" onClick={() => setFilter(board.me, "next", NO_FILTER)}>
        <span>{name}</span>
        <Icon of={X} size={16} />
      </button>
    </Tip>
  );
}

/** What a calendar shows besides what its filter picks, each a switch in the panel; no `ended` where it never lists those. */
export const calendarShows = ({ later, ended }: { later: boolean; ended?: boolean }): [part: Shown, label: string, on: boolean][] => [
  ["later", tr("重复事项之后的几次"), later],
  ...(ended === undefined ? [] : [["ended", tr("已完成的事项"), ended] satisfies [Shown, string, boolean]]),
];

/** The button of `page`'s filter: an icon while it lets everything through, else a pill naming what it
 * picks; `bare`, as on a phone, an icon on the pill's tint while it filters. `small` among the calendar's
 * small buttons. */
export function FilterButton({ page, bare = false, small = false }: { page: FilterPage; bare?: boolean; small?: boolean }) {
  const { board } = useView();
  const filter = useFilter(board, page);
  const saved = usePrefs().filters ?? [];
  // The calendar's, what it leaves out besides.
  const later = useShown(board.me, "later") || page !== "calendar";
  const ended = useShown(board.me, "ended") || page !== "calendar";
  const todo = useShown(board.me, "todo");
  const descriptions = useShown(board.me, "descriptions");
  const besides: [Shown, string, boolean][] =
    page === "recap" ? [["todo", tr("待办的事项"), todo], ["descriptions", tr("描述"), descriptions]] : calendarShows({ later, ended });
  const left = leftOut({ later, ended });
  const [open, setOpen] = useState(false);
  const on = narrows(filter) || left.length > 0;
  const byBadges = widgetLabel === null;
  const name = [left.join(tr("、")), narrows(filter) && filterName(board, filter, saved, byBadges)].filter(Boolean).join(" · ");
  return (
    <>
      <Tip label={on ? tr("筛选：{{v1}}", { v1: [...left, ...filterParts(board, filter)].join(tr("、")) }) : tr("筛选")}>
        <button className={on && !bare ? "next-filter" : `icon-btn${small ? " sm" : ""}${on ? " filtering" : ""}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <Icon of={ListFilter} size={on || small ? 18 : undefined} />
          {on && !bare && <span>{name}</span>}
        </button>
      </Tip>
      {open && (
        <FilterPanel
          filter={filter}
          set={(to) => setFilter(board.me, page, to)}
          due={page === "next"}
          besides={page !== "next" ? { parts: besides, set: (part, on) => setShown(board.me, part, on) } : undefined}
          byBadges={byBadges}
          kept="save"
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** The button of filter `of`'s page: what it goes by, to change. */
export function EditFilterButton({ of }: { of: PagedFilter }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Tip label={tr("编辑筛选")}>
        <button className="icon-btn" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <Icon of={ListFilter} />
        </button>
      </Tip>
      {open && <EditFilter name={of.name} onClose={() => setOpen(false)} />}
    </>
  );
}

const DUES: FilterDue[] = ["today", "tomorrow", "week", "none"];

/** A kept filter as the panel picks: by badges only where it picks them, those of plugins off here kept too,
 * to count again once they are on. */
function preset(board: Board, f: Filter, byBadges: boolean): NextFilter {
  const { badges: _, except_badges: __, ...picked } = savedFilter(board, f);
  return byBadges ? { ...picked, ...(f.badges && { badges: f.badges }), ...(f.except_badges && { except_badges: f.except_badges }) } : picked;
}

/** By when the tasks are to be done: one of some days, which can be with those of no deadline too, or none; under it what goes
 * with those picked, the days ahead among them (docs/ui/next.md#接下来的筛选). */
function Dues({ filter: { due, days, undated }, set }: { filter: NextFilter; set(to: Partial<NextFilter>): void }) {
  return (
    <>
      <div className="field">
        <span>{tr("截止")}</span>
        <Seg label={tr("截止")} items={[["all", tr("全部")], ...DUES.map((d): [FilterDue, string] => [d, dueName(d, days)])]} value={due ?? "all"} onChange={(v) => set({ due: v === "all" ? undefined : v })} />
      </div>
      {due && due !== "none" && (
        <div className="group filter-due">
          {due === "week" && (
            <div className="row">
              <div className="row-inner controls">
                {tr("天数")}
                <span className="row-value">
                  <Stepper label={tr("几天内")} value={days ?? WEEK_DAYS} min={1} max={365} onChange={(n) => set({ days: n })} />
                </span>
              </div>
            </div>
          )}
          <Switch label={tr("无截止的也列出")} on={!!undated} onChange={(on) => set({ undated: on || undefined })} />
        </div>
      )}
    </>
  );
}

/** The panel picking `filter`'s folders and tags, by when its tasks are `due` where that goes, `byBadges` the
 * plugins' badges, and for a filter kept, `more` that only its page goes by, each change `set`; with the filters `kept` to switch to, and to keep it as one, to `save`; above
 * them, what its page shows `besides` or not. */
export function FilterPanel({
  title = tr("筛选"),
  filter,
  set,
  kept: offers,
  due: dues = false,
  byBadges = false,
  more = false,
  besides,
  head,
  bare = false,
  footer,
  onBack,
  onClose,
}: {
  title?: string;
  filter: NextFilter;
  set(to: Partial<NextFilter>): void;
  kept?: "pick" | "save";
  due?: boolean;
  byBadges?: boolean;
  more?: boolean;
  besides?: { parts: [part: Shown, label: string, on: boolean][]; set(part: Shown, on: boolean): void };
  /** What goes above it all: the name of what goes by it. */
  head?: ReactNode;
  /** That alone: what it is of goes by no filter of its own now. */
  bare?: boolean;
  footer?: ReactNode;
  onBack?(): void;
  onClose(): void;
}) {
  const { board } = useView();
  const prefs = usePrefs();
  const saved = offers ? (prefs.filters ?? []).filter((f) => (dues || !f.due) && !pageOnly(f)) : [];
  const { snack } = useFeedback();
  const tags = useTags();
  const styles = prefs.tag_styles ?? [];
  const color = useTagColor();
  const paused = usePaused();
  const plugins = byBadges ? badgeFilters(board, paused) : [];
  const [query, setQuery] = useState("");
  // The lists with none ticked, as the panel's groups are named: a step on the way to ticking some once all
  // of them are unticked, all of them meanwhile, as when the panel closes so.
  const [none, setNone] = useState<ReadonlySet<FilterGroup>>(new Set());
  const [over, setOver] = useState<"save" | "edit" | null>(null);
  const nothing = (list: FilterGroup, is: boolean) => setNone((was) => new Set(is ? [...was, list] : [...was].filter((l) => l !== list)));
  const pickFolders = (to: FolderPicks) => {
    nothing("folders", !to.folders.length);
    set(to.folders.length ? to : { folders: [null], except_folders: [] });
  };
  const pickTags = (to: Ticks<Tag>) => {
    nothing("tags", !to);
    set({ tags: to?.only ?? [], except_tags: to?.except ?? [], ...((to?.only.length ?? 0) < 2 && { every_tag: undefined }) });
  };
  const pickBadges = (p: Plugin, to: Ticks<string>) => {
    nothing(`badges:${p.id}`, !to);
    set({ badges: withTexts(filter.badges, p, to?.only ?? []), except_badges: withTexts(filter.except_badges, p, to?.except ?? []) });
  };
  const go = (to: NextFilter) => {
    setNone(new Set());
    set({ ...NO_FILTER, ...to });
  };
  const kept = savedOne(board, filter, saved, byBadges);
  const save = () => ((prefs.filters ?? []).length >= MAX_FILTERS ? snack(tr("最多保存 {{MAX_FILTERS}} 个筛选", { MAX_FILTERS })) : setOver("save"));
  if (over === "edit") return <KeptFilters onBack={() => setOver(null)} onClose={onClose} />;
  if (over === "save") return <SaveFilter filter={filter} named={filterName(board, filter, [], byBadges)} onBack={() => setOver(null)} onClose={onClose} />;
  if (bare)
    return (
      <Modal title={title} onBack={onBack} onClose={onClose} footer={footer}>
        {head}
      </Modal>
    );

  // By group and in order; those ticked that no task has now are listed too, last; unticked, they go.
  const uses = new Map(tags.map((u) => [u.name, u.all]));
  const groups = grouped(tags, styles).map(([g, list]): [TagGroup | null, Tag[]] => [g, list.map((u) => u.name)]);
  const gone = [...filter.tags, ...filter.except_tags].filter((g) => !uses.has(g));
  if (gone.length) groups[groups.length - 1][1].push(...gone);
  const listed = groups.flatMap(([, names]) => names);
  const titled = groups.length > 1;
  const typed = query.trim().replace(/^#/, "");
  const shown = listed.filter((g) => holds(g, typed));
  const tagTicks: Ticks<Tag> = none.has("tags") ? null : { only: filter.tags, except: filter.except_tags };
  const tagRow = (g: Tag) => {
    const ticked = listTick(tagTicks, [g]);
    return (
      <CheckRow key={g} ticked={ticked} onTick={() => pickTags(tickList(tagTicks, [g], !ticked))} only={alone(tagTicks, [g], pickTags)} name={`#${g}`}>
        <TagDot hex={color(g)} />
        <span className="folder-main">
          <span>#{g}</span>
          {!uses.get(g) && <span className="folder-sub">{tr("暂无事项")}</span>}
        </span>
      </CheckRow>
    );
  };
  // A group's name ticks all of it, or, all ticked, none.
  const groupRow = (group: TagGroup | null, names: Tag[]) => {
    const ticked = listTick(tagTicks, names);
    return (
      <CheckRow className="tag-group-row" ticked={ticked} onTick={() => pickTags(tickList(tagTicks, names, ticked !== true))} only={alone(tagTicks, names, pickTags)} name={group ?? tr("未分组")}>
        <span className="folder-main">{group ?? tr("未分组")}</span>
      </CheckRow>
    );
  };
  const chosen: FolderPicks = none.has("folders") ? { folders: [], except_folders: [], direct: filter.direct } : filter;
  const { mine, theirs } = folderGroups(board);
  // The root ticked is no folder picked but all of them, unless those ticked count by themselves alone.
  const among = (list: (FolderId | null)[]) => ({
    all: !chosen.direct && chosen.folders.includes(null),
    ticked: chosen.folders.filter((f) => (f !== null || chosen.direct) && list.includes(f)).length,
    out: chosen.except_folders.filter((f) => list.includes(f)).length,
  });
  return (
    <Modal title={title} onBack={onBack} onClose={onClose} footer={footer}>
      {head}
      {besides && (
        <section className="filter-besides">
          <h2 className="group-title">{tr("显示")}</h2>
          <div className="group">
            {besides.parts.map(([part, label, on]) => (
              <Switch key={part} label={label} on={on} onChange={(on) => besides.set(part, on)} />
            ))}
          </div>
        </section>
      )}
      {offers && (
        <div className="kept-filters">
          <button className={`chip${narrows(filter) || none.size ? "" : " on"}`} onClick={() => go(ALL)}>
            {tr("全部")}
          </button>
          {saved.map((f) => (
            <button key={f.name} className={`chip${f === kept && !none.size ? " on" : ""}`} onClick={() => go(preset(board, f, byBadges))}>
              <span>{f.name}</span>
            </button>
          ))}
          {offers === "save" && narrows(filter) && !kept && !none.size && (
            <button className="chip" onClick={save}>
              <Icon of={Plus} size={16} />
              {tr("保存")}
            </button>
          )}
          {offers === "save" && !!prefs.filters?.length && (
            <button className="chip" onClick={() => setOver("edit")}>
              <Icon of={Pencil} size={16} />
              {tr("编辑")}
            </button>
          )}
        </div>
      )}
      {dues && <Dues filter={filter} set={set} />}
      <div className="group filter-starred">
        <Switch label={tr("只看标星")} on={filter.starred} onChange={(starred) => set({ starred })} />
      </div>
      {listed.length > 0 && (
        <FilterSection group="tags" label={tr("标签")} all={!!tagTicks} ticked={tagTicks?.only.length ?? 0} out={tagTicks?.except.length ?? 0}>
          {more && filter.tags.length > 1 && (
            <div className="group filter-inside">
              <Switch label={tr("须带全部选中的标签")} on={!!filter.every_tag} onChange={(on) => set({ every_tag: on || undefined })} />
            </div>
          )}
          {listed.length > SEARCHED && (
            <label className="search">
              <Icon of={Search} size={18} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr("搜索标签")} autoComplete="off" />
            </label>
          )}
          {typed && shown.length > 0 ? (
            <div className="group tag-rows">{shown.map(tagRow)}</div>
          ) : !typed ? (
            <div className="group tag-rows">
              <AllRow label={tr("全部标签")} ticks={tagTicks} set={pickTags} />
              {groups.map(
                ([group, names]) =>
                  names.length > 0 && (
                    <Fragment key={group ?? ""}>
                      {titled && groupRow(group, names)}
                      {names.map(tagRow)}
                    </Fragment>
                  ),
              )}
            </div>
          ) : (
            <p className="empty">{tr("未找到名称包含“{{v1}}”的标签。", { v1: query.trim() })}</p>
          )}
        </FilterSection>
      )}
      {plugins.map((p) => (
        <BadgeSection
          key={p.id}
          plugin={p}
          ticks={none.has(`badges:${p.id}`) ? null : { only: filter.badges?.[p.id] ?? [], except: filter.except_badges?.[p.id] ?? [] }}
          set={(to) => pickBadges(p, to)}
        />
      ))}
      <FilterSection group="folders" label={tr("文件夹")} {...among(mine)}>
        <div className="group filter-inside">
          <Switch label={tr("包括子文件夹")} on={!filter.direct} onChange={(on) => set({ direct: !on })} />
        </div>
        <FolderCheckRows folders={mine} picks={chosen} only onChange={pickFolders} />
      </FilterSection>
      {theirs.length > 0 && (
        <FilterSection group="shared" label={tr("共享给我")} {...among(theirs)}>
          <FolderCheckRows folders={theirs} picks={chosen} only onChange={pickFolders} />
        </FilterSection>
      )}
      {more && <MoreSection filter={filter} set={set} />}
    </Modal>
  );
}

const STATES: FilterState[] = ["ready", "waiting"];
const IDLE = [7, 30, 90];

/** 更多条件: what only the page of a filter goes by (docs/ui/pages.md#更多条件), folded away, saying what is set. */
function MoreSection({ filter, set }: { filter: NextFilter; set(to: Partial<NextFilter>): void }) {
  const { board } = useView();
  const [open, setOpen] = useState(false);
  const [section, reveal] = useReveal<HTMLElement>();
  const { state, assignee, idle } = filter;
  const people = [...new Set(board.snapshot.shares.flatMap((s) => [s.owner, ...s.members]))].filter((id) => id !== board.me);
  const shared = people.length > 0 || assignee !== undefined;
  return (
    <section ref={section}>
      <FoldTitle
        label={tr("更多条件")}
        open={open}
        folded={moreParts(board, filter).join(tr("、")) || undefined}
        onToggle={() => {
          setOpen(!open);
          if (!open) reveal();
        }}
      />
      <Fold open={open}>
        <div className="group settings">
          <Select look="row" label={tr("状态")} items={[["all", tr("全部")], ...STATES.map((s): [string, string] => [s, stateName(s)])]} value={state ?? "all"} onChange={(v) => set({ state: STATES.find((s) => s === v) })} />
          {shared && (
            <Select
              look="row"
              label={tr("负责人")}
              items={[["any", tr("不限")], [board.me, tr("我")], ...[...new Set([...people, ...(assignee ? [assignee] : [])])].filter((id) => id !== board.me).map((id): [string, string] => [id, board.name(id)]), ["nobody", tr("无人负责")]]}
              value={assignee === undefined ? "any" : (assignee ?? "nobody")}
              onChange={(v) => set({ assignee: v === "any" ? undefined : v === "nobody" ? null : v })}
            />
          )}
          <Select
            look="row"
            label={tr("没动过")}
            items={[["any", tr("不限")], ...[...new Set([...IDLE, ...(idle ? [idle] : [])])].sort((a, b) => a - b).map((n): [string, string] => [`${n}`, tr("{{count}} 天", { count: n })])]}
            value={idle === undefined ? "any" : `${idle}`}
            onChange={(v) => set({ idle: v === "any" ? undefined : Number(v) })}
          />
        </div>
      </Fold>
    </section>
  );
}

/** `badges` with plugin `p`'s `texts` instead; none when none is left. */
function withTexts(badges: BadgePicks = {}, p: Plugin, texts: string[]) {
  const { [p.id]: _, ...rest } = badges;
  const to = texts.length ? { ...rest, [p.id]: texts } : rest;
  return Object.keys(to).length ? to : undefined;
}

/** How a name in a list of tags or badges picks `xs` by themselves, or, picked so already, all again. */
function alone<T>(ticks: Ticks<T>, xs: T[], set: (to: Ticks<T>) => void) {
  const on = ticks?.only.length === xs.length && !ticks.except.length && xs.every((x) => ticks.only.includes(x));
  return { on, pick: () => set({ only: on ? [] : xs, except: [] }) };
}

/** The first row of a list of tags or badges, `label`, all of them: ticked, it is all, unticked none, and
 * half ticked while some are left out or only some picked. */
function AllRow<T>({ label, ticks, set }: { label: string; ticks: Ticks<T>; set(to: Ticks<T>): void }) {
  const ticked = ticks !== null && ((!ticks.only.length && !ticks.except.length) || "mixed");
  return (
    <CheckRow ticked={ticked} onTick={() => set(ticked === true ? null : { only: [], except: [] })} only={{ on: ticked === true, pick: () => set({ only: [], except: [] }) }} name={label}>
      <span className="folder-main">
        <span>{label}</span>
      </span>
    </CheckRow>
  );
}

/** Plugin `plugin`'s group, its badges on the tasks the user sees, a text once, by the smallest rank among
 * them, then by text; those picked or taken out that no task has now listed too, last. */
function BadgeSection({ plugin, ticks, set }: { plugin: Plugin; ticks: Ticks<string>; set(to: Ticks<string>): void }) {
  const { board } = useView();
  const first = new Map<string, PluginBadge>();
  for (const { task } of board.snapshot.plugin_badges.filter((b) => b.plugin === plugin.id && board.task(b.task))) {
    const b = board.badges(task).find((b) => b.plugin === plugin.id)!;
    const was = first.get(b.text);
    if (!was || (b.rank ?? Infinity) < (was.rank ?? Infinity)) first.set(b.text, b);
  }
  const listed = [...first.values()].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || cmp(a.text, b.text));
  const gone = [...(ticks?.only ?? []), ...(ticks?.except ?? [])].filter((text) => !first.has(text));
  const row = (text: string, badge?: PluginBadge) => {
    const ticked = listTick(ticks, [text]);
    return (
      <CheckRow key={text} ticked={ticked} onTick={() => set(tickList(ticks, [text], !ticked))} only={alone(ticks, [text], set)} name={text}>
        <span className="folder-main">
          {badge ? <BadgeTag badge={badge} /> : <span>{text}</span>}
          {!badge && <span className="folder-sub">{tr("暂无事项")}</span>}
        </span>
      </CheckRow>
    );
  };
  if (!listed.length && !gone.length) return null;
  return (
    <FilterSection group={`badges:${plugin.id}`} label={said(plugin.package!.manifest.name)} all={!!ticks} ticked={ticks?.only.length ?? 0} out={ticks?.except.length ?? 0}>
      <div className="group tag-rows">
        <AllRow label={tr("全部")} ticks={ticks} set={set} />
        {listed.map((b) => row(b.text, b))}
        {gone.map((text) => row(text))}
      </div>
    </FilterSection>
  );
}

/** A group of the panel, folded away till opened, as “接下来”'s groups are by their titles; folded, the title says how many in it are
 * `ticked`, and how many taken `out`, or that `all` are in, or none. The first open says how its rows are picked (styles/lists.css). */
function FilterSection({ group, label, all, ticked, out, children }: { group: FilterGroup; label: string; all: boolean; ticked: number; out: number; children: ReactNode }) {
  const { board } = useView();
  const [open, turn] = useGroupOpen(board.me, group, false);
  const [section, reveal] = useReveal<HTMLElement>();
  const counts = [ticked > 0 && tr("已选 {{count}} 项", { count: ticked }), out > 0 && tr("排除 {{count}} 项", { count: out })].filter(Boolean);
  return (
    <section ref={section}>
      <FoldTitle
        label={label}
        open={open}
        folded={counts.join(tr("、")) || (all ? tr("全部") : tr("未选"))}
        onToggle={() => {
          turn();
          if (!open) reveal();
        }}
      />
      <Fold open={open}>
        <p className="group-note filter-how">{tr("点名称只看这一项，点右边的方框增减")}</p>
        {children}
      </Fold>
    </section>
  );
}

/** The kept filters, a row each to edit or delete it. */
function KeptFilters({ onBack, onClose }: { onBack(): void; onClose(): void }) {
  const { board } = useView();
  const saved = usePrefs().filters ?? [];
  const [editing, setEditing] = useState<string | null>(null);
  if (editing !== null) return <EditFilter name={editing} onBack={() => setEditing(null)} onClose={onClose} />;
  return (
    <Modal
      title={tr("保存的筛选")}
      onBack={onBack}
      onClose={onClose}
      footer={
        <button className="filled-btn" onClick={onBack}>
          {tr("完成")}
        </button>
      }
    >
      {saved.length > 0 ? (
        <div className="group">
          {saved.map((f) => {
            const sub = [pickedBy(board, f), f.page && tr("显示为页面")].filter(Boolean).join(" · ");
            return (
              <button key={f.name} className="row" onClick={() => setEditing(f.name)}>
                <div className="row-inner">
                  <span className="folder-main">
                    <span>{f.name}</span>
                    {sub && <span className="folder-sub">{sub}</span>}
                  </span>
                  <Onward />
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="empty">{tr("暂无保存的筛选。")}</p>
      )}
    </Modal>
  );
}

/** Whether `s` can name a filter beside those `saved`. */
export function checkNew(s: string, saved: readonly Filter[]): Checked {
  const c = checkFilterName(s);
  return c.ok && saved.some((f) => f.name === c.value) ? { ok: false, error: tr("已有同名的筛选") } : c;
}

/** Keeps `filter`, `named` till the user names it, shown as a page too if so. */
function SaveFilter({ filter, named, onBack, onClose }: { filter: NextFilter; named: string; onBack(): void; onClose(): void }) {
  const saved = usePrefs().filters ?? [];
  const setPrefs = useSetPrefs();
  const place = usePlacePage();
  const [name, setName] = useState(cutFilterName(named));
  const [paged, setPaged] = useState(false);
  const [error, setError] = useState("");
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const c = checkNew(name, saved);
    if (!c.ok) return setError(c.error);
    const page = paged ? uuidv7() : undefined;
    if (!setPrefs({ filters: [...saved, { name: c.value, ...(page && { page }), ...keptFilter(filter) }] })) return;
    if (page) place(page);
    onBack();
  };
  const form = useId();
  return (
    <Modal
      title={tr("保存筛选")}
      onBack={onBack}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="text-btn" onClick={onBack}>
            {tr("取消")}
          </button>
          <button className="filled-btn" form={form}>
            {tr("保存")}
          </button>
        </>
      }
    >
      <form id={form} onSubmit={save}>
        <NameInput value={name} autoFocus error={error} onText={(s) => (setName(s), setError(""))} />
        <PagedSwitch on={paged} onChange={setPaged} />
      </form>
    </Modal>
  );
}

const PagedSwitch = ({ on, onChange }: { on: boolean; onChange(on: boolean): void }) => (
  <div className="group settings filter-paged">
    <Switch label={tr("显示为页面")} sub={tr("放在左栏里，还不能做的也列出")} on={on} onChange={onChange} />
  </div>
);

/** Kept filter `name`, each change to it made at once: its name, whether it is a page, what it picks; or deleted
 * (docs/ui/pages.md#编辑筛选). Gone meanwhile, on another device say, it says so. */
export function EditFilter({ name: opened, onBack, onClose }: { name: string; onBack?(): void; onClose(): void }) {
  const { store } = useSession();
  const { board } = useView();
  const saved = usePrefs().filters ?? [];
  const setPrefs = useSetPrefs();
  const place = usePlacePage();
  const [name, setName] = useState(opened);
  const f = saved.find((f) => f.name === name);
  // How far ahead, and whether with those of no deadline, picked while it is open: saved only with a choice of when they go with.
  const [by, setBy] = useState<ByDue>({ due: f?.due, days: f?.days, undated: f?.undated });
  const done = onBack ?? onClose;
  const finish = (
    <button type="button" className="filled-btn" onClick={done}>
      {tr("完成")}
    </button>
  );
  if (!f)
    return (
      <Modal title={tr("编辑筛选")} onBack={onBack} onClose={onClose} footer={finish}>
        <p className="empty">{tr("该筛选已被删除")}</p>
      </Modal>
    );
  // Not bringing it back once deleted: a name typed is kept as the dialog goes, whatever closes it.
  const change = (to: Filter) => {
    const kept = prefsOf(store.getView().board).filters ?? [];
    return kept.some((x) => x.name === f.name) && setPrefs({ filters: kept.map((x) => (x.name === f.name ? to : x)) });
  };
  const filter = preset(board, f, true);
  const when = stillPicked(by, { due: f.due, days: f.days, undated: f.undated });
  const head = (
    <>
      <NameField name={f.name} check={(s) => checkNew(s, saved.filter((x) => x !== f))} onName={(to) => change({ ...f, name: to }) && setName(to)} />
      <PagedSwitch
        on={f.page !== undefined}
        onChange={(on) => {
          const { page: _, ...rest } = f;
          if (!on) return void change(rest);
          const page = uuidv7();
          if (change({ ...rest, page })) place(page);
        }}
      />
    </>
  );
  return (
    <FilterPanel
      title={tr("编辑筛选")}
      filter={{ ...filter, ...when }}
      set={(to) => {
        const { due, days, undated } = { ...when, ...to };
        setBy({ due, days, undated });
        change({ name: f.name, ...(f.page && { page: f.page }), ...editedFilter(f, { ...to, due, days, undated }) });
      }}
      due
      byBadges
      more
      head={head}
      footer={
        <>
          <button type="button" className="text-btn danger-text" onClick={() => setPrefs({ filters: saved.filter((x) => x !== f) }) && done()}>
            {tr("删除")}
          </button>
          {finish}
        </>
      }
      onBack={onBack}
      onClose={onClose}
    />
  );
}
