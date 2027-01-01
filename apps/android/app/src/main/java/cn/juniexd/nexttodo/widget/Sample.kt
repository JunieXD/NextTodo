package cn.juniexd.nexttodo.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import cn.juniexd.nexttodo.Language
import cn.juniexd.nexttodo.R
import java.time.LocalDate
import org.json.JSONArray
import org.json.JSONObject

/** What the launcher's list of widgets shows them with (docs/android/widgets.md): example tasks, in the
 * look the user chose. Not the user's own, which the system keeps showing there after they sign out. */
object Sample {
    /** When each is due, from today, and at what time; the titles and folders are the `sample_` strings'. */
    private val DUE = listOf(0L to "18:00", 0L to null, 1L to "14:00", 2L to null, 4L to "19:30")

    fun shown(context: Context, kind: Kind): Shown {
        val speaking = Language.speaking(context)
        val titles = speaking.resources.getStringArray(R.array.sample_titles)
        val folders = speaking.resources.getStringArray(R.array.sample_folders)
        val days = DUE.mapIndexed { i, (inDays, time) ->
            val date = "${LocalDate.now().plusDays(inDays)}"
            date to JSONObject().put("id", "sample-$i").put("title", titles[i]).put("folder", folders[i]).put("status", "ready").put("due", JSONObject().put("date", date).putOpt("time", time))
        }
        val list = JSONObject()
        if (kind == Kind.NEXT) {
            list.put("tasks", JSONArray(days.map { it.second }))
        } else {
            list.put("overdue", JSONArray()).put("days", JSONArray(days.groupBy({ it.first }, { it.second }).map { (date, tasks) -> JSONObject().put("date", date).put("tasks", JSONArray(tasks)) }))
        }
        return Widget.shown(context, kind, AppWidgetManager.INVALID_APPWIDGET_ID, list.toString())
    }

    /** A card as a plugin may put one up: a day's habits. */
    fun card(context: Context): CardShown {
        val speaking = Language.speaking(context)
        val card = PluginCard("sample", "today", speaking.getString(R.string.sample_card_title), speaking.getString(R.string.sample_card_text), speaking.getString(R.string.sample_card_value), 0.6f)
        return CardShown(true, card.plugin to card.name, card, Widget.look(context), Widget.palettes(context), speaking)
    }
}
