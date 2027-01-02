var e=`# Changelog

A section for each release, the latest first, and before them "Unreleased", for what the next one brings; the same as [CHANGELOG.md](CHANGELOG.md) in Chinese.

## 1.11.1643 · 2027-01-02

### New features

#### Tasks

- Search results highlight what you look for; when it is in a description, that line shows under the title, and when the title doesn't have it, the details open right at it.
- Up to three buttons of your choice, such as "Edit with AI" or "Copy title", can go at the top of a task's details: pick them in "Settings → Lists and adding". "More" has a new "Copy title and description".
- Tasks can repeat every few hours or minutes, counted from the moment they are done, such as collecting something in a game every 8 hours: pick the unit under "Custom", or write "every 4 hours" in the title.

#### Calendar

- On iPhones, tasks with due dates can be written to the system calendar, turned on in "Settings → Plugins"; an event there opens its task.

#### Folders and tags

- Export a folder, or a few tasks you pick, as a file to send to someone: they double-click it, or open it with NextTodo on a phone, and import a separate copy to tick off, attachments and dependencies included. You don't need to be on the same server, and it works in local mode too.

#### Reminders

- Reminder cards on computers can use another sound: the system's, one of six built in, or none; the built-in ones have a volume.

#### Widgets and quick windows

- The Next widget on Android and HarmonyOS can list a plugin's own items, such as today's habits: tap a circle to check one in, or the rest of the row to open it. This takes a plugin that supports it; on HarmonyOS a tap on the circle opens the plugin.

#### Plugins

- Plugins can let a swipe to the right over their pages open the sidebar on phones.

#### Appearance

- On phones the bottom bar can show icons only, and plugins' pages can be renamed, both under "Settings → Pages".

#### AI and agents

- The command line exports and imports folders: nexttodo export --folder, and nexttodo import.
- The command line and agents can set repeats by the hour and minute, such as --repeat 4h or --repeat 90min.

#### Accounts and sync

- Syncing through a cloud drive has an "Automatic sync" switch: with it off, changes stay on this device and sync only with "Sync now".

### Improvements

#### Tasks

- Search results support batch actions, with tasks to do and completed ones listed in groups that can be selected at once.
- A whole hour written in Chinese characters in a title is read as the due time too, while one that counts things, as in "three suggestions", no longer is.
- What you have started writing in the add box stays as you switch pages, along with the folder, due date and attachments you have picked for it.
- Descriptions show their formats as you write: bold, highlights, strikethrough, underline, headings, links and ticked items look so at once, with marks such as "**" dimmed.

#### Calendar

- On the timeline, tasks with only a due time that come less than half an hour apart are shown one by one rather than merged.

#### Widgets and quick windows

- On phones, widgets put a task's title first: a due date that doesn't fit beside it is written short, or goes below the title.
- The Next widget on Android updates as soon as a task falls due and at midnight, even offline.
- Desktop widgets can also be kept on top from "Settings → Widgets", including click-through ones.
- In the Week, Timeline and Month widgets on Android and HarmonyOS, the arrows are side by side after the title, with more room to tap.

#### Plugins

- Each plugin can keep up to 5 MB of data, up from 1 MB.

#### Appearance

- On phones, the page behind the open sidebar is blurred, and swiping left beside the sidebar closes it too.
- The icons and names on the Glass theme's bottom bar are closer together.

#### Accounts and sync

- With a server, syncing takes less data: many changes at once come to about a sixth of what they did, and a plugin that updates a large record sends only the parts that changed.
- Syncing through a cloud drive uses less data: looking for new changes no longer connects to the drive anew each time.
- After you stop syncing through a cloud drive, its account and password stay on this device, so turning it on again doesn't ask for them; changing the drive's settings, a password that stays the same can be left empty. The same goes for a server's "Upload to a cloud drive".
- Encrypting the data on a cloud drive asks for the password twice, and when several devices turn it on, it says which one's password and recovery code work.
- The pairing code for connecting another device is now six digits.
- Devices syncing through a cloud drive may run different versions: one not upgraded yet (1.10 or newer) goes on syncing, and asks for an update only when a change uses something new. A device that joins, or hasn't synced for long, still needs the update first.

#### Apps

- On iPhones, a swipe from the left edge of the screen goes back: it closes what is open first, then leaves the folder or settings page.

### Fixes

#### Tasks

- Fixed the back button leaving the app during a search on phones; it now ends the search first.
- Fixed the line you are writing going behind the buttons below it in a long description, in the quick window or a narrow window.
- Fixed a title or description being edited getting lost when another device deletes its task; it's now shown in full, to be copied. The same goes for what was written offline and can't be saved once back online, as its task or folder was deleted.
- Fixed the recap copied as text losing the asterisks in code and the like; its links are now written as words and the address after them.

#### Calendar

- Fixed long holiday names reaching past the selected day's outline in the month view.

#### Widgets and quick windows

- Fixed text cut off or overlapping in small Android widgets, or with a large system font.
- Fixed the Month widget on iPhone not showing a day's other tasks when tasks spanning several days filled it.
- Fixed the + at the top of desktop widgets overlapping the filter button when the quick add bar is hidden.
- Fixed the "done today" row touching the card above it in desktop widgets and the quick window.
- Fixed widgets staying gray on iPhones where the app was signed with a certificate; they now show all tasks, which can be ticked off.

#### Plugins

- Fixed Pomodoro and other plugins showing "The plugin ran into an error" when the web app is opened over HTTP, as in a computer's browser connected to a phone that hosts.
- Fixed the list jumping each time a page with a plugin's content at its top is opened.

#### AI and agents

- Fixed undoing what AI had a plugin do failing when it involved a shared task you can only view.

#### Accounts and sync

- Fixed a false "Drive authentication failed (HTTP 401)" that stopped syncing through the remote access address of an fnOS NAS.
- Fixed someone's exported account data failing to import when they share a folder with you as view only.
- Fixed a password changed on a device that hadn't synced since another one encrypted the drive anew not working; it now asks to try again in a moment.

#### Apps

- Fixed a false "Something went wrong" message while typing on some phones.
- Fixed a tap right after a swipe being ignored on Android and HarmonyOS phones, such as beside the sidebar just drawn out, or on a day after turning the calendar.

## 1.10.1596 · 2027-01-01

### New features

#### Widgets and quick windows

- Widgets on iPhone: Next, Agenda and Month on the home screen, and Next on the lock screen. On iOS 17 and later, tap a circle to complete a task; hold a widget to have it show a folder or a page of your own.

#### Accounts and sync

- Syncing through a cloud drive can encrypt the data on the drive: set a password under "Sync through a cloud drive → Encryption" and not even the drive's provider can read what's in it; your other devices go on syncing once given the password. Keep the recovery code you get with it safe: with all devices lost and neither the password nor the code, no one can get the data on the drive back.
- Phones can join by QR code: open "Sync through a cloud drive → Add a device" on a device that syncs and scan the code with the phone, with none of the drive's settings to fill in.
- An Android phone can let other devices connect too: turn it on in "Settings → Local mode", open the phone's address in a computer's browser and enter the pairing code for the full web version, the data staying on the phone, with no server or cloud drive; apps on other phones and computers can connect as well.

#### Server

- Backups uploaded to a cloud drive can be encrypted: turn on "Encrypt the backups on the drive" with the upload, set a password and save the recovery code, and the drive's provider can't read what's in them. If it is uploading already, encryption needs another folder. To restore, decrypt them with nexttodo-server decrypt.

### Improvements

#### Tasks

- A new task can be starred as it is added, at the top right once the add box is expanded.
- With very large text, the due date, prerequisites, tags and the rest under a task's title go on to more lines instead of being cut off.
- Repeating every month or year goes by the due date's day, in one line, "On": open it for other days, the lunar calendar or an nth weekday.
- A repeating task's completion records list the latest 20, with the earlier ones a tap away.

#### Next

- The groups in filters, such as tags and folders, are folded to begin with, their titles saying how many are picked; open one to pick.
- On phones, Next's title has only search, the filter and "…" beside it, with grouping, batch actions and "Done" in "…".

#### Calendar

- The timeline draws tasks at their exact minutes, with their start and due times, and a circle before the title completes them.
- In the timeline, weekends and holidays are a little darker, with lines between the days.
- The timeline can show only part of the day, say 8:00–22:00, picked in "Settings → Appearance"; the other hours fold into a line that says how many tasks are in them.

#### Folders and tags

- A folder can be made at the foot of the folder picker while adding or moving tasks, and is picked at once.
- A folder with a thousand tasks to do opens faster, and ticking one there no longer stutters.

#### Reminders

- Phones now get reminders set or changed on your other devices without opening the app, and those completed elsewhere no longer ring: Android asks about every 15 minutes, iPhone and HarmonyOS whenever the system allows. iPhones need Background App Refresh; when it is off, "Settings → Reminders" says so.
- Reminders that come at once share one card, a line each: tap one to deal with it alone, or all of them with "Got them all" and "Snooze all". So it is on Android and on computers, whose "Stack cards" setting is gone, no longer needed.
- A shorter menu for picking reminders: those by the start and by the available-from time are a line each, to open and pick from.
- A shorter "Settings → Reminders": what the system hasn't allowed yet comes first and goes once allowed; Android's alarm mode, backup reminders, ringing on and persistent notifications are under "More ways to notice", and in the apps email and push are folded too, each title saying what is on.

#### Widgets and quick windows

- On computers, a widget tucked in at a screen edge can show a tab with its name and how much is left to do: in "Settings → Widgets", set "When tucked in, show" to "Tab".
- On ColorOS 17, the quick add window opens in a different way from a home screen shortcut, to keep what is behind it from turning white and then black.
- In "Settings → Widgets", the title bar, folders, due dates and the like are under "More options"; on computers, "Lock in place" and "Click-through" are switches that say what they do, in what opens from a widget's row.
- The refresh and + buttons of Android's widgets line up with the right edge of the list below.

#### Plugins

- The plugin API goes up to 1.12: once the user allows it, a plugin can read what is in the Android or iPhone system's calendars.
- In "Settings → Plugins", the plugins installed and "Add plugin" come first, and with any installed the built-in ones are folded to begin with.
- In a plugin's details, updating, feedback and deleting come first, with its source, dates, size and license folded under "About".

#### Appearance

- On phones, swiping right across a page opens the sidebar.
- The accent color can follow the system: taken from the wallpaper on Android 12 or later, the system's accent color on Windows and Mac, changing along with it.
- In lists and settings, the switches, arrows and buttons at the ends of rows line up, buttons beside titles line up with the cards below, and the lines between rows start where the words do.
- Menus too long to show whole fade out at the end where there is more to scroll to.
- Notes in the settings show only where they apply: that backups share the server's disk, say, only while they aren't uploaded to a cloud drive.

#### AI and agents

- An agent reading your data has changes from other devices brought in first, when the app hasn't checked the drive for a while.
- Adding a model setup lists only what has to be filled in, like the provider, API key and model; the rest is under "More options".
- Before any model setup is added, "Settings → AI" shows only what it does and "Add setup"; the other options come with one.

#### Accounts and sync

- When syncing through a cloud drive, changes are saved on this device first and take effect at once: you can add and edit as usual while the drive is out of reach, and widgets, reminders and agents no longer wait or fail. The changes go into the drive once it is back. Until then a device can usually create a few dozen new tasks; any more take effect once the drive is back.
- Syncing through a cloud drive is faster: writing changes to it, and bringing in those from other devices as the app opens, take much less time, and changes from other devices show sooner while you use the app.
- When syncing through a cloud drive, attachments are uploaded in the background: a task with a new attachment, and other changes, reach your other devices at once without waiting for the file.
- Syncing through a cloud drive uses less data: it is checked less often while no window is showing, and an attachment it doesn't take is tried again at growing intervals.
- When syncing through a cloud drive, if changes made on several devices conflict and one can't be kept, you are told once, and "History" says why.
- When syncing through a cloud drive is held up, it says how many changes are waiting; stopping sync first writes this device's changes into the drive.
- Devices syncing through a cloud drive check their data against the drive from time to time and correct any difference by themselves, keeping the previous data as a backup.
- Turning on syncing through a cloud drive is faster and sturdier: tasks go first and attachments are uploaded in the background after them, so losing the network midway no longer means starting over. Many attachments go up at a slower pace on Nutstore, which then seldom pauses syncing for too many requests.
- When you change the drive's account and the folder holds other data, the message now says how to switch to it.
- In the S3 and WebDAV settings for syncing through a cloud drive, the address style and folder are under "More options".
- When Alibaba Cloud OSS doesn't let a newer account reach a bucket in the Chinese mainland, the message says why and what to do.
- Choose how long History is kept, from 7 days to 1 year, or clear it at any time: tap "…" to the right of the title in "Settings → History".
- History takes less than half the space it did, and once a plugin is updated, packages older than the one before are cleared the same day.

#### Apps

- The iPhone app now runs on iOS 16.0 and later; it needed iOS 16.4 before.

#### Server

- The sign-up page says that your account's content is kept on the server, where its administrator can see it.
- With many tasks in an account, the server uses less memory, and agents get Next and the agenda faster.
- The outgoing mailbox's encryption, sender address and sender name are under "More options".

### Fixes

#### Tasks

- Fixed long titles on phones going off the screen as they were typed, which also moved the whole page up for good; the details now open to full height as a title is edited.
- Fixed long web addresses in descriptions being cut off; they now wrap.
- Fixed labels at the foot of the details being cut off, and buttons in confirmations and while going through overdue tasks running past the edge, with Android's largest text.
- Fixed a task dragged down a long Next or search result being let go midway, or having nowhere to land.
- Fixed a long web address or word in a task's title running off the screen in its details; it now wraps.

#### Calendar

- Fixed the month's title in the calendar growing too large, and the weekdays above the timeline being cut off, with Android's largest text.

#### Folders and tags

- Fixed due dates and folder names that don't fit in the graph being cut mid-word; they now end in an ellipsis.
- Fixed tags with no room under a task being cut in half, or left as an empty block of colour; those that don't fit are now left out whole.

#### Widgets and quick windows

- Fixed the whole Windows desktop taking no clicks while NextTodo was stuck, with a desktop widget on it.
- Fixed the tick missing or in the wrong place, and some rows blank, after switching a widget's folder at its title a few times on Android.

#### Plugins

- Fixed what a plugin had noted for itself staying behind when what AI did with it was undone.
- Fixed a notice that a plugin "deleted" some tasks as a subscribed calendar was updated, whose "Undo" did nothing; it no longer shows.
- Fixed screen readers not announcing a plugin's screenshots, and long web addresses among its permissions being cut off.

#### Appearance

- Fixed words on the buttons of notices running out of them with the largest text, or in English on narrow phones.

#### AI and agents

- Fixed the command line and agents being told "No changes yet" about a batch of changes past its keeping; they are now told it has expired.

#### Accounts and sync

- Fixed one damaged change on the drive keeping the other devices from syncing for good.
- Fixed backups whose database is over 20 MB failing to import.

#### Apps

- Fixed the number on the Windows taskbar button going missing once the window was closed and opened again from the tray.

#### Server

- Fixed other users of a shared machine being able to read the server's data; on a server already running, run sudo chmod 700 data once.
## 1.9.1528 · 2026-12-31

### New features

#### Tasks

- Descriptions take bold, highlighted, struck-through, italic and underlined words: select them and tap a button below the edit box, or use keys on computers, such as ⌘B and ⇧⌘H (Ctrl on Windows).

#### Appearance

- A phone's bottom bar and sidebar can be set separately: choose the pages and their order for each in "Settings → Pages"; "Done" can go on the bottom bar too.

#### Apps

- A portable version for Windows: extract it and double-click, with nothing to install. Its data is kept in the same folder, to carry on a USB drive to other computers: close the window, and the drive can be ejected. It updates itself too.

### Improvements

#### Tasks

- A time typed in the add box with neither am nor pm is taken as the one still to come today: "today 5:00", typed at 3 pm, is due at 17:00. A stretch of time going on now is today's too.
- Links to other apps written as they are in a description, such as siyuan:// and obsidian://, can be clicked too, without writing them as Markdown links.
- When setting a due time, the start can be set right below it: no more switching to "Start" for things that start and end on the same day.

#### Calendar

- With a time picked on the timeline, what you type shows right in its box; Esc lets go of the time.
- While a task is dragged or made longer on the timeline, or a stretch is picked, the hours on the left say when it starts and is due.
- Done tasks can be dragged on the timeline and the month view too, and made longer or shorter, to when they were really done; one that can't be (another time of a repeating task, or in a view-only folder) says why.
- On computers, the month with titles shows each task's time where there is room for it.
- Date pickers show the marks of tags and plugins under the dates too, such as the shifts of a roster plugin.

#### Reminders

- The reminder card on computers refreshes only when what is on it changes: left open for long, it no longer redraws over and over and takes up more and more memory.

#### Widgets and quick windows

- The Next widget no longer lists repeating tasks already done today; their next time is listed from the next day on. Widgets showing "Tomorrow" or "Next 7 days" still list them.
- The Month widget can leave out done tasks, and calendar widgets such as Month and Week the later times of repeating ones: tap the widget in "Settings → Widgets" and turn these off under "Show"; widgets on a computer's desktop have them too.
- The Week and Timeline widgets on phones can go to the previous and next weeks: tap the ‹ › beside the title, and "Today" to come back.
- The Next widget can list the tasks a plugin has lined up instead, the day's plan say, scrolling and ticking off as ever: open it under "Settings → Widgets" and pick the plugin's card in "What it shows".

#### Plugins

- Community plugins made by NextTodo are marked "Official"; pick "Official" among the categories to list only them.
- When GitHub is out of reach, the community list, installing and updating plugins turn to a mirror by themselves, no longer stuck at "Checking"; for plugins the mirror doesn't have, a slow check offers to download in the browser.
- Plugins' cards can change by themselves when the time comes, to the next class say; tasks can be completed and opened right on them; and a plugin can put its card on your phone's home screen or your desktop. These come as plugins update.
- The plugin API is now 1.11.

#### Appearance

- The switches in "Settings → Pages" now only decide where a page is shown: turning off "Next" or "Calendar" there no longer disables it; do that in "Settings → Plugins".

#### AI and agents

- Adding with AI handles notices of exams and meetings better: the task is the exam or meeting itself, and the number of a class period is no longer taken for an hour.

#### Accounts and sync

- Back in front after a while, or back online, the app at once gets what changed elsewhere.

#### Server

- The log at startup says whether the encryption key was read, a place to start when AI settings still can't sync to the server with a key set.

### Fixes

#### Tasks

- Fixed what was being written in a title or description being lost as the privacy lock came on, when it had been changed elsewhere meanwhile.
- Fixed a title in the details not taking a click or tap to the right of its words.
- Fixed words in a description not shown in bold when the marks are right beside Chinese punctuation.
- Fixed links to web addresses in descriptions taking in the Chinese punctuation and words right after them.

#### Folders and tags

- Fixed an error coming up when a folder was dragged while unfolded, with tasks in it that depend on each other.

#### Reminders

- Fixed the reminder card on computers sometimes staying on the screen after being closed.

#### Widgets and quick windows

- Fixed desktop widgets possibly failing to open for good, with an error reading their settings, after a power cut or a crash of the computer.
- On some phones, such as vivo, plugin cards on the home screen are no longer stretched, with circles turned into ovals; tap a card once and it fills the widget at its actual size.

#### Plugins

- Fixed the keyboard not coming up by itself on Android when a plugin's page was opened by a button on its card.
- On computers, the first click elsewhere after typing in a plugin now works, such as picking another day after writing a note in Habits.
- Fixed pages with other plugins' cards on them, a home page say, failing altogether once their plugin was limited to chosen folders.

#### Appearance

- Fixed the lines between rows showing at the edges of the row under the pointer and of those selected.
- Fixed dialogs taking two presses of Esc to close while the pointer was on one of their buttons.
- Fixed text drawn narrow on some Android phones, since it began following the phone's font in 1.4.

#### Accounts and sync

- Fixed the page at times still showing old contents after syncing through a cloud drive, until the app was opened again.

#### Apps

- Fixed the whole app being zoomed on HarmonyOS computers when the wheel was turned with Ctrl held.

## 1.8.1491 · 2026-12-29

### New features

#### Calendar

- The timeline zooms: pinch on phones, turn the wheel with Ctrl held (⌘ on a Mac) or pinch the trackpad on computers; zoomed out, a whole day fits the screen.

#### Plugins

- Plugins can add shortcuts: long-press the app's icon (on a computer, right-click the tray icon) and a small window of the plugin's comes up, to log an expense or check in, without opening NextTodo (on iPhone, NextTodo opens first); on Android one can be dragged onto the home screen as an icon of its own. Once the plugin has been updated.

#### AI and agents

- "Edit with AI", in place of "Re-add with AI": write "move to Friday 3 pm" or "split into steps" from a task's menu or "More" in its details, and AI changes that task directly, with undo; leave it empty to have the task redone from what it says. In batch mode it works on several at once.

#### Apps

- On macOS and Windows, a global shortcut can open the main window too, set in "Settings → System" beside the one for the mini window.

### Improvements

#### Tasks

- Dropping a repeating task first asks whether to skip only this time or to stop it for good.
- The button at the bottom of a task's details is now "Save" rather than "Done": it closes them, so a task isn't checked off by mistake; to check it off, tap the circle left of its title, or "Done" under "More".
- Recap can list what is still to be done too: turn on "Tasks to do" in its filter for a weekly report with what comes next, or go a week ahead for next week's plan, to copy as text or have AI write up.

#### Next

- Once a repeating task is done, Next lists its next time at once rather than the next day; turn this off in "Settings → Lists and adding" to have it as before.
- The filter's "Due" can go any number of days ahead and list tasks with no due date too, on filter pages and Next widgets as well.

#### Calendar

- On phones too, a stretch of the timeline can be picked: the "+" box a tap makes has a dot at its top and bottom to drag it longer by, and the task you add takes up that span; on computers, drag the box's edges.

#### Folders and tags

- When starred tasks have no page of their own yet, Next offers to add one with a tap; "Settings → Pages" leads to the pages plugins add.
- On computers, tasks can be dropped on filter pages in the sidebar, like "Today" and "Tomorrow": they become due that day, or get the star, the tag or the folder the page is for.

#### Reminders

- Reminders of several tasks at one moment ring once and are kept together rather than popping up one after another; email, QQ, group bots and webhooks send them as one message.

#### Plugins

- Plugins can reach more sites: those that web pages aren't allowed to read, such as calendar servers, NextTodo asks for them, still only the ones named as you install the plugin.

#### AI and agents

- AI add and AI organize get more right: which day "Friday" or "next Wednesday" is gets looked up rather than worked out by the AI; when a date, a time, a reminder or a link in the text is left out, it is checked once more; and the AI is only told what the text calls for, which takes fewer tokens.

#### Accounts and sync

- When a cloud drive turns a request down, the message says why where the drive does: Nutstore's data allowance used up, too many requests, or the device's clock being off.

#### Apps

- The privacy lock's "Lock when the app starts" is now "Lock when opened": on computers, a window closed and opened again has to be unlocked too.
- On macOS, NextTodo leaves the Dock once its main window is closed, staying in the menu bar, and is back when the window is opened.

### Fixes

#### Tasks

- Fixed everything written being lost when the details were closed with a description over 20,000 characters: text too long for it is kept as an attachment.

#### Widgets and quick windows

- Fixed Android's quick add window now and then covering the whole screen with a plain colour instead of showing the app behind it.

#### AI and agents

- Fixed AI add taking text about an existing task for a change to it, and adding nothing: it always adds tasks now; "Edit with AI" is for changing those there are.
- Fixed an error when opening "Calls" in the AI settings after using AI summary.

#### Apps

- Fixed the window on Windows freezing again and again, for seconds to a minute or two, at times the whole computer with it, and in local mode saying "Can't reach the app's built-in server"; scrolling a list or resizing the window showed it most, with twenty or thirty tasks too.
- Fixed "Reading the sync state failed" coming up every few seconds while the app's built-in server doesn't answer; it comes up once now.
- Fixed updates on Windows stopping, with the app left closed, when another program such as antivirus software was reading NextTodo's main program just then.
- Fixed the page in the iOS app zooming in at times after an action, or while typing in a plugin's field, and only returning to its size on a double tap.

## 1.7.1448 · 2026-12-28

### New features

#### AI and agents

- AI add and AI organize can have your plugins do the work, as in "Add a habit: 8 glasses of water a day", which Habits adds once you confirm and which can be undone as a whole; a plugin's page can set it to "Run right away" or "Never".

### Improvements

#### Tasks

- For shifts, the row for the days you work is called "Days of the cycle" instead of "Days on".
- Two tasks right after one another are joined by a line where the second waits for the first: in Next, filter pages, the calendar and the agenda.
- Follow-ups shown in Next, and prerequisites and follow-ups in a task's details, say under the title both when they are due and what they wait for, no longer only one of the two.

#### Next

- Next can be grouped by tag or not at all too, as filter pages can.

#### Calendar

- In the list of the day picked, everything done or dropped is under "Done", and "Agenda" has only what is left to do; before, tasks due that day stayed under "Agenda" once done.

#### Folders and tags

- "Add a filter page" has "Starred" under "Common": one tap makes a page of the tasks with a star.

#### Reminders

- "Reminders…" under "More" in batch actions sets the reminders of several tasks at once.
- The first time you have a task due at a time and have never used reminders, a tip in Next says that a due time doesn't remind you of itself, with a button to set a reminder.

#### Widgets and quick windows

- Each Next widget on a computer's desktop has its own grouping.

#### Plugins

- The plugin API is now 1.9.
- Buttons on a plugin's card can open a page of the plugin directly, to add something or to see one thing on the card, say: in widgets, in the computer's menu bar window and on other plugins' pages.
- Tapping the item of a plugin already chosen in the sidebar takes its page back to that item; before, once the page had gone elsewhere, nothing happened.
- A plugin can have NextTodo play its sounds, as loud as the others.

#### Apps

- The settings have a new page, "Sound and haptics", with a slider for how loud the sound when done and each plugin's sounds are, from muted to twice as loud; "Sound when done" and "Haptic feedback" moved there too.
- The sounds when done, themes' included, are now equally loud.

### Fixes

#### Tasks

- On phones with an older system WebView, long titles of prerequisites and follow-ups in a task's details no longer cover the date and the remove button.
- Completing a repeating task a second time in a day no longer makes "N done today" at the end of Next drop for a moment before it goes up.

#### Plugins

- On Android phones with a font of their own, a plugin's page no longer shows its text in another font first.
- On HarmonyOS, plugins' sounds play even before you have touched the screen after opening the app, a focus session ending just then, say.

#### Appearance

- The marker of the bottom bar lines up with the first and last tabs: the one of Glass when the bar is docked, and the underline of themes such as Paper when it floats.
- On Android phones with an older system WebView, the page now runs under the status and navigation bars too, so the background of Glass and other themes is no longer cut off there.

#### Apps

- On phones with Android 14 or earlier and a newer system WebView, there is no longer an extra blank band at the top and bottom of the page, nor a gap between the add bar and the keyboard.

## 1.6.1425 · 2026-12-27

### New features

#### Folders and tags

- Folders can be archived: they go under "Archived", their tasks no longer reminding you nor showing in Next and the calendar, with everything kept and restored at any time.
- Chains of 4 or more tasks in a folder can be folded up to the ones whose turn it is.

#### Widgets and quick windows

- Add a widget to the home screen from "Settings → Widgets" in the Android app, and in the HarmonyOS app on 5.1 or later.

#### Plugins

- Plugins can ask to record with the microphone; a banner says which plugin is recording and can stop it any time.
- "Settings → Plugins" can pause all community plugins, to find out what causes a problem.

#### AI and agents

- Agents and the command line can archive and restore folders.
- Agents and the command line can read and change AI notes.

### Improvements

#### Tasks

- "Reschedule" becomes "Later": moving a task to another day, skipping this time, hiding it until a day, having it wait for another task, pausing, snoozing and dropping it are all on that page, in the task menu, the details and swipes alike; batch actions have rescheduling, skipping and pausing.
- The add box reads spans in short, such as 3-5pm, and more of the ways a time is written in Chinese, and takes a number that can't be a date, such as 9.45, for a time.
- In the date dialog, a start can be picked after the due, which moves along, the span keeping its length.
- The time a task took counts from when it was created, its span started or it became available, whichever is latest; before, only from when it was created.
- On the web, sound and video attachments play in a new tab when clicked rather than being downloaded.

#### Next

- After going through the overdue tasks one by one, you can go on to plan those due today.

#### Folders and tags

- With a fixed folder set for quick add, adding in a folder still remembers the subfolder last picked there.

#### Reminders

- Snooze on the reminder card remembers the length last set by hand and lists it first next time, unless it is one of the usual ones.

#### Widgets and quick windows

- In the computer's quick window and desktop widgets, the menus of tasks and folders list the plugins' items too, which open in the main window.
- Phone widgets list up to 40 tasks, up from 20 in Next and 30 in Agenda and Week.

#### Plugins

- The plugin API is now 1.8.

#### Appearance

- Stars are gold in both light and dark.
- The Windows app draws its own title bar, in the colors of the theme; dragging, snap layouts, double-click to maximize and the right-click menu work as before.

#### AI and agents

- After an agent reopens a prerequisite or resumes a repeating one, the result says which tasks wait for it again.

#### Apps

- Smaller installers: the desktop apps by about a fifth, the HarmonyOS app by about a third.
- The web app downloads about a quarter less the first time it opens.

#### Server

- Smaller server program and Docker image.

### Fixes

#### Tasks

- Fixed the keyboard coming up and going down again on tapping the text field with a menu open, such as the one for attachments.
- Fixed "Show in folder" being offered in a folder's own list in the menu a swipe opens.
- Fixed the add box missing a day and taking the time after it as today's or tomorrow's, as in "in 2 weeks 3pm" or "Christmas 9am".
- Fixed "on the 1st every month" in the add box repeating from today's date, and "mon, wed and fri" being read as Monday only; "every day starting tomorrow 7am" is now read whole.
- Fixed the add box reading "tonight 12am" as the midnight gone by and, in Chinese, midnight tonight as noon and 6 in the evening as 6 in the morning.
- Fixed a particle left at the start of the title when a day is written before it in Chinese.
- Fixed the start of a span of days keeping the time the menu opened at when the due is given a time.
- Fixed the days picked for a shift being lost when a longer cycle is typed.
- Fixed the recap not listing tasks done on the same day in the order they were done.
- Fixed screen readers not saying what is set on the buttons for reminders and the reason for pausing.

#### Next

- Fixed the date picker staying open, doing nothing when tapped, on going through overdue tasks when the task is dealt with on another device.

#### Calendar

- Fixed repeating tasks that go over midnight being listed more than once in later months of the calendar.

#### Folders and tags

- Fixed the whole page failing when a web page opened over HTTP goes offline and then opens the graph for the first time.
- Fixed the graph staying empty with no word of why when it is first opened with the web page offline.
- Fixed the history and undo saying "No change" after a tag no task has is deleted, renamed or merged into another.

#### Reminders

- Fixed "Reschedule to tomorrow" on the reminder card waiting for the app to be opened again once it had been in the background for a minute.
- Fixed email, QQ and group bot reminders limited to chosen folders sending everything once those folders are deleted.

#### Widgets and quick windows

- Fixed plugin card widgets looking squashed, with buttons out of place, on some phones' home screens.
- Fixed plugin card widgets briefly flashing black when a button on them is tapped, on some phones' home screens.
- Fixed buttons on plugin card widgets doing nothing once the app had been in the background for a minute.
- Fixed the dialog for choosing plugin cards in the computer's quick window closing on the first one picked, after all had been hidden.

#### Appearance

- Fixed pages with a search box, and dialogs such as the new folder one, reaching past the right edge of the screen and scrolling sideways on phones with another font.
- Fixed titles such as Next, and choices in the filter, breaking over two lines, and the recap scrolling sideways, with larger system text on phones.
- Fixed the recap's dates breaking over two lines on phones.
- Fixed the date dialog scrolling sideways in English on narrow phones.
- Fixed notices covering the buttons of an open dialog on phones.
- Fixed the back button lying over the large title on phones on scrolling a page a little.
- Fixed the marks of days off covering the date, and rows being cramped, in the date dialog with the largest system text.
- Fixed an open dialog closing, with what wasn't saved, as the window is resized or a folding phone unfolded.
- Fixed the phone layout sometimes staying after a folding phone is unfolded.
- Fixed the focus sometimes jumping to the top of the page when a dialog closes, for those using the keyboard alone.

#### AI and agents

- Fixed AI add failing, and failing again on retry, when the model wrote null for a part it had nothing for.
- Fixed the AI recap going by all tasks when the folders picked for it are deleted before it is written.
- Fixed tools turning down agents that write null for arguments they leave out.

#### Accounts and sync

- Fixed importing a backup leaving out settings such as tag styles and saved filters; those the account hasn't set are now filled in from it.
- Fixed exporting a backup only saying to try again when an attachment's file is lost, without saying which attachment.

## 1.5.1342 · 2026-12-25

### New features

#### Tasks

- "More" in batch actions adds "Duplicate": the tasks picked are copied together, all to do and with the dependencies between them; the "Done" page has it too, to go through a string of steps again.
- The recap can show the tasks' descriptions, turned on in its filter and copied along as text.

#### AI and agents

- Agents and the command line can copy several tasks at once, as \`nexttodo cp 12 13 14 /Work\` does, with the dependencies between them.
- Agents can search the history of changes, and get each task's description in the recap.

#### Apps

- "Settings → About" has a "Check for updates automatically" switch, on by default.
- "History" can be searched, and "Restore" brings back what is listed under "Deleted"; a search that finds no task can go on among what was deleted.

### Improvements

#### Tasks

- Times in the add box can be written with a dot, like "lunch friday 12.30" or "call Ann 3.20pm".
- Adding in a folder remembers the subfolder you last picked.
- After adding by hand, "View" on the message opens the task just added.
- In folders, done tasks of a chain linked by dependencies now stay in place, struck through, until the whole chain has ended; "Settings → Lists and adding" can turn that off.

#### Next

- In the filter dialog, how to use it is now said above the list it is about.

#### Folders and tags

- In the graph each chain has a block of its own on a light band, in the list's order, with the tasks linked to no others last, instead of all mixed together; on phones the tasks are wider and show more of their titles.
- A folder or filter page whose name starts with an emoji, like "👔Work", has the emoji as its icon.

#### Reminders

- On Android, when the system held a reminder back, Next says how late it came and what to set.

#### Widgets and quick windows

- On Android, the quick add window opens faster, its card rising with the keyboard without a jump.

#### Plugins

- A plugin's package that GitHub won't give comes from a mirror in China instead.
- When GitHub can't be reached to install a plugin, its package can be downloaded in the browser and installed from the file.
- What plugins place in the cards on their pages stays in the same place in every theme.
- On Android, plugins' pages use the font chosen for the phone too.

#### Appearance

- On HarmonyOS computers, the system's title bar is gone and the page reaches the top of the window in one color; drag the blank space at the top to move the window, double-click it to maximize or restore it.

#### Accounts and sync

- When Nutstore gets a wrong username or password, the message says what to enter.

#### Server

- After five wrong passwords in a row the next try has to wait a minute, longer after each one more, up to 15 minutes, so that passwords can't be found by trying.

### Fixes

#### Tasks

- Fixed "Friday 12/25" in the add box being read as the nearest Friday only.

#### Widgets and quick windows

- Fixed the cursor starting before the draft when quick add is opened from a widget or the computer's quick window.

#### Appearance

- Fixed the phone's status bar icons being hard to see over the black background while viewing a picture in a light theme.
- Fixed the phone apps' opening animation freezing and skipping to its end.
- Fixed the details looking grey in the Glass theme when they cover the list in a narrower window; with a mouse, what shows of the list is no longer dimmed and stays clickable.

#### Accounts and sync

- Fixed no change syncing any more after a task or folder with attachments was copied, in local mode on Windows; once updated, syncing goes on by itself with all changes made since.

#### Apps

- Fixed checks for updates in local mode sometimes failing when GitHub can't be reached.
- Fixed the phone apps in local mode giving the wrong reason when a check for updates fails offline.

## 1.4.1304 · 2026-12-24

### New features

#### Tasks

- The add box reads how often something repeats without AI, as in "practice every day", "team meeting every friday 3pm", "gym every mon, wed and fri" or "standup every weekday at 9:30am", and the task repeats that way.
- When you write "tomorrow" in the add box between midnight and 4 am, it says which date that is, and "Make it today" switches to the day about to start.
- Paste several lines into the add box to make each one a task, or a chain in that order.
- Search finds a task by its number, such as 178 or #178, also when picking prerequisites and follow-ups.
- When rescheduling leaves a task due after its follow-ups, "Put off follow-ups" in the message or the details moves those with a due date along, keeping the time between them, undone in one step.
- Tasks that don't repeat can be paused too, with a word on what they're waiting for, such as "the landlord's reply"; tasks after them still wait.

#### Next

- "Add a filter page" offers two more common ones, "Waiting" and "Long untouched".
- Filter pages can show only what is ready or waiting, what is assigned to someone, or what was untouched for some days, and can ask for all of the tags picked.
- Filter pages can be grouped by due date, folder or tag, or not at all.

#### Reminders

- On Android, when the system often closes the app and reminders don't come, turn on "Backup reminders" in "Settings → Reminders": the system calendar sends the ones the app missed a minute later.

#### Widgets and quick windows

- The "Plugin cards" view of the computer's panel and desktop widgets lets you choose which cards to show.
- Plugin cards can have buttons that work right in the widgets on Android and computers, without opening the app: check in a habit (from Habits 2.2.0), or start and pause a pomodoro (from Pomodoro 1.5.0).
- The phone's Next widget can show one of your filter pages and follow it.
- The computer's panel and desktop widgets can show your filter pages.

#### Plugins

- The plugin API is now 1.7.
- Plugins can put buttons on their cards and act on taps in the widgets on Android and computers.

#### Appearance

- "Settings → Appearance" can fix the time zone: today, what is overdue, reminders and all times go by it on every device, for a computer whose zone is wrong and can't be changed, or to keep to the time at home while traveling.
- Drag pages in the sidebar to reorder them; on phones, dragging one above "More" puts it on the bottom bar, and below takes it off.

#### AI and agents

- Agents' search takes a task's number too.
- Agents can filter by state, assignee and how long tasks were untouched too.
- When rescheduling, agents can put off a task's follow-ups too, and they're told when a due date they set comes after a follow-up's.

#### Apps

- In the phone apps, "Settings → About" can share a log to attach when you report a problem; it holds nothing of your tasks.

### Improvements

#### Tasks

- "Start editing" in "Settings → Lists and adding" is now called "Edit titles and descriptions".

#### Calendar

- The lunar calendar is off by default in English, unless you have set it yourself; turn it on in "Settings → Plugins" to see it.

#### Widgets and quick windows

- On Android, plugin cards on the home screen are brought up to date after midnight and as the plugin's notifications come, without opening the app.
- On Android, a plugin card just placed, or whose plugin was updated, is drawn as the plugin designed it within seconds, without opening the app first.

#### Plugins

- When a plugin can't be installed because GitHub can't be reached, the message says whether it's the server or this device, with a link to what helps.
- When there are no plugin cards to pick, the message says which plugins to add.

#### Appearance

- On computers the button that folds the sidebar is now at its top, and left of the title once folded, instead of a row of its own: the calendar and lists have that much more height.
- In the phone's sidebar, the pages not on the bottom bar are in a "More" group; tap its title to fold it, and the folders come right after.
- On Android, Latin letters and digits in the Chinese interface are in the same font as in other apps.

#### AI and agents

- Agents can pause any open task and say what it's waiting for.
- When an agent doesn't say what day it is, the time zone of the device you last opened NextTodo on is used, no longer UTC.
- The command line and agents can reschedule, tag, assign or chain several tasks at once, undone in one step.

#### Apps

- "More" is back on the phone's bottom bar: it shows the page you opened last, and tapping it again or pressing and holding it brings up the others, the plugins' and filter pages the bar has no room for. Turn it off in "Settings → Pages" if you don't want it; the sidebar stays as it is.

### Fixes

#### Calendar

- Fixed the calendar left open keeping the day picked the day before past midnight, so that tasks were added to that day.

#### Widgets and quick windows

- Fixed home screen widgets on Android staying on old content, until resized, when the system froze or ended the app in the background.
- Fixed the "Week" widget set to this week staying on yesterday past midnight.
- Fixed plugin cards in phones' widgets missing some of their borders.

#### Appearance

- Fixed the app's text not following the font chosen for the phone on some Android phones, such as OPPO's.
- Fixed "Done" while writing a description and labels in the filter breaking over two lines on narrow phones.

#### Apps

- Fixed the icon not changing back to the default one on some iPhones.

## 1.3.1261 · 2026-12-24

### New features

#### Tasks

- Search takes several words apart by spaces and finds what has them all, in any order; titles, folders and attachment names can be found by typing pinyin too, in full or by initials.
- The task menu, "More" in the details and swiping add "Copy title".
- The quick add bar can fold into a +: under "Quick add bar" in "Settings → Lists and adding", pick "Folded in the calendar" or "Folded everywhere".
- On phones, completing, dragging and swiping tasks give a light vibration, which "Haptic feedback" in "Settings → Lists and adding" turns off.

#### Next

- Filters can be pages of their own, like "Today", "Tomorrow", "Next 7 days" and "Inbox": tap "Add a filter page" in "Settings → Pages".
- Filters add "Due", for only what is due today or within 7 days (overdue tasks included), tomorrow or not at all; with "Include subfolders" off, they show only what is right in the folders chosen.
- "Overdue" adds "Go through them" on its right, to reschedule, complete, drop or leave the tasks one by one.
- With no tasks yet, Next says what it lists and offers an example plan to try.

#### Calendar

- On computers, drag over empty room in the timeline to pick a time span, and the task added takes it.
- The calendar has batch actions, and the choosing goes on as you turn to other days.
- On computers, a sideways swipe on the trackpad, or the wheel with Shift held, turns the month, week or year.

#### Folders and tags

- Search finds folders too, by name and description, listed above the tasks.
- When adding a task in a folder, you can pick which of its subfolders it goes into.

#### Reminders

- The task menu and "More" in the details add "Snooze", to be reminded once more in a while or at a time of a day you pick, of tasks without reminders too.

#### Widgets and quick windows

- The "Month" widget on Android and HarmonyOS can have "Show titles" off, with dots alone and the tasks of the day you tap listed; Month in the quick window and desktop widgets on computers can too.
- On Android and HarmonyOS, tapping the title of the "Next", "Agenda", "Week" and "Timeline" widgets switches to another folder.
- "Due" of the "Next" widget adds "Tomorrow" and "No due date".

#### Plugins

- The plugin API is now 1.6.
- Plugins can show a value and shortcuts by their pages in the sidebar, or a panel of their own there.
- Cards that plugins design themselves are drawn in the "Plugin card" widget on Android and HarmonyOS too.
- When new versions of several plugins wait for your OK, the "Plugins" page adds "Update all" to update them at once.
- Plugins can describe their panels in a line, and read and set "Due" and "Include subfolders" of the filters.

#### Appearance

- On phones with a font of your own set, the app's text uses it too (Android 12 and later, except in themes that bring a font).

#### AI and agents

- Agents can snooze a task, use saved filters by name, list only what is due today (overdue included), tomorrow or not at all, and find folders when searching.

#### Apps

- Phones get a sidebar, opened by the button left of the title, with search, every page and the folders.
- The HarmonyOS app can be installed on HarmonyOS computers.

### Improvements

#### Tasks

- In the details, prerequisites are above the title and follow-ups below it, and the prerequisites, follow-ups and attachments a task doesn't have yet share one row to add them from.
- "Reschedule", "Move", "More" and "Done" stay at the bottom of the details.
- On phones, the page behind half-open details dims, and a tap on it closes them.
- Titles in lists take up to two lines, and a waiting task names the one it waits for.
- The date dialog adds "Today", "Tomorrow" and "Next Monday", saved with one tap, and is shorter, so "Repeat" shows without scrolling on common phones.
- The quick add bar reads more ways to write a time, like dates with a year, "Dec 25" and "3pm tomorrow", and no longer takes those it can't tell for today.
- When completing a task unlocks others, "View" on the message opens them.
- When picking prerequisites and follow-ups, completed tasks fold into the last row.
- Undoing keeps what was changed again since, and says what it kept.
- Unfolding over a thousand completed tasks no longer stalls.

#### Next

- "Done today" is always last in the list, when grouped by folder too.
- Repeating tasks done today, next due tomorrow or later, are listed again from the next day on.
- In a filter, tapping the name of a folder or tag shows only that one.

#### Calendar

- On phones, scrolling up folds the month into the week of the day picked.
- The timeline on phones shows three days from today by default, and "Show the whole week" turns it to a week.
- On phones, the calendar's title and weekdays stay at the top, and the top of the timeline is shorter.
- When tasks take their folder's color, overdue and waiting ones do too.

#### Reminders

- Email and push send a snoozed reminder again at the time it was put off to, and no longer send those already dealt with.

#### Widgets and quick windows

- Widgets on Android and HarmonyOS write long titles on two lines where there is room.
- "Agenda" in the quick window on computers writes the date on overdue tasks.

#### Plugins

- The built-in plugin "Attachments" is now called "Attachments page".
- A plugin's page in "Settings → Plugins" can open the pages the plugin adds.

#### Appearance

- Notes, numbers, placeholders and completed titles are darker, clearer in every theme.
- The launch screen drops its square and is drawn in the accent color; on Android 13 and later, the system's launch screen follows the theme too.
- Page titles on phones take less height, and pages without the quick add bar no longer leave a gap at the bottom.
- The Glass theme no longer blurs the bottom of the screen.
- Background pictures are lighter at the top (darker in dark mode), so titles and buttons are clearer.
- The title bar on Windows 11 takes the theme's background color.

#### AI and agents

- Writes over the command line and MCP say which parts of a task they changed, and its new number when it moves into a folder shared by someone else.
- When a write gets no answer, the command line and MCP give an ID to retry with, so that it isn't done twice.
- The command line takes options written with underscores too, like --end_repeat.

#### Accounts and sync

- When changes haven't been delivered, the app says how many, why, and what to do.
- Syncing through a cloud drive uploads less and makes fewer requests for each change.
- The desktop app in local mode follows the system's proxy settings when installing plugins, checking for updates, syncing through a drive and using AI.
- When a server is on a port that browsers block (like 6666), the sign-in page says so.

#### Apps

- The bottom bar and the sidebar on phones are set apart: in "Settings → Pages", drag what you use most into "Bottom bar", up to 5, and the rest is only in the sidebar; "More" is gone from the bottom bar, and the page it showed takes its place.
- Pages in the bottom bar on phones stay where you left them; tapping the current one again goes back to its first page or to the top, and the calendar to today.
- "Settings → Privacy lock" starts with this device's switch.

### Fixes

#### Tasks

- Fixed a date changed elsewhere being overwritten with the old one while the date dialog is open.
- Fixed a due date some days after the prerequisites being set too early when only the title was edited.
- Fixed tasks after a repeating one not going back to waiting as its next time begins.
- Fixed undo sometimes failing for an action that changed the same thing more than once.
- Fixed the available-from time being an hour off when a task is rescheduled across a daylight saving change.
- Fixed History saying the due date was changed when only the reminders were.
- Fixed screen readers not telling which tasks are selected in batch actions.
- Fixed "Last" being written as "Bottom" when picking the nth weekday of a repeat.

#### Next

- Fixed a filter turning into everything when its folders have all been deleted and another condition is changed.

#### Folders and tags

- Fixed tasks moved together into or out of a shared folder losing the dependencies among them.
- Fixed an error when a member moves a subfolder out of a shared folder to their own top level and its owner has a folder of that name, which held up every later change.
- Fixed the graph not opening with a great many tasks in one long chain.

#### Reminders

- Fixed "Reschedule to tomorrow" covering the choices of "Snooze" on Android's reminder card.

#### Widgets and quick windows

- Fixed all widgets on Android's home screen no longer updating when the "Week" widget has many tasks.
- Fixed widgets on phones marking a task that must be done before a follow-up's span starts as overdue a day late.
- Fixed the agenda of widgets on phones, and of agents, giving a repeating task's completed time the due date of the next one.
- Fixed tasks opened from notifications and widgets being hidden by a dialog already open.
- Fixed the order of "Agenda" in the quick window on computers changing as a task is completed.

#### Plugins

- Fixed several windows saving a plugin's data at once overwriting each other.
- Fixed plugins with the description editor sometimes showing "The plugin ran into an error".
- Fixed a plugin's folder shared by someone else being taken as this plugin's own, whatever its permissions.

#### Appearance

- Fixed panes in the Glass theme changing color as they stop sliding.
- Fixed the Android app not following light or dark mode switched while it was in the background.
- Fixed the HarmonyOS app always being light with "Follow system".

#### AI and agents

- Fixed a model's reply that broke off or was too long being taken as complete.

#### Accounts and sync

- Fixed changes never being sent on some Windows computers in local mode while the app said it had just synced.
- Fixed devices that only read staying on old data after the folder in the cloud drive was deleted and syncing turned on again.
- Fixed phones and browsers connected to a computer missing changes after a backup was restored or a drive's sync joined on it.
- Fixed syncing sometimes staying stuck, never connecting again, after the network broke off.
- Fixed changes and the other attachments not being sent when an attachment couldn't be saved on the device.
- Fixed one very large change holding up every change after it.

#### Apps

- Fixed the desktop app sometimes crashing when its window is resized as it starts.

## 1.2.1154 · 2026-12-21

### New features

#### Tasks

- New spans: a due time can have a start too, and from the start to the due is the task's span, like a meeting from 14:00 to 15:00 or a trip from December 21 to 23; details and lists write it as "Dec 21 14:00–15:00", say how long until it starts before it and "Under way" after, and reminders can go by the start.
- What was the start time is now called "Available from", with every one set before kept; one meant as a meeting's start can be turned into it with "Make it the start" in its chip's menu.
- Tasks can be starred: tap the star in the top row of the details, and starred tasks show a small star after their title; the task menu and swiping can star them too.
- Repeats add "By official days off": days off count as weekends and make-up workdays as workdays, so every Monday, Wednesday and Friday by official days off skips a Monday off; "Common" in Custom sets official workdays, a six-day workweek, alternating weeks, every day off or two on, two off in one tap.
- Repeats every 2–4 weeks can pick the weekdays of each week apart, monthly and yearly ones can pick the nth weekday (like the last Friday of every month), and daily ones can be shifts (like days 1 and 2 of every 4).

#### Next

- Next can be turned off on one device alone, and the app then opens on the first page of the bottom bar.
- Tasks due at the same time can be put in order by dragging them in Next.
- Filters can show only starred tasks, and leave out a folder, tag or plugin badge, like keeping the top level ticked and leaving out just "Personal", folders made later included; the filters of widgets, Recap, and email and push can do the same.
- The "Today" group has a "N done today" row at its end, unfolding to the tasks done today and each time done.

#### Calendar

- The "Calendar subscription" group adds "Export as .ics file", with what the subscription link has, in local mode too.
- The calendar, widgets and the events written into the system calendar all show spans: listed on every day they cover, drawn in the timeline as a block from start to end, and as bars across days in the month view.

#### Folders and tags

- The top level can have its own name, color and icon, like "Home" with a green house.

#### Reminders

- The reminder cards on computers and Android add "Reschedule to tomorrow" under "Snooze".

#### Widgets and quick windows

- Android and HarmonyOS add a "Plugin cards" widget, putting the cards of plugins like a pomodoro timer or habit tracker on the home screen; the quick window and desktop widgets on computers get a "Plugin cards" view too.
- Each widget on Android, HarmonyOS and computers can have a name, shown in the settings' list and the widget's title (the titles of Month and Plugin cards on phones stay as they were).
- Desktop widgets on computers can be locked in place, so they can't be dragged or resized.

#### Plugins

- The plugin API is now 1.5.
- Plugins can publish cards, drawn in other plugins' pages, the "Plugin cards" widget and the quick window on computers.
- Plugins can draw their own content at the right end of task rows and under them.
- Plugin panels can go on folder pages, under the calendar and above the list in "Done"; Settings → Plugins adds a "Panels" group to order them and turn them on and off.
- Plugins can open NextTodo's pages and quick add, read and change the filters of Next and the calendar, and play the done sound.
- Hidden folders of a plugin can be opened to other plugins to read or write, like a heatmap reading a habit tracker's records.
- Plugin pages can use the same editor as descriptions, task rows can swipe as this device is set to, and progress bars and chips are two new components.
- Plugins asking for network access can play sound and video from the sites they name.
- Theme plugins can change the icon of a span's start.

#### AI and agents

- Recap adds "AI summary": AI sums up and looks into how a stretch of time went, written in the background, to copy as text or export as an image.
- AI adding understands spans, like "meeting 2pm to 3pm" or "trip from the 21st to the 23rd"; organizing a folder can put off and change spans too.
- When AI adding is done, the device that sent it sends a system notification if it isn't in the foreground (except the web and HarmonyOS).
- Agents can set spans, Available from, stars and the new kinds of repeats, filter by star and leave out folders and tags, and read plugin cards.

### Improvements

#### Tasks

- The built-in plugin "Recap" is now on by default; those who turned it off keep it off.
- A repeating task ticked off is crossed out and stays in place for a moment too, before turning into the next time; "Done" and the calendar list each time it was done, saying which time and whether on time, and "Done" loads earlier days as you scroll down.
- An overdue task has "Reschedule" right after "N days overdue" in its details.
- "More" in multiple selection adds "Skip this time".
- "Settings → Lists and adding" adds "Start editing", which can make titles and descriptions open for editing only on a double tap.
- Closing the details with a click on a blank spot in three panes on computers is now optional ("Close on a blank click", off by default); when the details cover the middle pane, the part showing is dimmed, and a click on it closes them.
- Opening settings that unfold below, like those of a repeat, scrolls to show what unfolded.

#### Next

- With thousands of tasks, Next opens and ticks off much faster.
- With "Keep chains until all done" on, tasks crossed out in Next stay in place until their whole chain is over, folding away together when the last one is done.
- Unfolded groups also say how many tasks they have after their title.

#### Folders and tags

- Tasks moved into a folder go where "Position" under "New tasks" puts new ones, no longer always at the end.

#### Widgets and quick windows

- The quick add window on phones closes once the task is saved on the phone, and opens with its card and the dimmed background at once, no longer flashing the whole app first.
- Completing a task in a desktop widget or reminder card plays the done sound too.
- The strip of a widget tucked against a screen edge is now the opaque theme color with an outline, easier to find.
- The date headings of the "Agenda" widget use the theme color.

#### Plugins

- Plugin updates waiting for confirmation are mentioned once on each device when it opens, and the settings' home and the "Plugins" page show how many wait; when the daily check for updates fails, the plugin's details say why.
- Rows of the community plugin list show a thumbnail of the first screenshot, there are two new categories, "Entertainment" and "Other", and newly listed plugins show up within minutes.
- The details page of a community plugin shows only the introduction of its README and its sections on how to use it, settings, permissions and questions.

#### Appearance

- Dialogs, panels and menus open and close in a shorter, uniform time, and the glass theme opens and closes them more smoothly.
- The check mark of completing a task is now written from left to right.
- The reminder cards on computers follow the dialog corner radius of a plugin theme.
- "Settings" in the bottom bar on phones uses a gear icon.

#### AI and agents

- Quick prompts replace the text in the box, and can be undone; the box of "AI organize" can undo and continue lists too.
- Information already on an image kept by AI adding is no longer copied into the description.
- When an agent sets a repeat, the first due date falls on a day the rule picks, as in the dates and reminders dialog.
- The command line and MCP can change the day of any time a repeating task was done.
- When the skill an agent has installed differs from the one of the new version, the command line and MCP tell it to update.

#### Accounts and sync

- A failed sign-in to a cloud drive says what to check, like Jianguoyun needing an app password.
- Offline changes rejected after a folder stopped being shared say which folder isn't shared anymore.

#### Apps

- The phone apps start faster, with a short animation of ticking off a task, and a launch screen following the app's theme.
- The iOS, HarmonyOS and Linux apps get updates through the server they connect to, so they update even when GitHub can't be reached.
- "Pages" in the settings is split into "Bottom bar" ("Sidebar" on computers) and "More", reordered and moved between them with a long press and drag.
- About on computers adds "App log", to attach when reporting a problem; the Windows app recovers by itself when its web process crashes.

### Fixes

#### Tasks

- Fixed a time recognized in quick add, once dismissed, not being recognized again after deleting and retyping it.
- Fixed ticking a checklist with a finger catching the next item when tapping a row's bottom edge.
- Fixed the description box of the new task page not growing with its content, leaving a new line after Enter out of the box.
- Fixed Enter saving a title during a conflict also choosing "Use mine" in the conflict dialog.
- Fixed focus staying behind after "Expand" opened the new task page, so typing went nowhere.
- Fixed keyboard focus getting lost when a dialog opened from a menu closed.
- Fixed changing a done date showing as "Edited 2 tasks" in History, and undo entries reading as the opposite action.
- Fixed the first due of a repeat landing one time later depending on the order its days of the week or month were picked in.

#### Calendar

- Fixed Xiaomi phones that block only reading calendars getting many "NextTodo" calendars in the system calendar, with events repeated.

#### Folders and tags

- Fixed the hint bar at the top of the graph covering nodes while linking on phones, so they couldn't be tapped.
- Fixed the graph not panning to a node out of view when Tab moved to it.
- Fixed a long folder name squeezing into several lines in the back button at the top on phones.
- Fixed undoing the deletion of a shared folder succeeding on the web without checking whether it could be shared.

#### Widgets and quick windows

- Fixed desktop widgets tucked against a screen edge on Windows moving to another edge, showing a thin line, or losing their strip after the scaling changed.
- Fixed quick add from a widget opening the whole app while the app used a downloaded version of its web part.

#### Plugins

- Fixed the light or dark a plugin read differing from what was drawn, which could make a panel a black block in dark mode.
- Fixed members being able to change folders shared from a plugin's view folder, only to have the changes rejected.
- Fixed the bottom bar covering the input box when typing in a plugin's page.
- Fixed the top bar on phones changing height when a plugin set its back levels.
- Fixed task rows in plugins not redrawing after the task changed or when shown again.
- Fixed a useless "Undo" showing when a plugin changed its marks on the calendar.
- Fixed plugin authors and repository names showing in lowercase.
- Fixed the names of rows like "Source" on a plugin's details page being squeezed into a column by long values.
- Fixed screen readers not reading the accessibility attributes of plugin components before Firefox 119.
- Fixed the web running a different file than the server checked when a file name in a plugin package started with a BOM.

#### Accounts and sync

- Fixed the reason sync was blocked being cut off, hiding what to do.
- Fixed a few changes (removing a dependency, moving into a shared folder, changing an attachment) showing on the device at first otherwise than after syncing.
- Fixed phones syncing through some WebDAV drives reporting "The drive didn't answer" after making the folder.

#### Apps

- Fixed all windows on computers freezing together while showing a notification or reading an attachment.
- Fixed reading the clipboard when the main window lost focus on Windows possibly freezing all windows.
- Fixed the three buttons of the main window on Mac sometimes moving back to the top left corner, over the sidebar.

## 1.1.1010 · 2026-12-17

### New features

#### Tasks

- "Reschedule" moves a task's due date to today, tomorrow, next Monday or a day you pick in one step, from the task menu, a swipe or batch actions.
- Repeating tasks still to do can be paused: while paused they stay out of Next and the calendar and don't remind, and once restored they go on repeating, the next time from today if the due date has passed.
- With "Show description" on in "Settings → Appearance", tasks in lists show the first line of their description under the title.
- A new built-in plugin, "Recap", adds a view to the "Done" page listing, by day, week, month, quarter, year or a custom date range, what was done in it and the tasks due in it that are still overdue.
- The desktop app can link files and folders on the computer into a description; on Mac and Windows, folders can also be dragged in from Finder or File Explorer.
- On computers, tasks in Next, "Done" and search results can be dragged onto folders in the left column.

#### Next

- Batch actions work in Next too.

#### Folders and tags

- Tasks in a folder can be sorted by due date, start or date created.

#### Reminders

- Android adds "Keep ringing", "Persistent notifications" and "Alarm mode": a reminder can ring until dealt with, survive clearing all notifications, and be set as a system alarm to come on time.
- The app icon can show the number of tasks to do, chosen in "Number on the app icon" in "Settings → Reminders" (on Android, only on Huawei's and Honor's home screens).

#### Widgets and quick windows

- The quick window on computers can stay on top, and opening details, rescheduling and the like happen in the quick window instead of the main window.
- Clicking a task in a desktop widget opens its details in the widget (in the main window when the widget is too small).
- Desktop widgets can turn off the quick add bar, and turn on click-through to be just for looking.

#### Plugins

- The plugin API is now 1.3.
- Plugins can have folders of their own, deciding whether users can see and change them and where their tasks appear.
- Plugins can read more data, undo changes, manage attachments, settings and sharing, and be limited to some folders.
- Plugins can open their own dialogs, keep data on this device, use the AI models the user set up, and pick files, use the clipboard, share, vibrate and keep the screen on.
- Plugin notifications can pop up as reminder cards on Android, Mac and Windows, have buttons in Android and iOS notifications and on Mac and Windows cards, and on Mac and Windows bring up the main window on time; plugins can also put panels in the quick window on computers.
- Plugin badges can sit after the title and be used to filter tasks and sort the tasks in folders; plugins can also add marks to the calendar.
- Plugins can sign in to accounts on other sites, read backups and get an approximate location.
- Theme plugins can change the accent color, background, fonts, task rows, buttons, icons, sounds and motion, and leave a few options to the user.
- Plugin pages can be hidden and reordered, and on phones the plugin item in the bottom bar opens a grid of pages.
- The community plugin list shows categories, authors, downloads and stars, can be filtered by category, and its screenshots can be paged through.
- Automatic updates can be turned off for a single plugin.
- In developer mode, changes to a plugin's theme show within seconds.

#### AI and agents

- "Re-add with AI" hands a passage added as a plain task, when ✦ was forgotten, to the AI to tidy again.
- Agents can call actions that plugins provide, and get a recap of a period with the recap tool.
- Agents and plugins can delete and restore a single completion, and undo the last completion.

#### Accounts and sync

- Usernames can be changed.
- Signed-in devices can have a note; sign-ins unused for 90 days expire, and all other devices can be signed out at once.

#### Apps

- The Mac and Windows apps notice text with a time in the clipboard when you switch back and offer to add it; on Android, selected text can be sent with "Add to NextTodo".

### Improvements

#### Tasks

- Due date, start and reminders are set together in one "Dates and reminders" dialog.
- The task menu has a row of icons for common actions at the top.
- Quick add picks up relative times like "in half an hour" and "in 3 days", and the end of the month or year (in Chinese also the start of the next month or year).
- A long piece of text added as it is takes its first 200 characters as the title, with the whole text in the description.
- Ticking a task off draws the check and strikes the title through, and it stays a moment before going away.
- Repeating tasks done today have a faded title.
- In a repeat's days of the month, the 31st now reads "Last day".
- On computers, a task dragged to a folder in the left column carries its row along.
- When a private window can't keep attachments, you're told to use a normal window.

#### Calendar

- Done and dropped tasks have a pale background in their folder's color.
- Days in the month view list unfinished tasks first, and on computers "+N" shows all of that day's tasks.
- The calendar's add bar says how many days away the picked day is.
- The "Overdue" group in the calendar can be folded.
- In calendar subscriptions and the system calendar on Android and HarmonyOS, tasks starting and due on the same day, the start at an earlier time than the due, run from start to due.

#### Folders and tags

- The folder menu has a row of icons for common actions at the top, with the rest under "More".

#### Reminders

- "Got it" and snoozing on one device take care of the reminder on your other devices too.
- Snooze adds "Tomorrow 09:00".
- Android 13 and later no longer need exact alarms allowed by hand.
- Reminders on HarmonyOS can remind again when not dealt with.
- On computers, reminder cards due at the same time stack up, which "Stack cards" in the settings can turn off.

#### Widgets and quick windows

- Widgets, notifications and reminder cards follow the theme's colors; with the Paper theme, Android's widgets and reminder cards use a serif font too.
- Month widgets draw bars for tasks spanning several days.
- Widgets show plugin badges and calendar marks too.
- Android widgets count down to due dates by tags with countdown on too.
- Opening the main window from the quick window or a reminder clears its search.
- Refreshing widgets on Android no longer slows the app's start.

#### Plugins

- Components in plugin pages follow the theme, cards are frosted in the Glass theme, and buttons and rows respond to presses.
- The "Add plugin" page shows plugins' icons, lists them in batches, and picks categories from a dropdown with counts.
- Plugin descriptions show on one line in the community list.
- A plugin needing a newer NextTodo than this device has says so.
- Turning on a plugin with settings points you to them.
- Plugin packages zipped with their outer folder install too.

#### Appearance

- More distinct icons, with the same icon for the same meaning everywhere.
- The theme, accent color, tasks in folder colors and timeline view are set on each device, so a phone and a computer can have different themes.
- The "Ding" completion sound is now two clear notes.
- Lists in the Glass theme scroll more smoothly on Android and HarmonyOS.
- Narrower computer windows use the computer layout too, with details over the middle column.

#### AI and agents

- When an agent adds several tasks at once, "View" on the notice opens the new ones.
- An AI API that times out says "The API timed out. Please try again later".
- Without an encryption key set on the server, the AI setup's storage options say why.
- Double-clicking the command-line tool on Windows explains what it is instead of flashing by.

#### Accounts and sync

- When the app can't reach the server, it says whether the certificate is the problem.
- When the computer can't be reached, you're told to check the firewall.
- When an older server can't save a new setting, you're told to upgrade the server instead of seeing the raw English error.

#### Apps

- Updating inside the app shows the download progress.
- The apps stay upright on phones (on HarmonyOS, as the home screen is set); tablets still turn.
- The changelog is grouped by area, and "About" shows one version at a time.
- The Windows app uses less memory.
- On phones, the quick add bar, cards and floating bottom bar line up left and right.

#### Server

- The QQ bot's share link is now optional.

### Fixes

#### Tasks

- Fixed tasks repeating on set weekdays, days of the month or legal workdays, counted from the day done, keeping their due date and looking unticked when done early.
- Fixed a task picked up with a long press on phones moving or scrolling away when the finger shook slightly.
- Fixed the background scrolling first when a dialog slid in on phones.

#### Calendar

- Fixed the number in today's circle in the calendar not being centered.

#### Reminders

- Fixed scheduled reminders still going off on Android after the sign-in expired.
- Fixed an error when picking "Custom" to snooze in a reminder card on computers.
- Fixed open cards staying up on Android after turning off "Pop-up reminders".

#### Widgets and quick windows

- Fixed a desktop widget docked below the menu bar on Mac folding and popping out again and again.
- Fixed the content of a docked desktop widget appearing seconds late when it slid out.
- Fixed the quick window closing when it opened a file picker.
- Fixed Android widgets still showing the old list after the sign-in expired or signing out.

#### Plugins

- Fixed a false notice that plugins didn't run properly, after swiping the app away from recent apps on Android, or quitting the desktop app or HarmonyOS app normally.
- Fixed members of a shared folder still learning that a plugin badge was removed from a task deleted after it left the share.

#### Appearance

- Fixed pale tags showing as solid blocks of color on older WebViews.
- Fixed the lens on the Glass theme's bottom bar showing as a solid block on older WebViews.
- Fixed notes such as the one under "Autostart and battery" in the settings being cut to one line.

#### Accounts and sync

- Fixed Android and iOS possibly sending the sign-in token to another server while switching to an account on that server.
- Fixed syncing through a drive failing when its endpoint already held the bucket name, as with Tencent Cloud COS.

#### Apps

- Fixed the web version erroring when opened over HTTP.
- Fixed a pinch being taken for a swipe on phones, and pinching zooming the whole page on Android and HarmonyOS.

#### Server

- Fixed the web version saying "Signed out; please sign in again" right after signing in, behind a reverse proxy that changed the Host.

## 1.0.822 · 2026-12-11

### New features

#### Tasks

- An Attachments page lists the attachments of every task in a folder; search finds tasks by their attachments' names too.
- A "Keep chains until all done" setting keeps the done tasks of a chain of dependent tasks in place in their folder until the whole chain is done.
- Completing a task can play a sound, picked in "Sound when done" in "Settings → Lists and adding".
- The quick add bar recognizes times in the title, written in Chinese characters too, and can set the due time, reminders and more before adding.
- Attachments opened and changed in the desktop app are saved back once saved.
- A folder or file path on the computer written in a description, clicked in the desktop app, is selected in Finder or File Explorer.

#### Next

- Next can be grouped by folder.
- Folders can be hidden from Next.

#### Calendar

- In the calendar, tasks can be dragged to another day, and in the timeline to another time, or a block stretched or shortened to change its start and due time.
- The timeline draws tasks with a start and due time on the same day from start to due, side by side where they overlap and there's room; with titles shown, the month view can draw tasks spanning several days as bars.

#### Folders and tags

- Tags can be grouped, ordered and set to count down, which shows the days left for their tasks' due dates.
- Folders can have a description, which AI adding and organizing take into account.

#### Reminders

- Besides email, reminders can go to QQ, Feishu, DingTalk, WeCom groups and Webhooks.
- Email reminders have a settings page of their own, with the daily digest, only some folders and tags, hidden content and quiet hours.
- In the phone and computer apps, a reminder not dealt with can come again every 5, 10 or 30 minutes (not on HarmonyOS).
- On Mac and Windows, reminders pop up as cards in a corner of the screen by default, staying until dealt with, without taking the focus from the window in use.

#### Widgets and quick windows

- Each widget can have its own folders and tags; a Next widget can list only tasks due today or within 7 days, and can be set to show the folder or not, and the due time as a date or as days left.

#### Plugins

- A new Plugins page in the settings, where built-in features such as the lunar calendar, holidays, countdown, AI, the daily digest and the privacy lock can be turned on or off for each device.
- Community plugins can be installed from GitHub or a file; they can add panels, pages, badges, themes and notifications, those from GitHub update themselves daily, and they can be rolled back to the previous version.

#### Appearance

- Whole themes to pick from, Default, Plain, Paper and Glass, in "Settings → Appearance".
- The app icon can be changed on Mac and Windows too.

#### AI and agents

- Copy one sentence to an agent, and it connects by itself.

#### Accounts and sync

- The phone and computer apps can sign in to several accounts and switch between them in the settings.
- Signed-in devices can be renamed, and devices without a PIN can be locked from elsewhere too.

#### Apps

- A HarmonyOS app, for phones and tablets on HarmonyOS 5 or later, installed with a sideloading tool, with reminders written into the system calendar and five home screen cards: Next, Agenda, Week, Timeline and Month.
- Linux installers for ARM64 computers (deb and rpm).

#### Server

- Server packages for Linux, to run a server without Docker.
- The server's daily snapshots can be uploaded to a cloud drive, and the settings show when and where the last one was made.
- Admins can set up the sending mailbox, and whether private network addresses may be reached, in the settings.

### Improvements

#### Tasks

- Task details are laid out anew: the folder path above the title, the due time, reminders and the rest that are set as chips, those not set under "+", so the description shows in the half-open sheet on phones.
- New tasks go at the top of their folder by default, which the settings can change to the bottom.
- Times are picked with wheels; custom repeats and reminders pick their unit from a menu, and "Interval" is now "Frequency".
- The bar with "Undo" can be turned off, to undo from the change history instead; the bar after quick adding can undo too.
- The change history is grouped into today, yesterday and earlier.
- Lists in descriptions can be nested, and the editor has a "Done" button.
- Links such as obsidian:// and weixin:// in descriptions open the app they're for, after confirming.
- #tags and @folders are recognized right after Chinese text too.

#### Next

- Next's filter, the calendar's filter and the quick add folder are each kept on their own.

#### Calendar

- The calendar's filter can leave out later times of repeating tasks and done tasks.
- The calendar's week and month views can be swiped to change page anywhere on the page.
- Observed holidays read just "Observed" in the calendar's cells.

#### Folders and tags

- Subfolders can be expanded in place on a folder's page.

#### Reminders

- Default reminders can count from the start time, follow when a time is added to or removed from the due date, and come with tasks agents add too.

#### Widgets and quick windows

- Narrow widgets show a shorter due time instead of none; desktop widgets docked to an edge show only a short bar in the middle.
- The Android month widget shows the tags marked on the month calendar too.

#### Appearance

- The interface's wording is plainer.

#### AI and agents

- AI adding puts tasks in suitable folders.

#### Accounts and sync

- When a computer's address changes, phone apps paired with it find it again on the local network.
- Changing a cloud drive's account can no longer switch to another kind of drive; to change drives, stop syncing first.
- A locked file on a WebDAV drive is explained; a model API dropping the connection right away is retried once; AI and cloud drive errors name the real cause.

#### Apps

- On phones, the bottom bar hides while the keyboard is up and while searching.
- The app page and the web version opened over HTTPS check for new versions themselves and reload when idle once one is downloaded; they can also be checked by hand in About.
- Apps connected to a computer check the computer's version too; an app connected to a server too old asks to upgrade the server first.
- When GitHub is slow, the apps download updates from AtomGit instead.
- The desktop app's main window remembers its position, size and whether maximized; on Windows, double-clicking the tray icon opens it.
- When the web page's files fail to download, it says why and can retry, instead of a blank page.

### Fixes

#### Tasks

- Fixed "Take photo" opening the photo picker on Android.
- Fixed pasting Excel cells turning them into an image attachment.

#### Calendar

- Fixed the calendar's title row wrapping onto two lines on narrow phone screens.
- Fixed the list under the calendar leaving out tasks due that day that were done.

#### Folders and tags

- Fixed folders with long names not lining up in the left column on computers.

#### Reminders

- Fixed the Android and computer apps, when not running, reminding of tasks done, deleted or rescheduled elsewhere as they were.

#### Widgets and quick windows

- Fixed the quick add window closing itself while taking a photo or picking an attachment.
- Fixed the quick add window staying on "Saving…" on unreliable networks.
- Fixed a black screen behind the quick add window on some phones, leaving an extra NextTodo in the background once closed.
- Fixed the month widget still marking the day before as today after midnight.
- Fixed the 2-cell-wide Next widget showing no completion circles on some home screens.

#### Appearance

- Fixed text cut off in many places, and bottom bar labels pushed off the screen, with a larger system font size.
- Fixed the top of the left column overlapping the status bar on tablets in landscape, and menus reaching under the status and navigation bars.

#### Apps

- Fixed the web version and the app page staying on the old version after a refresh, and not updating when added to the home screen.
- Fixed the whole page being pushed up when the keyboard opens in Android browsers such as Chrome and Edge.
- Fixed opening the app page from the iPhone home screen for the first time showing only "Load failed", with no retry, when the network dropped.

#### Server

- Fixed upgrading a server deployed from a mirror or Docker Hub in the settings getting stuck.
- Fixed the server failing to reach AI APIs, cloud drives, bots and the like with certificates from their own CA.

## 0.1.625 · 2026-12-05

### New features

- Added a Linux desktop app.
- Added the app page: open it on the website to use NextTodo in a browser, without installing an app or deploying a server; the data stays in that browser, and on a phone it can be added to the home screen.
- Local mode on a computer can "Let other devices connect": phones, computers and browsers on the same network connect with a pairing code and sync in real time, and the phone apps can also connect by QR code.
- Added tags to sort tasks across folders: Next and the calendar can filter by tag and save common filters, and tags can have colors and be marked on the month calendar.
- Added an English interface; widgets, notifications, the command line, messages from the server, the website and the changelog are in English too.
- Shared folders can make members view only.
- The calendar also shows tasks given to others in shared folders, which can be turned off by folder.
- Due dates can be subscribed to from other calendar apps with a link, when connected to a server or when local mode on a computer lets other devices connect.
- With a sender email set up on the server, reminders can also be sent by email when they're due.
- Added "Duplicate", which copies a task as it is.
- Changing the date of a repeating task can apply to "This time only".
- Quick add takes @folder to add straight to that folder.
- Added "Countdown": when on, due dates show the days left or overdue.
- Web and desktop apps with the privacy lock on can be locked and unlocked remotely from other devices.
- The calendar's week can start on Sunday, and the lunar calendar can be turned off.
- The calendar can mark the holidays of other regions.
- The phone apps can change their icon in the settings.
- Done tasks show the time from creation to completion.
- Admins can list accounts, reset passwords and delete accounts in the settings and on the command line.
- When self-hosting, the first admin can be created in the web page or the app with a setup code.
- Cloud drive sync supports Qiniu, Aliyun OSS and WebDAV without a password.
- Cloud drive sync can change its account without turning sync off and on again.
- Images AI read can be kept, dropped or left for AI to decide.
- The desktop app shows reminders missed while it wasn't running at its next start, up to 72 hours back.
- Desktop widgets on macOS and Windows tuck in when dragged to a screen edge, which can be turned off in the settings, and can stay always on top.
- With cloud drive sync, the desktop mini window and widgets can sync at once.
- Added the setting "Clicking the menu bar icon" ("Clicking the tray icon" on Windows), which can open the main window instead.
- Running the Windows installer as an administrator installs for all users.
- Android's reminder card has "Got it".
- On Android, the nexttodo://add link and a home screen shortcut open quick add.
- Added "Sponsor" to About in the settings.

### Improvements

- The privacy lock's idle time adds 1 hour, never and custom, and the desktop app starts locked.
- Tasks without a repeat also have a "Repeat" row in the details, reading "Never", that opens to set one.
- The calendar's month is its title, phones keep the views in a menu, and on computers Esc or a click on empty space closes the details.
- Today is in a filled circle in the calendar, and "Today" goes back to it when another day is selected; Android's month widget has "Today" on other months too.
- AI organize also looks at tasks in subfolders.
- When AI organize adds tasks that haven't started yet, it says when they show up.
- When there are over 200 tasks, AI organize says it looks at the first 200 only.
- When AI can't see images, the message can go straight to the settings.
- Passwords no longer need at least 8 characters.
- Password fields can show the password.
- Each group in the filter dialog can fold up, showing how many are picked in it.
- Local mode's account is named "Me" instead of "This device".
- Signing in with a cloud drive's address as the server points to "Use on this device", and a failed sign-in at Nutstore suggests an app password.
- When the system turns reminder notifications down on Android, the settings warn they may not sound or pop up.
- Tapping the circle on Android's reminder card completes the task.
- Android's Next and Week widgets leave out folder names when colors already tell the folders apart, fitting more tasks.
- Android's month widget writes as many tasks in a day as fit, no longer three at most.
- Android's month widget saves height and shows a line of titles at 4×3 too.
- Android's widget settings explain how to add a widget.
- When Android's system WebView is too old, the app explains it needs updating instead of showing a blank page.
- On Windows, the first start at login shows a notification that the app is running in the background.
- The Android and desktop installers are smaller.

### Fixes

- Fixed some vivo phones refusing to install the Android app for lacking a developer certificate.
- Fixed due dates staying on an unselected day when set to repeat on certain weekdays or days of the Gregorian month.
- Fixed Android widgets often missing tasks added on other devices with cloud drive sync.
- Fixed Android widget refreshes being put off for hours after errors that won't go away by themselves.
- Fixed the phone apps' sign-in and other buttons staying disabled when the server doesn't answer.
- Fixed iOS taking back a reminder already shown after its task's title changed.
- Fixed AI organize still deleting by default a task that changed after organizing, such as a repeating task done once.
- Fixed applying AI's done suggestion completing a repeating task once more when that time was already done elsewhere.
- Fixed AI replies not being read when text followed a code block.
- Fixed the image's reference getting lost when typing right after pasting an image into the description.
- Fixed the description's button bar covering text in the editor.
- Fixed the message bar covering the quick add bar while writing in it on phones.
- Fixed options popping up when swiping the task details starting from the "Reminders" row.
- Fixed the details still showing the old task after switching to another day in the phone calendar.
- Fixed the calendar timeline's hours not fitting with a larger system font on Android.
- Fixed the add bar's buttons flickering when switching pages.
- Fixed a flash of light colors when opening in dark mode.
- Fixed an error message sometimes popping up after switching themes.
- Fixed Android's reminder card jumping up and down when opening "Snooze".
- Fixed the Windows tray mini window opening at the wrong size after the screen scaling changed.
- Fixed windows on Windows not reconnecting or updating reminders at once when coming back from hidden or minimized.
- Fixed the desktop app's backup dialogs still saving and opening .db files, so .tar backups couldn't be picked on macOS.
- Fixed connected devices still syncing after a password reset on the server's command line.
- Fixed create-admin wrongly complaining about the password length when run without a terminal.

## 0.1.473 · 2026-12-01

### New features

- AI organize can apply its changes to a folder straight away, without confirming each; they can be undone afterwards.
- AI can keep several model setups to switch between at any time.
- Added AI usage, showing each call's tokens and time by period, kind and model.
- AI organize has quick prompts that fill in common requests with a tap; they sync with the account.
- Custom providers can use the Responses API format.
- Added "Tasks in folder colors", on by default: check circles and tasks in the calendar and graph take their folder's color, while states such as overdue and waiting keep theirs.
- Added gray to the accent colors.
- App reminders can show the first line of the description.
- The command line and agents can see AI usage and change the quick prompts; the agenda can start from an earlier day and list done tasks.

### Improvements

- Tap the description's text to edit it in place, and tap elsewhere to save; an empty description opens for editing with the details.
- AI add only adds new tasks; the parts of the text that change existing tasks can go to AI organize with a tap.
- AI organize can set, change and clear start times in a folder.
- The date picker can pick the month and year directly, and swipes between months on touch screens.
- Swiping the calendar on a phone moves the grid with your finger, and the next page slides in.
- Tapping an empty slot in the timeline only selects the hour; typing starts with "+", so the keyboard no longer covers the grid.
- The month view with titles keeps its header in place when scrolling down.
- On computers the calendar's month joins the title bar, and the month view fits the whole month on one screen.
- The calendar's and widgets' month views show 4 to 6 rows as needed, and the day-off and workday marks have a background.
- Titles that don't fit in the calendar's timeline and month views are cut off without an ellipsis; the same on Android's timeline widget and month widget (Android 12 and later).
- Swiping tasks left and right is off by default; in the settings choose complete or delete for each direction.
- On phones the quick add bar's buttons come and go with the keyboard.
- Turning off the privacy lock, changing the PIN and renewing the recovery code first ask you to verify it's you.
- Cloud drive sync fetches many changes at once more quickly, without updating the page one by one.
- Cloud drive sync tells failed authentication apart from refused access, with the status code.
- Android and desktop widgets follow the accent and folder colors; Android's notifications and reminder card follow the accent color.
- Android's month widget can go to the previous month and the next two, with done tasks struck through.
- Android's quick add card says where a task went when it closes.
- The Android widget list shows a fixed preview when it can't make one.

### Fixes

- Fixed Android widgets turning into another kind of widget after refreshing.
- Fixed Android's month widget not laying itself out again after being resized.
- Fixed Android's timeline widget cutting off hours and tasks with a large system font.
- Fixed the calendar's title being squeezed into a column on phones with a large system font.
- Fixed the grid showing through the top bar for a moment when switching to the timeline on phones.
- Fixed browsers' password managers filling the username into the search box.
- Fixed "New folder" not lining up with the folders' icons and names in the folder list.
- Fixed reminders in the Windows notification center not opening their task.
- Fixed the app crashing on Windows when opened again just after starting.
- Fixed Esc closing a dialog while picking characters in an input method.

## 0.1.429 · 2026-11-28

### New features

- Added dropping: a task you won't do can end and stay on record, no longer holding up its follow-ups.
- A due date can be within some days after the prerequisites are done.
- Reminders can go off from the due time, from the start, or at a set moment.
- Added the "Every official workday" repeat, following the Chinese mainland's days off and made-up workdays.
- The calendar shows festivals and solar terms, and marks the Chinese mainland's days off and made-up workdays.
- Added the calendar's timeline view, to see a week by the hour.
- The month view can show tasks' titles in its cells.
- The calendar can add tasks straight to the day picked, or hand them to AI, which puts what names no day on that day.
- Done times can be changed, to record the day a task was really done.
- Next can expand the chain of tasks after one in place.
- Added "Show in folder", to go from anywhere to a task's folder.
- The graph can quick add tasks.
- Added "Chain" to batch actions, linking the tasks picked in order.
- The description editor has checklist, bulleted list and numbered list buttons.
- Added exporting and importing backups, to move data between local mode and a server.
- Common settings such as default reminders, the accent color and the calendar's switches follow the account across devices.
- In local mode with cloud drive sync, the app shows when it last synced and can sync now.
- In local mode with cloud drive sync, the AI setup can sync through the drive, so any device that's on can organize.
- Accent colors can be your own.
- Folders can have colors of your own, and the preset colors are brighter and easier to tell apart.
- AI organize can set folders' colors and icons.
- AI and agents can write lunar dates, which the server works out.
- Added Android's quick add card, opened from widgets, the icon's menu, the quick settings and the system share sheet.
- Added Android's Week, Timeline and Month widgets.
- Widgets' look can be adjusted in the settings.
- Added desktop widgets, up to 6, staying on the desktop to show Next, the agenda, a week, a month, the timeline or a folder.
- The menu bar mini window can switch to the agenda, a week, a month and the timeline.
- The web and desktop apps have a send key setting for AI, which can send with Enter.

### Improvements

- Tasks in order sit together in a folder, each follow-up right after its prerequisite.
- Next sorts by the due dates of the follow-ups a task holds up, and points out a prerequisite due later than its follow-up.
- Next's groups can be collapsed; start times can count back from the due date.
- With today picked, the calendar lists overdue tasks first.
- In the details, the due time shows how long is left or how long it's overdue.
- After drawing a line in the graph, you stay in drawing mode for the next one.
- Dialog buttons stay at the bottom, reachable without scrolling.
- Picking a time starts at the nearest five minutes after now.
- A single line break in the description's preview shows as one.
- Tapping a title starts editing where you tapped.
- Picking prerequisites and follow-ups, the search box offers to add a new one.
- On phones in portrait, the quick add bar has two rows with a button to attach files, and images alone can go to AI.
- On computers, dropping files anywhere on a page with a quick add bar puts them in the bar.
- The path above a folder page can be tapped to go back to that level.
- Quick add remembers the folder picked last, or one set in the settings.
- Default reminders can be at a time of your own.
- Tasks AI makes take the default reminders too.
- The settings are grouped anew by topic.
- Cloud drive sync reads other devices' changes more quickly.
- The top bar on phones is shorter, showing more.
- The folder tree in the computer's left column remembers which folders are collapsed, and can expand or collapse all at once.
- The Next and Agenda widgets can shrink to one cell.
- From Android 15, the launcher's widget list shows the widgets' previews.
- Widgets on Android 11 and earlier have rounded corners too.
- Android's settings can open reminders' sound and vibration directly.
- When a page fails, a bar tells you, with the error's details to see and copy.

### Fixes

- Fixed edits to a title being lost when closing the details while editing it (by pulling down, going back, or switching to another task).
- Fixed AI setting things that have to wait until a day as their due date.
- Fixed attachments being lost when adding the original text after AI failed.
- Fixed Android widgets not showing the next time after a repeating task was done offline.
- Fixed AI failing altogether when the model wrote reminders in a format that wasn't accepted.
- Fixed Android in local mode not telling of updates when only the web app or the server was updated.
- Fixed a gray band in the system bars, with hard-to-see icons, on some Android phones.
- Fixed Esc not leaving the graph's drawing mode on computers.
- Fixed right-clicking a task selecting the text above it on computers.

## 0.1.329 · 2026-11-23

### New features

- Added the calendar, showing each day's due and done tasks by month or week, with lunar dates; the year view is shaded by how many tasks were done.
- Added the done record: each time a repeating task is done is noted, and can be seen in its details.
- Monthly and yearly repeats can follow the lunar calendar, and the date picker's month shows lunar dates.
- Repeating tasks can repeat until a set day, and are done after the last time.
- Added "Skip this time", to skip a repeating task once without counting it done.
- A task can have several reminders, and tasks with only a date can have reminders by the day.
- Added default reminders, added when a due date is first set.
- Added the daily digest: the app notifies you once a day, at a set time, of open tasks due today and overdue.
- Added "Hide notification content", which keeps tasks' titles out of the app's notifications.
- Added the privacy lock: the web and desktop apps lock after being idle for a while, and unlock with a PIN.
- Added the history page, listing 90 days of changes, with before and after for each part, to undo them, or to see only deletions.
- Folders can have a color and an icon.
- Added copying folders, with their tasks, attachments and dependencies.
- Added accent colors, from 7 presets.
- Added Android's Agenda widget, listing tasks that are overdue or due in 7 days.
- The command line and agents can copy folders, set folders' colors and icons, skip a time, and see the agenda and a batch's changes in detail.
- Servers using HTTP can be connected to.
- AI can use models running on the computer or the local network, such as Ollama; with a server, the admin turns this on.

### Improvements

- An app newer than its server asks you to have the admin upgrade it, and About shows the server's version.
- The cloud drive sync page links to a setup guide.
- The interface's wording is now consistently plain and written.

### Fixes

- Fixed repeating tasks being done twice when completed (also from notifications and widgets) while the list hadn't synced.
- Fixed a reminder coming back after completing its task from the notification and opening the app offline.
- Fixed catching up on an overdue task repeating by due date skipping past today and missing today's time.
- Fixed undoing a new folder also deleting the tasks and folders put in it afterwards.
- Fixed the command line's and agents' history leaving out start time changes and showing some repeating tasks' completions as "No change".
- Fixed tasks in the Next widget not turning red past their due time.
- Fixed "Use on this device" being out of reach on the sign-in page while the keyboard was up.
- Fixed the names on the left of a task's details being squeezed.
- Fixed a strip of the list staying above the quick add bar when switching from the settings to a folder on Android.
- Fixed AI's model name flickering when opening the settings.

## 0.1.287 · 2026-11-19

### New features

- Added attachments: tasks can have images and files, which every app can view and save.
- The command line and agents can add, read and delete attachments too.
- With "Read images" on, AI can read the images among the attachments.
- Added cloud drive sync: devices in local mode can sync through WebDAV (like Nutstore) or S3.
- Added the iOS app, with local mode and due reminders, installed with SideStore.
- Next can show only some folders' tasks, and the command line and agents can query by folder.
- A repeating task's last completion can be undone in its details.
- On computers, the left column and the details can be dragged wider or narrower.
- The desktop app's main window and menu bar mini window can be zoomed separately; the mini window starts a step smaller.
- Added the installer for Intel Macs.

### Improvements

- A repeating prerequisite done this time unlocks its follow-ups until its next start.
- Done tasks can be picked as prerequisites and follow-ups too.
- AI sets repeats for what the text says is done regularly.
- Folders' counts include open tasks in their subfolders.
- Bars that only tell a result go away after 3 seconds, and one with Undo goes away at the next change.
- With pop-up reminders on, Android shows reminders that came due while locked and weren't handled after unlocking.
- When the system keeps Android's local mode off the network, the app says why and offers to open the settings.
- Updating across several versions shows their changelogs together; opened from outside, as from a widget, the app shows it when you come back.
- Agents' and the command line's writes can be sent again with the same change ID without taking effect twice.
- Text on the pages lines up on the left, and guide links are underlined.
- Added the GitHub repository to About.

### Fixes

- Fixed the system bars covering the top and bottom bars on some Android phones.
- Fixed local mode not opening after signing out offline.
- Fixed changes possibly being lost when completing from a notification or widget timed out or was rate-limited.
- Fixed long values in the settings squeezing their names onto two lines.
- Fixed both options dimming when picking "Use on this device".
- Fixed closing the menu bar mini window bringing the main window to the front.

## 0.1.224 · 2026-11-16

### Fixes

- Fixed some servers not upgrading to the new version from the settings.

## 0.1.221 · 2026-11-16

### New features

- Added folder sharing, to split up work with others.
- Added the desktop app's menu bar mini window, to see and add tasks without opening the main window.
- Added AI notes, to give AI standing instructions for each folder.
- Start times can have hours and minutes.
- Android can write only some folders to the system calendar.
- Added the changelog, shown after updating.

### Improvements

- The widgets' "+" opens the app's quick add.
- The app starts faster.
- The Android installer is nearly half the size.
- About checks the server's latest version again when the admin opens it.

### Fixes

- Fixed widgets not showing with many tasks.
- Fixed tapping a widget's edge opening the add box by mistake.
- Fixed the reminder and repeat options being squeezed into a column on narrow phones.

## 0.1.201 · 2026-11-14

### New features

- Added start dates: tasks before their start date stay out of Next.
- Added batch actions, to complete, move or delete several tasks at once.
- Tasks and folders can be dragged into other folders, and on computers folders can be dragged to reorder them.
- Added "Keep recently done", leaving done tasks in place.
- Android notifications have Done and Snooze buttons, and pop-up reminders were added.
- Next and the widgets show a task's step in its order.
- Due times can be typed.
- New tasks can be added while picking prerequisites or follow-ups.
- The server has a command to reset a user's password.

### Improvements

- Added transitions when expanding, collapsing and switching.
- Menus are more compact with a mouse.
- Bars can be closed by hand.
- "Move to…" no longer offers the folder a task is already in.
- The graph notes the start dates of tasks not started yet.
- About shows the current version, and links to the QQ group.
- The widgets' "+" opens the add box directly.

### Fixes

- Fixed the desktop app showing reminders that had passed.
- Fixed the model list not loading without a model name.
- Fixed the time box being cleared after picking a time.
- Fixed number boxes not bringing up the number keyboard.

## 0.1.179 · 2026-11-12

### New features

- Reminders can be any time before.

### Improvements

- The settings page on computers is a single centered column.
- "Launch at login" is a switch.
- On macOS the window buttons line up with the top bar's, and no longer overlap in narrow windows.

### Fixes

- Fixed reminder times showing as decimals.
- Fixed large numbers being cut off in number boxes.

## 0.1.176 · 2026-11-12

### New features

- Monthly repeats can pick days of the month.
- Added "Every year" to repeats.
- The command line, MCP and AI support these repeats.

### Improvements

- The guide covers monthly and yearly repeats.

## 0.1.172 · 2026-11-12

### New features

- The admin can upgrade the server with one click in About.

### Improvements

- The deployment guide covers setting up with only a public IP.

## 0.1.170 · 2026-11-12

### New features

- Added repeating tasks.
- Added check-ins, to see how many times a repeating task was done.
- Android can write open tasks with a due date into the system calendar.
- AI organize can change due dates and repeats in a folder, and complete, move, delete and add tasks.
- The admin can see in About whether the server has a new version.

### Improvements

- The settings are a page of their own, with subpages by topic.
- Android widgets lay themselves out by size, and their text size can be adjusted.
- The due date panel is a month calendar, and the controls look the same.
- AI judges the order of tasks in a folder more accurately.
- The deployment guide covers Nginx and server panels.

### Fixes

- Fixed the list jumping while picking prerequisites or follow-ups.
- Fixed going back to the sign-in page when local mode couldn't open its data.
- Fixed Huawei phones without Google services not connecting to the server.
- Fixed an error when pasting text copied from apps like QQ.
- Fixed the view switch covering the details in narrow windows on computers.

## 0.1.145 · 2026-11-08

### New features

- Updates can be checked for by hand in About.

### Improvements

- AI no longer leaves out things the text mentions, and writes shorter descriptions.
- AI says why when it fails.
- Error messages are all in Chinese.

### Fixes

- Fixed AI failing with several tasks in order.
- Fixed models not being reachable in local mode with a fake-ip proxy on.
- Fixed installing the command line failing on macOS.

## 0.1.139 · 2026-11-08

### Fixes

- Fixed an error when installing the command line on macOS.
- Fixed AI leaving things out of short texts.

## 0.1.134 · 2026-11-07

### New features

- Added local mode, to use the app without a server or account, with backup and restore.
- Added AI organizing of existing tasks.
- The desktop app carries the command line, installed with one click.
- Launched the website and guide.

### Improvements

- Folders with many dependencies no longer lag.
- Prerequisites and follow-ups are picked folder by folder.
- AI writes descriptions in written style, and puts new tasks after the existing ones.
- Overlays and done tasks collapse with an animation.
- After the server is restored from a snapshot, devices download the data again by themselves.

### Fixes

- Fixed Enter confirming English in a Chinese input method submitting by mistake.
- Fixed the keyboard flickering when switching to AI on phones.
- Fixed long presses or swipes opening the folder menu by mistake on phones.
- Fixed a task collapsing early when completed, undone and completed again.

## 0.1.77 · 2026-11-04

### New features

- Added AI, which organizes a piece of text into tasks in order.
- Added the command line for macOS, Linux and Windows, which can install a skill for Claude Code and Codex.
- After making a token, the agent setup can be copied directly.
- Agents can change part of a description and query AI requests.
- When a task being edited is changed by another device or an agent, you can choose which version to keep when saving.
- On computers, drag to reorder and right-click for menus.
- Quick add's draft stays across page switches and restarts.

### Fixes

- Fixed Android widgets showing old data or tasks of another account.

## 0.1.59 · 2026-11-04

### New features

- NextTodo's first public release.
`;export{e as default};