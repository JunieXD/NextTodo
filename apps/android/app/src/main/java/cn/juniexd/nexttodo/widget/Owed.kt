package cn.juniexd.nexttodo.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.glance.LocalContext
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.work.BackoffPolicy
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import cn.juniexd.nexttodo.RunLog
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update

/** The kinds of widgets, each with the receiver the home screen has them by. */
enum class Kind(val receiver: Class<out GlanceAppWidgetReceiver>, internal val widget: () -> GlanceAppWidget) {
    NEXT(NextWidgetReceiver::class.java, ::NextWidget),
    AGENDA(AgendaWidgetReceiver::class.java, ::AgendaWidget),
    WEEK(WeekWidgetReceiver::class.java, ::WeekWidget),
    TIMELINE(TimelineWidgetReceiver::class.java, ::TimelineWidget),
    MONTH(MonthWidgetReceiver::class.java, ::MonthWidget),
    CARD(CardWidgetReceiver::class.java, ::CardWidget),
}

/** Draws the widgets of `kinds` again, what they show having changed: owed to the home screen until they have been (`Owed`). */
internal suspend fun redraw(context: Context, vararg kinds: Kind) {
    val ids = kinds.associateWith { Widget.ids(context, it) }
    Owed.add(context, ids.values.flatten())
    for ((kind, its) in ids) draw(context, kind, its)
}

/** By their ids, not Glance's `updateAll`, which goes by the receivers it has heard from: not from one new in an update of the app
 * while its first widget waits for a card to be picked. */
private suspend fun draw(context: Context, kind: Kind, ids: List<Int>) {
    val home = AppWidgetManager.getInstance(context)
    for (id in ids) if (home.getAppWidgetInfo(id) != null) kind.widget().update(context, GlanceAppWidgetManager(context).getGlanceIdBy(id))
}

/** What a widget shows, and which drawing the home screen was owed of it as that was read. */
data class Drawing<T>(val shown: T, val owed: Int)

/** Which widgets the home screen is owed a drawing of. Drawing one takes a while, seconds for a card its plugin draws, and a phone
 * maker's system may freeze the app meanwhile, just left, or end it: Glance gives that drawing up, and with what is kept changing no
 * more, nothing had the widget drawn again (docs/android/widgets.md#画到桌面). So each is noted before it is drawn, till it is on
 * the home screen, and `OwedWorker` draws what was cut short. */
internal object Owed {
    private fun prefs(context: Context) = context.getSharedPreferences("widgets-owed", Context.MODE_PRIVATE)

    /** How many drawings were asked for: each goes by the number then, under its widget's id. */
    private const val COUNT = "count"
    private const val WORK = "widgets-owed"

    /** How long a drawing has before it is looked after, and between looks. */
    private const val LOOK_S = 15L

    /** How long after what a widget shows is composed it is surely handed over, which comes next, on the same thread. */
    private const val HANDED_MS = 1_000L

    /** Each time some are asked for in this process: a widget being drawn reads again what it shows, and which drawing that is. */
    val asked = MutableStateFlow(0)

    /** Notes the widgets `ids`, what they show kept before. */
    fun add(context: Context, ids: List<Int>) {
        if (ids.isEmpty()) return
        synchronized(this) {
            val n = prefs(context).getInt(COUNT, 0) + 1
            prefs(context).edit().putInt(COUNT, n).apply { for (id in ids) putInt("$id", n) }.apply()
            val request = OneTimeWorkRequestBuilder<OwedWorker>().setInitialDelay(LOOK_S, TimeUnit.SECONDS).setBackoffCriteria(BackoffPolicy.LINEAR, LOOK_S, TimeUnit.SECONDS).build()
            WorkManager.getInstance(context).enqueueUniqueWork(WORK, ExistingWorkPolicy.REPLACE, request)
        }
        asked.update { it + 1 }
    }

    /** Which drawing of the widget `id` is owed, 0 for none. */
    fun of(context: Context, id: Int) = prefs(context).getInt("$id", 0)

    /** Takes off drawing `n` of the widget `id`, or whichever there is, the widget gone. */
    @Synchronized
    fun settle(context: Context, id: Int, n: Int? = null) {
        val prefs = prefs(context)
        val owed = of(context, id)
        if (owed == 0 || n != null && n != owed) return
        prefs.edit().remove("$id").apply()
        if (prefs.all.keys == setOf(COUNT)) WorkManager.getInstance(context).cancelUniqueWork(WORK)
    }

    /** What the widget `id` shows now, `first` and then each of `changes`: a drawing owed is settled once handed over. */
    @Composable
    fun <T> shown(id: Int, first: Drawing<T>, changes: Flow<Drawing<T>>): T {
        val context = LocalContext.current
        val now by changes.collectAsState(first)
        val owed = now.owed
        LaunchedEffect(owed) {
            if (owed == 0) return@LaunchedEffect
            delay(HANDED_MS)
            settle(context, id, owed)
        }
        return now.shown
    }

    /** Draws the widgets still owed it; whether there were any. */
    internal suspend fun catchUp(context: Context): Boolean {
        val left = Kind.entries.associateWith { Widget.ids(context, it).filter { id -> of(context, id) != 0 } }.filterValues { it.isNotEmpty() }
        if (left.isEmpty()) return false
        RunLog.say("widgets drawn, cut short before: " + left.entries.joinToString { (kind, ids) -> "${kind.name.lowercase()} ${ids.size}" })
        for ((kind, ids) in left) draw(context, kind, ids)
        return true
    }
}

/** Looks after the drawings asked for a while ago (`Owed`), kept by the system through the app being frozen or ended. */
class OwedWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    // Drawn now, they are looked at once more; not for ever, should one fail to draw at all.
    override suspend fun doWork(): Result = if (Owed.catchUp(applicationContext) && runAttemptCount < TRIES) Result.retry() else Result.success()

    private companion object {
        const val TRIES = 3
    }
}
