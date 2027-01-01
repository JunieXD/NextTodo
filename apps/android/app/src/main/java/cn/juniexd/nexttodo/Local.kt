package cn.juniexd.nexttodo

import android.content.Context
import android.net.Uri
import android.system.ErrnoException
import android.system.OsConstants
import androidx.work.NetworkType
import cn.juniexd.nexttodo.reminders.Reminders
import cn.juniexd.nexttodo.widget.Widget
import com.getcapacitor.JSObject
import java.io.File
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import kotlinx.coroutines.runBlocking
import org.json.JSONObject

/**
 * Local mode (docs/local.md): the server runs in the app's process, started in `NextTodoApp.onCreate`
 * before anything that needs it, the widget and the reminders too. They and the page reach it over
 * HTTP, with the address and the session where a server's are, Capacitor's `server` and `token`.
 */
object Local {
    /** Capacitor's `mode`: `local` while the app is in local mode. Writing or removing it is the switch. */
    private const val MODE = "mode"
    private const val LOCAL = "local"

    /** The epoch of the database the widget's list and the reminders are of (docs/local.md#数据代号). */
    private const val EPOCH = "localEpoch"

    fun on(context: Context) = Server.prefs(context).getString(MODE, null) == LOCAL

    /** Whether `kept`, Capacitor's preferences read at once, are of local mode. */
    fun on(kept: Map<String, *>) = kept[MODE] == LOCAL

    /** What reaching the server needs: no network in local mode. */
    fun network(context: Context) = if (on(context)) NetworkType.NOT_REQUIRED else NetworkType.CONNECTED

    /** What having the latest from it needs: the network in local mode too, while it syncs through a drive by itself
     * (docs/local/drive.md#运行). */
    fun latest(context: Context) = if (on(context) && !LocalServer.syncing()) NetworkType.NOT_REQUIRED else NetworkType.CONNECTED

    /** Whether others may change the data with the app not open: on a server; in local mode, through a drive, or from a device connected here,
     * once its server has started. */
    fun shared(context: Context) = !on(context) || opened != null && (LocalServer.syncing() || Hosting.look(context).getBoolean("on"))

    /** Has the server look at the drive now, when it syncs through one by itself or the user `asked`, waiting up to `waitMs` for
     * what is new there to be read in (docs/local/drive.md#运行): whether it was. */
    fun pull(waitMs: Long, asked: Boolean = false) = LocalServer.pull(waitMs, asked)

    private fun dir(context: Context) = File(context.filesDir, "local").path

    /** The server did not start; `locked` while an earlier process of the app still has its data. */
    class StartFailed(message: String, val locked: Boolean) : UserError(message)

    /** The system keeps the app off the network, its own server included (docs/android.md#澎湃-os). */
    class Blocked(speaking: Context) : UserError(speaking.getString(R.string.network_blocked))

    /** Throws `Blocked` when the system refuses the app a connection to its server at `url`. The
     * system says nothing of it elsewhere. Other failures are the page's to find, as it connects. */
    fun reach(context: Context, url: String) {
        val uri = Uri.parse(url)
        try {
            Socket().use { it.connect(InetSocketAddress(uri.host, uri.port), REACH_MS) }
        } catch (e: IOException) {
            val errno = (e.cause as? ErrnoException)?.errno
            if (errno == OsConstants.EACCES || errno == OsConstants.EPERM) throw Blocked(Language.speaking(context))
        }
    }

    private const val REACH_MS = 2_000

    /** What the page needs, once the server has started and the app signed in to it. */
    @Volatile private var opened: JSObject? = null

    /** Starts the server and signs the app in (docs/local.md#android): its address, the session's
     * token, the local user and the epoch. Once the server has started, the same each time; until
     * then, it tries again. */
    @Synchronized
    fun open(context: Context): JSObject {
        opened?.let { return it }
        val prefs = Server.prefs(context)
        // The last run's, at a port no longer this app's: should the server not start, nothing goes there.
        Server.keep(prefs.edit(), null).commit()
        val started = start(context)
        val epoch = started.getString("epoch")
        if (prefs.getString(EPOCH, null) != epoch) {
            // The widgets' lists, the reminders and the changes not sent are of data that is not there any more.
            runBlocking {
                Widget.forget(context)
                Changes.forget(context)
            }
            Reminders.clear(context)
            prefs.edit().putString(EPOCH, epoch).commit()
        }
        val token = server(context).session()
        if (!Server.keep(prefs.edit(), Session(started.getString("url"), token)).commit()) throw UserError(Language.speaking(context).getString(R.string.session_not_saved))
        return JSObject(started.toString()).put("token", token).also { opened = it }
    }

