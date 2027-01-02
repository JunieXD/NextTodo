import { describe, expect, onTestFinished, test, vi } from "vitest";
import { without } from "./text";
import { findDue } from "./when";

// Tuesday 8 December 2026, 10:00.
const now = { today: "2026-12-08", time: "10:00" };
const read = (text: string, weekStart: "monday" | "sunday" = "monday") => {
  const w = findDue(text, now, weekStart);
  return w && { written: text.slice(w.from, w.to), date: w.date, time: w.time, rest: without(text, w).trim() };
};

describe("a due written in a title", () => {
  test.each([
    ["明天下午 3 点交报告", "明天下午 3 点", "2026-12-09", "15:00", "交报告"],
    ["交报告 后天", "后天", "2026-12-10", undefined, "交报告"],
    ["大后天上午10点体检", "大后天上午10点", "2026-12-11", "10:00", "体检"],
    ["今晚8点看球", "今晚8点", "2026-12-08", "20:00", "看球"],
    ["明早 7:30 跑步", "明早 7:30", "2026-12-09", "07:30", "跑步"],
    ["明晚聚餐", "明晚", "2026-12-09", undefined, "聚餐"],
    // The week said apart from its day.
    ["下周周五下午3点开会", "下周周五下午3点", "2026-12-18", "15:00", "开会"],
    ["下星期的星期一 9:00 复盘", "下星期的星期一 9:00", "2026-12-14", "09:00", "复盘"],
    ["本周周日晚上7点聚餐", "本周周日晚上7点", "2026-12-13", "19:00", "聚餐"],
    // A date without 日 before a time.
    ["12月31晚上8点跨年", "12月31晚上8点", "2026-12-31", "20:00", "跨年"],
    ["1月3 14:00 面试", "1月3 14:00", "2027-01-03", "14:00", "面试"],
    ["明年1月3下午2点面试", "明年1月3下午2点", "2027-01-03", "14:00", "面试"],
    ["Dentist Dec 28, Monday 9am", "Dec 28, Monday 9am", "2026-12-28", "09:00", "Dentist"],
    ["两周后下午3点复查", "两周后下午3点", "2026-12-22", "15:00", "复查"],
    ["1个月后换滤芯", "1个月后", "2027-01-08", undefined, "换滤芯"],
    ["一周后续费", "一周后", "2026-12-15", undefined, "续费"],
    ["一周后续计划下午3点聊", "下午3点", "2026-12-08", "15:00", "一周后续计划聊"],
    ["两周后期末考试", "两周后", "2026-12-22", undefined, "期末考试"],
    ["复习3周 后天考试", "后天", "2026-12-10", undefined, "复习3周考试"],
    ["Checkup in 2 weeks at 3pm", "in 2 weeks at 3pm", "2026-12-22", "15:00", "Checkup"],
    ["从明天开始跑步", "从明天开始", "2026-12-09", undefined, "跑步"],
    ["今早八点开会", "今早八点", "2026-12-08", "08:00", "开会"],
    ["今晚上8点看球", "今晚上8点", "2026-12-08", "20:00", "看球"],
    ["晚8点看球", "晚8点", "2026-12-08", "20:00", "看球"],
    ["周五晚 7.30 看演出", "周五晚 7.30", "2026-12-11", "19:30", "看演出"],
    ["明天早八点半出发", "明天早八点半", "2026-12-09", "08:30", "出发"],
    ["傍晚6点散步", "傍晚6点", "2026-12-08", "18:00", "散步"],
    ["周五凌晨2点抢票", "周五凌晨2点", "2026-12-11", "02:00", "抢票"],
    ["今晚12点截止", "今晚12点", "2026-12-08", "23:59", "截止"],
    ["周五24点前交报告", "周五24点前", "2026-12-11", "23:59", "交报告"],
    ["今晚1点看球", "今晚1点", "2026-12-09", "01:00", "看球"],
    ["周五晚上12点半看球", "周五晚上12点半", "2026-12-12", "00:30", "看球"],
    ["今晚凌晨2点看球", "今晚凌晨2点", "2026-12-09", "02:00", "看球"],
    ["今天凌晨2点看球", "今天凌晨2点", "2026-12-09", "02:00", "看球"],
    ["半夜5点出发", "半夜5点", "2026-12-09", "05:00", "出发"],
    ["夜里11点浇花", "夜里11点", "2026-12-08", "23:00", "浇花"],
    ["一大早6点起床", "一大早6点", "2026-12-09", "06:00", "起床"],
    ["Watch the game tonight 1am", "tonight 1am", "2026-12-09", "01:00", "Watch the game"],
    ["Watch the game 1am tonight", "1am tonight", "2026-12-09", "01:00", "Watch the game"],
    ["Submit it by 12am tonight", "by 12am tonight", "2026-12-08", "23:59", "Submit it"],
    ["明天的例会", "明天的", "2026-12-09", undefined, "例会"],
    ["周五前的周报", "周五前的", "2026-12-11", undefined, "周报"],
    ["9.45 开会", "9.45", "2026-12-09", "09:45", "开会"],
    ["中午1点吃饭", "中午1点", "2026-12-08", "13:00", "吃饭"],
    ["周五开会", "周五", "2026-12-11", undefined, "开会"],
    ["星期二交", "星期二", "2026-12-08", undefined, "交"],
    ["礼拜一 15:00 例会", "礼拜一 15:00", "2026-12-14", "15:00", "例会"],
    ["周日打扫", "周日", "2026-12-13", undefined, "打扫"],
    ["下周五复盘", "下周五", "2026-12-18", undefined, "复盘"],
    ["12月25日聚会", "12月25日", "2026-12-25", undefined, "聚会"],
    ["12/1 续费", "12/1", "2027-12-01", undefined, "续费"],
    ["12月8号晚上9点半", "12月8号晚上9点半", "2026-12-08", "21:30", ""],
    ["12 月 25 日 聚会", "12 月 25 日", "2026-12-25", undefined, "聚会"],
    ["25号还信用卡", "25号", "2026-12-25", undefined, "还信用卡"],
    ["5号交房租", "5号", "2027-01-05", undefined, "交房租"],
    ["15:00 面试", "15:00", "2026-12-08", "15:00", "面试"],
    ["9点30分 站会", "9点30分", "2026-12-08", "21:30", "站会"],
    ["10:00 站会", "10:00", "2026-12-09", "10:00", "站会"],
    ["11点15 取快递", "11点15", "2026-12-08", "11:15", "取快递"],
    ["Call Bob tomorrow 3pm", "tomorrow 3pm", "2026-12-09", "15:00", "Call Bob"],
    ["Report today", "today", "2026-12-08", undefined, "Report"],
    ["Pay rent next Friday at 9:30am", "next Friday at 9:30am", "2026-12-18", "09:30", "Pay rent"],
    ["Gym fri", "fri", "2026-12-11", undefined, "Gym"],
    ["Lunch 12pm", "12pm", "2026-12-08", "12:00", "Lunch"],
    ["Flight 12am", "12am", "2026-12-09", "00:00", "Flight"],
    ["Call team 2 tomorrow 3pm", "tomorrow 3pm", "2026-12-09", "15:00", "Call team 2"],
    ["Release v2 friday 3pm", "friday 3pm", "2026-12-11", "15:00", "Release v2"],
    ["下午三点开会", "下午三点", "2026-12-08", "15:00", "开会"],
    ["明天下午两点半交报告", "明天下午两点半", "2026-12-09", "14:30", "交报告"],
    ["晚上十点十五分 复盘", "晚上十点十五分", "2026-12-08", "22:15", "复盘"],
    ["周五十点例会", "周五十点", "2026-12-11", "10:00", "例会"],
    ["八点零五 站会", "八点零五", "2026-12-08", "20:05", "站会"],
    ["十一点三刻 取快递", "十一点三刻", "2026-12-08", "11:45", "取快递"],
    ["十点钟开会", "十点钟", "2026-12-08", "22:00", "开会"],
    ["3点一刻 打电话", "3点一刻", "2026-12-08", "15:15", "打电话"],
    ["四点开会", "四点", "2026-12-08", "16:00", "开会"],
    ["接孩子 五点", "五点", "2026-12-08", "17:00", "接孩子"],
    ["十点前交", "十点前", "2026-12-08", "22:00", "交"],
    ["3点说明会", "3点", "2026-12-08", "15:00", "说明会"],
    ["5点提醒我吃药", "5点", "2026-12-08", "17:00", "提醒我吃药"],
    ["下午3点意见会", "下午3点", "2026-12-08", "15:00", "意见会"],
    ["明天十三点开会", "明天十三点", "2026-12-09", "13:00", "开会"],
    ["十二月二十五日聚会", "十二月二十五日", "2026-12-25", undefined, "聚会"],
    ["二十五号还信用卡", "二十五号", "2026-12-25", undefined, "还信用卡"],
    ["5分钟以后，提醒我测试", "5分钟以后", "2026-12-08", "10:05", "提醒我测试"],
    ["十五分钟后 回电话", "十五分钟后", "2026-12-08", "10:15", "回电话"],
    ["半小时后开会", "半小时后", "2026-12-08", "10:30", "开会"],
    ["半个钟头之后出门", "半个钟头之后", "2026-12-08", "10:30", "出门"],
    ["两个小时之后交报告", "两个小时之后", "2026-12-08", "12:00", "交报告"],
    ["一个半小时后出发", "一个半小时后", "2026-12-08", "11:30", "出发"],
    ["3 天后交报告", "3 天后", "2026-12-11", undefined, "交报告"],
    ["三天后下午3点复诊", "三天后下午3点", "2026-12-11", "15:00", "复诊"],
    ["交报告，明天", "明天", "2026-12-09", undefined, "交报告"],
    ["开会，明天，带电脑", "明天", "2026-12-09", undefined, "开会，带电脑"],
    ["Call mom, in 2 hours, not tonight", "in 2 hours", "2026-12-08", "12:00", "Call mom, not tonight"],
    ["Buy milk, tomorrow then cook", "tomorrow", "2026-12-09", undefined, "Buy milk, then cook"],
    ["两小时后面试", "两小时后", "2026-12-08", "12:00", "面试"],
    ["设闹钟5分钟后叫我", "5分钟后", "2026-12-08", "10:05", "设闹钟叫我"],
    ["倒计时5分钟后提醒我", "5分钟后", "2026-12-08", "10:05", "倒计时提醒我"],
    ["Call mom in 3 days 3pm", "in 3 days 3pm", "2026-12-11", "15:00", "Call mom"],
    ["1小时30分钟后吃药", "1小时30分钟后", "2026-12-08", "11:30", "吃药"],
    ["1 小时 30 分钟后吃药", "1 小时 30 分钟后", "2026-12-08", "11:30", "吃药"],
    ["一个小时三十分钟后吃药", "一个小时三十分钟后", "2026-12-08", "11:30", "吃药"],
    ["2天3小时后", "2天3小时后", "2026-12-10", "13:00", ""],
    ["订蛋糕一个 2天后下午3点取", "2天后下午3点", "2026-12-10", "15:00", "订蛋糕一个取"],
    ["面包2个 15分钟后取", "15分钟后", "2026-12-08", "10:15", "面包2个取"],
    ["Nap in 2 hours 30 minutes", "in 2 hours 30 minutes", "2026-12-08", "12:30", "Nap"],
    ["Call mom in 1 day and an hour", "in 1 day and an hour", "2026-12-09", "11:00", "Call mom"],
    ["复习1小时 2天后下午3点开始", "2天后下午3点", "2026-12-10", "15:00", "复习1小时开始"],
    ["学英语30分钟 15分钟后开始", "15分钟后", "2026-12-08", "10:15", "学英语30分钟开始"],
    ["培训第一天 30分钟后开场", "30分钟后", "2026-12-08", "10:30", "培训第一天开场"],
    ["培训第 1 天 30 分钟后开场", "30 分钟后", "2026-12-08", "10:30", "培训第 1 天开场"],
    ["1 天 0 小时 30 分钟后开抢", "1 天 0 小时 30 分钟后", "2026-12-09", "10:30", "开抢"],
    ["Call mom in 5 minutes", "in 5 minutes", "2026-12-08", "10:05", "Call mom"],
    ["Check in 2 hrs", "in 2 hrs", "2026-12-08", "12:00", "Check"],
    ["Leave in an hour", "in an hour", "2026-12-08", "11:00", "Leave"],
    ["Stretch in half an hour", "in half an hour", "2026-12-08", "10:30", "Stretch"],
    ["Renew in 3 days at 9am", "in 3 days at 9am", "2026-12-11", "09:00", "Renew"],
    ["月底交报告", "月底", "2026-12-31", undefined, "交报告"],
    ["这个月底下午3点结账", "这个月底下午3点", "2026-12-31", "15:00", "结账"],
    ["下个月底续费", "下个月底", "2027-01-31", undefined, "续费"],
    ["3月底体检", "3月底", "2027-03-31", undefined, "体检"],
    ["十二月末盘点", "十二月末", "2026-12-31", undefined, "盘点"],
    ["下月初交房租", "下月初", "2027-01-01", undefined, "交房租"],
    ["年底述职", "年底", "2026-12-31", undefined, "述职"],
    ["会议时间：2026年12月25日（周五）下午3点", "2026年12月25日（周五）下午3点", "2026-12-25", "15:00", "会议时间"],
    ["2027-01-19 15:00 开会", "2027-01-19 15:00", "2027-01-19", "15:00", "开会"],
    ["2027.1.19 开会", "2027.1.19", "2027-01-19", undefined, "开会"],
    ["12月25日，下午3点 面试", "12月25日，下午3点", "2026-12-25", "15:00", "面试"],
    ["周五（12月25日）15:00 面试", "周五（12月25日）15:00", "2026-12-25", "15:00", "面试"],
    ["下个月5号交房租", "下个月5号", "2027-01-05", undefined, "交房租"],
    ["本月25日晚上8点 聚会", "本月25日晚上8点", "2026-12-25", "20:00", "聚会"],
    ["25日下午3点 体检", "25日下午3点", "2026-12-25", "15:00", "体检"],
    ["25日，15:00 体检", "25日，15:00", "2026-12-25", "15:00", "体检"],
    ["25日（周五）下午3点体检", "25日（周五）下午3点", "2026-12-25", "15:00", "体检"],
    ["Jan 19 and 30 people at 3pm", "Jan 19", "2027-01-19", undefined, "and 30 people at 3pm"],
    ["12月25日和 30 个人聚餐", "12月25日", "2026-12-25", undefined, "和 30 个人聚餐"],
    ["今年12月25日聚会", "今年12月25日", "2026-12-25", undefined, "聚会"],
    ["明年1月19日聚会", "明年1月19日", "2027-01-19", undefined, "聚会"],
    ["下个星期五聚会", "下个星期五", "2026-12-18", undefined, "聚会"],
    ["周五前交报告", "周五前", "2026-12-11", undefined, "交报告"],
    ["25号之前还款", "25号之前", "2026-12-25", undefined, "还款"],
    ["明天下午3点前提交", "明天下午3点前", "2026-12-09", "15:00", "提交"],
    ["周五前端评审", "周五", "2026-12-11", undefined, "前端评审"],
    ["Finish before Friday", "before Friday", "2026-12-11", undefined, "Finish"],
    ["明天（周三）下午3点开会", "明天（周三）下午3点", "2026-12-09", "15:00", "开会"],
    ["明天（12月9日）下午3点开会", "明天（12月9日）下午3点", "2026-12-09", "15:00", "开会"],
    ["今天周二开会", "今天周二", "2026-12-08", undefined, "开会"],
    ["周五和小王吃饭", "周五", "2026-12-11", undefined, "和小王吃饭"],
    ["周日一起吃饭", "周日", "2026-12-13", undefined, "一起吃饭"],
    ["昨天的事，明天补上", "明天", "2026-12-09", undefined, "昨天的事，补上"],
    ["Friday - 3 people for lunch", "Friday", "2026-12-11", undefined, "- 3 people for lunch"],
    ["明年年底买房", "明年年底", "2027-12-31", undefined, "买房"],
    ["明年初出发", "明年初", "2027-01-01", undefined, "出发"],
    ["一年底薪 明天下午三点讨论", "明天下午三点", "2026-12-09", "15:00", "一年底薪讨论"],
    ["Pay rent end of the month", "end of the month", "2026-12-31", undefined, "Pay rent"],
    ["Review end of next month", "end of next month", "2027-01-31", undefined, "Review"],
    ["Plan the trip end of year", "end of year", "2026-12-31", undefined, "Plan the trip"],
    ["Host the meetup Jan 19 6pm", "Jan 19 6pm", "2027-01-19", "18:00", "Host the meetup"],
    ["Visit the venue on Dec 28 at 10am", "on Dec 28 at 10am", "2026-12-28", "10:00", "Visit the venue"],
    ["Publish the page january 5th", "january 5th", "2027-01-05", undefined, "Publish the page"],
    ["Invoice 19 Jan, 3pm", "19 Jan, 3pm", "2027-01-19", "15:00", "Invoice"],
    ["Renew by 1st of March, 2028", "by 1st of March, 2028", "2028-03-01", undefined, "Renew"],
    ["Call Ann 3pm tomorrow", "3pm tomorrow", "2026-12-09", "15:00", "Call Ann"],
    ["Meet at 3pm on Friday", "at 3pm on Friday", "2026-12-11", "15:00", "Meet"],
    ["Standup 9am today", "9am today", "2026-12-08", "09:00", "Standup"],
    ["Dinner tonight at 8pm", "tonight at 8pm", "2026-12-08", "20:00", "Dinner"],
    ["Submit the report by this Friday", "by this Friday", "2026-12-11", undefined, "Submit the report"],
    ["Rent due on 12/31", "due on 12/31", "2026-12-31", undefined, "Rent"],
    ["Party Fri, Jan 1 at 6pm", "Fri, Jan 1 at 6pm", "2027-01-01", "18:00", "Party"],
    // A day of the week with the date it is right after it, in words or in short.
    ["周五 12月18日 聚餐", "周五 12月18日", "2026-12-18", undefined, "聚餐"],
    ["周五12/18下午3点聚餐", "周五12/18下午3点", "2026-12-18", "15:00", "聚餐"],
    ["Lunch Fri 12/18", "Fri 12/18", "2026-12-18", undefined, "Lunch"],
    ["周五 12.25 圣诞聚餐", "周五 12.25", "2026-12-25", undefined, "圣诞聚餐"],
    ["周五 12.11 聚餐", "周五 12.11", "2026-12-11", undefined, "聚餐"],
    ["今天12.8（周二）聚餐", "今天12.8（周二）", "2026-12-08", undefined, "聚餐"],
    ["明天（12/9）聚餐", "明天（12/9）", "2026-12-09", undefined, "聚餐"],
    ["周五 3/4 的人到场", "周五", "2026-12-11", undefined, "3/4 的人到场"],
    ["12.18号聚餐", "12.18号", "2026-12-18", undefined, "聚餐"],
    ["3.5日下午3点体检", "3.5日下午3点", "2027-03-05", "15:00", "体检"],
    ["12/25号聚餐", "12/25号", "2026-12-25", undefined, "聚餐"],
    ["12/25日语课", "12/25", "2026-12-25", undefined, "日语课"],
    // With a dot, as a phone's number keys have it.
    ["开会 14.20", "14.20", "2026-12-08", "14:20", "开会"],
    ["开会 - 14.20", "14.20", "2026-12-08", "14:20", "开会 -"],
    ["14.20 升旗", "14.20", "2026-12-08", "14:20", "升旗"],
    ["14.20 Zoom 会议", "14.20", "2026-12-08", "14:20", "Zoom 会议"],
    ["下午3.20 取件", "下午3.20", "2026-12-08", "15:20", "取件"],
    ["明天 9.30 开会", "明天 9.30", "2026-12-09", "09:30", "开会"],
    ["12月25日 14.20 聚会", "12月25日 14.20", "2026-12-25", "14:20", "聚会"],
    ["25日 14.20 体检", "25日 14.20", "2026-12-25", "14:20", "体检"],
    ["Lunch fri 12.30", "fri 12.30", "2026-12-11", "12:30", "Lunch"],
    ["Call Ann 3.20pm tomorrow", "3.20pm tomorrow", "2026-12-09", "15:20", "Call Ann"],
    ["14.20日语课", "14.20", "2026-12-08", "14:20", "日语课"],
    ["明天（12.9）14.20 聚餐", "明天（12.9）14.20", "2026-12-09", "14:20", "聚餐"],
    ["明天 12.17号的事", "明天", "2026-12-09", undefined, "12.17号的事"],
    // An amount after a day.
    ["周五 10.50 公里长跑", "周五", "2026-12-11", undefined, "10.50 公里长跑"],
    ["明天 9.30元买菜", "明天", "2026-12-09", undefined, "9.30元买菜"],
  ])("%s", (text, written, date, time, rest) => {
    expect(read(text)).toEqual({ written, date, time, rest });
  });

  test("next week's day is of the week as the calendar starts it", () => {
    expect(read("下周日")?.date).toBe("2026-12-20");
    expect(read("下周日", "sunday")?.date).toBe("2026-12-13");
  });

  test.each([
    "上周五的会",
    "去 3 号楼开会",
    "坐2号线",
    "today's report",
    "Thus it goes",
    "sat on it",
    "Buy sun cream",
    "2月30日",
    "13月1日",
    "2025年12月25日",
    "3点5",
    "版本 1.2.3",
    "中午3点",
    "2025年12月25号的发票",
    "复查2月30号的记录",
    "检查第3点建议",
    "检查第 3 点建议",
    "检查第三点建议",
    "三点建议",
    "3点建议",
    "回复 3 点重要意见",
    "四点说明",
    "4点多去接人",
    "用的版本是，六点几的",
    "会上有三点要讲",
    "一点进展",
    "有一点累",
    "下午八点五",
    "十三月一日",
    "买五号电池",
    "第五号选手",
    "这两号人",
    "买大一号的鞋",
    "把字体调小一号",
    "下午一点点",
    "九十分钟后",
    "1234分钟后",
    "0分钟后",
    "半分钟后",
    "半天后再说",
    "5分钟前",
    "Done within 5 minutes",
    "1.5小时后开会",
    "计划2小时后端开发",
    "2小时后台维护",
    "Call mom in an hour and a half",
    "Call mom in 1 day and 1.5 hours",
    "Participate in a day-long workshop",
    "Sit in an hour-long meeting",
    "Check in 2 hours before departure",
    "Check-in 2 hours before departure",
    "上个月底的账",
    "3个月底",
    "去年底的账",
    "2025年底的发票",
    "2026年12月底",
    "2025年十二月末的票",
    "2026 年 12 月底盘点",
    "2025 年底总结",
    "１２月底还款",
    "２０２５年底的票",
    "今年底薪上调",
    "13月底",
    "这个月初",
    "年初计划",
    "Write the end of monthly report",
    "Conference Jan 19-21",
    "Conference 19 – 21 Jan",
    "Find 5 may need more",
    "Run 19 marathons",
    "Read the Dec 2025 report",
    "Expenses Jan 19, 2024",
    "Plan Feb 30",
    // Several days, neither of which is what is due.
    "12月25日到27日出差",
    "12/25-12/27 出差",
    "25-27号出差",
    "周五到周日出差",
    "Trip Jan 19 to Jan 21",
    "Office hours Mon-Fri",
    // A time of another day, not today's.
    "2025年12月25日下午3点的会",
    "2月30日下午3点",
    "上周五下午3点的会",
    "下周 15:00 开会",
    "周末下午3点",
    "Conference Jan 19-21 9am",
    "Call next week 3pm",
    "v2027.1.19",
    "昨天下午3点开会",
    "Yesterday at 3pm meeting",
    "2025年12月25日（周四）下午3点开会",
    "Fri, Jan 19, 2024 at 6pm meeting",
    "去年12月25日下午3点",
    "12月25日 - 27日出差",
    "12月25日-27日（周日）下午3点出差",
    "Trip Jan 19 - 21",
    "Trip Jan 19 to 21",
    "Jan 19-21, 2027 3pm conference",
    "Meet 3pm on Friday-Sunday",
    "Meet 3pm on Jan 19-21",
    // Written on another day.
    "明天（周五）下午3点开会",
    "明天（12月1日）下午3点开会",
    "后天（12月9日）下午3点开会",
    "明天周五下午3点开会",
    "上周五（12月4日）下午3点开会",
    "2027年0月25日下午3点开会",
    "周五下午3点到周日下午3点出差",
    "Trip Jan 19 3pm to Jan 21 4pm",
    "12月25日/27号出差",
    "Jan 19 and 21 3pm conference",
    "Jan 19 / 21 3pm conference",
    "Jan 19 to 21 and Jan 23 3pm conference",
    "12.25下午3点聚会",
    "周一三五健身",
    "周二、周四练琴",
    "周六日加班",
    "今天和明天值班",
    "周五 12.11-12.13 出差",
    "12.25号-12.27号出差",
    "周五 12月17日 聚餐",
    "买 42.5号的鞋",
    // With a dot, what may be a date, an amount or a version.
    "9.30 开会",
    "12.25 圣诞节",
    "12.25 14.20 聚会",
    "9.30-10.30 开会",
    "9.30-14.20 开会",
    "9.30到14.20 开会",
    "Buy gifts 23.12",
    "买菜 14.20元",
    "买菜 14.20 元",
    "奖金 14.20 万",
    "跑步 21.10 公里",
    "面粉 15.50kg",
    "面粉 15.50 kg",
    "预算 13.50-15.50 元",
    "作文得分 17.50/20",
    "买菜 ¥14.20",
    "升级到 14.20.1",
    "升级到 3.14.20",
    "发布 14.20 版",
    "版本 14.20",
    "装 Ubuntu 22.04",
    "14.2 开会",
    "14.60 开会",
  ])("not in %s", (text) => {
    expect(findDue(text, now, "monday")).toBeNull();
  });

  test("一点点 after a day is no time: the day alone", () => {
    expect(read("周五一点点整理")).toEqual({ written: "周五", date: "2026-12-11", time: undefined, rest: "一点点整理" });
  });

  // Read over and over, a table's empty cells would hold up the page for seconds.
  test.each(["12月25日", "25日", "明天", "上周五", "周五到", "周五、", "12月", "2026年", "Jan 19", "next week", "25-", "周一", "第1周", "下周", "两周", "每月1", "每两周", "从明天", "mon"])("long blanks after %s are read past at once", (day) => {
    const text = `${day}${" ".repeat(100_000)}交报告`;
    expect(findDue(text, now, "monday")?.date).toBe(findDue(`${day} 交报告`, now, "monday")?.date);
  });

  // As many as a pasted page can have.
  test.each(["mon wed ", "周一、", "1天后、"])("%s over and over is several days", (days) => {
    expect(findDue(days.repeat(20_000), now, "monday")).toBeNull();
  });

  test("the night's small hours are today's once it is past midnight", () => {
    const late = { today: "2026-12-08", time: "00:30" };
    expect(findDue("今晚1点看球", late, "monday")).toMatchObject({ date: "2026-12-08", time: "01:00" });
    expect(findDue("明晚1点看球", late, "monday")).toMatchObject({ date: "2026-12-10", time: "01:00" });
    for (const text of ["今天凌晨1点看球", "今晚凌晨1点看球"]) expect(findDue(text, late, "monday"), text).toMatchObject({ date: "2026-12-08", time: "01:00" });
  });

  test.each([
    // At 15:28: of no part of the day, the one still to come today.
    ["今天五点", "2026-12-08", "17:00"],
    ["今天5点半接孩子", "2026-12-08", "17:30"],
    ["周二5点交", "2026-12-08", "17:00"],
    ["今天 9:30 开会", "2026-12-08", "21:30"],
    ["今天12点前交", "2026-12-08", "23:59"],
    ["5点接孩子", "2026-12-08", "17:00"],
    ["3:40 开会", "2026-12-08", "15:40"],
    ["今天4点到5点半开会", "2026-12-08", "17:30"],
    // The later one gone by too: of today, that one; or else tomorrow's, as written.
    ["今天2点交", "2026-12-08", "14:00"],
    ["2点交", "2026-12-09", "02:00"],
    // Written as on a clock of 24 hours; noon; and of a day or a part of one said.
    ["9:30 开会", "2026-12-09", "09:30"],
    ["05:00 起床", "2026-12-09", "05:00"],
    ["12点吃饭", "2026-12-09", "12:00"],
    ["明天五点", "2026-12-09", "05:00"],
    ["周五3点", "2026-12-11", "03:00"],
    ["今天早上9点打卡", "2026-12-08", "09:00"],
    ["每天3点吃药", "2026-12-09", "03:00"],
  ])("%s at 15:28", (text, date, time) => {
    expect(findDue(text, { today: "2026-12-08", time: "15:28" }, "monday")).toMatchObject({ date, time });
  });

  test("最早, 最晚, 春晚 and 晚一点 say no part of the day, and 如今 no day", () => {
    expect(read("最晚8点前交")).toMatchObject({ written: "8点前", time: "20:00" });
    expect(read("春晚8点开始")).toMatchObject({ written: "8点", time: "20:00" });
    expect(["晚一点去", "早点睡", "如今天气冷", "前晚8点"].map((text) => findDue(text, now, "monday"))).toEqual([null, null, null, null]);
  });

  test.each([
    "次日8点集合",
    "第二天早上8点出发",
    "婚礼当晚8点彩排",
    "前一天晚上8点收拾行李",
    "补充第3-5点意见",
    // By a name, or by the lunar calendar.
    "元旦早上9点给妈打电话",
    "国庆每天9点打卡",
    "双十一晚上8点付尾款",
    "大年初一早上8点拜年",
    "八月十五晚上8点赏月",
    "农历八月十五日晚上8点赏月",
    "Christmas 9am church",
    "Open gifts 9am on Christmas Day",
    "Black Friday 9am shopping",
    "上周周五下午3点的会",
    "第三周周五下午3点考试",
    "月初早上9点交房租",
    "12月中旬下午3点体检",
    "过两天下午3点取快递",
    "两三天后下午3点取快递",
    "两周后周五下午3点复查",
    "三个月后的1号下午3点还款",
    "Checkup in 2 weeks on Friday 3pm",
    "三个月后勤保障方案",
    "三个月后期制作预算",
    "Pay rent in 3 months on the 1st at 9am",
    "Review in 3 months on the last Friday at 3pm",
    // Several.
    "周六周日加班",
    "Gym mon, wed and fri 7pm",
    "Gym mon wed fri 7pm",
    "1天后、3天后、7天后复习",
    "一到两周后下午3点复查",
    "3-5天后下午3点取快递",
    "12月30日到31日每天9点查岗",
    "下周每天早上7点跑步",
    "下周一到周五每天早上7点跑步",
    "mon-fri every day 9am standup",
    "Run every day from Jan 1 to Jan 5 at 7am",
    "从下个月开始每天9点打卡",
    "每天从下个月开始早上8点吃药",
    "每天从明年开始晚上9点写日记",
    "每天从周一到周五开始早上8点打卡",
    "Check sensors every day starting Monday through Friday at 9am",
    "Review files every week from Jan 1 until Jan 31 at 3pm",
    "从元旦起每天早上8点吃药",
  ])("no day nor time to go by in %s", (text) => {
    expect(findDue(text, now, "monday")).toBeNull();
  });

  test("one written as tomorrow says so, for the hours after midnight", () => {
    for (const text of ["明天交", "明早7点跑步", "明晚聚餐", "Call Ann 3pm tomorrow"]) expect(findDue(text, now, "monday")?.tomorrow, text).toBe(true);
    for (const text of ["后天交", "周三交", "1天后交", "tonight"]) expect(findDue(text, now, "monday"), text).not.toHaveProperty("tomorrow");
  });

  test("only the first counts, and one left as words is passed over, all of it", () => {
    expect(read("明天开会 周五")?.written).toBe("明天");
    const w = findDue("明天下午3点 周五", now, "monday", ["明天下午3点"]);
    expect(w).toMatchObject({ from: 7, date: "2026-12-11" });
  });

  test("an emoji beside it is a character apart, whole", () => {
    expect(read("😀tomorrow 3pm report")).toMatchObject({ written: "tomorrow 3pm", date: "2026-12-09", time: "15:00" });
  });

  test("a while in what is taken is no part of one after it", () => {
    expect(findDue("#每日一小时 2天后下午3点练琴", now, "monday", [], [{ from: 0, to: 6 }])).toMatchObject({ date: "2026-12-10", time: "15:00" });
  });

  test("none is read in what is taken, as a tag", () => {
    const text = "任务 #周五 明天";
    expect(findDue(text, now, "monday", [], [{ from: 3, to: 6 }])).toMatchObject({ from: 7, date: "2026-12-09" });
  });

  test("one so many minutes from now is that minute, past midnight too, and none without the time now", () => {
    expect(findDue("20分钟后", { today: now.today, time: "23:50" }, "monday")).toMatchObject({ date: "2026-12-09", time: "00:10" });
    expect(findDue("20分钟后", { today: now.today }, "monday")).toBeNull();
    expect(findDue("3天后", { today: now.today }, "monday")).toMatchObject({ date: "2026-12-11" });
  });

  test("so many hours from now are as many as the clocks go by, changed or not", () => {
    vi.stubEnv("TZ", "America/New_York");
    onTestFinished(() => void vi.unstubAllEnvs());
    // The clocks go forward an hour at 2:00 on 8 March 2026, and back on 1 November.
    expect(findDue("3小时后起床", { today: "2026-03-08", time: "00:30" }, "monday")).toMatchObject({ date: "2026-03-08", time: "04:30" });
    expect(findDue("3小时后起床", { today: "2026-11-01", time: "00:30" }, "monday")).toMatchObject({ date: "2026-11-01", time: "02:30" });
  });

  test("a time without a day is today's while still to come", () => {
    expect(findDue("10:01", now, "monday")?.date).toBe("2026-12-08");
    expect(findDue("10:01", { today: now.today }, "monday")?.date).toBe("2026-12-09");
  });
});

