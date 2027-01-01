package cn.juniexd.nexttodo

import android.Manifest
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.provider.CalendarContract
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import androidx.core.content.PermissionChecker
import java.util.TimeZone

/** A calendar the app makes for itself on this device, the one of the local account `account`; with `alerts`, one whose events
 * the system reminds of. Read-only to calendar apps, which then neither add events to it nor change the app's: changes there
 * would not reach the tasks. */
class OwnCalendar(private val account: String, private val alerts: Boolean) {
    /** Which calendars, and which events, are its. */
    val own = "${Calendars.ACCOUNT_NAME} = ? AND ${Calendars.ACCOUNT_TYPE} = ?"
    val ownArgs = arrayOf(account, CalendarContract.ACCOUNT_TYPE_LOCAL)

    /** Its id, made as `title` if there is none. Copies of it, made while reads came back empty, go,
     * with the app's events in them, but for those another app added events to. */
    fun id(context: Context, title: String): Long {
        val calendars = all(context)
        val copies = calendars.drop(1)
        if (copies.isNotEmpty()) {
            context.contentResolver.delete(Events.CONTENT_URI, "${Events.CALENDAR_ID} IN (${copies.joinToString()}) AND ${Events.CUSTOM_APP_PACKAGE} = ?", arrayOf(MARK))
            dropEmpty(context, copies)
        }
        return calendars.firstOrNull() ?: make(context, title)
    }

    /** Deletes the app's events in it, and the calendar unless another app added events to it: whoever made it, an earlier
     * install of the app say. */
    fun clear(context: Context) {
        context.contentResolver.delete(Events.CONTENT_URI, "${Events.CUSTOM_APP_PACKAGE} = ? AND $own", arrayOf(MARK, *ownArgs))
        dropEmpty(context, all(context))
    }

    /** The calendars of the account, the first made first: one, but for copies. */
    private fun all(context: Context): List<Long> =
        context.contentResolver.query(Calendars.CONTENT_URI, arrayOf(Calendars._ID), own, ownArgs, Calendars._ID)!!.use {
            buildList { while (it.moveToNext()) add(it.getLong(0)) }
        }

    /** Deletes those of its `calendars` no events are left in. */
    private fun dropEmpty(context: Context, calendars: List<Long>) {
        for (id in calendars) {
            val left = context.contentResolver.query(Events.CONTENT_URI, arrayOf(Events._ID), "${Events.CALENDAR_ID} = ? AND ${Events.DELETED} = 0", arrayOf("$id"), null)!!.use { it.count }
            if (left == 0) context.contentResolver.delete(asOwner(Calendars.CONTENT_URI), "$own AND ${Calendars._ID} = ?", arrayOf(*ownArgs, "$id"))
        }
    }

    private fun make(context: Context, title: String): Long {
        val values = ContentValues().apply {
            put(Calendars.ACCOUNT_NAME, account)
            put(Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL)
            put(Calendars.OWNER_ACCOUNT, account)
            put(Calendars.NAME, account)
            put(Calendars.CALENDAR_DISPLAY_NAME, title)
            put(Calendars.CALENDAR_COLOR, COLOR)
            put(Calendars.CALENDAR_ACCESS_LEVEL, Calendars.CAL_ACCESS_READ)
            put(Calendars.CALENDAR_TIME_ZONE, TimeZone.getDefault().id)
            put(Calendars.VISIBLE, 1)
            put(Calendars.SYNC_EVENTS, 1)
            if (alerts) put(Calendars.ALLOWED_REMINDERS, "${CalendarContract.Reminders.METHOD_ALERT}")
        }
        return ContentUris.parseId(context.contentResolver.insert(asOwner(Calendars.CONTENT_URI), values)!!)
    }

    /** Only the account's sync adapter makes and deletes its calendars: for a local account, the app. */
    private fun asOwner(uri: Uri) = uri.buildUpon()
        .appendQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER, "true")
        .appendQueryParameter(Calendars.ACCOUNT_NAME, account)
        .appendQueryParameter(Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL)
        .build()

    companion object {
        /** The accounts of those the app makes: of the tasks due, and of the reminders. */
        const val TASKS = "NextTodo"
        const val REMINDERS = "NextTodo reminders"

        /** Marks the events the app writes. */
        const val MARK = BuildConfig.APPLICATION_ID

        /** The app's green, as in the web app's theme. */
        private const val COLOR = 0xFF1B6B51.toInt()

        /** Whether the calendars may be read and written: the permissions granted, and not turned down by the system's
         * app ops, as HyperOS's permission manager may do to reads alone. Reads then come back empty while writes go
         * through: taken for none there, an own calendar would be made again at each update, and the events with it. */
        fun allowed(context: Context) = listOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)
            .all { PermissionChecker.checkSelfPermission(context, it) == PermissionChecker.PERMISSION_GRANTED }
    }
}
