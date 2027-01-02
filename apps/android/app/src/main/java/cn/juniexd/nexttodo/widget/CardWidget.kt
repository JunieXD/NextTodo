package cn.juniexd.nexttodo.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.LocalSize
import androidx.glance.action.Action
import androidx.glance.action.clickable
import androidx.glance.appwidget.AndroidRemoteViews
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ColumnScope
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxHeight
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import cn.juniexd.nexttodo.AppActivity
import cn.juniexd.nexttodo.HttpError
import cn.juniexd.nexttodo.Language
import cn.juniexd.nexttodo.Palettes
import cn.juniexd.nexttodo.PluginShortcuts
import cn.juniexd.nexttodo.R
import cn.juniexd.nexttodo.RunLog
import cn.juniexd.nexttodo.Server
import cn.juniexd.nexttodo.reminders.Reminders
import java.time.LocalDate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject

/** A card a plugin puts up (docs/design/plugins/runtime.md#卡片), as it is now, with how it draws it itself, `html`, should it, and the
 * ID of the package `of` which that is, whose style sheet it goes with; and when it says something else, `until`, should it. */
data class PluginCard(
    val plugin: String, val name: String, val title: String, val text: String, val value: String?, val progress: Float?, val html: String? = null, val of: String? = null, val until: Long? = null,
) {
    companion object {
        /** One of the `cards` tool's data, as it is `now`: the last of what it says `later` whose time has come, or as it was put up. */
        fun of(c: JSONObject, now: Long): PluginCard {
            val later = c.optJSONArray("later")?.let { a -> (0 until a.length()).map(a::getJSONObject) }.orEmpty()
            val face = later.lastOrNull { it.getLong("at") <= now } ?: c
            return PluginCard(
                c.getString("plugin"),
                c.getString("name"),
                face.getString("title"),
                face.getString("text"),
                face.optString("value").ifEmpty { null },
                if (face.has("progress")) face.getDouble("progress").toFloat() else null,
                face.optString("html").ifEmpty { null },
                c.optString("package").ifEmpty { null },
                later.map { it.getLong("at") }.firstOrNull { it > now },
            )
        }
    }
}

/** What a “插件卡片” widget shows: the card it was set to show, `chosen` (the plugin and the card's name), as kept,
 * `card`, none should it be gone; or that the app is signed out. With the look the user chose. And the card as its plugin
 * draws it, should it, in each of the widget's sizes; whether its buttons that tell its plugin can be tapped, `acts`, and what the one that
 * is `busy` does. */
data class CardShown(
    val signedIn: Boolean, val chosen: Pair<String, String>?, val card: PluginCard?, val look: Look, val palettes: Palettes, val speaking: Context,
    val acts: Boolean = false, val busy: CardButton.Does? = null, val pictures: Map<DpSize, CardPicture>? = null,
)

/** The cards of the plugins on the device, for the “插件卡片” widgets, and the one each shows
 * (docs/android/widgets.md#插件卡片). Apart from the other widgets' preferences, which they all read again as
 * those change. */
object Cards {
    private fun prefs(context: Context) = context.getSharedPreferences("widget-cards", Context.MODE_PRIVATE)

    /** The cards, as JSON in the shape of the `cards` tool's data, and the change they are as of, as a widget's
     * list is (`Widget.show`). */
    private const val CARDS = "cards"
    private const val SEQ = "seq"

    /** The plugins on the device, their names by ID, as JSON, as the app last handed them over: those whose cards the
     * widgets show and fetch, and pick under their names. */
    private const val NAMES = "names"

    /** Which of them have a background, to do as their cards' buttons say and bring the cards up to date, as a JSON array of
     * their IDs. */
    private const val ACTING = "acting"

    /** The day the cards were last brought up to date for. */
    private const val DAY = "day"

    /** The packages whose style sheets the cards on the home screen wanted, none being here, as last asked for, and the day. */
    private const val ASKED = "asked"

    /** What the cards' HTML is drawn with, as JSON, `{light, dark, sheets}`, the style sheets by their packages' IDs: see
     * `CardDress`. */
    private const val LOOK = "look"

    /** Whether the server gives the cards with their HTML, as the app last said. */
    private const val HTML = "html"

    /** In a widget's own preferences (`Widget.of`): the plugin and the name of the card it shows. */
    private const val PLUGIN = "card_plugin"
    private const val NAME = "card_name"

    fun ids(context: Context) = Widget.ids(context, Kind.CARD)

    fun placed(context: Context) = ids(context).isNotEmpty()

