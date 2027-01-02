import Capacitor
import CoreHaptics
import CoreLocation
import EventKit
import QuickLook
import UIKit
import UniformTypeIdentifiers

/// What to tell the user of `e`, which made `what` fail, in the app's language. The log says where it
/// failed, not `what`, which is in the user's language.
func forUser(_ what: String, _ e: Error, file: String = #fileID, line: Int = #line) -> String {
    RunLog.failed("told the user of a failure at \(file):\(line)", e)
    switch e {
    case let e as Failure: return e.message
    case let e as Local.StartFailed: return e.message
    case let e as HttpError: return tr("failed_because", what, e.message)
    case is URLError: return tr("failed_offline", what)
    default:
        NSLog("%@", "\(file):\(line): \(e)")
        return tr("failed_retry", what)
    }
}

/// What the web app asks of iOS beyond the stock plugins: the methods of `apps/web/src/mobile.ts` that
/// iOS has (docs/ios.md#结构).
@objc(NextTodoPlugin)
public class NextTodoPlugin: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate, QLPreviewControllerDataSource, CLLocationManagerDelegate {
    public let identifier = "NextTodoPlugin"
    public let jsName = "NextTodo"
    public let pluginMethods: [CAPPluginMethod] = [
        "setReminders", "clearReminders", "reminderSettings", "allowNotifications", "signIn", "takeChanges", "forgetChanges",
        "openAppSettings", "appInfo", "openLocal", "startLocal", "setLocalMode", "restart", "backupLocal", "prepareRestore",
        "commitRestore", "writeAttachment", "openAttachment", "saveAttachment", "scanQr", "findComputer", "certificateInvalid",
        "appIcon", "setAppIcon", "setShortcuts", "setLanguage", "setTimeZone", "haptic", "vibrate", "location",
        "systemCalendars", "systemEvents", "calendar", "calendars", "setCalendar", "updateCalendar", "clearCalendar", "checkPermissions", "requestPermissions",
        "settleChanges", "updateLists", "clearWidgets", "updateDays", "updateColors", "updateCountdown",
        "log", "shareLog", "share", "openedFile", "setSteps",
    ].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)! }

    /// In the temporary directory, the attachments' files written to be opened or saved.
    private static let attachments = FileManager.default.temporaryDirectory.appendingPathComponent("attachments")
    /// Writing the attachments' files, one at a time.
    private let files = DispatchQueue(label: "cn.juniexd.nexttodo.attachments")
    /// Who hears what the user picks in the document picker showing; on the main thread.
    private var picked: ((URL?) -> Void)?
    /// The file the preview showing has.
    private var previewing: URL?
    /// What `haptic` touches with; on the main thread.
    private lazy var impact = UIImpactFeedbackGenerator(style: .medium)
    private lazy var selection = UISelectionFeedbackGenerator()
    /// What `vibrate` plays on, kept between calls; on the main thread.
    private var haptics: CHHapticEngine?
    /// What `location` asks, made on first use; on the main thread.
    private var locator: CLLocationManager?
    /// The calls to `location` waiting for an answer; on the main thread.
    private var locating: [CAPPluginCall] = []

    /// What takes the page a step back from the screen's edge; on the main thread.
    private var edge: EdgeBack?

    /// The attachments opened in the last run go as the page loads.
    override public func load() {
        try? FileManager.default.removeItem(at: Self.attachments)
        edge = EdgeBack(bridge!.webView!, passed: { self.notifyListeners("edge", data: ["back": false]) }, went: { self.notifyListeners("edge", data: ["back": true]) })
    }

    /// Whether the page has a step to take back, for a finger from the screen's edge.
    @objc func setSteps(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.edge!.steps = call.getBool("any")!
            call.resolve()
        }
    }

    /// Does `work`, which is to `what`, on `queue`: resolves `call` with what it gives, or rejects it
    /// with what to tell the user.
    private func work(_ call: CAPPluginCall, _ what: String, on queue: DispatchQueue, _ work: @escaping () throws -> [String: Any]) {
        queue.async {
            do {
                call.resolve(try work())
            } catch {
                call.reject(forUser(what, error))
            }
        }
    }

    /// Hands over the reminders, as JSON in the shape `apps/web/src/mobile.ts` gives
    /// (docs/ios.md#提醒). The first time there are some, asks for notifications.
    @objc func setReminders(_ call: CAPPluginCall) {
        work(call, tr("setting_reminders"), on: Reminders.queue) {
            try Reminders.set(call.getString("reminders")!, digest: call.getString("digest")!, notices: call.getString("notices")!, made: Int64(call.getInt("made")!), seq: Int64(call.getInt("seq")!), again: call.getInt("again"), badge: call.getString("badge")!, telling: call.getString("telling")!, digestTime: call.getString("digestTime"))
            return [:]
        }
    }

    @objc func clearReminders(_ call: CAPPluginCall) {
        work(call, tr("clearing_reminders"), on: Reminders.queue) {
            Reminders.clear(made: Int64(call.getInt("made")!))
            return [:]
        }
    }

    /// Whether notifications are allowed; on iOS they come on time, without a card. And whether the app may fetch the latest in the
    /// background (docs/ios.md#在后台取最新的): low power turns that off for a while, which is the user's to know.
    @objc func reminderSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let background = UIApplication.shared.backgroundRefreshStatus == .available || ProcessInfo.processInfo.isLowPowerModeEnabled
            self.work(call, tr("reading_notification_settings"), on: Reminders.queue) {
                let status = Reminders.settings().authorizationStatus
                return ["notify": status != .denied && status != .notDetermined, "exact": true, "card": false, "overlay": false, "background": background]
            }
        }
    }

    @objc func allowNotifications(_ call: CAPPluginCall) {
        work(call, tr("asking_notifications"), on: Reminders.queue) { ["notify": Reminders.allow()] }
    }

    /// Signing in as `user`, before the token is written: the changes made natively for anyone else go.
    @objc func signIn(_ call: CAPPluginCall) {
        work(call, tr("deleting_others_changes"), on: Changes.queue) {
            Changes.signIn(user: call.getString("user")!)
            return [:]
        }
    }

    /// The changes made natively for `user` and not sent yet, as JSON `[{id, ops}]`, which the page
    /// takes in; anyone else's go (docs/ios.md#原生发出的改动).
    @objc func takeChanges(_ call: CAPPluginCall) {
        work(call, tr("reading_changes"), on: Changes.queue) { ["changes": Changes.takeOver(user: call.getString("user")!)] }
    }

    /// The server has answered the changes `ids` the page took in, which it knows the outcome of.
    @objc func settleChanges(_ call: CAPPluginCall) {
        work(call, tr("deleting_changes"), on: Changes.queue) {
            Changes.settle(call.getArray("ids", String.self)!)
            return [:]
        }
    }

    /// All the widgets can be set to show, as JSON (docs/ios.md#小组件).
    @objc func updateLists(_ call: CAPPluginCall) {
        work(call, tr("updating_widgets"), on: Widgets.queue) {
            try Widgets.hand(lists: call.getString("lists")!, seq: Int64(call.getInt("seq")!), nextStart: call.getString("nextStart"), plugins: call.getArray("plugins", String.self)!)
            return [:]
        }
    }

    @objc func clearWidgets(_ call: CAPPluginCall) {
        work(call, tr("updating_widgets"), on: Widgets.queue) {
            try Widgets.clear()
            return [:]
        }
    }

    @objc func updateDays(_ call: CAPPluginCall) {
        work(call, tr("updating_widgets"), on: Widgets.queue) {
            try Widgets.keep(WidgetFiles.days, call.getString("days")!)
            return [:]
        }
    }

    @objc func updateColors(_ call: CAPPluginCall) {
        work(call, tr("updating_widgets"), on: Widgets.queue) {
            try Widgets.keep(WidgetFiles.colors, call.getString("colors")!)
            return [:]
        }
    }

    @objc func updateCountdown(_ call: CAPPluginCall) {
        work(call, tr("updating_widgets"), on: Widgets.queue) {
            try Widgets.countdown(all: call.getBool("on")!, tags: call.getArray("tags", String.self)!)
            return [:]
        }
    }

    /// Signed out: the changes made natively and not sent yet go.
    @objc func forgetChanges(_ call: CAPPluginCall) {
        work(call, tr("deleting_changes"), on: Changes.queue) {
            Changes.forget()
            return [:]
        }
    }

    /// The app's page in the system's settings, or the one of its `notifications`.
    @objc func openAppSettings(_ call: CAPPluginCall) {
        let page = call.getBool("notifications") == true ? UIApplication.openNotificationSettingsURLString : UIApplication.openSettingsURLString
        DispatchQueue.main.async {
            UIApplication.shared.open(URL(string: page)!)
            call.resolve()
        }
    }

    /// Has the menu of the app's icon list the plugins' `shortcuts`, each by its link (docs/ios.md#插件的快捷入口): the system
    /// shows the first four.
    @objc func setShortcuts(_ call: CAPPluginCall) {
        struct Shortcut: Decodable {
            let plugin, id, title: String
            let of: String?
        }
        let shortcuts = try! JSONDecoder().decode([Shortcut].self, from: Data(call.getString("shortcuts")!.utf8))
        DispatchQueue.main.async {
            // No picture of a plugin's own: the system takes its symbols and those in the app alone.
            let icon = UIApplicationShortcutIcon(systemImageName: "puzzlepiece.extension")
            UIApplication.shared.shortcutItems = shortcuts.map {
                let link = "nexttodo://shortcut/\($0.plugin)/\($0.id)" as NSString
                return UIApplicationShortcutItem(type: "shortcut", localizedTitle: $0.title, localizedSubtitle: $0.of, icon: icon, userInfo: ["link": link])
            }
            call.resolve()
        }
    }

    /// This build's version, and its build number, the count of commits.
    @objc func appInfo(_ call: CAPPluginCall) {
        let info = Bundle.main.infoDictionary!
        call.resolve(["version": info["CFBundleShortVersionString"]!, "native": Int(info["CFBundleVersion"] as! String)!])
    }

    /// Local mode (`Local`): the server's address, the session's token, the local user and the epoch.
    /// Starts the server, should it not run, or not be at its address any more; rejects with code `locked` while it still lets go of its
    /// data, having just stopped.
    @objc func openLocal(_ call: CAPPluginCall) {
        Local.queue.async {
            do {
                call.resolve(try Local.open())
            } catch let e as Local.StartFailed {
                call.reject(e.message, e.locked ? "locked" : nil)
            } catch {
                call.reject(forUser(tr("opening_local"), error))
            }
        }
    }

    /// The web app's language, `language` as its `Language` has it, which the notifications and the app's
    /// own screens speak too (docs/design/languages.md#用哪种).
    @objc func setLanguage(_ call: CAPPluginCall) {
        if Language.set(call.getString("language")!) {
            Reminders.queue.sync { Reminders.register() }
            Widgets.queue.async { Widgets.speak() }
        }
        call.resolve()
    }

    /// The time zone the web app goes by, `zone`, for the reminders to go by it too; none for the phone's
    /// (docs/design/dates.md#时区).
    @objc func setTimeZone(_ call: CAPPluginCall) {
        Zone.set(call.getString("zone"))
        Widgets.queue.async { Widgets.speak() }
        call.resolve()
    }

    /// Starts local mode's server here, to enter it: the local user, whose data it has.
    @objc func startLocal(_ call: CAPPluginCall) {
        work(call, tr("starting_local"), on: Local.queue) { ["user": try Local.start()["user"]!] }
    }

    /// Enters local mode, or leaves it, from the page's next load: see `restart`.
    @objc func setLocalMode(_ call: CAPPluginCall) {
        work(call, tr("switching_local"), on: Local.queue) {
            Local.set(on: call.getBool("on")!)
            return [:]
        }
    }

    /// What starting the app afresh does elsewhere: the server stops, and the page loads again.
    @objc func restart(_ call: CAPPluginCall) {
        let page = bridge?.viewController as? CAPBridgeViewController
        Local.queue.async {
            Local.stop()
            call.resolve()
            DispatchQueue.main.async { page?.loadWebView() }
        }
    }

    /// Scans a QR code that starts with `prefix`: `text`, or nothing when the user closed the scanner.
    @objc func scanQr(_ call: CAPPluginCall) {
        let prefix = call.getString("prefix")!
        DispatchQueue.main.async {
            let scan = ScanViewController(prefix: prefix) { text in call.resolve(text.map { ["text": $0] } ?? [:]) }
            self.bridge?.viewController?.present(scan, animated: true)
        }
    }

    /// Looks on the local network for the computer with id `computer` for at most `ms`: `server`, where it
    /// is, if found (docs/local/lan.md#地址变了).
    @objc func findComputer(_ call: CAPPluginCall) {
        Computers.find(call.getString("computer")!, within: Double(call.getInt("ms")!) / 1000) { server in
            call.resolve(server.map { ["server": $0] } ?? [:])
        }
    }

    /// Whether connecting to `url` fails for the certificate the server shows: one not trusted, out of
    /// date or for another name (docs/web.md#出错). An address as typed may be no URL at all.
    @objc func certificateInvalid(_ call: CAPPluginCall) {
        guard let url = URL(string: call.getString("url")!) else {
            call.resolve(["invalid": false])
            return
        }
        var request = URLRequest(url: url, timeoutInterval: 10)
        request.httpMethod = "HEAD"
        URLSession.shared.dataTask(with: request) { _, _, error in
            let invalid: Set<URLError.Code> = [.serverCertificateUntrusted, .serverCertificateHasUnknownRoot, .serverCertificateHasBadDate, .serverCertificateNotYetValid]
            call.resolve(["invalid": (error as? URLError).map { invalid.contains($0.code) } ?? false])
        }.resume()
    }

    /// The app icon shown, "<accent>-<base>" (docs/ios.md#app-图标): the app's own, or one of the others,
    /// each `AppIcon-` and its name.
    @objc func appIcon(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let name = UIApplication.shared.alternateIconName
            call.resolve(["icon": name.map { String($0.dropFirst("AppIcon-".count)) } ?? "emerald-dark"])
        }
    }

    /// Shows the app icon `icon`, one of the others by name even for the app's own; iOS says so in an alert.
    @objc func setAppIcon(_ call: CAPPluginCall) {
        let icon = call.getString("icon")!
        DispatchQueue.main.async {
            UIApplication.shared.setAlternateIconName("AppIcon-\(icon)") { error in
                if let error { call.reject(forUser(tr("changing_icon"), error)) } else { call.resolve() }
            }
        }
    }

    /// Writes a backup named `name` and asks where to save it: `saved`, the file's name, or nothing when
    /// the user cancelled. Through a file in the temporary directory, which the server writes.
    @objc func backupLocal(_ call: CAPPluginCall) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let file = dir.appendingPathComponent(call.getString("name")!)
        Local.queue.async {
            do {
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                try Local.backup(to: file)
            } catch {
                return call.reject(forUser(tr("backing_up"), error))
            }
            let clear = { _ = try? FileManager.default.removeItem(at: dir) }
            self.pick(call, UIDocumentPickerViewController(forExporting: [file], asCopy: true), refused: clear) { saved in
                clear()
                call.resolve(saved.map { ["saved": $0.lastPathComponent] } ?? [:])
            }
        }
    }

    /// Asks for a backup, and prepares it to replace the data: `picked`, whether the user picked one.
    /// Works without the server, which may have failed to start.
    @objc func prepareRestore(_ call: CAPPluginCall) {
        pick(call, UIDocumentPickerViewController(forOpeningContentTypes: [.item], asCopy: true)) { file in
            guard let file else { return call.resolve(["picked": false]) }
            self.work(call, tr("reading_backup"), on: Local.queue) {
                defer { try? FileManager.default.removeItem(at: file) }
                try Local.prepare(from: file)
                return ["picked": true]
            }
        }
    }

    /// The user's go-ahead: the backup prepared replaces the data as the page loads next.
    @objc func commitRestore(_ call: CAPPluginCall) {
        work(call, tr("restoring"), on: Local.queue) {
            try Local.commit()
            return [:]
        }
    }

    /// The file of the attachment `call` names.
    private func attachment(_ call: CAPPluginCall) throws -> URL { try Self.attachment(call.getString("id")!, call.getString("name")!) }

    /// The file of attachment `id`, under the `name` it goes by: the id read as one, a single part of the path whatever the page
    /// sends.
    private static func attachment(_ id: String, _ name: String) throws -> URL {
        attachments.appendingPathComponent(UUID(uuidString: id)!.uuidString.lowercased()).appendingPathComponent(try LocalServer.fileName(name))
    }

    /// Writes the `first` piece of an attachment's file, or the next, base64 `data`: the bridge takes
    /// no whole file (docs/android.md#附件). Beside the file until the `last`, which puts it in place
    /// whole.
    @objc func writeAttachment(_ call: CAPPluginCall) {
        work(call, tr("reading_attachment"), on: files) {
            let file = try self.attachment(call)
            let part = file.deletingLastPathComponent().appendingPathExtension("part")
            let data = Data(base64Encoded: call.getString("data")!)!
            if call.getBool("first")! {
                try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
                try data.write(to: part)
            } else {
                let handle = try FileHandle(forWritingTo: part)
                defer { try? handle.close() }
                try handle.seekToEnd()
                try handle.write(contentsOf: data)
            }
            if call.getBool("last")!, rename(part.path, file.path) != 0 { throw CocoaError(.fileWriteUnknown) }
            return [:]
        }
    }

    /// Shows the file written in the system's preview, from where it can be shared to other apps too.
    @objc func openAttachment(_ call: CAPPluginCall) {
        work(call, tr("opening_attachment"), on: files) {
            let file = try self.attachment(call)
            DispatchQueue.main.async {
                self.previewing = file
                let preview = QLPreviewController()
                preview.dataSource = self
                self.bridge?.viewController?.present(preview, animated: true)
            }
            return [:]
        }
    }

    /// Asks where to save the file written, and copies it there: `saved`, the file's name, or nothing
    /// when the user cancelled.
    @objc func saveAttachment(_ call: CAPPluginCall) {
        files.async {
            do {
                let file = try self.attachment(call)
                self.pick(call, UIDocumentPickerViewController(forExporting: [file], asCopy: true)) { saved in
                    call.resolve(saved.map { ["saved": $0.lastPathComponent] } ?? [:])
                }
            } catch {
                call.reject(forUser(tr("saving_attachment"), error))
            }
        }
    }

    /// Writes `log`, what the page has to say of itself (`PageLog`), into the log.
    @objc func log(_ call: CAPPluginCall) {
        RunLog.say("page \(call.getString("log")!)")
        call.resolve()
    }

    /// Offers the log in one file to the apps that take one, in the system's sheet.
    @objc func shareLog(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let refresh = UIApplication.shared.backgroundRefreshStatus.rawValue
            self.work(call, tr("sharing_log"), on: self.files) {
                let log = try RunLog.gather(refresh)
                DispatchQueue.main.async { self.offer([log]) {} }
                return [:]
            }
        }
    }

    /// Offers the files written (`files`, each `{id, name, type}`) to other apps in the system's sheet. Answers as the sheet goes,
    /// shared or not.
    @objc func share(_ call: CAPPluginCall) {
        files.async {
            do {
                let files = try call.getArray("files", JSObject.self)!.map { try Self.attachment($0["id"] as! String, $0["name"] as! String) }
                DispatchQueue.main.async { self.offer(files) { call.resolve() } }
            } catch {
                call.reject(forUser(tr("sharing"), error))
            }
        }
    }

    /// Shows the system's sheet with `items`; `done` as it goes. On the main thread.
    private func offer(_ items: [URL], _ done: @escaping () -> Void) {
        guard let page = bridge?.viewController else { return done() }
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        sheet.completionWithItemsHandler = { _, _, _, _ in done() }
        // On an iPad it comes from somewhere: the middle of the page, with no arrow.
        sheet.popoverPresentationController?.sourceView = page.view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: page.view.bounds.midX, y: page.view.bounds.midY, width: 0, height: 0)
        sheet.popoverPresentationController?.permittedArrowDirections = []
        page.present(sheet, animated: true)
    }

    /// The folder's file at `url` the app was opened with, for the page to fetch: its `path`, and what it is called, `name`
    /// (docs/ios.md#打开导出的文件夹).
    @objc func openedFile(_ call: CAPPluginCall) {
        work(call, tr("reading_file"), on: files) {
            let address = call.getString("url")!
            guard let opened = DispatchQueue.main.sync(execute: { OpenedFiles.take(address) }) else { throw CocoaError(.fileNoSuchFile) }
            // The page has fetched the one before.
            let (from, file) = (opened.url, FileManager.default.temporaryDirectory.appendingPathComponent("opened.nexttodo"))
            try? FileManager.default.removeItem(at: file)
            if opened.options.openInPlace {
                try Self.copy(from, to: file)
            } else {
                // A copy for this app, in its inbox, where nothing is to stay.
                try FileManager.default.moveItem(at: from, to: file)
            }
            return ["path": file.path, "name": from.lastPathComponent]
        }
    }

    /// Copies the file at `from`, another app's or in iCloud, to `to`, once it is all there.
    private static func copy(_ from: URL, to: URL) throws {
        let scoped = from.startAccessingSecurityScopedResource()
        defer { if scoped { from.stopAccessingSecurityScopedResource() } }
        var (held, copied): (NSError?, Result<Void, Error>?)
        NSFileCoordinator().coordinate(readingItemAt: from, options: .withoutChanges, error: &held) { at in
            copied = Result { try FileManager.default.copyItem(at: at, to: to) }
        }
        if let held { throw held }
        try copied?.get()
    }

    /// A light touch as the user does something (docs/ui.md#触感反馈), none with the system's haptics off.
    @objc func haptic(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if call.getString("touch") == "tick" { self.selection.selectionChanged() } else { self.impact.impactOccurred() }
            call.resolve()
        }
    }

    /// Vibrates for `ms` milliseconds, for a plugin (docs/design/plugins/runtime.md#这台设备): WebKit has no `navigator.vibrate`.
    /// Does nothing on a device without haptics, an iPad, as the web API does.
    @objc func vibrate(_ call: CAPPluginCall) {
        guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return call.resolve() }
        DispatchQueue.main.async {
            do {
                let engine = try self.haptics ?? CHHapticEngine()
                self.haptics = engine
                // Again each time: the system stops it as the app goes to the background.
                try engine.start()
                let buzz = CHHapticEvent(eventType: .hapticContinuous, parameters: [], relativeTime: 0, duration: call.getDouble("ms")! / 1000)
                try engine.makePlayer(with: CHHapticPattern(events: [buzz], parameters: [])).start(atTime: CHHapticTimeImmediate)
                call.resolve()
            } catch {
                call.reject(forUser(tr("vibrating"), error))
            }
        }
    }

    /// Where the device is, roughly, for a plugin (docs/design/plugins/runtime.md#这台设备): `at`, its latitude and longitude,
    /// null when the user doesn't allow it. Asks the user the first time. Not WebKit's own, which asks again for the
    /// page's origin each time the app starts.
    @objc func location(_ call: CAPPluginCall) {
        // Off for the whole device reads to the app as turned down; Apple asks not to check it on the main thread.
        guard CLLocationManager.locationServicesEnabled() else { return call.reject(tr("location_off")) }
        DispatchQueue.main.async {
            // Asked in the background, the user is never asked and the call would wait for good.
            guard UIApplication.shared.applicationState != .background else { return call.reject(tr("location_background")) }
            let locator = self.locator ?? CLLocationManager()
            if self.locator == nil {
                locator.desiredAccuracy = kCLLocationAccuracyKilometer
                locator.delegate = self
                self.locator = locator
            }
            switch locator.authorizationStatus {
            case .denied, .restricted:
                call.resolve(["at": NSNull()])
            case .notDetermined:
                self.locating.append(call)
                locator.requestWhenInUseAuthorization()
            default:
                self.locating.append(call)
                locator.requestLocation()
            }
        }
    }

    public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard !locating.isEmpty else { return }
        switch manager.authorizationStatus {
        case .notDetermined: return
        case .denied, .restricted: answer { $0.resolve(["at": NSNull()]) }
        default: manager.requestLocation()
        }
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let at = Self.at(locations.last!)
        answer { $0.resolve(at) }
    }

    public func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        if (error as? CLError)?.code == .denied { return answer { $0.resolve(["at": NSNull()]) } }
        let said = forUser(tr("locating"), error)
        answer { $0.reject(said) }
    }

    /// Answers the calls to `location` waiting.
    private func answer(_ how: (CAPPluginCall) -> Void) {
        let calls = locating
        locating = []
        calls.forEach(how)
    }

    private static func at(_ l: CLLocation) -> [String: Any] {
        ["at": ["latitude": l.coordinate.latitude, "longitude": l.coordinate.longitude]]
    }

    /// For a plugin: the system's calendars, `calendars`, none when the user doesn't allow it, which with `ask` they are asked
    /// (docs/design/plugins/runtime.md#系统日历).
    @objc func systemCalendars(_ call: CAPPluginCall) {
        Task {
            do {
                let allowed = call.getBool("ask") == true ? try await SystemCalendars.ask() : SystemCalendars.allowed
                call.resolve(allowed ? ["calendars": SystemCalendars.calendars()] : [:])
            } catch {
                call.reject(forUser(tr("reading_calendars"), error))
            }
        }
    }

    /// What is in `calendars` of the system's on the days from `from` to `to`, `events`: none when not allowed, or `gone`, one of
    /// the calendars being there no more.
    @objc func systemEvents(_ call: CAPPluginCall) {
        work(call, tr("reading_calendars"), on: .global(qos: .userInitiated)) {
            guard SystemCalendars.allowed else { return [:] }
            let calendars = call.getArray("calendars", String.self)!
            guard let events = SystemCalendars.events(in: calendars, from: call.getString("from")!, to: call.getString("to")!) else { return ["gone": true] }
            return ["events": events]
        }
    }

    /// Where the tasks with a deadline are written in the system calendar (`DeviceCalendar`), if anywhere.
    @objc func calendar(_ call: CAPPluginCall) {
        work(call, tr("reading_calendar_settings"), on: DeviceCalendar.queue) { DeviceCalendar.state() }
    }

    @objc func calendars(_ call: CAPPluginCall) {
        work(call, tr("reading_calendars"), on: DeviceCalendar.queue) { ["calendars": DeviceCalendar.calendars()] }
    }

    @objc func setCalendar(_ call: CAPPluginCall) {
        work(call, tr("setting_calendar"), on: DeviceCalendar.queue) {
            try DeviceCalendar.set(call.getString("target"))
            return [:]
        }
    }

    @objc func updateCalendar(_ call: CAPPluginCall) {
        work(call, tr("updating_calendar"), on: DeviceCalendar.queue) {
            try DeviceCalendar.update(call.getString("events")!)
            return [:]
        }
    }

    @objc func clearCalendar(_ call: CAPPluginCall) {
        work(call, tr("clearing_calendar"), on: DeviceCalendar.queue) {
            try DeviceCalendar.clear()
            return [:]
        }
    }

    @objc override public func checkPermissions(_ call: CAPPluginCall) {
        call.resolve(["calendar": SystemCalendars.allowed ? "granted" : EKEventStore.authorizationStatus(for: .event) == .notDetermined ? "prompt" : "denied"])
    }

    /// The system asks once: turned down then, the user is to allow it in the system's settings.
    @objc override public func requestPermissions(_ call: CAPPluginCall) {
        Task {
            do {
                call.resolve(["calendar": try await SystemCalendars.ask() ? "granted" : "denied"])
            } catch {
                call.reject(forUser(tr("asking_calendars"), error))
            }
        }
    }

    /// Shows `picker` for `call`, made on the main thread as UIKit wants: `picked` hears what the user picked, nil
    /// when they cancelled. With another sheet up it would neither show nor answer: `call` is refused, after `refused`.
    private func pick(_ call: CAPPluginCall, _ picker: @autoclosure @escaping () -> UIDocumentPickerViewController, refused: @escaping () -> Void = {}, _ picked: @escaping (URL?) -> Void) {
        DispatchQueue.main.async {
            guard self.bridge?.viewController?.presentedViewController == nil else {
                refused()
                return call.reject(tr("sheet_open"))
            }
            self.picked = picked
            let picker = picker()
            picker.delegate = self
            self.bridge?.viewController?.present(picker, animated: true)
        }
    }

    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        picked?(urls.first)
        picked = nil
    }

    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        picked?(nil)
        picked = nil
    }

    public func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }

    public func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem { previewing! as NSURL }
}
