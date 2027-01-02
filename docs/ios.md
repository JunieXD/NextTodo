# iOS

iOS App（iPhone 和 iPad）：和 [Android](android.md) 一样，Capacitor 外壳加载打包在安装包里的网页端，加上提醒、[小组件](#小组件)和[本机模式](local.md)。不上架 App Store：发布没有用任何账号签名的 IPA，用户用自己的 Apple ID 签名[安装](#构建和发布)。总体要求见[总体设计](design.md#ios)。

## 结构

| 位置 | 内容 |
|---|---|
| `apps/web/capacitor.config.ts` | Capacitor 配置，和 Android 共用（`ios.path` 指到 `apps/ios`） |
| `apps/ios` | Xcode 工程：外壳、提醒、给网页调用的插件和小组件（Swift）。依赖用 Swift Package Manager，不用 CocoaPods |
| `crates/ios` | 本机模式的服务端，编译成静态库链接进 App 和小组件，见[本机模式](#本机模式) |

- 最低支持 iOS 16.0：页面跑在系统的 WKWebView 里，内核随 iOS 更新，网页端的[最低要求](web.md#浏览器)因此也是 Safari 16.0。能装 iOS 16 的是 iPhone 8 及以后的机型。
- 网页端用 `Capacitor.getPlatform()` 区分 Android 和 iOS（`api/http.ts` 的 `app`，两个都算的是 `phoneApp`）。两个 App 共用插件 `NextTodo` 的接口（`apps/web/src/mobile.ts`），iOS 只实现用得上的方法：界面语言、提醒、小组件的数据、原生发出的改动、本机模式、备份恢复、附件、写入系统日历、版本、打开系统设置和查服务器的证书。小组件的设置、弹窗提醒、精确闹钟、网页热更新、安装 APK 和弹出键盘是 Android 专有的，网页端在 iOS 上不调用。

## 连接服务器

和 [Android](android.md#连接服务器) 相同，以下几处不同：

- 页面来自 `capacitor://localhost`：WKWebView 不能接管 `https` 这个协议，Capacitor 在 iOS 上只能用自己的协议名。请求照样经原生 HTTP（`CapacitorHttp`）发出，不受跨域限制；附件的文件用 WKWebView 自己的 `fetch`，见[附件](#附件)。
- 会话（服务器地址、令牌和配对的电脑编号）作为一项存在 Capacitor Preferences（iOS 的 `UserDefaults`，App 私有），整项写入、一次读出，旧版本分开存的三项在 App 启动时由原生部分合成一项，同 [Android](android.md#连接服务器)。iOS 不能让 App 单独不参加 iCloud 备份，它们随整机备份（加密）一起备份；从备份恢复到新手机后照样登录着。
- 设备名是“NextTodo App · iOS”。
- 没有返回键，从屏幕左边缘往右滑就是，见[返回](#返回)。
- 键盘弹出时 WebView 随之变矮（`@capacitor/keyboard` 的 `resize: "native"`），和 Android 一样，顶栏不动，底部的快速添加栏留在键盘上面；不然 iOS 会把整个页面往上推，顶栏推出屏幕。插件还隐藏了键盘上方的表单辅助栏（↑ ↓ ✓），点输入框以外的地方收起键盘。这个插件只用在 iOS（`android.includePlugins` 里没有它），Android 的 WebView 自己会变矮。
- 页面不会被放大：输入框的字小于 16px 时（插件的页面里常见），iOS 在它得到焦点时把整个页面放大到看得清，之后一直停在那里；双击有时也会放大。页面一启动就给 viewport 加上 `maximum-scale=1`（`main.tsx`），这些和两指放大都不再有，插件的 frame 一起管住。关系图、图片查看自己处理捏合，照样能缩放。用浏览器打开的网页版同样加上，Safari 里两指放大不受它限制。
- 状态栏的文字颜色随 App 里选的主题变（Capacitor 的 `SystemBars`，`theme.ts`），否则 App 选了深色、系统是浅色时，状态栏会是深色底上的深色字。
- [启动画面](ui.md#启动画面)是 `LaunchScreen.storyboard`：默认主题的底色（`LaunchBackground`，浅色、深色各一）和中间 120pt 的图形（`Splash`，浅色、深色各一）。系统在 App 第一次画出时就撤掉它，那时页面还没画好，所以 `MainViewController` 先在 WebView 上盖一层同一个 storyboard 的画面，页面经 `nextTodoLaunch` 消息（只认主 frame 的）说它的接上了，再在 0.15 秒里淡出。图标和启动画面的图形由 `apps/web/scripts/icons.js` 生成，见[界面](ui.md#产品图标)。

## 返回

手指从屏幕左边缘往右滑，退一步，和 Android 的返回键同一套：先关掉最后打开的弹窗、菜单、详情，再退出批量操作、搜索、文件夹和设置的子页（[返回](ui.md#返回)）。没有步可退的页面上，从边上滑照旧拉出[左栏](ui/pages.md#手机上的左栏)。

- 手指旁边从屏幕边上出来一个带“‹”的深色圆片，跟着手指上下；滑过 64，圆片变大一点，手机轻震一下（同行的滑动过半），这时松手就退，滑回去再松手不算；没滑够但甩得快的也退。没有做成页面跟着手指移开：退的多半不是页面，是弹窗和详情，它们往下收，跟着手指横着走反而怪。
- 由原生认（`EdgeBack`，`UIScreenEdgePanGestureRecognizer`），不由网页认：手指落在插件的 frame 上时页面听不到，横着滚的地方浏览器会先拿走。页面有没有步可退经 `setSteps` 说一声，没有时手势关着，边上的手指归页面；滑够了、松手了经 `edge` 事件告诉页面，页面退一步（`ui/back.ts`）。
- 认出来以后，页面正收着的这根手指要拿走，不然从边上滑过一行，既退了一步又把它划成完成：WebKit 用自己的手势识别器把触摸交给页面，不归这个手势取消，所以把网页视图的识别器关一下再打开，页面收到 `touchcancel`。弹窗开着时页面不让下面滚动（`preventDefault`），WebKit 就让别的手势都失败，所以识别器加在窗口上、不在网页视图上，并且不许被别的识别器取消，两样缺一样都不灵（2027-01-02 在 iOS 27.2 上试的）。

## 扫码连接

和 [Android](android.md#扫码连接) 相同，扫码页是原生的 `ScanViewController`：AVFoundation 识别二维码（`AVCaptureMetadataOutput`），取景画面随屏幕转向。相机权限的说明是“拍照后加为事项的附件，或扫码连接电脑或手机”。拒绝后扫码页同样写“无法使用相机”和“打开设置”，没有相机时（模拟器）只写“无法使用相机”；在系统设置里改了相机权限，iOS 会结束 App，回来时重新打开。

电脑的地址变了，App 在局域网里找回它（[地址变了](local/lan.md#地址变了)）：原生的 `Computers` 用 Network 框架的 `NWBrowser` 找名字是电脑编号的 `_nexttodo._tcp`，再用 `NWConnection` 连上它，取连上的 IPv4 地址和端口。`Info.plist` 的 `NSBonjourServices` 列出这个服务，没列出的 iOS 不让找；本地网络的权限和连电脑的是同一个。

## App 图标

[换图标](ui.md#换图标)用 iOS 的备用图标：没换过时是 `AppIcon`；换的 18 个都是素材库里的 `AppIcon-<颜色>-<底>`（如 `AppIcon-blue-white`），默认的翡翠绿深色底也在内，各是一张 1024 的方形图，由 `apps/web/scripts/icons.js` 生成；构建设置 `ASSETCATALOG_COMPILER_INCLUDE_ALL_APPICON_ASSETS` 把它们都编进 App。

- 用 `setAlternateIconName` 换，现在的图标从 `alternateIconName` 读，不另外存，没有就是默认的。
- 换回默认的也用备用图标 `AppIcon-emerald-dark`，不传 `nil`：iOS 26 起有的手机上传 `nil` 换不回来，桌面上还是原来的，系统却说已经是默认的（[苹果论坛](https://developer.apple.com/forums/thread/809474)）。同样的原因，在设置里点一个图标总是交给系统换，哪怕读回来的就是它，这样桌面和系统说的不一样时，再点一次就好。
- 跟随主题色自己换的，和现在的一样时不换，免得系统白弹一次提示。
- 换的时候系统弹出“你已更改“NextTodo”的图标。”，App 去不掉，提示关掉前页面不响应。
- 只有 App 活跃时能换：在后台或前面有系统弹窗（比如通知权限的询问）时换会失败。所以跟随主题色时，App 不活跃就先不换，等它回到活跃（Capacitor 的 `appStateChange`）再按当时的主题色换。

## 插件的快捷入口

[插件的快捷入口](design/plugins/runtime.md#快捷入口)在长按 App 图标的菜单里：页面算好有哪些交给原生（`setShortcuts`），设成 `UIApplication.shared.shortcutItems`，系统只列前 4 个。标题是它的 `title`，副标题是插件的名字；图标都是系统的拼图（`puzzlepiece.extension`），iOS 只收系统的图标和打包进 App 的图片。点了打开 App（`SceneDelegate`），按链接 `nexttodo://shortcut/<插件 ID>/<id>` 弹出插件的窗口，盖在正看着的页面上；链接从别的 App（快捷指令）打开也一样。

## 提醒

网页算出提醒，交给原生排定：时机和列表（`setReminders`）同 [Android](android/reminders.md)，什么时候弹、哪些收回照[提醒的规则](reminders.md)，三个手机 App 共用。不同在于到点由系统弹出，App 不用运行，原生不用闹钟，所以预先排好，也就不能弹出前先看最新的，只能[在后台取](#在后台取最新的)：

- 用系统的本地通知（`UNUserNotificationCenter`），每个提醒排一个通知，以事项 ID 加提醒时刻为标识，同一事项的归成一组（`threadIdentifier`）。iOS 不能让后到点的换掉已经弹出的，所以一个事项有几个提醒时，通知栏里可能有它的几条。这一次已经完成了的（从它的另一条通知上，或在别处完成后交来了列表；重复的事项跳过、改期也算），再从它的通知上点“完成”不再完成一次，免得重复的事项多顺延一次。系统最多给一个 App 排 64 个，所以只排最近的 64 个（规则的 `ahead`），每次交来、取来列表和每次处理提醒时整份重排，排不下的等下次补上。系统没收下的写进[运行日志](#运行日志)。
- 能不能直接“完成”，在排定时就定下：到提醒时刻还在等前置的、重复事项上指定时间的提醒不能，同 [Android](android/reminders.md)；没到[可做时间](design/dates.md#可做时间)的，按提醒时刻和可做时间比较（到点时 App 不运行，判断不了）。之后在别处加了前置的，要等在后台取到最新的、或 App 下次交接才改过来。
- 列表里没有了的、提醒时刻变了的，通知栏里已经弹出的也收回；已经是重复事项另一次的（包括事项改成重复以前弹出、没标明是哪一次的）也收回。提醒时刻没变、标题或内容变了的（改了标题、文件夹、截止时间、显示的那行描述，换了界面语言，打开了[隐藏通知内容](design/dates.md#提醒)），用同一个标识按现在的样子重新交给系统，换掉通知栏里的那条，没有声音、不点亮屏幕（`interruptionLevel` 为 `passive`；App 在前台时只放进通知栏，不弹横幅），同 [Android](android/reminders.md)。不收回：提醒时刻已过的收回后不会再弹，事项还没做，提醒却没了。只是能不能直接完成变了的，保持原样；成了重复事项上指定时间的提醒、不能完成了的除外，也这样换掉。
- 第一次交来不为空的列表时请求通知权限。提醒排的是具体时刻，改了手机时区，要等 App 下次回到前台才按新时区重排；固定了[时区](design/dates.md#时区)的不受影响。
- App 在前台时到点的照样弹出横幅。
- [再次提醒](design/dates.md#提醒)：间隔随列表交来（`again`）。到点时 App 不运行，所以预先把每个提醒（包括推迟的）之后的 5 次也排上，标识是提醒的标识加第几次，和它归在同一组，一起算在 64 个里。点开、完成或推迟其中任何一条（通知的代理收得到，App 不运行时也是），这条提醒排着的和已经弹出的全部收回。iOS 不能让后弹的换掉先弹的，所以没处理时通知栏里这一组会有好几条。
- 退出登录时清空排着的、推迟着的和通知栏里已经弹出的。
- [每日汇总](design/dates.md#提醒)随同一次交接交来（`setReminders` 的 `digest`，同 [Android](android/reminders.md)），每天的排一个通知，和提醒一起算在 64 个里，按时间先后排得下的才排。在通知上完成一项时，排着的汇总里去掉它，重新排定。没有操作，点开打开“接下来”。已经弹出的交接时不收回，打开了隐藏通知内容时列着标题的收回；退出登录时清空。
- [插件的通知](design/plugins/runtime.md)也随同一次交接交来（`setReminders` 的 `notices`），每条排一个通知，同样算在 64 个里；交来时已经到点、在上一次交接以后才排的（刚排在现在的）当场发出，停用后再启用、暂停后恢复、换账号再换回时交回来的旧通知不发，判断同 [Android](android/reminders.md)。副标题是插件的名字，点开打开 App 里插件的页面。插件给了[按钮](design/plugins/runtime.md)的，每条注册自己的通知类别（`notice <made>`），随交接重新注册；按钮的标识就是它打开的地址，同样是插件的页面，带着点了哪个。列表里没有了的（取消了、插件停用了）已经弹出的也收回，内容、点开的地址或按钮变了的不响铃地更新；退出登录时清空。

### 在后台取最新的

网页不在运行时，原生自己取[最新的提醒](reminders.md#在后台取最新的)（`Refresh.swift`），不打开 App，别处新设、改了、完成的也算进来：

- 用系统的后台刷新（`BGAppRefreshTask`）：App 退到后台和每次被叫起时向系统要下一次，最早 15 分钟以后；什么时候真的给，由系统按电量和这个 App 用得多不多定，一天几次到几十次。每次约有 30 秒：本机模式先启动（或[重新启动](#本机模式)）服务端、查一次网盘，最多等 15 秒；再补发[还没发出的改动](#原生发出的改动)，取列表，整份重排；本机模式的小组件也跟着更新。
- 不给的时候：用户在“后台 App 刷新”里关掉了（设置“提醒”最上面多一行，带“前往设置”），低电量模式，在多任务界面里把 App 划掉了（再打开以前都不给）。这时同以前，App 下次运行才算进来。
- 任务的标识从 `Info.plist` 里读，不写死：侧载工具用用户的 Apple ID 重新签名时会改 App 的标识，新的会把这一项也改掉，旧的不改，读出来的都对得上。
- 本机模式没借网盘同步时不要：没有别处。

### 通知

- 标题、内容同 Android。点通知进入 App 并打开这个事项（经 Capacitor 的 `appUrlOpen`，地址同 Android 的 `nexttodo://task/<id>`）。
- 长按或下拉通知出现操作：“完成”（不打开 App，改动见[原生发出的改动](#原生发出的改动)），“15 分钟后提醒”“1 小时后提醒”“3 小时后提醒”“明天 09:00 提醒”。等待中的事项没有“完成”。
- 同一时刻的几条（事项的提醒，连同那时再次提醒的和插件的通知）只响一次：排定时让第一条照常响、弹横幅，副标题写“另有 4 项同时提醒”（事项的在前；都是插件的通知时不写，副标题是插件的名字），其余不响、不弹横幅、不亮屏（`interruptionLevel` 为 `passive`），用同一个 `threadIdentifier` 收进一叠；每条照旧能展开操作。插件排在现在的几条，App 交来时一起弹出，也这样。每日汇总照旧单独响。App 在前台时同样。
- 没有提醒卡片和自定义推迟：iOS 的通知操作只能是固定的按钮，App 也不能在别的应用上层弹出界面。这四档取自 Android 稍后提醒的预设。
- 只推迟这一次，同 Android 的[稍后提醒](android/reminders.md#稍后提醒)，也作为[原生发出的改动](#原生发出的改动)发给服务端，别的设备跟着推迟（[处理跟着账号](design/dates.md#提醒)）；已经弹出的收回，到时按列表里那时的内容再弹，推迟期间打开了隐藏通知内容的，再弹出时也是隐藏的。什么时候作废见[规则](reminders.md#规则)：推迟到的时刻之前同一事项还有下一个提醒的，排定时就不排这条推迟。
- 通知的代理（`UNUserNotificationCenterDelegate`）在 App 启动时就设好（`ios.handleApplicationNotifications: false`，不用 Capacitor 的），所以 App 没在运行、由通知操作在后台启动时也收得到。

### 原生发出的改动

通知和[小组件](#在小组件上勾)上的“完成”不经过网页，由原生调用 `POST /mutations`，规则同 [Android](android.md#原生发出的改动)：原生生成改动 ID，按用户记下；连不上服务器、5xx、超时或限流（408、429）时先存下（`UserDefaults`）；App 打开会话和回到前台时把它们接过去；补发时才被拒绝的，发一条通知写明是哪一项、为什么。

- 通知上的推迟也这样发出（`reminder.handle`），条件和被拒绝时同 [Android](android.md#原生发出的改动)。
- 存下的格式：`UserDefaults` 里一份 JSON `{"format": 2, "changes": [{id, task, today, occurrence, handle, what, user}]}`，`handle` 是推迟（`{at, until}`，提醒的时刻和推迟到的时刻），有它的没有 `today`、`occurrence`；`format` 为 1 的照样读入（那时只有完成）。`task` 是完成或推迟的事项，`today` 是点完成那天，`occurrence` 是完成的这一次（重复的事项才有，旧版本存的没有），`what` 是通知里写的“完成“交房租””，`user` 是当时登录的人。读不了的（格式不对，或 `format` 不是 1、2）当作没有，不会让 App 崩溃，也不会照旧的意思发出新版本存的改动；以后改格式时升 `format`，把旧的读进来。
- 存下的在下次点“完成”、[在后台取最新的](#在后台取最新的)和 App 回到前台时补发。iOS 没有 WorkManager 那样联网后叫醒 App 的办法；App 回到前台时页面也会接过去发出，两边由服务端按 ID 去重；页面得知服务端收下或拒绝了的，交列表和提醒前先告诉原生（`settleChanges`），原生不再发它，免得被拒绝的过后又生效。
- 系统在后台处理通知操作时给 App 约 30 秒。本机模式下，这时服务端还没启动的，先启动它。

## 小组件

主屏幕上有“接下来”“日程”（各有小、中、大三种）和“月历”（大），锁屏上有“接下来”（圆形、矩形和时钟上面的一行）。用 WidgetKit 写，是 App 带的扩展 `Widgets`（`apps/ios/App/Widgets`，bundle ID 是 App 的加 `.widgets`），和 App 共用的代码在 `Shared`，两边都编译进去。列什么、日期怎么写、颜色同 [Android](android/widgets.md) 的同名小组件，外观照 iOS 的习惯。不同在：

- 系统的小组件不能滚动：放得下几项列几项（小、中各约 4 项，大约 12 项），“接下来”列不全时标题后面写一共几项。小号只写标题（“日程”有时间的另写时间，跨天的时段只写那天的一头，“22:00–”“–02:00”），不画插件的小标签；中号、大号另写截止时间，给标题留多少同 [Android](android/widgets.md#小组件)，短的也放不下就不写；小标签最多占标题那一段的一半，标题留够了才画。在哪个文件夹看圆圈的颜色，不另写。
- 圆圈点了就完成，“日程”里也能，见[在小组件上勾](#在小组件上勾)；iOS 16 没有这个能力，点了打开 App。等待中的、重复事项以后的几次和不能编辑的不能勾，前两样是虚线圆圈。
- 长按小组件选“编辑小组件”改显示的内容（iOS 17 起）：“接下来”换成一个文件夹或一个[筛选页面](ui/pages.md#筛选页面)，“日程”“月历”只看一个文件夹。[从“接下来”隐藏](ui/next.md#接下来的筛选)的文件夹选了照样列出，同在筛选里单独勾它。选的不在了，写“所选的文件夹或筛选已不可用，长按可重新选择”。设置由系统存，App 里没有“小组件”这一类设置；背景、单色和透明也由系统管。
- 系统按签名里的 ID（`application-identifier`）去找这个设置：认小组件自己的，也认 App 的（有的侧载工具让两个共用一份描述文件）。用证书签名的工具会签成通配的 `*` 或别的 App 的 ID，哪个都找不到，带设置的小组件就一直是灰条。所以小组件启动时先读自己的签名（`Signed.swift`），找不到的改用和 iOS 16 一样的那种：没有“编辑小组件”，显示全部，勾选和 `+` 照常。改签成认得的 ID 以后，放着的随即又能编辑。
- 点标题和空白打开对应的页面；中号、大号点一项打开它的详情，小号系统只认整个小组件。`+` 打开 App 并展开快速添加栏（iOS 没有[快速添加小窗](android.md#快速添加小窗)），加到显示的文件夹或筛选；“月历”的加到今天。“月历”只有本月，点一天打开 App 的月视图、选中那天。锁屏上的只能点开。
- 字号跟着系统的“文字大小”，最大到 xxxLarge；“月历”的格子小，不跟着变。主屏幕设成单色或透明时系统去掉底色、全画成一种颜色：事项块和小标签的底变淡，不挡住上面的字。

### 小组件的数据

小组件在自己的进程里运行，读不到 App 的数据，两边经 App Group 的目录共用。侧载工具用用户的 Apple ID 重新签名时，把 `group.cn.juniexd.nexttodo` 登记成另一个名字，所以运行时去找（`AppGroup.swift`）：先看签名工具写在 `Info.plist` 里的 `ALTAppGroups` 和签名给了权限的，名字含原名的优先，App 的先于扩展的，两边找到的是同一个。没有登记的，小组件写“安装时未取得共用数据的权限（App Group）……”，App 照常用；[运行日志](#运行日志)里也写着有没有。

| 文件 | 内容 | 谁写 |
|---|---|---|
| `lists.json` | 页面交来的（`everyList`）：“接下来”的事项，连同从它隐藏的文件夹里的，全部和每个文件夹各取前 50 项，今天做完、明天再列的重复事项另外都带着，另给各有几项；本月和下个月各 6 周的日程；每个筛选页面的前 50 项和总数；文件夹。每份列表是一段 JSON 文本，小组件不拆开，原样交给[核心库](android/widgets.md)。带着改动序号、是谁的数据、什么时候交的和下一个可做时刻 | App |
| `fetched-*.json` | 小组件自己取的，每份列表一个，同样是一段文本 | 小组件；本机模式下是 App |
| `state.json` | 服务器地址和令牌，是不是本机模式，语言，时区，倒数日，有小标签和日历标记的插件，在小组件和通知上完成、列表里还没去掉的 | App |
| `days.json`、`colors.json` | 每天写的节日、农历，和颜色，同 Android | App |
| `ended.json` | 服务器说已失效的令牌：小组件改写“打开 NextTodo 登录”，App 再交列表时删掉 | 小组件 |

- 每次都把能选的全交去，不问放了哪些：每个小组件怎么设只有系统知道，刚放上的、刚改了设置的来不及等 App 打开，本机模式下它也没有别处可取。一共 300 项的账号约 170 KB，页面算一次约 2 毫秒；4300 项约 0.6 MB，扩展读它、算好各个时刻的样子，内存最多约 11 MB（不算画的），离系统给的 30 MB 还远（都在 Mac 上量的）：只交显示得下的、列表不拆开、每份清单只要前 30 项，就是为了省内存。
- 每份列表带着改动序号，取交来的和自己取的里较新的一份，同 [Android](android/widgets.md#接下来)。“是谁的数据”按令牌，本机模式按[数据代号](local.md#数据代号)：换了账号、恢复了备份，旧的不再用。
- 时间到了自己变：排好到零点为止每个截止时刻的样子（一次最多 21 个，排不下的到那时再排），“今天”变“昨天”、逾期变红、第二天再列的出现，都不用取数据。系统再来问时（连服务器的约半小时一次，或到了下一个可做时刻；什么时候真的来问由系统按电量和使用情况定），列表超过 10 分钟、早于一次完成的，用令牌向服务器取，取不到就用现有的；取回来时已经退出登录或换了账号的丢掉。
- 本机模式的服务端在 App 的进程里，小组件连不到：列表只在 App 运行时变，在小组件和通知上完成时 App 会在后台运行一下。
- 退出登录时，目录里只留语言和时区。

### 在小组件上勾

圆圈是 `Toggle`，动作 `DoTask` 遵循 `LiveActivityIntent`：这种动作系统在 App 的进程里运行，App 没开着就在后台启动它（[苹果的说明](https://developer.apple.com/documentation/appintents/configuring-the-runtime-behavior-of-your-app-intents)），不用真的有实时活动，也不用声明 `NSSupportsLiveActivities`。普通的 `AppIntent` 在小组件的进程里运行，那里没有本机模式的服务端，也看不到 App 排好的通知。

- 点下去系统立即画成打勾的样子，做完后重画。完成经[原生发出的改动](#原生发出的改动)提交，和通知上的“完成”是同一套：本机模式先启动服务端；发不出去的存下，先不再列出；提醒收回；被拒绝的恢复原样，发一条通知写明原因。
- 存下的列表早于这次完成的，把完成的这一次另外记下、不再列出（“月历”画成已完成），直到列表不早于它，同 Android。断网时勾的，打开 App 后由页面接过去发，有了结果（`settleChanges`）就不再另外记着：被拒绝、又恢复成没做完的随即重新列出。
- 完成后要解锁的事项随即出现：连服务器的由小组件取新列表，本机模式由 App 把放着的那几个要的列表（`WidgetCenter` 说放着哪些）取好存下，再叫小组件重画。

## 本机模式

服务端和 Android 一样在 App 的进程里运行，只监听 `127.0.0.1`，页面经 HTTP 和 WebSocket 连它，见[本机模式](local.md)。iOS 上不同的地方：

- 编译成静态库（`crates/ios`，`staticlib`），链接进 App，小组件也链接它，只用其中算清单写什么的[规则](android/widgets.md)：真机 `aarch64-apple-ios`，Apple 芯片 Mac 上的模拟器 `aarch64-apple-ios-sim`，只出 arm64。Xcode 构建前由脚本调用 `cargo` 编译（`apps/ios/rust.sh`），打包还是一条命令；编译配置同[别的端](deploy.md#构建发布)。
- C 接口：`nexttodo_start`、`nexttodo_stop`、`nexttodo_session`、`nexttodo_pull`、`nexttodo_backup`、`nexttodo_prepare`、`nexttodo_commit`、`nexttodo_file_name`、`nexttodo_remind`、`nexttodo_says`，对应 Android 的 `LocalServer`，Swift 一侧是 `LocalServer.swift`。会失败的返回一段 JSON（`{"value": …}`，或带着给用户看的原因的 `{"error": …}`），由 Swift 交还 `nexttodo_free` 释放；`nexttodo_stop` 和 `nexttodo_pull` 不返回。和 `crates/android` 一样，这个 crate 默认禁止 `unsafe`，只在每个入口和读 C 字符串的地方单独放行。
- 服务端的日志写进系统日志（`os_log`，子系统 `cn.juniexd.nexttodo`），Xcode 和“控制台”里看得到，也写进 App 的[运行日志](#运行日志)。
- 数据目录是 `Library/Application Support/local/`，结构同[启动](local.md#启动)。它随整机备份进 iCloud，恢复到新手机后数据还在。
- **什么时候启动**：页面向原生要地址时（插件的 `openLocal`），或在后台处理通知上的“完成”时，谁先要谁启动，另一个接着用；已经启动的，先按下面[回到前台](#本机模式)的办法确认端口还是自己的，再给出地址。签发会话、按[数据代号](local.md#数据代号)清掉旧数据的改动和提醒，同 Android 的 `Local.open`。
- **重启**：iOS 的 App 不能自己重新打开。进入、离开本机模式，恢复备份，借网盘同步换成网盘里的数据时，Android 和桌面重启整个 App；iOS 改为在进程里停下服务端（`nexttodo_stop`），再重新加载页面：页面加载时照常向原生要地址，服务端随之重新启动，启动时完成恢复或换上网盘的数据。
  - 停下就是结束服务端的运行时：正在处理的请求和后台任务（借网盘同步、AI 整理）当场中断，和 Android、桌面重启时结束进程一样，它们本来就经得起中断。已经交给阻塞线程的工作（数据库事务、从网盘下载附件等）停不下来，在后台做完后才放开数据库和[数据目录锁](local.md#启动)；再启动时照常等锁，最多 10 秒，等不到就显示启动失败和“重试”，同新进程等旧进程。
- **回到前台**：App 在后台会被系统挂起，服务端随之停住，回来接着运行，和 Android 被冻结一样。挂起一会儿，系统就会收回 App 正在监听的端口（Apple 的 TN2277；真机上锁屏后一两分钟到几分钟就收回了），回来时就连不上了。所以回到前台时先确认自己的端口还是自己的：别的程序可能在这期间占了它，也会回应，而页面和原生的请求带着令牌。服务端就在 App 的进程里，由它自己连一下自己的地址，带上一个随机值，再看自己有没有收到；没收到（连不上，或者回应的是别的程序），就停下服务端，在同一个端口上重新启动：页面的地址和令牌不变，同步连接断开后照常重连；同一个端口用不了的，重新加载页面，拿新的地址。
  - 页面也不抢在前面：从页面隐藏起（加载时就是隐藏的也算），它发往本机服务端的请求和同步连接都先等着；回到前台时再向原生要一次地址（`openLocal`，同样查一遍端口），还是原来的地址和令牌才发出；换了的，或服务端起不来的，页面重新加载，在这之前什么都不发。后来又隐藏过的，等最后一次的确认。确认排在原生正在做的事后面（比如要从网盘下载附件的备份），可能要等一阵：等着的请求到了自己的时限照常失败，同步连接接着等。
  - 在后台处理通知上的“完成”时也一样：App 被叫醒时端口可能早已收回，先这样查一遍再发改动，不然改动只能存着，等下次打开 App 才发出。同一个端口用不了的，改动先存下，不发往旧地址。
  - 回到前台时也马上看一次网盘（[借网盘同步](local/drive.md#运行)），同 Android 的 `onResume`。切到后台时申请后台时间，把已经交给服务端的改动写进网盘，见[借网盘同步](local/drive.md#运行)。
- **明文 HTTP**：App Transport Security 允许明文，见[直接用 HTTP](design.md#直接用-http)。页面（`capacitor://localhost`）连 `http://127.0.0.1` 和 `ws://127.0.0.1` 不算混合内容。本机的服务端允许来源 `capacitor://localhost` 跨域，同 Android 的 `https://localhost`。
- 和 Android 一样：网页只用安装包自带的；设置里不显示令牌一组，agent 接不进来；后台挂起期间 AI 整理暂停，进程被结束的下次启动时记为失败。

## 写入系统日历

同 [Android](android.md#写入系统日历)，用 EventKit 写：写哪些、哪些文件夹、写什么、何时更新、换日历和退出登录时怎样都一样。由原生的 `DeviceCalendar` 做，和提醒分开排队。不同在于：

- **“NextTodo”日历建在哪里**：iCloud 的日历开着时，iOS 不显示只在手机上的日历，所以建在新日程默认去的账号里，多半是 iCloud，会同步到用户的其他设备；那个账号不让建日历的，依次试手机本地、iCloud 这类和 Exchange 的。“系统日历”一组的说明写明“仅保存在这台设备上”或“随账号 iCloud 同步到云端”。同一个 Apple 账号有几台设备的，开一台就都看得到，几台都开会有几个同名的日历。
- 系统没有只读的本机日历：用户能往“NextTodo”日历里加自己的日程，关闭时有别的日程的留着这个日历，只删 NextTodo 写的，再打开时接着用它。
- **认出自己写的**：日程的网址是 `nexttodo://task/<事项 ID>?by=<这台设备的记号>`，按它和交来的比较、增删改，不另记日程的编号：EventKit 的编号在账号整个重新同步后会变，靠它认会越写越多。记号是第一次用时随机生成的，同一个账号里别的设备写的不会被当成自己的；插件读系统日历时，哪台设备写的都不列。日历的编号也会变，所以连名字、账号一起记着，找不到时按它们找。
- 日程里点这个网址（iOS 显示成“NextTodo”和“打开”）就打开这个事项。
- EventKit 只能按日子找日程，一次最多四年，所以记着写过的日子从哪天到哪天、一共几个，更新时连同这次要写的一起找；找到的比写过的少（用户删掉了，或者在系统日历里挪到了别的日子），再把 1970 到 2100 年找一遍，挪走的改回来，不留下一份没人管的。
- **权限**：要“完全访问”（iOS 17 起；之前是“允许”），和插件读日历共用。系统只问一次，被拒绝过的，打开时弹出带“前往设置”的提示条。

## 附件

- 页面上传、下载附件的文件用 WKWebView 自己的 `fetch`（`window.CapacitorWebFetch`），连服务器和本机模式都一样，理由同 [Android](android.md#附件)。服务端的附件接口允许来源 `capacitor://localhost` 跨域，见 [API](api.md#附件)；加上 iOS App 以前的服务端不允许，要先升级服务器，否则上传、下载失败。
- 打开和保存文件：页面同样分块交给插件的 `writeAttachment`，写进临时目录的 `attachments/<附件 ID>/<名称>`，规则同 Android。然后：
  - `openAttachment`：用系统的“快速查看”（`QLPreviewController`）打开，在那里可以分享给别的 App；看不了的文件也能分享出去。
  - `saveAttachment`：用系统的文件选择器（`UIDocumentPickerViewController`，导出副本）让用户选位置，存进“文件”App 里。
  - 这些文件在 App 下次启动时删掉。
- 社区插件的[震动](design/plugins/runtime.md#这台设备)（`vibrate`）由原生用 Core Haptics 放一段连续的触感反馈：WebKit 没有 `navigator.vibrate`；没有触感引擎的设备（iPad）什么也不做。分享和读剪贴板用 WKWebView 自己的。插件取位置（`location`）也由原生做：Core Location 的 `requestLocation`，精度要到公里；定位服务关着、App 已在后台时直接报错（在后台问不出来，会一直等着）；第一次用时请求“使用 App 期间”的定位权限，用途写“供插件使用大致位置，比如天气插件查当地的天气”，默认只给大致位置（`NSLocationDefaultAccuracyReduced`）。WKWebView 自己的 `navigator.geolocation` 每次启动 App 都要再按网页的来源问一遍，所以不用。 插件读[系统日历](design/plugins/runtime.md#系统日历)用 EventKit（`SystemCalendars.swift`）：iOS 17 起要的是完全访问，用途写在 `NSCalendarsFullAccessUsageDescription`，以前的在 `NSCalendarsUsageDescription`。
- 拍照用 `<input type="file" accept="image/*" capture="environment">`，WKWebView 自己打开相机；`Info.plist` 写明用途（`NSCameraUsageDescription`）。插件[录音](design/plugins/runtime.md#录音)用网页的 `getUserMedia`，用途写在 `NSMicrophoneUsageDescription`。

## 打开导出的文件夹

在“文件”里点[导出的文件夹](design/folder-file.md#直接打开文件)（`.nexttodo`），在微信里对它选“用其他应用打开”，或者在分享面板里选 NextTodo，都打开 App，问要不要导入。

- `Info.plist` 登记自己的类型 `cn.juniexd.nexttodo.folder`（`UTExportedTypeDeclarations`，和 macOS 同一个）并声明能打开它（`CFBundleDocumentTypes`），支持就地打开（`LSSupportsOpeningDocumentsInPlace`）：不支持的，在“文件”里点了只是预览。
- Capacitor 的 `appUrlOpen` 把地址交给页面，页面调 `openedFile`，放到临时目录的 `opened.nexttodo` 给页面读：原处的复制一份，还在 iCloud 里的等它下载完；别的 App 交来的是系统复制到收件目录的一份，移过来，那里不留。别处的文件只有用系统交来的那个 `URL` 对象才读得到，按地址字符串另建的不行，所以 `SceneDelegate` 先留着它（`OpenedFiles`）。
- 导出时的“分享”用 `share`（`UIActivityViewController`）：附件多时生成文件要一会儿，过了 WebKit 认点按的时间，网页自己的 `navigator.share` 就不肯弹出。

## 备份和恢复

规则见[备份和恢复](local/backup.md#备份和恢复)，iOS 上只是选文件的界面不同：

- 备份：服务端先写进临时目录，再用系统的文件选择器导出副本，用户选位置；取消了就删掉临时文件。
- 恢复：用系统的文件选择器选一个备份，复制进临时目录后交给服务端准备。确认后提交，再按上面的[重启](#本机模式)重新加载页面。

## 设置

- 没允许通知时，“提醒”页最上面一行“通知”，同 Android：写“未允许时不会弹出提醒”，附“允许”，还没问过的弹出系统的请求，拒绝过的打开本 App 的通知设置。iOS 不需要自启动、省电和精确闹钟的设置。
- “关于”见[更新](#更新)。

## 更新

- 网页打包在 App 里，随整包更新，不热更新，和桌面一样。
- 版本：`CFBundleShortVersionString` 是 `<deploy/version>.<提交数>`，`CFBundleVersion` 是提交数，构建时写入；和同一次构建的 Android、桌面 App 一样。Xcode 直接构建的开发版是 0.1.0（构建号 0），和网页端的开发版一致。
- App 不能自己安装新版本，只提醒：打开 App、回到前台时和运行期间（每 6 小时最多一次；关了[自动检查更新](design/updates.md)的，只在点“App 版本”时），取 SideStore 的软件源 `sidestore.json`：连服务器时取服务器转来的它这个版本的（`<服务器>/app/github/sidestore.json`，见[经服务器取 Release 的文件](design/updates.md#经服务器取-release-的文件)），本机模式和服务器较旧时取 GitHub 最新 Release 的（`https://github.com/JunieXD/NextTodo/releases/latest/download/sidestore.json`，GitHub 慢或连不上时取 AtomGit 上的同一份，见[下载源](design/updates.md#下载源)）。里面的构建号（`buildVersion`）比已装的（`CFBundleVersion`）大时，设置“关于”里显示“有新版本”，下面写“1.1.N，在 iloader 或 SideStore 中更新”，打开 App 时用提示条提醒一次。检查失败时的处理和“关于”里的显示同[总体设计](design/updates.md)，连不上时写“无法连接服务器”或“无法连接 GitHub”。
- 安装包由用户或 SideStore 下载，默认从 GitHub 最新 Release，所以 iOS App 可能比服务器新，服务器跟着 Release 升级即可（管理员在设置的“服务器”里一键升级）。想经服务器下载的，在 SideStore 里把软件源换成 `<服务器>/app/github/sidestore.json`，见[经服务器取 Release 的文件](design/updates.md#经服务器取-release-的文件)。

## 运行日志

同 [Android](android.md#运行日志)：`RunLog.swift` 写 `Library/Application Support/log/` 里的 `nexttodo.log`，本机模式的服务端写旁边的 `server.log`，设置“关于”里的“分享”合成一个文件，交给系统的分享面板。记的不同在：权限是通知的各项设置和后台刷新，提醒记排给系统几条、最近一条在什么时候，出错记错误的域和代码，另记小组件的 App Group 有没有、系统找不找得到它们的设置。问不到上次为什么结束。

## 构建和发布

- 需要 Xcode（不必设为当前的开发者目录，脚本默认用 `/Applications/Xcode.app`，可以用 `DEVELOPER_DIR` 另指）、`rustup target add aarch64-apple-ios aarch64-apple-ios-sim`。
- `pnpm ios:build`（在 `apps/web` 下）：构建网页端、`cap sync ios`，再由 `apps/ios/build.sh` 用 `xcodebuild archive` 构建不签名的正式版（`CODE_SIGNING_ALLOWED=NO`），小组件和 App 各做一次不属于任何人的临时签名（`codesign --sign -`），打成 `apps/ios/build/NextTodo.ipa`。临时签名只为带上权限声明 `Group.entitlements`：侧载工具从签名里读出要登记哪个 App Group。
- `xcodebuild` 都带 `-packageAuthorizationProvider netrc`：依赖都是公开的，不加的话 SwiftPM 去钥匙串里找 GitHub 的账号，可能停在一个看不见的授权弹窗上。
- `deploy/build.sh` 把 IPA（`NextTodo-ios.ipa`）和 `sidestore.json` 放进 Release 的文件，见[部署](deploy.md#构建发布)。`sidestore.json` 是 SideStore（AltStore 格式）的软件源，只列这一个版本，下载地址写成这个 Release 的完整地址；权限（`appPermissions`）从构建出的 App 的 `Info.plist` 和 `Group.entitlements` 读：和 IPA 对不上的，SideStore 拒绝安装。
- **安装**：用用户自己的 Apple ID 给 App 签名，免费账号签的 7 天后到期，过期了 App 打不开，重新签名、覆盖安装后数据还在。小组件是单独的一个 App ID，免费账号 7 天里最多登记 10 个；侧载工具问要不要去掉扩展时要留着。两种办法，步骤见官网的[下载和安装](https://juniexd.github.io/NextTodo/guide/install#ios)：
  - 在电脑上用 [iloader](https://github.com/nab138/iloader) 装下载好的 IPA，到期前和更新时连上电脑再装一次。官网先教这一种：不用别的 App，国内也能照做。
  - 用 SideStore，加入软件源 `sidestore.json` 的地址，在手机上安装、更新，到期前续签（打开 SideStore 或它在后台续签）。它要靠一个只连到手机自己的 VPN 工作：LocalDevVPN 2026 年 12 月从 App Store 下架，没装着的改用 WireGuard，中国大陆的 App Store 没有。
- 不做 App Store 和 TestFlight，不付费开发者账号：上架要审核和年费，TestFlight 每 90 天要重新发。

## 不做

- 小组件里的“一周”“时间轴”“插件卡片”，“月历”翻到别的月份。
- 弹窗提醒、精确闹钟、自启动和省电设置：iOS 没有，也不需要。
- 网页热更新、App 自己安装新版本。
- agent 接入：手机上没有命令行，同 Android。
- 推送通知：提醒都是本地排定的。

## 测试

- 在 Apple 芯片 Mac 的模拟器上跑。模拟器的运行时用 `xcodebuild -downloadPlatform iOS` 下载。
- 构建并装到模拟器：`xcodebuild -project apps/ios/App/App.xcodeproj -scheme App -destination id=<模拟器 ID> -derivedDataPath apps/ios/build/sim -packageAuthorizationProvider netrc build`，再 `xcrun simctl install`、`xcrun simctl launch`。要指定模拟器：不指定时也构建 x86_64，而服务端的静态库只有 arm64，链接失败。页面可以用 Safari 的“开发”菜单调试（调试版 `isInspectable`）。
- 提醒：设一个一两分钟后的提醒，在模拟器里等它弹出，长按试通知上的操作。

已验证的（2026-11-18，iOS 27.2 模拟器）：服务端编译到两个目标并在 App 里启动；页面连本机的 `fetch`（带 `Authorization`，有预检）和 WebSocket；停下后在同一进程里、同一端口上再启动（`crates/ios` 的测试）；进入、离开本机模式和恢复备份时的重新加载；提醒到点弹出，通知上的“完成”（本机模式和连服务器）、推迟和点开事项；退出登录清空提醒；附件跨域上传下载、快速查看、存进“文件”；备份和恢复；键盘。

真机上已验证的（2026-11-18，iPhone SE 第 2 代，iOS 26.3.1）：不签名的 IPA 用 SideStore 和免费 Apple ID 装上、续签，续签后数据还在；本机模式的服务端启动，页面连上它；锁屏后一两分钟到几分钟端口就被收回，回到前台时在同一端口重新启动，地址和令牌不变；端口收回后在锁屏上点通知上的“完成”，改动在后台直接发出；通知上的“完成”和推迟；拒绝过通知后，“允许”直接打开本 App 的通知设置；小屏（4.7 英寸，有 Home 键）的布局。

用数据线连着 Mac 时：经 usbmuxd 连手机上 `127.0.0.1` 的端口（同 `iproxy`），直接访问本机的服务端；崩溃日志用 `xcrun devicectl device info files --domain-type systemCrashLogs` 列出，`device copy from` 取回。

小组件在模拟器上验证过的（2027-01-01，iOS 27.2）：主屏幕的“接下来”“日程”“月历”和锁屏的两种，浅色、深色和单色；换成文件夹和筛选；本机模式和连服务器时勾选，App 开着、没开着、服务器没有回应时；本机模式下解锁的事项随即出现；`+` 和点一天打开的页面；没有 App Group 时的说明；退出登录清空；签成通配的 ID 时灰条的换成能用的、勾选和 `+`，再改签回来能编辑（2027-01-02）。

还要在真机上验证：软件源能不能加入（要等 Release 里有 `sidestore.json`）；侧载工具有没有登记 App Group、小组件读不读得到数据；用证书签名的小组件；从多任务里划掉 App 以后在小组件上勾。iOS 16 的小组件没有试过：现在的 Xcode 装不了那么旧的模拟器。
