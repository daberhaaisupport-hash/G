/**
 * DABERHA AI 5.0 – PROJECT MASTER API Routes (/api/pm/*)
 * All endpoints validate inputs with Zod, enforce per-user DB isolation on persisted data,
 * abort upstream AI calls when clients disconnect, and never expose API keys.
 */

import { Router, type Response } from 'express';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  pmAgentRuns,
  pmMemoryEntries,
  pmProjectFiles,
  pmProjects,
  pmTasks,
  usageLogs,
} from '../../db/schema.ts';
import {
  APP_CATEGORIES,
  classifyAgentForPrompt,
  computeLineDiff,
  computeProjectProgress,
  extractJsonObjectSafe,
  PM_AGENT_MAP,
  PM_AGENTS,
  PM_READY_TEMPLATES,
  WEBSITE_SITE_TYPES,
  type PmAgentKey,
} from '../../utils/projectMasterLogic.ts';
import { optionalAuth, requireAuth, requireAuthForAi, type AuthRequest } from '../authMiddleware.ts';
import {
  buildProjectZipBuffer,
  generateDocumentBinary,
  type DocumentOutputFormat,
  type StructuredDocumentPayload,
} from '../documentFactory.ts';
import { parseIntelFile } from '../fileIntelligence.ts';
import { generateImageWithGemini, GeminiServiceError } from '../gemini.ts';
import { GroqServiceError } from '../groq.ts';
import {
  getModelCenterStatus,
  runModelCenterText,
  type ModelCenterMode,
  type ModelCenterProviderChoice,
} from '../modelCenter.ts';
import { OpenRouterServiceError } from '../openrouter.ts';
import { getUserEffectiveEntitlement } from '../payments/subscriptionService.ts';
import { createRateLimitMiddleware } from '../security.ts';
import { runSmartResearch } from '../smartResearch.ts';

export const pmRouter = Router();

const pmRateLimiter = createRateLimitMiddleware('ai');

function createClientAbortSignal(res: Response): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  };
  res.on('close', onClose);
  return {
    signal: controller.signal,
    cleanup: () => res.off('close', onClose),
  };
}

function sendPmError(res: Response, err: unknown, fallbackAr: string) {
  if (res.headersSent) return;
  if (err instanceof GeminiServiceError || err instanceof GroqServiceError || err instanceof OpenRouterServiceError) {
    if (err.statusCode === 499) {
      return res.status(499).json({ error: err.message, code: err.code });
    }
    return res.status(err.statusCode).json({ error: err.message, code: err.code });
  }
  const msg = err instanceof Error ? err.message : fallbackAr;
  return res.status(500).json({ error: msg || fallbackAr });
}

async function logPmUsage(params: {
  userId?: number;
  toolSlug: string;
  modelName: string;
  status: 'success' | 'error';
  tokensEstimate?: number;
  durationMs?: number;
}) {
  try {
    await db.insert(usageLogs).values({
      userId: params.userId ?? null,
      toolSlug: params.toolSlug.slice(0, 60),
      modelName: params.modelName.slice(0, 96),
      status: params.status,
      tokensEstimate: Math.max(0, Math.floor(params.tokensEstimate ?? 0)),
      durationMs: Math.max(0, Math.floor(params.durationMs ?? 0)),
    });
  } catch {
    // Non-fatal telemetry failure
  }
}

async function appendProjectMemoryIfOwned(params: {
  projectId?: number;
  userId?: number;
  entryType: string;
  title: string;
  content: string;
  metadata?: Record<string, unknown>;
}) {
  if (!params.projectId || !params.userId) return;
  try {
    const [owned] = await db
      .select({ id: pmProjects.id })
      .from(pmProjects)
      .where(and(eq(pmProjects.id, params.projectId), eq(pmProjects.userId, params.userId)))
      .limit(1);
    if (!owned) return;
    await db.insert(pmMemoryEntries).values({
      projectId: params.projectId,
      userId: params.userId,
      entryType: params.entryType,
      title: params.title.slice(0, 140),
      content: params.content.slice(0, 20_000),
      metadataJson: params.metadata ? JSON.stringify(params.metadata) : null,
    });
    await db
      .update(pmProjects)
      .set({ updatedAt: new Date() })
      .where(eq(pmProjects.id, params.projectId));
  } catch {
    // Non-fatal
  }
}

async function getProjectContextSnippet(projectId?: number, userId?: number): Promise<string> {
  if (!projectId || !userId) return '';
  try {
    const [proj] = await db
      .select()
      .from(pmProjects)
      .where(and(eq(pmProjects.id, projectId), eq(pmProjects.userId, userId)))
      .limit(1);
    if (!proj) return '';

    const memories = await db
      .select()
      .from(pmMemoryEntries)
      .where(and(eq(pmMemoryEntries.projectId, projectId), eq(pmMemoryEntries.userId, userId)))
      .orderBy(desc(pmMemoryEntries.createdAt))
      .limit(6);

    const tasks = await db
      .select({ title: pmTasks.title, status: pmTasks.status })
      .from(pmTasks)
      .where(and(eq(pmTasks.projectId, projectId), eq(pmTasks.userId, userId)))
      .orderBy(asc(pmTasks.stepOrder))
      .limit(12);

    const lines = [
      `اسم المشروع النشط: ${proj.title}`,
      `النوع: ${proj.projectType} | الحالة: ${proj.status} | التقدم: ${proj.progressPercent}%`,
      proj.description ? `الوصف: ${proj.description.slice(0, 600)}` : '',
      tasks.length
        ? `المهام: ${tasks.map((t) => `[${t.status}] ${t.title}`).join(' ؛ ')}`
        : '',
      memories.length
        ? `أحدث ذاكرة المشروع:\n${memories.map((m) => `- (${m.entryType}) ${m.title}: ${m.content.slice(0, 300)}`).join('\n')}`
        : '',
    ].filter(Boolean);

    return lines.join('\n');
  } catch {
    return '';
  }
}

// ==========================================
// 1. CATALOG & AI MODEL CENTER
// ==========================================

pmRouter.get('/models', async (_req, res) => {
  try {
    const status = await getModelCenterStatus();
    return res.json(status);
  } catch (err) {
    return sendPmError(res, err, 'تعذّر جلب حالة مركز النماذج.');
  }
});

pmRouter.get('/catalog', (_req, res) => {
  return res.json({
    agents: PM_AGENTS,
    templates: PM_READY_TEMPLATES,
    websiteTypes: WEBSITE_SITE_TYPES,
    appCategories: APP_CATEGORIES,
  });
});

// ==========================================
// 2. PROJECT MASTER CRUD (STRICT USER ISOLATION)
// ==========================================

pmRouter.get('/projects', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(pmProjects)
      .where(eq(pmProjects.userId, req.dbUser!.id))
      .orderBy(desc(pmProjects.updatedAt))
      .limit(100);
    return res.json({ projects: rows });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر جلب مشاريعك.');
  }
});

pmRouter.post('/projects', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      title: z.string().trim().min(2).max(160),
      description: z.string().max(4000).optional(),
      projectType: z
        .enum(['website', 'app', 'brand', 'business', 'content', 'document', 'code', 'research', 'general'])
        .optional(),
      status: z.enum(['draft', 'in_progress', 'completed', 'archived']).optional(),
      isSaved: z.boolean().optional(),
      language: z.enum(['ar', 'en']).optional(),
      ideaPlan: z.unknown().optional(),
      techStack: z.array(z.string()).optional(),
      initialTasks: z
        .array(
          z.object({
            phase: z.string().max(80).optional(),
            title: z.string().min(2).max(180),
            description: z.string().max(1500).optional(),
            agentKey: z.string().max(40).optional(),
          })
        )
        .max(25)
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى إدخال عنوان صالح للمشروع (حرفين على الأقل).' });
    }

    const [entitlement, [existingCountRow]] = await Promise.all([
      getUserEffectiveEntitlement(req.dbUser!.id, req.dbUser!.planTier),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(pmProjects)
        .where(eq(pmProjects.userId, req.dbUser!.id)),
    ]);

    if (!entitlement.entitlements.allowProjectMaster) {
      return res.status(403).json({
        error: 'أداة Project Master غير مشمولة في باقتك الحالية. يمكنك الترقية من صفحة /pricing.',
      });
    }
    const maxProjects = entitlement.planRow?.maxProjects ?? 15;
    if ((existingCountRow?.count ?? 0) >= maxProjects) {
      return res.status(403).json({
        error: `وصلت إلى الحد الأقصى للمشاريع المسموح بها في باقتك (${maxProjects} مشروعاً). يمكنك الترقية من صفحة /pricing.`,
      });
    }

    const [created] = await db
      .insert(pmProjects)
      .values({
        userId: req.dbUser!.id,
        title: parsed.data.title,
        description: parsed.data.description || '',
        projectType: parsed.data.projectType || 'general',
        status: parsed.data.status || 'in_progress',
        isSaved: parsed.data.isSaved ?? false,
        language: parsed.data.language || 'ar',
        ideaPlanJson: parsed.data.ideaPlan ? JSON.stringify(parsed.data.ideaPlan) : null,
        techStackJson: parsed.data.techStack ? JSON.stringify(parsed.data.techStack) : null,
      })
      .returning();

    // Seed initial memory entry
    await db.insert(pmMemoryEntries).values({
      projectId: created.id,
      userId: req.dbUser!.id,
      entryType: 'description',
      title: 'تأسيس المشروع',
      content: parsed.data.description || `تم إنشاء مشروع "${created.title}" بنجاح.`,
    });

    // Seed tasks if provided
    let createdTasks: Array<typeof pmTasks.$inferSelect> = [];
    if (parsed.data.initialTasks && parsed.data.initialTasks.length > 0) {
      createdTasks = await db
        .insert(pmTasks)
        .values(
          parsed.data.initialTasks.map((t, idx) => ({
            projectId: created.id,
            userId: req.dbUser!.id,
            phase: t.phase || 'التنفيذ',
            title: t.title,
            description: t.description || '',
            agentKey: t.agentKey && t.agentKey in PM_AGENT_MAP ? t.agentKey : 'project_manager',
            stepOrder: idx + 1,
            status: 'pending',
          }))
        )
        .returning();
    }

    return res.status(201).json({ project: created, tasks: createdTasks });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر إنشاء المشروع الجديد.');
  }
});

