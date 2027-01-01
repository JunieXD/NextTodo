package cn.juniexd.nexttodo.widget

import android.content.Context
import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.glance.GlanceId
import androidx.glance.LocalSize
import androidx.glance.action.ActionParameters
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.layout.ColumnScope
import cn.juniexd.nexttodo.R
import cn.juniexd.nexttodo.Zone
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** The home-screen agenda: what is due each of the next days. See docs/android/widgets.md#日程. */
class AgendaWidget : ListWidget(Kind.AGENDA, 300.dp, 170.dp) {
    @Composable
    override fun ColumnScope.Content(context: Context, shown: Shown) {
        val look = shown.look
        val calendar = open(context, shown.opens)
        val listing = shown.said as Listing
        Header(context, look, shown.title ?: context.getString(R.string.agenda_widget_name), calendar, actionRunCallback<AgendaRefreshAction>(), null, shown.switch)
        val room = LocalSize.current.height - headerHeight(look, false)
        when {
            !shown.signedIn -> Note(context, context.getString(R.string.open_to_sign_in), room, open(context, "nexttodo://home"))
            shown.switch.picking -> Folders(context, shown.switch, look.scale)
            listing.nothing != null -> Note(context, listing.nothing, room, calendar)
            else -> Tasks(context, listing, look, Style.AGENDA, room, calendar)
        }
    }
}

/** With the “接下来” widget's list too while there is a widget that shows which tasks can be done, for
 * the next start in it (`Widget.showsReady`). */
class AgendaRefreshAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) = refreshing(context) {
        Widget.pull(context, Widget.TAPPED_PULL_MS, asked = true)
        Agenda.refresh(context)
        if (Widget.showsReady(context)) Widget.refresh(context)
    }
}

/** Draws the other widgets anew too, as the time says: the alarm `Widget.redrawAt` set; the phone starting or the app updated, which take it away; and the
 * clock or the time zone changed, which move what it was set for. */
class AgendaWidgetReceiver : WidgetReceiver(Kind.AGENDA) {
    override fun onReceive(context: Context, intent: Intent) {
        val clock = setOf(Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED)
        if (intent.action !in clock + REDRAW + Intent.ACTION_BOOT_COMPLETED + Intent.ACTION_MY_PACKAGE_REPLACED) return super.onReceive(context, intent)
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                if (intent.action == Intent.ACTION_TIMEZONE_CHANGED) Zone.apply(context)
                if (intent.action in clock) Widget.clockChanged(context) else Widget.redrawn(context, "the time")
            } finally {
                pending.finish()
            }
        }
    }
}
