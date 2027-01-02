package cn.juniexd.nexttodo

import android.Manifest
import android.app.NotificationManager
import android.appwidget.AppWidgetManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Base64
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.ViewTreeObserver
import android.widget.Toast
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import cn.juniexd.nexttodo.reminders.Badge
import cn.juniexd.nexttodo.reminders.Card
import cn.juniexd.nexttodo.reminders.Reminders
import cn.juniexd.nexttodo.widget.Agenda
import cn.juniexd.nexttodo.widget.CardCalls
import cn.juniexd.nexttodo.widget.Cards
import cn.juniexd.nexttodo.widget.Countdown
import cn.juniexd.nexttodo.widget.Filter
import cn.juniexd.nexttodo.widget.Kind
import cn.juniexd.nexttodo.widget.Look
import cn.juniexd.nexttodo.widget.Widget
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.cert.CertificateException
import java.time.LocalDate
import java.util.UUID
import javax.net.ssl.SSLPeerUnverifiedException
import kotlin.coroutines.resume
import kotlin.coroutines.suspendCoroutine
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject

/** The APK download under way, whichever activity asked for it (each one has a plugin of its own): from
 * where, and whether it came from the place after the first. One at a time. */
private var installing: Pair<List<String>, Deferred<Boolean>>? = null
private val installingLock = Any()

/** Whether the APKs earlier runs of the app downloaded have gone. This run's stay: an installer may
 * not have read them yet. */
private var cleared = false

/** The app's own page while it is there, AppActivity's and not the quick add card's: the reminder card hands it the
 * tasks it moves, kept here until there is one. */
private var appPage: NextTodoPlugin? = null
private val moves = mutableListOf<JSObject>()
private val movesLock = Any()

/** In the cache, the attachments' files written to be opened or saved. */
private const val ATTACHMENTS = "attachments"

/** What each kind of the calendar's shows or not, as set (`Widget.shows`). */
private val SHOWS = listOf(Kind.AGENDA, Kind.WEEK, Kind.TIMELINE).associateWith { listOf(Widget.LATER) } + (Kind.MONTH to listOf(Widget.LATER, Widget.TITLED, Widget.ENDED))

/** How long the home screen has to answer as asked for a widget (`addWidget`). */
private const val ANSWER_MS = 2000L

/** What the web app asks of Android beyond the stock plugins: see `apps/web/src/mobile.ts`. Its
 * permission `calendar` is checked and asked for with the plugin's own `checkPermissions` and
 * `requestPermissions`; `notifications`, which Android asks for only from 13 on, with
 * `reminderSettings` and `allowNotifications`. */
@CapacitorPlugin(
    name = "NextTodo",
    permissions = [
        Permission(alias = "calendar", strings = [Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR]),
        Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS]),
    ],
)
open class NextTodoPlugin : Plugin() {
    /** Whether a call waits for an activity's result: Capacitor answers only the latest, another would leave it
     * unanswered. Each `@ActivityCallback` clears it. */
    @Volatile private var waiting = false

    /** Calendar access as the calendars can be read: granted, the system's app ops may still turn it down
     * (`OwnCalendar.allowed`), and then the user is to allow it in the system's settings. */
    override fun getPermissionStates(): MutableMap<String, PermissionState> = super.getPermissionStates().also {
        if (it["calendar"] == PermissionState.GRANTED && !OwnCalendar.allowed(context)) it["calendar"] = PermissionState.DENIED
    }

    override fun startActivityForResult(call: PluginCall, intent: Intent, callbackName: String) {
        if (waiting) return call.reject(Language.speaking(context).getString(R.string.sheet_open), "busy")
        waiting = true
        try {
            super.startActivityForResult(call, intent, callbackName)
        } catch (e: Exception) {
            waiting = false
            throw e
        }
    }

    /** Does `work`, which is to `what`, off the bridge's thread: resolves `call` with what it gives, or
     * rejects it with what to tell the user, and the kind of failure as its code (`forUser`, `kind`). */
    private fun work(call: PluginCall, what: Int, work: suspend () -> JSObject) {
        CoroutineScope(Dispatchers.IO).launch {
            try {
                call.resolve(work())
            } catch (e: Exception) {
                val speaking = Language.speaking(context)
                call.reject(forUser(speaking, speaking.getString(what), e), kind(e), e)
            }
        }
    }

    /** Hands over the reminders and the daily digests, as JSON in the shapes `apps/web/src/domain/reminders.ts`
     * gives, with how they say what they are of and when the digest comes, to fetch them anew with
     * (docs/android/reminders.md#提醒). The first time there are some, asks for notifications first: one shown
     * before they are allowed is lost, not shown once they are. */
    @PluginMethod
    fun setReminders(call: PluginCall) {
        val some = call.getString("reminders") != "[]" || (call.getString("notices") ?: "[]") != "[]" || JSONObject(call.getString("digest")!!).getJSONArray("list").length() > 0
        if (some && mayAsk() && Reminders.ask(context)) requestPermissionForAlias("notifications", call, "asked") else hand(call)
    }

    @PermissionCallback
    private fun asked(call: PluginCall) = hand(call)

    private fun hand(call: PluginCall) {
        // Neither `notices` and `made`, `seq` nor `badge` from a build of the web app before them, which an older server has.
        val card = Reminders.update(context, call.getString("reminders")!!, call.getString("digest")!!, call.getString("notices") ?: "[]", call.data.optLong("made"), call.data.takeIf { it.has("seq") }?.getLong("seq"), call.getInt("again"), call.getString("telling"), call.getString("digestTime"), call.getString("badge") ?: "[]")
        Handler(Looper.getMainLooper()).post { Card.show(context, card) }
        call.resolve()
    }

    /** Whether notifications can be asked for: only from Android 13 on, and only until allowed. */
    protected open fun mayAsk() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && getPermissionState("notifications") != PermissionState.GRANTED

    /** Signed out: no reminders, none put off, none shown. */
    @PluginMethod
    fun clearReminders(call: PluginCall) {
        Reminders.clear(context, call.data.optLong("made"))
        Handler(Looper.getMainLooper()).post { Card.close() }
        call.resolve()
    }