    /** Starts the server, the first time: its address, the local user and the epoch. */
    fun start(context: Context): JSONObject {
        val reply = JSONObject(server(context).start(dir(context), File(RunLog.dir(context), "server.log").path))
        if (reply.has("error")) throw StartFailed(reply.getString("error"), reply.getBoolean("locked"))
        return reply
    }

    /** Enters local mode, from the next start; or leaves it, and the session with it, in one go. */
    fun set(context: Context, on: Boolean) {
        val edit = Server.prefs(context).edit()
        if (on) edit.putString(MODE, LOCAL) else Server.keep(edit.remove(MODE).remove(EPOCH), null)
        if (!edit.commit()) throw UserError(Language.speaking(context).getString(R.string.local_not_switched))
        if (!on) Hosting.stop(context)
    }

    /** Does `what`, as JSON, with the port for other devices, `found` being this phone's addresses, or only looks: how it is now
     * (`host` in crates/android). */
    fun host(context: Context, what: String, found: String) = JSONObject(server(context).host(dir(context), context.applicationInfo.sourceDir, what, found))

    /** Closes that port, the switch as it is: it opens again with its service. */
    fun closeHost(context: Context) = server(context).closeHost()

    /** A code to pair a device with, at this phone's addresses `found`. */
    fun pairing(context: Context, found: String) = JSONObject(server(context).pairing(found))

    /** How many devices are connected, once it is no longer `seen`; -1 once the port is closed. */
    fun connected(context: Context, seen: Int) = server(context).connected(seen)

    fun backup(context: Context, to: File) = server(context).backup(to.path)

    fun prepare(context: Context, from: File) = server(context).prepare(dir(context), from.path)

    fun commit(context: Context) = server(context).commit(dir(context))
}

/** What an attachment called `name` is called as a file, to open or save (docs/desktop.md#附件): by
 * the rule the desktop app and the command line follow too. */
fun fileName(context: Context, name: String): String = server(context).fileName(name)

/** What the rules every phone shares have the reminders do after `call`, with what they gave to be `kept`, none at first (docs/reminders.md). */
fun remind(context: Context, kept: String?, call: String): String = server(context).remind(kept, call)

/** What a widget says of `list`, which it keeps, as `ask` has it, by the rules every phone shares (crates/core/src/widgets.rs); the days as the
 * page has them `written`, none before it gave any. */
fun says(context: Context, ask: String, list: String, written: String?): String = server(context).says(ask, list, written)

/** The server's library, speaking the app's language: what it throws goes to the user. */
private fun server(context: Context) = LocalServer.apply { speak(Language.of(context)) }

/** The server's library (`crates/android`), loaded the first time it is used: in local mode, for the
 * reminders and the widgets, or to name a file. Its methods throw with a message for the user. */
private object LocalServer {
    init {
        System.loadLibrary("nexttodo_android")
    }

    /** `{url, user, epoch}`, or `{error, locked}`; what it says goes on in the file `log`. */
    @JvmStatic external fun start(dir: String, log: String): String

    @JvmStatic external fun session(): String

    @JvmStatic external fun pull(waitMs: Long, asked: Boolean): Boolean

    @JvmStatic external fun syncing(): Boolean

    @JvmStatic external fun backup(to: String)

    @JvmStatic external fun prepare(dir: String, from: String)

    @JvmStatic external fun commit(dir: String)

    @JvmStatic external fun fileName(name: String): String

    @JvmStatic external fun remind(kept: String?, call: String): String

    @JvmStatic external fun says(ask: String, list: String, written: String?): String

    @JvmStatic external fun host(dir: String, apk: String, what: String, found: String): String

    @JvmStatic external fun closeHost()

    @JvmStatic external fun pairing(found: String): String

    @JvmStatic external fun connected(seen: Int): Int

    @JvmStatic external fun speak(language: String)
}
