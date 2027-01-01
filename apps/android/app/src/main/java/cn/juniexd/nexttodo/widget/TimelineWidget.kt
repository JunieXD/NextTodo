package cn.juniexd.nexttodo.widget

import android.content.Context
import android.content.res.Configuration
import android.graphics.Typeface
import android.os.Build
import android.text.SpannableString
import android.text.style.StyleSpan
import android.text.style.TypefaceSpan
import android.util.TypedValue
import android.widget.RemoteViews
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.ColorFilter
import androidx.glance.GlanceModifier
import androidx.glance.ImageProvider
import androidx.glance.LocalSize
import androidx.glance.action.Action
import androidx.glance.action.clickable
import androidx.glance.appwidget.AndroidRemoteViews
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.ColumnScope
import androidx.glance.layout.Row
import androidx.glance.layout.fillMaxHeight
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextAlign
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import cn.juniexd.nexttodo.R
import cn.juniexd.nexttodo.formatDate
import java.time.LocalTime

/** The home-screen time grid: the week's seven days side by side, what is due on them by the hour. See
 * docs/android/widgets.md#时间轴. */
class TimelineWidget : ListWidget(Kind.TIMELINE, 300.dp, 250.dp) {
    @Composable
    override fun ColumnScope.Content(context: Context, shown: Shown) {
        val look = shown.look
        val scale = gridScale(context, look.scale)
        val by = shown.turned.by
        val week = shown.said as Hours
        val into = shown.switch.into
        val grid = open(context, "nexttodo://calendar/time/${shown.day}")
        Header(context, look, shown.title ?: context.getString(R.string.timeline_widget_name), grid, actionRunCallback<AgendaRefreshAction>(), quickAdd(context, into, shown.today), shown.switch, by)
        if (!shown.signedIn) return Note(context, context.getString(R.string.open_to_sign_in), LocalSize.current.height - headerHeight(look, look.add), open(context, "nexttodo://home"))
        if (shown.switch.picking) return Folders(context, shown.switch, look.scale)
        val gutter = gutter(context, week.rows.map { it.text }, scale, LocalColors.current.face(FontWeight.Bold))
        // Heights in dp as the text in them grows, with the system's font size too, as in the month.
        val grow = em(context, 12f * scale) / 12.dp
        val wide = (LocalSize.current.width - gutter) / 7
        // No day is picked: the grid shows all seven, and a widget redrawn opens at its list's top.
        val month = if (by == 0) "" else context.formatDate("MMM", week.days.first().date)
        Days(context, week.days, null, look.scale, { open(context, "nexttodo://calendar/time/$it") }, dots = false, gutter = Gutter(gutter, month, grid))
        // A widget's list opens at its top, and can't be scrolled to now as the app's: it has the hours the settings give, or from as early and as late
        // as anything is due or it is.
        val line = GlanceModifier.background(ImageProvider(R.drawable.widget_hour), colorFilter = ColorFilter.tint(LocalColors.current.divider))
        // Under the list, all the rest of the widget, as in the “接下来” widget.
        Box(GlanceModifier.defaultWeight().fillMaxWidth()) {
            Box(GlanceModifier.fillMaxSize().clickable(grid)) {}
            LazyColumn(GlanceModifier.fillMaxWidth()) {
                items(week.rows) { row ->
                    Row((if (row.hour == null) GlanceModifier else line).fillMaxWidth().height((if (row.hour == null) 22.dp else 40.dp) * grow)) {
                        Hour(row.text, row.now, gutter, grid, scale)
                        week.days.forEachIndexed { i, day -> Cell(GlanceModifier.defaultWeight(), context, day, row.hour, row.cells[i], into, wide, scale) }
                    }
                }
            }
        }
    }
}

/** A block: its ground, an image tinted, and the colour of the text on it; of a task in its
 * folder's, or of several, none; fainter when all are someone else's. */
@Composable
internal fun blockOf(block: Block): Triple<ImageProvider, ColorProvider, ColorProvider> {
    val colors = LocalColors.current.let { if (block.mine) it else it.theirs }
    val (state, path) = block.state to block.path
    val (ground, text) = when (state) {
        State.OVERDUE -> colors.late(path)
        State.READY -> colors.ready(path)
        State.WAITING -> colors.waiting(path)
        State.LATER -> colors.rail to colors.later(path)
        State.DONE -> colors.ended(path) to colors.secondary
    }
    return Triple(ImageProvider(if (state == State.LATER) R.drawable.widget_block_line else R.drawable.widget_block), ground, text)
}

