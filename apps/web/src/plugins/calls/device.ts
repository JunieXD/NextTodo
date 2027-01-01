// `nt.device`, but for its storage.

import { v7 as uuidv7 } from "uuid";
import { app } from "../../api/http";
import { MAX_FILE_SIZE } from "../../attach";
import { tr } from "../../i18n";
import { writeAttachment } from "../../mobile/files";
import { NextTodo } from "../../native";
import { copyText } from "../../ui/clipboard";
import { day, isoDate, isoTime } from "../../domain/dates";
import { daysBefore } from "../../domain/repeat";
import { forUser } from "../../ui/feedback";
import { can } from "../can";
import { MOST_SECONDS, type Recorded, SECONDS, record, recordingNow } from "../recording";
import { type Awake, type CallsOf, denied, device, Refused, text } from "./asking";

/** Where this device was found last for `nt.device.location`, and when. */
let found: { at: { latitude: number; longitude: number }; when: number } | undefined;

/** Where this device is for `nt.device.location` (docs/design/plugins/runtime.md#这台设备), to about a kilometre: two decimals
 * of a degree; one found in the last ten minutes will do. Null when the user doesn't allow it. */
async function located(): Promise<{ latitude: number; longitude: number } | null> {
  if (found && Date.now() - found.when < 10 * 60_000) return found.at;
  const at = app === "ios" || app === "harmony" ? (await NextTodo.location()).at : await browserLocation();
  if (!at) return null;
  const rough = (degrees: number) => Math.round(degrees * 100) / 100;
  found = { at: { latitude: rough(at.latitude), longitude: rough(at.longitude) }, when: Date.now() };
  return found.at;
}

/** Where the browser says this device is. */
function browserLocation(): Promise<{ latitude: number; longitude: number } | null> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
      (e) => (e.code === e.PERMISSION_DENIED ? resolve(null) : reject(new Error(e.message))),
      { timeout: 15_000 },
    ),
  );
}

const longText = (s: unknown): s is string | undefined => s === undefined || (typeof s === "string" && s.length <= 10_000);

/** `v`, what `nt.device.share` shares: some text, an address or files, up to 10 of 20 MB at most. */
function shareData(v: unknown): { title?: string; text?: string; url?: string; files: File[] } {
  const o: { title?: unknown; text?: unknown; url?: unknown; files?: unknown } = typeof v === "object" && v !== null ? v : {};
  const files = o.files ?? [];
  const small = (f: unknown): f is File => f instanceof File && f.size <= MAX_FILE_SIZE;
  if (!longText(o.title) || !longText(o.text) || !longText(o.url) || !Array.isArray(files) || files.length > 10 || !files.every(small))
    throw new Refused("invalid", tr("应为 {title, text, url, files}：文字最多 10000 字，文件最多 10 个，每个最大 20 MB"));
  if (o.url !== undefined && !/^https?:\/\//.test(o.url)) throw new Refused("invalid", tr("网址应以 http:// 或 https:// 开头"));
  if (!o.text && !o.url && !files.length) throw new Refused("invalid", tr("要分享的应有文字、网址或文件"));
  return { title: o.title, text: o.text, url: o.url, files };
}

/** Keeps the screen on for `k`: a lock had meanwhile, or one no longer wanted or asked for again since, let go; none to
 * be had, no longer wanted. */
export async function keepOn(k: Awake) {
  const asked = ++k.asked;
  const lock = await navigator.wakeLock.request("screen").catch((e: unknown) => {
    if (asked === k.asked) k.on = false;
    throw e;
  });
  if (!k.on || asked !== k.asked || (k.lock && !k.lock.released)) return void lock.release();
  k.lock = lock;
}

/** What each frame records, or recorded last. */
const recordings = new WeakMap<HTMLIFrameElement, Recorded>();

/** How long `v`, what `nt.device.record` is given, says to record at most. */
function secondsOf(v: unknown): number {
  const { seconds = SECONDS }: { seconds?: unknown } = typeof v === "object" && v !== null ? v : {};
  if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < 1 || seconds > MOST_SECONDS) throw new Refused("invalid", tr("录音时长应为 1 到 {{max}} 秒", { max: MOST_SECONDS }));
  return seconds;
}

/** The calendars and days `v`, what `nt.device.events` is given, asks for. */
function eventsOf(v: unknown): { calendars: string[]; from: string; to: string } {
  const { calendars, from, to }: { calendars?: unknown; from?: unknown; to?: unknown } = typeof v === "object" && v !== null ? v : {};
  const date = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && isoDate(day(d)) === d;
  if (!Array.isArray(calendars) || !calendars.length || calendars.length > 100 || !calendars.every((c) => typeof c === "string") || !date(from) || !date(to) || from > to || daysBefore(from, to) > 500)
    throw new Refused("invalid", tr("应为 {calendars, from, to}：日历的 ID 1 到 100 个，from 和 to 是日期，最多相隔 500 天"));
  return { calendars, from, to };
}

/** Asking the user whether the system's calendars may be read, while it goes on: Android answers a second question no at once. */
let asked: ReturnType<typeof NextTodo.systemCalendars> | null = null;
const calendars = (ask: boolean) => (ask ? (asked ??= NextTodo.systemCalendars({ ask }).finally(() => (asked = null))) : NextTodo.systemCalendars({ ask }));

/** The user doesn't allow the system's calendars to be read. */
const noCalendars = () => new Refused("forbidden", tr("未允许 NextTodo 读取日历，可在系统设置中允许"));

