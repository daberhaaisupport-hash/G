package ai.daberha.android

import java.net.URI

enum class WebViewCameraDecision {
    ALLOW_VIDEO_CAPTURE,
    DENY_UNTRUSTED_ORIGIN,
    DENY_UNSUPPORTED_RESOURCES
}

data class WebViewPermissionEvaluation(
    val decision: WebViewCameraDecision,
    val grantedResources: List<String>
)

enum class WebViewMediaDecision {
    ALLOW,
    DENY_UNTRUSTED_ORIGIN,
    DENY_UNSUPPORTED_RESOURCES
}

data class WebViewMediaPermissionEvaluation(
    val decision: WebViewMediaDecision,
    val allowedResources: List<String>,
    val requiresCamera: Boolean,
    val requiresAudio: Boolean,
    val requiredAndroidPermissions: List<String>
)

/**
 * Pure Kotlin security policy for Android WebView WebRTC / getUserMedia (Camera & Microphone)
 * and trusted-origin Web Speech API access.
 *
 * Security guarantees:
 * - Permits ONLY `RESOURCE_VIDEO_CAPTURE` ("android.webkit.resource.VIDEO_CAPTURE") and
 *   `RESOURCE_AUDIO_CAPTURE` ("android.webkit.resource.AUDIO_CAPTURE").
 * - Permits camera/microphone access ONLY for the trusted DABERHA AI HTTPS origin (`primaryHost`
 *   or explicit subdomain of `primaryHost`), on default HTTPS port (443), with no embedded
 *   credentials.
 * - Strictly denies all external domains, cleartext `http://`, `file://`, `data:`, `javascript:`,
 *   `about:blank`, MIDI, protected media, and unknown resources.
 * - Requires matching Android Runtime permissions (`CAMERA` and/or `RECORD_AUDIO`) before granting
 *   WebView capture resources.
 */
object WebViewPermissionPolicy {

    const val RESOURCE_VIDEO_CAPTURE = "android.webkit.resource.VIDEO_CAPTURE"
    const val RESOURCE_AUDIO_CAPTURE = "android.webkit.resource.AUDIO_CAPTURE"

    const val ANDROID_PERMISSION_CAMERA = "android.permission.CAMERA"
    const val ANDROID_PERMISSION_RECORD_AUDIO = "android.permission.RECORD_AUDIO"

    private val SAFE_BCP47_REGEX = Regex("^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8}){0,2}$")

    fun isTrustedMediaOrigin(originUrl: String?, primaryHost: String): Boolean {
        if (originUrl.isNullOrBlank() || primaryHost.isBlank()) return false
        val normalizedPrimary = primaryHost.trim().lowercase().trimEnd('.')
        if (
            normalizedPrimary.isEmpty() ||
            normalizedPrimary.contains("/") ||
            normalizedPrimary.contains(":") ||
            normalizedPrimary.contains(" ")
        ) {
            return false
        }

        val uri = try {
            URI(originUrl.trim())
        } catch (_: Exception) {
            return false
        }

        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme != "https") return false
        if (!uri.userInfo.isNullOrEmpty()) return false
        if (uri.port != -1 && uri.port != 443) return false

