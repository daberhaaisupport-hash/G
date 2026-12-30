/**
 * DABERHA AI — Pure Mobile APK Authentication Callback & Deep-Link Logic
 *
 * Shared across backend, web bridge views, and unit tests.
 * Prevents open redirects, redirect loops, malformed code injection, and white-screen dead ends.
 */

export const MOBILE_AUTH_CODE_REGEX = /^[a-f0-9]{64}$/;
export const DEFAULT_ANDROID_PACKAGE = 'ai.daberha.android';
export const ALLOWED_ANDROID_PACKAGES = [
  'ai.daberha.android',
  'ai.daberha.android.debug',
] as const;

const SHA256_COLON_REGEX = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const SHA256_PLAIN_64_REGEX = /^[0-9A-F]{64}$/;

const LOOP_BLOCKED_PREFIXES = [
  '/auth/mobile-google',
  '/auth/mobile-auth',
  '/auth/mobile-complete',
  '/auth/tv-callback',
  '/verify-otp',
  '/api',
] as const;

export type MobileCallbackParsed =
  | { kind: 'success'; code: string; returnTo: string }
  | { kind: 'cancelled'; returnTo: string }
  | { kind: 'error'; errorCode: string; returnTo: string }
  | { kind: 'invalid'; errorCode: 'missing_code' | 'invalid_code_format'; returnTo: string };

export interface AndroidCallbackUrlBundle {
  customSchemeUrl: string;
  androidIntentUrl: string;
  appLinkUrl: string;
  safeReturnTo: string;
}

/**
 * Strictly validates an intended post-login destination (`returnTo`) so it can ONLY
 * navigate to a safe same-origin relative route inside DABERHA AI and can NEVER
 * trigger an open redirect or an authentication redirect loop.
 */
export function sanitizeMobileReturnTo(raw?: string | null): string {
  if (typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 240) return '/';
  if (!trimmed.startsWith('/')) return '/';
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return '/';
  if (/[\r\n\t\0]/.test(trimmed)) return '/';
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return '/';
  if (trimmed.toLowerCase().includes('javascript:') || trimmed.toLowerCase().includes('data:')) {
    return '/';
  }

  const withoutHash = trimmed.split('#')[0] || '/';
  const pathname = (withoutHash.split('?')[0] || '/').toLowerCase();
  if (pathname === '/api' || LOOP_BLOCKED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return '/';
  }

  return withoutHash;
}

export function isValidMobileBridgeCode(raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  return MOBILE_AUTH_CODE_REGEX.test(raw.trim().toLowerCase());
}

export function isAndroidApkUserAgent(ua?: string | null): boolean {
  return typeof ua === 'string' && /DaberhaAndroidApp\//i.test(ua);
}

export function isAndroidMobileBrowser(ua?: string | null): boolean {
  return typeof ua === 'string' && /Android/i.test(ua) && !isAndroidApkUserAgent(ua);
}

/**
 * Restricts Android intent target package strictly to official DABERHA AI release or debug builds.
 */
export function sanitizeAndroidPackageName(raw?: string | null): string {
  if (typeof raw !== 'string') return DEFAULT_ANDROID_PACKAGE;
  const trimmed = raw.trim();
  if ((ALLOWED_ANDROID_PACKAGES as readonly string[]).includes(trimmed)) {
    return trimmed;
  }
  return DEFAULT_ANDROID_PACKAGE;
}

/**
 * Validates and normalizes a real Android signing certificate SHA-256 fingerprint
 * into Google Digital Asset Links format (`AA:BB:CC:...`, 32 uppercase hex bytes).
 * Rejects empty, malformed, or placeholder values.
 */
export function normalizeSha256CertFingerprint(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) return null;
  if (SHA256_COLON_REGEX.test(cleaned)) {
    return cleaned;
  }
  const stripped = cleaned.replace(/:/g, '');
  if (SHA256_PLAIN_64_REGEX.test(stripped)) {
    return stripped.match(/.{2}/g)?.join(':') ?? null;
  }
  return null;
}

export interface AndroidAssetLinkEntry {
  relation: ['delegate_permission/common.handle_all_urls'];
  target: {
    namespace: 'android_app';
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
}

/**
 * Builds the `/.well-known/assetlinks.json` payload strictly from real configured SHA-256
 * signing fingerprints. Returns `[]` when no valid fingerprint is configured (NEVER invents fake keys).
 */
export function buildAndroidAssetLinksDocument(
  packageNameRaw: string | undefined | null,
  rawFingerprintsCsv: string | undefined | null
): AndroidAssetLinkEntry[] {
  const packageName = sanitizeAndroidPackageName(packageNameRaw);
  const validFingerprints = Array.from(
    new Set(
      (rawFingerprintsCsv || '')
        .split(',')
        .map((item) => normalizeSha256CertFingerprint(item))
        .filter((fp): fp is string => Boolean(fp))
    )
  );

  if (validFingerprints.length === 0) {
    return [];
  }

  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: packageName,
        sha256_cert_fingerprints: validFingerprints,
      },
    },
  ];
}

