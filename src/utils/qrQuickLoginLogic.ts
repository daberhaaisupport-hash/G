/**
 * DABERHA Quick Login — Pure Domain Logic & Security Validation
 *
 * Shared, side-effect-free logic used by both client UI and Express server:
 * - Strictly 60-second single-use QR challenges.
 * - QR payload encodes ONLY a safe origin approval URL containing an opaque 256-bit challenge ID.
 * - NEVER embeds passwords, session cookies, access tokens, poll secrets, or claim tokens in QR codes.
 * - Classifies requesting devices cleanly (Android TV / Mobile / Tablet / Desktop) and masks IPs.
 */

import { isAndroidTvServerRequest } from './androidTvAuthLogic.ts';

export const QR_CHALLENGE_TTL_MS = 60_000; // Strictly 60 seconds
export const QR_CHALLENGE_TTL_SECONDS = 60;
export const QR_APPROVED_CLAIM_GRACE_MS = 20_000; // Short window for target device to complete right after approval
export const QR_MAX_POLL_REQUESTS_PER_CHALLENGE = 60;

export const QR_APPROVE_PATH = '/auth/qr-approve';
export const QR_SCAN_PATH = '/auth/qr-scan';

export const QR_HEX_TOKEN_REGEX = /^[a-f0-9]{64}$/;
export const QR_VERIFY_CODE_REGEX = /^\d{3}-\d{3}$/;

export type QrDeviceCategory = 'android_tv' | 'mobile' | 'tablet' | 'desktop';

export type QrChallengeLifecycleStatus =
  | 'pending'
  | 'scanned'
  | 'approved'
  | 'claim_issued'
  | 'rejected'
  | 'expired';

export type QrClientPollStatus =
  | 'waiting_scan'
  | 'scanned'
  | 'approved'
  | 'rejected'
  | 'expired'
  | 'failed';

export interface QrDeviceSummary {
  category: QrDeviceCategory;
  deviceLabel: string;
  osName: string;
  browserName: string;
  ipMasked: string;
}

export function isValidQrHexToken(value: unknown): value is string {
  return typeof value === 'string' && QR_HEX_TOKEN_REGEX.test(value.trim().toLowerCase());
}

export function normalizeQrHexToken(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim().toLowerCase();
  return QR_HEX_TOKEN_REGEX.test(clean) ? clean : null;
}

export function formatQrVerifyCode(sixDigits: string): string {
  const clean = String(sixDigits || '').replace(/\D/g, '').slice(0, 6).padStart(6, '0');
  return `${clean.slice(0, 3)}-${clean.slice(3, 6)}`;
}

/**
 * Normalizes a manually entered 6-digit DABERHA Quick Login code.
 * Supports ASCII digits, Arabic-Indic (٠-٩), Extended Arabic-Indic/Persian (۰-۹),
 * optional hyphens/dashes/spaces (e.g. "580-562", "580 562", "580562", "٥٨٠-٥٦٢"),
 * and strips invisible bidi control characters.
 */
export function normalizeQrManualCode(
  value: unknown
): { digits: string; formatted: string } | null {
  if (typeof value !== 'string') return null;
  // Convert Arabic-Indic (U+0660..U+0669) and Extended Arabic-Indic/Persian (U+06F0..U+06F9) digits
  const ascii = value
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    // Strip invisible directional marks, whitespace, and dash separators
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\s\-–—_]/g, '');

  if (!/^\d{6}$/.test(ascii)) {
    return null;
  }
  return {
    digits: ascii,
    formatted: `${ascii.slice(0, 3)}-${ascii.slice(3, 6)}`,
  };
}

export function computeQrRemainingSeconds(expiresAtMs: number, nowMs: number = Date.now()): number {
  if (!Number.isFinite(expiresAtMs)) return 0;
  return Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000));
}

export function isSafeQrOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Builds the ONLY string encoded inside a DABERHA Quick Login QR code:
 * `<origin>/auth/qr-approve?c=<64-hex-challengeId>`
 * Strictly forbids embedding tokens, cookies, passwords, or poll secrets.
 */
export function buildQrApprovalUrl(origin: string, challengeId: string): string {
  const cleanId = normalizeQrHexToken(challengeId);
  if (!cleanId) {
    throw new Error('Invalid QR challenge identifier');
  }
  if (!isSafeQrOrigin(origin)) {
    throw new Error('Unsafe origin for QR approval URL');
  }
  const normalizedOrigin = origin.replace(/\/+$/, '');
  return `${normalizedOrigin}${QR_APPROVE_PATH}?c=${cleanId}`;
}

/**
 * Verifies that a QR payload string adheres strictly to the DABERHA Quick Login contract
 * and NEVER contains sensitive secrets, cookies, JWTs, or unexpected query parameters.
 */
