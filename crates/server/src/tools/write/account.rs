//! What goes with the account: tags, settings and devices.

use nexttodo_core::model::{
    AddTo, DefaultReminders, DefaultRow, Device, DeviceId, DeviceName, Filter, FilterDue, FilterPageId, Filters, FolderId, Remind, Tag,
    TagPlace,
};
use nexttodo_core::ops::{Op, PrefsSet};
use nexttodo_core::tr;
use uuid::Uuid;

use super::{Write, WriteCx};
use crate::error::ApiError;
use crate::reminders::Local;
use crate::store;
use crate::tools::args::{DeviceArgs, FilterArg, LockArgs, SetPrefsArgs, TagArgs};
use crate::tools::dates::on_days;
use crate::tools::typed::RemindText;
use crate::tools::{assignee, find_folder, open_folder};

/// Renames or deletes a tag, or sets its place among the others, its colour, mark and countdown; given only
/// its name, makes it, for it to be there before any task has it (docs/design/tags.md#标签是什么).
pub fn tag(w: &WriteCx, a: TagArgs) -> Result<Write, ApiError> {
    let place = match (a.group, a.before) {
        (Some(_), Some(_)) => return Err(ApiError::invalid(tr!("group 和 before 不能同时指定"), Some("before".into()))),
        (Some(group), None) => Some(TagPlace::Last(group)),
        (None, Some(other)) => Some(TagPlace::Before(other)),
        (None, None) => None,
    };
    if a.delete {
        if a.color.is_some() || a.mark.is_some() || a.countdown.is_some() || a.rename.is_some() || place.is_some() {
            return Err(ApiError::invalid(tr!("delete 不能与其他参数一起指定"), Some("delete".into())));
        }
        return Ok(vec![Op::TagDelete { name: a.name }].into());
    }
    let mut styles = store::prefs(w.c, w.user)?.tag_styles.unwrap_or_default();
    let known = |tag: &Tag| styles.get().iter().any(|s| s.name == *tag) || w.board.tasks().any(|t| t.tags.contains(tag));
    if let Some(TagPlace::Before(other)) = &place
        && !known(other)
    {
        return Err(ApiError::not_found(tr!("标签 #{{name}} 不存在", name = other.as_str())));
    }
    let made = a.color.is_none() && a.mark.is_none() && a.countdown.is_none() && a.rename.is_none() && place.is_none();
    if made && known(&a.name) {
        return Err(ApiError::conflict(tr!("已有标签 #{{name}}", name = a.name.as_str())));
    }
    let styling = made || a.color.is_some() || a.mark.is_some() || a.countdown.is_some();
    let mut ops = Vec::new();
    if let Some(to) = a.rename.clone() {
        styles = styles.renamed(&a.name, Some(&to));
        ops.push(Op::TagRename { from: a.name.clone(), to });
    }
    if styling || place.is_some() {
        let name = a.rename.as_ref().unwrap_or(&a.name);
        let invalid = |e: String| ApiError::invalid(e, None);
        let mut tag_styles = styles;
        if styling {
            tag_styles = tag_styles.styled(name, a.color, a.mark, a.countdown).map_err(invalid)?;
        }
        if let Some(place) = &place {
            tag_styles = tag_styles.placed(name, place).map_err(invalid)?;
        }
        ops.push(Op::PrefsSet(Box::new(PrefsSet { tag_styles: Some(Some(tag_styles)), ..PrefsSet::default() })));
    }
    Ok(ops.into())
}

