import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { rolldown } from "rolldown";
import { type Plugin, parseAst } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";
import pkg from "./package.json" with { type: "json" };

const server = "http://127.0.0.1:8080";

/** Vite's default, Baseline Widely Available, but for Chromium 99, the WebView of Huawei phones without Google's services, and Safari
 * 16.0, that of iPhones never updated since (docs/web.md#浏览器). */
const BROWSERS = ["chrome99", "edge111", "firefox114", "safari16.0", "ios16.0"];

const git = (...args: string[]) => execFileSync("git", ["-C", "../..", ...args], { encoding: "utf8" }).trim();
/** The build the Android app's web updates go by: the commit it is built from. */
const commit = git("rev-parse", "--short", "HEAD");
/** The version shown, the server's and the apps' alike: deploy/build.sh gives it; built otherwise, it
 * is package.json's. */
const version = process.env.NEXTTODO_VERSION ?? pkg.version;
/** The native version of the Android app this build needs, as apps/android/app/build.gradle counts
 * it: the commits that changed the native part, plus 2 (docs/android.md#更新). */
const native = Number(git("rev-list", "--count", "HEAD", "--", "apps/android", "apps/web/capacitor.config.ts")) + 2;

/** Writes `app/web.json`, from which the Android app downloads newer builds (docs/android.md#更新):
 * the version, the native version needed, and the files. */
function webJson(): Plugin {
  let dir = "";
  return {
    name: "web-json",
    apply: "build",
    configResolved(config) {
      dir = resolve(config.root, config.build.outDir);
    },
    closeBundle: {
      order: "post",
      handler() {
        const files = readdirSync(dir, { recursive: true, withFileTypes: true })
          .filter((e) => e.isFile())
          .map((e) => relative(dir, join(e.parentPath, e.name)))
          .sort();
        mkdirSync(join(dir, "app"), { recursive: true });
        writeFileSync(join(dir, "app/web.json"), JSON.stringify({ version: commit, native, files }));
      },
    },
  };
}

