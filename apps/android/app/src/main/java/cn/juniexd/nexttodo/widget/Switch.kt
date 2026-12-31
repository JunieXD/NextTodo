package cn.juniexd.nexttodo.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.SharedPreferences
import androidx.annotation.DrawableRes
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.ColorFilter
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.ColumnScope
import androidx.glance.layout.Row
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import cn.juniexd.nexttodo.R
import java.util.concurrent.TimeUnit
import org.json.JSONObject

/** What a widget can be switched to at its title (docs/android/widgets.md#切换文件夹): its `folders`, none for nothing to
 * switch among; the one it `shows`, none for all it lists; and whether it has them in place of what it shows, for one to be
 * `picking`. What is added from it goes `into` the folder it shows or the only one it lists, or where the quick add card has it. */
data class Switch(val folders: List<Folder> = emptyList(), val shows: Folder? = null, val picking: Boolean = false, val into: String? = null, private val direct: Boolean = false) {
    /** By its `name` where they are listed, under it or with those it is in. */
    data class Folder(val id: String, val path: String, val name: String) {
        val title get() = path.substringAfterLast('/')
    }

    /** Whether the widget shows what is in the folder at `path`: in the one shown, and in those in it unless the widget lists
     * only what is directly in its folders. */
    fun has(path: String) = shows == null || path == shows.path || !direct && path.startsWith("${shows.path}/")

    companion object {
        /** The app's (`switchOf` in apps/web/src/mobile/widget-data.ts), as JSON `{into?, folders: [{id, path, name}]}`; none before
         * it gave any. */
        private const val SWITCH = "switch"

        /** The ID of the folder shown. */
        private const val SHOWS = "shows"
        private const val PICKING = "picking"

        fun read(prefs: SharedPreferences): Switch {
            val kept = prefs.getString(SWITCH, null)?.let(::JSONObject) ?: return Switch()
            val list = kept.getJSONArray("folders")
            val folders = (0 until list.length()).map(list::getJSONObject).map { Folder(it.getString("id"), it.getString("path"), it.getString("name")) }
            // Deleted since, or not in the widget's filter any more, it is back to all.
            val shows = prefs.getString(SHOWS, null)?.let { id -> folders.find { it.id == id } }
            return Switch(folders, shows, folders.isNotEmpty() && prefs.getBoolean(PICKING, false), shows?.id ?: kept.optString("into").ifEmpty { null }, Filter.read(prefs).direct)
        }

        fun write(edit: SharedPreferences.Editor, switch: String?): SharedPreferences.Editor = edit.putString(SWITCH, switch)

        fun pick(edit: SharedPreferences.Editor, picking: Boolean): SharedPreferences.Editor = edit.putBoolean(PICKING, picking)

        /** To the folder `to`, none for all, the folders put away. */
        fun turn(edit: SharedPreferences.Editor, to: String?): SharedPreferences.Editor = pick(edit.putString(SHOWS, to), false)

        fun forget(edit: SharedPreferences.Editor): SharedPreferences.Editor = turn(write(edit, null), null)
    }
}

/** How wide the arrow after the title is, with the space before it. */
internal val ARROW = 22.dp

/** After the title, that a tap on it lists the folders, or puts them away. */
@Composable
internal fun Arrow(context: Context, picking: Boolean) {
    val colors = LocalColors.current
    Image(
        ImageProvider(if (picking) R.drawable.ic_widget_fold else R.drawable.ic_widget_unfold),
        context.getString(R.string.switch_folder),
        alpha = colors.iconAlpha,
        modifier = GlanceModifier.size(ARROW).padding(start = 4.dp, top = 2.dp, bottom = 2.dp),
        colorFilter = ColorFilter.tint(colors.icon),
    )
}

/** In place of what the widget shows, all the rest of it: what it can be switched to, all it lists and each folder with a
 * dot in its colour, the one shown now ticked. Tapped beside them, they are put away.
 *
 * In a box of its own, for the launcher to make a list anew: Glance doesn't count a list's rows in how a widget is made up, so that the
 * folders would come in the list the tasks were in, in rows of those (`FolderItem`). */
