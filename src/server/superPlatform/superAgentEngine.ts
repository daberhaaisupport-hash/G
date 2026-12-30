/**
 * DABERHA AI — Super Agent & Multi-Agent Orchestration Engine
 * Supports 5 execution modes (quick, smart, deep_research, professional, autonomous),
 * 8 specialized agents executing in parallel non-duplicate waves, live web research,
 * contextual Smart Memory retrieval, retry/failover recovery, pre-delivery quality review,
 * SSE real-time progress streaming, and persistent save/resume in PostgreSQL.
 */

import { and, desc, eq, isNull, or } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { superAgentRuns, userMemories, userSettings } from '../../db/schema.ts';
import type { DaberhaEngineId, DaberhaModeId } from '../../utils/freeMultiEngineLogic.ts';
import {
  buildNonDuplicateAgentWaves,
  detectSensitiveMemoryContent,
  getSuperAgentModeSpec,
  MULTI_AGENT_ROSTER,
  rankRelevantMemories,
  type MultiAgentRoleId,
  type SuperAgentModeId,
} from '../../utils/superPlatformLogic.ts';
import { executeFreeMultiEngineText } from '../freeEngineHub.ts';
import { runSmartResearch, type ResearchSource } from '../smartResearch.ts';

export interface AgentStepRecord {
  waveIndex: number;
  agentId: MultiAgentRoleId;
  agentNameAr: string;
  agentNameEn: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  output: string;
  engineUsed?: string;
  modelUsed?: string;
  durationMs: number;
  retries: number;
  error?: string;
}

export interface QualityReviewSummary {
  passed: boolean;
  confidenceLabelAr: string;
  checkedAtIso: string;
  summaryAr: string;
  verifiedSourcesCount: number;
  failedStepsCount: number;
}

export interface SuperAgentStreamEvent {
  type:
    | 'run_created'
    | 'plan_ready'
    | 'wave_start'
    | 'agent_start'
    | 'agent_done'
    | 'agent_error'
    | 'complete'
    | 'error';
  runId?: number;
  waveIndex?: number;
  agentId?: MultiAgentRoleId;
  agentNameAr?: string;
  status?: string;
  message?: string;
  step?: AgentStepRecord;
  result?: SuperAgentRunResult;
}

export interface SuperAgentRunResult {
  runId: number | null;
  mode: SuperAgentModeId;
  status: 'completed' | 'paused' | 'failed';
  goal: string;
  language: 'ar' | 'en';
  waves: MultiAgentRoleId[][];
  steps: AgentStepRecord[];
  sources: ResearchSource[];
  qualityReview: QualityReviewSummary;
  finalOutput: string;
  memoriesUsedCount: number;
  totalDurationMs: number;
  errorMessage?: string | null;
}

function getAgentSpec(id: MultiAgentRoleId) {
  return MULTI_AGENT_ROSTER.find((a) => a.id === id) || MULTI_AGENT_ROSTER[0];
}

function mapAgentPreferredMode(preferred: 'flash' | 'pro' | 'coding' | 'ultra'): DaberhaModeId {
  if (preferred === 'flash') return 'flash';
  if (preferred === 'ultra') return 'ultra';
  if (preferred === 'coding') return 'pro';
  return 'pro';
}

