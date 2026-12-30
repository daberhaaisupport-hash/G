import { Router } from 'express';
import { and, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { subscriptionPlans, usageLogs } from '../../db/schema.ts';
import {
  DURATION_PRESETS,
  OFFICIAL_TIKTOK_HANDLE,
  parsePlanEntitlements,
} from '../../utils/manualSubscriptionLogic.ts';
import { normalizeTierKey } from '../../utils/subscriptionLogic.ts';
import { requireAuth, type AuthRequest } from '../authMiddleware.ts';
import { ensurePlatformSeeded } from '../bootstrap.ts';
import {
  cancelUserManualOrder,
  createManualSubscriptionOrder,
  getSubscriptionOrderForViewer,
  getUserNotificationsList,
  listUserManualOrders,
  markUserNotificationsAsRead,
  submitUserOrderTransferProof,
} from '../manualSubscriptionService.ts';
import { getUserEffectiveEntitlement } from '../payments/subscriptionService.ts';
import { createRateLimitMiddleware, getClientIp } from '../security.ts';

export const subscriptionRouter = Router();
const subRateLimit = createRateLimitMiddleware('api');

// GET /api/subscriptions/me — Authenticated user's live subscription, entitlements, orders & notifications
subscriptionRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const user = req.dbUser!;

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const [entitlement, todayCountRow, orders, notificationsData, activePlans] = await Promise.all([
      getUserEffectiveEntitlement(user.id, user.planTier),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(usageLogs)
        .where(and(eq(usageLogs.userId, user.id), gte(usageLogs.createdAt, startOfDay))),
      listUserManualOrders(user.id, user.email),
      getUserNotificationsList(user.id, 30),
      db
        .select()
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.isActive, true))
        .orderBy(subscriptionPlans.priorityLevel),
    ]);

    const usedToday = todayCountRow[0]?.count ?? 0;
    const dailyLimit = entitlement.planRow?.dailyRequestLimit ?? 25;
    const now = Date.now();
    const remainingDays =
      entitlement.subscription && entitlement.subscription.status === 'active'
        ? Math.max(
            0,
            Math.ceil(
              (new Date(entitlement.subscription.expiresAt).getTime() - now) / (24 * 60 * 60 * 1000)
            )
          )
        : 0;

    return res.json({
      effectiveTier: entitlement.effectiveTier,
      isSuspended: entitlement.isSuspended,
      isExpired: entitlement.isExpired,
      entitlements: entitlement.entitlements,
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
            entitlements: entitlement.entitlements,
          }
        : null,
      subscription: entitlement.subscription
        ? {
            id: entitlement.subscription.id,
            planTier: normalizeTierKey(entitlement.subscription.planTier),
            status: entitlement.subscription.status,
            startsAt: entitlement.subscription.startsAt,
            expiresAt: entitlement.subscription.expiresAt,
            remainingDays,
            source: entitlement.subscription.source,
            pausedAt: entitlement.subscription.pausedAt,
            autoRenew: entitlement.subscription.autoRenew,
            cancelAtPeriodEnd: entitlement.subscription.cancelAtPeriodEnd,
          }
        : null,
      quota: {
        usedToday,
        dailyLimit,
        remainingToday: Math.max(0, dailyLimit - usedToday),
        imageLimitDaily: entitlement.planRow?.imageLimitDaily ?? 5,
        videoLimitDaily: entitlement.planRow?.videoLimitDaily ?? 2,
        maxProjects: entitlement.planRow?.maxProjects ?? 15,
      },
      orders,
      notifications: notificationsData.notifications,
      unreadNotificationCount: notificationsData.unreadCount,
      availablePlans: activePlans.map((p) => ({
        ...p,
        features: (() => {
          try {
            return JSON.parse(p.featuresJson);
          } catch {
            return [];
          }
        })(),
        entitlements: parsePlanEntitlements(p.entitlementsJson, normalizeTierKey(p.tierKey)),
      })),
      durationPresets: DURATION_PRESETS,
      officialTikTokHandle: OFFICIAL_TIKTOK_HANDLE,
    });
  } catch (err) {
    console.error('GET /api/subscriptions/me error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل بيانات الاشتراك والطلبات حالياً.' });
  }
});

