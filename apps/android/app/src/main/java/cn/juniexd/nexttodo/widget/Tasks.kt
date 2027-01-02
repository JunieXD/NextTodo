package cn.juniexd.nexttodo.widget

import android.content.Context
import android.graphics.Typeface
import android.os.SystemClock
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.ColorFilter
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalSize
import androidx.glance.action.Action
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.itemsIndexed
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ColumnScope
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextDecoration
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import cn.juniexd.nexttodo.Changes
import cn.juniexd.nexttodo.Occurrence
import cn.juniexd.nexttodo.R
import cn.juniexd.nexttodo.Server
import kotlinx.coroutines.delay
import org.json.JSONObject

/** Lower than this, a task takes a line, its folder left out: on most home screens, under three rows,
 * which the 4×2 a widget starts as is. So does it at any height with tasks in their folders' colours. */
private val COMPACT_BELOW = 260.dp

/** Narrower than this, a cell on most phones and two on some, a row is the title alone, which opens the
 * task: a deadline would leave the title nothing; nor does a header fit. */
internal val TINY_BELOW = 130.dp

/** Narrower than this, a cell, a title leaves two or three characters: too few to tell which task a
 * circle would complete. Not `TINY_BELOW`: Android has two cells about 130dp across, some home screens
 * less (#44). */
private val NO_CIRCLE_BELOW = 100.dp

/** How large what a row says beside its title and under it is. */
private const val SMALL = 12f

/** How much of a title what is beside it leaves, in times the size of its letters: enough to read it by, or for when it is due written short the
 * least to tell it by, two or three characters and “…”. */
private const val READ = 6f
private const val LEAST = 3.5f

/** How far the content keeps from the widget's sides, less in one a cell wide, and from its top. Inside what is tapped there:
 * the widget leaves no gap, which HyperOS's launcher would give to whichever action it picks
 * (docs/android/widgets.md#小组件). */
internal val EDGE = 14.dp
internal val TOP = 10.dp

@Composable
internal fun edge() = if (LocalSize.current.width < NO_CIRCLE_BELOW) 8.dp else EDGE

/** What a list is like: with `circles`, which tick its tasks off; when one is due is said `under` its title, with its folder, where tasks take two lines. */
internal enum class Style(val circles: Boolean, val under: Boolean) { NEXT(true, true), AGENDA(false, false), DAY(true, false) }

/** `listing` in the rest of the column, laid out for the `room` there is; a tap beside the tasks `opens`. Of a plugin's card, that is `of`. */
@Composable
internal fun ColumnScope.Tasks(context: Context, listing: Listing, look: Look, style: Style, room: Dp, opens: Action, of: Page? = null) {
    val size = LocalSize.current
    val colors = LocalColors.current
    val edge = edge()
    val scale = look.scale
    val tiny = size.width < TINY_BELOW
    val tasks = listing.tasks
    val card = of?.takeIf { it.plugin != null }?.let { Listed(it, Cards.acts(context, it.plugin!!)) }
    val indent = if (style.circles && size.width >= NO_CIRCLE_BELOW) CIRCLE else 0.dp
    // The grey circle of what can't be done now tells no folder; nor has a card's row one.
    val told = style.circles && tasks.none { it.card != null } && tasks.all { it.path == "/" || it.circle != Ring.DASHED } && colors.byFolder(tasks.map { it.path })
    val compact = tiny || look.oneLine(size.height < COMPACT_BELOW || told)
    val wide = size.width - edge * 2 - indent
    val rows = listing.groups.map { group -> group to group.tasks.mapIndexed { i, task -> Laid(context, task, wide, indent, compact, tiny, style, i == 0, scale, colors) } }
    // How many more, in short where there is no room for it whole.
    val more = listing.more?.let { whole -> (if (wide(context, whole, MORE_SP * scale, colors.face()) <= wide) whole else "+${listing.rest}").let { it to fitting(context, it, MORE_SP * scale, colors.face(), wide) } }
    val lines = titleLines(
        rows.flatMap { (group, laid) -> listOfNotNull(group.title?.let { dayRow(context, it, scale) }) + laid.map { it.row } } + listOfNotNull(more?.let { (text, sp) -> moreRow(context, text, sp, scale) }),
        room,
        scale,
    )
    // Under the list, all the rest of the widget, so that a tap below the last task opens the app:
    // beside the list rather than around it, whose actions it would take.
    Box(GlanceModifier.defaultWeight().fillMaxWidth()) {
        Box(GlanceModifier.fillMaxSize().clickable(opens)) {}
        LazyColumn(GlanceModifier.fillMaxWidth()) {
            var at = 0
            for ((group, laid) in rows) {
                group.title?.let {
                    item { DayTitle(context, it, group.overdue, scale) }
                    at++
                }
                val first = at
                itemsIndexed(laid) { i, row -> TaskItem(context, row, lines[first + i], edge, indent, scale, card) }
                at += laid.size
            }
            more?.let { (text, sp) -> item { More(text, sp, tasks.isEmpty(), edge, indent, scale, opens) } }
        }
    }
}

