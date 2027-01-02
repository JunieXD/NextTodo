// The local copy of a user's data. See `docs/web.md#数据`: the base is what the server confirmed,
// the outbox holds changes made here that it has not confirmed yet, and the view is the base with
// the outbox applied, which is what the app shows.

import { v7 as uuidv7 } from "uuid";
import type { AttachmentId } from "../api/types/AttachmentId";
import type { Completion } from "../api/types/Completion";
import type { Effect } from "../api/types/Effect";
import type { FolderId } from "../api/types/FolderId";
import type { ErrorBody } from "../api/types/ErrorBody";
import type { LogEntry } from "../api/types/LogEntry";
import type { Mutation } from "../api/types/Mutation";
import type { MutationId } from "../api/types/MutationId";
import type { Op } from "../api/types/Op";
import type { Device } from "../api/types/Device";
import type { Plugin } from "../api/types/Plugin";
import type { PluginData } from "../api/types/PluginData";
import type { PluginId } from "../api/types/PluginId";
import type { RunId } from "../api/types/RunId";
import type { Prefs } from "../api/types/Prefs";
import type { Task } from "../api/types/Task";
import type { TaskId } from "../api/types/TaskId";
import type { AiJobId } from "../api/types/AiJobId";
import { MAX_BYTES, Rejected, apply, hiddenIn, localOf } from "../domain/apply";
import { lastDone } from "../domain/apply/records";
import { putsBackKept } from "../domain/apply/undo";
import { type Base, type Data, copy, completionKey, dataKey, emptySnapshot, fromSnapshot, replay, toSnapshot } from "../domain/data";
import { Board, cmp, nowOf, shown, turned } from "../domain/board";
import { diff, fits, whole } from "../domain/patch";
import { tr } from "../i18n";

/** A change made here, with when it was made, so that applying it again gives the same times. */
export interface Pending {
  mutation: Mutation;
  at: number;
}

/** What is kept between visits. */
export interface Saved {
  seq: number;
  base: Base;
  outbox: Pending[];
  /** Recent changes by mutation, oldest first, for undoing them here before the server has: what each did, the
   * plugin that made it, if one did, and where in what it did what went on in plugins' hidden folders is. */
  log: [MutationId, Effect[], PluginId | null, number[]][];
}

/** What the server confirmed, as this copy has it: what is saved but the outbox, which is saved by
 * the changes that join and leave it. */
export type Copy = Omit<Saved, "outbox">;

export interface View {
  /** What the user sees: without plugins' hidden folders (docs/design/plugins/folders.md). */
  board: Board;
  /** All of it, those folders too: for the plugins. */
  all: Base;
  /** Changes in the outbox that cannot be applied here; they wait for the server's verdict. */
  stuck: Set<MutationId>;
  /** How many changes the server has not confirmed yet. */
  pending: number;
  /** How many times the copy came anew from the server whole, the changes in it not told of one by one. */
  fresh: number;
}

export interface Hooks {
  /** Saves the copy, and the changes that `queued` joined the outbox and `settled` left it: those
   * the server confirmed or turned down. Every change that arrives settles, also one queued in
   * another tab. Resolves once written, true, or failed to be. */
  save(copy: Copy, queued: Pending[], settled: MutationId[]): Promise<boolean>;
  /** Whether the connection has caught up: else all that waits goes once it has. */
  online(): boolean;
  send(m: Mutation): void;
  /** Whether the files of the attachments `m` adds are on the server. */
  uploaded(m: Mutation): boolean;
  /** A change waits for its files to be uploaded; or, `missing`, the server has not got them after
   * all, to be uploaded again, `uploaded` saying no from now on until they are (docs/web.md#附件). */
  awaiting(m: Mutation, missing: boolean): void;
  /** The server turned down `m`. `unshared`: the name of a folder shared with the user that `m` changed something in,
   * and that no longer is, the reason then (docs/design/sharing.md). */
  rejected(m: Mutation, e: ErrorBody, unshared?: string): void;
  /** A change made here left the outbox without the server taking it: turned down, as heard here or in
   * another tab, or withdrawn here. */
  dropped(m: Mutation): void;
  /** Changes that arrived from elsewhere: other devices, or agents with a token. */
  arrived(entries: LogEntry[]): void;
  /** Changes of the outbox the server confirmed, once they have left the saved outbox too. */
  confirmed(ms: Mutation[]): void;
}

/** How many recent changes are kept for undo. */
const LOG_SIZE = 200;

