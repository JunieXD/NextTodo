// The plugins installed on the account (docs/ui/settings.md#插件): listed below the built-in ones, added from
// the community list, GitHub or a package, each with a page of what it is, what it may do and where it is on.

import { BadgeCheck, CalendarCheck, ChartColumn, ChevronLeft, ChevronRight, Download, ExternalLink, Gamepad2, LayoutGrid, LoaderCircle, type LucideIcon, Palette, Plug, Shapes, Star, Timer, Wrench } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "wouter";
import { v7 as uuidv7 } from "uuid";
import { ApiError, api, desktopOs, fetchScreenshot, fileRequest, serverUrl, webLocal } from "../api/http";
import type { AiUse } from "../api/types/AiUse";
import type { Category } from "../api/types/Category";
import type { CheckedPackage } from "../api/types/CheckedPackage";
import type { CommunityList } from "../api/types/CommunityList";
import type { Counted } from "../api/types/Counted";
import type { Enabled } from "../api/types/Enabled";
import type { FileId } from "../api/types/FileId";
import type { FolderId } from "../api/types/FolderId";
import type { ListedPlugin } from "../api/types/ListedPlugin";
import type { Localized } from "../api/types/Localized";
import type { Manifest } from "../api/types/Manifest";
import type { PanelAt } from "../api/types/PanelAt";
import type { Package } from "../api/types/Package";
import type { PluginId } from "../api/types/PluginId";
import type { PluginCheckFailure } from "../api/types/PluginCheckFailure";
import type { PluginRepository } from "../api/types/PluginRepository";
import type { Previous } from "../api/types/Previous";
import { thisDevice, thisKind } from "../devices";
import { Rejected } from "../domain/apply";
import { acts } from "../domain/calls";
import { dateOf, formatEnded } from "../domain/dates";
import { defaultOn, official } from "../domain/plugins";
import { holds } from "../domain/search";
import { useErrors } from "../plugins/errors";
import { usePackageImage, usePackageText } from "../plugins/shown";
import { USER_SECTIONS, introductionOf } from "../plugins/readme";
import { useRunning } from "../plugins/here";
import { supports } from "../plugins/on-device";
import { useSession, useView } from "../session";
import { Cut, Fold, FoldTitle } from "../ui/fold";
import { useReveal } from "../ui/reveal";
import { useGroupOpen } from "./closed-groups";
import * as local from "../local";
import { Action, CheckRow, Info, Select, Switch } from "../ui/controls";
import { useUpdateNextTodo } from "./About";
import { PluginAiUsage } from "./AiUsage";
import { PanelSwitches } from "./PluginPanels";
import { Modal, Tip, forUser, useFeedback } from "../ui/feedback";
import { Help, helpWith, openHelp } from "../ui/help";
import { useMedia } from "../ui/hooks";
import { Bell, Icon, Puzzle, Search, X } from "../ui/icons";
import { Description } from "../ui/lazy-markdown";
import type { Base } from "../ui/Markdown";
import { BETWEEN, language, tr } from "../i18n";
import { sizeLabel } from "./attachments";
import { FolderGlyph, placeBesideGlyph } from "./folder-look";
import { PictureViewer } from "./picture-viewer";
import { pluginPageUrl, pluginSettingsUrl, pluginUrl, settingsUrl } from "./nav";
import { FolderPicker } from "./pickers";
import { PluginIcon } from "./PluginPages";
import { EnableGroup, PluginRow, added, allows, caution, installedName, isAdded, said } from "./plugin-switches";

const kinds = (m: Manifest) => m.screens.map((k) => (k === "phone" ? tr("手机") : tr("电脑"))).join(tr("、"));

export function InstalledGroup() {
  const { board } = useView();
  const installed = board.snapshot.plugins.flatMap((p) => (p.package ? [{ id: p.id, k: p.package }] : []));
  const [open, turn] = useGroupOpen(board.me, "plugins-installed");
  if (!installed.length) return null;
  const about = (k: Package) => {
    if (k.blocked) return tr("已停用：在停用名单上");
    if (!supports(k.manifest.api)) return tr("须更新 NextTodo 后使用");
    if (k.pending) return tr("有新版本 {{version}}，须确认后更新", { version: k.pending.manifest.version });
    return said(k.manifest.description);
  };
  return (
    <>
      <FoldTitle label={tr("已安装")} open={open} count={tr("{{count}} 个", { count: installed.length, context: "plugins" })} onToggle={turn} />
      <Fold open={open}>
        <UpdateAll />
        <div className="group settings">
          {installed.map(({ id, k }) => (
            <PluginRow key={id} id={id} name={installedName(k.manifest)} about={about(k)} icon={<PluginIcon k={k} path={k.manifest.icon} size={24} />} blocked={!!k.blocked} />
          ))}
        </div>
      </Fold>
    </>
  );
}

/** A row to update all the plugins whose new versions wait for the user to agree to, should there be a few that this
 * NextTodo can run: what each asks for more is listed, to leave any of them out (docs/ui/settings.md#插件). */
function UpdateAll() {
  const { board } = useView();
  const { store } = useSession();
  const { snack } = useFeedback();
  const [open, setOpen] = useState(false);
  // Those left out, by the version.
  const [left, setLeft] = useState<ReadonlySet<FileId>>(new Set());
  const waiting = board.snapshot.plugins.flatMap(({ id, package: k }) => {
    if (!k?.pending || !supports(k.pending.manifest.api)) return [];
    const [had, to] = [k.manifest, k.pending];
    return [{ id, had, to, more: [...allows(to.manifest, had), ...adds(to.manifest, had)].filter(isAdded) }];
  });
  if (waiting.length < 2) return null;
  const picked = waiting.filter((w) => !left.has(w.to.file));
  const tick = (file: FileId) => setLeft((s) => new Set(s.has(file) ? [...s].filter((f) => f !== file) : [...s, file]));
  const close = () => (setOpen(false), setLeft(new Set()));
  const update = () => {
    close();
    // Each a change of its own: one turned down leaves the others updated.
    const failed = picked.flatMap(({ id, had, to }) => {
      try {
        store.commit([{ op: "plugin.install", plugin: id, manifest: to.manifest, file: to.file, size: to.size }]);
        return [];
      } catch (e) {
        if (!(e instanceof Rejected)) throw e;
        return [tr("“{{name}}”更新失败：{{reason}}", { name: installedName(had), reason: e.message })];
      }
    });
    const done = picked.length - failed.length;
    snack([...(done ? [tr("已更新 {{count}} 个插件", { count: done })] : []), ...failed].join(tr("，")));
  };
  const footer = (
    <>
      <button className="text-btn" onClick={close}>
        {tr("取消")}
      </button>
      <button className="filled-btn" disabled={!picked.length} onClick={update}>
        {tr("更新")}
      </button>
    </>
  );
  return (
    <>
      <div className="group settings">
        <Action label={tr("全部更新")} sub={tr("{{count}} 个插件有新版本，须确认后更新", { count: waiting.length })} onClick={() => setOpen(true)} />
      </div>
      {open && (
        <Modal title={tr("更新 {{count}} 个插件？", { count: picked.length })} onClose={close} footer={footer}>
          <div className="group settings">
            {waiting.map(({ id, had, to, more }) => (
              <CheckRow key={id} name={installedName(had)} ticked={!left.has(to.file)} onTick={() => tick(to.file)}>
                <span className="folder-main">
                  <span>{tr("{{name}} {{from}} → {{to}}", { name: installedName(had), from: had.version, to: to.manifest.version })}</span>
                  {(more.length ? more : [tr("无新增权限")]).map((m) => (
                    <span key={m} className="folder-sub full">
                      {m}
                    </span>
                  ))}
                </span>
              </CheckRow>
            ))}
          </div>
          <p className="group-note">
            {[...new Set(picked.flatMap((w) => (w.more.length ? [caution(w.to.manifest)] : [])))].map((c) => (
              <Fragment key={c}>
                {c}
                <br />
              </Fragment>
            ))}
          </p>
        </Modal>
      )}
    </>
  );
}

