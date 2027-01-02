package cn.juniexd.nexttodo.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProviderInfo
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import android.os.Build
import android.widget.Toast
import androidx.collection.intSetOf
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import cn.juniexd.nexttodo.HttpError
import cn.juniexd.nexttodo.Language
import cn.juniexd.nexttodo.Local
import cn.juniexd.nexttodo.Occurrence
import cn.juniexd.nexttodo.Palettes
import cn.juniexd.nexttodo.R
import cn.juniexd.nexttodo.RunLog
import cn.juniexd.nexttodo.Server
import cn.juniexd.nexttodo.hhmm
import cn.juniexd.nexttodo.reminders.Reminders
import cn.juniexd.nexttodo.says
import java.io.IOException
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.getAndUpdate
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** What a widget lists, which its fetches ask for (docs/android/widgets.md#小组件的设置): the paths of
 * the folders and the tags, and of those taken out, as the `next` tool takes them, each a JSON array, none
 * for all or for none taken out; whether only those `direct`ly in the folders, and only the `starred`; and for a
 * “接下来” widget, by when they are to be made, `within` so many days or as the tool's `due` has it, none for any time, with
 * the `undated` too; or in place of them all the `page` it shows. */
data class Filter(
    val folders: String?,
    val exceptFolders: String?,
    val tags: String?,
    val exceptTags: String?,
    val within: Int? = null,
    val due: String? = null,
    val undated: Boolean = false,
    val direct: Boolean = false,
    val starred: Boolean = false,
    val page: Page? = null,
) {
    /** `args` asking for what it lets through. */
    fun on(args: JSONObject): JSONObject = args.apply {
        page?.let { if (it.plugin == null) put("filter", it.name).put("waiting", true) else put("card", JSONObject().put("plugin", it.plugin).put("name", it.id)) }
        folders?.let { put("folders", JSONArray(it)) }
        exceptFolders?.let { put("except_folders", JSONArray(it)) }
        tags?.let { put("tags", JSONArray(it)) }
        exceptTags?.let { put("except_tags", JSONArray(it)) }
        within?.let { put("within", it) }
        // Only when set: servers before them turn down arguments they don't know.
        due?.let { put("due", it) }
        if (undated) put("undated", true)
        if (direct) put("direct", true)
        if (starred) put("starred", true)
    }

    fun write(edit: SharedPreferences.Editor): SharedPreferences.Editor =
        edit.putString(FOLDERS, folders).putString(EXCEPT_FOLDERS, exceptFolders).putString(TAGS, tags).putString(EXCEPT_TAGS, exceptTags)
            .apply { if (within == null) remove(WITHIN) else putInt(WITHIN, within) }
            .putString(DUE, due).putBoolean(UNDATED, undated).putBoolean(DIRECT, direct).putBoolean(STARRED, starred).putString(PAGE, page?.json()?.toString())

    /** The name of the page it shows, or of its one folder but the root, by no tags nor the star: the widget's title then, unless it has a name (`Widget.title`). */
    val name: String? get() = page?.name
        ?: folders?.let(::JSONArray)?.takeIf { tags == null && exceptTags == null && !starred && it.length() == 1 }?.getString(0)?.substringAfterLast('/')?.ifEmpty { null }

    /** Whether it lists those of some days only, which come and go with the day, as a page may. */
    val daily: Boolean get() = within != null || due == "tomorrow" || page != null

    /** What a “接下来” widget says with nothing to list. */
    val nothing: Int get() = when {
        page != null -> if (page.name != null) R.string.nothing_picked else if (page.plugin == null) R.string.page_gone else R.string.card_gone
        undated -> R.string.nothing_picked
        due == "tomorrow" -> R.string.nothing_due_tomorrow
        due == "none" -> R.string.nothing_undated
        within == null -> R.string.nothing_ready
        within == 0 -> R.string.nothing_due_today
        within == 7 -> R.string.nothing_due_in_week
        else -> R.string.nothing_picked
    }

    companion object {
        const val FOLDERS = "folders"
        const val EXCEPT_FOLDERS = "exceptFolders"
        const val TAGS = "tags"
        const val EXCEPT_TAGS = "exceptTags"
        const val WITHIN = "within"
        const val DUE = "due"
        const val UNDATED = "undated"
        const val DIRECT = "direct"
        const val STARRED = "starred"
        const val PAGE = "page"
        val ALL = Filter(null, null, null, null)
        fun read(prefs: SharedPreferences) = Filter(
            prefs.getString(FOLDERS, null),
            prefs.getString(EXCEPT_FOLDERS, null),
            prefs.getString(TAGS, null),
            prefs.getString(EXCEPT_TAGS, null),
            prefs.takeIf { it.contains(WITHIN) }?.getInt(WITHIN, 0),
            prefs.getString(DUE, null),
            prefs.getBoolean(UNDATED, false),
            prefs.getBoolean(DIRECT, false),
            prefs.getBoolean(STARRED, false),
            prefs.getString(PAGE, null)?.let { Page.of(JSONObject(it)) },
        )

        /** As the app hands it over (`widgetAsks` in apps/web/src/mobile/widget-data.ts). */
        fun of(o: JSONObject) = Filter(
            o.optJSONArray("folders")?.toString(),
            o.optJSONArray("except_folders")?.toString(),
            o.optJSONArray("tags")?.toString(),
            o.optJSONArray("except_tags")?.toString(),
            o.takeIf { it.has("within") }?.getInt("within"),
            o.optString("due").ifEmpty { null },
            o.optBoolean("undated"),
            o.optBoolean("direct"),
            o.optBoolean("starred"),
            o.optJSONObject("page")?.let(Page::of),
        )
    }
}

/** The page a “接下来” widget shows (docs/android/widgets.md#显示内容), a filter's, or the tasks of the card of a `plugin` called `id`: by its
 * `name`, none once it is gone, with whether what is added from the widget can show there. A card the widget itself found gone, which
 * the plugin may put back up before the app is next open, `was` called so. */
data class Page(val id: String, val name: String?, val adds: Boolean, val plugin: String? = null, val was: String? = null) {
    fun json(): JSONObject = JSONObject().put("id", id).putOpt("name", name).put("adds", adds).putOpt("plugin", plugin).putOpt("was", was)

    /** Whether it is `other`, whatever that is called by now. */
    fun same(other: Page?) = other?.id == id && other.plugin == plugin

    /** What the widget opens: it, or where to pick another for the widget `id`. */
    fun opens(widget: Int) = when {
        name == null -> "nexttodo://page/settings/widget?widget=$widget"
        plugin != null -> "nexttodo://plugin/$plugin"
        else -> "nexttodo://page/filters/$id"
    }

    /** What `row` of its card opens: a page of the plugin's on it, or the plugin. */
    fun opens(row: Task) = "nexttodo://plugin/$plugin" + row.card!!.page?.let { "?page=${Uri.encode(it)}&item=${Uri.encode(row.id)}" }.orEmpty()

    companion object {
        fun of(o: JSONObject) = Page(o.getString("id"), o.optString("name").ifEmpty { null }, o.optBoolean("adds"), o.optString("plugin").ifEmpty { null }, o.optString("was").ifEmpty { null })
    }
}

/** Row `id` of `plugin`'s card `card`. */
data class CardRow(val plugin: String, val card: String, val id: String) {
    fun of(page: Page?) = page?.plugin == plugin && page.id == card
}

/** Which tasks' due dates are written as the days left: `all`, or those with one of `tags` (docs/ui.md#事项行). */
data class Countdown(val all: Boolean, val tags: Set<String>)

/** What a widget of a list shows: what it says of it, `json`, or that the app is signed out. With the look the user chose; its `title` as `Widget.title`
 * has it; what it can be switched to; what a calendar is turned to, with the day picked in it, or today; whether a “月历” one writes what is on each day, rather
 * than a dot each and one day's below; what it lists; and what a tap beside the tasks `opens`: the app, on the page it shows. */
data class Shown(
    val kind: Kind,
    val signedIn: Boolean,
    val json: String,
    val look: Look,
    val palettes: Palettes,
    val speaking: Context,
    val title: String?,
    val switch: Switch,
    val turned: Turned,
    val today: LocalDate,
    val titled: Boolean,
    val filter: Filter,
    val opens: String,
) {
    val day: LocalDate
        get() = turned.picked ?: if (kind != Kind.MONTH || turned.by == 0) today.plusWeeks(turned.by.toLong()) else today.withDayOfMonth(1).plusMonths(turned.by.toLong())

    /** Read once, off the main thread (`Widget.changes`), which draws it. */
    val said by lazy { Said.from(kind, JSONObject(json), day) }

    /** All it draws but the look, to tell whether that is another; and until when it says so, nothing for good. */
    val drawn get() = listOf(signedIn, title, switch, turned, filter, json.takeIf { signedIn }).joinToString("\n")
    val until: String get() = if (signedIn) JSONObject(json).optString("until") else ""
}

/** How the launcher's list of widgets shows one laid out for its size: as it starts, 4×2 to 4×4. Drawn
 * at its least, it would leave out what it leaves out there, the month's titles say. */
internal fun previewAt(width: Dp, height: Dp) = SizeMode.Responsive(setOf(DpSize(width, height)))

/** The widgets' look, and the lists of those that have one, each kept in the widget's own preferences: written by the app, or fetched
 * from the server. */
object Widget {
    /** How all the widgets look. */
    fun prefs(context: Context) = context.getSharedPreferences("widget", Context.MODE_PRIVATE)

    /** A widget's own: what it lists, as the app picked it (`CHOSEN`) and as its fetches ask for it
     * (`Filter`), and its list. Deleted with the widget. */
    fun of(context: Context, id: Int): SharedPreferences = context.getSharedPreferences("widget-$id", Context.MODE_PRIVATE)

    /** The filter the app picked for the widget, as JSON, which it hands the lists of; none for all. */
    private const val CHOSEN = "chosen"

    fun chosen(prefs: SharedPreferences): String? = prefs.getString(CHOSEN, null)

    /** Kept by a widget on the home screen as the version with one list for all of them was left: it is
     * to list what “接下来” did, as the app picks it (`split`). */
    private const val INHERITS = "inherits"

    fun inherits(prefs: SharedPreferences) = prefs.getBoolean(INHERITS, false)

    /** The name the app gave the widget, none for its kind's (docs/android/widgets.md#小组件的设置). */
    private const val NAME = "name"

    fun name(prefs: SharedPreferences): String? = prefs.getString(NAME, null)

    /** The widget's title: the folder it is switched to, its name, or else that of the page it shows or the one folder it lists
     * (`Filter.name`); none for its kind's. */
    fun title(prefs: SharedPreferences): String? = Switch.read(prefs).shows?.title ?: name(prefs) ?: Filter.read(prefs).name

    /** What the calendar's widgets show or not, as their settings have it, all of it by default: a “月历” one titles, and with them
     * what has ended; and all of them the later times of repeating tasks (docs/android/widgets.md#小组件的设置). */
    const val TITLED = "titled"
    const val ENDED = "ended"
    const val LATER = "later"

    fun shows(prefs: SharedPreferences, part: String) = prefs.getBoolean(part, true)

    /** The widget's list, as JSON: the data of the `next` tool, or of the `agenda` tool, which the app hands over in the same shape. */
    private const val LIST = "list"

    /** A list is as of a change on the server, by its sequence number, kept with it: one as of an
     * earlier change than the list kept is not written. The app's copy can be behind the server's,
     * just started or back from being frozen in the background, and its list older than the one the
     * widget fetched. A list as of no change, the empty one of signing out, replaces any, and any
     * replaces it. */
    private const val SEQ = "seq"

    /** The kinds of widgets with a list: of what can be done now, and of what is due each day. */
    val LISTS = Kind.entries - Kind.CARD
    val CALENDARS = LISTS - Kind.NEXT

    /** An empty one. */
    private fun none(kind: Kind) = if (kind == Kind.NEXT) """{"tasks":[]}""" else """{"overdue":[],"days":[]}"""

    /** A list as it is kept, with what was `done` here that it still has. */
    private class Kept(val list: String, val seq: Long?, val done: JSONObject)

    private fun kept(prefs: SharedPreferences, kind: Kind) = Kept(prefs.getString(LIST, null) ?: old(prefs) ?: none(kind), if (prefs.contains(SEQ)) prefs.getLong(SEQ, 0) else null, Done.of(prefs))

    /** The list as 1.10 and before kept it, till another comes: the tasks, with how many more there were apart, or the agenda. */
    private const val OLD_TASKS = "tasks"
    private const val OLD_MORE = "more"
    private const val OLD_AGENDA = "agenda"

    private fun old(prefs: SharedPreferences) = prefs.getString(OLD_TASKS, null)?.let(::JSONArray)?.let { JSONObject().put("tasks", it).put("total", it.length() + prefs.getInt(OLD_MORE, 0)).toString() } ?: prefs.getString(OLD_AGENDA, null)

    /** The change the start's alarm was set as of (`startAt`), in the widgets' own preferences: as the
     * lists, one as of an earlier change doesn't set it. */
    private const val START_SEQ = "start_seq"

    /** The most the server gives. */
    private const val SERVER_MOST = 500

    /** What the widget drew last but its look (`Shown.drawn`), and until when it says so: as something falls due, at midnight, or as the next
     * hour begins; nothing, where it says nothing of the time. */
    private const val DRAWN = "drawn"
    private const val UNTIL = "until"

    /** The palettes the app last handed over, as JSON. */
    private const val PALETTES = "palettes"

    /** The plugins whose badges and marks the widgets draw, as the app last handed them over, a JSON array: those on
     * the device that have some. */
    private const val PLUGINS = "plugins"

    /** Whether every task's due date is written as the days left, as the app last said. */
    private const val COUNTDOWN = "countdown"

    /** The tags whose tasks' due dates are written as the days left, as the app last said. */
    private const val COUNTDOWN_TAGS = "countdownTags"

    /** How the widgets look (docs/android/widgets.md#小组件的设置). */
    fun look(context: Context) = Look.read(prefs(context))

    fun plugins(context: Context): String? = prefs(context).getString(PLUGINS, null)

    /** Keeps `plugins` for session `token`, not once it has ended (`ended`): the next would fetch with them. */
    suspend fun setPlugins(context: Context, plugins: String, token: String) = writing.withLock {
        if (Server.token(context) == token) prefs(context).edit().putString(PLUGINS, plugins).apply()
    }

    suspend fun setLook(context: Context, look: Look) {
        restyle(context, "look") {
            // Of other days, what a calendar was turned to is no more.
            if (Look.read(it).week != look.week) for (id in CALENDARS.flatMap { kind -> ids(context, kind) }) Turned.forget(of(context, id).edit()).apply()
            look.write(it.edit()).apply()
            true
        }
        // Without its title, none could be switched back.
        if (!look.title) for (id in LISTS.flatMap { ids(context, it) }) if (Switch.read(of(context, id)).let { it.picking || it.shows != null }) turn(context, id, null)
    }

    /** The palettes of the app's theme colour, with its folders' colours: as it last handed them over, or emerald. */
    fun palettes(context: Context): Palettes = prefs(context).getString(PALETTES, null)?.let { Palettes.from(JSONObject(it)) } ?: Palettes.EMERALD

    /** Keeps `palettes`, as `Palettes.from` reads them, and draws the widgets again in them should they
     * have changed. */
    suspend fun setPalettes(context: Context, palettes: String) {
        // Read here, not to fail as the widgets are drawn.
        Palettes.from(JSONObject(palettes))
        restyle(context, "colours") { prefs -> (prefs.getString(PALETTES, null) != palettes).also { if (it) prefs.edit().putString(PALETTES, palettes).apply() } }
    }

    /** Which tasks' due dates the widgets write as the days left: as the look's `due` says, by default as the
     * app's “倒数日” does (docs/ui.md#事项行). */
    private fun countdown(context: Context, look: Look) = when (look.due) {
        "date" -> Countdown(false, emptySet())
        "countdown" -> Countdown(true, emptySet())
        else -> countdown(prefs(context))
    }

    private fun countdown(prefs: SharedPreferences) = Countdown(prefs.getBoolean(COUNTDOWN, false), prefs.getStringSet(COUNTDOWN_TAGS, null).orEmpty())

    /** Keeps `countdown` as the app's, and draws the widgets again should it have changed. */
    suspend fun setCountdown(context: Context, countdown: Countdown) = restyle(context, "days left") { prefs ->
        (countdown(prefs) != countdown).also { if (it) prefs.edit().putBoolean(COUNTDOWN, countdown.all).putStringSet(COUNTDOWN_TAGS, countdown.tags).apply() }
    }

    /** Keeps `language` as `Language`'s, and draws the widgets again should it have changed. */
    suspend fun setLanguage(context: Context, language: String) = restyle(context, "language") { Language.set(context, language) }

    /** Draws again what goes by the clock, which was changed or goes by another time zone. */
    suspend fun clockChanged(context: Context) {
        redrawn(context, "the clock")
        // What has started is told by the clock here too, and the start's alarm was set by it.
        if (showsReady(context)) started(context)
    }

    /** Runs `change` on the preferences in turn, and should it say so draws all the widgets again, and
     * their previews. */
    private suspend fun restyle(context: Context, what: String, change: (SharedPreferences) -> Boolean) {
        if (!writing.withLock { change(prefs(context)).also { if (it) write(context, LISTS) {} } }) return
        RunLog.say("all widgets drawn: another $what")
        redraw(context, *Kind.entries.toTypedArray())
        setPreviews(context)
    }

    private val previews = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val previewing = Mutex()

    /** Has the launcher's list of widgets show each with example tasks in the look chosen now
     * (`Sample`), on Android 15 and later; before, it shows the app's icon. Apart from what asks for
     * it, and one at a time, so that the latest look is the one shown. The system takes only a few a
     * while, leaving the one set before: the next try sets them again. */
    fun setPreviews(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return
        val app = context.applicationContext
        previews.launch {
            afterPageStart()
            previewing.withLock {
                val manager = GlanceAppWidgetManager(app)
                for (kind in Kind.entries) {
                    manager.setWidgetPreviews(kind.receiver.kotlin, intSetOf(AppWidgetProviderInfo.WIDGET_CATEGORY_HOME_SCREEN))
                }
            }
        }
    }

    /** The widgets of `kind` on the home screen, in the order they were put there. */
    fun ids(context: Context, kind: Kind) = AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, kind.receiver)).sorted()

    /** Changes to the widgets' preferences go one at a time, each checking, the session
     * too, on what the one before left. */
    internal val writing = Mutex()

    /** Runs `change`, `why` for the log, on the preferences of each widget of `kinds` in turn, and draws those again that say something else
     * now: not each time the app hands its lists over, as it starts, for Glance draws on the main thread and would hold back the app's first
     * frame. */
    private suspend fun update(context: Context, why: String, kinds: List<Kind>, change: (SharedPreferences) -> Unit) {
        val draw = writing.withLock { write(context, kinds, change) }
        if (draw.isEmpty()) return
        RunLog.say("widgets drawn, $why: ${draw.joinToString { it.name.lowercase() }}")
        redraw(context, *draw.toTypedArray())
    }

    /** `update`'s writing, holding `writing`: the kinds to draw again. */
    private fun write(context: Context, kinds: List<Kind>, change: (SharedPreferences) -> Unit): List<Kind> {
        val draw = kinds.filter { kind ->
            ids(context, kind).map { id ->
                val prefs = of(context, id)
                change(prefs)
                val shown = shown(context, kind, id)
                (shown.drawn != prefs.getString(DRAWN, null)).also { if (it) prefs.edit().putString(DRAWN, shown.drawn).putString(UNTIL, shown.until).apply() }
            }.any { it }
        }
        redrawAt(context, LISTS.flatMap { ids(context, it) }.mapNotNull { of(context, it).getString(UNTIL, null)?.ifEmpty { null }?.let(LocalDateTime::parse) }.minOrNull())
        return draw
    }

    /** Draws those again that say something else by now. */
    suspend fun redrawn(context: Context, why: String) = update(context, why, LISTS) {}

    /** Has them draw again at `at`, when what one says of the time comes to be otherwise, offline too, which the refreshes are not; not
     * waking the phone for it, none seeing them meanwhile. */
    private fun redrawAt(context: Context, at: LocalDateTime?) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val alarm = PendingIntent.getBroadcast(context, 0, Intent(context, AgendaWidgetReceiver::class.java).setAction(WidgetReceiver.REDRAW), PendingIntent.FLAG_IMMUTABLE)
        if (at == null) {
            alarms.cancel(alarm)
            return
        }
        // As deadlines are told by the clock here.
        val millis = firstReads(at)
        when {
            Reminders.exact(context) -> alarms.setExact(AlarmManager.RTC, millis, alarm)
            else -> alarms.setWindow(AlarmManager.RTC, millis, WINDOW_MS, alarm)
        }
    }

    /** How late the alarm may come without the permission for exact ones: the least the system allows. */
    const val WINDOW_MS = 10 * 60_000L

    /** Keeps `list` as of the change `seq`, unless the list kept is as of a later one; whether it did. */
    private fun keep(prefs: SharedPreferences, list: String, seq: Long?): Boolean {
        if (seq != null && prefs.contains(SEQ) && seq < prefs.getLong(SEQ, 0)) return false
        val edit = prefs.edit().putString(LIST, list).remove(OLD_TASKS).remove(OLD_MORE).remove(OLD_AGENDA)
        if (seq == null) edit.remove(SEQ) else edit.putLong(SEQ, seq)
        Done.keep(prefs, edit, seq)
        edit.apply()
        return true
    }

    /** Gives the widget `id` the name `name`, none for its kind's, its title on the home screen. */
    suspend fun rename(context: Context, id: Int, name: String?) = update(context, "renamed", id) { edit -> edit.apply { if (name == null) remove(NAME) else putString(NAME, name) } }

    suspend fun setShows(context: Context, id: Int, parts: Map<String, Boolean>) = update(context, "showing otherwise", id) { edit -> edit.apply { parts.forEach(::putBoolean) } }

    /** Has the widget `id` list what `chosen` lets through, its fetches asking for `filter`: the list it
     * has is of what it listed before, and the next replaces it, the app's or the one fetched at once. A plugin's rows go
     * at once, being nothing without their card. */
    suspend fun choose(context: Context, id: Int, chosen: String?, filter: Filter) {
        val card = Filter.read(of(context, id)).page?.takeIf { it.plugin != null }
        val rows = card != null && !card.same(filter.page)
        update(context, "another filter", id) {
            Switch.forget(filter.write(it.putString(CHOSEN, chosen).remove(SEQ).remove(INHERITS))).apply { if (rows) remove(LIST) }
        }
        started(context)
    }

    /** Lists the folders the widget `id` can be switched to in place of what it shows, `picking`, or puts them away. */
    suspend fun pick(context: Context, id: Int, picking: Boolean) {
        update(context, "folders listed", id) { Switch.pick(it, picking) }
        if (picking) PutAwayWorker.enqueue(context, id)
    }

    /** Switches the widget `id` to the folder `to`, none for all it lists. */
    suspend fun turn(context: Context, id: Int, to: String?) {
        update(context, "folder switched", id) { Switch.turn(it, to) }
        // Only the first were fetched, of any folder (`refresh`): the rest of this one's now.
        val list = of(context, id).getString(LIST, null)?.let(::JSONObject) ?: return
        if (to != null && list.optInt("total") > (list.optJSONArray("tasks")?.length() ?: 0)) started(context)
    }

    /** Turns the calendar `id` to what `to` gives for what it is turned to. */
    internal suspend fun turn(context: Context, id: Int, to: (LocalDate, Turned) -> Turned) {
        val (own, look) = of(context, id) to look(context)
        val today = LocalDate.now()
        update(context, "turned", id) { Turned.write(it, today, to(today, Turned.read(own, today, look))) }
    }

    /** `update` of the widget `id` alone. */
    private suspend fun update(context: Context, why: String, id: Int, change: (SharedPreferences.Editor) -> SharedPreferences.Editor) {
        writing.withLock { change(of(context, id).edit()).apply() }
        update(context, why, LISTS.filter { id in ids(context, it) }) {}
    }

    /** Shows `list`, the app's of what `chosen` lets through, as JSON in the shape of the `next` tool's data, or the `agenda` tool's, as of
     * the change `seq` its copy has, in each widget of `kinds` listing that, which asks for
     * `filter` from then on, the paths of its folders as they are now, and can be switched to what `switch` has (`Switch`). The app's lists come in the order
     * of its sign-ins and sign-outs. None once session `token`,
     * the app's as it handed them over, has ended (`ended`). Whether any took it. */
    suspend fun show(context: Context, kinds: List<Kind>, chosen: String?, filter: Filter, list: String, switch: String?, seq: Long, token: String): Boolean {
        var taken = false
        update(context, "the app's list", kinds) { prefs ->
            // A list older than the one kept is not taken, nor what that was asked by.
            if (Server.token(context) == token && chosen(prefs) == chosen && keep(prefs, list, seq)) {
                Switch.write(filter.write(prefs.edit()), switch).apply()
                // As their plugin has them now.
                turning.update { rows -> rows.filterNot { it.of(filter.page) }.toSet() }
                taken = true
            }
        }
        return taken
    }

    /** A task ticked off and being completed in the session `token`, at its time `occurrence` should it repeat; with the `lists` of the widgets
     * by their ids as they were, which they show meanwhile, for it to stay where it is whatever comes. `done`, it is gone from them, while
     * others are being completed still. */
    private data class Ticked(val occurrence: Occurrence?, val lists: Map<Int, Kept>, val token: String, val done: Boolean = false)

    /** The tasks being completed, in the order they were ticked off: each in its own session only. Kept in memory, as the completing is: should
     * the app be stopped, both end. */
    private val ticked = MutableStateFlow<Map<String, Ticked>>(emptyMap())

    /** The rows of plugins' cards tapped that their plugins have not turned yet. */
    private val turning = MutableStateFlow<Set<CardRow>>(emptySet())

    /** Shows `row` turned in the lists, or as its card has it. */
    suspend fun turning(context: Context, row: CardRow, on: Boolean) {
        val was = turning.getAndUpdate { if (on) it + row else it - row }
        if ((row in was) != on) update(context, if (on) "row tapped" else "row let go", listOf(Kind.NEXT)) {}
    }

    /** The plugins whose cards “接下来” widgets list. */
    fun cardsListed(context: Context) = ids(context, Kind.NEXT).mapNotNull { Filter.read(of(context, it)).page?.plugin }

    /** Whether the app's page is starting: from its activity's start till the page has shown, or the activity
     * is left. The widgets draw after it (`afterPageStart`): their sessions compose on the main thread, which
     * the page needs as it starts; and as the app starts after being stopped, the system has every widget
     * updated just then. */
    private val pageStarting = MutableStateFlow(false)

    fun pageStarting(starting: Boolean) {
        pageStarting.value = starting
    }

    private suspend fun afterPageStart() {
        pageStarting.first { !it }
    }

    /** What the widget `id` shows first, as `read` gives it: once the app's page has started, and off the main thread. */
    suspend fun <T> firstShown(context: Context, id: Int, read: () -> T): Drawing<T> {
        afterPageStart()
        return withContext(Dispatchers.Default) { drawing(context, id, read) }
    }

    /** Which drawing is owed is read first: what a drawing asked for since then is for may not be read. */
    private fun <T> drawing(context: Context, id: Int, read: () -> T): Drawing<T> = Owed.of(context, id).let { Drawing(read(), it) }

    /** What the widget `id` of `kind` shows `now`: what the core says of its list, by the clock here; or of an `example`, signed in or not. */
    fun shown(context: Context, kind: Kind, id: Int, example: String? = null, now: LocalDateTime = LocalDateTime.now()): Shown {
        val (prefs, look, token) = Triple(of(context, id), look(context), Server.token(context))
        val turned = Turned.read(prefs, now.toLocalDate(), look)
        val titled = kind == Kind.MONTH && shows(prefs, TITLED)
        // With titles, one being completed is not kept among those due: it may have come as ended meanwhile.
        val ticking = if (titled) emptyMap() else ticked.value.filterValues { it.token == token }
        val kept = example?.let { Kept(it, null, JSONObject()) } ?: ticking.values.firstNotNullOfOrNull { it.lists[id] } ?: kept(prefs, kind)
        // As of when it was ticked off too: a newer list, not shown yet, has let go of what it is as of.
        val done = Done.of(prefs).apply { for (key in kept.done.keys()) if (!has(key)) put(key, kept.done.get(key)) }
        val (gone, going) = ticking.entries.partition { it.value.done }
        val filter = Filter.read(prefs)
        val switch = Switch.read(prefs)
        val countdown = countdown(context, look)
        val shown = Shown(
            kind, example != null || token != null, "", look, palettes(context), Language.widgetsSpeaking(context), title(prefs), switch, turned, now.toLocalDate(), titled, filter, filter.page?.opens(id) ?: if (kind == Kind.NEXT) "nexttodo://home" else "nexttodo://calendar",
        )
        val lists = { picked: Boolean -> JSONArray(listOfNotNull("${shown.day}".takeIf { picked })) }
        val whole = look.week == "week"
        val ask = JSONObject()
            .put(
                "show",
                when (kind) {
                    Kind.NEXT, Kind.AGENDA -> kind.name.lowercase()
                    Kind.WEEK -> JSONObject().put("days", JSONObject().put("whole", whole).put("by", turned.by).put("days", 7).put("lists", lists(true)))
                    Kind.TIMELINE -> JSONObject().put("hours", JSONObject().put("whole", whole).put("by", turned.by))
                    Kind.MONTH -> JSONObject().put("month", JSONObject().put("by", turned.by).put("lists", lists(!titled)))
                    Kind.CARD -> error("a card has no list")
                },
            )
            .put("today", "${now.toLocalDate()}")
            .put("time", now.toLocalTime().hhmm())
            .put("language", Language.of(context))
            .put("countdown", JSONObject().put("all", countdown.all).put("tags", JSONArray(countdown.tags)))
            .putOpt("within", switch.shows?.let { JSONObject().put("path", it.path).put("direct", filter.direct) })
            .putOpt("seq", kept.seq)
            .put("done", done.apply { for ((task, t) in gone) put(Done.key(task, t.occurrence), JSONObject.NULL) })
            .put("ticked", JSONArray(going.map { (task, t) -> JSONObject().put("task", task).putOpt("occurrence", t.occurrence?.json()) } + turning.value.filter { it.of(filter.page) }.map { JSONObject().put("task", it.id) }))
            .put("most", MOST_LISTED)
            .put("no_later", !shows(prefs, LATER))
            .put("no_ended", titled && !shows(prefs, ENDED))
        return shown.copy(json = says(context, ask.toString(), kept.list, Agenda.written(context)))
    }

    /** Hides a task done in session `token` from the lists, as `Done.hide` says, its later times staying, unless signed in again
     * since. */
    suspend fun hide(context: Context, task: String, occurrence: Occurrence?, token: String, seq: Long?) = update(context, "done here", LISTS) { prefs ->
        if (Server.token(context) == token) Done.hide(prefs, task, occurrence, seq, prefs.getLong(SEQ, 0).takeIf { prefs.contains(SEQ) })
    }

    /** Shows a task again whose completion, of its time `occurrence`, the server turned down. */
    suspend fun unhide(context: Context, task: String, occurrence: Occurrence?) = update(context, "not done after all", LISTS) { Done.unhide(it, task, occurrence) }

    /** What the widget `id` of `kind` shows, each time its list, what is written with the days, the look, the sign-in or the language changes, or a task is
     * ticked off: an empty list stays empty when the app signs in or out. */
    fun changes(context: Context, kind: Kind, id: Int): Flow<Drawing<Shown>> =
        reread(context, id, listOf(of(context, id), prefs(context), Agenda.prefs(context), Server.prefs(context), Language.prefs(context)), ticked) { shown(context, kind, id).also { it.said } }

    /** What `read` gives for the widget `id` at once, as it may have changed since read for the first composition, and again each
     * time one of `watched` changes, `also` comes or a drawing is asked for; read on a background thread, what changes meanwhile read
     * once. The preferences tell their listeners on the main thread, which the widgets compose on: reading
     * there, as all the widgets update while the app starts, holds the app up. */
    fun <T> reread(context: Context, id: Int, watched: List<SharedPreferences>, also: Flow<*> = emptyFlow<Unit>(), read: () -> T): Flow<Drawing<T>> = callbackFlow {
        val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> trySend(Unit) }
        watched.forEach { it.registerOnSharedPreferenceChangeListener(listener) }
        trySend(Unit)
        launch { merge(also, Owed.asked).collect { trySend(Unit) } }
        awaitClose { watched.forEach { it.unregisterOnSharedPreferenceChangeListener(listener) } }
    }.conflate().map { drawing(context, id, read) }.flowOn(Dispatchers.Default)

    /** Fetches the lists from the server when signed in, one for each filter the widgets ask for, and
     * with each the next start, which the other widgets go by too: it is of all the tasks, whatever the
     * filter; with none fetched, no “接下来” widget or each of their folders not found, it alone. An
     * answer for a session that has ended meanwhile is dropped. A folder listed, or a page shown, that has been renamed or
     * deleted elsewhere leaves the list as it is until the app hands over the paths as they are now; a card, which goes by no
     * other name, is gone. */
    suspend fun refresh(context: Context) {
        val token = Server.token(context) ?: return
        // Set as each comes: one failing after leaves it.
        val startBy = { data: JSONObject -> data.optString("next_start").ifEmpty { null } }
        val plugins = plugins(context)
        try {
            var fetched = false
            for ((picked, by) in ids(context, Kind.NEXT).map { of(context, it) }.groupBy { Filter.read(it) }) {
                val page = picked.page
                // Gone, there is nothing to ask for.
                if (page != null && page.name == null && page.was == null) continue
                val asOf = by.associateWith { kept(it, Kind.NEXT).seq }
                suspend fun put(why: String, now: Page?, list: (SharedPreferences) -> Boolean) = update(context, why, listOf(Kind.NEXT)) { prefs ->
                    // Another filter chosen meanwhile, or other plugins handed over, it is a list of the one before.
                    if (Server.token(context) == token && Filter.read(prefs) == picked && plugins(context) == plugins && list(prefs) && now != page) picked.copy(page = now).write(prefs.edit()).apply()
                }
                // For one switched to a folder, all of them, or as many as the server gives: it finds that folder's here.
                val limit = if (by.any { Switch.read(it).shows != null }) SERVER_MOST else MOST_LISTED
                val (data, seq) = try {
                    Server.next(context, token, limit, picked, plugins)
                } catch (e: HttpError) {
                    if (e.status != 404 || (picked.folders == null && picked.exceptFolders == null && page == null)) throw e
                    // Not in place of a list the app has handed over since: the card may be back up.
                    if (page?.plugin != null && page.name != null) put("its card gone", page.copy(name = null, was = page.name)) { kept(it, Kind.NEXT).seq == asOf[it] && keep(it, none(Kind.NEXT), asOf[it]) }
                    continue
                }
                fetched = true
                startAt(context, startBy(data), seq, token)
                put("a list fetched", page?.copy(name = page.name ?: page.was, was = null)) { keep(it, data.toString(), seq) }
            }
            if (!fetched && showsReady(context)) Server.next(context, token, 1, Filter.ALL, null).let { (data, seq) -> startAt(context, startBy(data), seq, token) }
        } catch (e: HttpError) {
            if (e.status == 401) return ended(context, token)
            throw e
        }
    }

    /** Keeps `data` as of the change `seq`, the `agenda` tool's of what `filter` lets through, fetched in session `token` with `plugins`, in each calendar that lists
     * that still. */
    internal suspend fun fetched(context: Context, data: String, seq: Long, filter: Filter, plugins: String?, token: String) = update(context, "a list fetched", CALENDARS) {
        if (Server.token(context) == token && Filter.read(it) == filter && plugins(context) == plugins) keep(it, data, seq)
    }

    /** Shows `task` at its time `occurrence` done where it is in the lists, whatever lists come, while it
     * is being completed in session `token`. */
    suspend fun tick(context: Context, task: String, occurrence: Occurrence?, token: String) {
        val lists = TICKING.flatMap { kind -> ids(context, kind).map { id -> id to (ticked.value.values.firstNotNullOfOrNull { it.lists[id] } ?: kept(of(context, id), kind)) } }.toMap()
        ticked.update { it + (task to Ticked(occurrence, lists, token)) }
        update(context, "ticked off", TICKING) {}
    }

    /** It is `done`, or not after all. */
    suspend fun untick(context: Context, task: String, token: String, done: Boolean) {
        ticked.update { all ->
            // Signed in again, the same task may have been ticked off in the new session meanwhile.
            val mine = all[task]?.takeIf { it.token == token } ?: return@update all
            val left = if (done) all + (task to mine.copy(done = true)) else all - task
            if (left.values.all { it.done }) emptyMap() else left
        }
        update(context, if (done) "done" else "not done", TICKING) {}
    }

    /** The widgets whose tasks are ticked off. */
    private val TICKING = listOf(Kind.NEXT, Kind.WEEK, Kind.MONTH)

    /** The server says the session `token` has ended: unless the app has signed in again since, sign
     * out, the reminders taken away, and the widgets ask to sign in again. Signed out and emptied at once, so that what the app hands
     * over, signed in again meanwhile, stays; and drawn again, though the refresh that found it out is
     * replaced meanwhile (`started`). */
    suspend fun ended(context: Context, token: String) = withContext(NonCancellable) {
        if (!writing.withLock { Server.ended(context, token).also { if (it) empty(context) } }) return@withContext
        Reminders.clear(context)
        drawAll(context)
    }

    /** Empties every widget's list: signed out, or they are of data that is there no more
     * (docs/local.md#数据代号). */
    suspend fun forget(context: Context) {
        writing.withLock { empty(context) }
        drawAll(context)
    }

    /** `forget`'s writing, holding `writing`: all at once, not to have the next session show what is left. */
    private fun empty(context: Context) {
        for (kind in LISTS) {
            write(context, listOf(kind)) {
                Switch.forget(it.edit()).apply()
                keep(it, none(kind), null)
            }
        }
        Cards.emptied(context)
        prefs(context).edit().remove(START_SEQ).remove(PLUGINS).apply()
        refreshAt(context, null)
    }

    private suspend fun drawAll(context: Context) {
        redraw(context, *Kind.entries.toTypedArray())
    }

    /** The widgets `ids` are taken off the home screen. */
    fun removed(context: Context, ids: IntArray) = ids.forEach {
        context.deleteSharedPreferences("widget-$it")
        Owed.settle(context, it)
    }

    /** From the version with one list for all the widgets, “接下来”'s on this phone: each on the home
     * screen takes it, and what it was of, as the calendars take the agenda (docs/android/widgets.md#小组件的设置). */
    fun split(context: Context) {
        val of = listOf(Done.KEY, SEQ, Filter.FOLDERS, Filter.TAGS)
        move(context, prefs(context), ids(context, Kind.NEXT), of + OLD_TASKS + OLD_MORE)
        move(context, Agenda.prefs(context), CALENDARS.flatMap { ids(context, it) }, of + OLD_AGENDA)
    }

    /** Moves what `keys` hold in `from` to the preferences of each of the widgets `ids`. */
    private fun move(context: Context, from: SharedPreferences, ids: List<Int>, keys: List<String>) {
        val kept = from.all.filterKeys { it in keys }
        if (kept.isEmpty()) return
        for (id in ids) {
            val edit = of(context, id).edit().putBoolean(INHERITS, true)
            for ((key, value) in kept) {
                when (value) {
                    is String -> edit.putString(key, value)
                    is Int -> edit.putInt(key, value)
                    is Long -> edit.putLong(key, value)
                }
            }
            edit.commit()
        }
        from.edit().apply { kept.keys.forEach { remove(it) } }.commit()
    }

    suspend fun toast(context: Context, text: String) = withContext(Dispatchers.Main) {
        Toast.makeText(context, text, Toast.LENGTH_LONG).show()
    }

    /** When, in milliseconds, the clock here first reads `local`: now, should it have already; a time
     * skipped as summer time begins comes as it ends the skip; in the hour that leaving it repeats, the
     * one still to come. */
    fun firstReads(local: LocalDateTime): Long {
        val zone = ZoneId.systemDefault()
        val now = ZonedDateTime.now(zone)
        val change = zone.rules.getTransition(local)
        return when {
            !local.isAfter(now.toLocalDateTime()) -> now
            change == null -> local.atZone(zone)
            change.isGap -> change.instant.atZone(zone)
            else -> local.atZone(zone).let { if (it.isBefore(now)) it.withLaterOffsetAtOverlap() else it }
        }.toInstant().toEpochMilli()
    }

    /** Whether there is a widget of one of `kinds` on the home screen. */
    fun placed(context: Context, vararg kinds: Kind) = kinds.any { ids(context, it).isNotEmpty() }

    /** Whether there is a widget on the home screen that shows which tasks can be done, all but the agenda and the cards: that changes as tasks start
     * (`refreshAt`). */
    fun showsReady(context: Context) = placed(context, Kind.NEXT, Kind.WEEK, Kind.TIMELINE, Kind.MONTH)

    private fun needing(network: NetworkType) = Constraints.Builder().setRequiredNetworkType(network).build()

    /** Whether there is anything to refresh in the background: a widget, or reminders of what others may change. */
    fun refreshes(context: Context) =
        placed(context, *Kind.entries.toTypedArray()) || Reminders.asking(context) != null && Local.shared(context)

    /** What the refreshes were last scheduled to need in this process, `none` with nothing to refresh. */
    private var scheduled: String? = null

    /** Every 15 minutes, the shortest WorkManager allows, while there is anything to refresh. Updates the refreshes there
     * are to the mode now, keeping when they come. */
    @Synchronized
    fun schedule(context: Context) {
        val network = if (refreshes(context)) Local.latest(context) else null
        if (scheduled == (network?.name ?: "none")) return
        scheduled = network?.name ?: "none"
        val works = WorkManager.getInstance(context)
        if (network == null) {
            works.cancelUniqueWork(WORK)
        } else {
            val request = PeriodicWorkRequestBuilder<RefreshWorker>(15, TimeUnit.MINUTES).setConstraints(needing(network)).build()
            works.enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.UPDATE, request)
        }
    }

    /** Sets the start's alarm (`refreshAt`) by `start` as of the change `seq`: not by an answer coming late,
     * as of an earlier change than what set it, nor by one for session `token` if it has ended since. */
    suspend fun startAt(context: Context, start: String?, seq: Long, token: String) = writing.withLock {
        val prefs = prefs(context)
        if (Server.token(context) != token || seq < prefs.getLong(START_SEQ, Long.MIN_VALUE)) return@withLock
        prefs.edit().putLong(START_SEQ, seq).apply()
        refreshAt(context, start)
    }

    /** Fetches the list when the next task starts, `2026-11-16` or `2026-11-16 20:05` here, as the
     * `next` tool's `next_start` gives it: it comes into the list also with the app not running, and
     * that list sets the one after; also at midnight, should a widget list some days only (`Filter.daily`),
     * which the next day's come into. An alarm, as reminders have, on time and in place of the one set
     * before; none without either, without a widget that shows which tasks can be done, or signed out. Set with
     * each fetched from the server, and with each list the app hands over that is kept: its copy may be
     * behind. */
    private fun refreshAt(context: Context, start: String?) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val alarm = PendingIntent.getBroadcast(
            context,
            0,
            Intent(context, NextWidgetReceiver::class.java).setAction(NextWidgetReceiver.STARTED),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val starts = start?.split(' ')?.let { LocalDate.parse(it[0]).atTime(it.getOrNull(1)?.let(LocalTime::parse) ?: LocalTime.MIDNIGHT) }
        val midnight = LocalDate.now().plusDays(1).atStartOfDay().takeIf { ids(context, Kind.NEXT).any { Filter.read(of(context, it)).daily } }
        val next = listOfNotNull(starts, midnight).minOrNull()
        if (next == null || !showsReady(context) || Server.token(context) == null) {
            alarms.cancel(alarm)
            return
        }
        // As starts are told by the clock here.
        val at = firstReads(next)
        when {
            Reminders.exact(context) -> alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm)
            else -> alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm)
        }
    }

    /** Of the widgets `ids` the launcher has updated, those just put there have no list yet: theirs at once, as
     * soon as the server can be reached. Checked in WorkManager (`UpdatedWorker`): here on the main thread, reading their
     * preferences, large, would hold up the app's page starting meanwhile, as after the app was stopped, when
     * every widget is updated; and a check of the receiver's own could end with the process. */
    fun updated(context: Context, ids: IntArray) {
        RunLog.say("the home screen has widgets updated: ${ids.size}")
        WorkManager.getInstance(context).enqueue(OneTimeWorkRequestBuilder<UpdatedWorker>().setInputData(workDataOf(UpdatedWorker.IDS to ids)).build())
    }

    /** Whether widget `id` has no list yet. */
    fun unlisted(context: Context, id: Int) = of(context, id).let { prefs -> listOf(LIST, OLD_TASKS, OLD_AGENDA).none(prefs::contains) }

    /** A task has started, by the alarm `refreshAt` set, or a widget is to list other tasks than its
     * list has: the lists now, as soon as the server can be reached. */
    fun started(context: Context) {
        val request = OneTimeWorkRequestBuilder<RefreshWorker>().setConstraints(needing(Local.network(context))).build()
        WorkManager.getInstance(context).enqueueUniqueWork(START, ExistingWorkPolicy.REPLACE, request)
    }

    /** The last of a kind of widget is gone: the refreshes go with the last there is to refresh, the start's alarm
     * with the last that shows which can be done. */
    fun unschedule(context: Context) {
        schedule(context)
        if (!showsReady(context)) refreshAt(context, null)
    }

    /** In local mode syncing through a drive, reads in what other devices wrote there first, waiting up
     * to `waitMs` (docs/local/drive.md#运行): what the local server has is not new else. Where it doesn't sync by itself, only when the
     * user `asked`. Whether it is all read in, as it is when not syncing. */
    suspend fun pull(context: Context, waitMs: Long, asked: Boolean = false): Boolean =
        !Local.on(context) || withContext(Dispatchers.IO) { Local.pull(waitMs, asked) }

    /** How long a tap on a refresh button waits for the drive, as syncing now in the app does. */
    const val TAPPED_PULL_MS = 15_000L

    private const val WORK = "widget-refresh"
    private const val START = "widget-start"
}

