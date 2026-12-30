import { Router } from 'express';
import {
  getAdminExtendedAdOverview,
  getPublicExtendedAdRuntimeConfig,
  recordExtendedAdEvent,
  resetExtendedAdAnalytics,
  triggerAllEntriesEmergencyDisable,
  triggerEntryEmergencyDisable,
  updateExtendedAdEntry,
  type UpdateExtendedAdEntryInput,
} from '../adNetworkExtensionService.ts';
import {
  isValidExtendedAdEntryId,
  isValidExtendedAdPlacementKey,
  type ExtendedAdEventRecord,
} from '../../utils/adNetworkExtensionPolicy.ts';
import { optionalAuth, requireAdmin, requireAuth, type AuthRequest } from '../authMiddleware.ts';
import { createRateLimitMiddleware, getClientIp } from '../security.ts';

export const adNetworkExtensionRouter = Router();

const VALID_DEVICE_TYPES: readonly ExtendedAdEventRecord['deviceType'][] = [
  'desktop',
  'tablet',
  'mobile',
  'tv',
] as const;

/**
 * GET /api/ad-network/config
 * Public read-only runtime configuration for the 4 independent extended ad entries.
 * Never exposes admin identity or scriptSrc/placementKey/smartLinkUrl for disabled entries.
 */
adNetworkExtensionRouter.get('/config', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const payload = await getPublicExtendedAdRuntimeConfig(req.dbUser?.planTier ?? 'free');
    res.setHeader('Cache-Control', 'no-store');
    return res.json(payload);
  } catch (err) {
    console.error('GET /api/ad-network/config error:', err);
    return res.status(500).json({ error: 'تعذر تحميل إعدادات شبكة الإعلانات.' });
  }
});

/**
 * POST /api/ad-network/event
 * Rate-limited beacon recording measurable impressions & legitimate user-initiated clicks only.
 * Enforces entry allowlist, placement allowlist, active check, protected-route check, and 60s dedup.
 */
adNetworkExtensionRouter.post('/event', createRateLimitMiddleware('api'), async (req, res) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const entryId = body.entryId;
    const eventType = body.eventType;
    const placementKey = body.placementKey;
    const routePath = typeof body.routePath === 'string' ? body.routePath.trim() : '/';
    const userInitiated = body.userInitiated === true;
    const rawDevice =
      typeof body.deviceType === 'string' ? body.deviceType.trim().toLowerCase() : 'desktop';
    const deviceType: ExtendedAdEventRecord['deviceType'] = (
      VALID_DEVICE_TYPES as readonly string[]
    ).includes(rawDevice)
      ? (rawDevice as ExtendedAdEventRecord['deviceType'])
      : 'desktop';

    if (
      !isValidExtendedAdEntryId(entryId) ||
      !isValidExtendedAdPlacementKey(placementKey) ||
      (eventType !== 'impression' && eventType !== 'click')
    ) {
      return res.status(400).json({ error: 'بيانات الحدث الإعلاني غير صالحة.' });
    }

    // Click events MUST explicitly come from a verified user-initiated gesture
    if (eventType === 'click' && !userInitiated) {
      return res.status(400).json({ error: 'يجب أن يكون النقر ناتجاً عن تفاعل مستخدم متعمّد.' });
    }

    const result = await recordExtendedAdEvent({
      entryId,
      eventType,
      placementKey,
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
    console.error('POST /api/ad-network/event error:', err);
    return res.status(500).json({ error: 'تعذر تسجيل الحدث الإعلاني.' });
  }
});

/**
 * GET /api/ad-network/admin/overview
 * Strictly Admin-only (RBAC enforced server-side).
 */
adNetworkExtensionRouter.get(
  '/admin/overview',
  requireAuth,
  requireAdmin,
  async (_req: AuthRequest, res) => {
    try {
      const overview = await getAdminExtendedAdOverview();
      res.setHeader('Cache-Control', 'no-store');
      return res.json(overview);
    } catch (err) {
      console.error('GET /api/ad-network/admin/overview error:', err);
      return res.status(500).json({ error: 'تعذر تحميل لوحة إدارة الشبكة الإعلانية.' });
    }
  }
);

