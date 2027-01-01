//! The settings that go with the account.

use nexttodo_core::model::{BuiltIn, Effect, Enabled, EnabledKind, Prefs, Updated};
use nexttodo_core::ops::PrefsSet;

use crate::error::ApiError;
use crate::store;

use super::Cx;
use super::done::Side;

impl Cx<'_> {
    pub(super) fn prefs_set(&mut self, op: &PrefsSet) -> Result<(), ApiError> {
        let PrefsSet {
            language,
            reminders,
            accent,
            theme,
            plugin_theme,
            week_start,
            time_grid,
            time_grid_hours,
            holidays,
            holiday_region,
            lunar,
            task_colors,
            countdown,
            countdown_all,
            keep_done,
            log_days,
            keep_chains,
            rest_repeats,
            add_to,
            new_tasks,
            root_sort_by,
            root_name,
            root_color,
            root_icon,
            hidden_from_next,
            calendar_only_mine,
            tidy_prompts,
            recap_prompts,
            ai_pictures,
            tag_styles,
            filters,
            fixed_time_zone,
            time_zone,
            system_language,
            if_unset,
        } = op;
        let before = store::prefs(self.c, self.user)?;
        let mut p = before.clone();
        set(&mut p.language, language, *if_unset);
        set(&mut p.reminders, reminders, *if_unset);
        set(&mut p.accent, accent, *if_unset);
        set(&mut p.theme, theme, *if_unset);
        set(&mut p.plugin_theme, plugin_theme, *if_unset);
        // One of NextTodo's own themes picked.
        if theme.is_some() && plugin_theme.is_none() && !*if_unset {
            p.plugin_theme = None;
        }
        set(&mut p.week_start, week_start, *if_unset);
        set(&mut p.time_grid, time_grid, *if_unset);
        set(&mut p.time_grid_hours, time_grid_hours, *if_unset);
        set(&mut p.holiday_region, holiday_region, *if_unset);
        set(&mut p.task_colors, task_colors, *if_unset);
        set(&mut p.countdown_all, countdown, *if_unset);
        set(&mut p.countdown_all, countdown_all, *if_unset);
        set(&mut p.keep_done, keep_done, *if_unset);
        set(&mut p.log_days, log_days, *if_unset);
        set(&mut p.keep_chains, keep_chains, *if_unset);
        set(&mut p.rest_repeats, rest_repeats, *if_unset);
        set(&mut p.add_to, add_to, *if_unset);
        set(&mut p.new_tasks, new_tasks, *if_unset);
        set(&mut p.root_sort_by, root_sort_by, *if_unset);
        set(&mut p.root_name, root_name, *if_unset);
        set(&mut p.root_color, root_color, *if_unset);
        set(&mut p.root_icon, root_icon, *if_unset);
        set(&mut p.hidden_from_next, hidden_from_next, *if_unset);
        set(&mut p.calendar_only_mine, calendar_only_mine, *if_unset);
        set(&mut p.tidy_prompts, tidy_prompts, *if_unset);
        set(&mut p.recap_prompts, recap_prompts, *if_unset);
        set(&mut p.ai_pictures, ai_pictures, *if_unset);
        set(&mut p.tag_styles, tag_styles, *if_unset);
        set(&mut p.filters, filters, *if_unset);
        set(&mut p.fixed_time_zone, fixed_time_zone, *if_unset);
        set(&mut p.time_zone, time_zone, *if_unset);
        set(&mut p.system_language, system_language, *if_unset);
        self.set_prefs(before, p)?;
        // Older apps' switches, now the built-in plugins' (docs/design/plugins.md#内置插件).
        let all = |on: bool| if on { Enabled::Kind(EnabledKind::All) } else { Enabled::OFF };
        let older = [
            (BuiltIn::Lunar, lunar.map(|on| all(on != Some(false)))),
            (BuiltIn::Holidays, holidays.map(|on| all(on != Some(false)))),
            (BuiltIn::Countdown, (*countdown == Some(Some(true))).then(|| all(true))),
        ];
        for (b, on) in older {
            if let Some(on) = on
                && !(*if_unset && store::load_plugin(self.c, self.user, &b.into())?.is_some())
            {
                self.set_plugin(b, on)?;
            }
        }
        Ok(())
    }

    pub(super) fn set_prefs(&mut self, before: Prefs, after: Prefs) -> Result<(), ApiError> {
        if after == before {
            return Ok(());
        }
        store::set_prefs(self.c, self.user, &after)?;
        let me = Side::of(vec![self.user.to_owned()]);
        self.push(Effect::Prefs(Updated { before: Box::new(before), after: Box::new(after) }), me.clone(), me, false);
        Ok(())
    }
}

fn set<T: Clone>(field: &mut Option<T>, to: &Option<Option<T>>, if_unset: bool) {
    if let Some(to) = to
        && !(if_unset && field.is_some())
    {
        field.clone_from(to);
    }
}
