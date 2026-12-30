/**
 * DABERHA AI — Next Generation Super Platform Unified API Routes (/api/super/*)
 * Strictly enforces:
 * - Parameterized Drizzle ORM queries with userId ownership isolation on every personal record
 * - RBAC (requireAuth for personal CRUD/dashboard, requireAdmin for Admin Control Center)
 * - Rate limiting on AI, browser, and sandbox endpoints
 * - Explicit user-approval gate on AI Browser external URL fetches & Workflows requiring approval
 * - Sensitive data blocker (PII / passwords / API keys / OTPs) on Smart Memory writes
 */

import { Router } from 'express';
import { and, count, desc, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  automationWorkflows,
  codingSandboxProjects,
  pmProjects,
  superAgentRuns,
  usageLogs,
  userMemories,
  users,
  userSettings,
} from '../../db/schema.ts';
import type { DaberhaEngineId } from '../../utils/freeMultiEngineLogic.ts';
import {
  detectSensitiveMemoryContent,
  MULTI_AGENT_ROSTER,
  SUPER_AGENT_MODES,
  type MultiAgentRoleId,
  type SuperAgentModeId,
} from '../../utils/superPlatformLogic.ts';
import {
  optionalAuth,
  requireAdmin,
  requireAuth,
  requireAuthForAi,
  type AuthRequest,
} from '../authMiddleware.ts';
import { getAdminEngineCenterSnapshot } from '../freeEngineHub.ts';
import { getUserEffectiveEntitlement } from '../payments/subscriptionService.ts';
import { createRateLimitMiddleware } from '../security.ts';
import {
  browserCompareUrls,
  browserInspectUrl,
  browserWebSearch,
} from '../superPlatform/aiBrowserEngine.ts';
import {
  runCodingAgentAction,
  runIsolatedJsSandbox,
  type SandboxProjectFile,
} from '../superPlatform/codingSandboxEngine.ts';
import {
  analyzeMultimodalBundle,
  getSuperPlatformCapabilities,
  runCreativeStudioTask,
  runVoiceAiTurn,
  transcribeAudioFile,
  type CreativeStudioTaskType,
} from '../superPlatform/multimodalVoiceEngine.ts';
import {
  resumeSuperAgentRun,
  runSuperAgentExecution,
} from '../superPlatform/superAgentEngine.ts';

export const superRouter = Router();
const aiLimit = createRateLimitMiddleware('ai');

function parsePositiveInt(val: unknown): number | null {
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function getErrStatus(err: unknown, fallback = 500): number {
  const s = (err as { statusCode?: number } | null)?.statusCode;
  return typeof s === 'number' && s >= 400 && s < 600 ? s : fallback;
}

function getErrMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message.trim() ? err.message : fallback;
}

// =========================================================================
// 1. CAPABILITIES & METADATA
// =========================================================================

superRouter.get('/capabilities', optionalAuth, async (_req, res) => {
  try {
    const caps = await getSuperPlatformCapabilities();
    return res.json({
      ...caps,
      superAgentModes: SUPER_AGENT_MODES,
      multiAgentRoster: MULTI_AGENT_ROSTER,
    });
  } catch (err) {
    console.error('[Super Platform] capabilities error:', err);
    return res.status(500).json({ error: 'تعذّر جلب قدرات المنصة حالياً.' });
  }
});

// =========================================================================
// 2. SUPER AGENT & MULTI-AGENT SYSTEM
// =========================================================================

const superAgentRunSchema = z.object({
  goal: z.string().trim().min(3, 'يرجى كتابة هدف أو طلب واضح (3 أحرف على الأقل).').max(4000),
  mode: z.enum(['quick', 'smart', 'deep_research', 'professional', 'autonomous']).optional().default('smart'),
  requestedAgents: z
    .array(
      z.enum([
        'research',
        'planning',
        'coding',
        'creative',
        'data',
        'review',
        'security',
        'final_judge',
      ])
    )
    .max(8)
    .optional(),
  engine: z.enum(['auto', 'gpt', 'gemini', 'groq', 'openrouter', 'claude']).optional().default('auto'),
  language: z.enum(['ar', 'en']).optional().default('ar'),
  projectId: z.number().int().positive().nullable().optional(),
});

