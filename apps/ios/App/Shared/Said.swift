import Foundation

/// A task in a list as the core says it (crates/core/src/widgets.rs): in the folder at `path`, whose colours it has; with what is said of it
/// before when it is due, and that as it is written, or `short`, where there is little room.
struct SaidTask: Decodable {
    struct Due: Decodable {
        let text: String
        var short: String?
    }

    /// To be ticked off, only to view, or dashed, of one that can't be done now.
    enum Circle: String, Decodable { case tick, view, dashed }
    /// Late, due today, or neither.
    enum Tone: String, Decodable { case overdue, today, later }

    let id, title, path: String
    var occurrence: Occurrence?
    let badges: [TitleBadge]
    /// Not someone else's in a shared folder.
    let mine: Bool
    let circle: Circle
    var also: String?
    var due: Due?
    let tone: Tone
}

/// What a plugin puts right after a task's title: its text, in its `color`, `primary`, `error`, `warn` or `neutral`.
struct TitleBadge: Decodable, Hashable {
    let text: String
    let color: String
}

/// Tasks in groups, each under its title should it have one, and how many `more` there are; what it says with none; and until when all of it
/// holds, `2026-12-03T00:00`, none for good.
struct SaidList: Decodable {
    struct Group: Decodable {
        var title: String?
        let overdue: Bool
        let rows: [SaidTask]
    }

    let groups: [Group]
    let more: Int
    var nothing: String?
    var until: String?
}

/// A month's weeks, each with its tasks over several days as bars, each in the first lane free.
struct SaidMonth: Decodable {
    enum State: String, Decodable { case overdue, ready, waiting, later, done }

    struct Title: Decodable {
        let text: String
        var path: String?
        let mine: Bool
        let state: State
        /// A bar over its days too.
        var across: Bool?
    }

    struct Bar: Decodable {
        let text: String
        var path: String?
        let mine: Bool
        let state: State
        /// From its day `a` in the week to `b`, 0 to 6.
        let lane, a, b: Int
    }

    /// What is written with a day: in the colour of a `tag`, or a plugin's `color`, or else a festival's.
    struct Note: Decodable {
        let text: String
        var tag, color: String?
        let festive: Bool
    }

    struct Day: Decodable {
        let date: String
        let number: Int
        let today, inMonth: Bool
        var holiday: String?
        var note: Note?
        /// All on it as one, should there be several; and each.
        var all: Title?
        let titles: [Title]
    }

    struct Week: Decodable {
        let days: [Day]
        let bars: [Bar]
    }

    let title: String
    let weekdays: [String]
    let weeks: [Week]
    let until: String
}

/// The days the calendars' data is to have.
struct SaidSpan: Decodable {
    let from: String
    let days: Int
}

/// What is asked of a list, and of how to say it.
struct Ask: Encodable {
    enum Show: Encodable {
        case next, agenda, month, span

        func encode(to encoder: Encoder) throws {
            if case .month = self { return try ["month": Month()].encode(to: encoder) }
            try "\(self)".encode(to: encoder)
        }

        /// This one, and no day's list.
        private struct Month: Encodable {
            var by = 0
            var lists: [String] = []
        }
    }

    struct Folder: Encodable {
        let path: String
    }

    let show: Show
    let today, time: String
    var language = "zh"
    var countdown = WidgetState.Countdown(all: false, tags: [])
    /// Only what is in a folder, and nothing of those left out.
    var within: Folder?
    var without: [String] = []
    /// How many of those there are, where the list has the first of them alone.
    var total: Int?
    /// The change the list is as of, and the tasks done on the phone since, by `WidgetState.doneKey`: by none while that waits to be sent.
    var seq: Int64?
    var done: [String: Int64?] = [:]
    /// The most tasks it says, the rest only counted: more than a widget has room for.
    var most = 30

    init(_ show: Show, at now: Date) {
        self.show = show
        let c = here.dateComponents([.year, .month, .day, .hour, .minute], from: now)
        today = String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
        time = String(format: "%02d:%02d", c.hour!, c.minute!)
    }

    /// What the core says of `list`, as JSON, by the clock here.
    func says<T: Decodable>(_ list: String) -> T? {
        let ask = String(decoding: try! JSONEncoder().encode(self), as: UTF8.self)
        let written = WidgetFiles.text(WidgetFiles.days)
        let answer = ask.withCString { ask in
            list.withCString { list in
                guard let written else { return nexttodo_says(ask, list, nil) }
                return written.withCString { nexttodo_says(ask, list, $0) }
            }
        }!
        defer { nexttodo_free(answer) }
        do {
            let reply = try WidgetFiles.decoder.decode(Reply<T>.self, from: Data(String(cString: answer).utf8))
            if let error = reply.error { NSLog("%@", error) }
            return reply.value
        } catch {
            NSLog("%@", "what a widget says not read: \(error)")
            return nil
        }
    }
}

/// What a call to the library answers.
private struct Reply<T: Decodable>: Decodable {
    var value: T?
    var error: String?
}

/// The days here: Gregorian, whatever calendar the phone is set to, in the time zone the account has fixed, should it have one.
var here: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = NSTimeZone.default
    return calendar
}

/// `2026-12-03T00:00`, or `2026-11-16 20:05`, or a day alone as it begins, by the clock here.
func moment(_ at: String) -> Date? {
    let parts = at.split(whereSeparator: { "-T :".contains($0) }).compactMap { Int($0) }
    guard parts.count == 3 || parts.count == 5 else { return nil }
    return here.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: parts.count == 5 ? parts[3] : 0, minute: parts.count == 5 ? parts[4] : 0))
}
