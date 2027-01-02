package cn.juniexd.nexttodo.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import cn.juniexd.nexttodo.Palettes
import java.time.LocalDate
import java.time.LocalDateTime
import org.json.JSONArray
import org.json.JSONObject

/** A widget showing something, `listed` in a list that scrolls or not, in the time `grid` say, and the sizes to look at it in. */
internal class Scene(val name: String, val sizes: List<DpSize>, val listed: Boolean, val grid: Boolean = false, val content: @Composable () -> Unit)

/** The widgets with what takes the most room in `context`'s language, in the look `app` keeps: long titles, folders and dates, with all that goes
 * beside them, in lists as the server gives them. */
internal class Scenes(private val app: Context, private val context: Context, private val palettes: Palettes) {
    private val zh = context.resources.configuration.locales[0].language == "zh"

    /** In December, of two digits as its days are, in a week that starts in one month and ends in another. */
    private val now = LocalDateTime.of(2026, 12, 2, 18, 5)
    private val today = now.toLocalDate()

    val titles = if (zh) {
        listOf("给导师发第三章修改稿并确认下周组会要讲的内容和顺序", "🎂 给妈妈买生日蛋糕，顺路取两个快递再去趟超市", "https://example.com/a/very/long/link/without/any/space/in/it", "整理实验数据", "订车票")
    } else {
        listOf("Send the revised third chapter to my advisor and settle the agenda for the group meeting", "🎂 Buy a birthday cake for Mom and pick up two parcels", "https://example.com/a/very/long/link/without/any/space/in/it", "Tidy up the data", "Tickets")
    }
    private val folders = if (zh) listOf("/学习/毕业论文/第三章 实验与结果分析/补充实验", "/生活", "/") else listOf("/University/Graduation thesis/Chapter three/More experiments", "/Home", "/")
    private val badges = (if (zh) listOf("连续 128 天", "错题 12", "复习 3/5") else listOf("128-day streak", "12 mistakes", "Review 3/5")).zip(listOf("primary", "error", "neutral"))
    private val name = if (zh) "毕业论文和课题组" else "Thesis and research group"
    private val tag = if (zh) "期末考试周" else "Final exams"
    private val labels = if (zh) listOf("初八", "二十三", "国家公祭日", "冬至", "圣诞节") else listOf("Christmas Day", "Solstice", "New Year’s Eve")
    private val card = if (zh) PluginCard("habits", "today", "今天的习惯和打卡", "还差跑步、背单词、读书和早睡，坚持到周日就满 30 天了", "12/15", 0.6f) else PluginCard("habits", "today", "Today’s habits and streaks", "Running, vocabulary, reading and an early night to go; keep it up until Sunday", "12/15", 0.6f)

    /** What a card lists of its own, each part as long as it may be (docs/design/plugins/runtime.md#卡片的清单). */
    private val rows = titles.indices.map { i ->
        of("id" to "$i", "title" to titles[i].repeat(3).take(100), "text" to titles[0].repeat(2).take(60), "value" to "12345/678 min".take(12).takeIf { i % 3 != 2 }, "done" to (i % 2 == 0).takeIf { i != 3 })
    }

    /** What the user wrote, or a plugin. */
    val theirs = (rows.flatMap { row -> listOf("title", "text", "value").mapNotNull { row.opt(it) as String? } } + titles + LONG.let { long -> titles[0].repeat(9).take(long) } + folders.map { it.trim('/').replace("/", " / ") } + folders.map { it.substringAfterLast('/') } + badges.map { it.first } + name + tag + labels + listOfNotNull(card.title, card.text)).toSet()

    private fun of(vararg fields: Pair<String, Any?>) = JSONObject().apply { for ((key, value) in fields) putOpt(key, value) }

    private fun due(date: LocalDate, time: String? = null, from: JSONObject? = null) = of("date" to "$date", "time" to time, "from" to from)