/** Which operations come to the same made before a file is attached or after, as long as they name neither it nor the AI
 * job it is of; the others may reach its task, its folder or the change itself without a word of them. */
const APART: Record<Op["op"], boolean> = {
  "folder.create": true,
  "folder.update": false,
  "folder.delete": false,
  "task.create": true,
  "task.update": true,
  "task.drop": true,
  "task.delete": true,
  "tag.rename": true,
  "tag.delete": true,
  "completion.update": true,
  "completion.delete": true,
  "completion.restore": true,
  "completion.undo": false,
  "dep.add": true,
  "dep.remove": true,
  "attachment.add": true,
  "attachment.update": false,
  "attachment.save": false,
  "attachment.delete": false,
  "ai_job.create": true,
  "ai_job.retry": true,
  "ai_job.delete": true,
  "share.add": false,
  "share.remove": false,
  "share.role": false,
  "prefs.set": true,
  "device.set": true,
  "device.request": true,
  "device.alias": true,
  "device.note": true,
  "device.remove": true,
  "plugin.enable": true,
  "plugin.scope": true,
  "plugin.auto_update": true,
  "plugin.ai": true,
  "plugin.install": false,
  "plugin.rollback": false,
  "plugin.remove": false,
  "plugin.set": true,
  "plugin.patch": true,
  "plugin.badge": true,
  "plugin.mark": true,
  "plugin.card": true,
  "reminder.handle": true,
  "next.order": true,
  undo: false,
};

const hasFiles = (m: Mutation) => m.ops.some((op) => op.op === "attachment.add" || op.op === "attachment.save");

/** A change with files, for others to go before it: whether it does nothing but add them (`alone`), to a task or an AI job
 * made with it; the ids it makes things by; and the tasks and jobs the files are of, which are to be there still. */
interface WithFiles {
  alone: boolean;
  names: string[];
  owners: string[];
}

function withFiles(m: Mutation): WithFiles {
  const names: string[] = [m.id];
  const owners: string[] = [];
  let alone = true;
  for (const op of m.ops) {
    if (op.op === "attachment.add") {
      names.push(op.id);
      owners.push((op.task_id ?? op.job_id)!);
    } else if (op.op === "ai_job.create") names.push(op.id);
    else alone = false;
  }
  return { alone, names, owners };
}

/** Whether `m` may go before a change with files made before it: neither rests on the other. */
function passes(m: Mutation, { alone, names, owners }: WithFiles) {
  if (!alone || !m.ops.every((op) => APART[op.op])) return false;
  // Files go to a task still there, and stay in the order they were added to it.
  const after = m.ops.some((op) => (op.op === "task.delete" && owners.includes(op.id)) || (op.op === "attachment.add" && owners.includes((op.task_id ?? op.job_id)!)));
  const text = JSON.stringify(m.ops);
  return !after && !names.some((id) => text.includes(id));
}

/** `plugin` with the version before that the copy's `had`. */
const withPrevious = (plugin: Plugin, had: Plugin | undefined): Plugin =>
  plugin.package && had?.package?.previous ? { ...plugin, package: { ...plugin.package, previous: had.package.previous } } : plugin;

/** From how long on, in characters, what a plugin sets may go as what that changes. */
const PATCHED_FROM = 1000;

/** The keys of plugins' data `m` sets. */
const setBy = (m: Mutation) => m.ops.flatMap((op) => (op.op === "plugin.set" ? [dataKey(op.plugin, op.key)] : []));

/** What a change did, without what plugins set, as in the server's log: not where undoing puts that back (`putsBackKept`). */
const keysAlone = (effects: Effect[]): Effect[] =>
  effects.map((e) => {
    if (e.kind !== "plugin_data") return e;
    const alone = (d: PluginData | null) => d && { plugin: d.plugin, key: d.key, value: null, ...(d.rev && { rev: d.rev }) };
    return { ...e, before: alone(e.before), after: alone(e.after) };
  });

