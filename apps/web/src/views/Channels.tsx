// The ways reminders also go out by from the server (docs/design/push.md): their group on “提醒”, a page
// of settings for each, as the server keeps them for the account, and the address email goes to.

import { useEffect, useId, useRef, useState } from "react";
import { Redirect, useLocation } from "wouter";
import type { Channel } from "../api/types/Channel";
import type { ChannelKind } from "../api/types/ChannelKind";
import type { EmailAddress } from "../api/types/EmailAddress";
import type { EmailCode } from "../api/types/EmailCode";
import type { Quiet } from "../api/types/Quiet";
import type { SetChannel } from "../api/types/SetChannel";
import type { User } from "../api/types/User";
import { ApiError, api } from "../api/http";
import { tr } from "../i18n";
import { inLocalMode } from "../local";
import { filterParts, keptFilter, savedFilter } from "../next-filter";
import { zoneHere } from "../prefs";
import { useSession, useView } from "../session";
import { Action, Switch } from "../ui/controls";
import { Modal, forUser, useFailure, useFeedback } from "../ui/feedback";
import { TimeRow } from "./due";
import { FilterPanel } from "./filter";
import { channelUrl, settingsUrl } from "./nav";

const TITLES: Record<ChannelKind, string> = { email: tr("邮件") };

export const channelTitle = (kind: ChannelKind) => TITLES[kind];

/** The way whose page is at `location`, if it is one's. */
export const channelAt = (location: string) => (Object.keys(TITLES) as ChannelKind[]).find((k) => location === channelUrl(k)) ?? null;

const url = (kind: ChannelKind) => `/me/channels/${kind}`;

/** On “提醒”: a row for each way the server offers, leading to its page; to the administrator of a server
 * that sends no email, where to set it up. None in local mode, which has no server to send them. */
export function ChannelRows() {
  const { user } = useSession();
  const [, navigate] = useLocation();
  const [channels, setChannels] = useState<Channel[]>();
  const [error, failed] = useFailure();
  useEffect(() => {
    if (!inLocalMode()) api<Channel[]>("GET", "/me/channels").then(setChannels, failed);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loads once when opened
  }, []);
  if (error) return <p className="form-error">{error}</p>;
  if (!channels) return null;
  const mails = channels.some((c) => c.kind === "email");
  if (!channels.length && !user.is_admin) return null;
  return (
    <>
      <h2 className="group-title">{tr("邮件和推送")}</h2>
      <div className="group settings">
        {!mails && user.is_admin && <Action label={channelTitle("email")} value={tr("未配置发信邮箱")} onClick={() => navigate(settingsUrl("server"))} />}
        {channels.map((c) => (
          <Action key={c.kind} label={channelTitle(c.kind)} value={c.enabled ? tr("已开启") : tr("未开启")} onClick={() => navigate(channelUrl(c.kind))} />
        ))}
      </div>
      <p className="group-note">{tr("到点时同时通过这些方式提醒，供收不到通知的设备使用。")}</p>
    </>
  );
}

/** A way's settings (docs/design/push.md#设置页): on only with somewhere to go, an address verified for
 * email, which is asked for first. */
