import Foundation

/// What the intents do is done in the app's process, `InApp` there: never here.
enum InApp {
    static func complete(task: String, title: String, at time: Occurrence?) async { fatalError("done in the app") }
    static func open(_ link: URL) async { fatalError("opened by the app") }
}
