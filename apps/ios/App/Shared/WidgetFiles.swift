import Foundation

/// What the app keeps for its widgets in the group (docs/ios.md#小组件), each a file of JSON: what the page hands over, written by the
/// app alone, and the lists as the server last gave them, by whichever asked.
enum WidgetFiles {
    /// The page's colours (`Palettes`).
    static let colors = "colors.json"

    static func read<T: Decodable>(_ name: String) -> T? {
        guard let url = file(name), let data = try? Data(contentsOf: url) else { return nil }
        return try? decoder.decode(T.self, from: data)
    }

    /// Whether what it holds is another now. Without the group, nothing is kept.
    @discardableResult
    static func write<T: Encodable>(_ name: String, _ value: T) throws -> Bool {
        let encoder = JSONEncoder()
        // The same text for the same value.
        encoder.outputFormatting = .sortedKeys
        return try write(name, text: String(decoding: encoder.encode(value), as: UTF8.self))
    }

    @discardableResult
    static func write(_ name: String, text: String) throws -> Bool {
        guard let url = file(name) else { return false }
        let data = Data(text.utf8)
        guard (try? Data(contentsOf: url)) != data else { return false }
        try data.write(to: url, options: .atomic)
        return true
    }

    static func remove(where gone: (String) -> Bool) throws {
        guard let directory = AppGroup.directory else { return }
        for name in try FileManager.default.contentsOfDirectory(atPath: directory.path) where gone(name) { try FileManager.default.removeItem(at: directory.appendingPathComponent(name)) }
    }

    private static func file(_ name: String) -> URL? { AppGroup.directory?.appendingPathComponent(name) }

    private static let decoder: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        return decoder
    }()
}

/// Who the widgets show the data of, and how they say it.
struct WidgetState: Codable {
    struct Session: Codable, Equatable {
        let url: String
        let token: String
    }

    /// None signed out.
    var session: Session?
    /// In local mode: its server runs in the app, for the app alone to ask.
    var local = false
    /// Whose data the lists are of, as their changes' numbers go on within it: the session's, by its token; in local mode the
    /// database's, by its epoch, which outlasts the sessions.
    var data = ""
    /// The app's language, `zh`.
    var language: String?
    /// The time zone the account has fixed; none for the phone's.
    var zone: String?
    /// Whose due dates are written as the days left: everyone's, `all`, or those with some of `tags`.
    var countdown = Countdown(all: false, tags: [])
    /// The plugins whose badges and marks the lists have.
    var plugins: [String] = []
    /// Tasks done from a widget, by task and time (`doneKey`), which lists from before the change that did each still have: hidden
    /// from those, by the change's number, or by none, -1, while it waits to be sent.
    var done: [String: Int64] = [:]

    struct Countdown: Codable, Equatable {
        let all: Bool
        let tags: [String]
    }

    static let file = "state.json"
    static var kept: WidgetState { WidgetFiles.read(file) ?? WidgetState() }

    static func doneKey(_ task: String, _ time: Occurrence?) -> String { time.map { "\(task) \($0.due) \($0.completions)" } ?? task }

    /// Whether `task`, at `time` should it repeat, has been done since a list as of the change `seq`.
    func hides(_ task: String, _ time: Occurrence?, from seq: Int64) -> Bool {
        guard let by = done[Self.doneKey(task, time)] else { return false }
        return by < 0 || seq < by
    }
}

/// A time of a repeating task, as `Occurrence` in `apps/web/src/api/types`: the one due on `due` after
/// it was done `completions` times (docs/api.md#改动).
struct Occurrence: Codable, Equatable {
    let due: String
    let completions: Int

    /// As JSON has it, in a change or a notification.
    var json: [String: Any] { ["due": due, "completions": completions] }
}
