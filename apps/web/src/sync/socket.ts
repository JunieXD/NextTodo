// The WebSocket to the server. See `docs/api.md#同步协议` and `docs/web.md#同步`.

import { TIMEOUT_MS, app, connectedLocally, reachable, webLocal } from "../api/http";
import { WorkerSocket } from "../browser/link";
import type { ClientMessage } from "../api/types/ClientMessage";
import type { Mutation } from "../api/types/Mutation";
import type { PluginId } from "../api/types/PluginId";
import type { ServerMessage } from "../api/types/ServerMessage";
import { onServing, runAction, serving } from "../plugins/actions";
import { tr } from "../i18n";
import { appLog } from "../app-log";
import { AppSocket } from "./app-socket";
import * as older from "./older";
import { PackedSocket } from "./packed";
import type { Store } from "./store";

export type Connection = "connecting" | "online" | "offline";

export interface SocketOptions {
  /** `ws://` or `wss://` URL of `/api/v1/sync`, as of each connection, `patches` taken or not (docs/design/plugins/data.md#只传改动). */
  url(patches: boolean): string;
  /** For apps that sign in with a token; the web app's cookie goes along by itself. */
  token?: string;
  /** Whose local copy this is: the server refuses the connection if someone else is signed in. */
  user: string;
  /** Downloads everything again; called when the server says the local copy is too old. */
  resync(): Promise<void>;
  /** The server no longer accepts the session. */
  signedOut(): void;
  /** Looks for the server somewhere else, as it was not reached at all: whether it is there now, to
   * connect to at once. Tells of its own failures, and answers false. */
  relocate?(): Promise<boolean>;
  /** A connection did not open: a server not reached, or one behind a proxy that passes no WebSocket on. */
  unopened?(): void;
  /** `offline` from a try's failing until one connects, or until connecting anew as the page comes back in front,
   * the device back online, or as asked (`reconnect`). */
  status(c: Connection): void;
}

const FIRST_RETRY = 1000;
const LAST_RETRY = 30_000;

/** The longest a connection waits to be answered. */
const LAST_PATIENCE = 10 * 60_000;

/** Out of sight for longer than this, the page connects anew as it is back. */
const AWAY_MS = 30_000;

export class Socket {
  private ws: PackedSocket | WorkerSocket | AppSocket | null = null;
  /** Waiting to connect: until the server may be sent to, or looked for elsewhere. */
  private waiting = false;
  private synced = false;
  /** Whether patches are asked for. */
  private patches = true;
  /** The last try failed, and is told of until one connects. */
  private offline = false;
  private retry = FIRST_RETRY;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** How long a connection waits to be answered: longer each time one is not, as what is new may only be much on a
   * slow line. */
  private patience = TIMEOUT_MS;
  private stopped = false;
  /** Downloading a fresh copy after `resync`; the connection waits for it. */
  private resyncing = false;
  private unserve: (() => void) | undefined;
  /** The plugins this connection told the server their actions run here. */
  private announced: PluginId[] = [];
  /** The page put away or frozen: it runs nothing then, though its connection may stay open, the browser
   * answering the server's pings. */
  private away = false;
  /** Whether the app's own server takes the page to be in sight, as it does at first. */
  private inSight = true;
  /** Since when the page is out of sight, none while in sight; 0 once the network has changed meanwhile. */
  private unseen: number | undefined;
  /** For the log: the failures since the last connection, losing it the first, since when there is none (the
   * page started, or it was lost), and the reason last logged of this time without, the server not reached as
   * `null`. */
  private tries = 0;
  private since = Date.now();
  private logged: number | null | undefined;

  constructor(
    private readonly store: Store,
    private readonly opts: SocketOptions,
  ) {}

