import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_HUMAN_VERIFICATION_POLICY,
  buildExpectedHostnames,
  buildPublicHumanVerificationConfig,
  evaluateAdditionalBotSignals,
  evaluateTurnstileSiteverifyResponse,
  isCloudflareTestKey,
  isHostnameAllowed,
  isLikelyTurnstileSecretKey,
  isTurnstileRequiredForAction,
  resolveTurnstileCredentialsStatus,
  sanitizeHumanVerificationPolicy,
} from './humanVerificationLogic';

test('isCloudflareTestKey detects official Cloudflare dummy site and secret keys', () => {
  assert.equal(isCloudflareTestKey('1x00000000000000000000AA'), true);
  assert.equal(isCloudflareTestKey('2x00000000000000000000AB'), true);
  assert.equal(isCloudflareTestKey('1x0000000000000000000000000000000AA'), true);
  assert.equal(isCloudflareTestKey('0x4AAAAAAARealProdKeySample12345'), false);
  assert.equal(isCloudflareTestKey(''), false);
});

test('resolveTurnstileCredentialsStatus blocks dummy test keys in production and keeps secret key server-only', () => {
  const prodStatus = resolveTurnstileCredentialsStatus({
    policySiteKey: '1x00000000000000000000AA',
    envSecretKey: '1x0000000000000000000000000000000AA',
    isProduction: true,
  });
  assert.equal(prodStatus.testKeyDetected, true);
  assert.equal(prodStatus.productionBlockedTestKey, true);
  assert.equal(prodStatus.configured, false);
  assert.equal(prodStatus.siteKey, null);

  const realProdStatus = resolveTurnstileCredentialsStatus({
    policySiteKey: '0x4AAAAAARealSiteKey999',
    envSecretKey: '0x4AAAAAARealSecretKey999',
    isProduction: true,
  });
  assert.equal(realProdStatus.configured, true);
  assert.equal(realProdStatus.siteKey, '0x4AAAAAARealSiteKey999');

  const publicCfg = buildPublicHumanVerificationConfig({
    policy: { ...DEFAULT_HUMAN_VERIFICATION_POLICY, siteKey: '0x4AAAAAARealSiteKey999' },
    envSecretKey: '0x4AAAAAARealSecretKey999',
    isProduction: true,
  });
  assert.equal(publicCfg.active, true);
  assert.equal(publicCfg.siteKey, '0x4AAAAAARealSiteKey999');
  assert.equal(JSON.stringify(publicCfg).includes('RealSecretKey'), false);
});

