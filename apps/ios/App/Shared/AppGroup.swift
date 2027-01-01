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
        let here = Bundle.main
        let app = here.bundleURL.pathExtension == "appex" ? Bundle(url: here.bundleURL.deletingLastPathComponent().deletingLastPathComponent()) : nil
        let signed = [app, here].compactMap { $0 }.flatMap { ($0.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] ?? []) + provisioned($0) }
        return signed.filter { $0.contains(id) } + [id] + signed.filter { !$0.contains(id) }
    }

    /// The groups the profile in `bundle` gives: a property list within what its signature is over.
    private static func provisioned(_ bundle: Bundle) -> [String] {
        guard let url = bundle.url(forResource: "embedded", withExtension: "mobileprovision"), let data = try? Data(contentsOf: url),
              let start = data.range(of: Data("<?xml".utf8)), let end = data.range(of: Data("</plist>".utf8), in: start.lowerBound..<data.endIndex),
              let profile = try? PropertyListSerialization.propertyList(from: data[start.lowerBound..<end.upperBound], format: nil) as? [String: Any]
        else { return [] }
        return (profile["Entitlements"] as? [String: Any])?["com.apple.security.application-groups"] as? [String] ?? []
    }
}
