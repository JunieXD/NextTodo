<div align="center">
  <img src="apps/web/public/icon.svg" width="88" alt="">
  <h1>NextTodo</h1>
  <p><strong>Know what comes first, focus on now</strong></p>
  <p>A to-do app built around what comes before what. Use it on one device, or run your own server and sync everywhere</p>
  <p><a href="https://juniexd.github.io/NextTodo/en/">Website</a> · <a href="https://juniexd.github.io/NextTodo/app/">Try online</a> · <a href="https://juniexd.github.io/NextTodo/en/guide/">Get started</a> · <a href="https://github.com/JunieXD/NextTodo/releases/latest">Download</a> · <a href="README.md">简体中文</a></p>
  <p>
    <a href="https://github.com/JunieXD/NextTodo/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/JunieXD/NextTodo?label=release&color=2E8E6C"></a>
    <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2E8E6C"></a>
    <img alt="Web, Android, iOS, HarmonyOS, macOS, Windows, Linux" src="https://img.shields.io/badge/platforms-Web%20%C2%B7%20Android%20%C2%B7%20iOS%20%C2%B7%20HarmonyOS%20%C2%B7%20macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-2E8E6C">
  </p>
</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/en/desktop-dark.webp">
  <img src="docs/images/en/desktop-light.webp" alt="Next and a task's details on a computer">
</picture>

<p align="center">
  <a href="https://www.bilibili.com/video/BV1adW76wEpD">▶ Watch the introduction on Bilibili (2 minutes, in Chinese)</a>
</p>

## Features

### See only what you can do now

The home page, Next, lists only tasks whose prerequisites are done and whose time has come. The rest appear once they can be done, with no need to go over the whole list every day.

### The order at a glance

Tasks in a folder are listed in order, with a track on the left showing the dependencies. The graph shows the structure of the whole project: which tasks can go on at the same time, and which are still waiting. Draw a line in it to set what comes first.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/en/graph-dark.webp">
  <img src="docs/images/en/graph-light.webp" alt="Graph: the tasks of a project and their order">
</picture>

### AI

Enter a passage of text, or attach screenshots and photos, and AI turns it into tasks with their times and order, added once you confirm. Mention a plugin such as Habits and the plugin does the work, adding a habit for instance. It needs a model you set up: DeepSeek, Qwen, OpenAI and others, or one that runs locally.

### Agents

Claude Code, Codex and other agents can manage all your tasks: break down plans, update progress, write weekly reports. Copy the connect message in the settings and send it to the agent to connect it. Every change an agent makes is recorded and can be undone.

### Every platform, offline too

Android, iOS, HarmonyOS, macOS, Windows, Linux and the web share one interface. Widgets and the menu bar window let you view, complete and add tasks without opening the app. It works offline and syncs once online.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/en/phones-dark.webp">
  <img src="docs/images/en/phones-light.webp" alt="Next, a folder and the graph on phones">
</picture>

### Your data under your control

No account is needed, and the data stays on your device. Several devices can sync through a cloud drive over WebDAV, or a phone can connect directly to a computer. To work with others, deploy a server of your own.

<p>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/en/modes-alone-dark.svg"><img src="docs/images/en/modes-alone-light.svg" width="49%" alt="One device: no account, the data stays on this phone or computer, backed up to a file"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/en/modes-drive-dark.svg"><img src="docs/images/en/modes-drive-light.svg" width="49%" alt="Through a drive: a phone and a computer on the same cloud drive, changes arriving within tens of seconds"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/en/modes-lan-dark.svg"><img src="docs/images/en/modes-lan-light.svg" width="49%" alt="Phone to computer: phones and browsers on the same network connect to the app on a computer, in real time"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/en/modes-server-dark.svg"><img src="docs/images/en/modes-server-light.svg" width="49%" alt="Your own server: phones, computers and the web, other people and agents all on the server, in real time"></picture>
</p>

### More

- **Repeats and reminders**: repeat by week, month, lunar calendar or adjusted workdays, with several reminders for a task.
- **Calendar**: month, week and timeline views, with public holidays marked.
- **Shared folders**: users of the same server can share folders and assign tasks.
- **Plugins**: over 50 from the community, including a pomodoro timer, habits, a Gantt chart and themes; you can also [write your own](https://juniexd.github.io/NextTodo/en/guide/plugins).
- **Undo and restore**: changes of the last 90 days can be undone, and deleted items restored.

[Try it online](https://juniexd.github.io/NextTodo/app/) in a browser, with no installation or account.

## Download

| Platform | Package | Requirements |
|---|---|---|
| Android | [APK](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-android.apk) | Android 8.0 or later |
| iOS | [IPA](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-ios.ipa), [installed from a computer](https://juniexd.github.io/NextTodo/en/guide/install#ios) | iOS 16.0 or later |
| HarmonyOS | [HAP](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-harmony.hap), [installed with a sideloading tool](https://juniexd.github.io/NextTodo/en/guide/install#harmonyos) | HarmonyOS 5 or later; on earlier versions, use the Android app |
| macOS | [Apple silicon](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-macos-arm64.dmg) · [Intel](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-macos-x64.dmg) | macOS 14 or later |
| Windows | [EXE](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-windows-x64-setup.exe) · [Portable](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-windows-x64-portable.zip) | Windows 10 or 11 |
| Linux | [deb](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-linux-x64.deb) · [rpm](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-linux-x64.rpm) · [AppImage](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-linux-x64.AppImage)<br>ARM64: [deb](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-linux-arm64.deb) · [rpm](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-linux-arm64.rpm) | Ubuntu 22.04, Debian 12, Fedora 38 or later, and others |

The macOS and Windows packages are not commercially signed. If the system blocks them the first time, follow [Download and install](https://juniexd.github.io/NextTodo/en/guide/install). To sync devices in real time through a server, see [Deploy a server](https://juniexd.github.io/NextTodo/en/guide/server).

Tasks can be imported in one go from [Microsoft To Do](https://juniexd.github.io/NextTodo/en/guide/from-microsoft-todo), and from [TickTick and calendars](https://juniexd.github.io/NextTodo/en/guide/faq#import). New users may start with [Get started](https://juniexd.github.io/NextTodo/en/guide/).

## Feedback

Questions and suggestions are welcome in [Issues](https://github.com/JunieXD/NextTodo/issues).

## Support the project

NextTodo is open source under the [MIT](LICENSE) license and will always be free. If you find it useful, a star or a [sponsorship](https://juniexd.github.io/NextTodo/en/sponsor) is appreciated. To contribute, see [CONTRIBUTING.md](CONTRIBUTING.md) (in Chinese).

## Friends

<a href="https://linux.do"><img src="https://ld.xh.do/ld-badge.svg" width="300" alt="LINUX DO"></a>

## Star History

<a href="https://www.star-history.com/#JunieXD/NextTodo&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=JunieXD/NextTodo&type=Date&theme=dark">
    <img src="https://api.star-history.com/svg?repos=JunieXD/NextTodo&type=Date" width="600" alt="NextTodo's stars over time">
  </picture>
</a>