superRouter.post('/agent/run', requireAuthForAi, aiLimit, async (req: AuthRequest, res) => {
  const parsed = superAgentRunSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'مدخلات المهمة غير صالحة.' });
  }

  if (req.dbUser) {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const [entitlement, [todayRow]] = await Promise.all([
      getUserEffectiveEntitlement(req.dbUser.id, req.dbUser.planTier),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(usageLogs)
        .where(and(eq(usageLogs.userId, req.dbUser.id), gte(usageLogs.createdAt, startOfDay))),
    ]);
    if (!entitlement.entitlements.allowSuperPlatform) {
      return res.status(403).json({
        error: 'أوضاع الوكيل الفائق (Super Platform) غير مشمولة في باقتك الحالية. يمكنك الترقية من صفحة /pricing.',
      });
    }
    const dailyLimit = entitlement.planRow?.dailyRequestLimit ?? 25;
    if ((todayRow?.count ?? 0) >= dailyLimit) {
      return res.status(429).json({
        error: `وصلت إلى الحد اليومي لباقتك (${dailyLimit} طلب/يوم). يمكنك الترقية من صفحة /pricing.`,
      });
    }
  }

  const controller = new AbortController();
  req.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const result = await runSuperAgentExecution({
      userId: req.dbUser?.id,
      projectId: parsed.data.projectId ?? null,
      goal: parsed.data.goal,
      mode: parsed.data.mode as SuperAgentModeId,
      requestedAgents: parsed.data.requestedAgents as MultiAgentRoleId[] | undefined,
      engine: parsed.data.engine as DaberhaEngineId,
      language: parsed.data.language,
      signal: controller.signal,
    });
    return res.json(result);
  } catch (err) {
    return res.status(getErrStatus(err, 502)).json({
      error: getErrMessage(err, 'تعذّر تنفيذ مهمة الوكيل الذكي حالياً.'),
    });
  }
});

superRouter.post('/agent/run-stream', requireAuthForAi, aiLimit, async (req: AuthRequest, res) => {
  const parsed = superAgentRunSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'مدخلات المهمة غير صالحة.' });
  }

  if (req.dbUser) {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const [entitlement, [todayRow]] = await Promise.all([
      getUserEffectiveEntitlement(req.dbUser.id, req.dbUser.planTier),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(usageLogs)
        .where(and(eq(usageLogs.userId, req.dbUser.id), gte(usageLogs.createdAt, startOfDay))),
    ]);
    if (!entitlement.entitlements.allowSuperPlatform) {
      return res.status(403).json({
        error: 'أوضاع الوكيل الفائق (Super Platform) غير مشمولة في باقتك الحالية. يمكنك الترقية من صفحة /pricing.',
      });
    }
    const dailyLimit = entitlement.planRow?.dailyRequestLimit ?? 25;
    if ((todayRow?.count ?? 0) >= dailyLimit) {
      return res.status(429).json({
        error: `وصلت إلى الحد اليومي لباقتك (${dailyLimit} طلب/يوم). يمكنك الترقية من صفحة /pricing.`,
      });
    }
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const controller = new AbortController();
  req.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  const sendEvent = (payload: unknown) => {
    if (res.writableEnded) return;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    await runSuperAgentExecution({
      userId: req.dbUser?.id,
      projectId: parsed.data.projectId ?? null,
      goal: parsed.data.goal,
      mode: parsed.data.mode as SuperAgentModeId,
      requestedAgents: parsed.data.requestedAgents as MultiAgentRoleId[] | undefined,
      engine: parsed.data.engine as DaberhaEngineId,
      language: parsed.data.language,
      signal: controller.signal,
      onEvent: (evt) => sendEvent(evt),
    });
  } catch (err) {
    sendEvent({
      type: 'error',
      message: getErrMessage(err, 'تعذّر إكمال تنفيذ المهمة.'),
    });
  } finally {
    if (!res.writableEnded) {
      res.write('data: [DONE]\n\n');
      res.end();
    }
  }
});

superRouter.get('/agent/runs', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(superAgentRuns)
      .where(eq(superAgentRuns.userId, req.dbUser!.id))
      .orderBy(desc(superAgentRuns.updatedAt))
      .limit(30);

    return res.json({
      runs: rows.map((r) => ({
        id: r.id,
        mode: r.mode,
        status: r.status,
        goal: r.goal,
        language: r.language,
        totalDurationMs: r.totalDurationMs,
        steps: r.stepsJson ? JSON.parse(r.stepsJson) : [],
        sources: r.sourcesJson ? JSON.parse(r.sourcesJson) : [],
        qualityReview: r.qualityReviewJson ? JSON.parse(r.qualityReviewJson) : null,
        finalOutput: r.finalOutput,
        errorMessage: r.errorMessage,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      })),
    });
  } catch (err) {
    console.error('[Super Agent] list runs error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل سجل مهام الوكيل الذكي.' });
  }
});

superRouter.post('/agent/runs/:id/resume', requireAuth, aiLimit, async (req: AuthRequest, res) => {
  const runId = parsePositiveInt(req.params.id);
  if (!runId) return res.status(400).json({ error: 'معرّف المهمة غير صالح.' });

  const controller = new AbortController();
  req.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const result = await resumeSuperAgentRun({
      runId,
      userId: req.dbUser!.id,
      signal: controller.signal,
    });
    return res.json(result);
  } catch (err) {
    return res.status(getErrStatus(err, 502)).json({
      error: getErrMessage(err, 'تعذّر استكمال المهمة.'),
    });
  }
});

