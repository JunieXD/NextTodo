//! Folders: the operations on them, and the writes those are made of.

use std::collections::BTreeSet;

use nexttodo_core::model::{
    Access, Change, Effect, Folder, FolderId, Link, Name, NextOrder, PluginBadge, PluginFolder, ReminderHandle, Show, SortKey, Task, TaskId,
};
use nexttodo_core::ops::{FolderCreate, FolderUpdate};
use nexttodo_core::tr;

use crate::error::ApiError;
use crate::store;
use crate::tools::write::copy_name;

use super::Cx;
use super::done::{Around, Side};
use super::places::Space;

impl Cx<'_> {
    pub(super) fn folder_create(&mut self, op: &FolderCreate) -> Result<(), ApiError> {
        let FolderCreate { id, name, parent_id, sort_key, sort_by, color, icon, description, access, show, plugins } = op;
        if store::folder_id_taken(self.c, *id)? {
            return Err(ApiError::conflict(tr!("文件夹 ID 已存在")));
        }
        let plugin = match (access, &self.plugin) {
            (Some(access), Some(id)) => Some(PluginFolder { id: id.clone(), access: *access, show: show.clone(), plugins: *plugins }),
            (Some(_), None) => return Err(ApiError::forbidden(tr!("只有插件能有自己的文件夹"))),
            (None, _) if show.is_some() => return Err(unowned_show()),
            (None, _) if plugins.is_some() => return Err(unowned_plugins()),
            (None, _) => None,
        };
        check_show(plugin.as_ref())?;
        check_plugins(plugin.as_ref())?;
        let owner = self.owner_in(*parent_id)?;
        let sort_key = match sort_key {
            Some(k) => k.clone(),
            None => SortKey::after(store::last_folder_key(self.c, &owner, *parent_id)?.as_ref()),
        };
        let f = Folder {
            id: *id,
            parent_id: *parent_id,
            name: name.clone(),
            sort_key,
            sort_by: *sort_by,
            color: *color,
            icon: *icon,
            description: description.clone(),
            created_at: self.now,
            updated_at: self.now,
            archived_at: None,
            plugin,
        };
        self.create_folder(f, &owner)
    }

    pub(super) fn folder_update(&mut self, op: &FolderUpdate) -> Result<(), ApiError> {
        let FolderUpdate { id, name, parent_id, sort_key, sort_by, color, icon, description, archived, access, show, plugins } = op;
        let (before, owner) = self.folder(*id)?;
        self.its_plugins(&before)?;
        let mut f = before.clone();
        if let Some(access) = access {
            let Some(p) = f.plugin.as_mut().filter(|p| owner == self.user && self.plugin.as_ref() == Some(&p.id)) else {
                return Err(unowned_access());
            };
            // In the tree an `edit` one may be anywhere, shared and with anything in it, which a `view` one may not.
            if p.shows(Show::Tree) || [p.access, *access].contains(&Access::Hidden) {
                return Err(ApiError::invalid(
                    tr!("插件的文件夹中，只有不在文件夹树里显示的能改 access，只能在 edit 和 view 之间改"),
                    Some("access".into()),
                ));
            }
            p.access = *access;
        }
        if let Some(show) = show {
            // A plugin's folder is of the account it is installed in: another's, shared, is not
            // this one's to show elsewhere, nor one shared from within it (Side::folder).
            let Some(p) = f.plugin.as_mut().filter(|p| owner == self.user && self.plugin.as_ref() == Some(&p.id)) else {
                return Err(unowned_show());
            };
            p.show = show.clone();
            check_show(f.plugin.as_ref())?;
            // In the folder tree or out of it as it was made, as its access is: never out of it once
            // the user could pick it somewhere (docs/design/plugins/folders.md).
            let listed = |f: &Folder| f.plugin.as_ref().is_some_and(|p| p.shows(Show::Tree));
            if listed(&f) != listed(&before) {
                return Err(ApiError::invalid(tr!("插件的文件夹在不在文件夹树里显示，建好就不能改"), Some("show".into())));
            }
        }
        if let Some(plugins) = plugins {
            let Some(p) = f.plugin.as_mut().filter(|p| owner == self.user && self.plugin.as_ref() == Some(&p.id)) else {
                return Err(unowned_plugins());
            };
            p.plugins = *plugins;
            check_plugins(f.plugin.as_ref())?;
        }
        if let Some(name) = name {
            f.name = name.clone();
        }
        if let Some(sort_by) = sort_by {
            f.sort_by = *sort_by;
        }
        if let Some(color) = color {
            f.color = *color;
        }
        if let Some(icon) = icon {
            f.icon = *icon;
        }
        if let Some(description) = description {
            f.description = description.clone();
        }
        if let Some(archived) = archived {
            f.archived_at = archived.then(|| f.archived_at.unwrap_or(self.now));
        }
        if let Some(parent_id) = parent_id {
            f.parent_id = *parent_id;
        }
        if let Some(k) = sort_key {
            f.sort_key = k.clone();
        }
        self.update_folder(before, &owner, f)
    }

    pub(super) fn folder_delete(&mut self, id: FolderId) -> Result<(), ApiError> {
        let (f, owner) = self.folder(id)?;
        self.its_plugins(&f)?;
        self.delete_folder(id, &owner)
    }

    /// Who sees a folder, it being in `space`, and how.
    fn folder_side(&self, f: &Folder, space: &Space) -> Result<Side, ApiError> {
        let root_of = if space.root == Some(f.id) {
            Some(Around { owner: space.owner.clone(), area: self.area(f.id)?, archived: store::archived_around(self.c, f.id)? })
        } else {
            None
        };
        Ok(Side { users: space.people(), root_of })
    }

    fn check_name(&self, owner: &str, f: &Folder) -> Result<(), ApiError> {
        match store::folder_named(self.c, owner, f)? {
            None => Ok(()),
            Some(false) => Err(ApiError::conflict(tr!("同一层级已有名为“{{name}}”的文件夹", name = f.name.as_str()))),
            Some(true) => Err(ApiError::conflict(tr!("同一层级已有名为“{{name}}”的文件夹，它已归档", name = f.name.as_str()))),
        }
    }

    /// Checks that folder `f`, a plugin's, is where it may be: a fenced one at the root, and none in one
    /// (docs/design/plugins/folders.md).
    fn placed(&self, f: &Folder) -> Result<(), ApiError> {
        let (Some(p), Some(parent)) = (&f.plugin, f.parent_id) else { return Ok(()) };
        if p.fenced() {
            return Err(at_root());
        }
        if self.area(parent)?.is_some() {
            return Err(nested());
        }
        Ok(())
    }

    /// Plugin folder `f` as `owner`'s own, its plugin gone: one out of the folder tree, at the root with a name
    /// apart from the user's there, takes one free among them, as an import does.
    pub(super) fn disowned(&self, f: Folder, owner: &str) -> Result<Folder, ApiError> {
        let name = if f.named_among().is_empty() {
            f.name.clone()
        } else {
            let roots = store::root_folder_names(self.c, owner)?;
            Name::try_from(copy_name(f.name.as_str(), |n| roots.contains(&(String::new(), n.to_owned())))).expect("cut short to fit")
        };
        Ok(Folder { plugin: None, name, ..f })
    }

    pub(super) fn create_folder(&mut self, f: Folder, owner: &str) -> Result<(), ApiError> {
        self.placed(&f)?;
        self.check_name(owner, &f)?;
        let space = self.space(owner, f.parent_id)?;
        store::insert_folder(self.c, owner, &f)?;
        self.roots.borrow_mut().insert(f.id, space.root);
        self.areas.borrow_mut().clear();
        self.push(Effect::Folder(Change::Created(f)), Side::default(), space.side(), false);
        Ok(())
    }

    /// Changes a folder. One moved into or out of a shared folder takes along everything in it; its
    /// tasks lose the dependencies on what stays behind, and the assignees who can't see them now.
    pub(super) fn update_folder(&mut self, before: Folder, owner: &str, mut after: Folder) -> Result<(), ApiError> {
        if after == before {
            return Ok(());
        }
        let from = self.space(owner, Some(before.id))?;
        let shared = from.root == Some(before.id);
        // Its description and how it lists its tasks are of what is in it, which the members who can edit
        // change too.
        if shared
            && owner != self.user
            && (Folder { description: before.description.clone(), sort_by: before.sort_by, ..after.clone() }) != before
        {
            return Err(ApiError::forbidden(tr!("仅共享人可改名、移动、归档或删除共享的文件夹")));
        }
        let (new_owner, to) = if after.parent_id == before.parent_id {
            (owner.to_owned(), from.clone())
        } else {
            let new_owner = self.owner_in(after.parent_id)?;
            if let Some(p) = after.parent_id
                && store::in_subtree(self.c, after.id, p)?
            {
                return Err(ApiError::folder_cycle());
            }
            let there = self.space(&new_owner, after.parent_id)?;
            if there.shared() && !store::shared_within(self.c, before.id)?.is_empty() {
                return Err(ApiError::invalid(tr!("共享的文件夹不能移入另一个共享的文件夹"), None));
            }
            self.placed(&after)?;
            Self::stays(self.area_of(&before)?, self.area_of(&after)?, "parent_id")?;
            (new_owner, if shared { from.clone() } else { there })
        };
        if after.parent_id != before.parent_id || after.name != before.name {
            self.check_name(&new_owner, &after)?;
        }
        if shared && after.name != before.name && store::shared_name_taken(self.c, owner, after.name.as_str(), after.id)? {
            return Err(ApiError::conflict(tr!("已共享过名为“{{name}}”的文件夹", name = after.name.as_str())));
        }
        let before_side = self.folder_side(&before, &from)?;
        // Those shared from within it are, to their members, archived as it is (Side::folder).
        let shares = if shared || (after.parent_id, after.archived_at.is_some()) == (before.parent_id, before.archived_at.is_some()) {
            Vec::new()
        } else {
            self.sides_within(before.id)?
        };
        // A folder shared from within this one is, to its members, as the plugin's folder it is in
        // (Side::folder): that changing, they are told anew.
        let area = (after.plugin != before.plugin).then(|| self.area(before.id)).transpose()?;
        let across = to != from;
        if across {
            self.cut_off(before.id, &from)?;
        }
        after.updated_at = self.now;
        store::update_folder(self.c, &new_owner, &after)?;
        if new_owner != owner {
            store::give_subtree(self.c, after.id, &new_owner)?;
        }
        self.roots.borrow_mut().clear();
        self.areas.borrow_mut().clear();
        if across {
            self.carry(after.id, &from, &to)?;
        }
        if let Some(area) = area
            && self.area(after.id)? != area
        {
            for shared in store::shared_within(self.c, after.id)?.into_iter().filter(|&s| s != after.id) {
                self.done.resync.extend(store::members(self.c, shared)?);
            }
        }
        let after_side = self.folder_side(&after, &to)?;
        let id = after.id;
        self.push(Effect::Folder(Change::Updated { before, after }), before_side, after_side, false);
        if !shares.is_empty() {
            for ((f, was), (_, is)) in shares.into_iter().zip(self.sides_within(id)?) {
                self.push(Effect::Folder(Change::Updated { before: f.clone(), after: f }), was, is, true);
            }
        }
        Ok(())
    }

    /// The folders shared from within folder `id`, with who sees them and how.
    fn sides_within(&self, id: FolderId) -> Result<Vec<(Folder, Side)>, ApiError> {
        store::shared_within(self.c, id)?
            .into_iter()
            .map(|id| {
                let (f, owner) = self.folder(id)?;
                let side = self.folder_side(&f, &self.space(&owner, Some(id))?)?;
                Ok((f, side))
            })
            .collect()
    }

    /// Cuts the dependencies between the tasks in the subtree rooted at `id` and those outside it.
    pub(super) fn cut_off(&mut self, id: FolderId, space: &Space) -> Result<(), ApiError> {
        let inside: BTreeSet<TaskId> = store::subtree_tasks(self.c, id)?.into_iter().map(|t| t.id).collect();
        for d in store::subtree_dependencies(self.c, id)? {
            if !(inside.contains(&d.before) && inside.contains(&d.after)) {
                self.cut_dependency(d, space)?;
            }
        }
        Ok(())
    }

    /// Makes what is in the subtree rooted at `id`, moved from `from` to `to`, belong there: its
    /// tasks to `to`'s owner, numbered anew if that is someone else, assigned only to people there;
    /// AI jobs of people who no longer see their folder go to their root, or go, if tidying it. The
    /// folders and the dependencies inside stay as they are, for those who now see them or don't.
    fn carry(&mut self, id: FolderId, from: &Space, to: &Space) -> Result<(), ApiError> {
        for t in store::subtree_tasks(self.c, id)? {
            let mut after = t.clone();
            after.assignees.retain(|u| to.shared() && to.edits(u));
            // Its new number may be the one it had: it is someone else's still.
            let kept = after == t && to.owner == from.owner;
            if to.owner != from.owner {
                after.number = self.number(&to.owner, t.id, self.numbers.get(&t.id).copied())?;
            }
            if !kept {
                store::update_task(self.c, &to.owner, &after)?;
            }
            self.push(Effect::Task(Change::Updated { before: Box::new(t), after: Box::new(after) }), from.side(), to.side(), kept);
        }
        for a in store::subtree_attachments(self.c, id)? {
            self.push(Effect::Attachment(Change::Updated { before: a.clone(), after: a }), from.side(), to.side(), true);
        }
        for (j, owner) in store::subtree_jobs(self.c, id)? {
            if !to.edits(&owner) {
                self.drop_job(j, &owner)?;
            }
        }
        for f in store::subtree_folders(self.c, id)? {
            if f.id != id {
                self.push(Effect::Folder(Change::Updated { before: f.clone(), after: f }), from.side(), to.side(), true);
            }
        }
        for d in store::subtree_dependencies(self.c, id)? {
            self.push(Effect::Dependency(Link::Added(d)), from.side(), to.side(), true);
        }
        for r in store::subtree_completions(self.c, id)? {
            self.push(Effect::Completion(Link::Added(r)), from.side(), to.side(), true);
        }
        self.carry_own(store::in_subtree_of::<PluginBadge>(self.c, id)?, &from.side(), &to.side());
        self.carry_own(store::in_subtree_of::<ReminderHandle>(self.c, id)?, &from.side(), &to.side());
        self.carry_own(store::in_subtree_of::<NextOrder>(self.c, id)?, &from.side(), &to.side());
        Ok(())
    }

    /// Records the removal of everything in the subtree (dependencies, attachments, completion records,
    /// tasks, AI jobs, folders deepest first)
    /// so that undo can bring it all back in reverse order. Folders are deleted one by one, deepest
    /// first, because a single cascade through a deep tree would hit SQLite's trigger depth limit.
    /// Shared folders inside go first, as their members see them. A shared folder stops being
    /// shared first, its tasks assigned to nobody before, so that bringing it back shares it again
    /// and then assigns them again.
    pub(super) fn delete_folder(&mut self, id: FolderId, owner: &str) -> Result<(), ApiError> {
        let space = self.space(owner, Some(id))?;
        if space.root == Some(id) {
            if owner != self.user {
                return Err(ApiError::forbidden(tr!("仅共享人可改名、移动、归档或删除共享的文件夹")));
            }
            for t in store::subtree_tasks(self.c, id)?.into_iter().filter(|t| !t.assignees.is_empty()) {
                let after = Task { assignees: Vec::new(), ..t.clone() };
                store::update_task(self.c, owner, &after)?;
                self.push(Effect::Task(Change::Updated { before: Box::new(t), after: Box::new(after) }), space.side(), space.side(), false);
            }
            self.push(Effect::Share(Change::Deleted(space.share(id))), space.side(), Side::default(), false);
        } else if space.root.is_none() {
            for shared in store::shared_within(self.c, id)? {
                self.delete_folder(shared, owner)?;
            }
        }
        for d in store::subtree_dependencies(self.c, id)? {
            self.push(Effect::Dependency(Link::Removed(d)), space.side(), Side::default(), false);
        }
        for a in store::subtree_attachments(self.c, id)? {
            self.delete_attachment(a, space.side())?;
        }
        for r in store::subtree_completions(self.c, id)? {
            self.push(Effect::Completion(Link::Removed(r)), space.side(), Side::default(), false);
        }
        // Gone with their tasks.
        self.own_gone(store::in_subtree_of::<PluginBadge>(self.c, id)?, &space.side());
        self.own_gone(store::in_subtree_of::<ReminderHandle>(self.c, id)?, &space.side());
        self.own_gone(store::in_subtree_of::<NextOrder>(self.c, id)?, &space.side());
        for t in store::subtree_tasks(self.c, id)? {
            self.push(Effect::Task(Change::Deleted(Box::new(t))), space.side(), Side::default(), false);
        }
        for (j, owner) in store::subtree_jobs(self.c, id)? {
            self.delete_job(j, &owner)?;
        }
        for f in store::subtree_folders(self.c, id)? {
            let side = self.folder_side(&f, &space)?;
            store::delete_folder(self.c, f.id)?;
            self.push(Effect::Folder(Change::Deleted(f)), side, Side::default(), false);
        }
        self.roots.borrow_mut().clear();
        Ok(())
    }

    /// Folder `f` as it comes back into `owner`'s data: a plugin's, the plugin removed there since, as theirs,
    /// as the removal left the plugin's others; but a hidden one, which no one else sees
    /// (docs/design/plugins/folders.md).
    pub(super) fn unclaimed(&self, f: Folder, owner: &str) -> Result<Folder, ApiError> {
        let gone = match &f.plugin {
            Some(p) if p.access != Access::Hidden => store::load_plugin(self.c, owner, &p.id)?.is_none_or(|p| p.package.is_none()),
            _ => false,
        };
        if gone { self.disowned(f, owner) } else { Ok(f) }
    }
}

