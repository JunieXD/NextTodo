// Syncing local mode's data with other devices through a cloud drive (docs/local/drive.md).

import { RefreshCw, ScanQrCode } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useLocation } from "wouter";
import { ApiError, api, harmonyComputer, inCard, phoneApp, webLocal } from "../api/http";
import type { DriveConfig } from "../api/types/DriveConfig";
import type { DriveConfigView } from "../api/types/DriveConfigView";
import type { DriveSync } from "../api/types/DriveSync";
import type { Dropped } from "../api/types/Dropped";
import type { LogBatch } from "../api/types/LogBatch";
import { inPanel } from "../desktop";
import { ago } from "../domain/dates";
import * as local from "../local";
import { NextTodo } from "../native";
import { useSession, useView } from "../session";
import { Action, Password, Switch } from "../ui/controls";
import { Modal, forUser, useFeedback } from "../ui/feedback";
import { Help } from "../ui/help";
import { EncryptPanels, EncryptionPanel, InvitePanel, OpenPanel, dataWords } from "./DriveEncryption";
import { type FieldError, driveHost, useDriveFields } from "./DriveFields";
import { Icon } from "../ui/icons";
import { BETWEEN, tr } from "../i18n";
import { settingsUrl } from "./nav";
import { ON_THE_WAY_MS, UnsentNote, useLasting, useUnsent } from "./status";

/** How often the settings look at how syncing goes while they show it. */
const LOOK_MS = 5000;

/** What to say of the changes made here that came to nothing on what other devices changed, once (docs/local/drive.md#没能保留的改动);
 * null where another window said it. */
async function droppedSaid(): Promise<string | null> {
  const told = await api<Dropped[]>("POST", "/local/sync/dropped");
  if (told.length !== 1) return told.length ? tr("{{count}} 项改动因其他设备上的改动未能保留", { count: told.length }) : null;
  const [{ batch, why }] = told;
  if (batch === null) return tr("AI 设置未能保存：{{why}}", { why });
  const [of] = (await api<{ data: LogBatch[] }>("POST", "/tools/log", { batch })).data;
  return tr("“{{title}}”的改动未能保留：{{why}}", { title: of.head.title, why });
}

/** How syncing goes, as the app's server says, looked at again every few seconds when `watch`, while the
 * page is in front. */
