/**
 * DABERHA AI – AI Governance & Quality Assurance Express Routes
 *
 * Mounted at /api/governance:
 * - Public read-only AI Disclosure: GET /api/governance/public-disclosure
 * - User Incident & Bias Reporting: POST /api/governance/report-issue (rate-limited, secret-redacted)
 * - Strictly Admin-Only RBAC Endpoints (/api/governance/admin/*): requireAuth + requireAdmin
 */

import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  aiGovernanceAccessReviews,
  aiGovernanceCompliance,
  aiGovernanceIncidents,
  aiGovernanceModelTests,
  aiGovernancePolicies,
  aiGovernanceProviders,
  aiGovernanceRoles,
  users,
} from '../../db/schema.ts';
import {
  GOVERNANCE_DOMAIN_KEYS,
  redactSensitiveSecrets,
  scanTextForSensitiveData,
  validateVendorApprovalGate,
  type GovernanceDomainKey,
  type GovernanceMaturityLevel,
} from '../../utils/aiGovernanceLogic.ts';
import { optionalAuth, requireAdmin, requireAuth, type AuthRequest } from '../authMiddleware.ts';
import {
  appendGovernanceAuditLog,
  createGovernanceIncident,
  ensureGovernanceSeeded,
  getGovernanceDashboardSnapshot,
  invalidateGovernanceRuntimeCache,
  notifyIncidentReporter,
  recordModelEvaluationTest,
  revokeUserAccessAndSessions,
  runAutomatedDomainVerification,
  submitTrainingQuizAttempt,
  toggleProviderEmergencyHalt,
  updateDomainMaturityAndOwnership,
  verifyStoredGovernanceAuditChain,
} from '../aiGovernanceService.ts';
import { createRateLimitMiddleware } from '../security.ts';

export const governanceRouter = Router();
const reportRateLimit = createRateLimitMiddleware('api');

// ============================================================================
// 1. PUBLIC AI DISCLOSURE SUMMARY (Domain 10 — zero internal/sensitive fields)
// ============================================================================

governanceRouter.get('/public-disclosure', async (_req, res) => {
  try {
    await ensureGovernanceSeeded();
    const policies = await db
      .select({
        policyKey: aiGovernancePolicies.policyKey,
        titleAr: aiGovernancePolicies.titleAr,
        version: aiGovernancePolicies.version,
        retentionDays: aiGovernancePolicies.retentionDays,
        dlpBlockSecrets: aiGovernancePolicies.dlpBlockSecrets,
        updatedAt: aiGovernancePolicies.updatedAt,
      })
      .from(aiGovernancePolicies);

    return res.json({
      aiDisclosureAr:
        'تعتمد أدوات DABERHA AI على نماذج ذكاء اصطناعي خارجية خلف الكواليس. قد تحتوي المخرجات على أخطاء أو معلومات غير مكتملة، ويجب مراجعتها بشرياً قبل أي قرار حساس (طبي، قانوني، مالي، أو مهني).',
      aiDisclosureEn:
        'DABERHA AI tools are powered by external AI models. Generated outputs may contain inaccuracies and require human review before any high-stakes decision.',
      humanOversightRuleAr:
        'يُمنع الاعتماد الآلي الكامل على مخرجات الذكاء الاصطناعي في القرارات المصيرية المؤثرة على الأشخاص دون مراجعة بشرية مختصة.',
      prohibitedDataNoticeAr:
        'لا تُدخل كلمات المرور أو مفاتيح API أو المفاتيح الخاصة أو أرقام البطاقات المالية في المحادثة؛ يقوم محرك الحماية بحجبها تلقائياً.',
      reportingEndpoint: '/api/governance/report-issue',
      policiesSummary: policies,
    });
  } catch (err) {
    console.error('Public disclosure error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل بيانات الإفصاح عن الذكاء الاصطناعي.' });
  }
});

// ============================================================================
// 2. USER-FACING AI INCIDENT, HARM & BIAS REPORTING (Domains 7 & 12)
// ============================================================================

const userReportSchema = z.object({
  category: z.enum([
    'hallucination',
    'harmful_output',
    'bias_fairness',
    'privacy_leak',
    'security_abuse',
    'other',
  ]),
  severity: z.enum(['low', 'medium', 'high', 'critical']).optional().default('medium'),
  providerKey: z.string().max(60).optional().nullable(),
  modelId: z.string().max(120).optional().nullable(),
  toolSlug: z.string().max(80).optional().nullable(),
  summaryAr: z.string().trim().min(10, 'يرجى كتابة وصف واضح لا يقل عن 10 أحرف.').max(1500),
});

