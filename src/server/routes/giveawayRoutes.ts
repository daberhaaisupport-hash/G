import { Router } from 'express';
import { z } from 'zod';
import {
  optionalAuth,
  requireAdmin,
  requireAuth,
  type AuthRequest,
} from '../authMiddleware.ts';
import { ensurePlatformSeeded } from '../bootstrap.ts';
import {
  adminDeleteAllVirtualParticipants,
  adminFinalizeDrawAndGrantPrize,
  adminFreezeGiveawayParticipants,
  adminStartCryptographicDraw,
  adminSyncVirtualParticipants,
  adminUpdateGiveawayControls,
  enterGiveawayForUser,
  exportAdminGiveawayCsv,
  getAdminGiveawayOverview,
  getPublicGiveawayParticipantsPage,
  getPublicGiveawayState,
  getPublicLiveDrawState,
} from '../giveawayService.ts';
import {
  DEFAULT_VIRTUAL_PARTICIPANTS_COUNT,
  MAX_VIRTUAL_PARTICIPANTS,
} from '../../utils/virtualParticipantGenerator.ts';
import {
  HARD_MAX_WORKER_RECORDS,
  MAX_WORKER_BATCH_SIZE,
  MAX_WORKER_INTERVAL_MS,
  MIN_WORKER_BATCH_SIZE,
  MIN_WORKER_INTERVAL_MS,
} from '../../utils/virtualWorkerLogic.ts';
import { virtualParticipantWorker } from '../virtualParticipantWorker.ts';
import {
  adminEnableCelebrationMode,
  adminEndCelebrationMode,
  adminResetCelebrationEvent,
  adminRevealCelebrationWinner,
  adminShowCelebrationWinner,
  adminStartCelebrationLiveDraw,
  getAdminCelebrationOverview,
  getPublicCelebrationState,
  registerCelebrationSseClient,
  removeCelebrationSseClient,
} from '../celebrationService.ts';
import { createRateLimitMiddleware, getClientIp } from '../security.ts';

export const giveawayRouter = Router();
const giveawayWriteLimiter = createRateLimitMiddleware('api');

function resolveOptionalSlug(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 80 || !/^[a-z0-9-]+$/i.test(trimmed)) return undefined;
  return trimmed.toLowerCase();
}

// GET /api/giveaway/current — Public official giveaway page state (ZERO emails leaked)
giveawayRouter.get('/current', optionalAuth, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const slug = resolveOptionalSlug(req.query.slug);
    const data = await getPublicGiveawayState({
      slug,
      currentUser: req.dbUser
        ? {
            id: req.dbUser.id,
            email: req.dbUser.email,
            displayName: req.dbUser.displayName,
            isActive: req.dbUser.isActive,
            emailVerified: req.dbUser.emailVerified,
          }
        : null,
    });
    if (!data) {
      return res.status(404).json({ error: 'المسابقة المطلوبة غير موجودة.' });
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.json(data);
  } catch (err) {
    console.error('GET /api/giveaway/current error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل بيانات المسابقة حالياً.' });
  }
});

// GET /api/giveaway/live — Public live broadcast screen state (ZERO emails leaked)
giveawayRouter.get('/live', async (req, res) => {
  try {
    await ensurePlatformSeeded();
    const slug = resolveOptionalSlug(req.query.slug);
    const data = await getPublicLiveDrawState(slug);
    if (!data) {
      return res.status(404).json({ error: 'المسابقة المطلوبة غير موجودة.' });
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.json(data);
  } catch (err) {
    console.error('GET /api/giveaway/live error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل حالة البث المباشر للسحب.' });
  }
});

