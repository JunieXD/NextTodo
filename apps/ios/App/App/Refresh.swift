import BackgroundTasks
import Foundation

/// The latest from the server with the app not on the screen, whenever the system lets it run (docs/ios.md#在后台取最新的): what is set,
/// changed or done elsewhere reminds here as it should, not only once the app is opened.
enum Refresh {
    /// As Info.plist has it: a tool that signs the app anew may write another there.
    private static let id = (Bundle.main.object(forInfoDictionaryKey: "BGTaskSchedulerPermittedIdentifiers") as! [String])[0]
    /// The soonest it is asked for; the system goes by its power, and by how the app is used.
    private static let AFTER: TimeInterval = 15 * 60
    /// How long the drive is waited for, in local mode, of the half a minute the system gives.
    private static let PULL_MS: UInt64 = 15_000

    private static let queue = DispatchQueue(label: "cn.juniexd.nexttodo.refresh")

    /// As the app starts, before it has finished: later, the system doesn't take it.
    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: id, using: queue) { task in
            RunLog.say("woken to refresh")
            // Out of time, what was had by then stays.
            let ended = Once()
            task.expirationHandler = { ended.run { task.setTaskCompleted(success: false) } }
            Task {
                let done = await fetch()
                ended.run { task.setTaskCompleted(success: done) }
            }
        }
    }

    /// Asks the system for the next, in place of one asked for before, where others may change what reminds here: in local mode, through a
    /// drive, which its server tells once it runs.
    static func ask() {
        guard Reminders.queue.sync(execute: { Reminders.asking }) != nil,
              !Local.on || LocalServer.syncing() || !Local.queue.sync(execute: { Local.running }) else { return }
        let request = BGAppRefreshTaskRequest(identifier: id)
        request.earliestBeginDate = Date(timeIntervalSinceNow: AFTER)
        do { try BGTaskScheduler.shared.submit(request) } catch { RunLog.failed("no refresh in the background", error) }
    }

    /// Sends the changes kept for later, and has the reminders as the server has them then. Whether it did.
    static func fetch() async -> Bool {
        let done = await withCheckedContinuation { done in
            queue.async {
                do {
                    try latest()
                    done.resume(returning: true)
                } catch {
                    RunLog.failed("not refreshed", error)
                    done.resume(returning: false)
                }
            }
        }
        await Widgets.refresh()
        return done
    }

    private static func latest() throws {
        try startLocal()
        if Local.on { LocalServer.pull(waitMs: PULL_MS) }
        Changes.queue.sync { _ = Changes.send() }
        guard let asking = Reminders.queue.sync(execute: { Reminders.asking }), let session = Server.session, let token = session.token else { return }
        do {
            let got = try Server.reminders(url: session.url, token: token, telling: asking.telling, digest: asking.digest)
            try Reminders.queue.sync { try Reminders.fetched(got, asking: asking) }
        } catch let e as HttpError where e.status == 401 && Server.token == token {
            // Signed out from elsewhere: nothing of theirs reminds here any more. The page finds out as it opens.
            Reminders.queue.sync { Reminders.clear() }
            throw e
        }
    }

    /// Has local mode's server run, in local mode; then asks for the next time, whether it does or not.
    private static func startLocal() throws {
        defer { ask() }
        guard Local.on else { return }
        let there = try Local.queue.sync { try Local.running ? Local.resume() : !Local.open().isEmpty }
        guard there else { throw URLError(.cannotConnectToHost) }
    }

    /// Runs the first of what is given to it.
    private final class Once {
        private let lock = NSLock()
        private var ran = false

        func run(_ work: () -> Void) {
            lock.lock()
            defer { lock.unlock() }
            if !ran { work() }
            ran = true
        }
    }
}
