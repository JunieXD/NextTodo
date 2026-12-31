// The plugins' pages (docs/ui/plugins.md#页面), among the app's own as this device arranges them (pages.tsx).

import { Fragment, useRef, useState } from "react";
import { useSearchParams } from "wouter";
import type { Package } from "../api/types/Package";
import type { FolderId } from "../api/types/FolderId";
import type { PluginId } from "../api/types/PluginId";
import { type PluginPageOf, usePluginPages, useRunning } from "../plugins/here";
import { type Levels, PluginBlock, usePackageImage } from "../plugins/shown";
import { Modal, Tip } from "../ui/feedback";
import { tr } from "../i18n";
import { Icon, Puzzle, Settings } from "../ui/icons";
import { Switch } from "../ui/controls";
import { Fold, FoldTitle } from "../ui/fold";
import { useOpened } from "../opened";
import { useBuiltIn, useView } from "../session";
import { useGroupOpen } from "./closed-groups";
import { moved, rearranged, useRowDrag } from "./drag";
import { pluginPageUrl } from "./nav";
import { type PanelOf, PanelSwitches, panelsAt, placeName, switchable, useKeptPanels } from "./PluginPanels";
import { installedName, said } from "./plugin-switches";

/** The plugin page `location` asks for: none where it asks for none; `null` where that page isn't here. */
export function usePluginPageAt(location: string): PluginPageOf | null | undefined {
  const pages = usePluginPages();
  const [, plugin, page] = /^\/plugins\/(.+)\/([^/]+)$/.exec(location) ?? [];
  if (!plugin) return undefined;
  return pages.find((p) => p.plugin.id === plugin && p.page.id === page) ?? null;
}

/** How a page is kept, as the panels are. */
export const keyOf = ({ plugin, page }: PluginPageOf) => `${plugin.id} ${page.id}`;

/** An icon in package `k`, as big as NextTodo's own and in the text's color like them (an `img` would draw
 * its `currentColor` black): the puzzle piece till it is read. */
export function PluginIcon({ k, path, size = 20 }: { k: Package; path: string; size?: number }) {
  const url = usePackageImage(k.file, path, "icon");
  return url ? (
    <span className="plugin-icon" style={{ "--size": `${size}px`, "--icon": `url(${url})` }} />
  ) : (
    <Icon of={Puzzle} size={size} />
  );
}

/** What page `of` shows, filling the room under its title, telling of its levels to go back from; by the item the address
 * has, of the sidebar or a button of its card. */
export function PluginPageBody({ of, onLevels }: { of: PluginPageOf; onLevels(levels: Levels | null): void }) {
  const [params] = useSearchParams();
  const openedAt = useOpened();
  return (
    <div className="plugin-page">
      <PluginBlock key={pluginPageUrl(of.plugin.id, of.page.id)} plugin={of.plugin} at={{ place: "page", id: of.page.id }} on={{ item: params.get("item") ?? undefined }} openedAt={openedAt} onLevels={onLevels} />
    </div>
  );
}

/** Beside page `of`'s title, “设置” opening in a dialog what its plugin has to set: whether its panels show
 * here, and its settings. */
export function PluginSettingsButton({ of }: { of: PluginPageOf }) {
  const [open, setOpen] = useState(false);
  const m = of.plugin.package!.manifest;
  if (!m.settings && !switchable(of.plugin)) return null;
  return (
    <>
      <Tip label={tr("设置")}>
        <button className="icon-btn" onClick={() => setOpen(true)}>
          <Icon of={Settings} />
        </button>
      </Tip>
      {open && (
        <Modal title={installedName(m)} onClose={() => setOpen(false)}>
          <PanelSwitches plugin={of.plugin} />
          {m.settings && <InstalledSettings id={of.plugin.id} />}
        </Modal>
      )}
    </>
  );
}