pmRouter.get('/projects/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId)) return res.status(400).json({ error: 'معرّف المشروع غير صالح.' });

    const [project] = await db
      .select()
      .from(pmProjects)
      .where(and(eq(pmProjects.id, projectId), eq(pmProjects.userId, req.dbUser!.id)))
      .limit(1);

    if (!project) return res.status(404).json({ error: 'المشروع غير موجود أو لا تملك صلاحية الوصول إليه.' });

    const [tasks, memory, files, agentRuns] = await Promise.all([
      db
        .select()
        .from(pmTasks)
        .where(and(eq(pmTasks.projectId, projectId), eq(pmTasks.userId, req.dbUser!.id)))
        .orderBy(asc(pmTasks.stepOrder), asc(pmTasks.id)),
      db
        .select()
        .from(pmMemoryEntries)
        .where(and(eq(pmMemoryEntries.projectId, projectId), eq(pmMemoryEntries.userId, req.dbUser!.id)))
        .orderBy(desc(pmMemoryEntries.createdAt))
        .limit(80),
      db
        .select({
          id: pmProjectFiles.id,
          fileName: pmProjectFiles.fileName,
          fileType: pmProjectFiles.fileType,
          mimeType: pmProjectFiles.mimeType,
          sizeBytes: pmProjectFiles.sizeBytes,
          summaryText: pmProjectFiles.summaryText,
          createdAt: pmProjectFiles.createdAt,
        })
        .from(pmProjectFiles)
        .where(and(eq(pmProjectFiles.projectId, projectId), eq(pmProjectFiles.userId, req.dbUser!.id)))
        .orderBy(desc(pmProjectFiles.createdAt))
        .limit(40),
      db
        .select()
        .from(pmAgentRuns)
        .where(and(eq(pmAgentRuns.projectId, projectId), eq(pmAgentRuns.userId, req.dbUser!.id)))
        .orderBy(desc(pmAgentRuns.createdAt))
        .limit(30),
    ]);

    return res.json({ project, tasks, memory, files, agentRuns });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر تحميل تفاصيل المشروع.');
  }
});

pmRouter.patch('/projects/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId)) return res.status(400).json({ error: 'معرّف المشروع غير صالح.' });

    const schema = z.object({
      title: z.string().trim().min(2).max(160).optional(),
      description: z.string().max(4000).optional(),
      projectType: z
        .enum(['website', 'app', 'brand', 'business', 'content', 'document', 'code', 'research', 'general'])
        .optional(),
      status: z.enum(['draft', 'in_progress', 'completed', 'archived']).optional(),
      isSaved: z.boolean().optional(),
      ideaPlan: z.unknown().optional(),
      artifacts: z.unknown().optional(),
      decisions: z.unknown().optional(),
      techStack: z.array(z.string()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'بيانات تحديث المشروع غير صالحة.' });

    const updateFields: Record<string, unknown> = { updatedAt: new Date() };
    if (parsed.data.title !== undefined) updateFields.title = parsed.data.title;
    if (parsed.data.description !== undefined) updateFields.description = parsed.data.description;
    if (parsed.data.projectType !== undefined) updateFields.projectType = parsed.data.projectType;
    if (parsed.data.status !== undefined) updateFields.status = parsed.data.status;
    if (parsed.data.isSaved !== undefined) updateFields.isSaved = parsed.data.isSaved;
    if (parsed.data.ideaPlan !== undefined) updateFields.ideaPlanJson = JSON.stringify(parsed.data.ideaPlan);
    if (parsed.data.artifacts !== undefined) updateFields.artifactsJson = JSON.stringify(parsed.data.artifacts);
    if (parsed.data.decisions !== undefined) updateFields.decisionsJson = JSON.stringify(parsed.data.decisions);
    if (parsed.data.techStack !== undefined) updateFields.techStackJson = JSON.stringify(parsed.data.techStack);

    const [updated] = await db
      .update(pmProjects)
      .set(updateFields)
      .where(and(eq(pmProjects.id, projectId), eq(pmProjects.userId, req.dbUser!.id)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'المشروع غير موجود.' });
    return res.json({ project: updated });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر تحديث المشروع.');
  }
});

pmRouter.delete('/projects/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId)) return res.status(400).json({ error: 'معرّف المشروع غير صالح.' });

    const deleted = await db
      .delete(pmProjects)
      .where(and(eq(pmProjects.id, projectId), eq(pmProjects.userId, req.dbUser!.id)))
      .returning({ id: pmProjects.id });

    if (!deleted.length) return res.status(404).json({ error: 'المشروع غير موجود.' });
    return res.json({ ok: true, id: projectId });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر حذف المشروع.');
  }
});

// ==========================================
// 3. SMART IDEA ENGINE & PROJECT ASSISTANT
// ==========================================

