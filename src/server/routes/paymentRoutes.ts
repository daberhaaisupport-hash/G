import crypto from 'crypto';
import { Router, type Request } from 'express';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  payments,
  paymentWebhookEvents,
  subscriptionPlans,
  usageLogs,
  userSubscriptions,
} from '../../db/schema.ts';
import {
  generateUniquePaymentReference,
  normalizeQiCardStatus,
  type CanonicalTierKey,
} from '../../utils/subscriptionLogic.ts';
import { requireAuth, type AuthRequest } from '../authMiddleware.ts';
import { ensurePlatformSeeded } from '../bootstrap.ts';
import {
  createRateLimitMiddleware,
  getClientIp,
  logSecurityEvent,
} from '../security.ts';
import {
  createQiCardHostedPayment,
  fetchQiCardPaymentStatus,
  getQiCardGatewayStatus,
  verifyQiCardIncomingWebhook,
} from '../payments/qicardGateway.ts';
import {
  activateSubscriptionFromConfirmedPayment,
  getUserEffectiveEntitlement,
} from '../payments/subscriptionService.ts';

export const paymentRouter = Router();

const paymentRateLimit = createRateLimitMiddleware('api');
const webhookRateLimit = createRateLimitMiddleware('api');

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

function getAppBaseUrl(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  const proto = req.headers['x-forwarded-proto']?.toString().split(',')[0] || req.protocol || 'https';
  const host = req.get('host') || 'localhost:3000';
  return `${proto}://${host}`.replace(/\/+$/, '');
}

// GET /api/payments/gateway-status — Truthful Qi Card integration readiness (NEVER exposes secrets!)
paymentRouter.get('/gateway-status', (_req, res) => {
  const status = getQiCardGatewayStatus();
  return res.json(status);
});

// GET /api/payments/subscription/me — User's active subscription, quota, and payment history
paymentRouter.get('/subscription/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const user = req.dbUser!;

    const entitlement = await getUserEffectiveEntitlement(user.id, user.planTier);

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const [todayCountRow, paymentHistory, allActivePlans] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(usageLogs)
        .where(and(eq(usageLogs.userId, user.id), gte(usageLogs.createdAt, startOfDay))),
      db
        .select({
          id: payments.id,
          referenceId: payments.referenceId,
          planTier: payments.planTier,
          amountUsd: payments.amountUsd,
          amountIqd: payments.amountIqd,
          durationDays: payments.durationDays,
          currency: payments.currency,
          gateway: payments.gateway,
          status: payments.status,
          failureReason: payments.failureReason,
          verifiedAt: payments.verifiedAt,
          createdAt: payments.createdAt,
        })
        .from(payments)
        .where(eq(payments.userId, user.id))
        .orderBy(desc(payments.createdAt))
        .limit(50),
      db
        .select()
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.isActive, true))
        .orderBy(subscriptionPlans.priorityLevel),
    ]);

    const usedToday = todayCountRow[0]?.count ?? 0;
    const dailyLimit = entitlement.planRow?.dailyRequestLimit ?? 25;

    return res.json({
      effectiveTier: entitlement.effectiveTier,
      plan: entitlement.planRow
        ? {
            ...entitlement.planRow,
            features: (() => {
              try {
                return JSON.parse(entitlement.planRow.featuresJson);
              } catch {
                return [];
              }
            })(),
          }
        : null,
      subscription: entitlement.subscription
        ? {
            id: entitlement.subscription.id,
            planTier: entitlement.subscription.planTier,
            status: entitlement.subscription.status,
            startsAt: entitlement.subscription.startsAt,
            expiresAt: entitlement.subscription.expiresAt,
            autoRenew: entitlement.subscription.autoRenew,
            cancelAtPeriodEnd: entitlement.subscription.cancelAtPeriodEnd,
          }
        : null,
      quota: {
        usedToday,
        dailyLimit,
        remainingToday: Math.max(0, dailyLimit - usedToday),
        maxProjects: entitlement.planRow?.maxProjects ?? 15,
      },
      payments: paymentHistory,
      availablePlans: allActivePlans.map((p) => ({
        ...p,
        features: (() => {
          try {
            return JSON.parse(p.featuresJson);
          } catch {
            return [];
          }
        })(),
      })),
      gatewayStatus: getQiCardGatewayStatus(),
    });
  } catch (err) {
    console.error('GET /api/payments/subscription/me error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل بيانات الاشتراك والمدفوعات.' });
  }
});

