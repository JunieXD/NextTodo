import Foundation

/// The days here: Gregorian, whatever calendar the phone is set to, in the time zone the account has fixed, should it have one.
var here: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = NSTimeZone.default
    return calendar
}

/// A value there is, whatever it is.
struct Anything: Decodable {
    init(from decoder: Decoder) {}
}

/// `2026-11-20`, with `18:00` or not.
struct Dated: Decodable, Equatable {
    let date: String
    var time: String?
}

/// A due date, as the web app's `Due`: whether it `repeats`, and the start of its span, should it have one.
struct Due: Decodable {
    let date: String
    var time: String?
    var from: Dated?
    var repeats: Bool

    var dated: Dated { Dated(date: date, time: time) }

    private enum Keys: String, CodingKey { case date, time, from, `repeat` }

    init(date: String, time: String? = nil, from: Dated? = nil, repeats: Bool = false) {
        (self.date, self.time, self.from, self.repeats) = (date, time, from, repeats)
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        date = try c.decode(String.self, forKey: .date)
        time = try c.decodeIfPresent(String.self, forKey: .time)
        from = try c.decodeIfPresent(Dated.self, forKey: .from)
        repeats = try c.decodeIfPresent(Anything.self, forKey: .repeat) != nil
    }
}

struct Completions: Decodable {
    let count: Int
    /// The last day it was done.
    let last: String
}

/// The time a task due `due`, done as `completions` say, is due now, should it repeat.
func occurrence(of due: Due?, _ completions: Completions?) -> Occurrence? {
    due.flatMap { $0.repeats ? Occurrence(due: $0.date, completions: completions?.count ?? 0) : nil }
}

/// What a plugin puts right after a task's title: its text, in its `color`, `primary`, `error`, `warn` or `neutral`.
struct TitleBadge: Decodable, Hashable {
    let text: String
    let color: String
}

/// A task as the `next` tool has it, and the page's `widgetTasks`: one that can't be done yet `waiting`; `backOn`, the day it is listed
/// again, done for today.
struct NextTask: Decodable {
    struct By: Decodable {
        let date: String
        var time: String?
        /// The start of its span, not its end.
        var from: Bool?
        var tags: [String]?
    }

    let id: String
    let title: String
    /// Its folder's path, `/` for the top level.
    let folder: String
    var due: Due?
    /// The deadline of a task after it that it is to make (docs/design/dates.md#后续的截止).
    var dueBy: By?
    var completions: Completions?
    var tags: [String]?
    var badges: [TitleBadge]?
    var status: String?
    var waiting: Bool?
    var backOn: String?
    /// Where one of `resting` goes in the list, as the tool gives them.
    var index: Int?

    var time: Occurrence? { occurrence(of: due, completions) }
}

/// A task on a day of the agenda, as the `agenda` tool and the page's `widgetAgenda` have it: due then, or `later`, a time a repeating
/// one is due after the one due now, its `due` still that one's.
struct AgendaTask: Decodable {
    let id: String
    let title: String
    let folder: String
    var due: Due?
    var completions: Completions?
    /// `ready` to do now.
    var status: String?
    var tags: [String]?
    /// Not in a shared folder, someone else's; nor to be changed there, only viewed.
    var mine: Bool?
    var editable: Bool?
    var later: Bool?
    var laterDue: String?
    var laterFrom: Dated?
    /// Of one ended, the day that time of it was done.
    var doneOn: String?
    var badges: [TitleBadge]?

    var time: Occurrence? { later == true ? nil : occurrence(of: due, completions) }
    /// The due date of this time of it: a later time's own, its span moved with it.
    var timeDue: Due? { later == true ? due.map { Due(date: laterDue ?? $0.date, time: $0.time, from: laterFrom) } : due }
}

struct Agenda: Decodable {
    struct Day: Decodable {
        let date: String
        let tasks: [AgendaTask]
        var done: [AgendaTask]?
    }