export function useDriveSync(watch: boolean): [DriveSync | null, () => Promise<void>, () => Promise<void>] {
  const session = useSession();
  const { snack } = useFeedback();
  const [, navigate] = useLocation();
  const [sync, setSync] = useState<DriveSync | null>(null);
  /** Whether it failed the last time, which is told once, not at every look till it goes well again. */
  const failed = useRef(false);
  const failing = useCallback(
    (e: unknown) => {
      if (!failed.current) snack(forUser(tr("读取同步的状态"), e));
      failed.current = true;
    },
    [snack],
  );
  const heard = useCallback(
    async (s: DriveSync) => {
      setSync(s);
      // The history is in the main window.
      const text = s.dropped && !inPanel && !inCard ? await droppedSaid() : null;
      if (text) snack({ text, action: tr("查看"), onAction: () => navigate(settingsUrl("log")), news: true });
    },
    [snack, navigate],
  );
  const load = useCallback(
    () =>
      api<DriveSync>("GET", "/local/sync")
        .then(heard)
        .then(() => void (failed.current = false), failing),
    [heard, failing],
  );
  /** Syncs now, and has how it went then (docs/local/drive.md#立即同步). */
  const now = useCallback(async () => {
    const s = await session.syncNow();
    await heard(s).catch(failing);
  }, [session, heard, failing]);
  useEffect(() => {
    // The app page syncs through no drive (docs/local/web.md#不做).
    if (webLocal) return;
    void load();
    if (!watch) return;
    const look = () => document.visibilityState === "visible" && void load();
    const timer = setInterval(look, LOOK_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [load, watch]);
  return [sync, load, now];
}

/** How long after the drive's data was encrypted the user is reminded of the recovery code, with no other device by then. */
const REMIND_AFTER_MS = 3 * 86_400_000;
/** When what was encrypted that they were reminded of. */
const REMINDED = "nexttodo.recoveryReminded";

/** Reminds the user once to have the recovery code at hand, this device being the only one that syncs: with it lost, the password and the
 * code are all that opens the drive's data (docs/local/drive.md#加密). */
function useRecoveryReminder(sync: DriveSync | null) {
  const { board } = useView();
  const { snack } = useFeedback();
  const [, navigate] = useLocation();
  const alone = local.alone(board.snapshot.devices);
  // Looked at with each `sync` heard: its time comes with the app open too.
  useEffect(() => {
    const encrypted = sync?.encrypted ?? null;
    if (encrypted === null || !alone || inPanel || inCard) return;
    if (Date.now() - encrypted < REMIND_AFTER_MS || localStorage.getItem(REMINDED) === String(encrypted)) return;
    const text = tr("网盘中的数据已加密，目前仅这台设备在同步，请确认恢复码已保存");
    snack({ text, action: tr("查看"), onAction: () => navigate(settingsUrl("local")), news: true });
    localStorage.setItem(REMINDED, String(encrypted));
  }, [sync, alone, snack, navigate]);
}

/** How syncing through a drive goes, in a few words, kept in view, and syncing now (docs/ui.md#同步状态);
 * null without a drive. `stopped` when syncing stopped by itself, or waits for a password: the settings say why. */
export function useSyncNow(): { text: string; warn: boolean; busy: boolean; stopped: boolean; sync(): Promise<void> } | null {
  const { snack } = useFeedback();
  const [state, , now] = useDriveSync(true);
  useRecoveryReminder(state);
  const [busy, setBusy] = useState(false);
  // Those just made wait a few seconds for more to go with them.
  const onTheWay = useLasting(!!state?.unsent, ON_THE_WAY_MS);
  useEffect(() => {
    // Back online, the drive is looked at at once, not at the next retry (docs/local/drive.md#运行).
    const back = () => void now().catch((e) => snack(forUser(tr("同步"), e)));
    addEventListener("online", back);
    return () => removeEventListener("online", back);
  }, [now, snack]);
  if (!state || (!state.status && !state.stopped)) return null;
  const sync = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await now();
    } catch (e) {
      snack(forUser(tr("同步"), e));
    } finally {
      setBusy(false);
    }
  };
  if (!state.status) return { text: tr("同步已停止"), warn: true, busy, stopped: true, sync };
  const { enabling, problem, synced_at, locked } = state.status;
  const text = busy
    ? tr("正在同步…")
    : problem
      ? heldUp(state, problem)
      : enabling
        ? tr("正在开启同步…")
        : onTheWay
          ? tr("正在同步 {{count}} 项改动…", { count: state.unsent })
          : state.uploads
            ? tr("正在上传 {{count}} 个附件…", { count: state.uploads })
            : synced_at === null
              ? tr("尚未同步")
              : tr("{{v1}}同步", { v1: ago(synced_at, new Date()) });
  return { text, warn: !busy && !!problem, busy, stopped: locked, sync };
}

/** Why syncing is held up, and how much waits for it here: it is kept on this device. */
const heldUp = ({ unsent }: DriveSync, problem: string) =>
  unsent ? tr("同步受阻：{{problem}}；{{count}} 项改动待同步", { problem, count: unsent }) : tr("同步受阻：{{problem}}", { problem });

/** The phone's line under the date on “接下来” (docs/ui.md#同步状态). */
export function SyncLine() {
  const shown = useSyncNow();
  const unsent = useUnsent();
  const [dialog, setDialog] = useState(false);
  if (!shown) return <UnsentNote />;
  const { text, warn } = unsent ?? shown;
  return (
    <>
      <button className={`sync-line${warn ? " warn" : ""}${shown.busy ? " spin" : ""}`} onClick={() => (shown.stopped ? setDialog(true) : void shown.sync())}>
        <Icon of={RefreshCw} size={14} />
        <span>{text}</span>
      </button>
      {dialog && <DriveSyncDialog onClose={() => setDialog(false)} />}
    </>
  );
}

/** The drive, in a few words: its host or bucket, and the folder. */
const where = (d: DriveConfigView) => `${driveHost(d)}/${d.folder}`;

/** How syncing goes, in a line, once `sync` is known, `warn` where something is to be done about it: on the settings'
 * card, and over the dialog's buttons. */
export function useSyncLine(sync: DriveSync | null): { text: string; warn: boolean } {
  const unsent = useUnsent();
  if (unsent) return unsent;
  if (!sync) return { text: " ", warn: false };
  if (!sync.drive || !sync.status) return sync.stopped ? { text: tr("同步已停止：{{stopped}}", { stopped: sync.stopped }), warn: true } : { text: tr("数据仅保存在这台设备上，不同步"), warn: false };
  const { enabling, problem, synced_at } = sync.status;
  if (problem) return { text: heldUp(sync, problem), warn: true };
  if (enabling) return { text: tr("正在上传数据到网盘 {{v1}}", { v1: where(sync.drive) }), warn: false };
  if (sync.moving) return { text: sync.moving.encrypted ? tr("正在加密网盘中的数据…") : tr("正在关闭网盘中数据的加密…"), warn: false };
  const last = synced_at === null ? tr("尚未同步") : tr("{{v1}}同步", { v1: ago(synced_at, new Date()) });
  return { text: tr("借网盘同步到 {{v1}}，{{v2}}", { v1: where(sync.drive), v2: last }), warn: false };
}

