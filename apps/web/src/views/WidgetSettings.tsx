// The widgets' settings: a preview on top, then how they look. On Android those of the home-screen
// widgets (docs/android/widgets.md#小组件的设置); in the desktop app the desktop widget's, shown or not, with the
// same colours (docs/desktop.md#桌面小组件).

import { Check, ChevronDown, RefreshCw } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { Fragment, type ReactNode, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { useLocation, useSearchParams } from "wouter";
import { app, harmonyComputer } from "../api/http";
import { desktopWidget, widgetPageKey } from "../desktop";
import { type Hex, parseHex, roles } from "../domain/color";
import { dueKind, dueLabel, upperFirst } from "../domain/dates";
import { TEXT_SCALES, type WidgetDue, type WidgetFolders, type WidgetLook, type WidgetTextSize, type WidgetWeek, widgetColors } from "../domain/widget-look";
import { checkWidgetName } from "../domain/text";
import type { PlacedWidget, WidgetKind } from "../mobile";
import { switchOf } from "../mobile/widget-data";
import { setWidgetCard, setWidgetFilter, setWidgetLook } from "../mobile/widgets";
import { NextTodo } from "../native";
import { type WidgetFilter, chosenFilter, filterText, leftOut, readyIn, setFilter, setShown, showing, shownIn, useFilter, useShown, widgetFilter } from "../next-filter";
import { useKept } from "../kept";
import { useCountdown, useView, useWeekStart } from "../session";
import { useDark, useNativeLook } from "../theme";
import { ColorPicker } from "../ui/color-picker";
import { Seg, Select, Switch } from "../ui/controls";
import { ends } from "../ui/ends";
import { forUser, Modal, RootContext, SafeAreaContext, Tip, useFeedback } from "../ui/feedback";
import { Fold, FoldTitle } from "../ui/fold";
import { useMedia } from "../ui/hooks";
import { Icon, Onward, Plus, X } from "../ui/icons";
import { useTapOpens } from "../ui/menu";
import { setDesktopLook, useDesktopLook, useLockedInPlace, useThrough, useWidgetName } from "../widget";
import { setZoom, useZoom } from "../zoom";
import { useTimeGridOn } from "../prefs";
import { useGroupOpen } from "./closed-groups";
import { FilterPanel, calendarShows } from "./filter";
import { NameField } from "./name-field";
import { useTaskColor } from "./folder-look";
import { filterUrl } from "./nav";
import { PageIcon, pageTitle } from "./pages";
import { PAGES, PanelPageIcon, PanelPageName, useFilterPages, usePageTitle } from "./Panel";
import { addWidget } from "./pin-card";
import { CARDS_PAGE, CardName, CardPicks, NO_CARDS, useCardGroups } from "./plugin-cards";
import { installedName } from "./plugin-switches";
import { tr } from "../i18n";
import type { PluginCard } from "../api/types/PluginCard";
import type { Task } from "../api/types/Task";

const SIZES: [WidgetTextSize, string][] = [
  ["small", tr("小")],
  ["standard", tr("标准")],
  ["large", tr("大")],
];

type Choice = "system" | "auto" | "white" | "black" | "own";

const SHOWN: [Exclude<WidgetFolders, "auto">, string][] = [
  ["show", tr("显示")],
  ["hide", tr("不显示")],
];

/** What stays in sight of a desktop widget in the screen's edge. */
const LEFT_OUT: ["bar" | "tab", string][] = [
  ["bar", tr("短条")],
  ["tab", tr("标签", { context: "dock" })],
];

/** The desktop widget's tasks are two lines whatever its size: there `SHOWN` only. */
const FOLDERS: [WidgetFolders, string][] = [["auto", tr("自动")], ...SHOWN];

/** What the colours are chosen from, the same for the Android and the desktop widgets. */
type ColorLook = Pick<WidgetLook, "background" | "opacity" | "text">;

/** Which of `first`, white, black or one's own colour `color` is. */
const choice = (color: string): Choice => (color === "system" || color === "auto" || color === "white" || color === "black" ? color : "own");

/** A colour of one's own to start from, the widgets' green. */
const OWN: Hex = "#1b6b51";

export function WidgetSettings() {
  return app === "desktop" ? <DesktopWidget /> : <AndroidWidgets />;
}

function DesktopWidget() {
  const { snack } = useFeedback();
  const look = useDesktopLook();
  const size = useZoom("widget");
  const [widgets, setWidgets] = useState<Awaited<ReturnType<typeof desktopWidget.list>> | null>(null);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const widgets = await desktopWidget.list();
        if (active) setWidgets(widgets);
      } catch (e) {
        if (active) snack(forUser(tr("读取桌面小组件的设置"), e));
      }
    };
    const listening = desktopWidget.onChange(() => void refresh()).then(
      (unlisten) => {
        if (active) void refresh();
        return unlisten;
      },
      (e: unknown) => {
        if (active) snack(forUser(tr("监听桌面小组件的变动"), e));
      },
    );
    return () => {
      active = false;
      void listening.then((unlisten) => unlisten?.());
    };
  }, [snack]);
  const grid = useTimeGridOn();
  const { pages } = useFilterPages();
  const add = (page: string) => void desktopWidget.add(page).catch((e: unknown) => snack(forUser(tr("添加桌面小组件"), e)));
  const dock = (on: boolean) => {
    setWidgets((w) => w && { ...w, dock: on });
    void desktopWidget.dock(on).catch((e: unknown) => {
      setWidgets((w) => w && { ...w, dock: !on });
      snack(forUser(tr("设置贴边收起"), e));
    });
  };
  return (
    <>
      <h2 className="group-title">{tr("桌面上的小组件")}</h2>
      <div className="group settings widget-list">
        {widgets?.labels.map((label) => (
          <DesktopWidgetRow key={label} label={label} pinned={widgets.pinned.includes(label)} />
        ))}
        <AddWidget className="row" disabled={!widgets || widgets.full}>
          {PAGES.filter((p) => grid || p.path !== "/calendar/time").map((p) => (
            <DropdownMenu.Item key={p.path} className="menu-item" onSelect={() => add(p.path)}>
              <Icon of={p.icon} />
              {p.name}
            </DropdownMenu.Item>
          ))}
          {pages.map((f) => (
            <DropdownMenu.Item key={f.page} className="menu-item" onSelect={() => add(filterUrl(f.page))}>
              <PageIcon p={f} size={20} />
              {pageTitle(f)}
            </DropdownMenu.Item>
          ))}
        </AddWidget>
      </div>
      <div className="group settings">
        <Switch label={tr("贴边收起")} sub={tr("拖到屏幕边缘时收起，鼠标移过去展开")} on={widgets?.dock ?? true} disabled={!widgets} onChange={dock} />
        {widgets?.dock && (
          <div className="row">
            <div className="row-inner controls">
              {tr("收起时显示")}
              <span className="row-value">
                <Seg small label={tr("收起时显示")} items={LEFT_OUT} value={look.tab ? "tab" : "bar"} onChange={(v) => setDesktopLook({ ...look, tab: v === "tab" })} />
              </span>
            </div>
          </div>
        )}
        <Switch label={tr("快速添加栏")} sub={tr("关闭后点按顶部的 + 添加事项")} on={look.quickAdd} onChange={(quickAdd) => setDesktopLook({ ...look, quickAdd })} />
      </div>
      <Preview look={look} dark={useDark()} size={size} head={{ title: true, refresh: false, add: false }} folders={look.folders === "show"} due={look.due} desktop />
      <Colors look={look} change={(to) => setDesktopLook({ ...look, ...to })} />
      <TextSize value={size} onChange={(z) => void setZoom("widget", z).catch((e: unknown) => snack(forUser(tr("设置文字大小"), e)))} />
      <MoreLook has={ROWS}>
        <Rows folders={look.folders} items={SHOWN} due={look.due} change={(to) => setDesktopLook({ ...look, ...to })} />
      </MoreLook>
    </>
  );
}

