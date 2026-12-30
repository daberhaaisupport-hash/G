package ai.daberha.android

import java.net.URI
import java.net.URLDecoder

enum class NavigationDecision {
    LOAD_IN_APP,
    OPEN_EXTERNAL_BROWSER,
    BLOCK
}

sealed class MobileAuthCallbackResult {
    data class Success(val code: String, val returnTo: String) : MobileAuthCallbackResult()
    data class Cancelled(val returnTo: String) : MobileAuthCallbackResult()
    data class Error(val reason: String, val returnTo: String) : MobileAuthCallbackResult()
    object Invalid : MobileAuthCallbackResult()
}

/**
 * Pure Kotlin URL security policy for DABERHA AI ANDROID.
 *
 * - Enforces HTTPS-only for web navigation.
 * - Keeps primary DABERHA AI host inside the WebView.
 * - Routes trusted external HTTPS/mailto links to the device browser.
 * - Strictly blocks cleartext http://, javascript:, file:, content:, intent:, and malformed URIs.
 * - Strictly validates incoming deep-link & App Link auth callbacks and sanitizes returnTo paths.
 */
object UrlSecurityPolicy {

    private val SAFE_EXTERNAL_SCHEMES = setOf("mailto", "tel")
    private val MOBILE_BRIDGE_CODE_REGEX = Regex("^[a-f0-9]{64}$")
    private val SAFE_ERROR_CODE_REGEX = Regex("^[a-z0-9_-]{1,48}$")
    private val PROTOCOL_PREFIX_REGEX = Regex("^[a-z][a-z0-9+.-]*:.*", RegexOption.IGNORE_CASE)
    private val LOOP_BLOCKED_PREFIXES = listOf(
        "/auth/mobile-google",
        "/auth/mobile-auth",
        "/auth/mobile-complete",
        "/verify-otp",
        "/api"
    )

    fun extractHost(rawUrl: String?): String? {
        if (rawUrl.isNullOrBlank()) return null
        return try {
            val uri = URI(rawUrl.trim())
            uri.host?.lowercase()?.takeIf { it.isNotBlank() }
        } catch (_: Exception) {
            null
        }
    }

    private fun isTrustedAppHost(host: String, primaryHost: String): Boolean {
        val normalizedPrimary = primaryHost.trim().lowercase()
        return host == normalizedPrimary ||
            host.endsWith(".$normalizedPrimary") ||
            host == "ai.studio" ||
            host.endsWith(".ai.studio") ||
            host.endsWith(".run.app") ||
            host.endsWith(".usercontent.goog")
    }

    fun evaluateNavigation(rawUrl: String?, primaryHost: String): NavigationDecision {
        if (rawUrl.isNullOrBlank()) return NavigationDecision.BLOCK
        val trimmed = rawUrl.trim()

        val uri = try {
            URI(trimmed)
        } catch (_: Exception) {
            return NavigationDecision.BLOCK
        }

        val scheme = uri.scheme?.lowercase() ?: return NavigationDecision.BLOCK

        if (scheme in SAFE_EXTERNAL_SCHEMES) {
            return NavigationDecision.OPEN_EXTERNAL_BROWSER
        }

        // Strictly require HTTPS for all web URLs (reject http, javascript, file, data, intent)
        if (scheme != "https") {
            return NavigationDecision.BLOCK
        }

        // Reject embedded credentials in URLs
        if (!uri.userInfo.isNullOrEmpty()) {
            return NavigationDecision.BLOCK
        }

        val host = uri.host?.lowercase()?.takeIf { it.isNotBlank() }
            ?: return NavigationDecision.BLOCK

        if (isTrustedAppHost(host, primaryHost)) {
            return NavigationDecision.LOAD_IN_APP
        }

        // Allow external HTTPS links to open safely in the external browser (never inside WebView)
        return NavigationDecision.OPEN_EXTERNAL_BROWSER
    }

    /**
     * Strictly sanitizes post-login destination paths (`returnTo`) to block open redirects,
     * script injection, and authentication redirect loops.
     */
    fun sanitizeReturnTo(raw: String?): String {
        if (raw.isNullOrBlank()) return "/"
        val trimmed = raw.trim()
        if (trimmed.length > 240) return "/"
        if (!trimmed.startsWith("/")) return "/"
        if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return "/"
        if (trimmed.any { it == '\r' || it == '\n' || it == '\t' || it == '\u0000' }) return "/"
        if (PROTOCOL_PREFIX_REGEX.matches(trimmed)) return "/"
        val lower = trimmed.lowercase()
        if (lower.contains("javascript:") || lower.contains("data:")) return "/"

        val withoutHash = trimmed.substringBefore("#").ifEmpty { "/" }
        val pathname = withoutHash.substringBefore("?").lowercase()
        if (pathname == "/api" || LOOP_BLOCKED_PREFIXES.any { pathname == it || pathname.startsWith("$it/") }) {
            return "/"
        }
        return withoutHash
    }

