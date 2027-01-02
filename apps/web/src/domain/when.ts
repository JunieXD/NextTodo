// A due written in a title, as “明天下午 3 点” or “fri 3pm”, or a span, as “周五 14:00–15:30”
// (docs/design/dates.md#写在标题里的时间).

import type { Repeat } from "../api/types/Repeat";
import type { WeekStart } from "../api/types/WeekStart";
import { type Now, before } from "./board";
import { timeAt as clockAt, day, isoDate, isoTime, minutesOf } from "./dates";
import { WEEKEND, WORKDAYS, firstNth, firstPicked, minutesApart, momentAfter, nextDue } from "./repeat";
import type { Span } from "./text";

/** A due written in a text, and the day and time it means; written as a span, the time it `starts` at that day; and
 * written as 每周五 or every day, how it repeats, from the first time still to come. */
export interface Written extends Span {
  date: string;
  time?: string;
  starts?: string;
  repeat?: Repeat;
  /** Written as 明天, 明早, 明晚 or tomorrow. */
  tomorrow?: true;
}

/** Of a day; `night` goes on past midnight, as does the `dead` of it, later, and `small` are the hours after it. */
type Period = "small" | "am" | "noon" | "pm" | "night" | "dead";

const PERIODS: Record<string, Period> = {
  凌晨: "small",
  一大早: "am", 大清早: "am", 大早上: "am", 清早: "am", 清晨: "am", 早上: "am", 上午: "am",
  正午: "noon", 中午: "noon", 午后: "pm", 下午: "pm", 傍晚: "pm",
  今夜: "night", 夜晚: "night", 晚上: "night", 夜间: "dead", 夜里: "dead", 深夜: "dead", 半夜: "dead", 午夜: "dead",
};
/** From which hour on those of a night are before midnight: up to it, after. */
const NIGHTS: Partial<Record<Period, number>> = { night: 5, dead: 7 };
/** In short, only before the time itself: 早8点, 周五晚8点. */
const SHORT_PERIODS: Record<string, Period> = { 早: "am", 晚: "night" };
const ZH_DAYS: Record<string, [number, Period?]> = {
  今天: [0], 明天: [1], 后天: [2], 大后天: [3],
  今早: [0, "am"], 今晚: [0, "night"], 明早: [1, "am"], 明晚: [1, "night"],
  今早上: [0, "am"], 今晚上: [0, "night"], 明早上: [1, "am"], 明晚上: [1, "night"],
};
const EN_WEEK: Record<string, number> = {
  sunday: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tues: 2,
  tue: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thurs: 4,
  thur: 4,
  thu: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
};

const EN_WEEK_NAMES = `${Object.keys(EN_WEEK).join("|")}|sat|sun`;

