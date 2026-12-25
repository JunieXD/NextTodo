// The session as the views use it: the signed-in account's data, kept up to date, and making changes in it.
// Apart from signed-in.ts, which starts and ends it and imports much of the app: what the views import
// mustn't import them back (scripts/imports.js).

import { createContext, useContext, useSyncExternalStore } from "react";
import type { Attachment } from "./api/types/Attachment";
import type { BuiltIn } from "./api/types/BuiltIn";
import type { Effect } from "./api/types/Effect";
import type { MutationId } from "./api/types/MutationId";
import type { Op } from "./api/types/Op";
import type { PrefsSet } from "./api/types/PrefsSet";
import type { Task } from "./api/types/Task";
import { noteAsked } from "./ai-notices";
import { builtInHere } from "./builtins";
import { Rejected } from "./domain/apply";
import { countdownTags } from "./domain/tags";
import { tr } from "./i18n";
import { madeByUser } from "./plugins/events";
import { type Look, keepLook, prefsOf, weekStartOf } from "./prefs";
import type { Session } from "./signed-in";
import { dropFiles } from "./sync/files";
import type { Connection } from "./sync/socket";
import { forUser, useFeedback } from "./ui/feedback";
import { useWidgetDue } from "./widget";

export const SessionContext = createContext<Session>(null!);

export const useSession = () => useContext(SessionContext);

/** The data to show, kept up to date. */
export function useView() {
  const { store } = useSession();
  return useSyncExternalStore(store.subscribe, store.getView);
}

/** Whether the server is reachable. */
export function useConnection(): Connection {
  const session = useSession();
  return useSyncExternalStore(session.watchConnection, () => session.connection);
}

/** Makes a change, telling the user when it cannot be made. Returns what changed, or `null`. */
export function useCommit() {
  const { store, user } = useSession();
  const { snack, committed } = useFeedback();
  return (ops: Op[]): { id: MutationId; effects: Effect[] } | null => {
    try {
      const made = store.commit(ops);
      committed();
      madeByUser(store, user.id, made.id, made.effects);
      noteAsked(user.id, made.effects);
      return made;
    } catch (e) {
      if (!(e instanceof Rejected)) throw e;
      snack(e.message);
      return null;
    }
  };
}

/** Commits `ops`, which add attachments whose files are copies, as `copies` has each with the one it
 * copies; `what` is what the copy is called if it can't be made. */
export function useCommitCopy() {
  const commit = useCommit();
  const { user, store, files } = useSession();
  const { snack } = useFeedback();
  return async (ops: Op[], copies: [string, Attachment][], what: string) => {
    const noted = copies.map(([copy, a]): [string, Attachment, MutationId | undefined] => [copy, a, store.madeBy(a.id)]);
    try {
      // Noted first: the change waits for them as soon as it is made.
      await files.keepCopies(noted);
    } catch (e) {
      snack(forUser(what, e));
      return null;
    }
    const r = commit(ops);
    if (!r) void dropFiles(user.id, noted.map(([copy]) => copy));
    return r;
  };
}

/** The settings that go with the account, in effect (`prefs.ts`). */
export const usePrefs = () => prefsOf(useView().board);

export const useWeekStart = () => weekStartOf(usePrefs());

/** Whether built-in plugin `b` is on on this device (docs/design/plugins.md#内置插件). */
export const useBuiltIn = (b: BuiltIn) => builtInHere(useView().board, b);

/** Whether a task's due date is written as the days left: while the countdown plugin is on here, for every
 * task as its “所有事项” says, or as one of the task's tags does (docs/design/tags.md#颜色和日历标记); in a
 * desktop widget as its own look says, which may follow that (docs/desktop.md#桌面小组件). */
export function useCountdown(): (t: Task) => boolean {
  const prefs = usePrefs();
  const due = useWidgetDue();
  const on = useBuiltIn("countdown");
  const counted = new Set(countdownTags(prefs.tag_styles ?? []));
  return (t) => (due === "follow" ? on && (prefs.countdown_all === true || !!t.tags?.some((g) => counted.has(g))) : due === "countdown");
}

/** Changes settings that go with the account; `null` takes one back to the default. Not in the history,
 * and not undone. Until the account's are known they cannot be changed. */
export function useSetPrefs() {
  const session = useSession();
  const { snack } = useFeedback();
  // Whether they were changed.
  return (fields: PrefsSet): boolean => {
    if (!session.store.getView().board.snapshot.prefs) {
      snack(session.connection === "online" ? tr("服务器版本较旧，无法保存这项设置，请联系管理员升级服务器") : tr("联网后才能修改此设置"));
      return false;
    }
    try {
      session.store.commit([{ op: "prefs.set", ...fields }]);
      return true;
    } catch (e) {
      if (!(e instanceof Rejected)) throw e;
      snack(e.message);
      return false;
    }
  };
}

/** Sets how this device looks (docs/ui/settings.md#跟着账号的设置): here, and once the account's settings
 * are known, as the account's latest pick for devices without their own to start from. */
export function useSetLook() {
  const { store } = useSession();
  return (look: Look) => {
    keepLook(look);
    if (store.getView().board.snapshot.prefs) store.commit([{ op: "prefs.set", ...look }]);
  };
}

/** Undoes a change and says so, or that nothing of it was left as it made it; whether it could be undone. */
export function useUndo() {
  const commit = useCommit();
  const { snack } = useFeedback();
  return (id: MutationId, said = tr("已撤销")) => {
    const undone = commit([{ op: "undo", mutation: id }]);
    if (undone) snack(undone.effects.length ? said : tr("无变化"));
    return undone !== null;
  };
}