/** The settings of plugin `id`, which it shows itself, as tall as they are. */
export function InstalledSettings({ id }: { id: PluginId }) {
  const plugin = useRunning().find((p) => p.id === id);
  return plugin && <PluginBlock plugin={plugin} at={{ place: "settings" }} fit />;
}

/** Folder `folder` as view `of` shows it, filling the room under its title, telling of its levels to go back from. */
export function PluginViewBody({ of, folder, onLevels }: { of: PluginPageOf; folder: FolderId; onLevels?(levels: Levels | null): void }) {
  return (
    <div className="plugin-page">
      <PluginBlock key={`${of.plugin.id} ${of.page.id}`} plugin={of.plugin} at={{ place: "view", id: of.page.id }} on={{ folder }} onLevels={onLevels} />
    </div>
  );
}

/** Over a page's title, the way back down its `levels`, called `names`: each but the latest, going back to it. */
export function LevelCrumbs({ names, levels }: { names: string[]; levels: Levels }) {
  return names.slice(0, -1).map((name, i) => (
    <Fragment key={i}>
      {i > 0 && " / "}
      <button type="button" className="crumb" onClick={() => levels.back(names.length - 1 - i)}>
        {name}
      </button>
    </Fragment>
  ));
}

/** Page `of`'s title, and its plugin's name. */
export const named = ({ plugin, page }: PluginPageOf) => ({ title: said(page.title), name: installedName(plugin.package!.manifest) });

/** “面板” in the plugins' settings: whether each panel shows and in what order, for each place they go in. */
export function PanelSettings() {
  const { board } = useView();
  const running = useRunning();
  const [{ order }] = useKeptPanels();
  const [next, calendar] = [useBuiltIn("next"), useBuiltIn("calendar")];
  // Not on the pages turned off here.
  const places = (["next", "detail", "folder", "calendar", "done", "tray"] as const).filter((at) => (at !== "next" || next) && (at !== "calendar" || calendar)).map((at) => ({ at, panels: panelsAt(running, at, order) })).filter((p) => p.panels.length);
  const [open, turn] = useGroupOpen(board.me, "plugins-panels");
  if (!places.length) return null;
  const count = places.reduce((n, p) => n + p.panels.length, 0);
  return (
    <>
      <FoldTitle label={tr("面板", { context: "group" })} open={open} count={tr("{{count}} 个", { count, context: "panels" })} onToggle={turn} />
      <Fold open={open}>
        {places.map(({ at, panels }) => (
          <Fragment key={at}>
            <h3 className="group-title">{placeName(at)}</h3>
            <PanelRows panels={panels} />
          </Fragment>
        ))}
        <p className="group-note">{tr("长按拖动可调整顺序。仅对这台设备生效")}</p>
      </Fold>
    </>
  );
}

/** The panels of one place, to turn on and off and to drag into another order. */
function PanelRows({ panels }: { panels: PanelOf[] }) {
  const [{ order, hidden }, keep] = useKeptPanels();
  const list = useRef<HTMLDivElement>(null);
  useRowDrag(list, ".row", {
    places: (from) => panels.map((_, at) => ({ at, rows: () => moved(panels.length, from, at) })),
    drop: (from, to) => keep({ order: rearranged(order, panels.map((p) => p.key), moved(panels.length, from, to).map((i) => panels[i].key)) }),
    canInto: () => false,
    into() {},
  });
  return (
    <div className="group settings reorderable" ref={list}>
      {panels.map(({ plugin, panel, key }) => {
        const k = plugin.package!;
        const several = panels.filter((p) => p.plugin.id === plugin.id).length > 1;
        return (
          <Switch
            key={key}
            icon={<PluginIcon k={k} path={k.manifest.icon} />}
            label={installedName(k.manifest)}
            sub={panel.description ? said(panel.description) : several ? panel.id : undefined}
            on={!hidden.includes(key)}
            onChange={(on) => keep({ hidden: on ? hidden.filter((h) => h !== key) : [...hidden, key] })}
          />
        );
      })}
    </div>
  );
}

