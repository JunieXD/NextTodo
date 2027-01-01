package cn.juniexd.nexttodo

import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.webkit.WebView
import androidx.core.content.IntentCompat
import com.getcapacitor.BridgeActivity
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.WebViewListener
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeParseException
import java.time.temporal.ChronoUnit

/** The quick add card over another app (docs/android.md#快速添加小窗): the web app's page `/quick-add`
 * in a window of its own, the app it was opened over showing dimmed behind it. Opened by the widget's
 * `+`, the app's shortcut, the Quick Settings tile, and what other apps share. And the window of a plugin's
 * shortcut, by its link (`PluginShortcuts`). */
class QuickAddActivity : BridgeActivity() {
    /** There till the page has its field to type in; none signed out, the page then a button to open the app with. */
    private var first: FirstCard? = null

    /** The link of the plugin's shortcut it shows, if one's, until that is closed. */
    private var shortcut: Uri? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(NextTodoPlugin::class.java)
        super.onCreate(savedInstanceState)
        // Without a WebView, Capacitor shows its error page and makes no bridge.
        if (bridge == null) return
        if (handOver(intent)) return
        OldWebView.version(this)?.let { return OldWebView.show(this, it) }
        bridge.webView.setBackgroundColor(Color.TRANSPARENT)
        // Capacitor's first page, the app's, may be drawn before the card's replaces it: over the app the card
        // is opened on, all of it, for half a second. Unseen until the card's is.
        bridge.webView.alpha = 0f
        bridge.addWebViewListener(object : WebViewListener() {
            override fun onPageCommitVisible(view: WebView, url: String) {
                if (Uri.parse(url).path == PAGE) view.alpha = 1f
            }
        })
        standIn()
        // Posted: with a downloaded build, Capacitor has also posted a load of its first page
        // (Bridge.setServerBasePath), which would replace the card if it ran after this one.
        bridge.webView.post { open() }
    }

    /** Opened again while still here, behind a window that did not cover it all: anew, with what is
     * shared now. A plugin's shortcut left for another app is as it was left. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // Capacitor hands the intent it started with here too, as it starts.
        if (bridge == null || intent === getIntent()) return
        if (handOver(intent)) return
        if (shortcut != null && intent.data == shortcut) return
        setIntent(intent)
        standIn()
        open()
    }

    /** A folder's file shared is not to be attached but imported, which the app asks about (docs/android.md#打开导出的文件夹): opened with
     * it instead, this card closed. */
    private fun handOver(intent: Intent): Boolean {
        if (intent.action != Intent.ACTION_SEND) return false
        val uri = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)?.takeIf { lent(it) } ?: return false
        try {
            if (!namesFolder(nameOf(uri))) return false
        } catch (e: RuntimeException) {
            // Not to be read, which the card says of it.
            return false
        }
        startActivity(Intent(Intent.ACTION_VIEW, uri, this, AppActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION))
        finishAndRemoveTask()
        return true
    }

    private fun standIn() {
        if (intent.data?.host == PluginShortcuts.HOST) return takeOver {}
        if (first == null && (Local.on(this) || Server.token(this) != null)) first = FirstCard(this, bridge.webView)
    }

    /** What it shows is closed, its page going on. */
    fun closed() {
        shortcut = null
    }

    /** The page, with `?add` for typing at once, the keyboard up; `into`, the folder it adds to, from a widget that shows
     * one; `on`, the day it adds to, when opened from a day of the “一周” or “时间轴” widget; and `at`, the time on it, from
     * an hour of the latter; or the page of a filter it adds to, from a widget that shows it. Or on a plugin's shortcut, which the
     * page looks up. */
    private fun open() {
        shortcut = intent.data?.takeIf { it.host == PluginShortcuts.HOST }
        shortcut?.let { link ->
            val (plugin, id) = PluginShortcuts.of(link)
            val url = Uri.parse(bridge.appUrl).buildUpon().path(PAGE).appendQueryParameter("plugin", plugin).appendQueryParameter("shortcut", id)
            link.getQueryParameter(PluginShortcuts.ITEM)?.let { url.appendQueryParameter("item", it) }
            return bridge.webView.loadUrl(url.build().toString())
        }
        // From another app, as the activity is exported for sharing, they may be anything.
        val on = intent.getStringExtra(ON)?.let { parsed(it, LocalDate::parse) }
        val at = on?.let { intent.getStringExtra(AT)?.let { parsed(it, LocalTime::parse) } }
        val url = Uri.parse(bridge.appUrl).buildUpon().path(PAGE).appendQueryParameter("add", "")
        intent.getStringExtra(INTO)?.let { url.appendQueryParameter("into", it) }
        intent.getStringExtra(FILTER)?.let { url.appendQueryParameter("page", it) }
        on?.let { url.appendQueryParameter("on", it.toString()) }
        at?.let { url.appendQueryParameter("at", it.truncatedTo(ChronoUnit.MINUTES).toString()) }
        bridge.webView.loadUrl(url.build().toString())
    }

    private fun <T> parsed(text: String, parse: (String) -> T): T? =
        try {
            parse(text)
        } catch (e: DateTimeParseException) {
            null
        }

    /** The page's field is there to type in: `then` once it has what was typed till now. */
    fun takeOver(then: () -> Unit) {
        val typed = first ?: return then()
        first = null
        typed.takeOver(then)
    }

    /** Capacitor's theme, opaque, put in place as it starts: this one's instead. */
    override fun setTheme(resid: Int) = super.setTheme(R.style.QuickAdd)

    /** What another app shared, for the page to add, once: the text, with the subject first, a web
     * page's title say; the files, copied into the cache for the page to fetch, but for those larger
     * than `max` bytes and not of type `shrunk`, which is made smaller later; and, for one that could
     * not be read, why. A link, `nexttodo://add?text=…`, gives its text alone, as does text selected in
     * another app (`PROCESS_TEXT`). Null when nothing was shared, or it was taken already. */
    @Synchronized
    fun takeShared(max: Long, shrunk: String?): JSObject? {
        val linked = intent.action == Intent.ACTION_VIEW && intent.data?.host == "add"
        val intent = intent.takeIf { linked || it.action in listOf(Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE, Intent.ACTION_PROCESS_TEXT) } ?: return null
        setIntent(Intent())
        val given = when {
            linked -> listOf(intent.data?.getQueryParameter("text"))
            intent.action == Intent.ACTION_PROCESS_TEXT -> listOf(intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString())
            else -> listOf(intent.getStringExtra(Intent.EXTRA_SUBJECT), intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString())
        }
        val text = given.filterNotNull()
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
            .joinToString("\n")
        val uris = when (intent.action) {
            Intent.ACTION_SEND -> listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
            Intent.ACTION_SEND_MULTIPLE -> IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
            else -> emptyList()
        }
        val dir = File(cacheDir, SHARED).apply { deleteRecursively() }
        val files = JSArray()
        val speaking = Language.speaking(this)
        uris.forEachIndexed { i, uri ->
            // Typed for lint, which reads it as a string otherwise.
            val nth: Int = i + 1
            if (!lent(uri)) {
                files.put(JSObject().put("error", speaking.getString(R.string.shared_file_refused, nth)))
                return@forEachIndexed
            }
            // Another app's file, gone or not to be read: the rest, and the text, still come.
            try {
                val name = nameOf(uri)
                val type = contentResolver.getType(uri) ?: ""
                // A folder each: two shared files may have the same name.
                val file = File(dir, "$i/${File(name).name}").apply { parentFile!!.mkdirs() }
                val whole = contentResolver.openInputStream(uri)!!.use { input ->
                    file.outputStream().use { copy(input, it, if (type == shrunk) Long.MAX_VALUE else max) }
                }
                if (whole) {
                    files.put(JSObject().put("path", file.path).put("name", file.name).put("type", type))
                } else {
                    file.delete()
                    files.put(JSObject().put("name", file.name).put("tooLarge", true))
                }
            } catch (e: Exception) {
                files.put(JSObject().put("error", forUser(speaking, speaking.getString(R.string.reading_shared_file, nth), e)))
            }
        }
        return JSObject().put("text", text).put("files", files)
    }

    /** Copies `input` to `out`, up to `limit` bytes: false, having stopped there, when there is more. */
    private fun copy(input: InputStream, out: OutputStream, limit: Long): Boolean {
        val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
        var left = limit
        while (true) {
            val n = input.read(buffer)
            if (n < 0) return true
            left -= n
            if (left < 0) return false
            out.write(buffer, 0, n)
        }
    }

    companion object {
        /** The card's page in the web app. */
        private const val PAGE = "/quick-add"

        /** The ID of the folder to add to, which the page checks. */
        const val INTO = "into"

        /** The ID of the page of a filter to add to, which the page looks up. */
        const val FILTER = "filter"

        /** The day, `2026-11-26`, to add a task due on. */
        const val ON = "on"

        /** The time on it, `09:00`, to add a task due at. */
        const val AT = "at"

        /** Where shared files are copied, emptied at the next share. */
        private const val SHARED = "shared"
    }
}
