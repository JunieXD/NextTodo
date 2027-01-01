package cn.juniexd.nexttodo.reminders

import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.animation.Crossfade
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.savedstate.SavedStateRegistry
import androidx.savedstate.SavedStateRegistryController
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import cn.juniexd.nexttodo.AppActivity
import cn.juniexd.nexttodo.Changes
import cn.juniexd.nexttodo.Language
import cn.juniexd.nexttodo.NextTodoPlugin
import cn.juniexd.nexttodo.R
import cn.juniexd.nexttodo.RunLog
import cn.juniexd.nexttodo.dateOf
import cn.juniexd.nexttodo.formatDate
import cn.juniexd.nexttodo.ui.LocalPalette
import cn.juniexd.nexttodo.ui.NextTodoTheme
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The reminder card (docs/android/reminders.md#弹窗提醒): a window over whatever is on screen, which needs only
 * the permission to draw over other apps; an activity started from the background would need HyperOS's
 * own permission too. It takes no focus, so touches around it and the back key go to the app below.
 * A reminder or a plugin's notification, or those come together, a row each. On the main thread.
 */
object Card {
    private val queue = mutableStateListOf<OnCard>()

    /** The card's window while it is open, what it composes in, and how to stop watching the reminders. */
    private class Open(val view: ComposeView, val owner: Owner, val unwatch: () -> Unit)

    private var window: Open? = null

    /** The tasks being done on the card: each stays its moment there, whatever comes meanwhile. */
    private val completing = mutableStateListOf<String>()

    /** When the card shows the reminders as of, which may wait for a start date: as of each new list,
     * past midnight say, and each time it opens. */
    private var now by mutableStateOf(LocalDateTime.now())

    /** Changes go on after the card has gone. */
    private val background = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** Shows `came` on the card, after those on it already; one of a task there takes the place of the one
     * before, as in the notification, and so does a plugin's of the same ID. */
    fun show(context: Context, came: List<OnCard>) {
        now = LocalDateTime.now()
        for (c in came) {
            val i = queue.indexOfFirst { same(it, c) }
            if (i < 0) queue.add(c) else if (c !is Reminder || c.task !in completing) queue[i] = c
        }
        if (queue.isNotEmpty() && window == null) {
            RunLog.say("the reminder card opens, ${queue.size} on it")
            open(Language.speaking(context.applicationContext))
        }
    }

    /** Whether `a` and `b` take each other's place: of a task, or a plugin's of the same ID. */
    private fun same(a: OnCard, b: OnCard) = when (a) {
        is Reminder -> b is Reminder && a.task == b.task
        is Reminders.Notice -> b is Reminders.Notice && a.key == b.key
    }

    /** Which it is, for the card to swap its content as another comes. */
    private fun keyOf(c: OnCard) = when (c) {
        is Reminder -> c.task
        is Reminders.Notice -> "notice ${c.key}"
    }

    private fun open(context: Context) {
        val owner = Owner()
        val view = ComposeView(context)
        view.setViewTreeLifecycleOwner(owner)
        view.setViewTreeSavedStateRegistryOwner(owner)
        view.setContent {
            NextTodoTheme {
                if (queue.isEmpty()) return@NextTodoTheme
                AnimatedContent(queue.singleOrNull(), contentKey = { it?.let(::keyOf) }, transitionSpec = { swap() }, label = "reminder") { one ->
                    CardSurface { if (one == null) Several(context) else One(context, one, Place.Alone(::close)) }
                }
            }
        }
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT,
        )
        params.gravity = Gravity.BOTTOM
        params.windowAnimations = android.R.style.Animation_InputMethod
        context.getSystemService(WindowManager::class.java).addView(view, params)
        window = Open(view, owner, Reminders.watch(context) { retain(context) })
    }

    /** `c` in its `place` on the card. */
    @Composable
    private fun One(context: Context, c: OnCard, place: Place) = when (c) {
        is Reminders.Notice -> NoticeContent(
            c,
            place,
            open = { url ->
                openNotice(context, url)
                close()
            },
            dismiss = {
                Reminders.dismiss(context, c)
                next(c)
            },
        )
        is Reminder -> ReminderContent(
            c,
            now,
            c.task in completing,
            place,
            open = {
                openTask(context, c.task)
                close()
            },
            complete = {
                completing += c.task
                complete(context, c)
                background.launch(Dispatchers.Main) {
                    delay(LINGER_MS)
                    next(c)
                }
            },
            snooze = {
                snooze(context, c, it)
                next(c)
            },
            move = {
                move(context, c)
                next(c)
            }.takeIf { c.completable },
            dismiss = {
                dismiss(context, c)
                next(c)
            },
        )
    }

    /** Those come together, a row each, one at a time opened; how many above, and what is done with all of them below. */
    @Composable
    private fun ColumnScope.Several(context: Context) {
        var opened by remember { mutableStateOf<String?>(null) }
        var snoozing by remember { mutableStateOf(false) }
        val tasks = queue.filterIsInstance<Reminder>()
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (snoozing) IconButton({ snoozing = false }) { Icon(painterResource(R.drawable.ic_back), stringResource(R.string.back)) }
            Text(
                if (snoozing) stringResource(R.string.snooze_all) else pluralStringResource(R.plurals.reminders_together, queue.size, queue.size),
                Modifier.weight(1f).padding(start = if (snoozing) 4.dp else 12.dp),
                fontSize = 17.sp,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurface,
            )
            CloseButton(::close)
        }
        // Half the screen's at most, the others scrolled to; less where what is below needs the room, on a phone on its side say.
        val half = (LocalConfiguration.current.screenHeightDp / 2).dp
        Column(Modifier.weight(1f, fill = false).padding(end = 4.dp).heightIn(max = half).verticalScroll(rememberScrollState())) {
            for (c in queue) key(keyOf(c)) { One(context, c, Place.Row(opened == keyOf(c) && !snoozing) { opened = keyOf(c) }) }
        }
        HorizontalDivider(Modifier.padding(top = 8.dp, bottom = 12.dp, end = 4.dp), color = MaterialTheme.colorScheme.outlineVariant)
        AnimatedContent(snoozing, Modifier.fillMaxWidth(), transitionSpec = { swap() }, label = "all") { s ->
            if (s) {
                SnoozeOptions(
                    { until ->
                        snoozing = false
                        // One done just now goes by itself.
                        for (r in tasks.filter { it.task !in completing }) {
                            snooze(context, r, until)
                            next(r)
                        }
                    },
                    null,
                )
                return@AnimatedContent
            }
            Row(Modifier.fillMaxWidth().padding(end = 8.dp)) {
                TextButton({
                    for (c in queue.toList()) if (c is Reminder) dismiss(context, c) else if (c is Reminders.Notice) Reminders.dismiss(context, c)
                    close()
                }) { Text(stringResource(R.string.got_it_all)) }
                Spacer(Modifier.weight(1f))
                if (tasks.size > 1) FilledTonalButton({ snoozing = true }) { Text(stringResource(R.string.snooze_all)) }
            }
        }
    }

    private fun next(c: OnCard) {
        queue.removeAll { same(it, c) }
        if (c is Reminder) completing -= c.task
        if (queue.isEmpty()) close()
    }

    /** Keeps the card as the reminders are: takes off what is done, deleted, moved or put off since,
     * from the notification, the widget or the app, and shows the rest as they are now, waiting for
     * another task say. Done once more from the card, a repeating task would move on twice; one that
     * has come to wait would skip what the app asks first. A plugin's notification goes as its plugin
     * cancels it, schedules it anew or is turned off, and shows as it is now, its content hidden say. */
    private fun retain(context: Context) {
        now = LocalDateTime.now()
        for (i in queue.indices.reversed()) {
            when (val c = queue[i]) {
                is Reminder -> {
                    // Of the same time: the next may have a reminder at the same moment.
                    val r = Reminders.shown(context, c.task, c.at)?.takeIf { it.occurrence == c.occurrence }
                    if (r != null) queue[i] = r else if (c.task !in completing) queue.removeAt(i)
                }
                is Reminders.Notice -> {
                    val n = Reminders.notice(context, c.key, c.made)
                    if (n != null) queue[i] = n else queue.removeAt(i)
                }
            }
        }
        if (queue.isEmpty()) close()
    }

    /** Takes the card away, and every reminder on it. */
    fun close() {
        val open = window ?: return
        open.view.context.getSystemService(WindowManager::class.java).removeView(open.view)
        open.owner.destroy()
        open.unwatch()
        window = null
        queue.clear()
        completing.clear()
    }

    /** Puts `r` off `until` (ms), on the user's other devices too. */
    fun snooze(context: Context, r: Reminder, until: Long) {
        Reminders.snooze(context, r, until)
        background.launch { Changes.handle(context, r, until) }
    }

    /** “知道了”, on the user's other devices too. */
    fun dismiss(context: Context, r: Reminder) {
        Reminders.dismiss(context, r)
        background.launch { Changes.handle(context, r, null) }
    }

    /** Moves `r`'s task to be due tomorrow, by the app's page, which has the rules (docs/android/reminders.md#弹窗提醒);
     * the reminder handled here, as with “知道了”, the list the page hands over next being without it. */
    fun move(context: Context, r: Reminder) {
        Reminders.dismiss(context, r)
        background.launch { NextTodoPlugin.move(context, r.task, r.occurrence, LocalDate.now().plusDays(1)) }
    }

    /** Marks `r`'s task done, as the notification's “完成” does. */
    fun complete(context: Context, r: Reminder) {
        Reminders.withdraw(context, r.task)
        background.launch {
            val outcome = Changes.complete(context, r.task, r.title, r.occurrence)
            if (outcome is Changes.Outcome.Refused) withContext(Dispatchers.Main) { Toast.makeText(context, outcome.message, Toast.LENGTH_LONG).show() }
        }
    }

    fun openTask(context: Context, task: String) {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("nexttodo://task/$task"), context, AppActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    /** Opens `url`, a plugin's notification's or its button's, as tapping it in the notification does: the app
     * hands it to the plugin's background. */
    private fun openNotice(context: Context, url: String) {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url), context, AppActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    /** What a window outside any activity needs to compose in. */
    private class Owner : SavedStateRegistryOwner {
        private val registry = LifecycleRegistry(this)
        private val savedState = SavedStateRegistryController.create(this)
        override val lifecycle: Lifecycle get() = registry
        override val savedStateRegistry: SavedStateRegistry get() = savedState.savedStateRegistry

        init {
            savedState.performRestore(null)
            registry.currentState = Lifecycle.State.RESUMED
        }

        fun destroy() {
            registry.currentState = Lifecycle.State.DESTROYED
        }
    }
}

