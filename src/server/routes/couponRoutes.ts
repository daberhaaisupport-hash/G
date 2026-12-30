import { Router, type Response } from 'express';
import { z } from 'zod';
import { requireAdmin, requireAuth, type AuthRequest } from '../authMiddleware.ts';
import { ensurePlatformSeeded } from '../bootstrap.ts';
import { createRateLimitMiddleware, getClientIp } from '../security.ts';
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
} from '../couponService.ts';

export const couponRouter = Router();
const couponRateLimit = createRateLimitMiddleware('api');

function handleCouponError(res: Response, err: unknown, fallbackAr: string) {
  if (err instanceof CouponServiceError) {
    return res.status(err.status).json({
      error: err.message,
      errorEn: err.messageEn,
      code: err.code,
      ...(err.details || {}),
    });
  }
  console.error('[CouponRoutes] Unexpected error:', err);
  return res.status(500).json({ error: fallbackAr, code: 'COUPON_INTERNAL_ERROR' });
}

const adminCouponPayloadSchema = z.object({
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().max(120).optional().default(''),
  discountType: z.enum(['percentage', 'fixed']),
  discountValue: z.union([z.number(), z.string()]),
  discountCurrency: z.string().trim().min(3).max(3).optional().default('USD'),
  applicablePlans: z.array(z.string()).default(['all']),
  startsAt: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
  maxTotalUses: z.union([z.number(), z.string(), z.null()]).optional(),
  maxUsesPerUser: z.coerce.number().int().min(1).max(1000).optional().default(1),
  singleUse: z.boolean().optional().default(false),
  scope: z.enum(['public', 'user']).optional().default('public'),
  assignedUserEmail: z.string().trim().nullable().optional(),
  minPurchaseAmount: z.union([z.number(), z.string()]).optional().default(0),
  minPurchaseCurrency: z.string().trim().min(3).max(3).optional().default('USD'),
  isActive: z.boolean().optional().default(true),
  stackableWithOtherOffers: z.boolean().optional().default(false),
});

// ============================================================
// USER ENDPOINTS (Strictly Authenticated)
// ============================================================

// POST /api/coupons/validate — Server-side read-only coupon preview & price breakdown
couponRouter.post('/validate', requireAuth, couponRateLimit, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const parsed = z
      .object({
        code: z.string().trim().min(1).max(40),
        tierKey: z.enum(['basic', 'pro', 'ultra']).nullable().optional(),
        durationPreset: z.enum(['1m', '3m', '6m', '1y']).default('1m'),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: 'يرجى إدخال كود خصم ومدة اشتراك صالحة.',
        errorEn: 'Please provide a valid coupon code and duration.',
        code: 'INVALID_REQUEST',
      });
    }

    const result = await validateCouponForUserPreview(req.dbUser!.id, {
      code: parsed.data.code,
      tierKey: parsed.data.tierKey ?? null,
      durationPreset: parsed.data.durationPreset,
      ipAddress: getClientIp(req),
    });

    res.setHeader('Cache-Control', 'no-store');
    return res.json(result);
  } catch (err) {
    return handleCouponError(res, err, 'تعذّر التحقق من كود الخصم حالياً.');
  }
});

// ============================================================
// ADMIN ENDPOINTS (Strictly requireAuth + requireAdmin)
// ============================================================

couponRouter.get('/admin/stats', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const data = await adminGetCouponStats();
    res.setHeader('Cache-Control', 'no-store');
    return res.json(data);
  } catch (err) {
    return handleCouponError(res, err, 'تعذّر تحميل إحصائيات أكواد الخصم.');
  }
});

couponRouter.get('/admin/list', requireAuth, requireAdmin, async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 100;
    const data = await adminListCoupons({
      search,
      status,
      limit: Number.isFinite(limit) ? limit : 100,
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json(data);
  } catch (err) {
    return handleCouponError(res, err, 'تعذّر تحميل قائمة أكواد الخصم.');
  }
});

couponRouter.post('/admin/generate-code', requireAuth, requireAdmin, couponRateLimit, async (req, res) => {
  try {
    const parsed = z
      .object({ prefix: z.string().trim().max(12).optional() })
      .safeParse(req.body || {});
    const code = await generateUniqueCouponCode(parsed.success ? parsed.data.prefix : 'DAB');
    return res.json({ code });
  } catch (err) {
    return handleCouponError(res, err, 'تعذّر توليد كود عشوائي.');
  }
});

