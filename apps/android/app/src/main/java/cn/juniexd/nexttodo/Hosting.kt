package cn.juniexd.nexttodo

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.widget.Toast
import androidx.compose.ui.graphics.toArgb
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import cn.juniexd.nexttodo.widget.Widget
import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.concurrent.Executors
import java.util.concurrent.Semaphore
import kotlin.concurrent.thread
import org.json.JSONArray
import org.json.JSONObject

/** Letting other devices connect to local mode on this phone (docs/local/lan.md#手机当主机). The port, its switch and the codes to pair
 * with are the server's (crates/server/src/lan/host.rs); this phone's addresses are here, and `HostService`, which runs while the
 * port is open. */
object Hosting {
    /** Opens and closes the port for the service, in turn: the one that ends closes it before the next opens it. */
    internal val work = Executors.newSingleThreadExecutor()

    /** How it is now. */
    fun look(context: Context) = Local.host(context, "\"look\"", addresses(context))

    /** Turns the switch or sets the port, as `what` says in JSON (`Hosting` in crates/android): how it is then. */
    @Synchronized
    fun set(context: Context, what: String): JSONObject {
        val state = Local.host(context, what, addresses(context))
        if (state.isNull("open")) {
            stop(context)
            return state
        }
        return try {
            start(context)
            state
        } catch (e: IllegalStateException) {
            // The app went to the back meanwhile, where the system starts none: once it is opened again (`resume`).
            RunLog.failed("the port for other devices stays closed", e)
            stop(context)
            Local.closeHost(context)
            look(context)
        }
    }

    /** Opens the port again where it was left open, as the app comes to the front, the phone starts or a reminder is due: when the
     * system lets the service start. */
    fun resume(context: Context) {
        if (!Local.on(context)) return
        try {
            if (look(context).getBoolean("on")) start(context)
        } catch (e: Exception) {
            RunLog.failed("the port for other devices stays closed", e)
        }
    }

    fun stop(context: Context) {
        context.stopService(Intent(context, HostService::class.java))
    }

    private fun start(context: Context) {
        context.startForegroundService(Intent(context, HostService::class.java))
    }

    fun pairing(context: Context) = Local.pairing(context, addresses(context))

    /** This phone's addresses, for the server to tell where others reach it (`Address` in crates/server/src/lan/host.rs). None of mobile
     * data's, which only the carrier's own network reaches. */
    // The networks there are now: a callback would have to be kept registered for each kind.
    @Suppress("DEPRECATION")
    fun addresses(context: Context): String {
        val connectivity = context.getSystemService(ConnectivityManager::class.java)
        fun link(network: Network) = connectivity.getLinkProperties(network)?.interfaceName
        val default = connectivity.activeNetwork?.let(::link)
        val mobile = connectivity.allNetworks.filter {
            val of = connectivity.getNetworkCapabilities(it)
            of?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true && !of.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
        }.mapNotNull(::link)
        val found = JSONArray()
        for (net in NetworkInterface.getNetworkInterfaces()) {
            if (!net.isUp || net.isLoopback || net.name in mobile) continue
            for (ip in net.inetAddresses) {
                if (ip !is Inet4Address) continue
                found.put(JSONObject().put("ip", ip.hostAddress).put("shared", !net.isPointToPoint).put("default", net.name == default))
            }
        }
        return found.toString()
    }
}

/** Runs while local mode's port is open to other devices, for the system to keep the app and its network going with the screen off: a
 * notification tells of it, and the local network is told of this phone, for the devices paired with it to find. */
class HostService : Service() {
    private var announced: Announced? = null

    /** The service is gone, and its notification. */
    @Volatile private var ended = false

    /** What the notification says: where the first of this phone's addresses is, and how many are connected. */
    @Volatile private var address: String? = null
    @Volatile private var connected = 0

    /** Released once the port is open, which `counting` waits for. */
    private val opened = Semaphore(0)

    /** Keeps `connected`. */
    private val counting = thread(start = false, name = "connected") {
        try {
            while (true) {
                opened.acquire()
                // From the first, however many there are.
                var seen = -1
                while (!ended) {
                    seen = Local.connected(this, seen)
                    if (seen < 0) break
                    connected = seen
                    tell()
                }
            }
        } catch (_: InterruptedException) {
            // As the service ends.
        }
    }

    private inner class Moves : ConnectivityManager.NetworkCallback() {
        override fun onLinkPropertiesChanged(network: Network, link: LinkProperties) = moved()

        override fun onLost(network: Network) = moved()
    }

    /** Every network there is: others reach this phone on one without the internet too. */
    private val networks = Moves()

    /** The one the system goes out by, whose address goes first. */
    private val default = Moves()

