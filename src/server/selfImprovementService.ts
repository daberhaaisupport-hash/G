/**
 * DABERHA AI — Privacy-Safe Self-Improvement Analytics & Regression Engine
 *
 * STRICT SECURITY GUARDRAIL:
 * This engine ONLY reads aggregated, non-PII performance telemetry and proposes
 * human-reviewable improvements. It is STRICTLY FORBIDDEN from auto-modifying
 * production source code, database schemas, API keys, billing, or security settings.
 */

import { desc, eq, gte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  persistentTasks,
  platformImprovementSuggestions,
  usageLogs,
} from '../db/schema.ts';
import {
  analyzePlatformPerformanceForImprovements,
  analyzeUserIntent,
  computeNextResumableStep,
  decomposeComplexTaskSteps,
  resolveIntelligentModelRoute,
  reviewAnswerQuality,
  selectRelevantPersonalMemories,
  type AggregatedModelMetric,
  type AggregatedToolMetric,
} from '../utils/personalIntelligenceLogic.ts';
import { logSecurityEvent } from './security.ts';

export interface SelfImprovementSnapshot {
  guardrailNoticeAr: string;
  windowDays: number;
  summary: {
    totalRequests: number;
    errorCount: number;
    errorRatePercent: number;
    avgLatencyMs: number;
    totalTasks: number;
    failedOrPausedTasks: number;
    openSuggestions: number;
  };
  slowModels: AggregatedModelMetric[];
  toolHealth: AggregatedToolMetric[];
  suggestions: Array<{
    id: number;
    fingerprint: string;
    category: string;
    severity: string;
    titleAr: string;
    diagnosisAr: string;
    proposedActionAr: string;
    affectedTarget: string;
    metrics: Record<string, unknown>;
    regressionCheckStatus: string;
    regressionReport: Record<string, unknown> | null;
    status: string;
    reviewedByAdminEmail: string | null;
    adminNote: string | null;
    createdAt: Date;
    updatedAt: Date;
  }>;
}

export async function collectPrivacySafeTelemetry(windowDays = 7): Promise<{
  models: AggregatedModelMetric[];
  tools: AggregatedToolMetric[];
  totalRequests: number;
  errorCount: number;
  avgLatencyMs: number;
  totalTasks: number;
  failedTasksCount: number;
}> {
  const since = new Date(Date.now() - Math.max(1, windowDays) * 24 * 60 * 60 * 1000);

  // Strictly aggregated SQL — ZERO user emails, ZERO user IDs, ZERO prompt text!
  const [modelRows, toolRows, taskRows] = await Promise.all([
    db
      .select({
        modelName: usageLogs.modelName,
        totalRequests: sql<number>`count(*)::int`,
        errorCount: sql<number>`sum(case when ${usageLogs.status} <> 'success' then 1 else 0 end)::int`,
        avgLatencyMs: sql<number>`coalesce(round(avg(${usageLogs.durationMs}))::int, 0)`,
      })
      .from(usageLogs)
      .where(gte(usageLogs.createdAt, since))
      .groupBy(usageLogs.modelName)
      .orderBy(desc(sql`count(*)`))
      .limit(25),
    db
      .select({
        toolSlug: usageLogs.toolSlug,
        totalRequests: sql<number>`count(*)::int`,
        errorCount: sql<number>`sum(case when ${usageLogs.status} <> 'success' then 1 else 0 end)::int`,
        avgLatencyMs: sql<number>`coalesce(round(avg(${usageLogs.durationMs}))::int, 0)`,
      })
      .from(usageLogs)
      .where(gte(usageLogs.createdAt, since))
      .groupBy(usageLogs.toolSlug)
      .orderBy(desc(sql`count(*)`))
      .limit(25),
    db
      .select({
        totalTasks: sql<number>`count(*)::int`,
        failedTasksCount: sql<number>`sum(case when ${persistentTasks.status} in ('failed', 'paused') then 1 else 0 end)::int`,
      })
      .from(persistentTasks)
      .where(gte(persistentTasks.createdAt, since)),
  ]);

  const models: AggregatedModelMetric[] = modelRows.map((r) => ({
    modelName: r.modelName || 'unknown',
    totalRequests: Number(r.totalRequests || 0),
    errorCount: Number(r.errorCount || 0),
    avgLatencyMs: Number(r.avgLatencyMs || 0),
  }));

  const tools: AggregatedToolMetric[] = toolRows.map((r) => ({
    toolSlug: r.toolSlug || 'unknown',
    totalRequests: Number(r.totalRequests || 0),
    errorCount: Number(r.errorCount || 0),
    avgLatencyMs: Number(r.avgLatencyMs || 0),
  }));

  const totalRequests = models.reduce((acc, m) => acc + m.totalRequests, 0);
  const errorCount = models.reduce((acc, m) => acc + m.errorCount, 0);
  const weightedLatency = models.reduce((acc, m) => acc + m.avgLatencyMs * m.totalRequests, 0);
  const avgLatencyMs = totalRequests > 0 ? Math.round(weightedLatency / totalRequests) : 0;

  return {
    models,
    tools,
    totalRequests,
    errorCount,
    avgLatencyMs,
    totalTasks: Number(taskRows[0]?.totalTasks || 0),
    failedTasksCount: Number(taskRows[0]?.failedTasksCount || 0),
  };
}

