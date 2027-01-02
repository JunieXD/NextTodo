// Random sync tests (docs/random-tests.md#同步): devices with the real store and socket, a real server, and every
// step of theirs and of the network between them picked by a seed.

import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import type { Changes } from "../api/types/Changes";
import type { ClientMessage } from "../api/types/ClientMessage";
import type { Due } from "../api/types/Due";
import type { Mutation } from "../api/types/Mutation";
import type { MutationId } from "../api/types/MutationId";
import type { Op } from "../api/types/Op";
import type { SeqSnapshot } from "../api/types/SeqSnapshot";
import type { ServerMessage } from "../api/types/ServerMessage";
import type { Session } from "../api/types/Session";
import { Rejected } from "../domain/apply";
import { type Base, completionKey } from "../domain/data";
import { type Connection, Socket } from "./socket";
import { type Hooks, type Saved, Store } from "./store";

process.env.TZ = "UTC";

/** The server, which the Rust check builds: without it, in the web app's own `pnpm check`, this is skipped. */
const SERVER = process.env.SYNC_SERVER;
/** The batch's seed: given, new runs; not, the fixed batch, which must show every kind of step and case: another seed,
 * when the sync's own steps have changed and it no longer happens to. */
const SEED = process.env.RANDOM_SEED;
const BATCH = Number(SEED ?? 2);
const RUNS = Number(process.env.SYNC_RUNS ?? 6);
const STEPS = 300;
/** The devices' clock, which only the test moves on; the server keeps its own. */
const NOW = Date.UTC(2026, 11, 18, 4);
/** Of the accounts on the server this test starts and throws away. */
const PASSWORD = "random-sync-1";
/** The plugin each user has, which keeps something under two keys. */
const PLUGIN = "file/habits";
const MANIFEST = {
  name: { en: "Habits" },
  description: { en: "Weekly habits" },
  author: { name: "A" },
  version: "1.0.0",
  api: "1.0",
  categories: ["habit"],
  icon: "icon.svg",
  screens: ["phone"],
  pages: [{ id: "week", title: { en: "Habits" }, icon: "icon.svg", file: "pages/week.html" }],
};
/** How long the server may take to answer: a bound on each wait, never a wait itself. */
const WAIT_MS = 5000;

/** The run's random numbers, which the store's ids are made of too. */
const rng = vi.hoisted(() => ({ next: (): number => 0 }));
vi.mock("uuid", async (original) => {
  const uuid = await original<typeof import("uuid")>();
  const random = () => Uint8Array.from({ length: 16 }, () => Math.floor(rng.next() * 256));
  return { ...uuid, v7: (o?: { msecs?: number }) => uuid.v7({ ...o, random: random() }) };
});

/** sfc32, from the batch's seed and the run's number. */
function seed(a: number, b: number) {
  let c = 0x9e3779b9;
  let d = 1;
  rng.next = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 2 ** 32;
  };
  for (let i = 0; i < 15; i++) rng.next();
}
const int = (n: number) => Math.floor(rng.next() * n);
const chance = (p: number) => rng.next() < p;
const pick = <T,>(list: readonly T[]) => list[int(list.length)];
function weighted<K extends string>(weights: Record<K, number>): K {
  const entries = Object.entries(weights) as [K, number][];
  let r = rng.next() * entries.reduce((sum, [, w]) => sum + w, 0);
  return entries.find(([, w]) => (r -= w) < 0)?.[0] ?? entries[0][0];
}

// The page the socket listens on, which nothing here sets off.
const page = new EventTarget();
vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
vi.stubGlobal("removeEventListener", page.removeEventListener.bind(page));
vi.stubGlobal("document", Object.assign(new EventTarget(), { documentElement: {}, visibilityState: "visible" }));
const RealWebSocket = WebSocket;

let server: ChildProcess | undefined;
let dir = "";
let api = "";
let admin = "";
/** What went wrong outside a step: the next wait throws it. */
let broken: string | undefined;
/** Where the run is, for the failures. */
let at = "";
/** The cases and kinds of step the runs went through. */
const seen = new Set<string>();
/** The devices of the run, by name. */
const devices = new Map<string, Device>();
/** Copies being downloaded. */
let downloading = 0;