/** A widget's: what the launcher has it draw, just put there, resized or the phone started, it is owed too (`Owed`). */
abstract class OwedReceiver : GlanceAppWidgetReceiver() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        Owed.add(context, appWidgetIds.toList())
        super.onUpdate(context, appWidgetManager, appWidgetIds)
    }

    /** Resized, one drawn once is drawn again through Glance's update: its own handling of this does nothing for it. */
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        val resized = intent.action == AppWidgetManager.ACTION_APPWIDGET_OPTIONS_CHANGED && id != AppWidgetManager.INVALID_APPWIDGET_ID
        if (!resized || glanceAppWidget.sizeMode != SizeMode.Single) return super.onReceive(context, intent)
        resizings.update { it + 1 }
        Owed.add(context, listOf(id))
        super.onUpdate(context, AppWidgetManager.getInstance(context), intArrayOf(id))
    }
}

/** A widget's with a list: each keeps what it lists, and its list (`Widget.of`). */
abstract class WidgetReceiver(private val kind: Kind) : OwedReceiver() {
    override val glanceAppWidget = kind.widget()

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        Widget.schedule(context)
        placed(context)
        // The list now, which has when the next task starts, for the alarm: there may have been none.
        if (kind != Kind.AGENDA) Widget.started(context)
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        Widget.unschedule(context)
        placed(context)
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        super.onUpdate(context, appWidgetManager, appWidgetIds)
        Widget.updated(context, appWidgetIds)
    }

    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        super.onDeleted(context, appWidgetIds)
        Widget.removed(context, appWidgetIds)
    }

    /** One put on the home screen, or the last of a kind taken off, which may change until when what is drawn holds: drawn again at once, offline too, and the alarm set
     * for what is drawn then; or it goes. By the receiver, in turn with the writing. */
    private fun placed(context: Context) = context.sendBroadcast(Intent(context, AgendaWidgetReceiver::class.java).setAction(REDRAW))

    companion object {
        /** To draw those again that say something else by now: the alarm `Widget.redrawAt` set, or one put there or taken off. */
        const val REDRAW = "cn.juniexd.nexttodo.AGENDA_REDRAW"
    }
}

