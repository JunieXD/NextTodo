// A plugin's frame (docs/design/plugins/runtime.md): the file of its package for where it shows, run apart from
// NextTodo in a sandbox, its calls answered as its permissions allow. Which plugin and place a message is
// from is the frame it came from, never what it says.

import { useContext, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { v7 as uuidv7 } from "uuid";
import { useLocation } from "wouter";
import type { Applied } from "../api/types/Applied";
import type { LogEntry } from "../api/types/LogEntry";
import type { Manifest } from "../api/types/Manifest";
import type { Op } from "../api/types/Op";
import type { Permission } from "../api/types/Permission";
import type { Plugin } from "../api/types/Plugin";
import type { PluginId } from "../api/types/PluginId";
import { noteAsked } from "../ai-notices";
import { api, inCard } from "../api/http";
import { inPanel, openMain } from "../desktop";
import { Rejected } from "../domain/apply";
import { Board, nowOf } from "../domain/board";
import type { Base } from "../domain/data";
import { AI_ACTOR } from "../domain/jobs";
import { reach, reads, seenBy, touched } from "../domain/plugins";
import { language, tr } from "../i18n";
import { input, isLocked } from "../lock";
import { filterOf, keptFilter, useFilter } from "../next-filter";
import { anew } from "../opened";
import { useSession, useUndo, useView } from "../session";
import { onThemeChange, useControls, useDark, useMotion, useTheme } from "../theme";
import { useBack } from "../ui/back";
import { forUser, Modal, useCloseModals, useFeedback } from "../ui/feedback";
import { useWide } from "../ui/hooks";
import { levelOf, noteSounded, useLevel } from "../ui/loudness";
import { useSwipeAction } from "../ui/swipe";
import { useTaskActions } from "../views/actions";
import { useSelection } from "../views/nav";
import { said, useTurn } from "../views/plugin-switches";
import { type FrameRan, serve } from "./actions";
import type { Changed, Context, ErrorCode, Json, SwipeAction } from "./api";
import { CALLS } from "./calls";
import { type At, type Awake, type On, type Run, type Swiping, asked, Refused } from "./calls/asking";
import { keepOn } from "./calls/device";
import { can } from "./can";
import { type Served, devFile, useServed } from "./dev";
import { type TaskEvent, onTaskEvents } from "./events";
import { srcdoc } from "./frame";
import { backdrop, look, paintedBehind } from "./look";
import { onTaps, takeTaps } from "./notices";
import { onDevice } from "./on-device";
import { packageFiles } from "./package";
import { PanelShown, usePanel } from "./panels";
import type { Call, FromFrame, ToFrame } from "./protocol";
import { running } from "./safety";
import { shortcutAsked } from "./shortcuts";
import { type Levels, SwipedMenus, levelNames } from "./shown";
import { onThemeFonts, themeFonts } from "./theme";
import { type Said, onTold, telling } from "./told";

/** The file of `m` shown `at`. */
function fileAt(m: Manifest, { place, id }: At): string {
  if (place === "settings") return m.settings!;
  if (place === "background") return m.background!;
  const places = { page: m.pages, view: m.views, panel: m.panels, menu: m.menus, dialog: m.dialogs, shortcut: m.shortcuts }[place] ?? [];
  return places.find((p) => p.id === id)!.file;
}

/** How long the server's agent waits for an action's run (runs::WAIT). */
const RUN_MS = 30_000;

const CODES: readonly string[] = ["forbidden", "invalid", "not_found", "conflict"] satisfies ErrorCode[];

/** Where a frame is and what it runs on now, as it is told; whether its plugin `writes`. */
function useFrameContext(plugin: PluginId, { place, id }: At, on: On, args: Json | undefined, writes: boolean): Context {
  const { user } = useSession();
  const wide = useWide();
  const base = useTheme();
  const controls = useControls();
  const motion = useMotion();
  const dark = useDark();
  const [left] = useSwipeAction("left");
  const [right] = useSwipeAction("right");
  // All but copying the task's title and its menu change it.
  const may = (a: SwipeAction | null) => (a === "copy" || a === "more" || writes ? a : null);
  const swipe = { left: may(left), right: may(right) };
  return { plugin, place, ...(id && { id }), ...on, ...(args !== undefined && { args }), user: user.id, language, theme: { base, controls, motion, dark }, layout: wide ? "wide" : "narrow", can, swipe };
}

/** The finger a frame tells of (sidebar-swipe.ts), whose events here are of no pointer of the device's. */
const FRAME_FINGER = -1;
const SWIPED = ["down", "move", "up", "cancel"];

/** The most levels to go back from a frame shows. */
const MOST_LEVELS = 20;
/** A level's title as it is shown, its first 100 characters, found in its first 200 code units without going through a
 * title of any length; `undefined` for what is none. */
const level = (t: unknown) => (t === null ? null : typeof t === "string" ? [...t.slice(0, 200)].slice(0, 100).join("") : undefined);

/** What a frame shows and where: on what, opened with what (a dialog of the plugin's), closing the dialog it is in with
 * what it gives, whether it is as tall as what it shows (`fit`) or fills where it is put, as tall as `height.first` till it
 * says, `height.set` told each time it does, and told of its levels to go back from as they change, none once it is gone; a page
 * opened from elsewhere, `openedAt` being when, is told where it is though it is there already, having gone on since maybe. */
interface Shown {
  plugin: Plugin;
  at: At;
  on?: On;
  openedAt?: number;
  args?: Json;
  onClose?(result?: Json): void;
  fit?: boolean;
  height?: { first: number; set(px: number): void };
  onLevels?(levels: Levels | null): void;
}

/** Plugin `plugin`'s frame `at`, on `on`; in developer mode with its pages from the dev server, anew each time it
 * builds the plugin, calls under way going with the frame they came from. */
export function PluginFrame(p: Shown & { onError(message: string): void }) {
  const served = useServed(p.plugin);
  // Loaded anew, what it asked for going with it, as an action for an agent takes too long in it: it may still be
  // changing things. And with another package or scope: a frame acts by the one it started with alone (`live`).
  const [loads, setLoads] = useState(0);
  const k = p.plugin.package!;
  const bound = `${k.file} ${k.generation} ${p.plugin.scope?.join(" ")}`;
  return <Frame key={`${served?.address} ${served?.version} ${loads} ${bound}`} {...p} served={served} onStuck={() => setLoads((l) => l + 1)} />;
}

function Frame({ plugin, at, on = {}, openedAt, args: opened, onClose, fit, height, onLevels, onError, served, onStuck }: Shown & { onError(message: string): void; served?: Served; onStuck(): void }) {
  const session = useSession();
  const { files, user, store } = session;
  const { board, all } = useView();
  const { snack, confirm } = useFeedback();
  const undo = useUndo();
  const [, navigate] = useLocation();
  const { select } = useSelection();
  const k = plugin.package!;
  const m = k.manifest;
  const frame = useRef<HTMLIFrameElement>(null);
  const [doc, setDoc] = useState<string | null>(null);
  const [tall, setTall] = useState(height?.first ?? 0);
  const grow = useEffectEvent((px: number) => {
    setTall(px);
    height?.set(px);
  });
  const [levels, setLevels] = useState<(string | null)[]>([]);
  const context = useFrameContext(plugin.id, at, on, opened, !!m.permissions?.includes("write"));
  const taskActions = useTaskActions();
  const menus = useContext(SwipedMenus);
  // With the package and scope it rendered with alone: once the data has others for it, the frame does no more and hears
  // no more, till it loads anew with them (PluginFrame's key). Nor once another tab signs in as someone else or locks
  // NextTodo, before this one has caught up: what the server answers then is no longer this user's to show.
  const live = useEffectEvent(() => {
    if (!session.signedIn() || isLocked()) return false;
    const { all, board } = store.getView();
    const record = all.plugins.find((p) => p.id === plugin.id);
    return !!record && onDevice(board, record) && record.package?.file === k.file && record.package.generation === k.generation && record.scope?.join(" ") === plugin.scope?.join(" ");
  });
  const may = (p: Permission) => (p === "read" ? reads(plugin) : !!m.permissions?.includes(p));
  // As the user taps in it, on show (docs/design/plugins/runtime.md#这台设备): the frame has the focus, and the page the browser's
  // activation the tap gives it too, which the frame can't make up.
  const tapped = () => {
    if (at.place === "background" || document.activeElement !== frame.current || !("userActivation" in navigator && navigator.userActivation.isActive))
      throw new Refused("forbidden", tr("只能在用户正操作插件时使用"));
  };
  const awake = useRef<Awake>({ on: false, lock: null, asked: 0 });
  useEffect(() => {
    const k = awake.current;
    // Taken again as NextTodo comes back in front. None to be had, `keepOn` has it off: nothing the user could do.
    const back = () =>
      k.on &&
      document.visibilityState === "visible" &&
      !(k.lock && !k.lock.released) &&
      // eslint-disable-next-line no-restricted-syntax -- done in the background, as docs/web.md#出错 has it: to the console
      keepOn(k).catch((e: unknown) => console.warn("the screen not kept on again", e));
    document.addEventListener("visibilitychange", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      k.on = false;
      void k.lock?.release();
    };
  }, []);
  const key = useId();
  useEffect(() => running(key, plugin.id), [key, plugin.id]);
  const [panel, ask] = usePanel();
  // What a swipe on a task row in it opened, the latest: the days to move it to, its menu or the folder picker.
  const [swiped, setSwiped] = useState<Swiping | null>(null);
  const swipes = useRef(0);

  const fail = useEffectEvent((message: string) => onError(message));
  // What the frame is on as it starts, and again as it has loaded: as it may be by then, the package read.
  const now = useEffectEvent(() => context);
  const looks = useEffectEvent(() => look(at.place, frame.current?.parentElement ?? undefined));
  const load = useEffectEvent(async () => {
    const path = fileAt(m, at);
    const html = served ? await devFile(served, path) : (await packageFiles(files, k.file)).get(path);
    if (!html) throw new Error(tr("插件包中缺少 {{file}}", { file: path }));
    return srcdoc(new TextDecoder().decode(html), { network: m.network ?? [], context: now(), look: looks(), level: levelOf(plugin.id) });
  });
  useEffect(() => {
    let live = true;
    load().then(
      (made) => live && setDoc(made),
      (e: unknown) => live && fail(forUser(tr("读取插件包"), e)),
    );
    return () => void (live = false);
  }, [k.file, at.place, at.id]);

  // In a window of its own the keyboard is its page's from the start, not the ×'s: WebKit has a frame's scripts focus none of its
  // fields before the user has done something in it.
  const windowed = !!onClose;
  const drawn = doc !== null;
  useEffect(() => {
    if (windowed && drawn) frame.current!.focus({ preventScroll: true });
  }, [windowed, drawn]);

  // The run of an action for an agent going on in the background: what the plugin asks for meanwhile is in it, its
  // changes made in it, and one that changes nothing changes nothing (docs/design/plugins/agent.md).
  const inRun = useRef<Run | null>(null);
  // In the plugin's name, and in the run still going: one asked for in it and made once it is over, its result in, is not.
  const commit = (ops: Op[], signal: AbortSignal, run: Run | null, unnamed = false) => {
    if (signal.aborted) throw signal.reason;
    try {
      const made = store.commit(ops, plugin.id, run && run === inRun.current ? run.id : undefined);
      noteAsked(user.id, made.effects);
      return made;
    } catch (e) {
      if (!(e instanceof Rejected)) throw e;
      if (e.code === "cycle" && unnamed) throw new Refused("invalid", tr("添加该依赖将形成循环"));
      throw new Refused(CODES.includes(e.code) ? (e.code as ErrorCode) : "invalid", e.message);
    }
  };
  // What only the server makes, sharing and undoing a batch of the change log: straight to it, in this plugin's name, as
  // the app's own sharing is (views/share.tsx), what it made coming back as the copy here syncs. Not once the page has
  // gone.
  const online = async (ops: Op[], signal: AbortSignal, run: Run | null) => {
    if (signal.aborted) throw signal.reason;
    const made = { id: uuidv7(), ops, ...nowOf(new Date()), plugin: plugin.id, ...(run && run === inRun.current && { run: run.id }) };
    return asked(tr("提交改动"), api<Applied>("POST", "/mutations", made, undefined, { user: user.id }));
  };
  // The menu bar panel's pages are its own: NextTodo's are in the main window, but for a shortcut's window, which it shows itself. Each time anew, for the page to show over
  // a search (views/Desktop.tsx), as what the panel opens does; the panels the frame is in closed first, which would
  // cover it: its own dialogs, a menu item's, its settings.
  const closeModals = useCloseModals();
  const ownOpening = useRef(0);
  const opening = (path: string) => {
    // Android's card goes as a whole, or shows another shortcut (views/Card.tsx).
    if (!inCard) closeModals();
    if (inPanel && !shortcutAsked(new URL(path, location.origin).searchParams)) return void openMain(path);
    const how = anew();
    ownOpening.current = how.state.opened;
    navigate(path, how);
  };
  const answer = useEffectEvent(async (call: string, args: unknown[], signal: AbortSignal): Promise<unknown> => {
    if (!Object.hasOwn(CALLS, call)) throw new Refused("unsupported", tr("这台设备上的 NextTodo 尚不支持 {{call}}", { call }));
    const run = inRun.current;
    return CALLS[call as Call](
      {
        plugin, k, m, at, user, files, store, board, all, context, taskActions, signal, may, tapped, opening, ask, snack, confirm, undo, navigate, select, onClose,
        frame: frame.current!,
        awake: awake.current,
        live: () => live(),
        writing() {
          if (run && !run.changes) throw new Refused("forbidden", tr("只读的动作运行时不能修改数据"));
        },
        commit: (ops, unnamed) => commit(ops, signal, run, unnamed),
        online: (ops) => online(ops, signal, run),
        swiped: (s) => setSwiped({ ...s, n: ++swipes.current }),
      },
      args,
    );
  });

  const send = (m: ToFrame) => frame.current?.contentWindow?.postMessage(m, "*");
  // What is behind the frame, for its cards to frost. Gone already as it is taken away, before what it listens to is
  // let go.
  const behind = useEffectEvent(() => {
    const shown = frame.current;
    if (shown && paintedBehind(at.place)) send({ nt: "backdrop", backdrop: backdrop(shown) });
  });
  const back = (n = 1) => {
    for (let i = 0; i < n; i++) send({ nt: "back" });
  };
  // A dialog's levels are its own way back (Modal's `onBack`).
  useBack("page", (at.place === "page" || at.place === "view") && levels.length ? back : null);
  const tellLevels = useEffectEvent((titles: (string | null)[]) => onLevels?.(titles.length ? { titles, back } : null));
  useEffect(() => {
    tellLevels(levels);
    return () => tellLevels([]);
  }, [levels]);
  const [ready, setReady] = useState(false);
  const sounded = useEffectEvent(() => noteSounded(plugin.id));
  const started = useEffectEvent(() => {
    send({ nt: "event", event: "context", value: now() });
    send({ nt: "look", look: looks() });
    behind();
    if (themeFonts().length) send({ nt: "fonts", fonts: themeFonts() });
    setReady(true);
  });
  // The background, loaded, runs the plugin's actions for agents, one at a time. One that takes too long has the
  // frame loaded anew; those still waiting then, and as the frame goes, are answered at once, and none are run in it
  // after.
  const runs = useRef({ next: 0, answering: new Map<number, { run: Run; answered: (r: FrameRan) => void }>(), stopped: false });
  const stuck = useEffectEvent(() => onStuck());
  // The taps on its notifications and what it is told of its badges and cards, to the background once loaded, between the
  // actions it runs for agents.
  const free = useEffectEvent(() => ready && !runs.current.answering.size && !runs.current.stopped && live());
  const say = useEffectEvent((said: Said, id: number) => send({ nt: "event", ...said, id }));
  const tells = useRef<ReturnType<typeof telling>>(undefined);
  const tellTaps = useEffectEvent(() => {
    if (at.place !== "background" || !free()) return;
    for (const t of takeTaps(user.id, plugin.id, k.generation)) send({ nt: "event", event: "notification", value: { id: t.id, action: t.action } });
    tells.current?.next();
  });
  useEffect(() => {
    tells.current = telling(user.id, plugin.id, free, say);
    tellTaps();
    const stops = [onTaps(user.id, tellTaps), onTold(user.id, tellTaps)];
    return () => stops.forEach((stop) => stop());
  }, [ready, user.id, plugin.id]);
  const acts = at.place === "background" && !!m.agent?.actions.length;
  const [actions] = useState(() => m.agent?.actions ?? []);
  useEffect(() => {
    if (!acts || !ready) return;
    const { answering } = runs.current;
    let [last, over] = [Promise.resolve(), false];
    const unserve = serve({
      plugin: plugin.id,
      actions,
      run(action, args, id) {
        const done = last.then(
          () =>
            new Promise<FrameRan>((resolve) => {
              if (over || !live()) return resolve({ error: tr("插件的后台停止了运行") });
              const n = runs.current.next++;
              const run = { id, changes: action.changes ?? true };
              const answered = (r: FrameRan) => {
                clearTimeout(timer);
                answering.delete(n);
                if (inRun.current === run) inRun.current = null;
                resolve(r);
              };
              // The server's agent waits no longer.
              const timer = setTimeout(() => {
                // Loaded again: the taps go to the frame that takes its place.
                runs.current.stopped = true;
                answered({ error: tr("插件没有在 30 秒内回答") });
                end();
                stuck();
              }, RUN_MS);
              answering.set(n, { run, answered });
              send({ nt: "run", id: n, action: action.id, args });
            }),
        );
        last = done.then(() => undefined);
        return done;
      },
    });
    const end = () => {
      if (over) return;
      over = true;
      unserve();
      for (const { answered } of answering.values()) answered({ error: tr("插件的后台停止了运行") });
    };
    return end;
  }, [acts, ready, plugin.id, actions]);
  useEffect(() => {
    // Ends as the frame goes: what it asked for and is still waited on, a lock or a confirmation, does nothing
    // then.
    const gone = new AbortController();
    const heard = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || !live()) return;
      const m = e.data as FromFrame;
      if (m?.nt === "error") return fail(String(m.message));
      // Only as the user did something just now, in the frame or elsewhere on the page: a frame can say so
      // whenever it likes. Firefox before 120 can't tell, and so doesn't count it.
      if (m?.nt === "active") return "userActivation" in navigator && navigator.userActivation.isActive && input();
      if (m?.nt === "height") return Number.isFinite(m.px) && grow(Math.max(0, m.px));
      if (m?.nt === "levels") {
        // Dense, as deep as anyone goes, a title a line long.
        const titles = Array.isArray(m.titles) ? Array.from(m.titles.slice(0, MOST_LEVELS), level) : [undefined];
        if (titles.every((t): t is string | null => t !== undefined)) setLevels(titles);
        return;
      }
      // As if pressed here, from the frame the user is in alone.
      if (m?.nt === "escape")
        return live() && document.activeElement === frame.current && frame.current.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      // As if over the frame: what is around it takes it, as over the rest of the page (ui/swipe.ts).
      if (m?.nt === "swipe") {
        const of = { bubbles: true, pointerId: FRAME_FINGER, pointerType: "touch", isPrimary: true, clientX: m.dx, buttons: m.how === "down" || m.how === "move" ? 1 : 0 };
        return Number.isFinite(m.dx) && SWIPED.includes(m.how) && frame.current.dispatchEvent(new PointerEvent(`pointer${m.how}`, of));
      }
      if (m?.nt === "ready") return started();
      if (m?.nt === "sounded") return sounded();
      if (m?.nt === "running") {
        const going = runs.current.answering.get(m.id);
        if (going) inRun.current = going.run;
        return;
      }
      if (m?.nt === "heard") return tells.current?.heard(m.id, typeof m.error === "string" ? m.error.slice(0, 200) : undefined);
      if (m?.nt === "ran") {
        const going = runs.current.answering.get(m.id);
        if (!going) return;
        going.answered(m);
        return tellTaps();
      }
      if (m?.nt !== "call" || typeof m.id !== "number") return;
      answer(String(m.call), Array.isArray(m.args) ? m.args : [], gone.signal).then(
        (ok) => live() && send({ nt: "reply", id: m.id, ok }),
        (e: unknown) => {
          if (gone.signal.aborted || !live()) return;
          if (!(e instanceof Refused)) throw e;
          send({ nt: "reply", id: m.id, error: { code: e.code, message: e.message } });
        },
      );
    };
    addEventListener("message", heard);
    return () => {
      removeEventListener("message", heard);
      gone.abort();
    };
  }, []);

  const told = JSON.stringify(context);
  // Not gone back to: opened before then.
  const [last, setLast] = useState(openedAt ?? 0);
  if (openedAt && openedAt > last) setLast(openedAt);
  const toldLast = useRef<string>(undefined);
  useEffect(() => {
    // Opened by the page itself where it is: it knows, and asking for that again as it hears would go on for ever.
    if (told === toldLast.current && last === ownOpening.current) return;
    toldLast.current = told;
    send({ nt: "event", event: "context", value: JSON.parse(told) as Context });
  }, [told, last]);
  const loudness = useLevel(plugin.id);
  useEffect(() => send({ nt: "loud", level: loudness }), [loudness]);
  useEffect(
    () =>
      onThemeChange(() => {
        send({ nt: "look", look: looks() });
        behind();
      }),
    [],
  );
  useEffect(() => {
    if (!paintedBehind(at.place)) return;
    // Its size; and the window's and a computer's sidebar's, which move it without changing its size.
    const moved = new ResizeObserver(() => behind());
    for (const e of [frame.current!, document.documentElement, document.querySelector(".sidebar")]) if (e) moved.observe(e);
    return () => moved.disconnect();
  }, [at.place]);
  useEffect(() => onThemeFonts(() => send({ nt: "fonts", fonts: themeFonts() })), []);
  const reading = may("read");
  // What changed, told of: not with a scope, as what was then within it can't be told apart from what is now; it reads
  // what it may now on `data` instead (docs/design/plugins/permissions.md).
  const hears = reading && !plugin.scope;
  const tell = useEffectEvent((events: TaskEvent[]) => {
    if (!live()) return;
    for (const [event, value] of events) send({ nt: "event", event, value });
  });
  useEffect(() => {
    if (hears) return onTaskEvents(store, user.id, tell);
  }, [hears, store, user.id]);
  // This device's filters, told as they change to those that may read them (`nt.filter`).
  const nextFiltered = JSON.stringify(keptFilter(useFilter(board, "next")));
  const calendarFiltered = JSON.stringify(keptFilter(useFilter(board, "calendar")));
  const toldFilters = useRef({ next: nextFiltered, calendar: calendarFiltered });
  const tellFilter = useEffectEvent((page: "next" | "calendar") => {
    if (hears && live()) send({ nt: "event", event: "filter", value: { page, filter: keptFilter(filterOf(store.getView().board, page)) } });
  });
  useEffect(() => {
    const now = { next: nextFiltered, calendar: calendarFiltered };
    for (const page of ["next", "calendar"] as const) if (now[page] !== toldFilters.current[page]) tellFilter(page);
    toldFilters.current = now;
  }, [nextFiltered, calendarFiltered]);
  // Each change but plugins', by what it changed of what it read before these changes or reads after them.
  const heard = useEffectEvent((entries: LogEntry[], before: Base, after: Base) => {
    if (!live()) return;
    const theirs = entries.filter((e) => e.plugin === null);
    touched(
      theirs.map((e) => e.effects),
      before,
      after,
      user.id,
      plugin.id,
    ).forEach((did, i) => {
      const e = theirs[i];
      const changed: Changed = { ...did, by: e.user !== user.id ? "member" : e.actor !== null && e.actor !== AI_ACTOR ? "agent" : "user" };
      if (changed.tasks.length || changed.folders.length) send({ nt: "event", event: "changed", value: changed });
    });
  });
  useEffect(() => {
    if (hears) return store.hear(heard);
  }, [hears, store]);
  // Drawn again as the data it can read changes, whatever changed it: all of it with `read` and no scope, else what it
  // sees, its tasks' states too, which what it can't see changes; the background is not shown.
  const own = useRef<unknown[]>(undefined);
  useEffect(() => {
    if (at.place === "background") return;
    if (reading && !plugin.scope) {
      send({ nt: "event", event: "data", value: undefined });
      return;
    }
    const s = seenBy(all, board.me, plugin.id, reading, plugin.scope);
    const states = new Board(all, board.now, board.me);
    const now = [
      ...[all.plugin_data, all.plugin_cards].flatMap((kept) => kept.filter((d) => d.plugin === plugin.id)),
      ...[s.folders, s.tasks, s.tasks.map((t) => states.status(t)), s.completions, s.dependencies, s.attachments, s.shares, s.people].flat(),
      ...(reading ? [all.prefs, ...all.plugins] : []),
    ];
    const was = own.current;
    own.current = now;
    if (!was || now.length !== was.length || now.some((d, i) => d !== was[i])) send({ nt: "event", event: "data", value: undefined });
  }, [at.place, reading, all, board, plugin.id, plugin.scope]);

  const reached = plugin.scope && reach(all, board.me, plugin);
  // As it is now, its menu too; gone, none.
  const swipedTask = swiped && board.task(swiped.task);
  return (
    <>
      <iframe
        ref={frame}
        className="plugin-frame"
        // Unseen till its page comes, as blank it may be opaque: in its place meanwhile, for the page made for it.
        style={{ ...(fit && { height: tall }), ...(doc === null && { visibility: "hidden" }) }}
        sandbox="allow-scripts"
        srcDoc={doc ?? undefined}
        title={said(m.name)}
      />
      {panel && (panel.kind === "dialog" ? <PluginDialog plugin={plugin} on={on} {...panel} /> : <PanelShown panel={panel} reached={reached} />)}
      {swiped && swipedTask && menus?.({ ...swiped, task: swipedTask, actions: taskActions })}
    </>
  );
}

