<div align="center">
  <img src="apps/web/public/icon.svg" width="88" alt="">
  <h1>NextTodo</h1>
  <p><strong>理清先后，专注当下</strong></p>
  <p>以先后关系为核心的待办应用，可在本机使用，也可自行部署、多端同步</p>
  <p><a href="https://juniexd.github.io/NextTodo/">官网</a> · <a href="https://juniexd.github.io/NextTodo/app/">在线体验</a> · <a href="https://juniexd.github.io/NextTodo/guide/">快速上手</a> · <a href="https://github.com/JunieXD/NextTodo/releases/latest">下载</a> · <a href="https://qm.qq.com/q/yz6W1Q9NFS">QQ 群</a> · <a href="README.en.md">English</a></p>
  <p>
    <a href="https://github.com/JunieXD/NextTodo/releases/latest"><img alt="最新版本" src="https://img.shields.io/github/v/release/JunieXD/NextTodo?label=%E7%89%88%E6%9C%AC&color=2E8E6C"></a>
    <a href="LICENSE"><img alt="MIT 许可证" src="https://img.shields.io/badge/%E8%AE%B8%E5%8F%AF%E8%AF%81-MIT-2E8E6C"></a>
    <img alt="网页、Android、iOS、鸿蒙、macOS、Windows、Linux" src="https://img.shields.io/badge/%E5%B9%B3%E5%8F%B0-%E7%BD%91%E9%A1%B5%20%C2%B7%20Android%20%C2%B7%20iOS%20%C2%B7%20%E9%B8%BF%E8%92%99%20%C2%B7%20macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-2E8E6C">
  </p>
</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/desktop-dark.webp">
  <img src="docs/images/desktop-light.webp" alt="电脑上的“接下来”和事项详情">
</picture>

<p align="center">
  <a href="https://www.bilibili.com/video/BV1adW76wEpD">▶ 在 B 站观看视频介绍（2 分钟）</a>
</p>

## 主要功能

### 只看当前可做的事项

首页“接下来”只列出前置事项均已完成、且已到可做时间的事项。其余事项在条件满足后自动出现，无需每天重新梳理整份清单。

### 先后关系一目了然

文件夹中的事项按先后排列，左侧的轨道标明依赖关系。切换到关系图，可以查看整个项目的结构：哪些事项能够同时进行，哪些事项仍在等待。在图中连线，即可设置先后。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/graph-dark.webp">
  <img src="docs/images/graph-light.webp" alt="关系图：一个项目中的事项及其先后关系">
</picture>

### AI 整理

输入一段文字，或附上截图、照片，AI 即可将其整理为若干事项，填写时间并设置先后，确认后添加。提到习惯打卡等插件时，可由插件完成，例如新增一个习惯。使用前需配置大模型，DeepSeek、通义千问、OpenAI 等均可，也支持在本地运行的模型。

### 接入 agent

Claude Code、Codex、WorkBuddy 等 agent 可以管理全部待办，用于拆分计划、更新进度、撰写周报等。在设置中复制接入指令并发送给 agent，即可完成接入。agent 的每次改动均有记录，可以撤销。

### 多平台支持，离线可用

支持 Android、iOS、鸿蒙、macOS、Windows、Linux 和网页，各平台界面一致。通过桌面小组件和菜单栏小窗，无需打开 App 即可查看、完成和添加事项。断网时照常使用，联网后自动同步。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/phones-dark.webp">
  <img src="docs/images/phones-light.webp" alt="手机上的“接下来”、文件夹和关系图">
</picture>

### 数据自主掌握

无需注册即可使用，数据保存在本机。多台设备之间可以通过坚果云等网盘同步，也可以由手机直接连接电脑。需要与他人协作时，可以部署自己的服务器。

