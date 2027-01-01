import Foundation

/// A `list` as it is kept, as JSON, the data of the `next` tool or of the `agenda` tool: as of the change `seq` of the data `data`, had at `at`;
/// with when the next task starts, `2026-11-16 20:05`; and, where it has more, only what is `within` a folder, and nothing of those `without`,
/// of which there are `total`, the list having the first of them.
struct Listed: Codable {
    var data: String
    var seq: Int64
    var at: Date
    var nextStart: String?
    var list: String
    var within: String?
    var without: [String] = []
    var total: Int?

    /// When the next task starts, which this list doesn't have yet.
    var starts: Date? { nextStart.flatMap(moment) }
}

/// All the widgets can be set to show, as the page hands it over (`everyList` in `apps/web/src/mobile/widget-data.ts`), each list as JSON: what
/// goes to the core without being read here, where the system gives a widget 30 MB.
struct HandedOver: Decodable {
    static let file = "lists.json"

    struct Lists: Decodable {
        /// What is in the folders hidden from “接下来” too; the first of each folder's and of all, which are `total` but those.
        let tasks: String
        let total: Int
        let agenda: String
        let pages: [Page]
        let folders: [Folder]
    }

    /// The page of a filter; `adds`, whether what is added from a widget of it can show there; and its first tasks.
    struct Page: Decodable {
        let id, name: String
        let adds: Bool
        let list: String
    }

    struct Folder: Decodable {
        let id, path, name: String
        let total: Int
        /// Not in “接下来”, only where a widget shows this very folder, or one in it.
        var hidden: Bool?

        func has(_ other: String) -> Bool { other == path || other.hasPrefix(path + "/") }
    }

    let data: String
    let seq: Int64
    let at: Date
    var nextStart: String?
    let lists: Lists

    static var kept: HandedOver? { WidgetFiles.read(file) }

    func folder(_ id: String?) -> Folder? { lists.folders.first { $0.id == id } }
    func page(_ id: String) -> Page? { lists.pages.first { $0.id == id } }

    /// `which` as of then; none should its folder or page not have been there.
    func list(_ which: WidgetList) -> Listed? {
        var list = Listed(data: data, seq: seq, at: at, nextStart: nextStart, list: lists.tasks)
        switch which {
        case let .next(id):
            let shown = folder(id)
            if id != nil, shown == nil { return nil }
            list.within = shown?.path
            list.total = shown?.total ?? lists.total
            list.without = lists.folders.filter { $0.hidden == true && $0.id != id && shown?.has($0.path) != false }.map(\.path)
        case .agenda: list.list = lists.agenda
        case let .page(id):
            guard let page = page(id) else { return nil }
            list.list = page.list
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

/// The lists the widgets show, as the page handed them over or the server gave them since, the later.
enum WidgetLists {
    /// A server's list this old is asked for again.
    private static let old: TimeInterval = 10 * 60
    /// The most tasks asked for of a list: more than a widget has room for, those done from it gone too.
    private static let most = 50

    static func kept(_ which: WidgetList, of state: WidgetState, _ handed: HandedOver?) -> Listed? {
        let lists = [handed?.list(which), WidgetFiles.read(which.file)].compactMap { $0 }.filter { $0.data == state.data }
        return lists.max { ($0.seq, $0.at) < ($1.seq, $1.at) }
    }

    /// Asks the server for `which` where what there is of it is old, or behind: from before a task done from a widget, or the next one to
    /// start did. What there is stays where it can't be had, but for a session that has ended. In local mode only by the app, `inApp`,
    /// which its server runs in.
    static func refresh(_ which: WidgetList, inApp: Bool = false) async {
        let state = WidgetState.kept, handed = HandedOver.kept
        guard let session = state.session, inApp || !state.local, !Ended.has(session) else { return }
        if let had = kept(which, of: state, handed), Date().timeIntervalSince(had.at) < old {
            let started = had.starts.map { $0 > had.at && $0 <= Date() } ?? false
            guard started || state.done.values.contains(where: { $0 > had.seq }) else { return }
        }
        // The day and the time here, which starts go by.
        let now = Ask(.span, at: Date())
        var args: [String: Any] = ["today": now.today, "time": now.time]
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
            guard let span: SaidSpan = now.says("{}") else { return }
            args.merge(["from": span.from, "days": span.days, "done": true]) { $1 }
        case let .page(id):
            guard let page = handed?.page(id) else { return }
            args.merge(["filter": page.name, "waiting": true, "limit": most]) { $1 }
        }
        do {
            let (seq, list) = try await ask(session, which == .agenda ? "agenda" : "next", args)
            // Signed out while it was on its way, or someone else signed in: it is no one's here any more.
            guard WidgetState.kept.data == state.data else { return }
            let text = String(decoding: try JSONSerialization.data(withJSONObject: list), as: UTF8.self)
            try WidgetFiles.write(which.file, Listed(data: state.data, seq: seq, at: Date(), nextStart: list["next_start"] as? String, list: text))
        } catch let e as Refused where e.status == 401 {
            _ = try? WidgetFiles.write(Ended.file, Ended(token: session.token))
        } catch {
            NSLog("%@", "the widgets' list not brought up to date: \(error)")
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

    /// The change the data of `tool`'s answer is as of, and that data.
    private static func ask(_ session: WidgetState.Session, _ tool: String, _ args: [String: Any]) async throws -> (Int64, [String: Any]) {
        var request = URLRequest(url: URL(string: "\(session.url)/api/v1/tools/\(tool)")!, timeoutInterval: 10)
        request.httpMethod = "POST"
        request.setValue("Bearer \(session.token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: args)
        let (data, response) = try await (request.url!.host == "127.0.0.1" ? direct : URLSession.shared).data(for: request)
        let status = (response as! HTTPURLResponse).statusCode
        guard (200..<300).contains(status) else { throw Refused(status: status) }
        let answer = try JSONSerialization.jsonObject(with: data) as! [String: Any]
        return ((answer["seq"] as! NSNumber).int64Value, answer["data"] as! [String: Any])
    }
}

/// The session the server said has ended, till the app next hands over what it has.
struct Ended: Codable {
    static let file = "ended.json"
    let token: String

    static func has(_ session: WidgetState.Session) -> Bool { (WidgetFiles.read(file) as Ended?)?.token == session.token }
}