/** Dialog `id` of `plugin`'s, opened on `on` with `args`: its `title`, or that of the level it is at; `done` told what
 * it closes with, `null` when the user closes it. */
function PluginDialog({ plugin, on, id, title, args, done }: { plugin: Plugin; on: On; id: string; title: string; args?: Json; done(result: Json | null): void }) {
  const [levels, setLevels] = useState<Levels | null>(null);
  return (
    <Modal title={levelNames(title, levels).at(-1)!} onClose={() => done(null)} onBack={levels ? () => levels.back() : undefined}>
      <PluginBlock plugin={plugin} at={{ place: "dialog", id }} on={on} args={args} onClose={(result) => done(result ?? null)} fit onLevels={setLevels} />
    </Modal>
  );
}

/** Plugin `plugin`'s frame `at`, or, failed, what says so with “重试” and “在这台设备上停用”
 * (docs/ui/plugins.md#出错). */
export function PluginBlock(p: Shown) {
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const turn = useTurn(p.plugin.id);
  // Another package or data afresh, the frame anew: what ran is gone with what it was.
  const k = p.plugin.package!;
  if (!failed) return <PluginFrame key={`${round} ${k.file} ${k.generation}`} {...p} onError={() => setFailed(true)} />;
  return (
    <div className="plugin-failed">
      <span>{tr("插件出错")}</span>
      <div className="plugin-failed-actions">
        <button
          className="text-btn"
          onClick={() => {
            setFailed(false);
            setRound((r) => r + 1);
          }}
        >
          {tr("重试")}
        </button>
        <button className="text-btn" onClick={() => turn(false)}>
          {tr("在这台设备上停用")}
        </button>
      </div>
    </div>
  );
}
