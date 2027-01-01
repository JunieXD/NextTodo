//! The settings that go with the account, the same on each of the user's devices
//! (docs/ui/settings.md#跟着账号的设置).

use std::collections::BTreeMap;
use std::sync::LazyLock;

use serde::{Deserialize, Deserializer, Serialize, Serializer};
use ts_rs::TS;

use super::{
    BadgeText, DefaultReminders, FilterPageId, FolderColor, FolderIcon, FolderId, JobText, Name, PlaceId, PluginId, SortBy, Tag, line,
    nullable,
};
use crate::holidays::Region;
use crate::{i18n, tr};

/// What the user has set: anything not set is the app's default.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(remote = "Self", deny_unknown_fields)]
#[ts(export)]
pub struct Prefs {
    /// The interface's language (docs/design/languages.md#用哪种); each device's system's unless set.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub language: Option<Language>,
    /// The reminders a task gets as it is given a due date.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub reminders: Option<DefaultReminders>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub accent: Option<Accent>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub theme: Option<Theme>,
    /// A plugin's theme, used where it can be; where it can't, `theme`, its base when it was picked
    /// (docs/design/plugins/theme.md).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub plugin_theme: Option<PluginThemeId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub week_start: Option<WeekStart>,
    /// Whether the calendar offers the time grid.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub time_grid: Option<bool>,
    /// The hours the time grid shows, the others folded away (docs/ui/calendar.md); the whole day unless set.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub time_grid_hours: Option<Hours>,
    /// Whose days off calendars mark while the holidays plugin is on (docs/design/repeat.md#其他地区);
    /// mainland China's unless set.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub holiday_region: Option<Region>,
    /// Whether tasks' marks are drawn in their folder's colour (docs/ui.md#事项的颜色).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub task_colors: Option<bool>,
    /// Whether, while the countdown plugin is on, every task row writes how many days are left till it is
    /// due rather than the date, not only those of tags that do (docs/design/plugins.md#内置插件); off by
    /// default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub countdown_all: Option<bool>,
    /// How many of a folder's most recently completed tasks stay in its list.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub keep_done: Option<KeepDone>,
    /// For how many days the change log keeps what is done (docs/design/history.md); 90 unless set.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub log_days: Option<LogDays>,
    /// Whether ended tasks linked by dependencies, directly or through others, to one not ended stay in place until all
    /// of them have ended (docs/ui/settings.md): in folders and “接下来”, or nowhere; by default in folders alone.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub keep_chains: Option<bool>,
    /// Whether a repeating task done today is out of “接下来” until tomorrow, where its next time is a later day's; listed
    /// again at once by default (docs/design.md#接下来).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub rest_repeats: Option<bool>,
    /// The folder the quick add bars put a task in until another is picked, fixed in the settings.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub add_to: Option<AddTo>,
    /// Where a task made with no place given goes in its folder's list (docs/ui/settings.md).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub new_tasks: Option<NewTasks>,
    /// How the root lists its tasks, as a folder's `sort_by`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub root_sort_by: Option<SortBy>,
    /// The root's name as the interface shows it, `根目录` unless set: not a path, nor what AI or agents are told
    /// (docs/ui.md#文件夹的颜色和图标).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub root_name: Option<Name>,
    /// The colour of the root's icon, which its tasks don't take: a folder's goes to those inside it, the
    /// root's would to all.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub root_color: Option<FolderColor>,
    /// The root's icon, its own unless set.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub root_icon: Option<FolderIcon>,
    /// The folders whose tasks, those in their subfolders too, are not in “接下来” unless picked from within
    /// (docs/design.md#接下来).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub hidden_from_next: Option<Vec<FolderId>>,
    /// The shared folders whose tasks are on the user's calendars only if they are theirs to do
    /// (docs/design/sharing.md).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub calendar_only_mine: Option<Vec<FolderId>>,
    /// The requests a tidying can be started with, picked by name (docs/ai.md#整理文件夹).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub tidy_prompts: Option<QuickPrompts>,
    /// The requests a recap's report can be asked with, as `tidy_prompts` (docs/ai.md#回顾总结).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub recap_prompts: Option<QuickPrompts>,
    /// What becomes of the pictures the model saw once a request is organized (docs/ai.md#附件).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub ai_pictures: Option<AiPictures>,
    /// The user's colours and marks for tags (docs/design/tags.md#颜色和日历标记).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub tag_styles: Option<TagStyles>,
    /// The filters kept to be picked by name (docs/design/tags.md#保存的筛选).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub filters: Option<Filters>,
    /// The time zone all goes by, whichever the devices are in (docs/design/dates.md#时区); none while each
    /// goes by its own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub fixed_time_zone: Option<TimeZone>,
    /// Where the device last opened is, for the server to know the user's time with no zone fixed
    /// (docs/design/push.md#什么时候发).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub time_zone: Option<TimeZone>,
    /// The language the system of the device opened last has, for what the server writes while
    /// `language` follows the systems (docs/design/languages.md#用哪种).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub system_language: Option<Language>,
}

