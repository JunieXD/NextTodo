// The plugins installed on the account (docs/ui/settings.md#插件): listed below the built-in ones, added from
// a package, each with a page of what it is, what it may do and where it is on.

import { useRef, useState } from "react";
import { useLocation } from "wouter";
import { v7 as uuidv7 } from "uuid";
import { api, fileRequest } from "../api/http";
import type { CheckedPackage } from "../api/types/CheckedPackage";
import type { Enabled } from "../api/types/Enabled";
import type { Localized } from "../api/types/Localized";
import type { Manifest } from "../api/types/Manifest";
import type { PluginId } from "../api/types/PluginId";
import { thisDevice, thisKind } from "../devices";
import { Rejected } from "../domain/apply";
import { dateOf, formatEnded } from "../domain/dates";
import { defaultOn } from "../domain/plugins";
import { useErrors } from "../plugins/errors";
import { runsPlugins, supports, useRunning } from "../plugins/here";
import { useSession, useView } from "../session";
import { Action, Info, Select } from "../ui/controls";
import { Modal, forUser, useFeedback } from "../ui/feedback";
import { tr } from "../i18n";
import { sizeLabel } from "./attachments";
import { pluginSettingsUrl, pluginUrl, settingsUrl } from "./nav";
import { EnableGroup, PluginRow, allows, caution, installedName, said } from "./plugin-switches";

const kinds = (m: Manifest) => m.screens.map((k) => (k === "phone" ? tr("手机") : tr("电脑"))).join(tr("、"));

export function InstalledGroup() {
  const { board } = useView();
  const installed = board.snapshot.plugins.flatMap((p) => (p.package ? [{ id: p.id, m: p.package.manifest }] : []));
  if (!installed.length) return null;
  return (
    <>
      <h2 className="group-title">{tr("已安装")}</h2>
      <div className="group settings">
        {installed.map(({ id, m }) => (
          <PluginRow key={id} id={id} name={installedName(m)} about={supports(m.api) ? said(m.description) : tr("更新 NextTodo 后才能用")} />
        ))}
      </div>
      {!runsPlugins && <p className="group-note">{tr("App 里还不能运行社区插件，请在网页上使用")}</p>}
    </>
  );
}

export function AddPluginPage() {
  const install = useInstall();
  return (
    <>
      <div className="group settings">
        <Action label={tr("从文件安装")} value={install.busy ?? undefined} onClick={() => install.pick()} />
      </div>
      <p className="group-note">{tr("选择插件包 plugin.zip。社区插件未经审核，请只安装你信任的作者的插件。")}</p>
      {install.element}
    </>
  );
}

export function InstalledPage({ id }: { id: PluginId }) {
  const [, navigate] = useLocation();
  const { board } = useView();
  const { store } = useSession();
  const { confirm, choose } = useFeedback();
  const update = useInstall(id);
  const running = useRunning().some((p) => p.id === id);
  const errors = useErrors(id);
  const k = board.snapshot.plugins.find((p) => p.id === id)?.package;
  if (!k) return null;
  const m = k.manifest;
  const now = new Date();
  const remove = async () => {
    const name = installedName(m);
    let keep = false;
    if (board.snapshot.plugin_data.some((d) => d.plugin === id)) {
      const body = tr("各设备上的“{{name}}”随之停用和删除。留着它的数据的话，重新安装后接着用。", { name });
      const chosen = await choose({ title: tr("删除插件？"), body, options: [tr("连数据一起删除"), tr("删除，留着数据")] });
      if (chosen === null) return;
      keep = chosen === 1;
    } else if (!(await confirm({ title: tr("删除插件？"), body: tr("各设备上的“{{name}}”随之停用和删除。", { name }), ok: tr("删除"), danger: true }))) {
      return;
    }
    store.commit([{ op: "plugin.remove", plugin: id, ...(keep && { keep_data: true }) }]);
    navigate(settingsUrl("plugins"), { replace: true });
  };
  return (
    <>
      <p className="group-note">
        {said(m.description)}
        <br />
        {tr("{{author}} · {{version}} · 本地", { author: m.author.name, version: m.version })}
      </p>
      <EnableGroup id={id} />
      {m.settings && running && (
        <div className="group settings">
          <Action label={tr("设置")} onClick={() => navigate(pluginSettingsUrl(id))} />
        </div>
      )}
      {!m.screens.includes(thisKind) && <p className="group-note">{thisKind === "phone" ? tr("作者没有适配手机，在这台设备上可能不好用") : tr("作者没有适配电脑，在这台设备上可能不好用")}</p>}
      <Listed title={tr("权限")} items={allows(m)} />
      {m.network_reason && <p className="group-note">{said(m.network_reason)}</p>}
      <h2 className="group-title">{tr("关于")}</h2>
      <div className="group">
        <Info label={tr("适配")} value={kinds(m)} />
        <Info label={tr("来源")} value={tr("本地文件")} />
        <Info label={tr("安装时间")} value={dateOf(new Date(k.installed_at), now)} />
        {k.updated_at !== k.installed_at && <Info label={tr("更新时间")} value={dateOf(new Date(k.updated_at), now)} />}
        <Info label={tr("大小")} value={sizeLabel(k.size)} />
        {m.license && <Info label={tr("许可证")} value={m.license} />}
      </div>
      <div className="group settings">
        {m.homepage && (
          <a className="row" href={m.homepage} target="_blank" rel="noreferrer">
            <div className="row-inner">{tr("主页")}</div>
          </a>
        )}
        <Action label={tr("从文件更新")} value={update.busy ?? undefined} onClick={() => update.pick()} />
        <button className="row danger" onClick={() => void remove()}>
          <div className="row-inner">{tr("删除插件")}</div>
        </button>
      </div>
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
          <p className="group-note">{tr("插件在后台出的错，只记在这台设备上")}</p>
        </>
      )}
      {update.element}
    </>
  );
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
            <div className="row-inner">{i}</div>
          </div>
        ))}
      </div>
    </>
  );
}

