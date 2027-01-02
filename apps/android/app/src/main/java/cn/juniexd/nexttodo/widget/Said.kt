package cn.juniexd.nexttodo.widget

import cn.juniexd.nexttodo.Occurrence
import java.time.LocalDate
import org.json.JSONArray
import org.json.JSONObject

/** What a widget says of the list it keeps, worked out by the rules every phone shares (crates/core/src/widgets.rs), as JSON there: what is
 * left to do here is to draw it. */
sealed interface Said {
    companion object {
        /** `json` as a widget of `kind` has it; `day`, the one picked in a calendar. */
        internal fun from(kind: Kind, json: JSONObject, day: LocalDate): Said = when (kind) {
            Kind.NEXT, Kind.AGENDA -> Listing.from(json)
            Kind.WEEK -> Week(days(json), list(json, day)!!)
            Kind.TIMELINE -> Hours(days(json), json.objects("rows").map(HourRow::from))
            Kind.MONTH -> Month(json.getString("title"), json.strings("weekdays"), json.objects("weeks").map(MonthWeek::from), json.text("overdue"), list(json, day))
            Kind.CARD -> error("a card says what its plugin has it say")
        }

        private fun days(json: JSONObject) = json.objects("days").map(DayHead::from)

        private fun list(json: JSONObject, day: LocalDate) = json.getJSONObject("lists").optJSONObject("$day")?.let(Listing::from)
    }
}

/** A list of tasks in groups: of a day called `title`, or of more; how many more there are, `rest`, and as that is written, `more`; and what it says where
 * there are none. */
data class Listing(val title: String?, val groups: List<Group>, val rest: Int, val more: String?, val nothing: String?) : Said {
    val tasks get() = groups.flatMap { it.tasks }

    companion object {
        fun from(o: JSONObject) = Listing(o.text("title"), o.objects("groups").map(Group::from), o.getInt("more"), o.text("more_text"), o.text("nothing"))
    }
}

/** The tasks under `title`, a day's or that of what is `overdue`, if it has one. */
data class Group(val title: String?, val overdue: Boolean, val tasks: List<Task>) {
    companion object {
        fun from(o: JSONObject) = Group(o.text("title"), o.getBoolean("overdue"), o.objects("rows").map(Task::from))
    }
}

/** A task in a list, in the folder at `path`, written `folder` unless that is the top level; or a row of a plugin's `card`. */
data class Task(
    val id: String,
    val title: String,
    val path: String,
    val folder: String?,
    val occurrence: Occurrence?,
    /** Which it is along those before and after it, `2/5`. */
    val step: String?,
    val badges: List<Badge>,
    /** Not someone else's in a shared folder. */
    val mine: Boolean,
    val circle: Ring,
    val ticked: Boolean,
    /** Done for today, or not to be done yet. */
    val faint: Boolean,
    /** What is said before when it is due. */
    val also: String?,
    val due: When?,
    val tone: Tone,
    /** What is said of one due later than a task after it. */
    val late: String?,
    val card: OfCard?,
) {
    companion object {
        fun from(o: JSONObject) = Task(
            o.getString("id"),
            o.getString("title"),
            o.getString("path"),
            o.text("folder"),
            Occurrence.from(o.optJSONObject("occurrence")),
            o.text("step"),
            o.objects("badges").map(Badge::from),
            o.getBoolean("mine"),
            Ring.valueOf(o.getString("circle").uppercase()),
            o.getBoolean("ticked"),
            o.getBoolean("faint"),
            o.text("also"),
            o.optJSONObject("due")?.let { When(it.getString("text"), it.text("short")) },
            Tone.valueOf(o.getString("tone").uppercase()),
            o.text("late"),
            o.optJSONObject("card")?.let { OfCard(it.text("page"), it.getBoolean("done")) },
        )
    }
}

/** Of a row of a plugin's card: the page of the plugin's it opens, or the plugin itself; and whether it is `done` as the plugin has it, whatever its
 * circle shows while that turns it. */
data class OfCard(val page: String?, val done: Boolean)

/** When a task is due, as it is written, and `short`, where there is little room, unless it says nothing then. */
data class When(val text: String, val short: String?)

/** The circle of a task: to be ticked, only to view, or dashed, of one that can't be done now. Of a card's row, to be ticked too, or ticked and
 * to be ticked off; or none. */
enum class Ring { TICK, VIEW, DASHED, TICKED, NONE }

/** What when a task is due is written in: late, due today, or neither. */
enum class Tone { OVERDUE, TODAY, LATER }

/** What a plugin puts right after a task's title, or on a day of the month (docs/design/plugins/runtime.md): its text, in
 * its `color`, `primary`, `error`, `warn` or `neutral`. */
data class Badge(val text: String, val color: String) {
    companion object {
        fun from(o: JSONObject) = Badge(o.getString("text"), o.getString("color"))
    }
}

