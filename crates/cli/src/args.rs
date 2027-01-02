//! The commands and their arguments, as `nexttodo --help` shows them. Fields are named as the tools name
//! their arguments: `given` in main.rs sends them as they are.

use crate::VERSION;
use clap::{Args, Parser, Subcommand};
use nexttodo_core::tr;
use serde::{Serialize, Serializer};
use serde_json::{Value, json};
use std::path::PathBuf;

#[derive(Parser)]
#[command(name = "nexttodo", version = VERSION, about = tr!("NextTodo 命令行：查看和管理待办"))]
pub struct Cli {
    #[arg(long, global = true, help = tr!("输出 JSON 数据"))]
    pub json: bool,
    #[arg(
        long,
        global = true,
        value_name = "UUIDv7",
        help = tr!("写操作的改动 ID：报告“可能已生效”时，用错误中给出的 ID 重发同一条命令，已生效的不会再次生效")
    )]
    pub request_id: Option<String>,
    #[command(subcommand)]
    pub command: Command,
}

#[derive(Subcommand)]
pub enum Command {
    #[command(about = tr!("用用户名和密码或接入码登录，生成令牌并保存到配置文件"))]
    Login(LoginArgs),
    #[command(about = tr!("文件夹树"))]
    Tree,
    #[command(about = tr!("列出文件夹中的子文件夹和事项"))]
    Ls(LsArgs),
    #[command(about = tr!("接下来：当前可做的事项"))]
    Next(NextArgs),
    #[command(about = tr!("日程：今天起若干天内每天截止的和时段经过那天的事项，以及已逾期的事项"))]
    Agenda(AgendaArgs),
    #[command(about = tr!("回顾：一段时间里完成的和逾期的事项"))]
    Recap(RecapArgs),
    #[command(about = tr!("事项详情"))]
    Show(ShowArgs),
    #[command(about = tr!("搜索事项（标题、描述和附件的名称）和文件夹（名称和描述）"))]
    Search(SearchArgs),
    #[command(about = tr!("文件夹中的事项和依赖"))]
    Graph(GraphArgs),
    #[command(about = tr!("最近的改动批次，或一个批次的全部改动"))]
    Log(LogArgs),
    #[command(about = tr!("AI 整理的请求：等待、正在整理和失败的"))]
    Jobs,
    #[command(name = "ai-notes", about = tr!("AI 说明：给 AI 整理的长期要求。不指定说明时列出，指定时设置该文件夹的"))]
    AiNotes(AiNotesArgs),
    #[command(about = tr!("用户的设备：手机还是电脑、哪种 App；网页和桌面 App 另显示隐私锁和锁定状态"))]
    Devices,
    #[command(about = tr!("修改一台设备的名称或备注"))]
    Device(DeviceArgs),
    #[command(about = tr!("远程锁定或解锁一台设备"))]
    Lock(LockArgs),
    #[command(about = tr!("插件在哪些设备上启用"))]
    Plugins,
    #[command(about = tr!("插件发布的卡片：插件给人看的现状"))]
    Cards(CardsArgs),
    #[command(about = tr!("设置插件在哪些设备上启用，none 为停用"))]
    Enable(EnableArgs),
    #[command(about = tr!("设置插件能读写哪些文件夹，不给文件夹时为所有事项"))]
    Scope(ScopeArgs),
    #[command(name = "auto-update", about = tr!("设置从 GitHub 安装的插件是否每天自动更新"))]
    AutoUpdate(AutoUpdateArgs),
    #[command(name = "plugin-ai", about = tr!("设置 App 里的 AI 怎么使用有动作的插件：先确认、直接执行或不使用"))]
    PluginAi(PluginAiArgs),
    #[command(about = tr!("从插件包 plugin.zip 或 GitHub 仓库安装插件，或更新已安装的插件"))]
    Install(InstallArgs),
    #[command(about = tr!("将插件退回上一个版本，数据恢复到更新前"))]
    Rollback(RollbackArgs),
    #[command(about = tr!("删除安装的插件"))]
    Uninstall(UninstallArgs),
    #[command(name = "plugin-run", about = tr!("运行插件给 agent 的动作，等它的结果"))]
    PluginRun(PluginRunArgs),
    #[command(about = tr!("AI 整理调用模型的用量：合计和每次调用的 token、用时和速度"))]
    Usage(UsageArgs),
    #[command(about = tr!("跟着账号的设置：不指定选项时列出，指定时修改指定项，各设备随之变化"))]
    Prefs(PrefsArgs),
    #[command(about = tr!("借网盘同步时立即同步"))]
    Sync,
    #[command(about = tr!("添加一个事项"))]
    Add(AddArgs),
    #[command(about = tr!("修改事项"))]
    Edit(EditArgs),
    #[command(about = tr!("改期：一项或几项的截止改到某一天，各自的时刻、时段、提醒和重复不变"))]
    Reschedule(RescheduleArgs),
    #[command(about = tr!("标为完成"))]
    Done(DoneArgs),
    #[command(about = tr!("放弃：不再执行，与完成一样不再阻挡后续；重复的事项整体结束"))]
    Drop(DropArgs),
    #[command(about = tr!("重新打开已完成或放弃的事项"))]
    Reopen(TasksArgs),
    #[command(about = tr!("跳过重复事项的这一次：顺延到下一次，不算完成"))]
    Skip(TasksArgs),
    #[command(about = tr!("稍后提醒：到时候提醒我一次，不改事项的提醒设置"))]
    Snooze(SnoozeArgs),
    #[command(about = tr!("暂停事项（编号），或归档文件夹（路径）：期间不在 next 中，也不提醒"))]
    Pause(PauseArgs),
    #[command(about = tr!("恢复暂停的事项或归档的文件夹：重复的截止已过时从今天接着算"))]
    Resume(ResumeArgs),
    #[command(about = tr!("新建文件夹，缺少的上级一并新建"))]
    Mkdir(MkdirArgs),
    #[command(about = tr!("文件夹或附件改名"))]
    Rename(RenameArgs),
    #[command(about = tr!("移动事项（编号）或文件夹（路径）到另一个文件夹"))]
    Mv(MvArgs),
    #[command(about = tr!("设文件夹的颜色和图标"))]
    Style(StyleArgs),
    #[command(about = tr!("设置文件夹的描述：存放的内容、项目背景等，Markdown，整段替换"))]
    Describe(DescribeArgs),
    #[command(about = tr!("设置文件夹里事项的排序方式；有先后关系的一串照样排在一起"))]
    Sort(SortArgs),
    #[command(about = tr!("我的标签：各有几项待办，颜色、是否在月历上标出和倒数日"))]
    Tags,
    #[command(about = tr!("新建标签（仅指定名称），为标签改名（改为已有的即合并）、设置颜色、月历标记和倒数日，或删除标签"))]
    Tag(TagArgs),
    #[command(about = tr!("复制事项（编号，含附件和它们之间的依赖），或文件夹（路径，连同其中的事项、附件和依赖），副本中的事项均为待办"))]
    Cp(CpArgs),
    #[command(about = tr!("删除事项（编号）或文件夹（路径，连同其中的全部内容）"))]
    Rm(RmArgs),
    #[command(about = tr!("加减依赖"))]
    Dep {
        #[command(subcommand)]
        command: Dep,
    },
    #[command(about = tr!("为事项添加附件，每个文件一个批次"))]
    Attach(AttachArgs),
    #[command(about = tr!("删除附件"))]
    Detach(DetachArgs),
    #[command(about = tr!("文件夹中事项的附件，新添加的在前"))]
    Attachments(AttachmentsArgs),
    #[command(about = tr!("下载附件"))]
    Download(DownloadArgs),
    #[command(about = tr!("将一个文件夹或几个事项导出为 .nexttodo 文件，发给他人导入；均未指定时，将该账号自身的数据下载为备份文件"))]
    Export(ExportArgs),
    #[command(about = tr!("导入他人导出的 .nexttodo 文件，或该账号、本机模式的备份文件；原有的数据不变"))]
    Import(ImportArgs),
    #[command(about = tr!("将日历订阅的内容导出为 .ics 文件，写到标准输出，如 nexttodo ics > nexttodo.ics"))]
    Ics,
    #[command(about = tr!("按计划批量新建文件夹、事项和依赖"), after_help = tr!("计划的格式：

folder: /工作/网站改版   # 放入的文件夹，默认根目录；不存在时一并新建
tasks:
  - ref: design          # 计划内的名称，供 after、before 引用
    title: 出设计稿
    due: 2026-11-20 18:00
    remind: 1h
  - title: 联调
    after: [design, 42]  # 计划中的 ref，或已有事项的编号

每项还可以写 description、start、due_after、repeat、repeat_from、repeat_until、assign、before，写法同 add 的同名选项（--due-after 写作 due_after）；tags 写作 [早上, 电话]，同 add 的 --tag；folder 相对于上面的 folder，以 / 或 @ 开头时是完整路径。"))]
    Apply(ApplyArgs),
    #[command(about = tr!("将自己的文件夹共享给他人，或添加成员、修改成员的权限"))]
    Share(ShareArgs),
    #[command(about = tr!("共享人移除成员，不指定用户名即停止共享；成员不指定用户名即自行退出"))]
    Unshare(UnshareArgs),
    #[command(about = tr!("撤销一个批次"))]
    Undo(UndoArgs),
    #[command(about = tr!("MCP 服务器（stdio），转接到 NEXTTODO_URL 的服务器；本机模式的 App 用它接入 agent"))]
    Mcp,
    #[command(about = tr!("教 agent 使用 NextTodo 的 skill"))]
    Skill {
        #[command(subcommand)]
        command: Skill,
    },
}