pmRouter.post('/idea-engine', requireAuthForAi, pmRateLimiter, async (req: AuthRequest, res) => {
  const { signal, cleanup } = createClientAbortSignal(res);
  try {
    const schema = z.object({
      idea: z.string().trim().min(4).max(3000),
      language: z.enum(['ar', 'en']).optional(),
      provider: z.enum(['auto', 'gemini', 'groq', 'openrouter']).optional(),
      model: z.string().max(100).optional(),
      mode: z.enum(['auto', 'fast', 'quality']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى كتابة فكرة المشروع بوضوح (4 أحرف على الأقل).' });
    }

    const lang = parsed.data.language || (/[\u0600-\u06FF]/.test(parsed.data.idea) ? 'ar' : 'en');
    const result = await runModelCenterText({
      provider: parsed.data.provider as ModelCenterProviderChoice,
      model: parsed.data.model,
      mode: parsed.data.mode as ModelCenterMode,
      task: 'ideas',
      toolSlug: 'pm-idea-engine',
      jsonMode: true,
      timeoutMs: 32_000,
      signal,
      systemInstruction: `أنت محرك تحليل الأفكار SMART IDEA ENGINE في DABERHA AI 5.0.
أعد كائن JSON فقط بدون أي نص خارج JSON بالهيكل التالي بالضبط:
{
  "title": "اسم مقترح واضح للمشروع",
  "projectType": "website | app | brand | business | content | document | code | research | general",
  "summary": "تحليل معمق ومركز للفكرة والقيمة المضافة والجمهور المستهدف",
  "coreFeatures": ["ميزة 1", "ميزة 2", "ميزة 3", "ميزة 4", "ميزة 5"],
  "techStack": ["تقنية 1", "تقنية 2", "تقنية 3"],
  "phases": [
    {
      "name": "اسم المرحلة",
      "goal": "هدف المرحلة",
      "tasks": [
        { "title": "عنوان المهمة", "description": "تفصيل عملي", "agentKey": "project_manager | website | coding | design | business | content | research | data_analysis | education" }
      ]
    }
  ],
  "risks": ["مخاطرة 1 مع طريقة معالجتها", "مخاطرة 2"],
  "recommendedNextStudio": "website | app | brand | business | content | documents | code | tasks"
}
لغة المخرجات: ${lang === 'en' ? 'English' : 'العربية الاحترافية الواضحة'}.`,
      prompt: `حلّل فكرة المشروع التالية وحوّلها إلى خطة منظمة قابلة للتعديل والتنفيذ:\n${parsed.data.idea}`,
    });

    const plan = extractJsonObjectSafe<Record<string, unknown>>(result.text);
    await logPmUsage({
      userId: req.dbUser?.id,
      toolSlug: 'pm-idea-engine',
      modelName: result.model,
      status: 'success',
      tokensEstimate: Math.ceil(result.text.length / 4),
      durationMs: result.durationMs,
    });

    if (!plan) {
      return res.json({
        plan: {
          title: parsed.data.idea.slice(0, 60),
          projectType: 'general',
          summary: result.text,
          coreFeatures: ['تحليل المتطلبات الأساسية', 'تصميم التجربة', 'البناء والاختبار'],
          techStack: ['Web / Cloud', 'AI Engine'],
          phases: [
            {
              name: 'المرحلة 1: التخطيط',
              goal: 'تحديد النطاق والمخرجات',
              tasks: [{ title: 'توثيق متطلبات المشروع', description: parsed.data.idea, agentKey: 'project_manager' }],
            },
          ],
          risks: ['مراجعة النطاق والموارد قبل التنفيذ'],
          recommendedNextStudio: 'tasks',
        },
        provider: result.provider,
        model: result.model,
        durationMs: result.durationMs,
      });
    }

    return res.json({
      plan,
      provider: result.provider,
      model: result.model,
      durationMs: result.durationMs,
    });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر تحليل الفكرة حالياً.');
  } finally {
    cleanup();
  }
});

pmRouter.post('/assistant', requireAuthForAi, pmRateLimiter, async (req: AuthRequest, res) => {
  const { signal, cleanup } = createClientAbortSignal(res);
  try {
    const schema = z.object({
      message: z.string().trim().min(2).max(4000),
      projectId: z.number().int().positive().optional(),
      provider: z.enum(['auto', 'gemini', 'groq', 'openrouter']).optional(),
      model: z.string().max(100).optional(),
      mode: z.enum(['auto', 'fast', 'quality']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'يرجى كتابة سؤالك لمساعد المشاريع.' });

    const context = await getProjectContextSnippet(parsed.data.projectId, req.dbUser?.id);
    const result = await runModelCenterText({
      provider: parsed.data.provider as ModelCenterProviderChoice,
      model: parsed.data.model,
      mode: parsed.data.mode as ModelCenterMode,
      task: 'chat',
      toolSlug: 'pm-assistant',
      timeoutMs: 28_000,
      signal,
      systemInstruction: `أنت مساعد المشاريع الذكي في DABERHA AI 5.0 – PROJECT MASTER.
ساعد المستخدم عملياً في تخطيط وتنفيذ وتطوير مشروعه بأسلوب عربي واضح ومنظم ومباشر.
${context ? `\nسياق وذاكرة المشروع النشط:\n${context}` : ''}`,
      prompt: parsed.data.message,
    });

    await appendProjectMemoryIfOwned({
      projectId: parsed.data.projectId,
      userId: req.dbUser?.id,
      entryType: 'chat',
      title: `استشارة: ${parsed.data.message.slice(0, 60)}`,
      content: `السؤال: ${parsed.data.message}\n\nالرد:\n${result.text.slice(0, 4000)}`,
    });

    return res.json({
      reply: result.text,
      provider: result.provider,
      model: result.model,
      durationMs: result.durationMs,
    });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر الحصول على رد من مساعد المشاريع.');
  } finally {
    cleanup();
  }
});

// ==========================================
// 4. WEBSITE BUILDER AI + ITERATIVE CHAT EDIT + ZIP EXPORT
// ==========================================

pmRouter.post('/website/generate', requireAuthForAi, pmRateLimiter, async (req: AuthRequest, res) => {
  const { signal, cleanup } = createClientAbortSignal(res);
  try {
    const schema = z.object({
      prompt: z.string().trim().min(4).max(3000),
      siteType: z.string().max(40).default('company'),
      direction: z.enum(['rtl', 'ltr']).default('rtl'),
      includeForms: z.boolean().default(true),
      includeDbSchema: z.boolean().default(false),
      includeCms: z.boolean().default(false),
      projectId: z.number().int().positive().optional(),
      provider: z.enum(['auto', 'gemini', 'groq', 'openrouter']).optional(),
      model: z.string().max(100).optional(),
      mode: z.enum(['auto', 'fast', 'quality']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'يرجى إدخال وصف واضح للموقع المطلوب.' });

    const dir = parsed.data.direction;
    const langAttr = dir === 'rtl' ? 'ar' : 'en';
    const result = await runModelCenterText({
      provider: parsed.data.provider as ModelCenterProviderChoice,
      model: parsed.data.model,
      mode: parsed.data.mode as ModelCenterMode,
      task: 'builder',
      toolSlug: 'pm-website-builder',
      jsonMode: true,
      timeoutMs: 42_000,
      signal,
      systemInstruction: `أنت مهندس واجهات ومواقع محترف في DABERHA AI 5.0 WEBSITE BUILDER AI.
أعد JSON صالح فقط بالهيكل التالي:
{
  "siteTitle": "عنوان الموقع",
  "summary": "ملخص المعمارية والصفحات",
  "pages": ["الرئيسية", "من نحن", "الخدمات/المنتجات", "التسجيل والتواصل"],
  "previewHtml": "صفحة HTML5 كاملة ذاتية الاحتواء (<!DOCTYPE html><html lang='${langAttr}' dir='${dir}'>...) تتضمن CSS حديث داخل <style> وJS تفاعلي داخل <script> للتنقل بين الأقسام/الصفحات عبر التبويبات بدون مغادرة الصفحة، وقائمة تنقل متجاوبة للهاتف، ونماذج تفاعلية حقيقية في الواجهة، وتصميم فاخر متناسق بدون صور مكسورة (استخدم SVG وتدرجات أنيقة).",
  "files": [
    { "path": "index.html", "content": "..." },
    { "path": "styles.css", "content": "..." },
    { "path": "app.js", "content": "..." }
  ],
  "dbSchemaSql": "مخطط SQL اختياري إن طُلب، وإلا سلسلة فارغة",
  "cmsNotes": "ملاحظات إدارة المحتوى إن طُلبت، وإلا سلسلة فارغة"
}
تأكد أن previewHtml يعمل مباشرة داخل iframe بدون مكتبات خارجية قد تفشل.`,
      prompt: `أنشئ موقعاً إلكترونياً احترافياً من نوع (${parsed.data.siteType}) باتجاه (${dir.toUpperCase()}):
الوصف: ${parsed.data.prompt}
تضمين نماذج تسجيل وتواصل: ${parsed.data.includeForms ? 'نعم' : 'لا'}
تضمين مخطط قاعدة بيانات SQL: ${parsed.data.includeDbSchema ? 'نعم' : 'لا'}
تضمين هيكلة لوحة/إدارة محتوى CMS: ${parsed.data.includeCms ? 'نعم' : 'لا'}`,
    });

    const data = extractJsonObjectSafe<{
      siteTitle?: string;
      summary?: string;
      pages?: string[];
      previewHtml?: string;
      files?: Array<{ path: string; content: string }>;
      dbSchemaSql?: string;
      cmsNotes?: string;
    }>(result.text);

    const fallbackHtml = `<!DOCTYPE html><html lang="${langAttr}" dir="${dir}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>${parsed.data.prompt.slice(0, 50)}</title><style>body{margin:0;font-family:system-ui,sans-serif;background:#0a0f1e;color:#f1f5f9;padding:32px;line-height:1.7}header{border-bottom:1px solid rgba(6,182,212,.3);padding-bottom:16px;margin-bottom:24px}.card{background:#111827;border:1px solid rgba(139,92,246,.3);border-radius:16px;padding:24px}</style></head><body><header><h1>${parsed.data.prompt.slice(0, 80)}</h1></header><div class="card"><pre style="white-space:pre-wrap">${result.text.replace(/</g, '&lt;')}</pre></div></body></html>`;

    const previewHtml = data?.previewHtml && data.previewHtml.includes('<html') ? data.previewHtml : fallbackHtml;
    const files =
      Array.isArray(data?.files) && data.files.length > 0
        ? data.files
        : [{ path: 'index.html', content: previewHtml }];

    if (data?.dbSchemaSql && !files.some((f) => f.path.endsWith('.sql'))) {
      files.push({ path: 'schema.sql', content: data.dbSchemaSql });
    }

    await appendProjectMemoryIfOwned({
      projectId: parsed.data.projectId,
      userId: req.dbUser?.id,
      entryType: 'code',
      title: `إنشاء موقع: ${data?.siteTitle || parsed.data.siteType}`,
      content: `${data?.summary || parsed.data.prompt}\nالملفات: ${files.map((f) => f.path).join(', ')}`,
    });

    await logPmUsage({
      userId: req.dbUser?.id,
      toolSlug: 'pm-website-builder',
      modelName: result.model,
      status: 'success',
      tokensEstimate: Math.ceil(result.text.length / 4),
      durationMs: result.durationMs,
    });

    return res.json({
      siteTitle: data?.siteTitle || 'موقع دبّرها الجديد',
      summary: data?.summary || 'تم توليد هيكل الموقع وملفاته بنجاح.',
      pages: data?.pages || ['الرئيسية'],
      previewHtml,
      files,
      dbSchemaSql: data?.dbSchemaSql || '',
      cmsNotes: data?.cmsNotes || '',
      deploymentNoticeAr:
        'يمكنك معاينة الموقع مباشرة وتنزيل ملفاته بصيغة ZIP جاهزة للاستضافة (لا يقوم النظام بالنشر التلقائي على نطاق خارجي دون ربط استضافة).',
      provider: result.provider,
      model: result.model,
      durationMs: result.durationMs,
    });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر توليد الموقع حالياً.');
  } finally {
    cleanup();
  }
});

pmRouter.post('/website/chat-edit', requireAuthForAi, pmRateLimiter, async (req: AuthRequest, res) => {
  const { signal, cleanup } = createClientAbortSignal(res);
  try {
    const schema = z.object({
      instruction: z.string().trim().min(3).max(2000),
      currentPreviewHtml: z.string().min(20).max(250_000),
      currentFiles: z
        .array(z.object({ path: z.string().max(120), content: z.string().max(150_000) }))
        .max(20)
        .optional(),
      projectId: z.number().int().positive().optional(),
      provider: z.enum(['auto', 'gemini', 'groq', 'openrouter']).optional(),
      model: z.string().max(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'يرجى كتابة التعديل المطلوب على الموقع.' });

    const result = await runModelCenterText({
      provider: parsed.data.provider as ModelCenterProviderChoice,
      model: parsed.data.model,
      mode: 'quality',
      task: 'builder',
      toolSlug: 'pm-website-edit',
      jsonMode: true,
      timeoutMs: 42_000,
      signal,
      systemInstruction: `أنت محرر مواقع ذكي. عدّل الموقع الحالي بناءً على طلب المستخدم مع الحفاظ على باقي التصميم والهيكل دون إعادة بناء غير ضرورية.
أعد JSON صالح فقط:
{
  "changeSummary": "ملخص دقيق للتعديلات المطبّقة",
  "previewHtml": "النسخة الكاملة المحدثة من HTML5 الجاهزة للمعاينة الفورية",
  "files": [{ "path": "index.html", "content": "..." }]
}`,
      prompt: `طلب التعديل:\n${parsed.data.instruction}\n\nالكود الحالي للمعاينة:\n${parsed.data.currentPreviewHtml.slice(0, 40_000)}`,
    });

    const data = extractJsonObjectSafe<{
      changeSummary?: string;
      previewHtml?: string;
      files?: Array<{ path: string; content: string }>;
    }>(result.text);

    if (!data?.previewHtml) {
      return res.status(502).json({ error: 'لم يتمكن النموذج من تطبيق التعديل بصيغة صالحة. جرّب صياغة التعديل بوضوح أكبر.' });
    }

    const updatedFiles =
      Array.isArray(data.files) && data.files.length > 0
        ? data.files
        : [{ path: 'index.html', content: data.previewHtml }];

    await appendProjectMemoryIfOwned({
      projectId: parsed.data.projectId,
      userId: req.dbUser?.id,
      entryType: 'edit',
      title: `تعديل موقع: ${parsed.data.instruction.slice(0, 60)}`,
      content: data.changeSummary || parsed.data.instruction,
    });

    return res.json({
      changeSummary: data.changeSummary || 'تم تطبيق التعديل المطلوب بنجاح.',
      previewHtml: data.previewHtml,
      files: updatedFiles,
      provider: result.provider,
      model: result.model,
      durationMs: result.durationMs,
    });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر تعديل الموقع حالياً.');
  } finally {
    cleanup();
  }
});

pmRouter.post('/export-zip', optionalAuth, async (req, res) => {
  try {
    const schema = z.object({
      projectName: z.string().trim().min(1).max(120).default('daberha-project'),
      files: z
        .array(
          z.object({
            path: z.string().min(1).max(180),
            content: z.string().max(400_000),
          })
        )
        .min(1)
        .max(60),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'لا توجد ملفات صالحة لتصديرها في ملف ZIP.' });
    }

    const zipped = await buildProjectZipBuffer(parsed.data);
    res.setHeader('Content-Type', zipped.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${zipped.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Length', String(zipped.sizeBytes));
    return res.send(zipped.buffer);
  } catch (err) {
    return sendPmError(res, err, 'فشل إنشاء ملف ZIP للتنزيل.');
  }
});

// ==========================================
// 5. APP BUILDER AI
// ==========================================

pmRouter.post('/app/generate', requireAuthForAi, pmRateLimiter, async (req: AuthRequest, res) => {
  const { signal, cleanup } = createClientAbortSignal(res);
  try {
    const schema = z.object({
      prompt: z.string().trim().min(4).max(3000),
      category: z.enum(['android', 'web', 'business', 'education', 'ecommerce', 'services']).default('android'),
      language: z.enum(['ar', 'en']).default('ar'),
      projectId: z.number().int().positive().optional(),
      provider: z.enum(['auto', 'gemini', 'groq', 'openrouter']).optional(),
      model: z.string().max(100).optional(),
      mode: z.enum(['auto', 'fast', 'quality']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'يرجى وصف التطبيق المطلوب بوضوح.' });

    const isAndroid = parsed.data.category === 'android';
    const result = await runModelCenterText({
      provider: parsed.data.provider as ModelCenterProviderChoice,
      model: parsed.data.model,
      mode: parsed.data.mode as ModelCenterMode,
      task: 'builder',
      toolSlug: 'pm-app-builder',
      jsonMode: true,
      timeoutMs: 44_000,
      signal,
      systemInstruction: `أنت معماري تطبيقات محترف في DABERHA AI 5.0 APP BUILDER AI.
أعد JSON صالح فقط بالهيكل التالي:
{
  "appName": "اسم التطبيق",
  "architectureSummary": "شرح المعمارية والتدفق",
  "screens": [
    { "name": "اسم الشاشة", "route": "/route", "purpose": "وظيفتها وعناصرها الأساسية" }
  ],
  "apiEndpoints": [
    { "method": "GET | POST | PATCH | DELETE", "path": "/api/...", "purpose": "وصف النهاية" }
  ],
  "dbSchemaSql": "مخطط SQL كامل لجداول التطبيق",
  "securityAndBugAudit": ["نقطة فحص 1", "نقطة فحص 2", "نقطة فحص 3"],
  "files": [
    { "path": "README.md", "content": "..." },
    { "path": "${isAndroid ? 'app/src/main/java/com/daberha/app/MainActivity.kt' : 'src/App.tsx'}", "content": "..." }
  ]
}
ولّد 4 إلى 7 ملفات كود فعلية منظمة وقابلة للتصدير ضمن ZIP.`,
      prompt: `صمّم وهندس تطبيقاً من فئة (${parsed.data.category}) بلغة الواجهة (${parsed.data.language}):\n${parsed.data.prompt}`,
    });

    const data = extractJsonObjectSafe<{
      appName?: string;
      architectureSummary?: string;
      screens?: Array<{ name: string; route: string; purpose: string }>;
      apiEndpoints?: Array<{ method: string; path: string; purpose: string }>;
      dbSchemaSql?: string;
      securityAndBugAudit?: string[];
      files?: Array<{ path: string; content: string }>;
    }>(result.text);

    const files =
      Array.isArray(data?.files) && data.files.length > 0
        ? data.files
        : [{ path: 'APP_BLUEPRINT.md', content: result.text }];

    if (data?.dbSchemaSql && !files.some((f) => f.path.endsWith('.sql'))) {
      files.push({ path: 'database/schema.sql', content: data.dbSchemaSql });
    }

    await appendProjectMemoryIfOwned({
      projectId: parsed.data.projectId,
      userId: req.dbUser?.id,
      entryType: 'code',
      title: `هيكلة تطبيق: ${data?.appName || parsed.data.category}`,
      content: `${data?.architectureSummary || parsed.data.prompt}\nعدد الملفات: ${files.length}`,
    });

    return res.json({
      appName: data?.appName || 'تطبيق دبّرها',
      architectureSummary: data?.architectureSummary || result.text,
      screens: data?.screens || [],
      apiEndpoints: data?.apiEndpoints || [],
      dbSchemaSql: data?.dbSchemaSql || '',
      securityAndBugAudit: data?.securityAndBugAudit || [],
      files,
      buildHonestyNoticeAr: isAndroid
        ? 'ملاحظة مهمة: تم توليد الكود المصدري وهيكلة أندرويد كاملة للتنزيل كملف ZIP؛ يتطلب بناء ملف APK قابل للتثبيت فتح المشروع في Android Studio وتشغيل Gradle محلياً.'
        : 'تم توليد كود وهيكلة التطبيق كاملة جاهزة للتنزيل بصيغة ZIP والتشغيل في بيئة التطوير.',
      provider: result.provider,
      model: result.model,
      durationMs: result.durationMs,
    });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر توليد هيكلة التطبيق حالياً.');
  } finally {
    cleanup();
  }
});

// ==========================================
// 6. BRAND STUDIO (WITH REAL LOGO IMAGE API)
// ==========================================

pmRouter.post('/brand/generate', requireAuthForAi, pmRateLimiter, async (req: AuthRequest, res) => {
  const { signal, cleanup } = createClientAbortSignal(res);
  try {
    const schema = z.object({
      brandName: z.string().trim().min(2).max(120),
      industry: z.string().trim().min(2).max(160),
      vibe: z.string().max(400).optional(),
      generateLogo: z.boolean().default(true),
      projectId: z.number().int().positive().optional(),
      provider: z.enum(['auto', 'gemini', 'groq', 'openrouter']).optional(),
      model: z.string().max(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'يرجى إدخال اسم العلامة ومجالها.' });

    const identityTask = runModelCenterText({
      provider: parsed.data.provider as ModelCenterProviderChoice,
      model: parsed.data.model,
      mode: 'fast',
      task: 'content',
      toolSlug: 'pm-brand-studio',
      jsonMode: true,
      timeoutMs: 30_000,
      signal,
      systemInstruction: `أنت مدير إبداعي وهوية بصرية في DABERHA AI 5.0 BRAND STUDIO.
أعد JSON صالح فقط بالهيكل:
{
  "brandStory": "قصة وهوية العلامة",
  "taglineAr": "شعار لفظي عربي",
  "taglineEn": "English Tagline",
  "logoPromptEn": "Clean minimal vector brand logo mark prompt in English (25 words max, dark background, no messy text)",
  "palette": [
    { "name": "اللون الأساسي", "hex": "#06B6D4", "usage": "العناصر الرئيسية" }
  ],
  "fonts": {
    "arabicHeading": "Cairo",
    "arabicBody": "IBM Plex Sans Arabic",
    "englishHeading": "Space Grotesk",
    "englishBody": "Inter"
  },
  "businessCardSpec": "مواصفات وتصميم بطاقة العمل (الوجه الأمامي والخلفي)",
  "socialCoversSpec": "مقاسات وتوجيهات أغلفة السوشيال ميديا (YouTube, X, LinkedIn, Instagram)",
  "adsAndPostersCopy": ["فكرة إعلان وبوستر 1", "فكرة إعلان 2", "فكرة إعلان 3"],
  "packagingSpec": "توجيه تصميم تغليف المنتج",
  "presentationTemplateSpec": "نظام شرائح العرض التقديمي للعلامة"
}`,
      prompt: `اسم العلامة: ${parsed.data.brandName}\nالمجال: ${parsed.data.industry}\nالطابع والأسلوب: ${parsed.data.vibe || 'عصري فاخر'}`,
    });

    const identityRes = await identityTask;
    const kit = extractJsonObjectSafe<Record<string, unknown>>(identityRes.text) || {
      brandStory: identityRes.text,
      palette: [
        { name: 'سيان نيون', hex: '#06B6D4', usage: 'العناصر البارزة' },
        { name: 'بنفسجي ملكي', hex: '#8B5CF6', usage: 'التأكيد الثانوي' },
        { name: 'كحلي داكن', hex: '#0A0F1E', usage: 'الخلفية الرئيسية' },
      ],
    };

    let logoImageUrl: string | null = null;
    let logoStatusAr = 'لم يُطلب توليد صورة شعار.';
    if (parsed.data.generateLogo) {
      const logoPrompt =
        typeof kit.logoPromptEn === 'string' && kit.logoPromptEn.length > 10
          ? kit.logoPromptEn
          : `Minimalist modern geometric vector brand logo mark for ${parsed.data.brandName} (${parsed.data.industry}), clean luxury dark studio backdrop, crisp icon, flat vector style`;
      try {
        const img = await generateImageWithGemini({
          prompt: logoPrompt,
          style: 'minimalist vector brand logo',
          aspectRatio: '1:1',
          signal,
        });
        logoImageUrl = img.imageDataUrl;
        logoStatusAr = `تم توليد الشعار فعلياً عبر (${img.model}).`;
      } catch (imgErr) {
        logoImageUrl = null;
        logoStatusAr =
          imgErr instanceof Error
            ? `تعذّر توليد صورة الشعار حالياً (${imgErr.message}). لم يتم عرض صورة وهمية؛ يمكنك إعادة المحاولة بزر "إعادة توليد الشعار".`
            : 'تعذّر توليد صورة الشعار حالياً. يرجى إعادة المحاولة.';
      }
    }

    await appendProjectMemoryIfOwned({
      projectId: parsed.data.projectId,
      userId: req.dbUser?.id,
      entryType: 'decision',
      title: `هوية بصرية: ${parsed.data.brandName}`,
      content: `${kit.brandStory || ''}`,
    });

    return res.json({
      brandKit: kit,
      logoImageUrl,
      logoStatusAr,
      provider: identityRes.provider,
      model: identityRes.model,
      durationMs: identityRes.durationMs,
    });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر توليد الهوية البصرية حالياً.');
  } finally {
    cleanup();
  }
});

// ==========================================
// 7. BUSINESS MASTER & CONTENT FACTORY
// ==========================================

pmRouter.post('/business/generate', requireAuthForAi, pmRateLimiter, async (req: AuthRequest, res) => {
  const { signal, cleanup } = createClientAbortSignal(res);
  try {
    const schema = z.object({
      moduleType: z.enum([
        'business_plan',
        'feasibility',
        'competitors',
        'market_analysis',
        'marketing_plan',
        'product_descriptions',
        'ad_campaigns',
        'cost_revenue',
        'reports',
        'growth_plan',
      ]),
      prompt: z.string().trim().min(4).max(3000),
      region: z.string().max(80).default('العراق والشرق الأوسط'),
      currency: z.string().max(20).default('IQD / USD'),
      projectId: z.number().int().positive().optional(),
      provider: z.enum(['auto', 'gemini', 'groq', 'openrouter']).optional(),
      model: z.string().max(100).optional(),
      mode: z.enum(['auto', 'fast', 'quality']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'يرجى وصف المشروع التجاري المطلوب.' });

    const context = await getProjectContextSnippet(parsed.data.projectId, req.dbUser?.id);
    const result = await runModelCenterText({
      provider: parsed.data.provider as ModelCenterProviderChoice,
      model: parsed.data.model,
      mode: parsed.data.mode as ModelCenterMode,
      task: 'ideas',
      toolSlug: 'pm-business-master',
      timeoutMs: 36_000,
      signal,
      systemInstruction: `أنت مستشار أعمال واستراتيجي أول في DABERHA AI 5.0 BUSINESS MASTER.
أنتج تقريراً احترافياً بصيغة Markdown مع جداول واضحة وخطوات عملية.
قاعدة شفافية إلزامية: أي أرقام مالية أو حصص سوقية أو تكاليف يجب تمييزها صراحةً كـ **[تقدير أولي افتراضي يحتاج تحققاً ميدانياً]** مع قسم مخصص في النهاية بعنوان "الافتراضات التي تحتاج مراجعة وتدقيق".
${context ? `\nسياق المشروع النشط:\n${context}` : ''}`,
      prompt: `نوع المستند التجاري: ${parsed.data.moduleType}
السوق المستهدف: ${parsed.data.region}
العملة: ${parsed.data.currency}
تفاصيل المشروع:
${parsed.data.prompt}`,
    });

    await appendProjectMemoryIfOwned({
      projectId: parsed.data.projectId,
      userId: req.dbUser?.id,
      entryType: 'decision',
      title: `دراسة أعمال (${parsed.data.moduleType})`,
      content: result.text.slice(0, 6000),
    });

    return res.json({
      content: result.text,
      assumptionsNoticeAr:
        'ملاحظة مهنية: جميع التقديرات المالية وحصص السوق الواردة في هذا التحليل هي افتراضات استرشادية أولية ويجب تدقيقها ببيانات السوق المحلية قبل اتخاذ قرارات استثمارية.',
      provider: result.provider,
      model: result.model,
      durationMs: result.durationMs,
    });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر إعداد مستند الأعمال حالياً.');
  } finally {
    cleanup();
  }
});

pmRouter.post('/content/generate', requireAuthForAi, pmRateLimiter, async (req: AuthRequest, res) => {
  const { signal, cleanup } = createClientAbortSignal(res);
  try {
    const schema = z.object({
      contentType: z.enum([
        'article',
        'social_posts',
        'youtube_script',
        'shorts_script',
        'ad_copy',
        'titles_descriptions',
        'hashtags',
        'story',
        'creative_ideas',
        'paraphrase',
        'multi_style_rewrite',
        'creator_template',
      ]),
      topic: z.string().trim().min(3).max(4000),
      dialect: z.enum(['arabic_msa', 'iraqi', 'english']).default('arabic_msa'),
      tone: z.string().max(60).default('احترافي وجذاب'),
      projectId: z.number().int().positive().optional(),
      provider: z.enum(['auto', 'gemini', 'groq', 'openrouter']).optional(),
      model: z.string().max(100).optional(),
      mode: z.enum(['auto', 'fast', 'quality']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'يرجى إدخال موضوع المحتوى المطلوب.' });

    const dialectLabel =
      parsed.data.dialect === 'iraqi'
        ? 'اللهجة العراقية الطبيعية الراقية'
        : parsed.data.dialect === 'english'
          ? 'Natural engaging English'
          : 'اللغة العربية الفصحى العصرية';

    const result = await runModelCenterText({
      provider: parsed.data.provider as ModelCenterProviderChoice,
      model: parsed.data.model,
      mode: parsed.data.mode as ModelCenterMode,
      task: 'content',
      toolSlug: 'pm-content-factory',
      timeoutMs: 28_000,
      signal,
      systemInstruction: `أنت مدير تحرير وإبداع في DABERHA AI 5.0 CONTENT FACTORY.
اكتب محتوى جاهزاً للنشر ومنظماً بتنسيق Markdown بلغة (${dialectLabel}) ونبرة (${parsed.data.tone}).
إذا طُلب multi_style_rewrite فأعد 3 أساليب مختلفة بوضوح: (رسمي / تسويقي مقنع / قصير سريع للسوشيال).`,
      prompt: `نوع المحتوى المطلوب: ${parsed.data.contentType}\nالموضوع أو النص:\n${parsed.data.topic}`,
    });

    await appendProjectMemoryIfOwned({
      projectId: parsed.data.projectId,
      userId: req.dbUser?.id,
      entryType: 'note',
      title: `محتوى (${parsed.data.contentType})`,
      content: result.text.slice(0, 5000),
    });

    return res.json({
      content: result.text,
      provider: result.provider,
      model: result.model,
      durationMs: result.durationMs,
    });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر توليد المحتوى حالياً.');
  } finally {
    cleanup();
  }
});

// ==========================================
// 8. DOCUMENT FACTORY (REAL VERIFIED DOCX/PDF/XLSX/PPTX/CSV/TXT)
// ==========================================

pmRouter.post('/documents/generate', requireAuthForAi, pmRateLimiter, async (req: AuthRequest, res) => {
  const { signal, cleanup } = createClientAbortSignal(res);
  try {
    const schema = z.object({
      docType: z
        .enum([
          'official_letter',
          'report',
          'table',
          'invoice',
          'presentation',
          'cv',
          'study_plan',
          'admin_file',
          'text_to_doc',
        ])
        .default('report'),
      format: z.enum(['docx', 'pdf', 'xlsx', 'pptx', 'csv', 'txt']).default('docx'),
      prompt: z.string().trim().min(4).max(6000),
      language: z.enum(['ar', 'en']).optional(),
      returnBinary: z.boolean().default(false),
      projectId: z.number().int().positive().optional(),
      provider: z.enum(['auto', 'gemini', 'groq', 'openrouter']).optional(),
      model: z.string().max(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'يرجى إدخال تفاصيل المستند المطلوب.' });

    const lang = parsed.data.language || (/[\u0600-\u06FF]/.test(parsed.data.prompt) ? 'ar' : 'en');
    const result = await runModelCenterText({
      provider: parsed.data.provider as ModelCenterProviderChoice,
      model: parsed.data.model,
      mode: 'fast',
      task: 'writing',
      toolSlug: 'pm-document-factory',
      jsonMode: true,
      timeoutMs: 32_000,
      signal,
      systemInstruction: `أنت مصنع المستندات الرسمي DOCUMENT FACTORY في DABERHA AI 5.0.
أعد JSON صالح فقط بالهيكل التالي:
{
  "title": "عنوان المستند الرسمي",
  "subtitle": "عنوان فرعي أو تاريخ وجهة الإصدار",
  "language": "${lang}",
  "sections": [
    { "heading": "عنوان القسم", "paragraphs": ["فقرة مفصلة"], "bullets": ["نقطة 1", "نقطة 2"] }
  ],
  "table": {
    "title": "عنوان الجدول إن كان مناسباً",
    "headers": ["العمود 1", "العمود 2", "العمود 3"],
    "rows": [["قيمة 1", "قيمة 2", "قيمة 3"]]
  },
  "slides": [
    { "title": "عنوان الشريحة", "bullets": ["نقطة 1", "نقطة 2", "نقطة 3"] }
  ]
}
مهم: وفّر table غنية عندما يكون النوع invoice أو table أو الصيغة xlsx/csv، ووفّر slides غنية (5-8 شرائح) عندما تكون الصيغة pptx أو presentation.`,
      prompt: `نوع المستند: ${parsed.data.docType}\nالصيغة المطلوبة: ${parsed.data.format.toUpperCase()}\nالمتطلبات أو النص الخام:\n${parsed.data.prompt}`,
    });

    const extracted = extractJsonObjectSafe<StructuredDocumentPayload>(result.text);
    const structuredDoc: StructuredDocumentPayload = {
      title: extracted?.title?.trim() || 'مستند دبّرها الرسمي',
      subtitle: extracted?.subtitle || `DABERHA AI 5.0 · ${new Date().toISOString().slice(0, 10)}`,
      language: lang,
      sections:
        Array.isArray(extracted?.sections) && extracted.sections.length > 0
          ? extracted.sections
          : [{ heading: 'المحتوى', paragraphs: [result.text], bullets: [] }],
      table: extracted?.table,
      slides: extracted?.slides,
    };

    // Always verify binary generation works before returning
    const binary = await generateDocumentBinary(parsed.data.format as DocumentOutputFormat, structuredDoc);

    await appendProjectMemoryIfOwned({
      projectId: parsed.data.projectId,
      userId: req.dbUser?.id,
      entryType: 'file',
      title: `مستند ${parsed.data.format.toUpperCase()}: ${structuredDoc.title}`,
      content: `تم توليد مستند "${binary.fileName}" (${binary.sizeBytes} بايت) بنجاح.`,
    });

    if (parsed.data.returnBinary) {
      res.setHeader('Content-Type', binary.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${binary.fileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Length', String(binary.sizeBytes));
      return res.send(binary.buffer);
    }

    return res.json({
      document: structuredDoc,
      fileName: binary.fileName,
      mimeType: binary.mimeType,
      sizeBytes: binary.sizeBytes,
      base64Content: binary.buffer.toString('base64'),
      provider: result.provider,
      model: result.model,
      durationMs: result.durationMs,
    });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر إنشاء المستند حالياً.');
  } finally {
    cleanup();
  }
});

pmRouter.post('/documents/download', optionalAuth, async (req, res) => {
  try {
    const schema = z.object({
      format: z.enum(['docx', 'pdf', 'xlsx', 'pptx', 'csv', 'txt']),
      document: z.object({
        title: z.string().min(1).max(200),
        subtitle: z.string().max(300).optional(),
        language: z.enum(['ar', 'en']).optional(),
        sections: z
          .array(
            z.object({
              heading: z.string(),
              paragraphs: z.array(z.string()).default([]),
              bullets: z.array(z.string()).optional(),
            })
          )
          .default([]),
        table: z
          .object({
            title: z.string().optional(),
            headers: z.array(z.string()),
            rows: z.array(z.array(z.string())),
          })
          .optional(),
        slides: z
          .array(
            z.object({
              title: z.string(),
              bullets: z.array(z.string()),
              notes: z.string().optional(),
            })
          )
          .optional(),
      }),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'بيانات المستند غير صالحة للتنزيل.' });

    const binary = await generateDocumentBinary(
      parsed.data.format as DocumentOutputFormat,
      parsed.data.document as StructuredDocumentPayload
    );

    res.setHeader('Content-Type', binary.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${binary.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Length', String(binary.sizeBytes));
    return res.send(binary.buffer);
  } catch (err) {
    return sendPmError(res, err, 'تعذّر تنزيل الملف.');
  }
});

// ==========================================
// 9. CODE LAB (WITH DIFF COMPARISON, ZERO UNSAFE SERVER EXEC)
// ==========================================

pmRouter.post('/code-lab', requireAuthForAi, pmRateLimiter, async (req: AuthRequest, res) => {
  const { signal, cleanup } = createClientAbortSignal(res);
  try {
    const schema = z.object({
      mode: z.enum([
        'generate',
        'analyze_project',
        'find_bugs',
        'fix_code',
        'explain',
        'optimize',
        'build_ui',
        'build_api',
        'build_db',
        'config_files',
        'security_review',
      ]),
      language: z.string().max(40).default('typescript'),
      prompt: z.string().trim().min(3).max(4000),
      existingCode: z.string().max(60_000).optional(),
      projectId: z.number().int().positive().optional(),
      provider: z.enum(['auto', 'gemini', 'groq', 'openrouter']).optional(),
      model: z.string().max(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'يرجى إدخال وصف المهمة البرمجية.' });

    const result = await runModelCenterText({
      provider: parsed.data.provider as ModelCenterProviderChoice,
      model: parsed.data.model,
      mode: 'quality',
      task: 'code',
      toolSlug: 'pm-code-lab',
      jsonMode: true,
      timeoutMs: 38_000,
      signal,
      systemInstruction: `أنت مهندس برمجيات وأمن سيبراني في DABERHA AI 5.0 CODE LAB.
أعد JSON صالح فقط بالهيكل:
{
  "summary": "ملخص التحليل أو التغييرات باللغة العربية",
  "language": "${parsed.data.language}",
  "updatedCode": "الكود الكامل الناتج أو المعدّل بدون علامات Markdown code fences",
  "findings": ["ملاحظة أو ثغرة أو تحسين 1", "ملاحظة 2"],
  "explanationMarkdown": "شرح تقني منظم بصيغة Markdown"
}
لا تفترض تنفيذ الكود على الخادم؛ ركّز على كتابة كود نظيف وآمن وخالٍ من الأخطاء.`,
      prompt: `المهمة البرمجية: ${parsed.data.mode}
اللغة: ${parsed.data.language}
التعليمات: ${parsed.data.prompt}
${parsed.data.existingCode ? `\nالكود الحالي:\n${parsed.data.existingCode}` : ''}`,
    });

    const data = extractJsonObjectSafe<{
      summary?: string;
      language?: string;
      updatedCode?: string;
      findings?: string[];
      explanationMarkdown?: string;
    }>(result.text);

    const updatedCode = (data?.updatedCode || '').trim();
    const diff =
      parsed.data.existingCode && updatedCode
        ? computeLineDiff(parsed.data.existingCode, updatedCode)
        : null;

    await appendProjectMemoryIfOwned({
      projectId: parsed.data.projectId,
      userId: req.dbUser?.id,
      entryType: 'code',
      title: `Code Lab (${parsed.data.mode})`,
      content: `${data?.summary || parsed.data.prompt}\n\n${updatedCode.slice(0, 4000)}`,
    });

    return res.json({
      summary: data?.summary || 'تم إتمام التحليل البرمجي بنجاح.',
      language: data?.language || parsed.data.language,
      updatedCode: updatedCode || result.text,
      findings: data?.findings || [],
      explanationMarkdown: data?.explanationMarkdown || data?.summary || '',
      diff,
      safetyNoticeAr: 'يعمل Code Lab بوضع التحليل الآمن ومقارنة الفروقات (Diff) دون تنفيذ كود غير موثوق على الخادم.',
      provider: result.provider,
      model: result.model,
      durationMs: result.durationMs,
    });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر تنفيذ مهمة Code Lab حالياً.');
  } finally {
    cleanup();
  }
});

// ==========================================
// 10. AI AGENT WORKSPACE (9 SPECIALIZED AGENTS + AUTO MODE)
// ==========================================

pmRouter.get('/agents/runs', requireAuth, async (req: AuthRequest, res) => {
  try {
    const runs = await db
      .select()
      .from(pmAgentRuns)
      .where(eq(pmAgentRuns.userId, req.dbUser!.id))
      .orderBy(desc(pmAgentRuns.createdAt))
      .limit(40);
    return res.json({ runs });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر جلب سجل الوكلاء.');
  }
});

pmRouter.post('/agents/run', requireAuthForAi, pmRateLimiter, async (req: AuthRequest, res) => {
  const { signal, cleanup } = createClientAbortSignal(res);
  const started = Date.now();
  try {
    const schema = z.object({
      agentKey: z.enum([
        'auto',
        'research',
        'coding',
        'website',
        'design',
        'business',
        'content',
        'education',
        'data_analysis',
        'project_manager',
      ]),
      goal: z.string().trim().min(4).max(3000),
      projectId: z.number().int().positive().optional(),
      provider: z.enum(['auto', 'gemini', 'groq', 'openrouter']).optional(),
      model: z.string().max(100).optional(),
      mode: z.enum(['auto', 'fast', 'quality']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'يرجى تحديد هدف واضح للوكيل الذكي.' });

    const resolvedKey: PmAgentKey =
      parsed.data.agentKey === 'auto' ? classifyAgentForPrompt(parsed.data.goal) : parsed.data.agentKey;
    const agentDef = PM_AGENT_MAP[resolvedKey];
    const context = await getProjectContextSnippet(parsed.data.projectId, req.dbUser?.id);

    const executionLog: Array<{ step: number; action: string; status: string; timestamp: string }> = [
      {
        step: 1,
        action:
          parsed.data.agentKey === 'auto'
            ? `الوضع التلقائي (Auto Mode) اختار: ${agentDef.nameAr}`
            : `تفعيل الوكيل المختار: ${agentDef.nameAr}`,
        status: 'done',
        timestamp: new Date().toISOString(),
      },
      {
        step: 2,
        action: `التحقق من الصلاحيات وسياق المشروع (الحد الأقصى للخطوات: ${agentDef.maxStepsPerRun})`,
        status: 'done',
        timestamp: new Date().toISOString(),
      },
    ];

    const result = await runModelCenterText({
      provider: parsed.data.provider as ModelCenterProviderChoice,
      model: parsed.data.model,
      mode: parsed.data.mode as ModelCenterMode,
      task: resolvedKey === 'coding' || resolvedKey === 'website' ? 'code' : 'ideas',
      toolSlug: `pm-agent-${resolvedKey}`,
      timeoutMs: 36_000,
      signal,
      systemInstruction: `${agentDef.systemInstruction}
الأدوات المصرّح بها: ${agentDef.tools.join('، ')}.
الصلاحيات: ${agentDef.permissions.join('، ')}.
نطاق التنفيذ: ${agentDef.executionModeAr}.
قدّم تقريراً عملياً منظماً بصيغة Markdown يتضمن: (1) فهم الهدف، (2) خطوات التنفيذ والمخرجات الفعلية، (3) المراجعة والتحقق، (4) الخطوة التالية الموصى بها.
${context ? `\nذاكرة وسياق المشروع النشط:\n${context}` : ''}`,
      prompt: `الهدف المطلوب من ${agentDef.nameAr}:\n${parsed.data.goal}`,
    });

    executionLog.push({
      step: 3,
      action: `توليد التقرير والمخرجات عبر (${result.provider} / ${result.model}) خلال ${result.durationMs}ms`,
      status: 'done',
      timestamp: new Date().toISOString(),
    });

    let savedRunId: number | null = null;
    try {
      const [inserted] = await db
        .insert(pmAgentRuns)
        .values({
          projectId: parsed.data.projectId ?? null,
          userId: req.dbUser?.id ?? null,
          agentKey: resolvedKey,
          goal: parsed.data.goal,
          status: 'completed',
          provider: result.provider,
          modelUsed: result.model,
          logJson: JSON.stringify(executionLog),
          reportContent: result.text,
          durationMs: Date.now() - started,
        })
        .returning({ id: pmAgentRuns.id });
      savedRunId = inserted?.id ?? null;
    } catch {
      // Non-fatal persistence error
    }

    await appendProjectMemoryIfOwned({
      projectId: parsed.data.projectId,
      userId: req.dbUser?.id,
      entryType: 'agent_report',
      title: `تقرير ${agentDef.nameAr}: ${parsed.data.goal.slice(0, 60)}`,
      content: result.text.slice(0, 6000),
    });

    return res.json({
      runId: savedRunId,
      agent: agentDef,
      autoSelected: parsed.data.agentKey === 'auto',
      executionLog,
      report: result.text,
      executionModeNoticeAr:
        'تنفيذ عند الطلب داخل الجلسة: يعمل الوكيل فوراً عند تشغيله مع تسجيل كامل للسجل والتقرير، ولا يعمل كخدمة خلفية دائمة بعد إغلاق الطلب.',
      provider: result.provider,
      model: result.model,
      durationMs: Date.now() - started,
    });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر تشغيل الوكيل الذكي حالياً.');
  } finally {
    cleanup();
  }
});

// ==========================================
// 11. TASK EXECUTION CENTER (PERSISTED SEQUENTIAL STEPS)
// ==========================================

pmRouter.post('/projects/:id/tasks/plan', requireAuth, pmRateLimiter, async (req: AuthRequest, res) => {
  const { signal, cleanup } = createClientAbortSignal(res);
  try {
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId)) return res.status(400).json({ error: 'معرّف المشروع غير صالح.' });

    const [project] = await db
      .select()
      .from(pmProjects)
      .where(and(eq(pmProjects.id, projectId), eq(pmProjects.userId, req.dbUser!.id)))
      .limit(1);
    if (!project) return res.status(404).json({ error: 'المشروع غير موجود.' });

    const schema = z.object({
      goal: z.string().trim().min(3).max(2000).optional(),
      provider: z.enum(['auto', 'gemini', 'groq', 'openrouter']).optional(),
      model: z.string().max(100).optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'معاملات تخطيط المهام غير صالحة.' });

    const result = await runModelCenterText({
      provider: parsed.data.provider as ModelCenterProviderChoice,
      model: parsed.data.model,
      mode: 'fast',
      task: 'ideas',
      toolSlug: 'pm-task-planner',
      jsonMode: true,
      timeoutMs: 28_000,
      signal,
      systemInstruction: `قسّم المشروع التالي إلى 5 إلى 8 خطوات تنفيذية متسلسلة واضحة.
أعد JSON صالح فقط:
{
  "tasks": [
    { "phase": "اسم المرحلة", "title": "عنوان المهمة", "description": "وصف دقيق للمخرج المطلوب", "agentKey": "project_manager | website | coding | design | business | content | research | data_analysis | education" }
  ]
}`,
      prompt: `المشروع: ${project.title}\nالوصف: ${project.description}\nالهدف الإضافي: ${parsed.data.goal || 'بناء خطة تنفيذ متكاملة'}`,
    });

    const data = extractJsonObjectSafe<{
      tasks?: Array<{ phase?: string; title: string; description?: string; agentKey?: string }>;
    }>(result.text);

    const taskSpecs =
      Array.isArray(data?.tasks) && data.tasks.length > 0
        ? data.tasks.slice(0, 12)
        : [
            { phase: 'التخطيط', title: 'تحديد المتطلبات والهيكل', description: project.description || project.title, agentKey: 'project_manager' },
            { phase: 'التنفيذ', title: 'إنتاج المخرجات الأساسية', description: 'بناء المكونات الرئيسية للمشروع', agentKey: 'coding' },
            { phase: 'المراجعة', title: 'فحص الجودة والتسليم', description: 'مراجعة نهائية وتوثيق', agentKey: 'project_manager' },
          ];

    const existing = await db
      .select({ id: pmTasks.id })
      .from(pmTasks)
      .where(and(eq(pmTasks.projectId, projectId), eq(pmTasks.userId, req.dbUser!.id)));
    const startOrder = existing.length + 1;

    const inserted = await db
      .insert(pmTasks)
      .values(
        taskSpecs.map((t, idx) => ({
          projectId,
          userId: req.dbUser!.id,
          phase: (t.phase || 'التنفيذ').slice(0, 80),
          title: t.title.slice(0, 180),
          description: (t.description || '').slice(0, 1500),
          agentKey: t.agentKey && t.agentKey in PM_AGENT_MAP ? t.agentKey : 'project_manager',
          stepOrder: startOrder + idx,
          status: 'pending',
        }))
      )
      .returning();

    const allTasks = await db
      .select()
      .from(pmTasks)
      .where(and(eq(pmTasks.projectId, projectId), eq(pmTasks.userId, req.dbUser!.id)))
      .orderBy(asc(pmTasks.stepOrder), asc(pmTasks.id));

    const progress = computeProjectProgress(allTasks);
    await db
      .update(pmProjects)
      .set({ progressPercent: progress, updatedAt: new Date() })
      .where(eq(pmProjects.id, projectId));

    return res.status(201).json({ addedTasks: inserted, tasks: allTasks, progressPercent: progress });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر تقسيم المهام للمشروع.');
  } finally {
    cleanup();
  }
});

pmRouter.post('/projects/:id/tasks/:taskId/execute', requireAuth, pmRateLimiter, async (req: AuthRequest, res) => {
  const { signal, cleanup } = createClientAbortSignal(res);
  const started = Date.now();
  try {
    const projectId = Number(req.params.id);
    const taskId = Number(req.params.taskId);
    if (!Number.isInteger(projectId) || !Number.isInteger(taskId)) {
      return res.status(400).json({ error: 'معرّف المشروع أو المهمة غير صالح.' });
    }

    const [task] = await db
      .select()
      .from(pmTasks)
      .where(
        and(eq(pmTasks.id, taskId), eq(pmTasks.projectId, projectId), eq(pmTasks.userId, req.dbUser!.id))
      )
      .limit(1);
    if (!task) return res.status(404).json({ error: 'المهمة غير موجودة.' });

    await db
      .update(pmTasks)
      .set({ status: 'running', errorMessage: null, updatedAt: new Date() })
      .where(eq(pmTasks.id, taskId));

    const agentDef = PM_AGENT_MAP[(task.agentKey as PmAgentKey) in PM_AGENT_MAP ? (task.agentKey as PmAgentKey) : 'project_manager'];
    const context = await getProjectContextSnippet(projectId, req.dbUser!.id);

    try {
      const result = await runModelCenterText({
        provider: (req.body?.provider as ModelCenterProviderChoice) || 'auto',
        model: typeof req.body?.model === 'string' ? req.body.model : undefined,
        mode: (req.body?.mode as ModelCenterMode) || 'auto',
        task: task.agentKey === 'coding' || task.agentKey === 'website' ? 'code' : 'ideas',
        toolSlug: 'pm-task-execute',
        timeoutMs: 36_000,
        signal,
        systemInstruction: `${agentDef.systemInstruction}
أنت تنفّذ الآن خطوة محددة داخل مركز تنفيذ المهام لمشروع محفوظ. قدّم مخرجاً كاملاً قابلاً للاستخدام مباشرة بتنسيق Markdown.
${context ? `\nسياق المشروع:\n${context}` : ''}`,
        prompt: `المرحلة: ${task.phase}\nعنوان الخطوة: ${task.title}\nالتفاصيل: ${task.description || task.title}`,
      });

      const prevLog = task.editLogJson ? (JSON.parse(task.editLogJson) as Array<Record<string, unknown>>) : [];
      prevLog.push({
        at: new Date().toISOString(),
        event: 'executed',
        provider: result.provider,
        model: result.model,
        durationMs: result.durationMs,
      });

      const [updatedTask] = await db
        .update(pmTasks)
        .set({
          status: 'completed',
          outputContent: result.text,
          errorMessage: null,
          modelUsed: result.model,
          durationMs: Date.now() - started,
          editLogJson: JSON.stringify(prevLog),
          updatedAt: new Date(),
        })
        .where(eq(pmTasks.id, taskId))
        .returning();

      const allTasks = await db
        .select()
        .from(pmTasks)
        .where(and(eq(pmTasks.projectId, projectId), eq(pmTasks.userId, req.dbUser!.id)));
      const progress = computeProjectProgress(allTasks);
      const nextStatus = progress === 100 ? 'completed' : 'in_progress';

      await db
        .update(pmProjects)
        .set({ progressPercent: progress, status: nextStatus, updatedAt: new Date() })
        .where(eq(pmProjects.id, projectId));

      await appendProjectMemoryIfOwned({
        projectId,
        userId: req.dbUser!.id,
        entryType: 'agent_report',
        title: `إنجاز خطوة: ${task.title}`,
        content: result.text.slice(0, 5000),
      });

      return res.json({ task: updatedTask, progressPercent: progress, projectStatus: nextStatus });
    } catch (execErr) {
      const errMsg = execErr instanceof Error ? execErr.message : 'فشل تنفيذ الخطوة.';
      const isAborted = signal.aborted;
      const [failedTask] = await db
        .update(pmTasks)
        .set({
          status: isAborted ? 'paused' : 'failed',
          errorMessage: isAborted ? 'تم إيقاف تنفيذ الخطوة بناءً على طلب المستخدم.' : errMsg,
          durationMs: Date.now() - started,
          updatedAt: new Date(),
        })
        .where(eq(pmTasks.id, taskId))
        .returning();

      return res.status(isAborted ? 499 : 502).json({
        error: failedTask.errorMessage,
        task: failedTask,
      });
    }
  } catch (err) {
    return sendPmError(res, err, 'تعذّر تنفيذ المهمة.');
  } finally {
    cleanup();
  }
});

pmRouter.patch('/projects/:id/tasks/:taskId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const taskId = Number(req.params.taskId);
    if (!Number.isInteger(projectId) || !Number.isInteger(taskId)) {
      return res.status(400).json({ error: 'معرّف غير صالح.' });
    }

    const schema = z.object({
      title: z.string().trim().min(2).max(180).optional(),
      description: z.string().max(1500).optional(),
      phase: z.string().max(80).optional(),
      status: z.enum(['pending', 'running', 'paused', 'completed', 'failed']).optional(),
      outputContent: z.string().max(40_000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'بيانات تعديل المهمة غير صالحة.' });

    const [updated] = await db
      .update(pmTasks)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(pmTasks.id, taskId), eq(pmTasks.projectId, projectId), eq(pmTasks.userId, req.dbUser!.id)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'المهمة غير موجودة.' });

    const allTasks = await db
      .select()
      .from(pmTasks)
      .where(and(eq(pmTasks.projectId, projectId), eq(pmTasks.userId, req.dbUser!.id)));
    const progress = computeProjectProgress(allTasks);
    await db
      .update(pmProjects)
      .set({ progressPercent: progress, updatedAt: new Date() })
      .where(eq(pmProjects.id, projectId));

    return res.json({ task: updated, progressPercent: progress });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر تحديث المهمة.');
  }
});

pmRouter.delete('/projects/:id/tasks/:taskId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const taskId = Number(req.params.taskId);
    if (!Number.isInteger(projectId) || !Number.isInteger(taskId)) {
      return res.status(400).json({ error: 'معرّف غير صالح.' });
    }

    const deleted = await db
      .delete(pmTasks)
      .where(and(eq(pmTasks.id, taskId), eq(pmTasks.projectId, projectId), eq(pmTasks.userId, req.dbUser!.id)))
      .returning({ id: pmTasks.id });
    if (!deleted.length) return res.status(404).json({ error: 'المهمة غير موجودة.' });

    const allTasks = await db
      .select()
      .from(pmTasks)
      .where(and(eq(pmTasks.projectId, projectId), eq(pmTasks.userId, req.dbUser!.id)));
    const progress = computeProjectProgress(allTasks);
    await db
      .update(pmProjects)
      .set({ progressPercent: progress, updatedAt: new Date() })
      .where(eq(pmProjects.id, projectId));

    return res.json({ ok: true, progressPercent: progress });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر حذف المهمة.');
  }
});

// ==========================================
// 12. PROJECT MEMORY (USER-ISOLATED)
// ==========================================

pmRouter.get('/projects/:id/memory', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId)) return res.status(400).json({ error: 'معرّف غير صالح.' });

    const entries = await db
      .select()
      .from(pmMemoryEntries)
      .where(and(eq(pmMemoryEntries.projectId, projectId), eq(pmMemoryEntries.userId, req.dbUser!.id)))
      .orderBy(desc(pmMemoryEntries.createdAt))
      .limit(100);
    return res.json({ memory: entries });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر جلب ذاكرة المشروع.');
  }
});

pmRouter.post('/projects/:id/memory', requireAuth, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId)) return res.status(400).json({ error: 'معرّف غير صالح.' });

    const [owned] = await db
      .select({ id: pmProjects.id })
      .from(pmProjects)
      .where(and(eq(pmProjects.id, projectId), eq(pmProjects.userId, req.dbUser!.id)))
      .limit(1);
    if (!owned) return res.status(404).json({ error: 'المشروع غير موجود.' });

    const schema = z.object({
      entryType: z.enum(['description', 'decision', 'chat', 'code', 'edit', 'file', 'agent_report', 'note']).default('decision'),
      title: z.string().trim().min(2).max(140),
      content: z.string().trim().min(2).max(20_000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'يرجى إدخال عنوان ومحتوى صالح للذاكرة.' });

    const [entry] = await db
      .insert(pmMemoryEntries)
      .values({
        projectId,
        userId: req.dbUser!.id,
        entryType: parsed.data.entryType,
        title: parsed.data.title,
        content: parsed.data.content,
      })
      .returning();

    return res.status(201).json({ entry });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر حفظ عنصر الذاكرة.');
  }
});

// ==========================================
// 13. FILE INTELLIGENCE (MULTI-FILE PDF/DOCX/XLSX/PPTX/CSV/TXT/IMAGES)
// ==========================================

pmRouter.post('/files/analyze', requireAuthForAi, pmRateLimiter, async (req: AuthRequest, res) => {
  const { signal, cleanup } = createClientAbortSignal(res);
  try {
    const schema = z.object({
      action: z.enum(['summarize', 'extract_info', 'extract_tables', 'qa', 'compare', 'generate_doc']),
      question: z.string().max(3000).optional(),
      projectId: z.number().int().positive().optional(),
      provider: z.enum(['auto', 'gemini', 'groq', 'openrouter']).optional(),
      model: z.string().max(100).optional(),
      files: z
        .array(
          z.object({
            fileName: z.string().min(1).max(180),
            mimeType: z.string().max(120).default('application/octet-stream'),
            base64Data: z.string().min(4),
          })
        )
        .min(1)
        .max(5),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى رفع ملف واحد على الأقل (حتى 5 ملفات) بصيغة مدعومة.' });
    }

    const parsedFiles = await Promise.all(parsed.data.files.map((f) => parseIntelFile(f)));
    const firstImage = parsedFiles.find((f) => f.inlineImage)?.inlineImage;

    const combinedText = parsedFiles
      .map(
        (f, idx) =>
          `=== ملف ${idx + 1}: ${f.fileName} (${f.fileType.toUpperCase()} · ${Math.round(f.sizeBytes / 1024)} KB) ===\n${
            f.extractedText || '[لا يوجد نص مستخرج مباشر]'
          }`
      )
      .join('\n\n')
      .slice(0, 48_000);

    const actionPrompts: Record<string, string> = {
      summarize: 'قدّم ملخصاً تنفيذياً شاملاً ومنظماً بالنقاط الأساسية لكل ملف ثم ملخصاً موحداً.',
      extract_info: 'استخرج كافة المعلومات الأساسية (الأسماء، التواريخ، الأرقام، الالتزامات، التوصيات) بشكل منظم ودقيق.',
      extract_tables: 'استخرج الجداول والبيانات الرقمية بصيغة جداول Markdown دقيقة مع ذكر أي أعمدة ناقصة.',
      qa: `أجب بدقة على سؤال المستخدم التالي استناداً إلى الملفات المرفقة فقط: ${parsed.data.question || 'ما أبرز ما في الملفات؟'}`,
      compare: 'قارن بين الملفات المرفقة في جدول مقارنة شامل يوضح أوجه التشابه والاختلاف والفروقات الجوهرية.',
      generate_doc: `أنشئ مستنداً رسمياً جديداً منظماً ومُحسّناً اعتماداً على محتوى هذه الملفات. تعليمات إضافية: ${parsed.data.question || 'تقرير مهني موحد'}`,
    };

    const result = await runModelCenterText({
      provider: firstImage ? 'gemini' : (parsed.data.provider as ModelCenterProviderChoice),
      model: parsed.data.model,
      mode: 'quality',
      task: firstImage ? 'image-analyze' : 'writing',
      toolSlug: 'pm-file-intelligence',
      inlineData: firstImage,
      timeoutMs: 38_000,
      signal,
      systemInstruction:
        'أنت محرك ذكاء الملفات FILE INTELLIGENCE في DABERHA AI 5.0. اعتمد حصراً على المحتوى الفعلي المستخرج من الملفات المرفقة، واذكر اسم الملف عند الإشارة لأي معلومة، ولا تخترع أرقاماً غير موجودة في الملفات.',
      prompt: `${actionPrompts[parsed.data.action]}\n\n${combinedText}`,
    });

    // Persist parsed file records isolated to authenticated user
    if (req.dbUser) {
      let validProjectId: number | null = null;
      if (parsed.data.projectId) {
        const [owned] = await db
          .select({ id: pmProjects.id })
          .from(pmProjects)
          .where(and(eq(pmProjects.id, parsed.data.projectId), eq(pmProjects.userId, req.dbUser.id)))
          .limit(1);
        validProjectId = owned?.id ?? null;
      }

      for (const f of parsedFiles) {
        try {
          await db.insert(pmProjectFiles).values({
            projectId: validProjectId,
            userId: req.dbUser.id,
            fileName: f.fileName.slice(0, 180),
            fileType: f.fileType,
            mimeType: f.mimeType.slice(0, 120),
            sizeBytes: f.sizeBytes,
            extractedText: f.extractedText.slice(0, 20_000),
            summaryText: result.text.slice(0, 4000),
          });
        } catch {
          // Non-fatal
        }
      }

      if (validProjectId) {
        await appendProjectMemoryIfOwned({
          projectId: validProjectId,
          userId: req.dbUser.id,
          entryType: 'file',
          title: `تحليل ملفات (${parsedFiles.map((f) => f.fileName).join('، ')})`,
          content: result.text.slice(0, 5000),
        });
      }
    }

    return res.json({
      analysis: result.text,
      files: parsedFiles.map((f) => ({
        fileName: f.fileName,
        fileType: f.fileType,
        sizeBytes: f.sizeBytes,
        extractedPreview: f.extractedText.slice(0, 600),
        extractedChars: f.extractedText.length,
      })),
      provider: result.provider,
      model: result.model,
      durationMs: result.durationMs,
    });
  } catch (err) {
    return sendPmError(res, err, 'تعذّر تحليل الملفات المرفوعة.');
  } finally {
    cleanup();
  }
});

// ==========================================
// 14. SMART RESEARCH (REAL SEARCH GROUNDING + SSRF-SAFE URL ANALYZER)
// ==========================================

pmRouter.post('/research', requireAuthForAi, pmRateLimiter, async (req: AuthRequest, res) => {
  const { signal, cleanup } = createClientAbortSignal(res);
  try {
    const schema = z.object({
      query: z.string().trim().max(2000).default(''),
      targetUrl: z.string().trim().max(2048).optional(),
      depth: z.enum(['quick', 'deep']).default('quick'),
      language: z.enum(['ar', 'en']).default('ar'),
      projectId: z.number().int().positive().optional(),
      provider: z.enum(['auto', 'gemini', 'groq', 'openrouter']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || (!parsed.data.query && !parsed.data.targetUrl)) {
      return res.status(400).json({ error: 'يرجى إدخال موضوع بحث أو رابط عام لتحليله.' });
    }

    const research = await runSmartResearch({
      query: parsed.data.query,
      targetUrl: parsed.data.targetUrl,
      depth: parsed.data.depth,
      language: parsed.data.language,
      provider: parsed.data.provider as ModelCenterProviderChoice,
      signal,
    });

    await appendProjectMemoryIfOwned({
      projectId: parsed.data.projectId,
      userId: req.dbUser?.id,
      entryType: 'note',
      title: `بحث ذكي: ${research.query.slice(0, 60)}`,
      content: `${research.statusNoticeAr}\n\n${research.summaryMarkdown.slice(0, 5000)}`,
    });

    return res.json(research);
  } catch (err) {
    return sendPmError(res, err, 'تعذّر إتمام البحث الذكي حالياً.');
  } finally {
    cleanup();
  }
});