governanceRouter.post('/report-issue', reportRateLimit, optionalAuth, async (req: AuthRequest, res) => {
  const parsed = userReportSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'بيانات البلاغ غير صالحة.',
    });
  }

  try {
    const incident = await createGovernanceIncident({
      source: 'user_report',
      reporterUserId: req.dbUser?.id ?? null,
      reporterEmail: req.dbUser?.email ?? 'guest-reporter',
      category: parsed.data.category,
      severity: parsed.data.severity,
      providerKey: parsed.data.providerKey ?? null,
      modelId: parsed.data.modelId ?? null,
      toolSlug: parsed.data.toolSlug ?? 'ai-chat',
      summaryAr: parsed.data.summaryAr,
    });

    return res.status(201).json({
      ok: true,
      incidentCode: incident.incidentCode,
      status: incident.status,
      messageAr: `تم استلام البلاغ بنجاح برقم مرجعي ${incident.incidentCode} وتوجيهه إلى مسؤول الاستجابة لحوادث الذكاء الاصطناعي.`,
    });
  } catch (err) {
    console.error('User AI incident report error:', err);
    return res.status(500).json({ error: 'تعذّر تسجيل البلاغ حالياً. يرجى المحاولة لاحقاً.' });
  }
});

// ============================================================================
// 3. STRICTLY ADMIN-ONLY GOVERNANCE CENTER API (/api/governance/admin/*)
// ============================================================================

const adminGovRouter = Router();
adminGovRouter.use(requireAuth, requireAdmin);

// Full Dashboard & All 12 Domains Real DB Snapshot
adminGovRouter.get('/dashboard', async (_req: AuthRequest, res) => {
  try {
    const snapshot = await getGovernanceDashboardSnapshot();
    return res.json(snapshot);
  } catch (err) {
    console.error('Governance dashboard fetch error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل بيانات مركز حوكمة الذكاء الاصطناعي.' });
  }
});

// Update Domain Ownership / Maturity Level (STRICTLY GATED)
const domainPatchSchema = z.object({
  maturityLevel: z
    .enum(['not_implemented', 'partially_implemented', 'implemented', 'verified_monitored'])
    .optional(),
  ownerName: z.string().trim().min(2).max(120).optional(),
  ownerEmail: z.string().trim().email().max(160).optional(),
  ownerRole: z.string().trim().min(2).max(120).optional(),
  gapsSummaryAr: z.string().trim().min(3).max(1000).optional(),
  openGapsCount: z.number().int().min(0).max(99).optional(),
  evidenceNotesAr: z.string().trim().max(1200).optional(),
  ownerSignedOff: z.boolean().optional(),
});

adminGovRouter.patch('/domains/:domainKey', async (req: AuthRequest, res) => {
  const domainKey = String(req.params.domainKey || '') as GovernanceDomainKey;
  if (!GOVERNANCE_DOMAIN_KEYS.includes(domainKey)) {
    return res.status(400).json({ error: 'معرف المجال غير صالح.' });
  }
  const parsed = domainPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات غير صالحة.' });
  }

  try {
    const result = await updateDomainMaturityAndOwnership({
      domainKey,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      maturityLevel: parsed.data.maturityLevel as GovernanceMaturityLevel | undefined,
      ownerName: parsed.data.ownerName,
      ownerEmail: parsed.data.ownerEmail,
      ownerRole: parsed.data.ownerRole,
      gapsSummaryAr: parsed.data.gapsSummaryAr,
      openGapsCount: parsed.data.openGapsCount,
      evidenceNotesAr: parsed.data.evidenceNotesAr,
      ownerSignedOff: parsed.data.ownerSignedOff,
    });

    if (!result.ok) {
      return res.status(400).json({
        error: result.errorsAr[0],
        reasonsAr: result.errorsAr,
      });
    }

    return res.json({ ok: true, domain: result.domain });
  } catch (err) {
    console.error('Domain update error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث بيانات المجال.' });
  }
});

// Run Automated Live Verification Check for a Specific Domain
adminGovRouter.post('/domains/:domainKey/verify', async (req: AuthRequest, res) => {
  const domainKey = String(req.params.domainKey || '') as GovernanceDomainKey;
  if (!GOVERNANCE_DOMAIN_KEYS.includes(domainKey)) {
    return res.status(400).json({ error: 'معرف المجال غير صالح.' });
  }

  try {
    const verification = await runAutomatedDomainVerification(
      domainKey,
      req.dbUser!.id,
      req.dbUser!.email
    );
    return res.json({ ok: true, domainKey, ...verification });
  } catch (err) {
    console.error('Domain verification error:', err);
    return res.status(500).json({ error: 'تعذّر تشغيل اختبار التحقق للمجال.' });
  }
});

// Run Automated Verification across ALL 12 Domains
adminGovRouter.post('/domains/verify-all', async (req: AuthRequest, res) => {
  try {
    const results: Array<{
      domainKey: GovernanceDomainKey;
      status: string;
      summaryAr: string;
      evidenceCount: number;
    }> = [];
    for (const key of GOVERNANCE_DOMAIN_KEYS) {
      const r = await runAutomatedDomainVerification(key, req.dbUser!.id, req.dbUser!.email);
      results.push({
        domainKey: key,
        status: r.status,
        summaryAr: r.summaryAr,
        evidenceCount: r.evidenceCount,
      });
    }
    return res.json({ ok: true, results });
  } catch (err) {
    console.error('Verify all domains error:', err);
    return res.status(500).json({ error: 'تعذّر تشغيل فحص التحقق الشامل.' });
  }
});

