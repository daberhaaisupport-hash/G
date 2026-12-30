/**
 * DABERHA AI – Smart Workspace API Routes (/api/workspace/*)
 *
 * Implements genuine differentiated software features backed by Cloud SQL PostgreSQL:
 * 1. DABERHA Smart Workspace (Projects: Create, Name, Save, Resume, Organize, Progress, Archive, Delete)
 * 2. DABERHA Task Execution (Multi-Stage Task Decomposition, Execution, Persistence, Review)
 * 3. DABERHA Project Memory (Strictly isolated per-project Goals, Instructions, Files, Decisions, Outputs)
 * 4. DABERHA Quality Control (Automated accuracy/contradiction/completeness review & polish)
 * 5. DABERHA Multi-Model Collaboration (Planner -> Executor -> Quality Reviewer across free engines)
 * 6. DABERHA Task History (Permanent searchable log of prompts, engines, stages, results, errors)
 * 7. DABERHA File Intelligence (Upload, extract, analyze, bind to project, continue working on files)
 */

import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  pmMemoryEntries,
  pmProjectFiles,
  pmProjects,
} from '../../db/schema.ts';
import type { DaberhaEngineId, DaberhaModeId } from '../../utils/freeMultiEngineLogic.ts';
import { requireAuth, type AuthRequest } from '../authMiddleware.ts';
import { parseIntelFile } from '../fileIntelligence.ts';
import { executeFreeMultiEngineText } from '../freeEngineHub.ts';
import { createRateLimitMiddleware } from '../security.ts';
import {
  executeSmartWorkspaceTask,
  getHydratedWorkspaceProject,
} from '../smartWorkspaceEngine.ts';

export const workspaceRouter = Router();
const aiLimit = createRateLimitMiddleware('ai');

// All Smart Workspace routes strictly enforce authenticated user ownership & project isolation
workspaceRouter.use(requireAuth);

// GET /api/workspace/projects
workspaceRouter.get('/projects', async (req: AuthRequest, res) => {
  try {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
    const rows = await db
      .select()
      .from(pmProjects)
      .where(eq(pmProjects.userId, req.dbUser!.id))
      .orderBy(desc(pmProjects.updatedAt))
      .limit(60);

    const filtered =
      statusFilter === 'archived'
        ? rows.filter((p) => p.status === 'archived')
        : statusFilter === 'active'
          ? rows.filter((p) => p.status !== 'archived')
          : rows;

    return res.json({ projects: filtered });
  } catch (err) {
    console.error('[Smart Workspace] list projects error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل مشاريع مساحة العمل.' });
  }
});

// POST /api/workspace/projects — Create a new Smart Workspace project + initial isolated memory
workspaceRouter.post('/projects', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      title: z.string().trim().min(2, 'يرجى كتابة اسم المشروع (حرفان على الأقل).').max(120),
      description: z.string().trim().max(2000).optional().default(''),
      projectType: z
        .enum(['general', 'website', 'app', 'brand', 'business', 'content', 'document', 'code', 'research'])
        .optional()
        .default('general'),
      initialGoal: z.string().trim().max(1500).optional(),
      initialInstructions: z.string().trim().max(1500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات المشروع غير صالحة.' });
    }

    const [created] = await db
      .insert(pmProjects)
      .values({
        userId: req.dbUser!.id,
        title: parsed.data.title,
        description: parsed.data.description,
        projectType: parsed.data.projectType,
        status: 'in_progress',
        isSaved: true,
        progressPercent: 5,
      })
      .returning();

    const memorySeed: Array<{ entryType: string; title: string; content: string }> = [];
    if (parsed.data.initialGoal) {
      memorySeed.push({
        entryType: 'goal',
        title: 'الهدف الأساسي للمشروع',
        content: parsed.data.initialGoal,
      });
    }
    if (parsed.data.initialInstructions) {
      memorySeed.push({
        entryType: 'instruction',
        title: 'تعليمات وضوابط العمل',
        content: parsed.data.initialInstructions,
      });
    }
    if (memorySeed.length > 0) {
      await db.insert(pmMemoryEntries).values(
        memorySeed.map((m) => ({
          projectId: created.id,
          userId: req.dbUser!.id,
          entryType: m.entryType,
          title: m.title,
          content: m.content,
        }))
      );
    }

    return res.status(201).json({ project: created });
  } catch (err) {
    console.error('[Smart Workspace] create project error:', err);
    return res.status(500).json({ error: 'تعذّر إنشاء المشروع حالياً.' });
  }
});

