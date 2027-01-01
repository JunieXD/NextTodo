# 参与开发

NextTodo 的服务端、命令行和本机模式用 Rust 写，界面用 React 和 TypeScript 写，各端共用一套。动手前请先读 [AGENTS.md](AGENTS.md)，里面是开发的总原则，人和编码 agent 都要遵守。

想加功能，先看能不能做成[插件](https://juniexd.github.io/NextTodo/guide/plugins)：不用改这个仓库，做好了还能进社区列表。

## 常用命令

| 做什么 | 命令 |
|---|---|
| 跑全部检查（Rust、浏览器里的服务端、生成的类型、网页端、桌面 App 的外壳、Android 原生部分的 Lint、文档链接），先清掉很久没重新编译过的缓存 | `pnpm install --frozen-lockfile && ./check.sh` |
| 装一次检查用的浏览器（网页端有在 Chromium 和 WebKit 里跑的测试；支持的最旧的 Chromium 99 由检查自己下载，110 MB） | `cd apps/web && pnpm exec playwright install chromium-headless-shell webkit` |
| 改了界面以后，看各种手机和电脑上每个页面、弹窗摆不摆得下（[版面检查](docs/web.md#版面检查)） | `./layout.sh` |
| 改了 Android 小组件以后，看各种大小和字号下放不放得下（[版面检查](docs/android/widgets.md#版面检查)；要 Android SDK 和一台模拟器或手机） | `./widgets.sh` |
| 启用提交检查（提交信息、更新日志有没有写、Android 原生部分的改动、有没有带上密钥） | `git config core.hooksPath .githooks` |
| 启动开发版服务端（`127.0.0.1:8080`；编译要 libclang：macOS 的 Xcode 命令行工具自带，Linux 装 `libclang-dev`，Windows 装 LLVM） | `cargo run -p nexttodo-server -- --data .dev-data serve` |
| 创建管理员 | `cargo run -p nexttodo-server -- --data .dev-data create-admin <用户名>` |
| 网页端开发（`127.0.0.1:5173`，转发到开发版服务端） | `cd apps/web && pnpm install && pnpm dev` |
| 网页端检查 | `cd apps/web && pnpm check` |
| 应用页开发（[网页端的本机模式](docs/local/web.md)，`/NextTodo/app/`，服务端在页面里） | `apps/web/scripts/wasm.sh && cd apps/web && pnpm dev --mode app` |
| 安装命令行 `nexttodo` | `cargo install --path crates/cli` |
| 命令行连开发版 | `nexttodo login --url http://127.0.0.1:8080` |
| 打包 iOS App（不签名的 IPA） | `cd apps/web && pnpm ios:build` |
| 构建发布（服务端镜像内容和各端安装包） | `deploy/build.sh` |
| 官网本地预览 | `cd apps/site && pnpm dev` |

Android、iOS 和桌面 App 的构建见 [Android](docs/android.md#构建和签名)、[iOS](docs/ios.md#构建和发布) 和[桌面 App](docs/desktop.md#构建)，发布流程见[部署](docs/deploy.md#构建发布)。

## 文档

| 文档 | 内容 |
|---|---|
| [总体设计](docs/design.md) | 定位、概念和规则、同步、技术栈、部署和更新 |
| [界面](docs/ui.md) | 布局、交互和视觉规范 |
| [数据模型](docs/data-model.md) | 数据库的表和规则 |
| [API](docs/api.md) | REST 接口和同步协议 |
| [agent 接入](docs/agent.md) | 命令行、MCP 和工具接口 |
| [AI 整理](docs/ai.md) | 整理成事项、整理文件夹、模型配置 |
| [本机模式](docs/local.md) | 不连服务器时的做法、备份和恢复、借网盘同步 |
| [网页端](docs/web.md) | 前端结构、本地数据和同步 |
| [Android](docs/android.md) | Android App 和小组件 |
| [iOS](docs/ios.md) | iOS App、提醒和安装 |
| [鸿蒙](docs/harmonyos.md) | 鸿蒙 App、卡片和安装 |
| [桌面 App](docs/desktop.md) | macOS、Windows 和 Linux App |
| [部署](docs/deploy.md) | 自己部署、升级、备份、构建发布和官网 |
| [动手前的清单](docs/checklist.md) | 设计新功能时逐条想清楚的情况，都是最近真出过的错 |
| [随机测试](docs/random-tests.md) | 随机生成的用例、同步和界面，以及让 AI 试用 |
