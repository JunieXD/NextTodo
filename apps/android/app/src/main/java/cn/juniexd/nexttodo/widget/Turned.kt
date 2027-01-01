package cn.juniexd.nexttodo.widget

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.fillMaxHeight
import androidx.glance.layout.padding
import androidx.glance.layout.width
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import cn.juniexd.nexttodo.R
import java.time.LocalDate

/** What the arrows in a calendar's header turn through, and how far from this one: all of it in the data (`span` in crates/core/src/widgets.rs). */
internal enum class Pages(val reach: IntRange, val back: Int, val on: Int) {
    WEEKS(-4..8, R.string.previous_week, R.string.next_week),
    MONTHS(-1..2, R.string.previous_month, R.string.next_month),
}

/** What a calendar is turned to, so many weeks or months from this one, and the day picked: kept with the widget, and for the day it was turned or
 * a day picked on; past midnight it is this one again, and no day is picked. */
data class Turned(val by: Int, val picked: LocalDate?) {
    companion object {
        private const val ON = "turned_on"
        private const val BY = "turned_by"
        private const val PICKED = "picked"
        val NOT = Turned(0, null)

        /** As of `today`: this one with its title turned off, which leaves no arrows. */
        fun read(prefs: SharedPreferences, today: LocalDate, look: Look): Turned {
            if (prefs.getString(ON, null) != "$today") return NOT
            return Turned(if (look.title) prefs.getInt(BY, 0) else 0, prefs.getString(PICKED, null)?.let(LocalDate::parse))
        }

        fun write(edit: SharedPreferences.Editor, today: LocalDate, turned: Turned): SharedPreferences.Editor =
            edit.putString(ON, "$today").putInt(BY, turned.by).putString(PICKED, turned.picked?.toString())

        fun forget(edit: SharedPreferences.Editor): SharedPreferences.Editor = edit.remove(ON)
    }
}

private val PagesKey = ActionParameters.Key<String>("pages")
private val ByKey = ActionParameters.Key<Int>("by")
private val DayKey = ActionParameters.Key<String>("day")

private suspend fun turn(context: Context, id: GlanceId, to: (LocalDate, Turned) -> Turned) = Widget.turn(context, GlanceAppWidgetManager(context).getAppWidgetId(id), to)

/** Turns the widget, and picks a day there: of a week the one that was in the last, as the app's does; of a month its first,
 * or today in this one. */
class TurnAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) = turn(context, glanceId) { today, turned ->
        val pages = Pages.valueOf(parameters[PagesKey]!!)
        val by = (turned.by + parameters[ByKey]!!).coerceIn(pages.reach)
        when {
            by == turned.by -> turned
            pages == Pages.WEEKS -> Turned(by, (turned.picked ?: today).plusWeeks((by - turned.by).toLong()))
            by == 0 -> Turned(by, null)
            else -> Turned(by, today.withDayOfMonth(1).plusMonths(by.toLong()))
        }
    }
}

/** Picks a day, the widget staying as it is turned. */
class PickDayAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) =
        turn(context, glanceId) { _, turned -> turned.copy(picked = LocalDate.parse(parameters[DayKey]!!)) }
}

/** Back to today, from whatever the widget was turned to, whenever that was. */
class TodayAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) = turn(context, glanceId) { _, _ -> Turned.NOT }
}

internal fun pick(day: LocalDate) = actionRunCallback<PickDayAction>(actionParametersOf(DayKey to day.toString()))

/** ‹ or ›, a `step` back or on from a widget turned `by` so many, beside the title in a header with `top` over and `under`
 * below its text. With nowhere to go, or `still`, it is faint, and a tap does nothing: it is one of the widget's own yet, as no gap
 * is left (see `EDGE`). */
@Composable
internal fun TurnArrow(context: Context, pages: Pages, by: Int, step: Int, scale: Float, top: Dp, under: Dp, still: Boolean = false) {
    val colors = LocalColors.current
    val back = step < 0
    val turns = !still && by + step in pages.reach
    Box(
        // The title as far from either: each arrow 18 wide beside it, the rest of its room outside.
        GlanceModifier.width(if (back) BACK else ON).fillMaxHeight()
            .padding(start = if (back) EDGE - 4.dp else 0.dp, top = top, end = if (back) 0.dp else 10.dp, bottom = under)
            .semantics { contentDescription = context.getString(if (back) pages.back else pages.on) }
            .clickable(actionRunCallback<TurnAction>(actionParametersOf(PagesKey to pages.name, ByKey to if (turns) step else 0))),
        contentAlignment = Alignment.Center,
    ) {
        Text(if (back) "‹" else "›", style = TextStyle(color = if (turns) colors.text else colors.done, fontSize = 20.sp * scale, fontFamily = colors.font))
    }
}

/** How wide the arrows are, the room outside them too. */
internal val BACK = EDGE + 14.dp
internal val ON = 28.dp

/** `今天` after ›, in a widget turned to another week or month: back to this one. */
@Composable
internal fun BackToday(context: Context, scale: Float, top: Dp, under: Dp) {
    val colors = LocalColors.current
    Box(
        GlanceModifier.fillMaxHeight().padding(start = TODAY_START, top = top, end = TODAY_END, bottom = under).clickable(actionRunCallback<TodayAction>()),
        contentAlignment = Alignment.Center,
    ) {
        Text(context.getString(R.string.today), style = TextStyle(color = colors.primary, fontSize = TODAY_SP.sp * scale, fontWeight = colors.medium, fontFamily = colors.font), maxLines = 1)
    }
}

/** How wide `BackToday` is. */
@Composable
internal fun todayWide(context: Context, scale: Float) =
    TODAY_START + wide(context, context.getString(R.string.today), TODAY_SP * scale, LocalColors.current.let { it.face(it.medium) }) + TODAY_END

private const val TODAY_SP = 13f
private val TODAY_START = 2.dp
private val TODAY_END = 4.dp
