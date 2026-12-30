/**
 * DABERHA AI — Personal Intelligence Backend Service
 *
 * Implements:
 * - Strictly user-isolated persistent memory (CRUD, toggle active, clear all, project separation)
 * - Personal Intelligence preferences (enable/disable intelligence, memory, auto-save, strict free mode, style)
 * - Context-aware retrieval of ONLY relevant memories + active project summaries for each AI request
 * - Non-blocking safe auto-memory capture (zero secrets/PII via detectSensitiveMemoryContent)
 * - Pre-delivery answer quality review & targeted repair pass
 * - Resumable persistent task continuity engine (auto-save after every step, step verification,
 *   never repeats completed steps, explicit user approval gate for sensitive operations)
 */

import { and, desc, eq, isNull, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  persistentTasks,
  pmProjects,
  userMemories,
  userSettings,
} from '../db/schema.ts';
import {
  analyzeUserIntent,
  computeNextResumableStep,
  decomposeComplexTaskSteps,
  extractPersonalMemoryCandidates,
  reviewAnswerQuality,
  selectRelevantPersonalMemories,
  type AnswerQualityReport,
  type PersistentTaskStatus,
  type PersistentTaskStep,
  type PersonalMemoryCategory,
  type PersonalMemoryScope,
  type ProjectContextSummary,
  type UserIntentAnalysis,
} from '../utils/personalIntelligenceLogic.ts';
import { detectSensitiveMemoryContent } from '../utils/superPlatformLogic.ts';
import { executeFreeMultiEngineText } from './freeEngineHub.ts';
import { logSecurityEvent } from './security.ts';

export interface PersonalIntelligenceSettingsState {
  preferredLanguage: string;
  preferredDialect: string;
  memoryEnabled: boolean;
  memoryAutoSave: boolean;
  personalIntelligenceEnabled: boolean;
  responseStyle: 'concise' | 'balanced' | 'detailed';
  strictFreeMode: boolean;
}

const DEFAULT_INTELLIGENCE_SETTINGS: PersonalIntelligenceSettingsState = {
  preferredLanguage: 'ar',
  preferredDialect: 'iraqi',
  memoryEnabled: true,
  memoryAutoSave: true,
  personalIntelligenceEnabled: true,
  responseStyle: 'balanced',
  strictFreeMode: false,
};

export async function getUserIntelligenceSettings(
  userId: number
): Promise<PersonalIntelligenceSettingsState> {
  const [row] = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);

  if (!row) return { ...DEFAULT_INTELLIGENCE_SETTINGS };

  const style =
    row.responseStyle === 'concise' || row.responseStyle === 'detailed'
      ? row.responseStyle
      : 'balanced';

  return {
    preferredLanguage: row.preferredLanguage || 'ar',
    preferredDialect: row.preferredDialect || 'iraqi',
    memoryEnabled: row.memoryEnabled ?? true,
    memoryAutoSave: row.memoryAutoSave ?? true,
    personalIntelligenceEnabled: row.personalIntelligenceEnabled ?? true,
    responseStyle: style,
    strictFreeMode: row.strictFreeMode ?? false,
  };
}

export async function updateUserIntelligenceSettings(
  userId: number,
  patch: Partial<PersonalIntelligenceSettingsState>
): Promise<PersonalIntelligenceSettingsState> {
  const current = await getUserIntelligenceSettings(userId);
  const next: PersonalIntelligenceSettingsState = {
    preferredLanguage: patch.preferredLanguage ?? current.preferredLanguage,
    preferredDialect: patch.preferredDialect ?? current.preferredDialect,
    memoryEnabled: patch.memoryEnabled ?? current.memoryEnabled,
    memoryAutoSave: patch.memoryAutoSave ?? current.memoryAutoSave,
    personalIntelligenceEnabled:
      patch.personalIntelligenceEnabled ?? current.personalIntelligenceEnabled,
    responseStyle: patch.responseStyle ?? current.responseStyle,
    strictFreeMode: patch.strictFreeMode ?? current.strictFreeMode,
  };

  await db
    .insert(userSettings)
    .values({
      userId,
      preferredLanguage: next.preferredLanguage,
      preferredDialect: next.preferredDialect,
      memoryEnabled: next.memoryEnabled,
      memoryAutoSave: next.memoryAutoSave,
      personalIntelligenceEnabled: next.personalIntelligenceEnabled,
      responseStyle: next.responseStyle,
      strictFreeMode: next.strictFreeMode,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: {
        preferredLanguage: next.preferredLanguage,
        preferredDialect: next.preferredDialect,
        memoryEnabled: next.memoryEnabled,
        memoryAutoSave: next.memoryAutoSave,
        personalIntelligenceEnabled: next.personalIntelligenceEnabled,
        responseStyle: next.responseStyle,
        strictFreeMode: next.strictFreeMode,
        updatedAt: new Date(),
      },
    });

  return next;
}

