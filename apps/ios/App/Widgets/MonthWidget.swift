import SwiftUI
import WidgetKit

/// “月历” (docs/ios.md#小组件): this month's weeks, and on their days the titles of what is due then, what has ended among them.
struct MonthView: View {
    @Environment(\.widgetRenderingMode) private var mode
    let at: Moment
    let dark: Bool

    init(at: Moment, dark: Bool) { (self.at, self.dark) = (at, dark) }

    private var shown: Shown { at.shown }
    private var inks: Inks { Inks(palettes: shown.palettes, dark: dark) }

    private static let head: CGFloat = 26
    private static let names: CGFloat = 16
    /// A day's number, and a title under it.
    private static let number: CGFloat = 18
    private static let line: CGFloat = 13

    var body: some View {
        // Added from here, it is due today; or goes into the folder shown.
        let today = "nexttodo://calendar/month/\(DayLabels.iso(at.date))", add = shown.folder == nil ? URL(string: today + "?add")! : shown.addsTo
        Framed(at: at, inks: inks, opens: URL(string: today)!) {
            GeometryReader { space in
                let weeks = weeks
                let high = (space.size.height - Self.head - Self.names) / CGFloat(weeks.count)
                VStack(spacing: 0) {
                    Header(title: shown.name.map { "\(shown.words.month(at.date)) · \($0)" } ?? shown.words.month(at.date), add: add, words: shown.words, inks: inks, family: .systemLarge).frame(height: Self.head, alignment: .top)
                    HStack(spacing: 0) {
                        ForEach(Array(shown.words.weekdays(sunday: sunday).enumerated()), id: \.offset) { _, name in
                            Text(name).font(.system(size: 10)).foregroundColor(inks("onSurfaceVariant")).frame(maxWidth: .infinity)
                        }
                    }.frame(height: Self.names, alignment: .top)
                    ForEach(weeks) { week($0, space.size.width / 7, high) }
                }
            }
        }
    }

    private var sunday: Bool { shown.days?.weekStart == "sunday" }

    /// A task on a day, or on those from one to another, and whether it has ended then; `time`, when it starts, or else is due.
    private struct OnDay: Identifiable {
        let task: AgendaTask
        let ended: Bool
        let from: String
        let to: String
        let time: String?

        var id: String { "\(task.id) \(from) \(to) \(ended)" }
    }

    private struct Week: Identifiable {
        let days: [Date]
        let dates: [String]
        /// Those over several days, by line: each in the first free on all its days, those starting first on top.
        var across: [(OnDay, line: Int, a: Int, b: Int)] = []
        var titles: [[OnDay]] = Array(repeating: [], count: 7)
        /// The tag written with each day: of those marked on the month, in the order the settings have them, the first something due then has,
        /// not given up.
        var tags: [String?] = Array(repeating: nil, count: 7)

        var id: String { dates[0] }
        func lines(on day: Int) -> Int { across.filter { $0.a <= day && day <= $0.b }.map { $0.line + 1 }.max() ?? 0 }
    }

    private var weeks: [Week] {
        let month = here.date(from: here.dateComponents([.year, .month], from: at.date))!
        let first = DayLabels.firstShown(of: month, sunday: sunday)
        let last = here.date(byAdding: DateComponents(month: 1, day: -1), to: month)!
        let count = here.dateComponents([.day], from: first, to: last).day! / 7 + 1
        let on = onDays
        return (0..<count).map { w in
            let days = (0..<7).map { here.date(byAdding: .day, value: 7 * w + $0, to: first)! }
            var week = Week(days: days, dates: days.map(DayLabels.iso))
            var ends: [Int] = []
            let spans = on.filter { $0.from < $0.to && $0.from <= week.dates[6] && $0.to >= week.dates[0] }.sorted { $0.from != $1.from ? $0.from < $1.from : $0.to > $1.to }
            for s in spans {
                let a = week.dates.firstIndex(of: s.from) ?? 0, b = week.dates.firstIndex(of: s.to) ?? 6
                let line = ends.firstIndex { $0 < a } ?? ends.count
                if line == ends.count { ends.append(b) } else { ends[line] = b }
                week.across.append((s, line, a, b))
            }
            for i in 0..<7 {
                week.titles[i] = on.filter { $0.from == $0.to && $0.to == week.dates[i] }.sorted(by: before)
                let tags = Set(on.filter { $0.to == week.dates[i] && ($0.task.status != "dropped" || $0.task.doneOn != nil) }.flatMap { $0.task.tags ?? [] })
                week.tags[i] = shown.days?.marks?.first(where: tags.contains)
            }
            return week
        }
    }

    /// Those with a time first, by it; those that have ended last.
    private func before(_ x: OnDay, _ y: OnDay) -> Bool {
        x.ended != y.ended ? y.ended : (x.time ?? "99") < (y.time ?? "99")
    }

    /// All the lists have, each time once: from the day its span starts to the day it is due, one due at midnight the day before.
    private var onDays: [OnDay] {
        guard let list = shown.list, let agenda = list.agenda else { return [] }
        var seen = Set<String>()
        let all = agenda.overdue.map { ($0, false, nil as String?) } + agenda.days.flatMap { day in day.tasks.map { ($0, false, day.date) } + (day.done ?? []).map { ($0, true, day.date) } }
        return all.filter { shown.has($0.0.folder) }.compactMap { task, listedEnded, date in
            // Done from a widget since, it has ended too.
            let ended = listedEnded || (task.later != true && shown.state.hides(task.id, task.time, from: list.seq))
            // A time of a repeating one done, on the day it was due alone.
            let done = task.doneOn == nil ? nil : date.map { day in Due(date: day, time: task.due?.time, from: task.due?.from.flatMap { $0.date == day ? $0 : nil }) }
            let due = done ?? task.timeDue ?? date.map { Due(date: $0) }
            guard let due, let day = DayLabels.day(due.date) else { return nil }
            let to = due.time == "00:00" && due.from != nil ? DayLabels.iso(here.date(byAdding: .day, value: -1, to: day)!) : due.date
            let on = OnDay(task: task, ended: ended, from: min(due.from?.date ?? to, to), to: to, time: due.from.map(\.time) ?? due.time)
            return seen.insert(on.id).inserted ? on : nil
        }
    }

