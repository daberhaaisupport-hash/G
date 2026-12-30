import 'dotenv/config';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test, { after } from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import { closePool, db } from '../db/index.ts';
import {
  adminLogs,
  couponAuditLogs,
  couponRedemptions,
  coupons,
  subscriptionPlans,
  users,
  userSubscriptions,
  walletLedger,
} from '../db/schema.ts';
import { ensurePlatformSeeded } from './bootstrap.ts';
import {
  adminCreateCoupon,
  adminExportCouponsCsv,
  adminGetCouponStats,
  adminListCouponAuditLogs,
  adminListCouponRedemptions,
  adminListCoupons,
  adminSoftDeleteCoupon,
  adminToggleCouponActive,
  adminUpdateCoupon,
  CouponServiceError,
  generateUniqueCouponCode,
  validateCouponForUserPreview,
} from './couponService.ts';
import {
  adminAdjustUserBalance,
  getOrCreateUserWallet,
  purchaseSubscriptionFromWallet,
  WalletServiceError,
} from './walletService.ts';

const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
const createdUserIds: number[] = [];
const createdCouponIds: number[] = [];

async function createTestUser(label: string, role: 'user' | 'admin' = 'user') {
  const email = `coupon.test.${label}.${suffix.toLowerCase()}@example.com`;
  const [u] = await db
    .insert(users)
    .values({
      uid: `coupon_test_${label}_${suffix.toLowerCase()}`,
      email,
      displayName: label === 'evil' ? '=SUM(A1:A2)' : `Coupon Test ${label}`,
      role,
      planTier: 'free',
      isActive: true,
      emailVerified: true,
    })
    .returning();
  createdUserIds.push(u.id);
  return u;
}

