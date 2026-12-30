import crypto from 'crypto';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  couponAuditLogs,
  couponRedemptions,
  coupons,
  subscriptionPlans,
  users,
  walletExchangeRates,
} from '../db/schema.ts';
import {
  buildCouponsRedemptionsCsv,
  computeCouponDiscountUsdCents,
  deriveCouponStatus,
  evaluateCouponEligibility,
  isValidCouponCodeFormat,
  normalizeCouponCode,
  parseApplicablePlans,
  validateCouponAdminInput,
  type CouponAdminInput,
  type CouponApplicablePlan,
} from '../utils/couponLogic.ts';
import {
  calculateOrderPriceUsd,
  DURATION_PRESETS,
  isPaidTierKey,
  parsePlanEntitlements,
  type PaidTierKey,
  type SubscriptionDurationPreset,
} from '../utils/manualSubscriptionLogic.ts';
import {
  convertLocalAmountToUsdCents,
  convertUsdCentsToDisplay,
  formatWalletMoney,
} from '../utils/walletLogic.ts';
import {
  ensureWalletExchangeRatesSeeded,
  getCurrencyRateRecord,
  getOrCreateUserWallet,
  listWalletCurrencies,
} from './walletService.ts';

export class CouponServiceError extends Error {
  status: number;
  code: string;
  messageEn?: string;
  details?: Record<string, unknown>;

  constructor(
    messageAr: string,
    status = 400,
    code = 'COUPON_ERROR',
    options?: { messageEn?: string; details?: Record<string, unknown> }
  ) {
    super(messageAr);
    this.name = 'CouponServiceError';
    this.status = status;
    this.code = code;
    this.messageEn = options?.messageEn;
    this.details = options?.details;
  }
}

export type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function formatMoneyPair(
  usdCents: number,
  rate: { code: string; ratePerUsd: number; decimals: number; symbol: string }
) {
  const localNumeric = convertUsdCentsToDisplay(usdCents, rate.ratePerUsd, rate.decimals);
  return {
    usdCents,
    usdFormatted: `$${(usdCents / 100).toFixed(2)}`,
    localAmount: localNumeric.toFixed(rate.decimals),
    localFormattedAr: formatWalletMoney({
      usdCents,
      currencyCode: rate.code,
      ratePerUsd: rate.ratePerUsd,
      decimals: rate.decimals,
      symbol: rate.symbol,
      isArabic: true,
    }),
    localFormattedEn: formatWalletMoney({
      usdCents,
      currencyCode: rate.code,
      ratePerUsd: rate.ratePerUsd,
      decimals: rate.decimals,
      symbol: rate.symbol,
      isArabic: false,
    }),
  };
}

export async function generateUniqueCouponCode(prefix = 'DAB'): Promise<string> {
  const cleanPrefix =
    normalizeCouponCode(prefix)
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8) || 'DAB';
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  for (let attempt = 0; attempt < 15; attempt++) {
    const bytes = crypto.randomBytes(8);
    let body = '';
    for (let i = 0; i < 8; i++) {
      body += alphabet[bytes[i] % alphabet.length];
    }
    const candidate = `${cleanPrefix}-${body.slice(0, 4)}${body.slice(4)}`;
    const [existing] = await db
      .select({ id: coupons.id })
      .from(coupons)
      .where(eq(coupons.code, candidate))
      .limit(1);
    if (!existing) {
      return candidate;
    }
  }
  throw new CouponServiceError('تعذّر توليد كود فريد حالياً. يرجى المحاولة مجدداً.', 500, 'CODE_GEN_FAILED');
}

export async function recordCouponAuditLog(
  txOrDb: DbTx | typeof db,
  entry: {
    couponId?: number | null;
    couponCode?: string | null;
    actorUserId?: number | null;
    actorEmail?: string | null;
    actorRole: 'admin' | 'user' | 'system';
    action:
      | 'created'
      | 'updated'
      | 'enabled'
      | 'disabled'
      | 'soft_deleted'
      | 'redeemed'
      | 'rejected'
      | 'exported_csv';
    summary: string;
    details?: Record<string, unknown>;
    ipAddress?: string | null;
  }
) {
  await txOrDb.insert(couponAuditLogs).values({
    couponId: entry.couponId ?? null,
    couponCode: entry.couponCode ?? null,
    actorUserId: entry.actorUserId ?? null,
    actorEmail: entry.actorEmail ?? null,
    actorRole: entry.actorRole,
    action: entry.action,
    summary: entry.summary,
    detailsJson: entry.details ? JSON.stringify(entry.details) : null,
    ipAddress: entry.ipAddress ?? null,
    createdAt: new Date(),
  });
}

async function resolveDiscountCurrencyRate(
  txOrDb: DbTx | typeof db,
  discountType: string,
  discountCurrency: string
): Promise<number> {
  if (discountType !== 'fixed') return 1;
  const code = String(discountCurrency || 'USD').trim().toUpperCase();
  if (code === 'USD') return 1;
  const [rateRow] = await txOrDb
    .select()
    .from(walletExchangeRates)
    .where(eq(walletExchangeRates.currencyCode, code))
    .limit(1);
  const parsed = rateRow ? Number(rateRow.ratePerUsd) : NaN;
  if (!Number.isFinite(parsed) || parsed <= 0) {
    const fallback = await getCurrencyRateRecord(code, txOrDb as DbTx);
    return fallback.ratePerUsd;
  }
  return parsed;
}

