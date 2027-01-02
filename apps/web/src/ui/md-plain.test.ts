import { expect, test } from "vitest";
import { plainText } from "./md-plain";

test("a description pasted as plain text loses its marks, not its words", () => {
  expect(plainText("## 交接 ##\n* 给**张三**：[合同.pdf](attachment:019a)\n  + 周五前\n- [x] 已寄出\n1. 归档\n\n标题\n===\n> 引用的*话*\n> 第二行")).toBe(
    "交接\n- 给张三：合同.pdf\n  - 周五前\n- [x] 已寄出\n1. 归档\n\n标题\n> 引用的话\n> 第二行",
  );
  expect(plainText("==**重点**==，**==带上==** *身份证* 和 <u>~~户口本~~</u>，a__init__b 和 2 * 3 * 4")).toBe("重点，带上 身份证 和 户口本，a__init__b 和 2 * 3 * 4");
});

test("its lines may end as Windows ends them", () => {
  expect(plainText("# 标题\r\n```js\r\ncode\r\n```\r\n后文")).toBe("标题\ncode\n后文");
});

test("what is no mark stays as it is read: escaped, in code, by its name", () => {
  expect(plainText("\\*重要\\*\\\na&amp;b `my_*variable*_name`\n\n```text\n**原样保留**\n  \\n\n```\n后文")).toBe("*重要*\na&b my_*variable*_name\n\n**原样保留**\n  \\n\n后文");
  expect(plainText("\\\\\\\\nas\\\\合同 &nope; https://a.cn/?a=1&b=2\\_c <https://a.cn/\\_d>")).toBe("\\\\nas\\合同 &nope; https://a.cn/?a=1&b=2\\_c https://a.cn/\\_d");
  expect(plainText("_a@b.cn\\*\n===\n后文 _c@d.cn_\n\n| _e@f.cn | g |\n|---|---|")).toBe("_a@b.cn*\n后文 c@d.cn\n\n| _e@f.cn | g |\n|---|---|");
  expect(plainText("```\n没写完的 ~~~~\n~~~")).toBe("没写完的 ~~~~\n~~~");
  for (const last of ["    ```", "> ```"]) expect(plainText(`\`\`\`md\naaa\n${last}`)).toBe(`aaa\n${last}`);
  expect(plainText("> ```\n> ```\n\n~~~\n\n~~~\n完")).toBe("\n\n\n完");
  expect(plainText("- 命令\n  ```sh\n  rm *.log\n  ```\n- 完")).toBe("- 命令\n  rm *.log\n- 完");
});

test("a link is its words and where it goes, once where they are the same, apart from what comes after", () => {
  expect(plainText("见[课程资料](https://a.cn/b \"题\")，<https://a.cn/c> 和 [https://a.cn/d](https://a.cn/d)、www.a.cn 或 [甲][x].\n\n[x]: https://x.cn\n![图](attachment:1)![](https://a.cn/1.png)")).toBe(
    "见课程资料 https://a.cn/b ，https://a.cn/c 和 https://a.cn/d、www.a.cn 或 甲 https://x.cn.\n\n图https://a.cn/1.png",
  );
  expect(plainText("- [甲][x]\n\n  [x]: https://a.cn\n\n[x]: https://b.cn")).toBe("- 甲 https://a.cn\n\n  \n");
});
