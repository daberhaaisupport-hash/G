import { Router } from 'express';
import {
  getAdminSmartLinkOverview,
  getPublicSmartLinkRuntimeConfig,
  recordSmartLinkClick,
  resetSmartLinkAnalytics,
  triggerSmartLinkEmergencyDisable,
  updateSmartLinkConfig,
  type UpdateSmartLinkConfigInput,
} from '../smartLinkService.ts';
import {
  isValidSmartLinkPageKey,
  type SmartLinkInteractionRecord,
} from '../../utils/smartLinkPolicy.ts';
import { optionalAuth, requireAdmin, requireAuth, type AuthRequest } from '../authMiddleware.ts';
import { createRateLimitMiddleware, getClientIp } from '../security.ts';

export const smartLinkRouter = Router();

const VALID_DEVICE_TYPES: readonly SmartLinkInteractionRecord['deviceType'][] = [
  'desktop',
  'tablet',
  'mobile',
  'tv',
] as const;

/**
 * GET /api/smartlink/config
 * Public read-only runtime configuration (never exposes admin identity or inactive URLs).
 */
smartLinkRouter.get('/config', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const payload = await getPublicSmartLinkRuntimeConfig(req.dbUser?.planTier ?? 'free');
    res.setHeader('Cache-Control', 'no-store');
    return res.json(payload);
  } catch (err) {
    console.error('GET /api/smartlink/config error:', err);
    return res.status(500).json({ error: 'تعذر تحميل إعدادات Smart Link.' });
  }
});

/**
 * POST /api/smartlink/click
 * Rate-limited beacon recording legitimate user-initiated Smart Link clicks only.
 * Enforces server-side page allowlist, active status check, and 60s duplicate suppression.
 */
smartLinkRouter.post('/click', createRateLimitMiddleware('api'), async (req, res) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const pageKey = body.pageKey;
    const routePath = typeof body.routePath === 'string' ? body.routePath.trim() : '/';
    const userInitiated = body.userInitiated === true;
    const rawDevice = typeof body.deviceType === 'string' ? body.deviceType.trim().toLowerCase() : 'desktop';
    const deviceType: SmartLinkInteractionRecord['deviceType'] = (
      VALID_DEVICE_TYPES as readonly string[]
    ).includes(rawDevice)
      ? (rawDevice as SmartLinkInteractionRecord['deviceType'])
      : 'desktop';

    if (!userInitiated || !isValidSmartLinkPageKey(pageKey)) {
      return res.status(400).json({ error: 'بيانات تفاعل الإعلان غير صالحة.' });
    }

    const result = await recordSmartLinkClick({
      pageKey,
      routePath,
      deviceType,
      ipAddress: getClientIp(req),
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '',
    });

    if (!result.ok) {
      return res.status(409).json({ ok: false, reason: result.reason });
    }

    return res.status(202).json({ ok: true, status: result.status });
  } catch (err) {
    console.error('POST /api/smartlink/click error:', err);
    return res.status(500).json({ error: 'تعذر تسجيل التفاعل الإعلاني.' });
  }
});

/**
 * GET /api/smartlink/admin/overview
 * Strictly Admin-only (RBAC enforced server-side).
 */
smartLinkRouter.get('/admin/overview', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const overview = await getAdminSmartLinkOverview();
    res.setHeader('Cache-Control', 'no-store');
    return res.json(overview);
  } catch (err) {
    console.error('GET /api/smartlink/admin/overview error:', err);
    return res.status(500).json({ error: 'تعذر تحميل لوحة إدارة Smart Link.' });
  }
});

/**
 * PUT /api/smartlink/admin/config
 * Strictly Admin-only (RBAC enforced server-side). Validates URL, frequency caps, and eligible pages.
 */
smartLinkRouter.put('/admin/config', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const input = (req.body || {}) as UpdateSmartLinkConfigInput;
    const result = await updateSmartLinkConfig(input, {
      userId: req.dbUser!.id,
      email: req.dbUser!.email,
      ipAddress: getClientIp(req),
    });

    if (!result.ok) {
      return res.status(400).json({ error: result.error });
    }

    const overview = await getAdminSmartLinkOverview();
    return res.json({ ok: true, ...overview });
  } catch (err) {
    console.error('PUT /api/smartlink/admin/config error:', err);
    return res.status(500).json({ error: 'تعذر حفظ إعدادات Smart Link.' });
  }
});

/**
 * POST /api/smartlink/admin/emergency-disable
 * Strictly Admin-only immediate kill switch.
 */
smartLinkRouter.post(
  '/admin/emergency-disable',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      await triggerSmartLinkEmergencyDisable({
        userId: req.dbUser!.id,
        email: req.dbUser!.email,
        ipAddress: getClientIp(req),
        reason: typeof body.reason === 'string' ? body.reason : undefined,
      });
      const overview = await getAdminSmartLinkOverview();
      return res.json({ ok: true, ...overview });
    } catch (err) {
      console.error('POST /api/smartlink/admin/emergency-disable error:', err);
      return res.status(500).json({ error: 'تعذر تنفيذ الإيقاف الطارئ لـ Smart Link.' });
    }
  }
);

/**
 * POST /api/smartlink/admin/reset-analytics
 * Strictly Admin-only analytics counter reset.
 */
smartLinkRouter.post(
  '/admin/reset-analytics',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      await resetSmartLinkAnalytics({
        userId: req.dbUser!.id,
        email: req.dbUser!.email,
        ipAddress: getClientIp(req),
      });
      const overview = await getAdminSmartLinkOverview();
      return res.json({ ok: true, ...overview });
    } catch (err) {
      console.error('POST /api/smartlink/admin/reset-analytics error:', err);
      return res.status(500).json({ error: 'تعذر تصفير إحصاءات Smart Link.' });
    }
  }
);
