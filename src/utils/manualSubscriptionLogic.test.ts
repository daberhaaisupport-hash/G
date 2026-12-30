import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildOwnerTransferInstructions,
  buildTikTokOrderMessageAr,
  buildTikTokUrls,
  calculateOrderPriceUsd,
  canTransitionOrderStatus,
  canUseEngineForEntitlements,
  formatOrderCode,
  getDefaultPlanEntitlements,
  normalizeTikTokHandle,
  parseAmanatTransferConfig,
  parsePlanEntitlements,
  resolveDurationSelection,
} from './manualSubscriptionLogic.ts';
import { hasTierAccess, normalizeTierKey, resolveEffectivePlanTier } from './subscriptionLogic.ts';

describe('Canonical 4-Tier Normalization & Suspension/Expiry Logic', () => {
  it('supports free, basic, pro, ultra and maps legacy tiers cleanly', () => {
    assert.equal(normalizeTierKey('free'), 'free');
    assert.equal(normalizeTierKey('basic'), 'basic');
    assert.equal(normalizeTierKey('advanced'), 'basic');
    assert.equal(normalizeTierKey('pro'), 'pro');
    assert.equal(normalizeTierKey('ultra'), 'ultra');
    assert.equal(normalizeTierKey('premium'), 'ultra');
  });

  it('enforces tier hierarchy free < basic < pro < ultra', () => {
    assert.equal(hasTierAccess('free', 'basic'), false);
    assert.equal(hasTierAccess('basic', 'basic'), true);
    assert.equal(hasTierAccess('basic', 'pro'), false);
    assert.equal(hasTierAccess('pro', 'basic'), true);
    assert.equal(hasTierAccess('pro', 'ultra'), false);
    assert.equal(hasTierAccess('ultra', 'ultra'), true);
  });

  it('drops suspended subscriptions back to free without marking them expired', () => {
    const now = new Date('2026-12-10T10:00:00Z');
    const res = resolveEffectivePlanTier({
      fallbackPlanTier: 'ultra',
      subscription: {
        planTier: 'ultra',
        status: 'suspended',
        expiresAt: new Date('2027-01-10T10:00:00Z'),
      },
      now,
    });
    assert.equal(res.effectiveTier, 'free');
    assert.equal(res.isSuspendedSubscription, true);
    assert.equal(res.isExpiredPaidSubscription, false);
  });

  it('automatically downgrades expired active subscription to free', () => {
    const now = new Date('2026-12-10T10:00:00Z');
    const res = resolveEffectivePlanTier({
      fallbackPlanTier: 'pro',
      subscription: {
        planTier: 'pro',
        status: 'active',
        expiresAt: new Date('2026-12-09T23:59:59Z'),
      },
      now,
    });
    assert.equal(res.effectiveTier, 'free');
    assert.equal(res.isExpiredPaidSubscription, true);
  });
});

describe('Manual Subscription Pricing, Order Codes & TikTok @Daberha.AI', () => {
  it('calculates authoritative USD order price from monthly rate and admin overrides', () => {
    assert.equal(calculateOrderPriceUsd({ priceMonthlyUsd: 12, preset: '1m' }), 12);
    assert.equal(calculateOrderPriceUsd({ priceMonthlyUsd: 12, preset: '3m' }), 36);
    assert.equal(calculateOrderPriceUsd({ priceMonthlyUsd: 12, preset: '6m' }), 72);
    assert.equal(calculateOrderPriceUsd({ priceMonthlyUsd: 12, preset: '1y' }), 144);

    const customEnt = {
      ...getDefaultPlanEntitlements('pro'),
      durationPricesUsd: { '3m': 30, '1y': 110 },
    };
    assert.equal(
      calculateOrderPriceUsd({ priceMonthlyUsd: 12, preset: '3m', entitlements: customEnt }),
      30
    );
    assert.equal(
      calculateOrderPriceUsd({ priceMonthlyUsd: 12, preset: '1y', entitlements: customEnt }),
      110
    );
  });

  it('resolves preset durations and custom start/end date ranges accurately', () => {
    assert.equal(resolveDurationSelection({ preset: '1m' }).days, 30);
    assert.equal(resolveDurationSelection({ preset: '3m' }).days, 90);
    assert.equal(resolveDurationSelection({ preset: '6m' }).days, 180);
    assert.equal(resolveDurationSelection({ preset: '1y' }).days, 365);
    assert.equal(resolveDurationSelection({ preset: 'custom', customDays: 45 }).days, 45);

    const customDates = resolveDurationSelection({
      startsAt: '2026-12-01T00:00:00Z',
      expiresAt: '2026-12-21T00:00:00Z',
    });
    assert.equal(customDates.days, 20);
  });

  it('formats unique order codes and TikTok @Daberha.AI URLs + copy message', () => {
    const code = formatOrderCode('a9f31c', new Date('2026-12-10T00:00:00Z'));
    assert.equal(code, 'DAB-SUB-20261210-A9F31C');

    assert.equal(normalizeTikTokHandle('Daberha.AI'), '@Daberha.AI');
    assert.equal(normalizeTikTokHandle('https://www.tiktok.com/@Daberha.AI'), '@Daberha.AI');
    assert.equal(buildTikTokUrls('@Daberha.AI').profileUrl, 'https://www.tiktok.com/@Daberha.AI');

    const msg = buildTikTokOrderMessageAr({
      orderCode: code,
      planNameAr: 'PRO · الاحترافي',
      durationLabel: '3 أشهر (90 يوماً)',
      amountUsd: 36,
      userEmail: 'user@example.com',
    });
    assert.match(msg, /DAB-SUB-20261210-A9F31C/);
    assert.match(msg, /PRO · الاحترافي/);
    assert.match(msg, /\$36 USD/);
    assert.match(msg, /3 أشهر/);
  });
});