/**
 * Builds the external-browser authentication launch URL from the APK WebView.
 */
export function buildMobileAuthLaunchUrl(params: {
  origin: string;
  mode?: 'login' | 'register' | 'google';
  returnTo?: string | null;
}): string {
  const cleanOrigin = params.origin.replace(/\/+$/, '');
  const safeReturnTo = sanitizeMobileReturnTo(params.returnTo);
  const qs = new URLSearchParams();
  qs.set('mode', params.mode || 'google');
  if (safeReturnTo !== '/') {
    qs.set('returnTo', safeReturnTo);
  }
  qs.set('from', 'apk');
  return `${cleanOrigin}/auth/mobile-google?${qs.toString()}`;
}

/**
 * Builds all three return channels from Android Chrome back into DABERHA AI APK:
 * 1. `androidIntentUrl` (`intent://...#Intent;scheme=daberha;package=ai.daberha.android;S.browser_fallback_url=...;end`)
 *    — Android Chrome's official, most reliable handoff URI (also supports automatic fallback).
 * 2. `customSchemeUrl` (`daberha://auth/callback?...`) — Direct deep-link fallback for non-Chrome Android browsers.
 * 3. `appLinkUrl` (`https://<origin>/auth/mobile-complete?...`) — Verified HTTPS App Link & browser fallback.
 */
export function buildAndroidCallbackUrls(params: {
  code?: string;
  status?: 'success' | 'cancelled' | 'error';
  errorCode?: string;
  returnTo?: string | null;
  origin: string;
  packageName?: string;
  fromTv?: boolean;
}): AndroidCallbackUrlBundle {
  const cleanOrigin = params.origin.replace(/\/+$/, '');
  const safeReturnTo = sanitizeMobileReturnTo(params.returnTo);
  const pkg = sanitizeAndroidPackageName(params.packageName);
  const qs = new URLSearchParams();

  if (params.status === 'cancelled') {
    qs.set('status', 'cancelled');
  } else if (params.status === 'error') {
    qs.set('status', 'error');
    const safeError = (params.errorCode || 'auth_failed')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_')
      .slice(0, 48);
    qs.set('error', safeError || 'auth_failed');
  } else if (params.code && isValidMobileBridgeCode(params.code)) {
    qs.set('code', params.code.trim().toLowerCase());
  } else {
    qs.set('status', 'error');
    qs.set('error', 'invalid_code');
  }

  if (safeReturnTo !== '/') {
    qs.set('returnTo', safeReturnTo);
  }

  const queryStr = qs.toString();
  const appLinkQueryStr = params.fromTv ? `${queryStr}&from=tv` : queryStr;
  const customSchemeUrl = `daberha://auth/callback?${queryStr}`;
  const appLinkUrl = `${cleanOrigin}/auth/mobile-complete?${appLinkQueryStr}`;
  const androidIntentUrl =
    `intent://auth/callback?${queryStr}` +
    `#Intent;scheme=daberha;package=${encodeURIComponent(pkg)};` +
    `S.browser_fallback_url=${encodeURIComponent(appLinkUrl)};end`;

  return {
    customSchemeUrl,
    androidIntentUrl,
    appLinkUrl,
    safeReturnTo,
  };
}

/**
 * Parses `/auth/mobile-complete` query parameters cleanly into an exhaustive discriminated union
 * so the completion view ALWAYS renders a clear UI state and NEVER gets stuck on a white screen.
 */
export function parseMobileCallbackParams(search: string): MobileCallbackParsed {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const returnTo = sanitizeMobileReturnTo(params.get('returnTo'));
  const statusRaw = (params.get('status') || '').trim().toLowerCase();
  const errorRaw = (params.get('error') || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 48);

  if (statusRaw === 'cancelled' || statusRaw === 'canceled') {
    return { kind: 'cancelled', returnTo };
  }
  if (statusRaw === 'error') {
    return { kind: 'error', errorCode: errorRaw || 'auth_failed', returnTo };
  }

  const rawCode = (params.get('code') || '').trim().toLowerCase();
  if (!rawCode) {
    return { kind: 'invalid', errorCode: 'missing_code', returnTo };
  }
  if (!MOBILE_AUTH_CODE_REGEX.test(rawCode)) {
    return { kind: 'invalid', errorCode: 'invalid_code_format', returnTo };
  }

  return { kind: 'success', code: rawCode, returnTo };
}
