// What the tests in a real browser share (views/random.test.ts, views/layout.test.ts): a server of their own with the web app
// built for it, what stands for a phone's text in a browser, and what may never be on the screen (docs/web.md#版面检查).

import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Page, errors } from "playwright";
import type { Session } from "./api/types/Session";

/** The server and the web app built for it, which the script running them gives: without them the tests are skipped. */
export const SERVER = process.env.UI_SERVER;
export const WEB = process.env.UI_WEB;
export const PASSWORD = "in-browser-1";
/** The devices' time zone; their clocks are the computer's, which the data's dates are from. A fixed one
 * (Playwright's `clock.install`) keeps screenshots from ever being taken. */
export const ZONE = "Asia/Shanghai";

let server: ChildProcess | undefined;
let dir = "";
let admin = "";
/** Where the server is, once started. */
export let base = "";

export async function call<T>(method: string, path: string, secret?: string, body?: unknown): Promise<T> {
  const res = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json", ...(secret && { authorization: `Bearer ${secret}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

export const logIn = (username: string) => call<Session>("POST", "/auth/login", undefined, { username, password: PASSWORD, device: "seed" });

/** Starts it, with an administrator by each of `admins` besides the one that invites: made before it runs, as they may find its
 * database in use after. */
export async function startServer(admins: string[] = []) {
  dir = mkdtempSync(join(tmpdir(), "nt-ui-"));
  for (const name of ["admin", ...admins]) execFileSync(SERVER!, ["--data", dir, "create-admin", name], { input: `${PASSWORD}\n${PASSWORD}\n`, stdio: ["pipe", "ignore", "inherit"] });
  const port = await new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });
  base = `http://127.0.0.1:${port}`;
  // At the level that says it is listening, whatever the caller's.
  const env = { ...process.env, RUST_LOG: "info" };
  // Nothing outside for the server either, whatever it is asked to reach: an AI model, a webhook, GitHub. Nor on this computer, where
  // the proxy its environment names may be, which would.
  server = spawn("sandbox-exec", ["-p", "(version 1)(allow default)(deny network-outbound)", SERVER!, "--data", dir, "serve", "--listen", `127.0.0.1:${port}`, "--web", WEB!], { env, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise<void>((resolve, reject) => {
    // Read on to the end, so that its log never holds it up.
    server!.stdout!.on("data", (b: Buffer) => b.includes("listening") && resolve());
    server!.on("exit", (code) => reject(new Error(`the server stopped: ${code}`)));
  });
  admin = (await logIn("admin")).secret;
}

export function stopServer() {
  server?.removeAllListeners("exit");
  server?.kill();
  rmSync(dir, { recursive: true, force: true });
}

/** An account of its own. */
export async function register(name: string, displayName = name): Promise<Session> {
  const { code } = await call<{ code: string }>("POST", "/invites", admin);
  return call<Session>("POST", "/auth/register", undefined, { invite: code, username: name, password: PASSWORD, display_name: displayName, device: "seed" });
}

/** The day `off` days from today, where the devices are. */
export const day = (off: number) => new Date(Date.now() + off * 86_400_000).toLocaleDateString("sv", { timeZone: ZONE });

export async function signIn(page: Page, name: string) {
  await page.locator("input[autocomplete=username]").fill(name);
  await page.locator("input[type=password]").fill(PASSWORD);
  await page.keyboard.press("Enter");
  await page.locator("input[type=password]").waitFor({ state: "detached" });
}

/** In the page: text enlarged as Android does it, fonts and line heights alone; and fields as wide as in a Chinese font, whose
 * average character is twice as wide as a Latin one's, by `size` and `cols`, as only Android's browser reads it from the font. */
export function phoneText({ text, chineseFont }: { text: number; chineseFont: boolean }) {
  const styles = new CSSStyleSheet();
  styles.replaceSync(`:root { -webkit-text-size-adjust: ${text * 100}%; }`);
  document.adoptedStyleSheets.push(styles);
  if (!chineseFont) return;
  new MutationObserver(() => {
    for (const e of document.querySelectorAll("input:not([size]), textarea:not([cols])")) e.setAttribute(e.localName === "input" ? "size" : "cols", "43");
  }).observe(document, { childList: true, subtree: true });
}

/** Animations and transitions over, those that end; a second at most, for one that takes longer is no
 * fault of its own. */
export async function settle(page: Page) {
  await page
    .waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity), null, { timeout: 1000 })
    .catch((e: unknown) => {
      if (!(e instanceof errors.TimeoutError)) throw e;
    });
}

