import EventKit
import UIKit

/// Writes the open tasks with a deadline into a calendar of the system's, one event each (docs/ios.md#写入系统日历). On `queue` alone.
enum DeviceCalendar {
    static let queue = DispatchQueue(label: "cn.juniexd.nexttodo.calendar")

    /// Where the events go, and how else to tell it: an account synced anew gives its calendars other identifiers.
    private struct Target: Codable {
        /// `own`, or the identifier of one of the device's calendars.
        var id: String
        var name: String?
        var account: String?
    }

    /// Where the events written are, the first and last midnight of the days they are on, EventKit finding events by their days alone, and how many.
    private struct Written: Codable {
        let to: Target
        let first, last: Date
        let count: Int
    }

    /// An event as written: all day, from its first day's midnight to its last's.
    private struct Event: Equatable {
        let title, notes: String
        let start, end: Date
        let allDay: Bool
    }

    /// Where a task's due, `date` alone or at a `time`, and where its span starts.
    private struct Due: Decodable {
        struct Start: Decodable {
            let date: String
            var time: String?
        }

        let date: String
        var time: String?
        var from: Start?
    }

    private struct Wanted: Decodable {
        let task, title, description: String
        let due: Due
    }

    private static let TARGET = "calendarTarget"
    /// The identifier of the app's own calendar.
    private static let OWN = "calendarOwn"
    /// What tells this device's events from those of another one's in the same account.
    private static let MARK = "calendarMark"
    private static let WRITTEN = "calendarWritten"

    private static let NAME = "NextTodo"
    private static let store = EKEventStore()
    private static var kept: UserDefaults { .standard }

    private static var mark: String {
        if let mark = kept.string(forKey: MARK) { return mark }
        let made = String(UUID().uuidString.prefix(8)).lowercased()
        kept.set(made, forKey: MARK)
        return made
    }

    private static var target: Target? {
        get { read(TARGET) }
        set { keep(newValue, TARGET) }
    }

    private static var written: Written? {
        get { read(WRITTEN) }
        set { keep(newValue, WRITTEN) }
    }

    private static func read<T: Decodable>(_ key: String) -> T? { kept.data(forKey: key).flatMap { try? JSONDecoder().decode(T.self, from: $0) } }
    private static func keep<T: Encodable>(_ value: T?, _ key: String) { kept.set(value.map { try! JSONEncoder().encode($0) }, forKey: key) }

    /// Where the events go, `target`, if anywhere, and the `account` that has the app's own calendar, if one does. Writing ends when a
    /// calendar of the device's has gone, as with the account removed, or may no longer be written to.
    static func state() -> [String: Any] {
        guard let now = target else { return [:] }
        guard now.id == "own" else {
            if SystemCalendars.allowed, device(now) == nil {
                target = nil
                return [:]
            }
            return ["target": target!.id]
        }
        var said: [String: Any] = ["target": "own"]
        if SystemCalendars.allowed, let account = own().flatMap(account) { said["account"] = account }
        return said
    }

    /// The device's calendars the app may write to, but its own.
    static func calendars() -> [[String: Any]] {
        let own = own()?.calendarIdentifier
        return store.calendars(for: .event).filter { $0.allowsContentModifications && $0.calendarIdentifier != own }
            .map { ["id": $0.calendarIdentifier, "name": $0.title, "account": account($0) ?? $0.title, "synced": account($0) != nil] }
    }

    /// Writes to `id` from now on, or nowhere without one: what was written before goes.
    static func set(_ id: String?) throws {
        guard id != target?.id else { return }
        try clear()
        guard let id else {
            target = nil
            return
        }
        let chosen = store.calendar(withIdentifier: id)
        target = Target(id: id, name: chosen?.title, account: chosen?.source?.title)
        if id == "own" { try dropLeft() }
    }

    /// Deletes the events written, and the app's own calendar unless there are others in it, keeping where to write: as when signing out.
    /// Without the permission nothing goes, and what was written stays noted for the next update to delete, once allowed.
    static func clear() throws {
        guard SystemCalendars.allowed else { return }
        let own = own()
        let others = own.map { events(in: $0, EVER).contains { task(of: $0) == nil } } ?? false
        try saving {
            if let written, let calendar = written.to.id == "own" ? own : device(written.to) {
                for event in ours(in: calendar, written.first...written.last) { try store.remove(event, span: .thisEvent, commit: false) }
            }
            if let own, !others { try store.removeCalendar(own, commit: false) }
        }
        // With others left in it, it is the one to write to again.
        if !others { kept.removeObject(forKey: OWN) }
        written = nil
    }