/** The card of a plugin that rows are of, and whether the plugin has a background, to turn them. */
private class Listed(val page: Page, val acts: Boolean)

/** How a task's row is laid out, `wide` for what it says: what is beside its title leaves that enough (`READ`, `LEAST`). When it is due goes
 * there, whole, or short; or else under it, before its folder. In the narrowest, `tiny`, the title is alone. */
private class Laid(context: Context, val task: Task, wide: Dp, indent: Dp, compact: Boolean, tiny: Boolean, style: Style, val first: Boolean, scale: Float, colors: Colors) {
    val step: String?
    val badges: List<Badge>
    val beside: String?
    val folder: String?
    val under: String?

    /** Whether the folder is whole beside that. */
    val folderFits: Boolean

    /** Whether, there or there, it says that it is later than a task after it. */
    val warns: Boolean

    /** The space over and under what it says: with a circle, as much as that takes, for a tap there too to open the task. */
    val space: Dp
    val row: ListRow

    init {
        val (plain, medium) = colors.face() to colors.face(colors.medium)
        val title = wide(context, task.title, TITLE_SIZE * scale, plain)
        var left = wide
        fun spare(letters: Float) = left - minOf(title, em(context, TITLE_SIZE * scale) * letters)
        fun takes(space: Dp, letters: Float) = (spare(letters) >= space).also { if (it) left -= space }
        val said = { text: String, space: Dp -> taken(context, text, space, scale, plain) }
        val warning = taken(context, task.late, 6.dp, scale, medium)
        val whole = listOfNotNull(task.also, task.due?.text).joinToString(" · ").ifEmpty { null }
        val short = task.due?.short
        beside = if (tiny || !compact && style.under) null else listOf(whole to READ, short to LEAST).firstOrNull { (text, letters) -> text != null && takes(said(text, 8.dp) + warning, letters) }?.first
        // Under it, each as wide as the last but less: at last without the warning.
        val lines = if (tiny || beside != null) emptyList() else listOf(whole to warning, task.due?.text to warning, short to warning, short to 0.dp)
        val line = lines.firstOrNull { (text, warning) -> text != null && said(text, 0.dp) + warning <= wide - 1.dp }
        under = line?.first
        warns = task.late != null && (beside != null || line != null && line.second > 0.dp)
        // With two letters at least before when it is due.
        val before = wide - 2.dp - (if (under == null) 0.dp else said(" · $under", 0.dp) + if (warns) warning else 0.dp)
        folder = task.folder?.takeIf { !compact && minOf(said(it, 0.dp), said("…", 0.dp) + em(context, SMALL * scale) * 2) <= before }
        folderFits = folder == null || said(folder, 0.dp) <= before
        step = task.step?.takeIf { !tiny && takes(said(it, 6.dp), READ) }
        badges = if (tiny) emptyList() else fitting(context, task.badges, minOf(left / 2, spare(READ)), scale, medium)
        left -= badges.fold(0.dp) { sum, b -> sum + badgeWide(context, b, scale, medium) }
        val line1 = maxOf(
            high(context, task.title, TITLE_SIZE * scale, plain, left),
            listOfNotNull(step, beside).maxOfOrNull { high(context, it, SMALL * scale, plain) } ?: 0.dp,
            badges.maxOfOrNull { high(context, it.text, SMALL * scale, medium) + BADGE_AROUND * 2 } ?: 0.dp,
        )
        val text = line1 + (listOfNotNull(folder, under).maxOfOrNull { high(context, it, SMALL * scale, plain) } ?: 0.dp)
        val divider = if (first) 0.dp else 1.dp
        val around = (if (!compact) 8.dp else if (style.circles) 7.dp else 6.dp) * scale
        // A little more than the circle takes, each a whole number of pixels in the end.
        space = if (indent > 0.dp) maxOf(around, (CIRCLE + 1.dp - divider - text) / 2) else around
        row = ListRow(text + space * 2 + divider, task.title, left)
    }
}