/** Whether a widget the launcher updated was just put there (`Widget.updated`): one still on the home screen. */
class UpdatedWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val home = AppWidgetManager.getInstance(applicationContext)
        if (inputData.getIntArray(IDS)!!.any { home.getAppWidgetInfo(it) != null && Widget.unlisted(applicationContext, it) }) Widget.started(applicationContext)
        return Result.success()
    }

    companion object {
        const val IDS = "ids"
    }
}

class RefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    // Held up, as by a connection dropped as the system lets the job run, or the server busy: again
    // soon, not in 15 minutes, with what was read in meanwhile. Only a few times: the backoff doubles,
    // and a drive or server out of reach for long would put the next refresh off for hours. Failing
    // otherwise, it waits for the next one.
    override suspend fun doWork(): Result {
        val soon = runAttemptCount < RETRIES
        return try {
            RunLog.say("refreshed in the background, try ${runAttemptCount + 1}")
            val synced = Widget.pull(applicationContext, PULL_WAIT_MS)
            Reminders.refresh(applicationContext)
            // For the “一周” widget too, the list's next start.
            if (Widget.showsReady(applicationContext)) Widget.refresh(applicationContext)
            Agenda.refresh(applicationContext)
            if (Widget.placed(applicationContext, Kind.CARD)) {
                Cards.refresh(applicationContext)
                Cards.askLook(applicationContext)
            }
            Cards.turnDay(applicationContext)
            if (synced || !soon) Result.success() else Result.retry()
        } catch (e: Exception) {
            RunLog.failed("not refreshed", e)
            if (soon && (e is IOException || e is HttpError && e.passing)) Result.retry() else throw e
        }
    }

    private companion object {
        /** How long the list waits for what is new in the drive, fetched all the same then. Long, as
         * nobody waits on it: a sync started afresh takes a few requests of a second or two each
         * (Nutstore), and a list taken before it is done stays until the next refresh. */
        const val PULL_WAIT_MS = 60_000L

        const val RETRIES = 2
    }
}
