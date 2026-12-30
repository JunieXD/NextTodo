package cn.juniexd.nexttodo

import android.app.Application
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import cn.juniexd.nexttodo.reminders.ReminderReceiver
import cn.juniexd.nexttodo.widget.Agenda
import cn.juniexd.nexttodo.widget.Widget
import cn.juniexd.nexttodo.widget.folds
import java.io.File

/** Runs first whenever the app's process starts, for its page, the widget, a reminder or a refresh. */
class NextTodoApp : Application() {
    override fun onCreate() {
        super.onCreate()
        // `Restart`'s process, which ends this one, runs nothing of the app.
        if (processName() != packageName) return
        Zone.apply(this)
        Server.migrate(this)
        RunLog.open(this)
        QuickAddShortcuts.publish(this)
        folds = packageManager.hasSystemFeature("android.hardware.sensor.hinge_angle")
        Channels.create(this)
        // The system tells only receivers registered at run time of the phone being unlocked.
        registerReceiver(ReminderReceiver(), IntentFilter(Intent.ACTION_USER_PRESENT))
        if (Local.on(this)) {
            try {
                Local.open(this)
            } catch (e: Exception) {
                // The page tries again, and says why it failed; the widget asks to open the app.
                RunLog.failed("local mode did not start", e)
            }
        }
        Widget.split(this)
        // To the mode now: in local mode its refreshes need no network (docs/local.md#android).
        if (Widget.placed(this) || Agenda.placed(this)) Widget.schedule(this)
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (level != TRIM_MEMORY_UI_HIDDEN) RunLog.say("memory short, level $level")
    }

    private fun processName(): String =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) Application.getProcessName() else File("/proc/self/cmdline").readText().substringBefore('\u0000')

    companion object {
        const val TAG = "NextTodo"
    }
}
