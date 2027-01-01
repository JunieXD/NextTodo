import Foundation

extension Moment {
    /// What the widgets show where they are picked from, and while the first list is on its way.
    static let sample: Moment = {
        let now = Date()
        let zh = Words(.kept).language == "zh"
        let day = { (n: Int) in DayLabels.iso(here.date(byAdding: .day, value: n, to: now)!) }
        let said: [(zh: String, en: String, day: Int, time: String?)] = [
            ("写周报", "Write the weekly report", 0, nil), ("给客户回电话", "Call the client back", 0, "18:00"), ("交物业费", "Pay the management fee", 1, nil),
            ("买生日礼物", "Buy a birthday present", 3, nil), ("论文讨论", "Discuss the paper", 1, "10:15"), ("预约体检", "Book a checkup", 5, nil),
        ]
        let tasks = said.enumerated().map { i, t in NextTask(id: "\(i)", title: zh ? t.zh : t.en, folder: "/", due: Due(date: day(t.day), time: t.time)) }
        let due = said.enumerated().map { i, t in (day(t.day), AgendaTask(id: "\(i)", title: zh ? t.zh : t.en, folder: "/", due: Due(date: day(t.day), time: t.time), status: "ready")) }
        let days = Dictionary(grouping: due, by: \.0).map { Agenda.Day(date: $0.key, tasks: $0.value.map(\.1)) }.sorted { $0.date < $1.date }
        var state = WidgetState.kept
        state.session = WidgetState.Session(url: "", token: "sample")
        state.done = [:]
        return Moment(date: now, shown: Shown(sample: Listed(data: "", seq: 0, at: now, tasks: tasks, agenda: Agenda(overdue: [], days: days)), state))
    }()
}

private extension Shown {
    init(sample: Listed, _ state: WidgetState) {
        (self.state, words, list, note) = (state, Words(state), sample, nil)
        palettes = WidgetFiles.read(WidgetFiles.colors) ?? .emerald
        days = WidgetFiles.read(DayLabels.file)
        (folder, name, page, adds) = (nil, nil, nil, true)
    }
}