/// Read as older versions kept them too: their switches for the lunar days and the days off are the
/// plugins' now, and theirs for every task's countdown is the countdown plugin's “所有事项”
/// (docs/design/plugins.md#内置插件).
impl<'de> Deserialize<'de> for Prefs {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let mut kept = serde_json::Map::deserialize(d)?;
        kept.remove("lunar");
        kept.remove("holidays");
        if let Some(all) = kept.remove("countdown") {
            kept.insert("countdown_all".into(), all);
        }
        Prefs::deserialize(serde_json::Value::Object(kept)).map_err(serde::de::Error::custom)
    }
}

impl Serialize for Prefs {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        Prefs::serialize(self, s)
    }
}

impl Prefs {
    /// Where the user is, as far as the server knows: the zone they fixed, else that of the device they opened last.
    pub fn zone(&self) -> Option<&TimeZone> {
        self.fixed_time_zone.as_ref().or(self.time_zone.as_ref())
    }

    /// Whose days off a 每个法定工作日 set now goes by (docs/design/repeat.md#其他地区).
    pub fn region(&self) -> Region {
        self.holiday_region.unwrap_or(Region::CHINA)
    }

    /// The user's quick instructions, or until they change them, the one the app comes with, in the
    /// language spoken.
    pub fn tidy_prompts(&self) -> &[QuickPrompt] {
        static BUILT_IN: LazyLock<BuiltInPrompts> =
            LazyLock::new(|| serde_json::from_str(include_str!("tidy-prompts.json")).expect("the built-in ones are valid"));
        let built_in = match i18n::speaking() {
            Language::Zh => &BUILT_IN.zh,
            Language::En => &BUILT_IN.en,
        };
        &self.tidy_prompts.as_ref().unwrap_or(built_in).0
    }