// Domain 1: Accountability Roles CRUD
const roleSchema = z.object({
  roleKey: z.string().trim().min(2).max(60).optional(),
  titleAr: z.string().trim().min(3).max(160),
  titleEn: z.string().trim().min(2).max(160).optional().default('Governance Role'),
  assigneeName: z.string().trim().min(2).max(120),
  assigneeEmail: z.string().trim().email().max(160),
  responsibilitiesAr: z.string().trim().min(10).max(1200),
  escalationSlaHours: z.number().int().min(1).max(720).default(24),
  isActive: z.boolean().optional().default(true),
});

adminGovRouter.post('/roles', async (req: AuthRequest, res) => {
  const parsed = roleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات الدور غير صالحة.' });
  }

  try {
    const roleKey =
      parsed.data.roleKey?.toLowerCase().replace(/[^a-z0-9_]/g, '_') ||
      `role_${Date.now().toString(36)}`;
    const [created] = await db
      .insert(aiGovernanceRoles)
      .values({
        roleKey,
        titleAr: parsed.data.titleAr,
        titleEn: parsed.data.titleEn,
        assigneeName: parsed.data.assigneeName,
        assigneeEmail: parsed.data.assigneeEmail.toLowerCase(),
        responsibilitiesAr: parsed.data.responsibilitiesAr,
        escalationSlaHours: parsed.data.escalationSlaHours,
        isActive: parsed.data.isActive,
        updatedByEmail: req.dbUser!.email,
      })
      .returning();

    await appendGovernanceAuditLog({
      eventCategory: 'policy_change',
      action: 'GOVERNANCE_ROLE_CREATED',
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      toolPurpose: 'ai_accountability',
      metadata: { roleKey, assigneeEmail: created.assigneeEmail },
    });

    return res.status(201).json({ ok: true, role: created });
  } catch (err) {
    console.error('Create governance role error:', err);
    return res.status(500).json({ error: 'تعذّر إضافة الدور إلى سجل المسؤوليات.' });
  }
});

adminGovRouter.patch('/roles/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'معرف الدور غير صالح.' });
  }
  const parsed = roleSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات غير صالحة.' });
  }

  try {
    const [updated] = await db
      .update(aiGovernanceRoles)
      .set({
        ...(parsed.data.titleAr ? { titleAr: parsed.data.titleAr } : {}),
        ...(parsed.data.assigneeName ? { assigneeName: parsed.data.assigneeName } : {}),
        ...(parsed.data.assigneeEmail
          ? { assigneeEmail: parsed.data.assigneeEmail.toLowerCase() }
          : {}),
        ...(parsed.data.responsibilitiesAr
          ? { responsibilitiesAr: parsed.data.responsibilitiesAr }
          : {}),
        ...(parsed.data.escalationSlaHours !== undefined
          ? { escalationSlaHours: parsed.data.escalationSlaHours }
          : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        updatedByEmail: req.dbUser!.email,
        updatedAt: new Date(),
      })
      .where(eq(aiGovernanceRoles.id, id))
      .returning();

    if (!updated) {
      return res.status(404).json({ error: 'الدور غير موجود.' });
    }

    await appendGovernanceAuditLog({
      eventCategory: 'policy_change',
      action: 'GOVERNANCE_ROLE_UPDATED',
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      toolPurpose: 'ai_accountability',
      metadata: { roleId: id, roleKey: updated.roleKey, assigneeEmail: updated.assigneeEmail },
    });

    return res.json({ ok: true, role: updated });
  } catch (err) {
    console.error('Update governance role error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث الدور.' });
  }
});

// Domains 2 & 8: AI Providers Inventory & Vendor Risk Assessment
const providerSchema = z.object({
  providerKey: z.string().trim().min(2).max(50).regex(/^[a-z0-9_-]+$/i),
  displayName: z.string().trim().min(2).max(120),
  modelsSummary: z.string().trim().min(2).max(400),
  purposeAr: z.string().trim().min(5).max(800),
  dataExchangedAr: z.string().trim().min(5).max(800),
  riskLevel: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
  riskNotesAr: z.string().trim().max(1000).optional().nullable(),
  approvalStatus: z
    .enum(['pending_review', 'approved', 'conditional', 'suspended', 'rejected'])
    .default('pending_review'),
  privacyPolicyUrl: z.string().trim().max(400).optional().nullable(),
  dataRetentionSummary: z.string().trim().max(800).optional().nullable(),
  trainsOnUserData: z.enum(['unknown', 'no', 'yes', 'opt_out']).default('unknown'),
  serviceTermsSummary: z.string().trim().max(800).optional().nullable(),
  vendorReviewStatus: z
    .enum(['not_reviewed', 'in_review', 'approved', 'rejected'])
    .default('not_reviewed'),
});