/** What opens over the page. */
export const LAYERS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], dialog[open]';

/** What may never be on the screen, its text `text` times as large. */
export function misplaced(page: Page, text: number) {
  return page.evaluate(({ large, LAYERS }) => {
    const found: string[] = [];
    if (document.querySelector(".login-card h1")?.textContent?.match(/页面出错|Something went wrong/)) found.push("the error page");
    const short = (el: Element) => `${el.localName}.${el.getAttribute("class")?.split(" ")[0] ?? ""} “${(el.getAttribute("aria-label") || el.textContent!).trim().slice(0, 24)}”`;
    /** What in `el` reaches furthest past `right`, the innermost of those that do. */
    const furthest = (el: Element, right: number) => {
      let far: Element | undefined;
      for (const e of el.querySelectorAll("*")) if (e.getBoundingClientRect().right >= Math.max(right + 1, far?.getBoundingClientRect().right ?? 0)) far = e;
      return far ? ` by ${short(far)}` : "";
    };
    if (document.documentElement.scrollWidth > innerWidth + 1) found.push(`the page is wider than the window: ${document.documentElement.scrollWidth} > ${innerWidth}${furthest(document.body, innerWidth)}`);
    for (const el of document.querySelectorAll<HTMLElement>(".scroll, .main-scroll, .sb-scroll, .pane-inner, .sheet-scroll, .modal-body, .detail")) {
      if (el.clientWidth && getComputedStyle(el).overflowX === "auto" && el.scrollWidth > el.clientWidth + 1) found.push(`${el.className} scrolls sideways: ${el.scrollWidth} > ${el.clientWidth}${furthest(el, el.getBoundingClientRect().right)}`);
    }
    for (const el of document.querySelectorAll<HTMLElement>(LAYERS)) {
      const r = el.getBoundingClientRect();
      let scroller = el.parentElement;
      while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
      // But for what scrolling brings back; and the phone's panel reaches under the bottom edge, to be dragged up.
      const [above, below] = scroller ? [scroller.scrollTop, scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop] : [0, 0];
      const tall = r.top < -1 - above || (r.bottom > innerHeight + 1 + below && !el.matches(".sheet"));
      if (r.width && (r.left < -1 || r.right > innerWidth + 1 || tall)) found.push(`${el.getAttribute("role") ?? "dialog"} out of the window: ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }

    type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;
    /** What is seen of a line of text in `from`: its letters, about four fifths of an em in the middle of its box, less what is
     * cut off on the way up to `to`. `cut`: some of it, or all, by something that neither scrolls to show it nor tells of it,
     * with a “…” or by fading out. */
    const seen = (line: DOMRect, from: Element, to: Element): Box & { cut: boolean } => {
      const middle = (line.top + line.bottom) / 2;
      const half = parseFloat(getComputedStyle(from).fontSize) * 0.4;
      const box = { left: line.left, right: line.right, top: middle - half, bottom: middle + half, cut: false };
      let scrolls = false;
      for (let e: Element | null = from; e && e !== document.body; e = e === to ? null : e.parentElement) {
        const { overflowX, overflowY, textOverflow, webkitLineClamp, maskImage, webkitMaskImage } = getComputedStyle(e);
        if (overflowX === "visible" && overflowY === "visible") continue;
        const by = e.getBoundingClientRect();
        // The graph is moved about, as good as scrolled; and what is a dot is for screen readers alone.
        const told = e.matches(".react-flow") || (maskImage ?? webkitMaskImage) !== "none" || by.width < 2;
        // Left out by whole lines, as a row's tags are too (styles/lists.css).
        const left = (webkitLineClamp !== "none" || e.matches(".m-tags, .blocks")) && box.top > by.bottom - 1;
        if (overflowX !== "visible") {
          const shown = told || left || textOverflow === "ellipsis" || (/auto|scroll/.test(overflowX) && e.scrollWidth > e.clientWidth + 1);
          box.cut ||= !shown && (by.left > box.left + 2 || by.right < box.right - 2);
          [box.left, box.right] = [Math.max(box.left, by.left), Math.min(box.right, by.right)];
        }
        if (overflowY !== "visible") {
          // For good: what scrolls may itself reach under the window's edge, as a panel half open does.
          scrolls ||= told || (/auto|scroll/.test(overflowY) && e.scrollHeight > e.clientHeight + 1);
          box.cut ||= !scrolls && !left && (by.top > box.top + half / 5 || by.bottom < box.bottom - half / 5);
          [box.top, box.bottom] = [Math.max(box.top, by.top), Math.min(box.bottom, by.bottom)];
        }
      }
      return box;
    };
    const texts = function* (root: Element) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const [text, parent] = [walker.currentNode.textContent!.trim(), walker.currentNode.parentElement!];
        if (!text || !parent.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || parent.closest("[inert], svg") || /^rgba\(.*, 0\)$|\/ 0\)$/.test(getComputedStyle(parent).color)) continue;
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        yield { text, parent, lines: [...range.getClientRects()].filter((r) => r.width) };
      }
    };
    for (const el of document.querySelectorAll<HTMLElement>('button, [role="button"], a[href], [role="menuitem"], [role="tab"], input, textarea, select')) {
      const box = el.getBoundingClientRect();
      if (!box.width || !el.checkVisibility({ visibilityProperty: true }) || (el instanceof HTMLInputElement && el.type === "hidden")) continue;
      const labelled = el.getAttribute("aria-labelledby")?.split(" ").some((id) => document.getElementById(id)?.textContent?.trim());
      const named = labelled || [el.getAttribute("aria-label"), el.textContent, el.title, el.getAttribute("placeholder")].some((s) => s?.trim()) || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) || el.closest("label");
      if (!named && !el.closest("[aria-hidden=true]")) found.push(`no name: ${el.outerHTML.replace(/"blob:[^"]*"/g, '"…"').slice(0, 160)}`);
      for (const { text, parent, lines } of texts(el)) {
        for (const line of lines) {
          const s = seen(line, parent, el);
          if (s.right > s.left && s.bottom > s.top && (s.left < box.left - 3 || s.right > box.right + 3 || s.top < box.top - 3 || s.bottom > box.bottom + 3)) found.push(`text out of its button: ${short(el)}, “${text.slice(0, 24)}”`);
        }
        // A short label broken over two lines: a word in Chinese, or one word. Twice as large, buttons grow higher for it; a task in
        // the graph or on the time grid has more lines for its title, and the batch actions wrap (styles/shell.css).
        if (large || el.matches(".node, .tg-block, .batch-bar .tab") || text.length > (/[\u4e00-\u9fff]/.test(text) ? 6 : 12) || /\s/.test(text)) continue;
        if (lines.some((r) => r.top >= lines[0].bottom - 2)) found.push(`“${text}” on two lines: ${short(el)}`);
      }
    }

    // Two texts over each other, both seen where they meet: neither cut off there, nothing painted between them.
    const painted = (e: Element) => {
      const { width, height } = e.getBoundingClientRect();
      return [null, "::before", "::after"].some((part) => {
        const s = getComputedStyle(e, part);
        // The glass theme's bars have their ground drawn by one of these, over all of the bar.
        if (part && (s.content === "none" || parseFloat(s.width) < width - 2 || parseFloat(s.height) < height - 2)) return false;
        const alpha = s.backgroundColor.match(/^rgba\(.*, ([\d.]+)\)$|\/ ([\d.]+)\)$/);
        return s.backgroundImage !== "none" || (!!s.backdropFilter && s.backdropFilter !== "none") || !alpha || Number(alpha[1] ?? alpha[2]) > 0.4;
      });
    };
    const said = [...texts(document.body)];
    const all = said.flatMap(({ parent, lines }) => lines.map((line) => ({ parent, box: seen(line, parent, document.body) })));
    // But for what a day of the calendar has no room for, and what a task's second line has left the icon alone of (docs/ui.md#事项行).
    const icon = (e: Element, box: Box) => e.closest(".task-meta") && e.previousElementSibling && box.right <= box.left;
    for (const { parent, box } of all) if (box.cut && !parent.closest(".tg-label, .tg-block, .cal-titled") && !icon(parent, box)) found.push(`text cut off: ${short(parent)} in ${short(parent.parentElement!)}`);
    const lines = all.filter(({ box }) => box.right - box.left > 1 && box.bottom - box.top > 1);
    lines.forEach((a, i) => {
      for (const b of lines.slice(i + 1)) {
        const [left, right] = [Math.max(a.box.left, b.box.left), Math.min(a.box.right, b.box.right)];
        const [top, bottom] = [Math.max(a.box.top, b.box.top), Math.min(a.box.bottom, b.box.bottom)];
        if (right - left < 2 || bottom - top < 2 || a.parent === b.parent) continue;
        const there = document.elementsFromPoint((left + right) / 2, (top + bottom) / 2);
        const [upper, lower] = [there.indexOf(a.parent), there.indexOf(b.parent)].sort((x, y) => x - y);
        if (upper >= 0 && !there.slice(upper, lower).some(painted)) found.push(`text over text: ${short(a.parent)} and ${short(b.parent)}`);
      }
    });

    // Down a list (docs/ui.md#圆角间距阴影), but in a browser too old for the rules that see to it: the line over a row starts where its words
    // do, or those over it with nothing before them; and what a row ends with is drawn up to 16 from the card's edge.
    if (!CSS.supports("selector(:has(a))")) return found;
    const starts = new Map<Element, number>();
    for (const { parent, lines } of said) {
      const row = parent.closest(".row");
      const centred = row && [row, row.firstElementChild ?? row].some((e) => getComputedStyle(e).justifyContent === "center");
      if (row && lines.length && !starts.has(row) && !centred && !parent.closest(".avatar, .person, .plugin-icon, .folder-glyph")) starts.set(row, lines[0].left - row.getBoundingClientRect().left);
    }
    /** Where what is drawn of `el` ends: less the blank Lucide leaves around an icon, and what a button of words has around them. */
    const drawnTo = (el: Element) => {
      const { left, width, right } = el.getBoundingClientRect();
      if (el instanceof SVGSVGElement) {
        const [at, box] = [el.getBBox(), el.viewBox.baseVal];
        return left + ((at.x + at.width - box.x + parseFloat(getComputedStyle(el).strokeWidth) / 2) * width) / box.width;
      }
      return right - (el.matches(".text-btn, .select-text") ? parseFloat(getComputedStyle(el).paddingRight) : 0);
    };
    const rows = [...document.querySelectorAll(".row")].filter((row) => row.getClientRects().length);
    rows.forEach((row, i) => {
      const start = starts.get(row);
      if (start === undefined) return;
      const line = getComputedStyle(row, "::before");
      // None over the first of a group, nor over one whose words don't start in line: centred ones.
      const over = rows[i - 1]?.closest(".group") === row.closest(".group") ? starts.get(rows[i - 1]) : undefined;
      // Without an icon or the like before them, words further in are those of a row that belongs to the one over it.
      const led = [...row.querySelectorAll("svg, .check, .avatar, .person, .plugin-icon, .folder-glyph, .tag-dot, .dot")].some((e) => e.getBoundingClientRect().left - row.getBoundingClientRect().left < start);
      const words = led && over !== undefined && over < 20 ? over : start;
      const drawn = line.content !== "none" && line.display !== "none" && line.opacity !== "0" && parseFloat(line.height) < 2 && getComputedStyle(row).getPropertyValue("--sep-across") === "";
      if (drawn && Math.abs(parseFloat(line.left) - words) > 2) found.push(`the line over ${short(row)} starts at ${Math.round(parseFloat(line.left))}, the words at ${Math.round(words)}`);
      // A theme's own icon is a mask, its blank not known.
      const ends = [...row.querySelectorAll('.icon-btn > svg:not(.theme-icon), svg.chev, [role="switch"], .seg, .stepper, .box, .text-btn, .select-text')].filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
      const end = Math.round(row.getBoundingClientRect().right - Math.max(...ends.map(drawnTo)));
      if (end < 40 && Math.abs(end - 16) > 2) found.push(`${short(row)} ends ${end} from the edge, not 16`);
    });
    return found;
  }, { large: text >= 2, LAYERS });
}
