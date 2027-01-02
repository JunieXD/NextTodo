//! Tool arguments. Descriptions are written for the agents that read the tool list.

use super::typed::{DoneWhen, DueAfterText, DueText, LaterText, RemindInput, RemindItem, RemindText, RepeatText, WhenText};
use nexttodo_core::holidays::Region;
use nexttodo_core::model::{
    AiPictures, AiUse, AttachmentId, BadgeText, CardName, Date, Description, DeviceName, DeviceNote, FileName, FilterDays, FilterDue,
    FilterName, FilterState, FolderColor, FolderIcon, Hours, IdleDays, KeepDone, Language, LogDays, MediaType, NewTasks, NoteText,
    PauseNote, PluginId, QuickPrompts, RepeatFrom, SortBy, Tag, TagGroup, TimeZone, Title, WeekStart,
};
use nexttodo_core::search::task_ref;
use nexttodo_core::tr;
use schemars::JsonSchema;
use serde::de::Error;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct NoArgs {}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ListArgs {
    #[schemars(description = "文件夹路径，如 /工作/网站改版；默认根目录 /")]
    pub folder: Option<String>,
    #[serde(default)]
    #[schemars(description = "同时列出已完成的事项")]
    pub all: bool,
    #[schemars(description = "最多列出的项数，默认 50，上限 500", range(min = 1, max = 500))]
    pub limit: Option<u32>,
}

/// The arguments of a tool whose tasks a filter picks: those before the filter's, and those after.
macro_rules! filtered {
    ($name:ident { $($first:tt)* } { $($last:tt)* }) => {
        #[derive(Clone, Deserialize, JsonSchema)]
        #[serde(deny_unknown_fields)]
        pub struct $name {
            $($first)*
            #[schemars(description = "按保存的筛选列出，如 今天、收集箱：名称见 prefs 的 filters；不能与下面的其他筛选条件同时提供")]
            pub filter: Option<String>,
            #[schemars(description = "仅列出这些文件夹（含子文件夹）中的事项，路径如 /工作、@alice/装修；/ 即全部")]
            pub folders: Option<Vec<String>>,
            #[serde(default)]
            #[schemars(description = "true：不含子文件夹，仅列出直接放在 folders 中的事项；未提供 folders 时为根目录中的，即还没归类的")]
            pub direct: bool,
            #[serde(default)]
            #[schemars(
                description = "不列出这些文件夹（含子文件夹）中的事项，路径同 folders；事项按离它最近的、folders 或 except_folders 里的文件夹算，所以 folders 里的文件夹里面能去掉一个，去掉的里面也能再列上"
            )]
            pub except_folders: Vec<String>,
            #[serde(default)]
            #[schemars(description = "true：仅列出标了星的事项")]
            pub starred: bool,
            #[serde(default)]
            #[schemars(with = "Vec<String>", description = "仅列出带其中任一标签的事项，如 [\"早上\"]")]
            pub tags: Vec<Tag>,
            #[serde(default)]
            #[schemars(with = "Vec<String>", description = "不列出带其中任一标签的事项")]
            pub except_tags: Vec<Tag>,
            #[serde(default)]
            #[schemars(description = "true：须带 tags 中的全部标签，而不是任一个")]
            pub every_tag: bool,
            #[schemars(description = "按负责人，仅共享的文件夹里的事项有：me 为我负责的，nobody 为无人负责的，或某人的用户名")]
            pub assignee: Option<String>,
            #[schemars(with = "Option<u16>", description = "仅列出这么多天没有改动过的事项，1 到 365")]
            pub idle: Option<IdleDays>,
            $($last)*
        }

        impl $name {
            pub fn asked(&self) -> Asked<'_> {
                Asked {
                    filter: self.filter.as_deref(),
                    folders: self.folders.as_deref(),
                    direct: self.direct,
                    except_folders: &self.except_folders,
                    starred: self.starred,
                    tags: &self.tags,
                    except_tags: &self.except_tags,
                    every_tag: self.every_tag,
                    assignee: self.assignee.as_deref(),
                    idle: self.idle,
                }
            }
        }
    };
}

/// What `next`, `agenda` and `recap` are to list: what a kept filter picks, by its name, or as the filters on devices
/// pick (docs/ui/next.md#接下来的筛选), folders by path, with the folders inside them unless `direct`, `/` the
/// root, which has those others share too.
pub struct Asked<'a> {
    pub filter: Option<&'a str>,
    pub folders: Option<&'a [String]>,
    pub direct: bool,
    pub except_folders: &'a [String],
    pub starred: bool,
    pub tags: &'a [Tag],
    pub except_tags: &'a [Tag],
    pub every_tag: bool,
    pub assignee: Option<&'a str>,
    pub idle: Option<IdleDays>,
}

impl Asked<'_> {
    /// Whether all are to be listed, nothing being asked for.
    pub fn all(&self) -> bool {
        let folders = self.folders.is_some() || self.direct || !self.except_folders.is_empty();
        let tags = !self.tags.is_empty() || !self.except_tags.is_empty() || self.every_tag;
        !(self.filter.is_some() || folders || self.starred || tags || self.assignee.is_some() || self.idle.is_some())
    }
}

filtered! {
    NextArgs
    {
    }
    {
        #[schemars(
            description = "仅列出要赶的截止（自己的，或更早的后续的截止；后续设了时段的按时段的开始）在今天起这么多天以内的，含已逾期，没有截止的不列：0 为已逾期和今天，7 同“接下来”的“7 天内”分组及以前",
            range(max = 366)
        )]
        pub within: Option<u32>,
        #[schemars(
            with = "Option<String>",
            description = "按要赶的截止仅列出：today 已逾期和今天的，tomorrow 仅明天的，week 已逾期、今天和 7 天内的，none 没有截止的；不能与 within 同时提供"
        )]
        pub due: Option<FilterDue>,
        #[serde(default)]
        #[schemars(description = "true：没有截止的也列出，与 within 或 due 同时提供；默认 false")]
        pub undated: bool,
        #[serde(default)]
        #[schemars(
            description = "true：另列符合条件、但还不能做的事项（waiting：等前置完成或未到可做时间），即 App 中筛选页面列出的；默认 false"
        )]
        pub waiting: bool,
        #[schemars(description = "最多列出的项数，默认 50，上限 500", range(min = 1, max = 500))]
        pub limit: Option<u32>,
        #[serde(default)]
        #[schemars(with = "Vec<String>", description = "同时给出这些插件放在事项标题后面的小标签（badges），按这里的先后；小组件用")]
        pub plugins: Vec<PluginId>,
        #[schemars(
            description = "列出插件的一张卡片带的事项（cards 里带 tasks 的），按插件给的先后，还不能做的也列出，它自己的行（rows）列在前面；不能和筛选条件同时提供"
        )]
        pub card: Option<CardArg>,
    }
}

/// A plugin's card, as `cards` lists it.
#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CardArg {
    #[schemars(with = "String", description = "插件的 ID，见 plugins")]
    pub plugin: PluginId,
    #[schemars(with = "String", description = "卡片的名字 name")]
    pub name: CardName,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CardsArgs {
    #[serde(default)]
    #[schemars(with = "Vec<String>", description = "仅列出这些插件的卡片，插件的 ID 见 plugins；不给时为全部")]
    pub plugins: Vec<PluginId>,
    #[serde(default)]
    #[schemars(description = "数据里带上插件自己画的样子 html（最长 16 KB）和它所属插件包的文件 ID package；默认 false")]
    pub html: bool,
}