async function loadRelevantUserMemories(params: {
  userId?: number;
  projectId?: number | null;
  goal: string;
}): Promise<{ block: string; count: number; autoSaveEnabled: boolean }> {
  if (!params.userId) {
    return { block: '', count: 0, autoSaveEnabled: false };
  }

  try {
    const [settingsRows, memoryRows] = await Promise.all([
      db
        .select({ memoryAutoSave: userSettings.memoryAutoSave })
        .from(userSettings)
        .where(eq(userSettings.userId, params.userId))
        .limit(1),
      db
        .select()
        .from(userMemories)
        .where(
          params.projectId
            ? and(
                eq(userMemories.userId, params.userId),
                or(eq(userMemories.projectId, params.projectId), isNull(userMemories.projectId))
              )
            : eq(userMemories.userId, params.userId)
        )
        .orderBy(desc(userMemories.updatedAt))
        .limit(40),
    ]);

    const autoSaveEnabled = settingsRows[0]?.memoryAutoSave ?? true;
    if (memoryRows.length === 0) {
      return { block: '', count: 0, autoSaveEnabled };
    }

    const relevant = rankRelevantMemories(params.goal, memoryRows, 6);
    const lines = relevant.map(
      (m) => `- [${m.scope}/${m.category}] ${m.title}: ${m.content.slice(0, 320)}`
    );
    return {
      block: lines.join('\n'),
      count: relevant.length,
      autoSaveEnabled,
    };
  } catch {
    return { block: '', count: 0, autoSaveEnabled: false };
  }
}

function buildAgentSystemPrompt(params: {
  agentId: MultiAgentRoleId;
  language: 'ar' | 'en';
  mode: SuperAgentModeId;
}): string {
  const langRule =
    params.language === 'en'
      ? 'Write clearly in professional English.'
      : 'اكتب باللغة العربية الاحترافية الواضحة والمنظمة.';

  const honestyRule =
    'قواعد صارمة: لا تدّعِ تنفيذ أي إجراء خارج الأدوات المتاحة فعلياً، ولا تختلق روابط أو أرقاماً وهمية، ولا تذكر أسماء شركات AI خارجية؛ قدّم نفسك كجزء من منظومة DABERHA AI فقط.';

  const roleMap: Record<MultiAgentRoleId, string> = {
    planning: `أنت وكيل التخطيط (Planning Agent) في DABERHA AI. حلّل الهدف المعقّد، حدّد نوع المهمة، ضع خطة تنفيذ مرحلية عملية وواضحة مع تحديد المدخلات والمخرجات والمخاطر المحتملة.`,
    research: `أنت وكيل البحث (Research Agent) في DABERHA AI. اجمع الحقائق المنظمة وقارن المصادر المرفقة بدقة مع التمييز التام بين الحقائق الموثقة والاستنتاجات التحليلية.`,
    coding: `أنت وكيل البرمجة (Coding Agent) في DABERHA AI. صمّم البنية التقنية واكتب كوداً نظيفاً وعملياً وقابلاً للاختبار مع شرح الخطوات والتنبيهات التقنية.`,
    creative: `أنت وكيل الإبداع والتصميم (Creative Agent) في DABERHA AI. قدّم أفكاراً إبداعية، نصوصاً تسويقية، سيناريوهات، أو تصورات بصرية مبتكرة ومصممة خصيصاً للجمهور المستهدف.`,
    data: `أنت وكيل تحليل البيانات (Data Agent) في DABERHA AI. نظّم المقارنات في جداول واضحة، استخلص مؤشرات الأداء (KPIs) والأنماط الرقمية والتوصيات المبنية على المنطق.`,
    review: `أنت وكيل المراجعة والجودة (Review Agent) في DABERHA AI. افحص مخرجات الوكلاء السابقين بحثاً عن أي تناقضات أو نواقص أو أخطاء منطقية، وقدّم قائمة تدقيق وتحسينات دقيقة.`,
    security: `أنت وكيل فحص الأمان (Security Agent) في DABERHA AI. راجع المخرجات بحثاً عن مخاطر أمنية، تسريب أسرار، ثغرات إدخال أو خصوصية، وقدّم توصيات تحصين عملية.`,
    final_judge: `أنت المحكّم النهائي (Final Judge) في DABERHA AI. ادمج أفضل ما قدّمه جميع الوكلاء في إجابة نهائية متكاملة، متسقة، وخالية من التكرار والتناقض وجاهزة للتسليم المباشر للمستخدم.`,
  };

  return `${roleMap[params.agentId]}\nوضع التشغيل: ${params.mode}.\n${langRule}\n${honestyRule}`;
}

