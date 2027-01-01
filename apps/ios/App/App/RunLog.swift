import UIKit
import UserNotifications

/// The app's log (docs/ios.md#运行日志), in a file, for a user to send along when something went wrong: the system's is out of
/// their reach. It tells what the phone is and what went on, but never what the user wrote nor who they are: it has words of the
/// app's own, numbers and the system's names and versions; of a failure its kind and where, not its message, which may have a
/// title or an address in it. Local mode's server writes one beside it (`crates/ios`).
enum RunLog {
    static let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("log")

    /// The lines are written in turn on it.
    private static let queue = DispatchQueue(label: "cn.juniexd.nexttodo.log")

    /// The file goes aside at this, in place of the one before, as the computer's does (crates/server/src/log_file.rs).
    private static let MAX = 2 << 20

    /// As the app starts, on the main thread.
    static func open() {
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        say("process started")
        let refresh = UIApplication.shared.backgroundRefreshStatus.rawValue
        queue.async { for line in about(refresh) { write(Date(), line) } }
        NotificationCenter.default.addObserver(forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: nil) { _ in say("memory short") }
    }

    static func say(_ text: String) {
        let at = Date()
        queue.async { write(at, text) }
    }

    /// `what` failed with `e`: what kind it is, by its domain and code.
    static func failed(_ what: String, _ e: Error) {
        let status = (e as? HttpError).map { " \($0.status)" } ?? ""
        let e = e as NSError
        say("\(what): \(e.domain) \(e.code)\(status)")
    }

    private static func write(_ at: Date, _ text: String) {
        dispatchPrecondition(condition: .onQueue(queue))
        let file = dir.appendingPathComponent("nexttodo.log")
        let size = (try? FileManager.default.attributesOfItem(atPath: file.path)[.size] as? Int) ?? 0
        if size > MAX {
            let aside = dir.appendingPathComponent("nexttodo.1.log")
            try? FileManager.default.removeItem(at: aside)
            try? FileManager.default.moveItem(at: file, to: aside)
        }
        // The storage full, say, is no reason for the app to fail.
        guard let out = OutputStream(url: file, append: true) else { return }
        out.open()
        defer { out.close() }
        let line = Array("\(at.ISO8601Format(.iso8601(timeZone: .gmt, includingFractionalSeconds: true))) \(text)\n".utf8)
        out.write(line, maxLength: line.count)
    }

    /// What the phone is, and what it lets the app do, as of now; `refresh`, whether it may run in the background.
    private static func about(_ refresh: Int) -> [String] {
        var system = utsname()
        uname(&system)
        let model = withUnsafeBytes(of: &system.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
        let info = Bundle.main.infoDictionary!
        let mode = Local.on ? "local mode" : Server.session?.token != nil ? "signed in to a server" : "signed out"
        let notifications = Reminders.settings()
        return [
            "NextTodo \(info["CFBundleShortVersionString"]!) (\(info["CFBundleVersion"]!)), \(mode)",
            "\(model), \(ProcessInfo.processInfo.operatingSystemVersionString), \(Locale.preferredLanguages.first ?? ""), \(TimeZone.current.identifier)",
            "allowed: notifications \(notifications.authorizationStatus.rawValue), alerts \(notifications.alertSetting.rawValue), sound \(notifications.soundSetting.rawValue), "
                + "lock screen \(notifications.lockScreenSetting.rawValue), in the background \(refresh); low power \(ProcessInfo.processInfo.isLowPowerModeEnabled)",
            "the group shared with the widgets: \(AppGroup.directory == nil ? "none" : "there"), their intents: \(Signed.findsIntents ? "found" : "not found, by how it is signed")",
        ]
    }

    /// All of it in one file, written anew each time, what the phone is now first: to share.
    static func gather(_ refresh: Int) throws -> URL {
        try queue.sync {
            var all = Data((["shared at \(Date().ISO8601Format())"] + about(refresh)).joined(separator: "\n").utf8)
            for name in ["nexttodo.1.log", "nexttodo.log", "server.1.log", "server.log"] {
                guard let text = try? Data(contentsOf: dir.appendingPathComponent(name)) else { continue }
                all += Data("\n\n== \(name)\n".utf8) + text
            }
            let to = FileManager.default.temporaryDirectory.appendingPathComponent("nexttodo-log.txt")
            try all.write(to: to)
            return to
        }
    }
}