superRouter.delete('/agent/runs/:id', requireAuth, async (req: AuthRequest, res) => {
  const runId = parsePositiveInt(req.params.id);
  if (!runId) return res.status(400).json({ error: 'معرّف المهمة غير صالح.' });

  try {
    const deleted = await db
      .delete(superAgentRuns)
      .where(and(eq(superAgentRuns.id, runId), eq(superAgentRuns.userId, req.dbUser!.id)))
      .returning({ id: superAgentRuns.id });
    if (deleted.length === 0) {
      return res.status(404).json({ error: 'لم يتم العثور على المهمة المطلوبة.' });
    }
    return res.json({ ok: true, id: runId });
  } catch {
    return res.status(500).json({ error: 'تعذّر حذف المهمة.' });
  }
});

// =========================================================================
// 3. AI BROWSER (SEARCH, SSRF-SAFE INSPECT, COMPARE)
// =========================================================================

superRouter.post('/browser/search', requireAuthForAi, aiLimit, async (req, res) => {
  const schema = z.object({
    query: z.string().trim().min(2, 'اكتب عبارة البحث المطلوبة.').max(600),
    depth: z.enum(['quick', 'deep']).optional().default('deep'),
    language: z.enum(['ar', 'en']).optional().default('ar'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'استعلام البحث غير صالح.' });
  }

  try {
    const result = await browserWebSearch(parsed.data);
    return res.json(result);
  } catch (err) {
    return res.status(getErrStatus(err, 502)).json({
      error: getErrMessage(err, 'تعذّر تنفيذ البحث عبر متصفح DABERHA AI.'),
    });
  }
});