// GET /api/giveaway/participants — Restricted to authorized admins only (never publicly enumerable)
giveawayRouter.get('/participants', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const slug = resolveOptionalSlug(req.query.slug);
    const pageRaw = Number.parseInt(String(req.query.page ?? '1'), 10);
    const limitRaw = Number.parseInt(String(req.query.limit ?? '60'), 10);
    const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 80) : undefined;
    const data = await getPublicGiveawayParticipantsPage({
      slug,
      page: Number.isFinite(pageRaw) ? pageRaw : 1,
      pageSize: Number.isFinite(limitRaw) ? limitRaw : 60,
      search,
    });
    if (!data) {
      return res.status(404).json({ error: 'المسابقة المطلوبة غير موجودة.' });
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    return res.json(data);
  } catch (err) {
    console.error('GET /api/giveaway/participants error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل قائمة المشاركين حالياً.' });
  }
});

// GET /api/giveaway/live-count-stream — Public real-time participant count SSE (ZERO emails leaked)
giveawayRouter.get('/live-count-stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  const writeCount = (payload: unknown) => {
    if (closed || res.writableEnded) return;
    res.write(`event: count\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    const initial = await virtualParticipantWorker.getPublicLiveCountPayload();
    if (initial) writeCount(initial);
  } catch (err) {
    console.error('GET /api/giveaway/live-count-stream init error:', err);
  }

  const unsubscribe = virtualParticipantWorker.subscribePublicCount((payload) => {
    writeCount(payload);
  });

  const keepalive = setInterval(() => {
    if (!closed && !res.writableEnded) {
      res.write(': keepalive\n\n');
    }
  }, 25_000);
  if (typeof keepalive.unref === 'function') {
    keepalive.unref();
  }

  req.on('close', () => {
    closed = true;
    clearInterval(keepalive);
    unsubscribe();
    if (!res.writableEnded) res.end();
  });
});

// POST /api/giveaway/enter — Authenticated & verified user submits 1 entry
giveawayRouter.post('/enter', giveawayWriteLimiter, requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const user = req.dbUser!;
    const slug = resolveOptionalSlug(req.body?.slug);
    const result = await enterGiveawayForUser({
      slug,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        isActive: user.isActive,
        emailVerified: user.emailVerified,
      },
      ipAddress: getClientIp(req),
    });

    if (!result.ok) {
      return res.status(result.status).json({
        error: result.error,
        reason: result.reason,
      });
    }

    return res.status(201).json({
      ok: true,
      entry: result.entry,
      participantCount: result.participantCount,
      messageAr: `تم تسجيل مشاركتك بنجاح! رقم مشاركتك الرسمي هو ${result.entry.entryCode}`,
    });
  } catch (err) {
    console.error('POST /api/giveaway/enter error:', err);
    return res.status(500).json({ error: 'تعذّر تسجيل المشاركة حالياً. يرجى المحاولة مجدداً.' });
  }
});

// ============================================================
// ADMIN-ONLY ENDPOINTS (Strict requireAuth + requireAdmin RBAC)
// ============================================================

giveawayRouter.get('/admin/overview', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const slug = resolveOptionalSlug(req.query.slug);
    const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 120) : undefined;
    const overview = await getAdminGiveawayOverview({ slug, search });
    if (!overview) {
      return res.status(404).json({ error: 'المسابقة غير موجودة.' });
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    return res.json(overview);
  } catch (err) {
    console.error('GET /api/giveaway/admin/overview error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل بيانات إدارة المسابقة.' });
  }
});

giveawayRouter.get('/admin/export', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const slug = resolveOptionalSlug(req.query.slug);
    const csv = await exportAdminGiveawayCsv(slug);
    if (csv == null) {
      return res.status(404).json({ error: 'المسابقة غير موجودة.' });
    }
    const safeFilename = `${slug || 'mega-giveaway-2026'}-participants.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    return res.send(csv);
  } catch (err) {
    console.error('GET /api/giveaway/admin/export error:', err);
    return res.status(500).json({ error: 'تعذّر تصدير قائمة المشاركين.' });
  }
});