/** A task, its title on up to `lines`; one ticked off is shown done, while it is being completed. The circle completes it;
 * the rest of the item, the line above it too, opens it. The two are side by side in the tree, the circle
 * drawn over the start of the other, which comes first and leaves no gap: HyperOS's launcher takes a
 * tap on a clickable with another inside as a tap on the inner one, and a tap on none as a tap on
 * the first in the item. With no `indent`, it has no circle. */
@Composable
private fun TaskItem(context: Context, laid: Laid, lines: Int, edge: Dp, indent: Dp, scale: Float, card: Listed?) {
    val task = laid.task
    val colors = LocalColors.current.let { if (task.mine) it else it.theirs }
    val small = { color: ColorProvider -> TextStyle(color = color, fontSize = SMALL.sp * scale, fontFamily = colors.font) }
    val due = small(
        when (task.tone) {
            Tone.OVERDUE -> colors.overdue
            Tone.TODAY -> colors.today
            Tone.LATER -> colors.secondary
        },
    )
    val warning = @Composable { Text(task.late!!, GlanceModifier.padding(start = 6.dp), style = small(colors.today).copy(fontWeight = colors.medium), maxLines = 1) }
    Box(GlanceModifier.fillMaxWidth(), contentAlignment = Alignment.CenterStart) {
        Column(GlanceModifier.fillMaxWidth().padding(horizontal = edge).clickable(open(context, if (task.card == null) "nexttodo://task/${task.id}" else card!!.page.opens(task)))) {
            if (!laid.first) Divider(indent)
            Column(GlanceModifier.fillMaxWidth().padding(start = indent, top = laid.space, bottom = laid.space)) {
                Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        task.title,
                        GlanceModifier.defaultWeight(),
                        style = TextStyle(
                            color = if (task.ticked) colors.done else if (task.faint) colors.secondary else colors.text,
                            fontSize = TITLE_SIZE.sp * scale,
                            textDecoration = if (task.ticked) TextDecoration.LineThrough else null,
                            fontFamily = colors.font,
                        ),
                        maxLines = lines,
                    )
                    laid.step?.let { Text(it, GlanceModifier.padding(start = 6.dp), style = small(colors.secondary), maxLines = 1) }
                    if (laid.badges.isNotEmpty()) TitleBadges(laid.badges, scale)
                    laid.beside?.let {
                        Text(it, GlanceModifier.padding(start = 8.dp), style = due, maxLines = 1)
                        if (laid.warns) warning()
                    }
                }
                if (laid.folder != null || laid.under != null) {
                    // When it is due whole, however long the folder.
                    Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        laid.folder?.let { Text(it, if (laid.under == null || !laid.folderFits) GlanceModifier.defaultWeight() else GlanceModifier, style = small(colors.secondary), maxLines = 1) }
                        laid.under?.let { Text(if (laid.folder == null) it else " · $it", if (laid.folder == null || laid.folderFits) GlanceModifier.defaultWeight() else GlanceModifier, style = due, maxLines = 1) }
                        if (laid.under != null && laid.warns) warning()
                    }
                }
            }
        }
        when {
            indent == 0.dp || task.circle == Ring.NONE -> {}
            task.card != null -> RowTick(context, task, colors, edge, card!!)
            task.circle == Ring.DASHED -> Circle(R.drawable.ic_widget_dashed, colors.rail, edge)
            task.circle == Ring.TICK -> Tick(context, task, colors, edge)
            else -> Circle(R.drawable.ic_widget_check, colors.mark(task.path).first, edge)
        }
    }
}

