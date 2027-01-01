// The cleaning of what plugins draw their badges and cards as (plugin-html.ts), in the engines the apps run in,
// Chromium and WebKit: whether a style loads from the web is how each reads CSS and writes it back, escapes and
// shorthands with var() as much as `url()` written plainly; and a frame reads again what it is given as text.

import { type Browser, type Page, chromium, webkit } from "playwright";
import { build } from "vite";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

declare global {
  interface Window {
    pluginHtml: typeof import("./plugin-html");
  }
}

/** Where nothing may load from, which no request reaches. */
const AWAY = "e.test";

/** Each badge's HTML and style sheet, cleaned of `AWAY`. */
const LOADING: [string, { html: string; css?: string }][] = [
  ["a picture's address", { html: `<img src="https://${AWAY}/a.png" alt="x">` }],
  ["a style attribute's", { html: `<span style="background: url(https://${AWAY}/b) red">x</span>` }],
  ["an escaped url()", { html: `<span style="background-image: \\75 rl(https://${AWAY}/c)">x</span>` }],
  ["a custom property's", { html: `<span class="a">x</span>`, css: `.a { --x: url(https://${AWAY}/d); background-image: var(--x); }` }],
  ["an escaped custom property's", { html: `<span class="a">x</span>`, css: `.a { --x: \\75rl(https://${AWAY}/e); background-image: var(--x); }` }],
  ["a shorthand's with var()", { html: `<span class="a">x</span>`, css: `.a { --c: red; background: var(--c) \\75rl(https://${AWAY}/f); }` }],
  ["image-set()'s", { html: `<span class="a">x</span>`, css: `.a { background-image: image-set("https://${AWAY}/g.png" 1x); } .a::after { content: -webkit-image-set("https://${AWAY}/h.png" 1x); }` }],
  ["@import and @font-face", { html: `<span class="a">x</span>`, css: `@import url(https://${AWAY}/i.css); @font-face { font-family: x; src: url(https://${AWAY}/j.woff2); } .a { font-family: x; }` }],
  ["in @media and @keyframes", { html: `<span class="a">x</span>`, css: `@media (min-width: 1px) { .a { cursor: url(https://${AWAY}/k), auto; } } @keyframes k { to { list-style-image: url(https://${AWAY}/l); } }` }],
  ["in @container", { html: `<span class="a">x</span>`, css: `@container (min-width: 1px) { .a { background-image: url(https://${AWAY}/n); } }` }],
  ["a drawing's paint", { html: `<svg><rect width="9" height="9" fill="url(https://${AWAY}/o#p)" style="stroke: url(https://${AWAY}/q#r)" stroke="\\75rl(https://${AWAY}/s)"/></svg>` }],
  ["what a drawing takes from elsewhere", { html: `<svg><image href="https://${AWAY}/t.png" xlink:href="https://${AWAY}/u.png"/><use href="https://${AWAY}/v.svg#a"/><filter id="f"><feImage href="https://${AWAY}/w.png"/></filter><style>@import "https://${AWAY}/x.css";</style><g filter="url(#f)">x</g></svg>` }],
  ["an escaped @import by its name alone", { html: `<span class="a">x</span>`, css: `@\\69mport "https://${AWAY}/y.css"; .a { color: red; }` }],
  ["nested", { html: `<span class="a"><b>x</b></span>`, css: `.a { color: red; & b { mask-image: url(https://${AWAY}/m); } }` }],
];

/** The properties that take a picture, to see what each element ends up loading. */
const PICTURES = ["background-image", "border-image-source", "list-style-image", "mask-image", "-webkit-mask-image", "content", "cursor", "filter", "fill", "stroke"];

const ENGINES = { Chromium: chromium, WebKit: webkit };

/** A page of each engine's with the module in it, made at once. */
const pages = new Map<string, Page>();
/** What they asked `AWAY` for. */
const asked: string[] = [];
let browsers: Browser[] = [];
beforeAll(async () => {
  const built = await build({ configFile: false, logLevel: "silent", build: { write: false, minify: false, lib: { entry: "src/plugins/plugin-html.ts", formats: ["iife"], name: "pluginHtml" } } });
  if (!Array.isArray(built)) throw new Error("A bundle for each format");
  const code = built[0].output[0].code;
  browsers = await Promise.all(Object.values(ENGINES).map((e) => e.launch()));
  await Promise.all(
    Object.keys(ENGINES).map(async (name, i) => {
      const page = await browsers[i].newPage();
      await page.route("**/*", (r) => (r.request().url() === "https://nexttodo.test/" ? r.fulfill({ body: "<!doctype html>", contentType: "text/html" }) : r.abort()));
      await page.goto("https://nexttodo.test/");
      page.on("request", (r) => r.url().includes(AWAY) && asked.push(r.url()));
      await page.addScriptTag({ content: code });
      pages.set(name, page);
    }),
  );
});
afterAll(() => Promise.all(browsers.map((b) => b.close())));

