// The reminders, the widgets and the calendar kept in step with the local copy, and the changes they made taken in.

import { app, beside } from "../api/http";
import type { Mutation } from "../api/types/Mutation";
import type { MutationId } from "../api/types/MutationId";
import type { Op } from "../api/types/Op";
import { atNextChange, badgeFrom } from "../badge";
import { digestTime } from "../builtins";
import type { Board } from "../domain/board";
import { deviceDigests, deviceReminders } from "../domain/reminders";
import { movedFromCard } from "../domain/reschedule";
import { NextTodo } from "../native";
import { onFilters } from "../next-filter";
import type { DeviceNotice } from "../plugins/here";
import { onTaskColors } from "../prefs";
import { badgeCounts, onRemindSettings, remindAgain, telling } from "../remind-settings";
import type { Session } from "../signed-in";
import { calendarEvents, calendarFolders } from "./calendar";
import { type Watched, allDone, begin, end, inTurn, session } from "./session";
import { widgetFeed } from "./widgets";

/** Changes coming close together are handled once, at most this long after the first: a stream of
 * them does not hold back a reminder. */
const SETTLE_MS = 2000;

/** For how long after the app is left what changes is handed over at once: the system may soon freeze the app, and a plugin
 * writes its card a moment after the change it is of. */
const LEFT_MS = 10_000;

/** The plugins' notifications to hand over with the reminders, `hidden` saying only whose they are; the latest
 * `made` given here; and how to hear of a change but the local copy's (plugins/here.ts). */
export interface Notices {
  list(board: Board, hidden: boolean): DeviceNotice[];
  made(): number;
  on(changed: () => void): () => void;
}

/** Keeps the reminders, the plugins' `notices` and the widgets, and on Android and HarmonyOS the calendar, in
 * step with the copy of the user's data `signedIn` has, also when the app comes back to the front: the time has moved on,
 * and the permissions may have changed.
 * Takes in the changes made by the widget and reminders meanwhile, and on Android `commit`s the tasks Android's
 * reminder card moves once `caughtUp`. An update that fails is reported to `failed`; the next change tries
 * again. Returns how to stop and clear them. */
