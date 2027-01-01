// What is in a drive encrypted (docs/local/drive.md#加密): turning that on and off, what opens it, and letting another device in. So too
// what a server uploads to one (docs/deploy.md#上传到网盘).

import { type ReactNode, useEffect, useId, useState } from "react";
import { ApiError, api } from "../api/http";
import type { DriveEncryption } from "../api/types/DriveEncryption";
import type { DriveInvite } from "../api/types/DriveInvite";
import type { DriveSecrets } from "../api/types/DriveSecrets";
import type { DriveSync } from "../api/types/DriveSync";
import * as local from "../local";
import { newCode } from "../lock";
import { useView } from "../session";
import { Action, Copyable, Password } from "../ui/controls";
import { Modal, forUser, useFeedback } from "../ui/feedback";
import { QrCode } from "../ui/qr";
import { tr } from "../i18n";
import { sizeLabel } from "./attachments";

/** The least characters a password has, as the server checks too (`crates/server/src/drive/encryption.rs`). */
const SHORTEST = 8;

/** Where a panel of these goes back to, and how it closes. */
type Way = { onBack(): void; onClose(): void };

/** What is said of encrypting one thing or another in a drive. */
export interface Words {
  title: string;
  about: ReactNode;
  /** What the recovery code is for, and what comes of losing it with all else. */
  code: string;
  risk: string;
  /** What another password means. */
  changed: string;
}

/** Of the data devices sync, `about` more to say of it. */
export const dataWords = (about?: ReactNode): Words => ({
  title: tr("加密网盘中的数据"),
  about: (
    <>
      {tr("加密后，网盘服务商也无法查看其中的内容。只需在一台设备上开启，其他设备输入该密码即可同步。")}
      {about}
    </>
  ),
  code: tr("忘记密码时用于打开网盘中的数据。仅显示这一次，请保存到密码管理器或另行记录"),
  risk: tr("如设备全部丢失，且无密码和恢复码，任何人均无法找回网盘中的数据。"),
  changed: tr("保存后，旧密码随即失效。已在同步的设备无需重新输入。"),
});