/**
 * Authoritative PostgreSQL transactional coupon validation with row-level FOR UPDATE lock.
 * Guarantees that concurrent checkout requests racing for the last slot serialize cleanly:
 * strictly 1 transaction succeeds, and all others fail without touching user wallets.
 */
export async function lockAndValidateCouponInTx(
  tx: DbTx,
  params: {
    userId: number;
    couponCode: string;
    tierKey: PaidTierKey;
    durationPreset: Exclude<SubscriptionDurationPreset, 'custom'>;
    originalUsdCents: number;
    hasOtherOfferDiscount: boolean;
    now?: Date;
  }
) {
  const now = params.now ?? new Date();
  const normalizedCode = normalizeCouponCode(params.couponCode);
  if (!normalizedCode) {
    throw new CouponServiceError('يرجى إدخال كود خصم صالح.', 400, 'EMPTY_CODE', {
      messageEn: 'Please enter a valid coupon code.',
    });
  }
  if (!isValidCouponCodeFormat(normalizedCode)) {
    throw new CouponServiceError('صيغة كود الخصم غير صالحة.', 400, 'INVALID_FORMAT', {
      messageEn: 'Invalid coupon code format.',
    });
  }

  // Row-level lock on the coupon row inside the active PostgreSQL transaction
  await tx.execute(sql`SELECT id FROM coupons WHERE code = ${normalizedCode} FOR UPDATE`);

  const [coupon] = await tx
    .select()
    .from(coupons)
    .where(eq(coupons.code, normalizedCode))
    .limit(1);

  if (!coupon) {
    throw new CouponServiceError(
      'كود الخصم غير موجود. يرجى التأكد من كتابة الكود بشكل صحيح.',
      404,
      'NOT_FOUND',
      { messageEn: 'Coupon code not found.' }
    );
  }

  const [usageStats] = await tx
    .select({
      totalUses: sql<number>`COUNT(*)::int`,
      userUses: sql<number>`COUNT(*) FILTER (WHERE ${couponRedemptions.userId} = ${params.userId})::int`,
    })
    .from(couponRedemptions)
    .where(
      and(eq(couponRedemptions.couponId, coupon.id), eq(couponRedemptions.status, 'succeeded'))
    );

  const totalSuccessfulUses = Number(usageStats?.totalUses ?? 0);
  const userSuccessfulUses = Number(usageStats?.userUses ?? 0);

  const discountRate = await resolveDiscountCurrencyRate(
    tx,
    coupon.discountType,
    coupon.discountCurrency
  );

  const computation = computeCouponDiscountUsdCents({
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    discountCurrencyRatePerUsd: discountRate,
    originalUsdCents: params.originalUsdCents,
  });

  const eligibility = evaluateCouponEligibility({
    coupon,
    userId: params.userId,
    tierKey: params.tierKey,
    originalUsdCents: params.originalUsdCents,
    discountUsdCents: computation.discountUsdCents,
    totalSuccessfulUses,
    userSuccessfulUses,
    hasOtherOfferDiscount: params.hasOtherOfferDiscount,
    now,
  });

  if (!eligibility.eligible) {
    throw new CouponServiceError(eligibility.messageAr, 400, eligibility.reasonCode, {
      messageEn: eligibility.messageEn,
    });
  }

  return {
    coupon,
    computation,
    applicablePlans: eligibility.applicablePlans,
    totalSuccessfulUses,
    userSuccessfulUses,
  };
}

/**
 * Records a successful coupon redemption and increments usedCount atomically
 * inside the SAME PostgreSQL transaction as wallet debit + subscription activation.
 * Never call outside a verified payment transaction!
 */
