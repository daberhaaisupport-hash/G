import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isIosAppWebViewRequest,
  isAndroidTvServerRequest,
  resolveSessionCookieAttributes,
} from './androidTvAuthLogic';
import {
  assertQrPayloadContainsNoSecrets,
  buildQrApprovalUrl,
  extractQrChallengeIdFromScan,
  parseQrManualOrScanInput,
  parseRequestingDeviceMetadata,
} from './qrQuickLoginLogic';

const VALID_HEX_64 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const PROD_ORIGIN = 'https://daberha-ai.ai.studio';

const IPHONE_IOS_APP_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 DaberhaIosApp/1.0.1';
const IPAD_IOS_APP_UA =
  'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 DaberhaIosApp/1.0.1';
const IPHONE_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ANDROID_APK_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36 DaberhaAndroidApp/1.0';
const ANDROID_TV_UA =
  'Mozilla/5.0 (Linux; Android 12; Chromecast GoogleTV Build/STTE) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 DaberhaAndroidApp/1.0';
const DESKTOP_CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

test('isIosAppWebViewRequest strictly detects native DABERHA iOS app UA only', () => {
  assert.equal(isIosAppWebViewRequest(IPHONE_IOS_APP_UA), true);
  assert.equal(isIosAppWebViewRequest(IPAD_IOS_APP_UA), true);
  assert.equal(isIosAppWebViewRequest('DaberhaIosApp/1.0'), true);

  assert.equal(isIosAppWebViewRequest(IPHONE_SAFARI_UA), false);
  assert.equal(isIosAppWebViewRequest(ANDROID_APK_UA), false);
  assert.equal(isIosAppWebViewRequest(ANDROID_TV_UA), false);
  assert.equal(isIosAppWebViewRequest(DESKTOP_CHROME_UA), false);
  assert.equal(isIosAppWebViewRequest(''), false);
  assert.equal(isIosAppWebViewRequest(null), false);

  // Confirm iOS app is never misclassified as Android TV
  assert.equal(isAndroidTvServerRequest(IPHONE_IOS_APP_UA), false);
  assert.equal(isAndroidTvServerRequest(IPAD_IOS_APP_UA), false);
});

test('resolveSessionCookieAttributes uses SameSite=Lax without Partitioned on iOS WKWebView while preserving all other platforms', () => {
  // iOS WKWebView over HTTPS: SameSite=Lax, Secure, NO Partitioned
  assert.deepEqual(
    resolveSessionCookieAttributes({
      secure: true,
      isApkWebView: false,
      isAndroidTv: false,
      isIosAppWebView: true,
    }),
    { sameSite: 'Lax', secure: true, partitioned: false }
  );

  // Android APK WebView (non-TV, HTTPS): UNCHANGED
  assert.deepEqual(
    resolveSessionCookieAttributes({
      secure: true,
      isApkWebView: true,
      isAndroidTv: false,
      isIosAppWebView: false,
    }),
    { sameSite: 'None', secure: true, partitioned: false }
  );

  // Android TV (HTTPS): UNCHANGED
  assert.deepEqual(
    resolveSessionCookieAttributes({
      secure: true,
      isApkWebView: false,
      isAndroidTv: true,
      isIosAppWebView: false,
    }),
    { sameSite: 'Lax', secure: true, partitioned: false }
  );

  // Desktop & Mobile Web (HTTPS): UNCHANGED (Partitioned preserved)
  assert.deepEqual(
    resolveSessionCookieAttributes({
      secure: true,
      isApkWebView: false,
      isAndroidTv: false,
      isIosAppWebView: false,
    }),
    { sameSite: 'None', secure: true, partitioned: true }
  );

  // Local HTTP development: UNCHANGED
  assert.deepEqual(
    resolveSessionCookieAttributes({
      secure: false,
      isApkWebView: false,
      isAndroidTv: false,
      isIosAppWebView: true,
    }),
    { sameSite: 'Lax', secure: false, partitioned: false }
  );
});

