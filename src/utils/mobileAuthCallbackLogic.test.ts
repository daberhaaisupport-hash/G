import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAndroidAssetLinksDocument,
  buildAndroidCallbackUrls,
  buildMobileAuthLaunchUrl,
  isAndroidApkUserAgent,
  isAndroidMobileBrowser,
  isValidMobileBridgeCode,
  normalizeSha256CertFingerprint,
  parseMobileCallbackParams,
  sanitizeAndroidPackageName,
  sanitizeMobileReturnTo,
} from './mobileAuthCallbackLogic';

const VALID_CODE = 'a'.repeat(64);
const SAMPLE_SHA256 =
  'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99';

test('sanitizeMobileReturnTo allows safe relative routes and blocks open redirects & loops', () => {
  assert.equal(sanitizeMobileReturnTo('/tools/chat'), '/tools/chat');
  assert.equal(sanitizeMobileReturnTo('/free-ai?tab=models'), '/free-ai?tab=models');
  assert.equal(sanitizeMobileReturnTo('/dashboard'), '/dashboard');

  // Open redirects & protocol injection blocked
  assert.equal(sanitizeMobileReturnTo('https://evil.com/phish'), '/');
  assert.equal(sanitizeMobileReturnTo('//evil.com/phish'), '/');
  assert.equal(sanitizeMobileReturnTo('/\\evil.com'), '/');
  assert.equal(sanitizeMobileReturnTo('javascript:alert(1)'), '/');
  assert.equal(sanitizeMobileReturnTo('/tools/chat?x=javascript:alert(1)'), '/');

  // Redirect loops blocked
  assert.equal(sanitizeMobileReturnTo('/auth/mobile-google'), '/');
  assert.equal(sanitizeMobileReturnTo('/auth/mobile-complete?code=123'), '/');
  assert.equal(sanitizeMobileReturnTo('/auth/mobile-auth'), '/');
  assert.equal(sanitizeMobileReturnTo('/verify-otp'), '/');
  assert.equal(sanitizeMobileReturnTo('/api/auth/session'), '/');
  assert.equal(sanitizeMobileReturnTo(''), '/');
  assert.equal(sanitizeMobileReturnTo(null), '/');
});

test('buildAndroidCallbackUrls builds valid intent://, custom scheme, and App Link fallback for release & debug', () => {
  const urls = buildAndroidCallbackUrls({
    code: VALID_CODE,
    returnTo: '/tools/chat',
    origin: 'https://daberha-ai.ai.studio/',
  });

  assert.equal(urls.safeReturnTo, '/tools/chat');
  assert.equal(
    urls.customSchemeUrl,
    `daberha://auth/callback?code=${VALID_CODE}&returnTo=%2Ftools%2Fchat`
  );
  assert.equal(
    urls.appLinkUrl,
    `https://daberha-ai.ai.studio/auth/mobile-complete?code=${VALID_CODE}&returnTo=%2Ftools%2Fchat`
  );
  assert.ok(
    urls.androidIntentUrl.startsWith(
      `intent://auth/callback?code=${VALID_CODE}&returnTo=%2Ftools%2Fchat#Intent;scheme=daberha;package=ai.daberha.android;S.browser_fallback_url=`
    )
  );
  assert.ok(urls.androidIntentUrl.endsWith(';end'));

  const debugUrls = buildAndroidCallbackUrls({
    code: VALID_CODE,
    origin: 'https://daberha-ai.ai.studio',
    packageName: 'ai.daberha.android.debug',
  });
  assert.ok(debugUrls.androidIntentUrl.includes('package=ai.daberha.android.debug;'));

  // Untrusted package injection falls back to default package
  const evilPkgUrls = buildAndroidCallbackUrls({
    code: VALID_CODE,
    origin: 'https://daberha-ai.ai.studio',
    packageName: 'com.evil.stealer',
  });
  assert.ok(evilPkgUrls.androidIntentUrl.includes('package=ai.daberha.android;'));
});