export function assertQrPayloadContainsNoSecrets(qrPayload: string): boolean {
  if (!qrPayload || typeof qrPayload !== 'string') return false;
  const lowered = qrPayload.toLowerCase();
  const forbiddenFragments = [
    'password',
    'passwd',
    'cookie',
    'session',
    'bearer',
    'access_token',
    'id_token',
    'refresh_token',
    'pollsecret',
    'claimtoken',
    'eyj', // JWT header prefix
  ];
  for (const frag of forbiddenFragments) {
    if (lowered.includes(frag)) return false;
  }
  try {
    const url = new URL(qrPayload);
    if (!isSafeQrOrigin(url.origin)) return false;
    if (url.pathname.replace(/\/+$/, '') !== QR_APPROVE_PATH) return false;
    const keys = Array.from(url.searchParams.keys());
    if (keys.length !== 1 || keys[0] !== 'c') return false;
    return isValidQrHexToken(url.searchParams.get('c'));
  } catch {
    return false;
  }
}

export type ExtractQrScanResult =
  | { ok: true; challengeId: string }
  | { ok: false; reason: 'empty' | 'untrusted_origin' | 'invalid_format' };

export type ParseQrManualOrScanResult =
  | { ok: true; kind: 'challenge'; challengeId: string }
  | { ok: true; kind: 'manual_code'; digits: string; formatted: string }
  | { ok: false; reason: 'empty' | 'untrusted_origin' | 'invalid_format' };

/**
 * Parses a scanned QR string or pasted DABERHA Quick Login URL / challenge ID.
 * Rejects javascript:, data:, and foreign origins when `expectedOrigin` is specified.
 */
export function extractQrChallengeIdFromScan(
  rawInput: unknown,
  expectedOrigin?: string | null
): ExtractQrScanResult {
  if (typeof rawInput !== 'string') {
    return { ok: false, reason: 'empty' };
  }
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, reason: 'empty' };
  }

  // Allow direct 64-hex challenge ID (manual paste fallback)
  const directToken = normalizeQrHexToken(trimmed);
  if (directToken) {
    return { ok: true, challengeId: directToken };
  }

  // Reject dangerous URI schemes explicitly
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    return { ok: false, reason: 'invalid_format' };
  }

  try {
    const parsed = new URL(trimmed);
    const scheme = parsed.protocol.toLowerCase();
    const isDaberhaQrCustomScheme =
      (scheme === 'daberha:' || scheme === 'ai.daberha.ios:') &&
      ((parsed.host.toLowerCase() === 'qr-approve' && parsed.pathname.replace(/\/+$/, '') === '') ||
        (parsed.host.toLowerCase() === 'auth' && parsed.pathname.replace(/\/+$/, '') === '/qr-approve'));

    if (isDaberhaQrCustomScheme) {
      const challengeId = normalizeQrHexToken(parsed.searchParams.get('c'));
      if (!challengeId) {
        return { ok: false, reason: 'invalid_format' };
      }
      return { ok: true, challengeId };
    }

    if (!isSafeQrOrigin(parsed.origin)) {
      return { ok: false, reason: 'untrusted_origin' };
    }
    if (expectedOrigin && isSafeQrOrigin(expectedOrigin)) {
      const expected = new URL(expectedOrigin);
      if (parsed.host.toLowerCase() !== expected.host.toLowerCase()) {
        return { ok: false, reason: 'untrusted_origin' };
      }
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (cleanPath !== QR_APPROVE_PATH) {
      return { ok: false, reason: 'invalid_format' };
    }
    const challengeId = normalizeQrHexToken(parsed.searchParams.get('c'));
    if (!challengeId) {
      return { ok: false, reason: 'invalid_format' };
    }
    return { ok: true, challengeId };
  } catch {
    return { ok: false, reason: 'invalid_format' };
  }
}

/**
 * Unified parser for the mobile QR scanner / manual entry box:
 * Accepts a 6-digit manual code (e.g. "580-562", "580562", "٥٨٠-٥٦٢"),
 * a DABERHA Quick Login approval URL (?c=... or ?code=...), or a 64-hex challenge ID.
 */
