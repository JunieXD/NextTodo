import SwiftUI
import WidgetKit

/// “日程” (docs/ios.md#小组件): what is due in the 7 days from today, by day.
struct AgendaView: View {
    @ScaledMetric private var scale: CGFloat = 1
    let at: Moment
    let family: WidgetFamily
    let dark: Bool

    init(at: Moment, family: WidgetFamily, dark: Bool) { (self.at, self.family, self.dark) = (at, family, dark) }

    private enum Item: Identifiable {
        case heading(String, overdue: Bool)
        case row(SaidTask, under: String, overdue: Bool)

        var id: String {
            switch self {
            case let .heading(text, _): text
            case let .row(t, day, _): "\(day) \(t.id)"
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
                    if let nothing = at.list?.nothing { Note(text: nothing, inks: inks) }
                    ForEach(fitting(items, space.size.height - head)) { item in
                        Group {
                            switch item {
                            case let .heading(text, overdue): Text(text).sized(12, .semibold).foregroundColor(inks(overdue ? "error" : "primary")).padding(.bottom, 1).frame(maxHeight: .infinity, alignment: .bottom)
                            // In a small one, under its day, the time alone, and of what is overdue nothing.
                            case let .row(t, _, overdue): Row(task: t, whens: family != .systemSmall ? t.whens : overdue ? [] : [t.due?.short].compactMap { $0 }, inks: inks, family: family)
                            }
                        }.frame(height: item.height * scale)
                    }
                    Spacer(minLength: 0)
                }
            }
        }
    }

    private var items: [Item] {
        (at.list?.groups ?? []).flatMap { group -> [Item] in
            let title = group.title ?? ""
            return [.heading(title, overdue: group.overdue)] + group.rows.map { .row($0, under: title, overdue: group.overdue) }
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
}