couponRouter.post('/admin/create', requireAuth, requireAdmin, couponRateLimit, async (req: AuthRequest, res) => {
  try {
    const parsed = adminCouponPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'بيانات كود الخصم غير مكتملة أو غير صالحة.',
        code: 'INVALID_COUPON_PAYLOAD',
      });
    }

    const coupon = await adminCreateCoupon(
      { id: req.dbUser!.id, email: req.dbUser!.email },
      {
        ...parsed.data,
        maxTotalUses:
          parsed.data.maxTotalUses === null ||
          parsed.data.maxTotalUses === undefined ||
          parsed.data.maxTotalUses === ''
            ? null
            : Number(parsed.data.maxTotalUses),
      },
      getClientIp(req)
    );

    return res.status(201).json({
      ok: true,
      coupon,
      message: `تم إنشاء كود الخصم ${coupon.code} بنجاح.`,
    });
  } catch (err) {
    return handleCouponError(res, err, 'تعذّر إنشاء كود الخصم.');
  }
});

couponRouter.patch('/admin/:id', requireAuth, requireAdmin, couponRateLimit, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'معرّف الكود غير صالح.' });
    }
    const parsed = adminCouponPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'بيانات تعديل كود الخصم غير صالحة.',
        code: 'INVALID_COUPON_PAYLOAD',
      });
    }

    const coupon = await adminUpdateCoupon(
      { id: req.dbUser!.id, email: req.dbUser!.email },
      id,
      {
        ...parsed.data,
        maxTotalUses:
          parsed.data.maxTotalUses === null ||
          parsed.data.maxTotalUses === undefined ||
          parsed.data.maxTotalUses === ''
            ? null
            : Number(parsed.data.maxTotalUses),
      },
      getClientIp(req)
    );

    return res.json({
      ok: true,
      coupon,
      message: `تم تحديث إعدادات كود الخصم ${coupon.code} بنجاح.`,
    });
  } catch (err) {
    return handleCouponError(res, err, 'تعذّر تعديل كود الخصم.');
  }
});

couponRouter.patch('/admin/:id/toggle', requireAuth, requireAdmin, couponRateLimit, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'معرّف الكود غير صالح.' });
    }
    const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'قيمة الحالة غير صالحة.' });
    }

    const coupon = await adminToggleCouponActive(
      { id: req.dbUser!.id, email: req.dbUser!.email },
      id,
      parsed.data.isActive,
      getClientIp(req)
    );
    return res.json({
      ok: true,
      coupon,
      message: parsed.data.isActive
        ? `تم تفعيل كود الخصم ${coupon.code}.`
        : `تم تعطيل كود الخصم ${coupon.code}.`,
    });
  } catch (err) {
    return handleCouponError(res, err, 'تعذّر تغيير حالة كود الخصم.');
  }
});

couponRouter.delete('/admin/:id', requireAuth, requireAdmin, couponRateLimit, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'معرّف الكود غير صالح.' });
    }

    const result = await adminSoftDeleteCoupon(
      { id: req.dbUser!.id, email: req.dbUser!.email },
      id,
      getClientIp(req)
    );
    return res.json({
      ...result,
      message: `تم حذف كود الخصم ${result.code} من لوحة الإدارة مع الاحتفاظ الكامل بسجلات الاستخدام المالية.`,
    });
  } catch (err) {
    return handleCouponError(res, err, 'تعذّر حذف كود الخصم.');
  }
});

couponRouter.get('/admin/redemptions', requireAuth, requireAdmin, async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    const couponIdRaw = typeof req.query.couponId === 'string' ? Number(req.query.couponId) : undefined;
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 120;

    const data = await adminListCouponRedemptions({
      search,
      status,
      couponId: couponIdRaw && Number.isInteger(couponIdRaw) ? couponIdRaw : undefined,
      limit: Number.isFinite(limit) ? limit : 120,
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.json(data);
  } catch (err) {
    return handleCouponError(res, err, 'تعذّر تحميل سجل استخدام أكواد الخصم.');
  }
});

couponRouter.get('/admin/audit-logs', requireAuth, requireAdmin, async (req, res) => {
  try {
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 100;
    const data = await adminListCouponAuditLogs(Number.isFinite(limit) ? limit : 100);
    res.setHeader('Cache-Control', 'no-store');
    return res.json(data);
  } catch (err) {
    return handleCouponError(res, err, 'تعذّر تحميل سجل تدقيق أكواد الخصم.');
  }
});

couponRouter.get('/admin/export-csv', requireAuth, requireAdmin, couponRateLimit, async (req: AuthRequest, res) => {
  try {
    const csv = await adminExportCouponsCsv(
      { id: req.dbUser!.id, email: req.dbUser!.email },
      getClientIp(req)
    );
    const filename = `daberha-coupons-report-${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(csv);
  } catch (err) {
    return handleCouponError(res, err, 'تعذّر تصدير تقرير CSV.');
  }
});
