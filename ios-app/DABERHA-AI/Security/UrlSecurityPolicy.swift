import Foundation

public enum NavigationDecision: Equatable {
    case loadInApp
    case openExternalAuthSession(launchURL: URL)
    case openExternalBrowser
    case block
}

public enum MobileAuthCallbackResult: Equatable {
    case success(code: String, returnTo: String)
    case cancelled(returnTo: String)
    case error(reason: String, returnTo: String)
    case invalid
}

/// Pure Foundation URL, OAuth, Media-Origin & Deep-Link Security Policy for DABERHA AI iOS.
///
/// Guarantees:
/// - Strictly enforces HTTPS for all web navigation (blocks cleartext http://, javascript:, file:, data:, userinfo URLs).
/// - Keeps trusted DABERHA AI hosts inside WKWebView and opens external HTTPS links safely in Safari.
/// - Intercepts Google/Firebase OAuth flows & `/auth/mobile-google` to route cleanly through `ASWebAuthenticationSession`
///   (preventing Google's `403 disallowed_useragent` block inside embedded WebViews).
/// - Strictly validates incoming deep links (`daberha://auth/callback`, `ai.daberha.ios://auth/callback`) and Universal Links
///   (`https://daberha-ai.ai.studio/auth/mobile-complete`) with 64-char hex code enforcement & open-redirect/loop sanitization.
public enum UrlSecurityPolicy {
    private static let safeExternalSchemes: Set<String> = ["mailto", "tel"]
    private static let loopBlockedPrefixes: [String] = [
        "/auth/mobile-google",
        "/auth/mobile-auth",
        "/auth/mobile-complete",
        "/auth/tv-callback",
        "/verify-otp",
        "/api"
    ]

    public static func isTrustedAppHost(_ host: String, primaryHost: String) -> Bool {
        let normalizedHost = host.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let normalizedPrimary = primaryHost.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !normalizedHost.isEmpty, !normalizedPrimary.isEmpty else { return false }

        return normalizedHost == normalizedPrimary
            || normalizedHost.hasSuffix(".\(normalizedPrimary)")
            || normalizedHost == "ai.studio"
            || normalizedHost.hasSuffix(".ai.studio")
            || normalizedHost.hasSuffix(".run.app")
            || normalizedHost.hasSuffix(".usercontent.goog")
    }

    public static func isTrustedMediaOrigin(_ url: URL?, primaryHost: String) -> Bool {
        guard let url,
              let scheme = url.scheme?.lowercased(), scheme == "https",
              url.user == nil, url.password == nil,
              let host = url.host?.lowercased(), !host.isEmpty else {
            return false
        }
        return isTrustedAppHost(host, primaryHost: primaryHost)
    }

    public static func isMobileAuthExternalURL(_ url: URL?, primaryHost: String) -> Bool {
        guard let url,
              let scheme = url.scheme?.lowercased(), scheme == "https",
              let host = url.host?.lowercased(),
              isTrustedAppHost(host, primaryHost: primaryHost) else {
            return false
        }
        let path = url.path.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        return path == "auth/mobile-google" || path == "auth/mobile-auth"
    }

    /// Detects Google OAuth & Firebase Auth handler URLs that Google blocks inside embedded WKWebView.
    /// Explicitly excludes Firebase's hidden `/__/auth/iframe` helper frame so SDK boot never triggers an auth sheet.
    public static func isEmbeddedBlockedOAuthURL(_ url: URL?) -> Bool {
        guard let url,
              let scheme = url.scheme?.lowercased(), scheme == "https",
              let host = url.host?.lowercased() else {
            return false
        }
        if host == "accounts.google.com" || host.hasSuffix(".accounts.google.com") {
            return true
        }
        let path = url.path.lowercased()
        if (host.hasSuffix(".firebaseapp.com") || host.hasSuffix(".web.app"))
            && path.hasPrefix("/__/auth/handler") {
            return true
        }
        return false
    }

