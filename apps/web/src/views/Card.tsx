// Android's quick add card over another app (docs/android.md#快速添加小窗): the quick add bar of what
// is next on a sheet at the bottom, with what another app shared in it; out of sight once what was added
// is saved on the device, its page going on behind until the server has it, and AI has organized it.

import { type ReactNode, useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { useLocation } from "wouter";
import { localAiConfig, useLocalRunner } from "../ai";
import { settle } from "../mobile/watch";
import { NextTodo } from "../native";
import { pagedFilters } from "../next-filter";
import { useBuiltIn, useConnection, usePrefs, useSession, useView } from "../session";
import type { Session } from "../signed-in";
import { useBack } from "../ui/back";
import { forUser, goneFromSight, useFeedback } from "../ui/feedback";
import { choosingFiles, useKeepFiles } from "./attachments";
import { takeSharedInto } from "./add-draft";
import { QuickAdd, type Sent } from "./quick-add";
import { quickAddPlace } from "../sync/drafts";
import { tr } from "../i18n";

/** The height the bar last had, which the sheet keeps from when the page shows until the bar is drawn: index.html
 * draws the same. */
const BAR = "nexttodo.cardBar";

const BarRoom = () => <div style={{ height: Number(localStorage.getItem(BAR)) || 91 }} />;

/** How long the card waits out of sight for AI organizing what was sent to end, for the notification of how it went
 * to come from here where the app's window doesn't run (docs/ai.md#整理请求): past that the system has often frozen
 * the app. */
const ORGANIZING_MS = 2 * 60_000;

const keepBar = (el: HTMLDivElement | null) => {
  if (el) localStorage.setItem(BAR, String(el.offsetHeight));
};

/** The card while the app opens the session: its sheet, nothing on it yet. */
export function CardWaiting() {
  return (
    <div className="app phone card">
      <div className="card-page">
        <div className="card-sheet">
          <BarRoom />
        </div>
      </div>
    </div>
  );
}

/** Whether, once what another app shared is in the bar (`shared`), what was made here is safe: written on this
 * device, or confirmed by the server. */
async function safe(session: Session, shared: Promise<void>) {
  await shared;
  return (await session.store.saved()) || session.store.getView().pending === 0;
}

/** Closes the card once what was made here is safe and the widgets and reminders have it: the page goes with
 * it. What the server has not confirmed yet goes on from the app's window, if open. */
async function close(session: Session, shared: Promise<void>) {
  if (!(await safe(session, shared))) return;
  await settle();
  session.handOver();
  await NextTodo.closeCard();
}

export function Card() {
  const session = useSession();
  const { store } = session;
  const { board, pending } = useView();
  const aiOn = useBuiltIn("ai");
  const connection = useConnection();
  const { snack } = useFeedback();
  const keepFiles = useKeepFiles();
  const [location] = useLocation();
  const [taken, setTaken] = useState(false);
  /** Resolves once `taken`. */
  const [taking] = useState(() => {
    let done!: () => void;
    return { promise: new Promise<void>((r) => (done = r)), done };
  });
  const [sent, setSent] = useState<Sent>();
  /** The folder it adds to, opened from a widget that shows one (docs/android/widgets.md#切换文件夹): as that folder's
   * quick add. The day it adds to, and the time on it, from a day of the “一周” widget or an hour of the “时间轴”
   * one: as the calendar's. The page of a filter it adds to, from one that shows it: as that page's. */
  const [{ into, on, at, page }] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return { into: params.get("into"), on: params.get("on") ?? undefined, at: params.get("at"), page: params.get("page") };
  });
  // Gone since the widget last heard, or from another app, which may name anything.
  const folder = into !== null && board.inTree(into) && board.editable(into) ? into : undefined;
  const of = pagedFilters(usePrefs().filters).find((f) => f.page === page);
  const place = quickAddPlace(folder, on, of?.page);
  /** The server would not start the AI job sent with the settings on this device. */
  const [unstarted, setUnstarted] = useState(false);
  /** Left, or asked to close. */
  const [leaving, setLeaving] = useState(false);
  /** Out of sight, the page going on with what was sent. */
  const [hidden, setHidden] = useState(false);
  /** Out of sight `ORGANIZING_MS`, waiting no longer for AI organizing to end. */
  const [waited, setWaited] = useState(false);
  const busy = useRef(false);
  /** What the toast says as the card goes, as it stands then. */
  const told = useRef("");
  /** Hides or closes the card unless that is under way; once it has stopped short, again as asked. */
  const step = useCallback((go: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    void go().finally(() => (busy.current = false));
  }, []);

  // What another app shared, or a link gave (nexttodo://add?text=…), joins what the bar has.
  useEffect(() => {
    void takeSharedInto(session.user.id, place, aiOn, keepFiles, snack)
      .catch((e: unknown) => snack(forUser(tr("读取分享的内容"), e)))
      .finally(() => {
        setTaken(true);
        taking.done();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- takes once when opened
  }, []);

  // Elsewhere, such as the settings a link leads to, is the app's.
  useEffect(() => {
    if (location !== "/quick-add") void NextTodo.openApp({ url: `nexttodo://page${location}` });
  }, [location]);

  // The card may be the device online with the AI settings when a job is added.
  useLocalRunner(store, session.user.id, (job, e) => {
    snack(forUser(tr("开始 AI 整理"), e));
    if (job === sent?.job) setUnstarted(true);
  });

  const standing = sent?.changes.map((id) => store.standing(id)) ?? [];
  // For the reason shown, the bar comes back.
  const refused = standing.includes("turned down") || unstarted;
  const saving = sent !== undefined && !refused;
  const jobs = board.snapshot.ai_jobs;
  const job = jobs.find((j) => j.id === sent?.job);
  // With the settings on this device, an AI job is handed to the server from here, unless another is
  // being organized; offline, by the next device online with them.
  const handing = job?.state === "waiting" && localAiConfig(session.user.id) !== null && !jobs.some((j) => j.state === "running");
  const organizing = job !== undefined && job.state !== "failed" && !waited;
  const settled = refused || connection === "offline" || (standing.every((s) => s === "confirmed") && !handing && !organizing);
  useEffect(() => {
    if (!hidden || sent?.job === undefined) return;
    const timer = setTimeout(() => setWaited(true), ORGANIZING_MS);
    return () => clearTimeout(timer);
  }, [hidden, sent]);
  // Not connected, it may yet be some time before the server has it.
  const toast = !saving
    ? ""
    : connection !== "online"
      ? tr("已存在手机上，稍后添加")
      : sent.job !== undefined
        ? tr("已交给 AI 添加")
        : sent.count
          ? tr("已添加 {{count}} 项到 {{v1}}", { count: sent.count, v1: board.place(sent.into) })
          : sent.long
            ? tr("已添加到 {{v1}}，全文已放进描述", { v1: board.place(sent.into) })
            : tr("已添加到 {{v1}}", { v1: board.place(sent.into) });
  useEffect(() => {
    told.current = toast;
  }, [toast]);
  // Again as changes settle, should saving on this device have failed.
  useEffect(() => {
    if ((leaving && !saving) || (hidden && settled)) step(() => close(session, taking.promise));
    else if (saving && !hidden)
      step(async () => {
        if (!(await safe(session, taking.promise))) return;
        goneFromSight();
        await NextTodo.hideCard({ toast: told.current });
        setHidden(true);
      });
  }, [leaving, saving, hidden, settled, pending, step, session, taking]);

  return (
    <CardPage onClose={() => setLeaving(true)}>
      {saving ? (
        <p className="card-note">{tr("正在保存…")}</p>
      ) : taken ? (
        <div ref={keepBar}>
          <QuickAdd
            folder={folder}
            of={of}
            on={on}
            at={at ? { time: at } : null}
            onSent={(s) => {
              setSent(s);
              setUnstarted(false);
            }}
          />
        </div>
      ) : (
        <BarRoom />
      )}
    </CardPage>
  );
}

/** Not signed in, or the app could not start: the app opens to sign in, or tell why. */
export function CardOut({ failed }: { failed?: string }) {
  return (
    <CardPage onClose={() => void NextTodo.closeCard()}>
      <div className="card-out">
        {failed && <p>{failed}</p>}
        <button className="filled-btn" onClick={() => void NextTodo.openApp({ url: "nexttodo://home" })}>
          {failed ? tr("打开 NextTodo") : tr("打开 NextTodo 登录")}
        </button>
      </div>
    </CardPage>
  );
}

/** The sheet at the bottom; tapping above it, back, or leaving for another app closes the card: not
 * going to the camera, photos or files to add some from. */
function CardPage({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useBack("page", onClose);
  const leave = useEffectEvent(onClose);
  useEffect(() => {
    const left = () => document.visibilityState === "hidden" && !choosingFiles() && leave();
    left();
    document.addEventListener("visibilitychange", left);
    return () => document.removeEventListener("visibilitychange", left);
  }, []);
  return (
    <div className="card-page" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card-sheet">{children}</div>
    </div>
  );
}
