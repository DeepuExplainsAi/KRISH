package app.krish.agent

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class GeckoUrlPolicyTest {
    @Test fun allowsHttpsAndBlank() {
        assertTrue(GeckoUrlPolicy.allows("https://www.instagram.com/reel/abc/"))
        assertTrue(GeckoUrlPolicy.allows("about:blank"))
    }

    @Test fun refusesEverythingElse() {
        listOf("http://example.com", "javascript:alert(1)", "file:///data/data/app.krish.agent/x", "intent://x#Intent;end", "content://x",
            "https://user:pw@example.com", "https:///nohost", "moz-extension://abc/page.html", "not a url", "").forEach { assertFalse(it, GeckoUrlPolicy.allows(it)) }
    }
}
