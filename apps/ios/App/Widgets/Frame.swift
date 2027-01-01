import SwiftUI
import WidgetKit

/// Text of `size` points, larger or smaller as the phone's text is set to be.
private struct Sized: ViewModifier {
    @ScaledMetric private var scale: CGFloat = 1
    let size: CGFloat
    let weight: Font.Weight

    func body(content: Content) -> some View { content.font(.system(size: size * scale, weight: weight)) }
}

extension View {
    func sized(_ size: CGFloat, _ weight: Font.Weight = .regular) -> some View { modifier(Sized(size: size, weight: weight)) }

    /// The widget's ground, which the system takes away where it draws widgets of one colour; before iOS 17 with the margins it gives itself
    /// since.
    @ViewBuilder func ground(_ color: Color) -> some View {
        if #available(iOS 17.0, macOS 14.0, *) {
            containerBackground(for: .widget) { color }
        } else {
            padding(16).frame(maxWidth: .infinity, maxHeight: .infinity).background(color)
        }
    }

    /// Opens the task `id`, tapped, where the widget is large enough for links.
    @ViewBuilder func opening(_ id: String, _ family: WidgetFamily) -> some View {
        if family == .systemSmall { self } else { Link(destination: URL(string: "nexttodo://task/\(id)")!) { self } }
    }
}

/// A widget's ground, with `inside` on it, or why there is nothing.
struct Framed<Inside: View>: View {
    let at: Moment
    let inks: Inks
    let opens: URL
    @ViewBuilder let inside: () -> Inside

    var body: some View {
        Group {
            if let note = at.shown.note { Note(text: note, inks: inks) } else { inside() }
        }
        .widgetURL(at.shown.note == nil ? opens : URL(string: "nexttodo://home")!)
        .ground(inks.background)
    }
}

/// In place of what a widget lists.
struct Note: View {
    let text: String
    let inks: Inks

    var body: some View {
        Text(text).sized(13).foregroundColor(inks("onSurfaceVariant")).multilineTextAlignment(.center).minimumScaleFactor(0.7).frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// A widget's title, how many it has should there be more than it lists, and a + where what is added goes, `add`.
struct Header: View {
    let title: String
    var count: Int?
    var add: URL?
    let words: Words
    let inks: Inks
    let family: WidgetFamily

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(title).sized(15, .semibold).foregroundColor(inks("onSurface")).lineLimit(1)
            if let count { Text(verbatim: "\(count)").monospacedDigit().sized(13).foregroundColor(inks("onSurfaceVariant")).lineLimit(1).layoutPriority(1) }
            Spacer(minLength: 4)
            if let add { plus(add) }
        }
    }

    @ViewBuilder private func plus(_ add: URL) -> some View {
        let icon = Image(systemName: "plus").sized(15, .semibold).foregroundColor(inks("primary")).widgetAccentable()
            .padding(.leading, 12).padding(.vertical, 2).contentShape(Rectangle()).accessibilityLabel(words("widget_add"))
        if family != .systemSmall {
            Link(destination: add) { icon }
        } else if #available(iOS 17.0, macOS 14.0, *) {
            Button(intent: OpenLink(add)) { icon }.buttonStyle(.plain)
        }
    }
}

extension SaidTask {
    /// When it is due, as there may be room for it: with what is said before, without, or short.
    var whens: [String] { [[also, due?.text].compactMap { $0 }.joined(separator: " · "), due?.text, due?.short].compactMap { $0 }.filter { !$0.isEmpty } }
}

/// How much of a title what is beside it leaves, in times the size of its letters, as on Android (docs/android/widgets.md#小组件): enough to read it by, or
/// for when it is due written short the least to tell it by.
private let read: CGFloat = 6
private let least: CGFloat = 3.5

/// A task in a list: its circle, its title with what plugins put after it, and when it is due, the first of `whens` that leaves the title enough, the last
/// the least; someone else's fainter.
struct Row: View {
    @ScaledMetric private var scale: CGFloat = 1
    let task: SaidTask
    let whens: [String]
    let all: Inks
    let inks: Inks
    let family: WidgetFamily

    init(task: SaidTask, whens: [String], inks: Inks, family: WidgetFamily) {
        (self.task, self.whens, all, self.family) = (task, whens, inks, family)
        self.inks = Inks(palettes: inks.palettes, dark: inks.dark, faded: !task.mine)
    }

