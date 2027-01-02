// “页面” in the settings (docs/ui/pages.md#排列): the pages of the sidebar, and of a phone's tab bar, in which part, in what
// order, which are shown; and saved filters made pages, common ones or the user's own.

import { Pencil } from "lucide-react";
import { Switch as Toggle } from "radix-ui";
import { type ReactNode, useId, useRef, useState } from "react";
import { useLocation } from "wouter";
import type { Filter } from "../api/types/Filter";
import { checkWidgetName, cutFilterName } from "../domain/text";
import { ALL, type NextFilter, type PagedFilter, filterName, keptFilter, pickedBy, sameFilter, savedFilter } from "../next-filter";
import { usePageNames } from "../page-names";
import { type PluginPageOf, keyOf } from "../plugins/here";
import { useBuiltIn, usePrefs, useView } from "../session";
import { Action, Seg, Switch } from "../ui/controls";
import { Modal, Tip, useFeedback } from "../ui/feedback";
import { useWide } from "../ui/hooks";
import { Ellipsis, Icon } from "../ui/icons";
import { moved, nearest, useRowDrag } from "./drag";
import { EditFilter, FilterPanel, checkNew } from "./filter";
import { NameInput } from "./name-field";
import { addPluginUrl } from "./nav";
import { MAX, MORE, type Place, arrangedAs, placesOf } from "./page-order";
import { type Entry, PageIcon, STARRED, isPanel, ownFilter, isPlugins, pageKey, pageTitle, useAddPage, useSidebarPages, useTabPages } from "./pages";
import { PluginIcon, named } from "./PluginPages";
import { useKeptPanels } from "./PluginPanels";
import { installedName, said, useTurn } from "./plugin-switches";
import { tr } from "../i18n";

