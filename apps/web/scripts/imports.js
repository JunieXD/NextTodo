// Fails on modules of src/ that import one another round in a circle (AGENTS.md#代码). In a circle one of
// them runs before the module it imports has: what that one reads of it at the top level isn't there yet,
// and the page dies on loading with "Cannot access … before initialization", which types and tests don't see.
// `import type` is left out, as the build drops it; `import { type A }` is kept, as the build keeps it as
// `import {}` (verbatimModuleSyntax). `import()` runs later and isn't one.
// And on modules fetched with `import()` (docs/web.md#分块) that src/main.tsx comes to without it too: the page then
// starts with them all the same.
import { readFileSync } from "node:fs";
import { relative, sep } from "node:path";
import ts from "typescript";

// The modules and the imports as tsc takes them, under tsconfig.json.
const config = ts.getParsedCommandLineOfConfigFile("tsconfig.json", {}, {
  ...ts.sys,
  onUnRecoverableConfigFileDiagnostic: (d) => {
    throw new Error(ts.flattenDiagnosticMessageText(d.messageText, "\n"));
  },
});
const inSrc = (f) => relative(".", f).startsWith(`src${sep}`) && !/\.d\.[cm]?ts$/.test(f);

/** The module of src/ that `name`, imported in `from`, is, as tsc finds it; null for packages, files elsewhere
 * and what the build makes of a file (`?raw`), which tsc takes from a declaration. */
function resolve(from, name) {
  const found = ts.resolveModuleName(name, from, config.options, ts.sys).resolvedModule?.resolvedFileName;
  return found && inSrc(found) ? found : null;
}

/** What each module imports, from those tsconfig.json names on to those they import: of `b.ts` and `b.tsx`
 * it names one, and `./b.jsx` is the other. */
const imports = new Map();
/** What the app fetches with `import()`; the tests load modules anew with it. */
const fetched = new Set();
const files = config.fileNames.filter(inSrc);
for (const file of files) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
  const named = source.statements.flatMap((s) =>
    (ts.isImportDeclaration(s) && !s.importClause?.isTypeOnly) || (ts.isExportDeclaration(s) && s.moduleSpecifier && !s.isTypeOnly)
      ? [resolve(file, s.moduleSpecifier.text)]
      : [],
  );
  imports.set(file, named.filter(Boolean));
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) fetched.add(resolve(file, node.arguments[0].text));
    ts.forEachChild(node, visit);
  };
  if (!file.endsWith(".test.ts")) visit(source);
  for (const next of imports.get(file)) if (!files.includes(next)) files.push(next);
}

/** The shortest way from `start` to `end`, back to it if they are one, through imports, as files; null if there is none. */
function way(start, end) {
  const before = new Map();
  const queue = [start];
  for (const at of queue) {
    for (const next of imports.get(at)) {
      if (before.has(next)) continue;
      before.set(next, at);
      if (next === end) {
        const path = [end];
        for (let p = at; p !== start; p = before.get(p)) path.unshift(p);
        return [start, ...path];
      }
      queue.push(next);
    }
  }
  return null;
}
const said = (path) => path.map((f) => relative("src", f)).join(" → ");

const seen = new Set();
for (const file of files) {
  if (seen.has(file)) continue;
  const found = way(file, file);
  if (!found) continue;
  found.forEach((f) => seen.add(f));
  console.error(`这几个模块互相引用，打开页面时会有一个先于它引用的模块运行：${said(found)}。把共用的部分移到它们都引用的模块里`);
}
const main = files.find((f) => relative("src", f) === "main.tsx");
const early = [...fetched].map((f) => f && way(main, f)).filter(Boolean);
for (const path of early) console.error(`${relative("src", path.at(-1))} 该在用到时才加载，却被直接导入，启动时就要加载：${said(path)}。把外面要用的部分移到单独的模块里`);
if (seen.size || early.length) process.exit(1);