    struct Mark: Decodable {
        let date: String
        let text: String
        let color: String
    }

    let overdue: [AgendaTask]
    let days: [Day]
    var pluginMarks: [Mark]?
}

/// What a widget lists, as of the change `seq` of the data `data`, had at `at`: the tasks, and how many `more` there are, with when the next
/// starts, `2026-11-16 20:05`; or the agenda.
struct Listed {
    var data: String
    var seq: Int64
    var at: Date
    var tasks: [NextTask] = []
    var more = 0
    var nextStart: String?
    var agenda: Agenda?

    /// When the next task starts, which this list doesn't have yet.
    var starts: Date? {
        nextStart.flatMap { at in
            let parts = at.split(separator: " ").map(String.init)
            return deadline(Dated(date: parts[0], time: parts.count == 2 ? parts[1] : nil), start: true)
        }
    }
}

/// When `due` is due: a date alone at the end of that day; or as it begins, should it be the `start` of a span.
func deadline(_ due: Dated, start: Bool = false) -> Date? {
    guard let day = DayLabels.day(due.date) else { return nil }
    guard let time = due.time else { return start ? day : here.date(byAdding: .day, value: 1, to: day) }
    let parts = time.split(separator: ":").compactMap { Int($0) }
    return parts.count == 2 ? here.date(bySettingHour: parts[0], minute: parts[1], second: 0, of: day) : nil
}

/// All the widgets can be set to show, as the page hands it over (`everyList` in `apps/web/src/mobile/widget-data.ts`).
struct HandedOver: Decodable {
    static let file = "lists.json"

    struct Folder: Decodable {
        let id, path, name: String
        /// Not in “接下来”, only where a widget shows this very folder, or one in it.
        var hidden: Bool?

        func has(_ other: String) -> Bool { other == path || other.hasPrefix(path + "/") }
    }

    /// The page of a filter; `adds`, whether what is added from a widget of it can show there; its first tasks of `total`.
    struct Page: Decodable {
        let id, name: String
        let adds: Bool
        let tasks: [NextTask]
        let total: Int
    }

    struct Lists: Decodable {
        /// What is in the folders hidden from “接下来” too.
        let tasks: [NextTask]
        let agenda: Agenda
        let pages: [Page]
        let folders: [Folder]
    }

    let data: String
    let seq: Int64
    let at: Date
    var nextStart: String?
    let lists: Lists

    func folder(_ id: String?) -> Folder? { lists.folders.first { $0.id == id } }
    func page(_ id: String) -> Page? { lists.pages.first { $0.id == id } }

    /// `which` as of then; none should its folder or page not have been there.
    func list(_ which: WidgetList) -> Listed? {
        var list = Listed(data: data, seq: seq, at: at, nextStart: nextStart)
        switch which {
        case let .next(id):
            let shown = folder(id)
            if id != nil, shown == nil { return nil }
            let hidden = lists.folders.filter { $0.hidden == true && $0.id != id && shown?.has($0.path) != false }
            list.tasks = lists.tasks.filter { t in shown?.has(t.folder) != false && !hidden.contains { $0.has(t.folder) } }
        case .agenda: list.agenda = lists.agenda
        case let .page(id):
            guard let page = page(id) else { return nil }
            (list.tasks, list.more) = (page.tasks, page.total - page.tasks.count)
        }
        return list
    }
}

/// Which list: “接下来”, all of it or what is in a folder, by its id; the days'; or the page of a filter, by its id.
enum WidgetList: Hashable {
    case next(String?)
    case agenda
    case page(String)

    fileprivate var file: String {
        switch self {
        case .next(nil): "fetched-next.json"
        case let .next(id?): "fetched-next-\(id).json"
        case .agenda: "fetched-agenda.json"
        case let .page(id): "fetched-page-\(id).json"
        }
    }
}

/// A list as the server gave it, kept as it came.
private struct Fetched: Codable {
    let data: String
    let at: Date
    let answer: String
}