#[derive(Args)]
pub struct LoginArgs {
    #[arg(long, help = tr!("服务器地址，如 https://todo.example.com"))]
    pub url: Option<String>,
    #[arg(long, help = tr!("接入码，代替用户名和密码：在 App 的“设置 → agent 接入”中复制接入指令即可获得"))]
    pub code: Option<String>,
    #[arg(long, default_value = tr!("命令行"), help = tr!("令牌名，将显示在改动记录中"))]
    pub name: String,
    #[arg(long, conflicts_with = "code", help = tr!("生成只读令牌"))]
    pub read_only: bool,
}

#[derive(Args, Serialize)]
pub struct LsArgs {
    #[arg(help = tr!("文件夹路径，默认根目录"))]
    pub folder: Option<String>,
    #[arg(long, help = tr!("包括已完成的"))]
    #[serde(skip_serializing_if = "unset")]
    pub all: bool,
    #[arg(long, help = tr!("最多列出多少项，默认 50，最多 500"))]
    pub limit: Option<u32>,
}

/// Which tasks `next`, `agenda` and `recap` list.
#[derive(Args, Serialize)]
pub struct FilterArgs {
    #[arg(long, value_name = tr!("名字"), help = tr!("按保存的筛选列出，名字见 prefs；不能与其他筛选条件一起使用"))]
    pub filter: Option<String>,
    #[arg(long = "folder", num_args = 1.., value_name = tr!("路径"), help = tr!("仅列出这些文件夹（含子文件夹）中的事项"))]
    pub folders: Option<Vec<String>>,
    #[arg(long, help = tr!("不含子文件夹：仅列出直接放在 --folder 中的事项，未指定时为根目录中的"))]
    #[serde(skip_serializing_if = "unset")]
    pub direct: bool,
    #[arg(long, help = tr!("仅列出标了星的事项"))]
    #[serde(skip_serializing_if = "unset")]
    pub starred: bool,
    #[arg(long = "tag", num_args = 1.., value_name = tr!("标签"), help = tr!("仅列出带其中任一标签的事项"))]
    #[serde(skip_serializing_if = "unset")]
    pub tags: Vec<String>,
    #[arg(
        long = "except-folder",
        num_args = 1..,
        value_name = tr!("路径"),
        help = tr!("不列出这些文件夹（含子文件夹）中的事项；事项按离它最近的、--folder 或 --except-folder 里的文件夹算")
    )]
    #[serde(skip_serializing_if = "unset")]
    pub except_folders: Vec<String>,
    #[arg(long = "except-tag", num_args = 1.., value_name = tr!("标签"), help = tr!("不列出带其中任一标签的事项"))]
    #[serde(skip_serializing_if = "unset")]
    pub except_tags: Vec<String>,
    #[arg(long, requires = "tags", help = tr!("须带 --tag 中的全部标签，而不是任一个"))]
    #[serde(skip_serializing_if = "unset")]
    pub every_tag: bool,
    #[arg(long, value_name = tr!("用户名"), help = tr!("按负责人，仅共享的文件夹里的事项有：me 为我负责的，nobody 为无人负责的"))]
    pub assignee: Option<String>,
    #[arg(long, value_name = tr!("天数"), help = tr!("仅列出这么多天没有改动过的事项"))]
    pub idle: Option<u16>,
}

#[derive(Args, Serialize)]
pub struct NextArgs {
    #[command(flatten)]
    #[serde(flatten)]
    pub filter: FilterArgs,
    #[arg(long, value_name = tr!("天数"), help = tr!("仅列出截止时间（自身的，或更早的后续事项的截止或时段的开始）在今天起若干天内的，含已逾期；0 为今天"))]
    pub within: Option<u32>,
    #[arg(
        long,
        value_parser = ["today", "tomorrow", "week", "none"],
        conflicts_with = "within",
        help = tr!("按同样的截止仅列出：today 已逾期和今天的，tomorrow 仅明天的，week 已逾期、今天和 7 天内的，none 没有截止的")
    )]
    pub due: Option<String>,
    #[arg(long, help = tr!("与 --within 或 --due 一起用：没有截止的也列出"))]
    #[serde(skip_serializing_if = "unset")]
    pub undated: bool,
    #[arg(long, help = tr!("另外列出符合条件、还不能做的（等前置完成或未到可做时间）"))]
    #[serde(skip_serializing_if = "unset")]
    pub waiting: bool,
    #[arg(long, help = tr!("最多列出多少项，默认 50，最多 500"))]
    pub limit: Option<u32>,
    #[arg(long = "plugin", num_args = 1.., value_name = "ID", help = tr!("同时给出这些插件放在标题后面的小标签（--json 时）"))]
    #[serde(skip_serializing_if = "unset")]
    pub plugins: Vec<String>,
    #[arg(
        long,
        num_args = 2,
        value_names = [tr!("插件 ID"), tr!("名字")],
        help = tr!("列出插件的一张卡片带的事项，按插件给的先后，还不能做的也列出；名字见 cards --json，不能与筛选条件一起使用")
    )]
    #[serde(serialize_with = "card")]
    pub card: Option<Vec<String>>,
}

