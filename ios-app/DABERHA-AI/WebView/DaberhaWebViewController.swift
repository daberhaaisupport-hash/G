import Foundation
import UIKit
import WebKit

/// Hardened UIKit `WKWebView` View Controller for DABERHA AI iOS (iPhone & iPad, iOS 15+).
///
/// Features:
/// - Persistent `WKWebsiteDataStore.default()` preserving sessions, chats, wallet, subscriptions, and daily streak.
/// - Dark obsidian backdrop (#070B16) eliminating white flashes during startup and navigation.
/// - Origin-gated Camera & Microphone permissions (`WKUIDelegate` iOS 15+) with Arabic/English Settings recovery.
/// - Origin-gated Apple Speech Recognition bridge (`SpeechRecognition` / `webkitSpeechRecognition`).
/// - Automatic Google/Firebase OAuth interception -> Apple `ASWebAuthenticationSession` -> Deep Link return.
/// - Safe HTTPS file downloads (`WKDownloadDelegate`) presenting iOS Share/Files sheet (iPad popover-safe).
/// - Pull-to-refresh, swipe back/forward, keyboard-aware safe areas, and WebContent crash auto-recovery.
@MainActor
public final class DaberhaWebViewController: UIViewController {
    public var onLoadingProgressChanged: ((Double, Bool) -> Void)?
    public var onInitialLoadCompleted: (() -> Void)?
    public var onErrorChanged: ((String?) -> Void)?

    public let notificationBridge: NotificationBridge
    private let speechBridge: SpeechRecognitionBridge
    private let qrScannerBridge: NativeQrScannerBridge
    private lazy var authCookieBridge: IosAuthCookieBridge = IosAuthCookieBridge(
        primaryOrigin: primaryOrigin,
        primaryHost: AppConfig.primaryHost
    ) { [weak self] launchURL in
        self?.startExternalAuthFlow(launchURL: launchURL)
    }
    private let permissionCoordinator = MediaPermissionCoordinator()
    private let externalAuthManager = ExternalAuthSessionManager()
    private let primaryOrigin = AppConfig.appURL

    private var webView: WKWebView!
    private var refreshControl = UIRefreshControl()
    private var progressObservation: NSKeyValueObservation?
    private var activeDownloads: [ObjectIdentifier: URL] = [:]
    private var popupInterceptors: [ObjectIdentifier: OAuthPopupInterceptor] = [:]
    private var hasCompletedFirstLoad = false
    private var pendingDeepLinkURL: URL?

    public init(notificationBridge: NotificationBridge) {
        self.notificationBridge = notificationBridge
        self.speechBridge = SpeechRecognitionBridge(
            permissionCoordinator: permissionCoordinator,
            primaryHost: AppConfig.primaryHost
        )
        self.qrScannerBridge = NativeQrScannerBridge(
            permissionCoordinator: permissionCoordinator,
            primaryHost: AppConfig.primaryHost
        )
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    public override var preferredStatusBarStyle: UIStatusBarStyle {
        .lightContent
    }

    public override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.027, green: 0.043, blue: 0.086, alpha: 1.0) // #070B16

        let config = buildWebViewConfiguration()
        webView = WKWebView(frame: .zero, configuration: config)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.allowsLinkPreview = false
        webView.isOpaque = false
        webView.backgroundColor = view.backgroundColor
        webView.scrollView.backgroundColor = view.backgroundColor
        webView.scrollView.contentInsetAdjustmentBehavior = .automatic
        webView.scrollView.keyboardDismissMode = .interactive