export async function runSelfImprovementAnalysis(params: {
  admin?: { id: number; email: string };
  ipAddress?: string;
  windowDays?: number;
}): Promise<{ newOrUpdatedCount: number; snapshot: SelfImprovementSnapshot }> {
  const windowDays = params.windowDays ?? 7;
  const telemetry = await collectPrivacySafeTelemetry(windowDays);
  const proposals = analyzePlatformPerformanceForImprovements({
    models: telemetry.models,
    tools: telemetry.tools,
    failedTasksCount: telemetry.failedTasksCount,
    totalTasksCount: telemetry.totalTasks,
  });

  let touched = 0;
  for (const p of proposals) {
    await db
      .insert(platformImprovementSuggestions)
      .values({
        fingerprint: p.fingerprint,
        category: p.category,
        severity: p.severity,
        titleAr: p.titleAr,
        diagnosisAr: p.diagnosisAr,
        proposedActionAr: p.proposedActionAr,
        affectedTarget: p.affectedTarget,
        metricsJson: JSON.stringify(p.metrics),
        status: 'open',
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: platformImprovementSuggestions.fingerprint,
        set: {
          severity: p.severity,
          titleAr: p.titleAr,
          diagnosisAr: p.diagnosisAr,
          proposedActionAr: p.proposedActionAr,
          metricsJson: JSON.stringify(p.metrics),
          updatedAt: new Date(),
        },
      });
    touched += 1;
  }

  if (params.admin) {
    await logSecurityEvent({
      actorUserId: params.admin.id,
      actorEmail: params.admin.email,
      action: 'SELF_IMPROVEMENT_ANALYSIS_RUN',
      targetType: 'platform_improvement',
      targetId: String(touched),
      ipAddress: params.ipAddress,
      severity: 'info',
      details: `تشغيل تحليل الأداء الذاتي المحترم للخصوصية: تم رصد/تحديث ${touched} اقتراح تحسين (بدون أي تعديل تلقائي على الإنتاج).`,
    });
  }

  const snapshot = await getSelfImprovementDashboardSnapshot(windowDays);
  return { newOrUpdatedCount: touched, snapshot };
}

/**
 * Runs deterministic in-process regression assertions verifying core platform invariants
 * (memory isolation, intent accuracy, anti-fabrication quality gate, zero silent paid switch,
 * and task resume non-duplication) BEFORE an admin considers acting on any improvement suggestion.
 */
export async function runRegressionChecksForSuggestion(params: {
  suggestionId: number;
  admin: { id: number; email: string };
  ipAddress?: string;
}): Promise<
  | { ok: true; passed: boolean; checks: Array<{ nameAr: string; passed: boolean; detailAr: string }> }
  | { ok: false; status: number; error: string }