superRouter.post('/browser/inspect', requireAuthForAi, aiLimit, async (req, res) => {
  const schema = z.object({
    url: z.string().trim().min(8, 'أدخل رابط صفحة عام صالح يبدأ بـ https:// أو http://').max(1500),
    question: z.string().trim().max(1000).optional(),
    userApproved: z.boolean().default(false),
    language: z.enum(['ar', 'en']).optional().default('ar'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات الرابط غير صالحة.' });
  }

  try {
    const result = await browserInspectUrl(parsed.data);
    return res.json(result);
  } catch (err) {
    return res.status(getErrStatus(err, 502)).json({
      error: getErrMessage(err, 'تعذّر قراءة وتحليل الصفحة المطلوبة.'),
    });
  }
});

superRouter.post('/browser/compare', requireAuthForAi, aiLimit, async (req, res) => {
  const schema = z.object({
    urls: z.array(z.string().trim().min(8).max(1500)).min(2, 'أدخل رابطين على الأقل للمقارنة.').max(3),
    goal: z.string().trim().max(1000).optional(),
    userApproved: z.boolean().default(false),
    language: z.enum(['ar', 'en']).optional().default('ar'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'روابط المقارنة غير صالحة.' });
  }

  try {
    const result = await browserCompareUrls(parsed.data);
    return res.json(result);
  } catch (err) {
    return res.status(getErrStatus(err, 502)).json({
      error: getErrMessage(err, 'تعذّر مقارنة المصادر المطلوبة.'),
    });
  }
});

// =========================================================================
// 4. CODING AGENT & ISOLATED SANDBOX
// =========================================================================

const sandboxFileSchema = z.object({
  path: z.string().trim().min(1).max(120),
  content: z.string().max(60_000),
  language: z.string().trim().max(30).default('javascript'),
});

superRouter.post('/coding/run-sandbox', requireAuthForAi, aiLimit, (req, res) => {
  const schema = z.object({
    code: z.string().max(60_000),
    testCode: z.string().max(40_000).optional().default(''),
    timeoutMs: z.number().int().min(250).max(2000).optional().default(1500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'كود التشغيل غير صالح.' });
  }

  const result = runIsolatedJsSandbox(parsed.data);
  return res.json(result);
});

superRouter.post('/coding/ai-assist', requireAuthForAi, aiLimit, async (req, res) => {
  const schema = z.object({
    action: z.enum(['generate', 'fix', 'review', 'optimize', 'tests', 'docs']),
    prompt: z.string().trim().min(2, 'اكتب طلبك البرمجي بوضوح.').max(4000),
    files: z.array(sandboxFileSchema).max(8).default([]),
    framework: z.string().trim().max(40).optional().default('javascript'),
    language: z.enum(['ar', 'en']).optional().default('ar'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات طلب البرمجة غير صالحة.' });
  }

  try {
    const result = await runCodingAgentAction({
      action: parsed.data.action,
      prompt: parsed.data.prompt,
      files: parsed.data.files as SandboxProjectFile[],
      framework: parsed.data.framework,
      language: parsed.data.language,
    });
    return res.json(result);
  } catch (err) {
    return res.status(getErrStatus(err, 502)).json({
      error: getErrMessage(err, 'تعذّر تنفيذ مهمة وكيل البرمجة حالياً.'),
    });
  }
});

superRouter.get('/coding/projects', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(codingSandboxProjects)
      .where(eq(codingSandboxProjects.userId, req.dbUser!.id))
      .orderBy(desc(codingSandboxProjects.updatedAt))
      .limit(30);

    return res.json({
      projects: rows.map((p) => ({
        id: p.id,
        title: p.title,
        description: p.description,
        framework: p.framework,
        files: JSON.parse(p.filesJson || '[]'),
        versions: JSON.parse(p.versionsJson || '[]'),
        lastTestResult: p.lastTestResultJson ? JSON.parse(p.lastTestResultJson) : null,
        docsMarkdown: p.docsMarkdown,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      })),
    });
  } catch {
    return res.status(500).json({ error: 'تعذّر تحميل مشاريع البرمجة المحفوظة.' });
  }
});

superRouter.post('/coding/projects', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    title: z.string().trim().min(2, 'أدخل اسم المشروع البرمجي.').max(120),
    description: z.string().trim().max(1000).optional().default(''),
    framework: z.enum(['html', 'javascript', 'typescript']).optional().default('javascript'),
    files: z.array(sandboxFileSchema).min(1).max(12),
    docsMarkdown: z.string().max(40_000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات المشروع غير صالحة.' });
  }

  try {
    const initialSnapshot = [
      {
        version: 1,
        label: 'الإصدار الأولي',
        savedAtIso: new Date().toISOString(),
        files: parsed.data.files,
      },
    ];
    const [created] = await db
      .insert(codingSandboxProjects)
      .values({
        userId: req.dbUser!.id,
        title: parsed.data.title,
        description: parsed.data.description,
        framework: parsed.data.framework,
        filesJson: JSON.stringify(parsed.data.files),
        versionsJson: JSON.stringify(initialSnapshot),
        docsMarkdown: parsed.data.docsMarkdown || null,
      })
      .returning();

    return res.status(201).json({
      project: {
        id: created.id,
        title: created.title,
        description: created.description,
        framework: created.framework,
        files: parsed.data.files,
        versions: initialSnapshot,
        lastTestResult: null,
        docsMarkdown: created.docsMarkdown,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
      },
    });
  } catch {
    return res.status(500).json({ error: 'تعذّر حفظ المشروع البرمجي.' });
  }
});

superRouter.patch('/coding/projects/:id', requireAuth, async (req: AuthRequest, res) => {
  const projectId = parsePositiveInt(req.params.id);
  if (!projectId) return res.status(400).json({ error: 'معرّف المشروع غير صالح.' });

  const schema = z.object({
    title: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(1000).optional(),
    files: z.array(sandboxFileSchema).min(1).max(12).optional(),
    snapshotLabel: z.string().trim().max(80).optional(),
    lastTestResult: z.unknown().optional(),
    docsMarkdown: z.string().max(40_000).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'تحديث المشروع غير صالح.' });
  }

  try {
    const [existing] = await db
      .select()
      .from(codingSandboxProjects)
      .where(and(eq(codingSandboxProjects.id, projectId), eq(codingSandboxProjects.userId, req.dbUser!.id)))
      .limit(1);

    if (!existing) {
      return res.status(404).json({ error: 'لم يتم العثور على المشروع البرمجي في حسابك.' });
    }

    const existingVersions = JSON.parse(existing.versionsJson || '[]') as Array<{
      version: number;
      label: string;
      savedAtIso: string;
      files: SandboxProjectFile[];
    }>;

    let nextVersions = existingVersions;
    if (parsed.data.files && parsed.data.snapshotLabel) {
      nextVersions = [
        {
          version: (existingVersions[0]?.version || 0) + 1,
          label: parsed.data.snapshotLabel,
          savedAtIso: new Date().toISOString(),
          files: parsed.data.files as SandboxProjectFile[],
        },
        ...existingVersions,
      ].slice(0, 12);
    }

    const [updated] = await db
      .update(codingSandboxProjects)
      .set({
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
        ...(parsed.data.files !== undefined ? { filesJson: JSON.stringify(parsed.data.files) } : {}),
        ...(parsed.data.snapshotLabel ? { versionsJson: JSON.stringify(nextVersions) } : {}),
        ...(parsed.data.lastTestResult !== undefined
          ? { lastTestResultJson: JSON.stringify(parsed.data.lastTestResult) }
          : {}),
        ...(parsed.data.docsMarkdown !== undefined ? { docsMarkdown: parsed.data.docsMarkdown } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(codingSandboxProjects.id, projectId), eq(codingSandboxProjects.userId, req.dbUser!.id)))
      .returning();

    return res.json({
      project: {
        id: updated.id,
        title: updated.title,
        description: updated.description,
        framework: updated.framework,
        files: JSON.parse(updated.filesJson || '[]'),
        versions: JSON.parse(updated.versionsJson || '[]'),
        lastTestResult: updated.lastTestResultJson ? JSON.parse(updated.lastTestResultJson) : null,
        docsMarkdown: updated.docsMarkdown,
        createdAt: updated.createdAt,
        updatedAt: updated.updatedAt,
      },
    });
  } catch {
    return res.status(500).json({ error: 'تعذّر تحديث المشروع البرمجي.' });
  }
});

superRouter.delete('/coding/projects/:id', requireAuth, async (req: AuthRequest, res) => {
  const projectId = parsePositiveInt(req.params.id);
  if (!projectId) return res.status(400).json({ error: 'معرّف المشروع غير صالح.' });

  try {
    const deleted = await db
      .delete(codingSandboxProjects)
      .where(and(eq(codingSandboxProjects.id, projectId), eq(codingSandboxProjects.userId, req.dbUser!.id)))
      .returning({ id: codingSandboxProjects.id });
    if (deleted.length === 0) {
      return res.status(404).json({ error: 'المشروع غير موجود.' });
    }
    return res.json({ ok: true, id: projectId });
  } catch {
    return res.status(500).json({ error: 'تعذّر حذف المشروع البرمجي.' });
  }
});

// =========================================================================
// 5. MULTIMODAL INTELLIGENCE & VOICE AI & CREATIVE STUDIO
// =========================================================================

superRouter.post('/multimodal/analyze', requireAuthForAi, aiLimit, async (req, res) => {
  const schema = z.object({
    prompt: z.string().trim().max(4000).optional().default(''),
    language: z.enum(['ar', 'en']).optional().default('ar'),
    files: z
      .array(
        z.object({
          fileName: z.string().trim().min(1).max(200),
          mimeType: z.string().trim().max(120).default('application/octet-stream'),
          base64Data: z.string().min(4),
        })
      )
      .min(1, 'أرفق ملفاً واحداً على الأقل للتحليل.')
      .max(5),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات الملفات غير صالحة.' });
  }

  try {
    const result = await analyzeMultimodalBundle(parsed.data);
    return res.json(result);
  } catch (err) {
    return res.status(getErrStatus(err, 502)).json({
      error: getErrMessage(err, 'تعذّر تحليل الملفات متعددة الوسائط حالياً.'),
    });
  }
});

superRouter.post('/voice/turn', requireAuthForAi, aiLimit, async (req: AuthRequest, res) => {
  const schema = z.object({
    transcript: z.string().trim().min(1, 'الرسالة الصوتية فارغة.').max(2500),
    dialect: z.enum(['ar-SA', 'ar-IQ', 'en-US']).optional().default('ar-SA'),
    history: z
      .array(
        z.object({
          role: z.enum(['user', 'assistant']),
          text: z.string().max(2000),
        })
      )
      .max(12)
      .optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'المدخل الصوتي غير صالح.' });
  }

  try {
    const result = await runVoiceAiTurn({
      transcript: parsed.data.transcript,
      dialect: parsed.data.dialect,
      history: parsed.data.history,
      userId: req.dbUser?.id,
    });
    return res.json(result);
  } catch (err) {
    return res.status(getErrStatus(err, 502)).json({
      error: getErrMessage(err, 'تعذّر توليد الرد الصوتي حالياً.'),
    });
  }
});

superRouter.post('/voice/transcribe', requireAuthForAi, aiLimit, async (req, res) => {
  const schema = z.object({
    base64Data: z.string().min(8, 'بيانات الصوت غير صالحة.'),
    mimeType: z.string().trim().max(80).optional().default('audio/webm'),
    language: z.enum(['ar', 'en']).optional().default('ar'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'ملف الصوت غير صالح.' });
  }

  try {
    const result = await transcribeAudioFile(parsed.data);
    return res.json(result);
  } catch (err) {
    return res.status(getErrStatus(err, 502)).json({
      error: getErrMessage(err, 'تعذّر تفريغ التسجيل الصوتي حالياً.'),
    });
  }
});

superRouter.post('/creative/generate', requireAuthForAi, aiLimit, async (req, res) => {
  const schema = z.object({
    taskType: z.enum([
      'script',
      'ad',
      'social',
      'reels_ideas',
      'storyboard',
      'marketing',
      'video_seo',
      'subtitles',
    ]),
    topic: z.string().trim().min(3, 'اكتب فكرة أو موضوع المحتوى الإبداعي.').max(2000),
    platform: z.string().trim().max(40).optional().default('reels'),
    tone: z.string().trim().max(120).optional().default('احترافية وجذابة'),
    language: z.enum(['ar', 'en']).optional().default('ar'),
    generateVisual: z.boolean().optional().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'مدخلات الاستوديو غير صالحة.' });
  }

  try {
    const result = await runCreativeStudioTask({
      taskType: parsed.data.taskType as CreativeStudioTaskType,
      topic: parsed.data.topic,
      platform: parsed.data.platform,
      tone: parsed.data.tone,
      language: parsed.data.language,
      generateVisual: parsed.data.generateVisual,
    });
    return res.json(result);
  } catch (err) {
    return res.status(getErrStatus(err, 502)).json({
      error: getErrMessage(err, 'تعذّر توليد المحتوى الإبداعي حالياً.'),
    });
  }
});