/** What plugin `m` adds: its pages, views, panels, menu items, settings, running in the background and themes. */
function adds(m: Manifest): string[] {
  const named = (what: string, l: { title: Localized }[] | undefined) => (l ?? []).map((p) => tr("{{what}}“{{name}}”", { what, name: said(p.title) }));
  return [
    ...named(tr("页面"), m.pages),
    ...named(tr("文件夹视图"), m.views),
    ...(m.panels ?? []).map((p) => (p.at === "detail" ? tr("事项详情里的面板") : tr("“接下来”上方的面板"))),
    ...named(tr("菜单项"), m.menus),
    ...(m.settings ? [tr("设置页")] : []),
    ...(m.background ? [tr("在后台运行")] : []),
    ...(m.themes ?? []).map((t) => tr("主题“{{name}}”", { name: said(t.name) })),
  ];
}

/** What the devices it runs on cannot do for plugin `m`, as NextTodo knows them (docs/design/plugins.md#适配的设备). */
function limits(m: Manifest): string[] {
  return [
    ...(m.permissions?.includes("notify") ? [tr("网页上不能发通知"), tr("鸿蒙上点通知打开的是系统日历")] : []),
    ...(m.background ? [tr("手机上 App 退到后台时，后台暂停")] : []),
  ];
}

/** Installing from a package the user picks: `pick` opens the picker; `element`, the picker and the dialog to
 * confirm; `busy`, what it is doing meanwhile. With `id`, an update of that plugin alone. */
function useInstall(id?: PluginId) {
  const [, navigate] = useLocation();
  const { board } = useView();
  const { store } = useSession();
  const { snack } = useFeedback();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [checked, setChecked] = useState<CheckedPackage | null>(null);
  const chosen = async (zip: File) => {
    setBusy(tr("正在检查"));
    try {
      const uploaded = uuidv7();
      await fileRequest("PUT", uploaded, new AbortController().signal, { blob: zip, type: "application/zip" });
      const c = await api<CheckedPackage>("POST", "/plugins/check", { file: uploaded }, CHECK_TIMEOUT_MS);
      if (id && c.plugin !== id) return snack(tr("这不是“{{name}}”的插件包", { name: installedName(board.snapshot.plugins.find((p) => p.id === id)!.package!.manifest) }));
      setChecked(c);
    } catch (e) {
      snack(forUser(tr("检查插件包"), e));
    } finally {
      setBusy(null);
    }
  };
  const install = (c: CheckedPackage, on: Enabled | undefined) => {
    setChecked(null);
    try {
      store.commit([{ op: "plugin.install", plugin: c.plugin, manifest: c.manifest, file: c.file, size: c.size, ...(on && { on }) }]);
    } catch (e) {
      if (!(e instanceof Rejected)) throw e;
      return snack(e.message);
    }
    snack(id ? tr("“{{name}}”已更新到 {{version}}", { name: installedName(c.manifest), version: c.manifest.version }) : tr("已安装“{{name}}”", { name: installedName(c.manifest) }));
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
      {checked && <InstallDialog checked={checked} installed={board.snapshot.plugins.some((p) => p.id === checked.plugin)} onClose={() => setChecked(null)} onInstall={install} />}
    </>
  );
  return { pick: () => busy === null && input.current!.click(), busy, element };
}

/** Checking a package unpacks and packs it again: 20 MB on a slow server. */
const CHECK_TIMEOUT_MS = 2 * 60_000;

type Where = "here" | "all" | "phones" | "computers" | "none";

/** What installing `checked` gives: what the plugin is, adds, may do and runs on, where to turn it on unless it
 * is installed already, which an update keeps. */
function InstallDialog({ checked, installed, onClose, onInstall }: { checked: CheckedPackage; installed: boolean; onClose(): void; onInstall(c: CheckedPackage, on: Enabled | undefined): void }) {
  const { board } = useView();
  const m = checked.manifest;
  const me = thisDevice(board.me);
  const devices = board.snapshot.devices ?? [];
  const [where, setWhere] = useState<Where>(() => (m.one_device ? "here" : defaultOn(m)));
  const name = installedName(m);
  const footer = (
    <>
      <button className="text-btn" onClick={onClose}>
        {tr("取消")}
      </button>
      <button className="filled-btn" onClick={() => onInstall(checked, installed ? undefined : where === "here" ? [me] : where)}>
        {installed ? tr("更新") : tr("安装")}
      </button>
    </>
  );
  return (
    <Modal title={installed ? tr("更新到 {{version}}？", { version: m.version }) : tr("安装“{{name}}”？", { name })} onClose={onClose} footer={footer}>
      <p className="group-note">
        {tr("{{name}} {{version}} · {{author}}", { name, version: m.version, author: m.author.name })}
        <br />
        {said(m.description)}
      </p>
      <Listed title={tr("加入")} items={adds(m)} />
      <Listed title={tr("权限")} items={allows(m)} />
      {m.network_reason && <p className="group-note">{said(m.network_reason)}</p>}
      <p className="group-note">{caution(m)}</p>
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
      {!installed && m.one_device && <p className="group-note">{tr("这个插件只应在一台设备上运行，否则几台设备会各做一遍")}</p>}
    </Modal>
  );
}