<p>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/modes-alone-dark.svg"><img src="docs/images/modes-alone-light.svg" width="49%" alt="只用一台设备：不用账号，数据只在这台手机或电脑上，可以备份成文件"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/modes-drive-dark.svg"><img src="docs/images/modes-drive-light.svg" width="49%" alt="借网盘同步：手机和电脑连着同一个网盘，改动几十秒内到"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/modes-lan-dark.svg"><img src="docs/images/modes-lan-light.svg" width="49%" alt="手机连电脑：同一个网络里的手机和浏览器连到电脑上的 App，实时同步"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/modes-server-dark.svg"><img src="docs/images/modes-server-light.svg" width="49%" alt="自己的服务器：手机、电脑和网页、别人和 agent 都连着服务器，实时同步"></picture>
</p>

### 其他功能

- **重复与提醒**：支持按周、按月、按农历和按调休重复，每个事项可设置多个提醒。
- **日历**：提供月、周、时间轴等视图，显示农历、节气和节日，并标出放假与补班。
- **共享文件夹**：连接同一服务器的用户可以共享文件夹，并为事项指派负责人。
- **插件**：社区提供番茄钟、习惯打卡、甘特图、主题等 50 余个插件，也可以[自行开发](https://juniexd.github.io/NextTodo/guide/plugins)。
- **撤销与恢复**：90 天内的改动均可撤销，误删的内容可以恢复。

[在线体验](https://juniexd.github.io/NextTodo/app/)无需安装和注册，打开网页即可使用。

## 下载

| 平台 | 安装包 | 系统要求 |
|---|---|---|
| Android | [APK](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-android.apk) | Android 8.0 及以上 |
| iOS | [IPA](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-ios.ipa)，[需通过电脑安装](https://juniexd.github.io/NextTodo/guide/install#ios) | iOS 16.0 及以上 |
| 鸿蒙 | [HAP](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-harmony.hap)，[需通过侧载工具安装](https://juniexd.github.io/NextTodo/guide/install#harmonyos) | HarmonyOS 5 及以上，更早的版本请安装 Android 版 |
| macOS | [Apple 芯片](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-macos-arm64.dmg) · [Intel 芯片](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-macos-x64.dmg) | macOS 14 及以上 |
| Windows | [EXE](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-windows-x64-setup.exe) · [便携版](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-windows-x64-portable.zip) | Windows 10 或 11 |
| Linux | [deb](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-linux-x64.deb) · [rpm](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-linux-x64.rpm) · [AppImage](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-linux-x64.AppImage)<br>ARM64：[deb](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-linux-arm64.deb) · [rpm](https://github.com/JunieXD/NextTodo/releases/latest/download/NextTodo-linux-arm64.rpm) | Ubuntu 22.04、Debian 12、Fedora 38 及以上等 |

macOS 和 Windows 的安装包未经商业签名，首次打开时如被系统拦截，请按[下载和安装](https://juniexd.github.io/NextTodo/guide/install)中的说明操作。如需通过服务器在各设备之间实时同步，请参阅[部署服务器](https://juniexd.github.io/NextTodo/guide/server)。

[Microsoft To Do](https://juniexd.github.io/NextTodo/guide/from-microsoft-todo)、[滴答清单和日历](https://juniexd.github.io/NextTodo/guide/faq#import)中的事项可以一次导入。首次使用，建议先阅读[快速上手](https://juniexd.github.io/NextTodo/guide/)。

## 交流与反馈

欢迎加入 QQ 群 1135479637 交流和反馈（[点击加入](https://qm.qq.com/q/yz6W1Q9NFS)或扫描二维码），也可以[提交 Issue](https://github.com/JunieXD/NextTodo/issues)。

<img src="docs/images/qq-group.png" width="200" alt="QQ 群二维码">

## 支持项目

NextTodo 以 [MIT](LICENSE) 许可证开源，并将始终免费。如果觉得有用，欢迎点亮 Star，或[赞助作者](https://juniexd.github.io/NextTodo/sponsor)。参与开发请参阅 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 友情链接

<a href="https://linux.do"><img src="https://ld.xh.do/ld-badge.svg" width="300" alt="LINUX DO"></a>

## Star History

<a href="https://www.star-history.com/#JunieXD/NextTodo&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=JunieXD/NextTodo&type=Date&theme=dark">
    <img src="https://api.star-history.com/svg?repos=JunieXD/NextTodo&type=Date" width="600" alt="NextTodo 的 Star 数随时间的变化">
  </picture>
</a>