    /// These with those a backup brings (docs/local/backup.md#导入): each not set here, and, of the lists that go with its
    /// folders and tags, what is not in them.
    pub fn joined(self, backup: Prefs) -> Prefs {
        let folders = |mut here: Vec<FolderId>, more: Vec<FolderId>| {
            for f in more {
                if !here.contains(&f) {
                    here.push(f);
                }
            }
            here
        };
        Prefs {
            language: self.language.or(backup.language),
            reminders: self.reminders.or(backup.reminders),
            accent: self.accent.or(backup.accent),
            // A plugin's is used in place of `theme`: not in place of one picked here.
            plugin_theme: if self.theme.is_none() { self.plugin_theme.or(backup.plugin_theme) } else { self.plugin_theme },
            theme: self.theme.or(backup.theme),
            week_start: self.week_start.or(backup.week_start),
            time_grid: self.time_grid.or(backup.time_grid),
            time_grid_hours: self.time_grid_hours.or(backup.time_grid_hours),
            holiday_region: self.holiday_region.or(backup.holiday_region),
            task_colors: self.task_colors.or(backup.task_colors),
            countdown_all: self.countdown_all.or(backup.countdown_all),
            keep_done: self.keep_done.or(backup.keep_done),
            log_days: self.log_days.or(backup.log_days),
            keep_chains: self.keep_chains.or(backup.keep_chains),
            rest_repeats: self.rest_repeats.or(backup.rest_repeats),
            add_to: self.add_to.or(backup.add_to),
            new_tasks: self.new_tasks.or(backup.new_tasks),
            root_sort_by: self.root_sort_by.or(backup.root_sort_by),
            root_name: self.root_name.or(backup.root_name),
            root_color: self.root_color.or(backup.root_color),
            root_icon: self.root_icon.or(backup.root_icon),
            hidden_from_next: both(self.hidden_from_next, backup.hidden_from_next, folders),
            calendar_only_mine: both(self.calendar_only_mine, backup.calendar_only_mine, folders),
            tidy_prompts: self.tidy_prompts.or(backup.tidy_prompts),
            recap_prompts: self.recap_prompts.or(backup.recap_prompts),
            ai_pictures: self.ai_pictures.or(backup.ai_pictures),
            tag_styles: both(self.tag_styles, backup.tag_styles, TagStyles::joined),
            filters: both(self.filters, backup.filters, Filters::joined),
            fixed_time_zone: self.fixed_time_zone.or(backup.fixed_time_zone),
            time_zone: self.time_zone.or(backup.time_zone),
            system_language: self.system_language.or(backup.system_language),
        }
    }
}

/// The two `joined`, where there are two.
fn both<T>(a: Option<T>, b: Option<T>, joined: impl FnOnce(T, T) -> T) -> Option<T> {
    match (a, b) {
        (Some(a), Some(b)) => Some(joined(a, b)),
        (a, b) => a.or(b),
    }
}

text_enum!(
    /// An accent from the presets (docs/ui.md#颜色).
    AccentPreset { Emerald = "emerald", Lime = "lime", Cyan = "cyan", Blue = "blue", Indigo = "indigo", Purple = "purple", Pink = "pink", Gray = "gray" }
);

text_enum!(
    /// A language the interface is written in (docs/design/languages.md).
    Language { Zh = "zh", En = "en" }
);

/// The day the calendars' weeks start on (docs/ui/calendar.md): how they are laid out, not what a week is
/// in repeats and dates written out, which start on Monday everywhere.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum WeekStart {
    Monday,
    Sunday,
}

/// The whole look of the apps, not only their colours (docs/ui/themes.md).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Theme {
    #[default]
    Default,
    Plain,
    Paper,
    Glass,
}

/// Which plugin's theme, by the plugin's ID and the theme's.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct PluginThemeId {
    pub plugin: PluginId,
    pub theme: PlaceId,
}

/// What becomes of the pictures the model saw once a request is organized: put with the tasks like
/// the other attachments, deleted, or put only where the model says, the others deleted.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum AiPictures {
    Keep,
    Drop,
    #[default]
    Auto,
}

/// The accent colour: a preset by its name, one of the user's own, `#rrggbb`, or `system`, that of the system of the device it is picked
/// on (docs/ui.md#跟随壁纸和系统).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(try_from = "String", into = "String")]
#[ts(export, type = "string")]
pub enum Accent {
    Preset(AccentPreset),
    System,
    Own([u8; 3]),
}

impl TryFrom<String> for Accent {
    type Error = String;

    fn try_from(s: String) -> Result<Self, String> {
        if let Some(hex) = s.strip_prefix('#').filter(|h| h.len() == 6 && h.bytes().all(|b| b.is_ascii_hexdigit())) {
            let byte = |i: usize| u8::from_str_radix(&hex[i..i + 2], 16).expect("hex digits");
            return Ok(Self::Own([byte(0), byte(2), byte(4)]));
        }
        if s == "system" {
            return Ok(Self::System);
        }
        AccentPreset::ALL
            .iter()
            .find(|p| p.as_str() == s)
            .map(|&p| Self::Preset(p))
            .ok_or_else(|| tr!("主题色须为预设之一、system，或 # 加六位十六进制数"))
    }
}

