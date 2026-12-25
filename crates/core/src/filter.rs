//! Which tasks a filter picks (docs/ui/next.md#接下来的筛选).
//! The web app has a TypeScript twin of this module, `next-filter.ts`; both are checked against
//! `fixtures/board.json`.

use std::collections::HashMap;

use crate::board::{Board, FolderPicks, Status, making};
use crate::model::{BadgeText, Date, Due, FilterDue, FilterState, Picks, PluginBadge, PluginId, Task, TaskId};

/// Whether `filter`, as kept, lets each task through, going by `badges`: folders ticked that were deleted, are
/// no longer shared or are out of the folder tree count no more, all of them when none is left
/// (docs/design/tags.md#筛选). For “接下来” (`next`), by the folders hidden from it too (`Board::picks`).
pub fn passes<'a>(b: &'a Board, filter: &'a Picks, badges: &'a [PluginBadge], next: bool) -> impl Fn(&Task) -> bool + 'a {
    let mut folders: Vec<_> = filter.folders.iter().copied().filter(|f| f.is_none_or(|id| b.in_tree(id))).collect();
    let gone = folders.is_empty() && !filter.folders.is_empty();
    if folders.is_empty() {
        folders.push(None);
    }
    move |t| {
        let has =
            |(p, texts): (&PluginId, &Vec<BadgeText>)| badges.iter().any(|x| x.task == t.id && x.plugin == *p && texts.contains(&x.text));
        let by = FolderPicks { folders: &folders, except_folders: &filter.except_folders, direct: filter.direct && !gone };
        b.picks(t.folder_id, by, next)
            && (t.starred || !filter.starred)
            && (filter.tags.is_empty() || filter.tags.iter().any(|g| t.tags.contains(g)))
            && (!filter.every_tag || filter.tags.iter().all(|g| t.tags.contains(g)))
            && !filter.except_tags.iter().any(|g| t.tags.contains(g))
            && filter.badges.iter().all(has)
            && !filter.except_badges.iter().any(has)
            && filter.assignee.as_ref().is_none_or(|who| match who {
                Some(who) => t.assignees.contains(who),
                None => t.assignees.is_empty() && b.share(t.folder_id).is_some(),
            })
            // By the days in UTC, for it to be the same wherever it is worked out.
            && filter.idle.is_none_or(|n| b.now().today.days_after(&Date::utc(t.updated_at)) >= i64::from(u16::from(n)))
    }
}

/// Whether task `t` is, as a filter's page has it, one that can be done, as those ended were, or one that can't yet, put aside too.
pub fn in_state(b: &Board, state: FilterState, t: &Task) -> bool {
    matches!(b.status(t), Status::Waiting { .. } | Status::Paused | Status::Archived) == (state == FilterState::Waiting)
}

/// What can't be done yet, as a filter's page by `state` lists it, but for those the rest of the filter leaves out: those waiting;
/// on one of those alone, the paused ones after them (docs/ui/pages.md#更多条件).
pub fn held<'a>(b: &Board<'a>, state: Option<FilterState>) -> Vec<&'a Task> {
    let mut held = b.waiting();
    if state == Some(FilterState::Waiting) {
        held.extend(b.paused());
    }
    held
}

/// Whether “接下来” leaves repeating task `t` out today, but where it is picked by the days to come: done today, it is next
/// to be done, by `due_by`, on a later one, and comes back tomorrow (docs/design.md#接下来).
pub fn rests(b: &Board, due_by: &HashMap<TaskId, (&Task, &Due)>, t: &Task) -> bool {
    making(due_by, t).is_some_and(|(date, _)| date > b.now().today.as_str()) && b.done_today(t)
}

/// Whether each task is to be done by `due` as of `today`, by `due_by`, the deadlines of others they are to make.
pub fn made_by<'a>(due: FilterDue, due_by: &'a HashMap<TaskId, (&'a Task, &'a Due)>, today: &Date) -> impl Fn(&'a Task) -> bool + 'a {
    let [today, tomorrow, week] = [0, 1, 7].map(|n| today.plus(n));
    move |t| {
        let date = making(due_by, t).map(|(date, _)| date);
        match due {
            FilterDue::Today => date.is_some_and(|d| d <= today.as_str()),
            FilterDue::Tomorrow => date == Some(tomorrow.as_str()),
            FilterDue::Week => date.is_some_and(|d| d <= week.as_str()),
            FilterDue::Never => date.is_none(),
        }
    }
}
