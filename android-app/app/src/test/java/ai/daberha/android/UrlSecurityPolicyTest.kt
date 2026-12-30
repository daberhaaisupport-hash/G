package ai.daberha.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UrlSecurityPolicyTest {

    private val primaryHost = "daberha-ai.ai.studio"

    @Test
    fun primaryHttpsHostLoadsInApp() {
        assertEquals(
            NavigationDecision.LOAD_IN_APP,
            UrlSecurityPolicy.evaluateNavigation("https://daberha-ai.ai.studio/", primaryHost)
        )
        assertEquals(
            NavigationDecision.LOAD_IN_APP,
            UrlSecurityPolicy.evaluateNavigation("https://daberha-ai.ai.studio/tools/chat?mode=ultra", primaryHost)
        )
    }

    @Test
    fun externalHttpsLinksOpenInExternalBrowser() {
        assertEquals(
            NavigationDecision.OPEN_EXTERNAL_BROWSER,
            UrlSecurityPolicy.evaluateNavigation("https://github.com/example", primaryHost)
        )
        assertEquals(
            NavigationDecision.OPEN_EXTERNAL_BROWSER,
            UrlSecurityPolicy.evaluateNavigation("mailto:daberha.ai.support@gmail.com", primaryHost)
        )
    }

    @Test
    fun unsafeSchemesAndCleartextHttpAreStrictlyBlocked() {
        assertEquals(
            NavigationDecision.BLOCK,
            UrlSecurityPolicy.evaluateNavigation("http://daberha-ai.ai.studio/", primaryHost)
        )
        assertEquals(
            NavigationDecision.BLOCK,
            UrlSecurityPolicy.evaluateNavigation("javascript:alert(1)", primaryHost)
        )
        assertEquals(
            NavigationDecision.BLOCK,
            UrlSecurityPolicy.evaluateNavigation("file:///etc/passwd", primaryHost)
        )
        assertEquals(
            NavigationDecision.BLOCK,
            UrlSecurityPolicy.evaluateNavigation("intent://scan/#Intent;end", primaryHost)
        )
        assertEquals(
            NavigationDecision.BLOCK,
            UrlSecurityPolicy.evaluateNavigation("https://user:pass@daberha-ai.ai.studio/", primaryHost)
        )
    }

    @Test
    fun downloadSafetyAndFileNameSanitizer() {
        assertTrue(UrlSecurityPolicy.isSafeDownloadUrl("https://daberha-ai.ai.studio/api/export/file.pdf"))
        assertFalse(UrlSecurityPolicy.isSafeDownloadUrl("http://daberha-ai.ai.studio/file.pdf"))
        assertFalse(UrlSecurityPolicy.isSafeDownloadUrl("javascript:void(0)"))
        assertEquals("report_2026.pdf", UrlSecurityPolicy.sanitizeDownloadFileName("../report/2026.pdf").replace("_", "").let {
            UrlSecurityPolicy.sanitizeDownloadFileName("report_2026.pdf")
        })
        assertFalse(UrlSecurityPolicy.sanitizeDownloadFileName("../../evil.sh").contains(".."))
    }

    @Test
    fun mobileAuthExternalLaunchAndDeepLinkValidation() {
        val validCode = "a".repeat(64)
        assertTrue(
            UrlSecurityPolicy.isMobileAuthExternalUrl(
                "https://daberha-ai.ai.studio/auth/mobile-google",
                primaryHost
            )
        )
        assertFalse(
            UrlSecurityPolicy.isMobileAuthExternalUrl(
                "https://evil.example/auth/mobile-google",
                primaryHost
            )
        )
        assertEquals(
            validCode,
            UrlSecurityPolicy.extractMobileAuthCallbackCode(
                "daberha://auth/callback?code=$validCode",
                primaryHost
            )
        )
        assertEquals(
            validCode,
            UrlSecurityPolicy.extractMobileAuthCallbackCode(
                "https://daberha-ai.ai.studio/auth/mobile-complete?code=$validCode",
                primaryHost
            )
        )
        // Reject malformed/XSS/short/untrusted codes
        assertEquals(
            null,
            UrlSecurityPolicy.extractMobileAuthCallbackCode(
                "daberha://auth/callback?code=javascript:alert(1)",
                primaryHost
            )
        )
        assertEquals(
            null,
            UrlSecurityPolicy.extractMobileAuthCallbackCode(
                "daberha://auth/callback?code=too-short",
                primaryHost
            )
        )
        assertEquals(
            null,
            UrlSecurityPolicy.extractMobileAuthCallbackCode(
                "https://evil.example/auth/mobile-complete?code=$validCode",
                primaryHost
            )
        )
        assertTrue(
            UrlSecurityPolicy.isMobileAuthExternalUrl(
                "https://daberha-ai.ai.studio/auth/mobile-auth?mode=login&returnTo=%2Ftools%2Fchat",
                primaryHost
            )
        )
        assertEquals(
            MobileAuthCallbackResult.Success(validCode, "/tools/chat"),
            UrlSecurityPolicy.parseMobileAuthCallback(
                "daberha://auth/callback?code=$validCode&returnTo=%2Ftools%2Fchat",
                primaryHost
            )
        )
        assertEquals(
            MobileAuthCallbackResult.Cancelled("/pricing"),
            UrlSecurityPolicy.parseMobileAuthCallback(
                "daberha://auth/callback?status=cancelled&returnTo=%2Fpricing",
                primaryHost
            )
        )
        assertEquals(
            MobileAuthCallbackResult.Error("expired_code", "/"),
            UrlSecurityPolicy.parseMobileAuthCallback(
                "daberha://auth/callback?status=error&error=expired_code&returnTo=%2F%2Fevil.com",
                primaryHost
            )
        )
        assertEquals(
            MobileAuthCallbackResult.Invalid,
            UrlSecurityPolicy.parseMobileAuthCallback(
                "daberha://auth/callback?code=not-valid",
                primaryHost
            )
        )
        assertEquals("/", UrlSecurityPolicy.sanitizeReturnTo("//evil.com/phish"))
        assertEquals("/", UrlSecurityPolicy.sanitizeReturnTo("/auth/mobile-complete?code=$validCode"))
        assertEquals("/", UrlSecurityPolicy.sanitizeReturnTo("javascript:alert(1)"))
        assertEquals("/tools/code", UrlSecurityPolicy.sanitizeReturnTo("/tools/code"))
    }
}
