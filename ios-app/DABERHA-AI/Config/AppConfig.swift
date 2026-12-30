import Foundation

/// Central runtime configuration for DABERHA AI iOS.
/// Contains strictly public routing configuration — NEVER stores API keys, secrets, or credentials.
public enum AppConfig {
    public static let defaultAppURLString = "https://daberha-ai.ai.studio/"
    public static let bundleIdentifier = "ai.daberha.ios"
    public static let customAuthScheme = "daberha"
    public static let secondaryBundleScheme = "ai.daberha.ios"

    public static var appURL: URL {
        if let configured = Bundle.main.object(forInfoDictionaryKey: "DABERHAAppURL") as? String,
           let url = URL(string: configured.trimmingCharacters(in: .whitespacesAndNewlines)),
           url.scheme?.lowercased() == "https",
           let host = url.host, !host.isEmpty {
            return url
        }
        return URL(string: defaultAppURLString)!
    }

    public static var primaryHost: String {
        appURL.host?.lowercased() ?? "daberha-ai.ai.studio"
    }

    public static var appVersion: String {
        (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .nonEmpty ?? "1.0.1"
    }

    public static var buildNumber: String {
        (Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .nonEmpty ?? "2"
    }

    /// Appended cleanly to WKWebView's native Safari user agent so web features & iOS detection work seamlessly.
    public static var userAgentApplicationName: String {
        "Version/17.0 Mobile/15E148 Safari/604.1 DaberhaIosApp/\(appVersion)"
    }
}

private extension String {
    var nonEmpty: String? {
        isEmpty ? nil : self
    }
}