    /** When tasks are due, those written the longest first. */
    private val dues = listOf(
        due(LocalDate.of(2027, 12, 24), "18:30", from = due(LocalDate.of(2026, 12, 20), "14:00")),
        due(today, "20:30", from = due(today, "18:00")),
        due(LocalDate.of(2025, 11, 26), "18:30"),
        due(today.plusDays(1), "20:00", from = due(today, "22:30")),
        due(today),
        due(LocalDate.of(2026, 12, 24), "18:30"),
        due(today.minusDays(1)),
    )

    private fun task(i: Int, due: JSONObject?, vararg more: Pair<String, Any?>) =
        of("id" to "$i", "title" to titles[i % titles.size], "folder" to folders[i % folders.size], "due" to due, "status" to "ready", "badges" to JSONArray(badges.take(i % 4).map { (text, color) -> of("text" to text, "color" to color) }), *more)

    /** What a widget of `kind` shows of `list`, with what `kept` keeps of its own. */
    private fun shown(kind: Kind, list: JSONObject, kept: SharedPreferences.Editor.() -> Unit = {}): Shown {
        val id = AppWidgetManager.INVALID_APPWIDGET_ID
        Widget.of(app, id).edit().clear().apply(kept).commit()
        return Widget.shown(app, kind, id, list.toString(), now).copy(speaking = context, palettes = palettes)
    }

    private val switching: SharedPreferences.Editor.() -> Unit = { Switch.write(putString("name", name), of("folders" to JSONArray(titles.take(3).mapIndexed { i, title -> of("id" to "$i", "path" to folders[0], "name" to title) })).toString()) }
    private val picking: SharedPreferences.Editor.() -> Unit = { Switch.pick(apply(switching), true) }

    private fun turned(by: Int, picked: LocalDate? = null): SharedPreferences.Editor.() -> Unit = { Turned.write(this, today, Turned(by, picked)) }

    fun all(): List<Scene> = next() + agenda() + week() + timeline() + month() + card()

    private fun next(): List<Scene> {
        val tasks = dues.indices.map { i ->
            val by = dues[(i + 1) % dues.size]
            task(
                i,
                dues[i].takeIf { i != 4 }?.put("repeat", if (i == 0) of("every" to 1) else null),
                "due_by" to if (i % 2 == 0) of("date" to by["date"], "time" to by.opt("time")) else null,
                "completions" to if (i == 0) of("count" to 3, "last" to "$today") else null,
                "step" to if (i % 3 != 2) JSONArray(listOf(12, 34)) else null,
                "waiting" to if (i == 5) true else null,
                "editable" to if (i == 6) false else null,
            )
        }
        val list = { tasks: List<JSONObject>, total: Int -> of("tasks" to JSONArray(tasks), "total" to total) }
        return scenes(
            ANY,
            "事项多" to shown(Kind.NEXT, list(tasks, 1234), switching),
            "事项少" to shown(Kind.NEXT, list(tasks.take(2), 2)),
            "没有事项" to shown(Kind.NEXT, list(emptyList(), 0)),
            "没登录" to shown(Kind.NEXT, list(emptyList(), 0)).copy(signedIn = false),
            "插件的清单" to shown(Kind.NEXT, list(tasks.take(2), 2).put("rows", JSONArray(rows))) { putString(Filter.PAGE, "${Page("today", name, false, "habits").json()}") },
        ) + scenes(TITLED, "换文件夹" to shown(Kind.NEXT, list(tasks, 7), picking)) + scenes(FULL, "装满" to shown(Kind.NEXT, list(full(dues[0], "step" to JSONArray(listOf(12, 34)), "due_by" to due(today)), 60)))
    }

    /** As many as are listed, each with all a task may have. */
    private fun full(due: JSONObject, vararg more: Pair<String, Any?>) = (0 until 60).map { i -> task(4 * i + 3, due, *more).put("title", titles[0].repeat(9).take(LONG)).put("folder", folders[0]) }