impl From<Accent> for String {
    fn from(a: Accent) -> String {
        match a {
            Accent::Preset(p) => p.as_str().to_owned(),
            Accent::System => "system".to_owned(),
            Accent::Own([r, g, b]) => format!("#{r:02x}{g:02x}{b:02x}"),
        }
    }
}

/// How many recently completed tasks stay in a folder's list: 0–20.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(try_from = "u8", into = "u8")]
#[ts(export, type = "number")]
pub struct KeepDone(u8);

impl TryFrom<u8> for KeepDone {
    type Error = String;

    fn try_from(n: u8) -> Result<Self, Self::Error> {
        if n <= 20 { Ok(KeepDone(n)) } else { Err(tr!("保留最近完成的事项最多 20 项")) }
    }
}

impl From<KeepDone> for u8 {
    fn from(k: KeepDone) -> u8 {
        k.0
    }
}

/// For how many days the change log keeps what is done, and with it what undoing brings back: a week, one, three or six months, or a year.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(try_from = "u16", into = "u16")]
#[ts(export, type = "7 | 30 | 90 | 180 | 365")]
pub struct LogDays(u16);

impl LogDays {
    pub const ALL: [LogDays; 5] = [LogDays(7), LogDays(30), LogDays(90), LogDays(180), LogDays(365)];
}

impl Default for LogDays {
    fn default() -> Self {
        LogDays(90)
    }
}

impl TryFrom<u16> for LogDays {
    type Error = String;

    fn try_from(n: u16) -> Result<Self, Self::Error> {
        Self::ALL.into_iter().find(|d| d.0 == n).ok_or_else(|| tr!("改动记录的保留天数须为 7、30、90、180 或 365"))
    }
}

impl From<LogDays> for u16 {
    fn from(d: LogDays) -> u16 {
        d.0
    }
}

/// Where new tasks go: before the others in their folder, or after them.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum NewTasks {
    #[default]
    Top,
    Bottom,
}

/// The folder fixed for the quick add bars; `null` is the root.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct AddTo {
    #[schemars(transform = super::or_null)]
    pub folder: Option<FolderId>,
}

text_type!(
    /// From an hour of the day to a later one, both on the hour: `8-22`.
    Hours,
    |s| {
        let hour = |h: &str| h.trim().trim_end_matches(":00").parse::<u8>().ok();
        match s.split_once(['-', '–']).map(|(from, to)| (hour(from), hour(to))) {
            Some((Some(from), Some(to))) if from < to && to <= 24 => Ok(format!("{from}-{to}")),
            _ => Err(tr!("“{{s}}”不是钟点范围，应如 8-22", s = s)),
        }
    }
);

text_type!(
    /// A time zone's name in the IANA database, such as `Asia/Shanghai`, as devices give it.
    TimeZone,
    |s| {
        if !s.is_empty() && s.len() <= 64 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"/_+-".contains(&b)) {
            Ok(s)
        } else {
            Err(tr!("时区“{{s}}”不是 IANA 时区名", s = s))
        }
    }
);
text_type!(
    /// A quick instruction's name, on its chip.
    PromptName,
    |s| line(s, || tr!("名字"), 20)
);
text_type!(
    /// What a quick instruction puts in the request: as a tidying's request may be, but not empty.
    PromptText,
    |s| if s.trim().is_empty() { Err(tr!("内容不能为空")) } else { JobText::try_from(s).map(String::from) }
);

/// A request for a tidying or a recap's report kept to be put in by its name.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct QuickPrompt {
    pub name: PromptName,
    pub text: PromptText,
}

