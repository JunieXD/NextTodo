//! Tasks added, one or a plan of them with their folders and dependencies.

use std::collections::{HashMap, HashSet};

use nexttodo_core::board::Board;
use nexttodo_core::model::{FolderId, Name, TaskId};
use nexttodo_core::ops::{FolderCreate, Op, TaskCreate};
use nexttodo_core::search::task_ref;
use nexttodo_core::tr;
use uuid::Uuid;

use super::{Write, WriteCx, people};
use crate::error::ApiError;
use crate::tools::args::{AddArgs, ApplyArgs, Plan, PlanRef, PlanTask, TaskRef};
use crate::tools::dates::{RepeatGiven, defaults_for, new_due, others, when};
use crate::tools::typed::DueText;
use crate::tools::{find_task, open_folder};

/// Finds folders by path, adding operations to create the ones that are missing.
pub(super) struct Folders<'a, 'b> {
    pub(super) board: &'a Board<'b>,
    pub(super) made: HashMap<String, FolderId>,
}

impl Folders<'_, '_> {
    /// The folder at `path` and its path written out in full. In a folder someone else shares, made
    /// in there: that folder itself has to be there.
    pub(super) fn ensure(&mut self, ops: &mut Vec<Op>, path: &str) -> Result<(Option<FolderId>, String), ApiError> {
        let (mut cur, mut full) = (None, String::new());
        let mut names = path.split('/').map(str::trim).filter(|s| !s.is_empty());
        if path.trim_start().starts_with('@') {
            full = format!("{}/{}", names.next().unwrap_or_default(), names.next().unwrap_or_default());
            cur = open_folder(self.board, &full)?;
        }
        for name in names {
            full = format!("{full}/{name}");
            let existing =
                self.made.get(&full).copied().or_else(|| self.board.subfolders(cur).iter().find(|f| f.name.as_str() == name).map(|f| f.id));
            cur = Some(match existing {
                Some(id) => id,
                None => {
                    // There all the same, it is archived.
                    if self.board.find_folder(&full).is_some() {
                        open_folder(self.board, &full)?;
                    }
                    let id = FolderId(Uuid::now_v7());
                    let name = Name::try_from(name.to_owned()).map_err(|m| ApiError::invalid(m, None))?;
                    ops.push(Op::FolderCreate(FolderCreate {
                        access: None,
                        show: None,
                        plugins: None,
                        id,
                        name,
                        parent_id: cur,
                        sort_key: None,
                        sort_by: None,
                        color: None,
                        icon: None,
                        description: Default::default(),
                    }));
                    self.made.insert(full.clone(), id);
                    id
                }
            });
        }
        Ok((cur, if full.is_empty() { "/".into() } else { full }))
    }
}

pub(crate) struct PlannedTask {
    pub id: TaskId,
    pub fields: PlanTask,
    pub done: bool,
    pub done_at: Option<i64>,
}

impl From<PlanTask> for PlannedTask {
    fn from(fields: PlanTask) -> Self {
        Self { id: TaskId(Uuid::now_v7()), fields, done: false, done_at: None }
    }
}

/// The numbers in an AI plan are those of the tasks the model was shown, which must still be there.
pub(crate) fn plan_into(
    b: &Board,
    folder: Option<FolderId>,
    tasks: Vec<PlannedTask>,
    shown: &HashMap<i64, TaskId>,
) -> Result<Vec<Op>, ApiError> {
    build_plan(b, &b.path(folder), tasks, &|n| shown.get(&n).copied().filter(|&id| b.task(id).is_some()))
}

/// The user's own tasks by number, as tools take them.
fn mine<'a>(b: &'a Board) -> impl Fn(i64) -> Option<TaskId> + 'a {
    |n| b.task_by_number(b.me(), n).map(|t| t.id)
}

/// The operations a plan amounts to; `number` finds the tasks plain numbers in it stand for.
fn plan_ops(b: &Board, plan: Plan, number: &dyn Fn(i64) -> Option<TaskId>) -> Result<Vec<Op>, ApiError> {
    build_plan(b, plan.folder.as_deref().unwrap_or("/"), plan.tasks.into_iter().map(PlannedTask::from).collect(), number)
}

