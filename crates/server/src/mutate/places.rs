//! Where things are, who sees them, and what the user may find or change there.

use nexttodo_core::model::{Access, AiJob, AiJobId, Folder, FolderId, PluginFolder, PluginId, Share, Task, TaskId};
use nexttodo_core::tr;

use crate::error::ApiError;
use crate::store;

use super::Cx;
use super::done::Side;

/// Where something is, as far as who can see it: its owner's own data, or a folder its owner shares.
#[derive(Clone, PartialEq, Eq)]
pub(super) struct Space {
    pub(super) owner: String,
    /// The shared folder.
    pub(super) root: Option<FolderId>,
    pub(super) members: Vec<String>,
    /// Those of the members who can only view it.
    pub(super) viewers: Vec<String>,
    /// The plugin whose hidden folder it is in (docs/design/plugins/folders.md).
    pub(super) hidden: Option<PluginId>,
    /// What the one making the change can't do there, being another than the plugin whose folder it is:
    /// change it, in a view-only one, or see it, in a hidden one.
    pub(super) barred: Option<Access>,
}

impl Space {
    pub(super) fn shared(&self) -> bool {
        self.root.is_some()
    }

    pub(super) fn sees(&self, user: &str) -> bool {
        self.barred != Some(Access::Hidden) && (self.owner == user || self.members.iter().any(|m| m == user))
    }

    pub(super) fn edits(&self, user: &str) -> bool {
        self.sees(user) && !self.viewers.iter().any(|v| v == user) && self.barred.is_none()
    }

    pub(super) fn people(&self) -> Vec<String> {
        std::iter::once(&self.owner).chain(&self.members).cloned().collect()
    }

    pub(super) fn side(&self) -> Side {
        Side::of(self.people())
    }

    /// As shared, it being folder `id`.
    pub(super) fn share(&self, id: FolderId) -> Share {
        Share { folder_id: id, owner: self.owner.clone(), members: self.members.clone(), viewers: self.viewers.clone() }
    }
}

