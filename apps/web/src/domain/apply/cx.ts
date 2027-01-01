// What a change is made with, and what turning it down throws.

import type { Completion } from "../../api/types/Completion";
import type { Dependency } from "../../api/types/Dependency";
import type { Effect } from "../../api/types/Effect";
import type { FolderId } from "../../api/types/FolderId";
import type { MutationId } from "../../api/types/MutationId";
import type { Op } from "../../api/types/Op";
import type { PluginId } from "../../api/types/PluginId";
import type { Task } from "../../api/types/Task";
import { UserError } from "../../i18n";
import type { Now } from "../board";
import { type Data, set } from "../data";

/** Why the server would turn the operations down, in its words. */
export class Rejected extends UserError {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface Context {
  /** The change's id, unless it is only tried. */
  id?: MutationId;
  /** The user making the change. */
  me: string;
  /** The plugin making it, which may change its own folders (docs/design/plugins/folders.md). */
  plugin?: PluginId;
  now: number;
  /** The day and time on the device that made it. */
  local: Now;
  /** What an earlier mutation changed, for undoing it; `undefined` when this copy does not know. */
  effectsOf(id: MutationId): Effect[] | undefined;
  /** What the changes after mutation `id`, up to the one being made, did, as far as this copy knows. */
  effectsAfter(id: MutationId): Effect[][];
  /** The plugin that made mutation `id`, if one did, as far as this copy knows, and where in what it did what
   * went on in plugins' hidden folders is, as `hiddenIn` had it then. */
  pluginOf(id: MutationId): { plugin: PluginId; hidden: number[] } | null;
  /** Of the changes before this one, the one to undo to take back the last time `t` was done (`lastDone`), its
   * records as `record` has them now. */
  lastDone(t: Task, record: (c: Completion) => Completion | undefined): MutationId | undefined;
}

/** The change of an `op` of a kind. */
export type OpOf<K extends Op["op"]> = Extract<Op, { op: K }>;

/** A change being made. */
export interface Cx extends Context {
  readonly d: Data;
  readonly effects: Effect[];
  /** Writing what the rules give, which plugins' folders bar to no one (docs/design/plugins/folders.md). */
  unbarred: boolean;
  /** While undoing a plugin's action, what it keeps is undone too, which stays otherwise (docs/design/history.md). */
  keptToo: boolean;
  /** How many tasks the change makes in each folder with no place given. */
  readonly unplaced: Map<FolderId | null, number>;
  /** Where those go before the others, the keys left for them once the first is made. */
  readonly tops: Map<FolderId | null, string[]>;
  /** The dependencies cut as one of their tasks moved to another place. */
  cut: Dependency[];
}

export function push(cx: Cx, e: Effect) {
  cx.effects.push(e);
  set(cx.d, e, "after");
}
