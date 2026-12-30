import Foundation
import WebKit

/// Origin-gated Native iOS Authentication & Cookie Persistence Bridge for DABERHA AI.
///
/// Security & Persistence Guarantees:
/// - Strictly verifies `UrlSecurityPolicy.isTrustedMediaOrigin` on EVERY JS message.
/// - Allows the live DABERHA AI web app inside `WKWebView` to launch Apple's `ASWebAuthenticationSession`
///   directly (with `from=ios`) without triggering blocked WebView popups.
/// - Synchronizes and mirrors `daberha_session` cookies between `WKHTTPCookieStore` and `HTTPCookieStorage.shared`
///   for trusted DABERHA hosts so sessions reliably survive force-quits and cold app restarts on iOS 15+.
/// - Cleans mirrored cookies explicitly on logout so signed-out users are never silently restored.
@MainActor
public final class IosAuthCookieBridge: NSObject, WKScriptMessageHandler {
    public static let handlerName = "daberhaIosAuth"
    private static let sessionCookieName = "daberha_session"

    private weak var webView: WKWebView?
    private let primaryOrigin: URL
    private let primaryHost: String
    private let onStartExternalAuth: (URL) -> Void

    public init(
        primaryOrigin: URL,
        primaryHost: String,
        onStartExternalAuth: @escaping (URL) -> Void
    ) {
        self.primaryOrigin = primaryOrigin
        self.primaryHost = primaryHost
        self.onStartExternalAuth = onStartExternalAuth
        super.init()
    }

    public func attach(webView: WKWebView) {
        self.webView = webView
    }

    /// Injected at document start on the main frame for trusted HTTPS origins only.
    public static var userScriptSource: String {
        """
        (function() {
          if (window.__daberhaIosAuthInstalled) return;
          if (!window.webkit || !window.webkit.messageHandlers || !window.webkit.messageHandlers.\(handlerName)) return;
          if (window.location.protocol !== 'https:') return;
          window.__daberhaIosAuthInstalled = true;

          var nextReqId = 1;
          var pending = Object.create(null);

          window.__daberhaIosAuthDispatch = function(payload) {
            if (!payload || typeof payload.requestId !== 'number') return;
            var resolver = pending[payload.requestId];
            if (!resolver) return;
            delete pending[payload.requestId];
            try { resolver(Boolean(payload.ok)); } catch (_) {}
          };

          window.DaberhaIosAuth = {
            isAvailable: true,
            startGoogleAuth: function(returnTo, mode) {
              try {
                window.webkit.messageHandlers.\(handlerName).postMessage({
                  action: 'startExternalAuth',
                  mode: typeof mode === 'string' ? mode : 'google',
                  returnTo: typeof returnTo === 'string' ? returnTo : (window.location.pathname + window.location.search)
                });
                return true;
              } catch (_) {
                return false;
              }
            },
            syncCookies: function() {
              return new Promise(function(resolve) {
                var id = nextReqId++;
                var settled = false;
                var timer = window.setTimeout(function() {
                  if (!settled) {
                    settled = true;
                    delete pending[id];
                    resolve(false);
                  }
                }, 2500);
                pending[id] = function(ok) {
                  if (!settled) {
                    settled = true;
                    window.clearTimeout(timer);
                    resolve(ok);
                  }
                };
                try {
                  window.webkit.messageHandlers.\(handlerName).postMessage({
                    action: 'syncSessionCookies',
                    requestId: id
                  });
                } catch (_) {
                  if (!settled) {
                    settled = true;
                    window.clearTimeout(timer);
                    delete pending[id];
                    resolve(false);
                  }
                }
              });
            },
            clearMirroredCookies: function() {
              try {
                window.webkit.messageHandlers.\(handlerName).postMessage({
                  action: 'clearSessionCookies'
                });
              } catch (_) {}
            }
          };
        })();
        """
    }

    public func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == Self.handlerName else { return }

        let frameURL = message.frameInfo.request.url ?? webView?.url
        guard UrlSecurityPolicy.isTrustedMediaOrigin(frameURL, primaryHost: primaryHost) else {
            return
        }

        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String else {
            return
        }

