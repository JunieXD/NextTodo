import Foundation

/// The directory the app and its widgets share (docs/ios.md#小组件): in the App Group, by the name it has in this copy of the
/// app. A tool that signs the app again with the user's Apple ID registers the group under a name of its own.
enum AppGroup {
    private static let id = "group.cn.juniexd.nexttodo"

    /// None where this copy was signed without the group.
    static let directory: URL? = {
        let found = names.lazy.compactMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }.first
        guard let directory = found?.appendingPathComponent("widgets") else { return nil }
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        return directory
    }()

    /// The groups there may be, the app's before the widgets' own, for both to take the same: this one's, however it is called
    /// here, before others'.
    private static var names: [String] {
        let given = [Signed.app, Signed.widgets].compactMap { $0 }.flatMap { bundle in
            (bundle.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] ?? []) + (Signed.entitled(bundle)["com.apple.security.application-groups"] as? [String] ?? [])
        }
        return given.filter { $0.contains(id) } + [id] + given.filter { !$0.contains(id) }
    }
}