// =========================================================================
// 6. SMART MEMORY (STRICT USER ISOLATION + SENSITIVE CONTENT BLOCKER)
// =========================================================================

superRouter.get('/memory', requireAuth, async (req: AuthRequest, res) => {
  try {
    const scope = typeof req.query.scope === 'string' ? req.query.scope : 'all';
    const [settingsRows, memories] = await Promise.all([
      db
        .select({ memoryAutoSave: userSettings.memoryAutoSave })
        .from(userSettings)
        .where(eq(userSettings.userId, req.dbUser!.id))
        .limit(1),
      db
        .select()
        .from(userMemories)
        .where(eq(userMemories.userId, req.dbUser!.id))
        .orderBy(desc(userMemories.updatedAt))
        .limit(80),
    ]);

    const filtered =
      scope === 'user' || scope === 'project'
        ? memories.filter((m) => m.scope === scope)
        : memories;

    return res.json({
      memoryAutoSave: settingsRows[0]?.memoryAutoSave ?? true,
      memories: filtered,
    });
  } catch {
    return res.status(500).json({ error: 'تعذّر تحميل الذاكرة الذكية.' });
  }
});

superRouter.post('/memory', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    title: z.string().trim().min(2, 'أدخل عنواناً للذاكرة.').max(140),
    content: z.string().trim().min(3, 'أدخل محتوى الذاكرة.').max(2500),
    scope: z.enum(['user', 'project']).optional().default('user'),
    category: z.enum(['preference', 'fact', 'context', 'summary', 'decision']).optional().default('context'),
    projectId: z.number().int().positive().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات الذاكرة غير صالحة.' });
  }

  // Strictly block saving API keys, passwords, OTP codes, private keys, or card numbers
  const check = detectSensitiveMemoryContent(`${parsed.data.title}\n${parsed.data.content}`);
  if (check.blocked) {
    return res.status(400).json({ error: check.reasonAr });
  }

  try {
    // Verify project ownership if projectId provided
    let safeProjectId: number | null = null;
    if (parsed.data.projectId) {
      const [proj] = await db
        .select({ id: pmProjects.id })
        .from(pmProjects)
        .where(and(eq(pmProjects.id, parsed.data.projectId), eq(pmProjects.userId, req.dbUser!.id)))
        .limit(1);
      if (!proj) {
        return res.status(404).json({ error: 'المشروع المحدد غير موجود في حسابك.' });
      }
      safeProjectId = proj.id;
    }

    const [created] = await db
      .insert(userMemories)
      .values({
        userId: req.dbUser!.id,
        projectId: safeProjectId,
        scope: safeProjectId ? 'project' : parsed.data.scope,
        category: parsed.data.category,
        title: parsed.data.title,
        content: parsed.data.content,
        autoSaved: false,
      })
      .returning();

    return res.status(201).json({ memory: created });
  } catch {
    return res.status(500).json({ error: 'تعذّر حفظ عنصر الذاكرة.' });
  }
});

