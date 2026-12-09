import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Description } from "./Markdown";

// Where elements were written is said for placing the cursor, not looked at here.
const shown = (source: string) =>
  renderToStaticMarkup(createElement(Description, { source, attachments: [], onChange() {}, onAttachment() {}, onPath() {} })).replace(/ data-(from|to)="\d+"/g, "");

test("a line break typed in a description is one shown, in lists and checklists too, not in code", () => {
  expect(shown("买菜\n做饭")).toBe("<p>买菜<br/>\n做饭</p>");
  expect(shown("买菜\r做饭")).toBe("<p>买菜<br/>\n做饭</p>");
  expect(shown("- 鸡蛋\n  两盒")).toContain("<li>鸡蛋<br/>\n两盒</li>");
  expect(shown("- [ ] 签合同\n  带上身份证")).toContain("签合同<br/>\n带上身份证");
  expect(shown("```\na\nb\n```")).toContain("<code>a\nb\n</code>");
  // A blank line still starts a paragraph.
  expect(shown("一\n\n二")).toBe("<p>一</p>\n<p>二</p>");
});

test("ticking an item strikes through its own words, not the items under it", () => {
  // What is in its own runs, beside the lists in it: these hold no checklist items of their own.
  const own = (source: string) => {
    const html = shown(source);
    return [...html.slice(html.indexOf('<li class="ck on">')).matchAll(/<div class="ck-own">(.*?)<\/div>/gs)].map((m) => m[1]).join();
  };
  expect(own("- [x] 搬家\n  - 订车\n  - 打包")).not.toMatch(/订车|打包/);
  expect(own("- [x] 搬家\n  - 订车\n\n  周六上午")).toMatch(/搬家.*周六上午/s);
  // Blank lines between items put each in a paragraph, the box too.
  expect(own("- [x] 搬家\n\n- [ ] 订车")).toContain("搬家");
});

test("a link to a path on a computer keeps it, for the desktop app to show, with no address to open past it; other links stay as they were", () => {
  expect(shown("[北京](D:\\资料\\北京)")).toContain('title="D:\\资料\\北京"');
  expect(shown("[共享](\\\\\\\\nas\\合同)")).toContain('title="\\\\nas\\合同"');
  expect(shown("[下载](~/Downloads)")).toContain('title="~/Downloads"');
  expect(shown("<file:///Users/me/a.pdf>")).toContain('title="file:///Users/me/a.pdf"');
  expect(shown("[北京](D:\\资料\\北京)")).not.toContain("href");
  expect(shown("[官网](https://example.com)")).toContain('target="_blank"');
  expect(shown("[手册](//example.com/manual)")).toContain('target="_blank"');
  expect(shown("![图](file://nas/a.png)")).not.toContain("nas");
});

test("links to other apps open once asked, with no address to open past it; those running script, or tools of Windows used to attack, are their text only", () => {
  expect(shown("[笔记](obsidian://open?vault=工作)")).toBe('<p><button type="button" class="md-link" title="obsidian://open?vault=%E5%B7%A5%E4%BD%9C">笔记</button></p>');
  expect(shown("[发邮件](mailto:a@example.com)")).toContain('href="mailto:a@example.com"');
  // As a browser opening it takes the scheme: a tab or a capital letter in it changes nothing.
  for (const href of ["javascript:alert(1)", "java&#9;script:alert(1)", "JavaScript:alert(1)", "data:text/html,x", "ms-msdt:/id", "search-ms:query=a"]) {
    expect(shown(`[坏的](${href})`)).toBe("<p><span>坏的</span></p>");
  }
});