async function call<T>(method: "GET" | "POST", path: string, token?: string, body?: unknown): Promise<T> {
  const res = await fetch(`${api}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

/** Waits for the server and what it sets off, after the step's own promises. */
async function until(what: string, done: () => boolean) {
  const end = performance.now() + WAIT_MS;
  do {
    await new Promise((resolve) => setImmediate(resolve));
    if (broken) throw new Error(`${at}: ${broken}`);
    if (performance.now() > end) throw new Error(`${at}: no ${what} within ${WAIT_MS} ms`);
  } while (!done());
}

/** Until the copies asked for are downloaded and the connections asked for are open. */
const settle = () => until("copy or connection", () => !downloading && [...devices.values()].every((d) => d.link?.state !== "opening"));

/** Until the server has pushed what it has to each connection it answered: no step depends on when it does. */
async function pushed() {
  await Promise.all(
    [...devices.values()].map(async ({ link, token }) => {
      if (!link?.answered || link.state !== "open") return;
      const res = await fetch(`${api}/changes?since=${link.received}`, { headers: { authorization: `Bearer ${token}` } });
      if (res.status === 410) return until("resync", () => link.state !== "open");
      if (!res.ok) throw new Error(`${at}: /changes: ${res.status} ${await res.text()}`);
      const { seq, changes } = (await res.json()) as Changes;
      if (changes.length) await until("changes pushed", () => link.state !== "open" || link.received >= seq);
    }),
  );
}

/** A connection, as the page has it: what goes either way waits until a step lets it through. */
class Link {
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  /** `ended`: the server closed it, the page not told yet. `closed`: for the page. */
  state: "opening" | "open" | "ended" | "closed" = "opening";
  /** What the page sent, not let through yet. */
  up: string[] = [];
  /** What came from the server, not handed to the page yet. */
  down: ServerMessage[] = [];
  /** The sequence number of the last changes that came, which the server pushes after. */
  received = 0;
  /** `hello` was answered: with changes, or `resync`. */
  answered = false;
  resynced = false;
  /** The changes the server answered on it. */
  readonly answers = new Set<MutationId>();
  /** The page caught up on it: everything waiting is to go again, and each change made since. */
  synced = false;
  expected: MutationId[] = [];
  readonly sent: Mutation[] = [];
  readonly device: Device;
  private readonly real: WebSocket;

  constructor(url: string) {
    this.device = devices.get(new URL(url).searchParams.get("device")!)!;
    this.device.link = this;
    this.real = new RealWebSocket(url);
    this.real.onopen = () => {
      this.state = "open";
      this.onopen?.();
    };
    this.real.onmessage = (e) => this.arrive(JSON.parse(String(e.data)) as ServerMessage);
    this.real.onclose = () => {
      if (this.state === "opening") broken = `${this.device.name} could not connect`;
      if (this.state === "open") this.state = "ended";
    };
  }

  send(text: string) {
    if (this.state === "closed") return;
    const msg = JSON.parse(text) as ClientMessage;
    if (msg.type === "mutate") {
      this.sent.push(msg.mutation);
      this.device.sent.add(msg.mutation.id);
      if (this.device.unheard.has(msg.mutation.id)) seen.add("sent again after its acknowledgement was lost");
    }
    this.up.push(text);
  }

  /** The page closes it. */
  close() {
    this.cut();
  }

  /** Lost for the page, with what was on the way either way. */
  cut() {
    if (this.state === "closed") return;
    for (const m of this.down) if (m.type === "ack") this.device.unheard.add(m.id);
    this.real.close();
    this.gone();
  }

  /** Lets the first message the page sent go to the server, and waits for what that sets off there. */
  async release() {
    const text = this.up.shift()!;
    // The server closed it: lost on the way.
    if (this.state !== "open") return;
    const msg = JSON.parse(text) as ClientMessage;
    // One turned down for being of another value goes twice.
    if (msg.type === "mutate") this.answers.delete(msg.mutation.id);
    this.real.send(text);
    if (msg.type === "hello") await until("answer to hello", () => this.state !== "open" || (this.answered && !this.resynced));
    if (msg.type === "mutate") {
      await until("answer to a change", () => this.state !== "open" || this.answers.has(msg.mutation.id));
      await pushed();
    }
  }

  /** Hands the first message from the server to the page; after the last, it hears the server closed it, if it did. */
  deliver() {
    const msg = this.down.shift()!;
    this.device.hear(msg);
    if (msg.type === "changes" && !this.synced) {
      this.synced = true;
      this.device.sent = new Set();
      this.expected = [...this.device.unsettled];
    }
    if (msg.type === "changes" && msg.changes.some((e) => e.effects.some((x) => x.kind === "plugin_data" && x.after?.patch))) seen.add("told what a plugin changed alone");
    this.onmessage?.({ data: JSON.stringify(msg) });
    if (msg.type === "reject" && msg.code === "stale") {
      seen.add("set elsewhere meanwhile, sent again whole");
      this.expected.push(msg.id);
    }
    if (!this.down.length && this.state === "ended") this.gone();
  }

  private arrive(msg: ServerMessage) {
    if (this.state !== "open") return;
    if (msg.type === "error") broken = `the server told ${this.device.name}: ${msg.code}, ${msg.message}`;
    if (msg.type === "changes") {
      this.received = msg.seq;
      this.answered = true;
    }
    if (msg.type === "resync") this.answered = this.resynced = true;
    if (msg.type === "ack" || msg.type === "reject") this.answers.add(msg.id);
    this.down.push(msg);
  }

  private gone() {
    this.state = "closed";
    this.up = [];
    this.down = [];
    if (this.device.link === this) this.device.link = null;
    // As a browser tells of it: after what the page is doing.
    queueMicrotask(() => this.onclose?.());
  }
}
vi.stubGlobal("WebSocket", Link);

type Account = Session["user"];

/** A page's hooks that do nothing. */
const quiet: Hooks = { save: () => Promise.resolve(true), online: () => false, send() {}, uploaded: () => true, awaiting() {}, rejected() {}, dropped() {}, arrived() {}, confirmed() {} };

/** A device of a user: a page with its store and socket, and what the page has learned, as the messages handed to
 * it say, to check its store by. */
class Device {
  store!: Store;
  socket!: Socket;
  link: Link | null = null;
  status: Connection = "offline";
  /** What the page last saved. */
  saved: Saved;
  /** The sequence number of the copy it has from the server. */
  base: number;
  /** Changes made here whose fate the page has not heard, in the order made: what the saved outbox is to be. */
  unsettled: MutationId[] = [];
  /** Of those, what went since the page last caught up. */
  sent = new Set<MutationId>();
  /** Changes made here, as made. */
  readonly made = new Map<MutationId, Mutation>();
  readonly rejected = new Set<MutationId>();
  /** Changes whose acknowledgement was lost with a connection. */
  readonly unheard = new Set<MutationId>();

  constructor(
    readonly name: string,
    readonly user: Account,
    readonly token: string,
    private readonly older: boolean,
    snapshot: SeqSnapshot,
  ) {
    this.saved = { seq: snapshot.seq, base: snapshot, outbox: [], log: [] };
    this.base = snapshot.seq;
    devices.set(name, this);
    this.open();
  }

  /** The page, opened from what it saved. */
  open() {
    this.sent = new Set();
    this.store = new Store(this.user.id, structuredClone(this.saved), {
      ...quiet,
      save: (copy, queued, settled) => {
        const outbox = [...this.saved.outbox.filter((p) => !settled.includes(p.mutation.id)), ...queued];
        this.saved = structuredClone({ ...copy, outbox });
        return Promise.resolve(true);
      },
      online: () => this.socket.online,
      send: (m) => this.socket.send(m),
    });
    const receive = this.store.receive.bind(this.store);
    this.store.receive = (...changes) => receive(...changes) || !(broken = `${this.name} was told a patch of a value it has not`);
    this.socket = new Socket(this.store, {
      // One of bob's is an app from before patches.
      url: (patches) => `${api.replace("http", "ws")}/sync?device=${this.name}${patches && !this.older ? "&patches=true" : ""}`,
      token: this.token,
      user: this.user.id,
      resync: () => this.download(),
      signedOut: () => (broken = `${this.name} was signed out`),
      status: (c) => (this.status = c),
    });
    this.socket.start();
  }

  async download() {
    downloading++;
    try {
      const snapshot = await call<SeqSnapshot>("GET", "/snapshot", this.token);
      this.store.resync({ seq: snapshot.seq, base: snapshot });
      this.base = snapshot.seq;
    } finally {
      downloading--;
    }
  }

  /** What the page learns of the fate of its changes from a message, before it handles it. */
  hear(msg: ServerMessage) {
    const settled = (id: MutationId) => (this.unsettled = this.unsettled.filter((u) => u !== id));
    if (msg.type === "changes") {
      for (const e of msg.changes) settled(e.id);
      this.base = msg.seq;
    }
    // Acknowledged as of the copy or before, it is in the copy; after, it is once its changes come.
    if (msg.type === "ack" && msg.seq <= this.base) {
      if (this.unsettled.includes(msg.id)) seen.add("acknowledged, already in a copy downloaded");
      settled(msg.id);
    }
    if (msg.type === "reject" && msg.code !== "stale") {
      this.rejected.add(msg.id);
      settled(msg.id);
    }
  }

  /** The plugin sets `key` again: what it set there and has not gone is as if never made, back to what else was done to its data. */
  setAgain(key: string) {
    const over: MutationId[] = [];
    for (const id of [...this.unsettled].reverse()) {
      const [op] = this.made.get(id)!.ops;
      if (this.sent.has(id) || op.op === "undo" || (op.op === "plugin.set" && op.key !== key)) break;
      if (op.op === "plugin.set") over.push(id);
    }
    if (over.length) seen.add("set again before it was sent");
    for (const id of over) this.made.delete(id);
    const left = (ids: MutationId[]) => ids.filter((id) => !over.includes(id));
    this.unsettled = left(this.unsettled);
    if (this.link) this.link.expected = left(this.link.expected);
  }

  /** The saved outbox is what the page has not heard the fate of; opened again, the page shows what it does now. */
  check() {
    expect(this.saved.outbox.map((p) => p.mutation.id), `${at}: ${this.name}'s saved outbox`).toEqual(this.unsettled);
    const again = new Store(this.user.id, structuredClone(this.saved), quiet);
    expect(again.getView().all, `${at}: ${this.name} opened again`).toEqual(this.store.getView().all);
  }

  /** What went on its connection: everything waiting once it caught up, then each change made, as made. */
  checkSent() {
    if (!this.link) return;
    const sets = (id: MutationId) => this.made.get(id)!.ops[0].op === "plugin.set";
    const ids = this.link.sent.map((m) => m.id);
    expect(ids.filter((id) => !sets(id)), `${at}: what ${this.name} sent`).toEqual(this.link.expected.filter((id) => !sets(id)));
    // What a plugin sets may wait for a patch before it to be answered.
    const waiting = this.link.expected.filter(sets);
    for (const id of ids.filter(sets)) {
      const i = waiting.indexOf(id);
      expect(i, `${at}: ${this.name} sent ${id} once too often`).not.toBe(-1);
      waiting.splice(i, 1);
    }
    if (waiting.length) seen.add("waited for a patch before it");
    expect(waiting.filter((id) => !this.unsettled.includes(id)), `${at}: what ${this.name} never sent`).toEqual([]);
    for (const m of this.link.sent) {
      const made = this.made.get(m.id)!;
      const [op] = m.ops;
      if (op.op !== "plugin.patch") expect(m, `${at}: ${this.name} sent ${m.id}`).toEqual(made);
      else {
        seen.add("sent what a plugin changed alone");
        const { value: _, ...set } = made.ops[0] as Extract<Op, { op: "plugin.set" }>;
        expect({ ...m, ops: [{ ...op, op: "plugin.set" }] }, `${at}: ${this.name} sent ${m.id}`).toMatchObject({ ...made, ops: [set] });
      }
    }
  }
}

