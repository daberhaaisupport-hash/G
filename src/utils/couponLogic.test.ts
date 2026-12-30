import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCouponsRedemptionsCsv,
  computeCouponDiscountUsdCents,
  deriveCouponStatus,
  evaluateCouponEligibility,
  isValidCouponCodeFormat,
  normalizeCouponCode,
  parseApplicablePlans,
  sanitizeCsvCell,
  validateCouponAdminInput,
  type CouponRecordForEvaluation,
} from './couponLogic';

function makeCoupon(overrides: Partial<CouponRecordForEvaluation> = {}): CouponRecordForEvaluation {
  return {
    id: 1,
    code: 'WELCOME20',
    name: 'خصم ترحيبي 20%',
    discountType: 'percentage',
    discountValue: '20',
    discountCurrency: 'USD',
    applicablePlansJson: '["all"]',
    startsAt: null,
    expiresAt: null,
    maxTotalUses: 100,
    usedCount: 0,
    maxUsesPerUser: 1,
    singleUse: false,
    scope: 'public',
    assignedUserId: null,
    minPurchaseUsdCents: 0,
    minPurchaseDisplayAmount: '0',
    minPurchaseCurrency: 'USD',
    isActive: true,
    stackableWithOtherOffers: false,
    isDeleted: false,
    ...overrides,
  };
}

test('normalizeCouponCode and format validation', () => {
  assert.equal(normalizeCouponCode('  dab-2026_pro  '), 'DAB-2026_PRO');
  assert.equal(isValidCouponCodeFormat('DAB20'), true);
  assert.equal(isValidCouponCodeFormat('AB'), false);
  assert.equal(isValidCouponCodeFormat('INVALID SPACE!'), false);
});

test('validateCouponAdminInput catches invalid discount ranges and dates', () => {
  const over100 = validateCouponAdminInput({
    code: 'BAD150',
    name: 'Invalid Pct',
    discountType: 'percentage',
    discountValue: 150,
    applicablePlans: ['all'],
  });
  assert.equal(over100.valid, false);

  const invertedDates = validateCouponAdminInput({
    code: 'BADDATE',
    name: 'Bad Dates',
    discountType: 'percentage',
    discountValue: 15,
    applicablePlans: ['pro'],
    startsAt: '2026-06-10T00:00:00Z',
    expiresAt: '2026-06-01T00:00:00Z',
  });
  assert.equal(invertedDates.valid, false);

  const missingEmail = validateCouponAdminInput({
    code: 'PRIVATE1',
    name: 'Private',
    discountType: 'fixed',
    discountValue: 5,
    discountCurrency: 'USD',
    applicablePlans: ['ultra'],
    scope: 'user',
    assignedUserEmail: '',
  });
  assert.equal(missingEmail.valid, false);

  const good = validateCouponAdminInput({
    code: 'vip_50',
    name: 'VIP Offer',
    discountType: 'fixed',
    discountValue: 5000,
    discountCurrency: 'IQD',
    applicablePlans: ['pro', 'ultra'],
    maxTotalUses: 25,
    maxUsesPerUser: 2,
    scope: 'public',
  });
  assert.equal(good.valid, true);
  if (good.valid) {
    assert.equal(good.normalized.code, 'VIP_50');
    assert.deepEqual(good.normalized.applicablePlans, ['pro', 'ultra']);
    assert.equal(good.normalized.discountCurrency, 'IQD');
  }
});

test('computeCouponDiscountUsdCents clamps percentage and fixed currency amounts cleanly', () => {
  // 20% off $19.00 (1900 cents) = 380 cents -> $15.20
  const pct = computeCouponDiscountUsdCents({
    discountType: 'percentage',
    discountValue: '20',
    discountCurrencyRatePerUsd: 1,
    originalUsdCents: 1900,
  });
  assert.deepEqual(pct, {
    originalUsdCents: 1900,
    discountUsdCents: 380,
    finalUsdCents: 1520,
  });

  // Fixed $50 off $19.00 -> clamped at $19.00 discount, $0.00 final (never negative!)
  const clamped = computeCouponDiscountUsdCents({
    discountType: 'fixed',
    discountValue: '50',
    discountCurrencyRatePerUsd: 1,
    originalUsdCents: 1900,
  });
  assert.deepEqual(clamped, {
    originalUsdCents: 1900,
    discountUsdCents: 1900,
    finalUsdCents: 0,
  });

  // Fixed 6550 IQD at 1310 IQD/USD = $5.00 (500 cents) off $19.00 -> $14.00
  const iqd = computeCouponDiscountUsdCents({
    discountType: 'fixed',
    discountValue: '6550',
    discountCurrencyRatePerUsd: 1310,
    originalUsdCents: 1900,
  });
  assert.deepEqual(iqd, {
    originalUsdCents: 1900,
    discountUsdCents: 500,
    finalUsdCents: 1400,
  });
});

