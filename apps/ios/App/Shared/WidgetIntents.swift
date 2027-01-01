import AppIntents
import Foundation

/// A circle tapped in a widget: does the task, at its time should it repeat. In the app's process, started for it if it isn't running, as the
/// system does for what a Live Activity asks (`LiveActivityIntent`): there are the changes to send, local mode's server and the
/// reminders to take away (docs/ios.md#在小组件上勾).
@available(iOS 17.0, *)
struct DoTask: LiveActivityIntent {
    static var title = LocalizedStringResource("widget_tick", table: "Widgets")
    static var isDiscoverable = false

    @Parameter(title: "id") var task: String
    @Parameter(title: "title") var name: String
    /// The time of a repeating one; -1 completions for one that doesn't repeat.
    @Parameter(title: "due") var due: String
    @Parameter(title: "completions") var completions: Int

    init() {}

    init(_ task: String, _ name: String, at time: Occurrence?) {
        (self.task, self.name) = (task, name)
        (due, completions) = (time?.due ?? "", time?.completions ?? -1)
    }

    func perform() async throws -> some IntentResult {
        await InApp.complete(task: task, title: name, at: completions < 0 ? nil : Occurrence(due: due, completions: completions))
        return .result()
    }
}

/// Opens the app at `link`, from a widget too small to have links.
@available(iOS 17.0, *)
struct OpenLink: AppIntent {
    static var title = LocalizedStringResource("widget_open", table: "Widgets")
    static var isDiscoverable = false
    static var openAppWhenRun = true

    @Parameter(title: "link") var link: String

    init() {}

    init(_ link: URL) { self.link = link.absoluteString }

    func perform() async throws -> some IntentResult {
        await InApp.open(URL(string: link)!)
        return .result()
    }
}
