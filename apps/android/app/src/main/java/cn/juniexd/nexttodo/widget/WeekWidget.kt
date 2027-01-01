package cn.juniexd.nexttodo.widget

import android.content.Context
import android.util.TypedValue
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.ColorFilter
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.Action
import androidx.glance.action.clickable
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.cornerRadius
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ColumnScope
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxHeight
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import cn.juniexd.nexttodo.R
import java.time.LocalDate

/** The home-screen week: seven days to pick one of, and what is due on it, to tick off. See
 * docs/android/widgets.md#一周. */
class WeekWidget : ListWidget(Kind.WEEK, 300.dp, 250.dp) {
    @Composable
    override fun ColumnScope.Content(context: Context, shown: Shown) {
        val look = shown.look
        val by = shown.turned.by
        val week = shown.said as Week
        val calendar = open(context, if (by == 0) shown.opens else "nexttodo://calendar/week/${shown.day}")
        Header(context, look, shown.title ?: context.getString(R.string.week_widget_name), calendar, actionRunCallback<AgendaRefreshAction>(), quickAdd(context, shown.switch.into, shown.day), shown.switch, by)
        val room = LocalSize.current.height - headerHeight(look, look.add)
        when {
            !shown.signedIn -> Note(context, context.getString(R.string.open_to_sign_in), room, open(context, "nexttodo://home"))
            shown.switch.picking -> Folders(context, shown.switch, look.scale)
            else -> {
                Days(context, week.days, shown.day, look.scale, ::pick)
                DayTasks(context, week.list, look, room - daysHeight(context, week.days, look.scale), calendar)
            }
        }
    }
}

/** The `list` of a day, to tick off, in the rest of the column, `room` high, which opens `calendar`; with too little of that, no more than it says. */
@Composable
internal fun ColumnScope.DayTasks(context: Context, list: Listing, look: Look, room: Dp, calendar: Action) {
    if (list.nothing == null) return Tasks(context, list, look, Style.DAY, room, calendar)
    val named = dayRow(context, list.title!!, look.scale).high
    if (named <= room) DayTitle(context, list.title, overdue = false, look.scale)
    Note(context, list.nothing, if (named <= room) room - named else room, calendar)
}

/** How high `Days` is, with dots. */
@Composable
private fun daysHeight(context: Context, days: List<DayHead>, scale: Float) = DaySizes(context, days, scale, LocalColors.current, LocalSize.current.width, dots = true).high

/** How `days` are drawn, `wide` all together, as `scale` and the system's font size have it, no larger than there is room for. */
private class DaySizes(context: Context, days: List<DayHead>, asked: Float, colors: Colors, wide: Dp, dots: Boolean) {
    val scale = capped(context, asked, maxOf(1f, wide / 250.dp))
    private val day = wide / 7 - 4.dp
    val weekday = days.minOf { fitting(context, it.weekday, 12f * scale, colors.face(), day) }

    /** The square with the number, and the dots or none. */
    val box = (if (dots) 40.dp else 32.dp) * (em(context, 12f * scale) / 12.dp)
    val high = days.maxOf { high(context, it.weekday, weekday, colors.face()) } + box + 4.dp

    /** How large 休 and 班 are in its corner: beside the number of two digits, or above it, the digits reaching as high as 3/4 of their size. */
    val mark = run {
        val (number, face) = NUMBER * scale to colors.face(FontWeight.Bold)
        val beside = (day - wide(context, "28", number, face)) / 2 - 2.dp
        val line = high(context, "28", number, face)
        val above = (box + 2.dp - line - if (dots) DOTS else 0.dp) / (if (dots) 2 else 1) + line - em(context, number) - 4.dp
        MARKS.find { em(context, HOLIDAY_MARK * scale * it) * 13 / 8 <= maxOf(beside, above) } ?: MARKS.last()
    }
}

/** The seven `days`, side by side, each doing what `pick` gives for it: what day of the week, `五`, `Fri`, or
 * `今`, `Today`; its number, filled in the day `picked`, should there be one; and, with `dots`, a dot for each of up to three tasks due
 * on it, red for one overdue. After a `gutter`, should there be one. */
