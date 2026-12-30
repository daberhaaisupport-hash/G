import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin, requireAuth, type AuthRequest } from '../authMiddleware.ts';
import { getClientIp } from '../security.ts';
import {
  adminExportDailyStreakHistoryCsv,
  adminGetDailyStreakOverview,
  adminIssueGiftCardForApprovedStreakRequest,
  adminListDailyStreakAuditLogs,
  adminListDailyStreakRequests,
  adminListEligibleStreakUsers,
  adminReviewDailyStreakRequest,
  adminUpdateDailyStreakConfig,
  claimDailyStreakRewardForUser,
  DailyStreakServiceError,
  getPublicDailyStreakConfig,
  getUserDailyStreakSummary,
  performDailyCheckInForUser,
} from '../dailyStreakService.ts';

export const dailyStreakRouter = Router();

function handleRouteError(res: import('express').Response, err: unknown, fallbackAr: string) {
  if (err instanceof DailyStreakServiceError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    });
  }
  console.error('[DailyStreakRoutes] Unexpected error:', err);
  return res.status(500).json({ error: fallbackAr });
}

// ============================================================
// PUBLIC GUEST CONFIG ROUTE (Zero user/private data exposed)
// ============================================================

dailyStreakRouter.get('/public-config', async (_req, res) => {
  try {
    const config = await getPublicDailyStreakConfig();
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ config });
  } catch (err) {
    return handleRouteError(res, err, 'تعذّر تحميل إعدادات المكافآت اليومية.');
  }
});

// ============================================================
// USER ROUTES (Strictly authenticated; client timestamps ignored)
// ============================================================

/**
 * POST /api/daily-streak/check-in
 * Invoked by the mandatory Daily Streak screen on every fresh app opening for logged-in users.
 * Records today's check-in once per server day and returns alreadyCheckedInToday=true on repeat visits.
 */
dailyStreakRouter.post('/check-in', requireAuth, async (req: AuthRequest, res) => {
  try {
    const result = await performDailyCheckInForUser(req.dbUser!.id, {
      ipAddress: getClientIp(req),
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json(result);
  } catch (err) {
    return handleRouteError(res, err, 'تعذّر التحقق من تسجيل الدخول اليومي.');
  }
});

/**
 * GET /api/daily-streak/me
 * Records today's verified server-side daily login window & returns streak state,
 * progress, reward configuration, eligibility, and request history.
 * Never exposes unissued gift codes.
 */
dailyStreakRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const summary = await getUserDailyStreakSummary(req.dbUser!.id, {
      recordTodayLogin: true,
      source: 'server_session',
      ipAddress: getClientIp(req),
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json(summary);
  } catch (err) {
    return handleRouteError(res, err, 'تعذّر تحميل بيانات مكافآت الدخول اليومي.');
  }
});

/**
 * POST /api/daily-streak/claim
 * Atomically submits a reward claim for the current qualifying streak cycle.
 * Ignores any client-supplied streak count, amount, currency, or timestamp.
 * NEVER generates a gift code or credits wallet automatically.
 */
dailyStreakRouter.post('/claim', requireAuth, async (req: AuthRequest, res) => {
  try {
    const idempotencyHeader =
      typeof req.headers['idempotency-key'] === 'string'
        ? req.headers['idempotency-key']
        : undefined;

    const result = await claimDailyStreakRewardForUser(req.dbUser!.id, {
      idempotencyKey: idempotencyHeader,
      ipAddress: getClientIp(req),
    });

    const summary = await getUserDailyStreakSummary(req.dbUser!.id, {
      recordTodayLogin: false,
    });

    return res.status(result.idempotentReplay ? 200 : 201).json({
      ok: true,
      idempotentReplay: result.idempotentReplay,
      referenceId: result.request.referenceId,
      status: result.request.status,
      summary,
    });
  } catch (err) {
    return handleRouteError(res, err, 'تعذّر إرسال طلب مكافأة الدخول اليومي.');
  }
});

// ============================================================
// ADMIN ROUTES — DAILY STREAK REWARDS MANAGEMENT (RBAC enforced)
// ============================================================

dailyStreakRouter.get('/admin/overview', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const overview = await adminGetDailyStreakOverview();
    res.setHeader('Cache-Control', 'no-store');
    return res.json(overview);
  } catch (err) {
    return handleRouteError(res, err, 'تعذّر تحميل لوحة إدارة مكافآت الدخول اليومي.');
  }
});

