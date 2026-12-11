# Write a plugin

Plugins add pages, folder views, panels, menu items, task badges, a settings page, a background and themes to NextTodo, on the web and in every app. A plugin is web code: each of its pages runs in a sandboxed iframe and reaches NextTodo only through the global `nt`, to read and write data and to use NextTodo's interface.

A plugin is a GitHub repository, and each version is a release whose `plugin.zip` holds `plugin.json` with the pages, icon and screenshots it names. People install it by pasting the repository's address in Settings → Plugins → Add plugin, and it updates by itself every day.

## Five minutes to your first plugin

1. Open the template, [nexttodo-plugin-template](https://github.com/JunieXD/nexttodo-plugin-template), click "Use this template" to make your own repository, and clone it. It is a plugin itself: "Due today".
2. `npm install`, then `npm run build`, which makes `dist/plugin.zip`.
3. In NextTodo, pick it in Settings → Plugins → Add plugin → Install from file. "Due today" now shows in the sidebar (on a phone, under Plugins in the bottom bar).
4. `npm run dev`, then turn on Developer mode at the bottom of Settings → Plugins on the web or in the desktop app: a few seconds after you change the code, the plugin reloads, with nothing to build or install.

Developer mode finds the installed plugin by the English name in `plugin.json` and only swaps its pages: after changing `plugin.json` (its name, permissions or pages), run `npm run build` and install from the file again. Phones have no developer mode: build and install from the file after every change.

Two complete examples: the Pomodoro timer [nexttodo-pomodoro](https://github.com/JunieXD/nexttodo-pomodoro) uses a panel, a menu item, a settings page, badges and notifications, and habits [nexttodo-habits](https://github.com/JunieXD/nexttodo-habits) a panel and `nt.storage`.

## plugin.json

VS Code suggests and checks its fields (the schema comes with `@nexttodo/plugin`).

| Field | What it is |
|---|---|
| `name`, `description` | The name and a one-line description, in Chinese and English: `{"zh": "番茄钟", "en": "Pomodoro"}`. Write more in `README.md`, which shows on the plugin's page |
| `author` | `{name, url}`; `url` is optional |
| `version` | A semantic version, the same as the release's tag |
| `api` | The API version it needs, as `"1.0"`: 1.0 or a later 1.x |
| `categories` | 1 to 3 of `view` `focus` `habit` `stats` `reminder` `integration` `theme` `tool` |
| `icon`, `screenshots` | The icon (an SVG line icon: only its shape is used, drawn in the interface's text color) and up to 5 screenshots (PNG or JPEG) |
| `screens` | The devices it is made for: `phone` for phones and tablets, `computer`; only those you tried |
| `one_device` | `true` when it should be on one device only, as a background that syncs with another service |
| `permissions` | What it may do, see [Permissions](#permissions) |
| `network`, `network_reason` | The sites it connects to (`["api.example.com", "*.example.org"]`, `["*"]` for any) and why, for the user to read |
| `pages`, `views`, `panels`, `menus`, `settings`, `background` | The pages of each extension point, see below |
| `themes` | Themes, see [Themes](#themes) |

A plugin installed from GitHub has the ID `owner/repository`; one installed from a file, `file/` and its English name.

## Extension points

Each extension point names an HTML file. A plugin's interface loads when it shows; its background, as NextTodo opens.

| Extension point | How | Where |
|---|---|---|
| Page | `pages: [{id, title, icon, file}]` | In the sidebar on a computer, under Plugins in a phone's bottom bar |
| Folder view | `views: [{id, title, icon, file}]` | Beside List and Graph on a folder's page; `nt.context.folder` is the folder |
| Panel | `panels: [{id, at, file}]`, `at` being `detail` or `next` | Under the description in a task's details, or above the list in Next |
| Menu item | `menus: [{id, on, title, file}]`, `on` being `task` or `folder` | In a task's or a folder's menu; it opens the plugin in a dialog |
| Badge | `nt.badges.set(task ID, {text, color})` | On a task's row and in its details, up to 8 characters, drawn by NextTodo |
| Settings | `settings: "settings.html"` | On the plugin's page in Settings → Plugins, and from Settings beside its pages' titles |
| Background | `background: "background.html"` | Unseen; runs while NextTodo is open, in one page at a time on each device; paused on phones while the app is in the background |

A panel is as tall as what it shows, up to half the screen. A dialog's title bar and close button are NextTodo's.

## The API

Pages have a global `nt`; its full types and notes are in `@nexttodo/plugin` (`types/plugins/api.d.ts`), which your editor shows. A call that fails throws an error with a `code`: `forbidden` (no permission), `invalid`, `not_found`, `conflict`, `too_fast`, `unsupported` (this device can't), `failed`.

| API | What it does |
|---|---|
| `nt.context` | Where it shows, on which task or folder, the user, the interface's language (`zh`, `en`), the theme and whether it is dark, the layout (`narrow`, `wide`) and what this device can do (`can.notify`); the `context` event tells of a change |
| `nt.data()` | The data on this device: tasks (with their status, as ready or waiting), folders, dependencies, completions, shares and people; needs `read` |
| `nt.on(event, listener)` | `context`; `data`: what it can read changed, to draw again; `task.created`, `task.completed`, `task.updated`, `task.deleted`: changes made in this device's interface, with `read`. Returns how to stop listening |
| `nt.apply(ops)` | Makes changes, the [ops](https://github.com/JunieXD/NextTodo/blob/main/docs/api.md#改动) of the API, all or none, undone in one step; needs `write` |
| `nt.id()` | An ID for a new task or folder (a UUIDv7, the only kind the server takes); don't use `crypto.randomUUID()` |
| `nt.storage` | The plugin's own data: `get`, `set`, `remove`, `keys`; JSON values, up to 1 MB, synced to the user's devices |
| `nt.badges` | `set(task ID, {text, color})` puts a badge on a task, `color` being `primary`, `error`, `warn` or `neutral`; `null` takes it off; `set({task ID: badge or null, …})` sets several at once; `list()` lists those it put |
| `nt.notify` | `schedule({id, at, title, body})` sends a notification on this device when it is due, `cancel(id)` takes it back; needs `notify`, see [Notifications](#notifications) |
| `nt.ui` | `open(ID)` opens a task or folder, `toast`, `confirm`, `pickTask`, `pickFolder` and `pickDate` show NextTodo's pickers, `choose` a dropdown menu under an element, `openUrl` opens a site in the browser once the user agrees, `close` closes the plugin's dialog |
| `nt.format` | Writes dates and due dates as NextTodo does: `date("2026-11-27")` is "Nov 27", `due(due, true)` "5 days left"; `markdown(text)` turns Markdown into HTML as a task's description shows it |

On each device, a plugin writes (`nt.apply`, `nt.storage`, `nt.badges`, `nt.notify`) at most 60 times a minute, each call counting once: badge many tasks in one call.

```ts
// Badges on the tasks due today, in one call
const { tasks } = await nt.data();
const today = new Date().toISOString().slice(0, 10);
const badge = { text: "Today", color: "warn" } as const;
const due = tasks.filter((t) => t.due?.date === today && t.status !== "done");
await nt.badges.set(Object.fromEntries(due.map((t) => [t.id, badge])));
```

### Notifications

`nt.notify.schedule({id, at, title, body})`: `id` is yours, and scheduling the same `id` again replaces the one before; `at` is in Unix milliseconds, up to 30 days ahead, and one before now (such as `Date.now()`) is sent now; `title` is up to 100 characters and `body` up to 500, plain text. A plugin can have 20 scheduled on a device at most. Each notification says which plugin it is from, and tapping it opens the plugin's first page; where the user hides notification content, it shows only the plugin's name.

The apps send them, the web doesn't: check `nt.context.can.notify` and hide what needs them elsewhere. When the plugin is turned off on the device or removed, or the user signs out, those scheduled and those shown go.

## Permissions

Ask only for what you use; calls without the permission fail. Installing and updating show the user what a plugin asks for, and a version asking for more permissions or sites, or a background for the first time, waits for the user to agree.

| Permission | What it allows | Shown as |
|---|---|---|
| None | Its own interface, `nt.storage`, `nt.badges`, themes | |
| `read` | `nt.data()`, task events | Read your tasks, folders and shares |
| `write` | `nt.apply` for tasks, folders, dependencies and tags; includes `read` | Change your tasks and folders |
| `network` | The sites in `network`, over HTTPS only | Connect to api.example.com, with `network_reason` |
| `notify` | `nt.notify` | Send you notifications |

Shared folders keep their members' permissions: a plugin can't change a folder its user can only read.

## Writing pages

- Scripts, styles and pictures go into the page (`npm run build` does it); don't load scripts from the internet.
- Forms in a page can't be submitted: use a button's click and the Enter key in an input (check `e.isComposing`, so as not to cut an input method short).
- Build the interface with the components NextTodo puts in the page: `<nt-button variant="tonal|text|danger">`, `<nt-row clickable chevron>` (slots `sub` and `end`), `<nt-switch checked>`, `<nt-segmented value>` (with `<option>`s inside), `<nt-badge color>`, `<nt-icon name>`, `<nt-empty icon>` (slot `sub`), and a task's row as the lists have it, `<nt-task task="task ID">` (with `read`), and Markdown as a task's description shows it, `<nt-markdown text="…" checkable>` (with `checkable`, a checkbox clicked changes the text and fires a `change` event whose `detail.text` is the new text, for you to save), a dropdown as NextTodo's, `<nt-select value>` (with `<option>`s inside; a choice fires a `change` event), and a number as NextTodo's, `<nt-stepper value min max step>` (a change fires a `change` event). Plain `button`, `input` and `textarea` already look like NextTodo's; a plain `select` opens the system's list, so use `<nt-select>`.
- For colours, text sizes, corners and spacing, use the theme variables starting with `--nt-`: `--nt-surface`, `--nt-surface-container`, `--nt-group`, `--nt-text`, `--nt-text-variant`, `--nt-outline`, `--nt-outline-variant`, `--nt-primary`, `--nt-on-primary`, `--nt-primary-container`, `--nt-on-primary-container`, `--nt-success`, `--nt-warn`, `--nt-on-warn`, `--nt-error`, `--nt-error-container`, `--nt-press`, `--nt-chart-1` to `--nt-chart-5` for charts, and `--nt-font`, `--nt-font-size`, `--nt-line-height`, `--nt-radius`, `--nt-radius-small`, `--nt-space`. The page then follows the theme, light or dark and the text size.

## Themes

Each theme in `themes` is `{id, name, base, light, dark}`: `base` is one of the built-in `default`, `plain` and `paper`, whose corners, spacing and motion it keeps; the primary colour follows the accent the user picked. `light` and `dark` give the same variables: the font alone, or the colours too, every one of them:

- Colours: `surface`, `surface-low`, `surface-container`, `surface-high`, `group`, `text`, `text-variant`, `outline`, `outline-variant`, `warn`, `on-warn`, `error`, `error-container`, as `#RRGGBB`
- Font: `font`, 1 to 5 font names separated by commas, put before those of `base`

A theme whose text can't be read on its backgrounds can't be installed, and `npm run check` says which pair and by how much: `text` on the five surfaces, `text-variant` on `surface` and `group`, `on-warn` on `warn` and `error` on `error-container` need 4.5:1; `text-variant` on the other three surfaces, `error` and `warn` on the five surfaces and `outline` on `surface` and `group` need 3:1; every accent's primary colour needs 4.5:1 on the five surfaces too. So light surfaces have to be light enough, and dark ones dark enough with light enough text.

## Keeping data

- Refer to tasks and folders by their IDs. Put the changes of one action in one `nt.apply`, for the user to undo in one step.
- Use the `data` event to draw again only, not to write. Work from the data, taking events as a hint to look: changes from other devices don't send them, and missed ones don't come later.
- When several devices write the same `nt.storage` key, the last to reach the server wins. Keep one thing in a key rather than a whole list or a count; for something to be recorded once, key it by an ID fixed when it starts.
- Do little in the background, with timers no shorter than a minute; set `"one_device": true` for what should run on one device only.

## Platforms

Plugins run on the web and in the Android, iOS, HarmonyOS, macOS, Windows and Linux apps, from the same code. The differences:

- Notifications: none on the web; none from the desktop app once it has quit, coming as it opens again, and those shown can't be taken back; on HarmonyOS the system calendar shows them, tapping one opens the event in the calendar, and one sent now doesn't come.
- Background: paused on phones while the app is in the background, going on when it comes back.
- Developer mode: on the web and in the desktop app only.
- No plugins in the desktop app's menu bar panel and widget, nor in Android's quick add card.

## Rules

Following these, a plugin feels like part of NextTodo. `npm run check -- --strict` finds what it can.

- Design for a phone in one hand first, with tap targets of at least 44 px; work in narrow and wide windows alike (see `nt.context.layout`).
- No colours or fonts of your own; follow light and dark, the theme, the system text size and the interface's language. Use `nt.ui` for toasts, confirmations and picking tasks, folders and days, and `nt.format` for dates.
- Use NextTodo's words: task, folder, due, start, done; give the name, the description and the interface in Chinese and English at least.
- Ask only for the permissions you use; name the sites you connect to, and use `*` only when any site is truly needed.

## Versions

- The API has versions, and `api` says which one a plugin needs. Within a major version, things are only added; incompatible changes wait for the next major version, at most once a year, and older plugins keep working for 12 months after it.
- New APIs are tried under `nt.experimental` first, in developer mode and in plugins installed from a file only.
- When a new version changes how its data is kept, have it convert the old form as it reads it. When the user rolls a plugin back, its data goes back to before the update.

## Publishing

1. `npm run build` has no errors and `npm run check -- --strict` nothing to say; look at it on a phone and a computer, light and dark, in Chinese and English.
2. Change `version` in `plugin.json` and commit; tag with a message and push: `git tag -a v1.0.1 -m "What changed"`, `git push origin v1.0.1`. The template's GitHub Actions check it and publish the release, the tag's message being the release notes.
3. To be in the community list under Add plugin, open a pull request to [nexttodo-plugins](https://github.com/JunieXD/nexttodo-plugins) adding it to `plugins.json`. The list checks the format and the rules; it doesn't review plugins.

When a plugin goes wrong, opening the web page with `?plugins=off` after its address loads no plugins, and Settings → Plugins can turn it off.