const controlsSchema = z.object({
  slug: z.string().max(80).optional(),
  closeRegistration: z.boolean().optional(),
  drawScheduledAtIso: z.string().max(64).optional(),
});

giveawayRouter.patch(
  '/admin/controls',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const parsed = controlsSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: 'بيانات التحكم بالمسابقة غير صالحة.' });
      }
      const admin = req.dbUser!;
      const result = await adminUpdateGiveawayControls({
        slug: resolveOptionalSlug(parsed.data.slug),
        closeRegistration: parsed.data.closeRegistration,
        drawScheduledAtIso: parsed.data.drawScheduledAtIso,
        admin: { id: admin.id, email: admin.email },
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('PATCH /api/giveaway/admin/controls error:', err);
      return res.status(500).json({ error: 'تعذّر تحديث إعدادات المسابقة.' });
    }
  }
);

giveawayRouter.post(
  '/admin/freeze',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const admin = req.dbUser!;
      const slug = resolveOptionalSlug(req.body?.slug);
      const result = await adminFreezeGiveawayParticipants({
        slug,
        admin: { id: admin.id, email: admin.email },
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('POST /api/giveaway/admin/freeze error:', err);
      return res.status(500).json({ error: 'تعذّر تجميد قائمة المشاركين.' });
    }
  }
);

giveawayRouter.post(
  '/admin/draw/start',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const admin = req.dbUser!;
      const slug = resolveOptionalSlug(req.body?.slug);
      const result = await adminStartCryptographicDraw({
        slug,
        admin: { id: admin.id, email: admin.email },
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('POST /api/giveaway/admin/draw/start error:', err);
      return res.status(500).json({ error: 'تعذّر بدء السحب الرسمي.' });
    }
  }
);

giveawayRouter.post(
  '/admin/draw/finalize',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const admin = req.dbUser!;
      const slug = resolveOptionalSlug(req.body?.slug);
      const result = await adminFinalizeDrawAndGrantPrize({
        slug,
        admin: { id: admin.id, email: admin.email },
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('POST /api/giveaway/admin/draw/finalize error:', err);
      return res.status(500).json({ error: 'تعذّر تثبيت النتيجة ومنح الجائزة.' });
    }
  }
);

const syncVirtualParticipantsSchema = z.object({
  slug: z.string().max(80).optional(),
  targetCount: z
    .number()
    .int()
    .min(0)
    .max(MAX_VIRTUAL_PARTICIPANTS)
    .default(DEFAULT_VIRTUAL_PARTICIPANTS_COUNT),
});

giveawayRouter.post(
  '/admin/virtual-participants',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const parsed = syncVirtualParticipantsSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          error: `يرجى إدخال عدد صحيح بين 0 و ${MAX_VIRTUAL_PARTICIPANTS}.`,
        });
      }
      const admin = req.dbUser!;
      const result = await adminSyncVirtualParticipants({
        slug: resolveOptionalSlug(parsed.data.slug),
        targetCount: parsed.data.targetCount,
        admin: { id: admin.id, email: admin.email },
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('POST /api/giveaway/admin/virtual-participants error:', err);
      return res.status(500).json({ error: 'تعذّر تحديث قائمة المشاركين الافتراضيين.' });
    }
  }
);

giveawayRouter.delete(
  '/admin/virtual-participants',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const admin = req.dbUser!;
      const slug = resolveOptionalSlug(req.query.slug ?? req.body?.slug);
      const result = await adminDeleteAllVirtualParticipants({
        slug,
        admin: { id: admin.id, email: admin.email },
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('DELETE /api/giveaway/admin/virtual-participants error:', err);
      return res.status(500).json({ error: 'تعذّر حذف المشاركين الافتراضيين.' });
    }
  }
);

// ============================================================
// ADMIN-ONLY AUTOMATED VIRTUAL PARTICIPANT BACKGROUND WORKER
// Strictly isolated from `users` & `giveaway_entries` (real draw)
// ============================================================