// POST /api/payments/checkout — Create a real Qi Card hosted checkout order (ZERO fake payments!)
paymentRouter.post('/checkout', requireAuth, paymentRateLimit, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const user = req.dbUser!;

    const schema = z.object({
      tierKey: z.enum(['basic', 'pro', 'ultra', 'premium']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى اختيار باقة مدفوعة صالحة (BASIC أو PRO أو ULTRA).' });
    }

    const tierKey: CanonicalTierKey = parsed.data.tierKey === 'premium' ? 'ultra' : parsed.data.tierKey;
    const [plan] = await db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.tierKey, tierKey))
      .limit(1);

    if (!plan || !plan.isActive) {
      return res.status(404).json({ error: 'هذه الباقة غير متاحة للاشتراك حالياً.' });
    }

    const gatewayStatus = getQiCardGatewayStatus();
    if (!gatewayStatus.configured) {
      return res.status(503).json({
        error:
          'بوابة الدفع الرسمية Qi Card بانتظار إضافة بيانات التاجر الرسمية في إعدادات الخادم (Secrets). التزاماً بالأمان والشفافية، لا يتم إنشاء أو محاكاة أي دفع وهمي.',
        code: 'QICARD_NOT_CONFIGURED',
        missingEnvKeys: gatewayStatus.missingEnvKeys,
      });
    }

    const currency = plan.currency === 'USD' ? 'USD' : gatewayStatus.currency;
    const chargeAmount = currency === 'USD' ? plan.priceMonthlyUsd : plan.priceIqd;
    if (!Number.isFinite(chargeAmount) || chargeAmount <= 0) {
      return res.status(400).json({ error: 'سعر الباقة غير مضبوط بشكل صالح. يرجى مراجعة الإدارة.' });
    }

    const referenceId = generateUniquePaymentReference(user.id, tierKey);
    const baseUrl = getAppBaseUrl(req);
    const finishPaymentUrl = `${baseUrl}/subscription?payment_ref=${encodeURIComponent(referenceId)}`;
    const notificationUrl = `${baseUrl}/api/payments/qicard/webhook`;

    // Persist pending order BEFORE external gateway call for full auditability & idempotency
    const [order] = await db
      .insert(payments)
      .values({
        userId: user.id,
        referenceId,
        planTier: tierKey,
        amountUsd: plan.priceMonthlyUsd,
        amountIqd: plan.priceIqd,
        durationDays: plan.durationDays || 30,
        currency,
        gateway: 'qicard',
        status: 'pending',
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning();

    const gatewayResult = await createQiCardHostedPayment({
      referenceId,
      amount: chargeAmount,
      currency,
      description: `اشتراك دبّرها AI - ${plan.nameAr} (${plan.durationDays} يوم)`,
      finishPaymentUrl,
      notificationUrl,
      customerName: user.displayName,
      customerEmail: user.email,
    });

    if (!gatewayResult.ok) {
      await db
        .update(payments)
        .set({
          status: 'failed',
          failureReason: gatewayResult.errorAr,
          updatedAt: new Date(),
        })
        .where(eq(payments.id, order.id));

      return res.status(gatewayResult.httpStatus || 502).json({
        error: gatewayResult.errorAr,
        referenceId,
      });
    }

    await db
      .update(payments)
      .set({
        gatewayPaymentId: gatewayResult.gatewayPaymentId,
        externalRef: gatewayResult.gatewayPaymentId,
        checkoutUrl: gatewayResult.checkoutUrl,
        updatedAt: new Date(),
      })
      .where(eq(payments.id, order.id));

    await logSecurityEvent({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'PAYMENT_ORDER_CREATED',
      targetType: 'payment',
      targetId: referenceId,
      ipAddress: getClientIp(req),
      severity: 'info',
      details: `طلب دفع Qi Card لباقة ${tierKey} (${chargeAmount} ${currency})`,
    });

    return res.status(201).json({
      referenceId,
      checkoutUrl: gatewayResult.checkoutUrl,
      amount: chargeAmount,
      currency,
      planNameAr: plan.nameAr,
      durationDays: plan.durationDays,
    });
  } catch (err) {
    console.error('POST /api/payments/checkout error:', err);
    return res.status(500).json({ error: 'تعذّر إنشاء طلب الدفع حالياً. يرجى المحاولة لاحقاً.' });
  }
});

