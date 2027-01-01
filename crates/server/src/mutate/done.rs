//! What a change did, and who sees each part of it.

use std::collections::BTreeSet;

use nexttodo_core::model::{Change, Effect, Folder, Link, MutationId, PluginFolder};
use nexttodo_core::ops::Op;
use serde_json::Value;

/// What a change did, and who sees each part of it.
#[derive(Default)]
pub struct Done {
    pub(super) seen: Vec<Seen>,
    /// Who is to download everything again: those who joined or left a shared folder.
    pub(super) resync: Vec<String>,
    /// The changes `completion.undo` undid, in order.
    pub(super) undid: Vec<MutationId>,
    /// The values `plugin.patch` came to, in order.
    pub(super) patched: Vec<Value>,
}

/// One part of a change, with who saw it before and who sees it after.
pub(super) struct Seen {
    pub(super) effect: Effect,
    pub(super) before: Side,
    pub(super) after: Side,
    /// Nothing changed but who sees it: something moved into or out of a shared folder along with
    /// the folder it is in.
    pub(super) kept: bool,
}

#[derive(Clone, Default)]
pub(super) struct Side {
    pub(super) users: Vec<String>,
    /// When this is a shared folder, where it is, which its owner alone sees.
    pub(super) root_of: Option<Around>,
}

/// Where the folder shared by `owner` is: in a plugin's fenced folder, or one `archived`. To the others it is at the
/// top, as that folder is (docs/api.md#共享).
#[derive(Clone)]
pub(super) struct Around {
    pub(super) owner: String,
    pub(super) area: Option<PluginFolder>,
    pub(super) archived: Option<i64>,
}

impl Side {
    pub(super) fn of(users: Vec<String>) -> Side {
        Side { users, root_of: None }
    }

    pub(super) fn has(&self, user: &str) -> bool {
        self.users.iter().any(|u| u == user)
    }

    /// `user` alone, if on this side.
    pub(super) fn only(&self, user: &str) -> Side {
        Side::of(if self.has(user) { vec![user.to_owned()] } else { Vec::new() })
    }

    /// The folder as `user` sees it.
    fn folder(&self, f: &Folder, user: &str) -> Folder {
        match &self.root_of {
            Some(around) if around.owner != user => Folder {
                parent_id: None,
                plugin: f.plugin.clone().or_else(|| around.area.clone()),
                archived_at: f.archived_at.or(around.archived),
                ..f.clone()
            },
            _ => f.clone(),
        }
    }
}

impl Done {
    /// A change read from the drive, as its effects were written here: local mode has one user,
    /// who sees all of it (docs/local/drive.md#读入).
    pub(crate) fn replayed(effects: Vec<Effect>, user: &str) -> Done {
        let side = Side::of(vec![user.to_owned()]);
        let seen = effects.into_iter().map(|effect| Seen { effect, before: side.clone(), after: side.clone(), kept: false }).collect();
        Done { seen, ..Done::default() }
    }

    /// `ops`, which made it, as they went: each `completion.undo` run here as the `undo` it was, for the history to tell
    /// what it undid; each `plugin.patch` as what it set. Those replayed from the drive went as they were written there.
    pub(crate) fn ops(&self, ops: &[Op]) -> Vec<Op> {
        let (mut undid, mut patched) = (self.undid.iter(), self.patched.iter());
        ops.iter()
            .map(|op| match op {
                Op::CompletionUndo { .. } => undid.next().map_or_else(|| op.clone(), |&mutation| Op::Undo { mutation }),
                Op::PluginPatch { plugin, generation, key, .. } => {
                    let value = patched.next().expect("each as it ran").clone();
                    Op::PluginSet { plugin: plugin.clone(), generation: *generation, key: key.clone(), value }
                }
                _ => op.clone(),
            })
            .collect()
    }

    /// Everything it did.
    pub fn effects(&self) -> Vec<Effect> {
        self.seen.iter().filter(|s| !s.kept).map(|s| s.effect.clone()).collect()
    }

