// Times what a big account makes slow (docs/web.md#长列表), as ../../perf.sh runs it: fills the account at
// PERF_URL, whose password is in the file PERF_PASS, with nested folders, due dates, repeats, tags and chains of
// dependencies, then times the steps below in Playwright's Chromium, on a computer's window and on a phone's with
// the CPU slowed to a quarter, and prints the times as a table.
//   node scripts/perf.js <open tasks> <done tasks>
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { v7 as uuid } from "uuid";

const url = process.env.PERF_URL;
const password = readFileSync(process.env.PERF_PASS, "utf8").trim();
const [OPEN, DONE] = process.argv.slice(2).map(Number);

// The same account every time: random, from a seed of its own.
let seed = 644;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (a) => a[Math.floor(random() * a.length)];
const int = (lo, hi) => lo + Math.floor(random() * (hi - lo + 1));

const api = `${url}/api/v1`;
const { secret } = await (
  await fetch(`${api}/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "perf", password, device: "perf" }) })
).json();
async function send(ops) {
  for (let i = 0; i < ops.length; i += 1000) {
    const res = await fetch(`${api}/mutations`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ id: uuid(), ops: ops.slice(i, i + 1000) }),
    });
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 400)}`);
  }
}

const folders = [];
const made = [];
for (let a = 1; a <= 8; a++) {
  const fa = uuid();
  made.push({ op: "folder.create", id: fa, name: `项目 ${a}` });
  folders.push(fa);
  for (let b = 1; b <= 5; b++) {
    const fb = uuid();
    made.push({ op: "folder.create", id: fb, name: `模块 ${a}.${b}`, parent_id: fa });
    folders.push(fb);
    for (let c = 1; c <= 2; c++) {
      const fc = uuid();
      made.push({ op: "folder.create", id: fc, name: `小组 ${a}.${b}.${c}`, parent_id: fb });
      folders.push(fc);
    }
  }
}
await send(made);
const WORDS = "整理 准备 写 改 看 回复 联系 确认 提交 检查 安排 讨论 买 订 学习 复习 练习 打电话 发邮件 跟进".split(" ");
const THINGS = "报告 方案 合同 发票 周报 设计稿 接口 文档 会议 材料 机票 酒店 课程 单词 论文 预算 简历 照片 代码 数据".split(" ");
const day = (n) => new Date(Date.now() + n * 86400_000).toLocaleDateString("sv");
const tasks = Array.from({ length: OPEN + DONE }, (_, i) => {
  const t = { op: "task.create", id: uuid(), title: `${pick(WORDS)}${pick(THINGS)} ${i + 1}`, folder_id: pick([...folders, null, null, null, null]) };
  if (random() < 0.35) {
    t.due = { date: day(int(-10, 60)) };
    if (random() < 0.3) t.due.time = `${String(int(8, 20)).padStart(2, "0")}:${pick(["00", "30"])}`;
    if (i < OPEN && random() < 0.12) t.due.repeat = { every: pick([1, 1, 2, 7]), unit: pick(["day", "week"]), from: "due" };
  }
  if (random() < 0.1) t.tags = [pick(["工作", "家里", "急", "等回复"])];
  // Over two years, as they would be: all of them today, the calendar would list them on the one day.
  if (i >= OPEN) Object.assign(t, { done: true, done_at: Date.now() - int(0, 730 * 86400_000) });
  return t;
});
await send(tasks);
// A folder with as much in it as an import, or years of use, puts there.
const BIG = { name: "从别处导入", open: 1000, done: 1500 };
const big = uuid();
await send([
  { op: "folder.create", id: big, name: BIG.name },
  ...Array.from({ length: BIG.open + BIG.done }, (_, i) => ({
    op: "task.create",
    id: uuid(),
    title: `${pick(WORDS)}${pick(THINGS)} 导入 ${i + 1}`,
    folder_id: big,
    ...(i >= BIG.open && { done: true, done_at: Date.now() - int(0, 730 * 86400_000) }),
  })),
]);
// Chains of three to six in a folder, among the open ones, a dependency for every fifth of them.
const byFolder = Map.groupBy(tasks.slice(0, OPEN), (t) => t.folder_id);
const deps = [];
for (const ts of byFolder.values()) {
  for (let k = 0; k + 3 <= ts.length && deps.length < OPEN / 5; ) {
    const chain = ts.slice(k, k + int(3, 6));
    for (let j = 1; j < chain.length; j++) deps.push({ op: "dep.add", before: chain[j - 1].id, after: chain[j].id });
    k += chain.length + int(2, 8);
  }
}
await send(deps);
// Pages of filters, whose counts the sidebar works out as anything changes (docs/ui/pages.md#筛选页面).
const PAGES = [{ name: "今天", due: "today" }, { name: "明天", due: "tomorrow" }, { name: "七天内", due: "week" }, { name: "收集箱", direct: true }];
await send([{ op: "prefs.set", filters: PAGES.map((f) => ({ ...f, page: uuid() })) }]);
console.log(`${folders.length} 个文件夹，${OPEN} 项未完成，${DONE} 项已完成，${deps.length} 条依赖`);

const PROFILES = [
  { name: "电脑", viewport: { width: 1440, height: 900 }, mobile: false, cpu: 1 },
  { name: "手机（CPU 1/4）", viewport: { width: 390, height: 844 }, mobile: true, cpu: 4 },
];

const now = (page) => page.evaluate(() => performance.now());
// Until no long task for 500 ms, and two frames drawn.
const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((done) => {
        const check = () => {
          const last = window.__long.at(-1);
          if (!last || performance.now() - (last.startTime + last.duration) > 500) requestAnimationFrame(() => requestAnimationFrame(done));
          else setTimeout(check, 100);
        };
        setTimeout(check, 100);
      }),
  );