    /** This phone's own hotspot, which is no network of its own, turned on or off. */
    private val hotspot = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = moved()
    }

    // Before Android 14 Wi-Fi may drop the questions of those looking for this phone (Computers.find).
    private val multicast by lazy { applicationContext.getSystemService(WifiManager::class.java)?.createMulticastLock("nexttodo-host") }

    override fun onCreate() {
        super.onCreate()
        counting.start()
        getSystemService(ConnectivityManager::class.java).run {
            registerNetworkCallback(NetworkRequest.Builder().build(), networks)
            registerDefaultNetworkCallback(default)
        }
        ContextCompat.registerReceiver(this, hotspot, IntentFilter("android.net.conn.TETHER_STATE_CHANGED"), ContextCompat.RECEIVER_EXPORTED)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) multicast?.acquire()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Before all else: the system ends an app that said it would and doesn't.
        try {
            ServiceCompat.startForeground(this, NOTIFICATION, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        } catch (e: IllegalStateException) {
            // Started again by the system at a time it lets none: once the app is opened (`Hosting.resume`).
            RunLog.failed("the port for other devices stays closed", e)
            stopSelf(startId)
            return START_NOT_STICKY
        }
        Hosting.work.execute { if (intent?.action == STOP) turnOff() else open(startId) }
        return START_STICKY
    }

    /** Opens the port, unless it is, and tells the network where it is. */
    private fun open(startId: Int) {
        val state = try {
            Local.host(this, "\"start\"", Hosting.addresses(this))
        } catch (e: Exception) {
            RunLog.failed("the port for other devices did not open", e)
            null
        }
        val open = state?.optJSONObject("open")
        if (open == null) return stopSelf(startId)
        val now = open.getInt("port") to open.getString("computer")
        if (announced?.at != now) {
            announced?.withdraw()
            announced = Announced(now)
        }
        opened.release()
        say(state)
    }

    private fun turnOff() {
        try {
            Hosting.set(this, """{"on":false}""")
            Widget.schedule(this)
        } catch (e: Exception) {
            val speaking = Language.speaking(this)
            val why = forUser(speaking, speaking.getString(R.string.hosting), e)
            Handler(Looper.getMainLooper()).post { Toast.makeText(this, why, Toast.LENGTH_LONG).show() }
        }
    }

    /** On another network, or on none. */
    private fun moved() = say(Hosting.look(this))

    private fun say(state: JSONObject) {
        address = state.getJSONArray("addresses").optString(0).ifEmpty { null }
        tell()
        NextTodoPlugin.hosted()
    }

    /** Not once the service is gone: the notification would stay behind. */
    @Synchronized
    private fun tell() {
        if (!ended) getSystemService(NotificationManager::class.java).notify(NOTIFICATION, notification())
    }

    private fun notification(): Notification {
        val speaking = Language.speaking(this)
        val at = address ?: speaking.getString(R.string.host_offline)
        val page = Intent(Intent.ACTION_VIEW, Uri.parse("nexttodo://page/settings/local"), this, AppActivity::class.java)
        val stop = PendingIntent.getService(this, 0, Intent(this, HostService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, Channels.HOST)
            .setSmallIcon(R.drawable.ic_stat_nexttodo)
            .setColor(Widget.palettes(this).light.primary.toArgb())
            .setContentTitle(speaking.getString(R.string.host_title))
            .setContentText(if (connected > 0) speaking.resources.getQuantityString(R.plurals.host_connected, connected, at, connected) else at)
            .setContentIntent(PendingIntent.getActivity(this, 0, page, PendingIntent.FLAG_IMMUTABLE))
            .addAction(Notification.Action.Builder(null, speaking.getString(R.string.host_stop), stop).build())
            .setCategory(Notification.CATEGORY_SERVICE)
            .setShowWhen(false)
            .setOngoing(true)
            // Not ten seconds later.
            .apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE) }
            .build()
    }

    override fun onDestroy() {
        synchronized(this) {
            ended = true
            // The system took it away before it ended this, which may have put it up again since.
            getSystemService(NotificationManager::class.java).cancel(NOTIFICATION)
        }
        counting.interrupt()
        getSystemService(ConnectivityManager::class.java).run {
            unregisterNetworkCallback(networks)
            unregisterNetworkCallback(default)
        }
        unregisterReceiver(hotspot)
        multicast?.run { if (isHeld) release() }
        Hosting.work.execute {
            announced?.withdraw()
            Local.closeHost(this)
            NextTodoPlugin.hosted()
        }
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    /** This phone at a port, by its id, as the service the devices paired with it look for (docs/local/lan.md#地址变了), until withdrawn. */
    private inner class Announced(val at: Pair<Int, String>) : NsdManager.RegistrationListener {
        private val nsd = getSystemService(NsdManager::class.java)
        @Volatile private var failed = false

        init {
            val info = NsdServiceInfo().apply {
                serviceName = at.second
                serviceType = Computers.SERVICE
                port = at.first
            }
            nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, this)
        }

        fun withdraw() {
            if (!failed) nsd.unregisterService(this)
        }

        override fun onRegistrationFailed(info: NsdServiceInfo, code: Int) {
            failed = true
            RunLog.say("not announced on the local network, code $code")
        }

        override fun onServiceRegistered(info: NsdServiceInfo) {}

        override fun onServiceUnregistered(info: NsdServiceInfo) {}

        override fun onUnregistrationFailed(info: NsdServiceInfo, code: Int) {}
    }

    private companion object {
        const val STOP = "cn.juniexd.nexttodo.STOP_HOSTING"

        /** Its notification's id, one no other of the app's has without a tag. */
        const val NOTIFICATION = 0x4057
    }
}