filtered! {
    AgendaArgs
    {
        #[schemars(with = "Option<String>", description = "起始日期，YYYY-MM-DD，默认今天；可早于今天，用于查看过去几天")]
        pub from: Option<Date>,
        #[schemars(description = "列出的天数，默认 7，上限 140", range(min = 1, max = 140))]
        pub days: Option<u32>,
        #[serde(default)]
        #[schemars(description = "每天另列当天截止、已完成或已放弃的事项，以及重复事项当次的完成记录；默认 false")]
        pub done: bool,
    }
    {
        #[serde(default)]
        #[schemars(
            with = "Vec<String>",
            description = "同时给出这些插件放在事项标题后面的小标签（badges），和它们在这几天的日历上的标记（plugin_marks），同一天的按这里的先后取第一个；小组件用"
        )]
        pub plugins: Vec<PluginId>,
    }
}

filtered! {
    RecapArgs
    {
        #[schemars(with = "Option<String>", description = "起始日期，YYYY-MM-DD，默认本周的第一天（按 prefs 的一周的第一天）")]
        pub from: Option<Date>,
        #[schemars(
            with = "Option<String>",
            description = "结束日期，YYYY-MM-DD，含当天，默认今天，todo 时默认 from 所在那周的最后一天（不早于本周的）；不早于 from，从 from 到 to 最多 366 天"
        )]
        pub to: Option<Date>,
        #[serde(default)]
        #[schemars(
            description = "true：另列这段时间里还要做的（待办），即截止在这段时间里、或时段经过这段时间，还没完成也没逾期的，重复事项合成一行、写还有几次；from、to 可以在今天以后，用于列下周的计划；默认 false"
        )]
        pub todo: bool,
        #[serde(default)]
        #[schemars(description = "同时给出每项的描述，默认 false；过程、交接这类细节常写在描述中")]
        pub descriptions: bool,
    }
    {
    }
}

/// A task by number: `42` or `"#42"`, `"@alice#42"` in a folder someone else shares, which is
/// alice's #42.
#[derive(Clone, Deserialize, JsonSchema)]
#[serde(try_from = "TaskRefArg")]
pub struct TaskRef {
    pub user: Option<String>,
    pub number: i64,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(untagged)]
#[schemars(description = "事项编号：42 或 \"#42\"；他人共享给我的文件夹中的事项写作 \"@alice#42\"")]
enum TaskRefArg {
    Number(i64),
    Text(String),
}

impl TryFrom<TaskRefArg> for TaskRef {
    type Error = String;

    fn try_from(r: TaskRefArg) -> Result<Self, String> {
        match r {
            TaskRefArg::Number(number) => Ok(TaskRef { user: None, number }),
            TaskRefArg::Text(s) => s.parse(),
        }
    }
}

impl std::str::FromStr for TaskRef {
    type Err = String;

    fn from_str(s: &str) -> Result<Self, String> {
        task_ref(s).map(|(user, number)| TaskRef { user: user.map(str::to_owned), number }).ok_or_else(|| tr!("“{{s}}”不是事项编号", s = s))
    }
}

impl std::fmt::Display for TaskRef {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        match &self.user {
            Some(user) => write!(f, "@{user}#{}", self.number),
            None => write!(f, "#{}", self.number),
        }
    }
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ShowArgs {
    #[schemars(description = "事项编号")]
    pub task: TaskRef,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SearchArgs {
    #[schemars(
        description = "关键词，空格隔开；写 #标签名 的是带这个标签的事项，如 \"#早上 电话\"；写事项编号（42 或 #42）的，那一项排在最前"
    )]
    pub query: String,
    #[schemars(description = "最多列出的项数，默认 50，上限 500", range(min = 1, max = 500))]
    pub limit: Option<u32>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct GraphArgs {
    #[schemars(description = "文件夹路径，包含其子文件夹；默认根目录 /，即全部事项")]
    pub folder: Option<String>,
    #[serde(default)]
    #[schemars(description = "同时列出已完成的事项")]
    pub all: bool,
    #[serde(default)]
    #[schemars(description = "输出 Mermaid 流程图")]
    pub mermaid: bool,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct LogArgs {
    #[schemars(description = "条数，默认 10，上限 100", range(min = 1, max = 100))]
    pub limit: Option<u32>,
    #[schemars(description = "批次号：仅列出该批次之前的，用于向前翻页")]
    pub before: Option<i64>,
    #[schemars(description = "仅列出删除了事项、文件夹或附件的批次")]
    #[serde(default)]
    pub deleted: bool,
    #[schemars(
        description = "关键词，写法同 search：仅列出改动的事项、文件夹或附件（改动前或改动后）符合的批次；同时提供 deleted 时，仅按删除的那些查找"
    )]
    pub query: Option<String>,
    #[schemars(description = "插件 ID：仅列出该插件做的改动")]
    pub plugin: Option<String>,
    #[schemars(description = "批次号：仅查看该批次，每类变化列出全部事项；提供此参数时其他参数无效")]
    pub batch: Option<i64>,
}

