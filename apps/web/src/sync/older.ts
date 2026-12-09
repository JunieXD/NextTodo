// Data from before a field was added, as it is now: an older server's, which an app newer than it gets
// (docs/design/updates.md), and a copy an earlier version saved.

import type { Attachment } from "../api/types/Attachment";
import type { Effect } from "../api/types/Effect";
import type { Share } from "../api/types/Share";

/** A share from before members could only view: none could. */
export type OlderShare = Omit<Share, "viewers"> & Partial<Pick<Share, "viewers">>;

export const share = (s: OlderShare): Share => ({ ...s, viewers: s.viewers ?? [] });

/** An attachment from before one could be saved back from a computer: it has the file it was added with. */
export type OlderAttachment = Omit<Attachment, "file"> & Partial<Pick<Attachment, "file">>;

export const attachment = (a: OlderAttachment): Attachment => ({ ...a, file: a.file ?? a.id });

/** Changes as an older server sends them. */
export const effects = (list: Effect[]): Effect[] =>
  list.map((e) =>
    e.kind === "share"
      ? { ...e, before: e.before && share(e.before), after: e.after && share(e.after) }
      : e.kind === "attachment"
        ? { ...e, before: e.before && attachment(e.before), after: e.after && attachment(e.after) }
        : e,
  );
