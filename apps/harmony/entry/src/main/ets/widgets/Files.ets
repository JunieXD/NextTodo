import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { fileIo as fs } from '@kit.CoreFileKit';

/** Which process runs this: the app's, the widgets' extension's (docs/harmonyos.md#实现), or the one that refreshes the reminders
 * (docs/harmonyos.md#在后台取最新的). Each writes its own files only, but for the reminders'. */
export type Owner = 'app' | 'card' | 'refresh';

/** What the widgets keep, the files of `widgets/` in the app's files, shared by the app's process and the
 * extensions', which nothing else connects. */
export class Files {
  static context: common.Context;
  static owner: Owner;

  /** Set up for the process: its context, and whose files it writes. */
  static use(context: common.Context, owner: Owner): void {
    Files.context = context;
    Files.owner = owner;
  }

  static dir(): string {
    return `${Files.context.filesDir}/widgets`;
  }
}

const path = (name: string): string => `${Files.dir()}/${name}.json`;

/** The file `name` as it was last written whole, if there is one: as JSON, and read. */
export const readText = (name: string): string | undefined => fs.accessSync(path(name)) ? fs.readTextSync(path(name)) : undefined;

export function read<T>(name: string): T | undefined {
  const text = readText(name);
  return text === undefined ? undefined : JSON.parse(text) as T;
}

/** The directory, made the first time. */
function made(): string {
  if (!fs.accessSync(Files.dir())) {
    fs.mkdirSync(Files.dir());
  }
  return Files.dir();
}

/** Writes the file `name`: first apart, then in its place, so that the other process reads it whole. */
export function write(name: string, value: Object): void {
  const temp = `${made()}/${name}.${Files.owner}.tmp`;
  const file = fs.openSync(temp, fs.OpenMode.CREATE | fs.OpenMode.WRITE_ONLY | fs.OpenMode.TRUNC);
  try {
    fs.writeSync(file.fd, JSON.stringify(value));
  } finally {
    fs.closeSync(file);
  }
  fs.renameSync(temp, path(name));
}

/** The last thing done `alone` in this process. */
let last: Promise<void> = Promise.resolve();

/** Does `f` with what goes by `name`, which several of the app's processes read and write, to itself: after all begun before, in this
 * process and in the others. */
export function alone<T>(name: string, f: () => Promise<T>): Promise<T> {
  const done = last.then(async () => {
    const file = fs.openSync(`${made()}/${name}.lock`, fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE);
    try {
      await file.lock(true);
      return await f();
    } finally {
      // Which unlocks it, as the process ending does.
      fs.closeSync(file);
    }
  });
  last = done.then((): void => undefined, (): void => undefined);
  return done;
}

/** The picture `name` (`Pictured`), a PNG. */
export const picture = (name: string): string => `${Files.dir()}/${name}.png`;

/** Writes the picture `name`, `png` in base64: under a name of its own each time, which no other process reads yet. */
export function writePicture(name: string, png: string): void {
  made();
  const file = fs.openSync(picture(name), fs.OpenMode.CREATE | fs.OpenMode.WRITE_ONLY | fs.OpenMode.TRUNC);
  try {
    fs.writeSync(file.fd, new util.Base64Helper().decodeSync(png).buffer);
  } finally {
    fs.closeSync(file);
  }
}

/** Takes away the pictures but those `kept`. */
export function removePictures(kept: string[]): void {
  (fs.accessSync(Files.dir()) ? fs.listFileSync(Files.dir()) : []).filter((f) => f.endsWith('.png') && !kept.includes(f.slice(0, -'.png'.length)))
    .forEach((f) => fs.unlinkSync(`${Files.dir()}/${f}`));
}

export function remove(name: string): void {
  if (fs.accessSync(path(name))) {
    fs.unlinkSync(path(name));
  }
}

/** The names of the files starting with `prefix`, without it. */
export function named(prefix: string): string[] {
  if (!fs.accessSync(Files.dir())) {
    return [];
  }
  return fs.listFileSync(Files.dir()).filter((f) => f.startsWith(prefix) && f.endsWith('.json'))
    .map((f) => f.slice(prefix.length, -'.json'.length));
}