/** Whether plugins can come from GitHub here: not in the browser's local mode, whose server can't download
 * them (docs/design/plugins/install.md). */
const fromGitHub = () => !(webLocal && local.inLocalMode());

const CATEGORIES: [Category, string, LucideIcon][] = [
  ["view", tr("视图"), LayoutGrid],
  ["focus", tr("专注"), Timer],
  ["habit", tr("习惯"), CalendarCheck],
  ["stats", tr("统计"), ChartColumn],
  ["reminder", tr("提醒"), Bell],
  ["integration", tr("集成"), Plug],
  ["theme", tr("主题"), Palette],
  ["tool", tr("工具"), Wrench],
  ["entertainment", tr("娱乐"), Gamepad2],
  ["other", tr("其他"), Shapes],
];

/** Marks a plugin of NextTodo's own: in colour, apart from the categories, which it comes before. */
const Official = () => (
  <span className="m-tag badge-primary">
    <Icon of={BadgeCheck} size={12} />
    {tr("官方")}
  </span>
);

export function AddPluginPage() {
  const install = useInstall();
  const { prompt } = useFeedback();
  const [location, navigate] = useLocation();
  const [params] = useSearchParams();
  const github = fromGitHub();
  // Opened by a link to install it (`/plugins/add?repo=`): once, as it asks.
  const linked = params.get("repo");
  const follow = useEffectEvent((repo: string) => {
    navigate(location, { replace: true });
    if (github) install.fromRepo(repo, "github");
  });
  // Each link once, though an effect may run twice (React's StrictMode).
  const followed = useRef<string | null>(null);
  useEffect(() => {
    if (linked === followed.current) return;
    followed.current = linked;
    if (linked !== null) follow(linked);
  }, [linked]);
  const ask = async () => {
    const repo = await prompt({
      title: tr("从 GitHub 安装"),
      label: tr("仓库地址"),
      placeholder: tr("https://github.com/所有者/仓库名"),
      ok: tr("安装"),
      check: (s) => (s.trim() ? { ok: true, value: s.trim() } : { ok: false, error: tr("请输入仓库地址") }),
    });
    if (repo !== null) install.fromRepo(repo, "github");
  };
  const checking = (key: string) => (install.busy === key ? tr("正在检查") : undefined);
  return (
    <>
      <div className="group settings">
        {github && <Action label={tr("从 GitHub 安装")} value={checking("github")} onClick={() => void ask()} />}
        <Action label={tr("从文件安装")} value={checking("file")} onClick={() => install.pick()} />
      </div>
      <p className="group-note">
        {tr("社区插件未经审核，请仅安装可信作者的插件。")}
        {github ? (
          <>
            {BETWEEN}
            {tr("标有“官方”的由 NextTodo 开发。")}
          </>
        ) : (
          <>
            <br />
            {tr("网页的本机模式仅可从文件安装插件。")}
          </>
        )}
      </p>
      {github && <Community checking={checking} onPick={(p) => install.fromRepo(p.repository ?? p.id, p.id, said(p.name))} />}
      {install.element}
    </>
  );
}

/** Who made plugin `id`, as its `m` says; marked where that is NextTodo. */
const Author = ({ id, m }: { id: PluginId; m: Manifest }) => (
  <>
    {m.author.name} {official(id) && <Official />}
  </>
);

/** A line of small print: its parts, those there are, ` · ` between them. */
const dotted = (parts: ReactNode[]) => parts.filter((p) => p != null && p !== false).flatMap((p, i) => (i ? [" · ", p] : [p]));

/** A count by its icon, `⤓ 1,234`: in short, `1.2万`, once large. */
function Count({ of, n, said }: { of: LucideIcon; n: number; said: string }) {
  return (
    <span className="count" role="img" aria-label={said}>
      <Icon of={of} size={12} />
      {new Intl.NumberFormat(language, { notation: "compact" }).format(n)}
    </span>
  );
}

const downloadsOf = (n: number) => <Count key="downloads" of={Download} n={n} said={tr("下载 {{count}} 次", { count: n })} />;
const starsOf = (n: number) => <Count key="stars" of={Star} n={n} said={tr("{{count}} 个星标", { count: n })} />;
/** `12月10日`, `added` a `YYYY-MM-DD` day. */
const addedOn = (added: string) => dateOf(new Date(`${added}T12:00`), new Date());

/** Who made `p`: the GitHub user whose repository it is, as the list checks, the name as GitHub writes it once
 * counted; the devices it is only for, what the server counted of it, and a day: when it joined the list, sorted by
 * that or not counted yet; else when it came out last. */
function about(p: ListedPlugin, order: Order) {
  const only = p.screens.length === 1 && (p.screens[0] === "phone" ? tr("仅手机") : tr("仅电脑"));
  const day = order === "added" || !p.stats ? tr("{{date}}加入", { date: addedOn(p.added) }) : tr("{{date}}更新", { date: dateOf(new Date(p.stats.released), new Date()) });
  return dotted([(p.repository ?? p.id).split("/")[0], only, p.stats && downloadsOf(p.stats.downloads), p.stats && starsOf(p.stats.stars), day]);
}

/** What the community list is sorted by: the most first, the newest of the same first; those not counted yet
 * last. */
type Order = keyof Counted | "added";
const ORDERS: [Order, string][] = [
  ["downloads", tr("下载最多")],
  ["stars", tr("星标最多")],
  ["released", tr("最近更新")],
  ["added", tr("最新加入")],
];

const byOrder = (order: Order) => (a: ListedPlugin, b: ListedPlugin) =>
  (order === "added" ? 0 : (b.stats?.[order] ?? -1) - (a.stats?.[order] ?? -1)) || b.added.localeCompare(a.added);

