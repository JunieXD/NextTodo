# AI

Hand AI a long passage you jotted down, and it turns it into one task or several: titles, descriptions, start and due times, reminders and dependencies are filled in, as are repeats the text mentions (like "team meeting every Monday") and lunar days (like "the 15th of the 8th lunar month"); tasks with a due time get the default reminders when the text doesn't say how to remind, and nothing in the text is lost. Screenshots and photos can go along too. AI can also organize the tasks already in a folder.

NextTodo doesn't provide AI: it uses an API key you get from a model provider, who charges by usage.

## 1. Get an API key {#key}

An API key is a string of characters (usually starting with `sk-`) that lets you use a provider's models. Keep it to yourself. Pick any provider:

| Provider | Console | Notes |
|---|---|---|
| DeepSeek | [platform.deepseek.com](https://platform.deepseek.com) | Usable from mainland China |
| Qwen | [Alibaba Cloud Model Studio](https://bailian.console.aliyun.com) | Usable from mainland China |
| OpenAI | [platform.openai.com](https://platform.openai.com) | Needs a payment method from outside mainland China |

The steps are much the same:

1. Sign up and sign in to the provider's console, verifying your identity or topping up as it asks.
2. Create a key on the console's "API Keys" page.
3. Copy it right away and keep it safe: most providers show the full key only when it's created.

Other providers with an OpenAI-compatible API work too: choose "Custom" and fill in its API URL and model name. For those that offer only `/responses`, not `/chat/completions`, open "More options" and switch "API format" to "Responses".

### Models on your own computer {#ollama}

Models running on your own computer, like Ollama and LM Studio, have OpenAI-compatible APIs too. Choose "Custom" for the provider:

- **API URL**: `http://<address>:11434/v1` for Ollama, `http://<address>:1234/v1` for LM Studio.
- **API key**: they don't check it; write anything, like `ollama`.
- **Model**: click "Fetch the list from the API" and pick a model you've downloaded.

What address to write depends on who reaches the model:

- **Used on the device**: the app reaches the model itself. Write `127.0.0.1` when the model is on the same computer, or the other computer's LAN IP when it's on another one on your local network. Ollama accepts only connections from its own computer by default: on that computer, set the environment variable `OLLAMA_HOST` to its LAN IP (like `192.168.1.10`). Ollama has no password, so don't let it listen on a public address.
- **Connected to a server**: the server reaches the model, and can't reach one on your phone or computer. The model must be on the server's machine or its local network, with the address as seen from the server; the admin must allow it first, see [Models on the internal network](./server#lan-model).

Small models don't always answer in the format asked: click "Test" before using one.

## 2. Set it up in NextTodo

1. Open "Settings → AI" and click "Add setup".
2. Choose the provider, and the API URL and model are filled in; for "Custom", fill in both yourself. The thinking effort, reading images, the setup's name and an API URL filled in for you are under "More options", and can usually stay as they are.
3. Paste the API key into "API key".
4. Click "Test": success means the setup is right; on failure it shows the provider's reason, like a wrong key or no balance left. The test also tries whether the model can read images, turning "Read images" on or off to match; see [Attachments and images](#images).
5. Click "Save".

<img src="../../../../docs/images/en/guide-ai-config.webp" width="270" alt="Settings → AI → Add setup, with DeepSeek as the provider">

You can add several setups, like a free one and a better one. Tap one in the list to switch to it; the one in use is ticked. Tap "›" at the end of a row to change or delete it.

Connected to a server or [syncing through a cloud drive](./local#drive), once there is one, "Storage" shows below the list, shared by all setups; the first is kept on this device:

| Storage | Keys kept | When AI runs |
|---|---|---|
| This device only | On this device | While this device is online |
| Sync to the server (connected to a server) | On the server, encrypted | Once sent, the device can go offline; the server runs it |
| Sync to the cloud drive (used on the device, [syncing through a cloud drive](./local#drive)) | On every device and the drive, not encrypted (encrypted on the drive [with encryption on](./local#drive-encryption)) | On any device that's open |

Used on the device without cloud drive sync, there is no such choice: setups are kept on this device only. Choosing "Sync to the cloud drive" asks once to confirm: the device has no key to encrypt with, so API keys go to the drive unencrypted, and anyone who can read that folder on the drive can see them; not so [with the drive's data encrypted](./local#drive-encryption), and then it doesn't ask. When syncing stops, the setups on this device are deleted: fill them in again to use them.

"Sync to the server" needs the server to have an encryption key set, see [Deploy a server](./server#ai). Going back from syncing to "This device only", the API keys on the server or the drive can't come back: fill them in again for each setup on this device.

The higher the "Thinking effort", under "More options", the more careful AI is, and the slower and more costly.

To see how many tokens you've used: the "Usage" group on the same page has the calls and tokens of the last 30 days; click "Calls" to filter by time, kind and model, and see each call's input and output tokens, time taken and output speed, kept 90 days. NextTodo doesn't estimate costs: the provider's bill is what counts. In local mode with cloud drive sync, each device lists only its own calls.

## 3. Turn a passage into tasks

1. Tap ✦ in the add box to switch to AI add.
2. Write what you need to do, as it comes to you, as long as you like. Enter makes a new line by default.
3. Tap the send button. In the web version and the computer apps, Ctrl + Enter (⌘ + Enter on macOS) sends too; to send with Enter, set "Send key" to "Enter" in "Settings → Lists and adding", and Shift + Enter makes a new line.

No need to wait once sent: an "AI at work" row appears at the top of the list, turning into tasks when done, and the bar says how many were added. If you don't like them, tap "Undo": the text is still there, to change and try again. If you switched to another app after sending (say, from the quick add window), this device sends a system notification when it's done, saying what was added; the web and HarmonyOS have no such notification.

Tasks go in the folder of the add box. When the text says which folder ("put it in Work"), or a task clearly belongs in another folder, AI puts it there, and the bar says which folders.

When it fails, the row says why. Tap it to try again, change the text and try again, or "Add as written" as one task.

AI add only creates tasks and never touches those there are: text with the name of an existing task, or about one (like "the paper is due January 17"), becomes a new task all the same. To change existing ones, use [AI edit](#edit) in a task's menu, or a folder's [AI organize](#tidy).

What's sent to the provider:

- The text, the time it was sent, the folder's path and the [AI notes](#notes) used.
- The numbers, titles, due times and dependencies of the folder's open tasks (up to 50), so AI can put new tasks after existing ones. Existing tasks' descriptions aren't sent.
- The paths of the folders you can add tasks to (up to 200), so AI can put tasks where they belong.
- In a shared folder, also the display names and usernames of the owner and members, to set assignees as the text says.
- With attachments, also their names and types, and the images themselves when "Read images" is on.
- When it mentions a plugin, also what [Have a plugin do it](#plugins) lists.

### Attachments and images {#images}

Paste or drag images and files into the add box to send them with the text; with an image the model can see, no text is needed. When done, the attachments go on the tasks made. Whether the images the model read are kept is up to "Images AI read" in "Settings → AI": "Keep", "Drop", or "AI decides" (the default: photos, receipts and such go on the tasks, and screenshots of mere text are deleted once their text is in the tasks). Undoing the organizing brings the request back, images and all.

- When the model can read images (provider docs usually say "vision" or "multimodal"), open the setup in "Settings → AI", then "More options", and turn on "Read images": images go to the model with the text, and what's in them goes into the tasks too, like a meeting time in a screenshot or a list in a photo. "Test" sets this switch for you.
- Up to 10 images each time, up to 5 MB each, in PNG, JPEG, WebP or GIF. Images the model can't see (with "Read images" off, or beyond these limits) are marked "AI can't see it" in the add box, and only their names and types are sent.
- Files that aren't images send only their names and types, not their contents.

## 4. Organize existing tasks {#tidy}

Tell AI in your own words what to do with a folder's tasks. It can:

- Rewrite titles and descriptions, add or change dependencies, change start and due times, reminders and repeats.
- Mark tasks done or open them again, delete, move, create, and reorder them (sorting only this level).
- Give this folder and its subfolders colors and icons (only those you can change yourself).

Assignees aren't changed. Tasks in subfolders count too: say "move everything overdue to today" at the top level, and overdue tasks in every folder change; shared folders (yours shared with others, and others' shared with you) are organized from inside them.

AI only suggests by default, changing things once you confirm; or choose to apply when it's done.

1. Tap the magic wand "AI organize" before "…" next to the folder's title (or right-click the folder on a computer and choose it).
2. Write what you want, like "book the hotel before the flights", "push the report back to next Friday" or "merge duplicate tasks"; or tap a quick prompt below the box, like the built-in "Clean up titles and descriptions", which puts its text in the box in place of what is there; Ctrl+Z (⌘Z on a Mac) brings that back. Tap "Edit" at the end to rename, change or delete them, or add your own; quick prompts follow your account, the same on every device. Enter makes a new line; tap "Organize" to send. In the web version and the computer apps, the send key works too, as in the section above.
3. When it's done, the top of the list shows "N suggestions to review". Tap it:
   - Each task starts with AI's reason, with a checkbox for each change below; new tasks and reordering each have a group of their own.
   - Uncheck the changes you don't want, and tap "Apply N changes". They can be undone.
   - To drop the suggestions, tap "Drop"; to start over from the tasks as they are now, tap "Run AI again".

For organizing you do often without checking each change, turn on "Apply when done" before sending (this device remembers it): when AI is done, the first device to open NextTodo while online applies the changes as checked by default, the bar says how many, "Undo" changes them back, and the suggestions stay for you to review. Tasks you changed after sending aren't overwritten: that batch waits for you as usual.

When you don't say what you want, AI only rewrites titles and descriptions and adds missing dependencies; changes like deleting, completing or moving are suggested only when you ask for them.

What's sent to the provider: the titles, descriptions, start and due times, reminders, repeats and dependencies of the open tasks in this folder and its subfolders (up to 200), the titles of the 20 most recently done, the subfolders' paths, and these folders' colors and icons. When you mention a plugin, also what [Have a plugin do it](#plugins) lists.

### Change just one task, or a few {#edit}

To change only the task at hand, use "Edit with AI", without saying which one:

1. Right-click the task, or open its details and tap "More" at the bottom, and choose "Edit with AI".
2. Write a sentence, like "move to Friday 3 pm", "split into steps" or "rewrite the description properly". Tap "Edit" with nothing written, and AI redoes it from its title and description: a quick note like "meeting with Wang tomorrow 3pm bring the report" becomes a short title with the time set.
3. The changes take effect at once; the bar says what changed, and "Undo" puts it back. With the details open, a row above the description shows how it's going.

The task keeps its number, dependencies, attachments and completion history; if it has pictures and the model can read them, what they say is used too. To change several together, select them with [batch actions](./basics#batch-actions) and choose "Edit with AI…" under "More"; then you can pick between reviewing each change and applying them all.

Only the tasks picked (titles, descriptions, times, reminders, repeats, tags and pictures), the titles and due times of the other open tasks in the same folder, the folders' paths and descriptions, and your notes for AI are sent to the provider; what goes along when you mention a plugin is in the [next section](#plugins).

## 5. Have a plugin do it {#plugins}

When you mention a plugin, AI can have it do the work, with no need to open the plugin yourself. With Habits installed, say:

- In AI add, write "Add a habit: 8 glasses of water a day. And hand in the weekly report tomorrow". The report becomes a task as ever, and a row at the top of the list says "Add habit: Drink water, 8 times a day": tap "Run" and it's there. If you don't want it, open the row and choose "Add as tasks" or "Delete".
- In AI organize, write "Turn the morning run into a habit". The suggestions have a group for the plugin, to check and apply along with the others. Once the habit is there, the old task is deleted.

The bar afterwards has "Undo", which takes back what the plugin did too.

- **What to say**: the plugin's name, or a word its author has given it, like "habit" or "check in". Tap a plugin in "Settings → Plugins": the words it goes by are listed under "Use by AI".
- **Confirming first**: for a plugin you trust, choose "Run right away" under "Use by AI", and in AI add there is nothing to tap from then on; in AI organize, what comes along with other suggestions still waits for you to apply them, unless "Apply when done" is on. Choose "Never" to keep AI from using it.
- **Where it runs**: on one of your devices with NextTodo open and the plugin on. If you are told there is none, open one, then tap "Run".
- **When it can't**: if the plugin has no such feature, you are told why, and what you wrote becomes a task as ever. AI can't use a plugin whose author has written no actions for it: let the author know.
- **What else is sent to the provider**: when you mention a plugin, the model is asked once more, with your text, the tasks just made, the plugin's description and what is in the plugin already (which habits you have, say).

## 6. AI notes {#notes}

Some requests are the same every time, like "start titles with the module name" or "a due date without a time means 18:00". Write them as AI notes, and AI follows them every time it works in this folder, without your writing them into the text or the request.

- Each folder can have its own; the top level's are the global notes. When AI works in a folder (turning a passage into tasks and organizing existing tasks both count), the notes on the way from the top level to that folder are all used; where an inner folder's differ from an outer one's, the inner ones win.
- Notes are yours alone: in a shared folder, everyone writes their own. Global notes apply to folders others share with you too.
- [Agents you connect](./agent) can read your notes too, and may follow them as they add or organize tasks for you; to have one change them, just tell it.
- Notes say how to do things, not what to do: if they ask for English titles and this time you only ask to postpone a task, AI won't change titles on the way.

There are two places to edit them, opening the same editor:

- The "Notes" group in "Settings → AI": "Global" is the top level's notes; below are the folders with notes. Click "Add notes for a folder", pick a folder and write. You can write them before setting up a provider.
- The "…" button at the top of a folder page (or right-click the folder on a computer), then "AI notes" (under "More", except at the top level).

In the editor, parent folders' notes are listed first in gray, marked "Also uses". Each can be up to 2000 characters. Save it empty, or click "Clear notes", to remove them. Connected to a server, changing notes needs a connection.

Write concrete requests you can follow, like formats and defaults. AI writes in the text's language by default, so there's no need for notes like "write in English"; try not to let inner and outer notes contradict each other, as AI is sometimes unsure which to follow.

When AI works, the notes used are sent to the provider with what's listed above.