export function PageSettings() {
  const wide = useWide();
  const { named, change } = useTabPages();
  const [picked, pick] = useState<Place>("tabs");
  const place = wide ? "sidebar" : picked;
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [, navigate] = useLocation();
  return (
    <>
      {!wide && (
        <div className="view-seg">
          <Seg<Place> label={tr("页面")} items={[["tabs", tr("底部栏")], ["sidebar", tr("左栏")]]} value={place} onChange={pick} />
        </div>
      )}
      <PageRows key={place} place={place} onEdit={(f) => setEditing(f.name)} />
      <p className="group-note">
        {place === "tabs"
          ? tr("长按拖动可调整顺序，拖到上面就放进底部栏。仅对这台设备生效")
          : wide
            ? tr("拖动可调整顺序，在左栏里也能直接拖。仅对这台设备生效")
            : tr("长按拖动可调整顺序，在左栏里也能直接拖。仅对这台设备生效")}
      </p>
      {place === "tabs" && (
        <div className="group settings">
          <Switch label={tr("底部栏显示名字")} sub={tr("关闭后只显示图标")} on={named} onChange={(named) => change({ named })} />
        </div>
      )}
      <div className="group settings">
        <Action label={tr("添加筛选页面")} onClick={() => setAdding(true)} />
        <Action label={tr("添加插件")} sub={tr("四象限、看板、习惯打卡等页面由插件提供")} onClick={() => navigate(addPluginUrl)} />
      </div>
      {adding && <AddPages onClose={() => setAdding(false)} />}
      {editing !== null && <EditFilter name={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function PageRows({ place, onEdit }: { place: Place; onEdit(f: PagedFilter): void }) {
  const { board } = useView();
  const [side, tabs] = [useSidebarPages(), useTabPages()];
  const onTabs = place === "tabs";
  const { first, more, kept, here, shows, change } = onTabs ? tabs : side;
  const other = onTabs ? side : tabs;
  const fits = (key: string) => !onTabs || tabs.fits(key);
  // Behind 更多 there; with that off, nowhere.
  const behind = !onTabs || tabs.on;
  const [{ hidden: off }, keepPanels] = useKeptPanels();
  const [, name] = usePageNames();
  const { snack, prompt } = useFeedback();
  const builtIn: Partial<Record<string, boolean>> = { next: useBuiltIn("next"), calendar: useBuiltIn("calendar") };
  const turn: Partial<Record<string, (on: boolean) => void>> = { next: useTurn("next"), calendar: useTurn("calendar") };
  const list = useRef<HTMLDivElement>(null);
  const parts = { first: first.map(pageKey), more: more.map(pageKey) };
  // The headings are the rows without keys.
  const rows = [null, ...parts.first, null, ...parts.more];
  const isFull = () => snack(tr("底部栏最多 {{MAX}} 项，请先拖出或关闭一项", { MAX }));
  const placesFor = (from: number) => placesOf(place, parts, from, fits(rows[from]!)).map((at) => ({ at, rows: () => moved(rows.length, from, Math.max(at, 1)) }));
  /** What to keep for page `key` to be shown here: with its plugin off on this device, that turned on, for this place alone. */
  const shown = (key: string) => {
    if (builtIn[key] === false) {
      turn[key]!(true);
      other.change({ hidden: [...other.kept.hidden.filter((k) => k !== key), key] });
    }
    return { hidden: kept.hidden.filter((k) => k !== key) };
  };
  useRowDrag(list, ".row", {
    places: placesFor,
    drop(from, to) {
      const places = placesFor(from);
      if (to < places[0].at) return void isFull();
      if (to > places.at(-1)!.at) return;
      const now = nearest(places, to).rows().map((i) => rows[i]);
      const heading = now.indexOf(null, 1);
      const key = rows[from]!;
      // Put on the tab bar, it is shown there.
      const joins = onTabs && parts.more.includes(key) && now.indexOf(key) < heading;
      change({ ...arrangedAs(kept, here, { first: now.slice(1, heading) as string[], more: now.slice(heading + 1) as string[] }), ...(joins && shown(key)) });
    },
    canInto: () => false,
    into() {},
  });
  const show = (key: string, on: boolean) => {
    if (on && parts.first.includes(key) && !fits(key)) return void isFull();
    change(on ? shown(key) : { hidden: [...kept.hidden, key] });
  };
  const rename = async (p: PluginPageOf) => {
    const own = said(p.plugin.package!.manifest.pages!.find(({ id }) => id === p.page.id)!.title);
    const typed = await prompt({
      title: tr("重命名页面"),
      label: tr("名字"),
      value: said(p.page.title),
      placeholder: own,
      hint: tr("留空则用默认名称：{{name}}", { name: own }),
      check: checkWidgetName,
      ok: tr("保存"),
    });
    if (typed !== null) name(keyOf(p), typed === own ? "" : typed);
  };
  const row = (e: Entry) => {
    if (e === MORE) {
      const it = { icon: <Icon of={Ellipsis} size={20} />, label: tr("更多") };
      if (!onTabs) return <Plain key={MORE} {...it} />;
      return <Switch key={MORE} {...it} sub={tr("上次打开的页面，再点弹出其余的")} on={tabs.on} onChange={(on) => tabs.change({ more: on })} />;
    }
    if (isPanel(e)) {
      const { manifest } = e.plugin.package!;
      return (
        <Switch
          key={pageKey(e)}
          icon={<PluginIcon k={e.plugin.package!} path={manifest.icon} />}
          label={installedName(manifest)}
          sub={e.panel.description ? said(e.panel.description) : tr("左栏中的面板")}
          on={!off.includes(e.key)}
          onChange={(on) => keepPanels({ hidden: on ? off.filter((k) => k !== e.key) : [...off, e.key] })}
        />
      );
    }
    const key = pageKey(e);
    const own = typeof e === "string";
    const theirs = !own && isPlugins(e) ? named(e) : undefined;
    const it = {
      icon: <PageIcon p={e} size={20} />,
      label: theirs?.title ?? pageTitle(e),
      sub: theirs ? (theirs.name === theirs.title ? undefined : theirs.name) : own || isPlugins(e) ? undefined : pickedBy(board, e),
    };
    const turned = behind || parts.first.includes(key) ? { on: shows(key), onChange: (on: boolean) => show(key, on) } : undefined;
    if (!own) return <EditedRow key={key} {...it} shown={turned} onEdit={() => (isPlugins(e) ? void rename(e) : onEdit(e))} />;
    return turned ? <Switch key={key} {...it} {...turned} /> : <Plain key={key} {...it} />;
  };
  const empty = <p className="part-empty">{tr("暂无页面，可拖到此处")}</p>;
  return (
    <div className="group settings reorderable" ref={list}>
      <div className="row part" data-fixed="">
        {onTabs ? tr("底部栏") : tr("左栏")}
        {onTabs && <small>{tr("最多 {{MAX}} 项", { MAX })}</small>}
      </div>
      {first.map(row)}
      {first.length === 0 && empty}
      <div className="row part" data-fixed="">
        {behind ? tr("更多") : tr("不在底部栏")}
      </div>
      {more.map(row)}
      {more.length === 0 && empty}
    </div>
  );
}

/** A row without a switch. */
function Plain({ icon, label, sub }: { icon: ReactNode; label: string; sub?: string }) {
  return (
    <div className="row">
      <div className="row-inner">
        {icon}
        <span className="folder-main">
          <span>{label}</span>
          {sub && <span className="folder-sub full">{sub}</span>}
        </span>
      </div>
    </div>
  );
}

/** The row of a filter's page, or a plugin's: its name turns it as the other rows do, where it can be `shown` or not; the button edits it. */
function EditedRow({ icon, label, sub, shown, onEdit }: { icon: ReactNode; label: string; sub?: string; shown?: { on: boolean; onChange(on: boolean): void }; onEdit(): void }) {
  const id = useId();
  return (
    <div className="row">
      <div className="row-inner">
        {icon}
        <label className="folder-main" htmlFor={id}>
          <span>{label}</span>
          {sub && <span className="folder-sub">{sub}</span>}
        </label>
        <Tip label={tr("编辑“{{name}}”", { name: label })}>
          <button className="icon-btn" onClick={onEdit}>
            <Icon of={Pencil} size={18} />
          </button>
        </Tip>
        {shown && (
          <Toggle.Root id={id} className="switch" checked={shown.on} onCheckedChange={shown.onChange}>
            <Toggle.Thumb />
          </Toggle.Root>
        )}
      </div>
    </div>
  );
}

/** What many go by, to be made pages at a tap (docs/ui/pages.md#添加), each with what it lists. */
const COMMON: [Filter, string][] = [
  [{ name: tr("今天"), due: "today" }, tr("已逾期和今天截止的")],
  [{ name: tr("明天"), due: "tomorrow" }, tr("明天截止的")],
  [{ name: tr("7 天内"), due: "week" }, tr("7 天内截止的，按天分组")],
  [STARRED, tr("标了星的")],
  [{ name: tr("收集箱"), direct: true }, tr("直接放在根目录、还没归类的")],
  [{ name: tr("等待中"), state: "waiting" }, tr("等前置完成、没到可做时间，或已暂停的")],
  [{ name: tr("很久没动"), idle: 30 }, tr("30 天没有改动过的")],
];

function AddPages({ onClose }: { onClose(): void }) {
  const { board } = useView();
  const saved = usePrefs().filters ?? [];
  const add = useAddPage();
  const [making, setMaking] = useState(false);
  if (making) return <NewPage onBack={() => setMaking(false)} onClose={onClose} />;
  // One kept that picks the same is offered by its own name, or is a page already.
  const common = COMMON.filter(([f]) => !saved.some((x) => sameFilter(savedFilter(board, x), savedFilter(board, f))));
  const others = saved.filter((f) => !f.page);
  const row = (f: Filter, sub: string | undefined, onClick: () => void) => (
    <button key={f.name} className="row" onClick={onClick}>
      <div className="row-inner">
        <PageIcon p={{ ...f, page: "" }} size={20} />
        <span className="folder-main">
          <span>{pageTitle({ ...f, page: "" })}</span>
          {sub && <span className="folder-sub">{sub}</span>}
        </span>
      </div>
    </button>
  );
  return (
    <Modal title={tr("添加筛选页面")} onClose={onClose}>
      {common.length > 0 && (
        <>
          <h2 className="group-title">{tr("常用")}</h2>
          <div className="group settings">{common.map(([f, sub]) => row(f, sub, () => add(ownFilter(board, f))))}</div>
        </>
      )}
      {others.length > 0 && (
        <>
          <h2 className="group-title">{tr("保存的筛选")}</h2>
          <div className="group settings">{others.map((f) => row(f, pickedBy(board, f), () => add(f)))}</div>
        </>
      )}
      <div className="group settings">
        <Action label={tr("自定义…")} onClick={() => setMaking(true)} />
      </div>
    </Modal>
  );
}

/** A filter picked anew to be a page, named after what it picks unless the user names it. */
function NewPage({ onBack, onClose }: { onBack(): void; onClose(): void }) {
  const { board } = useView();
  const saved = usePrefs().filters ?? [];
  const add = useAddPage();
  const [filter, setFilter] = useState<NextFilter>(ALL);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const named = cutFilterName(filterName(board, filter, [], true) || tr("全部"));
  const submit = () => {
    const c = checkNew(name.trim() ? name : named, saved);
    if (!c.ok) return setError(c.error);
    if (add({ name: c.value, ...keptFilter(filter) })) onClose();
  };
  return (
    <FilterPanel
      title={tr("自定义筛选页面")}
      filter={filter}
      set={(to) => setFilter({ ...filter, ...to })}
      due
      byBadges
      more
      head={
        <NameInput value={name} placeholder={named} error={error} onText={(s) => (setName(s), setError(""))} />
      }
      footer={
        <>
          <button type="button" className="text-btn" onClick={onBack}>
            {tr("取消")}
          </button>
          <button type="button" className="filled-btn" onClick={submit}>
            {tr("添加")}
          </button>
        </>
      }
      onBack={onBack}
      onClose={onClose}
    />
  );
}
