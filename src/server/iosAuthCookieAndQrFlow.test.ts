import 'dotenv/config';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { closePool, db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { clearSessionCookie, setSessionCookie } from './authMiddleware.ts';
import { issueMobileAuthBridgeCode } from './mobileAuthBridge.ts';

const BASE_URL = 'http://localhost:3000';
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 DaberhaIosApp/1.0.1';
const ANDROID_APK_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36 DaberhaAndroidApp/1.0';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

function createMockReqRes(userAgent: string, https: boolean) {
  const appended: string[] = [];
  const req = {
    secure: https,
    headers: {
      'user-agent': userAgent,
      ...(https ? { 'x-forwarded-proto': 'https' } : {}),
    },
  } as unknown as Request;
  const res = {
    append(name: string, value: string) {
      if (name.toLowerCase() === 'set-cookie') {
        appended.push(value);
      }
      return this;
    },
  } as unknown as Response;
  return { req, res, appended };
}

after(async () => {
  await closePool();
});

test('setSessionCookie & clearSessionCookie emit SameSite=Lax (no Partitioned) for iOS WKWebView HTTPS and leave Android/Desktop unchanged', () => {
  const fakeToken = 'a'.repeat(64);

  // 1. iOS WKWebView HTTPS -> Secure; SameSite=Lax (NO Partitioned)
  const iosSet = createMockReqRes(IPHONE_UA, true);
  setSessionCookie(iosSet.req, iosSet.res, fakeToken, 3600);
  assert.equal(iosSet.appended.length, 1);
  assert.ok(iosSet.appended[0].includes('HttpOnly'));
  assert.ok(iosSet.appended[0].includes('Secure'));
  assert.ok(iosSet.appended[0].includes('SameSite=Lax'));
  assert.equal(iosSet.appended[0].includes('Partitioned'), false);

  // 2. iOS WKWebView HTTPS logout clears BOTH SameSite=Lax and legacy Partitioned cookie
  const iosClear = createMockReqRes(IPHONE_UA, true);
  clearSessionCookie(iosClear.req, iosClear.res);
  assert.equal(iosClear.appended.length, 2);
  assert.ok(iosClear.appended[0].includes('Max-Age=0'));
  assert.ok(iosClear.appended[0].includes('SameSite=Lax'));
  assert.ok(iosClear.appended[1].includes('Max-Age=0'));
  assert.ok(iosClear.appended[1].includes('Partitioned'));

  // 3. Android APK WebView HTTPS remains UNCHANGED (SameSite=None, no Partitioned)
  const apkSet = createMockReqRes(ANDROID_APK_UA, true);
  setSessionCookie(apkSet.req, apkSet.res, fakeToken, 3600);
  assert.equal(apkSet.appended.length, 1);
  assert.ok(apkSet.appended[0].includes('SameSite=None'));
  assert.equal(apkSet.appended[0].includes('Partitioned'), false);

  // 4. Desktop Web HTTPS remains UNCHANGED (SameSite=None; Partitioned)
  const webSet = createMockReqRes(DESKTOP_UA, true);
  setSessionCookie(webSet.req, webSet.res, fakeToken, 3600);
  assert.equal(webSet.appended.length, 1);
  assert.ok(webSet.appended[0].includes('SameSite=None'));
  assert.ok(webSet.appended[0].includes('Partitioned'));
});

test('Live HTTP Bidirectional QR Quick Login: iPhone <-> Android full pairing + iOS session cookie policy', async () => {
  const [existingUser] = await db.select({ id: users.id }).from(users).limit(1);
  assert.ok(existingUser, 'Expected at least one seeded user');

  // Seed an authenticated iPhone session via /api/auth/mobile-bridge/exchange (exact iOS OAuth handoff path!)
  const iosBridge = await issueMobileAuthBridgeCode(existingUser.id, '/');
  const iosExchangeRes = await fetch(`${BASE_URL}/api/auth/mobile-bridge/exchange`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'User-Agent': IPHONE_UA,
      'X-Forwarded-Proto': 'https',
    },
    body: JSON.stringify({ code: iosBridge.code }),
  });
  assert.equal(iosExchangeRes.status, 200);
  const iosExchangeCookie = iosExchangeRes.headers.get('set-cookie') || '';
  assert.ok(iosExchangeCookie.includes('HttpOnly'));
  assert.ok(iosExchangeCookie.includes('SameSite=Lax'));
  assert.equal(iosExchangeCookie.includes('Partitioned'), false);
  const iosAuth = (await iosExchangeRes.json()) as { token: string; returnTo: string };
  assert.ok(iosAuth.token);
  assert.equal(iosAuth.returnTo, '/');

  let androidSessionToken = '';
  let secondIosSessionToken = '';

  try {
    // ── Direction A: Android displays QR -> Authenticated iPhone scans & approves -> Android logs in ──
    const androidCreateRes = await fetch(`${BASE_URL}/api/auth/qr/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'User-Agent': ANDROID_APK_UA,
      },
      body: JSON.stringify({}),
    });
    assert.equal(androidCreateRes.status, 200);
    const androidQr = (await androidCreateRes.json()) as {
      challengeId: string;
      pollSecret: string;
      verifyCode: string;
      deviceSummary: { deviceLabel: string };
    };
    assert.equal(androidQr.deviceSummary.deviceLabel, 'Android · DABERHA App');

    // iPhone inspects Android's QR challenge
    const iosInspectRes = await fetch(
      `${BASE_URL}/api/auth/qr/inspect?c=${encodeURIComponent(androidQr.challengeId)}`,
      {
        headers: {
          Authorization: `Bearer ${iosAuth.token}`,
          'X-Requested-With': 'XMLHttpRequest',
          'User-Agent': IPHONE_UA,
        },
      }
    );
    assert.equal(iosInspectRes.status, 200);
    const iosInspectData = (await iosInspectRes.json()) as {
      verifyCode: string;
      deviceSummary: { deviceLabel: string };
    };
    assert.equal(iosInspectData.verifyCode, androidQr.verifyCode);
    assert.equal(iosInspectData.deviceSummary.deviceLabel, 'Android · DABERHA App');

    // iPhone approves Android's login
    const iosApproveRes = await fetch(`${BASE_URL}/api/auth/qr/approve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${iosAuth.token}`,
        'X-Requested-With': 'XMLHttpRequest',
        'User-Agent': IPHONE_UA,
      },
      body: JSON.stringify({ challengeId: androidQr.challengeId, decision: 'approve' }),
    });
    assert.equal(iosApproveRes.status, 200);

    // Android polls & claims its new session
    const androidPollRes = await fetch(`${BASE_URL}/api/auth/qr/poll`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'User-Agent': ANDROID_APK_UA,
      },
      body: JSON.stringify({ challengeId: androidQr.challengeId, pollSecret: androidQr.pollSecret }),
    });
    const androidPoll = (await androidPollRes.json()) as { status: string; claimToken?: string };
    assert.equal(androidPoll.status, 'approved');
    assert.ok(androidPoll.claimToken);

    const androidCompleteRes = await fetch(`${BASE_URL}/api/auth/qr/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'User-Agent': ANDROID_APK_UA,
      },
      body: JSON.stringify({
        challengeId: androidQr.challengeId,
        pollSecret: androidQr.pollSecret,
        claimToken: androidPoll.claimToken,
      }),
    });
    assert.equal(androidCompleteRes.status, 200);
    const androidComplete = (await androidCompleteRes.json()) as { authenticated: boolean; token: string };
    assert.equal(androidComplete.authenticated, true);
    androidSessionToken = androidComplete.token;
    assert.ok(androidSessionToken);

    // ── Direction B: iPhone displays QR -> Authenticated Android scans & approves -> iPhone logs in ──
    const iosCreateRes = await fetch(`${BASE_URL}/api/auth/qr/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'User-Agent': IPHONE_UA,
      },
      body: JSON.stringify({}),
    });
    assert.equal(iosCreateRes.status, 200);
    const iosQr = (await iosCreateRes.json()) as {
      challengeId: string;
      pollSecret: string;
      verifyCode: string;
      deviceSummary: { deviceLabel: string; osName: string; browserName: string };
    };
    assert.equal(iosQr.deviceSummary.osName, 'iOS');
    assert.equal(iosQr.deviceSummary.browserName, 'DABERHA App');
    assert.equal(iosQr.deviceSummary.deviceLabel, 'iOS · DABERHA App');

    // Android inspects & approves iPhone's QR
    const androidInspectRes = await fetch(
      `${BASE_URL}/api/auth/qr/inspect?c=${encodeURIComponent(iosQr.challengeId)}`,
      {
        headers: {
          Authorization: `Bearer ${androidSessionToken}`,
          'X-Requested-With': 'XMLHttpRequest',
          'User-Agent': ANDROID_APK_UA,
        },
      }
    );
    assert.equal(androidInspectRes.status, 200);
    const androidInspectData = (await androidInspectRes.json()) as {
      deviceSummary: { deviceLabel: string };
    };
    assert.equal(androidInspectData.deviceSummary.deviceLabel, 'iOS · DABERHA App');

    const androidApproveRes = await fetch(`${BASE_URL}/api/auth/qr/approve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${androidSessionToken}`,
        'X-Requested-With': 'XMLHttpRequest',
        'User-Agent': ANDROID_APK_UA,
      },
      body: JSON.stringify({ challengeId: iosQr.challengeId, decision: 'approve' }),
    });
    assert.equal(androidApproveRes.status, 200);

    const iosPollRes = await fetch(`${BASE_URL}/api/auth/qr/poll`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'User-Agent': IPHONE_UA,
      },
      body: JSON.stringify({ challengeId: iosQr.challengeId, pollSecret: iosQr.pollSecret }),
    });
    const iosPoll = (await iosPollRes.json()) as { status: string; claimToken?: string };
    assert.equal(iosPoll.status, 'approved');
    assert.ok(iosPoll.claimToken);

    const iosCompleteRes = await fetch(`${BASE_URL}/api/auth/qr/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'User-Agent': IPHONE_UA,
        'X-Forwarded-Proto': 'https',
      },
      body: JSON.stringify({
        challengeId: iosQr.challengeId,
        pollSecret: iosQr.pollSecret,
        claimToken: iosPoll.claimToken,
      }),
    });
    assert.equal(iosCompleteRes.status, 200);
    const iosCompleteCookie = iosCompleteRes.headers.get('set-cookie') || '';
    assert.ok(iosCompleteCookie.includes('HttpOnly'));
    assert.ok(iosCompleteCookie.includes('SameSite=Lax'));
    assert.equal(iosCompleteCookie.includes('Partitioned'), false);
    const iosComplete = (await iosCompleteRes.json()) as { authenticated: boolean; token: string };
    assert.equal(iosComplete.authenticated, true);
    secondIosSessionToken = iosComplete.token;
    assert.ok(secondIosSessionToken);
  } finally {
    for (const token of [iosAuth.token, androidSessionToken, secondIosSessionToken]) {
      if (token) {
        await fetch(`${BASE_URL}/api/auth/logout`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Requested-With': 'XMLHttpRequest',
          },
        });
      }
    }
  }
});
