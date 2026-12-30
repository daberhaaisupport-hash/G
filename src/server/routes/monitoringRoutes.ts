/**
 * DABERHA AI Site Intelligence Agent — Admin & Cloud Scheduler Routes
 *
 * Security:
 * - All /admin/* routes strictly enforce `requireAuth` + `requireAdmin`
 * - External cron trigger `POST /api/monitoring/cron` requires timing-safe Bearer token matching
 *   `process.env.MONITORING_CRON_SECRET` (never accepts unauthenticated calls)
 */

import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin, requireAuth, type AuthRequest } from '../authMiddleware.ts';
import { aiMonitoringScheduler } from '../aiMonitoringService.ts';
import {
  clearAdminMonitoringChatHistory,
  getAdminMonitoringChatHistory,
  loadLiveMonitoringSnapshot,
  sendAdminMonitoringAssistantMessage,
} from '../monitoringAssistantService.ts';
import { createRateLimitMiddleware, getClientIp, logSecurityEvent } from '../security.ts';

export const monitoringRouter = Router();

const assistantChatSchema = z.object({
  message: z
    .string()
    .trim()
    .min(2, 'يرجى كتابة سؤالك لمساعد المراقبة الذكي.')
    .max(2000, 'السؤال طويل جداً (الحد الأقصى 2000 حرف).'),
});

function safeConstantTimeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// =========================================================================
// 1. ADMIN MONITORING CENTER ENDPOINTS (STRICT requireAuth + requireAdmin)
// =========================================================================

monitoringRouter.get('/admin/overview', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const overview = await aiMonitoringScheduler.getAdminOverview();
    res.setHeader('Cache-Control', 'no-store');
    return res.json(overview);
  } catch (err) {
    console.error('[AI Monitoring] Admin overview error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل بيانات مركز المراقبة الذكية.' });
  }
});

monitoringRouter.post(
  '/admin/start',
  requireAuth,
  requireAdmin,
  createRateLimitMiddleware('api'),
  async (req: AuthRequest, res) => {
    try {
      const admin = req.dbUser!;
      const updated = await aiMonitoringScheduler.start(admin.email, admin.id, getClientIp(req));
      return res.json({
        ok: true,
        messageAr: `تم تفعيل وكيل المراقبة الذكية بنجاح (دورة كل ${updated.intervalMinutes} دقيقة).`,
        agent: updated,
      });
    } catch (err) {
      console.error('[AI Monitoring] Start error:', err);
      return res.status(500).json({ error: 'تعذّر تشغيل وكيل المراقبة الذكية.' });
    }
  }
);

monitoringRouter.post(
  '/admin/pause',
  requireAuth,
  requireAdmin,
  createRateLimitMiddleware('api'),
  async (req: AuthRequest, res) => {
    try {
      const admin = req.dbUser!;
      const updated = await aiMonitoringScheduler.pause(admin.email, admin.id, getClientIp(req));
      return res.json({
        ok: true,
        messageAr: 'تم إيقاف جدولة المراقبة التلقائية مؤقتاً.',
        agent: updated,
      });
    } catch (err) {
      console.error('[AI Monitoring] Pause error:', err);
      return res.status(500).json({ error: 'تعذّر إيقاف وكيل المراقبة مؤقتاً.' });
    }
  }
);

monitoringRouter.post(
  '/admin/run-now',
  requireAuth,
  requireAdmin,
  createRateLimitMiddleware('api'),
  async (req: AuthRequest, res) => {
    try {
      const admin = req.dbUser!;
      const result = await aiMonitoringScheduler.runCycle({
        triggerSource: 'manual_admin',
        triggeredByEmail: admin.email,
        forceWhenPaused: true,
      });

      if (result.skipped) {
        return res.status(409).json({
          ok: false,
          skipped: true,
          reason: result.reason,
          error:
            result.reason === 'already_running'
              ? 'يوجد فحص قيد التنفيذ حالياً بالفعل. يرجى الانتظار حتى انتهاء الدورة الحالية.'
              : 'تعذّر بدء دورة الفحص في الوقت الحالي.',
        });
      }

      await logSecurityEvent({
        actorUserId: admin.id,
        actorEmail: admin.email,
        action: 'AI_MONITORING_MANUAL_SCAN',
        targetType: 'ai_monitoring_run',
        targetId: result.runCode || String(result.runId || ''),
        ipAddress: getClientIp(req),
        details: `فحص يدوي فوري: ${result.ticketsCreated ?? 0} تذكرة جديدة، ${result.duplicatesPrevented ?? 0} تكرار مرفوض، ${result.ticketsReopened ?? 0} إعادة فتح`,
      });

      return res.json({
        ok: true,
        result,
        messageAr:
          result.status === 'completed'
            ? `اكتملت دورة الفحص الفوري (${result.runCode}): ${result.ticketsCreated ?? 0} تذكرة جديدة، ${result.duplicatesPrevented ?? 0} تكرار تم منعه، ${result.ticketsReopened ?? 0} إعادة فتح.`
            : 'انتهت دورة الفحص مع وجود خطأ تقني مسجّل في التقارير.',
      });
    } catch (err) {
      console.error('[AI Monitoring] Manual run error:', err);
      return res.status(500).json({ error: 'تعذّر تنفيذ دورة الفحص الفوري حالياً.' });
    }
  }
);