/** The community list as last read while the app runs, and from which server: shown at once when the page is
 * opened again on that server, while it is read anew. */
let lastListed: { server: string; plugins: ListedPlugin[] } | null = null;

/** What the community list is narrowed to: those of a category, or NextTodo's own. */
type Of = Category | "official";
const isOf = (p: ListedPlugin, of: Of) => (of === "official" ? official(p.id) : p.categories.includes(of));

/** How many of the community list show at first, and more each time. */
const AT_ONCE = 20;

/** The community list: searched, narrowed and sorted as picked. */
function Community({ checking, onPick }: { checking(key: string): string | undefined; onPick(p: ListedPlugin): void }) {
  const [, navigate] = useLocation();
  const { board } = useView();
  const [list, setList] = useState(() => (lastListed?.server === serverUrl() ? lastListed.plugins : null));
  const [failed, setFailed] = useState<{ text: string; help?: string } | null>(null);
  const [slow, setSlow] = useState(false);
  const [round, setRound] = useState(0);
  const [query, setQuery] = useState("");
  const [of, setOf] = useState<Of | null>(null);
  const [order, setOrder] = useState<Order>("downloads");
  // How many show: from the first again as what is searched and picked changes.
  const [count, setCount] = useState(AT_ONCE);
  useEffect(() => {
    let live = true;
    // A list that comes within this shows without a spinner flashing before it.
    const slowly = setTimeout(() => setSlow(true), 300);
    const server = serverUrl();
    api<CommunityList>("GET", "/plugins/listed")
      .then(
        (l) => {
          lastListed = { server, plugins: l.plugins };
          if (live) setList(l.plugins);
        },
        (e) => live && setFailed({ text: forUser(tr("读取社区插件"), e), help: helpWith(e) }),
      )
      .finally(() => clearTimeout(slowly));
    return () => {
      live = false;
      clearTimeout(slowly);
    };
  }, [round]);
  const retry = () => {
    setFailed(null);
    setSlow(false);
    setRound((r) => r + 1);
  };
  const typed = query.trim().toLowerCase();
  const found = (list ?? []).filter((p) => !typed || holds(said(p.name), typed) || [said(p.description), p.author.name, p.id].some((t) => t.toLowerCase().includes(typed)));
  const shown = found.filter((p) => !of || isOf(p, of)).sort(byOrder(order));
  // Each with how many of those searched for it has.
  const counted = (of: Of, label: string): [Of, string, string] => [of, label, String(found.filter((p) => isOf(p, of)).length)];
  const picks: [Of | "all", string, string][] = [
    ["all", tr("全部"), String(found.length)],
    counted("official", tr("官方")),
    ...CATEGORIES.map(([c, label]) => counted(c, label)),
  ];
  const installed = (id: PluginId) => board.snapshot.plugins.some((p) => p.id === id && p.package);
  return (
    <>
      <h2 className="group-title">{tr("社区插件")}</h2>
      <div className="search-row plugin-search">
        <label className="search">
          <Icon of={Search} size={18} />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCount(AT_ONCE);
            }}
            placeholder={tr("搜索插件")}
            autoComplete="off"
          />
        </label>
        <Select<Of | "all">
          label={tr("分类")}
          items={picks}
          value={of ?? "all"}
          onChange={(o) => {
            setOf(o === "all" ? null : o);
            setCount(AT_ONCE);
          }}
        />
      </div>
      {/* One read before stays shown when reading it anew fails: an older list does better than none. */}
      {list === null ? (
        failed ? (
          <p className="empty">
            {failed.text}
            {failed.help && <Help to={failed.help}>{tr("查看办法")}</Help>}
            <br />
            <button className="text-btn" onClick={retry}>
              {tr("重试")}
            </button>
          </p>
        ) : (
          slow && (
            <p className="empty spin">
              <Icon of={LoaderCircle} size={16} /> {tr("正在加载")}
            </p>
          )
        )
      ) : !shown.length ? (
        <p className="empty">{tr("未找到插件")}</p>
      ) : (
        <div className="group settings">
          <Select<Order>
            look="row"
            label={tr("排序方式")}
            items={ORDERS}
            value={order}
            onChange={(o) => {
              setOrder(o);
              setCount(AT_ONCE);
            }}
          />
          {shown.slice(0, count).map((p) => (
            <button key={p.id} className="row" onClick={() => (installed(p.id) ? navigate(pluginUrl(p.id)) : onPick(p))}>
              <div className="row-inner">
                {/* Drawn as installed ones' are: the shape alone, in the text's colour. */}
                {p.icon ? (
                  <span className="plugin-icon" style={{ "--size": "24px", "--icon": `url("data:image/svg+xml,${encodeURIComponent(p.icon)}")` }} />
                ) : (
                  <Icon of={Puzzle} size={24} />
                )}
                <span className="folder-main">
                  <span className="plugin-title">
                    <span>{said(p.name)}</span>
                    {official(p.id) && <Official />}
                    {CATEGORIES.filter(([c]) => p.categories.includes(c)).map(([c, label, icon]) => (
                      <span key={c} className="m-tag">
                        <Icon of={icon} size={12} />
                        {label}
                      </span>
                    ))}
                  </span>
                  <span className="folder-sub two-lines">{said(p.description)}</span>
                  <span className="folder-sub full">{about(p, order)}</span>
                </span>
                <span className="row-value">{installed(p.id) ? tr("已安装") : checking(p.id)}</span>
                {p.screenshot && <ListedShot p={p} />}
              </div>
            </button>
          ))}
        </div>
      )}
      {shown.length > count && (
        <button className="text-btn log-more" onClick={() => setCount(count + AT_ONCE)}>
          {tr("加载更多")}
        </button>
      )}
    </>
  );
}

/** The first screenshots of the plugins on the community list read here, by plugin and release: kept while the app
 * runs, small as they are. */
const listedShots = new Map<string, Promise<string>>();

/** Plugin `p`'s first screenshot, as its row on the community list shows it; the space for it till it is read. */
function ListedShot({ p }: { p: ListedPlugin }) {
  const key = `${p.id} ${p.stats?.released}`;
  const [shown, setShown] = useState<{ key: string; url: string }>();
  useEffect(() => {
    let read = listedShots.get(key);
    if (!read) {
      read = fetchScreenshot(p.id, new AbortController().signal).then((b) => URL.createObjectURL(b));
      listedShots.set(key, read);
    }
    let live = true;
    read.then(
      (url) => live && setShown({ key, url }),
      (e: unknown) => {
        // Shown again once it can be read: with the list, which says when it can't.
        listedShots.delete(key);
        if (!(e instanceof ApiError)) throw e;
      },
    );
    return () => {
      live = false;
    };
  }, [key, p.id]);
  return shown?.key === key ? <img className="listed-shot" src={shown.url} alt="" /> : <span className="listed-shot" />;
}

