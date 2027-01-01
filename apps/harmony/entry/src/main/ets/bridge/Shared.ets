import { Want } from '@kit.AbilityKit';
import { uniformTypeDescriptor } from '@kit.ArkData';
import { BusinessError } from '@kit.BasicServicesKit';
import { fileIo as fs } from '@kit.CoreFileKit';
import { systemShare } from '@kit.ShareKit';
import { Shell } from '../shell/Shell';
import { Args } from './Plugin';
import { words } from './Words';
import { failed } from '../widgets/RunLog';

/** Another app's share (docs/harmonyos.md#分享到-nexttodo), until the page takes it. */
let waiting: Promise<systemShare.SharedRecord[]> | undefined;

/** Keeps what another app shares by `want` for the page to take: the link the page is opened at for it. A folder's file, where that is
 * all, is not to be attached but imported (docs/harmonyos.md#打开导出的文件夹): the page is opened at it instead. */
export async function keepShared(want: Want): Promise<string> {
  waiting = systemShare.getSharedData(want).then((data: systemShare.SharedData) => data.getRecords());
  try {
    const records = await waiting;
    const uri = records.length === 1 ? records[0].uri : undefined;
    if (uri !== undefined && nameOf(uri).toLowerCase().endsWith('.nexttodo')) {
      waiting = undefined;
      return uri;
    }
  } catch (e) {
    // The page hears of it as it takes them.
  }
  return 'nexttodo://shared';
}

class SharedFile {
  path?: string;
  name?: string;
  type?: string;
  tooLarge?: boolean;
  error?: string;
}

class Taken {
  text?: string;
  files?: SharedFile[];
}

/** In the cache, the files shared, copied to be read by the page, each in a directory of its own: two
 * may have the same name. */
const sharedFiles = (): string => `${Shell.context.cacheDir}/shared`;

/** What another app shared, as `takeShared` in `apps/web/src/mobile.ts` has it: the text, and the files
 * copied, but for those larger than `max` allows, unless of the type `shrunk`; nothing else, or once taken. */
export async function takeShared(args: Args): Promise<Taken> {
  const shares = waiting;
  waiting = undefined;
  if (shares === undefined) {
    return new Taken();
  }
  const records = await shares;
  const text: string[] = [];
  for (const r of records.filter((r) => r.uri === undefined)) {
    for (const t of [r.title, r.content]) {
      const trimmed = t?.trim() ?? '';
      if (trimmed !== '' && !text.includes(trimmed)) {
        text.push(trimmed);
      }
    }
  }
  if (fs.accessSync(sharedFiles())) {
    fs.rmdirSync(sharedFiles());
  }
  const files: SharedFile[] = [];
  const shared = records.filter((r) => r.uri !== undefined);
  for (let i = 0; i < shared.length; i++) {
    // Another app's file, gone or not to be read: the rest, and the text, still come.
    try {
      files.push(await copy(shared[i].uri as string, shared[i].utd, `${sharedFiles()}/${i}`, args['max'] as number, args['shrunk'] as string | undefined));
    } catch (e) {
      failed('a file shared not read', e as Error);
      const say = words();
      const error = new SharedFile();
      error.error = say.getStringSync($r('app.string.failed_retry').id, say.getStringSync($r('app.string.reading_shared_file').id, i + 1));
      files.push(error);
    }
  }
  const taken = new Taken();
  taken.text = text.join('\n');
  taken.files = files;
  return taken;
}

class OpenedFile {
  path: string;
  name: string;

  constructor(path: string, name: string) {
    this.path = path;
    this.name = name;
  }
}

/** The folder's file at `url` the app was opened with (docs/harmonyos.md#打开导出的文件夹), copied into the cache for the page to fetch,
 * and what it is called. */
export async function openedFile(args: Args): Promise<OpenedFile> {
  const uri = args['url'] as string;
  // The page has fetched the one before.
  const path = `${Shell.context.cacheDir}/opened.nexttodo`;
  const from = fs.openSync(uri, fs.OpenMode.READ_ONLY);
  try {
    await fs.copyFile(from.fd, path);
  } finally {
    fs.closeSync(from);
  }
  return new OpenedFile(path, nameOf(uri));
}

/** What the file at `uri` is called. */
const nameOf = (uri: string): string => decodeURIComponent(uri.substring(uri.lastIndexOf('/') + 1));

/** Copies the file at `uri` into `dir`, up to `max` bytes unless it is of the type `shrunk`. */
async function copy(uri: string, utd: string, dir: string, max: number, shrunk?: string): Promise<SharedFile> {
  const name = nameOf(uri);
  const type = uniformTypeDescriptor.getTypeDescriptor(utd)?.mimeTypes[0] ?? '';
  const file = new SharedFile();
  file.name = name;
  const from = fs.openSync(uri, fs.OpenMode.READ_ONLY);
  try {
    if (type !== shrunk && fs.statSync(from.fd).size > max) {
      file.tooLarge = true;
      return file;
    }
    fs.mkdirSync(dir, true);
    file.path = `${dir}/${name}`;
    await fs.copyFile(from.fd, file.path);
  } finally {
    fs.closeSync(from);
  }
  file.type = type;
  return file;
}