/// Changes the settings that go with the account (docs/ui/settings.md#跟着账号的设置): those given.
pub fn set_prefs(w: &WriteCx, a: SetPrefsArgs) -> Result<Write, ApiError> {
    let invalid = |e: String| ApiError::invalid(e, None);
    let some = [
        a.language.is_some(),
        a.remind_timed.is_some(),
        a.remind_dated.is_some(),
        a.week_start.is_some(),
        a.time_grid_hours.is_some(),
        a.time_zone.is_some(),
        a.holiday_region.is_some(),
        a.countdown_all.is_some(),
        a.keep_done.is_some(),
        a.log_days.is_some(),
        a.keep_chains.is_some(),
        a.rest_repeats.is_some(),
        a.add_to.is_some(),
        a.new_tasks.is_some(),
        a.hidden_from_next.is_some(),
        a.calendar_only_mine.is_some(),
        a.tidy_prompts.is_some(),
        a.filters.is_some(),
        a.ai_pictures.is_some(),
    ];
    if !some.contains(&true) {
        return Err(invalid(tr!("至少指定一项设置")));
    }
    if let Some(Some(zone)) = &a.time_zone
        && Local::named(zone.as_str()).is_none()
    {
        return Err(ApiError::invalid(tr!("时区“{{s}}”不是 IANA 时区名", s = zone.as_str()), Some("time_zone".into())));
    }
    let reminders = if a.remind_timed.is_none() && a.remind_dated.is_none() {
        None
    } else {
        let now = store::prefs(w.c, w.user)?.reminders;
        // By the due date, the start of the span and when it can be done from, as given, or as they are.
        let given = |r: Option<Option<RemindText>>| match r.map(Option::unwrap_or_default) {
            Some(r) if !r.at.is_empty() => Err(invalid(tr!("默认提醒不能在某个时刻"))),
            r => Ok(r),
        };
        let before = |rs: Vec<Remind>| {
            rs.into_iter()
                .map(|r| match r {
                    Remind::Before(b) => Ok(b),
                    Remind::On(_) => Err(()),
                })
                .collect::<Result<Vec<_>, _>>()
                .map_err(|_| invalid(tr!("有具体时间的事项默认只能按提前时长提醒，如 \"30m\"、0")))
        };
        let on = |rs: Vec<Remind>| {
            on_days(rs, false)
                .into_iter()
                .map(|r| match r {
                    Remind::On(o) => Ok(o),
                    Remind::Before(_) => Err(()),
                })
                .collect::<Result<Vec<_>, _>>()
                .map_err(|_| invalid(tr!("仅有日期的事项默认提醒须指定时间，如 \"09:00\"、\"1d 20:00\"，或整天的如 \"1d\"")))
        };
        let timed = match given(a.remind_timed.clone())? {
            None => now.as_ref().map_or_else(DefaultRow::default, |d| DefaultRow {
                due: d.timed().to_vec(),
                from: d.timed_from().to_vec(),
                start: d.timed_start().to_vec(),
            }),
            Some(r) => DefaultRow { due: before(r.due)?, from: before(r.from)?, start: before(r.start)? },
        };
        let dated = match given(a.remind_dated.clone())? {
            None => now.as_ref().map_or_else(DefaultRow::default, |d| DefaultRow {
                due: d.dated().to_vec(),
                from: d.dated_from().to_vec(),
                start: d.dated_start().to_vec(),
            }),
            Some(r) => DefaultRow { due: on(r.due)?, from: on(r.from)?, start: on(r.start)? },
        };
        Some((!timed.is_empty() || !dated.is_empty()).then(|| DefaultReminders::new(timed, dated)).transpose().map_err(invalid)?)
    };
    let add_to = match a.add_to {
        Some(Some(path)) => Some(Some(AddTo { folder: open_folder(w.board, &path)? })),
        Some(None) => Some(None),
        None => None,
    };
    let shared = |path: &String| -> Result<FolderId, ApiError> {
        let f = find_folder(w.board, path)?;
        let root = f.filter(|&id| w.board.share(Some(id)).is_some_and(|s| s.folder_id == id));
        root.ok_or_else(|| invalid(tr!("{{folder}} 不是共享的文件夹", folder = w.board.path(f))))
    };
    let kept = w.board.prefs().filters.as_ref().map_or(&[][..], Filters::get);
    let filter = |f: FilterArg| -> Result<Filter, ApiError> {
        let mut folders = f.folders.iter().map(|p| find_folder(w.board, p)).collect::<Result<Vec<_>, _>>()?;
        let except_folders = (f.except_folders.iter())
            .map(|p| find_folder(w.board, p)?.ok_or_else(|| invalid(tr!("不能排除根目录"))))
            .collect::<Result<Vec<_>, _>>()?;
        // The root is every folder, as none given is, unless some are taken out of it.
        if !f.direct && except_folders.is_empty() && folders.contains(&None) {
            folders.clear();
        }
        let ranged = f.due.is_some_and(|due| due != FilterDue::Never);
        if f.days.is_some() && f.due != Some(FilterDue::Week) || f.undated && !ranged {
            return Err(invalid(tr!("days 仅用于 due 为 week 的筛选，undated 仅用于 due 为 today、tomorrow 或 week 的")));
        }
        // As long as it has its name, its page stays the one the devices have arranged.
        let page = kept.iter().find(|k| k.name == f.name).and_then(|k| k.page);
        Ok(Filter {
            name: f.name,
            page: f.page.then(|| page.unwrap_or_else(|| FilterPageId(Uuid::now_v7()))),
            due: f.due,
            days: f.days,
            undated: f.undated,
            starred: f.starred,
            folders,
            direct: f.direct,
            tags: f.tags,
            badges: f.badges,
            except_folders,
            except_tags: f.except_tags,
            except_badges: f.except_badges,
            state: f.state,
            every_tag: f.every_tag,
            assignee: f.assignee.map(|who| assignee(w.board, &who)).transpose()?,
            idle: f.idle,
        })
    };
    let filters = match a.filters {
        Some(Some(list)) => Some(Some(Filters::try_from(list.into_iter().map(filter).collect::<Result<Vec<_>, _>>()?).map_err(invalid)?)),
        Some(None) => Some(None),
        None => None,
    };
    let folder = |path: &String| -> Result<FolderId, ApiError> {
        find_folder(w.board, path)?.ok_or_else(|| invalid(tr!("根目录总在“接下来”中显示")))
    };
    let hidden_from_next =
        a.hidden_from_next.map(|paths| paths.map(|ps| ps.iter().map(folder).collect::<Result<Vec<_>, _>>()).transpose()).transpose()?;
    let calendar_only_mine =
        a.calendar_only_mine.map(|paths| paths.map(|ps| ps.iter().map(shared).collect::<Result<Vec<_>, _>>()).transpose()).transpose()?;
    Ok(vec![Op::PrefsSet(Box::new(PrefsSet {
        language: a.language,
        reminders,
        week_start: a.week_start.map(Some),
        time_grid_hours: a.time_grid_hours,
        fixed_time_zone: a.time_zone,
        holiday_region: a.holiday_region,
        countdown_all: a.countdown_all.map(Some),
        keep_done: a.keep_done.map(Some),
        log_days: a.log_days.map(Some),
        keep_chains: a.keep_chains.map(Into::into),
        rest_repeats: a.rest_repeats.map(Some),
        add_to,
        new_tasks: a.new_tasks.map(Some),
        hidden_from_next,
        calendar_only_mine,
        tidy_prompts: a.tidy_prompts,
        ai_pictures: a.ai_pictures.map(Some),
        filters,
        ..PrefsSet::default()
    }))]
    .into())
}