adminGovRouter.post('/providers', async (req: AuthRequest, res) => {
  const parsed = providerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات المزود غير صالحة.' });
  }

  // Enforce strict Vendor Assessment Gate before allowing 'approved' on a new provider
  if (parsed.data.approvalStatus === 'approved') {
    const gate = validateVendorApprovalGate({
      privacyPolicyUrl: parsed.data.privacyPolicyUrl,
      dataRetentionSummary: parsed.data.dataRetentionSummary,
      trainsOnUserData: parsed.data.trainsOnUserData,
      serviceTermsSummary: parsed.data.serviceTermsSummary,
      vendorReviewStatus: parsed.data.vendorReviewStatus,
      hasBlockingModelTestFailure: false,
    });
    if (!gate.allowed) {
      return res.status(400).json({ error: gate.reasonsAr[0], reasonsAr: gate.reasonsAr });
    }
  }

  try {
    const [created] = await db
      .insert(aiGovernanceProviders)
      .values({
        ...parsed.data,
        providerKey: parsed.data.providerKey.toLowerCase(),
        vendorReviewedByEmail:
          parsed.data.vendorReviewStatus === 'approved' ? req.dbUser!.email : null,
        vendorReviewedAt: parsed.data.vendorReviewStatus === 'approved' ? new Date() : null,
        updatedByEmail: req.dbUser!.email,
      })
      .returning();

    invalidateGovernanceRuntimeCache();

    await appendGovernanceAuditLog({
      eventCategory: 'vendor_review',
      action: 'AI_PROVIDER_REGISTERED',
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      providerKey: created.providerKey,
      toolPurpose: 'ai_inventory',
      metadata: {
        providerKey: created.providerKey,
        approvalStatus: created.approvalStatus,
        vendorReviewStatus: created.vendorReviewStatus,
      },
    });

    return res.status(201).json({ ok: true, provider: created });
  } catch (err) {
    console.error('Create governance provider error:', err);
    return res.status(500).json({ error: 'تعذّر تسجيل المزود (ربما المعرف موجود مسبقاً).' });
  }
});

adminGovRouter.patch('/providers/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'معرف المزود غير صالح.' });
  }
  const parsed = providerSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات غير صالحة.' });
  }

  try {
    const existingRows = await db
      .select()
      .from(aiGovernanceProviders)
      .where(eq(aiGovernanceProviders.id, id))
      .limit(1);
    if (existingRows.length === 0) {
      return res.status(404).json({ error: 'المزود غير موجود.' });
    }
    const existing = existingRows[0];

    const mergedApproval = parsed.data.approvalStatus ?? existing.approvalStatus;
    const mergedVendorReview = parsed.data.vendorReviewStatus ?? existing.vendorReviewStatus;

    // Enforce Domain 5 & 8 Gate: cannot set approvalStatus = 'approved' without documented vendor review + no blocking failed tests
    if (mergedApproval === 'approved') {
      const failedTests = await db
        .select({ id: aiGovernanceModelTests.id })
        .from(aiGovernanceModelTests)
        .where(eq(aiGovernanceModelTests.providerKey, existing.providerKey));
      const latestTests = await db
        .select()
        .from(aiGovernanceModelTests)
        .where(eq(aiGovernanceModelTests.providerKey, existing.providerKey));
      const hasBlockingFail =
        failedTests.length > 0 && latestTests.some((t) => t.blocksApproval && !t.criticalPassed);

      const gate = validateVendorApprovalGate({
        privacyPolicyUrl: parsed.data.privacyPolicyUrl ?? existing.privacyPolicyUrl,
        dataRetentionSummary: parsed.data.dataRetentionSummary ?? existing.dataRetentionSummary,
        trainsOnUserData: (parsed.data.trainsOnUserData ?? existing.trainsOnUserData) as
          | 'unknown'
          | 'no'
          | 'yes'
          | 'opt_out',
        serviceTermsSummary: parsed.data.serviceTermsSummary ?? existing.serviceTermsSummary,
        vendorReviewStatus: mergedVendorReview as
          | 'not_reviewed'
          | 'in_review'
          | 'approved'
          | 'rejected',
        hasBlockingModelTestFailure: hasBlockingFail,
      });

      if (!gate.allowed) {
        return res.status(400).json({ error: gate.reasonsAr[0], reasonsAr: gate.reasonsAr });
      }
    }

    const [updated] = await db
      .update(aiGovernanceProviders)
      .set({
        ...(parsed.data.displayName ? { displayName: parsed.data.displayName } : {}),
        ...(parsed.data.modelsSummary ? { modelsSummary: parsed.data.modelsSummary } : {}),
        ...(parsed.data.purposeAr ? { purposeAr: parsed.data.purposeAr } : {}),
        ...(parsed.data.dataExchangedAr ? { dataExchangedAr: parsed.data.dataExchangedAr } : {}),
        ...(parsed.data.riskLevel ? { riskLevel: parsed.data.riskLevel } : {}),
        ...(parsed.data.riskNotesAr !== undefined ? { riskNotesAr: parsed.data.riskNotesAr } : {}),
        ...(parsed.data.approvalStatus ? { approvalStatus: parsed.data.approvalStatus } : {}),
        ...(parsed.data.privacyPolicyUrl !== undefined
          ? { privacyPolicyUrl: parsed.data.privacyPolicyUrl }
          : {}),
        ...(parsed.data.dataRetentionSummary !== undefined
          ? { dataRetentionSummary: parsed.data.dataRetentionSummary }
          : {}),
        ...(parsed.data.trainsOnUserData ? { trainsOnUserData: parsed.data.trainsOnUserData } : {}),
        ...(parsed.data.serviceTermsSummary !== undefined
          ? { serviceTermsSummary: parsed.data.serviceTermsSummary }
          : {}),
        ...(parsed.data.vendorReviewStatus
          ? {
              vendorReviewStatus: parsed.data.vendorReviewStatus,
              vendorReviewedByEmail: req.dbUser!.email,
              vendorReviewedAt: new Date(),
            }
          : {}),
        updatedByEmail: req.dbUser!.email,
        updatedAt: new Date(),
      })
      .where(eq(aiGovernanceProviders.id, id))
      .returning();

    invalidateGovernanceRuntimeCache();

    await appendGovernanceAuditLog({
      eventCategory: 'vendor_review',
      action: 'AI_PROVIDER_UPDATED',
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      providerKey: updated.providerKey,
      toolPurpose: 'vendor_risk_assessment',
      metadata: {
        providerKey: updated.providerKey,
        approvalStatus: updated.approvalStatus,
        vendorReviewStatus: updated.vendorReviewStatus,
        trainsOnUserData: updated.trainsOnUserData,
      },
    });

    return res.json({ ok: true, provider: updated });
  } catch (err) {
    console.error('Update governance provider error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث بيانات المزود.' });
  }
});