/** What one run made, for the next changes to pick from. */
interface World {
  name: string;
  devices: Device[];
  alice: Device[];
  bob: Device[];
  /** The folder alice shares with bob. */
  shared: string;
  tasks: string[];
  folders: string[];
  deps: [string, string][];
  /** The change that made each task. */
  created: Map<string, MutationId>;
  /** Changes made by each user's devices, to undo. */
  undoable: Map<string, MutationId[]>;
}

const day = (offset: number) => new Date(NOW + offset * 86_400_000).toISOString().slice(0, 10);
const hour = (h: number) => `${String(h).padStart(2, "0")}:00`;

function due(): Due {
  const offset = int(16) - 5;
  const time = chance(0.3) ? int(24) : undefined;
  const d: Due = { date: day(offset), ...(time !== undefined && { time: hour(time) }) };
  // The start of its span (docs/design/dates.md#时段): earlier, at a time just when it has one.
  if (chance(0.3)) {
    if (time === undefined) d.from = { date: day(offset - 1 - int(3)) };
    else {
      const start = int(24);
      d.from = { date: day(offset - (start < time ? int(3) : 1 + int(2))), time: hour(start) };
    }
  }
  if (chance(0.3)) d.repeat = { every: 1 + int(2), unit: pick(["day", "week", "month"] as const), from: pick(["due", "done"] as const) };
  return d;
}

