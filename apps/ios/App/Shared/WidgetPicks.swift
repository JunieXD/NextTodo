import AppIntents
import Foundation

/// What a widget is set to show: all of it, what is in a folder and those in it, or the page of a filter.
enum Pick: Equatable {
    case all
    case folder(String)
    case page(String)

    /// As its settings keep it: `folder <id>`, `page <id>`.
    init(_ kept: String?) {
        let parts = (kept ?? "").split(separator: " ", maxSplits: 1).map(String.init)
        self = parts.count < 2 ? .all : parts[0] == "folder" ? .folder(parts[1]) : .page(parts[1])
    }
}

/// The widgets there are: “接下来”, “日程” and “月历”.
enum WidgetKind: String {
    case next, agenda, month

    /// The list of one set to `pick`: the days have one, whatever is picked of it.
    func list(_ pick: Pick) -> WidgetList {
        switch (self, pick) {
        case (.next, .all): .next(nil)
        case let (.next, .folder(id)): .next(id)
        case let (.next, .page(id)): .page(id)
        case (.agenda, _), (.month, _): .agenda
        }
    }
}

/// Something a widget can be set to show, by `Pick`'s words for it; the first, everything.
@available(iOS 17.0, macOS 14.0, *)
struct Picked: AppEntity {
    static var typeDisplayRepresentation = TypeDisplayRepresentation(name: LocalizedStringResource("widget_shows", table: "Widgets"))
    static var defaultQuery = PickedQuery()

    let id: String
    let name: String
    let icon: String

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)", image: .init(systemName: icon)) }
}

@available(iOS 17.0, macOS 14.0, *)
struct PickedQuery: EntityQuery {
    func entities(for ids: [String]) async throws -> [Picked] {
        let all = Self.all(pages: true)
        // Gone since, it is still what the widget is set to, which then says so.
        return ids.map { id in all.first { $0.id == id } ?? Picked(id: id, name: "–", icon: "questionmark") }
    }

    func suggestedEntities() async throws -> [Picked] { Self.all(pages: true) }
    func defaultResult() async -> Picked? { Self.all(pages: true)[0] }

    static func all(pages: Bool) -> [Picked] {
        let lists = (WidgetFiles.read(HandedOver.file) as HandedOver?)?.lists
        return [Picked(id: "all", name: Words(.kept)(pages ? "widget_next" : "all_folders"), icon: pages ? "checkmark.circle" : "tray.full")]
            + (pages ? lists?.pages ?? [] : []).map { Picked(id: "page \($0.id)", name: $0.name, icon: "line.3.horizontal.decrease.circle") }
            + (lists?.folders ?? []).map { Picked(id: "folder \($0.id)", name: $0.name, icon: "folder") }
    }
}

/// The folders alone, for the days' widgets.
@available(iOS 17.0, macOS 14.0, *)
struct FolderOptions: DynamicOptionsProvider {
    func results() async throws -> [Picked] { PickedQuery.all(pages: false) }
    func defaultResult() async -> Picked? { PickedQuery.all(pages: false)[0] }
}

@available(iOS 17.0, macOS 14.0, *)
struct NextShows: WidgetConfigurationIntent {
    static var title = LocalizedStringResource("widget_next", table: "Widgets")
    @Parameter(title: LocalizedStringResource("widget_shows", table: "Widgets")) var shows: Picked?
}

@available(iOS 17.0, macOS 14.0, *)
struct DaysShow: WidgetConfigurationIntent {
    static var title = LocalizedStringResource("widget_agenda", table: "Widgets")
    @Parameter(title: LocalizedStringResource("widget_folder", table: "Widgets"), optionsProvider: FolderOptions()) var shows: Picked?
}
