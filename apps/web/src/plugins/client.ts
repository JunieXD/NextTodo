// Runs in a plugin's frame, put there by NextTodo before the plugin's own scripts: makes the global `nt`
// (api.ts) of the messages to and from NextTodo (protocol.ts). Built into a script of its own
// (vite.config.ts, `?script`).

import type { Events, Nt } from "./api";
import { faceOf } from "../chosen-face";
import { thrown } from "../error-events";
import { goBy } from "../zoned-date";
import { holdZoom } from "../hold-zoom";
import { sidebarSwipe } from "./sidebar-swipe";
import type { Read, Toggle } from "../ui/md-edit";
import { takeOver } from "./own-sounds";
import type { Backdrop, Call, CardOf, Fetched, Fetching, FromFrame, Look, Start, ThemeFontFile, ToFrame } from "./protocol";

const start: Start = JSON.parse(document.currentScript!.dataset.nt!);
if (start.zone !== null) goBy(start.zone);
if (start.held) holdZoom();

const hex = (bytes: number) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");

/** A UUID of `first`, twelve digits, then the version and random bits, the variant's two in front. */
function uuid(first: string, version: 4 | 7): ReturnType<Crypto["randomUUID"]> {
  const random = hex(10);
  const variant = ((parseInt(random[3], 16) & 3) | 8).toString(16);
  return `${first.slice(0, 8)}-${first.slice(8)}-${version}${random.slice(0, 3)}-${variant}${random.slice(4, 7)}-${random.slice(7, 19)}`;
}

// What plugins count on, and a page over plain HTTP hasn't (docs/web.md#经-http-打开): a server's without a certificate, or that of a
// device others connect to.
(crypto as Partial<Crypto>).randomUUID ??= () => uuid(hex(6), 4);

/** How long the text waits for the phone's own fonts, which every frame reads anew: unseen, rather than change before
 * the user's eyes. */
const FONTS_MS = 800;
for (const chosen of start.faces) {
  const face = faceOf(chosen, "block");
  document.fonts.add(face);
  setTimeout(() => (face.display = "swap"), FONTS_MS);
}

const send = (m: FromFrame) => parent.postMessage(m, "*");

const loud = takeOver(start.level, () => send({ nt: "sounded" }));

/** The rules of the page's plain buttons and fields, as NextTodo draws its own (look.ts): after frame.css, before the
 * plugin's own styles. */
const plain = document.head.appendChild(document.createElement("style"));

function look({ dark, theme, controls, motion, variables, plain: rules, room }: Look) {
  plain.textContent = rules;
  const root = document.documentElement;
  root.style.colorScheme = dark ? "dark" : "light";
  if (room) {
    root.style.padding = room;
    // Shadows reaching further down than the room below fade out over it rather than end on a line; at the page's end,
    // not the frame's, what stays at the frame's foot as the page scrolls staying as it is.
    const fading = `linear-gradient(#000 calc(100% - ${root.style.paddingBottom}), transparent)`;
    root.style.setProperty("-webkit-mask-image", fading);
    root.style.setProperty("mask-image", fading);
  }
  Object.assign(root.dataset, { ntTheme: theme, ntControls: controls, ntMotion: motion, ntScheme: dark ? "dark" : "light" });
  for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);
}
look(start.look);

/** Under the page, what is behind the frame in NextTodo's window, for the cards to frost; its pictures, by their URL
 * there, as this frame reads them. */
let behind: HTMLStyleElement | undefined;
let pictures = new Map<string, string>();
function backdrop(b: Backdrop | null) {
  const own = new Map(Object.entries(b?.pictures ?? {}).map(([url, blob]) => [url, pictures.get(url) ?? URL.createObjectURL(blob)]));
  for (const [url, mine] of pictures) if (!own.has(url)) URL.revokeObjectURL(mine);
  pictures = own;
  behind ??= document.head.appendChild(document.createElement("style"));
  if (!b) return void (behind.textContent = "");
  let image = b.image;
  for (const [url, mine] of own) image = image.replaceAll(url, mine);
  behind.textContent = `:root::before { content: ""; position: fixed; z-index: -1; pointer-events: none;
    left: ${-b.x}px; top: ${-b.y}px; width: ${b.width}px; height: ${b.height}px; background-color: ${b.color};
    background-image: ${image}; background-size: ${b.size}; background-position: ${b.position}; background-repeat: ${b.repeat}; }`;
}