type Row = { day: number; count: number; note: string };
const row = (): Row => ({ day: int(99), count: int(9), note: `n${int(1000)}` });

/** What the plugin sets `key` to next on device `d`: what is there with one more, one fewer or one other, or now and then something else
 * altogether, or nothing. */
function next(d: Device, key: string): Row[] | null {
  const was = d.store.getView().all.plugin_data.find((x) => x.key === key)?.value as Row[] | undefined;
  if (!was || chance(0.1)) return chance(0.8) ? Array.from({ length: 30 + int(20) }, row) : null;
  const i = int(was.length);
  return pick([
    () => was.toSpliced(i, 1),
    () => was.toSpliced(i, 0, row()),
    () => [...was, row()],
    () => was.toSpliced(i, 1, { ...row(), day: i }),
  ])();
}

/** A change of the kinds the rules' random cases make, mostly on what device `d` has, and otherwise on what any
 * device of the run made: gone, or out of its reach, or not there yet. */
function op(w: World, d: Device): Op {
  const has = d.store.getView().all;
  const task = () => (chance(0.8) && has.tasks.length ? pick(has.tasks).id : pick(w.tasks));
  const some = () => (chance(0.8) && has.folders.length ? pick(has.folders).id : pick(w.folders));
  const folder = () => (chance(0.8) ? some() : null);
  const kind = w.tasks.length
    ? weighted({ "task.create": 4, "task.update": 8, "task.drop": 1, "task.delete": 1, "dep.add": 3, "dep.remove": 1, "folder.create": 1, "folder.update": 2, "folder.delete": 1, undo: 2, "plugin.set": 5 })
    : "task.create";
  switch (kind) {
    case "task.create": {
      const f = chance(0.6) ? folder() : null;
      return { op: kind, id: uuidv7(), title: `t${w.tasks.length}`, ...(f && { folder_id: f }), ...(chance(0.3) && { due: due() }), ...(chance(0.2) && { start: day(int(7) - 3) }) };
    }
    case "task.update": {
      const o: Extract<Op, { op: "task.update" }> = { op: kind, id: task() };
      for (let n = 1 + int(2); n > 0; n--) {
        switch (pick(["title", "done", "folder_id", "due", "start", "paused", "assign"] as const)) {
          case "title":
            o.title = `u${int(100)}`;
            break;
          case "done":
            o.done = chance(0.7);
            // On a day the device gives, as the app does: a repeating task needs it.
            if (o.done && chance(0.8)) o.today = day(int(5) - 2);
            break;
          case "folder_id":
            o.folder_id = folder();
            break;
          case "due":
            o.due = chance(0.8) ? due() : null;
            break;
          case "start":
            o.start = chance(0.8) ? day(int(10) - 3) : null;
            break;
          case "paused":
            o.paused = chance(0.6);
            if (o.paused && chance(0.5)) o.pause_note = `n${int(9)}`;
            break;
          case "assign":
            o.assign = [pick([w.alice[0].user.id, w.bob[0].user.id])];
        }
      }
      return o;
    }
    case "task.drop":
    case "task.delete":
      return { op: kind, id: task() };
    case "dep.add":
    case "dep.remove": {
      const [before, after] = kind === "dep.remove" && w.deps.length && chance(0.7) ? pick(w.deps) : [task(), task()];
      return { op: kind, before, after };
    }
    case "folder.create": {
      const parent = folder();
      return { op: kind, id: uuidv7(), name: `f${w.folders.length}`, ...(parent && { parent_id: parent }) };
    }
    case "folder.update":
      return chance(0.6) ? { op: kind, id: some(), parent_id: folder() } : { op: kind, id: some(), name: `n${int(5)}` };
    case "folder.delete":
      return { op: kind, id: some() };
    case "plugin.set": {
      const key = pick(["week", "moods"]);
      return { op: kind, plugin: PLUGIN, generation: has.plugins[0].package!.generation, key, value: next(d, key) };
    }
    case "undo": {
      const mine = w.undoable.get(d.user.id)!;
      return mine.length ? { op: kind, mutation: pick(mine) } : { op: "task.update", id: task(), done: true };
    }
  }
}