    public static func buildExternalAuthLaunchURL(
        primaryOrigin: URL,
        returnTo: String?,
        mode: String = "google"
    ) -> URL {
        let safeReturn = sanitizeReturnTo(returnTo)
        let safeMode = (mode == "login" || mode == "register") ? mode : "google"
        var components = URLComponents()
        components.scheme = "https"
        components.host = primaryOrigin.host ?? "daberha-ai.ai.studio"
        components.port = primaryOrigin.port
        components.path = "/auth/mobile-google"

        var items: [URLQueryItem] = [
            URLQueryItem(name: "mode", value: safeMode),
            URLQueryItem(name: "from", value: "ios")
        ]
        if safeReturn != "/" {
            items.append(URLQueryItem(name: "returnTo", value: safeReturn))
        }
        components.queryItems = items
        return components.url ?? URL(string: "https://daberha-ai.ai.studio/auth/mobile-google?mode=google&from=ios")!
    }

    public static func evaluateNavigation(
        url: URL?,
        primaryOrigin: URL,
        currentPagePath: String? = nil,
        isMainFrame: Bool = true
    ) -> NavigationDecision {
        guard let url,
              let scheme = url.scheme?.lowercased(), !scheme.isEmpty else {
            return .block
        }

        if safeExternalSchemes.contains(scheme) {
            return isMainFrame ? .openExternalBrowser : .block
        }

        // Reject cleartext http://, javascript:, file:, data:, custom unknown schemes
        guard scheme == "https" else {
            return .block
        }

        // Reject embedded credentials in URLs (e.g. https://user:pass@host)
        if url.user != nil || url.password != nil {
            return .block
        }

        guard let host = url.host?.lowercased(), !host.isEmpty else {
            return .block
        }

        // Non-main-frame HTTPS iframes (e.g. Firebase hidden /__/auth/iframe, embedded media) stay inside WebKit
        if !isMainFrame {
            return .loadInApp
        }

        let primaryHost = primaryOrigin.host?.lowercased() ?? "daberha-ai.ai.studio"

        // Dedicated DABERHA mobile auth launch route -> open in ASWebAuthenticationSession
        if isMobileAuthExternalURL(url, primaryHost: primaryHost) {
            return .openExternalAuthSession(launchURL: url)
        }

        // Google / Firebase OAuth popup or redirect -> automatically route through DABERHA's external bridge
        if isEmbeddedBlockedOAuthURL(url) {
            let launch = buildExternalAuthLaunchURL(primaryOrigin: primaryOrigin, returnTo: currentPagePath)
            return .openExternalAuthSession(launchURL: launch)
        }

        if isTrustedAppHost(host, primaryHost: primaryHost) {
            return .loadInApp
        }

        return .openExternalBrowser
    }

    /// Strictly sanitizes `returnTo` to block open redirects, control chars, schemes, and auth loops.
    public static func sanitizeReturnTo(_ raw: String?) -> String {
        guard let raw else { return "/" }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed.count <= 240 else { return "/" }
        guard trimmed.hasPrefix("/") else { return "/" }
        guard !trimmed.hasPrefix("//"), !trimmed.hasPrefix("/\\") else { return "/" }
        if trimmed.contains(where: { $0 == "\r" || $0 == "\n" || $0 == "\t" || $0 == "\0" }) {
            return "/"
        }
        let lower = trimmed.lowercased()
        if lower.contains("javascript:") || lower.contains("data:") {
            return "/"
        }
        if lower.range(of: "^[a-z][a-z0-9+.-]*:", options: .regularExpression) != nil {
            return "/"
        }

        let withoutHash = trimmed.components(separatedBy: "#").first ?? "/"
        let cleanWithoutHash = withoutHash.isEmpty ? "/" : withoutHash
        let pathname = (cleanWithoutHash.components(separatedBy: "?").first ?? "/").lowercased()
        if pathname == "/api" || loopBlockedPrefixes.contains(where: { pathname == $0 || pathname.hasPrefix("\($0)/") }) {
            return "/"
        }
        return cleanWithoutHash
    }

