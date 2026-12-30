/**
 * DABERHA AI — Personal Intelligence & Task Continuity Routes (/api/intelligence/*)
 *
 * Strictly enforces:
 * - Server-side authentication (requireAuth) on all personal memory, settings, and task routes
 * - Absolute userId ownership isolation on every DB read/write/delete
 * - Zero API key exposure
 * - Explicit user approval gate before sensitive task operations
 */

import { Router } from 'express';
import { z } from 'zod';
import {
  analyzeUserIntent,
  reviewAnswerQuality,
} from '../../utils/personalIntelligenceLogic.ts';
import { requireAuth, type AuthRequest } from '../authMiddleware.ts';
import {
  approvePersistentTaskForOwner,
  clearAllUserMemoriesForOwner,
  createPersistentTaskForOwner,
  createUserMemoryForOwner,
  deletePersistentTaskForOwner,
  deleteUserMemoryForOwner,
  getUserIntelligenceSettings,
  listPersistentTasksForOwner,
  listUserMemoriesForOwner,
  listUserSavedProjectContexts,
  pausePersistentTaskForOwner,
  resumePersistentTaskForOwner,
  updateUserIntelligenceSettings,
  updateUserMemoryForOwner,
} from '../personalIntelligenceService.ts';
import { createRateLimitMiddleware, getClientIp } from '../security.ts';

export const personalIntelligenceRouter = Router();
const aiLimit = createRateLimitMiddleware('ai');

function parsePositiveInt(val: unknown): number | null {
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// GET /api/intelligence/profile — Unified personal intelligence settings, memories, project context & tasks
personalIntelligenceRouter.get('/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    const [settings, memories, projectContexts, tasks] = await Promise.all([
      getUserIntelligenceSettings(userId),
      listUserMemoriesForOwner({ userId }),
      listUserSavedProjectContexts(userId),
      listPersistentTasksForOwner(userId),
    ]);

    return res.json({
      settings,
      memories,
      projectContexts,
      tasks,
      stats: {
        totalMemories: memories.length,
        activeMemories: memories.filter((m) => m.isActive).length,
        projectMemories: memories.filter((m) => m.scope === 'project').length,
        userMemories: memories.filter((m) => m.scope === 'user').length,
        activeTasks: tasks.filter((t) => t.status !== 'completed').length,
      },
    });
  } catch (err) {
    console.error('GET /api/intelligence/profile error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل بيانات الذكاء الشخصي حالياً.' });
  }
});

// PATCH /api/intelligence/settings — Control personal intelligence, memory, auto-save, strict free mode, style
personalIntelligenceRouter.patch('/settings', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    preferredLanguage: z.enum(['ar', 'en']).optional(),
    preferredDialect: z.enum(['iraqi', 'msa', 'gulf', 'egyptian', 'levantine', 'english']).optional(),
    memoryEnabled: z.boolean().optional(),
    memoryAutoSave: z.boolean().optional(),
    personalIntelligenceEnabled: z.boolean().optional(),
    responseStyle: z.enum(['concise', 'balanced', 'detailed']).optional(),
    strictFreeMode: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'قيم إعدادات الذكاء الشخصي غير صالحة.' });
  }

  try {
    const updated = await updateUserIntelligenceSettings(req.dbUser!.id, parsed.data);
    return res.json({ ok: true, settings: updated });
  } catch (err) {
    console.error('PATCH /api/intelligence/settings error:', err);
    return res.status(500).json({ error: 'تعذّر حفظ إعدادات الذكاء الشخصي.' });
  }
});

// =========================================================================
// ISOLATED PERSONAL MEMORY ENDPOINTS
// =========================================================================

personalIntelligenceRouter.get('/memories', requireAuth, async (req: AuthRequest, res) => {
  try {
    const scope =
      req.query.scope === 'user' || req.query.scope === 'project' ? req.query.scope : 'all';
    const projectId = parsePositiveInt(req.query.projectId);
    const memories = await listUserMemoriesForOwner({
      userId: req.dbUser!.id,
      scope,
      projectId,
    });
    return res.json({ memories });
  } catch (err) {
    console.error('GET /api/intelligence/memories error:', err);
    return res.status(500).json({ error: 'تعذّر جلب الذاكرة الدائمة.' });
  }
});