    var body: some View {
        HStack(spacing: 0) {
            // Tapped, it is filled at once, till the list comes without it; before iOS 17 it opens the app, as the rest does.
            if #available(iOS 17.0, macOS 14.0, *), task.circle == .tick {
                Toggle(isOn: false, intent: DoTask(task.id, task.title, at: task.occurrence)) { Text(task.title) }.toggleStyle(Ticking(circle: { circle($0) }))
            } else {
                circle(false).accessibilityHidden(true)
            }
            ViewThatFits(in: .horizontal) {
                ForEach(Array(whens.enumerated()), id: \.offset) { i, due in line(due, i == whens.count - 1 ? least : read) }
                line(nil, 0)
            }
            .frame(maxHeight: .infinity).contentShape(Rectangle()).opening(task.id, family)
        }
    }

    /// With when it is `due`, where that leaves so many `letters` of the title.
    private func line(_ due: String?, _ letters: CGFloat) -> some View {
        HStack(spacing: 0) {
            Titled(letter: 14 * scale, least: letters) {
                Text(task.title).sized(14).foregroundColor(inks("onSurface")).lineLimit(1)
                if family != .systemSmall {
                    ForEach(task.badges, id: \.self) { badge in
                        Text(badge.text).sized(10).foregroundColor(inks.badge(badge.color)).padding(.horizontal, 4).padding(.vertical, 1)
                            .background(Capsule().fill(inks.badge(badge.color).opacity(0.14))).lineLimit(1).fixedSize()
                    }
                }
            }.clipped()
            Spacer(minLength: 5)
            if let due { Text(due).monospacedDigit().sized(12).foregroundColor(task.tone == .overdue ? all("error") : task.tone == .today ? all("warn") : inks("onSurfaceVariant")).lineLimit(1).fixedSize() }
        }
    }

    private func circle(_ on: Bool) -> Circled { Circled(on: on, color: task.circle == .dashed ? inks("rail") : inks.mark(task.path), tick: inks.onMark(task.path), dashed: task.circle == .dashed) }

    private struct Ticking: ToggleStyle {
        let circle: (Bool) -> Circled

        func makeBody(configuration: Configuration) -> some View { circle(configuration.isOn) }
    }
}

/// A title and what plugins put after it: of those, in their order, as many as fit in half of the room and leave the title enough, and the title has the
/// rest. It asks for `least` letters of the title, one so large as `letter`.
private struct Titled: Layout {
    private static let gap: CGFloat = 5
    let letter: CGFloat
    let least: CGFloat

    /// How wide so many `letters` of the title are, or all of it.
    private func title(_ letters: CGFloat, _ views: Subviews) -> CGFloat { min(letters * letter, views[0].sizeThatFits(.unspecified).width) }

    /// How wide the title is in `wide`, then each of those after it there is room for, with the gap before it.
    private func widths(_ wide: CGFloat, _ views: Subviews) -> [CGFloat] {
        let room = min(wide / 2, wide - title(read, views))
        var after: [CGFloat] = []
        for view in views.dropFirst() {
            after.append(view.sizeThatFits(.unspecified).width + Self.gap)
            if after.reduce(0, +) > room { after.removeLast(); break }
        }
        return [max(0, min(views[0].sizeThatFits(.unspecified).width, wide - after.reduce(0, +)))] + after
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let wide = proposal.width.map { widths($0, subviews).reduce(0, +) } ?? title(least, subviews)
        return CGSize(width: wide, height: subviews.map { $0.sizeThatFits(.unspecified).height }.max() ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let widths = widths(proposal.width ?? .infinity, subviews)
        var x = bounds.minX
        for (i, view) in subviews.enumerated() {
            // Those there is no room for, out of sight.
            guard i < widths.count else { view.place(at: CGPoint(x: bounds.maxX, y: bounds.maxY), proposal: .zero); continue }
            view.place(at: CGPoint(x: x + (i == 0 ? 0 : Self.gap), y: bounds.midY), anchor: .leading, proposal: ProposedViewSize(width: i == 0 ? widths[0] : nil, height: bounds.height))
            x += widths[i]
        }
    }
}

/// A task's circle, larger to the finger than it looks.
private struct Circled: View {
    @Environment(\.widgetRenderingMode) private var mode
    @ScaledMetric private var size: CGFloat = 18
    let on: Bool
    let color: Color
    let tick: Color
    let dashed: Bool

    init(on: Bool, color: Color, tick: Color, dashed: Bool) { (self.on, self.color, self.tick, self.dashed) = (on, color, tick, dashed) }

    var body: some View {
        ZStack {
            if on {
                // All in one colour, the tick is cut out of the circle.
                let one = mode != .fullColor
                Image(systemName: "checkmark.circle.fill").resizable().symbolRenderingMode(one ? .monochrome : .palette).foregroundStyle(one ? color : tick, color).widgetAccentable()
            } else {
                Circle().strokeBorder(color, style: StrokeStyle(lineWidth: 1.6, dash: dashed ? [2.6, 2.6] : [])).widgetAccentable()
            }
        }
        .frame(width: size, height: size).padding(.trailing, 10).frame(maxHeight: .infinity).contentShape(Rectangle())
    }
}