/** Turning syncing on, or how it goes, changing how to reach the drive and stopping it while it is on. */
export function DriveSyncDialog({ onClose }: { onClose(): void }) {
  const [sync, load] = useDriveSync(true);
  const [open, setOpen] = useState<"drive" | "encryption" | "invite" | null>(null);
  // Encrypted by another device meanwhile, it waits for what opens it: the others say what no longer holds.
  if (sync?.status?.locked && (open === "encryption" || open === "invite")) setOpen(null);
  if (!sync) return null;
  const back = () => setOpen(null);
  // Each a panel of its own, its buttons in the footer.
  if (!sync.drive) return <DriveForm stopped={sync.stopped} onCancel={onClose} onDone={onClose} />;
  if (open === "drive") return <DriveForm shown={sync.drive} onCancel={back} onDone={() => (back(), void load())} />;
  if (open === "encryption") return <EncryptionPanel sync={sync} load={load} onBack={back} onClose={onClose} />;
  if (open === "invite") return <InvitePanel encrypted={sync.encrypted !== null} onBack={back} onClose={onClose} />;
  return <Syncing sync={sync} onOpen={setOpen} onChanged={() => void load()} onClose={onClose} />;
}

/** What opens the drive's data, asked for by a device it was encrypted without. */
function Unlock({ onDone }: { onDone(): void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await local.unlockDrive(password);
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : forUser(tr("打开网盘中的数据"), e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit}>
      <label className={`field${error ? " error" : ""}`}>
        <span>{tr("密码或恢复码")}</span>
        <Password autoComplete="off" value={password} onChange={(e) => (setPassword(e.target.value), setError(""))} aria-invalid={!!error} />
      </label>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button className="filled-btn" disabled={busy || !password}>
          {busy ? tr("正在连接网盘…") : tr("继续同步")}
        </button>
      </div>
    </form>
  );
}

