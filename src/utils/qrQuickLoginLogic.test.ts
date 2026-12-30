import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QR_CHALLENGE_TTL_MS,
  QR_CHALLENGE_TTL_SECONDS,
  assertQrPayloadContainsNoSecrets,
  buildQrApprovalUrl,
  computeQrRemainingSeconds,
  extractQrChallengeIdFromScan,
  formatQrVerifyCode,
  maskIpAddress,
  normalizeQrManualCode,
  parseQrManualOrScanInput,
  parseRequestingDeviceMetadata,
} from './qrQuickLoginLogic.ts';

const SAMPLE_CHALLENGE = 'a'.repeat(64);
const SAMPLE_CHALLENGE_2 = '0123456789abcdef'.repeat(4);

test('QR Quick Login enforces 60s TTL and builds safe secret-free approval URLs', () => {
  assert.equal(QR_CHALLENGE_TTL_MS, 60_000);
  assert.equal(QR_CHALLENGE_TTL_SECONDS, 60);

  const httpsUrl = buildQrApprovalUrl('https://daberha-ai.ai.studio', SAMPLE_CHALLENGE);
  assert.equal(httpsUrl, `https://daberha-ai.ai.studio/auth/qr-approve?c=${SAMPLE_CHALLENGE}`);
  assert.equal(assertQrPayloadContainsNoSecrets(httpsUrl), true);

  const localhostUrl = buildQrApprovalUrl('http://localhost:3000/', SAMPLE_CHALLENGE_2);
  assert.equal(localhostUrl, `http://localhost:3000/auth/qr-approve?c=${SAMPLE_CHALLENGE_2}`);
  assert.equal(assertQrPayloadContainsNoSecrets(localhostUrl), true);

  // Reject insecure non-local HTTP or malformed IDs
  assert.throws(() => buildQrApprovalUrl('http://evil.example.com', SAMPLE_CHALLENGE));
  assert.throws(() => buildQrApprovalUrl('javascript:alert(1)', SAMPLE_CHALLENGE));
  assert.throws(() => buildQrApprovalUrl('https://daberha-ai.ai.studio', 'short'));
});

test('assertQrPayloadContainsNoSecrets rejects URLs with tokens, cookies, passwords, or extra params', () => {
  assert.equal(
    assertQrPayloadContainsNoSecrets(
      `https://daberha-ai.ai.studio/auth/qr-approve?c=${SAMPLE_CHALLENGE}&session=abc`
    ),
    false
  );
  assert.equal(
    assertQrPayloadContainsNoSecrets(
      `https://daberha-ai.ai.studio/auth/qr-approve?c=${SAMPLE_CHALLENGE}&pollSecret=${'b'.repeat(64)}`
    ),
    false
  );
  assert.equal(
    assertQrPayloadContainsNoSecrets(
      `https://daberha-ai.ai.studio/auth/qr-approve?c=${SAMPLE_CHALLENGE}&access_token=eyJhbGciOi`
    ),
    false
  );
  assert.equal(
    assertQrPayloadContainsNoSecrets(
      `https://daberha-ai.ai.studio/auth/qr-approve?c=${SAMPLE_CHALLENGE}&password=secret`
    ),
    false
  );
  assert.equal(
    assertQrPayloadContainsNoSecrets(
      `https://daberha-ai.ai.studio/auth/qr-approve?c=${SAMPLE_CHALLENGE}&extra=1`
    ),
    false
  );
});

test('extractQrChallengeIdFromScan accepts official origin URLs and blocks phishing / XSS schemes', () => {
  const validUrl = `https://daberha-ai.ai.studio/auth/qr-approve?c=${SAMPLE_CHALLENGE}`;
  assert.deepEqual(
    extractQrChallengeIdFromScan(validUrl, 'https://daberha-ai.ai.studio'),
    { ok: true, challengeId: SAMPLE_CHALLENGE }
  );

  // Direct 64-hex challenge fallback works cleanly
  assert.deepEqual(extractQrChallengeIdFromScan(SAMPLE_CHALLENGE_2, 'https://daberha-ai.ai.studio'), {
    ok: true,
    challengeId: SAMPLE_CHALLENGE_2,
  });

  // Phishing domain is strictly rejected
  assert.deepEqual(
    extractQrChallengeIdFromScan(
      `https://phish-daberha.evil.com/auth/qr-approve?c=${SAMPLE_CHALLENGE}`,
      'https://daberha-ai.ai.studio'
    ),
    { ok: false, reason: 'untrusted_origin' }
  );

  // Dangerous schemes & wrong paths are rejected
  assert.deepEqual(
    extractQrChallengeIdFromScan('javascript:alert(document.cookie)', 'https://daberha-ai.ai.studio'),
    { ok: false, reason: 'invalid_format' }
  );
  assert.deepEqual(
    extractQrChallengeIdFromScan('data:text/html,<script>alert(1)</script>', 'https://daberha-ai.ai.studio'),
    { ok: false, reason: 'invalid_format' }
  );
  assert.deepEqual(
    extractQrChallengeIdFromScan(
      `https://daberha-ai.ai.studio/other?c=${SAMPLE_CHALLENGE}`,
      'https://daberha-ai.ai.studio'
    ),
    { ok: false, reason: 'invalid_format' }
  );
});

