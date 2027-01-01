package cn.juniexd.nexttodo.widget

import android.content.Context
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Build
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.util.TypedValue
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.glance.LocalContext
import androidx.glance.LocalSize

/** How large a task's title is drawn. */
internal const val TITLE_SIZE = 15f

/** A row of a widget's list as it is laid out: `high` with its title on one line, for which there is `wide`; none, of a
 * day's name say. */
internal class ListRow(val high: Dp, val title: String? = null, val wide: Dp = 0.dp)

/** How many lines the title of each of `rows` gets (docs/android/widgets.md#接下来): a second for those that don't fit on
 * one, from the first on, as long as the widget still holds all the rows, `room` high under its header; else one, cut off. */
@Composable
internal fun titleLines(rows: List<ListRow>, room: Dp, scale: Float): List<Int> {
    val context = LocalContext.current
    val (sp, face) = TITLE_SIZE * scale to LocalColors.current.face()
    var left = rows.fold(room) { left, row -> left - row.high }
    return rows.map { row ->
        if (row.title == null || left <= 0.dp || wide(context, row.title, sp, face) <= row.wide) return@map 1
        val second = high(context, row.title, sp, face, row.wide, 2) - high(context, row.title, sp, face, row.wide)
        if (second > left) return@map 1
        left -= second
        2
    }
}

/** How large `sp` large text is in dp, as the system's font size has it. */
internal fun em(context: Context, sp: Float): Dp = context.resources.displayMetrics.let { (TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, it) / it.density).dp }

/** `scale`, or less, for text to be `most` times as large as designed at most, grown by it and by the system's font size: where its room doesn't
 * grow with it. */
internal fun capped(context: Context, scale: Float, most: Float): Float = (em(context, 12f * scale) / 12.dp).let { if (it <= most) scale else scale * most / it }

/** `scale` for what is in the columns of the seven days: as designed for 250dp, four narrow cells, no larger than that where they are as narrow, and as
 * much larger at most as they are wider. */
@Composable
internal fun gridScale(context: Context, scale: Float): Float = capped(context, scale, maxOf(1f, LocalSize.current.width / 250.dp))

/** How wide `text` is on a line, `sp` large in `face`, in whole pixels as a `TextView` makes itself. */
internal fun wide(context: Context, text: String, sp: Float, face: Typeface): Dp {
    val metrics = context.resources.displayMetrics
    return (kotlin.math.ceil(paint(context, sp, face).measureText(text)) / metrics.density).dp
}

/** How high `text` is, `sp` large in `face`, on a line, or on up to `lines` of them, `wide`, as a `TextView` makes itself: in the fonts the letters that
 * show are in, those of Chinese and of emoji being higher. */
internal fun high(context: Context, text: String, sp: Float, face: Typeface, wide: Dp = 10_000.dp, lines: Int = 1): Dp {
    val density = context.resources.displayMetrics.density
    val layout = StaticLayout.Builder.obtain(text, 0, text.length, paint(context, sp, face), (wide.value * density).toInt().coerceAtLeast(0)).setMaxLines(lines).setEllipsize(TextUtils.TruncateAt.END)
    // On a line alone it goes by those fonts only from Android 13 on.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && (lines > 1 || Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)) layout.setUseLineSpacingFromFallbacks(true)
    return (layout.build().height / density).dp
}

/** The sizes text `sp` large may have for it to fit, from that down: as small as can be read at the least. */
internal fun sizes(context: Context, sp: Float): Sequence<Float> = generateSequence(sp) { it - 0.5f }.takeWhile { it == sp || em(context, it) >= 8.dp }

/** How large `text` is to be for a line of it to fit in `room`: `sp`, or less, `least` of that at least. For what a widget says itself, which isn't cut. */
internal fun fitting(context: Context, text: String, sp: Float, face: Typeface, room: Dp, least: Float = 0f): Float =
    sizes(context, sp).takeWhile { it >= sp * least }.let { all -> all.find { wide(context, text, it, face) <= room } ?: all.last() }

private fun paint(context: Context, sp: Float, face: Typeface) = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
    textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, context.resources.displayMetrics)
    typeface = face
}