/// What `add`, a plan and `edit` say alike (`add` is a plan of one task), written once so it stays alike.
mod about {
    pub const TITLE: &str = "标题，以动作表述";
    pub const FOLDER: &str = "文件夹路径；默认根目录 /；不存在时一并新建";
    pub const DESCRIPTION: &str = "描述，Markdown；写明怎样算完成";
    pub const START: &str = "可做时间，不是时段的开始：2026-11-14 或 2026-11-14 09:30，农历的写法同 due；没到时事项处于等待，不进入“接下来”；不能晚于截止时间。会议这类几点到几点的事写成 due 的时段，不用它";
    pub const DUE: &str = "截止时间：2026-11-20 或 2026-11-20 18:00。占一段时间的写成时段，开始和截止用 - 隔开：2026-12-21 14:00-15:00（同一天）、2026-12-21 22:00 - 2026-12-22 02:00（跨天）、2026-12-01 - 2026-12-15（只有日期的几天）；两头都有时刻或都只有日期，开始早于截止；时段不挡可做，日历按它画。农历写作 农历八月十五、农历腊月廿三 18:00，取今天起最近的那一天（小月没有三十时取当月最后一天，除夕写作农历腊月三十），不写月份的 农历初一 取今天起的第一个初一；搭配按农历每月日期的重复（如 1lm:1,15）时，从所写的月份起（未写月份或写的是本月时，从当前起）、不早于可做时间，取这几天中最先到的一天；须指定第一次的日期时写公历日期";
    pub const DUE_AFTER: &str = "代替 due：前置（after）全部完成后多长时间内截止，30d（天）、2w（周）或 3d 18:00，从前置全部完成的当天起算，0d 即当天。用于期限从另一件事完成时起算的事项，如拿到发票后 30 天内报销；设置时前置已全部完成或无前置的，从今天起算；可做时间更晚时从可做时间起算。remind 照常提供，不能与 repeat 同时使用，不能带时段";
    pub const REMIND: &str = "提醒，一个或多个（列表）：提前时长写作 \"30m\"、\"2h\"、\"1d\"、\"1w\" 或分钟数，0 即截止时，须有带具体时刻的截止时间（截止仅有日期时，整天的如 \"1d\"、0 表示提前相应天数的 09:00）；\"09:00\" 是截止当天的时刻，\"1d 20:00\" 是提前 1 天的 20:00，截止仅有日期时也可设；按时段的开始计算的在前面加 from，如 \"from 15m\"、\"from 0\"，须有时段；按可做时间计算的在前面加 start，如 \"start 30m\"、\"start 0\"，须有可做时间；在某一时刻提醒一次的写日期和时刻，如 \"2026-12-15 10:00\"，没有截止时间也可设。如 [\"30m\", \"1d 20:00\"]。不写时，有截止、时段、可做时间的带上用户设的默认提醒；[] 表示不要提醒";
    pub const REPEAT: &str = "重复：间隔数加单位，1d 每天、2w 每两周、3m 每三个月、1y 每年；4h 每 4 小时、90min 每 90 分钟（至少 10 分钟），只从完成那时起算，截止须有几点，未设截止的为现在起隔一次；按周的可在冒号后写星期（1 周一到 7 周日），1w:1,2,3,4,5 每周一到周五、1w:1,3,5 每周一三五；每 2–4 周、每一周不同的用 / 隔开，本周在前，如 2w:1,3/2,4（本周一三、下周二四，单双周）；按周的在最后加 -holidays 按调休：放假的日子当周末、补班的日子当工作日，所以周六日都选了的放假也做、周一到周五都选了的补班也做，如 1w:1,3,5-holidays（放假那天不做）；workdays 每个法定工作日（即 1w:1,2,3,4,5-holidays：跳过放假，包含补班的周末），用户说“每个工作日”时一般指它；sixdays 单休的上班日（1w:1,2,3,4,5,6-holidays），restdays 休息日（1w:6,7-holidays：周六日和放假，补班的除外），bigweek、smallweek 大小周的上班日（大周周一到周六、小周周一到周五，两周一轮，按调休）：本周是大周写 bigweek，是小周写 smallweek；按调休的按设置里节假日选的地区算；轮班写做几天休几天，2on2off 做二休二、3on1off 做三休一，从截止那天算这一轮的第一个班，截止那天不是第一个班时在后面加 @ 和这一轮第一个班的日期，如 3on1off@2026-11-03，不是连着做的写几天一轮和第几天，如 4d:1,3（4 天一轮的第 1、3 天）；按月的可在冒号后写日期（1–31，没有该日的月份取最后一天），1m:1,15 每月 1 号和 15 号、1m:31 每月最后一天，或写第几个周几（1–4 是第一到第四个，-1 是最后一个，周几写 mo、tu、we、th、fr、sa、su），1m:-1fr 每月最后一个周五、1m:1tu,3tu 每月第一、三个周二、1y:2su 每年截止那个月的第二个周日；按农历的在单位前加 l，可在冒号后写日期（1–30，即初一到三十），不写时取截止日期的农历日期：1ly 每年农历的这一天、1lm:1,15 农历每月初一和十五；须有截止时间，按截止那天算（跨夜的时段按结束那天）；新设或换了规则时截止那天不是选中的日子，挪到从它起第一个选中的日子，时段跟着挪（农历的不挪）。完成时截止时间顺延到下一次，时段的开始和可做时间随之顺延，事项不会真正完成（repeat_until 当天及之前的最后一次除外）";
    pub const REPEAT_FROM: &str =
        "下一次的起算日期：due 按截止日期（默认），done 按完成当天；按小时、分钟重复的无须提供；仅能与 repeat 一起提供";
    pub const TAGS: &str =
        "标签，如 [\"早上\", \"电话\"]：不含空格、# 和逗号，不能全是数字，最多 20 字；每个事项最多 10 个。用户已有的标签见 tags";
    pub const REPEAT_UNTIL: &str =
        "重复的结束日期（YYYY-MM-DD，含当天），未提供则永不结束；完成最后一次后事项即完成。仅能与 repeat 一起提供";
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AddArgs {
    #[schemars(with = "String", description = about::TITLE)]
    pub title: Title,
    #[schemars(description = about::FOLDER)]
    pub folder: Option<String>,
    #[schemars(with = "Option<String>", description = about::DESCRIPTION)]
    pub description: Option<Description>,
    #[schemars(with = "Option<String>", description = about::START)]
    pub start: Option<WhenText>,
    #[schemars(with = "Option<String>", description = about::DUE)]
    pub due: Option<DueText>,
    #[schemars(with = "Option<String>", description = about::DUE_AFTER)]
    pub due_after: Option<DueAfterText>,
    #[schemars(with = "Option<RemindInput>", description = about::REMIND)]
    pub remind: Option<RemindText>,
    #[schemars(with = "Option<String>", description = about::REPEAT)]
    pub repeat: Option<RepeatText>,
    #[schemars(with = "Option<String>", description = about::REPEAT_FROM)]
    pub repeat_from: Option<RepeatFrom>,
    #[schemars(with = "Option<String>", description = about::REPEAT_UNTIL)]
    pub repeat_until: Option<Date>,
    #[serde(default)]
    #[schemars(description = "负责人的用户名：仅共享的文件夹中可设，须是共享人或可编辑的成员；不设则任何人均可做")]
    pub assign: Vec<String>,
    #[serde(default)]
    #[schemars(with = "Vec<String>", description = about::TAGS)]
    pub tags: Vec<Tag>,
    #[serde(default)]
    #[schemars(description = "true：标星，标出重要的事项")]
    pub starred: bool,
    #[serde(default)]
    #[schemars(description = "前置事项的编号：它们完成后才能做此事项")]
    pub after: Vec<TaskRef>,
    #[serde(default)]
    #[schemars(description = "后续事项的编号：此事项完成后才能做它们")]
    pub before: Vec<TaskRef>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct EditArgs {
    /// Under its name while only one could be given, too.
    #[serde(alias = "task", deserialize_with = "one_or_more")]
    #[schemars(
        description = "事项编号。几项一起改时，只能改 start、remind、assign、unassign、tag、untag、starred，其余的一项一项改；几项一起改到同一天用 reschedule",
        length(min = 1)
    )]
    pub tasks: Vec<TaskRef>,
    #[schemars(with = "Option<String>", description = "新标题")]
    pub title: Option<Title>,
    #[schemars(with = "Option<String>", description = "新描述，Markdown，整段替换；仅修改其中一段时用 replace 或 append")]
    pub description: Option<Description>,
    #[serde(default)]
    #[schemars(
        description = "在服务端当前的描述上依次替换：old 必须恰好出现一次，未找到时返回冲突，说明可能已被修改，须先 show 再修改。别处同时修改的内容不受影响"
    )]
    pub replace: Vec<Replace>,
    #[schemars(description = "在描述末尾另起一行追加，在 replace 之后执行")]
    pub append: Option<String>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<String>",
        description = "可做时间，不是时段的开始：2026-11-14 或 2026-11-14 09:30，农历的写法同 due；没到时事项处于等待；仅写日期时移除原有的时刻；null 清除。不能晚于截止时间。未提供 remind 时，按可做时间算的提醒同 due 的规则"
    )]
    pub start: Option<Option<WhenText>>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<String>",
        description = "截止时间，整个替换：2026-11-20 或 2026-11-20 18:00。占一段时间的写成时段，开始和截止用 - 隔开：2026-12-21 14:00-15:00（同一天）、2026-12-21 22:00 - 2026-12-22 02:00（跨天）、2026-12-01 - 2026-12-15（只有日期的几天），两头都有时刻或都只有日期，开始早于截止；只写一个时刻的去掉原来的时段。农历写作 农历八月十五、农历腊月廿三 18:00，取今天起最近的那一天（小月没有三十时取当月最后一天，除夕写作农历腊月三十），不写月份的 农历初一 取今天起的第一个初一；搭配按农历每月日期的重复（如 1lm:1,15）时，从所写的月份起（未写月份或写的是本月时，从当前起）、不早于可做时间，取这几天中最先到的一天；须指定第一次的日期时写公历日期；null 清除（连同时段）。未提供 remind 时，原来没有截止（时段）的带上用户设的默认提醒；有没有具体时刻变了时，原来正好是默认提醒的换成另一种的默认提醒，不是的保留，不带具体时刻时移除提前若干分钟的提醒"
    )]
    pub due: Option<Option<DueText>>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<String>",
        description = "代替 due：前置全部完成后多长时间内截止，30d（天）、2w（周）或 3d 18:00，从前置全部完成的当天起算，0d 即当天；前置已全部完成或没有前置时，从今天起算；可做时间更晚时从可做时间起算；null 清除。提醒按 due 的规则保留，时段连同按它的提醒去掉，不能与 repeat 同时使用"
    )]
    pub due_after: Option<Option<DueAfterText>>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<RemindInput>",
        description = "提醒，一个或多个（列表），整体替换原有的：提前时长写作 \"30m\"、\"2h\"、\"1d\"、\"1w\" 或分钟数，0 即截止时，须有带具体时刻的截止时间（截止仅有日期时，整天的如 \"1d\"、0 表示提前相应天数的 09:00）；\"09:00\" 是截止当天的时刻，\"1d 20:00\" 是提前 1 天的 20:00，截止仅有日期时也可设；按时段的开始计算的在前面加 from，如 \"from 15m\"、\"from 0\"，须有时段；按可做时间计算的在前面加 start，如 \"start 30m\"、\"start 0\"，须有可做时间；在某一时刻提醒一次的写日期和时刻，如 \"2026-12-15 10:00\"，没有截止时间也可设；null 或 [] 清除"
    )]
    pub remind: Option<Option<RemindText>>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<String>",
        description = "重复：间隔数加单位，1d 每天、2w 每两周、3m 每三个月、1y 每年；4h 每 4 小时、90min 每 90 分钟（至少 10 分钟），只从完成那时起算，截止须有几点，未设截止的为现在起隔一次；按周的可在冒号后写星期（1 周一到 7 周日），1w:1,2,3,4,5 每周一到周五、1w:1,3,5 每周一三五；每 2–4 周、每一周不同的用 / 隔开，本周在前，如 2w:1,3/2,4（本周一三、下周二四，单双周）；按周的在最后加 -holidays 按调休：放假的日子当周末、补班的日子当工作日，所以周六日都选了的放假也做、周一到周五都选了的补班也做，如 1w:1,3,5-holidays（放假那天不做）；workdays 每个法定工作日（即 1w:1,2,3,4,5-holidays：跳过放假，包含补班的周末），用户说“每个工作日”时一般指它；sixdays 单休的上班日（1w:1,2,3,4,5,6-holidays），restdays 休息日（1w:6,7-holidays：周六日和放假，补班的除外），bigweek、smallweek 大小周的上班日（大周周一到周六、小周周一到周五，两周一轮，按调休）：本周是大周写 bigweek，是小周写 smallweek；按调休的按设置里节假日选的地区算；轮班写做几天休几天，2on2off 做二休二、3on1off 做三休一，从截止那天算这一轮的第一个班，截止那天不是第一个班时在后面加 @ 和这一轮第一个班的日期，如 3on1off@2026-11-03，不是连着做的写几天一轮和第几天，如 4d:1,3（4 天一轮的第 1、3 天）；按月的可在冒号后写日期（1–31，没有该日的月份取最后一天），1m:1,15 每月 1 号和 15 号、1m:31 每月最后一天，或写第几个周几（1–4 是第一到第四个，-1 是最后一个，周几写 mo、tu、we、th、fr、sa、su），1m:-1fr 每月最后一个周五、1m:1tu,3tu 每月第一、三个周二、1y:2su 每年截止那个月的第二个周日；按农历的在单位前加 l，可在冒号后写日期（1–30，即初一到三十），不写时取截止日期的农历日期：1ly 每年农历的这一天、1lm:1,15 农历每月初一和十五；null 取消重复。仅修改截止时间时重复保留"
    )]
    pub repeat: Option<Option<RepeatText>>,
    #[schemars(with = "Option<String>", description = about::REPEAT_FROM)]
    pub repeat_from: Option<RepeatFrom>,
    #[schemars(with = "Option<String>", description = about::REPEAT_UNTIL)]
    pub repeat_until: Option<Date>,
    #[serde(default)]
    #[schemars(
        description = "true：按截止日期计算的重复事项修改 due 的日期时仅修改本次，下一次仍按原来的日期往后推（本周的例会改到周三，下周仍是周一）；未提供则修改本次及以后，从新的日期起算"
    )]
    pub this_time: bool,
    #[serde(default)]
    #[schemars(description = "添加为负责人的用户名，在服务端当前的负责人基础上添加；须是共享人或可编辑的成员")]
    pub assign: Vec<String>,
    #[serde(default)]
    #[schemars(description = "不再负责的用户名，从服务端当前的负责人中移除")]
    pub unassign: Vec<String>,
    #[serde(default)]
    #[schemars(with = "Vec<String>", description = "添加的标签，接在服务端当前的标签之后，如 [\"早上\"]；每个事项最多 10 个")]
    pub tag: Vec<Tag>,
    #[serde(default)]
    #[schemars(with = "Vec<String>", description = "移除的标签，从服务端当前的标签中移除")]
    pub untag: Vec<Tag>,
    #[schemars(description = "true 标星，false 取消标星")]
    pub starred: Option<bool>,
    #[schemars(
        with = "Option<String>",
        description = "修改已结束事项的完成时间，或一条完成记录完成的日期：仍在重复的默认改最晚完成的那条，用 record 指定别的；做完最后一次的重复事项，完成时间和这一次的记录一起改。当地时间 YYYY-MM-DD 或 YYYY-MM-DD HH:MM，不早于 1970-01-01，不晚于当前时间；仅提供日期时保留原有的时刻"
    )]
    pub done_at: Option<DoneWhen>,
    #[schemars(
        with = "Option<String>",
        description = "与 done_at 一起提供，指定要修改的那条完成记录（结束了重复的事项也可以）：那一次的截止日期 YYYY-MM-DD，show 的完成记录里写着；同一次完成了几回时修改其中最晚完成的"
    )]
    pub record: Option<Date>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Replace {
    #[schemars(description = "描述中现有的一段原文")]
    pub old: String,
    #[schemars(description = "替换后的内容，可为空")]
    pub new: String,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TasksArgs {
    #[schemars(description = "事项编号", length(min = 1))]
    pub tasks: Vec<TaskRef>,
}

/// The tasks given in a list, or one alone, or none: under its other name a null comes to here (`drop_nulls`).
fn one_or_more<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<TaskRef>, D::Error> {
    let tasks = match Value::deserialize(d)? {
        Value::Array(tasks) => tasks,
        Value::Null => Vec::new(),
        one => vec![one],
    };
    tasks.into_iter().map(|t| serde_json::from_value(t).map_err(D::Error::custom)).collect()
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RescheduleArgs {
    #[schemars(description = "事项编号", length(min = 1))]
    pub tasks: Vec<TaskRef>,
    #[schemars(description = "改到哪天，YYYY-MM-DD")]
    pub to: Date,
    #[schemars(
        description = "改完晚于后续的截止时，将后续（含后续的后续）一并顺延：最早的一项刚好不早于它，其余顺延同样多天，间隔不变；默认 false"
    )]
    #[serde(default)]
    pub with_after: bool,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PauseArgs {
    #[serde(default)]
    #[schemars(description = "要暂停的事项编号")]
    pub tasks: Vec<TaskRef>,
    #[serde(default)]
    #[schemars(description = "要归档的文件夹路径，其中的子文件夹和事项一并归档")]
    pub folders: Vec<String>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(with = "Option<String>", description = "在等什么，一句话，如“等房东回复”，最多 100 个字；已暂停的事项也可再改，null 清除")]
    pub note: Option<Option<PauseNote>>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ResumeArgs {
    #[serde(default)]
    #[schemars(description = "暂停的事项编号")]
    pub tasks: Vec<TaskRef>,
    #[serde(default)]
    #[schemars(description = "已归档的文件夹的路径，见 tree")]
    pub folders: Vec<String>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DoneArgs {
    #[schemars(description = "事项编号", length(min = 1))]
    pub tasks: Vec<TaskRef>,
    #[schemars(description = "重复事项结束重复并直接完成，如读完一本书时；默认 false")]
    #[serde(default)]
    pub end_repeat: bool,
    #[schemars(
        with = "Option<String>",
        description = "补记完成时间：当地时间 YYYY-MM-DD 或 YYYY-MM-DD HH:MM，不早于 1970-01-01，不晚于当前时间；仅提供日期时使用当前的时刻，重复事项按 at 的日期而非今天计算"
    )]
    pub at: Option<DoneWhen>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SnoozeArgs {
    #[schemars(description = "事项编号")]
    pub task: TaskRef,
    #[serde(deserialize_with = "Option::deserialize")]
    #[schemars(
        required,
        with = "Option<RemindItem>",
        // `required` leaves out the null of an `Option`, which cancels.
        extend("anyOf" = [{ "type": "integer", "minimum": 0 }, { "type": "string" }, { "type": "null" }]),
        description = "什么时候再提醒：多久以后，如 \"30m\"、\"2h\"、\"1d\" 或分钟数；或当地时间 YYYY-MM-DD HH:MM。null 取消还没到的那次"
    )]
    pub until: Option<LaterText>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DropArgs {
    #[schemars(description = "事项编号", length(min = 1))]
    pub tasks: Vec<TaskRef>,
    #[schemars(description = "连同尚未结束的后续（含后续的后续）一并放弃；默认 false")]
    #[serde(default)]
    pub with_after: bool,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MkdirArgs {
    #[schemars(description = "文件夹路径，如 /工作/网站改版")]
    pub path: String,
    #[serde(default)]
    #[schemars(with = "Option<String>", description = "最后一层文件夹的描述，Markdown：放什么、项目的背景")]
    pub description: Description,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DescribeArgs {
    #[schemars(description = "文件夹路径")]
    pub folder: String,
    #[schemars(with = "String", description = "描述，Markdown：这个文件夹放什么、项目的背景；整段替换，空字符串清除")]
    pub description: Description,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AiNotesArgs {
    #[schemars(description = "文件夹路径：仅列出适用于它的，从根目录到它，外层在前；不提供时全部列出")]
    pub folder: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SetAiNoteArgs {
    #[schemars(description = "文件夹路径；/ 即根目录，它的说明适用于所有文件夹")]
    pub folder: String,
    #[schemars(with = "String", description = "说明：要 AI 怎么做，最多 2000 字；整段替换，空字符串清除")]
    pub text: NoteText,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SortArgs {
    #[schemars(description = "文件夹路径，/ 即根目录")]
    pub folder: String,
    #[schemars(description = "manual 自定义（手动顺序），due 按截止，start 按可做时间，created 按创建时间（新的在前）")]
    pub by: SortChoice,
}

/// Where ended tasks stay in place while their chain goes on, as `Prefs::keep_chains` keeps it.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum KeepChains {
    None,
    Folders,
    All,
}

impl From<Option<bool>> for KeepChains {
    fn from(kept: Option<bool>) -> Self {
        match kept {
            None => Self::Folders,
            Some(true) => Self::All,
            Some(false) => Self::None,
        }
    }
}

impl From<KeepChains> for Option<bool> {
    fn from(k: KeepChains) -> Self {
        match k {
            KeepChains::None => Some(false),
            KeepChains::Folders => None,
            KeepChains::All => Some(true),
        }
    }
}

/// How a folder lists its tasks as `sort` takes it: manual order, or `SortBy`.
#[derive(Clone, Copy, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum SortChoice {
    Manual,
    Due,
    Start,
    Created,
}

impl From<SortChoice> for Option<SortBy> {
    fn from(c: SortChoice) -> Self {
        match c {
            SortChoice::Manual => None,
            SortChoice::Due => Some(SortBy::Due),
            SortChoice::Start => Some(SortBy::Start),
            SortChoice::Created => Some(SortBy::Created),
        }
    }
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RenameArgs {
    #[schemars(description = "文件夹路径，/ 即根目录（只改界面上显示的名字，路径仍是 /）；与 attachment 必须提供且仅提供一个")]
    pub folder: Option<String>,
    #[schemars(with = "Option<String>", description = "附件 ID（见 show）；与 folder 必须提供且仅提供一个")]
    pub attachment: Option<AttachmentId>,
    #[schemars(description = "新名称，不能包含 / 和 \\；根目录的为空字符串时改回默认")]
    pub name: String,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AttachmentArgs {
    #[schemars(with = "String", description = "附件 ID（见 show）")]
    pub id: AttachmentId,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AttachmentsArgs {
    #[schemars(description = "文件夹路径，包含其子文件夹；默认根目录 /，即看得到的全部")]
    pub folder: Option<String>,
    #[schemars(description = "只列出名称中包含它的附件，不区分大小写")]
    pub name: Option<String>,
    #[schemars(description = "最多列出的项数，默认 50，上限 500", range(min = 1, max = 500))]
    pub limit: Option<u32>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AttachArgs {
    #[schemars(description = "事项编号")]
    pub task: TaskRef,
    #[schemars(with = "String", description = "附件的名称，一般为文件名，如 报价单.pdf")]
    pub name: FileName,
    #[schemars(description = "文件内容的 base64，最多 20 MB")]
    pub data: String,
    #[serde(rename = "type")]
    #[schemars(with = "Option<String>", description = "文件类型，如 image/png；未提供时按名称的扩展名推断")]
    pub media_type: Option<MediaType>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DetachArgs {
    #[schemars(with = "Vec<String>", description = "要删除的附件 ID", length(min = 1))]
    pub attachments: Vec<AttachmentId>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MoveArgs {
    #[serde(default)]
    #[schemars(description = "要移动的事项编号")]
    pub tasks: Vec<TaskRef>,
    #[serde(default)]
    #[schemars(description = "要移动的文件夹路径")]
    pub folders: Vec<String>,
    #[schemars(description = "目标文件夹路径，必须已存在；/ 即根目录")]
    pub to: String,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct StyleArgs {
    #[schemars(description = "文件夹路径，/ 即根目录（颜色只用在根目录的图标上）")]
    pub folder: String,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<String>",
        description = "颜色：预设的 red、orange、amber、yellow、lime、green、teal、cyan、blue、indigo、purple、pink、brown、gray，或自定义的 #rrggbb；null 恢复默认；未提供则不修改"
    )]
    pub color: Option<Option<FolderColor>>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<String>",
        description = "图标：briefcase、graduation-cap、book、pen、file、laptop、code、flask、calculator、lightbulb、target、house、cart、utensils、coffee、shirt、baby、paw、heart、gift、dumbbell、bike、heart-pulse、pill、wallet、piggy-bank、plane、car、map-pin、music、camera、palette、gamepad、star、flag、rocket、trophy、wrench、leaf、users；null 恢复默认；未提供则不修改"
    )]
    pub icon: Option<Option<FolderIcon>>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SetPrefsArgs {
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<String>",
        description = "界面语言：zh（简体中文）或 en（English）；null 恢复为跟随系统（默认）；未提供则不修改"
    )]
    pub language: Option<Option<Language>>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<RemindInput>",
        description = "事项设置带具体时刻的截止时间、时段或可做时间时默认附带的提醒，整体替换原有的：提前时长写作 \"30m\"、\"2h\"、\"1d\" 或分钟数，0 即截止时；按时段的开始的加 \"from \"，按可做时间的加 \"start \"，如 [\"30m\", 0, \"from 15m\", \"start 0\"]；null 或 [] 表示不附带；未提供则不修改"
    )]
    pub remind_timed: Option<Option<RemindText>>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<RemindInput>",
        description = "事项设置仅有日期的截止时间、时段或可做时间时默认附带的提醒，整体替换原有的：截止当天的时刻 \"09:00\"，提前几天的时刻 \"1d 20:00\"，整天的 \"1d\" 表示提前相应天数的 09:00；按时段的开始的加 \"from \"，如 \"from 09:00\"，按可做时间的加 \"start \"，如 \"start 1d 20:00\"；null 或 [] 表示不附带；未提供则不修改"
    )]
    pub remind_dated: Option<Option<RemindText>>,
    #[schemars(with = "Option<String>", description = "日历中一周的第一天：monday（默认）或 sunday；未提供则不修改")]
    pub week_start: Option<WeekStart>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<String>",
        description = "日历的时间轴显示从几点到几点，整点，如 \"8-22\"，其余的钟点收起；null 恢复为全天（默认）；未提供则不修改"
    )]
    pub time_grid_hours: Option<Option<Hours>>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<String>",
        description = "固定的时区，IANA 名，如 Asia/Shanghai：今天、逾期、提醒和所有时间在每台设备上都按它算，设备和它的时区不同时才需要；null 恢复为跟随设备（默认）；未提供则不修改"
    )]
    pub time_zone: Option<Option<TimeZone>>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<String>",
        description = "节假日插件标出哪个地区的节假日，“每个法定工作日”重复也按该地区的放假计算：地区代码 CN（中国大陆，默认）、HK、MO、TW、SG、MY、JP、KR、TH、VN、ID、PH、IN、AE、US、CA、MX、BR、GB、IE、FR、DE、IT、ES、NL、CH、SE、RU、AU、NZ；null 恢复默认；未提供则不修改"
    )]
    pub holiday_region: Option<Option<Region>>,
    #[schemars(
        description = "倒数日插件启用时，所有事项行的截止时间都显示为剩余天数（“剩余 20 天”“逾期 3 天”），不只是开了倒数日的标签的，默认 false"
    )]
    pub countdown_all: Option<bool>,
    #[schemars(with = "Option<u8>", description = "文件夹中最近完成的几项划掉后保留在原处，0–20，默认 0", range(max = 20))]
    pub keep_done: Option<KeepDone>,
    #[schemars(
        with = "Option<u16>",
        description = "改动记录保留几天：7、30、90（默认）、180 或 365；更早的改动不能再撤销，删掉的事项、文件夹和附件也找不回来，改短时先和用户确认；未提供则不修改"
    )]
    pub log_days: Option<LogDays>,
    #[schemars(
        description = "有先后关系的一串事项全部结束前，做完的在哪里保留在原处：folders 仅文件夹中（默认），all 文件夹和“接下来”中，none 都不保留；未提供则不修改"
    )]
    pub keep_chains: Option<KeepChains>,
    #[schemars(description = "重复事项当天做过后，下一次等到第二天再列入“接下来”和 next；默认 false，做完立即列出下一次；未提供则不修改")]
    pub rest_repeats: Option<bool>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<String>",
        description = "快速添加栏固定放入的文件夹路径，/ 即根目录；null 恢复为使用上次选择的；未提供则不修改"
    )]
    pub add_to: Option<Option<String>>,
    #[schemars(
        with = "Option<String>",
        description = "新建事项未指定位置时排在所在文件夹的最前 top（默认）还是最后 bottom，界面、命令行和 agent 新建的均适用；未提供则不修改"
    )]
    pub new_tasks: Option<NewTasks>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<Vec<String>>",
        description = "不在“接下来”中显示的文件夹路径，连同子文件夹，next 中也不列出（筛选时选择了它或其中的文件夹除外）；整组替换原有的，[] 或 null 表示全部显示；未提供则不修改"
    )]
    pub hidden_from_next: Option<Option<Vec<String>>>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<Vec<String>>",
        description = "日历和 agenda 中仅列出我的事项的共享的文件夹路径：其余共享的文件夹中交给别人的、只读文件夹中的也列出；整组替换原有的，[] 或 null 表示全部列出；未提供则不修改"
    )]
    pub calendar_only_mine: Option<Option<Vec<String>>>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(
        with = "Option<Vec<TidyPromptInput>>",
        description = "“AI 整理事项”中的快捷指令，按显示顺序，整体替换原有的，最多 50 条；[] 表示全部清空；null 恢复为自带的“整理标题和描述”；未提供则不修改"
    )]
    pub tidy_prompts: Option<Option<QuickPrompts>>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(description = "保存的筛选，按显示顺序，整体替换原有的，最多 20 个；[] 或 null 表示全部清空；未提供则不修改")]
    pub filters: Option<Option<Vec<FilterArg>>>,
    #[schemars(
        with = "Option<String>",
        description = "AI 整理时模型看过的图片在整理后是否保留：keep 附在事项上，drop 删除，auto（默认）由模型判断，照片、票据等保留，仅含文字的截图删除；未提供则不修改"
    )]
    pub ai_pictures: Option<AiPictures>,
}