// GET /api/payments/verify/:referenceId — Server-side verification ONLY (never trusts browser URL status!)
paymentRouter.get('/verify/:referenceId', requireAuth, paymentRateLimit, async (req: AuthRequest, res) => {
  try {
    const referenceId = String(req.params.referenceId || '').trim();
    if (!referenceId || referenceId.length > 100) {
      return res.status(400).json({ error: 'الرقم المرجعي للعملية غير صالح.' });
    }

    const [payment] = await db
      .select()
      .from(payments)
      .where(eq(payments.referenceId, referenceId))
      .limit(1);

    if (!payment) {
      return res.status(404).json({ error: 'لم يتم العثور على طلب الدفع المطلوب.' });
    }

    if (payment.userId !== req.dbUser!.id && req.dbUser!.role !== 'admin') {
      return res.status(403).json({ error: 'غير مصرح لك بالاطلاع على هذه العملية.' });
    }

    if (payment.status === 'paid') {
      return res.json({
        status: 'paid',
        alreadyVerified: true,
        message: 'تم تأكيد الدفع وتفعيل اشتراكك بنجاح.',
        payment: {
          referenceId: payment.referenceId,
          planTier: payment.planTier,
          status: payment.status,
          verifiedAt: payment.verifiedAt,
        },
      });
    }

    const gatewayStatus = getQiCardGatewayStatus();
    if (!gatewayStatus.configured) {
      return res.json({
        status: payment.status,
        verified: false,
        message: 'بوابة Qi Card غير مهيأة حالياً للتحقق الفوري. لا يتم تفعيل أي اشتراك دون تأكيد رسمي.',
      });
    }

    const check = await fetchQiCardPaymentStatus({
      gatewayPaymentId: payment.gatewayPaymentId,
      referenceId: payment.referenceId || referenceId,
    });

    if (!check.ok) {
      return res.status(check.httpStatus || 502).json({
        status: payment.status,
        error: check.errorAr,
      });
    }

    if (check.status === 'paid') {
      const activated = await activateSubscriptionFromConfirmedPayment({
        referenceId,
        gatewayPaymentId: check.gatewayPaymentId,
        paidAmount: check.paidAmount,
        paidCurrency: check.paidCurrency,
        source: 'server_verify',
        actorIp: getClientIp(req),
      });

      if (!activated.ok) {
        return res.status(409).json({ status: 'failed', error: activated.errorAr });
      }

      return res.json({
        status: 'paid',
        alreadyVerified: activated.alreadyProcessed,
        message: 'تم التحقق من الدفع عبر خادم Qi Card وتفعيل باقتك تلقائياً!',
        subscription: activated.subscription,
      });
    }

    if (check.status !== 'pending' && check.status !== payment.status) {
      await db
        .update(payments)
        .set({
          status: check.status,
          failureReason: check.failureReason || `حالة البوابة: ${check.rawStatus}`,
          updatedAt: new Date(),
        })
        .where(eq(payments.id, payment.id));
    }

    const statusMessages: Record<string, string> = {
      pending: 'عملية الدفع ما تزال قيد المعالجة لدى Qi Card. سنفعّل اشتراكك تلقائياً فور التأكيد.',
      failed: 'تم رفض عملية الدفع من مزود الدفع. لم يتم تفعيل الاشتراك.',
      cancelled: 'تم إلغاء عملية الدفع قبل إتمامها.',
      expired: 'انتهت صلاحية جلسة الدفع. يمكنك إنشاء طلب دفع جديد.',
      refunded: 'تمت إعادة مبلغ العملية (Refunded).',
    };

    return res.json({
      status: check.status,
      message: statusMessages[check.status] || 'لم يتم تأكيد الدفع بعد.',
      failureReason: check.failureReason,
    });
  } catch (err) {
    console.error('GET /api/payments/verify error:', err);
    return res.status(500).json({ error: 'تعذّر التحقق من حالة الدفع حالياً.' });
  }
});

