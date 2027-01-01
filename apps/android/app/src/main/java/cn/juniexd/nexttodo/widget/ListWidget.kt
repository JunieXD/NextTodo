package cn.juniexd.nexttodo.widget

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.unit.Dp
import androidx.glance.ColorFilter
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.action.Action
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ColumnScope
import androidx.glance.layout.ContentScale
import androidx.glance.layout.fillMaxSize
import cn.juniexd.nexttodo.AppActivity
import cn.juniexd.nexttodo.Language
import cn.juniexd.nexttodo.QuickAddActivity
import cn.juniexd.nexttodo.R
import cn.juniexd.nexttodo.forUser
import java.time.LocalDate
import java.time.LocalTime

/** A widget of `kind`, which shows a list (`Widget`): drawn once, at the size it has on the home screen; in the launcher's list of widgets, `wide` and `high`. */
abstract class ListWidget(private val kind: Kind, wide: Dp, high: Dp) : GlanceAppWidget() {
    override val sizeMode = SizeMode.Single

    override val previewSizeMode = previewAt(wide, high)

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val widget = GlanceAppWidgetManager(context).getAppWidgetId(id)
        val changes = Widget.changes(context, kind, widget)
        // Glance keeps a session going for a while after an update or a tap, and updates during it
        // only recompose: what to show is read here, again on every change.
        val first = Widget.firstShown(context, widget) { Widget.shown(context, kind, widget).also { it.said } }
        provideContent {
            val shown = Owed.shown(widget, first, changes)
            AtItsSize(widget) { Drawn(shown) }
        }
    }

    override suspend fun providePreview(context: Context, widgetCategory: Int) = provideContent { Drawn(Sample.shown(context, kind)) }

    /** `shown`, in its colours. */
    @Composable
    internal fun Drawn(shown: Shown) = CompositionLocalProvider(LocalColors provides Colors(shown.look, shown.palettes)) { Card { Content(shown.speaking, shown) } }

    @Composable
    internal abstract fun ColumnScope.Content(context: Context, shown: Shown)
}

/** A widget's background, with `content` over it. An image, which rounds it before Android 12 too, where
 * Glance's corners do nothing; from 12 on, they also clip what is drawn over it. The image's alpha makes
 * it translucent: a tint takes that of the image, whatever its own. */
@Composable
internal fun Card(content: @Composable ColumnScope.() -> Unit) {
    val colors = LocalColors.current
    Box(GlanceModifier.fillMaxSize().cornerRadius(R.dimen.widget_radius)) {
        Image(
            ImageProvider(R.drawable.widget_card),
            null,
            alpha = colors.opacity,
            modifier = GlanceModifier.fillMaxSize(),
            contentScale = ContentScale.FillBounds,
            colorFilter = ColorFilter.tint(colors.background),
        )
        Column(GlanceModifier.fillMaxSize(), content = content)
    }
}

/** Opens the app at `nexttodo://…`, which the web app reads (`apps/web/src/mobile/links.ts`). */
internal fun open(context: Context, url: String) =
    actionStartActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url), context, AppActivity::class.java))

/** Opens the quick add card: what is added goes `into` that folder, where the card has it by default, due `on` a day, at a
 * time `at` on it; or is for the `page` of a filter to list. */
internal fun quickAdd(context: Context, into: String?, on: LocalDate? = null, at: LocalTime? = null, page: Page? = null): Action {
    val intent = Intent(context, QuickAddActivity::class.java)
    into?.let { intent.putExtra(QuickAddActivity.INTO, it) }
    page?.let { intent.putExtra(QuickAddActivity.FILTER, it.id) }
    on?.let { intent.putExtra(QuickAddActivity.ON, it.toString()) }
    at?.let { intent.putExtra(QuickAddActivity.AT, it.toString()) }
    return actionStartActivity(intent)
}

/** Runs `fetch`, telling the user should it fail. */
internal suspend fun refreshing(context: Context, fetch: suspend () -> Unit) {
    try {
        fetch()
    } catch (e: Exception) {
        val speaking = Language.speaking(context)
        Widget.toast(context, forUser(speaking, speaking.getString(R.string.refreshing), e))
    }
}