/// The lists the widgets show, as the page handed them over or the server gave them since, the later.
enum WidgetLists {
    /// A server's list this old is asked for again.
    private static let old: TimeInterval = 10 * 60
    /// The most tasks asked for of a list: more than a widget has room for, those done from it gone too.
    private static let most = 50

    static func kept(_ which: WidgetList, of state: WidgetState, _ handed: HandedOver?) -> Listed? {
        let lists = [handed?.list(which), fetched(which)].compactMap { $0 }.filter { $0.data == state.data }
        return lists.max { ($0.seq, $0.at) < ($1.seq, $1.at) }
    }

    /// Asks the server for `which` where what there is of it is old, or behind: from before a task done from a widget, or the next one to
    /// start did. What there is stays where it can't be had, but for a session that has ended. In local mode only by the app, `inApp`,
    /// which its server runs in.
    static func refresh(_ which: WidgetList, inApp: Bool = false) async {
        let state = WidgetState.kept, handed: HandedOver? = WidgetFiles.read(HandedOver.file)
        guard let session = state.session, inApp || !state.local, !Ended.has(session) else { return }
        if let had = kept(which, of: state, handed), Date().timeIntervalSince(had.at) < old {
            let started = had.starts.map { $0 > had.at && $0 <= Date() } ?? false
            guard started || state.done.values.contains(where: { $0 > had.seq }) else { return }
        }
        // The day and the time here, which starts go by.
        let now = Date()
        var args: [String: Any] = ["today": DayLabels.iso(now), "time": DayLabels.time(now)]
        if !state.plugins.isEmpty { args["plugins"] = state.plugins }
        switch which {
        case let .next(id):
            args["limit"] = most
            if id != nil {
                // By its path, as the tool takes it, and a page by its name: gone, there is nothing to ask for.
                guard let folder = handed?.folder(id) else { return }
                args["folders"] = [folder.path]
            }
        case .agenda:
            let span = agendaSpan(sunday: (WidgetFiles.read(DayLabels.file) as DayLabels?)?.weekStart == "sunday")
            args.merge(["from": span.from, "days": span.days, "done": true]) { $1 }
        case let .page(id):
            guard let page = handed?.page(id) else { return }
            args.merge(["filter": page.name, "waiting": true, "limit": most]) { $1 }
        }
        do {
            let answer = try await ask(session, which == .agenda ? "agenda" : "next", args)
            // Signed out while it was on its way, or someone else signed in: it is no one's here any more.
            guard WidgetState.kept.data == state.data else { return }
            try WidgetFiles.write(which.file, Fetched(data: state.data, at: Date(), answer: String(decoding: answer, as: UTF8.self)))
        } catch let e as Refused where e.status == 401 {
            _ = try? WidgetFiles.write(Ended.file, Ended(token: session.token))
        } catch {
            NSLog("%@", "the widgets' list not brought up to date: \(error)")
        }
    }

    private static func fetched(_ which: WidgetList) -> Listed? {
        guard let kept: Fetched = WidgetFiles.read(which.file) else { return nil }
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        let answer = Data(kept.answer.utf8)
        if which == .agenda {
            guard let read = try? decoder.decode(Answer<Agenda>.self, from: answer) else { return nil }
            return Listed(data: kept.data, seq: read.seq, at: kept.at, agenda: read.data)
        }
        guard let read = try? decoder.decode(Answer<Next>.self, from: answer) else { return nil }
        return Listed(data: kept.data, seq: read.seq, at: kept.at, tasks: read.data.all, more: read.data.more, nextStart: read.data.nextStart)
    }

    private struct Answer<T: Decodable>: Decodable {
        let seq: Int64
        let data: T
    }

    private struct Next: Decodable {
        let tasks: [NextTask]
        let total: Int
        var resting: [NextTask]?
        var waiting: [NextTask]?
        var waitingTotal: Int?
        var nextStart: String?

        var more: Int { total - tasks.count + (waitingTotal ?? 0) - (waiting?.count ?? 0) }

