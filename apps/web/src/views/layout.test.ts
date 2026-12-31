// Whether everything has room (docs/web.md#版面检查): every page, and in the whole walk what its buttons open, in the settings that
// leave the least room, with what may never be on the screen looked for at a few widths each.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Page, type Request, chromium, webkit } from "playwright";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { AiSettings } from "../api/types/AiSettings";
import type { Op } from "../api/types/Op";
import type { Theme } from "../api/types/Theme";
import type { LocalSettings } from "../ai";
import { LAYERS, SERVER, WEB, ZONE, base, call, day, logIn, misplaced, phoneText, register, signIn, startServer, stopServer } from "../test-browser";

/** `all`: in every setting, and in some what the buttons open too. Otherwise the pages alone, in the settings that break most. */
const ALL = process.env.LAYOUT === "all";
/** The oldest browser the app runs in, which scripts/old-chromium.sh puts there. */
const OLD = process.env.OLD_CHROMIUM;
/** A plugin's package, for the pages about it. */
const PLUGIN = process.env.UI_PLUGIN;
/** For screenshots of what is wrong, and the list of what was looked at. */
const OUT = process.env.LAYOUT_OUTPUT_DIR ?? tmpdir();
/** Walks at once, each in a browser of its own, which takes up to 800 MB. */
const AT_ONCE = 4;

/** What a walk is in. `text`: how much larger Android makes it; `chineseFont`: the phone's own (`phoneText`). `often`: not only in the
 * whole walk; `deep`: in the whole walk, with what the buttons open, as many as are walked at once: it takes ten times as long. */
type Setting = { name: string; engine?: "webkit" | "old"; widths: number[]; text?: number; chineseFont?: true; lang: "zh-CN" | "en"; theme: Theme; often?: true; deep?: true };
const PHONE = [320, 360, 430];
const COMPUTER = [640, 820, 1000, 1280];
const SETTINGS: Setting[] = [
  { name: "phone, text at its largest", widths: PHONE, text: 2, chineseFont: true, lang: "zh-CN", theme: "paper", often: true, deep: true },
  { name: "phone, oldest browser", engine: "old", widths: PHONE, text: 1.15, lang: "zh-CN", theme: "plain", often: true, deep: true },
  { name: "phone in English", widths: PHONE, text: 1.15, lang: "en", theme: "default", often: true, deep: true },
  { name: "computer", widths: COMPUTER, lang: "zh-CN", theme: "glass", deep: true },
  { name: "phone, large text in a font of its own", widths: PHONE, text: 1.3, chineseFont: true, lang: "zh-CN", theme: "glass", often: true },
  { name: "phone", widths: PHONE, lang: "zh-CN", theme: "default" },
  { name: "iPhone in English", engine: "webkit", widths: PHONE, lang: "en", theme: "glass" },
  { name: "Mac in English", engine: "webkit", widths: COMPUTER, lang: "en", theme: "paper" },
];

/** A page: its address, and what this device keeps of how it shows. */
type Place = { at: string; kept?: Record<string, string> };
const KEPT = ["nexttodo.doneView", "nexttodo.calendarView", "nexttodo.folderView"];
/** An address less what differs from one account to the next. */
const plain = (url: string) => decodeURIComponent(url).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "…");
const pathOf = (url: string) => plain(new URL(url, base).pathname);
const nameOf = ({ at, kept = {} }: Place) => [plain(at), ...Object.values(kept)].join(" ");

const LONG = "一个很长很长很长很长很长很长很长很长很长的标题，看看旁边的日期和按钮还在不在";
/** What is typed into the fields: read as a day, a folder and a tag where tasks are added. */
const TYPED = "明天下午3点 @工作 和设计师对一遍首页的改动，顺便看看移动端 #装修";

/** Gives administrator `name`, who has the server's settings too, what takes the most room of everything, names, dates, labels
 * and depths; the pages there are then. */
