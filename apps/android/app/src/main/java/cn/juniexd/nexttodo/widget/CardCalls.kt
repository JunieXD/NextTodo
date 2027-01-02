package cn.juniexd.nexttodo.widget

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.SystemClock
import androidx.work.CoroutineWorker
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import cn.juniexd.nexttodo.BackPage
import cn.juniexd.nexttodo.Language
import cn.juniexd.nexttodo.NextTodoPlugin
import cn.juniexd.nexttodo.R
import cn.juniexd.nexttodo.RunLog
import com.getcapacitor.JSObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** What plugins' cards on the home screen want of the page (docs/android/widgets.md#卡片上的按钮): their plugins' backgrounds to do
 * as a button tapped says or to bring the cards up to date, a task marked done, or what the cards are drawn with. Each goes to the
 * app's page or, that not running, to the one with no window. On the main thread, but for what others call. */
internal object CardCalls {
    /** Those under way, each by the number the page knows it by: over once the page says so, with why it isn't done, if it isn't. */
    private val going = ConcurrentHashMap<Int, CompletableDeferred<String?>>()
    private val last = AtomicInteger()

    /** What the button each widget shows as busy does, by its id. */
    private val busy = ConcurrentHashMap<Int, CardButton.Does>()

    /** How long a tap may take before its button shows it. */
    private const val SOON_MS = 350L

    /** How long one is waited for, less than the system lets a broadcast take; and how much of that the page has. */
    private const val MOST_MS = 9_000L
    private const val PAGE_MS = 8_000L

    fun busy(widget: Int): CardButton.Does? = busy[widget]

    /** Whether any is under way. */
    val waiting get() = going.isNotEmpty()

    /** The cards the widgets show have changed: none waits any longer. */
    fun answered() = busy.clear()

    /** Call `id` is done with, or `error` says why it isn't done. */
    fun done(id: Int, error: String?) = going.remove(id)?.complete(error)

    /** What tapping the button of `plugin`'s card `card` on `widget` that `does` something sends. */
    fun intent(context: Context, widget: Int, plugin: String, card: String, does: CardButton.Tapped): PendingIntent {
        // The address tells one button's from another's, which would otherwise be one `PendingIntent`.
        val at = Uri.Builder().scheme("nexttodo").authority("tap").appendPath("$widget").appendPath(plugin).appendPath(card)
        when (does) {
            is CardButton.Act -> at.appendQueryParameter(ACTION, does.action)
            is CardButton.Done -> at.appendQueryParameter(DONE, does.task).apply { does.due?.let { appendQueryParameter(DUE, it) } }
        }
        val intent = Intent(context, CardTapReceiver::class.java).setData(at.build()).addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE)
    }

    /** The button at `at`, as `intent` has it, tapped. */
    suspend fun tap(context: Context, at: Uri) {
        val (id, plugin, card) = at.pathSegments
        val widget = id.toInt()
        val does = at.getQueryParameter(DONE)?.let { CardButton.Done(it, at.getQueryParameter(DUE)) } ?: CardButton.Act(at.getQueryParameter(ACTION)!!)
        val turning = CoroutineScope(Dispatchers.Main).launch {
            delay(SOON_MS)
            busy[widget] = does
            redraw(context, Kind.CARD)
        }
        val wanted = when (does) {
            is CardButton.Act -> heard(plugin, "card.action", JSObject().put("card", card).put("action", does.action))
            is CardButton.Done -> JSObject().put("plugin", plugin).put("done", does.task).put("due", does.due)
        }
        val error = call(context, wanted)
        turning.cancel()
        if (busy.remove(widget, does)) redraw(context, Kind.CARD)
        error?.let { Widget.toast(context, it) }
    }

    /** The circle of `row` tapped, which its plugin hears as `action`: it shows turned at once, till its card comes back or this is over. */
    suspend fun turn(context: Context, row: CardRow, action: String) = withContext(Dispatchers.Main) {
        Widget.turning(context, row, true)
        val error = try {
            call(context, heard(row.plugin, "card.action", JSObject().put("card", row.card).put("action", action).put("item", row.id)))
        } finally {
            Widget.turning(context, row, false)
        }
        error?.let { Widget.toast(context, it) }
    }

    private const val ACTION = "action"
    private const val DONE = "done"
    private const val DUE = "due"

    /** Has those of `plugins` with cards on the home screen bring them up to date. */
    suspend fun refresh(context: Context, plugins: Collection<String>) = withContext(Dispatchers.Main) {
        for (plugin in Cards.acting(context).intersect(plugins.toSet())) call(context, heard(plugin, "card.refresh"))
    }

    /** Has the page hand the widgets what they show and what they draw it with. */
    suspend fun handOver(context: Context) = withContext(Dispatchers.Main) { call(context, JSObject()) }

    /** That `plugin`'s background is to hear `event`, an event of the plugins' interface. */
    private fun heard(plugin: String, event: String, value: JSObject? = null) = JSObject().put("plugin", plugin).put("event", event).put("value", value)

    /** Asks the page for `call` and waits till that is done; why it isn't, as the page says, or for all that is known here. */
    private suspend fun call(context: Context, call: JSObject): String? {
        val start = SystemClock.elapsedRealtime()
        val id = last.incrementAndGet()
        val done = CompletableDeferred<String?>()
        going[id] = done
        call.put("id", id).put("until", System.currentTimeMillis() + PAGE_MS)
        // The one with no window, while it is there: it has the backgrounds till it goes.
        val there = !BackPage.there && NextTodoPlugin.awake() && NextTodoPlugin.cardCall(call)
        if (!there) BackPage.call(context, call)
        try {
            withTimeoutOrNull(MOST_MS) { done.await() }
        } finally {
            // Also with the work it was asked for by stopped.
            going.remove(id)
            if (!waiting) BackPage.rest()
        }
        val what = if (call.has("done")) "a task marked done" else call.getString("event") ?: "cards handed over"
        val outcome = if (!done.isCompleted) "not over" else if (done.await() == null) "done" else "turned down"
        RunLog.say("$what, in ${if (there) "the app's page" else "the page with no window"}: $outcome in ${SystemClock.elapsedRealtime() - start} ms")
        return if (done.isCompleted) done.await() else Language.speaking(context).getString(R.string.card_late)
    }
}

/** A button of a plugin's card tapped. */
class CardTapReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val pending = goAsync()
        CoroutineScope(Dispatchers.Main).launch {
            try {
                CardCalls.tap(context.applicationContext, intent.data!!)
            } finally {
                pending.finish()
            }
        }
    }
}

/** Has plugins whose notifications came due bring their cards on the home screen up to date: the end of what a card tells of,
 * say. By the system's work, for it to be done should the app be frozen or ended meanwhile. */
class CardRefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        CardCalls.refresh(applicationContext, inputData.getStringArray(PLUGINS)!!.toList())
        return Result.success()
    }

    companion object {
        private const val PLUGINS = "plugins"

        fun enqueue(context: Context, plugins: Set<String>) {
            if (Cards.acting(context).none(plugins::contains)) return
            WorkManager.getInstance(context).enqueue(OneTimeWorkRequestBuilder<CardRefreshWorker>().setInputData(workDataOf(PLUGINS to plugins.toTypedArray())).build())
        }
    }
}