export function InstalledPage({ id }: { id: PluginId }) {
  const [, navigate] = useLocation();
  const { board, all } = useView();
  const { store } = useSession();
  const { confirm, choose, snack } = useFeedback();
  const update = useInstall(id);
  const updateNextTodo = useUpdateNextTodo();
  const running = useRunning().find((p) => p.id === id);
  const errors = useErrors(id);
  const repository = useRepository(id);
  const failure = useCheckFailure(id);
  const counted = useCounted(id);
  const [notes, setNotes] = useState(false);
  const [aboutOpen, turnAbout] = useGroupOpen(board.me, "plugin-about", false);
  const installed = board.snapshot.plugins.find((p) => p.id === id);
  const k = installed?.package;
  if (!k) return null;
  const m = k.manifest;
  const github = !id.startsWith("file/");
  const repo = github ? `https://github.com/${id}` : undefined;
  const homepage = m.homepage ?? repository?.homepage;
  const license = m.license ?? repository?.license;
  const now = new Date();
  const remove = async () => {
    const name = installedName(m);
    let keep = false;
    if (all.plugin_data.some((d) => d.plugin === id) || all.folders.some((f) => f.plugin?.id === id && f.plugin.access === "hidden")) {
      const body = tr("各设备上的“{{name}}”随之停用和删除。如保留数据，重新安装后可继续使用。", { name });
      const chosen = await choose({ title: tr("删除插件？"), body, options: [tr("连同数据一并删除"), tr("删除，保留数据")] });
      if (chosen === null) return;
      keep = chosen === 1;
    } else if (!(await confirm({ title: tr("删除插件？"), body: tr("各设备上的“{{name}}”随之停用和删除。", { name }), ok: tr("删除"), danger: true }))) {
      return;
    }
    store.commit([{ op: "plugin.remove", plugin: id, ...(keep && { keep_data: true }) }]);
    navigate(settingsUrl("plugins"), { replace: true });
  };
  const rollback = async (previous: Previous) => {
    const name = installedName(m);
    const body = tr("“{{name}}”的数据将恢复到更新前，使用新版本后记录的数据将丢失。", { name }) + (github ? tr("之后不再自动更新到 {{version}}。", { version: m.version }) : "");
    if (!(await confirm({ title: tr("退回到 {{version}}？", { version: previous.manifest.version }), body, ok: tr("退回"), danger: true }))) return;
    try {
      store.commit([{ op: "plugin.rollback", plugin: id, generation: uuidv7() }]);
    } catch (e) {
      if (!(e instanceof Rejected)) throw e;
      return snack(e.message);
    }
    snack(tr("“{{name}}”已退回到 {{version}}", { name, version: previous.manifest.version }));
  };
  return (
    <>
      <p className="group-note">
        {said(m.description)}
        <br />
        {dotted([<Author key="author" id={id} m={m} />, m.version, !github && tr("本地"), counted && downloadsOf(counted.downloads), repository && starsOf(repository.stars)])}
      </p>
      {!supports(m.api) && (
        <div className="group settings">
          <Action label={tr("更新 NextTodo")} sub={tr("这台设备上的 NextTodo 较旧，更新后才能使用这个插件")} onClick={updateNextTodo} />
        </div>
      )}
      <EnableGroup id={id} />
      {k.blocked && (
        <p className="group-note error-text">
          {tr("已停用：{{why}}", { why: said(k.blocked) })}
          <br />
          {tr("作者发布新版本后，可更新后再启用。")}
        </p>
      )}
      {k.pending && (
        <div className="group settings">
          <Action
            label={tr("更新到 {{version}}", { version: k.pending.manifest.version })}
            sub={installed.auto_update === false ? tr("已关闭自动更新，确认后才会更新") : tr("有新版本，确认后才会更新")}
            onClick={() => update.offer({ plugin: id, ...k.pending! })}
          />
        </div>
      )}
      {running && m.pages && (
        <div className="group settings">
          {m.pages.map((p) => (
            <Action key={p.id} label={tr("打开“{{title}}”", { title: said(p.title) })} onClick={() => navigate(pluginPageUrl(id, p.id))} />
          ))}
        </div>
      )}
      {running && <PanelSwitches plugin={running} />}
      {m.settings && running && (
        <div className="group settings">
          <Action label={tr("设置")} onClick={() => navigate(pluginSettingsUrl(id))} />
        </div>
      )}
      {!m.screens.includes(thisKind) && <p className="group-note">{thisKind === "phone" ? tr("作者未适配手机，在这台设备上可能无法正常使用") : tr("作者未适配电脑，在这台设备上可能无法正常使用")}</p>}
      <Introduction file={k.file} m={m} repo={repo} />
      <Listed title={tr("权限")} items={allows(m)} />
      {m.network_reason && <p className="group-note">{said(m.network_reason)}</p>}
      {m.permissions?.includes("ai") && <PluginAiUsage plugin={id} />}
      <ScopeGroup m={m} folders={installed.scope ?? null} onChange={(folders) => store.commit([{ op: "plugin.scope", plugin: id, folders }])} />
      {acts(m) && <AiUseGroup m={m} use={installed.ai ?? "confirm"} onChange={(use) => store.commit([{ op: "plugin.ai", plugin: id, use }])} />}
      <div className="group settings">
        {k.release?.notes && <Action label={tr("更新说明")} onClick={() => setNotes(true)} />}
        {homepage && <Link href={homepage} label={tr("主页")} />}
        {github && <Link href={`https://github.com/${id}/issues`} label={tr("反馈问题")} />}
        {github ? (
          <>
            <Action
              label={tr("检查更新")}
              sub={failure ? tr("{{day}}自动检查失败：{{reason}}", { day: dateOf(new Date(failure.at), now), reason: failure.reason }) : undefined}
              value={update.busy ? tr("正在检查") : undefined}
              onClick={() => update.fromRepo(id, "github")}
            />
            <Switch label={tr("自动更新")} on={installed.auto_update !== false} onChange={(on) => store.commit([{ op: "plugin.auto_update", plugin: id, on }])} />
          </>
        ) : (
          <Action label={tr("从文件更新")} value={update.busy ? tr("正在检查") : undefined} onClick={() => update.pick()} />
        )}
        {k.previous && <Action label={tr("退回 {{version}}", { version: k.previous.manifest.version })} onClick={() => void rollback(k.previous!)} />}
        <button className="row danger" onClick={() => void remove()}>
          <div className="row-inner">{tr("删除插件")}</div>
        </button>
      </div>
      <FoldTitle label={tr("关于")} open={aboutOpen} folded={[tr("来源"), tr("安装时间"), tr("大小"), ...(license ? [tr("许可证")] : [])].join(tr("、"))} onToggle={turnAbout} />
      <Fold open={aboutOpen}>
        <div className="group">
          <Info label={tr("适配")} value={kinds(m)} />
          {github ? (
            <Link href={`https://github.com/${id}`} label={tr("来源")} value={tr("GitHub · {{repo}}", { repo: repository?.name ?? id })} />
          ) : (
            <Info label={tr("来源")} value={tr("本地文件")} />
          )}
          {k.release?.published_at !== undefined && <Info label={tr("发布日期")} value={dateOf(new Date(k.release.published_at), now)} />}
          <Info label={tr("安装时间")} value={dateOf(new Date(k.installed_at), now)} />
          {k.updated_at !== k.installed_at && <Info label={tr("更新时间")} value={dateOf(new Date(k.updated_at), now)} />}
          <Info label={tr("大小")} value={sizeLabel(k.size)} />
          {license && <Info label={tr("许可证")} value={license} />}
        </div>
      </Fold>
      {errors.length > 0 && (
        <>
          <h2 className="group-title">{tr("出错记录")}</h2>
          <div className="group">
            {errors.map((e, n) => (
              <div key={n} className="row">
                <div className="row-inner">
                  <span className="folder-main">
                    <span>{e.message}</span>
                    <span className="folder-sub">{formatEnded(e.at, now)}</span>
                  </span>
                </div>
              </div>
            ))}
          </div>
          <p className="group-note">{tr("插件在后台的出错记录仅保存在这台设备上")}</p>
        </>
      )}
      {update.element}
      {notes && k.release && (
        <Modal title={tr("更新说明")} onClose={() => setNotes(false)}>
          <Notes source={k.release.notes} base={repo ? within(repo, "") : undefined} />
        </Modal>
      )}
    </>
  );
}