// GET /api/workspace/projects/:id — Hydrated isolated project workspace
workspaceRouter.get('/projects/:id', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId) || projectId <= 0) {
      return res.status(400).json({ error: 'معرّف المشروع غير صالح.' });
    }
    const hydrated = await getHydratedWorkspaceProject(projectId, req.dbUser!.id);
    if (!hydrated) {
      return res.status(404).json({ error: 'المشروع غير موجود أو لا تملك صلاحية الوصول إليه.' });
    }
    return res.json(hydrated);
  } catch (err) {
    console.error('[Smart Workspace] get project error:', err);
    return res.status(500).json({ error: 'تعذّر فتح تفاصيل المشروع.' });
  }
});

// PATCH /api/workspace/projects/:id — Rename, update description, progress, or archive/unarchive
workspaceRouter.patch('/projects/:id', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId) || projectId <= 0) {
      return res.status(400).json({ error: 'معرّف المشروع غير صالح.' });
    }
    const schema = z.object({
      title: z.string().trim().min(2).max(120).optional(),
      description: z.string().trim().max(2000).optional(),
      status: z.enum(['draft', 'in_progress', 'completed', 'archived']).optional(),
      progressPercent: z.number().int().min(0).max(100).optional(),
      isSaved: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات تحديث المشروع غير صالحة.' });
    }

    const [updated] = await db
      .update(pmProjects)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(pmProjects.id, projectId), eq(pmProjects.userId, req.dbUser!.id)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'المشروع غير موجود.' });
    return res.json({ project: updated });
  } catch (err) {
    console.error('[Smart Workspace] patch project error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث المشروع.' });
  }
});

// DELETE /api/workspace/projects/:id
workspaceRouter.delete('/projects/:id', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId) || projectId <= 0) {
      return res.status(400).json({ error: 'معرّف المشروع غير صالح.' });
    }
    const deleted = await db
      .delete(pmProjects)
      .where(and(eq(pmProjects.id, projectId), eq(pmProjects.userId, req.dbUser!.id)))
      .returning({ id: pmProjects.id });

    if (deleted.length === 0) return res.status(404).json({ error: 'المشروع غير موجود.' });
    return res.json({ ok: true, id: projectId });
  } catch (err) {
    console.error('[Smart Workspace] delete project error:', err);
    return res.status(500).json({ error: 'تعذّر حذف المشروع.' });
  }
});

// POST /api/workspace/projects/:id/memory — Add strictly project-isolated memory entry
workspaceRouter.post('/projects/:id/memory', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId) || projectId <= 0) {
      return res.status(400).json({ error: 'معرّف المشروع غير صالح.' });
    }

    const [owned] = await db
      .select({ id: pmProjects.id })
      .from(pmProjects)
      .where(and(eq(pmProjects.id, projectId), eq(pmProjects.userId, req.dbUser!.id)))
      .limit(1);
    if (!owned) return res.status(404).json({ error: 'المشروع غير موجود.' });

    const schema = z.object({
      entryType: z.enum(['goal', 'instruction', 'decision', 'milestone', 'output', 'file', 'note']).default('note'),
      title: z.string().trim().min(2).max(140),
      content: z.string().trim().min(2).max(15000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى إدخال عنوان ومحتوى صالح للذاكرة.' });
    }

    const [created] = await db
      .insert(pmMemoryEntries)
      .values({
        projectId,
        userId: req.dbUser!.id,
        entryType: parsed.data.entryType,
        title: parsed.data.title,
        content: parsed.data.content,
      })
      .returning();

    await db.update(pmProjects).set({ updatedAt: new Date() }).where(eq(pmProjects.id, projectId));
    return res.status(201).json({ memory: created });
  } catch (err) {
    console.error('[Smart Workspace] add memory error:', err);
    return res.status(500).json({ error: 'تعذّر حفظ العنصر في ذاكرة المشروع.' });
  }
});

