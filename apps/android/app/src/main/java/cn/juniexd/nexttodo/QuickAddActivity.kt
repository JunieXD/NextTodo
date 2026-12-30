package cn.juniexd.nexttodo

import android.content.ContentResolver
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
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

    /** A new URI for each opening, even when sharing to the same address twice. */
    private var opening: Uri? = null

    /** Set while ColorOS's starting surface is still behind the window. */
    private var reveal: Runnable? = null
    private var revealed = false

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(NextTodoPlugin::class.java)
        super.onCreate(savedInstanceState)
        // Without a WebView, Capacitor shows its error page and makes no bridge.
        if (bridge == null) return
        OldWebView.version(this)?.let { return OldWebView.show(this, it) }
        bridge.webView.setBackgroundColor(Color.TRANSPARENT)
        bridge.addWebViewListener(object : WebViewListener() {
            override fun onPageCommitVisible(view: WebView, url: String) {
                val page = opening ?: return
                if (url != page.toString()) return
                view.postVisualStateCallback(0, object : WebView.VisualStateCallback() {
                    override fun onComplete(requestId: Long) {
                        if (opening === page) view.alpha = 1f
                    }
                })
            }
        })
        open()
    }

    override fun onStart() {
        super.onStart()
        if (!startsOpaque()) {
            setWindowTranslucent(true)
            return
        }
        if (revealed) {
            setWindowTranslucent(true)
            return
        }
        waitForSystem()
    }

    override fun onStop() {
        super.onStop()
        if (startsOpaque() && !isFinishing) cover()
    }

    /** ColorOS can bring back the last page here before a new opening replaces it. */
    private fun waitForSystem() {
        if (reveal != null) return
        // ColorOS 17 still hides the launcher behind a shortcut's task until it removes its
        // starting surface. Reveal the translucent window after that, not before.
        val reveal = Runnable {
            this.reveal = null
            revealed = true
            setWindowTranslucent(true)
            window.setBackgroundDrawable(ColorDrawable(0x5C000000))
        }
        this.reveal = reveal
        window.decorView.postDelayed(reveal, REVEAL_MS)
    }

    private fun cover() {
        reveal?.let { window.decorView.removeCallbacks(it) }
        reveal = null
        revealed = false
        setWindowTranslucent(false)
        window.setBackgroundDrawable(ColorDrawable(Color.BLACK))
    }

    private fun setWindowTranslucent(on: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) setTranslucent(on)
    }

    override fun onDestroy() {
        reveal?.let { window.decorView.removeCallbacks(it) }
        reveal = null
        super.onDestroy()
    }

    /** Opened again while still here, behind a window that did not cover it all: anew, with what is
     * shared now. A plugin's shortcut left for another app is as it was left. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // Capacitor hands the intent it started with here too, as it starts.
        if (bridge == null || intent === getIntent()) return
        if (shortcut != null && intent.data == shortcut) return
        setIntent(intent)
        if (startsOpaque() && revealed) {
            cover()
            waitForSystem()
        }
        open()
    }

    private fun open() {
        // Neither Capacitor's initial app page nor a previous card should show while the new one loads.
        val view = bridge.webView
        view.alpha = 0f
        val link = intent.data?.takeIf { it.host == PluginShortcuts.HOST }
        shortcut = link
        if (link != null) takeOver {}
        else if (first == null && (Local.on(this) || Server.token(this) != null)) first = FirstCard(this, view)
        val page = address(link)
        opening = page
        // With a downloaded build, Capacitor has posted a load of its first page (Bridge.setServerBasePath),
        // which would replace the card if it ran after this one.
        view.post { if (opening === page) view.loadUrl(page.toString()) }
    }

    /** What it shows is closed, its page going on. */
    fun closed() {
        shortcut = null
    }

    /** The page, with `?add` for typing at once, the keyboard up; `into`, the folder it adds to, from a widget that shows
     * one; `on`, the day it adds to, when opened from a day of the “一周” or “时间轴” widget; and `at`, the time on it, from
     * an hour of the latter; or the page of a filter it adds to, from a widget that shows it. Or on a plugin's shortcut, which the
     * page looks up. */
    private fun address(link: Uri?): Uri {
        val url = Uri.parse(bridge.appUrl).buildUpon().path(PAGE)
        if (link != null) {
            val (plugin, id) = PluginShortcuts.of(link)
            return url.appendQueryParameter("plugin", plugin).appendQueryParameter("shortcut", id).build()
        }
        // From another app, as the activity is exported for sharing, they may be anything.
        val on = intent.getStringExtra(ON)?.let { parsed(it, LocalDate::parse) }
        val at = on?.let { intent.getStringExtra(AT)?.let { parsed(it, LocalTime::parse) } }
        url.appendQueryParameter("add", "")
        intent.getStringExtra(INTO)?.let { url.appendQueryParameter("into", it) }
        intent.getStringExtra(FILTER)?.let { url.appendQueryParameter("page", it) }
        on?.let { url.appendQueryParameter("on", it.toString()) }
        at?.let { url.appendQueryParameter("at", it.truncatedTo(ChronoUnit.MINUTES).toString()) }
        return url.build()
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
    override fun setTheme(resid: Int) = super.setTheme(if (startsOpaque()) R.style.QuickAdd_ColorOs else R.style.QuickAdd)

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
                val name = contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                    if (it.moveToFirst()) it.getString(0) else null
                } ?: uri.lastPathSegment ?: "file"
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

    /** Whether `uri` is what the sharing app lets this one read: not a file, nor content of this app's
     * own, which it could read anyway, whatever the sharing app may. */
    private fun lent(uri: Uri): Boolean {
        if (uri.scheme != ContentResolver.SCHEME_CONTENT) return false
        // Without the user it may start with, `0@`, which the content resolver takes off too.
        val authority = uri.authority?.substringAfterLast('@') ?: return false
        @Suppress("DEPRECATION") // From Android 13 the flags may also come as a long.
        return packageManager.resolveContentProvider(authority, 0)?.packageName != packageName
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

        /** After ColorOS removes the starting surface it leaves behind a shortcut launch. */
        private const val REVEAL_MS = 2200L

        /** ColorOS 17 ignores the translucent theme when it starts a shortcut's task. */
        internal fun startsOpaque() = Build.VERSION.SDK_INT >= 37 &&
            listOf(Build.MANUFACTURER, Build.BRAND).any { it.lowercase() in setOf("oppo", "oneplus", "realme", "oplus") }
    }
}
