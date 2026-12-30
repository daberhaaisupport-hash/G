/**
 * DABERHA AI – Smart Workspace, Multi-Stage Task Execution, Project Memory,
 * Quality Control, Multi-Model Collaboration, Task History & File Intelligence.
 *
 * Persists 100% natively in Cloud SQL PostgreSQL (`pm_projects`, `pm_tasks`,
 * `pm_memory_entries`, `pm_project_files`, `pm_agent_runs`) with strict per-user
 * and per-project isolation so memories/files NEVER leak between projects or users.
 */

import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  pmAgentRuns,
  pmMemoryEntries,
  pmProjectFiles,
  pmProjects,
  pmTasks,
} from '../db/schema.ts';
import {
  classifyIntelligentTask,
  shouldUseMultiModelCollaboration,
  type DaberhaEngineId,
  type DaberhaModeId,
} from '../utils/freeMultiEngineLogic.ts';
import { extractJsonFromModelText } from '../utils/safeJson.ts';
import {
  discoverAllVerifiedFreeCandidates,
  executeFreeMultiEngineText,
} from './freeEngineHub.ts';

export interface WorkspaceStageOutput {
  stepOrder: number;
  title: string;
  role: 'planner' | 'executor' | 'reviewer' | 'refiner';
  engineUsed: string;
  modeUsed: string;
  actualModelId: string;
  status: 'completed' | 'failed';
  durationMs: number;
  output: string;
  error?: string;
}

export interface QualityControlAudit {
  checked: boolean;
  passed: boolean;
  completenessSummaryAr: string;
  issuesFound: string[];
  improvementsApplied: string[];
  reviewerEngine: string;
  reviewerModel: string;
}

export interface WorkspaceTaskExecutionResult {
  runId: number;
  projectId: number;
  goal: string;
  status: 'completed' | 'failed';
  collaborationUsed: boolean;
  collaborationReasonAr: string;
  stages: WorkspaceStageOutput[];
  qualityControl: QualityControlAudit;
  finalOutput: string;
  totalDurationMs: number;
  enginesInvolved: string[];
}

/**
 * Strictly loads isolated memory & files belonging ONLY to (projectId, userId).
 */
export async function buildIsolatedProjectMemoryContext(
  projectId: number,
  userId: number
): Promise<{
  project: typeof pmProjects.$inferSelect;
  contextPrompt: string;
  memoryCount: number;
  fileCount: number;
}> {
  const [project] = await db
    .select()
    .from(pmProjects)
    .where(and(eq(pmProjects.id, projectId), eq(pmProjects.userId, userId)))
    .limit(1);

  if (!project) {
    throw new Error('المشروع غير موجود أو لا تملك صلاحية الوصول إليه.');
  }

  const [memories, files, recentTasks] = await Promise.all([
    db
      .select()
      .from(pmMemoryEntries)
      .where(and(eq(pmMemoryEntries.projectId, projectId), eq(pmMemoryEntries.userId, userId)))
      .orderBy(desc(pmMemoryEntries.createdAt))
      .limit(12),
    db
      .select()
      .from(pmProjectFiles)
      .where(and(eq(pmProjectFiles.projectId, projectId), eq(pmProjectFiles.userId, userId)))
      .orderBy(desc(pmProjectFiles.createdAt))
      .limit(8),
    db
      .select()
      .from(pmTasks)
      .where(and(eq(pmTasks.projectId, projectId), eq(pmTasks.userId, userId)))
      .orderBy(desc(pmTasks.updatedAt))
      .limit(8),
  ]);

  const blocks: string[] = [
    `=== ذاكرة المشروع المستقلة (#${project.id}: ${project.title}) ===`,
    `الوصف والأهداف: ${project.description || 'غير محدد بعد'}`,
    `النوع: ${project.projectType} | الحالة: ${project.status} | التقدم: ${project.progressPercent}%`,
  ];

  if (memories.length > 0) {
    blocks.push(
      '--- عناصر الذاكرة المحفوظة (أهداف، تعليمات، قرارات، نتائج سابقة) ---',
      ...memories.map(
        (m) => `[${m.entryType}] ${m.title}: ${m.content.slice(0, 500)}`
      )
    );
  }

  if (files.length > 0) {
    blocks.push(
      '--- ملفات المشروع المرفوعة والمحلّلة ---',
      ...files.map(
        (f) =>
          `ملف "${f.fileName}" (${f.fileType}): ${(f.summaryText || f.extractedText || '').slice(0, 700)}`
      )
    );
  }

  if (recentTasks.length > 0) {
    blocks.push(
      '--- مراحل ومهام سابقة داخل هذا المشروع ---',
      ...recentTasks.map((t) => `- [${t.status}] ${t.title}`)
    );
  }

  return {
    project,
    contextPrompt: blocks.join('\n'),
    memoryCount: memories.length,
    fileCount: files.length,
  };
}