export class Store {
  private readonly base: Data;
  private seq: number;
  private outbox: Pending[];
  private readonly log: Map<MutationId, { effects: Effect[]; plugin: PluginId | null; hidden: number[] }>;
  /** Effects of the outbox changes, as last applied. */
  private local = new Map<MutationId, Effect[]>();
  /** Where in what each change made here by a plugin did what went on in plugins' hidden folders is. */
  private localHidden = new Map<MutationId, number[]>();
  /** Changes made here that are not saved yet, and so not sent. */
  private readonly saving = new Set<MutationId>();
  /** The changes made in runs of plugins' actions not settled yet, by run. */
  private readonly inRuns = new Map<RunId, MutationId[]>();
  /** Changes sent since the connection last caught up. */
  private released = new Set<MutationId>();
  /** The last save asked for: saves are written in turn, so this one is the last to be. */
  private lastSave = Promise.resolve(true);
  /** Changes made here that the server turned down, or this device withdrew. */
  private readonly turnedDown = new Set<MutationId>();
  /** Whether the server connected to takes patches (docs/design/plugins/data.md#只传改动), and the changes sent to it as such, or turned down
   * as of another value by then, to go as they are. */
  private patches = false;
  private patched = new Set<MutationId>();
  private readonly stale = new Set<MutationId>();
  /** The numbers the server gave changes of the outbox that are still to arrive. */
  private readonly acks = new Map<MutationId, number>();
  /** The folders others share with the user that each change of the outbox changed something in, with their names, as
   * of when it last applied here: once it can't, the folder may be gone from the copy, no longer shared with them. */
  private sources = new Map<MutationId, Map<FolderId, string>>();
  private view!: View;
  private data!: Data;
  private readonly listeners = new Set<() => void>();
  private readonly hearing = new Set<(entries: LogEntry[], before: Base, after: Base) => void>();
  private fresh = 0;

  constructor(
    /** Whose data this is. */
    private readonly me: string,
    saved: Saved,
    private readonly hooks: Hooks,
  ) {
    this.base = fromSnapshot(saved.base);
    this.seq = saved.seq;
    this.outbox = saved.outbox;
    this.log = new Map(saved.log.map(([id, effects, plugin, hidden]) => [id, { effects, plugin, hidden }]));
    this.recompute();
  }

  static empty(): Saved {
    return { seq: 0, base: emptySnapshot(), outbox: [], log: [] };
  }

  /** Calls `f` with the changes the server tells of, made here or anywhere else, once the copy has them, what went on
   * in plugins' hidden folders too, for each plugin to hear of what it reads of them; and with the server's data before
   * and after them, without this copy's changes still on their way. */
  hear = (f: (entries: LogEntry[], before: Base, after: Base) => void) => {
    this.hearing.add(f);
    return () => void this.hearing.delete(f);
  };

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getView = () => this.view;

  /** Whether the changes made so far are written on this device, once they are or writing them failed. */
  saved = () => this.lastSave;

  /** Where change `id`, made here, stands with the server. */
  standing(id: MutationId): "waiting" | "confirmed" | "turned down" {
    if (this.outbox.some((p) => p.mutation.id === id)) return "waiting";
    return this.turnedDown.has(id) ? "turned down" : "confirmed";
  }

  /** Moves the view on with the time, as what the board shows goes by it (`turned`). By all tasks, those of plugins'
   * hidden folders too, which plugins see the states of. */
  tick = () => {
    if (!turned(this.view.all.tasks, this.view.board.now, nowOf(new Date()))) return;
    this.recompute();
    for (const listener of this.listeners) listener();
  };

  /** The sequence number of the base: everything up to it is in. */
  get since() {
    return this.seq;
  }

  /** Changes saved and still waiting for the server that can go now, in the order they were made.
   * One with files, adding attachments or saving into one, goes once they are uploaded; those after it go meanwhile
   * up to the first that may rest on it, which goes once the server has it: should its files be missing there, it goes
   * again, still before that one (docs/web.md#附件). */
  get unconfirmed(): Mutation[] {
    return this.sendable().ready;
  }

  /** What can go now, and the change waiting for its files, if any. */
  private sendable(): { ready: Mutation[]; waiting?: Mutation } {
    const ready: Mutation[] = [];
    let waiting: Mutation | undefined;
    const before: WithFiles[] = [];
    for (const { mutation: m } of this.outbox) {
      if (this.saving.has(m.id)) continue;
      if (!before.every((files) => passes(m, files))) break;
      if (!hasFiles(m)) {
        ready.push(m);
        continue;
      }
      before.push(withFiles(m));
      if (this.hooks.uploaded(m)) ready.push(m);
      else waiting ??= m;
    }
    return { ready, waiting };
  }

  /** The connection has caught up, to a server that takes `patches` or not: everything still unconfirmed that can go goes again. */
  connected(patches = false) {
    this.patches = patches;
    this.released = new Set();
    this.patched = new Set();
    this.flush();
  }

