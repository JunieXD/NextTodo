import Foundation

/// How the widgets say what the core doesn't (`Widgets.xcstrings`), in the app's language `language`.
struct Words {
    let language: String
    private let bundle: Bundle

    init(_ state: WidgetState) {
        let system = Locale(identifier: Locale.preferredLanguages.first ?? "en").language.languageCode?.identifier ?? "en"
        let named = { (code: String) in Bundle.main.localizations.first { Locale(identifier: $0).language.languageCode?.identifier == code } }
        language = [state.language, system].compactMap { $0 }.first { named($0) != nil } ?? "en"
        bundle = Bundle.main.path(forResource: named(language) ?? "en", ofType: "lproj").flatMap(Bundle.init(path:)) ?? .main
    }

    func callAsFunction(_ key: String, _ args: CVarArg...) -> String {
        String(format: bundle.localizedString(forKey: key, value: nil, table: "Widgets"), locale: locale, arguments: args)
    }

    private var locale: Locale { Locale(identifier: language) }

    private func written(_ date: Date, _ template: String) -> String {
        let format = DateFormatter()
        format.locale = locale
        format.timeZone = here.timeZone
        format.setLocalizedDateFormatFromTemplate(template)
        return format.string(from: date)
    }

    /// Today, `1月6日 周三`, `Wed, Jan 6`.
    func today(_ now: Date) -> String { self("date_weekday", written(now, "EEE"), written(now, "MMMd")) }
}