const ROWS = [tr("文件夹"), tr("截止时间")];

/** What few change of the widgets' look, folded away under a title saying what it `has`. */
function MoreLook({ has, children }: { has: string[]; children: ReactNode }) {
  const { board } = useView();
  const [open, turn] = useGroupOpen(board.me, "widget-more", false);
  return (
    <>
      <FoldTitle label={tr("更多选项")} open={open} folded={has.join(tr("、"))} onToggle={turn} />
      <Fold open={open}>{children}</Fold>
    </>
  );
}

/** The list's last row, `className` as those above it, tapped to add a widget: `children`, a menu's items, what of. */
function AddWidget({ className, disabled, children }: { className: string; disabled?: boolean; children: ReactNode }) {
  const root = useContext(RootContext);
  const safe = useContext(SafeAreaContext);
  const [open, setOpen] = useState(false);
  const tap = useTapOpens(() => setOpen(true));
  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger className={className} disabled={disabled} {...tap.trigger}>
        <span className="row-inner">
          <Icon of={Plus} size={18} />
          <span className="row-name">{tr("添加小组件")}</span>
        </span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={root}>
        <DropdownMenu.Content className="menu" align="start" sideOffset={4} collisionBoundary={safe} {...tap.content}>
          <div className="menu-scroll" ref={ends}>
            {children}
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** A desktop widget, over every window if `pinned`: what it shows, and what it lists, tapped to pick that; a folder's page lists the
 * folder, whatever a filter says. */
function DesktopWidgetRow({ label, pinned }: { label: string; pinned: boolean }) {
  const { board } = useView();
  const [kept] = useKept(widgetPageKey(label));
  const path = kept ?? "/";
  const listing = path === "/";
  // By when what it lists is due only while it shows “接下来”: kept meanwhile for when it shows that again.
  const filter = useFilter(board, listing ? "next" : "calendar", label);
  const later = useShown(board.me, "later", label) || listing;
  const ended = useShown(board.me, "ended", label) || listing;
  const [picking, setPicking] = useState(false);
  const { snack } = useFeedback();
  const remove = () => void desktopWidget.remove(label).catch((e: unknown) => snack(forUser(tr("移除桌面小组件"), e)));
  // Heard of once done, as the list changes.
  const pin = (on: boolean) => void desktopWidget.pin(label, on).catch((e: unknown) => snack(forUser(tr("置顶"), e)));
  const [through, setThrough] = useThrough(label);
  const [locked, setLocked] = useLockedInPlace(label);
  const [named, rename] = useWidgetName(label);
  const marks = [pinned && tr("置顶"), through && tr("点击穿透"), locked && tr("锁定位置")].filter(Boolean).join(" · ");
  const filtered = PAGES.some((p) => p.path === path) && path !== CARDS_PAGE;
  const title = usePageTitle();
  const head = (
    <>
      <NameField name={named ?? ""} placeholder={title(path)} check={checkWidgetName} onName={(to) => rename(to || undefined)} />
      <div className="group settings filter-titled">
        <Switch label={tr("置顶")} sub={tr("始终显示在其他窗口上方")} on={pinned} onChange={pin} />
        <Switch label={tr("锁定位置")} sub={tr("无法拖动和改变大小")} on={locked} onChange={setLocked} />
        <Switch label={tr("点击穿透")} sub={tr("鼠标穿过小组件，操作其下方的桌面；小组件仅供查看")} on={through} onChange={setThrough} />
      </div>
    </>
  );
  return (
    <div className="row prop-split">
      <div className="row-inner">
        <button type="button" className="prop-main" onClick={() => setPicking(true)}>
          <PanelPageIcon path={path} />
          <span className="folder-main">
            <span>{named ?? <PanelPageName path={path} />}</span>
            {filtered ? (
              <span className="folder-sub">
                {filterText(board, filter, leftOut({ later, ended }))}
                {marks && ` · ${marks}`}
              </span>
            ) : (
              marks && <span className="folder-sub">{marks}</span>
            )}
          </span>
        </button>
        <Tip label={tr("移除小组件")}>
          <button type="button" className="icon-btn sm" onClick={remove}>
            <Icon of={X} size={18} />
          </button>
        </Tip>
      </div>
      {picking &&
        (filtered ? (
          <FilterPanel
            title={tr("小组件")}
            filter={filter}
            set={(to) => setFilter(board.me, listing ? "next" : "calendar", to, label)}
            due={listing}
            besides={listing ? undefined : { parts: calendarShows({ later, ended }), set: (part, on) => setShown(board.me, part, on, label) }}
            kept="pick"
            head={head}
            onClose={() => setPicking(false)}
          />
        ) : path === CARDS_PAGE ? (
          <CardPicks label={label} head={head} onClose={() => setPicking(false)} />
        ) : (
          <Modal title={tr("小组件")} onClose={() => setPicking(false)}>
            {head}
          </Modal>
        ))}
    </div>
  );
}

/** The look last chosen and its saving, a moment later: kept apart from the page, which may be left and
 * opened again before then. */
let chosen: WidgetLook | null = null;
let saving: number | undefined;

function AndroidWidgets() {
  const { snack } = useFeedback();
  const [look, setLook] = useState(chosen);
  const dark = useMedia("(prefers-color-scheme: dark)");
  const weekStart = useWeekStart();
  /** Whether a widget of a week's days is on the home screen, `week` being theirs alone. */
  const [weeks, setWeeks] = useState(false);
  useEffect(() => {
    if (!chosen) NextTodo.widgetLook().then(setLook, (e: unknown) => snack(forUser(tr("读取小组件的外观"), e)));
  }, [snack]);
  if (!look) return null;
  // The preview at once, the widgets a moment after the last change: dragging redraws them once.
  const change = (to: Partial<WidgetLook>) => {
    const next = { ...look, ...to };
    chosen = next;
    setLook(next);
    clearTimeout(saving);
    saving = window.setTimeout(
      () =>
        void setWidgetLook(next).catch((e: unknown) => {
          // Opened again, the page shows what the widgets have.
          if (chosen === next) chosen = null;
          snack(forUser(tr("设置小组件的外观"), e));
        }),
      300,
    );
  };
  return (
    <>
      <PlacedWidgets onRead={(widgets) => setWeeks(widgets.some((w) => w.kind === "week" || w.kind === "timeline"))} />
      <Preview look={look} dark={dark} size={look.size} head={look} folders={look.folders === "show"} due={look.due} />
      <Colors look={look} change={change} />
      <TextSize value={look.size} onChange={(size) => change({ size })} />
      <MoreLook has={[tr("标题栏"), ...ROWS, ...(weeks ? [tr("“一周”的日子")] : [])]}>
        <h2 className="group-title">{tr("标题栏")}</h2>
        <div className="group settings">
          <Switch label={tr("标题")} sub={tr("点按切换文件夹，点右侧空白处打开 App")} on={look.title} onChange={(title) => change({ title })} />
          <Switch label={tr("刷新按钮")} sub={tr("关闭后仍将定时自动刷新")} on={look.refresh} onChange={(refresh) => change({ refresh })} />
          <Switch label={tr("添加按钮")} sub={tr("“日程”无添加按钮")} on={look.add} onChange={(add) => change({ add })} />
        </div>
        <Rows folders={look.folders} items={FOLDERS} due={look.due} change={change} />
        {weeks && (
          <>
            <h2 className="group-title">{tr("“一周”的日子")}</h2>
            <div style={{ margin: "0 16px 16px" }}>
              <Seg<WidgetWeek>
                label={tr("“一周”的日子")}
                items={[
                  ["today", tr("从今天起 7 天")],
                  ["week", weekStart === "sunday" ? tr("本周日到周六") : tr("本周一到周日")],
                ]}
                value={look.week}
                onChange={(week) => change({ week })}
              />
            </div>
          </>
        )}
      </MoreLook>
    </>
  );
}

/** The panel pages showing what each kind of widget does, for their icons, and but for a card's, their names. */
const PAGE_OF: Record<WidgetKind, (typeof PAGES)[number]> = { next: PAGES[0], agenda: PAGES[1], week: PAGES[2], month: PAGES[3], timeline: PAGES[4], card: PAGES[5] };

const KINDS: WidgetKind[] = ["next", "agenda", "week", "timeline", "month", "card"];

const kindName = (kind: WidgetKind) => (kind === "card" ? tr("插件卡片", { context: "widget" }) : PAGE_OF[kind].name);

/** The widgets on the home screen, a row each saying what it lists, tapped to pick that
 * (docs/android/widgets.md#小组件的设置); those of a kind numbered as they were put there. `onRead` hears which they are. */
function PlacedWidgets({ onRead }: { onRead(widgets: PlacedWidget[]): void }) {
  const { board } = useView();
  const { snack, confirm } = useFeedback();
  const [widgets, setWidgets] = useState<PlacedWidget[] | null>(null);
  const [adds, setAdds] = useState(false);
  // Those there as one was last added from here: a card widget not among them is to have its card picked.
  const had = useRef<PlacedWidget["id"][] | null>(null);
  const [picking, setPicking] = useState<PlacedWidget["id"] | null>(null);
  // Asked for by a widget (`?widget=<id>`): a HarmonyOS card widget tapped to pick its card.
  const [location, navigate] = useLocation();
  const [params] = useSearchParams();
  const asked = params.get("widget");
  const groups = useCardGroups();
  const { pages } = useFilterPages();
  // Read again as the app comes back, a widget put on the home screen or taken off meanwhile.
  const [round, setRound] = useState(0);
  const read = useEffectEvent(onRead);
  useEffect(() => {
    let active = true;
    NextTodo.widgets().then(
      ({ widgets, adds = false }) => {
        if (!active) return;
        setWidgets(widgets);
        read(widgets);
        setAdds(adds);
        const added = had.current && widgets.find((w) => w.kind === "card" && !w.card && !had.current!.includes(w.id));
        if (!added) return;
        had.current = null;
        setPicking(added.id);
      },
      (e: unknown) => snack(forUser(tr("读取桌面上的小组件"), e)),
    );
    const shown = () => document.visibilityState === "visible" && setRound((r) => r + 1);
    document.addEventListener("visibilitychange", shown);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", shown);
    };
  }, [snack, round]);
  if (!widgets) return null;
  const chosen = picking === null ? widgets.find((w) => String(w.id) === asked) : widgets.find((w) => w.id === picking);
  const close = () => {
    setPicking(null);
    if (asked !== null) navigate(location, { replace: true });
  };
  const add = async (kind: WidgetKind) => {
    had.current = widgets.map((w) => w.id);
    if (await addWidget(kind, confirm)) setRound((r) => r + 1);
  };
  const cardName = ({ plugin, name }: NonNullable<PlacedWidget["card"]>) => {
    const group = groups.find((g) => g.plugin.id === plugin);
    const card = group?.cards.find((c) => c.name === name);
    return group && card ? `${installedName(group.plugin.package!.manifest)} · ${card.title}` : tr("已不在");
  };
  const pickCard = (w: PlacedWidget, c: PluginCard) => {
    setWidgets(widgets.map((x) => (x.id === w.id ? { ...x, card: { plugin: c.plugin, name: c.name } } : x)));
    close();
    setWidgetCard(w.id, c.plugin, c.name).catch((e: unknown) => {
      snack(forUser(tr("设置小组件的卡片"), e));
      setRound((r) => r + 1);
    });
  };
  const rename = (w: PlacedWidget, name: string | undefined) => {
    // As the page closes too, after the widgets were read again maybe.
    setWidgets((all) => all && all.map((x) => (x.id === w.id ? { ...x, name } : x)));
    NextTodo.setWidgetName({ id: w.id, ...(name !== undefined && { name }) }).catch((e: unknown) => {
      snack(forUser(tr("设置小组件的名字"), e));
      setRound((r) => r + 1);
    });
  };
  const show = (w: PlacedWidget, to: Pick<PlacedWidget, "later" | "titled" | "ended">) => {
    setWidgets(widgets.map((x) => (x.id === w.id ? { ...x, ...to } : x)));
    NextTodo.setWidgetShows({ id: w.id, ...to }).catch((e: unknown) => {
      snack(forUser(tr("设置小组件显示的内容"), e));
      setRound((r) => r + 1);
    });
  };
  // Those of a kind numbered as they were put there.
  const kindOf = (w: PlacedWidget) => {
    const kind = widgets.filter((x) => x.kind === w.kind);
    return kind.length > 1 ? `${kindName(w.kind)} ${kind.indexOf(w) + 1}` : kindName(w.kind);
  };
  const nameField = (w: PlacedWidget) => <NameField key={w.id} name={w.name ?? ""} placeholder={kindOf(w)} check={checkWidgetName} onName={(to) => rename(w, to || undefined)} />;
  const list = (w: PlacedWidget, filter: string | undefined) => {
    setWidgets(widgets.map((x) => (x.id === w.id ? { ...x, filter } : x)));
    setWidgetFilter(board, w.id, filter).catch((e: unknown) => {
      snack(forUser(tr("设置小组件的筛选"), e));
      setRound((r) => r + 1);
    });
  };
  const pick = (w: PlacedWidget, to: Partial<WidgetFilter>) => list(w, chosenFilter({ ...widgetFilter(board, w.filter), ...to }));
  const lists = (w: PlacedWidget) => {
    const of = shownIn(w.filter);
    if (!of) return filterText(board, widgetFilter(board, w.filter), leftOut({ later: w.later, ended: w.titled === false || w.ended }));
    return "card" in of ? cardName(of.card) : (pages.find((f) => f.page === of.page)?.name ?? tr("已不在"));
  };
  // Of “接下来” alone: a filter's page and a plugin's card list what can be done and what can't yet, not by the day.
  const showInstead = (w: PlacedWidget) => {
    const items = [
      ...pages.map((f): [string, string] => [showing({ page: f.page }), f.name]),
      ...groups.flatMap(({ cards }) => cards.filter((c) => c.tasks || c.rows).map((c): [string, string] => [showing({ card: c }), cardName(c)])),
    ];
    const of = shownIn(w.filter);
    if (w.kind !== "next" || (!of && !items.length)) return null;
    const there = items.some(([shown]) => shown === w.filter);
    return (
      <>
        <div className="group settings filter-titled">
          <Select
            look="row"
            label={tr("显示内容")}
            items={[["", tr("接下来")], ...items, ...(of && !there ? [[w.filter!, tr("已不在")] satisfies [string, string]] : [])]}
            value={of ? w.filter! : ""}
            onChange={(to) => list(w, to || undefined)}
          />
        </div>
        {there && <p className="group-note">{of && "card" in of ? tr("由插件列出，顺序由插件决定，等待中的也在内。") : tr("与该页面一致：可做的在前，等待中的在后。修改筛选请到该页面。")}</p>}
      </>
    );
  };
  return (
    <>
      <h2 className="group-title">{tr("桌面上的小组件", { context: "android" })}</h2>
      <div className="group settings">
        {widgets.length ? (
          widgets.map((w) => (
            <button key={w.id} className="row pick" onClick={() => setPicking(w.id)}>
              <div className="row-inner">
                <Icon of={PAGE_OF[w.kind].icon} size={18} />
                <span className="row-name">{w.name ?? kindOf(w)}</span>
                <span className="row-value long">{w.kind !== "card" ? lists(w) : w.card ? cardName(w.card) : tr("未选择")}</span>
                <Onward />
              </div>
            </button>
          ))
        ) : (
          <div className="row">
            <div className="row-inner muted">{tr("桌面上暂无 NextTodo 小组件")}</div>
          </div>
        )}
        {adds && (
          <AddWidget className="row pick">
            {KINDS.map((kind) => (
              <DropdownMenu.Item key={kind} className="menu-item" onSelect={() => void add(kind).catch((e: unknown) => snack(forUser(tr("添加桌面小组件"), e)))}>
                <Icon of={PAGE_OF[kind].icon} />
                {kindName(kind)}
              </DropdownMenu.Item>
            ))}
          </AddWidget>
        )}
      </div>
      <p className="group-note">
        {widgets.length
          ? tr("点按小组件的标题可切换文件夹。")
          : harmonyComputer
            ? tr("右键点按桌面上的 NextTodo 图标，从“卡片”中添加。")
            : app === "harmony"
              ? tr("在手机桌面长按 NextTodo 图标，从“卡片”中添加。")
              : tr("在手机桌面长按空白处或双指捏合，从“小组件”中添加 NextTodo。")}
      </p>
      {chosen?.kind === "card" ? (
        <Modal title={tr("选择卡片")} onClose={close}>
          {nameField(chosen)}
          {groups.length ? (
            groups.map(({ plugin, cards }) => (
              <Fragment key={plugin.id}>
                <h2 className="group-title">{installedName(plugin.package!.manifest)}</h2>
                <div className="group">
                  {cards.map((c) => {
                    const here = chosen.card?.plugin === c.plugin && chosen.card.name === c.name;
                    return (
                      <button key={c.name} className="row" aria-current={here || undefined} onClick={() => pickCard(chosen, c)}>
                        <div className="row-inner">
                          <CardName card={c} />
                          {here && <Icon of={Check} size={20} />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </Fragment>
            ))
          ) : (
            <p className="empty">{NO_CARDS}</p>
          )}
        </Modal>
      ) : (
        chosen && (
          <FilterPanel
            title={tr("小组件")}
            filter={widgetFilter(board, chosen.filter)}
            set={(to) => pick(chosen, to)}
            due={chosen.kind === "next"}
            kept="pick"
            bare={!!shownIn(chosen.filter)}
            besides={
              chosen.later === undefined
                ? undefined
                : { parts: calendarShows({ later: chosen.later, ended: chosen.titled ? chosen.ended : undefined }), set: (part, on) => show(chosen, { [part]: on }) }
            }
            head={
              <>
                {nameField(chosen)}
                {showInstead(chosen)}
                {chosen.titled !== undefined && (
                  <div className="group settings filter-titled">
                    <Switch label={tr("显示标题")} sub={tr("关闭后格子里只画小圆点，点某一天列出那天的事项")} on={chosen.titled} onChange={(on) => show(chosen, { titled: on })} />
                  </div>
                )}
              </>
            }
            onClose={close}
          />
        )
      )}
    </>
  );
}

/** The background's colour and opacity, and the text's colour. */
function Colors({ look, change }: { look: ColorLook; change(to: Partial<ColorLook>): void }) {
  const colors = (key: "background" | "text", first: [Choice, string]) => {
    const value = look[key];
    const own = parseHex(value);
    return (
      <>
        <div style={{ margin: "0 16px" }}>
          <Seg<Choice>
            label={key === "background" ? tr("背景颜色") : tr("文字颜色")}
            items={[first, ["white", tr("白色")], ["black", tr("黑色")], ["own", tr("自定义")]]}
            value={choice(value)}
            onChange={(c) => change({ [key]: c === "own" ? OWN : c })}
          />
        </div>
        {own && (
          <div className="widget-picker">
            <ColorPicker value={own} onChange={(c) => change({ [key]: c })} />
          </div>
        )}
      </>
    );
  };
  return (
    <>
      <h2 className="group-title">{tr("背景颜色")}</h2>
      {colors("background", ["system", app === "desktop" ? tr("跟随主题") : tr("跟随系统")])}
      {/* HarmonyOS's home screen puts a ground of its own under a card: no wallpaper shows through. */}
      {app !== "harmony" && <div className="group settings">
        <label className="row">
          <div className="row-inner">
            <span className="row-name">{tr("不透明度")}</span>
            <input
              className="range"
              type="range"
              min={0}
              max={100}
              step={5}
              value={look.opacity}
              aria-valuetext={`${look.opacity}%`}
              onChange={(e) => change({ opacity: Number(e.target.value) })}
            />
            <span className="row-value range-value">{look.opacity}%</span>
          </div>
        </label>
      </div>}
      <h2 className="group-title">{tr("文字颜色")}</h2>
      {colors("text", ["auto", tr("自动")])}
    </>
  );
}

/** Whether tasks have a line with their folder, chosen from `items`, and how due dates are written. */
function Rows<F extends WidgetFolders>({
  folders,
  items,
  due,
  change,
}: {
  folders: F;
  items: [F, string][];
  due: WidgetDue;
  change(to: { folders?: F; due?: WidgetDue }): void;
}) {
  return (
    <>
      <h2 className="group-title">{tr("文件夹")}</h2>
      <div style={{ margin: "0 16px" }}>
        <Seg<F> label={tr("文件夹")} items={items} value={folders} onChange={(f) => change({ folders: f })} />
      </div>
      {folders === "auto" && <p className="group-note">{tr("小组件高度足够时，事项下方显示所在的文件夹；在“接下来”“一周”中，颜色已能区分文件夹时不显示。")}</p>}
      <h2 className="group-title">{tr("截止时间")}</h2>
      <div style={{ margin: "0 16px" }}>
        <Seg<WidgetDue>
          label={tr("截止时间")}
          items={[
            ["follow", tr("跟随“倒数日”")],
            ["date", tr("日期")],
            ["countdown", tr("剩余天数")],
          ]}
          value={due}
          onChange={(d) => change({ due: d })}
        />
      </div>
      {due === "follow" && <p className="group-note">{tr("与 App 一致，按倒数日插件显示。")}</p>}
    </>
  );
}

function TextSize({ value, onChange }: { value: WidgetTextSize; onChange(size: WidgetTextSize): void }) {
  return (
    <>
      <h2 className="group-title">{tr("文字大小")}</h2>
      <div style={{ margin: "0 16px 16px" }}>
        <Seg<WidgetTextSize> label={tr("文字大小")} items={SIZES} value={value} onChange={onChange} />
      </div>
    </>
  );
}

/** The “接下来” widget as `look` has it, its first three tasks, over a wallpaper half light and half
 * dark: how the opacity and the text colour come out on either. As the system or the app is light or
 * dark, as the widgets are. */
function Preview({
  look,
  dark,
  size,
  head,
  folders,
  due: written,
  desktop = false,
}: {
  look: ColorLook;
  dark: boolean;
  size: WidgetTextSize;
  head: Pick<WidgetLook, "title" | "refresh" | "add">;
  /** Whether tasks have a second line with their folder. */
  folders: boolean;
  due: WidgetDue;
  /** The desktop's widget: in its colour as the theme's, glass's is its backdrop. */
  desktop?: boolean;
}) {
  const { board } = useView();
  const filter = widgetFilter(board);
  const tasks = readyIn(board, filter).slice(0, 3);
  const c = widgetColors(look, dark, useNativeLook());
  const taskColor = useTaskColor();
  const counts = useCountdown();
  const countdown = (t: Task) => (written === "follow" ? counts(t) : written === "countdown");
  const now = new Date();
  const headed = head.title || head.refresh || head.add;
  const switches = head.title && !desktop && switchOf(board, filter, true).folders.length > 0;
  return (
    <div className="widget-stage" aria-label={tr("小组件预览")} role="img">
      <div className="widget-wall">
        <div
          className={`widget-card${desktop && look.background === "system" ? " themed" : ""}`}
          style={{
            paddingTop: headed ? 0 : 10,
            "--w-bg": c.background,
            "--w-opacity": look.opacity / 100,
            color: c.text,
            "--scale": TEXT_SCALES[size],
            "--w-divider": c.divider,
            "--w-primary": c.primary,
            // HarmonyOS's cards are in the system's font whatever the theme's (docs/harmonyos.md).
            fontFamily: app === "harmony" ? "sans-serif" : undefined,
          }}
        >
          {headed && (
            <div className={`widget-head${head.title ? "" : " low"}`}>
              <b>
                {head.title && tr("接下来")}
                {switches && <ChevronDown size={18} strokeWidth={1.8} color={c.secondary} />}
              </b>
              <span className="widget-buttons" style={{ color: c.secondary }}>
                {head.refresh && <Icon of={RefreshCw} size={18} />}
                {head.add && <Icon of={Plus} size={20} />}
              </span>
            </div>
          )}
          {tasks.length ? (
            tasks.map((t) => {
              // As the widget shows it (docs/design/dates.md#后续的截止).
              const by = board.dueBy().get(t.id);
              const dated = t.due ? { ...t, due: t.due } : by;
              const kind = dated && dueKind(dated.due, now);
              const hex = taskColor(t);
              const meta = (
                <>
                  {dated && (
                    <span className="widget-meta" style={{ color: kind === "overdue" ? c.overdue : kind === "today" ? c.today : c.secondary }}>
                      {t.due ? "" : tr("后续 ")}
                      {upperFirst(dueLabel(dated.due, now, countdown(dated)))}
                    </span>
                  )}
                  {t.due && by && (
                    <span className="widget-meta" style={{ color: c.today, fontWeight: 500 }}>
                      {tr("晚于后续")}
                    </span>
                  )}
                </>
              );
              return (
                <div key={t.id} className="widget-row">
                  <span className="widget-circle" style={hex ? { "--w-primary": roles(hex)[c.tone] } : undefined} />
                  {folders ? (
                    <span className="widget-lines">
                      <span className="widget-title">{t.title}</span>
                      <span className="widget-sub">
                        <span className="widget-place" style={{ color: c.secondary }}>
                          {t.folder_id && board.place(t.folder_id)}
                        </span>
                        {meta}
                      </span>
                    </span>
                  ) : (
                    <>
                      <span className="widget-title">{t.title}</span>
                      {meta}
                    </>
                  )}
                </div>
              );
            })
          ) : (
            <div className="widget-note" style={{ color: c.secondary }}>
              {tr("暂无可做的事项")}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
