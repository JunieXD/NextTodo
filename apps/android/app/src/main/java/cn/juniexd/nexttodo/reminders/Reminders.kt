package cn.juniexd.nexttodo.reminders

import android.app.ActivityManager
import android.app.AlarmManager
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.service.notification.StatusBarNotification
import androidx.compose.ui.graphics.toArgb
import cn.juniexd.nexttodo.AppActivity
import cn.juniexd.nexttodo.Channels
import cn.juniexd.nexttodo.Due
import cn.juniexd.nexttodo.HttpError
import cn.juniexd.nexttodo.Language
import cn.juniexd.nexttodo.NextTodoPlugin
import cn.juniexd.nexttodo.Occurrence
import cn.juniexd.nexttodo.OwnCalendar
import cn.juniexd.nexttodo.R
import cn.juniexd.nexttodo.RunLog
import cn.juniexd.nexttodo.Server
import cn.juniexd.nexttodo.covers
import cn.juniexd.nexttodo.hhmm
import cn.juniexd.nexttodo.remind
import cn.juniexd.nexttodo.upperFirst
import cn.juniexd.nexttodo.widget.CardRefreshWorker
import cn.juniexd.nexttodo.widget.Widget
import com.getcapacitor.JSObject
import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.util.concurrent.Executors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** What the reminder card shows: a task's reminder, or a plugin's notification (docs/android/reminders.md#弹窗提醒). */
sealed interface OnCard

/** A task's reminder, as the app hands them over (`apps/web/src/mobile.ts`): at `at`, in
 * milliseconds; `occurrence`, the time it is of should the task repeat, the same for a task's reminders
 * of one time; `completable`, whether it can be done from the reminder, which a repeating task's at a
 * time of its own can't, being of none of its times; `note`, the line of the task's description it
 * shows, when the settings say so; `waiting`, how many of its prerequisites are not done; `start` and
 * `startTime`, when it starts, at the start of the day without a time. */
data class Reminder(
    val task: String,
    val at: Long,
    val occurrence: Occurrence?,
    val completable: Boolean,
    val title: String,
    val body: String,
    val note: String?,
    val waiting: Int,
    val start: LocalDate?,
    val startTime: LocalTime?,
) : OnCard {
    /** What the notification says under the title, expanded. */
    val text get() = listOfNotNull(body, note).joinToString("\n")

    /** Whether it can be done straight from the reminder `now`: it can be, and waits for nothing. */
    fun ready(now: LocalDateTime) = completable && waiting == 0 && !starts(now)

    /** Whether it is still to start `now`. */
    private fun starts(now: LocalDateTime) = start?.atTime(startTime ?: LocalTime.MIDNIGHT)?.isAfter(now) == true

    /** What the reminder card says under the title, in `context`'s language: what the notification says,
     * and what it waits for. */
    fun meta(context: Context, now: LocalDateTime): String {
        val waits = if (waiting > 0) context.resources.getQuantityString(R.plurals.waits_for, waiting, waiting) else toStart(context, now)?.upperFirst()
        return listOfNotNull(body, waits).joinToString(" · ")
    }

    /** When it can be done from (`start`, docs/design/dates.md#可做时间), if still to come `now`, as the app writes it:
     * `20:00 起可做`, `明天起可做`, `周五 09:30 起可做`. */
    private fun toStart(context: Context, now: LocalDateTime): String? {
        if (!starts(now)) return null
        val day = Due(start!!, startTime)
        return when {
            startTime == null -> context.getString(R.string.available_on, day.label(context, now))
            start == now.toLocalDate() -> context.getString(R.string.available_at, startTime.hhmm())
            else -> context.getString(R.string.available_at, day.label(context, now))
        }
    }

    companion object {
        fun from(o: JSONObject) = Reminder(
            o.getString("task"),
            o.getLong("at"),
            Occurrence.from(o.optJSONObject("occurrence")),
            o.getBoolean("completable"),
            o.getString("title"),
            o.getString("body"),
            o.optString("note").takeIf { it.isNotEmpty() },
            o.getInt("waiting"),
            if (o.isNull("start")) null else LocalDate.parse(o.getString("start")),
            o.optString("start_time").takeIf { it.isNotEmpty() }?.let(LocalTime::parse),
        )
    }
}

/**
 * The reminders, scheduled and shown here (docs/android/reminders.md#提醒): the lists the app hands over, and one alarm at the next of
 * them. What shows when, and what of it stays, every phone has from the same rules (docs/reminders.md), told here what happens; how it
 * shows is this phone's. Everything here runs in turn.
 */
object Reminders {
    private fun prefs(context: Context) = context.getSharedPreferences("reminders", Context.MODE_PRIVATE)

    /** What the rules gave to have the next time. */
    private const val KEPT = "kept"

    /** What versions before kept of it, each on its own: under the names the rules have for them, but for the last. */
    private val KEPT_APART = listOf("list", "digest", "notices", "badge", "done", "handled", "snoozed", "again", "shown")
    private val KEPT_NUMBERS = listOf("mark" to "mark", "every" to "every", "noticed" to "made")

    /** The last reminder the system held back, as JSON `{at, shown}`: when it was to show, and when it did
     * (docs/android/reminders.md#来晚了). */
    private const val HELD = "held"

    /** How late a reminder is that was held back, not just slow to come. */
    private const val HELD_MS = 5 * 60_000L

    /** When the phone last said it was up and unlocked: no app reminds before. */
    private const val STARTED = "started"

    /** The minutes a reminder was last put off by, of those set by hand on the card. */
    private const val LAST_SNOOZE = "last_snooze"

    /** Whether the reminder card is on (docs/android/reminders.md#弹窗提醒). */
    private const val CARD = "card"

    /** Whether reminders' notifications stay when notifications are cleared (docs/android/reminders.md#通知). */
    private const val ONGOING = "ongoing"

    /** Whether reminders' notifications sound until seen (docs/android/reminders.md#通知). */
    private const val INSISTENT = "insistent"

    /** Whether reminders are set as alarm clocks (docs/android/reminders.md#提醒). */
    private const val ALARM_CLOCK = "alarm-clock"

    /** Whether the system's calendar has the reminders too, for when the phone has ended the app
     * (docs/android/reminders.md#日历补发); and whether it may hold some. */
    private const val CALENDAR = "calendar"
    private const val IN_CALENDAR = "in-calendar"

    /** How long after the app the calendar reminds: what the app has shown is off it by then. And how many it is given at most. */
    private const val LATE_MS = 60_000L
    private const val MOST_IN_CALENDAR = 1000

    /** Changes the calendar, in turn, off the main thread. */
    private val calendar = Executors.newSingleThreadExecutor()

    /** Reminders that came due for the card while the phone was locked or its screen off, by task:
     * their time. The card shows them once it is unlocked. */
    private const val LOCKED = "locked"

    /** The daily digest's notification: one at a time, the next day's in place of the one before. */
    private const val DIGEST_TAG = "digest"

    /** What the group of several that came due at once starts with, which is the tag of the notification they are under too
     * (docs/android/reminders.md#通知). */
    private const val TOGETHER = "together"

    /** Whether the app has asked for notifications, which it does once. */
    private const val ASKED = "asked"

    /** How the reminders handed over say what they are of, and when the daily digest comes, none while
     * off: what fetching the reminders asks for (docs/android/reminders.md#在后台取最新的). None from a
     * build of the web app before it. */
    private const val TELLING = "telling"
    private const val DIGEST_TIME = "digestTime"

    /** How many lists the app has handed over, or taken away: one fetched meanwhile is behind them. */
    private const val HANDED = "handed"

    /** Notification extras: which task and reminder time a notification is of, and when that time of
     * the task is due. */
    private const val TASK = "nexttodo.task"
    private const val AT = "nexttodo.at"
    private const val OCCURRENCE = "nexttodo.occurrence"

    /** And whether it has “完成”. */
    private const val READY = "nexttodo.ready"

    /** The language its words are in: its buttons' too, which nothing else shown tells. */
    private const val LANGUAGE = "nexttodo.language"

    /** Of a plugin's (docs/design/plugins/runtime.md): which it is, and what tapping it and its buttons opens. */
    private const val NOTICE = "nexttodo.notice"
    private const val OPEN = "nexttodo.open"
    private const val ACTIONS = "nexttodo.actions"

    private fun JSONArray.objects() = (0 until length()).map(::getJSONObject)

    private fun JSONObject.long(key: String) = if (isNull(key)) null else getLong(key)

    /** A daily digest: at `at`, of the tasks called `titles`. */
    private class Digest(o: JSONObject) {
        val at = o.getLong("at")
        val titles = o.getJSONArray("tasks").objects().map { it.getString("title") }
    }

    /** A plugin's notification: `key`, the plugin's ID, a space and its own; `made`, when it was scheduled; `from`, the plugin's name, none
     * where the content is hidden; `open`, the address tapping it opens; `actions`, its buttons, `{title, open}`;
     * `card`, whether it goes on the reminder card, as a reminder does, or is a notification only. */
    class Notice(o: JSONObject) : OnCard {
        val key: String = o.getString("key")
        val at = o.getLong("at")
        val made = o.getLong("made")
        val title: String = o.getString("title")
        val body: String = o.getString("body")
        val from: String? = if (o.has("from")) o.getString("from") else null
        val open: String = o.getString("open")
        val actions: JSONArray? = o.optJSONArray("actions")
        val card = o.optBoolean("card", true)
        val plugin get() = key.substringBefore(' ')
    }

    /** What came, or comes at a moment ahead: to be shown at once. `since`, when each of the reminders was to. */
    private class Came(o: JSONObject) {
        val reminders = o.getJSONArray("reminders").objects().map(Reminder::from)
        val since = o.getJSONArray("reminders").objects().map { it.getLong("since") }
        val digest = o.optJSONObject("digest")?.let(::Digest)
        val notices = o.getJSONArray("notices").objects().map(::Notice)
    }

    /** What may stay where it was shown, as it is now: the reminders, and of each task the one shown `last`; with `hide`, the content hidden. */
    private class Stays(o: JSONObject) {
        val reminders = o.getJSONArray("reminders").objects().map(Reminder::from)
        val last = o.getJSONArray("reminders").objects().filter { it.getBoolean("last") }.associate { it.getString("task") to it.getLong("at") }
        val digests = o.getJSONArray("digests").objects().map(::Digest)
        val notices = o.getJSONArray("notices").objects().map(::Notice)
        val hide = o.getBoolean("hide")
    }

    /** As the rules last gave it; none yet in this process. */
    private var stays: Stays? = null

    @Synchronized
    private fun stays(context: Context) = stays ?: Stays(ask(context, event("look")).getJSONObject("stays")).also { stays = it }

    private fun event(what: String) = JSONObject().put("do", what)

    /** Asks the rules what comes of `event`, and with the calendar to remind too, of what is ahead. */
    private fun ask(context: Context, event: JSONObject): JSONObject {
        event.put("now", System.currentTimeMillis())
        if (calendarOn(context)) event.put("ahead", JSONObject().put("most", MOST_IN_CALENDAR))
        return JSONObject(remind(context, kept(context), event.toString()))
    }

    /** What the rules are to have: put together where a version before kept it. */
    private fun kept(context: Context): String? {
        val prefs = prefs(context)
        prefs.getString(KEPT, null)?.let { return it }
        val lists = KEPT_APART.mapNotNull { key -> prefs.getString(key, null)?.let { key to it } }
        val numbers = KEPT_NUMBERS.mapNotNull { (key, name) -> prefs.all[key]?.let { name to "$it" } }
        return (lists + numbers).ifEmpty { return null }.joinToString(",", "{", "}") { (key, json) -> "\"$key\":$json" }
    }

    /** Tells the rules of `event`, and does what comes of it: keeps what they gave to be kept, takes back what is not to stay, sets the alarms,
     * and shows what came. Returns what of it is for the reminder card as well, when that is to be: with what came while the phone was
     * locked, should it have been unlocked unheard. */
    @Synchronized
    private fun tell(context: Context, event: JSONObject): List<OnCard> {
        val reply = ask(context, event)
        val stays = Stays(reply.getJSONObject("stays"))
        // Before what hears of it, by what is kept (`watch`).
        this.stays = stays
        prefs(context).edit().putString(KEPT, reply.getString("kept")).apply { for (key in KEPT_APART + KEPT_NUMBERS.map { it.first }) remove(key) }.commit()
        Badge.show(context, if (Server.token(context) == null) 0 else reply.getInt("badge"))
        settle(context, stays)
        schedule(context, reply, stays)
        return show(context, Came(reply.getJSONObject("came")), stays.hide)
    }

    /** The same as the user does something, from wherever: what came meanwhile goes on the card by itself. */
    private fun told(context: Context, event: JSONObject) {
        val card = tell(context, event)
        if (card.isNotEmpty()) Handler(Looper.getMainLooper()).post { Card.show(context, card) }
    }

    /** `task`'s reminder shown last, that at `at` or one shown since in its place; none once done,
     * deleted, moved or put off. */
    fun shown(context: Context, task: String, at: Long): Reminder? {
        val stays = stays(context)
        val last = maxOf(at, stays.last[task] ?: at)
        return stays.reminders.find { it.task == task && it.at == last }
    }

    /** The time of the reminder `task`'s notification shows, while it does. */
    fun notified(context: Context, task: String) = context.getSystemService(NotificationManager::class.java).activeNotifications
        .find { it.notification.extras.getString(TASK) == task }?.notification?.extras?.getLong(AT)

    /** `task`'s time `occurrence`, every time of it without one, is being done here, by change `id`: its reminders go, shown or
     * not, and the digests to come no longer list it, till a list has it done; those of a repeating task's next time stay. */
    fun completing(context: Context, id: String, task: String, occurrence: Occurrence?) =
        told(context, event("done").put("id", id).put("task", task).put("occurrence", occurrence?.json()))

    /** A reminder of `task` is being handled here, told the other devices by change `id`: a list behind it changes nothing of it. */
    fun handling(context: Context, id: String, task: String) = told(context, event("handled").put("id", id).put("task", task))

    /** Change `id` became change `seq` on the server. */
    fun sent(context: Context, id: String, seq: Long) = told(context, event("sent").put("id", id).put("seq", seq))

    /** Change `id` was turned down, or gone with the user's others: its time is to be done still. */
    fun unmark(context: Context, id: String) = told(context, event("refused").put("id", id))

    /** Calls `changed`, on the main thread, each time the reminders change; returns how to stop. */
    fun watch(context: Context, changed: () -> Unit): () -> Unit {
        val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> changed() }
        prefs(context).registerOnSharedPreferenceChangeListener(listener)
        return { prefs(context).unregisterOnSharedPreferenceChangeListener(listener) }
    }

    /** Takes the lists the app hands over, as JSON, of its copy as of change `seq` (docs/reminders.md): what was scheduled already and came
     * due shows, the alarm come late or held back; not one just set in the app for a time gone by. `telling`, how they say what they are of,
     * and `digestTime`, when the digest comes, are for fetching them; no `telling` from an older web app, and then none are fetched. Returns
     * what goes on the card. */
    fun update(context: Context, list: String, digest: String, notices: String, made: Long, seq: Long?, every: Int?, telling: String?, digestTime: String?, badge: String): List<OnCard> {
        val lists = event("handed").put("reminders", JSONArray(list)).put("digest", JSONObject(digest)).put("seq", seq)
            .put("notices", JSONArray(notices)).put("made", made).put("every", every).put("badge", JSONArray(badge))
        val card = synchronized(this) {
            handed(context) { putString(TELLING, telling).putString(DIGEST_TIME, digestTime) }
            tell(context, lists)
        }
        Widget.schedule(context)
        return card
    }

    /** Counts a list handed over, or taken away, with what `goes` with it. */
    private fun handed(context: Context, goes: SharedPreferences.Editor.() -> Unit = {}) {
        prefs(context).edit().putLong(HANDED, prefs(context).getLong(HANDED, 0) + 1).apply(goes).commit()
    }

    /** How the reminders handed over say what they are of and when the digest comes, and how many lists
     * have been handed over by now; none before a web app that tells. */
    class Asking(val telling: String, val digest: String?, val handed: Long)

    @Synchronized
    fun asking(context: Context): Asking? {
        val prefs = prefs(context)
        return prefs.getString(TELLING, null)?.let { Asking(it, prefs.getString(DIGEST_TIME, null), prefs.getLong(HANDED, 0)) }
    }

    /** Takes the reminders fetched from the server, `{reminders, digest, seq}`, as a list handed over,
     * unless the app handed one over, signed out or another fetched was taken since `asking`
     * (docs/android/reminders.md#在后台取最新的): what `update` returns, or none. */
    @Synchronized
    fun fetched(context: Context, got: JSONObject, asking: Asking): List<OnCard>? {
        if (prefs(context).getLong(HANDED, 0) != asking.handed) return null
        handed(context)
        return tell(context, got.put("do", "fetched"))
    }

    /** The reminders as the server has them now, what changed elsewhere since the app last ran counted: none offline, kept off the network or
     * from an older server; nor once it says the session has ended, its reminders gone then. */
    suspend fun latest(context: Context, asking: Asking): JSONObject? {
        val token = Server.token(context) ?: return null
        return try {
            Server.reminders(context, token, asking.telling, asking.digest)
        } catch (_: IOException) {
            null
        } catch (e: HttpError) {
            if (e.status == 401) Widget.ended(context, token)
            null
        }
    }

    /** Takes the latest from the server, with the app in the back: on the screen, its page hands them over as they change. */
    suspend fun refresh(context: Context) {
        val asking = asking(context)?.takeIf { !AppActivity.visible } ?: return
        val card = latest(context, asking)?.let { fetched(context, it, asking) } ?: return
        withContext(Dispatchers.Main) { Card.show(context, card) }
    }

    /** Whether a reminder or a digest is to be shown now, the alarm having gone off. */
    @Synchronized
    fun due(context: Context) = Came(ask(context, event("look")).getJSONObject("came")).run { reminders.isNotEmpty() || digest != null }

    /** Shows everything that came due since the last time: the alarm went off, the phone started, or the
     * app was updated. Returns what goes on the card. */
    fun show(context: Context): List<OnCard> = tell(context, event("passed"))

    /** Takes back what was shown and is not to stay, and brings the rest up to date, without a sound: its task renamed, come to wait for
     * another or its start come, its content hidden since. */
    private fun settle(context: Context, stays: Stays) {
        val now = LocalDateTime.now()
        val reminders = stays.reminders.associateBy { it.task to it.at }
        val notices = stays.notices.associateBy { it.key to it.at }
        val manager = context.getSystemService(NotificationManager::class.java)
        val gone = mutableSetOf<String>()
        for (shown in manager.activeNotifications) {
            // The notification the system groups several under, and the app's others, have neither.
            val extras = shown.notification.extras
            val said = { key: String -> extras.getCharSequence(key)?.toString() }
            val at = extras.getLong(AT)
            val take = {
                manager.cancel(shown.tag, shown.id)
                gone += shown.tag
            }
            extras.getString(TASK)?.let { task ->
                val r = reminders[task to at]
                // Of a time done since, should the next have a reminder at the same moment. Shown without one,
                // by an earlier version or before the task repeated, it is put right below.
                if (r == null || !occurrence(extras).covers(r.occurrence)) {
                    take()
                } else if (
                    said(Notification.EXTRA_TITLE) != r.title || said(Notification.EXTRA_TEXT) != r.body || said(Notification.EXTRA_BIG_TEXT) != r.text ||
                    extras.getBoolean(READY) != r.ready(now) || occurrence(extras) != r.occurrence || extras.getString(LANGUAGE) != Language.of(context)
                ) {
                    post(context, r, quiet = shown.notification.channelId == Channels.DUE_QUIET, again = true, ongoing = shown.isOngoing, group = shown.notification.group)
                }
            }
            extras.getString(NOTICE)?.let { key ->
                val n = notices[key to at]
                if (n == null) {
                    take()
                } else if (
                    said(Notification.EXTRA_TITLE) != n.title || said(Notification.EXTRA_TEXT).orEmpty() != n.body || said(Notification.EXTRA_SUB_TEXT) != n.from ||
                    extras.getString(OPEN) != n.open || extras.getString(ACTIONS) != n.actions?.toString()
                ) {
                    post(context, n, quiet = shown.notification.channelId == Channels.PLUGINS_QUIET, again = true, group = shown.notification.group)
                }
            }
            // A digest says what was left as it came; but not the titles, once they are hidden.
            if (shown.tag == DIGEST_TAG && stays.hide && !said(Notification.EXTRA_TEXT).isNullOrEmpty()) manager.cancel(DIGEST_TAG, 0)
        }
        regroup(context, gone)
    }

    /** Shows what `came`, with `hide` without titles. Returns what of it goes on the reminder card. */
    private fun show(context: Context, came: Came, hide: Boolean): List<OnCard> {
        val now = System.currentTimeMillis()
        val due = came.reminders
        holdBack(context, came.since, now)
        val card = card(context)
        val present = present(context)
        val ongoing = ongoingOn(context)
        // Several at once sound once, by the one they are under; the plugins' apart, by their own channel.
        val together = if (due.size > 1) "$TOGETHER $now" else null
        // It first: the most an app may show reached, the system turns down those after.
        together?.let { postTogether(context, it, if (card && present) Channels.DUE_QUIET else Channels.DUE, due.map { r -> r.title }, due.maxOf { r -> r.at }, ongoing, again = false) }
        for (r in due) post(context, r, quiet = card && present, again = false, ongoing = ongoing, group = together)
        if (due.isNotEmpty() || came.digest != null || came.notices.isNotEmpty()) {
            val late = (now - (came.since + listOfNotNull(came.digest?.at) + came.notices.map { it.at }).min()) / 1000
            RunLog.say(
                "due: ${due.size} reminders, ${if (came.digest == null) 0 else 1} digests, ${came.notices.size} of plugins, $late s late; notifications ${context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()}; " +
                    "card ${if (card) if (present) "shows" else "waits for the phone to be unlocked" else whyNoCard(context)}",
            )
        }
        came.digest?.let { post(context, it, hide) }
        val groups = mutableSetOf<String>()
        for ((quiet, notices) in came.notices.groupBy { card && present && it.card }) {
            val group = if (notices.size > 1) "$TOGETHER plugins $quiet $now" else null
            group?.let { postTogether(context, it, if (quiet) Channels.PLUGINS_QUIET else Channels.PLUGINS, notices.map { n -> n.title }, notices.maxOf { n -> n.at }, ongoing = false, again = false) }
            for (n in notices) post(context, n, quiet, again = false, group = group)
            groups += listOfNotNull(group)
        }
        // Those come again are no longer under what they were.
        if (due.isNotEmpty() || came.notices.isNotEmpty()) regroup(context, (due.map { it.task } + came.notices.map(::tag)).toSet(), groups + listOfNotNull(together))
        if (came.notices.isNotEmpty()) CardRefreshWorker.enqueue(context, came.notices.map { it.plugin }.toSet())
        if (!card) return emptyList()
        val carded = came.notices.filter { it.card }
        if (present) return unlocked(context) + due + carded
        val locked = locked(context)
        for (r in due) locked.put(r.task, r.at)
        for (n in carded) locked.put(tag(n), n.at)
        if (due.isNotEmpty() || carded.isNotEmpty()) prefs(context).edit().putString(LOCKED, locked.toString()).commit()
        return emptyList()
    }

    /** Keeps the first of the reminders due `since` then that the system let come only `now`, for the app to say what to do
     * about it: not one due while the phone was off, nor where it could not come on time or the calendar stood in. */
    private fun holdBack(context: Context, since: List<Long>, now: Long) {
        val up = maxOf(now - SystemClock.elapsedRealtime(), prefs(context).getLong(STARTED, 0))
        val at = since.filter { it > up && now - it >= HELD_MS }.minOrNull() ?: return
        if (!exact(context) || calendarOn(context) || !context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()) return
        prefs(context).edit().putString(HELD, JSONObject().put("at", at).put("shown", now).toString()).commit()
        NextTodoPlugin.reminderHeld()
    }

    /** `HELD`; none so far. */
    fun held(context: Context) = prefs(context).getString(HELD, null)?.let { JSObject(it) }

    /** The phone is up and unlocked, as it says once: what was due till now could not come. From Android 15 an app stopped
     * by force is told the same as it is opened: what it missed was held back. */
    fun started(context: Context) {
        val stopped = Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM &&
            context.getSystemService(ActivityManager::class.java).getHistoricalProcessStartReasons(1).any { it.wasForceStopped() }
        if (!stopped) prefs(context).edit().putLong(STARTED, System.currentTimeMillis()).apply()
    }

    /** The phone has been unlocked: the reminders and plugins' notifications that came due while it was locked, for
     * the card. Only those still in a notification, and not done, deleted, moved, put off, cancelled or scheduled
     * anew since. */
    @Synchronized
    fun unlocked(context: Context): List<OnCard> {
        val locked = locked(context)
        if (locked.length() == 0) return emptyList()
        prefs(context).edit().remove(LOCKED).commit()
        if (!card(context)) return emptyList()
        val shown = context.getSystemService(NotificationManager::class.java).activeNotifications.map { it.notification.extras }
        val reminders = shown.mapNotNull { e -> e.getString(TASK)?.let { it to e.getLong(AT) } }.toSet()
        val posted = shown.mapNotNull { e -> e.getString(NOTICE)?.let { it to e.getLong(AT) } }.toSet()
        val stays = stays(context)
        return stays.reminders.filter { locked.optLong(it.task) == it.at && (it.task to it.at) in reminders } +
            stays.notices.filter { it.card && locked.optLong(tag(it)) == it.at && (it.key to it.at) in posted }
    }

    /** Plugin notification `key` scheduled as `made`, as it is now, for the card; none once cancelled, scheduled anew
     * or taken away with its plugin. */
    fun notice(context: Context, key: String, made: Long): Notice? = stays(context).notices.find { it.key == key && it.made == made }

    /** Plugin notification `n` seen and let go on the card (“知道了”): its notification goes; the plugin is not told. */
    fun dismiss(context: Context, n: Notice) {
        context.getSystemService(NotificationManager::class.java).cancel(tag(n), 0)
        regroup(context, setOf(tag(n)))
    }

    /** The tag of plugin notification `n`. */
    private fun tag(n: Notice) = "$NOTICE ${n.key}"

    private fun locked(context: Context) = JSONObject(prefs(context).getString(LOCKED, "{}"))

    /** Puts reminder `r` off `until` (ms): its notification goes, and comes again then. */
    fun snooze(context: Context, r: Reminder, until: Long) = told(context, event("snoozed").put("task", r.task).put("at", r.at).put("until", until))

    fun lastSnooze(context: Context): Int? = prefs(context).getInt(LAST_SNOOZE, 0).takeIf { it > 0 }

    fun keepSnooze(context: Context, minutes: Int) = prefs(context).edit().putInt(LAST_SNOOZE, minutes).apply()

    /** `task` opened, from its reminder's notification or elsewhere: its reminder no longer comes again. */
    fun opened(context: Context, task: String) {
        if (stays(context).reminders.any { it.task == task }) told(context, event("opened").put("task", task))
    }

    /** Reminder `r` seen and let go (“知道了”): it leaves the list, its notification with it, and so the
     * cards showing it; the task and its other reminders stay. */
    fun dismiss(context: Context, r: Reminder) = told(context, event("seen").put("task", r.task).put("at", r.at))

    /** The time a reminder's notification is of; none shown by an earlier version, nor of a task that
     * does not repeat. */
    private fun occurrence(extras: Bundle) = extras.getString(OCCURRENCE)?.let { Occurrence.from(JSONObject(it)) }

    /** Signed out, or the data is gone: no reminders, none put off, none shown. `made`, the latest of the plugins' notifications on the
     * device then, where the app says. */
    fun clear(context: Context, made: Long = 0) {
        synchronized(this) {
            handed(context) { remove(LOCKED).remove(HELD).remove(TELLING).remove(DIGEST_TIME) }
            tell(context, event("cleared").put("made", made))
            backUp(context, null)
            context.getSystemService(NotificationManager::class.java).cancel(DIGEST_TAG, 0)
        }
        Widget.schedule(context)
    }

    /** Takes back the reminder shown of `task`, as when it is done from it. */
    fun withdraw(context: Context, task: String) {
        val manager = context.getSystemService(NotificationManager::class.java)
        val shown = manager.activeNotifications.filter { it.notification.extras.getString(TASK) == task }
        for (s in shown) manager.cancel(s.tag, s.id)
        regroup(context, shown.map { it.tag }.toSet())
    }

    /** The user swiped one of several away in the shade: those left are fewer. */
    @Synchronized
    fun swiped(context: Context) = regroup(context, emptySet())

    /** Whether `shown` is one that several are under (`postTogether`). */
    private fun isTogether(shown: StatusBarNotification) = shown.tag?.startsWith(TOGETHER) == true

    /** Takes away the notification several were under (`postTogether`) once the last of them is gone, and otherwise has it say
     * those left as they are now, silently. `gone`, by their tags, have just been cancelled, or posted again in one of the
     * groups `now`, which the system may not have done yet. */
    private fun regroup(context: Context, gone: Set<String>, now: Set<String> = emptySet()) {
        val manager = context.getSystemService(NotificationManager::class.java)
        val shown = manager.activeNotifications
        val over = shown.filter { isTogether(it) && it.tag !in now }
        if (over.isEmpty()) return
        // By the lists: one just posted again, called otherwise now, the system may still have as it was.
        val stays = stays(context)
        val titles = stays.reminders.associate { (it.task to it.at) to it.title } + stays.notices.associate { (it.key to it.at) to it.title }
        for (o in over) {
            val left = shown.filter { it.notification.group == o.tag && it.tag != o.tag && it.tag !in gone }.map { it.notification.extras }
                .map { titles[(it.getString(TASK) ?: it.getString(NOTICE)) to it.getLong(AT)] ?: it.getCharSequence(Notification.EXTRA_TITLE).toString() }
            val said = o.notification.extras.run { getCharSequence(Notification.EXTRA_TITLE).toString() to getCharSequenceArray(Notification.EXTRA_TEXT_LINES).orEmpty().map { it.toString() } }
            if (left.isEmpty()) {
                manager.cancel(o.tag, o.id)
            } else if (words(context, o.notification.channelId, left) != said) {
                postTogether(context, o.tag, o.notification.channelId, left, o.notification.`when`, o.isOngoing, again = true)
            }
        }
    }

    /** Whether the alarm can be exact; without the permission it may come a few minutes late. */
    fun exact(context: Context) = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    /** What the alarm was last set for in this process, for the log to say each once. */
    private var scheduled: Long? = null

    /** Sets the alarm for what shows next, as the rules' `reply` has it, and another for the number on the icon to change before then. */
    private fun schedule(context: Context, reply: JSONObject, stays: Stays) {
        val shows = reply.long("next")
        val recount = reply.long("recount")?.takeIf { Badge.here(context) && (shows == null || it < shows) }
        val alarms = context.getSystemService(AlarmManager::class.java)
        val set = { code: Int, at: Long?, clock: Boolean ->
            val intent = PendingIntent.getBroadcast(context, code, Intent(context, ReminderReceiver::class.java).setAction(ReminderReceiver.ALARM), PendingIntent.FLAG_IMMUTABLE)
            when {
                at == null -> alarms.cancel(intent)
                !exact(context) -> alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent)
                // Which phones that hold back other alarms let ring on time.
                clock -> alarms.setAlarmClock(AlarmManager.AlarmClockInfo(at, PendingIntent.getActivity(context, 0, home(context), PendingIntent.FLAG_IMMUTABLE)), intent)
                else -> alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent)
            }
        }
        set(0, shows, alarmClockOn(context))
        if (shows != scheduled) RunLog.say("next reminder at ${shows?.let(Instant::ofEpochMilli) ?: "none"}, ${if (!exact(context)) "about then" else if (alarmClockOn(context)) "as an alarm clock" else "exact"}")
        scheduled = shows
        // Apart, not shown as the next alarm.
        set(1, recount, false)
        backUp(context, reply.optJSONArray("ahead")?.let { toCome(context, it, stays) })
    }

    /** Has the calendar remind of `events`, what the app is to show from now on, a little after it; with none, of nothing. While the
     * app may not change it, it stays as it is. */
    private fun backUp(context: Context, events: List<ReminderCalendar.Event>?) {
        val app = context.applicationContext
        calendar.execute {
            val there = prefs(app).getBoolean(IN_CALENDAR, false)
            if (events == null && !there || !OwnCalendar.allowed(app)) return@execute
            try {
                // Before the first is written: the app ended halfway, or turned off by then, they are to be cleared all the same.
                if (events != null && !there) prefs(app).edit().putBoolean(IN_CALENDAR, true).commit()
                if (events != null) {
                    ReminderCalendar.update(app, events)
                } else {
                    ReminderCalendar.clear(app)
                    prefs(app).edit().remove(IN_CALENDAR).commit()
                }
            } catch (e: Exception) {
                // The calendar's own trouble, its storage full say: the app reminds all the same.
                RunLog.failed("reminders for the calendar", e)
            }
        }
    }

    /** What the calendar is to remind of, worded as the app's notifications: of what is `ahead`; and with those turned off, of what it has
     * reminded of itself and is to stay. */
    private fun toCome(context: Context, ahead: JSONArray, stays: Stays): List<ReminderCalendar.Event> {
        val of = { r: Reminder, at: Long -> ReminderCalendar.Event("task ${r.task} $at ${r.occurrence?.json()}", at + LATE_MS, r.title, r.text) }
        val ofDigest = { d: Digest -> words(context, d, stays.hide).let { (title, body) -> ReminderCalendar.Event("digest ${d.at}", d.at + LATE_MS, title, body) } }
        val ofNotice = { n: Notice -> ReminderCalendar.Event("notice ${n.at} ${n.key}", n.at + LATE_MS, n.title, listOfNotNull(n.from, n.body.ifEmpty { null }).joinToString("\n")) }
        val coming = ahead.objects().flatMap { m -> Came(m).run { reminders.map { of(it, m.getLong("at")) } + listOfNotNull(digest?.let(ofDigest)) + notices.map(ofNotice) } }
        if (context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()) return coming
        return coming + stays.reminders.map { of(it, it.at) } + stays.digests.map(ofDigest) + stays.notices.map(ofNotice)
    }

    /** Opens the app on “接下来”. */
    private fun home(context: Context) = Intent(Intent.ACTION_VIEW, Uri.parse("nexttodo://home"), context, AppActivity::class.java)

    fun cardOn(context: Context) = prefs(context).getBoolean(CARD, false)

    fun setCard(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean(CARD, on).commit()
    }

    fun ongoingOn(context: Context) = prefs(context).getBoolean(ONGOING, false)

    fun setOngoing(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean(ONGOING, on).commit()
    }

    fun insistentOn(context: Context) = prefs(context).getBoolean(INSISTENT, false)

    fun alarmClockOn(context: Context) = prefs(context).getBoolean(ALARM_CLOCK, false)

    fun setAlarmClock(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean(ALARM_CLOCK, on).commit()
        told(context, event("passed"))
    }

    fun setInsistent(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean(INSISTENT, on).commit()
    }

    fun calendarOn(context: Context) = prefs(context).getBoolean(CALENDAR, false)

    fun setCalendar(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean(CALENDAR, on).commit()
        told(context, event("passed"))
    }

    /** Whether reminders go on the card: on, allowed, and not to disturb. Otherwise the banner does. */
    private fun card(context: Context) =
        cardOn(context) && Settings.canDrawOverlays(context) &&
            context.getSystemService(NotificationManager::class.java).currentInterruptionFilter == NotificationManager.INTERRUPTION_FILTER_ALL

    /** Why reminders don't go on the card, for the log. */
    private fun whyNoCard(context: Context) =
        if (!cardOn(context)) "off" else if (!Settings.canDrawOverlays(context)) "not allowed over other apps" else "not to disturb"

    /** Whether the user is at the phone: its screen on and unlocked. */
    private fun present(context: Context) =
        context.getSystemService(PowerManager::class.java).isInteractive && !context.getSystemService(KeyguardManager::class.java).isKeyguardLocked

    /** Whether to ask for notifications now: the first time there are reminders. */
    fun ask(context: Context): Boolean {
        if (prefs(context).getBoolean(ASKED, false)) return false
        prefs(context).edit().putBoolean(ASKED, true).commit()
        return true
    }

    /** The title and text of daily digest `d`, as `digestText` in apps/web/src/domain/reminders.ts says them; `hide`, without the
     * tasks' titles. */
    private fun words(context: Context, d: Digest, hide: Boolean): Pair<String, String> {
        val speaking = Language.speaking(context)
        return speaking.resources.getQuantityString(R.plurals.digest_title, d.titles.size, d.titles.size) to
            if (hide) "" else d.titles.joinToString(speaking.getString(R.string.list_separator))
    }

    /** Shows daily digest `d`, in place of the one before. Tapping it opens 接下来. */
    private fun post(context: Context, d: Digest, hide: Boolean) {
        val (title, body) = words(context, d, hide)
        val notification = Notification.Builder(context, Channels.DIGEST)
            .setSmallIcon(R.drawable.ic_stat_nexttodo)
            .setColor(Widget.palettes(context).light.primary.toArgb())
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(Notification.BigTextStyle().bigText(body))
            .setWhen(d.at)
            .setShowWhen(true)
            .setContentIntent(PendingIntent.getActivity(context, 0, home(context), PendingIntent.FLAG_IMMUTABLE))
            .setAutoCancel(true)
            .build()
        context.getSystemService(NotificationManager::class.java).notify(DIGEST_TAG, 0, notification)
    }

    /** The title and lines of the one those called `titles` are under on `channel`: how many they are, and each of them, none
     * with their content hidden. */
    private fun words(context: Context, channel: String, titles: List<String>): Pair<String, List<String>> {
        val name = if (channel == Channels.DUE || channel == Channels.DUE_QUIET) R.plurals.reminders_together else R.plurals.notices_together
        return Language.speaking(context).resources.getQuantityString(name, titles.size, titles.size) to if (stays(context).hide) emptyList() else titles
    }

    /** Puts those come due at once, all in `group` and called `titles`, under one notification, which alone sounds and has a
     * banner (docs/android/reminders.md#通知): on `channel`, theirs, the last of them due `at`. Tapping it opens 接下来. */
    private fun postTogether(context: Context, group: String, channel: String, titles: List<String>, at: Long, ongoing: Boolean, again: Boolean) {
        val (title, lines) = words(context, channel, titles)
        val notification = Notification.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_stat_nexttodo)
            .setColor(Widget.palettes(context).light.primary.toArgb())
            .setContentTitle(title)
            .setContentText(lines.joinToString(Language.speaking(context).getString(R.string.list_separator)))
            .setStyle(Notification.InboxStyle().also { for (line in lines) it.addLine(line) })
            .setCategory(Notification.CATEGORY_REMINDER)
            .setWhen(at)
            .setShowWhen(true)
            .setContentIntent(PendingIntent.getActivity(context, 0, home(context), PendingIntent.FLAG_IMMUTABLE))
            .setAutoCancel(true)
            .setOngoing(ongoing)
            .setOnlyAlertOnce(again)
            .setGroup(group)
            .setGroupSummary(true)
            .setGroupAlertBehavior(Notification.GROUP_ALERT_SUMMARY)
            .build()
        if (channel == Channels.DUE && !again && insistentOn(context)) notification.flags = notification.flags or Notification.FLAG_INSISTENT
        context.getSystemService(NotificationManager::class.java).notify(group, 0, notification)
    }

    /** One of several in `group`, silent under theirs, which is to say those left once this is swiped away. */
    private fun Notification.Builder.under(context: Context, group: String) = setGroup(group).setGroupAlertBehavior(Notification.GROUP_ALERT_SUMMARY)
        .setDeleteIntent(PendingIntent.getBroadcast(context, 0, Intent(context, ReminderReceiver::class.java).setAction(ReminderReceiver.SWIPED), PendingIntent.FLAG_IMMUTABLE))

    /** Shows `r`; `quiet` while the card shows it, without a banner; `again`, shown already and only
     * brought up to date, without a sound; in `group`, under one with those come due at once, which sounds for them. Its tag is the task's id: numbers are each owner's, and those
     * in shared folders may be the same as the user's own. So a task's next reminder takes the place of
     * the one shown before, and sounds. */
    private fun post(context: Context, r: Reminder, quiet: Boolean, again: Boolean, ongoing: Boolean, group: String?) {
        val uri = Uri.parse("nexttodo://task/${r.task}")
        val open = PendingIntent.getActivity(context, 0, Intent(Intent.ACTION_VIEW, uri, context, AppActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val builder = Notification.Builder(context, if (quiet) Channels.DUE_QUIET else Channels.DUE)
            .setSmallIcon(R.drawable.ic_stat_nexttodo)
            .setColor(Widget.palettes(context).light.primary.toArgb())
            .setContentTitle(r.title)
            .setContentText(r.body)
            .setStyle(Notification.BigTextStyle().bigText(r.text))
            .setCategory(Notification.CATEGORY_REMINDER)
            .setWhen(r.at)
            .setShowWhen(true)
            .setContentIntent(open)
            .setAutoCancel(true)
            .setOngoing(ongoing)
            .setOnlyAlertOnce(again)
        group?.let { builder.under(context, it) }
        val ready = r.ready(LocalDateTime.now())
        val speaking = Language.speaking(context)
        builder.addExtras(Bundle().apply { putString(TASK, r.task); putLong(AT, r.at); putString(OCCURRENCE, r.occurrence?.json()?.toString()); putBoolean(READY, ready); putString(LANGUAGE, Language.of(context)) })
        if (ready) {
            val done = Intent(context, ReminderReceiver::class.java).setAction(ReminderReceiver.DONE).setData(uri)
                .putExtra(ReminderReceiver.TITLE, r.title).putExtra(ReminderReceiver.OCCURRENCE, r.occurrence?.json()?.toString())
            builder.addAction(Notification.Action.Builder(null, speaking.getString(R.string.complete), PendingIntent.getBroadcast(context, 0, done, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).build())
        }
        val snooze = Intent(context, SnoozeActivity::class.java).setData(uri)
        builder.addAction(Notification.Action.Builder(null, speaking.getString(R.string.snooze), PendingIntent.getActivity(context, 0, snooze, PendingIntent.FLAG_IMMUTABLE)).build())
        val notification = builder.build()
        // Sounding over and over till the notification is opened, tapped, cleared or handled; not while the
        // card, on the screen in use, shows it.
        // Only as it comes: shown again as it is now, it stays silent.
        if (!quiet && !again && group == null && insistentOn(context)) notification.flags = notification.flags or Notification.FLAG_INSISTENT
        context.getSystemService(NotificationManager::class.java).notify(r.task, 0, notification)
    }

    /** Shows plugin notification `n`, in place of one shown before; `quiet` while the card shows it, without a banner;
     * `again`, shown already and only brought up to date, without a sound; in `group`, as a reminder. */
    private fun post(context: Context, n: Notice, quiet: Boolean, again: Boolean, group: String?) {
        // The intents differ by their address, so one request code does for all. Opened from a button, the page takes the
        // notification off the list it hands over, which takes it away here.
        val opening = { url: String -> PendingIntent.getActivity(context, 0, Intent(Intent.ACTION_VIEW, Uri.parse(url), context, AppActivity::class.java), PendingIntent.FLAG_IMMUTABLE) }
        val builder = Notification.Builder(context, if (quiet) Channels.PLUGINS_QUIET else Channels.PLUGINS)
            .setSmallIcon(R.drawable.ic_stat_nexttodo)
            .setColor(Widget.palettes(context).light.primary.toArgb())
            .setContentTitle(n.title)
            .setContentText(n.body)
            .setStyle(Notification.BigTextStyle().bigText(n.body))
            .setSubText(n.from)
            .setWhen(n.at)
            .setShowWhen(true)
            .setContentIntent(opening(n.open))
            .setAutoCancel(true)
            .setOnlyAlertOnce(again)
            .addExtras(Bundle().apply { putString(NOTICE, n.key); putLong(AT, n.at); putString(OPEN, n.open); putString(ACTIONS, n.actions?.toString()) })
        group?.let { builder.under(context, it) }
        n.actions?.let { actions ->
            for (i in 0 until actions.length()) {
                val a = actions.getJSONObject(i)
                builder.addAction(Notification.Action.Builder(null, a.getString("title"), opening(a.getString("open"))).build())
            }
        }
        context.getSystemService(NotificationManager::class.java).notify(tag(n), 0, builder.build())
    }
}