export async function recordCouponRedemptionInTx(
  tx: DbTx,
  params: {
    coupon: typeof coupons.$inferSelect;
    userId: number;
    userName: string;
    userEmail: string;
    tierKey: PaidTierKey;
    planName: string;
    durationPreset: Exclude<SubscriptionDurationPreset, 'custom'>;
    originalUsdCents: number;
    discountUsdCents: number;
    finalUsdCents: number;
    displayRate: { code: string; ratePerUsd: number; decimals: number; symbol: string };
    paymentReference: string;
    idempotencyKey: string | null;
    walletLedgerId: number | null;
    subscriptionId: number | null;
    ipAddress?: string | null;
  }
) {
  const now = new Date();
  const origDisplay = convertUsdCentsToDisplay(
    params.originalUsdCents,
    params.displayRate.ratePerUsd,
    params.displayRate.decimals
  ).toFixed(params.displayRate.decimals);
  const discDisplay = convertUsdCentsToDisplay(
    params.discountUsdCents,
    params.displayRate.ratePerUsd,
    params.displayRate.decimals
  ).toFixed(params.displayRate.decimals);
  const finalDisplay = convertUsdCentsToDisplay(
    params.finalUsdCents,
    params.displayRate.ratePerUsd,
    params.displayRate.decimals
  ).toFixed(params.displayRate.decimals);

  const [redemption] = await tx
    .insert(couponRedemptions)
    .values({
      couponId: params.coupon.id,
      couponCodeSnapshot: params.coupon.code,
      couponNameSnapshot: params.coupon.name,
      discountTypeSnapshot: params.coupon.discountType,
      discountValueSnapshot: params.coupon.discountValue,
      discountCurrencySnapshot: params.coupon.discountCurrency,
      userId: params.userId,
      userNameSnapshot: params.userName,
      userEmailSnapshot: params.userEmail,
      tierKey: params.tierKey,
      planNameSnapshot: params.planName,
      durationPreset: params.durationPreset,
      originalUsdCents: params.originalUsdCents,
      discountUsdCents: params.discountUsdCents,
      finalUsdCents: params.finalUsdCents,
      displayCurrency: params.displayRate.code,
      originalDisplayAmount: origDisplay,
      discountDisplayAmount: discDisplay,
      finalDisplayAmount: finalDisplay,
      status: 'succeeded',
      paymentReference: params.paymentReference,
      idempotencyKey: params.idempotencyKey,
      walletLedgerId: params.walletLedgerId,
      subscriptionId: params.subscriptionId,
      createdAt: now,
    })
    .returning();

  await tx
    .update(coupons)
    .set({
      usedCount: sql`${coupons.usedCount} + 1`,
      updatedAt: now,
    })
    .where(eq(coupons.id, params.coupon.id));

  await recordCouponAuditLog(tx, {
    couponId: params.coupon.id,
    couponCode: params.coupon.code,
    actorUserId: params.userId,
    actorEmail: params.userEmail,
    actorRole: 'user',
    action: 'redeemed',
    summary: `استخدم ${params.userEmail} كود ${params.coupon.code} على باقة ${params.planName} (${params.durationPreset}) بخصم $${(params.discountUsdCents / 100).toFixed(2)} USD`,
    details: {
      redemptionId: redemption.id,
      tierKey: params.tierKey,
      durationPreset: params.durationPreset,
      originalUsdCents: params.originalUsdCents,
      discountUsdCents: params.discountUsdCents,
      finalUsdCents: params.finalUsdCents,
      paymentReference: params.paymentReference,
    },
    ipAddress: params.ipAddress ?? null,
  });

  return redemption;
}

/**
 * Live server-side preview validation for the /pricing checkout page.
 * Read-only: NEVER consumes the coupon!
 * Evaluates either a specific tierKey or all paid tiers (basic, pro, ultra) at the selected durationPreset.
 */
