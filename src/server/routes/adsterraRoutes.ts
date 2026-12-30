import { Router } from 'express';
import {
  getAdminAdsterraOverview,
  getPublicAdsterraRuntimeConfig,
  recordAdTelemetry,
  resetAdTelemetryErrors,
  updateAdsterraConfig,
  type UpdateAdsterraConfigInput,
} from '../adsterraService.ts';
import { isValidAdUnitId, type AdTelemetryEvent } from '../../utils/adsterraPolicy.ts';
import { optionalAuth, requireAdmin, requireAuth, type AuthRequest } from '../authMiddleware.ts';
import { createRateLimitMiddleware, getClientIp } from '../security.ts';

export const adsterraRouter = Router();

const VALID_TELEMETRY_EVENTS: readonly AdTelemetryEvent['eventType'][] = [
  'impression',
  'load_error',
  'timeout',
  'blocked_sensitive',
  'frequency_capped',
] as const;

/**
 * GET /api/ads/config
 * Public read-only runtime config (sanitized, never exposes internal logs).
 */
adsterraRouter.get('/config', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const payload = await getPublicAdsterraRuntimeConfig(req.dbUser?.planTier ?? 'free');
    res.setHeader('Cache-Control', 'no-store');
    return res.json(payload);
  } catch (err) {
    console.error('GET /api/ads/config error:', err);
    return res.status(500).json({ error: 'تعذر تحميل إعدادات الإعلانات.' });
  }
});

/**
 * POST /api/ads/telemetry
 * Rate-limited client error & load monitoring beacon for Admin Panel status indicators.
 */
adsterraRouter.post('/telemetry', createRateLimitMiddleware('api'), async (req, res) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const eventType = typeof body.eventType === 'string' ? body.eventType.trim() : '';
    const unitId = typeof body.unitId === 'string' ? body.unitId.trim() : '';
    const routePath = typeof body.routePath === 'string' ? body.routePath.trim() : '/';
    const message = typeof body.message === 'string' ? body.message : '';

    if (
      !(VALID_TELEMETRY_EVENTS as readonly string[]).includes(eventType) ||
      !isValidAdUnitId(unitId)
    ) {
      return res.status(400).json({ error: 'بيانات تتبع الإعلان غير صالحة.' });
    }

    await recordAdTelemetry({
      eventType: eventType as AdTelemetryEvent['eventType'],
      unitId,
      routePath,
      message,
    });

    return res.status(202).json({ ok: true });
  } catch (err) {
    console.error('POST /api/ads/telemetry error:', err);
    return res.status(500).json({ error: 'تعذر تسجيل حالة تحميل الإعلان.' });
  }
});

/**
 * GET /api/ads/admin/overview
 * Strictly Admin-only (RBAC) overview with full config, validation status, and error logs.
 */
adsterraRouter.get('/admin/overview', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const overview = await getAdminAdsterraOverview();
    res.setHeader('Cache-Control', 'no-store');
    return res.json(overview);
  } catch (err) {
    console.error('GET /api/ads/admin/overview error:', err);
    return res.status(500).json({ error: 'تعذر تحميل لوحة إدارة الإعلانات.' });
  }
});

/**
 * PUT /api/ads/admin/config
 * Strictly Admin-only (RBAC + CSRF checked by requireAuth). Validates every URL, hex key, and container ID.
 */
adsterraRouter.put('/admin/config', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const input = (req.body || {}) as UpdateAdsterraConfigInput;
    const result = await updateAdsterraConfig(input, {
      userId: req.dbUser!.id,
      email: req.dbUser!.email,
      ipAddress: getClientIp(req),
    });

    if (!result.ok) {
      return res.status(400).json({ error: result.error });
    }

    const overview = await getAdminAdsterraOverview();
    return res.json({ ok: true, ...overview });
  } catch (err) {
    console.error('PUT /api/ads/admin/config error:', err);
    return res.status(500).json({ error: 'تعذر حفظ إعدادات Adsterra.' });
  }
});

/**
 * POST /api/ads/admin/reset-errors
 * Strictly Admin-only: resets monitoring error counters and clears recent load-error log.
 */
adsterraRouter.post('/admin/reset-errors', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    await resetAdTelemetryErrors({
      userId: req.dbUser!.id,
      email: req.dbUser!.email,
      ipAddress: getClientIp(req),
    });
    const overview = await getAdminAdsterraOverview();
    return res.json({ ok: true, ...overview });
  } catch (err) {
    console.error('POST /api/ads/admin/reset-errors error:', err);
    return res.status(500).json({ error: 'تعذر تصفير سجل أخطاء الإعلانات.' });
  }
});
