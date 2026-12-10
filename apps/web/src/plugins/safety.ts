// Loading plugins paused on this device (docs/design/plugins.md#出错和安全模式): by the address, `?plugins=off`,
// or because some did not run as they should last time. Each page notes which plugins it runs while on
// show, and takes the note away as it goes away or out of sight, which a stuck or crashed page can't; and
// holds a lock while it lives, so that a note whose page is gone tells of one that did not, while a page
// open beside, in another window, is no such thing. Such notes pause plugins until the user turns those
// off or goes on.

import { useSyncExternalStore } from "react";
import type { PluginId } from "../api/types/PluginId";

const RUNNING = "nexttodo.pluginsRunning";

/** Each page's plugins running, by the page. */
type Notes = Record<string, PluginId[]>;

let me = "";
const lock = (page: string) => `nexttodo.page ${page}`;

export type Paused = { by: "url" } | { by: "checking" } | { by: "stuck"; plugins: PluginId[] } | null;

const notes = (): Notes => JSON.parse(localStorage.getItem(RUNNING) ?? "{}");
const write = (n: Notes) => (Object.keys(n).length ? localStorage.setItem(RUNNING, JSON.stringify(n)) : localStorage.removeItem(RUNNING));

let paused: Paused = new URLSearchParams(location.search).get("plugins") === "off" ? { by: "url" } : null;
const listeners = new Set<() => void>();
const set = (p: Paused) => {
  paused = p;
  for (const l of listeners) l();
};

/** The pages noted that are gone. */
let gone: string[] = [];

/** Started before the app shows anything, as the privacy lock is; done once it is known whether plugins
 * run here, for the page to show in their theme or not from the start. */
export async function startSafety() {
  me = crypto.randomUUID();
  // Held till the page is gone.
  void navigator.locks.request(lock(me), () => new Promise(() => {}));
  document.addEventListener("visibilitychange", note);
  addEventListener("pagehide", () => {
    const n = notes();
    delete n[me];
    write(n);
  });
  if (paused || !Object.keys(notes()).length) return;
  paused = { by: "checking" };
  const { held } = await navigator.locks.query();
  const live = new Set(held?.map((l) => l.name));
  const n = notes();
  gone = Object.keys(n).filter((page) => !live.has(lock(page)));
  const plugins = [...new Set(gone.flatMap((page) => n[page]))];
  set(plugins.length ? { by: "stuck", plugins } : null);
}

/** Calls `l` when loading plugins here pauses or goes on; returns how to stop. */
export const onPaused = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const usePaused = () => useSyncExternalStore(onPaused, () => paused);

/** Whether this page found loading plugins paused, their themes too: not while it is still checking. */
export const pausedHere = () => paused !== null && paused.by !== "checking";

/** Loads plugins again, as the user says, the notes left by pages gone taken away. */
export function resume() {
  const n = notes();
  for (const page of gone) delete n[page];
  write(n);
  set(null);
}

/** The frames running, each by its key, and their plugins. */
const frames = new Map<string, PluginId>();

function note() {
  const n = notes();
  const running = [...new Set(frames.values())];
  if (running.length && document.visibilityState === "visible") n[me] = running;
  else delete n[me];
  write(n);
}

/** Notes frame `key` of `plugin` running, till the call it returns. */
export function running(key: string, plugin: PluginId): () => void {
  frames.set(key, plugin);
  note();
  return () => {
    frames.delete(key);
    note();
  };
}