/// Names a device of the user's, or by its own name again, and writes or takes away its note.
pub fn device(w: &WriteCx, a: DeviceArgs) -> Result<Write, ApiError> {
    let id = device_named(&store::devices(w.c, w.user)?, &a.device, "device")?;
    let ops: Vec<_> =
        [a.name.map(|alias| Op::DeviceAlias { id, alias }), a.note.map(|note| Op::DeviceNote { id, note })].into_iter().flatten().collect();
    if ops.is_empty() {
        return Err(ApiError::invalid(tr!("name 和 note 至少指定一个"), None));
    }
    Ok(ops.into())
}

/// Asks a device of the user's to lock or unlock, from the agent by its token's name, or from the
/// command line with the user's own sign-in, as in local mode.
pub fn lock(w: &WriteCx, a: LockArgs) -> Result<Write, ApiError> {
    let id = device_named(&store::devices(w.c, w.user)?, &a.device, "device")?;
    let by = DeviceName::try_from(w.via.map_or_else(|| tr!("命令行"), str::to_owned)).map_err(|e| ApiError::invalid(e, None))?;
    Ok(vec![Op::DeviceRequest { id, lock: !a.unlock, by, at: w.now }].into())
}

/// The one of `devices` named `name`, as the user named it or as it calls itself, or with that ID, said as
/// argument `field`.
pub(super) fn device_named(devices: &[Device], name: &str, field: &str) -> Result<DeviceId, ApiError> {
    let named: Vec<_> =
        devices.iter().filter(|d| d.id.to_string() == name || d.alias.as_ref().unwrap_or(&d.name).as_str() == name).collect();
    match named.as_slice() {
        [d] => Ok(d.id),
        [] => Err(ApiError::not_found(tr!("不存在名为“{{device}}”的设备，见 devices", device = name))),
        _ => Err(ApiError::invalid(tr!("有多台设备均名为“{{device}}”，请使用 ID，见 devices", device = name), Some(field.into()))),
    }
}