    private fun agenda(): List<Scene> {
        val day = { date: LocalDate, tasks: List<JSONObject> -> of("date" to "$date", "tasks" to JSONArray(tasks)) }
        val agenda = { overdue: List<JSONObject>, days: List<JSONObject> -> of("overdue" to JSONArray(overdue), "days" to JSONArray(days)) }
        val overdue = listOf(2, 6).map { task(it, dues[it]) }
        val all = agenda(
            overdue,
            listOf(
                day(today, listOf(0, 1, 3, 4).map { task(it, dues[it]) }),
                day(today.plusDays(1), listOf(task(3, dues[3]))),
                day(today.plusDays(4), (4..50).map { task(it, due(today, "18:30").put("repeat", of()), "later" to true, "later_due" to "${today.plusDays(4)}") }),
            ),
        )
        return scenes(
            ANY,
            "事项多" to shown(Kind.AGENDA, all, switching),
            "事项少" to shown(Kind.AGENDA, agenda(overdue, emptyList())),
            "没有事项" to shown(Kind.AGENDA, agenda(emptyList(), emptyList())),
            "没登录" to shown(Kind.AGENDA, all).copy(signedIn = false),
        ) + scenes(TITLED, "换文件夹" to shown(Kind.AGENDA, all, picking))
    }

    /** The days a month's widget may show, each with up to seven tasks, and something ended; with what is written with them. */
    private fun calendar(): JSONObject {
        val first = today.withDayOfMonth(1).minusDays(45)
        val days = (0L..130L).map(first::plusDays).map { day ->
            val spans = listOf(dues[0], dues[3]).filter { LocalDate.parse(it.getJSONObject("from").getString("date")) <= day && LocalDate.parse(it.getString("date")) >= day }.map { task(0, it) }
            val n = (day.dayOfMonth * 5 + day.monthValue) % 8
            val tasks = (1..n).map { i ->
                val hour = "%02d:00".format(8 + i * 2 % 9).takeIf { i % 3 != 0 }
                if (i == 6) task(i, due(today, hour).put("repeat", of()), "later" to true, "later_due" to "$day") else task(i, due(day, hour), "mine" to if (i % 4 == 3) false else null, "tags" to JSONArray(if (day.dayOfMonth % 5 == 0) listOf(tag) else emptyList<String>()))
            }
            of("date" to "$day", "tasks" to JSONArray(spans + tasks), "done" to JSONArray(listOf(task(day.dayOfMonth, due(day)))))
        }
        val marks = (0L..130L).map(first::plusDays).filter { it.dayOfMonth % 7 == 0 }.map { of("date" to "$it", "text" to badges[0].first, "color" to "primary") }
        return of("overdue" to JSONArray(listOf(2, 6).map { task(it, dues[it]) }), "days" to JSONArray(days), "plugin_marks" to JSONArray(marks))
    }

    /** What the page writes with the days. */
    val written = of(
        "from" to "${today.minusDays(60)}",
        "week_start" to "sunday",
        "marks" to JSONArray(listOf(tag)),
        "days" to JSONArray((0L..200L).map { today.minusDays(60).plusDays(it) }.map { of("text" to labels[it.dayOfMonth % labels.size], "note" to (it.dayOfMonth % 3 == 0), "holiday" to listOf("off", "work", null, null)[it.dayOfMonth % 4]) }),
    ).toString()

    private fun week(): List<Scene> {
        val list = calendar()
        val none = of("overdue" to JSONArray(), "days" to JSONArray())
        return scenes(
            WIDE,
            "今天" to shown(Kind.WEEK, list, switching),
            "选了一天" to shown(Kind.WEEK, list, turned(0, today.plusDays(3))),
            "别的周" to shown(Kind.WEEK, list, turned(3)),
            "没有事项" to shown(Kind.WEEK, none),
            "没登录" to shown(Kind.WEEK, none).copy(signedIn = false),
            "换文件夹" to shown(Kind.WEEK, list, picking),
        ) + scenes(FULL, "装满" to shown(Kind.WEEK, of("overdue" to JSONArray(full(dues[2])), "days" to JSONArray())))
    }