    /** What reminders are allowed: `notify`, to show; `exact`, to come on time; whether the reminder
     * card is `card` on and `overlay`, allowed to draw over other apps; and whether their notifications
     * are `ongoing`, `insistent` and set as alarm clocks, and the system's `calendar` has them too. */
    @PluginMethod
    fun reminderSettings(call: PluginCall) {
        call.resolve(
            JSObject()
                .put("notify", context.getSystemService(NotificationManager::class.java).areNotificationsEnabled())
                .put("exact", Reminders.exact(context))
                .put("card", Reminders.cardOn(context))
                .put("ongoing", Reminders.ongoingOn(context))
                .put("insistent", Reminders.insistentOn(context))
                .put("alarmClock", Reminders.alarmClockOn(context))
                .put("calendar", Reminders.calendarOn(context))
                .put("badge", Badge.here(context))
                .put("overlay", Settings.canDrawOverlays(context))
                .put("quiet", quiet())
                .put("held", Reminders.held(context)),
        )
    }

    /** Whether the channel reminders go through is turned down, by the user or by the system as the app came:
     * no banner, or neither sound nor vibration (docs/android/reminders.md#通知). */
    private fun quiet(): Boolean {
        val manager = context.getSystemService(NotificationManager::class.java)
        fun below(channel: String, importance: Int) =
            manager.getNotificationChannel(channel)!!.let { it.importance < importance || it.sound == null && !it.shouldVibrate() }
        return below(Channels.DUE, NotificationManager.IMPORTANCE_HIGH) || Reminders.cardOn(context) && below(Channels.DUE_QUIET, NotificationManager.IMPORTANCE_DEFAULT)
    }

    /** Asks for notifications, where Android asks; whether they are allowed. */
    @PluginMethod
    fun allowNotifications(call: PluginCall) {
        if (mayAsk()) requestPermissionForAlias("notifications", call, "answered") else answered(call)
    }

    @PermissionCallback
    private fun answered(call: PluginCall) {
        call.resolve(JSObject().put("notify", context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()))
    }

    /** The system page that allows exact alarms, on Android 12: before, they are always allowed, and from 13 on
     * the app holds USE_EXACT_ALARM. */
    @PluginMethod
    fun openExactAlarmSettings(call: PluginCall) {
        context.startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        call.resolve()
    }

    /** Where reminders' sound and vibration are chosen (docs/android/reminders.md#通知): the reminders' channel; the
     * app's page, listing them all, with the card on, which posts through a channel of its own too, or
     * with notifications off, when a channel's page hides its sound. */
    @PluginMethod
    fun openReminderSound(call: PluginCall) {
        val intent =
            if (Reminders.cardOn(context) || !context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()) {
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            } else {
                Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_CHANNEL_ID, Channels.DUE)
            }
        context.startActivity(intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        call.resolve()
    }

    /** A light touch as the user does something (docs/ui.md#触感反馈), none with the system's touch feedback off. */
    @PluginMethod
    fun haptic(call: PluginCall) {
        val touch =
            when (call.getString("touch")) {
                "tick" -> HapticFeedbackConstants.CLOCK_TICK
                "lift" -> HapticFeedbackConstants.LONG_PRESS
                else -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY
            }
        activity.runOnUiThread {
            bridge.webView.performHapticFeedback(touch)
            call.resolve()
        }
    }

    /** The page's colour and whether it is dark, once the page has told them. */
    private var page: Pair<Int, Boolean>? = null

    /** Shows the system bars as over the page (docs/android.md#结构). Not over the quick add card, which leaves them, and
     * what shows behind it, to the app it is over: Capacitor's first page there is the app's, and may get to say this
     * before the card's replaces it. */
    @PluginMethod
    fun setSystemBars(call: PluginCall) {
        val look = Color.parseColor(call.getString("color")!!) to call.getBoolean("dark")!!
        FirstCard.keepColor(context, look.first)
        if (activity !is AppActivity) return call.resolve()
        activity.runOnUiThread {
            page = look
            paintBars()
            call.resolve()
        }
    }