describe("every so many hours or minutes, written in a title", () => {
  const clock = (text: string, at = now) => {
    const w = findDue(text, at, "monday");
    return w?.repeat ? [text.slice(w.from, w.to), `${w.date} ${w.time}`, `${w.repeat.every} ${w.repeat.unit} ${w.repeat.from}`, without(text, w).trim()] : null;
  };

  test.each([
    ["每4小时收菜", "每4小时", "2026-12-08 14:00", "4 hour done", "收菜"],
    ["收菜 每隔 8 个小时一次", "每隔 8 个小时一次", "2026-12-08 18:00", "8 hour done", "收菜"],
    ["每两个钟头喝水", "每两个钟头", "2026-12-08 12:00", "2 hour done", "喝水"],
    ["每隔90分钟起来走走", "每隔90分钟", "2026-12-08 11:30", "90 minute done", "起来走走"],
    ["每半小时看一眼锅", "每半小时", "2026-12-08 10:30", "30 minute done", "看一眼锅"],
    ["每一个半小时翻一次面", "每一个半小时", "2026-12-08 11:30", "90 minute done", "翻一次面"],
    ["喝水，每小时", "每小时", "2026-12-08 11:00", "1 hour done", "喝水"],
    ["每4小时一片药", "每4小时", "2026-12-08 14:00", "4 hour done", "一片药"],
    ["每4小时2片药", "每4小时", "2026-12-08 14:00", "4 hour done", "2片药"],
    ["每4小时1次滴眼药水", "每4小时1次", "2026-12-08 14:00", "4 hour done", "滴眼药水"],
    ["每2小时 200ml 水", "每2小时", "2026-12-08 12:00", "2 hour done", "200ml 水"],
    ["每4小时1.5片", "每4小时", "2026-12-08 14:00", "4 hour done", "1.5片"],
    // At a time said, the first is then, unless that is gone.
    ["每4小时 15:00 收菜", "每4小时 15:00", "2026-12-08 15:00", "4 hour done", "收菜"],
    ["每4小时 9:00 收菜", "每4小时 9:00", "2026-12-08 14:00", "4 hour done", "收菜"],
    ["明天起每12小时吃药", "明天起每12小时", "2026-12-09 10:00", "12 hour done", "吃药"],
    ["Stretch every 90 minutes", "every 90 minutes", "2026-12-08 11:30", "90 minute done", "Stretch"],
    ["Water every 2 hours", "every 2 hours", "2026-12-08 12:00", "2 hour done", "Water"],
    ["Check the oven every half hour", "every half hour", "2026-12-08 10:30", "30 minute done", "Check the oven"],
  ])("%s", (text, ...want) => {
    expect(clock(text)).toEqual(want);
  });

  test.each(["每2小时500港元的包车", "每4小时2万元的报价", "每 3 小时 1.5 万的场地", "每小时€80", "每小时200元的家教", "每小时一百元", "每小时200", "每小时 80km", "每2小时3次", "每小时五十页", "每12小时制", "每小时喝水", "每5分钟看一次", "每小时三公里", "做4小时题", "练琴一小时", "minutes of every meeting"])("not %s", (text) => {
    expect(clock(text)).toBeNull();
  });

  test("past midnight it is of the next day", () => {
    expect(clock("每4小时收菜", { today: "2026-12-31", time: "22:30" })?.[1]).toBe("2027-01-01 02:30");
  });

  test("a span goes along with the time it is due instead, but not into the day before", () => {
    const at = (time: string) => findDue("每4小时 14:00-15:00 收菜", { today: "2026-12-08", time }, "monday");
    expect(at("10:00")).toMatchObject({ date: "2026-12-08", time: "15:00", starts: "14:00" });
    expect(at("22:30")).toMatchObject({ date: "2026-12-09", time: "02:30", starts: "01:30" });
    const over = at("20:30")!;
    expect([over.date, over.time, over.starts]).toEqual(["2026-12-09", "00:30", undefined]);
  });

  test("a long run of numbers after it is read at once", () => {
    const from = performance.now();
    expect(clock(`每4小时${"十一".repeat(90)}喝水`)?.[1]).toBe("2026-12-08 14:00");
    expect(performance.now() - from).toBeLessThan(200);
  });
});