/** How long `act` took, from its start until it was done and the page had done its work: the end of its last long task. */
async function timed(page, act) {
  const from = await now(page);
  await act();
  const acted = await now(page);
  await settle(page);
  const busy = await page.evaluate((from) => Math.max(from, ...window.__long.filter((e) => e.startTime >= from).map((e) => e.startTime + e.duration)), from);
  return Math.round(Math.max(acted, busy) - from);
}
/** Clicks the innermost element laid out that says `text`, a label read out only too. */
async function clickText(page, text) {
  const found = await page.evaluate((text) => {
    const says = (n) => n.textContent.trim() === text;
    const at = [...document.querySelectorAll("*")].find((n) => says(n) && ![...n.children].some(says) && n.getClientRects().length);
    at?.setAttribute("data-perf", "");
    return !!at;
  }, text);
  if (!found) throw new Error(`没找到“${text}”`);
  await page.click("[data-perf]");
  await page.evaluate(() => document.querySelector("[data-perf]")?.removeAttribute("data-perf"));
}

const STEPS = ["打开（已登录）", "勾掉一项", "往下滚，画出下一批", "快速添加里打 10 个字", "切到日历", "切到文件夹", "搜索里打拼音 baogao", "打开有 100 多项的文件夹", "切到关系图", `打开有 ${BIG.open} 项待办的文件夹`, `展开那里的 ${BIG.done} 项已完成`, "勾掉那里的一项", "回到接下来", "拉出左栏", "打开筛选页面“七天内”"];
const rows = new Map(STEPS.map((s) => [s, {}]));
const browser = await chromium.launch();
try {
  for (const p of PROFILES) {
    const context = await browser.newContext({ locale: "zh-CN", viewport: p.viewport, isMobile: p.mobile, hasTouch: p.mobile });
    await context.addInitScript(() => {
      window.__long = [];
      new PerformanceObserver((l) => window.__long.push(...l.getEntries())).observe({ type: "longtask", buffered: true });
    });
    const page = await context.newPage();
    await page.goto(url);
    await page.fill("input:not([type=password]):not([type=radio])", "perf");
    await page.fill("input[type=password]", password);
    await page.evaluate(() => document.querySelector("form").requestSubmit());
    await page.waitForSelector(".row.task", { timeout: 120_000 });
    await settle(page);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: p.cpu });
    const time = (step, ms) => (rows.get(step)[p.name] = ms);
    // Opened again, signed in: the copy kept here, then caught up with the server. Timed from the page's start.
    await page.reload();
    await page.waitForSelector(".row.task", { timeout: 120_000 });
    const shown = await now(page);
    await settle(page);
    time("打开（已登录）", Math.round(await page.evaluate((shown) => Math.max(shown, ...window.__long.map((e) => e.startTime + e.duration)), shown)));
    time("勾掉一项", await timed(page, () => page.locator(".row.task button[aria-label=标为完成]").first().click()));
    time(
      "往下滚，画出下一批",
      await timed(page, async () => {
        const before = await page.locator(".row.task").count();
        await page.locator(".row.task").last().scrollIntoViewIfNeeded();
        await page.waitForFunction((before) => document.querySelectorAll(".row.task").length > before, before);
      }),
    );
    time(
      "快速添加里打 10 个字",
      await timed(page, async () => {
        await page.locator(".qa-input textarea").first().click();
        await page.keyboard.type("明天下午开会讨论预算", { delay: 30 });
      }),
    );
    await page.keyboard.press("Escape");
    await settle(page);
    time("切到日历", await timed(page, () => clickText(page, "日历")));
    // On a computer the folders are in the sidebar.
    if (p.mobile) time("切到文件夹", await timed(page, () => clickText(page, "文件夹")));
    const search = page.locator("input[type=search]").first();
    time(
      "搜索里打拼音 baogao",
      await timed(page, async () => {
        await search.click();
        await page.keyboard.type("baogao", { delay: 30 });
      }),
    );
    await search.fill("");
    await search.press("Escape");
    if (p.mobile) await clickText(page, "取消");
    await settle(page);
    time("打开有 100 多项的文件夹", await timed(page, () => clickText(page, "项目 1")));
    time("切到关系图", await timed(page, () => clickText(page, "关系图")));
    await clickText(page, "列表");
    if (p.mobile) await clickText(page, "文件夹");
    await settle(page);
    time(`打开有 ${BIG.open} 项待办的文件夹`, await timed(page, () => clickText(page, BIG.name)));
    // Not Playwright's click, which waits, for seconds at times, for what it is on to stop moving.
    time(`展开那里的 ${BIG.done} 项已完成`, await timed(page, () => page.locator(".fold-row").last().evaluate((row) => row.click())));
    time("勾掉那里的一项", await timed(page, () => page.locator(".row.task button[aria-label=标为完成]").first().click()));
    time("回到接下来", await timed(page, () => clickText(page, "接下来")));
    if (p.mobile) time("拉出左栏", await timed(page, () => page.locator("button[aria-label=展开左栏]").click()));
    time("打开筛选页面“七天内”", await timed(page, () => clickText(page, "七天内")));
    await context.close();
  }
} finally {
  await browser.close();
}
const names = PROFILES.map((p) => p.name);
console.log(`\n| 步骤 | ${names.join(" | ")} |\n|---|${names.map(() => "---|").join("")}`);
for (const [step, ms] of rows) console.log(`| ${step} | ${names.map((n) => (ms[n] === undefined ? "–" : `${(ms[n] / 1000).toFixed(2)} 秒`)).join(" | ")} |`);
