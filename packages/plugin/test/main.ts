// Every call and event of `nt`, as a plugin makes them (docs/design/plugins/package.md#接口和版本): what changes in the
// API so that plugins written for it no longer build fails here first.

import type { AiAnswer, AiJob, AiSaid, Attachment, Badge, CalendarDay, Card, CardFace, Changed, Data, Filter, InstalledPlugin, Json, LogBatch, Mark, Notification, NotificationAction, NtError, PluginCard, PluginOp, Prefs, Recording, Repeat, SidebarContent, SidebarItem, SwipeAction, Task, TaskId } from "@nexttodo/plugin";

const { plugin, place, id, task, folder, user, language, theme, layout, can } = nt.context;
console.log(plugin, place, id, task, folder, user, language, theme.base, theme.controls, theme.dark, layout, can.notify, can.notifyActions, can.notifyWindow, can.paste, can.share, can.vibrate, can.keepAwake, can.record, can.fetch, can.pin);

const off = [
  nt.on("context", (c) => console.log(c.place, c.view && ("byFolder" in c.view ? c.view.byFolder : c.view.date))),
  nt.on("data", () => void draw()),
  nt.on("task.created", (t: Task) => console.log(t.title)),
  nt.on("task.completed", (t) => console.log(t.done_at)),
  nt.on("task.updated", (t) => console.log(t.id)),
  nt.on("task.deleted", (t) => console.log(t.id)),
  nt.on("changed", ({ tasks, folders, by }: Changed) => console.log(tasks.length, folders.length, by)),
  nt.on("notification", ({ id, action }) => console.log(id, action ?? "opened")),
  nt.on("filter", ({ page, filter }) => console.log(page, filter.tags)),
  nt.on("badge.action", ({ task, action }: { task: TaskId; action: string }) => console.log(task, action)),
  nt.on("card.action", async ({ card, action }: { card: string; action: string }) => {
    if (action === "more" && !ready.length) throw new Error("没有可做的事项");
    const [first] = ready;
    const task = first && `<i data-done="${first.id}" data-due="${first.due?.date ?? "2026-12-15"}" aria-label="完成"></i><i data-task="${first.id}">打开</i>`;
    await nt.cards.set(card, { title: "今天", text: action, html: `<b data-action="more" aria-label="再来一个">＋</b><i data-open="all" data-item="today">今天的</i><i data-shortcut="note" data-item="today">记一条</i>${task ?? ""}` });
  }),
  nt.on("card.refresh", () => nt.cards.set("today", { title: "今天", text: "0 个番茄" })),
];

let ready: Data["tasks"] = [];