/** How AI add and AI organizing have plugin `m` do things (docs/ai.md#用插件的功能), and what said to them has them think of it. */
function AiUseGroup({ m, use, onChange }: { m: Manifest; use: AiUse; onChange(use: AiUse): void }) {
  const words = [...new Set([installedName(m), ...(m.agent!.keywords?.[language] ?? [])])].slice(0, 6).map((w) => `“${w}”`).join(tr("、"));
  return (
    <>
      <div className="group settings">
        <Select<AiUse>
          look="row"
          label={tr("AI 使用")}
          items={[
            ["confirm", tr("先确认")],
            ["run", tr("直接执行")],
            ["off", tr("不使用")],
          ]}
          value={use}
          onChange={onChange}
        />
      </div>
      {use !== "off" && (
        <p className="group-note">
          {tr("AI 添加或 AI 整理事项时提到{{words}}，将由该插件完成；插件中已有的内容将一并发送给模型。", { words })}
          {use === "run" && BETWEEN}
          {use === "run" && (m.permissions?.includes("network") ? tr("执行后可撤销，已发送到网站的内容除外。") : tr("执行后可撤销。"))}
        </p>
      )}
    </>
  );
}

/** Which tasks plugin `m` may read and change when it asks to: all, with no `folders`, or those in them, picked one by
 * one; folders deleted since left out. */
