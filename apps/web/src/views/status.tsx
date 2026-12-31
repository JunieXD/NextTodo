// What is told of changes made here that have not got to the server (docs/ui.md#没有送达的改动).

import { useEffect, useState, useSyncExternalStore } from "react";
import { connectedLocally, serverUrl } from "../api/http";
import { blockedPort } from "../api/ports";
import { sentences, tr } from "../i18n";
import { useConnection, useSession, useView } from "../session";

/** How long changes may be on their way before it is told: usually they are there at once. */
export const ON_THE_WAY_MS = 5000;

/** Whether `on` has held for `ms`. */
export function useLasting(on: boolean, ms: number) {
  const [lasted, setLasted] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setLasted(true), ms);
    return () => {
      clearTimeout(timer);
      setLasted(false);
    };
  }, [on, ms]);
  return on && lasted;
}

/** What keeps the changes made here from the server, or that they are on their way for a while, `warn` where there is
 * something to be done about it; null with nothing to tell. */
export function useUnsent(): { text: string; warn: boolean } | null {
  const session = useSession();
  const { user, files } = session;
  const { pending } = useView();
  const connection = useConnection();
  const barred = useSyncExternalStore(session.watchConnection, session.syncBarred);
  const stuck = useSyncExternalStore(files.watch, files.stuck);
  const onTheWay = useLasting(pending > 0, ON_THE_WAY_MS);
  const waiting = pending ? tr("{{count}} 项改动待同步。", { count: pending }) : "";
  const told = (why: string, warn: boolean) => ({ text: sentences([why, waiting]), warn });
  if (connection === "offline") {
    if (connectedLocally()) return told(tr("本机的服务端无响应，请重新打开 NextTodo。"), true);
    const port = blockedPort(serverUrl() ?? "");
    if (port) return told(tr("浏览器内核禁止连接端口 {{port}}，请将服务器改用其他端口后重新登录。", { port }), true);
    if (barred) return told(tr("服务器可以访问，但同步连接无法建立，请检查反向代理是否已开启 WebSocket。"), true);
    // Away from the device it connects to is where a phone often is.
    if (user.local) return told(tr("无法连接主机（{{host}}），请打开主机上的 NextTodo，并确认在同一网络。", { host: (serverUrl() || location.origin).replace(/^https?:\/\//, "") }), false);
    if (!navigator.onLine) return { text: pending ? tr("离线，{{count}} 项改动待同步", { count: pending }) : tr("离线"), warn: false };
    return { text: pending ? tr("无法连接服务器，{{count}} 项改动待同步", { count: pending }) : tr("无法连接服务器"), warn: false };
  }
  if (stuck) return told(tr("附件“{{name}}”上传失败：{{reason}}。", { ...stuck }), true);
  return onTheWay ? { text: tr("正在同步 {{count}} 项改动…", { count: pending }), warn: false } : null;
}

/** That, in lines of their own. */
export function UnsentNote() {
  const unsent = useUnsent();
  return unsent && <p className={`status-note${unsent.warn ? " warn" : ""}`}>{unsent.text}</p>;
}