  /** Sends what can go and has not been sent on this connection: after a change is saved, its files
   * uploaded, or one it waited for confirmed. */
  flush = () => {
    const { ready, waiting } = this.sendable();
    // The plugins' keys patches are on their way to. One may be turned down, another value being there by then, and go again, with those after
    // it, which are of what it makes. What sets such a key whole, or takes it away, waits for the answer: taken first, it would end up under it.
    const patching = new Set<string>();
    for (const m of this.hooks.online() ? ready : []) {
      const keys = setBy(m);
      if (!this.released.has(m.id)) {
        const to = this.patches ? this.asPatch(m) : m;
        if (to === m && keys.some((key) => patching.has(key))) continue;
        if (to !== m) this.patched.add(m.id);
        this.released.add(m.id);
        this.hooks.send(to);
      }
      if (this.patched.has(m.id)) for (const key of keys) patching.add(key);
    }
    if (waiting) this.hooks.awaiting(waiting, false);
  };

  /** Makes a change here at once and queues it for the server. Throws `Rejected` when it cannot
   * apply, in which case nothing is queued. `plugin` made it, should one have. Made in `run` of a plugin's action
   * for an agent, it is answered once this stands with the server (`settled`); the server hears of the run only
   * with `plugin`, to say whose run it was. */
  commit(ops: Op[], plugin?: PluginId, run?: RunId): { id: MutationId; effects: Effect[] } {
    const now = new Date();
    const made = { id: after(this.outbox), ops, ...(this.countsDays(ops) && nowOf(now)), ...(plugin && { plugin }), ...(plugin && run && { run }) };
    const pending = { mutation: made, at: now.getTime() };
    const cx = this.context(pending);
    const undid: MutationId[] = [];
    const lastDone = (t: Task, record: (c: Completion) => Completion | undefined) => {
      const id = cx.lastDone(t, record);
      if (id) undid.push(id);
      return id;
    };
    const effects = apply(copy(this.data), ops, { ...cx, lastDone });
    // What `completion.undo` takes back is settled as it is made, as `undo`: applied again after changes from
    // elsewhere, it would take back another time.
    let n = 0;
    made.ops = ops.map((op) => (op.op === "completion.undo" ? { op: "undo", mutation: undid[n++] } : op));
    // The server would drop the connection it comes on, and all after it wait for good.
    if (new TextEncoder().encode(JSON.stringify(made)).length > MAX_BYTES) throw new Rejected("invalid", tr("每次改动不能超过 8 MB，请分几次进行"));
    const over = this.doneOver(made);
    this.outbox = [...this.outbox.filter((p) => !over.includes(p.mutation.id)), pending];
    // Sent once saved: a tab that hears of it from the server takes it out of the saved outbox,
    // which only works if it is there by then.
    const { id } = pending.mutation;
    this.saving.add(id);
    void this.changed([pending], over).then(() => {
      this.saving.delete(id);
      this.flush();
    });
    if (run) this.inRuns.set(run, [...(this.inRuns.get(run) ?? []), id]);
    return { id, effects };
  }

  /** The changes not sent yet that `made` does over: a plugin setting the key it sets, which alone goes. Made offline, each
   * would wait with its whole value, and be made again with every change here. Back to what else was done to its data since: that may
   * need the room an earlier one of the key made. */
  private doneOver(made: Mutation): MutationId[] {
    const sole = ({ ops, run }: Mutation) => (ops.length === 1 && ops[0].op === "plugin.set" && !run ? ops[0] : undefined);
    const set = sole(made);
    if (!set) return [];
    const over: MutationId[] = [];
    for (let i = this.outbox.length - 1; i >= 0; i--) {
      const m = this.outbox[i].mutation;
      if (this.released.has(m.id)) break;
      const was = sole(m);
      if (was && was.plugin === set.plugin && was.key === set.key && was.generation === set.generation) over.push(m.id);
      else if (m.ops.some((o) => o.op.startsWith("plugin.") || o.op === "undo")) break;
    }
    return over;
  }

  /** Once the changes made here in run `run` stand with the server: whether it took them all. */
  settled(run: RunId): Promise<boolean> {
    const made = this.inRuns.get(run) ?? [];
    this.inRuns.delete(run);
    return new Promise((resolve) => {
      const check = () => {
        const stand = made.map((id) => this.standing(id));
        if (stand.includes("waiting")) return;
        off();
        resolve(!stand.includes("turned down"));
      };
      const off = this.subscribe(check);
      check();
    });
  }

