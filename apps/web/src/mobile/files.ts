import type { Attachment } from "../api/types/Attachment";
import { NextTodo } from "../native";

/** How much of a file goes over the bridge at a time. */
const PIECE = 512 * 1024;

export const base64 = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",", 2)[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(b);
  });

/** Files handed to the app go one at a time: two of the same, opened twice say, would be written
 * together. */
let handing = Promise.resolve();

/** Offers `file`, what `as` says it is, to other apps in the system's sheet; not once `signal` is aborted while it is written. */
export async function shareFile(as: Pick<Attachment, "id" | "name" | "type">, file: Blob, signal: AbortSignal): Promise<void> {
  await writeAttachment(as, file);
  if (signal.aborted) throw signal.reason;
  await NextTodo.share({ files: [as] });
}

/** Hands attachment `a`'s file to the app, a piece at a time, to open, save or share. */
export function writeAttachment(a: Pick<Attachment, "id" | "name">, file: Blob): Promise<void> {
  const done = handing.then(async () => {
    for (let at = 0; at === 0 || at < file.size; at += PIECE) {
      const data = await base64(file.slice(at, at + PIECE));
      await NextTodo.writeAttachment({ id: a.id, name: a.name, data, first: at === 0, last: at + PIECE >= file.size });
    }
  });
  // eslint-disable-next-line no-restricted-syntax -- the caller hears of the failure from `done`; the next goes on
  handing = done.catch(() => {});
  return done;
}
