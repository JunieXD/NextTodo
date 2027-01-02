package cn.juniexd.nexttodo.widget

import android.content.Context
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.text.LineBreaker
import android.os.Build
import android.text.StaticLayout
import android.text.TextPaint
import android.util.TypedValue
import androidx.annotation.RequiresApi
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.ColorFilter
import androidx.glance.GlanceModifier
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.Action
import androidx.glance.action.clickable
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ColumnScope
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxHeight
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.width
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.text.FontWeight
import androidx.glance.text.TextDecoration
import androidx.glance.text.Text
import androidx.glance.text.TextAlign
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import cn.juniexd.nexttodo.R
import java.time.LocalDate

/** The home-screen month: the weeks of its days and the titles of what is due on them, done ones struck
 * through, or a dot each and the list of the day picked, from last month's to the month after next's. See
 * docs/android/widgets.md#月历. */
class MonthWidget : ListWidget(Kind.MONTH, 300.dp, 330.dp) {
    @Composable
    override fun ColumnScope.Content(context: Context, shown: Shown) {
        val size = LocalSize.current
        val look = shown.look
        val month = shown.said as Month
        val colors = LocalColors.current
        // The calendar on its day: without titles, the one picked; else today in this month, the first
        // in another.
        val calendar = open(context, "nexttodo://calendar/month/${shown.day}")
        val add = quickAdd(context, shown.switch.into, if (shown.titled) shown.today else shown.day)
        val refresh = actionRunCallback<AgendaRefreshAction>()
        if (look.title) MonthHeader(context, look, month, shown.turned.by, shown.today, calendar, refresh, add) else Header(context, look, "", calendar, refresh, add)
        val head = if (look.title) HEAD else headerHeight(look, look.add)
        if (!shown.signedIn) return Note(context, context.getString(R.string.open_to_sign_in), size.height - head, open(context, "nexttodo://home"))
        // Heights in dp as the text in them grows, with the system's font size too; no larger than the weeks are high for a day's number.
        val grown = { scale: Float -> em(context, 12f * scale) / 12.dp }
        val left = { scale: Float -> size.height - head - WEEKDAYS * grown(scale) - BOTTOM }
        val number = { scale: Float -> high(context, "28", 12f * scale, colors.face(colors.medium)) }
        val scale = generateSequence(gridScale(context, look.scale)) { it * 0.95f }.first { left(it) / month.weeks.size >= number(it) + CELL_TOP || grown(it) < 0.8f }
        val grow = grown(scale)
        val high = left(scale)
        if (!shown.titled) return DotMonth(context, month, shown.day, look, scale, size.width, high, grow, size.height, calendar)
        Weekdays(month.weekdays, size.width, scale, grow, calendar)
        // The paddings stay as they are as the text grows; the day's number does not.
        val room = high / month.weeks.size - number(scale) - CELL_TOP - 1.dp
        // What a title has of a day's width, in pixels as Glance has them: the least of the seven, and each
        // side's margin and padding off it apart.
        val px = { dp: Dp -> (dp.value * context.resources.displayMetrics.density).toInt() }
        val titles = px(size.width) / 7 - 2 * px(DAY_MARGIN) - 2 * px(LABEL_PADDING)
        // A line as high as the fonts here make one, where labels are cut to it.
        val label = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) firstLine(context, "国", titles, 10f * scale, colors.face(colors.medium)) + 2.dp else LINE * grow
        // As many lines as there is room for under a day's number, a view each, all the days' together in what the
        // weeks leave of `WEEK_VIEWS`; none, a dot each, as the app's month, should there be room for them.
        val spare = WEEK_VIEWS - month.weeks.size * (ROW_VIEWS + 7 * DAY_VIEWS)
        val filled = ((room / label).toInt().coerceIn(0, MOST_LINES) downTo 0).firstNotNullOf { lines -> month.weeks.map { Filled(it, lines) }.takeIf { it.sumOf(Filled::views) <= spare } }
        val dots = room >= high(context, "●", dotSize(context), colors.face()) + DOTS_TOP
        val line = GlanceModifier.background(ImageProvider(R.drawable.widget_hour), colorFilter = ColorFilter.tint(colors.divider))
        // The lanes start under a day's number, where its titles would.
        val top = CELL_TOP + number(scale)
        Column(GlanceModifier.defaultWeight().fillMaxWidth()) {
            for (week in filled) {
                val cells: @Composable (GlanceModifier) -> Unit = { modifier ->
                    Row(modifier) { for (fill in week.days) Cell(GlanceModifier.defaultWeight(), context, fill, size.width / 7, label, dots, titles, scale) }
                }
                if (week.lanes.isEmpty()) {
                    cells(line.defaultWeight().fillMaxWidth())
                } else {
                    // Over the days, which a tap on a bar goes through to: the day under it, as in the app.
                    Box(line.defaultWeight().fillMaxWidth()) {
                        cells(GlanceModifier.fillMaxSize())
                        week.lanes.forEachIndexed { i, lane -> Lane(lane, top + label * i, size.width / 7, label, scale) }
                    }
                }
            }
        }
        Bottom(calendar)
    }
}