        switch action {
        case "startExternalAuth":
            let mode = (body["mode"] as? String) ?? "google"
            let rawReturnTo = body["returnTo"] as? String
            let launchURL = UrlSecurityPolicy.buildExternalAuthLaunchURL(
                primaryOrigin: primaryOrigin,
                returnTo: rawReturnTo,
                mode: mode
            )
            onStartExternalAuth(launchURL)

        case "syncSessionCookies":
            let requestId = body["requestId"] as? Int
            Task { @MainActor [weak self] in
                guard let self else { return }
                let synced = await self.syncCookiesToPersistentStorage()
                if let requestId {
                    self.dispatchToJS(["requestId": requestId, "ok": synced])
                }
            }

        case "clearSessionCookies":
            clearMirroredSessionCookies()

        default:
            break
        }
    }

    /// Reads all cookies from `WKHTTPCookieStore` (flushing pending WebKit writes) and mirrors
    /// unexpired trusted-host session cookies into `HTTPCookieStorage.shared` as cold-boot insurance.
    @discardableResult
    public func syncCookiesToPersistentStorage() async -> Bool {
        guard let cookieStore = webView?.configuration.websiteDataStore.httpCookieStore else {
            return false
        }

        let cookies: [HTTPCookie] = await withCheckedContinuation { continuation in
            cookieStore.getAllCookies { all in
                continuation.resume(returning: all)
            }
        }

        let now = Date()
        let trustedCookies = cookies.filter { cookie in
            let cleanDomain = cookie.domain.trimmingCharacters(in: CharacterSet(charactersIn: "."))
            guard UrlSecurityPolicy.isTrustedAppHost(cleanDomain, primaryHost: primaryHost) else {
                return false
            }
            if let expires = cookie.expiresDate, expires <= now {
                return false
            }
            return true
        }

        let sharedStorage = HTTPCookieStorage.shared
        var sawActiveSession = false

        for cookie in trustedCookies {
            if cookie.name == Self.sessionCookieName {
                sawActiveSession = true
            }
            sharedStorage.setCookie(cookie)
        }

        // If WKWebView has no active session cookie (e.g. user logged out server-side), remove stale mirrored copy
        if !sawActiveSession {
            clearMirroredSessionCookies()
        }

        return true
    }

    /// On cold app launch, if `WKHTTPCookieStore` dropped the session cookie during an iOS background kill,
    /// restores the unexpired mirrored `daberha_session` cookie from `HTTPCookieStorage.shared` before loading home.
    public func restorePersistedSessionCookieIfNeeded() async {
        guard let cookieStore = webView?.configuration.websiteDataStore.httpCookieStore else {
            return
        }

        let existingWebCookies: [HTTPCookie] = await withCheckedContinuation { continuation in
            cookieStore.getAllCookies { all in
                continuation.resume(returning: all)
            }
        }

        let now = Date()
        let alreadyHasSession = existingWebCookies.contains { cookie in
            let cleanDomain = cookie.domain.trimmingCharacters(in: CharacterSet(charactersIn: "."))
            guard cookie.name == Self.sessionCookieName,
                  UrlSecurityPolicy.isTrustedAppHost(cleanDomain, primaryHost: primaryHost) else {
                return false
            }
            if let expires = cookie.expiresDate, expires <= now {
                return false
            }
            return !cookie.value.isEmpty
        }

        if alreadyHasSession {
            return
        }

        let mirrored = (HTTPCookieStorage.shared.cookies ?? []).filter { cookie in
            let cleanDomain = cookie.domain.trimmingCharacters(in: CharacterSet(charactersIn: "."))
            guard cookie.name == Self.sessionCookieName,
                  UrlSecurityPolicy.isTrustedAppHost(cleanDomain, primaryHost: primaryHost),
                  !cookie.value.isEmpty else {
                return false
            }
            if let expires = cookie.expiresDate, expires <= now {
                return false
            }
            return true
        }

        for cookie in mirrored {
            await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
                cookieStore.setCookie(cookie) {
                    continuation.resume()
                }
            }
        }
    }

    public func clearMirroredSessionCookies() {
        let sharedStorage = HTTPCookieStorage.shared
        for cookie in sharedStorage.cookies ?? [] {
            let cleanDomain = cookie.domain.trimmingCharacters(in: CharacterSet(charactersIn: "."))
            if cookie.name == Self.sessionCookieName
                && UrlSecurityPolicy.isTrustedAppHost(cleanDomain, primaryHost: primaryHost) {
                sharedStorage.deleteCookie(cookie)
            }
        }
    }

    private func dispatchToJS(_ payload: [String: Any]) {
        guard let webView,
              let data = try? JSONSerialization.data(withJSONObject: payload, options: []),
              let json = String(data: data, encoding: .utf8) else {
            return
        }
        let script = "window.__daberhaIosAuthDispatch && window.__daberhaIosAuthDispatch(\(json));"
        webView.evaluateJavaScript(script, completionHandler: nil)
    }
}
