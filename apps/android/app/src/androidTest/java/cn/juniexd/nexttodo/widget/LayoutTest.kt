package cn.juniexd.nexttodo.widget

import android.appwidget.AppWidgetHostView
import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Build
import android.os.Parcel
import android.view.View
import android.view.View.MeasureSpec
import android.view.ViewGroup
import android.widget.AdapterView
import android.widget.RemoteViews
import android.widget.TextView
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.DpSize
import androidx.glance.GlanceId
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.compose
import androidx.glance.appwidget.provideContent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import cn.juniexd.nexttodo.Language
import cn.juniexd.nexttodo.Palettes
import java.io.File
import java.util.Locale
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Looks for what has no room in the widgets, each drawn and laid out as a launcher does (docs/android/widgets.md#版面检查). Run by
 * widgets.sh, which takes what it finds from the app's files: `wrong.txt`, with a picture of each, and `seen.txt`. */
@RunWith(AndroidJUnit4::class)
class LayoutTest {
    /** What changes how long what the widgets say is, and how large it is drawn. */
    private class Setting(val name: String, val language: String, val fontScale: Float, val density: Int, val look: Look = Look(), val serif: Boolean = false) {
        fun context(app: Context): Context = app.createConfigurationContext(
            Configuration(app.resources.configuration).also {
                it.setLocale(Locale.forLanguageTag(language))
                it.fontScale = fontScale
                it.densityDpi = density
            },
        )
    }

    private val settings = listOf(
        Setting("中文", "zh-CN", 1f, 420),
        Setting("中文、字小、没有标题栏", "zh-CN", 0.85f, 320, Look(title = false, refresh = false, add = false, size = "small")),
        Setting("中文、字大、衬线、写文件夹", "zh-CN", 1.3f, 440, Look(folders = "show", size = "large"), serif = true),
        Setting("中文、字最大、倒数日", "zh-CN", 2f, 480, Look(due = "countdown", size = "large")),
        Setting("英文", "en-US", 1f, 560, Look(folders = "show")),
        Setting("英文、字大、倒数日", "en-US", 1.3f, 420, Look(due = "countdown")),
        Setting("英文、字最大", "en-US", 2f, 480, Look(size = "large")),
    )

    private class Only(val content: @Composable () -> Unit) : GlanceAppWidget() {
        override val sizeMode = SizeMode.Single
        override suspend fun provideGlance(context: Context, id: GlanceId) = provideContent { content() }

        // Not its message in the widget's place.
        override fun onCompositionError(context: Context, glanceId: GlanceId, appWidgetId: Int, throwable: Throwable) = throw throwable
    }

    /** What is wrong, where: the same in many sizes, or of several days, is one. */
    private class Wrong(val said: String, val picture: Int, val at: MutableList<String> = mutableListOf())

    @Test
    fun everythingHasRoom() = runBlocking {
        val app = InstrumentationRegistry.getInstrumentation().targetContext
        val out = File(app.filesDir, "layout")
        out.deleteRecursively()
        out.mkdirs()
        val wrong = linkedMapOf<String, Wrong>()
        var seen = 0
        for (setting in settings) {
            val context = setting.context(app)
            setting.look.write(Widget.prefs(app).edit()).commit()
            Language.set(app, context.resources.configuration.locales[0].language)
            val scenes = Scenes(app, context, Palettes.EMERALD.copy(serif = setting.serif))
            Agenda.label(app, scenes.written)
            // Before Android 12 the rows of a list come from a service of the app's, which answers launchers alone.
            val cases = scenes.all().filter { !it.listed || Build.VERSION.SDK_INT >= Build.VERSION_CODES.S }.flatMap { scene -> scene.sizes.map { scene to it } }
            seen += cases.size
            val drawing = { scene: Scene, size: DpSize -> async(Dispatchers.Default) { runCatching { withTimeout(20_000) { Only { scene.content() }.compose(context, size = size) } } } }
            // Glance takes half a second over each, most of it waiting: many at once; and one that came to nothing among so many, again by itself.
            for (some in cases.chunked(AT_ONCE)) {
                val drawn = some.map { (scene, size) -> drawing(scene, size) }.awaitAll()
                for ((case, first) in some.zip(drawn)) {
                    val (scene, size) = case
                    withContext(Dispatchers.Main) {
                        var widget = laidOut(context, first, size)
                        repeat(AGAIN) { if (widget.isFailure) widget = laidOut(context, drawing(scene, size).await(), size) }
                        val found = widget.fold({ (view, heavy) -> Misplaced(scenes.theirs, scenes.titles.toSet(), scene.grid).of(view) + heavy.associateWith { view } }, { mapOf("画不出来：$it" to null) })
                        for ((what, part) in found) {
                            val it = wrong.getOrPut("${scene.name}：$what".replace(Regex("\\d+"), "1")) { Wrong("${scene.name}：$what", wrong.size + 1).also { new -> part?.let { p -> save(p, File(out, "${new.picture}.png")) } } }
                            it.at += "${setting.name} ${size.width.value.toInt()}×${size.height.value.toInt()}"
                        }
                    }
                }
            }
        }
        File(out, "seen.txt").writeText("$seen\n")
        File(out, "wrong.txt").writeText(wrong.values.joinToString("") { "${it.picture}. ${it.said}\n   ${it.at.distinct().joinToString("；")}\n" })
        assertTrue("${wrong.size} 处放不下", wrong.isEmpty())
    }

    /** `drawn` laid out as `size`, with what is said of its weight. */
    private fun laidOut(context: Context, drawn: Result<RemoteViews>, size: DpSize) = drawn.mapCatching { views -> laidOut(context, views, size).also { check(says(it)) { "空白" } } to weight(views) }

    private fun says(view: View): Boolean = view is TextView && view.text.isNotBlank() || view is AdapterView<*> && view.count > 0 || view is ViewGroup && (0 until view.childCount).any { says(view.getChildAt(it)) }

    private fun laidOut(context: Context, drawn: RemoteViews, size: DpSize): AppWidgetHostView {
        val host = AppWidgetHostView(context)
        host.addView(drawn.apply(context, host))
        val density = context.resources.displayMetrics.density
        val (width, height) = (size.width.value * density).roundToInt() to (size.height.value * density).roundToInt()
        host.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY))
        host.layout(0, 0, width, height)
        return host
    }

    private fun save(part: View, to: File) {
        val picture = Bitmap.createBitmap(part.width, part.height, Bitmap.Config.ARGB_8888).also { part.draw(Canvas(it)) }
        to.outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    /** Whether the launcher would take `drawn`, its updates of every widget stopping at too much (docs/android/widgets.md#接下来). */
    private fun weight(drawn: RemoteViews): List<String> {
        val parcel = Parcel.obtain()
        drawn.writeToParcel(parcel, 0)
        val size = parcel.dataSize().also { parcel.recycle() }
        return if (size > MOST_BYTES) listOf("交给桌面的有 ${size / 1024} KB") else emptyList()
    }

    private companion object {
        const val AT_ONCE = 32
        const val AGAIN = 3

        /** Of 508 KB a launcher takes at once: some room left for other updates on the way. */
        const val MOST_BYTES = 430 * 1024
    }
}
