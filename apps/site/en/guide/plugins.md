# Write a plugin

Plugins add pages, folder views, panels, menu items, task badges, a settings page, a background and themes to NextTodo, on the web and in every app. A plugin is web code: each of its pages runs in a sandboxed iframe and reaches NextTodo only through the global `nt`, to read and write data and to use NextTodo's interface.

A plugin is a public GitHub repository, and each version is a release whose `plugin.zip` holds `plugin.json` with the pages, icon, screenshots and description it names. People install it by entering the repository in Add plugin, and it updates by itself every day: see [Use plugins](./using-plugins).

## Write a plugin with AI

You can make a plugin without writing code, with an AI tool that edits files on your computer, such as Claude Code or Codex:

1. Give it the address of this page and say what you want, such as "a panel to keep track of the water I drink each day". All it needs to know is here, and the full types are in `@nexttodo/plugin`.
2. Have it build the plugin (`npm run build`), then choose the `dist/plugin.zip` it makes in Settings → Plugins → Add plugin → Install from file to try it.
3. Have it run `npm run dev` and leave it running, then turn on [developer mode](#dev-mode). From then on, tell it what to change if you want something different: a few seconds after it changes the code, NextTodo shows the change, with nothing to build or install each time. Phones have no developer mode: see [Trying it on a phone](#on-a-phone).
4. To share it, have it publish the plugin on GitHub as in [Publishing](#publishing), then open a pull request to the community list: a request for the list's repository to take the entry you added. Once it is merged, others find your plugin under Add plugin.

The template's `AGENTS.md` has it read this page first and, where the NextTodo command line is installed, run `nexttodo skill install` once: that gives it the skill for writing plugins, so later sessions know where all this is. [Connect agents](./agent) installs the command line.

## Five minutes to your first plugin

You need Node.js 22.12 or later. Without a NextTodo yet, install the desktop app and choose Use on this device to develop on it.

1. Open the template, [nexttodo-plugin-template](https://github.com/JunieXD/nexttodo-plugin-template), click "Use this template" to make your own repository, and clone it. It is a plugin itself: "Due today".
2. `npm install`, then `npm run build`, which makes `dist/plugin.zip`.
3. In NextTodo, pick it in Settings → Plugins → Add plugin → Install from file. "Due today" now shows in the sidebar (on a phone, left of Settings on the bottom bar, or under More there when several plugins have pages).
4. Turn on [developer mode](#dev-mode): a few seconds after you change the code, the plugin reloads, with nothing to build or install.

Two complete examples: the Pomodoro timer [nexttodo-pomodoro](https://github.com/JunieXD/nexttodo-pomodoro) uses a panel, a menu item, a settings page, badges and notifications, and habits [nexttodo-habits](https://github.com/JunieXD/nexttodo-habits) a panel, a `hidden` folder of its own, completions and actions for agents.

## Developer mode {#dev-mode}

No need to build and install after every change: in developer mode NextTodo takes the pages straight from the plugin's folder on your computer, and reloads them a few seconds after you change a file. It is on the web and in the desktop app.

1. Build the plugin and install it from the file once, as above. Developer mode only swaps a plugin installed from a file, found by the English name in `plugin.json`; one of the same name installed from GitHub stays as it is.
2. Run `npm run dev` in the plugin's folder and leave it running. It keeps going and builds again whenever a file changes; close the terminal and the preview stops. When an AI tool runs it, ask it to keep it running in the background.
3. Turn on Developer mode at the bottom of Settings → Plugins in NextTodo, and read the status under the switch:

| Status | What to do |
|---|---|
| Previewing “Due today”; it reloads when you change its files | You're set: go and change the code |
| Can't reach the dev server | `npm run dev` isn't running, or the address is wrong: the address it prints when it starts must match the Dev server row, `http://127.0.0.1:5174` unless changed. If the port is taken, use `npm run dev -- --port 5175` and change the address to that port |
| “Due today” isn't installed from a file | It isn't installed yet, or came from GitHub: `npm run build`, then install it from the file |
| The theme didn't pass the check, so the installed version is used | Fix the theme for the reason given |

The preview covers pages, views, panels, dialogs, the background and themes, on this device only; turn developer mode off or stop `npm run dev` and the installed version is back. After changing anything else in `plugin.json` (the name, permissions, sites, or adding a page or another extension point), run `npm run build` and install from the file again. `npm run dev` only lets programs on this computer connect, so NextTodo must run on the same computer: the desktop app, or the web version opened in this computer's browser.

### Trying it on a phone {#on-a-phone}

Phones have no developer mode, and there is no need to copy the file to the phone each time: with the phone connected to a server, sign the [command line](agent.md#cli) on your computer in to the same account; after each change, run `npm run build` and then `nexttodo install dist/plugin.zip`. The plugin syncs to the phone with the account: open its page again to see the new build. The version number needn't change: installing the same version again replaces it. When an AI tool writes the plugin, have it run both steps itself. A phone in local mode can only install from the file.

## plugin.json

VS Code suggests and checks its fields (the schema comes with `@nexttodo/plugin`).

| Field | What it is |
|---|---|
| `name`, `description` | The name and a one-line description, in Chinese and English: `{"zh": "番茄钟", "en": "Pomodoro"}`. Write more in `README.md` (in English in `README.en.md`), which shows in the install dialog and on the plugin's page. Only its first 4 lines show at first, so start with what the plugin does; the title it starts with and the links to the README in other languages don't show |
| `author` | `{name, url}`; `url` is optional |
| `version` | A semantic version, the same as the release's tag |
| `api` | The API version it needs, as `"1.2"`: 1.2 or a later 1.x. The plugin's folders, actions for agents and `nt.context.plugin` are since 1.1, what says "since 1.2" or "since 1.3" below since that version. Write the latest version of what it uses: devices with an older NextTodo can't install or run the plugin, and an older server won't install it |
| `categories` | 1 to 3 of `view` `focus` `habit` `stats` `reminder` `integration` `theme` `tool`, and from API 1.4 `entertainment` (games and the like) and `other` (none of these) |
| `icon`, `screenshots` | The icon (an SVG line icon: only its shape is used, drawn in the interface's text color) and 1 to 5 screenshots (PNG, JPEG or WebP; see the [rules](#rules)) |
| `screens` | The devices it is made for: `phone` for phones and tablets, `computer`; only those you tried |
| `one_device` | `true` when it should be on one device only, as a background that syncs with another service |
| `permissions` | What it may do, see [Permissions](#permissions) |
| `network`, `network_reason` | The sites it connects to (`["api.example.com", "*.example.org"]`, `["*"]` for any) and why, for the user to read |
| `pages`, `views`, `panels`, `menus`, `dialogs`, `settings`, `background` | The pages of each extension point, see below |
| `themes` | Themes, see [Themes](#themes) |
| `badges` | Its badges: `{filter, sort, css}`; with `filter: true` the filters of Next, the calendar and the recap get a group listing its badges; `sort` names an item in a folder's sort menu (`{"zh": "按象限", "en": "By quadrant"}`) that lists the folder on this device by the badges' `rank` (from API 1.2); `css` is a style sheet in the package, up to 8 KB, for the badges' HTML, see [Content on tasks](#content-on-tasks) (since 1.5) |
| `cards` | Its cards: `{css}`, `css` being a style sheet in the package, up to 8 KB, for the cards' HTML, which may be the badges' own file, see [Cards](#cards) (since 1.5) |
| `sounds` | Its sounds: `[{id, title, file, loudness}]`, played by `nt.ui.sound(id)`, see [Sounds](#sounds) (since 1.9) |
| `shortcuts` | Small windows opened without NextTodo: `[{id, title, icon, file}]`, up to 4, see [Shortcuts](#shortcuts) (since 1.10) |
| `agent` | What it tells agents and NextTodo's AI, its keywords and the actions it offers them, see [For agents](#for-agents) |

A plugin installed from GitHub has the ID `owner/repository`; one installed from a file, `file/` and its English name made into lowercase letters, digits and hyphens (`file/api-test` for `API test`). In the plugin, use `nt.context.plugin` rather than putting it together yourself.

## Extension points

Each extension point names an HTML file. A plugin's interface loads when it shows; its background, as NextTodo opens.

<img src="../../../../docs/images/en/guide-plugin-places.webp" width="560" alt="Above Next, the Pomodoro and Habits panels; a badge with the number of pomodoros on a task's row; the button left of the title opens the sidebar, where the plugins' pages are; Focus on this as a menu item under More at the bottom of a task's details">

| Extension point | How | Where |
|---|---|---|
| Page | `pages: [{id, title, icon, file}]` | In the sidebar, and on a phone under More on the bottom bar, which is the page itself when there is no other (it can be dragged onto the bar to stay) |
| Folder view | `views: [{id, title, icon, file}]` | Beside List and Graph on a folder's page; `nt.context.folder` is the folder |
| Panel | `panels: [{id, at, file, description}]`, `at` being `detail`, `next`, `tray` (since 1.2), `folder`, `calendar`, `done` (since 1.5) or `sidebar` (since 1.6); `description` is optional (since 1.6): a sentence on what it shows, written under the switch users hide the panel with | Under the description in a task's details, above the list in Next, above the list in the desktop app's menu bar mini window (in all three of its views, Next, the agenda and the calendar, loaded as it opens), above the list on a folder's page (`nt.context.folder` being the folder, none at the top), under the month, week, year or timeline in the calendar, above the list in Done, or in the [sidebar](#sidebar) |
| Menu item | `menus: [{id, on, title, file}]`, `on` being `task` or `folder` | In a task's or a folder's menu; it opens the plugin in a dialog |
| Dialog | `dialogs: [{id, file}]` (since 1.2) | Opened by the plugin with `nt.ui.dialog`, over the whole window as NextTodo's dialogs are (a sheet from the bottom on phones); put forms here, not in half of the page |
| Badge | `nt.badges.set(task ID, {text, color, place?, html?})` | On a task's row and in its details, up to 8 characters, drawn by NextTodo; with `html`, drawn as the plugin gives it |
| Mark in the calendar | `nt.marks.set(day, {text, color})` | Under the day's date in the calendar and in date pickers, up to 4 characters, drawn by NextTodo (from API 1.2) |
| Card | `nt.cards.set(name, {title, text, value?, progress?, html?})` | On other plugins' pages (a home page, a dashboard), put there with `<nt-plugin-card>` and drawn by NextTodo (since 1.5) |
| Content in the sidebar | `nt.sidebar.set(page ID, {value?, items?})` | On the page's item in the [sidebar](#sidebar): a value at its right and shortcuts under it, drawn by NextTodo (since 1.6) |
| Shortcuts | `shortcuts: [{id, title, icon, file}]` | In the menu of the app's icon when long-pressed, or of the tray icon, and on cards' buttons: a small window for one thing, without opening NextTodo, see [Shortcuts](#shortcuts) (since 1.10) |
| Settings | `settings: "settings.html"` | On the plugin's page in Settings → Plugins, and from Settings beside its pages' titles |
| Background | `background: "background.html"` | Unseen; runs while NextTodo is open, in one page at a time on each device (on a web page opened over plain HTTP, one in each tab); paused on phones while the app is in the background |

A panel is as tall as what it shows, up to half the screen. A dialog's title bar and close button are NextTodo's.

## The API

Pages have a global `nt`; its full types and notes are in `@nexttodo/plugin` (`types/plugins/api.d.ts`), which your editor shows. A call that fails throws an error with a `code`: `forbidden` (no permission), `invalid`, `not_found`, `conflict`, `too_fast`, `unsupported` (this device can't), `failed`.

| API | What it does |
|---|---|
| `nt.context` | The plugin's own ID (`plugin`), where it shows, on which task or folder, the user, the interface's language (`zh`, `en`), the theme and whether it is dark, the layout (`narrow`, `wide`) and what this device can do (`can.notify`; since 1.2 also `can.notifyActions`, `can.notifyWindow`, `can.paste`, `can.share`, `can.vibrate`, `can.keepAwake`; since 1.3 also `can.location`; since 1.8 also `can.record`, since 1.10 `can.fetch`, since 1.11 `can.pin`; since 1.12 `can.calendar`), in a dialog what it was opened with (`args`, since 1.2), on a page which item of the sidebar it was opened by (`item`, since 1.6, see [Sidebar](#sidebar)), and in a panel in Next or the calendar how the view it is in is now (`view`, since 1.5: `{byFolder}` in Next; `{view, date}` in the calendar, `view` being `month`, `week`, `year` or `time` and `date` the day picked), and what swiping a task row left or right does on this device (`swipe`, since 1.5: `{left, right}`, each `done`, `reschedule`, `move`, `star`, `copy` (since 1.6), `more` or `delete`, `null` where none is set or this plugin can't do it); the `context` event tells of a change |
| `nt.data()` | The data on this device: tasks (with their status, as ready or waiting), folders, dependencies, completions (deleted ones too, with `deleted: true`, no longer counted; a task's `completions` is how often it was done, deleted ones included), shares and people, since 1.2 also attachments `attachments` (without their files, which `nt.files.read` reads), and with `read` the account's settings `prefs`, the plugins `plugins` (built in and installed, `{id, name, version?, on}`, `on` being whether it is on on this device) and AI's jobs `ai_jobs`; needs `read`, except for the plugin's [own folders](#the-plugin-s-folders); where the user chose a [scope](#permissions), only what is in those folders |
| `nt.on(event, listener)` | Listens to [events](#events); returns how to stop listening |
| `nt.apply(ops)` | Makes changes, the [ops](https://github.com/JunieXD/NextTodo/blob/main/docs/api.md#改动) of the API to tasks, folders, dependencies, tags and completions (`task.*`, `folder.*`, `dep.*`, `tag.*`, `completion.*`: a completion can have its day changed, be deleted and restored, and `completion.undo` takes back the latest, with `write` and no scope), all or none, undone in one step; an ID made otherwise than by `nt.id()` is turned down at once; so is adding or moving something into an archived folder (`archived_at`, its own or that of one around it), unless an op before it in the same change restores the folder; needs `write`, except when changing only the plugin's own folders. Since 1.2 also attachments (`attachment.update`, `attachment.delete`, with `attach`), the account's settings (`prefs.set`, with `settings`), sharing (`share.*`, with `share`) and AI's jobs (`ai_job.*`, with `ai` and `write`, and AI on on this device), which need these permissions in its own folders too; `share.*` goes on its own, straight to the server: it needs a connection and returns once the server has it, this device's data following as it syncs, and what this device hasn't synced yet (a folder just made, say) the server doesn't know. In a repeat, `cycle_from`, `weeks`, `nth`, and `days` with `legal`, since 1.5 |
| `nt.id()` | An ID for a new task or folder (a UUIDv7, the only kind the server takes); don't use `crypto.randomUUID()` |
| `nt.storage` | The plugin's own data: `get`, `set`, `remove`, `keys`; JSON values (not `null`: `remove` deletes), up to 5 MB (1 MB before 1.13), synced to the user's devices |
| `nt.badges` | `set(task ID, {text, color, place?, html?, rank?, times?})` puts a badge on a task, `color` being `primary`, `error`, `warn` or `neutral`; `place: "title"` puts it right after the title on the task's row, where a long title is cut short first (from API 1.2), `"end"` at the row's right end and `"below"` in a strip as wide as the row under it (since 1.5), and without it, it goes with the tags; `html` is how the plugin draws it, up to 1024 bytes, see [Content on tasks](#content-on-tasks) (since 1.5); `rank`, a 32-bit integer, negative too, is what the task sorts by where the user lists a folder by this plugin's badges, the smallest first, and orders the badges in the filters (from API 1.2); `times` is what it says of each time of a repeating task, see [Content on tasks](#content-on-tasks) (since 1.11); `null` takes it off; `set({task ID: badge or null, …})` sets several at once; `list()` lists those it put |
| `nt.marks` | `set(day, {text, color})` puts a mark on a day in the calendar, the day being `YYYY-MM-DD` and `color` as a badge's; `null` takes it off; `set({day: mark or null, …})` sets up to 1000 days at once; `list(from, to)` lists those it put on those days. 2000 days a plugin at most; a day with a tag's calendar mark or several plugins' shows one, the tag's first, then by the order the plugins were installed (from API 1.2) |
| `nt.notify` | `schedule({id, at, title, body, actions, card, window, open})` sends a notification on this device when it is due, `cancel(id)` takes it back, `list()` gives those still scheduled (from API 1.2); needs `notify`, see [Notifications](#notifications) |
| `nt.ui` | `open(ID)` opens a task or folder, `toast`, `confirm`, `pickTask`, `pickFolder` and `pickDate` show NextTodo's pickers (`pickDate({value})` starting on that day, since 1.11), `pickLook` the colour and icon dialog folders have (since 1.2), `choose` a dropdown menu under an element, `openUrl` opens a site in the browser once the user agrees, and since 1.11 another app's link too (`obsidian://…`), `close` closes the plugin's dialog (in one `dialog` opened, `close(result)` hands the result back), `onBack` registers a level to [go back](#going-back) from (since 1.2), `sidebarSwipe(on)` lets a swipe to the right over the plugin's page open the sidebar on phones too, off until turned on: best on, but for a page swiped or dragged sideways as a whole; inputs and what scrolls sideways keep their own swipes (since 1.13), `dialog(ID, {title, args})` opens a dialog of the plugin's own and gives what it hands back, `null` when it is dismissed, its arguments and result JSON of up to 100 KB each (since 1.2), `pickTime({at, value, optional})` NextTodo's time picker, giving `HH:MM`, starting at the next five minutes without a `value`, an empty string for “no time” with `optional`, or `null` when closed on the `value` it started from (since 1.2), `go(page, options)` opens “接下来” (`"next"`), the calendar on a day (`"calendar"`, `{date}`), “已完成” (`"done"`), the search with words filled in (`"search"`, `{text}`) a plugin's page (`"page"`, `{id, plugin, item}`, its own without `plugin`, `item` being which one in the [sidebar](#sidebar), since 1.6) or another plugin (`"plugin"`, `{id}`, as tapping its notification does: its first page, or its page in “插件” where it has none) and since 1.10 a [shortcut](#shortcuts) (`"shortcut"`, `{id, plugin, item}`, `item` since 1.11), `showKeyboard()` brings Android's keyboard up once you have focused a field (since 1.10), `quickAdd({text, folder})` opens quick add with the text filled in, adding to `folder` when given, `swipe(task ID, "left" or "right", {at})` does what swiping a task row that way does on this device, the menus of Later and More under element `at`, all but copying the title and More with `write`, `sound("done")` plays the sound of a task done, also `"unlock"` and `"clear"`, as the user's done sound and theme have them, and since 1.9 the plugin's own [sounds](#sounds) (these four since 1.5; `go` and `quickAdd` first close the panels the plugin is in, its dialogs and settings alike, and aren't for the background). A page has one picker, menu, `pickTime` or `dialog` open at a time: asking for another meanwhile gives `null` at once |
| `nt.filter` | The filters of “接下来” and the calendar on this device: `get("next")` and `get("calendar")` give one, `set(page, filter)` replaces it, as the user picking in the filter dialog does; in the format of a saved filter without its `name`: `{folders, except_folders, starred, tags, except_tags, badges, except_badges}`, and since 1.6 `due` (`today` for overdue or due today, `tomorrow`, `week` for the next 7 days, `none` for no due date; the calendar doesn't filter by it) and `direct` (`true` leaves out subfolders), and since 1.10 `days` (how many days `week` is, 7 if left out) and `undated` (`true` lists those with no due date too), any left out, `{}` being everything; the `filter` event comes as one changes. For example, a panel above “接下来” drawing a row of tags that filter it when tapped. Needs `read`, not with a scope. Since 1.5 |
| `nt.actions` | `handle(action ID, handler)` implements an action for agents in the background, see [For agents](#for-agents) |
| `nt.format` | Writes dates and due dates as NextTodo does: `date("2026-11-27")` is "Nov 27", `due(due, true)` "5 days left", and from 1.4 a due date with a span "Dec 21 14:00–15:00"; `markdown(text)` turns Markdown into HTML as a task's description shows it |
| `nt.dates` | NextTodo's own reckoning of days, as its lists and calendar have it, with no permission: `next(repeat, due, today)` the due date after one done that day, `null` after the last time, and for one repeating by the hour or minute (`unit` is `hour` or `minute`), which counts from the moment it is done; `times(due, from, to)` each day between two days (both in) it is due, as the calendar shows; for a due date with a time span both give the due day alone, its start as far before it as `from` in the due date is; `day(date)` that day's lunar date, festival, solar term and day off or working day (`holiday` is `off` or `work`), in the region the settings have for days off. Since 1.2 |
| `nt.files` | `read(attachment ID)` reads an attachment's file as a `Blob`; needs `read`, except in its own folders. `attach(task ID, file, name)` uploads a file and adds it to the task, giving the attachment's ID, named as one added in the app is (a photo's system-made name, or none, becomes a numbered one), up to 20 MB, returning once made on this device, the file uploaded as it syncs; needs `attach`. `open({accept, multiple})` asks the user for files, giving a list of `File`s, empty when they cancel; `save(file, name)` asks the user to keep a file, a download on the web; for both, see [This device](#this-device) below. Since 1.2 |
| `nt.device` | `copy(text)` copies; `paste()` reads the text on the clipboard, `null` with none, needs `clipboard`; `share({title, text, url, files})` uses the system's sharing; `vibrate(ms)` vibrates 1 to 5000 ms; `keepAwake(on)` keeps the screen on while the plugin shows; `location()` gives the rough location `{latitude, longitude}` to two decimals (about a kilometre), needs `location`, since 1.3; `record({seconds})` records sound, giving `{file, stop, cancel}`, needs `microphone`, since 1.8; `calendars()` and `events({calendars, from, to})` read the system's calendars, need `calendar`, since 1.12; `storage` keeps data on this device alone, used as `nt.storage`, up to 20 KB, not synced, emptied when the plugin is rolled back or removed and installed again. See [This device](#this-device). Since 1.2 |
| `nt.history(options)` | The history, as agents' `log` has it: newest first, `{limit, before}` to page back, `batch` for one batch in full, `plugin` for what one plugin did, `deleted` for those that deleted; needs `read`, not with a scope. Since 1.2 |
| `nt.undo(batch)` | Undoes a batch of `nt.history`, as the history does, online; gives the batch undoing it, `null` when nothing was left to undo; needs `undo`, not with a scope. As in the history, except in plugins' folders: what is in hidden ones stays, and view-only ones of other plugins can't change. Since 1.2 |
| `nt.cards` | `set(name, {title, text, value?, progress?, html?})` puts up a card for other plugins to put on their pages, see [Cards](#cards); `null` takes it down; `set({name: card or null, …})` sets several; `list()` lists those put up. 8 at most for a plugin. Since 1.5 |
| `nt.sidebar` | `set(page ID, {value?, items?})` puts a value and shortcuts on the page's item in the sidebar, `null` takes them off, `get(page ID)` reads them back, see [Sidebar](#sidebar). Since 1.6 |
| `nt.plugins` | Other plugins' public data: `keys(plugin ID)`, `get(plugin ID, key)`, see [Designing the data](#designing-the-data); `cards()`, the cards of the plugins on this device, see [Cards](#cards) (since 1.5); needs `read`, not with a scope. Since 1.2 |
| `nt.ai` | `complete({system, messages, images, json, thinking})` answers with the model the user has in use for AI, giving `{text, json?, usage?}`; `thinking` is `off`, `low` or `high`, the config's when left out. `available()` gives the model in use, `{model, images}`, `null` with none set up. Needs `ai`, see [Calling AI](#calling-ai). Since 1.2 |
| `nt.fetch` | The browser's `fetch`, made by NextTodo for you: it reads sites that allow no cross-origin requests too, such as calendar servers and `.ics` addresses. Needs `network`, see [Requests to other sites](#fetch). Since 1.10 |
| `nt.auth` | `signIn(authorization address)` asks the user to sign in to an account on another site, giving what the site sends back; `redirect` is the callback address to register with the site. Needs `network`, see [Signing in to other sites](#signing-in-to-other-sites). Since 1.3 |
| `nt.backup()` | gives the same file as Export backup in Settings, `{name, file}` (a `.tar`, `file` a `Blob`): the account's tasks, attachments, settings and plugin data, without folders others share, for plugins that back up to a cloud drive; works in the background too. Throws `failed` when the server can't be reached, `too_fast` while the last one isn't done. To restore, the plugin hands the file it downloaded to the user with `nt.files.save`, who picks it in Import backup. Throws `unsupported` in local mode, the devices paired with a computer in local mode included. Needs `backup`, not with a scope chosen. Since 1.3 |

On each device, a plugin writes (`nt.apply`, `nt.storage`, `nt.badges`, `nt.marks`, `nt.cards`, `nt.sidebar`, `nt.notify`) at most 60 times a minute, each call counting once: badge many tasks in one call.

```ts
import type { Badge, TaskId } from "@nexttodo/plugin";

// Badges on the tasks due today and not done yet, off those no longer due today, in one call
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
const badges: Record<TaskId, Badge | null> = {};
for (const { task } of await nt.badges.list()) badges[task] = null;
for (const t of (await nt.data()).tasks) {
  if (t.due?.date === today && (t.status === "ready" || t.status === "waiting")) badges[t.id] = { text: "Today", color: "warn" };
}
await nt.badges.set(badges);
```

For working out "today", see [Pitfalls](#pitfalls).

### Content on tasks

A badge can carry some HTML (since 1.5), which a task's row and its details draw in place of its `text`: the progress of a checklist, the stage a task is at. Its look goes in a style sheet in the package, named in `plugin.json` as `"badges": {"css": "badges.css"}`, for all its badges, up to 8 KB. Give `text` all the same: screen readers, the phone widgets and the filters use it.

```ts
// A progress bar under the task's row, by the checklist in its description
const badges: Record<TaskId, Badge | null> = {};
for (const { task } of await nt.badges.list()) badges[task] = null;
for (const t of (await nt.data()).tasks) {
  const items = [...t.description.matchAll(/^\s*[-*] \[( |x)\]/gim)];
  if (!items.length) continue;
  const done = items.filter((m) => m[1] !== " ").length;
  const width = Math.round((100 * done) / items.length);
  badges[t.id] = { text: `${done}/${items.length}`, color: "primary", place: "below", html: `<div class="bar"><div style="width: ${width}%"></div></div>` };
}
await nt.badges.set(badges);
```

```css
/* badges.css */
.bar { height: 4px; margin-top: 4px; border-radius: 2px; background: var(--nt-surface-high); overflow: hidden; }
.bar > div { height: 100%; background: var(--nt-primary); }
```

- Each badge is drawn in a shadow root of its own, its styles reaching only what is inside; one on the row is at most a line of text tall, one `below` three, the rest cut off.
- Only the tags that lay out text stay (`span`, `div`, `b`, `i`, `img`, `progress`, `meter` and the like), with `class`, `style` and `data-action`; scripts and all else go, and pictures can only be `data:image/` ones. Since 1.6 you can also draw with `<svg>` written right in it: shapes, text and gradients, with no links, animations or anything from elsewhere. Nothing in the styles loads anything from the web: of what has `url(`, only `data:` stays, and `@import`, `@font-face` and rules with `:host` go. The colours and fonts of the theme variables can be used, as `var(--nt-primary)`.
- Clicks: elements with `data-action` can be clicked, the background hearing `badge.action` with `{task, action}`; a click elsewhere opens the task as before. It takes a background. When it can't be done, throw an error: since 1.11 the user is told, as with [buttons on a card](#card-buttons).
- Where it says something else of each time of a repeating task (since 1.11), give `times` by their due dates: a birthday is 79 this year and 80 the next, as the calendar shows it next year, and right on once this one is done. 60 days at most, `text` standing for the others; for those in it these words are drawn, not `html`.

```ts
// The background: ▶ on the row starts a pomodoro for that task
nt.on("badge.action", ({ task, action }) => {
  if (action === "start") void start(task);
});
```

```ts
// A birthday each year, for 20 years to come; `nt.dates.times` works each out by how it repeats, by the lunar calendar too
const last = `${Number(t.due.date.slice(0, 4)) + 20}${t.due.date.slice(4)}`;
const times = Object.fromEntries((await nt.dates.times(t.due, t.due.date, last)).slice(0, 60).map((d) => [d, `${Number(d.slice(0, 4)) - born} y`]));
await nt.badges.set(t.id, { text: "Birthday", color: "primary", place: "title", times });
```

### Cards

A plugin can put up a few cards (since 1.5) for home pages, dashboards and the like to put on their pages: how long the pomodoro timer focused today, today's check-ins. Cards are kept and synced as badges are, so other plugins draw them without waiting for yours to load.

```ts
// The one putting it up: again with each pomodoro done
await nt.cards.set("today", { title: "Pomodoro", value: `${count}`, text: `Focused ${minutes} minutes today`, progress: Math.min(count / goal, 1) });
```

```ts
// The one showing it (with read): the cards the user chose from nt.plugins.cards()
const chosen = ((await nt.storage.get("cards")) ?? []) as { plugin: string; name: string }[];
for (const { plugin, name } of chosen) {
  const card = document.createElement("nt-plugin-card");
  card.setAttribute("plugin", plugin);
  card.setAttribute("name", name);
  grid.append(card);
}
```

- A card has a `title` (up to 20 characters, on one line), `text` (up to 200, lines and all), a `value` written large (up to 12), `progress` (0 to 1) and `html` (up to 16 KB, 4 in 1.5), and since 1.11 `later` ([what it says later](#card-later)) and `tasks` ([the tasks it is of](#card-tasks)), and since 1.13 `rows` ([a list of its own](#card-tasks)); 8 at most for a plugin. Screen readers read the `title`, `value` and `text`, with `html` too.
- `<nt-plugin-card>` draws it in the current theme: on a card as `<nt-card>`'s, its title, value, text and progress bar; as wide as where it is and as tall as what it shows, unless given a height. Clicked, it opens the plugin that put it up. Where there is no such card (not installed, turned off, taken down), nothing is drawn. Once the user has limited your plugin to some [folders](#permissions), other plugins' cards can't be drawn: their place says why, and the rest of your page goes on. Your own always are.
- With `html`, that alone is drawn, by the rules of [Content on tasks](#content-on-tasks), its styles in `plugin.json` as `"cards": {"css": "cards.css"}`, which may be the badges' own file; see [Designing a card](#card-design). Elements with `data-action` (since 1.7), `data-open` (since 1.9), `data-task`, `data-done` (since 1.11) and the like are buttons, see [Buttons on a card](#card-buttons).
- To draw it yourself, take what `nt.plugins.cards()` gives: its `html` and `css` are cleaned, and drawn together in a shadow root they look as NextTodo draws them. As cards change, `data` comes.
- Cards are synced, their writes counting with the 60 a minute: don't change one every second; write a countdown as when it ends. When several devices record, work them out again in the background from time to time: see "Several devices writing" in [Designing the data](#designing-the-data).
- Cards show in widgets too: the phone's "Plugin card" widget shows the one the user picked, the "Plugin cards" view of the computer's menu bar panel and desktop widgets shows them all, but for those the user unticks. Since 1.11, as the user taps a button on your page, `await nt.cards.pin("today")` puts one on the home screen or the desktop and tells whether it did: on phones the home screen asks the user, on computers NextTodo does. iPhones, the web and Linux have none of it: look at `nt.context.can.pin` first, and leave the button out where it is `false`. Agents read them with `cards`.

#### Designing a card {#card-design}

With `html`, how the card looks is all yours, rings, bar charts and calendars included; the same card is drawn on other plugins' pages, in the computer's panel and desktop widgets and, since 1.6, in the widget on a phone's home screen (Android and HarmonyOS). It can have buttons too, which do things without opening the app, see [Buttons on a card](#card-buttons). Say a ring with today's minutes on the left and the week's in seven bars on the right, the ring alone where it's narrow:

```ts
const [goal, days] = [120, [50, 75, 25, 100, 60, 0, 90]]; // minutes, the last one today
const today = days.at(-1)!;
const top = Math.max(goal, ...days);
const html = `<div class="week">
  <svg class="ring" viewBox="0 0 36 36">
    <circle cx="18" cy="18" r="15" fill="none" stroke="var(--nt-rail)" stroke-width="4"/>
    <circle cx="18" cy="18" r="15" fill="none" stroke="var(--nt-primary)" stroke-width="4" stroke-linecap="round" pathLength="100" stroke-dasharray="${Math.min(100, (100 * today) / goal)} 100" transform="rotate(-90 18 18)"/>
    <text x="18" y="21" font-size="9" text-anchor="middle">${today}</text>
  </svg>
  <div class="bars">${days.map((m) => `<div style="height: ${(100 * m) / top}%"></div>`).join("")}</div>
</div>`;
await nt.cards.set("week", { title: "Focus this week", value: `${today} min`, text: `This week: ${days.reduce((a, b) => a + b)} min`, html });
```

```css
/* cards.css */
.week { display: flex; align-items: center; gap: 14px; height: 100%; }
.ring { flex: none; width: 64px; }
.ring text { fill: var(--nt-text); font-weight: 600; }
.bars { flex: 1; display: flex; align-items: flex-end; gap: 6px; height: 64px; }
.bars div { flex: 1; min-height: 3px; border-radius: 3px; background: var(--nt-chart-1); }
.bars div:last-child { background: var(--nt-primary); }
@container (max-width: 170px) {
  .week { justify-content: center; }
  .bars { display: none; }
}
```

- Write colors as theme variables, for light, dark and other themes alike; charts have `--nt-chart-1` to `--nt-chart-5`. The variables for corners (`--nt-radius-button` and the like) are there on cards since 1.7; for older versions give a fallback: `var(--nt-radius-button, 10px)`.
- Cards are as wide as where they are, and a phone's widget can be resized: lay one out by its width with `@container` (since 1.6), the usual look outside it, as phones with an old engine don't know it. In a phone's widget the card is the whole page, so for one too low write `@media (max-height: 100px)`.
- `height: 100%` on the outermost element fills a phone's widget. In the quick window and desktop widgets on computers, and on other plugins' pages, a card is as high as its content, and making the window larger only makes it wider, so give a chart a height of its own.
- For a background or picture across the whole card, have the outermost element reach into the padding around it (since 1.6), in place of `height: 100%` above; the card cuts the corners round:

  ```css
  .full {
    box-sizing: border-box;
    min-height: calc(100% + 2 * var(--nt-card-padding-y));
    margin: calc(-1 * var(--nt-card-padding-y)) calc(-1 * var(--nt-card-padding-x));
    padding: var(--nt-card-padding-y) var(--nt-card-padding-x);
    background: linear-gradient(135deg, var(--nt-chart-1), var(--nt-chart-4));
  }
  ```
- In a phone's widget it is a picture, so animations stand still; put the card up again and it is drawn anew, on Android with the app closed too.
- Write `title`, `value` and `text` all the same: screen readers read them, and where `html` can't be drawn they and the progress bar are what shows. So it is in older versions of the app; on HarmonyOS once a card changes with the app closed, until the app is next opened; and on Android for a few seconds, once the widget was just placed or your plugin updated.

#### Buttons on a card {#card-buttons}

There are three kinds: one opens a page of yours, one a small window, and one does something at once.

**Opening a page**: since 1.9, an element with `data-open` in the `html`, the `id` of one of the pages in `plugin.json` (`nt.cards.set` fails with any other), opens that page when tapped, with no second tap once your plugin is open. With `data-item` too (up to 64 characters), the page reads that from `nt.context.item`, as for an item in the [sidebar](#sidebar). Say a card of notes, where "+" starts one and each opens itself:

```ts
const safe = (s) => s.replace(/[&<]/g, (c) => `&#${c.charCodeAt(0)};`); // A title may have < and & in it
const html = notes.map((n) => `<div data-open="main" data-item="${n.id}">${safe(n.title)}</div>`).join("") + `<span data-open="main" data-item="new" aria-label="New note">＋</span>`;
await nt.cards.set("notes", { title: "Notes", text: `${notes.length} notes`, html });
```

```ts
// On the page
const show = (item) => (item === "new" ? write() : item ? read(item) : list());
show(nt.context.item);
nt.on("context", (c) => show(c.item)); // Another tap on the card with the page already open
```

It takes no background, and works in widgets (HarmonyOS's too), in the menu bar panel and on other plugins' pages. Older versions of NextTodo don't know it: a tap is one on the card, opening your first page. So for this alone, leave `api` as it is.

**Opening a small window**: since 1.10, an element with `data-shortcut`, the `id` of one of the [shortcuts](#shortcuts) in `plugin.json`, brings that up: for what takes a few words or a choice, on Android without leaving the home screen. It works wherever the one above does. Since 1.11 it can have a `data-item` too, which the window reads from `nt.context.item`: each of a few habits has a "+" bringing up the same window, which logs the one tapped.

**Opening a task, or marking it done**: since 1.11, an element with `data-task`, a task's ID, opens its details, wherever `data-open` works. One with `data-done` marks the task done as tapping its circle does, with no background of yours, but with `write`; it works where `data-action` below does. A repeating task needs `data-due` too, the due date it has as you draw the card: without it a tap does nothing, and once that time is done, a card left behind doesn't tick off the next one. Nor does it tick off a task outside the folders the user picked for your plugin.

```ts
const row = (t) => `<div class="row"><i data-done="${t.id}"${t.due ? ` data-due="${t.due.date}"` : ""} aria-label="Complete"></i><span data-task="${t.id}">${safe(t.title)}</span></div>`;
```

After that your background hears `changed` on computers as ever; on Android, with the app closed, it is loaded for this and hears `card.refresh`. Draw the card again on both.

**Doing something without opening the app**: since 1.7, an element with `data-action` is a button in Android's widgets and in the computer's menu bar panel and desktop widgets, for checking in a habit, or starting and pausing a timer. Your plugin's background does it, hearing `card.action`. Say a card counting glasses of water:

```ts
// The script of background.html; `day()` is today, `YYYY-MM-DD`
// A key for each tap, 1 or -1, which add up to the glasses: taps on two devices all count, where a total in one key loses some
async function cups() {
  const keys = (await nt.storage.keys()).filter((k) => k.startsWith(`cup:${day()}:`));
  const taps = (await Promise.all(keys.map((k) => nt.storage.get(k)))) as number[];
  return Math.max(0, taps.reduce((a, b) => a + b, 0));
}

async function putCard() {
  const n = await cups();
  const html = `<div class="cups"><b>${n}</b>${n ? `<span data-action="less" aria-label="One less">−</span>` : ""}<span data-action="more" aria-label="One more">＋</span></div>`;
  await nt.cards.set("cups", { title: "Water", value: `${n}`, text: "Glasses today", html });
}

nt.on("card.action", async ({ action }) => {
  if (action === "more" || (await cups()) > 0) await nt.storage.set(`cup:${day()}:${nt.id()}`, action === "more" ? 1 : -1);
  await putCard();
});
nt.on("card.refresh", putCard);
await putCard();
```

```css
/* cards.css */
.cups { display: flex; align-items: center; gap: 8px; height: 100%; }
.cups b { flex: 1; font-size: 1.8em; }
.cups span { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: var(--nt-surface-container); }
.cups span:last-child { color: var(--nt-on-primary); background: var(--nt-primary); }
```

- You hear `{card, action}`: `card` is the card's name and `action` what you wrote in the attribute; to say which item it is about, write that in too (`check 0193…`). It takes a background; without one, or in an older NextTodo, a tap is one on the card, opening your plugin. For buttons alone, leave `api` as it is: with 1.7, older versions couldn't install your plugin.
- Having changed the data, put up the new card with `nt.cards.set` yourself: only then does the user see a change. Return a promise that settles when all is done: on a phone the app may be closed and the background loaded for this tap alone, and it can stop at any time after, so leave nothing to a `setTimeout`. It has 8 seconds.
- On one device, several taps in a row come one at a time, the next once you are done with the last, so reading and then writing loses none. For taps on several devices, some of them offline, record each thing under a key of its own: see "Several devices writing" in [Designing the data](#designing-the-data).
- Have a button say what it does, not "toggle": `check …` while not checked in, `clear …` once it is. The card may have been drawn minutes ago; do as it says, and a double tap doesn't undo itself.
- When it can't be done, throw an error that tells the user why: `throw new Error("A focus session is on already; end it first")`. Since 1.11 it shows where the button was tapped, after your plugin's name. Say nothing, and all the user sees is a button that does nothing.
- A background loaded for a tap has no window, and `nt.ui.confirm` and the like don't show: for what can't be taken back or needs a choice, open a page of yours with `data-open`.
- Make buttons easy to hit: at least 32 wide and high, with room between them. Give those with only a symbol an `aria-label`, which screen readers read.
- They do nothing in HarmonyOS's widgets, where a tap opens your plugin: no web page runs there without a window. Nor on other plugins' pages, where a click may be that plugin's own.

#### Cards that change with time {#card-later}

With the app closed your background isn't running, and the card stays as it was. While one of your cards is on an Android home screen, the background hears `card.refresh` once midnight has passed and as one of your plugin's [notifications](#notifications) comes (since 1.7; loaded for it if the app is closed): put up the card as it is now, as in the example above. No one calls at other times, so write a countdown as "Until 15:25", not as the minutes left; on computers the background keeps running, and once a minute is enough.

Where you know beforehand what it says from when on, write it all at once since 1.11: 1 to 12 in `later`, in order of `at` (Unix milliseconds). NextTodo changes the card then, with the app closed too. A timetable, say:

```ts
const says = (c) => ({ title: "Classes", value: c.time, text: `${c.name}, ${c.room}`, html: draw(c) });
await nt.cards.set("next", {
  ...says(today[0]),
  later: [...today.slice(1).map((c, i) => ({ at: today[i].end, ...says(c) })), { at: today.at(-1).end, title: "Classes", text: "Done for today" }],
});
```

It comes up to ten minutes late on Android where exact alarms aren't allowed, and up to five on HarmonyOS.

#### Cards with a list {#card-tasks}

In a phone's widget a card is a picture, which doesn't scroll. Give a long list of tasks as `tasks` (up to 40 IDs, since 1.11), and the user can pick your card under "What it shows" of a Next widget: it lists them in your order, to scroll, tick off and open, on HarmonyOS too. Those done are left out, with nothing for you to do.

What is not a task goes in `rows` (up to 40, since 1.13), listed before the tasks and looking like them. Today's habits, say:

```ts
await nt.cards.set("today", {
  title: "Today's habits", value: "1/2", text: "1 to check in",
  rows: [
    { id: "water", title: "Drink water", text: "12 days in a row", value: "3/8", done: false, open: "habits" },
    { id: "run", title: "Run", done: true, open: "habits" },
  ],
});

// In the background: a circle was tapped
nt.on("card.action", async ({ action, item }) => {
  if (item) await checkIn(item, action === "check"); // change the data, then put up the card with nt.cards.set
});
```

- The `id` (up to 64 characters) is whatever you know the row by, no two alike on a card, `title` takes up to 100 characters, `text`, in small print under it, 60, and `value`, at the end of the row, 12, each on one line.
- A row with `done` has a circle: tapped, your background hears `card.action` with `check` or `uncheck` as the `action` and the row's `id` as the `item`. The circle turns at once, and then shows what the card you put up says; put up none, and it turns back. The rest is as for [Buttons on a card](#card-buttons): it takes a background, and an error thrown says why it couldn't be done.
- The row itself opens the page `open` names (a page's `id` in `plugin.json`), which reads the row's `id` from `nt.context.item`; without it, your plugin.
- On HarmonyOS a tap on the circle opens the row too. Older versions don't know `rows` and show the rest of the card as ever, so leave `api` as it is.

### Sidebar {#sidebar}

Each page of a plugin has an item in the sidebar, which phones open with the button left of the title and computers always show. Since 1.6 a plugin can add to it, in two ways that go together.

**A value and shortcuts**: you give the text and NextTodo draws it, without waiting for your plugin to load, the same on every device.

```ts
// In the background or on a page, as your data changes; "main" is the page's id in plugin.json
await nt.sidebar.set("main", {
  value: "90 min",
  items: [
    { id: "paper", title: "Thesis", value: "50", icon: "pen", color: "purple" },
    { id: "words", title: "Vocabulary", value: "40", color: "orange" },
  ],
});
```

```ts
// On the page: which one opened it; a context event as another does
const show = () => draw(nt.context.item ?? "all");
show();
nt.on("context", show);
```

- `value` is at the right, up to 12 characters. `items` holds 20 at most, which the user can fold away; `id` is yours, up to 64 characters, no two the same; `title` up to 30 characters; `icon` and `color` are as folders have them, a color alone showing as a dot, and both are optional.
- When the user goes to another one on your page, call `nt.ui.go("page", { id: "main", item: "words" })` for the sidebar to follow.
- Take an `item` you don't know, a project deleted since, say, as none, and show everything.
- Don't change it every second: write when a countdown ends, and put numbers that tick in a panel. When several devices record, work it out again in the background from time to time: see "Several devices writing" in [Designing the data](#designing-the-data).

**A block of your own**: a panel with `at` set to `sidebar` in `panels` of `plugin.json`, its content your web page, written like any other panel.

```json
"panels": [{ "id": "month", "at": "sidebar", "file": "month.html", "description": { "zh": "本月的小月历", "en": "This month" } }]
```

- It goes under your page's item at first; users drag it elsewhere or turn it off in "Settings → Pages", where `description` is under its switch.
- The sidebar is narrow, about 260 px on phones; on computers users drag it wider or narrower, down to about 160: lay it out by its width, without fixed sizes.
- Phones load it anew each time the sidebar opens, so keep it small and quick; keep how it last was in `nt.device.storage`, draw that first and then update it.
- Open something else with `nt.ui.go` or `nt.ui.open`, and the sidebar closes by itself on phones.

### Shortcuts {#shortcuts}

Something done in passing, without opening NextTodo: logging an expense, jotting a note, checking in. Since 1.10, in `plugin.json`:

```json
"shortcuts": [{ "id": "add", "title": { "zh": "记一笔", "en": "Log expense" }, "icon": "add.svg", "file": "add.html" }]
```

Users open it from:

- Android: the menu the app's icon has when long-pressed, from where it can also be dragged onto the home screen as an icon of its own. The window comes up from the bottom, over the app in use.
- iPhone and iPad: the menu the app's icon has when long-pressed; NextTodo opens first, then the window in it.
- Computers: the menu of the menu bar (tray) icon, in the mini window.
- Everywhere: [buttons](#card-buttons) on cards, and `nt.ui.go("shortcut", { id: "add" })` on your own pages. On HarmonyOS and the web these two are all there is. Since 1.11 both can say which item it is for (`data-item`, `item`), which the window reads from `nt.context.item`.

In it is your HTML; its title and close button are NextTodo's:

```html
<input id="amountInput" type="number" inputmode="decimal" placeholder="Amount" />
<nt-button id="saveButton">Log</nt-button>
```

```ts
amountInput.focus();
nt.ui.showKeyboard(); // a page can't bring Android's keyboard up by itself
saveButton.onclick = async () => {
  await nt.storage.set(`log:${nt.id()}`, { amount: Number(amountInput.value), at: Date.now() });
  nt.ui.toast("Logged");
  nt.ui.close();
};
```

- Call `nt.ui.close()` once what you write with has returned: the page stops as the window closes. Writing works offline too, and is sent later.
- On iPhone, iPad and Mac a script can't focus a field as the window opens, a limit of the system: the user taps it first, so put it where it can't be missed.
- Keep it small and fast: only what this one thing needs, drawn without waiting for the network.
- On Android NextTodo may not be running, and so neither is your background: don't count on it going on with something at once. Keep what is to be done, and have the background look for it as it starts. What your [card](#cards) shows of it, today's total say, set here with `nt.cards.set` before closing: the widget changes at once.
- What was typed is still there when the user comes back from copying something in another app; but the window can go at any time, so half-written text may be kept in `nt.device.storage`.
- Up to 4, and menus hold few (Android mostly shows 4 or 5 with quick add among them, iOS 4): put the most used first. Users can turn each off on your plugin's page.
- The icon is as pages' are, drawn white on the tile of NextTodo's icon on Android; iOS takes no icons of an app's own making and shows a puzzle piece.
- Tools that open links, for automation say, can use `nexttodo://shortcut/<plugin ID>/<id>` on phones.

### Events

| Event | Sent when | Heard by |
|---|---|---|
| `context` | `nt.context` changes: the place, language, theme, layout and so on | Pages running, the background too |
| `data` | What it can read changes, from other devices and agents too, and its own `nt.storage`, changed on another of its pages too; without `read`, its own data only | Interfaces on show, not the background |
| `task.created`, `task.completed`, `task.updated`, `task.deleted` | The user adds, completes, changes or deletes a task in this device's interface; with `read`, not with a scope | Pages running, the background too |
| `changed` | What it can read was changed, on whichever device and by whoever, once the server has it and this device has synced it, with `{tasks, folders, by}`: the IDs of the tasks and folders changed (deleted ones too), and `by` is `user` (the user, AI organizing too), `agent` (the user's agents and command line) or `member` (another member of a shared folder); not plugins' changes; with `read`, not with a scope. Since 1.2 | Pages running, the background too |
| `notification` | The user tapped one of the plugin's notifications or a button on it, with `{id, action}`; see [Notifications](#notifications). Since 1.2 | The background |
| `filter` | The filter of “接下来” or the calendar on this device changed, whoever changed it, with `{page, filter}` as `nt.filter.get` gives it; needs `read`, not with a scope. Since 1.5 | Pages running, the background too |
| `badge.action` | The user clicked an element with `data-action` in a badge's HTML, with `{task, action}`; see [Content on tasks](#content-on-tasks). Since 1.5 | The background |
| `card.action` | The user tapped an element with `data-action` on your card in a widget or the menu bar panel, with `{card, action}`; see [Buttons on a card](#card-buttons). Since 1.7. Since 1.13, or the circle of a row of your card's [list](#card-tasks), with its `item` too | The background |
| `card.refresh` | Your card is on an Android home screen, and midnight has passed or a notification of your plugin's came: put up the card as it is now; see [Buttons on a card](#card-buttons). Since 1.7 | The background |

Use `data` to draw again only, not to write. `task.*` leave out changes from other devices, agents and plugins, and missed ones don't come later: work from `nt.data()`, taking events as a hint. `changed` comes once on each device open, and not for changes while the plugin wasn't running: to do something once for each change (syncing it to another service, say), set `one_device` and catch up from the data as it starts. When the whole copy is downloaded again (joining or leaving a shared folder, offline too long), changes don't come one by one as `changed`: the background loads again, and catches up as it starts.

### Notifications

`nt.notify.schedule({id, at, title, body, actions, card, window, open})`: `id` is yours, and scheduling the same `id` again replaces the one before; `at` is in Unix milliseconds, up to 30 days ahead, and one before now (such as `Date.now()`) is sent now; `title` is up to 100 characters and `body` up to 500, plain text. A plugin can have 20 scheduled on a device at most. `nt.notify.list()` lists those still scheduled on this device: when a background starts again, compare against it to find those it asked for before and no longer wants. Each notification says which plugin it is from, and tapping it opens the plugin's first page, or since 1.11 the one `open: {page, item}` names, on that item, which the page reads from `nt.context.item`; where the user hides notification content, it shows only the plugin's name.

`actions` are the notification's buttons (since 1.2), two `{action, title}` at most: `action` is yours, 1 to 32 characters, each once in a notification; `title` is 1 to 20 characters; both are one line, not blank. A button opens NextTodo (not on a computer's card), and the background hears the `notification` event `{id, action}`; tapping the notification itself opens the plugin's page, and the background hears it too, with `action` `null`. A notification tapped goes away. A background not running hears it once it has loaded; not once that notification has been cancelled or replaced by a new one. A plugin with buttons needs a background. The buttons are on Android's and iOS's notifications and on the pop-up card on computers: check `nt.context.can.notifyActions`; elsewhere the notification comes without them, as it does where the user hides notification content.

Where the user has "Pop-up reminders" on, on computers and Android, a notification pops up on a card as NextTodo's reminders do, staying until dealt with, and on computers showing in Do Not Disturb too: for what has to be seen on time, like the end of a Pomodoro or a habit to check in. For a message that can wait, like "sync done", give `card: false` (since 1.2) to send a notification only.

For what the user should stop for, like the end of a Pomodoro or time to get up and move, you can give `window: true` (since 1.2): when it's time, the notification comes as usual, and NextTodo's main window opens on the plugin's page in front of the other windows, without taking the focus. Only the apps on Mac and Windows do this; check `nt.context.can.notifyWindow`. It doesn't while an app is full screen for a presentation or a game, while the user is in NextTodo (one of its windows has the focus), nor when a minute or more late (due while the computer slept). Where something is being typed or a dialog is open in the main window, the window still comes to the front but stays on its page. Opening the window isn't tapping the notification: the background doesn't hear `notification`.

The apps send them, the web doesn't: check `nt.context.can.notify` and hide what needs them elsewhere. When the plugin is turned off on the device or removed, or the user signs out, those scheduled and those shown go.

### Going back

When a page has sub-pages or opens a detail, register a level with `nt.ui.onBack(function, {title})`, and the user goes back as elsewhere in NextTodo: the phone's back button and gesture, the back button at the top left of the title bar (on computers, the path above the title; folder views have none there, so give them a back button of your own), and Esc in a dialog. Going back calls the latest level's function and drops the level; `title` goes in the title bar. To go back with your own button, call the function `onBack` returns to drop the level. Up to 20 levels, and the first 100 characters of a title. Since 1.2, in pages, folder views, menu items' dialogs and the plugin's own dialogs.

```js
function openHabit(habit) {
  showDetail(habit);
  const off = nt.ui.onBack(() => showList(), { title: habit.name });
  // Your own back button: drop the level, then go back to the list
  backButton.onclick = () => {
    off();
    showList();
  };
}
```

An Esc the plugin doesn't take (no `preventDefault()`) goes to NextTodo: it closes the dialog the plugin is in, and on computers the task's details too.

### This device

`nt.files.open`, `nt.files.save`, `nt.device.paste` and `nt.device.share` work only while the user is in the plugin (tapped into it, or moved into it with Tab): call them right in the tap's handler, without `await`ing anything first, as the browser counts a tap only for a moment; the plugin has to be showing, not in the background. Otherwise they throw `forbidden`. Show one picker or share sheet per tap: asking for another before the last one returns may throw or never return, depending on the device; wait for it to return and ask the user to tap again.

```js
pasteButton.onclick = async () => {
  const text = await nt.device.paste(); // needs the clipboard permission
  if (text) input.value = text;
};
```

Recording (since 1.8, needs `microphone`) starts only on a tap too. NextTodo does the recording, with a banner at the top saying which plugin it is for, where the user can stop it any time; what was recorded still goes to you:

```js
let recording;
recordButton.onclick = async () => {
  recording = await nt.device.record({ seconds: 120 }); // returns once it is recording; forbidden when the user doesn't allow it
  showRecording();
  const file = await recording.file; // the audio file once it has stopped, null when cancelled
  if (file) await nt.files.attach(task, file, file.name); // needs the attach permission; to play it, <audio> and URL.createObjectURL
};
stopButton.onclick = () => recording.stop(); // or recording.cancel(), to throw it away
```

`seconds` is 600 by default and 1500 at most, after which it stops by itself; on phones it stops too as the user goes to another app, and the screen stays on meanwhile. The file is M4A, or WebM on devices that can't record that: see `file.type`. There is one recording at a time: asking for another meanwhile throws `conflict`; with no microphone, or one another app is using, it throws `failed`, as `nt.context.can.record` says only that the device can record at all.

To read what is in the phone's own calendars (since 1.12, needs `calendar`, reading only):

```js
const calendars = await nt.device.calendars(); // [{id, name, account, color}]; the system asks the user the first time, forbidden when they don't allow it
const events = await nt.device.events({ calendars: [calendars[0].id], from: "2027-01-01", to: "2027-01-31" });
// [{id, occurrence, calendar, title, start: {date, time}, end: {date, time}, location, description, reminders}]
```

Each time of a repeating event is one of its own, with the same `id`, and an `occurrence` telling which it is, the same though that one is moved by itself; other events have none; events in different calendars may share an `id`, so go by it together with `calendar`; an all-day one has no `time`, and its `end` is its last day; `reminders` are how many minutes before the start the system reminds. What was called off, what the user said no to and what NextTodo wrote into the system's calendar itself isn't there. A calendar's `id` is good on this device alone: keep it in `nt.device.storage`. It can be read in the background too, where the user isn't asked: `forbidden` until they allowed it, and `not_found` once the calendar is gone, its account removed say, or on Android its sync turned off; don't take that for everything in it having been deleted.

A recording goes with the view that started it: when the user leaves your page or closes your dialog, turns off or updates the plugin or signs out, it is cancelled and `file` is `null`. To keep it, `stop()` first, and say in your page that leaving throws it away.

What this device can't do is `false` in `nt.context.can` and throws `unsupported`: check it first and hide what can't work. Reading the clipboard and recording can't on HarmonyOS and Linux, sharing can't on Linux and in browsers without the system's sharing, nor share text and files together on HarmonyOS, vibrating can't on computers, keeping the screen on needs the browser's support. `copy`, `open` and `save` work everywhere; some browsers let `copy` only as the user taps too. On a device with no vibration motor (an iPad) `vibrate` does nothing.

### Sounds {#sounds}

A plugin's sounds have a row of their own in "Settings → Sound and haptics", where the user sets how loud they are, or mutes them; at 100% they are as loud as NextTodo's own and every other plugin's. So there is no need for a volume setting in your plugin.

**Having NextTodo play them**: since 1.9, put the files in the package, list them in `plugin.json` as `sounds`, and call `nt.ui.sound(id)` when one is to be heard. However quiet or loud they were recorded, NextTodo makes them equally loud:

```json
"sounds": [
  { "id": "bell", "title": { "zh": "到点", "en": "Time's up" }, "file": "bell.mp3" },
  { "id": "rain", "title": { "zh": "雨声", "en": "Rain" }, "file": "rain.wav", "loudness": 40 }
]
```

```ts
await nt.ui.sound("bell");
const rain = await nt.ui.sound("rain", { loop: true }); // over and over, till stop() or this page closes
rain.stop();
```

- The first is the one the user hears in the settings: put the one that plays most often there.
- `loudness` (1–100, 100 by default) is for a sound meant to be softer than the others, 50 being half as loud. Have ticking or background sound, which goes on, softer.
- The files are MP3 or WAV, up to 1 MB each, 16 at most. One not looping plays for 60 seconds at most. For a loop, use WAV: on iPhones and Macs an MP3 gets a little silence at both ends, and the pause can be heard.
- On the web, in a browser, a page can be heard only once the user has clicked it, a rule of browsers; a single sound asked for before then isn't played, then or later, and a loop starts once it can be heard.

**Playing them yourself**: `<audio>`, `<video>` and Web Audio work too, the audio put into the page (`npm run build` turns what is imported into `data:`), or, with `network`, from the sites named (`<audio src="https://…">`, since 1.5); it stops as the page closes. These follow the level the user sets too, with no code of yours, but aren't made equally loud, and can't be tried in the settings; `<audio>` and `<video>` get no louder over 100%, and on iOS don't follow it at all. So use `nt.ui.sound` where you can.

### Calling AI

`nt.ai.complete` answers with the model the user has in use in Settings → AI; the key and the API address stay out of the plugin's reach. `messages` is the chat, the user's last: put the answers so far in to ask on. `images` are pictures (PNG, JPEG, WebP, GIF, each up to 5 MB, at most 10 and 20 MB together); when the model doesn't have “Read images” on it throws `unsupported`, which `available()` tells beforehand. With `json: true`, say the JSON's shape in the prompt: an answer that is JSON comes in `json` too, one that isn't only in `text`.

```js
const { json } = await nt.ai.complete({
  system: 'Think of three next steps for this, and output only JSON: {"steps": ["..."]}',
  messages: [{ role: "user", content: task.title }],
  json: true,
});
```

A plugin has one call at a time: calling again before the last is answered throws `too_fast`, as do more than 60 calls an hour or 300 a day; a call is waited for 5 minutes at most. Where AI is off on the device it throws `forbidden`; with no model set up, offline, or when the API fails or takes too long, `failed`. Calls are billed by the user's own provider, and each goes into the usage, where the plugin's page shows the user how many tokens it took: don't call it over and over in the background.

### Requests to other sites {#fetch}

With `network`, a plugin can reach the sites in `network` with the browser's `fetch`; but where a site doesn't let other sites read it (CORS), there is no reading the answer: so it is with calendar servers (CalDAV), the `.ics` addresses of calendars and many others. Since 1.10 there is `nt.fetch`, made by NextTodo for you, called as the browser's and giving the same `Response`:

```js
const res = await nt.fetch("https://caldav.icloud.com/", {
  method: "PROPFIND",
  headers: { Authorization: `Basic ${btoa(`${user}:${password}`)}`, Depth: "0", "Content-Type": "application/xml" },
  body: '<propfind xmlns="DAV:"><prop><current-user-principal/></prop></propfind>',
});
if (!res.ok) throw new Error(`It answered ${res.status}`);
const xml = new DOMParser().parseFromString(await res.text(), "application/xml");
```

- The request goes from the user's server; from the device itself where the app is used without one. On the web without a server no one can make it for you and it throws `unsupported`: look at `nt.context.can.fetch` first.
- Only to the sites in `network`, over `https://`; where a site sends you on to another or gives its address, that one has to be there too (iCloud's calendars are at addresses like `p12-caldav.icloud.com`: write `*.icloud.com`), or it throws `failed` or `forbidden`. A server doesn't connect to sites on its own network unless its admin allows that.
- Any method; all of the answer's headers can be read but `Set-Cookie`; what the user is signed in to in their browser isn't sent.
- It throws errors with a `code` as the other calls do, their `message` fit to show: `forbidden` for a site not in `network`, `failed` when it can't be reached, hasn't answered in 60 seconds or answers with more than 20 MB. An answer that isn't 2xx is no error: look at `res.ok`.
- Up to 300 a minute for all of a user's plugins, `too_fast` past that. To sync, ask first whether anything changed (`ETag`, `ctag`, `sync-token`), and fetch nothing if not.
- Where a site does allow cross-origin requests, `fetch` is still the shorter way.

### Signing in to other sites

`nt.auth.signIn` asks the user to sign in to an account on another site (OAuth 2.0 authorization code with PKCE), for plugins that import from other to-do apps, back up to cloud drives and the like. NextTodo only opens the site's sign-in page and takes the result back; exchanging and refreshing tokens and calling the site's API the plugin does itself, which needs `network`.

- Register an app with the site, with `nt.auth.redirect` (`https://juniexd.github.io/NextTodo/oauth/`) as the redirect address, the same on every platform and server. With Microsoft register it as a single-page application (refresh tokens last 24 hours); with Dropbox add `token_access_type=offline` for long-lived access. Google doesn't work: with a web redirect address it must be a web application, whose token requests need the client secret, which Google requires to be kept confidential, so it can't go in a published plugin.
- The authorization address carries `client_id`, `scope`, `response_type=code`, the PKCE `code_challenge` (`S256`) and `redirect_uri`; NextTodo fills in `state`. It must be HTTPS, its site in `network` and `redirect_uri` `nt.auth.redirect`, or it throws `invalid`.
- Once the user confirms, NextTodo opens the sign-in page in the system's browser (a new tab on the web); after signing in and agreeing the user comes back to NextTodo, and the plugin gets what the site sent: `{code}`, or `{error, error_description}`. It gets `null` when the user cancels, doesn't come back within 10 minutes, or the plugin calls `signIn` again. The plugin isn't told when the user cancels in the browser, so don't disable the sign-in button while waiting: tapping it again ends the last one.
- Exchange `code` with the PKCE verifier for tokens. Keep tokens every device needs in `nt.storage` (synced with the account, not encrypted), ones for this device only in `nt.device.storage`.
- Only in the plugin's pages, panels and dialogs; in the background and in the desktop's menu bar mini window it throws `unsupported`. `crypto.subtle` is there only on HTTPS pages and in the apps: on a server over plain HTTP the web page can't work out `code_challenge`, so ask the user to use the app or an HTTPS address.

```js
// Signs in to a personal Microsoft account (consumers; organizations for work or school accounts, registered for those), giving the tokens; null when canceled, throwing when it fails
async function signInToMicrosoft() {
  const CLIENT_ID = "the app ID registered with Microsoft";
  const verifier = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const site = "https://login.microsoftonline.com/consumers/oauth2/v2.0";
  const url = new URL(`${site}/authorize`);
  url.search = new URLSearchParams({
    client_id: CLIENT_ID, response_type: "code", redirect_uri: nt.auth.redirect,
    scope: "Tasks.Read offline_access", code_challenge: challenge, code_challenge_method: "S256",
  }).toString();
  const back = await nt.auth.signIn(url.href);
  if (!back) return null;
  if (!back.code) throw new Error(back.error_description ?? back.error);
  const res = await fetch(`${site}/token`, {
    method: "POST",
    body: new URLSearchParams({ client_id: CLIENT_ID, grant_type: "authorization_code", code: back.code, redirect_uri: nt.auth.redirect, code_verifier: verifier }),
  });
  if (!res.ok) throw new Error(`Token request failed: ${res.status}`);
  return res.json(); // { access_token, refresh_token, expires_in }
}

// The button stays enabled while waiting: tapping it again signs in anew, and only the last one's result is kept
let latest = 0;
document.querySelector("#sign-in").addEventListener("click", async () => {
  const mine = ++latest;
  try {
    const tokens = await signInToMicrosoft();
    if (tokens && mine === latest) await nt.storage.set("microsoft", tokens);
  } catch (e) {
    if (mine === latest) nt.ui.toast("Sign-in failed. Please try again.");
  }
});
```

## Permissions

Ask only for what you use; calls without the permission fail. Installing and updating show the user what a plugin asks for, and a version asking for more permissions or sites, or a background for the first time, waits for the user to agree.

| Permission | What it allows | Shown as |
|---|---|---|
| None | Its own interface, `nt.storage`, `nt.badges`, `nt.marks`, `nt.cards`, `nt.sidebar`, its [own folders](#the-plugin-s-folders), themes | |
| `read` | `nt.data()`, task events | Read your tasks, folders and shares |
| `write` | `nt.apply` for tasks, folders, dependencies and tags; includes `read` | Change your tasks and folders |
| `network` | The sites in `network`, over HTTPS only; those that allow no cross-origin requests with [`nt.fetch`](#fetch) (since 1.10) | Connect to api.example.com, with `network_reason` |
| `notify` | `nt.notify` | Send notifications |
| `undo` | `nt.undo`, with `write` too, since 1.2 | Undo changes |
| `attach` | `nt.files.attach`, and `attachment.update` and `attachment.delete` in `nt.apply` (moving one to another task, only one it can read), since 1.2 | Add and delete attachments |
| `settings` | `prefs.set` in `nt.apply`, since 1.2 | Change settings |
| `share` | `share.*` in `nt.apply`, with `read` or `write` too, since 1.2 | Manage sharing: share folders with others and remove members |
| `ai` | `nt.ai`; `ai_job.*` in `nt.apply`, and `attachment.update` handing a file to a request (with `job_id`, `attach` too), these two with `write` too, since 1.2 | Use AI: what the plugin hands it, tasks perhaps among it, goes to the AI service you set up, billed by your provider |
| `clipboard` | `nt.device.paste`, since 1.2 | Read the text on the clipboard |
| `backup` | `nt.backup`, since 1.3 | Read a full backup: all tasks, attachments, settings and other plugins' data |
| `location` | `nt.device.location`, since 1.3 | Get your approximate location |
| `microphone` | `nt.device.record`, since 1.8 | Record with the microphone |
| `calendar` | `nt.device.calendars`, `nt.device.events`, since 1.12 | Read the system's calendars |

Shared folders keep their members' permissions: a plugin can't change a folder its user can only read.

For plugins asking for `read` or `write`, the user can choose a **scope** when installing and on the plugin's page: all tasks, or some folders (with their subfolders). With folders chosen:

- `nt.data()`, `data` events and `nt.files.read` have only what is in them and in the plugin's own folders, not the tasks at the top; folders whose parent it can't read are at the top (`parent_id` is `null`); pickers list only those, the plugin's panels, menu items and folder views show only on those tasks and folders, and badges go only on those tasks; there's no `ai_jobs`.
- `nt.apply` can change only those, and elsewhere only what follows from that: tasks waiting on a task it completes become ready, and dependencies between tasks elsewhere and a task it deletes, or a task or folder it moves into or out of a shared folder, go. Global `tag.*` ops aren't allowed: change tags with `task.update`; nor is `completion.undo`, while `completion.delete` removes only the completion record, leaving the task's status and due date as they are. Attachment ops and `nt.files.attach` reach only those tasks; `share.*` isn't allowed, as sharing goes straight to the server and counts its folders as they are there; nor is `ai_job.*`, as AI puts tasks in and moves them to folders of its choosing; `prefs.set` is as before.
- `nt.history`, `nt.undo` and `nt.plugins` throw `forbidden`, and `task.*` and `changed` don't come: read `nt.data()` again on `data` events.

The plugin runs as before, seeing less: don't count on the top or any folder being there.

## Designing the data

Decide where the data goes before you start, and you will redo less later.

**Use NextTodo's data first.** Tasks, folders, tags, dependencies, start and due dates, repeats, completions and descriptions (Markdown, with checkboxes) are already there. What can be written as these, write as these with `nt.apply` rather than keeping a copy of your own in `nt.storage`: the user's other devices, undo, history, agents, the people a folder is shared with and other plugins all see and use it, and the data stays when the plugin is removed. Keep what NextTodo has no meaning for on the plugin's side, tied to NextTodo's data: for reading progress, a book is a task, and the page it is read up to goes in `nt.storage`, keyed by the task's ID.

| To keep | Where | For example |
|---|---|---|
| The user's own tasks, the plugin offering another view of them or a quicker way | The user's folders: read with `nt.data()`, write with `nt.apply`; needs `read`, `write` | A board, an Eisenhower matrix |
| Tasks the plugin makes for the user, who then looks after them | The plugin's `edit` [folder](#the-plugin-s-folders) | The tasks of a revision plan made in one go |
| Tasks the plugin makes for the user to look at only | The plugin's `view` folder | Weekly reports, statistics |
| The plugin's inner data that can be written as tasks | The plugin's `hidden` folder | Habits and each check-in |
| What can't be written as tasks | `nt.storage` | The plugin's settings, focus sessions, the page a book is read up to |
| What belongs to this device alone | `nt.device.storage` | The width a pane was dragged to, the view picked on this device |
| A little state on a task for people to see | `nt.badges` | The number of pomodoros, "Today" |
| A little state on a day for people to see | `nt.marks` | A check-in's "✓", the day's pomodoros |
| How it is now, for other plugins to put on their pages | `nt.cards` | The minutes focused today, today's check-ins |
| What to see and tap without opening the page | `nt.sidebar` | The minutes focused today, the groups of habits |

**IDs**

- Make the IDs of new tasks and folders with `nt.id()` (a UUIDv7, the only kind the server takes), not `crypto.randomUUID()`.
- Never use a deleted ID again: deleting can be undone, and an ID used twice puts undo, sync and history out of step. To replace a task, make a new one.
- Refer to tasks and folders by ID, not by number or title, and don't put IDs inside other text: when the data is imported into another account, the IDs kept as they are become the new ones.

**One action, one `nt.apply`.** Its changes take effect together or not at all, and the user undoes them in one step. Split over several `nt.apply` calls, an error halfway leaves half done, and undoing takes several taps. `nt.apply` returns once the changes are made on this device; syncing comes after. Not with `share.*`: see the table above.

**Several devices writing**

- When several devices write the same `nt.storage` key, the last to reach the server wins, and what was written offline gets there once back online. So keep one thing in a key, not a whole list or a count: when two devices each record one, the later whole replaces the earlier.
- For something to be recorded once (a pomodoro ending, say), give it an ID fixed when it starts, and write one record keyed by that ID: written from several devices and pages, it is still the same value under the same key. Count from the records rather than keeping a count.
- What you work out from the records for people to see (`nt.badges`, `nt.marks`, `nt.cards`, `nt.sidebar`) is synced too. A device records something offline, and once it is online the records come together, but what is shown is still what one device worked out before, for someone to write anew. Do it in the background: work it out as the background loads and once a minute after that, and write only what differs from what is there (`nt.sidebar.get`, `nt.cards.list` and the like); still don't write on `data`. Every device has to work out the same, or they keep undoing each other: devices may be in different time zones, so write in each record the day it counts for (`YYYY-MM-DD`) rather than sorting them into days by the time zone each time, and keep which day the figure of "today" is of, leaving it alone when that is a later day already.
- For what should happen on one device only (syncing with another service, say), set `"one_device": true` in `plugin.json`.

**Data for other plugins**

- Keys in `nt.storage` starting with `public:` other plugins can read with `nt.plugins.get(plugin ID, key)`, not write. Since 1.2.
- Write what is for other plugins under such keys, such as the minutes focused each day or a week's check-ins; put the format in `DEVELOPMENT.md`, and change the key's name when it changes.
- What is only for people to see (the minutes focused today, the check-ins so far) goes on a [card](#cards): other plugins put it on their pages without knowing your format. `public:` keys are for what other plugins work with.
- Reading them: a plugin not installed, or not written yet, gives `undefined`, and yours runs on; one turned off on this device can still be read.

## The plugin's folders

A plugin can have folders of its own to keep its tasks in. NextTodo looks after those tasks as ever (repeats, completions, undo), and the plugin decides whether the user and agents see them and can change them. Since API 1.1.

```ts
import type { PluginOp } from "@nexttodo/plugin";

/** Adds a habit to the plugin's hidden folder of habits: the one made before, or one made in the same change */
export async function addHabit(title: string) {
  const { folders } = await nt.data();
  const mine = folders.find((f) => f.plugin?.id === nt.context.plugin && f.plugin.access === "hidden" && f.name === "Habits");
  const folder = mine?.id ?? nt.id();
  const ops: PluginOp[] = mine ? [] : [{ op: "folder.create", id: folder, name: "Habits", access: "hidden" }];
  await nt.apply([...ops, { op: "task.create", id: nt.id(), title, folder_id: folder }]);
}
```

- A `folder.create` with `access` makes the folder the plugin's, and its `access` can't change later; the folders and tasks in it are the plugin's too, those the user puts there included. In `nt.data()` such a folder has `plugin: {id, access}`, and `nt.context.plugin` is the plugin's own ID: `folders.filter((f) => f.plugin?.id === nt.context.plugin)`.
- `access` says what others than the plugin (the user, agents, other plugins) can do:

  | `access` | In NextTodo | What others can do | For example |
  |---|---|---|---|
  | `edit` | Shown as usual | As in any folder | The tasks a revision plan made, which the user then adjusts |
  | `view` | Shown as usual | Look only, as a read-only member of a shared folder | Weekly reports, statistics |
  | `hidden` | Not shown | Nothing | Habits and check-ins |

- Reading and writing its own folders needs no permission: `nt.data()` always has them and all in them, and only them without `read`; `nt.apply` changing only them needs no `write`. Folders others share with the user are not its own, even made by the same plugin: they go by permissions and scope. A plugin with `read` looking for its own `edit` or `view` folder leaves them out: `!shares.some((s) => s.folder_id === f.id && s.owner !== user.id)` (`shares` and `user` are in `nt.data()` too); `hidden` ones can't be shared and need no such check.
- With `show`, an `edit` or `view` folder chooses where in NextTodo its tasks appear (since 1.2); everywhere without it:

  | In `show` | Appears in |
  |---|---|
  | `tree` | The folder tree and folder pages, the attachments page, search, Completed and recaps, the folders in folder pickers and filters, `@` in quick add; agents' `tree`, `ls` and `search` |
  | `next` | Next, the Next widget and tray panel, the app icon's number; agents' `next` |
  | `calendar` | The calendar and calendar widget, calendar subscriptions, writing to the system calendar; agents' `agenda` |
  | `reminders` | Reminders and the daily digest, emails and pushes |

  `folder.create` and `folder.update` both take it, only the plugin itself can change it, and `null` sets it back to everywhere; whether it has `tree` is set when the folder is made, for good. A timetable plugin, say, makes its classes as tasks in a `view` folder with `show: ["calendar", "reminders"]`: they are on the calendar and remind the user on all their devices, and are not in the folder tree or Next. The user can't complete a task in a `view` folder: with `next` or without, it is not in Next, and its reminders have no Complete. Opening such a task shows its details as usual; to show more there, use a `detail` panel. A folder whose `show` lacks `tree` has no folder page, and `nt.ui.open` can't open it.
- NextTodo treats a `hidden` folder as if it weren't there: it is not in the folder list, Next, the calendar, search, widgets, the daily digest, reminders, the app icon's number or history, agents' tools don't see it, and other plugins can't read it even with `read`, unless it is opened to them (see below). It can't be shared, nor take what AI makes. To remind the user, make another folder whose `show` has `reminders` for the tasks to remind of, or use `nt.notify`, which sounds on this device only.
- Tasks in a `hidden` folder are wholly the plugin's, their description too: what the core has no field for (how many times a week for a habit, say) can go in it, made, synced and imported along with the task, and kept as it is when the plugin is rolled back. Put no IDs of other tasks or folders in it: an import gives them new IDs, and those in a description stay as they were.
- `view` and `hidden` folders, and those whose `show` lacks `tree`, are made at the top level only, can't be moved, and hold no other plugin folders; what is in them can't move out, nor anything from outside move in, only between the plugin's folders of the same `access` and `show`. A folder without `tree` can't be shared, as a `hidden` one can't. To change `access`, or whether it has `tree`, make a new folder and make the tasks again in it, with new IDs. The user can move an `edit` folder elsewhere, and it is still the plugin's.
- Folders side by side can't share a name, and `nt.apply` fails with `conflict` if they would: an `edit` or `view` folder is compared with the user's top-level folders, a `hidden` one or one whose `show` lacks `tree` only with the plugin's other such folders.
- Dependencies don't cross into `hidden`: a task in a `hidden` folder links only with tasks in the plugin's `hidden` folders.
- A `hidden` folder can be opened to other plugins (from 1.5), the user and agents still not seeing it: give `plugins` in `folder.create` or `folder.update`, `"read"` for other plugins to read it, `"write"` for them to change its tasks, times done, dependencies and subfolders too, `null` to take it back. Only the plugin that made it changes that, and the folder itself (its name, `plugins`, deleting it). Reading takes `read` and writing `write`, a plugin with a scope reaches neither, and its `api` must be 1.5 or later. Habits, say, opens its check-ins for reading, and a heatmap plugin reads them instead of keeping its own copy. The plugin reading finds the folder in `nt.data()` by `f.plugin.id` and its name; the plugin opening it says in its `DEVELOPMENT.md` what is in it, and the reader runs on when it finds nothing.
- When the user undoes a plugin's changes, `access` holds: those in `view` can't be undone, and those in `hidden` aren't in history.
- Removing the plugin deletes its `hidden` folders with its data (kept if the user chose to keep the data, to go on with when it is installed again); `edit` and `view` folders stay, as ordinary folders, one whose `show` lacked `tree` renamed to “name copy” should the user have one of its name.
- The data is still the user's: backups, exports and the API include the plugin's folders.

## For agents

Agents (Claude Code, Codex and the like, through NextTodo's API, command line or MCP) don't change a plugin's data or `hidden` folders themselves: they run actions the plugin offers, as a person uses the plugin's interface. Whatever agents should be able to do, offer as actions. Since API 1.1; needs a background.

NextTodo's own AI uses these actions too: when the user writes "I'm on page 80 of Dune" in AI add or AI organize, it puts forward running `read_to`, which happens once the user confirms and can be undone as a whole. Actions are all it takes; there is nothing else to write for it.

```json
"permissions": ["read"],
"background": "background.html",
"agent": {
  "about": { "zh": "记录每本书读到第几页。书是带“读书”标签的事项。", "en": "Keeps the page each book is read up to. Books are the tasks tagged Reading." },
  "keywords": { "zh": ["书", "读到"], "en": ["book", "page"] },
  "actions": [
    {
      "id": "read_to",
      "description": { "zh": "记下一本书读到了第几页", "en": "Logs the page a book is read up to" },
      "params": {
        "type": "object",
        "properties": { "book": { "type": "string", "description": "The book's title, or its task ID" }, "page": { "type": "integer", "minimum": 1 } },
        "required": ["book", "page"]
      }
    },
    { "id": "books", "description": { "zh": "列出所有的书、它们的 ID 和读到第几页", "en": "Lists every book, its ID and the page read up to" }, "params": { "type": "object" }, "changes": false }
  ]
}
```

```ts
// background.ts
// Books are the tasks tagged Reading; progress is kept under a book's task ID, so the key changes with the ID when imported into another account
const books = async () => (await nt.data()).tasks.filter((t) => t.tags?.includes("Reading"));

nt.actions.handle("read_to", async (args) => {
  const { book, page } = args as { book: string; page: number }; // args were checked against params
  const found = (await books()).find((t) => t.id === book || t.title === book);
  if (!found) throw new Error(`There is no book called "${book}"`);
  await nt.storage.set(found.id, page);
  return { book: found.title, page };
});

nt.actions.handle("books", async () =>
  Promise.all((await books()).map(async (t) => ({ book: t.id, title: t.title, page: (await nt.storage.get(t.id)) ?? null }))),
);
```

- `about` tells agents what the plugin does and how to use the data they can see; it is optional. Each action in `actions` is `{id, description, params, changes?, queue?}`: `id` is 1 to 32 lowercase letters, digits and `_`; `description` says what it does and when to use it, in Chinese and English; `params` is the JSON Schema of its arguments, an object, which NextTodo checks `args` against before handing them over.
- `changes: false` makes a read-only action, which read-only tokens can run too; while it runs, the writes of the plugin's background, and its scheduling and cancelling of notifications, fail, its other pages going on as usual.
- One with `queue: true` waits on the server while the user has no device with NextTodo open, and runs once one opens, for up to 7 days; the agent only hears that it is queued. Read-only ones can't queue. Ones that don't queue fail then, asking the user to open NextTodo.
- An action runs on one of the user's devices with NextTodo open, the plugin on and not locked, and the agent waits up to 30 seconds. A plugin's actions run one at a time; when one hasn't returned in 30 seconds, the background loads anew.
- What it returns, JSON up to 100 KB, goes to the agent; so does the `message` of what it throws: say what is wrong and how to put it right.
- Make the changes before returning: from the start of a run until it returns, what the background changes (`nt.apply`, `nt.storage`, `nt.badges`, `nt.marks`, `nt.cards`, `nt.sidebar`) belongs to the run; what it changes after returning doesn't. NextTodo answers the agent once the server has taken or turned down those changes, and tells it the action failed if any didn't take effect. History shows the changes of `nt.apply` as Plugin "Reading" (Claude Code).
- An action and the interface do the same thing with the same code: what the interface doesn't allow, the action doesn't do either.
- `keywords` are the words users go by for this plugin (since API 1.9, optional): NextTodo's AI thinks of the plugin only when its name or one of them is in the text. Up to 20 in each language, 1 to 20 characters each; the words of the name needn't be repeated. In English they match from the start of a word. Leave out words nearly every sentence has, like "today" or "remind".

To have actions used well:

- Take a name as well as an ID for a parameter that means one of your things: names are what users say.
- Offer a read-only action with no required parameters that lists what there is, like `books` above. NextTodo's AI looks at it first, to know which book "Dune" is.
- In `description`, say only what it does and when to use it, not how to run it from a command line or to ask the user first: confirming is NextTodo's part. Nor take request IDs or a confirmation to be typed out: NextTodo runs each action asked for only once.
- Offer an action for everything your pages can add or change; otherwise telling AI about it does nothing.
- Write `message` in words the user understands: when an action they confirmed fails, they are shown it as it is.

## Pitfalls

- "Today" is in this device's time zone, or in the one the user has fixed, which `new Date()` and `Intl` already go by in a plugin (`Temporal.Now` doesn't: give it `Intl.DateTimeFormat().resolvedOptions().timeZone`). Build `YYYY-MM-DD` from `getFullYear()`, `getMonth()` and `getDate()`; `toISOString()` gives the date in UTC, a day off in Beijing before 8 in the morning. A page showing "today" draws itself again when the day changes: the data hasn't changed, so no `data` comes. Timers may stop while the phone app is in the background, so rather than a timer for midnight, compare the date every minute and on coming back to the front (`visibilitychange`).
- Use `data` to draw again only, not to write: the plugin's own writes bring it too, and writing again then never stops. Take `task.*` as a hint only: see [Events](#events).
- When drawing again, leave buttons and clickable rows that haven't changed alone, the text in them too (`if (b.textContent !== text) b.textContent = text`): one replaced between press and release gets no click. That happens when someone types and then clicks "Save", say, and the box's `blur` draws the page again.
- Don't poll: draw again on `data`. When the settings page changes `nt.storage`, the plugin's other pages on show get `data` too: read it again there. Keep background timers to a minute or longer.
- Don't fix corners: blocks of content go in `<nt-card>`, progress bars and chips as in the filters are `<nt-progress>` and `<nt-chip>` (since 1.4), and what you draw yourself takes `--nt-radius` (cards), `--nt-radius-button` (buttons) or `--nt-radius-small` (fields). A fixed `border-radius` doesn't match NextTodo in the Plain and Paper themes; only dots and circles, which stay round in every theme, are fixed.
- To do something as the app opens (fetch the weather, say): do it as the background loads, and again on `visibilitychange` when `document.visibilityState` turns `visible`, which is coming back to the front; on phones the background usually doesn't load again then. Back online while open, it gets `online`: do it again then too. Keep when you last asked in `nt.device.storage`, and ask again only after a while, half an hour say.
- Badges don't go by themselves: pass `null` when a task no longer fits, checking `nt.badges.list()` for those you put. Badge many tasks in one call, not one `set` each; a call takes up to 1000, as `nt.apply` takes up to 1000 ops, 8 MB as JSON at most.
- A plugin writes (`nt.apply`, `nt.storage`, `nt.badges`, `nt.marks`, `nt.cards`, `nt.sidebar`, `nt.notify`) at most 60 times a minute on each device, each call counting once.
- Every write to `nt.storage` sends the key's whole value to each of the user's devices, and counts toward their cloud drive's traffic if they sync through one. Keep the values you write often small: split records into a key per day or per record and write only the one that changed, and write nothing when nothing changed.

## Writing pages

- Scripts, styles and pictures go into the page (`npm run build` does it); don't load scripts from the internet.
- For sound, see [Sounds](#sounds).
- Forms in a page can't be submitted: use a button's click and the Enter key in an input (check `e.isComposing`, so as not to cut an input method short).
- Build the interface with the components NextTodo puts in the page, which look and work as NextTodo's and are drawn in the user's theme of the moment (corners, edges and shadows, how checkboxes and switches look), and moving as NextTodo's do when pressed, hovered or switched, with nothing to write for each theme. Plain `input` and `textarea` already look like NextTodo's, and a plain `button` has the colours and corners of NextTodo's main buttons, without their edges and shadows, so cells and circles you draw with it need only a background of their own; for a button like NextTodo's use `<nt-button>`; for a dropdown use `<nt-select>`, as a plain `select` opens the system's list.

  | Component | For | Attributes, slots and events |
  |---|---|---|
  | `<nt-card>` | A group (since 1.2): a small title above, a card, small print below; put `<nt-row>`s in it; holding `<nt-task>`s alone, each is a small card of its own where the theme's task rows are (since 1.3) | `label`; slot `note` |
  | `<nt-button>` | A button | `variant`: `tonal`, `text`, `danger`; with an icon alone, `aria-label` (since 1.11), which screen readers read |
  | `<nt-row>` | A row of a list | `clickable`, `chevron`; slots `sub`, `end` |
  | `<nt-switch>` | A switch | `checked`; `change` |
  | `<nt-segmented>` | A segmented choice, `<option>`s inside | `value`; `change` |
  | `<nt-select>` | A dropdown, `<option>`s inside | `value`; `change` |
  | `<nt-stepper>` | A number | `value`, `min`, `max`, `step`; `change` |
  | `<nt-time>` | A time, opening NextTodo's time picker (since 1.2) | `value` (`HH:MM`), `optional`, `disabled`; `change` |
  | `<nt-wheel>` | A wheel, `<option>`s inside; a few side by side make a set, as “every [week] [3] days” (since 1.2) | `value`; `change` |
  | `<nt-badge>` | A badge | `color` |
  | `<nt-chip>` | A chip as in the filters (since 1.4); the plugin sets `selected` as it is tapped, one chosen or several | `selected`, `disabled`; `click` |
  | `<nt-progress>` | A progress bar (since 1.4), 6px tall unless styled otherwise | `value`, `max` (default 1), `color`: as `<nt-badge>`'s or a folder colour, the primary colour by default |
  | `<nt-icon>` | An icon | `name` |
  | `<nt-glyph>` | A folder's icon (since 1.2) | `icon`: `briefcase`, `graduation-cap`, `book`, `pen`, `file`, `laptop`, `code`, `flask`, `calculator`, `lightbulb`, `target`, `house`, `cart`, `utensils`, `coffee`, `shirt`, `baby`, `paw`, `heart`, `gift`, `dumbbell`, `bike`, `heart-pulse`, `pill`, `wallet`, `piggy-bank`, `plane`, `car`, `map-pin`, `music`, `camera`, `palette`, `gamepad`, `star`, `flag`, `rocket`, `trophy`, `wrench`, `leaf`, `users`; `color`: `red`, `orange`, `amber`, `yellow`, `lime`, `green`, `teal`, `cyan`, `blue`, `indigo`, `purple`, `pink`, `brown`, `gray` or `#rrggbb`; `size` |
  | `<nt-empty>` | An empty state | `icon`; slot `sub` |
  | `<nt-task>` | A task's row as the lists have it, with `read`; with `swipe` it swipes left and right as the lists' rows do, as set on this device (since 1.5) | `task`: the task's ID; `swipe` |
  | `<nt-plugin-card>` | A [card](#cards) another plugin put up, with `read`; clicked, it opens that plugin (since 1.5) | `plugin`: the plugin's ID, `name`: the card's |
  | `<nt-markdown>` | Markdown as a task's description shows it | `text`; with `checkable`, checkboxes can be ticked, and `change`'s `detail.text` is the new text, for the plugin to save |
  | `<nt-editor>` | The box a task's description is written in (since 1.5): grows with its text, shows formats as they are written, Enter goes on with a list, Tab indents, a row of checklist, list, numbering, indent, undo and text format (since 1.11) buttons below, an undo of its own | `value`, `placeholder`; `insert(text)` puts text in at the cursor, as a step of undo; `tools` sets the row, as `check bullet number outdent indent bold mark strike italic underline \| undo done` (those after `\|` on the right; the five formats since 1.11), other names being the plugin's own buttons, an `<nt-icon>` or a few words in the slot of that name, which send `tool` with `detail.name` when clicked; `input`, `change`, `done` |
- As in NextTodo, dragging or double-clicking picks out no text, except in inputs, editable places and `<nt-markdown>`; give other text that should be selectable and copyable `user-select: text`.
- For colours, text sizes, corners and spacing, use the theme variables starting with `--nt-`: `--nt-surface`, `--nt-surface-low`, `--nt-surface-container`, `--nt-surface-high`, `--nt-group`, `--nt-text`, `--nt-text-variant`, `--nt-outline`, `--nt-outline-variant`, `--nt-primary`, `--nt-on-primary`, `--nt-primary-container`, `--nt-on-primary-container`, `--nt-success`, `--nt-warn`, `--nt-on-warn`, `--nt-error`, `--nt-error-container`, `--nt-press`, `--nt-mark` under highlighted words (since 1.11), `--nt-chart-1` to `--nt-chart-5` for charts, the 14 such as `--nt-color-red` for folders' preset colours (since 1.2), `--nt-selection` and `--nt-on-selection` for what is selected, `--nt-inverse-surface`, `--nt-on-inverse-surface` and `--nt-inverse-primary` for the toasts' background, text and button, `--nt-rail` for the rail, `--nt-graph-ready`, `--nt-graph-waiting`, `--nt-graph-done` and `--nt-graph-edge` for the graph's nodes and edges (since 1.3), and `--nt-font`, `--nt-font-size`, `--nt-font-weight` (API 1.3 or later), `--nt-line-height`, `--nt-space`; shapes as the theme has them (since 1.2): a card's corners `--nt-radius`, edge and shadow `--nt-card-edge` (a `box-shadow` value), its distance from the page's sides `--nt-card-margin` (in a panel the page's root element holds the panel's room around it as `padding`: leave that be, and fill the content's width with `100%`, as `100vw` takes in the room on both sides; a panel is as tall as what it shows, so a height that follows the page's, such as `100vh`, makes it ever taller), where separators in a card start `--nt-separator-inset`, the corners of inputs `--nt-radius-small` and of buttons `--nt-radius-button`, large titles' `--nt-title-font`, `--nt-title-weight` and `--nt-title-tracking`, icons' stroke `--nt-icon-stroke`, cards' frosting `--nt-card-backdrop` (a `backdrop-filter` value). The page then follows the theme, light or dark and the text size.
- Leave the page's background unpainted: NextTodo's own, its glass and the theme's background show through; for a surface use `<nt-card>` or `--nt-group`. On glass, NextTodo paints the same background under plugin pages and folder views, so `<nt-card>` is frosted as NextTodo's cards are; give cards of your own `-webkit-backdrop-filter: var(--nt-card-backdrop); backdrop-filter: var(--nt-card-backdrop)` (Safari before 18 needs the prefix). In panels, settings and menus, and over a picture the user picked, cards are see-through, not frosted.
- What is in `<nt-card>` with `position: absolute` is placed by that card, and what sticks out of the card isn't seen. Give cards of your own `position: relative` too: without it only a frosted card places them, and in another theme they land somewhere else. Keep overlays and messages with `position: fixed` out of cards: a frosted card holds them inside it.
- Style by theme only for what the components and variables can't do (since 1.2): the page's root element has `data-nt-theme` (`default`, `plain`, `paper`, `glass`; a plugin's theme's `base` when one is in use), `data-nt-controls` (whose controls; a plugin's theme can take another's), `data-nt-motion` (as whose dialogs and menus move, since 1.3) and `data-nt-scheme` (`light`, `dark`), and `nt.context.theme` is `{base, controls, motion, dark}` too.

## Themes

Each theme in `themes` is `{id, name, base, light, dark, images, style, fonts, sound, folders, sounds, icons, empty, header, options}`. A theme writes no CSS: it gives values for what NextTodo lets it change, over the built-in theme `base` (`default`, `plain`, `paper` or `glass`), which it keeps for everything it doesn't give. Glass as the base, `images`, `style`, `fonts`, and the title font, accent and gradient below need API 1.2 or later, the primary, selection, toast, rail, chart and graph colours, `folders`, `sounds`, `icons`, `empty`, `header`, `options` and the entries of `style` so marked 1.3 or later.

A plugin with only themes needs no pages. A theme that only changes colours looks much like the built-in ones: give at least a background, `style`, and a picture or two (`header`, `icons` or `images`). Here is a whole one, “Sunset”: a gradient behind the pages, a title font, its own cards and checkboxes, two icons, and a setting sun over the large titles on phones. Starting from the template, replace its `plugin.json` with this (the template's `index.html` and `src/` aren't in `plugin.json`, so they don't go into the package):

```json
{
  "name": { "zh": "落日", "en": "Sunset" },
  "description": { "zh": "晚霞一样的底，圆润的卡片，标题上面一轮落日", "en": "Dusk behind rounded cards, and a setting sun over the titles" },
  "author": { "name": "Your name" },
  "version": "1.0.0",
  "api": "1.3",
  "categories": ["theme"],
  "icon": "icon.svg",
  "screens": ["phone", "computer"],
  "themes": [
    {
      "id": "sunset",
      "name": { "zh": "落日", "en": "Sunset" },
      "base": "default",
      "light": {
        "background-1": "#FFE3CC", "background-2": "#FFD3C7", "background-3": "#F6E4F3", "background-4": "#E6E3FA",
        "surface": "#FFF6EF", "surface-low": "#FCEDE3", "surface-container": "#F8E5D9", "surface-high": "#F3DDD0", "group": "#FFFDFB",
        "text": "#2B1A14", "text-variant": "#5E463C", "outline": "#8A6F63", "outline-variant": "#E6CFC2",
        "warn": "#8A5100", "on-warn": "#FFFFFF", "error": "#BA1A1A", "error-container": "#FFDAD6",
        "accent": "#C2410C",
        "title-font": "Georgia, Songti SC, Noto Serif CJK SC, SimSun, serif"
      },
      "dark": {
        "background-1": "#3B1F2E", "background-2": "#4A2530", "background-3": "#1F1A33", "background-4": "#171629",
        "surface": "#1A141C", "surface-low": "#211A24", "surface-container": "#29212D", "surface-high": "#322936", "group": "#251D29",
        "text": "#F6E9E4", "text-variant": "#D8C4BF", "outline": "#A08D8E", "outline-variant": "#4C3F4B",
        "warn": "#FFB870", "on-warn": "#4A2800", "error": "#FFB4AB", "error-container": "#93000A",
        "accent": "#C2410C",
        "title-font": "Georgia, Songti SC, Noto Serif CJK SC, SimSun, serif"
      },
      "style": {
        "radius": { "card": 22, "control": 20, "dialog": 28 },
        "edge": "shadow",
        "shadow": { "x": 0, "y": 6, "blur": 20, "opacity": 10 },
        "title": { "weight": 700, "tracking": 1 },
        "rows": { "look": "cards", "done": "fade" },
        "checkbox": { "shape": "rounded", "mark": "fill" },
        "bar": { "look": "floating", "marker": "pill" },
        "done": "burst"
      },
      "icons": { "next": "icons/next.svg", "calendar": "icons/calendar.svg" },
      "header": { "light": "images/header.webp", "dark": "images/header.webp" }
    }
  ]
}
```

The icons are two SVG files:

```xml
<!-- icons/next.svg -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 17a6 6 0 0 1 12 0M2 17h20M7 21h10M12 4v3M4 9l2 2M20 9l-2 2"/></svg>

<!-- icons/calendar.svg -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="4"/><path d="M8 2v4M16 2v4M3 10h18"/><circle cx="12" cy="15.5" r="2"/></svg>
```

Draw the picture over the titles as `art/header.svg`; its colours let some of the page through, so one does for light and dark:

```xml
<svg xmlns="http://www.w3.org/2000/svg" width="1170" height="300" viewBox="0 0 390 100">
  <defs><linearGradient id="fade" x2="0" y2="1"><stop offset=".6" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
  <mask id="m"><rect width="390" height="100" fill="url(#fade)"/></mask></defs>
  <g mask="url(#m)">
    <circle cx="292" cy="54" r="30" fill="#FF8A4C"/>
    <path d="M0 66q70-30 150-8t240-14v56H0z" fill="#E98A6B" opacity=".6"/>
    <path d="M0 84q90-26 190-6t200-12v34H0z" fill="#A86C9B" opacity=".6"/>
  </g>
</svg>
```

Pictures are PNG, JPEG or WebP, so turn it into one, then build:

```bash
npx --yes sharp-cli -i art/header.svg -o images/header.webp
npm run build
```

Install `dist/plugin.zip` from the file, then pick the theme in Settings → Appearance.

`light` and `dark` give the same entries, each group all or none of it:

- Colours: `surface`, `surface-low`, `surface-container`, `surface-high`, `group`, `text`, `text-variant`, `outline`, `outline-variant`, `warn`, `on-warn`, `error`, `error-container`, as `#RRGGBB`
- Font: `font`, 1 to 5 font names separated by commas, put before those of `base`; `title-font`, written the same, for the pages' large titles alone
- Accent: `accent`, in place of the accent the user picked while the theme is on; the primary and container colours come from it as from any accent
- Gradient: `background-1` to `background-4`, the colours of the page's top left, top right, bottom left and bottom right corners, with the colours given too
- Primary: `primary`, `on-primary`, `primary-container`, `on-primary-container`, in place of the primary and container colours made from the accent and what is written on them; a theme gives these or `accent`, not both
- Selection: `selection`, `on-selection`, the background and text of selected rows, the side bar's current page, pressed buttons and filters; the bottom bar's current page has them only when marked by `pill` (see `bar`), and the text in selected rows keeps its own colours
- Toasts: `inverse-surface`, `on-inverse-surface`, `inverse-primary`, the background, text and button of the toasts at the bottom
- Rail: `rail`, the rail's line and the dashed circles of what is waiting
- Charts: `chart-1` to `chart-5`, the colours of data in plugins' charts
- Graph: `graph-ready`, `graph-waiting`, `graph-done`, `graph-edge`, the backgrounds of the nodes that can be done, are waiting and are done, and the edges

Primary, selection, toasts, charts and graph come with the colours, as the gradient does; the rail, which nothing is written on, can come alone. Those not given are still worked out from the accent and the colours.

The 14 preset colours of folders go in `folders`, the same in light and dark, such as `{"red": "#C0392B", "blue": "#2E6DB4"}`: `red`, `orange`, `amber`, `yellow`, `lime`, `green`, `teal`, `cyan`, `blue`, `indigo`, `purple`, `pink`, `brown`, `gray`, any of them. Folders, tasks and tags in such a colour, the colour picker and plugins' `--nt-color-*` take the theme's; they are drawn as the user's own colours are, darker or lighter wherever they would be hard to see, so no contrast is checked.

Background pictures go in `images: {light, dark}`: PNG, JPEG or WebP files in the package, 4 MB at most, covering the page under a veil of 30% white in light and 35% black in dark, up to 70% and 65% at the very top, where titles and buttons are; a theme gives either these or a gradient. Over glass, the background is the glass's.

`style` holds for light and dark alike, each entry optional:

| Entry | Values |
|---|---|
| `radius` | `{card, control, dialog}`: cards and the quick add bar 0–28; buttons, segmented controls, fields and menus 0–20 (20 rounds the ends); sheets, dialogs and the computer's reminder cards 0–32 |
| `cards` | `inset`, cards inside the page's edges, or `flush`, edge to edge |
| `edge` | Round the cards: `none`, `line`, or `shadow`, a line and a soft shadow; not over glass |
| `separators` | The lines between rows: `inset`, starting under the text, or `full`, across |
| `controls` | `default`, `plain`, `paper` or `glass`: the checkboxes, switches, markers of what is picked, how they press and move, as a whole from that theme |
| `title` | The large titles, `{weight, tracking}`: a weight from 400 to 900 in hundreds, tracking from −4 to 12 hundredths of the size |
| `icons` | How heavy the icons' lines are: `light`, `regular` or `bold` |
| `rows` | Task rows `{look, density, done}` (this and those below need API 1.3): `look` is `list`, one card with lines between the rows, or `cards`, a small card each; `density` is `compact`, `standard` or `relaxed`, compact rows still 44 high; `done` is how tasks done or given up look: `strike` struck through, `fade` faded or `both` |
| `checkbox` | Check boxes `{shape, stroke, mark}`: `circle`, `rounded` or `square`; lines 1–3 wide; checked is `check` a tick, `fill` filled with a tick or `dot` a solid dot; what isn't given follows `controls` |
| `badges` | Tags and badges on tasks: `tonal`, a light tint, or `outlined`, a fine line round them |
| `text` | Body text `{weight, leading}`: weight 400 or 500, line spacing `standard` or `relaxed`; its size follows the system as ever |
| `bar` | The phone's tab bar `{look, marker}`: `solid` along the bottom or `floating`, a capsule over it; the page it is on marked by `pill`, a tint under its icon, `underline`, a short line under it, or `icon`, its icon and name in the primary colour, as the `controls` mark it without `marker`; with `look` given, glass's Floating tab bar switch is gone |
| `panels` | The sidebar and the details on a computer: `solid` against the window's edges, `floating` apart from them |
| `buttons` | The main buttons (OK, adding): `filled` in the primary colour, `tonal` a light tint, `outlined` a fine line round them |
| `inputs` | Fields, dropdowns and search boxes: `filled` a light tint, `outlined` a fine line round them, `underlined` a line under them |
| `shadow` | Cards' shadow `{x, y, blur, opacity}`, with `edge` set to `shadow` too: `x` −8–8, `y` 0–16, `blur` 0–32 (0 for a hard shadow as in pixel art), `opacity` 0–40 (percent), in the `text` colour; with a small card for each task, a small one under each, as strong and as hard, 3 at most |
| `today` | Today in the calendars and the timeline: `circle` (the default), `square`, `underline`, a line under it, or `outline`, a thin ring; the timeline has no circle to begin with, only `underline` adds a line there |
| `graph` | The dependency graph `{radius, edges, width}`: the tasks' corners 0–20; lines `curved` (the default), `straight` or `elbow`, at right angles; their width 1–3 |
| `motion` | Motion `{look, speed}`: `look` borrows how dialogs, bottom sheets and menus come and go, and their easing, from `default`, `plain`, `paper` or `glass`, the `controls`' without it, while markers of what is picked and switches move as their `controls` draw them; `speed` is how fast all these, those markers, switches and ticking go, 50–150 (percent, 150 the fastest); none of it plays where the system asks for reduced motion, as before |
| `done` | What ticking a task does: `none`, `pop`, a bounce, `burst`, a bounce with a ring of dots bursting out, or `ink`, the tick drawn in one stroke and the title struck through; the `controls`' without it; with a dot for a ticked box (`checkbox.mark` `dot`), `ink` only strikes the title through |

`fonts` lists font files in the package, `[{family, file, weight, style}]`: WOFF2, 4 at most, 4 MB each at most, `weight` from 100 to 900 in hundreds (400 if not given), `style` `normal` or `italic`; `font` and `title-font` name them by `family`. Plugins' pages get them too; the native widgets and notifications use the colours alone; the computer's reminder cards take the colours, the buttons' and checkboxes' style, the dialogs' corners and the fonts named after the package's in `font`, not the background pictures, font files or icons.

A theme whose text can't be read on its backgrounds can't be installed, and `npm run check` says which pair and by how much: `text` on the five surfaces, `text-variant` on `surface` and `group`, `on-warn` on `warn` and `error` on `error-container` need 4.5:1; `text-variant` on the other three surfaces, `error` and `warn` on the five surfaces and `outline` on `surface` and `group` need 3:1 (what is done, hints and notes are written in `outline` mixed with a quarter of `text`); every accent's primary colour needs 4.5:1 on the five surfaces too, and on the accent's container colour (days with completions in the month view) `text` needs 4.5:1 and `text-variant` 3:1; where a theme gives the primary colours, those it gives are checked, and `on-primary` on `primary` and `on-primary-container` on `primary-container` need 4.5:1 too, and `primary`, `error` and `warn` 3:1 on `primary-container` (the dots on those days in the month view), as well as on the month's busiest days (`primary-container` with 24% of `primary` showing through, 14% in dark), where `text` needs 4.5:1, and `text-variant` and `on-primary-container` (festivals and solar terms on those days) 3:1. `selection` is checked as the other three surfaces are (selected rows still show titles, small text and dates), with 3:1 for `outline` (what is done) on it too and 4.5:1 for `on-selection`; `on-inverse-surface` and `inverse-primary` need 4.5:1 on `inverse-surface`; `chart-1` to `chart-5` need 3:1 on the five surfaces; in the graph, `on-primary-container` (the accent's, where the theme gives no primary colours) on `graph-ready` and `text` on `graph-waiting` need 4.5:1, and `error` and `warn` on both of those nodes, `outline` on `graph-done` and `graph-edge` on `surface` 3:1. The gradient's four colours count as `surface` does; over glass, with colours and no background, `text` and `text-variant` need 4.5:1 on the gradient made from the accent too. So light surfaces have to be light enough, and dark ones dark enough with light enough text.

A theme can also bring a completion sound (API 1.2 and later): `sound` names an MP3 or WAV file in the package, 200 KB at most, of which the first 3 seconds play. While the user has the theme on, the "Sound when done" setting gets a "Theme sound" choice, which plays it once picked. A theme of a sound alone, without colours or a font, is fine too, with `{}` for `light` and `dark`.

From API 1.3, the sounds can be written `sounds: {done, unlock, clear}`, each as `sound` is: `done` is `sound`, and a theme gives one of the two; `unlock` plays when ticking a task unlocks tasks of the user's (as the snackbar then says), `clear` when everything Next lists is done, in place of the sound the user picked. Those two play only once the user turns on "Theme's other sounds" under "Sound when done", off by default.

From API 1.3, a theme can also bring icons and decorative pictures:

- `icons`: such as `{"add": "icons/add.svg"}`, replacing NextTodo's icons by the names below; those not given stay. As a plugin page's icon, only the SVG's shape is taken, drawn in the text's colour, in the line width you drew (`style.icons` only changes those not replaced). Folders' own icons stay.
- `empty`: the picture over what is said when Next has nothing to do, a folder or Done has no tasks, or a search found nothing, 160×160 at most.
- `header`: a strip above each page's large title on phones, as wide as the page and 120 high at most, scrolling away with it; not on pages whose title stays at the top (the calendar) or that fill the screen (the graph, plugins' pages), nor in computers' wide windows, which have no large titles.

`empty` and `header` are each `{light, dark}`, as background pictures are. The icons' names, and where they are used:

| Name | Used for |
|---|---|
| `next` | Next: tab bar, sidebar |
| `calendar` | Calendar: tab bar, sidebar; picking a date |
| `folder` | Folders: tab bar; picking a folder |
| `done` | Done: sidebar, "…" at the top right of Next on phones |
| `plugins` | Plugins |
| `search` | Search |
| `settings` | A plugin's settings |
| `add` | Adding |
| `more` | More |
| `filter` | Filtering |
| `list` | List view, Agenda |
| `graph` | Graph view |
| `back` | Back to the page above |
| `close` | Closing, removing |
| `delete` | Deleting |
| `undo` | Undoing |
| `reminder` | Reminders |
| `repeat` | Repeating |
| `due` | Due times |
| `start` | Available from |
| `from` | The start of a span, from 1.4 |
| `tag` | Tags |
| `attachment` | Attachments |
| `people` | Assignees, sharing |

Names are only ever added, never renamed.

From API 1.3, a theme can also leave a few choices to the user in `options`, which they make under "Theme options" in the Appearance settings, kept on the device:

```json
"options": [
  { "id": "compact", "name": { "zh": "紧凑", "en": "Compact" }, "on": { "style": { "rows": { "density": "compact" } } } },
  { "id": "paper", "name": { "zh": "纸色", "en": "Paper" }, "choices": [
    { "id": "white", "name": { "zh": "白", "en": "White" } },
    { "id": "cream", "name": { "zh": "米黄", "en": "Cream" }, "light": { "surface": "#FBF6EA", "surface-low": "#F6F0E2" } }
  ] }
]
```

There are 8 at most, each a switch or one of a few: a switch gives `on`, what it changes when turned on, off at first; one of a few gives `choices`, 2 to 8 of them, the first picked at first. What they change is written in `light`, `dark`, `style`, `images` and `folders`, and since 1.11 `header`, `empty` and `icons`, as the theme writes them, and goes over the theme's values once picked: objects key by key (Compact above changes `density` alone, keeping the theme's `look`), anything else in place of the theme's; where several change the same value, they go on in the order `options` lists them, the later one winning. All the options together make 256 combinations at most; the theme and each combination must be readable with whole groups given, which `npm run check` checks for each, naming the options of one that isn't.

## Platforms

Plugins run on the web and in the Android, iOS, HarmonyOS, macOS, Windows and Linux apps, from the same code. The differences:

- Notifications: none on the web; none from the desktop app once it has quit, coming as it opens again, and its system notifications can't be taken back once shown nor have buttons (the pop-up reminder cards on Mac and Windows have them and can be), opening the window only on those two; on HarmonyOS the system calendar shows them, tapping one opens the event in the calendar without the background hearing of it, and one sent now comes a minute or so later.
- Background: may pause on phones while the app is in the background, going on when it comes back, usually without loading again. On Android, a tap on a [button of a card](#card-buttons) in a widget loads it for a moment with the app closed.
- Location: not in the desktop app (`can.location` is `false`); let the user pick a city in the plugin's settings.
- Recording: not on HarmonyOS and Linux (`can.record` is `false`), nor on a web page opened over plain HTTP.
- The system's calendars: only the Android and iPhone apps can read them (`can.calendar`).
- Signing in to other sites: a web app opened from an iPhone's home screen doesn't get the result (it doesn't share Safari's storage); ask the user to sign in in the app or in Safari.
- Shortcuts: HarmonyOS and the web have no menu for them, only buttons on cards and your own pages; on iOS NextTodo opens first.
- Requests to other sites: `nt.fetch` doesn't work on the web without a server (`can.fetch` is `false`).
- Developer mode: on the web and in the desktop app only.
- The desktop app's menu bar mini window runs only the panels put there (`at: "tray"`) and shortcuts; the desktop widgets and Android's quick add card run no plugins, the widgets drawing only badges, cards and marks on the calendar; buttons on cards work on Android, macOS, Windows and Linux, and on HarmonyOS a tap on one opens the plugin.

## Rules

Following these, a plugin feels like part of NextTodo. `npm run check -- --strict` finds what it can.

- Design for a phone in one hand first, with tap targets of at least 44 px; work in narrow and wide windows alike (see `nt.context.layout`).
- No colours, fonts or shapes of your own: put blocks of content in `<nt-card>` and leave the page's background unpainted; look at it in each of the built-in themes; follow light and dark, the theme, the system text size and the interface's language. Use `nt.ui` for toasts, confirmations and picking tasks, folders and days, and `nt.format` for dates.
- Use NextTodo's words: task, folder, due, start, done; give the name, the description and the interface in Chinese and English at least.
- Introduce it so that people picking from the community list can tell it from others of its kind at a glance.
  - Keep the `name` to 12 characters in Chinese and 30 in English, without “plugin” or “NextTodo”.
  - Don't let the name, author or description make the plugin look made or endorsed by NextTodo: no "official" or "verified", and don't call it built into NextTodo. A description may mention NextTodo. With such words, the community list leaves it to a maintainer rather than merging it by itself.
  - Make the `description` one sentence on what the plugin does for the user, at most 40 characters in Chinese and 120 in English: the lists show two lines of it at most; put the details in `README.md`.
  - Give 1 to 5 `screenshots`, PNG, JPEG or WebP of 1 MB each at most: of a phone held upright (about 1080 wide) where it works on phones, of the window where it is for computers only; light, the default theme. Make the first the one that best shows what it does: the community list shows its top in the plugin's row, and the plugin's page all of them to swipe through.
  - `README.md` is for users: after the title and the links to other languages, start with a paragraph on what it does and who it is for; then only these sections: `## 怎么用` (where to open it, the steps to start), `## 设置` where it has a settings page (what each setting is), `## 权限` where it asks for permissions (what each is for; for the network, what it sends), and `## 常见问题` if you like. The plugin's page shows only the paragraph and these sections. What is for developers (building, debugging, releasing, the code, the format of data for other plugins) goes in `DEVELOPMENT.md`, which isn't packed into the plugin; no npm or git commands in the README. Release notes go in the Release. Leave the screenshots out of the README: they show above it, and pictures in a README come from GitHub, often out of reach in China. In `README.en.md` the sections are `## How to use`, `## Settings`, `## Permissions` and `## FAQ`.
- Ask only for the permissions you use; name the sites you connect to, and use `*` only when any site is truly needed.
- Carry no programs in the package (an EXE, an installer, a script), nor one written in base64 in a page; the community list doesn't take them: once run, a program isn't held by the plugin's sandbox or permissions. If yours works with a program on the computer, put it in your repository's Releases, built from source by GitHub Actions, and open its download page with `nt.ui.openUrl`.
- `window: true` interrupts the user: use it only where the user turned it on in the plugin's settings, off by default.

## Versions

- The API has versions, and `api` says which one a plugin needs. Within a major version, things are only added; incompatible changes wait for the next major version, at most once a year, and older plugins keep working for 12 months after it.
- New APIs are tried under `nt.experimental` first, in developer mode and in plugins installed from a file only.
- When a new version changes how its data is kept, have it convert the old form as it reads it. When the user rolls a plugin back, its data (`nt.storage` and badges) goes back to before the update; tasks and folders stay as they are. Moving data from `nt.storage` onto the core's, leave the old keys and, each time the background starts, move only what wasn't moved yet: what is added in the old version after a rollback, or added by a device offline on it and synced late, still moves; habits does so.

## Publishing

The repository needs to be public for others to install from GitHub; a plugin kept private can be installed from a file.

1. First update to the newest check tool with `npm i -D @nexttodo/plugin@latest` (the community list checks with the newest, and its rules grow); `npm run build` has no errors and `npm run check -- --strict` nothing to say; look at it on a phone and a computer, light and dark, in Chinese and English, with no data and with a lot.
2. Change `version` in `plugin.json` and commit, `package-lock.json` included, as publishing installs from it; tag with a message and push: `git tag -a v1.0.1 -m "What changed"`, `git push origin v1.0.1`. The template's GitHub Actions check it and publish the release, the tag's message being the release notes.
3. To be in the community list under Add plugin, check first: `npx --yes --allow-git=root github:JunieXD/nexttodo-plugins check your-name/repository` prints the file to add and says whether it would pass and be merged automatically, and if not, how to fix it. Then open a pull request to [nexttodo-plugins](https://github.com/JunieXD/nexttodo-plugins) adding that file (`plugins/<owner>/<repository>.json`). The rest is automatic: a bot replies on the pull request within minutes; if it fails, the reply says why and how to fix it, and pushing the fix checks it again; if it meets the conditions in the list's README, it is merged. The list checks the format and the rules; it doesn't review plugins.

For what people can do when a plugin goes wrong, see [Use plugins](./using-plugins#when-something-goes-wrong).