/// A kept filter as an agent gives it: folders by path.
#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct FilterArg {
    #[schemars(with = "String", description = "名称，不超过 20 字，不能重名")]
    pub name: FilterName,
    #[serde(default)]
    #[schemars(description = "true：显示为 App 中的一页，在每台设备的左栏和“更多”里；默认 false")]
    pub page: bool,
    #[schemars(
        with = "Option<String>",
        description = "仅查看这样截止的事项：today 已逾期和今天的，tomorrow 仅明天的，week 已逾期、今天和 7 天内的，none 没有截止的"
    )]
    pub due: Option<FilterDue>,
    #[schemars(with = "Option<u16>", description = "due 为 week 时改为多少天内的，1 到 365，默认 7")]
    pub days: Option<FilterDays>,
    #[serde(default)]
    #[schemars(description = "true：没有截止的也查看，与 due（none 除外）同时提供")]
    pub undated: bool,
    #[serde(default)]
    #[schemars(description = "仅查看这些文件夹（含子文件夹）中的事项，路径如 /工作；未提供即全部文件夹")]
    pub folders: Vec<String>,
    #[serde(default)]
    #[schemars(description = "true：不含子文件夹，仅查看直接放在 folders 中的事项；未提供 folders 时为根目录中的，即还没归类的（收集箱）")]
    pub direct: bool,
    #[serde(default)]
    #[schemars(description = "true：仅查看标了星的事项")]
    pub starred: bool,
    #[serde(default)]
    #[schemars(with = "Vec<String>", description = "仅查看带其中任一标签的事项")]
    pub tags: Vec<Tag>,
    #[serde(default)]
    #[schemars(
        with = "BTreeMap<String, Vec<String>>",
        description = "仅查看带插件小标签的事项：键是插件 ID，值是小标签的文字，同一插件满足其一"
    )]
    pub badges: BTreeMap<PluginId, Vec<BadgeText>>,
    #[serde(default)]
    #[schemars(
        description = "不看这些文件夹（含子文件夹）中的事项，路径同 folders；事项按离它最近的、folders 或 except_folders 里的文件夹算，所以 folders 里的文件夹里面能去掉一个，如 folders [\"/\"]、except_folders [\"/天气\"] 是除了天气都看"
    )]
    pub except_folders: Vec<String>,
    #[serde(default)]
    #[schemars(with = "Vec<String>", description = "不看带其中任一标签的事项")]
    pub except_tags: Vec<Tag>,
    #[serde(default)]
    #[schemars(with = "BTreeMap<String, Vec<String>>", description = "不看带这些插件小标签的事项，写法同 badges")]
    pub except_badges: BTreeMap<PluginId, Vec<BadgeText>>,
    #[serde(default)]
    #[schemars(description = "true：须带 tags 中的全部标签，而不是任一个")]
    pub every_tag: bool,
    #[schemars(
        with = "Option<String>",
        description = "只用于显示为页面的筛选：ready 仅查看可做的，waiting 仅查看还不能做的（等前置完成或未到可做时间）；未提供则都看"
    )]
    pub state: Option<FilterState>,
    #[schemars(description = "按负责人，仅共享的文件夹里的事项有：me 为我负责的，nobody 为无人负责的，或某人的用户名")]
    pub assignee: Option<String>,
    #[schemars(with = "Option<u16>", description = "仅查看这么多天没有改动过的事项，1 到 365")]
    pub idle: Option<IdleDays>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TagArgs {
    #[schemars(with = "String", description = "标签，如 早上")]
    pub name: Tag,
    #[schemars(with = "Option<String>", description = "改为此名称：我能编辑的事项上均修改；改为已有的标签即合并")]
    pub rename: Option<Tag>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(with = "Option<String>", description = "移入该分组，排在该组最后；null 移到未分组；未提供则不修改")]
    pub group: Option<Option<TagGroup>>,
    #[schemars(with = "Option<String>", description = "排到该标签之前，并进入其分组；不能与 group 同时提供")]
    pub before: Option<Tag>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(with = "Option<String>", description = "颜色，取值同 style 的 color；null 恢复默认；未提供则不修改")]
    pub color: Option<Option<FolderColor>>,
    #[schemars(description = "在月历上标出：带该标签的事项截止当天，在日期下方显示标签名（纪念日、生日）；未提供则不修改")]
    pub mark: Option<bool>,
    #[schemars(description = "倒数日：带该标签的事项截止时间显示为剩余天数，不论设置中的倒数日是否开启；未提供则不修改")]
    pub countdown: Option<bool>,
    #[serde(default)]
    #[schemars(description = "从我能编辑的事项上移除该标签，连同颜色和标记；不能与其他参数同时提供")]
    pub delete: bool,
}

