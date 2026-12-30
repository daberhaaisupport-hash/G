# DABERHA AI — Native iOS Application (iPhone & iPad)

Standalone native iOS application for **DABERHA AI** (`https://daberha-ai.ai.studio/`), built with SwiftUI + UIKit `WKWebView` for iOS 15+, without modifying the web production deployment, database, API keys, or Android app.

## Build Specifications
- **App Name**: `DABERHA AI`
- **Bundle Identifier**: `ai.daberha.ios`
- **Version**: `1.0.0` (Build `1`)
- **Minimum iOS**: `15.0` (Universal iPhone & iPad, Split View & Slide Over supported)
- **Build Configuration**: `Release`
- **Output Artifact**: `DABERHA-AI.ipa`

## Included Native Capabilities
1. **Full Live DABERHA AI Platform**: Preserves login/registration, chats, conversation history, subscriptions, **DABERHA WALLET**, **Daily Streak & Rewards**, and all 7,867+ languages with automatic **RTL / LTR** support.
2. **Google OAuth & External Login (`ASWebAuthenticationSession` + Custom URL Schemes)**:
   - Automatically intercepts `/auth/mobile-google`, `accounts.google.com`, and Firebase `/__/auth/handler` inside `WKWebView` (without interfering with Firebase's hidden `/__/auth/iframe`) and opens Apple's official `ASWebAuthenticationSession` (preventing Google's `403 disallowed_useragent` block).
   - Registered Custom URL Schemes: `daberha://auth/callback` and `ai.daberha.ios://auth/callback` (operational out-of-the-box with zero live website changes).
   - Universal Links (`applinks:daberha-ai.ai.studio`) are intentionally **disabled by default** until `https://daberha-ai.ai.studio/.well-known/apple-app-site-association` is hosted and Associated Domains is enabled on your Apple Provisioning Profile (`enable_associated_domains: true` in GitHub Actions).
3. **Camera, Photo Library & File Uploads / Downloads**:
   - Origin-gated iOS 15+ `WKUIDelegate` camera & microphone permissions with Arabic/English Settings prompts.
   - Native file uploads (`<input type="file">`) and safe file downloads (`WKDownloadDelegate` -> native iOS Share / Save to Files sheet).
4. **Voice Conversations & Microphone (`SpeechRecognitionBridge`)**:
   - Origin-gated Apple `SFSpeechRecognizer` + `AVAudioEngine` bridged to W3C `SpeechRecognition` / `webkitSpeechRecognition` for Arabic, English, and multilingual voice chat.
5. **Notifications Ready (`NotificationBridge`)**:
   - `UNUserNotificationCenter` + APNs token bridge ready once Push Notifications capability is enabled in your Apple Provisioning Profile.
6. **Zero White Screens & Offline Auto-Recovery**:
   - Native `LaunchScreen.storyboard` + dark obsidian (`#070B16`) & calm sky-blue (`#38BDF8`) branding + `NWPathMonitor` offline banner & recovery screen with automatic reconnect.
7. **Security First**:
   - Zero hardcoded API keys, credentials, or signing certificates in the codebase.
   - Strict HTTPS-only ATS (`NSAllowsArbitraryLoads = false`), origin-gated JS bridges, 64-hex auth code validation, and open-redirect/loop sanitization (`UrlSecurityPolicy`).

---

## Building Signed `DABERHA-AI.ipa` via GitHub Actions (macOS Runner)

Because Apple requires **macOS + Xcode + Apple Distribution Certificate** to compile and cryptographically sign an `.ipa`, run the included workflow **`.github/workflows/build-ios-ipa.yml`** on GitHub's `macos-15` runner:

### 1. Configure Repository Secrets (Settings -> Secrets and variables -> Actions)
| Secret Name | Description |
| :--- | :--- |
| `IOS_CERTIFICATE_BASE64` | Base64-encoded Apple Distribution `.p12` certificate (`base64 -i distribution.p12 \| pbcopy`) |
| `IOS_CERTIFICATE_PASSWORD` | Export password of the `.p12` certificate |
| `IOS_PROVISIONING_PROFILE_BASE64` | Base64-encoded `.mobileprovision` profile matching Bundle ID `ai.daberha.ios` |
| `IOS_TEAM_ID` | Your 10-character Apple Developer Team ID |
| `IOS_SIGNING_IDENTITY` *(optional)* | Defaults to `Apple Distribution` |

### 2. Trigger the Workflow
1. Open GitHub -> **Actions** -> **Build & Sign DABERHA AI iOS IPA (1.0.0)** -> **Run workflow**.
2. Choose `export_method`:
   - `ad-hoc` — Install directly onto registered iPhone/iPad devices.
   - `app-store-connect` — Upload to TestFlight / Apple App Store.
   - `enterprise` — Internal enterprise distribution.
3. Download **`DABERHA-AI.ipa`**, **`SHA256SUMS.txt`**, and **`DABERHA_IOS_BUILD_REPORT.txt`** from the workflow artifacts.

---

## Local Build on macOS (Xcode 15+)
```bash
APPLE_TEAM_ID="YOUR_TEAM_ID" \
PROVISIONING_PROFILE_NAME="DABERHA AI AdHoc" \
EXPORT_METHOD="ad-hoc" \
./ios-app/scripts/build-ipa.sh
```
The signed & verified IPA will be output to `ios-app/dist-artifacts/DABERHA-AI.ipa`.