after(async () => {
  try {
    if (createdCouponIds.length > 0) {
      await db
        .delete(couponRedemptions)
        .where(inArray(couponRedemptions.couponId, createdCouponIds));
      await db
        .delete(couponAuditLogs)
        .where(inArray(couponAuditLogs.couponId, createdCouponIds));
      await db.delete(coupons).where(inArray(coupons.id, createdCouponIds));
    }
    if (createdUserIds.length > 0) {
      await db
        .delete(couponAuditLogs)
        .where(inArray(couponAuditLogs.actorUserId, createdUserIds));
      await db.delete(adminLogs).where(inArray(adminLogs.actorUserId, createdUserIds));
      await db.delete(walletLedger).where(inArray(walletLedger.userId, createdUserIds));
      await db
        .delete(userSubscriptions)
        .where(inArray(userSubscriptions.userId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
  } finally {
    await closePool();
  }
});

test('DABERHA COUPONS end-to-end DB, wallet atomicity, concurrency & security suite', async () => {
  await ensurePlatformSeeded();

  const admin = await createTestUser('admin', 'admin');
  const buyerA = await createTestUser('buyerA', 'user');
  const buyerB = await createTestUser('buyerB', 'user');
  const evilUser = await createTestUser('evil', 'user');
  const poorBuyer = await createTestUser('poor', 'user');

  // Read live Basic & Pro & Ultra monthly prices from DB (never hardcode assumptions!)
  const plans = await db.select().from(subscriptionPlans);
  const basicPlan = plans.find((p) => p.tierKey === 'basic');
  const proPlan = plans.find((p) => p.tierKey === 'pro');
  const ultraPlan = plans.find((p) => p.tierKey === 'ultra');
  assert.ok(basicPlan && proPlan && ultraPlan, 'Seeded subscription plans must exist');
  const proMonthlyCents = Math.round(proPlan.priceMonthlyUsd * 100);
  const basicMonthlyCents = Math.round(basicPlan.priceMonthlyUsd * 100);
  const ultraMonthlyCents = Math.round(ultraPlan.priceMonthlyUsd * 100);

  // Fund wallets for buyerA ($200), buyerB ($200), evilUser ($200), poorBuyer ($1)
  const adminActor = { id: admin.id, email: admin.email, ipAddress: '127.0.0.1' };
  for (const u of [buyerA, buyerB, evilUser]) {
    await getOrCreateUserWallet(u.id);
    await adminAdjustUserBalance(adminActor, u.id, {
      direction: 'credit',
      amount: 200,
      currency: 'USD',
      reason: 'Coupon test funding',
    });
  }
  await getOrCreateUserWallet(poorBuyer.id);
  await adminAdjustUserBalance(adminActor, poorBuyer.id, {
    direction: 'credit',
    amount: 1,
    currency: 'USD',
    reason: 'Insufficient balance test funding',
  });

  // 1. Random code generator produces valid unique format
  const randomCode = await generateUniqueCouponCode('DAB');
  assert.match(randomCode, /^DAB-[A-Z0-9]{8}$/);

  // 2. Create active 25% percentage coupon & purchase Pro via DABERHA WALLET
  const pctCode = `PCT25_${suffix}`;
  const pctCoupon = await adminCreateCoupon(
    { id: admin.id, email: admin.email },
    {
      code: pctCode,
      name: 'خصم 25%',
      discountType: 'percentage',
      discountValue: 25,
      applicablePlans: ['all'],
      maxTotalUses: 10,
      maxUsesPerUser: 1,
      isActive: true,
    },
    '127.0.0.1'
  );
  createdCouponIds.push(pctCoupon.id);

  const previewPct = await validateCouponForUserPreview(buyerA.id, {
    code: pctCode,
    tierKey: 'pro',
    durationPreset: '1m',
  });
  assert.equal(previewPct.valid, true);
  const expectedDiscountPct = Math.round((proMonthlyCents * 25) / 100);
  const expectedFinalPct = proMonthlyCents - expectedDiscountPct;
  assert.equal(previewPct.selectedPlan?.original.usdCents, proMonthlyCents);
  assert.equal(previewPct.selectedPlan?.discount.usdCents, expectedDiscountPct);
  assert.equal(previewPct.selectedPlan?.final.usdCents, expectedFinalPct);

  const walletBeforeA = await getOrCreateUserWallet(buyerA.id);
  const purchaseA = await purchaseSubscriptionFromWallet(buyerA.id, {
    tierKey: 'pro',
    durationPreset: '1m',
    idempotencyKey: `idem_a_${suffix}`,
    couponCode: pctCode,
  });
  assert.equal(purchaseA.idempotentReplay, false);
  assert.equal(purchaseA.pricing?.originalUsdCents, proMonthlyCents);
  assert.equal(purchaseA.pricing?.discountUsdCents, expectedDiscountPct);
  assert.equal(purchaseA.pricing?.finalUsdCents, expectedFinalPct);
  assert.equal(purchaseA.wallet.balanceUsdCents, walletBeforeA.balanceUsdCents - expectedFinalPct);
  assert.equal(purchaseA.subscription?.planTier, 'pro');

  // 3. Duplicate submission with SAME idempotencyKey -> idempotent replay, NO double charge or double coupon use!
  const replayA = await purchaseSubscriptionFromWallet(buyerA.id, {
    tierKey: 'pro',
    durationPreset: '1m',
    idempotencyKey: `idem_a_${suffix}`,
    couponCode: pctCode,
  });
  assert.equal(replayA.idempotentReplay, true);
  const walletAfterReplayA = await getOrCreateUserWallet(buyerA.id);
  assert.equal(walletAfterReplayA.balanceUsdCents, walletBeforeA.balanceUsdCents - expectedFinalPct);

  // 4. Per-user usage limit enforced (buyerA cannot reuse pctCode with new idempotencyKey)
  await assert.rejects(
    () =>
      purchaseSubscriptionFromWallet(buyerA.id, {
        tierKey: 'pro',
        durationPreset: '1m',
        idempotencyKey: `idem_a_second_${suffix}`,
        couponCode: pctCode,
      }),
    (err: unknown) => err instanceof CouponServiceError && err.code === 'MAX_USER_USES_REACHED'
  );

  // 5. Fixed-amount coupon clamped at 100% ($999 off Basic -> $0.00 final, never negative!)
  const fixedFreeCode = `FREE999_${suffix}`;
  const fixedFree = await adminCreateCoupon(
    { id: admin.id, email: admin.email },
    {
      code: fixedFreeCode,
      name: 'خصم ثابت كامل',
      discountType: 'fixed',
      discountValue: 999,
      discountCurrency: 'USD',
      applicablePlans: ['basic'],
      maxTotalUses: 5,
      maxUsesPerUser: 1,
    }
  );
  createdCouponIds.push(fixedFree.id);

  // Plan-specific mismatch check: FREE999 is basic-only -> rejected on ultra!
  await assert.rejects(
    () =>
      validateCouponForUserPreview(evilUser.id, {
        code: fixedFreeCode,
        tierKey: 'ultra',
        durationPreset: '1m',
      }),
    (err: unknown) => err instanceof CouponServiceError && err.code === 'PLAN_NOT_ELIGIBLE'
  );

  // Purchase basic with 100% fixed coupon ($0.00 wallet debit, subscription still activates!)
  const evilWalletBefore = await getOrCreateUserWallet(evilUser.id);
  const freePurchase = await purchaseSubscriptionFromWallet(evilUser.id, {
    tierKey: 'basic',
    durationPreset: '1m',
    idempotencyKey: `idem_free_${suffix}`,
    couponCode: fixedFreeCode,
  });
  assert.equal(freePurchase.pricing?.discountUsdCents, basicMonthlyCents);
  assert.equal(freePurchase.pricing?.finalUsdCents, 0);
  assert.equal(freePurchase.wallet.balanceUsdCents, evilWalletBefore.balanceUsdCents);
  assert.equal(freePurchase.subscription?.planTier, 'basic');

  // 6. Non-existent coupon rejected
  await assert.rejects(
    () =>
      validateCouponForUserPreview(buyerB.id, {
        code: `NOPE_${suffix}`,
        tierKey: 'pro',
        durationPreset: '1m',
      }),
    (err: unknown) => err instanceof CouponServiceError && err.code === 'NOT_FOUND'
  );

  // 7. Expired coupon rejected
  const expCode = `EXP_${suffix}`;
  const expCoupon = await adminCreateCoupon(
    { id: admin.id, email: admin.email },
    {
      code: expCode,
      name: 'Expired Coupon',
      discountType: 'percentage',
      discountValue: 10,
      applicablePlans: ['all'],
      expiresAt: new Date(Date.now() - 3600_000).toISOString(),
    }
  );
  createdCouponIds.push(expCoupon.id);
  await assert.rejects(
    () =>
      validateCouponForUserPreview(buyerB.id, {
        code: expCode,
        tierKey: 'pro',
        durationPreset: '1m',
      }),
    (err: unknown) => err instanceof CouponServiceError && err.code === 'EXPIRED'
  );

  // 8. Disabled coupon rejected
  const disCode = `DIS_${suffix}`;
  const disCoupon = await adminCreateCoupon(
    { id: admin.id, email: admin.email },
    {
      code: disCode,
      name: 'Disabled Coupon',
      discountType: 'percentage',
      discountValue: 10,
      applicablePlans: ['all'],
      isActive: true,
    }
  );
  createdCouponIds.push(disCoupon.id);
  await adminToggleCouponActive({ id: admin.id, email: admin.email }, disCoupon.id, false);
  await assert.rejects(
    () =>
      validateCouponForUserPreview(buyerB.id, {
        code: disCode,
        tierKey: 'pro',
        durationPreset: '1m',
      }),
    (err: unknown) => err instanceof CouponServiceError && err.code === 'INACTIVE'
  );

  // 9. User-targeted coupon blocked for other users, accepted for assigned user
  const privCode = `PRIV_${suffix}`;
  const privCoupon = await adminCreateCoupon(
    { id: admin.id, email: admin.email },
    {
      code: privCode,
      name: 'VIP Targeted',
      discountType: 'percentage',
      discountValue: 15,
      applicablePlans: ['all'],
      scope: 'user',
      assignedUserEmail: buyerB.email,
    }
  );
  createdCouponIds.push(privCoupon.id);

  await assert.rejects(
    () =>
      validateCouponForUserPreview(buyerA.id, {
        code: privCode,
        tierKey: 'pro',
        durationPreset: '1m',
      }),
    (err: unknown) => err instanceof CouponServiceError && err.code === 'NOT_ASSIGNED_TO_USER'
  );

  const validForB = await validateCouponForUserPreview(buyerB.id, {
    code: privCode,
    tierKey: 'pro',
    durationPreset: '1m',
  });
  assert.equal(validForB.valid, true);

  // 10. Minimum purchase amount enforced
  const minCode = `MIN_${suffix}`;
  const minCoupon = await adminCreateCoupon(
    { id: admin.id, email: admin.email },
    {
      code: minCode,
      name: 'High Min',
      discountType: 'percentage',
      discountValue: 10,
      applicablePlans: ['all'],
      minPurchaseAmount: (ultraMonthlyCents / 100) + 50,
      minPurchaseCurrency: 'USD',
    }
  );
  createdCouponIds.push(minCoupon.id);
  await assert.rejects(
    () =>
      validateCouponForUserPreview(buyerB.id, {
        code: minCode,
        tierKey: 'basic',
        durationPreset: '1m',
      }),
    (err: unknown) => err instanceof CouponServiceError && err.code === 'MIN_PURCHASE_NOT_MET'
  );

  // 11. Failed payment (insufficient wallet balance) MUST NOT consume coupon!
  const rollbackCode = `ROLLBACK_${suffix}`;
  const rollbackCoupon = await adminCreateCoupon(
    { id: admin.id, email: admin.email },
    {
      code: rollbackCode,
      name: 'Rollback Safety',
      discountType: 'percentage',
      discountValue: 10,
      applicablePlans: ['all'],
      maxTotalUses: 1,
      maxUsesPerUser: 1,
    }
  );
  createdCouponIds.push(rollbackCoupon.id);

  await assert.rejects(
    () =>
      purchaseSubscriptionFromWallet(poorBuyer.id, {
        tierKey: 'ultra',
        durationPreset: '1m',
        idempotencyKey: `idem_poor_${suffix}`,
        couponCode: rollbackCode,
      }),
    (err: unknown) => err instanceof WalletServiceError && err.code === 'INSUFFICIENT_BALANCE'
  );

  // Verify coupon usedCount is STILL 0 and zero redemptions exist!
  const [afterFailRow] = await db.select().from(coupons).where(eq(coupons.id, rollbackCoupon.id));
  assert.equal(afterFailRow.usedCount, 0);
  const redemptionsAfterFail = await adminListCouponRedemptions({ couponId: rollbackCoupon.id });
  assert.equal(redemptionsAfterFail.redemptions.length, 0);

  // 12. Concurrency race test: 5 simultaneous checkouts racing for maxTotalUses = 1!
  const raceUsers = await Promise.all([
    createTestUser('race1'),
    createTestUser('race2'),
    createTestUser('race3'),
    createTestUser('race4'),
    createTestUser('race5'),
  ]);
  for (const ru of raceUsers) {
    await getOrCreateUserWallet(ru.id);
    await adminAdjustUserBalance(adminActor, ru.id, {
      direction: 'credit',
      amount: 100,
      currency: 'USD',
      reason: 'Race test funding',
    });
  }

  const raceResults = await Promise.allSettled(
    raceUsers.map((ru, idx) =>
      purchaseSubscriptionFromWallet(ru.id, {
        tierKey: 'basic',
        durationPreset: '1m',
        idempotencyKey: `race_${idx}_${suffix}`,
        couponCode: rollbackCode,
      })
    )
  );
  const raceSuccesses = raceResults.filter((r) => r.status === 'fulfilled');
  const raceFailures = raceResults.filter((r) => r.status === 'rejected');
  assert.equal(raceSuccesses.length, 1, 'Strictly 1 concurrent buyer may win a single-slot coupon');
  assert.equal(raceFailures.length, 4, 'All 4 losing concurrent buyers must be rejected cleanly');

  const [afterRaceRow] = await db.select().from(coupons).where(eq(coupons.id, rollbackCoupon.id));
  assert.equal(afterRaceRow.usedCount, 1);

  // 13. Admin update & soft-delete: removes coupon from list & blocks reuse while preserving financial records!
  await adminUpdateCoupon(
    { id: admin.id, email: admin.email },
    pctCoupon.id,
    {
      code: pctCode,
      name: 'خصم 25% محدّث',
      discountType: 'percentage',
      discountValue: 25,
      applicablePlans: ['all'],
      maxTotalUses: 10,
      maxUsesPerUser: 1,
      isActive: true,
    }
  );

  await adminSoftDeleteCoupon({ id: admin.id, email: admin.email }, pctCoupon.id);

  // Soft-deleted coupon must NOT appear in active admin list
  const listed = await adminListCoupons({ search: pctCode });
  assert.equal(listed.coupons.length, 0);

  // Soft-deleted coupon must be rejected at validation/checkout
  await assert.rejects(
    () =>
      validateCouponForUserPreview(buyerB.id, {
        code: pctCode,
        tierKey: 'pro',
        durationPreset: '1m',
      }),
    (err: unknown) => err instanceof CouponServiceError && err.code === 'DELETED'
  );

  // Financial redemption record for pctCoupon MUST still exist intact!
  const preservedRedemptions = await adminListCouponRedemptions({ couponId: pctCoupon.id });
  assert.equal(preservedRedemptions.redemptions.length, 1);
  assert.equal(preservedRedemptions.redemptions[0].couponCode, pctCode);

  // 14. Stats & Audit logs & CSV export formula-injection protection
  const stats = await adminGetCouponStats();
  assert.ok(stats.summary.totalRedemptions >= 3);
  assert.ok(stats.summary.totalDiscountUsdCents > 0);

  const audits = await adminListCouponAuditLogs(50);
  const actions = new Set(audits.logs.map((l) => l.action));
  assert.ok(actions.has('created'));
  assert.ok(actions.has('updated'));
  assert.ok(actions.has('disabled'));
  assert.ok(actions.has('soft_deleted'));
  assert.ok(actions.has('redeemed'));

  const csv = await adminExportCouponsCsv({ id: admin.id, email: admin.email });
  assert.ok(csv.includes(`"'=SUM(A1:A2)"`), 'CSV export must neutralize leading = formula injection');
  assert.ok(csv.includes(`"${pctCode}"`));
});