  start() {
    // Opened out of sight, as a tab in the background.
    if (document.visibilityState !== "visible") this.unseen = Date.now();
    addEventListener("online", this.wake);
    document.addEventListener("visibilitychange", this.wake);
    this.unserve = onServing(() => this.serve());
    addEventListener("pagehide", this.leave);
    addEventListener("pageshow", this.back);
    document.addEventListener("freeze", this.leave);
    document.addEventListener("resume", this.back);
    this.connect();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    removeEventListener("online", this.wake);
    document.removeEventListener("visibilitychange", this.wake);
    this.unserve?.();
    removeEventListener("pagehide", this.leave);
    removeEventListener("pageshow", this.back);
    document.removeEventListener("freeze", this.leave);
    document.removeEventListener("resume", this.back);
    this.ws?.close();
  }

  /** Connects anew now, but while connecting already: one connected may have died unseen, as while the
   * computer slept. Whoever asks waits for how it goes. */
  reconnect() {
    if (this.resyncing || this.stopped) return;
    this.offline = false;
    if (this.waiting) return this.opts.status("connecting");
    clearTimeout(this.timer);
    const ws = this.ws;
    this.ws = null;
    this.unsync();
    ws?.close();
    this.connect();
  }

  /** Whether it has caught up, and takes changes to send. */
  get online() {
    return this.synced;
  }

  send(m: Mutation) {
    this.write({ type: "mutate", mutation: m });
  }

  /** Tells the server, connected, which plugins' actions for agents run here now (docs/design/plugins/agent.md):
   * as they change, none at first, which a server from before plugins' actions would take for a wrong message. */
  private serve() {
    const plugins = this.away ? [] : serving().sort();
    if (!this.synced || String(plugins) === String(this.announced)) return;
    this.announced = plugins;
    this.write({ type: "runs", plugins });
  }

  /** Tells the app's own server, connected, whether the page is in sight: with none, it looks at the drive less often
   * (docs/local/drive.md#运行). Others have no use for it, and an older one takes it for a wrong message. */
  private sight() {
    const now = document.visibilityState === "visible" && !this.away;
    if (!this.synced || !connectedLocally() || now === this.inSight) return;
    this.inSight = now;
    this.write({ type: now ? "shown" : "hidden" });
  }

  private leave = () => {
    this.away = true;
    this.serve();
    this.sight();
  };

  private back = () => {
    this.away = false;
    this.serve();
    this.sight();
  };

  /** Back in front, or back online: connects now rather than at the next retry; and anew where the connection may have died
   * without a word, a phone having frozen the app or changed networks: what changed elsewhere would never show. */
  private wake = ({ type }: Event) => {
    this.sight();
    if (document.visibilityState !== "visible") {
      this.unseen = type === "online" ? 0 : (this.unseen ?? Date.now());
      return;
    }
    const stale = type === "online" || (this.unseen !== undefined && Date.now() - this.unseen > AWAY_MS);
    this.unseen = undefined;
    if (this.waiting || this.resyncing || this.stopped) return;
    if (!this.ws) {
      clearTimeout(this.timer);
      this.offline = false;
      this.connect();
      // Not one still to be answered, which is given up by itself; nor one within the app, which no network is between.
    } else if (stale && this.synced && this.ws instanceof PackedSocket) this.reconnect();
  };

  private connect() {
    if (!this.offline) this.opts.status("connecting");
    this.waiting = true;
    reachable().then(
      () => {
        this.waiting = false;
        if (!this.stopped) this.open();
      },
      () => {
        this.waiting = false;
        this.failed(null);
        this.retryLater();
      },
    );
  }

  /** Not connected from now, for the log since when, should it have been. */
  private unsync() {
    if (this.synced) this.since = Date.now();
    this.synced = false;
  }

  /** A try failed, or the connection was lost, for `code` (the connection's, `null`: the server not reached). */
  private failed(code: number | null) {
    this.tries++;
    if (code === this.logged) return;
    this.logged = code;
    appLog({ kind: "offline", code });
  }

