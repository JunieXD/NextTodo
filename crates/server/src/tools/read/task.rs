//! One task, and the files on tasks.

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use nexttodo_core::board::Board;
use nexttodo_core::model::{Attachment, Completion, Holder, Task};
use nexttodo_core::reminders::to_come;
use nexttodo_core::tr;
use rusqlite::Connection;
use serde_json::{Value, json};

use super::{limit, listed, who};
use crate::attachments::showable_image;
use crate::error::ApiError;
use crate::reminders::Local;
use crate::store;
use crate::tools::args::{AttachmentArgs, AttachmentsArgs, ShowArgs};
use crate::tools::text::{self, ago, mention, status_tag, task_brief, task_view, usernames};
use crate::tools::{Cx, Output, find_folder, find_task};

/// The largest text file `attachment` gives the content of.
const MAX_TEXT: u32 = 1024 * 1024;

pub fn show(c: &Connection, cx: &Cx, a: ShowArgs) -> Result<Output, ApiError> {
    let snap = store::shown(c, cx.user)?;
    let b = Board::new(&snap, cx.local.clone(), cx.user);
    let t = find_task(&b, &a.task)?;
    let mut lines =
        vec![format!("{} {} {}", b.label(t), status_tag(&b, t), text::titled(t)), tr!("文件夹：{{path}}", path = b.path(t.folder_id))];
    if !t.assignees.is_empty() {
        lines.push(tr!("负责：{{names}}", names = usernames(&b, &t.assignees).join(&tr!("、"))));
    }
    if !t.tags.is_empty() {
        lines.push(tr!("标签：{{tags}}", tags = text::tag_names(&t.tags)));
    }
    if let Some(s) = text::start(t) {
        lines.push(tr!("可做时间：{{when}}", when = s));
    }
    if let Some(deadline) = text::deadline(t) {
        lines.push(tr!("截止：{{when}}", when = deadline));
    }
    let mut reminders = text::reminders(t);
    let later = Local::of(&b, cx.now).and_then(|zone| {
        let h = to_come(&b, t, &zone, cx.now)?;
        zone.clock(h.until?).map(|(date, time)| (h.asked, text::moment(&date, Some(&time))))
    });
    if let Some((asked, when)) = &later {
        reminders.insert(0, if *asked { tr!("{{when}} 提醒一次", when = when) } else { tr!("已推迟到 {{v1}}", v1 = when) });
    }
    if !reminders.is_empty() {
        lines.push(tr!("提醒：{{reminders}}", reminders = reminders.join(&tr!("、"))));
    }
    if let Some(done_at) = t.done_at {
        let when = ago(cx.now, done_at);
        lines.push(match (t.dropped, text::took(t)) {
            (true, _) => tr!("放弃：{{when}}", when = when),
            (false, None) => tr!("完成：{{when}}", when = when),
            (false, Some(took)) => tr!("完成：{{when}}，用时 {{took}}", when = when, took = took),
        });
    }
    if let Some(c) = b.completions_of(t) {
        lines.push(tr!("完成次数：{{count}}，最近 {{last}}", count = c.count.get(), last = c.last.as_str()));
    }
    let mut records: Vec<&Completion> = snap.completions.iter().filter(|r| r.task_id == t.id && !r.deleted).collect();
    records.sort_by(|a, b| (&b.done, &b.due).cmp(&(&a.done, &a.due)));
    records.truncate(SHOWN_RECORDS);
    if !records.is_empty() {
        lines.push(tr!("最近的完成记录："));
        lines.extend(records.iter().map(|r| {
            let record =
                tr!("{{done}} 完成，截止 {{due}}，{{lateness}}", done = r.done.as_str(), due = r.due.as_str(), lateness = lateness(r));
            format!("  {record}")
        }));
    }
    let (before, after) = (b.before(t), b.after(t));
    for (label, list) in [(tr!("前置："), &before), (tr!("后续："), &after)] {
        if !list.is_empty() {
            lines.push(label);
            lines.extend(list.iter().map(|l| format!("  {}", mention(&b, l, l.folder_id != t.folder_id))));
        }
    }
    let attachments = b.attachments(t);
    if !attachments.is_empty() {
        lines.push(tr!("附件："));
        lines.extend(attachments.iter().map(|a| format!("  {} {}", a.id, attachment_line(a))));
    }
    let source = |by: &str, via: &Option<String>| who(&b, by, via.as_deref());
    lines.push(tr!("创建：{{when}}，{{who}}", when = ago(cx.now, t.created_at), who = source(&t.created_by, &t.created_via)));
    if t.updated_at != t.created_at {
        lines.push(tr!("修改：{{when}}，{{who}}", when = ago(cx.now, t.updated_at), who = source(&t.updated_by, &t.updated_via)));
    }
    if !t.description.as_str().is_empty() {
        lines.push(String::new());
        lines.push(t.description.as_str().to_owned());
    }
    let mut data = task_view(&b, t);
    if let Some((_, when)) = later {
        data["remind_later"] = when.into();
    }
    data["created_at"] = t.created_at.into();
    data["updated_at"] = t.updated_at.into();
    if !t.description.as_str().is_empty() {
        data["description"] = json!(t.description);
    }
    for (key, via) in [("created_via", &t.created_via), ("updated_via", &t.updated_via)] {
        if let Some(via) = via {
            data[key] = via.as_str().into();
        }
    }
    for (key, by) in [("created_by", &t.created_by), ("updated_by", &t.updated_by)] {
        if by != cx.user {
            data[key] = usernames(&b, std::slice::from_ref(by))[0].into();
        }
    }
    if !attachments.is_empty() {
        data["attachments"] = attachments.iter().map(|a| attachment_view(a)).collect();
    }
    if !records.is_empty() {
        data["completion_records"] = records.iter().map(|r| json!({ "due": r.due, "done": r.done })).collect();
    }
    for (key, list) in [("before", &before), ("after", &after)] {
        if !list.is_empty() {
            data[key] = list.iter().map(|t| task_view(&b, t)).collect();
        }
    }
    Ok(Output { text: lines.join("\n"), data })
}

