import AppIntents
import SwiftUI
import WidgetKit

/// The widgets there are, by the same kinds on every system: from iOS 17, each with what it shows to pick, where the system finds the intent for it.
@main enum Main {
    static func main() {
        if #available(iOS 17.0, *), Signed.findsIntents { PickedWidgets.main() } else { PlainWidgets.main() }
    }
}

private extension WidgetKind {
    var families: [WidgetFamily] {
        switch self {
        case .next: [.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryCircular, .accessoryInline]
        case .agenda: [.systemSmall, .systemMedium, .systemLarge]
        case .month: [.systemLarge]
        }
    }

    func timeline(_ pick: Pick) async -> Timeline<Moment> {
        moments(await Shown.of(list(pick), pick), self)
    }
}

private struct Drawn: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var scheme
    let kind: WidgetKind
    let at: Moment

    var body: some View { drawn.dynamicTypeSize(...DynamicTypeSize.xxxLarge) }

    @ViewBuilder private var drawn: some View {
        switch kind {
        case .next: NextView(at: at, family: family, dark: scheme == .dark)
        case .agenda: AgendaView(at: at, family: family, dark: scheme == .dark)
        case .month: MonthView(at: at, dark: scheme == .dark)
        }
    }
}

private extension WidgetConfiguration {
    /// As the list of widgets to add has it, in the system's language: what `kind` is called, `widget_next`, and what it is for.
    func described(_ kind: WidgetKind) -> some WidgetConfiguration {
        let name = "widget_" + kind.rawValue
        return configurationDisplayName(Text(LocalizedStringKey(name), tableName: "Widgets"))
            .description(Text(LocalizedStringKey(name + "_description"), tableName: "Widgets"))
            .supportedFamilies(kind.families)
    }
}

// All there is before iOS 17, and where the system finds no intents.

private struct PlainProvider: TimelineProvider {
    let kind: WidgetKind

    func placeholder(in context: Context) -> Moment { .sample(kind) }
    func getSnapshot(in context: Context, completion: @escaping (Moment) -> Void) {
        if context.isPreview { return completion(.sample(kind)) }
        Task { completion(await kind.timeline(.all).entries[0]) }
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Moment>) -> Void) { Task { completion(await kind.timeline(.all)) } }
}

private func plain(_ kind: WidgetKind) -> some WidgetConfiguration {
    StaticConfiguration(kind: kind.rawValue, provider: PlainProvider(kind: kind)) { Drawn(kind: kind, at: $0) }.described(kind)
}

private struct PlainWidgets: WidgetBundle {
    struct Next: Widget {
        var body: some WidgetConfiguration { plain(.next) }
    }

    struct Agenda: Widget {
        var body: some WidgetConfiguration { plain(.agenda) }
    }

    struct Month: Widget {
        var body: some WidgetConfiguration { plain(.month) }
    }

    var body: some Widget {
        Next()
        Agenda()
        Month()
    }
}

// From iOS 17.

@available(iOS 17.0, *)
private protocol Showing: WidgetConfigurationIntent {
    var shows: Picked? { get }
}

@available(iOS 17.0, *) extension NextShows: Showing {}
@available(iOS 17.0, *) extension DaysShow: Showing {}

@available(iOS 17.0, *)
private struct PickedProvider<Intent: Showing>: AppIntentTimelineProvider {
    let kind: WidgetKind

    func placeholder(in context: Context) -> Moment { .sample(kind) }
    func snapshot(for intent: Intent, in context: Context) async -> Moment { context.isPreview ? .sample(kind) : await timeline(for: intent, in: context).entries[0] }
    func timeline(for intent: Intent, in context: Context) async -> Timeline<Moment> { await kind.timeline(Pick(intent.shows?.id)) }
}

@available(iOS 17.0, *)
private func picked<Intent: Showing>(_ kind: WidgetKind, _ intent: Intent.Type) -> some WidgetConfiguration {
    AppIntentConfiguration(kind: kind.rawValue, intent: intent, provider: PickedProvider<Intent>(kind: kind)) { Drawn(kind: kind, at: $0) }.described(kind)
}

@available(iOS 17.0, *)
private struct PickedWidgets: WidgetBundle {
    struct Next: Widget {
        var body: some WidgetConfiguration { picked(.next, NextShows.self) }
    }

    struct Agenda: Widget {
        var body: some WidgetConfiguration { picked(.agenda, DaysShow.self) }
    }

    struct Month: Widget {
        var body: some WidgetConfiguration { picked(.month, DaysShow.self) }
    }

    var body: some Widget {
        Next()
        Agenda()
        Month()
    }
}