        if #available(iOS 16.4, *) {
            #if DEBUG
            webView.isInspectable = true
            #else
            webView.isInspectable = false
            #endif
        }

        speechBridge.attach(webView: webView, presenter: self)
        notificationBridge.attach(webView: webView)
        authCookieBridge.attach(webView: webView)
        qrScannerBridge.attach(webView: webView, presenter: self)

        refreshControl.tintColor = UIColor(red: 0.220, green: 0.741, blue: 0.973, alpha: 1.0) // #38BDF8
        refreshControl.addTarget(self, action: #selector(handlePullToRefresh), for: .valueChanged)
        webView.scrollView.refreshControl = refreshControl

        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])

        progressObservation = webView.observe(\.estimatedProgress, options: [.new]) { [weak self] wv, _ in
            Task { @MainActor [weak self] in
                guard let self else { return }
                let progress = wv.estimatedProgress
                self.onLoadingProgressChanged?(progress, wv.isLoading)
            }
        }

        // Restore any mirrored session cookie into WKHTTPCookieStore before the first page load
        Task { @MainActor [weak self] in
            guard let self else { return }
            await self.authCookieBridge.restorePersistedSessionCookieIfNeeded()
            if let pending = self.pendingDeepLinkURL {
                self.pendingDeepLinkURL = nil
                self.handleIncomingDeepLink(pending)
            } else {
                self.loadHome()
            }
        }
    }

    private func buildWebViewConfiguration() -> WKWebViewConfiguration {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.applicationNameForUserAgent = AppConfig.userAgentApplicationName
        config.allowsInlineMediaPlayback = true
        config.allowsAirPlayForMediaPlayback = true
        config.allowsPictureInPictureMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.defaultWebpagePreferences.allowsContentJavaScript = true

        let controller = WKUserContentController()
        controller.add(speechBridge, name: SpeechRecognitionBridge.handlerName)
        controller.add(notificationBridge, name: NotificationBridge.handlerName)
        controller.add(authCookieBridge, name: IosAuthCookieBridge.handlerName)
        controller.add(qrScannerBridge, name: NativeQrScannerBridge.handlerName)

        let speechScript = WKUserScript(
            source: SpeechRecognitionBridge.userScriptSource,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: false
        )
        let notifScript = WKUserScript(
            source: NotificationBridge.userScriptSource,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        let authCookieScript = WKUserScript(
            source: IosAuthCookieBridge.userScriptSource,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        let qrScannerScript = WKUserScript(
            source: NativeQrScannerBridge.userScriptSource,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        controller.addUserScript(speechScript)
        controller.addUserScript(notifScript)
        controller.addUserScript(authCookieScript)
        controller.addUserScript(qrScannerScript)
        config.userContentController = controller
        return config
    }

    public func loadHome() {
        onErrorChanged?(nil)
        var request = URLRequest(url: primaryOrigin)
        request.cachePolicy = .useProtocolCachePolicy
        request.timeoutInterval = 30
        webView?.load(request)
    }

    public func retryCurrentOrHome() {
        onErrorChanged?(nil)
        if let current = webView?.url,
           UrlSecurityPolicy.isTrustedMediaOrigin(current, primaryHost: AppConfig.primaryHost) {
            webView.reload()
        } else {
            loadHome()
        }
    }

    public func handleSceneDidEnterBackground() {
        speechBridge.cancelActiveSession(notifyEnd: true)
        qrScannerBridge.dismissActiveScannerIfNeeded()
        persistCookiesToDisk()
    }

    public func handleIncomingDeepLink(_ url: URL) {
        guard webView != nil else {
            pendingDeepLinkURL = url
            return
        }

        // 1. Auth deep-link (`daberha://auth/callback?...`, `ai.daberha.ios://auth/callback?...`, or Universal Link `/auth/mobile-complete`)
        if let parsed = UrlSecurityPolicy.parseMobileAuthCallback(url: url, primaryHost: AppConfig.primaryHost) {
            let completeURL = UrlSecurityPolicy.buildMobileCompleteURL(primaryOrigin: primaryOrigin, result: parsed)
            onErrorChanged?(nil)
            webView.load(URLRequest(url: completeURL))
            return
        }

        // 2. QR approval deep-link (`daberha://qr-approve?c=...`, `ai.daberha.ios://qr-approve?...`, or Universal Link `/auth/qr-approve`)
        if let qrTarget = UrlSecurityPolicy.parseQrApproveDeepLink(url: url, primaryHost: AppConfig.primaryHost) {
            let approveURL = UrlSecurityPolicy.buildQrApproveURL(primaryOrigin: primaryOrigin, target: qrTarget)
            onErrorChanged?(nil)
            webView.load(URLRequest(url: approveURL))
            return
        }

        // 3. Trusted HTTPS Universal Link to any DABERHA AI route
        if UrlSecurityPolicy.isTrustedMediaOrigin(url, primaryHost: AppConfig.primaryHost) {
            onErrorChanged?(nil)
            webView.load(URLRequest(url: url))
        }
    }

    @objc private func handlePullToRefresh() {
        retryCurrentOrHome()
    }

    private func startExternalAuthFlow(launchURL: URL) {
        speechBridge.cancelActiveSession(notifyEnd: true)
        qrScannerBridge.dismissActiveScannerIfNeeded()
        let normalizedURL = UrlSecurityPolicy.ensureIosAuthLaunchURL(
            launchURL,
            primaryOrigin: primaryOrigin,
            fallbackReturnTo: currentSafePagePath()
        )
        externalAuthManager.start(
            launchURL: normalizedURL,
            presentationWindow: view.window,
            primaryOrigin: primaryOrigin
        ) { [weak self] result in
            guard let self else { return }
            let completeURL = UrlSecurityPolicy.buildMobileCompleteURL(
                primaryOrigin: self.primaryOrigin,
                result: result
            )
            self.onErrorChanged?(nil)
            self.webView.load(URLRequest(url: completeURL))
        }
    }

    private func persistCookiesToDisk() {
        Task { @MainActor [weak self] in
            guard let self else { return }
            await self.authCookieBridge.syncCookiesToPersistentStorage()
        }
    }

    private func currentSafePagePath() -> String {
        guard let url = webView?.url,
              UrlSecurityPolicy.isTrustedMediaOrigin(url, primaryHost: AppConfig.primaryHost) else {
            return "/"
        }
        return UrlSecurityPolicy.sanitizeReturnTo(url.path)
    }

    private func handleInterceptedPopupNavigation(url: URL) {
        let decision = UrlSecurityPolicy.evaluateNavigation(
            url: url,
            primaryOrigin: primaryOrigin,
            currentPagePath: currentSafePagePath()
        )
        switch decision {
        case .openExternalAuthSession(let launchURL):
            startExternalAuthFlow(launchURL: launchURL)
        case .loadInApp:
            webView.load(URLRequest(url: url))
        case .openExternalBrowser:
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
        case .block:
            break
        }
    }
}

// MARK: - Ephemeral Popup Interceptor (Catches Firebase `window.open('about:blank')` -> OAuth Handler)
@MainActor
private final class OAuthPopupInterceptor: NSObject, WKNavigationDelegate, WKUIDelegate {
    private let onResolvedURL: (URL) -> Void
    private let onCleanup: (ObjectIdentifier) -> Void
    private var resolved = false
    private weak var popupWebView: WKWebView?

    init(
        onResolvedURL: @escaping (URL) -> Void,
        onCleanup: @escaping (ObjectIdentifier) -> Void
    ) {
        self.onResolvedURL = onResolvedURL
        self.onCleanup = onCleanup
        super.init()
    }

    func attach(popup: WKWebView) {
        self.popupWebView = popup
        let key = ObjectIdentifier(self)
        DispatchQueue.main.asyncAfter(deadline: .now() + 8.0) { [weak self] in
            self?.teardown(key: key)
        }
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        if UrlSecurityPolicy.isPopupPlaceholderURL(url) {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        if !resolved {
            resolved = true
            onResolvedURL(url)
        }
        teardown(key: ObjectIdentifier(self))
    }

    func webViewDidClose(_ webView: WKWebView) {
        teardown(key: ObjectIdentifier(self))
    }

    private func teardown(key: ObjectIdentifier) {
        popupWebView?.stopLoading()
        popupWebView?.navigationDelegate = nil
        popupWebView?.uiDelegate = nil
        popupWebView = nil
        onCleanup(key)
    }
}

// MARK: - WKNavigationDelegate
extension DaberhaWebViewController: WKNavigationDelegate {
    public func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let targetURL = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }

        // Intercept custom auth deep links returning to app directly
        if let parsed = UrlSecurityPolicy.parseMobileAuthCallback(url: targetURL, primaryHost: AppConfig.primaryHost) {
            decisionHandler(.cancel)
            let completeURL = UrlSecurityPolicy.buildMobileCompleteURL(primaryOrigin: primaryOrigin, result: parsed)
            webView.load(URLRequest(url: completeURL))
            return
        }

        // Intercept custom QR approval deep links (`daberha://qr-approve?...`)
        if let scheme = targetURL.scheme?.lowercased(),
           (scheme == AppConfig.customAuthScheme || scheme == AppConfig.secondaryBundleScheme),
           let qrTarget = UrlSecurityPolicy.parseQrApproveDeepLink(url: targetURL, primaryHost: AppConfig.primaryHost) {
            decisionHandler(.cancel)
            let approveURL = UrlSecurityPolicy.buildQrApproveURL(primaryOrigin: primaryOrigin, target: qrTarget)
            webView.load(URLRequest(url: approveURL))
            return
        }

        let isMainFrame = navigationAction.targetFrame?.isMainFrame ?? true

        // Allow about:blank / blob: for internal WebKit frames without exposing filesystem
        if targetURL.scheme?.lowercased() == "about" || targetURL.scheme?.lowercased() == "blob" {
            decisionHandler(.allow)
            return
        }

        let decision = UrlSecurityPolicy.evaluateNavigation(
            url: targetURL,
            primaryOrigin: primaryOrigin,
            currentPagePath: currentSafePagePath(),
            isMainFrame: isMainFrame
        )

        switch decision {
        case .loadInApp:
            if navigationAction.shouldPerformDownload {
                decisionHandler(.download)
            } else {
                decisionHandler(.allow)
            }
        case .openExternalAuthSession(let launchURL):
            decisionHandler(.cancel)
            startExternalAuthFlow(launchURL: launchURL)
        case .openExternalBrowser:
            decisionHandler(.cancel)
            UIApplication.shared.open(targetURL, options: [:], completionHandler: nil)
        case .block:
            decisionHandler(.cancel)
        }
    }

    public func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationResponse: WKNavigationResponse,
        decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
    ) {
        if !navigationResponse.canShowMIMEType {
            decisionHandler(.download)
            return
        }
        if let httpResponse = navigationResponse.response as? HTTPURLResponse,
           let disposition = httpResponse.value(forHTTPHeaderField: "Content-Disposition"),
           disposition.lowercased().contains("attachment") {
            decisionHandler(.download)
            return
        }
        decisionHandler(.allow)
    }

    public func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    public func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    public func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        speechBridge.cancelActiveSession(notifyEnd: true)
        onLoadingProgressChanged?(0.15, true)
    }

    public func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        refreshControl.endRefreshing()
        onLoadingProgressChanged?(1.0, false)
        onErrorChanged?(nil)
        persistCookiesToDisk()
        if !hasCompletedFirstLoad {
            hasCompletedFirstLoad = true
            onInitialLoadCompleted?()
        }
    }

    public func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        handleLoadError(error)
    }

    public func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        handleLoadError(error)
    }

    public func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        // Automatically recover from iOS WebContent jetsam termination without leaving a blank screen
        speechBridge.cancelActiveSession(notifyEnd: false)
        qrScannerBridge.dismissActiveScannerIfNeeded()
        retryCurrentOrHome()
    }

    private func handleLoadError(_ error: Error) {
        refreshControl.endRefreshing()
        onLoadingProgressChanged?(0, false)

        let nsError = error as NSError
        // Ignore benign cancellation errors (e.g. fast link tap, OAuth handoff, or download redirect)
        if nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled {
            return
        }
        if nsError.domain == "WebKitErrorDomain" && (nsError.code == 102 || nsError.code == 204) {
            return
        }

        if !hasCompletedFirstLoad {
            hasCompletedFirstLoad = true
            onInitialLoadCompleted?()
        }
        onErrorChanged?(nsError.localizedDescription)
    }
}