test('parseRequestingDeviceMetadata accurately classifies Android TV, Desktop, Mobile and masks IPs', () => {
  const tv = parseRequestingDeviceMetadata(
    'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K VH2) AppleWebKit/537.36 Chrome/108.0.5359.128 Safari/537.36',
    'android-tv',
    '192.168.1.44'
  );
  assert.equal(tv.category, 'android_tv');
  assert.equal(tv.osName, 'Sony Android TV');
  assert.equal(tv.browserName, 'Chrome');
  assert.equal(tv.ipMasked, '192.168.*.*');

  const desktop = parseRequestingDeviceMetadata(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36',
    null,
    '10.24.55.9'
  );
  assert.equal(desktop.category, 'desktop');
  assert.equal(desktop.osName, 'Windows');
  assert.equal(desktop.browserName, 'Chrome');
  assert.equal(desktop.ipMasked, '10.24.*.*');

  const mobile = parseRequestingDeviceMetadata(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
    null,
    '2001:db8:85a3::8a2e:370:7334'
  );
  assert.equal(mobile.category, 'mobile');
  assert.equal(mobile.osName, 'iOS');
  assert.equal(mobile.browserName, 'Safari');
  assert.equal(mobile.ipMasked, '2001:db8:*:*');

  assert.equal(maskIpAddress('127.0.0.1'), 'Local Network');
  assert.equal(formatQrVerifyCode('42'), '000-042');
  assert.equal(formatQrVerifyCode('482917'), '482-917');
  assert.equal(computeQrRemainingSeconds(Date.now() - 5000), 0);
});

test('Regression: 6-digit manual QR code parser accepts hyphenated, plain, spaced, and Arabic/Persian numerals', () => {
  assert.deepEqual(normalizeQrManualCode('580-562'), { digits: '580562', formatted: '580-562' });
  assert.deepEqual(normalizeQrManualCode('580562'), { digits: '580562', formatted: '580-562' });
  assert.deepEqual(normalizeQrManualCode(' 580 562 '), { digits: '580562', formatted: '580-562' });
  assert.deepEqual(normalizeQrManualCode('580–562'), { digits: '580562', formatted: '580-562' });
  assert.deepEqual(normalizeQrManualCode('٥٨٠-٥٦٢'), { digits: '580562', formatted: '580-562' });
  assert.deepEqual(normalizeQrManualCode('۵۸۰۵۶۲'), { digits: '580562', formatted: '580-562' });
  assert.deepEqual(normalizeQrManualCode('\u200e580-562\u200f'), {
    digits: '580562',
    formatted: '580-562',
  });

  // Invalid manual code formats are strictly rejected
  assert.equal(normalizeQrManualCode('580-56'), null);
  assert.equal(normalizeQrManualCode('580-5621'), null);
  assert.equal(normalizeQrManualCode('58A-562'), null);
  assert.equal(normalizeQrManualCode(''), null);

  // Unified scanner + manual parser handles manual codes, QR URLs, and blocks phishing
  assert.deepEqual(parseQrManualOrScanInput('580-562', 'https://daberha-ai.ai.studio'), {
    ok: true,
    kind: 'manual_code',
    digits: '580562',
    formatted: '580-562',
  });
  assert.deepEqual(parseQrManualOrScanInput('٥٨٠٥٦٢', 'https://daberha-ai.ai.studio'), {
    ok: true,
    kind: 'manual_code',
    digits: '580562',
    formatted: '580-562',
  });
  assert.deepEqual(
    parseQrManualOrScanInput(
      `https://daberha-ai.ai.studio/auth/qr-approve?c=${SAMPLE_CHALLENGE}`,
      'https://daberha-ai.ai.studio'
    ),
    {
      ok: true,
      kind: 'challenge',
      challengeId: SAMPLE_CHALLENGE,
    }
  );
  assert.deepEqual(
    parseQrManualOrScanInput(
      'https://evil.example.com/auth/qr-approve?code=580-562',
      'https://daberha-ai.ai.studio'
    ),
    { ok: false, reason: 'untrusted_origin' }
  );
});