    /** Their icons light over a dark page; and the window the page's colour, which shows as the keyboard comes and
     * goes. */
    private fun paintBars() {
        val (color, dark) = page ?: return
        val window = activity.window
        window.decorView.setBackgroundColor(color)
        WindowCompat.getInsetsController(window, window.decorView).run {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }

    // Capacitor's SystemBars puts the bars back as the system's on each change of configuration
    // (turning the phone, say): again once it has.
    override fun handleOnConfigurationChanged(newConfig: Configuration) {
        super.handleOnConfigurationChanged(newConfig)
        activity.window.decorView.post(::paintBars)
    }

    /** The next start's launch screen in the app's theme and accent, light or dark as set (docs/ui.md#启动画面): from
     * Android 13, which can be told ahead; glass as the default theme. The page can be older than the app, naming no
     * accent, or newer, with one the app has no style for (docs/design/updates.md). */
    @PluginMethod
    fun setLaunchLook(call: PluginCall) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && activity is AppActivity) {
            val theme = call.getString("theme").takeIf { it == "plain" || it == "paper" } ?: "default"
            val look = LAUNCH_LOOKS["$theme-${call.getString("accent", "emerald")}-${call.getString("scheme")}"]
            activity.splashScreen.setSplashScreenTheme(look ?: R.style.Launch_Default_Emerald)
        }
        call.resolve()
    }

    /** The accent the system has from the wallpaper (docs/ui.md#跟随壁纸和系统), from Android 12. */
    @PluginMethod
    fun systemAccent(call: PluginCall) {
        val color = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) "#%06x".format(context.getColor(android.R.color.system_accent1_600) and 0xffffff) else null
        call.resolve(JSObject().put("color", color ?: JSONObject.NULL))
    }

    /** Turns the reminder card on or off: off, the one up goes, what is on it left in the notification shade. */
    @PluginMethod
    fun setCard(call: PluginCall) {
        val on = call.getBoolean("on")!!
        Reminders.setCard(context, on)
        if (!on) Handler(Looper.getMainLooper()).post { Card.close() }
        call.resolve()
    }

    /** Has reminders' notifications from now on stay, or not, when notifications are cleared. */
    @PluginMethod
    fun setOngoing(call: PluginCall) {
        Reminders.setOngoing(context, call.getBoolean("on")!!)
        call.resolve()
    }

    /** Has reminders set as alarm clocks from now on, or as exact alarms. */
    @PluginMethod
    fun setAlarmClock(call: PluginCall) {
        Reminders.setAlarmClock(context, call.getBoolean("on")!!)
        call.resolve()
    }

    /** Has the system's calendar remind too from now on, for when the app doesn't, or not (docs/android/reminders.md#日历补发). */
    @PluginMethod
    fun setReminderCalendar(call: PluginCall) {
        Reminders.setCalendar(context, call.getBoolean("on")!!)
        call.resolve()
    }

    /** Has reminders' notifications from now on sound until seen, or once. */
    @PluginMethod
    fun setInsistent(call: PluginCall) {
        Reminders.setInsistent(context, call.getBoolean("on")!!)
        call.resolve()
    }

    /** The system page that allows drawing over other apps, which the reminder card needs. */
    @PluginMethod
    fun openOverlaySettings(call: PluginCall) {
        context.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        call.resolve()
    }

    /** Signing in as `user`, before the token is written: the changes made natively for anyone else go. */
    @PluginMethod
    fun signIn(call: PluginCall) {
        val user = call.getString("user")!!
        work(call, R.string.deleting_others_changes) {
            Changes.signIn(context, user)
            JSObject()
        }
    }

    /** The changes made natively for `user` and not sent yet, as JSON `[{id, ops}]`, which the app takes
     * in; anyone else's go (docs/android.md#原生发出的改动). */
    @PluginMethod
    fun takeChanges(call: PluginCall) {
        val user = call.getString("user")!!
        work(call, R.string.reading_changes) { JSObject().put("changes", Changes.takeOver(context, user)) }
    }

    /** Signed out: the changes made natively and not sent yet go. */
    @PluginMethod
    fun forgetChanges(call: PluginCall) = work(call, R.string.deleting_changes) {
        Changes.forget(context)
        JSObject()
    }

    /** The widgets on the home screen, in the order they were put there: `{widgets: [{id, kind, name?, filter?,
     * inherits?, card?, later?, titled?, ended?}], adds}`, `kind` one of `Kind`, `name` the one the app gave it, `filter` what it
     * lists as the app picked it, none for all, `inherits` there as the version with one list for all of
     * them was left, to list what “接下来” did, `card` the one a card widget shows, `{plugin, name}`, once picked, and
     * `later`, `titled` and `ended` what one of the calendar's shows (`Widget.shows`); `adds`, whether the home screen takes widgets from the app (`addWidget`)
     * (docs/android/widgets.md#小组件的设置). */
    @PluginMethod
    fun widgets(call: PluginCall) {
        val placed = Kind.entries.flatMap { kind -> Widget.ids(context, kind).map { it to kind } }.sortedBy { it.first }
        val widgets = JSONArray(
            placed.map { (id, kind) ->
                val prefs = Widget.of(context, id)
                val card = Cards.chosen(context, id)?.let { (plugin, name) -> JSONObject().put("plugin", plugin).put("name", name) }
                JSONObject().put("id", id).put("kind", kind.name.lowercase()).putOpt("name", Widget.name(prefs)).putOpt("filter", Widget.chosen(prefs)).putOpt("inherits", Widget.inherits(prefs).takeIf { it }).putOpt("card", card)
                    .apply { SHOWS[kind].orEmpty().forEach { put(it, Widget.shows(prefs, it)) } }
            },
        )
        call.resolve(JSObject().put("widgets", widgets).put("adds", AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported))
    }

    /** Has the home screen put up a widget of `kind`: whether it `answered`, once the user has, should it ask them over the app,
     * or it has put one up. Some phones' do neither, though they say they will, unless their settings let the app
     * (docs/android/widgets.md#从-app-里添加). */
    @PluginMethod
    fun addWidget(call: PluginCall) {
        val kind = Kind.valueOf(call.getString("kind")!!.uppercase())
        work(call, R.string.adding_widget) {
            val had = Widget.ids(context, kind)
            val added = { Widget.ids(context, kind) != had }
            AppWidgetManager.getInstance(context).requestPinAppWidget(ComponentName(context, kind.receiver), null, null)
            withTimeoutOrNull(ANSWER_MS) { while (activity.hasWindowFocus() && !added()) delay(100) }
            val asked = bridge.webView.refocused()
            JSObject().put("answered", asked || added())
        }
    }

    /** Waits for the window this is in to have the focus, which something over it, or another app, has taken; whether it had. */
    private suspend fun View.refocused(): Boolean = withContext(Dispatchers.Main) {
        if (hasWindowFocus()) return@withContext false
        suspendCoroutine { going ->
            viewTreeObserver.addOnWindowFocusChangeListener(object : ViewTreeObserver.OnWindowFocusChangeListener {
                override fun onWindowFocusChanged(focused: Boolean) {
                    viewTreeObserver.removeOnWindowFocusChangeListener(this)
                    going.resume(true)
                }
            })
        }
    }

    /** Has the widget `id` list what `filter`, the app's JSON of it, lets through, its fetches asking for
     * what it has as the `next` tool takes it (`Filter.of`); none for all. */
    @PluginMethod
    fun setWidgetFilter(call: PluginCall) {
        val id = call.getInt("id")!!
        val chosen = call.getString("filter")
        val filter = Filter.of(call.data)
        work(call, R.string.setting_widget_filter) {
            Widget.choose(context, id, chosen, filter)
            JSObject()
        }
    }

    /** Gives the widget `id` the name `name`, none for its kind's (docs/android/widgets.md#小组件的设置). */
    @PluginMethod
    fun setWidgetName(call: PluginCall) {
        val id = call.getInt("id")!!
        val name = call.getString("name")
        work(call, R.string.naming_widget) {
            Widget.rename(context, id, name)
            JSObject()
        }
    }

    /** Has the calendar's widget `id` show, or not, those of `later`, `titled` and `ended` that are given (`Widget.shows`). */
    @PluginMethod
    fun setWidgetShows(call: PluginCall) {
        val id = call.getInt("id")!!
        val parts = listOf(Widget.LATER, Widget.TITLED, Widget.ENDED).mapNotNull { part -> call.getBoolean(part)?.let { part to it } }.toMap()
        work(call, R.string.setting_widget_shows) {
            Widget.setShows(context, id, parts)
            JSObject()
        }
    }

    /** Has the “插件卡片” widget `id` show card `name` of `plugin` (docs/android/widgets.md#插件卡片). */
    @PluginMethod
    fun setWidgetCard(call: PluginCall) {
        val id = call.getInt("id")!!
        val plugin = call.getString("plugin")!!
        val name = call.getString("name")!!
        work(call, R.string.setting_widget_card) {
            Cards.choose(context, id, plugin, name)
            JSObject()
        }
    }

    /** Hands the widgets their lists, `lists`, as JSON `[{filter?, …, tasks?, agenda?}]`, the filter also as `Filter.of` takes it: one
     * for each `filter` the widgets list, as `setWidgetFilter` takes it, with the “接下来” widgets' `tasks`
     * in the shape of the `next` tool's, and the others' `agenda` of the `agenda` tool's, each with what they can be
     * switched to, `tasks_switch` and `agenda_switch` (`Switch`), none from a page from before that; and the cards, `cards`,
     * as JSON in the shape of the `cards` tool's data, with the plugins on the device, `names`, their names by ID; as of
     * the change `seq`. At `nextStart`, as the `next` tool's `next_start` gives it, the widgets fetch their lists
     * themselves. */
    @PluginMethod
    fun updateWidgets(call: PluginCall) {
        val lists = JSONArray(call.getString("lists")!!)
        // Not `call.getLong`: that gives nothing for a number small enough to arrive as an Int.
        val seq = call.data.getLong("seq")
        val nextStart = call.getString("nextStart")
        // None from a page from before the widgets drew plugins' badges, which a server not updated yet serves.
        val plugins = call.getArray("plugins")?.toString() ?: "[]"
        // Nor from one from before the card widget.
        val cards = call.getString("cards")
        val names = call.getString("names")
        val cardsHtml = call.getBoolean("cardsHtml", false)!!
        val cardLook = call.getString("cardLook")
        val acting = call.getArray("acting")?.toString() ?: "[]"
        work(call, R.string.updating_widgets) {
            // Of the session they were made in: once it ends (`Widget.ended`), a hand-over under way takes no more.
            val token = Server.token(context) ?: return@work JSObject()
            Widget.setPlugins(context, plugins, token)
            var kept = false
            for (list in (0 until lists.length()).map(lists::getJSONObject)) {
                val chosen = list.optString("filter").ifEmpty { null }
                val filter = Filter.of(list)
                list.optJSONArray("tasks")?.let { kept = Widget.show(context, listOf(Kind.NEXT), chosen, filter, JSONObject().put("tasks", it).putOpt("rows", list.optJSONArray("rows")).toString(), list.optJSONObject("tasks_switch")?.toString(), seq, token) || kept }
                list.optJSONObject("agenda")?.let { kept = Widget.show(context, Widget.CALENDARS, chosen, filter, it.toString(), list.optJSONObject("agenda_switch")?.toString(), seq, token) || kept }
            }
            if (kept) Widget.startAt(context, nextStart, seq, token)
            cards?.let { Cards.show(context, it, names!!, acting, cardsHtml, cardLook, seq, token) }
            JSObject()
        }
    }

    /** Empties the widgets: signed out. */
    @PluginMethod
    fun clearWidgets(call: PluginCall) = work(call, R.string.updating_widgets) {
        Widget.forget(context)
        JSObject()
    }

    /** Hands the widgets what is written with each day: see `Agenda.label`. */
    @PluginMethod
    fun updateDays(call: PluginCall) {
        val days = call.getString("days")!!
        work(call, R.string.updating_days) {
            Agenda.label(context, days)
            JSObject()
        }
    }

    /** How the widgets look: see `Look`. */
    @PluginMethod
    fun widgetLook(call: PluginCall) {
        call.resolve(JSObject.fromJSONObject(Widget.look(context).json()))
    }

    /** The palettes of the theme colour, with the folders' colours, for the widgets, the notifications
     * and the reminder card: `colors`, as `Palettes.from` reads them. */
    @PluginMethod
    fun updateColors(call: PluginCall) {
        val colors = call.getString("colors")!!
        work(call, R.string.updating_colors) {
            Widget.setPalettes(context, colors)
            JSObject()
        }
    }

    /** Which tasks' due dates the widgets write as the days left, as the app's “倒数日” has it: all, `on`,
     * or those with one of `tags`. */
    @PluginMethod
    fun updateCountdown(call: PluginCall) {
        // No `tags` from an older web app.
        val countdown = Countdown(call.getBoolean("on")!!, call.getArray("tags")?.toList<String>().orEmpty().toSet())
        work(call, R.string.updating_countdown) {
            Widget.setCountdown(context, countdown)
            JSObject()
        }
    }

    /** The web app's language, `language` as its `Language` has it, which the widgets, the notifications
     * and the app's own screens speak too (docs/design/languages.md#用哪种). */
    @PluginMethod
    fun setLanguage(call: PluginCall) {
        val language = call.getString("language")!!
        work(call, R.string.setting_language) {
            Widget.setLanguage(context, language)
            Channels.create(context)
            JSObject()
        }
    }

    /** The time zone the web app goes by, `zone`, for the widgets, the reminders and the calendar to go by it too;
     * none for the phone's (docs/design/dates.md#时区). */
    @PluginMethod
    fun setTimeZone(call: PluginCall) = work(call, R.string.setting_time_zone) {
        if (Zone.set(context, call.getString("zone"))) Widget.clockChanged(context)
        JSObject()
    }

    @PluginMethod
    fun setWidgetLook(call: PluginCall) = work(call, R.string.setting_look) {
        Widget.setLook(context, Look.from(call.data))
        JSObject()
    }

    /** For a plugin: the system's calendars but the app's own, `calendars`, none when the user doesn't allow it, which with `ask` they are
     * asked (docs/design/plugins/runtime.md#系统日历). */
    @PluginMethod
    fun systemCalendars(call: PluginCall) =
        if (call.getBoolean("ask") == true && getPermissionState("calendar") != PermissionState.GRANTED) requestPermissionForAlias("calendar", call, "readCalendars") else readCalendars(call)

    @PermissionCallback
    private fun readCalendars(call: PluginCall) = work(call, R.string.reading_calendars) {
        JSObject().apply { if (OwnCalendar.allowed(context)) put("calendars", SystemCalendars.calendars(context)) }
    }

    /** What is in `calendars` of the system's on the days from `from` to `to`, `events`: none when not allowed, or `gone`, one of the
     * calendars being there no more. */
    @PluginMethod
    fun systemEvents(call: PluginCall) = work(call, R.string.reading_calendars) {
        if (!OwnCalendar.allowed(context)) return@work JSObject()
        val calendars = call.getArray("calendars").toList<String>().map(String::toLong)
        val events = SystemCalendars.events(context, calendars, LocalDate.parse(call.getString("from")), LocalDate.parse(call.getString("to")))
        if (events == null) JSObject().put("gone", true) else JSObject().put("events", events)
    }

    /** Where the tasks with a deadline are written in the system calendar: `target`, `own` or the
     * id of one of the device's calendars, or nothing. See `DeviceCalendar`. */
    @PluginMethod
    fun calendar(call: PluginCall) = work(call, R.string.reading_calendar_settings) {
        JSObject().put(
            "target",
            when (val t = DeviceCalendar.target(context)) {
                null -> null
                DeviceCalendar.Target.Own -> "own"
                is DeviceCalendar.Target.Device -> t.id
            },
        )
    }

    @PluginMethod
    fun calendars(call: PluginCall) = work(call, R.string.reading_calendars) { JSObject().put("calendars", DeviceCalendar.calendars(context)) }

    @PluginMethod
    fun setCalendar(call: PluginCall) {
        val target = when (val t = call.data.opt("target")) {
            null -> null
            "own" -> DeviceCalendar.Target.Own
            else -> DeviceCalendar.Target.Device((t as Number).toLong())
        }
        work(call, R.string.setting_calendar) {
            DeviceCalendar.setTarget(context, target)
            JSObject()
        }
    }

    @PluginMethod
    fun updateCalendar(call: PluginCall) {
        val events = call.getString("events")!!
        work(call, R.string.updating_calendar) {
            DeviceCalendar.update(context, events)
            JSObject()
        }
    }

    @PluginMethod
    fun clearCalendar(call: PluginCall) = work(call, R.string.clearing_calendar) {
        DeviceCalendar.clear(context)
        JSObject()
    }

    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        call.resolve()
    }

    /** This APK's version, and its native version, which builds of the web app may need. */
    @PluginMethod
    fun appInfo(call: PluginCall) {
        call.resolve(JSObject().put("version", BuildConfig.VERSION_NAME).put("native", BuildConfig.NATIVE))
    }

    /** The app icon chosen, which shows once the user leaves the app, or else the one shown (`AppIcon`). */
    @PluginMethod
    fun appIcon(call: PluginCall) {
        call.resolve(JSObject().put("icon", AppIcon.chosen(context)))
    }

    @PluginMethod
    fun setAppIcon(call: PluginCall) {
        AppIcon.choose(context, call.getString("icon")!!)
        call.resolve()
    }

    /** Writes `log`, what the page has to say of itself (`PageLog`), into the log. */
    @PluginMethod
    fun log(call: PluginCall) {
        RunLog.say("page ${call.getString("log")}")
        call.resolve()
    }

    /** Offers the log in one file to the apps that take one, in the system's sheet. */
    @PluginMethod
    fun shareLog(call: PluginCall) = work(call, R.string.sharing_log) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", RunLog.gather(context))
        val intent = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        intent.clipData = ClipData.newRawUri(null, uri)
        activity.startActivity(Intent.createChooser(intent, null).putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(ComponentName(context, QuickAddActivity::class.java))))
        JSObject()
    }

    /** The web app has started: the build being tried works. */
    @PluginMethod
    fun webReady(call: PluginCall) {
        RunLog.say("page ready")
        WebUpdate.ready(context)
        (activity as? AppActivity)?.let { app ->
            Widget.pageStarting(false)
            app.runOnUiThread { app.launched(bridge.webView) }
        }
        call.resolve()
    }

    /** Shows the keyboard for the field the page has focused: a page cannot itself, but on a tap. As
     * soon as the window has the focus, should it not yet, coming to the front. */
    @PluginMethod
    fun showKeyboard(call: PluginCall) {
        val page = bridge.webView
        // The field is typed in a frame or two after the page has focused it. Shown before, the keyboard comes as for no
        // text, a row of digits on it say, and then changes.
        fun show(frames: Int) {
            if (frames > 0 && !page.onCheckIsTextEditor()) return page.postOnAnimation { show(frames - 1) }
            val ready = {
                page.requestFocus()
                WindowCompat.getInsetsController(activity.window, page).show(WindowInsetsCompat.Type.ime())
                call.resolve()
            }
            (activity as? QuickAddActivity)?.takeOver(ready) ?: ready()
        }
        activity.runOnUiThread { show(10) }
    }

    /** What another app shared, when it opened the quick add card: `text` and `files`, each a `path`
     * in the cache, `name` and `type`; or, past `max` bytes and not of type `shrunk`, `name` and
     * `tooLarge`; or why it could not be read, `error`. Nothing else, or once taken
     * (docs/android.md#快速添加小窗). */
    @PluginMethod
    fun takeShared(call: PluginCall) = work(call, R.string.reading_shared) {
        (activity as? QuickAddActivity)?.takeShared(call.data.getLong("max"), call.getString("shrunk")) ?: JSObject()
    }

    /** The folder's file at `url` the app was opened with, copied into the cache for the page to fetch: its `path`, and what it is
     * called, `name` (docs/android.md#打开导出的文件夹). */
    @PluginMethod
    fun openedFile(call: PluginCall) = work(call, R.string.reading_file) {
        val uri = Uri.parse(call.getString("url")!!)
        if (!context.lent(uri)) throw SecurityException("not another app's: $uri")
        // The page has fetched the one before.
        val file = File(context.cacheDir, "opened.nexttodo")
        context.contentResolver.openInputStream(uri)!!.buffered().use { from ->
            file.outputStream().use { to ->
                // It may come a few bytes at a time, from the cloud say.
                val head = List(FOLDER_JSON.length) { from.read() }.takeWhile { it >= 0 }.map { it.toByte() }.toByteArray()
                to.write(head)
                // Anything else, of whatever size, the page will say is no such file.
                if (String(head) == FOLDER_JSON) from.copyTo(to)
            }
        }
        JSObject().put("path", file.path).put("name", context.nameOf(uri))
    }

    /** Says `text` as the system does, over whichever app is in front. */
    @PluginMethod
    fun toast(call: PluginCall) {
        val text = call.getString("text")!!
        activity.runOnUiThread { Toast.makeText(context, text, if (text.length > 20) Toast.LENGTH_LONG else Toast.LENGTH_SHORT).show() }
        call.resolve()
    }

    /** Puts the plugins' `shortcuts`, JSON, in the menu of the app's icon (`PluginShortcuts`). */
    @PluginMethod
    fun setShortcuts(call: PluginCall) {
        PluginShortcuts.set(context, JSONArray(call.getString("shortcuts")!!))
        call.resolve()
    }

    /** Takes the quick add card from sight, back to the app it was opened over, saying `toast` there, if anything: its page goes
     * on behind with what was added in it, then closes it. */
    @PluginMethod
    fun hideCard(call: PluginCall) {
        call.getString("toast")?.let { Toast.makeText(context, it, Toast.LENGTH_SHORT).show() }
        (activity as? QuickAddActivity)?.closed()
        activity.moveTaskToBack(true)
        call.resolve()
    }

    /** Closes the quick add card, back to the app it was opened over should it still show. With its task: on
     * ColorOS a black NextTodo was seen among the recent apps after it closed, which `excludeFromRecents` should
     * have kept out. */
    @PluginMethod
    fun closeCard(call: PluginCall) {
        activity.finishAndRemoveTask()
        call.resolve()
    }

    /** What the quick add card, out of sight, would have shown of how what was added in it failed: in a
     * notification. */
    @PluginMethod
    fun notifyRefused(call: PluginCall) {
        Changes.notifyRefused(context, "card-${System.currentTimeMillis()}", null, call.getString("text")!!)
        call.resolve()
    }

    /** Opens the app at `url`, `nexttodo://…` as the widgets do, and closes the quick add card. */
    @PluginMethod
    fun openApp(call: PluginCall) {
        activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(call.getString("url")!!), context, AppActivity::class.java))
        activity.finishAndRemoveTask()
        call.resolve()
    }

    /** Downloads the build of the web app on `server`, the one signed in to, for the next start: see
     * `WebUpdate`. */
    @PluginMethod
    fun updateWeb(call: PluginCall) {
        val server = call.getString("server")!!
        work(call, R.string.downloading_version) { JSObject().put("staged", WebUpdate.update(context, server)) }
    }

    /** Downloads the APK at `url`, or at `elsewhere` should that fail or be slow (`downloadFirst`), and
     * hands it to the system installer, resolving whether it came from `elsewhere`. Without the
     * permission to install apps, opens the page that allows it instead and resolves `started: false`.
     * One download at a time: asked again meanwhile for the same APK, by the page loaded again say, it
     * waits for that one, which it hears the progress of, and resolves without `elsewhere`; for another,
     * it fails as unavailable for now. Tells `installProgress` listeners the
     * `percent` come as it grows, should the size be known, and none when it is not. */
    @PluginMethod
    fun installApp(call: PluginCall) {
        if (!context.packageManager.canRequestPackageInstalls()) {
            val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
            context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            call.resolve(JSObject().put("started", false))
            return
        }
        val urls = listOfNotNull(call.getString("url")!!, call.getString("elsewhere"))
        val joined = synchronized(installingLock) {
            val running = installing?.takeIf { it.second.isActive }
            when {
                running == null -> CoroutineScope(Dispatchers.IO).async { downloadApk(urls) }.also { installing = urls to it } to true
                running.first == urls -> running.second to false
                else -> null
            }
        }
        work(call, R.string.downloading_version) {
            val (download, mine) = joined ?: throw Unavailable("another APK is downloading")
            val elsewhere = download.await()
            JSObject().put("started", true).apply { if (mine) put("elsewhere", elsewhere) }
        }
    }

    /** Downloads the APK from the first of `urls` that gives it in good time and hands it to the system
     * installer; whether it came from the place after the first. */
    private fun downloadApk(urls: List<String>): Boolean {
        val dir = File(context.cacheDir, "update")
        if (!cleared) {
            dir.deleteRecursively()
            cleared = true
        }
        dir.mkdirs()
        // A file of its own, which nothing writes while the installer reads it.
        val apk = File.createTempFile("NextTodo-", ".apk", dir)
        val (bytes, from) = downloadFirst(urls) { percent -> notifyListeners("installProgress", JSObject().apply { if (percent != null) put("percent", percent) }) }
        apk.writeBytes(bytes)
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apk)
        val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
        context.startActivity(intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
        return from > 0
    }

    /** Local mode (`Local`): the server's address, the session's token, the local user and the epoch,
     * as the app's start left them. Should the server not have started, it tries again, and rejects
     * with code `locked` while an earlier process of the app still has the data; with code `blocked`
     * while the system keeps the app from reaching it. */
    @PluginMethod
    fun openLocal(call: PluginCall) {
        CoroutineScope(Dispatchers.IO).launch {
            try {
                call.resolve(Local.open(context).also { Local.reach(context, it.getString("url")!!) })
            } catch (e: Local.StartFailed) {
                call.reject(e.message, if (e.locked) "locked" else null)
            } catch (e: Local.Blocked) {
                call.reject(e.message, "blocked")
            } catch (e: Exception) {
                val speaking = Language.speaking(context)
                call.reject(forUser(speaking, speaking.getString(R.string.opening_local), e), kind(e), e)
            }
        }
    }

    /** Starts local mode's server here, to enter it: the local user, whose data it has. */
    @PluginMethod
    fun startLocal(call: PluginCall) = work(call, R.string.starting_local) { JSObject().put("user", Local.start(context).getString("user")) }

    /** Enters local mode, or leaves it, from the next start: see `restart`. */
    @PluginMethod
    fun setLocalMode(call: PluginCall) = work(call, R.string.switching_local) {
        Local.set(context, call.getBoolean("on")!!)
        JSObject()
    }

    /** Ends the app's process and opens the app again. */
    @PluginMethod
    fun restart(call: PluginCall) {
        Restart.start(activity)
        call.resolve()
    }

    /** The port other devices connect to this phone at (docs/local/lan.md#手机当主机), as `what` says to turn its switch or set it, in JSON, or
     * as it is. */
    @PluginMethod
    fun host(call: PluginCall) = work(call, R.string.hosting) {
        val what = call.data.optJSONObject("what")
        JSObject.fromJSONObject(if (what == null) Hosting.look(context) else Hosting.set(context, what.toString()))
    }

    /** A code to pair a device with, and where: `Pairing` in crates/server/src/lan/host.rs. */
    @PluginMethod
    fun pairingCode(call: PluginCall) = work(call, R.string.making_code) { JSObject.fromJSONObject(Hosting.pairing(context)) }

    /** Looks on the local network for the computer with id `computer` for at most `ms`: `server`, where
     * it is, if found (docs/local/lan.md#地址变了). */
    @PluginMethod
    fun findComputer(call: PluginCall) {
        Computers.find(context, call.getString("computer")!!, call.getInt("ms")!!.toLong()) { server ->
            call.resolve(if (server == null) JSObject() else JSObject().put("server", server))
        }
    }

    /** Whether connecting to `url` fails for the certificate the server shows: one not trusted, out of
     * date or for another name (docs/web.md#出错). As CapacitorHttp connects, through the system's proxy.
     * An address as typed may be no URL at all, which `URL` throws `MalformedURLException` for. */
    @PluginMethod
    fun certificateInvalid(call: PluginCall) {
        CoroutineScope(Dispatchers.IO).launch {
            val invalid = try {
                val c = URL(call.getString("url")!!).openConnection() as HttpURLConnection
                try {
                    c.requestMethod = "HEAD"
                    c.connectTimeout = 10_000
                    c.readTimeout = 10_000
                    c.responseCode
                    false
                } finally {
                    c.disconnect()
                }
            } catch (e: IOException) {
                e is SSLPeerUnverifiedException || generateSequence<Throwable>(e) { it.cause }.any { it is CertificateException }
            }
            call.resolve(JSObject().put("invalid", invalid))
        }
    }

    /** Scans a QR code that starts with `prefix`: `text`, or nothing when the user went back. */
    @PluginMethod
    fun scanQr(call: PluginCall) {
        startActivityForResult(call, Intent(context, ScanActivity::class.java).putExtra(ScanActivity.PREFIX, call.getString("prefix")), "scanned")
    }

    @ActivityCallback
    private fun scanned(call: PluginCall?, result: ActivityResult) {
        waiting = false
        val text = result.data?.getStringExtra(ScanActivity.TEXT)
        call?.resolve(if (text == null) JSObject() else JSObject().put("text", text))
    }

    /** Asks where to save a backup, offering `name`, and writes it there: `saved`, the file's name, or
     * nothing when the user cancelled. Through a file in the cache, which the server writes. */
    @PluginMethod
    fun backupLocal(call: PluginCall) {
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/x-tar")
            .putExtra(Intent.EXTRA_TITLE, call.getString("name"))
        startActivityForResult(call, intent, "backupTo")
    }

    /** Without `call`, lost should the app have been ended meanwhile, no one waits for the backup. */
    @ActivityCallback
    private fun backupTo(call: PluginCall?, result: ActivityResult) {
        waiting = false
        if (call == null) return
        val uri = result.data?.data ?: return call.resolve()
        work(call, R.string.backing_up) {
            val file = File.createTempFile("backup-", ".tar", context.cacheDir)
            try {
                Local.backup(context, file)
                context.contentResolver.openOutputStream(uri, "wt")!!.use { out -> file.inputStream().use { it.copyTo(out) } }
            } finally {
                file.delete()
            }
            JSObject().put("saved", context.nameOf(uri))
        }
    }

    /** Asks for a backup, and prepares it to replace the data: `picked`, whether the user picked one.
     * Through a file in the cache, which the server reads. Works without the server, which may have
     * failed to start. */
    @PluginMethod
    fun prepareRestore(call: PluginCall) {
        startActivityForResult(call, Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), "restoreFrom")
    }

    @ActivityCallback
    private fun restoreFrom(call: PluginCall?, result: ActivityResult) {
        waiting = false
        if (call == null) return
        val uri = result.data?.data ?: return call.resolve(JSObject().put("picked", false))
        work(call, R.string.reading_backup) {
            val file = File.createTempFile("restore-", null, context.cacheDir)
            try {
                context.contentResolver.openInputStream(uri)!!.use { input -> file.outputStream().use { input.copyTo(it) } }
                Local.prepare(context, file)
            } finally {
                file.delete()
            }
            JSObject().put("picked", true)
        }
    }

    /** The user's go-ahead: the backup prepared replaces the data when the app starts next. */
    @PluginMethod
    fun commitRestore(call: PluginCall) = work(call, R.string.restoring) {
        Local.commit(context)
        JSObject()
    }

    /** The directory of attachment `id`'s file, to open or save: the id read as one, a single part of
     * the path whatever the page sends. */
    private fun directory(id: String) = File(context.cacheDir, "$ATTACHMENTS/${UUID.fromString(id)}")

    /** The file in it, under the name the attachment goes by. */
    private fun attachment(id: String, name: String) = File(directory(id), fileName(context, name))

    /** Before the bridge loads the page: the attachments opened in the last run go, as the app's page loads,
     * not the quick add card's, which would take away a file just handed to another app; and what the page's
     * launch screen says it is up with is put in, to be there as it loads (docs/ui.md#启动画面), as is the phone's font. */
    override fun load() {
        PageInsets(bridge)
        if (activity !is QuickAddActivity) File(context.cacheDir, ATTACHMENTS).deleteRecursively()
        (activity as? AppActivity)?.hearLaunch(bridge.webView, bridge.localUrl)
        ChosenFont.tell(bridge.webView, bridge.localUrl)
        if (activity is AppActivity) synchronized(movesLock) {
            appPage = this
            for (move in moves) notifyListeners(MOVED, move, true)
            moves.clear()
        }
    }

    /** The app's page in sight, new or running again. */
    override fun handleOnStart() {
        super.handleOnStart()
        if (activity !is AppActivity) return
        inSight = true
        BackPage.makeWay()
    }

    override fun handleOnStop() {
        super.handleOnStop()
        if (activity is AppActivity) inSight = false
    }

    override fun handleOnDestroy() {
        synchronized(movesLock) { if (appPage === this) appPage = null }
        super.handleOnDestroy()
    }

    /** The page is done with call `id` of a plugin's card (`CardCalls`), or `error` says why it isn't done. */
    @PluginMethod
    fun cardCalled(call: PluginCall) {
        CardCalls.done(call.getInt("id")!!, call.getString("error"))
        call.resolve()
    }

    /** The app's page runs (`awake`). */
    @PluginMethod
    fun pong(call: PluginCall) {
        ponged.value = SystemClock.elapsedRealtimeNanos()
        call.resolve()
    }

    companion object {
        private const val MOVED = "moved"
        private const val PING = "ping"
        const val CARD_CALL = "cardCall"

        /** How long the app's page has to say that it runs. */
        private const val AWAKE_MS = 400L

        /** When the app's page last said so. */
        private val ponged = MutableStateFlow(0L)

        /** Whether the app's page is in sight, where it runs, or is about to. */
        @Volatile
        var inSight = false
            private set

        /** Whether the app's page is there and runs, or is about to. Out of sight for a minute, WebView stops it: what it is told
         * waits till it is in sight again (docs/android.md#停住的页面), as it may come to be while asked. One that hears no `PING`
         * is still loading, or from a server not updated yet. */
        suspend fun awake(): Boolean {
            val asked = SystemClock.elapsedRealtimeNanos()
            synchronized(movesLock) {
                val page = appPage ?: return false
                if (!page.hasListeners(PING)) return true
                page.notifyListeners(PING, JSObject())
            }
            return withTimeoutOrNull(AWAKE_MS) { ponged.first { it >= asked } } != null || inSight
        }

        /** Hands the app's page `call` of a plugin's card (`CardCalls`); whether it is there. */
        fun cardCall(call: JSObject): Boolean = synchronized(movesLock) { appPage?.apply { notifyListeners(CARD_CALL, call, true) } } != null

        /** Tells the app's page, where it is there, that the system held a reminder back (`Reminders.held`). */
        fun reminderHeld(): Unit = synchronized(movesLock) { appPage?.notifyListeners("reminderHeld", JSObject()) }

        /** Tells the app's page, where it is there, that the port for other devices is open, closed or elsewhere now (`HostService`). */
        fun hosted(): Unit = synchronized(movesLock) { appPage?.notifyListeners("host", JSObject()) }

        /** Has the app's page move `task`, of the time `occurrence` of a repeating one, to be due on `date`: the
         * rules are the page's (docs/android/reminders.md#弹窗提醒). Retained until the page listens; with none
         * running, the app opens at the task, its page then moving it. */
        suspend fun move(context: Context, task: String, occurrence: Occurrence?, date: LocalDate) {
            val move = JSObject().put("task", task).put("date", date.toString()).put("occurrence", occurrence?.json())
            synchronized(movesLock) { appPage?.notifyListeners(MOVED, move, true) ?: moves.add(move) }
            if (!awake()) {
                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("nexttodo://task/$task"), context, AppActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }
    }

    /** The app's page, by the id `page` it goes by, watched from now on for getting stuck (`Safety`). */
    @PluginMethod
    fun watch(call: PluginCall) {
        (activity as? AppActivity)?.shownPage = call.getString("page")
        call.resolve()
    }

    /** Of the app's `pages`, those found stuck or whose renderer went (`Safety`). */
    @PluginMethod
    fun troubled(call: PluginCall) =
        call.resolve(JSObject().apply { put("pages", JSArray(Safety.of(context, call.getArray("pages")!!.toList<String>().toSet()))) })

    /** Writes the `first` piece of an attachment's file, or the next, base64 `data`: the bridge takes
     * no whole file (docs/android.md#附件). Beside the file until the `last`, which puts it in place
     * whole: an app reading the file never gets part of it. */
    @PluginMethod
    fun writeAttachment(call: PluginCall) = work(call, R.string.reading_attachment) {
        val id = call.getString("id")!!
        val file = attachment(id, call.getString("name")!!)
        val part = File(directory(id).path + ".part")
        val data = Base64.decode(call.getString("data")!!, Base64.DEFAULT)
        if (call.getBoolean("first")!!) {
            file.parentFile!!.mkdirs()
            part.writeBytes(data)
        } else {
            part.appendBytes(data)
        }
        if (call.getBoolean("last")!! && !part.renameTo(file)) throw UserError(Language.speaking(context).getString(R.string.attachment_not_written))
        JSObject()
    }

    /** Hands the file written to an app for its `type`, allowed to read it. */
    @PluginMethod
    fun openAttachment(call: PluginCall) = work(call, R.string.opening_attachment) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", attachment(call.getString("id")!!, call.getString("name")!!))
        val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri, call.getString("type"))
        try {
            context.startActivity(intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (e: ActivityNotFoundException) {
            throw UserError(Language.speaking(context).getString(R.string.no_app_for_file))
        }
        JSObject()
    }

    /** Asks where to save the file written, offering its name, and copies it there: `saved`, the
     * file's name, or nothing when the user cancelled. */
    @PluginMethod
    fun saveAttachment(call: PluginCall) {
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("type"))
            .putExtra(Intent.EXTRA_TITLE, fileName(context, call.getString("name")!!))
        startActivityForResult(call, intent, "saveTo")
    }

    @ActivityCallback
    private fun saveTo(call: PluginCall?, result: ActivityResult) {
        waiting = false
        if (call == null) return
        val uri = result.data?.data ?: return call.resolve()
        work(call, R.string.saving_attachment) {
            val file = attachment(call.getString("id")!!, call.getString("name")!!)
            context.contentResolver.openOutputStream(uri, "wt")!!.use { out -> file.inputStream().use { it.copyTo(out) } }
            JSObject().put("saved", context.nameOf(uri))
        }
    }

    /** Offers what a plugin shares (docs/design/plugins/runtime.md#这台设备), its `title`, `text` and the files written (`files`,
     * each `{id, name, type}`), to the apps that take them, in the system's sheet: WebView has no Web Share. Answers as
     * the sheet goes, shared or not. */
    @PluginMethod
    fun share(call: PluginCall) {
        try {
            val files = call.getArray("files")!!.toList<JSONObject>()
            val uris = files.map { FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", attachment(it.getString("id"), it.getString("name"))) }
            val several = uris.size > 1
            val intent = Intent(if (several) Intent.ACTION_SEND_MULTIPLE else Intent.ACTION_SEND)
                .setType(if (uris.isEmpty()) "text/plain" else files.map { it.getString("type") }.distinct().singleOrNull() ?: "*/*")
            call.getString("title")?.let { intent.putExtra(Intent.EXTRA_SUBJECT, it).putExtra(Intent.EXTRA_TITLE, it) }
            // As ACTION_SEND_MULTIPLE has its extras: lists.
            call.getString("text")?.let { if (several) intent.putStringArrayListExtra(Intent.EXTRA_TEXT, arrayListOf(it)) else intent.putExtra(Intent.EXTRA_TEXT, it) }
            if (several) intent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris)) else uris.firstOrNull()?.let { intent.putExtra(Intent.EXTRA_STREAM, it) }
            uris.firstOrNull()?.let { first ->
                intent.clipData = ClipData.newRawUri(null, first).apply { uris.drop(1).forEach { addItem(ClipData.Item(it)) } }
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            // Not to NextTodo's own quick add, which takes no files of its own.
            val chooser = Intent.createChooser(intent, null)
                .putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(ComponentName(context, QuickAddActivity::class.java)))
            startActivityForResult(call, chooser, "shared")
        } catch (e: Exception) {
            val speaking = Language.speaking(context)
            call.reject(forUser(speaking, speaking.getString(R.string.sharing), e), kind(e), e)
        }
    }

    @ActivityCallback
    private fun shared(call: PluginCall?, result: ActivityResult) {
        waiting = false
        call?.resolve()
    }

    /** Puts `text` on the clipboard: WebView before Chromium 118 refuses a page's writes, even as the user taps. */
    @PluginMethod
    fun copy(call: PluginCall) = work(call, R.string.copying) {
        context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText(null, call.getString("text")))
        JSObject()
    }

    /** The text on the clipboard, for a plugin the user asked to read it (docs/design/plugins/runtime.md#这台设备): WebView
     * never lets a page read it. */
    @PluginMethod
    fun paste(call: PluginCall) {
        val clip = context.getSystemService(ClipboardManager::class.java).primaryClip
        // Its text only: not a file's content, which coerceToText would read.
        call.resolve(JSObject().apply { clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text?.let { put("text", it.toString()) } })
    }
}
