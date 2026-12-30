/**
 * DABERHA AI — Android TV Authentication, OAuth Redirect, Cookie & Deep-Link Logic
 *
 * Strictly scoped to Android TV / Google TV / TV Box / Downloader WebView environments.
 * Pure, side-effect-free utilities so Desktop and Mobile Web / Mobile APK flows remain 100% untouched.
 */

import {
  sanitizeMobileReturnTo,
  type AndroidCallbackUrlBundle,
} from './mobileAuthCallbackLogic.ts';

export const ANDROID_TV_CLIENT_HEADER = 'x-daberha-client';
export const ANDROID_TV_CLIENT_VALUE = 'android-tv';
export const TV_OAUTH_PENDING_STORAGE_KEY = 'daberha_tv_oauth_pending_v1';
export const TV_OAUTH_PENDING_TTL_MS = 10 * 60 * 1000; // 10 minutes

const SERVER_ANDROID_TV_UA_PATTERN =
  /\b(android\s*tv|googletv|smart-?tv|smarttv|hbbtv|netcast|web0s|webos|tizen|viera|bravia|aft[a-z0-9]+|mib[o0]x[a-z0-9]*|shield|chromecast|tv\s*box|downloader|aftvnews|mxq[a-z0-9]*|x96[a-z0-9]*|t95[a-z0-9]*|h96[a-z0-9]*|beelink|mecool|nvidia\s*shield|philips\s*tv|hisense|tcl\s*tv|xiaomi\s*tv|dtv|iptv|crkey|opera\s*tv|kodi|tv\s*bro|leanback)\b/i;

const CHROME_ON_ANDROID_PATTERN = /Android/i;
const CHROME_BROWSER_TOKEN_PATTERN = /(?:Chrome|CriOS)\/\d+/i;
const NON_CHROME_TV_BROWSER_PATTERN = /\b(downloader|aftvnews|tv\s*bro|puffin|silk|firefox|fxios|opr\/|opera|edg\/|samsungbrowser|ucbrowser)\b/i;

export interface SessionCookiePolicyInput {
  secure: boolean;
  isApkWebView: boolean;
  isAndroidTv: boolean;
  isIosAppWebView?: boolean;
}

export interface SessionCookiePolicy {
  sameSite: 'None' | 'Lax';
  secure: boolean;
  partitioned: boolean;
}

export interface TvOAuthPendingState {
  returnTo: string;
  fromApk: boolean;
  startedAtMs: number;
  mode: 'tv-browser' | 'tv-apk-bridge';
}

export interface TvAuthCallbackParsed {
  action: 'start' | 'complete';
  fromApk: boolean;
  fromTv: boolean;
  returnTo: string;
  status: 'none' | 'cancelled' | 'error';
  errorCode: string | null;
}

export interface AndroidTvReturnStrategy {
  /** Should automatically trigger a return navigation after auth success? */
  autoNavigateUrl: string | null;
  /** Primary button target (deep link / intent / site path) */
  primaryHref: string;
  /** Secondary safe in-site destination (always available so Android TV is never trapped) */
  continueInSitePath: string;
  /** Whether the user came from the Android APK and should see an explicit "Return to App" CTA */
  isApkHandoff: boolean;
}

/**
 * Strictly detects whether an incoming HTTP request originates from an Android TV device.
 *
 * Returns `false` for:
 * - Standard Android mobile phones (UA contains `Mobile`)
 * - iPhones / iPads
 * - Windows / macOS / Linux desktop browsers (including AI Studio preview iframes)
 */
export function isAndroidTvServerRequest(
  userAgent?: string | null,
  clientHeader?: string | string[] | null
): boolean {
  const headerVal = Array.isArray(clientHeader)
    ? String(clientHeader[0] || '')
    : String(clientHeader || '');
  if (headerVal.trim().toLowerCase() === ANDROID_TV_CLIENT_VALUE) {
    return true;
  }

  const ua = String(userAgent || '');
  if (!ua) return false;
  return SERVER_ANDROID_TV_UA_PATTERN.test(ua);
}

/**
 * Strictly detects whether an incoming HTTP request originates from the native DABERHA AI iOS WKWebView app.
 * Independent from Android APK, Android TV, Mobile Safari, and Desktop browsers.
 */
