# Use plugins

Plugins add features to NextTodo, such as a Pomodoro timer or habits. Plugins are installed on your account: install one on a device and all your devices have it, along with the data it keeps. You choose which devices it is on.

Built-in features such as Next, the calendar, the Chinese calendar, holidays, countdowns, AI and Recap are plugins too, turned on and off in Settings → Plugins. If you don't use Next, turn it off on this device alone, and the app opens on the first page of the bottom bar.

## Add a plugin

In Settings → Plugins → Add plugin:

- **Community plugins**: search them by name, filter them by category, sort them by downloads, stars or when they were last updated, and tap one to install it. Those marked **Official** are made by NextTodo, the rest by other people; pick Official among the categories to list only those.
- **Install from GitHub**: enter the plugin's repository, such as `https://github.com/JunieXD/nexttodo-pomodoro`, or just `JunieXD/nexttodo-pomodoro`.
- **Install from file**: pick the `plugin.zip` its author gave you. Plugins installed from a file don't update by themselves: when there is a new version, use Update from file on the plugin's page.

The web app used on this device can only install from a file.

Before installing, a dialog shows the plugin's introduction and screenshots, and lists the pages and panels it adds, the permissions it needs, and the devices it will be on. Community plugins aren't reviewed: only install plugins from authors you trust. The Official mark goes by the GitHub account the plugin's repository is in; an author can't add it.

<img src="../../../../docs/images/en/guide-plugin-add.webp" width="560" alt="The Add plugin page lists Install from GitHub, Install from file and the community plugins; after tapping Pomodoro, a dialog shows its screenshot and introduction and lists the page and panel it adds">

| Permission | What it means |
|---|---|
| No permissions | It only shows its own interface and badges on tasks, and keeps its own data |
| Read your tasks, folders and shares | It can read all your tasks and folders, shared folders and their members included |
| Change your tasks and folders | It can add, change and delete tasks and folders; each change can be undone |
| Connect to a website | It can send data to and get data from that website, for the reason its author gives in the dialog. If it can also read your tasks, they may be sent there |
| Send notifications | It can send notifications on this device at the times it sets |

For plugins that read or change tasks, set **Can read and change** when installing or on the plugin's page: all tasks by default; with **Chosen folders**, the plugin can only read and change tasks in those folders, their subfolders and its own folders.

## Where plugins show up

<img src="../../../../docs/images/en/guide-plugin-places.webp" width="560" alt="Above Next, the Pomodoro and Habits panels; a badge with the number of pomodoros on a task's row; the button left of the title opens the sidebar, where the plugins' pages are; Focus on this as a menu item under More at the bottom of a task's details">

| What a plugin adds | Where |
|---|---|
| Pages | On a phone, left of Settings on the bottom bar, tapped again to go to another when several plugins have pages, and in the sidebar (tap the button left of the title to open it); on a computer, in the sidebar under More, below Calendar. A plugin's own page in Settings → Plugins has a row to open its page too. Reorder or hide them in Settings → Pages, where Next, Calendar, Folders and Settings are too; a phone has the bottom bar and the sidebar each by itself; drag a page into the "Bottom bar" part to have it on the bottom bar at all times |
| Folder views | In the List and Graph switch on a folder's page |
| Panels | At the top of Next, on folder pages, under the calendar, above the list in Done, or under the description in a task's details; ordered and turned on and off in "Panels" in Settings → Plugins |
| Content in the sidebar | At the right of the plugin's page in the sidebar and under it, like the minutes focused today and a few shortcuts; or a block of its own, like a small calendar, ordered and turned on and off with the pages in Settings → Pages |
| Menu items | In tasks' and folders' menus; on a phone, under "More" at the bottom of a task's details |
| Badges | On tasks' rows and in their details |
| Cards | In the phone's "Plugin card" widget, and in "Plugin cards" of the computer's menu bar panel and desktop widgets, see [FAQ](./faq#plugin-cards) |
| Shortcuts | In the menu of the app's icon when long-pressed, and on a computer of the menu bar (tray) icon when right-clicked: a small window of the plugin's comes up without opening NextTodo, to log an expense or check in. On Android one can be dragged onto the home screen as an icon of its own; on iPhone NextTodo opens first. Turn off those you don't want under Show on the plugin's page (since 1.8, where the plugin has them) |
| Settings | On the plugin's page, and under Settings next to the title of its pages |

The desktop app's menu bar mini window has the panels plugins put there and their cards; plugins don't run in the desktop widgets or Android's quick add card, the widgets showing only their badges, cards and marks on the calendar. Buttons on a card work right there in the computer's and Android's widgets, without opening the app, such as checking in a habit or starting to focus; others open a page of the plugin, to add a note say, in HarmonyOS widgets too.

## Which devices a plugin is on

- Each plugin's switch in Settings → Plugins turns it on or off on this device. One on no device yet turns on for all devices, except plugins meant to run on one device and the Daily digest, which turn on for this one. Calendar subscription and Email and push run on the server, so their switches are for all devices.
- With more than one device, tap a plugin to open its page, where Enabled on can be all devices, all phones, all computers or chosen devices; the first three include devices you sign in on later.
- A plugin's panels can be turned off under Show on its page, on this device only.

## Letting AI use them {#ai}

When you mention a plugin, AI add and AI organize can have it do the work: "Add a habit: 8 glasses of water a day", say. See [Have a plugin do it](./ai#plugins). A plugin that can be used this way has "Use by AI" on its page: with "Ask first", the default, AI writes what it would do and nothing happens until you tap; or choose "Run right away" or "Never".

## Updates and rolling back

- Plugins installed from GitHub update by themselves every day. On their page, Check for updates looks now, and Release notes says what changed. A new version that needs more permissions waits for you to confirm it there: the app tells you once when it opens, and the Plugins row in Settings says "1 update to approve"; with a few of them, tap Update all on the Plugins page, which lists what each asks for more: untick any you'd rather not update. To update a plugin only when you say so, turn off Auto-update on its page: new versions then wait for you to confirm them too. When the daily check couldn't get through (say, the server can't reach GitHub), the plugin's page says why under Check for updates.
- If a new version has problems, roll back to the one before on the plugin's page: the plugin's data goes back to what it was before the update, and it won't update again to the version you rolled back from.
- Plugins found to be malicious go on a block list: they turn off on every device, and their page says why.

## Remove a plugin

Remove plugin on its page removes it from every device. If it has kept data, you can keep the data, to carry on if you install it again.

## When something goes wrong

- When a plugin runs into an error, its place says so, with Retry and Turn off on this device.
- If a plugin stopped NextTodo from running properly, loading plugins is paused the next time it opens, naming the plugin, so you can turn it off and carry on (not on a web page opened over plain HTTP: use the next way).
- If you aren't sure which plugin is the problem, turn on "Pause community plugins" in Settings → Plugins, and this device loads none of them. If the problem goes away, turn it off again and turn plugins off one by one to find out.
- On the web, open NextTodo with `?plugins=off` after the address to load no plugins, then turn off the one with problems in Settings → Plugins.
- Errors of plugins running in the background are listed under Errors at the bottom of the plugin's page.
- For plugins installed from GitHub, Report an issue on their page lets you tell the author.

Agents can list, install, turn on, roll back and remove plugins too, through the command line and MCP: see [Connect agents](./agent).

To write your own plugin, see [Write a plugin](./plugins).