    /** The card widget `id` shows, the plugin's ID and the card's name; none picked yet. */
    fun chosen(context: Context, id: Int): Pair<String, String>? = Widget.of(context, id).let { prefs -> prefs.getString(PLUGIN, null)?.let { it to prefs.getString(NAME, null)!! } }

    /** Has widget `id` show card `name` of `plugin`. */
    suspend fun choose(context: Context, id: Int, plugin: String, name: String) {
        Widget.writing.withLock { Widget.of(context, id).edit().putString(PLUGIN, plugin).putString(NAME, name).apply() }
        redraw(context, Kind.CARD)
    }

    /** Keeps `look`, what the cards' HTML is drawn with, with the style sheets it doesn't have yet as they are here; whether
     * that differs from what was kept. */
    private fun keepLook(context: Context, look: String): Boolean {
        val was = prefs(context).getString(LOOK, null)
        val now = JSONObject(look).apply {
            val had = was?.let { JSONObject(it).getJSONObject("sheets") } ?: JSONObject()
            val sheets = getJSONObject("sheets")
            for (of in sheets.keys().asSequence().filter(sheets::isNull).toList()) if (had.has(of)) sheets.put(of, had.get(of))
        }.toString()
        prefs(context).edit().putString(LOOK, now).apply()
        return now != was
    }

    /** What the HTML of cards `of` a package is drawn with: none before the app gave its style sheet, as with one the plugin
     * was updated to on another device. */
    private fun dress(context: Context, of: String): CardDress? {
        val look = prefs(context).getString(LOOK, null)?.let(::JSONObject) ?: return null
        val sheet = look.getJSONObject("sheets").takeUnless { it.isNull(of) }?.getString(of) ?: return null
        return CardDress(look.getJSONObject("light").toString(), look.getJSONObject("dark").toString(), sheet)
    }