/** A week's seven days, and the list of the one picked. */
data class Week(val days: List<DayHead>, val list: Listing) : Said

/** A day at the top of a week: a dot for each of the first tasks due on it. */
data class DayHead(val date: LocalDate, val weekday: String, val number: Int, val today: Boolean, val holiday: String?, val dots: List<Dot>) {
    companion object {
        fun from(o: JSONObject) =
            DayHead(LocalDate.parse(o.getString("date")), o.getString("weekday"), o.getInt("number"), o.getBoolean("today"), o.text("holiday"), o.objects("dots").map(Dot::from))
    }
}

/** A task in little. */
data class Dot(val path: String, val mine: Boolean, val overdue: Boolean) {
    companion object {
        fun from(o: JSONObject) = Dot(o.getString("path"), o.getBoolean("mine"), o.getBoolean("overdue"))
    }
}

/** A week by the hour. */
data class Hours(val days: List<DayHead>, val rows: List<HourRow>) : Said

/** An hour of each day, or with no `hour` what has no time then. */
data class HourRow(val text: String, val now: Boolean, val hour: Int?, val cells: List<Block?>) {
    companion object {
        fun from(o: JSONObject): HourRow {
            val cells = o.getJSONArray("cells")
            return HourRow(o.getString("text"), o.getBoolean("now"), o.takeIf { it.has("hour") }?.getInt("hour"), (0 until cells.length()).map { cells.optJSONObject(it)?.let(Block::from) })
        }
    }
}

/** What is drawn as one: the task `id` in the folder at `path`, or several. */
data class Block(val id: String?, val text: String, val path: String?, val mine: Boolean, val state: State) {
    companion object {
        fun from(o: JSONObject) = Block(o.text("id"), o.getString("text"), o.text("path"), o.getBoolean("mine"), State.valueOf(o.getString("state").uppercase()))
    }
}

/** How a block looks, by what is in it, as in the app's time grid. */
enum class State { OVERDUE, READY, WAITING, LATER, DONE }

/** A month's weeks, and the list of the day picked where it shows one; `overdue`, how many are. */
data class Month(val title: String, val weekdays: List<String>, val weeks: List<MonthWeek>, val overdue: String?, val list: Listing?) : Said

data class MonthWeek(val days: List<MonthDay>, val bars: List<Bar>) {
    companion object {
        fun from(o: JSONObject) = MonthWeek(o.objects("days").map(MonthDay::from), o.objects("bars").map(Bar::from))
    }
}

/** A day of the month: a dot for each of the first tasks due on it; `all` on it as one, should there be several; and the titles, those of
 * tasks over more days too. */
data class MonthDay(
    val date: LocalDate,
    val number: Int,
    val today: Boolean,
    val inMonth: Boolean,
    val holiday: String?,
    val note: Note?,
    val dots: List<Dot>,
    val all: Block?,
    val titles: List<Title>,
) {
    companion object {
        fun from(o: JSONObject) = MonthDay(
            LocalDate.parse(o.getString("date")),
            o.getInt("number"),
            o.getBoolean("today"),
            o.getBoolean("in_month"),
            o.text("holiday"),
            o.optJSONObject("note")?.let { Note(it.getString("text"), it.getString("say"), it.text("tag"), it.text("color"), it.getBoolean("festive")) },
            o.objects("dots").map(Dot::from),
            o.optJSONObject("all")?.let(Block::from),
            o.objects("titles").map { Title(Block.from(it), it.getBoolean("across")) },
        )
    }
}

/** `across`, a bar over its days where there is room for those. */
data class Title(val block: Block, val across: Boolean)

/** What is written with a day, `say` for a screen reader: in the colour of a `tag`, or a plugin's `color`, or else a festival's. */
data class Note(val text: String, val say: String, val tag: String?, val color: String?, val festive: Boolean)

/** A task over several days of a week, from its day `a` to `b`, 0 to 6, in `lane`; whether it `starts` and `ends` within the week. */
data class Bar(val block: Block, val lane: Int, val a: Int, val b: Int, val starts: Boolean, val ends: Boolean) {
    companion object {
        fun from(o: JSONObject) = Bar(Block.from(o), o.getInt("lane"), o.getInt("a"), o.getInt("b"), o.getBoolean("starts"), o.getBoolean("ends"))
    }
}

private fun JSONObject.text(name: String): String? = optString(name).ifEmpty { null }

private fun JSONObject.objects(name: String): List<JSONObject> = getJSONArray(name).let { a -> (0 until a.length()).map(a::getJSONObject) }

private fun JSONObject.strings(name: String): List<String> = getJSONArray(name).let { a -> (0 until a.length()).map(a::getString) }

internal fun JSONArray.objects(): List<JSONObject> = (0 until length()).map(::getJSONObject)