export async function validateCouponForUserPreview(
  userId: number,
  params: {
    code: string;
    tierKey?: PaidTierKey | null;
    durationPreset: Exclude<SubscriptionDurationPreset, 'custom'>;
    ipAddress?: string | null;
  }
) {
  await ensureWalletExchangeRatesSeeded();

  const normalizedCode = normalizeCouponCode(params.code);
  if (!normalizedCode) {
    throw new CouponServiceError('يرجى إدخال كود الخصم.', 400, 'EMPTY_CODE', {
      messageEn: 'Please enter a coupon code.',
    });
  }
  if (!isValidCouponCodeFormat(normalizedCode)) {
    throw new CouponServiceError(
      'صيغة كود الخصم غير صالحة. استخدم حروفاً إنجليزية وأرقاماً فقط.',
      400,
      'INVALID_FORMAT',
      { messageEn: 'Invalid coupon code format.' }
    );
  }

  const presetMeta = DURATION_PRESETS.find((p) => p.id === params.durationPreset);
  if (!presetMeta) {
    throw new CouponServiceError('مدة الاشتراك غير صالحة.', 400, 'INVALID_DURATION', {
      messageEn: 'Invalid subscription duration.',
    });
  }

  if (params.tierKey && !isPaidTierKey(params.tierKey)) {
    throw new CouponServiceError('الباقة المحددة غير صالحة.', 400, 'INVALID_TIER', {
      messageEn: 'Invalid subscription plan.',
    });
  }

  const [coupon] = await db
    .select()
    .from(coupons)
    .where(eq(coupons.code, normalizedCode))
    .limit(1);

  if (!coupon) {
    throw new CouponServiceError(
      'كود الخصم غير موجود. يرجى التأكد من كتابة الكود بشكل صحيح.',
      404,
      'NOT_FOUND',
      { messageEn: 'Coupon code not found. Please check the code and try again.' }
    );
  }

  const now = new Date();
  const [usageStats] = await db
    .select({
      totalUses: sql<number>`COUNT(*)::int`,
      userUses: sql<number>`COUNT(*) FILTER (WHERE ${couponRedemptions.userId} = ${userId})::int`,
    })
    .from(couponRedemptions)
    .where(
      and(eq(couponRedemptions.couponId, coupon.id), eq(couponRedemptions.status, 'succeeded'))
    );

  const totalSuccessfulUses = Number(usageStats?.totalUses ?? 0);
  const userSuccessfulUses = Number(usageStats?.userUses ?? 0);

  const wallet = await getOrCreateUserWallet(userId);
  const displayRate = await getCurrencyRateRecord(wallet.preferredCurrency);
  const discountRate = await resolveDiscountCurrencyRate(
    db,
    coupon.discountType,
    coupon.discountCurrency
  );

  const activePlans = await db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.isActive, true));

  const paidPlans = activePlans.filter((p) => isPaidTierKey(p.tierKey));
  const tiersToEvaluate: PaidTierKey[] = params.tierKey
    ? [params.tierKey]
    : (['basic', 'pro', 'ultra'] as PaidTierKey[]);

  const plansBreakdown: Record<
    string,
    {
      tierKey: PaidTierKey;
      planNameAr: string;
      eligible: boolean;
      reasonCode?: string;
      messageAr?: string;
      messageEn?: string;
      original: ReturnType<typeof formatMoneyPair>;
      discount: ReturnType<typeof formatMoneyPair>;
      final: ReturnType<typeof formatMoneyPair>;
    }
  > = {};

  let anyEligible = false;
  let firstRejection: { reasonCode: string; messageAr: string; messageEn: string } | null = null;

  for (const tierKey of tiersToEvaluate) {
    const plan = paidPlans.find((p) => p.tierKey === tierKey);
    if (!plan) continue;

    const entitlements = parsePlanEntitlements(plan.entitlementsJson, tierKey);
    const priceUsd = calculateOrderPriceUsd({
      priceMonthlyUsd: plan.priceMonthlyUsd,
      preset: params.durationPreset,
      entitlements,
    });
    const originalUsdCents = Math.round(priceUsd * 100);
    const standardBundleUsd = plan.priceMonthlyUsd * presetMeta.months;
    const hasOtherOfferDiscount = priceUsd < standardBundleUsd;

    const computation = computeCouponDiscountUsdCents({
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      discountCurrencyRatePerUsd: discountRate,
      originalUsdCents,
    });

    const evalResult = evaluateCouponEligibility({
      coupon,
      userId,
      tierKey,
      originalUsdCents,
      discountUsdCents: computation.discountUsdCents,
      totalSuccessfulUses,
      userSuccessfulUses,
      hasOtherOfferDiscount,
      now,
    });

    if (evalResult.eligible) {
      anyEligible = true;
      plansBreakdown[tierKey] = {
        tierKey,
        planNameAr: plan.nameAr,
        eligible: true,
        original: formatMoneyPair(computation.originalUsdCents, displayRate),
        discount: formatMoneyPair(computation.discountUsdCents, displayRate),
        final: formatMoneyPair(computation.finalUsdCents, displayRate),
      };
    } else {
      if (!firstRejection) {
        firstRejection = {
          reasonCode: evalResult.reasonCode,
          messageAr: evalResult.messageAr,
          messageEn: evalResult.messageEn,
        };
      }
      plansBreakdown[tierKey] = {
        tierKey,
        planNameAr: plan.nameAr,
        eligible: false,
        reasonCode: evalResult.reasonCode,
        messageAr: evalResult.messageAr,
        messageEn: evalResult.messageEn,
        original: formatMoneyPair(originalUsdCents, displayRate),
        discount: formatMoneyPair(0, displayRate),
        final: formatMoneyPair(originalUsdCents, displayRate),
      };
    }
  }

  if (!anyEligible && firstRejection) {
    throw new CouponServiceError(firstRejection.messageAr, 400, firstRejection.reasonCode, {
      messageEn: firstRejection.messageEn,
    });
  }

  const applicablePlans = parseApplicablePlans(coupon.applicablePlansJson);
  const selectedBreakdown = params.tierKey ? plansBreakdown[params.tierKey] ?? null : null;

  return {
    valid: true,
    coupon: {
      id: coupon.id,
      code: coupon.code,
      name: coupon.name,
      discountType: coupon.discountType as 'percentage' | 'fixed',
      discountValue: coupon.discountValue,
      discountCurrency: coupon.discountCurrency,
      applicablePlans,
      expiresAt: coupon.expiresAt ? coupon.expiresAt.toISOString() : null,
      minPurchaseUsdCents: coupon.minPurchaseUsdCents,
      stackableWithOtherOffers: coupon.stackableWithOtherOffers,
    },
    currency: {
      code: displayRate.code,
      symbol: displayRate.symbol,
      ratePerUsd: displayRate.ratePerUsd,
      decimals: displayRate.decimals,
    },
    durationPreset: params.durationPreset,
    selectedPlan: selectedBreakdown,
    plans: plansBreakdown,
    messageAr:
      coupon.discountType === 'percentage'
        ? `تم تطبيق كود الخصم ${coupon.code} بنجاح (خصم ${coupon.discountValue}%).`
        : `تم تطبيق كود الخصم ${coupon.code} بنجاح (خصم ${coupon.discountValue} ${coupon.discountCurrency}).`,
    messageEn:
      coupon.discountType === 'percentage'
        ? `Coupon ${coupon.code} applied (${coupon.discountValue}% off).`
        : `Coupon ${coupon.code} applied (${coupon.discountValue} ${coupon.discountCurrency} off).`,
  };
}

// ============================================================
// ADMIN MANAGEMENT OPERATIONS (Strictly gated by requireAdmin)
// ============================================================

export interface AdminActor {
  id: number;
  email: string;
}

