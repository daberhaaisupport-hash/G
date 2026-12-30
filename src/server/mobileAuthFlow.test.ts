import 'dotenv/config';
import crypto from 'crypto';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { closePool, db } from '../db/index';
import { siteSettings } from '../db/schema';
import { clearSessionCookie, setSessionCookie } from './authMiddleware';
import {
  MOBILE_AUTH_BRIDGE_KEY_PREFIX,
  consumeMobileAuthBridgeCode,
  issueMobileAuthBridgeCode,
} from './mobileAuthBridge';

const BASE_URL = 'http://localhost:3000';

after(async () => {
  await closePool();
});

test('PostgreSQL mobile auth bridge issues 180s single-use code, preserves returnTo, and blocks replay', async () => {
  const issued = await issueMobileAuthBridgeCode(1, '/tools/chat');
  assert.match(issued.code, /^[a-f0-9]{64}$/);
  assert.equal(issued.expiresInSec, 180);
  assert.equal(issued.returnTo, '/tools/chat');

  // Verify the code is NEVER leaked in /api/public/config
  const pubRes = await fetch(`${BASE_URL}/api/public/config`);
  assert.equal(pubRes.status, 200);
  const pubText = await pubRes.text();
  assert.equal(pubText.includes(MOBILE_AUTH_BRIDGE_KEY_PREFIX), false);

  // First consume succeeds
  const first = await consumeMobileAuthBridgeCode(issued.code);
  assert.equal(first.ok, true);
  if (first.ok) {
    assert.equal(first.userId, 1);
    assert.equal(first.returnTo, '/tools/chat');
  }

  // Second consume (replay attack / double tap) is strictly rejected
  const second = await consumeMobileAuthBridgeCode(issued.code);
  assert.deepEqual(second, { ok: false, reason: 'not_found_or_expired' });
});

test('PostgreSQL mobile auth bridge rejects expired codes and sanitizes malicious returnTo', async () => {
  const rawExpiredCode = crypto.randomBytes(32).toString('hex');
  const hash = crypto.createHash('sha256').update(rawExpiredCode).digest('hex');
  const dbKey = `${MOBILE_AUTH_BRIDGE_KEY_PREFIX}${hash}`;
  const pastMs = Date.now() - 10_000;

  await db.insert(siteSettings).values({
    key: dbKey,
    value: JSON.stringify({
      userId: 1,
      returnTo: '//evil.com/phish',
      createdAtMs: pastMs - 180_000,
      expiresAtMs: pastMs,
    }),
    updatedAt: new Date(pastMs),
  });

  const expiredRes = await consumeMobileAuthBridgeCode(rawExpiredCode);
  assert.deepEqual(expiredRes, { ok: false, reason: 'not_found_or_expired' });

  // Confirm expired row was deleted cleanly on consume
  const remaining = await db.select().from(siteSettings).where(eq(siteSettings.key, dbKey));
  assert.equal(remaining.length, 0);

  // Confirm malicious returnTo is sanitized on issue
  const issuedMalicious = await issueMobileAuthBridgeCode(1, 'https://evil.com/steal');
  assert.equal(issuedMalicious.returnTo, '/');
  // Clean up immediately by consuming
  await consumeMobileAuthBridgeCode(issuedMalicious.code);
});