const updateConfigSchema = z.object({
  isEnabled: z.boolean().optional(),
  requiredDays: z.coerce.number().int().min(1).max(365).optional(),
  rewardAmount: z.union([z.number().positive(), z.string().min(1).max(32)]).optional(),
  rewardCurrency: z.string().min(3).max(3).optional(),
  giftCodeExpiryDays: z.coerce.number().int().min(1).max(3650).optional(),
  serverTimezone: z.string().min(2).max(80).optional(),
  tiktokHandle: z.string().min(2).max(60).optional(),
  tiktokProfileUrl: z.string().url().max(240).optional(),
});

dailyStreakRouter.patch('/admin/config', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const parsed = updateConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'قيم إعدادات نظام المكافآت اليومية غير صالحة.',
        details: parsed.error.flatten(),
      });
    }

    const updated = await adminUpdateDailyStreakConfig(
      {
        id: req.dbUser!.id,
        email: req.dbUser!.email,
        ipAddress: getClientIp(req),
      },
      parsed.data
    );
    const overview = await adminGetDailyStreakOverview();
    return res.json({ ok: true, config: updated, overview });
  } catch (err) {
    return handleRouteError(res, err, 'تعذّر حفظ إعدادات نظام المكافآت اليومية.');
  }
});

dailyStreakRouter.get('/admin/eligible-users', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const usersList = await adminListEligibleStreakUsers();
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ users: usersList });
  } catch (err) {
    return handleRouteError(res, err, 'تعذّر جلب قائمة المستخدمين المؤهلين.');
  }
});

dailyStreakRouter.get('/admin/requests', requireAuth, requireAdmin, async (req, res) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const requests = await adminListDailyStreakRequests({ status, search });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ requests });
  } catch (err) {
    return handleRouteError(res, err, 'تعذّر جلب طلبات مكافآت الدخول اليومي.');
  }
});

const reviewSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().max(400).optional().nullable(),
  rejectionReason: z.string().max(400).optional().nullable(),
});

dailyStreakRouter.post(
  '/admin/requests/:id/review',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      const requestId = Number(req.params.id);
      if (!Number.isInteger(requestId) || requestId <= 0) {
        return res.status(400).json({ error: 'معرّف الطلب غير صالح.' });
      }
      const parsed = reviewSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'بيانات قرار المراجعة غير صالحة.' });
      }

      const updated = await adminReviewDailyStreakRequest(
        {
          id: req.dbUser!.id,
          email: req.dbUser!.email,
          ipAddress: getClientIp(req),
        },
        requestId,
        parsed.data
      );

      return res.json({ ok: true, request: updated });
    } catch (err) {
      return handleRouteError(res, err, 'تعذّر تنفيذ قرار مراجعة الطلب.');
    }
  }
);

dailyStreakRouter.post(
  '/admin/requests/:id/issue-gift-card',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      const requestId = Number(req.params.id);
      if (!Number.isInteger(requestId) || requestId <= 0) {
        return res.status(400).json({ error: 'معرّف الطلب غير صالح.' });
      }

      const issued = await adminIssueGiftCardForApprovedStreakRequest(
        {
          id: req.dbUser!.id,
          email: req.dbUser!.email,
          ipAddress: getClientIp(req),
        },
        requestId
      );

      return res.status(201).json({
        ok: true,
        request: issued.request,
        giftCard: {
          id: issued.giftCard.id,
          code: issued.giftCard.code,
          valueAmount: issued.giftCard.valueAmount,
          currency: issued.giftCard.currency,
          valueUsdCents: issued.giftCard.valueUsdCents,
          expiresAt: issued.giftCard.expiresAt,
        },
      });
    } catch (err) {
      return handleRouteError(res, err, 'تعذّر إصدار بطاقة الهدية للطلب المعتمد.');
    }
  }
);

dailyStreakRouter.get('/admin/audit-logs', requireAuth, requireAdmin, async (req, res) => {
  try {
    const eventType = typeof req.query.eventType === 'string' ? req.query.eventType : undefined;
    const logs = await adminListDailyStreakAuditLogs({ eventType });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ logs });
  } catch (err) {
    return handleRouteError(res, err, 'تعذّر جلب سجل التدقيق.');
  }
});

dailyStreakRouter.get('/admin/export.csv', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const csv = await adminExportDailyStreakHistoryCsv({
      id: req.dbUser!.id,
      email: req.dbUser!.email,
      ipAddress: getClientIp(req),
    });
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="daberha-daily-streak-rewards-${stamp}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(csv);
  } catch (err) {
    return handleRouteError(res, err, 'تعذّر تصدير سجل مكافآت الدخول اليومي.');
  }
});
