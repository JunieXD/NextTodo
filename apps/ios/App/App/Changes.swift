import Foundation

/// Changes made natively, without the app's page: tasks marked done on a reminder or a widget, and reminders put off
/// there, for the user's other devices to follow (docs/ios.md#原生发出的改动). They go to the server in the order made; offline they are kept, and sent
/// with the next one or as the app comes to the front; the page takes them in too when it opens. One
/// thing at a time, on `queue`.
enum Changes {
    static let queue = DispatchQueue(label: "cn.juniexd.nexttodo.changes")

    /// The changes not sent yet, as JSON of `Kept`.
    private static let KEPT = "changes.kept"
    /// Who is signed in, as the page last said; none before it first has.
    private static let USER = "changes.user"

    enum Outcome {
        /// The server has it.
        case sent
        /// Kept, to send later: offline, or signed out meanwhile.
        case kept
        /// Turned down by the server; `message` is its reason, for the user.
        case refused(String)
    }

    /// A reminder of a task put off: the one at `at`, until then.
    private struct Handle: Codable {
        let at: Int64
        let until: Int64
    }

    /// A change kept to send: `task` done on `today` at `time`, as it was there then (no time in one kept by an app of before
    /// 1.11), its time `occurrence` should it repeat (none in one kept by an earlier version); or its reminder put off, `handle`. `what` names it
    /// for the user, as in `完成“交房租”`, and `user` is who was signed in, once the page has said.
    private struct Change: Codable {
        let id: String
        let task: String
        let today: String?
        let time: String?
        let occurrence: Occurrence?
        let handle: Handle?
        let what: String
        var user: String?

        /// As the server and the page take it: should the list it was done from be behind, that time
        /// done already, the server does not do the next (docs/api.md#改动).
        var mutation: [String: Any] {
            if let handle { return ["id": id, "ops": [["op": "reminder.handle", "task": task, "at": handle.at, "until": handle.until]]] }
            var op: [String: Any] = ["op": "task.update", "id": task, "done": true]
            op["today"] = today
            op["occurrence"] = occurrence?.json
            var change: [String: Any] = ["id": id, "ops": [op]]
            change["today"] = today
            change["time"] = time
            return change
        }
    }

    /// What `KEPT` holds, oldest first: in a format of its own, which later versions read in. One not
    /// read, of another format, counts as none. Format 1 had only tasks done.
    private struct Kept: Codable {
        static let current = 2
        var format = current
        let changes: [Change]
    }

    private static var kept: [Change] {
        get {
            let read = UserDefaults.standard.data(forKey: KEPT).flatMap { try? JSONDecoder().decode(Kept.self, from: $0) }
            return read.flatMap { (1...Kept.current).contains($0.format) ? $0.changes : nil } ?? []
        }
        set { UserDefaults.standard.set(try! JSONEncoder().encode(Kept(changes: newValue)), forKey: KEPT) }
    }

    private static var user: String? { UserDefaults.standard.string(forKey: USER) }

    /// Does `work`, which makes a change, on `queue`, told when it was asked for, and has the widgets show what came of it: in local mode with the server to answer
    /// it, started, or started again where it was should the system have taken its port while the app was suspended. Should it not be,
    /// the change is kept for later.
    static func make(_ work: @escaping (_ at: Date) -> Void) async {
        let at = Date()
        await withCheckedContinuation { done in
            Local.queue.async {
                if Local.on {
                    if Local.running { _ = Local.resume() } else { _ = try? Local.open() }
                }
                queue.async {
                    work(at)
                    done.resume()
                }
            }
        }
        await Widgets.refresh()
    }

    /// Marks `task`, titled `title`, done from here `at` then, at its time `occurrence` should it repeat; a
    /// repeating one moves on from there. Done or kept, its reminders go, and the widgets are without it; turned
    /// down, a notification says why.
    static func complete(task: String, title: String, occurrence: Occurrence?, at: Date) {
        dispatchPrecondition(condition: .onQueue(queue))
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.dateFormat = "yyyy-MM-dd HH:mm"
        let now = format.string(from: at).split(separator: " ").map(String.init)
        let change = Change(id: Server.uuid7(), task: task, today: now[0], time: now[1], occurrence: occurrence, handle: nil, what: tr("completing", title), user: user)
        kept.append(change)
        // Once kept, before it may be sent: a list handed over behind it leaves that time out.
        Reminders.queue.sync { Reminders.completing(id: change.id, task: task, occurrence: occurrence) }
        Widgets.queue.sync { Widgets.mark(task, occurrence, doneBy: -1) }
        if case let .refused(message) = send(mine: change.id) {
            Reminders.queue.sync { Reminders.refused(id: Server.uuid7(), what: change.what, message: message) }
        }
    }

