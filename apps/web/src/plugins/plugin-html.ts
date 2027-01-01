// What a plugin draws its badges and cards as (docs/design/plugins/runtime.md#事项上的内容), made safe for NextTodo's
// own page and for other plugins' frames: the HTML built again of the tags and attributes that lay out text and
// pictures, and its style sheet and styles kept to what loads nothing from the web. The main page lets pictures come
// from anywhere, so a style's `url()` would let a plugin without `network` send out what it read; and a plugin's
// frame runs what is in it as that plugin, which another's card would run as it.

import { Sheet } from "./sheet";
import { OWN, SHAPES } from "./variables";

const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";

/** The tags kept, each with the attributes of its own besides `ALL`. */
const TAGS = new Map<string, readonly string[]>([
  ...["span", "div", "b", "strong", "i", "em", "s", "u", "small", "sub", "sup", "br"].map((t) => [t, []] as const),
  ["img", ["src", "alt", "width", "height"]],
  ["progress", ["value", "max"]],
  ["meter", ["value", "min", "max", "low", "high", "optimum"]],
]);
const ALL = ["class", "style", "data-action", "data-open", "data-item", "data-shortcut", "data-task", "data-done", "data-due", "aria-label"];

const BOX = ["x", "y", "width", "height"];
const TEXT = ["x", "y", "dx", "dy", "textLength", "lengthAdjust"];
/** The elements of a drawing kept, each with the attributes of its own besides `ALL` and `DRAWN`: its shapes, text and
 * gradients, none that links, moves, holds HTML, or takes what is elsewhere. */
const DRAWING = new Map<string, readonly string[]>([
  ["svg", [...BOX, "viewBox", "preserveAspectRatio"]],
  ["g", []],
  ["defs", []],
  ["path", ["d", "pathLength"]],
  ["rect", [...BOX, "rx", "ry"]],
  ["circle", ["cx", "cy", "r", "pathLength"]],
  ["ellipse", ["cx", "cy", "rx", "ry"]],
  ["line", ["x1", "y1", "x2", "y2"]],
  ["polyline", ["points"]],
  ["polygon", ["points"]],
  ["text", TEXT],
  ["tspan", TEXT],
  ["linearGradient", ["x1", "y1", "x2", "y2", "gradientUnits", "gradientTransform", "spreadMethod"]],
  ["radialGradient", ["cx", "cy", "r", "fx", "fy", "fr", "gradientUnits", "gradientTransform", "spreadMethod"]],
  ["stop", ["offset", "stop-color", "stop-opacity"]],
  ["clipPath", ["clipPathUnits"]],
]);
const DRAWN = [
  "id", "transform", "opacity", "fill", "fill-opacity", "fill-rule", "clip-path", "clip-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin",
  "stroke-dasharray", "stroke-dashoffset", "font-size", "font-weight", "letter-spacing", "text-anchor", "dominant-baseline",
];

/** What in a style loads from the web: an address but a `data:` one or that of something in the same drawing, a gradient
 * say, or what takes one written as text. */