/** Makes a change on device `d`, unless it is turned down there already. */
function change(w: World, d: Device): boolean {
  const o = op(w, d);
  let id: MutationId;
  try {
    // An older page doesn't say which plugin did.
    ({ id } = d.store.commit([o], o.op === "plugin.set" && chance(0.8) ? PLUGIN : undefined));
  } catch (e) {
    if (e instanceof Rejected) return false;
    throw e;
  }
  if (o.op === "plugin.set") d.setAgain(o.key);
  d.made.set(id, structuredClone(d.store.queued.at(-1)!));
  const making = o.op === "task.update" && w.created.get(o.id);
  if (making && d.unsettled.includes(making)) seen.add("changed before its making was confirmed");
  d.unsettled.push(id);
  if (d.link?.synced) d.link.expected.push(id);
  w.undoable.get(d.user.id)!.push(id);
  if (o.op === "task.create") {
    w.tasks.push(o.id);
    w.created.set(o.id, id);
  }
  if (o.op === "folder.create") w.folders.push(o.id);
  if (o.op === "dep.add") w.deps.push([o.before, o.after]);
  return true;
}

/** Alice changes how she shares her folder with bob, as the app does, straight with the server. */
async function share(w: World): Promise<boolean> {
  const [a] = w.alice;
  const bob = w.bob[0].user;
  const { folders, shares } = await call<SeqSnapshot>("GET", "/snapshot", a.token);
  // Gone, deleted.
  if (!folders.some((f) => f.id === w.shared)) return false;
  const now = shares.find((s) => s.folder_id === w.shared);
  const ops: Op[] = !now?.members.includes(bob.id)
    ? [{ op: "share.add", folder_id: w.shared, username: bob.username }]
    : chance(0.5)
      ? [{ op: "share.remove", folder_id: w.shared, user_id: bob.id }]
      : [{ op: "share.role", folder_id: w.shared, user_id: bob.id, role: now.viewers.includes(bob.id) ? "edit" : "view" }];
  const res = await fetch(`${api}/mutations`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${a.token}` },
    body: JSON.stringify({ id: uuidv7(), ops }),
  });
  // Turned down, as the rules may: the app says so.
  if (res.status >= 500) throw new Error(`${at}: /mutations: ${res.status} ${await res.text()}`);
  await pushed();
  if (!res.ok) return false;
  if (ops[0].op === "share.remove" && w.bob.some((d) => !d.link?.synced)) seen.add("removed from the share while offline");
  return true;
}

/** One step, by a device or the network next to it; whether it did anything. */
async function step(w: World, n: number): Promise<boolean> {
  const kind = weighted({ change: 30, release: 20, deliver: 25, drop: 4, reconnect: 3, timer: 6, reopen: 2, share: 2 });
  const waiting = kind === "release" ? w.devices.filter((x) => x.link?.up.length) : w.devices.filter((x) => x.link?.down.length);
  const d = pick((kind === "release" || kind === "deliver") && waiting.length ? waiting : w.devices);
  at = `run ${w.name}, step ${n}, ${kind} on ${d.name}`;
  let did = true;
  switch (kind) {
    case "change":
      // Again, if turned down here, a few times.
      did = change(w, d) || change(w, d) || change(w, d);
      break;
    case "release":
      if (d.link?.up.length) await d.link.release();
      else did = false;
      break;
    case "deliver":
      if (d.link?.down.length) d.link.deliver();
      else did = false;
      break;
    case "drop": {
      // Sometimes as a change is taken and its answer is on the way.
      const answered = w.devices.filter((x) => x.link?.down.some((m) => m.type === "ack"));
      const link = answered.length && chance(0.5) ? pick(answered).link : d.link;
      if (link) link.cut();
      else did = false;
      break;
    }
    case "reconnect":
      d.socket.reconnect();
      break;
    case "timer":
      if (vi.getTimerCount()) vi.advanceTimersToNextTimer();
      else did = false;
      break;
    case "reopen":
      d.socket.stop();
      d.open();
      break;
    case "share":
      did = await share(w);
  }
  await settle();
  if (did) seen.add(kind);
  d.check();
  for (const x of w.devices) x.checkSent();
  return did;
}

/** All back online, and everything let through and handed over until nothing is left on the way or waiting. */
async function drain(w: World) {
  at = at.replace(/step .*/, "draining");
  for (let round = 0; round < 100; round++) {
    let moved = false;
    for (const d of w.devices) {
      if (!d.link && d.status === "offline") {
        d.socket.reconnect();
        await settle();
        moved = true;
      }
      while (d.link?.up.length) {
        await d.link.release();
        moved = true;
      }
      while (d.link?.down.length) {
        d.link.deliver();
        await settle();
        moved = true;
      }
      d.check();
      d.checkSent();
    }
    if (!moved && w.devices.every((d) => d.link?.synced && !d.unsettled.length)) return;
  }
  throw new Error(`${at}: still not all through`);
}

/** What the devices and the server must agree on, each in an order of its own. */
function kept(b: Base) {
  const by = <T,>(list: T[], key: (x: T) => string) => list.toSorted((x, y) => key(x).localeCompare(key(y)));
  return {
    folders: by(b.folders, (f) => f.id),
    tasks: by(b.tasks, (t) => t.id),
    dependencies: by(b.dependencies, (d) => `${d.before} ${d.after}`),
    completions: by(b.completions, completionKey),
    shares: by(b.shares, (s) => s.folder_id),
    plugin_data: by(b.plugin_data, (d) => d.key),
  };
}

async function checkAll(w: World, db: DatabaseSync) {
  for (const d of w.devices) {
    const want = await call<SeqSnapshot>("GET", "/snapshot", d.token);
    expect(kept(d.store.getView().all), `${at}: ${d.name} and the server`).toEqual(kept(want));
    // What a plugin set is what is there, however it went.
    for (const { key, value, rev } of want.plugin_data) {
      const [set] = w.devices.flatMap((x) => x.made.get(rev!)?.ops ?? []);
      expect(value, `${at}: ${key}, set by ${rev}`).toEqual((set as Extract<Op, { op: "plugin.set" }>).value);
    }
  }
  // Read straight: /changes would have bob download everything again, his shares changed.
  const stored = db.prepare("SELECT 1 FROM mutations WHERE id = ?");
  for (const d of w.devices) {
    for (const id of d.made.keys()) {
      const taken = stored.get(id) !== undefined;
      const told = d.rejected.has(id);
      expect(taken !== told, `${at}: ${d.name}'s change ${id}: taken ${taken}, turned down ${told}`).toBe(true);
    }
  }
  // What a device set last stays last, whatever was sent again.
  const nth = db.prepare("SELECT seq FROM mutations WHERE id = ?");
  for (const d of w.devices) {
    const order = new Map<string, { seq: number; id: MutationId }>();
    for (const [id, { ops }] of d.made) {
      const seq = nth.get(id)?.seq as number | undefined;
      if (ops[0].op !== "plugin.set" || seq === undefined) continue;
      const last = order.get(ops[0].key);
      expect(last === undefined || last.seq < seq, `${at}: ${d.name}'s ${id} before ${last?.id}`).toBe(true);
      order.set(ops[0].key, { seq, id });
    }
  }
  // Of alice's, bob sees only what she shares with him.
  const alice = await call<SeqSnapshot>("GET", "/snapshot", w.alice[0].token);
  const parent = new Map(alice.folders.map((f) => [f.id, f.parent_id]));
  const member = alice.shares.some((s) => s.folder_id === w.shared && s.members.includes(w.bob[0].user.id));
  const inside = (f: string | null): boolean => f !== null && (f === w.shared || inside(parent.get(f) ?? null));
  const hers = new Set([...alice.folders.map((f) => f.id), ...alice.tasks.map((t) => t.id)]);
  for (const d of w.bob) {
    const { folders, tasks } = d.store.getView().all;
    const shown = [...folders.map((f) => [f.id, f.id] as const), ...tasks.map((t) => [t.id, t.folder_id] as const)];
    const unshared = shown.filter(([id, where]) => hers.has(id) && !(member && inside(where))).map(([id]) => id);
    expect(unshared, `${at}: what ${d.name} sees of alice's, not shared with bob`).toEqual([]);
  }
}

