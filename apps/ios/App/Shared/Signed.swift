import Foundation
import MachO

/// How this copy of the app was signed, as the tool that did so for the user saw fit.
enum Signed {
    static let app = inWidgets ? Bundle(url: Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent()) : .main
    static let widgets = inWidgets ? .main : Bundle.main.builtInPlugInsURL.flatMap { Bundle(url: $0.appendingPathComponent("Widgets.appex")) }
    private static let inWidgets = Bundle.main.bundleURL.pathExtension == "appex"

    /// Whether the system finds the intents of the widgets. It looks in what has the ID they are signed as: in them, or in the app, which has the
    /// same ones. Signed as anything else, such as the `*` of a certificate for any app, one set up by an intent never shows (docs/ios.md#小组件).
    static let findsIntents: Bool = {
        guard let widgets, let signed = entitled(widgets)["application-identifier"] as? String else { return true }
        // After the team's.
        let id = signed.split(separator: ".", maxSplits: 1).last.map(String.init)
        return [widgets, app].contains { $0?.bundleIdentifier == id }
    }()

    /// What `bundle` is entitled to: a property list in the signature, at the end of its executable, by which the system goes. The simulator's has none.
    static func entitled(_ bundle: Bundle) -> [String: Any] {
        guard let url = bundle.executableURL, let file = try? Data(contentsOf: url, options: .alwaysMapped) else { return [:] }
        func word(_ at: Int) -> UInt32 { file.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: at, as: UInt32.self) } }
        func big(_ at: Int) -> Int { Int(word(at).bigEndian) }
        guard word(0) == MH_MAGIC_64 else { return [:] }

        // After the header, what there is to the file: of each, what it is and how long, and here where the signature starts.
        var command = MemoryLayout<mach_header_64>.size
        for _ in 0..<word(16) where word(command) != LC_CODE_SIGNATURE { command += Int(word(command + 4)) }
        guard word(command) == LC_CODE_SIGNATURE else { return [:] }
        let signature = Int(word(command + 8))
        // Its parts, after how many there are: of each, what it is, 5 this one, and where. It is as long as it says, 8 bytes of its own first.
        guard let part = (0..<big(signature + 8)).map({ signature + 12 + $0 * 8 }).first(where: { big($0) == 5 }) else { return [:] }
        let start = signature + big(part + 4)
        return (try? PropertyListSerialization.propertyList(from: file[start + 8..<start + big(start + 4)], format: nil)) as? [String: Any] ?? [:]
    }
}
