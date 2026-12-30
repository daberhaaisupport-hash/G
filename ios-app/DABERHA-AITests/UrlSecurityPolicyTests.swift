import XCTest
@testable import DABERHA_AI

final class UrlSecurityPolicyTests: XCTestCase {
    private let primaryOrigin = URL(string: "https://daberha-ai.ai.studio/")!
    private let primaryHost = "daberha-ai.ai.studio"
    private let validCode = String(repeating: "a1b2c3d4", count: 8) // 64 hex chars

    func testTrustedHostsStayInAppAndExternalHttpsOpensBrowser() {
        let home = URL(string: "https://daberha-ai.ai.studio/tools/chat")!
        XCTAssertEqual(
            UrlSecurityPolicy.evaluateNavigation(url: home, primaryOrigin: primaryOrigin),
            .loadInApp
        )

        let wallet = URL(string: "https://daberha-ai.ai.studio/wallet")!
        XCTAssertEqual(
            UrlSecurityPolicy.evaluateNavigation(url: wallet, primaryOrigin: primaryOrigin),
            .loadInApp
        )

        let external = URL(string: "https://www.tiktok.com/@daberha")!
        XCTAssertEqual(
            UrlSecurityPolicy.evaluateNavigation(url: external, primaryOrigin: primaryOrigin),
            .openExternalBrowser
        )

        let mailto = URL(string: "mailto:daberha.ai.support@gmail.com")!
        XCTAssertEqual(
            UrlSecurityPolicy.evaluateNavigation(url: mailto, primaryOrigin: primaryOrigin),
            .openExternalBrowser
        )
    }

    func testBlocksCleartextJavascriptFileDataAndCredentials() {
        let blocked = [
            "http://daberha-ai.ai.studio/",
            "javascript:alert(1)",
            "file:///etc/passwd",
            "data:text/html,<script>alert(1)</script>",
            "https://user:pass@daberha-ai.ai.studio/"
        ]
        for raw in blocked {
            XCTAssertEqual(
                UrlSecurityPolicy.evaluateNavigation(url: URL(string: raw), primaryOrigin: primaryOrigin),
                .block,
                "Expected URL to be blocked: \(raw)"
            )
        }
    }

