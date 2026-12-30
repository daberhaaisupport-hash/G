import Foundation
import UIKit
import UserNotifications
import WebKit

/// Native iOS Push & Local Notifications Bridge (`UNUserNotificationCenter`).
///
/// - Safely exposes notification permission checks & requests to trusted DABERHA AI HTTPS origins.
/// - Registers for APNs remote notifications when the user grants permission and push capability is configured.
/// - Never crashes on builds or provisioning profiles without APNs entitlement.
@MainActor
public final class NotificationBridge: NSObject, WKScriptMessageHandler {
    public static let handlerName = "daberhaIosNotifications"

    public private(set) var apnsDeviceTokenHex: String?
    private weak var webView: WKWebView?
    private let primaryHost: String

    public init(primaryHost: String) {
        self.primaryHost = primaryHost
        super.init()
    }

    public func attach(webView: WKWebView) {
        self.webView = webView
    }

    public func updateDeviceToken(_ deviceToken: Data) {
        let hex = deviceToken.map { String(format: "%02x", $0) }.joined()
        self.apnsDeviceTokenHex = hex
        dispatchEvent(name: "token", payload: ["token": hex, "platform": "ios"])
    }

    public static var userScriptSource: String {
        """
        (function() {
          if (window.DaberhaIosNotifications) return;
          if (!window.webkit || !window.webkit.messageHandlers || !window.webkit.messageHandlers.\(handlerName)) return;
          if (window.location.protocol !== 'https:') return;
          window.DaberhaIosNotifications = {
            requestPermission: function() {
              window.webkit.messageHandlers.\(handlerName).postMessage({ action: 'requestPermission' });
            },
            getStatus: function() {
              window.webkit.messageHandlers.\(handlerName).postMessage({ action: 'getStatus' });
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
        case "requestPermission":
            requestAuthorization()
        case "getStatus":
            emitCurrentAuthorizationStatus()
        default:
            break
        }
    }

    public func requestAuthorization() {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]) { [weak self] granted, _ in
            Task { @MainActor [weak self] in
                if granted {
                    UIApplication.shared.registerForRemoteNotifications()
                }
                self?.dispatchEvent(
                    name: "permission",
                    payload: [
                        "granted": granted,
                        "token": self?.apnsDeviceTokenHex ?? ""
                    ]
                )
            }
        }
    }

    private func emitCurrentAuthorizationStatus() {
        UNUserNotificationCenter.current().getNotificationSettings { [weak self] settings in
            let statusStr: String
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral:
                statusStr = "granted"
            case .denied:
                statusStr = "denied"
            default:
                statusStr = "default"
            }
            Task { @MainActor [weak self] in
                self?.dispatchEvent(
                    name: "status",
                    payload: [
                        "status": statusStr,
                        "token": self?.apnsDeviceTokenHex ?? ""
                    ]
                )
            }
        }
    }

    private func dispatchEvent(name: String, payload: [String: Any]) {
        guard let webView,
              let data = try? JSONSerialization.data(withJSONObject: payload, options: []),
              let json = String(data: data, encoding: .utf8) else {
            return
        }
        let safeName = name.replacingOccurrences(of: "[^a-zA-Z0-9_-]", with: "", options: .regularExpression)
        let script = "window.dispatchEvent(new CustomEvent('daberha:ios-notification-\(safeName)', { detail: \(json) }));"
        webView.evaluateJavaScript(script, completionHandler: nil)
    }
}
