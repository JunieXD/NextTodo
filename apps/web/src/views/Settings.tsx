// What is on the settings' pages: a home page that lists the sections, each a page of its own (docs/ui/settings.md).

import { ArrowLeftRight, ChevronRight } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import { useAccounts } from "../accounts";
import { useLocation } from "wouter";
import { app, phoneApp, serverUrl, webLocal } from "../api/http";
import * as local from "../local";
import { useServerVersions } from "../server-update";
import { builtInHere } from "../builtins";
import { useSession, useView } from "../session";
import { Icon } from "../ui/icons";
import { newer, usePending } from "../updates";
import { About } from "./About";
import { AiPage, useAiSummary } from "./AiSettings";
import { NotificationSettings, SystemSettings } from "./Background";
import { DesktopSystem } from "./DesktopSystem";
import { ChannelPage } from "./Channels";
import { IcalSettings } from "./ical";
import { LanIcalSettings } from "./lan";
import { RemindSettings } from "./RemindSettings";
import { useDriveSync, useSyncLine } from "./DriveSync";
import { LockPage } from "./Lock";
import { LogPage } from "./Log";
import { ServerPage } from "./ServerSettings";
import { WidgetSettings } from "./WidgetSettings";
import { type SettingsSection, settingsUrl } from "./nav";
import { Account } from "./AccountSettings";
import { AccountsSheet, accountLines, addAccount } from "./accounts";
import { LocalMode } from "./LocalSettings";
import { WebLocalMode } from "./WebLocal";
import { Appearance } from "./AppearanceSettings";
import { Lists } from "./ListSettings";
import { PageSettings } from "./PageSettings";
import { TagSettings } from "./TagSettings";
import { Agent } from "./AgentSettings";
import { PluginPage, PluginsPage } from "./PluginSettings";
import { type SettingsAt, sectionIcon, settingsTitle, useSections } from "./settings-pages";
import { tr } from "../i18n";

function SettingsHome() {
  const [, navigate] = useLocation();
  const session = useSession();
  const { user } = session;
  const accounts = useAccounts();
  const [switching, setSwitching] = useState(false);
  const kept = accounts.find((a) => a.user.id === user.id);
  // In the app, as in the list of accounts to switch to.
  const card = kept ? accountLines(kept) : { name: user.display_name, sub: tr("用户名 {{username}}", { username: user.username }) };
  const ai = useAiSummary();
  const pending = usePending();
  const server = useServerVersions();
  const upgradable = user.is_admin && !local.inLocalMode() && server?.latest && newer(server.latest, server.server);
  const waiting = useView().board.snapshot.plugins.filter((p) => p.package?.pending).length;
  // Only what is worth seeing without opening it.
  const values: Partial<Record<SettingsSection, string>> = {
    plugins: waiting ? tr("{{count}} 个待确认更新", { count: waiting }) : undefined,
    ai,
    server: upgradable ? tr("可升级") : undefined,
    about: pending ? tr("有新版本") : undefined,
  };
  const open = (s: SettingsSection) => () => navigate(settingsUrl(s));
  return (
    <div className="settings-page">
      {useSections().map((group) => (
        <div key={group[0]} className="group">
          {group.map((s) => (
            <Fragment key={s}>
              <Entry onClick={open(s)}>
                {s === "account" ? (
                  <>
                    <span className="avatar" style={{ margin: 0 }}>
                      {[...card.name][0]}
                    </span>
                    <span className="folder-main">
                      <span>{card.name}</span>
                      <span className="folder-sub">{card.sub}</span>
                    </span>
                  </>
                ) : (
                  <>
                    <span className="token-ic">
                      <Icon of={sectionIcon(s)} size={18} />
                    </span>
                    {s === "local" && !webLocal ? (
                      <LocalCard />
                    ) : (
                      <>
                        <span className="row-name">{settingsTitle(s)}</span>
                        <span className="row-value long">{values[s]}</span>
                      </>
                    )}
                  </>
                )}
              </Entry>
              {(s === "account" || s === "local") && accounts.length > 1 && (
                <Entry onClick={() => setSwitching(true)}>
                  <span className="token-ic">
                    <Icon of={ArrowLeftRight} size={18} />
                  </span>
                  <span className="row-name">{tr("切换账号")}</span>
                  <span className="row-value long">{tr("{{count}} 个", { count: accounts.length, context: "account" })}</span>
                </Entry>
              )}
            </Fragment>
          ))}
        </div>
      ))}
      {switching && <AccountsSheet session={session} onAdd={() => void addAccount(session)} onClose={() => setSwitching(false)} />}
    </div>
  );
}

/** A row on the home page that leads to a section. */
function Entry({ onClick, children }: { onClick(): void; children: ReactNode }) {
  return (
    <button className="row" onClick={onClick}>
      <div className="row-inner">
        {children}
        <span className="chev">
          <Icon of={ChevronRight} size={18} />
        </span>
      </div>
    </button>
  );
}

export function SettingsPage({ at: { section, channel, plugin }, onSignOut }: { at: SettingsAt; onSignOut(): void }) {
  const { board } = useView();
  if (plugin) {
    return (
      <div className="settings-page">
        <PluginPage at={plugin} />
      </div>
    );
  }
  if (channel) {
    return (
      <div className="settings-page">
        <ChannelPage kind={channel} />
      </div>
    );
  }
  if (!section) return <SettingsHome />;
  const pages: Record<SettingsSection, () => ReactNode> = {
    account: () => <Account onSignOut={onSignOut} />,
    local: () => (webLocal ? <WebLocalMode /> : <LocalMode />),
    log: () => <LogPage />,
    lock: () => <LockPage />,
    appearance: () => <Appearance />,
    pages: () => <PageSettings />,
    lists: () => <Lists />,
    tags: () => <TagSettings />,
    reminders: () => (
      <>
        <RemindSettings />
        {phoneApp && <NotificationSettings />}
      </>
    ),
    widget: () => <WidgetSettings />,
    system: () => (
      <>
        {builtInHere(board, "ical") && (!local.inLocalMode() ? <IcalSettings base={serverUrl() || location.origin} /> : app === "desktop" ? <LanIcalSettings /> : <IcalSettings base={null} />)}
        {app === "android" || app === "harmony" ? <SystemSettings /> : app === "desktop" && <DesktopSystem />}
      </>
    ),
    plugins: () => <PluginsPage />,
    ai: () => <AiPage />,
    agent: () => <Agent />,
    server: () => <ServerPage />,
    about: () => <About />,
  };
  return <div className="settings-page">{pages[section]()}</div>;
}

/** In place of the account's row: where the data is, and how syncing it through a drive goes. */
function LocalCard() {
  const [sync] = useDriveSync(false);
  const { text, warn } = useSyncLine(sync);
  return (
    <span className="folder-main">
      <span>{tr("本机模式")}</span>
      {/* Held up or stopped, the reason whole: it says what to do (docs/ui.md#同步状态). */}
      <span className={warn ? "folder-sub full" : "folder-sub"}>{text}</span>
    </span>
  );
}
