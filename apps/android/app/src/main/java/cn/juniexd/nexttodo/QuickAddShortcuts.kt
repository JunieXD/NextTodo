package cn.juniexd.nexttodo

import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.os.Build

/** The quick add entry in the menu of the app's icon, and the shortcut tools pin from it. */
object QuickAddShortcuts {
    const val ID = "quick_add"
    private const val PINNED_ID = "quick_add_pinned"

    /** From Android 12 a shortcut can choose its launch theme. On ColorOS this keeps the
     * package's light main-app splash from appearing behind the quick add window. */
    val dynamic = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S

    fun info(context: Context, id: String = ID): ShortcutInfo {
        val builder = ShortcutInfo.Builder(context, id)
            .setShortLabel(context.getString(R.string.quick_add))
            .setIcon(Icon.createWithResource(context, R.drawable.ic_shortcut_add))
            .setIntent(Intent(Intent.ACTION_VIEW).setClass(context, QuickAddActivity::class.java))
        if (id == ID) builder.setRank(0)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && QuickAddActivity.startsOpaque()) {
            builder.setStartingTheme(R.style.QuickAdd_ColorOs)
        }
        return builder.build()
    }

    /** Adds or updates only quick add: plugin shortcuts already on the launcher stay there. */
    fun publish(context: Context) {
        if (!dynamic) return
        context.getSystemService(ShortcutManager::class.java).addDynamicShortcuts(listOf(info(context)))
    }

    fun pinned(context: Context): ShortcutInfo = info(context, PINNED_ID)
}