function serializeAdminCoupon(
  row: typeof coupons.$inferSelect,
  now: Date = new Date()
) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    discountType: row.discountType as 'percentage' | 'fixed',
    discountValue: row.discountValue,
    discountCurrency: row.discountCurrency,
    applicablePlans: parseApplicablePlans(row.applicablePlansJson),
    startsAt: row.startsAt ? row.startsAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    maxTotalUses: row.maxTotalUses,
    usedCount: row.usedCount,
    maxUsesPerUser: row.maxUsesPerUser,
    singleUse: row.singleUse,
    scope: row.scope as 'public' | 'user',
    assignedUserId: row.assignedUserId,
    assignedUserEmail: row.assignedUserEmail,
    minPurchaseUsdCents: row.minPurchaseUsdCents,
    minPurchaseDisplayAmount: row.minPurchaseDisplayAmount,
    minPurchaseCurrency: row.minPurchaseCurrency,
    isActive: row.isActive,
    stackableWithOtherOffers: row.stackableWithOtherOffers,
    isDeleted: row.isDeleted,
    status: deriveCouponStatus(row, now),
    createdByAdminEmail: row.createdByAdminEmail,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function adminCreateCoupon(
  admin: AdminActor,
  input: CouponAdminInput,
  ipAddress?: string | null
) {
  await ensureWalletExchangeRatesSeeded();

  const validation = validateCouponAdminInput(input);
  if (!validation.valid) {
    throw new CouponServiceError(validation.errorAr, 400, 'INVALID_COUPON_INPUT', {
      messageEn: validation.errorEn,
    });
  }
  const n = validation.normalized;

  // Ensure code is unique across all coupons (including soft-deleted ones so snapshots stay unambiguous)
  const [duplicate] = await db
    .select({ id: coupons.id })
    .from(coupons)
    .where(eq(coupons.code, n.code))
    .limit(1);
  if (duplicate) {
    throw new CouponServiceError(
      `كود الخصم "${n.code}" مستخدم بالفعل. يرجى اختيار كود آخر.`,
      409,
      'DUPLICATE_COUPON_CODE',
      { messageEn: `Coupon code "${n.code}" already exists.` }
    );
  }

  let assignedUserId: number | null = null;
  let resolvedAssignedEmail: string | null = null;
  if (n.scope === 'user' && n.assignedUserEmail) {
    const [targetUser] = await db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(ilike(users.email, n.assignedUserEmail))
      .limit(1);
    if (!targetUser) {
      throw new CouponServiceError(
        `لم يتم العثور على مستخدم مسجّل بالبريد الإلكتروني: ${n.assignedUserEmail}`,
        404,
        'ASSIGNED_USER_NOT_FOUND',
        { messageEn: `No registered user found with email: ${n.assignedUserEmail}` }
      );
    }
    assignedUserId = targetUser.id;
    resolvedAssignedEmail = targetUser.email;
  }

  let minPurchaseUsdCents = 0;
  if (n.minPurchaseAmountNum > 0) {
    const rate = await getCurrencyRateRecord(n.minPurchaseCurrency);
    minPurchaseUsdCents = convertLocalAmountToUsdCents(n.minPurchaseAmountNum, rate.ratePerUsd);
  }

  const now = new Date();
  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(coupons)
      .values({
        code: n.code,
        name: n.name,
        discountType: n.discountType,
        discountValue: n.discountValueStr,
        discountCurrency: n.discountCurrency,
        applicablePlansJson: JSON.stringify(n.applicablePlans),
        startsAt: n.startsAt,
        expiresAt: n.expiresAt,
        maxTotalUses: n.maxTotalUses,
        usedCount: 0,
        maxUsesPerUser: n.maxUsesPerUser,
        singleUse: n.singleUse,
        scope: n.scope,
        assignedUserId,
        assignedUserEmail: resolvedAssignedEmail,
        minPurchaseUsdCents,
        minPurchaseDisplayAmount: n.minPurchaseAmountNum.toString(),
        minPurchaseCurrency: n.minPurchaseCurrency,
        isActive: n.isActive,
        stackableWithOtherOffers: n.stackableWithOtherOffers,
        isDeleted: false,
        createdByAdminId: admin.id,
        createdByAdminEmail: admin.email,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await recordCouponAuditLog(tx, {
      couponId: row.id,
      couponCode: row.code,
      actorUserId: admin.id,
      actorEmail: admin.email,
      actorRole: 'admin',
      action: 'created',
      summary: `أنشأ المشرف ${admin.email} كود الخصم ${row.code} (${row.discountType === 'percentage' ? `${row.discountValue}%` : `${row.discountValue} ${row.discountCurrency}`})`,
      details: {
        name: row.name,
        discountType: row.discountType,
        discountValue: row.discountValue,
        discountCurrency: row.discountCurrency,
        applicablePlans: n.applicablePlans,
        scope: row.scope,
        assignedUserEmail: resolvedAssignedEmail,
        maxTotalUses: row.maxTotalUses,
        maxUsesPerUser: row.maxUsesPerUser,
      },
      ipAddress: ipAddress ?? null,
    });

    return row;
  });

  return serializeAdminCoupon(created, now);
}