// MARK: - WKUIDelegate (Camera/Mic Media Capture iOS 15+, Popups, JS Dialogs)
extension DaberhaWebViewController: WKUIDelegate {
    public func webView(
        _ webView: WKWebView,
        requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        type: WKMediaCaptureType,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        let originURL = URL(string: "\(origin.protocol)://\(origin.host)")
        guard UrlSecurityPolicy.isTrustedMediaOrigin(originURL, primaryHost: AppConfig.primaryHost) else {
            decisionHandler(.deny)
            return
        }

        Task { @MainActor [weak self] in
            guard let self else {
                decisionHandler(.deny)
                return
            }
            let granted: Bool
            switch type {
            case .camera:
                granted = await self.permissionCoordinator.ensureCameraPermission(from: self)
            case .microphone:
                granted = await self.permissionCoordinator.ensureMicrophonePermission(from: self)
            case .cameraAndMicrophone:
                let cam = await self.permissionCoordinator.ensureCameraPermission(from: self)
                let mic = cam ? await self.permissionCoordinator.ensureMicrophonePermission(from: self) : false
                granted = cam && mic
            @unknown default:
                granted = false
            }
            decisionHandler(granted ? .grant : .deny)
        }
    }

    public func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        let targetURL = navigationAction.request.url

        // Handle Firebase `window.open('about:blank')` popup bootstrap cleanly without blocking OAuth!
        if UrlSecurityPolicy.isPopupPlaceholderURL(targetURL) {
            let popup = WKWebView(frame: .zero, configuration: configuration)
            let interceptor = OAuthPopupInterceptor(
                onResolvedURL: { [weak self] resolvedURL in
                    self?.handleInterceptedPopupNavigation(url: resolvedURL)
                },
                onCleanup: { [weak self] key in
                    self?.popupInterceptors.removeValue(forKey: key)
                }
            )
            popup.navigationDelegate = interceptor
            popup.uiDelegate = interceptor
            popupInterceptors[ObjectIdentifier(interceptor)] = interceptor
            interceptor.attach(popup: popup)
            return popup
        }