async function runSingleAgentStep(params: {
  waveIndex: number;
  agentId: MultiAgentRoleId;
  goal: string;
  mode: SuperAgentModeId;
  language: 'ar' | 'en';
  engine?: DaberhaEngineId;
  memoryBlock: string;
  priorOutputsText: string;
  allowWebResearch: boolean;
  signal?: AbortSignal;
}): Promise<{ step: AgentStepRecord; newSources: ResearchSource[] }> {
  const spec = getAgentSpec(params.agentId);
  const started = Date.now();
  const newSources: ResearchSource[] = [];

  // Research Agent runs real live web search when mode permits
  if (params.agentId === 'research' && params.allowWebResearch) {
    try {
      const research = await runSmartResearch({
        query: params.goal,
        depth: params.mode === 'deep_research' || params.mode === 'autonomous' ? 'deep' : 'quick',
        language: params.language,
        signal: params.signal,
      });
      newSources.push(...research.sources);
      const sourceNote = research.liveSearchUsed
        ? `\n\n(${research.statusNoticeAr})`
        : `\n\n(${research.statusNoticeAr})`;
      return {
        step: {
          waveIndex: params.waveIndex,
          agentId: params.agentId,
          agentNameAr: spec.nameAr,
          agentNameEn: spec.nameEn,
          status: 'completed',
          output: `${research.summaryMarkdown}${sourceNote}`.trim(),
          engineUsed: research.searchProvider,
          modelUsed: research.model,
          durationMs: Date.now() - started,
          retries: 0,
        },
        newSources,
      };
    } catch {
      // Fall through to multi-engine analytical execution with retry below
    }
  }

  const promptSections = [
    `الهدف الرئيسي للمستخدم:\n${params.goal}`,
    params.memoryBlock ? `ذاكرة المستخدم والمشروع ذات الصلة:\n${params.memoryBlock}` : '',
    params.priorOutputsText ? `مخرجات المراحل السابقة للفريق:\n${params.priorOutputsText}` : '',
    params.agentId === 'final_judge'
      ? 'المطلوب الآن: دمج كل ما سبق وتصحيح أي ملاحظات من وكيل المراجعة ووكيل الأمان وإصدار النتيجة النهائية الشاملة والمنظمة.'
      : `المطلوب منك بصفتك ${spec.nameAr}: نفّذ دورك بدقة وبدون تكرار غير ضروري.`,
  ].filter(Boolean);

  let retries = 0;
  let lastErrMsg = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await executeFreeMultiEngineText({
        prompt: promptSections.join('\n\n'),
        systemInstruction: buildAgentSystemPrompt({
          agentId: params.agentId,
          language: params.language,
          mode: params.mode,
        }),
        mode:
          params.mode === 'quick'
            ? 'flash'
            : mapAgentPreferredMode(spec.preferredMode),
        engine: attempt === 0 ? params.engine || 'auto' : 'auto',
        allowFallbackAcrossEngines: true,
        toolSlug: `super-agent-${params.agentId}`,
        timeoutMs: params.mode === 'quick' ? 18_000 : 32_000,
        signal: params.signal,
      });

      return {
        step: {
          waveIndex: params.waveIndex,
          agentId: params.agentId,
          agentNameAr: spec.nameAr,
          agentNameEn: spec.nameEn,
          status: 'completed',
          output: res.text.trim(),
          engineUsed: res.engineUsed,
          modelUsed: res.actualModelId,
          durationMs: Date.now() - started,
          retries,
        },
        newSources,
      };
    } catch (err) {
      retries += 1;
      lastErrMsg = err instanceof Error ? err.message : 'تعذّر تنفيذ خطوة الوكيل حالياً.';
      if (params.signal?.aborted) break;
    }
  }

  return {
    step: {
      waveIndex: params.waveIndex,
      agentId: params.agentId,
      agentNameAr: spec.nameAr,
      agentNameEn: spec.nameEn,
      status: 'failed',
      output: '',
      durationMs: Date.now() - started,
      retries,
      error: lastErrMsg,
    },
    newSources,
  };
}

