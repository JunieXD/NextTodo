package cn.juniexd.nexttodo

import android.content.ContentResolver
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import cn.juniexd.nexttodo.reminders.Reminders
import cn.juniexd.nexttodo.widget.Widget
import cn.juniexd.nexttodo.widget.sizeTapped
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeActivity
import com.getcapacitor.BridgeWebViewClient
import java.io.ByteArrayInputStream
import kotlin.concurrent.thread

/** The app's page: the web app, in Capacitor's bridge. The home screen opens it through the launcher entry
 * of the icon chosen (docs/android.md#app-图标). */
class AppActivity : BridgeActivity() {
    private val handler = Handler(Looper.getMainLooper())

    /** The build tried has not reported ready: back to the one before, now. Reopening the app may
     * only bring this activity back, so the next start may be far off. */
    private val giveUp = Runnable {
        WebUpdate.giveUp(this) { dir ->
            if (dir != null) bridge.setServerBasePath(dir.path) else bridge.setServerAssetPath(Bridge.DEFAULT_WEB_ASSET_DIR)
        }
    }

    /** Whether the system's launch screen waits for the page's, which goes on from it (docs/ui.md#启动画面). */
    private var awaiting = false

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen().run {
            setKeepOnScreenCondition { awaiting }
            setOnExitAnimationListener { it.view.animate().alpha(0f).setDuration(LAUNCH_FADE_MS).withEndAction(it::remove) }
        }
        upright(resources.configuration)
        registerPlugin(NextTodoPlugin::class.java)
        // Started again from the recent apps, or as it was before the system took it: the file it was opened with has been asked about,
        // and may no longer be read.
        if (intent.data?.scheme == ContentResolver.SCHEME_CONTENT && (savedInstanceState != null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0)) {
            intent = Intent(Intent.ACTION_MAIN)
        }
        // An old WebView can't run any build: the one downloaded waits to be tried until it is updated.
        val old = OldWebView.version(this)
        if (old == null) WebUpdate.start(this)
        super.onCreate(savedInstanceState)
        Widget.pageStarting(bridge != null && old == null)
        Widget.setPreviews(this)
        // Without a WebView, Capacitor shows its error page and makes no bridge: nothing to give up.
        if (bridge == null) return
        old?.let {
            awaiting = false
            return OldWebView.show(this, it)
        }
        keepPluginsOut()
        if (WebUpdate.trying(this)) handler.postDelayed(giveUp, READY_MS)
        opened(intent)
    }

    /** Puts in `webView`'s pages, as they load, what the page's launch screen says with that it is up, from the
     * app's origin alone, as plugins' frames are not; from then on the system's waits, unless the WebView can't. */
    fun hearLaunch(webView: WebView, origin: String) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        awaiting = true
        WebViewCompat.addWebMessageListener(webView, "nextTodoLaunch", setOf(origin)) { view, _, _, mainFrame, _ ->
            if (mainFrame) launched(view)
        }
    }

    /** The page's launch screen is up, or the page itself has started, which is all a build from before it says
     * (one from a server not yet upgraded): once the page is drawn as it is now, the system's fades. */
    fun launched(webView: WebView) {
        webView.postVisualStateCallback(0, object : WebView.VisualStateCallback() {
            override fun onComplete(requestId: Long) {
                awaiting = false
            }
        })
    }

    /** Plugins' frames reach nothing of the app (docs/design/plugins/runtime.md). Capacitor's message channel takes the
     * main frame's alone, but its cookie interface is put in every frame, the page not using it; it hands
     * an address a frame goes to that isn't a web page, which Android asks about for frames too, to the app
     * for it; and its proxy, by which the page reaches servers without HTTPS, takes a request on any site's
     * address, from any frame, to anywhere. Only the page's are let through: those of a frame, its origin
     * opaque, have no referrer. Before the first page has loaded, for it to have no such interface either. */
    private fun keepPluginsOut() {
        bridge.webView.removeJavascriptInterface("CapacitorCookiesAndroidInterface")
        val page = "${bridge.localUrl}/"
        bridge.webViewClient = object : BridgeWebViewClient(bridge) {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) =
                if (request.isForMainFrame) super.shouldOverrideUrlLoading(view, request) else request.url.scheme != "about"

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                if (request.url.path?.startsWith(Bridge.CAPACITOR_HTTP_INTERCEPTOR_START) == true && request.requestHeaders["Referer"]?.startsWith(page) != true) {
                    WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                } else {
                    ChosenFont.share(request.url, super.shouldInterceptRequest(view, request))
                }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                RunLog.say("the page's process is gone, ${if (detail.didCrash()) "crashed" else "killed"}, priority ${detail.rendererPriorityAtExit()}")
                shownPage?.let { Safety.troubled(this@AppActivity, it) }
                return super.onRenderProcessGone(view, detail)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        opened(intent)
    }

    /** Folding or unfolding comes here, not to a new activity (the manifest's configChanges). */
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        upright(newConfig)
    }

    /** Phones stay upright, tablets and unfolded foldables turn (docs/ui.md#布局). Android ignores this in
     * split screen, and from 16 on screens 600 wide and up. */
    private fun upright(config: Configuration) {
        requestedOrientation =
            if (config.smallestScreenWidthDp < 600) ActivityInfo.SCREEN_ORIENTATION_PORTRAIT else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    }

    /** A task opened, from its reminder or elsewhere, has been seen to: its reminder no longer comes again. A card tapped tells how
     * large it is. */
    private fun opened(intent: Intent?) {
        val link = intent?.data ?: return
        if (link.scheme == "nexttodo" && link.host == "task") link.lastPathSegment?.let { task -> thread { Reminders.opened(applicationContext, task) } }
        sizeTapped(applicationContext, intent)
    }

    /** Back from what it opened, a translucent page too, which only paused it. */
    override fun onResume() {
        super.onResume()
        answered = SystemClock.uptimeMillis()
        if (bridge != null) handler.post(watch)
        covered = false
        // Syncing through a drive, what other devices did comes now, not within half a minute.
        if (Local.on(this)) thread { Local.pull(0) }
    }

    /** Whether what this page opened covers it in its task, the scanner or a file picker say, which closing the
     * task would close too. */
    @Volatile private var covered = false

    // Every start comes this way, the Activity Result API's too, from the plugins' thread for some: marked
    // before, as the page started may stop this one before the call returns; one that fails covers nothing.
    @Suppress("OVERRIDE_DEPRECATION")
    override fun startActivityForResult(intent: Intent, requestCode: Int, options: Bundle?) {
        covered = true
        try {
            super.startActivityForResult(intent, requestCode, options)
        } catch (e: RuntimeException) {
            covered = false
            throw e
        }
    }

    override fun onStart() {
        super.onStart()
        visible = true
        RunLog.say("app in front")
        thread { Hosting.resume(applicationContext) }
    }

    override fun onPause() {
        handler.removeCallbacks(watch)
        super.onPause()
    }

    /** The page shown, by the id it goes by, as it said: watched from then on (Safety). */
    @Volatile var shownPage: String? = null

    /** When the page last answered, and the page found stuck since, if it was. */
    private var answered = 0L
    private var stuck: String? = null

    /** Asks the page, while in front, whether it answers: a plugin's endless loop holds it up (Safety). */
    private val watch = object : Runnable {
        override fun run() {
            bridge.webView.evaluateJavascript("0") {
                val held = SystemClock.uptimeMillis() - answered
                answered = SystemClock.uptimeMillis()
                stuck?.let {
                    RunLog.say("the page answers again, after $held ms")
                    Safety.over(this@AppActivity, it)
                }
                stuck = null
            }
            val page = shownPage
            if (stuck == null && page != null && SystemClock.uptimeMillis() - answered > STUCK_MS) {
                stuck = page
                RunLog.say("the page does not answer")
                Safety.troubled(this@AppActivity, page)
            }
            handler.postDelayed(this, WATCH_MS)
        }
    }

    /** Left: the icon chosen meanwhile shows, which closes this task should it have come by the entry turned off.
     * Covered by what it opened, it waits until it is left from here. */
    override fun onStop() {
        super.onStop()
        visible = false
        RunLog.say("app left")
        Widget.pageStarting(false)
        // Syncing through a drive, and letting other devices connect, may have been turned on or off meanwhile.
        thread { Widget.schedule(applicationContext) }
        if (!covered) AppIcon.show(this)
    }

    override fun onDestroy() {
        handler.removeCallbacks(giveUp)
        super.onDestroy()
    }

    companion object {
        /** How long a build tried has to show its first page. */
        private const val READY_MS = 30_000L

        /** How long the system's launch screen takes to fade into the page's. */
        private const val LAUNCH_FADE_MS = 150L

        /** How often the page is asked whether it answers, and how long it may not before it counts as stuck. */
        private const val WATCH_MS = 2_000L
        private const val STUCK_MS = 6_000L

        /** Whether the app is on the screen: the page hands over the reminders as they change. */
        @Volatile var visible = false
            private set
    }
}
