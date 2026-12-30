import 'dotenv/config';
import crypto from 'crypto';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { closePool, db } from '../db/index.ts';
import { siteSettings, users } from '../db/schema.ts';
import { issueMobileAuthBridgeCode } from './mobileAuthBridge.ts';
import {
  QR_QUICK_LOGIN_KEY_PREFIX,
  completeQrLoginChallenge,
  createQrLoginChallenge,
  decideQrLoginChallenge,
  inspectQrLoginChallenge,
  pollQrLoginChallenge,
} from './qrQuickLoginService.ts';
import {
  assertQrPayloadContainsNoSecrets,
  buildQrApprovalUrl,
  parseRequestingDeviceMetadata,
} from '../utils/qrQuickLoginLogic.ts';

const BASE_URL = 'http://localhost:3000';

after(async () => {
  await closePool();
});

test('QR Quick Login generates unique 256-bit challenges, stores only hashes, and completes single-use approval', async () => {
  const device = parseRequestingDeviceMetadata(
    'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K VH2) Chrome/108.0.5359.128 Safari/537.36',
    'android-tv',
    '192.168.10.22'
  );
  const first = await createQrLoginChallenge(device);
  const second = await createQrLoginChallenge(device);

  assert.notEqual(first.challengeId, second.challengeId);
  assert.notEqual(first.pollSecret, second.pollSecret);
  assert.equal(first.expiresInSec, 60);
  assert.match(first.verifyCode, /^\d{3}-\d{3}$/);

  const qrPayload = buildQrApprovalUrl('https://daberha-ai.ai.studio', first.challengeId);
  assert.equal(assertQrPayloadContainsNoSecrets(qrPayload), true);
  assert.equal(qrPayload.includes(first.pollSecret), false);

  // Confirm DB stores ONLY SHA-256 hash — NEVER raw challengeId or raw pollSecret
  const challengeHash = crypto.createHash('sha256').update(first.challengeId).digest('hex');
  const dbKey = `${QR_QUICK_LOGIN_KEY_PREFIX}${challengeHash}`;
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, dbKey)).limit(1);
  assert.ok(row);
  assert.equal(row.value.includes(first.challengeId), false);
  assert.equal(row.value.includes(first.pollSecret), false);

  // Confirm protected records NEVER leak in /api/public/config
  const pubRes = await fetch(`${BASE_URL}/api/public/config`);
  assert.equal(pubRes.status, 200);
  const pubText = await pubRes.text();
  assert.equal(pubText.includes(QR_QUICK_LOGIN_KEY_PREFIX), false);

  // Wrong pollSecret is strictly rejected (prevents shoulder-surfing hijack)
  const badPoll = await pollQrLoginChallenge({
    rawChallengeId: first.challengeId,
    rawPollSecret: 'f'.repeat(64),
  });
  assert.deepEqual(badPoll, { ok: false, reason: 'unauthorized' });

  // Valid poll initially returns waiting_scan
  const poll1 = await pollQrLoginChallenge({
    rawChallengeId: first.challengeId,
    rawPollSecret: first.pollSecret,
  });
  assert.equal(poll1.ok, true);
  if (poll1.ok) {
    assert.equal(poll1.status, 'waiting_scan');
    assert.ok(poll1.remainingSec > 0 && poll1.remainingSec <= 60);
  }

  // Phone inspects QR -> transitions to scanned
  const inspected = await inspectQrLoginChallenge(first.challengeId);
  assert.equal(inspected.ok, true);
  if (inspected.ok) {
    assert.equal(inspected.status, 'scanned');
    assert.equal(inspected.verifyCode, first.verifyCode);
    assert.equal(inspected.deviceSummary.category, 'android_tv');
  }

  // TV poll immediately sees scanned (awaiting explicit approval)
  const poll2 = await pollQrLoginChallenge({
    rawChallengeId: first.challengeId,
    rawPollSecret: first.pollSecret,
  });
  assert.equal(poll2.ok, true);
  if (poll2.ok) {
    assert.equal(poll2.status, 'scanned');
  }

  // Explicit approval from trusted phone user
  const approved = await decideQrLoginChallenge({
    rawChallengeId: first.challengeId,
    approverUserId: 1,
    decision: 'approve',
  });
  assert.equal(approved.ok, true);

  // Re-approving an already decided challenge is blocked
  const doubleApprove = await decideQrLoginChallenge({
    rawChallengeId: first.challengeId,
    approverUserId: 1,
    decision: 'approve',
  });
  assert.deepEqual(doubleApprove, { ok: false, reason: 'already_decided' });

  // TV poll receives approved + single-use claimToken ONCE
  const poll3 = await pollQrLoginChallenge({
    rawChallengeId: first.challengeId,
    rawPollSecret: first.pollSecret,
  });
  assert.equal(poll3.ok, true);
  let claimToken = '';
  if (poll3.ok) {
    assert.equal(poll3.status, 'approved');
    assert.match(poll3.claimToken || '', /^[a-f0-9]{64}$/);
    claimToken = poll3.claimToken || '';
  }

  // Second poll NEVER re-issues claimToken
  const poll4 = await pollQrLoginChallenge({
    rawChallengeId: first.challengeId,
    rawPollSecret: first.pollSecret,
  });
  assert.equal(poll4.ok, true);
  if (poll4.ok) {
    assert.equal(poll4.claimToken, undefined);
  }

  // Wrong claimToken cannot steal or delete the pending claim
  const badComplete = await completeQrLoginChallenge({
    rawChallengeId: first.challengeId,
    rawPollSecret: first.pollSecret,
    rawClaimToken: '0'.repeat(64),
  });
  assert.deepEqual(badComplete, { ok: false, reason: 'unauthorized' });

  // Valid atomic complete succeeds ONCE and deletes DB row
  const completed = await completeQrLoginChallenge({
    rawChallengeId: first.challengeId,
    rawPollSecret: first.pollSecret,
    rawClaimToken: claimToken,
  });
  assert.equal(completed.ok, true);
  if (completed.ok) {
    assert.equal(completed.userId, 1);
  }

  // QR Replay Attack on complete is strictly blocked
  const replay = await completeQrLoginChallenge({
    rawChallengeId: first.challengeId,
    rawPollSecret: first.pollSecret,
    rawClaimToken: claimToken,
  });
  assert.deepEqual(replay, { ok: false, reason: 'invalid_or_expired' });

  // Clean up unused second challenge
  const secondHash = crypto.createHash('sha256').update(second.challengeId).digest('hex');
  await db.delete(siteSettings).where(eq(siteSettings.key, `${QR_QUICK_LOGIN_KEY_PREFIX}${secondHash}`));
});