/** Below the weeks: no gap either (see `EDGE`). */
@Composable
private fun Bottom(calendar: Action) = Box(GlanceModifier.fillMaxWidth().height(BOTTOM).clickable(calendar)) {}

private val BOTTOM = 4.dp

/** The header, lower than the other widgets' to leave the weeks the height: above and below its text, and all
 * of it (docs/android/widgets.md#月历). */
private val HEAD_TOP = 6.dp
private val HEAD_UNDER = 2.dp
private val HEAD = HEAD_TOP + 30.dp + HEAD_UNDER

@Composable
private fun Weekdays(weekdays: List<String>, wide: Dp, scale: Float, grow: Float, calendar: Action) {
    val sp = weekdays.minOf { fitting(LocalContext.current, it, 11f * scale, LocalColors.current.face(), wide / 7) }
    Row(GlanceModifier.fillMaxWidth().height(WEEKDAYS * grow).clickable(calendar), verticalAlignment = Alignment.CenterVertically) {
        for (w in weekdays) {
            Text(w, GlanceModifier.defaultWeight(), style = TextStyle(color = LocalColors.current.secondary, fontSize = sp.sp, textAlign = TextAlign.Center, fontFamily = LocalColors.current.font))
        }
    }
}

/** The month without titles, its weeks with a dot for each task due, tapped to pick a day, and what is
 * due on the one `picked`: in a widget as high as there is room for, the month over the list, else to its right (docs/android/widgets.md#不显示标题的月历).
 * In what the widget, `all` high, has under its header: `wide`, and `high` without the weekdays' row. The text in the days is `scale` large, as `grow` has it
 * with the system's font size. */