export function parseQrManualOrScanInput(
  rawInput: unknown,
  expectedOrigin?: string | null
): ParseQrManualOrScanResult {
  if (typeof rawInput !== 'string') {
    return { ok: false, reason: 'empty' };
  }
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, reason: 'empty' };
  }

  // 1. Check 6-digit manual numeric code first (supports hyphens, spaces, Arabic/Persian numerals)
  const manual = normalizeQrManualCode(trimmed);
  if (manual) {
    return { ok: true, kind: 'manual_code', digits: manual.digits, formatted: manual.formatted };
  }

  // 2. Check full QR approval URL or 64-hex challenge ID
  const scanRes = extractQrChallengeIdFromScan(trimmed, expectedOrigin);
  if (scanRes.ok) {
    return { ok: true, kind: 'challenge', challengeId: scanRes.challengeId };
  }

  // 3. Also accept official approval URL or daberha://qr-approve containing ?code=XXX-XXX
  if (!/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const scheme = parsed.protocol.toLowerCase();
      const isDaberhaQrCustomScheme =
        (scheme === 'daberha:' || scheme === 'ai.daberha.ios:') &&
        ((parsed.host.toLowerCase() === 'qr-approve' && parsed.pathname.replace(/\/+$/, '') === '') ||
          (parsed.host.toLowerCase() === 'auth' && parsed.pathname.replace(/\/+$/, '') === '/qr-approve'));

      if (isDaberhaQrCustomScheme) {
        const urlManual = normalizeQrManualCode(parsed.searchParams.get('code'));
        if (urlManual) {
          return {
            ok: true,
            kind: 'manual_code',
            digits: urlManual.digits,
            formatted: urlManual.formatted,
          };
        }
      } else if (isSafeQrOrigin(parsed.origin)) {
        if (expectedOrigin && isSafeQrOrigin(expectedOrigin)) {
          const expected = new URL(expectedOrigin);
          if (parsed.host.toLowerCase() !== expected.host.toLowerCase()) {
            return { ok: false, reason: 'untrusted_origin' };
          }
        }
        if (parsed.pathname.replace(/\/+$/, '') === QR_APPROVE_PATH) {
          const urlManual = normalizeQrManualCode(parsed.searchParams.get('code'));
          if (urlManual) {
            return {
              ok: true,
              kind: 'manual_code',
              digits: urlManual.digits,
              formatted: urlManual.formatted,
            };
          }
        }
      }
    } catch {
      // ignore — fall through to scanRes error
    }
  }

  return scanRes;
}

export function maskIpAddress(ipAddress?: string | null): string {
  if (!ipAddress || typeof ipAddress !== 'string') return 'Unknown';
  const clean = ipAddress.trim().replace(/^::ffff:/i, '');
  if (!clean || clean === 'unknown') return 'Unknown';
  if (clean === '::1' || clean === '127.0.0.1') return 'Local Network';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) {
    const parts = clean.split('.');
    return `${parts[0]}.${parts[1]}.*.*`;
  }
  if (clean.includes(':')) {
    const parts = clean.split(':').filter(Boolean);
    return parts.length >= 2 ? `${parts[0]}:${parts[1]}:*:*` : 'IPv6 Network';
  }
  return 'Protected Network';
}

export function parseRequestingDeviceMetadata(
  userAgent?: string | null,
  clientHeader?: string | null,
  ipAddress?: string | null
): QrDeviceSummary {
  const ua = typeof userAgent === 'string' ? userAgent : '';
  const isTv = isAndroidTvServerRequest(ua, clientHeader);

  let category: QrDeviceCategory = 'desktop';
  if (isTv) {
    category = 'android_tv';
  } else if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
    category = 'tablet';
  } else if (/Mobile|iPhone|iPod|Android/i.test(ua)) {
    category = 'mobile';
  }

  let osName = 'Unknown OS';
  if (isTv) {
    if (/FireTV|AFT/i.test(ua)) osName = 'Fire TV';
    else if (/BRAVIA/i.test(ua)) osName = 'Sony Android TV';
    else if (/SHIELD/i.test(ua)) osName = 'NVIDIA Shield TV';
    else if (/MIBOX|MiTV/i.test(ua)) osName = 'Xiaomi Android TV';
    else if (/Chromecast|GoogleTV/i.test(ua)) osName = 'Google TV';
    else osName = 'Android TV';
  } else if (/Windows NT/i.test(ua)) {
    osName = 'Windows';
  } else if (/Mac OS X|Macintosh/i.test(ua) && !/iPhone|iPad|iPod/i.test(ua)) {
    osName = 'macOS';
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    osName = /iPad/i.test(ua) ? 'iPadOS' : 'iOS';
  } else if (/Android/i.test(ua)) {
    osName = 'Android';
  } else if (/Linux/i.test(ua)) {
    osName = 'Linux';
  }

  let browserName = 'Browser';
  if (/DaberhaAndroidApp\//i.test(ua) || /DaberhaIosApp\//i.test(ua)) browserName = 'DABERHA App';
  else if (/TVBro/i.test(ua)) browserName = 'TV Bro';
  else if (/Downloader/i.test(ua)) browserName = 'Downloader';
  else if (/Edg\//i.test(ua)) browserName = 'Microsoft Edge';
  else if (/OPR\/|Opera/i.test(ua)) browserName = 'Opera';
  else if (/Firefox\//i.test(ua)) browserName = 'Firefox';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browserName = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browserName = 'Safari';

  const deviceLabel = `${osName} · ${browserName}`;
  return {
    category,
    deviceLabel,
    osName,
    browserName,
    ipMasked: maskIpAddress(ipAddress),
  };
}
