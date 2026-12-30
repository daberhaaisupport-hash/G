import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  payments,
  subscriptionPlans,
  userNotifications,
  users,
  userSubscriptions,
} from '../../db/schema.ts';
import {
  parsePlanEntitlements,
  type PlanEntitlementsConfig,
} from '../../utils/manualSubscriptionLogic.ts';
import {
  calculateSubscriptionPeriod,
  normalizeTierKey,
  resolveEffectivePlanTier,
  type CanonicalTierKey,
} from '../../utils/subscriptionLogic.ts';
import { logSecurityEvent } from '../security.ts';

const entitlementCacheInvalidators = new Set<(userId: number) => void>();

/**
 * Registers a route-level cache invalidator (e.g., aiRoutes userQuotaCache)
 * so any Admin grant/suspend/cancel/approval takes effect instantaneously.
 */
export function registerEntitlementCacheInvalidator(fn: (userId: number) => void): void {
  entitlementCacheInvalidators.add(fn);
}

export function invalidateUserEntitlementCaches(userId: number): void {
  for (const fn of entitlementCacheInvalidators) {
    try {
      fn(userId);
    } catch {
      // Ignore individual listener errors
    }
  }
}

export interface EffectiveEntitlement {
  effectiveTier: CanonicalTierKey;
  subscription: typeof userSubscriptions.$inferSelect | null;
  planRow: typeof subscriptionPlans.$inferSelect | null;
  entitlements: PlanEntitlementsConfig;
  isSuspended: boolean;
  isExpired: boolean;
}

/**
 * Resolves the user's true active subscription tier on the server.
 * Automatically downgrades expired paid subscriptions back to 'free' in PostgreSQL
 * and enforces 'suspended' state cleanly without losing expiry date.
 */
export async function getUserEffectiveEntitlement(
  userId: number,
  fallbackPlanTier: string
): Promise<EffectiveEntitlement> {
  const [latestSub] = await db
    .select()
    .from(userSubscriptions)
    .where(eq(userSubscriptions.userId, userId))
    .orderBy(desc(userSubscriptions.updatedAt), desc(userSubscriptions.id))
    .limit(1);

  const now = new Date();
  const { effectiveTier, isExpiredPaidSubscription, isSuspendedSubscription } =
    resolveEffectivePlanTier({
      fallbackPlanTier,
      subscription: latestSub
        ? {
            planTier: latestSub.planTier,
            status: latestSub.status,
            expiresAt: latestSub.expiresAt,
          }
        : null,
      now,
    });

  if (isExpiredPaidSubscription && latestSub) {
    try {
      const expiredTierLabel = normalizeTierKey(latestSub.planTier).toUpperCase();
      await db.transaction(async (tx) => {
        await tx
          .update(userSubscriptions)
          .set({ status: 'expired', autoRenew: false, updatedAt: now })
          .where(eq(userSubscriptions.id, latestSub.id));
        await tx
          .update(users)
          .set({ planTier: 'free', updatedAt: now })
          .where(eq(users.id, userId));
        await tx.insert(userNotifications).values({
          userId,
          type: 'subscription_expired',
          titleAr: 'انتهت مدة اشتراكك وعاد الحساب إلى الخطة المجانية',
          bodyAr: `انتهت صلاحية اشتراكك في باقة ${expiredTierLabel}، وتم تحويل حسابك تلقائياً إلى الخطة المجانية (Free). يمكنك التجديد في أي وقت من صفحة الباقات.`,
          metadataJson: JSON.stringify({
            previousTier: normalizeTierKey(latestSub.planTier),
            currentTier: 'free',
            status: 'expired',
            startsAt: latestSub.startsAt.toISOString(),
            expiresAt: latestSub.expiresAt.toISOString(),
          }),
          isRead: false,
          createdAt: now,
        });
      });
      latestSub.status = 'expired';
      latestSub.autoRenew = false;
      invalidateUserEntitlementCaches(userId);
    } catch (err) {
      console.error('Failed to auto-expire subscription:', err);
    }
  } else if (isSuspendedSubscription && normalizeTierKey(fallbackPlanTier) !== 'free') {
    try {
      await db
        .update(users)
        .set({ planTier: 'free', updatedAt: now })
        .where(eq(users.id, userId));
    } catch {
      // Non-fatal sync
    }
  } else if (
    latestSub &&
    latestSub.status === 'active' &&
    normalizeTierKey(fallbackPlanTier) !== effectiveTier
  ) {
    // Keep users.plan_tier synchronized with active subscription
    try {
      await db
        .update(users)
        .set({ planTier: effectiveTier, updatedAt: now })
        .where(eq(users.id, userId));
    } catch {
      // Non-fatal sync error
    }
  }

  const [planRow] = await db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.tierKey, effectiveTier))
    .limit(1);

  const entitlements = parsePlanEntitlements(planRow?.entitlementsJson, effectiveTier);

  return {
    effectiveTier,
    subscription: latestSub ?? null,
    planRow: planRow ?? null,
    entitlements,
    isSuspended: isSuspendedSubscription,
    isExpired: isExpiredPaidSubscription || latestSub?.status === 'expired',
  };
}

