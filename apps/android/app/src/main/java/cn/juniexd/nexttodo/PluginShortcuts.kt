package cn.juniexd.nexttodo

import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.graphics.RectF
import android.net.Uri
import android.util.Base64
import androidx.appcompat.content.res.AppCompatResources
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.createBitmap
import androidx.core.graphics.drawable.IconCompat
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.roundToInt

/** The plugins' shortcuts in the menu of the app's icon, after “快速添加” (docs/android.md#插件的快捷入口): each opens a small window of
 * the plugin's over the app in use, `QuickAddActivity`. */
object PluginShortcuts {
    /** Of their links, `nexttodo://shortcut/<plugin>/<id>`. */
    const val HOST = "shortcut"

    /** The plugin and the shortcut `link` is of: a plugin's ID has slashes of its own. */
    fun of(link: Uri): Pair<String, String> {
        val path = link.path.orEmpty().removePrefix("/")
        return path.substringBeforeLast('/', "") to path.substringAfterLast('/')
    }

    /** Opens shortcut `id` of `plugin`. */
    fun intent(context: Context, plugin: String, id: String): Intent =
        Intent(Intent.ACTION_VIEW, Uri.Builder().scheme("nexttodo").authority(HOST).path("$plugin/$id").build(), context, QuickAddActivity::class.java)

    /** Puts `shortcuts`, `{plugin, id, title, of?, icon?}` as the page has them, in the menu: as many of the first as the system takes.
     * Those the user has on the home screen are greyed there once gone, and back again as they are. */
    fun set(context: Context, shortcuts: JSONArray) {
        val all = (0 until shortcuts.length()).map { made(context, shortcuts.getJSONObject(it), it) }
        // “快速添加” is one of them.
        val plugins = all.take(ShortcutManagerCompat.getMaxShortcutCountPerActivity(context) - 1)
        if (QuickAddShortcuts.dynamic) {
            val shortcuts = listOf(QuickAddShortcuts.info(context)) + plugins.map { it.platform(context) }
            context.getSystemService(ShortcutManager::class.java).setDynamicShortcuts(shortcuts)
        } else {
            ShortcutManagerCompat.setDynamicShortcuts(context, plugins.map { it.compat(context) })
        }
        val pinned = ShortcutManagerCompat.getShortcuts(context, ShortcutManagerCompat.FLAG_MATCH_PINNED).filter { it.intent.data?.host == HOST }
        val (there, gone) = pinned.partition { p -> all.any { it.id == p.id } }
        if (there.isNotEmpty()) ShortcutManagerCompat.enableShortcuts(context, there)
        if (gone.isNotEmpty()) ShortcutManagerCompat.disableShortcuts(context, gone.map { it.id }, Language.speaking(context).getString(R.string.shortcut_gone))
    }

    private fun made(context: Context, s: JSONObject, rank: Int): Entry {
        val (plugin, id, title) = listOf("plugin", "id", "title").map(s::getString)
        val icon = if (s.has("icon")) tile(context, Base64.decode(s.getString("icon"), Base64.DEFAULT)) else IconCompat.createWithResource(context, R.mipmap.ic_launcher)
        return Entry("$plugin/$id", title, if (s.has("of")) "$title · ${s.getString("of")}" else title, icon, intent(context, plugin, id), rank + 1)
    }

    private class Entry(
        val id: String, private val shortLabel: String, private val longLabel: String,
        private val icon: IconCompat, private val intent: Intent, private val rank: Int,
    ) {
        fun compat(context: Context): ShortcutInfoCompat = ShortcutInfoCompat.Builder(context, id)
            .setShortLabel(shortLabel)
            .setLongLabel(longLabel)
            .setIcon(icon)
            .setIntent(intent)
            .setRank(rank)
            .build()

        /** AndroidX cannot set a launch theme, and ColorOS otherwise picks the app's light one. */
        fun platform(context: Context): ShortcutInfo {
            val builder = ShortcutInfo.Builder(context, id)
                .setShortLabel(shortLabel)
                .setLongLabel(longLabel)
                .setIcon(icon.toIcon(context))
                .setIntent(intent)
                .setRank(rank)
            if (QuickAddActivity.startsOpaque()) builder.setStartingTheme(R.style.QuickAdd_ColorOs)
            return builder.build()
        }
    }

    /** `png`, a shape, in white on the app icon's tile, as large as the plus of “快速添加” on its. */
    private fun tile(context: Context, png: ByteArray): IconCompat {
        val side = (108 * context.resources.displayMetrics.density).roundToInt()
        val tile = createBitmap(side, side, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(tile)
        AppCompatResources.getDrawable(context, R.drawable.ic_launcher_background)!!.apply { setBounds(0, 0, side, side) }.draw(canvas)
        val edge = side * 30 / 108f
        val white = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply { colorFilter = PorterDuffColorFilter(Color.WHITE, PorterDuff.Mode.SRC_IN) }
        canvas.drawBitmap(BitmapFactory.decodeByteArray(png, 0, png.size), null, RectF(edge, edge, side - edge, side - edge), white)
        return IconCompat.createWithAdaptiveBitmap(tile)
    }
}
