import { type DBSchema, openDB } from "idb";
import { navigate } from "wouter/use-browser-location";
import { app, beside, inCard } from "../api/http";
import { App, convertFileSrc, webFetch } from "../capacitor";
import { day as parseDay, isoDate } from "../domain/dates";
import { NextTodo } from "../native";
import { offerFolder } from "../offered-folders";
import { signedIn } from "../plugins/auth";
import { tooOld } from "../server-update";
import { back, onSteps } from "../ui/back";
import { haptic } from "../ui/haptics";
import { shortcutUrl } from "../plugins/shortcuts";
import { session } from "./session";

/** Opens what a notification or a widget points at: `nexttodo://task/<id>`, `nexttodo://home`, a plugin, as its card
 * does, `nexttodo://plugin/<id>`, or a button of it a page of the plugin's, `?page=<id>&item=<item>`; the window of a plugin's
 * shortcut over the page shown, `nexttodo://shortcut/<plugin>/<id>`, on an item of its own with `?item=<item>`;
 * `nexttodo://calendar`, or its month, week or time grid on a day, `nexttodo://calendar/time/2026-11-26`,
 * with the add box focused to add to it, at an hour of the time grid too,
 * `nexttodo://calendar/time/2026-11-26?add&at=09:00`; or
 * the quick add card, `nexttodo://page/<path>`, another page; or in the HarmonyOS app, another app's
 * share, `nexttodo://shared`, into what is next's add box; or a plugin's sign-in on another site coming
 * back, `nexttodo://oauth?…` (docs/design/plugins/runtime.md#登录别的网站); or, at an address of the system's, a folder's file. */
function open(url: string) {
  if (/^(content|file):/.test(url)) return next(() => openedFile(url));
  const [, kind, id] = /^nexttodo:\/\/(task|plugin|shortcut|home|calendar|page|shared|oauth)\/?(.*)$/.exec(url) ?? [];
  if (kind === "oauth") signedIn(new URL(url).searchParams);
  // From the iPhone's calendar, it says too which device wrote the event.
  else if (kind === "task") navigate(`/?open=${id.split("?")[0]}`);
  else if (kind === "plugin") navigate(`/?plugin=${id.replace("?", "&")}`);
  else if (kind === "shortcut") {
    const [, plugin, shortcut, on] = /^(.+)\/([^/?]+)(\?.*)?$/.exec(id) ?? [];
    const item = new URLSearchParams(on).get("item") ?? undefined;
    if (plugin) navigate(shortcutUrl(window.location.pathname, { plugin, shortcut, item }), { replace: true });
  } else if (kind === "home") navigate("/");
  else if (kind === "shared") navigate("/?add&shared");
  else if (kind === "calendar") {
    const [, view, on, add, at] = /^(time|month|week)?\/?(\d{4}-\d{2}-\d{2})?(\?add(?:&at=(\d{2}:\d{2}))?)?$/.exec(id) ?? [];
    // A day there is, from another app too.
    const day = on && isoDate(parseDay(on)) === on ? `&on=${on}` : "";
    navigate(view ? `/calendar?view=${view}${day}${add ? "&add" : ""}${at ? `&at=${at}` : ""}` : "/calendar");
  } else if (kind === "page") navigate(`/${id}`);
}

/** The folders' files the app was opened with, each until the user has answered (docs/design/folder-file.md#直接打开文件): the app may start
 * again before, as it does to enter local mode. In a database of their own, apart from the accounts' copies (sync/persist.ts). */
interface Opened extends DBSchema {
  files: { key: number; value: { name: string; file: Blob } };
}

const openedFiles = () => openDB<Opened>("nexttodo-opened", 1, { upgrade: (d) => void d.createObjectStore("files", { autoIncrement: true }) });

/** Has the page ask about what is kept as `key`. */
const offer = (key: number, { name, file }: Opened["files"]["value"]) =>
  offerFolder({ name, read: () => Promise.resolve(file), over: () => void openedFiles().then((d) => d.delete("files", key)) });

let opening = Promise.resolve();

/** Has `find` offer files once those before have: one after another, as each takes the place in the app's cache of the one before. Why it
 * can't is said as the page would ask. */
function next(find: () => Promise<void>) {
  opening = opening.then(find).catch((e: unknown) => offerFolder({ name: "", read: () => Promise.reject(e as Error) }));
}

/** The app was opened with the file at `url`. */
async function openedFile(url: string) {
  const { path, name } = await NextTodo.openedFile({ url });
  const res = await webFetch(convertFileSrc(path));
  if (!res.ok) throw new Error(`${res.status}`);
  const opened = { name, file: await res.blob() };
  offer(await (await openedFiles()).add("files", opened), opened);
}

/** Those left unanswered as the app last ran. */
async function stillOpened() {
  const tx = (await openedFiles()).transaction("files");
  for await (const c of tx.store.iterate()) offer(c.key, c.value);
}

/** Listens for taps on notifications and the widget, and for Android's back button and the swipe from the edge that is one on
 * iPhones. The plugin keeps the tap that started the app until there is a listener. */
export async function listen() {
  if (!beside) next(stillOpened);
  await Promise.all([
    App.addListener("appUrlOpen", (e) => open(e.url)),
    App.addListener("backButton", () => {
      // The quick add card's page closes it with a step of its own, once what was added is saved.
      if (!back()) void (inCard ? NextTodo.closeCard() : App.minimizeApp());
    }),
  ]);
  if (app === "android" && !beside) answerPings();
  if (app === "ios") {
    await NextTodo.addListener("edge", (e) => (e.back ? void back() : haptic("tick")));
    onSteps((any) => void NextTodo.setSteps({ any }));
  }
}

/** Answers the app asking whether this page runs (docs/android.md#停住的页面): in a task of its own, which waits while the page
 * is stopped, though what the app calls in it runs then too. Not with no session to do what it is asked for in, nor with the server
 * too old for the app, all that this page shows then. */
function answerPings() {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => session() && !tooOld() && void NextTodo.pong();
  void NextTodo.addListener("ping", () => port2.postMessage(null));
}
