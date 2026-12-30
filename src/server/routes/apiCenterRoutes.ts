/**
 * DABERHA AI API CENTER – Developer Portal & Admin Management Routes
 *
 * Mounted at /api/api-center:
 * - Public:  GET /public-catalog, GET /models
 * - User:    GET /overview, GET /keys, POST /keys, POST /keys/:id/revoke, DELETE /keys/:id,
 *            POST /keys/revoke-all, GET /history
 * - Admin:   GET /admin/overview, PATCH /admin/plan-limits/:planTier,
 *            PATCH /admin/models/:modelSlug, POST /admin/keys/:id/revoke,
 *            POST /admin/users/:userId/suspend
 */

import express from 'express';
import { API_PLAN_ORDER, resolvePublicApiBaseUrl } from '../../utils/apiCenterLogic.ts';
import {
  adminRevokeApiKey,
  adminSetUserApiSuspension,
  adminUpdateApiModelConfig,
  adminUpdateApiPlanLimit,
  createUserApiKey,
  deleteUnusedUserApiKey,
  getAdminApiCenterOverview,
  getAllApiPlanLimits,
  getAvailableApiModels,
  getDeveloperPortalOverview,
  getDeveloperRequestHistory,
  listUserApiKeys,
  revokeAllUserApiKeys,
  revokeUserApiKey,
} from '../apiCenterService.ts';
import {
  optionalAuth,
  requireAdmin,
  requireAuth,
  type AuthRequest,
} from '../authMiddleware.ts';
import { createRateLimitMiddleware, getClientIp } from '../security.ts';

export const apiCenterRouter = express.Router();

apiCenterRouter.use(createRateLimitMiddleware('api'));

apiCenterRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  next();
});

function getGatewayInfoForRequest(req: express.Request) {
  const host = req.get('host');
  const currentOrigin = host ? `${req.protocol}://${host}` : process.env.APP_URL || '';
  return resolvePublicApiBaseUrl({
    configuredPublicApiUrl: process.env.PUBLIC_API_BASE_URL || '',
    currentOrigin,
  });
}

/**
 * GET /api/api-center/public-catalog
 * Publicly readable plan limits table and available verified free models for documentation/landing.
 */
apiCenterRouter.get('/public-catalog', async (req, res) => {
  try {
    const [plansMap, models] = await Promise.all([
      getAllApiPlanLimits(false),
      getAvailableApiModels(false),
    ]);
    return res.json({
      planLimitsTable: API_PLAN_ORDER.map((t) => plansMap[t]),
      models,
      timezone: 'Asia/Baghdad',
      apiGateway: getGatewayInfoForRequest(req),
    });
  } catch (err) {
    console.error('Failed to load API Center public catalog:', err);
    return res.status(500).json({ error: 'تعذّر تحميل بيانات مركز المطورين حالياً.' });
  }
});

/**
 * GET /api/api-center/models
 */
apiCenterRouter.get('/models', optionalAuth, async (_req, res) => {
  try {
    const models = await getAvailableApiModels(false);
    return res.json({ models });
  } catch (err) {
    console.error('Failed to load API models:', err);
    return res.status(500).json({ error: 'تعذّر تحميل قائمة النماذج المجانية المتاحة.' });
  }
});

/**
 * GET /api/api-center/overview
 */
apiCenterRouter.get('/overview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const data = await getDeveloperPortalOverview(req.dbUser!);
    return res.json({
      ...data,
      apiGateway: getGatewayInfoForRequest(req),
    });
  } catch (err) {
    console.error('Failed to load developer overview:', err);
    return res.status(500).json({ error: 'تعذّر تحميل لوحة المطور.' });
  }
});

/**
 * GET /api/api-center/keys
 */
apiCenterRouter.get('/keys', requireAuth, async (req: AuthRequest, res) => {
  try {
    const keys = await listUserApiKeys(req.dbUser!.id);
    return res.json({ keys });
  } catch (err) {
    console.error('Failed to list user API keys:', err);
    return res.status(500).json({ error: 'تعذّر تحميل مفاتيح API الخاصة بك.' });
  }
});

/**
 * POST /api/api-center/keys
 */
apiCenterRouter.post('/keys', requireAuth, async (req: AuthRequest, res) => {
  try {
    const result = await createUserApiKey({
      user: req.dbUser!,
      name: req.body?.name,
      ipAddress: getClientIp(req),
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.status(201).json({
      key: result.key,
      rawKey: result.rawKey,
      entitlement: result.entitlement,
      warningAr:
        'احفظ هذا المفتاح الآن في مكان آمن. لن يتم عرضه مجدداً بعد إغلاق هذه النافذة ولا يتم تخزينه كنص مكشوف.',
      warningEn:
        'Copy and store this API key securely now. It will never be displayed again and is stored only as a cryptographic hash.',
    });
  } catch (err) {
    console.error('Failed to create API key:', err);
    return res.status(500).json({ error: 'تعذّر إنشاء مفتاح API جديد.' });
  }
});

/**
 * POST /api/api-center/keys/revoke-all
 */
apiCenterRouter.post('/keys/revoke-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    const result = await revokeAllUserApiKeys({
      user: req.dbUser!,
      ipAddress: getClientIp(req),
    });
    return res.json(result);
  } catch (err) {
    console.error('Failed to revoke all API keys:', err);
    return res.status(500).json({ error: 'تعذّر إلغاء جميع المفاتيح.' });
  }
});

