package cn.juniexd.nexttodo.reminders

import android.content.ContentProviderOperation
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.provider.CalendarContract
import android.provider.CalendarContract.Events
import cn.juniexd.nexttodo.Language
import cn.juniexd.nexttodo.OwnCalendar
import cn.juniexd.nexttodo.R
import cn.juniexd.nexttodo.RunLog
import java.util.TimeZone

/** The reminders in a calendar of the app's own, for the system's calendar to remind of where the app doesn't, the phone having
 * ended it (docs/android/reminders.md#日历补发). Calls come one at a time, with the calendars allowed. */
object ReminderCalendar {
    /** What the calendar reminds of at `at`, in ms; `key`, which it is. */
    class Event(val key: String, val at: Long, val title: String, val text: String)

    private val OWN = OwnCalendar(OwnCalendar.REMINDERS, alerts = true)

    /** Which event is which is in what apps have for themselves on them, there with the event or not at all. */
    private val COLUMNS = arrayOf(Events._ID, Events.CUSTOM_APP_URI, Events.TITLE, Events.DESCRIPTION, Events.DTSTART)

    /** How many events change in a batch: one of too many is too big to pass on. */
    private const val AT_ONCE = 100

    /** Has the calendar hold `events`. One past its time is too late to write; written already it stays, and with it what the
     * calendar's notification made of it, put off till later say. */
    fun update(context: Context, events: List<Event>) {
        val calendar = OWN.id(context, Language.speaking(context).getString(R.string.reminders_calendar))
        val now = System.currentTimeMillis()
        val missing = events.associateBy { it.key }.toMutableMap()
        val changes = ArrayList<ContentProviderOperation>()
        context.contentResolver.query(Events.CONTENT_URI, COLUMNS, "${Events.CALENDAR_ID} = ? AND ${Events.DELETED} = 0", arrayOf("$calendar"), null)!!.use {
            while (it.moveToNext()) {
                val written = ContentUris.withAppendedId(Events.CONTENT_URI, it.getLong(0))
                val e = missing.remove(it.getString(1))
                if (e == null) {
                    changes += ContentProviderOperation.newDelete(written).build()
                } else if (it.getString(2).orEmpty() != e.title || it.getString(3).orEmpty() != e.text || it.getLong(4) != e.at) {
                    changes += ContentProviderOperation.newUpdate(written).withValues(values(e)).build()
                }
            }
        }
        val added = missing.values.filter { it.at > now }
        if (added.isNotEmpty() || changes.isNotEmpty()) RunLog.say("reminders in the calendar: ${added.size} added, ${changes.size} changed or taken away")
        for (some in changes.chunked(AT_ONCE)) context.contentResolver.applyBatch(CalendarContract.AUTHORITY, ArrayList(some))
        for (some in added.chunked(AT_ONCE)) {
            val ops = ArrayList<ContentProviderOperation>()
            for (e in some) {
                ops += ContentProviderOperation.newInsert(Events.CONTENT_URI).withValues(values(e)).withValue(Events.CALENDAR_ID, calendar).build()
                ops += ContentProviderOperation.newInsert(CalendarContract.Reminders.CONTENT_URI)
                    .withValueBackReference(CalendarContract.Reminders.EVENT_ID, ops.size - 1)
                    .withValue(CalendarContract.Reminders.METHOD, CalendarContract.Reminders.METHOD_ALERT)
                    .withValue(CalendarContract.Reminders.MINUTES, 0)
                    .build()
            }
            context.contentResolver.applyBatch(CalendarContract.AUTHORITY, ops)
        }
    }

    /** Takes the calendar away, with every reminder in it. */
    fun clear(context: Context) = OWN.clear(context)

    private fun values(e: Event) = ContentValues().apply {
        put(Events.TITLE, e.title)
        put(Events.DESCRIPTION, e.text)
        put(Events.DTSTART, e.at)
        put(Events.DTEND, e.at)
        put(Events.EVENT_TIMEZONE, TimeZone.getDefault().id)
        put(Events.AVAILABILITY, Events.AVAILABILITY_FREE)
        put(Events.CUSTOM_APP_PACKAGE, OwnCalendar.MARK)
        put(Events.CUSTOM_APP_URI, e.key)
    }
}
