import { tr } from "../i18n";
// The same checks the server makes on text (`crates/core/src/model/`), so the app can say what is
// wrong before anything is sent. Each returns the cleaned value or an error message.

export type Checked = { ok: true; value: string } | { ok: false; error: string };

const length = (s: string) => [...s].length;

/** Control characters but line breaks and tabs, which the server refuses: dropped, as they can't be
 * seen to be taken out. Some chat apps, QQ on Android among them, copy them in place of emoji. */
const control = /[^\P{Cc}\n\r\t]/gu;

/** `s` as a line keeps it: without control characters, a tab a space (between cells pasted from a
 * spreadsheet, say), trimmed. */
const asLine = (s: string) => s.replace(control, "").replace(/\t/g, " ").trim();

function line(s: string, what: string, max: number): Checked {
  const value = asLine(s);
  if (!value) return { ok: false, error: tr("{{what}}不能为空", { what }) };
  if (/[\n\r]/.test(value)) return { ok: false, error: tr("{{what}}不能换行", { what }) };
  if (length(value) > max) return { ok: false, error: tr("{{what}}不能超过 {{max}} 个字", { what, max }) };
  return { ok: true, value };
}

/** The longest a title may be, in characters. */
export const MAX_TITLE = 200;

export const checkTitle = (s: string) => line(s, tr("标题"), MAX_TITLE);

/** `s` on one line, as a title takes text pasted or shared: each break, with the blanks about it, a space. */
export const oneLine = (s: string) => s.replace(/\s+/g, (blank) => (/[\r\n]/.test(blank) ? " " : blank));

/** The most lines written or pasted that are offered as a task each. */
const MAX_LINES = 100;
// What a list has before its items: -, *, 1., 1、, (1), ①, and a box, ticked in one done.
const BULLET = /^(?:[-*+•·](?:\s+|$)|\d{1,3}(?:[.．](?!\d)|[、)）])\s*|[(（]\d{1,3}[)）]\s*|[①-⑳]\s*)?(?:(\[[xX]\]|[☑✅✔])\s*|(?:\[ ?\]|☐)\s*)?/u;

/** The items of `s`, a line each, without what marks them in a list; those ticked are done. None for a single one, or for
 * too many to be a list of things to do. */
export function linesIn(s: string): string[] | null {
  const items = s.split(/[\r\n]+/).flatMap((l) => {
    const line = l.trim();
    const [mark, done] = BULLET.exec(line)!;
    return done || blank(line.slice(mark.length)) ? [] : [line.slice(mark.length).trim()];
  });
  return items.length > 1 && items.length <= MAX_LINES ? items : null;
}

/** Whether `s` is too long for a title, once on a line. */
export const tooLongTitle = (s: string) => length(asLine(s)) > MAX_TITLE;

/** The title a line too long for one makes: its first characters, as many as a title may have. */
export const cutTitle = (s: string) => [...asLine(s)].slice(0, MAX_TITLE).join("").trim();