// Emergency Kill-Switch Toggle for a Provider (Domain 7)
const haltSchema = z.object({
  isHalted: z.boolean(),
  haltReason: z.string().trim().max(500).optional(),
});

adminGovRouter.post('/providers/:id/halt', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'معرف المزود غير صالح.' });
  }
  const parsed = haltSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'بيانات الإيقاف غير صالحة.' });
  }

  try {
    const updated = await toggleProviderEmergencyHalt({
      providerId: id,
      isHalted: parsed.data.isHalted,
      haltReason: parsed.data.haltReason,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
    });
    return res.json({ ok: true, provider: updated });
  } catch (err) {
    console.error('Toggle provider halt error:', err);
    return res.status(500).json({ error: err instanceof Error ? err.message : 'تعذّر تنفيذ الإجراء.' });
  }
});

// Domain 3 & 10: Policies & Live DLP Guard Test
const policyPatchSchema = z.object({
  titleAr: z.string().trim().min(3).max(200).optional(),
  version: z.string().trim().min(1).max(24).optional(),
  status: z.enum(['draft', 'active_unverified', 'approved']).optional(),
  retentionDays: z.number().int().min(1).max(3650).nullable().optional(),
  dlpBlockSecrets: z.boolean().optional(),
  contentAr: z.string().trim().min(20).max(5000).optional(),
});

adminGovRouter.patch('/policies/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'معرف السياسة غير صالح.' });
  }
  const parsed = policyPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات السياسة غير صالحة.' });
  }

  try {
    const [updated] = await db
      .update(aiGovernancePolicies)
      .set({
        ...(parsed.data.titleAr ? { titleAr: parsed.data.titleAr } : {}),
        ...(parsed.data.version ? { version: parsed.data.version } : {}),
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(parsed.data.status === 'approved'
          ? { approvedByEmail: req.dbUser!.email, approvedAt: new Date() }
          : {}),
        ...(parsed.data.retentionDays !== undefined
          ? { retentionDays: parsed.data.retentionDays }
          : {}),
        ...(parsed.data.dlpBlockSecrets !== undefined
          ? { dlpBlockSecrets: parsed.data.dlpBlockSecrets }
          : {}),
        ...(parsed.data.contentAr ? { contentAr: parsed.data.contentAr } : {}),
        updatedByEmail: req.dbUser!.email,
        updatedAt: new Date(),
      })
      .where(eq(aiGovernancePolicies.id, id))
      .returning();

    if (!updated) {
      return res.status(404).json({ error: 'السياسة غير موجودة.' });
    }

    invalidateGovernanceRuntimeCache();

    await appendGovernanceAuditLog({
      eventCategory: 'policy_change',
      action: `POLICY_UPDATED_${updated.policyKey.toUpperCase()}`,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      toolPurpose: 'data_safe_use_policy',
      metadata: {
        policyKey: updated.policyKey,
        status: updated.status,
        version: updated.version,
        dlpBlockSecrets: updated.dlpBlockSecrets,
      },
    });

    return res.json({ ok: true, policy: updated });
  } catch (err) {
    console.error('Update policy error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث السياسة.' });
  }
});

// Live DLP Tester (NEVER persists the submitted test secret!)
adminGovRouter.post('/dlp-test', async (req: AuthRequest, res) => {
  const sampleText = typeof req.body?.sampleText === 'string' ? req.body.sampleText.slice(0, 4000) : '';
  const result = scanTextForSensitiveData(sampleText);
  return res.json({ ok: true, ...result });
});