> {
  const [existing] = await db
    .select()
    .from(platformImprovementSuggestions)
    .where(eq(platformImprovementSuggestions.id, params.suggestionId))
    .limit(1);

  if (!existing) {
    return { ok: false, status: 404, error: 'الاقتراح المطلوب غير موجود.' };
  }

  const checks: Array<{ nameAr: string; passed: boolean; detailAr: string }> = [];

  // Check 1: Strict cross-user memory isolation
  const memTest = selectRelevantPersonalMemories({
    userId: 1,
    query: 'مشروع التجارة',
    memoryEnabled: true,
    memories: [
      { id: 1, userId: 1, projectId: null, scope: 'user', category: 'context', title: 'مشروع التجارة', content: 'خطة المتجر', isActive: true },
      { id: 2, userId: 2, projectId: null, scope: 'user', category: 'context', title: 'مشروع التجارة', content: 'بيانات سرية لحساب آخر', isActive: true },
    ],
  });
  checks.push({
    nameAr: 'عزل ذاكرة المستخدمين',
    passed: memTest.length === 1 && memTest[0].userId === 1,
    detailAr: memTest.every((m) => m.userId === 1) ? 'تم منع تسرّب أي سجل من حساب آخر.' : 'فشل فحص العزل.',
  });

  // Check 2: Iraqi / Arabic / English intent parsing
  const iq = analyzeUserIntent({ message: 'هسه اريدك تسويلي جدول مقارنة' });
  const en = analyzeUserIntent({ message: 'Debug this API error step by step' });
  checks.push({
    nameAr: 'فهم النية واللهجة العراقية والعربية والإنجليزية',
    passed: iq.detectedLanguage === 'iraqi' && iq.requestedFormat === 'table' && en.detectedLanguage === 'en',
    detailAr: `عراقي=${iq.detectedLanguage}/${iq.requestedFormat} · إنجليزي=${en.detectedLanguage}/${en.primaryGoal}`,
  });

  // Check 3: Zero silent paid switch enforcement
  const routeCheck = resolveIntelligentModelRoute({
    userTier: 'free',
    strictFreeMode: true,
    requestedMode: 'ultra',
    requestedEngine: 'daberha-ultra',
    intent: iq,
    candidates: [
      {
        modelId: 'paid-only',
        provider: 'nvidia',
        engineBucket: 'daberha-ultra',
        verifiedFree: false,
        available: true,
        qualityScore: 99,
        speedScore: 90,
      },
    ],
  });
  checks.push({
    nameAr: 'منع الانتقال الصامت لنموذج مدفوع',
    passed: !routeCheck.allowed && routeCheck.silentPaidSwitchBlocked,
    detailAr: 'الوضع المجاني يحجب أي تحويل صامت إلى النماذج المدفوعة.',
  });

  // Check 4: Anti-fabrication quality gate
  const qCheck = reviewAnswerQuality({
    userMessage: 'تحقق من ملفاتي',
    answer: 'قمت بتحليل ملفك المرفق وشغلت الاختبارات بنجاح.',
    intent: iq,
    hadAttachment: false,
    hadToolExecution: false,
  });
  checks.push({
    nameAr: 'محرك الجودة ومنع اختلاق النتائج',
    passed: !qCheck.passed && qCheck.needsRepair,
    detailAr: `تم رصد ${qCheck.issues.length} ملاحظات جودة بنجاح.`,
  });

  // Check 5: Task continuity non-duplication & sensitive approval gate
  const dec = decomposeComplexTaskSteps({ goal: 'حذف البيانات القديمة وتحديث قاعدة البيانات' });
  dec.steps[0].status = 'completed';
  dec.steps[0].verified = true;
  const next = computeNextResumableStep(dec.steps);
  checks.push({
    nameAr: 'استمرارية المهام وبوابة الموافقة الحساسة',
    passed: dec.requiresApproval && next.nextStepIndex === 1 && next.completedCount === 1,
    detailAr: 'الاستكمال يبدأ من الخطوة التالية فقط دون تكرار المنجز.',
  });

  const allPassed = checks.every((c) => c.passed);

  await db
    .update(platformImprovementSuggestions)
    .set({
      regressionCheckStatus: allPassed ? 'passed' : 'failed',
      regressionReportJson: JSON.stringify({
        checkedAtIso: new Date().toISOString(),
        passedCount: checks.filter((c) => c.passed).length,
        totalCount: checks.length,
        checks,
        autoApplied: false,
      }),
      updatedAt: new Date(),
    })
    .where(eq(platformImprovementSuggestions.id, params.suggestionId));

  await logSecurityEvent({
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: 'SELF_IMPROVEMENT_REGRESSION_RUN',
    targetType: 'platform_improvement',
    targetId: String(params.suggestionId),
    ipAddress: params.ipAddress,
    severity: 'info',
    details: `تشغيل اختبارات الانحدار للاقتراح #${params.suggestionId}: ${allPassed ? 'نجحت جميع الاختبارات (5/5)' : 'فشل أحد الفحوصات'}.`,
  });

  return { ok: true, passed: allPassed, checks };
}