test('setSessionCookie adapts cleanly for Android APK WebView vs HTTPS iframe browsers', () => {
  const captureSetCookie = (ua: string, https: boolean): string => {
    const cookies: string[] = [];
    const req = {
      secure: https,
      headers: {
        'user-agent': ua,
        ...(https ? { 'x-forwarded-proto': 'https' } : {}),
      },
    } as unknown as Request;
    const res = {
      append: (_header: string, value: string) => {
        cookies.push(value);
      },
    } as unknown as Response;
    setSessionCookie(req, res, 'a'.repeat(64), 3600);
    return cookies[0] || '';
  };

  const apkHttps = captureSetCookie(
    'Mozilla/5.0 (Linux; Android 14) Chrome/128 DaberhaAndroidApp/1.0.3',
    true
  );
  assert.ok(apkHttps.includes('HttpOnly'));
  assert.ok(apkHttps.includes('Secure'));
  assert.ok(apkHttps.includes('SameSite=None'));
  assert.equal(apkHttps.includes('Partitioned'), false);

  const webIframeHttps = captureSetCookie(
    'Mozilla/5.0 (Windows NT 10.0) Chrome/128.0.0.0 Safari/537.36',
    true
  );
  assert.ok(webIframeHttps.includes('HttpOnly'));
  assert.ok(webIframeHttps.includes('Secure'));
  assert.ok(webIframeHttps.includes('SameSite=None'));
  assert.ok(webIframeHttps.includes('Partitioned'));

  // Android TV HTTPS: uses SameSite=Lax without Partitioned for full OAuth redirect & TV Chrome compatibility
  const androidTvHttps = captureSetCookie(
    'Mozilla/5.0 (Linux; Android 12; BRAVIA 4K VH2) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.5359.128 Safari/537.36',
    true
  );
  assert.ok(androidTvHttps.includes('HttpOnly'));
  assert.ok(androidTvHttps.includes('Secure'));
  assert.ok(androidTvHttps.includes('SameSite=Lax'));
  assert.equal(androidTvHttps.includes('Partitioned'), false);

  // Android TV logout clears both SameSite=Lax and any legacy Partitioned cookie
  const clearedCookies: string[] = [];
  clearSessionCookie(
    {
      secure: true,
      headers: {
        'user-agent': 'Mozilla/5.0 (Linux; Android 12; SHIELD Android TV) Chrome/114.0.0.0',
        'x-forwarded-proto': 'https',
      },
    } as unknown as Request,
    {
      append: (_header: string, value: string) => {
        clearedCookies.push(value);
      },
    } as unknown as Response
  );
  assert.equal(clearedCookies.length, 2);
  assert.ok(clearedCookies[0].includes('SameSite=Lax'));
  assert.ok(clearedCookies[1].includes('Partitioned'));
});

test('Live API security & auth bridge endpoints enforce strict auth, format validation, and Asset Links honesty', async () => {
  // 1. Health check
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  assert.equal(healthRes.status, 200);
  const health = (await healthRes.json()) as { ok: boolean; db?: { ok: boolean } };
  assert.equal(health.ok, true);
  assert.equal(health.db?.ok, true);

  // 2. Unauthenticated mobile-bridge/create is blocked with 401 AUTH_REQUIRED
  const unauthCreate = await fetch(`${BASE_URL}/api/auth/mobile-bridge/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ returnTo: '/tools/chat' }),
  });
  assert.equal(unauthCreate.status, 401);
  const unauthCreateBody = (await unauthCreate.json()) as { code?: string };
  assert.equal(unauthCreateBody.code, 'AUTH_REQUIRED');

  // 3. Invalid & unknown codes rejected on exchange
  const badFmt = await fetch(`${BASE_URL}/api/auth/mobile-bridge/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ code: 'javascript:alert(1)' }),
  });
  assert.equal(badFmt.status, 401);
  assert.equal(((await badFmt.json()) as { code?: string }).code, 'MOBILE_BRIDGE_INVALID');

  const unknownCode = await fetch(`${BASE_URL}/api/auth/mobile-bridge/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ code: 'b'.repeat(64) }),
  });
  assert.equal(unknownCode.status, 401);
  assert.equal(((await unknownCode.json()) as { code?: string }).code, 'MOBILE_BRIDGE_INVALID');

  // 4. Unauthenticated AI endpoint still strictly requires login (existing system preserved)
  const unauthAi = await fetch(`${BASE_URL}/api/ai/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'test' }] }),
  });
  assert.equal(unauthAi.status, 401);
  assert.equal(((await unauthAi.json()) as { code?: string }).code, 'AUTH_REQUIRED');

  // 5. /.well-known/assetlinks.json returns valid JSON with verified ai.daberha.android SHA-256
  const assetLinksRes = await fetch(`${BASE_URL}/.well-known/assetlinks.json`);
  assert.equal(assetLinksRes.status, 200);
  const assetLinks = (await assetLinksRes.json()) as Array<{
    target?: { namespace?: string; package_name?: string; sha256_cert_fingerprints?: string[] };
  }>;
  assert.ok(Array.isArray(assetLinks));
  assert.ok(assetLinks.length >= 1);
  assert.equal(assetLinks[0]?.target?.namespace, 'android_app');
  assert.equal(assetLinks[0]?.target?.package_name, 'ai.daberha.android');
  assert.ok(
    (assetLinks[0]?.target?.sha256_cert_fingerprints || []).every((fp) =>
      /^[0-9A-F]{2}(?::[0-9A-F]{2}){31}$/.test(fp)
    )
  );

  // 6. Verify encrypted signing vault NEVER leaks to /api/public/config
  const pubRes = await fetch(`${BASE_URL}/api/public/config`);
  assert.equal(pubRes.status, 200);
  const pubText = await pubRes.text();
  assert.equal(pubText.includes('android_signing_vault'), false);
  assert.equal(pubText.includes('ciphertextBase64'), false);
});
