import SwiftUI
import WidgetKit

/// What a widget shows, read once for all the times it says it otherwise.
struct Shown {
    let state: WidgetState
    let words: Words
    let palettes: Palettes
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
        return Shown(which, pick, .kept, HandedOver.kept)
    }

    init(_ which: WidgetList, _ pick: Pick, _ state: WidgetState, _ handed: HandedOver?) {
        let say = Words(state)
        (self.state, words) = (state, say)
        palettes = WidgetFiles.read(WidgetFiles.colors) ?? .emerald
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

    /// What the core says of the list at `now`.
    private func says<T: Decodable>(_ show: Ask.Show, _ now: Date) -> T? {
        guard let list else { return nil }
        var ask = Ask(show, at: now)
        ask.language = words.language
        ask.countdown = state.countdown
        ask.within = (folder?.path ?? list.within).map(Ask.Folder.init)
        ask.without = list.without
        ask.total = list.total
        ask.seq = list.seq
        ask.done = state.done.mapValues { $0 < 0 ? nil : $0 }
        return ask.says(list.list)
    }

    /// What a widget of `kind` says at `now`.
    func at(_ now: Date, _ kind: WidgetKind) -> Moment {
        switch kind {
        case .next: Moment(date: now, shown: self, list: says(.next, now))
        case .agenda: Moment(date: now, shown: self, list: says(.agenda, now))
        case .month: Moment(date: now, shown: self, month: says(.month, now))
        }
    }

    /// The page with what it shows, and that page adding to it.
    var opens: URL { URL(string: page.map { "nexttodo://page/\($0)" } ?? "nexttodo://home")! }
    var addsTo: URL? { adds ? URL(string: "nexttodo://page/\(page ?? "")?add")! : nil }
}

/// A widget at `date`, with what it says then: of a list, or the month.
struct Moment: TimelineEntry {
    let date: Date
    let shown: Shown
    var list: SaidList?
    var month: SaidMonth?

    /// When that comes to be otherwise; none for good.
    var until: Date? { (list?.until ?? month?.until).flatMap(moment) }
}

/// `shown` from now on, anew each time what it says comes to be otherwise, up to midnight; and when it is asked for next: then, or at the first of
/// those times past as many as it has; with a server in half an hour, for what was done elsewhere meanwhile, or as the next task starts, which is
/// one more to do.
func moments(_ shown: Shown, _ kind: WidgetKind) -> Timeline<Moment> {
    let now = Date()
    let midnight = here.startOfDay(for: here.date(byAdding: .day, value: 1, to: now)!)
    var all = [shown.at(now, kind)]
    while all.count < 21, let until = all.last!.until, until > all.last!.date, until <= midnight { all.append(shown.at(until, kind)) }
    let asks = shown.state.session != nil && !shown.state.local
    let times = [midnight, all.last!.until] + (asks ? [now.addingTimeInterval(30 * 60), shown.list?.starts] : [])
    return Timeline(entries: all, policy: .after(times.compactMap { $0 }.filter { $0 > now }.min()!))
}