const MAX_QUICK_PROMPTS: usize = 50;

/// The user's quick instructions of one kind, in the order shown; none at all once they have deleted each.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(try_from = "Vec<QuickPrompt>")]
#[ts(export)]
pub struct QuickPrompts(Vec<QuickPrompt>);

/// The quick instructions of a kind the app comes with, in each language it speaks; the user's until
/// they change them.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BuiltInPrompts {
    zh: QuickPrompts,
    en: QuickPrompts,
}

impl TryFrom<Vec<QuickPrompt>> for QuickPrompts {
    type Error = String;

    fn try_from(v: Vec<QuickPrompt>) -> Result<Self, String> {
        if v.len() > MAX_QUICK_PROMPTS {
            Err(tr!("快捷指令最多 {{MAX_QUICK_PROMPTS}} 条", MAX_QUICK_PROMPTS = MAX_QUICK_PROMPTS))
        } else {
            Ok(Self(v))
        }
    }
}

/// How the user shows a tag: in which of their groups, in a colour, whether the days its tasks are due on
/// are marked on the month calendar, and whether its tasks are due in so many days rather than on a date
/// (docs/design/tags.md#颜色和日历标记); where it is among them, the order of the tags.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct TagStyle {
    pub name: Tag,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub group: Option<TagGroup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub color: Option<FolderColor>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub mark: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub countdown: bool,
}

impl TagStyle {
    fn bare(name: &Tag) -> TagStyle {
        TagStyle { name: name.clone(), group: None, color: None, mark: false, countdown: false }
    }
}

text_type!(
    /// A group of the user's tags (docs/design/tags.md#分组和顺序).
    TagGroup,
    |s| line(s, || tr!("分组名"), 20)
);

/// Where a tag goes among the others: just before one, into its group, or last in a group.
pub enum TagPlace {
    Before(Tag),
    Last(Option<TagGroup>),
}

const MAX_TAG_STYLES: usize = 200;

/// The tags the user has styled, each once.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(try_from = "Vec<TagStyle>")]
#[ts(export)]
pub struct TagStyles(Vec<TagStyle>);

impl TagStyles {
    pub fn get(&self) -> &[TagStyle] {
        &self.0
    }

    /// As they are once tag `from` is renamed `to`, or with none deleted: its style goes to the new
    /// name where it was, unless that has a group, a colour or a mark of its own
    /// (docs/design/tags.md#颜色和日历标记).
    pub fn renamed(&self, from: &Tag, to: Option<&Tag>) -> TagStyles {
        let own = |s: &TagStyle| s.group.is_some() || s.color.is_some() || s.mark || s.countdown;
        let to = to.filter(|to| self.0.iter().any(|s| s.name == *from) && !self.0.iter().any(|s| s.name == **to && own(s)));
        let kept = self.0.iter().filter_map(|s| {
            if s.name == *from {
                to.map(|to| TagStyle { name: to.clone(), ..s.clone() })
            } else if Some(&s.name) == to {
                None
            } else {
                Some(s.clone())
            }
        });
        TagStyles(kept.collect())
    }

    /// With those of `more` for the tags not styled here, as far as there is room.
    fn joined(mut self, more: TagStyles) -> TagStyles {
        for style in more.0 {
            match self.0.iter().position(|s| s.name == style.name) {
                Some(i) if self.0[i] == TagStyle::bare(&style.name) => self.0[i] = style,
                None if self.0.len() < MAX_TAG_STYLES => self.0.push(style),
                _ => {}
            }
        }
        self
    }