export const deviceCalls = {
  "device.copy": (_, args) => device(tr("复制"), copyText(text(args[0], 100_000))),
  "device.paste": async ({ may, tapped }) => {
    if (!may("clipboard")) throw denied("clipboard");
    if (!can.paste) throw new Refused("unsupported", tr("这台设备无法读取剪贴板"));
    tapped();
    // Asked of the browser before anything is waited on, as it counts the tap only so long.
    const read = app === "android" ? NextTodo.paste().then((r) => r.text ?? "") : navigator.clipboard.readText();
    return (await device(tr("读取剪贴板"), read)) || null;
  },
  "device.share": async ({ signal, tapped }, args) => {
    if (!can.share) throw new Refused("unsupported", tr("这台设备无法分享"));
    tapped();
    const data = shareData(args[0]);
    if (app === "harmony" && data.files.length && (data.text || data.url)) throw new Refused("unsupported", tr("鸿蒙上无法同时分享文字和文件"));
    if (app === "android" || app === "harmony") {
      const written = async (f: File) => {
        const as = { id: uuidv7(), name: f.name, type: f.type || "application/octet-stream" };
        await writeAttachment(as, f);
        return as;
      };
      const sent = async () => {
        const files = await Promise.all(data.files.map(written));
        if (signal.aborted) throw signal.reason;
        return NextTodo.share({ title: data.title, text: [data.text, data.url].filter(Boolean).join("\n") || undefined, files });
      };
      return device(tr("分享"), sent());
    }
    if (data.files.length && !navigator.canShare({ files: data.files })) throw new Refused("unsupported", tr("这台设备无法分享这类文件"));
    try {
      await navigator.share(data.files.length ? data : { title: data.title, text: data.text, url: data.url });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      throw new Refused("failed", forUser(tr("分享"), e));
    }
  },
  "device.vibrate": (_, args) => {
    const ms = args[0];
    if (typeof ms !== "number" || !Number.isInteger(ms) || ms < 1 || ms > 5000) throw new Refused("invalid", tr("应为 1 到 5000 毫秒"));
    if (!can.vibrate) throw new Refused("unsupported", tr("这台设备无法震动"));
    if (app === "ios" || app === "harmony") return device(tr("震动"), NextTodo.vibrate({ ms }));
    navigator.vibrate(ms);
  },
  "device.keepAwake": async ({ at, awake }, args) => {
    const on = args[0];
    if (typeof on !== "boolean") throw new Refused("invalid", tr("应为 true 或 false"));
    if (!can.keepAwake) throw new Refused("unsupported", tr("这台设备无法保持亮屏"));
    if (at.place === "background") throw new Refused("unsupported", tr("后台无法保持亮屏"));
    awake.on = on;
    if (!on) return awake.lock?.release();
    if (!awake.lock || awake.lock.released) await device(tr("保持亮屏"), keepOn(awake));
  },
  "device.location": async ({ may }) => {
    if (!may("location")) throw denied("location");
    if (!can.location) throw new Refused("unsupported", tr("这台设备无法获取位置"));
    const at = await device(tr("获取位置"), located());
    if (!at)
      throw new Refused("forbidden", app === null ? tr("未允许获取位置，请检查浏览器和系统的定位设置") : tr("未允许 NextTodo 获取位置，可在系统设置中允许"));
    return at;
  },
  "device.record": async ({ may, tapped, plugin, frame, signal }, args) => {
    if (!may("microphone")) throw denied("microphone");
    if (!can.record) throw new Refused("unsupported", tr("这台设备无法录音"));
    const seconds = secondsOf(args[0]);
    tapped();
    if (recordingNow()) throw new Refused("conflict", tr("已在录音"));
    const started = await device(tr("录音"), record(plugin.id, seconds, signal));
    if (!started) throw new Refused("forbidden", app === null ? tr("未允许使用麦克风，请检查浏览器和系统的麦克风设置") : tr("未允许 NextTodo 使用麦克风，可在系统设置中允许"));
    recordings.set(frame, started);
  },
  "device.calendars": async ({ may, at }) => {
    if (!may("calendar")) throw denied("calendar");
    if (!can.calendar) throw new Refused("unsupported", tr("这台设备无法读取系统日历"));
    const { calendars: found } = await device(tr("读取系统日历"), calendars(at.place !== "background"));
    if (!found) throw noCalendars();
    return found;
  },
  "device.events": async ({ may }, args) => {
    if (!may("calendar")) throw denied("calendar");
    if (!can.calendar) throw new Refused("unsupported", tr("这台设备无法读取系统日历"));
    const { events, gone } = await device(tr("读取系统日历"), NextTodo.systemEvents(eventsOf(args[0])));
    if (gone) throw new Refused("not_found", tr("系统中已没有这个日历"));
    if (!events) throw noCalendars();
    // By the clock the page goes by, which its zone in the settings changes.
    const at = (when: number | string) => (typeof when === "string" ? { date: when } : { date: isoDate(new Date(when)), time: isoTime(new Date(when)) });
    return events.map(({ start, end, ...e }) => ({ ...e, start: at(start), end: at(end) }));
  },
  "device.recorded": ({ frame }) => {
    const recording = recordings.get(frame);
    if (!recording) throw new Refused("not_found", tr("没有在录音"));
    return recording.file;
  },
  "device.stopRecording": ({ frame }, args) => recordings.get(frame)?.end(args[0] === true),
} satisfies CallsOf;
