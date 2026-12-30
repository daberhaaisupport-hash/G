import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANDROID_TV_CLIENT_VALUE,
  TV_OAUTH_PENDING_TTL_MS,
  buildTvAuthCallbackUrl,
  isAndroidChromeCapableOfIntent,
  isAndroidTvServerRequest,
  parseTvAuthCallbackParams,
  parseTvPendingAuthState,
  resolveAndroidTvReturnStrategy,
  resolveSessionCookieAttributes,
  serializeTvPendingAuthState,
} from './androidTvAuthLogic';
import { buildAndroidCallbackUrls, sanitizeMobileReturnTo } from './mobileAuthCallbackLogic';

const VALID_CODE = 'c'.repeat(64);

test('isAndroidTvServerRequest detects Android TV devices ONLY and never triggers on Mobile phones or Desktop', () => {
  // Positive: Android TV / Google TV / Fire TV / TV Box / Downloader / explicit TV client header
  assert.equal(
    isAndroidTvServerRequest(
      'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K VH2) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.5359.128 Safari/537.36'
    ),
    true
  );
  assert.equal(
    isAndroidTvServerRequest(
      'Mozilla/5.0 (Linux; Android 11; MIBOX4) AppleWebKit/537.36 Chrome/96.0.4664.104 Safari/537.36'
    ),
    true
  );
  assert.equal(
    isAndroidTvServerRequest(
      'Mozilla/5.0 (Linux; Android 9; AFTMM) AppleWebKit/537.36 Downloader/1.4.3'
    ),
    true
  );
  assert.equal(
    isAndroidTvServerRequest('Mozilla/5.0 (Linux; Android 13; SHIELD Android TV) Chrome/120.0.0.0'),
    true
  );
  assert.equal(
    isAndroidTvServerRequest('Mozilla/5.0 (Linux; Android 10) Chrome/90.0.0.0', ANDROID_TV_CLIENT_VALUE),
    true
  );

  // Negative: Standard Android Mobile Phone, iPhone, iPad, Windows, macOS, Linux Desktop
  assert.equal(
    isAndroidTvServerRequest(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36'
    ),
    false
  );
  assert.equal(
    isAndroidTvServerRequest(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'
    ),
    false
  );
  assert.equal(
    isAndroidTvServerRequest(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36'
    ),
    false
  );
  assert.equal(
    isAndroidTvServerRequest(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36'
    ),
    false
  );
  assert.equal(isAndroidTvServerRequest(''), false);
});

test('resolveSessionCookieAttributes uses SameSite=Lax without Partitioned ONLY for Android TV HTTPS', () => {
  // Android TV HTTPS (browser or APK on TV)
  assert.deepEqual(
    resolveSessionCookieAttributes({ secure: true, isApkWebView: false, isAndroidTv: true }),
    { sameSite: 'Lax', secure: true, partitioned: false }
  );
  assert.deepEqual(
    resolveSessionCookieAttributes({ secure: true, isApkWebView: true, isAndroidTv: true }),
    { sameSite: 'Lax', secure: true, partitioned: false }
  );

  // Desktop & Mobile Web HTTPS: 100% unchanged
  assert.deepEqual(
    resolveSessionCookieAttributes({ secure: true, isApkWebView: false, isAndroidTv: false }),
    { sameSite: 'None', secure: true, partitioned: true }
  );

  // Mobile Phone APK HTTPS: 100% unchanged
  assert.deepEqual(
    resolveSessionCookieAttributes({ secure: true, isApkWebView: true, isAndroidTv: false }),
    { sameSite: 'None', secure: true, partitioned: false }
  );

  // Local HTTP dev: unchanged
  assert.deepEqual(
    resolveSessionCookieAttributes({ secure: false, isApkWebView: false, isAndroidTv: true }),
    { sameSite: 'Lax', secure: false, partitioned: false }
  );
});

