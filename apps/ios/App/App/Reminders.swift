import UserNotifications

/// Reminders (docs/ios.md#提醒): those the page hands over, given to the system, which shows each when due, the app running or not. What
/// shows when, and what of it stays, every phone has from the same rules (docs/reminders.md), told here what happens; how it shows is
/// this phone's. One thing at a time, on `queue`.
enum Reminders {
    static let queue = DispatchQueue(label: "cn.juniexd.nexttodo.reminders")

    private static let center = UNUserNotificationCenter.current()
    /// What the rules gave to have the next time.
    private static let KEPT = "reminders.kept"
    /// What versions before kept of it, each on its own, by the names the rules have for them.
    private static let KEPT_APART = [
        "list": "reminders.list", "digest": "reminders.digests", "badge": "reminders.badge", "notices": "reminders.notices", "made": "reminders.noticed",
        "every": "reminders.every", "done": "reminders.done", "handled": "reminders.snoozing", "snoozed": "reminders.snoozed",
    ]
    /// How the lists handed over say what they are of, and when the daily digest comes, none while off: what fetching them asks for
    /// (docs/ios.md#在后台取最新的). And how many have been handed over, or taken away: one fetched meanwhile is behind them.
    private static let TELLING = "reminders.telling"
    private static let DIGEST_TIME = "reminders.digestTime"
    private static let HANDED = "reminders.handed"
    /// The most the system keeps scheduled for an app.
    private static let MOST = 64

    /// Categories of a reminder: of a task that can be marked done when it shows, or one that cannot.
    static let DONE = "remind"
    static let WAITING = "remind-waiting"
    /// Of a daily digest, which has no actions: tapping it opens 接下来.
    private static let DIGEST = "digest"
    /// Of a plugin's notification without buttons: tapping it opens what it says. One with buttons has a category
    /// of its own, `category(_:)`.
    private static let NOTICE = "notice"
    /// What those at one moment are stacked under, with the moment.
    private static let TOGETHER = "together"
    /// Of what only changes the number on the icon, showing nothing.
    static let COUNT = "count"

    /// How long a reminder can be put off by, in minutes: the presets of Android's.
    static let SNOOZES = [15, 60, 180]

    /// A reminder as `apps/web/src/mobile.ts` gives it: `at` in ms; `occurrence`, the time it is of
    /// should the task repeat, the same for a task's reminders of one time; `completable`, whether it can
    /// be done from the reminder, which a repeating task's at a time of its own can't, being of none of
    /// its times; `note`, the line of the task's description it shows, when
    /// the settings say so; `waiting`, how many of its prerequisites are not done. `n`, of one to come: the how manyth time it comes
    /// again, 0 the first.
    private struct Reminder: Decodable {
        let task: String
        let at: Int64
        let occurrence: Occurrence?
        let completable: Bool
        let title: String
        let body: String
        let note: String?
        let waiting: Int
        let start: String?
        let start_time: String?
        let n: Int?

        /// What the notification says under the title.
        var text: String { [body, note].compactMap { $0 }.joined(separator: "\n") }
    }

    /// A daily digest: at `at`, in ms, of `tasks`.
    private struct Digest: Decodable {
        struct Left: Decodable {
            let title: String
        }

        let at: Int64
        let tasks: [Left]
    }

    /// A plugin's notification as `apps/web/src/plugins/here.ts` gives it: `key`, which it is; `made`, when it
    /// was scheduled; `from`, the plugin's name, none where the content is hidden; `open`, the address tapping it
    /// opens; `actions`, its buttons.
    private struct Notice: Decodable {
        let key: String
        let at: Int64
        let made: Int64
        let title: String
        let body: String
        let from: String?
        let open: String
        let actions: [NoticeAction]?
    }

    /// A button on a plugin's notification, opening `open`.
    private struct NoticeAction: Decodable {
        let title: String
        let open: String
    }

