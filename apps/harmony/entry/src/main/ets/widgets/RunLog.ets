import { bundleManager, common } from '@kit.AbilityKit';
import { BusinessError, deviceInfo, systemDateTime } from '@kit.BasicServicesKit';
import { fileIo as fs } from '@kit.CoreFileKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { Files } from './Files';

/** The app's log (docs/harmonyos.md#运行日志), in files besides hilog, for a user to send along when something went wrong: hilog is
 * out of their reach. It tells what the device is and what went on, but never what the user wrote nor who they are: it has words
 * of the app's own, numbers and the system's names and versions; of a failure its code and where, not its message, which may have
 * a title or an address in it. The app's process and its extensions write one each; local mode's server one more
 * (`crates/harmony`). */

/** A file goes aside at this, in place of the one before, as the computer's does (crates/server/src/log_file.rs). */
const MAX = 2 * 1024 * 1024;

const dir = (): string => `${Files.context.filesDir}/log`;

/** Where local mode's server writes its own. */
export const serverLog = (): string => `${dir()}/server.log`;

/** The files of the log, oldest first of each, by whose they are. */
const NAMES = ['nexttodo', 'cards', 'refresh', 'server'].flatMap((of) => [`${of}.1.log`, `${of}.log`]);

export function log(text: string): void {
  hilog.info(0, 'NextTodo', '%{public}s', text);
  keep(text);
}

/** `what` failed with `e`, whose message goes to hilog alone. */
export function failed(what: string, e: Error): void {
  const code = (e as BusinessError).code;
  hilog.warn(0, 'NextTodo', '%{public}s: %{public}s', what, `${code} ${e.message}`);
  const at = e.stack?.split('\n').slice(0, 3).map((line) => line.trim()).join(' < ');
  keep(`${what}: ${e.name} ${code} ${at}`);
}

function keep(text: string): void {
  const of = Files.owner === 'app' ? 'nexttodo' : Files.owner === 'card' ? 'cards' : 'refresh';
  const file = `${dir()}/${of}.log`;
  try {
    if (!fs.accessSync(dir())) {
      fs.mkdirSync(dir());
    }
    if (fs.accessSync(file) && fs.statSync(file).size > MAX) {
      fs.renameSync(file, `${dir()}/${of}.1.log`);
    }
    const out = fs.openSync(file, fs.OpenMode.CREATE | fs.OpenMode.APPEND | fs.OpenMode.WRITE_ONLY);
    try {
      fs.writeSync(out.fd, `${new Date().toISOString()} ${text}\n`);
    } finally {
      fs.closeSync(out);
    }
  } catch (e) {
    // The storage full, say: no reason for the app to fail.
    hilog.warn(0, 'NextTodo', 'not logged: %{public}d', (e as BusinessError).code);
  }
}

/** What the device is, and the app. */
function about(): string {
  const app = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT);
  return `NextTodo ${app.versionName} (${app.versionCode}); ${deviceInfo.brand} ${deviceInfo.productModel}, ${deviceInfo.deviceType}, ` +
    `${deviceInfo.osFullName}, API ${deviceInfo.sdkApiVersion}, ${deviceInfo.displayVersion}; ${systemDateTime.getTimezoneSync()}`;
}

/** The process has started: `mode`, how the app gets its data. */
export const started = (mode: string): void => log(`process started; ${about()}; ${mode}`);

/** All of it in one file in the cache, written anew each time: to share. */
export function gather(context: common.Context): string {
  const to = `${context.cacheDir}/nexttodo-log.txt`;
  const out = fs.openSync(to, fs.OpenMode.CREATE | fs.OpenMode.TRUNC | fs.OpenMode.WRITE_ONLY);
  try {
    fs.writeSync(out.fd, `shared at ${new Date().toISOString()}\n${about()}\n`);
    for (const name of NAMES.filter((n) => fs.accessSync(`${dir()}/${n}`))) {
      fs.writeSync(out.fd, `\n== ${name}\n`);
      fs.writeSync(out.fd, fs.readTextSync(`${dir()}/${name}`));
    }
  } finally {
    fs.closeSync(out);
  }
  return to;
}
