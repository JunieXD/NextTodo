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

/// A task in a list: its circle, its title with what plugins put after it, and when it is due.
struct Row: View {
    let task: String
    let title: String
    let time: Occurrence?
    let folder: String
    let waiting: Bool
    /// Whether it can be ticked off here.
    let ticks: Bool
    let badges: [TitleBadge]?
    let due: String?
    let dueColor: Color
    let inks: Inks
    let family: WidgetFamily

    var body: some View {
        HStack(spacing: 0) {
            // Tapped, it is filled at once, till the list comes without it; before iOS 17 it opens the app, as the rest does.
            if #available(iOS 17.0, macOS 14.0, *), ticks {
                Toggle(isOn: false, intent: DoTask(task, title, at: time)) { Text(title) }.toggleStyle(Ticking(circle: { circle($0) }))
            } else {
                circle(false).accessibilityHidden(true)
            }
            HStack(spacing: 0) {
                Titled {
                    Text(title).sized(14).foregroundColor(inks("onSurface")).lineLimit(1)
                    if family != .systemSmall {
                        ForEach(badges ?? [], id: \.self) { badge in
                            Text(badge.text).sized(10).foregroundColor(inks.badge(badge.color)).padding(.horizontal, 4).padding(.vertical, 1)
                                .background(Capsule().fill(inks.badge(badge.color).opacity(0.14))).lineLimit(1).fixedSize()
                        }
                    }
                }.clipped()
                Spacer(minLength: 5)
                if let due { Text(due).monospacedDigit().sized(12).foregroundColor(dueColor).lineLimit(1).layoutPriority(1) }
            }
            .frame(maxHeight: .infinity).contentShape(Rectangle()).opening(task, family)
        }
    }

    private func circle(_ on: Bool) -> Circled { Circled(on: on, color: waiting ? inks("rail") : inks.mark(folder), tick: inks.onMark(folder), dashed: waiting) }

    private struct Ticking: ToggleStyle {
        let circle: (Bool) -> Circled

        func makeBody(configuration: Configuration) -> some View { circle(configuration.isOn) }
    }
}

/// A title and what plugins put after it: of those, in their order, as many as fit in half of the room, and the title has the rest.
private struct Titled: Layout {
    private static let gap: CGFloat = 5

    /// How wide the title is in `wide`, then each of those after it there is room for, with the gap before it.
    private func widths(_ wide: CGFloat, _ views: Subviews) -> [CGFloat] {
        var after: [CGFloat] = []
        for view in views.dropFirst() {
            after.append(view.sizeThatFits(.unspecified).width + Self.gap)
            if after.reduce(0, +) > wide / 2 { after.removeLast(); break }
        }
        return [max(0, min(views[0].sizeThatFits(.unspecified).width, wide - after.reduce(0, +)))] + after
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        CGSize(width: widths(proposal.width ?? .infinity, subviews).reduce(0, +), height: subviews.map { $0.sizeThatFits(.unspecified).height }.max() ?? 0)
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