test('buildAndroidCallbackUrls supports cancelled & error statuses without leaking malformed code', () => {
  const cancelled = buildAndroidCallbackUrls({
    status: 'cancelled',
    returnTo: '//evil.com',
    origin: 'https://daberha-ai.ai.studio',
  });
  assert.equal(cancelled.safeReturnTo, '/');
  assert.equal(cancelled.customSchemeUrl, 'daberha://auth/callback?status=cancelled');

  const badCode = buildAndroidCallbackUrls({
    code: 'not-a-valid-hex-code',
    origin: 'https://daberha-ai.ai.studio',
  });
  assert.equal(badCode.customSchemeUrl, 'daberha://auth/callback?status=error&error=invalid_code');
});

test('parseMobileCallbackParams handles success, cancelled, error, missing, and invalid codes', () => {
  const ok = parseMobileCallbackParams(`?code=${VALID_CODE.toUpperCase()}&returnTo=%2Ftools%2Fcode`);
  assert.deepEqual(ok, { kind: 'success', code: VALID_CODE, returnTo: '/tools/code' });

  const cancelled = parseMobileCallbackParams('?status=cancelled&returnTo=%2Fpricing');
  assert.deepEqual(cancelled, { kind: 'cancelled', returnTo: '/pricing' });

  const err = parseMobileCallbackParams('?status=error&error=expired_session&returnTo=//evil.com');
  assert.deepEqual(err, { kind: 'error', errorCode: 'expired_session', returnTo: '/' });

  const missing = parseMobileCallbackParams('');
  assert.deepEqual(missing, { kind: 'invalid', errorCode: 'missing_code', returnTo: '/' });

  const invalid = parseMobileCallbackParams('?code=javascript:alert(1)');
  assert.deepEqual(invalid, { kind: 'invalid', errorCode: 'invalid_code_format', returnTo: '/' });
});

test('launch URL and User-Agent detection helpers behave accurately', () => {
  assert.equal(isValidMobileBridgeCode(VALID_CODE), true);
  assert.equal(isValidMobileBridgeCode('short'), false);
  assert.equal(sanitizeAndroidPackageName('ai.daberha.android.debug'), 'ai.daberha.android.debug');
  assert.equal(sanitizeAndroidPackageName('com.attacker.app'), 'ai.daberha.android');

  assert.equal(
    isAndroidApkUserAgent('Mozilla/5.0 (Linux; Android 14) Chrome/128 DaberhaAndroidApp/1.0.3'),
    true
  );
  assert.equal(
    isAndroidMobileBrowser('Mozilla/5.0 (Linux; Android 14) Chrome/128 DaberhaAndroidApp/1.0.3'),
    false
  );
  assert.equal(
    isAndroidMobileBrowser(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/128.0.0.0 Mobile Safari/537.36'
    ),
    true
  );

  const launch = buildMobileAuthLaunchUrl({
    origin: 'https://daberha-ai.ai.studio/',
    mode: 'login',
    returnTo: '/tools/chat',
  });
  assert.equal(
    launch,
    'https://daberha-ai.ai.studio/auth/mobile-google?mode=login&returnTo=%2Ftools%2Fchat&from=apk'
  );
});

test('buildAndroidAssetLinksDocument validates real SHA-256 format and returns [] when unset or malformed', () => {
  assert.deepEqual(buildAndroidAssetLinksDocument('ai.daberha.android', ''), []);
  assert.deepEqual(buildAndroidAssetLinksDocument('ai.daberha.android', 'FAKE_KEY_PLACEHOLDER'), []);
  assert.equal(normalizeSha256CertFingerprint('not-hex'), null);
  assert.equal(normalizeSha256CertFingerprint(SAMPLE_SHA256.toLowerCase()), SAMPLE_SHA256);

  const doc = buildAndroidAssetLinksDocument(
    'ai.daberha.android',
    `${SAMPLE_SHA256.toLowerCase()}, invalid-value`
  );
  assert.equal(doc.length, 1);
  assert.deepEqual(doc[0].relation, ['delegate_permission/common.handle_all_urls']);
  assert.equal(doc[0].target.namespace, 'android_app');
  assert.equal(doc[0].target.package_name, 'ai.daberha.android');
  assert.deepEqual(doc[0].target.sha256_cert_fingerprints, [SAMPLE_SHA256]);
});
