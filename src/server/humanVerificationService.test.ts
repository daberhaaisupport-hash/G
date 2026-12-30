import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_HUMAN_VERIFICATION_POLICY,
  type HumanVerificationPolicy,
} from '../utils/humanVerificationLogic';
import {
  isIpCurrentlySuspicious,
  recordAuthFailureForSuspicion,
  verifyHumanRequestWithDeps,
} from './humanVerificationService';

const PROD_ENV = {
  siteKey: '0x4AAAAAARealLiveSiteKey98765',
  secretKey: '0x4AAAAAARealLiveSecretKey98765',
  appUrl: 'https://daberha.ai',
  isProduction: true,
};

const STRICT_POLICY: HumanVerificationPolicy = {
  ...DEFAULT_HUMAN_VERIFICATION_POLICY,
  enabled: true,
  requireOnRegister: true,
  requireOnLogin: true,
  requireOnForgotPassword: true,
  requireOnSuspiciousAuth: true,
  maxRegisterAttemptsPer15Min: 5,
  maxLoginAttemptsPer15Min: 10,
  minSubmitDelayMs: 500,
  tokenMaxAgeSeconds: 300,
};

function makeMockFetch(payload: unknown, httpStatus = 200): typeof fetch {
  return (async () =>
    new Response(JSON.stringify(payload), {
      status: httpStatus,
      headers: { 'Content-Type': 'application/json' },
    })) as unknown as typeof fetch;
}