    private func week(_ w: Week, _ wide: CGFloat, _ high: CGFloat) -> some View {
        let lines = max(0, Int((high - Self.number - 1) / Self.line))
        return ZStack(alignment: .topLeading) {
            ForEach(0..<7, id: \.self) { i in
                Link(destination: URL(string: "nexttodo://calendar/month/\(w.dates[i])")!) { day(w, i, lines) }.frame(width: wide, height: high, alignment: .top).offset(x: CGFloat(i) * wide)
            }
            ForEach(w.across.filter { $0.line < lines }, id: \.0.id) { s, line, a, b in
                block(s).frame(width: CGFloat(b - a + 1) * wide - 2, height: Self.line - 1).offset(x: CGFloat(a) * wide + 1, y: 1 + Self.number + CGFloat(line) * Self.line)
            }
        }
        .frame(width: 7 * wide, height: high, alignment: .topLeading)
        .overlay(alignment: .top) { inks("divider").frame(height: 0.5) }
    }

    private func day(_ w: Week, _ i: Int, _ lines: Int) -> some View {
        let date = w.dates[i], today = date == DayLabels.iso(at.date)
        let inMonth = here.isDate(w.days[i], equalTo: at.date, toGranularity: .month)
        let label = shown.days?.day(date)
        let taken = min(w.lines(on: i), lines), hidden = w.across.filter { $0.line >= lines && $0.a <= i && i <= $0.b }.count
        let titles = w.titles[i], left = lines - taken
        let fits = titles.count + hidden <= left || left == 0 ? min(titles.count, left) : max(0, left - 1)
        let more = titles.count - fits + hidden
        return VStack(spacing: 0) {
            HStack(spacing: label?.holiday == nil ? 2 : 0.5) {
                Text(verbatim: "\(here.component(.day, from: w.days[i]))").font(.system(size: 12, weight: today ? .semibold : .regular)).monospacedDigit()
                    .foregroundColor(today ? inks("onPrimary") : inks(inMonth ? "onSurface" : "outline")).frame(width: 16, height: 16)
                    .background { if today { Circle().fill(ground(inks("primary"))) } }
                note(w.tags[i], shown.list?.agenda?.pluginMarks?.first { $0.date == date }, label?.note == true, label?.text, inMonth)
                if let holiday = label?.holiday {
                    Text(shown.words(holiday == "off" ? "day_off_mark" : "workday_mark")).font(.system(size: 6.5, weight: .semibold)).foregroundColor(inks(holiday == "off" ? "onPrimary" : "onWarn"))
                        .frame(width: 9.5, height: 9.5).background(Circle().fill(ground(inks(holiday == "off" ? "primary" : "warn")))).opacity(inMonth ? 1 : 0.6)
                }
            }.frame(height: Self.number)
            Color.clear.frame(height: CGFloat(taken) * Self.line)
            ForEach(titles.prefix(fits)) { block($0).frame(height: Self.line - 1).padding(.bottom, 1) }
            if more > 0, left > 0 { Text(verbatim: "+\(more)").font(.system(size: 9)).foregroundColor(inks("onSurfaceVariant")).frame(height: Self.line - 1) }
        }
        .padding(.horizontal, 1).padding(.top, 1).contentShape(Rectangle())
    }

    /// Beside a day's number: a tag marked on the month that something due then has, or else a plugin's mark, before the festival, the solar term
    /// or the lunar day.
    @ViewBuilder private func note(_ tag: String?, _ mark: Agenda.Mark?, _ festive: Bool, _ day: String?, _ inMonth: Bool) -> some View {
        if let text = tag ?? mark?.text ?? day, !text.isEmpty {
            Cut(text: text, size: 8).foregroundColor(!inMonth ? inks("outline") : tag.map(inks.tag) ?? mark.map { inks.badge($0.color) } ?? inks(festive ? "primary" : "onSurfaceVariant"))
        }
    }

    /// The ground of what is written in a colour of its own; faint where the system draws all in one.
    private func ground(_ color: Color) -> Color { mode == .fullColor ? color : color.opacity(0.25) }

    private func block(_ on: OnDay) -> some View {
        let t = on.task
        let late = t.due.flatMap { deadline($0.dated) }.map { $0 <= at.date } ?? false
        let state: Inks.BlockState = on.ended ? .ended : t.later == true ? .later : late ? .overdue : t.status == "ready" ? .ready : .waiting
        let colors = Inks(palettes: shown.palettes, dark: dark, faded: t.mine == false).block(state, t.folder)
        return Cut(text: t.title, size: 9, struck: on.ended).foregroundColor(colors.text).padding(.horizontal, 2)
            .frame(maxWidth: .infinity, maxHeight: .infinity).background(RoundedRectangle(cornerRadius: 3).fill(ground(colors.ground)))
    }
}

/// A line of text in the middle of its room, or from its start and cut off where it has more: with so little, `…` would take the most of it.
private struct Cut: View {
    let text: String
    let size: CGFloat
    var struck = false

    var body: some View {
        let line = Text(text).font(.system(size: size)).strikethrough(struck).lineLimit(1).fixedSize()
        ViewThatFits(in: .horizontal) {
            line
            Color.clear.overlay(alignment: .leading) { line }.clipped()
        }
    }
}