    /// Validates incoming custom URL scheme (`daberha://auth/callback`, `ai.daberha.ios://auth/callback`)
    /// or Universal Link (`https://daberha-ai.ai.studio/auth/mobile-complete`).
    public static func parseMobileAuthCallback(
        url: URL?,
        primaryHost: String
    ) -> MobileAuthCallbackResult? {
        guard let url,
              let scheme = url.scheme?.lowercased(),
              let host = url.host?.lowercased() else {
            return nil
        }

        let normalizedPath = url.path.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let isCustomDeepLink = (scheme == AppConfig.customAuthScheme || scheme == AppConfig.secondaryBundleScheme)
            && host == "auth"
            && normalizedPath == "callback"

        let isUniversalLink = scheme == "https"
            && isTrustedAppHost(host, primaryHost: primaryHost)
            && normalizedPath == "auth/mobile-complete"

        guard isCustomDeepLink || isUniversalLink else {
            return nil
        }

        let components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        var params: [String: String] = [:]
        for item in components?.queryItems ?? [] {
            if params[item.name] == nil {
                params[item.name] = item.value ?? ""
            }
        }

        let safeReturnTo = sanitizeReturnTo(params["returnTo"])
        let status = (params["status"] ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        if status == "cancelled" || status == "canceled" {
            return .cancelled(returnTo: safeReturnTo)
        }
        if status == "error" {
            let rawErr = (params["error"] ?? "auth_failed").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            let isSafeErr = rawErr.range(of: "^[a-z0-9_-]{1,48}$", options: .regularExpression) != nil
            return .error(reason: isSafeErr ? rawErr : "auth_failed", returnTo: safeReturnTo)
        }

        let code = (params["code"] ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if code.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil {
            return .success(code: code, returnTo: safeReturnTo)
        }

        return .invalid
    }

    public static func buildMobileCompleteURL(
        primaryOrigin: URL,
        result: MobileAuthCallbackResult
    ) -> URL {
        var components = URLComponents()
        components.scheme = "https"
        components.host = primaryOrigin.host ?? "daberha-ai.ai.studio"
        components.port = primaryOrigin.port
        components.path = "/auth/mobile-complete"

        var items: [URLQueryItem] = []
        switch result {
        case .success(let code, let returnTo):
            items.append(URLQueryItem(name: "code", value: code))
            if returnTo != "/" {
                items.append(URLQueryItem(name: "returnTo", value: returnTo))
            }
        case .cancelled(let returnTo):
            items.append(URLQueryItem(name: "status", value: "cancelled"))
            if returnTo != "/" {
                items.append(URLQueryItem(name: "returnTo", value: returnTo))
            }
        case .error(let reason, let returnTo):
            items.append(URLQueryItem(name: "status", value: "error"))
            items.append(URLQueryItem(name: "error", value: reason))
            if returnTo != "/" {
                items.append(URLQueryItem(name: "returnTo", value: returnTo))
            }
        case .invalid:
            items.append(URLQueryItem(name: "status", value: "error"))
            items.append(URLQueryItem(name: "error", value: "invalid_code"))
        }

        components.queryItems = items
        return components.url ?? URL(string: "https://daberha-ai.ai.studio/auth/mobile-complete?status=error&error=invalid_code")!
    }

    public static func normalizeSpeechLocaleIdentifier(_ raw: String?) -> String {
        let trimmed = (raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed.count <= 32 else {
            return LocalizationStrings.isArabic ? "ar-SA" : "en-US"
        }
        let cleaned = trimmed.replacingOccurrences(of: "_", with: "-")
        let isValid = cleaned.range(of: "^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$", options: .regularExpression) != nil
        return isValid ? cleaned : (LocalizationStrings.isArabic ? "ar-SA" : "en-US")
    }

    public static func sanitizeDownloadFileName(_ raw: String?, fallback: String = "daberha-file") -> String {
        let input = (raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let stripped = input
            .replacingOccurrences(of: "..", with: "_")
            .replacingOccurrences(of: "[\\\\/:*?\"<>|\\p{Cntrl}]", with: "_", options: .regularExpression)
            .trimmingCharacters(in: CharacterSet(charactersIn: ". "))
        guard !stripped.isEmpty else { return fallback }
        return String(stripped.prefix(120))
    }
}