/// What a quick instruction looks like to an agent; it is read as `QuickPrompts`, which checks it.
#[derive(JsonSchema)]
#[expect(dead_code, reason = "only its schema is used")]
pub struct TidyPromptInput {
    #[schemars(description = "标签上显示的名称，不超过 20 字")]
    pub name: String,
    #[schemars(description = "点按时填入整理要求的内容")]
    pub text: String,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CopyArgs {
    /// Under its name while only one could be given, too.
    #[serde(default, alias = "task", deserialize_with = "one_or_more")]
    #[schemars(description = "要复制的事项编号，几项一起复制时它们之间的依赖也复制；与 folder 必须提供且仅提供一个")]
    pub tasks: Vec<TaskRef>,
    #[schemars(description = "要复制的文件夹路径；与 tasks 必须提供且仅提供一个")]
    pub folder: Option<String>,
    #[schemars(
        description = "副本放入的已有文件夹（排在最后），/ 即根目录；未提供时，事项的副本在原文件夹中，文件夹的副本与原文件夹同级（他人共享给我的文件夹的副本在根目录）"
    )]
    pub to: Option<String>,
    #[schemars(description = "文件夹副本的名称，仅用于文件夹；未提供时用原名，已有同名的则命名为“原名 副本”“原名 副本 2”……")]
    pub name: Option<String>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DeleteArgs {
    #[serde(default)]
    #[schemars(description = "要删除的事项编号")]
    pub tasks: Vec<TaskRef>,
    #[serde(default)]
    #[schemars(description = "要删除的文件夹路径，其中的内容一并删除")]
    pub folders: Vec<String>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DepAddArgs {
    #[schemars(description = "前置事项的编号")]
    pub before: Option<TaskRef>,
    #[schemars(description = "后续事项的编号")]
    pub after: Option<TaskRef>,
    #[serde(default)]
    #[schemars(description = "代替 before 和 after：至少两项，按先后连成一串，每一项须等前一项完成；已经连着的不重复连")]
    pub tasks: Vec<TaskRef>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DepArgs {
    #[schemars(description = "前置事项的编号")]
    pub before: TaskRef,
    #[schemars(description = "后续事项的编号")]
    pub after: TaskRef,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ShareArgs {
    #[schemars(description = "自己的文件夹路径")]
    pub folder: String,
    #[schemars(description = "共享给这些人：填写他们登录用的用户名", length(min = 1))]
    pub users: Vec<String>,
    #[schemars(description = "只读：仅可查看，不能修改；未提供则可查看和修改。已是成员的改为此权限")]
    #[serde(default)]
    pub view: bool,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct UnshareArgs {
    #[schemars(description = "共享的文件夹的路径")]
    pub folder: String,
    #[serde(default)]
    #[schemars(description = "要移除的成员的用户名；共享人未提供则停止共享，成员未提供则自己退出")]
    pub users: Vec<String>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ApplyArgs {
    pub plan: Plan,
    #[serde(default)]
    #[schemars(description = "仅预览将发生的变化，不保存")]
    pub dry_run: bool,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Plan {
    #[schemars(description = about::FOLDER)]
    pub folder: Option<String>,
    #[schemars(length(min = 1))]
    pub tasks: Vec<PlanTask>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PlanTask {
    #[serde(rename = "ref")]
    #[schemars(rename = "ref", description = "计划内的临时名称，供 after、before 引用；不可重复")]
    pub name: Option<String>,
    #[schemars(with = "String", description = about::TITLE)]
    pub title: Title,
    #[schemars(with = "Option<String>", description = about::DESCRIPTION)]
    pub description: Option<Description>,
    #[schemars(
        description = "文件夹：相对于计划的 folder，以 / 开头则为完整路径，以 @ 开头则为别人共享的文件夹（如 @alice/装修）；不存在时一并新建"
    )]
    pub folder: Option<String>,
    #[schemars(with = "Option<String>", description = about::START)]
    pub start: Option<WhenText>,
    #[schemars(with = "Option<String>", description = about::DUE)]
    pub due: Option<DueText>,
    #[schemars(with = "Option<String>", description = about::DUE_AFTER)]
    pub due_after: Option<DueAfterText>,
    #[schemars(with = "Option<RemindInput>", description = about::REMIND)]
    pub remind: Option<RemindText>,
    #[schemars(with = "Option<String>", description = about::REPEAT)]
    pub repeat: Option<RepeatText>,
    #[schemars(with = "Option<String>", description = about::REPEAT_FROM)]
    pub repeat_from: Option<RepeatFrom>,
    #[schemars(with = "Option<String>", description = about::REPEAT_UNTIL)]
    pub repeat_until: Option<Date>,
    #[serde(default)]
    #[schemars(description = "负责人的用户名：仅共享的文件夹中可设")]
    pub assign: Vec<String>,
    #[serde(default)]
    #[schemars(with = "Vec<String>", description = about::TAGS)]
    pub tags: Vec<Tag>,
    #[serde(default)]
    #[schemars(description = "true：标星，标出重要的事项")]
    pub starred: bool,
    #[serde(default)]
    #[schemars(description = "前置：计划中的 ref，或已有事项的编号")]
    pub after: Vec<PlanRef>,
    #[serde(default)]
    #[schemars(description = "后续：计划中的 ref，或已有事项的编号")]
    pub before: Vec<PlanRef>,
}

/// A task in a plan: an existing task by number (`42`, `"#42"` or `"@alice#42"`), or a planned one by
/// `ref`.
#[derive(Clone, Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum PlanRef {
    Number(i64),
    Name(String),
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DeviceArgs {
    #[schemars(description = "设备的名称或 ID，见 devices；有多台同名设备时用 ID")]
    pub device: String,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(with = "Option<String>", description = "新名称；null 改回设备自己的名称；未提供则不修改")]
    pub name: Option<Option<DeviceName>>,
    #[serde(default, deserialize_with = "nullable")]
    #[schemars(with = "Option<String>", description = "备注，最多 100 字，如“办公室的电脑”；null 去掉；未提供则不修改")]
    pub note: Option<Option<DeviceNote>>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct LockArgs {
    #[schemars(description = "设备的名称或 ID，见 devices；有多台同名设备时用 ID")]
    pub device: String,
    #[serde(default)]
    #[schemars(description = "true 时解锁，未提供时锁定")]
    pub unlock: bool,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct EnableArgs {
    #[schemars(description = "插件的 ID 或名称，见 plugins，如 lunar 或“农历”")]
    pub plugin: String,
    #[schemars(
        description = "在哪些设备上启用：all 所有设备、phones 所有手机、computers 所有电脑、none 停用，或一台设备的名称或 ID、几台的列表（见 devices）；all、phones、computers 包括以后登录的设备"
    )]
    pub on: OnArg,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AutoUpdateArgs {
    #[schemars(description = "从 GitHub 安装的插件的 ID 或名称，见 plugins")]
    pub plugin: String,
    #[schemars(description = "是否每天自动更新；false 时有新版本由用户在详情页同意后更新")]
    pub on: bool,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PluginAiArgs {
    #[schemars(description = "安装的插件的 ID 或名称，见 plugins")]
    pub plugin: String,
    #[schemars(description = "confirm 先给用户确认（默认），run 直接执行，off 不使用")]
    #[serde(rename = "use")]
    pub ai: AiUse,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ScopeArgs {
    #[schemars(description = "插件的 ID 或名称，见 plugins")]
    pub plugin: String,
    #[schemars(description = "插件能读写的文件夹的路径（连同子文件夹），如 [\"/工作\"]；不给时为所有事项")]
    pub folders: Option<Vec<String>>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct InstallArgs {
    #[schemars(description = "插件包 plugin.zip 的 base64，最多 20 MB：从文件安装。和 repo 只给一个")]
    pub data: Option<String>,
    #[schemars(description = "GitHub 仓库，“所有者/仓库名”或仓库的地址：安装它最新的 Release。和 data 只给一个")]
    pub repo: Option<String>,
    #[schemars(
        description = "在哪些设备上启用，写法同 enable 的 on；不填时新装的按插件适配的设备，只应在一台设备上运行的先不启用；更新的保持原样"
    )]
    pub on: Option<OnArg>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RollbackArgs {
    #[schemars(description = "插件的 ID 或名称，见 plugins")]
    pub plugin: String,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct UninstallArgs {
    #[schemars(
        description = "插件的 ID 或名称，见 plugins；内置插件不能删除，只能用 enable 停用；删除了、留着数据的用它的 ID，删掉留着的数据"
    )]
    pub plugin: String,
    #[schemars(description = "为 true 时留着插件的数据，重新安装后接着用；默认一起删除。小标签总是一起去掉")]
    pub keep_data: Option<bool>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RunArgs {
    #[schemars(description = "安装了的插件的 ID 或名称，见 plugins")]
    pub plugin: String,
    #[schemars(description = "动作的 ID，见 plugins")]
    pub action: String,
    #[serde(default)]
    #[schemars(description = "动作的参数，照 plugins 里这个动作的 params；没有参数的不给")]
    pub args: serde_json::Map<String, serde_json::Value>,
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum OnArg {
    One(String),
    Some(Vec<String>),
}

#[derive(Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct UndoArgs {
    #[schemars(description = "批次号")]
    pub batch: i64,
}

/// Tells a missing field (`None`) from an explicit `null` (`Some(None)`).
fn nullable<'de, D: Deserializer<'de>, T: Deserialize<'de>>(d: D) -> Result<Option<Option<T>>, D::Error> {
    Option::deserialize(d).map(Some)
}