function ScopeGroup({ m, folders, onChange }: { m: Manifest; folders: FolderId[] | null; onChange(folders: FolderId[] | null): void }) {
  const { board } = useView();
  const [picking, setPicking] = useState(false);
  const [group, reveal] = useReveal<HTMLDivElement>();
  // One that read before, now only backing up, keeps the range it had, which stops its backups: it can be lifted here.
  if (!m.permissions?.some((p) => p === "read" || p === "write") && folders === null) return null;
  return (
    <>
      <div ref={group} className="group settings">
        <Select<"all" | "folders">
          look="row"
          label={tr("可读写")}
          items={[
            ["all", tr("所有事项")],
            ["folders", tr("指定文件夹")],
          ]}
          value={folders ? "folders" : "all"}
          onChange={(w) => (w === "all" ? onChange(null) : setPicking(true))}
        />
        {folders
          ?.filter((f) => board.folder(f))
          .map((f) => (
            <div key={f} className="row">
              <div className="row-inner">
                <FolderGlyph board={board} id={f} size={22} />
                <span className="folder-main">{placeBesideGlyph(board, f)}</span>
                <span className="row-value">
                  <Tip label={tr("移除")}>
                    <button type="button" className="icon-btn sm" onClick={() => onChange(folders.filter((x) => x !== f))}>
                      <Icon of={X} size={18} />
                    </button>
                  </Tip>
                </span>
              </div>
            </div>
          ))}
        {folders && <Action label={tr("添加文件夹")} onClick={() => setPicking(true)} />}
      </div>
      {folders && <p className="group-note">{tr("插件只能读取和修改这些文件夹（含子文件夹）和它自己的文件夹中的事项")}</p>}
      {picking && (
        <FolderPicker
          mode="plugin"
          onPick={(f) => {
            if (!f) return;
            onChange([...(folders ?? []).filter((x) => x !== f), f]);
            reveal();
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
}

/** A row opening `href` in the system's browser, as its arrow out says. */
function Link({ href, label, value }: { href: string; label: string; value?: string }) {
  return (
    <a className="row" href={href} target="_blank" rel="noreferrer">
      <div className="row-inner">
        <span className="row-name">{label}</span>
        <span className="row-value long">{value}</span>
        <span className="chev">
          <Icon of={ExternalLink} size={16} />
        </span>
      </div>
    </a>
  );
}

/** A release's notes or a README, Markdown as a task's description is; links and pictures written without an
 * address relative to `base`. */
function Notes({ source, base, sections }: { source: string; base?: Base; sections?: ReadonlySet<string> }) {
  const { snack } = useFeedback();
  return (
    <div className="md">
      <Description source={source} base={base} sections={sections} onPath={() => snack(tr("这是电脑上的路径，请在桌面 App 中打开"))} />
    </div>
  );
}

/** What a release's notes, or README `file`, written in GitHub repository `repo`, are read against: the files
 * there as GitHub shows them. */
const within = (repo: string, file: string): Base => ({ links: `${repo}/blob/HEAD/${file}`, pictures: `${repo}/raw/HEAD/` });

/** The screenshots and README in package `file`, as `m` has them, the English README in English when there is one;
 * from GitHub repository `repo`, which links and pictures without an address are in. */
function Introduction({ file, m, repo }: { file: FileId; m: Manifest; repo?: string }) {
  const zh = usePackageText(file, "README.md");
  const en = usePackageText(file, "README.en.md");
  const english = language === "en" && en !== undefined;
  const readme = english ? en : zh;
  const text = readme && introductionOf(readme);
  const base = repo ? within(repo, english ? "README.en.md" : "README.md") : undefined;
  const shots = m.screenshots ?? [];
  if (!text && !shots.length) return null;
  return (
    <>
      <h2 className="group-title">{tr("介绍")}</h2>
      {shots.length > 0 && <Screenshots file={file} paths={shots} name={installedName(m)} />}
      {text && <Readme source={text} base={base} />}
    </>
  );
}

/** Screenshots in a row, each opening them full screen. A mouse's wheel doesn't scroll it sideways:
 * there arrows page through it, at the ends with more to see. */
function Screenshots({ file, paths, name }: { file: FileId; paths: string[]; name: string }) {
  const [viewing, setViewing] = useState<number | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ back: false, on: false });
  const mouse = !useMedia("(pointer: coarse)");
  const measure = () => setMore(beyond(row.current!));
  useLayoutEffect(() => {
    const el = row.current!;
    const resized = new ResizeObserver(() => setMore(beyond(el)));
    resized.observe(el);
    return () => resized.disconnect();
  }, []);
  const page = (by: 1 | -1) => row.current!.scrollBy({ left: by * row.current!.clientWidth * 0.8, behavior: "smooth" });
  return (
    <>
      <div className="plugin-shots">
        <div ref={row} onScroll={measure}>
          {paths.map((path, n) => (
            <Screenshot key={path} file={file} path={path} label={tr("截图 {{n}}", { n: n + 1 })} onLoad={measure} onOpen={() => setViewing(n)} />
          ))}
        </div>
        {mouse && more.back && (
          <button type="button" className="shots-step prev" aria-label={tr("向左滚动")} onClick={() => page(-1)}>
            <Icon of={ChevronLeft} />
          </button>
        )}
        {mouse && more.on && (
          <button type="button" className="shots-step next" aria-label={tr("向右滚动")} onClick={() => page(1)}>
            <Icon of={ChevronRight} />
          </button>
        )}
      </div>
      {viewing !== null && <ScreenshotViewer file={file} paths={paths} name={name} start={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

/** Whether `row` has more to either side than it shows. Zoomed, its widths are rounded apart from where it
 * scrolls to: scrolled to the end, as much as 1.3 px seemed left. */
const beyond = (row: HTMLElement) => ({ back: row.scrollLeft > 2, on: row.scrollWidth - row.scrollLeft - row.clientWidth > 2 });

function Screenshot({ file, path, label, onLoad, onOpen }: { file: FileId; path: string; label: string; onLoad(): void; onOpen(): void }) {
  const url = usePackageImage(file, path, "screenshot");
  return url ? (
    <button type="button" aria-label={label} onClick={onOpen}>
      <img src={url} alt="" onLoad={onLoad} />
    </button>
  ) : null;
}

function ScreenshotViewer({ file, paths, name, start, onClose }: { file: FileId; paths: string[]; name: string; start: number; onClose(): void }) {
  const [at, setAt] = useState(start);
  const url = usePackageImage(file, paths[at], "screenshot");
  return <PictureViewer count={paths.length} at={at} onGo={setAt} shown={{ key: paths[at], name, url }} bar={[]} onClose={onClose} />;
}

/** A README, its first 4 lines till unfolded; not kept unfolded. */
function Readme({ source, base }: { source: string; base?: Base }) {
  return (
    <div className="group plugin-readme">
      <Cut source={source}>
        <Notes source={source} base={base} sections={USER_SECTIONS} />
      </Cut>
    </div>
  );
}

/** What GitHub says of the repository plugin `id` was installed from: shown when it answers, the page going
 * without offline or while GitHub turns the server away. */
function useRepository(id: PluginId): PluginRepository | null {
  const github = !id.startsWith("file/") && fromGitHub();
  const [repository, setRepository] = useState<{ id: PluginId; r: PluginRepository } | null>(null);
  useEffect(() => {
    if (!github) return;
    let live = true;
    api<PluginRepository>("GET", `/plugins/repository?${new URLSearchParams({ plugin: id })}`).then(
      (r) => live && setRepository({ id, r }),
      // eslint-disable-next-line no-restricted-syntax -- shown when GitHub answers: offline, the page goes without
      (e) => console.warn("repository not read", e),
    );
    return () => {
      live = false;
    };
  }, [id, github]);
  return repository?.id === id ? repository.r : null;
}

/** Why the server's last daily check of plugin `id` for a newer version failed, if it did: shown when the server
 * answers, the page going without offline. */
function useCheckFailure(id: PluginId): PluginCheckFailure | null {
  const github = !id.startsWith("file/") && fromGitHub();
  const [failure, setFailure] = useState<{ id: PluginId; f: PluginCheckFailure | null } | null>(null);
  useEffect(() => {
    if (!github) return;
    let live = true;
    api<PluginCheckFailure | null>("GET", `/plugins/check-failure?${new URLSearchParams({ plugin: id })}`).then(
      (f) => live && setFailure({ id, f }),
      // eslint-disable-next-line no-restricted-syntax -- shown when the server answers: offline, the page goes without
      (e) => console.warn("check failure not read", e),
    );
    return () => {
      live = false;
    };
  }, [id, github]);
  return failure?.id === id ? failure.f : null;
}

/** What the server counted of plugin `id`, from the list as read while the app runs or read now: none for one
 * not on it or not counted yet. */
function useCounted(id: PluginId): Counted | undefined {
  const github = !id.startsWith("file/") && fromGitHub();
  const [listed, setListed] = useState(() => (lastListed?.server === serverUrl() ? lastListed.plugins : null));
  useEffect(() => {
    if (!github || listed) return;
    let live = true;
    const server = serverUrl();
    api<CommunityList>("GET", "/plugins/listed").then(
      (l) => {
        lastListed = { server, plugins: l.plugins };
        if (live) setListed(l.plugins);
      },
      // eslint-disable-next-line no-restricted-syntax -- shown when GitHub answers: offline, the page goes without
      (e) => console.warn("community list not read", e),
    );
    return () => {
      live = false;
    };
  }, [github, listed]);
  return listed?.find((p) => p.id === id)?.stats;
}

/** A group of what plugin is or does, a row each, under `title`; none without any. */
function Listed({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <>
      <h2 className="group-title">{title}</h2>
      <div className="group">
        {items.map((i) => (
          <div key={i} className="row">
            <div className="row-inner unbroken">{i}</div>
          </div>
        ))}
      </div>
    </>
  );
}

const PANEL_PLACES: Record<PanelAt, () => string> = {
  detail: () => tr("事项详情中的面板"),
  next: () => tr("“接下来”上方的面板"),
  folder: () => tr("文件夹页上方的面板"),
  calendar: () => tr("日历中的面板"),
  done: () => tr("“已完成”上方的面板"),
  tray: () => (desktopOs === "macOS" ? tr("菜单栏小窗中的面板") : tr("托盘小窗中的面板")),
  sidebar: () => tr("左栏中的面板"),
};

/** What plugin `m` adds: its pages, views, panels, menu items, settings, running in the background and themes;
 * updating from `before`, running in the background marked new when that didn't, as it asks for more. */
function adds(m: Manifest, before?: Manifest): string[] {
  const named = (what: string, l: { title: Localized }[] | undefined) => (l ?? []).map((p) => tr("{{what}}“{{name}}”", { what, name: said(p.title) }));
  return [
    ...named(tr("页面"), m.pages),
    ...named(tr("文件夹视图"), m.views),
    ...(m.panels ?? []).map((p) => PANEL_PLACES[p.at]()),
    ...named(tr("菜单项"), m.menus),
    ...named(tr("快捷入口"), m.shortcuts),
    ...(m.settings ? [tr("设置页")] : []),
    ...(m.background ? [tr("在后台运行") + added(!before || !!before.background)] : []),
    ...(m.themes ?? []).map((t) => tr("主题“{{name}}”", { name: said(t.name) })),
  ];
}

/** What the devices it runs on cannot do for plugin `m`, as NextTodo knows them (docs/design/plugins.md#适配的设备). */
function limits(m: Manifest): string[] {
  return [
    ...(m.permissions?.includes("notify") ? [tr("网页上无法发送通知"), tr("桌面 App 退出后不发送通知，再次打开时补发"), tr("鸿蒙上点按通知时打开系统日历")] : []),
    ...(m.permissions?.includes("clipboard") ? [tr("鸿蒙和 Linux 上无法读取剪贴板")] : []),
    ...(m.permissions?.includes("backup") ? [tr("本机模式中无法读取备份")] : []),
    ...(m.permissions?.includes("location") ? [tr("桌面 App 上无法获取位置")] : []),
    ...(m.permissions?.includes("microphone") ? [tr("鸿蒙和 Linux 上无法录音")] : []),
    ...(m.permissions?.includes("calendar") ? [tr("仅 Android 和 iPhone 的 App 能读取系统日历")] : []),
    ...(m.shortcuts?.length ? [tr("网页和鸿蒙上没有快捷入口")] : []),
    ...(m.background ? [tr("手机上 App 转入后台时暂停运行")] : []),
  ];
}

/** Packages checked from GitHub to install while the app runs, by server, account and repository: one opened again
 * soon after shows at once, not downloaded and checked once more. Not for a plugin installed, whose check wants a
 * release just published. */
const recentlyChecked = new Map<string, { at: number; checked: CheckedPackage }>();
const RECENTLY_MS = 10 * 60_000;

/** The repository `said`, its address or `owner/name` as people write it, as the server reads it
 * (`PluginId::repository` in crates/core). */
const repoIn = (said: string) => /^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([\w-]+\/[\w.-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(said.trim())?.[1];

/** A plugin that can't be had, GitHub being out of reach, or not soon (`slow`), as `why` says: by its name, or its
 * repository's. */
type OutOfReach = { repo: string; name: string; why: string; slow?: boolean };

/** How long a check of a repository's package goes on before another way is offered: longer than the server waits for GitHub
 * before it goes to the mirror. */
const SLOW_MS = 12_000;

/** Installing from a package the user picks or from GitHub: `pick` opens the picker, `fromRepo` downloads a
 * repository's latest release, of the plugin by `name` if known, `offer` asks to install one checked already;
 * `element`, the picker and the dialogs; `busy`, the key of what is being checked meanwhile. With `id`, an update of
 * that plugin alone. */
function useInstall(id?: PluginId) {
  const [, navigate] = useLocation();
  const { board } = useView();
  const { store } = useSession();
  const { snack } = useFeedback();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [checked, setChecked] = useState<CheckedPackage | null>(null);
  const [away, setAway] = useState<OutOfReach | null>(null);
  /** Ends the check going on: given up for a file, or with its page gone, it says nothing more. */
  const end = useRef(() => {});
  useEffect(() => () => end.current(), []);
  const installed = (plugin: PluginId) => board.snapshot.plugins.find((p) => p.id === plugin)?.package;
  const check = async (key: string, asked: () => Promise<CheckedPackage>, from?: { repo: string; name?: string }) => {
    const going = new AbortController();
    const over = going.signal;
    end.current = () => going.abort();
    setBusy(key);
    const wanted = from && !id && repoIn(from.repo);
    const slow = wanted && { repo: wanted, name: from.name ?? wanted, why: tr("连接 GitHub 较慢，仍在检查"), slow: true };
    const slowly = slow && setTimeout(() => snack({ text: slow.why, action: tr("用浏览器下载"), onAction: () => setAway(slow), until: over }), SLOW_MS);
    over.addEventListener("abort", () => {
      if (slowly) clearTimeout(slowly);
      setAway(null);
      setBusy(null);
    });
    try {
      const c = await asked();
      if (over.aborted) return;
      going.abort();
      const had = installed(c.plugin);
      if (id && c.plugin !== id) return snack(tr("这不是“{{name}}”的插件包", { name: installedName(installed(id)!.manifest) }));
      if (had && !c.plugin.startsWith("file/") && (c.older || had.manifest.version === c.manifest.version)) return snack(tr("已是最新版本"));
      setChecked(c);
    } catch (e) {
      if (over.aborted) return;
      going.abort();
      const [help, why] = [helpWith(e), forUser(tr("检查插件包"), e)];
      if (help && slow) return setAway({ ...slow, why, slow: false });
      snack({ text: why, ...(help && { action: tr("查看办法"), onAction: () => openHelp(help) }) });
    }
  };
  const chosen = (zip: File) =>
    check("file", async () => {
      const uploaded = uuidv7();
      await fileRequest("PUT", uploaded, new AbortController().signal, { blob: zip, type: "application/zip" });
      return api<CheckedPackage>("POST", "/plugins/check", { file: uploaded }, CHECK_TIMEOUT_MS);
    });
  const fromRepo = (repo: string, key: string, name?: string) =>
    void (
      busy === null &&
      check(key, async () => {
        const at = `${serverUrl()} ${board.me} ${repo}`;
        const kept = recentlyChecked.get(at);
        if (!id && kept && !installed(kept.checked.plugin) && Date.now() - kept.at < RECENTLY_MS) return kept.checked;
        const c = await api<CheckedPackage>("POST", "/plugins/check", { repo }, CHECK_TIMEOUT_MS);
        if (!id && !installed(c.plugin)) recentlyChecked.set(at, { at: Date.now(), checked: c });
        return c;
      }, { repo, name })
    );
  const pick = () => {
    end.current();
    input.current!.click();
  };
  const install = (c: CheckedPackage, on: Enabled | undefined, scope: FolderId[] | null) => {
    setChecked(null);
    // Installed, its package is the plugin's: those checked under another address too.
    for (const [at, kept] of recentlyChecked) if (kept.checked.plugin === c.plugin) recentlyChecked.delete(at);
    const updating = !!installed(c.plugin);
    try {
      store.commit([
        { op: "plugin.install", plugin: c.plugin, manifest: c.manifest, file: c.file, size: c.size, ...(on && { on }) },
        ...(scope ? [{ op: "plugin.scope" as const, plugin: c.plugin, folders: scope }] : []),
      ]);
    } catch (e) {
      if (!(e instanceof Rejected)) throw e;
      return snack(e.message);
    }
    snack(updating ? tr("“{{name}}”已更新到 {{version}}", { name: installedName(c.manifest), version: c.manifest.version }) : tr("已安装“{{name}}”", { name: installedName(c.manifest) }));
    if (!id) navigate(pluginUrl(c.plugin), { replace: true });
  };
  const element = (
    <>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Choosing the same file again is a change too.
          e.target.value = "";
          if (file) void chosen(file);
        }}
      />
      {away && <ByBrowser of={away} onPick={() => (setAway(null), pick())} onClose={() => setAway(null)} />}
      {checked && <InstallDialog checked={checked} installed={installed(checked.plugin)?.manifest} onClose={() => setChecked(null)} onInstall={install} />}
    </>
  );
  return { pick, fromRepo, offer: setChecked, busy, element };
}

/** What to do about a plugin the server, or this device in local mode, can't download: the browser may reach GitHub
 * all the same, through a proxy the app doesn't use, say; what it downloads is then picked as a file. */
function ByBrowser({ of, onPick, onClose }: { of: OutOfReach; onPick(): void; onClose(): void }) {
  const at = `https://github.com/${of.repo}`;
  const open = (url: string) => void window.open(url, "_blank", "noopener");
  return (
    <Modal title={of.slow ? tr("用浏览器下载“{{name}}”", { name: of.name }) : tr("无法安装“{{name}}”", { name: of.name })} onClose={onClose}>
      <p className="group-note">
        {of.why}
        <br />
        {tr("如浏览器可打开 GitHub，请用它下载插件包，再从文件安装。")}
        {BETWEEN}
        <Help to="faq#plugin-github">{tr("查看办法")}</Help>
      </p>
      <div className="group settings">
        <Action label={tr("用浏览器下载")} value="plugin.zip" onClick={() => open(`${at}/releases/latest/download/plugin.zip`)} />
        <Action label={tr("从文件安装")} onClick={onPick} />
        <Action label={tr("插件的仓库")} value={of.repo} onClick={() => open(at)} />
      </div>
      <p className="group-note">{tr("从文件安装的插件不自动更新")}</p>
    </Modal>
  );
}

/** Checking a package unpacks and packs it again: 20 MB on a slow server. */
const CHECK_TIMEOUT_MS = 2 * 60_000;

type Where = "here" | "all" | "phones" | "computers" | "none";

/** What `checked` is: its name, version and author, what it does, the repository it is from. */
function PackageNote({ checked }: { checked: CheckedPackage }) {
  const m = checked.manifest;
  return (
    <p className="group-note">
      {dotted([`${installedName(m)} ${m.version}`, <Author key="author" id={checked.plugin} m={m} />])}
      <br />
      {said(m.description)}
      {checked.release && (
        <>
          <br />
          <a href={`https://github.com/${checked.plugin}`} target="_blank" rel="noreferrer">
            {tr("来自 GitHub：{{repo}}", { repo: checked.plugin })}
          </a>
        </>
      )}
    </p>
  );
}

/** `checked` asking for a version of the API this NextTodo hasn't: not installed, NextTodo updated first
 * (docs/design/plugins/package.md#接口和版本). */
function TooOld({ checked, onClose }: { checked: CheckedPackage; onClose(): void }) {
  const updateNextTodo = useUpdateNextTodo();
  const footer = (
    <>
      <button className="text-btn" onClick={onClose}>
        {tr("取消")}
      </button>
      <button className="filled-btn" onClick={() => (onClose(), updateNextTodo())}>
        {tr("更新 NextTodo")}
      </button>
    </>
  );
  return (
    <Modal title={tr("须先更新 NextTodo")} onClose={onClose} footer={footer}>
      <PackageNote checked={checked} />
      <p className="group-note">{tr("这台设备上的 NextTodo 较旧，更新后才能使用这个插件")}</p>
    </Modal>
  );
}

/** What installing `checked` gives: what the plugin is, adds, may do and runs on, where to turn it on unless it
 * is `installed` already, which an update keeps, marking what it asks for more than that. */
function InstallDialog({
  checked,
  installed,
  onClose,
  onInstall,
}: {
  checked: CheckedPackage;
  installed: Manifest | undefined;
  onClose(): void;
  onInstall(c: CheckedPackage, on: Enabled | undefined, scope: FolderId[] | null): void;
}) {
  const { board } = useView();
  const m = checked.manifest;
  const me = thisDevice(board.me);
  const devices = board.snapshot.devices ?? [];
  const [where, setWhere] = useState<Where>(() => (m.one_device ? "here" : defaultOn(m)));
  const [scope, setScope] = useState<FolderId[] | null>(null);
  const name = installedName(m);
  if (!supports(m.api)) return <TooOld checked={checked} onClose={onClose} />;
  const footer = (
    <>
      <button className="text-btn" onClick={onClose}>
        {tr("取消")}
      </button>
      <button className="filled-btn" onClick={() => (installed ? onInstall(checked, undefined, null) : onInstall(checked, where === "here" ? [me] : where, scope))}>
        {installed ? tr("更新") : tr("安装")}
      </button>
    </>
  );
  return (
    <Modal title={installed ? tr("更新到 {{version}}？", { version: m.version }) : tr("安装“{{name}}”？", { name })} onClose={onClose} footer={footer}>
      <PackageNote checked={checked} />
      {!installed && <Introduction file={checked.file} m={m} repo={checked.release && `https://github.com/${checked.plugin}`} />}
      {installed && checked.release?.notes && (
        <>
          <h2 className="group-title">{tr("更新说明")}</h2>
          <div className="group">
            <Notes source={checked.release.notes} />
          </div>
        </>
      )}
      <Listed title={tr("加入", { context: "plugin" })} items={adds(m, installed)} />
      <Listed title={tr("权限")} items={allows(m, installed)} />
      {m.network_reason && <p className="group-note">{said(m.network_reason)}</p>}
      <p className="group-note">{caution(m)}</p>
      {!installed && <ScopeGroup m={m} folders={scope} onChange={setScope} />}
      <Listed title={tr("适配")} items={[kinds(m), ...limits(m)]} />
      {!installed && devices.length > 1 && (
        <div className="group settings">
          <Select<Where>
            look="row"
            label={tr("启用于")}
            items={[
              ["here", tr("这台设备")],
              ["all", tr("所有设备")],
              ["phones", tr("所有手机")],
              ["computers", tr("所有电脑")],
              ["none", tr("不启用")],
            ]}
            value={where}
            onChange={setWhere}
          />
        </div>
      )}
      {!installed && m.one_device && <p className="group-note">{tr("该插件应仅在一台设备上运行，否则多台设备将重复执行")}</p>}
    </Modal>
  );
}
