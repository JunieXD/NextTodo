package cn.juniexd.nexttodo

import android.content.ContentProviderOperation
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.provider.CalendarContract
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.TimeZone
import org.json.JSONArray
import org.json.JSONObject

/** Writes the open tasks with a deadline into a calendar of the system's, one event each:
 * docs/android.md#写入系统日历. Calls come one at a time. */
object DeviceCalendar {
    /** Where the events go: the app's own calendar, or one of the device's that it may write to. */
    sealed interface Target {
        data object Own : Target

        data class Device(val id: Long) : Target
    }

    /** An event as written: all-day ones start at midnight UTC, as the provider wants them. */
    private data class Event(val title: String, val description: String, val start: Long, val end: Long, val allDay: Boolean)

    private const val TARGET = "target"

    /** The events written, by task: `{task: event id}`. */
    private const val WRITTEN = "written"

    private val OWN = OwnCalendar(OwnCalendar.TASKS, alerts = false)

    private val COLUMNS = arrayOf(Events._ID, Events.TITLE, Events.DESCRIPTION, Events.DTSTART, Events.DTEND, Events.ALL_DAY, Events.CUSTOM_APP_PACKAGE)

    private fun prefs(context: Context) = context.getSharedPreferences("calendar", Context.MODE_PRIVATE)

    /** Where the events go, if anywhere. Writing ends when a calendar of the device's has gone, as with
     * the account removed, or may no longer be written to; what was written stays noted, for `clear`
     * to delete should it still be there. */
    @Synchronized
    fun target(context: Context): Target? {
        val target = when (val t = prefs(context).getString(TARGET, null)) {
            null -> return null
            "own" -> Target.Own
            else -> Target.Device(t.toLong())
        }
        if (target is Target.Device && OwnCalendar.allowed(context) && writable(context, "${Calendars._ID} = ?", arrayOf("${target.id}")).length() == 0) {
            prefs(context).edit().remove(TARGET).commit()
            return null
        }
        return target
    }

    /** The device's calendars the app may write to, but its own: `[{id, name, account, synced}]`,
     * `synced` unless the calendar is on this device alone. */
    @Synchronized
    fun calendars(context: Context): JSONArray = writable(context, "NOT (${OWN.own})", OWN.ownArgs)

    private fun writable(context: Context, selection: String, args: Array<String>): JSONArray {
        val columns = arrayOf(Calendars._ID, Calendars.CALENDAR_DISPLAY_NAME, Calendars.ACCOUNT_NAME, Calendars.ACCOUNT_TYPE)
        val access = "${Calendars.CALENDAR_ACCESS_LEVEL} >= ${Calendars.CAL_ACCESS_CONTRIBUTOR}"
        val list = JSONArray()
        context.contentResolver.query(Calendars.CONTENT_URI, columns, "$access AND $selection", args, null)!!.use {
            while (it.moveToNext()) {
                list.put(
                    JSONObject().put("id", it.getLong(0)).put("name", it.getString(1)).put("account", it.getString(2))
                        .put("synced", it.getString(3) != CalendarContract.ACCOUNT_TYPE_LOCAL),
                )
            }
        }
        return list
    }

    /** Writes to `target` from now on, or nowhere without one: what was written before goes. */
    @Synchronized
    fun setTarget(context: Context, target: Target?) {
        if (target == target(context)) return
        clear(context)
        val value = when (target) {
            null -> null
            Target.Own -> "own"
            is Target.Device -> "${target.id}"
        }
        prefs(context).edit().putString(TARGET, value).commit()
    }

    /** Deletes the events written, in the own calendars also those not noted, and each own calendar
     * unless another app added events to it, keeping where to write: as when signing out. The own calendars go
     * whoever made them, such as an earlier install of the app. Without the permission nothing goes,
     * and what was written stays noted: the next update, once allowed, deletes what is no longer
     * wanted. */
    @Synchronized
    fun clear(context: Context) {
        if (!OwnCalendar.allowed(context)) return
        val ids = written(context).values
        if (ids.isNotEmpty()) context.contentResolver.delete(Events.CONTENT_URI, "${Events._ID} IN (${ids.joinToString()})", null)
        OWN.clear(context)
        prefs(context).edit().remove(WRITTEN).commit()
    }

