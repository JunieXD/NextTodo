package cn.juniexd.nexttodo

import android.content.ContentUris
import android.content.Context
import android.database.Cursor
import android.provider.CalendarContract
import android.provider.CalendarContract.Attendees
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import android.provider.CalendarContract.Instances
import android.provider.CalendarContract.Reminders
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset
import org.json.JSONArray
import org.json.JSONObject

/** The system's calendars, for plugins to read (docs/design/plugins/runtime.md#系统日历): but the app's own, and what it wrote into
 * the others; and but those not synced, of which the system works out no events. */
object SystemCalendars {
    private const val OTHERS = "${Calendars.SYNC_EVENTS} = 1 AND " +
        "NOT (${Calendars.ACCOUNT_TYPE} = '${CalendarContract.ACCOUNT_TYPE_LOCAL}' AND ${Calendars.ACCOUNT_NAME} IN ('${OwnCalendar.TASKS}', '${OwnCalendar.REMINDERS}'))"

    /** `[{id, name, account?, color}]`, `account` where the calendar isn't on this device alone. */
    fun calendars(context: Context): JSONArray = JSONArray(query(context, OTHERS).map { (id, c) -> c.put("id", "$id") })

    private fun query(context: Context, which: String): Map<Long, JSONObject> {
        val columns = arrayOf(Calendars._ID, Calendars.CALENDAR_DISPLAY_NAME, Calendars.ACCOUNT_NAME, Calendars.ACCOUNT_TYPE, Calendars.CALENDAR_COLOR)
        return context.contentResolver.query(Calendars.CONTENT_URI, columns, which, null, Calendars._ID)!!.rows {
            getLong(0) to JSONObject().put("name", getString(1).orEmpty()).put("color", "#%06x".format(getInt(4) and 0xFFFFFF))
                .apply { if (getString(3) != CalendarContract.ACCOUNT_TYPE_LOCAL) put("account", getString(2)) }
        }.toMap()
    }

    /** What is in `calendars` on the days from `from` to `to`, each time of what repeats by itself, as `SystemEvent`s in
     * `apps/web/src/plugins/api.ts` with the times in milliseconds; null with one of the calendars there no more. */
    fun events(context: Context, calendars: List<Long>, from: LocalDate, to: LocalDate): JSONArray? {
        if (query(context, "$OTHERS AND ${Calendars._ID} IN (${calendars.joinToString()})").size < calendars.toSet().size) return null
        val zone = ZoneId.systemDefault()
        // A day more on either side, all-day ones being at midnight UTC.
        val span = Instances.CONTENT_URI.buildUpon().let {
            ContentUris.appendId(it, from.minusDays(1).atStartOfDay(zone).toInstant().toEpochMilli())
            ContentUris.appendId(it, to.plusDays(2).atStartOfDay(zone).toInstant().toEpochMilli())
            it.build()
        }
        val columns = arrayOf(
            Instances.EVENT_ID, Instances.CALENDAR_ID, Instances.TITLE, Instances.BEGIN, Instances.END, Instances.ALL_DAY,
            Instances.EVENT_LOCATION, Instances.DESCRIPTION, Instances.RRULE, Instances.RDATE, Instances.ORIGINAL_ID, Instances.ORIGINAL_INSTANCE_TIME,
        )
        // None of those the app wrote, called off or turned down.
        val not = { column: String, value: String -> " AND ($column IS NULL OR $column <> $value)" }
        val which = "${Instances.CALENDAR_ID} IN (${calendars.joinToString()})" +
            not(Instances.CUSTOM_APP_PACKAGE, "'${OwnCalendar.MARK}'") +
            not(Instances.STATUS, "${Events.STATUS_CANCELED}") +
            not(Instances.SELF_ATTENDEE_STATUS, "${Attendees.ATTENDEE_STATUS_DECLINED}")
        val found = context.contentResolver.query(span, columns, which, null, "${Instances.BEGIN}, ${Instances.EVENT_ID}")!!.rows {
            val allDay = getInt(5) == 1
            val day = { ms: Long -> Instant.ofEpochMilli(ms).atZone(if (allDay) ZoneOffset.UTC else zone).toLocalDate() }
            // One till midnight isn't on the day after.
            val (first, last) = day(getLong(3)) to day(maxOf(getLong(4) - 1, getLong(3)))
            if (first > to || last < from) return@rows null
            // A time of a repeating one changed by itself is an event of its own, which goes by the one it is of.
            val id = getLong(if (isNull(10)) 0 else 10)
            val said = JSONObject().put("id", "$id").put("calendar", "${getLong(1)}").put("title", getString(2).orEmpty())
                .put("start", if (allDay) "$first" else getLong(3)).put("end", if (allDay) "$last" else getLong(4))
            getString(6)?.takeIf { it.isNotBlank() }?.let { said.put("location", it) }
            getString(7)?.takeIf { it.isNotBlank() }?.let { said.put("description", it) }
            if (!getString(8).isNullOrEmpty() || !getString(9).isNullOrEmpty() || !isNull(10)) said.put("occurrence", "${getLong(if (isNull(11)) 3 else 11)}")
            getLong(0) to said
        }.filterNotNull()
        val reminders = reminders(context, found.map { it.first }.distinct())
        return JSONArray(found.map { (id, said) -> said.apply { reminders[id]?.let { put("reminders", JSONArray(it)) } } })
    }

    /** How many minutes before each of `events` the system reminds of it. */
    private fun reminders(context: Context, events: List<Long>): Map<Long, List<Int>> =
        events.chunked(500).flatMap { some ->
            val columns = arrayOf(Reminders.EVENT_ID, Reminders.MINUTES)
            // The calendar's usual, not said here how long, left out.
            context.contentResolver.query(Reminders.CONTENT_URI, columns, "${Reminders.EVENT_ID} IN (${some.joinToString()}) AND ${Reminders.MINUTES} >= 0", null, Reminders.MINUTES)!!
                .rows { getLong(0) to getInt(1) }
        }.groupBy({ it.first }, { it.second })

    private fun <T> Cursor.rows(row: Cursor.() -> T): List<T> = use { buildList { while (moveToNext()) add(row()) } }
}