describe("how often, written in a title", () => {
  // As `repeat` is made of: every so many of a unit, on these days.
  const often = (text: string) => {
    const w = findDue(text, now, "monday");
    if (!w?.repeat) return w && { written: text.slice(w.from, w.to), date: w.date, time: w.time, repeat: undefined, rest: without(text, w).trim() };
    const { every, unit, from, days, nth, ...rest } = w.repeat;
    expect([from, rest]).toEqual(["due", {}]);
    return { written: text.slice(w.from, w.to), date: w.date, time: w.time, repeat: [every, unit, ...(days ? [days] : []), ...(nth ? [{ nth }] : [])], rest: without(text, w).trim() };
  };

  test.each([
    ["每天下午3点吃药", "每天下午3点", "2026-12-08", "15:00", [1, "day"], "吃药"],
    // Gone by today.
    ["每天 9:00 站会", "每天 9:00", "2026-12-09", "09:00", [1, "day"], "站会"],
    ["每天背单词", "每天", "2026-12-08", undefined, [1, "day"], "背单词"],
    ["跑步 每天", "每天", "2026-12-08", undefined, [1, "day"], "跑步"],
    ["每晚10点半睡觉", "每晚10点半", "2026-12-08", "22:30", [1, "day"], "睡觉"],
    ["每两天浇花", "每两天", "2026-12-08", undefined, [2, "day"], "浇花"],
    ["每 3 天 8:00 换水", "每 3 天 8:00", "2026-12-11", "08:00", [3, "day"], "换水"],
    ["每周五开会", "每周五", "2026-12-11", undefined, [1, "week"], "开会"],
    ["每周五下午3点例会", "每周五下午3点", "2026-12-11", "15:00", [1, "week"], "例会"],
    ["每周二 9:00 例会", "每周二 9:00", "2026-12-15", "09:00", [1, "week"], "例会"],
    ["每周五前交周报", "每周五前", "2026-12-11", undefined, [1, "week"], "交周报"],
    ["每个星期天大扫除", "每个星期天", "2026-12-13", undefined, [1, "week"], "大扫除"],
    ["每周一三五健身", "每周一三五", "2026-12-09", undefined, [1, "week", [1, 3, 5]], "健身"],
    ["每周二、周四 19:00 练琴", "每周二、周四 19:00", "2026-12-08", "19:00", [1, "week", [2, 4]], "练琴"],
    ["每周一到周五打卡", "每周一到周五", "2026-12-08", undefined, [1, "week", [1, 2, 3, 4, 5]], "打卡"],
    ["每个工作日 9:30 站会", "每个工作日 9:30", "2026-12-09", "09:30", [1, "week", [1, 2, 3, 4, 5]], "站会"],
    ["每周末给家里打电话", "每周末", "2026-12-12", undefined, [1, "week", [6, 7]], "给家里打电话"],
    ["每周 15:00 例会", "每周 15:00", "2026-12-08", "15:00", [1, "week"], "例会"],
    ["每两周周五复盘", "每两周周五", "2026-12-11", undefined, [2, "week"], "复盘"],
    ["每月5号下午3点对账", "每月5号下午3点", "2027-01-05", "15:00", [1, "month"], "对账"],
    ["每月1号和15号交房租", "每月1号和15号", "2026-12-15", undefined, [1, "month", [1, 15]], "交房租"],
    ["每月30号还款", "每月30号", "2026-12-30", undefined, [1, "month", [30]], "还款"],
    ["每月底对账", "每月底", "2026-12-31", undefined, [1, "month", [31]], "对账"],
    ["每月第一个周一例会", "每月第一个周一", "2027-01-04", undefined, [1, "month", [1], { nth: [1] }], "例会"],
    ["每月最后一个周五聚餐", "每月最后一个周五", "2026-12-25", undefined, [1, "month", [5], { nth: [-1] }], "聚餐"],
    ["每3个月 换滤芯", "每3个月", "2026-12-08", undefined, [3, "month"], "换滤芯"],
    ["每两周一次例会", "每两周一次", "2026-12-08", undefined, [2, "week"], "例会"],
    ["每周一次 20:00 大扫除", "每周一次 20:00", "2026-12-08", "20:00", [1, "week"], "大扫除"],
    ["每月15日报税", "每月15日", "2026-12-15", undefined, [1, "month"], "报税"],
    ["每天都喝水", "每天都", "2026-12-08", undefined, [1, "day"], "喝水"],
    ["Sync every 2 weeks on Friday", "every 2 weeks on Friday", "2026-12-11", undefined, [2, "week"], "Sync"],
    ["每年12月1日续费", "每年12月1日", "2027-12-01", undefined, [12, "month"], "续费"],
    ["Water plants every day", "every day", "2026-12-08", undefined, [1, "day"], "Water plants"],
    ["Standup every weekday at 9:30am", "every weekday at 9:30am", "2026-12-09", "09:30", [1, "week", [1, 2, 3, 4, 5]], "Standup"],
    ["Review every Friday 3pm", "every Friday 3pm", "2026-12-11", "15:00", [1, "week"], "Review"],
    ["Gym every mon, wed and fri", "every mon, wed and fri", "2026-12-09", undefined, [1, "week", [1, 3, 5]], "Gym"],
    ["Meet every Monday to Friday", "every Monday to Friday", "2026-12-08", undefined, [1, "week", [1, 2, 3, 4, 5]], "Meet"],
    ["Meet every week on Mondays and Fridays", "every week on Mondays and Fridays", "2026-12-11", undefined, [1, "week", [1, 5]], "Meet"],
    ["Desk every 2 weeks from Tuesday-Thursday at 9am", "every 2 weeks from Tuesday-Thursday at 9am", "2026-12-09", "09:00", [2, "week", [2, 3, 4]], "Desk"],
    ["Rent every month on the 1st and the 15th", "every month on the 1st and the 15th", "2026-12-15", undefined, [1, "month", [1, 15]], "Rent"],
    ["Payroll every other week", "every other week", "2026-12-08", undefined, [2, "week"], "Payroll"],
    ["Rent every month on the 1st", "every month on the 1st", "2027-01-01", undefined, [1, "month"], "Rent"],
    ["Meds 9pm every day", "9pm every day", "2026-12-08", "21:00", [1, "day"], "Meds"],
    // Every day of those named.
    ["周一到周五每天早上7点跑步", "周一到周五每天早上7点", "2026-12-09", "07:00", [1, "week", [1, 2, 3, 4, 5]], "跑步"],
    ["周六周日每天10点练琴", "周六周日每天10点", "2026-12-12", "10:00", [1, "week", [6, 7]], "练琴"],
    ["工作日每晚8点背单词", "工作日每晚8点", "2026-12-08", "20:00", [1, "week", [1, 2, 3, 4, 5]], "背单词"],
    ["每周一到周五每天早上7点跑步", "每周一到周五每天早上7点", "2026-12-09", "07:00", [1, "week", [1, 2, 3, 4, 5]], "跑步"],
    // From the day said.
    ["从明天开始每天早上7点跑步", "从明天开始每天早上7点", "2026-12-09", "07:00", [1, "day"], "跑步"],
    ["每天从明天开始背单词", "每天从明天开始", "2026-12-09", undefined, [1, "day"], "背单词"],
    ["每周从下周一开始 9:00 跑步", "每周从下周一开始 9:00", "2026-12-14", "09:00", [1, "week"], "跑步"],
    ["1月1日起每周五交周报", "1月1日起每周五", "2027-01-01", undefined, [1, "week"], "交周报"],
    ["Run every day starting tomorrow 7am", "every day starting tomorrow 7am", "2026-12-09", "07:00", [1, "day"], "Run"],
    ["Sync Friday every 2 weeks 3pm", "Friday every 2 weeks 3pm", "2026-12-11", "15:00", [2, "week"], "Sync"],
    // How often said last.
    ["Pay rent on the 1st every month", "on the 1st every month", "2027-01-01", undefined, [1, "month"], "Pay rent"],
    ["Pay on the 1st and 15th of each month", "on the 1st and 15th of each month", "2026-12-15", undefined, [1, "month", [1, 15]], "Pay"],
    ["Reconcile on the last day of every month", "on the last day of every month", "2026-12-31", undefined, [1, "month", [31]], "Reconcile"],
    ["Board first Monday of every month 10am", "first Monday of every month 10am", "2027-01-04", "10:00", [1, "month", [1], { nth: [1] }], "Board"],
  ])("%s", (text, written, date, time, repeat, rest) => {
    expect(often(text)).toEqual({ written, date, time, repeat, rest });
  });

  // Names, how many times, and what tells of something else.
  test.each(["每日一题", "每周例会", "每周总结 PPT", "每周三次健身", "每周三天居家", "每周三到五次运动", "每周一两次锻炼", "每周一、两次跑步", "每周一小时学习", "每周五公里", "每周一 2 次训练", "每两周三次", "每月10号到15号出差", "每周日报", "每月账单", "每年体检报告", "工作日志", "统计每天的开销", "记录每天用量", "每个人都看一遍", "everyday carry", "每周"])("none in %s", (text) => {
    expect(findDue(text === "每周" ? "写每周计划" : text, now, "monday")).toBeNull();
  });

  test("a day written counts before one that only says how often, which a time alone does not", () => {
    expect(often("通知：每天都要登记，12月25日截止")).toMatchObject({ written: "12月25日", repeat: undefined });
    expect(often("每天 背单词 21:00")).toMatchObject({ written: "每天", repeat: [1, "day"] });
  });
});

