import EventKit
import UIKit

/// The system's calendars, for plugins to read (docs/design/plugins/runtime.md#系统日历).
enum SystemCalendars {
    private static let store = EKEventStore()

    /// Whether they may be read and written.
    static var allowed: Bool {
        let status = EKEventStore.authorizationStatus(for: .event)
        if #available(iOS 17, *) { return status == .fullAccess }
        return status == .authorized
    }

    /// As `allowed`; the user is asked where they weren't yet.
    static func ask() async throws -> Bool {
        guard EKEventStore.authorizationStatus(for: .event) == .notDetermined else { return allowed }
        if #available(iOS 17, *) { return try await store.requestFullAccessToEvents() }
        return try await store.requestAccess(to: .event)
    }

    /// `[{id, name, account?, color}]`, `account` where the calendar isn't on this device alone; but the app's own (`DeviceCalendar`).
    static func calendars() -> [[String: Any]] {
        store.calendars(for: .event).filter { $0.calendarIdentifier != DeviceCalendar.ownId }.map { c in
            var said: [String: Any] = ["id": c.calendarIdentifier, "name": c.title, "color": hex(c.cgColor)]
            if let source = c.source, source.sourceType != .local { said["account"] = source.title }
            return said
        }
    }

    /// What is in `calendars` on the days from `from` to `to`, each time of what repeats by itself, as `SystemEvent`s in
    /// `apps/web/src/plugins/api.ts` with the times in milliseconds; nil with one of the calendars there no more.
    static func events(in calendars: [String], from: String, to: String) -> [[String: Any]]? {
        let known = calendars.compactMap(store.calendar(withIdentifier:))
        guard known.count == calendars.count else { return nil }
        // The zone the app goes by, not the phone's (Zone.swift).
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = NSTimeZone.default
        let days = DateFormatter()
        days.locale = Locale(identifier: "en_US_POSIX")
        days.calendar = calendar
        days.timeZone = calendar.timeZone
        days.dateFormat = "yyyy-MM-dd"
        let end = calendar.date(byAdding: .day, value: 1, to: days.date(from: to)!)!
        let found = store.events(matching: store.predicateForEvents(withStart: days.date(from: from)!, end: end, calendars: known))
        // None of those the app wrote, here or on another device, called off or turned down.
        let turnedDown = { (e: EKEvent) in e.attendees?.contains { $0.isCurrentUser && $0.participantStatus == .declined } ?? false }
        return found.filter { !DeviceCalendar.wrote($0) && $0.status != .canceled && !turnedDown($0) }.sorted { $0.startDate < $1.startDate }.map { e in
            // All day, it ends as its last day does, or a second before.
            let at = { (d: Date) -> Any in e.isAllDay ? days.string(from: d) : Int(d.timeIntervalSince1970 * 1000) }
            // The server's id, as this device's own changes when all of the calendar is synced anew.
            var said: [String: Any] = [
                "id": e.calendarItemExternalIdentifier ?? e.calendarItemIdentifier, "calendar": e.calendar.calendarIdentifier, "title": e.title ?? "",
                "start": at(e.startDate), "end": at(e.isAllDay ? max(e.endDate.addingTimeInterval(-1), e.startDate) : e.endDate),
            ]
            if let place = e.location, !place.isEmpty { said["location"] = place }
            if let notes = e.notes, !notes.isEmpty { said["description"] = notes }
            let before = (e.alarms ?? []).map { a in Int((a.absoluteDate.map { e.startDate.timeIntervalSince($0) } ?? -a.relativeOffset) / 60) }
            if !before.isEmpty { said["reminders"] = before }
            if e.hasRecurrenceRules || e.isDetached {
                // The day it was meant for, one a day at most, in its own zone: the same whichever the app goes by.
                var own = calendar
                if !e.isAllDay, let zone = e.timeZone { own.timeZone = zone }
                let day = own.dateComponents([.year, .month, .day], from: e.occurrenceDate ?? e.startDate)
                said["occurrence"] = String(format: "%04d-%02d-%02d", day.year!, day.month!, day.day!)
            }
            return said
        }
    }

    private static func hex(_ color: CGColor) -> String {
        var (r, g, b) = (CGFloat(0), CGFloat(0), CGFloat(0))
        UIColor(cgColor: color).getRed(&r, green: &g, blue: &b, alpha: nil)
        let part = { (x: CGFloat) in Int((min(max(x, 0), 1) * 255).rounded()) }
        return String(format: "#%02x%02x%02x", part(r), part(g), part(b))
    }
}