export function ChannelPage({ kind }: { kind: ChannelKind }) {
  const session = useSession();
  const { board } = useView();
  const { snack } = useFeedback();
  // Undefined until fetched; null where the server no longer offers it.
  const [ch, setCh] = useState<Channel | null>();
  const [user, setUser] = useState(session.user);
  const [open, setOpen] = useState<"address" | "filter" | "quiet" | null>(null);
  const [testing, setTesting] = useState(false);
  const [error, failed] = useFailure();
  // The settings as the server has them, as last heard.
  const kept = useRef<Channel>(undefined);
  // While a change is being saved, those made meanwhile, to go together next.
  const queued = useRef<SetChannel | null>(null);
  useEffect(() => {
    api<Channel[]>("GET", "/me/channels").then((all) => {
      kept.current = all.find((c) => c.kind === kind);
      setCh(kept.current ?? null);
    }, failed);
    void session.check().then(() => setUser(session.user));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loads once when opened
  }, [kind]);
  if (error) return <p className="form-error">{error}</p>;
  if (ch === null) return <Redirect to={settingsUrl("reminders")} replace />;
  if (!ch) return null;
  // Each shown at once and saved one at a time, those made meanwhile together next; should the server
  // not take one, the page shows what it has.
  const change = (to: SetChannel) => {
    setCh((c) => c && { ...c, ...to });
    if (queued.current) {
      queued.current = { ...queued.current, ...to };
      return;
    }
    queued.current = {};
    void send(to);
  };
  const send = async (to: SetChannel): Promise<void> => {
    try {
      kept.current = await api<Channel>("PUT", url(kind), to);
    } catch (e) {
      queued.current = null;
      setCh(kept.current);
      return snack(forUser(tr("修改设置"), e));
    }
    const next = queued.current;
    queued.current = null;
    if (next && Object.keys(next).length) {
      queued.current = {};
      return send(next);
    }
    setCh(kept.current);
  };
  const turn = (on: boolean) => {
    if (on && !user.email) return setOpen("address");
    if (on) zoneHere(session);
    change({ enabled: on });
  };
  const test = async () => {
    setTesting(true);
    try {
      await api("POST", `${url(kind)}/test`, undefined, 60_000);
      snack(tr("已发送测试邮件"));
    } catch (e) {
      snack(e instanceof ApiError ? e.message : forUser(tr("发送测试邮件"), e));
    } finally {
      setTesting(false);
    }
  };
  const filter = savedFilter(board, ch.filter);
  return (
    <>
      <div className="group settings">
        <Switch label={tr("邮件提醒")} sub={tr("到点时同时发送邮件，供收不到通知的设备使用")} on={ch.enabled} onChange={turn} />
        {user.email && <Action label={tr("邮箱")} value={user.email} onClick={() => setOpen("address")} />}
      </div>
      {ch.enabled && (
        <>
          <h2 className="group-title">{tr("发送")}</h2>
          <div className="group settings">
            <Switch label={tr("到点提醒")} on={ch.remind} onChange={(remind) => change({ remind })} />
            <Switch label={tr("每日汇总")} sub={tr("每天发送一份当天和逾期的事项")} on={ch.digest !== null} onChange={(on) => change({ digest: on ? "21:00" : null })} />
            {ch.digest !== null && <TimeRow label={tr("发送时间")} value={ch.digest} onChange={(digest) => change({ digest })} />}
          </div>
          <h2 className="group-title">{tr("范围")}</h2>
          <div className="group settings">
            <Action label={tr("文件夹和标签")} value={filterParts(board, filter).join(tr("、")) || tr("全部")} onClick={() => setOpen("filter")} />
            <Switch label={tr("隐藏内容")} sub={tr("不含事项的标题和文件夹，只写有几项提醒")} on={ch.hide} onChange={(hide) => change({ hide })} />
            <Action label={tr("免打扰")} value={ch.quiet ? `${ch.quiet.from}–${ch.quiet.to}` : tr("关")} onClick={() => setOpen("quiet")} />
          </div>
          <p className="group-note">{tr("免打扰时段内的提醒，在时段结束时合为一条发送。")}</p>
          <div className="group settings">
            <Action label={tr("发送测试邮件")} onClick={() => void (testing || test())} />
          </div>
          <p className="group-note">{tr("邮件经由服务器的发信邮箱和所用邮箱的服务商送达，含事项的标题、时间和文件夹。")}</p>
        </>
      )}
      {open === "address" && (
        <VerifyEmail
          address={user.email ?? ""}
          onClose={() => setOpen(null)}
          onVerified={(u) => {
            zoneHere(session);
            session.setUser(u);
            setUser(u);
            // Verified, the address takes email reminders on.
            if (kept.current) kept.current = { ...kept.current, enabled: true };
            setCh((c) => c && { ...c, enabled: true });
            setOpen(null);
          }}
        />
      )}
      {open === "filter" && <FilterPanel filter={filter} set={(to) => change({ filter: keptFilter({ ...filter, ...to }) })} onClose={() => setOpen(null)} />}
      {open === "quiet" && <QuietHours quiet={ch.quiet} save={(quiet) => change({ quiet })} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Picks the quiet hours, or turns them off; hours that start as they end are none. */
function QuietHours({ quiet, save, onClose }: { quiet: Quiet | null; save(to: Quiet | null): void; onClose(): void }) {
  const [hours, setHours] = useState<Quiet>(quiet ?? { from: "23:00", to: "07:00" });
  const done = (to: Quiet | null) => {
    save(to);
    onClose();
  };
  return (
    <Modal
      title={tr("免打扰")}
      onClose={onClose}
      footer={
        <>
          {quiet && (
            <button className="text-btn" onClick={() => done(null)}>
              {tr("关闭免打扰")}
            </button>
          )}
          <button className="text-btn" onClick={onClose}>
            {tr("取消")}
          </button>
          <button className="filled-btn" onClick={() => done(hours)} disabled={hours.from === hours.to}>
            {tr("保存")}
          </button>
        </>
      }
    >
      <div className="group settings">
        <TimeRow label={tr("开始")} value={hours.from} onChange={(from) => setHours({ ...hours, from })} />
        <TimeRow label={tr("结束")} value={hours.to} onChange={(to) => setHours({ ...hours, to })} />
      </div>
    </Modal>
  );
}

/** Takes an address for email reminders, once the code sent to it is entered; the one before stays until then. */
function VerifyEmail({ address: before, onClose, onVerified }: { address: string; onClose(): void; onVerified(u: User): void }) {
  const [address, setAddress] = useState(before);
  const [code, setCode] = useState("");
  // Where the code went.
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const send = async () => {
    const to = address.trim();
    if (!to) return setError({ message: tr("请填写邮箱"), field: "address" });
    setBusy(true);
    try {
      await api("POST", "/me/email", { address: to } satisfies EmailAddress);
      setSent(to);
      setError(null);
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      setError({ message: e.message, field: e.field ?? "address" });
    } finally {
      setBusy(false);
    }
  };
  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return setError({ message: tr("请填写验证码"), field: "code" });
    setBusy(true);
    try {
      onVerified(await api<User>("POST", "/me/email/verify", { code: code.trim() } satisfies EmailCode));
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      setError({ message: e.message, field: e.field });
      setBusy(false);
    }
  };
  const wrong = (field: string) => error?.field === field;
  const form = useId();
  return (
    <Modal
      title={tr("验证邮箱")}
      onClose={onClose}
      footer={
        <>
          {error && (
            <p className="form-error" role="alert">
              {error.message}
            </p>
          )}
          <button type="button" className="text-btn" onClick={onClose}>
            {tr("取消")}
          </button>
          <button type="button" className="tonal-btn" onClick={() => void send()} disabled={busy}>
            {sent ? tr("重新发送") : tr("发送验证码")}
          </button>
          <button className="filled-btn" form={form} disabled={busy || !sent}>
            {tr("验证")}
          </button>
        </>
      }
    >
      <form id={form} onSubmit={verify}>
        <label className={`field${wrong("address") ? " error" : ""}`}>
          {tr("邮箱")}
          <input
            type="email"
            autoComplete="email"
            autoFocus
            value={address}
            onChange={(e) => (setAddress(e.target.value), setError(null))}
            aria-invalid={wrong("address")}
          />
        </label>
        <label className={`field${wrong("code") ? " error" : ""}`}>
          <span>
            {tr("验证码")} <span className="hint">{sent ? tr("已发送至 {{sent}}，10 分钟内有效", { sent }) : tr("6 位数字")}</span>
          </span>
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => (setCode(e.target.value), setError(null))}
            aria-invalid={wrong("code")}
          />
        </label>
      </form>
      <p className="group-note">{tr("提醒邮件含事项的标题、时间和文件夹，会经过服务器的发信邮箱和所用邮箱的服务商。")}</p>
    </Modal>
  );
}
