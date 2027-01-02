//! Plugins and the cards they put up.

use nexttodo_core::board::Board;
use nexttodo_core::model::{AiUse, BuiltIn, Localized, Plugin, PluginCard, PluginId};
use nexttodo_core::{i18n, tr};
use rusqlite::Connection;
use serde_json::{Value, json};

use crate::error::ApiError;
use crate::store;
use crate::tools::args::{CardsArgs, NoArgs};
use crate::tools::text;
use crate::tools::{Cx, Output};

/// The cards of the user's plugins, or of `plugins`, as they are now, without their HTML, which is for the eye, unless asked for, with the
/// package whose style sheet it goes with then: by when the plugins were installed, then by name
/// (docs/design/plugins/runtime.md#卡片).
pub fn cards(c: &Connection, cx: &Cx, args: CardsArgs) -> Result<Output, ApiError> {
    let plugins = store::plugins(c, cx.user)?;
    let mut installed: Vec<_> = plugins
        .iter()
        .filter_map(|p| Some((p, p.package.as_ref()?)))
        .filter(|(p, _)| args.plugins.is_empty() || args.plugins.contains(&p.id))
        .collect();
    installed.sort_by_key(|(_, k)| k.installed_at);
    let cards = store::owned::<PluginCard>(c, cx.user)?.into_iter().map(|c| PluginCard { card: c.card.at(cx.now), ..c });
    let cards: Vec<_> = cards.collect();
    let (mut lines, mut data) = (Vec::new(), Vec::new());
    for (p, k) in installed {
        for card in cards.iter().filter(|card| card.plugin == p.id) {
            lines.push(text::card(k.manifest.name.of(i18n::speaking()), &card.card.face));
            lines.extend(card.card.rows.iter().flat_map(|r| &r.0).map(text::card_row));
            let mut row = json!(card);
            if args.html {
                let mut later = card.card.later.iter().flat_map(|l| &l.0);
                if card.card.face.html.is_some() || later.any(|l| l.face.html.is_some()) {
                    row["package"] = json!(k.file);
                }
            } else {
                row.as_object_mut().expect("a card").remove("html");
                for later in row.get_mut("later").and_then(Value::as_array_mut).into_iter().flatten() {
                    later.as_object_mut().expect("a card later").remove("html");
                }
            }
            data.push(row);
        }
    }
    if lines.is_empty() {
        lines.push(tr!("没有插件发布的卡片"));
    }
    Ok(Output { text: lines.join("\n"), data: Value::Array(data) })
}

/// The built-in plugins and those installed, and where each is turned on (docs/design/plugins.md).
pub fn plugins(c: &Connection, cx: &Cx, _: NoArgs) -> Result<Output, ApiError> {
    let plugins = store::plugins(c, cx.user)?;
    let devices = store::devices(c, cx.user)?;
    let snap = store::shown(c, cx.user)?;
    let b = Board::new(&snap, cx.local.clone(), cx.user);
    let (mut lines, mut data) = (Vec::new(), Vec::new());
    for &b in BuiltIn::ALL {
        let p = Plugin { id: b.into(), on: b.on(&plugins), package: None, scope: None, auto_update: true, ai: AiUse::default() };
        lines.push(text::plugin(&p, &devices));
        data.push(json!({ "id": b, "name": b.name(), "on": p.on }));
    }
    for (p, k) in plugins.iter().filter_map(|p| Some((p, p.package.as_ref()?))) {
        let m = &k.manifest;
        let said = |l: &Localized| l.of(i18n::speaking()).to_owned();
        let mut line = text::plugin(p, &devices);
        let mut d = json!({
            "id": p.id, "name": said(&m.name), "on": p.on, "version": m.version, "description": said(&m.description),
            "permissions": m.permissions, "network": m.network, "screens": m.screens,
        });
        if !m.themes.is_empty() {
            let themes = m
                .themes
                .iter()
                .map(|t| tr!("{{name}}（{{id}}）", name = said(&t.name), id = t.id.as_str()))
                .collect::<Vec<_>>()
                .join(&tr!("、"));
            line += &tr!("；主题：{{themes}}", themes = themes);
            d["themes"] = m.themes.iter().map(|t| json!({ "id": t.id, "name": said(&t.name) })).collect();
        }
        if let Some(agent) = &m.agent {
            let mut given = json!({ "actions": [] });
            if let Some(about) = &agent.about {
                line += &tr!("；给 agent 的说明：{{about}}", about = said(about));
                given["about"] = json!(said(about));
            }
            if !agent.actions.is_empty() {
                let actions = agent.actions.iter().map(|a| {
                    let params = Value::Object(a.params.clone());
                    let mut said_of = tr!(
                        "{{id}}：{{description}}，参数 {{params}}",
                        id = a.id.as_str(),
                        description = said(&a.description),
                        params = params
                    );
                    if !a.changes {
                        said_of += &tr!("，只读");
                    }
                    if a.queue {
                        said_of += &tr!("，可排队");
                    }
                    said_of
                });
                line += &tr!("；给 agent 的动作（plugin_run）：{{actions}}", actions = actions.collect::<Vec<_>>().join(&tr!("；")));
            }
            for a in &agent.actions {
                let mut action = json!({ "id": a.id, "description": said(&a.description), "params": a.params });
                if !a.changes {
                    action["changes"] = json!(false);
                }
                if a.queue {
                    action["queue"] = json!(true);
                }
                given["actions"].as_array_mut().expect("made so").push(action);
            }
            d["agent"] = given;
        }
        if let Some(paths) = text::scope(&b, p) {
            line += &text::scope_said(&paths);
            d["scope"] = json!(paths);
        }
        if !p.auto_update {
            line += &tr!("；不自动更新");
            d["auto_update"] = json!(false);
        }
        if p.ai != AiUse::Confirm {
            line += &text::ai_use(p);
            d["ai"] = json!(p.ai);
        }
        if let Some(why) = &k.blocked {
            line += &tr!("；在停用名单上，已停用：{{why}}", why = said(why));
            d["blocked"] = json!(said(why));
        }
        if let Some(n) = &k.pending {
            let version = n.manifest.version.as_str();
            line += &tr!("；有新版本 {{version}}，等用户在插件的详情页确认后更新", version = version);
            d["pending"] = json!(version);
        }
        if let Some((at, reason)) = store::check_failure(c, cx.user, &p.id)? {
            line += &tr!("；上次自动检查更新失败：{{reason}}", reason = reason);
            d["check_failure"] = json!({ "at": at, "reason": reason });
        }
        if let Some(v) = &k.previous {
            line += &tr!("；可退回 {{version}}", version = v.manifest.version.as_str());
            d["previous"] = json!(v.manifest.version);
        }
        lines.push(line);
        data.push(d);
    }
    let mut kept = store::plugins_keeping(c, cx.user)?;
    kept.retain(|id| !plugins.iter().any(|p| p.id == *id));
    if !kept.is_empty() {
        let ids: Vec<&str> = kept.iter().map(PluginId::as_str).collect();
        lines.push(tr!("已删除但保留数据的插件：{{ids}}", ids = ids.join(&tr!("、"))));
    }
    lines.push(tr!("隐私锁、写入系统日历：仅可在对应设备上启用或停用"));
    Ok(Output { text: lines.join("\n"), data: json!(data) })
}