/** Runs `act` with what went wrong shown, and none of it twice at once. */
function useAct(what: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (act: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await act();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : forUser(what, e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

const Failure = ({ error }: { error: string }) =>
  error && (
    <p className="form-error" role="alert">
      {error}
    </p>
  );

/** One password typed in, given to `onDone` with the button that says `ok`: one that `sets` it typed twice, as a slip would keep the data shut. */
function PasswordPanel({ title, label, about, ok, sets, onDone, onBack, onClose }: { title: string; label: string; about: ReactNode; ok: string; sets?: boolean; onDone(password: string): Promise<unknown> } & Way) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const { busy, error, setError, run } = useAct(title);
  const form = useId();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (sets && [...password].length < SHORTEST) return setError(tr("密码至少 {{count}} 位", { count: SHORTEST }));
    if (sets && again !== password) return setError(tr("两次输入不一致，请重新输入"));
    void run(() => onDone(password));
  };
  const typed = (value: string, set: (value: string) => void) => ({
    autoComplete: sets ? "new-password" : "off",
    value,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => (set(e.target.value), setError("")),
    "aria-invalid": !!error,
  });
  return (
    <Modal
      title={title}
      onBack={onBack}
      onClose={onClose}
      footer={
        <>
          <Failure error={error} />
          <button type="button" className="text-btn" onClick={onBack}>
            {tr("取消")}
          </button>
          <button className="filled-btn" form={form} disabled={busy || !password || (sets && !again)}>
            {busy ? tr("正在连接网盘…") : ok}
          </button>
        </>
      }
    >
      <form id={form} onSubmit={submit}>
        <p className="empty">{about}</p>
        <label className={`field${error ? " error" : ""}`}>
          <span>
            {label} {sets && <span className="hint">{tr("至少 {{count}} 位", { count: SHORTEST })}</span>}
          </span>
          <Password {...typed(password, setPassword)} />
        </label>
        {sets && (
          <label className={`field${error ? " error" : ""}`}>
            <span>{tr("再次输入密码")}</span>
            <Password {...typed(again, setAgain)} />
          </label>
        )}
      </form>
    </Modal>
  );
}

/** Where another device encrypted the data just before this one: what was set here opens nothing. */
export const beaten = () => tr("其他设备先完成了加密，这台设备上设置的密码和恢复码未生效。请输入先完成加密的设备上设置的密码，或恢复码。");

/** What opens the encrypted data, asked for where this device has no key to it. */
export const OpenPanel = (p: { about: string; ok: string; onDone(password: string): Promise<unknown> } & Way) => (
  <PasswordPanel title={tr("网盘中的数据已加密")} label={tr("密码或恢复码")} {...p} />
);

/** A new recovery code to keep; `onKept` once it is. */
function CodePanel({ about, risk, onKept, onBack, onClose }: { about: string; risk: string; onKept(code: string): Promise<unknown> } & Way) {
  const [code] = useState(newCode);
  const { busy, error, run } = useAct(tr("保存恢复码"));
  return (
    <Modal
      title={tr("保存恢复码")}
      onBack={onBack}
      onClose={onClose}
      footer={
        <>
          <Failure error={error} />
          <button className="filled-btn" disabled={busy} onClick={() => void run(() => onKept(code))}>
            {busy ? tr("正在连接网盘…") : tr("我已保存")}
          </button>
        </>
      }
    >
      <Copyable label={tr("恢复码")} text={code} />
      <p className="group-note">{about}</p>
      <p className="group-note">{risk}</p>
    </Modal>
  );
}

/** A password, then a recovery code: both to `onDone` once the code is kept. */
export function EncryptPanels({ words, onDone, onBack, onClose }: { words: Words; onDone(by: DriveEncryption): Promise<unknown> } & Way) {
  const [password, setPassword] = useState<string | null>(null);
  if (password !== null)
    return <CodePanel about={words.code} risk={words.risk} onKept={(recovery) => onDone({ password, recovery })} onBack={() => setPassword(null)} onClose={onClose} />;
  return <PasswordPanel title={words.title} label={tr("密码")} about={words.about} ok={tr("下一步")} sets onDone={async (p) => setPassword(p)} onBack={onBack} onClose={onClose} />;
}

/** The rows that change what opens what is encrypted, and the panel one of them opens, to show in place of the one they are in. */
export function useSecrets(words: Words, change: (to: DriveSecrets) => Promise<unknown>, onClose: () => void): { rows: ReactNode; panel: ReactNode } {
  const { snack } = useFeedback();
  const [open, setOpen] = useState<"password" | "code" | null>(null);
  const way = { onBack: () => setOpen(null), onClose };
  const changed = (to: DriveSecrets, said: string) =>
    change(to).then(() => {
      snack(said);
      setOpen(null);
    });
  const rows = (
    <>
      <Action label={tr("修改密码")} onClick={() => setOpen("password")} />
      <Action label={tr("更换恢复码")} onClick={() => setOpen("code")} />
    </>
  );
  if (open === "password")
    return { rows, panel: <PasswordPanel title={tr("修改密码")} label={tr("新密码")} about={words.changed} ok={tr("保存")} sets onDone={(password) => changed({ password }, tr("密码已修改"))} {...way} /> };
  if (open === "code")
    return { rows, panel: <CodePanel about={tr("点按“我已保存”后，旧的恢复码随即失效")} risk={words.risk} onKept={(recovery) => changed({ recovery }, tr("恢复码已更换"))} {...way} /> };
  return { rows, panel: null };
}

/** Encryption in the settings: turned on, as it goes, and what there is to it then. */
export function EncryptionPanel({ sync, load, onBack, onClose }: { sync: DriveSync; load(): Promise<void> } & Way) {
  const { confirm } = useFeedback();
  const { board } = useView();
  const { rows, panel } = useSecrets(dataWords(), local.changeSecrets, onClose);
  const { busy, error, run } = useAct(tr("关闭加密"));

  if (sync.moving) {
    const { encrypted, done, files } = sync.moving;
    const what = encrypted ? tr("正在加密网盘中的数据。") : tr("正在关闭加密，数据将解密后重新上传。");
    return (
      <Modal
        title={encrypted ? tr("加密") : tr("关闭加密")}
        onBack={onBack}
        onClose={onClose}
        footer={
          <>
            <Failure error={error} />
            <button className="text-btn" disabled={busy} onClick={() => void run(() => local.stayInDrive().then(load).then(onBack))}>
              {encrypted ? tr("停止加密") : tr("保持加密")}
            </button>
          </>
        }
      >
        <p className="empty">
          {what}
          {files > 0 && tr("已上传 {{done}}/{{count}} 个附件。", { done, count: files })}
          {tr("期间照常同步；退出 NextTodo 后，下次启动时继续。")}
        </p>
        {sync.status?.problem && <p className="form-error">{tr("同步受阻：{{problem}}", { problem: sync.status.problem })}</p>}
      </Modal>
    );
  }

  if (sync.encrypted === null) {
    const files = board.snapshot.attachments;
    const size = sizeLabel(files.reduce((n, a) => n + a.size, 0));
    const again = files.length > 0 && tr("已有的 {{count}} 个附件（{{size}}）将加密后重新上传。", { count: files.length, size });
    return <EncryptPanels words={dataWords(again)} onDone={(by) => local.encryptDrive(by).then(load)} onBack={onBack} onClose={onClose} />;
  }

  if (panel) return panel;
  const off = async () => {
    const body = tr("数据将解密后重新上传到网盘，此后网盘服务商可查看其中的内容。");
    if (await confirm({ title: tr("关闭加密？"), body, ok: tr("关闭加密"), danger: true })) await run(() => local.decryptDrive().then(load));
  };
  return (
    <Modal
      title={tr("加密")}
      onBack={onBack}
      onClose={onClose}
      footer={
        <>
          <Failure error={error} />
          <button className="text-btn danger-text" disabled={busy} onClick={() => void off()}>
            {tr("关闭加密")}
          </button>
        </>
      }
    >
      <p className="empty">{tr("网盘中的数据已加密。其他设备加入时，须输入密码或恢复码，或扫描“添加设备”中的二维码。")}</p>
      <div className="group">{rows}</div>
      {local.alone(board.snapshot.devices) && <p className="group-note">{tr("目前仅这台设备在同步，设备丢失后须凭密码或恢复码找回数据，请确认恢复码已保存。")}</p>}
    </Modal>
  );
}

/** What a phone scans to sync through the same folder. */
export function InvitePanel({ encrypted, onBack, onClose }: { encrypted: boolean } & Way) {
  const [qr, setQr] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<DriveInvite>("GET", "/local/sync/invite").then(
      (invite) => setQr(invite.qr),
      (e: unknown) => setError(forUser(tr("生成二维码"), e)),
    );
  }, []);
  return (
    <Modal
      title={tr("添加设备")}
      onBack={onBack}
      onClose={onClose}
      footer={
        <button className="filled-btn" onClick={onBack}>
          {tr("完成")}
        </button>
      }
    >
      {error && <p className="form-error">{error}</p>}
      <p className="empty">{tr("在手机的“借网盘同步”中点按“扫码加入”，扫描此二维码。电脑须手动填写网盘的设置。")}</p>
      {qr && <QrCode rows={qr} label={tr("加入同步的二维码")} />}
      <p className="group-note">
        {encrypted ? tr("二维码包含网盘的密码和解密数据的密钥，请勿截图或发送给他人。") : tr("二维码包含网盘的密码，请勿截图或发送给他人。")}
      </p>
    </Modal>
  );
}
