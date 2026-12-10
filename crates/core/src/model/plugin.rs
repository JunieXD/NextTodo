//! Plugins (docs/design/plugins.md): which are on the account, and on which of its devices each is turned
//! on. Nothing of it is in the history, nor undone.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{DeviceId, DeviceKind, FileId, FileSize, Manifest, MediaType};
use crate::tr;

text_enum!(
    /// NextTodo's own plugins whose being on goes with the account (docs/design/plugins.md#内置插件). The
    /// privacy lock and writing into the system's calendar are each device's own setting, not here.
    BuiltIn {
        Calendar = "calendar", Lunar = "lunar", Holidays = "holidays", Countdown = "countdown", Ai = "ai",
        DailySummary = "daily_summary", Ical = "ical", Push = "push",
    }
);

impl BuiltIn {
    /// As the 插件 page calls it.
    pub fn name(self) -> String {
        match self {
            Self::Calendar => tr!("日历"),
            Self::Lunar => tr!("农历"),
            Self::Holidays => tr!("节假日"),
            Self::Countdown => tr!("倒数日"),
            Self::Ai => tr!("AI 整理"),
            Self::DailySummary => tr!("每日汇总"),
            Self::Ical => tr!("日历订阅"),
            Self::Push => tr!("邮件和推送"),
        }
    }

    /// Where it is on until the user says otherwise: as things were before it was a plugin.
    pub fn default_on(self) -> Enabled {
        match self {
            Self::Countdown | Self::DailySummary => Enabled::OFF,
            _ => Enabled::Kind(EnabledKind::All),
        }
    }

    /// Where it is turned on, of the user's `plugins`.
    pub fn on(self, plugins: &[Plugin]) -> Enabled {
        plugins.iter().find(|p| p.id.built_in() == Some(self)).map_or_else(|| self.default_on(), |p| p.on.clone())
    }

    /// Done by the server rather than the devices: on or off for all of them.
    pub fn on_server(self) -> bool {
        matches!(self, Self::Ical | Self::Push)
    }
}

text_type!(
    /// A plugin's id: a built-in's name, a GitHub repository `owner/name`, or `file/<name>` for one
    /// installed from a file (docs/design/plugins.md#插件包).
    PluginId,
    |s| {
        let ok = BuiltIn::ALL.iter().any(|b| b.as_str() == s)
            || match s.split_once('/') {
                Some(("file", name)) => slug(name),
                Some((owner, repo)) => {
                    owner.len() <= 39
                        && !owner.starts_with('-')
                        && owner.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
                        && !owner.is_empty()
                        && repo.len() <= 100
                        && !matches!(repo, "" | "." | "..")
                        && repo.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
                }
                None => false,
            };
        if ok {
            Ok(s)
        } else {
            Err(tr!("插件 ID 应为内置插件的名字、GitHub 仓库“所有者/仓库名”或“file/名字”"))
        }
    }
);

/// Lowercase letters, digits and hyphens between them, as a plugin installed from a file is named.
fn slug(s: &str) -> bool {
    (1..=64).contains(&s.len())
        && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && !s.starts_with('-')
        && !s.ends_with('-')
}

impl PluginId {
    pub fn built_in(&self) -> Option<BuiltIn> {
        BuiltIn::ALL.iter().copied().find(|b| b.as_str() == self.as_str())
    }
}

impl From<BuiltIn> for PluginId {
    fn from(b: BuiltIn) -> Self {
        Self(b.as_str().to_owned())
    }
}

text_enum!(
    /// All of the user's devices or all of one kind, those signed in later too; or none of them.
    EnabledKind { All = "all", Phones = "phones", Computers = "computers", None = "none" }
);

/// Where a plugin is turned on: all devices, all phones, all computers, none; or those listed
/// (docs/design/plugins.md#启用和设备).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(untagged, try_from = "Said")]
#[ts(export, untagged)]
pub enum Enabled {
    Kind(EnabledKind),
    /// Sorted, none twice, never empty: off is `none`.
    Devices(Vec<DeviceId>),
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Said {
    Kind(String),
    Devices(Vec<DeviceId>),
}

impl TryFrom<Said> for Enabled {
    type Error = String;

    fn try_from(s: Said) -> Result<Self, String> {
        match s {
            Said::Kind(k) => EnabledKind::ALL
                .iter()
                .find(|w| w.as_str() == k)
                .map(|&w| Self::Kind(w))
                .ok_or_else(|| tr!("启用范围应为 all、phones、computers、none 之一，或设备 ID 的列表")),
            Said::Devices(ids) => Self::devices(ids),
        }
    }
}

impl Enabled {
    pub const OFF: Self = Self::Kind(EnabledKind::None);

    /// On devices `ids`, of which there is one at least.
    pub fn devices(mut ids: Vec<DeviceId>) -> Result<Self, String> {
        if ids.is_empty() {
            return Err(tr!("设备 ID 的列表不能为空，不在任何设备上启用用 none"));
        }
        ids.sort();
        ids.dedup();
        Ok(Self::Devices(ids))
    }

    /// Whether it takes in device `id`, a `kind`.
    pub fn covers(&self, id: DeviceId, kind: DeviceKind) -> bool {
        match self {
            Self::Kind(EnabledKind::All) => true,
            Self::Kind(EnabledKind::Phones) => kind == DeviceKind::Phone,
            Self::Kind(EnabledKind::Computers) => kind == DeviceKind::Computer,
            Self::Kind(EnabledKind::None) => false,
            Self::Devices(ids) => ids.contains(&id),
        }
    }
}

/// A plugin on the account: where it is turned on; one of the community's, its package. A built-in one not here
/// is where `default_on` says.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Plugin {
    pub id: PluginId,
    pub on: Enabled,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub package: Option<Package>,
}

/// The version of a plugin installed: its `plugin.json`, and its package, kept as a file whose entries are
/// stored as they are (docs/design/plugins.md#安装和更新).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Package {
    pub manifest: Box<Manifest>,
    pub file: FileId,
    pub size: FileSize,
    pub installed_at: i64,
    pub updated_at: i64,
    /// Brought in by an import, what it may do not agreed to yet: off till turned on, which asks first.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(optional, as = "Option<bool>")]
    pub unconfirmed: bool,
}

impl Package {
    /// What its file is.
    pub fn media_type() -> MediaType {
        MediaType::try_from("application/zip".to_owned()).expect("a media type")
    }
}
