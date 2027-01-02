//! What a machine can tell of what the user asks AI (docs/ai.md#提示词和结果). Before it is asked: which parts of a prompt it calls
//! for, so that a model isn't told of repeats, say, where the text has none, and has nothing to get wrong. After, in `held`: what
//! in the tasks it made can't be from the text, or may have been missed.

mod held;

pub use held::{says_again, shared};

use std::cmp::Reverse;
use std::collections::HashSet;

use nexttodo_core::model::{Date, Tag, Time};
use nexttodo_core::tags::take_tags;
use serde_json::Value;

pub(super) const WEEKDAYS: [&str; 7] = ["一", "二", "三", "四", "五", "六", "日"];

/// What a text may say of a task, and the words for it: broad, as it is taken not to say what none of them is in. Besides these,
/// what is said in numbers (`Says::of`).
const WORDS: [(&str, &[&str]); 24] = [
    (
        "time",
        &[
            "前", "后", "早", "晚", "午", "夜", "点", "时", "分钟", "刻", "季", "末", "底", "才", "再", "等", "起", "开始", "截止", "马上",
            "尽快", "立刻", "赶紧", "现在", "下班", "饭", "睡", "ddl", "deadline",
        ],
    ),
    ("day", &["今", "明", "昨", "后天", "前天", "周", "星期", "礼拜", "号", "日", "月", "天", "年", "节", "除夕", "初", "旬", "腊"]),
    // Besides a number read as one; so many hours from now too.
    ("clock", &["中午", "正午", "午夜", "半夜", "零点", "整点", "小时", "钟头", "分钟", "刻钟", "秒"]),
    ("start", &["才", "起", "开始", "后", "等", "再", "到", "开放", "开售", "开抢", "生效"]),
    (
        "remind",
        &[
            "提醒",
            "记得",
            "记着",
            "别忘",
            "不要忘",
            "叫我",
            "喊我",
            "催我",
            "通知我",
            "告诉我",
            "跟我说",
            "闹钟",
            "铃",
            "推送",
            "提前",
            "到时候",
        ],
    ),
    // Of what takes some time: its end, for a reminder by that.
    ("ending", &["结束", "散会", "下课", "收工", "打烊", "关门"]),
    ("after", &["后", "内", "完"]),
    ("done", &["了", "过", "完", "已", "昨", "前天", "刚", "上周", "上个"]),
    (
        "repeat",
        &[
            "每",
            "天天",
            "日日",
            "周周",
            "月月",
            "年年",
            "隔",
            "逢",
            "轮",
            "休",
            "倒班",
            "排班",
            "上班日",
            "早班",
            "晚班",
            "白班",
            "夜班",
            "周期",
            "循环",
            "重复",
            "定期",
            "例行",
            "工作日",
            "平日",
            "单周",
            "双周",
            "大小周",
            "按周",
            "按月",
            "按季",
            "按年",
        ],
    ),
    // What of a repeat: so many hours or minutes apart, the nth of some day in a month, days off, a big and a small week in turn, one day off a week, a shift,
    // weeks in turn, past midnight, when it begins.
    ("hours", &["小时", "钟头", "分钟"]),
    ("nth", &["第", "最后"]),
    ("holidays", &["放假", "节假", "假日", "法定", "调休", "补班"]),
    ("weeks", &["大小周", "大周", "小周", "单双休"]),
    ("sixdays", &["单休"]),
    ("shift", &["休", "轮", "倒班", "排班", "早班", "晚班", "白班", "夜班", "天一轮"]),
    ("turns", &["单周", "双周", "单双", "隔周", "这周", "本周", "轮"]),
    ("overnight", &["夜", "凌晨", "次日", "第二天"]),
    (
        "from",
        &[
            "从", "起", "开始", "下周", "下个", "下月", "下下", "明", "后", "等", "再", "月底", "年底", "寒假", "暑假", "假期", "学期",
            "期间", "元旦", "春节", "国庆",
        ],
    ),
    // Besides an end said in so many words (`ends`), and so many times: some time it may be all through.
    ("until", &["这个月", "这月", "本月", "今年", "学期", "假", "期间", "整个"]),
    (
        "lunar",
        &[
            "农历",
            "阴历",
            "旧历",
            "腊",
            "正月",
            "冬月",
            "闰",
            "除夕",
            "春节",
            "元宵",
            "二月二",
            "龙抬头",
            "三月三",
            "端午",
            "七夕",
            "中元",
            "中秋",
            "重阳",
            "小年",
            "大年",
            "年三十",
            "过年",
        ],
    ),
    // Besides `#家务`, and 标 but in 标题.
    ("tag", &["归类", "分类"]),
    // Of the tasks there are: where they are in their folder, one to be several, and how folders look.
    ("order", &["排", "列表", "前面", "后面", "最前", "置顶", "靠前", "靠后", "往前", "往后", "顺序调", "顺序改", "整顺序"]),
    ("split", &["拆", "分成", "分解", "分几"]),
    ("style", &["颜色", "图标", "外观", "样式", "色", "#"]),
];