describe('Amanat Transfer Config Security (Zero Hardcoded/Incomplete Data)', () => {
  it('returns incomplete/null when admin has not configured Amanat transfer info', () => {
    const empty = parseAmanatTransferConfig(null);
    assert.equal(empty.isCompleteAndEnabled, false);
    assert.equal(empty.config.transferCode, '');
    assert.equal(empty.config.recipientName, '');

    // Incomplete config (missing recipientName) must NOT be displayed
    const partialJson = JSON.stringify({
      enabled: true,
      transferCode: '123456',
      recipientName: '',
      instructions: 'حول عبر الأمانات',
    });
    assert.equal(parseAmanatTransferConfig(partialJson).isCompleteAndEnabled, false);
    assert.equal(
      buildOwnerTransferInstructions({
        rawConfigJson: partialJson,
        orderCode: 'DAB-SUB-20261210-112233',
        amountUsd: 12,
        orderStatus: 'pending',
      }),
      null
    );
  });

  it('returns Amanat transfer instructions only when fully configured and order is open', () => {
    const validJson = JSON.stringify({
      enabled: true,
      transferCode: 'AM-774422',
      recipientName: 'أحمد العراقي',
      instructions: 'أرسل التحويل عبر مكتب الأمانات ثم أرسل الإيصال إلى @Daberha.AI',
      tiktokHandle: '@Daberha.AI',
    });
    const open = buildOwnerTransferInstructions({
      rawConfigJson: validJson,
      orderCode: 'DAB-SUB-20261210-112233',
      amountUsd: 29,
      orderStatus: 'awaiting_payment',
    });
    assert.ok(open);
    assert.equal(open.transferCode, 'AM-774422');
    assert.equal(open.amountUsd, 29);

    // Closed orders must NOT expose transfer instructions
    const approved = buildOwnerTransferInstructions({
      rawConfigJson: validJson,
      orderCode: 'DAB-SUB-20261210-112233',
      amountUsd: 29,
      orderStatus: 'approved',
    });
    assert.equal(approved, null);
  });
});

describe('Order State Machine & Anti-Double-Activation Guards', () => {
  it('blocks users from self-approving orders and prevents double-approval by admins', () => {
    assert.equal(canTransitionOrderStatus('pending', 'approved', 'user').allowed, false);
    assert.equal(canTransitionOrderStatus('payment_verification', 'approved', 'user').allowed, false);
    assert.equal(canTransitionOrderStatus('pending', 'payment_verification', 'user').allowed, true);
    assert.equal(canTransitionOrderStatus('payment_verification', 'approved', 'admin').allowed, true);
    assert.equal(canTransitionOrderStatus('approved', 'approved', 'admin').allowed, false);
    assert.equal(canTransitionOrderStatus('approved', 'rejected', 'admin').allowed, false);
    assert.equal(canTransitionOrderStatus('rejected', 'approved', 'admin').allowed, false);
  });

  it('evaluates real engine entitlements from admin-configured JSON safely', () => {
    const parsed = parsePlanEntitlements(
      JSON.stringify({
        allowedEngines: ['auto', 'gemini', 'groq'],
        allowImageGeneration: false,
        allowProjectMaster: true,
        allowSuperPlatform: false,
        prioritySupport: false,
      }),
      'free'
    );
    assert.equal(canUseEngineForEntitlements('gemini', parsed), true);
    assert.equal(canUseEngineForEntitlements('daberha-ultra', parsed), false);
    assert.equal(parsed.allowImageGeneration, false);
  });
});
