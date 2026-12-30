# DABERHA AI Desktop — Official Windows Application (v1.0.0)

Official desktop client for **DABERHA AI** built with **Tauri 2**, **Rust**, and **Microsoft Edge WebView2** for **Windows 10 / Windows 11 (x64)**.

## Metadata
- **Product Name:** DABERHA AI
- **Application Name:** DABERHA AI Desktop
- **Version:** `1.0.0`
- **Identifier:** `ai.daberha.desktop`
- **Platform:** Windows x64 (Windows 10 64-bit / Windows 11 and newer)
- **Publisher:** DABERHA AI
- **Website:** https://daberha-ai.ai.studio/
- **Support:** daberha.ai.support@gmail.com

## Architecture & Security Highlights
- Uses the live DABERHA AI platform (`https://daberha-ai.ai.studio/`) directly inside a persistent WebView2 profile (`%LOCALAPPDATA%\DABERHA AI Desktop\WebView2`) — preserving all accounts, chats, subscriptions, RTL/LTR languages, models, Super Agent, API Center, and Admin Panel without duplicating backend logic or bundling any API keys.
- **Google OAuth & External Auth Bridge:** Routes `/auth/mobile-google` and Google OAuth flows to the user's system browser and returns via `daberha://auth/callback?code=<single-use-64-hex>&returnTo=<safe-path>` with strict Rust URL validation and single-instance window focus.
- **Zero Secrets in Client:** No API keys, no database credentials, and no admin credentials exist anywhere in the desktop package.
- **HTTPS-Only & Strict Navigation Policy:** Blocks `file:`, `javascript:`, `data:`, `vbscript:`, `ms-msdt:`, and unencrypted `http:` URLs.
- **Per-User Installation:** Installs into `%LOCALAPPDATA%\Programs\DABERHA AI Desktop` without requiring Administrator privileges.
- **Signed HTTPS Auto-Updater:** Checks `https://daberha-ai.ai.studio/api/public/windows-release/latest.json` with Ed25519 minisign signature verification (non-forced).

## Authenticode Status
- Version `1.0.0` is built cleanly without fake/self-signed certificates and without altering Windows Defender or SmartScreen.
- When a trusted EV/OV Authenticode certificate is provisioned, sign using `windows-app/scripts/sign-authenticode.ps1`.