    /// Tells the user's other devices the reminder of `task`, titled `title`, at `at` was put off `until` then
    /// (docs/design/dates.md#提醒).
    static func snooze(task: String, title: String, at: Int64, until: Int64) {
        dispatchPrecondition(condition: .onQueue(queue))
        // Its `what` is never told: turned down, it goes untold.
        let change = Change(id: Server.uuid7(), task: task, today: nil, time: nil, occurrence: nil, handle: Handle(at: at, until: until), what: title, user: user)
        kept.append(change)
        Reminders.queue.sync { Reminders.snoozing(id: change.id, task: task) }
        send()
    }

    /// Sends the changes kept, in order, until one cannot go: what became of `mine`. Without a session
    /// they wait for the next.
    @discardableResult
    static func send(mine: String? = nil) -> Outcome {
        dispatchPrecondition(condition: .onQueue(queue))
        var outcome = Outcome.kept
        // Both as they are now, for the whole batch: the page or local mode may change them meanwhile.
        guard let session = Server.session, let token = session.token else { return outcome }
        let url = session.url
        for change in kept {
            let id = change.id
            do {
                let seq = try Server.mutate(url: url, token: token, change.mutation)
                Reminders.queue.sync { Reminders.sent(id: id, seq: seq) }
                if change.handle == nil { Widgets.queue.sync { Widgets.mark(change.task, change.occurrence, doneBy: seq) } }
                kept.removeAll { $0.id == id }
                if id == mine { outcome = .sent }
            } catch let e as HttpError where e.status == 401 || e.status == 408 || e.status == 429 || e.status >= 500 {
                // Kept: for when the same user signs in again, as the page keeps its own; or for later,
                // past what may pass.
                return outcome
            } catch let e as HttpError {
                // Before it goes from the queue: stopped in between, nothing is left out that is not sent.
                Reminders.queue.sync { Reminders.unmark(id: id) }
                if change.handle == nil { Widgets.queue.sync { Widgets.mark(change.task, change.occurrence, doneBy: nil) } }
                kept.removeAll { $0.id == id }
                // A reminder put off here all the same, only not followed elsewhere, as by an older server:
                // nothing to tell (docs/ios.md#原生发出的改动).
                if change.handle != nil { continue }
                if id == mine {
                    outcome = .refused(e.message)
                } else {
                    Reminders.queue.sync { Reminders.refused(id: id, what: change.what, message: e.message) }
                }
            } catch {
                return outcome
            }
        }
        return outcome
    }

    /// Signing in as `user`, before the session's token is written: the changes kept of anyone else
    /// go, so that none is sent under it. So do those from before the page first said who was signed
    /// in: whose they are is not known.
    static func signIn(user: String) {
        dispatchPrecondition(condition: .onQueue(queue))
        kept = kept.filter { $0.user == user }
        UserDefaults.standard.set(user, forKey: USER)
    }

    /// The page opened a session of `user`: the changes kept for them, as JSON `[{id, ops}]`, which it
    /// takes in, to show and send as its own. They stay kept here and are sent from here too, the
    /// server taking each once, so that none is lost should the app end before the page has saved
    /// them. Those of anyone else go; ones from before the page first said who is signed in were made in
    /// this session, signing in since having deleted them.
    static func takeOver(user: String) -> String {
        dispatchPrecondition(condition: .onQueue(queue))
        let theirs = kept.filter { ($0.user ?? user) == user }.map { change in
            var change = change
            change.user = user
            return change
        }
        kept = theirs
        UserDefaults.standard.set(user, forKey: USER)
        return String(data: try! JSONSerialization.data(withJSONObject: theirs.map(\.mutation)), encoding: .utf8)!
    }

    /// The server has answered the changes `ids` that the page had taken over, which it knows the outcome of: they are not to be sent
    /// from here again, a refused one maybe taken by then, and its lists are as they left them.
    static func settle(_ ids: [String]) {
        dispatchPrecondition(condition: .onQueue(queue))
        for change in kept where ids.contains(change.id) {
            Reminders.queue.sync { Reminders.unmark(id: change.id) }
            if change.handle == nil { Widgets.queue.sync { Widgets.mark(change.task, change.occurrence, doneBy: nil) } }
        }
        kept.removeAll { ids.contains($0.id) }
    }

    /// Deletes the changes kept, and who is signed in: signed out, or the data is gone.
    static func forget() {
        dispatchPrecondition(condition: .onQueue(queue))
        UserDefaults.standard.removeObject(forKey: KEPT)
        UserDefaults.standard.removeObject(forKey: USER)
    }
}
