//! The records of the times a repeating task was done, and which change did a task last.

use std::collections::BTreeMap;

use nexttodo_core::model::{Change, Completion, Completions, Date, Effect, Link, MutationId, PluginId, Task, TaskId};
use rusqlite::params;

use crate::error::ApiError;
use crate::store;

use super::Cx;
use super::done::Side;
use super::places::Space;

impl Cx<'_> {
    /// Records a time its task was done.
    pub(super) fn record_completion(&mut self, r: Completion) -> Result<(), ApiError> {
        let (t, owner) = self.task(r.task_id)?;
        let space = self.space(&owner, t.folder_id)?;
        store::insert_completion(self.c, &r)?;
        self.push(Effect::Completion(Link::Added(r)), Side::default(), space.side(), false);
        Ok(())
    }

    pub(super) fn delete_completion(&mut self, r: Completion, space: &Space) -> Result<(), ApiError> {
        store::delete_completion(self.c, &r)?;
        self.push(Effect::Completion(Link::Removed(r)), space.side(), Side::default(), false);
        Ok(())
    }

    /// The change whose undoing takes back the last time task `task` was done, as `lastDone` in
    /// apps/web/src/domain/apply/records.ts finds it (docs/ui/dialogs.md).
    pub(super) fn completed_at(&self, task: &Task) -> Result<Option<MutationId>, ApiError> {
        if if task.done_at.is_none() { task.due.as_ref().and_then(|d| d.repeat.as_ref()).is_none() } else { task.dropped } {
            return Ok(None);
        }
        let mut rows = self.c.prepare(
            "SELECT m.id, m.effects, d.effects, m.plugin, m.hidden FROM log m JOIN deliveries d ON d.seq = m.seq AND d.user_id = ?2
             WHERE m.effects LIKE ?1 ORDER BY m.seq",
        )?;
        let logged = rows
            .query_map(params![format!("%{}%", task.id), self.user], |r| {
                Ok((
                    r.get::<_, MutationId>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, Option<PluginId>>(3)?,
                    r.get(4)?,
                ))
            })?
            .collect::<rusqlite::Result<Vec<(MutationId, String, Option<String>, Option<PluginId>, Option<String>)>>>()?;
        let seen: Vec<Vec<Effect>> =
            logged.iter().map(|(_, all, own, _, _)| serde_json::from_str(own.as_ref().unwrap_or(all))).collect::<Result<_, _>>()?;
        let changes: Vec<Vec<Counted>> = seen.iter().map(|effects| counted(effects, task.id)).collect();
        let Some(i) = last_counting(&changes) else { return Ok(None) };
        let count = |c: &Option<Completions>| c.as_ref().map_or(0, |c| c.count.get());
        let done = changes[i].last().is_some_and(|(was, now)| count(now) > count(was) && *now == task.completions);
        let (id, all, own, plugin, hidden) = &logged[i];
        // What undoing it leaves, in a plugin's hidden folders, is no other change.
        // As undoing it leaves them.
        let left = if plugin.is_some() && *plugin != self.plugin {
            super::hidden_seen(&seen[i], own.as_ref().map(|_| all.clone()), hidden.clone())?
        } else {
            Vec::new()
        };
        let its = |e: &Effect| match e {
            Effect::Task(Change::Updated { after, .. }) => after.id == task.id,
            Effect::Completion(Link::Added(r) | Link::Removed(r)) => r.task_id == task.id,
            Effect::ReminderHandle(Change::Created(h) | Change::Deleted(h) | Change::Updated { before: h, .. }) => h.task == task.id,
            _ => false,
        };
        let alone = seen[i].iter().enumerate().all(|(n, e)| left.contains(&n) || its(e));
        // The records it left as it left them: else undoing it fails.
        let mut left: BTreeMap<(&Date, u32), Option<&Completion>> = BTreeMap::new();
        for e in &seen[i] {
            match e {
                Effect::Completion(Link::Added(r)) if r.task_id == task.id => left.insert((&r.due, r.again), Some(r)),
                Effect::Completion(Link::Removed(r)) if r.task_id == task.id => left.insert((&r.due, r.again), None),
                _ => None,
            };
        }
        let mut kept = true;
        for r in left.into_values().flatten() {
            kept &= store::load_completion(self.c, r.task_id, &r.due, r.again)?.as_ref() == Some(r);
        }
        Ok((done && alone && kept && (task.done_at.is_none() || done_by(&seen, task.id) == Some(i))).then_some(*id))
    }

    /// How often task `id` was done, as each change after the mutation numbered `seq` changed it (`counted`), in order,
    /// then as this one did in what it did before undoing that one, `so_far` parts.
    pub(super) fn completions_since(&self, seq: i64, id: TaskId, so_far: usize) -> Result<Vec<Vec<Counted>>, ApiError> {
        let mut since = self.c.prepare("SELECT effects FROM log WHERE seq > ?1 AND effects LIKE ?2 ORDER BY seq")?;
        let mut changes = Vec::new();
        for logged in since.query_map(params![seq, format!("%{id}%")], |r| r.get::<_, String>(0))? {
            let effects: Vec<Effect> = serde_json::from_str(&logged?)?;
            changes.push(counted(&effects, id));
        }
        let done: Vec<Effect> = self.done.seen[..so_far].iter().map(|s| s.effect.clone()).collect();
        changes.push(counted(&done, id));
        Ok(changes)
    }
}

