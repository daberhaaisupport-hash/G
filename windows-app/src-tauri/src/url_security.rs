//! DABERHA AI Desktop — Strict URL, Deep-Link, OAuth, and Updater Security Policy
//!
//! Enforces:
//! - HTTPS-only connections to verified DABERHA AI origins
//! - Zero tokens/passwords in URLs; only single-use 64-hex bridge codes on `daberha://auth/callback`
//! - Blocks dangerous local/script protocols (`file:`, `javascript:`, `data:`, `vbscript:`, `smb:`, `ms-msdt:`, etc.)
//! - Routes Google OAuth & external browser auth strictly to the user's system browser
//! - Validates external HTTPS links before opening outside WebView2
//! - Non-forced SemVer update comparison for future 1.0.1 / 1.1.0 releases

use url::Url;

pub const PRODUCTION_ORIGIN: &str = "https://daberha-ai.ai.studio";
pub const PRODUCTION_HOST: &str = "daberha-ai.ai.studio";
pub const SUPPORT_EMAIL: &str = "daberha.ai.support@gmail.com";
pub const CUSTOM_SCHEME: &str = "daberha";

const BLOCKED_RETURN_PREFIXES: &[&str] = &[
    "/auth/mobile-google",
    "/auth/mobile-auth",
    "/auth/mobile-complete",
    "/auth/desktop-auth",
    "/verify-otp",
    "/api",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NavigationDecision {
    /// Load inside the main DABERHA AI Desktop WebView2 window
    AllowInApp,
    /// Hand off to the user's default system browser (external links or Google OAuth)
    OpenInSystemBrowser,
    /// Block silently (dangerous scheme, untrusted HTTP, or disallowed protocol)
    Block,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DeepLinkAction {
    /// Navigate WebView2 to verified `/auth/mobile-complete?...` endpoint
    NavigateToAuthComplete(String),
    /// Reject malformed or unauthorized deep link
    Reject(&'static str),
}

pub fn is_valid_bridge_code(raw: &str) -> bool {
    let trimmed = raw.trim();
    trimmed.len() == 64 && trimmed.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn is_trusted_daberha_host(host: &str) -> bool {
    let lower = host.trim().to_ascii_lowercase();
    lower == PRODUCTION_HOST || lower.ends_with(".daberha-ai.ai.studio")
}

pub fn is_internal_tauri_origin(url: &Url) -> bool {
    let scheme = url.scheme();
    let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
    (scheme == "tauri" && host == "localhost")
        || ((scheme == "http" || scheme == "https") && host == "tauri.localhost")
}

/// Strictly validates `returnTo` so it can only point to a safe same-origin path
/// inside DABERHA AI and can never cause an open redirect or auth loop.
pub fn sanitize_return_to(raw: Option<&str>) -> String {
    let Some(val) = raw else {
        return "/".to_string();
    };
    let trimmed = val.trim();
    if trimmed.is_empty() || trimmed.len() > 240 {
        return "/".to_string();
    }
    if !trimmed.starts_with('/') || trimmed.starts_with("//") || trimmed.starts_with("/\\") {
        return "/".to_string();
    }
    if trimmed
        .chars()
        .any(|c| matches!(c, '\r' | '\n' | '\t' | '\0'))
    {
        return "/".to_string();
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.contains("javascript:") || lower.contains("data:") || lower.contains("vbscript:") {
        return "/".to_string();
    }
    let without_hash = trimmed.split('#').next().unwrap_or("/");
    let pathname = without_hash
        .split('?')
        .next()
        .unwrap_or("/")
        .to_ascii_lowercase();

    for prefix in BLOCKED_RETURN_PREFIXES {
        if pathname == *prefix || pathname.starts_with(&format!("{prefix}/")) {
            return "/".to_string();
        }
    }

    without_hash.to_string()
}

/// Detects URLs that MUST be opened in the real system browser (Google OAuth & external auth handoff)
/// so Google's `disallowed_useragent` policy never breaks login inside WebView2.
pub fn is_external_auth_url(url: &Url) -> bool {
    if url.scheme() != "https" {
        return false;
    }
    let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
    let path = url.path().to_ascii_lowercase();

    if is_trusted_daberha_host(&host) {
        return path == "/auth/mobile-google"
            || path == "/auth/mobile-auth"
            || path == "/auth/desktop-auth";
    }

    host == "accounts.google.com"
        || host == "accounts.youtube.com"
        || (host.ends_with(".firebaseapp.com") && path.starts_with("/__/auth/"))
}

/// Checks if an external URL is safe to hand off to the user's system browser.
pub fn is_safe_external_browser_url(url: &Url) -> bool {
    match url.scheme() {
        "https" => {
            if !url.username().is_empty() || url.password().is_some() {
                return false;
            }
            let Some(host) = url.host_str() else {
                return false;
            };
            let lower = host.to_ascii_lowercase();
            if lower.is_empty()
                || lower == "localhost"
                || lower.ends_with(".localhost")
                || lower.ends_with(".local")
                || lower.ends_with(".internal")
            {
                return false;
            }
            true
        }
        "mailto" => url.path().eq_ignore_ascii_case(SUPPORT_EMAIL),
        _ => false,
    }
}

/// Central navigation gatekeeper for WebView2 `on_navigation` and `on_new_window`.
pub fn evaluate_navigation(url: &Url) -> NavigationDecision {
    if is_internal_tauri_origin(url) {
        return NavigationDecision::AllowInApp;
    }

    if is_external_auth_url(url) {
        return NavigationDecision::OpenInSystemBrowser;
    }

    if url.scheme() == "https" {
        if let Some(host) = url.host_str() {
            if is_trusted_daberha_host(host) {
                return NavigationDecision::AllowInApp;
            }
        }
        if is_safe_external_browser_url(url) {
            return NavigationDecision::OpenInSystemBrowser;
        }
        return NavigationDecision::Block;
    }

    if url.scheme() == "mailto" && is_safe_external_browser_url(url) {
        return NavigationDecision::OpenInSystemBrowser;
    }

    // Block http:, file:, javascript:, data:, vbscript:, smb:, ftp:, ms-msdt:, etc.
    NavigationDecision::Block
}

/// Strictly validates incoming `daberha://auth/callback?...` deep links from the system browser.
/// Rejects any URL containing tokens/passwords or malformed bridge codes.
pub fn parse_deep_link_callback(raw_uri: &str) -> DeepLinkAction {
    let trimmed = raw_uri.trim();
    if trimmed.is_empty() || trimmed.len() > 1024 {
        return DeepLinkAction::Reject("empty_or_oversized_uri");
    }

    let Ok(parsed) = Url::parse(trimmed) else {
        return DeepLinkAction::Reject("invalid_uri_syntax");
    };

    if parsed.scheme() != CUSTOM_SCHEME {
        return DeepLinkAction::Reject("unsupported_scheme");
    }

    if !parsed.username().is_empty() || parsed.password().is_some() {
        return DeepLinkAction::Reject("credentials_not_allowed_in_uri");
    }

    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    let path = parsed.path().trim_end_matches('/');
    if host != "auth" || path != "/callback" {
        return DeepLinkAction::Reject("unsupported_deep_link_route");
    }

    let mut code: Option<String> = None;
    let mut status: Option<String> = None;
    let mut error_code: Option<String> = None;
    let mut return_to: Option<String> = None;

    for (k, v) in parsed.query_pairs() {
        match k.as_ref() {
            // Explicitly reject any attempt to smuggle access/refresh tokens or passwords in deep links
            "token" | "access_token" | "refresh_token" | "id_token" | "password" | "secret" => {
                return DeepLinkAction::Reject("forbidden_sensitive_query_param");
            }
            "code" => code = Some(v.to_string()),
            "status" => status = Some(v.to_ascii_lowercase()),
            "error" => error_code = Some(v.to_string()),
            "returnTo" => return_to = Some(v.to_string()),
            _ => {}
        }
    }

    let safe_return = sanitize_return_to(return_to.as_deref());
    let mut target = Url::parse(&format!("{PRODUCTION_ORIGIN}/auth/mobile-complete"))
        .expect("static production URL is valid");

    {
        let mut qp = target.query_pairs_mut();
        if let Some(st) = status.as_deref() {
            if st == "cancelled" || st == "canceled" {
                qp.append_pair("status", "cancelled");
            } else if st == "error" {
                qp.append_pair("status", "error");
                let clean_err: String = error_code
                    .as_deref()
                    .unwrap_or("auth_failed")
                    .chars()
                    .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                    .take(48)
                    .collect();
                qp.append_pair(
                    "error",
                    if clean_err.is_empty() {
                        "auth_failed"
                    } else {
                        &clean_err
                    },
                );
            } else {
                return DeepLinkAction::Reject("unsupported_status_value");
            }
        } else if let Some(raw_code) = code.as_deref() {
            let lower_code = raw_code.trim().to_ascii_lowercase();
            if !is_valid_bridge_code(&lower_code) {
                return DeepLinkAction::Reject("invalid_bridge_code_format");
            }
            qp.append_pair("code", &lower_code);
        } else {
            return DeepLinkAction::Reject("missing_code_or_status");
        }

        if safe_return != "/" {
            qp.append_pair("returnTo", &safe_return);
        }
        qp.append_pair("client", "windows");
    }

    DeepLinkAction::NavigateToAuthComplete(target.to_string())
}

/// Parses basic `MAJOR.MINOR.PATCH` semantic versions for safe non-forced update checks.
pub fn parse_semver(version: &str) -> Option<(u64, u64, u64)> {
    let base = version.trim().trim_start_matches('v').split('-').next()?;
    let mut parts = base.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

/// Returns true only when `candidate` is strictly newer than `current`.
pub fn is_newer_version(current: &str, candidate: &str) -> bool {
    match (parse_semver(current), parse_semver(candidate)) {
        (Some(c), Some(n)) => n > c,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_daberha_https_and_internal_tauri_urls() {
        let live = Url::parse("https://daberha-ai.ai.studio/tools/chat").unwrap();
        assert_eq!(evaluate_navigation(&live), NavigationDecision::AllowInApp);

        let local = Url::parse("http://tauri.localhost/offline.html").unwrap();
        assert_eq!(evaluate_navigation(&local), NavigationDecision::AllowInApp);
    }

    #[test]
    fn routes_google_oauth_and_desktop_auth_to_system_browser() {
        let auth_launch =
            Url::parse("https://daberha-ai.ai.studio/auth/mobile-google?mode=google&from=desktop")
                .unwrap();
        assert_eq!(
            evaluate_navigation(&auth_launch),
            NavigationDecision::OpenInSystemBrowser
        );

        let google = Url::parse("https://accounts.google.com/o/oauth2/v2/auth").unwrap();
        assert_eq!(
            evaluate_navigation(&google),
            NavigationDecision::OpenInSystemBrowser
        );
    }

    #[test]
    fn blocks_dangerous_and_insecure_protocols() {
        for bad in [
            "http://daberha-ai.ai.studio/",
            "file:///C:/Windows/System32/cmd.exe",
            "javascript:alert(1)",
            "data:text/html,<script>alert(1)</script>",
            "ms-msdt:/id",
            "https://user:pass@example.com/",
            "https://localhost:8080/admin",
        ] {
            let parsed = Url::parse(bad).unwrap();
            assert_eq!(
                evaluate_navigation(&parsed),
                NavigationDecision::Block,
                "Expected Block for {bad}"
            );
        }
    }

    #[test]
    fn allows_safe_external_https_and_support_mailto() {
        let ext = Url::parse("https://github.com/tauri-apps/tauri").unwrap();
        assert_eq!(
            evaluate_navigation(&ext),
            NavigationDecision::OpenInSystemBrowser
        );

        let support = Url::parse("mailto:daberha.ai.support@gmail.com").unwrap();
        assert_eq!(
            evaluate_navigation(&support),
            NavigationDecision::OpenInSystemBrowser
        );

        let random_mailto = Url::parse("mailto:attacker@evil.example").unwrap();
        assert_eq!(
            evaluate_navigation(&random_mailto),
            NavigationDecision::Block
        );
    }

    #[test]
    fn validates_deep_link_callback_and_blocks_tokens_or_open_redirects() {
        let code = "a".repeat(64);
        let ok = parse_deep_link_callback(&format!(
            "daberha://auth/callback?code={code}&returnTo=%2Fworkspace"
        ));
        assert_eq!(
            ok,
            DeepLinkAction::NavigateToAuthComplete(format!(
                "https://daberha-ai.ai.studio/auth/mobile-complete?code={code}&returnTo=%2Fworkspace&client=windows"
            ))
        );

        // Open redirect attempt gets sanitized to /
        let open_redir = parse_deep_link_callback(&format!(
            "daberha://auth/callback?code={code}&returnTo=//evil.com"
        ));
        assert_eq!(
            open_redir,
            DeepLinkAction::NavigateToAuthComplete(format!(
                "https://daberha-ai.ai.studio/auth/mobile-complete?code={code}&client=windows"
            ))
        );

        // Cancelled status
        let cancelled = parse_deep_link_callback("daberha://auth/callback?status=cancelled");
        assert_eq!(
            cancelled,
            DeepLinkAction::NavigateToAuthComplete(
                "https://daberha-ai.ai.studio/auth/mobile-complete?status=cancelled&client=windows"
                    .to_string()
            )
        );

        // Rejects leaked access_token in URL
        let leaked = parse_deep_link_callback(&format!(
            "daberha://auth/callback?code={code}&access_token=secret123"
        ));
        assert_eq!(
            leaked,
            DeepLinkAction::Reject("forbidden_sensitive_query_param")
        );

        // Rejects malformed short code
        let short = parse_deep_link_callback("daberha://auth/callback?code=12345");
        assert_eq!(short, DeepLinkAction::Reject("invalid_bridge_code_format"));
    }

    #[test]
    fn compares_semver_cleanly_for_future_updates() {
        assert!(is_newer_version("1.0.0", "1.0.1"));
        assert!(is_newer_version("1.0.0", "1.1.0"));
        assert!(!is_newer_version("1.0.0", "1.0.0"));
        assert!(!is_newer_version("1.1.0", "1.0.9"));
    }
}