/** Two users, alice and bob, two devices each, new for each run. */
async function accounts(run: string) {
  const sessions: Session[] = [];
  for (const who of ["a", "b"]) {
    const username = `${who}${run}`;
    const { code } = await call<{ code: string }>("POST", "/invites", admin);
    sessions.push(await call<Session>("POST", "/auth/register", undefined, { invite: code, username, password: PASSWORD, display_name: username, device: `${username}-1` }));
    sessions.push(await call<Session>("POST", "/auth/login", undefined, { username, password: PASSWORD, device: `${username}-2` }));
  }
  return sessions;
}

async function run(r: number, db: DatabaseSync) {
  seed(BATCH, r);
  vi.setSystemTime(NOW);
  devices.clear();
  const name = `${BATCH}_${r}`;
  const sessions = await accounts(name);
  const shared = uuidv7();
  const ops: Op[] = [
    { op: "folder.create", id: shared, name: "shared" },
    { op: "share.add", folder_id: shared, username: sessions[2].user.username },
  ];
  await call("POST", "/mutations", sessions[0].secret, { id: uuidv7(), ops });
  // Straight into the database: installing one takes a package.
  const install = db.prepare(`INSERT INTO plugins (owner_id, id, "on", package) VALUES (?, '${PLUGIN}', '"all"', ?)`);
  for (const { user } of [sessions[0], sessions[2]]) {
    const file = uuidv7();
    install.run(user.id, JSON.stringify({ manifest: MANIFEST, file, size: 1, installed_at: 0, updated_at: 0, generation: file }));
  }
  const all: Device[] = [];
  for (const [i, s] of sessions.entries()) {
    all.push(new Device(`${s.user.username}-${(i % 2) + 1}`, s.user, s.secret, i === 3, await call<SeqSnapshot>("GET", "/snapshot", s.secret)));
  }
  const w: World = {
    name,
    devices: all,
    alice: all.slice(0, 2),
    bob: all.slice(2),
    shared,
    tasks: [],
    folders: [shared],
    deps: [],
    created: new Map(),
    undoable: new Map(sessions.map((s) => [s.user.id, []])),
  };
  await settle();
  for (let n = 0; n < STEPS; n++) await step(w, n);
  await drain(w);
  await checkAll(w, db);
  for (const d of all) d.socket.stop();
  await settle();
  vi.clearAllTimers();
}