/// How often a task was done before a change and after it.
pub(super) type Counted = (Option<Completions>, Option<Completions>);

/// How `effects`, one change, took how often task `id` was done, in order: before each time it changed that and after.
fn counted(effects: &[Effect], id: TaskId) -> Vec<Counted> {
    let steps = effects.iter().filter_map(|e| match e {
        Effect::Task(Change::Updated { before, after }) if after.id == id && before.completions != after.completions => {
            Some((before.completions.clone(), after.completions.clone()))
        }
        _ => None,
    });
    steps.collect()
}

/// Whether a change that took how often a task was done from `before` to `after` is still the last that counts, as `later`,
/// how each change since took it step by step, has it (docs/design/history.md).
pub(super) fn still_last<T: Clone + PartialEq>(before: &T, after: &T, later: &[Vec<(T, T)>]) -> bool {
    let changes = [&[vec![(before.clone(), after.clone())]], later].concat();
    last_counting(&changes) == Some(0)
}

/// Of `seen`, the change that marked task `task` done as it is now, as `doneBy` in
/// apps/web/src/domain/apply/records.ts finds it.
fn done_by(seen: &[Vec<Effect>], task: TaskId) -> Option<usize> {
    struct Turn {
        at: usize,
        was: Option<i64>,
        now: Option<i64>,
        counted: bool,
    }
    let mut turns: Vec<Turn> = Vec::new();
    for (at, effects) in seen.iter().enumerate() {
        for e in effects {
            let Effect::Task(Change::Updated { before, after }) = e else { continue };
            if after.id != task {
                continue;
            }
            let (was, now, counted) = (before.done_at, after.done_at, before.completions != after.completions);
            if was.is_some() && now.is_some() {
                if let Some(top) = turns.last_mut().filter(|t| t.now == was) {
                    top.now = now;
                }
            } else if was != now {
                if turns.last().is_some_and(|t| t.was == now && t.now == was && t.counted == counted) {
                    turns.pop();
                } else {
                    turns.push(Turn { at, was, now, counted });
                }
            }
        }
    }
    turns.last().filter(|t| t.was.is_none()).map(|t| t.at)
}

/// Of `changes`, how each in order took how often a task was done, step by step, the last that still counts. One undoing the
/// last takes it back, with what that had taken back counting again; what else a change did counts, as one. As
/// `lastCounting` in apps/web/src/domain/apply/records.ts.
fn last_counting<T: PartialEq>(changes: &[Vec<(T, T)>]) -> Option<usize> {
    struct Turn<'a, T> {
        at: usize,
        from: &'a T,
        to: &'a T,
        /// The last that counted before it, by its place in `turns`.
        before: Option<usize>,
    }
    let mut turns: Vec<Turn<T>> = Vec::new();
    let mut last = None;
    for (at, steps) in changes.iter().enumerate() {
        let before = last;
        for (from, to) in steps {
            match last.map(|i: usize| &mut turns[i]) {
                Some(turn) if turn.at == at => turn.to = to,
                Some(turn) if turn.to == from && turn.from == to => last = turn.before,
                _ => {
                    last = Some(turns.len());
                    turns.push(Turn { at, from: &steps[0].0, to, before });
                }
            }
        }
    }
    last.map(|i| turns[i].at)
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_time_done_is_still_the_last_as_the_fixtures_say() {
        #[derive(serde::Deserialize)]
        struct Case {
            name: String,
            done: (i64, i64),
            later: Vec<Vec<(i64, i64)>>,
            last: bool,
        }
        let cases: Vec<Case> = serde_json::from_str(include_str!("../../../../fixtures/undo-done.json")).unwrap();
        for c in cases {
            assert_eq!(super::still_last(&c.done.0, &c.done.1, &c.later), c.last, "{}", c.name);
        }
    }
}
