package ai.daberha.android

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast

/**
 * DABERHA AI ANDROID — Production Kotlin WebView Container (v1.0.4)
 *
 * Crash-hardened & zero-white-screen architecture (100% API 26-35 bytecode-safe):
 * - Zero API 30+/33+ class types referenced in MainActivity fields or signatures.
 * - setContentView() always executes BEFORE configuring system bars or window insets.
 * - Full browser-to-app authentication callback handling (`daberha://auth/callback`, Android
 *   `intent://`, and verified HTTPS App Link `/auth/mobile-complete`) for Success, Cancelled,
 *   Error, and Invalid callback states with safe `returnTo` restoration.
 * - Zero-white-screen guarantees: handles HTTP errors, 14s load watchdog, blank-DOM recovery,
 *   WebView renderer crashes (`onRenderProcessGone`), and Back-from-Chrome recovery.
 * - Preserves persistent cookies (flushed on finish/pause/stop), sessions, uploads, downloads,
 *   fullscreen media, SSE streaming, and strict SSL verification (`handler.cancel()`).
 */
class MainActivity : Activity() {

    private lateinit var rootContainer: FrameLayout
    private lateinit var contentContainer: LinearLayout
    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar
    private lateinit var splashLoadingOverlay: View
    private lateinit var loadingSubtitleView: TextView
    private lateinit var errorOverlay: View
    private lateinit var errorTitleView: TextView
    private lateinit var errorMessageView: TextView
    private lateinit var retryButton: Button
    private lateinit var updateBanner: View
    private lateinit var applyUpdateButton: Button
    private lateinit var dismissUpdateButton: Button
    private lateinit var fullscreenContainer: FrameLayout

    private lateinit var updateMonitor: AppUpdateMonitor
    private var primaryHost: String = "daberha-ai.ai.studio"

    private val mainHandler = Handler(Looper.getMainLooper())
    private var loadWatchdogRunnable: Runnable? = null
    private var blankPageCheckRunnable: Runnable? = null

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCameraPermissionRequest: PermissionRequest? = null
    private var isAwaitingCameraPermissionDialog = false
    private var cameraPermissionPromptedOnce = false
    private var pendingAudioPermissionRequest: PermissionRequest? = null
    private var isAwaitingAudioPermissionDialog = false
    private var audioPermissionPromptedOnce = false
    private var pendingCombinedMediaPermissionRequest: PermissionRequest? = null
    private var isAwaitingCombinedMediaPermissionDialog = false
    private var mediaSettingsDialog: AlertDialog? = null
    private lateinit var webSpeechBridge: WebSpeechBridge
    private var customFullscreenView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var initialPageReady = false
    private var lastBackgroundedAtMs: Long = 0L
    private var lastHandledSuccessCode: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        primaryHost = UrlSecurityPolicy.extractHost(BuildConfig.PRIMARY_URL) ?: "daberha-ai.ai.studio"
        updateMonitor = AppUpdateMonitor(BuildConfig.PRIMARY_URL)
        webSpeechBridge = createWebSpeechBridge()

