// Plugins' themes on this device (docs/design/plugins.md#主题变量和组件): those of plugins installed, turned on here and
// of an API this NextTodo has, while loading plugins isn't paused. The one picked in the account's settings
// is kept for every page to load in, but those that find loading plugins paused (theme.ts).

import { useEffect } from "react";
import type { Localized } from "../api/types/Localized";
import type { Board } from "../domain/board";
import { keep } from "../kept";
import { useView } from "../session";
import { PLUGIN_THEME, type PluginLook } from "../theme";
import { onHere } from "../views/plugin-switches";
import { supports } from "./here";
import type { Paused } from "./safety";

/** A plugin's theme that can be used here, with its name. */
export type ThemeHere = { look: PluginLook; name: Localized };

export function themesHere(board: Board, paused: Paused): ThemeHere[] {
  if (paused) return [];
  return board.snapshot.plugins.flatMap((p) =>
    p.package && supports(p.package.manifest.api) && onHere(board, p.id)
      ? (p.package.manifest.themes ?? []).map((t) => ({ look: { plugin: p.id, theme: t.id, base: t.base, light: t.light, dark: t.dark }, name: t.name }))
      : [],
  );
}

/** Keeps the theme picked where it can be used here; none where it can't, for the base picked with it. */
export function KeptPluginTheme() {
  const { board } = useView();
  const prefs = board.snapshot.prefs;
  const picked = prefs?.plugin_theme;
  const look = picked && themesHere(board, null).find(({ look: l }) => l.plugin === picked.plugin && l.theme === picked.theme)?.look;
  const kept = look ? JSON.stringify(look) : null;
  // Until the account's settings are known, as it was.
  const known = !!prefs;
  useEffect(() => {
    if (known) keep(PLUGIN_THEME, kept);
  }, [known, kept]);
  return null;
}