async function draw() {
  const data: Data = await nt.data();
  const { user, folders, tasks, dependencies, completions, shares, people } = data;
  console.log(user.id, folders.length, dependencies.length, completions.length, shares.length, people.length);
  const attachments: Attachment[] = data.attachments;
  const prefs: Prefs | undefined = data.prefs;
  const plugins: InstalledPlugin[] = data.plugins ?? [];
  console.log(prefs?.week_start, plugins.map(({ id, name, version, on }) => [id, name, version, on]));
  const jobs: AiJob[] = data.ai_jobs ?? [];
  console.log(jobs.map((j) => [j.id, j.state, j.folder_id, j.error]));
  if (attachments[0]) console.log((await nt.files.read(attachments[0].id)).size);
  const batches: LogBatch[] = await nt.history({ limit: 10 });
  const older: LogBatch[] = batches.length ? await nt.history({ before: batches.at(-1)!.batch }) : [];
  console.log(older.map((b) => [b.batch, b.summary, b.undone]));
  const undoing: number | null = batches[0] ? await nt.undo(batches[0].batch) : null;
  if (undoing !== null) await nt.undo(undoing);
  const daily: Repeat = { every: 1, unit: "day", from: "due" };
  const next: string | null = await nt.dates.next(daily, "2026-12-14", "2026-12-14");
  const times: string[] = await nt.dates.times({ date: "2026-12-14", repeat: daily }, "2026-12-14", "2026-12-20");
  const spring: CalendarDay = await nt.dates.day("2027-02-06");
  console.log(next, times, spring.lunar?.text, spring.festival, spring.solarTerm, spring.holiday, spring.holidayName);
  const theirs: string[] = await nt.plugins.keys("juniexd/pomodoro");
  const minutes: Json | undefined = theirs[0] && (await nt.plugins.get("juniexd/pomodoro", theirs[0]));
  console.log(minutes);
  ready = tasks.filter((t) => t.status === "ready");
  const ops: PluginOp[] = ready.slice(0, 1).map((t) => ({ op: "task.update", id: t.id, title: `${t.title}!` }));
  await nt.apply(ops);
  await nt.apply([{ op: "task.create", id: nt.id(), title: "写初稿" }]);
  if (ready[0]) {
    const note = await nt.files.attach(ready[0].id, new Blob(["笔记"], { type: "text/plain" }), "笔记.txt");
    await nt.apply([{ op: "attachment.update", id: note, name: "读书笔记.txt" }]);
    await nt.apply([{ op: "attachment.delete", id: note }]);
  }
  await nt.apply([{ op: "prefs.set", accent: null }]);
  if (folders[0]) await nt.apply([{ op: "share.add", folder_id: folders[0].id, username: "bob", role: "view" }]);
  const job = nt.id();
  await nt.apply([{ op: "ai_job.create", id: job, text: "明天下午交报告", local_time: "2026-12-15T09:00:00" }]);
  await nt.apply([{ op: "ai_job.delete", id: job }]);
  const habits = nt.id();
  await nt.apply([
    { op: "folder.create", id: habits, name: "习惯", access: "hidden", plugins: "read" },
    { op: "task.create", id: nt.id(), title: "跑步", folder_id: habits },
  ]);
  await nt.apply([{ op: "folder.update", id: habits, plugins: null }]);
  const opened = (await nt.data()).folders.filter((f) => f.plugin?.access === "hidden" && f.plugin.id !== nt.context.plugin && f.plugin.plugins);
  console.log(opened.map((f) => [f.name, f.plugin?.plugins]));

  nt.actions.handle("today", async ({ day }) => ({ day, minutes: 50 }));

  const count: Json | undefined = await nt.storage.get("count");
  await nt.storage.set("count", typeof count === "number" ? count + 1 : 1);
  await nt.storage.remove("old");
  const keys: string[] = await nt.storage.keys();
  const width: Json | undefined = await nt.device.storage.get("width");
  await nt.device.storage.set("width", typeof width === "number" ? width : 480);
  await nt.device.storage.remove("old");
  console.log(await nt.device.storage.keys());
  console.log(keys);

  const badge: Badge = { text: "3", color: "primary" };
  await nt.badges.set(Object.fromEntries(ready.map((t) => [t.id, badge])));
  if (ready[0]) await nt.badges.set(ready[0].id, null);
  if (ready[1]) await nt.badges.set(ready[1].id, { ...badge, place: "title", rank: 1 });
  if (ready[2]) await nt.badges.set(ready[2].id, { ...badge, place: "below", html: '<div class="bar" data-action="open"></div>', times: { "2026-12-15": "第 1 次", "2026-12-22": "第 2 次" } });
  const shown: Badge[] = (await nt.badges.list()).filter(({ task }) => task !== ready[0]?.id).map(({ badge }) => badge);
  console.log(shown);

  const mark: Mark = { text: "✓", color: "primary" };
  await nt.marks.set("2026-12-15", mark);
  await nt.marks.set({ "2026-12-16": mark, "2026-12-15": null });
  const marked: Mark[] = (await nt.marks.list("2026-12-01", "2026-12-31")).map(({ mark }) => mark);
  console.log(marked);

  const card: Card = { title: "番茄钟", text: "专注中：写报告", value: "25 分钟", progress: 0.4, html: '<b class="n">25</b>' };
  await nt.cards.set("timer", card);
  const over: CardFace = { title: "今天", text: "今天的专注结束了" };
  await nt.cards.set({ today: { title: "今天", text: "3 个番茄", later: [{ at: Date.now() + 25 * 60_000, ...over }], tasks: ready.slice(0, 40).map((t) => t.id) }, timer: null });
  const mine: Card[] = (await nt.cards.list()).map(({ card }) => card);
  const all: PluginCard[] = await nt.plugins.cards();
  console.log(mine, all.map(({ plugin, name, title, text, value, progress, html, css, later, tasks }) => [plugin, name, title, text, value, progress, html, css, later?.map((l) => [l.at, l.title]), tasks]));

  const inSidebar: SidebarContent = { value: "3/5", items: [{ id: "paper", title: "论文写作", value: "50", icon: "pen", color: "purple" }] };
  await nt.sidebar.set("all", inSidebar);
  const there: SidebarContent | null = await nt.sidebar.get("all");
  console.log(there?.items?.map(({ id, title }: SidebarItem) => [id, title, nt.context.item === id]));

  if (nt.context.can.notify) {
    const actions: NotificationAction[] = [{ action: "rest", title: "开始休息" }];
    await nt.notify.schedule({ id: "break", at: Date.now() + 5 * 60_000, title: "休息一下", body: "5 分钟", actions, window: nt.context.can.notifyWindow, open: { page: "all", item: "break" } });
    await nt.notify.schedule({ id: "synced", at: Date.now(), title: "已同步", card: false });
    await nt.notify.cancel("break");
    const listed: Notification[] = await nt.notify.list();
    if (listed.some((n) => n.id === "break") || listed.some((n) => n.id === "synced" && n.card !== false)) throw new Error("not as scheduled");
  }

  const picked = await nt.ui.pickTask();
  if (picked) await nt.ui.open(picked);
  const where = await nt.ui.pickFolder();
  if (where) await nt.ui.open(where);
  const day = (await nt.ui.pickDate()) ?? (await nt.ui.pickDate({ value: "2026-12-21" }));
  const written: string | null = day && (await nt.format.date(day));
  if (written) await nt.ui.toast(written);
  const due = ready.find((t) => t.due)?.due;
  const dues: string[] = due ? [await nt.format.due(due), await nt.format.due(due, true)] : [];
  const span: string = await nt.format.due({ date: "2026-12-21", time: "15:00", from: { date: "2026-12-21", time: "14:00" } });
  console.log(dues, span);
  const notes = document.querySelector("nt-markdown")!;
  notes.setAttribute("text", ready[0]?.description || "- [ ] 写初稿");
  const html: string = await nt.format.markdown("**粗体**");
  console.log(html);
  notes.addEventListener("change", (e) => console.log((e as CustomEvent<{ text: string }>).detail.text));
  const editor = document.querySelector("nt-editor") as HTMLElement & { value: string; insert(text: string): void };
  editor.value = notes.getAttribute("text") ?? "";
  editor.addEventListener("input", () => notes.setAttribute("text", editor.value));
  editor.addEventListener("tool", (e) => {
    if ((e as CustomEvent<{ name: string }>).detail.name === "quote") editor.insert("[引用](https://example.com)");
  });
  const sure: boolean = await nt.ui.confirm("打开主页？");
  if (sure) await nt.ui.openUrl("https://example.com");
  await nt.ui.openUrl("obsidian://open?vault=notes");
  const drop: () => void = nt.ui.onBack(() => console.log("返回"), { title: "详情" });
  drop();
  const edited: Json | null = await nt.ui.dialog("edit", { title: "编辑", args: { day } });
  const at: string | null = await nt.ui.pickTime({ at: document.body, value: "08:30", optional: true });
  console.log(edited, at, nt.context.args);
  const filtered: Omit<Filter, "name"> = await nt.filter.get("next");
  await nt.filter.set("calendar", { ...filtered, tags: ["早上"], except_folders: [] });
  await nt.filter.set("next", { due: "today", folders: [null], direct: true });
  await nt.filter.set("next", { due: "week", days: 14, undated: true });
  await nt.ui.go("calendar", { date: "2026-12-21" });
  await nt.ui.go("search", { text: "报告" });
  await nt.ui.go("page", { id: "stats", plugin: "file/habits" });
  await nt.ui.go("page", { id: "all", item: "paper" });
  await nt.ui.go("plugin", { id: "file/habits" });
  await nt.ui.go("shortcut", { id: "note" });
  await nt.ui.go("shortcut", { id: "note", plugin: "file/habits", item: "water" });
  await nt.ui.showKeyboard();
  nt.ui.sidebarSwipe(true);
  await nt.ui.go("done");
  await nt.ui.quickAdd({ text: "读完第 3 章", folder: where });
  const swipes: SwipeAction | null = nt.context.swipe.left ?? nt.context.swipe.right;
  if (ready[0] && swipes) await nt.ui.swipe(ready[0].id, nt.context.swipe.left ? "left" : "right", { at: document.body });
  await nt.ui.sound("unlock");
  await nt.ui.sound("bell");
  const ticking: { stop(): void } = await nt.ui.sound("tick", { loop: true });
  ticking.stop();
  await nt.ui.close({ saved: true });
  await nt.ui.close();
}