    /** Makes the calendar show `events`, `[{task, title, description, due}]`: what differs from what
     * was written, or is no longer there, as when the user deleted or changed it, is written again. */
    @Synchronized
    fun update(context: Context, events: String) {
        val target = target(context)
        if (target == null) {
            // Turned off while the calendars could not be read: what was written goes once they can.
            if (prefs(context).contains(WRITTEN)) clear(context)
            return
        }
        if (!OwnCalendar.allowed(context)) return
        val calendar = when (target) {
            Target.Own -> OWN.id(context, "NextTodo")
            is Target.Device -> target.id
        }
        val wanted = parse(events)
        val written = written(context)
        val ours = written.values.toSet()
        val found = HashMap<Long, Event>()
        val ops = ArrayList<ContentProviderOperation>()
        val selection = "${Events.CALENDAR_ID} = ? AND ${Events.DELETED} = 0"
        context.contentResolver.query(Events.CONTENT_URI, COLUMNS, selection, arrayOf("$calendar"), null)!!.use {
            while (it.moveToNext()) {
                val id = it.getLong(0)
                if (id in ours) {
                    found[id] = Event(it.getString(1).orEmpty(), it.getString(2).orEmpty(), it.getLong(3), it.getLong(4), it.getInt(5) == 1)
                } else if (target == Target.Own && it.getString(6) == OwnCalendar.MARK) {
                    // Written by a run that ended before it could note the event, or an earlier install. Not in an account
                    // calendar: there the app on another device writes events marked the same.
                    ops += ContentProviderOperation.newDelete(event(id)).build()
                }
            }
        }
        val kept = HashMap<String, Long>()
        // The tasks of the events inserted, by the index of their insert.
        val inserted = HashMap<Int, String>()
        for ((task, e) in wanted) {
            val id = written[task]
            val now = id?.let(found::get)
            if (now == null) {
                inserted[ops.size] = task
                ops += ContentProviderOperation.newInsert(Events.CONTENT_URI).withValues(values(e)).withValue(Events.CALENDAR_ID, calendar).build()
                continue
            }
            kept[task] = id
            if (now != e) ops += ContentProviderOperation.newUpdate(event(id)).withValues(values(e)).build()
        }
        for ((task, id) in written) if (task !in wanted && id in found) ops += ContentProviderOperation.newDelete(event(id)).build()
        if (ops.isNotEmpty()) {
            val results = context.contentResolver.applyBatch(CalendarContract.AUTHORITY, ops)
            for ((i, task) in inserted) kept[task] = ContentUris.parseId(results[i].uri!!)
        }
        prefs(context).edit().putString(WRITTEN, JSONObject(kept).toString()).commit()
    }

    private fun event(id: Long) = ContentUris.withAppendedId(Events.CONTENT_URI, id)

    private fun written(context: Context): Map<String, Long> {
        val o = JSONObject(prefs(context).getString(WRITTEN, null) ?: "{}")
        return o.keys().asSequence().associateWith { o.getLong(it) }
    }

    /** A date alone is that day's all-day event; one with a time, an event at that moment, here; one with a span
     * (`due.from`), from its start, all-day from the day it starts for one of dates (docs/android.md#写入系统日历). */
    private fun parse(events: String): Map<String, Event> {
        val list = JSONArray(events)
        return (0 until list.length()).associate { i ->
            val o = list.getJSONObject(i)
            val due = Due.from(o.getJSONObject("due"))
            val from = due.spanStart
            val (start, end) = when (val time = due.time) {
                null -> (from ?: due).date.atStartOfDay(ZoneOffset.UTC) to due.date.plusDays(1).atStartOfDay(ZoneOffset.UTC)
                else -> {
                    val at = { d: LocalDate, t: LocalTime -> d.atTime(t).atZone(ZoneId.systemDefault()) }
                    val end = at(due.date, time)
                    // A start in the hour the clocks skip comes out an hour later, maybe past the end: the moment alone then.
                    val begin = from?.time?.let { at(from.date, it) }?.takeIf { it.isBefore(end) }
                    (begin ?: end) to end
                }
            }
            o.getString("task") to Event(o.getString("title"), o.getString("description"), start.toInstant().toEpochMilli(), end.toInstant().toEpochMilli(), due.time == null)
        }
    }

    /** Free, so that a task's day does not show busy to whoever sees the calendar's availability. */
    private fun values(e: Event) = ContentValues().apply {
        put(Events.TITLE, e.title)
        put(Events.DESCRIPTION, e.description)
        put(Events.DTSTART, e.start)
        put(Events.DTEND, e.end)
        put(Events.ALL_DAY, if (e.allDay) 1 else 0)
        put(Events.EVENT_TIMEZONE, if (e.allDay) "UTC" else TimeZone.getDefault().id)
        put(Events.AVAILABILITY, Events.AVAILABILITY_FREE)
        put(Events.CUSTOM_APP_PACKAGE, OwnCalendar.MARK)
    }
}