/** The badges plugins put right after a task's title (docs/design/plugins/runtime.md), as the app's: each its text in its
 * colour on a faint ground of it, rounded from Android 12; after a title taking the rest of the line, at its end. In a row of their own, the
 * title's drawing ten at most. */
@Composable
private fun TitleBadges(badges: List<Badge>, scale: Float) {
    val colors = LocalColors.current
    Row(verticalAlignment = Alignment.CenterVertically) {
        for (b in badges) {
            Spacer(GlanceModifier.width(BADGE_SPACE))
            Text(
                b.text,
                GlanceModifier.background(colors.badgeGround(b.color)).cornerRadius(5.dp).padding(horizontal = 6.dp * scale, vertical = BADGE_AROUND),
                style = TextStyle(color = colors.badge(b.color), fontSize = SMALL.sp * scale, fontWeight = colors.medium, fontFamily = colors.font),
                maxLines = 1,
            )
        }
    }
}

/** Before a badge, and over and under its text. */
private val BADGE_SPACE = 6.dp
private val BADGE_AROUND = 1.dp

private fun badgeWide(context: Context, b: Badge, scale: Float, face: Typeface) = taken(context, b.text, BADGE_SPACE + 12.dp * scale, scale, face)

/** Of `badges`, those that fit in `room` in their order, as drawn in `face`, each with its space before; five at most,
 * a row drawing ten. */
private fun fitting(context: Context, badges: List<Badge>, room: Dp, scale: Float, face: Typeface): List<Badge> {
    var left = room
    return badges.take(5).takeWhile { b ->
        left -= badgeWide(context, b, scale, face)
        left >= 0.dp
    }
}

/** What text `text`, should there be one, takes of a line drawn at 12sp × `scale` in `face`, `space` before it: as wide
 * as a TextView makes itself, in whole pixels. */
private fun taken(context: Context, text: String?, space: Dp, scale: Float, face: Typeface): Dp =
    if (text == null) 0.dp else space + wide(context, text, SMALL * scale, face)

/** The circle at the start of a task's row, drawn over the start of what opens it, in the colours of
 * its folder: it completes the task, its time should it repeat; ticked off, it shows
 * it done while that goes on. */
@Composable
private fun Tick(context: Context, task: Task, colors: Colors, edge: Dp) {
    val complete = listOfNotNull(TaskKey to task.id, TitleKey to task.title, task.occurrence?.let { OccurrenceKey to it.json().toString() })
    if (task.ticked) Ticked(context, colors, task, edge, null) else Unticked(context, colors.mark(task.path).first, edge, actionRunCallback<CompleteAction>(actionParametersOf(*complete.toTypedArray())))
}

/** As `Tick`, of a row of a plugin's card: a tap has its background turn it, should it have one (`acts`), or else opens the row. */
@Composable
private fun RowTick(context: Context, row: Task, colors: Colors, edge: Dp, card: Listed) {
    val turn = if (card.acts) actionRunCallback<TurnRowAction>(actionParametersOf(PluginKey to card.page.plugin!!, CardKey to card.page.id, RowKey to row.id, DoneKey to row.card!!.done)) else null
    when {
        row.circle == Ring.TICKED -> Ticked(context, colors, row, edge, turn)
        turn == null -> Circle(R.drawable.ic_widget_check, colors.mark(row.path).first, edge)
        else -> Unticked(context, colors.mark(row.path).first, edge, turn)
    }
}

/** Larger than the circle, from the widget's side up to where the title starts, to be easy to hit; round at the ends, for its ripple. */
private fun tapped(edge: Dp) = GlanceModifier.width(edge + CIRCLE).height(CIRCLE).padding(start = edge).cornerRadius(CIRCLE / 2)

@Composable
private fun Unticked(context: Context, tint: ColorProvider, edge: Dp, onTap: Action) {
    Box(tapped(edge).clickable(onTap), contentAlignment = Alignment.CenterStart) {
        Image(ImageProvider(R.drawable.ic_widget_check), context.getString(R.string.mark_done), GlanceModifier.size(26.dp).padding(2.dp), colorFilter = ColorFilter.tint(tint))
    }
}