test('parseRequestingDeviceMetadata identifies iPhone/iPad DABERHA iOS App and preserves Android labels', () => {
  const iphone = parseRequestingDeviceMetadata(IPHONE_IOS_APP_UA, null, '185.44.12.90');
  assert.equal(iphone.category, 'mobile');
  assert.equal(iphone.osName, 'iOS');
  assert.equal(iphone.browserName, 'DABERHA App');
  assert.equal(iphone.deviceLabel, 'iOS · DABERHA App');
  assert.equal(iphone.ipMasked, '185.44.*.*');

  const ipad = parseRequestingDeviceMetadata(IPAD_IOS_APP_UA, null, '185.44.12.91');
  assert.equal(ipad.category, 'tablet');
  assert.equal(ipad.osName, 'iPadOS');
  assert.equal(ipad.browserName, 'DABERHA App');
  assert.equal(ipad.deviceLabel, 'iPadOS · DABERHA App');

  const androidPhone = parseRequestingDeviceMetadata(ANDROID_APK_UA, null, '10.0.0.5');
  assert.equal(androidPhone.category, 'mobile');
  assert.equal(androidPhone.osName, 'Android');
  assert.equal(androidPhone.browserName, 'DABERHA App');
  assert.equal(androidPhone.deviceLabel, 'Android · DABERHA App');

  const androidTv = parseRequestingDeviceMetadata(ANDROID_TV_UA, 'android-tv', '192.168.1.40');
  assert.equal(androidTv.category, 'android_tv');
  assert.equal(androidTv.browserName, 'DABERHA App');
});

test('QR scanner parsers accept iOS custom schemes (daberha://qr-approve & ai.daberha.ios://qr-approve) and reject hostile URLs', () => {
  assert.deepEqual(
    extractQrChallengeIdFromScan(`daberha://qr-approve?c=${VALID_HEX_64}`, PROD_ORIGIN),
    { ok: true, challengeId: VALID_HEX_64 }
  );

  assert.deepEqual(
    extractQrChallengeIdFromScan(`ai.daberha.ios://qr-approve?c=${VALID_HEX_64.toUpperCase()}`, PROD_ORIGIN),
    { ok: true, challengeId: VALID_HEX_64 }
  );

  assert.deepEqual(
    extractQrChallengeIdFromScan(`daberha://auth/qr-approve?c=${VALID_HEX_64}`, PROD_ORIGIN),
    { ok: true, challengeId: VALID_HEX_64 }
  );

  assert.deepEqual(
    parseQrManualOrScanInput('daberha://qr-approve?code=580-562', PROD_ORIGIN),
    { ok: true, kind: 'manual_code', digits: '580562', formatted: '580-562' }
  );

  assert.deepEqual(
    parseQrManualOrScanInput('ai.daberha.ios://qr-approve?code=٥٨٠-٥٦٢', PROD_ORIGIN),
    { ok: true, kind: 'manual_code', digits: '580562', formatted: '580-562' }
  );

  // Reject hostile custom paths, foreign hosts, dangerous schemes, and malformed tokens
  assert.deepEqual(
    extractQrChallengeIdFromScan(`daberha://evil-host?c=${VALID_HEX_64}`, PROD_ORIGIN),
    { ok: false, reason: 'untrusted_origin' }
  );
  assert.deepEqual(
    extractQrChallengeIdFromScan(`https://evil.example/auth/qr-approve?c=${VALID_HEX_64}`, PROD_ORIGIN),
    { ok: false, reason: 'untrusted_origin' }
  );
  assert.deepEqual(
    extractQrChallengeIdFromScan('javascript:alert(1)', PROD_ORIGIN),
    { ok: false, reason: 'invalid_format' }
  );
  assert.deepEqual(
    extractQrChallengeIdFromScan('data:text/html,<script>alert(1)</script>', PROD_ORIGIN),
    { ok: false, reason: 'invalid_format' }
  );
  assert.deepEqual(
    extractQrChallengeIdFromScan('daberha://qr-approve?c=not-a-valid-token', PROD_ORIGIN),
    { ok: false, reason: 'invalid_format' }
  );
});

test('Bidirectional iPhone <-> Android QR payload contract contains zero secrets and parses identically', () => {
  const qrUrl = buildQrApprovalUrl(PROD_ORIGIN, VALID_HEX_64);
  assert.equal(qrUrl, `${PROD_ORIGIN}/auth/qr-approve?c=${VALID_HEX_64}`);
  assert.equal(assertQrPayloadContainsNoSecrets(qrUrl), true);

  // Same QR URL scanned by iOS app or Android app resolves to identical challengeId
  const parsed = parseQrManualOrScanInput(qrUrl, PROD_ORIGIN);
  assert.deepEqual(parsed, { ok: true, kind: 'challenge', challengeId: VALID_HEX_64 });
});