/// What parts a text into clauses.
const CLAUSE_ENDS: [char; 8] = ['，', '。', '；', '！', '？', '\n', ',', ';'];

/// Words that ask to be reminded.
const REMINDERS: [&str; 4] = ["提醒", "闹钟", "叫我", "喊我"];

/// Characters of these words as written in traditional Chinese, which they aren't found in.
const TRADITIONAL: &str = "點時後內過個週號節農曆閏禮輪標籤記鬧鐘開複";

/// What a text says, of `WORDS`; beyond doubt, whether it names a day (`a day`) and an hour (`an hour`), says how often (`each time`)
/// and till when (`an end`), to be reminded (`a reminder`), of what is at the time it says (`then`) or on the day before that (`the day
/// before`), and of nothing but a program how often it is done (`by itself`); and whether there are tasks beside it (`open`), some of them due some days after others (`due_after`), other `folders` to put its tasks in, and whether it was
/// written in none of them (`root`).
pub struct Says {
    said: HashSet<&'static str>,
    /// The text, in lowercase, with what the user wrote of how it is to be read; none a machine can't read.
    text: Option<String>,
    /// The day it was written, and the time.
    today: Option<Date>,
    now: Option<Time>,
    /// The near days it names, with their dates.
    days: Vec<(String, Date)>,
    /// The tags in it, `#宝宝`, as quick add takes them.
    tags: Vec<Tag>,
    /// What is to be in the tasks to the letter: links, commands, file names, long numbers.
    exact: Vec<String>,
    /// The words it has in letters beside Chinese, names for the most part, in lowercase: to be in the tasks too.
    names: Vec<String>,
    /// What was picked in the calendar, where it was written there.
    picked: Option<Picked>,
    /// The username of who wrote it, in a folder shared with others.
    me: Option<String>,
}

/// A day picked in the calendar, and what hour or hours of it.
struct Picked {
    day: Date,
    /// `13:00`, or `14:00-15:30` when dragged over.
    clock: Option<String>,
}

