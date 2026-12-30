import AuthenticationServices
import Foundation
import UIKit

/// Native Apple `ASWebAuthenticationSession` coordinator for Google OAuth & external sign-in.
///
/// Uses real Safari authentication sheet (compliant with Google OAuth policies), captures
/// `daberha://auth/callback?...`, validates the single-use exchange code through `UrlSecurityPolicy`,
/// and returns the completion URL for `WKWebView` to activate the persistent HttpOnly session cookie.
@MainActor
public final class ExternalAuthSessionManager: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var activeSession: ASWebAuthenticationSession?
    private weak var anchorWindow: UIWindow?
    private var isLaunching = false

    public var isActive: Bool {
        activeSession != nil || isLaunching
    }

    public func start(
        launchURL: URL,
        presentationWindow: UIWindow?,
        primaryOrigin: URL,
        onComplete: @escaping (MobileAuthCallbackResult) -> Void
    ) {
        cancel()
        self.anchorWindow = presentationWindow
        self.isLaunching = true

        let primaryHost = primaryOrigin.host?.lowercased() ?? AppConfig.primaryHost
        let normalizedLaunch = UrlSecurityPolicy.ensureIosAuthLaunchURL(launchURL, primaryOrigin: primaryOrigin)
        let safeReturnTo = UrlSecurityPolicy.extractReturnToFromLaunchURL(normalizedLaunch)

        var didFinish = false
        let finishOnce: (MobileAuthCallbackResult) -> Void = { [weak self] result in
            guard !didFinish else { return }
            didFinish = true
            self?.activeSession = nil
            self?.isLaunching = false
            onComplete(result)
        }

        let session = ASWebAuthenticationSession(
            url: normalizedLaunch,
            callbackURLScheme: AppConfig.customAuthScheme
        ) { callbackURL, error in
            Task { @MainActor in
                if let callbackURL,
                   let parsed = UrlSecurityPolicy.parseMobileAuthCallback(url: callbackURL, primaryHost: primaryHost) {
                    finishOnce(parsed)
                    return
                }

                if let authError = error as? ASWebAuthenticationSessionError {
                    switch authError.code {
                    case .canceledLogin:
                        finishOnce(.cancelled(returnTo: safeReturnTo))
                        return
                    case .presentationContextNotProvided, .presentationContextInvalid:
                        finishOnce(.error(reason: "auth_presentation_invalid", returnTo: safeReturnTo))
                        return
                    @unknown default:
                        finishOnce(.error(reason: "auth_session_failed", returnTo: safeReturnTo))
                        return
                    }
                }

                finishOnce(.error(reason: "auth_session_failed", returnTo: safeReturnTo))
            }
        }

        // Allow Safari Google account cookies so returning users sign in effortlessly without retyping credentials
        session.prefersEphemeralWebBrowserSession = false
        session.presentationContextProvider = self
        self.activeSession = session

        let started = session.start()
        if !started {
            finishOnce(.error(reason: "auth_session_start_failed", returnTo: safeReturnTo))
        }
    }

    public func cancel() {
        activeSession?.cancel()
        activeSession = nil
        isLaunching = false
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        if let anchorWindow, anchorWindow.windowScene != nil {
            return anchorWindow
        }
        let windowScenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        if let activeScene = windowScenes.first(where: { $0.activationState == .foregroundActive }),
           let keyWindow = activeScene.windows.first(where: { $0.isKeyWindow }) ?? activeScene.windows.first {
            return keyWindow
        }
        if let fallbackWindow = windowScenes.flatMap({ $0.windows }).first(where: { $0.isKeyWindow })
            ?? windowScenes.flatMap({ $0.windows }).first {
            return fallbackWindow
        }
        return ASPresentationAnchor()
    }
}
