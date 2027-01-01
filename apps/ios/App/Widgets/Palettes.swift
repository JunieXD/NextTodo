import SwiftUI

/// The colours the widgets are drawn in, as the page hands them over (`nativeColors` in `apps/web/src/mobile/widget-data.ts`): `#rrggbb`
/// each, the theme's light and dark ones; each folder's whose tasks have a colour, by path; and each tag's marked on the month that has one.
struct Palettes: Decodable {
    struct Folder: Decodable {
        struct Mark: Decodable {
            let on, light, dark: String
        }

        /// The blocks of the calendar: the ground and the text of one to do, overdue on the same ground, waiting, and ended.
        struct Block: Decodable {
            let light, onLight, textLight, dark, onDark, textDark: String
            let lateLight, lateDark, waitLight, waitDark, faintLight, faintDark: String
        }

        let mark: Mark
        let block: Block
    }

    struct Tag: Decodable {
        let light, dark: String
    }

    let light, dark: [String: String]
    let folders: [String: Folder]
    var tags: [String: Tag]?

    /// The app's own green, till the page has handed any over.
    static let emerald = Palettes(
        light: [
            "primary": "#1B6B51", "onPrimary": "#FFFFFF", "primaryContainer": "#A6F2D1", "onPrimaryContainer": "#002116", "surface": "#FFFFFF",
            "surfaceHighest": "#DEE4DF", "onSurface": "#171D1A", "onSurfaceVariant": "#404944", "errorContainer": "#FFDAD6", "outline": "#636B66",
            "rail": "#BFC9C2", "error": "#BA1A1A", "warn": "#8A5100", "onWarn": "#FFFFFF", "divider": "#DDE4DF",
        ],
        dark: [
            "primary": "#8BD6B6", "onPrimary": "#003827", "primaryContainer": "#00513B", "onPrimaryContainer": "#A6F2D1", "surface": "#1B2122",
            "surfaceHighest": "#343A37", "onSurface": "#DEE4DF", "onSurfaceVariant": "#BFC9C2", "errorContainer": "#93000A", "outline": "#969F99",
            "rail": "#56605A", "error": "#FFB4AB", "warn": "#FFB870", "onWarn": "#4A2800", "divider": "#2A302D",
        ],
        folders: [:]
    )
}

/// `palettes` in a light widget or a `dark` one; `faded`, as someone else's tasks are, halfway to the ground.
struct Inks {
    let palettes: Palettes
    let dark: Bool
    var faded = false

    func callAsFunction(_ role: String) -> Color { ink((dark ? palettes.dark : palettes.light)[role] ?? "#808080") }

    /// The lists' own white, not the page's tinted surface, as other apps' widgets are; as the page's groups in the dark.
    var background: Color { dark ? Color(hex: palettes.dark["surfaceContainer"] ?? "#1B2122") : .white }

    private func ink(_ hex: String) -> Color { faded ? Color(hex: hex).opacity(0.55) : Color(hex: hex) }

    /// The circle of a task in the folder at `path`, and the tick on it.
    func mark(_ path: String) -> Color { palettes.folders[path].map { ink(dark ? $0.mark.dark : $0.mark.light) } ?? self("primary") }
    func onMark(_ path: String) -> Color { palettes.folders[path].map { ink($0.mark.on) } ?? self("onPrimary") }

    /// A tag's name written with a day.
    func tag(_ name: String) -> Color { palettes.tags?[name].map { ink(dark ? $0.dark : $0.light) } ?? self("primary") }

    /// A plugin's badge or mark in `color`, as the app's: a neutral one as secondary text.
    func badge(_ color: String) -> Color { self(color == "neutral" ? "onSurfaceVariant" : color) }

    enum BlockState: Int {
        case overdue, ready, waiting, later, ended
    }

    /// A block of the month: its ground and the text on it, as the folder at `path` has them, or the theme's.
    func block(_ state: BlockState, _ path: String?) -> (ground: Color, text: Color) {
        let b = path.flatMap { palettes.folders[$0]?.block }
        func of(_ light: KeyPath<Palettes.Folder.Block, String>, _ dark: KeyPath<Palettes.Folder.Block, String>, _ role: String) -> Color {
            b.map { ink($0[keyPath: self.dark ? dark : light]) } ?? self(role)
        }
        switch state {
        case .overdue: return (of(\.light, \.dark, "errorContainer"), of(\.lateLight, \.lateDark, "error"))
        case .ready: return (of(\.light, \.dark, "primaryContainer"), of(\.onLight, \.onDark, "onPrimaryContainer"))
        case .waiting: return (of(\.waitLight, \.waitDark, "surfaceHighest"), of(\.textLight, \.textDark, "onSurfaceVariant"))
        case .later: return (self("divider"), of(\.textLight, \.textDark, "primary"))
        case .ended: return (of(\.faintLight, \.faintDark, "divider"), self("onSurfaceVariant"))
        }
    }
}

extension Color {
    /// `#rrggbb`.
    init(hex: String) {
        let n = UInt32(hex.dropFirst(), radix: 16) ?? 0x808080
        self.init(.sRGB, red: Double(n >> 16 & 0xFF) / 255, green: Double(n >> 8 & 0xFF) / 255, blue: Double(n & 0xFF) / 255)
    }
}