@Composable
private fun ColumnScope.DotMonth(context: Context, said: Month, picked: LocalDate, look: Look, scale: Float, wide: Dp, high: Dp, grow: Float, all: Dp, calendar: Action) {
    val listed = em(context, 12f * look.scale) / 12.dp
    val stacked = all >= STACKED_FROM * listed
    val weeks = said.weeks.size
    val colors = LocalColors.current
    val month = if (stacked) wide else wide * 3 / 5
    val dayWide = (if (stacked) month else month - MONTH_END) / 7
    val width = (dayWide.value * context.resources.displayMetrics.density).toInt()
    val withDots = { (sp, gap): Pair<Float, Dp> -> high(context, "28", sp * scale, colors.face(colors.medium)) + high(context, "●", dotSize(context), colors.face()) + gap * 3 }
    val full = withDots(NUMBERS.first()) + dayTextHigh(context, "国", width, scale, colors)
    val row = if (stacked) ((high - LIST_LEAST * listed) / weeks).coerceIn(withDots(NUMBERS.first()), full) else high / weeks
    val fits = NUMBERS.firstOrNull { row >= withDots(it) }
    val (number, gap) = fits ?: NUMBERS.last()
    val mark = { digits: Dp -> MARKS.firstOrNull { dayWide - DAY_MARGIN * 2 >= digits + em(context, HOLIDAY_MARK * scale * it) * 13 / 8 } }
    val em = em(context, number * scale)
    // Two digits are 9/8 of their size wide, 11/8 with today's disc (`DayNumber`).
    val drawn = DotLook(number, gap, dots = fits != null, text = stacked && row >= full, mark(em * 9 / 8), mark(em * 11 / 8), width)
    val grid: @Composable ColumnScope.() -> Unit = {
        Weekdays(said.weekdays, dayWide * 7, scale, grow, calendar)
        for (week in said.weeks) {
            Row(GlanceModifier.defaultWeight().fillMaxWidth()) { for (day in week.days) DotDay(GlanceModifier.defaultWeight(), context, day, day.date == picked, drawn, scale) }
        }
    }
    val list: @Composable ColumnScope.(DpSize) -> Unit = { size ->
        CompositionLocalProvider(LocalSize provides size) { DayTasks(context, said.list!!, look, size.height, calendar) }
    }
    if (stacked) {
        Column(GlanceModifier.fillMaxWidth().height(WEEKDAYS * grow + row * weeks), content = grid)
        list(DpSize(wide, high - row * weeks))
    } else {
        Row(GlanceModifier.defaultWeight().fillMaxWidth()) {
            Column(GlanceModifier.width(wide - month).fillMaxHeight()) { list(DpSize(wide - month, high + WEEKDAYS * grow)) }
            Column(GlanceModifier.defaultWeight().fillMaxHeight(), content = grid)
            Box(GlanceModifier.width(MONTH_END).fillMaxHeight().clickable(calendar)) {}
        }
        Bottom(calendar)
    }
}

/** From this height on, the month without titles is over its list. */
private val STACKED_FROM = 300.dp

/** The least the list under it has: the day and two tasks. */
private val LIST_LEAST = 96.dp

/** After the month beside its list, for 休 and 班 not to touch the widget's edge. */
private val MONTH_END = 6.dp

/** A day's number in the month without titles, and the gap above it, above its dots and under them: as large as leaves
 * the dots room, the smallest for six weeks in the lowest widget, and without the dots where larger text leaves them none. */
private val NUMBERS = listOf(12f to 2.dp, 11f to 1.dp, 10f to 0.dp)

/** How the days of the month without titles are drawn: the `number` that large, the `gap` around it (`NUMBERS`), the
 * `dots` and the `text` written with it or not, `mark`, how large 休 and 班 are beside it, `markToday` beside today's,
 * none without room for them, and the day's `width` in pixels. */
private data class DotLook(val number: Float, val gap: Dp, val dots: Boolean, val text: Boolean, val mark: Float?, val markToday: Float?, val width: Int)

/** The weekdays' row. */
private val WEEKDAYS = 15.dp

/** A line under a day's number, a title, before Android 12. */
private val LINE = 16.dp

/** Above a day's number. */
private val CELL_TOP = 2.dp

/** A title's corners, rounded. */
private val ROUND = 4.dp

/** Each side of a day, and of a title in it. */
private val DAY_MARGIN = 1.dp
private val LABEL_PADDING = 3.dp

/** The dots under a day's number, hardly larger whatever the size of the text, three to go side by side; and above them. */
private fun dotSize(context: Context) = 5f * capped(context, 1f, 1.2f)
private val DOTS_TOP = 2.dp

/** The views of the weeks, as many as six of them took with three lines a day, the most the widget's 500 have
 * room for: a week's row, its line an image ground, and a day's besides its lines (see `Cell`). */
private const val ROW_VIEWS = 3
private const val DAY_VIEWS = 7
private const val WEEK_VIEWS = 6 * (ROW_VIEWS + 7 * (DAY_VIEWS + 3))

/** The lines of a day: a Glance column draws ten children at most, its number's row one of them. */
private const val MOST_LINES = 9

/** A week in so many `lines` a day: its tasks over several days as bars, by lane, a line each, under a day's number; and what is left each day.
 * None where a day has room for a line only, as the app's: that would say “+1” on each day instead; nor before Android 12, where a view sized takes one
 * more. */
