package cn.juniexd.nexttodo

import android.content.Context
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.temporal.ChronoUnit
import org.json.JSONObject

/** A due date with an optional time, read the way the web app reads it (`apps/web/src/domain/dates.ts`), and where its
 * span starts, `spanStart`, `due.from` in the data (docs/design/dates.md#时段). */
data class Due(val date: LocalDate, val time: LocalTime?, val spanStart: Due? = null) {
    /** `今天 18:00`, `明天`, `周五`, `11月20日 18:00`, `2027年3月15日`, in `context`'s language, as within a
     * sentence (`upperFirst` standing alone): the day as near ones are named, and the time if there is one. */
    fun label(context: Context, now: LocalDateTime): String {
        val at = time?.let { " ${it.hhmm()}" } ?: ""
        val today = now.toLocalDate()
        val days = ChronoUnit.DAYS.between(today, date)
        return when {
            days == 0L -> context.getString(R.string.due_today, at)
            days == -1L -> context.getString(R.string.due_yesterday, at)
            days == 1L -> context.getString(R.string.due_tomorrow, at)
            days in 2 until 8 - today.dayOfWeek.value -> context.formatDate("EEE", date) + at
            else -> context.dateOf(date, today) + at
        }
    }

    companion object {
        /** From the web app's `Due`, as JSON. */
        fun from(d: JSONObject): Due = Due(
            LocalDate.parse(d.getString("date")),
            d.optString("time").takeIf { it.isNotEmpty() }?.let(LocalTime::parse),
            d.optJSONObject("from")?.let(::from),
        )
    }
}

/** A time of a repeating task, as `Occurrence` in `apps/web/src/api/types`: the one due on `due` after
 * it was done `completions` times (docs/api.md#改动). */
data class Occurrence(val due: String, val completions: Int) {
    fun json(): JSONObject = JSONObject().put("due", due).put("completions", completions)

    companion object {
        fun from(o: JSONObject?) = o?.let { Occurrence(it.getString("due"), it.getInt("completions")) }
    }
}

/** Whether a time marked `this`, every time of the task without one, is time `o`. */
fun Occurrence?.covers(o: Occurrence?) = this == null || this == o
