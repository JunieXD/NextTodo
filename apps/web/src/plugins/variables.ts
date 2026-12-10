// The public theme variables (docs/design/plugins.md#主题变量和组件), `--nt-` and the name: which of
// NextTodo's own each is, for plugins' frames to get and plugins' themes to give. What NextTodo's own are
// called is its business; only the public names are promised.

/** Each public variable of a colour or the font, and NextTodo's own it is. */
export const OWN: Record<string, string> = {
  surface: "--surface",
  "surface-low": "--surface-low",
  "surface-container": "--surface-container",
  "surface-high": "--surface-high",
  group: "--group-bg",
  text: "--on-surface",
  "text-variant": "--on-surface-variant",
  outline: "--outline",
  "outline-variant": "--outline-variant",
  primary: "--primary",
  "on-primary": "--on-primary",
  "primary-container": "--primary-container",
  "on-primary-container": "--on-primary-container",
  success: "--primary",
  warn: "--warn",
  "on-warn": "--on-warn",
  error: "--error",
  "error-container": "--error-container",
  press: "--press",
  font: "--font",
};

/** NextTodo's own variables as values `values` of a plugin's theme make them, in light or `dark`
 * (docs/design/plugins.md#主题变量和组件): its fonts before `font`, the base theme's; and those it can't give, from
 * those it gives, each background one whose text was checked readable on it. The base's own ink, which the
 * accent is mixed with on paper, stays: the accent was checked readable as it is on any base. */
export function ownOf(values: Record<string, string>, dark: boolean, font: string): Record<string, string> {
  const own: Record<string, string> = {};
  for (const [name, value] of Object.entries(values)) {
    own[OWN[name]!] = name === "font" ? `${value.split(",").map((f) => JSON.stringify(f.trim())).join(", ")}, ${font}` : value;
  }
  const v = (name: string) => values[name]!;
  // The colours are given all or none.
  if (values.surface) {
    Object.assign(own, {
      "--surface-highest": v("surface-high"),
      "--secondary-container": v("surface-high"),
      "--on-secondary-container": v("text"),
      "--seg-on": dark ? v("surface-high") : v("group"),
      "--rail": `color-mix(in oklab, ${v("outline-variant")}, ${v("outline")} 25%)`,
      "--inverse-surface": v("text"),
      "--inverse-on-surface": v("surface"),
      "--inverse-primary": v("surface"),
      "--bar-bg": `color-mix(in srgb, ${v("surface")} 92%, transparent)`,
      "--press": `color-mix(in srgb, ${v("text")} 7%, transparent)`,
    });
  }
  return own;
}
