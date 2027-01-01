//! Undoing a change: setting back what it changed, part by part, each still as it left it, and leaving what changed
//! since (docs/design/history.md).

use std::collections::{BTreeSet, HashMap, HashSet};
use std::hash::Hash;

use nexttodo_core::model::{
    AiJob, Attachment, AttachmentId, CallState, Change, Dependency, Due, DueAfter, Effect, FileId, Filters, Folder, FolderId, Holder,
    JobState, Link, MutationId, PluginBadge, PluginCall, PluginCard, PluginData, PluginId, PluginMark, Prefs, Repeat, Role, RunId, Share,
    TagStyles, Task, TaskId, Updated,
};
use nexttodo_core::tr;
use rusqlite::{Connection, OptionalExtension, params};

use crate::error::ApiError;
use crate::store::{self, Own};

use super::Cx;
use super::records::still_last;

/// What a change made of a thing, undone a step at a time going backwards: the thing as it is now, before the step and
/// after it; and as undoing found it and the change had left it, which tell whether a part `of` it has been changed
/// since, however often the change changed it.
struct Step<'a, X: ?Sized> {
    cur: &'a X,
    before: &'a X,
    after: &'a X,
    found: &'a X,
    left: &'a X,
}

impl<'a, X: ?Sized> Step<'a, X> {
    /// The same step of a part of it.
    fn part<Y: ?Sized>(&self, of: impl Fn(&'a X) -> &'a Y) -> Step<'a, Y> {
        Step { cur: of(self.cur), before: of(self.before), after: of(self.after), found: of(self.found), left: of(self.left) }
    }

    /// Whether the part `of` it is still as the change left it.
    fn as_left<T: PartialEq>(&self, of: impl Fn(&X) -> T) -> bool {
        of(self.found) == of(self.left)
    }

    /// The part `of` it with the step undone: as it was before while it is still as the change left it, as it is once
    /// changed since; `anyway`, as it was before if the step changed it at all.
    fn back<T: PartialEq>(&self, anyway: bool, of: impl Fn(&X) -> T) -> T {
        let was = of(self.before);
        if was != of(self.after) && (anyway || self.as_left(&of)) { was } else { of(self.cur) }
    }

    /// As `back`, of a part that is a `main` thing with a detail of it, as the folder a task is in and its place there:
    /// the step having changed the main thing, that alone tells whether it is still as the change left it, the detail
    /// going with it.
    fn back_with<K: PartialEq, T: PartialEq>(&self, anyway: bool, main: impl Fn(&X) -> K, of: impl Fn(&X) -> T) -> T {
        if main(self.before) != main(self.after) && (anyway || self.as_left(main)) { of(self.before) } else { self.back(false, of) }
    }
}

/// A thing with these fields as undoing the step leaves them, each a part of its own (`Step::back`).
macro_rules! restore {
    ($step:expr, $($field:ident),*) => {{
        let mut restored = $step.cur.clone();
        $(restored.$field = $step.back(false, |x| x.$field.clone());)*
        restored
    }};
}

/// Things of a kind the change changed, by their ids, as undoing found each and as the change had left it.
struct Met<K, X>(HashMap<K, (X, X)>);

impl<K: Eq + Hash, X: Clone> Met<K, X> {
    fn step<'a>(&'a mut self, id: K, cur: &'a X, before: &'a X, after: &'a X) -> Step<'a, X> {
        let (found, left) = self.0.entry(id).or_insert_with(|| (cur.clone(), after.clone()));
        Step { cur, before, after, found, left }
    }
}

/// A task's due date with the step undone, part by part (`Step::back`): the date with the day this time was moved from,
/// the time with the reminders, the start of its span with the reminders by it, and the repeat, which the day moved from
/// is under. Set or cleared as a whole, it is one part. The parts may not fit together, changed since
/// (`Due::check_span`). `again`, it is to be due as it was then whatever changed since, being that time of a repeating
/// task once more: with a date to go on, but not what else was cleared since.
fn restore_due(step: Step<Option<Due>>, again: bool) -> Option<Due> {
    fn of<T>(piece: impl Fn(&Due) -> T) -> impl Fn(&Option<Due>) -> Option<T> {
        move |d| d.as_ref().map(&piece)
    }
    if step.before.is_none() || step.after.is_none() || step.cur.is_none() && !again {
        return step.back(again, Clone::clone);
    }
    let rule = |d: &Due| d.repeat.clone().map(|r| Repeat { moved_from: None, ..r });
    let moved = |d: &Due| d.repeat.as_ref().and_then(|r| r.moved_from.clone()).zip(rule(d));
    let (date, moved_from) = step.back(again, of(|d| (d.date.clone(), moved(d))))?;
    let (at, remind_on) = step.back(again, of(|d| (d.at.clone(), d.remind_on.clone()))).unwrap_or_default();
    let from = step.back(again, of(|d| d.from.clone())).flatten();
    let repeat = step.back(again, of(rule)).flatten();
    let moved_from = moved_from.filter(|(_, under)| repeat.as_ref() == Some(under)).map(|(day, _)| day);
    Some(Due { date, at, remind_on, repeat: repeat.map(|r| Repeat { moved_from, ..r }), from })
}

/// The part of `t` that is its deadline: a due date set, or how it counts from its prerequisites, which gives its due
/// date again.
fn deadline(t: &Task) -> (Option<Due>, Option<DueAfter>) {
    (t.due.clone().filter(|_| t.due_after.is_none()), t.due_after.clone())
}

