package ai.daberha.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WebViewPermissionPolicyTest {

    private val primaryHost = "daberha-ai.ai.studio"
    private val video = WebViewPermissionPolicy.RESOURCE_VIDEO_CAPTURE
    private val audio = WebViewPermissionPolicy.RESOURCE_AUDIO_CAPTURE
    private val midi = "android.webkit.resource.MIDI_SYSEX"
    private val protectedMedia = "android.webkit.resource.PROTECTED_MEDIA_ID"

    // =========================================================================
    // Camera-only backwards compatibility & regression tests (QR Login intact)
    // =========================================================================

    @Test
    fun allowsVideoCaptureForTrustedHttpsDaberhaOrigin() {
        val result = WebViewPermissionPolicy.evaluateCameraRequest(
            originUrl = "https://daberha-ai.ai.studio/",
            requestedResources = arrayOf(video),
            primaryHost = primaryHost,
            currentPageUrl = "https://daberha-ai.ai.studio/qr-scan"
        )
        assertEquals(WebViewCameraDecision.ALLOW_VIDEO_CAPTURE, result.decision)
        assertEquals(listOf(video), result.grantedResources)
    }

    @Test
    fun allowsTrustedSubdomainAndDefaultHttpsPortAndQueryParams() {
        assertTrue(WebViewPermissionPolicy.isTrustedCameraOrigin("https://www.daberha-ai.ai.studio/", primaryHost))
        assertTrue(WebViewPermissionPolicy.isTrustedCameraOrigin("https://daberha-ai.ai.studio:443/", primaryHost))

        val result = WebViewPermissionPolicy.evaluateCameraRequest(
            originUrl = "https://daberha-ai.ai.studio/",
            requestedResources = arrayOf(video),
            primaryHost = primaryHost,
            currentPageUrl = "https://daberha-ai.ai.studio/qr-scan?ref=apk test#scanner"
        )
        assertEquals(WebViewCameraDecision.ALLOW_VIDEO_CAPTURE, result.decision)
        assertEquals(listOf(video), result.grantedResources)
    }

    @Test
    fun cameraOnlyHelperGrantsOnlyVideoCaptureEvenIfOtherResourcesAreRequested() {
        val result = WebViewPermissionPolicy.evaluateCameraRequest(
            originUrl = "https://daberha-ai.ai.studio/",
            requestedResources = arrayOf(video, audio, midi),
            primaryHost = primaryHost,
            currentPageUrl = "https://daberha-ai.ai.studio/qr-scan"
        )
        assertEquals(WebViewCameraDecision.ALLOW_VIDEO_CAPTURE, result.decision)
        assertEquals(listOf(video), result.grantedResources)
    }

    @Test
    fun allowsTrustedOriginWithAuthQrScanAndUnicodePath() {
        val result = WebViewPermissionPolicy.evaluateCameraRequest(
            originUrl = "https://daberha-ai.ai.studio/",
            requestedResources = arrayOf(video),
            primaryHost = primaryHost,
            currentPageUrl = "https://daberha-ai.ai.studio/auth/qr-scan?label=مسح QR"
        )
        assertEquals(WebViewCameraDecision.ALLOW_VIDEO_CAPTURE, result.decision)
        assertEquals(listOf(video), result.grantedResources)
    }

    // =========================================================================
    // Unified Media Policy: AUDIO_CAPTURE + VIDEO_CAPTURE + Runtime Pairing
    // =========================================================================

    @Test
    fun allowsAudioCaptureForTrustedHttpsDaberhaOriginAndRequiresRecordAudio() {
        val eval = WebViewPermissionPolicy.evaluateMediaRequest(
            originUrl = "https://daberha-ai.ai.studio/",
            requestedResources = arrayOf(audio),
            primaryHost = primaryHost,
            currentPageUrl = "https://daberha-ai.ai.studio/tools/chat"
        )
        assertEquals(WebViewMediaDecision.ALLOW, eval.decision)
        assertEquals(listOf(audio), eval.allowedResources)
        assertFalse(eval.requiresCamera)
        assertTrue(eval.requiresAudio)
        assertEquals(listOf(WebViewPermissionPolicy.ANDROID_PERMISSION_RECORD_AUDIO), eval.requiredAndroidPermissions)

        // Must NOT grant WebView audio until Android RECORD_AUDIO is granted
        assertEquals(
            emptyList<String>(),
            WebViewPermissionPolicy.grantableResourcesForAndroidPermissions(
                eval,
                hasCameraPermission = true,
                hasAudioPermission = false
            )
        )
        assertEquals(
            listOf(WebViewPermissionPolicy.ANDROID_PERMISSION_RECORD_AUDIO),
            WebViewPermissionPolicy.missingAndroidPermissions(
                eval,
                hasCameraPermission = true,
                hasAudioPermission = false
            )
        )

        // Grants AUDIO_CAPTURE once Android RECORD_AUDIO is granted
        assertEquals(
            listOf(audio),
            WebViewPermissionPolicy.grantableResourcesForAndroidPermissions(
                eval,
                hasCameraPermission = false,
                hasAudioPermission = true
            )
        )
        assertTrue(
            WebViewPermissionPolicy.missingAndroidPermissions(
                eval,
                hasCameraPermission = false,
                hasAudioPermission = true
            ).isEmpty()
        )
    }

    @Test
    fun allowsVideoCaptureThroughUnifiedPolicyWithoutBreakingCamera() {
        val eval = WebViewPermissionPolicy.evaluateMediaRequest(
            originUrl = "https://daberha-ai.ai.studio/",
            requestedResources = arrayOf(video),
            primaryHost = primaryHost,
            currentPageUrl = "https://daberha-ai.ai.studio/qr-scan"
        )
        assertEquals(WebViewMediaDecision.ALLOW, eval.decision)
        assertEquals(listOf(video), eval.allowedResources)
        assertTrue(eval.requiresCamera)
        assertFalse(eval.requiresAudio)
        assertEquals(listOf(WebViewPermissionPolicy.ANDROID_PERMISSION_CAMERA), eval.requiredAndroidPermissions)
        assertEquals(
            listOf(video),
            WebViewPermissionPolicy.grantableResourcesForAndroidPermissions(
                eval,
                hasCameraPermission = true,
                hasAudioPermission = false
            )
        )
    }

    @Test
    fun allowsCombinedVideoAndAudioWhileStrippingUnsupportedResources() {
        val eval = WebViewPermissionPolicy.evaluateMediaRequest(
            originUrl = "https://daberha-ai.ai.studio/",
            requestedResources = arrayOf(video, audio, midi, protectedMedia),
            primaryHost = primaryHost,
            currentPageUrl = "https://daberha-ai.ai.studio/tools/chat"
        )
        assertEquals(WebViewMediaDecision.ALLOW, eval.decision)
        assertEquals(listOf(video, audio), eval.allowedResources)
        assertTrue(eval.requiresCamera)
        assertTrue(eval.requiresAudio)
        assertEquals(
            listOf(
                WebViewPermissionPolicy.ANDROID_PERMISSION_CAMERA,
                WebViewPermissionPolicy.ANDROID_PERMISSION_RECORD_AUDIO
            ),
            eval.requiredAndroidPermissions
        )

        // Partial Android permission grant only grants the permitted resource
        assertEquals(
            listOf(video),
            WebViewPermissionPolicy.grantableResourcesForAndroidPermissions(
                eval,
                hasCameraPermission = true,
                hasAudioPermission = false
            )
        )
        assertEquals(
            listOf(audio),
            WebViewPermissionPolicy.grantableResourcesForAndroidPermissions(
                eval,
                hasCameraPermission = false,
                hasAudioPermission = true
            )
        )
        assertEquals(
            listOf(video, audio),
            WebViewPermissionPolicy.grantableResourcesForAndroidPermissions(
                eval,
                hasCameraPermission = true,
                hasAudioPermission = true
            )
        )
    }

    @Test
    fun deniesUnsupportedOrEmptyResourcesEvenOnTrustedOrigin() {
        val unsupported = WebViewPermissionPolicy.evaluateMediaRequest(
            originUrl = "https://daberha-ai.ai.studio/",
            requestedResources = arrayOf(midi, protectedMedia),
            primaryHost = primaryHost
        )
        assertEquals(WebViewMediaDecision.DENY_UNSUPPORTED_RESOURCES, unsupported.decision)
        assertTrue(unsupported.allowedResources.isEmpty())

        val empty = WebViewPermissionPolicy.evaluateMediaRequest(
            originUrl = "https://daberha-ai.ai.studio/",
            requestedResources = emptyArray(),
            primaryHost = primaryHost
        )
        assertEquals(WebViewMediaDecision.DENY_UNSUPPORTED_RESOURCES, empty.decision)
        assertTrue(empty.allowedResources.isEmpty())
    }

    @Test
    fun strictlyDeniesExternalAndLookalikeOriginsForAudioVideoAndSpeechShim() {
        val untrustedOrigins = listOf(
            "https://evil.example/",
            "https://daberha-ai.ai.studio.evil.com/",
            "https://evil-daberha-ai.ai.studio/",
            "https://other-app.ai.studio/",
            "https://random-service.run.app/",
            "http://daberha-ai.ai.studio/",
            "https://user:pass@daberha-ai.ai.studio/",
            "https://daberha-ai.ai.studio:8443/",
            "file:///android_asset/index.html",
            "about:blank",
            "javascript:alert(1)",
            "data:text/html,<script></script>",
            ""
        )

        for (origin in untrustedOrigins) {
            assertFalse(
                "Expected untrusted origin to be rejected: $origin",
                WebViewPermissionPolicy.isTrustedMediaOrigin(origin, primaryHost)
            )
            assertFalse(
                "Expected speech shim injection to be rejected: $origin",
                WebViewPermissionPolicy.shouldInjectSpeechShim(origin, primaryHost)
            )

            val audioResult = WebViewPermissionPolicy.evaluateMediaRequest(
                originUrl = origin,
                requestedResources = arrayOf(audio),
                primaryHost = primaryHost
            )
            assertEquals(
                "Expected DENY_UNTRUSTED_ORIGIN for audio on $origin",
                WebViewMediaDecision.DENY_UNTRUSTED_ORIGIN,
                audioResult.decision
            )
            assertTrue(audioResult.allowedResources.isEmpty())

            val videoResult = WebViewPermissionPolicy.evaluateMediaRequest(
                originUrl = origin,
                requestedResources = arrayOf(video),
                primaryHost = primaryHost
            )
            assertEquals(
                "Expected DENY_UNTRUSTED_ORIGIN for video on $origin",
                WebViewMediaDecision.DENY_UNTRUSTED_ORIGIN,
                videoResult.decision
            )
            assertTrue(videoResult.allowedResources.isEmpty())
        }
    }

    @Test
    fun deniesAudioAndVideoIfTopLevelCurrentPageUrlIsUntrusted() {
        val audioResult = WebViewPermissionPolicy.evaluateMediaRequest(
            originUrl = "https://daberha-ai.ai.studio/",
            requestedResources = arrayOf(audio),
            primaryHost = primaryHost,
            currentPageUrl = "https://evil.example/embed"
        )
        assertEquals(WebViewMediaDecision.DENY_UNTRUSTED_ORIGIN, audioResult.decision)
        assertTrue(audioResult.allowedResources.isEmpty())

        val cameraResult = WebViewPermissionPolicy.evaluateCameraRequest(
            originUrl = "https://daberha-ai.ai.studio/",
            requestedResources = arrayOf(video),
            primaryHost = primaryHost,
            currentPageUrl = "https://evil.example/embed"
        )
        assertEquals(WebViewCameraDecision.DENY_UNTRUSTED_ORIGIN, cameraResult.decision)
        assertTrue(cameraResult.grantedResources.isEmpty())
    }

    // =========================================================================
    // Speech Recognition Bridge Policy & Error Mapping Tests
    // =========================================================================

    @Test
    fun injectsSpeechShimOnlyOnTrustedDaberhaHttpsPages() {
        assertTrue(WebViewPermissionPolicy.shouldInjectSpeechShim("https://daberha-ai.ai.studio/", primaryHost))
        assertTrue(WebViewPermissionPolicy.shouldInjectSpeechShim("https://daberha-ai.ai.studio/tools/chat?mode=smart", primaryHost))
        assertTrue(WebViewPermissionPolicy.shouldInjectSpeechShim("https://www.daberha-ai.ai.studio/super-platform", primaryHost))
        assertFalse(WebViewPermissionPolicy.shouldInjectSpeechShim("http://daberha-ai.ai.studio/tools/chat", primaryHost))
        assertFalse(WebViewPermissionPolicy.shouldInjectSpeechShim("https://google.com/", primaryHost))
        assertFalse(WebViewPermissionPolicy.shouldInjectSpeechShim(null, primaryHost))
    }

    @Test
    fun normalizesSpeechLanguageTagsSafely() {
        assertEquals("ar-SA", WebViewPermissionPolicy.normalizeSpeechLanguage("ar"))
        assertEquals("ar-SA", WebViewPermissionPolicy.normalizeSpeechLanguage("ar-SA"))
        assertEquals("ar-IQ", WebViewPermissionPolicy.normalizeSpeechLanguage("ar_iq"))
        assertEquals("en-US", WebViewPermissionPolicy.normalizeSpeechLanguage("en-us"))
        assertEquals("ar-SA", WebViewPermissionPolicy.normalizeSpeechLanguage(""))
        assertEquals("ar-SA", WebViewPermissionPolicy.normalizeSpeechLanguage(null))
        assertEquals("ar-SA", WebViewPermissionPolicy.normalizeSpeechLanguage("ar-SA'; alert(1);//"))
    }

    @Test
    fun mapsAndroidSpeechRecognizerErrorsToStandardWebSpeechErrors() {
        assertEquals("network", WebViewPermissionPolicy.mapSpeechRecognizerErrorToWebSpeechError(1))
        assertEquals("network", WebViewPermissionPolicy.mapSpeechRecognizerErrorToWebSpeechError(2))
        assertEquals("audio-capture", WebViewPermissionPolicy.mapSpeechRecognizerErrorToWebSpeechError(3))
        assertEquals("service-not-allowed", WebViewPermissionPolicy.mapSpeechRecognizerErrorToWebSpeechError(4))
        assertEquals("aborted", WebViewPermissionPolicy.mapSpeechRecognizerErrorToWebSpeechError(5))
        assertEquals("no-speech", WebViewPermissionPolicy.mapSpeechRecognizerErrorToWebSpeechError(6))
        assertEquals("no-speech", WebViewPermissionPolicy.mapSpeechRecognizerErrorToWebSpeechError(7))
        assertEquals("not-allowed", WebViewPermissionPolicy.mapSpeechRecognizerErrorToWebSpeechError(9))
        assertEquals("language-not-supported", WebViewPermissionPolicy.mapSpeechRecognizerErrorToWebSpeechError(12))
    }

    // =========================================================================
    // Unified Lifecycle Tests: Approval, Denial, Permanent Denial & Isolation
    // =========================================================================

    @Test
    fun classifiesCameraAudioAndCombinedLanesStrictlyWithoutCrossGrant() {
        val cameraEval = WebViewPermissionPolicy.evaluateMediaRequest(
            originUrl = "https://daberha-ai.ai.studio/",
            requestedResources = arrayOf(video),
            primaryHost = primaryHost,
            currentPageUrl = "https://daberha-ai.ai.studio/qr-scan"
        )
        val audioEval = WebViewPermissionPolicy.evaluateMediaRequest(
            originUrl = "https://daberha-ai.ai.studio/",
            requestedResources = arrayOf(audio),
            primaryHost = primaryHost,
            currentPageUrl = "https://daberha-ai.ai.studio/tools/chat"
        )
        val combinedEval = WebViewPermissionPolicy.evaluateMediaRequest(
            originUrl = "https://daberha-ai.ai.studio/",
            requestedResources = arrayOf(video, audio),
            primaryHost = primaryHost,
            currentPageUrl = "https://daberha-ai.ai.studio/tools/chat"
        )
        val untrustedEval = WebViewPermissionPolicy.evaluateMediaRequest(
            originUrl = "https://evil.example/",
            requestedResources = arrayOf(audio),
            primaryHost = primaryHost
        )

        assertEquals(MediaRequestLane.CAMERA_ONLY, WebViewPermissionPolicy.classifyMediaRequestLane(cameraEval))
        assertEquals(MediaRequestLane.AUDIO_ONLY, WebViewPermissionPolicy.classifyMediaRequestLane(audioEval))
        assertEquals(
            MediaRequestLane.COMBINED_CAMERA_AND_AUDIO,
            WebViewPermissionPolicy.classifyMediaRequestLane(combinedEval)
        )
        assertEquals(MediaRequestLane.DENIED, WebViewPermissionPolicy.classifyMediaRequestLane(untrustedEval))

        // Granting RECORD_AUDIO NEVER auto-grants CAMERA
        assertTrue(
            WebViewPermissionPolicy.grantableResourcesForAndroidPermissions(
                cameraEval,
                hasCameraPermission = false,
                hasAudioPermission = true
            ).isEmpty()
        )
        // Granting CAMERA NEVER auto-grants RECORD_AUDIO
        assertTrue(
            WebViewPermissionPolicy.grantableResourcesForAndroidPermissions(
                audioEval,
                hasCameraPermission = true,
                hasAudioPermission = false
            ).isEmpty()
        )
    }

    @Test
    fun evaluatesApprovalTemporaryDenialPermanentDenialAndInterruptedConsistently() {
        // 1. User approves Android runtime dialog
        assertEquals(
            RuntimePermissionOutcome.GRANTED,
            WebViewPermissionPolicy.evaluateRuntimePermissionOutcome(
                isPermissionGrantedNow = true,
                explicitlyDeniedInCallback = false,
                promptedOnce = true,
                shouldShowRationale = false
            )
        )

        // 2. User taps Deny (first time; Android can still show rationale)
        assertEquals(
            RuntimePermissionOutcome.DENIED_TEMPORARILY,
            WebViewPermissionPolicy.evaluateRuntimePermissionOutcome(
                isPermissionGrantedNow = false,
                explicitlyDeniedInCallback = true,
                promptedOnce = true,
                shouldShowRationale = true
            )
        )

        // 3. User permanently denies ("Don't ask again" / denied twice; rationale is false)
        assertEquals(
            RuntimePermissionOutcome.DENIED_PERMANENTLY,
            WebViewPermissionPolicy.evaluateRuntimePermissionOutcome(
                isPermissionGrantedNow = false,
                explicitlyDeniedInCallback = true,
                promptedOnce = true,
                shouldShowRationale = false
            )
        )

        // 4. Dialog canceled/interrupted with empty grantResults
        assertEquals(
            RuntimePermissionOutcome.INTERRUPTED,
            WebViewPermissionPolicy.evaluateRuntimePermissionOutcome(
                isPermissionGrantedNow = false,
                explicitlyDeniedInCallback = false,
                promptedOnce = true,
                shouldShowRationale = false
            )
        )
    }
}