        guard let targetURL else { return nil }
        handleInterceptedPopupNavigation(url: targetURL)
        return nil
    }

    public func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = UIAlertController(title: LocalizationStrings.appName, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: LocalizationStrings.okButton, style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    public func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = UIAlertController(title: LocalizationStrings.appName, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: LocalizationStrings.cancelButton, style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: LocalizationStrings.okButton, style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }
}

// MARK: - WKDownloadDelegate (Safe Exported File Downloads -> iOS Share/Files Sheet)
extension DaberhaWebViewController: WKDownloadDelegate {
    public func download(
        _ download: WKDownload,
        decideDestinationUsing response: URLResponse,
        suggestedFilename: String,
        completionHandler: @escaping (URL?) -> Void
    ) {
        let safeName = UrlSecurityPolicy.sanitizeDownloadFileName(suggestedFilename)
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("daberha-downloads", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let destURL = dir.appendingPathComponent("\(UUID().uuidString.prefix(8))-\(safeName)")
        activeDownloads[ObjectIdentifier(download)] = destURL
        completionHandler(destURL)
    }

    public func downloadDidFinish(_ download: WKDownload) {
        let key = ObjectIdentifier(download)
        guard let fileURL = activeDownloads.removeValue(forKey: key) else { return }

        let activity = UIActivityViewController(activityItems: [fileURL], applicationActivities: nil)
        if let popover = activity.popoverPresentationController {
            popover.sourceView = view
            popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            popover.permittedArrowDirections = []
        }
        present(activity, animated: true)
    }

    public func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        activeDownloads.removeValue(forKey: ObjectIdentifier(download))
        let alert = UIAlertController(
            title: LocalizationStrings.appName,
            message: LocalizationStrings.downloadFailedMessage,
            preferredStyle: .alert
        )
        alert.addAction(UIAlertAction(title: LocalizationStrings.okButton, style: .default))
        present(alert, animated: true)
    }
}