// POST /api/subscriptions/orders — Create an immutable manual subscription order (NEVER activates subscription!)
subscriptionRouter.post('/orders', requireAuth, subRateLimit, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const user = req.dbUser!;

    // Note: Intentionally accept ONLY tierKey and durationPreset — NEVER accept client price or status!
    const schema = z.object({
      tierKey: z.enum(['basic', 'pro', 'ultra']),
      durationPreset: z.enum(['1m', '3m', '6m', '1y']).default('1m'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'يرجى اختيار باقة صالحة (Basic أو Pro أو Ultra) ومدة اشتراك صحيحة.',
      });
    }

    const result = await createManualSubscriptionOrder({
      user: { id: user.id, email: user.email, displayName: user.displayName },
      tierKey: parsed.data.tierKey,
      durationPreset: parsed.data.durationPreset,
      ipAddress: getClientIp(req),
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }

    return res.status(201).json({
      order: result.order,
      message:
        'تم إنشاء طلب الاشتراك بنجاح. يرجى التواصل مع حساب TikTok الرسمي وإرسال تفاصيل الطلب؛ لن يُفعَّل الاشتراك إلا بعد تحقق الإدارة من استلام المبلغ.',
    });
  } catch (err) {
    console.error('POST /api/subscriptions/orders error:', err);
    return res.status(500).json({ error: 'تعذّر إنشاء طلب الاشتراك حالياً.' });
  }
});

// GET /api/subscriptions/orders/:orderCode — Owner-only (or admin) order details + Amanat transfer info
subscriptionRouter.get('/orders/:orderCode', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const orderCode = String(req.params.orderCode || '').trim();
    if (!orderCode || orderCode.length > 64) {
      return res.status(400).json({ error: 'رقم الطلب غير صالح.' });
    }

    const result = await getSubscriptionOrderForViewer({
      orderCode,
      viewerUserId: req.dbUser!.id,
      viewerEmail: req.dbUser!.email,
      isAdmin: req.dbUser!.role === 'admin',
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }

    return res.json({ order: result.order });
  } catch (err) {
    console.error('GET /api/subscriptions/orders/:orderCode error:', err);
    return res.status(500).json({ error: 'تعذّر جلب تفاصيل الطلب.' });
  }
});

// POST /api/subscriptions/orders/:orderCode/submit-transfer — Move order to payment_verification ONLY (NEVER activates!)
subscriptionRouter.post(
  '/orders/:orderCode/submit-transfer',
  requireAuth,
  subRateLimit,
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const orderCode = String(req.params.orderCode || '').trim();
      const schema = z.object({
        transferReference: z.string().trim().max(120).optional(),
        userTransferNote: z.string().trim().max(600).optional(),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: 'يرجى التحقق من صحة بيانات مرجع التحويل أو الملاحظة.' });
      }

      const result = await submitUserOrderTransferProof({
        orderCode,
        userId: req.dbUser!.id,
        userEmail: req.dbUser!.email,
        transferReference: parsed.data.transferReference,
        userTransferNote: parsed.data.userTransferNote,
        ipAddress: getClientIp(req),
      });

      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }

      return res.json({
        order: result.order,
        message:
          'تم إرسال إشعار التحويل للإدارة بحالة «بانتظار التحقق من الدفع». سيتم تفعيل اشتراكك فور تأكيد استلام المبلغ.',
      });
    } catch (err) {
      console.error('POST /api/subscriptions/orders/:orderCode/submit-transfer error:', err);
      return res.status(500).json({ error: 'تعذّر تحديث حالة التحويل حالياً.' });
    }
  }
);

// POST /api/subscriptions/orders/:orderCode/cancel — Owner cancels open order
subscriptionRouter.post(
  '/orders/:orderCode/cancel',
  requireAuth,
  subRateLimit,
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const orderCode = String(req.params.orderCode || '').trim();
      const result = await cancelUserManualOrder({
        orderCode,
        userId: req.dbUser!.id,
        userEmail: req.dbUser!.email,
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json({ order: result.order, message: 'تم إلغاء الطلب بنجاح.' });
    } catch (err) {
      console.error('POST /api/subscriptions/orders/:orderCode/cancel error:', err);
      return res.status(500).json({ error: 'تعذّر إلغاء الطلب حالياً.' });
    }
  }
);

// POST /api/subscriptions/notifications/read — Mark notification(s) as read
subscriptionRouter.post('/notifications/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      notificationId: z.number().int().positive().optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    const notifId = parsed.success ? parsed.data.notificationId : undefined;
    await markUserNotificationsAsRead(req.dbUser!.id, notifId);
    const updated = await getUserNotificationsList(req.dbUser!.id, 30);
    return res.json({
      ok: true,
      unreadNotificationCount: updated.unreadCount,
      notifications: updated.notifications,
    });
  } catch (err) {
    console.error('POST /api/subscriptions/notifications/read error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث حالة الإشعارات.' });
  }
});