        val host = uri.host?.lowercase()?.trimEnd('.')?.takeIf { it.isNotBlank() } ?: return false
        return host == normalizedPrimary || host.endsWith(".$normalizedPrimary")
    }

    /**
     * Backwards-compatible alias for trusted DABERHA AI HTTPS origin checks.
     */
    fun isTrustedCameraOrigin(originUrl: String?, primaryHost: String): Boolean {
        return isTrustedMediaOrigin(originUrl, primaryHost)
    }

    fun shouldInjectSpeechShim(pageUrl: String?, primaryHost: String): Boolean {
        if (pageUrl.isNullOrBlank()) return false
        val pageOrigin = extractOriginCandidate(pageUrl)
        return isTrustedMediaOrigin(pageOrigin, primaryHost)
    }

    private fun extractOriginCandidate(rawUrl: String): String {
        val trimmed = rawUrl.trim()
        val schemeEnd = trimmed.indexOf("://")
        if (schemeEnd <= 0) return trimmed
        val afterScheme = schemeEnd + 3
        var authorityEnd = trimmed.length
        for (i in afterScheme until trimmed.length) {
            val ch = trimmed[i]
            if (ch == '/' || ch == '?' || ch == '#') {
                authorityEnd = i
                break
            }
        }
        return trimmed.substring(0, authorityEnd)
    }

    /**
     * Evaluates a WebView `PermissionRequest` supporting `RESOURCE_VIDEO_CAPTURE`,
     * `RESOURCE_AUDIO_CAPTURE`, or both, strictly gated to the trusted DABERHA AI HTTPS origin.
     */
    fun evaluateMediaRequest(
        originUrl: String?,
        requestedResources: Array<String>?,
        primaryHost: String,
        currentPageUrl: String? = null
    ): WebViewMediaPermissionEvaluation {
        if (!isTrustedMediaOrigin(originUrl, primaryHost)) {
            return WebViewMediaPermissionEvaluation(
                decision = WebViewMediaDecision.DENY_UNTRUSTED_ORIGIN,
                allowedResources = emptyList(),
                requiresCamera = false,
                requiresAudio = false,
                requiredAndroidPermissions = emptyList()
            )
        }

        if (!currentPageUrl.isNullOrBlank()) {
            val pageOrigin = extractOriginCandidate(currentPageUrl)
            if (!isTrustedMediaOrigin(pageOrigin, primaryHost)) {
                return WebViewMediaPermissionEvaluation(
                    decision = WebViewMediaDecision.DENY_UNTRUSTED_ORIGIN,
                    allowedResources = emptyList(),
                    requiresCamera = false,
                    requiresAudio = false,
                    requiredAndroidPermissions = emptyList()
                )
            }
        }

        val hasVideo = requestedResources?.any { it == RESOURCE_VIDEO_CAPTURE } == true
        val hasAudio = requestedResources?.any { it == RESOURCE_AUDIO_CAPTURE } == true

        if (!hasVideo && !hasAudio) {
            return WebViewMediaPermissionEvaluation(
                decision = WebViewMediaDecision.DENY_UNSUPPORTED_RESOURCES,
                allowedResources = emptyList(),
                requiresCamera = false,
                requiresAudio = false,
                requiredAndroidPermissions = emptyList()
            )
        }

        val allowed = mutableListOf<String>()
        val androidPerms = mutableListOf<String>()
        if (hasVideo) {
            allowed.add(RESOURCE_VIDEO_CAPTURE)
            androidPerms.add(ANDROID_PERMISSION_CAMERA)
        }
        if (hasAudio) {
            allowed.add(RESOURCE_AUDIO_CAPTURE)
            androidPerms.add(ANDROID_PERMISSION_RECORD_AUDIO)
        }

        return WebViewMediaPermissionEvaluation(
            decision = WebViewMediaDecision.ALLOW,
            allowedResources = allowed,
            requiresCamera = hasVideo,
            requiresAudio = hasAudio,
            requiredAndroidPermissions = androidPerms
        )
    }

    /**
     * Computes which WebView resources may actually be granted given the live Android Runtime
     * permission state. Guarantees Android permission and WebView grant are strictly paired.
     */
    fun grantableResourcesForAndroidPermissions(
        evaluation: WebViewMediaPermissionEvaluation,
        hasCameraPermission: Boolean,
        hasAudioPermission: Boolean
    ): List<String> {
        if (evaluation.decision != WebViewMediaDecision.ALLOW) return emptyList()
        val grantable = mutableListOf<String>()
        if (evaluation.requiresCamera && hasCameraPermission) {
            grantable.add(RESOURCE_VIDEO_CAPTURE)
        }
        if (evaluation.requiresAudio && hasAudioPermission) {
            grantable.add(RESOURCE_AUDIO_CAPTURE)
        }
        return grantable
    }

    /**
     * Returns only the Android Runtime permissions that are still missing for an evaluated request.
     */
    fun missingAndroidPermissions(
        evaluation: WebViewMediaPermissionEvaluation,
        hasCameraPermission: Boolean,
        hasAudioPermission: Boolean
    ): List<String> {
        if (evaluation.decision != WebViewMediaDecision.ALLOW) return emptyList()
        val missing = mutableListOf<String>()
        if (evaluation.requiresCamera && !hasCameraPermission) {
            missing.add(ANDROID_PERMISSION_CAMERA)
        }
        if (evaluation.requiresAudio && !hasAudioPermission) {
            missing.add(ANDROID_PERMISSION_RECORD_AUDIO)
        }
        return missing
    }

    /**
     * Backwards-compatible camera-only evaluation helper (preserved for existing camera tests).
     */
    fun evaluateCameraRequest(
        originUrl: String?,
        requestedResources: Array<String>?,
        primaryHost: String,
        currentPageUrl: String? = null
    ): WebViewPermissionEvaluation {
        if (!isTrustedCameraOrigin(originUrl, primaryHost)) {
            return WebViewPermissionEvaluation(
                decision = WebViewCameraDecision.DENY_UNTRUSTED_ORIGIN,
                grantedResources = emptyList()
            )
        }

        if (!currentPageUrl.isNullOrBlank()) {
            val pageOrigin = extractOriginCandidate(currentPageUrl)
            if (!isTrustedCameraOrigin(pageOrigin, primaryHost)) {
                return WebViewPermissionEvaluation(
                    decision = WebViewCameraDecision.DENY_UNTRUSTED_ORIGIN,
                    grantedResources = emptyList()
                )
            }
        }

        val hasVideoCapture = requestedResources?.any { it == RESOURCE_VIDEO_CAPTURE } == true
        if (!hasVideoCapture) {
            return WebViewPermissionEvaluation(
                decision = WebViewCameraDecision.DENY_UNSUPPORTED_RESOURCES,
                grantedResources = emptyList()
            )
        }

        return WebViewPermissionEvaluation(
            decision = WebViewCameraDecision.ALLOW_VIDEO_CAPTURE,
            grantedResources = listOf(RESOURCE_VIDEO_CAPTURE)
        )
    }

    /**
     * Sanitizes a requested BCP-47 speech recognition language tag (e.g. "ar-SA", "ar-IQ", "en-US").
     * Falls back safely to "ar-SA" for empty or invalid values.
     */
    fun normalizeSpeechLanguage(rawLang: String?): String {
        val trimmed = rawLang?.trim()?.replace('_', '-') ?: ""
        if (trimmed.isEmpty() || !SAFE_BCP47_REGEX.matches(trimmed)) {
            return "ar-SA"
        }
        val parts = trimmed.split('-')
        val normalized = buildString {
            append(parts[0].lowercase())
            for (i in 1 until parts.size) {
                append('-')
                val part = parts[i]
                append(if (part.length == 2) part.uppercase() else part)
            }
        }
        return if (normalized == "ar") "ar-SA" else normalized
    }

    /**
     * Maps Android `SpeechRecognizer.ERROR_*` integer codes to standard W3C Web Speech API
     * `SpeechRecognitionErrorCode` strings.
     */
    fun mapSpeechRecognizerErrorToWebSpeechError(androidErrorCode: Int): String {
        return when (androidErrorCode) {
            1, 2 -> "network"                 // ERROR_NETWORK_TIMEOUT, ERROR_NETWORK
            3 -> "audio-capture"              // ERROR_AUDIO
            4 -> "service-not-allowed"        // ERROR_SERVER
            5 -> "aborted"                    // ERROR_CLIENT
            6, 7 -> "no-speech"               // ERROR_SPEECH_TIMEOUT, ERROR_NO_MATCH
            8 -> "aborted"                    // ERROR_RECOGNIZER_BUSY
            9 -> "not-allowed"                // ERROR_INSUFFICIENT_PERMISSIONS
            10 -> "aborted"                   // ERROR_TOO_MANY_REQUESTS
            11 -> "network"                   // ERROR_SERVER_DISCONNECTED
            12, 13 -> "language-not-supported"// ERROR_LANGUAGE_NOT_SUPPORTED, ERROR_LANGUAGE_UNAVAILABLE
            14 -> "service-not-allowed"       // ERROR_CANNOT_CHECK_SUPPORT
            else -> "audio-capture"
        }
    }

    /**
     * Classifies an evaluated WebView media request into a strictly isolated permission lane so
     * CAMERA and RECORD_AUDIO never leak into or auto-grant each other.
     */
    fun classifyMediaRequestLane(evaluation: WebViewMediaPermissionEvaluation): MediaRequestLane {
        if (evaluation.decision != WebViewMediaDecision.ALLOW) return MediaRequestLane.DENIED
        return when {
            evaluation.requiresCamera && evaluation.requiresAudio -> MediaRequestLane.COMBINED_CAMERA_AND_AUDIO
            evaluation.requiresCamera -> MediaRequestLane.CAMERA_ONLY
            evaluation.requiresAudio -> MediaRequestLane.AUDIO_ONLY
            else -> MediaRequestLane.DENIED
        }
    }

    /**
     * Unified runtime permission outcome classifier shared identically by both CAMERA and
     * RECORD_AUDIO lifecycles:
     * - GRANTED: permission is granted live -> proceed with WebView grant / speech recognition.
     * - DENIED_PERMANENTLY: explicitly denied after prompt and Android will not show rationale ->
     *   show App Settings dialog.
     * - DENIED_TEMPORARILY: explicitly denied while Android can still prompt again -> show clear
     *   Arabic denial message without granting.
     * - INTERRUPTED: system canceled prompt with empty grantResults -> deny silently without
     *   spurious settings dialog.
     */
    fun evaluateRuntimePermissionOutcome(
        isPermissionGrantedNow: Boolean,
        explicitlyDeniedInCallback: Boolean,
        promptedOnce: Boolean,
        shouldShowRationale: Boolean
    ): RuntimePermissionOutcome {
        if (isPermissionGrantedNow) {
            return RuntimePermissionOutcome.GRANTED
        }
        if (!explicitlyDeniedInCallback) {
            return RuntimePermissionOutcome.INTERRUPTED
        }
        return if (promptedOnce && !shouldShowRationale) {
            RuntimePermissionOutcome.DENIED_PERMANENTLY
        } else {
            RuntimePermissionOutcome.DENIED_TEMPORARILY
        }
    }
}

enum class MediaRequestLane {
    CAMERA_ONLY,
    AUDIO_ONLY,
    COMBINED_CAMERA_AND_AUDIO,
    DENIED
}

enum class RuntimePermissionOutcome {
    GRANTED,
    DENIED_TEMPORARILY,
    DENIED_PERMANENTLY,
    INTERRUPTED
}