export function isIosAppWebViewRequest(userAgent?: string | null): boolean {
  const ua = String(userAgent || '');
  if (!ua) return false;
  return /DaberhaIosApp\//i.test(ua);
}

/**
 * Checks whether an Android TV user agent is specifically Google Chrome on Android
 * (which reliably supports `intent://...S.browser_fallback_url=...;end`), as opposed to
 * TV Bro, Downloader WebView, Puffin, or other TV browsers that fail on `intent://`.
 */
export function isAndroidChromeCapableOfIntent(userAgent?: string | null): boolean {
  const ua = String(userAgent || '');
  if (!ua) return false;
  if (!CHROME_ON_ANDROID_PATTERN.test(ua)) return false;
  if (/; wv\)/i.test(ua) || /DaberhaAndroidApp\//i.test(ua)) return false;
  if (NON_CHROME_TV_BROWSER_PATTERN.test(ua)) return false;
  return CHROME_BROWSER_TOKEN_PATTERN.test(ua);
}

/**
 * Resolves the exact Set-Cookie attributes per platform without altering Mobile or Desktop:
 * - Android TV (HTTPS): `Secure; SameSite=Lax` (NO `Partitioned`) — survives top-level OAuth
 *   redirects and works across Android TV Chromium 64–135+ and TV WebViews without CHIPS/3P drops.
 * - iOS WKWebView App (HTTPS): `Secure; SameSite=Lax` (NO `Partitioned`) — prevents CHIPS/WebKit
 *   cookie drops across iOS 15–17+ WKHTTPCookieStore cold restarts while preserving CSRF protection.
 * - Mobile APK WebView (non-TV, HTTPS): `Secure; SameSite=None` (unchanged).
 * - Desktop & Mobile Web (non-TV, HTTPS): `Secure; SameSite=None; Partitioned` (unchanged).
 * - Local HTTP dev: `SameSite=Lax` (unchanged).
 */
export function resolveSessionCookieAttributes(
  input: SessionCookiePolicyInput
): SessionCookiePolicy {
  if (!input.secure) {
    return { sameSite: 'Lax', secure: false, partitioned: false };
  }
  if (input.isAndroidTv) {
    return { sameSite: 'Lax', secure: true, partitioned: false };
  }
  if (input.isIosAppWebView) {
    return { sameSite: 'Lax', secure: true, partitioned: false };
  }
  if (input.isApkWebView) {
    return { sameSite: 'None', secure: true, partitioned: false };
  }
  return { sameSite: 'None', secure: true, partitioned: true };
}

/**
 * Builds a safe same-origin `/auth/tv-callback` URL for Android TV same-tab Google OAuth.
 * Never embeds tokens, passwords, or external redirect targets.
 */
export function buildTvAuthCallbackUrl(params: {
  origin?: string;
  action: 'start' | 'complete';
  returnTo?: string | null;
  fromApk?: boolean;
}): string {
  const safeReturnTo = sanitizeMobileReturnTo(params.returnTo);
  const qs = new URLSearchParams();
  qs.set('from', params.fromApk ? 'apk' : 'tv');
  if (params.action === 'start') {
    qs.set('action', 'start');
  }
  if (safeReturnTo !== '/') {
    qs.set('returnTo', safeReturnTo);
  }
  const path = `/auth/tv-callback?${qs.toString()}`;
  if (!params.origin) return path;
  return `${params.origin.replace(/\/+$/, '')}${path}`;
}

/**
 * Parses query parameters for `/auth/tv-callback` safely with strict returnTo sanitization.
 */
export function parseTvAuthCallbackParams(search: string): TvAuthCallbackParsed {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const actionRaw = (params.get('action') || '').trim().toLowerCase();
  const fromRaw = (params.get('from') || '').trim().toLowerCase();
  const statusRaw = (params.get('status') || '').trim().toLowerCase();
  const errorRaw = (params.get('error') || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 48);

  return {
    action: actionRaw === 'start' ? 'start' : 'complete',
    fromApk: fromRaw === 'apk',
    fromTv: fromRaw === 'tv' || fromRaw === 'apk',
    returnTo: sanitizeMobileReturnTo(params.get('returnTo')),
    status:
      statusRaw === 'cancelled' || statusRaw === 'canceled'
        ? 'cancelled'
        : statusRaw === 'error'
          ? 'error'
          : 'none',
    errorCode: errorRaw || null,
  };
}

