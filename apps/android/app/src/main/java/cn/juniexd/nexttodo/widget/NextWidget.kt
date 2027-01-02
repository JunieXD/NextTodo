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
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** The home-screen widget: what can be done now. See docs/android/widgets.md#接下来. */
class NextWidget : ListWidget(Kind.NEXT, 300.dp, 170.dp) {
    @Composable
    override fun ColumnScope.Content(context: Context, shown: Shown) {
        val look = shown.look
        val home = open(context, shown.opens)
        val adds = shown.filter.page?.adds != false
        val listing = shown.said as Listing
        Header(context, look, shown.title ?: context.getString(R.string.next_widget_name), home, actionRunCallback<RefreshAction>(), if (adds) quickAdd(context, shown.switch.into, page = shown.filter.page) else null, shown.switch)
        val room = LocalSize.current.height - headerHeight(look, look.add && adds)
        when {
            !shown.signedIn -> Note(context, context.getString(R.string.open_to_sign_in), room, open(context, "nexttodo://home"))
            shown.switch.picking -> Folders(context, shown.switch, look.scale)
            listing.groups.isEmpty() && listing.more == null -> Note(context, context.getString(shown.filter.nothing), room, home)
            else -> Tasks(context, listing, look, Style.NEXT, room, home, shown.filter.page)
        }
    }
}

class RefreshAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) = refreshing(context) {
        Widget.pull(context, Widget.TAPPED_PULL_MS, asked = true)
        Widget.refresh(context)
    }
}

class NextWidgetReceiver : WidgetReceiver(Kind.NEXT) {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != STARTED) return super.onReceive(context, intent)
        Widget.started(context)
        // What is kept says other things now, offline too.
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                Widget.redrawn(context, "a task starts")
            } finally {
                pending.finish()
            }
        }
    }

    companion object {
        /** A task in the list has started: see `Widget.refreshAt`. */
        const val STARTED = "cn.juniexd.nexttodo.WIDGET_STARTED"
    }
}