impl Says {
    /// Of what a model is to be given: the user's text or request with their notes, and with the tasks it is to go over the wording
    /// of. All there may be of a picture, and of a text that isn't in Chinese for the most part.
    pub fn of(input: &Value) -> Self {
        let asked = [&input["text"], &input["request"]].into_iter().filter_map(Value::as_str).collect::<Vec<_>>().join("\n");
        let list = |of: &str| input[of].as_array().into_iter().flatten();
        let reworded = !input["request"].is_null() && ["标题", "描述", "整理", "清楚", "书面", "规范"].iter().any(|w| asked.contains(w));
        let tasks = list("open_tasks").chain(list("subfolder_tasks")).filter(|_| reworded);
        let more = list("notes").map(|n| &n["text"]).chain(tasks.flat_map(|t| [&t["title"], &t["description"]]));
        let text = std::iter::once(asked.as_str()).chain(more.filter_map(Value::as_str)).collect::<Vec<_>>().join("\n").to_lowercase();
        let pictured = list("attachments").any(|a| a["image"] == true) || list("pictures").next().is_some();
        let mut written = input["local_time"].as_str().unwrap_or_default().split_whitespace().map(str::to_owned);
        let today = written.next().and_then(|day| Date::try_from(day).ok());
        let now = written.next().and_then(|time| Time::try_from(time).ok());
        let me = list("people").find(|p| p["me"] == true).and_then(|p| p["username"].as_str()).map(str::to_owned);
        let picked = input["day"].as_str().map(Picked::of);
        let mut says = Self { tags: take_tags(&asked).1, exact: exact(&asked), picked, me, ..Self::any() };
        if !pictured && in_chinese(&text) {
            let end = ends(&text);
            let numbers = [
                ("time", text.contains(|c: char| c.is_ascii_digit())),
                ("day", dotted(&text) || from_now(&text)),
                ("clock", numbered(&text)),
                ("lunar", pair(&text, |a, b| a == '初' && digit(b))),
                ("repeat", weekdays(&text)),
                ("from", pair(&text, |a, b| digit(a) && b == '月')),
                ("tag", pair(&text, |a, b| "#＃".contains(a) && !b.is_ascii_digit() || a == '标' && b != '题')),
                ("until", end || pair(&text, |a, b| digit(a) && !"一1".contains(a) && "次节遍回场堂".contains(b))),
                ("an end", end),
                ("a day", named_day(&asked)),
                ("each time", pair(&asked, |a, b| a == '每' && (digit(b) || "天日周星礼月年季个晚早隔".contains(b)))),
                ("a reminder", REMINDERS.iter().any(|w| said_plainly(&asked, w))),
                ("then", reminded_then(&asked)),
                ("the day before", reminded_the_day_before(&asked)),
                ("by itself", by_itself(&asked)),
                ("an hour", hours(&asked) > 0),
            ];
            let worded = WORDS.iter().map(|(what, words)| (*what, words.iter().any(|w| text.contains(w))));
            says.said = worded.chain(numbers).filter(|(_, is)| *is).map(|(what, _)| what).collect();
            if says.has("day") || says.has("clock") {
                says.said.insert("time");
            }
            says.names = names(&asked.to_lowercase());
            says.text = Some(text);
        }
        let given = [
            ("open", list("open_tasks").next().is_some()),
            ("folders", input["folders"].is_array()),
            ("root", input["folder"] == "/"),
            ("due_after", list("open_tasks").chain(list("subfolder_tasks")).any(|t| !t["due_after"].is_null())),
        ];
        says.said.extend(given.into_iter().filter(|(_, is)| *is).map(|(what, _)| what));
        if !pictured && let Some(today) = &today {
            says.days = days_named(&asked.to_lowercase(), today);
        }
        Self { today, now, ..says }
    }

    /// All there may be to say.
    pub fn any() -> Self {
        let said = WORDS.iter().map(|(what, _)| *what).collect();
        Self { said, text: None, today: None, now: None, days: vec![], tags: vec![], exact: vec![], names: vec![], picked: None, me: None }
    }

    /// Whether a machine reads it: what words it has none of, it doesn't say.
    pub fn reads(&self) -> bool {
        self.text.is_some()
    }

    /// Whether it may say when what is done again and again begins: today, where it doesn't.
    pub fn begins(&self) -> bool {
        self.has("from")
    }

    fn has(&self, what: &str) -> bool {
        self.said.contains(what)
    }

    /// `system` as it calls for: of the lines that begin with marks, those after `@repeat ` only where it says something of the
    /// kind, those after `@!repeat ` only where it doesn't.
    pub fn fit(&self, system: &str) -> String {
        let fits = |mut line: &'_ str| {
            while let Some((mark, rest)) = line.strip_prefix('@').and_then(|l| l.split_once(' ')) {
                let (what, wanted) = mark.strip_prefix('!').map_or((mark, true), |what| (what, false));
                if self.has(what) != wanted {
                    return None;
                }
                line = rest;
            }
            Some(line.to_owned())
        };
        system.lines().filter_map(fits).collect::<Vec<_>>().join("\n")
    }
}