/// A card by its plugin and its name, as the tools take it.
fn card<S: Serializer>(card: &Option<Vec<String>>, s: S) -> Result<S::Ok, S::Error> {
    card.as_ref().map(|of| json!({ "plugin": of[0], "name": of[1] })).serialize(s)
}

#[derive(Args, Serialize)]
pub struct AgendaArgs {
    #[arg(long, value_name = tr!("日期"), help = tr!("起始日期，如 2026-11-01，默认今天；可早于今天"))]
    pub from: Option<String>,
    #[arg(long, help = tr!("列出天数，默认 7，最多 140"))]
    pub days: Option<u32>,
    #[arg(long, help = tr!("每天另外列出截止在当天、已完成或已放弃的"))]
    #[serde(skip_serializing_if = "unset")]
    pub done: bool,
    #[command(flatten)]
    #[serde(flatten)]
    pub filter: FilterArgs,
    #[arg(long = "plugin", num_args = 1.., value_name = "ID", help = tr!("同时给出这些插件放在标题后面的小标签和日历上的标记（--json 时）"))]
    #[serde(skip_serializing_if = "unset")]
    pub plugins: Vec<String>,
}

#[derive(Args, Serialize)]
pub struct RecapArgs {
    #[arg(long, value_name = tr!("日期"), help = tr!("起始日期，如 2026-11-01，默认本周的第一天"))]
    pub from: Option<String>,
    #[arg(long, value_name = tr!("日期"), help = tr!("结束日期，含当天，默认今天，加 --todo 时默认那一周的最后一天"))]
    pub to: Option<String>,
    #[arg(long, help = tr!("另外列出这段时间里还没完成、也没逾期的；日期可以在今天以后，如下周的计划"))]
    #[serde(skip_serializing_if = "unset")]
    pub todo: bool,
    #[arg(long, help = tr!("同时列出每项的描述"))]
    #[serde(skip_serializing_if = "unset")]
    pub descriptions: bool,
    #[command(flatten)]
    #[serde(flatten)]
    pub filter: FilterArgs,
}

#[derive(Args, Serialize)]
pub struct ShowArgs {
    #[arg(value_parser = task, help = task_help())]
    pub task: String,
}

#[derive(Args)]
pub struct SearchArgs {
    #[arg(required = true, help = tr!("关键词；按标签找写 \"#标签名\"，如 \"#早上\""))]
    pub query: Vec<String>,
    #[arg(long, help = tr!("最多列出多少项，默认 50，最多 500"))]
    pub limit: Option<u32>,
}

#[derive(Args, Serialize)]
pub struct GraphArgs {
    #[arg(help = tr!("文件夹路径，默认全部"))]
    pub folder: Option<String>,
    #[arg(long, help = tr!("包括已完成的"))]
    #[serde(skip_serializing_if = "unset")]
    pub all: bool,
    #[arg(long, help = tr!("输出 Mermaid 流程图"))]
    #[serde(skip_serializing_if = "unset")]
    pub mermaid: bool,
}

#[derive(Args, Serialize)]
pub struct LogArgs {
    #[arg(help = tr!("仅查看该批次，每类变化列出全部事项"))]
    pub batch: Option<i64>,
    #[arg(short = 'n', default_value_t = 10, help = tr!("条数，最多 100"))]
    pub limit: u32,
    #[arg(long, help = tr!("仅列出该批次之前的，用于向前翻页"))]
    pub before: Option<i64>,
    #[arg(long, help = tr!("仅列出删除了事项、文件夹或附件的批次"))]
    #[serde(skip_serializing_if = "unset")]
    pub deleted: bool,
    #[arg(short, long, value_name = tr!("关键词"), help = tr!("仅列出改动的事项、文件夹或附件符合关键词的批次，写法同 search"))]
    pub query: Option<String>,
    #[arg(long, value_name = "ID", help = tr!("仅列出该插件做的改动"))]
    pub plugin: Option<String>,
}

#[derive(Args, Serialize)]
pub struct UsageArgs {
    #[arg(long, help = tr!("列出最近天数，默认 30，最多 90"))]
    pub days: Option<u32>,
    #[arg(long, value_parser = ["organize", "tidy", "test", "plugin"], help = tr!("仅列出该类调用：organize 是 AI 添加，tidy 是 AI 整理事项，test 是测试配置，plugin 是插件调用的"))]
    pub kind: Option<String>,
    #[arg(long, value_name = "ID", help = tr!("仅列出该插件的调用"))]
    pub plugin: Option<String>,
    #[arg(long, help = tr!("仅列出该模型的调用"))]
    pub model: Option<String>,
    #[arg(long, value_name = "ID", help = tr!("仅列出这条之前的，用于向后翻页"))]
    pub before: Option<i64>,
}

