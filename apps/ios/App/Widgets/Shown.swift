import SwiftUI
import WidgetKit

/// What a widget shows, read once for all the times it says it otherwise.
struct Shown {
    let state: WidgetState
    let words: Words
    let palettes: Palettes
    let days: DayLabels?
    /// Why it shows nothing: not let into what the app keeps, signed out, the folder or the filter it is set to gone, or nothing kept yet.
    let note: String?
    let list: Listed?
    /// What it is set to, but for all: the folder, its name or that of the filter's page, and the page of the app with it, `folders/<id>`.
    let folder: HandedOver.Folder?
    let name: String?
    let page: String?
    /// Whether what is added there can show in it.
    let adds: Bool

    /// What there is of `which`, that for `pick`, asked for again where it is old.
    static func of(_ which: WidgetList, _ pick: Pick) async -> Shown {
        NSTimeZone.default = WidgetState.kept.zone.flatMap(TimeZone.init(identifier:)) ?? .autoupdatingCurrent
        await WidgetLists.refresh(which)
        // As it all is by now: the app may have signed out meanwhile, or someone else in.
        return Shown(which, pick, .kept, WidgetFiles.read(HandedOver.file))
    }

    init(_ which: WidgetList, _ pick: Pick, _ state: WidgetState, _ handed: HandedOver?) {
        let say = Words(state)
        (self.state, words) = (state, say)
        palettes = WidgetFiles.read(WidgetFiles.colors) ?? .emerald
        days = WidgetFiles.read(DayLabels.file)
        list = WidgetLists.kept(which, of: state, handed)
        var why = list == nil ? "open_to_show" : nil
        switch pick {
        case .all: (folder, name, page, adds) = (nil, nil, nil, true)
        case let .folder(id):
            folder = handed?.folder(id)
            (name, page, adds) = (folder?.path.split(separator: "/").last.map(String.init), "folders/\(id)", true)
            if handed != nil, folder == nil { why = "pick_gone" }
        case let .page(id):
            let found = handed?.page(id)
            (folder, name, page, adds) = (nil, found?.name, "filters/\(id)", found?.adds == true)
            if handed != nil, found == nil { why = "pick_gone" }
        }
        if state.session.map(Ended.has) ?? true { why = "open_to_sign_in" }
        if AppGroup.directory == nil { why = "no_group" }
        note = why.map { say($0) }
    }

    /// Whether the days' widgets show what is in the folder at `path`.
    func has(_ path: String) -> Bool { folder?.has(path) ?? true }

    func counted(_ tags: [String]?) -> Bool { state.countdown.all || (tags ?? []).contains(where: state.countdown.tags.contains) }

    /// The page with what it shows, and that page adding to it.
    var opens: URL { URL(string: page.map { "nexttodo://page/\($0)" } ?? "nexttodo://home")! }
    var addsTo: URL? { adds ? URL(string: "nexttodo://page/\(page ?? "")?add")! : nil }
}

/// A widget at `date`.
struct Moment: TimelineEntry {
    let date: Date
    let shown: Shown
}

/// `shown` from now on, anew each time what it says comes to be otherwise, `changes`; and when it is asked for next: with a server in half an
/// hour, for what was done elsewhere meanwhile, or as the next task starts, which is one more to do.
func moments(_ shown: Shown, changes: [Date]) -> Timeline<Moment> {
    let now = Date()
    let midnight = here.startOfDay(for: here.date(byAdding: .day, value: 1, to: now)!)
    let times = Set(changes.filter { $0 > now && $0 < midnight }).sorted().prefix(20) + [midnight]
    let asks = shown.state.session != nil && !shown.state.local
    let next = !asks ? midnight : [now.addingTimeInterval(30 * 60), shown.list?.starts].compactMap { $0 }.filter { $0 > now }.min()!
    return Timeline(entries: ([now] + times).map { Moment(date: $0, shown: shown) }, policy: .after(next))
}