/// The ways of saying a day near `today` with their dates, in rows: `今天` to `大后天`; `周一` to `周日`, the nearest from today on;
/// those of the week after, `下周一`, and of the one after that, `下下周一`.
pub(super) fn near_days(today: &Date) -> [Vec<(String, Date)>; 4] {
    let row = |of: &str, first: u32| {
        (first..first + 7).map(|n| today.plus(n)).map(|day| (format!("{of}周{}", WEEKDAYS[day.weekday() as usize]), day)).collect()
    };
    let monday = 7 - today.weekday();
    let near = ["今天", "明天", "后天", "大后天"].into_iter().zip(0..).map(|(said, n)| (said.to_owned(), today.plus(n)));
    [near.collect(), row("", 0), row("下", monday), row("下下", monday + 7)]
}

/// The near days `text`, in lowercase, names in Chinese or English, but for today, spoken of for all sorts of reasons, those of
/// every week or of one gone, and from which to which.
fn days_named(text: &str, today: &Date) -> Vec<(String, Date)> {
    // From one to another: 改到周三 is of the one.
    let range = |part: &str| pair(part, |a, b| (digit(a) || "日天号".contains(a)) && "到至-~—".contains(b));
    let once = |part: &&str| !part.contains(['每', '逢', '隔']) && !range(part) && !weekdays(part);
    let mut text = text.split(CLAUSE_ENDS).filter(once).collect::<Vec<_>>().join("，");
    let usual = [
        // 看一下周五的纪要 is of this Friday, 看一下下周五的 of the next.
        ("一下", " "),
        ("星期", "周"),
        ("礼拜", "周"),
        ("下个周", "下周"),
        ("这个周", "这周"),
        ("上个周", "上周"),
        ("周的周", "周"),
        ("周周", "周"),
        ("周天", "周日"),
        ("明晚", "明天"),
        ("明早", "明天"),
    ];
    for (said, usual) in usual {
        text = text.replace(said, usual);
    }
    const ENGLISH: [&str; 7] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
    let nearest = |(said, n): (&str, u32)| (said.to_owned(), today.plus((7 + n - today.weekday()) % 7));
    let english = ENGLISH.into_iter().zip(0..).map(nearest).chain([("tomorrow".to_owned(), today.plus(1))]);
    let mut days: Vec<_> = near_days(today).into_iter().flatten().chain(english).filter(|(_, day)| day != today).collect();
    // 下周三 before the 周三 in it.
    days.sort_by_key(|(said, _)| Reverse(said.len()));
    let sunday = today.plus(6 - today.weekday());
    days.retain(|(said, day)| {
        let named = text.match_indices(said.as_str()).any(|(i, _)| {
            let before = text[..i].trim_end();
            // Of a week or a month told first, as in 两周后的周五. And which “next Friday” is, not all agree on.
            let another =
                ["上", "个", "前", "后", "的", "月", "那", "再", "every", "each", "last", "next"].iter().any(|w| before.ends_with(w));
            !another && (*day <= sunday || !before.ends_with(['这', '本']))
        });
        text = text.replace(said.as_str(), " ");
        named
    });
    days
}

fn is_han(c: char) -> bool {
    ('\u{4e00}'..='\u{9fff}').contains(&c)
}

/// Whether `text` is in simplified Chinese, the words of which `WORDS` has, with at most a few in English among it.
fn in_chinese(text: &str) -> bool {
    let words = text.split(|c: char| !c.is_ascii_alphabetic()).filter(|w| !w.is_empty()).count();
    let other = |c: char| !c.is_ascii() && c.is_alphabetic() && !is_han(c);
    text.chars().filter(|c| is_han(*c)).count() >= words && !text.contains(|c| other(c) || TRADITIONAL.contains(c))
}

/// Whether `c` is a digit, in Chinese too.
fn digit(c: char) -> bool {
    c.is_ascii_digit() || "零〇一二两三四五六七八九十".contains(c)
}

/// How often two characters next to each other in `text`, its spaces left out, are as `is` has them.
fn pairs(text: &str, is: impl Fn(char, char) -> bool) -> usize {
    text.chars().filter(|c| !c.is_whitespace()).collect::<Vec<_>>().windows(2).filter(|w| is(w[0], w[1])).count()
}

