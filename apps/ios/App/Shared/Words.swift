import Foundation

/// How the widgets say things (`Widgets.xcstrings`), in the app's language `language`: due dates as the web app writes them (`apps/web/src/domain/dates.ts`), as
/// `Due.kt` on Android.
struct Words {
    let language: String
    private let bundle: Bundle

    init(_ state: WidgetState) {
        let system = Locale(identifier: Locale.preferredLanguages.first ?? "en").language.languageCode?.identifier ?? "en"
        let named = { (code: String) in Bundle.main.localizations.first { Locale(identifier: $0).language.languageCode?.identifier == code } }
        language = [state.language, system].compactMap { $0 }.first { named($0) != nil } ?? "en"
        bundle = Bundle.main.path(forResource: named(language) ?? "en", ofType: "lproj").flatMap(Bundle.init(path:)) ?? .main
    }

    func callAsFunction(_ key: String, _ args: CVarArg...) -> String {
        String(format: bundle.localizedString(forKey: key, value: nil, table: "Widgets"), locale: locale, arguments: args)
    }

    private var locale: Locale { Locale(identifier: language) }

    private func written(_ date: Date, _ template: String) -> String {
        let format = DateFormatter()
        format.locale = locale
        format.timeZone = here.timeZone
        format.setLocalizedDateFormatFromTemplate(template)
        return format.string(from: date)
    }

    /// `11月20日`, `Nov 20`; with the year when it is not `now`'s.
    func day(_ date: Date, _ now: Date) -> String { written(date, here.isDate(date, equalTo: now, toGranularity: .year) ? "MMMd" : "yMMMd") }
    /// `周三`, `Wed`.
    func weekday(_ date: Date) -> String { written(date, "EEE") }
    /// `1月`, `Jan`.
    func month(_ date: Date) -> String { written(date, "MMM") }
    /// Today, `1月6日 周三`, `Wed, Jan 6`.
    func today(_ now: Date) -> String { self("date_weekday", weekday(now), day(now, now)) }
    /// One letter each, from Sunday or Monday on; `周一` where that isn't told apart.
    func weekdays(sunday: Bool) -> [String] {
        // 2026-11-01 is a Sunday.
        let from = here.date(from: DateComponents(year: 2026, month: 11, day: sunday ? 1 : 2))!
        return (0..<7).map { written(here.date(byAdding: .day, value: $0, to: from)!, language == "zh" ? "EEEEE" : "EEE") }
    }

    /// `今天 18:00`, `明天`, `周五`, `11月20日 18:00` for `due`; with `counted` (“倒数日”), past tomorrow and before yesterday `剩余 20 天`,
    /// `逾期 3 天`; one with a span from its start, `周一 14:00–15:00`, `12月1日–15日`. Its first letter in capitals, as it stands alone.
    func label(_ due: Due, _ now: Date, counted: Bool = false) -> String {
        let text = within(due, now, counted: counted)
        return text.prefix(1).uppercased() + text.dropFirst()
    }

    private func within(_ due: Due, _ now: Date, counted: Bool) -> String {
        let days = away(due.date, now)
        if counted, days > 1 || days < -1 { return self(days > 0 ? "left" : "overdue_by", self("days", abs(days))) }
        let end = moment(due.dated, now)
        guard let from = due.from else { return end }
        let start = moment(from, now)
        // The end on the day it starts as its time alone, in the month of a start written by its date as its day.
        if from.date == due.date { return "\(start)–\(due.time ?? "")" }
        guard let begins = DayLabels.day(from.date), let ends = DayLabels.day(due.date), !(-1...1).contains(away(from.date, now)), !thisWeek(away(from.date, now), now),
              here.isDate(begins, equalTo: ends, toGranularity: .month) else { return "\(start)–\(end)" }
        return "\(start)–\(written(ends, "d"))\(due.time.map { " \($0)" } ?? "")"
    }

    private func away(_ date: String, _ now: Date) -> Int {
        DayLabels.day(date).flatMap { here.dateComponents([.day], from: here.startOfDay(for: now), to: $0).day } ?? 0
    }

    private func thisWeek(_ days: Int, _ now: Date) -> Bool {
        // Monday is 1, Sunday 7.
        let weekday = (here.component(.weekday, from: now) + 5) % 7 + 1
        return days >= 2 && days < 8 - weekday
    }

    private func moment(_ due: Dated, _ now: Date) -> String {
        let (days, at) = (away(due.date, now), due.time.map { " \($0)" } ?? "")
        switch days {
        case 0: return self("due_today", at)
        case -1: return self("due_yesterday", at)
        case 1: return self("due_tomorrow", at)
        default:
            guard let date = DayLabels.day(due.date) else { return due.date }
            return (thisWeek(days, now) ? weekday(date) : day(date, now)) + at
        }
    }

    /// What the list of the day `on` writes for `due` under the day's name: its time alone, or a span's within the day, `14:00–15:00`; a span
    /// over more days as `label` does. `short`, when it starts, or of a span over more days what is on that day, `22:00–`, `–02:00`. None for a
    /// date alone.
    func time(_ due: Due, on day: String, _ now: Date, short: Bool) -> String? {
        guard let from = due.from else { return due.time }
        if from.date == due.date { return short ? from.time : "\(from.time ?? "")–\(due.time ?? "")" }
        guard short else { return label(due, now) }
        return day == from.date ? from.time.map { "\($0)–" } : day == due.date ? due.time.map { "–\($0)" } : nil
    }

    /// `已逾期` over what is overdue, `今天`, `明天`, then `周日 11月22日`.
    func heading(_ date: String?, _ now: Date) -> String {
        guard let date, let at = DayLabels.day(date) else { return self("overdue") }
        switch away(date, now) {
        case 0: return self("today")
        case 1: return self("tomorrow")
        default: return self("weekday_date", weekday(at), day(at, now))
        }
    }
}