test('evaluateCouponEligibility enforces every rule accurately', () => {
  const now = new Date('2026-06-15T12:00:00Z');

  // 1. Non-existent
  const notFound = evaluateCouponEligibility({
    coupon: null,
    userId: 10,
    tierKey: 'pro',
    originalUsdCents: 1900,
    discountUsdCents: 380,
    totalSuccessfulUses: 0,
    userSuccessfulUses: 0,
    hasOtherOfferDiscount: false,
    now,
  });
  assert.equal(notFound.eligible, false);
  if (!notFound.eligible) assert.equal(notFound.reasonCode, 'NOT_FOUND');

  // 2. Expired
  const expired = evaluateCouponEligibility({
    coupon: makeCoupon({ expiresAt: new Date('2026-06-14T23:59:59Z') }),
    userId: 10,
    tierKey: 'pro',
    originalUsdCents: 1900,
    discountUsdCents: 380,
    totalSuccessfulUses: 0,
    userSuccessfulUses: 0,
    hasOtherOfferDiscount: false,
    now,
  });
  assert.equal(expired.eligible, false);
  if (!expired.eligible) assert.equal(expired.reasonCode, 'EXPIRED');

  // 3. Disabled
  const disabled = evaluateCouponEligibility({
    coupon: makeCoupon({ isActive: false }),
    userId: 10,
    tierKey: 'pro',
    originalUsdCents: 1900,
    discountUsdCents: 380,
    totalSuccessfulUses: 0,
    userSuccessfulUses: 0,
    hasOtherOfferDiscount: false,
    now,
  });
  assert.equal(disabled.eligible, false);
  if (!disabled.eligible) assert.equal(disabled.reasonCode, 'INACTIVE');

  // 4. Assigned to another user
  const wrongUser = evaluateCouponEligibility({
    coupon: makeCoupon({ scope: 'user', assignedUserId: 99 }),
    userId: 10,
    tierKey: 'pro',
    originalUsdCents: 1900,
    discountUsdCents: 380,
    totalSuccessfulUses: 0,
    userSuccessfulUses: 0,
    hasOtherOfferDiscount: false,
    now,
  });
  assert.equal(wrongUser.eligible, false);
  if (!wrongUser.eligible) assert.equal(wrongUser.reasonCode, 'NOT_ASSIGNED_TO_USER');

  // 5. Plan mismatch
  const wrongPlan = evaluateCouponEligibility({
    coupon: makeCoupon({ applicablePlansJson: '["ultra"]' }),
    userId: 10,
    tierKey: 'basic',
    originalUsdCents: 900,
    discountUsdCents: 180,
    totalSuccessfulUses: 0,
    userSuccessfulUses: 0,
    hasOtherOfferDiscount: false,
    now,
  });
  assert.equal(wrongPlan.eligible, false);
  if (!wrongPlan.eligible) assert.equal(wrongPlan.reasonCode, 'PLAN_NOT_ELIGIBLE');

  // 6. Max total uses reached
  const exhausted = evaluateCouponEligibility({
    coupon: makeCoupon({ maxTotalUses: 5 }),
    userId: 10,
    tierKey: 'pro',
    originalUsdCents: 1900,
    discountUsdCents: 380,
    totalSuccessfulUses: 5,
    userSuccessfulUses: 0,
    hasOtherOfferDiscount: false,
    now,
  });
  assert.equal(exhausted.eligible, false);
  if (!exhausted.eligible) assert.equal(exhausted.reasonCode, 'MAX_TOTAL_USES_REACHED');

  // 7. Per-user limit reached
  const userMaxed = evaluateCouponEligibility({
    coupon: makeCoupon({ maxUsesPerUser: 1 }),
    userId: 10,
    tierKey: 'pro',
    originalUsdCents: 1900,
    discountUsdCents: 380,
    totalSuccessfulUses: 1,
    userSuccessfulUses: 1,
    hasOtherOfferDiscount: false,
    now,
  });
  assert.equal(userMaxed.eligible, false);
  if (!userMaxed.eligible) assert.equal(userMaxed.reasonCode, 'MAX_USER_USES_REACHED');

  // 8. Minimum purchase not met
  const belowMin = evaluateCouponEligibility({
    coupon: makeCoupon({ minPurchaseUsdCents: 2500 }),
    userId: 10,
    tierKey: 'pro',
    originalUsdCents: 1900,
    discountUsdCents: 380,
    totalSuccessfulUses: 0,
    userSuccessfulUses: 0,
    hasOtherOfferDiscount: false,
    now,
  });
  assert.equal(belowMin.eligible, false);
  if (!belowMin.eligible) assert.equal(belowMin.reasonCode, 'MIN_PURCHASE_NOT_MET');

  // 9. Valid active coupon
  const ok = evaluateCouponEligibility({
    coupon: makeCoupon({ scope: 'user', assignedUserId: 10, applicablePlansJson: '["pro","ultra"]' }),
    userId: 10,
    tierKey: 'pro',
    originalUsdCents: 1900,
    discountUsdCents: 380,
    totalSuccessfulUses: 0,
    userSuccessfulUses: 0,
    hasOtherOfferDiscount: false,
    now,
  });
  assert.equal(ok.eligible, true);
});