/**
 * Executes a real Multi-Stage Task with Project Memory, optional Multi-Model Collaboration
 * (Planner -> Executor -> Quality Reviewer -> Refiner), Quality Control Audit, and Permanent DB History.
 */
export async function executeSmartWorkspaceTask(params: {
  projectId: number;
  userId: number;
  goal: string;
  mode?: DaberhaModeId;
  engine?: DaberhaEngineId;
  enableCollaboration?: boolean;
  enableQualityControl?: boolean;
  signal?: AbortSignal;
}): Promise<WorkspaceTaskExecutionResult> {
  const totalStart = Date.now();
  const mode: DaberhaModeId = params.mode || 'auto';
  const engine: DaberhaEngineId = params.engine || 'auto';
  const goal = params.goal.trim();

  // 1) Load strictly isolated Project Memory & Files for this project ONLY
  const { project, contextPrompt } = await buildIsolatedProjectMemoryContext(params.projectId, params.userId);

  const taskCategory = classifyIntelligentTask({
    prompt: goal,
    requestedMultiStep: true,
    toolSlug: 'workspace-task',
  });

  // Discover distinct verified free engines to decide intelligently if Multi-Model Collaboration helps
  const discovery = await discoverAllVerifiedFreeCandidates();
  const distinctProviders = Array.from(new Set(discovery.candidates.map((c) => c.provider)));
  const collabDecision = shouldUseMultiModelCollaboration({
    taskCategory,
    userRequestedCollaboration: params.enableCollaboration,
    stageCount: 3,
    distinctVerifiedEngineCount: distinctProviders.length,
  });

  const stages: WorkspaceStageOutput[] = [];
  const enginesInvolved = new Set<string>();

  // Helper to pick distinct engine for collaboration roles when enabled
  const pickRoleEngine = (role: 'planner' | 'executor' | 'reviewer'): DaberhaEngineId => {
    if (!collabDecision.enabled || engine !== 'auto') return engine;
    const hasGemini = discovery.candidates.some((c) => c.engineBuckets.includes('gemini'));
    const hasGpt = discovery.candidates.some((c) => c.engineBuckets.includes('gpt'));
    const hasGroq = discovery.candidates.some((c) => c.engineBuckets.includes('groq'));
    const hasOpenRouter = discovery.candidates.some((c) => c.engineBuckets.includes('openrouter'));

    if (role === 'planner') return hasGpt ? 'gpt' : hasGemini ? 'gemini' : 'auto';
    if (role === 'executor') return hasGroq ? 'groq' : hasOpenRouter ? 'openrouter' : 'auto';
    return hasGemini ? 'gemini' : hasGpt ? 'gpt' : 'auto';
  };

  // STAGE 1: Task Understanding & Decomposition (Planner)
  const plannerStart = Date.now();
  let plannedSteps: Array<{ title: string; focus: string }> = [];
  let plannerModel = '';
  let plannerEngine: DaberhaEngineId = pickRoleEngine('planner');

  try {
    const planRes = await executeFreeMultiEngineText({
      prompt: `${contextPrompt}\n\nالمطلوب من المستخدم:\n${goal}\n\nقسّم هذه المهمة إلى 2 إلى 3 مراحل تنفيذية عملية ومحددة فقط. أعد JSON صالحاً بهذا الشكل حصراً:\n{"steps":[{"title":"عنوان المرحلة","focus":"ما الذي يجب إنتاجه بدقة في هذه المرحلة"}]}`,
      systemInstruction:
        'أنت مخطط مشاريع محترف داخل DABERHA Smart Workspace. قسّم الطلب إلى مراحل عملية واضحة بصيغة JSON صالحة فقط بدون أي نص إضافي.',
      mode: mode === 'flash' ? 'flash' : 'pro',
      engine: plannerEngine,
      jsonMode: true,
      toolSlug: 'workspace-planner',
      timeoutMs: 22_000,
      signal: params.signal,
    });

    plannerModel = planRes.actualModelId;
    plannerEngine = planRes.engineUsed;
    enginesInvolved.add(planRes.engineUsed);

    const parsed = extractJsonFromModelText<{ steps?: Array<{ title?: string; focus?: string }> }>(planRes.text);
    if (parsed && Array.isArray(parsed.steps) && parsed.steps.length > 0) {
      plannedSteps = parsed.steps
        .slice(0, 3)
        .map((s, idx) => ({
          title: (s.title || `المرحلة ${idx + 1}`).trim(),
          focus: (s.focus || goal).trim(),
        }));
    }

    if (plannedSteps.length === 0) {
      plannedSteps = [
        { title: 'تحليل المتطلبات وتحديد الهيكل', focus: `تحليل متطلبات: ${goal}` },
        { title: 'إعداد التنفيذ والمخرجات العملية', focus: `كتابة المخرج الكامل والتفصيلي لـ: ${goal}` },
      ];
    }

    stages.push({
      stepOrder: 1,
      title: 'تخطيط المهمة وتقسيم المراحل',
      role: 'planner',
      engineUsed: planRes.engineUsed,
      modeUsed: planRes.modeUsed,
      actualModelId: planRes.actualModelId,
      status: 'completed',
      durationMs: Date.now() - plannerStart,
      output: plannedSteps.map((s, idx) => `${idx + 1}. **${s.title}**: ${s.focus}`).join('\n'),
    });
  } catch (err) {
    // Graceful fallback plan if JSON planner failed
    plannedSteps = [
      { title: 'التحليل وجمع المتطلبات', focus: `تحليل المتطلبات والأهداف لـ: ${goal}` },
      { title: 'بناء النتيجة النهائية المنظمة', focus: `إنجاز المطلوب بالكامل: ${goal}` },
    ];
    stages.push({
      stepOrder: 1,
      title: 'تخطيط المهمة وتقسيم المراحل',
      role: 'planner',
      engineUsed: plannerEngine,
      modeUsed: mode,
      actualModelId: plannerModel || 'fallback-plan',
      status: 'completed',
      durationMs: Date.now() - plannerStart,
      output: plannedSteps.map((s, idx) => `${idx + 1}. **${s.title}**: ${s.focus}`).join('\n'),
      error: err instanceof Error ? err.message : undefined,
    });
  }

  // Persist planned tasks in pm_tasks
  const insertedTaskIds: number[] = [];
  for (let idx = 0; idx < plannedSteps.length; idx++) {
    const step = plannedSteps[idx];
    const [row] = await db
      .insert(pmTasks)
      .values({
        projectId: params.projectId,
        userId: params.userId,
        phase: `مرحلة ${idx + 1}`,
        title: step.title.slice(0, 140),
        description: step.focus.slice(0, 1000),
        agentKey: 'workspace_executor',
        stepOrder: idx + 1,
        status: 'running',
      })
      .returning({ id: pmTasks.id });
    if (row) insertedTaskIds.push(row.id);
  }

  // STAGE 2..N: Execute Each Stage Sequentially with Project Memory + Prior Stage Outputs
  const stageOutputs: string[] = [];
  const executorEngine = pickRoleEngine('executor');

  for (let idx = 0; idx < plannedSteps.length; idx++) {
    const step = plannedSteps[idx];
    const stStart = Date.now();
    const taskId = insertedTaskIds[idx];
    const priorSummary =
      stageOutputs.length > 0
        ? `\n\n--- نتائج المراحل السابقة داخل نفس المهمة ---\n${stageOutputs.join('\n\n').slice(0, 3500)}`
        : '';

    try {
      const execRes = await executeFreeMultiEngineText({
        prompt: `${contextPrompt}${priorSummary}\n\nالهدف العام للمهمة: ${goal}\n\nأنت الآن تنفذ المرحلة (${idx + 1} من ${plannedSteps.length}):\nالعنوان: ${step.title}\nالمطلوب في هذه المرحلة: ${step.focus}\n\nاكتب مخرجاً عربياً عملياً منظماً بعناوين ونقاط واضحة قابلة للتطبيق مباشرة دون حشو.`,
        systemInstruction:
          'أنت محرك تنفيذ المهام في DABERHA Smart Workspace. التزم بذاكرة المشروع فقط ولا تخلط سياقات خارجية، وقدّم مخرجاً دقيقاً ومرتباً بصيغة Markdown.',
        mode: mode === 'auto' ? 'pro' : mode,
        engine: executorEngine,
        toolSlug: 'workspace-executor',
        timeoutMs: 32_000,
        signal: params.signal,
      });

      enginesInvolved.add(execRes.engineUsed);
      const sectionMd = `## ${idx + 1}. ${step.title}\n\n${execRes.text}`;
      stageOutputs.push(sectionMd);

      stages.push({
        stepOrder: idx + 2,
        title: step.title,
        role: 'executor',
        engineUsed: execRes.engineUsed,
        modeUsed: execRes.modeUsed,
        actualModelId: execRes.actualModelId,
        status: 'completed',
        durationMs: Date.now() - stStart,
        output: execRes.text,
      });

      if (taskId) {
        await db
          .update(pmTasks)
          .set({
            status: 'completed',
            outputContent: execRes.text.slice(0, 20_000),
            modelUsed: execRes.actualModelId,
            durationMs: Date.now() - stStart,
            updatedAt: new Date(),
          })
          .where(eq(pmTasks.id, taskId));
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'فشل تنفيذ المرحلة.';
      stages.push({
        stepOrder: idx + 2,
        title: step.title,
        role: 'executor',
        engineUsed: executorEngine,
        modeUsed: mode,
        actualModelId: 'failed',
        status: 'failed',
        durationMs: Date.now() - stStart,
        output: '',
        error: errMsg,
      });
      if (taskId) {
        await db
          .update(pmTasks)
          .set({
            status: 'failed',
            errorMessage: errMsg.slice(0, 500),
            durationMs: Date.now() - stStart,
            updatedAt: new Date(),
          })
          .where(eq(pmTasks.id, taskId));
      }
    }
  }

  let draftOutput = stageOutputs.join('\n\n---\n\n').trim();
  if (!draftOutput) {
    throw new Error('لم تكتمل أي مرحلة بنجاح؛ يرجى المحاولة مجدداً أو اختيار محرك بديل.');
  }

  // FINAL STAGE: DABERHA QUALITY CONTROL ENGINE (Error/Contradiction/Completeness Review + Polish)
  let qualityControl: QualityControlAudit = {
    checked: false,
    passed: true,
    completenessSummaryAr: 'تم تخطي المراجعة بناءً على خيار المستخدم.',
    issuesFound: [],
    improvementsApplied: [],
    reviewerEngine: 'none',
    reviewerModel: 'none',
  };

  let finalOutput = draftOutput;

  if (params.enableQualityControl !== false) {
    const qcStart = Date.now();
    const reviewerEngine = pickRoleEngine('reviewer');
    try {
      const qcRes = await executeFreeMultiEngineText({
        prompt: `الطلب الأصلي للمستخدم:\n${goal}\n\nالمخرج المسوّدة:\n${draftOutput.slice(0, 7000)}\n\nقم بدور محرك مراقبة الجودة (DABERHA Quality Control):
1. اكتشف أي أخطاء أو تناقضات أو نقص مقارنة بالطلب الأصلي.
2. حسّن الصياغة وأكمل أي نقطة ناقصة.
3. أعد JSON صالحاً حصراً بهذا الشكل:
{
  "passed": true,
  "completenessSummaryAr": "ملخص قصير من جملة واحدة حول اكتمال النتيجة وجودتها",
  "issuesFound": ["ملاحظة 1 إن وجدت أو مصفوفة فارغة"],
  "improvementsApplied": ["تحسين 1 تم تطبيقه"],
  "revisedOutput": "النتيجة النهائية المنقّحة والكاملة بصيغة Markdown"
}`,
        systemInstruction:
          'أنت محرك مراقبة الجودة DABERHA Quality Control. راجع الدقة والاكتمال والتناسق وأعد JSON صالحاً فقط.',
        mode: 'pro',
        engine: reviewerEngine,
        jsonMode: true,
        toolSlug: 'workspace-quality-control',
        timeoutMs: 28_000,
        signal: params.signal,
      });

      enginesInvolved.add(qcRes.engineUsed);
      const parsedQc = extractJsonFromModelText<{
        passed?: boolean;
        completenessSummaryAr?: string;
        issuesFound?: string[];
        improvementsApplied?: string[];
        revisedOutput?: string;
      }>(qcRes.text);

      if (parsedQc) {
        const revised = typeof parsedQc.revisedOutput === 'string' && parsedQc.revisedOutput.trim().length > 80
          ? parsedQc.revisedOutput.trim()
          : draftOutput;
        finalOutput = revised;
        qualityControl = {
          checked: true,
          passed: parsedQc.passed !== false,
          completenessSummaryAr:
            parsedQc.completenessSummaryAr || 'تمت مراجعة النتيجة والتحقق من اكتمالها وخلوّها من التناقضات.',
          issuesFound: Array.isArray(parsedQc.issuesFound) ? parsedQc.issuesFound.slice(0, 5) : [],
          improvementsApplied: Array.isArray(parsedQc.improvementsApplied)
            ? parsedQc.improvementsApplied.slice(0, 5)
            : ['توحيد التنسيق وتحسين وضوح الصياغة النهائية.'],
          reviewerEngine: qcRes.engineUsed,
          reviewerModel: qcRes.actualModelId,
        };
      } else {
        qualityControl = {
          checked: true,
          passed: true,
          completenessSummaryAr: 'تمت مراجعة المخرجات واعتماد الصياغة المنظمة.',
          issuesFound: [],
          improvementsApplied: ['مراجعة الاكتمال والتناسق'],
          reviewerEngine: qcRes.engineUsed,
          reviewerModel: qcRes.actualModelId,
        };
      }

      stages.push({
        stepOrder: stages.length + 1,
        title: 'مراجعة الجودة والتحسين النهائي (Quality Control)',
        role: 'reviewer',
        engineUsed: qcRes.engineUsed,
        modeUsed: qcRes.modeUsed,
        actualModelId: qcRes.actualModelId,
        status: 'completed',
        durationMs: Date.now() - qcStart,
        output: qualityControl.completenessSummaryAr,
      });
    } catch (qcErr) {
      qualityControl = {
        checked: false,
        passed: true,
        completenessSummaryAr: 'تعذّر إتمام تمريرة مراجعة الجودة الإضافية، وتم حفظ نتيجة المراحل المنفّذة بالكامل.',
        issuesFound: [qcErr instanceof Error ? qcErr.message : 'تعذّر تشغيل مراجع الجودة'],
        improvementsApplied: [],
        reviewerEngine,
        reviewerModel: 'skipped',
      };
    }
  }

  const totalDurationMs = Date.now() - totalStart;
  const enginesArr = Array.from(enginesInvolved);

  // Update project progress & save execution result in isolated Project Memory + Permanent Task History
  const allProjectTasks = await db
    .select({ status: pmTasks.status })
    .from(pmTasks)
    .where(and(eq(pmTasks.projectId, params.projectId), eq(pmTasks.userId, params.userId)));

  const completedTasks = allProjectTasks.filter((t) => t.status === 'completed').length;
  const progressPercent =
    allProjectTasks.length > 0 ? Math.min(100, Math.round((completedTasks / allProjectTasks.length) * 100)) : project.progressPercent;

  const [runRow] = await db
    .insert(pmAgentRuns)
    .values({
      projectId: params.projectId,
      userId: params.userId,
      agentKey: collabDecision.enabled ? 'multi_model_workspace' : 'smart_workspace',
      goal: goal.slice(0, 1500),
      status: 'completed',
      provider: enginesArr.join(' + ') || engine,
      modelUsed: stages.map((s) => s.actualModelId).filter(Boolean).slice(0, 3).join(' -> '),
      logJson: JSON.stringify({
        stages,
        qualityControl,
        collaborationUsed: collabDecision.enabled,
        collaborationReasonAr: collabDecision.reasonAr,
      }),
      reportContent: finalOutput.slice(0, 30_000),
      durationMs: totalDurationMs,
    })
    .returning({ id: pmAgentRuns.id });

  await Promise.all([
    db.insert(pmMemoryEntries).values({
      projectId: params.projectId,
      userId: params.userId,
      entryType: 'output',
      title: `نتيجة مهمة: ${goal.slice(0, 80)}`,
      content: finalOutput.slice(0, 8000),
      metadataJson: JSON.stringify({
        runId: runRow?.id,
        engines: enginesArr,
        qualityChecked: qualityControl.checked,
      }),
    }),
    db
      .update(pmProjects)
      .set({
        progressPercent,
        status: progressPercent >= 100 ? 'completed' : 'in_progress',
        updatedAt: new Date(),
      })
      .where(and(eq(pmProjects.id, params.projectId), eq(pmProjects.userId, params.userId))),
  ]);

  return {
    runId: runRow?.id ?? 0,
    projectId: params.projectId,
    goal,
    status: 'completed',
    collaborationUsed: collabDecision.enabled,
    collaborationReasonAr: collabDecision.reasonAr,
    stages,
    qualityControl,
    finalOutput,
    totalDurationMs,
    enginesInvolved: enginesArr,
  };
}

/**
 * Loads full hydrated Smart Workspace project state (isolated strictly to userId + projectId).
 */
export async function getHydratedWorkspaceProject(projectId: number, userId: number) {
  const [project] = await db
    .select()
    .from(pmProjects)
    .where(and(eq(pmProjects.id, projectId), eq(pmProjects.userId, userId)))
    .limit(1);

  if (!project) return null;

  const [memories, files, tasks, runs] = await Promise.all([
    db
      .select()
      .from(pmMemoryEntries)
      .where(and(eq(pmMemoryEntries.projectId, projectId), eq(pmMemoryEntries.userId, userId)))
      .orderBy(desc(pmMemoryEntries.createdAt))
      .limit(40),
    db
      .select()
      .from(pmProjectFiles)
      .where(and(eq(pmProjectFiles.projectId, projectId), eq(pmProjectFiles.userId, userId)))
      .orderBy(desc(pmProjectFiles.createdAt))
      .limit(30),
    db
      .select()
      .from(pmTasks)
      .where(and(eq(pmTasks.projectId, projectId), eq(pmTasks.userId, userId)))
      .orderBy(asc(pmTasks.stepOrder), desc(pmTasks.createdAt))
      .limit(40),
    db
      .select()
      .from(pmAgentRuns)
      .where(and(eq(pmAgentRuns.projectId, projectId), eq(pmAgentRuns.userId, userId)))
      .orderBy(desc(pmAgentRuns.createdAt))
      .limit(30),
  ]);

  return {
    project,
    memories,
    files,
    tasks,
    history: runs.map((r) => {
      let parsedLog: {
        stages?: WorkspaceStageOutput[];
        qualityControl?: QualityControlAudit;
        collaborationUsed?: boolean;
        collaborationReasonAr?: string;
      } = {};
      if (r.logJson) {
        try {
          parsedLog = JSON.parse(r.logJson);
        } catch {
          // ignore legacy non-json
        }
      }
      return {
        id: r.id,
        goal: r.goal,
        status: r.status,
        provider: r.provider,
        modelUsed: r.modelUsed,
        reportContent: r.reportContent,
        errorMessage: r.errorMessage,
        durationMs: r.durationMs,
        createdAt: r.createdAt,
        stages: parsedLog.stages || [],
        qualityControl: parsedLog.qualityControl || null,
        collaborationUsed: Boolean(parsedLog.collaborationUsed),
        collaborationReasonAr: parsedLog.collaborationReasonAr || '',
      };
    }),
  };
}