// POST /api/payments/qicard/webhook — Official signed webhook endpoint (RSA / HMAC + strict idempotency)
paymentRouter.post('/qicard/webhook', webhookRateLimit, async (req: RawBodyRequest, res) => {
  try {
    const rawBody = req.rawBody;
    const signatureHeader =
      (req.headers['x-signature'] as string | undefined) ||
      (req.headers['x-qicard-signature'] as string | undefined) ||
      (req.headers['signature'] as string | undefined);

    const sigCheck = verifyQiCardIncomingWebhook(rawBody, signatureHeader);

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const referenceId = String(body.requestId || body.referenceId || body.orderId || '').trim() || null;
    const externalPaymentId = String(body.paymentId || body.transactionId || body.id || '').trim() || null;
    const rawStatus = String(body.status || body.paymentStatus || '').trim();
    const normalizedStatus = normalizeQiCardStatus(rawStatus);

    // Strictly sanitized non-sensitive summary (NEVER logs PAN, CVV, PIN, OTP, or raw headers)
    const safeSummary = JSON.stringify({
      requestId: referenceId,
      paymentId: externalPaymentId,
      status: rawStatus || null,
      amount: typeof body.amount === 'number' || typeof body.amount === 'string' ? Number(body.amount) : null,
      currency: typeof body.currency === 'string' ? body.currency.slice(0, 10) : null,
    });

    if (!sigCheck.valid) {
      await logSecurityEvent({
        action: 'QICARD_WEBHOOK_SIGNATURE_REJECTED',
        targetType: 'payment_webhook',
        targetId: referenceId || 'unknown',
        ipAddress: getClientIp(req),
        severity: 'security',
        details: `رفض إشعار Webhook غير موقّع أو غير صالح (${sigCheck.reason})`,
      });
      return res.status(401).json({ error: 'Invalid or missing webhook signature.' });
    }

    const eventHash = crypto
      .createHash('sha256')
      .update(rawBody!)
      .digest('hex');

    // Strict idempotency guard: ignore exact duplicate webhook deliveries
    const insertedEvents = await db
      .insert(paymentWebhookEvents)
      .values({
        provider: 'qicard',
        eventHash,
        referenceId,
        externalPaymentId,
        status: normalizedStatus,
        signatureValid: true,
        processed: false,
        payloadSummary: safeSummary,
      })
      .onConflictDoNothing({ target: paymentWebhookEvents.eventHash })
      .returning();

    if (insertedEvents.length === 0) {
      return res.status(200).json({ received: true, duplicate: true });
    }

    const eventRow = insertedEvents[0];

    if (!referenceId) {
      await db
        .update(paymentWebhookEvents)
        .set({ processed: true })
        .where(eq(paymentWebhookEvents.id, eventRow.id));
      return res.status(200).json({ received: true, ignored: 'missing_reference_id' });
    }

    const paidAmount =
      body.amount !== undefined && Number.isFinite(Number(body.amount)) ? Number(body.amount) : null;
    const paidCurrency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : null;

    if (normalizedStatus === 'paid') {
      await activateSubscriptionFromConfirmedPayment({
        referenceId,
        gatewayPaymentId: externalPaymentId,
        paidAmount,
        paidCurrency,
        source: 'webhook',
        actorIp: getClientIp(req),
      });
    } else if (['failed', 'cancelled', 'expired', 'refunded'].includes(normalizedStatus)) {
      const [existing] = await db
        .select()
        .from(payments)
        .where(eq(payments.referenceId, referenceId))
        .limit(1);

      if (existing && existing.status !== 'paid') {
        const failureReason =
          typeof body.failureReason === 'string'
            ? body.failureReason.slice(0, 240)
            : typeof body.message === 'string'
            ? body.message.slice(0, 240)
            : `إشعار البوابة: ${rawStatus || normalizedStatus}`;

        await db
          .update(payments)
          .set({
            status: normalizedStatus,
            gatewayPaymentId: externalPaymentId || existing.gatewayPaymentId,
            failureReason,
            updatedAt: new Date(),
          })
          .where(eq(payments.id, existing.id));

        await logSecurityEvent({
          actorUserId: existing.userId,
          action: 'PAYMENT_NON_SUCCESS_WEBHOOK',
          targetType: 'payment',
          targetId: referenceId,
          ipAddress: getClientIp(req),
          severity: 'info',
          details: `تحديث حالة الدفع إلى ${normalizedStatus}`,
        });
      }
    }

    await db
      .update(paymentWebhookEvents)
      .set({ processed: true })
      .where(eq(paymentWebhookEvents.id, eventRow.id));

    return res.status(200).json({ received: true });
  } catch (err) {
    console.error('POST /api/payments/qicard/webhook error:', err);
    return res.status(500).json({ error: 'Webhook processing error.' });
  }
});

// POST /api/payments/subscription/cancel-renewal — Cancel auto-renewal without cutting paid period short
paymentRouter.post('/subscription/cancel-renewal', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const [activeSub] = await db
      .select()
      .from(userSubscriptions)
      .where(and(eq(userSubscriptions.userId, user.id), eq(userSubscriptions.status, 'active')))
      .orderBy(desc(userSubscriptions.expiresAt))
      .limit(1);

    if (!activeSub || activeSub.planTier === 'free') {
      return res.status(400).json({ error: 'لا يوجد اشتراك مدفوع نشط حالياً لإلغاء تجديده.' });
    }

    const [updated] = await db
      .update(userSubscriptions)
      .set({
        autoRenew: false,
        cancelAtPeriodEnd: true,
        updatedAt: new Date(),
      })
      .where(eq(userSubscriptions.id, activeSub.id))
      .returning();

    await logSecurityEvent({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'SUBSCRIPTION_RENEWAL_CANCELLED',
      targetType: 'subscription',
      targetId: String(activeSub.id),
      ipAddress: getClientIp(req),
      severity: 'info',
      details: `إلغاء التجديد التلقائي لباقة ${activeSub.planTier} (تنتهي في ${activeSub.expiresAt.toISOString()})`,
    });

    return res.json({
      subscription: updated,
      message: 'تم إيقاف التجديد التلقائي بنجاح. ستبقى باقتك فعّالة حتى تاريخ انتهائها الحالي.',
    });
  } catch (err) {
    console.error('Cancel renewal error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث إعدادات التجديد حالياً.' });
  }
});