    /// What the rules say to do: what is to be kept; what to show at once, a reminder set elsewhere that came before this phone heard of it,
    /// or a plugin's scheduled for now; what may stay where it was shown, and whether the content is hidden; whether the time asked about is
    /// listed; the number on the icon; and what is ahead, each moment with that number then.
    private struct Reply: Decodable {
        struct Came: Decodable {
            let reminders: [Reminder]
            let notices: [Notice]
        }

        struct Stays: Decodable {
            let reminders: [Reminder]
            let notices: [Notice]
            let hide: Bool
        }

        struct Moment: Decodable {
            let at: Int64
            let badge: Int
            let reminders: [Reminder]
            let digest: Digest?
            let notices: [Notice]
        }

        let kept: String
        let came: Came
        let stays: Stays
        let listed: Bool?
        let badge: Int
        let ahead: [Moment]
    }

    private static var now: Int64 { Int64(Date().timeIntervalSince1970 * 1000) }

    /// What the rules are to have: put together where a version before kept it.
    private static var kept: String? {
        let defaults = UserDefaults.standard
        if let kept = defaults.string(forKey: KEPT) { return kept }
        let apart = KEPT_APART.compactMap { name, key in
            (defaults.data(forKey: key).map { String(decoding: $0, as: UTF8.self) } ?? defaults.string(forKey: key)).map { "\"\(name)\":\($0)" }
        }
        return apart.isEmpty ? nil : "{\(apart.joined(separator: ","))}"
    }

    /// Asks the rules what comes of `event` by `now`, and of what is ahead as many as the system takes.
    private static func ask(_ event: [String: Any], now: Int64 = now) throws -> Reply {
        dispatchPrecondition(condition: .onQueue(queue))
        // The number alone only where the system shows it: else it would take the reminders' places for nothing.
        let ahead: [String: Any] = ["most": MOST, "again": true, "badge": settings().badgeSetting == .enabled]
        let call = event.merging(["now": now, "on_time": true, "ahead": ahead]) { $1 }
        let reply = try LocalServer.remind(kept: kept, call: String(decoding: JSONSerialization.data(withJSONObject: call), as: UTF8.self))
        return try JSONDecoder().decode(Reply.self, from: Data(reply.utf8))
    }

    /// Tells the rules of `event`, and does what comes of it: keeps what they gave to be kept, has the system show what is ahead, and takes
    /// back what is not to stay.
    private static func tell(_ event: [String: Any]) throws {
        let now = now
        let reply = try ask(event, now: now)
        UserDefaults.standard.set(reply.kept, forKey: KEPT)
        for key in KEPT_APART.values { UserDefaults.standard.removeObject(forKey: key) }
        center.setBadgeCount(reply.badge)
        register(reply)
        schedule(reply, now: now)
        try settle(reply.stays)
        together(reply.came.reminders.map { request($0, at: now, trigger: nil, badge: reply.badge) } + reply.came.notices.map { request($0, trigger: nil, badge: reply.badge) }, at: now)
    }

    /// The same of something done on this phone, where only the log is there to tell of a failure.
    private static func note(_ what: String, _ event: [String: Any?]) {
        do { try tell(event.compactMapValues { $0 }.merging(["do": what]) { $1 }) } catch { RunLog.failed("the reminders' rules", error) }
    }

    /// `task`'s time `occurrence`, every time of it without one, is being done here, by change `id`: its reminders go, to come or shown,
    /// and the digests to come no longer list it, till a list has it done; those of a repeating task's next time stay.
    static func completing(id: String, task: String, occurrence: Occurrence?) {
        note("done", ["id": id, "task": task, "occurrence": occurrence?.json])
    }

    /// A reminder of `task` is being put off here, told the other devices by change `id`: a list behind it changes nothing of it.
    static func snoozing(id: String, task: String) { note("handled", ["id": id, "task": task]) }

    /// Change `id` became change `seq` on the server.
    static func sent(id: String, seq: Int64) { note("sent", ["id": id, "seq": seq]) }

    /// Change `id` was turned down: its time is to be done still.
    static func unmark(id: String) { note("refused", ["id": id]) }