/// A list of tags or people with the step undone, each being in it or not a part of its own, those back last; as it was,
/// in that order, while the whole is as the change left it.
fn restore_list<T: Clone + PartialEq>(step: Step<Vec<T>>) -> Vec<T> {
    if step.as_left(Clone::clone) {
        return step.before.clone();
    }
    let is_in = |x: &&T| step.back(false, |list| list.contains(x));
    let back = step.before.iter().filter(|x| !step.cur.contains(x));
    step.cur.iter().chain(back).filter(is_in).cloned().collect()
}

/// Folder `step.cur` with the step undone, but where it is.
fn restore_folder(step: Step<Folder>) -> Folder {
    // Where it shows, which its plugin set: not of one made again with its ID since, nor one whose plugin is gone; a
    // plugin's folder made the user's stays theirs.
    let its = step.before.plugin.is_some() && step.after.plugin.is_some();
    let plugin = if its { step.back(false, |f| f.plugin.clone()) } else { step.cur.plugin.clone() };
    Folder { plugin, ..restore!(step, name, sort_by, archived_at, color, icon, description) }
}

/// Task `step.cur` with the step undone, but where it is; `again`, being that time of a repeating task once more. The times
/// may not fit together, changed since (`check_times`), nor go with the reminders.
fn restore_task(step: Step<Task>, again: bool) -> Task {
    let mut restored =
        restore!(step, title, description, paused, pause_note, starred, start_reminders, remind_at, unlocked_on, completions);
    // Ended or not and how, with when.
    (restored.done_at, restored.dropped) = step.back_with(again, |t| (t.done_at.is_some(), t.dropped), |t| (t.done_at, t.dropped));
    (restored.start, restored.start_time) = step.back(again, |t| (t.start.clone(), t.start_time.clone()));
    // The dates as they are now, before the change and after it: part by part while all are set.
    let by_date = |t: &Task| t.due_after.is_none();
    (restored.due, restored.due_after) = if by_date(step.cur) && by_date(step.before) && by_date(step.after) {
        (restore_due(step.part(|t| &t.due), again), None)
    } else {
        step.back(again, deadline)
    };
    restored.assignees = restore_list(step.part(|t| &t.assignees));
    restored.assignees.sort();
    restored.tags = restore_list(step.part(|t| &t.tags));
    restored
}

/// Tag styles or kept filters with the step undone, entry by entry, told apart by `key`: each it changed that is still
/// as the change left it. One it took away comes back where it was: after the one before it then that is still there,
/// else first (docs/design/tags.md#颜色和日历标记).
fn put_back<T: Clone + PartialEq, K: PartialEq>(step: Step<[T]>, key: impl Fn(&T) -> K) -> Vec<T> {
    let find = |list: &[T], k: &K| list.iter().find(|x| key(x) == *k).cloned();
    let mut keys: Vec<K> = Vec::new();
    for k in step.before.iter().chain(step.after).map(&key) {
        if !keys.contains(&k) {
            keys.push(k);
        }
    }
    let mut back = step.cur.to_vec();
    for k in keys {
        let b = find(step.before, &k);
        if b == find(step.after, &k) || !step.as_left(|list| find(list, &k)) {
            continue;
        }
        match (b, back.iter().position(|x| key(x) == k)) {
            (None, Some(i)) => {
                back.remove(i);
            }
            (Some(b), Some(i)) => back[i] = b,
            (Some(b), None) => {
                let earlier: Vec<&T> = step.before.iter().take_while(|x| key(x) != k).collect();
                let at = earlier.iter().rev().find_map(|x| back.iter().position(|y| key(y) == key(x))).map_or(0, |i| i + 1);
                back.insert(at, b);
            }
            (None, None) => {}
        }
    }
    back
}

/// The user's settings with the step undone, each while it is still as the change left it, each tag's style and each kept
/// filter by itself. Put back beside those set since, the styles or the filters may be too many.
fn restore_prefs(step: Step<Prefs>) -> Result<Prefs, String> {
    let cur = step.cur;
    let styles = put_back(step.part(|p| p.tag_styles.as_ref().map_or(&[][..], TagStyles::get)), |s| s.name.clone());
    let filters = put_back(step.part(|p| p.filters.as_ref().map_or(&[][..], Filters::get)), |f| f.name.clone());
    Ok(Prefs {
        language: step.back(false, |p| p.language),
        reminders: step.back(false, |p| p.reminders.clone()),
        accent: step.back(false, |p| p.accent),
        theme: step.back(false, |p| p.theme),
        plugin_theme: step.back(false, |p| p.plugin_theme.clone()),
        week_start: step.back(false, |p| p.week_start),
        time_grid: step.back(false, |p| p.time_grid),
        time_grid_hours: step.back(false, |p| p.time_grid_hours.clone()),
        holiday_region: step.back(false, |p| p.holiday_region),
        task_colors: step.back(false, |p| p.task_colors),
        countdown_all: step.back(false, |p| p.countdown_all),
        keep_done: step.back(false, |p| p.keep_done),
        log_days: step.back(false, |p| p.log_days),
        keep_chains: step.back(false, |p| p.keep_chains),
        rest_repeats: step.back(false, |p| p.rest_repeats),
        add_to: step.back(false, |p| p.add_to.clone()),
        new_tasks: step.back(false, |p| p.new_tasks),
        root_sort_by: step.back(false, |p| p.root_sort_by),
        root_name: step.back(false, |p| p.root_name.clone()),
        root_color: step.back(false, |p| p.root_color),
        root_icon: step.back(false, |p| p.root_icon),
        hidden_from_next: step.back(false, |p| p.hidden_from_next.clone()),
        calendar_only_mine: step.back(false, |p| p.calendar_only_mine.clone()),
        tidy_prompts: step.back(false, |p| p.tidy_prompts.clone()),
        recap_prompts: step.back(false, |p| p.recap_prompts.clone()),
        ai_pictures: step.back(false, |p| p.ai_pictures),
        tag_styles: if styles == cur.tag_styles.as_ref().map_or(&[][..], TagStyles::get) {
            cur.tag_styles.clone()
        } else {
            Some(styles.try_into()?)
        },
        filters: if filters == cur.filters.as_ref().map_or(&[][..], Filters::get) {
            cur.filters.clone()
        } else {
            Some(filters.try_into()?)
        },
        fixed_time_zone: step.back(false, |p| p.fixed_time_zone.clone()),
        time_zone: step.back(false, |p| p.time_zone.clone()),
        system_language: step.back(false, |p| p.system_language),
    })
}