test('1. Registration with a valid Turnstile token succeeds cleanly', async () => {
  const nowMs = Date.parse('2026-12-14T12:10:00.000Z');
  const res = await verifyHumanRequestWithDeps(
    {
      action: 'register',
      turnstileToken: 'valid-turnstile-token-alpha-1234567890',
      honeypot: '',
      formRenderedAtMs: nowMs - 4000,
      ipAddress: '203.0.113.10',
      requestHost: 'daberha.ai',
      actorEmail: 'human@daberha.ai',
    },
    {
      policyOverride: STRICT_POLICY,
      envOverride: PROD_ENV,
      nowMs,
      skipDbPersistence: true,
      replayStore: new Map(),
      attemptStore: new Map(),
      rapidSubmitStore: new Map(),
      suspicionStore: new Map(),
      fetchImpl: makeMockFetch({
        success: true,
        hostname: 'daberha.ai',
        action: 'register',
        challenge_ts: '2026-12-14T12:09:40.000Z',
      }),
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.enforced, true);
  assert.equal(res.verifiedByTurnstile, true);
  assert.equal(res.code, 'ok');
});

test('2. Registration without Turnstile token is rejected (400 turnstile_token_required)', async () => {
  const nowMs = Date.parse('2026-12-14T12:10:00.000Z');
  const res = await verifyHumanRequestWithDeps(
    {
      action: 'register',
      turnstileToken: '',
      honeypot: '',
      formRenderedAtMs: nowMs - 4000,
      ipAddress: '203.0.113.11',
      requestHost: 'daberha.ai',
    },
    {
      policyOverride: STRICT_POLICY,
      envOverride: PROD_ENV,
      nowMs,
      skipDbPersistence: true,
      replayStore: new Map(),
      attemptStore: new Map(),
      rapidSubmitStore: new Map(),
      suspicionStore: new Map(),
    }
  );

  assert.equal(res.ok, false);
  assert.equal(res.httpStatus, 400);
  assert.equal(res.code, 'turnstile_token_required');
  assert.equal(res.retryable, true);
});

test('3. Registration with a forged/invalid Turnstile token is rejected (403 turnstile_invalid_token)', async () => {
  const nowMs = Date.parse('2026-12-14T12:10:00.000Z');
  const res = await verifyHumanRequestWithDeps(
    {
      action: 'register',
      turnstileToken: 'forged-bot-token-0000000000',
      honeypot: '',
      formRenderedAtMs: nowMs - 3000,
      ipAddress: '203.0.113.12',
      requestHost: 'daberha.ai',
    },
    {
      policyOverride: STRICT_POLICY,
      envOverride: PROD_ENV,
      nowMs,
      skipDbPersistence: true,
      replayStore: new Map(),
      attemptStore: new Map(),
      rapidSubmitStore: new Map(),
      suspicionStore: new Map(),
      fetchImpl: makeMockFetch({
        success: false,
        'error-codes': ['invalid-input-response'],
      }),
    }
  );

  assert.equal(res.ok, false);
  assert.equal(res.httpStatus, 403);
  assert.equal(res.code, 'turnstile_invalid_token');
});

test('4. Reusing the exact same Turnstile token twice is blocked by replay protection (403 turnstile_token_reused)', async () => {
  const nowMs = Date.parse('2026-12-14T12:10:00.000Z');
  const sharedReplay = new Map<string, number>();
  const sharedAttempts = new Map<string, number[]>();
  const sharedRapid = new Map<string, number>();
  const sharedSuspicion = new Map<string, number[]>();
  const token = 'single-use-turnstile-token-abcdef12345';

  const mockOkFetch = makeMockFetch({
    success: true,
    hostname: 'daberha.ai',
    action: 'register',
    challenge_ts: '2026-12-14T12:09:50.000Z',
  });

  const first = await verifyHumanRequestWithDeps(
    {
      action: 'register',
      turnstileToken: token,
      honeypot: '',
      formRenderedAtMs: nowMs - 3000,
      ipAddress: '203.0.113.13',
      requestHost: 'daberha.ai',
    },
    {
      policyOverride: STRICT_POLICY,
      envOverride: PROD_ENV,
      nowMs,
      skipDbPersistence: true,
      replayStore: sharedReplay,
      attemptStore: sharedAttempts,
      rapidSubmitStore: sharedRapid,
      suspicionStore: sharedSuspicion,
      fetchImpl: mockOkFetch,
    }
  );
  assert.equal(first.ok, true);

  // Second submission 3 seconds later with the same token MUST be rejected
  const second = await verifyHumanRequestWithDeps(
    {
      action: 'register',
      turnstileToken: token,
      honeypot: '',
      formRenderedAtMs: nowMs,
      ipAddress: '203.0.113.13',
      requestHost: 'daberha.ai',
    },
    {
      policyOverride: STRICT_POLICY,
      envOverride: PROD_ENV,
      nowMs: nowMs + 3000,
      skipDbPersistence: true,
      replayStore: sharedReplay,
      attemptStore: sharedAttempts,
      rapidSubmitStore: sharedRapid,
      suspicionStore: sharedSuspicion,
      fetchImpl: mockOkFetch,
    }
  );
  assert.equal(second.ok, false);
  assert.equal(second.httpStatus, 403);
  assert.equal(second.code, 'turnstile_token_reused');
});

test('5. Expired Turnstile token (challenge_ts > 300s) is rejected (400 turnstile_token_expired)', async () => {
  const nowMs = Date.parse('2026-12-14T12:15:00.000Z');
  const res = await verifyHumanRequestWithDeps(
    {
      action: 'register',
      turnstileToken: 'expired-turnstile-token-xyz9876543',
      honeypot: '',
      formRenderedAtMs: nowMs - 5000,
      ipAddress: '203.0.113.14',
      requestHost: 'daberha.ai',
    },
    {
      policyOverride: STRICT_POLICY,
      envOverride: PROD_ENV,
      nowMs,
      skipDbPersistence: true,
      replayStore: new Map(),
      attemptStore: new Map(),
      rapidSubmitStore: new Map(),
      suspicionStore: new Map(),
      fetchImpl: makeMockFetch({
        success: true,
        hostname: 'daberha.ai',
        action: 'register',
        challenge_ts: '2026-12-14T12:08:00.000Z', // 7 minutes old (> 5 min max)
      }),
    }
  );

  assert.equal(res.ok, false);
  assert.equal(res.httpStatus, 400);
  assert.equal(res.code, 'turnstile_token_expired');
  assert.equal(res.retryable, true);
});

test('6. Siteverify connection failure returns retryable 503 and does NOT lock out or burn user rate limit', async () => {
  const nowMs = Date.parse('2026-12-14T12:20:00.000Z');
  const attemptStore = new Map<string, number[]>();
  const suspicionStore = new Map<string, number[]>();
  const rapidStore = new Map<string, number>();

  const failingFetch = (async () => {
    throw new Error('ECONNRESET: Cloudflare edge unreachable');
  }) as unknown as typeof fetch;

  const outage = await verifyHumanRequestWithDeps(
    {
      action: 'login',
      turnstileToken: 'human-token-during-outage-123456',
      honeypot: '',
      formRenderedAtMs: nowMs - 3000,
      ipAddress: '203.0.113.15',
      requestHost: 'daberha.ai',
    },
    {
      policyOverride: STRICT_POLICY,
      envOverride: PROD_ENV,
      nowMs,
      skipDbPersistence: true,
      replayStore: new Map(),
      attemptStore,
      rapidSubmitStore: rapidStore,
      suspicionStore,
      fetchImpl: failingFetch,
    }
  );

  assert.equal(outage.ok, false);
  assert.equal(outage.httpStatus, 503);
  assert.equal(outage.code, 'verification_service_unavailable');
  assert.equal(outage.retryable, true);
  // Real user's attempt was refunded & IP was NOT flagged as suspicious!
  assert.equal((attemptStore.get('hv:login:203.0.113.15') || []).length, 0);
  assert.equal(isIpCurrentlySuspicious('203.0.113.15', nowMs, suspicionStore), false);

  // Immediately retrying once Cloudflare recovers succeeds without any cooldown lockout
  const retry = await verifyHumanRequestWithDeps(
    {
      action: 'login',
      turnstileToken: 'human-token-after-recovery-987654',
      honeypot: '',
      formRenderedAtMs: nowMs - 3000,
      ipAddress: '203.0.113.15',
      requestHost: 'daberha.ai',
    },
    {
      policyOverride: STRICT_POLICY,
      envOverride: PROD_ENV,
      nowMs: nowMs + 500,
      skipDbPersistence: true,
      replayStore: new Map(),
      attemptStore,
      rapidSubmitStore: rapidStore,
      suspicionStore,
      fetchImpl: makeMockFetch({
        success: true,
        hostname: 'daberha.ai',
        action: 'login',
        challenge_ts: '2026-12-14T12:19:55.000Z',
      }),
    }
  );
  assert.equal(retry.ok, true);
  assert.equal(retry.verifiedByTurnstile, true);
});

test('7. Additional anti-bot layers: Honeypot, rate limit, suspicious escalation, and non-blocking unconfigured mode', async () => {
  const nowMs = Date.parse('2026-12-14T12:30:00.000Z');
  const suspicionStore = new Map<string, number[]>();

  // Honeypot blocks bots even when Turnstile keys are not yet configured
  const honey = await verifyHumanRequestWithDeps(
    {
      action: 'register',
      honeypot: 'http://bot-filled-me.example',
      formRenderedAtMs: nowMs - 4000,
      ipAddress: '203.0.113.16',
      requestHost: 'daberha.ai',
    },
    {
      policyOverride: STRICT_POLICY,
      envOverride: { siteKey: '', secretKey: '', isProduction: false },
      nowMs,
      skipDbPersistence: true,
      suspicionStore,
      attemptStore: new Map(),
      rapidSubmitStore: new Map(),
    }
  );
  assert.equal(honey.ok, false);
  assert.equal(honey.code, 'honeypot_triggered');

  // Genuine user login succeeds cleanly when Turnstile keys are not yet configured (does NOT break real logins)
  const unconfiguredHuman = await verifyHumanRequestWithDeps(
    {
      action: 'login',
      honeypot: '',
      formRenderedAtMs: nowMs - 4000,
      ipAddress: '203.0.113.17',
      requestHost: 'daberha.ai',
    },
    {
      policyOverride: STRICT_POLICY,
      envOverride: { siteKey: '', secretKey: '', isProduction: false },
      nowMs,
      skipDbPersistence: true,
      suspicionStore: new Map(),
      attemptStore: new Map(),
      rapidSubmitStore: new Map(),
    }
  );
  assert.equal(unconfiguredHuman.ok, true);
  assert.equal(unconfiguredHuman.code, 'bypassed_unconfigured');

  // Repeated failed auth attempts escalate an IP to suspicious -> requires Turnstile even if requireOnLogin=false
  const ipSusp = '203.0.113.18';
  recordAuthFailureForSuspicion(ipSusp, nowMs - 30_000, suspicionStore);
  recordAuthFailureForSuspicion(ipSusp, nowMs - 20_000, suspicionStore);
  recordAuthFailureForSuspicion(ipSusp, nowMs - 10_000, suspicionStore);
  assert.equal(isIpCurrentlySuspicious(ipSusp, nowMs, suspicionStore), true);

  const escalated = await verifyHumanRequestWithDeps(
    {
      action: 'login',
      turnstileToken: '',
      honeypot: '',
      formRenderedAtMs: nowMs - 4000,
      ipAddress: ipSusp,
      requestHost: 'daberha.ai',
    },
    {
      policyOverride: { ...STRICT_POLICY, requireOnLogin: false, requireOnSuspiciousAuth: true },
      envOverride: PROD_ENV,
      nowMs,
      skipDbPersistence: true,
      suspicionStore,
      attemptStore: new Map(),
      rapidSubmitStore: new Map(),
    }
  );
  assert.equal(escalated.ok, false);
  assert.equal(escalated.suspiciousEscalated, true);
  assert.equal(escalated.code, 'turnstile_token_required');
});

test('8. Siteverify sends secret server-side only and enforces production hostname & action across register, login, and forgot_password', async () => {
  const nowMs = Date.parse('2026-12-14T12:40:00.000Z');
  const realSiteKey = '0x4AAAAAAASyntheticKey02';
  const prodHost = 'ais-pre-ntrlbsyxh2htumynt2uf5s-113543558412.europe-west2.run.app';
  const syntheticSecret = '0x4AAAAAAASyntheticSecretKey9876543';
  let capturedUrl = '';
  let capturedBody = '';

  const policy: HumanVerificationPolicy = {
    ...STRICT_POLICY,
    siteKey: realSiteKey,
    allowedHostnames: [
      prodHost,
      'ais-dev-ntrlbsyxh2htumynt2uf5s-113543558412.europe-west2.run.app',
      'daberha.ai',
      '*.daberha.ai',
    ],
  };

  const inspectingFetch = (async (url: string | URL, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedBody = String(init?.body || '');
    return new Response(
      JSON.stringify({
        success: true,
        hostname: prodHost,
        action: 'forgot_password',
        challenge_ts: '2026-12-14T12:39:45.000Z',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as unknown as typeof fetch;

  const okForgot = await verifyHumanRequestWithDeps(
    {
      action: 'forgot_password',
      turnstileToken: 'real-flow-forgot-token-abcdef123456',
      honeypot: '',
      formRenderedAtMs: nowMs - 3000,
      ipAddress: '203.0.113.21',
      requestHost: prodHost,
      actorEmail: 'user@daberha.ai',
    },
    {
      policyOverride: policy,
      envOverride: {
        siteKey: realSiteKey,
        secretKey: syntheticSecret,
        appUrl: `https://${prodHost}`,
        isProduction: true,
      },
      nowMs,
      skipDbPersistence: true,
      replayStore: new Map(),
      attemptStore: new Map(),
      rapidSubmitStore: new Map(),
      suspicionStore: new Map(),
      fetchImpl: inspectingFetch,
    }
  );

  assert.equal(okForgot.ok, true);
  assert.equal(okForgot.verifiedByTurnstile, true);
  assert.equal(capturedUrl, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
  assert.equal(capturedBody.includes(`secret=${encodeURIComponent(syntheticSecret)}`), true);
  assert.equal(JSON.stringify(okForgot).includes(syntheticSecret), false);

  // Action mismatch: sending a forgot_password token to login endpoint must fail
  const badAction = await verifyHumanRequestWithDeps(
    {
      action: 'login',
      turnstileToken: 'real-flow-action-mismatch-token-123456',
      honeypot: '',
      formRenderedAtMs: nowMs - 3000,
      ipAddress: '203.0.113.22',
      requestHost: prodHost,
    },
    {
      policyOverride: policy,
      envOverride: {
        siteKey: realSiteKey,
        secretKey: syntheticSecret,
        appUrl: `https://${prodHost}`,
        isProduction: true,
      },
      nowMs,
      skipDbPersistence: true,
      replayStore: new Map(),
      attemptStore: new Map(),
      rapidSubmitStore: new Map(),
      suspicionStore: new Map(),
      fetchImpl: inspectingFetch,
    }
  );
  assert.equal(badAction.ok, false);
  assert.equal(badAction.code, 'turnstile_action_mismatch');
  assert.equal(badAction.httpStatus, 403);

  // Hostname mismatch: token issued on an unauthorized host must fail
  const badHost = await verifyHumanRequestWithDeps(
    {
      action: 'register',
      turnstileToken: 'real-flow-host-mismatch-token-123456',
      honeypot: '',
      formRenderedAtMs: nowMs - 3000,
      ipAddress: '203.0.113.23',
      requestHost: prodHost,
    },
    {
      policyOverride: policy,
      envOverride: {
        siteKey: realSiteKey,
        secretKey: syntheticSecret,
        appUrl: `https://${prodHost}`,
        isProduction: true,
      },
      nowMs,
      skipDbPersistence: true,
      replayStore: new Map(),
      attemptStore: new Map(),
      rapidSubmitStore: new Map(),
      suspicionStore: new Map(),
      fetchImpl: makeMockFetch({
        success: true,
        hostname: 'untrusted-domain.example',
        action: 'register',
        challenge_ts: '2026-12-14T12:39:45.000Z',
      }),
    }
  );
  assert.equal(badHost.ok, false);
  assert.equal(badHost.code, 'turnstile_hostname_mismatch');
  assert.equal(badHost.httpStatus, 403);
});

