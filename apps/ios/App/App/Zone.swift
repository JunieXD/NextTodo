import Foundation

/// The time zone the app goes by outside its page: the one the account has fixed, as the page last said
/// (docs/design/dates.md#时区), or the phone's.
enum Zone {
    private static let KEY = "timeZone"

    /// The account's, none for the phone's.
    static var fixed: String? { UserDefaults.standard.string(forKey: KEY) }

    /// Has every local time in this process be in it. One this phone doesn't know is as none.
    static func apply() {
        NSTimeZone.default = fixed.flatMap(TimeZone.init(identifier:)) ?? .autoupdatingCurrent
    }

    /// Keeps `id`, `nil` for the phone's.
    static func set(_ id: String?) {
        UserDefaults.standard.set(id, forKey: KEY)
        apply()
    }
}
