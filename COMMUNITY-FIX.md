# NextTodo 社区修复版：提醒卡片长时间显示后按钮失灵

> 非官方补丁，基于 `JunieXD/NextTodo` v1.8.1491 源码（2026-12-29）。问题报告与补丁思路见下，欢迎原作者 [@JunieXD](https://github.com/JunieXD) 直接取用或指正。

## 问题

Windows 上「今天仍有 N 项未完成」的每日汇总卡片 21:00 弹出后，若一夜没人点：

- 第二天卡片还在，悬停能看到按钮的底色变化，但**「知道了」「打开」「×」全部点不动**；
- 托盘菜单「查看提醒（N）」点了也没反应；
- 卡片画面停在昨晚，和 `cards.json` 里的实际内容对不上；
- 只能重启 NextTodo 才能清掉。

连续两晚复现（12-28、12-29），换 1.7.1448 → 1.8.1491 都一样。

## 日志里的证据

`nexttodo.log`（`%LOCALAPPDATA%\cn.juniexd.nexttodo\logs\`）：

- 两次 21:00 都只有 `card: shown window="reminders"`，之后整夜**没有** `card: closed`；白天手动处理的卡片都有 `closed`。
- 内置的内存监控（每 10 分钟一条）：
  - 12-28 21:00 卡片弹出前：`browser 73, renderer 117`（MB）
  - 弹出后每 10 分钟 `browser` +4~5MB，到 23:58：`browser 293, renderer 296, utility 165`
  - 12-29 又一晚：到次日 09:00 前后 `browser 319, renderer 315, utility 184`
  - 12-29 白天卡片关着时（19:48~20:58）：三项纹丝不动

结论：**只有卡片窗口显示时，WebView2 的各进程内存才在稳定、线性地涨**，约 27MB/小时；涨到几百 MB 后卡片页的响应就死了。

## 补丁做了什么

三处「没变化就别再来一遍」：

1. `apps/desktop/src-tauri/src/card.rs`
   - `place()`：算出来的窗口宽高和上次相同时，不再调 `set_size`；
   - `move_to()`：目标位置和上次相同时，不再调 `set_position`；
   - 新窗口建好时清空这两个缓存。
2. `apps/desktop/src-tauri/src/reminders.rs`
   - `Queue::update()`：卡片上显示的内容（`cards.shown` 序列化）和显示状态都没变、且窗口还在时，直接返回，不再 `emit_to("reminders", "cards-changed")`。窗口不在时照旧走原来的创建流程。
3. `apps/web/src/views/ReminderCard.tsx`
   - 收到的卡片列表和上次内容相同就不 `setList`；
   - 量出的卡片高度和上次相同就不调 `place_card`。

原有的展示、关闭、点击、滑入滑出、托盘红点逻辑未改。

## 验证

- 补丁版（版本号保持 `1.8.1491`，避免自动更新把它当旧版覆盖）装回 `D:\软件\NextTodo`；启动日志 `started version=1.8.1491`，同步、主窗口、小组件均正常。
- 09:56 用 CLI 加一条临时提醒触发卡片，弹出后采样内存（结果待补）。
- 等今晚 21:00 的每日汇总再观察一夜。

## 构建

```bash
# 依赖：Rust stable（MSVC 工具链）+ VS Build Tools + Node 22 + pnpm
pnpm install --frozen-lockfile
cd apps/web && pnpm exec vite build && cd ../..
# CLI 子程序（Tauri 打包前的资源检查需要它）
cargo build --release --locked -p nexttodo-cli --target x86_64-pc-windows-msvc
cp target/x86_64-pc-windows-msvc/release/nexttodo.exe \
   apps/desktop/src-tauri/binaries/nexttodo-x86_64-pc-windows-msvc.exe
# 桌面端（官方 beforeBuildCommand 里的 cli.sh 用了 cargo-xwin，Windows 原生构建可手动替代）
cd apps/desktop/src-tauri && cargo build --release --locked
```

产物：`apps/desktop/src-tauri/target/release/nexttodo-desktop.exe`。替换前先备份官方 exe。

## 说明

- 这个补丁只是让卡片在重复刷新时不再反复动窗口、反复重绘，**具体哪个动作让 WebView2 涨内存没有在源码里钉死**（需要渲染进程的堆快照才能确认）。如果根源是别的，请以原作者判断为准。
- 补丁不涉及任何账号、数据格式或网络逻辑。