        /// With those back tomorrow in their places, to be listed then with no server to ask, and after them those that can't be done yet;
        /// one paused has no deadline to make for as long: as the page hands them over.
        var all: [NextTask] {
            var all = tasks
            for t in resting ?? [] {
                var t = t
                t.backOn = t.backOn ?? DayLabels.iso(here.date(byAdding: .day, value: 1, to: Date())!)
                all.insert(t, at: min(t.index ?? all.count, all.count))
            }
            for t in waiting ?? [] {
                var t = t
                t.waiting = true
                if t.status == "paused" { (t.due, t.dueBy) = (nil, nil) }
                all.append(t)
            }
            return all
        }
    }

    private struct Refused: Error {
        let status: Int
    }

    /// The app's own server is reached directly: the system's proxy would get the token (docs/local.md#页面直连).
    private static let direct: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.connectionProxyDictionary = [:]
        return URLSession(configuration: config)
    }()

    private static func ask(_ session: WidgetState.Session, _ tool: String, _ args: [String: Any]) async throws -> Data {
        var request = URLRequest(url: URL(string: "\(session.url)/api/v1/tools/\(tool)")!, timeoutInterval: 10)
        request.httpMethod = "POST"
        request.setValue("Bearer \(session.token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: args)
        let (data, response) = try await (request.url!.host == "127.0.0.1" ? direct : URLSession.shared).data(for: request)
        let status = (response as! HTTPURLResponse).statusCode
        guard (200..<300).contains(status) else { throw Refused(status: status) }
        return data
    }

    /// The days the agenda has: this month's six weeks and the next's, as the page's `agendaSpan`.
    private static func agendaSpan(sunday: Bool) -> (from: String, days: Int) {
        let month = here.date(from: here.dateComponents([.year, .month], from: Date()))!
        let from = DayLabels.firstShown(of: month, sunday: sunday), next = DayLabels.firstShown(of: here.date(byAdding: .month, value: 1, to: month)!, sunday: sunday)
        return (DayLabels.iso(from), here.dateComponents([.day], from: from, to: next).day! + 42)
    }
}

/// The session the server said has ended, till the app next hands over what it has.
struct Ended: Codable {
    static let file = "ended.json"
    let token: String

    static func has(_ session: WidgetState.Session) -> Bool { (WidgetFiles.read(file) as Ended?)?.token == session.token }
}

/// What the page writes with each day (`widgetDays` in `apps/web/src/mobile/widget-data.ts`), from `from` on; the day the weeks start on,
/// `monday` or `sunday`; and the tags marked on the month, in order.
struct DayLabels: Decodable {
    static let file = "days.json"

    /// A day's holiday, festival, solar term or lunar day: `note` in the colour of a festival; a day `off` or a made up `work` day.
    struct Day: Decodable {
        let text: String
        var note: Bool?
        var holiday: String?
    }

    let from: String
    let weekStart: String
    let days: [Day]
    var marks: [String]?

    func day(_ date: String) -> Day? {
        guard let a = Self.day(from), let b = Self.day(date), let i = here.dateComponents([.day], from: a, to: b).day else { return nil }
        return days.indices.contains(i) ? days[i] : nil
    }

    /// The first day of the weeks `month`, its first day, is in.
    static func firstShown(of month: Date, sunday: Bool) -> Date {
        // Sunday is 1.
        let weekday = here.component(.weekday, from: month)
        return here.date(byAdding: .day, value: -((weekday - (sunday ? 1 : 2) + 7) % 7), to: month)!
    }

    /// `2026-11-20` as that day's midnight here.
    static func day(_ date: String) -> Date? {
        let parts = date.split(separator: "-").compactMap { Int($0) }
        return parts.count == 3 ? here.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) : nil
    }

    static func iso(_ date: Date) -> String {
        let c = here.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }

    static func time(_ date: Date) -> String {
        let c = here.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", c.hour!, c.minute!)
    }
}