    /** Has the widgets drawn again as the first of the cards they show comes to say something else, offline too: not waking the phone for
     * it, none seeing them meanwhile, as `Widget.redrawAt`. Each time one is drawn, as also after the phone starts. */
    private fun drawAgain(context: Context) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val alarm = PendingIntent.getBroadcast(context, 0, Intent(context, CardWidgetReceiver::class.java).setAction(CardWidgetReceiver.CHANGES), PendingIntent.FLAG_IMMUTABLE)
        val at = ids(context).mapNotNull { shown(context, it).card?.until }.minOrNull()
        when {
            at == null -> alarms.cancel(alarm)
            Reminders.exact(context) -> alarms.setExact(AlarmManager.RTC, at, alarm)
            else -> alarms.setWindow(AlarmManager.RTC, at, Widget.WINDOW_MS, alarm)
        }
    }

    /** `shown` for the widget `id`, with the card as its plugin draws it, should it. */
    private suspend fun drawn(context: Context, id: Int, shown: CardShown): CardShown {
        drawAgain(context)
        val html = shown.card?.html ?: return shown
        val dress = shown.card.of?.let { dress(context, it) } ?: return shown
        return shown.copy(pictures = CardPictures.of(context, id, html, dress, shown.look, Colors(shown.look, shown.palettes).dark))
    }

    /** Keeps `cards`, the app's as of the change `seq` its copy has, the plugins on the device, `names`, those `acting` on taps,
     * whether the server `gives` the cards' HTML, and what that is drawn with, `look`, none for as before, for session `token`: not once that has
     * ended (`Widget.ended`), nor the cards should those kept be as of a later change. Drawn again as they differ. */
    suspend fun show(context: Context, cards: String, names: String, acting: String, gives: Boolean, look: String?, seq: Long, token: String) {
        val changed = Widget.writing.withLock {
            Server.token(context) == token && run {
                // Fewer plugins on the device hide their cards, even those kept as of a later change.
                val renamed = prefs(context).getString(NAMES, null) != names || prefs(context).getString(ACTING, null) != acting
                prefs(context).edit().putString(NAMES, names).putString(ACTING, acting).putBoolean(HTML, gives).apply()
                val dressed = look != null && keepLook(context, look)
                keep(context, cards, seq) || renamed || dressed
            }
        }
        if (changed) draw(context, "the app's")
    }

    /** Fetches the cards of the plugins on the device (`NAMES`), should there be any: dropped for a session that has
     * ended meanwhile, or should other plugins have been handed over. */
    suspend fun refresh(context: Context) {
        val token = Server.token(context) ?: return
        val names = prefs(context).getString(NAMES, null)?.takeIf { JSONObject(it).length() > 0 } ?: return
        val (cards, seq) = try {
            Server.cards(context, token, JSONArray(JSONObject(names).keys().asSequence().toList()).toString(), prefs(context).getBoolean(HTML, false))
        } catch (e: HttpError) {
            if (e.status == 401) return Widget.ended(context, token)
            throw e
        }
        if (Widget.writing.withLock { Server.token(context) == token && prefs(context).getString(NAMES, null) == names && keep(context, cards.toString(), seq) }) {
            draw(context, "fetched")
        }
    }

    suspend fun draw(context: Context, why: String) {
        CardCalls.answered()
        RunLog.say("card widgets drawn: $why")
        redraw(context, Kind.CARD)
    }

    /** Signed out, holding `Widget.writing`: none. */
    internal fun emptied(context: Context) {
        prefs(context).edit().remove(NAMES).remove(ACTING).apply()
        keep(context, "[]", null)
    }

    /** Keeps `cards` as of the change `seq`, none for none, unless those kept are as of a later one, as a list
     * is (`Widget.keep`); whether they differ from those kept. */
    private fun keep(context: Context, cards: String, seq: Long?): Boolean {
        val prefs = prefs(context)
        if (seq != null && prefs.contains(SEQ) && seq < prefs.getLong(SEQ, 0)) return false
        val changed = prefs.getString(CARDS, "[]") != cards
        prefs.edit().putString(CARDS, cards).apply { if (seq == null) remove(SEQ) else putLong(SEQ, seq) }.apply()
        return changed
    }

    private fun names(context: Context) = JSONObject(prefs(context).getString(NAMES, "{}")!!)

    fun acts(context: Context, plugin: String) = JSONArray(prefs(context).getString(ACTING, "[]")).let { a -> (0 until a.length()).any { a.getString(it) == plugin } }

    /** The plugins with cards on the home screen, drawn or listed, and a background to bring them up to date. */
    fun acting(context: Context): Set<String> = (ids(context).mapNotNull { chosen(context, it)?.first } + Widget.cardsListed(context)).filter { acts(context, it) }.toSet()

    /** Has the page hand over the style sheets the cards on the home screen want and that aren't here, their plugins updated on
     * another device say: asked for once a day, as it may come by none either. */
    suspend fun askLook(context: Context) {
        val wanted = ids(context).mapNotNull { shown(context, it).card }.filter { it.html != null && it.of != null && dress(context, it.of) == null }.map { it.of!! }.toSet()
        val asked = wanted + LocalDate.now().toString()
        if (wanted.isEmpty() || asked == prefs(context).getStringSet(ASKED, null)) return
        CardCalls.handOver(context)
        prefs(context).edit().putStringSet(ASKED, asked).apply()
    }

    /** Has those bring them up to date once midnight has passed: most cards tell of a day. */
    suspend fun turnDay(context: Context) {
        val today = LocalDate.now().toString()
        if (prefs(context).getString(DAY, null) == today) return
        CardCalls.refresh(context, acting(context))
        // Not when given up halfway, the work having been stopped: the next does it.
        prefs(context).edit().putString(DAY, today).apply()
    }

    /** The cards kept of the plugins on the device: not those of one turned off here meanwhile, which cards fetched as
     * of a later change than the app's copy may have. */
    private fun cards(context: Context, names: JSONObject): List<PluginCard> {
        val cards = JSONArray(prefs(context).getString(CARDS, "[]"))
        val now = System.currentTimeMillis()
        return (0 until cards.length()).map { PluginCard.of(cards.getJSONObject(it), now) }.filter { names.has(it.plugin) }
    }

    /** The cards to pick from, as the app lists them (`useCardGroups`): under their plugins' names, the plugins as
     * installed, the cards by name. */
    fun groups(context: Context): List<Pair<String, List<PluginCard>>> {
        val names = names(context)
        return cards(context, names).groupBy { it.plugin }.map { (plugin, cards) -> names.getString(plugin) to cards.sortedBy { it.name } }
    }

    /** What widget `id` shows first: see `Widget.firstShown`. */
    suspend fun firstShown(context: Context, id: Int) = Widget.firstShown(context, id) { shown(context, id) }.let { it.copy(shown = drawn(context, id, it.shown)) }

    private fun shown(context: Context, id: Int): CardShown {
        val chosen = chosen(context, id)
        val card = chosen?.let { (plugin, name) -> cards(context, names(context)).find { it.plugin == plugin && it.name == name } }
        val acts = card != null && acts(context, card.plugin)
        return CardShown(Server.token(context) != null, chosen, card, Widget.look(context), Widget.palettes(context), Language.widgetsSpeaking(context), acts, CardCalls.busy(id))
    }

    /** What widget `id` shows, each time its card, the cards, the look, the sign-in, the language or its size changes: the latest, a
     * picture still being drawn as it changes given up. */
    @OptIn(ExperimentalCoroutinesApi::class)
    fun changes(context: Context, id: Int): Flow<Drawing<CardShown>> =
        Widget.reread(context, id, listOf(Widget.of(context, id), prefs(context), Widget.prefs(context), Server.prefs(context), Language.prefs(context)), resizings) { shown(context, id) }
            .mapLatest { it.copy(shown = drawn(context, id, it.shown)) }
}