export interface ConfirmPaymentParams {
  referenceId: string;
  gatewayPaymentId?: string | null;
  paidAmount?: number | null;
  paidCurrency?: string | null;
  source: 'webhook' | 'server_verify';
  actorIp?: string | null;
}

export type ConfirmPaymentResult =
  | {
      ok: true;
      alreadyProcessed: boolean;
      payment: typeof payments.$inferSelect;
      subscription: typeof userSubscriptions.$inferSelect | null;
    }
  | {
      ok: false;
      reason: 'not_found' | 'amount_mismatch' | 'invalid_plan';
      errorAr: string;
    };

/**
 * Atomically and idempotently activates/extends a user's subscription ONLY after
 * server-side confirmation from Qi Card (signed webhook or direct server status query).
 * Prevents duplicate activation from repeated webhooks or concurrent requests.
 */
export async function activateSubscriptionFromConfirmedPayment(
  params: ConfirmPaymentParams
): Promise<ConfirmPaymentResult> {
  const now = new Date();

  const txResult = await db.transaction(async (tx): Promise<ConfirmPaymentResult> => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.referenceId, params.referenceId))
      .limit(1);

    if (!payment) {
      return { ok: false, reason: 'not_found', errorAr: 'طلب الدفع غير موجود.' };
    }

    // Strict idempotency: already confirmed & activated
    if (payment.status === 'paid') {
      const [existingSub] = payment.subscriptionId
        ? await tx
            .select()
            .from(userSubscriptions)
            .where(eq(userSubscriptions.id, payment.subscriptionId))
            .limit(1)
        : [];
      return {
        ok: true,
        alreadyProcessed: true,
        payment,
        subscription: existingSub ?? null,
      };
    }

    // Amount & currency integrity check when reported by Qi Card
    const expectedAmount = payment.currency === 'USD' ? payment.amountUsd : payment.amountIqd;
    if (
      params.paidAmount !== null &&
      params.paidAmount !== undefined &&
      expectedAmount > 0 &&
      Math.round(params.paidAmount) !== Math.round(expectedAmount)
    ) {
      await tx
        .update(payments)
        .set({
          status: 'failed',
          failureReason: `عدم تطابق المبلغ المؤكّد (${params.paidAmount}) مع قيمة الطلب (${expectedAmount}).`,
          updatedAt: now,
        })
        .where(eq(payments.id, payment.id));
      return {
        ok: false,
        reason: 'amount_mismatch',
        errorAr: 'عدم تطابق مبلغ الدفع المؤكّد مع قيمة الباقة المطلوبة.',
      };
    }

    if (
      params.paidCurrency &&
      payment.currency &&
      params.paidCurrency.toUpperCase() !== payment.currency.toUpperCase()
    ) {
      await tx
        .update(payments)
        .set({
          status: 'failed',
          failureReason: `عدم تطابق العملة (${params.paidCurrency} مقابل ${payment.currency}).`,
          updatedAt: now,
        })
        .where(eq(payments.id, payment.id));
      return {
        ok: false,
        reason: 'amount_mismatch',
        errorAr: 'عدم تطابق عملة الدفع مع الفاتورة المسجّلة.',
      };
    }

    // Conditional update to claim this pending/non-paid payment atomically (prevents race conditions!)
    const [claimedPayment] = await tx
      .update(payments)
      .set({
        status: 'paid',
        gatewayPaymentId: params.gatewayPaymentId || payment.gatewayPaymentId,
        externalRef: params.gatewayPaymentId || payment.externalRef,
        failureReason: null,
        verifiedAt: now,
        updatedAt: now,
      })
      .where(and(eq(payments.id, payment.id), eq(payments.status, payment.status)))
      .returning();

    if (!claimedPayment) {
      const [latestPayment] = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, payment.id))
        .limit(1);
      return {
        ok: true,
        alreadyProcessed: true,
        payment: latestPayment || payment,
        subscription: null,
      };
    }

    const newTier = normalizeTierKey(payment.planTier);
    if (newTier === 'free') {
      return { ok: false, reason: 'invalid_plan', errorAr: 'باقة الاشتراك غير صالحة للتفعيل المدفوع.' };
    }

    const [currentSub] = await tx
      .select()
      .from(userSubscriptions)
      .where(and(eq(userSubscriptions.userId, payment.userId), eq(userSubscriptions.status, 'active')))
      .orderBy(desc(userSubscriptions.expiresAt))
      .limit(1);

    const period = calculateSubscriptionPeriod({
      currentPlanTier: currentSub?.planTier,
      currentExpiresAt: currentSub?.expiresAt,
      newPlanTier: newTier,
      durationDays: payment.durationDays || 30,
      now,
    });

    if (currentSub) {
      await tx
        .update(userSubscriptions)
        .set({ status: 'expired', updatedAt: now })
        .where(and(eq(userSubscriptions.userId, payment.userId), eq(userSubscriptions.status, 'active')));
    }

    const [createdSub] = await tx
      .insert(userSubscriptions)
      .values({
        userId: payment.userId,
        planTier: newTier,
        status: 'active',
        startsAt: period.startsAt,
        expiresAt: period.expiresAt,
        autoRenew: false,
        cancelAtPeriodEnd: false,
        lastPaymentId: payment.id,
        source: 'gateway',
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const [finalPayment] = await tx
      .update(payments)
      .set({ subscriptionId: createdSub.id, updatedAt: now })
      .where(eq(payments.id, payment.id))
      .returning();

    await tx
      .update(users)
      .set({ planTier: newTier, updatedAt: now })
      .where(eq(users.id, payment.userId));

    return {
      ok: true,
      alreadyProcessed: false,
      payment: finalPayment || claimedPayment,
      subscription: createdSub,
    };
  });

  if (txResult.ok && !txResult.alreadyProcessed) {
    invalidateUserEntitlementCaches(txResult.payment.userId);
    await logSecurityEvent({
      actorUserId: txResult.payment.userId,
      action: 'SUBSCRIPTION_ACTIVATED_CONFIRMED_PAYMENT',
      targetType: 'payment',
      targetId: params.referenceId,
      ipAddress: params.actorIp || undefined,
      severity: 'info',
      details: `تفعيل باقة ${txResult.payment.planTier} عبر ${params.source} بمبلغ ${
        txResult.payment.currency === 'USD' ? `${txResult.payment.amountUsd} USD` : `${txResult.payment.amountIqd} IQD`
      }`,
    });
  } else if (!txResult.ok && txResult.reason === 'amount_mismatch') {
    await logSecurityEvent({
      action: 'PAYMENT_AMOUNT_MISMATCH_BLOCKED',
      targetType: 'payment',
      targetId: params.referenceId,
      ipAddress: params.actorIp || undefined,
      severity: 'security',
      details: txResult.errorAr,
    });
  }

  return txResult;
}