private class Filled(week: MonthWeek, lines: Int) {
    private val across = if (lines > 1 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) week.bars else emptyList()
    val lanes = across.filter { it.lane < lines - 1 }.groupBy { it.lane }.toSortedMap().values.toList()
    val days = week.days.mapIndexed { i, day ->
        val (kept, over) = across.filter { i in it.a..it.b }.partition { it.lane < lines - 1 }
        Fill(day, lines, kept.maxOfOrNull { it.lane + 1 } ?: 0, day.titles.filter { across.isEmpty() || !it.across }.map { it.block }, over.size)
    }

    /** The views drawing it: with bars, the box around the week, a row a lane, each bar and the gap before it but the first. */
    val views = (if (lanes.isEmpty()) 0 else 1 + lanes.sumOf { 2 * it.size }) + days.sumOf { it.views }
}

/** What a day has in so many `lines`: the lanes it `kept` for the bars, its other tasks, a line each, and how many more go
 * across it than there are lanes for. */
private class Fill(val day: MonthDay, val lines: Int, val kept: Int, private val titles: List<Block>, hidden: Int) {
    private val left = lines - kept

    /** Those it writes, or all as one in a line; and, last, how many more there are. */
    val labels = when {
        lines == 0 -> emptyList()
        lines == 1 && day.all != null -> listOf(day.all)
        hidden == 0 && titles.size <= left -> titles
        else -> titles.take(left - 1)
    }
    val more = if (lines == 0 || lines == 1 && day.all != null) 0 else titles.size - labels.size + hidden

    /** The views of its lines, as `Cell` draws them: none for its dots. */
    val views = labels.size + if (more > 0) 1 else 0
}

/** `11月 ‹ ›`, which open the calendar on it and turn through the months, `今天` back to this month
 * from another, red `逾期 3` when anything is, which opens it on today, and the buttons; as `Header` is,
 * edge to edge, the refresh button giving way too. */
@Composable
private fun MonthHeader(context: Context, asked: Look, month: Month, by: Int, today: LocalDate, calendar: Action, refresh: Action, add: Action) {
    val colors = LocalColors.current
    val scale = capped(context, asked.scale, HEADER_GROWS)
    val left = LocalSize.current.width - EDGE - wide(context, month.title, 17f * scale, colors.face(FontWeight.Bold)) - TURNS - if (by != 0) todayWide(context, scale) else 0.dp
    val look = if (left < buttonsWide(asked, true)) asked.copy(refresh = false) else asked
    val text = GlanceModifier.fillMaxHeight().padding(top = HEAD_TOP, bottom = HEAD_UNDER)
    Row(GlanceModifier.fillMaxWidth().height(HEAD), verticalAlignment = Alignment.CenterVertically) {
        Box(text.padding(start = EDGE).clickable(calendar), contentAlignment = Alignment.CenterStart) {
            // No year, the months a few apart: four cells may be as narrow as 250dp.
            Text(month.title, style = TextStyle(color = colors.text, fontSize = 17.sp * scale, fontWeight = FontWeight.Bold, fontFamily = colors.font), maxLines = 1)
        }
        TurnArrows(context, Pages.MONTHS, by, HEAD_TOP, HEAD_UNDER)
        if (by != 0) BackToday(context, scale, HEAD_TOP, HEAD_UNDER)
        // The rest of the row, the arrows and the buttons keeping their room: `逾期 3`, `3 overdue`, should it fit, or
        // nothing, which opens the calendar as the title does.
        val room = left - buttonsWide(look, true) - 8.dp
        val late = month.overdue?.takeIf { wide(context, it, 12f * scale, colors.face(colors.medium)) <= room }
        Box(
            text.defaultWeight().padding(start = 4.dp, end = 4.dp).clickable(if (late != null) open(context, "nexttodo://calendar/month/$today") else calendar),
            contentAlignment = Alignment.CenterStart,
        ) {
            if (late != null) Text(late, style = TextStyle(color = colors.overdue, fontSize = 12.sp * scale, fontWeight = colors.medium, fontFamily = colors.font), maxLines = 1)
        }
        Buttons(context, look, refresh, add, HEAD_TOP, HEAD_UNDER)
    }
}