/** The reminder card opened from “稍后提醒” on a notification, at its options: by the user's tap, so
 * it needs no permission. Over the app in use; tapping outside or back closes it, putting nothing off. */
class SnoozeActivity : ComponentActivity() {
    private var unwatch = {}

    override fun attachBaseContext(base: Context) = super.attachBaseContext(Language.speaking(base))

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val uri = intent.data!!
        // Opened from the task's notification, which says which of its reminders it shows.
        val task = uri.lastPathSegment!!
        var r by mutableStateOf(Reminders.notified(this, task)?.let { Reminders.shown(this, task, it) } ?: return finish())
        var now by mutableStateOf(LocalDateTime.now())
        var completing by mutableStateOf(false)
        // As the card: gone once done, deleted, moved or put off meanwhile, from the notification say;
        // shown as it is now otherwise.
        unwatch = Reminders.watch(this) {
            now = LocalDateTime.now()
            val current = Reminders.shown(this, r.task, r.at)?.takeIf { it.occurrence == r.occurrence }
            if (current != null) r = current else if (!completing) finish()
        }
        setContent {
            NextTodoTheme {
                CardSurface {
                    ReminderContent(
                        r,
                        now,
                        completing,
                        Place.Alone(::finish),
                        snoozeFirst = true,
                        open = {
                            Card.openTask(this@SnoozeActivity, r.task)
                            finish()
                        },
                        complete = {
                            completing = true
                            Card.complete(applicationContext, r)
                            lifecycleScope.launch {
                                delay(LINGER_MS)
                                finish()
                            }
                        },
                        snooze = {
                            Card.snooze(applicationContext, r, it)
                            finish()
                        },
                        move = {
                            Card.move(applicationContext, r)
                            finish()
                        }.takeIf { r.completable },
                        dismiss = {
                            Card.dismiss(applicationContext, r)
                            finish()
                        },
                    )
                }
            }
        }
        // After the content: a floating window takes its size from the theme until then.
        window.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.WRAP_CONTENT)
        window.setGravity(Gravity.BOTTOM)
    }

    override fun onDestroy() {
        unwatch()
        super.onDestroy()
    }

    /** “稍后提醒” on another notification while this is open: that reminder instead. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        recreate()
    }
}

/** How long a task done stays on the card, as in the app (`apps/web/src/views/marks.tsx`). */
private const val LINGER_MS = 1200L