  private open() {
    const ws = webLocal ? new WorkerSocket() : app === "desktop" && connectedLocally() ? new AppSocket() : new PackedSocket(this.opts.url(this.patches));
    this.ws = ws;
    this.announced = [];
    this.inSight = true;
    let opened = false;
    // A server that takes the connection and never answers, or a line gone dead, would keep it connecting for good, the
    // quick add card waiting on it: lost, as a request would be.
    const answering = setTimeout(() => {
      this.patience = Math.min(this.patience * 2, LAST_PATIENCE);
      ws.close();
      // Now: closing waits for the other side too.
      lost(null);
    }, this.patience);
    ws.onopen = () => {
      opened = true;
      this.write({ type: "hello", token: this.opts.token, since: this.store.since, user: this.opts.user });
    };
    ws.onmessage = (e: { data: string }) => {
      clearTimeout(answering);
      this.handle(JSON.parse(e.data) as ServerMessage);
    };
    ws.onclose = (e?: { code: number }) => lost(e?.code ?? null);
    const lost = (code: number | null) => {
      clearTimeout(answering);
      if (this.ws !== ws) return;
      if (!this.stopped) this.failed(code);
      this.ws = null;
      this.unsync();
      if (!opened && !this.stopped) this.opts.unopened?.();
      // Closed by `stop`, it was not lost.
      if (opened || !this.opts.relocate || this.stopped) return this.retryLater();
      this.waiting = true;
      void this.opts.relocate().then((moved) => {
        this.waiting = false;
        if (moved && !this.stopped) this.connect();
        else this.retryLater();
      });
    };
  }

  private retryLater() {
    if (this.stopped) return;
    this.offline = true;
    this.opts.status("offline");
    this.timer = setTimeout(() => this.connect(), this.retry);
    this.retry = Math.min(this.retry * 2, LAST_RETRY);
  }

  private handle(msg: ServerMessage) {
    switch (msg.type) {
      case "changes":
        if (
          !this.store.receive(
            msg.changes.map((e) => ({ ...e, effects: older.effects(e.effects) })),
            msg.seq,
            { prefs: msg.prefs, devices: msg.devices?.map(older.device), plugins: msg.plugins, patches: msg.patches },
          )
        ) {
          // Not to be, the server telling them in the order they were made: told whole from now on, the copy here is right again.
          this.patches = false;
          return this.reconnect();
        }
        if (!this.synced) {
          // Caught up: everything still unconfirmed goes again, in order. The server knows the
          // ids, so a change that did arrive before is not applied twice.
          this.synced = true;
          this.offline = false;
          this.retry = FIRST_RETRY;
          this.patience = TIMEOUT_MS;
          appLog({ kind: "online", tries: this.tries, offline_s: Math.round((Date.now() - this.since) / 1000) });
          this.tries = 0;
          this.logged = undefined;
          this.opts.status("online");
          this.store.connected(msg.patches === true);
          this.serve();
          this.sight();
        }
        return;
      case "ack":
        this.store.acked(msg.id, msg.seq);
        return;
      case "reject":
        this.store.reject(msg.id, msg);
        return;
      case "resync": {
        // The server closes the connection; reconnect from the new copy at once.
        this.ws?.close();
        this.ws = null;
        this.unsync();
        this.resyncing = true;
        this.opts
          .resync()
          .then(
            () => !this.stopped && this.connect(),
            () => this.retryLater(),
          )
          .finally(() => (this.resyncing = false));
        return;
      }
      case "run": {
        // Answered once the changes made in it stand with the server, which takes no more of them then; on the
        // connection it came on, the only one that answers it.
        const ws = this.ws;
        void runAction(msg.id, msg.plugin, msg.action, msg.args).then(async (ran) => {
          const took = await this.store.settled(msg.id);
          const answer = took || "error" in ran ? ran : { error: { code: "failed" as const, message: tr("插件有改动没有生效，别的可能已经生效：看改动记录确认后再试") } };
          if (this.ws === ws) this.write({ type: "ran", id: msg.id, ...answer });
        });
        return;
      }
      case "error":
        if (msg.code === "unauthenticated") {
          this.stop();
          this.opts.signedOut();
        }
        return;
    }
  }

  private write(msg: ClientMessage) {
    this.ws?.send(JSON.stringify(msg));
  }
}