#[derive(Args, Serialize)]
pub struct PrefsArgs {
    #[arg(long, num_args = 1.., value_name = tr!("提醒"), conflicts_with = "no_remind_timed", help = tr!("有具体时间的事项默认带的提醒，如 30m 0 \"start 0\""))]
    pub remind_timed: Option<Vec<String>>,
    #[arg(long, help = tr!("有具体时间的事项默认不带提醒"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_remind_timed: bool,
    #[arg(long, num_args = 1.., value_name = tr!("提醒"), conflicts_with = "no_remind_dated", help = tr!("仅有日期的事项默认带的提醒，如 09:00 \"1d 20:00\" \"start 1d 20:00\""))]
    pub remind_dated: Option<Vec<String>>,
    #[arg(long, help = tr!("仅有日期的事项默认不带提醒"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_remind_dated: bool,
    #[arg(long, conflicts_with = "no_language", help = tr!("界面的语言，如 zh（{{zh}}）、en（{{en}}）", zh = "简体中文", en = "English"))]
    pub language: Option<String>,
    #[arg(long, help = tr!("语言改回跟随系统"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_language: bool,
    #[arg(long, value_parser = ["monday", "sunday"], help = tr!("日历中一周从周一还是周日开始"))]
    pub week_start: Option<String>,
    #[arg(long, value_name = tr!("几点-几点"), conflicts_with = "no_time_grid_hours", help = tr!("日历的时间轴显示从几点到几点，如 8-22，其余的钟点收起"))]
    pub time_grid_hours: Option<String>,
    #[arg(long, help = tr!("时间轴改回显示全天"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_time_grid_hours: bool,
    #[arg(long, value_name = tr!("时区名"), conflicts_with = "no_time_zone", help = tr!("固定的时区，如 Asia/Shanghai：今天、逾期、提醒和所有时间在每台设备上都按它算"))]
    pub time_zone: Option<String>,
    #[arg(long, help = tr!("时区改回跟随设备"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_time_zone: bool,
    #[arg(long, value_name = tr!("地区代码"), help = tr!("节假日插件标注哪个地区的节假日，如 CN（中国大陆，默认）、HK、US，列表见 agent 文档"))]
    pub holiday_region: Option<String>,
    #[arg(long, value_name = "true|false", help = tr!("倒数日插件启用时，所有事项的截止均显示为剩余天数"))]
    pub countdown_all: Option<bool>,
    #[arg(long, value_name = "0–20", help = tr!("文件夹中最近完成的几项保留在原处"))]
    pub keep_done: Option<u8>,
    #[arg(long, value_name = "7|30|90|180|365", help = tr!("改动记录保留几天（默认 90）；更早的改动不能再撤销，删掉的也找不回来"))]
    pub log_days: Option<u16>,
    #[arg(long, value_parser = ["none", "folders", "all"], help = tr!("有先后关系的一串事项全部结束前，已完成的在哪里保留在原处：不保留 none、文件夹中 folders（默认）、文件夹和“接下来”中 all"))]
    pub keep_chains: Option<String>,
    #[arg(long, value_name = "true|false", help = tr!("重复事项当天做过后，下一次等到第二天再列入“接下来”；默认做完立即列出"))]
    pub rest_repeats: Option<bool>,
    #[arg(long, value_name = tr!("路径"), conflicts_with = "no_add_to", help = tr!("快速添加固定放入的文件夹，/ 表示根目录"))]
    pub add_to: Option<String>,
    #[arg(long, help = tr!("快速添加改回用上次选的文件夹"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_add_to: bool,
    #[arg(long, value_parser = ["top", "bottom"], help = tr!("新建事项未指定位置时排在文件夹的最前 top（默认）还是最后 bottom"))]
    pub new_tasks: Option<String>,
    #[arg(
        long,
        num_args = 1..,
        value_name = tr!("路径"),
        conflicts_with = "no_hidden_from_next",
        help = tr!("不在“接下来”中显示的文件夹，连同子文件夹，整组替换原有的")
    )]
    pub hidden_from_next: Option<Vec<String>>,
    #[arg(long, help = tr!("所有文件夹均在“接下来”中显示"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_hidden_from_next: bool,
    #[arg(
        long,
        num_args = 1..,
        value_name = tr!("路径"),
        conflicts_with = "no_calendar_only_mine",
        help = tr!("日历和 agenda 中仅列出我的事项的共享文件夹，整组替换原有的")
    )]
    pub calendar_only_mine: Option<Vec<String>>,
    #[arg(long, help = tr!("日历和 agenda 中列出每个共享文件夹中他人的事项"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_calendar_only_mine: bool,
    #[arg(
        long,
        num_args = 0..,
        value_name = tr!("名字=内容"),
        conflicts_with = "no_tidy_prompts",
        help = tr!("“AI 整理事项”的快捷指令，整组替换原有的，如 \"整理=把标题改清楚\"；不带值即全部清除")
    )]
    #[serde(skip)]
    pub tidy_prompts: Option<Vec<String>>,
    #[arg(long, help = tr!("快捷指令改回自带的“整理标题和描述”"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_tidy_prompts: bool,
    #[arg(
        long,
        num_args = 0..,
        value_name = tr!("名字=条件"),
        conflicts_with = "no_filters",
        help = tr!("保存的筛选，整组替换原有的：条件是文件夹路径和标签，用逗号隔开，如 \"工作早上=/工作,#早上\"，只看标星的写 ⭐（标签 ⭐ 写作 #⭐），排除的前面加 -，如 \"不含天气=-/天气\"，截止写 due:today（或 tomorrow、week、none），不含子文件夹写 direct，显示为页面写 page，如 \"收集箱=/,direct,page\"；还可以写 state:ready 或 state:waiting（只看可做的、等待中的，仅用于页面）、every_tag（标签全部都带）、assignee:me（或 nobody、用户名）、idle:30（30 天没有改动过）；不带值即全部清除")
    )]
    #[serde(skip)]
    pub filters: Option<Vec<String>>,
    #[arg(long, help = tr!("删除所有保存的筛选"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_filters: bool,
    #[arg(long, value_parser = ["keep", "drop", "auto"], help = tr!("AI 整理时模型识别过的图片在整理后是否保留：keep 保留，drop 删除，auto 由模型判断（默认）"))]
    pub ai_pictures: Option<String>,
}

#[derive(Args, Serialize)]
pub struct AddArgs {
    pub title: String,
    #[arg(long, help = tr!("文件夹路径，不存在时一并新建"))]
    pub folder: Option<String>,
    #[arg(short, long, allow_hyphen_values = true, help = tr!("描述，Markdown"))]
    pub description: Option<String>,
    #[arg(
        long,
        help = tr!("可做时间（不是时段的开始）：2026-11-14 或 \"2026-11-14 09:30\"，农历写作 {{lunar}}、\"{{lunar_time}}\"（今天起最近的那天），没到时事项处于等待", lunar = LUNAR, lunar_time = LUNAR_TIME)
    )]
    pub start: Option<String>,
    #[arg(
        long,
        conflicts_with = "due_after",
        help = tr!("截止时间：2026-11-20 或 \"2026-11-20 18:00\"；占一段时间的写成时段，开始和截止用 - 隔开：\"2026-12-21 14:00-15:00\"、\"2026-12-21 22:00 - 2026-12-22 02:00\"、\"2026-12-01 - 2026-12-15\"；农历写作 {{lunar}}、\"{{lunar_time}}\"（今天起最近的那天）；配合 1lm:1,15 这类重复时，从所写月份起、不早于可做时间，取这几天中最早的一天，如需指定第一次，请写公历日期", lunar = LUNAR, lunar_time = LUNAR_TIME)
    )]
    pub due: Option<String>,
    #[arg(
        long,
        value_name = tr!("天数"),
        help = tr!("代替 --due：前置（--after）全部完成后多久内截止，30d、2w 或 \"3d 18:00\"，从前置全部完成之日起算，0d 表示当天；无前置时从今天起算")
    )]
    pub due_after: Option<String>,
    #[arg(long, num_args = 1.., value_name = tr!("提醒"), help = tr!("提醒，可指定多个：提前时长 30m、2h、1d、1w 或分钟数（0 表示截止时），或截止当天的时间 09:00、提前几天的时间 \"1d 20:00\"；按时段的开始计算的在前面加 from，如 \"from 15m\"，按可做时间计算的在前面加 start，如 \"start 30m\"；在某一时刻提醒一次的写 \"2026-12-15 10:00\""))]
    #[serde(skip_serializing_if = "unset")]
    pub remind: Vec<String>,
    #[arg(
        long,
        value_name = tr!("间隔"),
        help = tr!("重复：1d 每天、2w 每两周、3m 每三个月、1y 每年，4h 每 4 小时、90min 每 90 分钟（至少 10 分钟，从完成那时算起，没写几点的第一次是现在起隔一次），1w:1,2,3,4,5 每周一到周五、1w:1,3,5 每周一三五，2w:1,3/2,4 本周一三、下周二四（每 2–4 周、每一周不同的用 / 隔开），按周的加 -holidays 按调休（放假当周末、补班当工作日），workdays 每个法定工作日（1w:1,2,3,4,5-holidays），sixdays 单休、restdays 休息日、bigweek 或 smallweek 大小周（本周是大周或小周），2on2off 做二休二、4d:1,3 每 4 天的第 1、3 天（轮班，从截止那天算，@日期 另定一轮的第一天），1m:1,15 每月 1 号和 15 号、1m:31 每月最后一天，1m:-1fr 每月最后一个周五、1m:1tu,3tu 每月第一、三个周二（1–4 或最后一个 -1，周几 mo tu we th fr sa su）；按农历的在单位前加 l，可在冒号后写日期（1–30，初一到三十），不写的按截止日期的农历日期：1ly 每年农历的这一天、1lm:1,15 农历每月初一和十五；每几小时、几分钟以外的须有截止时间")
    )]
    pub repeat: Option<String>,
    #[arg(long, requires = "repeat", value_parser = ["due", "done"], help = tr!("下一次从哪天算：due 按截止日期（默认），done 从完成那天；每几小时、几分钟的总是从完成那时算，不用写"))]
    pub repeat_from: Option<String>,
    #[arg(
        long,
        requires = "repeat",
        value_name = tr!("日期"),
        help = tr!("重复截止日期（YYYY-MM-DD，含当天），不指定则永不结束；完成最后一次后，事项即完成")
    )]
    pub repeat_until: Option<String>,
    #[arg(long, num_args = 1.., value_name = tr!("用户名"), help = tr!("负责人：共享文件夹中的共享人或可编辑的成员"))]
    #[serde(skip_serializing_if = "unset")]
    pub assign: Vec<String>,
    #[arg(long = "tag", num_args = 1.., value_name = tr!("标签"), help = tr!("标签，如 早上 电话"))]
    #[serde(skip_serializing_if = "unset")]
    pub tags: Vec<String>,
    #[arg(long, help = tr!("标星"))]
    #[serde(rename = "starred", skip_serializing_if = "unset")]
    pub star: bool,
    #[arg(long, num_args = 1.., value_parser = task, help = tr!("前置事项的编号"))]
    #[serde(skip_serializing_if = "unset")]
    pub after: Vec<String>,
    #[arg(long, num_args = 1.., value_parser = task, help = tr!("后续事项的编号"))]
    #[serde(skip_serializing_if = "unset")]
    pub before: Vec<String>,
}