  /** Takes in changes made on this device without the page, by the Android widget and reminders, or by
   * another tab that closed, that the server may not have yet: they join the outbox in the order made,
   * as if made here, and are sent once saved (docs/android.md#原生发出的改动). One the copy has
   * already, or knows was turned down, is left out; one sent twice the server takes once. */
  adopt(mutations: Mutation[]) {
    const fresh = mutations
      .filter((m) => !this.log.has(m.id) && !this.turnedDown.has(m.id) && !this.outbox.some((p) => p.mutation.id === m.id))
      .map((mutation) => ({ mutation, at: madeAt(mutation.id) }));
    if (!fresh.length) return;
    this.outbox = [...this.outbox, ...fresh].sort((a, b) => cmp(a.mutation.id, b.mutation.id));
    for (const p of fresh) this.saving.add(p.mutation.id);
    void this.changed(fresh).then(() => {
      for (const p of fresh) this.saving.delete(p.mutation.id);
      this.flush();
    });
  }

  /** The change this copy knows of whose undoing, by `plugin` or the user, takes back the last time task `t` was
   * done (`lastDone`), of those before `before`, applied again after the changes the server took first; its records
   * as `record` has them. */
  lastDone(
    t: Task,
    before?: MutationId,
    plugin?: PluginId,
    record = (c: Completion) => this.data.completions.get(completionKey(c)),
  ): MutationId | undefined {
    const pending = this.outbox.map((p) => p.mutation.id);
    const at = before === undefined ? -1 : pending.indexOf(before);
    // A change stuck in the outbox has no effects here yet.
    const ids = [...this.log.keys(), ...(at < 0 ? pending : pending.slice(0, at))];
    // As undoing leaves them.
    const unseen = (id: MutationId) => {
      const by = this.pluginOf(id);
      return by && by.plugin !== plugin ? by.hidden : [];
    };
    return lastDone(ids.map((id) => [id, this.effectsOf(id) ?? []]), t, unseen, record);
  }

  /** The record undoing `lastDone`'s change takes back, as the change left it: the one it made as it counted the
   * time done, not one it only changed or took out. */
  lastDoneRecord(t: Task): Completion | undefined {
    const id = this.lastDone(t);
    const effects = id === undefined ? [] : (this.effectsOf(id) ?? []);
    // Made after the task is counted done, here as on the server.
    const counted = effects.findLastIndex((e) => e.kind === "task" && e.before && e.after?.id === t.id && (e.after.completions?.count ?? 0) > (e.before.completions?.count ?? 0));
    const made = effects.slice(counted + 1).flatMap((e) => (e.kind === "completion" && !e.before && e.after?.task_id === t.id ? [completionKey(e.after)] : []))[0];
    return effects.flatMap((e) => (e.kind === "completion" && completionKey((e.before ?? e.after)!) === made ? [e.after] : [])).at(-1) ?? undefined;
  }

  /** The change still to be confirmed that made attachment `id` as it is, adding it, bringing it back or
   * giving it another file, if any: the server has it so once it has that change. */
  madeBy(id: AttachmentId): MutationId | undefined {
    return this.outbox
      .map((p) => p.mutation.id)
      .findLast((m) => this.local.get(m)?.some((e) => e.kind === "attachment" && e.after?.id === id && e.before?.file !== e.after.file));
  }

  /** What a change did, as far as this copy knows. */
  effectsOf = (id: MutationId): Effect[] | undefined => this.log.get(id)?.effects ?? this.local.get(id);

  /** The plugin that made a change, if one did, as far as this copy knows, and what of it went on in hidden folders. */
  private pluginOf = (id: MutationId): { plugin: PluginId; hidden: number[] } | null => {
    const logged = this.log.get(id);
    if (logged) return logged.plugin === null ? null : { plugin: logged.plugin, hidden: logged.hidden };
    const plugin = this.outbox.find((p) => p.mutation.id === id)?.mutation.plugin;
    return plugin ? { plugin, hidden: this.localHidden.get(id) ?? [] } : null;
  };