/** A day: its number, what is written with it and 休 or 班; what is due on it, as `fill` has it,
 * under the lanes it keeps for the tasks across days (`Lane`), each `lane` high, a day `wide`: titles and how many more, or with
 * no room for those, `dots`. All of it opens the calendar on that day. Faint in another month; today
 * tinted. In few views: Glance gives the whole widget 500, a day takes up to seven and one a line, and a clickable or an
 * image ground takes two more each, a box around it and its ripple or the image; before Android 12, so
 * does a fixed size. */
@Composable
private fun Cell(modifier: GlanceModifier, context: Context, fill: Fill, wide: Dp, lane: Dp, dots: Boolean, titles: Int, scale: Float) {
    val colors = LocalColors.current
    val day = fill.day
    val cell = modifier.fillMaxHeight().padding(start = DAY_MARGIN, end = DAY_MARGIN, top = CELL_TOP).clickable(open(context, "nexttodo://calendar/month/${day.date}"))
    // Every day sets today's ground and disc, each none but today's (`Colors.none`).
    Column(cell.background(if (day.today) colors.todayColumn else colors.none)) {
        Row(GlanceModifier.fillMaxWidth().padding(start = 2.dp, end = 2.dp, bottom = lane * fill.kept), verticalAlignment = Alignment.CenterVertically) {
            DayNumber(day, scale)
            val (note, mark) = beside(context, day, wide, scale)
            if (note != null) DayText(GlanceModifier.defaultWeight().padding(start = 2.dp), context, note, day.inMonth, TextAlign.Start, titles, scale) else if (day.holiday != null) Spacer(GlanceModifier.defaultWeight())
            day.holiday?.let { HolidayMark(context, it, false, !day.inMonth, scale * mark) }
        }
        // As the app's month, only what has not ended.
        if (fill.lines == 0 && dots) Dots(day.dots)
        for (block in fill.labels) Label(block, titles, scale)
        if (fill.more > 0) {
            Text("+${fill.more}", GlanceModifier.padding(start = 3.dp, top = 1.dp), style = TextStyle(color = colors.secondary, fontSize = 9.sp * scale, fontFamily = colors.font), maxLines = 1)
        }
    }
}

/** What a day, `wide` with its margins, has room for beside its number, of two digits as it may be: its note, two letters of it at least or all, and how large
 * 休 or 班 is, smaller to leave that; or that alone. */
@Composable
private fun beside(context: Context, day: MonthDay, wide: Dp, scale: Float): Pair<Note?, Float> {
    val colors = LocalColors.current
    val number = if (day.today) em(context, 12f * scale) * 11 / 8 else wide(context, "28", 12f * scale, colors.face(colors.medium))
    val room = wide - DAY_MARGIN * 2 - 4.dp - number
    val marked = { mark: Float -> if (day.holiday == null) 0.dp else em(context, HOLIDAY_MARK * scale * mark) * 13 / 8 }
    val note = day.note?.let { minOf(wide(context, it.text, NOTE * scale, colors.face()), em(context, NOTE * scale) * 2) + 2.dp }
    MARKS.find { note != null && room >= note + marked(it) }?.let { return day.note to it }
    return null to (MARKS.find { room >= marked(it) } ?: MARKS.last())
}

/** How large what is written with a day is. */
private const val NOTE = 8f

/** What is written with a day, in a line `width` pixels wide: a tag marked, or else a plugin's mark, before
 * the festival, the solar term or the lunar day, as the app has it. */
@Composable
private fun DayText(modifier: GlanceModifier, context: Context, note: Note, inMonth: Boolean, align: TextAlign, width: Int, scale: Float) {
    val colors = LocalColors.current
    val color = when {
        !inMonth -> colors.done
        note.tag != null -> colors.tag(note.tag)
        note.color != null -> colors.badge(note.color)
        note.festive -> colors.primary
        else -> colors.secondary
    }
    // A long tag cut where it ends, as a title is.
    val cut = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
    val small = modifier.semantics { contentDescription = note.say }
    Text(
        note.text,
        if (cut) small.height(dayTextHigh(context, note.text, width, scale, colors)) else small,
        style = TextStyle(color = color, fontSize = NOTE.sp * scale, textAlign = align, fontFamily = colors.font),
        maxLines = if (cut) 2 else 1,
    )
}