        // CRITICAL: Always inflate content view BEFORE touching window.insetsController or DecorView
        setContentView(R.layout.activity_main)
        bindViews()
        configureSystemBarsAfterContentView()
        applyWindowInsetsForKeyboard()
        configureWebView()
        configureInteractions()

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
            initialPageReady = true
            splashLoadingOverlay.visibility = View.GONE
            if (!handleIncomingAuthIntent(intent)) {
                val restoredUrl = webView.url
                if (restoredUrl.isNullOrBlank() || restoredUrl == "about:blank") {
                    loadPrimarySite()
                }
            }
        } else if (!handleIncomingAuthIntent(intent)) {
            loadPrimarySite()
        }

        // Record baseline live deployment signature on launch
        updateMonitor.checkForLiveUpdate(force = true) {
            runOnUiThread { showUpdateAvailableBanner() }
        }
    }

    @Suppress("DEPRECATION")
    private fun configureSystemBarsAfterContentView() {
        val bg = Color.parseColor("#06070B")
        try {
            window.statusBarColor = bg
            window.navigationBarColor = bg
        } catch (_: Throwable) {
            // Safe fallback to XML theme window colors
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Api30WindowHelper.configureSystemBars(window)
        }
    }

    private fun bindViews() {
        rootContainer = findViewById(R.id.root_container)
        contentContainer = findViewById(R.id.content_container)
        webView = findViewById(R.id.webview)
        progressBar = findViewById(R.id.top_progress_bar)
        splashLoadingOverlay = findViewById(R.id.loading_overlay)
        loadingSubtitleView = findViewById(R.id.loading_subtitle)
        errorOverlay = findViewById(R.id.error_overlay)
        errorTitleView = findViewById(R.id.error_title)
        errorMessageView = findViewById(R.id.error_message)
        retryButton = findViewById(R.id.retry_button)
        updateBanner = findViewById(R.id.update_banner)
        applyUpdateButton = findViewById(R.id.apply_update_button)
        dismissUpdateButton = findViewById(R.id.dismiss_update_button)
        fullscreenContainer = findViewById(R.id.fullscreen_container)
    }

    private fun applyWindowInsetsForKeyboard() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Api30WindowHelper.applyKeyboardAndSystemBarInsets(rootContainer, contentContainer)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        webView.setBackgroundColor(Color.parseColor("#06070B"))
        webView.isVerticalScrollBarEnabled = false
        webView.isHorizontalScrollBarEnabled = false

        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        @Suppress("DEPRECATION")
        settings.databaseEnabled = true
        // LOAD_DEFAULT respects HTTP cache headers + Service Worker auto-update so
        // fresh website deploys arrive automatically without losing sessions.
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.mediaPlaybackRequiresUserGesture = false
        settings.javaScriptCanOpenWindowsAutomatically = false
        settings.setSupportMultipleWindows(false)
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.setSupportZoom(false)
        settings.builtInZoomControls = false
        settings.displayZoomControls = false

        // Hardened WebView security settings
        settings.allowFileAccess = false
        settings.allowContentAccess = true // Needed for Android system file picker URIs
        @Suppress("DEPRECATION")
        settings.allowFileAccessFromFileURLs = false
        @Suppress("DEPRECATION")
        settings.allowUniversalAccessFromFileURLs = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.safeBrowsingEnabled = true
        }
        // Preserve website's own themes (Dark / Light / GTA VI) without Android forced darkening
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Api33WebViewHelper.disableAlgorithmicDarkening(settings)
        }

        // Use clean modern Chrome mobile UA with non-identifying DABERHA APK marker so web app
        // knows to route Google OAuth through the external browser + deep-link exchange safely.
        val defaultUa = settings.userAgentString
        if (!defaultUa.isNullOrBlank()) {
            val cleanedUa = defaultUa.replace("; wv)", ")").replace(" wv)", ")")
            settings.userAgentString = if (cleanedUa.contains("DaberhaAndroidApp/")) {
                cleanedUa
            } else {
                "$cleanedUa DaberhaAndroidApp/${BuildConfig.VERSION_NAME}"
            }
        }

        // Persist cookies (including session & security cookies) across app restarts
        try {
            val cookieManager = CookieManager.getInstance()
            cookieManager.setAcceptCookie(true)
            cookieManager.setAcceptThirdPartyCookies(webView, true)
            cookieManager.flush()
        } catch (_: Throwable) {
            // Keep app running even if device WebView cookie store is initializing
        }

        // Attach ONLY the strictly origin-gated native speech bridge for trusted DABERHA AI HTTPS pages
        webView.addJavascriptInterface(webSpeechBridge, WebSpeechBridge.JS_BRIDGE_NAME)

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val url = request.url?.toString()
                // Intercept incoming auth callback URIs if navigated inside WebView directly
                val callbackResult = UrlSecurityPolicy.parseMobileAuthCallback(url, primaryHost)
                if (callbackResult != null && url?.startsWith("daberha://", ignoreCase = true) == true) {
                    applyParsedMobileAuthCallback(callbackResult)
                    return true
                }
                if (UrlSecurityPolicy.isMobileAuthExternalUrl(url, primaryHost)) {
                    val launchUri = if (request.url.getQueryParameter("pkg").isNullOrBlank()) {
                        request.url.buildUpon()
                            .appendQueryParameter("pkg", BuildConfig.APPLICATION_ID)
                            .build()
                    } else {
                        request.url
                    }
                    openExternalUriSafely(launchUri)
                    return true
                }
                return when (UrlSecurityPolicy.evaluateNavigation(url, primaryHost)) {
                    NavigationDecision.LOAD_IN_APP -> false
                    NavigationDecision.OPEN_EXTERNAL_BROWSER -> {
                        openExternalUriSafely(request.url)
                        true
                    }
                    NavigationDecision.BLOCK -> true
                }
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                if (!isAwaitingAnyPermissionDialog()) {
                    clearAllPendingPermissionRequests(denyExisting = true)
                    webSpeechBridge.onPageNavigating()
                }
                progressBar.visibility = View.VISIBLE
                progressBar.progress = 15
                if (url?.contains("/auth/mobile-complete", ignoreCase = true) == true) {
                    showLoadingOverlay(getString(R.string.completing_auth_subtitle))
                }
                scheduleLoadWatchdog()
            }

            override fun onPageFinished(view: WebView, url: String?) {
                super.onPageFinished(view, url)
                cancelLoadWatchdog()
                progressBar.visibility = View.GONE

                // Never allow WebView to settle on about:blank (prevents blank white screen)
                if (url.isNullOrBlank() || url == "about:blank") {
                    loadPrimarySite()
                    return
                }

                initialPageReady = true
                splashLoadingOverlay.visibility = View.GONE
                webSpeechBridge.injectShimIfTrusted(view, url)
                flushCookiesSafely()
                scheduleBlankPageCheck(view)
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                super.onReceivedError(view, request, error)
                if (request.isForMainFrame) {
                    cancelLoadWatchdog()
                    cancelBlankPageCheck()
                    val offline = !isNetworkAvailable()
                    showErrorOverlay(
                        title = if (offline) getString(R.string.offline_title) else getString(R.string.load_error_title),
                        message = if (offline) getString(R.string.offline_message) else getString(R.string.load_error_message)
                    )
                }
            }

            override fun onReceivedHttpError(
                view: WebView,
                request: WebResourceRequest,
                errorResponse: WebResourceResponse
            ) {
                super.onReceivedHttpError(view, request, errorResponse)
                if (request.isForMainFrame && errorResponse.statusCode >= 500) {
                    cancelLoadWatchdog()
                    cancelBlankPageCheck()
                    showErrorOverlay(
                        title = getString(R.string.load_error_title),
                        message = getString(R.string.load_error_message)
                    )
                }
            }

            // CRITICAL SECURITY RULE: NEVER bypass or ignore SSL certificate errors!
            override fun onReceivedSslError(
                view: WebView,
                handler: SslErrorHandler,
                error: SslError
            ) {
                cancelLoadWatchdog()
                cancelBlankPageCheck()
                handler.cancel()
                showErrorOverlay(
                    title = getString(R.string.ssl_error_title),
                    message = getString(R.string.ssl_error_message)
                )
            }

            // Android 8+ (API 26+) WebView renderer crash / OS low-memory OOM recovery (eliminates blank white screen after switching back from Chrome!)
            override fun onRenderProcessGone(
                view: WebView?,
                detail: RenderProcessGoneDetail?
            ): Boolean {
                cancelLoadWatchdog()
                cancelBlankPageCheck()
                recoverFromCrashedWebView()
                return true
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                super.onProgressChanged(view, newProgress)
                if (newProgress in 1..99) {
                    progressBar.visibility = View.VISIBLE
                    progressBar.progress = newProgress
                } else {
                    progressBar.visibility = View.GONE
                }
                val currentUrl = view?.url ?: ""
                val isAuthCallbackPage = currentUrl.contains("/auth/mobile-complete", ignoreCase = true)
                if (newProgress >= 40 && view != null && !currentUrl.isBlank() && currentUrl != "about:blank") {
                    webSpeechBridge.injectShimIfTrusted(view, currentUrl)
                }
                if (
                    newProgress >= 90 &&
                    !initialPageReady &&
                    !isAuthCallbackPage &&
                    currentUrl.isNotBlank() &&
                    currentUrl != "about:blank"
                ) {
                    initialPageReady = true
                    splashLoadingOverlay.visibility = View.GONE
                }
            }

            @Suppress("DEPRECATION")
            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback
                return try {
                    val intent = fileChooserParams.createIntent().apply {
                        if (fileChooserParams.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                        }
                    }
                    startActivityForResult(intent, REQ_FILE_CHOOSER)
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    Toast.makeText(
                        this@MainActivity,
                        getString(R.string.file_picker_error),
                        Toast.LENGTH_SHORT
                    ).show()
                    false
                }
            }

            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                if (view == null) return
                if (customFullscreenView != null) {
                    callback?.onCustomViewHidden()
                    return
                }
                customFullscreenView = view
                customViewCallback = callback
                fullscreenContainer.addView(
                    view,
                    FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                )
                fullscreenContainer.visibility = View.VISIBLE
                contentContainer.visibility = View.GONE
            }

            override fun onHideCustomView() {
                exitFullscreenView()
            }

            override fun getDefaultVideoPoster(): Bitmap {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                runOnUiThread {
                    handleWebViewPermissionRequest(request)
                }
            }

            override fun onPermissionRequestCanceled(request: PermissionRequest?) {
                runOnUiThread {
                    handleWebViewPermissionRequestCanceled(request)
                }
            }
        }

        // Secure file downloads (PDF, Word, Excel, images, exports)
        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            if (!UrlSecurityPolicy.isSafeDownloadUrl(url)) {
                Toast.makeText(this, getString(R.string.download_blocked), Toast.LENGTH_SHORT).show()
                return@setDownloadListener
            }
            try {
                val guessedName = URLUtil.guessFileName(url, contentDisposition, mimeType)
                val safeName = UrlSecurityPolicy.sanitizeDownloadFileName(guessedName)
                val dmRequest = DownloadManager.Request(Uri.parse(url)).apply {
                    setMimeType(mimeType)
                    addRequestHeader("User-Agent", userAgent)
                    val cookies = CookieManager.getInstance().getCookie(url)
                    if (!cookies.isNullOrEmpty()) {
                        addRequestHeader("Cookie", cookies)
                    }
                    setTitle(safeName)
                    setDescription(getString(R.string.downloading_file))
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName)
                }
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(dmRequest)
                Toast.makeText(this, getString(R.string.download_started), Toast.LENGTH_SHORT).show()
            } catch (_: Exception) {
                openExternalUriSafely(Uri.parse(url))
            }
        }
    }

    private fun recoverFromCrashedWebView() {
        if (isFinishing || isDestroyed) return
        try {
            isAwaitingCameraPermissionDialog = false
            isAwaitingAudioPermissionDialog = false
            isAwaitingCombinedMediaPermissionDialog = false
            clearAllPendingPermissionRequests(denyExisting = true)
            webSpeechBridge.onPageNavigating()
            dismissMediaSettingsDialog()
            val oldIndex = contentContainer.indexOfChild(webView)
            val oldParams = webView.layoutParams
            contentContainer.removeView(webView)
            webView.destroy()

            val freshWebView = WebView(this)
            freshWebView.id = R.id.webview
            freshWebView.layoutParams = oldParams ?: LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
            val insertAt = if (oldIndex >= 0) oldIndex else contentContainer.childCount
            contentContainer.addView(freshWebView, insertAt)
            webView = freshWebView
            configureWebView()
            showLoadingOverlay(getString(R.string.renderer_recovery_message))
            loadPrimarySite()
        } catch (_: Throwable) {
            showErrorOverlay(
                title = getString(R.string.load_error_title),
                message = getString(R.string.load_error_message)
            )
        }
    }

    private fun scheduleLoadWatchdog() {
        cancelLoadWatchdog()
        val task = Runnable {
            if (!isFinishing && !isDestroyed && !isErrorVisible() && splashLoadingOverlay.visibility == View.VISIBLE) {
                showErrorOverlay(
                    title = getString(R.string.timeout_error_title),
                    message = getString(R.string.timeout_error_message)
                )
            }
        }
        loadWatchdogRunnable = task
        mainHandler.postDelayed(task, LOAD_WATCHDOG_TIMEOUT_MS)
    }

    private fun cancelLoadWatchdog() {
        loadWatchdogRunnable?.let { mainHandler.removeCallbacks(it) }
        loadWatchdogRunnable = null
    }

    private fun scheduleBlankPageCheck(targetWebView: WebView) {
        cancelBlankPageCheck()
        val task = Runnable {
            if (isFinishing || isDestroyed || isErrorVisible() || targetWebView !== webView) return@Runnable
            try {
                targetWebView.evaluateJavascript(
                    "(function(){try{return (window.__DABERHA_APP_MOUNTED__===true)||!!(document.body&&document.body.innerText&&document.body.innerText.trim().length>0);}catch(e){return true;}})();"
                ) { result ->
                    if (result == "false" && !isFinishing && !isDestroyed && !isErrorVisible()) {
                        showErrorOverlay(
                            title = getString(R.string.load_error_title),
                            message = getString(R.string.load_error_message)
                        )
                    }
                }
            } catch (_: Throwable) {
                // Ignore if WebView was detached mid-check
            }
        }
        blankPageCheckRunnable = task
        mainHandler.postDelayed(task, BLANK_DOM_CHECK_DELAY_MS)
    }

    private fun cancelBlankPageCheck() {
        blankPageCheckRunnable?.let { mainHandler.removeCallbacks(it) }
        blankPageCheckRunnable = null
    }

    @Deprecated("Handled for universal Android 8+ file picker and speech fallback compatibility")
    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_SPEECH_FALLBACK) {
            webSpeechBridge.onFallbackActivityResult(resultCode, data)
            return
        }
        if (requestCode != REQ_FILE_CHOOSER) return
        val callback = filePathCallback ?: return
        filePathCallback = null

        if (resultCode != RESULT_OK || data == null) {
            callback.onReceiveValue(null)
            return
        }

        val uris = mutableListOf<Uri>()
        val clipData = data.clipData
        if (clipData != null && clipData.itemCount > 0) {
            for (i in 0 until clipData.itemCount) {
                clipData.getItemAt(i)?.uri?.let { uris.add(it) }
            }
        } else {
            data.data?.let { uris.add(it) }
        }

        callback.onReceiveValue(if (uris.isNotEmpty()) uris.toTypedArray() else null)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        when (requestCode) {
            REQ_CAMERA_PERMISSION -> handleCameraPermissionResult(permissions, grantResults)
            REQ_AUDIO_PERMISSION -> handleAudioPermissionResult(permissions, grantResults)
            REQ_COMBINED_MEDIA_PERMISSION -> handleCombinedMediaPermissionResult(permissions, grantResults)
        }
    }

    /**
     * Proven CAMERA-only runtime permission result lifecycle (isolated from RECORD_AUDIO).
     */
    private fun handleCameraPermissionResult(
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        isAwaitingCameraPermissionDialog = false
        val pending = pendingCameraPermissionRequest
        pendingCameraPermissionRequest = null

        val hasCamera = hasAndroidCameraPermission()
        val explicitlyDenied = isPermissionExplicitlyDenied(
            Manifest.permission.CAMERA,
            permissions,
            grantResults
        )
        val outcome = WebViewPermissionPolicy.evaluateRuntimePermissionOutcome(
            isPermissionGrantedNow = hasCamera,
            explicitlyDeniedInCallback = explicitlyDenied,
            promptedOnce = cameraPermissionPromptedOnce,
            shouldShowRationale = shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)
        )

        when (outcome) {
            RuntimePermissionOutcome.GRANTED -> {
                if (pending != null && !isFinishing && !isDestroyed) {
                    val recheck = WebViewPermissionPolicy.evaluateCameraRequest(
                        originUrl = pending.origin?.toString(),
                        requestedResources = pending.resources,
                        primaryHost = primaryHost,
                        currentPageUrl = webView.url
                    )
                    if (recheck.decision == WebViewCameraDecision.ALLOW_VIDEO_CAPTURE) {
                        safeGrantPermissionRequest(pending, arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                    } else {
                        safeDenyPermissionRequest(pending)
                    }
                }
            }
            RuntimePermissionOutcome.DENIED_PERMANENTLY -> {
                if (pending != null) safeDenyPermissionRequest(pending)
                if (!isFinishing && !isDestroyed) {
                    showMediaPermissionSettingsDialog(
                        title = getString(R.string.camera_permission_title),
                        message = getString(R.string.camera_permission_settings_message)
                    )
                }
            }
            RuntimePermissionOutcome.DENIED_TEMPORARILY -> {
                if (pending != null) safeDenyPermissionRequest(pending)
                if (!isFinishing && !isDestroyed) {
                    Toast.makeText(
                        this,
                        getString(R.string.camera_permission_denied_message),
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
            RuntimePermissionOutcome.INTERRUPTED -> {
                if (pending != null) safeDenyPermissionRequest(pending)
            }
        }
    }

    /**
     * Unified RECORD_AUDIO runtime permission result lifecycle (exact mirror of CAMERA lifecycle,
     * strictly isolated from CAMERA so granting microphone never grants camera).
     */
    private fun handleAudioPermissionResult(
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        isAwaitingAudioPermissionDialog = false
        val pending = pendingAudioPermissionRequest
        pendingAudioPermissionRequest = null

        val hasAudio = hasAndroidAudioPermission()
        val explicitlyDenied = isPermissionExplicitlyDenied(
            Manifest.permission.RECORD_AUDIO,
            permissions,
            grantResults
        )
        val outcome = WebViewPermissionPolicy.evaluateRuntimePermissionOutcome(
            isPermissionGrantedNow = hasAudio,
            explicitlyDeniedInCallback = explicitlyDenied,
            promptedOnce = audioPermissionPromptedOnce,
            shouldShowRationale = shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO)
        )

        when (outcome) {
            RuntimePermissionOutcome.GRANTED -> {
                if (pending != null && !isFinishing && !isDestroyed) {
                    val recheck = WebViewPermissionPolicy.evaluateMediaRequest(
                        originUrl = pending.origin?.toString(),
                        requestedResources = pending.resources,
                        primaryHost = primaryHost,
                        currentPageUrl = webView.url
                    )
                    val grantable = WebViewPermissionPolicy.grantableResourcesForAndroidPermissions(
                        evaluation = recheck,
                        hasCameraPermission = false, // Audio lane MUST NEVER grant camera
                        hasAudioPermission = true
                    )
                    if (grantable.isNotEmpty()) {
                        safeGrantPermissionRequest(pending, grantable.toTypedArray())
                    } else {
                        safeDenyPermissionRequest(pending)
                    }
                }
                webSpeechBridge.onAudioPermissionResult(true)
            }
            RuntimePermissionOutcome.DENIED_PERMANENTLY -> {
                if (pending != null) safeDenyPermissionRequest(pending)
                webSpeechBridge.onAudioPermissionResult(false)
                if (!isFinishing && !isDestroyed) {
                    showMediaPermissionSettingsDialog(
                        title = getString(R.string.mic_permission_title),
                        message = getString(R.string.mic_permission_settings_message)
                    )
                }
            }
            RuntimePermissionOutcome.DENIED_TEMPORARILY -> {
                if (pending != null) safeDenyPermissionRequest(pending)
                webSpeechBridge.onAudioPermissionResult(false)
                if (!isFinishing && !isDestroyed) {
                    Toast.makeText(
                        this,
                        getString(R.string.mic_permission_denied_message),
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
            RuntimePermissionOutcome.INTERRUPTED -> {
                if (pending != null) safeDenyPermissionRequest(pending)
                webSpeechBridge.onAudioPermissionResult(false)
            }
        }
    }

    /**
     * Combined VIDEO_CAPTURE + AUDIO_CAPTURE runtime permission result lifecycle.
     * Strictly grants only the resource(s) whose own Android Runtime permission is granted.
     */
    private fun handleCombinedMediaPermissionResult(
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        isAwaitingCombinedMediaPermissionDialog = false
        val pending = pendingCombinedMediaPermissionRequest
        pendingCombinedMediaPermissionRequest = null

        val hasCamera = hasAndroidCameraPermission()
        val hasAudio = hasAndroidAudioPermission()

        if (pending != null && !isFinishing && !isDestroyed) {
            val recheck = WebViewPermissionPolicy.evaluateMediaRequest(
                originUrl = pending.origin?.toString(),
                requestedResources = pending.resources,
                primaryHost = primaryHost,
                currentPageUrl = webView.url
            )
            val grantable = WebViewPermissionPolicy.grantableResourcesForAndroidPermissions(
                evaluation = recheck,
                hasCameraPermission = hasCamera,
                hasAudioPermission = hasAudio
            )
            if (grantable.isNotEmpty()) {
                safeGrantPermissionRequest(pending, grantable.toTypedArray())
            } else {
                safeDenyPermissionRequest(pending)
            }
        }

        if (isFinishing || isDestroyed) return

        val cameraOutcome = WebViewPermissionPolicy.evaluateRuntimePermissionOutcome(
            isPermissionGrantedNow = hasCamera,
            explicitlyDeniedInCallback = isPermissionExplicitlyDenied(
                Manifest.permission.CAMERA,
                permissions,
                grantResults
            ),
            promptedOnce = cameraPermissionPromptedOnce,
            shouldShowRationale = shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)
        )
        val audioOutcome = WebViewPermissionPolicy.evaluateRuntimePermissionOutcome(
            isPermissionGrantedNow = hasAudio,
            explicitlyDeniedInCallback = isPermissionExplicitlyDenied(
                Manifest.permission.RECORD_AUDIO,
                permissions,
                grantResults
            ),
            promptedOnce = audioPermissionPromptedOnce,
            shouldShowRationale = shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO)
        )

        when {
            cameraOutcome == RuntimePermissionOutcome.DENIED_PERMANENTLY &&
                audioOutcome == RuntimePermissionOutcome.DENIED_PERMANENTLY ->
                showMediaPermissionSettingsDialog(
                    title = getString(R.string.media_permission_title),
                    message = getString(R.string.media_permission_settings_message)
                )
            cameraOutcome == RuntimePermissionOutcome.DENIED_PERMANENTLY ->
                showMediaPermissionSettingsDialog(
                    title = getString(R.string.camera_permission_title),
                    message = getString(R.string.camera_permission_settings_message)
                )
            audioOutcome == RuntimePermissionOutcome.DENIED_PERMANENTLY ->
                showMediaPermissionSettingsDialog(
                    title = getString(R.string.mic_permission_title),
                    message = getString(R.string.mic_permission_settings_message)
                )
            audioOutcome == RuntimePermissionOutcome.DENIED_TEMPORARILY ->
                Toast.makeText(
                    this,
                    getString(R.string.mic_permission_denied_message),
                    Toast.LENGTH_LONG
                ).show()
            cameraOutcome == RuntimePermissionOutcome.DENIED_TEMPORARILY ->
                Toast.makeText(
                    this,
                    getString(R.string.camera_permission_denied_message),
                    Toast.LENGTH_LONG
                ).show()
        }
    }

    private fun isPermissionExplicitlyDenied(
        permission: String,
        permissions: Array<out String>,
        grantResults: IntArray
    ): Boolean {
        val idx = permissions.indexOf(permission)
        return idx >= 0 && idx < grantResults.size && grantResults[idx] == PackageManager.PERMISSION_DENIED
    }

    private fun handleWebViewPermissionRequest(request: PermissionRequest) {
        if (isFinishing || isDestroyed) {
            safeDenyPermissionRequest(request)
            return
        }

        val evaluation = WebViewPermissionPolicy.evaluateMediaRequest(
            originUrl = request.origin?.toString(),
            requestedResources = request.resources,
            primaryHost = primaryHost,
            currentPageUrl = webView.url
        )

        when (WebViewPermissionPolicy.classifyMediaRequestLane(evaluation)) {
            MediaRequestLane.DENIED -> {
                safeDenyPermissionRequest(request)
            }
            MediaRequestLane.CAMERA_ONLY -> {
                // Keep proven CAMERA flow 100% intact and isolated
                if (hasAndroidCameraPermission()) {
                    clearPendingCameraPermissionRequest(denyExisting = true)
                    safeGrantPermissionRequest(request, arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                    return
                }
                clearPendingCameraPermissionRequest(denyExisting = true)
                pendingCameraPermissionRequest = request
                if (isAwaitingCameraPermissionDialog) return
                isAwaitingCameraPermissionDialog = true
                cameraPermissionPromptedOnce = true
                try {
                    requestPermissions(arrayOf(Manifest.permission.CAMERA), REQ_CAMERA_PERMISSION)
                } catch (_: Throwable) {
                    isAwaitingCameraPermissionDialog = false
                    clearPendingCameraPermissionRequest(denyExisting = true)
                }
            }
            MediaRequestLane.AUDIO_ONLY -> {
                // Exact mirror of CAMERA lifecycle for RECORD_AUDIO / RESOURCE_AUDIO_CAPTURE
                if (hasAndroidAudioPermission()) {
                    clearPendingAudioPermissionRequest(denyExisting = true)
                    safeGrantPermissionRequest(request, arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                    return
                }
                clearPendingAudioPermissionRequest(denyExisting = true)
                pendingAudioPermissionRequest = request
                requestAudioRuntimePermissionIfNeeded()
            }
            MediaRequestLane.COMBINED_CAMERA_AND_AUDIO -> {
                val missing = WebViewPermissionPolicy.missingAndroidPermissions(
                    evaluation = evaluation,
                    hasCameraPermission = hasAndroidCameraPermission(),
                    hasAudioPermission = hasAndroidAudioPermission()
                )
                if (missing.isEmpty()) {
                    clearPendingCombinedPermissionRequest(denyExisting = true)
                    safeGrantPermissionRequest(request, evaluation.allowedResources.toTypedArray())
                    return
                }
                clearPendingCombinedPermissionRequest(denyExisting = true)
                pendingCombinedMediaPermissionRequest = request
                if (isAwaitingCombinedMediaPermissionDialog) return
                isAwaitingCombinedMediaPermissionDialog = true
                if (Manifest.permission.CAMERA in missing) cameraPermissionPromptedOnce = true
                if (Manifest.permission.RECORD_AUDIO in missing) audioPermissionPromptedOnce = true
                try {
                    requestPermissions(missing.toTypedArray(), REQ_COMBINED_MEDIA_PERMISSION)
                } catch (_: Throwable) {
                    isAwaitingCombinedMediaPermissionDialog = false
                    clearPendingCombinedPermissionRequest(denyExisting = true)
                }
            }
        }
    }

    private fun handleWebViewPermissionRequestCanceled(request: PermissionRequest?) {
        if (request == null) {
            pendingCameraPermissionRequest = null
            pendingAudioPermissionRequest = null
            pendingCombinedMediaPermissionRequest = null
            return
        }
        if (pendingCameraPermissionRequest === request) {
            pendingCameraPermissionRequest = null
        }
        if (pendingAudioPermissionRequest === request) {
            pendingAudioPermissionRequest = null
        }
        if (pendingCombinedMediaPermissionRequest === request) {
            pendingCombinedMediaPermissionRequest = null
        }
    }

    private fun createWebSpeechBridge(): WebSpeechBridge {
        return WebSpeechBridge(
            activity = this,
            primaryHostProvider = { primaryHost },
            webViewProvider = { if (::webView.isInitialized) webView else null },
            hasAudioPermission = { hasAndroidAudioPermission() },
            requestAudioPermission = { requestAudioRuntimePermissionIfNeeded() },
            launchFallbackSpeechIntent = { intent -> launchSpeechFallbackSafely(intent) },
            speechPromptHintProvider = { getString(R.string.speech_prompt_hint) }
        )
    }

    /**
     * Single deduplicated entry point for launching Android's official RECORD_AUDIO runtime
     * permission dialog (shared by WebChromeClient AUDIO_CAPTURE and WebSpeechBridge mic button).
     */
    private fun requestAudioRuntimePermissionIfNeeded() {
        if (isFinishing || isDestroyed) {
            clearPendingAudioPermissionRequest(denyExisting = true)
            webSpeechBridge.onAudioPermissionResult(false)
            return
        }
        if (hasAndroidAudioPermission()) {
            val pending = pendingAudioPermissionRequest
            pendingAudioPermissionRequest = null
            if (pending != null) {
                val recheck = WebViewPermissionPolicy.evaluateMediaRequest(
                    originUrl = pending.origin?.toString(),
                    requestedResources = pending.resources,
                    primaryHost = primaryHost,
                    currentPageUrl = webView.url
                )
                val grantable = WebViewPermissionPolicy.grantableResourcesForAndroidPermissions(
                    evaluation = recheck,
                    hasCameraPermission = false,
                    hasAudioPermission = true
                )
                if (grantable.isNotEmpty()) {
                    safeGrantPermissionRequest(pending, grantable.toTypedArray())
                } else {
                    safeDenyPermissionRequest(pending)
                }
            }
            webSpeechBridge.onAudioPermissionResult(true)
            return
        }
        // Prevent duplicate overlapping system dialogs if user taps mic again while dialog is visible
        if (isAwaitingAudioPermissionDialog) {
            return
        }
        isAwaitingAudioPermissionDialog = true
        audioPermissionPromptedOnce = true
        try {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQ_AUDIO_PERMISSION)
        } catch (_: Throwable) {
            isAwaitingAudioPermissionDialog = false
            clearPendingAudioPermissionRequest(denyExisting = true)
            webSpeechBridge.onAudioPermissionResult(false)
        }
    }

    @Suppress("DEPRECATION")
    private fun launchSpeechFallbackSafely(intent: Intent): Boolean {
        return try {
            if (intent.resolveActivity(packageManager) == null) {
                false
            } else {
                startActivityForResult(intent, REQ_SPEECH_FALLBACK)
                true
            }
        } catch (_: Throwable) {
            false
        }
    }

    private fun isAwaitingAnyPermissionDialog(): Boolean {
        return isAwaitingCameraPermissionDialog ||
            isAwaitingAudioPermissionDialog ||
            isAwaitingCombinedMediaPermissionDialog
    }

    private fun hasAndroidCameraPermission(): Boolean {
        return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
    }

    private fun hasAndroidAudioPermission(): Boolean {
        return checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
    }

    private fun safeGrantPermissionRequest(request: PermissionRequest, resources: Array<String>) {
        if (resources.isEmpty()) {
            safeDenyPermissionRequest(request)
            return
        }
        try {
            request.grant(resources)
        } catch (_: Throwable) {
            // Request may have already been canceled by WebView navigation/lifecycle
        }
    }

    private fun safeDenyPermissionRequest(request: PermissionRequest) {
        try {
            request.deny()
        } catch (_: Throwable) {
            // Request may already be canceled or resolved
        }
    }

    private fun clearPendingCameraPermissionRequest(denyExisting: Boolean) {
        val existing = pendingCameraPermissionRequest
        pendingCameraPermissionRequest = null
        if (denyExisting && existing != null) {
            safeDenyPermissionRequest(existing)
        }
    }

    private fun clearPendingAudioPermissionRequest(denyExisting: Boolean) {
        val existing = pendingAudioPermissionRequest
        pendingAudioPermissionRequest = null
        if (denyExisting && existing != null) {
            safeDenyPermissionRequest(existing)
        }
    }

    private fun clearPendingCombinedPermissionRequest(denyExisting: Boolean) {
        val existing = pendingCombinedMediaPermissionRequest
        pendingCombinedMediaPermissionRequest = null
        if (denyExisting && existing != null) {
            safeDenyPermissionRequest(existing)
        }
    }

    private fun clearAllPendingPermissionRequests(denyExisting: Boolean) {
        clearPendingCameraPermissionRequest(denyExisting)
        clearPendingAudioPermissionRequest(denyExisting)
        clearPendingCombinedPermissionRequest(denyExisting)
    }

    private fun showMediaPermissionSettingsDialog(title: String, message: String) {
        if (isFinishing || isDestroyed) return
        try {
            dismissMediaSettingsDialog()
            mediaSettingsDialog = AlertDialog.Builder(this)
                .setTitle(title)
                .setMessage(message)
                .setPositiveButton(getString(R.string.open_app_settings)) { _, _ ->
                    try {
                        val settingsIntent = Intent(
                            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.fromParts("package", packageName, null)
                        )
                        startActivity(settingsIntent)
                    } catch (_: Throwable) {
                        Toast.makeText(
                            this,
                            message,
                            Toast.LENGTH_LONG
                        ).show()
                    }
                }
                .setNegativeButton(getString(R.string.later_button), null)
                .show()
        } catch (_: Throwable) {
            // Ignore if Activity window token is no longer valid
        }
    }

    private fun dismissMediaSettingsDialog() {
        try {
            mediaSettingsDialog?.dismiss()
        } catch (_: Throwable) {
            // Ignore dismiss errors during teardown
        }
        mediaSettingsDialog = null
    }

    private fun configureInteractions() {
        retryButton.setOnClickListener {
            if (!isNetworkAvailable()) {
                Toast.makeText(this, getString(R.string.still_offline), Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            hideErrorOverlay()
            val currentUrl = webView.url ?: ""
            // Never reload an expired/broken mobile auth callback URL — return cleanly to primary site
            if (
                currentUrl.isBlank() ||
                currentUrl == "about:blank" ||
                currentUrl.contains("/auth/mobile-complete", ignoreCase = true) ||
                currentUrl.contains("/auth/mobile-google", ignoreCase = true) ||
                currentUrl.contains("/auth/mobile-auth", ignoreCase = true)
            ) {
                loadPrimarySite()
            } else {
                showLoadingOverlay(getString(R.string.loading_subtitle))
                webView.reload()
            }
        }

        applyUpdateButton.setOnClickListener {
            updateBanner.visibility = View.GONE
            // Non-destructive refresh: clears HTTP asset cache ONLY — keeps login cookies & saved data intact
            webView.clearCache(true)
            webView.reload()
        }

        dismissUpdateButton.setOnClickListener {
            updateBanner.visibility = View.GONE
        }
    }

    @Deprecated("Universal Android 8-15 back button handler")
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        val currentUrl = webView.url ?: ""
        when {
            customFullscreenView != null -> exitFullscreenView()
            isErrorVisible() -> loadPrimarySite()
            currentUrl.contains("/auth/mobile-complete", ignoreCase = true) ||
                currentUrl.contains("/auth/mobile-google", ignoreCase = true) ||
                currentUrl.contains("/auth/mobile-auth", ignoreCase = true) -> loadPrimarySite()
            webView.canGoBack() -> webView.goBack()
            else -> super.onBackPressed()
        }
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        if (intent != null) {
            setIntent(intent)
            handleIncomingAuthIntent(intent)
        }
    }

    /**
     * Handles `daberha://auth/callback?...`, Android `intent://`, and verified HTTPS App Links
     * (`/auth/mobile-complete?...`) returned from the external browser after Login, Registration,
     * OTP, Google Sign-In, Cancellation, or Error.
     */
    private fun handleIncomingAuthIntent(incomingIntent: Intent?): Boolean {
        val rawUri = incomingIntent?.dataString ?: return false
        val parsed = UrlSecurityPolicy.parseMobileAuthCallback(rawUri, primaryHost) ?: return false
        applyParsedMobileAuthCallback(parsed)
        return true
    }

    private fun applyParsedMobileAuthCallback(parsed: MobileAuthCallbackResult) {
        if (!isNetworkAvailable()) {
            showErrorOverlay(
                title = getString(R.string.offline_title),
                message = getString(R.string.offline_message)
            )
            return
        }

        val baseUrl = BuildConfig.PRIMARY_URL.trimEnd('/')
        hideErrorOverlay()

        when (parsed) {
            is MobileAuthCallbackResult.Success -> {
                // Prevent duplicate consumption if Android re-delivers the same intent on recreate
                if (lastHandledSuccessCode == parsed.code) {
                    return
                }
                lastHandledSuccessCode = parsed.code
                showLoadingOverlay(getString(R.string.completing_auth_subtitle))
                val returnSuffix = if (parsed.returnTo != "/") {
                    "&returnTo=${Uri.encode(parsed.returnTo)}"
                } else {
                    ""
                }
                webView.loadUrl("$baseUrl/auth/mobile-complete?code=${parsed.code}$returnSuffix")
            }
            is MobileAuthCallbackResult.Cancelled -> {
                val returnSuffix = if (parsed.returnTo != "/") {
                    "&returnTo=${Uri.encode(parsed.returnTo)}"
                } else {
                    ""
                }
                webView.loadUrl("$baseUrl/auth/mobile-complete?status=cancelled$returnSuffix")
            }
            is MobileAuthCallbackResult.Error -> {
                val returnSuffix = if (parsed.returnTo != "/") {
                    "&returnTo=${Uri.encode(parsed.returnTo)}"
                } else {
                    ""
                }
                webView.loadUrl(
                    "$baseUrl/auth/mobile-complete?status=error&error=${Uri.encode(parsed.reason)}$returnSuffix"
                )
            }
            MobileAuthCallbackResult.Invalid -> {
                // Even malformed callbacks get a clean dark recovery UI — NEVER a white screen!
                webView.loadUrl("$baseUrl/auth/mobile-complete?status=error&error=invalid_callback")
            }
        }
        flushCookiesSafely()
    }

    private fun loadPrimarySite() {
        if (!isNetworkAvailable()) {
            initialPageReady = true
            splashLoadingOverlay.visibility = View.GONE
            showErrorOverlay(
                title = getString(R.string.offline_title),
                message = getString(R.string.offline_message)
            )
            return
        }
        hideErrorOverlay()
        showLoadingOverlay(getString(R.string.loading_subtitle))
        webView.loadUrl(BuildConfig.PRIMARY_URL)
    }

    private fun openExternalUriSafely(uri: Uri?) {
        if (uri == null) return
        try {
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                addCategory(Intent.CATEGORY_BROWSABLE)
            }
            startActivity(intent)
        } catch (_: Exception) {
            Toast.makeText(this, getString(R.string.external_link_error), Toast.LENGTH_SHORT).show()
        }
    }

    private fun exitFullscreenView() {
        val view = customFullscreenView ?: return
        fullscreenContainer.removeView(view)
        fullscreenContainer.visibility = View.GONE
        contentContainer.visibility = View.VISIBLE
        customFullscreenView = null
        customViewCallback?.onCustomViewHidden()
        customViewCallback = null
    }

    private fun showLoadingOverlay(subtitle: String) {
        loadingSubtitleView.text = subtitle
        splashLoadingOverlay.visibility = View.VISIBLE
    }

    private fun showUpdateAvailableBanner() {
        if (!isFinishing && !isDestroyed && !isErrorVisible()) {
            updateBanner.visibility = View.VISIBLE
        }
    }

    private fun showErrorOverlay(title: String, message: String) {
        initialPageReady = true
        splashLoadingOverlay.visibility = View.GONE
        progressBar.visibility = View.GONE
        errorTitleView.text = title
        errorMessageView.text = message
        errorOverlay.visibility = View.VISIBLE
    }

    private fun hideErrorOverlay() {
        errorOverlay.visibility = View.GONE
    }

    private fun isErrorVisible(): Boolean = errorOverlay.visibility == View.VISIBLE

    private fun flushCookiesSafely() {
        try {
            CookieManager.getInstance().flush()
        } catch (_: Throwable) {
        }
    }

    private fun isNetworkAvailable(): Boolean {
        return try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
            val network = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(network) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        } catch (_: Throwable) {
            true
        }
    }

    override fun onResume() {
        super.onResume()
        if (pendingCameraPermissionRequest == null) {
            isAwaitingCameraPermissionDialog = false
        }
        if (pendingAudioPermissionRequest == null && !webSpeechBridge.hasPendingPermissionSession()) {
            isAwaitingAudioPermissionDialog = false
        }
        if (pendingCombinedMediaPermissionRequest == null) {
            isAwaitingCombinedMediaPermissionDialog = false
        }
        webView.onResume()
        // If user returned via Android Back from Chrome while WebView had blank/empty URL, recover immediately
        val currentUrl = webView.url
        if ((currentUrl.isNullOrBlank() || currentUrl == "about:blank") && !isErrorVisible()) {
            loadPrimarySite()
        }
        if (lastBackgroundedAtMs > 0L) {
            val elapsedMs = System.currentTimeMillis() - lastBackgroundedAtMs
            if (elapsedMs >= 5 * 60 * 1000L && isNetworkAvailable()) {
                updateMonitor.checkForLiveUpdate(force = true) {
                    runOnUiThread { showUpdateAvailableBanner() }
                }
            }
        }
    }

    override fun onPause() {
        lastBackgroundedAtMs = System.currentTimeMillis()
        flushCookiesSafely()
        // Keep WebView JS/media loop alive while Android's system CAMERA/RECORD_AUDIO dialog or speech fallback overlays MainActivity
        if (!isAwaitingAnyPermissionDialog() && !webSpeechBridge.isAwaitingFallbackActivity()) {
            webSpeechBridge.onHostPause()
            webView.onPause()
        }
        super.onPause()
    }

    override fun onStop() {
        flushCookiesSafely()
        if (!isAwaitingAnyPermissionDialog() && !webSpeechBridge.isAwaitingFallbackActivity()) {
            webSpeechBridge.onHostPause()
            webView.onPause()
        }
        super.onStop()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        isAwaitingCameraPermissionDialog = false
        isAwaitingAudioPermissionDialog = false
        isAwaitingCombinedMediaPermissionDialog = false
        clearAllPendingPermissionRequests(denyExisting = true)
        webSpeechBridge.destroy()
        dismissMediaSettingsDialog()
        cancelLoadWatchdog()
        cancelBlankPageCheck()
        updateMonitor.shutdown()
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        private const val REQ_FILE_CHOOSER = 1001
        private const val REQ_CAMERA_PERMISSION = 1002
        private const val REQ_AUDIO_PERMISSION = 1003
        private const val REQ_SPEECH_FALLBACK = 1004
        private const val REQ_COMBINED_MEDIA_PERMISSION = 1005
        private const val LOAD_WATCHDOG_TIMEOUT_MS = 14_000L
        private const val BLANK_DOM_CHECK_DELAY_MS = 1_600L
    }
}