fn pair(text: &str, is: impl Fn(char, char) -> bool) -> bool {
    pairs(text, is) > 0
}

/// How many times of the day `text` says beyond doubt: `三点`, `18:40`.
fn hours(text: &str) -> usize {
    pairs(text, |a, b| digit(a) && "点:：".contains(b))
}

/// Whether `text` asks to be reminded at the only time it says, `三点提醒我开会`, or not when, `三点开会，到时候提醒我`: at that time.
fn reminded_then(text: &str) -> bool {
    let of_another = |clause: &str| {
        let clause = ["到时候", "到时", "到点"].iter().fold(clause.to_owned(), |c, w| c.replace(w, ""));
        clause.contains(|c| "早晚午夜晨天日周月号前后".contains(c))
    };
    let then = |clause: &str| {
        let asked = REMINDERS.iter().filter_map(|w| clause.find(w)).min();
        asked.is_some_and(|at| hours(&clause[..at]) > 0 || from_now(&clause[..at]) || !of_another(clause))
    };
    hours(text) + usize::from(from_now(text)) == 1 && !text.contains('前') && text.split(CLAUSE_ENDS).any(then)
}

/// What `then` goes on with once it has said when: `提醒我` of `晚上八点提醒我`.
fn after_when(then: &str) -> &str {
    then.trim_start_matches(|c: char| c.is_whitespace() || digit(c) || "个天周月年日星期礼拜早晚上下中午夜半凌晨点分时:：再就".contains(c))
}

/// Whether `text` asks to be reminded the day before: `前一天晚上八点提醒我`.
fn reminded_the_day_before(text: &str) -> bool {
    let asks = |then: &str| REMINDERS.iter().any(|w| after_when(then).starts_with(w));
    ["前一天", "前一晚", "头天"].iter().any(|day| text.split(day).skip(1).any(asks))
}

/// Whether all `text` says is done every so often is to go on by itself, once it is made to: `写个脚本每周自动备份`; not where one does
/// something with it each time, `每天自动备份完看一下结果`.
fn by_itself(text: &str) -> bool {
    const MADE: [&str; 7] = ["脚本", "程序", "定时任务", "自动化", "快捷指令", "机器人", "流水线"];
    const ONES_OWN: [&str; 15] = ["提醒", "通知", "叫", "喊", "推送", "弹", "响", "前", "后", "完", "时", "再", "就", "要", "的"];
    let alone = |then: &str| after_when(then).strip_prefix("自动").is_some_and(|rest| !ONES_OWN.iter().any(|w| rest.contains(w)));
    let other = ["天天", "工作日", "上班日", "隔", "定期"].iter().any(|w| text.contains(w));
    text.contains('每') && !other && MADE.iter().any(|w| text.contains(w)) && text.split('每').skip(1).all(alone)
}

/// Whether `text` says till when, or for how long, something goes on: `到 12 月 20 号`, `坚持 21 天`, `考试前每天`, `这个月，天天`.
fn ends(text: &str) -> bool {
    const WORDS: [&str; 16] =
        ["为止", "直到", "截止", "截至", "月底", "年底", "月末", "年末", "期末", "前都", "坚持", "连续", "持续", "为期", "一共", "结束"];
    let run: String = text.chars().filter(|c| !c.is_whitespace() && !"，,、".contains(*c)).collect();
    let through = |each: &str| run.match_indices(each).any(|(i, _)| run[..i].ends_with(['前', '内', '月', '周', '年', '期', '假', '间']));
    let to = pair(text, |a, b| {
        "到至".contains(a) && (digit(b) || "月年下明后这那星礼学考高中毕放开国春元寒暑过除端".contains(b))
            || "共满够".contains(a) && digit(b)
    });
    to || lasts(text) || text.contains('止') || WORDS.iter().any(|w| text.contains(w)) || ["每", "天天"].into_iter().any(through)
}

/// Whether `text`, in lowercase, may have a time of the day in numbers: `三点`, `18:40`, `8.30`, `1830`, `早八`, `3pm`.
fn numbered(text: &str) -> bool {
    dotted(text)
        || text.split(|c: char| !c.is_ascii_digit()).any(|run| run.len() == 4)
        || pair(text, |a, b| digit(a) && "点时:：".contains(b) || "早晚".contains(a) && digit(b) || a.is_ascii_digit() && "aph".contains(b))
}