    /// The actions on a reminder, in the app's language: as the app starts, before the system hands it
    /// one, and as the language changes, which those shown take too. And the buttons on the plugins'
    /// notifications, as they are handed over. On `queue`, lest one registering the notifications before take the place of one
    /// registering those handed over since.
    static func register() {
        do { register(try ask(["do": "look"])) } catch { RunLog.failed("the reminders' rules", error) }
    }

    /// The same, the plugins' notifications being those `reply` has: an action's identifier is the address it opens.
    private static func register(_ reply: Reply) {
        let later = SNOOZES.map { UNNotificationAction(identifier: "snooze-\($0)", title: $0 < 60 ? tr("snooze_minutes", $0) : tr("snooze_hours", $0 / 60), options: []) }
            + [UNNotificationAction(identifier: "snooze-tomorrow", title: tr("snooze_tomorrow"), options: [])]
        let notices = (reply.stays.notices + reply.ahead.flatMap(\.notices)).compactMap { n in
            n.actions.map { UNNotificationCategory(identifier: category(n), actions: $0.map { UNNotificationAction(identifier: $0.open, title: $0.title, options: [.foreground]) }, intentIdentifiers: []) }
        }
        center.setNotificationCategories(Set([
            UNNotificationCategory(identifier: DONE, actions: [UNNotificationAction(identifier: "done", title: tr("complete"), options: [])] + later, intentIdentifiers: []),
            UNNotificationCategory(identifier: WAITING, actions: later, intentIdentifiers: []),
        ] + notices))
    }

    /// Takes the lists the page hands over, as JSON, of its copy as of change `seq` (docs/reminders.md), with the plugins' `notices` and the
    /// latest `made` on the device then. `telling`, how they say what they are of, and `digestTime`, when the digest comes, are for fetching
    /// them. The first time there is something to show, asks for notifications.
    static func set(_ json: String, digest: String, notices: String, made: Int64, seq: Int64, again: Int?, badge: String, telling: String, digestTime: String?) throws {
        let value = { (json: String) in try JSONSerialization.jsonObject(with: Data(json.utf8)) }
        let lists = ["reminders": try value(json), "notices": try value(notices), "badge": try value(badge)]
        let digest = try value(digest) as! [String: Any]
        if (Array(lists.values) + [digest["list"]!]).contains(where: { !($0 as! [Any]).isEmpty }), settings().authorizationStatus == .notDetermined {
            _ = wait { done in center.requestAuthorization(options: [.alert, .sound, .badge]) { allowed, _ in done(allowed) } }
        }
        handed()
        UserDefaults.standard.set(telling, forKey: TELLING)
        UserDefaults.standard.set(digestTime, forKey: DIGEST_TIME)
        var event: [String: Any] = ["do": "handed", "digest": digest, "made": made, "seq": seq]
        event["every"] = again
        try tell(event.merging(lists) { $1 })
    }

    private static func handed() { UserDefaults.standard.set(UserDefaults.standard.integer(forKey: HANDED) + 1, forKey: HANDED) }

    /// How the lists handed over say what they are of and when the digest comes, and how many there have been by now.
    struct Asking {
        let telling: String
        let digest: String?
        let handed: Int
    }

    /// None before the page has handed any over, signed in.
    static var asking: Asking? {
        let defaults = UserDefaults.standard
        return defaults.string(forKey: TELLING).map { Asking(telling: $0, digest: defaults.string(forKey: DIGEST_TIME), handed: defaults.integer(forKey: HANDED)) }
    }

    /// Takes the lists fetched from the server, `{reminders, digest, seq}`, unless the page handed some over or signed out since `asking`.
    static func fetched(_ got: [String: Any], asking: Asking) throws {
        dispatchPrecondition(condition: .onQueue(queue))
        guard UserDefaults.standard.integer(forKey: HANDED) == asking.handed else { return }
        handed()
        try tell(got.merging(["do": "fetched"]) { $1 })
    }

