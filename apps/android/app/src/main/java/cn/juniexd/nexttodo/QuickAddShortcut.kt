package cn.juniexd.nexttodo

import android.app.Activity
import android.content.pm.ShortcutManager
import android.os.Bundle

/** Gives a home screen or a tool that makes shortcuts the old way (`CREATE_SHORTCUT`) one to the quick
 * add card, as the app icon's long press has. */
class QuickAddShortcut : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val shortcut = QuickAddShortcuts.pinned(this)
        setResult(RESULT_OK, getSystemService(ShortcutManager::class.java).createShortcutResultIntent(shortcut))
        finish()
    }
}