/** The theme's fonts added here, taken off for those of the next. */
let faces: FontFace[] = [];
function fonts(files: ThemeFontFile[]) {
  for (const f of faces) document.fonts.delete(f);
  faces = files.map((f) => new FontFace(f.family, f.bytes, { weight: f.weight, style: f.style }));
  for (const f of faces) document.fonts.add(f);
}

const waiting = new Map<number, { resolve(value: unknown): void; reject(e: Error): void }>();
let calls = 0;
function call<T>(name: Call, ...args: unknown[]): Promise<T> {
  const id = calls++;
  send({ nt: "call", id, call: name, args });
  return new Promise((resolve, reject) => waiting.set(id, { resolve: resolve as (value: unknown) => void, reject }));
}

/** The answers that have no body, to `HEAD` none having one. */
const BODILESS = [204, 205, 304];
/** How many `nt.fetch` made so far, each stopped by its number. */
let fetches = 0;

/** `nt.fetch`: the browser's own reads what is asked for and makes the answer, only the request itself NextTodo's. */
async function fetched(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const { url, method, redirect, signal } = request;
  const asked: Fetching = { url, method, redirect, headers: [...request.headers], body: await request.arrayBuffer() };
  if (signal.aborted) throw signal.reason;
  const n = fetches++;
  return new Promise((resolve, reject) => {
    const stop = () => {
      void call("fetch.stop", n);
      reject(signal.reason as Error);
    };
    signal.addEventListener("abort", stop, { once: true });
    call<Fetched>("fetch", n, asked)
      .then(({ status, headers, body, url, redirected }) => {
        const response = new Response(method === "HEAD" || BODILESS.includes(status) ? null : body, { status, headers });
        resolve(Object.defineProperties(response, { url: { value: url }, redirected: { value: redirected } }));
      })
      .catch(reject);
  });
}

const listeners = new Map<keyof Events, Set<(value: never) => void>>();
const levels: { back(): void; title: string | null }[] = [];
/** As NextTodo shows them (host.tsx). */
const MOST_LEVELS = 20;
const told = () => send({ nt: "levels", titles: levels.map((l) => l.title) });
const handlers = new Map<string, (args: never) => unknown>();

/** What `e`, thrown by the plugin, says. */
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function run(id: number, action: string, args: unknown) {
  const handler = handlers.get(action);
  if (!handler) return send({ nt: "ran", id, unhandled: true });
  send({ nt: "running", id });
  try {
    send({ nt: "ran", id, ok: (await handler(args as never)) ?? null });
  } catch (e) {
    send({ nt: "ran", id, error: why(e) });
  }
}

/** Calls `heard` with `value`, and says so once all they do is done, or what went wrong in one, which is reported as anywhere else too. */
async function hear(id: number, heard: ((value: unknown) => unknown)[], value: unknown) {
  try {
    await Promise.all(heard.map((listener) => listener(value)));
    send({ nt: "heard", id });
  } catch (e) {
    send({ nt: "heard", id, error: why(e) });
    throw e;
  }
}

addEventListener("message", (e) => {
  if (e.source !== parent) return;
  const m = e.data as ToFrame;
  if (m.nt === "reply") {
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    if ("error" in m) w?.reject(Object.assign(new Error(m.error.message), { name: "NtError", code: m.error.code }));
    else w?.resolve(m.ok);
    return;
  }
  if (m.nt === "look") return look(m.look);
  if (m.nt === "fonts") return fonts(m.fonts);
  if (m.nt === "backdrop") return backdrop(m.backdrop);
  if (m.nt === "loud") return loud(m.level);
  if (m.nt === "run") return void run(m.id, m.action, m.args);
  if (m.nt === "back") {
    const level = levels.pop();
    if (!level) return;
    told();
    return level.back();
  }
  unpressed(() => {
    if (m.event === "context") Object.assign(nt, { context: m.value });
    const heard = [...(listeners.get(m.event) ?? [])] as ((value: unknown) => unknown)[];
    if (m.id !== undefined) return void hear(m.id, heard, m.value);
    for (const listener of heard) listener(m.value);
  });
});

