package cn.juniexd.nexttodo.widget

import android.content.Context
import cn.juniexd.nexttodo.HttpError
import cn.juniexd.nexttodo.Language
import cn.juniexd.nexttodo.Server
import cn.juniexd.nexttodo.hhmm
import cn.juniexd.nexttodo.says
import java.time.LocalDate
import java.time.LocalTime
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject

/** What the calendars' widgets, “日程”, “一周”, “时间轴” and “月历”, have beside what each keeps (`Widget`): what is written with each day, and fetching what
 * is due each day. */
object Agenda {
    internal fun prefs(context: Context) = context.getSharedPreferences("agenda", Context.MODE_PRIVATE)

    /** What is written with each day, as the app hands it over (`widgetDays` in apps/web/src/mobile/widget-data.ts), with the day weeks start on, the hours the
     * timeline shows and the tags marked on the month: kept apart from the lists, which the server's replace, and on signing out. */
    private const val LABELS = "labels"

    fun written(context: Context): String? = prefs(context).getString(LABELS, null)

    suspend fun label(context: Context, labels: String) {
        val changed = Widget.writing.withLock { (written(context) != labels).also { if (it) prefs(context).edit().putString(LABELS, labels).apply() } }
        if (changed) Widget.redrawn(context, "other days")
    }

    /** Fetches what is due each day from the server when signed in, as `Widget.refresh` does the “接下来” widgets' lists. */
    suspend fun refresh(context: Context) {
        // What is drawn may no longer hold, whether or not the server answers.
        Widget.redrawn(context, "the time")
        val token = Server.token(context) ?: return
        val span = JSONObject().put("show", "span").put("today", "${LocalDate.now()}").put("time", LocalTime.now().hhmm()).put("language", Language.of(context)).put("most", 0)
        val days = JSONObject(says(context, span.toString(), "{}", written(context)))
        val plugins = Widget.plugins(context)
        for (picked in Widget.CALENDARS.flatMap { Widget.ids(context, it) }.map { Filter.read(Widget.of(context, it)) }.distinct()) {
            val (data, seq) = try {
                Server.agenda(context, token, LocalDate.parse(days.getString("from")), days.getInt("days"), picked, plugins)
            } catch (e: HttpError) {
                if (e.status == 401) return Widget.ended(context, token)
                if (e.status == 404 && (picked.folders != null || picked.exceptFolders != null)) continue
                throw e
            }
            Widget.fetched(context, data.toString(), seq, picked, plugins, token)
        }
    }
}