#[derive(Args, Serialize)]
pub struct EditArgs {
    #[arg(required = true, value_parser = task, help = tr!("事项编号：12 或 #12；他人共享的文件夹中的写作 @alice#42。几项一起改时，只能改标签、负责人、标星、可做时间和提醒"))]
    #[serde(skip)]
    pub tasks: Vec<String>,
    #[arg(long)]
    pub title: Option<String>,
    #[arg(short, long, allow_hyphen_values = true, help = tr!("描述，整段替换"))]
    pub description: Option<String>,
    #[arg(
        long,
        num_args = 2,
        allow_hyphen_values = true,
        value_names = [tr!("原文"), tr!("新文")],
        conflicts_with = "description",
        help = tr!("将描述中恰好出现一次的原文替换为新文，可指定多次")
    )]
    #[serde(skip_serializing_if = "unset", serialize_with = "replacements")]
    pub replace: Vec<String>,
    #[arg(long, allow_hyphen_values = true, conflicts_with = "description", help = tr!("在描述末尾另起一行追加"))]
    pub append: Option<String>,
    #[arg(
        long,
        conflicts_with = "no_start",
        help = tr!("可做时间（不是时段的开始）：2026-11-14 或 \"2026-11-14 09:30\"，农历写作 {{lunar}}、\"{{lunar_time}}\"（今天起最近的那天）；仅写日期时移除原有的时间", lunar = LUNAR, lunar_time = LUNAR_TIME)
    )]
    pub start: Option<String>,
    #[arg(long, help = tr!("清除可做时间"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_start: bool,
    #[arg(long, conflicts_with_all = ["no_due", "due_after"], help = tr!("截止时间，整个替换：2026-11-20 或 \"2026-11-20 18:00\"；占一段时间的写成时段，开始和截止用 - 隔开：\"2026-12-21 14:00-15:00\"、\"2026-12-21 22:00 - 2026-12-22 02:00\"、\"2026-12-01 - 2026-12-15\"；只写一个时刻的去掉原来的时段；农历写作 {{lunar}}、\"{{lunar_time}}\"（今天起最近的那天）；配合 1lm:1,15 这类重复时，从所写月份起、不早于可做时间，取这几天中最早的一天，如需指定第一次，请写公历日期", lunar = LUNAR, lunar_time = LUNAR_TIME))]
    pub due: Option<String>,
    #[arg(
        long,
        value_name = tr!("天数"),
        conflicts_with = "no_due",
        help = tr!("代替 --due：前置全部完成后多久内截止，30d、2w 或 \"3d 18:00\"，从前置全部完成之日起算，0d 表示当天；前置已全部完成或无前置的，从今天起算")
    )]
    pub due_after: Option<String>,
    #[arg(long, help = tr!("清除截止时间，包括前置完成后几天内的截止"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_due: bool,
    #[arg(long, num_args = 1.., value_name = tr!("提醒"), conflicts_with = "no_remind", help = tr!("提醒，可指定多个：提前时长 30m、2h、1d、1w 或分钟数（0 表示截止时），或截止当天的时间 09:00、提前几天的时间 \"1d 20:00\"；按时段的开始计算的在前面加 from，如 \"from 15m\"，按可做时间计算的在前面加 start，如 \"start 30m\"；在某一时刻提醒一次的写 \"2026-12-15 10:00\"，整体替换原有的"))]
    #[serde(skip_serializing_if = "unset")]
    pub remind: Vec<String>,
    #[arg(long, help = tr!("清除提醒"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_remind: bool,
    #[arg(
        long,
        value_name = tr!("间隔"),
        conflicts_with = "no_repeat",
        help = tr!("重复：1d 每天、2w 每两周、3m 每三个月、1y 每年，4h 每 4 小时、90min 每 90 分钟（至少 10 分钟，从完成那时算起，没写几点的第一次是现在起隔一次），1w:1,2,3,4,5 每周一到周五、1w:1,3,5 每周一三五，2w:1,3/2,4 本周一三、下周二四（每 2–4 周、每一周不同的用 / 隔开），按周的加 -holidays 按调休（放假当周末、补班当工作日），workdays 每个法定工作日（1w:1,2,3,4,5-holidays），sixdays 单休、restdays 休息日、bigweek 或 smallweek 大小周（本周是大周或小周），2on2off 做二休二、4d:1,3 每 4 天的第 1、3 天（轮班，从截止那天算，@日期 另定一轮的第一天），1m:1,15 每月 1 号和 15 号、1m:31 每月最后一天，1m:-1fr 每月最后一个周五、1m:1tu,3tu 每月第一、三个周二（1–4 或最后一个 -1，周几 mo tu we th fr sa su）；按农历的在单位前加 l，不写日期的按截止日期的农历日期，1ly 每年农历的这一天、1lm:1,15 农历每月初一和十五")
    )]
    pub repeat: Option<String>,
    #[arg(long, requires = "repeat", value_parser = ["due", "done"], help = tr!("下一次从哪天算：due 按截止日期（默认），done 从完成那天；每几小时、几分钟的总是从完成那时算，不用写"))]
    pub repeat_from: Option<String>,
    #[arg(
        long,
        requires = "repeat",
        value_name = tr!("日期"),
        help = tr!("重复截止日期（YYYY-MM-DD，含当天），不指定则永不结束；完成最后一次后，事项即完成")
    )]
    pub repeat_until: Option<String>,
    #[arg(long, help = tr!("不再重复"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_repeat: bool,
    #[arg(long, requires = "due", help = tr!("修改重复事项的截止日期时仅修改本次，下一次仍按原来的日期计算"))]
    #[serde(skip_serializing_if = "unset")]
    pub this_time: bool,
    #[arg(long, num_args = 1.., value_name = tr!("用户名"), help = tr!("添加负责人"))]
    #[serde(skip_serializing_if = "unset")]
    pub assign: Vec<String>,
    #[arg(long, num_args = 1.., value_name = tr!("用户名"), help = tr!("移除负责人"))]
    #[serde(skip_serializing_if = "unset")]
    pub unassign: Vec<String>,
    #[arg(long, num_args = 1.., value_name = tr!("标签"), help = tr!("添加标签"))]
    #[serde(skip_serializing_if = "unset")]
    pub tag: Vec<String>,
    #[arg(long, num_args = 1.., value_name = tr!("标签"), help = tr!("移除标签"))]
    #[serde(skip_serializing_if = "unset")]
    pub untag: Vec<String>,
    #[arg(long, conflicts_with = "unstar", help = tr!("标星"))]
    #[serde(rename = "starred", skip_serializing_if = "unset")]
    pub star: bool,
    #[arg(long, help = tr!("取消标星"))]
    #[serde(skip)]
    pub unstar: bool,
    #[arg(long, num_args = 1..=2, value_name = tr!("时间"), help = tr!("修改完成时间：YYYY-MM-DD 或 YYYY-MM-DD HH:MM"))]
    #[serde(skip_serializing_if = "unset", serialize_with = "spaced")]
    pub done_at: Vec<String>,
    #[arg(long, requires = "done_at", value_name = tr!("日期"), help = tr!("要修改的那条完成记录：那一次的截止日期，如 2026-12-19；不写时，还在重复的是最晚完成的那条"))]
    pub record: Option<String>,
}