/** The home-screen card of a plugin's: see docs/android/widgets.md#插件卡片. */
class CardWidget : GlanceAppWidget() {
    /** As much of the card as fits the size it is. Once, as the other widgets, with a picture for each way the phone is held
     * (`CardImage`): from Android 12, a launcher that names its sizes a little larger than it draws them would show the smallest of
     * several, the one for the phone on its side, squeezed. On a phone that folds, one for each size on its screens. */
    override val sizeMode = if (folds) SizeMode.Exact else SizeMode.Single

    override val previewSizeMode = previewAt(150.dp, 150.dp)

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val widget = GlanceAppWidgetManager(context).getAppWidgetId(id)
        val changes = Cards.changes(context, widget)
        val first = Cards.firstShown(context, widget)
        provideContent {
            val shown = Owed.shown(widget, first, changes)
            CompositionLocalProvider(LocalColors provides Colors(shown.look, shown.palettes)) {
                if (folds) CardContent(shown.speaking, widget, shown) else AtItsSize(widget) { CardContent(shown.speaking, widget, shown) }
            }
        }
    }

    override suspend fun providePreview(context: Context, widgetCategory: Int) = provideContent {
        val shown = Sample.card(context)
        CompositionLocalProvider(LocalColors provides Colors(shown.look, shown.palettes)) { CardContent(shown.speaking, AppWidgetManager.INVALID_APPWIDGET_ID, shown) }
    }
}

@Composable
internal fun CardContent(context: Context, widget: Int, shown: CardShown) {
    val card = shown.card
    Card {
        when {
            !shown.signedIn -> Note(context, context.getString(R.string.open_to_sign_in), LocalSize.current.height, open(context, "nexttodo://home"))
            card == null -> Note(context, context.getString(if (shown.chosen == null) R.string.pick_card else R.string.card_gone), LocalSize.current.height, picking(context, widget))
            else -> {
                if (LocalSize.current in shown.pictures.orEmpty()) CardImage(context, widget, shown, card) else CardBody(context, card, shown.look.scale, open(context, opened(card)))
            }
        }
    }
}

/** What a tap on `card` opens. */
private fun opened(card: PluginCard) = "nexttodo://plugin/${card.plugin}"

/** `card` as its plugin draws it, by the way the phone is held. */
@Composable
private fun ColumnScope.CardImage(context: Context, widget: Int, shown: CardShown, card: PluginCard) {
    val colors = LocalColors.current
    val pictures = shown.pictures.orEmpty()
    val at = { size: DpSize, aside: Boolean -> cardViews(context, widget, shown, card, size, aside, pictures.getValue(size), colors) }
    val aside = if (folds) null else sizesHeld(context, widget)?.second?.takeIf { it != LocalSize.current && it in pictures }
    Box(GlanceModifier.defaultWeight().fillMaxWidth()) {
        AndroidRemoteViews(at(LocalSize.current, false).let { if (aside == null) it else RemoteViews(at(aside, true), it) }, GlanceModifier.fillMaxSize())
    }
}

/** `picture` of `card`, of `size`, `aside` for the phone on its side, read out as the app's card, with its buttons to tap over
 * it: a tap anywhere else opens it. */