    /// Makes the calendar show `events`, `[{task, title, description, due}]`: what differs from what is there, or is no longer there, as when
    /// the user deleted or changed it, is written again.
    static func update(_ events: String) throws {
        _ = state()
        guard let target else {
            // Turned off while the calendars could not be read: what was written goes once they can.
            if written != nil { try clear() }
            return
        }
        guard SystemCalendars.allowed else { return }
        let wanted = try JSONDecoder().decode([Wanted].self, from: Data(events.utf8)).map { ($0.task, said($0)) }
        try saving {
            guard let calendar = try target.id == "own" ? own() ?? make() : device(target) else { return }
            let days = wanted.flatMap { [day($0.1.start), day($0.1.end)] }
            guard let first = (days + [written?.first].compactMap { $0 }).min(), let last = (days + [written?.last].compactMap { $0 }).max() else { return }
            var found = Dictionary(grouping: ours(in: calendar, first...last)) { task(of: $0)! }
            // Where to look for them, should the app end before all are written.
            written = Written(to: target, first: first, last: last, count: written?.count ?? 0)
            for (task, event) in wanted {
                let there = found.removeValue(forKey: task) ?? []
                for copy in there.dropFirst() { try store.remove(copy, span: .thisEvent, commit: false) }
                if let now = there.first, said(now) == event { continue }
                try store.save(filled(there.first ?? EKEvent(eventStore: store), event, of: task, in: calendar), span: .thisEvent, commit: false)
            }
            for event in found.values.joined() { try store.remove(event, span: .thisEvent, commit: false) }
        }
        let days = wanted.flatMap { [day($0.1.start), day($0.1.end)] }
        written = days.min().map { Written(to: target, first: $0, last: days.max()!, count: wanted.count) }
    }

    /// Does `work`, all of it or, failing, none.
    private static func saving(_ work: () throws -> Void) throws {
        do {
            try work()
            try store.commit()
        } catch {
            store.reset()
            throw error
        }
    }

    /// Days no task is due before or after: from 1970 to 2100.
    private static let EVER = Date(timeIntervalSince1970: 0)...Date(timeIntervalSince1970: 4_102_444_800)

    /// What is in `calendar` on `days`: EventKit looks through four years at a time at most.
    private static func events(in calendar: EKCalendar, _ days: ClosedRange<Date>) -> [EKEvent] {
        var (from, found, ids) = (days.lowerBound, [EKEvent](), Set<String>())
        let end = days.upperBound.addingTimeInterval(86400 * 2)
        while from < end {
            let to = min(from.addingTimeInterval(86400 * 1400), end)
            found += store.events(matching: store.predicateForEvents(withStart: from, end: to, calendars: [calendar])).filter { ids.insert($0.calendarItemIdentifier).inserted }
            from = to
        }
        return found
    }

    /// The events in `calendar` this device wrote, on `days`; with fewer there than it wrote, wherever the user moved them.
    private static func ours(in calendar: EKCalendar, _ days: ClosedRange<Date>) -> [EKEvent] {
        let found = events(in: calendar, days).filter { task(of: $0) != nil }
        return found.count < written?.count ?? 0 ? events(in: calendar, EVER).filter { task(of: $0) != nil } : found
    }

    /// The link an event has to its task, `nexttodo://task/<id>?by=<mark>`, which opens it.
    private static func link(_ task: String) -> URL { URL(string: "nexttodo://task/\(task)?by=\(mark)")! }

    /// The task `event` is of, should this device have written it.
    private static func task(of event: EKEvent) -> String? {
        guard let url = event.url, url.scheme == "nexttodo", url.query == "by=\(mark)" else { return nil }
        return url.lastPathComponent
    }

    /// Whether the app wrote `event`, on this device or another with the same account.
    static func wrote(_ event: EKEvent) -> Bool { event.url?.scheme == "nexttodo" && event.url?.query?.hasPrefix("by=") == true }

    /// The identifier of the app's own calendar, should it have made one.
    static var ownId: String? { kept.string(forKey: OWN) }

    /// The app's own calendar; synced anew with its account, the one of its name that has this device's events.
    private static func own() -> EKCalendar? {
        guard let id = kept.string(forKey: OWN) else { return nil }
        if let calendar = store.calendar(withIdentifier: id) { return calendar }
        guard let written, let calendar = store.calendars(for: .event).first(where: { c in c.title == NAME && events(in: c, written.first...written.last).contains { task(of: $0) != nil } }) else { return nil }
        kept.set(calendar.calendarIdentifier, forKey: OWN)
        return calendar
    }