monitoringRouter.get('/admin/runs/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const runId = Number(req.params.id);
  if (!Number.isInteger(runId) || runId <= 0) {
    return res.status(400).json({ error: 'معرّف الدورة غير صالح.' });
  }
  try {
    const detail = await aiMonitoringScheduler.getRunDetail(runId);
    if (!detail) {
      return res.status(404).json({ error: 'تقرير الدورة المطلوب غير موجود.' });
    }
    return res.json(detail);
  } catch (err) {
    console.error('[AI Monitoring] Run detail error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل تفاصيل تقرير الدورة.' });
  }
});

// =========================================================================
// 1B. ADMIN-ONLY SMART MONITORING ASSISTANT CHAT («مساعد المراقبة الذكي»)
// =========================================================================

monitoringRouter.get(
  '/admin/assistant/context',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      const admin = req.dbUser!;
      const [{ summary }, history] = await Promise.all([
        loadLiveMonitoringSnapshot(),
        getAdminMonitoringChatHistory(admin.id),
      ]);
      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        summary,
        history,
      });
    } catch (err) {
      console.error('[Monitoring Assistant] Context load error:', err);
      return res.status(500).json({ error: 'تعذّر تحميل بيانات مساعد المراقبة الذكي.' });
    }
  }
);

monitoringRouter.post(
  '/admin/assistant/chat',
  requireAuth,
  requireAdmin,
  createRateLimitMiddleware('api'),
  async (req: AuthRequest, res) => {
    const parsed = assistantChatSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'يرجى كتابة سؤال واضح.',
      });
    }

    try {
      const admin = req.dbUser!;
      const result = await sendAdminMonitoringAssistantMessage({
        adminUserId: admin.id,
        adminName: admin.displayName || admin.email,
        question: parsed.data.message,
      });

      res.setHeader('Cache-Control', 'no-store');
      return res.json(result);
    } catch (err: unknown) {
      const statusCode =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 500;
      const message =
        err instanceof Error
          ? err.message
          : 'تعذّر توليد رد مساعد المراقبة الذكي حالياً.';
      console.error('[Monitoring Assistant] Chat error:', err);
      return res.status(statusCode).json({ error: message });
    }
  }
);

monitoringRouter.delete(
  '/admin/assistant/history',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      const admin = req.dbUser!;
      await clearAdminMonitoringChatHistory(admin.id);
      return res.json({ ok: true });
    } catch (err) {
      console.error('[Monitoring Assistant] Clear history error:', err);
      return res.status(500).json({ error: 'تعذّر مسح سجل المحادثة.' });
    }
  }
);

// =========================================================================
// 2. CLOUD SCHEDULER / EXTERNAL CRON TRIGGER (15-MINUTE RELIABILITY)
// =========================================================================

monitoringRouter.post('/cron', createRateLimitMiddleware('api'), async (req, res) => {
  const configuredSecret = (process.env.MONITORING_CRON_SECRET || '').trim();
  if (!configuredSecret) {
    return res.status(503).json({
      ok: false,
      error: 'MONITORING_CRON_SECRET is not configured on the server.',
    });
  }

  const authHeader = String(req.headers.authorization || '').trim();
  const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';

  if (!token || !safeConstantTimeCompare(token, configuredSecret)) {
    await logSecurityEvent({
      actorUserId: null,
      actorEmail: null,
      action: 'AI_MONITORING_CRON_UNAUTHORIZED',
      targetType: 'ai_monitoring',
      targetId: '/api/monitoring/cron',
      ipAddress: getClientIp(req),
      severity: 'security',
      details: 'محاولة غير مصرح بها لاستدعاء نقطة جدولة المراقبة /api/monitoring/cron',
    });
    return res.status(401).json({ ok: false, error: 'Unauthorized cron trigger.' });
  }

  try {
    const result = await aiMonitoringScheduler.runCycle({
      triggerSource: 'cloud_scheduler',
      triggeredByEmail: 'cloud-scheduler@system',
      forceWhenPaused: false,
    });

    if (result.skipped) {
      const statusCode = result.reason === 'already_running' ? 409 : 200;
      return res.status(statusCode).json({
        ok: result.reason === 'paused',
        skipped: true,
        reason: result.reason,
      });
    }

    return res.status(200).json({
      ok: result.status === 'completed',
      runCode: result.runCode,
      status: result.status,
      checksPassed: result.checksPassed,
      checksTotal: result.checksTotal,
      ticketsCreated: result.ticketsCreated,
      duplicatesPrevented: result.duplicatesPrevented,
      ticketsReopened: result.ticketsReopened,
      durationMs: result.durationMs,
    });
  } catch (err) {
    console.error('[AI Monitoring] Cron trigger error:', err);
    return res.status(500).json({ ok: false, error: 'Monitoring cycle execution failed.' });
  }
});