  /** Changes from the server, in order, up to `seq`, and on connecting the account's settings, devices
   * and plugins as of it, those without the versions before from a server that takes `patches`. Whether they are
   * taken: not where one says what it changed of another value than is here. */
  receive(entries: LogEntry[], seq: number, { prefs, devices, plugins, patches }: { prefs?: Prefs; devices?: Device[]; plugins?: Plugin[]; patches?: boolean } = {}): boolean {
    if (!fits(this.base, entries.flatMap((e) => e.effects))) return false;
    const mine = new Set(this.outbox.map((p) => p.mutation.id));
    const arrived = new Set(entries.map((e) => e.id));
    // Told of before: made again on what other devices changed (docs/local/drive.md#先存本机).
    const again = new Set(entries.filter((e) => this.log.has(e.id)).map((e) => e.id));
    const before = toSnapshot(this.base);
    for (const e of entries) {
      replay(this.base, whole(this.base, e.effects));
      this.remember(e.id, putsBackKept(!!e.plugin && !!e.actor, e.effects) ? e.effects : keysAlone(e.effects), e.plugin, e.hidden ?? []);
    }
    if (prefs) this.base.prefs = prefs;
    if (devices) this.base.devices = new Map(devices.map((d) => [d.id, d]));
    if (plugins) this.base.plugins = new Map(plugins.map((p) => [p.id, patches ? withPrevious(p, this.base.plugins.get(p.id)) : p]));
    this.seq = seq;
    const confirmed = this.outbox.filter((p) => arrived.has(p.mutation.id)).map((p) => p.mutation);
    // The server had one, and has it no more: it came to nothing since, which the server tells of itself
    // (docs/local/drive.md#没能保留的改动).
    const gone = this.outbox.filter(({ mutation: { id } }) => !arrived.has(id) && (this.acks.get(id) ?? Infinity) <= seq).map((p) => p.mutation);
    const settled = new Set([...arrived, ...gone.map((m) => m.id)]);
    this.outbox = this.outbox.filter((p) => !settled.has(p.mutation.id));
    for (const id of settled) this.acks.delete(id);
    void this.changed([], [...settled]).then(() => {
      if (confirmed.length) this.hooks.confirmed(confirmed);
    });
    for (const m of gone) this.hooks.dropped(m);
    // The user told without what went on in plugins' hidden folders, and not at all of what went on only there.
    const shown = entries.flatMap(({ hidden = [], ...e }) =>
      hidden.length && hidden.length === e.effects.length ? [] : [{ ...e, effects: e.effects.filter((_, i) => !hidden.includes(i)) }],
    );
    const others = shown.filter((e) => !mine.has(e.id) && !again.has(e.id));
    if (others.length) this.hooks.arrived(others);
    if (entries.length) for (const f of this.hearing) f(entries, before, toSnapshot(this.base));
    this.flush();
    return true;
  }

  /** `m` as it goes to a server that takes patches: what a plugin sets a key to as what that changes, where that is little. */
  private asPatch(m: Mutation): Mutation {
    const [op] = m.ops;
    if (m.ops.length !== 1 || op.op !== "plugin.set" || this.stale.has(m.id)) return m;
    const was = this.local.get(m.id)?.find((e) => e.kind === "plugin_data")?.before;
    const long = JSON.stringify(op.value).length;
    if (!was?.rev || long < PATCHED_FROM) return m;
    const { value, ...of } = op;
    const patch = diff(was.value, value);
    return JSON.stringify(patch).length * 2 < long ? { ...m, ops: [{ ...of, op: "plugin.patch", rev: was.rev, patch }] } : m;
  }

  /** The server has a change, as of `seq`. Usually the change itself arrives next as `changes`,
   * which moves it into the base. But a base that already includes `seq` (downloaded afresh, or
   * merged from another tab's copy) has it already, and it won't arrive again: drop it here. */
  acked(id: MutationId, seq: number) {
    const pending = this.outbox.find((p) => p.mutation.id === id);
    if (!pending) return;
    if (seq > this.seq) return void this.acks.set(id, seq);
    this.outbox = this.outbox.filter((p) => p !== pending);
    void this.changed([], [id]).then(() => this.hooks.confirmed([pending.mutation]));
    this.flush();
  }

  /** The server turned a change down: drop it, which takes its effect out of the view. One whose
   * attachments' files it is missing stays, to go again once they are uploaded again. */
  reject(id: MutationId, error: ErrorBody) {
    const pending = this.outbox.find((p) => p.mutation.id === id);
    if (!pending) return;
    if (error.code === "file_missing") {
      this.released.delete(id);
      this.hooks.awaiting(pending.mutation, true);
      return;
    }
    if (error.code === "stale") {
      // Set elsewhere meanwhile: again, whole.
      this.stale.add(id);
      this.patched.delete(id);
      this.released.delete(id);
      return this.flush();
    }
    const unshared = [...(this.sources.get(id) ?? [])].find(([f]) => !this.base.shares.has(f))?.[1];
    this.outbox = this.outbox.filter((p) => p !== pending);
    this.turnedDown.add(id);
    void this.changed([], [id]);
    this.hooks.dropped(pending.mutation);
    this.hooks.rejected(pending.mutation, error, unshared);
    this.flush();
  }

