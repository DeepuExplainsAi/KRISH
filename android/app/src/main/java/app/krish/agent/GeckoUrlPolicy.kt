package app.krish.agent

import java.net.URI

/** Top-level navigations the agent browser may make: https pages with a host and no embedded credentials, plus about:blank. */
object GeckoUrlPolicy {
    fun allows(uri: String): Boolean {
        if (uri == "about:blank") return true
        val u = runCatching { URI(uri) }.getOrNull() ?: return false
        return u.scheme == "https" && !u.host.isNullOrEmpty() && u.userInfo == null
    }
}