const LOADS = /url\((?!\s*["']?(?:data:|#))|image-set\(|image\(|src\(/i;

/** `css` with its escapes read: a custom property, and a value with `var()` in it, keep them as written, and one
 * spelling `url(` so is an address all the same. */
const unescaped = (css: string) =>
  css.replace(/\\(?:([0-9a-f]{1,6})\s?|([^]))/gi, (_, hex: string | undefined, c: string) => {
    if (hex === undefined) return c;
    const n = parseInt(hex, 16);
    return n <= 0x10ffff ? String.fromCodePoint(n) : "\ufffd";
  });

/** Takes out of `style` what loads from the web: the declarations saying so, or all of them where it is in a
 * shorthand with `var()`, whose longhands say nothing on their own. */
function clean(style: CSSStyleDeclaration) {
  const loads = () => LOADS.test(unescaped(style.cssText));
  if (!loads()) return;
  for (const name of Array.from(style)) if (LOADS.test(unescaped(style.getPropertyValue(name)))) style.removeProperty(name);
  if (loads()) style.cssText = "";
}

/** Takes out of `rules` those reaching the host they are drawn in, those of kinds not kept, and what loads from the web. */
function cleanRules(rules: CSSRuleList, remove: (i: number) => void) {
  for (let i = rules.length - 1; i >= 0; i--) {
    const rule = rules[i];
    // `@media`, `@supports` and `@container` are the conditions.
    if (rule instanceof CSSStyleRule ? /:host/i.test(rule.selectorText) : !(rule instanceof CSSConditionRule || rule instanceof CSSKeyframesRule)) {
      remove(i);
      continue;
    }
    if (rule instanceof CSSStyleRule) {
      clean(rule.style);
      // Those nested in it, where the browser nests rules: Chrome 112 and Safari 16.5 on.
      if (rule.cssRules) cleanRules(rule.cssRules, (j) => rule.deleteRule(j));
    }
    if (rule instanceof CSSConditionRule) cleanRules(rule.cssRules, (j) => rule.deleteRule(j));
    if (rule instanceof CSSKeyframesRule) for (const frame of Array.from(rule.cssRules)) if (frame instanceof CSSKeyframeRule) clean(frame.style);
  }
}

let base: Sheet | undefined;
/** What every badge's and card's HTML has: the theme's colours, fonts and corners under the names plugins know them by, as in
 * their frames (variables.ts). */
export function baseSheet(): Sheet {
  return (base ??= new Sheet(`:host { ${Object.entries({ ...OWN, ...SHAPES }).map(([name, own]) => `--nt-${name}: var(${own});`).join(" ")} }`));
}

/** `html` built again of the tags and attributes kept, the others left out with what is in them. */
export function cleanContent(html: string): DocumentFragment {
  // Its content inert: nothing in it loads or runs.
  const template = document.createElement("template");
  template.innerHTML = html;
  const out = document.createDocumentFragment();
  copy(template.content, out);
  return out;
}

/** `cleanContent(html)` as text, for a frame to draw another plugin's card with. */
export function cleanHtml(html: string): string {
  const box = document.createElement("div");
  box.append(cleanContent(html));
  return box.innerHTML;
}

/** What reaches out of the badge, and the at-rules not kept: those left all are, but `@charset`, which says nothing here. */
const REACHES = /:host|@(?!(?:charset|media|supports|container|(?:-webkit-)?keyframes)\b)/i;

/** Style sheet `css` of a plugin's badges or cards, cleaned: as it is written, where there is nothing to clean. Read back from its
 * rules, a shorthand with `var()` a part of which is set again after says nothing. */
export function cleanCss(css: string): string {
  const said = unescaped(css);
  // Never the end of the element it is put in.
  if (!LOADS.test(said) && !REACHES.test(said)) return css.replaceAll("</", "<\\/");
  // Read where nothing is shown nor loaded.
  const inert = document.implementation.createHTMLDocument("");
  const { sheet } = inert.head.appendChild(Object.assign(inert.createElement("style"), { textContent: css }));
  cleanRules(sheet!.cssRules, (i) => sheet!.deleteRule(i));
  return Array.from(sheet!.cssRules, (r) => r.cssText).join("\n");
}

/** Copies what is in `from` into `to`; `drawing`, where both are in one, whose elements alone it has. */
function copy(from: Node, to: Node, drawing = false) {
  for (const node of Array.from(from.childNodes)) {
    if (node instanceof Text) to.appendChild(document.createTextNode(node.data));
    if (!(node instanceof Element) || (node.namespaceURI !== SVG && (drawing || node.namespaceURI !== HTML))) continue;
    const draws = node.namespaceURI === SVG;
    const own = (draws ? DRAWING : TAGS).get(node.localName);
    // Before the page has it, which loads a picture as soon as it has an address.
    if (!own || (node.localName === "img" && !node.getAttribute("src")?.startsWith("data:image/"))) continue;
    const made = document.createElementNS(draws ? SVG : HTML, node.localName) as HTMLElement | SVGElement;
    for (const name of [...ALL, ...own, ...(draws ? DRAWN : [])]) {
      const value = node.getAttribute(name);
      // A style's are taken out below, each alone.
      if (value !== null && (name === "style" || !LOADS.test(unescaped(value)) || !draws)) made.setAttribute(name, value);
    }
    clean(made.style);
    if (!made.style.length) made.removeAttribute("style");
    copy(node, made, draws);
    to.appendChild(made);
  }
}