/// A change as undoing reads it: its number, all it did, what the user was given of that when only some of
/// it, its operations, and the plugin that made it.
type Logged = (i64, String, Option<String>, String, Option<PluginId>, Option<String>);

/// Job `j` as it was before what is undone: what was being organized, failed, as what came of it was
/// thrown away or is undone now; its suggestions to look at, not to be taken again; plugins' actions being done, to do again.
fn was(j: AiJob, now: i64) -> AiJob {
    let j = match (j.state, j.plugins.clone()) {
        (JobState::Running, Some(mut plugins)) => {
            for call in plugins.calls.iter_mut().filter(|c| c.state == CallState::Running) {
                call.state = CallState::Waiting;
            }
            AiJob { state: JobState::Ready, suggestions: Some(Vec::new()), plugins: Some(plugins), ..j }
        }
        (JobState::Running, None) => AiJob { state: JobState::Failed, error: Some(tr!("已撤销")), ..j },
        _ => j,
    };
    AiJob { apply: false, updated_at: now, ..j }
}

impl Cx<'_> {
    /// Restores what a mutation changed, newest change first. Entities that were removed come back
    /// unchanged (same id, and number unless it is taken). Changes whose target is already gone or
    /// back are skipped; bringing something back into a folder or onto a task that is gone fails.
    ///
    /// Only a change the user saw all of can be undone, someone else's in a shared folder too, the
    /// AI jobs in it aside, with their attachments: those are each their owner's, who undoes their
    /// own. An attachment moved from a job to a task is, to everyone else, made there.
    pub(super) fn undo(&mut self, id: MutationId) -> Result<(), ApiError> {
        let row: Option<Logged> = self
            .c
            .query_row(
                "SELECT m.seq, m.effects, d.effects, m.ops, m.plugin, m.hidden FROM log m JOIN deliveries d ON d.seq = m.seq AND d.user_id = ?2
                 WHERE m.id = ?1",
                params![id, self.user],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
            )
            .optional()?;
        let Some((seq, all, own, ops, plugin, hidden)) = row else {
            return Err(ApiError::not_found(tr!("待撤销的改动不存在或已过期")));
        };
        // A change not by a plugin went into plugins' view-only and hidden folders only as the rules have it:
        // the deadlines prerequisites give, an import; so does the user undoing it, not a plugin
        // (docs/design/plugins/folders.md).
        let unbarred = std::mem::replace(&mut self.unbarred, plugin.is_none() && self.plugin.is_none());
        // Settings changed as such are not undone (docs/ui/settings.md#跟着账号的设置); what renaming or
        // deleting a tag changed in them is, and so is that undone again, and what an import, of no operations, did.
        let ops: Vec<serde_json::Value> = serde_json::from_str(&ops)?;
        let settings_only = !ops.is_empty() && ops.iter().all(|o| o["op"] == "prefs.set");
        let seen: Vec<Effect> = serde_json::from_str(own.as_ref().unwrap_or(&all))?;
        // Undone by others than the plugin that made it, what went on in hidden folders stays, as they see none
        // of it (docs/design/plugins/folders.md); so it does when a plugin undoes the user's change.
        let unseen = if plugin != self.plugin { super::hidden_seen(&seen, own.map(|_| all.clone()), hidden)? } else { Vec::new() };
        let all: Vec<Effect> = serde_json::from_str(&all)?;
        let owner = |c: &Change<Share>| match c {
            Change::Created(s) | Change::Deleted(s) | Change::Updated { before: s, .. } => s.owner.clone(),
        };
        if all.iter().any(|e| matches!(e, Effect::Share(c) if owner(c) != self.user)) {
            return Err(ApiError::forbidden(tr!("仅共享人可添加、移除成员或修改权限")));
        }
        // A request is its owner's alone: a change that made one, as handing a task back to AI add does, is
        // theirs to undo.
        let made = |list: &[Effect]| list.iter().filter(|e| matches!(e, Effect::AiJob(Change::Created(_)))).count();
        if made(&all) != made(&seen) {
            return Err(ApiError::forbidden(tr!("该批次中有无权查看的改动，无法撤销")));
        }
        let of_job = |a: &Attachment| matches!(a.holder, Holder::Job(_));
        let jobs: BTreeSet<AttachmentId> = all
            .iter()
            .filter_map(|e| match e {
                Effect::Attachment(Change::Created(a) | Change::Deleted(a)) if of_job(a) => Some(a.id),
                // Taken from a request to the tasks it made. Moved into one, a task's would be gone to the
                // others undoing it, the request keeping it.
                Effect::Attachment(Change::Updated { before, .. }) if of_job(before) => Some(before.id),
                _ => None,
            })
            .collect();
        let shared = |list: &[Effect]| -> Vec<Effect> {
            list.iter()
                .filter(|e| match e {
                    Effect::AiJob(_)
                    | Effect::Person(_)
                    | Effect::Prefs(_)
                    | Effect::Device(_)
                    | Effect::Plugin(_)
                    | Effect::PluginData(_)
                    | Effect::PluginBadge(_)
                    | Effect::PluginMark(_)
                    | Effect::PluginCard(_)
                    | Effect::ReminderHandle(_)
                    | Effect::NextOrder(_) => false,
                    Effect::Attachment(Change::Created(a) | Change::Deleted(a) | Change::Updated { before: a, .. }) => {
                        !jobs.contains(&a.id)
                    }
                    _ => true,
                })
                .map(|e| match e {
                    // A folder shared from within another has no parent for its members, and is as the
                    // plugin's folder or the archived one it is in (Side::folder): where it stayed, that is all
                    // they don't see of it.
                    Effect::Folder(Change::Updated { before, after }) if before.parent_id == after.parent_id => {
                        let turned = before.archived_at != after.archived_at;
                        let of_it = |f: &Folder| Folder {
                            parent_id: None,
                            plugin: None,
                            archived_at: f.archived_at.filter(|_| turned),
                            ..f.clone()
                        };
                        Effect::Folder(Change::Updated { before: of_it(before), after: of_it(after) })
                    }
                    e => e.clone(),
                })
                .collect()
        };
        if shared(&all) != shared(&seen) {
            return Err(ApiError::forbidden(tr!("该批次中有无权查看的改动，无法撤销")));
        }
        // For the tasks carried back with a folder, the numbers they had: while undoing this only.
        for e in &seen {
            if let Effect::Task(Change::Updated { before, .. }) = e {
                self.numbers.entry(before.id).or_insert(before.number);
            }
        }
        let kept_too = puts_back_kept(self.kept_too, &seen);
        // A folder it made goes empty, in turn, freeing its name for one it deleted. Holding what was put
        // in it since, it waits for the end: what it made goes in turn before, what else stays, and the
        // folder with that.
        let ours: HashSet<FolderId> = seen
            .iter()
            .filter_map(|e| match e {
                Effect::Folder(Change::Created(f)) => Some(f.id),
                _ => None,
            })
            .collect();
        let mut made = Vec::new();
        // The tasks this brings back, or sets back to how often they were done: only their records come
        // back, one back from elsewhere having those it came back with. A deletion took the records out
        // before the task, so going backwards the task comes back first; a count is known up front, as
        // a time done again before a time kept a record each had its earlier record taken out after
        // the count went up.
        let mut counted: HashSet<TaskId> = seen
            .iter()
            .filter_map(|e| match e {
                Effect::Task(Change::Updated { before, after }) if before.completions != after.completions => Some(before.id),
                _ => None,
            })
            .collect();
        let edited: HashSet<_> = seen.windows(2).filter_map(|e| Effect::completion_edit(&e[0], &e[1]).map(|(r, _)| r.task_id)).collect();
        // Made by it, a task goes with its records: whatever they are now.
        let made_tasks: HashSet<TaskId> = seen
            .iter()
            .filter_map(|e| match e {
                Effect::Task(Change::Created(t)) => Some(t.id),
                _ => None,
            })
            .collect();
        // The steps that made or changed each task and folder. All of one it changed but where it is goes back at the
        // first, step by step, and only what comes of that is kept: what it was in between may not go with what changed
        // since. One it made goes as it is.
        let (mut task_steps, mut folder_steps) = (HashMap::<TaskId, Vec<usize>>::new(), HashMap::<FolderId, Vec<usize>>::new());
        // Whether each dependency it added or removed was there before the change and after it.
        let mut linked: HashMap<(TaskId, TaskId), (bool, bool)> = HashMap::new();
        for (i, e) in seen.iter().enumerate().filter(|(i, _)| !unseen.contains(i)) {
            match e {
                Effect::Task(Change::Created(t) | Change::Updated { before: t, .. }) => {
                    task_steps.entry(t.id).or_default().push(i);
                }
                Effect::Folder(Change::Created(f) | Change::Updated { before: f, .. }) => {
                    folder_steps.entry(f.id).or_default().push(i);
                }
                Effect::Dependency(link) => {
                    let (Link::Added(d) | Link::Removed(d)) = link;
                    let added = matches!(link, Link::Added(_));
                    linked.entry((d.before, d.after)).or_insert((!added, added)).1 = added;
                }
                _ => {}
            }
        }
        // The dependencies to come back, once all else has: those it added may make a cycle with them.
        let mut unlinked: Vec<Dependency> = Vec::new();
        let so_far = self.done.seen.len();
        let (mut folders, mut tasks) = (Met(HashMap::new()), Met(HashMap::new()));
        let (mut attachments, mut shares, mut prefs) = (Met(HashMap::new()), Met(HashMap::new()), Met(HashMap::new()));
        let mut skip = None;
        for (i, effect) in seen.iter().cloned().enumerate().rev() {
            if skip == Some(i) || unseen.contains(&i) {
                continue;
            }
            match effect {
                Effect::Folder(Change::Created(f)) => match self.visible_folder(f.id)? {
                    Some((_, owner)) if only_folders_of(self.c, f.id, &HashSet::from([f.id]))? => self.delete_folder(f.id, &owner)?,
                    Some(_) => made.push(f.id),
                    None => {}
                },
                Effect::Folder(Change::Deleted(f)) => {
                    // Its ID taken again by one it made, which still holds what was put in it since.
                    if made.contains(&f.id) {
                        return Err(ApiError::conflict(tr!(
                            "文件夹“{{name}}”无法恢复：取代它的文件夹中已加入内容，请先移出",
                            name = f.name.as_str()
                        )));
                    }
                    if store::load_folder(self.c, f.id)?.is_none() {
                        let owner = self
                            .owner_in(f.parent_id)
                            .map_err(|_| ApiError::not_found(tr!("文件夹“{{name}}”原所在的文件夹已删除", name = f.name.as_str())))?;
                        let f = self.unclaimed(f, &owner)?;
                        self.create_folder(Folder { updated_at: self.now, ..f }, &owner)?;
                    }
                }
                Effect::Folder(Change::Updated { before: b, after: a }) => {
                    if let Some((cur, owner)) = self.visible_folder(b.id)? {
                        // Where it is, with its place there.
                        let step = folders.step(b.id, &cur, &b, &a);
                        let (parent_id, sort_key) = step.back_with(false, |f| f.parent_id, |f| (f.parent_id, f.sort_key.clone()));
                        let mut restored = cur.clone();
                        if folder_steps[&b.id][0] == i {
                            for &i in folder_steps[&b.id].iter().rev() {
                                if let Effect::Folder(Change::Updated { before: b, after: a }) = &seen[i] {
                                    restored = restore_folder(folders.step(b.id, &restored, b, a));
                                }
                            }
                        }
                        self.update_folder(cur, &owner, Folder { parent_id, sort_key, ..restored })?;
                    }
                }
                Effect::Task(Change::Created(t)) => {
                    if self.visible_task(t.id)?.is_some() {
                        self.delete_task(t.id)?;
                    }
                }
                Effect::Task(Change::Deleted(t)) => {
                    if store::load_task(self.c, t.id)?.is_none() {
                        let owner = self
                            .owner_in(t.folder_id)
                            .map_err(|_| ApiError::not_found(tr!("“{{title}}”原所在的文件夹已删除", title = t.title.as_str())))?;
                        let number = self.number(&owner, t.id, Some(t.number))?;
                        let restored =
                            Task { number, updated_at: self.now, updated_by: self.user.to_owned(), updated_via: self.via.clone(), ..*t };
                        counted.insert(t.id);
                        self.create_task(restored, &owner)?;
                    }
                }
                Effect::Task(Change::Updated { before: b, after: a }) => {
                    if let Some((cur, owner)) = self.visible_task(b.id)? {
                        // Where it is, with its place there.
                        let step = tasks.step(b.id, &cur, &*b, &*a);
                        let (folder_id, sort_key) = step.back_with(false, |t| t.folder_id, |t| (t.folder_id, t.sort_key.clone()));
                        let mut restored = cur.clone();
                        if task_steps[&b.id][0] == i {
                            for &i in task_steps[&b.id].iter().rev() {
                                let Effect::Task(Change::Updated { before: b, after: a }) = &seen[i] else { continue };
                                // It is to be that time once more, whatever its dates are now; a date correction may
                                // reschedule a repeat even when its summary stays the same.
                                let again = b.completions != a.completions
                                    || edited.contains(&b.id) && (b.due != a.due || b.start != a.start || b.done_at != a.done_at);
                                if again
                                    && (restored.completions != a.completions
                                        || !still_last(&b.completions, &a.completions, &self.completions_since(seq, b.id, so_far)?))
                                {
                                    return Err(ApiError::conflict(tr!(
                                        "“{{title}}”此后又完成或撤销过，请先撤销之后的那次",
                                        title = cur.title.as_str()
                                    )));
                                }
                                restored = restore_task(tasks.step(b.id, &restored, &**b, &**a), again);
                            }
                            // Reminders by when it can be done from go with nothing to go by; so does the day prerequisites
                            // were done, without a due date counting from it.
                            restored.fit_start_reminders();
                            restored.unlocked_on = restored.unlocked_on.filter(|_| restored.due_after.is_some());
                            // Set back part by part, the times may no longer fit together (docs/design/history.md).
                            super::check::check_times(&restored).map_err(|_| ApiError::conflict(tr!("之后又改了时间，无法撤销")))?;
                        }
                        self.update_task(cur, &owner, Task { folder_id, sort_key, ..restored }, Some(b.number))?;
                    }
                }
                Effect::Dependency(Link::Added(d)) => {
                    if linked[&(d.before, d.after)] == (false, true) {
                        // Cut as its tasks were moved back just now, it was still there.
                        self.stay_cut(&d);
                        if let Some(d) = store::load_dependency(self.c, d.before, d.after)?
                            && let Some((t, owner)) = self.visible_task(d.before)?
                        {
                            let space = self.space(&owner, t.folder_id)?;
                            self.delete_dependency(d, &space)?;
                        }
                    }
                }
                Effect::Dependency(Link::Removed(d)) => {
                    if linked[&(d.before, d.after)] == (true, false) {
                        unlinked.push(d);
                    }
                }
                Effect::Completion(Link::Added(r)) => {
                    let replaced = i.checked_sub(1).and_then(|prev| {
                        let (old, _) = Effect::completion_edit(&seen[prev], &seen[i])?;
                        skip = Some(prev);
                        Some(old)
                    });
                    if let Some(cur) = store::load_completion(self.c, r.task_id, &r.due, r.again)?
                        && let Some((t, owner)) = self.visible_task(r.task_id)?
                    {
                        let space = self.space(&owner, t.folder_id)?;
                        if !made_tasks.contains(&r.task_id) && cur != r {
                            return Err(ApiError::conflict(tr!("该完成记录此后又被修改，请先撤销之后的改动")));
                        }
                        self.delete_completion(cur, &space)?;
                        if let Some(old) = replaced {
                            self.record_completion(old.clone())?;
                        }
                    }
                }
                Effect::Completion(Link::Removed(r)) => {
                    if counted.contains(&r.task_id)
                        && self.visible_task(r.task_id)?.is_some()
                        && store::load_completion(self.c, r.task_id, &r.due, r.again)?.is_none()
                    {
                        self.record_completion(r)?;
                    }
                }
                Effect::Attachment(Change::Created(a)) => {
                    if let Some((cur, side)) = self.visible_attachment(a.id)? {
                        self.delete_attachment(cur, side)?;
                    }
                }
                Effect::Attachment(Change::Deleted(a)) => {
                    if store::load_attachment(self.c, a.id)?.is_none() {
                        // Whoever uploaded it: what it belongs to says who sees it.
                        if store::load_file(self.c, a.file)?.is_none() {
                            return Err(ApiError::not_found(tr!("附件“{{name}}”的文件已不在服务器上", name = a.name.as_str())));
                        }
                        let side = self
                            .holder_side(a.holder)
                            .map_err(|_| ApiError::not_found(tr!("附件“{{name}}”所属的事项已删除", name = a.name.as_str())))?;
                        self.create_attachment(a, side)?;
                    }
                }
                Effect::Attachment(Change::Updated { before: b, after: a }) => {
                    if let Some((cur, side)) = self.visible_attachment(b.id)? {
                        let step = attachments.step(b.id, &cur, &b, &a);
                        let mut restored = restore!(step, name, holder);
                        if b.file != a.file && step.as_left(|x| x.file) {
                            if store::load_file(self.c, b.file)?.is_none() {
                                return Err(ApiError::not_found(tr!("附件“{{name}}”的旧内容已清理，不能撤销", name = b.name.as_str())));
                            }
                            (restored.file, restored.media_type, restored.size) = (b.file, b.media_type, b.size);
                        }
                        self.update_attachment(cur, side, restored)?;
                    }
                }
                Effect::AiJob(Change::Created(j)) => {
                    if let Some(cur) = store::load_job(self.c, self.user, j.id)? {
                        let user = self.user;
                        self.delete_job(cur, user)?;
                    }
                }
                Effect::AiJob(Change::Deleted(j)) => {
                    if store::load_job(self.c, self.user, j.id)?.is_none() {
                        self.job_back(*j)?;
                    }
                }
                Effect::AiJob(Change::Updated { before, after }) if before.plugins.is_some() => self.undo_calls(*before, *after)?,
                // Kept with what plugins are to do, the tasks organizing added in the same change: as it was, while as it
                // was left; back if gone (docs/ai.md#用插件的功能).
                Effect::AiJob(Change::Updated { before, after }) if after.plugins.is_some() && before.folder_id == after.folder_id => {
                    match store::load_job(self.c, self.user, after.id)? {
                        Some(cur) if cur.plugins.is_some() && cur.state == JobState::Running => return Err(calls_run()),
                        Some(cur) if AiJob { updated_at: after.updated_at, ..cur.clone() } == *after => {
                            let user = self.user;
                            self.update_job(cur, was(*before, self.now), user)?;
                        }
                        Some(_) => {}
                        None => self.job_back(*before)?,
                    }
                }
                Effect::Prefs(Updated { before: b, after: a }) if !settings_only => {
                    let cur = store::prefs(self.c, self.user)?;
                    let back = restore_prefs(prefs.step((), &cur, &*b, &*a)).map_err(ApiError::conflict)?;
                    self.set_prefs(cur, back)?;
                }
                Effect::PluginData(change) if kept_too => self.undo_kept(change)?,
                Effect::PluginBadge(change) if kept_too => self.undo_kept(change)?,
                Effect::PluginMark(change) if kept_too => self.undo_kept(change)?,
                Effect::PluginCard(change) if kept_too => self.undo_kept(change)?,
                // Starting, failing and retrying are the job's own course, not undone; nor are names, the
                // other settings (docs/ui/settings.md#跟着账号的设置) and devices (docs/design.md#远程锁定和解锁).
                Effect::AiJob(Change::Updated { .. })
                | Effect::Person(_)
                | Effect::Prefs(_)
                | Effect::Device(_)
                | Effect::Plugin(_)
                | Effect::PluginData(_)
                | Effect::PluginBadge(_)
                | Effect::PluginMark(_)
                | Effect::PluginCard(_)
                | Effect::ReminderHandle(_) => {}
                // Where the user had put a task deleted comes back with it; put there anew, it stays as the
                // user's other settings do.
                Effect::NextOrder(Change::Deleted(p)) => {
                    if self.visible_task(p.task)?.is_some() && store::load_next_order(self.c, self.user, p.task)?.is_none() {
                        self.put_own(None, p)?;
                    }
                }
                Effect::NextOrder(_) => {}
                Effect::Share(change) => {
                    let unshared = |s: &Share| Share { members: Vec::new(), viewers: Vec::new(), ..s.clone() };
                    let (b, a) = match change {
                        Change::Created(a) => (unshared(&a), a),
                        Change::Updated { before, after } => (before, after),
                        Change::Deleted(b) => (b.clone(), unshared(&b)),
                    };
                    let Some((f, owner)) = self.visible_folder(b.folder_id)? else { continue };
                    // Those it added go, those it took off come back as they were, and those whose role it
                    // changed have it back, as far as nothing has done so since.
                    let cur = Share { members: store::members(self.c, f.id)?, viewers: store::viewers(self.c, f.id)?, ..b.clone() };
                    let step = shares.step(f.id, &cur, &b, &a);
                    let is_in = |user: &String| cur.members.contains(user);
                    let was_in = |user: &String| step.back(false, |s| s.members.contains(user));
                    let role = |user: &String| if b.viewers.contains(user) { Role::View } else { Role::Edit };
                    for user in a.members.iter().filter(|u| is_in(u) && !was_in(u)) {
                        self.remove_member(&f, &owner, user)?;
                    }
                    for user in b.members.iter().filter(|u| !is_in(u) && was_in(u)) {
                        // Deleted since, they are not back (docs/design.md#账号).
                        let Some(person) = store::person(self.c, user).optional()? else { continue };
                        self.add_member(&f, &owner, person)?;
                        self.set_role(&f, &owner, user, role(user))?;
                    }
                    for user in b.members.iter().filter(|u| a.members.contains(u) && is_in(u)) {
                        if step.back(false, |s| s.viewers.contains(user)) != cur.viewers.contains(user) {
                            self.set_role(&f, &owner, user, role(user))?;
                        }
                    }
                }
            }
        }
        // Of one it removed more than once, adding it anew in between, the last here is the one there was.
        for d in unlinked.into_iter().rev() {
            let (Some((b, b_owner)), Some((a, a_owner))) = (self.visible_task(d.before)?, self.visible_task(d.after)?) else {
                return Err(ApiError::not_found(tr!("待恢复的依赖所关联的事项已删除")));
            };
            let space = self.space(&b_owner, b.folder_id)?;
            // Linked again since, or moved apart, they stay so.
            let linked = store::load_dependency(self.c, d.before, d.after)?.is_some() || self.is_cut(&d);
            if !linked && space == self.space(&a_owner, a.folder_id)? {
                self.create_dependency(d, &space)?;
            }
        }
        for id in made {
            if let Some((_, owner)) = self.visible_folder(id)?
                && only_folders_of(self.c, id, &ours)?
            {
                self.delete_folder(id, &owner)?;
            }
        }
        self.numbers.clear();
        self.unbarred = unbarred;
        Ok(())
    }

    /// Undoes what a change made of the plugins' actions of a job: with those it had done, what they made; the ones it had
    /// done, began or left out, to do again (docs/ai.md#确认和执行).
    fn undo_calls(&mut self, before: AiJob, after: AiJob) -> Result<(), ApiError> {
        if store::load_job(self.c, self.user, after.id)?.is_some_and(|j| j.state == JobState::Running) {
            return Err(calls_run());
        }
        let of = |j: &AiJob, id: RunId| j.plugins.iter().flat_map(|p| &p.calls).find(|c| c.id == id).map(|c| c.state.clone());
        for call in after.plugins.iter().flat_map(|p| &p.calls).rev() {
            if of(&before, call.id).is_some_and(|was| was != call.state) {
                for &m in call.state.made().iter().rev() {
                    self.undo_whole(m)?;
                }
            }
        }
        let Some(cur) = store::load_job(self.c, self.user, after.id)? else { return self.job_back(before) };
        // Asked again since, it has others.
        let Some(mut plugins) = cur.plugins.clone() else { return Ok(()) };
        let back = was(before, self.now);
        let calls: Vec<PluginCall> = back
            .plugins
            .into_iter()
            .flat_map(|p| p.calls)
            .filter_map(|call| match of(&cur, call.id) {
                Some(now) if Some(&now) != of(&after, call.id).as_ref() => Some(PluginCall { state: now, ..call }),
                Some(_) => Some(call),
                None => of(&after, call.id).is_none().then_some(call),
            })
            .collect();
        for call in &mut plugins.calls {
            if let Some(back) = calls.iter().find(|c| c.id == call.id) {
                call.clone_from(back);
            }
        }
        // Those the change left out, after the one they came after.
        for (i, call) in calls.iter().enumerate() {
            if !plugins.calls.iter().any(|c| c.id == call.id) {
                let before = i.checked_sub(1).and_then(|i| plugins.calls.iter().position(|c| c.id == calls[i].id));
                plugins.calls.insert(before.map_or(0, |i| i + 1), call.clone());
            }
        }
        // The suggestions taken as it began went with that.
        let suggestions = if after.suggestions.is_none() { back.suggestions } else { cur.suggestions.clone() };
        let user = self.user;
        self.update_job(cur.clone(), AiJob { state: JobState::Ready, error: None, suggestions, plugins: Some(plugins), ..cur }, user)
    }

    /// Undoes change `id`, made by a plugin's action or taken before it, whoever made it, with what the plugin keeps: not of data that
    /// has been put in place of what it changed, the plugin rolled back or installed anew.
    fn undo_whole(&mut self, id: MutationId) -> Result<(), ApiError> {
        let made = "SELECT plugin, (SELECT value ->> '$.generation' FROM json_each(ops) WHERE value ->> '$.generation' NOTNULL LIMIT 1)
                    FROM log WHERE id = ?1";
        let (plugin, data): (Option<PluginId>, Option<FileId>) =
            self.c.query_row(made, [id], |r| Ok((r.get(0)?, r.get(1)?))).optional()?.unwrap_or_default();
        let package = plugin.as_ref().map(|p| store::load_plugin(self.c, self.user, p)).transpose()?.flatten().and_then(|p| p.package);
        let by = std::mem::replace(&mut self.plugin, plugin);
        let kept_too = std::mem::replace(&mut self.kept_too, data.is_none() || data == package.map(|k| k.generation));
        let numbers = std::mem::take(&mut self.numbers);
        let undone = self.undo(id);
        (self.plugin, self.kept_too, self.numbers) = (by, kept_too, numbers);
        undone
    }

    /// Undoes `change` to something a plugin keeps, still as it left it, while the plugin is there, and the task it is on.
    fn undo_kept<T: Own + OfPlugin>(&mut self, change: Change<T>) -> Result<(), ApiError> {
        let (Change::Created(t) | Change::Deleted(t) | Change::Updated { after: t, .. }) = &change;
        if store::load_plugin(self.c, self.user, t.plugin())?.is_none_or(|p| p.package.is_none()) {
            return Ok(());
        }
        if let Some(task) = t.task()
            && !store::sees_task(self.c, self.user, task)?
        {
            return Ok(());
        }
        let cur = store::in_place_of(self.c, self.user, t)?;
        match change {
            Change::Created(a) if cur.as_ref() == Some(&a) => self.delete_own(a),
            Change::Updated { before, after } if cur.as_ref() == Some(&after) => self.put_own(cur, before),
            Change::Deleted(b) if cur.is_none() => self.put_own(None, b),
            _ => Ok(()),
        }
    }

    fn job_back(&mut self, j: AiJob) -> Result<(), ApiError> {
        if let Some(f) = j.folder_id
            && self.visible_folder(f)?.is_none()
        {
            return Err(ApiError::not_found(tr!("AI 整理请求原所在的文件夹已删除")));
        }
        self.create_job(was(j, self.now))
    }
}

