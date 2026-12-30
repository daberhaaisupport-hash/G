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

public enum QrDeepLinkTarget: Equatable {
    case challenge(id: String)
    case manualCode(formatted: String)
}

/// Pure Foundation URL, OAuth, Media-Origin, QR & Deep-Link Security Policy for DABERHA AI iOS.
///
/// Guarantees:
/// - Strictly enforces HTTPS for all web navigation (blocks cleartext http://, javascript:, file:, data:, userinfo URLs).
/// - Keeps trusted DABERHA AI hosts inside WKWebView and opens external HTTPS links safely in Safari.
/// - Intercepts Google/Firebase OAuth flows & `/auth/mobile-google` to route cleanly through `ASWebAuthenticationSession`
///   (preventing Google's `403 disallowed_useragent` block inside embedded WebViews).
/// - Strictly validates incoming deep links (`daberha://auth/callback`, `ai.daberha.ios://auth/callback`,
///   `daberha://qr-approve`, `ai.daberha.ios://qr-approve`) and Universal Links with 64-char hex enforcement & open-redirect sanitization.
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
    private static let forbiddenQrFragments: [String] = [
        "password",
        "passwd",
        "cookie",
        "session",
        "bearer",
        "access_token",
        "id_token",
        "refresh_token",
        "pollsecret",
        "claimtoken",
        "eyj"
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

    /// Identifies initial blank popup URLs (`about:blank` or nil) created by Firebase `signInWithPopup`
    /// before it assigns `popup.location = https://...firebaseapp.com/__/auth/handler`.
    public static func isPopupPlaceholderURL(_ url: URL?) -> Bool {
        guard let url else { return true }
        let abs = url.absoluteString.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return abs.isEmpty || abs == "about:blank" || abs == "about:srcdoc"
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

    /// Normalizes any `/auth/mobile-google` or `/auth/mobile-auth` launch URL so iOS always passes `from=ios`
    /// and a strictly sanitized `returnTo` when opening `ASWebAuthenticationSession`.
    public static func ensureIosAuthLaunchURL(
        _ url: URL,
        primaryOrigin: URL,
        fallbackReturnTo: String? = nil
    ) -> URL {
        let primaryHost = primaryOrigin.host?.lowercased() ?? "daberha-ai.ai.studio"
        guard isMobileAuthExternalURL(url, primaryHost: primaryHost),
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            return buildExternalAuthLaunchURL(primaryOrigin: primaryOrigin, returnTo: fallbackReturnTo)
        }
        var params: [String: String] = [:]
        for item in components.queryItems ?? [] {
            if params[item.name] == nil {
                params[item.name] = item.value ?? ""
            }
        }
        let mode = params["mode"] ?? "google"
        let returnTo = params["returnTo"] ?? fallbackReturnTo
        return buildExternalAuthLaunchURL(primaryOrigin: primaryOrigin, returnTo: returnTo, mode: mode)
    }

    public static func extractReturnToFromLaunchURL(_ url: URL) -> String {
        let components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        let raw = components?.queryItems?.first(where: { $0.name == "returnTo" })?.value
        return sanitizeReturnTo(raw)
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

        // Dedicated DABERHA mobile auth launch route -> open in ASWebAuthenticationSession with from=ios
        if isMobileAuthExternalURL(url, primaryHost: primaryHost) {
            let normalized = ensureIosAuthLaunchURL(url, primaryOrigin: primaryOrigin, fallbackReturnTo: currentPagePath)
            return .openExternalAuthSession(launchURL: normalized)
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

    /// Validates a 64-char lowercase hexadecimal token (used for mobile auth bridge codes & QR challenge IDs).
    public static func normalizeHexToken64(_ raw: String?) -> String? {
        guard let raw else { return nil }
        let clean = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard clean.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil else {
            return nil
        }
        return clean
    }

    /// Normalizes a 6-digit DABERHA manual quick-login code (supports ASCII, Arabic-Indic ٠-٩, Persian ۰-۹, hyphens/spaces).
    public static func normalizeQrManualCode(_ raw: String?) -> String? {
        guard let raw else { return nil }
        var asciiDigits = ""
        for scalar in raw.unicodeScalars {
            let v = scalar.value
            if v >= 0x0030 && v <= 0x0039 {
                asciiDigits.append(Character(scalar))
            } else if v >= 0x0660 && v <= 0x0669 {
                asciiDigits.append(String(v - 0x0660))
            } else if v >= 0x06F0 && v <= 0x06F9 {
                asciiDigits.append(String(v - 0x06F0))
            } else if CharacterSet.whitespacesAndNewlines.contains(scalar)
                || v == 0x002D || v == 0x2013 || v == 0x2014 || v == 0x005F
                || v == 0x200E || v == 0x200F || (v >= 0x202A && v <= 0x202E) || (v >= 0x2066 && v <= 0x2069) {
                continue
            } else {
                return nil
            }
        }
        guard asciiDigits.count == 6 else { return nil }
        let idx = asciiDigits.index(asciiDigits.startIndex, offsetBy: 3)
        return "\(asciiDigits[..<idx])-\(asciiDigits[idx...])"
    }

    /// Strictly validates incoming QR approval deep links (`daberha://qr-approve?c=...`, `ai.daberha.ios://qr-approve?c=...`,
    /// or Universal Link `https://daberha-ai.ai.studio/auth/qr-approve?c=...` / `?code=...`).
    public static func parseQrApproveDeepLink(
        url: URL?,
        primaryHost: String
    ) -> QrDeepLinkTarget? {
        guard let url,
              let scheme = url.scheme?.lowercased(),
              let host = url.host?.lowercased() else {
            return nil
        }

        let lowerAbs = url.absoluteString.lowercased()
        if forbiddenQrFragments.contains(where: { lowerAbs.contains($0) }) {
            return nil
        }

        let normalizedPath = url.path.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let isCustomQrLink = (scheme == AppConfig.customAuthScheme || scheme == AppConfig.secondaryBundleScheme)
            && ((host == "qr-approve" && normalizedPath.isEmpty)
                || (host == "auth" && normalizedPath == "qr-approve"))

        let isHttpsQrLink = scheme == "https"
            && url.user == nil
            && url.password == nil
            && isTrustedAppHost(host, primaryHost: primaryHost)
            && normalizedPath == "auth/qr-approve"

        guard isCustomQrLink || isHttpsQrLink else {
            return nil
        }

        let components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        var params: [String: String] = [:]
        for item in components?.queryItems ?? [] {
            if params[item.name] == nil {
                params[item.name] = item.value ?? ""
            }
        }

        if let challengeId = normalizeHexToken64(params["c"]) {
            return .challenge(id: challengeId)
        }
        if let manualCode = normalizeQrManualCode(params["code"]) {
            return .manualCode(formatted: manualCode)
        }
        return nil
    }

    /// Strictly validates a raw string read by the native AVFoundation QR camera scanner.
    /// Accepts ONLY official DABERHA QR approval URLs (`https://<trusted>/auth/qr-approve?c=...`),
    /// `daberha://qr-approve?...`, direct 64-hex challenge IDs, or 6-digit manual codes.
    public static func parseQrScanPayload(
        _ raw: String,
        primaryHost: String
    ) -> QrDeepLinkTarget? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed.count <= 512 else { return nil }

        let lowered = trimmed.lowercased()
        if lowered.hasPrefix("javascript:") || lowered.hasPrefix("data:") || lowered.hasPrefix("file:") || lowered.hasPrefix("vbscript:") {
            return nil
        }
        if forbiddenQrFragments.contains(where: { lowered.contains($0) }) {
            return nil
        }

        if let manual = normalizeQrManualCode(trimmed) {
            return .manualCode(formatted: manual)
        }
        if let hexId = normalizeHexToken64(trimmed) {
            return .challenge(id: hexId)
        }
        if let parsedURL = URL(string: trimmed) {
            return parseQrApproveDeepLink(url: parsedURL, primaryHost: primaryHost)
        }
        return nil
    }

    public static func buildQrApproveURL(
        primaryOrigin: URL,
        target: QrDeepLinkTarget
    ) -> URL {
        var components = URLComponents()
        components.scheme = "https"
        components.host = primaryOrigin.host ?? "daberha-ai.ai.studio"
        components.port = primaryOrigin.port
        components.path = "/auth/qr-approve"

        switch target {
        case .challenge(let id):
            components.queryItems = [URLQueryItem(name: "c", value: id)]
        case .manualCode(let formatted):
            components.queryItems = [URLQueryItem(name: "code", value: formatted)]
        }

        return components.url ?? URL(string: "https://daberha-ai.ai.studio/auth/qr-approve")!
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

        if let code = normalizeHexToken64(params["code"]) {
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
        items.append(URLQueryItem(name: "from", value: "ios"))

        components.queryItems = items
        return components.url ?? URL(string: "https://daberha-ai.ai.studio/auth/mobile-complete?status=error&error=invalid_code&from=ios")!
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