@Composable
internal fun Days(context: Context, days: List<DayHead>, picked: LocalDate?, asked: Float, pick: (LocalDate) -> Action, dots: Boolean = true, gutter: Gutter? = null) {
    val colors = LocalColors.current
    val sizes = DaySizes(context, days, asked, colors, LocalSize.current.width - (gutter?.width ?: 0.dp), dots)
    val scale = sizes.scale
    // Each day from edge to edge of its share of the width, the first and last to the widget's, and all as high: no gap
    // (see `EDGE`).
    Row(GlanceModifier.fillMaxWidth().height(sizes.high)) {
        gutter?.let {
            Box(GlanceModifier.width(it.width).fillMaxHeight().padding(top = 2.dp, end = 4.dp).clickable(it.opens), contentAlignment = Alignment.TopEnd) {
                Text(it.month, style = TextStyle(color = colors.secondary, fontSize = sizes.weekday.sp, fontFamily = colors.font), maxLines = 1)
            }
        }
        for (d in days) {
            val chosen = d.date == picked
            Column(
                GlanceModifier.defaultWeight().fillMaxHeight().padding(horizontal = 2.dp, vertical = 2.dp).clickable(pick(d.date)),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(d.weekday, style = TextStyle(color = colors.secondary, fontSize = sizes.weekday.sp, fontFamily = colors.font), maxLines = 1)
                Box(GlanceModifier.fillMaxWidth().height(sizes.box).padding(top = 2.dp), contentAlignment = if (dots) Alignment.Center else Alignment.BottomCenter) {
                    if (chosen) Image(ImageProvider(R.drawable.widget_day), null, GlanceModifier.fillMaxSize(), colorFilter = ColorFilter.tint(colors.primary))
                    d.holiday?.let { Box(GlanceModifier.fillMaxSize().padding(top = 2.dp, end = 2.dp), contentAlignment = Alignment.TopEnd) { HolidayMark(context, it, chosen, false, scale * sizes.mark) } }
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            "${d.number}",
                            style = TextStyle(
                                color = if (chosen) colors.onPrimary else if (d.today) colors.primary else colors.text,
                                fontSize = NUMBER.sp * scale,
                                fontWeight = if (d.today) FontWeight.Bold else FontWeight.Normal,
                                fontFamily = colors.font,
                            ),
                        )
                        if (dots) Row(GlanceModifier.height(DOTS).padding(top = 3.dp)) {
                            d.dots.forEachIndexed { i, dot ->
                                if (i > 0) Spacer(GlanceModifier.width(3.dp))
                                Image(ImageProvider(R.drawable.ic_widget_dot), null, GlanceModifier.size(4.dp), colorFilter = ColorFilter.tint(if (chosen) colors.onPrimary else colors.of(dot)))
                            }
                        }
                    }
                }
            }
        }
    }
}

/** How large a day's number is there, and how high the dots under it are with the room over them. */
private const val NUMBER = 15f
private val DOTS = 7.dp

/** Before the days, as wide as the time grid's hours under it: the `month` they are in, should the numbers not tell, and what
 * a tap there `opens`. */
internal class Gutter(val width: Dp, val month: String, val opens: Action)

/** 休 or 班, as `holiday` has it, in a circle as the app's (docs/ui/calendar.md#日历); `picked` and `faint`
 * as `Colors.holiday` has them. One view, as the letter alone was, its padding making it round: the month
 * has few to spare, and a fixed size or an image would take more. Square before Android 12, where
 * `cornerRadius` does nothing. */
@Composable
internal fun HolidayMark(context: Context, holiday: String, picked: Boolean, faint: Boolean, scale: Float) {
    val off = holiday == "off"
    val (ground, letter) = LocalColors.current.holiday(off, picked, faint)
    // The padding grows with the letter as the system's font size has it, and the circle stays round.
    val em = em(LocalContext.current, HOLIDAY_MARK * scale)
    Text(
        context.getString(if (off) R.string.day_off_mark else R.string.workday_mark),
        GlanceModifier.background(ground).cornerRadius(em).padding(horizontal = em * 5 / 16, vertical = em / 16),
        style = TextStyle(color = letter, fontSize = HOLIDAY_MARK.sp * scale, fontWeight = FontWeight.Bold, fontFamily = LocalColors.current.font),
    )
}

/** How large the letter of 休 and 班 is: the circle is 13/8 of it wide; and how much smaller it may be for want of room. */
internal const val HOLIDAY_MARK = 8f
internal val MARKS = listOf(1f, 0.85f, 0.75f)

class WeekWidgetReceiver : WidgetReceiver(Kind.WEEK)