/** Blanks, control characters and punctuation but `_` and `-` (docs/design/tags.md#标点). */
const stops = /[\p{White_Space}\p{Cc}!-,./:-@[-^`{-~\u3000-\u303f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65\u2010-\u2027\u00b7]/u;

/** Whether `c`, one character, may not be in a tag, and so ends one written in text. */
export const endsTag = (c: string) => stops.test(c);

/** Whether a `#` or `@` after `before` may start a tag or a folder written in text: at the start or after a
 * blank; right after what is not ASCII, as in `牛奶#家务`, but not in a link, a word with `://` or `www.` in it,
 * as `https://example.com/文档#安装`; not right after ASCII, as in `C#`, `a.com/#top` or `a@b.com`. A twin of
 * `opens` in crates/core/src/tags.rs. */
export function opens(before: string): boolean {
  const word = before.slice(before.search(/\P{White_Space}*$/u));
  const last = word.at(-1);
  return last === undefined || (last > "\x7f" && !word.includes("://") && !word.includes("www."));
}

/** Where something is written in a text, from `from` up to `to`, in UTF-16 units as a text field has it. */
export interface Span {
  from: number;
  to: number;
}

/** Where each of `chars`, the characters of a text, starts in it in UTF-16 units, and last where the
 * text ends. */
export function starts(chars: string[]): number[] {
  const at = [0];
  for (const c of chars) at.push(at[at.length - 1] + c.length);
  return at;
}

// What sets apart what is written in a title, as 早上 in `#早上，买菜`, and blanks.
const SEPARATOR = /[,，、;；:：]/;
const APART = /[\s,，、;；:：]/;
const LEADING_APART = /^[\s,，、;；:：]+/;
const LEADING_SEPARATORS = /^\s*[,，、;；:：]+/;

/** `text` without what `span` covers, nor the blanks before it, or at the start those after it; and at the
 * start or the end the separators setting it apart, one of two between, as `crates/core/src/tags.rs` has
 * it: as a tag goes (docs/design/tags.md#加标签). The rest of the text is where it was. */
export function without(text: string, { from, to }: Span): string {
  const before = text.slice(0, from).trimEnd();
  let after = text.slice(to);
  if (!before) return after.replace(LEADING_APART, "");
  if (SEPARATOR.test(before.slice(-1))) after = after.replace(LEADING_SEPARATORS, "");
  if (after.trim()) return before + after;
  // Looked back at a character at a time: a regular expression would try again at each of many blanks.
  let end = before.length;
  while (end > 0 && APART.test(before[end - 1])) end--;
  return before.slice(0, end);
}

/** A tag, as `crates/core/src/model/mod.rs` checks it: given as `#早上`, it is `早上`. */
export function checkTag(s: string): Checked {
  const given = s.trim();
  const c = line(given.startsWith("#") ? given.slice(1) : given, tr("标签"), 20);
  if (!c.ok) return c;
  if ([...c.value].some(endsTag)) return { ok: false, error: tr("标签不能包含空格和标点") };
  if (/^[0-9]+$/.test(c.value)) return { ok: false, error: tr("标签不能全是数字") };
  return c;
}

/** A day on the calendar, `YYYY-MM-DD`. */
export function checkDate(s: string): Checked {
  const d = new Date(`${s}T00:00:00Z`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s) return { ok: true, value: s };
  return { ok: false, error: tr("日期“{{s}}”格式错误，应为 YYYY-MM-DD", { s }) };
}

/** A time of day, `HH:MM`. */
export function checkTime(s: string): Checked {
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) return { ok: true, value: s };
  return { ok: false, error: tr("时间“{{s}}”格式错误，应为 HH:MM", { s }) };
}

/** The longest a folder name may be, in characters. */
export const MAX_NAME = 100;

const PICTURE = "\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?";
/** An emoji, drawn as one rather than as text (☀, ★): a flag, a keycap, or a picture, several joined being one. */
const EMOJI = new RegExp(
  `^(?:\\p{Regional_Indicator}{2}|[0-9#*]\\uFE0F\\u20E3|(?=\\p{Emoji_Presentation}|\\p{Extended_Pictographic}[\\uFE0F\\p{Emoji_Modifier}])${PICTURE}(?:\\u200D${PICTURE})*)`,
  "u",
);

/** The emoji `name` starts with and the name after it, 👔 and 工作 of 👔工作; none where there is no more to it. */
export function leadEmoji(name: string): { emoji: string; rest: string } | null {
  const [emoji] = EMOJI.exec(name) ?? [];
  const rest = emoji && name.slice(emoji.length).trim();
  return rest ? { emoji: emoji!, rest } : null;
}

export function checkFolderName(s: string): Checked {
  const c = line(s, tr("名称"), MAX_NAME);
  return c.ok && c.value.includes("/") ? { ok: false, error: tr("文件夹名称不能包含 /") } : c;
}

export const MAX_DESCRIPTION = 20_000;

export function checkDescription(s: string): Checked {
  const value = s.replace(control, "");
  if (length(value) > MAX_DESCRIPTION) return { ok: false, error: tr("描述不能超过 20000 个字") };
  return { ok: true, value };
}

/** `description` with `text` after it, apart, checked. */
export function appended(description: string, text: string): Checked {
  const before = description.trimEnd();
  return checkDescription(before ? `${before}\n\n${text}` : text);
}

/** An attachment's name, which is the file's name when it is saved: not a path. */
/** As long as an attachment's name may be. */
const MAX_FILE_NAME = 200;

export function checkFileName(s: string): Checked {
  const c = line(s, tr("名称"), MAX_FILE_NAME);
  if (!c.ok) return c;
  if (/[/\\]/.test(c.value)) return { ok: false, error: tr("名称不能包含 / 或 \\") };
  if (c.value === "." || c.value === "..") return { ok: false, error: tr("名称不能是 . 或 ..") };
  return c;
}

/** The name of a copy kept beside attachment `name`, what was saved back into it conflicting
 * (docs/design/attachments.md#电脑上改了自动存回): “报价单（冲突）.xlsx”, cut short to be a name still. */
export function conflicted(name: string): string {
  const dot = name.lastIndexOf(".");
  const [stem, ext] = dot > 0 && name.length - dot <= 16 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  const mark = tr("（冲突）");
  return [...stem].slice(0, MAX_FILE_NAME - length(mark) - length(ext)).join("") + mark + ext;
}

/** Whether `s` says nothing once the checks have taken out what they take out. */
export const blank = (s: string) => !s.replace(control, "").trim();

/** Text for AI to organize: long and on many lines, as written; empty when the pictures attached say
 * it all, which its callers see to. */
export function checkJobText(s: string): Checked {
  const value = s.replace(control, "");
  if (length(value) > 10_000) return { ok: false, error: tr("内容不能超过 10000 个字") };
  return { ok: true, value };
}

/** The most quick instructions of a kind there may be: `MAX_QUICK_PROMPTS` in crates/core/src/model/prefs.rs. */
export const MAX_QUICK_PROMPTS = 50;

/** What the user calls one of their model configs. */
export const checkConfigName = (s: string) => line(s, tr("名字"), 20);

/** A quick instruction's name, on its chip. */
export const checkPromptName = (s: string) => line(s, tr("名字"), 20);

/** A widget's name, its title on the home screen (docs/android/widgets.md#小组件的设置): none for its kind's. */
export const checkWidgetName = (s: string): Checked => (asLine(s) ? line(s, tr("名字"), 20) : { ok: true, value: "" });

/** What a task is paused for, as `PauseNote` in Rust. */
export const readPauseNote = (s: string) => line(s, tr("在等什么"), 100);

/** What is typed for that: none for nothing said. */
export const checkPauseNote = (s: string): Checked => (asLine(s) ? readPauseNote(s) : { ok: true, value: "" });

/** The longest a saved filter's name may be, in characters. */
const MAX_FILTER_NAME = 20;

/** A saved filter's name, on its chip or its page. */
export const checkFilterName = (s: string) => line(s, tr("名字"), MAX_FILTER_NAME);

/** `s` cut short to be one. */
export const cutFilterName = (s: string) => [...s].slice(0, MAX_FILTER_NAME).join("");

/** As `TagGroup` in the core. */
export const checkTagGroup = (s: string) => line(s, tr("分组名"), 20);

/** What a quick instruction puts in the request for a tidying: as that may be, but not empty. */
export function checkPromptText(s: string): Checked {
  const c = checkJobText(s);
  return c.ok && !c.value.trim() ? { ok: false, error: tr("内容不能为空") } : c;
}

/** A note for AI organizing in a folder: empty clears it. */
export function checkNoteText(s: string): Checked {
  const value = s.replace(control, "").trim();
  if (length(value) > 2000) return { ok: false, error: tr("说明不能超过 2000 个字") };
  return { ok: true, value };
}

export const checkDisplayName = (s: string) => line(s, tr("显示名"), 50);

/** As `Username` on the server. */
export function checkUsername(s: string): Checked {
  const value = s.trim();
  return /^\w{3,32}$/.test(value) ? { ok: true, value } : { ok: false, error: tr("用户名须为 3–32 位字母、数字或下划线") };
}

export const checkTokenName = (s: string) => line(s, tr("令牌名"), 50);
/** Empty for the name the device gave as it signed in. */
export const checkDeviceName = (s: string): Checked => (blank(s) ? { ok: true, value: "" } : line(s, tr("设备名称"), 100));
/** Empty for none. */
export const checkDeviceNote = (s: string): Checked => (blank(s) ? { ok: true, value: "" } : line(s, tr("备注"), 100));
/** Empty for the account's own name (docs/design/accounts.md#重命名). */
export const checkAccountName = (s: string): Checked => (blank(s) ? { ok: true, value: "" } : line(s, tr("账号名称"), 50));
export const checkLinkName = (s: string) => line(s, tr("名字"), 50);

/** Markdown `s`, of a line, without the marks of bold, struck, highlighted, underlined and emphasized words, one format within another
 * too; underscores within a word, `__init__`, are no marks. As `note_of` in crates/core/src/reminders.rs has it. */
export const unformatted = (s: string) =>
  s
    .replace(/<u>(.+?)<\/u>/g, "$1")
    .replace(/==(?=\S)(.*?\S)==/g, "$1")
    .replace(/~~(?=\S)(.*?\S)~~/g, "$1")
    .replace(/\*\*(?=\S)(.*?\S)\*\*/g, "$1")
    .replace(/(^|[^\p{Alphabetic}\p{N}_])__(?=\S)(.*?\S)__(?![\p{Alphabetic}\p{N}_])/gu, "$1$2")
    .replace(/\*(\S(?:[^*]*\S)?)\*/g, "$1");