  /** Another tab heard the server turn a change down, or this device withdrew it: drop it here too,
   * without telling again. Resolves once that is saved. */
  drop(id: MutationId): Promise<boolean> {
    // Also one not here: another tab may hand it over yet.
    this.turnedDown.add(id);
    const pending = this.outbox.find((p) => p.mutation.id === id);
    if (!pending) return Promise.resolve(true);
    this.outbox = this.outbox.filter((p) => p !== pending);
    const saved = this.changed([], [id]);
    this.hooks.dropped(pending.mutation);
    this.flush();
    return saved;
  }

  /** The outbox's changes, in order: those adding attachments are what the files to upload are for. */
  get queued(): Mutation[] {
    return this.outbox.map((p) => p.mutation);
  }

  /** A fresh copy of everything from the server; changes not yet confirmed stay queued. */
  resync({ seq, base }: Omit<Copy, "log">) {
    Object.assign(this.base, fromSnapshot(base));
    this.seq = seq;
    this.log.clear();
    // Those of the outbox it has are not told apart: each is sent again, and answered as it stands.
    this.acks.clear();
    this.fresh++;
    void this.changed();
  }

  private context(p: Pending) {
    return { id: p.mutation.id, me: this.me, plugin: p.mutation.plugin, now: p.at, local: localOf(p.mutation, p.at), effectsOf: this.effectsOf, effectsAfter: this.effectsAfter, pluginOf: this.pluginOf,
      lastDone: (t: Task, record: (c: Completion) => Completion | undefined) => this.lastDone(t, p.mutation.id, p.mutation.plugin, record) };
  }

  /** Whether a change is to say the day and time it is made: where a due date may count from them
   * (docs/design/dates.md#前置完成后的截止), or a completion record's new day must not be after it. Not
   * otherwise, as a server older than that turns down every change that does. */
  private countsDays(ops: Op[]): boolean {
    return (
      ops.some((op) => op.op === "completion.update" || ((op.op === "task.create" || op.op === "task.update") && op.due_after)) ||
      [...this.data.tasks.values()].some((t) => t.due_after)
    );
  }

  /** What the changes after `id` did: those confirmed, then those made here and applied so far. */
  private effectsAfter = (id: MutationId): Effect[][] => {
    const known = [...[...this.log].map(([id, { effects }]): [MutationId, Effect[]] => [id, effects]), ...this.local];
    return known.slice(known.findIndex(([k]) => k === id) + 1).map(([, effects]) => effects);
  };

  private remember(id: MutationId, effects: Effect[], plugin: PluginId | null, hidden: number[]) {
    this.log.delete(id);
    this.log.set(id, { effects, plugin, hidden });
    if (this.log.size > LOG_SIZE) this.log.delete(this.log.keys().next().value!);
  }

  private changed(queued: Pending[] = [], settled: MutationId[] = []): Promise<boolean> {
    this.recompute();
    const saved = (this.lastSave = this.hooks.save({ seq: this.seq, base: toSnapshot(this.base), log: [...this.log].map(([id, { effects, plugin, hidden }]) => [id, effects, plugin, hidden]) }, queued, settled));
    for (const listener of this.listeners) listener();
    return saved;
  }

  private recompute() {
    const d = copy(this.base);
    const stuck = new Set<MutationId>();
    const sources = new Map<MutationId, Map<FolderId, string>>();
    // Of what changes made or moved here, where it came from, for those after that change it again: the server has
    // nothing of it to tell by.
    const from = new Map<string, Map<FolderId, string>>();
    this.local = new Map();
    this.localHidden = new Map();
    for (const p of this.outbox) {
      const { id } = p.mutation;
      try {
        const effects = apply(d, p.mutation.ops, this.context(p));
        this.local.set(id, effects);
        const shared = sharedIn(this.base, d, effects, this.me);
        const parts = effects.map(about);
        for (const thing of parts.flatMap(([changed, refs]) => [...changed, ...refs])) for (const [f, name] of from.get(thing) ?? []) shared.set(f, name);
        for (const thing of parts.flatMap(([changed]) => changed)) from.set(thing, shared);
        sources.set(id, shared);
        if (p.mutation.plugin) this.localHidden.set(id, hiddenIn(d, effects));
      } catch (e) {
        if (!(e instanceof Rejected)) throw e;
        stuck.add(id);
        const was = this.sources.get(id);
        if (was) sources.set(id, was);
      }
    }
    this.sources = sources;
    this.data = d;
    const all = toSnapshot(d);
    this.view = { board: new Board(shown(all), nowOf(new Date()), this.me), all, stuck, pending: this.outbox.length, fresh: this.fresh };
  }
}

