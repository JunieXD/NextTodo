// Folders' files given to the page from outside it: opened with the app, dropped in, pasted or shared with it, or picked
// (docs/design/folder-file.md#直接打开文件). They wait here for the page to ask whether to import each, signed in and unlocked, and the
// user to answer.

import { useSyncExternalStore } from "react";

export interface Offered {
  /** What the file is called; nothing where it can't be read. */
  name: string;
  /** What is in it. */
  read(): Promise<Blob>;
  /** The user has answered, and it is imported where they want it; or has heard that it can't be. */
  over?(): void;
}

let waiting: Offered[] = [];
/** The first is being imported. Here, not in the page's parts, which come and go as it is locked. */
let importing = false;
const listeners = new Set<() => void>();

const tell = () => listeners.forEach((f) => f());

export function offerFolder(file: Offered) {
  waiting = [...waiting, file];
  tell();
}

/** There is nothing more to ask about `file`. */
export function over(file: Offered) {
  waiting = waiting.filter((f) => f !== file);
  tell();
  file.over?.();
}

/** The user has `file`, the first, imported, as `add` does: where that says it was cut short, false, it is asked about again. The next only
 * once it is over: it may go by the same name, and what is said of the one isn't to be lost behind what is said of the other. */
export async function take(file: Offered, add: () => Promise<boolean>) {
  importing = true;
  tell();
  const done = await add().finally(() => (importing = false));
  if (done) over(file);
  else tell();
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

/** The one to ask about, if any. */
export const firstOffered = (): Offered | undefined => (importing ? undefined : waiting[0]);
export const useOffered = () => useSyncExternalStore(subscribe, firstOffered);