superRouter.patch('/memory/settings', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({ memoryAutoSave: z.boolean() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'قيمة الإعداد غير صالحة.' });
  }

  try {
    await db
      .insert(userSettings)
      .values({
        userId: req.dbUser!.id,
        memoryAutoSave: parsed.data.memoryAutoSave,
      })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: { memoryAutoSave: parsed.data.memoryAutoSave, updatedAt: new Date() },
      });
    return res.json({ ok: true, memoryAutoSave: parsed.data.memoryAutoSave });
  } catch {
    return res.status(500).json({ error: 'تعذّر تحديث إعداد الحفظ التلقائي للذاكرة.' });
  }
});

superRouter.patch('/memory/:id', requireAuth, async (req: AuthRequest, res) => {
  const memId = parsePositiveInt(req.params.id);
  if (!memId) return res.status(400).json({ error: 'معرّف الذاكرة غير صالح.' });

  const schema = z.object({
    title: z.string().trim().min(2).max(140).optional(),
    content: z.string().trim().min(3).max(2500).optional(),
    category: z.enum(['preference', 'fact', 'context', 'summary', 'decision']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات التعديل غير صالحة.' });
  }

  const combined = `${parsed.data.title || ''}\n${parsed.data.content || ''}`;
  const check = detectSensitiveMemoryContent(combined);
  if (check.blocked) {
    return res.status(400).json({ error: check.reasonAr });
  }

  try {
    const [updated] = await db
      .update(userMemories)
      .set({
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.content !== undefined ? { content: parsed.data.content } : {}),
        ...(parsed.data.category !== undefined ? { category: parsed.data.category } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(userMemories.id, memId), eq(userMemories.userId, req.dbUser!.id)))
      .returning();

    if (!updated) {
      return res.status(404).json({ error: 'عنصر الذاكرة غير موجود في حسابك.' });
    }
    return res.json({ memory: updated });
  } catch {
    return res.status(500).json({ error: 'تعذّر تعديل عنصر الذاكرة.' });
  }
});

superRouter.delete('/memory/:id', requireAuth, async (req: AuthRequest, res) => {
  const memId = parsePositiveInt(req.params.id);
  if (!memId) return res.status(400).json({ error: 'معرّف الذاكرة غير صالح.' });

  try {
    const deleted = await db
      .delete(userMemories)
      .where(and(eq(userMemories.id, memId), eq(userMemories.userId, req.dbUser!.id)))
      .returning({ id: userMemories.id });
    if (deleted.length === 0) {
      return res.status(404).json({ error: 'عنصر الذاكرة غير موجود.' });
    }
    return res.json({ ok: true, id: memId });
  } catch {
    return res.status(500).json({ error: 'تعذّر حذف عنصر الذاكرة.' });
  }
});

// =========================================================================
// 7. AUTOMATION WORKFLOWS (REUSABLE + APPROVAL GATE)
// =========================================================================

const workflowStepSchema = z.object({
  title: z.string().trim().min(2).max(120),
  agentId: z.enum([
    'planning',
    'research',
    'coding',
    'creative',
    'data',
    'review',
    'security',
    'final_judge',
  ]),
  instruction: z.string().trim().min(3).max(1200),
});

superRouter.get('/workflows', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(automationWorkflows)
      .where(eq(automationWorkflows.userId, req.dbUser!.id))
      .orderBy(desc(automationWorkflows.updatedAt))
      .limit(40);

    return res.json({
      workflows: rows.map((w) => ({
        id: w.id,
        name: w.name,
        description: w.description,
        triggerType: w.triggerType,
        requiresApproval: w.requiresApproval,
        steps: JSON.parse(w.stepsJson || '[]'),
        lastStatus: w.lastStatus,
        lastOutput: w.lastOutputJson ? JSON.parse(w.lastOutputJson) : null,
        runCount: w.runCount,
        lastRunAt: w.lastRunAt,
        createdAt: w.createdAt,
        updatedAt: w.updatedAt,
      })),
    });
  } catch {
    return res.status(500).json({ error: 'تعذّر تحميل مسارات الأتمتة.' });
  }
});