@Composable
internal fun ColumnScope.Folders(context: Context, switch: Switch, scale: Float) {
    Box(GlanceModifier.defaultWeight().fillMaxWidth()) {
        Box(GlanceModifier.fillMaxSize().clickable(actionRunCallback<PickFolderAction>())) {}
        Box(GlanceModifier.fillMaxSize()) {
            LazyColumn(GlanceModifier.fillMaxWidth()) {
                items(listOf(null) + switch.folders) { FolderItem(context, it, it == switch.shows, scale) }
            }
        }
    }
}

/** Of the same parts in every row, those it doesn't show clear. Glance 1.2 gives a row made up in a way it hasn't seen the number of one it
 * no longer needs, so that a launcher draws it in what it kept of that one, part by part, by numbers that are others' there: a tick came
 * over a dot, and a row blank (12-31). */
@Composable
private fun FolderItem(context: Context, folder: Switch.Folder?, shown: Boolean, scale: Float) {
    val colors = LocalColors.current
    val to = folder?.let { actionParametersOf(FolderKey to it.id) } ?: actionParametersOf()
    val name = folder?.name ?: context.getString(R.string.all_folders)
    Row(GlanceModifier.fillMaxWidth().padding(horizontal = EDGE, vertical = 10.dp * scale).clickable(actionRunCallback<SwitchAction>(to)), verticalAlignment = Alignment.CenterVertically) {
        Box(GlanceModifier.size(20.dp, 22.dp), contentAlignment = Alignment.CenterStart) {
            Mark(R.drawable.ic_widget_dot.takeIf { folder != null }, 8.dp, folder?.let { colors.mark(it.path).first } ?: colors.primary)
        }
        Text(
            name,
            GlanceModifier.defaultWeight().semantics { contentDescription = if (shown) "$name ${context.getString(R.string.shown_now)}" else name },
            style = TextStyle(color = if (shown) colors.primary else colors.text, fontSize = TITLE_SIZE.sp * scale, fontWeight = if (shown) colors.medium else FontWeight.Normal, fontFamily = colors.font),
            maxLines = 1,
        )
        Mark(R.drawable.ic_widget_tick.takeIf { shown }, 22.dp, colors.primary)
    }
}

/** `picture` in `color`, clear where there is none. */
@Composable
private fun Mark(@DrawableRes picture: Int?, size: Dp, color: ColorProvider) =
    Image(ImageProvider(picture ?: android.R.color.transparent), null, GlanceModifier.size(size), colorFilter = ColorFilter.tint(color))

/** Puts a widget's folders away again with none picked for a while: whoever looks at it next is after what it shows. Not in
 * the composition, which Glance may end first. */
class PutAwayWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        Widget.pick(applicationContext, inputData.getInt(ID, AppWidgetManager.INVALID_APPWIDGET_ID), false)
        return Result.success()
    }

    companion object {
        private const val ID = "id"

        /** For widget `id`, whose folders have just come. */
        fun enqueue(context: Context, id: Int) {
            val request = OneTimeWorkRequestBuilder<PutAwayWorker>().setInitialDelay(20, TimeUnit.SECONDS).setInputData(workDataOf(ID to id)).build()
            WorkManager.getInstance(context).enqueueUniqueWork("widget-put-away-$id", ExistingWorkPolicy.REPLACE, request)
        }
    }
}

private val FolderKey = ActionParameters.Key<String>("folder")

/** Has the widget list the folders it can be switched to, or puts them away. */
class PickFolderAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val id = GlanceAppWidgetManager(context).getAppWidgetId(glanceId)
        Widget.pick(context, id, !Switch.read(Widget.of(context, id)).picking)
    }
}

/** Switches the widget to the folder `FolderKey`, to all it lists without one. */
class SwitchAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) =
        Widget.turn(context, GlanceAppWidgetManager(context).getAppWidgetId(glanceId), parameters[FolderKey])
}