// A number of up to two digits in Chinese: 三, 两, 十五, 二十, 零五; and those written as two digits are.
const ZH_NUM = "[二三四五]?十[一二三四五六七八九]?|零?[一二三四五六七八九]|两|零";
const ZH_TWO = "[二三四五]?十[一二三四五六七八九]?|零[一二三四五六七八九]";
const ZH_DAY_NUM = "[二三]?十[一二三四五六七八九]?|[一二三四五六七八九]";
const ZH_DIGIT = /[零〇一二两三四五六七八九十百千万]/;
const ZH_DAY = new RegExp(`(?:${Object.keys(ZH_DAYS).sort((a, b) => b.length - a.length).join("|")})`, "y");
// Before it, that it is none: 如今天气.
const NO_DAY = /[如现当古迄]/;
// 下周五, and 下周周五 and 下周的周五.
const ZH_WEEK = /(?:(下|这|本)个?(?:(?:周|星期|礼拜)\s*(?:的\s*)?(?=周|星期|礼拜))?)?(?:周|星期|礼拜)([一二三四五六日天])/y;
// The other days written after one of the week: the 三五 of 周一三五, the 周日 of 周六周日; and after 周六, the 日 of 周六日 but not of
// 周六日程.
const MORE_WEEK = /(?:[、/]?[一二三四五六日]){2,}|[、/][一二三四五六日](?![点分刻天\d])|(?:(?:周|星期|礼拜)[一二三四五六日天])+/y;
const AND_SUNDAY = /日(?![程常报记本语用子])/y;
// Before a time, or the part of the day it is in: what else a number is a day by, as in 12月31晚上8点.
const TIMED = `(?=\\s*(?:${Object.keys(PERIODS).join("|")}|[早晚]\\s*(?:\\d|(?:${ZH_NUM})\\s*点))|\\s+\\d{1,2}\\s*[:：点])`;
const ZH_MONTH_DAY = `(\\d{1,2}|十[一二]?|[一二三四五六七八九])\\s*月\\s*(\\d{1,2}(?=\\s*[日号]|${TIMED})|(?:${ZH_DAY_NUM})(?=\\s*[日号]))(?:\\s*[日号])?`;
// Not 3 号楼, 2 号线, 五号电池 and the like.
const NUMBERED = "号(?![楼线店门院馆厅房室位床台车机码字球窗口电])";
// After a date in digits: 12/25号, 2026-12-25日, but not the 日 of 12/25日语课.
const SIGN = `(?:${NUMBERED}|日(?![程常报记本语用子元]))`;
const FULL_DATE = new RegExp(`(\\d{4}|[今明去前])\\s*年\\s*${ZH_MONTH_DAY}|(20\\d\\d)([-/.])(\\d{1,2})\\5(\\d{1,2})(?!\\d)${SIGN}?`, "y");
const YEARS: Record<string, number> = { 今: 0, 明: 1, 去: -1, 前: -2 };
// 12/25, and with a dot only 12.25号, for 12.25 may be a time or an amount.
const MONTH_DAY = new RegExp(`${ZH_MONTH_DAY}|(\\d{1,2})(?:/|\\.(?=\\d{1,2}${SIGN}))(\\d{1,2})(?:${SIGN}|(?![\\d/]))`, "y");
const OF_MONTH = new RegExp(`(本|这个?|下个?)月\\s*(\\d{1,2}|${ZH_DAY_NUM})\\s*[日号]`, "y");
const DAY_OF = new RegExp(`(\\d{1,2}|${ZH_DAY_NUM})\\s*(?:${NUMBERED}|(日))`, "y");
// The day of the week beside a date, which says no more: 12月25日（周五）, Jan 19 (Tue), Jan 19, Tue.
const WEEK_NOTE = new RegExp(
  `\\s*(?:[（(]\\s*(?:(?:周|星期|礼拜)?([一二三四五六日天])|(${EN_WEEK_NAMES}))\\.?\\s*[)）]|(?:[,，]\\s*)?(?:周|星期|礼拜)([一二三四五六日天])|,\\s*(${Object.keys(EN_WEEK).join("|")})(?![a-z]))`,
  "iy",
);
// Between a day of the week and the date it is, and after it: 周五（12月25日）, Fri, Jan 19.
const DATE_NOTE = /\s*[（(,，]?\s*/y;
const OPEN = /\s*[（(]\s*/y;
const NOTE_END = /\s*[)）]/y;
// The same in short, 周五 12.25, 明天（12/9）, which may be a time or a part of something too; and on to another, 周五 12.25-12.27.
const SHORT_DATE = `(\\d{1,2})[./](\\d{1,2})(?![./]?\\d)${SIGN}?`;
const SHORT_NOTE = new RegExp(`\\s*(?:[（(]\\s*${SHORT_DATE}\\s*[)）]|(?:[,，]\\s*)?${SHORT_DATE}(\\s*[-–—~～到至]\\s*${SHORT_DATE})?)`, "y");
// Days that are gone, come again, go by another, by the lunar calendar or are no one day: 昨天, 上周五, 每周, 次日, 第二天, 农历八月十五,
// 下个月, 月初, 周末, 改天.
const ZH_OF_WEEK = "(?:周|星期|礼拜)(?:(?:\\s*(?:的\\s*)?(?:周|星期|礼拜))?[一二三四五六日天])?";
const LUNAR_MONTH = "闰?(?:[正冬腊]|十[一二]?|[一二三四五六七八九])月\\s*";
const LUNAR_DAY = `(?:初[一二三四五六七八九十]|廿[一二三四五六七八九]?|${ZH_DAY_NUM})`;
const ZH_OTHER = new RegExp(
  `[当那次隔][天晚日]|[前后头]一[天晚日]|头[天晚]|改天|过[几两]天|(?:[几数]|[一二两三四五六七八九]{2})\\s*(?:天|个?(?:周|星期|礼拜|月))[以之]?后|第\\s*(?:\\d{1,2}|${ZH_NUM})\\s*(?:[天晚日]|个?${ZH_OF_WEEK}后?)|每\\s*(?:\\d{1,3}|${ZH_NUM})\\s*个?(?:周|星期|礼拜)[一二三四五六日天]?|大?前[天晚]|昨[天晚日]|(?:每个?|上上?个?|下下?个?|这个?|本)?(?:周|星期|礼拜)末|(?:每个?|上上?个?|下下?个?|这个?|本)(?:${ZH_OF_WEEK}|月(?:[底末初]|\\s*(?:\\d{1,2}|${ZH_DAY_NUM})\\s*[日号])?)|月?[上中下]旬|[月年]初|月中(?!午)|(?:农历|阴历|旧历)\\s*(?:(?:\\d{1,2}月\\s*|${LUNAR_MONTH})?(?:\\d{1,2}|${LUNAR_DAY})\\s*[日号]?)?`,
  "y",
);
// Days with a name, and those that may be lunar ones; a time right after is theirs, 元旦早上9点 and 八月十五晚上8点, but by themselves
// they are more often in some thing's name, as in 元旦晚会.
const ZH_NAMED = new RegExp(
  `(?:元宵|清明|端午|七夕|中秋|重阳|国庆|圣诞|腊八)节?|元旦|春节|除夕|平安夜|跨年|小年|冬至|夏至|(?:情人|妇女|植树|劳动|青年|母亲|儿童|父亲|教师|万圣|感恩|光棍)节|双(?:十[一二]|1[12])|年?三十|大?年初[一二三四五六七八九十]|${LUNAR_MONTH}${LUNAR_DAY}(?!\\s*[日号])`,
  "y",
);
// Those with a number for one, of no other number before it.
const ZH_NUMBERED = /[五六]一|十一|618/y;
// Several days of a month, their numbers first: 25-27号, 12月25-27日; and what may be a day or not, before a time: 12-25
// 15:00, 12.25下午3点, 12.25 14.20.
const ZH_DAYS_OF = new RegExp(`(?:\\d{4}\\s*年\\s*)?(?:\\d{1,2}\\s*月\\s*)?\\d{1,2}\\s*[-–—~～到至]\\s*\\d{1,2}\\s*(?:${NUMBERED}|日)|\\d{1,2}[-.]\\d{1,2}(?=\\s*(?:${Object.keys(PERIODS).join("|")}|[早晚]\\s*\\d)|\\s+\\d{1,2}\\s*[:：点.])`, "y");
// The end of a month, 12月底 or 下个月底; of a year, 年底 or 明年年底; and the start of the next, 下月初 and
// 明年初 (这个月初 is gone, or as good as).
// Not 底薪.
const ZH_MONTH_END = /(?:(\d{1,2}|十[一二]?|[一二三四五六七八九])\s*|(本|这个?|下个?))?月(?:底(?!薪)|末|(初))/y;
const ZH_YEAR_END = /(今|明)?年年?(?:底(?!薪)|末|(初))/y;
// What makes a bare 月底 or 年底 some other one's, besides a date or a number before it: 3个月底, 每月底, 去年底;
// a full-width number too, as in １２月底, a date not read.
const OF_ANOTHER = /[\p{N}个上每去前]/u;
const EN_END = /end\s+of\s+(?:(?:the|this)\s+)?(next\s+)?(month|year)/iy;
const EN_DAY = new RegExp(`(today|tonight|tomorrow)|(?:(next|this)\\s+)?(${Object.keys(EN_WEEK).join("|")})`, "iy");
const EN_MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const NTH = "\\d{1,2}(?:st|nd|rd|th)?";
// Jan 19, January 19th, 19 Jan and 19th of January, with a year or without.
const EN_MONTH_DAY = new RegExp(`(?:(${EN_MONTH})\\.?\\s+(${NTH})|(${NTH})\\s+(?:of\\s+)?(${EN_MONTH})\\.?)(?:,?\\s+(20\\d\\d))?`, "iy");
// As ZH_OTHER, and ZH_DAYS_OF: last Friday, next week, 19-21 Jan, Black Friday.
const EN_OTHER = new RegExp(`yesterday|(?:good|black)\\s+friday|cyber\\s+monday|easter\\s+(?:sunday|monday)|(?:last|every|each)\\s+(?:${EN_WEEK_NAMES}|week(?:end)?|month|year|night)|(?:next|this)\\s+(?:week(?:end)?|month|year)|week(?:end|day)s?|${NTH}\\s*(?:[-–—]|to)\\s*${NTH}\\s+(?:of\\s+)?(?:${EN_MONTH})\\.?(?:,?\\s+20\\d\\d)?`, "iy");
const EN_NAMED = /christmas(?:\s+(?:day|eve))?|xmas|new\s+year['’]?s?(?:\s+(?:day|eve))?|thanksgiving|halloween|easter|boxing\s+day|(?:valentine|mother|father)['’]?s\s+day|labou?r\s+day/iy;
// What joins several days: 周五、周六, 今天和明天; and the last of them where it is none by itself: the 27日 of 12月25日到27日, the
// 21 of Jan 19 to 21, the Sun of Fri-Sun.
const AND = /\s*[、/和及或&]\s*|\s+(?:and|or)\s+/iy;
// And days of the week in English one after another: the wed of mon, wed and fri.
const EN_WEEK_END = new RegExp(`(?:^|[^a-z])(?:${EN_WEEK_NAMES})$`, "i");
const EN_NEXT = new RegExp(`(?:\\s*,)?\\s*(?=(?:${EN_WEEK_NAMES})(?![a-z]))`, "iy");
const ENDS_LIST = /\d{1,2}(?!\d)\s*(?:$|[\d,.;]|at\b)/iy;
const LAST_DAY = new RegExp(`(\\d{1,2})(?!\\d)(?:st|nd|rd|th)?(\\s*(?:${NUMBERED}|日))?(?:,?\\s+20\\d\\d)?|(?:sat|sun)(?![a-z])`, "iy");
const JOIN = /\s*(?:[,，]\s*)?(?:at\s+)?/iy;
// Between a time and the day it is on, in English: 3pm tomorrow, 3pm on Friday.
const ON = /\s+(?:on\s+)?/iy;
// What leads to a due in English, and goes with it: by Friday, at 3pm, due on Jan 19; and what follows one in Chinese:
// 周五前, 25号之前, but not the 前 of 周五前端评审.
const LEAD = /(?:^|\s)((?:due\s+)?(?:(?:on|by|at|before|until)\s+)?)$/i;
const ZH_BEFORE = /\s*(?:之前|以前|前(?![端台往面后途期言任辈沿缀列排夕奏线置者所方天年进去来半一二三四五六七八九十两几\d]|提(?![交醒供出前])))/y;
// And the 的 before what is then, as in 明天的例会; not that of 明天的确.
const ZH_OF = /的(?![确士话])/y;
// What joins the times a span starts and ends at: 14:00-15:00, 3点到4点, 3pm to 4pm; and the days of several.
const UNTIL = /\s*(?:[-–—~～]|到|至)\s*|\s+(?:to|through|thru|until|till)\s+/iy;
const PERIOD = new RegExp(`(${Object.keys(PERIODS).join("|")})\\s*`, "y");
// In short; not 晚一点, nor, by what is before it, 最早8点, 最晚8点前, 早晚8点 and 春晚8点.
const SHORT_PERIOD = new RegExp(`([早晚])(?=\\s*(?:\\d|(?!一\\s*点)(?:${ZH_NUM})\\s*点))\\s*`, "y");
const NO_PERIOD = /[最更越提尽趁及太很不还早大春]/;
const EN_TIME = /(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?m\.?/iy;
const ZH_TIME = new RegExp(`(\\d{1,2}|${ZH_NUM})(?:[:：](\\d{2})|\\.(\\d{2})|\\s*点(?:(钟)|\\s*(半|一刻|三刻)|\\s*(\\d{1,2}|${ZH_NUM})\\s*分|(\\d{2}|${ZH_TWO}))?)`, "y");
const QUARTERS: Record<string, number> = { 半: 30, 一刻: 15, 三刻: 45 };
// The time a span starts at in short, what says it is one only after the time it ends at: 下午3-5点, 3-5pm.
const ZH_SHORT = new RegExp(`(\\d{1,2}|${ZH_NUM})(?=\\s*(?:[-–—~～]|到|至)\\s*(?:\\d{1,2}|${ZH_NUM})\\s*点)`, "y");
const EN_SHORT = /(\d{1,2})(?:[:.](\d{2}))?(?=(?:\s*[-–—~～]\s*|\s+to\s+)(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?m(?![a-z]))/iy;
// What makes a whole hour by itself so many points: 三点建议, 3点重要意见, 四点说明; or about so many, 4点多 and 六点几. Not the words that also do
// something at that time, as in 5点提醒我 and 3点总结会.
const COUNTED =
  /\s*(?:[小新大]|重要|主要|核心|关键|具体)?(?:建议|要求|意见|问题|原因|理由|体会|心得|想法|看法|感受|感想|收获|启[示发]|区别|内容|疑[问惑]|[优缺]点|[优劣]势|不足|共识|结论|经验|教训|[好坏]处|异议|依据|诉求|特[点征]|注意事项|(?:说明|总结|补充)(?=$|[\s\p{P}]))|[多几]/uy;
// Points made, not times: 第3点, 第3-5点, 第3、4点.
const POINTS = /第\s*(?:\d{1,2}\s*(?:[-–—~～到至、,，和及]\s*)?)*$/;
// What after 14.20 makes it no time, but an amount, a mark, a version or a date: 14.20元, 21.10 公里, 15.50 kg, 13.50-15.50 元,
// 17.50/20, 14.20.1, 12.25号. A unit of one character that starts other words, as 升 does 升旗, only by itself after a blank.
const UNIT = "[块万亿米斤克吨升度倍折分节]";
const AMOUNT = new RegExp(
  `[./]\\d|[a-z]|${SIGN}|(?:\\s*[-–—~～到至]\\s*\\d+(?:\\.\\d+)?)?(?:${UNIT}|\\s*(?:元(?![旦宵])|美[元金]|公[里斤]|千[米克]|[厘毫]米|小时|分钟|版|[%％‰℃°]|(?:[kcm]?m|k?g|[kmgt]b|m?l|h|hrs?|hours?|mins?|minutes?)(?![a-z])|${UNIT}(?=$|[\\s\\p{P}的元块])))`,
  "iuy",
);
// And what before it: ¥14.20, 9.30-14.20, 3.14.20, 版本 14.20, Ubuntu 22.04.
const NO_TIME = /(?:[\p{Script=Latin}\p{N}\p{Sc}./+×*=]|\d\s*[-–—~～到至]|版本?)$/u;
// A part of a while: 3个月, 两周, 3天, 5分钟, 两个小时, 一个半小时, 半个钟头; after it the blanks before the next part.
const ZH_PART = new RegExp(
  `(?:(\\d{1,3}|${ZH_NUM})\\s*(?:(个\\s*月)|(?:个\\s*)?(周|星期|礼拜)|(天)|(分钟)|(?:个(?:\\s*(半))?\\s*)?(?:小时|钟头))|(半\\s*个\\s*月)|半(?:\\s*个)?\\s*(?:小时|钟头))\\s*`,
  "y",
);
// What ends a while from now: 后, 以后, 之后; not the 后 of 后端, 后台, 后勤, 后援, 后遗症, 后续, 后期, 后备, but that of 一周后续费,
// 两周后期末考试 and 3天后备课; nor, after a blank, that of 后天.
const ZH_LATER = /[以之]后|后(?![端台勤援遗]|续(?![费约签租保订])|期(?![末中])|备(?![考课案份货]))/y;
// Before it, that it is only up to there: 一到两周后, 3-5天后.
const UP_TO = /(?:\d|[一二两三四五六七八九十])\s*(?:个?\s*(?:月|周|星期|礼拜|天|小时|钟头)|分钟)?\s*[-–—~～到至]\s*$/;
// Between a while from now and a day in it, which is another: 两周后的周五, 三个月后的1号, in 2 weeks on Friday.
const IN_IT = /\s+on\s+|\s*(?:的\s*)?/iy;
const NTH_IN_IT = new RegExp(`\\s+on\\s+the\\s+(?:\\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|last)(?:\\s+(?:${EN_WEEK_NAMES}|day))?(?![a-z])`, "iy");
const EN_IN = /in\s+/iy;
const EN_PART = /(?:(\d{1,3})\s*(?:(months?)|(weeks?)|(days?)|(minutes?|mins?)|hours?|hrs?)|an?\s+(?:(month)|(week)|(day)|hour)|(half)\s+an\s+hour)/iy;
const EN_AND = /\s*(?:,\s*)?(?:and\s+)?/iy;
// What makes it part of a while not read, as in an hour and a half or in 1.5 hours, or one from another time than
// now, as in 2 hours before departure; not a time of the day, as in 3 days 3pm.
const EN_ON = /\s*(?:,\s*)?(?:and\s+)?(?:a\s+half\b|\d+(?:\.\d+)?\s*(?:minutes?|mins?|hours?|hrs?|days?)\b|before\b|after\b)/iy;

const ZH_WD = "[一二三四五六日天]";
const ZH_WEEKS = "个?(?:周|星期|礼拜)";
// Not how many times a week or how long, 每周三次, 每周三到五次 and 每周一小时, nor what is named after 日 or 一: 每周日报, 每周一题.
const MEASURE = "\\s*(?:[次天遍回趟节篇顿]|个(?!体)|小时|钟头|分钟|公里|千米|页(?!面)|章(?![程节]))";
const NO_WEEKDAY = `(?!(?:\\s*(?:[、,，/\\-–—~～到至或]\\s*)?(?:\\d{1,3}|[一二两三四五六七八九十]{1,3}))?${MEASURE})`;
const ZH_ON = "[二三四五六]|日(?![程常报记本语用子])|一(?![题歌书练问句讲])";
// The days a week, or of so many, is on: 每周五, 每周一、三, 每周一到周五, 每两周的周五.
const ZH_WEEKDAYS = new RegExp(`((?:天|${ZH_ON})(?:\\s*(?:[、/，,和及]\\s*)?(?:(?:周|星期|礼拜)(?:天|${ZH_ON})|${ZH_ON}))*)(?:\\s*(?:到|至|[-–—~～])\\s*(?:周|星期|礼拜)?(天|${ZH_ON}))?${NO_WEEKDAY}`, "y");
const ZH_EVERY = new RegExp(
  `每个?(?:周|星期|礼拜)末|(?:每个?)?工作日(?![志程报历])|每\\s*(?:(天|日)都?|(早|晚)上?(?![期宴])|(?:(\\d{1,3}|${ZH_NUM})\\s*)?(?:(天)|(${ZH_WEEKS})|(个?月)|(年))|(?:个|一)?季度|半年)`,
  "y",
);
// Every so many hours or minutes: 每 4 小时, 每隔 90 分钟, 每两个钟头, 每半小时, 每隔一个半小时; and what after it tells of something else,
// what it costs, how fast it goes or how many it takes, 每小时 200 元, 每小时三公里, 每小时 3 次, so many of nothing said, or a clock of 12 hours,
// 每 12 小时制; not how much of what to do then, 每 4 小时 2 片药. The number is read as one run: read by `ZH_NUM`, 十一十一… has countless readings.
const ZH_CLOCK = new RegExp(`每\\s*隔?\\s*(?:(\\d{1,3}|${ZH_NUM})\\s*)?(?:个\\s*)?(半\\s*(?:个\\s*)?)?(?:(小时|钟头)|分钟)`, "y");
const NO_CLOCK =
  /\s*(?:制|[¥￥$€£]|(?:\d+(?:\.\d+)?\s*[百千万亿]*|[零〇一二两三四五六七八九十百千万亿几多半]+)\s*(?:[港美欧日韩澳加新台]?元|[港台]币|人民币|英镑|块|圆|公里|千米|km|米|里|度|页|字|人|次|单|件|题|步|转|圈|(?![\p{L}\d.])))/iuy;
// 每天 after the days of the week it is on, each week's then with no 每 before them: 周一到周五每天, 工作日每晚, 每周六周日每天.
const ZH_DAILY = /\s*(?:[,，]\s*)?每(?:([早晚])上?(?![期宴])|[天日]都?)(?!的)/y;
const ZH_DAYS_EACH = /(?:周|星期|礼拜)(末)?/y;
// Between the day something starts repeating on and how often: 从明天开始每天, 1月1日起，每周五.
const ZH_SINCE = /\s*(开始|起)?\s*[,，]?\s*/y;
// And from which day on, said after how often: every day starting tomorrow, 每天从明天开始.
const FROM_ON = /\s*(?:[,，]\s*)?(?:(?:starting|beginning|from)\s+(?:on\s+)?|([从自])\s*)/iy;
// What it starts from when that is no day read: the 明年开始 of 每天从明年开始, not the 早上7点开始 of a time.
const FROM_OTHER = /[^\s\d点:：，,]{1,8}?(?:开始|起(?![床身来飞草名]))/y;
const SINCE_LEAD = /(?:^|\s|(?=[从自]))([从自]|(?:starting|beginning|from)\s+(?:on\s+)?)$/i;
const ZH_ON_WEEK = /\s*(?:的\s*)?(?:周|星期|礼拜)/y;
const ZH_MONTH_DAYS = new RegExp(`\\s*(?:的\\s*)?((?:\\d{1,2}|${ZH_DAY_NUM})(?:\\s*(?:[日号]\\s*)?[、/，,和及]\\s*(?:\\d{1,2}|${ZH_DAY_NUM}))*)\\s*(?:${NUMBERED}|日)(?!\\s*[-–—~～到至]\\s*\\d)`, "y");
const ZH_LAST_DAY = /\s*(?:的\s*)?(?:底|末|最后一[天日])/y;
const ZH_NTH = new RegExp(`\\s*(?:的\\s*)?(?:第([一二三四1-4])|(最后一))个?(?:周|星期|礼拜)(${ZH_WD})`, "y");
// Days one after another, joined as Monday, Wednesday and Friday is; and the last of those on from one, as in Monday to Friday.
const EN_ALSO = "(?:\\s*,\\s*(?:and\\s+)?|\\s*[/&]\\s*|\\s+and\\s+)(?:on\\s+)?";
const EN_WEEKDAYS = `((?:${EN_WEEK_NAMES})s?(?:${EN_ALSO}(?:${EN_WEEK_NAMES})s?)*)(?:(?:\\s*[-–—]\\s*|\\s+(?:to|through|thru)\\s+)(${EN_WEEK_NAMES})s?)?`;
const EN_EVERY = new RegExp(
  `every\\s+(?:(day|morning|afternoon|evening|night)|(weekday|weekend)|(?:(\\d{1,3}|other|two|three|four|five|six)\\s+)?(day|week|month|quarter|year|hour|minute|min)s?|${EN_WEEKDAYS})(?:s(?![a-z]))?`,
  "iy",
);
const EN_HALF_HOUR = /every\s+half(?:\s+an|-)?\s*hour/iy;
// So many of a unit, once: 每两周一次, which is no Monday.
const ONCE = /\s*[一1]\s*次/y;
const EN_ON_WEEKDAYS = new RegExp(`\\s+(?:on|from)\\s+${EN_WEEKDAYS}(?![a-z])`, "iy");
const EN_ON_DAYS = new RegExp(`\\s+on\\s+the\\s+(\\d{1,2}(?:st|nd|rd|th)(?:${EN_ALSO}(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th))*)`, "iy");
const EN_NUMS = ["", "", "two", "three", "four", "five", "six"];
// The same, how often last: on the 1st of every month, the last day of each month; and the first Monday of every month, every
// first Monday of the month.
const EN_DAYS_EVERY = new RegExp(`(?:on\\s+)?(?:the\\s+)?(?:(last)\\s+day|(\\d{1,2}(?:st|nd|rd|th)(?:${EN_ALSO}(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th))*)(?:\\s+day)?)\\s+(?:of\\s+)?(?:every|each)\\s+month`, "iy");
const EN_NTHS: Record<string, number> = { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, last: -1 };
const EN_NTH = `(${Object.keys(EN_NTHS).join("|")})\\s+(${EN_WEEK_NAMES})`;
const EN_NTH_EVERY = new RegExp(`(?:on\\s+)?(?:the\\s+)?${EN_NTH}\\s+(?:of\\s+)?(?:every|each)\\s+month|every\\s+${EN_NTH}\\s+of\\s+the\\s+month`, "iy");

/** Where `re` matches `text` at `i`, and where that ends. */
function at(re: RegExp, text: string, i: number): [RegExpExecArray, number] | null {
  re.lastIndex = i;
  const m = re.exec(text);
  return m && [m, re.lastIndex];
}

/** Whether `c`, beside an English word, sets it apart: none, a blank or a stop, but not the apostrophe
 * of “today's”. */
const apart = (c: string | undefined) => c === undefined || (/[\s\p{P}\p{S}]/u.test(c) && !"'’".includes(c));
/** The character before `i` in `text`, and the one at `i`: whole, should one be outside the BMP, as an
 * emoji is. */
const prevChar = (text: string, i: number) => (i >= 2 && text.codePointAt(i - 2)! > 0xffff ? text.slice(i - 2, i) : text[i - 1]);
const nextChar = (text: string, i: number) => {
  const c = text.codePointAt(i);
  return c === undefined ? undefined : String.fromCodePoint(c);
};
const pad = (n: number) => String(n).padStart(2, "0");

/** `s`, a number in digits or as ZH_NUM has it. */
function num(s: string): number {
  if (/^\d/.test(s)) return Number(s);
  if (s === "两") return 2;
  const digit = (c: string | undefined) => (c ? "零一二三四五六七八九".indexOf(c) : 0);
  const [tens, ones] = s.includes("十") ? s.split("十") : [null, s];
  return (tens === null ? 0 : tens ? digit(tens) : 1) * 10 + digit(ones.at(-1));
}
const plus = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);

/** The day of the week `wd` still to come, today the first; the following week's if `next`. */
export function weekday(today: Date, wd: number, next: boolean, weekStart: WeekStart) {
  if (!next) return plus(today, (wd - today.getDay() + 7) % 7);
  const first = weekStart === "sunday" ? 0 : 1;
  const following = plus(today, 7 - ((today.getDay() - first + 7) % 7));
  return plus(following, (wd - first + 7) % 7);
}

/** The first of `dates` there is, and is not over by `today`. */
const soonest = (today: Date, dates: [Date, number][]) => dates.find(([d, n]) => d.getDate() === n && d >= today)?.[0] ?? null;

/** A day written in a text and where it ends; none, as `date` is `null`, for one gone or that never is, or no one day, as
 * 上周五, 2月30日, 下周 and 周五到周日, the time with which is not today's either. With the part of the day it says, as 今晚
 * does, or the time, as 5分钟后 does; and its number, where it is written by it. */
interface Day {
  date: Date | null;
  to: number;
  period?: Period;
  time?: string;
  n?: number;
  today?: true;
  tomorrow?: true;
}

/** How long is written at `i` in `text`, as 3天后 or in 5 minutes: its parts added up, written from months down
 * to minutes, as 1小时30分钟后; in months, days and minutes, and where it ends. A part written after one as long or
 * shorter is a while of its own: the 2天后 of 复习1小时 2天后. */
function durationAt(text: string, i: number): { months: number; days: number; minutes: number; to: number } | null {
  const prev = prevChar(text, i);
  // Not the 十 of 九十分钟后, the 234 of 1234分钟后, the 5 of 1.5小时后, nor the 一天 of 第一天 or 第 1 天.
  if ((prev && (/[\p{N}.．]/u.test(prev) || ZH_DIGIT.test(prev))) || text[writtenTo(text, i) - 1] === "第") return null;
  // How long each part is by the unit, which goes down part by part.
  let [months, days, minutes, j, unit] = [0, 0, 0, i, Infinity];
  for (let part = at(ZH_PART, text, j); part; part = at(ZH_PART, text, j)) {
    const [, n, month, week, day, mins, half, halfMonth] = part[0];
    const each = month || halfMonth ? 43200 : week ? 10080 : day ? 1440 : mins ? 1 : 60;
    if (each >= unit) break;
    const count = n === undefined ? 0 : num(n);
    if (month) months += count;
    else if (week || day || halfMonth) days += halfMonth ? 15 : week ? count * 7 : count;
    else minutes += n === undefined ? 30 : mins ? count : count * 60 + (half ? 30 : 0);
    [j, unit] = [part[1], each];
  }
  if (j > i) {
    const later = /\s/.test(text[j - 1]) && text.startsWith("后天", j) ? null : at(ZH_LATER, text, j);
    return later && (months || days || minutes) ? { months, days, minutes, to: later[1] } : null;
  }
  // Nor the in of check-in.
  const opening = apart(prev) && prev !== "-" && at(EN_IN, text, i);
  if (!opening) return null;
  j = opening[1];
  for (let part = at(EN_PART, text, j); part; part = at(EN_PART, text, at(EN_AND, text, j)![1])) {
    const [, n, months_, weeks, days_, mins, aMonth, aWeek, aDay, half] = part[0];
    const [month, week, day] = [months_ ?? aMonth, weeks ?? aWeek, days_ ?? aDay];
    const each = month ? 43200 : week ? 10080 : day ? 1440 : mins ? 1 : 60;
    if (each >= unit) break;
    const count = n === undefined ? 1 : Number(n);
    if (month) months += count;
    else if (week || day) days += week ? count * 7 : count;
    else minutes += half ? 30 : mins ? count : count * 60;
    [j, unit] = [part[1], each];
  }
  // Nor what is part of a word, as the in a day of a day-long workshop.
  const ends = apart(nextChar(text, j)) && text[j] !== "-" && !at(EN_ON, text, j);
  return j > opening[1] && ends && (months || days || minutes) ? { months, days, minutes, to: j } : null;
}

/** The day so long from `today` at `time` as is written at `i` in `text`, and the minute when it says minutes
 * or hours, which it can only at a `time`: so long after, past a change of the clocks too. None for several, as 1天后、3天后, nor
 * with another day in it, as 两周后的周五. */
function laterAt(text: string, i: number, today: Date, time: string | undefined, weekStart: WeekStart): Day | null {
  const d = durationAt(text, i);
  if (!d) return null;
  let to = d.to;
  for (let next = at(AND, text, to); next; next = at(AND, text, to)) {
    const more = durationAt(text, next[1]);
    if (!more) break;
    to = more.to;
  }
  if (to > d.to || UP_TO.test(text.slice(Math.max(0, i - 12), i))) return { date: null, to };
  const [y, m] = [today.getFullYear(), today.getMonth() + d.months];
  const day = plus(new Date(y, m, Math.min(today.getDate(), new Date(y, m + 1, 0).getDate())), d.days);
  if (!d.minutes) {
    const nth = at(NTH_IN_IT, text, to);
    if (nth) return { date: null, to: nth[1] };
    const other = oneDayAt(text, at(IN_IT, text, to)![1], today, weekStart);
    return other ? { date: other.date?.getTime() === day.getTime() ? day : null, to: other.to } : { date: day, to };
  }
  if (time === undefined) return null;
  const then = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutesOf(time));
  const moment = new Date(then.getTime() + d.minutes * 60_000);
  return { date: moment, to: d.to, time: isoTime(moment) };
}

/** Whether a number at `i` in `text` is part of a date of another kind, as in 2025年12月底, or of a number in Chinese, as the
 * 二月 of 十二月; or 第五号. */
function inAnother(text: string, i: number) {
  const last = text[writtenTo(text, i) - 1] ?? "";
  return /[\d/年月第]/.test(last) || ZH_DIGIT.test(last);
}

/** The day of the week noted beside a day written up to `to` in `text`, where that ends, and whether in brackets. */
function weekNote(text: string, to: number) {
  const m = at(WEEK_NOTE, text, to);
  if (!m) return null;
  const [note, zhIn, enIn, zh, en = enIn] = m[0];
  const wd = en ? { ...EN_WEEK, sat: 6, sun: 0 }[en.toLowerCase()] : "日一二三四五六天".indexOf(zhIn ?? zh) % 7;
  return { wd, to: m[1], bracketed: /[（(]/.test(note) };
}

/** The `n`th that is `date`, written up to `to` in `text`, or past the day of the week noted beside it: another than it is
 * on, it is of a year gone by. */
function numbered(text: string, to: number, n: number, date: Date | null): Day {
  const note = weekNote(text, to);
  return { date: note && note.wd !== date?.getDay() ? null : date, to: note?.to ?? to, n };
}

/** The next `n`th of `month` there is, or that of `year`; not of 13月, which would be January. */
const monthDay = (today: Date, month: number, n: number, year?: number) =>
  month < 1 || month > 12 ? null : soonest(today, (year === undefined ? [today.getFullYear(), today.getFullYear() + 1] : [year]).map((of) => [new Date(of, month - 1, n), n]));

/** The date written with its month at `i` in `text`, perhaps with its year; `noted` beside a day, which is no part of it, and in
 * words, not as 3/4. */
function dateAt(text: string, i: number, today: Date, noted = false): Day | null {
  const y = today.getFullYear();
  const read = (to: number, month: number, n: number, year?: number) => numbered(text, to, n, monthDay(today, month, n, year));
  const prev = prevChar(text, i) ?? "";
  const full = !/[\w./-]/.test(prev) && at(FULL_DATE, text, i);
  if (full) {
    const [, zhYear, zhMonth, zhDay, year, , month, n] = full[0];
    if (year) return read(full[1], Number(month), Number(n), Number(year));
    return read(full[1], num(zhMonth), num(zhDay), zhYear in YEARS ? y + YEARS[zhYear] : Number(zhYear));
  }
  if (!noted && inAnother(text, i)) return null;
  const md = at(MONTH_DAY, text, i);
  if (md && (!noted || /月/.test(md[0][0]))) return read(md[1], num(md[0][1] ?? md[0][3]), num(md[0][2] ?? md[0][4]));
  const en = apart(prevChar(text, i)) && at(EN_MONTH_DAY, text, i);
  if (!en || !apart(nextChar(text, en[1]))) return null;
  const [, month, after, before, monthAfter, year] = en[0];
  // Nor the 19 of 3.19, nor the word of “5 may do”.
  if (before && (/[./:-]/.test(prev) || monthAfter === "may")) return null;
  const m = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf((month ?? monthAfter).slice(0, 3).toLowerCase()) / 3 + 1;
  return read(en[1], m, parseInt(after ?? before), year ? Number(year) : undefined);
}

/** The date noted in short in `text` beside the day written up to `to`, as in 周五 12.25, where it is one that `fits`; none where
 * it goes on to another. */
function shortNote(text: string, to: number, today: Date, fits: (date: Date) => boolean): Day | null {
  const m = at(SHORT_NOTE, text, to);
  if (!m) return null;
  const n = Number(m[0][2] ?? m[0][4]);
  const date = monthDay(today, Number(m[0][1] ?? m[0][3]), n);
  if (!date || !fits(date)) return null;
  return m[0][5] ? { date: null, to: m[1] } : numbered(text, m[1], n, date);
}

/** The date noted in `text` beside the day written up to `to`, as in 周五（12月25日）, and Fri, Jan 19; or only `bracketed`. */
function dateNote(text: string, to: number, today: Date, bracketed = false): Day | null {
  const open = at(bracketed ? OPEN : DATE_NOTE, text, to);
  const date = open && dateAt(text, open[1], today, true);
  return date && { ...date, to: at(NOTE_END, text, date.to)?.[1] ?? date.to };
}

/** Today, tomorrow or the like, `date`, written up to `to` in `text`, and past the day of the week or the date noted beside
 * it, 今天周三 or 明天（12月24日）: none where that is another, as it was written on another day. */
function nearDay(text: string, to: number, today: Date, date: Date, period?: Period): Day {
  const short = shortNote(text, to, today, (d) => d.getTime() === date.getTime());
  if (short) return { ...short, period };
  const noted = dateNote(text, to, today, true);
  if (noted) return { date: noted.date?.getTime() === date.getTime() ? date : null, to: noted.to, period };
  const week = weekNote(text, to);
  return week ? { date: week.wd === date.getDay() ? date : null, to: week.to, period } : { date, to, period };
}

/** What is no day to come, written up to `to` in `text`, and past what is noted beside it in brackets: 上周五（12月4日）. */
function noDay(text: string, to: number, today: Date): Day {
  const week = weekNote(text, to);
  return { date: null, to: dateNote(text, to, today, true)?.to ?? (week?.bracketed ? week.to : to) };
}

/** The day of the week `date`, written up to `to` in `text`, or the date noted beside it: in short, one of its next four, for
 * 周五 9.30 is a time in most of the year. */
function weekdayOr(text: string, to: number, today: Date, date: Date): Day {
  const short = shortNote(text, to, today, (d) => d.getDay() === date.getDay() && d < plus(today, 28));
  if (short) return short;
  const noted = dateNote(text, to, today);
  return noted ? { ...noted, date: noted.date?.getDay() === date.getDay() ? noted.date : null } : { date, to };
}

/** The day written at `i` in `text`, or several written together, as 周五到周日, 周一三五 and Jan 19 to 21. */
function dayAt(text: string, i: number, today: Date, weekStart: WeekStart): Day | null {
  const first = oneDayAt(text, i, today, weekStart);
  const last = first && lastTo(text, first, today, weekStart);
  return last ? { date: null, to: last } : first;
}

/** Where the last of several days ends that are written from `first` on in `text`, perhaps each with its time; none where that
 * is the only one. */
function lastTo(text: string, first: Day, today: Date, weekStart: WeekStart): number | null {
  let last = first;
  for (let next = nextDay(text, first, today, weekStart); next; next = nextDay(text, last, today, weekStart)) last = next;
  return last === first ? null : last.to;
}

/** The day joined to `first` in `text`, perhaps after its time. */
function nextDay(text: string, first: Day, today: Date, weekStart: WeekStart): Day | null {
  const time = timeAt(text, at(JOIN, text, first.to)![1], true, first.period);
  for (const to of time ? [first.to, time.to] : [first.to]) {
    const until = at(UNTIL, text, to);
    const next = until ?? at(AND, text, to) ?? (to === first.to && EN_WEEK_END.test(text.slice(Math.max(0, to - 10), to)) ? at(EN_NEXT, text, to) : null);
    if (!next) continue;
    // Jan 19 and 21 3pm, but Jan 19 and 30 people.
    const bare = until !== null || /[/&]/.test(next[0][0]) || (/[a-z]/i.test(next[0][0]) && !!at(ENDS_LIST, text, next[1]));
    const day = oneDayAt(text, next[1], today, weekStart) ?? shortDay(text, next[1], first.n, bare);
    if (day) return day;
  }
  return null;
}

/** The day written at `i` in `text` by its number alone, after the `first` of several: the 27日 of 12月25日到27日, the Sun of
 * Fri-Sun, or, `bare`, the 21 of Jan 19 to 21, not the 3 of Friday - 3 people. */
function shortDay(text: string, i: number, first: number | undefined, bare: boolean): Day | null {
  const m = timeAt(text, i, true) ? null : at(LAST_DAY, text, i);
  if (!m) return null;
  const [, n, unit] = m[0];
  if (n && !unit && !(bare && first !== undefined && Number(n) > first && apart(nextChar(text, m[1])))) return null;
  return { date: null, to: weekNote(text, m[1])?.to ?? m[1], n: n ? Number(n) : undefined };
}

function oneDayAt(text: string, i: number, today: Date, weekStart: WeekStart): Day | null {
  const [y, m] = [today.getFullYear(), today.getMonth()];
  const zh = NO_DAY.test(text[i - 1] ?? "") ? null : at(ZH_DAY, text, i);
  if (zh) {
    const [n, period] = ZH_DAYS[zh[0][0]];
    return { ...nearDay(text, zh[1], today, plus(today, n), period), ...(n === 0 && { today: true }), ...(n === 1 && { tomorrow: true }) };
  }
  const week = at(ZH_WEEK, text, i);
  if (week) {
    const more = at(MORE_WEEK, text, week[1]) ?? (week[0][2] === "六" ? at(AND_SUNDAY, text, week[1]) : null);
    if (more) return { date: null, to: more[1] };
    const wd = "日一二三四五六天".indexOf(week[0][2]) % 7;
    return weekdayOr(text, week[1], today, weekday(today, wd, week[0][1] === "下", weekStart));
  }
  const date = dateAt(text, i, today);
  if (date) return date;
  const last = text[writtenTo(text, i) - 1] ?? "";
  const inDate = inAnother(text, i);
  const end = endAt(text, i, today, inDate, inDate || OF_ANOTHER.test(last));
  if (end) return end;
  const ofMonth = !/[上下每]/.test(last) && at(OF_MONTH, text, i);
  if (ofMonth) {
    const n = num(ofMonth[0][2]);
    return numbered(text, ofMonth[1], n, soonest(today, [[new Date(y, m + (ofMonth[0][1].startsWith("下") ? 1 : 0), n), n]]));
  }
  const other = at(ZH_OTHER, text, i) ?? (!/[\w./-]/.test(prevChar(text, i) ?? "") && at(ZH_DAYS_OF, text, i));
  if (other) return noDay(text, other[1], today);
  const before = text[i - 1] ?? "";
  const named = (/[\d第]/.test(before) || ZH_DIGIT.test(before) ? null : at(ZH_NUMBERED, text, i)) ?? at(ZH_NAMED, text, i);
  if (named && leads(text, named[1], today)) return noDay(text, named[1], today);
  // Nor a size, 大一号; and 3日 is as well how long, but with a time and not as in 连续3日.
  const of = !inDate && !/[大小]/.test(last) && at(DAY_OF, text, i);
  if (of) {
    const n = num(of[0][1]);
    const day = numbered(text, of[1], n, soonest(today, [0, 1].map((more) => [new Date(y, m + more, n), n])));
    if (!of[0][2] || (!/[续近每前后]/.test(last) && timeAt(text, at(JOIN, text, day.to)![1], true))) return day;
  }
  if (!apart(prevChar(text, i))) return null;
  const en = at(EN_DAY, text, i);
  if (en && apart(nextChar(text, en[1]))) {
    const [, word, which, wd] = en[0].map((s) => s?.toLowerCase());
    if (word === "tomorrow") return { ...nearDay(text, en[1], today, plus(today, 1)), tomorrow: true };
    if (word) return nearDay(text, en[1], today, today, word === "tonight" ? "night" : undefined);
    return weekdayOr(text, en[1], today, weekday(today, EN_WEEK[wd], which === "next", weekStart));
  }
  const enOther = at(EN_OTHER, text, i);
  if (enOther && apart(nextChar(text, enOther[1]))) return noDay(text, enOther[1], today);
  const enNamed = at(EN_NAMED, text, i);
  return enNamed && apart(nextChar(text, enNamed[1])) && (/\bon\s+$/i.test(text.slice(Math.max(0, i - 4), i)) || leads(text, enNamed[1], today)) ? noDay(text, enNamed[1], today) : null;
}

/** Whether a time follows a day written up to `to` in `text`, or how often. */
const leads = (text: string, to: number, today: Date) => timesAt(text, at(JOIN, text, to)![1], true) !== null || oftenAt(text, at(ZH_SINCE, text, to)![1], isoDate(today)) !== null;

/** The end of a month or a year written at `i` in `text`, or the first day of the next, and where it ends; not
 * where it is part of a date written before, `inDate`, nor a bare 月底 or 年底 that is `another`'s. */
function endAt(text: string, i: number, today: Date, inDate: boolean, another: boolean): Day | null {
  const [y, m] = [today.getFullYear(), today.getMonth()];
  const month = at(ZH_MONTH_END, text, i);
  if (month) {
    const [, n, which, start] = month[0];
    const next = which?.startsWith("下") ?? false;
    if ((n === undefined ? which === undefined && another : inDate) || (start && !next)) return null;
    if (start) return { date: new Date(y, m + 1, 1), to: month[1] };
    if (n === undefined) return { date: new Date(y, m + (next ? 2 : 1), 0), to: month[1] };
    const of = num(n) - 1;
    if (of < 0 || of > 11) return null;
    // This year's, or next year's when it is gone.
    const ends = new Date(y, of + 1, 0);
    return { date: ends >= today ? ends : new Date(y + 1, of + 1, 0), to: month[1] };
  }
  const year = at(ZH_YEAR_END, text, i);
  if (year) {
    const [, which, start] = year[0];
    if ((which === undefined && another) || (start && which !== "明")) return null;
    return { date: start ? new Date(y + 1, 0, 1) : new Date(which === "明" ? y + 1 : y, 11, 31), to: year[1] };
  }
  if (!apart(prevChar(text, i))) return null;
  const en = at(EN_END, text, i);
  if (!en || !apart(nextChar(text, en[1]))) return null;
  const next = en[0][1] !== undefined;
  return { date: en[0][2].toLowerCase() === "month" ? new Date(y, m + (next ? 2 : 1), 0) : new Date(next ? y + 1 : y, 11, 31), to: en[1] };
}

/** A time of the day; `late`, after the midnight its night goes past: of the day after the one it is said of. */
interface Clock {
  time: string;
  late?: true;
}

/** One written up to `to`, in the part of the day `period`; of a span, the time it ends at, and that it `starts` at. Of no part of
 * the day, as 5点, it may be of `either` half: on `any` day, or, written as on a clock of 24 hours or being noon, as 9:30, only
 * where it is said to be of today. */
interface Timed extends Clock {
  to: number;
  period?: Period;
  starts?: string;
  either?: "any" | "today";
}

/** `t`, of either half of the day, in the later one: 5点 as 17:00. None past the end of the day. */
function afterNoon(t: Timed): Timed | null {
  const later = (time: string) => clock(Number(time.slice(0, 2)) + 12, Number(time.slice(3)))?.time;
  const [starts, time] = [t.starts && later(t.starts), later(t.time)];
  return time && (!t.starts || (starts && starts < time)) ? { ...t, time, starts } : null;
}

/** `h:m`, in the part of the day `period`; none if it is no time of it. Midnight at the end of a day, 今晚12点 or 24:00, is its
 * last minute, for what is due then to be that day's. */
function clock(h: number, m: number, period?: Period): Clock | null {
  const night = period && NIGHTS[period];
  if (m === 0 && (h === 24 || (night && h % 12 === 0))) return { time: "23:59" };
  if ((night || period === "small") && h === 12) h = 0;
  else if ((period === "pm" && h >= 1 && h <= 11) || (night && h >= night && h <= 11)) h += 12;
  else if (period === "noon" && h === 1) h = 13;
  else if (period === "noon" && h !== 11 && h !== 12) return null;
  else if ((period === "am" && h > 12) || (period === "small" && h > 6)) return null;
  return h <= 23 && m <= 59 ? { time: `${pad(h)}:${pad(m)}`, ...(night && h < night && { late: true }) } : null;
}

/** `h:m` in the morning or, `pm`, after noon, 1 to 12: 12am and 1am tonight, `implied`, are after midnight. */
const english = (h: number, m: number, pm: boolean, implied?: Period) => clock((h % 12) + (pm ? 12 : 0), m, implied === "night" && !pm && h % 12 < 5 ? "night" : undefined);

/** Where what is written before `j` in `text` ends, past the spaces: only so far back, the text being as long
 * as a whole document copied. */
function writtenTo(text: string, j: number) {
  let k = j;
  while (k > 0 && /\s/.test(text[k - 1])) k--;
  return k;
}

/** Whether 14.20, written from `i` to `to` in `text` with no day nor part of it before, is a time: past noon, or past 31 minutes as
 * 9.45 is, for 9.30 and 12.25 may be dates, and beside Chinese, for 23.12 may be one in English. */
function alone(text: string, i: number, to: number) {
  const before = text.slice(Math.max(0, i - 20), i).trimEnd();
  const [h, m] = text.slice(i, to).split(".").map(Number);
  return (h > 12 || (h > 0 && m > 31)) && /\p{Script=Han}/u.test(before + text.slice(to, to + 20)) && !NO_TIME.test(before);
}

/** The time written at `i` in `text`, after a day if `dated`, in the part of the day `implied` if it does not
 * say, and where it ends, and the part of the day it is in; a whole hour may be a number of points, but after a day or a part of it,
 * or `spanning`, in a span. */
function timeAt(text: string, i: number, dated: boolean, implied?: Period, spanning = false): Timed | null {
  const p = at(PERIOD, text, i) ?? (NO_PERIOD.test(text[i - 1] ?? "") ? null : at(SHORT_PERIOD, text, i));
  const says = p ? { ...PERIODS, ...SHORT_PERIODS }[p[0][1]] : implied;
  // 今晚凌晨2点 is of the night too.
  const period = says === "small" && implied === "night" ? "dead" : says;
  const j = p ? p[1] : i;
  // Not the 3 of 13 点 or 十三点, nor of 中午3点, which is no time, nor a point made. The 五 of 周五 before it is the day's, as
  // the 晚上 of 今晚上 is.
  const prev = text[j - 1] ?? "";
  const k = writtenTo(text, j);
  if (/[\p{N}A-Za-z]/u.test(prev) || (!dated && ZH_DIGIT.test(prev)) || (!period && text.slice(Math.max(0, k - 2), k) in PERIODS) || POINTS.test(text.slice(Math.max(0, k - 12), k))) return null;
  const en = at(EN_TIME, text, j);
  if (en && apart(nextChar(text, en[1]))) {
    const h = Number(en[0][1]);
    if (h < 1 || h > 12) return null;
    const time = english(h, Number(en[0][2] ?? 0), en[0][3].toLowerCase() === "p", implied);
    return time && { ...time, to: en[1] };
  }
  const short = spanning && at(EN_SHORT, text, j);
  if (short) {
    const [, h, m, endH, endM, half] = short[0];
    const minutes = (h: string, m = "0") => (Number(h) % 12) * 60 + Number(m);
    // Of the same half of the day as its end, or, that being no later, of the other: 11-1pm.
    const pm = (half.toLowerCase() === "p") === minutes(h, m) < minutes(endH, endM);
    const time = Number(h) >= 1 && Number(h) <= 12 && english(Number(h), Number(m ?? 0), pm, implied);
    return time ? { ...time, to: short[1] } : null;
  }
  const zh = at(ZH_TIME, text, j) ?? (spanning ? at(ZH_SHORT, text, j) : null);
  if (!zh || /[\d:：]/.test(text[zh[1]] ?? "") || ZH_DIGIT.test(text[zh[1]] ?? "")) return null;
  const [, h, colon, dot, oclock, quarter, mins, mm] = zh[0];
  if (dot && (!/\d/.test(h) || at(AMOUNT, text, zh[1]) || (!p && !dated && !alone(text, j, zh[1])))) return null;
  const whole = !colon && !dot && !oclock && !quarter && !mins && !mm;
  const spelled = !/\d/.test(h);
  if (whole && spelled && /[点儿]/.test(text[zh[1]] ?? "")) return null;
  // In Chinese, within other words too, as in 有三点要讲; and 一点 is more often 有一点.
  if (whole && !p && !dated && !spanning && (at(COUNTED, text, zh[1]) || (spelled && (h === "一" || !apart(prevChar(text, j)))))) return null;
  const hour = num(h);
  const time = clock(hour, quarter ? QUARTERS[quarter] : num(colon ?? dot ?? mins ?? mm ?? "0"), period);
  const either = period || hour < 1 || hour > 12 || /^[0零]/.test(h) ? undefined : hour === 12 || ((colon || dot) && hour > 6) ? "today" : "any";
  return time && { ...time, to: zh[1], period, either };
}

/** The time written at `i` in `text`, as timeAt reads it, or the span, the second of its times in the part of the day the first
 * says, as 下午3点到4点 is: the time it ends at, and that it `starts` at. None of either in one that ends no later than it
 * starts, crossing midnight perhaps, which is read as nothing at all. */
function timesAt(text: string, i: number, dated: boolean, implied?: Period): Timed | { time: null; to: number } | null {
  let a = timeAt(text, i, dated, implied, true);
  const until = a && at(UNTIL, text, a.to);
  // After midnight, the morning comes next.
  const b = a && until && timeAt(text, until[1], true, a.late ? "am" : (a.period ?? implied), true);
  if (!a || !b) return timeAt(text, i, dated, implied);
  // One from midnight on is of the day after too, as 今晚12点到2点.
  if (b.late && a.time === "23:59") a = { ...a, time: "00:00", late: true };
  const either = a.either && b.either && (a.either === "today" ? a.either : b.either);
  return b.time > a.time && (a.late || !b.late) ? { ...b, starts: a.time, late: a.late, period: a.period, either } : { time: null, to: b.to };
}

/** A time written at `i` in `text` that goes on to another day's, as 22:00到次日6:00 does: of no one day. */
function overnight(text: string, i: number, today: Date, weekStart: WeekStart): Day | null {
  const until = at(UNTIL, text, timeAt(text, i, false)?.to ?? text.length);
  const day = until && oneDayAt(text, until[1], today, weekStart);
  return day && { ...day, date: null };
}

/** How something repeats as written at `i` in `text`, from when on, and where that ends; with the part of the day it says,
 * as 每晚 does. `loose`, written without the days or a number: it may be some thing's name, as in 每周例会, or tell of
 * something else, as in a passage. */
interface Often {
  repeat: Repeat;
  first: string;
  to: number;
  period?: Period;
  loose: boolean;
}

const EVERY_DAY = { every: 1, unit: "day", from: "due" } as const;

/** On the days of the week `days`, Monday 1 to Sunday 7, every so many weeks: on one alone, by the due date. */
function weekly(today: string, every: number, days: number[], to: number): Often {
  const on = [...new Set(days)].sort((a, b) => a - b);
  return { repeat: { every, unit: "week", from: "due", ...(on.length > 1 && { days: on }) }, first: firstPicked(today, true, on), to, loose: false };
}

/** Likewise on days of the month. One alone goes by the due date, but for the last ones, which not every month has. */
function monthly(today: string, every: number, days: number[], to: number): Often | null {
  const on = [...new Set(days)].sort((a, b) => a - b);
  if (on[0] < 1 || on.at(-1)! > 31) return null;
  return { repeat: { every, unit: "month", from: "due", ...((on.length > 1 || on[0] >= 28) && { days: on }) }, first: firstPicked(today, false, on), to, loose: false };
}

/** The days of the week written at `i` in `text`, 五, 一、三、五 or 一到周五, and where they end. */
function weekdaysAt(text: string, i: number): { days: number[]; to: number } | null {
  const m = at(ZH_WEEKDAYS, text, i);
  if (!m) return null;
  const n = (c: string) => "一二三四五六日天".indexOf(c.replace("天", "日")) + 1;
  const days = [...m[0][1]].filter((c) => /[一二三四五六日天]/.test(c)).map(n);
  const on = m[0][2] ? onTo(days, n(m[0][2])) : days;
  return on && { days: on, to: m[1] };
}

/** The days of the week named in `s`, as mon, wed and fri, Monday 1 to Sunday 7, and those from the last of them to `until`;
 * none where that comes before it. */
function enWeekdays(s: string, until?: string): number[] | null {
  const of: Record<string, number> = { ...EN_WEEK, sat: 6, sun: 0 };
  const n = (w: string) => (of[w] ?? of[w.slice(0, -1)]) || 7;
  const days = s.toLowerCase().split(/[^a-z]+/).filter((w) => w !== "and" && w !== "on").map(n);
  return until === undefined ? days : onTo(days, n(until.toLowerCase()));
}

/** `days` and those from the last of them to `until`; none where that comes before it. */
function onTo(days: number[], until: number): number[] | null {
  const from = days.at(-1)!;
  return until > from ? [...days, ...Array.from({ length: until - from }, (_, k) => from + 1 + k)] : null;
}

/** On a day of the week `wd`, Monday 1 to Sunday 7, the `nth` of the month, -1 the last. */
const monthlyOn = (today: string, every: number, nth: number, wd: number, to: number): Often => ({
  repeat: { ...EVERY_DAY, every, unit: "month", days: [wd], nth: [nth] },
  first: firstNth(today, [nth], [wd]),
  to,
  loose: false,
});

/** `o`, on days of the week, with the 每天 after them. */
function eachOf(text: string, o: Often): Often {
  const each = at(ZH_DAILY, text, o.to);
  return each ? { ...o, to: each[1], period: SHORT_PERIODS[each[0][1]], loose: false } : o;
}

/** How often is written at `i` in `text`, counted from the day `today`. */
function oftenAt(text: string, i: number, today: string): Often | null {
  const every = (n: number, unit: Repeat["unit"], to: number, period?: Period): Often | null => {
    const once = at(ONCE, text, to);
    return n < 1 || n > 365 ? null : { repeat: { ...EVERY_DAY, every: n, unit }, first: today, to: once?.[1] ?? to, period, loose: !once };
  };
  // From when it is done, as it only can.
  const byClock = (minutes: number, to: number): Often | null => {
    const o = minutes < 10 ? null : minutes % 60 ? every(minutes, "minute", to) : every(minutes / 60, "hour", to);
    return o && { ...o, repeat: { ...o.repeat, from: "done" } };
  };
  const named = at(ZH_DAYS_EACH, text, i);
  const own = named && (named[0][1] ? { days: WEEKEND, to: named[1] } : weekdaysAt(text, named[1]));
  if (own && own.days.length > 1) {
    const o = eachOf(text, weekly(today, 1, own.days, own.to));
    return o.to > own.to ? o : null;
  }
  const clock = at(ZH_CLOCK, text, i);
  if (clock) {
    const [[, number, half, hours], to] = clock;
    if (half && !hours) return null;
    if (!at(ONCE, text, to) && at(NO_CLOCK, text, to) && !timesAt(text, at(JOIN, text, to)![1], false)) return null;
    const n = number ? num(number) : half ? 0 : 1;
    return byClock(hours ? n * 60 + (half ? 30 : 0) : n, to);
  }
  const zh = at(ZH_EVERY, text, i);
  if (zh) {
    const [[all, daily, part, number, days, weeks, months, years], to] = zh;
    // Not 每天的开销.
    if (daily || part || days) return /的/.test(text[to] ?? "") ? null : every(number ? num(number) : 1, "day", to, part ? SHORT_PERIODS[part] : undefined);
    if (all.endsWith("工作日")) return eachOf(text, { ...weekly(today, 1, WORKDAYS, to), loose: all === "工作日" });
    if (all.endsWith("末")) return eachOf(text, weekly(today, 1, WEEKEND, to));
    if (all.endsWith("季度")) return every(3, "month", to);
    if (all.endsWith("半年")) return every(6, "month", to);
    const n = number ? num(number) : 1;
    if (n < 1) return null;
    if (weeks) {
      const j = number ? at(ZH_ON_WEEK, text, to)?.[1] : to;
      const on = j === undefined ? null : weekdaysAt(text, j);
      return on ? eachOf(text, weekly(today, n, on.days, on.to)) : at(ONCE, text, to) || !new RegExp(ZH_WD).test(text[j ?? to] ?? "") ? every(n, "week", to) : null;
    }
    if (years) {
      const md = at(MONTH_DAY, text, /的/.test(text[to] ?? "") ? to + 1 : to);
      if (!md) return every(n * 12, "month", to);
      const [month, d] = [num(md[0][1] ?? md[0][3]), num(md[0][2] ?? md[0][4])];
      const now = day(today);
      const first = month < 1 || month > 12 ? null : soonest(now, [0, 1, 2, 3, 4].map((k) => [new Date(now.getFullYear() + k, month - 1, d), d]));
      return first && { repeat: { ...EVERY_DAY, every: n * 12, unit: "month" }, first: isoDate(first), to: md[1], loose: false };
    }
    if (months) {
      const last = at(ZH_LAST_DAY, text, to);
      if (last) return monthly(today, n, [31], last[1]);
      const nth = at(ZH_NTH, text, to);
      if (nth) {
        const [, which, , wd] = nth[0];
        return monthlyOn(today, n, which ? num(which) : -1, "一二三四五六日天".indexOf(wd.replace("天", "日")) + 1, nth[1]);
      }
      const on = at(ZH_MONTH_DAYS, text, to);
      return on ? monthly(today, n, on[0][1].split(/\s*[日号]?\s*[、/，,和及]\s*/).map(num), on[1]) : every(n, "month", to);
    }
    return null;
  }
  if (!apart(prevChar(text, i))) return null;
  const nth = at(EN_NTH_EVERY, text, i);
  if (nth && apart(nextChar(text, nth[1]))) {
    const [which, wd] = nth[0].slice(1).filter(Boolean);
    return monthlyOn(today, 1, EN_NTHS[which.toLowerCase()], enWeekdays(wd)![0], nth[1]);
  }
  const days = at(EN_DAYS_EVERY, text, i);
  if (days && apart(nextChar(text, days[1]))) return monthly(today, 1, days[0][1] ? [31] : days[0][2].match(/\d+/g)!.map(Number), days[1]);
  const half = at(EN_HALF_HOUR, text, i);
  if (half && apart(nextChar(text, half[1]))) return byClock(30, half[1]);
  const en = at(EN_EVERY, text, i);
  if (!en || !apart(nextChar(text, en[1]))) return null;
  const [[, part, some, number, unit, names, until], to] = en;
  if (part) return every(1, "day", to, ({ morning: "am", afternoon: "pm", evening: "pm", night: "night" } as Record<string, Period>)[part.toLowerCase()]);
  if (some) return weekly(today, 1, /day/i.test(some) ? WORKDAYS : WEEKEND, to);
  if (names) {
    const on = enWeekdays(names, until);
    return on && weekly(today, 1, on, to);
  }
  const n = !number ? 1 : /other/i.test(number) ? 2 : /^\d/.test(number) ? Number(number) : EN_NUMS.indexOf(number.toLowerCase());
  const u = unit.toLowerCase();
  if (u === "hour" || u.startsWith("min")) return byClock(n * (u === "hour" ? 60 : 1), to);
  const onMonth = u === "month" && at(EN_ON_DAYS, text, to);
  if (onMonth) return n < 1 ? null : monthly(today, n, onMonth[0][1].match(/\d+/g)!.map(Number), onMonth[1]);
  const onWeek = u === "week" && at(EN_ON_WEEKDAYS, text, to);
  if (onWeek) {
    const on = n < 1 ? null : enWeekdays(onWeek[0][1], onWeek[0][2]);
    return on && weekly(today, n, on, onWeek[1]);
  }
  return u === "day" || u === "week" ? every(n, u, to) : every(n * (u === "year" ? 12 : u === "quarter" ? 3 : 1), "month", to);
}

/** Whether what repeats loosely, `o` written from `i` in `text`, is meant so: set apart before it, or last; and for all but
 * days, or so many of a unit, after it too, as 每周 is but not the one of 每周例会. */
function meant(text: string, i: number, o: Often): boolean {
  const after = nextChar(text, o.to);
  const numbered = o.repeat.unit === "day" ? text[i + 1] !== "日" : (minutesApart(o.repeat) === null ? /[\d两二三四五六七八九十]/ : /[\d一两二三四五六七八九十半]/).test(text.slice(i, o.to)) || /^e/i.test(text.slice(i));
  return (apart(prevChar(text, i)) || after === undefined) && (numbered || apart(after));
}

/** How often something repeats, `o` written at `i` in `text`, counted from the day it starts on if that is said right after it, as in
 * every weekday starting Monday; and that day, none for several, as in every day from Monday to Friday. */
function oftenFrom(text: string, i: number, o: Often, today: Date, weekStart: WeekStart): Often | Day {
  const from = at(FROM_ON, text, o.to);
  if (!from) return o;
  const start = dayAt(text, from[1], today, weekStart);
  const other = !start && from[0][1] ? at(FROM_OTHER, text, from[1]) : null;
  if (!start?.date) return start ?? (other ? { date: null, to: other[1] } : o);
  const begins = at(ZH_SINCE, text, start.to)!;
  // 从 may lead to where from, as in 每月从周一鸣那里.
  if (from[0][1] && !begins[0][1] && !apart(nextChar(text, start.to)) && !timesAt(text, start.to, true)) return o;
  return { ...oftenAt(text, i, isoDate(start.date))!, to: begins[0][1] ? begins[1] : start.to, loose: false };
}

/** How often something repeats that starts on the day `since` written in `text`, counted from then, if that is said right after it:
 * 从明天开始每天, 1月1日起每周五, Friday every 2 weeks. */
function oftenSince(text: string, since: Day): Often | null {
  if (!since.date || since.time) return null;
  const [[, start], i] = at(ZH_SINCE, text, since.to)!;
  const o = oftenAt(text, i, isoDate(since.date));
  return o && (start || !o.loose || meant(text, i, o) || timesAt(text, at(JOIN, text, o.to)![1], true)) ? { ...o, loose: false } : null;
}

/** The first due written in `text` `now`, but those written as one of `plain`, which are left as words, and
 * those in what is `taken`: tags and folders written there. */
export function findDue(text: string, now: Now, weekStart: WeekStart, plain: readonly string[] = [], taken: readonly Span[] = []): Written | null {
  const today = day(now.today);
  // One that repeats loosely, for when no day is written after it.
  let loose: Written | null = null;
  for (let i = 0; i < text.length; i++) {
    // Nothing written starts with a space; looked past at once, as runs of them, a table's empty cells,
    // would each be looked back over.
    if (/\s/.test(text[i]) || taken.some((s) => i >= s.from && i < s.to)) continue;
    const says = oftenAt(text, i, now.today);
    const from = says && oftenFrom(text, i, says, today, weekStart);
    const since = from ? ("date" in from ? from : null) : (laterAt(text, i, today, now.time, weekStart) ?? dayAt(text, i, today, weekStart) ?? overnight(text, i, today, weekStart));
    const often = from && "repeat" in from ? from : since && oftenSince(text, since);
    const d: Day | null = often ? { ...often, date: day(often.first) } : since;
    const j = d ? at(JOIN, text, d.to)![1] : i;
    // None follows one to the minute.
    const read = d?.time ? null : timesAt(text, j, d !== null, d?.period);
    if (often?.loose && !read && !meant(text, i, often)) {
      i = Math.max(often.to, dayAt(text, i, today, weekStart)?.to ?? 0) - 1;
      continue;
    }
    const after = !d && read && at(ON, text, read.to);
    const again = after ? oftenAt(text, after[1], now.today) : null;
    const on = again ? { ...again, date: day(again.first) } : after && /[a-z\d]/i.test(text[after[1]] ?? "") ? dayAt(text, after[1], today, weekStart) : null;
    const said = d ?? on;
    // In the part of the day said after it, as in 1am tonight.
    const written = on?.period ? timesAt(text, j, true, on.period) : read;
    if (written?.time === null) {
      i = written.to - 1;
      continue;
    }
    // A span once it is over: 3点到5点 at four is the one going on.
    const gone = (t: Timed) => !before(now, now.today, t.time);
    // Of today and of no part of it, the later one, once the first has gone by: 今天5点 at three in the afternoon is 17:00. So is 5点
    // alone, unless that is gone too: tomorrow's then.
    const ofToday = !(often ?? again) && (said?.date ? isoDate(said.date) === now.today && written?.either : !said && written?.either === "any");
    const evening = written && ofToday && gone(written) ? afterNoon(written) : null;
    const t = evening && (said || !gone(evening)) ? evening : written;
    const time = t?.time ?? d?.time;
    const repeat = (often ?? again)?.repeat;
    // With no day to come, all of it is passed over: its time is none of today.
    if (said?.date === null) {
      const to = Math.max(t?.to ?? 0, said.to);
      // Nor is how often within those days or from then on, as in 12月30日到31日每天9点 and 从下个月开始每天.
      const [[, begins], j] = at(ZH_SINCE, text, to)!;
      const each = oftenAt(text, j, now.today);
      const then = each ? at(JOIN, text, each.to)![1] : j;
      i = ((each || begins ? timesAt(text, then, true, each?.period)?.to : undefined) ?? each?.to ?? to) - 1;
      continue;
    }
    const passed = t !== null && gone(t);
    // The small hours of the night of `said` are of the day after, unless they are still to come today, as are those of 今天凌晨 once
    // gone; for what repeats on several days, those stay as written.
    const late = !!t && !!said && !repeat?.days && (passed ? t.late || (said.today && t.period === "small") : t.late && said.date > today);
    const date = said ? plus(said.date, late ? 1 : 0) : t && (passed ? plus(today, 1) : today);
    if (!date) continue;
    // The first time gone by today, the next; by the clock, with that gone or none said, so long from now, or from another day on at the
    // time it is now.
    const falls = isoDate(date);
    const minutes = repeat ? minutesApart(repeat) : null;
    const due =
      minutes === null
        ? { date: repeat && passed && falls === now.today ? nextDue(repeat, falls, falls)! : falls, time }
        : falls === now.today && (!time || passed)
          ? now.time && momentAfter(falls, now.time, minutes)
          : { date: falls, time: time ?? now.time };
    if (!due) continue;
    // Its span as long before it, should it be due another time than is written: within that day, or none.
    const early = t?.starts !== undefined && due.time !== time ? minutesOf(due.time!) - (minutesOf(time!) - minutesOf(t.starts)) : null;
    const begun = early === null ? t?.starts : early >= 0 ? clockAt(early) : undefined;
    // In English with the word that leads to it, unless that is part of a tag or a folder.
    const lead = /[a-z\d]/i.test(text[i]) && LEAD.exec(text.slice(Math.max(0, i - 12), i));
    let begins = lead && !taken.some((s) => i - lead[1].length < s.to && s.from < i) ? i - lead[1].length : i;
    let to = on?.to ?? t?.to ?? d!.to;
    // And what goes with it: 周五前, 明天的, 从明天开始.
    for (const more of [ZH_BEFORE, ZH_OF]) to = at(more, text, to)?.[1] ?? to;
    const starts = SINCE_LEAD.exec(text.slice(Math.max(0, i - 14), i));
    const start = at(ZH_SINCE, text, to)!;
    if (starts && (start[0][1] || (since && often))) [begins, to] = [i - starts[1].length, start[0][1] ? start[1] : to];
    const w: Written = { from: begins, to, date: due.date, ...(due.time && { time: due.time }), ...(begun && { starts: begun }), ...(repeat && { repeat }), ...(said?.tomorrow && !late && { tomorrow: true }) };
    if (taken.some((s) => w.from < s.to && s.from < w.to)) continue;
    if (!plain.includes(text.slice(w.from, w.to))) {
      if (often?.loose && !t) loose ??= w;
      else return said ? w : (loose ?? w);
    }
    i = w.to - 1;
  }
  return loose;
}
