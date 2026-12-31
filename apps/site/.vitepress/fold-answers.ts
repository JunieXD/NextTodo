// The FAQ's answers fold away under their questions (docs/deploy.md#官网): a <details> for each third-level heading, with what is under
// it. What a browser searches the page for opens it by itself; the theme (theme/index.ts) opens the one a link leads to.

import type { MarkdownRenderer } from "vitepress";

export function foldAnswers(md: MarkdownRenderer) {
  md.core.ruler.push("fold-answers", ({ env, tokens, Token }) => {
    if (!env.relativePath?.endsWith("guide/faq.md")) return;
    const tag = (html: string) => Object.assign(new Token("html_block", "", 0), { content: html });
    let open = false;
    for (let i = 0; i < tokens.length; i++) {
      const { type, tag: heading } = tokens[i];
      if (type === "heading_open" && /^h[1-3]$/.test(heading)) {
        const before = [...(open ? [tag("</details>\n")] : []), ...(heading === "h3" ? [tag('<details class="faq"><summary>')] : [])];
        open = heading === "h3";
        tokens.splice(i, 0, ...before);
        i += before.length;
      } else if (type === "heading_close" && heading === "h3") {
        tokens.splice(++i, 0, tag("</summary>\n"));
      }
    }
    if (open) tokens.push(tag("</details>\n"));
  });
}