/** How long a press may hold events back: about as long as one that clicks takes. */
const PRESS_MS = 500;
let pressed: ReturnType<typeof setTimeout> | undefined;
let held: (() => void)[] = [];

/** Does `f` now, or once the press going on is over and its click through: a page drawn again as it hears of a change makes
 * what is under the press anew, and what is gone gets no click. Leaving a note for a button does both at once. */
function unpressed(f: () => void) {
  if (pressed === undefined) f();
  else held.push(f);
}

function release() {
  clearTimeout(pressed);
  pressed = undefined;
  const waiting = held;
  held = [];
  for (const f of waiting) queueMicrotask(f);
}

const quietly = { capture: true, passive: true };
addEventListener("pointerdown", () => {
  clearTimeout(pressed);
  pressed = setTimeout(release, PRESS_MS);
}, quietly);
for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => setTimeout(release), quietly);

const nt: Nt = {
  context: start.context,
  on(event, listener) {
    const set = listeners.get(event) ?? new Set();
    listeners.set(event, set.add(listener as (value: never) => void));
    return () => void set.delete(listener as (value: never) => void);
  },
  data: () => call("data"),
  apply: (ops) => call("apply", ops),
  // UUIDv7: the time in milliseconds first.
  id: () => uuid(Date.now().toString(16).padStart(12, "0"), 7),
  storage: {
    get: (key) => call("storage.get", key),
    set: (key, value) => call("storage.set", key, value),
    remove: (key) => call("storage.remove", key),
    keys: () => call("storage.keys"),
  },
  badges: { set: (...args: unknown[]) => call("badges.set", ...args), list: () => call("badges.list") },
  marks: { set: (...args: unknown[]) => call("marks.set", ...args), list: (from: string, to: string) => call("marks.list", from, to) },
  cards: { set: (...args: unknown[]) => call("cards.set", ...args), list: () => call("cards.list"), pin: (name) => call("cards.pin", name) },
  sidebar: { set: (page, content) => call("sidebar.set", page, content), get: (page) => call("sidebar.get", page) },
  notify: {
    schedule: (n) => call("notify.schedule", n),
    cancel: (id) => call("notify.cancel", id),
    list: () => call("notify.list"),
  },
  ui: {
    open: (id) => call("ui.open", id),
    toast: (text) => call("ui.toast", text),
    confirm: (text) => call("ui.confirm", text),
    pickTask: () => call("ui.pickTask"),
    pickFolder: () => call("ui.pickFolder"),
    pickDate: (options) => call("ui.pickDate", options),
    pickLook: (look) => call("ui.pickLook", look),
    choose: (options, { at, value }) => {
      const { x, y, width, height } = at.getBoundingClientRect();
      return call("ui.choose", options, { at: { x, y, width, height }, value });
    },
    openUrl: (url) => call("ui.openUrl", url),
    close: (result) => call("ui.close", result),
    dialog: (id, { title, args }) => call("ui.dialog", id, { title, args }),
    showKeyboard: () => call("ui.showKeyboard"),
    pickTime: ({ at, value, optional }) => {
      const { x, y, width, height } = at.getBoundingClientRect();
      return call("ui.pickTime", { at: { x, y, width, height }, value, optional });
    },
    onBack: (back, { title } = {}) => {
      if (levels.length === MOST_LEVELS) throw Object.assign(new Error(nt.context.language === "zh" ? "最多 20 层" : "At most 20 levels"), { name: "NtError", code: "invalid" });
      const level = { back, title: title ?? null };
      levels.push(level);
      told();
      return () => {
        if (!levels.includes(level)) return;
        levels.splice(levels.indexOf(level), 1);
        told();
      };
    },
    sidebarSwipe: sidebarSwipe(send),
    go: (...to) => call("ui.go", ...to),
    quickAdd: (options) => call("ui.quickAdd", options),
    // One of NextTodo's own gives nothing to stop: that way of calling it says so.
    sound: (async (sound: string, options?: { loop?: boolean }) => {
      const n = await call("ui.sound", sound, options ?? {});
      return { stop: () => void call("ui.stopSound", n) };
    }) as Nt["ui"]["sound"],
    swipe: (task, side, { at }) => {
      const { x, y, width, height } = at.getBoundingClientRect();
      return call("ui.swipe", task, side, { at: { x, y, width, height } });
    },
  },
  filter: {
    get: (page) => call("filter.get", page),
    set: (page, filter) => call("filter.set", page, filter),
  },
  actions: {
    handle: (id, handler) => void handlers.set(id, handler),
  },
  fetch: fetched,
  history: (options) => call("history", options ?? {}),
  undo: (batch) => call("undo", batch),
  files: {
    read: (attachment) => call("files.read", attachment),
    attach: (task, file, name) => call("files.attach", task, file, name),
    open: (options) => call("files.open", options ?? {}),
    save: (file, name) => call("files.save", file, name),
  },
  device: {
    copy: (text) => call("device.copy", text),
    paste: () => call("device.paste"),
    share: (data) => call("device.share", data),
    vibrate: (ms) => call("device.vibrate", ms),
    keepAwake: (on) => call("device.keepAwake", on),
    location: () => call("device.location"),
    calendars: () => call("device.calendars"),
    events: (of) => call("device.events", of),
    record: async (options) => {
      await call("device.record", options ?? {});
      return { file: call("device.recorded"), stop: () => void call("device.stopRecording", true), cancel: () => void call("device.stopRecording", false) };
    },
    storage: {
      get: (key) => call("device.storage.get", key),
      set: (key, value) => call("device.storage.set", key, value),
      remove: (key) => call("device.storage.remove", key),
      keys: () => call("device.storage.keys"),
    },
  },
  dates: {
    next: (repeat, due, today) => call("dates.next", repeat, due, today),
    times: (due, from, to) => call("dates.times", due, from, to),
    day: (date) => call("dates.day", date),
  },
  ai: {
    complete: (request) => call("ai.complete", request),
    available: () => call("ai.available"),
  },
  auth: {
    redirect: start.redirect,
    signIn: (url) => call("auth.signIn", url),
  },
  backup: () => call("backup"),
  plugins: {
    keys: (plugin) => call("plugins.keys", plugin),
    get: (plugin, key) => call("plugins.get", plugin, key),
    cards: () => call("plugins.cards"),
  },
  format: {
    date: (date) => call("format.date", date),
    due: (due, countdown) => call("format.due", due, countdown ?? false),
    markdown: (text) => call("format.markdown", text),
  },
};
// For `nt-editor` alone (components.ts): the parser it takes is large, and NextTodo has it.
Object.assign(nt.format, {
  toggle: ((...of) => call("format.toggle", ...of)) satisfies Toggle,
  looks: ((text) => call("format.looks", text)) satisfies Read,
});
// For `nt-plugin-card` alone, which shows some that `nt.plugins` doesn't give.
Object.assign(nt.plugins, { card: ((...of) => call("plugins.card", ...of)) satisfies CardOf });
Object.defineProperty(globalThis, "nt", { value: nt });

// Using it is not being idle, for the privacy lock: said at most once a second. Its focus moving is said each
// time, as the page can't see it: a field here may have taken the keyboard (ui/Sheet.tsx).
let active = 0;
const said = () => {
  active = Date.now();
  send({ nt: "active" });
};
for (const type of ["keydown", "pointerdown"]) addEventListener(type, () => Date.now() - active >= 1000 && said(), { capture: true, passive: true });
addEventListener("focus", said, { capture: true });

// After the page's own listeners, whichever element or `window` they are on: one may take it.
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !e.isComposing) setTimeout(() => e.defaultPrevented || send({ nt: "escape" }));
});

addEventListener("error", (e) => thrown(e) != null && send({ nt: "error", message: String(e.message) }));
addEventListener("unhandledrejection", (e) => send({ nt: "error", message: why(e.reason) }));

addEventListener("load", () => {
  // Nothing shown, none of the room around it either.
  const root = document.documentElement;
  new ResizeObserver(([e]) => send({ nt: "height", px: e.contentRect.height ? Math.ceil(root.getBoundingClientRect().height) : 0 })).observe(root);
  send({ nt: "ready" });
});