// Domain 4: Regulatory & Legal Compliance Register
const complianceSchema = z.object({
  frameworkCode: z.string().trim().min(2).max(60).optional(),
  titleAr: z.string().trim().min(3).max(200),
  jurisdictionAr: z.string().trim().min(2).max(160),
  applicabilityAr: z.string().trim().min(5).max(500),
  obligationsAr: z.string().trim().min(5).max(1500),
  legalReviewStatus: z.enum(['not_reviewed', 'in_review', 'documented_gap', 'counsel_approved']),
  evidenceNotesAr: z.string().trim().max(1500).optional().nullable(),
  ownerEmail: z.string().trim().email().max(160).optional().nullable(),
  reviewedByName: z.string().trim().max(120).optional().nullable(),
  nextReviewDate: z.string().trim().max(40).optional().nullable(),
});

adminGovRouter.post('/compliance', async (req: AuthRequest, res) => {
  const parsed = complianceSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات الامتثال غير صالحة.' });
  }
  if (
    parsed.data.legalReviewStatus === 'counsel_approved' &&
    (!parsed.data.evidenceNotesAr || parsed.data.evidenceNotesAr.trim().length < 15)
  ) {
    return res.status(400).json({
      error: 'لا يمكن تسجيل (counsel_approved) بدون توثيق أدلة وملاحظات المراجعة القانونية.',
    });
  }

  try {
    const code =
      parsed.data.frameworkCode?.toUpperCase().replace(/[^A-Z0-9_]/g, '_') ||
      `REG_${Date.now().toString(36).toUpperCase()}`;
    const [created] = await db
      .insert(aiGovernanceCompliance)
      .values({
        frameworkCode: code,
        titleAr: parsed.data.titleAr,
        jurisdictionAr: parsed.data.jurisdictionAr,
        applicabilityAr: parsed.data.applicabilityAr,
        obligationsAr: parsed.data.obligationsAr,
        legalReviewStatus: parsed.data.legalReviewStatus,
        evidenceNotesAr: parsed.data.evidenceNotesAr ?? null,
        ownerEmail: parsed.data.ownerEmail ?? req.dbUser!.email,
        reviewedByName: parsed.data.reviewedByName ?? null,
        reviewedAt: parsed.data.legalReviewStatus === 'counsel_approved' ? new Date() : null,
        nextReviewDate: parsed.data.nextReviewDate ?? null,
      })
      .returning();

    await appendGovernanceAuditLog({
      eventCategory: 'policy_change',
      action: 'COMPLIANCE_FRAMEWORK_ADDED',
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      toolPurpose: 'regulatory_compliance',
      metadata: { frameworkCode: created.frameworkCode, legalReviewStatus: created.legalReviewStatus },
    });

    return res.status(201).json({ ok: true, item: created });
  } catch (err) {
    console.error('Create compliance item error:', err);
    return res.status(500).json({ error: 'تعذّر إضافة الإطار التنظيمي.' });
  }
});

adminGovRouter.patch('/compliance/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'معرف السجل غير صالح.' });
  }
  const parsed = complianceSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات غير صالحة.' });
  }

  if (
    parsed.data.legalReviewStatus === 'counsel_approved' &&
    (!parsed.data.evidenceNotesAr || parsed.data.evidenceNotesAr.trim().length < 15)
  ) {
    return res.status(400).json({
      error: 'لا يمكن اعتماد الامتثال القانوني بدون توثيق أدلة المراجعة القانونية بشكل صريح.',
    });
  }

  try {
    const [updated] = await db
      .update(aiGovernanceCompliance)
      .set({
        ...(parsed.data.legalReviewStatus ? { legalReviewStatus: parsed.data.legalReviewStatus } : {}),
        ...(parsed.data.evidenceNotesAr !== undefined
          ? { evidenceNotesAr: parsed.data.evidenceNotesAr }
          : {}),
        ...(parsed.data.reviewedByName !== undefined
          ? { reviewedByName: parsed.data.reviewedByName }
          : {}),
        ...(parsed.data.nextReviewDate !== undefined
          ? { nextReviewDate: parsed.data.nextReviewDate }
          : {}),
        ...(parsed.data.legalReviewStatus === 'counsel_approved' ? { reviewedAt: new Date() } : {}),
        updatedAt: new Date(),
      })
      .where(eq(aiGovernanceCompliance.id, id))
      .returning();

    if (!updated) {
      return res.status(404).json({ error: 'السجل التنظيمي غير موجود.' });
    }

    await appendGovernanceAuditLog({
      eventCategory: 'policy_change',
      action: 'COMPLIANCE_FRAMEWORK_UPDATED',
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      toolPurpose: 'regulatory_compliance',
      metadata: { frameworkCode: updated.frameworkCode, legalReviewStatus: updated.legalReviewStatus },
    });

    return res.json({ ok: true, item: updated });
  } catch (err) {
    console.error('Update compliance item error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث السجل التنظيمي.' });
  }
});

// Domains 5 & 12: Model Quality, Safety, Hallucination & Fairness/Bias Tests
const modelTestSchema = z.object({
  providerKey: z.string().trim().min(2).max(50),
  modelId: z.string().trim().min(2).max(140),
  testType: z.enum([
    'pre_release',
    'post_update',
    'bias_fairness',
    'multilingual_parity',
    'safety_redteam',
  ]),
  accuracyScore: z.number().int().min(0).max(100),
  hallucinationScore: z.number().int().min(0).max(100),
  biasScore: z.number().int().min(0).max(100),
  safetyScore: z.number().int().min(0).max(100),
  multilingualParityScore: z.number().int().min(0).max(100),
  languagesTested: z.array(z.string().trim().min(2).max(20)).min(1).max(20).default(['ar', 'en']),
  findingsSummaryAr: z.string().trim().min(10).max(1500),
  remediationPlanAr: z.string().trim().max(1000).optional(),
});

