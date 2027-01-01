package cn.juniexd.nexttodo.widget

import android.content.res.Resources
import android.graphics.Rect
import android.graphics.RectF
import android.text.Spanned
import android.text.TextPaint
import android.text.style.MetricAffectingSpan
import android.view.View
import android.view.ViewGroup
import android.widget.AdapterView
import android.widget.ImageView
import android.widget.TextView
import kotlin.math.max
import kotlin.math.min

/** What is laid out wrong in a widget, by the rules in docs/android/widgets.md#版面检查. What the user wrote, `theirs`, is cut where
 * it has no room, and `titles` leave less of it to what is beside them; what the widget says itself never is. In a `grid`, a title has two lines at once. */
internal class Misplaced(private val theirs: Set<String>, private val titles: Set<String>, private val grid: Boolean) {
    /** Where a line of text is drawn, as much of it as shows. */
    private class Line(val text: TextView, val ink: RectF)

    private val found = linkedMapOf<String, View>()
    private lateinit var root: View

    /** What is wrong with `widget`, laid out, each with the part of it that is: all of it, or a row of its list. */
    fun of(widget: View): Map<String, View> {
        look(widget)
        return found
    }

    private fun wrong(what: String) {
        found.getOrPut(what) { root }
    }

    private fun look(part: View) {
        root = part
        val lines = mutableListOf<Line>()
        val tapped = mutableListOf<RectF>()
        val all = RectF(0f, 0f, root.width.toFloat(), root.height.toFloat())
        walk(root, 0f, 0f, all, lines, tapped)
        for ((i, a) in lines.withIndex()) for (b in lines.drop(i + 1)) {
            val both = RectF(a.ink)
            if (a.text !== b.text && both.intersect(b.ink) && both.width() > SLACK && both.height() > SLACK) wrong("“${a.text.text}”和“${b.text.text}”叠在一起")
        }
        val step = 3 * root.resources.displayMetrics.density
        val gap = points(all.height(), step).firstNotNullOfOrNull { y -> points(all.width(), step).find { x -> tapped.none { it.contains(x, y) } }?.let { it to y } }
        if (gap != null) wrong((if (lines.isEmpty()) "" else "“${lines.first().text.text}”一旁") + "有点了没反应的空隙（${(gap.first * 3 / step).toInt()}，${(gap.second * 3 / step).toInt()}）")
    }

    /** From just inside one edge to just inside the other. */
    private fun points(length: Float, step: Float) = generateSequence(0.5f) { it + step }.takeWhile { it < length - 0.5f } + (length - 0.5f)

    /** Looks at `v`, its corner at `left` and `top`, of which what is in `clip` shows. */
    private fun walk(v: View, left: Float, top: Float, clip: RectF, lines: MutableList<Line>, tapped: MutableList<RectF>) {
        if (v.visibility != View.VISIBLE) return
        val box = RectF(left, top, left + v.width, top + v.height)
        if (v.isClickable || v.getTag(FILL_IN) != null) tapped += box
        val shows = RectF(box).apply { if (!intersect(clip)) setEmpty() }
        when {
            v is TextView -> if (v.text.isNotBlank()) lines += said(v, left, top, shows)
            v is ImageView -> if (v.drawable != null && v.scaleType != ImageView.ScaleType.FIT_XY) {
                val picture = RectF(left + v.paddingLeft, top + v.paddingTop, left + v.width - v.paddingRight, top + v.height - v.paddingBottom)
                if (!within(picture, clip)) wrong("图标“${v.contentDescription ?: ""}”被切掉（${beyond(picture, clip)}）")
            }
            v is AdapterView<*> -> root.let { whole ->
                rows(v)
                root = whole
            }
            v is ViewGroup -> for (i in 0 until v.childCount) v.getChildAt(i).let { walk(it, left + it.left, top + it.top, shows, lines, tapped) }
        }
    }

    /** The rows of `list`, each by itself, however far down: with a title on two lines only where all of them fit, and where there is
     * room for one. */
    private fun rows(list: AdapterView<*>) {
        val adapter = list.adapter ?: return
        val rows = (0 until adapter.count).map { adapter.getView(it, null, list) }
        for (row in rows) {
            row.measure(View.MeasureSpec.makeMeasureSpec(list.width, View.MeasureSpec.EXACTLY), View.MeasureSpec.UNSPECIFIED)
            row.layout(0, 0, row.measuredWidth, row.measuredHeight)
            look(row)
        }
        if (grid) return
        val spare = list.height - rows.sumOf { it.height }
        val said = rows.flatMap(::texts).filter { it.text.toString() in titles }
        root = rows.firstOrNull() ?: return
        said.find { it.lineCount > 1 && spare < 0 }?.let { wrong("“${it.text}”写成两行，列表就放不下了（差 ${-spare} 像素）") }
        said.find { it.layout != null && it.maxLines == 1 && cut(it) && spare > it.lineHeight + 1 }?.let { wrong("“${it.text}”放得下两行，只写了一行（还有 $spare 像素）") }
    }