    private fun timeline(): List<Scene> = calendar().let {
        scenes(WIDE, "这一周" to shown(Kind.TIMELINE, it, switching), "别的周" to shown(Kind.TIMELINE, it, turned(3)), "没登录" to shown(Kind.TIMELINE, it).copy(signedIn = false))
    }

    /** Of four weeks to six: in February 2027, and in January, from Sundays on. */
    private fun month(): List<Scene> {
        val list = calendar()
        val dots: SharedPreferences.Editor.() -> Unit = { putBoolean(Widget.TITLED, false) }
        return scenes(
            WIDE,
            "这个月" to shown(Kind.MONTH, list),
            "下个月" to shown(Kind.MONTH, list, turned(1)),
            "下下个月" to shown(Kind.MONTH, list, turned(2)),
            "不显示标题" to shown(Kind.MONTH, list, dots),
            "不显示标题，下个月" to shown(Kind.MONTH, list) { apply(dots).apply(turned(1)) },
            "没登录" to shown(Kind.MONTH, list).copy(signedIn = false),
        ) + scenes(FULL, "不显示标题，装满" to shown(Kind.MONTH, list.put("overdue", JSONArray(full(dues[2]))), dots))
    }

    private fun card(): List<Scene> {
        fun shown(name: String, card: PluginCard?, signedIn: Boolean = true, chosen: Boolean = true) = Scene("插件卡片（$name）", ANY, listed = false) {
            Card { CardContent(context, AppWidgetManager.INVALID_APPWIDGET_ID, CardShown(signedIn, ("habits" to "today").takeIf { chosen }, card, Widget.look(app), palettes, context)) }
        }
        return listOf(shown("都有", card), shown("没有数值", card.copy(value = null)), shown("卡片没了", null), shown("没选卡片", null, chosen = false), shown("没登录", null, signedIn = false))
    }

    private fun scenes(sizes: List<DpSize>, vararg all: Pair<String, Shown>) = all.map { (name, shown) ->
        Scene("${NAMES.getValue(shown.kind)}（$name）", sizes, listed = !shown.titled, shown.kind == Kind.TIMELINE) { (shown.kind.widget() as ListWidget).Drawn(shown) }
    }

    private companion object {
        val NAMES = mapOf(Kind.NEXT to "接下来", Kind.AGENDA to "日程", Kind.WEEK to "一周", Kind.TIMELINE to "时间轴", Kind.MONTH to "月历")

        /** As launchers have them, of one cell to five: as Google's guide gives them for a phone held upright and on its side, with those of
         * launchers four cells wide. */
        val ANY = listOf(57 to 102, 76 to 76, 130 to 102, 162 to 170, 130 to 220, 203 to 102, 276 to 102, 276 to 220, 350 to 76, 350 to 170, 350 to 360, 349 to 455, 127 to 51, 269 to 117, 411 to 117, 553 to 183).map { (w, h) -> DpSize(w.dp, h.dp) }
        val WIDE = listOf(250 to 180, 276 to 220, 276 to 337, 350 to 170, 350 to 265, 350 to 360, 349 to 572, 411 to 183, 553 to 249, 697 to 317).map { (w, h) -> DpSize(w.dp, h.dp) }

        /** With a header, whose title lists the folders. */
        val TITLED = ANY.filter { it.width >= TINY_BELOW && it.height >= 110.dp }

        /** How many letters a title has at most, as many as the app takes. */
        const val LONG = 200

        /** One is enough to weigh it. */
        val FULL = listOf(DpSize(350.dp, 360.dp))
    }
}