@Composable
private fun Ticked(context: Context, colors: Colors, task: Task, edge: Dp, onTap: Action?) {
    val (mark, onMark) = colors.mark(task.path)
    Box(if (onTap == null) tapped(edge) else tapped(edge).clickable(onTap), contentAlignment = Alignment.CenterStart) {
        Box(GlanceModifier.size(26.dp).padding(2.dp)) {
            Image(ImageProvider(R.drawable.ic_widget_dot), context.getString(R.string.done), GlanceModifier.fillMaxSize(), colorFilter = ColorFilter.tint(mark))
            Image(ImageProvider(R.drawable.ic_widget_tick), null, GlanceModifier.fillMaxSize(), colorFilter = ColorFilter.tint(onMark))
        }
    }
}

/** In place of `Tick`, a circle not to be tapped, in dashes of a task that can't be done yet or a later time of a repeating
 * one: a tap there opens the task, as on the rest of the line. */
@Composable
private fun Circle(image: Int, tint: ColorProvider, edge: Dp) {
    Box(GlanceModifier.width(edge + CIRCLE).height(CIRCLE).padding(start = edge), contentAlignment = Alignment.CenterStart) {
        Image(ImageProvider(image), null, GlanceModifier.size(26.dp).padding(2.dp), colorFilter = ColorFilter.tint(tint))
    }
}

/** Where the title starts: the circle, and the space after it. */
private val CIRCLE = 36.dp

/** A line between tasks, from where the titles start, `indent` in, as in the app's lists. */
@Composable
private fun Divider(indent: Dp) {
    Box(GlanceModifier.fillMaxWidth().padding(start = indent)) {
        Spacer(GlanceModifier.fillMaxWidth().height(1.dp).background(LocalColors.current.divider))
    }
}

/** A day's name over what is due on it, or `overdue` over what is late; it opens the calendar. */
@Composable
internal fun DayTitle(context: Context, title: String, overdue: Boolean, scale: Float) {
    val colors = LocalColors.current
    val (lines, sp) = named(context, title, scale)
    Text(
        lines.joinToString("\n"),
        GlanceModifier.fillMaxWidth().padding(start = edge(), end = edge(), top = DAY_OVER * scale, bottom = DAY_UNDER).clickable(open(context, "nexttodo://calendar")),
        style = TextStyle(color = if (overdue) colors.overdue else colors.primary, fontSize = sp.sp, fontWeight = FontWeight.Bold, fontFamily = colors.font),
        maxLines = lines.size,
    )
}

/** `title` as there is room for it, and how large: on a line, or else on two, `周日` over `12月6日`. */
@Composable
private fun named(context: Context, title: String, scale: Float): Pair<List<String>, Float> {
    val (face, room) = LocalColors.current.face(FontWeight.Bold) to LocalSize.current.width - edge() * 2
    val sp = fitting(context, title, SMALL * scale, face, room, 0.8f)
    if (wide(context, title, sp, face) <= room) return listOf(title) to sp
    val lines = title.split(' ', limit = 2)
    return lines to lines.minOf { fitting(context, it, SMALL * scale, face, room) }
}

private val DAY_OVER = 10.dp
private val DAY_UNDER = 2.dp

/** The row `DayTitle` is. */
@Composable
internal fun dayRow(context: Context, title: String, scale: Float): ListRow {
    val (lines, sp) = named(context, title, scale)
    return ListRow(high(context, lines.joinToString("\n"), sp, LocalColors.current.face(FontWeight.Bold), lines = lines.size) + DAY_OVER * scale + DAY_UNDER)
}

/** Past the tasks listed, how many more there are, which `opens` what the rest does; `first` when none are listed,
 * all done here say, with no line above it then. `indent` in, as the titles are. */
@Composable
private fun More(text: String, sp: Float, first: Boolean, edge: Dp, indent: Dp, scale: Float, opens: Action) {
    val colors = LocalColors.current
    Column(GlanceModifier.fillMaxWidth().padding(horizontal = edge).clickable(opens)) {
        if (!first) Divider(indent)
        Text(text, GlanceModifier.padding(start = indent, top = 8.dp * scale, bottom = 8.dp * scale), style = TextStyle(color = colors.secondary, fontSize = sp.sp, fontFamily = colors.font), maxLines = 1)
    }
}