/// Whether `text` has `word` but for where it says not: `不用提醒`, `别叫我`.
fn said_plainly(text: &str, word: &str) -> bool {
    text.match_indices(word).any(|(i, _)| {
        let before = text[..i].trim_end();
        !["不", "不用", "不要", "不必", "不需要", "无需", "无须", "别"].iter().any(|w| before.ends_with(w))
    })
}

/// Whether `text` says how long from now, which has a day of its own: `两小时后`, `一小时半以后`, `过 20 分钟`.
fn from_now(text: &str) -> bool {
    let later = |rest: &str| ["后", "之后", "以后"].iter().any(|w| rest.trim_start_matches([' ', '半']).starts_with(w));
    let past = |before: &str| {
        let before = before.trim_end_matches(|c: char| c == ' ' || "半个几".contains(c) || digit(c));
        before.ends_with(['过', '等']) && !before.ends_with("超过")
    };
    let told = |unit: &str| text.match_indices(unit).any(|(i, _)| later(&text[i + unit.len()..]) || past(&text[..i]));
    ["小时", "钟头", "分钟", "刻钟", "秒"].into_iter().any(told)
}

/// Whether `text` says for how long: `做 30 天`, `两星期`, `半个月`; not how often, `每 3 天`, `两周一次`, when, `三天后`, `周一周三`,
/// `最后一个周五`, `2026 年`, or of a shift, `做 14 天休 14 天`.
fn lasts(text: &str) -> bool {
    let c: Vec<char> = text.chars().filter(|c| !c.is_whitespace()).collect();
    let counts = |c: char| digit(c) || "半几百千俩".contains(c);
    let begins = |i: &usize| counts(c[*i]) && (*i == 0 || !counts(c[i - 1]));
    (0..c.len()).filter(begins).any(|from| {
        let to = from + c[from..].iter().take_while(|c| counts(**c)).count();
        let (number, rest) = (String::from_iter(&c[from..to]), String::from_iter(c[to..].iter().take(5)));
        let after = ["天", "周", "年", "个月", "个周", "个", ""].iter().find_map(|unit| {
            let rest = rest.strip_prefix(unit)?;
            if unit.ends_with(['天', '周', '年', '月']) {
                Some(rest)
            } else {
                ["星期", "礼拜", "季度", "学期"].iter().find_map(|w| rest.strip_prefix(w))
            }
        });
        let of_another = from > 0 && "每隔第周期拜休".contains(c[from - 1]);
        let day = rest.starts_with('天') && ["一", "1", "半"].contains(&number.as_str());
        let year = rest.starts_with('年') && number.chars().count() > 3;
        let goes_on = |a: &str| {
            !a.starts_with(|c| "后之以前休一二三四五六七八九十两日末".contains(c)) && (a.starts_with("天天") || !a.starts_with('天'))
        };
        after.is_some_and(goes_on) && !of_another && !day && !year
    })
}

/// Whether `text` has a day in numbers: `12.8`, `12/8`, `2026-12-08`.
fn dotted(text: &str) -> bool {
    let c: Vec<char> = text.chars().collect();
    c.windows(3).any(|w| w[0].is_ascii_digit() && "./-".contains(w[1]) && w[2].is_ascii_digit())
}

/// The parts of `text` that mean nothing unless kept to the letter: links; and beside Chinese, other runs of ASCII with more than
/// letters in them, but for dates and times, and numbers too long for those.
pub fn exact(text: &str) -> Vec<String> {
    let beside_chinese = in_chinese(&text.to_lowercase());
    let runs = text.split(|c: char| !c.is_ascii_graphic()).map(|r| r.trim_matches(|c| "()[]{}<>\"'`,;:!?.".contains(c)));
    let kept = |r: &&str| {
        let letters = r.contains(|c: char| c.is_ascii_alphabetic());
        let coded = r.len() >= 6 && letters && !r.starts_with(|c: char| c.is_ascii_digit() || "#@".contains(c));
        r.contains("://")
            || beside_chinese
                && (coded && r.contains(|c: char| !c.is_ascii_alphabetic())
                    || !letters && r.chars().filter(char::is_ascii_digit).count() > 8)
    };
    runs.filter(kept).map(str::to_owned).collect()
}

