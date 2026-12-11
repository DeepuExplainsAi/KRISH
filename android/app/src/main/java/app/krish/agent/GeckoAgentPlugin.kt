package app.krish.agent

import android.graphics.Bitmap
import android.util.Base64
import android.view.View
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/** Capacitor face of [GeckoAgent]: the agent's browser tools for the React UI and core/. Tool schemas are validated in core/src/browser. */
@CapacitorPlugin(name = "GeckoAgent")
class GeckoAgentPlugin : Plugin() {
    private val maxShotWidth = 1080

    override fun load() {
        GeckoAgent.onPage = { profile, p -> notifyListeners("page", JSObject().put("profile", profile).put("url", p.url).put("title", p.title).put("loading", p.loading)) }
    }

    override fun handleOnDestroy() { GeckoAgent.onPage = null; GeckoAgent.closeAll() }

    /** Which browser a call is for: the agent's by default, or a "sub-<service>" subscription profile. */
    private fun PluginCall.profile(): String? =
        (getString("profile") ?: GeckoAgent.AGENT_PROFILE).takeIf(GeckoAgent::validProfile) ?: run { reject("bad profile"); null }

    private fun pageJson(p: GeckoAgent.Page) = JSObject().put("url", p.url).put("title", p.title)

    private fun <T> PluginCall.settle(r: Result<T>, ok: (T) -> JSObject) =
        r.onSuccess { resolve(ok(it)) }.onFailure { reject(it.message ?: "failed") }

    @PluginMethod fun open(call: PluginCall) {
        val url = call.getString("url") ?: return call.reject("url required")
        val profile = call.profile() ?: return
        GeckoAgent.open(activity, profile, url) { call.settle(it, ::pageJson) }
    }

    @PluginMethod fun page(call: PluginCall) {
        GeckoAgent.post { call.resolve(GeckoAgent.page(call.getString("profile") ?: GeckoAgent.AGENT_PROFILE)?.let(::pageJson) ?: JSObject()) }
    }

    @PluginMethod fun readDom(call: PluginCall) = run(call, "readDom", JSONObject())
    /** `selector` limits the text to the last element that matches it (used to read a chat reply). */
    @PluginMethod fun getText(call: PluginCall) = run(call, "getText", JSONObject().apply { call.getString("selector")?.let { put("selector", it) } })

    private fun target(call: PluginCall): Any? {
        val t = call.data.opt("target")
        return when {
            t is String && t.isNotEmpty() -> t
            t is JSONObject && t.has("x") && t.has("y") -> JSONObject().put("x", t.getDouble("x")).put("y", t.getDouble("y"))
            else -> null
        }
    }

    @PluginMethod fun describe(call: PluginCall) {
        val target = target(call) ?: return call.reject("target must be a selector or {x,y}")
        GeckoAgent.command(call.profile() ?: return, "describe", JSONObject().put("target", target)) { call.settle(it) { v -> JSObject().put("value", v?.toString() ?: "") } }
    }

    @PluginMethod fun click(call: PluginCall) {
        val target = target(call) ?: return call.reject("target must be a selector or {x,y}")
        GeckoAgent.command(call.profile() ?: return, "click", JSONObject().put("target", target)) { call.settle(it) { JSObject() } }
    }

    @PluginMethod fun type(call: PluginCall) {
        val selector = call.getString("selector") ?: return call.reject("selector required")
        val text = call.getString("text") ?: return call.reject("text required")
        GeckoAgent.command(call.profile() ?: return, "type", JSONObject().put("selector", selector).put("text", text)) { call.settle(it) { JSObject() } }
    }

    @PluginMethod fun scroll(call: PluginCall) {
        val dir = call.getString("direction")
        val amount = call.getInt("amount") ?: return call.reject("amount required")
        if (dir !in setOf("up", "down", "left", "right")) return call.reject("bad direction")
        GeckoAgent.command(call.profile() ?: return, "scroll", JSONObject().put("direction", dir).put("amount", amount)) { call.settle(it) { JSObject() } }
    }

    @PluginMethod fun screenshot(call: PluginCall) {
        GeckoAgent.screenshot(call.profile() ?: return) { r ->
            call.settle(r) { bmp ->
                val scaled = if (bmp.width > maxShotWidth) Bitmap.createScaledBitmap(bmp, maxShotWidth, bmp.height * maxShotWidth / bmp.width, true) else bmp
                val out = ByteArrayOutputStream()
                scaled.compress(Bitmap.CompressFormat.PNG, 100, out)
                JSObject().put("base64", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP))
            }
        }
    }

    /** Places the native browser over the live card in the chat. Values are CSS px. */
    @PluginMethod fun setBounds(call: PluginCall) {
        val d = activity.resources.displayMetrics.density
        fun px(k: String) = ((call.getDouble(k) ?: 0.0) * d).toInt()
        // CSS px are relative to the Capacitor WebView; the native view is placed relative to the activity content.
        val web = IntArray(2).also { bridge.webView.getLocationInWindow(it) }
        val root = IntArray(2).also { activity.findViewById<View>(android.R.id.content).getLocationInWindow(it) }
        GeckoAgent.setBounds(call.profile() ?: return, px("x") + web[0] - root[0], px("y") + web[1] - root[1], px("width"), px("height"), call.getBoolean("visible") ?: false)
        call.resolve()
    }

    @PluginMethod fun close(call: PluginCall) { GeckoAgent.close(call.profile() ?: return); call.resolve() }

    private fun run(call: PluginCall, cmd: String, args: JSONObject): Unit =
        GeckoAgent.command(call.profile() ?: return, cmd, args) { call.settle(it) { v -> JSObject().put("value", v?.toString() ?: "") } }
}
