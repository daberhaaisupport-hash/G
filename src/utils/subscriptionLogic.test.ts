import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  calculateSubscriptionPeriod,
  escapeCsvCell,
  generateUniquePaymentReference,
  hasTierAccess,
  normalizeQiCardStatus,
  normalizeTierKey,
  resolveEffectivePlanTier,
  validateQiCardBaseUrl,
  verifyHmacSha256Signature,
  verifyQiCardRsaSignature,
} from './subscriptionLogic.ts';

describe('Subscription & Tier Access Logic', () => {
  it('normalizes legacy and canonical tier keys safely', () => {
    assert.equal(normalizeTierKey('free'), 'free');
    assert.equal(normalizeTierKey('basic'), 'basic');
    assert.equal(normalizeTierKey('advanced'), 'basic');
    assert.equal(normalizeTierKey('PRO'), 'pro');
    assert.equal(normalizeTierKey('ultra'), 'ultra');
    assert.equal(normalizeTierKey('premium'), 'ultra');
    assert.equal(normalizeTierKey('unknown'), 'free');
  });

  it('enforces hierarchical tier access (free < basic < pro < ultra)', () => {
    assert.equal(hasTierAccess('free', 'free'), true);
    assert.equal(hasTierAccess('free', 'basic'), false);
    assert.equal(hasTierAccess('basic', 'free'), true);
    assert.equal(hasTierAccess('basic', 'pro'), false);
    assert.equal(hasTierAccess('pro', 'free'), true);
    assert.equal(hasTierAccess('pro', 'pro'), true);
    assert.equal(hasTierAccess('pro', 'ultra'), false);
    assert.equal(hasTierAccess('ultra', 'ultra'), true);
    assert.equal(hasTierAccess('premium', 'ultra'), true);
  });

  it('downgrades expired paid subscriptions to free automatically', () => {
    const now = new Date('2026-06-01T12:00:00Z');
    const expired = resolveEffectivePlanTier({
      fallbackPlanTier: 'pro',
      subscription: {
        planTier: 'pro',
        status: 'active',
        expiresAt: new Date('2026-05-31T23:59:59Z'),
      },
      now,
    });
    assert.equal(expired.effectiveTier, 'free');
    assert.equal(expired.isExpiredPaidSubscription, true);

    const active = resolveEffectivePlanTier({
      fallbackPlanTier: 'free',
      subscription: {
        planTier: 'ultra',
        status: 'active',
        expiresAt: new Date('2026-07-01T12:00:00Z'),
      },
      now,
    });
    assert.equal(active.effectiveTier, 'ultra');
    assert.equal(active.isExpiredPaidSubscription, false);
  });

  it('extends active renewal from current expiry date rather than cutting paid days short', () => {
    const now = new Date('2026-06-01T00:00:00Z');
    const currentExpiry = new Date('2026-06-15T00:00:00Z');
    const renewed = calculateSubscriptionPeriod({
      currentPlanTier: 'pro',
      currentExpiresAt: currentExpiry,
      newPlanTier: 'pro',
      durationDays: 30,
      now,
    });
    assert.equal(renewed.expiresAt.toISOString(), '2026-07-15T00:00:00.000Z');
  });
});

describe('Qi Card Payment Security & Webhook Logic', () => {
  it('generates cryptographically unique references', () => {
    const r1 = generateUniquePaymentReference(42, 'pro');
    const r2 = generateUniquePaymentReference(42, 'pro');
    assert.notEqual(r1, r2);
    assert.match(r1, /^DAB-\d{8}-42-PRO-[0-9A-F]{12}$/);
  });

  it('normalizes Qi Card gateway statuses accurately', () => {
    assert.equal(normalizeQiCardStatus('SUCCESS'), 'paid');
    assert.equal(normalizeQiCardStatus('CAPTURED'), 'paid');
    assert.equal(normalizeQiCardStatus('DECLINED'), 'failed');
    assert.equal(normalizeQiCardStatus('CANCELLED'), 'cancelled');
    assert.equal(normalizeQiCardStatus('EXPIRED'), 'expired');
    assert.equal(normalizeQiCardStatus('PROCESSING'), 'pending');
  });

  it('verifies RSA-SHA256 signatures and rejects tampered payloads', () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const payload = JSON.stringify({ requestId: 'DAB-20260601-1-PRO-AABBCCDDEEFF', status: 'SUCCESS', amount: 15000 });
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(payload);
    signer.end();
    const signature = signer.sign(privateKey, 'base64');

    assert.equal(verifyQiCardRsaSignature(payload, signature, publicKey), true);
    assert.equal(verifyQiCardRsaSignature(payload.replace('15000', '100'), signature, publicKey), false);
    assert.equal(verifyQiCardRsaSignature(payload, 'invalid-signature', publicKey), false);
  });

  it('verifies timing-safe HMAC-SHA256 signatures', () => {
    const secret = 'test-webhook-secret-key';
    const payload = '{"requestId":"DAB-1","status":"SUCCESS"}';
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    assert.equal(verifyHmacSha256Signature(payload, sig, secret), true);
    assert.equal(verifyHmacSha256Signature(payload, `sha256=${sig}`, secret), true);
    assert.equal(verifyHmacSha256Signature(payload, '00'.repeat(32), secret), false);
  });

  it('blocks non-HTTPS and private/loopback SSRF URLs for Qi Card base URL', () => {
    assert.equal(validateQiCardBaseUrl('https://uat-sandbox-3ds-api.qi.iq').valid, true);
    assert.equal(validateQiCardBaseUrl('http://uat-sandbox-3ds-api.qi.iq').valid, false);
    assert.equal(validateQiCardBaseUrl('https://localhost:3000').valid, false);
    assert.equal(validateQiCardBaseUrl('https://127.0.0.1/api').valid, false);
    assert.equal(validateQiCardBaseUrl('https://169.254.169.254/latest').valid, false);
    assert.equal(validateQiCardBaseUrl('https://10.0.0.5/api').valid, false);
  });

  it('prevents CSV formula injection and quotes commas properly', () => {
    assert.equal(escapeCsvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
    assert.equal(escapeCsvCell('+cmd|"/C calc"!A0'), "\"'+cmd|\"\"/C calc\"\"!A0\"");
    assert.equal(escapeCsvCell('normal, value'), '"normal, value"');
  });
});