    private fun texts(v: View): List<TextView> = when (v) {
        is TextView -> listOf(v)
        is ViewGroup -> (0 until v.childCount).flatMap { texts(v.getChildAt(it)) }
        else -> emptyList()
    }

    /** The lines of `t` that show, and what is wrong with them. */
    private fun said(t: TextView, left: Float, top: Float, shows: RectF): List<Line> {
        val text = t.text.toString()
        val layout = t.layout
        val room = t.width - t.totalPaddingLeft - t.totalPaddingRight
        if (layout == null || room <= 0 || t.height <= 0) {
            wrong("“$text”没有地方")
            return emptyList()
        }
        val own = text !in theirs
        if (own && cut(t)) wrong("“$text”写不全")
        if (text in titles && cut(t) && room < 3.5f * t.textSize - SLACK && beside(t)) wrong("“$text”只剩不到 3 个半字，地方让给了旁边的")
        // A `TextView` cuts what it has no room for at its padding.
        val seen = RectF(shows).apply { bottom = min(bottom, top + t.height - if (layout.height > t.height - t.totalPaddingTop - t.totalPaddingBottom) t.totalPaddingBottom else 0) }
        // In the font and the weight its spans give it.
        val paint = TextPaint(t.paint).also { paint -> (t.text as? Spanned)?.getSpans(0, text.length, MetricAffectingSpan::class.java)?.forEach { it.updateMeasureState(paint) } }
        val lines = (0 until min(layout.lineCount, t.maxLines)).map { i ->
            val from = layout.getLineStart(i)
            val end = if (layout.getEllipsisCount(i) > 0) from + layout.getEllipsisStart(i) else layout.getLineVisibleEnd(i)
            val ink = Rect().also { paint.getTextBounds(text, from, min(max(end, from), text.length), it) }
            val (x, y) = left + t.totalPaddingLeft + layout.getLineLeft(i) to top + t.totalPaddingTop + layout.getLineBaseline(i)
            Line(t, RectF(x + ink.left, y + ink.top, x + ink.right, y + ink.bottom))
        }.filter { !it.ink.isEmpty }
        for ((i, line) in lines.withIndex()) {
            // Letters lean out of the room they take, serif ones more, and the larger, the further.
            if (within(line.ink, seen, t.textSize / 20)) continue
            // A title cut where its first line ends has the next out of sight, all of it.
            val left = RectF(line.ink).let { if (it.intersect(seen)) it.height() else 0f }
            if (own || i == 0) wrong("“$text”被切掉（${beyond(line.ink, seen)}）") else if (left > SLACK) wrong("“$text”露出下一行的一截")
        }
        return lines.filter { it.ink.intersect(seen) }
    }

    /** Whether `t` leaves out some of its text. */
    private fun cut(t: TextView): Boolean {
        val last = min(t.layout.lineCount, t.maxLines) - 1
        return t.layout.getEllipsisCount(last) > 0 || t.layout.getLineEnd(last) < t.text.trimEnd().length
    }

    /** Whether something is written beside `t`, which it could have the room of. */
    private fun beside(t: TextView) = (t.parent as ViewGroup).let { row -> (0 until row.childCount).map(row::getChildAt).any { it !== t && it.right > t.right && texts(it).isNotEmpty() } }

    /** How much of `a` is out of `b`, in pixels. */
    private fun beyond(a: RectF, b: RectF) =
        listOf("左" to b.left - a.left, "上" to b.top - a.top, "右" to a.right - b.right, "下" to a.bottom - b.bottom).filter { it.second > SLACK }.joinToString("，") { (side, by) -> "$side ${by.toInt()} 像素" }

    private fun within(a: RectF, b: RectF, more: Float = 0f) = max(SLACK, more).let { a.left >= b.left - it && a.top >= b.top - it && a.right <= b.right + it && a.bottom <= b.bottom + it }

    private companion object {
        /** In pixels: what rounding takes, and a letter leaning out of its box. */
        const val SLACK = 1.5f

        /** Where a row's own tap is kept, which its list answers. */
        val FILL_IN = Resources.getSystem().getIdentifier("fillInIntent", "id", "android")
    }
}