async function fill(name: string, theme: Theme) {
  const { secret, user } = await logIn(name);
  await call("PATCH", "/me", secret, { display_name: "鼬鼬的家庭共享账号" });
  const friend = await register(`${name}_friend`, "一起装修的王小明和他的爸爸");
  const ops: Op[] = [];
  const folder = (name: string, more: object = {}) => {
    const id = uuidv7();
    ops.push({ op: "folder.create", id, name, ...more });
    return id;
  };
  const task = (title: string, more: object = {}) => {
    const id = uuidv7();
    ops.push({ op: "task.create", id, title, ...more });
    return id;
  };
  const work = folder("工作", { icon: "briefcase", color: "blue" });
  const site = folder("网站改版 2027 第一季度（含移动端和小程序的全部页面）", { parent_id: work, description: "先看设计稿，再动手。\n有问题在群里说，每周五下午同步一次进度。" });
  const deep = folder("一个名字特别特别长的子文件夹，看看会不会把按钮挤出去", { parent_id: site });
  const life = folder("🏠 生活", { color: "orange" });
  const thesis = folder("Dissertation and conference submissions", { parent_id: life });
  const old = folder("做完的旧项目");
  const shared = folder("和王小明一起装修");
  // Dates of another year take the most room.
  const nextYear = (date: number) => ({ date: `${Number(day(0).slice(0, 4)) + 1}-12-${date}` });
  const measure = task("量尺寸", { folder_id: site, due: { date: day(0), time: "18:00" }, starred: true });
  const long = task(LONG, { folder_id: site, start: day(-2), due: { ...nextYear(20), time: "23:30" }, tags: ["装修", "特别重要的事情", "work"] });
  const order = task("下单", { folder_id: site, due: nextYear(21) });
  const abstract = task("Write the abstract for the international conference on software engineering", { folder_id: thesis, due: { date: day(1), time: "09:30" }, tags: ["work"] });
  const rent = task("交房租", { due: { date: day(-3), time: "12:00", repeat: { every: 1, unit: "month", from: "due" } }, tags: ["特别重要的事情"] });
  task("每天背单词", { folder_id: life, due: { date: day(0), repeat: { every: 1, unit: "day", from: "due" } } });
  task("写周报", { folder_id: work, due: { date: day(-1) } });
  task("买菜");
  task("等快递", { start: day(5) });
  const steps = task("拆成几步的事", {
    folder_id: deep,
    description:
      "**先看这里**：https://example.com/a/very/long/address/that/has/no/place/to/break/at/all/index.html\n\n- [ ] 第一步\n- [x] 第二步\n\n| 名称 | 数量 | 备注 |\n|---|---|---|\n| 瓷砖 | 120 | 客厅和走廊一起算，多备两箱 |\n\n`const veryLongVariableName = someFunction(argumentNumberOne, argumentNumberTwo)`",
  });
  const chain = Array.from({ length: 6 }, (_, i) => task(`联调第 ${i + 1} 个接口`, { folder_id: site, due: nextYear(22 + i) }));
  ["交水电费", "回复邮件", "Call the bank", "整理照片", LONG].forEach((title, i) => task(title, { folder_id: life, done: true, done_at: Date.now() - i * 3_600_000 }));
  const tiles = task("选瓷砖", { folder_id: shared, due: { date: day(2) } });
  for (const [before, after] of [[measure, long], [long, order], [measure, order], [order, chain[0]], ...chain.slice(1).map((t, i) => [chain[i], t])]) ops.push({ op: "dep.add", before, after });
  const page = uuidv7();
  ops.push(
    { op: "folder.update", id: old, archived: true },
    { op: "task.update", id: abstract, paused: true, pause_note: "等导师看完初稿回复，他这周在外地开会" },
    { op: "prefs.set", theme, filters: [{ name: "本周要交的和特别重要的", page, due: "week" }], tag_styles: [{ name: "特别重要的事情", group: "轻重缓急", color: "red", countdown: true }] },
  );
  const change = (ops: Op[]) => call("POST", "/mutations", secret, { id: uuidv7(), ops, today: day(0), time: "10:00" });
  await change(ops);
  await change([{ op: "share.add", folder_id: shared, username: friend.user.username }]);
  const file = async (type: string, body: Buffer) => {
    const id = uuidv7();
    await fetch(`${base}/api/v1/files/${id}`, { method: "PUT", headers: { authorization: `Bearer ${secret}`, "content-type": type }, body: new Uint8Array(body) });
    return id;
  };
  const attached = async (name: string, type: string, body: Buffer): Promise<Op> => ({ op: "attachment.add", id: await file(type, body), name, type, size: body.length, task_id: steps });
  await change([
    await attached("客厅.png", "image/png", Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")),
    await attached("装修合同（最终版）（甲方已确认）2026-12-30.txt", "text/plain", Buffer.from("第一条")),
  ]);
  // Installed and off: its scripts are no business of this test.
  const { plugin, manifest, file: packed, size } = await call<Extract<Op, { op: "plugin.install" }>>("POST", "/plugins/check", secret, { file: await file("application/zip", readFileSync(PLUGIN!)) });
  await change([{ op: "plugin.install", plugin, manifest, file: packed, size, on: "none" }]);

  const settings = ["account", "log", "lock", "appearance", "pages", "lists", "sounds", "tags", "reminders", "plugins", "plugins/add", "plugins/next/details", `plugins/${plugin}/details`, "ai", "agent", "server", "system", "about", ...["email", "qq", "feishu", "dingtalk", "wecom", "webhook"].map((c) => `reminders/${c}`)];
  const places: Place[] = [
    { at: "/" },
    { at: `/filters/${page}` },
    { at: "/done" },
    { at: "/done", kept: { "nexttodo.doneView": "recap" } },
    ...["month", "week", "time"].map((view) => ({ at: "/calendar", kept: { "nexttodo.calendarView": view } })),
    { at: "/folders" },
    { at: "/folders?search=联调" },
    ...[work, site, deep, life, shared, old].map((id) => ({ at: `/folders/${id}` })),
    { at: `/folders/${site}`, kept: { "nexttodo.folderView": "graph" } },
    { at: "/attachments" },
    { at: `/folders/${site}/attachments` },
    ...[[site, long], [site, order], [deep, steps], [shared, tiles]].map(([f, t]) => ({ at: `/folders/${f}?t=${t}` })),
    { at: `/?t=${rent}` },
    { at: "/settings" },
    ...settings.map((s) => ({ at: `/settings/${s}` })),
  ];
  return { user, places };
}

/** A model that never answers, for what there is with one set up. */
const MODEL: LocalSettings = {
  active: "019b0000-0000-7000-8000-000000000001" as AiSettings["active"],
  configs: [{ id: "019b0000-0000-7000-8000-000000000001" as AiSettings["active"], name: null, config: { provider: "custom", base_url: "http://127.0.0.1:9", model: "a-model-with-a-long-name-2026-12-31-preview", thinking: "off", vision: true, format: "chat", api_key: "x" } }],
};

/** What isn't tapped: what ends the walk, takes away what it goes by, changes the look it is for, or turns the plugin on. */
const NOT = /退出|删除|注销|移出|清空|重置|停止|卸载|跟随系统|简体中文|English|接口测试|启用|Sign out|Log out|Delete|Remove|Clear|Reset|Stop|Uninstall|Follow system|API test|Turn on|Enable/i;

/** In the page: what can be tapped in what is on top, each kind once, by names that find it again once the page is drawn anew;
 * or where to tap for one of the names, brought into view, unless something covers it. */
function tappable({ one, LAYERS }: { one?: string; LAYERS: string }) {
  const top = [...document.querySelectorAll(LAYERS)].filter((e) => e.checkVisibility()).at(-1) ?? document.body;
  const roles = ["button", "menuitem", "menuitemradio", "menuitemcheckbox", "option", "tab", "radio", "checkbox"].map((role) => `[role="${role}"]`);
  const all = [...top.querySelectorAll<HTMLElement>(["button", "a[href]", "input", "textarea", ...roles].join())].filter(
    (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !(e as HTMLButtonElement).disabled && !e.closest("[inert], [aria-hidden=true], .theme-tile") && !(e instanceof HTMLAnchorElement && (e.target || e.origin !== location.origin)),
  );
  const kind = (e: Element) => `${e.localName}.${e.getAttribute("class")?.split(" ")[0] ?? ""}`;
  const names = new Map<string, HTMLElement>();
  for (const e of all) {
    // A day's goes on after a comma with what is on it.
    const [text] = (e.getAttribute("aria-label") || e.textContent || e.getAttribute("placeholder") || "").trim().replace(/\d+/g, "#").slice(0, 30).split(/[，,]/);
    // Of the tasks one will do, and of what stands by the dozen: the days of a month, the icons to pick from.
    const alike = e.closest("[data-task]") || [...e.parentElement!.children].filter((other) => kind(other) === kind(e)).length > 12;
    const name = alike ? `${kind(e)} in ${kind(e.parentElement!)}` : `${kind(e)} “${text}”`;
    if (!names.has(name)) names.set(name, e);
  }
  if (!one) return [...names.keys()];
  const el = names.get(one);
  if (!el) return [];
  let scroller = el.parentElement;
  while (scroller && !(/auto|scroll/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight + 1)) scroller = scroller.parentElement;
  if (scroller) scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientHeight / 3;
  const { left, top: y, width, height } = el.getBoundingClientRect();
  const at = { x: Math.min(Math.max(left + width / 2, 1), innerWidth - 1), y: y + height / 2, typed: el.matches("textarea, input:not([type]), input[type=text], input[type=search]") };
  const hit = document.elementFromPoint(at.x, at.y);
  return hit && (el.contains(hit) || hit.contains(el)) ? [at] : [];
}

/** In the page: what is open over it, from the bottom up, each by a name of its own for as long as it stays. */
function layersOpen(LAYERS: string) {
  const known = ((window as { layersKnown?: WeakMap<Element, string> }).layersKnown ??= new WeakMap());
  return [...document.querySelectorAll(LAYERS)].filter((e) => e.checkVisibility()).map((e) => known.get(e) ?? (known.set(e, `${Math.random()}`), known.get(e)!));
}

/** What was found wrong, by what it is less its numbers, with where; and all that was looked at. */
type Found = { wrong: Map<string, { what: string; where: string[] }>; seen: string[] };

async function walk(s: Setting, name: string, { wrong, seen }: Found) {
  const phone = s.widths === PHONE;
  const deep = ALL && s.deep;
  const { places, user } = await fill(name, s.theme);
  const known = new Set(places.map(({ at }) => pathOf(at)));
  const browser = await (s.engine === "webkit" ? webkit : chromium).launch({ executablePath: s.engine === "old" ? OLD : undefined });
  const context = await browser.newContext({
    viewport: { width: s.widths[0], height: phone ? 640 : 760 },
    // Which Playwright has for Chromium alone.
    isMobile: phone && s.engine !== "webkit",
    hasTouch: phone,
    locale: s.lang,
    timezoneId: ZONE,
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  await context.route((url) => url.origin !== base && url.protocol.startsWith("http"), (route) => route.abort());
  await context.addInitScript(phoneText, { text: s.text ?? 1, chineseFont: !!s.chineseFont });
  await context.addInitScript(() => {
    // What the test itself asks for, in a browser from before it.
    Element.prototype.checkVisibility ??= function (this: Element, { visibilityProperty, opacityProperty }: CheckVisibilityOptions = {}) {
      if (!this.getClientRects().length || (visibilityProperty && getComputedStyle(this).visibility !== "visible")) return false;
      for (let e: Element | null = opacityProperty ? this : null; e; e = e.parentElement) if (getComputedStyle(e).opacity === "0") return false;
      return true;
    };
  });
  const page = await context.newPage();
  let at = "";
  /** Notes what is wrong; whether for the first time. */
  const note = (what: string, width?: number) => {
    const key = what.replace(/\d+/g, "#");
    const first = !wrong.has(key);
    if (first) wrong.set(key, { what, where: [] });
    wrong.get(key)!.where.push(`${s.name}${width ? `, ${width} wide` : ""}: ${at}`);
    return first;
  };
  const say = async (what: string, width?: number) => {
    if (note(what, width)) await page.screenshot({ path: join(OUT, `${wrong.size}.png`) });
  };
  page.on("pageerror", (e) => {
    // Not a plain error, as which the app throws what it tells the user of (docs/web.md#出错), a server it can't reach say: a
    // fault in the code is of another kind, or React's.
    const error = `${e.name}: ${e.message}`;
    if (/\b\w+Error\b|React error/.test(error)) note(`uncaught error: ${error}`);
  });
  /** Requests on their way, and since when: for the parts of the app fetched as they are first wanted, and for what they show. */
  const waiting = new Map<Request, number>();
  page.on("request", (r) => void (["script", "fetch", "xhr"].includes(r.resourceType()) && waiting.set(r, performance.now())));
  page.on("requestfinished", (r) => void waiting.delete(r));
  page.on("requestfailed", (r) => void waiting.delete(r));
  // Of what the page before this one still asked for, no end is heard.
  let since = 0;
  page.on("framenavigated", (frame) => void (frame === page.mainFrame() && (since = performance.now())));
  page.on("domcontentloaded", () => waiting.forEach((asked, r) => asked < since && waiting.delete(r)));
  /** Goes on where the page only loaded anew, as it does for another time zone. */
  const reloaded = async (e: unknown) => {
    if (!String(e).includes("Execution context was destroyed")) throw e;
    await page.waitForLoadState();
  };
  const settled = async () => {
    for (const from = Date.now(); ; ) {
      await still(page).catch(reloaded);
      if (!waiting.size) return;
      if (Date.now() - from > 5000) return void note(`still waiting for ${[...waiting.keys()].map((r) => pathOf(r.url())).join(", ")}`);
    }
  };

  /** Looks at what is on the screen, at each of `widths`, and again a moment later before it says anything: what follows the
   * window's size may be on its way there. */
  const look = async (what: string, widths = s.widths) => {
    at = what;
    seen.push(`${s.name}: ${what}`);
    for (const width of widths) {
      if (page.viewportSize()!.width !== width) {
        await page.setViewportSize({ width, height: page.viewportSize()!.height });
        await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))));
      }
      if (!(await misplaced(page, s.text ?? 1)).length) continue;
      await page.waitForTimeout(200);
      await settled();
      for (const it of await misplaced(page, s.text ?? 1)) await say(it, width);
    }
  };
  const open = async ({ at, kept = {} }: Place) => {
    await page.evaluate(([keys, kept]) => keys.forEach((k) => (kept[k] ? localStorage.setItem(k, kept[k]) : localStorage.removeItem(k))), [KEPT, kept] as const);
    await page.goto(base + at);
    await page.locator(".scroll, .main-scroll, .react-flow, .login-card").first().waitFor();
    await settled();
  };

  const layers = () => page.evaluate(layersOpen, LAYERS);
  const names = async () => (await page.evaluate(tappable, { LAYERS })) as string[];
  type Spot = { x: number; y: number; typed: boolean };
  const find = async (one: string) => ((await page.evaluate(tappable, { one, LAYERS })) as Spot[]).at(0);
  const drawn = () => page.evaluate(() => document.body.innerHTML);
  const tap = async ({ x, y, typed }: Spot) => {
    await (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
    await settled();
    if (!typed) return;
    await page.keyboard.type(TYPED);
    await settled();
  };
  const tapped = new Set<string>();
  /** Taps `todo`, or all there is, of what hasn't been tapped before, where the taps of `way` led on `place`; looks at what each
   * opens or changes, and goes on in that. */
  const tapAll = async (place: Place, way: string[] = [], todo?: string[]) => {
    const all = await names();
    let [here, changed] = [true, false];
    const back = async () => {
      await open(place);
      for (const name of way) {
        const spot = await find(name);
        if (!spot) return false;
        await tap(spot);
      }
      return true;
    };
    for (const name of todo ?? all) {
      if (tapped.has(name) || NOT.test(name)) continue;
      const what = [nameOf(place), ...way, name].join(" > ");
      try {
        let spot = here ? await find(name) : undefined;
        // Something tapped before went away from it, or took it away, as choosing several does.
        if (!spot && (!here || changed)) {
          if (!(await back())) {
            // What leads here is tapped again where it is met next, for the rest of what it opens.
            tapped.delete(way.at(-1)!);
            return void seen.push(`${s.name}: no way back to ${what}`);
          }
          [here, changed] = [true, false];
          spot = await find(name);
        }
        if (!spot) continue;
        tapped.add(name);
        const [url, before, was] = [page.url(), await layers(), await drawn()];
        await tap(spot);
        const now = await layers();
        if (pathOf(page.url()) !== pathOf(url)) {
          at = what;
          if (!known.has(pathOf(page.url()))) await say(`a page the walk leaves out, to be added to \`places\`: ${pathOf(page.url())}`);
          here = false;
        } else if (now.length && !before.includes(now.at(-1)!)) {
          await look(what, [s.widths[0]]);
          await tapAll(place, [...way, name]);
          for (let i = 0; i < 3 && (await layers()).length > before.length; i++) {
            await page.keyboard.press("Escape");
            await settled();
          }
          here = page.url() === url && String(await layers()) === String(before);
        } else if ((await drawn()) !== was) {
          await look(what, [s.widths[0]]);
          here = String(now) === String(before);
          changed = true;
          // What it brought, as the second page of a menu.
          const brought = here ? (await names()).filter((n) => !all.includes(n) && !tapped.has(n)) : [];
          if (brought.length) {
            await tapAll(place, [...way, name], brought);
            here = false;
          }
        }
      } catch (e) {
        await reloaded(e);
        here = false;
      }
    }
  };

  // Stopped by what Playwright can't do, such as reach a page, the walk still says what it found.
  try {
    await page.goto(base);
    await settled();
    await look("signing in");
    if (deep) await tapAll({ at: "/" });
    await page.goto(base);
    await signIn(page, name);
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [`ai:${user.id}`, JSON.stringify(MODEL)]);
    for (const place of places) {
      at = `on the way to ${nameOf(place)}`;
      await open(place);
      // The narrowest last, for the taps to go on in: what is open stays as wide as it opened.
      await look(nameOf(place), s.widths.toReversed());
      // A little way down, where what scrolls goes under what stays.
      for (const top of [26, 56]) {
        if (await page.evaluate((top) => [...document.querySelectorAll(".scroll, .main-scroll")].some((e) => ((e.scrollTop = top), e.scrollTop === top)), top)) await look(`${nameOf(place)}, ${top} px down`, [s.widths[0]]);
      }
      if (deep) await tapAll(place);
    }
  } catch (e) {
    await say(`the walk stopped: ${String(e).split("\n")[0]}`);
  }
  await browser.close();
}