    /// Takes back what was shown and is not to stay: its task done, deleted or moved, of a time done since, or of none where the reminder is
    /// of a time now that the task repeats. What says otherwise than it would now (another language, a new title, the content hidden
    /// since), or offers 完成 for a reminder of none of a repeating task's times, is shown again as it is now, in its place: without a
    /// sound, as on Android. Taken back, one of a time past would not come again.
    private static func settle(_ stays: Reply.Stays) throws {
        let reminders = Dictionary(stays.reminders.map { (id(task: $0.task, at: $0.at), $0) }) { first, _ in first }
        let notices = Dictionary(stays.notices.map { (id($0), $0) }) { first, _ in first }
        var gone: [String] = []
        let again = { (n: UNNotification, content: UNMutableNotificationContent) in
            quiet(content)
            content.threadIdentifier = n.request.content.threadIdentifier
            let request = UNNotificationRequest(identifier: n.request.identifier, content: content, trigger: nil)
            if let error = wait({ center.add(request, withCompletionHandler: $0) }) { throw error }
        }
        for n in wait({ center.getDeliveredNotifications(completionHandler: $0) }) {
            let c = n.request.content
            if isReminder(c) {
                guard let r = reminders[id(task: task(of: c), at: at(of: c))], occurrence(of: c) == r.occurrence else {
                    gone.append(n.request.identifier)
                    continue
                }
                if r.title != c.title || r.text != c.body || (c.categoryIdentifier == DONE && !r.completable) {
                    let content = content(r, at: now)
                    content.subtitle = c.subtitle
                    try again(n, content)
                }
            } else if isNotice(c) {
                guard let t = notices[n.request.identifier] else {
                    gone.append(n.request.identifier)
                    continue
                }
                if t.title != c.title || t.body != c.body || (t.from ?? "") != c.subtitle || t.open != c.userInfo["open"] as? String || category(t) != c.categoryIdentifier {
                    try again(n, content(t))
                }
            } else if c.categoryIdentifier == DIGEST, stays.hide, !c.body.isEmpty {
                // Hidden since it was shown, it lists titles still.
                gone.append(n.request.identifier)
            }
        }
        center.removeDeliveredNotifications(withIdentifiers: gone)
    }

    /// Whether `task`'s time `occurrence`, any without one, is still to be done: neither done since from
    /// one of its reminders, nor done or deleted elsewhere since the last list.
    static func listed(task: String, occurrence: Occurrence?) -> Bool {
        var event: [String: Any] = ["do": "look", "task": task]
        event["occurrence"] = occurrence?.json
        return (try? ask(event))?.listed == true
    }

    /// Hands the system a notification to show, at its time or at once. One it doesn't take never shows: the log is there to tell why.
    private static func add(_ request: UNNotificationRequest) {
        center.add(request) { if let error = $0 { RunLog.failed("a notification not taken by the system", error) } }
    }

    /// Hands it those of one moment, `at`: several ring once.
    private static func together(_ ringing: [UNNotificationRequest], at: Int64) {
        for (i, r) in ringing.enumerated() { add(ringing.count < 2 ? r : stacked(r, at: at, first: i == 0, others: ringing.count - 1)) }
    }