    /// The one of the device's that `target` is, if it is there and may be written to.
    private static func device(_ to: Target) -> EKCalendar? {
        let writable = store.calendars(for: .event).filter(\.allowsContentModifications)
        if let calendar = writable.first(where: { $0.calendarIdentifier == to.id }) { return calendar }
        guard let calendar = writable.first(where: { $0.title == to.name && $0.source?.title == to.account }) else { return nil }
        target = Target(id: calendar.calendarIdentifier, name: to.name, account: to.account)
        return calendar
    }

    /// Makes the app's own calendar: on the phone alone, or, as iOS shows none there while iCloud has the calendars, in the account the user's new
    /// events go to. Some accounts take no new ones: then in the next that does.
    private static func make() throws -> EKCalendar {
        let first = store.defaultCalendarForNewEvents?.source
        let rank: [EKSourceType] = [.local, .calDAV, .exchange]
        let others = store.sources.filter { rank.contains($0.sourceType) }.sorted { rank.firstIndex(of: $0.sourceType)! < rank.firstIndex(of: $1.sourceType)! }
        var failed: Error = EKError(.noCalendar)
        for source in [first].compactMap({ $0 }) + others {
            let calendar = EKCalendar(for: .event, eventStore: store)
            calendar.title = NAME
            calendar.cgColor = UIColor(red: 0x1B / 255, green: 0x6B / 255, blue: 0x51 / 255, alpha: 1).cgColor
            calendar.source = source
            do {
                try store.saveCalendar(calendar, commit: true)
                kept.set(calendar.calendarIdentifier, forKey: OWN)
                return calendar
            } catch {
                failed = error
            }
        }
        throw failed
    }

    /// Takes away the own calendars on this phone alone an earlier install of the app left: with nothing in them but tasks' events.
    private static func dropLeft() throws {
        guard SystemCalendars.allowed else { return }
        try saving {
            for calendar in store.calendars(for: .event) where calendar.title == NAME && account(calendar) == nil {
                if events(in: calendar, EVER).allSatisfy({ $0.url?.scheme == "nexttodo" }) { try store.removeCalendar(calendar, commit: false) }
            }
        }
    }

    /// The account `calendar` is synced with; none on this phone alone.
    private static func account(_ calendar: EKCalendar) -> String? { calendar.source.flatMap { $0.sourceType == .local ? nil : $0.title } }

    /// In the zone the app goes by, as its page has the days and times (Zone.swift).
    private static var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = NSTimeZone.default
        return calendar
    }

    private static func day(_ at: Date) -> Date { calendar.startOfDay(for: at) }

    /// A date alone is that day's, all day; one with a time, that moment; one with a span, from its start.
    private static func said(_ w: Wanted) -> Event {
        let at = { (date: String, time: String) -> Date in
            let parts = (date.split(separator: "-") + time.split(separator: ":")).map { Int($0)! }
            return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: parts[3], minute: parts[4]))!
        }
        guard let time = w.due.time else {
            return Event(title: w.title, notes: w.description, start: at(w.due.from?.date ?? w.due.date, "00:00"), end: at(w.due.date, "00:00"), allDay: true)
        }
        let end = at(w.due.date, time)
        // A start in the hour the clocks skip comes out later, maybe past the end: the moment alone then.
        let start = w.due.from.flatMap { f in f.time.map { at(f.date, $0) } } ?? end
        return Event(title: w.title, notes: w.description, start: min(start, end), end: end, allDay: false)
    }

    private static func said(_ e: EKEvent) -> Event {
        let last = e.isAllDay ? max(e.startDate, e.endDate.addingTimeInterval(-1)) : e.endDate!
        return Event(title: e.title ?? "", notes: e.notes ?? "", start: e.isAllDay ? day(e.startDate) : e.startDate, end: e.isAllDay ? day(last) : last, allDay: e.isAllDay)
    }

    /// Free, so that a task's day does not show busy to whoever sees the calendar's availability; the reminders are NextTodo's to give.
    private static func filled(_ event: EKEvent, _ e: Event, of task: String, in calendar: EKCalendar) -> EKEvent {
        event.calendar = calendar
        event.title = e.title
        event.notes = e.notes
        event.url = link(task)
        event.timeZone = e.allDay ? nil : NSTimeZone.default
        event.isAllDay = e.allDay
        event.startDate = e.start
        event.endDate = e.end
        event.alarms = nil
        if calendar.supportedEventAvailabilities.contains(.free) { event.availability = .free }
        return event
    }
}