export async function reviewImprovementSuggestionByAdmin(params: {
  suggestionId: number;
  status: 'open' | 'approved_for_manual_action' | 'dismissed' | 'resolved';
  adminNote?: string;
  admin: { id: number; email: string };
  ipAddress?: string;
}) {
  const [updated] = await db
    .update(platformImprovementSuggestions)
    .set({
      status: params.status,
      adminNote: params.adminNote?.trim() || null,
      reviewedByAdminId: params.admin.id,
      reviewedByAdminEmail: params.admin.email,
      updatedAt: new Date(),
    })
    .where(eq(platformImprovementSuggestions.id, params.suggestionId))
    .returning();

  if (!updated) return null;

  await logSecurityEvent({
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: 'SELF_IMPROVEMENT_SUGGESTION_REVIEWED',
    targetType: 'platform_improvement',
    targetId: String(params.suggestionId),
    ipAddress: params.ipAddress,
    severity: 'security',
    details: `تحديث حالة اقتراح التحسين #${params.suggestionId} إلى ${params.status} (مراجعة بشرية فقط — دون تعديل تلقائي على الإنتاج).`,
  });

  return updated;
}

export async function getSelfImprovementDashboardSnapshot(
  windowDays = 7
): Promise<SelfImprovementSnapshot> {
  const [telemetry, rows] = await Promise.all([
    collectPrivacySafeTelemetry(windowDays),
    db
      .select()
      .from(platformImprovementSuggestions)
      .orderBy(desc(platformImprovementSuggestions.updatedAt))
      .limit(50),
  ]);

  const errorRatePercent =
    telemetry.totalRequests > 0
      ? Math.round((telemetry.errorCount / telemetry.totalRequests) * 100)
      : 0;

  return {
    guardrailNoticeAr:
      'ضمان أمني إلزامي: يعمل محرك التطوير الذاتي في وضع التحليل واقتراح التحسينات واختبارات الانحدار فقط. يُمنع عليه تماماً تعديل كود الإنتاج أو قاعدة البيانات أو مفاتيح API أو إعدادات الدفع والأمان تلقائياً.',
    windowDays,
    summary: {
      totalRequests: telemetry.totalRequests,
      errorCount: telemetry.errorCount,
      errorRatePercent,
      avgLatencyMs: telemetry.avgLatencyMs,
      totalTasks: telemetry.totalTasks,
      failedOrPausedTasks: telemetry.failedTasksCount,
      openSuggestions: rows.filter((r) => r.status === 'open').length,
    },
    slowModels: [...telemetry.models].sort((a, b) => b.avgLatencyMs - a.avgLatencyMs).slice(0, 10),
    toolHealth: [...telemetry.tools].sort((a, b) => b.errorCount - a.errorCount).slice(0, 10),
    suggestions: rows.map((r) => ({
      id: r.id,
      fingerprint: r.fingerprint,
      category: r.category,
      severity: r.severity,
      titleAr: r.titleAr,
      diagnosisAr: r.diagnosisAr,
      proposedActionAr: r.proposedActionAr,
      affectedTarget: r.affectedTarget,
      metrics: (() => {
        try {
          return JSON.parse(r.metricsJson || '{}');
        } catch {
          return {};
        }
      })(),
      regressionCheckStatus: r.regressionCheckStatus,
      regressionReport: (() => {
        try {
          return r.regressionReportJson ? JSON.parse(r.regressionReportJson) : null;
        } catch {
          return null;
        }
      })(),
      status: r.status,
      reviewedByAdminEmail: r.reviewedByAdminEmail,
      adminNote: r.adminNote,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    })),
  };
}