export async function adminUpdateCoupon(
  admin: AdminActor,
  couponId: number,
  input: CouponAdminInput,
  ipAddress?: string | null
) {
  await ensureWalletExchangeRatesSeeded();

  const [existing] = await db
    .select()
    .from(coupons)
    .where(and(eq(coupons.id, couponId), eq(coupons.isDeleted, false)))
    .limit(1);

  if (!existing) {
    throw new CouponServiceError('كود الخصم غير موجود أو تم حذفه.', 404, 'COUPON_NOT_FOUND', {
      messageEn: 'Coupon not found.',
    });
  }

  const validation = validateCouponAdminInput(input);
  if (!validation.valid) {
    throw new CouponServiceError(validation.errorAr, 400, 'INVALID_COUPON_INPUT', {
      messageEn: validation.errorEn,
    });
  }
  const n = validation.normalized;

  if (n.code !== existing.code) {
    const [duplicate] = await db
      .select({ id: coupons.id })
      .from(coupons)
      .where(eq(coupons.code, n.code))
      .limit(1);
    if (duplicate) {
      throw new CouponServiceError(
        `كود الخصم "${n.code}" مستخدم بالفعل.`,
        409,
        'DUPLICATE_COUPON_CODE',
        { messageEn: `Coupon code "${n.code}" already exists.` }
      );
    }
  }

  let assignedUserId: number | null = null;
  let resolvedAssignedEmail: string | null = null;
  if (n.scope === 'user' && n.assignedUserEmail) {
    const [targetUser] = await db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(ilike(users.email, n.assignedUserEmail))
      .limit(1);
    if (!targetUser) {
      throw new CouponServiceError(
        `لم يتم العثور على مستخدم مسجّل بالبريد الإلكتروني: ${n.assignedUserEmail}`,
        404,
        'ASSIGNED_USER_NOT_FOUND',
        { messageEn: `No registered user found with email: ${n.assignedUserEmail}` }
      );
    }
    assignedUserId = targetUser.id;
    resolvedAssignedEmail = targetUser.email;
  }

  let minPurchaseUsdCents = 0;
  if (n.minPurchaseAmountNum > 0) {
    const rate = await getCurrencyRateRecord(n.minPurchaseCurrency);
    minPurchaseUsdCents = convertLocalAmountToUsdCents(n.minPurchaseAmountNum, rate.ratePerUsd);
  }

  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(coupons)
      .set({
        code: n.code,
        name: n.name,
        discountType: n.discountType,
        discountValue: n.discountValueStr,
        discountCurrency: n.discountCurrency,
        applicablePlansJson: JSON.stringify(n.applicablePlans),
        startsAt: n.startsAt,
        expiresAt: n.expiresAt,
        maxTotalUses: n.maxTotalUses,
        maxUsesPerUser: n.maxUsesPerUser,
        singleUse: n.singleUse,
        scope: n.scope,
        assignedUserId,
        assignedUserEmail: resolvedAssignedEmail,
        minPurchaseUsdCents,
        minPurchaseDisplayAmount: n.minPurchaseAmountNum.toString(),
        minPurchaseCurrency: n.minPurchaseCurrency,
        isActive: n.isActive,
        stackableWithOtherOffers: n.stackableWithOtherOffers,
        updatedAt: now,
      })
      .where(eq(coupons.id, couponId))
      .returning();

    await recordCouponAuditLog(tx, {
      couponId: row.id,
      couponCode: row.code,
      actorUserId: admin.id,
      actorEmail: admin.email,
      actorRole: 'admin',
      action: 'updated',
      summary: `عدّل المشرف ${admin.email} إعدادات كود الخصم ${row.code}`,
      details: {
        previousCode: existing.code,
        newCode: row.code,
        discountType: row.discountType,
        discountValue: row.discountValue,
        isActive: row.isActive,
        applicablePlans: n.applicablePlans,
      },
      ipAddress: ipAddress ?? null,
    });

    return row;
  });

  return serializeAdminCoupon(updated, now);
}

export async function adminToggleCouponActive(
  admin: AdminActor,
  couponId: number,
  isActive: boolean,
  ipAddress?: string | null
) {
  const [existing] = await db
    .select()
    .from(coupons)
    .where(and(eq(coupons.id, couponId), eq(coupons.isDeleted, false)))
    .limit(1);

  if (!existing) {
    throw new CouponServiceError('كود الخصم غير موجود.', 404, 'COUPON_NOT_FOUND', {
      messageEn: 'Coupon not found.',
    });
  }

  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(coupons)
      .set({ isActive, updatedAt: now })
      .where(eq(coupons.id, couponId))
      .returning();

    await recordCouponAuditLog(tx, {
      couponId: row.id,
      couponCode: row.code,
      actorUserId: admin.id,
      actorEmail: admin.email,
      actorRole: 'admin',
      action: isActive ? 'enabled' : 'disabled',
      summary: isActive
        ? `فعّل المشرف ${admin.email} كود الخصم ${row.code}`
        : `عطّل المشرف ${admin.email} كود الخصم ${row.code}`,
      details: { isActive },
      ipAddress: ipAddress ?? null,
    });

    return row;
  });

  return serializeAdminCoupon(updated, now);
}

/**
 * Soft-deletes a coupon from the active admin view & blocks any future redemptions
 * while strictly preserving ALL financial records in coupon_redemptions and coupon_audit_logs!
 */