    func testInterceptsGoogleAndFirebaseOAuthIntoExternalAuthSession() {
        let mobileGoogle = URL(string: "https://daberha-ai.ai.studio/auth/mobile-google?mode=google")!
        if case .openExternalAuthSession(let launch) = UrlSecurityPolicy.evaluateNavigation(
            url: mobileGoogle,
            primaryOrigin: primaryOrigin,
            currentPagePath: "/wallet"
        ) {
            XCTAssertEqual(launch.host, "daberha-ai.ai.studio")
            XCTAssertEqual(launch.path, "/auth/mobile-google")
            XCTAssertTrue(launch.absoluteString.contains("from=ios"))
            XCTAssertTrue(launch.absoluteString.contains("returnTo=%2Fwallet"))
        } else {
            XCTFail("Expected /auth/mobile-google to normalize to from=ios and open ASWebAuthenticationSession")
        }

        let accountsGoogle = URL(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        let decision = UrlSecurityPolicy.evaluateNavigation(
            url: accountsGoogle,
            primaryOrigin: primaryOrigin,
            currentPagePath: "/dashboard"
        )
        if case .openExternalAuthSession(let launch) = decision {
            XCTAssertEqual(launch.host, "daberha-ai.ai.studio")
            XCTAssertEqual(launch.path, "/auth/mobile-google")
            XCTAssertTrue(launch.absoluteString.contains("from=ios"))
            XCTAssertTrue(launch.absoluteString.contains("returnTo=%2Fdashboard"))
        } else {
            XCTFail("Expected accounts.google.com to route to ASWebAuthenticationSession")
        }

        let firebaseHandler = URL(string: "https://demo-project.firebaseapp.com/__/auth/handler")!
        if case .openExternalAuthSession = UrlSecurityPolicy.evaluateNavigation(url: firebaseHandler, primaryOrigin: primaryOrigin) {
            // expected
        } else {
            XCTFail("Expected Firebase auth handler to route to ASWebAuthenticationSession")
        }

        // Hidden Firebase SDK iframe MUST NOT trigger ASWebAuthenticationSession on page boot
        let firebaseIframe = URL(string: "https://demo-project.firebaseapp.com/__/auth/iframe?apiKey=test")!
        XCTAssertEqual(
            UrlSecurityPolicy.evaluateNavigation(url: firebaseIframe, primaryOrigin: primaryOrigin, isMainFrame: false),
            .loadInApp
        )
        XCTAssertFalse(UrlSecurityPolicy.isEmbeddedBlockedOAuthURL(firebaseIframe))

        // Popup placeholder detection for Firebase window.open('about:blank')
        XCTAssertTrue(UrlSecurityPolicy.isPopupPlaceholderURL(nil))
        XCTAssertTrue(UrlSecurityPolicy.isPopupPlaceholderURL(URL(string: "about:blank")))
        XCTAssertFalse(UrlSecurityPolicy.isPopupPlaceholderURL(accountsGoogle))

        // Unsafe schemes remain blocked even inside subframes
        XCTAssertEqual(
            UrlSecurityPolicy.evaluateNavigation(url: URL(string: "javascript:alert(1)"), primaryOrigin: primaryOrigin, isMainFrame: false),
            .block
        )
        XCTAssertEqual(
            UrlSecurityPolicy.evaluateNavigation(url: URL(string: "http://example.com"), primaryOrigin: primaryOrigin, isMainFrame: false),
            .block
        )
    }

    func testSanitizesReturnToAgainstOpenRedirectsAndAuthLoops() {
        XCTAssertEqual(UrlSecurityPolicy.sanitizeReturnTo("/wallet"), "/wallet")
        XCTAssertEqual(UrlSecurityPolicy.sanitizeReturnTo("/tools/chat?mode=smart"), "/tools/chat?mode=smart")
        XCTAssertEqual(UrlSecurityPolicy.sanitizeReturnTo("https://evil.com/phish"), "/")
        XCTAssertEqual(UrlSecurityPolicy.sanitizeReturnTo("//evil.com"), "/")
        XCTAssertEqual(UrlSecurityPolicy.sanitizeReturnTo("/\\evil.com"), "/")
        XCTAssertEqual(UrlSecurityPolicy.sanitizeReturnTo("/auth/mobile-google"), "/")
        XCTAssertEqual(UrlSecurityPolicy.sanitizeReturnTo("/auth/mobile-complete"), "/")
        XCTAssertEqual(UrlSecurityPolicy.sanitizeReturnTo("/api/wallet/me"), "/")
        XCTAssertEqual(UrlSecurityPolicy.sanitizeReturnTo("javascript:alert(1)"), "/")
    }

    func testParsesCustomDeepLinksAndUniversalLinksStrictly() {
        let primaryDeepLink = URL(string: "daberha://auth/callback?code=\(validCode)&returnTo=%2Fwallet")!
        XCTAssertEqual(
            UrlSecurityPolicy.parseMobileAuthCallback(url: primaryDeepLink, primaryHost: primaryHost),
            .success(code: validCode, returnTo: "/wallet")
        )

        let completeURL = UrlSecurityPolicy.buildMobileCompleteURL(
            primaryOrigin: primaryOrigin,
            result: .success(code: validCode, returnTo: "/wallet")
        )
        XCTAssertTrue(completeURL.absoluteString.contains("from=ios"))
        XCTAssertTrue(completeURL.absoluteString.contains("code=\(validCode)"))

        let bundleDeepLink = URL(string: "ai.daberha.ios://auth/callback?code=\(validCode)&returnTo=%2Fdashboard")!
        XCTAssertEqual(
            UrlSecurityPolicy.parseMobileAuthCallback(url: bundleDeepLink, primaryHost: primaryHost),
            .success(code: validCode, returnTo: "/dashboard")
        )

        let universalLink = URL(string: "https://daberha-ai.ai.studio/auth/mobile-complete?code=\(validCode)")!
        XCTAssertEqual(
            UrlSecurityPolicy.parseMobileAuthCallback(url: universalLink, primaryHost: primaryHost),
            .success(code: validCode, returnTo: "/")
        )

        let cancelled = URL(string: "daberha://auth/callback?status=cancelled&returnTo=%2Fpricing")!
        XCTAssertEqual(
            UrlSecurityPolicy.parseMobileAuthCallback(url: cancelled, primaryHost: primaryHost),
            .cancelled(returnTo: "/pricing")
        )

        let invalidShortCode = URL(string: "daberha://auth/callback?code=short123")!
        XCTAssertEqual(
            UrlSecurityPolicy.parseMobileAuthCallback(url: invalidShortCode, primaryHost: primaryHost),
            .invalid
        )

        let spoofedUniversal = URL(string: "https://evil.example/auth/mobile-complete?code=\(validCode)")!
        XCTAssertNil(
            UrlSecurityPolicy.parseMobileAuthCallback(url: spoofedUniversal, primaryHost: primaryHost)
        )
    }

    func testParsesQrApproveDeepLinksAndValidatesNativeScanPayloads() {
        let customQr = URL(string: "daberha://qr-approve?c=\(validCode)")!
        XCTAssertEqual(
            UrlSecurityPolicy.parseQrApproveDeepLink(url: customQr, primaryHost: primaryHost),
            .challenge(id: validCode)
        )

        let bundleQr = URL(string: "ai.daberha.ios://qr-approve?code=580-562")!
        XCTAssertEqual(
            UrlSecurityPolicy.parseQrApproveDeepLink(url: bundleQr, primaryHost: primaryHost),
            .manualCode(formatted: "580-562")
        )

        let httpsQr = "https://daberha-ai.ai.studio/auth/qr-approve?c=\(validCode)"
        XCTAssertEqual(
            UrlSecurityPolicy.parseQrScanPayload(httpsQr, primaryHost: primaryHost),
            .challenge(id: validCode)
        )

        // Arabic-Indic numerals in manual code
        XCTAssertEqual(
            UrlSecurityPolicy.parseQrScanPayload("٥٨٠-٥٦٢", primaryHost: primaryHost),
            .manualCode(formatted: "580-562")
        )

        // Reject untrusted origins, dangerous schemes, and secret-bearing payloads
        XCTAssertNil(UrlSecurityPolicy.parseQrScanPayload("https://evil.example/auth/qr-approve?c=\(validCode)", primaryHost: primaryHost))
        XCTAssertNil(UrlSecurityPolicy.parseQrScanPayload("javascript:alert(1)", primaryHost: primaryHost))
        XCTAssertNil(UrlSecurityPolicy.parseQrScanPayload("https://daberha-ai.ai.studio/auth/qr-approve?c=\(validCode)&session=abc", primaryHost: primaryHost))
        XCTAssertNil(UrlSecurityPolicy.parseQrApproveDeepLink(url: URL(string: "daberha://qr-approve?c=not64hex")!, primaryHost: primaryHost))

        let builtApprove = UrlSecurityPolicy.buildQrApproveURL(
            primaryOrigin: primaryOrigin,
            target: .challenge(id: validCode)
        )
        XCTAssertEqual(builtApprove.absoluteString, "https://daberha-ai.ai.studio/auth/qr-approve?c=\(validCode)")
    }

    func testSanitizesSpeechLocaleAndDownloadFilenames() {
        XCTAssertEqual(UrlSecurityPolicy.normalizeSpeechLocaleIdentifier("ar-IQ"), "ar-IQ")
        XCTAssertEqual(UrlSecurityPolicy.normalizeSpeechLocaleIdentifier("en_US"), "en-US")
        XCTAssertEqual(UrlSecurityPolicy.sanitizeDownloadFileName("../../etc/passwd.pdf"), "___etc_passwd.pdf")
        XCTAssertEqual(UrlSecurityPolicy.sanitizeDownloadFileName("report 2026.docx"), "report 2026.docx")
    }
}