const LOOKBEHIND = /\(\?<[=!]/;

/** The first regular expression with a lookbehind in script `code`: written out, or of a string, which the build makes of one the browsers it is
 * for lack; not in other text, as a message of ELK's. */
function lookbehindIn(code: string): string | undefined {
  if (!LOOKBEHIND.test(code)) return undefined;
  const nodes: unknown[] = [parseAst(code)];
  for (let node = nodes.pop(); node !== undefined; node = nodes.pop()) {
    if (typeof node !== "object" || node === null) continue;
    const { regex, callee, arguments: given } = node as { regex?: { pattern: string }; callee?: { name?: string }; arguments?: { value?: unknown; quasis?: { value: { cooked: string } }[] }[] };
    const of = callee?.name === "RegExp" ? given?.[0] : undefined;
    const pattern = regex?.pattern ?? of?.quasis?.map((q) => q.value.cooked).join("") ?? of?.value;
    if (typeof pattern === "string" && LOOKBEHIND.test(pattern)) return pattern;
    for (const inner of Object.values(node)) nodes.push(inner);
  }
}

const tooNew = (file: string, found: string) => `${file} 里的正则用了后行断言，Safari 16.4 之前不支持：${found.slice(0, 200)}`;

/** `import code from "./x.ts?script"`: the module, with what it imports, as the code of a script of its own. What
 * NextTodo puts in plugins' frames (src/plugins/client.ts, components.ts): in a function, so that its names are not in
 * the scope the plugin's own scripts share; of the app's own modules alone, which every frame carries. */
function script(): Plugin {
  return {
    name: "script",
    async load(id) {
      if (!id.endsWith("?script")) return;
      const bundle = await rolldown({ input: id.slice(0, -"?script".length), transform: { target: BROWSERS } });
      const [chunk] = (await bundle.generate({ format: "iife" })).output;
      await bundle.close();
      const library = chunk.moduleIds.find((file) => file.includes("/node_modules/"));
      if (library) this.error(`${id} 带上了 ${library}：插件框里的脚本只能导入不依赖库的模块`);
      const found = lookbehindIn(chunk.code);
      if (found !== undefined) this.error(tooNew(id, found));
      for (const file of chunk.moduleIds) this.addWatchFile(file);
      return `export default ${JSON.stringify(chunk.code)};`;
    },
  };
}

/** Stops at a regular expression with a lookbehind, a library's or a worker's too: in Safari before 16.4 what uses it fails (docs/web.md#浏览器). Those
 * in plugins' frames, text in the scripts written, stop as they are made (`script`). */
function noLookbehind(): Plugin {
  let dir = "";
  return {
    name: "no-lookbehind",
    apply: "build",
    configResolved(config) {
      dir = resolve(config.root, config.build.outDir);
    },
    closeBundle: {
      order: "post",
      handler() {
        for (const name of readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((n) => n.endsWith(".js"))) {
          const found = lookbehindIn(readFileSync(join(dir, name), "utf8"));
          if (found !== undefined) this.error(tooNew(name, found));
        }
      },
    },
  };
}

/** The launch screen's drawing in the page (docs/ui.md#启动画面), there at its first paint; scripts/icons.js draws it. */
function launchScreen(): Plugin {
  const drawing = readFileSync(new URL("src/launch.html", import.meta.url), "utf8").trim();
  return { name: "launch-screen", transformIndexHtml: (html) => html.replace("<!-- launch.html -->", drawing) };
}

/** The app page's entry, with local mode's server in a worker, which no other build carries
 * (docs/local/web.md#做法). */
function appEntry(): Plugin {
  // Before the page's scripts are bundled.
  return { name: "app-entry", transformIndexHtml: { order: "pre", handler: (html) => html.replace("/src/main.tsx", "/src/browser/main.ts") } };
}

export default defineConfig(({ mode }) => {
  const appPage = mode === "app";
  // Where the app page is on the website (docs/local/web.md#网址).
  const base = appPage ? "/NextTodo/app/" : "/";
  return {
    base,
    define: { "import.meta.env.WEB_VERSION": JSON.stringify(version), "import.meta.env.WEB_DEV": JSON.stringify(!process.env.NEXTTODO_VERSION) },
    plugins: [
      react(),
      tailwindcss(),
      script(),
      launchScreen(),
      appPage ? appEntry() : webJson(),
      VitePWA({
        // The page registers it and loads its new versions (src/updates.ts).
        injectRegister: false,
        includeAssets: ["icon.svg", "apple-touch-icon.png"],
        manifest: {
          name: "NextTodo",
          short_name: "NextTodo",
          description: "按先后关系安排的待办",
          lang: "zh-CN",
          start_url: base,
          scope: base,
          display: "standalone",
          background_color: "#F5FBF6",
          theme_color: "#F5FBF6",
          icons: [
            { src: "icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "icon-512.png", sizes: "512x512", type: "image/png" },
            { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
        },
        workbox: {
          // A new version takes over once downloaded, the open pages too.
          skipWaiting: true,
          clientsClaim: true,
          // The API, sync and MCP never come from the cache.
          // Matched against the path and query: `/api`, `/api/…`, `/api?…`, and the same for `/mcp`.
          navigateFallbackDenylist: [/^\/(api|mcp)([/?]|$)/],
          // The app page's server too, to open offline: larger than workbox takes by default.
          globPatterns: [`**/*.{js,css,html,svg,png,webmanifest${appPage ? ",wasm" : ""}}`],
          maximumFileSizeToCacheInBytes: 16 << 20,
          // Only the phone apps show them, from their own files.
          globIgnores: ["app-icons/**"],
        },
      }),
      noLookbehind(),
    ],
    build: {
      target: BROWSERS,
      outDir: appPage ? "dist-app" : "dist",
      rolldownOptions: {
        // The colour library doesn't say it has no side effects: taken whole otherwise, for the fifth of it in use.
        treeshake: { moduleSideEffects: [{ test: /@material\/material-color-utilities/, sideEffects: false }] },
        // What the page starts with in two files and the bundler's own, not a dozen shared with the parts fetched later (src/ui/later.tsx): the
        // libraries change seldom, and stay as they are through most updates.
        output: {
          codeSplitting: {
            groups: [
              { name: "libs", tags: ["$initial"], test: /node_modules/, priority: 1 },
              { name: "app", tags: ["$initial"] },
            ],
          },
        },
      },
    },
    worker: { format: "es" },
    server: {
      proxy: {
        "/api": { target: server, ws: true },
        "/mcp": server,
        // What the sentence connecting an agent points at (docs/design/agent-setup.md).
        "^/(agent(\\.en)?\\.md|install\\.(sh|ps1))$": server,
      },
    },
    test: {
      include: ["src/**/*.test.ts"],
      setupFiles: ["src/test-setup.ts"],
      // Its ES modules import each other without file extensions, which Node refuses: bundled as the app has it.
      server: { deps: { inline: ["@material/material-color-utilities"] } },
    },
  };
});
