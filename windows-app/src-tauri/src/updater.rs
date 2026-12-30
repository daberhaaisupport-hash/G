//! DABERHA AI Desktop — Signed HTTPS Auto-Update Checker (Ed25519 Minisign + Native Windows WinHTTP TLS)
//!
//! Security properties:
//! - HTTPS-only update channel (`https://daberha-ai.ai.studio/api/public/windows-release/latest.json`)
//! - Native Windows OS TLS certificate verification via WinHTTP (never disables SSL/TLS validation)
//! - Cryptographic Ed25519 minisign signature verification against the embedded public key
//! - Strict download URL allowlist (must point to `https://daberha-ai.ai.studio/...`)
//! - Non-forced updates by default; only marks `security_critical` updates as urgent
//! - Never silently downloads or executes untrusted binaries

use minisign_verify::{PublicKey, Signature};
use serde::{Deserialize, Serialize};
use url::Url;

use crate::url_security::{is_newer_version, is_trusted_daberha_host};

pub const CURRENT_APP_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const UPDATE_MANIFEST_HOST: &str = "daberha-ai.ai.studio";
pub const UPDATE_MANIFEST_PATH: &str = "/api/public/windows-release/latest.json";

/// Official DABERHA AI Ed25519 minisign public key (public verification key only — private key is never bundled)
pub const UPDATER_MINISIGN_PUBKEY_TEXT: &str =
    "untrusted comment: minisign public key: A1241DB04C8D78A5\nRWSleI1MsB0koRLzOaYBH8LcBMaxhLohfFBG8MC3ZgucVBdyGOBUuFLN\n";

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct WindowsPlatformUpdateEntry {
    pub url: String,
    pub sha256: String,
    pub signature: Option<String>,
    pub size_bytes: Option<u64>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct UpdateManifest {
    pub version: String,
    pub notes: String,
    pub pub_date: String,
    #[serde(default)]
    pub security_critical: bool,
    pub manifest_signature: Option<String>,
    pub platforms: std::collections::HashMap<String, WindowsPlatformUpdateEntry>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct VerifiedUpdateNotice {
    pub current_version: String,
    pub latest_version: String,
    pub notes: String,
    pub pub_date: String,
    pub download_url: String,
    pub sha256: String,
    pub security_critical: bool,
    pub signature_verified: bool,
}

/// Canonical signing payload for `latest.json` verification (`version|pub_date|url|sha256|security_critical`).
pub fn canonical_update_signing_payload(
    version: &str,
    pub_date: &str,
    url: &str,
    sha256: &str,
    security_critical: bool,
) -> String {
    format!(
        "daberha-desktop-update-v1|{}|{}|{}|{}|{}",
        version.trim(),
        pub_date.trim(),
        url.trim(),
        sha256.trim().to_ascii_lowercase(),
        if security_critical { "1" } else { "0" }
    )
}

/// Verifies an Ed25519 minisign signature over `payload` using the embedded public key.
pub fn verify_minisign_payload(payload: &[u8], signature_text: &str) -> bool {
    let Ok(pk) = PublicKey::decode(UPDATER_MINISIGN_PUBKEY_TEXT) else {
        return false;
    };
    let Ok(sig) = Signature::decode(signature_text) else {
        return false;
    };
    pk.verify(payload, &sig, false).is_ok()
}

/// Validates a parsed update manifest against HTTPS origin, SHA-256 format, SemVer, and Ed25519 signature.
pub fn evaluate_update_manifest(
    current_version: &str,
    manifest: &UpdateManifest,
) -> Option<VerifiedUpdateNotice> {
    if !is_newer_version(current_version, &manifest.version) {
        return None;
    }

    let entry = manifest.platforms.get("windows-x86_64")?;
    let parsed_url = Url::parse(entry.url.trim()).ok()?;
    if parsed_url.scheme() != "https" {
        return None;
    }
    let host = parsed_url.host_str()?;
    if !is_trusted_daberha_host(host) {
        return None;
    }

    let clean_sha = entry.sha256.trim().to_ascii_lowercase();
    if clean_sha.len() != 64 || !clean_sha.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        return None;
    }

    let sig_text = manifest
        .manifest_signature
        .as_deref()
        .or(entry.signature.as_deref())?;

    let canonical = canonical_update_signing_payload(
        &manifest.version,
        &manifest.pub_date,
        parsed_url.as_str(),
        &clean_sha,
        manifest.security_critical,
    );

    if !verify_minisign_payload(canonical.as_bytes(), sig_text) {
        return None;
    }

    Some(VerifiedUpdateNotice {
        current_version: current_version.to_string(),
        latest_version: manifest.version.clone(),
        notes: manifest.notes.clone(),
        pub_date: manifest.pub_date.clone(),
        download_url: parsed_url.to_string(),
        sha256: clean_sha,
        security_critical: manifest.security_critical,
        signature_verified: true,
    })
}

/// Performs an HTTPS GET request using Windows native WinHTTP (OS TLS verification, zero SSL bypass).
#[cfg(target_os = "windows")]
pub fn fetch_update_manifest_https() -> Option<String> {
    use windows_sys::Win32::Networking::WinHttp::*;

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    unsafe {
        let ua = to_wide("DaberhaDesktopApp/1.0.0");
        let h_session = WinHttpOpen(
            ua.as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            std::ptr::null(),
            std::ptr::null(),
            0,
        );
        if h_session.is_null() {
            return None;
        }

        let host = to_wide(UPDATE_MANIFEST_HOST);
        let h_connect = WinHttpConnect(h_session, host.as_ptr(), 443, 0);
        if h_connect.is_null() {
            WinHttpCloseHandle(h_session);
            return None;
        }

        let verb = to_wide("GET");
        let path = to_wide(UPDATE_MANIFEST_PATH);
        let h_request = WinHttpOpenRequest(
            h_connect,
            verb.as_ptr(),
            path.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            WINHTTP_FLAG_SECURE,
        );
        if h_request.is_null() {
            WinHttpCloseHandle(h_connect);
            WinHttpCloseHandle(h_session);
            return None;
        }

        let sent = WinHttpSendRequest(
            h_request,
            std::ptr::null(),
            0,
            std::ptr::null(),
            0,
            0,
            0,
        );
        let mut body = Vec::new();
        if sent != 0 && WinHttpReceiveResponse(h_request, std::ptr::null_mut()) != 0 {
            const MAX_MANIFEST_BYTES: usize = 64 * 1024;
            loop {
                let mut avail: u32 = 0;
                if WinHttpQueryDataAvailable(h_request, &mut avail) == 0 || avail == 0 {
                    break;
                }
                let to_read = (avail as usize).min(MAX_MANIFEST_BYTES.saturating_sub(body.len()));
                if to_read == 0 {
                    break;
                }
                let mut chunk = vec![0u8; to_read];
                let mut read: u32 = 0;
                if WinHttpReadData(
                    h_request,
                    chunk.as_mut_ptr() as *mut core::ffi::c_void,
                    to_read as u32,
                    &mut read,
                ) == 0
                    || read == 0
                {
                    break;
                }
                body.extend_from_slice(&chunk[..read as usize]);
                if body.len() >= MAX_MANIFEST_BYTES {
                    break;
                }
            }
        }

        WinHttpCloseHandle(h_request);
        WinHttpCloseHandle(h_connect);
        WinHttpCloseHandle(h_session);

        String::from_utf8(body).ok()
    }
}

#[cfg(not(target_os = "windows"))]
pub fn fetch_update_manifest_https() -> Option<String> {
    None
}

pub fn check_for_verified_update() -> Option<VerifiedUpdateNotice> {
    let raw_json = fetch_update_manifest_https()?;
    let manifest: UpdateManifest = serde_json::from_str(&raw_json).ok()?;
    evaluate_update_manifest(CURRENT_APP_VERSION, &manifest)
}