export async function runSuperAgentExecution(params: {
  userId?: number;
  projectId?: number | null;
  goal: string;
  mode?: SuperAgentModeId;
  requestedAgents?: MultiAgentRoleId[];
  engine?: DaberhaEngineId;
  language?: 'ar' | 'en';
  existingRunId?: number;
  existingSteps?: AgentStepRecord[];
  existingSources?: ResearchSource[];
  signal?: AbortSignal;
  onEvent?: (evt: SuperAgentStreamEvent) => void;
}): Promise<SuperAgentRunResult> {
  const startedTotal = Date.now();
  const modeSpec = getSuperAgentModeSpec(params.mode);
  const language: 'ar' | 'en' = params.language === 'en' ? 'en' : 'ar';
  const goal = params.goal.trim();

  const waves = buildNonDuplicateAgentWaves({
    mode: modeSpec.id,
    requestedAgents: params.requestedAgents,
    goal,
  });

  const mem = await loadRelevantUserMemories({
    userId: params.userId,
    projectId: params.projectId,
    goal,
  });

  const steps: AgentStepRecord[] = params.existingSteps ? [...params.existingSteps] : [];
  const completedAgentSet = new Set(
    steps.filter((s) => s.status === 'completed').map((s) => s.agentId)
  );
  const allSources: ResearchSource[] = params.existingSources ? [...params.existingSources] : [];
  const seenUrls = new Set(allSources.map((s) => s.url));

  // Create or update persistent run record if user is authenticated
  let runId: number | null = params.existingRunId ?? null;
  if (params.userId && !runId) {
    try {
      const [inserted] = await db
        .insert(superAgentRuns)
        .values({
          userId: params.userId,
          projectId: params.projectId ?? null,
          mode: modeSpec.id,
          status: 'running',
          goal,
          language,
          planJson: JSON.stringify({ waves, mode: modeSpec.id }),
          stepsJson: JSON.stringify(steps),
          agentsUsedJson: JSON.stringify(waves.flat()),
          sourcesJson: JSON.stringify(allSources),
        })
        .returning({ id: superAgentRuns.id });
      runId = inserted?.id ?? null;
      params.onEvent?.({ type: 'run_created', runId: runId ?? undefined, status: 'running' });
    } catch {
      // Non-fatal: continue execution even if run logging fails
    }
  }

  params.onEvent?.({
    type: 'plan_ready',
    runId: runId ?? undefined,
    message: `تم بناء خطة من ${waves.length} موجات (${waves.flat().length} وكلاء متخصصين بدون تكرار).`,
  });

  for (let wIdx = 0; wIdx < waves.length; wIdx++) {
    if (params.signal?.aborted) break;

    const waveAgents = waves[wIdx].filter((id) => !completedAgentSet.has(id));
    if (waveAgents.length === 0) continue;

    params.onEvent?.({
      type: 'wave_start',
      runId: runId ?? undefined,
      waveIndex: wIdx,
      message: `بدء الموجة ${wIdx + 1}: ${waveAgents.map((a) => getAgentSpec(a).nameAr).join(' + ')}`,
    });

    const priorOutputsText = steps
      .filter((s) => s.status === 'completed' && s.output)
      .map((s) => `### ${s.agentNameAr} (${s.agentNameEn})\n${s.output.slice(0, 3_500)}`)
      .join('\n\n')
      .slice(0, 14_000);

    for (const agentId of waveAgents) {
      const spec = getAgentSpec(agentId);
      params.onEvent?.({
        type: 'agent_start',
        runId: runId ?? undefined,
        waveIndex: wIdx,
        agentId,
        agentNameAr: spec.nameAr,
      });
    }

    // Execute independent agents in this wave in parallel via Promise.all
    const waveResults = await Promise.all(
      waveAgents.map((agentId) =>
        runSingleAgentStep({
          waveIndex: wIdx,
          agentId,
          goal,
          mode: modeSpec.id,
          language,
          engine: params.engine,
          memoryBlock: mem.block,
          priorOutputsText,
          allowWebResearch: modeSpec.allowWebResearch,
          signal: params.signal,
        })
      )
    );

    for (const r of waveResults) {
      // Replace previous failed attempt of same agent if resuming
      const existingIdx = steps.findIndex((s) => s.agentId === r.step.agentId);
      if (existingIdx >= 0) {
        steps[existingIdx] = r.step;
      } else {
        steps.push(r.step);
      }

      if (r.step.status === 'completed') {
        completedAgentSet.add(r.step.agentId);
        params.onEvent?.({
          type: 'agent_done',
          runId: runId ?? undefined,
          waveIndex: wIdx,
          agentId: r.step.agentId,
          agentNameAr: r.step.agentNameAr,
          step: r.step,
        });
      } else {
        params.onEvent?.({
          type: 'agent_error',
          runId: runId ?? undefined,
          waveIndex: wIdx,
          agentId: r.step.agentId,
          agentNameAr: r.step.agentNameAr,
          step: r.step,
          message: r.step.error,
        });
      }

      for (const src of r.newSources) {
        if (src.url && !seenUrls.has(src.url)) {
          seenUrls.add(src.url);
          allSources.push(src);
        }
      }
    }

    // Save checkpoint after each wave so the run is resumable if interrupted
    if (runId && params.userId) {
      await db
        .update(superAgentRuns)
        .set({
          stepsJson: JSON.stringify(steps),
          sourcesJson: JSON.stringify(allSources),
          totalDurationMs: Date.now() - startedTotal,
          updatedAt: new Date(),
        })
        .where(and(eq(superAgentRuns.id, runId), eq(superAgentRuns.userId, params.userId)))
        .catch(() => {});
    }
  }

  const completedSteps = steps.filter((s) => s.status === 'completed' && s.output);
  const failedSteps = steps.filter((s) => s.status === 'failed');

  // Determine final deliverable: Final Judge output if available, otherwise synthesized multi-agent report
  const judgeStep = completedSteps.find((s) => s.agentId === 'final_judge');
  let finalOutput = '';
  if (judgeStep?.output) {
    finalOutput = judgeStep.output;
  } else if (completedSteps.length === 1) {
    finalOutput = completedSteps[0].output;
  } else if (completedSteps.length > 1) {
    finalOutput = completedSteps
      .map((s) => `## ${s.agentNameAr}\n\n${s.output}`)
      .join('\n\n---\n\n');
  }

  const finalStatus: 'completed' | 'paused' | 'failed' = params.signal?.aborted
    ? 'paused'
    : completedSteps.length === 0
      ? 'failed'
      : 'completed';

  const qualityReview: QualityReviewSummary = {
    passed: finalStatus === 'completed' && failedSteps.length === 0,
    confidenceLabelAr:
      finalStatus !== 'completed'
        ? 'غير مكتمل — قابل للاستكمال'
        : failedSteps.length === 0
          ? 'مكتمل ومُدقَّق'
          : `مكتمل مع تنبيه (${failedSteps.length} خطوة تعذّرت)`,
    checkedAtIso: new Date().toISOString(),
    summaryAr:
      failedSteps.length > 0
        ? `نجحت ${completedSteps.length} مراحل وتعذّرت ${failedSteps.length} مراحل (${failedSteps.map((f) => f.agentNameAr).join('، ')}). يمكنك الضغط على استكمال لإعادة تشغيل المراحل المتعثرة فقط.`
        : `أُنجزت جميع المراحل (${completedSteps.length}) بنجاح دون أخطاء، مع ${allSources.length} مصادر ويب موثقة.`,
    verifiedSourcesCount: allSources.length,
    failedStepsCount: failedSteps.length,
  };

  const totalDurationMs = Date.now() - startedTotal;
  const errorMessage =
    finalStatus === 'failed'
      ? failedSteps[0]?.error || 'تعذّر تنفيذ المهمة عبر جميع المحركات المتاحة حالياً.'
      : null;

  if (runId && params.userId) {
    await db
      .update(superAgentRuns)
      .set({
        status: finalStatus,
        stepsJson: JSON.stringify(steps),
        sourcesJson: JSON.stringify(allSources),
        qualityReviewJson: JSON.stringify(qualityReview),
        finalOutput: finalOutput || null,
        errorMessage,
        totalDurationMs,
        updatedAt: new Date(),
      })
      .where(and(eq(superAgentRuns.id, runId), eq(superAgentRuns.userId, params.userId)))
      .catch(() => {});
  }

  // Optional auto-save non-sensitive summary to Smart Memory (strictly filtered for PII/secrets)
  if (
    params.userId &&
    mem.autoSaveEnabled &&
    finalStatus === 'completed' &&
    finalOutput.length >= 40
  ) {
    const candidateTitle = `ملخص مهمة: ${goal.slice(0, 70)}`;
    const candidateContent = finalOutput.slice(0, 420);
    const sensitiveGoal = detectSensitiveMemoryContent(goal);
    const sensitiveOut = detectSensitiveMemoryContent(candidateContent);
    if (!sensitiveGoal.blocked && !sensitiveOut.blocked) {
      await db
        .insert(userMemories)
        .values({
          userId: params.userId,
          projectId: params.projectId ?? null,
          scope: params.projectId ? 'project' : 'user',
          category: 'summary',
          title: candidateTitle,
          content: candidateContent,
          autoSaved: true,
        })
        .catch(() => {});
    }
  }

  const result: SuperAgentRunResult = {
    runId,
    mode: modeSpec.id,
    status: finalStatus,
    goal,
    language,
    waves,
    steps,
    sources: allSources,
    qualityReview,
    finalOutput,
    memoriesUsedCount: mem.count,
    totalDurationMs,
    errorMessage,
  };

  params.onEvent?.({ type: 'complete', runId: runId ?? undefined, result });
  return result;
}