describe.each(Object.keys(ENGINES))("%s", (engine) => {
  /** `badge` as the app draws it, in a shadow root with its style sheet, or a card as another plugin's frame does,
   * from the text it is given: its HTML and sheet cleaned, the addresses its elements' styles came to, their borders, and
   * its host's position. */
  const drawn = (badge: { html: string; css?: string }, inFrame = false) =>
    pages.get(engine)!.evaluate(
      ({ html, css, pictures, inFrame }) => {
        const { baseSheet, cleanContent, cleanCss, cleanHtml } = window.pluginHtml;
        const host = document.body.appendChild(document.createElement("span"));
        const root = host.attachShadow({ mode: "open" });
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(cleanCss(css));
        root.adoptedStyleSheets = inFrame ? [sheet] : [baseSheet().shared!, sheet];
        if (inFrame) root.innerHTML = cleanHtml(html);
        else root.append(cleanContent(html));
        const loads = [host, ...root.querySelectorAll("*")].flatMap((e) =>
          [null, "::before", "::after"].flatMap((pseudo) => {
            const style = getComputedStyle(e, pseudo);
            return pictures.map((p) => style.getPropertyValue(p)).filter((v) => /url\((?!"?data:)/.test(v));
          }),
        );
        const edges = Array.from(root.querySelectorAll("*"), (e) => {
          const { borderTopWidth, borderRightWidth, borderRightStyle } = getComputedStyle(e);
          return [borderTopWidth, borderRightWidth, borderRightStyle].join(" ");
        });
        const out = { html: root.innerHTML, rules: Array.from(sheet.cssRules, (r) => r.cssText), loads, edges, position: getComputedStyle(host).position };
        host.remove();
        return out;
      },
      { html: badge.html, css: badge.css ?? "", pictures: PICTURES, inFrame },
    );

  test.each(LOADING)("nothing loads from %s, in a frame either", async (_, badge) => {
    for (const inFrame of [false, true]) {
      const { html, rules, loads } = await drawn(badge, inFrame);
      expect(loads).toEqual([]);
      expect([html, ...rules].join("\n")).not.toContain(AWAY);
    }
    expect(asked).toEqual([]);
  });

  test("what lays out a badge stays as written", async () => {
    const html = `<div class="bar"><div style="width: 40%; border: 1px solid var(--nt-outline)"></div></div><img src="data:image/svg+xml,%3Csvg%3E%3C/svg%3E" alt="" width="12"><progress value="2" max="5"></progress><meter value="1" low="2"></meter><b>3</b>/<i>5</i><br>`;
    const css = `.bar { height: 4px; background: var(--nt-primary) url("data:image/png;base64,iVBORw0KGgo="); --icon: url( "data:image/svg+xml,%3Csvg%3E%3C/svg%3E" ); border-image-source: var(--none, url( 'data:image/png;base64,iVBORw0KGgo=' )); } @media (prefers-color-scheme: dark) { .bar { opacity: 0.8; } } @supports (display: grid) { .bar { display: grid; } } @keyframes k { to { opacity: 0; } }`;
    const out = await drawn({ html, css });
    expect(await drawn({ html, css }, true)).toEqual(out);
    expect(out.html).toBe(html);
    expect(out.rules.map((r) => r.split(" ")[0])).toEqual([".bar", "@media", "@supports", "@keyframes"]);
    expect(out.rules[0]).toContain("data:image/png");
    expect(out.rules[0]).toContain("--icon");
    expect(out.rules[0]).toContain("border-image-source");
  });

  test("a drawing stays as written, with its gradients, in a card's sizes", async () => {
    const html = `<svg class="ring" width="100%" viewBox="0 0 36 36"><defs><linearGradient gradientTransform="rotate(90)" id="g"><stop offset="0" stop-color="var(--nt-primary)"></stop><stop offset="1" stop-color="#fff"></stop></linearGradient><clipPath id="c"><circle cx="18" cy="18" r="16"></circle></clipPath></defs><g transform="rotate(-90 18 18)" clip-path="url(#c)"><path style="stroke-dasharray: 60, 100;" d="M2 18a16 16 0 0 1 32 0" fill="none" stroke="url(#g)" stroke-width="4" stroke-linecap="round"></path></g><text x="18" y="20" font-size="8" text-anchor="middle">60%<tspan dx="1">!</tspan></text></svg>`;
    const css = `.ring { fill: url("#g"); } @container (max-width: 160px) { .ring { width: 60px; } }`;
    const out = await drawn({ html, css });
    expect(await drawn({ html, css }, true)).toEqual(out);
    expect(out.html).toBe(html);
    expect(out.rules.map((r) => r.split(" ")[0])).toEqual([".ring", "@container"]);
    expect(out.rules[0]).toContain("#g");
  });

  test("a shorthand with var() keeps the rest of what it says, a part of it set again after", async () => {
    const css = `/* A tick, </i> */ .a { border: solid var(--nt-primary, red); border-width: 0 2px 2px 0; } @media (width < 1px) { .a { border: 0; } }`;
    for (const inFrame of [false, true]) expect((await drawn({ html: `<i class="a">x</i>`, css }, inFrame)).edges).toEqual(["0px 2px solid"]);
  });

  test("scripts, links and what else is not kept go, with what is in them", async () => {
    const out = await drawn({
      html: `<span onclick="alert(1)" id="x" title="t" data-action="go" data-open="new" data-item="1" data-more="2">a</span><script>alert(2)</script><a href="https://nexttodo.test/">b</a><svg onload="alert(4)"><a href="javascript:alert(5)"><text>c</text></a><script>alert(6)</script><foreignObject><b>d</b></foreignObject><animate attributeName="fill" onbegin="alert(7)"/><title>f</title><text>g<b>h</b></text></svg><iframe srcdoc="d"></iframe><style>* { color: red }</style><img src="javascript:alert(3)">e`,
    });
    // The parser takes `<b>` out of the drawing, and what is after it with it.
    expect(out.html).toBe(`<span data-action="go" data-open="new" data-item="1">a</span><svg><text>g</text></svg><b>h</b>e`);
  });

  test("the badge's host is the app's alone", async () => {
    const out = await drawn({ html: "x", css: `:host { position: fixed; } :host(.a), :is(:host) span { position: fixed; } span { position: fixed; }` });
    expect(out.position).toBe("static");
    expect(out.rules).toEqual(["span { position: fixed; }"]);
  });
});