const workerConfigBodySchema = z.object({
  intervalMs: z
    .number()
    .int()
    .min(MIN_WORKER_INTERVAL_MS)
    .max(MAX_WORKER_INTERVAL_MS)
    .optional(),
  batchSize: z
    .number()
    .int()
    .min(MIN_WORKER_BATCH_SIZE)
    .max(MAX_WORKER_BATCH_SIZE)
    .optional(),
  maxCount: z
    .number()
    .int()
    .min(1)
    .max(HARD_MAX_WORKER_RECORDS)
    .optional(),
});

// GET /api/giveaway/admin/virtual-worker — Snapshot of server worker state, official draw counts, and logs
giveawayRouter.get(
  '/admin/virtual-worker',
  requireAuth,
  requireAdmin,
  async (_req: AuthRequest, res) => {
    try {
      const snapshot = await virtualParticipantWorker.getSnapshot();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      return res.json(snapshot);
    } catch (err) {
      console.error('GET /api/giveaway/admin/virtual-worker error:', err);
      return res.status(500).json({ error: 'تعذّر تحميل حالة المولّد التلقائي على الخادم.' });
    }
  }
);

// GET /api/giveaway/admin/virtual-worker/stream — Real-time Server-Sent Events (zero React setInterval)
giveawayRouter.get(
  '/admin/virtual-worker/stream',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    const writeEvent = (payload: unknown) => {
      if (closed || res.writableEnded) return;
      res.write(`event: snapshot\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const initial = await virtualParticipantWorker.getSnapshot();
      writeEvent(initial);
    } catch (err) {
      console.error('SSE initial snapshot error:', err);
    }

    const unsubscribe = virtualParticipantWorker.subscribe((snapshot) => {
      writeEvent(snapshot);
    });

    const keepaliveTimer = setInterval(() => {
      if (!closed && !res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 20_000);
    if (typeof keepaliveTimer.unref === 'function') {
      keepaliveTimer.unref();
    }

    req.on('close', () => {
      closed = true;
      clearInterval(keepaliveTimer);
      unsubscribe();
      if (!res.writableEnded) {
        res.end();
      }
    });
  }
);

// POST /api/giveaway/admin/virtual-worker/start — Start or resume server background worker
giveawayRouter.post(
  '/admin/virtual-worker/start',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      const parsed = workerConfigBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          error: `إعدادات غير صالحة: الفاصل بين ${MIN_WORKER_INTERVAL_MS} و ${MAX_WORKER_INTERVAL_MS} ملي ثانية، والدفعة بين ${MIN_WORKER_BATCH_SIZE} و ${MAX_WORKER_BATCH_SIZE}، والحد الأقصى حتى ${HARD_MAX_WORKER_RECORDS.toLocaleString('en-US')}.`,
        });
      }
      const admin = req.dbUser!;
      const result = await virtualParticipantWorker.start({
        adminEmail: admin.email,
        intervalMs: parsed.data.intervalMs,
        batchSize: parsed.data.batchSize,
        maxCount: parsed.data.maxCount,
      });
      if (!result.ok) {
        return res.status(result.statusCode).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('POST /api/giveaway/admin/virtual-worker/start error:', err);
      return res.status(500).json({ error: 'تعذّر تشغيل المولّد التلقائي على الخادم.' });
    }
  }
);

// POST /api/giveaway/admin/virtual-worker/stop — Pause / stop server background worker
giveawayRouter.post(
  '/admin/virtual-worker/stop',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      const admin = req.dbUser!;
      const result = await virtualParticipantWorker.stop({ adminEmail: admin.email });
      return res.status(result.statusCode).json(result);
    } catch (err) {
      console.error('POST /api/giveaway/admin/virtual-worker/stop error:', err);
      return res.status(500).json({ error: 'تعذّر إيقاف المولّد التلقائي.' });
    }
  }
);

// POST /api/giveaway/admin/virtual-worker/emergency-stop — Immediate kill switch
giveawayRouter.post(
  '/admin/virtual-worker/emergency-stop',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      const admin = req.dbUser!;
      const result = await virtualParticipantWorker.emergencyStop({ adminEmail: admin.email });
      return res.status(result.statusCode).json(result);
    } catch (err) {
      console.error('POST /api/giveaway/admin/virtual-worker/emergency-stop error:', err);
      return res.status(500).json({ error: 'تعذّر تنفيذ الإيقاف الفوري.' });
    }
  }
);

// PATCH /api/giveaway/admin/virtual-worker/config — Update intervalMs, batchSize, and/or maxCount
giveawayRouter.patch(
  '/admin/virtual-worker/config',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      const parsed = workerConfigBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          error: `إعدادات غير صالحة: الفاصل بين ${MIN_WORKER_INTERVAL_MS} و ${MAX_WORKER_INTERVAL_MS} ملي ثانية، والدفعة بين ${MIN_WORKER_BATCH_SIZE} و ${MAX_WORKER_BATCH_SIZE}، والحد الأقصى حتى ${HARD_MAX_WORKER_RECORDS.toLocaleString('en-US')}.`,
        });
      }
      const admin = req.dbUser!;
      const result = await virtualParticipantWorker.updateConfig({
        adminEmail: admin.email,
        intervalMs: parsed.data.intervalMs,
        batchSize: parsed.data.batchSize,
        maxCount: parsed.data.maxCount,
      });
      if (!result.ok) {
        return res.status(result.statusCode).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('PATCH /api/giveaway/admin/virtual-worker/config error:', err);
      return res.status(500).json({ error: 'تعذّر حفظ إعدادات المولّد التلقائي.' });
    }
  }
);

// DELETE /api/giveaway/admin/virtual-worker/participants — Clear ONLY auto-worker virtual records (avp_%)
giveawayRouter.delete(
  '/admin/virtual-worker/participants',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      const admin = req.dbUser!;
      const result = await virtualParticipantWorker.clearAutoGeneratedEntries({
        adminEmail: admin.email,
      });
      return res.status(result.statusCode).json(result);
    } catch (err) {
      console.error('DELETE /api/giveaway/admin/virtual-worker/participants error:', err);
      return res.status(500).json({ error: 'تعذّر مسح السجلات الافتراضية المضافة تلقائياً.' });
    }
  }
);

// ============================================================
// DABERHA AI MEGA GIVEAWAY 2026 – LIVE WINNER CELEBRATION EXPERIENCE
// Server-authoritative real-time multi-device sync (SSE + REST)
// ============================================================

// GET /api/giveaway/celebration/state — Public sanitized celebration snapshot (ZERO private PII)
giveawayRouter.get('/celebration/state', async (_req, res) => {
  try {
    await ensurePlatformSeeded();
    const state = await getPublicCelebrationState();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.json(state);
  } catch (err) {
    console.error('GET /api/giveaway/celebration/state error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل حالة فعالية الاحتفال حالياً.' });
  }
});

// GET /api/giveaway/celebration/stream — Real-time multi-device SSE broadcast for all visitors
giveawayRouter.get('/celebration/stream', async (req, res) => {
  try {
    await ensurePlatformSeeded();
    const clientId = await registerCelebrationSseClient(res);
    req.on('close', () => {
      removeCelebrationSseClient(clientId);
      if (!res.writableEnded) {
        res.end();
      }
    });
  } catch (err) {
    console.error('GET /api/giveaway/celebration/stream error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'تعذّر فتح قناة التزامن المباشر.' });
    }
  }
});

// GET /api/giveaway/admin/celebration/state — Admin-only control overview + private locked winner preview
giveawayRouter.get(
  '/admin/celebration/state',
  requireAuth,
  requireAdmin,
  async (_req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const overview = await getAdminCelebrationOverview();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      return res.json(overview);
    } catch (err) {
      console.error('GET /api/giveaway/admin/celebration/state error:', err);
      return res.status(500).json({ error: 'تعذّر تحميل لوحة التحكم بالاحتفال.' });
    }
  }
);

// POST /api/giveaway/admin/celebration/enable — Enable Pre-Draw Celebration Mode
giveawayRouter.post(
  '/admin/celebration/enable',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const admin = req.dbUser!;
      const result = await adminEnableCelebrationMode({
        admin: { id: admin.id, email: admin.email },
        ipAddress: getClientIp(req),
      });
      return res.json(result);
    } catch (err) {
      console.error('POST /api/giveaway/admin/celebration/enable error:', err);
      return res.status(500).json({ error: 'تعذّر تفعيل وضع الاحتفال.' });
    }
  }
);

// POST /api/giveaway/admin/celebration/start-draw — Start Live Draw & lock real eligible winner (hidden publicly)
giveawayRouter.post(
  '/admin/celebration/start-draw',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const admin = req.dbUser!;
      const result = await adminStartCelebrationLiveDraw({
        admin: { id: admin.id, email: admin.email },
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('POST /api/giveaway/admin/celebration/start-draw error:', err);
      return res.status(500).json({ error: 'تعذّر بدء السحب المباشر.' });
    }
  }
);

// POST /api/giveaway/admin/celebration/reveal-winner — Broadcast dramatic Winner Reveal across all devices
giveawayRouter.post(
  '/admin/celebration/reveal-winner',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const admin = req.dbUser!;
      const result = await adminRevealCelebrationWinner({
        admin: { id: admin.id, email: admin.email },
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('POST /api/giveaway/admin/celebration/reveal-winner error:', err);
      return res.status(500).json({ error: 'تعذّر إعلان الفائز.' });
    }
  }
);

// POST /api/giveaway/admin/celebration/show-winner — Pin settled Winner 2026 showcase for all & late visitors
giveawayRouter.post(
  '/admin/celebration/show-winner',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const admin = req.dbUser!;
      const result = await adminShowCelebrationWinner({
        admin: { id: admin.id, email: admin.email },
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('POST /api/giveaway/admin/celebration/show-winner error:', err);
      return res.status(500).json({ error: 'تعذّر تثبيت عرض الفائز.' });
    }
  }
);

// POST /api/giveaway/admin/celebration/end — Restore normal site design while preserving all giveaway data
giveawayRouter.post(
  '/admin/celebration/end',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const admin = req.dbUser!;
      const result = await adminEndCelebrationMode({
        admin: { id: admin.id, email: admin.email },
        ipAddress: getClientIp(req),
      });
      return res.json(result);
    } catch (err) {
      console.error('POST /api/giveaway/admin/celebration/end error:', err);
      return res.status(500).json({ error: 'تعذّر إنهاء وضع الاحتفال.' });
    }
  }
);

const resetCelebrationSchema = z.object({
  reason: z.string().min(6).max(300),
});

// POST /api/giveaway/admin/celebration/reset — Admin-only documented reset (archives previous winner in audit logs)
giveawayRouter.post(
  '/admin/celebration/reset',
  giveawayWriteLimiter,
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res) => {
    try {
      await ensurePlatformSeeded();
      const parsed = resetCelebrationSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          error:
            'يرجى إدخال سبب إداري واضح (6 أحرف على الأقل) لتوثيق إعادة ضبط الفعالية في سجل التدقيق.',
        });
      }
      const admin = req.dbUser!;
      const result = await adminResetCelebrationEvent({
        admin: { id: admin.id, email: admin.email },
        reason: parsed.data.reason,
        ipAddress: getClientIp(req),
      });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json(result);
    } catch (err) {
      console.error('POST /api/giveaway/admin/celebration/reset error:', err);
      return res.status(500).json({ error: 'تعذّر إعادة ضبط فعالية الاحتفال.' });
    }
  }
);