/**
 * Serializes non-sensitive pending TV OAuth state (NEVER stores tokens or credentials).
 */
export function serializeTvPendingAuthState(input: {
  returnTo?: string | null;
  fromApk?: boolean;
  mode?: 'tv-browser' | 'tv-apk-bridge';
  nowMs?: number;
}): string {
  const payload: TvOAuthPendingState = {
    returnTo: sanitizeMobileReturnTo(input.returnTo),
    fromApk: Boolean(input.fromApk),
    startedAtMs: typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now(),
    mode: input.mode === 'tv-apk-bridge' ? 'tv-apk-bridge' : 'tv-browser',
  };
  return JSON.stringify(payload);
}

/**
 * Parses and validates pending TV OAuth state, rejecting expired (>10m) or malformed entries.
 */
export function parseTvPendingAuthState(
  raw: string | null | undefined,
  nowMs: number = Date.now()
): TvOAuthPendingState | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<TvOAuthPendingState>;
    if (!parsed || typeof parsed.startedAtMs !== 'number' || !Number.isFinite(parsed.startedAtMs)) {
      return null;
    }
    if (nowMs - parsed.startedAtMs > TV_OAUTH_PENDING_TTL_MS || parsed.startedAtMs > nowMs + 60_000) {
      return null;
    }
    return {
      returnTo: sanitizeMobileReturnTo(parsed.returnTo),
      fromApk: Boolean(parsed.fromApk),
      startedAtMs: parsed.startedAtMs,
      mode: parsed.mode === 'tv-apk-bridge' ? 'tv-apk-bridge' : 'tv-browser',
    };
  } catch {
    return null;
  }
}

/**
 * Determines the safest return channel after authentication succeeds on Android TV.
 *
 * - If user is in an Android TV browser (not launched from APK): NEVER fire `intent://` or
 *   `daberha://` (which causes ERR_UNKNOWN_URL_SCHEME white screens); navigate straight back
 *   to the sanitized website destination!
 * - If user came from DABERHA APK on Android TV (`fromApk === true`):
 *   - On Google Chrome for Android TV: use `androidIntentUrl` (which embeds
 *     `S.browser_fallback_url` to `/auth/mobile-complete?...&from=tv` so Chrome NEVER shows a
 *     white error page if the deep link cannot be resolved).
 *   - On non-Chrome TV browsers (Downloader, TV Bro, etc.): do NOT auto-fire `daberha://` or
 *     `intent://` asynchronously (causes white screens); show clear D-Pad buttons for both
 *     returning to the app AND continuing directly in the logged-in site.
 */
export function resolveAndroidTvReturnStrategy(params: {
  fromApk: boolean;
  userAgent?: string | null;
  callbackUrls: AndroidCallbackUrlBundle;
}): AndroidTvReturnStrategy {
  const safeSitePath = sanitizeMobileReturnTo(params.callbackUrls.safeReturnTo);

  if (!params.fromApk) {
    return {
      autoNavigateUrl: safeSitePath,
      primaryHref: safeSitePath,
      continueInSitePath: safeSitePath,
      isApkHandoff: false,
    };
  }

  const chromeIntentSafe = isAndroidChromeCapableOfIntent(params.userAgent);
  if (chromeIntentSafe) {
    return {
      autoNavigateUrl: params.callbackUrls.androidIntentUrl,
      primaryHref: params.callbackUrls.androidIntentUrl,
      continueInSitePath: safeSitePath,
      isApkHandoff: true,
    };
  }

  // Non-Chrome Android TV browsers (TV Bro, Downloader, etc.): avoid blank ERR_UNKNOWN_URL_SCHEME
  return {
    autoNavigateUrl: null,
    primaryHref: params.callbackUrls.customSchemeUrl,
    continueInSitePath: safeSitePath,
    isApkHandoff: true,
  };
}