describe("a span written in a title", () => {
  const span = (text: string) => {
    const w = findDue(text, now, "monday");
    return w && { written: text.slice(w.from, w.to), date: w.date, starts: w.starts, time: w.time };
  };

  test.each([
    ["14:00-15:00 开会", "14:00-15:00", "2026-12-08", "14:00", "15:00"],
    ["评审 14:00–15:00", "14:00–15:00", "2026-12-08", "14:00", "15:00"],
    ["14:00 ~ 15:00 面试", "14:00 ~ 15:00", "2026-12-08", "14:00", "15:00"],
    ["下午3点到4点开会", "下午3点到4点", "2026-12-08", "15:00", "16:00"],
    ["上午11点到下午1点 午餐", "上午11点到下午1点", "2026-12-08", "11:00", "13:00"],
    ["今晚8点到10点看球", "今晚8点到10点", "2026-12-08", "20:00", "22:00"],
    ["今晚10点到12点看球", "今晚10点到12点", "2026-12-08", "22:00", "23:59"],
    // From midnight on, the day after.
    ["今晚12点到2点施工", "今晚12点到2点", "2026-12-09", "00:00", "02:00"],
    ["夜里3点到5点停水", "夜里3点到5点", "2026-12-09", "03:00", "05:00"],
    // In short.
    ["下午3-5点开会", "下午3-5点", "2026-12-08", "15:00", "17:00"],
    ["周五晚上七到九点上课", "周五晚上七到九点", "2026-12-11", "19:00", "21:00"],
    ["Meeting 3-5pm", "3-5pm", "2026-12-08", "15:00", "17:00"],
    ["Meeting 11:30-1pm", "11:30-1pm", "2026-12-08", "11:30", "13:00"],
    ["Watch it tonight 1-2am", "tonight 1-2am", "2026-12-09", "01:00", "02:00"],
    ["Watch it 12-2am tonight", "12-2am tonight", "2026-12-09", "00:00", "02:00"],
    // Of no part of the day, as a time alone.
    ["3点到4点半 打球", "3点到4点半", "2026-12-08", "15:00", "16:30"],
    ["两点到三点 午休", "两点到三点", "2026-12-08", "14:00", "15:00"],
    ["周五 14:00–15:30 例会", "周五 14:00–15:30", "2026-12-11", "14:00", "15:30"],
    ["明天下午3点到5点培训", "明天下午3点到5点", "2026-12-09", "15:00", "17:00"],
    ["Meeting 3pm-4pm", "3pm-4pm", "2026-12-08", "15:00", "16:00"],
    ["Call 3pm to 4pm", "3pm to 4pm", "2026-12-08", "15:00", "16:00"],
    ["14.00-15.30 开会", "14.00-15.30", "2026-12-08", "14:00", "15:30"],
    ["周五 9.30-10.30 例会", "周五 9.30-10.30", "2026-12-11", "09:30", "10:30"],
    ["下午3.20到4.40 开会", "下午3.20到4.40", "2026-12-08", "15:20", "16:40"],
  ])("%s", (text, written, date, starts, time) => {
    expect(span(text)).toEqual({ written, date, starts, time });
  });

  test.each([
    // Going on, it is today's, of whichever part of the day; over, tomorrow's.
    ["9点到10点 晨会", "09:30", "2026-12-08", "09:00", "10:00"],
    ["4点到5点 开会", "16:30", "2026-12-08", "16:00", "17:00"],
    ["下午3点到5点 开会", "16:30", "2026-12-08", "15:00", "17:00"],
    ["下午3点到5点 开会", "17:00", "2026-12-09", "15:00", "17:00"],
    ["每周二下午3点到5点 开会", "16:30", "2026-12-08", "15:00", "17:00"],
    ["今晚12点到2点施工", "00:30", "2026-12-08", "00:00", "02:00"],
  ])("%s at %s", (text, time, date, starts, ends) => {
    expect(findDue(text, { today: "2026-12-08", time }, "monday")).toMatchObject({ date, starts, time: ends });
  });

  test("one ending no later than it starts, or the next day, is read as nothing, not even its start", () => {
    expect(span("15:00-14:00 开会")).toBeNull();
    expect(span("晚上10点到2点 夜车")).toBeNull();
    expect(span("22:00到次日6:00 停机")).toBeNull();
  });

  test("a time followed by 到 and no other time is a time alone", () => {
    expect(span("3点到公司")).toEqual({ written: "3点", date: "2026-12-08", starts: undefined, time: "15:00" });
    expect(span("三点到四楼")).toEqual({ written: "三点", date: "2026-12-08", starts: undefined, time: "15:00" });
  });
});