    /// With tag `name` in the colour `color` gives, marked and counting down as `mark` and `countdown` say,
    /// where given; kept with none of them too, as a tag made before any task has it
    /// (docs/design/tags.md#标签是什么).
    pub fn styled(
        &self,
        name: &Tag,
        color: Option<Option<FolderColor>>,
        mark: Option<bool>,
        countdown: Option<bool>,
    ) -> Result<TagStyles, String> {
        let was = self.0.iter().find(|s| s.name == *name);
        let style = TagStyle {
            name: name.clone(),
            group: was.and_then(|s| s.group.clone()),
            color: color.unwrap_or_else(|| was.and_then(|s| s.color)),
            mark: mark.unwrap_or_else(|| was.is_some_and(|s| s.mark)),
            countdown: countdown.unwrap_or_else(|| was.is_some_and(|s| s.countdown)),
        };
        let mut kept = self.0.clone();
        match kept.iter_mut().find(|s| s.name == *name) {
            Some(s) => *s = style,
            None => kept.push(style),
        }
        kept.try_into()
    }

    /// With tag `name` moved `to` its place (docs/design/tags.md#分组和顺序); the tag it goes before kept
    /// here too, should it not be yet.
    pub fn placed(&self, name: &Tag, to: &TagPlace) -> Result<TagStyles, String> {
        let mut kept: Vec<TagStyle> = self.0.iter().filter(|s| s.name != *name).cloned().collect();
        let mut style = self.0.iter().find(|s| s.name == *name).cloned().unwrap_or_else(|| TagStyle::bare(name));
        let at = match to {
            TagPlace::Before(other) if other == name => return Err(tr!("不能排到自己前面")),
            TagPlace::Before(other) => {
                let at = kept.iter().position(|s| s.name == *other).unwrap_or_else(|| {
                    kept.push(TagStyle::bare(other));
                    kept.len() - 1
                });
                style.group = kept[at].group.clone();
                at
            }
            TagPlace::Last(group) => {
                style.group = group.clone();
                kept.iter().rposition(|s| s.group == *group).map_or(kept.len(), |i| i + 1)
            }
        };
        kept.insert(at, style);
        kept.try_into()
    }
}

impl TryFrom<Vec<TagStyle>> for TagStyles {
    type Error = String;

    fn try_from(v: Vec<TagStyle>) -> Result<Self, String> {
        if v.len() > MAX_TAG_STYLES {
            Err(tr!("设置中的标签最多 {{MAX_TAG_STYLES}} 个", MAX_TAG_STYLES = MAX_TAG_STYLES))
        } else if v.iter().enumerate().any(|(i, s)| v[..i].iter().any(|t| t.name == s.name)) {
            Err(tr!("同一个标签只能设一次"))
        } else {
            Ok(Self(v))
        }
    }
}

text_type!(
    /// A kept filter's name.
    FilterName,
    |s| line(s, || tr!("名字"), 20)
);

text_enum!(
    /// By when what a filter picks is to be done, by the deadline each task is to make
    /// (docs/design/dates.md#后续的截止), as “接下来” groups them: today, or overdue; tomorrow; within 7 days, or as many as
    /// `FilterDays` says, today or overdue; or by none (docs/ui/next.md#接下来的筛选).
    FilterDue { Today = "today", Tomorrow = "tomorrow", Week = "week", Never = "none" }
);

/// How many days `FilterDue::Week` goes ahead where not 7: 1–365.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(try_from = "u16", into = "u16")]
#[ts(export, type = "number")]
pub struct FilterDays(u16);

impl TryFrom<u16> for FilterDays {
    type Error = String;

    fn try_from(n: u16) -> Result<Self, Self::Error> {
        if (1..=365).contains(&n) { Ok(FilterDays(n)) } else { Err(tr!("截止的天数须在 1 到 365 之间")) }
    }
}

impl From<FilterDays> for u16 {
    fn from(d: FilterDays) -> u16 {
        d.0
    }
}

/// What a filter picks by of when tasks are to be done: by `due`, `Week` going `days` ahead; with those of no deadline too if
/// `undated`.
#[derive(Clone, Copy, Debug)]
pub struct ByDue {
    pub due: FilterDue,
    pub days: Option<FilterDays>,
    pub undated: bool,
}