superRouter.post('/workflows', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    name: z.string().trim().min(2, 'أدخل اسم مسار العمل (Workflow).').max(120),
    description: z.string().trim().max(600).optional().default(''),
    requiresApproval: z.boolean().optional().default(true),
    steps: z.array(workflowStepSchema).min(1, 'أضف خطوة واحدة على الأقل.').max(6),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات مسار العمل غير صالحة.' });
  }

  try {
    const [created] = await db
      .insert(automationWorkflows)
      .values({
        userId: req.dbUser!.id,
        name: parsed.data.name,
        description: parsed.data.description,
        requiresApproval: parsed.data.requiresApproval,
        stepsJson: JSON.stringify(parsed.data.steps),
      })
      .returning();

    return res.status(201).json({
      workflow: {
        id: created.id,
        name: created.name,
        description: created.description,
        triggerType: created.triggerType,
        requiresApproval: created.requiresApproval,
        steps: parsed.data.steps,
        lastStatus: created.lastStatus,
        lastOutput: null,
        runCount: created.runCount,
        lastRunAt: created.lastRunAt,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
      },
    });
  } catch {
    return res.status(500).json({ error: 'تعذّر إنشاء مسار الأتمتة.' });
  }
});

superRouter.post('/workflows/:id/run', requireAuth, aiLimit, async (req: AuthRequest, res) => {
  const workflowId = parsePositiveInt(req.params.id);
  if (!workflowId) return res.status(400).json({ error: 'معرّف المسار غير صالح.' });

  const schema = z.object({
    inputContext: z.string().trim().max(2500).optional().default(''),
    approved: z.boolean().optional().default(false),
    language: z.enum(['ar', 'en']).optional().default('ar'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'مدخلات تشغيل المسار غير صالحة.' });
  }

  try {
    const [wf] = await db
      .select()
      .from(automationWorkflows)
      .where(and(eq(automationWorkflows.id, workflowId), eq(automationWorkflows.userId, req.dbUser!.id)))
      .limit(1);

    if (!wf) {
      return res.status(404).json({ error: 'مسار الأتمتة غير موجود في حسابك.' });
    }

    if (wf.requiresApproval && !parsed.data.approved) {
      return res.status(400).json({
        error: 'يتطلب هذا المسار موافقتك الصريحة قبل التشغيل.',
        code: 'APPROVAL_REQUIRED',
      });
    }

    const wfSteps = JSON.parse(wf.stepsJson || '[]') as Array<{
      title: string;
      agentId: MultiAgentRoleId;
      instruction: string;
    }>;

    const goalText = [
      `مسار عمل مؤتمت: ${wf.name}`,
      wf.description ? `الوصف: ${wf.description}` : '',
      parsed.data.inputContext ? `سياق الإدخال: ${parsed.data.inputContext}` : '',
      'الخطوات المطلوبة:',
      ...wfSteps.map((s, idx) => `${idx + 1}. ${s.title} (${s.agentId}): ${s.instruction}`),
    ]
      .filter(Boolean)
      .join('\n');

    const requestedAgents = Array.from(new Set(wfSteps.map((s) => s.agentId)));

    await db
      .update(automationWorkflows)
      .set({ lastStatus: 'running', updatedAt: new Date() })
      .where(eq(automationWorkflows.id, wf.id));

    const result = await runSuperAgentExecution({
      userId: req.dbUser!.id,
      goal: goalText,
      mode: 'smart',
      requestedAgents,
      language: parsed.data.language,
    });

    const summaryOutput = {
      runId: result.runId,
      status: result.status,
      finalOutput: result.finalOutput,
      totalDurationMs: result.totalDurationMs,
      executedAtIso: new Date().toISOString(),
    };

    await db
      .update(automationWorkflows)
      .set({
        lastStatus: result.status === 'completed' ? 'completed' : 'failed',
        lastOutputJson: JSON.stringify(summaryOutput),
        runCount: wf.runCount + 1,
        lastRunAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(automationWorkflows.id, wf.id));

    return res.json({ workflowId: wf.id, ...summaryOutput, steps: result.steps });
  } catch (err) {
    return res.status(getErrStatus(err, 502)).json({
      error: getErrMessage(err, 'تعذّر تشغيل مسار الأتمتة.'),
    });
  }
});

superRouter.delete('/workflows/:id', requireAuth, async (req: AuthRequest, res) => {
  const workflowId = parsePositiveInt(req.params.id);
  if (!workflowId) return res.status(400).json({ error: 'معرّف المسار غير صالح.' });

  try {
    const deleted = await db
      .delete(automationWorkflows)
      .where(and(eq(automationWorkflows.id, workflowId), eq(automationWorkflows.userId, req.dbUser!.id)))
      .returning({ id: automationWorkflows.id });
    if (deleted.length === 0) {
      return res.status(404).json({ error: 'مسار الأتمتة غير موجود.' });
    }
    return res.json({ ok: true, id: workflowId });
  } catch {
    return res.status(500).json({ error: 'تعذّر حذف مسار الأتمتة.' });
  }
});

// =========================================================================
// 8. CONTROL CENTER — USER DASHBOARD & ADMIN TELEMETRY CENTER
// =========================================================================

superRouter.get('/user-overview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const uid = req.dbUser!.id;
    const [runsCount, memCount, sandboxCount, wfCount, projCount, usageCount, recentRuns] =
      await Promise.all([
        db.select({ c: count() }).from(superAgentRuns).where(eq(superAgentRuns.userId, uid)),
        db.select({ c: count() }).from(userMemories).where(eq(userMemories.userId, uid)),
        db.select({ c: count() }).from(codingSandboxProjects).where(eq(codingSandboxProjects.userId, uid)),
        db.select({ c: count() }).from(automationWorkflows).where(eq(automationWorkflows.userId, uid)),
        db.select({ c: count() }).from(pmProjects).where(eq(pmProjects.userId, uid)),
        db.select({ c: count() }).from(usageLogs).where(eq(usageLogs.userId, uid)),
        db
          .select({
            id: superAgentRuns.id,
            mode: superAgentRuns.mode,
            status: superAgentRuns.status,
            goal: superAgentRuns.goal,
            totalDurationMs: superAgentRuns.totalDurationMs,
            updatedAt: superAgentRuns.updatedAt,
          })
          .from(superAgentRuns)
          .where(eq(superAgentRuns.userId, uid))
          .orderBy(desc(superAgentRuns.updatedAt))
          .limit(8),
      ]);

    return res.json({
      user: {
        id: req.dbUser!.id,
        displayName: req.dbUser!.displayName,
        email: req.dbUser!.email,
        role: req.dbUser!.role,
        planTier: req.dbUser!.planTier,
      },
      counts: {
        agentRuns: Number(runsCount[0]?.c || 0),
        memories: Number(memCount[0]?.c || 0),
        codingProjects: Number(sandboxCount[0]?.c || 0),
        workflows: Number(wfCount[0]?.c || 0),
        workspaceProjects: Number(projCount[0]?.c || 0),
        totalUsageEvents: Number(usageCount[0]?.c || 0),
      },
      recentRuns,
    });
  } catch {
    return res.status(500).json({ error: 'تعذّر تحميل لوحة تحكم المستخدم.' });
  }
});