#[derive(Args, Serialize)]
pub struct DoneArgs {
    #[arg(required = true, value_parser = task, help = task_help())]
    pub tasks: Vec<String>,
    #[arg(long, help = tr!("重复的事项结束重复、直接完成，如读完一本书时"))]
    #[serde(skip_serializing_if = "unset")]
    pub end_repeat: bool,
    #[arg(long, num_args = 1..=2, value_name = tr!("时间"), help = tr!("补记完成：YYYY-MM-DD 或 YYYY-MM-DD HH:MM"))]
    #[serde(skip_serializing_if = "unset", serialize_with = "spaced")]
    pub at: Vec<String>,
}

#[derive(Args, Serialize)]
pub struct SnoozeArgs {
    #[arg(value_parser = task, help = task_help())]
    pub task: String,
    #[arg(required_unless_present = "no_until", conflicts_with = "no_until", help = tr!("什么时候再提醒：多久以后，如 30m、2h、1d；或日期和时间，如 \"2026-12-15 10:00\""))]
    pub until: Option<String>,
    #[arg(long = "off", help = tr!("取消还没到的那次"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_until: bool,
}

#[derive(Args, Serialize)]
pub struct DropArgs {
    #[arg(required = true, value_parser = task, help = task_help())]
    pub tasks: Vec<String>,
    #[arg(long, help = tr!("连同尚未结束的后续（含后续的后续）一并放弃"))]
    #[serde(skip_serializing_if = "unset")]
    pub with_after: bool,
}

#[derive(Args, Serialize)]
pub struct RescheduleArgs {
    #[arg(required = true, value_parser = task, help = task_help())]
    pub tasks: Vec<String>,
    #[arg(long, value_name = tr!("日期"), help = tr!("改到哪天，如 2026-12-30"))]
    pub to: String,
    #[arg(long, help = tr!("改完晚于后续的截止时，将后续（含后续的后续）一并顺延，间隔不变"))]
    #[serde(skip_serializing_if = "unset")]
    pub with_after: bool,
}

#[derive(Args, Serialize)]
pub struct TasksArgs {
    #[arg(required = true, value_parser = task, help = task_help())]
    pub tasks: Vec<String>,
}

#[derive(Args, Serialize)]
pub struct PauseArgs {
    #[arg(required = true, help = tr!("要暂停的事项和要归档的文件夹"))]
    #[serde(skip)]
    pub items: Vec<String>,
    #[arg(long, allow_hyphen_values = true, conflicts_with = "no_note", help = tr!("在等什么，如“等房东回复”；已暂停的也可再改"))]
    pub note: Option<String>,
    #[arg(long, help = tr!("清除在等什么"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_note: bool,
}

#[derive(Args)]
pub struct ResumeArgs {
    #[arg(required = true, help = tr!("要恢复的事项和文件夹"))]
    pub items: Vec<String>,
}

#[derive(Args, Serialize)]
pub struct MkdirArgs {
    pub path: String,
    #[arg(short, long, allow_hyphen_values = true, help = tr!("最后一层文件夹的描述，Markdown"))]
    pub description: Option<String>,
}

#[derive(Args)]
pub struct DescribeArgs {
    pub folder: String,
    #[arg(required_unless_present = "clear", allow_hyphen_values = true, help = tr!("描述，Markdown"))]
    pub description: Option<String>,
    #[arg(long, conflicts_with = "description", help = tr!("清除描述"))]
    pub clear: bool,
}

#[derive(Args)]
pub struct AiNotesArgs {
    #[arg(help = tr!("文件夹路径：仅指定它时，列出适用于它的说明；/ 的说明适用于所有文件夹"))]
    pub folder: Option<String>,
    #[arg(allow_hyphen_values = true, help = tr!("新的说明，最多 2000 字，整段替换"))]
    pub text: Option<String>,
    #[arg(long, requires = "folder", conflicts_with = "text", help = tr!("清除该文件夹的说明"))]
    pub clear: bool,
}

#[derive(Args, Serialize)]
pub struct SortArgs {
    #[arg(help = tr!("文件夹路径，/ 即根目录"))]
    pub folder: String,
    #[arg(value_parser = ["manual", "due", "start", "created"], help = tr!("manual 自定义（手动顺序），due 按截止，start 按可做时间，created 按创建时间（新的在前）"))]
    pub by: String,
}

#[derive(Args)]
pub struct RenameArgs {
    #[arg(value_name = tr!("文件夹或附件 ID"), help = tr!("文件夹路径，/ 是根目录（只改界面上显示的名字，空的改回默认）；带 --attachment 时是附件 ID"))]
    pub target: String,
    pub name: String,
    #[arg(long, help = tr!("为附件改名"))]
    pub attachment: bool,
}

#[derive(Args)]
pub struct MvArgs {
    #[arg(required = true, num_args = 2.., help = tr!("要移动的事项和文件夹，最后一个是目标文件夹"))]
    pub items: Vec<String>,
}