// DELETE /api/workspace/projects/:id/memory/:memoryId
workspaceRouter.delete('/projects/:id/memory/:memoryId', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const memoryId = Number(req.params.memoryId);
    if (!Number.isInteger(projectId) || !Number.isInteger(memoryId)) {
      return res.status(400).json({ error: 'معرّفات غير صالحة.' });
    }
    const deleted = await db
      .delete(pmMemoryEntries)
      .where(
        and(
          eq(pmMemoryEntries.id, memoryId),
          eq(pmMemoryEntries.projectId, projectId),
          eq(pmMemoryEntries.userId, req.dbUser!.id)
        )
      )
      .returning({ id: pmMemoryEntries.id });
    if (deleted.length === 0) return res.status(404).json({ error: 'عنصر الذاكرة غير موجود.' });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[Smart Workspace] delete memory error:', err);
    return res.status(500).json({ error: 'تعذّر حذف عنصر الذاكرة.' });
  }
});

// POST /api/workspace/projects/:id/files — DABERHA File Intelligence (Upload, Extract, Analyze, Bind)
workspaceRouter.post('/projects/:id/files', aiLimit, async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId) || projectId <= 0) {
      return res.status(400).json({ error: 'معرّف المشروع غير صالح.' });
    }

    const [owned] = await db
      .select({ id: pmProjects.id, title: pmProjects.title })
      .from(pmProjects)
      .where(and(eq(pmProjects.id, projectId), eq(pmProjects.userId, req.dbUser!.id)))
      .limit(1);
    if (!owned) return res.status(404).json({ error: 'المشروع غير موجود.' });

    const schema = z.object({
      fileName: z.string().trim().min(1).max(200),
      mimeType: z.string().trim().min(1).max(120),
      base64: z.string().min(4).max(12_000_000),
      analysisQuestion: z.string().trim().max(1000).optional(),
      mode: z.enum(['flash', 'smart', 'pro', 'ultra', 'auto']).optional().default('auto'),
      engine: z.enum(['auto', 'gpt', 'claude', 'gemini', 'groq', 'openrouter']).optional().default('auto'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'بيانات الملف غير صالحة أو الحجم يتجاوز الحد المسموح.' });
    }

    const parsedFile = await parseIntelFile({
      fileName: parsed.data.fileName,
      mimeType: parsed.data.mimeType,
      base64Data: parsed.data.base64,
    });

    let summaryText = '';
    const isImage = parsedFile.fileType === 'image';
    try {
      const prompt = parsed.data.analysisQuestion
        ? `حلّل هذا الملف المربوط بمشروع "${owned.title}" وأجب عن السؤال التالي: ${parsed.data.analysisQuestion}\n\nالمحتوى المستخرج:\n${parsedFile.extractedText.slice(0, 7000)}`
        : `لخّص وحلّل هذا الملف المربوط بمشروع "${owned.title}" في نقاط واضحة: أهم المعطيات، التوصيات، والخطوات التالية.\n\nاسم الملف: ${parsedFile.fileName}\nالمحتوى المستخرج:\n${parsedFile.extractedText.slice(0, 7000)}`;

      const aiRes = await executeFreeMultiEngineText({
        prompt,
        systemInstruction: 'أنت محلل ملفات محترف في DABERHA File Intelligence. قدّم تحليلاً دقيقاً ومنظماً بالعربية.',
        mode: parsed.data.mode as DaberhaModeId,
        engine: parsed.data.engine as DaberhaEngineId,
        inlineData: isImage ? { data: parsed.data.base64, mimeType: parsed.data.mimeType } : undefined,
        toolSlug: 'file-intel',
        timeoutMs: 28_000,
      });
      summaryText = aiRes.text;
    } catch {
      summaryText = parsedFile.extractedText
        ? `تم استخراج ${parsedFile.extractedText.length} حرف من الملف بنجاح وحفظه داخل المشروع.`
        : 'تم رفع الملف وحفظه داخل المشروع.';
    }

    const [savedFile] = await db
      .insert(pmProjectFiles)
      .values({
        projectId,
        userId: req.dbUser!.id,
        fileName: parsedFile.fileName,
        fileType: parsedFile.fileType,
        mimeType: parsedFile.mimeType,
        sizeBytes: parsedFile.sizeBytes,
        extractedText: parsedFile.extractedText.slice(0, 30_000),
        summaryText: summaryText.slice(0, 12_000),
      })
      .returning();

    // Also link summary into this project's isolated memory so future tasks build on it!
    await db.insert(pmMemoryEntries).values({
      projectId,
      userId: req.dbUser!.id,
      entryType: 'file',
      title: `تحليل ملف: ${parsedFile.fileName}`,
      content: summaryText.slice(0, 6000),
      metadataJson: JSON.stringify({ fileId: savedFile.id, fileType: parsedFile.fileType }),
    });

    await db.update(pmProjects).set({ updatedAt: new Date() }).where(eq(pmProjects.id, projectId));
    return res.status(201).json({ file: savedFile });
  } catch (err) {
    console.error('[Smart Workspace] upload file error:', err);
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'تعذّر رفع وتحليل الملف داخل المشروع.',
    });
  }
});

