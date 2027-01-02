import Foundation
import WidgetKit

/// The widgets as the app keeps them in what to show (docs/ios.md#小组件): files in the directory both have. One thing at a time, on
/// `queue`; without the directory, in a copy signed without the group, nothing.
enum Widgets {
    static let queue = DispatchQueue(label: "cn.juniexd.nexttodo.widgets")

    /// What the lists last handed over say, to draw the widgets anew only where that is another.
    private static var said: String?

    /// Changes the state, and has the widgets drawn anew should it be another then.
    private static func update(_ change: (inout WidgetState) -> Void) throws {
        dispatchPrecondition(condition: .onQueue(queue))
        var state = WidgetState.kept
        change(&state)
        if try WidgetFiles.write(WidgetState.file, state) { draw() }
    }

    /// The same, where only the log is there to tell of a failure.
    private static func note(_ change: (inout WidgetState) -> Void) {
        do { try update(change) } catch { RunLog.failed("the widgets' state not kept", error) }
    }

    private static func draw() { WidgetCenter.shared.reloadAllTimelines() }

    /// Whose data there is now, and how it is asked for: in local mode by the app alone.
    private static func signedIn(_ state: inout WidgetState) {
        state.session = Server.session.flatMap { s in s.token.map { WidgetState.Session(url: s.url, token: $0) } }
        state.local = Local.on
        state.data = Local.on ? "local \(Local.epoch ?? "")" : state.session?.token ?? ""
        spoken(&state)
    }

    private static func spoken(_ state: inout WidgetState) { (state.language, state.zone) = (Language.code, Zone.fixed) }

    /// All the widgets can be set to show, as JSON (`HandedOver`), as of the change `seq`; when the next task starts; and the plugins whose
    /// badges and marks are in it.
    static func hand(lists: String, seq: Int64, nextStart: String?, plugins: [String]) throws {
        try update { state in
            signedIn(&state)
            state.plugins = plugins
            // Those of the changes the lists are as of.
            state.done = state.done.filter { $0.value < 0 || $0.value > seq }
        }
        let says = "\"nextStart\":\(nextStart.map(quoted) ?? "null"),\"lists\":\(lists)"
        try WidgetFiles.write(HandedOver.file, text: "{\"data\":\(quoted(WidgetState.kept.data)),\"seq\":\(seq),\"at\":\(Date().timeIntervalSinceReferenceDate),\(says)}")
        try WidgetFiles.remove { $0 == Ended.file }
        if says != said { draw() }
        said = says
    }

    private static func quoted(_ s: String) -> String { String(decoding: try! JSONEncoder().encode(s), as: UTF8.self) }

    /// What is written with the days, or the colours, as the page has them, as JSON.
    static func keep(_ name: String, _ json: String) throws {
        dispatchPrecondition(condition: .onQueue(queue))
        if try WidgetFiles.write(name, text: json) { draw() }
    }

    static func countdown(all: Bool, tags: [String]) throws { try update { $0.countdown = .init(all: all, tags: tags) } }

    /// The app speaks another language, or goes by another time zone.
    static func speak() { note(spoken) }

    /// Signed out: nothing of anyone's stays.
    static func clear() throws {
        said = nil
        try update { $0 = WidgetState(language: $0.language, zone: $0.zone) }
        try WidgetFiles.remove { $0 != WidgetState.file }
        draw()
    }

    /// `task`, at its time `occurrence` should it repeat, was done by the change `seq`, -1 while that waits to be sent: not in the lists from
    /// before it; or, none, wasn't done after all.
    static func mark(_ task: String, _ occurrence: Occurrence?, doneBy seq: Int64?) { note { $0.done[WidgetState.doneKey(task, occurrence)] = seq } }

    /// In local mode, what those on the home screen show as its server has it now, after a change made without the page: with what a task done
    /// held up. A server of its own the widgets ask themselves.
    static func refresh() async {
        guard Local.on else { return }
        queue.sync { note(signedIn) }
        for list in await placed() { await WidgetLists.refresh(list, inApp: true) }
        draw()
    }

    /// The lists of the widgets there are.
    private static func placed() async -> Set<WidgetList> {
        let widgets = await withCheckedContinuation { done in WidgetCenter.shared.getCurrentConfigurations { done.resume(returning: (try? $0.get()) ?? []) } }
        return Set(widgets.compactMap { widget in WidgetKind(rawValue: widget.kind)?.list(pick(of: widget)) })
    }

    private static func pick(of widget: WidgetInfo) -> Pick {
        guard #available(iOS 17.0, *) else { return .all }
        return Pick(widget.widgetConfigurationIntent(of: NextShows.self)?.shows?.id)
    }
}

/// What the intents of the widgets do, in the app (`WidgetIntents.swift`).
enum InApp {
    static func complete(task: String, title: String, at occurrence: Occurrence?) async {
        await Changes.make { at in
            RunLog.say("a task done from a widget")
            Changes.complete(task: task, title: title, occurrence: occurrence, at: at)
        }
    }

    static func open(_ link: URL) async { await MainActor.run { Opening.open(link) } }
}