test('QR Quick Login handles explicit rejection and strict 60s expiration', async () => {
  const device = parseRequestingDeviceMetadata('Mozilla/5.0 (Windows NT 10.0) Chrome/128.0', null, '10.0.0.5');
  const rejectedChallenge = await createQrLoginChallenge(device);

  const rejectRes = await decideQrLoginChallenge({
    rawChallengeId: rejectedChallenge.challengeId,
    approverUserId: 1,
    decision: 'reject',
  });
  assert.equal(rejectRes.ok, true);

  const pollAfterReject = await pollQrLoginChallenge({
    rawChallengeId: rejectedChallenge.challengeId,
    rawPollSecret: rejectedChallenge.pollSecret,
  });
  assert.equal(pollAfterReject.ok, true);
  if (pollAfterReject.ok) {
    assert.equal(pollAfterReject.status, 'rejected');
  }

  // Force an expired challenge row directly in PostgreSQL to verify strict 60s expiration enforcement
  const rawExpiredId = crypto.randomBytes(32).toString('hex');
  const rawExpiredSecret = crypto.randomBytes(32).toString('hex');
  const expiredHash = crypto.createHash('sha256').update(rawExpiredId).digest('hex');
  const expiredKey = `${QR_QUICK_LOGIN_KEY_PREFIX}${expiredHash}`;
  const pastMs = Date.now() - 5_000;

  await db.insert(siteSettings).values({
    key: expiredKey,
    value: JSON.stringify({
      version: 1,
      challengeHash: expiredHash,
      pollSecretHash: crypto.createHash('sha256').update(rawExpiredSecret).digest('hex'),
      claimTokenHash: null,
      verifyCode: '123-456',
      status: 'pending',
      deviceSummary: device,
      createdAtMs: pastMs - 60_000,
      expiresAtMs: pastMs,
      scannedAtMs: null,
      approvedAtMs: null,
      approvedByUserId: null,
      pollCount: 0,
    }),
    updatedAt: new Date(pastMs),
  });

  const inspectExpired = await inspectQrLoginChallenge(rawExpiredId);
  assert.deepEqual(inspectExpired, { ok: false, reason: 'expired' });

  // Verify expired row was cleaned up automatically
  const leftover = await db.select().from(siteSettings).where(eq(siteSettings.key, expiredKey));
  assert.equal(leftover.length, 0);
});