/// The words of `text`, in lowercase, in letters alone: not those that tell when, or nothing.
fn names(text: &str) -> Vec<String> {
    const OTHER: [&str; 12] = ["am", "pm", "ddl", "deadline", "asap", "todo", "ok", "hi", "hey", "btw", "emm", "emmm"];
    let words = text.split(|c: char| !c.is_ascii_alphabetic()).filter(|w| w.len() > 1 && !OTHER.contains(w));
    words.map(str::to_owned).collect()
}

/// Whether `text` names a day, or about which: `周三`, `明天`, `今晚`, `15 号`, `3 月 5 日`, `11 月底`, `正月十五`.
fn named_day(text: &str) -> bool {
    pair(text, |a, b| {
        "周期拜".contains(a) && "一二三四五六日天末".contains(b)
            || "今明后".contains(a) && "天晚早日".contains(b)
            || digit(a) && "号日月".contains(b)
            || "月年".contains(a) && "底初末".contains(b)
            || "正冬腊".contains(a) && b == '月'
    })
}

/// Whether `text` has several days of the week together: `周一三五`, `周一到周五`.
fn weekdays(text: &str) -> bool {
    let day = |c: char| "一二三四五六日天".contains(c);
    let c: Vec<char> = text.chars().filter(|c| !c.is_whitespace()).collect();
    c.windows(2).any(|w| day(w[0]) && day(w[1]))
        || c.windows(3).any(|w| day(w[0]) && "到至、和-~".contains(w[1]) && "周星礼".contains(w[2]))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn says(text: &str) -> Says {
        Says::of(&json!({ "text": text, "local_time": "2026-11-04 16:30 星期三" }))
    }

    #[test]
    fn a_text_says_what_its_words_are_for() {
        for (what, said, not) in [
            (
                "clock",
                &[
                    "明天下午三点开会",
                    "交论文 1.17 23:59",
                    "18 点前",
                    "早八的课",
                    "12 ：30",
                    "中午吃药",
                    "8.30 出发",
                    "1830 集合",
                    "3pm 开会",
                    "两小时后关火",
                    "一个钟头后关火",
                ][..],
                &["每月最后一个周五下午开部门月会", "下班前交日报", "周六晚上聚餐", "交 3 份材料"][..],
            ),
            (
                "day",
                &["周五前交", "三天后", "12/8 开会", "今晚八点", "两小时后关火", "20 分钟以后收衣服"],
                &["下午两点去修眼镜", "下班前交报告", "组会", "开两小时的会"],
            ),
            ("time", &["尽快交", "下班前交报告", "三点开会", "先热身再跑步", "交 3 份材料"], &["牙医", "整理报销单和发票", "买打印纸"]),
            ("start", &["下周一起才能报名", "等开营再说"], &["周六买菜", "周五前交报告"]),
            ("remind", &["周三交报告，前一天提醒我", "记得带伞"], &["周三交报告"]),
            ("repeat", &["每周五交周报", "周一三五健身", "周一到周五打卡", "做二休二", "工作日写日报"], &["周五交周报", "平时少吃甜的"]),
            ("hours", &["药每 8 个小时吃一次", "隔 90 分钟走走"], &["每天背单词"]),
            (
                "until",
                &[
                    "每天背单词，到 12 月 20 号",
                    "考试前每天背单词",
                    "每天跑步，坚持 21 天",
                    "每天背单词，做 30 天",
                    "每天遛狗，两个月",
                    "这学期的每个周三上课",
                    "每周三上课，上 8 节",
                ],
                &["每周五交周报", "每天把日报发到群里", "三天后开始每天跑步", "2026 年 12 月 3 日起每天打卡"],
            ),
            (
                "an end",
                &["每天背单词，到 12 月 20 号", "每天背单词，做 30 天", "这个月，每天跑步"],
                &["这学期的周三上课", "每 3 天浇一次花", "两周一次大扫除", "三天后开始每天跑步", "一天三次，每次一片"],
            ),
            ("lunar", &["除夕吃年夜饭", "初一上香", "二月二剪头发"], &["写初稿", "年初体检"]),
            ("done", &["昨天开了组会", "论文交了"], &["周六买菜"]),
            ("after", &["拿到发票后 30 天内报销", "签完合同三天付款"], &["周五交报告"]),
            ("ending", &["下午 2 点到 4 点考试，结束前 10 分钟提醒我"], &["下午 3 点开会，提前 10 分钟提醒我"]),
            ("tag", &["买菜 #家务", "标成紧急"], &["买菜", "修复 issue #42 的白屏", "把标题改清楚"]),
            ("order", &["把上线排到最前面", "把列表顺序调成：洗车、买菜"], &["按这个顺序做：先买材料，再刷墙"]),
            ("style", &["这个文件夹换成橙色"], &["买菜"]),
            ("from", &["明天起每天跑步", "从下周开始每周三开会", "12 月 1 号每天打卡"], &["每个工作日交日报", "每个休息日跑步，放假也算"]),
        ] {
            for text in said {
                assert!(says(text).has(what), "{what}: {text}");
            }
            for text in not {
                assert!(!says(text).has(what), "{what}: {text}");
            }
        }
        // What the words aren't of may say anything.
        for text in ["Meet Bob at 3 tomorrow", "把會議改到三點", "明日の会議の準備をする"] {
            assert!(says(text).has("clock") && says(text).has("repeat"), "{text}");
        }
        assert!(!says("把 CI 修好：先升 Node，再跑 pnpm install").has("repeat"));
        assert!(Says::of(&json!({ "text": "看图", "attachments": [{ "image": true }] })).has("clock"));
        // The user's notes count as what they write.
        assert!(Says::of(&json!({ "text": "交周报", "notes": [{ "text": "没说几点的都定在 18:00" }] })).has("clock"));
    }

    #[test]
    fn a_prompt_has_the_parts_a_text_calls_for() {
        let system = "整理：\n@!repeat 只写一次\n@repeat - repeat：\n@open - open_tasks\n@repeat @open - 都有\n完";
        assert_eq!(says("交周报").fit(system), "整理：\n只写一次\n完");
        assert_eq!(says("每周五交周报").fit(system), "整理：\n- repeat：\n完");
        let beside = |text: &str| Says::of(&json!({ "text": text, "open_tasks": [{ "number": 1 }] })).fit(system);
        assert_eq!(beside("交周报"), "整理：\n只写一次\n- open_tasks\n完");
        assert_eq!(beside("每周五交周报"), "整理：\n- repeat：\n- open_tasks\n- 都有\n完");
    }

    #[test]
    fn the_near_days_a_text_names_have_their_dates() {
        let named = |text: &str| says(text).days.iter().map(|(_, day)| day.as_str().to_owned()).collect::<Vec<_>>();
        assert_eq!(named("周五前交报告"), ["2026-11-06"]);
        assert_eq!(named("下周三，不对，是下下周三之前"), ["2026-11-18", "2026-11-11"]);
        assert_eq!(named("下个星期天和后天"), ["2026-11-15", "2026-11-06"]);
        assert_eq!(named("明晚聚餐，这周日大扫除"), ["2026-11-05", "2026-11-08"]);
        assert_eq!(named("组会改到周五"), ["2026-11-06"]);
        assert_eq!(named("看一下周五的会议纪要"), ["2026-11-06"]);
        assert_eq!(named("看一下下周五的安排"), ["2026-11-13"]);
        assert_eq!(named("两周后的周五交报告，月底的周三开会"), Vec::<String>::new());
        assert_eq!(named("Get the budget approved by Friday, sync next Monday"), ["2026-11-06"]);
        // Of every week, of one gone, or today: not a day to be found among the tasks'.
        assert_eq!(named("每周五、周日交周报，今天定了上周三的事，这周一没做完，最后一个周五开会，周一到周五打卡"), Vec::<String>::new());
    }
}