personalIntelligenceRouter.post('/memories', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    title: z.string().trim().min(2, 'يرجى كتابة عنوان واضح للذكرى.').max(140),
    content: z.string().trim().min(3, 'يرجى كتابة محتوى الذكرى.').max(2500),
    scope: z.enum(['user', 'project']).optional().default('user'),
    category: z.enum(['preference', 'fact', 'context', 'summary', 'decision']).optional().default('context'),
    projectId: z.number().int().positive().nullable().optional(),
    importance: z.number().int().min(1).max(5).optional().default(3),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات الذاكرة غير صالحة.' });
  }

  try {
    const result = await createUserMemoryForOwner({
      userId: req.dbUser!.id,
      ...parsed.data,
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.status(201).json({ memory: result.memory });
  } catch (err) {
    console.error('POST /api/intelligence/memories error:', err);
    return res.status(500).json({ error: 'تعذّر حفظ عنصر الذاكرة.' });
  }
});

personalIntelligenceRouter.patch('/memories/:id', requireAuth, async (req: AuthRequest, res) => {
  const memoryId = parsePositiveInt(req.params.id);
  if (!memoryId) return res.status(400).json({ error: 'معرّف الذكرى غير صالح.' });

  const schema = z.object({
    title: z.string().trim().min(2).max(140).optional(),
    content: z.string().trim().min(3).max(2500).optional(),
    category: z.enum(['preference', 'fact', 'context', 'summary', 'decision']).optional(),
    isActive: z.boolean().optional(),
    importance: z.number().int().min(1).max(5).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات التعديل غير صالحة.' });
  }

  try {
    const result = await updateUserMemoryForOwner({
      userId: req.dbUser!.id,
      memoryId,
      ...parsed.data,
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ memory: result.memory });
  } catch (err) {
    console.error('PATCH /api/intelligence/memories/:id error:', err);
    return res.status(500).json({ error: 'تعذّر تعديل عنصر الذاكرة.' });
  }
});

personalIntelligenceRouter.delete('/memories/:id', requireAuth, async (req: AuthRequest, res) => {
  const memoryId = parsePositiveInt(req.params.id);
  if (!memoryId) return res.status(400).json({ error: 'معرّف الذكرى غير صالح.' });

  try {
    const ok = await deleteUserMemoryForOwner(req.dbUser!.id, memoryId);
    if (!ok) {
      return res.status(404).json({ error: 'عنصر الذاكرة غير موجود في حسابك.' });
    }
    return res.json({ ok: true, id: memoryId });
  } catch (err) {
    console.error('DELETE /api/intelligence/memories/:id error:', err);
    return res.status(500).json({ error: 'تعذّر حذف عنصر الذاكرة.' });
  }
});

personalIntelligenceRouter.delete('/memories', requireAuth, async (req: AuthRequest, res) => {
  try {
    const count = await clearAllUserMemoriesForOwner(
      req.dbUser!.id,
      req.dbUser!.email,
      getClientIp(req)
    );
    return res.json({ ok: true, deletedCount: count });
  } catch (err) {
    console.error('DELETE /api/intelligence/memories error:', err);
    return res.status(500).json({ error: 'تعذّر مسح الذاكرة الدائمة.' });
  }
});

// =========================================================================
// INTENT ANALYSIS & ANSWER QUALITY CHECK PROBES
// =========================================================================

personalIntelligenceRouter.post('/analyze-intent', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    message: z.string().trim().min(1).max(4000),
    historyCount: z.number().int().min(0).max(200).optional().default(0),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'يرجى إدخال رسالة لتحليل النية.' });
  }
  const settings = await getUserIntelligenceSettings(req.dbUser!.id);
  const analysis = analyzeUserIntent({
    message: parsed.data.message,
    historyCount: parsed.data.historyCount,
    preferredDialect: settings.preferredDialect,
    responseStyle: settings.responseStyle,
  });
  return res.json({ analysis });
});

personalIntelligenceRouter.post('/quality-check', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    userMessage: z.string().trim().min(1).max(4000),
    answer: z.string().max(24000),
    hadAttachment: z.boolean().optional().default(false),
    hadLiveSearch: z.boolean().optional().default(false),
    hadToolExecution: z.boolean().optional().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'بيانات فحص الجودة غير صالحة.' });
  }
  const intent = analyzeUserIntent({ message: parsed.data.userMessage });
  const report = reviewAnswerQuality({
    userMessage: parsed.data.userMessage,
    answer: parsed.data.answer,
    intent,
    hadAttachment: parsed.data.hadAttachment,
    hadLiveSearch: parsed.data.hadLiveSearch,
    hadToolExecution: parsed.data.hadToolExecution,
  });
  return res.json({ intent, report });
});