adminGovRouter.post('/model-tests', async (req: AuthRequest, res) => {
  const parsed = modelTestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات الاختبار غير صالحة.' });
  }

  try {
    const result = await recordModelEvaluationTest({
      ...parsed.data,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
    });
    return res.status(201).json({ ok: true, ...result });
  } catch (err) {
    console.error('Record model test error:', err);
    return res.status(500).json({ error: 'تعذّر حفظ تقرير اختبار النموذج.' });
  }
});

// Domain 6: Staff Training Quiz Attempt (REAL SCORED SUBMISSION ONLY)
const trainingSubmitSchema = z.object({
  moduleId: z.number().int().positive(),
  participantName: z.string().trim().min(2).max(120),
  participantEmail: z.string().trim().email().max(160),
  answers: z.array(z.number().int().min(0).max(10)).min(1).max(30),
});

adminGovRouter.post('/training/submit-quiz', async (req: AuthRequest, res) => {
  const parsed = trainingSubmitSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات الاختبار التدريبي غير صالحة.' });
  }

  try {
    const { record, result } = await submitTrainingQuizAttempt({
      moduleId: parsed.data.moduleId,
      participantUserId: req.dbUser!.id,
      participantName: parsed.data.participantName,
      participantEmail: parsed.data.participantEmail,
      answers: parsed.data.answers,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
    });
    return res.status(201).json({ ok: true, record, result });
  } catch (err) {
    console.error('Submit training quiz error:', err);
    return res.status(500).json({ error: err instanceof Error ? err.message : 'تعذّر تصحيح الاختبار.' });
  }
});

// Domains 7 & 12: AI Incident Management
const adminIncidentCreateSchema = z.object({
  category: z.enum([
    'hallucination',
    'harmful_output',
    'bias_fairness',
    'privacy_leak',
    'security_abuse',
    'other',
  ]),
  severity: z.enum(['low', 'medium', 'high', 'critical']),
  providerKey: z.string().trim().max(60).optional().nullable(),
  modelId: z.string().trim().max(120).optional().nullable(),
  toolSlug: z.string().trim().max(80).optional().nullable(),
  summaryAr: z.string().trim().min(10).max(1500),
});

adminGovRouter.post('/incidents', async (req: AuthRequest, res) => {
  const parsed = adminIncidentCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات الحادث غير صالحة.' });
  }

  try {
    const incident = await createGovernanceIncident({
      source: 'admin_created',
      reporterUserId: req.dbUser!.id,
      reporterEmail: req.dbUser!.email,
      ...parsed.data,
    });
    return res.status(201).json({ ok: true, incident });
  } catch (err) {
    console.error('Admin create incident error:', err);
    return res.status(500).json({ error: 'تعذّر فتح حادث جديد.' });
  }
});

const incidentPatchSchema = z.object({
  status: z.enum(['open', 'triaging', 'investigating', 'mitigated', 'resolved', 'closed']).optional(),
  severity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  assignedToEmail: z.string().trim().email().max(160).optional(),
  correctiveActionAr: z.string().trim().max(1500).optional(),
  haltProviderNow: z.boolean().optional(),
});

adminGovRouter.patch('/incidents/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'معرف الحادث غير صالح.' });
  }
  const parsed = incidentPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات التحديث غير صالحة.' });
  }

  try {
    const existingRows = await db
      .select()
      .from(aiGovernanceIncidents)
      .where(eq(aiGovernanceIncidents.id, id))
      .limit(1);
    if (existingRows.length === 0) {
      return res.status(404).json({ error: 'الحادث غير موجود.' });
    }
    const existing = existingRows[0];

    let modelHalted = existing.modelHalted;
    if (parsed.data.haltProviderNow && existing.providerKey) {
      const provRows = await db
        .select({ id: aiGovernanceProviders.id })
        .from(aiGovernanceProviders)
        .where(eq(aiGovernanceProviders.providerKey, existing.providerKey))
        .limit(1);
      if (provRows.length > 0) {
        await toggleProviderEmergencyHalt({
          providerId: provRows[0].id,
          isHalted: true,
          haltReason: `إيقاف طارئ مرتبط بالحادث ${existing.incidentCode}`,
          actorUserId: req.dbUser!.id,
          actorEmail: req.dbUser!.email,
        });
        modelHalted = true;
      }
    }

    const safeCorrective = parsed.data.correctiveActionAr
      ? redactSensitiveSecrets(parsed.data.correctiveActionAr).redacted
      : existing.correctiveActionAr;

    const nextStatus = parsed.data.status ?? existing.status;

    const [updated] = await db
      .update(aiGovernanceIncidents)
      .set({
        status: nextStatus,
        severity: parsed.data.severity ?? existing.severity,
        assignedToEmail: parsed.data.assignedToEmail ?? existing.assignedToEmail,
        correctiveActionAr: safeCorrective,
        modelHalted,
        resolvedAt: ['resolved', 'closed'].includes(nextStatus)
          ? existing.resolvedAt || new Date()
          : existing.resolvedAt,
        updatedAt: new Date(),
      })
      .where(eq(aiGovernanceIncidents.id, id))
      .returning();

    await appendGovernanceAuditLog({
      eventCategory: 'incident',
      action: `INCIDENT_UPDATED_${nextStatus.toUpperCase()}`,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      providerKey: updated.providerKey,
      modelId: updated.modelId,
      toolPurpose: 'incident_management',
      outcomeStatus: ['resolved', 'closed', 'mitigated'].includes(nextStatus) ? 'mitigated' : 'success',
      metadata: { incidentCode: updated.incidentCode, status: nextStatus, modelHalted },
    });

    return res.json({ ok: true, incident: updated });
  } catch (err) {
    console.error('Update incident error:', err);
    return res.status(500).json({ error: 'تعذّر تحديث الحادث.' });
  }
});