#[derive(Args, Serialize)]
pub struct TagArgs {
    #[arg(help = tr!("标签，如 早上"))]
    pub name: String,
    #[arg(long, value_name = tr!("新名字"), help = tr!("改名，我可编辑的事项均随之修改；改为已有的标签即合并"))]
    pub rename: Option<String>,
    #[arg(long, value_name = tr!("分组"), conflicts_with_all = ["no_group", "before"], help = tr!("移入该分组，排在该组最后"))]
    pub group: Option<String>,
    #[arg(long, conflicts_with = "before", help = tr!("移到未分组"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_group: bool,
    #[arg(long, value_name = tr!("标签"), help = tr!("排到该标签前面，并移入其分组"))]
    pub before: Option<String>,
    #[arg(long, conflicts_with = "no_color", help = tr!("颜色，取值同 style 的 --color"))]
    pub color: Option<String>,
    #[arg(long, help = tr!("改回默认的颜色"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_color: bool,
    #[arg(long, value_name = "true|false", help = tr!("在月历上标出：带该标签的事项截止当天，日期下方显示标签名（纪念日、生日）"))]
    pub mark: Option<bool>,
    #[arg(long, value_name = "true|false", help = tr!("倒数日：带这个标签的事项截止显示剩余天数"))]
    pub countdown: Option<bool>,
    #[arg(long, conflicts_with_all = ["rename", "group", "no_group", "before", "color", "no_color", "mark", "countdown"], help = tr!("从我可编辑的事项中移除该标签，可撤销"))]
    #[serde(skip_serializing_if = "unset")]
    pub delete: bool,
}

#[derive(Args, Serialize)]
pub struct StyleArgs {
    #[arg(help = tr!("文件夹路径，/ 是根目录（颜色只用在它的图标上）"))]
    pub folder: String,
    #[arg(
        long,
        conflicts_with = "no_color",
        help = tr!("预设的 red、orange、amber、yellow、lime、green、teal、cyan、blue、indigo、purple、pink、brown、gray，或自定义的 #rrggbb")
    )]
    pub color: Option<String>,
    #[arg(long, help = tr!("改回默认的颜色"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_color: bool,
    #[arg(long, conflicts_with = "no_icon", help = tr!("图标的名字，见 docs/data-model.md 的 folders，如 briefcase、book、house"))]
    pub icon: Option<String>,
    #[arg(long, help = tr!("改回默认的图标"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_icon: bool,
}

#[derive(Args)]
pub struct CpArgs {
    #[arg(required = true, help = tr!("要复制的几个事项，或一个文件夹；最后可以再写副本放入的文件夹，排在其中最后，默认事项放在原文件夹，文件夹与原文件夹同级"))]
    pub items: Vec<String>,
    #[arg(long, help = tr!("文件夹副本的名字，默认用原名，同一层已有时叫“原名 副本”"))]
    pub name: Option<String>,
}

#[derive(Args)]
pub struct RmArgs {
    #[arg(required = true)]
    pub items: Vec<String>,
}

#[derive(Args)]
pub struct AttachArgs {
    #[arg(value_parser = task, help = task_help())]
    pub task: String,
    #[arg(required = true, value_name = tr!("文件"))]
    pub files: Vec<PathBuf>,
    #[arg(long, help = tr!("附件的名称，默认为文件名；只能与单个文件一起指定"))]
    pub name: Option<String>,
}

#[derive(Args, Serialize)]
pub struct DetachArgs {
    #[arg(required = true, value_name = tr!("附件 ID"))]
    pub attachments: Vec<String>,
}

#[derive(Args, Serialize)]
pub struct AttachmentsArgs {
    #[arg(help = tr!("文件夹路径，含子文件夹，默认全部"))]
    pub folder: Option<String>,
    #[arg(long, value_name = tr!("关键词"), help = tr!("仅列出名称中包含该文字的"))]
    pub name: Option<String>,
    #[arg(long, help = tr!("最多列出多少项，默认 50，最多 500"))]
    pub limit: Option<u32>,
}

#[derive(Args)]
pub struct DownloadArgs {
    #[arg(value_name = tr!("附件 ID"))]
    pub id: String,
    #[arg(short, long, help = tr!("保存到的文件或目录，默认为当前目录，使用附件的名称"))]
    pub output: Option<PathBuf>,
}

#[derive(Args)]
pub struct ExportArgs {
    #[arg(value_name = tr!("文件"), help = tr!("保存到的文件，默认为当前目录下的 <名称>.nexttodo，备份为 NextTodo-<用户名>-<日期>.tar"))]
    pub file: Option<PathBuf>,
    #[arg(long, value_name = tr!("路径"), help = tr!("导出的文件夹，连同子文件夹、事项、附件和其中的先后关系"))]
    pub folder: Option<String>,
    #[arg(long = "task", num_args = 1.., value_parser = task, requires = "name", conflicts_with = "folder", help = tr!("导出的事项的编号，连同附件和它们之间的先后关系"))]
    pub tasks: Vec<String>,
    #[arg(long, value_name = tr!("名称"), help = tr!("导入后文件夹的名称：与 --folder 一起时默认为原名，与 --task 一起时须指定"))]
    pub name: Option<String>,
    #[arg(long, help = tr!("保留完成、放弃和暂停的状态；默认均恢复为待办"))]
    pub keep_done: bool,
}

#[derive(Args)]
pub struct ImportArgs {
    #[arg(value_name = tr!("文件"))]
    pub file: PathBuf,
}

#[derive(Args)]
pub struct ApplyArgs {
    #[arg(help = tr!("YAML 计划文件，- 表示从标准输入读"))]
    pub file: PathBuf,
    #[arg(long, help = tr!("仅预览，不保存"))]
    pub dry_run: bool,
}

#[derive(Args, Serialize)]
pub struct ShareArgs {
    pub folder: String,
    #[arg(required = true, value_name = tr!("用户名"))]
    pub users: Vec<String>,
    #[arg(long, help = tr!("只能查看，不能修改；已是成员的改为该权限"))]
    #[serde(skip_serializing_if = "unset")]
    pub view: bool,
}

#[derive(Args, Serialize)]
pub struct UnshareArgs {
    pub folder: String,
    #[arg(value_name = tr!("用户名"))]
    #[serde(skip_serializing_if = "unset")]
    pub users: Vec<String>,
}

#[derive(Args, Serialize)]
pub struct CardsArgs {
    #[arg(long = "plugin", num_args = 1.., value_name = "ID", help = tr!("仅列出这些插件的卡片，插件的 ID 见 nexttodo plugins"))]
    #[serde(skip_serializing_if = "unset")]
    pub plugins: Vec<String>,
    #[arg(long, help = tr!("数据里带上插件自己画的样子（--json）"))]
    #[serde(skip_serializing_if = "unset")]
    pub html: bool,
}

#[derive(Args)]
pub struct EnableArgs {
    #[arg(help = tr!("插件的 ID 或名称，见 nexttodo plugins"))]
    pub plugin: String,
    #[arg(
        required = true,
        help = tr!("all 所有设备、phones 所有手机、computers 所有电脑、none 停用，或一台或几台设备的名称或 ID，见 nexttodo devices")
    )]
    pub on: Vec<String>,
}