fn build_plan(b: &Board, folder: &str, tasks: Vec<PlannedTask>, number: &dyn Fn(i64) -> Option<TaskId>) -> Result<Vec<Op>, ApiError> {
    let mut ops = Vec::new();
    let mut folders = Folders { board: b, made: HashMap::new() };
    let (base, base_path) = folders.ensure(&mut ops, folder)?;
    let mut refs = HashMap::new();
    for PlannedTask { fields, id, .. } in &tasks {
        let Some(name) = &fields.name else { continue };
        if task_ref(name).is_some() {
            return Err(ApiError::invalid(tr!("ref“{{name}}”将被识别为事项编号，请改用非数字的名称", name = name), None));
        }
        if refs.insert(name.clone(), *id).is_some() {
            return Err(ApiError::invalid(tr!("计划中有多个事项的 ref 均为“{{name}}”", name = name), None));
        }
    }
    let own = |n: i64| number(n).ok_or_else(|| ApiError::not_found(tr!("不存在事项 #{{n}}", n = n)));
    let resolve = |r: &PlanRef| -> Result<TaskId, ApiError> {
        match r {
            PlanRef::Number(n) => own(*n),
            PlanRef::Name(s) => match task_ref(s) {
                Some((None, n)) => own(n),
                Some((Some(user), number)) => Ok(find_task(b, &TaskRef { user: Some(user.to_owned()), number })?.id),
                None => refs.get(s).copied().ok_or_else(|| ApiError::invalid(tr!("计划中无 ref 为“{{s}}”的事项", s = s), None)),
            },
        }
    };
    let mut links = Vec::new();
    for PlannedTask { id, fields, done, done_at } in tasks {
        let PlanTask {
            name: _,
            title,
            description,
            folder,
            start,
            due: due_text,
            due_after,
            remind,
            repeat: repeat_text,
            repeat_from,
            repeat_until,
            assign,
            tags,
            starred,
            after,
            before,
        } = fields;
        let folder_id = match folder {
            None => base,
            Some(p) if p.trim_start().starts_with(['/', '@']) => folders.ensure(&mut ops, &p)?.0,
            Some(p) => folders.ensure(&mut ops, &format!("{base_path}/{p}"))?.0,
        };
        let (start, start_time) = match start.map(|s| when(s, b.now(), None, "start")).transpose()? {
            Some((date, time)) => (Some(date), time),
            None => (None, None),
        };
        let repeat = RepeatGiven {
            rule: repeat_text,
            from: repeat_from,
            until: repeat_until,
            region: b.prefs().region(),
            today: b.now().today.clone(),
        };
        let remind = remind.unwrap_or_else(|| {
            let due = due_text.as_ref().map(DueText::timed).or(due_after.as_ref().map(|a| a.time.is_some()));
            let from = due_text.as_ref().and_then(DueText::span);
            defaults_for(b.prefs().reminders.as_ref(), due, from, start.as_ref().map(|_| start_time.is_some()))
        });
        let (start_reminders, remind_at) = others(remind.start, remind.at, start.as_ref().map(|s| (s, start_time.as_ref())), b.now())?;
        let (due, due_after) = new_due(due_text, due_after, remind.due, remind.from, repeat, start.as_ref(), b.now())?;
        ops.push(Op::TaskCreate(TaskCreate {
            id,
            title,
            folder_id,
            description: description.unwrap_or_default(),
            start,
            start_time,
            start_reminders,
            remind_at,
            due,
            due_after,
            sort_key: None,
            done,
            done_at,
            assignees: people(b, &assign)?,
            tags,
            starred,
        }));
        for r in &after {
            links.push((resolve(r)?, id));
        }
        for r in &before {
            links.push((id, resolve(r)?));
        }
    }
    let mut seen = HashSet::new();
    ops.extend(links.into_iter().filter(|l| seen.insert(*l)).map(|(before, after)| Op::DepAdd { before, after }));
    Ok(ops)
}

pub fn add(w: &WriteCx, a: AddArgs) -> Result<Write, ApiError> {
    let b = w.board;
    let task = PlanTask {
        name: None,
        title: a.title,
        description: a.description,
        folder: None,
        start: a.start,
        due: a.due,
        due_after: a.due_after,
        remind: a.remind,
        repeat: a.repeat,
        repeat_from: a.repeat_from,
        repeat_until: a.repeat_until,
        assign: a.assign,
        tags: a.tags,
        starred: a.starred,
        after: plan_refs(a.after),
        before: plan_refs(a.before),
    };
    plan_ops(b, Plan { folder: a.folder, tasks: vec![task] }, &mine(b)).map(Write::from)
}

/// Tasks given by number, as a plan has them.
fn plan_refs(refs: Vec<TaskRef>) -> Vec<PlanRef> {
    refs.iter().map(|r| PlanRef::Name(r.to_string())).collect()
}

pub fn apply(w: &WriteCx, a: ApplyArgs) -> Result<Write, ApiError> {
    let b = w.board;
    if a.plan.tasks.is_empty() {
        return Err(ApiError::invalid(tr!("计划至少包含一个事项"), Some("plan.tasks".into())));
    }
    Ok(Write { ops: plan_ops(b, a.plan, &mine(b))?, preview: a.dry_run })
}