fn at_root() -> ApiError {
    ApiError::invalid(tr!("插件 view、hidden 或不在文件夹树里显示的文件夹只能在根目录"), Some("parent_id".into()))
}

fn nested() -> ApiError {
    ApiError::invalid(tr!("插件 view、hidden 或不在文件夹树里显示的文件夹里不能再有插件的文件夹"), Some("parent_id".into()))
}

/// Why `access` is turned down on a folder other than the plugin's own.
fn unowned_access() -> ApiError {
    ApiError::invalid(tr!("只有插件自己的文件夹能设置 access，且只有这个插件能改"), Some("access".into()))
}

/// Why `show` is turned down on a folder other than the plugin's own.
fn unowned_show() -> ApiError {
    ApiError::invalid(tr!("只有插件自己的文件夹能设置 show，且只有这个插件能改"), Some("show".into()))
}

/// Why `plugins` is turned down on a folder other than the plugin's own.
fn unowned_plugins() -> ApiError {
    ApiError::invalid(tr!("只有插件自己的文件夹能设置 plugins，且只有这个插件能改"), Some("plugins".into()))
}

/// Turns down `plugins` on a folder but a hidden one: other plugins do as `access` says in the others.
fn check_plugins(p: Option<&PluginFolder>) -> Result<(), ApiError> {
    match p {
        Some(p) if p.access != Access::Hidden && p.plugins.is_some() => {
            Err(ApiError::invalid(tr!("只有 hidden 的文件夹能开放给别的插件，别的照 access"), Some("plugins".into())))
        }
        _ => Ok(()),
    }
}

/// Turns down `show` on a hidden folder, which shows nowhere.
fn check_show(p: Option<&PluginFolder>) -> Result<(), ApiError> {
    match p {
        Some(p) if p.access == Access::Hidden && p.show.is_some() => {
            Err(ApiError::invalid(tr!("hidden 的文件夹不显示在任何地方，不能设置 show"), Some("show".into())))
        }
        _ => Ok(()),
    }
}