export async function resumeSuperAgentRun(params: {
  runId: number;
  userId: number;
  signal?: AbortSignal;
  onEvent?: (evt: SuperAgentStreamEvent) => void;
}): Promise<SuperAgentRunResult> {
  const [run] = await db
    .select()
    .from(superAgentRuns)
    .where(and(eq(superAgentRuns.id, params.runId), eq(superAgentRuns.userId, params.userId)))
    .limit(1);

  if (!run) {
    const err = new Error('لم يتم العثور على المهمة المطلوبة في حسابك.') as Error & { statusCode?: number };
    err.statusCode = 404;
    throw err;
  }

  let existingSteps: AgentStepRecord[] = [];
  let existingSources: ResearchSource[] = [];
  let requestedAgents: MultiAgentRoleId[] | undefined;

  try {
    if (run.stepsJson) existingSteps = JSON.parse(run.stepsJson) as AgentStepRecord[];
  } catch {
    existingSteps = [];
  }
  try {
    if (run.sourcesJson) existingSources = JSON.parse(run.sourcesJson) as ResearchSource[];
  } catch {
    existingSources = [];
  }
  try {
    if (run.agentsUsedJson) requestedAgents = JSON.parse(run.agentsUsedJson) as MultiAgentRoleId[];
  } catch {
    requestedAgents = undefined;
  }

  return runSuperAgentExecution({
    userId: params.userId,
    projectId: run.projectId,
    goal: run.goal,
    mode: run.mode as SuperAgentModeId,
    requestedAgents,
    language: run.language === 'en' ? 'en' : 'ar',
    existingRunId: run.id,
    existingSteps,
    existingSources,
    signal: params.signal,
    onEvent: params.onEvent,
  });
}