// =========================================================================
// STRICTLY ISOLATED PERSONAL MEMORY CRUD
// =========================================================================

export async function listUserMemoriesForOwner(params: {
  userId: number;
  scope?: 'all' | 'user' | 'project';
  projectId?: number | null;
}) {
  const conditions = [eq(userMemories.userId, params.userId)];
  if (params.scope === 'user') {
    conditions.push(eq(userMemories.scope, 'user'));
  } else if (params.scope === 'project') {
    conditions.push(eq(userMemories.scope, 'project'));
  }
  if (params.projectId) {
    conditions.push(eq(userMemories.projectId, params.projectId));
  }

  return db
    .select()
    .from(userMemories)
    .where(and(...conditions))
    .orderBy(desc(userMemories.importance), desc(userMemories.updatedAt))
    .limit(120);
}

export async function createUserMemoryForOwner(params: {
  userId: number;
  title: string;
  content: string;
  scope: PersonalMemoryScope;
  category: PersonalMemoryCategory;
  projectId?: number | null;
  importance?: number;
  autoSaved?: boolean;
  sourceConversationId?: number | null;
}): Promise<{ ok: true; memory: typeof userMemories.$inferSelect } | { ok: false; status: number; error: string }> {
  const check = detectSensitiveMemoryContent(`${params.title}\n${params.content}`);
  if (check.blocked) {
    return { ok: false, status: 400, error: check.reasonAr || 'محتوى حساس ممنوع حفظه في الذاكرة.' };
  }

  let safeProjectId: number | null = null;
  if (params.projectId) {
    const [proj] = await db
      .select({ id: pmProjects.id })
      .from(pmProjects)
      .where(and(eq(pmProjects.id, params.projectId), eq(pmProjects.userId, params.userId)))
      .limit(1);
    if (!proj) {
      return { ok: false, status: 404, error: 'المشروع المحدد غير موجود في حسابك.' };
    }
    safeProjectId = proj.id;
  }

  const [created] = await db
    .insert(userMemories)
    .values({
      userId: params.userId,
      projectId: safeProjectId,
      sourceConversationId: params.sourceConversationId ?? null,
      scope: safeProjectId ? 'project' : params.scope,
      category: params.category,
      title: params.title.trim().slice(0, 140),
      content: params.content.trim().slice(0, 2500),
      isActive: true,
      importance: Math.min(5, Math.max(1, params.importance ?? 3)),
      autoSaved: Boolean(params.autoSaved),
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .returning();

  return { ok: true, memory: created };
}

export async function updateUserMemoryForOwner(params: {
  userId: number;
  memoryId: number;
  title?: string;
  content?: string;
  category?: PersonalMemoryCategory;
  isActive?: boolean;
  importance?: number;
}): Promise<{ ok: true; memory: typeof userMemories.$inferSelect } | { ok: false; status: number; error: string }> {
  if (params.title !== undefined || params.content !== undefined) {
    const check = detectSensitiveMemoryContent(`${params.title || ''}\n${params.content || ''}`);
    if (check.blocked) {
      return { ok: false, status: 400, error: check.reasonAr || 'محتوى حساس ممنوع حفظه في الذاكرة.' };
    }
  }

  const [updated] = await db
    .update(userMemories)
    .set({
      ...(params.title !== undefined ? { title: params.title.trim().slice(0, 140) } : {}),
      ...(params.content !== undefined ? { content: params.content.trim().slice(0, 2500) } : {}),
      ...(params.category !== undefined ? { category: params.category } : {}),
      ...(params.isActive !== undefined ? { isActive: params.isActive } : {}),
      ...(params.importance !== undefined
        ? { importance: Math.min(5, Math.max(1, params.importance)) }
        : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(userMemories.id, params.memoryId), eq(userMemories.userId, params.userId)))
    .returning();

  if (!updated) {
    return { ok: false, status: 404, error: 'عنصر الذاكرة غير موجود في حسابك.' };
  }
  return { ok: true, memory: updated };
}

export async function deleteUserMemoryForOwner(userId: number, memoryId: number): Promise<boolean> {
  const deleted = await db
    .delete(userMemories)
    .where(and(eq(userMemories.id, memoryId), eq(userMemories.userId, userId)))
    .returning({ id: userMemories.id });
  return deleted.length > 0;
}

export async function clearAllUserMemoriesForOwner(
  userId: number,
  userEmail?: string,
  ipAddress?: string
): Promise<number> {
  const deleted = await db
    .delete(userMemories)
    .where(eq(userMemories.userId, userId))
    .returning({ id: userMemories.id });

  await logSecurityEvent({
    actorUserId: userId,
    actorEmail: userEmail || null,
    action: 'USER_MEMORY_CLEARED_ALL',
    targetType: 'user_memory',
    targetId: String(userId),
    ipAddress,
    severity: 'info',
    details: `حذف المستخدم جميع عناصر الذاكرة الدائمة (${deleted.length} عنصر).`,
  });

  return deleted.length;
}

export async function listUserSavedProjectContexts(userId: number): Promise<ProjectContextSummary[]> {
  const rows = await db
    .select()
    .from(pmProjects)
    .where(eq(pmProjects.userId, userId))
    .orderBy(desc(pmProjects.updatedAt))
    .limit(12);

  return rows.map((p) => ({
    id: p.id,
    title: p.title,
    projectType: p.projectType,
    status: p.status,
    progressPercent: p.progressPercent,
    decisions: (() => {
      try {
        const parsed = JSON.parse(p.decisionsJson || '[]');
        return Array.isArray(parsed) ? parsed.map(String).slice(0, 6) : [];
      } catch {
        return [];
      }
    })(),
    techStack: (() => {
      try {
        const parsed = JSON.parse(p.techStackJson || '[]');
        return Array.isArray(parsed) ? parsed.map(String).slice(0, 8) : [];
      } catch {
        return [];
      }
    })(),
  }));
}

// =========================================================================
// REQUEST-TIME PERSONAL CONTEXT & INTENT BUILDER
// =========================================================================

export interface BuiltPersonalContext {
  settings: PersonalIntelligenceSettingsState;
  intent: UserIntentAnalysis;
  memoriesUsedCount: number;
  projectContextsUsedCount: number;
  injectedSystemBlock: string;
}

export async function buildPersonalContextForRequest(params: {
  userId?: number;
  message: string;
  historyCount?: number;
  activeProjectId?: number | null;
  requestedDialect?: string;
}): Promise<BuiltPersonalContext> {
  const settings = params.userId
    ? await getUserIntelligenceSettings(params.userId)
    : { ...DEFAULT_INTELLIGENCE_SETTINGS, preferredDialect: params.requestedDialect || 'iraqi' };

  if (!params.userId || !settings.personalIntelligenceEnabled) {
    const intent = analyzeUserIntent({
      message: params.message,
      historyCount: params.historyCount,
      hasRelevantMemories: false,
      preferredDialect: params.requestedDialect || settings.preferredDialect,
      responseStyle: settings.responseStyle,
    });
    return {
      settings,
      intent,
      memoriesUsedCount: 0,
      projectContextsUsedCount: 0,
      injectedSystemBlock: intent.directivePrompt,
    };
  }

  const [rawMemories, projectContexts] = await Promise.all([
    settings.memoryEnabled
      ? db
          .select()
          .from(userMemories)
          .where(
            params.activeProjectId
              ? and(
                  eq(userMemories.userId, params.userId),
                  eq(userMemories.isActive, true),
                  or(eq(userMemories.projectId, params.activeProjectId), isNull(userMemories.projectId))
                )
              : and(eq(userMemories.userId, params.userId), eq(userMemories.isActive, true))
          )
          .orderBy(desc(userMemories.importance), desc(userMemories.updatedAt))
          .limit(50)
      : Promise.resolve([]),
    settings.memoryEnabled ? listUserSavedProjectContexts(params.userId) : Promise.resolve([]),
  ]);

  const relevantMemories = selectRelevantPersonalMemories({
    userId: params.userId,
    query: params.message,
    memories: rawMemories,
    memoryEnabled: settings.memoryEnabled,
    activeProjectId: params.activeProjectId,
    maxItems: 6,
  });

  // Match relevant saved projects ONLY if the query relates to them or an activeProjectId was specified
  const msgLower = params.message.toLowerCase();
  const relevantProjects = projectContexts
    .filter(
      (p) =>
        (params.activeProjectId && p.id === params.activeProjectId) ||
        msgLower.includes(p.title.toLowerCase()) ||
        (p.techStack || []).some((t) => t.length >= 3 && msgLower.includes(t.toLowerCase()))
    )
    .slice(0, 3);

  const intent = analyzeUserIntent({
    message: params.message,
    historyCount: params.historyCount,
    hasRelevantMemories: relevantMemories.length > 0 || relevantProjects.length > 0,
    preferredDialect: params.requestedDialect || settings.preferredDialect,
    responseStyle: settings.responseStyle,
  });

  const sections: string[] = [intent.directivePrompt];

  if (relevantMemories.length > 0) {
    sections.push(
      `الذاكرة الدائمة المرتبطة بهذا الطلب (خاصة بهذا المستخدم فقط — استخدمها بدقة دون تكرار مزعج):\n${relevantMemories
        .map((m) => `- [${m.scope === 'project' ? 'مشروع' : 'شخصي'}/${m.category}] ${m.title}: ${m.content.slice(0, 260)}`)
        .join('\n')}`
    );
  }

  if (relevantProjects.length > 0) {
    sections.push(
      `سياق المشاريع المحفوظة المرتبطة:\n${relevantProjects
        .map(
          (p) =>
            `- مشروع "${p.title}" (${p.projectType}, تقدم ${p.progressPercent}%)${
              p.techStack?.length ? ` · تقنيات: ${p.techStack.join(', ')}` : ''
            }${p.decisions?.length ? ` · قرارات: ${p.decisions.slice(0, 2).join(' | ')}` : ''}`
        )
        .join('\n')}`
    );
  }

  return {
    settings,
    intent,
    memoriesUsedCount: relevantMemories.length,
    projectContextsUsedCount: relevantProjects.length,
    injectedSystemBlock: sections.join('\n\n'),
  };
}

/**
 * Safely captures durable user preferences or project decisions in background
 * ONLY when personalIntelligenceEnabled && memoryEnabled && memoryAutoSave are all ON.
 */
export async function maybeAutoSaveMemoryFromTurn(params: {
  userId?: number;
  userMessage: string;
  activeProjectId?: number | null;
  conversationId?: number | null;
}): Promise<number> {
  if (!params.userId) return 0;
  try {
    const settings = await getUserIntelligenceSettings(params.userId);
    if (!settings.personalIntelligenceEnabled || !settings.memoryEnabled || !settings.memoryAutoSave) {
      return 0;
    }

    const candidates = extractPersonalMemoryCandidates({
      userMessage: params.userMessage,
      activeProjectId: params.activeProjectId,
    });
    if (candidates.length === 0) return 0;

    // Avoid storing duplicate identical auto-saved entries
    const existing = await db
      .select({ content: userMemories.content })
      .from(userMemories)
      .where(eq(userMemories.userId, params.userId))
      .orderBy(desc(userMemories.createdAt))
      .limit(30);
    const existingSet = new Set(existing.map((e) => e.content.trim().toLowerCase()));

    let savedCount = 0;
    for (const c of candidates.slice(0, 2)) {
      if (existingSet.has(c.content.trim().toLowerCase())) continue;
      const res = await createUserMemoryForOwner({
        userId: params.userId,
        title: c.title,
        content: c.content,
        scope: c.scope,
        category: c.category,
        projectId: c.scope === 'project' ? params.activeProjectId ?? null : null,
        importance: c.importance,
        autoSaved: true,
        sourceConversationId: params.conversationId ?? null,
      });
      if (res.ok) savedCount += 1;
    }
    return savedCount;
  } catch {
    return 0;
  }
}

// =========================================================================
// QUALITY REVIEW & OPTIONAL AUTO-REPAIR HELPER
// =========================================================================

export async function verifyAndRepairAnswerIfNeeded(params: {
  userMessage: string;
  answer: string;
  intent: UserIntentAnalysis;
  hadAttachment?: boolean;
  hadLiveSearch?: boolean;
  hadToolExecution?: boolean;
  allowRepairCall?: boolean;
  signal?: AbortSignal;
}): Promise<{ finalAnswer: string; qualityReport: AnswerQualityReport; repaired: boolean }> {
  const initialReport = reviewAnswerQuality({
    userMessage: params.userMessage,
    answer: params.answer,
    intent: params.intent,
    hadAttachment: params.hadAttachment,
    hadLiveSearch: params.hadLiveSearch,
    hadToolExecution: params.hadToolExecution,
  });

  if (!initialReport.needsRepair || !params.allowRepairCall || !initialReport.repairInstructionAr) {
    // Auto-close dangling code fence deterministically even without an extra LLM call
    let clean = params.answer;
    if (initialReport.issues.some((i) => i.code === 'unclosed_code_fence')) {
      clean = `${clean.trimEnd()}\n\`\`\``;
    }
    return { finalAnswer: clean, qualityReport: initialReport, repaired: clean !== params.answer };
  }

  try {
    const repairedRes = await executeFreeMultiEngineText({
      prompt: `طلب المستخدم الأصلي:\n${params.userMessage}\n\nالإجابة الأولية:\n${params.answer}\n\n${initialReport.repairInstructionAr}\n\nأعد كتابة الإجابة النهائية المصحّحة فقط بدون ذكر عملية المراجعة.`,
      systemInstruction:
        'أنت محرك مراجعة وتصحيح جودة الإجابات في DABERHA AI. أصلح الأخطاء والتناقضات والادعاءات غير المدعومة بدقة وصدق كامل.',
      mode: 'flash',
      engine: 'auto',
      allowFallbackAcrossEngines: true,
      toolSlug: 'quality-review-repair',
      timeoutMs: 14_000,
      signal: params.signal,
    });
    const repairedText = repairedRes.text.trim();
    if (repairedText.length >= 10) {
      const recheck = reviewAnswerQuality({
        userMessage: params.userMessage,
        answer: repairedText,
        intent: params.intent,
        hadAttachment: params.hadAttachment,
        hadLiveSearch: params.hadLiveSearch,
        hadToolExecution: params.hadToolExecution,
      });
      return { finalAnswer: repairedText, qualityReport: recheck, repaired: true };
    }
  } catch {
    // Non-fatal: keep original answer + attach honest report
  }

  return { finalAnswer: params.answer, qualityReport: initialReport, repaired: false };
}

// =========================================================================
// RESUMABLE TASK CONTINUITY ENGINE (PERSISTENT CHECKPOINTS + APPROVAL GATE)
// =========================================================================

export interface FormattedPersistentTask {
  id: number;
  userId: number;
  projectId: number | null;
  conversationId: number | null;
  title: string;
  goal: string;
  language: string;
  status: PersistentTaskStatus;
  steps: PersistentTaskStep[];
  completedStepsCount: number;
  totalStepsCount: number;
  currentStepIndex: number;
  progressPercent: number;
  requiresApproval: boolean;
  approvalReasonAr: string | null;
  approvedAt: Date | null;
  lastError: string | null;
  resultSummary: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function formatTaskRow(row: typeof persistentTasks.$inferSelect): FormattedPersistentTask {
  let steps: PersistentTaskStep[] = [];
  try {
    const parsed = JSON.parse(row.stepsJson || '[]');
    if (Array.isArray(parsed)) steps = parsed;
  } catch {
    steps = [];
  }
  const total = Math.max(steps.length, row.totalStepsCount || 0);
  const completed = steps.filter((s) => s.status === 'completed' && s.verified).length;
  const progressPercent = total > 0 ? Math.round((completed / total) * 100) : 0;

  return {
    id: row.id,
    userId: row.userId,
    projectId: row.projectId,
    conversationId: row.conversationId,
    title: row.title,
    goal: row.goal,
    language: row.language,
    status: row.status as PersistentTaskStatus,
    steps,
    completedStepsCount: completed,
    totalStepsCount: total,
    currentStepIndex: row.currentStepIndex,
    progressPercent,
    requiresApproval: row.requiresApproval,
    approvalReasonAr: row.approvalReasonAr,
    approvedAt: row.approvedAt,
    lastError: row.lastError,
    resultSummary: row.resultSummary,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function createPersistentTaskForOwner(params: {
  userId: number;
  title?: string;
  goal: string;
  language?: 'ar' | 'en';
  projectId?: number | null;
  conversationId?: number | null;
}): Promise<FormattedPersistentTask> {
  const lang = params.language === 'en' ? 'en' : 'ar';
  const decomposed = decomposeComplexTaskSteps({ goal: params.goal, language: lang });
  const title = (params.title || params.goal).trim().slice(0, 120);

  const [created] = await db
    .insert(persistentTasks)
    .values({
      userId: params.userId,
      projectId: params.projectId ?? null,
      conversationId: params.conversationId ?? null,
      title,
      goal: params.goal.trim().slice(0, 4000),
      language: lang,
      status: 'draft',
      stepsJson: JSON.stringify(decomposed.steps),
      completedStepsCount: 0,
      totalStepsCount: decomposed.steps.length,
      currentStepIndex: 0,
      requiresApproval: decomposed.requiresApproval,
      approvalReasonAr: decomposed.approvalReasonAr,
      approvedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .returning();

  return formatTaskRow(created);
}

export async function listPersistentTasksForOwner(userId: number): Promise<FormattedPersistentTask[]> {
  const rows = await db
    .select()
    .from(persistentTasks)
    .where(eq(persistentTasks.userId, userId))
    .orderBy(desc(persistentTasks.updatedAt))
    .limit(30);
  return rows.map(formatTaskRow);
}

export async function approvePersistentTaskForOwner(
  userId: number,
  taskId: number
): Promise<FormattedPersistentTask | null> {
  const [row] = await db
    .select()
    .from(persistentTasks)
    .where(and(eq(persistentTasks.id, taskId), eq(persistentTasks.userId, userId)))
    .limit(1);
  if (!row) return null;

  const formatted = formatTaskRow(row);
  const nextStatus: PersistentTaskStatus =
    formatted.status === 'awaiting_approval' ? 'paused' : formatted.status;

  const [updated] = await db
    .update(persistentTasks)
    .set({
      approvedAt: new Date(),
      status: nextStatus,
      updatedAt: new Date(),
    })
    .where(and(eq(persistentTasks.id, taskId), eq(persistentTasks.userId, userId)))
    .returning();

  return updated ? formatTaskRow(updated) : null;
}

export async function pausePersistentTaskForOwner(
  userId: number,
  taskId: number
): Promise<FormattedPersistentTask | null> {
  const [updated] = await db
    .update(persistentTasks)
    .set({ status: 'paused', updatedAt: new Date() })
    .where(and(eq(persistentTasks.id, taskId), eq(persistentTasks.userId, userId)))
    .returning();
  return updated ? formatTaskRow(updated) : null;
}

export async function deletePersistentTaskForOwner(userId: number, taskId: number): Promise<boolean> {
  const deleted = await db
    .delete(persistentTasks)
    .where(and(eq(persistentTasks.id, taskId), eq(persistentTasks.userId, userId)))
    .returning({ id: persistentTasks.id });
  return deleted.length > 0;
}

/**
 * Executes or resumes a persistent task from the exact next uncompleted step.
 * - NEVER repeats steps already marked completed & verified.
 * - Pauses with status='awaiting_approval' before any sensitive step if not yet approved.
 * - Persists checkpoint progress in PostgreSQL after EACH step so interruption never loses completed work.
 */
export async function resumePersistentTaskForOwner(params: {
  userId: number;
  taskId: number;
  maxStepsThisCall?: number;
  signal?: AbortSignal;
}): Promise<
  | { ok: true; task: FormattedPersistentTask; stepsExecutedNow: number[]; pausedForApproval: boolean }
  | { ok: false; status: number; error: string }
> {
  const [row] = await db
    .select()
    .from(persistentTasks)
    .where(and(eq(persistentTasks.id, params.taskId), eq(persistentTasks.userId, params.userId)))
    .limit(1);

  if (!row) {
    return { ok: false, status: 404, error: 'المهمة غير موجودة في حسابك.' };
  }

  const task = formatTaskRow(row);
  const steps: PersistentTaskStep[] = [...task.steps];
  const maxSteps = Math.min(Math.max(1, params.maxStepsThisCall ?? steps.length), steps.length);
  const stepsExecutedNow: number[] = [];

  // Load relevant user context once for continuity
  const personalCtx = await buildPersonalContextForRequest({
    userId: params.userId,
    message: task.goal,
    activeProjectId: task.projectId,
  });

  for (let iter = 0; iter < maxSteps; iter++) {
    const resumeState = computeNextResumableStep(steps);
    if (resumeState.allCompleted || resumeState.nextStepIndex === null) {
      const summary = steps
        .map((s, idx) => `### ${idx + 1}. ${s.titleAr}\n${s.output || ''}`)
        .join('\n\n');
      const [doneRow] = await db
        .update(persistentTasks)
        .set({
          status: 'completed',
          stepsJson: JSON.stringify(steps),
          completedStepsCount: steps.length,
          currentStepIndex: steps.length,
          resultSummary: summary.slice(0, 24000),
          lastError: null,
          updatedAt: new Date(),
        })
        .where(and(eq(persistentTasks.id, task.id), eq(persistentTasks.userId, params.userId)))
        .returning();
      return {
        ok: true,
        task: formatTaskRow(doneRow),
        stepsExecutedNow,
        pausedForApproval: false,
      };
    }

    const idx = resumeState.nextStepIndex;
    const step = steps[idx];

    // Sensitive step approval gate
    if (step.requiresApproval && !row.approvedAt) {
      const [waitRow] = await db
        .update(persistentTasks)
        .set({
          status: 'awaiting_approval',
          stepsJson: JSON.stringify(steps),
          completedStepsCount: resumeState.completedCount,
          currentStepIndex: idx,
          updatedAt: new Date(),
        })
        .where(and(eq(persistentTasks.id, task.id), eq(persistentTasks.userId, params.userId)))
        .returning();
      return {
        ok: true,
        task: formatTaskRow(waitRow),
        stepsExecutedNow,
        pausedForApproval: true,
      };
    }

    if (params.signal?.aborted) {
      const [pausedRow] = await db
        .update(persistentTasks)
        .set({
          status: 'paused',
          stepsJson: JSON.stringify(steps),
          completedStepsCount: resumeState.completedCount,
          currentStepIndex: idx,
          updatedAt: new Date(),
        })
        .where(and(eq(persistentTasks.id, task.id), eq(persistentTasks.userId, params.userId)))
        .returning();
      return {
        ok: true,
        task: formatTaskRow(pausedRow),
        stepsExecutedNow,
        pausedForApproval: false,
      };
    }

    step.status = 'running';
    step.error = null;
    await db
      .update(persistentTasks)
      .set({
        status: 'in_progress',
        stepsJson: JSON.stringify(steps),
        currentStepIndex: idx,
        updatedAt: new Date(),
      })
      .where(and(eq(persistentTasks.id, task.id), eq(persistentTasks.userId, params.userId)));

    const priorOutputs = steps
      .filter((s) => s.index < idx && s.status === 'completed' && s.output)
      .map((s) => `[الخطوة ${s.index + 1}: ${s.titleAr}]\n${s.output!.slice(0, 1200)}`)
      .join('\n\n');

    try {
      const execRes = await executeFreeMultiEngineText({
        prompt: [
          `الهدف العام للمهمة:\n${task.goal}`,
          priorOutputs ? `نتائج الخطوات المنجزة سابقاً (لا تكررها):\n${priorOutputs}` : '',
          `المطلوب الآن في الخطوة ${idx + 1} من ${steps.length} (${step.titleAr}):\n${step.descriptionAr}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        systemInstruction: `${personalCtx.injectedSystemBlock}\nأنت تنفذ خطوة محددة ضمن مهمة مستمرة في DABERHA AI. أنجز هذه الخطوة فقط بدقة ومن دون اختلاق تنفيذ أوامر خارجية.`,
        mode: idx === steps.length - 1 ? 'smart' : 'flash',
        engine: 'auto',
        allowFallbackAcrossEngines: true,
        toolSlug: 'persistent-task-step',
        timeoutMs: 24_000,
        signal: params.signal,
      });

      const stepText = execRes.text.trim();
      const verified = stepText.length >= 20;

      step.status = verified ? 'completed' : 'failed';
      step.verified = verified;
      step.output = stepText;
      step.modelUsed = execRes.actualModelId;
      step.error = verified ? null : 'مخرج الخطوة قصير جداً ولم يجتز التحقق.';
      step.completedAtIso = verified ? new Date().toISOString() : null;
      stepsExecutedNow.push(idx);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'تعذّر تنفيذ هذه الخطوة حالياً.';
      step.status = 'failed';
      step.verified = false;
      step.error = errMsg;

      const [failedRow] = await db
        .update(persistentTasks)
        .set({
          status: 'paused',
          stepsJson: JSON.stringify(steps),
          completedStepsCount: steps.filter((s) => s.status === 'completed' && s.verified).length,
          currentStepIndex: idx,
          lastError: errMsg,
          updatedAt: new Date(),
        })
        .where(and(eq(persistentTasks.id, task.id), eq(persistentTasks.userId, params.userId)))
        .returning();

      return {
        ok: true,
        task: formatTaskRow(failedRow),
        stepsExecutedNow,
        pausedForApproval: false,
      };
    }

    // Save checkpoint immediately after each step completes
    const doneCount = steps.filter((s) => s.status === 'completed' && s.verified).length;
    const isNowComplete = doneCount === steps.length;
    const summary = isNowComplete
      ? steps.map((s, i) => `### ${i + 1}. ${s.titleAr}\n${s.output || ''}`).join('\n\n')
      : null;

    await db
      .update(persistentTasks)
      .set({
        status: isNowComplete ? 'completed' : 'paused',
        stepsJson: JSON.stringify(steps),
        completedStepsCount: doneCount,
        currentStepIndex: isNowComplete ? steps.length : idx + 1,
        resultSummary: summary ? summary.slice(0, 24000) : row.resultSummary,
        lastError: null,
        updatedAt: new Date(),
      })
      .where(and(eq(persistentTasks.id, task.id), eq(persistentTasks.userId, params.userId)));
  }

  const [latest] = await db
    .select()
    .from(persistentTasks)
    .where(and(eq(persistentTasks.id, task.id), eq(persistentTasks.userId, params.userId)))
    .limit(1);

  return {
    ok: true,
    task: formatTaskRow(latest),
    stepsExecutedNow,
    pausedForApproval: false,
  };
}