    /**
     * Detects DABERHA's dedicated external-browser auth launch paths (`/auth/mobile-google` or
     * `/auth/mobile-auth`) so the APK opens Google/browser auth in the real device browser
     * (avoiding Google's WebView 403 block) and returns securely via deep link or App Link.
     */
    fun isMobileAuthExternalUrl(rawUrl: String?, primaryHost: String): Boolean {
        if (rawUrl.isNullOrBlank()) return false
        val uri = try {
            URI(rawUrl.trim())
        } catch (_: Exception) {
            return false
        }
        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme != "https") return false
        val host = uri.host?.lowercase() ?: return false
        if (!isTrustedAppHost(host, primaryHost)) return false
        val path = uri.path?.lowercase()?.trimEnd('/') ?: ""
        return path == "/auth/mobile-google" || path == "/auth/mobile-auth"
    }

    private fun decodeQueryPart(raw: String): String {
        return try {
            URLDecoder.decode(raw, "UTF-8")
        } catch (_: Exception) {
            raw
        }
    }

    /**
     * Parses an incoming Android deep-link (`daberha://auth/callback?...`) or verified HTTPS App Link
     * (`https://<primaryHost>/auth/mobile-complete?...`) into a strict typed result.
     * Returns `null` if the URI is NOT a DABERHA mobile auth callback.
     */
    fun parseMobileAuthCallback(rawUrl: String?, primaryHost: String): MobileAuthCallbackResult? {
        if (rawUrl.isNullOrBlank()) return null
        val uri = try {
            URI(rawUrl.trim())
        } catch (_: Exception) {
            return null
        }
        val scheme = uri.scheme?.lowercase() ?: return null
        val host = uri.host?.lowercase() ?: return null
        val path = uri.path?.lowercase()?.trimEnd('/') ?: ""

        val isCustomDeepLink = scheme == "daberha" && host == "auth" && path == "/callback"
        val isAppLink =
            scheme == "https" &&
                isTrustedAppHost(host, primaryHost) &&
                path == "/auth/mobile-complete"

        if (!isCustomDeepLink && !isAppLink) return null

        val params = mutableMapOf<String, String>()
        val query = uri.rawQuery ?: ""
        if (query.isNotEmpty()) {
            for (pair in query.split("&")) {
                val idx = pair.indexOf('=')
                if (idx <= 0) continue
                val key = decodeQueryPart(pair.substring(0, idx)).trim()
                val value = decodeQueryPart(pair.substring(idx + 1)).trim()
                if (key.isNotEmpty() && !params.containsKey(key)) {
                    params[key] = value
                }
            }
        }

        val safeReturnTo = sanitizeReturnTo(params["returnTo"])
        val status = params["status"]?.lowercase() ?: ""
        if (status == "cancelled" || status == "canceled") {
            return MobileAuthCallbackResult.Cancelled(safeReturnTo)
        }
        if (status == "error") {
            val rawErr = (params["error"] ?: "auth_failed").lowercase()
            val safeErr = if (SAFE_ERROR_CODE_REGEX.matches(rawErr)) rawErr else "auth_failed"
            return MobileAuthCallbackResult.Error(safeErr, safeReturnTo)
        }

        val code = params["code"]?.lowercase() ?: ""
        if (MOBILE_BRIDGE_CODE_REGEX.matches(code)) {
            return MobileAuthCallbackResult.Success(code, safeReturnTo)
        }

        return MobileAuthCallbackResult.Invalid
    }

    /**
     * Backwards-compatible helper: extracts ONLY a strict 64-character lowercase hex exchange code.
     */
    fun extractMobileAuthCallbackCode(rawUrl: String?, primaryHost: String): String? {
        return when (val parsed = parseMobileAuthCallback(rawUrl, primaryHost)) {
            is MobileAuthCallbackResult.Success -> parsed.code
            else -> null
        }
    }

    fun isSafeDownloadUrl(rawUrl: String?): Boolean {
        if (rawUrl.isNullOrBlank()) return false
        val uri = try {
            URI(rawUrl.trim())
        } catch (_: Exception) {
            return false
        }
        val scheme = uri.scheme?.lowercase()
        return scheme == "https" && !uri.host.isNullOrBlank() && uri.userInfo.isNullOrEmpty()
    }

    fun sanitizeDownloadFileName(rawName: String?, fallback: String = "daberha-download"): String {
        val cleaned = (rawName ?: "")
            .replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_")
            .replace("..", "_")
            .trim()
        return if (cleaned.isNotEmpty()) cleaned.take(120) else fallback
    }
}