impl ByDue {
    /// Whether it picks by the days to come, not today's alone.
    pub fn ahead(self) -> bool {
        matches!(self.due, FilterDue::Tomorrow | FilterDue::Week)
    }
}

text_enum!(
    /// Of what a filter's page lists, what can be done now, or what can't yet (docs/ui/pages.md#更多条件).
    FilterState { Ready = "ready", Waiting = "waiting" }
);

/// For how many days nothing of a task was changed: 1–365.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(try_from = "u16", into = "u16")]
#[ts(export, type = "number")]
pub struct IdleDays(u16);

impl TryFrom<u16> for IdleDays {
    type Error = String;

    fn try_from(n: u16) -> Result<Self, Self::Error> {
        if (1..=365).contains(&n) { Ok(IdleDays(n)) } else { Err(tr!("没动过的天数须在 1 到 365 之间")) }
    }
}

impl From<IdleDays> for u16 {
    fn from(d: IdleDays) -> u16 {
        d.0
    }
}

/// Which tasks a filter on a device picks (docs/ui/next.md#接下来的筛选), as a kept `Filter` has it but
/// with no name: by the nearest of `folders` (`None` the root) and `except_folders`, each with the folders
/// inside it, all of them when none is ticked, or only what is right in those ticked, `direct`; of those, the
/// ones `starred` if it is set, with any of `tags`, any when none is, or `every_tag` all of them, and with any of the
/// `badges` of each plugin given; but none with any of `except_tags` or `except_badges`; and by who it is assigned to and
/// how long it was left alone.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct Picks {
    /// Only the tasks starred (docs/design/tags.md#星标).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub starred: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<Option<FolderId>>>", optional)]
    pub folders: Vec<Option<FolderId>>,
    /// Only what is right in `folders`, the root when none is, not in the folders inside them.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub direct: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<FolderId>>", optional)]
    pub except_folders: Vec<FolderId>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<Tag>>", optional)]
    pub tags: Vec<Tag>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<Tag>>", optional)]
    pub except_tags: Vec<Tag>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    #[ts(as = "Option<BTreeMap<PluginId, Vec<BadgeText>>>", optional)]
    pub badges: BTreeMap<PluginId, Vec<BadgeText>>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    #[ts(as = "Option<BTreeMap<PluginId, Vec<BadgeText>>>", optional)]
    pub except_badges: BTreeMap<PluginId, Vec<BadgeText>>,
    /// Those with all of `tags`, not any.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub every_tag: bool,
    /// Those assigned to this user, or, `null`, to nobody though they could be.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = super::or_null)]
    #[ts(as = "Option<Option<String>>", optional)]
    pub assignee: Option<Option<String>>,
    /// Those nothing of was changed in so many days.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub idle: Option<IdleDays>,
}

impl Picks {
    /// Whether it lets all tasks through.
    pub fn is_all(&self) -> bool {
        *self == Self::default()
    }
}