private const val MORE_SP = 13f

/** The row `More` is. */
@Composable
private fun moreRow(context: Context, text: String, sp: Float, scale: Float) = ListRow(high(context, text, sp, LocalColors.current.face()) + 16.dp * scale + 1.dp)

/** In place of the list, all the rest of the widget, `room` high: tapped, it does `onClick`. As large as has it whole, no word broken; nothing said where
 * even the smallest has no room. */
@Composable
internal fun ColumnScope.Note(context: Context, text: String, room: Dp, onClick: Action) {
    val (face, wide) = LocalColors.current.face() to LocalSize.current.width - edge() * 2
    val words = Regex("[!-~]+").findAll(text).map { it.value }.toList()
    val fits = { sp: Float, around: Dp -> words.all { wide(context, it, sp, face) <= wide } && high(context, text, sp, face, wide, 9) <= room - around * 2 }
    val (sp, around) = sizes(context, 14f).firstNotNullOfOrNull { sp -> NOTE_AROUND.find { fits(sp, it) }?.let { sp to it } } ?: return Box(GlanceModifier.defaultWeight().fillMaxWidth().clickable(onClick)) {}
    Text(
        text,
        GlanceModifier.defaultWeight().fillMaxWidth().padding(horizontal = edge(), vertical = around).clickable(onClick),
        style = TextStyle(color = LocalColors.current.secondary, fontSize = sp.sp, fontFamily = LocalColors.current.font),
    )
}

/** How much a note has over and under it, as there is room. */
private val NOTE_AROUND = listOf(12.dp, 8.dp, 4.dp)

private val TaskKey = ActionParameters.Key<String>("task")
private val TitleKey = ActionParameters.Key<String>("title")

/** The time the widget shows, as JSON, should the task repeat. */
private val OccurrenceKey = ActionParameters.Key<String>("occurrence")

/** Marks a task done (docs/android.md#原生发出的改动), and fetches the list again. The task shows as
 * done at once, and stays a moment before it goes, as in the app. */
class CompleteAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val task = parameters[TaskKey]!!
        val occurrence = parameters[OccurrenceKey]?.let { Occurrence.from(JSONObject(it)) }
        val token = Server.token(context) ?: return
        val start = SystemClock.elapsedRealtime()
        Widget.tick(context, task, occurrence, token)
        var outcome: Changes.Outcome? = null
        try {
            outcome = Changes.complete(context, task, parameters[TitleKey]!!, occurrence)
            if (outcome !is Changes.Outcome.Refused) delay(LINGER_MS - (SystemClock.elapsedRealtime() - start))
        } finally {
            Widget.untick(context, task, token, done = outcome != null && outcome !is Changes.Outcome.Refused)
        }
        when (outcome) {
            is Changes.Outcome.Refused -> Widget.toast(context, outcome.message)
            // The calendars too, where the task moves on or goes.
            is Changes.Outcome.Sent -> refreshing(context) {
                Widget.refresh(context)
                Agenda.refresh(context)
            }
            // Offline: it goes later, and the list with it.
            else -> {}
        }
    }
}

private val PluginKey = ActionParameters.Key<String>("plugin")
private val CardKey = ActionParameters.Key<String>("card")
private val RowKey = ActionParameters.Key<String>("row")
private val DoneKey = ActionParameters.Key<Boolean>("done")

/** Has the background of the plugin whose card the widget lists turn a row of it (docs/android/widgets.md#显示内容). */
class TurnRowAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val row = CardRow(parameters[PluginKey]!!, parameters[CardKey]!!, parameters[RowKey]!!)
        // Not where the widget lists another by now, the launcher not having drawn it yet.
        if (row.of(Filter.read(Widget.of(context, GlanceAppWidgetManager(context).getAppWidgetId(glanceId))).page)) CardCalls.turn(context, row, if (parameters[DoneKey]!!) "uncheck" else "check")
    }
}

/** How long a task ticked off stays in the list, as in the app (`apps/web/src/views/marks.tsx`). */
private const val LINGER_MS = 1200L