/** The folders others share with `me` that `effects`, just applied to `d` on top of `base`, changed something in, with
 * their names: where either has it, for a task moved here before is still where it was with the server. */
function sharedIn(base: Data, d: Data, effects: Effect[], me: string): Map<FolderId, string> {
  // What the effects deleted, which `d` no longer has.
  const folders = new Map(effects.flatMap((e) => (e.kind === "folder" && e.before ? [[e.before.id, e.before]] : [])));
  const tasks = new Map(effects.flatMap((e) => (e.kind === "task" && e.before ? [[e.before.id, e.before]] : [])));
  const shared = new Map<FolderId, string>();
  for (const data of [base, d]) {
    const ofTask = (id: TaskId) => (data.tasks.get(id) ?? tasks.get(id))?.folder_id ?? null;
    const ofJob = (id: AiJobId) => data.ai_jobs.get(id)?.folder_id ?? null;
    const places = effects.flatMap((e): (FolderId | null)[] => {
      switch (e.kind) {
        case "folder":
          return [e.before?.id ?? null, e.after?.id ?? null];
        case "task":
          return [ofTask((e.after ?? e.before)!.id), e.before?.folder_id ?? null, e.after?.folder_id ?? null];
        case "ai_job":
          return [e.before?.folder_id ?? null, e.after?.folder_id ?? null];
        case "dependency": {
          const link = (e.before ?? e.after)!;
          return [ofTask(link.before), ofTask(link.after)];
        }
        case "completion":
          return [ofTask((e.before ?? e.after)!.task_id)];
        case "attachment":
          return [e.before, e.after].map((a) => (a?.task_id ? ofTask(a.task_id) : a?.job_id ? ofJob(a.job_id) : null));
        case "plugin_badge":
          return [ofTask((e.after ?? e.before)!.task)];
        default:
          return [];
      }
    });
    // Not with the server yet, a folder made here is only in `d`.
    const folder = (id: FolderId | null) => (id === null ? undefined : (data.folders.get(id) ?? folders.get(id)));
    for (const place of places) {
      for (let f = folder(place); f; f = folder(f.parent_id)) {
        const share = data.shares.get(f.id);
        if (!share) continue;
        if (share.owner !== me) shared.set(f.id, f.name);
        break;
      }
    }
  }
  return shared;
}

/** What effect `e` changed, by id: a task, folder, attachment or AI job; and what it refers to: the folder that is in,
 * the task or job an attachment is on, the tasks of a dependency, a completion or a badge. */
function about(e: Effect): [string[], string[]] {
  const ids = (...of: (string | null | undefined)[]) => of.filter((id): id is string => !!id);
  switch (e.kind) {
    case "folder":
      return [ids((e.after ?? e.before)!.id), ids(e.before?.parent_id, e.after?.parent_id)];
    case "task":
    case "ai_job":
      return [ids((e.after ?? e.before)!.id), ids(e.before?.folder_id, e.after?.folder_id)];
    case "attachment":
      return [ids((e.after ?? e.before)!.id), ids(e.before?.task_id, e.before?.job_id, e.after?.task_id, e.after?.job_id)];
    case "dependency": {
      const link = (e.before ?? e.after)!;
      return [[], [link.before, link.after]];
    }
    case "completion":
      return [[], [(e.before ?? e.after)!.task_id]];
    case "plugin_badge":
      return [[], [(e.after ?? e.before)!.task]];
    default:
      return [[], []];
  }
}

/** When a change was made: a UUIDv7 starts with the time in milliseconds. */
const madeAt = (id: MutationId) => parseInt(id.slice(0, 8) + id.slice(9, 13), 16);

/** An id for a change made after those `queued`, which the page reads in id order when it opens
 * again: kept past the last change's time, in case the clock has gone back since, as it may have
 * when the page opened. */
function after(queued: Pending[]): MutationId {
  const last = queued.at(-1)?.mutation.id;
  return uuidv7({ msecs: Math.max(Date.now(), last ? madeAt(last) + 1 : 0) });
}
