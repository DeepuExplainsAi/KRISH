package app.krish.agent

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import org.json.JSONObject
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSessionSettings
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.WebExtension

/**
 * Local browsers on one shared GeckoRuntime and the built-in WebExtension (assets/extension). Each profile is its own GeckoSession with its
 * own persistent storage container (cookies and logins survive restarts and never mix): "krish-browser" is the agent's, "sub-<service>" are
 * the personal-subscription sessions. Commands go app -> content script over a native-messaging port and the answer comes back the same way.
 * Everything runs on the main thread; callers may be on any thread.
 */
object GeckoAgent {
    private const val EXTENSION_URI = "resource://android/assets/extension/"
    private const val EXTENSION_ID = "agent@krish.app"
    private const val NATIVE_APP = "krish"
    const val AGENT_PROFILE = "krish-browser"
    private val PROFILE = Regex("^[a-z0-9-]{1,40}$")
    private const val PORT_WAIT_MS = 10_000L
    private const val COMMAND_MS = 15_000L
    private const val LOAD_MS = 45_000L

    class Page(val url: String, val title: String, val loading: Boolean)

    private val main = Handler(Looper.getMainLooper())
    private var runtime: GeckoRuntime? = null
    private var extension: WebExtension? = null
    private val browsers = HashMap<String, Browser>()

    /** Called for every profile's page changes. */
    var onPage: ((profile: String, Page) -> Unit)? = null

    fun post(block: () -> Unit) { if (Looper.myLooper() == Looper.getMainLooper()) block() else main.post(block) }

    /** Main thread only. */
    private fun browser(profile: String) = browsers.getOrPut(profile) { Browser(profile) }

    fun validProfile(profile: String) = PROFILE.matches(profile)

    fun page(profile: String): Page? = browsers[profile]?.takeIf { it.session != null }?.let { Page(it.url, it.title, false) }

    fun setBounds(profile: String, x: Int, y: Int, w: Int, h: Int, show: Boolean) = post { browser(profile).setBounds(x, y, w, h, show) }

    fun close(profile: String) = post { browsers.remove(profile)?.close() }

    fun closeAll() = post { browsers.values.forEach { it.close() }; browsers.clear() }

    fun open(activity: Activity, profile: String, target: String, done: (Result<Page>) -> Unit) = post {
        if (!GeckoUrlPolicy.allows(target)) return@post done(Result.failure(IllegalArgumentException("only https URLs are allowed")))
        browser(profile).open(activity, target, done)
    }

    fun command(profile: String, cmd: String, args: JSONObject, done: (Result<Any?>) -> Unit) = post { browser(profile).command(cmd, args, done) }

    fun screenshot(profile: String, done: (Result<android.graphics.Bitmap>) -> Unit) = post { browser(profile).screenshot(done) }

    /** Starts the runtime and extension once. */
    private fun ready(activity: Activity, done: (Result<Pair<GeckoRuntime, WebExtension>>) -> Unit) {
        val rt = runtime ?: GeckoRuntime.create(
            activity.applicationContext,
            GeckoRuntimeSettings.Builder().aboutConfigEnabled(false).remoteDebuggingEnabled(false).build(),
        ).also { runtime = it }
        extension?.let { return done(Result.success(rt to it)) }
        rt.webExtensionController.ensureBuiltIn(EXTENSION_URI, EXTENSION_ID).accept(
            { ext -> extension = ext; done(Result.success(rt to ext!!)) },
            { err -> done(Result.failure(err ?: IllegalStateException("extension install failed"))) },
        )
    }

    private class Browser(val profile: String) {
        var session: GeckoSession? = null
        var url = ""
        var title = ""
        private var view: GeckoView? = null
        private var port: WebExtension.Port? = null
        private var nextId = 1
        private val pending = HashMap<Int, (Result<Any?>) -> Unit>()
        private var loadWaiter: ((Result<Page>) -> Unit)? = null
        private var bounds: IntArray? = null // x, y, w, h in px
        private var visible = false

        private fun withSession(activity: Activity, done: (Result<GeckoSession>) -> Unit) {
            session?.let { return done(Result.success(it)) }
            ready(activity) { r ->
                r.onFailure { done(Result.failure(it)) }.onSuccess { (rt, ext) -> done(runCatching { session ?: newSession(activity, rt, ext) }) }
            }
        }