export async function adminSoftDeleteCoupon(
  admin: AdminActor,
  couponId: number,
  ipAddress?: string | null
) {
  const [existing] = await db
    .select()
    .from(coupons)
    .where(and(eq(coupons.id, couponId), eq(coupons.isDeleted, false)))
    .limit(1);

  if (!existing) {
    throw new CouponServiceError('كود الخصم غير موجود أو تم حذفه مسبقاً.', 404, 'COUPON_NOT_FOUND', {
      messageEn: 'Coupon not found or already deleted.',
    });
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(coupons)
      .set({
        isDeleted: true,
        isActive: false,
        deletedAt: now,
        updatedAt: now,
      })
      .where(eq(coupons.id, couponId));

    await recordCouponAuditLog(tx, {
      couponId: existing.id,
      couponCode: existing.code,
      actorUserId: admin.id,
      actorEmail: admin.email,
      actorRole: 'admin',
      action: 'soft_deleted',
      summary: `حذف المشرف ${admin.email} كود الخصم ${existing.code} (حذف ناعم مع الاحتفاظ الكامل بالسجل المالي)`,
      details: {
        usedCountAtDelete: existing.usedCount,
        preservedFinancialRecords: true,
      },
      ipAddress: ipAddress ?? null,
    });
  });

  return { ok: true, id: couponId, code: existing.code, softDeleted: true };
}

export async function adminListCoupons(params: {
  search?: string;
  status?: string;
  limit?: number;
}) {
  await ensureWalletExchangeRatesSeeded();
  const limit = Math.min(200, Math.max(1, params.limit ?? 100));
  const search = String(params.search || '').trim();
  const statusFilter = String(params.status || 'all').trim().toLowerCase();

  const whereConditions = [eq(coupons.isDeleted, false)];
  if (search) {
    whereConditions.push(
      or(
        ilike(coupons.code, `%${search}%`),
        ilike(coupons.name, `%${search}%`),
        ilike(coupons.assignedUserEmail, `%${search}%`)
      )!
    );
  }

  const rows = await db
    .select()
    .from(coupons)
    .where(and(...whereConditions))
    .orderBy(desc(coupons.createdAt))
    .limit(limit);

  const now = new Date();
  let serialized = rows.map((r) => serializeAdminCoupon(r, now));
  if (statusFilter && statusFilter !== 'all') {
    serialized = serialized.filter((c) => c.status === statusFilter);
  }

  const currencies = await listWalletCurrencies();
  return {
    coupons: serialized,
    currencies: currencies.map((c) => ({
      code: c.code,
      nameAr: c.nameAr,
      nameEn: c.nameEn,
      symbol: c.symbol,
    })),
  };
}