/**
 * PUT /api/ad-network/admin/entry/:entryId
 * Strictly Admin-only. Updates one of the 4 independent advertising entries.
 */
adNetworkExtensionRouter.put(
  '/admin/entry/:entryId',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      const entryId = req.params.entryId;
      if (!isValidExtendedAdEntryId(entryId)) {
        return res.status(400).json({ error: 'معرّف الوحدة الإعلانية غير صالح.' });
      }

      const input = (req.body || {}) as UpdateExtendedAdEntryInput;
      const result = await updateExtendedAdEntry(entryId, input, {
        userId: req.dbUser!.id,
        email: req.dbUser!.email,
        ipAddress: getClientIp(req),
      });

      if (!result.ok) {
        return res.status(400).json({ error: result.error });
      }

      const overview = await getAdminExtendedAdOverview();
      return res.json({ ok: true, ...overview });
    } catch (err) {
      console.error('PUT /api/ad-network/admin/entry/:entryId error:', err);
      return res.status(500).json({ error: 'تعذر حفظ إعدادات الوحدة الإعلانية.' });
    }
  }
);

/**
 * POST /api/ad-network/admin/entry/:entryId/emergency-disable
 * Strictly Admin-only immediate kill switch for a single entry.
 */
adNetworkExtensionRouter.post(
  '/admin/entry/:entryId/emergency-disable',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      const entryId = req.params.entryId;
      if (!isValidExtendedAdEntryId(entryId)) {
        return res.status(400).json({ error: 'معرّف الوحدة الإعلانية غير صالح.' });
      }
      const body = (req.body || {}) as Record<string, unknown>;
      await triggerEntryEmergencyDisable(entryId, {
        userId: req.dbUser!.id,
        email: req.dbUser!.email,
        ipAddress: getClientIp(req),
        reason: typeof body.reason === 'string' ? body.reason : undefined,
      });
      const overview = await getAdminExtendedAdOverview();
      return res.json({ ok: true, ...overview });
    } catch (err) {
      console.error('POST /api/ad-network/admin/entry/:entryId/emergency-disable error:', err);
      return res.status(500).json({ error: 'تعذر تنفيذ الإيقاف الطارئ للوحدة الإعلانية.' });
    }
  }
);

/**
 * POST /api/ad-network/admin/emergency-disable-all
 * Strictly Admin-only immediate kill switch across all 4 extended advertising entries.
 */
adNetworkExtensionRouter.post(
  '/admin/emergency-disable-all',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      await triggerAllEntriesEmergencyDisable({
        userId: req.dbUser!.id,
        email: req.dbUser!.email,
        ipAddress: getClientIp(req),
        reason: typeof body.reason === 'string' ? body.reason : undefined,
      });
      const overview = await getAdminExtendedAdOverview();
      return res.json({ ok: true, ...overview });
    } catch (err) {
      console.error('POST /api/ad-network/admin/emergency-disable-all error:', err);
      return res.status(500).json({ error: 'تعذر تنفيذ الإيقاف الطارئ الشامل.' });
    }
  }
);

/**
 * POST /api/ad-network/admin/reset-analytics
 * Strictly Admin-only analytics counter reset.
 */
adNetworkExtensionRouter.post(
  '/admin/reset-analytics',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      await resetExtendedAdAnalytics({
        userId: req.dbUser!.id,
        email: req.dbUser!.email,
        ipAddress: getClientIp(req),
      });
      const overview = await getAdminExtendedAdOverview();
      return res.json({ ok: true, ...overview });
    } catch (err) {
      console.error('POST /api/ad-network/admin/reset-analytics error:', err);
      return res.status(500).json({ error: 'تعذر تصفير إحصاءات الشبكة الإعلانية.' });
    }
  }
);