    /// Everyone it concerns, `actor` too.
    pub(super) fn users<'a>(&'a self, actor: &'a str) -> BTreeSet<&'a str> {
        let mut users: BTreeSet<&str> =
            self.seen.iter().flat_map(|s| s.before.users.iter().chain(&s.after.users)).map(String::as_str).collect();
        users.insert(actor);
        users
    }

    /// What `user` sees of it.
    pub fn view(&self, user: &str) -> Vec<Effect> {
        self.seen
            .iter()
            .filter_map(|s| {
                let (b, a) = (s.before.has(user), s.after.has(user));
                match &s.effect {
                    Effect::Folder(change) => {
                        // One kept as it is may be archived with what it is in.
                        let seen = sided(change, b, a, false)?;
                        let masked = match seen {
                            Change::Created(f) => Change::Created(s.after.folder(&f, user)),
                            Change::Deleted(f) => Change::Deleted(s.before.folder(&f, user)),
                            Change::Updated { before, after } => {
                                let (before, after) = (s.before.folder(&before, user), s.after.folder(&after, user));
                                if before == after {
                                    return None;
                                }
                                Change::Updated { before, after }
                            }
                        };
                        Some(Effect::Folder(masked))
                    }
                    Effect::Task(change) => sided(change, b, a, s.kept).map(Effect::Task),
                    Effect::Attachment(change) => sided(change, b, a, s.kept).map(Effect::Attachment),
                    Effect::AiJob(change) => sided(change, b, a, s.kept).map(Effect::AiJob),
                    Effect::Share(change) => sided(change, b, a, s.kept).map(Effect::Share),
                    Effect::Person(change) => sided(change, b, a, s.kept).map(Effect::Person),
                    Effect::Prefs(u) => (b && a && !s.kept).then(|| Effect::Prefs(u.clone())),
                    Effect::Device(change) => sided(change, b, a, s.kept).map(Effect::Device),
                    Effect::Plugin(change) => sided(change, b, a, s.kept).map(Effect::Plugin),
                    Effect::PluginData(change) => sided(change, b, a, s.kept).map(Effect::PluginData),
                    Effect::PluginBadge(change) => sided(change, b, a, s.kept).map(Effect::PluginBadge),
                    Effect::PluginMark(change) => sided(change, b, a, s.kept).map(Effect::PluginMark),
                    Effect::PluginCard(change) => sided(change, b, a, s.kept).map(Effect::PluginCard),
                    Effect::ReminderHandle(change) => sided(change, b, a, s.kept).map(Effect::ReminderHandle),
                    Effect::NextOrder(change) => sided(change, b, a, s.kept).map(Effect::NextOrder),
                    Effect::Dependency(link) => linked(link, b, a, s.kept).map(Effect::Dependency),
                    Effect::Completion(link) => linked(link, b, a, s.kept).map(Effect::Completion),
                }
            })
            .collect()
    }
}

/// A link as someone sees it who saw it before (`before`) or sees it after (`after`): one `kept`,
/// carried along with its task, comes to whoever sees it now and goes from whoever doesn't.
fn linked<T: Clone>(l: &Link<T>, before: bool, after: bool, kept: bool) -> Option<Link<T>> {
    match (l, kept, before, after) {
        (Link::Added(x), true, false, true) | (Link::Added(x), false, _, true) => Some(Link::Added(x.clone())),
        (Link::Added(x), true, true, false) | (Link::Removed(x), false, true, _) => Some(Link::Removed(x.clone())),
        _ => None,
    }
}

/// A change as someone sees it who saw what it changed (`before`) or sees what it made (`after`).
fn sided<T: Clone>(c: &Change<T>, before: bool, after: bool, kept: bool) -> Option<Change<T>> {
    match (c, before, after) {
        (Change::Updated { .. }, true, true) if kept => None,
        (Change::Updated { before: b, after: a }, true, true) => Some(Change::Updated { before: b.clone(), after: a.clone() }),
        (Change::Updated { before: b, .. }, true, false) => Some(Change::Deleted(b.clone())),
        (Change::Updated { after: a, .. }, false, true) => Some(Change::Created(a.clone())),
        (Change::Created(x), _, true) => Some(Change::Created(x.clone())),
        (Change::Deleted(x), true, _) => Some(Change::Deleted(x.clone())),
        _ => None,
    }
}