/// Whether undoing a change that did `effects` puts back what plugins keep too, for which the log has it whole (log::keys_alone): one made
/// in a `run` of a plugin's action, and one that did a job's calls or undid them.
pub(crate) fn puts_back_kept(run: bool, effects: &[Effect]) -> bool {
    let of_calls = |change: &Change<Box<AiJob>>| {
        let (Change::Created(j) | Change::Deleted(j) | Change::Updated { before: j, .. }) = change;
        j.plugins.is_some()
    };
    run || effects.iter().any(|e| matches!(e, Effect::AiJob(change) if of_calls(change)))
}

/// Why what came of a job isn't undone now: its calls are being done.
fn calls_run() -> ApiError {
    ApiError::conflict(tr!("插件动作正在执行，请稍后再撤销"))
}

/// Something a plugin keeps: whose it is, and the task it is on, if one.
trait OfPlugin {
    fn plugin(&self) -> &PluginId;
    fn task(&self) -> Option<TaskId> {
        None
    }
}

macro_rules! of_plugin {
    ($($type:ident)+) => { $(impl OfPlugin for $type {
        fn plugin(&self) -> &PluginId {
            &self.plugin
        }
    })+ };
}
of_plugin!(PluginData PluginMark PluginCard);

impl OfPlugin for PluginBadge {
    fn plugin(&self) -> &PluginId {
        &self.plugin
    }