describe.skipIf(!SERVER)("sync", () => {
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "nt-sync-"));
    execFileSync(SERVER!, ["--data", dir, "create-admin", "admin"], { input: `${PASSWORD}\n${PASSWORD}\n`, stdio: ["pipe", "ignore", "inherit"] });
    const port = await new Promise<number>((resolve) => {
      const s = createServer().listen(0, "127.0.0.1", () => {
        const { port } = s.address() as AddressInfo;
        s.close(() => resolve(port));
      });
    });
    api = `http://127.0.0.1:${port}/api/v1`;
    // At the level that says it is listening, whatever the caller's.
    const env = { ...process.env, RUST_LOG: "info" };
    server = spawn(SERVER!, ["--data", dir, "serve", "--listen", `127.0.0.1:${port}`], { env, stdio: ["ignore", "pipe", "inherit"] });
    await new Promise<void>((resolve, reject) => {
      // Read on to the end, so that its log never holds it up.
      server!.stdout!.on("data", (b: Buffer) => b.includes("listening") && resolve());
      server!.on("exit", (code) => {
        reject(new Error(`the server stopped: ${code}`));
        broken = `the server stopped: ${code}`;
      });
    });
    admin = (await call<Session>("POST", "/auth/login", undefined, { username: "admin", password: PASSWORD, device: "admin" })).secret;
  });
  afterAll(() => {
    server?.removeAllListeners("exit");
    server?.kill();
    rmSync(dir, { recursive: true, force: true });
  });

  test("devices and the server agree, whatever happens on the way", { timeout: 600_000 }, async () => {
    const db = new DatabaseSync(join(dir, "nexttodo.db"), { timeout: 5000 });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    try {
      for (let r = 0; r < RUNS; r++) await run(r, db);
    } finally {
      vi.useRealTimers();
      db.close();
    }
    if (SEED === undefined) {
      const wanted = ["change", "release", "deliver", "drop", "reconnect", "timer", "reopen", "share", "changed before its making was confirmed", "sent again after its acknowledgement was lost", "acknowledged, already in a copy downloaded", "removed from the share while offline",
        "told what a plugin changed alone", "sent what a plugin changed alone", "set elsewhere meanwhile, sent again whole", "waited for a patch before it", "set again before it was sent"];
      expect(wanted.filter((s) => !seen.has(s)), "not in the fixed batch").toEqual([]);
    }
  });
});
