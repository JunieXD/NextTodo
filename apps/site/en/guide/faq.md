# FAQ

The questions asked most in the QQ group and on GitHub. Each answer comes first; follow the links for the steps.

## Download and install

### There are many files on the release page. Which do I download? {#which-file}

| Device | Download |
|---|---|
| Android phone | `NextTodo-android.apk` |
| Windows computer | `NextTodo-windows-x64-setup.exe` |
| Windows computer, without installing or from a USB drive | `NextTodo-windows-x64-portable.zip`, see [Portable version](./install#windows-portable) |
| Linux computer (Ubuntu, Debian and the like) | `NextTodo-linux-x64.deb` |
| Linux computer (Fedora, openSUSE) | `NextTodo-linux-x64.rpm` |
| Linux computer (other distributions) | `NextTodo-linux-x64.AppImage` |
| ARM Linux computer | `NextTodo-linux-arm64.deb` or `NextTodo-linux-arm64.rpm` |
| Mac (Apple silicon) | `NextTodo-macos-arm64.dmg` |
| Mac (Intel) | `NextTodo-macos-x64.dmg` |
| iPhone | `NextTodo-ios.ipa`, installed from a computer, see [iOS](./install#ios) |
| HarmonyOS phone, tablet or computer (HarmonyOS 5 or later) | `NextTodo-harmony.hap`, installed with a sideloading tool, see [HarmonyOS](./install#harmonyos) |

The ones starting with a lowercase `nexttodo-` are the [command line](./agent#cli) for agents, and those starting with `nexttodo-server-` the [server](./server#no-docker) without Docker, not the app; the other `.tar.gz`, `.sig` and `.json` files and `SHA256SUMS` are for automatic updates and checking downloads. Most people need none of them.

### Edge says the installer "isn't commonly downloaded" and blocks it {#edge-download}

The Windows installer isn't signed, which costs money, and few people download it, so Edge blocks it. In the downloads list, hover over it, click "…" on its right and choose "Keep"; when asked, click "Show more", then "Keep anyway". Windows asks once more as it runs, see [Windows](./install#windows).

### Microsoft Defender says the installer is a trojan and deletes it {#defender}

The installer isn't signed, which costs money, and while a version is new and few people have downloaded it, Defender may take it for malware. Make sure it came from this site or the [releases page on GitHub](https://github.com/JunieXD/NextTodo/releases/latest), then let it through:

1. Open "Windows Security → Virus & threat protection → Protection history", expand the entry, and choose "Actions → Allow".
2. Download the installer again and run it: the first one is gone, and allowing it doesn't bring it back.

To check first that the file wasn't changed, run `Get-FileHash NextTodo-windows-x64-setup.exe` in PowerShell: the result should match this file's line in `SHA256SUMS` on the releases page. If it doesn't, don't run it.

### 360 or other security software quarantined the installer {#security-software}

For the same reason. Make sure the installer came from this site or the releases page on GitHub, then let it through: in the security software, find the installer in the quarantine, restore it and add it to the trusted items; if it warns as you run the installer, allow it.

### The app says it's up to date, but GitHub has a newer version? {#app-update}

When connected to a server, the apps get their updates from that server, so they go no further than the server's version: upgrade the server first. An administrator taps "Upgrade" in "Settings → Server"; without an "Upgrade" button, or when that fails, upgrade with the commands in [Upgrades](./server#升级). Once the server is upgraded, the apps fetch the new version by themselves; to check right away, tap "App version" in "Settings → About".

Local mode doesn't go through a server and gets its updates from GitHub (from a mirror in China when GitHub is slow). SideStore on the iPhone downloads from GitHub too by default, so it may offer a version newer than the server's.

### Why can't I find it in the app stores? {#app-stores}

NextTodo isn't in any app store: that takes paid developer accounts, registration in some countries and a review of every version, which isn't worth it for an open source project kept by one person. Install it from [Download and install](./install); from then on the app checks for updates itself. Apps with similar names in the stores aren't it.

### Does it work on iPhone? {#iphone}

Yes, though it isn't on the App Store: install it from a computer with iloader, signed with your own Apple ID, at no cost and without jailbreaking. Apps signed with a free Apple ID expire after 7 days, so connect the computer and install it again before then, keeping your data; SideStore refreshes them on the phone. See [iOS](./install#ios) for the steps. Apps with similar names on the App Store aren't it.

### Does it work on Huawei's HarmonyOS? {#harmonyos}

Yes. Phones, tablets and computers on HarmonyOS 5 or later (HarmonyOS NEXT) have a HarmonyOS app. It isn't on AppGallery: a sideloading tool signs and installs it with your own Huawei account. The first time takes a computer or an Android phone; after that it can all be done on the HarmonyOS phone. See [HarmonyOS](./install#harmonyos). Huawei phones on HarmonyOS 4 and earlier take the Android installer: follow the [Android](./install#android) steps.

### On HarmonyOS, installing says the app identity in pack.info doesn't match the HAP's manifest {#harmony-identity}

The package is from before 1.1. Download `NextTodo-harmony.hap` of 1.1 or later and install it again as in [HarmonyOS](./install#harmonyos).

### The Android app opens blank, or says “The system WebView needs updating”? {#webview}

NextTodo's pages are shown by the phone's Android System WebView, which must be version 99 or later; phones without Google's services often keep the version they shipped with. Search for “Android System WebView” in the app store and update it (if it isn't there, update the phone's system), then open NextTodo again.

### On Android, installing says the package contains no certificates {#apk-certificates}

The package didn't download completely. Delete it, download `NextTodo-android.apk` again and install it; if it keeps coming down incomplete, download it in another browser.

### Does it work on Linux? {#linux}

Yes. For x86_64 computers there are deb, rpm and AppImage installers, and for ARM64 ones a deb and an rpm, see [Linux](./install#linux). The deb and the rpm use the system's WebKitGTK 4.1, which Ubuntu 22.04, Debian 12, Fedora 38, UOS V25, deepin 23 and later have; older systems such as Kylin V10 and UOS 20 lack it and can't install them, but can use the [web version](./install#web). `nexttodo-linux-x64` and `nexttodo-linux-arm64` on the release page are the command line, and `nexttodo-server-linux-*.tar.gz` the [server](./server#no-docker); neither is the app.

### On Windows, can I use it without installing, from a USB drive? {#portable}

Yes, with the portable version (from 1.9): download [NextTodo-windows-x64-portable.zip](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-windows-x64-portable.zip), put the folder that comes out of it on the USB drive and double-click `NextTodo` in it. Its data is kept in that folder too, so it goes on where you left off on another computer and leaves none of your data there; close its window when you are done, and the drive can be ejected. New versions install themselves. For what to mind, see [Portable version](./install#windows-portable).

### Does it work on macOS 13 or earlier? {#old-macos}

The macOS app needs macOS 14 or later. On a Mac that can't be upgraded, use the [web version](./install#web) in a recent browser: for that computer alone, open the app page; to sync with other devices, open your [server](./server)'s address, or the one another computer at home gives under "[Let other devices connect](./local#lan)".

## The two ways to use it, and syncing

### With just a phone and a computer, do I need a server? {#need-server}

No. There are two ways:

- Choose "Use on this device" on both, and sync them through a cloud drive like Nutstore: changes reach the other within tens of seconds.
- Turn on "[Let other devices connect](./local#lan)" on the computer, and scan its code with the phone to connect, syncing in real time. The phone and the computer must be on the same network (or a mesh network like Tailscale), and the computer must be on.

You need a server only to sync in real time across networks, or to share folders with others. For how the two ways differ, see [Choose how to use it](./#modes).

### My server only has a public IPv6 address. Will it work? {#ipv6}

Yes. Add an AAAA record for your domain pointing to the server's IPv6 address, and have the reverse proxy take IPv6 requests (Caddy does by default; Nginx needs a line `listen [::]:443 ssl;`). With Docker, the container doesn't need IPv6; see [server](./server#proxy). Without a domain, write the IPv6 address in brackets: `[2408:8207::1]` with HTTPS (see [IP address only](./server#ip)), or the whole `http://[2408:8207::1]:8080` for [plain HTTP](./server#http). The phones and computers connecting to it need IPv6 too: mobile data usually has it, but some office and school networks don't, and it can't be reached from there.

### Nutstore says "Drive authentication failed (HTTP 401)" or "The drive refused the request (HTTP 400)" {#jianguoyun-401}

Most likely the password or the username is wrong:

- The password must be Nutstore's **app password**, not the one you sign in to Nutstore with. App passwords are made on Nutstore's website, see [Nutstore's app password](./local#nutstore-s-app-password).
- The username must be the account you sign in to Nutstore with, usually an email address, not your display name. With Chinese characters in either, the message says HTTP 400.

<img src="../../../../docs/images/en/guide-drive-sync.webp" width="560" alt="Settings → Local mode → Sync through a cloud drive, with a Nutstore username and app password filled in">

An app password can read and write your files on Nutstore: don't post screenshots of it in the group. If you already have, delete it in Nutstore's third-party app management and make a new one.

### Nutstore says "The drive denied access (HTTP 403)" {#jianguoyun-403}

From 1.8 on, where Nutstore gives the reason the message says it, such as "Nutstore's data allowance for this cycle is used up". Earlier versions only say HTTP 403: if the username and app password are right and syncing worked for a while, Nutstore's free plan has most likely used up this cycle's upload allowance (1 GB a month): it comes back with the next cycle, and Nutstore's website shows when in your account information. Attachments and large pictures use it up fastest, and plugins that save data often use a good part too. If you'd rather not wait, upgrade your Nutstore plan or use another drive: stop syncing first, then turn it on with the new drive, see [Sync through a cloud drive](./local#drive). It can also be a folder you may not write to: try a folder of your own.

### Signing in with Nutstore's address says "Server error (501)" {#jianguoyun-501}

Syncing through a cloud drive needs no signing in. Tap "Use on this device" at the bottom of the sign-in page, then fill in Nutstore in "Settings → Local mode → Sync through a cloud drive" in the app, see [Sync through a cloud drive](./local#drive). "Connect to a server" is for people who deployed a NextTodo server of their own, and Nutstore isn't one.

### Turning on cloud drive sync says writes at the same time overwrite each other {#drive-overwrite}

This drive overwrites files that are already there. When several devices sync at once, the later write replaces the earlier one and the devices' data drift apart, so it can't be used to sync.

- OpenList: 4.2.7 and earlier overwrite; upgrade to 4.2.8 or newer.
- An Alibaba Cloud OSS bucket with versioning enabled or suspended does the same: [make another](./local#oss) that never had it.
- Otherwise, switch to a drive that has been tested: Nutstore, Qiniu or MinIO, see [Sync through a cloud drive](./local#drive). You can also [let other devices connect](./local#lan) to this computer, or deploy a [server](./server).

### OpenList gives "Drive error (HTTP 500)", though other apps work {#openlist-500}

Most likely OpenList runs in an unprivileged LXC container on Proxmox VE with its "Local" storage. There it fails to replace a file that exists, a [bug of its own](https://github.com/OpenListTeam/OpenList/issues/2168) still in 4.2.10. NextTodo writes each file aside and puts it in place once whole, so that a power cut leaves no half a file, and so runs into it; apps that write straight over the file don't. Run OpenList in a virtual machine or a privileged container instead, or use another drive.

### What happens to a second device's data when it turns on cloud drive sync? {#second-device}

When the drive already has data, the device turning it on later asks first, then replaces all its data with the drive's; the two aren't merged: tasks depend on each other, and two copies changed apart can't be made into one. So turn it on first on the device with the most data, then have the others join.

When both devices already have many tasks, copy the tasks on the device joining later as text or take screenshots before turning it on, then hand them to [AI organizing](./ai) to add them again.

### Does cloud drive sync happen by itself? {#auto-sync}

Yes. Changes reach other devices within tens of seconds, and the app syncs once right away when it comes back to the foreground. To sync now: on phones, tap the line with the sync time under the large title of Next; on computers, the sync button at the right end of that line at the bottom left of the sidebar.

### Is Nutstore's free plan enough? {#free-plan}

For tasks alone, yes. The free plan limits requests and monthly traffic, and several devices together stay within it; attachments and images use the most traffic, and plugins that save data often use some too.

### Can I use Baidu Netdisk, Quark, 123pan, OneDrive, Google Drive or Dropbox? {#other-drives}

Baidu Netdisk, Quark, OneDrive, Google Drive and Dropbox, not directly. A drive must support WebDAV or S3 to sync through, like Nutstore (WebDAV), object storage like Qiniu (S3), or WebDAV on a NAS; outside China there are Koofr (WebDAV) and object storage like AWS S3 and Cloudflare R2 (S3). See [Sync through a cloud drive](./local#drive) for what to fill in.

123pan has WebDAV, but it didn't work for someone who tried: turning sync on checks first whether the drive works, and with 123pan that says "Drive error (HTTP 500)", an error from the drive itself that trying again doesn't change. Use one of those above.

If you want your data in one of those drives:

- Just a backup: in "Settings → Local mode", tap "Backup" and save the file in the drive's synced folder on your computer. With a server, tap your account at the top of Settings, then "Export backup"; an admin can also have the server upload its daily snapshot to a WebDAV or S3 drive, see [Backup](./server#backup).
- Sync between devices: [OpenList](https://github.com/OpenListTeam/OpenList) can serve these drives over WebDAV for you to fill in, but it needs a computer or NAS that stays on to run it.


### Can I sync through Tencent Cloud COS? {#cos}

Yes, as S3; see [Tencent Cloud COS](./local#cos) for what to fill in.

### WebDAV on a NAS behind a tunnel or reverse proxy says "The drive refused the request (HTTP 415)" {#webdav-proxy}

Turning on sync through a drive makes a few folders on it. Tunnels like Cloudflare's pass requests on to the NAS chunked, and the NAS's WebDAV won't take a chunked "make a folder" request, so it answers 415.

- Cloudflare Tunnel: in Zero Trust, open the tunnel's public hostname and turn on "Disable Chunked Encoding" under "Additional application settings → HTTP Settings"; with a config file, add `noChunkedEncoding: true` under `originRequest`.
- Other tunnels and reverse proxies: look for a similar setting, so that requests aren't passed on chunked.

If syncing then says "The drive, or a proxy or tunnel in between, is failing for now (HTTP 502)", the NAS is most likely checking where a "move a file" request moves it to, and through the proxy the scheme (`http`, `https`) or port doesn't match its own: have the proxy rewrite the address in the `Destination` header to the NAS's own, or pass requests on to the NAS with the same scheme and port as outside.

### Can I sync the data file directly with a tool like Syncthing or VerySync? {#syncthing}

No. When both devices have changed things, syncing the data file keeps only one side's, losing the other's changes. Cloud drive sync keeps batches of changes on the drive, which each device merges into its own data in order, never replacing one device's data with another's whole. When two devices change the same thing in the same task (like its title), the one synced later wins, and the earlier text can be found in [History](./basics#log).

To sync a phone and a computer only on your home network, "[Let other devices connect](./local#lan)" on the computer is simpler than syncing files.

### Can I share folders with others while syncing through a cloud drive? {#share-with-drive}

No. Shared folders need a [server](./server), with everyone using accounts on the same one; see [Shared folders](./share). To give someone a copy to work through on their own, [export it as a file](./basics#export).

### Can the web version sync? {#web-sync}

The web's local mode doesn't sync: to move to another device, use a backup file. To use the computer app's data in a browser, open the address the computer's "[Let other devices connect](./local#lan)" shows in the browser; to keep several devices in sync, use the app's [Sync through a cloud drive](./local#drive) or deploy a [server](./server).

### The computer shows several addresses: which one does the phone use? {#lan-address}

Under "Let other devices connect" are the computer's addresses: the one the system goes online with first, then those of mesh networks like Tailscale and ZeroTier (Tailscale's start with `100.`).

- With the phone and the computer on the same Wi-Fi, use the first.
- Apart, with the mesh network on both, use its address.
- Scanning the QR code needs no choice: the phone tries each address and uses the one that answers.

See [Let other devices connect](./local#lan).

### Turning on "Let other devices connect", another program is using the port {#lan-port}

The port is 7878 by default. When another program is using it as you turn this on, the app finds a free one after it and says "Port 7878 is in use; using 7879 instead". Devices connected before keep the old address and need to connect again with the new one. For a port of your choice, change it on the "Port" row.

### After scanning, the phone says it can't reach that device {#lan-firewall}

- The phone and the computer must be on the same local network (or the same mesh network, like Tailscale), able to reach each other. Guest networks and routers with "AP isolation" keep devices from reaching each other; so do some phones' hotspots, where a phone and a computer on the same hotspot can't reach each other: use a router, or connect the computer to a hotspot of the phone's own.
- The computer's firewall must allow NextTodo. The system asks the first time "Let other devices connect" is turned on; if you clicked "Cancel", Windows doesn't ask again, not even after reinstalling: open "Windows Security → Firewall & network protection → Allow an app through firewall", click "Change settings" and tick "Private" for NextTodo. On macOS, in "System Settings → Network → Firewall → Options", set NextTodo to allow incoming connections.

### With the phone connected to a computer, where are Backup, Restore and Import backup? {#lan-backup}

On that computer. While the phone uses NextTodo on the computer, the data is on the computer, and the phone has none of these: on the computer, open "Settings → Local mode" and click "Backup" or "Restore", see [Backup](./local#backup). What was recorded on the phone itself before it was connected stays on the phone and isn't merged into the computer's data, see [Let other devices connect](./local#lan).

### On Android, with NextTodo's network access turned off, local mode won't open {#local-network}

Local mode needs network access too. The app runs a server of its own on the phone, and its page reaches it at the phone's own address, `127.0.0.1`; some phones, with an app's network access off, block even that, and the page can't open. The data is still kept on the phone (and on the drive too, with cloud drive sync on). Cloud drive sync, AI and checking for updates need the network anyway.

### Do the phone and the computer need upgrading together? {#versions}

Best together.

- Cloud drive sync: from 1.10 on, devices on different versions go on syncing. One not upgraded stops only as it reads a change that uses something new (say the upgraded one made a task that repeats every 4 hours), saying "Sync blocked: The drive holds data from a newer NextTodo; update the app first", and goes on syncing once upgraded, losing nothing. A device that joins, or hasn't synced for long, needs the upgrade first.
- With a server: with an app newer than the server, accounts that aren't admins see "The server is older than the app, and some changes may not save; ask the admin to upgrade it"; a server too old for the app to read says which version the app needs.
- Connected to local mode on another device ([Let other devices connect](./local#lan)), with the host older than this device, you see "NextTodo on the host is older than on this device, so some changes may not save. Update NextTodo on the host."

## Next, spans and Available from

### How do Due, Start and Available from differ? {#three-times}

- **Due**: the latest it should be done by. Most tasks need only this.
- **Start**: together with the due, from when to when it takes place, like a meeting from 14:00 to 15:00. Before the start, the task is still in Next as usual.
- **Available from**: it can't be done before then, or you'd rather not see it sooner. Until then, it isn't in Next.

For a meeting next Wednesday from 14:00 to 15:00, set the due to next Wednesday 15:00 and the start to 14:00. For a sign-up that opens on September 1, to see it only then, set Available from to September 1. See [spans](./basics#span) and [Available from](./basics#available).

### A task I added isn't in Next {#missing}

Most likely it has an Available from time (called start time before). Tasks not available yet aren't in Next: in their folder they're gray, marked with a time like "available from Tomorrow 07:30", and they appear when it comes. Tasks still waiting for prerequisites are the same, marked "Waits for 2", appearing once those are all done or dropped. When AI adds a task not available yet, the bar says so, like "AI is done: added “Order the cake”, available from Tomorrow 07:30".

<img src="../../../../docs/images/en/guide-start-time.webp" width="560" alt="In a folder, tasks not available yet and tasks waiting for prerequisites are gray; the setting of when a task is available says it is hidden from Next until then">

To note only when something must be done by, a due time is enough. Available from means "can't be done before this", like a contest whose sign-up hasn't opened, or a coupon you can claim only on the 1st of each month; see [Available from](./basics#available). A meeting's start doesn't keep it out of sight, see [meetings](#meetings).

### I only want a task to show on a day, at no set time {#on-a-day}

Pick only a date for Available from, no time: from midnight that day it is in Next, to do when you have time. If you just want it done today, a due date of today with no time works too: it is in the "Today" group.

### Birthdays and other repeating tasks are always in Next {#repeating}

Done, a repeating task is listed in Next at once with its next due date. To see it only from the next day on, turn off "List a repeating task's next time at once" in "Settings → Lists and adding". The Next widget has what is left to do today, so it lists it from the next day on either way. To keep it out until it's close, tap "+" then "Available from" in its details, choose "Before due", set "Days before" to 7 and tap "Save": it enters Next 7 days before it's due, staying gray in its folder until then, and each time it moves on, Available from moves with it; see [Available from](./basics#available).

To focus on the next few days, you can also tap the title of the "Later" group to fold that group. Which groups are folded is remembered on this device.

### How do I set up something done every month, on no set day? {#monthly}

Something that waits on when others are free, say. Make it repeat "Every month on the last day", then tap "+", "Available from", choose "Before due" and set "Days before" to 30: it enters Next as each month starts, to do on any day of it, and once done comes back the next month. When a day is agreed on for one month, move the due date there and choose "This time only" when asked; later ones stay at the month's end.

### How do I set up a meeting, with a start and an end? {#meetings}

Set the due time to when it ends, then tap "Start" at the top of the panel you picked the date in and set when it begins: that makes a [span](./basics#span); typing "meeting 2pm to 3pm" in the add box works too. On the calendar's timeline it's a block from start to end, across days it's a bar in the month view, and so it is in the system calendar and calendar subscriptions. Before its start it's still in Next, grouped by its due date. For reminders, pick "At start", "15 min before start" and the like, which go by the start. A meeting time set as a start time before is now Available from: tap its chip and choose "Make it the start".

### How do I archive finished projects? {#archive}

Tap "Archive" under "More" in the folder's "…" menu (on computers you can also right-click it). Its tasks no longer remind you, nor show in Next and the calendar, with everything kept. Archived folders are under "Archived" at the end of the Folders page (the sidebar on computers), where you can still open and search them; "Restore" puts one back where it was, see [Folders](./basics#folders).

### Can I have pages like Today, Next 7 days or Inbox? {#upcoming}

Open "Settings → Pages" and tap "Add a filter page": "Common" has "Today", "Tomorrow", "Next 7 days", "Starred", "Inbox" and more, one tap each; see [Today, Inbox and other pages](./basics#pages). Next lists only what you can do now; these pages also list tasks still waiting for prerequisites or not available yet, and "Next 7 days" goes day by day.

To look at a week or a month, use the [calendar](./basics#calendar): tasks sit on the days they're due.

### Waiting for someone's reply, or putting a task aside {#pause}

Choose "Pause" under "[Later](./basics#later)": it stays in its folder, greyed out, out of Next and the calendar, with no reminders, and you can say what it's waiting for. "Resume" picks it up again; see [Pausing](./basics#pause).

### Throwaway tasks: I don't want them in "Done" once done {#no-record}

Delete them instead of completing them. On phones, set swiping left or right to "Delete" in "Swiping tasks" in "Settings → Lists and adding", and a swipe deletes. Deleted tasks stay in History, for 90 days unless you choose otherwise, so a mistake can be undone; see [Can I get a deleted task back?](#restore)

## Reminders

### I set a due time. Why wasn't I reminded then? {#due-no-reminder}

Due times and reminders are set apart: a due time is the latest to have it done by, while when to be reminded differs from person to person and task to task, so a due time brings no reminder of itself. The dialog where you set it has a "Reminders" row below: pick "At due time", or how long before. To have some every time, set default reminders in "Settings → Reminders"; for tasks already there, set them all at once with "Reminders…" under "More" in [batch actions](./basics#batch-actions).

### How many reminders can a task have? {#several-reminders}

Up to 100, more than you'll need. In the details, tap the reminders chip ("+" then "Reminders" when none is set); the menu takes several picks: common ones by the due time and by the start, and "Custom…" for the rest: minutes, hours or days before, or a time some days before (up to 30 days either way), or a time on a set day. Make the ones you use often default reminders in "Settings → Reminders": setting a due date, start or Available from adds the ones counted from it. See [Due dates and reminders](./basics#due-dates-and-reminders).

### Will a reminder set on my computer ring on my phone with the app closed? {#remind-elsewhere}

Yes. Reminders set, changed or completed on other devices, or by an agent, reach the phone without opening the app, though it takes a while:

- Android: about 15 minutes, later while the system saves power; [autostart and running in the background](#background) have to be allowed.
- iPhone and iPad: whenever the system allows, from a few to some dozens of times a day, more often the more you use the app. NextTodo has to be allowed under "Settings → General → Background App Refresh" of the system; when it isn't, the top of NextTodo's "Settings → Reminders" says so. In Low Power Mode, or after you swipe the app away in the app switcher, the system gives no more chances until you open it again.
- HarmonyOS: every 2 hours at best, less often when you seldom use the app; in local mode, only when you open the app.

For one due very soon, in ten minutes say, opening the app on the phone is the surest. If your server can send mail or push messages, you can also turn on [email reminders](./basics#email), which the server sends on time.

### Can a reminder come again if I don't deal with it? {#remind-again}

Yes. In the phone and computer apps, turn on "Remind again if not handled" in "Settings → Reminders": a reminder that pops up and isn't dealt with comes again every 5, 10 or 30 minutes, at most 5 more times; opening the notification, completing the task or snoozing it ends that. HarmonyOS differs; see [Reminders on HarmonyOS are easy to miss](#harmonyos-alerts).

To have just one task remind you again later: tap "Snooze" on its notification or reminder card; if the notification is already gone, choose "Snooze" under the task's "[Later](./basics#later)" in the app.

### When is the daily digest sent? {#digest}

"Daily digest" is a built-in plugin, off by default: turn it on in "Settings → Plugins", and change its time in "Settings → Reminders" (21:00 by default). At that time, if any tasks due today or overdue are still open, one notification lists them; with all of them done, none comes.

### Can it remind me by location? {#location}

Not for now. Reminding you on arriving at or leaving a place keeps the phone locating itself in the background, which drains the battery, and needs location access set to "Allow all the time". To see what's for a place once you're there: tag the tasks #office, #supermarket and so on, tick the tag in the filter of "Next", keep it with "Save", and switch to it with one tap when you arrive, or make it [a page of its own](./basics#pages); see [Tags](./basics#tags).

### On Android, notifications come on time but silently, without popping up at the top of the screen {#silent}

Many Android phones make a newly installed app's notifications silent, or without banners, by default:

1. Open the app's "Settings → Reminders" and tap "Open settings" on the "Sound and vibration" row.
2. Turn on sound, vibration and banners (called floating notifications on some phones) in the system settings.

When these notifications are turned down or silenced, the row says "“Reminders” notifications are turned down or silenced; they may not sound or pop up on time". On Xiaomi, Redmi and other phones running HyperOS, also allow autostart and set the battery saver to "No restrictions", see [Reminders on Android](./install#android-reminders).

<img src="../../../../docs/images/en/guide-reminders.webp" width="270" alt="Settings → Reminders, with Open settings on the right of the Sound and vibration row">

### In Android's notification settings, how do "Reminders" and "Reminders (with the card)" differ? {#two-channels}

Both are NextTodo's reminders. With "Pop-up reminders" on, a card pops up at the bottom of the screen on time, and the notification then goes through "Reminders (with the card)": it sounds and vibrates as usual, but no banner pops up at the top, so the same reminder doesn't show twice. The two can have different sounds. Plugins' notifications come in "Plugin notifications" and "Plugin notifications (with the card)" the same way.

### On Android, reminders stop soon after the app goes to the background {#background}

On time, the system wakes the app to send a reminder. When the system freezes the app or won't let it start by itself, reminders are held back until the app is opened again, and the top of Next says "The last reminder came … late". Set it up like this:

1. In the app's "Settings → System", tap "Open settings" on the "Autostart and battery" row.
2. Allow it to start by itself and run in the background, and lift the battery limits; each brand calls these something else:
   - Xiaomi, Redmi (HyperOS): allow "Autostart", and set the battery saver to "No restrictions". Autostart alone, or adding the app to the battery optimization whitelist alone, isn't enough.
   - Honor, Huawei: under "Apps → App launch" in the system settings, turn off "Manage automatically" for NextTodo, and turn on "Auto-launch", "Secondary launch" and "Run in background".
   - OPPO, OnePlus, vivo and others: search the system settings for "auto-launch" and "battery usage", and let NextTodo start by itself and run in the background.
3. If reminders still come late or not at all (on OPPO and OnePlus phones, say), open "More ways to notice" in "Settings → Reminders" and turn on "Alarm mode": reminders are set as alarms, which usually come on time more reliably, though the status bar may show an alarm icon.
4. If the system still often closes the app, turn on "Backup reminders" there too: when the app doesn't remind you on time, the system calendar does a minute later, even with the app closed. The calendar's reminders have no "Done" button; deal with the task in the app. Turn it off before uninstalling the app, or the calendar goes on reminding you; if the app is gone already, delete the "NextTodo reminders" calendar in the calendar app.

When the server you're connected to can send email, you can also turn on [email reminders](./basics#email) in "Settings → Reminders → Email", to see them in your inbox even if the phone stayed quiet.

### No reminders on the computer {#desktop-reminders}

The computer app must be running. Closing its window is fine: it's still in the menu bar or tray; after "Quit" in the icon's right-click menu, it no longer reminds you. The [portable version](./install#windows-portable) opened from a USB drive quits with its window: minimize it to keep the reminders coming. To have it run when you log in, turn on "Launch at login" in "Settings → System". The web version doesn't pop up reminders; [email reminders](./basics#email) can stand in.

### Can I get reminders on my watch? {#watch}

Yes. A watch shows the notifications your phone passes on: allow NextTodo in the notification settings of the watch's companion app (Huawei Health, Mi Fitness, Wear OS and the like); with an iPhone and an Apple Watch, turn NextTodo's notifications on in the iPhone's Watch app.

### Can the HarmonyOS app send reminders by email, QQ or DingTalk? {#harmonyos-push}

Yes, with a server: reminders by email, QQ and to DingTalk, Feishu and other group bots are sent by the server, whichever app you use. Set them up under "Email and push" in "Settings → Reminders"; see [Email reminders](./basics#email). Local mode has no server, so none of these work there. The HarmonyOS app's own reminders are written into the system calendar, which pops up the notifications; see [Reminders on HarmonyOS](./install#harmonyos-reminders).

### Reminders on HarmonyOS are easy to miss {#harmonyos-alerts}

On HarmonyOS, reminders come from the system Calendar and look the way its notifications are set: some phones don't show its banners by default, only on the lock screen and in the notification shade, where they're easy to miss. Open Calendar's notification settings, under Settings → Notifications and status bar (通知和状态栏) → Calendar, or in Calendar from the menu at the top right, Settings, Notifications:

- tick banners (横幅通知), so they pop up at the top of the screen;
- turn silent notifications (静默通知) off, pick a ringtone (铃声) and turn vibration (振动) on;
- to keep them at the top of the shade, set priority notifications (优先通知).

If you might not feel it in your pocket, turn on "Remind again if not handled" in NextTodo's "Settings → Reminders": after its time a reminder comes 3 more times at the interval you pick, and stops once the task is completed.

HarmonyOS doesn't let sideloaded apps set alarms, and Calendar has no option to make an event ring like one, so a reminder can't keep ringing until you dismiss it.

## AI

### Do I have to host the AI myself? {#ai-setup}

No, and you don't need a server either: it works in local mode too. It uses an API key you get from a provider like DeepSeek: fill it in the app's settings, and the provider charges by usage. The graph and the order of tasks are the app's own and need no AI. How to get one and fill it in: see [AI](./ai).

<img src="../../../../docs/images/en/guide-ai-config.webp" width="270" alt="Settings → AI → Add setup, with DeepSeek as the provider">

### How do AI and "Agents" differ? {#ai-vs-agent}

AI is a feature in the app: write a passage, and the model you set up turns it into tasks. Agents are AI coding assistants on your computer like Claude Code and Codex, managing your tasks through the command line or MCP; see [Connect agents](./agent). If you don't use such tools, you can ignore "Agents" in the settings.

### I have ChatGPT Plus or Claude Pro. Can I use it without buying API access? {#ai-subscription}

Yes, by [connecting an agent](./agent). AI in the app goes through an API, paid for separately by use, and these subscriptions can't be entered there. But they come with an agent that runs commands on your computer: Codex with ChatGPT Plus, Claude Code with Claude Pro (see their own plan pages for what is included). Install it, sign in with your subscription's account, then click "Copy the connect message" in NextTodo's Settings → Agents and send it to the agent, which sets itself up. After that, just tell it "add what this notice asks for to my tasks" or "move everything due tomorrow to the day after"; its changes reach all your devices and can be undone.

ChatGPT on the web can't connect to it with a custom connector for now: it asks for OAuth, and NextTodo's MCP takes a token in a request header.

### Can AI change tasks I already have? {#ai-edit}

Yes, with "AI organize": open the folder, tap the wand button before "…" by its title, and write what to change, say "Move the weekly meeting to Thursday and delete Buy milk". Once you tap "Organize", AI suggests first and changes them only once you confirm; with "Apply when done" ticked, it changes them as soon as it's done. See [Organize existing tasks](./ai#tidy). ✦ in the quick add bar is AI adding, which only makes new tasks.

### I set up AI on the computer. Can I use it on my phone? {#ai-other-devices}

Yes, depending on where "Settings → AI" keeps the setups: with "Sync to the server" (when connected to a server), they and their API keys are kept on the server, which does the organizing, and every device can use them; with "Sync to the cloud drive" (local mode syncing through a cloud drive), they go into the drive with their API keys, and every device can use them once it has read them in; with "This device only" they stay on that device, and the phone needs them filled in again. Local mode not syncing through a cloud drive has no such choice: the setups stay on that device too. "Sync to the server" needs the server to have an encryption key set, see [Server](./server#ai).

### Which folder do tasks from AI add go into? {#ai-folder}

Into the folder the text names ("put it under Work"). Without one, a task that clearly belongs in another folder goes there too ("send the weekly report to my boss" written at the root, with a Work folder), and when in doubt it stays in the folder picked in the add box. A folder named that doesn't exist isn't made: the task stays in the folder picked.

### It says "The model didn't return valid JSON" {#not-json}

The model didn't answer in the format asked, which happens with models that are too small, or with relay services that change the model's answers. Some relays add a passage after the JSON code block, which is now read correctly; if it still says so, switch to another model or provider, and try it first with "Test" in the setup.

### A model on my local network or computer can't be reached {#local-model}

Used on the device, the app reaches the model itself; connected to a server, the server does, and the admin must allow internal network addresses first. See [Models on your own computer](./ai#ollama) for the address to write.

### Are the photos kept after AI adds from them? {#ai-pictures}

As "Images AI read" in "Settings → AI" says: with "Keep", all stay on the tasks AI makes; with "Drop", they are deleted once it's done; by default "AI decides", keeping photos and receipts and deleting screenshots of mere text. See [Attachments and images](./ai#images).

## Moving in and adding

### How do I bring over tasks from TickTick, Microsoft To Do or a calendar app? {#import}

From TickTick, use the "TickTick import" plugin: install it from Community plugins in "Settings → Plugins → Add plugin" (NextTodo 1.2 or later). In a browser on a computer, open ticktick.com, click your avatar → Settings → Account → Backup & Restore → Generate Backup, and you get a .csv file; open the plugin, choose that file, look over the preview and import. Lists, subtasks, tags, repeats, reminders and times done come along, those without a reminder can be given one in the preview, and it can be undone; see [Use plugins](./using-plugins).

From Microsoft To Do, use the "Microsoft To Do import" plugin: sign in to Microsoft and it brings your lists and tasks over in one go; see [Move from Microsoft To Do](./from-microsoft-todo).

From others with no plugin yet, copy the lists as text, or take screenshots, and hand them to [AI](./ai) a batch at a time: it fills in due times, repeats and dependencies. For screenshots, the model must read images ("Read images" on in the setup). With many tasks, and an app that can export a file, hand it to an [agent connected to NextTodo](./agent) with "Read and write" access on a computer (WorkBuddy, Claude Code and the like) to read and add in batches, without AI's limit of 10,000 characters at a time. To connect it, tap "Copy the connect message" in "Settings → Agents" and send it to the agent: the code is in that message. Then tell it "Import the tasks in this file into NextTodo, a folder for each list, leaving out those already done".

From Outlook, Google Calendar, Apple Calendar and others that export .ics files, use the "Calendar import" plugin: install it from Community plugins in "Settings → Plugins → Add plugin", open it, tap "Choose an .ics file", look over the events listed and import them: repeats and reminders come along; see [Use plugins](./using-plugins). Where nothing can be exported (like a phone's own calendar), take screenshots of the event list and hand them to AI.

### Can events from another calendar keep syncing in? {#calendar-in}

Yes. Open the "Calendar import" plugin above and tap "Subscribe to a calendar":

- **Calendars on this phone**, in the Android and iPhone apps: pick which of those in the system's calendar, that of the accounts signed in to there too.
- **An account**: iCloud, WeCom, DingTalk, Feishu, QQ Mail, NetEase Mail, Alibaba Mail and others, by user name and an app password; where to get it is beside the fields.
- **A link**: those Google Calendar, Outlook and others give, mostly ending in `.ics`.

New, moved and canceled events follow by themselves, every 30 minutes while NextTodo is open. They are in the calendar and remind on time; to tick them off, turn on "In Next too" on that calendar's page. The other way round, to see NextTodo in another calendar, see [Can I see my tasks in the iPhone's calendar or Google Calendar?](#calendar-apps)

### Can I add tasks straight from WeChat? {#wechat}

Long-press a message to copy it, and paste it into the add box. When a passage holds several things to do, tap ✦ in the add box to switch to AI add, and let it split them up. On Android, sharing text, images or files from another app to "NextTodo", or selecting text and choosing "Add to NextTodo" in the menu, adds them too. On a Mac or Windows, copy text with a date or time in it and come back to NextTodo, and it asks whether to add it; turn this off in "Settings → Lists and adding" if you don't want it.

### Can it pick up parcel codes from text messages by itself? {#pickup-codes}

No: that means reading all your messages or notifications all the time, a permission NextTodo doesn't ask for. Long-press the message to copy it and paste it into the add box; on Android you can also select the text and choose "Add to NextTodo" in the menu. When one message has several parcels, tap ✦ to hand it to AI add, which splits them up.

### Can content from other apps become tasks automatically? {#from-other-apps}

Yes. NextTodo has an API, a command line and MCP, which do all the app can: write a script that adds what's there, or have an agent like Claude Code read it and add the tasks, see [Connect an agent](./agent).

### A time I typed in the add box wasn't picked up {#typed-time}

Without AI, common phrasings in the add box such as "report tomorrow 3pm", "meeting at 6pm on friday", "publish the page by jan 19" or "leave in half an hour" are picked up: the time is shaded, and becomes the due time, with the default reminders, once added. So is how often: "team meeting every friday 3pm", "practice every day", "gym every mon, wed and fri" or "standup every weekday at 9:30am" repeats that way once added. A dot does for the colon after a day or before am or pm, like "lunch friday 12.30" or "call Ann 3.20pm"; "23.12" by itself may be a date, so write "23:12". With neither am nor pm, a time that has gone by today is taken as the one twelve hours later: "call Ann today 5:00", typed at 3pm, is due at 17:00. Still up past midnight and writing "tomorrow" for the day about to start? Tap "Make it today" beside the due time. With AI add on (✦ lit), they aren't: the whole passage goes to the AI, which reads the time itself, so the task still gets its due time. Tap a shaded time and it stays plain text, with no due time.

### Can I make a process a template to reuse? {#template}

Yes. Put the process's tasks and dependencies in a folder; to use it, tap "…" at the top of the folder page and choose "Copy…" under "More" to copy it with its subfolders, attachments and dependencies, then rename the copy; see [Folders](./basics#folders). The template itself isn't to do: tick "Hide from Next" under "More" in its "…" menu, and its tasks stay out of Next, unless you pick the folder in Next's filter.

### Can I make subtasks? {#subtasks}

There are no separate subtasks; pick what fits:

- A few small steps, ticked off as they're done: write them in the description as a checklist. Lines starting with `- [ ] ` can be ticked right there.
- Steps that each need their own due date, reminders or assignee: make them tasks and link them in order, and Next shows only the step you can do now, see [Set dependencies](./basics#set-dependencies). Many steps can go in a folder of their own.

### How do I make a step wait for several things that can be done in any order? {#parallel}

Make them all prerequisites of that step: a task can have several, and is ready once all of them are done or dropped. Say a summary has to wait for papers from ten offices:

- If you only need to know whose have come in, make one task "Collect the papers", list the ten offices in its description as a checklist (a line each, starting with `- [ ] `), tick each off as it comes in, and complete the task once all are ticked; make "Write the summary" its follow-up.
- If each needs its own due date, reminders or assignee, make a task for each, then tap "+ Prerequisite" in the details of "Write the summary" and add them one by one. Its row says how many it still waits for.
- With [AI](./ai) set up, just tell it: "collect papers from offices A, B and C, then write the summary once all are in", and it makes the tasks and links them.

### Can folders have folders inside? {#nested-folders}

Yes, as many levels as you like. Right-click a folder, or tap its "…", and choose "New subfolder" to make one inside it.

### Can new tasks be due today or tomorrow by default? {#default-due}

There's no such default: tasks added without a due date are mostly "when I get to it", and due today or tomorrow by default they'd all be overdue in a day or two. For one due today or tomorrow, put the day in the title, like "report tomorrow"; see [A time I typed in the add box wasn't picked up](#typed-time). Or pick the day in the calendar and add it there; with a ["Today" page](./basics#pages), what you add on it is due today.

### Can I add tasks by voice? {#voice}

Use your keyboard's voice input to say it into the add box, then tap the arrow at its right, and it's a task. Saying several things in one go? First tap ✦ in the add box to switch to AI add (with a model set up first), and when you're done tap the arrow to hand it to the AI, which splits it into tasks; see [AI](./ai).

### Can I add and complete tasks from Raycast or Alfred? {#launchers}

Yes, with the command line: first [install the command line](./agent#cli), then create a "Read and write" token at the bottom of the "Connect an agent" dialog and set the environment variables the page shows; see [Clients that only speak MCP](./agent#mcp). Then call it from a Raycast Script Command or an Alfred Workflow: `nexttodo add` adds, `nexttodo next` lists what you can do now, `nexttodo done` completes.

## Servers

### Pulling the Docker image is slow or times out {#slow-pull}

Most likely the server can't reach GHCR (`ghcr.io`). Pull from a GHCR mirror in mainland China instead, or from Docker Hub (`juniexd/nexttodo`, which a NAS with a registry mirror set up speeds up); see [Start NextTodo](./server#start). Or skip Docker and run the server program directly; see [Without Docker](./server#no-docker).

### Can a NAS at home be the server? Do I need a domain? {#nas}

Yes. Any NAS that runs Docker, like Synology, will do: follow [Deploy a server](./server), or [this section](./server#nas-gui) when deploying in the NAS's Docker app. Used only on your home network, or in a mesh network like Tailscale or ZeroTier, it needs no domain: write the NAS's IP and port in the app, see [Plain HTTP](./server#http). To reach it directly from the internet, better give it a domain and an HTTPS certificate.

### The browser opens it, but the app says the server's HTTPS certificate is invalid {#certificate}

Most likely the certificate chain is incomplete: the server sends only the site's own certificate, without the intermediate one. Browsers usually fill it in; some apps can't. Switch the reverse proxy's certificate to the full chain (fullchain); how to check and fix it is in [Check](./server#check). Older versions of the app say they can't reach the server instead.

Other causes: the certificate has expired, it's for another name than the address written in the app (say, it's for a domain and the app has the IP), or it's self-signed. Used only on your local network, the server can also do [plain HTTP](./server#http).

### create-admin didn't ask for a password and failed {#create-admin}

The command lacks `-it`. Deployed with Portainer or a NAS's container screen, run it with `docker exec -it` and the container's name, see step 3 of [Deploy a server](./server#account). You can also do without the command: on the first start, the container's log has a setup code; open NextTodo in a browser to create the admin, see the same step.

### How do I delete users or reset someone's password? {#accounts}

The admin goes to the "Users" group in "Settings → Server", clicks "…" on the right of the person, and chooses "Reset password" or "Delete account". On the server there are commands too; when the admin forgets their own password, use `reset-password`, see [Manage accounts](./server#accounts).

### Signed-in devices lists the same device several times {#same-devices}

Each sign-in adds one: signing in again from a private window, after clearing the browser's data or from another browser profile counts as a new device, with the same name (like "Edge · Windows"). Sign out the ones you no longer use, or tap "Sign out all other devices" at the end of the list to clear them all at once; devices not used for 90 days are signed out too.

### Is the data on the server encrypted? {#encryption}

No. Tasks, attachments and the history are in the server's database and files, where whoever runs the server can see them; HTTPS protects them only on the way. Keep your data on a server run by someone you trust, host your own, or use [local mode](./local), with the data on your own devices only. With cloud drive sync, the data on the drive isn't encrypted either unless you turn on [encryption](./local#drive-encryption). The exception is AI's API keys: encrypted on a server with `NEXTTODO_SECRET_KEY` set.

### The server is on my local network. How do I add many tasks from the command line? {#lan-cli}

Create a token in "Settings → Agents" and set two environment variables, and the command line works without signing in. `NEXTTODO_URL` is the server address you sign in to the app with:

```sh
export NEXTTODO_URL=http://192.168.1.10:8080
export NEXTTODO_TOKEN=<token>
nexttodo add "Pay rent" --folder /Home --due 2026-12-20
```

For many tasks, loop over `nexttodo add` in a script, or hand the list to an agent like Claude Code or Codex to add with the command line. A NextTodo backup exported elsewhere goes in with `nexttodo import <file>`. To install the command line, see [Agents](./agent#cli).

## Other

### Something went wrong: how do I report it? {#report}

On [GitHub](https://github.com/JunieXD/NextTodo/issues) or in the QQ group (1135479637), say what you did, what you saw and what you expected, with a screenshot. Attach the log too, which often saves asking back and forth: under "Settings → About", in the "App log" row, tap "Share" on phones and send the file; on computers click "Show" and send `nexttodo.log` from the folder (with `nexttodo.1.log` if there is one). It has the device, the system, the permissions and where in the code things failed, but nothing of your tasks, your account or your server's address. Get it soon after: old lines make way for new ones.

### Can it show how many days are left till the due date? {#countdown}

Yes. Turn on "Countdown" in "Settings → Plugins", then "Count down for every task" in "Settings → Appearance": for tasks not yet ended, due dates after tomorrow are written as the days left, such as "20 days left", and overdue ones as the days overdue; yesterday, today and tomorrow stay as they are. To have only some tasks written that way, leave "Count down for every task" off: give those tasks the same tag, open the tag in "Settings → Tags" and turn on its "Countdown".

### Can widgets be made transparent or resized? {#widgets}

Yes. On Android, long-press a widget and drag its edges to resize it; whether it can be dragged, and how far, is up to the home screen, and some offer only a few fixed sizes. Its background color, opacity and text size are set in the app's "Settings → Widgets". HarmonyOS has no opacity: its home screen puts a ground of its own under a card, so no wallpaper shows through. On computers, drag a widget's edges or corners to resize it and its top row to move it; tick "Always on top" in its view menu to keep it above other windows. On iPhone, hold a widget to change its size; for its look, see [Are there widgets on iPhone?](#ios-widgets)

### Are there widgets on iPhone? {#ios-widgets}

Yes: Next, Agenda and Month for the home screen, and Next for the lock screen; see [Widgets](./install.md#ios-widgets) for how to add them. Their background and transparency are up to the iPhone: hold the home screen and tap "Edit → Customize", which changes every app's together.

### Can a widget be 2×2? {#widget-size}

Next and Agenda can shrink to 1 cell. A widget is placed at its default size: once it's on the home screen, long-press it and drag its edges to shrink it. Week, Timeline and Month lay out 7 days, so they're at least 4 cells wide and 3 tall. On iPhone, the small size of Next and Agenda is 2×2.

To keep a few countdowns in a small widget: give those tasks one tag, then place a Next widget, and in "Settings → Widgets" have it show only that tag with "Due date" set to "Days left". Then shrink it to 2×2. On iPhone, turn on "Countdown" in "Settings → Plugins", then for the tag in "Settings → Tags", make a [page](./basics#pages) of it, and have the Next widget show that page; the small size writes only titles, so use the medium one to see the days left.

### Too many all-day tasks for a widget {#many-all-day}

Use the "Agenda" or "Week" widget, which lists each day's tasks; the "Timeline" widget can be made taller to fit more.

### Where does the Agenda widget get its events? {#agenda-widget}

They're the tasks with due dates, listed by day: overdue first, then the 7 days from today. There's nothing else to add: a task due in those days shows there.

### On a vivo phone, NextTodo isn't among the "atomic widgets" {#vivo-widgets}

NextTodo's widgets are ordinary Android widgets, not vivo's atomic widgets, so searching those won't find them. Long-press an empty spot on the home screen and look for NextTodo in the list of widgets to add.

### Can I see my tasks on the lock screen? {#lock-screen}

On iPhone, yes: put the Next widget [on the lock screen](./install.md#ios-widgets). On Android it depends on the phone: newer versions (16 and later) can show widgets on the lock screen, and NextTodo's need no setup of their own, but the phone's maker has to include the feature: look for a switch like "Widgets on lock screen" under "Lock screen" in the system's settings, then add one from the lock screen. Where there is none, as on phones that take only the maker's own, NextTodo can't be added.

Otherwise, go by notifications: reminders show on the lock screen as they come, and with the [Daily digest](#digest) on, you are notified once a day of what is still to do. To keep others from reading them there, turn on "Hide notification content".

### Can desktop widgets tuck in at the screen's edges? {#widget-dock}

On macOS and Windows, yes. Drag a widget to the screen's left, right or top edge and it sticks there; when the pointer leaves, it slides into the edge, leaving a short bar in the middle, and slides out when the pointer is on that bar. On a Mac it sticks beside the Dock and under the menu bar too. If the bar is too easy to miss, set "When tucked in, show" to "Tab" in "Settings → Widgets": what stays out is a tab with the widget's name and how much there is to do. If you don't want any of it, turn off "Tuck in at screen edges" there.

### I forgot the privacy lock's PIN {#forgot-pin}

Tap "Forgot the PIN?" on the lock screen and enter the recovery code you noted when setting up the lock; if the account has a password, you can also tap "Unlock with the account password" (in local mode, and on devices paired to a computer, there is none: only the recovery code works). Then set a new PIN. See [Privacy lock](./basics#lock).

### Can I see my tasks in the iPhone's calendar or Google Calendar? {#calendar-apps}

Yes. Make a subscription link in "Settings → System → Calendar subscription" and add it to the calendar app, and due dates show there; see [Subscribe in other calendar apps](./basics#ical). They can only be looked at there, not changed. In the phone apps you can also turn on "Add to system calendar" in "Settings → Plugins" to write tasks with due times into the phone's calendar, see [Android and HarmonyOS](./install#android-calendar) or [iPhone](./install#ios-calendar).

### A NextTodo subscription in a calendar app sometimes fails to refresh {#ical-offline}

The subscription comes from the server you're connected to, which must be running and reachable. In local mode it's the address of "Let other devices connect": while that device sleeps, the app is closed or it's on another network, the calendar app can't read it, and its next refresh after that works again. The calendar app must also be on the same network as it.

Outlook and Google Calendar read it from Microsoft's and Google's servers, not from your computer or phone: the address must open over HTTPS from the internet. A LAN address or a local mode address can't be read by them: the subscription keeps failing, and "Calendar subscription" in NextTodo keeps showing "Never read". To use them, run a [server](./server) reachable over HTTPS from outside; a local mode address is for calendars on the same network only, such as Apple Calendar.

### The calendar is full of repeating tasks {#calendar-repeats}

Tasks repeating every day or week are drawn on NextTodo's calendar each time. To see only the current time, tap the filter button in the calendar's title row and turn off "Later times of repeating tasks"; to hide what's done too, turn off "Done tasks". Both are kept on this device and apply to NextTodo's calendar only: a calendar app subscribed to yours still lists the later times.

### Can I get a deleted task back? {#restore}

Yes. Tap "Undo" on the bar after deleting; missed it? Go to "Settings → History", switch to "Deleted" at the top, search for words from its title or description, and tap "Restore" on the right; see [History](./basics#log). When a search finds nothing and it may have been deleted, "Look among what was deleted" under it takes you there. History keeps 90 days unless you choose otherwise: what was deleted earlier can't be brought back.

### Can I put everything back as it was a few days ago? {#go-back}

For a few changes gone wrong, undo them one by one in "Settings → History": 90 days of them are there by default, and undoing one leaves your other changes alone.

To put everything back you need a backup from that day. With a server, it keeps a snapshot each day for the last 7, which an admin restores, see [the server's backup](./server#backup); in local mode, restore a [backup](./local#backup) you made yourself in "Settings → Local mode", so make one before big changes. While syncing through a drive, stop syncing before restoring; the drive keeps no earlier versions.

### Can important tasks be marked on the calendar? {#calendar-marks}

Yes. Give them one tag (say #important), open it in "Settings → Tags" and turn on "Mark in the month view": on the day such a task is due, the tag's name shows under the date in the month view.

### Can I count on local mode's backups? {#backup}

A backup is a `.tar` file with all tasks, folders, attachments and history, which the app's "Restore" puts back whole; see [Backup](./local#backup). It isn't text for people to read, and it doesn't include the AI setup.

### Where are attachments stored on my computer? {#attachment-files}

With a server, attachments are stored on the server in `data/files/`; see [the server's backups](./server#backup). In local mode, they're in the app's data folder on this device:

| System | Location |
|---|---|
| macOS | `~/Library/Application Support/cn.juniexd.nexttodo/local/db/files/` |
| Windows | `%APPDATA%\cn.juniexd.nexttodo\local\db\files\` |
| Linux | `~/.local/share/cn.juniexd.nexttodo/local/db/files/` |
| Phones | In the app's private storage, out of sight |

The files are named by ID, without their original names or extensions, which live in the database, so they aren't meant to be browsed. To get an attachment out, use "Save to…" in its "…" menu ("Download" in a browser); to back up, use the app's [backup](./local#backup): copying this folder alone can't be restored.

### Completing a task on the computer makes no sound {#done-sound}

The sound when done is off by default, and set on each device: turned on on the phone, it also needs picking under "Sound when done" in "Settings → Sound and haptics" on the computer, where its volume is set too. Tasks completed from notifications, or from widgets on the phone, make no sound; nor do those completed on a reminder card while "Theme sound" is chosen.

### Installing a plugin says "Can't reach GitHub" {#plugin-github}

You don't need the GitHub app; having it changes nothing. Community plugins and installs from GitHub are fetched by the server (in local mode, by this device): it asks GitHub for the latest version, then downloads the package. Since 1.9, when GitHub is out of reach it turns to a mirror in China by itself: the community list, installs and updates work as usual, after about 10 seconds' wait. Stars, downloads and icons on the list may be missing then, and a version released less than half a day ago may not be there yet. The mirror has only the plugins on the community list: others, installed by their repository, can't be had while GitHub is out of reach, and the message says which side can't reach it. Upgrade an earlier version first. With a server, no proxy on your phone or computer helps. In local mode on a computer, NextTodo follows the system's proxy settings: turning on "System proxy" in your proxy app is enough (automatic configuration by a PAC script isn't supported); on a phone, use a proxy that works as a VPN. If it still can't but your browser can open GitHub, tap "Download in the browser" in the dialog that opens, then "Install from file" and pick the `plugin.zip` it downloaded. You can also download it on another device, bring it over, and use "Install from file" in "Settings → Plugins → Add plugin". Plugins installed from a file don't update by themselves: download new versions the same way and use "Update from file" on the plugin's page; see [Using plugins](./using-plugins).

### A plugin has a new version but never updates {#plugin-update}

Look at its page (Settings → Plugins, then the plugin):

- If it has an "Update to 2.0.0" row, the new version asks for more permissions than the one you have (to send notifications or run in the background, say), so it waits for you to look and confirm: tap it. The app also tells you once when it opens, and the Plugins row in Settings says "1 update to approve".
- With Auto-update turned off, new versions wait for you to confirm them too.
- If a failed automatic check shows under Check for updates, the server (in local mode, this device) couldn't check, and it says why. For "Can't reach GitHub", see [Installing a plugin says "Can't reach GitHub"](#plugin-github).
- Plugins installed from a file don't update by themselves: use Update from file on their page.

### Every change shows a bar with "Undo": can I turn it off? {#undo-notice}

Yes. Turn off "Notice" under "Undo" in "Settings → Lists and adding", and undo from History instead; changes agents make still show it. See [Undo](./basics#undo).

### Swiping a task does nothing {#swipe}

By default swiping does nothing, so that it can't be done by mistake. In "Settings → Lists and adding → Swiping tasks", choose what swiping left and right does: Done, Later, Move to, Star, Copy title, More or Delete.

### How do I use the "Plugin card" widget? It has no cards to pick {#plugin-cards}

Cards are made by plugins, which decide what is on them; with no plugin that makes any, there is nothing to pick. The official Pomodoro (the timer and how long you focused today) and Habits (progress today and this week) both do:

1. Install them in "Settings → Plugins → Add plugin"; if you have them already, update them on their pages there (Pomodoro 1.4.0, Habits 2.1.0 or later).
2. Leave NextTodo open for a moment, and the plugin gets its cards ready.
3. On Android and HarmonyOS, add the "Plugin card" widget to the home screen and pick a card. On computers, switch the menu bar (tray) panel to "Plugin cards", or add a desktop widget of that kind, see [Desktop widgets](./install#desktop-widgets).

Cards can have buttons that work right there, without opening the app: from Habits 2.2.0 you can check in on its card, and from Pomodoro 1.5.0 start and pause the timer. That works on Android and computers, with NextTodo 1.4 or later; on HarmonyOS a tap opens the plugin.

Whether another plugin has cards is up to its author: ask them with "Report an issue" on the plugin's page. To make cards yourself, see [Cards](./plugins#cards).

### I turned a plugin off on one device and it's still on on the others {#plugin-per-device}

Plugins are turned on and off per device: off on your phone is off on that phone only, still on on your tablet and computer, as some plugins suit only some devices. To turn it off elsewhere too, change it under "Enabled" on the plugin's page, or turn it off on that device. A plugin's settings and data are the same on every device, and sync as you change them.

### Can a description link to a note in Obsidian or SiYuan? {#app-links}

Yes. Copy the note's link in Obsidian (it starts with `obsidian://`) and paste it into the description, or write `[note name](obsidian://…)`. Tapping it asks "Open this link in another app?" first, then hands it to Obsidian. In SiYuan, copy the block's hyperlink from its menu, `siyuan://blocks/…`, which opens that block in SiYuan on computers and phones; an `http://` address copied from the browser opens the web page. Links to other apps work the same way. Files and folders on a computer: in the desktop app, tap "Link files on this computer" in a task's details; those picked are written into the description as paths, and clicking one shows it in Explorer or the Finder.

### Can I keep notes and memos? {#notes}

NextTodo itself has no separate notes. Make a "Memos" folder and tick "Hide from Next" under "More" in its "…" menu; keep one task per note there, with the text in its description, in Markdown; see [Concepts](./basics#concepts). For an interface made for notes, a [plugin](./plugins) can do it.

Nor does it take recordings or minutes of meetings: turn the recording into text with the phone's own recorder, paste it into the add box and tap ✦ to hand it to AI add, which picks out what there is to do.

### For a daily or weekly report, can I see what I got done? {#recap}

Yes. The "Done" page has a "List"/"Recap" switch: in "Recap", see for a day, week, month, quarter, year or a span of your own what was completed and what is overdue, and copy it as text. For what is still to be done too, as for next week's plan, tap the filter button, turn on "Tasks to do", then go a week ahead. If the switch isn't there, turn on the built-in plugin "Recap" in "Settings → Plugins".

### Can I print a folder's tasks, or send them to someone? {#print}

If they use NextTodo too, [export the folder as a file](./basics#export) and send it: they import a separate copy to work through on their own. For someone without NextTodo, the community plugin "Task export" makes an Excel or Markdown file.

The app has no printing. List them with the [command line](./agent#cli): `nexttodo ls Work` prints what's in that folder, to copy into a document and print or send; a connected agent can lay them out as you like, in a table say. What you got done over some time, copy as text from ["Recap"](#recap).

For someone to always see the latest, [share](./share) the folder with them, to view only if you like.

### How do I keep track of something done several times a day, like drinking water? {#times-a-day}

With the "Habits" plugin: install it from Community plugins in "Settings → Plugins → Add plugin", and make a habit of a number of times a day: each tap adds one, enough makes the day count, and the count starts over the next day; see [Use plugins](./using-plugins).