        private fun newSession(activity: Activity, rt: GeckoRuntime, ext: WebExtension): GeckoSession {
            val s = GeckoSession(GeckoSessionSettings.Builder().usePrivateMode(false).contextId(profile).build())
            s.progressDelegate = object : GeckoSession.ProgressDelegate {
                override fun onPageStart(session: GeckoSession, uri: String) { url = uri; emit(true) }
                override fun onPageStop(session: GeckoSession, success: Boolean) {
                    emit(false)
                    loadWaiter?.also { loadWaiter = null }?.invoke(if (success) Result.success(Page(url, title, false)) else Result.failure(IllegalStateException("page failed to load")))
                }
            }
            s.contentDelegate = object : GeckoSession.ContentDelegate {
                override fun onTitleChange(session: GeckoSession, t: String?) { title = t ?: ""; emit(false) }
            }
            s.navigationDelegate = object : GeckoSession.NavigationDelegate {
                override fun onLoadRequest(session: GeckoSession, request: GeckoSession.NavigationDelegate.LoadRequest): GeckoResult<AllowOrDeny>? =
                    GeckoResult.fromValue(if (GeckoUrlPolicy.allows(request.uri)) AllowOrDeny.ALLOW else AllowOrDeny.DENY)
            }
            s.webExtensionController.setMessageDelegate(ext, object : WebExtension.MessageDelegate {
                override fun onConnect(p: WebExtension.Port) {
                    port = p
                    p.setDelegate(object : WebExtension.PortDelegate {
                        override fun onPortMessage(message: Any, from: WebExtension.Port) { (message as? JSONObject)?.let(::onReply) }
                        override fun onDisconnect(from: WebExtension.Port) {
                            if (port === from) port = null
                            failPending("the page changed before the action finished")
                        }
                    })
                }
            }, NATIVE_APP)
            s.open(rt)
            session = s
            val v = GeckoView(activity)
            v.setSession(s)
            view = v
            activity.findViewById<ViewGroup>(android.R.id.content).addView(v, FrameLayout.LayoutParams(0, 0))
            layout()
            return s
        }

        fun setBounds(x: Int, y: Int, w: Int, h: Int, show: Boolean) { bounds = intArrayOf(x, y, w, h); visible = show; layout() }

        private fun layout() {
            val v = view ?: return
            val b = bounds
            if (b == null || !visible) { v.visibility = View.INVISIBLE; return }
            v.layoutParams = FrameLayout.LayoutParams(b[2], b[3]).apply { leftMargin = b[0]; topMargin = b[1] }
            v.visibility = View.VISIBLE
        }

        fun close() {
            failPending("browser closed")
            loadWaiter?.also { loadWaiter = null }?.invoke(Result.failure(IllegalStateException("browser closed")))
            (view?.parent as? ViewGroup)?.removeView(view)
            view = null; port = null
            session?.close(); session = null
            url = ""; title = ""
        }

        fun open(activity: Activity, target: String, done: (Result<Page>) -> Unit) = withSession(activity) { r ->
            r.onFailure { done(Result.failure(it)) }.onSuccess { s ->
                loadWaiter?.invoke(Result.failure(IllegalStateException("superseded by a newer navigation")))
                val timeout = Runnable { loadWaiter?.also { loadWaiter = null }?.invoke(Result.failure(IllegalStateException("page load timed out"))) }
                loadWaiter = { res -> main.removeCallbacks(timeout); done(res) }
                main.postDelayed(timeout, LOAD_MS)
                s.loadUri(target)
            }
        }

        /** Sends one command to the page's content script. It reconnects after every navigation, so wait briefly for a port. */
        fun command(cmd: String, args: JSONObject, done: (Result<Any?>) -> Unit) {
            if (session == null) return done(Result.failure(IllegalStateException("no page is open")))
            val deadline = System.currentTimeMillis() + PORT_WAIT_MS
            fun attempt() {
                val p = port
                if (p == null) {
                    if (System.currentTimeMillis() > deadline) done(Result.failure(IllegalStateException("page is not ready (some pages block extensions)")))
                    else main.postDelayed({ attempt() }, 200)
                    return
                }
                val id = nextId++
                val timeout = Runnable { pending.remove(id)?.invoke(Result.failure(IllegalStateException("page did not answer"))) }
                pending[id] = { res -> main.removeCallbacks(timeout); done(res) }
                main.postDelayed(timeout, COMMAND_MS)
                p.postMessage(JSONObject().put("id", id).put("cmd", cmd).put("args", args))
            }
            attempt()
        }

        fun screenshot(done: (Result<android.graphics.Bitmap>) -> Unit) {
            val v = view ?: return done(Result.failure(IllegalStateException("no page is open")))
            v.capturePixels().accept(
                { bmp -> done(if (bmp != null) Result.success(bmp) else Result.failure(IllegalStateException("empty screenshot"))) },
                { err -> done(Result.failure(err ?: IllegalStateException("screenshot failed"))) },
            )
        }

        private fun onReply(m: JSONObject) {
            val cb = pending.remove(m.optInt("id", -1)) ?: return
            cb(if (m.optBoolean("ok")) Result.success(m.opt("value").takeUnless { it == JSONObject.NULL }) else Result.failure(IllegalStateException(m.optString("error", "failed"))))
        }

        private fun failPending(reason: String) {
            val all = pending.values.toList(); pending.clear()
            all.forEach { it(Result.failure(IllegalStateException(reason))) }
        }

        private fun emit(loading: Boolean) { onPage?.invoke(profile, Page(url, title, loading)) }
    }
}