function Syncing({ sync, onOpen, onChanged, onClose }: { sync: DriveSync; onOpen(what: "drive" | "encryption" | "invite"): void; onChanged(): void; onClose(): void }) {
  const { confirm, snack } = useFeedback();
  const { text, warn } = useSyncLine(sync);
  const [busy, setBusy] = useState(false);
  const stop = async () => {
    const body = tr("这台设备的数据保留，之后的改动不再同步，网盘中的数据不变。再次开启时，将用网盘中的数据替换这台设备的数据。");
    if (!(await confirm({ title: tr("停止同步？"), body, ok: tr("停止同步"), danger: true }))) return;
    const anyway = (body: string) => confirm({ title: tr("仍然停止同步？"), body, ok: tr("仍然停止"), danger: true });
    setBusy(true);
    try {
      if (await local.stopSyncing(anyway)) onChanged();
    } catch (e) {
      snack(forUser(tr("停止同步"), e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={tr("借网盘同步")}
      onClose={onClose}
      footer={
        <>
          <button className="text-btn danger-text" onClick={stop} disabled={busy}>
            {busy ? tr("正在停止…") : tr("停止同步")}
          </button>
          <button className="text-btn" onClick={() => onOpen("drive")} disabled={busy || sync.status?.enabling}>
            {tr("修改")}
          </button>
        </>
      }
    >
      <p className={warn ? "form-error" : "empty"}>{text}</p>
      {sync.status?.locked ? (
        <Unlock onDone={onChanged} />
      ) : (
        !sync.status?.enabling && (
          <div className="group">
            <Action label={tr("加密")} value={encryptionValue(sync)} onClick={() => onOpen("encryption")} />
            <Action label={tr("添加设备")} onClick={() => onOpen("invite")} />
          </div>
        )
      )}
    </Modal>
  );
}

const encryptionValue = ({ moving, encrypted }: DriveSync) =>
  moving ? (moving.encrypted ? tr("正在加密…") : tr("正在关闭…")) : encrypted === null ? tr("未开启") : tr("已开启");

/** What the QR code of a device that syncs begins with (`crates/server/src/drive/encryption.rs`): the settings and the key follow, as
 * turning syncing on takes them. */
const DRIVE_LINK = "nexttodo://drive?";

/** The drive's settings: to turn syncing on with, or, `shown` those it has, to reach it with from now on,
 * its password or key given again. */
function DriveForm({ shown, stopped = null, onCancel, onDone }: { shown?: DriveConfigView; stopped?: string | null; onCancel(): void; onDone(): void }) {
  const session = useSession();
  const { confirm, snack } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FieldError | null>(stopped ? { message: tr("同步已停止：{{stopped}}", { stopped }) } : null);
  const drive = useDriveFields(shown, "NextTodo", error, () => setError(null));
  const [encrypts, setEncrypts] = useState(false);
  // What is asked next: what is to open the data, or what does.
  const [next, setNext] = useState<"encrypt" | "open" | null>(null);
  const join = async (config: DriveConfig, opens?: local.DriveOpens) => {
    const replace = (body: string) => {
      const plain = encrypts && !opens?.password ? `${body}${tr("网盘中的数据未加密，加入后可开启。")}` : body;
      return confirm({ title: tr("用网盘中的数据替换这台设备上的全部数据？"), body: plain, ok: tr("替换"), danger: true });
    };
    if (await local.syncThrough(config, replace, session, opens)) {
      snack(tr("已开启借网盘同步"));
      onDone();
    }
  };
  const run = async (act: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await act();
    } catch (e) {
      if (!(e instanceof ApiError)) return snack(forUser(tr("开启同步"), e));
      if (e.code === "encrypted") return setNext("open");
      setError({ message: e.message, field: e.field });
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (shown) {
        await local.changeDrive(drive.config);
        snack(tr("已保存，照常同步"));
        return onDone();
      }
      if (encrypts) {
        try {
          await local.lookAtDrive(drive.config);
          return setNext("encrypt");
        } catch (e) {
          // Another device's, not encrypted: joined as that is.
          if (!(e instanceof ApiError && e.code === "has_data")) throw e;
        }
      }
      await join(drive.config);
    });
  };
  const scan = async () => {
    const { text } = await NextTodo.scanQr({ prefix: DRIVE_LINK });
    if (!text) return;
    // As the server checks it.
    const { config, key } = JSON.parse(text.slice(DRIVE_LINK.length)) as { config: DriveConfig; key?: string };
    drive.fill(config);
    await join(config, { key });
  };
  const form = useId();
  const back = () => setNext(null);
  if (next === "encrypt") return <EncryptPanels words={dataWords()} onDone={(encryption) => join(drive.config, { encryption })} onBack={back} onClose={onCancel} />;
  if (next === "open") {
    const about = tr("先开启同步的设备已加密该文件夹中的数据，请输入在该设备上设置的密码，或恢复码。");
    return <OpenPanel about={about} ok={tr("继续")} onDone={(password) => join(drive.config, { password })} onBack={back} onClose={onCancel} />;
  }
  return (
    <Modal
      title={tr("借网盘同步")}
      onClose={onCancel}
      footer={
        <>
          {error && (
            <p className="form-error" role="alert">
              {error.message}
            </p>
          )}
          <button type="button" className="text-btn" onClick={onCancel}>
            {tr("取消")}
          </button>
          <button className="filled-btn" form={form} disabled={busy}>
            {busy ? tr("正在连接网盘…") : shown ? tr("保存") : tr("开启")}
          </button>
        </>
      }
    >
      <form id={form} onSubmit={submit}>
        <p className="empty">
          {shown ? (
            tr("网盘的密码、密钥或地址变更时在此处修改，同步照常进行。密码和 Secret Access Key 须重新填写。如需更换网盘，请先停止同步，再在新网盘上开启。")
          ) : (
            <>
              {tr("多台设备的本机模式通过网盘同步，无需服务器，改动几十秒内同步到其他设备。请先在数据最全的设备上开启；其他设备开启时，本机数据将被网盘中的数据替换，不合并。")}
              {BETWEEN}
              <Help to="local#drive">{tr("如何设置")}</Help>
            </>
          )}
        </p>
        {!shown && phoneApp && !harmonyComputer && (
          <div style={{ margin: "0 16px 14px" }}>
            <button type="button" className="tonal-btn" style={{ width: "100%" }} disabled={busy} onClick={() => void run(scan)}>
              <Icon of={ScanQrCode} size={20} />
              {tr("扫码加入")}
            </button>
          </div>
        )}
        {!shown && drive.kinds}
        {drive.fields}
        {!shown && (
          <div className="group">
            <Switch label={tr("加密网盘中的数据")} sub={tr("网盘服务商也无法查看其中的内容")} on={encrypts} onChange={setEncrypts} />
          </div>
        )}
      </form>
    </Modal>
  );
}