export async function adminListCouponRedemptions(params: {
  search?: string;
  couponId?: number;
  status?: string;
  limit?: number;
}) {
  const limit = Math.min(300, Math.max(1, params.limit ?? 100));
  const search = String(params.search || '').trim();
  const statusFilter = String(params.status || 'all').trim().toLowerCase();

  const conditions = [];
  if (params.couponId && Number.isInteger(params.couponId)) {
    conditions.push(eq(couponRedemptions.couponId, params.couponId));
  }
  if (statusFilter && statusFilter !== 'all') {
    conditions.push(eq(couponRedemptions.status, statusFilter));
  }
  if (search) {
    conditions.push(
      or(
        ilike(couponRedemptions.couponCodeSnapshot, `%${search}%`),
        ilike(couponRedemptions.userEmailSnapshot, `%${search}%`),
        ilike(couponRedemptions.userNameSnapshot, `%${search}%`),
        ilike(couponRedemptions.paymentReference, `%${search}%`)
      )!
    );
  }

  const rows = await db
    .select()
    .from(couponRedemptions)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(couponRedemptions.createdAt))
    .limit(limit);

  return {
    redemptions: rows.map((r) => ({
      id: r.id,
      couponId: r.couponId,
      couponCode: r.couponCodeSnapshot,
      couponName: r.couponNameSnapshot,
      discountType: r.discountTypeSnapshot,
      discountValue: r.discountValueSnapshot,
      discountCurrency: r.discountCurrencySnapshot,
      userId: r.userId,
      userName: r.userNameSnapshot,
      userEmail: r.userEmailSnapshot,
      tierKey: r.tierKey,
      planName: r.planNameSnapshot,
      durationPreset: r.durationPreset,
      originalUsdCents: r.originalUsdCents,
      discountUsdCents: r.discountUsdCents,
      finalUsdCents: r.finalUsdCents,
      displayCurrency: r.displayCurrency,
      originalDisplayAmount: r.originalDisplayAmount,
      discountDisplayAmount: r.discountDisplayAmount,
      finalDisplayAmount: r.finalDisplayAmount,
      status: r.status,
      paymentReference: r.paymentReference,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function adminGetCouponStats() {
  const now = new Date();
  const allCoupons = await db
    .select()
    .from(coupons)
    .where(eq(coupons.isDeleted, false));

  let activeCoupons = 0;
  let disabledCoupons = 0;
  let expiredCoupons = 0;
  let scheduledCoupons = 0;
  let exhaustedCoupons = 0;

  for (const c of allCoupons) {
    const st = deriveCouponStatus(c, now);
    if (st === 'active') activeCoupons++;
    else if (st === 'disabled') disabledCoupons++;
    else if (st === 'expired') expiredCoupons++;
    else if (st === 'scheduled') scheduledCoupons++;
    else if (st === 'exhausted') exhaustedCoupons++;
  }

  const [agg] = await db
    .select({
      totalRedemptions: sql<number>`COUNT(*)::int`,
      totalDiscountUsdCents: sql<number>`COALESCE(SUM(${couponRedemptions.discountUsdCents}), 0)::int`,
      totalRevenueAfterDiscountUsdCents: sql<number>`COALESCE(SUM(${couponRedemptions.finalUsdCents}), 0)::int`,
      uniqueUsersCount: sql<number>`COUNT(DISTINCT ${couponRedemptions.userId})::int`,
    })
    .from(couponRedemptions)
    .where(eq(couponRedemptions.status, 'succeeded'));

  const topCouponsRows = await db
    .select({
      couponId: couponRedemptions.couponId,
      couponCode: couponRedemptions.couponCodeSnapshot,
      usesCount: sql<number>`COUNT(*)::int`,
      totalDiscountUsdCents: sql<number>`COALESCE(SUM(${couponRedemptions.discountUsdCents}), 0)::int`,
    })
    .from(couponRedemptions)
    .where(eq(couponRedemptions.status, 'succeeded'))
    .groupBy(couponRedemptions.couponId, couponRedemptions.couponCodeSnapshot)
    .orderBy(desc(sql`COUNT(*)`))
    .limit(5);

  const latestRedemptionsRows = await db
    .select()
    .from(couponRedemptions)
    .orderBy(desc(couponRedemptions.createdAt))
    .limit(8);

  return {
    summary: {
      totalCoupons: allCoupons.length,
      activeCoupons,
      disabledCoupons,
      expiredCoupons,
      scheduledCoupons,
      exhaustedCoupons,
      totalRedemptions: Number(agg?.totalRedemptions ?? 0),
      totalDiscountUsdCents: Number(agg?.totalDiscountUsdCents ?? 0),
      totalRevenueAfterDiscountUsdCents: Number(agg?.totalRevenueAfterDiscountUsdCents ?? 0),
      uniqueUsersCount: Number(agg?.uniqueUsersCount ?? 0),
    },
    topCoupons: topCouponsRows.map((r) => ({
      couponId: r.couponId,
      couponCode: r.couponCode,
      usesCount: Number(r.usesCount ?? 0),
      totalDiscountUsdCents: Number(r.totalDiscountUsdCents ?? 0),
    })),
    latestRedemptions: latestRedemptionsRows.map((r) => ({
      id: r.id,
      couponCode: r.couponCodeSnapshot,
      userName: r.userNameSnapshot,
      userEmail: r.userEmailSnapshot,
      planName: r.planNameSnapshot,
      tierKey: r.tierKey,
      durationPreset: r.durationPreset,
      originalUsdCents: r.originalUsdCents,
      discountUsdCents: r.discountUsdCents,
      finalUsdCents: r.finalUsdCents,
      status: r.status,
      paymentReference: r.paymentReference,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function adminListCouponAuditLogs(limit = 100) {
  const safeLimit = Math.min(250, Math.max(1, limit));
  const rows = await db
    .select()
    .from(couponAuditLogs)
    .orderBy(desc(couponAuditLogs.createdAt))
    .limit(safeLimit);

  return {
    logs: rows.map((l) => ({
      id: l.id,
      couponId: l.couponId,
      couponCode: l.couponCode,
      actorEmail: l.actorEmail,
      actorRole: l.actorRole,
      action: l.action,
      summary: l.summary,
      detailsJson: l.detailsJson,
      ipAddress: l.ipAddress,
      createdAt: l.createdAt.toISOString(),
    })),
  };
}

export async function adminExportCouponsCsv(admin: AdminActor, ipAddress?: string | null) {
  const rows = await db
    .select()
    .from(couponRedemptions)
    .orderBy(desc(couponRedemptions.createdAt))
    .limit(5000);

  await recordCouponAuditLog(db, {
    actorUserId: admin.id,
    actorEmail: admin.email,
    actorRole: 'admin',
    action: 'exported_csv',
    summary: `صدّر المشرف ${admin.email} تقرير استخدام أكواد الخصم CSV (${rows.length} سجل)`,
    details: { rowCount: rows.length },
    ipAddress: ipAddress ?? null,
  });

  return buildCouponsRedemptionsCsv(
    rows.map((r) => ({
      redemptionId: r.id,
      couponCode: r.couponCodeSnapshot,
      userName: r.userNameSnapshot,
      userEmail: r.userEmailSnapshot,
      planName: r.planNameSnapshot,
      tierKey: r.tierKey,
      durationPreset: r.durationPreset,
      originalUsdCents: r.originalUsdCents,
      discountUsdCents: r.discountUsdCents,
      finalUsdCents: r.finalUsdCents,
      displayCurrency: r.displayCurrency,
      originalDisplayAmount: r.originalDisplayAmount,
      discountDisplayAmount: r.discountDisplayAmount,
      finalDisplayAmount: r.finalDisplayAmount,
      status: r.status,
      paymentReference: r.paymentReference,
      createdAt: r.createdAt.toISOString(),
    }))
  );
}