// What only a tap gives.
document.body.addEventListener("click", async () => {
  const pinned: boolean = nt.context.can.pin && (await nt.cards.pin("today"));
  console.log(pinned);
  const picked: File[] = await nt.files.open({ accept: "image/*", multiple: true });
  if (picked[0]) await nt.files.save(picked[0], picked[0].name);
  const pasted: string | null = can.paste ? await nt.device.paste() : null;
  if (can.share) await nt.device.share({ title: "NextTodo", text: pasted ?? "今天的事", url: "https://example.com", files: picked });
});
await nt.device.copy("今天的事");
if (can.vibrate) await nt.device.vibrate(200);
if (can.keepAwake) await nt.device.keepAwake(true);
if (can.location) {
  const { latitude, longitude }: { latitude: number; longitude: number } = await nt.device.location();
  console.log(latitude, longitude);
}
if (can.calendar) {
  const calendars: { id: string; name: string; account?: string; color?: string }[] = await nt.device.calendars();
  const events = await nt.device.events({ calendars: calendars.map((c) => c.id), from: "2027-01-01", to: "2027-01-31" });
  for (const { id, occurrence, title, start, end, reminders } of events) console.log(id, occurrence, title, start.date, start.time ?? "整天", end.date, reminders?.[0]);
}
if (can.fetch) {
  const stop = new AbortController();
  const answer: Response = await nt.fetch(new URL("https://cal.example.org/"), { method: "PROPFIND", headers: { depth: "0" }, body: "<propfind/>", redirect: "manual", signal: stop.signal });
  console.log(answer.ok, answer.status, answer.redirected, answer.headers.get("dav"), await answer.text());
}
if (can.record) {
  const recording: Recording = await nt.device.record({ seconds: 60 });
  setTimeout(() => recording.stop(), 1000);
  const file: File | null = await recording.file;
  console.log(file?.name, file?.type);
}

// The user's model, asked on.
const model: { model: string; images: boolean } | null = await nt.ai.available();
const chat: AiSaid[] = [{ role: "user", content: "今天先做什么？" }];
const first: AiAnswer = await nt.ai.complete({ system: '只输出 JSON：{"first": "标题"}', messages: chat, json: true, thinking: "off" });
chat.push({ role: "assistant", content: first.text }, { role: "user", content: "为什么？" });
const why = await nt.ai.complete({ messages: chat, images: model?.images ? [new Blob([], { type: "image/png" })] : [] });
console.log(first.json, why.text, why.usage?.input);

// Signing in to another site, and the whole backup to keep there.
const site = new URL("https://login.example.com/authorize");
site.search = new URLSearchParams({ client_id: "test", response_type: "code", redirect_uri: nt.auth.redirect, code_challenge: "x", code_challenge_method: "S256" }).toString();
const signed: Record<string, string> | null = await nt.auth.signIn(site.href);
const backup: { name: string; file: Blob } = await nt.backup();
console.log(signed?.code, backup.name, backup.file.size);

draw().catch((e: NtError) => console.log(e.code, e.message));
off.forEach((stop) => stop());
