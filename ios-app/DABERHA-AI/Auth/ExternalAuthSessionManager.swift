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

    public func start(
        launchURL: URL,
        presentationWindow: UIWindow?,
        primaryOrigin: URL,
        onComplete: @escaping (MobileAuthCallbackResult) -> Void
    ) {
        cancel()
        self.anchorWindow = presentationWindow

        let primaryHost = primaryOrigin.host?.lowercased() ?? AppConfig.primaryHost
        let session = ASWebAuthenticationSession(
            url: launchURL,
            callbackURLScheme: AppConfig.customAuthScheme
        ) { [weak self] callbackURL, error in
            Task { @MainActor [weak self] in
                self?.activeSession = nil
                if let callbackURL,
                   let parsed = UrlSecurityPolicy.parseMobileAuthCallback(url: callbackURL, primaryHost: primaryHost) {
                    onComplete(parsed)
                    return
                }

                if let authError = error as? ASWebAuthenticationSessionError,
                   authError.code == .canceledLogin {
                    onComplete(.cancelled(returnTo: "/"))
                    return
                }

                onComplete(.error(reason: "auth_session_failed", returnTo: "/"))
            }
        }

        // Allow Safari Google account cookies so returning users sign in effortlessly without retyping credentials
        session.prefersEphemeralWebBrowserSession = false
        session.presentationContextProvider = self
        self.activeSession = session
        session.start()
    }

    public func cancel() {
        activeSession?.cancel()
        activeSession = nil
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        if let anchorWindow {
            return anchorWindow
        }
        if let scene = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive }),
           let keyWindow = scene.windows.first(where: { $0.isKeyWindow }) ?? scene.windows.first {
            return keyWindow
        }
        return ASPresentationAnchor()
    }
}