    /// Has the system show what is ahead by `reply`, in place of what it had: those of one moment together, the tasks' before the plugins';
    /// and the number on the icon as it is then, which changes at moments of its own too. `now`, when the rules were asked: all of it is after
    /// that, a trigger taking no time gone by.
    private static func schedule(_ reply: Reply, now: Int64) {
        center.removeAllPendingNotificationRequests()
        for m in reply.ahead {
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: Double(m.at - now) / 1000, repeats: false)
            together(m.reminders.map { request($0, at: m.at, trigger: trigger, badge: m.badge) } + m.notices.map { request($0, trigger: trigger, badge: m.badge) }, at: m.at)
            if let digest = m.digest { add(request(digest, hide: reply.stays.hide, trigger: trigger, badge: m.badge)) }
            if m.reminders.isEmpty, m.notices.isEmpty, m.digest == nil { add(request(counting: m.badge, at: m.at, trigger: trigger)) }
        }
        let next = reply.ahead.first.map { Date(timeIntervalSince1970: Double($0.at) / 1000).ISO8601Format() } ?? "none"
        RunLog.say("notifications scheduled: \(reply.ahead.count) moments, next \(next)")
    }

    /// Takes away every reminder and daily digest, those shown already too: signed out, or the data is gone. `made`, the latest of the
    /// plugins' notifications on the device then, where the page says.
    static func clear(made: Int64 = 0) {
        handed()
        UserDefaults.standard.removeObject(forKey: TELLING)
        UserDefaults.standard.removeObject(forKey: DIGEST_TIME)
        note("cleared", ["made": made])
        let digests = wait { center.getDeliveredNotifications(completionHandler: $0) }.filter { $0.request.content.categoryIdentifier == DIGEST }
        center.removeDeliveredNotifications(withIdentifiers: digests.map(\.request.identifier))
    }

    /// When a reminder put off by the action `snooze-<later>` comes again, in ms: so many minutes from now,
    /// or 09:00 tomorrow.
    static func until(_ later: Substring) -> Int64 {
        let now = Date()
        let calendar = Calendar.current
        let then = later == "tomorrow"
            ? calendar.date(bySettingHour: 9, minute: 0, second: 0, of: calendar.date(byAdding: .day, value: 1, to: now)!)!
            : now.addingTimeInterval(Double(Int(later)!) * 60)
        return Int64(then.timeIntervalSince1970 * 1000)
    }

    /// Shows the reminder of `content` again at `until` (ms), as it is then: its content hidden since, say.
    static func snooze(content: UNNotificationContent, until: Int64) {
        note("snoozed", ["task": task(of: content), "at": at(of: content), "until": until])
    }

    /// The reminder of `content` opened: it no longer comes again, and where it came again already, all of it goes.
    static func opened(content: UNNotificationContent) {
        let (task, at) = (task(of: content), at(of: content))
        note("opened", ["task": task, "at": at])
        let shown = wait { center.getDeliveredNotifications(completionHandler: $0) }
            .filter { isReminder($0.request.content) && Reminders.task(of: $0.request.content) == task && Reminders.at(of: $0.request.content) == at }
        center.removeDeliveredNotifications(withIdentifiers: shown.map(\.request.identifier))
    }

    /// Says a change made here was turned down: which, and why. Tapping it opens the app.
    static func refused(id: String, what: String, message: String) {
        let content = UNMutableNotificationContent()
        content.title = tr("failed_title", what)
        content.body = message
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
    }

    static func settings() -> UNNotificationSettings { wait { center.getNotificationSettings(completionHandler: $0) } }

    /// Asks for notifications, unless already asked: whether they are allowed.
    static func allow() -> Bool {
        if settings().authorizationStatus == .notDetermined {
            return wait { done in center.requestAuthorization(options: [.alert, .sound, .badge]) { allowed, _ in done(allowed) } }
        }
        return settings().authorizationStatus == .authorized
    }

    /// `r`, shown at `at` by `trigger`, at once without one. Come again, each time is a notification of its own.
    private static func request(_ r: Reminder, at: Int64, trigger: UNNotificationTrigger?, badge: Int) -> UNNotificationRequest {
        let id = id(task: r.task, at: r.at)
        let content = content(r, at: at)
        content.badge = badge as NSNumber
        return UNNotificationRequest(identifier: r.n == 0 ? id : "\(id) #\(r.n!)", content: content, trigger: trigger)
    }

    /// `request` as one of those at `at`, `others` besides it: they sound once (docs/ios.md#通知), by the `first`, which says how
    /// many more there are, a plugin's having no line for that; the others go quietly into the same stack.
    private static func stacked(_ request: UNNotificationRequest, at: Int64, first: Bool, others: Int) -> UNNotificationRequest {
        let content = request.content.mutableCopy() as! UNMutableNotificationContent
        content.threadIdentifier = "\(TOGETHER) \(at)"
        if !first { quiet(content) } else if isReminder(content) { content.subtitle = tr("others_at_once", others) }
        return UNNotificationRequest(identifier: request.identifier, content: content, trigger: request.trigger)
    }

    /// Has `content` go into the list only, without a sound or a banner.
    private static func quiet(_ content: UNMutableNotificationContent) {
        content.sound = nil
        content.interruptionLevel = .passive
    }

    /// Only the number on the icon, `count` from `at` on.
    private static func request(counting count: Int, at: Int64, trigger: UNNotificationTrigger) -> UNNotificationRequest {
        let content = UNMutableNotificationContent()
        content.badge = count as NSNumber
        content.categoryIdentifier = COUNT
        return UNNotificationRequest(identifier: "\(COUNT) \(at)", content: content, trigger: trigger)
    }

    /// What `r`'s notification says, shown at `at`.
    private static func content(_ r: Reminder, at: Int64) -> UNMutableNotificationContent {
        let content = UNMutableNotificationContent()
        content.title = r.title
        content.body = r.text
        content.sound = .default
        content.categoryIdentifier = completable(r, at: at) ? DONE : WAITING
        // A task's together.
        content.threadIdentifier = r.task
        // The reminder's own time, which one put off keeps.
        content.userInfo = ["task": r.task, "at": r.at]
        content.userInfo["occurrence"] = r.occurrence?.json
        return content
    }

    /// `d`, as `digestText` in apps/web/src/domain/reminders.ts says it; `hide`, without the titles.
    private static func request(_ d: Digest, hide: Bool, trigger: UNNotificationTrigger, badge: Int) -> UNNotificationRequest {
        let content = UNMutableNotificationContent()
        content.badge = badge as NSNumber
        content.title = tr("digest_title", d.tasks.count)
        content.body = hide ? "" : d.tasks.map(\.title).joined(separator: tr("list_separator"))
        content.sound = .default
        content.categoryIdentifier = DIGEST
        return UNNotificationRequest(identifier: "\(DIGEST) \(d.at)", content: content, trigger: trigger)
    }

    /// Plugin notification `n`, shown by `trigger`, at once without one.
    private static func request(_ n: Notice, trigger: UNNotificationTrigger?, badge: Int) -> UNNotificationRequest {
        let content = content(n)
        content.badge = badge as NSNumber
        return UNNotificationRequest(identifier: id(n), content: content, trigger: trigger)
    }

    /// What plugin notification `n` says: its plugin's name under the title. Tapping it opens `n.open`.
    private static func content(_ n: Notice) -> UNMutableNotificationContent {
        let content = UNMutableNotificationContent()
        content.title = n.title
        content.subtitle = n.from ?? ""
        content.body = n.body
        content.sound = .default
        content.categoryIdentifier = category(n)
        content.userInfo = ["open": n.open]
        return content
    }

    /// A plugin notification's: another at another time is another.
    private static func id(_ n: Notice) -> String { "\(NOTICE) \(n.at) \(n.key)" }

    /// A plugin notification's: one with buttons, of its own, as it was scheduled.
    private static func category(_ n: Notice) -> String { n.actions == nil ? NOTICE : "\(NOTICE) \(n.made)" }

    static func isNotice(_ content: UNNotificationContent) -> Bool {
        content.categoryIdentifier == NOTICE || content.categoryIdentifier.hasPrefix("\(NOTICE) ")
    }

    /// A reminder's notification: one for each of a task's reminders, which the system can't have take
    /// another's place once shown.
    private static func id(task: String, at: Int64) -> String { "\(task) \(at)" }

    /// Whether `r`'s task can be marked done as it shows at `at`: it can be, waits for nothing, and has
    /// started by then, by this phone's clock. Decided as it is scheduled: the app may not run when it shows.
    private static func completable(_ r: Reminder, at: Int64) -> Bool {
        guard r.completable, r.waiting == 0 else { return false }
        guard let start = r.start else { return true }
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.dateFormat = "yyyy-MM-dd HH:mm"
        // Compared as the clock shows them: a time daylight saving skips is of no moment, and one it repeats of two.
        return "\(start) \(r.start_time ?? "00:00")" <= format.string(from: Date(timeIntervalSince1970: Double(at) / 1000))
    }

    private static func isReminder(_ content: UNNotificationContent) -> Bool { [DONE, WAITING].contains(content.categoryIdentifier) }

    /// The time of the reminder `content` shows, which one put off keeps.
    static func at(of content: UNNotificationContent) -> Int64 { (content.userInfo["at"] as! NSNumber).int64Value }

    /// The time the reminder `content` shows is of; none of a task that does not repeat, nor shown by an
    /// earlier version.
    static func occurrence(of content: UNNotificationContent) -> Occurrence? {
        (content.userInfo["occurrence"] as? [String: Any]).map { Occurrence(due: $0["due"] as! String, completions: ($0["completions"] as! NSNumber).intValue) }
    }

    /// The task the reminder `content` shows is of.
    static func task(of content: UNNotificationContent) -> String { content.userInfo["task"] as! String }

    /// Waits for what the system answers `ask` with: off the main thread.
    private static func wait<T>(_ ask: (@escaping (T) -> Void) -> Void) -> T {
        var answer: T!
        let done = DispatchSemaphore(value: 0)
        ask {
            answer = $0
            done.signal()
        }
        done.wait()
        return answer
    }
}