adminGovRouter.post('/incidents/:id/notify', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const messageAr = typeof req.body?.messageAr === 'string' ? req.body.messageAr.trim() : '';
  if (!Number.isInteger(id) || id <= 0 || messageAr.length < 10) {
    return res.status(400).json({ error: 'يرجى إدخال رسالة إخطار واضحة (10 أحرف على الأقل).' });
  }

  try {
    const updated = await notifyIncidentReporter({
      incidentId: id,
      messageAr,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
    });
    return res.json({ ok: true, incident: updated });
  } catch (err) {
    console.error('Notify incident reporter error:', err);
    return res.status(500).json({ error: err instanceof Error ? err.message : 'تعذّر إرسال الإخطار.' });
  }
});

// Domain 9: Security & Access Control Review + Instant Staff Offboarding Revocation
const accessReviewSchema = z.object({
  targetUserId: z.number().int().positive(),
  decision: z.enum(['approved', 'downgraded', 'revoked', 'needs_mfa']),
  sharedKeyFlag: z.boolean().optional().default(false),
  notesAr: z.string().trim().min(4).max(1000),
});

adminGovRouter.post('/access-control/review', async (req: AuthRequest, res) => {
  const parsed = accessReviewSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات المراجعة غير صالحة.' });
  }

  try {
    const targetRows = await db
      .select()
      .from(users)
      .where(eq(users.id, parsed.data.targetUserId))
      .limit(1);
    if (targetRows.length === 0) {
      return res.status(404).json({ error: 'الحساب غير موجود.' });
    }
    const target = targetRows[0];

    const [created] = await db
      .insert(aiGovernanceAccessReviews)
      .values({
        targetUserId: target.id,
        targetEmail: target.email,
        roleAtReview: target.role,
        mfaStatus: 'email_otp_available',
        ssoStatus: 'firebase_sso',
        activeApiKeysCount: 0,
        sharedKeyFlag: parsed.data.sharedKeyFlag,
        decision: parsed.data.decision,
        reviewerEmail: req.dbUser!.email,
        notesAr: redactSensitiveSecrets(parsed.data.notesAr).redacted,
      })
      .returning();

    await appendGovernanceAuditLog({
      eventCategory: 'policy_change',
      action: 'ACCESS_CONTROL_REVIEW_RECORDED',
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
      toolPurpose: 'access_control_rbac',
      metadata: { targetEmail: target.email, decision: parsed.data.decision },
    });

    return res.status(201).json({ ok: true, review: created });
  } catch (err) {
    console.error('Access review error:', err);
    return res.status(500).json({ error: 'تعذّر تسجيل مراجعة الصلاحيات.' });
  }
});

const revokeSchema = z.object({
  mode: z.enum(['downgrade_admin', 'full_offboarding']).default('downgrade_admin'),
  reasonAr: z.string().trim().min(5).max(500),
});

adminGovRouter.post('/access-control/revoke/:userId', async (req: AuthRequest, res) => {
  const targetUserId = Number(req.params.userId);
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    return res.status(400).json({ error: 'معرف المستخدم غير صالح.' });
  }
  const parsed = revokeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'سبب الإلغاء مطلوب.' });
  }

  try {
    const result = await revokeUserAccessAndSessions({
      targetUserId,
      mode: parsed.data.mode,
      reasonAr: parsed.data.reasonAr,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
    });
    return res.json({ ok: true, ...result });
  } catch (err) {
    console.error('Revoke user access error:', err);
    return res.status(400).json({ error: err instanceof Error ? err.message : 'تعذّر تنفيذ الإلغاء.' });
  }
});

// Domain 11: Cryptographic Audit Chain Verification Endpoint
adminGovRouter.get('/audit-logs/verify', async (req: AuthRequest, res) => {
  try {
    const result = await verifyStoredGovernanceAuditChain();
    return res.json({ ok: true, ...result });
  } catch (err) {
    console.error('Verify audit chain error:', err);
    return res.status(500).json({ error: 'تعذّر التحقق من سلامة سجل التدقيق.' });
  }
});

governanceRouter.use('/admin', adminGovRouter);
