package cn.juniexd.nexttodo

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/** What a shortcut on the home screen opens: never seen, it has the app open `QuickAddActivity` with the same intent. Behind one the
 * home screen opens itself ColorOS 17 shows its starting picture, white and then black, in place of what is there
 * (docs/android.md#快速添加小窗). */
class QuickAddEntry : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        startActivity(Intent(intent).setClass(this, QuickAddActivity::class.java).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        finish()
    }
}