/// What the user does with a notification: opens the task, marks it done, or puts it off; set as the
/// app starts, so that one done in the background, the app not running, is heard. UIKit takes `done`
/// on the main thread only: called on another, it ends the app.
final class NotificationActions: NSObject, UNUserNotificationCenterDelegate {
    static let shared = NotificationActions()

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler show: @escaping (UNNotificationPresentationOptions) -> Void) {
        // One shown again as it is now, in another language say, or going with another at the same moment, into the list only.
        let content = notification.request.content
        show(content.categoryIdentifier == Reminders.COUNT ? [.badge] : content.interruptionLevel == .passive ? [.list] : [.banner, .list, .sound])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        let request = response.notification.request
        RunLog.say("a notification answered: \(["done", UNNotificationDefaultActionIdentifier].contains(response.actionIdentifier) ? response.actionIdentifier : "another button")")
        if Reminders.isNotice(request.content) {
            // A button's identifier is the address it opens.
            let open = response.actionIdentifier == UNNotificationDefaultActionIdentifier ? request.content.userInfo["open"] as! String : response.actionIdentifier
            Opening.open(URL(string: open)!)
            return done()
        }
        guard [Reminders.DONE, Reminders.WAITING].contains(request.content.categoryIdentifier) else {
            Opening.open(URL(string: "nexttodo://home")!)
            return done()
        }
        let task = Reminders.task(of: request.content)
        let change = { (send: @escaping (Date) -> Void) -> Void in
            Task {
                await Changes.make(send)
                DispatchQueue.main.async { done() }
            }
        }
        switch response.actionIdentifier {
        case "done":
            change { at in
                let occurrence = Reminders.occurrence(of: request.content)
                // Nothing, should that time be done already, from another of its reminders still shown say: a repeating task would
                // move on twice.
                guard Reminders.queue.sync(execute: { Reminders.listed(task: task, occurrence: occurrence) }) else { return }
                Changes.complete(task: task, title: request.content.title, occurrence: occurrence, at: at)
            }
        case let action where action.hasPrefix("snooze-"):
            Reminders.queue.async {
                let until = Reminders.until(action.dropFirst("snooze-".count))
                Reminders.snooze(content: request.content, until: until)
                change { _ in Changes.snooze(task: task, title: request.content.title, at: Reminders.at(of: request.content), until: until) }
            }
        case UNNotificationDefaultActionIdentifier:
            Opening.open(URL(string: "nexttodo://task/\(task)")!)
            Reminders.queue.async { Reminders.opened(content: request.content) }
            done()
        default:
            done()
        }
    }
}