    fn task(&self) -> Option<TaskId> {
        Some(self.task)
    }
}

/// Whether nothing is in a folder but folders in `only`, and in them the same: no task, no AI job.
fn only_folders_of(c: &Connection, id: FolderId, only: &HashSet<FolderId>) -> rusqlite::Result<bool> {
    Ok(store::subtree_tasks(c, id)?.is_empty()
        && store::subtree_jobs(c, id)?.is_empty()
        && store::subtree_folders(c, id)?.iter().all(|f| only.contains(&f.id)))
}

#[cfg(test)]
mod tests {
    #[test]
    fn undoing_a_time_moved_only_this_time_and_done_keeps_a_repeat_changed_since() {
        let due = |v: serde_json::Value| Some(serde_json::from_value::<super::Due>(v).unwrap());
        let moved = due(
            serde_json::json!({ "date": "2026-12-18", "repeat": { "every": 1, "unit": "month", "from": "due", "moved_from": "2026-12-15" } }),
        );
        let done = due(serde_json::json!({ "date": "2027-01-15", "repeat": { "every": 1, "unit": "month", "from": "due" } }));
        let undo = |cur: &Option<super::Due>, before, after, again| {
            super::restore_due(super::Step { cur, before, after, found: cur, left: after }, again)
        };
        assert_eq!(undo(&done, &moved, &done, true), moved);
        let weekly = due(serde_json::json!({ "date": "2027-01-15", "repeat": { "every": 1, "unit": "week", "from": "due" } }));
        let undone = due(serde_json::json!({ "date": "2026-12-18", "repeat": { "every": 1, "unit": "week", "from": "due" } }));
        assert_eq!(undo(&weekly, &moved, &done, true), undone);
        let unmoved = due(serde_json::json!({ "date": "2026-12-18", "repeat": { "every": 1, "unit": "month", "from": "due" } }));
        assert_eq!(undo(&unmoved, &moved, &unmoved, false), moved);
    }
}