/** Swaps what the card shows, its size changed at once: the card's window is as big as the card, and
 * resized a frame at a time it jumped up and down on HyperOS (reported 2026-12-03). */
private fun <S> AnimatedContentTransitionScope<S>.swap(): ContentTransform =
    fadeIn(tween(220, delayMillis = 90)) togetherWith fadeOut(tween(90)) using SizeTransform { _, _ -> snap() }

/** Where something is on the card: alone, with the × that `close`s it; or a row among several, `opened` by a `press`, what can be done
 * with it then below it. */
private sealed interface Place {
    class Alone(val close: () -> Unit) : Place

    class Row(val opened: Boolean, val press: () -> Unit) : Place
}

@Composable
private fun CardSurface(content: @Composable ColumnScope.() -> Unit) = Surface(
    Modifier.fillMaxWidth().padding(12.dp),
    shape = RoundedCornerShape(28.dp),
    color = MaterialTheme.colorScheme.surfaceContainerHigh,
    shadowElevation = 6.dp,
) { Column(Modifier.padding(start = 12.dp, end = 8.dp, top = 8.dp, bottom = 16.dp), content = content) }

@Composable
private fun CloseButton(close: () -> Unit) = IconButton(close) { Icon(painterResource(R.drawable.ic_close), stringResource(R.string.close)) }