/// A filter kept to be picked by name, or shown as a page (docs/ui/pages.md#筛选页面): the tasks in some folders
/// and those inside them, all of them when none is given; and of those, the ones to be done by `due`, with any
/// of some tags, or with `every_tag` all of them, when any is given (docs/design/tags.md#筛选), and with any of the badges
/// given of each plugin (docs/design/plugins/runtime.md); and by the rest of a page's (docs/ui/pages.md#更多条件).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
#[ts(export)]
pub struct Filter {
    pub name: FilterName,
    /// Shown as a page, which each device knows by this as it arranges its own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub page: Option<FilterPageId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub due: Option<FilterDue>,
    /// How many days ahead `due` goes as `Week`, 7 unless given.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub days: Option<FilterDays>,
    /// With `due`, those of no deadline too.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub undated: bool,
    /// Only the tasks starred (docs/design/tags.md#星标).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub starred: bool,
    /// Those ticked, each with the folders inside it, `None` the root; none is all of them.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<Option<FolderId>>>", optional)]
    pub folders: Vec<Option<FolderId>>,
    /// Only what is right in `folders`, the root when none is, not in the folders inside them.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub direct: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<Tag>>", optional)]
    pub tags: Vec<Tag>,
    /// The texts of badges, by plugin; those of a plugin not on a device pick nothing there.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    #[ts(as = "Option<BTreeMap<PluginId, Vec<BadgeText>>>", optional)]
    pub badges: BTreeMap<PluginId, Vec<BadgeText>>,
    /// The folders taken out, each with those inside it; a task goes by the nearest ticked or taken out
    /// (docs/ui/next.md#接下来的筛选).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<FolderId>>", optional)]
    pub except_folders: Vec<FolderId>,
    /// Those with any of these left out.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<Tag>>", optional)]
    pub except_tags: Vec<Tag>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    #[ts(as = "Option<BTreeMap<PluginId, Vec<BadgeText>>>", optional)]
    pub except_badges: BTreeMap<PluginId, Vec<BadgeText>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub state: Option<FilterState>,
    /// Those with all of `tags`, not any.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub every_tag: bool,
    /// Those assigned to this user, or, `null`, to nobody though they could be.
    #[serde(default, deserialize_with = "nullable", skip_serializing_if = "Option::is_none")]
    #[schemars(transform = super::or_null)]
    #[ts(as = "Option<Option<String>>", optional)]
    pub assignee: Option<Option<String>>,
    /// Those nothing of was changed in so many days.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub idle: Option<IdleDays>,
}

impl Filter {
    /// By when what it picks is to be done.
    pub fn by_due(&self) -> Option<ByDue> {
        self.due.map(|due| ByDue { due, days: self.days, undated: self.undated })
    }

    /// What it picks, but for `due` and `state`.
    pub fn picks(&self) -> Picks {
        Picks {
            starred: self.starred,
            folders: self.folders.clone(),
            direct: self.direct,
            tags: self.tags.clone(),
            badges: self.badges.clone(),
            except_folders: self.except_folders.clone(),
            except_tags: self.except_tags.clone(),
            except_badges: self.except_badges.clone(),
            every_tag: self.every_tag,
            assignee: self.assignee.clone(),
            idle: self.idle,
        }
    }
}

const MAX_FILTERS: usize = 20;

/// The user's kept filters, in the order shown, each named once, no two the same page.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS, schemars::JsonSchema)]
#[serde(try_from = "Vec<Filter>")]
#[ts(export)]
pub struct Filters(Vec<Filter>);

impl Filters {
    pub fn get(&self) -> &[Filter] {
        &self.0
    }

    /// With those of `more` whose name and page are none's here, as far as there is room.
    fn joined(mut self, more: Filters) -> Filters {
        for filter in more.0 {
            let here = |f: &Filter| f.name == filter.name || f.page.is_some() && f.page == filter.page;
            if self.0.len() < MAX_FILTERS && !self.0.iter().any(here) {
                self.0.push(filter);
            }
        }
        self
    }
}

impl TryFrom<Vec<Filter>> for Filters {
    type Error = String;

    fn try_from(v: Vec<Filter>) -> Result<Self, String> {
        if v.len() > MAX_FILTERS {
            Err(tr!("最多保存 {{MAX_FILTERS}} 个筛选", MAX_FILTERS = MAX_FILTERS))
        } else if v.iter().enumerate().any(|(i, f)| v[..i].iter().any(|g| g.name == f.name)) {
            Err(tr!("已有同名的筛选"))
        } else if v.iter().enumerate().any(|(i, f)| f.page.is_some() && v[..i].iter().any(|g| g.page == f.page)) {
            Err(tr!("两个筛选的页面 ID 不能相同"))
        } else {
            Ok(Self(v))
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_quick_prompts_the_app_comes_with_are_valid() {
        for json in [include_str!("tidy-prompts.json"), include_str!("recap-prompts.json")] {
            serde_json::from_str::<super::BuiltInPrompts>(json).unwrap();
        }
    }
}
