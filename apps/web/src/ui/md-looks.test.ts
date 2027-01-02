import { describe, expect, it } from "vitest";
import { type Look, type Looks, moved } from "./md-edit";
import { looks } from "./md-looks";

/** `text` with each of its looks named around what it is of: `‹bold:words›`; Markdown's own characters in `‹›` alone. */
function shown(text: string, all: Looks = looks(text)) {
  const at = (n: number) => [
    ...all.filter(([, to]) => to === n).map(() => "›"),
    ...all.filter(([from]) => from === n).map(([, , as]) => (as === "sign" ? "‹" : `‹${as}:`)),
  ];
  return Array.from({ length: text.length + 1 }, (_, n) => at(n).join("") + (text[n] ?? "")).join("");
}

describe("looks", () => {
  it("are of the words, the marks around them apart", () => {
    expect(shown("**粗**和==高亮==，~~划掉~~、*斜*、<u>线</u>")).toBe("‹**›‹bold:粗›‹**›和‹==›‹mark:高亮›‹==›，‹~~›‹strike:划掉›‹~~›、‹*›‹italic:斜›‹*›、‹<u>›‹underline:线›‹</u>›");
    expect(shown("**粗==高==**")).toBe("‹**›‹bold:粗‹==›‹mark:高›‹==››‹**›");
    // Not taken for marks in the preview, they aren't here.
    expect(shown("a == b，**没有结束")).toBe("a == b，**没有结束");
    expect(shown("\\*不斜\\*")).toBe("‹\\›*不斜‹\\›*");
  });

  it("show where links go as the marks", () => {
    expect(shown("[地图](https://a.cn) https://b.cn 和 <https://c.cn>")).toBe("‹[›‹link:地图›‹](https://a.cn)› ‹link:https://b.cn› 和 ‹<›‹link:https://c.cn›‹>›");
    expect(shown("写信到 a@b.cn 就行")).toBe("写信到 ‹link:a@b.cn› 就行");
    expect(shown("_a@b.cn 后面")).toBe("‹link:_a@b.cn› 后面");
    expect(shown("**__a@b.cn** 后面")).toBe("‹**›‹bold:‹link:__a@b.cn››‹**› 后面");
    expect(shown("![图](attachment:1)")).toBe("‹![›‹link:图›‹](attachment:1)›");
  });

  it("have a line's own marks, and a ticked item's words but not those of the items under it", () => {
    expect(shown("# 标题\n> 引用\n> 接着\n\n---")).toBe("‹#› ‹heading:标题›\n‹>› ‹quote:引用\n‹>› 接着›\n\n‹---›");
    expect(shown("- [x] 做了\n  - [ ] 没做\n- 普通\n1. 一")).toBe("‹- [x]› ‹done:做了›\n  ‹- [ ]› 没做\n‹-› 普通\n‹1.› 一");
  });

  it("leave what is in code as it is", () => {
    expect(shown("`**a**`\n\n```js\n**b**\n```\n\n    **c**")).toBe("‹`›‹code:**a**›‹`›\n\n‹```js›\n**b**\n‹```›\n\n    **c**");
    // Not closed yet.
    expect(shown("```\na")).toBe("‹```›\na");
  });

  it("have a table's lines", () => {
    expect(shown("| a | b |\n|---|---|\n| c | **d** |")).toBe("‹|› a ‹|› b ‹|›\n‹|---|---|›\n‹|› c ‹|› ‹**›‹bold:d›‹**› ‹|›");
  });
});

describe("moved", () => {
  const go = (was: string, all: [number, number, Look][], now: string) => shown(now, moved(all, was, now));
  it("keeps the looks of the words around what is typed, which has one only within its words", () => {
    const was = "**粗**后";
    expect(go(was, looks(was), "**粗字**后")).toBe("‹**›‹bold:粗›字‹**›后");
    expect(go("==高亮==", looks("==高亮=="), "==高的亮==")).toBe("‹==›‹mark:高的亮›‹==›");
    expect(go(was, looks(was), "前**粗**后")).toBe("前‹**›‹bold:粗›‹**›后");
    expect(go(was, looks(was), "后")).toBe("后");
    expect(go(was, looks(was), "")).toBe("");
  });
});