// DELETE /api/workspace/projects/:id/files/:fileId
workspaceRouter.delete('/projects/:id/files/:fileId', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const fileId = Number(req.params.fileId);
    if (!Number.isInteger(projectId) || !Number.isInteger(fileId)) {
      return res.status(400).json({ error: 'معرّفات غير صالحة.' });
    }
    const deleted = await db
      .delete(pmProjectFiles)
      .where(
        and(
          eq(pmProjectFiles.id, fileId),
          eq(pmProjectFiles.projectId, projectId),
          eq(pmProjectFiles.userId, req.dbUser!.id)
        )
      )
      .returning({ id: pmProjectFiles.id });
    if (deleted.length === 0) return res.status(404).json({ error: 'الملف غير موجود.' });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[Smart Workspace] delete file error:', err);
    return res.status(500).json({ error: 'تعذّر حذف الملف.' });
  }
});

// POST /api/workspace/projects/:id/execute — Execute Multi-Stage Task + Memory + Quality Control + Multi-Model Collab
workspaceRouter.post('/projects/:id/execute', aiLimit, async (req: AuthRequest, res) => {
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId) || projectId <= 0) {
      return res.status(400).json({ error: 'معرّف المشروع غير صالح.' });
    }

    const schema = z.object({
      goal: z.string().trim().min(4, 'يرجى وصف المهمة المطلوبة بوضوح.').max(4000),
      mode: z.enum(['flash', 'smart', 'pro', 'ultra', 'auto']).optional().default('auto'),
      engine: z.enum(['auto', 'gpt', 'claude', 'gemini', 'groq', 'openrouter']).optional().default('auto'),
      enableCollaboration: z.boolean().optional().default(true),
      enableQualityControl: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات تنفيذ المهمة غير صالحة.' });
    }

    const result = await executeSmartWorkspaceTask({
      projectId,
      userId: req.dbUser!.id,
      goal: parsed.data.goal,
      mode: parsed.data.mode as DaberhaModeId,
      engine: parsed.data.engine as DaberhaEngineId,
      enableCollaboration: parsed.data.enableCollaboration,
      enableQualityControl: parsed.data.enableQualityControl,
      signal: controller.signal,
    });

    return res.json(result);
  } catch (err) {
    console.error('[Smart Workspace] execute task error:', err);
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'تعذّر تنفيذ المهمة متعددة المراحل حالياً.',
    });
  }
});