test('deriveCouponStatus and parseApplicablePlans', () => {
  const now = new Date('2026-06-15T12:00:00Z');
  assert.equal(deriveCouponStatus(makeCoupon({ isDeleted: true }), now), 'deleted');
  assert.equal(deriveCouponStatus(makeCoupon({ isActive: false }), now), 'disabled');
  assert.equal(
    deriveCouponStatus(makeCoupon({ expiresAt: new Date('2026-06-01T00:00:00Z') }), now),
    'expired'
  );
  assert.equal(
    deriveCouponStatus(makeCoupon({ startsAt: new Date('2026-07-01T00:00:00Z') }), now),
    'scheduled'
  );
  assert.equal(deriveCouponStatus(makeCoupon({ maxTotalUses: 2, usedCount: 2 }), now), 'exhausted');
  assert.equal(deriveCouponStatus(makeCoupon(), now), 'active');
  assert.deepEqual(parseApplicablePlans(['basic', 'pro', 'ultra']), ['all']);
  assert.deepEqual(parseApplicablePlans('["ultra"]'), ['ultra']);
});

test('CSV sanitization neutralizes spreadsheet formula injection', () => {
  assert.equal(sanitizeCsvCell('=CMD|"/C calc"!A0'), `"'=CMD|""/C calc""!A0"`);
  assert.equal(sanitizeCsvCell('+SUM(A1:A2)'), `"'${'+SUM(A1:A2)'}"`);
  assert.equal(sanitizeCsvCell('-1+1'), `"'-1+1"`);
  assert.equal(sanitizeCsvCell('@HYPERLINK("http://evil")'), `"'@HYPERLINK(""http://evil"")"`);

  const csv = buildCouponsRedemptionsCsv([
    {
      redemptionId: 1,
      couponCode: 'SAFE20',
      userName: '=EVIL()',
      userEmail: 'user@example.com',
      planName: 'Pro',
      tierKey: 'pro',
      durationPreset: '1m',
      originalUsdCents: 1900,
      discountUsdCents: 380,
      finalUsdCents: 1520,
      displayCurrency: 'USD',
      originalDisplayAmount: '$19.00',
      discountDisplayAmount: '$3.80',
      finalDisplayAmount: '$15.20',
      status: 'succeeded',
      paymentReference: 'TX-1',
      createdAt: '2026-06-15T12:00:00Z',
    },
  ]);
  assert.ok(csv.includes(`"'=EVIL()"`));
  assert.ok(csv.includes('"SAFE20"'));
});