private fun cardViews(context: Context, widget: Int, shown: CardShown, card: PluginCard, size: DpSize, aside: Boolean, picture: CardPicture, colors: Colors): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.widget_picture)
    // Left open to change: the system tells such a one alone where what was tapped is. By a number of its own, as the address
    // is the same for all that show the plugin's cards.
    val open = Intent(Intent.ACTION_VIEW, Uri.parse(opened(card)), context, AppActivity::class.java).tellingSize(widget, aside)
    val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
    views.setOnClickPendingIntent(R.id.card, PendingIntent.getActivity(context, 2 * widget + if (aside) 1 else 0, open, PendingIntent.FLAG_UPDATE_CURRENT or mutable))
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        views.setIcon(R.id.picture, "setImageIcon", Icon.createWithBitmap(picture.day.bitmap), Icon.createWithBitmap(picture.night.bitmap))
    } else {
        views.setImageViewBitmap(R.id.picture, if (night(context)) picture.night.bitmap else picture.day.bitmap)
    }
    views.setContentDescription(R.id.picture, listOfNotNull(card.title, card.value, card.text).joinToString(context.getString(R.string.card_comma)))
    // Put on the views the widget has, those of the drawing before would stay under these.
    views.removeAllViews(R.id.buttons)
    for (b in picture.day.buttons) {
        val does = b.does
        val tapped = when (does) {
            is CardButton.Open -> opening(context, card.plugin, does)
            is CardButton.Shortcut -> PendingIntent.getActivity(context, 0, PluginShortcuts.intent(context, card.plugin, does.id, does.item), PendingIntent.FLAG_IMMUTABLE)
            is CardButton.Task -> opening(context, "nexttodo://task/${Uri.encode(does.id)}")
            is CardButton.Done -> CardCalls.intent(context, widget, card.plugin, card.name, does)
            is CardButton.Act -> if (shown.acts) CardCalls.intent(context, widget, card.plugin, card.name, does) else continue
        }
        val button = RemoteViews(context.packageName, R.layout.widget_card_button)
        val (left, top) = b.left / size.width.value to b.top / size.height.value
        button.setFloat(R.id.from_left, "setWeightSum", 1 / (1 - left))
        button.setFloat(R.id.from_top, "setWeightSum", 1 / (1 - top))
        button.setFloat(R.id.to_right, "setWeightSum", (1 - left) / (b.right / size.width.value - left))
        button.setFloat(R.id.to_bottom, "setWeightSum", (1 - top) / (b.bottom / size.height.value - top))
        button.setContentDescription(R.id.button, b.label)
        if (b.round) button.setInt(R.id.button, "setBackgroundResource", R.drawable.widget_card_button_round)
        button.setOnClickPendingIntent(R.id.button, tapped)
        if (does == shown.busy) button.setBusy(context, colors)
        views.addView(R.id.buttons, button)
    }
    return views
}

/** Opens the app on the page of `plugin` that `button` does, as links open it (apps/web/src/mobile/links.ts). */
private fun opening(context: Context, plugin: String, button: CardButton.Open): PendingIntent {
    val on = listOfNotNull("page" to button.page, button.item?.let { "item" to it }).joinToString("&") { (name, value) -> "$name=${Uri.encode(value)}" }
    return opening(context, "nexttodo://plugin/$plugin?$on")
}

private fun opening(context: Context, link: String) =
    PendingIntent.getActivity(context, 0, Intent(Intent.ACTION_VIEW, Uri.parse(link), context, AppActivity::class.java), PendingIntent.FLAG_IMMUTABLE)

/** Has the wheel on a button turn, its tap under way. */
private fun RemoteViews.setBusy(context: Context, colors: Colors) {
    val (ground, wheel) = colors.grounds to colors.primaries
    setViewVisibility(R.id.busy, View.VISIBLE)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        setColorInt(R.id.busy_ground, "setColorFilter", ground.first, ground.second)
        setColorStateList(R.id.busy_wheel, "setIndeterminateTintList", ColorStateList.valueOf(wheel.first), ColorStateList.valueOf(wheel.second))
    } else {
        setInt(R.id.busy_ground, "setColorFilter", if (night(context)) ground.second else ground.first)
    }
}

private fun night(context: Context) = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

/** Picks the card widget `id` shows (`CardWidgetConfigure`). The address only tells the widgets' taps apart, which would
 * otherwise be one `PendingIntent`, the last widget's. */
private fun picking(context: Context, id: Int) =
    actionStartActivity(Intent(context, CardWidgetConfigure::class.java).setData(Uri.parse("nexttodo://widget/$id")).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))

/** Narrower than this, a cell, the title goes for the value, which tells more, as it does where they don't both fit above
 * the progress: as the circles do (`NO_CIRCLE_BELOW`). */
private val NO_TITLE_BELOW = 100.dp

/** Lower than this, about a cell, the text goes: the value and the progress tell what the card is about. */
private val NO_TEXT_BELOW = 110.dp

/** How large the value is, where it is whole so. */
private const val VALUE_SIZE = 28f

