//! Plugins: installed, turned on, and what each keeps.

use nexttodo_core::model::{
    Access, AiUse, Badge, BuiltIn, CARDS_MAX, Card, CardName, Change, DataKey, Date, Effect, Enabled, EnabledKind, FileId, FileSize,
    FolderId, MARKS_MAX, Manifest, Mark, MutationId, PLUGIN_DATA_MAX, Package, Plugin, PluginBadge, PluginCard, PluginData, PluginId,
    PluginMark, Previous, TaskId,
};
use nexttodo_core::patch::{Edit, patched};
use nexttodo_core::tr;

use crate::error::ApiError;
use crate::store;

use super::Cx;
use super::done::Side;

impl Cx<'_> {
    pub(super) fn plugin_enable(&mut self, plugin: &PluginId, on: &Enabled) -> Result<(), ApiError> {
        let before = store::load_plugin(self.c, self.user, plugin)?;
        match plugin.built_in() {
            Some(b) if b.on_server() && !matches!(on, Enabled::Kind(EnabledKind::All | EnabledKind::None)) => {
                return Err(ApiError::invalid(tr!("该插件由服务端运行，仅可在所有设备上启用（all）或停用（none）"), None));
            }
            None if before.is_none() => return Err(ApiError::not_found(tr!("未安装该插件"))),
            _ => {}
        }
        if *on != Enabled::OFF {
            self.not_blocked(before.as_ref())?;
        }
        self.on_devices(on)?;
        let mut after = match &before {
            Some(p) => Plugin { on: on.clone(), ..p.clone() },
            None => Plugin { id: plugin.clone(), on: on.clone(), package: None, scope: None, auto_update: true, ai: AiUse::default() },
        };
        // Turned on, what it may do is agreed to.
        if let Some(k) = after.package.as_mut().filter(|_| *on != Enabled::OFF) {
            k.unconfirmed = false;
        }
        self.put_plugin(before, after)
    }

    pub(super) fn plugin_scope(&mut self, plugin: &PluginId, folders: Option<&Vec<FolderId>>) -> Result<(), ApiError> {
        if plugin.built_in().is_some() {
            return Err(ApiError::invalid(tr!("内置插件没有可读写的范围"), Some("plugin".into())));
        }
        let before = store::load_plugin(self.c, self.user, plugin)?.ok_or_else(|| ApiError::not_found(tr!("未安装该插件")))?;
        let after = Plugin { scope: folders.cloned(), ..before.clone() };
        self.put_plugin(Some(before), after)
    }

    pub(super) fn plugin_auto_update(&mut self, plugin: &PluginId, on: bool) -> Result<(), ApiError> {
        if !plugin.github() {
            return Err(ApiError::invalid(tr!("只有从 GitHub 安装的插件会自动更新"), Some("plugin".into())));
        }
        let before = store::load_plugin(self.c, self.user, plugin)?.ok_or_else(|| ApiError::not_found(tr!("未安装该插件")))?;
        let after = Plugin { auto_update: on, ..before.clone() };
        self.put_plugin(Some(before), after)
    }

    pub(super) fn plugin_ai(&mut self, plugin: &PluginId, ai: AiUse) -> Result<(), ApiError> {
        if plugin.built_in().is_some() {
            return Err(ApiError::invalid(tr!("内置插件无需设置 AI 使用"), Some("plugin".into())));
        }
        let before = store::load_plugin(self.c, self.user, plugin)?.ok_or_else(|| ApiError::not_found(tr!("未安装该插件")))?;
        let after = Plugin { ai, ..before.clone() };
        self.put_plugin(Some(before), after)
    }

    pub(super) fn plugin_install(
        &mut self,
        plugin: &PluginId,
        manifest: &Manifest,
        file: FileId,
        size: FileSize,
        on: Option<&Enabled>,
    ) -> Result<(), ApiError> {
        if plugin.built_in().is_some() {
            return Err(ApiError::invalid(tr!("内置插件无需安装"), Some("plugin".into())));
        }
        if !plugin.github() && *plugin != manifest.file_plugin() {
            return Err(ApiError::invalid(
                tr!("从文件安装的插件 ID 应为 {{id}}", id = manifest.file_plugin().as_str()),
                Some("plugin".into()),
            ));
        }
        let before = store::load_plugin(self.c, self.user, plugin)?;
        let had = before.as_ref().and_then(|p| p.package.as_ref());
        let pending = had.and_then(|p| p.pending.as_ref()).filter(|n| n.file == file);
        let mut release = match had {
            Some(p) if p.file == file => p.release.clone(),
            // Checked as it was offered: installing it is agreeing to it.
            _ => pending.map(|n| n.release.clone()),
        };
        if had.is_none_or(|p| p.file != file) && pending.is_none() {
            let missing = || ApiError::not_found(tr!("插件包不存在，请重新上传"));
            let f = store::load_file(self.c, file)?.filter(|f| f.owner == self.user).ok_or_else(missing)?;
            if store::file_taken(self.c, file)? {
                return Err(ApiError::conflict(tr!("该文件已被使用")));
            }
            if f.media_type != Package::media_type() || f.size != size {
                return Err(ApiError::invalid(tr!("插件包的类型或大小与上传的文件不一致"), Some("file".into())));
            }
            release = match store::fetched(self.c, file)? {
                Some(f) if f.plugin == *plugin => Some(f.release),
                _ if plugin.github() => {
                    return Err(ApiError::invalid(
                        tr!("该插件包不是从 GitHub 的 {{plugin}} 下载的", plugin = plugin.as_str()),
                        Some("file".into()),
                    ));
                }
                _ => None,
            };
        }
        if let Some(on) = on {
            self.on_devices(on)?;
        }
        let on = on.cloned().or_else(|| before.as_ref().map(|p| p.on.clone())).unwrap_or_else(|| manifest.default_on());
        // Turned on, what it may do is agreed to; left off, one imported is still to be.
        let unconfirmed = had.is_some_and(|p| p.unconfirmed) && on == Enabled::OFF;
        let package = match had {
            Some(p) if p.file == file => Package { manifest: Box::new(manifest.clone()), size, unconfirmed, ..p.clone() },
            _ => Package {
                manifest: Box::new(manifest.clone()),
                file,
                size,
                installed_at: had.map_or(self.now, |p| p.installed_at),
                updated_at: self.now,
                generation: had.map_or(file, |p| p.generation),
                release,
                unconfirmed,
                // Not one the blocklist has, which going back would turn on again.
                previous: had.filter(|p| p.blocked.is_none()).map(|p| self.previous(plugin, p)).transpose()?.map(Box::new),
                pending: None,
                declined: None,
                blocked: None,
            },
        };
        let after = Plugin {
            id: plugin.clone(),
            on,
            package: Some(package),
            scope: before.as_ref().and_then(|p| p.scope.clone()),
            auto_update: before.as_ref().is_none_or(|p| p.auto_update),
            ai: before.as_ref().map(|p| p.ai).unwrap_or_default(),
        };
        if after.on != Enabled::OFF {
            self.not_blocked(Some(&after))?;
        }
        self.put_plugin(before, after)
    }

    pub(super) fn plugin_rollback(&mut self, plugin: &PluginId, generation: FileId) -> Result<(), ApiError> {
        let before = store::load_plugin(self.c, self.user, plugin)?;
        let Some((before, had)) = before.and_then(|p| Some((p.clone(), p.package?))) else {
            return Err(ApiError::not_found(tr!("未安装该插件")));
        };
        let Some(previous) = had.previous else { return Err(ApiError::conflict(tr!("该插件无可退回的版本"))) };
        if generation == had.generation {
            return Err(ApiError::invalid(tr!("generation 须为新生成的 ID"), Some("generation".into())));
        }
        for d in store::owned_by::<PluginData>(self.c, self.user, plugin)? {
            if !previous.data.contains_key(&d.key) {
                self.delete_own(d)?;
            }
        }
        for (key, value) in previous.data {
            let was = store::load_plugin_data(self.c, self.user, plugin, &key)?;
            self.put_own(was, PluginData::new(plugin.clone(), key, value))?;
        }
        for b in store::owned_by::<PluginBadge>(self.c, self.user, plugin)? {
            if !previous.badges.contains_key(&b.task) {
                self.delete_own(b)?;
            }
        }
        for (task, badge) in previous.badges {
            // On the tasks still there.
            if store::sees_task(self.c, self.user, task)? {
                let was = store::load_plugin_badge(self.c, self.user, plugin, task)?;
                self.put_own(was, PluginBadge { plugin: plugin.clone(), task, badge })?;
            }
        }
        for m in store::owned_by::<PluginMark>(self.c, self.user, plugin)? {
            if !previous.marks.contains_key(&m.day) {
                self.delete_own(m)?;
            }
        }
        for (day, Mark { text, color }) in previous.marks {
            let was = store::load_plugin_mark(self.c, self.user, plugin, &day)?;
            self.put_own(was, PluginMark { plugin: plugin.clone(), day, text, color })?;
        }
        for k in store::owned_by::<PluginCard>(self.c, self.user, plugin)? {
            if !previous.cards.contains_key(&k.name) {
                self.delete_own(k)?;
            }
        }
        for (name, card) in previous.cards {
            let was = store::load_plugin_card(self.c, self.user, plugin, &name)?;
            self.put_own(was, PluginCard { plugin: plugin.clone(), name, card })?;
        }
        let package = Package {
            manifest: Box::new(previous.manifest),
            file: previous.file,
            size: previous.size,
            updated_at: self.now,
            generation,
            release: previous.release,
            previous: None,
            declined: Some(had.manifest.version.clone()),
            ..had
        };
        self.put_plugin(Some(before.clone()), Plugin { package: Some(package), ..before })
    }

    pub(super) fn plugin_remove(&mut self, plugin: &PluginId, keep_data: bool) -> Result<(), ApiError> {
        if plugin.built_in().is_some() {
            return Err(ApiError::invalid(tr!("内置插件不可删除，可停用"), Some("plugin".into())));
        }
        for b in store::owned_by::<PluginBadge>(self.c, self.user, plugin)? {
            self.delete_own(b)?;
        }
        for m in store::owned_by::<PluginMark>(self.c, self.user, plugin)? {
            self.delete_own(m)?;
        }
        for k in store::owned_by::<PluginCard>(self.c, self.user, plugin)? {
            self.delete_own(k)?;
        }
        // Kept from a removal before, the data goes now unless kept again.
        if !keep_data {
            for d in store::owned_by::<PluginData>(self.c, self.user, plugin)? {
                self.delete_own(d)?;
            }
        }
        // Its hidden folders go with its data, the others stay as the user's own: as the rules have
        // it, which plugins' folders bar nothing to (docs/design/plugins/folders.md).
        let unbarred = std::mem::replace(&mut self.unbarred, true);
        for id in store::plugin_folders(self.c, self.user, plugin)? {
            let Some((before, owner)) = store::load_folder(self.c, id)? else { continue };
            match before.plugin.as_ref().map(|p| p.access) {
                Some(Access::Hidden) if !keep_data => self.delete_folder(id, &owner)?,
                Some(Access::Edit | Access::View) => {
                    let after = self.disowned(before.clone(), &owner)?;
                    self.update_folder(before, &owner, after)?;
                }
                _ => {}
            }
        }
        self.unbarred = unbarred;
        match store::load_plugin(self.c, self.user, plugin)? {
            Some(p) => self.delete_plugin(p),
            None => Ok(()),
        }
    }

    pub(super) fn plugin_set(
        &mut self,
        plugin: &PluginId,
        generation: FileId,
        key: &DataKey,
        value: &serde_json::Value,
    ) -> Result<(), ApiError> {
        self.installed(plugin, generation)?;
        let before = store::load_plugin_data(self.c, self.user, plugin, key)?;
        if value.is_null() {
            return before.map_or(Ok(()), |d| self.delete_own(d));
        }
        let after = PluginData::new(plugin.clone(), key.clone(), value.clone());
        if store::data_size(self.c, self.user, plugin, key)? + after.size() > PLUGIN_DATA_MAX {
            return Err(ApiError::invalid(tr!("插件的数据不可超过 1 MB"), Some("value".into())));
        }
        self.put_own(before, after)
    }

    /// Sets what `patch` makes of the value change `rev` set.
    pub(super) fn plugin_patch(
        &mut self,
        plugin: &PluginId,
        generation: FileId,
        key: &DataKey,
        rev: MutationId,
        patch: &[Edit],
    ) -> Result<(), ApiError> {
        self.installed(plugin, generation)?;
        let was = store::load_plugin_data(self.c, self.user, plugin, key)?.filter(|d| d.rev == Some(rev)).ok_or_else(ApiError::stale)?;
        let value = patched(was.value, patch).ok_or_else(|| ApiError::invalid(tr!("patch 与现有的值不符"), Some("patch".into())))?;
        self.plugin_set(plugin, generation, key, &value)?;
        self.done.patched.push(value);
        Ok(())
    }

    pub(super) fn plugin_badge(
        &mut self,
        plugin: &PluginId,
        generation: FileId,
        task: TaskId,
        badge: Option<&Badge>,
    ) -> Result<(), ApiError> {
        self.installed(plugin, generation)?;
        // Their own, as seeing the task is enough.
        self.seen_task(task)?;
        let before = store::load_plugin_badge(self.c, self.user, plugin, task)?;
        match badge {
            Some(badge) => self.put_own(before, PluginBadge { plugin: plugin.clone(), task, badge: badge.clone() }),
            None => before.map_or(Ok(()), |b| self.delete_own(b)),
        }
    }

    pub(super) fn plugin_mark(&mut self, plugin: &PluginId, generation: FileId, day: &Date, mark: Option<&Mark>) -> Result<(), ApiError> {
        self.installed(plugin, generation)?;
        let before = store::load_plugin_mark(self.c, self.user, plugin, day)?;
        let Some(Mark { text, color }) = mark else { return before.map_or(Ok(()), |m| self.delete_own(m)) };
        if before.is_none() && store::count_marks(self.c, self.user, plugin)? >= MARKS_MAX {
            return Err(ApiError::invalid(tr!("每个插件最多标记 2000 天"), Some("day".into())));
        }
        let after = PluginMark { plugin: plugin.clone(), day: day.clone(), text: text.clone(), color: *color };
        self.put_own(before, after)
    }

    pub(super) fn plugin_card(
        &mut self,
        plugin: &PluginId,
        generation: FileId,
        name: &CardName,
        card: Option<&Card>,
    ) -> Result<(), ApiError> {
        self.installed(plugin, generation)?;
        let before = store::load_plugin_card(self.c, self.user, plugin, name)?;
        let Some(card) = card else {
            return before.map_or(Ok(()), |k| self.delete_own(k));
        };
        if before.is_none() && store::owned_by::<PluginCard>(self.c, self.user, plugin)?.len() >= CARDS_MAX {
            return Err(ApiError::invalid(tr!("每个插件最多 8 张卡片"), Some("name".into())));
        }
        self.put_own(before, PluginCard { plugin: plugin.clone(), name: name.clone(), card: card.clone() })
    }

    /// Checks that plugin `id` is installed, its data that of `generation`.
    fn installed(&self, id: &PluginId, generation: FileId) -> Result<(), ApiError> {
        match store::load_plugin(self.c, self.user, id)?.and_then(|p| p.package) {
            None => Err(ApiError::not_found(tr!("未安装该插件"))),
            Some(k) if k.generation != generation => Err(ApiError::conflict(tr!("插件的数据已被替换，本次改动未保存"))),
            Some(_) => Ok(()),
        }
    }

    /// Plugin `id`'s version `k` as it is now, with its data and badges, to go back to.
    fn previous(&self, id: &PluginId, k: &Package) -> Result<Previous, ApiError> {
        Ok(Previous {
            manifest: (*k.manifest).clone(),
            file: k.file,
            size: k.size,
            release: k.release.clone(),
            data: store::owned_by::<PluginData>(self.c, self.user, id)?.into_iter().map(|d| (d.key, d.value)).collect(),
            badges: store::owned_by::<PluginBadge>(self.c, self.user, id)?.into_iter().map(|b| (b.task, b.badge)).collect(),
            marks: store::owned_by::<PluginMark>(self.c, self.user, id)?
                .into_iter()
                .map(|m| (m.day, Mark { text: m.text, color: m.color }))
                .collect(),
            cards: store::owned_by::<PluginCard>(self.c, self.user, id)?.into_iter().map(|k| (k.name, k.card)).collect(),
        })
    }

    /// Checks that plugin `p` may be turned on: the blocklist has not its version.
    fn not_blocked(&self, p: Option<&Plugin>) -> Result<(), ApiError> {
        if p.and_then(|p| p.package.as_ref()).is_some_and(|k| k.blocked.is_some()) {
            return Err(ApiError::invalid(tr!("该插件在停用名单上，无法启用"), Some("on".into())));
        }
        Ok(())
    }

    /// Checks that the devices `on` lists are the user's.
    fn on_devices(&self, on: &Enabled) -> Result<(), ApiError> {
        if let Enabled::Devices(ids) = on {
            for &id in ids {
                if store::load_device(self.c, self.user, id)?.is_none() {
                    return Err(ApiError::not_found(tr!("设备 {{id}} 不在设备列表中", id = id)));
                }
            }
        }
        Ok(())
    }

    /// Turns built-in plugin `b` on where `on` says.
    pub(super) fn set_plugin(&mut self, b: BuiltIn, on: Enabled) -> Result<(), ApiError> {
        let id = PluginId::from(b);
        let before = store::load_plugin(self.c, self.user, &id)?;
        self.put_plugin(before, Plugin { id, on, package: None, scope: None, auto_update: true, ai: AiUse::default() })
    }

    /// Puts plugin `after` in place of `before`, the user's: installed, turned on elsewhere, updated.
    pub(super) fn put_plugin(&mut self, before: Option<Plugin>, after: Plugin) -> Result<(), ApiError> {
        if before.as_ref() == Some(&after) {
            return Ok(());
        }
        store::put_plugin(self.c, self.user, before.as_ref(), &after)?;
        self.push_own(Effect::Plugin, before, after);
        Ok(())
    }

    pub(super) fn delete_plugin(&mut self, p: Plugin) -> Result<(), ApiError> {
        store::delete_plugin(self.c, self.user, &p)?;
        self.push(Effect::Plugin(Change::Deleted(p)), Side::of(vec![self.user.to_owned()]), Side::default(), false);
        Ok(())
    }
}
