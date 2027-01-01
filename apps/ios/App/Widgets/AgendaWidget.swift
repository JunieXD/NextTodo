import SwiftUI
import WidgetKit

extension Shown {
    /// What is overdue, and what each day lists from today on, by date: what is open still, and the later times of what repeats; as the
    /// HarmonyOS card's `dated`. What was due on the days before the list was made and is open still is overdue by now.
    func dated(_ now: Date) -> (overdue: [AgendaTask], days: [String: [AgendaTask]]) {
        guard let list, let agenda = list.agenda else { return ([], [:]) }
        let today = DayLabels.iso(now)
        let shows = { (t: AgendaTask) in has(t.folder) && (t.later == true || !state.hides(t.id, t.time, from: list.seq)) }
        let listed = agenda.overdue.filter(shows)
        var overdue = listed.filter { ($0.due?.date ?? "") < today }
        var days: [String: [AgendaTask]] = [:]
        for t in listed where (t.due?.date ?? "") >= today { days[t.due!.date, default: []].append(t) }
        for day in agenda.days {
            let tasks = day.tasks.filter { shows($0) && (day.date >= today || $0.later != true) }
            if day.date >= today {
                days[day.date, default: []] += tasks
            } else {
                // Once due, once, a span over several of the days too.
                overdue += tasks.filter { t in (t.due?.date ?? "") < today && !overdue.contains { $0.id == t.id } }
                days[day.date] = tasks
            }
        }
        return (overdue, days)
    }

    /// As what is due today falls due.
    var agendaChanges: [Date] { dated(Date()).days[DayLabels.iso(Date())]?.compactMap { t in t.later == true ? nil : t.due.flatMap { deadline($0.dated) } } ?? [] }
}

/// “日程” (docs/ios.md#小组件): what is due in the 7 days from today, by day.
struct AgendaView: View {
    @ScaledMetric private var scale: CGFloat = 1
    let at: Moment
    let family: WidgetFamily
    let dark: Bool

    init(at: Moment, family: WidgetFamily, dark: Bool) { (self.at, self.family, self.dark) = (at, family, dark) }

    private static let days = 7

    private enum Item: Identifiable {
        case heading(String, overdue: Bool)
        case row(AgendaTask, on: String?)

        var id: String {
            switch self {
            case let .heading(text, _): text
            case let .row(t, on): "\(t.id) \(on ?? "") \(t.laterDue ?? "")"
            }
        }

        var height: CGFloat { if case .heading = self { 20 } else { 25 } }
    }

    var body: some View {
        let shown = at.shown
        let inks = Inks(palettes: shown.palettes, dark: dark)
        let items = items
        Framed(at: at, inks: inks, opens: URL(string: "nexttodo://calendar")!) {
            GeometryReader { space in
                let head = 23 * scale
                VStack(alignment: .leading, spacing: 0) {
                    Header(title: shown.name ?? shown.words.today(at.date), words: shown.words, inks: inks, family: family).frame(height: head, alignment: .top)
                    if items.isEmpty { Note(text: shown.words("nothing_due_in_days", Self.days), inks: inks) }
                    ForEach(fitting(items, space.size.height - head)) { item in
                        Group {
                            switch item {
                            case let .heading(text, overdue): Text(text).sized(12, .semibold).foregroundColor(inks(overdue ? "error" : "primary")).padding(.bottom, 1).frame(maxHeight: .infinity, alignment: .bottom)
                            case let .row(t, on): row(t, on, inks)
                            }
                        }.frame(height: item.height * scale)
                    }
                    Spacer(minLength: 0)
                }
            }
        }
    }

    private var items: [Item] {
        let shown = at.shown, now = at.date
        let (overdue, days) = shown.dated(now)
        let dates = (0..<Self.days).map { DayLabels.iso(here.date(byAdding: .day, value: $0, to: now)!) }
        return ([nil] + dates).flatMap { date -> [Item] in
            let tasks = date.map { days[$0] ?? [] } ?? overdue
            return tasks.isEmpty ? [] : [.heading(shown.words.heading(date, now), overdue: date == nil)] + tasks.map { .row($0, on: date) }
        }
    }

    /// The first of `items` there is `room` for, none of them a heading with nothing under it.
    private func fitting(_ items: [Item], _ room: CGFloat) -> [Item] {
        var (left, taken) = (room, [Item]())
        for item in items {
            left -= item.height * scale
            guard left >= 0 else { break }
            taken.append(item)
        }
        if case .heading = taken.last { taken.removeLast() }
        return taken
    }

    private func row(_ t: AgendaTask, _ on: String?, _ all: Inks) -> some View {
        let shown = at.shown, small = family == .systemSmall
        let inks = Inks(palettes: shown.palettes, dark: dark, faded: t.mine == false)
        let ready = t.status == "ready" && t.later != true
        let late = t.later != true && (t.due.flatMap { deadline($0.dated) }.map { $0 <= at.date } ?? false)
        // Under its day, the time alone; what is overdue, on which day it was due, where there is room.
        let due = if let on { t.timeDue.flatMap { shown.words.time($0, on: on, at.date, short: small) } } else { small ? nil : t.due.map { shown.words.label($0, at.date, counted: shown.counted(t.tags)) } }
        return Row(task: t.id, title: t.title, time: t.time, folder: t.folder, waiting: !ready, ticks: ready && t.editable != false, badges: t.badges, due: due, dueColor: late ? all("error") : inks("onSurfaceVariant"), inks: inks, family: family)
    }
}