test('evaluateTurnstileSiteverifyResponse validates success, hostname, action, expiry, and outage retryability', () => {
  const nowMs = Date.parse('2026-12-14T12:05:00.000Z');
  const expectedHostnames = buildExpectedHostnames({
    requestHost: 'daberha.ai:443',
    appUrl: 'https://app.daberha.ai',
  });

  // 1. Valid token
  const valid = evaluateTurnstileSiteverifyResponse({
    response: {
      success: true,
      hostname: 'daberha.ai',
      action: 'register',
      challenge_ts: '2026-12-14T12:04:30.000Z',
    },
    expectedAction: 'register',
    expectedHostnames,
    tokenMaxAgeSeconds: 300,
    nowMs,
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.code, 'ok');

  // 2. Expired token (> 300s old)
  const expired = evaluateTurnstileSiteverifyResponse({
    response: {
      success: true,
      hostname: 'daberha.ai',
      action: 'register',
      challenge_ts: '2026-12-14T11:58:00.000Z',
    },
    expectedAction: 'register',
    expectedHostnames,
    tokenMaxAgeSeconds: 300,
    nowMs,
  });
  assert.equal(expired.ok, false);
  assert.equal(expired.code, 'turnstile_token_expired');
  assert.equal(expired.retryable, true);

  // 3. Wrong hostname (domain spoofing)
  const badHost = evaluateTurnstileSiteverifyResponse({
    response: {
      success: true,
      hostname: 'evil-phishing.example',
      action: 'register',
      challenge_ts: '2026-12-14T12:04:50.000Z',
    },
    expectedAction: 'register',
    expectedHostnames,
    tokenMaxAgeSeconds: 300,
    nowMs,
  });
  assert.equal(badHost.ok, false);
  assert.equal(badHost.code, 'turnstile_hostname_mismatch');

  // 4. Wrong action (cross-form token reuse)
  const badAction = evaluateTurnstileSiteverifyResponse({
    response: {
      success: true,
      hostname: 'daberha.ai',
      action: 'login',
      challenge_ts: '2026-12-14T12:04:50.000Z',
    },
    expectedAction: 'register',
    expectedHostnames,
    tokenMaxAgeSeconds: 300,
    nowMs,
  });
  assert.equal(badAction.ok, false);
  assert.equal(badAction.code, 'turnstile_action_mismatch');

  // 5. Forged token rejected by Cloudflare
  const forged = evaluateTurnstileSiteverifyResponse({
    response: {
      success: false,
      'error-codes': ['invalid-input-response'],
    },
    expectedAction: 'register',
    expectedHostnames,
    tokenMaxAgeSeconds: 300,
    nowMs,
  });
  assert.equal(forged.ok, false);
  assert.equal(forged.code, 'turnstile_invalid_token');
  assert.equal(forged.httpStatus, 403);

  // 6. Cloudflare internal error returns retryable 503 without flagging bot
  const internalErr = evaluateTurnstileSiteverifyResponse({
    response: {
      success: false,
      'error-codes': ['internal-error'],
    },
    expectedAction: 'login',
    expectedHostnames,
    tokenMaxAgeSeconds: 300,
    nowMs,
  });
  assert.equal(internalErr.ok, false);
  assert.equal(internalErr.code, 'verification_service_unavailable');
  assert.equal(internalErr.httpStatus, 503);
  assert.equal(internalErr.retryable, true);
  assert.equal(internalErr.botSuspected, false);
});

test('evaluateAdditionalBotSignals catches honeypot and instant automated form submissions while passing humans', () => {
  const now = 1_700_000_010_000;

  const honeypotHit = evaluateAdditionalBotSignals({
    honeypotValue: 'https://spam-bot.invalid',
    formRenderedAtMs: now - 5000,
    nowMs: now,
    minSubmitDelayMs: 700,
  });
  assert.equal(honeypotHit.ok, false);
  assert.equal(honeypotHit.code, 'honeypot_triggered');

  const tooFast = evaluateAdditionalBotSignals({
    honeypotValue: '',
    formRenderedAtMs: now - 120,
    nowMs: now,
    minSubmitDelayMs: 700,
  });
  assert.equal(tooFast.ok, false);
  assert.equal(tooFast.code, 'automated_submission_detected');

  const normalHuman = evaluateAdditionalBotSignals({
    honeypotValue: '',
    formRenderedAtMs: now - 3500,
    nowMs: now,
    minSubmitDelayMs: 700,
  });
  assert.equal(normalHuman.ok, true);
});

test('isTurnstileRequiredForAction respects per-page flags and escalates suspicious auth automatically', () => {
  const policy = sanitizeHumanVerificationPolicy({
    enabled: true,
    requireOnRegister: true,
    requireOnLogin: false,
    requireOnForgotPassword: true,
    requireOnSuspiciousAuth: true,
  });

  // Normal login does not require when requireOnLogin=false
  assert.equal(
    isTurnstileRequiredForAction({ policy, action: 'login', isSuspicious: false, configured: true }),
    false
  );
  // Suspicious login DOES require when requireOnSuspiciousAuth=true
  assert.equal(
    isTurnstileRequiredForAction({ policy, action: 'login', isSuspicious: true, configured: true }),
    true
  );
  // Unconfigured credentials never lock out real users
  assert.equal(
    isTurnstileRequiredForAction({ policy, action: 'register', isSuspicious: false, configured: false }),
    false
  );
  // Wildcard subdomain matching works cleanly
  assert.equal(isHostnameAllowed('api.daberha.ai', ['*.daberha.ai']), true);
  assert.equal(isHostnameAllowed('evil.com', ['*.daberha.ai']), false);
});

test('Turnstile Site Key mounts widget safely, blocks 35-char secret keys in public slot, and enforces production hostnames & actions', () => {
  const syntheticSiteKey = '0x4AAAAAAASyntheticKey01'; // 24-char public Site Key format
  const syntheticSecretKey = '0x4AAAAAAASyntheticSecretKey1234567'; // 35-char Secret Key format
  const prodHostnames = [
    'ais-pre-ntrlbsyxh2htumynt2uf5s-113543558412.europe-west2.run.app',
    'ais-dev-ntrlbsyxh2htumynt2uf5s-113543558412.europe-west2.run.app',
    'daberha.ai',
    '*.daberha.ai',
  ];

  assert.equal(isCloudflareTestKey(syntheticSiteKey), false);
  assert.equal(isLikelyTurnstileSecretKey(syntheticSiteKey), false);
  assert.equal(isLikelyTurnstileSecretKey(syntheticSecretKey), true);

  // Guard: If a 35-char Secret Key is ever accidentally placed in siteKey slot, it MUST be rejected and NEVER exposed publicly
  const leakedAttemptCfg = buildPublicHumanVerificationConfig({
    policy: sanitizeHumanVerificationPolicy({
      ...DEFAULT_HUMAN_VERIFICATION_POLICY,
      enabled: true,
      siteKey: syntheticSecretKey,
    }),
    envSecretKey: '',
    isProduction: true,
  });
  assert.equal(leakedAttemptCfg.widgetReady, false);
  assert.equal(leakedAttemptCfg.siteKey, null);
  assert.equal(JSON.stringify(leakedAttemptCfg).includes(syntheticSecretKey), false);

  const policy = sanitizeHumanVerificationPolicy({
    ...DEFAULT_HUMAN_VERIFICATION_POLICY,
    enabled: true,
    siteKey: syntheticSiteKey,
    allowedHostnames: prodHostnames,
  });

  // Without TURNSTILE_SECRET_KEY: widgetReady=true (widget mounts), active=false (does not lock out users)
  const cfgNoSecret = buildPublicHumanVerificationConfig({
    policy,
    envSecretKey: '',
    isProduction: true,
  });
  assert.equal(cfgNoSecret.widgetReady, true);
  assert.equal(cfgNoSecret.configured, false);
  assert.equal(cfgNoSecret.active, false);
  assert.equal(cfgNoSecret.siteKey, syntheticSiteKey);

  // With server-side TURNSTILE_SECRET_KEY: active=true & secret is never exposed in public config
  const cfgWithSecret = buildPublicHumanVerificationConfig({
    policy,
    envSecretKey: syntheticSecretKey,
    isProduction: true,
  });
  assert.equal(cfgWithSecret.widgetReady, true);
  assert.equal(cfgWithSecret.configured, true);
  assert.equal(cfgWithSecret.active, true);
  assert.equal(cfgWithSecret.siteKey, syntheticSiteKey);
  assert.equal(JSON.stringify(cfgWithSecret).includes(syntheticSecretKey), false);

  // Production hostname validation accepts configured Cloud Run + daberha.ai hosts and rejects spoofed hosts
  const expectedHosts = buildExpectedHostnames({
    policyAllowedHostnames: policy.allowedHostnames,
    requestHost: 'localhost:3000',
    appUrl: 'https://ais-dev-ntrlbsyxh2htumynt2uf5s-113543558412.europe-west2.run.app',
  });
  assert.equal(expectedHosts.includes('localhost'), false);

  const nowMs = Date.parse('2026-12-14T12:15:00.000Z');
  for (const action of ['register', 'login', 'forgot_password'] as const) {
    const okRes = evaluateTurnstileSiteverifyResponse({
      response: {
        success: true,
        hostname: 'ais-pre-ntrlbsyxh2htumynt2uf5s-113543558412.europe-west2.run.app',
        action,
        challenge_ts: '2026-12-14T12:14:40.000Z',
      },
      expectedAction: action,
      expectedHostnames: expectedHosts,
      tokenMaxAgeSeconds: 300,
      nowMs,
    });
    assert.equal(okRes.ok, true);
  }

  const wrongHostRes = evaluateTurnstileSiteverifyResponse({
    response: {
      success: true,
      hostname: 'attacker-clone.run.app',
      action: 'forgot_password',
      challenge_ts: '2026-12-14T12:14:40.000Z',
    },
    expectedAction: 'forgot_password',
    expectedHostnames: expectedHosts,
    tokenMaxAgeSeconds: 300,
    nowMs,
  });
  assert.equal(wrongHostRes.ok, false);
  assert.equal(wrongHostRes.code, 'turnstile_hostname_mismatch');

  const wrongActionRes = evaluateTurnstileSiteverifyResponse({
    response: {
      success: true,
      hostname: 'ais-pre-ntrlbsyxh2htumynt2uf5s-113543558412.europe-west2.run.app',
      action: 'login',
      challenge_ts: '2026-12-14T12:14:40.000Z',
    },
    expectedAction: 'forgot_password',
    expectedHostnames: expectedHosts,
    tokenMaxAgeSeconds: 300,
    nowMs,
  });
  assert.equal(wrongActionRes.ok, false);
  assert.equal(wrongActionRes.code, 'turnstile_action_mismatch');
});