/**
 * POST /api/api-center/keys/:id/revoke
 */
apiCenterRouter.post('/keys/:id/revoke', requireAuth, async (req: AuthRequest, res) => {
  const keyId = Number(req.params.id);
  if (!Number.isInteger(keyId) || keyId <= 0) {
    return res.status(400).json({ error: 'معرّف المفتاح غير صالح.' });
  }
  try {
    const result = await revokeUserApiKey({
      user: req.dbUser!,
      keyId,
      ipAddress: getClientIp(req),
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ key: result.key });
  } catch (err) {
    console.error('Failed to revoke API key:', err);
    return res.status(500).json({ error: 'تعذّر إلغاء المفتاح.' });
  }
});

/**
 * DELETE /api/api-center/keys/:id
 */
apiCenterRouter.delete('/keys/:id', requireAuth, async (req: AuthRequest, res) => {
  const keyId = Number(req.params.id);
  if (!Number.isInteger(keyId) || keyId <= 0) {
    return res.status(400).json({ error: 'معرّف المفتاح غير صالح.' });
  }
  try {
    const result = await deleteUnusedUserApiKey({
      user: req.dbUser!,
      keyId,
      ipAddress: getClientIp(req),
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('Failed to delete API key:', err);
    return res.status(500).json({ error: 'تعذّر حذف المفتاح.' });
  }
});

/**
 * GET /api/api-center/history
 */
apiCenterRouter.get('/history', requireAuth, async (req: AuthRequest, res) => {
  try {
    const limit = Number(req.query.limit) || 50;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : undefined;
    const history = await getDeveloperRequestHistory({
      userId: req.dbUser!.id,
      limit,
      statusFilter,
    });
    return res.json({ history });
  } catch (err) {
    console.error('Failed to load API request history:', err);
    return res.status(500).json({ error: 'تعذّر تحميل سجل طلبات API.' });
  }
});

// =========================================================================
// ADMIN API CENTER ROUTES (strictly requireAuth + requireAdmin)
// =========================================================================

apiCenterRouter.get('/admin/overview', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const overview = await getAdminApiCenterOverview();
    return res.json(overview);
  } catch (err) {
    console.error('Failed to load Admin API Center overview:', err);
    return res.status(500).json({ error: 'تعذّر تحميل إحصائيات إدارة API.' });
  }
});

apiCenterRouter.patch(
  '/admin/plan-limits/:planTier',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    const planTier = String(req.params.planTier || '');
    const maxKeys = Number(req.body?.maxKeys);
    const dailyRequestLimit = Number(req.body?.dailyRequestLimit);
    const rpmLimit = req.body?.rpmLimit !== undefined ? Number(req.body.rpmLimit) : undefined;

    if (!Number.isFinite(maxKeys) || maxKeys < 0 || !Number.isFinite(dailyRequestLimit) || dailyRequestLimit < 0) {
      return res.status(400).json({ error: 'يرجى إدخال أرقام صحيحة لعدد المفاتيح والحد اليومي.' });
    }

    try {
      const updated = await adminUpdateApiPlanLimit({
        admin: req.dbUser!,
        planTier,
        maxKeys,
        dailyRequestLimit,
        rpmLimit: rpmLimit !== undefined && Number.isFinite(rpmLimit) ? rpmLimit : undefined,
        ipAddress: getClientIp(req),
      });
      return res.json(updated);
    } catch (err) {
      console.error('Failed to update API plan limits:', err);
      return res.status(500).json({ error: 'تعذّر تحديث حدود الباقة.' });
    }
  }
);

apiCenterRouter.patch(
  '/admin/models/:modelSlug',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    const modelSlug = String(req.params.modelSlug || '');
    try {
      const result = await adminUpdateApiModelConfig({
        admin: req.dbUser!,
        modelSlug,
        isEnabled: req.body?.isEnabled,
        isFreeVerified: req.body?.isFreeVerified,
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('Failed to update API model config:', err);
      return res.status(500).json({ error: 'تعذّر تحديث إعداد النموذج.' });
    }
  }
);

apiCenterRouter.post(
  '/admin/keys/:id/revoke',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    const keyId = Number(req.params.id);
    if (!Number.isInteger(keyId) || keyId <= 0) {
      return res.status(400).json({ error: 'معرّف المفتاح غير صالح.' });
    }
    try {
      const result = await adminRevokeApiKey({
        admin: req.dbUser!,
        keyId,
        reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('Failed to admin-revoke API key:', err);
      return res.status(500).json({ error: 'تعذّر تعطيل المفتاح.' });
    }
  }
);

apiCenterRouter.post(
  '/admin/users/:userId/suspend',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    const targetUserId = Number(req.params.userId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return res.status(400).json({ error: 'معرّف المستخدم غير صالح.' });
    }
    try {
      const result = await adminSetUserApiSuspension({
        admin: req.dbUser!,
        targetUserId,
        suspended: Boolean(req.body?.suspended),
        reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('Failed to toggle user API suspension:', err);
      return res.status(500).json({ error: 'تعذّر تحديث حالة صلاحية API للحساب.' });
    }
  }
);