impl Cx<'_> {
    /// The shared folder `id` is in, or is.
    pub(super) fn root(&self, id: FolderId) -> Result<Option<FolderId>, ApiError> {
        if let Some(root) = self.roots.borrow().get(&id) {
            return Ok(*root);
        }
        let root = store::shared_root(self.c, id)?;
        self.roots.borrow_mut().insert(id, root);
        Ok(root)
    }

    /// The plugin's fenced folder `id` is, or is in: one at the root.
    pub(super) fn area(&self, id: FolderId) -> Result<Option<PluginFolder>, ApiError> {
        if let Some(area) = self.areas.borrow().get(&id) {
            return Ok(area.clone());
        }
        let area = store::plugin_area(self.c, id)?;
        self.areas.borrow_mut().insert(id, area.clone());
        Ok(area)
    }

    /// The plugin's fenced folder what is in folder `f`, as it is to be, is in.
    pub(super) fn area_of(&self, f: &Folder) -> Result<Option<PluginFolder>, ApiError> {
        match f.parent_id {
            Some(p) => self.area(p),
            None => Ok(f.plugin.clone().filter(PluginFolder::fenced)),
        }
    }

    /// What is in a plugin's fenced folder stays in it, and nothing comes in from outside: where something is
    /// tells for good whom it is for and where it shows (docs/design/plugins/folders.md).
    pub(super) fn stays(was: Option<PluginFolder>, is: Option<PluginFolder>, field: &str) -> Result<(), ApiError> {
        // Not by `plugins`: the plugin opens and closes its folders to other plugins as it likes.
        let fence = |p: Option<PluginFolder>| p.map(|p| (p.id, p.access, p.show));
        if fence(was) != fence(is) {
            return Err(ApiError::invalid(tr!("不能移进或移出插件 view、hidden 或不在文件夹树里显示的文件夹"), Some(field.into())));
        }
        Ok(())
    }

    /// Where something of `owner`'s in `folder` is, to be changed: not where the user can only view it,
    /// which every change of anything finds out by (docs/design/sharing.md), nor in a plugin's view-only
    /// folder but by that plugin (docs/design/plugins/folders.md).
    pub(super) fn space(&self, owner: &str, folder: Option<FolderId>) -> Result<Space, ApiError> {
        let space = self.place(owner, folder)?;
        if space.viewers.iter().any(|v| v == self.user) {
            return Err(ApiError::forbidden(tr!("只能查看该共享文件夹，不能修改")));
        }
        if space.barred == Some(Access::View) {
            return Err(ApiError::forbidden(tr!("只能查看插件的文件夹，不能修改")));
        }
        Ok(space)
    }

    /// Where something of `owner`'s in `folder` is.
    pub(super) fn place(&self, owner: &str, folder: Option<FolderId>) -> Result<Space, ApiError> {
        let (root, area) = match folder {
            Some(f) => (self.root(f)?, self.area(f)?),
            None => (None, None),
        };
        let (members, viewers) = match root {
            Some(r) => (store::members(self.c, r)?, store::viewers(self.c, r)?),
            None => Default::default(),
        };
        let hidden = area.as_ref().filter(|a| a.access == Access::Hidden).map(|a| a.id.clone());
        let barred = area.filter(|_| !self.unbarred).and_then(|a| a.barred(self.plugin.as_ref()));
        Ok(Space { owner: owner.to_owned(), root, members, viewers, hidden, barred })
    }

    /// Turns down changing or deleting a plugin's hidden folder itself, opened as it may be to other plugins to
    /// change what is in it: its name and what it opened are that plugin's alone (docs/design/plugins/folders.md).
    pub(super) fn its_plugins(&self, f: &Folder) -> Result<(), ApiError> {
        match &f.plugin {
            Some(p) if p.access == Access::Hidden && !self.unbarred && self.plugin.as_ref() != Some(&p.id) => {
                Err(ApiError::forbidden(tr!("只有建这个文件夹的插件能修改或删除它")))
            }
            _ => Ok(()),
        }
    }

    /// A folder the user can see, and its owner.
    pub(super) fn folder(&self, id: FolderId) -> Result<(Folder, String), ApiError> {
        let found = store::load_folder(self.c, id)?;
        match found {
            Some((f, owner)) if self.space(&owner, Some(id))?.sees(self.user) => Ok((f, owner)),
            _ => Err(ApiError::not_found(tr!("文件夹不存在"))),
        }
    }

    /// A folder the user can see, and its owner, be it where they can only view it.
    pub(super) fn seen_folder(&self, id: FolderId) -> Result<(Folder, String), ApiError> {
        match store::load_folder(self.c, id)? {
            Some((f, owner)) if self.place(&owner, Some(id))?.sees(self.user) => Ok((f, owner)),
            _ => Err(ApiError::not_found(tr!("文件夹不存在"))),
        }
    }

    /// A task the user can see, and its owner.
    pub(super) fn task(&self, id: TaskId) -> Result<(Task, String), ApiError> {
        let found = store::load_task(self.c, id)?;
        match found {
            Some((t, owner)) if self.space(&owner, t.folder_id)?.sees(self.user) => Ok((t, owner)),
            _ => Err(ApiError::not_found(tr!("事项不存在"))),
        }
    }

    /// A task the user sees, even where they can only view it.
    pub(super) fn seen_task(&self, id: TaskId) -> Result<Task, ApiError> {
        match store::load_task(self.c, id)? {
            Some((t, owner)) if self.place(&owner, t.folder_id)?.sees(self.user) => Ok(t),
            _ => Err(ApiError::not_found(tr!("事项不存在"))),
        }
    }

    pub(super) fn job(&self, id: AiJobId) -> Result<AiJob, ApiError> {
        store::load_job(self.c, self.user, id)?.ok_or_else(|| ApiError::not_found(tr!("AI 整理请求不存在")))
    }

    /// Whose what is put in `folder` is: the folder's owner's, or at the root the user's.
    pub(super) fn owner_in(&self, folder: Option<FolderId>) -> Result<String, ApiError> {
        match folder {
            Some(f) => Ok(self.folder(f)?.1),
            None => Ok(self.user.to_owned()),
        }
    }

    /// Whether the user sees a folder of this id, be it where they can only view it.
    pub(super) fn sees_folder(&self, id: FolderId) -> Result<bool, ApiError> {
        match store::load_folder(self.c, id)? {
            Some((_, owner)) => Ok(self.place(&owner, Some(id))?.sees(self.user)),
            None => Ok(false),
        }
    }

    /// A folder to change, if it is there for the user: fails where they can only view it.
    pub(super) fn visible_folder(&self, id: FolderId) -> Result<Option<(Folder, String)>, ApiError> {
        match self.folder(id) {
            Ok(found) => Ok(Some(found)),
            Err(e) if e.code() == "not_found" => Ok(None),
            Err(e) => Err(e),
        }
    }

    /// A task to change, as `visible_folder`.
    pub(super) fn visible_task(&self, id: TaskId) -> Result<Option<(Task, String)>, ApiError> {
        match self.task(id) {
            Ok(found) => Ok(Some(found)),
            Err(e) if e.code() == "not_found" => Ok(None),
            Err(e) => Err(e),
        }
    }
}