// =========================================================================
// RESUMABLE PERSISTENT TASK CONTINUITY ENDPOINTS
// =========================================================================

personalIntelligenceRouter.get('/tasks', requireAuth, async (req: AuthRequest, res) => {
  try {
    const tasks = await listPersistentTasksForOwner(req.dbUser!.id);
    return res.json({ tasks });
  } catch (err) {
    console.error('GET /api/intelligence/tasks error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل المهام المستمرة.' });
  }
});

personalIntelligenceRouter.post('/tasks', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    title: z.string().trim().min(2).max(120).optional(),
    goal: z.string().trim().min(5, 'يرجى كتابة هدف واضح للمهمة (5 أحرف على الأقل).').max(4000),
    language: z.enum(['ar', 'en']).optional().default('ar'),
    projectId: z.number().int().positive().nullable().optional(),
    conversationId: z.number().int().positive().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات المهمة غير صالحة.' });
  }

  try {
    const task = await createPersistentTaskForOwner({
      userId: req.dbUser!.id,
      ...parsed.data,
    });
    return res.status(201).json({ task });
  } catch (err) {
    console.error('POST /api/intelligence/tasks error:', err);
    return res.status(500).json({ error: 'تعذّر إنشاء المهمة المستمرة.' });
  }
});

personalIntelligenceRouter.post('/tasks/:id/approve', requireAuth, async (req: AuthRequest, res) => {
  const taskId = parsePositiveInt(req.params.id);
  if (!taskId) return res.status(400).json({ error: 'معرّف المهمة غير صالح.' });

  try {
    const task = await approvePersistentTaskForOwner(req.dbUser!.id, taskId);
    if (!task) return res.status(404).json({ error: 'المهمة غير موجودة في حسابك.' });
    return res.json({ ok: true, task });
  } catch (err) {
    console.error('POST /api/intelligence/tasks/:id/approve error:', err);
    return res.status(500).json({ error: 'تعذّر تسجيل الموافقة على المهمة.' });
  }
});

personalIntelligenceRouter.post('/tasks/:id/pause', requireAuth, async (req: AuthRequest, res) => {
  const taskId = parsePositiveInt(req.params.id);
  if (!taskId) return res.status(400).json({ error: 'معرّف المهمة غير صالح.' });

  try {
    const task = await pausePersistentTaskForOwner(req.dbUser!.id, taskId);
    if (!task) return res.status(404).json({ error: 'المهمة غير موجودة في حسابك.' });
    return res.json({ ok: true, task });
  } catch (err) {
    console.error('POST /api/intelligence/tasks/:id/pause error:', err);
    return res.status(500).json({ error: 'تعذّر إيقاف المهمة مؤقتاً.' });
  }
});

personalIntelligenceRouter.post('/tasks/:id/resume', requireAuth, aiLimit, async (req: AuthRequest, res) => {
  const taskId = parsePositiveInt(req.params.id);
  if (!taskId) return res.status(400).json({ error: 'معرّف المهمة غير صالح.' });

  const schema = z.object({
    maxSteps: z.number().int().min(1).max(6).optional().default(1),
  });
  const parsed = schema.safeParse(req.body || {});
  const maxSteps = parsed.success ? parsed.data.maxSteps : 1;

  const controller = new AbortController();
  req.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const result = await resumePersistentTaskForOwner({
      userId: req.dbUser!.id,
      taskId,
      maxStepsThisCall: maxSteps,
      signal: controller.signal,
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({
      ok: true,
      task: result.task,
      stepsExecutedNow: result.stepsExecutedNow,
      pausedForApproval: result.pausedForApproval,
    });
  } catch (err) {
    console.error('POST /api/intelligence/tasks/:id/resume error:', err);
    return res.status(500).json({ error: 'تعذّر استكمال تنفيذ المهمة حالياً.' });
  }
});

personalIntelligenceRouter.delete('/tasks/:id', requireAuth, async (req: AuthRequest, res) => {
  const taskId = parsePositiveInt(req.params.id);
  if (!taskId) return res.status(400).json({ error: 'معرّف المهمة غير صالح.' });

  try {
    const ok = await deletePersistentTaskForOwner(req.dbUser!.id, taskId);
    if (!ok) return res.status(404).json({ error: 'المهمة غير موجودة في حسابك.' });
    return res.json({ ok: true, id: taskId });
  } catch (err) {
    console.error('DELETE /api/intelligence/tasks/:id error:', err);
    return res.status(500).json({ error: 'تعذّر حذف المهمة.' });
  }
});
