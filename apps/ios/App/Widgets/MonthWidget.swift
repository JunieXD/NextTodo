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
    private static let line: CGFloat = 12.5

    var body: some View {
        // Added from here, it is due today; or goes into the folder shown.
        let today = "nexttodo://calendar/month/\(Ask(.month, at: at.date).today)", add = shown.folder == nil ? URL(string: today + "?add")! : shown.addsTo
        Framed(at: at, inks: inks, opens: URL(string: today)!) {
            GeometryReader { space in
                let weeks = at.month?.weeks ?? [], month = at.month?.title ?? ""
                let high = (space.size.height - Self.head - Self.names) / CGFloat(max(1, weeks.count))
                VStack(spacing: 0) {
                    Header(title: shown.name.map { "\(month) · \($0)" } ?? month, add: add, words: shown.words, inks: inks, family: .systemLarge).frame(height: Self.head, alignment: .top)
                    HStack(spacing: 0) {
                        ForEach(Array((at.month?.weekdays ?? []).enumerated()), id: \.offset) { _, name in
                            Text(name).font(.system(size: 10)).foregroundColor(inks("onSurfaceVariant")).frame(maxWidth: .infinity)
                        }
                    }.frame(height: Self.names, alignment: .top)
                    ForEach(Array(weeks.enumerated()), id: \.offset) { _, w in week(w, space.size.width / 7, high) }
                }
            }
        }
    }

    private func week(_ w: SaidMonth.Week, _ wide: CGFloat, _ high: CGFloat) -> some View {
        let lines = max(0, Int((high - Self.number - 1) / Self.line))
        // As on Android (docs/android/widgets.md#月历): none where a day has room for a line only, and the last line for how many more there are.
        let bars = lines > 1 ? w.bars : []
        return ZStack(alignment: .topLeading) {
            ForEach(0..<7, id: \.self) { i in
                Link(destination: URL(string: "nexttodo://calendar/month/\(w.days[i].date)")!) { day(w.days[i], bars.filter { $0.a <= i && i <= $0.b }, lines) }.frame(width: wide, height: high, alignment: .top).offset(x: CGFloat(i) * wide)
            }
            ForEach(Array(bars.filter { $0.lane < lines - 1 }.enumerated()), id: \.offset) { _, b in
                block(b.text, b.path, b.mine, b.state).frame(width: CGFloat(b.b - b.a + 1) * wide - 2, height: Self.line - 1).offset(x: CGFloat(b.a) * wide + 1, y: 1 + Self.number + CGFloat(b.lane) * Self.line)
            }
        }
        .frame(width: 7 * wide, height: high, alignment: .topLeading)
        .overlay(alignment: .top) { inks("divider").frame(height: 0.5) }
    }

    /// A day, `over` it those of the week's bars that go across it.
    private func day(_ day: SaidMonth.Day, _ over: [SaidMonth.Bar], _ lines: Int) -> some View {
        let inMonth = day.inMonth
        let taken = over.filter { $0.lane < lines - 1 }.map { $0.lane + 1 }.max() ?? 0, hidden = over.filter { $0.lane >= lines - 1 }.count
        let titles = lines == 1 ? day.all.map { [$0] } ?? day.titles : day.titles.filter { $0.across != true }, left = lines - taken
        let fits = titles.count + hidden <= left ? titles.count : max(0, left - 1)
        let more = lines == 0 ? 0 : titles.count - fits + hidden
        return VStack(spacing: 0) {
            HStack(spacing: day.holiday == nil ? 2 : 0.5) {
                Text(verbatim: "\(day.number)").font(.system(size: 12, weight: day.today ? .semibold : .regular)).monospacedDigit()
                    .foregroundColor(day.today ? inks("onPrimary") : inks(inMonth ? "onSurface" : "outline")).frame(width: 16, height: 16)
                    .background { if day.today { Circle().fill(ground(inks("primary"))) } }
                // Beside its number: a tag marked on the month that something due then has, or else a plugin's mark, before the festival, the solar term
                // or the lunar day.
                if let note = day.note {
                    Cut(text: note.text, size: 8).foregroundColor(!inMonth ? inks("outline") : note.tag.map(inks.tag) ?? note.color.map(inks.badge) ?? inks(note.festive ? "primary" : "onSurfaceVariant"))
                }
                if let holiday = day.holiday {
                    Text(shown.words(holiday == "off" ? "day_off_mark" : "workday_mark")).font(.system(size: 6.5, weight: .semibold)).foregroundColor(inks(holiday == "off" ? "onPrimary" : "onWarn"))
                        .frame(width: 9.5, height: 9.5).background(Circle().fill(ground(inks(holiday == "off" ? "primary" : "warn")))).opacity(inMonth ? 1 : 0.6)
                }
            }.frame(height: Self.number)
            Color.clear.frame(height: CGFloat(taken) * Self.line)
            ForEach(Array(titles.prefix(fits).enumerated()), id: \.offset) { _, t in block(t.text, t.path, t.mine, t.state).frame(height: Self.line - 1).padding(.bottom, 1) }
            if more > 0 { Text(verbatim: "+\(more)").font(.system(size: 9)).foregroundColor(inks("onSurfaceVariant")).frame(height: Self.line - 1) }
        }
        .padding(.horizontal, 1).padding(.top, 1).contentShape(Rectangle())
    }

    /// The ground of what is written in a colour of its own; faint where the system draws all in one.
    private func ground(_ color: Color) -> Color { mode == .fullColor ? color : color.opacity(0.25) }

    private func block(_ text: String, _ path: String?, _ mine: Bool, _ state: SaidMonth.State) -> some View {
        let colors = Inks(palettes: shown.palettes, dark: dark, faded: !mine).block(state, path)
        return Cut(text: text, size: 9, struck: state == .done).foregroundColor(colors.text).padding(.horizontal, 2)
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