test('Live HTTP QR Quick Login API enforces authentication, permissions policy, and completes real TV session grant', async () => {
  // 1. Verify Permissions-Policy allows same-origin camera for QR scanning
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  assert.equal(healthRes.status, 200);
  const permPolicy = healthRes.headers.get('permissions-policy') || '';
  assert.ok(permPolicy.includes('camera=(self)'));

  // 2. Unauthenticated inspect & approve MUST be rejected with 401
  const fakeChallenge = 'c'.repeat(64);
  const unauthInspect = await fetch(`${BASE_URL}/api/auth/qr/inspect?c=${fakeChallenge}`);
  assert.equal(unauthInspect.status, 401);

  const unauthApprove = await fetch(`${BASE_URL}/api/auth/qr/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ challengeId: fakeChallenge, decision: 'approve' }),
  });
  assert.equal(unauthApprove.status, 401);

  // 3. Full live HTTP TV + Trusted Phone flow
  const tvCreateRes = await fetch(`${BASE_URL}/api/auth/qr/create`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'X-Daberha-Client': 'android-tv',
      'User-Agent': 'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K VH2) Chrome/108.0.5359.128 Safari/537.36',
    },
    body: JSON.stringify({}),
  });
  assert.equal(tvCreateRes.status, 200);
  const created = (await tvCreateRes.json()) as {
    ok: boolean;
    challengeId: string;
    pollSecret: string;
    verifyCode: string;
    expiresInSec: number;
    deviceSummary: { category: string };
  };
  assert.equal(created.ok, true);
  assert.equal(created.expiresInSec, 60);
  assert.equal(created.deviceSummary.category, 'android_tv');

  // Wrong pollSecret via HTTP returns 401
  const badPollHttp = await fetch(`${BASE_URL}/api/auth/qr/poll`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ challengeId: created.challengeId, pollSecret: 'd'.repeat(64) }),
  });
  assert.equal(badPollHttp.status, 401);

  // Authenticate a temporary trusted phone session using an existing user & ephemeral bridge code
  const [existingUser] = await db.select({ id: users.id }).from(users).limit(1);
  assert.ok(existingUser, 'Expected at least one seeded user');
  const bridge = await issueMobileAuthBridgeCode(existingUser.id, '/');
  const phoneExchangeRes = await fetch(`${BASE_URL}/api/auth/mobile-bridge/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ code: bridge.code }),
  });
  assert.equal(phoneExchangeRes.status, 200);
  const phoneData = (await phoneExchangeRes.json()) as { token: string };
  assert.ok(phoneData.token);

  try {
    // Trusted phone inspects the TV challenge
    const phoneInspectRes = await fetch(
      `${BASE_URL}/api/auth/qr/inspect?c=${encodeURIComponent(created.challengeId)}`,
      {
        headers: {
          Authorization: `Bearer ${phoneData.token}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      }
    );
    assert.equal(phoneInspectRes.status, 200);
    const inspected = (await phoneInspectRes.json()) as {
      ok: boolean;
      verifyCode: string;
      deviceSummary: { category: string };
    };
    assert.equal(inspected.ok, true);
    assert.equal(inspected.verifyCode, created.verifyCode);
    assert.equal(inspected.deviceSummary.category, 'android_tv');

    // Trusted phone explicitly approves
    const phoneApproveRes = await fetch(`${BASE_URL}/api/auth/qr/approve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${phoneData.token}`,
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ challengeId: created.challengeId, decision: 'approve' }),
    });
    assert.equal(phoneApproveRes.status, 200);

    // TV polls and receives approved + single-use claimToken
    const tvPollRes = await fetch(`${BASE_URL}/api/auth/qr/poll`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Daberha-Client': 'android-tv',
      },
      body: JSON.stringify({
        challengeId: created.challengeId,
        pollSecret: created.pollSecret,
      }),
    });
    assert.equal(tvPollRes.status, 200);
    const tvPoll = (await tvPollRes.json()) as { status: string; claimToken?: string };
    assert.equal(tvPoll.status, 'approved');
    assert.ok(tvPoll.claimToken);

    // TV completes and receives fresh independent session + HttpOnly cookie
    const tvCompleteRes = await fetch(`${BASE_URL}/api/auth/qr/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Daberha-Client': 'android-tv',
        'User-Agent': 'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K VH2) Chrome/108.0.5359.128 Safari/537.36',
      },
      body: JSON.stringify({
        challengeId: created.challengeId,
        pollSecret: created.pollSecret,
        claimToken: tvPoll.claimToken,
      }),
    });
    assert.equal(tvCompleteRes.status, 200);
    const tvCookie = tvCompleteRes.headers.get('set-cookie') || '';
    assert.ok(tvCookie.includes('HttpOnly'));
    const tvSession = (await tvCompleteRes.json()) as { authenticated: boolean; token: string };
    assert.equal(tvSession.authenticated, true);
    assert.ok(tvSession.token);
    assert.notEqual(tvSession.token, phoneData.token); // Independent TV session!

    // Replay attack on /api/auth/qr/complete returns 401
    const replayHttp = await fetch(`${BASE_URL}/api/auth/qr/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({
        challengeId: created.challengeId,
        pollSecret: created.pollSecret,
        claimToken: tvPoll.claimToken,
      }),
    });
    assert.equal(replayHttp.status, 401);

    // Clean up temporary TV session
    await fetch(`${BASE_URL}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tvSession.token}`, 'X-Requested-With': 'XMLHttpRequest' },
    });
  } finally {
    // Clean up temporary trusted phone session
    await fetch(`${BASE_URL}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${phoneData.token}`, 'X-Requested-With': 'XMLHttpRequest' },
    });
  }
});

test('Regression: 6-digit manual code shown under QR links to the exact same session, approves TV login, and blocks wrong/reused/expired codes', async () => {
  // 1. TV creates a QR login challenge
  const tvCreateRes = await fetch(`${BASE_URL}/api/auth/qr/create`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'X-Daberha-Client': 'android-tv',
      'User-Agent': 'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K VH2) Chrome/108.0.5359.128 Safari/537.36',
    },
    body: JSON.stringify({}),
  });
  assert.equal(tvCreateRes.status, 200);
  const created = (await tvCreateRes.json()) as {
    ok: boolean;
    challengeId: string;
    pollSecret: string;
    verifyCode: string;
  };
  assert.equal(created.ok, true);
  assert.match(created.verifyCode, /^\d{3}-\d{3}$/);

  // Ensure manual code index NEVER leaks in /api/public/config
  const pubRes = await fetch(`${BASE_URL}/api/public/config`);
  const pubText = await pubRes.text();
  assert.equal(pubText.includes('qr_quick_login_code:'), false);

  // Authenticate temporary trusted phone session
  const [existingUser] = await db.select({ id: users.id }).from(users).limit(1);
  assert.ok(existingUser);
  const bridge = await issueMobileAuthBridgeCode(existingUser.id, '/');
  const phoneExchangeRes = await fetch(`${BASE_URL}/api/auth/mobile-bridge/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ code: bridge.code }),
  });
  const phoneData = (await phoneExchangeRes.json()) as { token: string };

  try {
    // 2. Wrong 6-digit code MUST be rejected with 404
    const wrongCode = created.verifyCode === '000-000' ? '999-999' : '000-000';
    const wrongInspect = await fetch(
      `${BASE_URL}/api/auth/qr/inspect?code=${encodeURIComponent(wrongCode)}`,
      {
        headers: {
          Authorization: `Bearer ${phoneData.token}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      }
    );
    assert.equal(wrongInspect.status, 404);

    // 3. Entering the exact 6-digit code WITHOUT hyphen (e.g. "580562") MUST succeed and match the TV
    const plainDigits = created.verifyCode.replace('-', '');
    const inspectNoHyphen = await fetch(
      `${BASE_URL}/api/auth/qr/inspect?code=${encodeURIComponent(plainDigits)}`,
      {
        headers: {
          Authorization: `Bearer ${phoneData.token}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      }
    );
    assert.equal(inspectNoHyphen.status, 200);
    const inspected = (await inspectNoHyphen.json()) as {
      ok: boolean;
      verifyCode: string;
      deviceSummary: { category: string };
    };
    assert.equal(inspected.ok, true);
    assert.equal(inspected.verifyCode, created.verifyCode);
    assert.equal(inspected.deviceSummary.category, 'android_tv');

    // TV poll immediately reflects 'scanned' from the manual code inspect!
    const tvPollScanned = await fetch(`${BASE_URL}/api/auth/qr/poll`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Daberha-Client': 'android-tv',
      },
      body: JSON.stringify({
        challengeId: created.challengeId,
        pollSecret: created.pollSecret,
      }),
    });
    assert.equal(((await tvPollScanned.json()) as { status: string }).status, 'scanned');

    // 4. Phone approves explicitly using the hyphenated 6-digit manual code ("580-562")
    const approveRes = await fetch(`${BASE_URL}/api/auth/qr/approve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${phoneData.token}`,
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        manualCode: created.verifyCode,
        decision: 'approve',
      }),
    });
    assert.equal(approveRes.status, 200);

    // 5. Reusing the same 6-digit manual code after approval MUST fail
    const reuseInspect = await fetch(
      `${BASE_URL}/api/auth/qr/inspect?code=${encodeURIComponent(created.verifyCode)}`,
      {
        headers: {
          Authorization: `Bearer ${phoneData.token}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      }
    );
    assert.equal(reuseInspect.status, 404);

    // 6. TV polls its original challengeId + pollSecret -> gets approved + claimToken -> completes login!
    const tvPollApproved = await fetch(`${BASE_URL}/api/auth/qr/poll`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Daberha-Client': 'android-tv',
      },
      body: JSON.stringify({
        challengeId: created.challengeId,
        pollSecret: created.pollSecret,
      }),
    });
    const pollData = (await tvPollApproved.json()) as { status: string; claimToken?: string };
    assert.equal(pollData.status, 'approved');
    assert.ok(pollData.claimToken);

    const tvCompleteRes = await fetch(`${BASE_URL}/api/auth/qr/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-Daberha-Client': 'android-tv',
      },
      body: JSON.stringify({
        challengeId: created.challengeId,
        pollSecret: created.pollSecret,
        claimToken: pollData.claimToken,
      }),
    });
    assert.equal(tvCompleteRes.status, 200);
    const tvSession = (await tvCompleteRes.json()) as { authenticated: boolean; token: string };
    assert.equal(tvSession.authenticated, true);
    assert.ok(tvSession.token);

    // 7. Expired manual code MUST return 410 expired
    const expiredManualDigits = '741852';
    const expiredCodeHash = crypto
      .createHash('sha256')
      .update(`qr_manual_v1:${expiredManualDigits}`)
      .digest('hex');
    const expiredCodeKey = `qr_quick_login_code:${expiredCodeHash}`;
    await db
      .insert(siteSettings)
      .values({
        key: expiredCodeKey,
        value: JSON.stringify({
          challengeHash: 'e'.repeat(64),
          expiresAtMs: Date.now() - 5_000,
        }),
        updatedAt: new Date(Date.now() - 65_000),
      })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: {
          value: JSON.stringify({
            challengeHash: 'e'.repeat(64),
            expiresAtMs: Date.now() - 5_000,
          }),
          updatedAt: new Date(Date.now() - 65_000),
        },
      });
    const expiredInspect = await fetch(
      `${BASE_URL}/api/auth/qr/inspect?code=741-852`,
      {
        headers: {
          Authorization: `Bearer ${phoneData.token}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      }
    );
    assert.equal(expiredInspect.status, 410);

    // Clean up temporary TV session
    await fetch(`${BASE_URL}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tvSession.token}`, 'X-Requested-With': 'XMLHttpRequest' },
    });
  } finally {
    await fetch(`${BASE_URL}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${phoneData.token}`, 'X-Requested-With': 'XMLHttpRequest' },
    });
  }
});