/** What is in `place`: its `lead`, `text`, which `open`s it, but for a row not opened yet, and below them, once it is, its `buttons`. */
@Composable
private fun Placed(place: Place, lead: @Composable () -> Unit, text: @Composable ColumnScope.() -> Unit, open: () -> Unit, buttons: @Composable () -> Unit) {
    val opened = place !is Place.Row || place.opened
    val ground by animateColorAsState(if (place is Place.Row && opened) MaterialTheme.colorScheme.surfaceContainerHighest else Color.Transparent, label = "row")
    Column(if (place is Place.Row) Modifier.clip(RoundedCornerShape(16.dp)).background(ground) else Modifier) {
        Row(verticalAlignment = Alignment.Top) {
            lead()
            Column(
                Modifier.weight(1f)
                    .clip(RoundedCornerShape(12.dp))
                    .clickable(onClick = if (place is Place.Row && !opened) place.press else open)
                    .padding(horizontal = 4.dp, vertical = if (place is Place.Row) 6.dp else 10.dp),
                content = text,
            )
            if (place is Place.Alone) CloseButton(place.close)
        }
        if (!opened) return@Column
        Spacer(Modifier.height(if (place is Place.Row) 4.dp else 12.dp))
        buttons()
        if (place is Place.Row) Spacer(Modifier.height(12.dp))
    }
}