test('buildTvAuthCallbackUrl and parseTvAuthCallbackParams block open redirects and auth loops', () => {
  assert.equal(sanitizeMobileReturnTo('/auth/tv-callback'), '/');
  assert.equal(sanitizeMobileReturnTo('/auth/tv-callback?action=start'), '/');

  const startUrl = buildTvAuthCallbackUrl({
    origin: 'https://daberha-ai.ai.studio/',
    action: 'start',
    returnTo: '/tools/chat',
  });
  assert.equal(
    startUrl,
    'https://daberha-ai.ai.studio/auth/tv-callback?from=tv&action=start&returnTo=%2Ftools%2Fchat'
  );

  const maliciousStart = buildTvAuthCallbackUrl({
    action: 'complete',
    returnTo: 'https://evil.example/steal',
  });
  assert.equal(maliciousStart, '/auth/tv-callback?from=tv');

  const parsedStart = parseTvAuthCallbackParams('?from=tv&action=start&returnTo=%2Fdashboard');
  assert.deepEqual(parsedStart, {
    action: 'start',
    fromApk: false,
    fromTv: true,
    returnTo: '/dashboard',
    status: 'none',
    errorCode: null,
  });

  const parsedCancel = parseTvAuthCallbackParams('?from=apk&status=cancelled&returnTo=//evil.com');
  assert.deepEqual(parsedCancel, {
    action: 'complete',
    fromApk: true,
    fromTv: true,
    returnTo: '/',
    status: 'cancelled',
    errorCode: null,
  });
});

test('TV pending OAuth state serialization enforces TTL and sanitizes returnTo', () => {
  const now = 1_750_000_000_000;
  const serialized = serializeTvPendingAuthState({
    returnTo: '/free-ai',
    fromApk: false,
    mode: 'tv-browser',
    nowMs: now,
  });

  // Never contains any secret/token keys
  assert.equal(serialized.includes('token'), false);
  assert.equal(serialized.includes('password'), false);

  const valid = parseTvPendingAuthState(serialized, now + 60_000);
  assert.deepEqual(valid, {
    returnTo: '/free-ai',
    fromApk: false,
    startedAtMs: now,
    mode: 'tv-browser',
  });

  // Expired after TTL
  const expired = parseTvPendingAuthState(serialized, now + TV_OAUTH_PENDING_TTL_MS + 1000);
  assert.equal(expired, null);
  assert.equal(parseTvPendingAuthState('not-json'), null);
});

test('resolveAndroidTvReturnStrategy prevents white screens across Chrome TV, TV Bro, Downloader, and APK handoff', () => {
  const urls = buildAndroidCallbackUrls({
    code: VALID_CODE,
    returnTo: '/tools/chat',
    origin: 'https://daberha-ai.ai.studio',
    fromTv: true,
  });
  assert.ok(urls.appLinkUrl.includes('from=tv'));

  // 1. Android TV Browser (NOT from APK): navigate directly back to site, NEVER intent:// or daberha://
  const tvBrowserStrategy = resolveAndroidTvReturnStrategy({
    fromApk: false,
    userAgent: 'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K VH2) Chrome/108.0.5359.128 Safari/537.36',
    callbackUrls: urls,
  });
  assert.equal(tvBrowserStrategy.autoNavigateUrl, '/tools/chat');
  assert.equal(tvBrowserStrategy.primaryHref, '/tools/chat');
  assert.equal(tvBrowserStrategy.isApkHandoff, false);

  // 2. Android TV Chrome returning to APK: uses intent:// with safe HTTPS browser_fallback_url
  const chromeTvApkStrategy = resolveAndroidTvReturnStrategy({
    fromApk: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 12; SHIELD Android TV) Chrome/114.0.0.0 Safari/537.36',
    callbackUrls: urls,
  });
  assert.equal(isAndroidChromeCapableOfIntent('Mozilla/5.0 (Linux; Android 12; SHIELD Android TV) Chrome/114.0.0.0 Safari/537.36'), true);
  assert.equal(chromeTvApkStrategy.autoNavigateUrl, urls.androidIntentUrl);
  assert.equal(chromeTvApkStrategy.continueInSitePath, '/tools/chat');
  assert.equal(chromeTvApkStrategy.isApkHandoff, true);

  // 3. Downloader / TV Bro returning to APK: NEVER auto-fires unsupported scheme into white screen
  const downloaderApkStrategy = resolveAndroidTvReturnStrategy({
    fromApk: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 10; AFTMM) AppleWebKit/537.36 Chrome/96.0.0.0 Downloader/1.4.3',
    callbackUrls: urls,
  });
  assert.equal(
    isAndroidChromeCapableOfIntent('Mozilla/5.0 (Linux; Android 10; AFTMM) AppleWebKit/537.36 Chrome/96.0.0.0 Downloader/1.4.3'),
    false
  );
  assert.equal(downloaderApkStrategy.autoNavigateUrl, null);
  assert.equal(downloaderApkStrategy.primaryHref, urls.customSchemeUrl);
  assert.equal(downloaderApkStrategy.continueInSitePath, '/tools/chat');
  assert.equal(downloaderApkStrategy.isApkHandoff, true);
});