/** How high `DayText` is. */
private fun dayTextHigh(context: Context, text: String, width: Int, scale: Float, colors: Colors) =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) firstLine(context, text, width, NOTE * scale, colors.face()) else high(context, text, NOTE * scale, colors.face())

/** A day of the month without titles, as `look` has it: its number, 休 or 班 beside it, what is written with it and a dot
 * for each of up to three tasks due on it; a line around the one `picked`. All of it picks it. In at most nine views, two
 * more with 休 or 班 and for the one picked, so that the widget's 500 are enough (see `Cell`). */
@Composable
private fun DotDay(modifier: GlanceModifier, context: Context, day: MonthDay, picked: Boolean, look: DotLook, scale: Float) {
    val colors = LocalColors.current
    val tapped = modifier.fillMaxHeight().padding(top = look.gap, start = DAY_MARGIN, end = DAY_MARGIN).clickable(pick(day.date))
    val cell = if (picked) tapped.background(ImageProvider(R.drawable.widget_picked), colorFilter = ColorFilter.tint(colors.primary)) else tapped
    val mark = if (day.today) look.markToday else look.mark
    Column(cell, horizontalAlignment = Alignment.CenterHorizontally) {
        if (day.holiday == null || mark == null) {
            DayNumber(day, scale, look.number)
        } else {
            Row {
                DayNumber(day, scale, look.number)
                HolidayMark(context, day.holiday, false, !day.inMonth, scale * mark)
            }
        }
        if (look.text) day.note?.let { DayText(GlanceModifier.fillMaxWidth(), context, it, day.inMonth, TextAlign.Center, look.width, scale) }
        if (look.dots) Dots(day.dots, look.gap)
    }
}

/** A day's number, `sp` large, faint in another month; today's in a disc of the primary colour, as the app's month: one
 * view, as `HolidayMark` is, rounded from Android 12 on, and no higher than the other days' numbers. Two
 * digits nearly fill one as wide: the narrowest widget has room for no more beside 休 or 班. */
@Composable
private fun DayNumber(day: MonthDay, scale: Float, sp: Float = 12f) {
    val em = em(LocalContext.current, sp * scale)
    val colors = LocalColors.current
    Text(
        "${day.number}",
        GlanceModifier.background(if (day.today) colors.primary else colors.none).cornerRadius(em)
            .padding(horizontal = if (!day.today) 0.dp else if (day.number < 10) em * 3 / 8 else em / 8),
        style = TextStyle(
            color = if (day.today) colors.onPrimary else if (day.inMonth) colors.text else colors.done,
            fontSize = sp.sp * scale,
            fontWeight = if (day.today) FontWeight.Bold else colors.medium,
            fontFamily = colors.font,
        ),
    )
}

/** A title on a day, a line, on the ground of its block, as the time grid's; that of a later time,
 * a ring there, on a faint one here: a ground of an image takes two views more. None between two: a view
 * each, the rounded corners part them. A bar across days is as `wide` as it goes, as high as its lane, `high`, and
 * its title `inset` by more where it comes from past the edge. */
@Composable
private fun Label(block: Block, width: Int, scale: Float, wide: GlanceModifier = GlanceModifier.fillMaxWidth(), high: Dp? = null, inset: Dp = LABEL_PADDING) {
    val colors = LocalColors.current.let { if (block.mine) it else it.theirs }
    val (_, ground, text) = blockOf(block)
    val title = block.text
    // Cut where it ends, as the app's: from Android 12 the line after it is out of its height. Glance's `Text`
    // ends what doesn't fit with “…”, as it does before, where a fixed height takes two views more than the
    // month has to spare.
    val cut = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
    val (context, face) = LocalContext.current to colors.face(colors.medium)
    // How many there are, whole.
    val sp = if (block.id != null) 10f * scale else fitting(context, title, 10f * scale, face, (width / context.resources.displayMetrics.density).dp)
    val line = if (cut) firstLine(context, title, width, sp, face) else 0.dp
    // A bar is as high as any line: below one that is less, the next would show.
    val under = if (high == null) 1.dp else maxOf(1.dp, high - 1.dp - line)
    val label = wide.background(if (block.state == State.LATER) colors.divider else ground).cornerRadius(ROUND).padding(start = inset, end = LABEL_PADDING, top = 1.dp, bottom = under)
    Text(
        title,
        if (cut) label.height(high ?: (line + 2.dp)) else label,
        style = TextStyle(
            color = text,
            fontSize = sp.sp,
            fontWeight = colors.medium,
            textDecoration = if (block.state == State.DONE) TextDecoration.LineThrough else TextDecoration.None,
            fontFamily = colors.font,
        ),
        maxLines = if (cut) 2 else 1,
    )
}

