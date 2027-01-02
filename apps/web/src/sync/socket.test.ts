// Connecting again: at the same address after a connection is lost, and where a computer the phone is
// paired with is now, when it was not reached at all (docs/local/lan.md#地址变了).

import { v7 as uuidv7 } from "uuid";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { connectLocal } from "../api/http";
import type { ClientMessage } from "../api/types/ClientMessage";
import { serve } from "../plugins/actions";
import type { Connection } from "./socket";
import { Socket } from "./socket";
import { Store } from "./store";

/** The page's window, as the socket listens on it. */
const page = new EventTarget();
vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
vi.stubGlobal("removeEventListener", page.removeEventListener.bind(page));

/** The connections made, newest last. */
let made: FakeSocket[] = [];
class FakeSocket {
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (e: { data: string }) => void;
  constructor(readonly url: string) {
    made.push(this);
  }
  closed = false;
  /** What was sent on it. */
  sent: ClientMessage[] = [];
  send(text: string) {
    this.sent.push(JSON.parse(text));
  }
  close() {
    this.closed = true;
  }
}
vi.stubGlobal("WebSocket", FakeSocket);

beforeEach(() => {
  made = [];
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

/** A socket to `ws://old` that moves to `ws://new` when `relocate` finds it there. */
function connect(relocate?: () => Promise<boolean>, saved: () => Promise<unknown> = async () => {}) {
  const store: Store = new Store("me", Store.empty(), {
    save: () => saved().then(() => true),
    online: () => socket.online,
    send: (m) => socket.send(m),
    uploaded: () => true,
    awaiting() {},
    dropped() {},
    rejected() {},
    arrived() {},
    confirmed() {},
  });
  let url = "ws://old";
  const statuses: Connection[] = [];
  const unopened = vi.fn();
  const looked = vi.fn(async () => {
    const moved = await relocate!();
    if (moved) url = "ws://new";
    return moved;
  });
  const socket = new Socket(store, {
    url: () => url,
    user: "me",
    resync: async () => {},
    signedOut() {},
    unopened,
    status: (c) => statuses.push(c),
    ...(relocate && { relocate: looked }),
  });
  socket.start();
  return { socket, store, looked, statuses, unopened };
}

/** Lets what the socket waits on settle, with no time passing. */
const settled = () => vi.advanceTimersByTimeAsync(0);

test("a computer not reached at all is looked for, and connected to at once where it is now", async () => {
  const { socket, looked, statuses } = connect(async () => true);
  await settled();
  made[0].onclose!();
  await settled();
  expect(looked).toHaveBeenCalledOnce();
  expect(made.map((s) => s.url)).toEqual(["ws://old", "ws://new"]);
  expect(statuses).not.toContain("offline");
  socket.stop();
});

test("a computer found nowhere else is tried again later at its address, looked for again then", async () => {
  const { socket, looked, statuses } = connect(async () => false);
  await settled();
  made[0].onclose!();
  await settled();
  expect([made.length, statuses.at(-1)]).toEqual([1, "offline"]);
  await vi.advanceTimersByTimeAsync(1000);
  expect(made.map((s) => s.url)).toEqual(["ws://old", "ws://old"]);
  made[1].onclose!();
  await settled();
  expect(looked).toHaveBeenCalledTimes(2);
  socket.stop();
});

test("a connection lost after it opened is made again at the same address, nothing looked for", async () => {
  const { socket, looked } = connect(async () => true);
  await settled();
  made[0].onopen!();
  made[0].onclose!();
  await vi.advanceTimersByTimeAsync(1000);
  expect(looked).not.toHaveBeenCalled();
  expect(made.map((s) => s.url)).toEqual(["ws://old", "ws://old"]);
  socket.stop();
});

test("a connection closed as the socket stops is not looked for elsewhere", async () => {
  const { socket, looked } = connect(async () => true);
  await settled();
  socket.stop();
  made[0].onclose!();
  await vi.advanceTimersByTimeAsync(60_000);
  expect([looked.mock.calls.length, made.length]).toEqual([0, 1]);
});

test("without a computer to look for, a server not reached is tried again later", async () => {
  const { socket } = connect();
  await settled();
  made[0].onclose!();
  await settled();
  expect(made.length).toBe(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(made.length).toBe(2);
  socket.stop();
});

test("a server not reached is offline through the tries that follow, but one made as the page comes back in front", async () => {
  const { socket, statuses } = connect();
  await settled();
  made[0].onclose!();
  await vi.advanceTimersByTimeAsync(1000);
  expect([made.length, statuses]).toEqual([2, ["connecting", "offline"]]);
  made[1].onclose!();
  document.dispatchEvent(new Event("visibilitychange"));
  await settled();
  expect([made.length, statuses.at(-1)]).toEqual([3, "connecting"]);
  socket.stop();
});

/** The page out of sight for `ms`, or in sight again. */
const hide = () => {
  Object.assign(document, { visibilityState: "hidden" });
  document.dispatchEvent(new Event("visibilitychange"));
};
const show = () => {
  Object.assign(document, { visibilityState: "visible" });
  document.dispatchEvent(new Event("visibilitychange"));
};
const changes = (ws: FakeSocket, seq: number) => ws.onmessage!({ data: JSON.stringify({ type: "changes", seq, changes: [] }) });

test("back after a while out of sight, the page connects anew: the connection it had may have died without a word", async () => {
  const { socket, store, statuses } = connect();
  await settled();
  made[0].onopen!();
  changes(made[0], 3);
  // A glance at another app, and what it had is still good.
  hide();
  await vi.advanceTimersByTimeAsync(10_000);
  show();
  expect(made.length).toBe(1);
  hide();
  await vi.advanceTimersByTimeAsync(3600_000);
  expect(made.length).toBe(1);
  show();
  await settled();
  expect([made.length, made[0].closed]).toEqual([2, true]);
  made[1].onopen!();
  // From what it has on.
  expect(made[1].sent[0]).toMatchObject({ type: "hello", since: 3 });
  // Its own again, not answered yet, is left to be.
  hide();
  await vi.advanceTimersByTimeAsync(15_000);
  hide();
  show();
  expect(made.length).toBe(2);
  changes(made[1], 7);
  expect([store.since, statuses.at(-1)]).toEqual([7, "online"]);
  expect(statuses).not.toContain("offline");
  socket.stop();
});

test("a page opened out of sight connects anew too, first seen after a while", async () => {
  Object.assign(document, { visibilityState: "hidden" });
  const { socket } = connect();
  await settled();
  made[0].onopen!();
  changes(made[0], 3);
  await vi.advanceTimersByTimeAsync(3600_000);
  show();
  await settled();
  expect(made.length).toBe(2);
  socket.stop();
});

test("back online, on another network say, the page connects anew, once in sight", async () => {
  const { socket } = connect();
  await settled();
  made[0].onopen!();
  changes(made[0], 3);
  page.dispatchEvent(new Event("online"));
  await settled();
  expect(made.length).toBe(2);
  made[1].onopen!();
  changes(made[1], 3);
  hide();
  page.dispatchEvent(new Event("online"));
  await settled();
  expect(made.length).toBe(2);
  show();
  await settled();
  expect(made.length).toBe(3);
  socket.stop();
});

test("a connection that does not open is told of, for whether the server is reached otherwise; one lost after is not", async () => {
  const { socket, unopened } = connect();
  await settled();
  made[0].onclose!();
  expect(unopened).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1000);
  made[1].onopen!();
  made[1].onclose!();
  expect(unopened).toHaveBeenCalledOnce();
  socket.stop();
});

test("a server that takes the connection and never answers is given up on, as a request would be", async () => {
  const { socket, statuses } = connect();
  await settled();
  await vi.advanceTimersByTimeAsync(20_000);
  expect([made[0].closed, statuses.at(-1)]).toEqual([true, "offline"]);
  socket.stop();
});

test("a connection that opened and brings no answer is made anew, waiting longer each time until one is answered", async () => {
  const { socket, statuses } = connect();
  const answer = (s: FakeSocket) => s.onmessage!({ data: JSON.stringify({ type: "changes", seq: 0, changes: [] }) });
  await settled();
  made[0].onopen!();
  await vi.advanceTimersByTimeAsync(20_000);
  expect([made[0].closed, statuses.at(-1)]).toEqual([true, "offline"]);
  await vi.advanceTimersByTimeAsync(1000);
  made[1].onopen!();
  await vi.advanceTimersByTimeAsync(39_000);
  answer(made[1]);
  await vi.advanceTimersByTimeAsync(60 * 60_000);
  expect([made.length, made[1].closed, statuses.at(-1)]).toEqual([2, false, "online"]);
  // As at first, after one that was.
  made[1].onclose!();
  await vi.advanceTimersByTimeAsync(1000);
  made[2].onopen!();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(made[2].closed).toBe(true);
  socket.stop();
});

test("the plugins whose actions run here are told as they change, and runs answered", async () => {
  const day = { type: "object", properties: { day: { type: "string" } }, required: ["day"] };
  const actions = [
    { id: "today", description: { en: "Today's focus" }, params: day, changes: false },
    { id: "broken", description: { en: "Refers to nothing" }, params: { type: "object", properties: { day: { $ref: "#/$defs/day" } } } },
  ];
  const { socket } = connect();
  await settled();
  made[0].onopen!();
  made[0].onmessage!({ data: JSON.stringify({ type: "changes", seq: 0, changes: [] }) });
  const stop = serve({
    plugin: "file/pomodoro",
    actions,
    run: async (action, args) => (action.id === "today" ? { ok: { minutes: 50, args } } : { unhandled: true }),
  });
  const run = (id: string, action: string, args: unknown) =>
    made[0].onmessage!({ data: JSON.stringify({ type: "run", id, plugin: "file/pomodoro", action, args }) });
  const ran = () => made[0].sent.flatMap((m) => (m.type === "ran" ? [m] : []));
  run("r1", "today", { day: "2026-12-14" });
  run("r2", "today", { day: 14 });
  run("r3", "broken", { day: "2026-12-14" });
  await vi.waitFor(() => expect(ran()).toHaveLength(3));
  stop();
  run("r4", "today", { day: "2026-12-14" });
  await vi.waitFor(() => expect(ran()).toHaveLength(4));
  expect(made[0].sent.filter((m) => m.type === "runs")).toEqual([
    { type: "runs", plugins: ["file/pomodoro"] },
    { type: "runs", plugins: [] },
  ]);
  expect(ran().toSorted((a, b) => a.id.localeCompare(b.id))).toEqual([
    { type: "ran", id: "r1", result: { minutes: 50, args: { day: "2026-12-14" } } },
    { type: "ran", id: "r2", error: { code: "invalid", message: expect.stringContaining("params") } },
    { type: "ran", id: "r3", error: { code: "failed", message: expect.stringContaining("params") } },
    { type: "ran", id: "r4", error: { code: "unavailable", message: expect.any(String) } },
  ]);
  socket.stop();
});

test("the app's own server is told as the page comes in sight and goes, and no other", async () => {
  const told = () => made.at(-1)!.sent.flatMap((m) => (m.type === "shown" || m.type === "hidden" ? [m.type] : []));
  const away = connect();
  await settled();
  made[0].onopen!();
  changes(made[0], 0);
  hide();
  show();
  expect(told()).toEqual([]);
  away.socket.stop();
  connectLocal("http://127.0.0.1:1", "nt_1");
  onTestFinished(() => void Object.assign(document, { visibilityState: "visible" }));
  // Opened out of sight, as the computer starts.
  Object.assign(document, { visibilityState: "hidden" });
  const { socket } = connect();
  await settled();
  made[1].onopen!();
  expect(told()).toEqual([]);
  changes(made[1], 0);
  expect(told()).toEqual(["hidden"]);
  show();
  page.dispatchEvent(new Event("pagehide"));
  page.dispatchEvent(new Event("pageshow"));
  expect(told()).toEqual(["hidden", "shown", "hidden", "shown"]);
  socket.stop();
});

test("a page put away or frozen runs no actions until it is back", async () => {
  const { socket } = connect();
  await settled();
  made[0].onopen!();
  made[0].onmessage!({ data: JSON.stringify({ type: "changes", seq: 0, changes: [] }) });
  const stop = serve({ plugin: "file/pomodoro", actions: [], run: async () => ({ unhandled: true }) });
  page.dispatchEvent(new Event("pagehide"));
  page.dispatchEvent(new Event("pageshow"));
  document.dispatchEvent(new Event("freeze"));
  document.dispatchEvent(new Event("resume"));
  const told = made[0].sent.flatMap((m) => (m.type === "runs" ? [m.plugins] : []));
  expect(told).toEqual([["file/pomodoro"], [], ["file/pomodoro"], [], ["file/pomodoro"]]);
  stop();
  socket.stop();
});

test("a run is answered once the server took the changes made in it, or turned one down", async () => {
  const { socket, store } = connect();
  await settled();
  made[0].onopen!();
  made[0].onmessage!({ data: JSON.stringify({ type: "changes", seq: 0, changes: [] }) });
  const action = { id: "start", description: { en: "Start one" }, params: { type: "object" } };
  const stop = serve({
    plugin: "file/pomodoro",
    actions: [action],
    run: async (_, args, id) => {
      const { wait, own } = args as { wait?: boolean; own?: boolean };
      // As its own data and badges go: not from the plugin, but in the run all the same.
      store.commit([{ op: "task.create", id: uuidv7(), title: "番茄" }], own ? undefined : "file/pomodoro", id);
      if (wait) await new Promise<void>((r) => (answer = r));
      return { ok: null };
    },
  });
  let answer!: () => void;
  const said = (type: string) => made[0].sent.filter((m) => m.type === type);
  for (const [run, answer] of [
    ["r1", { type: "ack", seq: 0 }],
    ["r2", { type: "reject", code: "conflict", message: "这次动作的运行已经结束" }],
  ] as const) {
    made[0].onmessage!({ data: JSON.stringify({ type: "run", id: run, plugin: "file/pomodoro", action: "start", args: { own: run === "r2" } }) });
    await vi.waitFor(() => expect(said("mutate")).toHaveLength(run === "r1" ? 1 : 2));
    await settled();
    expect(said("ran")).toHaveLength(run === "r1" ? 0 : 1);
    const { mutation } = said("mutate").at(-1) as { mutation: { id: string } };
    expect("run" in mutation).toBe(run === "r1");
    made[0].onmessage!({ data: JSON.stringify({ ...answer, id: mutation.id }) });
    await vi.waitFor(() => expect(said("ran")).toHaveLength(run === "r1" ? 1 : 2));
  }
  // Turned down before the plugin answered.
  made[0].onmessage!({ data: JSON.stringify({ type: "run", id: "r3", plugin: "file/pomodoro", action: "start", args: { wait: true } }) });
  await vi.waitFor(() => expect(said("mutate")).toHaveLength(3));
  const { mutation } = said("mutate").at(-1) as { mutation: { id: string } };
  made[0].onmessage!({ data: JSON.stringify({ type: "reject", code: "conflict", message: "冲突", id: mutation.id }) });
  await settled();
  answer();
  await vi.waitFor(() => expect(said("ran")).toHaveLength(3));
  expect(said("ran")).toEqual([
    { type: "ran", id: "r1", result: null },
    { type: "ran", id: "r2", error: { code: "failed", message: expect.any(String) } },
    { type: "ran", id: "r3", error: { code: "failed", message: expect.any(String) } },
  ]);
  stop();
  socket.stop();
});

test("told of a change to another value than is here, it connects anew, to be told whole values", async () => {
  const store = new Store("me", Store.empty(), { save: async () => true, online: () => false, send() {}, uploaded: () => true, awaiting() {}, dropped() {}, rejected() {}, arrived() {}, confirmed() {} });
  const socket = new Socket(store, { url: (patches) => `ws://server?patches=${patches}`, user: "me", resync: async () => {}, signedOut() {}, status() {} });
  socket.start();
  onTestFinished(() => socket.stop());
  await settled();
  made[0].onopen?.();
  const at = { plugin: "file/habits", key: "days", value: null };
  const effects = [{ kind: "plugin_data", before: { ...at, rev: "a" }, after: { ...at, rev: "b", patch: [] } }];
  made[0].onmessage?.({ data: JSON.stringify({ type: "changes", seq: 1, changes: [{ seq: 1, id: "b", user: "me", actor: null, plugin: null, effects, created_at: 0 }] }) });
  await settled();
  expect([made.map((s) => s.url), made[0].closed]).toEqual([["ws://server?patches=true", "ws://server?patches=false"], true]);
});
