import SwiftUI
import WidgetKit

extension Shown {
    /// What it says in place of a list with none: “接下来”'s, or a filter's.
    var nothing: String { words(page?.hasPrefix("filters/") == true ? "nothing_picked" : "nothing_ready") }
}

/// “接下来”, a folder's part of it, or the page of a filter (docs/ios.md#小组件): what can be done now, on the home screen and the lock
/// screen.
struct NextView: View {
    @ScaledMetric private var scale: CGFloat = 1
    let at: Moment
    let family: WidgetFamily
    let dark: Bool

    init(at: Moment, family: WidgetFamily, dark: Bool) { (self.at, self.family, self.dark) = (at, family, dark) }

    private var title: String { at.shown.name ?? at.shown.words("widget_next") }

    var body: some View {
        let tasks = at.list?.groups.flatMap(\.rows) ?? []
        let count = tasks.count + (at.list?.more ?? 0)
        switch family {
        #if os(iOS)
        case .accessoryRectangular: OnLock(at: at, tasks: tasks)
        case .accessoryCircular: OnLockCount(at: at, title: title, count: count)
        case .accessoryInline: Text(at.shown.note ?? at.shown.words("count_in", title, count))
        #endif
        default: list(tasks, count)
        }
    }

    private func list(_ tasks: [SaidTask], _ count: Int) -> some View {
        let shown = at.shown
        let inks = Inks(palettes: shown.palettes, dark: dark)
        return Framed(at: at, inks: inks, opens: shown.opens) {
            GeometryReader { space in
                // As many as there is room for, sharing it.
                let head = 24 * scale, room = space.size.height - head, fits = max(1, Int(room / (26 * scale)))
                VStack(alignment: .leading, spacing: 0) {
                    Header(title: title, count: count > fits ? count : nil, add: shown.addsTo, words: shown.words, inks: inks, family: family).frame(height: head, alignment: .top)
                    if tasks.isEmpty { Note(text: shown.nothing, inks: inks) }
                    ForEach(tasks.prefix(fits), id: \.id) { Row(task: $0, whens: family == .systemSmall ? [] : $0.whens, inks: inks, family: family).frame(height: min(room / CGFloat(fits), 30 * scale)) }
                    Spacer(minLength: 0)
                }
            }
        }
    }
}

#if os(iOS)
/// The first of them, on the lock screen.
private struct OnLock: View {
    let at: Moment
    let tasks: [SaidTask]

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            if let note = at.shown.note ?? (tasks.isEmpty ? at.shown.nothing : nil) {
                Text(note).font(.system(size: 13)).lineLimit(3)
            } else {
                ForEach(Array(tasks.prefix(3).enumerated()), id: \.element.id) { i, t in
                    Text(t.title).font(.system(size: 14, weight: i == 0 ? .semibold : .regular)).lineLimit(1).widgetAccentable(i == 0)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading).onLock(at.shown)
    }
}

/// How many there are.
private struct OnLockCount: View {
    let at: Moment
    let title: String
    let count: Int

    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 0) {
                Text(verbatim: at.shown.note == nil ? "\(count)" : "–").font(.system(size: 22, weight: .semibold)).monospacedDigit().widgetAccentable()
                Text(title).font(.system(size: 10)).minimumScaleFactor(0.7).lineLimit(1).padding(.horizontal, 4)
            }
        }
        .onLock(at.shown)
    }
}

private extension View {
    @ViewBuilder func onLock(_ shown: Shown) -> some View {
        let opening = widgetURL(shown.opens)
        if #available(iOS 17.0, *) { opening.containerBackground(for: .widget) {} } else { opening }
    }
}
#endif