#[derive(Args)]
pub struct AutoUpdateArgs {
    #[arg(help = tr!("插件的 ID 或名称，见 nexttodo plugins"))]
    pub plugin: String,
    #[arg(value_parser = ["on", "off"], help = tr!("on 每天自动更新，off 有新版本时在详情页同意后更新"))]
    pub state: String,
}

#[derive(Args)]
pub struct PluginAiArgs {
    #[arg(help = tr!("插件的 ID 或名称，见 nexttodo plugins"))]
    pub plugin: String,
    #[arg(value_name = "use", value_parser = ["confirm", "run", "off"], help = tr!("confirm 先确认，run 直接执行，off 不使用"))]
    pub ai: String,
}

#[derive(Args)]
pub struct ScopeArgs {
    #[arg(help = tr!("插件的 ID 或名称，见 nexttodo plugins"))]
    pub plugin: String,
    #[arg(value_name = tr!("路径"), help = tr!("文件夹的路径，如 /工作，连同子文件夹；不给时为所有事项"))]
    pub folders: Vec<String>,
}

#[derive(Args)]
pub struct InstallArgs {
    #[arg(value_name = tr!("文件或仓库"), help = tr!("插件包 plugin.zip，或 GitHub 仓库“所有者/仓库名”或它的地址"))]
    pub from: String,
    #[arg(
        long,
        num_args = 1..,
        help = tr!("在哪些设备上启用，写法同 nexttodo enable；未指定时，新安装的按插件适配的设备启用，更新的保持不变")
    )]
    pub on: Vec<String>,
}

#[derive(Args, Serialize)]
pub struct RollbackArgs {
    #[arg(help = tr!("插件的 ID 或名称，见 nexttodo plugins"))]
    pub plugin: String,
}

#[derive(Args, Serialize)]
pub struct UninstallArgs {
    #[arg(help = tr!("插件的 ID 或名称，见 nexttodo plugins"))]
    pub plugin: String,
    #[arg(long, help = tr!("保留插件的数据，重新安装后可继续使用；默认一并删除"))]
    #[serde(skip_serializing_if = "unset")]
    pub keep_data: bool,
}

#[derive(Args)]
pub struct PluginRunArgs {
    #[arg(help = tr!("插件的 ID 或名称，见 nexttodo plugins"))]
    pub plugin: String,
    #[arg(help = tr!("动作的 ID，见 nexttodo plugins"))]
    pub action: String,
    #[arg(help = tr!("动作的参数，JSON 对象，如 {\"habit\":\"跑步\"}；没有参数的不给"))]
    pub args: Option<String>,
}

#[derive(Args, Serialize)]
pub struct DeviceArgs {
    #[arg(help = tr!("设备的名称或 ID，见 nexttodo devices"))]
    pub device: String,
    #[arg(long, conflicts_with = "no_name", help = tr!("新名称"))]
    pub name: Option<String>,
    #[arg(long, help = tr!("改回设备自己的名称"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_name: bool,
    #[arg(long, conflicts_with = "no_note", help = tr!("备注，最多 100 字，如“办公室的电脑”"))]
    pub note: Option<String>,
    #[arg(long, help = tr!("去掉备注"))]
    #[serde(skip_serializing_if = "unset")]
    pub no_note: bool,
}

#[derive(Args, Serialize)]
pub struct LockArgs {
    #[arg(help = tr!("设备的名称或 ID，见 nexttodo devices"))]
    pub device: String,
    #[arg(long, help = tr!("解锁：该设备须在 2 分钟内联网才会解锁"))]
    #[serde(skip_serializing_if = "unset")]
    pub unlock: bool,
}

#[derive(Args, Serialize)]
pub struct UndoArgs {
    pub batch: i64,
}

#[derive(Subcommand)]
pub enum Skill {
    #[command(about = tr!("安装到 agent 的 skill 目录：默认为本机已有的 ~/.claude/skills、~/.codex/skills"))]
    Install {
        #[arg(long, help = tr!("skill 目录，可指定多个"))]
        dir: Vec<PathBuf>,
    },
    #[command(about = tr!("输出 skill 的内容，供不支持 skill 的 agent 写入长期记忆或规则文件"))]
    Show {
        #[arg(default_value = "nexttodo", value_parser = clap::builder::PossibleValuesParser::new(crate::SKILLS.map(|(name, _)| name)), help = tr!("skill 名称：nexttodo 用于管理待办，nexttodo-plugin 用于编写插件"))]
        name: String,
    },
}

#[derive(Subcommand)]
pub enum Dep {
    #[command(about = tr!("添加依赖：前置完成后才能做后续；多写几项时按先后连成一串"))]
    Add {
        #[arg(required = true, num_args = 2.., value_name = tr!("事项"), value_parser = task, help = task_help())]
        tasks: Vec<String>,
    },
    #[command(about = tr!("删依赖"))]
    Rm {
        #[arg(value_parser = task)]
        before: String,
        #[arg(value_parser = task)]
        after: String,
    },
}

/// Lunar dates as they are written, in Chinese in every language (docs/design/languages.md#翻译哪些).
const LUNAR: &str = "农历八月十五";
const LUNAR_TIME: &str = "农历腊月廿三 18:00";

fn task_help() -> String {
    tr!("事项编号：12 或 #12；他人共享的文件夹中的写作 @alice#42")
}

/// A task by number: `12`, `#12`, or `@alice#42` in a folder someone else shares.
fn task(s: &str) -> Result<String, String> {
    let number = match s.strip_prefix('@') {
        Some(rest) => rest.split_once('#').map(|(_, n)| n),
        None => Some(s.strip_prefix('#').unwrap_or(s)),
    };
    match number.map(str::parse::<i64>) {
        Some(Ok(_)) => Ok(s.to_owned()),
        _ => Err(tr!("“{{s}}”不是事项编号", s = s)),
    }
}

/// Whether an argument is a task rather than a folder path.
pub fn is_task(item: &str) -> bool {
    task(item).is_ok()
}

/// Splits arguments into tasks and folder paths.
pub fn items(items: &[String]) -> (Vec<&str>, Vec<&str>) {
    items.iter().map(String::as_str).partition(|item| is_task(item))
}

/// `args` with the tasks and folders among `list`, as `move` takes them; none of either not sent, as `unset` has it.
pub fn with_items(mut args: Value, list: &[String]) -> Value {
    let (tasks, folders) = items(list);
    for (key, given) in [("tasks", tasks), ("folders", folders)] {
        if !given.is_empty() {
            args[key] = given.into();
        }
    }
    args
}

/// Whether a flag or list wasn't given; it is then not sent, as servers before it turn down arguments they
/// don't know.
fn unset<T: Default + PartialEq>(value: &T) -> bool {
    *value == T::default()
}

/// A day and a time given as two words.
fn spaced<S: Serializer>(words: &[String], to: S) -> Result<S::Ok, S::Error> {
    to.serialize_str(&words.join(" "))
}

/// Pairs of an old text and its new one.
fn replacements<S: Serializer>(texts: &[String], to: S) -> Result<S::Ok, S::Error> {
    to.collect_seq(texts.chunks(2).map(|p| json!({ "old": p[0], "new": p[1] })))
}