export function watch(
  signedIn: Session,
  notices: Notices,
  caughtUp: () => Promise<void>,
  commit: (ops: Op[]) => void,
  failed: (e: unknown) => void,
): () => Promise<void> {
  const { store } = signedIn;
  const user = signedIn.user.id;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** When the app was left, while it is. */
  let left: number | undefined;
  /** An update asked for and not begun, which has what changes until then. */
  let queued = false;
  const feed = widgetFeed(signedIn);
  /** On an iPhone, the changes taken over, until the server has taken or refused them: kept natively too till then, to be sent from there. */
  const taken = new Set<MutationId>();
  // On HarmonyOS, when to hand the number over again, which it doesn't keep the times of; none once stopped,
  // lest a handover under way then hand over the old session's again later.
  let recount: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const update = async () => {
    // With the change the copy is as of, read together before any wait: the widgets keep lists they
    // fetched since, should the copy be behind the server.
    const { board } = store.getView();
    const seq = store.since;
    const settled = [...taken].filter((id) => store.standing(id) !== "waiting");
    if (settled.length) await NextTodo.settleChanges({ ids: settled });
    for (const id of settled) taken.delete(id);
    await feed(board, seq);
    const says = telling(false);
    const again = remindAgain() ?? undefined;
    const time = digestTime(board);
    const counts = badgeCounts();
    const now = Date.now();
    const badge = counts ? badgeFrom(board, counts, now) : [];
    // Before the handover, which may wait for the system asking for notifications, or fail.
    if (app === "harmony" && !stopped) {
      clearTimeout(recount);
      recount = atNextChange(badge, now, changed);
    }
    await NextTodo.setReminders({
      reminders: JSON.stringify(deviceReminders(board, says, { takenOver: app !== "harmony" })),
      digest: JSON.stringify(deviceDigests(board, time, says === "hidden")),
      // Of the plugins as they are now, with the latest `made`: one scheduled meanwhile, by a plugin turned on
      // since the copy above was read, is in the list as its `made` is in the bound.
      notices: JSON.stringify(notices.list(store.getView().board, says === "hidden")),
      made: notices.made(),
      seq,
      again,
      telling: says,
      digestTime: time,
      badge: JSON.stringify(badge),
    });
  };
  const calendar = () => NextTodo.updateCalendar({ events: JSON.stringify(calendarEvents(store.getView().board, calendarFolders(user))) });
  const takeOver = async () => {
    const changes = JSON.parse((await NextTodo.takeChanges({ user })).changes) as Mutation[];
    store.adopt(changes);
    if (app !== "ios" || stopped || !changes.length) return;
    for (const { id } of changes) taken.add(id);
    // One answered already, as this came late, changes nothing in the copy.
    changed();
  };
  // The calendar in a turn of its own: failing, it holds back neither the reminders nor the widget.
  const run = () => {
    if (queued) return;
    queued = true;
    inTurn(() => {
      queued = false;
      return update();
    }).catch(failed);
    if (app === "android" || app === "harmony") inTurn(calendar).catch(failed);
  };
  const now = () => {
    clearTimeout(timer);
    timer = undefined;
    run();
  };
  const changed = () => {
    if (left !== undefined && Date.now() - left < LEFT_MS) return now();
    timer ??= setTimeout(now, SETTLE_MS);
  };
  const waiting = () => {
    if (timer !== undefined) now();
  };
  const shown = () => {
    // Leaving, what waits to settle is handed over at once: the system may soon freeze the app.
    if (document.visibilityState !== "visible") {
      left = Date.now();
      waiting();
      return;
    }
    left = undefined;
    takeOver().catch(failed);
    changed();
  };
  const unsubscribe = store.subscribe(changed);
  const unpicked = onFilters(changed);
  const unset = onRemindSettings(changed);
  const unlooked = onTaskColors(changed);
  const unnoticed = notices.on(changed);
  document.addEventListener("visibilitychange", shown);
  // A page beside the app's is not the one the reminder card hands its tasks to move.
  const moving =
    app === "android" && !beside
      ? NextTodo.addListener("moved", ({ task, occurrence, date }) => {
          // As the server has it now: the copy here is from before the app was last closed, or in the background.
          caughtUp()
            .catch(failed)
            .then(() => {
              if (stopped) return;
              const ops = movedFromCard(store.getView().board, task, occurrence, date);
              if (ops.length) commit(ops);
            })
            .catch(failed);
        }).catch(failed)
      : undefined;
  const watched: Watched = { changed, now: waiting, ...((app === "android" || app === "harmony") && { writeCalendar: calendar }) };
  begin(watched);
  takeOver().catch(failed);
  // Once settled, as for a change: what the sync brings from the server as the app starts would have it all done
  // again, while the first page still comes in. Gone already, the session opened as the app left, at once, as when
  // it leaves; so too the quick add card closing.
  if (document.visibilityState === "visible") changed();
  else run();
  return async () => {
    end(watched);
    unsubscribe();
    unpicked();
    unset();
    unlooked();
    unnoticed();
    document.removeEventListener("visibilitychange", shown);
    await (await moving)?.remove();
    clearTimeout(timer);
    stopped = true;
    clearTimeout(recount);
    // Saved with the user's own: the native side forgets them should the next session be another
    // account's (docs/design/accounts.md#离线数据).
    await takeOver().catch(failed);
    await clear(notices.made(), failed);
  };
}

/** Takes away every reminder, those shown already too, empties the widgets, and on Android and HarmonyOS deletes the events
 * written in the calendar; after the updates under way. The calendar failing goes to
 * `failed` and holds back neither the rest nor the sign-out: what is left there stays noted, and the
 * next session's first update deletes it, reporting should it fail again. Before a session there is no one to tell, and
 * that update alone reports. */
export const clear = async (made: number, failed: (e: unknown) => void = () => {}) => {
  const calendar = app === "ios" ? undefined : inTurn(() => NextTodo.clearCalendar()).catch(failed);
  await inTurn(async () => {
    try {
      await NextTodo.clearWidgets();
    } finally {
      await NextTodo.clearReminders({ made });
    }
  });
  await calendar;
};

/** Signed out: the changes the widget and reminders could not send yet go. A session that just ended
 * keeps them for the same user's next sign-in. */
export const forget = () => NextTodo.forgetChanges();

/** Brings the reminders, widgets and calendar up to date at once, not when the changes settle: the
 * quick add card closes after adding, its page with it. */
export async function settle() {
  session()?.now();
  await allDone();
}