/// How many completion records `show` lists.
const SHOWN_RECORDS: usize = 5;

/// `按时`, `晚 3 天`, `提前 2 天`: when a repeating task was done, against when it was due.
fn lateness(r: &Completion) -> String {
    match r.done.days_after(&r.due) {
        0 => tr!("按时"),
        late if late > 0 => tr!("晚 {{count}} 天", count = late),
        early => tr!("提前 {{count}} 天", count = -early),
    }
}

/// `图片 1.png（image/png，182 KB）`
pub(super) fn attachment_line(a: &Attachment) -> String {
    tr!("{{v1}}（{{v2}}）", v1 = a.name.as_str(), v2 = [a.media_type.as_str().to_owned(), text::size(a.size.get())].join(&tr!("，")))
}

fn attachment_view(a: &Attachment) -> Value {
    json!({ "id": a.id, "name": a.name, "type": a.media_type, "size": a.size })
}

/// Text an agent can read as it is.
fn is_text(a: &Attachment) -> bool {
    a.media_type.as_str().starts_with("text/") || a.media_type.as_str() == "application/json"
}

pub fn attachment(c: &Connection, cx: &Cx, a: AttachmentArgs) -> Result<Output, ApiError> {
    let snap = store::shown(c, cx.user)?;
    let b = Board::new(&snap, cx.local.clone(), cx.user);
    let at = snap.attachments.iter().find(|x| x.id == a.id).ok_or_else(|| ApiError::not_found(tr!("附件不存在")))?;
    let of = match at.holder {
        Holder::Task(t) => text::item(&b, b.task(t).expect("the snapshot has the tasks of its attachments")),
        Holder::Job(_) => tr!("AI 整理请求的附件"),
    };
    let mut lines = vec![[attachment_line(at), of].join(&tr!("，"))];
    let mut data = attachment_view(at);
    if showable_image(at) {
        data["image"] = BASE64.encode(cx.files.read(at.file, at.size)?).into();
        lines.push(tr!("图片随结果返回"));
    } else if is_text(at)
        && at.size.get() <= MAX_TEXT
        && let Ok(content) = String::from_utf8(cx.files.read(at.file, at.size)?)
    {
        lines.push(String::new());
        lines.push(content.clone());
        data["text"] = content.into();
    } else {
        lines.push(tr!("该文件无法在此处查看，命令行可用 download 下载"));
    }
    Ok(Output { text: lines.join("\n"), data })
}

/// The attachments of the tasks in a folder, those done or given up too, the latest added first
/// (docs/ui/attachments.md#附件页).
pub fn attachments(c: &Connection, cx: &Cx, a: AttachmentsArgs) -> Result<Output, ApiError> {
    let limit = limit(a.limit)?;
    let snap = store::shown(c, cx.user)?;
    let b = Board::new(&snap, cx.local.clone(), cx.user);
    let scope = find_folder(&b, a.folder.as_deref().unwrap_or("/"))?;
    let name = a.name.as_deref().map(str::to_lowercase);
    let mut found: Vec<(&Attachment, &Task)> = snap
        .attachments
        .iter()
        .filter(|at| name.as_ref().is_none_or(|n| at.name.as_str().to_lowercase().contains(n)))
        .filter_map(|at| match at.holder {
            Holder::Task(t) => Some((at, b.task(t)?)),
            Holder::Job(_) => None,
        })
        .filter(|(_, t)| b.listed_in(t.folder_id, scope))
        .collect();
    found.sort_by_key(|(at, _)| std::cmp::Reverse((at.created_at, at.id)));
    let total = found.len();
    found.truncate(limit);
    let text = if total == 0 {
        tr!("暂无附件。")
    } else {
        let line = |(at, t): &(&Attachment, &Task)| {
            [format!("{} {}", at.id, attachment_line(at)), ago(cx.now, at.created_at), mention(&b, t, t.folder_id != scope)]
                .join(&tr!("，"))
        };
        let lines = std::iter::once(tr!("共 {{count}} 个附件：", count = total)).chain(found.iter().map(line));
        listed(lines.collect(), found.len(), total).join("\n")
    };
    let data: Vec<Value> = found
        .iter()
        .map(|(at, t)| {
            let mut v = attachment_view(at);
            v["created_at"] = at.created_at.into();
            v["task"] = task_brief(&b, t);
            v
        })
        .collect();
    Ok(Output { text, data: json!({ "attachments": data, "total": total }) })
}