/** Nothing on the page changing for a few frames, and nothing moving; a second at most, for what never stops is no fault of its own. */
function still(page: Page) {
  return page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const from = performance.now();
        let changed = from;
        const watch = new MutationObserver(() => (changed = performance.now()));
        watch.observe(document, { childList: true, subtree: true, attributes: true, characterData: true });
        const frame = () => {
          const now = performance.now();
          const moving = document.getAnimations().some((a) => a.playState === "running" && a.effect?.getTiming().iterations !== Infinity);
          if (now - from < 1000 && (moving || now - changed < 25)) return void requestAnimationFrame(frame);
          watch.disconnect();
          resolve();
        };
        requestAnimationFrame(frame);
      }),
  );
}

describe.skipIf(!SERVER || !WEB)("everything has room", () => {
  const settings = SETTINGS.filter((s) => ALL || s.often);
  const account = (s: Setting) => `room${SETTINGS.indexOf(s)}`;
  beforeAll(() => startServer(settings.map(account)));
  afterAll(stopServer);

  test("each rule tells of what it is for, and of nothing meant to be so", async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
    const line = "width: 80px; margin: 0; overflow: hidden; white-space: nowrap";
    const row = (end = 16, icon = '<svg width="24" height="24"></svg>', last = '<i role="switch" style="margin-left: auto; width: 40px"></i>') =>
      `<div class="row" style="position: relative; display: flex; padding: 0 ${end}px 0 16px">${icon}行${last}</div>`;
    const lines = (from: number) => `<style>.row + .row::before { content: ""; position: absolute; left: ${from}px; right: 0; height: .5px }</style>`;
    /** Two rows of a list, their words at 40, with the line between them at `from` and the second's switch ending `end` from the edge. */
    const list = (from: number, end: number) => `${lines(from)}${row()}${row(end)}`;
    const pages: [string, RegExp | null][] = [
      ['<div style="width: 400px">宽</div>', /^the page is wider than the window: 4\d\d > 320 by div/],
      ['<div class="scroll" style="width: 200px; overflow: auto"><p style="width: 240px">宽</p></div>', /^scroll scrolls sideways: 240 > 200 by p/],
      ['<div role="dialog" style="position: fixed; left: -20px">窗</div>', /^dialog out of the window/],
      ['<button><svg width="9" height="9"></svg></button>', /^no name: <button>/],
      ['<button style="width: 60px; white-space: nowrap">比按钮长得多的字</button>', /^text out of its button/],
      ['<button style="width: 36px">完成</button>', /^“完成” on two lines/],
      [`<p style="${line}">一行放不下的很多字</p>`, /^text cut off/],
      ['<p style="height: 12px; margin: 0; overflow: hidden">高</p>', /^text cut off/],
      [`<div style="width: 40px; overflow: hidden"><p style="${line}; text-overflow: ellipsis" aria-hidden="true">省略</p></div>`, null],
      [`<div style="width: 40px; overflow: hidden"><p style="${line}; text-overflow: ellipsis" aria-hidden="true">省略到这里</p></div>`, /^text cut off/],
      ['<p style="height: 12px; margin: 0; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2">高</p>', /^text cut off/],
      ['<div role="alertdialog" style="position: fixed; top: 600px; height: 60px">低</div>', /^alertdialog out of the window/],
      ['<div style="position: fixed; inset: 0; overflow: auto"><div role="dialog" style="height: 900px; transform: translateY(-40px)"></div></div>', /^dialog out of the window/],
      ['<b style="position: absolute">上面</b><b style="position: absolute">下面</b>', /^text over text/],
      [list(16, 16), /^the line over div.row “行” starts at 16, the words at 40/],
      [list(40, 24), /^div.row “行” ends 24 from the edge/],
      [list(40, 16), null],
      // Its words by those of the row over it in its own group, and none by a theme's icon, whose shape isn't known.
      [`${lines(16)}<div class="group">${row(16, "")}${row()}</div>`, null],
      [`${lines(40)}<div class="group">${row(16, "")}</div><div class="group"><div class="row" style="display: flex; justify-content: center">中</div>${row()}</div>`, null],
      [row(22, "", '<b class="icon-btn" style="margin-left: auto"><svg class="theme-icon" width="24" height="24"></svg></b>'), null],
      // Ended with a “…”, left out by whole lines, to be scrolled to, and under a bar.
      [`<p style="${line}; text-overflow: ellipsis">一行放不下的很多字</p>`, null],
      ['<p style="width: 80px; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2">两行也放不下的很多很多很多字</p>', null],
      ['<div style="height: 30px; overflow: auto"><p>一</p><p>二</p></div>', null],
      ['<div style="position: fixed; inset: 0; overflow: auto"><div role="dialog" style="height: 900px"></div></div>', null],
      ['<p style="position: absolute; top: 0">下面</p><p style="position: absolute; top: 0; background: #fff">上面</p>', null],
    ];
    for (const [html, told] of pages) {
      await page.setContent(html);
      expect(await misplaced(page, 1), html).toEqual(told ? [expect.stringMatching(told)] : []);
    }
    await browser.close();
  });

  test(ALL ? "every page, in every setting, and what the buttons open" : "every page, in the settings that leave the least", { timeout: 900_000 }, async () => {
    expect(OLD && existsSync(OLD), "apps/web/scripts/old-chromium.sh gives OLD_CHROMIUM").toBe(true);
    const found: Found = { wrong: new Map(), seen: [] };
    const queue = [...settings];
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) await walk(next, account(next), found);
      }),
    );
    writeFileSync(join(OUT, "seen.txt"), found.seen.join("\n"));
    expect([...found.wrong.values()].map(({ what, where }, i) => `${i + 1}. ${what}\n   ${where.length} ×: ${where.slice(0, 3).join("; ")}`).join("\n")).toBe("");
  });
});