/** A lane of a week's tasks across days, `top` under the week's line: each bar from its first day there to its last,
 * a day `wide`, `high` high, its title from the left; a margin in where it starts or ends, and past the edge, its
 * rounded corners off, where it goes on from the week before or into the next. */
@Composable
private fun Lane(bars: List<Bar>, top: Dp, wide: Dp, high: Dp, scale: Float) {
    val left = { b: Bar -> if (b.starts) wide * b.a + DAY_MARGIN else -ROUND }
    val right = { b: Bar -> if (b.ends) wide * (b.b + 1) - DAY_MARGIN else wide * 7 + ROUND }
    val (from, on) = !bars.first().starts to !bars.last().ends
    // Past an edge, the row's bars are placed from the other, or from the middle, past both by as much: Glance has
    // no margins.
    val (align, edges) = when {
        from && on -> Alignment.CenterHorizontally to GlanceModifier
        from -> Alignment.End to GlanceModifier.padding(end = wide * 7 - right(bars.last()))
        else -> Alignment.Start to GlanceModifier.padding(start = left(bars.first()))
    }
    Row(GlanceModifier.fillMaxWidth().padding(top = top).then(edges), horizontalAlignment = align) {
        bars.forEachIndexed { i, b ->
            if (i > 0) Spacer(GlanceModifier.width(left(b) - right(bars[i - 1])))
            val inset = LABEL_PADDING + if (b.starts) 0.dp else ROUND
            val room = (right(b) - left(b) - inset - LABEL_PADDING).value * LocalContext.current.resources.displayMetrics.density
            Label(b.block, room.toInt(), scale, GlanceModifier.width(right(b) - left(b)), high, inset)
        }
    }
}

/** How high the first line of `text` is, `width` pixels wide, in `sp` large text in `face`, with the system's font
 * size and the fonts it falls back to, as a `TextView` lays it out: not the whole text on a line, a higher font
 * of a later line would have some of that show. */
@RequiresApi(Build.VERSION_CODES.S)
private fun firstLine(context: Context, text: String, width: Int, sp: Float, face: Typeface): Dp {
    val metrics = context.resources.displayMetrics
    val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, metrics)
        typeface = face
    }
    val layout = StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
        .setBreakStrategy(LineBreaker.BREAK_STRATEGY_HIGH_QUALITY)
        .setUseLineSpacingFromFallbacks(true)
        .build()
    return (layout.getLineBottom(0) / metrics.density).dp
}

/** `dots`, as the app's month: those overdue
 * first, in the error colour, the rest in their folders'; `gap` above them. Those of a colour side by side are a text. */
@Composable
private fun Dots(dots: List<Dot>, gap: Dp = DOTS_TOP) {
    val (colors, size) = LocalColors.current to dotSize(LocalContext.current)
    val runs = mutableListOf<Pair<ColorProvider, Int>>()
    for (c in dots.map(colors::of)) {
        if (runs.lastOrNull()?.first == c) runs[runs.lastIndex] = c to runs.last().second + 1 else runs += c to 1
    }
    Row(GlanceModifier.fillMaxWidth().padding(top = gap), horizontalAlignment = Alignment.CenterHorizontally) {
        runs.forEachIndexed { i, (c, n) -> Text((if (i > 0) "\u2009" else "") + List(n) { "●" }.joinToString("\u2009"), style = TextStyle(color = c, fontSize = size.sp, fontFamily = colors.font)) }
    }
}

class MonthWidgetReceiver : WidgetReceiver(Kind.MONTH)
