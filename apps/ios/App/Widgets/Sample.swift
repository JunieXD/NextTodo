import Foundation

extension Moment {
    /// What the widgets show where they are picked from, and while the first list is on its way.
    static func sample(_ kind: WidgetKind) -> Moment {
        let now = Date()
        let zh = Words(.kept).language == "zh"
        let said: [(zh: String, en: String, day: Int, time: String?)] = [
            ("写周报", "Write the weekly report", 0, nil), ("给客户回电话", "Call the client back", 0, "18:00"), ("交物业费", "Pay the management fee", 1, nil),
            ("买生日礼物", "Buy a birthday present", 3, nil), ("论文讨论", "Discuss the paper", 1, "10:15"), ("预约体检", "Book a checkup", 5, nil),
        ]
        let tasks = said.enumerated().map { i, t -> (day: String, task: [String: Any]) in
            let day = Ask(.next, at: here.date(byAdding: .day, value: t.day, to: now)!).today
            return (day, ["id": "\(i)", "title": zh ? t.zh : t.en, "folder": "/", "status": "ready", "due": ["date": day, "time": t.time].compactMapValues { $0 }])
        }
        let days = Dictionary(grouping: tasks, by: \.day).sorted { $0.key < $1.key }.map { ["date": $0.key, "tasks": $0.value.map(\.task)] as [String: Any] }
        let list: [String: Any] = ["tasks": tasks.map(\.task), "overdue": [], "days": days]
        var state = WidgetState.kept
        state.session = WidgetState.Session(url: "", token: "sample")
        state.done = [:]
        let json = String(decoding: try! JSONSerialization.data(withJSONObject: list), as: UTF8.self)
        return Shown(sample: Listed(data: "", seq: 0, at: now, list: json), state).at(now, kind)
    }
}

private extension Shown {
    init(sample: Listed, _ state: WidgetState) {
        (self.state, words, list, note) = (state, Words(state), sample, nil)
        palettes = WidgetFiles.read(WidgetFiles.colors) ?? .emerald
        (folder, name, page, adds) = (nil, nil, nil, true)
    }
}