/** The size of a title, smaller in a row. */
private val Place.title get() = if (this is Place.Row) 15.sp else 17.sp

/** `r` in its `place` on the card, as of `now`, or `done` there: “完成” or, for one that waits, “打开”, and “稍后提醒”,
 * whose options it can open at (`snoozeFirst`), with `move` below them should its task be one to move.
 * `dismiss` lets the reminder and its notification go. */
@Composable
private fun ReminderContent(
    r: Reminder,
    now: LocalDateTime,
    done: Boolean,
    place: Place,
    snoozeFirst: Boolean = false,
    open: () -> Unit,
    complete: () -> Unit,
    snooze: (until: Long) -> Unit,
    move: (() -> Unit)?,
    dismiss: () -> Unit,
) {
    val opened = place !is Place.Row || place.opened
    // A row opened again starts from its buttons.
    var snoozing by remember(opened) { mutableStateOf(snoozeFirst) }
    val ready = r.ready(now)
    val titleColor by animateColorAsState(if (done) MaterialTheme.colorScheme.outline else MaterialTheme.colorScheme.onSurface, label = "title")
    Placed(
        place,
        lead = {
            Crossfade(snoozing, label = "lead") { s ->
                if (s) {
                    IconButton({ snoozing = false }) { Icon(painterResource(R.drawable.ic_back), stringResource(R.string.back)) }
                } else if (ready) {
                    // As in the app's lists, the circle ticks it off.
                    val label = stringResource(R.string.complete)
                    IconButton(complete, Modifier.semantics { contentDescription = label }, enabled = !done) { Check(true, done, Modifier) }
                } else {
                    Check(false, done, Modifier.padding(12.dp))
                }
            }
        },
        text = {
            Text(
                r.title,
                fontSize = place.title,
                fontWeight = FontWeight.SemiBold,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                color = titleColor,
                textDecoration = if (done) TextDecoration.LineThrough else null,
            )
            Text(r.meta(LocalContext.current, now), fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (opened) r.note?.let { Text(it, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis) }
        },
        open,
    ) {
        // The card grows or shrinks to what takes the place of what was there.
        AnimatedContent(snoozing, Modifier.fillMaxWidth(), transitionSpec = { swap() }, label = "actions") { s ->
            if (s) {
                SnoozeOptions(snooze, move)
                return@AnimatedContent
            }
            Row(Modifier.fillMaxWidth().padding(end = 8.dp), Arrangement.spacedBy(8.dp)) {
                TextButton(dismiss, enabled = !done) { Text(stringResource(R.string.got_it)) }
                Spacer(Modifier.weight(1f))
                FilledTonalButton({ snoozing = true }, enabled = !done) { Text(stringResource(R.string.snooze)) }
                if (ready) {
                    Button(complete, enabled = !done) { Text(stringResource(R.string.complete)) }
                } else {
                    Button(open) { Text(stringResource(R.string.open)) }
                }
            }
        }
    }
}

/** Plugin notification `n` in its `place` on the card: whose it is and what it says, “知道了”, and its buttons
 * or “打开”. `open` opens its page by the address it or a button has, as the notification does; `dismiss` lets it
 * go. Buttons as long as the plugin wrote them end in an ellipsis. */
@Composable
private fun NoticeContent(n: Reminders.Notice, place: Place, open: (url: String) -> Unit, dismiss: () -> Unit) {
    val row = place is Place.Row
    val said = @Composable { text: String, size: TextUnit, lines: Int -> Text(text, fontSize = size, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = lines, overflow = TextOverflow.Ellipsis) }
    Placed(
        place,
        lead = { if (row) Icon(painterResource(R.drawable.ic_puzzle), null, Modifier.padding(12.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant) },
        text = {
            if (!row) n.from?.let { said(it, 12.sp, 1) }
            Text(n.title, fontSize = place.title, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis, color = MaterialTheme.colorScheme.onSurface)
            if (place is Place.Row && !place.opened) {
                listOfNotNull(n.from, n.body.ifEmpty { null }).joinToString(" · ").ifEmpty { null }?.let { said(it, 13.sp, 1) }
            } else {
                if (row) n.from?.let { said(it, 13.sp, 1) }
                if (n.body.isNotEmpty()) said(n.body, 13.sp, 3)
            }
        },
        open = { open(n.open) },
    ) {
        Row(Modifier.fillMaxWidth().padding(end = 8.dp), Arrangement.spacedBy(8.dp)) {
            TextButton(dismiss) { Text(stringResource(R.string.got_it)) }
            Row(Modifier.weight(1f), Arrangement.spacedBy(8.dp, Alignment.End)) {
                val actions = n.actions?.let { a -> (0 until a.length()).map(a::getJSONObject) }.orEmpty()
                if (actions.isEmpty()) Button({ open(n.open) }) { Text(stringResource(R.string.open)) }
                for ((i, a) in actions.withIndex()) {
                    val label = @Composable { Text(a.getString("title"), maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    val tap = { open(a.getString("open")) }
                    if (i == actions.lastIndex) Button(tap, Modifier.weight(1f, fill = false)) { label() } else FilledTonalButton(tap, Modifier.weight(1f, fill = false)) { label() }
                }
            }
        }
    }
}

/** The circle of a task, as in the app's lists: done, a tick on a filled circle; waiting, in grey. */
@Composable
private fun Check(ready: Boolean, done: Boolean, modifier: Modifier) {
    val primary = MaterialTheme.colorScheme.primary
    Crossfade(done, modifier.size(24.dp), label = "check") { d ->
        if (d) {
            Image(painterResource(R.drawable.ic_widget_dot), stringResource(R.string.done), colorFilter = ColorFilter.tint(primary))
            Image(painterResource(R.drawable.ic_widget_tick), null, colorFilter = ColorFilter.tint(MaterialTheme.colorScheme.onPrimary))
        } else {
            Image(painterResource(R.drawable.ic_widget_check), null, colorFilter = ColorFilter.tint(if (ready) primary else LocalPalette.current.rail))
        }
    }
}

/** How long the usual choices put a reminder off, in minutes. */
private val USUAL = listOf(15, 30, 60, 180)

/** How long to put a reminder off: the usual choices, after the one last set by hand should that be another, 09:00 tomorrow,
 * or a number of minutes or hours, up to a day; below the choices, past a line, `move` to tomorrow, with the day on the right,
 * as on the desktop's card. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SnoozeOptions(snooze: (until: Long) -> Unit, move: (() -> Unit)?) {
    val context = LocalContext.current
    val last = remember { Reminders.lastSnooze(context) }
    var custom by remember { mutableStateOf(false) }
    var hours by remember { mutableStateOf(last != null && last >= 60) }
    var minutes by remember { mutableIntStateOf(last?.takeIf { it < 60 } ?: 10) }
    var hourCount by remember { mutableIntStateOf(last?.takeIf { it >= 60 }?.div(60) ?: 2) }
    val later = { m: Int -> snooze(System.currentTimeMillis() + m * 60_000L) }
    AnimatedContent(custom, Modifier.fillMaxWidth(), transitionSpec = { swap() }, label = "snooze") { c ->
        if (!c) {
            Column {
                FlowRow(Modifier.padding(horizontal = 12.dp), Arrangement.spacedBy(8.dp), Arrangement.spacedBy(8.dp)) {
                    for (minutes in listOfNotNull(last?.takeIf { it !in USUAL }) + USUAL) {
                        val label = if (minutes < 60) pluralStringResource(R.plurals.minutes, minutes, minutes) else pluralStringResource(R.plurals.hours, minutes / 60, minutes / 60)
                        FilledTonalButton({ later(minutes) }) { Text(label) }
                    }
                    FilledTonalButton({ snooze(LocalDate.now().plusDays(1).atTime(9, 0).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()) }) {
                        Text(stringResource(R.string.snooze_tomorrow))
                    }
                    FilledTonalButton({ custom = true }) { Text(stringResource(R.string.custom)) }
                }
                if (move != null) MoveRow(move)
            }
            return@AnimatedContent
        }
        Column {
            Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                if (hours) Stepper(hourCount, 1..24, 1) { hourCount = it } else Stepper(minutes, 5..55, 5) { minutes = it }
                Spacer(Modifier.weight(1f))
                Segmented(listOf(stringResource(R.string.minutes_unit), stringResource(R.string.hours_unit)), if (hours) 1 else 0) { hours = it == 1 }
            }
            Spacer(Modifier.height(12.dp))
            Row(Modifier.fillMaxWidth().padding(end = 8.dp), Arrangement.End) {
                Button({
                    val m = if (hours) hourCount * 60 else minutes
                    Reminders.keepSnooze(context, m)
                    later(m)
                }) { Text(stringResource(R.string.ok)) }
            }
        }
    }
}

/** “改期到明天”, a row as the app's menus have, past a line. */
@Composable
private fun MoveRow(move: () -> Unit) {
    val context = LocalContext.current
    val (today, tomorrow) = LocalDate.now().let { it to it.plusDays(1) }
    Column(Modifier.padding(top = 12.dp, end = 8.dp)) {
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        Row(
            Modifier.padding(top = 8.dp).fillMaxWidth().height(48.dp).clip(RoundedCornerShape(12.dp)).clickable(onClick = move).padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(painterResource(R.drawable.ic_calendar_arrow_right), null, Modifier.size(20.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.width(12.dp))
            Text(stringResource(R.string.move_tomorrow), Modifier.weight(1f), fontSize = 15.sp, color = MaterialTheme.colorScheme.onSurface)
            Text("${context.dateOf(tomorrow, today)} ${context.formatDate("EEE", tomorrow)}", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

/** A number with − and + beside it, each greyed at its end of `range`. */
@Composable
private fun Stepper(value: Int, range: IntRange, step: Int, change: (Int) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        IconButton({ change(value - step) }, enabled = value - step >= range.first) { Icon(painterResource(R.drawable.ic_minus), stringResource(R.string.decrease)) }
        Text("$value", Modifier.width(40.dp), fontSize = 17.sp, textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.onSurface)
        IconButton({ change(value + step) }, enabled = value + step <= range.last) { Icon(painterResource(R.drawable.ic_add), stringResource(R.string.increase)) }
    }
}

/** A segmented control of a few `items`, `picked` one of them. */
@Composable
private fun Segmented(items: List<String>, picked: Int, pick: (Int) -> Unit) {
    Row(Modifier.clip(RoundedCornerShape(10.dp)).background(MaterialTheme.colorScheme.surfaceContainer).padding(2.dp)) {
        items.forEachIndexed { i, item ->
            val background by animateColorAsState(if (i == picked) LocalPalette.current.segOn else MaterialTheme.colorScheme.surfaceContainer, label = "segment")
            Text(
                item,
                Modifier.clip(RoundedCornerShape(8.dp))
                    .background(background)
                    .clickable { pick(i) }
                    .padding(horizontal = 14.dp, vertical = 6.dp),
                fontSize = 14.sp,
                fontWeight = FontWeight.Medium,
                color = MaterialTheme.colorScheme.onSurface,
            )
        }
    }
}