/** As the app draws a card without its HTML (docs/ui/plugins.md#卡片): the title, the value, the text, and the
 * progress, as much as fits; tapped, it opens `onClick`. */
@Composable
private fun ColumnScope.CardBody(context: Context, card: PluginCard, scale: Float, onClick: Action) {
    val colors = LocalColors.current
    val size = LocalSize.current
    // What fits, as Glance can't measure it, a line about 1.35 times the size of its font: the value, the progress, the
    // title, then lines of text; less padding where even the first don't fit.
    val fonts = context.resources.configuration.fontScale * scale
    val title = 18.dp * fonts
    val large = fitting(context, card.value.orEmpty(), VALUE_SIZE * scale, colors.face(FontWeight.Bold), size.width - edge() * 2)
    val value = if (card.value != null) 2.dp + em(context, large) * 1.35f else 0.dp
    // Where it doesn't fit under the value, as with large fonts a cell high, the progress goes: the value tells more.
    val bar = card.progress?.takeIf { card.value == null || size.height - PADDING * 2 >= value + PROGRESS_TOP + PROGRESS }
    val progress = if (bar != null) PROGRESS_TOP + PROGRESS else 0.dp
    val room = size.height - PADDING * 2 - value - progress
    val titled = card.value == null || size.width >= NO_TITLE_BELOW && room >= title
    val lines = if (size.height < NO_TEXT_BELOW) 0 else ((room - (if (titled) title else 0.dp) - 4.dp) / (19.dp * fonts)).toInt()
    val content = value + progress + (if (titled) title else 0.dp) + (if (lines > 0) 4.dp + 19.dp * fonts * lines else 0.dp)
    val padding = ((size.height - content) / 2).coerceIn(0.dp, PADDING)
    Column(GlanceModifier.defaultWeight().fillMaxWidth().padding(horizontal = edge(), vertical = padding).clickable(onClick)) {
        if (titled) Text(card.title, style = TextStyle(color = colors.secondary, fontSize = 13.sp * scale, fontFamily = colors.font), maxLines = 1)
        card.value?.let { Text(it, GlanceModifier.padding(top = 2.dp), style = TextStyle(color = colors.text, fontSize = large.sp, fontWeight = FontWeight.Bold, fontFamily = colors.font), maxLines = 1) }
        if (lines > 0) {
            Text(card.text, GlanceModifier.defaultWeight().padding(top = 4.dp), style = TextStyle(color = colors.text, fontSize = 14.sp * scale, fontFamily = colors.font), maxLines = lines)
        } else {
            Spacer(GlanceModifier.defaultWeight())
        }
        bar?.let { Progress(it, size.width - edge() * 2) }
    }
}

private val PADDING = 12.dp
private val PROGRESS = 6.dp
private val PROGRESS_TOP = 10.dp

/** As `<nt-progress>`: a bar `width` long, `progress` of it filled in the primary colour. Rounded from Android 12. */
@Composable
private fun Progress(progress: Float, width: Dp) {
    val colors = LocalColors.current
    Spacer(GlanceModifier.height(PROGRESS_TOP))
    Box(GlanceModifier.fillMaxWidth().height(PROGRESS).cornerRadius(PROGRESS / 2).background(colors.divider)) {
        Box(GlanceModifier.width(width * progress).fillMaxHeight().cornerRadius(PROGRESS / 2).background(colors.primary)) {}
    }
}

/** Not a `WidgetReceiver`: a card widget the launcher updates has the cards last handed over or fetched; it fetches
 * none then. */
class CardWidgetReceiver : OwedReceiver() {
    override val glanceAppWidget = CardWidget()

    /** The alarm `Cards.drawAgain` set. */
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != CHANGES) return super.onReceive(context, intent)
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                Cards.draw(context, "the time")
            } finally {
                pending.finish()
            }
        }
    }

    /** Resized on a phone that folds, a card its plugin draws is drawn anew: Glance only lays out again what there is. */
    override fun onAppWidgetOptionsChanged(context: Context, appWidgetManager: AppWidgetManager, appWidgetId: Int, newOptions: Bundle) {
        Owed.add(context, listOf(appWidgetId))
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
        resizings.update { it + 1 }
    }

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        Widget.schedule(context)
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        Widget.unschedule(context)
    }

    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        super.onDeleted(context, appWidgetIds)
        Widget.removed(context, appWidgetIds)
    }

    companion object {
        const val CHANGES = "cn.juniexd.nexttodo.CARD_CHANGES"
    }
}