superRouter.get('/admin-overview', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const [engineCenter, userCount, runsCount, memCount, sandboxCount, wfCount, topTools] =
      await Promise.all([
        getAdminEngineCenterSnapshot(false),
        db.select({ c: count() }).from(users),
        db.select({ c: count() }).from(superAgentRuns),
        db.select({ c: count() }).from(userMemories),
        db.select({ c: count() }).from(codingSandboxProjects),
        db.select({ c: count() }).from(automationWorkflows),
        db
          .select({
            toolSlug: usageLogs.toolSlug,
            hits: sql<number>`count(*)::int`,
          })
          .from(usageLogs)
          .groupBy(usageLogs.toolSlug)
          .orderBy(desc(sql`count(*)`))
          .limit(8),
      ]);

    return res.json({
      verifiedCostUsd: 0,
      platformTotals: {
        users: Number(userCount[0]?.c || 0),
        superAgentRuns: Number(runsCount[0]?.c || 0),
        memories: Number(memCount[0]?.c || 0),
        codingProjects: Number(sandboxCount[0]?.c || 0),
        workflows: Number(wfCount[0]?.c || 0),
      },
      topTools,
      engineCenter,
    });
  } catch (err) {
    console.error('[Super Control Center] admin-overview error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل مركز تحكم الإدارة.' });
  }
});