/** The hours' column, on the left: as wide as the widest of `labels` drawn bold, in the size and `face` they
 * are drawn in, which grows with the system's font size too (not in step, from Android 14), and then its
 * margin. */
private fun gutter(context: Context, labels: List<String>, scale: Float, face: Typeface) = labels.maxOf { wide(context, it, 10f * scale, face) } + 6.dp

/** An hour's label, `now` in the primary colour, on the left of its row; it opens the time grid, as
 * the title does. */
@Composable
private fun Hour(label: String, now: Boolean, width: Dp, grid: Action, scale: Float) {
    val colors = LocalColors.current
    Text(
        label,
        GlanceModifier.width(width).fillMaxHeight().padding(end = 4.dp, top = 2.dp).clickable(grid),
        style = TextStyle(
            color = if (now) colors.primary else colors.secondary,
            fontSize = 10.sp * scale,
            fontWeight = if (now) FontWeight.Bold else FontWeight.Normal,
            textAlign = TextAlign.End,
            fontFamily = colors.font,
        ),
        maxLines = 1,
    )
}

/** A day's `hour`, or its row of what is due that day with no time: empty, it adds to the hour, or to
 * the day, `into` the folder the widget shows; with what is due in it, a block of one opens it, of a few, the time grid on that day. It is so `wide`. */
@Composable
private fun Cell(modifier: GlanceModifier, context: Context, day: DayHead, hour: Int?, block: Block?, into: String?, wide: Dp, scale: Float) {
    val colors = LocalColors.current
    // One element each, few as they are: the widget's views go to the launcher at once, which takes so much.
    if (block == null) {
        Box(modifier.background(if (day.today) colors.todayColumn else colors.none).fillMaxHeight().clickable(quickAdd(context, into, day.date, hour?.let { LocalTime.of(it, 0) }))) {}
        return
    }
    val (image, ground, text) = blockOf(block)
    // How many there are, whole.
    val (side, sp) = if (block.id != null) 4.dp to 10f * scale else 1.dp to fitting(context, block.text, 10f * scale, colors.face(FontWeight.Bold), wide - 3.dp)
    Box(
        modifier.fillMaxHeight().background(image, colorFilter = ColorFilter.tint(ground)).padding(horizontal = side)
            .clickable(open(context, if (block.id != null) "nexttodo://task/${block.id}" else "nexttodo://calendar/time/${day.date}")),
        contentAlignment = Alignment.Center,
    ) {
        // With no time, a label of a line, as the app's.
        CutText(context, block.text, text, bold = block.id == null, lines = if (hour == null) 1 else 2, sp)
    }
}

/** `text` in a block, `sp` large, centred, `lines` at most, cut where they end as the app's: Glance's `Text` ends
 * what doesn't fit with “…”. A view more than a `Text`, which the few blocks afford. */
@Composable
private fun CutText(context: Context, text: String, color: ColorProvider, bold: Boolean, lines: Int, sp: Float) {
    val views = RemoteViews(context.packageName, R.layout.widget_cut_text)
    // In the theme's font, a serif one with no medium; bold over it.
    val face = if (LocalColors.current.font != null) "serif" else if (!bold) "sans-serif-medium" else null
    views.setTextViewText(
        R.id.text,
        SpannableString(text).apply {
            face?.let { setSpan(TypefaceSpan(it), 0, length, 0) }
            if (bold) setSpan(StyleSpan(Typeface.BOLD), 0, length, 0)
        },
    )
    views.setTextViewTextSize(R.id.text, TypedValue.COMPLEX_UNIT_SP, sp)
    views.setInt(R.id.text, "setMaxLines", lines)
    // As Glance colours its own: by day and by night from Android 12, before as it is now.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val (day, night) = listOf(Configuration.UI_MODE_NIGHT_NO, Configuration.UI_MODE_NIGHT_YES).map { mode ->
            val config = Configuration(context.resources.configuration).apply { uiMode = uiMode and Configuration.UI_MODE_NIGHT_MASK.inv() or mode }
            color.getColor(context.createConfigurationContext(config)).toArgb()
        }
        views.setColorInt(R.id.text, "setTextColor", day, night)
    } else {
        views.setTextColor(R.id.text, color.getColor(context).toArgb())
    }
    AndroidRemoteViews(views, GlanceModifier.fillMaxWidth())
}

class TimelineWidgetReceiver : WidgetReceiver(Kind.TIMELINE)
