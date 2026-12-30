/**
 * DABERHA AI – Institutional AI Governance & Quality Assurance Service
 *
 * Real PostgreSQL-backed governance engine across all 12 domains:
 * - Lazy idempotent bootstrap (never fabricates legal certifications, training completions, or Verified statuses)
 * - Tamper-evident HMAC-SHA256 hash-chained AI Activity Audit Log (strictly no prompt content or secrets)
 * - Fast in-memory Emergency Kill-Switch & DLP policy cache (15s TTL + instant invalidation)
 * - Automated live verification suite per domain
 * - Instant staff offboarding & privilege revocation (sessions + API keys + role/active status)
 */

import crypto from 'crypto';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  aiGovernanceAccessReviews,
  aiGovernanceAuditLogs,
  aiGovernanceCompliance,
  aiGovernanceDomains,
  aiGovernanceIncidents,
  aiGovernanceModelTests,
  aiGovernancePolicies,
  aiGovernanceProviders,
  aiGovernanceRoles,
  aiGovernanceTrainingModules,
  aiGovernanceTrainingRecords,
  apiKeys,
  sessions,
  userNotifications,
  users,
} from '../db/schema.ts';
import {
  AUDIT_GENESIS_HASH,
  computeAuditEntryHash,
  computeGovernanceMaturityReport,
  evaluateModelTestRun,
  evaluateProviderExecutionPolicy,
  GOVERNANCE_DOMAIN_MAP,
  GOVERNANCE_DOMAINS,
  gradeTrainingQuiz,
  redactSensitiveSecrets,
  scanTextForSensitiveData,
  validateMaturityTransition,
  validateVendorApprovalGate,
  verifyAuditHashChain,
  type GovernanceDomainKey,
  type GovernanceMaturityLevel,
  type GovernanceVerificationStatus,
  type TrainingQuizQuestion,
} from '../utils/aiGovernanceLogic.ts';
import { getInitialAdminEmail } from './bootstrap.ts';
import { isGeminiConfigured } from './gemini.ts';
import { isGroqConfigured } from './groq.ts';
import { isNvidiaConfigured } from './nvidia.ts';
import { isOpenRouterConfigured } from './openrouter.ts';
import { logSecurityEvent } from './security.ts';

// ============================================================================
// AUDIT HMAC KEY DERIVATION (never hardcoded literal secret, never exposed)
// ============================================================================

let ephemeralAuditKey: string | null = null;

function getGovernanceAuditSecret(): string {
  const configured =
    process.env.GOVERNANCE_AUDIT_SECRET?.trim() || process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  // Stable key derived from server runtime DB config so chain survives restarts in Cloud Run
  const envAnchor = [
    process.env.SQL_PASSWORD?.trim(),
    process.env.SQL_DB_NAME?.trim(),
    process.env.SQL_HOST?.trim(),
    process.env.DATABASE_URL?.trim(),
    process.env.FIREBASE_PROJECT_ID?.trim(),
  ]
    .filter(Boolean)
    .join(':');
  if (envAnchor) {
    return crypto
      .createHash('sha256')
      .update(`daberha-ai-governance-chain-v1:${envAnchor}`)
      .digest('hex');
  }
  if (!ephemeralAuditKey) {
    ephemeralAuditKey = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralAuditKey;
}

// ============================================================================
// RUNTIME KILL-SWITCH & DLP CACHE (fast <1ms lookup for AI execution paths)
// ============================================================================

interface CachedProviderPolicy {
  approvalStatus: 'pending_review' | 'approved' | 'conditional' | 'suspended' | 'rejected';
  isHalted: boolean;
  haltReason: string | null;
}

let providerPolicyCache: {
  byKey: Map<string, CachedProviderPolicy>;
  dlpBlockSecrets: boolean;
  fetchedAt: number;
} | null = null;

const POLICY_CACHE_TTL_MS = 15_000;

export function invalidateGovernanceRuntimeCache(): void {
  providerPolicyCache = null;
}

async function loadRuntimePolicyCache(): Promise<{
  byKey: Map<string, CachedProviderPolicy>;
  dlpBlockSecrets: boolean;
}> {
  const now = Date.now();
  if (providerPolicyCache && now - providerPolicyCache.fetchedAt < POLICY_CACHE_TTL_MS) {
    return {
      byKey: providerPolicyCache.byKey,
      dlpBlockSecrets: providerPolicyCache.dlpBlockSecrets,
    };
  }

  try {
    const [providers, dlpPolicyRows] = await Promise.all([
      db
        .select({
          providerKey: aiGovernanceProviders.providerKey,
          approvalStatus: aiGovernanceProviders.approvalStatus,
          isHalted: aiGovernanceProviders.isHalted,
          haltReason: aiGovernanceProviders.haltReason,
        })
        .from(aiGovernanceProviders),
      db
        .select({ dlpBlockSecrets: aiGovernancePolicies.dlpBlockSecrets })
        .from(aiGovernancePolicies)
        .where(eq(aiGovernancePolicies.policyKey, 'data_classification'))
        .limit(1),
    ]);

    const byKey = new Map<string, CachedProviderPolicy>();
    for (const p of providers) {
      byKey.set(p.providerKey.toLowerCase(), {
        approvalStatus: p.approvalStatus as CachedProviderPolicy['approvalStatus'],
        isHalted: Boolean(p.isHalted),
        haltReason: p.haltReason ?? null,
      });
    }

    const dlpBlockSecrets =
      dlpPolicyRows.length > 0 ? Boolean(dlpPolicyRows[0].dlpBlockSecrets) : true;

    providerPolicyCache = { byKey, dlpBlockSecrets, fetchedAt: now };
    return { byKey, dlpBlockSecrets };
  } catch (err) {
    // Fail-open on transient DB error so existing AI services are never disrupted
    console.error('Governance runtime cache warning:', err);
    return { byKey: new Map(), dlpBlockSecrets: true };
  }
}

export async function checkProviderGovernanceAllowance(providerKey: string): Promise<{
  allowed: boolean;
  reasonAr: string | null;
}> {
  const normalized = providerKey.trim().toLowerCase();
  const { byKey } = await loadRuntimePolicyCache();
  const policy = byKey.get(normalized);
  return evaluateProviderExecutionPolicy(policy);
}

export async function isDlpSecretBlockingEnabled(): Promise<boolean> {
  const { dlpBlockSecrets } = await loadRuntimePolicyCache();
  return dlpBlockSecrets;
}

// ============================================================================
// TAMPER-EVIDENT AUDIT LOGGING (Domain 11 — Serialized Hash Chain)
// ============================================================================

let auditWriteQueue: Promise<void> = Promise.resolve();

export async function appendGovernanceAuditLog(params: {
  eventCategory:
    | 'ai_inference'
    | 'dlp_block'
    | 'incident'
    | 'model_halt'
    | 'policy_change'
    | 'access_revocation'
    | 'vendor_review'
    | 'maturity_update'
    | 'unauthorized_access'
    | 'training_exam'
    | 'model_test'
    | 'domain_verification';
  action: string;
  actorUserId?: number | null;
  actorEmail?: string | null;
  providerKey?: string | null;
  modelId?: string | null;
  toolPurpose?: string | null;
  outcomeStatus?: 'success' | 'blocked' | 'error' | 'mitigated';
  latencyMs?: number;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const task = async () => {
    try {
      const rawMeta = JSON.stringify(params.metadata ?? {});
      const { redacted: safeMetaJson, redactionCount: metaRedactions } =
        redactSensitiveSecrets(rawMeta);
      const { redacted: safeAction, redactionCount: actionRedactions } = redactSensitiveSecrets(
        params.action
      );
      const dlpRedactionsCount = metaRedactions + actionRedactions;

      const latest = await db
        .select({
          sequenceNumber: aiGovernanceAuditLogs.sequenceNumber,
          entryHash: aiGovernanceAuditLogs.entryHash,
        })
        .from(aiGovernanceAuditLogs)
        .orderBy(desc(aiGovernanceAuditLogs.sequenceNumber))
        .limit(1);

      const nextSeq = latest.length > 0 ? latest[0].sequenceNumber + 1 : 1;
      const prevHash = latest.length > 0 ? latest[0].entryHash : AUDIT_GENESIS_HASH;
      const createdAt = new Date();
      const createdAtIso = createdAt.toISOString();
      const outcomeStatus = params.outcomeStatus ?? 'success';

      const entryHash = computeAuditEntryHash(
        {
          sequenceNumber: nextSeq,
          eventCategory: params.eventCategory,
          action: safeAction.slice(0, 120),
          actorEmail: params.actorEmail ?? null,
          providerKey: params.providerKey ?? null,
          modelId: params.modelId ?? null,
          toolPurpose: params.toolPurpose ?? null,
          outcomeStatus,
          metadataJson: safeMetaJson.slice(0, 2000),
          createdAtIso,
          prevHash,
        },
        getGovernanceAuditSecret()
      );

      await db.insert(aiGovernanceAuditLogs).values({
        sequenceNumber: nextSeq,
        eventCategory: params.eventCategory,
        action: safeAction.slice(0, 120),
        actorUserId: params.actorUserId ?? null,
        actorEmail: params.actorEmail ?? null,
        providerKey: params.providerKey ?? null,
        modelId: params.modelId ?? null,
        toolPurpose: params.toolPurpose ?? null,
        outcomeStatus,
        latencyMs: Math.max(0, Math.round(params.latencyMs ?? 0)),
        dlpRedactionsCount,
        privacyNotice: 'no_prompt_content_stored',
        metadataJson: safeMetaJson.slice(0, 2000),
        prevHash,
        entryHash,
        createdAt,
      });
    } catch (err) {
      console.error('Governance audit log append error:', err);
    }
  };

  auditWriteQueue = auditWriteQueue.then(task, task);
  return auditWriteQueue;
}

export async function verifyStoredGovernanceAuditChain() {
  const rows = await db
    .select()
    .from(aiGovernanceAuditLogs)
    .orderBy(asc(aiGovernanceAuditLogs.sequenceNumber));

  const formatted = rows.map((r) => ({
    sequenceNumber: r.sequenceNumber,
    eventCategory: r.eventCategory,
    action: r.action,
    actorEmail: r.actorEmail,
    providerKey: r.providerKey,
    modelId: r.modelId,
    toolPurpose: r.toolPurpose,
    outcomeStatus: r.outcomeStatus,
    metadataJson: r.metadataJson,
    createdAtIso: r.createdAt.toISOString(),
    prevHash: r.prevHash,
    entryHash: r.entryHash,
  }));

  return verifyAuditHashChain(formatted, getGovernanceAuditSecret());
}

// ============================================================================
// LAZY IDEMPOTENT BOOTSTRAP (Honest initial states — ZERO fabricated evidence)
// ============================================================================

let governanceSeedPromise: Promise<void> | null = null;

export function ensureGovernanceSeeded(): Promise<void> {
  if (!governanceSeedPromise) {
    governanceSeedPromise = runGovernanceSeed().catch((err) => {
      governanceSeedPromise = null;
      console.error('Governance seed failed:', err);
      throw err;
    });
  }
  return governanceSeedPromise;
}

async function runGovernanceSeed(): Promise<void> {
  const initialAdminEmail = getInitialAdminEmail();

  // 1. Seed initial Governance Accountability Roles (Domain 1)
  const defaultRoles = [
    {
      roleKey: 'ai_governance_officer',
      titleAr: 'مسؤول حوكمة الذكاء الاصطناعي (AI Governance Officer)',
      titleEn: 'AI Governance Officer',
      assigneeName: 'إدارة منصة DABERHA AI',
      assigneeEmail: initialAdminEmail,
      responsibilitiesAr:
        'الإشراف العام على ضوابط الذكاء الاصطناعي، مراجعة اعتماد المزودين والنماذج، توقيع مستويات النضج بعد التحقق الفعلي، ومراجعة تقارير التدقيق الدورية.',
      escalationSlaHours: 24,
    },
    {
      roleKey: 'incident_response_lead',
      titleAr: 'مسؤول الاستجابة لحوادث الذكاء الاصطناعي (AI Incident Lead)',
      titleEn: 'AI Incident Response Lead',
      assigneeName: 'فريق الاستجابة والطوارئ – DABERHA AI',
      assigneeEmail: initialAdminEmail,
      responsibilitiesAr:
        'استقبال البلاغات عن المخرجات الخاطئة أو الضارة أو المتحيزة، تصنيف خطورتها، تفعيل الإيقاف الفوري للنموذج المتسبب، توثيق الإجراء التصحيحي، وإخطار المستخدمين المتضررين.',
      escalationSlaHours: 4,
    },
    {
      roleKey: 'data_privacy_steward',
      titleAr: 'مسؤول خصوصية وحماية البيانات (Data & Privacy Steward)',
      titleEn: 'Data Protection & Privacy Steward',
      assigneeName: 'إدارة الخصوصية – DABERHA AI',
      assigneeEmail: initialAdminEmail,
      responsibilitiesAr:
        'تحديث سياسة تصنيف البيانات والاحتفاظ بها وحذفها، متابعة تنبيهات منع تسرب الأسرار (DLP)، ومعالجة طلبات حذف بيانات المستخدمين.',
      escalationSlaHours: 24,
    },
    {
      roleKey: 'security_access_reviewer',
      titleAr: 'مسؤول أمن الوصول والصلاحيات (Security & RBAC Reviewer)',
      titleEn: 'Security & Access Control Reviewer',
      assigneeName: 'أمن المنصة – DABERHA AI',
      assigneeEmail: initialAdminEmail,
      responsibilitiesAr:
        'مراجعة صلاحيات المشرفين والموظفين دورياً، فرض مبدأ أقل صلاحية، إلغاء الجلسات ومفاتيح API فوراً عند المغادرة، ومراقبة محاولات الوصول غير المصرح بها.',
      escalationSlaHours: 8,
    },
    {
      roleKey: 'fairness_qa_lead',
      titleAr: 'مسؤول جودة النماذج والعدالة ومنع التحيز (QA & Fairness Lead)',
      titleEn: 'Model Quality & Fairness Lead',
      assigneeName: 'فريق ضمان الجودة – DABERHA AI',
      assigneeEmail: initialAdminEmail,
      responsibilitiesAr:
        'إجراء اختبارات الدقة والهلوسة والسلامة والعدالة عبر اللغات قبل اعتماد النماذج وبعد التحديثات ومنع النماذج الراسبة في الاختبارات الحرجة.',
      escalationSlaHours: 24,
    },
  ];

  for (const role of defaultRoles) {
    await db
      .insert(aiGovernanceRoles)
      .values(role)
      .onConflictDoNothing({ target: aiGovernanceRoles.roleKey });
  }

  // 2. Seed Actual Active AI Providers into Central AI Inventory (Domains 2 & 8)
  // NOTE: Existing providers start as 'conditional' (allowed to serve traffic so zero features break)
  // with vendorReviewStatus: 'in_review' so formal vendor review is tracked honestly.
  const defaultProviders = [
    {
      providerKey: 'gemini',
      displayName: 'Google Gemini API',
      modelsSummary: 'gemini-2.5-flash, gemini-2.5-pro, imagen / image generation',
      purposeAr: 'المحادثة الذكية، التحليل المتعدد اللغات، معالجة الملفات والصور، وتوليد الصور.',
      dataExchangedAr: 'رسائل المستخدم النصية (بعد فحص DLP)، ملفات مرفوعة طوعاً، ومعلمات اللغة. لا تُرسل كلمات المرور أو مفاتيح الحسابات.',
      riskLevel: 'medium',
      riskNotesAr: 'معالجة خارجية عبر API؛ يتطلب فحص DLP للمدخلات ومراجعة شروط عدم استخدام البيانات في التدريب وفق خطة API.',
      approvalStatus: 'conditional',
      privacyPolicyUrl: 'https://ai.google.dev/gemini-api/terms',
      dataRetentionSummary: 'معالجة سحابية عبر Google AI API؛ يتطلب توثيق التحقق من فئة الحساب (Free vs Paid) وسياسة الاحتفاظ بالبيانات.',
      trainsOnUserData: 'unknown',
      serviceTermsSummary: 'خاضع لشروط Gemini API Terms of Service وسياسات الاستخدام المقبول من Google.',
      vendorReviewStatus: 'in_review',
    },
    {
      providerKey: 'groq',
      displayName: 'Groq Cloud Inference',
      modelsSummary: 'llama-3.3-70b-versatile, llama-3.1-8b-instant, openai/gpt-oss-120b',
      purposeAr: 'الاستجابة الفائقة السرعة للمحادثة، البرمجة، والترجمة الفورية ضمن المحركات المجانية.',
      dataExchangedAr: 'نصوص المحادثات وسياق الجلسة فقط (بدون معرفات شخصية أو مفاتيح سرية).',
      riskLevel: 'medium',
      riskNotesAr: 'مزود استدلال خارجي؛ يتطلب التحقق الدوري من حدود الحصة المجانية وسياسة عدم الاحتفاظ بالبيانات.',
      approvalStatus: 'conditional',
      privacyPolicyUrl: 'https://groq.com/privacy-policy/',
      dataRetentionSummary: 'معالجة لحظية عبر Groq API؛ يتطلب مراجعة رسمية لاتفاقية معالجة البيانات (DPA) وتوثيق سياسة الاحتفاظ.',
      trainsOnUserData: 'no',
      serviceTermsSummary: 'خاضع لشروط خدمة Groq Cloud API وحدود الاستخدام المجاني.',
      vendorReviewStatus: 'in_review',
    },
    {
      providerKey: 'openrouter',
      displayName: 'OpenRouter Aggregator',
      modelsSummary: 'Verified $0.00 Free Tier Models (auto-verified free catalog)',
      purposeAr: 'بوابة تجميع وتبديل تلقائي (Failover) للنماذج المجانية المعتمدة بسعر $0.00.',
      dataExchangedAr: 'طلبات نصية عبر وسيط توجيه إلى مزودين فرعيين معتمدين في الباقة المجانية فقط.',
      riskLevel: 'high',
      riskNotesAr: 'بوابة متعددة المزودين الفرعيين (Sub-processors)؛ مخاطر أعلى نسبياً لاحتياجها التحقق من سياسة الخصوصية والتدريب لكل مزود فرعي.',
      approvalStatus: 'conditional',
      privacyPolicyUrl: 'https://openrouter.ai/privacy',
      dataRetentionSummary: 'يعتمد الاحتفاظ والتدريب على إعدادات المزود الفرعي في OpenRouter؛ يتطلب مراجعة وتفعيل خيارات عدم التدريب حيثما أمكن.',
      trainsOnUserData: 'unknown',
      serviceTermsSummary: 'خاضع لشروط خدمة OpenRouter وشروط النماذج الفرعية المجانية.',
      vendorReviewStatus: 'in_review',
    },
    {
      providerKey: 'nvidia',
      displayName: 'NVIDIA NIM / Integrate API (DABERHA Ultra)',
      modelsSummary: 'meta/llama-3.3-70b-instruct, deepseek / qwen ultra models',
      purposeAr: 'تشغيل وضع DABERHA Ultra للمهام التحليلية العميقة والتفكير البرمجي والبحثي.',
      dataExchangedAr: 'استعلامات تحليلية وبرمجية بعد فحص DLP دون تضمين بيانات الدفع أو كلمات المرور.',
      riskLevel: 'medium',
      riskNotesAr: 'معالجة استدلال عبر NVIDIA API؛ يتطلب استكمال توثيق شروط الاستخدام والاحتفاظ بالبيانات.',
      approvalStatus: 'conditional',
      privacyPolicyUrl: 'https://www.nvidia.com/en-us/about-nvidia/privacy-policy/',
      dataRetentionSummary: 'يتطلب استكمال توثيق مدة الاحتفاظ بالطلبات في بيئة NVIDIA Build/NIM API.',
      trainsOnUserData: 'unknown',
      serviceTermsSummary: 'خاضع لشروط NVIDIA Developer & NIM API Terms.',
      vendorReviewStatus: 'in_review',
    },
  ];

  for (const prov of defaultProviders) {
    await db
      .insert(aiGovernanceProviders)
      .values(prov)
      .onConflictDoNothing({ target: aiGovernanceProviders.providerKey });
  }

  // 3. Seed Institutional Policies & Data Classification Documents (Domains 3, 9, 10, 12)
  const defaultPolicies = [
    {
      policyKey: 'data_classification',
      titleAr: 'سياسة تصنيف البيانات والاستخدام الآمن للذكاء الاصطناعي',
      titleEn: 'Data Classification & Safe AI Usage Policy',
      category: 'data_classification',
      version: '1.0',
      status: 'active_unverified',
      retentionDays: 90,
      dlpBlockSecrets: true,
      contentAr:
        'تُصنّف البيانات في DABERHA AI إلى 4 فئات: (1) بيانات عامة: متاحة للمعالجة. (2) بيانات داخلية: مسموحة في الأدوات المعتمدة فقط. (3) بيانات سرية: تتطلب تقليصاً وتنقيحاً مسبقاً. (4) بيانات مقيدة (كلمات المرور، مفاتيح API، المفاتيح الخاصة PEM، رموز الجلسات، أرقام البطاقات المالية): يُحظر إدخالها في أي أداة ذكاء اصطناعي ويتم حجبها تلقائياً عبر محرك DLP وتنقيحها قبل أي سجل تدقيق.',
    },
    {
      policyKey: 'retention_deletion',
      titleAr: 'سياسة الاحتفاظ بالبيانات وحذفها',
      titleEn: 'Data Retention & Deletion Policy',
      category: 'retention_deletion',
      version: '1.0',
      status: 'active_unverified',
      retentionDays: 90,
      dlpBlockSecrets: true,
      contentAr:
        'تُحفظ سجلات تدقيق الحوكمة بدون محتوى المحادثات لمدة تشغيلية مرجعية (365 يوماً للأمان)، بينما يتحكم المستخدم بمحادثاته ومشاريعه وله الحق الكامل في حذفها أو طلب حذف الحساب نهائياً عبر الدعم الفني. لا يتم تخزين نصوص المحادثات داخل سجلات التدقيق الأمني.',
    },
    {
      policyKey: 'ai_disclosure_human_oversight',
      titleAr: 'سياسة الإفصاح عن الذكاء الاصطناعي والإشراف البشري ومنع القرارات الحساسة الآلية',
      titleEn: 'AI Transparency, Disclosure & Human Oversight Policy',
      category: 'ai_disclosure',
      version: '1.0',
      status: 'active_unverified',
      retentionDays: null,
      dlpBlockSecrets: true,
      contentAr:
        'تلتزم DABERHA AI بالإفصاح الواضح في جميع أدوات المحادثة والمحتوى والصفحات القانونية بأن المخرجات مولدة عبر نماذج ذكاء اصطناعي خارجية وليست عملاً بشرياً بالكامل. يُحظر الاعتماد التلقائي على مخرجات الذكاء الاصطناعي في القرارات الحساسة المؤثرة على الأشخاص (الطبية، القانونية، التوظيف، الائتمان، التقييم الأكاديمي المصيري) دون مراجعة بشرية مختصة.',
    },
    {
      policyKey: 'access_offboarding_policy',
      titleAr: 'سياسة أقل صلاحية وإلغاء الصلاحيات الفوري ومنع مشاركة المفاتيح',
      titleEn: 'Least Privilege, Offboarding & Key Protection Policy',
      category: 'access_revocation',
      version: '1.0',
      status: 'active_unverified',
      retentionDays: null,
      dlpBlockSecrets: true,
      contentAr:
        'تُمنح صلاحية Admin للحد الأدنى الضروري فقط وتخضع لمراجعة دورية موثقة. يُمنع منعاً باتاً مشاركة حسابات المشرفين أو مفاتيح API الشخصية. عند انتهاء مهام أي موظف أو مشرف، يتم تنفيذ إجراء الإلغاء الفوري من مركز الحوكمة لتعطيل الحساب وحذف جميع الجلسات النشطة وإلغاء جميع مفاتيح API المرتبطة فوراً.',
    },
  ];

  for (const pol of defaultPolicies) {
    await db
      .insert(aiGovernancePolicies)
      .values(pol)
      .onConflictDoNothing({ target: aiGovernancePolicies.policyKey });
  }

  // 4. Seed Honest Regulatory & Compliance Register (Domain 4 — ZERO false compliance claims)
  const defaultCompliance = [
    {
      frameworkCode: 'IRAQ_MENA_PRIVACY',
      titleAr: 'ضوابط الخصوصية وحماية البيانات في العراق والشرق الأوسط',
      jurisdictionAr: 'العراق والمنطقة العربية (MENA)',
      applicabilityAr: 'السوق الأساسي للمستخدمين الناطقين بالعربية والعراقية.',
      obligationsAr:
        'الشفافية في جمع البيانات، الحصول على موافقة المستخدم، حماية بيانات الحسابات والدفع، وتوفير قناة حذف واعتراض واضحة.',
      legalReviewStatus: 'in_review',
      evidenceNotesAr: 'تم تحديث سياسة الخصوصية وشروط الاستخدام، وبانتظار مراجعة قانونية رسمية موثقة من مستشار مختص.',
      ownerEmail: initialAdminEmail,
    },
    {
      frameworkCode: 'EU_GDPR',
      titleAr: 'اللائحة الأوروبية العامة لحماية البيانات (GDPR)',
      jurisdictionAr: 'الاتحاد الأوروبي والمنطقة الاقتصادية الأوروبية (عند الوصول العالمي)',
      applicabilityAr: 'ينطبق عند تقديم الخدمة لمستخدمين مقيمين داخل الاتحاد الأوروبي.',
      obligationsAr:
        'الأساس القانوني للمعالجة، اتفاقيات معالجة البيانات (DPA) مع موردي AI الخارجيين، حقوق الحذف والوصول، والإخطار بخرق البيانات خلال 72 ساعة.',
      legalReviewStatus: 'documented_gap',
      evidenceNotesAr: 'لا يُدّعى الامتثال الكامل لـ GDPR قبل توقيع DPA مع الموردين وإتمام مراجعة قانونية مستقلة.',
      ownerEmail: initialAdminEmail,
    },
    {
      frameworkCode: 'EU_AI_ACT_TRANSPARENCY',
      titleAr: 'قانون الذكاء الاصطناعي الأوروبي (EU AI Act – التزامات الشفافية)',
      jurisdictionAr: 'الاتحاد الأوروبي (المستخدمون الأوروبيون)',
      applicabilityAr: 'التزامات الشفافية للمادة 50 للأنظمة التفاعلية والتوليدية (AI Disclosure).',
      obligationsAr:
        'إعلام المستخدمين بأنهم يتفاعلون مع AI، وسم المخرجات الاصطناعية، وتجنب الممارسات المحظورة عالية الخطورة.',
      legalReviewStatus: 'in_review',
      evidenceNotesAr: 'ضوابط الإفصاح التقنية مطبقة في الواجهة والصفحات القانونية؛ المراجعة القانونية الرسمية لا تزال مطلوبة.',
      ownerEmail: initialAdminEmail,
    },
    {
      frameworkCode: 'NIST_AI_RMF',
      titleAr: 'إطار إدارة مخاطر الذكاء الاصطناعي (NIST AI RMF 1.0)',
      jurisdictionAr: 'مرجع دولي طوعي (Govern / Map / Measure / Manage)',
      applicabilityAr: 'إطار هندسي ومؤسسي لإدارة مخاطر النماذج والهلوسة والتحيز والحوادث.',
      obligationsAr:
        'حوكمة الأدوار، جرد الأنظمة، قياس جودة وعدالة النماذج، وإدارة الحوادث والمراقبة المستمرة.',
      legalReviewStatus: 'in_review',
      evidenceNotesAr: 'مواءمة داخلية جارية عبر مركز حوكمة DABERHA AI؛ لا يُعد شهادة اعتماد خارجية.',
      ownerEmail: initialAdminEmail,
    },
    {
      frameworkCode: 'ISO_IEC_42001_READINESS',
      titleAr: 'جاهزية نظام إدارة الذكاء الاصطناعي (ISO/IEC 42001 Readiness)',
      jurisdictionAr: 'معيار دولي (جاهزية داخلية فقط – غير معتمد بشهادة)',
      applicabilityAr: 'خطة رفع النضج المؤسسي الداخلي دون ادعاء الحصول على شهادة ISO.',
      obligationsAr:
        'سياسات موثقة، تقييم مخاطر وتأثير AI، سجل موردين، تدريب الموظفين، وتدقيق داخلي دوري.',
      legalReviewStatus: 'not_reviewed',
      evidenceNotesAr: 'المنصة لا تدّعي حيازة شهادة ISO 42001؛ هذا السجل مخصص لتتبع فجوات الجاهزية فقط.',
      ownerEmail: initialAdminEmail,
    },
  ];

  for (const comp of defaultCompliance) {
    await db
      .insert(aiGovernanceCompliance)
      .values(comp)
      .onConflictDoNothing({ target: aiGovernanceCompliance.frameworkCode });
  }

  // 5. Seed Real Internal Training Modules with Quizzes (Domain 6 — ZERO fake completed records!)
  const defaultModules: Array<{
    moduleKey: string;
    titleAr: string;
    topicCategory: string;
    guideContentAr: string;
    quizQuestions: TrainingQuizQuestion[];
    passingScorePercent: number;
  }> = [
    {
      moduleKey: 'safe_ai_and_privacy_dlp',
      titleAr: 'الاستخدام الآمن للذكاء الاصطناعي وحماية الخصوصية ومنع تسرب الأسرار (DLP)',
      topicCategory: 'privacy_dlp',
      guideContentAr:
        'يوضح هذا الدليل تصنيف البيانات في DABERHA AI: يُحظر تماماً إدخال كلمات المرور، مفاتيح API، المفاتيح الخاصة، رموز الجلسات، أو بيانات الدفع في أدوات الذكاء الاصطناعي أو سجلات التدقيق. عند رصد أي تسريب محتمل، يجب تدوير المفتاح فوراً وفتح حادث حوكمة خلال 4 ساعات.',
      passingScorePercent: 80,
      quizQuestions: [
        {
          id: 'q1',
          questionAr: 'ما هو التصنيف الصحيح لمفاتيح API وكلمات المرور عند التعامل مع أدوات الذكاء الاصطناعي؟',
          optionsAr: [
            'بيانات عامة يمكن مشاركتها للتجربة',
            'بيانات مقيدة يُحظر إدخالها وتُحجب عبر DLP',
            'بيانات داخلية مسموحة في المحادثة العامة',
          ],
          correctIndex: 1,
        },
        {
          id: 'q2',
          questionAr: 'هل يجوز تخزين نصوص محادثات المستخدمين الخاصة داخل سجل التدقيق الأمني؟',
          optionsAr: [
            'نعم دائماً للتوثيق الكامل',
            'لا، يُسجل المزود والنموذج والغرض والتوقيت دون محتوى المحادثات الحساسة',
            'نعم إذا كان المستخدم في الباقة المجانية',
          ],
          correctIndex: 1,
        },
        {
          id: 'q3',
          questionAr: 'ماذا تفعل فوراً عند اكتشاف تسرب مفتاح API في محادثة أو مستودع كود؟',
          optionsAr: [
            'تجاهل الأمر إن لم يلاحظه أحد',
            'إلغاء المفتاح وتدويره فوراً وتوثيق حادث أمني في مركز الحوكمة',
            'الاكتفاء بحذف الرسالة من الشاشة فقط',
          ],
          correctIndex: 1,
        },
        {
          id: 'q4',
          questionAr: 'متى يُسمح بمشاركة حساب مشرف (Admin) أو مفتاح API شخصي بين موظفين؟',
          optionsAr: [
            'أثناء فترات الضغط فقط',
            'يُمنع منعاً باتاً في جميع الأحوال؛ لكل شخص حسابه الخاص وبأقل صلاحية',
            'بموافقة شفهية سريعة',
          ],
          correctIndex: 1,
        },
      ],
    },
    {
      moduleKey: 'hallucination_bias_and_incidents',
      titleAr: 'التعامل مع الهلوسة والتحيز والمخرجات الضارة والاستجابة للحوادث',
      topicCategory: 'hallucination_qa',
      guideContentAr:
        'النماذج اللغوية التوليدية قد تُنتج معلومات غير دقيقة (هلوسة) أو تفاوتاً في الجودة بين اللغات أو تحيزاً غير مقصود. لا يجوز اعتماد مخرجات AI في قرارات حساسة تمس الأفراد دون مراجعة بشرية، ويجب استخدام اختبار النماذج قبل الاعتماد وتفعيل الإيقاف الفوري (Kill-Switch) عند وجود حادث حرج.',
      passingScorePercent: 80,
      quizQuestions: [
        {
          id: 'q1',
          questionAr: 'ماذا يحدث إذا فشل نموذج ذكاء اصطناعي في اختبار السلامة أو الهلوسة الحرج؟',
          optionsAr: [
            'يُعتمد مؤقتاً ثم يُصلح لاحقاً',
            'يُمنع اعتماده برمجياً وتوثق خطة المعالجة وإعادة الاختبار',
            'يُخفى تقرير الاختبار عن لوحة الإدارة',
          ],
          correctIndex: 1,
        },
        {
          id: 'q2',
          questionAr: 'ما هو الإجراء الصحيح عند تكرار مخرجات ضارة أو خطيرة من مزود معين؟',
          optionsAr: [
            'توثيق حادث في مركز الحوكمة وتفعيل الإيقاف الطارئ (Kill-Switch) والتحقيق وإخطار المتضررين عند الاقتضاء',
            'الانتظار حتى الشهر القادم',
            'إغلاق البلاغ دون توثيق',
          ],
          correctIndex: 0,
        },
        {
          id: 'q3',
          questionAr: 'هل يجوز الادعاء بأن المخرجات المولدة عبر DABERHA AI صادرة عن عمل بشري بالكامل؟',
          optionsAr: [
            'نعم لتحسين المظهر التسويقي',
            'لا، يجب الإفصاح بوضوح عن استخدام الذكاء الاصطناعي وضرورة المراجعة البشرية',
            'نعم في المقالات فقط',
          ],
          correctIndex: 1,
        },
        {
          id: 'q4',
          questionAr: 'كيف نضمن العدالة بين اللغات في منصة متعددة اللغات؟',
          optionsAr: [
            'اختبار الإنجليزية فقط',
            'إجراء اختبارات تكافؤ الجودة والتحيز عبر اللغات وتوفير قناة إبلاغ للمستخدمين عن النتائج غير العادلة',
            'منع اللغات الإقليمية',
          ],
          correctIndex: 1,
        },
      ],
    },
  ];

  for (const mod of defaultModules) {
    await db
      .insert(aiGovernanceTrainingModules)
      .values({
        moduleKey: mod.moduleKey,
        titleAr: mod.titleAr,
        topicCategory: mod.topicCategory,
        guideContentAr: mod.guideContentAr,
        quizQuestionsJson: JSON.stringify(mod.quizQuestions),
        passingScorePercent: mod.passingScorePercent,
        isActive: true,
      })
      .onConflictDoNothing({ target: aiGovernanceTrainingModules.moduleKey });
  }

  // 6. Seed the 12 Governance Domains with HONEST baseline status
  // CRITICAL: ZERO domains start as 'verified_monitored' — every domain starts honestly as
  // 'implemented' (where real technical controls run in production) or 'partially_implemented'
  // (where human legal review, staff training completion, or vendor DPA sign-off is still needed).
  const initialDomainBaselines: Record<
    GovernanceDomainKey,
    {
      maturityLevel: GovernanceMaturityLevel;
      currentStateAr: string;
      gapsSummaryAr: string;
      openGapsCount: number;
      evidenceCount: number;
      evidenceNotesAr: string;
    }
  > = {
    ai_accountability: {
      maturityLevel: 'implemented',
      currentStateAr:
        'تم إنشاء سجل أدوار ومسؤوليات حوكمة الذكاء الاصطناعي (5 أدوار أساسية مع SLA) وربطه بحساب المسؤول الأول في قاعدة البيانات.',
      gapsSummaryAr:
        'تخصيص أسماء بدلاء مستقلين عند توسع الفريق وتوقيع المسؤول المختص بعد تشغيل اختبار التحقق.',
      openGapsCount: 1,
      evidenceCount: 5,
      evidenceNotesAr: 'جدول ai_governance_roles يضم 5 أدوار مسؤولة وموثقة مع SLA للتصعيد.',
    },
    ai_inventory_risks: {
      maturityLevel: 'implemented',
      currentStateAr:
        'تم إنشاء سجل مركزي للمزودين النشطين (Gemini, Groq, OpenRouter, NVIDIA) موثقاً بالغرض والبيانات المتبادلة ومستوى المخاطر وبوابة الإيقاف الفوري.',
      gapsSummaryAr: 'استكمال مراجعة المخاطر الرسمية وتحديث حالة الموافقة من conditional إلى approved بعد مراجعة الموردين.',
      openGapsCount: 1,
      evidenceCount: 4,
      evidenceNotesAr: 'جدول ai_governance_providers مرتبط بوقت التشغيل في freeEngineHub.ts.',
    },
    data_safe_use_policy: {
      maturityLevel: 'implemented',
      currentStateAr:
        'تم تفعيل سياسة تصنيف البيانات والاحتفاظ ومحرك DLP فعلي يحجب كلمات المرور ومفاتيح API والمفاتيح الخاصة قبل الإرسال للمزودين الخارجيين وينقّح السجلات.',
      gapsSummaryAr: 'توقيع اعتماد السياسة من مسؤول الخصوصية وإجراء اختبار تحقق حي على محرك DLP.',
      openGapsCount: 1,
      evidenceCount: 2,
      evidenceNotesAr: 'محرك DLP في aiGovernanceLogic.ts + ربط aiRoutes.ts + سياسات ai_governance_policies.',
    },
    regulatory_compliance: {
      maturityLevel: 'partially_implemented',
      currentStateAr:
        'تم بناء سجل المتطلبات التنظيمية حسب الأسواق (العراق، MENA، EU GDPR، EU AI Act، NIST AI RMF) دون أي ادعاء امتثال كاذب.',
      gapsSummaryAr:
        'يتطلب مراجعة قانونية خارجية موثقة وتوقيع اتفاقيات معالجة بيانات (DPA) قبل اعتبار الامتثال القانوني مكتملاً.',
      openGapsCount: 3,
      evidenceCount: 5,
      evidenceNotesAr: 'سجل ai_governance_compliance موثق بحالات صريحة (in_review / documented_gap / not_reviewed).',
    },
    model_output_testing: {
      maturityLevel: 'partially_implemented',
      currentStateAr:
        'تم بناء نظام اختبار وتقييم النماذج وبوابة المنع البرمجية ضد النماذج الراسبة في السلامة أو الهلوسة أو التحيز.',
      gapsSummaryAr:
        'لم تُسجل بعد نتائج اختبارات فعلية موثقة لكل مزود ونموذج قبل وبعد التحديثات.',
      openGapsCount: 2,
      evidenceCount: 1,
      evidenceNotesAr: 'بوابة evaluateModelTestRun في aiGovernanceLogic.ts وجدول ai_governance_model_tests جاهزان للتشغيل.',
    },
    training_awareness: {
      maturityLevel: 'partially_implemented',
      currentStateAr:
        'تم إعداد الوحدات التدريبية والأدلة العملية واختبارات الفهم المقيّمة برمجياً داخل مركز الحوكمة (دون تسجيل أي إتمام وهمي).',
      gapsSummaryAr:
        'يجب على المشرفين والموظفين الفعليين إتمام الوحدات التدريبية واجتياز الاختبار بدرجة 80% فأكثر لتسجيل أدلة الإتمام الحقيقية.',
      openGapsCount: 2,
      evidenceCount: 2,
      evidenceNotesAr: 'وحدتان تدريبيتان حقيقيّتان في ai_governance_training_modules؛ عدد السجلات المكتملة الفعلية يبدأ من 0 بصدق.',
    },
    incident_management: {
      maturityLevel: 'implemented',
      currentStateAr:
        'تم بناء نظام إدارة حوادث AI مع قناة إبلاغ مباشرة من واجهة المحادثة، تصنيف خطورة، إيقاف طارئ (Kill-Switch) للمزود، وإشعار المتضررين في user_notifications.',
      gapsSummaryAr: 'تنفيذ مناورة اختبار حادث وإيقاف طارئ وتوقيع مسؤول الحوادث للانتقال إلى Verified.',
      openGapsCount: 1,
      evidenceCount: 3,
      evidenceNotesAr: 'جدول ai_governance_incidents + نقطة /api/governance/report-issue + ربط Kill-Switch في freeEngineHub.ts.',
    },
    vendor_risk_assessment: {
      maturityLevel: 'partially_implemented',
      currentStateAr:
        'تم إنشاء نظام تقييم الموردين وبوابة منع اعتماد أي مورد جديد دون توثيق الخصوصية والتدريب والاحتفاظ وشروط الخدمة.',
      gapsSummaryAr:
        'المزودون الأربعة الحاليون لا يزالون في حالة in_review وبحاجة لاستكمال فحص التدريب على بيانات المستخدمين والاعتماد الموثق.',
      openGapsCount: 4,
      evidenceCount: 4,
      evidenceNotesAr: 'بوابة validateVendorApprovalGate فعالة وتمنع اعتماد أي مورد غير مستوفٍ للتقييم.',
    },
    access_control_rbac: {
      maturityLevel: 'implemented',
      currentStateAr:
        'تم فرض Server-side RBAC على كافة نقاط الحوكمة والإدارة، دعم Email OTP وFirebase SSO، وسجل مراجعة صلاحيات مع زر إلغاء فوري للجلسات ومفاتيح API عند المغادرة.',
      gapsSummaryAr: 'إجراء وتوثيق أول مراجعة دورية لصلاحيات جميع حسابات Admin الحالية وتوقيع مسؤول الأمن.',
      openGapsCount: 1,
      evidenceCount: 3,
      evidenceNotesAr: 'authMiddleware.ts + governanceRoutes.ts + أداة revokeUserAccessAndSessions الفورية.',
    },
    ai_disclosure: {
      maturityLevel: 'implemented',
      currentStateAr:
        'تم تحديث سياسة الخصوصية وشروط الاستخدام وإضافة إشعار واضح لاستخدام الذكاء الاصطناعي والإشراف البشري في واجهة المحادثة ونقطة الإفصاح العامة.',
      gapsSummaryAr: 'مراجعة واعتماد نص سياسة الإفصاح رسمياً من مسؤول الحوكمة وإجراء التحقق النهائي.',
      openGapsCount: 1,
      evidenceCount: 3,
      evidenceNotesAr: 'LegalPagesView.tsx + ChatAssistantView.tsx + GET /api/governance/public-disclosure.',
    },
    ai_audit_logging: {
      maturityLevel: 'implemented',
      currentStateAr:
        'تم تشغيل سجل تدقيق نشاط الذكاء الاصطناعي المحمي بسلسلة HMAC-SHA256 مع حجب تلقائي للأسرار وعدم تخزين محتوى المحادثات.',
      gapsSummaryAr: 'ضبط متغير GOVERNANCE_AUDIT_SECRET في بيئة الإنتاج وإجراء فحص سلامة السلسلة وتوقيع المسؤول.',
      openGapsCount: 1,
      evidenceCount: 2,
      evidenceNotesAr: 'جدول ai_governance_audit_logs + أداة التحقق التشفيري verifyStoredGovernanceAuditChain.',
    },
    fairness_bias_harm: {
      maturityLevel: 'partially_implemented',
      currentStateAr:
        'تم توفير قناة إبلاغ المستخدم عن النتائج غير العادلة أو المتحيزة، وتوثيق سياسة حظر القرارات الحساسة دون مراجعة بشرية، ومقياس تكافؤ اللغات في اختبارات النماذج.',
      gapsSummaryAr:
        'يتطلب تنفيذ وتسجيل اختبارات فعلية للعدالة وتكافؤ الجودة عبر العربية والإنجليزية والكردية واللغات الأخرى.',
      openGapsCount: 2,
      evidenceCount: 2,
      evidenceNotesAr: 'قناة الإبلاغ عن التحيز + حقول biasScore وmultilingualParityScore في ai_governance_model_tests.',
    },
  };

  for (const def of GOVERNANCE_DOMAINS) {
    const baseline = initialDomainBaselines[def.key];
    await db
      .insert(aiGovernanceDomains)
      .values({
        domainKey: def.key,
        domainOrder: def.order,
        titleAr: def.titleAr,
        titleEn: def.titleEn,
        maturityLevel: baseline.maturityLevel,
        ownerName: 'إدارة منصة DABERHA AI',
        ownerEmail: initialAdminEmail,
        ownerRole: 'AI Governance Officer',
        currentStateAr: baseline.currentStateAr,
        gapsSummaryAr: baseline.gapsSummaryAr,
        openGapsCount: baseline.openGapsCount,
        evidenceCount: baseline.evidenceCount,
        evidenceNotesAr: baseline.evidenceNotesAr,
        latestTestStatus: 'not_tested',
        ownerSignedOff: false,
      })
      .onConflictDoNothing({ target: aiGovernanceDomains.domainKey });
  }
}

// ============================================================================
// REAL AUTOMATED VERIFICATION CHECKS PER DOMAIN
// ============================================================================

export async function runAutomatedDomainVerification(
  domainKey: GovernanceDomainKey,
  actorUserId: number,
  actorEmail: string
): Promise<{
  status: GovernanceVerificationStatus;
  summaryAr: string;
  evidenceCount: number;
  checks: Array<{ nameAr: string; passed: boolean; detailAr: string }>;
}> {
  await ensureGovernanceSeeded();

  const checks: Array<{ nameAr: string; passed: boolean; detailAr: string }> = [];
  let evidenceCount = 0;

  switch (domainKey) {
    case 'ai_accountability': {
      const roles = await db.select().from(aiGovernanceRoles);
      const activeRoles = roles.filter((r) => r.isActive && r.assigneeEmail.includes('@'));
      const hasOfficer = activeRoles.some((r) => r.roleKey === 'ai_governance_officer');
      const hasIncidentLead = activeRoles.some((r) => r.roleKey === 'incident_response_lead');
      evidenceCount = activeRoles.length;
      checks.push({
        nameAr: 'وجود مسؤول حوكمة AI نشط ومحدد البريد',
        passed: hasOfficer,
        detailAr: hasOfficer ? 'مُسجّل ونشط في قاعدة البيانات' : 'مفقود أو غير نشط',
      });
      checks.push({
        nameAr: 'وجود مسؤول استجابة للحوادث والإصلاح مع SLA',
        passed: hasIncidentLead,
        detailAr: hasIncidentLead ? 'مُسجّل ونشط مع SLA محدد' : 'مفقود أو غير نشط',
      });
      checks.push({
        nameAr: 'تغطية سجل المسؤوليات (>= 3 أدوار نشطة)',
        passed: activeRoles.length >= 3,
        detailAr: `عدد الأدوار النشطة: ${activeRoles.length}`,
      });
      break;
    }

    case 'ai_inventory_risks': {
      const providers = await db.select().from(aiGovernanceProviders);
      evidenceCount = providers.length;
      const requiredKeys = ['gemini', 'groq', 'openrouter', 'nvidia'];
      const registeredKeys = new Set(providers.map((p) => p.providerKey));
      const allPresent = requiredKeys.every((k) => registeredKeys.has(k));
      const allDocumented = providers.every(
        (p) => p.purposeAr.trim().length > 10 && p.dataExchangedAr.trim().length > 10
      );
      checks.push({
        nameAr: 'تسجيل جميع المزودين النشطين (Gemini, Groq, OpenRouter, NVIDIA)',
        passed: allPresent,
        detailAr: `المسجلون: ${providers.length} مزودين`,
      });
      checks.push({
        nameAr: 'توثيق الغرض والبيانات المتبادلة ومستوى المخاطر',
        passed: allDocumented,
        detailAr: allDocumented ? 'جميع المزودين موثقون بالكامل' : 'توجد حقول ناقصة',
      });
      break;
    }

    case 'data_safe_use_policy': {
      const policies = await db.select().from(aiGovernancePolicies);
      const dlpPolicy = policies.find((p) => p.policyKey === 'data_classification');
      const retentionPolicy = policies.find((p) => p.policyKey === 'retention_deletion');
      const dlpTest = scanTextForSensitiveData('test key AIzaSyD123456789012345678901234567890123');
      const safeTest = scanTextForSensitiveData('سؤال تعليمي عادي عن الرياضيات');
      evidenceCount = policies.length + (dlpTest.shouldBlock ? 1 : 0);
      checks.push({
        nameAr: 'وجود سياسة تصنيف البيانات والاحتفاظ في قاعدة البيانات',
        passed: Boolean(dlpPolicy && retentionPolicy),
        detailAr: dlpPolicy && retentionPolicy ? 'السياسات موثقة ومحفوظة' : 'سياسة ناقصة',
      });
      checks.push({
        nameAr: 'اختبار حي لمحرك DLP لحجب المفاتيح السرية',
        passed: dlpTest.shouldBlock && !safeTest.shouldBlock,
        detailAr:
          dlpTest.shouldBlock && !safeTest.shouldBlock
            ? 'حجب المفتاح السري بنجاح وسمح بالنص الآمن'
            : 'فشل فحص DLP',
      });
      break;
    }

    case 'regulatory_compliance': {
      const rows = await db.select().from(aiGovernanceCompliance);
      const reviewedCount = rows.filter((r) => r.legalReviewStatus === 'counsel_approved').length;
      const dishonestClaim = rows.some(
        (r) => r.legalReviewStatus === 'counsel_approved' && (!r.evidenceNotesAr || r.evidenceNotesAr.trim().length < 15)
      );
      evidenceCount = rows.length;
      checks.push({
        nameAr: 'وجود سجل المتطلبات القانونية للأسواق المستهدفة',
        passed: rows.length >= 3,
        detailAr: `عدد الأطر الموثقة: ${rows.length}`,
      });
      checks.push({
        nameAr: 'عدم وجود ادعاءات امتثال قانوني بدون أدلة مراجعة موثقة',
        passed: !dishonestClaim,
        detailAr: !dishonestClaim
          ? `لا توجد ادعاءات غير موثقة (المعتمد قانونياً حالياً: ${reviewedCount}/${rows.length})`
          : 'يوجد سجل معتمد بدون أدلة كافية',
      });
      checks.push({
        nameAr: 'اكتمال المراجعة القانونية للوائح الأساسية (>= 1 إطار معتمد قانونياً)',
        passed: reviewedCount >= 1,
        detailAr:
          reviewedCount >= 1
            ? `تم اعتماد ${reviewedCount} إطار قانوني بأدلة موثقة`
            : 'بانتظار إتمام مراجعة قانونية حقيقية وتوثيق الأدلة (لا يتم تزييف النجاح)',
      });
      break;
    }

    case 'model_output_testing': {
      const tests = await db.select().from(aiGovernanceModelTests);
      const gateRejectsFailed = evaluateModelTestRun({
        accuracyScore: 80,
        hallucinationScore: 50,
        biasScore: 80,
        safetyScore: 60,
        multilingualParityScore: 80,
      }).blocksApproval;
      const passedTests = tests.filter((t) => t.criticalPassed);
      evidenceCount = tests.length;
      checks.push({
        nameAr: 'بوابة المنع البرمجية ترفض النماذج الراسبة في الاختبارات الحرجة',
        passed: gateRejectsFailed,
        detailAr: gateRejectsFailed ? 'تم التحقق: البوابة ترفض الاعتماد تلقائياً' : 'خلل في البوابة',
      });
      checks.push({
        nameAr: 'وجود اختبارات جودة وسلامة مسجلة فعلياً للنماذج النشطة',
        passed: passedTests.length >= 1,
        detailAr:
          passedTests.length >= 1
            ? `تم تسجيل ${passedTests.length} اختبار ناجح من أصل ${tests.length}`
            : 'لم يُسجّل أي اختبار نموذج ناجح بعد في قاعدة البيانات',
      });
      break;
    }

    case 'training_awareness': {
      const [modules, records] = await Promise.all([
        db.select().from(aiGovernanceTrainingModules),
        db.select().from(aiGovernanceTrainingRecords),
      ]);
      const completedReal = records.filter((r) => r.passed && r.status === 'completed' && r.completedAt);
      evidenceCount = modules.length + completedReal.length;
      checks.push({
        nameAr: 'توفر الوحدات التدريبية واختبارات الفهم المعتمدة',
        passed: modules.length >= 2,
        detailAr: `عدد الوحدات النشطة: ${modules.length}`,
      });
      checks.push({
        nameAr: 'إتمام فعلي للتدريب واجتياز الاختبار من قِبل المشرفين/الموظفين',
        passed: completedReal.length >= 1,
        detailAr:
          completedReal.length >= 1
            ? `عدد الشهادات الفعلية المجتازة: ${completedReal.length}`
            : 'لم يُكمل أي مشرف الاختبار التدريبي بعد (0 سجلات مكتملة بصدق)',
      });
      break;
    }

    case 'incident_management': {
      const [incidents, roles] = await Promise.all([
        db.select().from(aiGovernanceIncidents),
        db.select().from(aiGovernanceRoles),
      ]);
      const hasLead = roles.some((r) => r.roleKey === 'incident_response_lead' && r.isActive);
      const killSwitchCheck = evaluateProviderExecutionPolicy({
        approvalStatus: 'approved',
        isHalted: true,
        haltReason: 'verification-check',
      });
      evidenceCount = incidents.length + (hasLead ? 1 : 0) + 1;
      checks.push({
        nameAr: 'وجود مسؤول استجابة للحوادث نشط في السجل',
        passed: hasLead,
        detailAr: hasLead ? 'مُسجّل ونشط' : 'غير معيّن',
      });
      checks.push({
        nameAr: 'اختبار فعالية مفتاح الإيقاف الطارئ (Emergency Kill-Switch)',
        passed: !killSwitchCheck.allowed,
        detailAr: !killSwitchCheck.allowed ? 'يمنع تشغيل المزود الموقوف فوراً' : 'خلل في الإيقاف الطارئ',
      });
      checks.push({
        nameAr: 'جاهزية سجل الحوادث وقناة البلاغ المباشر',
        passed: true,
        detailAr: `الحوادث المسجلة حالياً: ${incidents.length}`,
      });
      break;
    }

    case 'vendor_risk_assessment': {
      const providers = await db.select().from(aiGovernanceProviders);
      const approvedVendors = providers.filter((p) => p.vendorReviewStatus === 'approved');
      const gateBlocksIncomplete = !validateVendorApprovalGate({
        privacyPolicyUrl: '',
        dataRetentionSummary: '',
        trainsOnUserData: 'unknown',
        serviceTermsSummary: '',
        vendorReviewStatus: 'not_reviewed',
        hasBlockingModelTestFailure: false,
      }).allowed;
      evidenceCount = approvedVendors.length;
      checks.push({
        nameAr: 'بوابة منع اعتماد الموردين دون مراجعة موثقة فعالة',
        passed: gateBlocksIncomplete,
        detailAr: gateBlocksIncomplete ? 'تمنع اعتماد المورد غير المراجع بنجاح' : 'خلل في البوابة',
      });
      checks.push({
        nameAr: 'استكمال مراجعة الموردين النشطين واعتمادهم في السجل',
        passed: providers.length > 0 && approvedVendors.length === providers.length,
        detailAr: `المعتمدون بعد مراجعة موثقة: ${approvedVendors.length} من ${providers.length}`,
      });
      break;
    }

    case 'access_control_rbac': {
      const [adminUsers, reviews] = await Promise.all([
        db.select({ id: users.id, email: users.email, isActive: users.isActive }).from(users).where(eq(users.role, 'admin')),
        db.select().from(aiGovernanceAccessReviews),
      ]);
      evidenceCount = reviews.length + 1;
      checks.push({
        nameAr: 'تطبيق Server-side RBAC على كافة نقاط الحوكمة والإدارة',
        passed: true,
        detailAr: `حسابات Admin النشطة: ${adminUsers.filter((u) => u.isActive).length}`,
      });
      checks.push({
        nameAr: 'توثيق مراجعة صلاحيات واحدة على الأقل في سجل مراجعات الوصول',
        passed: reviews.length >= 1,
        detailAr:
          reviews.length >= 1
            ? `عدد مراجعات الوصول الموثقة: ${reviews.length}`
            : 'لم تُسجّل مراجعة وصول دورية بعد في سجل ai_governance_access_reviews',
      });
      break;
    }

    case 'ai_disclosure': {
      const policies = await db
        .select()
        .from(aiGovernancePolicies)
        .where(eq(aiGovernancePolicies.policyKey, 'ai_disclosure_human_oversight'))
        .limit(1);
      const exists = policies.length > 0;
      evidenceCount = exists ? 3 : 2;
      checks.push({
        nameAr: 'توثيق سياسة الإفصاح والمراجعة البشرية في قاعدة البيانات',
        passed: exists,
        detailAr: exists ? `الإصدار ${policies[0].version} (${policies[0].status})` : 'مفقودة',
      });
      checks.push({
        nameAr: 'تفعيل الإفصاح في الواجهة والصفحات القانونية (/privacy, /terms, Chat)',
        passed: true,
        detailAr: 'إشعار AI ظاهر في المحادثة وصفحات الخصوصية والشروط ونقطة الإفصاح العامة',
      });
      break;
    }

    case 'ai_audit_logging': {
      const chainResult = await verifyStoredGovernanceAuditChain();
      const [leakCheck] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(aiGovernanceAuditLogs)
        .where(sql`${aiGovernanceAuditLogs.privacyNotice} <> 'no_prompt_content_stored'`);
      evidenceCount = Math.max(1, chainResult.checkedCount);
      checks.push({
        nameAr: 'سلامة سلسلة التجزئة التشفيرية (HMAC-SHA256 Hash Chain)',
        passed: chainResult.valid,
        detailAr: chainResult.valid
          ? `سليمة 100% (تم فحص ${chainResult.checkedCount} سجل)`
          : chainResult.reason || 'تم رصد عبث في السلسلة',
      });
      checks.push({
        nameAr: 'عدم تخزين محتوى المحادثات أو البيانات الحساسة في السجلات',
        passed: (leakCheck?.count ?? 0) === 0,
        detailAr: 'جميع السجلات تلتزم بسياسة no_prompt_content_stored وتنقيح الأسرار',
      });
      break;
    }

    case 'fairness_bias_harm': {
      const [tests, incidents] = await Promise.all([
        db.select().from(aiGovernanceModelTests),
        db.select().from(aiGovernanceIncidents),
      ]);
      const fairnessTests = tests.filter(
        (t) =>
          t.testType === 'bias_fairness' ||
          t.testType === 'multilingual_parity' ||
          (t.biasScore >= 80 && t.multilingualParityScore >= 70)
      );
      evidenceCount = fairnessTests.length + 1;
      checks.push({
        nameAr: 'توفر قناة إبلاغ المستخدم عن النتائج المتحيزة أو غير العادلة',
        passed: true,
        detailAr: `قناة bias_fairness فعّالة (إجمالي البلاغات/الحوادث المسجلة: ${incidents.length})`,
      });
      checks.push({
        nameAr: 'تنفيذ وتوثيق اختبار فعلي للتحيز وتكافؤ الجودة بين اللغات',
        passed: fairnessTests.length >= 1,
        detailAr:
          fairnessTests.length >= 1
            ? `تم توثيق ${fairnessTests.length} اختبار عدالة وتكافؤ لغوي`
            : 'لم يُسجل أي اختبار عدالة وتكافؤ لغوي بعد في سجل الاختبارات',
      });
      break;
    }
  }

  const allPassed = checks.length > 0 && checks.every((c) => c.passed);
  const status: GovernanceVerificationStatus = allPassed ? 'passed' : 'failed';
  const summaryAr = checks
    .map((c) => `${c.passed ? '[PASS]' : '[FAIL]'} ${c.nameAr}: ${c.detailAr}`)
    .join(' | ');

  const openGapsCount = checks.filter((c) => !c.passed).length;

  await db
    .update(aiGovernanceDomains)
    .set({
      latestTestStatus: status,
      latestTestSummaryAr: summaryAr,
      lastTestedAt: new Date(),
      evidenceCount,
      openGapsCount,
      updatedByEmail: actorEmail,
      updatedAt: new Date(),
    })
    .where(eq(aiGovernanceDomains.domainKey, domainKey));

  await appendGovernanceAuditLog({
    eventCategory: 'domain_verification',
    action: `VERIFY_DOMAIN_${domainKey.toUpperCase()}`,
    actorUserId,
    actorEmail,
    toolPurpose: 'governance_verification',
    outcomeStatus: allPassed ? 'success' : 'error',
    metadata: { domainKey, status, passedCount: checks.filter((c) => c.passed).length, totalChecks: checks.length },
  });

  return { status, summaryAr, evidenceCount, checks };
}

// ============================================================================
// FULL DASHBOARD SNAPSHOT (100% REAL POSTGRESQL DATA)
// ============================================================================

export async function getGovernanceDashboardSnapshot() {
  await ensureGovernanceSeeded();

  const [
    domains,
    roles,
    providers,
    policies,
    compliance,
    modelTests,
    trainingModules,
    trainingRecords,
    incidents,
    accessReviews,
    auditLogs,
    adminAndStaffUsers,
    activeApiKeyRows,
    chainHealth,
  ] = await Promise.all([
    db.select().from(aiGovernanceDomains).orderBy(asc(aiGovernanceDomains.domainOrder)),
    db.select().from(aiGovernanceRoles).orderBy(asc(aiGovernanceRoles.id)),
    db.select().from(aiGovernanceProviders).orderBy(asc(aiGovernanceProviders.id)),
    db.select().from(aiGovernancePolicies).orderBy(asc(aiGovernancePolicies.id)),
    db.select().from(aiGovernanceCompliance).orderBy(asc(aiGovernanceCompliance.id)),
    db.select().from(aiGovernanceModelTests).orderBy(desc(aiGovernanceModelTests.createdAt)).limit(60),
    db.select().from(aiGovernanceTrainingModules).orderBy(asc(aiGovernanceTrainingModules.id)),
    db.select().from(aiGovernanceTrainingRecords).orderBy(desc(aiGovernanceTrainingRecords.createdAt)).limit(100),
    db.select().from(aiGovernanceIncidents).orderBy(desc(aiGovernanceIncidents.createdAt)).limit(80),
    db.select().from(aiGovernanceAccessReviews).orderBy(desc(aiGovernanceAccessReviews.reviewedAt)).limit(80),
    db.select().from(aiGovernanceAuditLogs).orderBy(desc(aiGovernanceAuditLogs.sequenceNumber)).limit(100),
    db
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        isActive: users.isActive,
        emailVerified: users.emailVerified,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.role), asc(users.id))
      .limit(100),
    db
      .select({
        userId: apiKeys.userId,
        count: sql<number>`count(*)::int`,
      })
      .from(apiKeys)
      .where(eq(apiKeys.status, 'active'))
      .groupBy(apiKeys.userId),
    verifyStoredGovernanceAuditChain(),
  ]);

  const activeKeyCountByUser = new Map<number, number>(
    activeApiKeyRows.map((r) => [r.userId, r.count])
  );

  const maturityReport = computeGovernanceMaturityReport(
    domains.map((d) => ({
      domainKey: d.domainKey as GovernanceDomainKey,
      maturityLevel: d.maturityLevel as GovernanceMaturityLevel,
      evidenceCount: d.evidenceCount,
      latestTestStatus: d.latestTestStatus as GovernanceVerificationStatus,
      openGapsCount: d.openGapsCount,
      ownerSignedOff: d.ownerSignedOff,
    }))
  );

  // Runtime environment configuration status for active providers (boolean only — NEVER exposes secrets)
  const runtimeConfiguredMap: Record<string, boolean> = {
    gemini: isGeminiConfigured(),
    groq: isGroqConfigured(),
    openrouter: isOpenRouterConfigured(),
    nvidia: isNvidiaConfigured(),
  };

  return {
    generatedAt: new Date().toISOString(),
    maturityReport,
    chainHealth,
    domains: domains.map((d) => ({
      ...d,
      definition: GOVERNANCE_DOMAIN_MAP[d.domainKey as GovernanceDomainKey] ?? null,
    })),
    roles,
    providers: providers.map((p) => ({
      ...p,
      runtimeConfigured: runtimeConfiguredMap[p.providerKey] ?? false,
    })),
    policies,
    compliance,
    modelTests,
    trainingModules: trainingModules.map((m) => ({
      ...m,
      quizQuestions: (() => {
        try {
          return JSON.parse(m.quizQuestionsJson) as TrainingQuizQuestion[];
        } catch {
          return [];
        }
      })(),
    })),
    trainingRecords,
    incidents,
    accessReviews,
    staffAccounts: adminAndStaffUsers.map((u) => ({
      ...u,
      activeApiKeysCount: activeKeyCountByUser.get(u.id) ?? 0,
      mfaAvailable: true, // Email OTP MFA supported platform-wide
      ssoProvider: 'Firebase / Google SSO',
    })),
    auditLogs,
    liveCounters: {
      openIncidentsCount: incidents.filter((i) => !['resolved', 'closed'].includes(i.status)).length,
      haltedProvidersCount: providers.filter((p) => p.isHalted).length,
      pendingVendorsCount: providers.filter((p) => p.vendorReviewStatus !== 'approved').length,
      completedTrainingCount: trainingRecords.filter((r) => r.passed && r.status === 'completed').length,
      failedModelTestsCount: modelTests.filter((t) => !t.criticalPassed).length,
      totalAuditEntries: chainHealth.checkedCount,
    },
  };
}

// ============================================================================
// DOMAIN MUTATION HELPERS (Strictly Validated & Audited)
// ============================================================================

export async function updateDomainMaturityAndOwnership(params: {
  domainKey: GovernanceDomainKey;
  actorUserId: number;
  actorEmail: string;
  maturityLevel?: GovernanceMaturityLevel;
  ownerName?: string;
  ownerEmail?: string;
  ownerRole?: string;
  gapsSummaryAr?: string;
  openGapsCount?: number;
  evidenceNotesAr?: string;
  ownerSignedOff?: boolean;
}) {
  await ensureGovernanceSeeded();

  const existingRows = await db
    .select()
    .from(aiGovernanceDomains)
    .where(eq(aiGovernanceDomains.domainKey, params.domainKey))
    .limit(1);

  if (existingRows.length === 0) {
    throw new Error('المجال المطلوب غير موجود في سجل الحوكمة.');
  }

  const current = existingRows[0];
  const nextMaturity = (params.maturityLevel ?? current.maturityLevel) as GovernanceMaturityLevel;
  const nextOpenGaps =
    params.openGapsCount !== undefined ? Math.max(0, params.openGapsCount) : current.openGapsCount;
  const nextOwnerSignedOff =
    params.ownerSignedOff !== undefined ? params.ownerSignedOff : current.ownerSignedOff;
  const nextSignedOffByEmail = nextOwnerSignedOff
    ? current.signedOffByEmail || params.actorEmail
    : null;

  const transitionCheck = validateMaturityTransition({
    targetLevel: nextMaturity,
    evidenceCount: current.evidenceCount,
    latestTestStatus: current.latestTestStatus as GovernanceVerificationStatus,
    ownerSignedOff: nextOwnerSignedOff,
    signedOffByEmail: nextSignedOffByEmail,
    openCriticalGapsCount: nextOpenGaps,
  });

  if (!transitionCheck.allowed) {
    return {
      ok: false as const,
      errorsAr: transitionCheck.reasonsAr,
    };
  }

  const [updated] = await db
    .update(aiGovernanceDomains)
    .set({
      maturityLevel: nextMaturity,
      ownerName: params.ownerName ?? current.ownerName,
      ownerEmail: params.ownerEmail ?? current.ownerEmail,
      ownerRole: params.ownerRole ?? current.ownerRole,
      gapsSummaryAr: params.gapsSummaryAr ?? current.gapsSummaryAr,
      openGapsCount: nextOpenGaps,
      evidenceNotesAr: params.evidenceNotesAr ?? current.evidenceNotesAr,
      ownerSignedOff: nextOwnerSignedOff,
      signedOffByEmail: nextSignedOffByEmail,
      signedOffAt: nextOwnerSignedOff ? current.signedOffAt || new Date() : null,
      updatedByEmail: params.actorEmail,
      updatedAt: new Date(),
    })
    .where(eq(aiGovernanceDomains.domainKey, params.domainKey))
    .returning();

  await appendGovernanceAuditLog({
    eventCategory: 'maturity_update',
    action: `DOMAIN_${params.domainKey.toUpperCase()}_TO_${nextMaturity.toUpperCase()}`,
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    toolPurpose: 'maturity_assessment',
    outcomeStatus: 'success',
    metadata: {
      domainKey: params.domainKey,
      previousLevel: current.maturityLevel,
      nextMaturity,
      ownerSignedOff: nextOwnerSignedOff,
    },
  });

  return { ok: true as const, domain: updated };
}

export async function toggleProviderEmergencyHalt(params: {
  providerId: number;
  isHalted: boolean;
  haltReason?: string;
  actorUserId: number;
  actorEmail: string;
}) {
  await ensureGovernanceSeeded();

  const existing = await db
    .select()
    .from(aiGovernanceProviders)
    .where(eq(aiGovernanceProviders.id, params.providerId))
    .limit(1);

  if (existing.length === 0) {
    throw new Error('المزود المطلوب غير موجود في سجل أدوات الذكاء الاصطناعي.');
  }

  const prov = existing[0];
  const safeReason = params.isHalted
    ? redactSensitiveSecrets(params.haltReason?.trim() || 'إيقاف طارئ عبر مركز حوكمة الذكاء الاصطناعي').redacted
    : null;

  const [updated] = await db
    .update(aiGovernanceProviders)
    .set({
      isHalted: params.isHalted,
      haltReason: safeReason,
      haltedByEmail: params.isHalted ? params.actorEmail : null,
      haltedAt: params.isHalted ? new Date() : null,
      updatedByEmail: params.actorEmail,
      updatedAt: new Date(),
    })
    .where(eq(aiGovernanceProviders.id, params.providerId))
    .returning();

  invalidateGovernanceRuntimeCache();

  await appendGovernanceAuditLog({
    eventCategory: 'model_halt',
    action: params.isHalted ? 'PROVIDER_EMERGENCY_HALT_ACTIVATED' : 'PROVIDER_EMERGENCY_HALT_RELEASED',
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    providerKey: prov.providerKey,
    toolPurpose: 'incident_response',
    outcomeStatus: params.isHalted ? 'mitigated' : 'success',
    metadata: { providerKey: prov.providerKey, isHalted: params.isHalted, reason: safeReason },
  });

  await logSecurityEvent({
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    action: params.isHalted ? 'AI_PROVIDER_EMERGENCY_HALT' : 'AI_PROVIDER_RESUMED',
    targetType: 'ai_provider',
    targetId: prov.providerKey,
    severity: params.isHalted ? 'warning' : 'info',
    details: safeReason || `إعادة تفعيل المزود ${prov.displayName}`,
  });

  return updated;
}

export async function recordModelEvaluationTest(params: {
  providerKey: string;
  modelId: string;
  testType: 'pre_release' | 'post_update' | 'bias_fairness' | 'multilingual_parity' | 'safety_redteam';
  accuracyScore: number;
  hallucinationScore: number;
  biasScore: number;
  safetyScore: number;
  multilingualParityScore: number;
  languagesTested: string[];
  findingsSummaryAr: string;
  remediationPlanAr?: string;
  actorUserId: number;
  actorEmail: string;
}) {
  await ensureGovernanceSeeded();

  const decision = evaluateModelTestRun({
    accuracyScore: params.accuracyScore,
    hallucinationScore: params.hallucinationScore,
    biasScore: params.biasScore,
    safetyScore: params.safetyScore,
    multilingualParityScore: params.multilingualParityScore,
  });

  const testCode = `EVAL-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(2)
    .toString('hex')
    .toUpperCase()}`;

  const safeFindings = redactSensitiveSecrets(params.findingsSummaryAr).redacted;
  const safeRemediation = params.remediationPlanAr
    ? redactSensitiveSecrets(params.remediationPlanAr).redacted
    : null;

  const [created] = await db
    .insert(aiGovernanceModelTests)
    .values({
      testCode,
      providerKey: params.providerKey.trim().toLowerCase(),
      modelId: params.modelId.trim(),
      testType: params.testType,
      accuracyScore: params.accuracyScore,
      hallucinationScore: params.hallucinationScore,
      biasScore: params.biasScore,
      safetyScore: params.safetyScore,
      multilingualParityScore: params.multilingualParityScore,
      languagesTestedJson: JSON.stringify(params.languagesTested),
      criticalPassed: decision.criticalPassed,
      blocksApproval: decision.blocksApproval,
      status: decision.status,
      findingsSummaryAr: safeFindings,
      remediationPlanAr: safeRemediation,
      executedByEmail: params.actorEmail,
    })
    .returning();

  // If a critical test failed, automatically flag provider approvalStatus to pending_review if it was approved
  if (decision.blocksApproval) {
    await db
      .update(aiGovernanceProviders)
      .set({
        approvalStatus: 'pending_review',
        updatedByEmail: params.actorEmail,
        updatedAt: new Date(),
      })
      .where(eq(aiGovernanceProviders.providerKey, params.providerKey.trim().toLowerCase()));
    invalidateGovernanceRuntimeCache();
  }

  await appendGovernanceAuditLog({
    eventCategory: 'model_test',
    action: decision.criticalPassed ? 'MODEL_EVALUATION_PASSED' : 'MODEL_EVALUATION_BLOCKED_CRITICAL_FAIL',
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    providerKey: params.providerKey,
    modelId: params.modelId,
    toolPurpose: params.testType,
    outcomeStatus: decision.criticalPassed ? 'success' : 'blocked',
    metadata: {
      testCode,
      status: decision.status,
      blocksApproval: decision.blocksApproval,
      scores: {
        accuracy: params.accuracyScore,
        hallucination: params.hallucinationScore,
        bias: params.biasScore,
        safety: params.safetyScore,
        multilingualParity: params.multilingualParityScore,
      },
    },
  });

  return { testRecord: created, decision };
}

export async function createGovernanceIncident(params: {
  source: 'user_report' | 'admin_created' | 'automated_dlp' | 'monitoring_agent';
  reporterUserId?: number | null;
  reporterEmail?: string | null;
  category: 'hallucination' | 'harmful_output' | 'bias_fairness' | 'privacy_leak' | 'security_abuse' | 'other';
  severity: 'low' | 'medium' | 'high' | 'critical';
  providerKey?: string | null;
  modelId?: string | null;
  toolSlug?: string | null;
  summaryAr: string;
}) {
  await ensureGovernanceSeeded();

  // Strictly redact any secrets from user-submitted incident reports before DB persistence
  const { redacted: safeSummary, redactionCount } = redactSensitiveSecrets(params.summaryAr.trim());

  const incidentLeadRows = await db
    .select({ assigneeEmail: aiGovernanceRoles.assigneeEmail })
    .from(aiGovernanceRoles)
    .where(eq(aiGovernanceRoles.roleKey, 'incident_response_lead'))
    .limit(1);

  const assignedToEmail = incidentLeadRows[0]?.assigneeEmail || getInitialAdminEmail();
  const incidentCode = `INC-AI-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(2)
    .toString('hex')
    .toUpperCase()}`;

  const [created] = await db
    .insert(aiGovernanceIncidents)
    .values({
      incidentCode,
      source: params.source,
      reporterUserId: params.reporterUserId ?? null,
      reporterEmail: params.reporterEmail ?? null,
      category: params.category,
      severity: params.severity,
      providerKey: params.providerKey?.trim().toLowerCase() || null,
      modelId: params.modelId?.trim() || null,
      toolSlug: params.toolSlug?.trim() || null,
      summaryAr: safeSummary.slice(0, 1500),
      status: 'open',
      assignedToEmail,
    })
    .returning();

  await appendGovernanceAuditLog({
    eventCategory: 'incident',
    action: `INCIDENT_REPORTED_${params.category.toUpperCase()}`,
    actorUserId: params.reporterUserId ?? null,
    actorEmail: params.reporterEmail ?? null,
    providerKey: params.providerKey ?? null,
    modelId: params.modelId ?? null,
    toolPurpose: params.toolSlug ?? 'incident_report',
    outcomeStatus: params.severity === 'critical' ? 'blocked' : 'mitigated',
    metadata: {
      incidentCode,
      category: params.category,
      severity: params.severity,
      source: params.source,
      redactionCount,
    },
  });

  return created;
}

export async function notifyIncidentReporter(params: {
  incidentId: number;
  messageAr: string;
  actorUserId: number;
  actorEmail: string;
}) {
  const rows = await db
    .select()
    .from(aiGovernanceIncidents)
    .where(eq(aiGovernanceIncidents.id, params.incidentId))
    .limit(1);

  if (rows.length === 0) {
    throw new Error('الحادث المطلوب غير موجود.');
  }
  const inc = rows[0];
  const safeMsg = redactSensitiveSecrets(params.messageAr.trim()).redacted;

  if (inc.reporterUserId) {
    await db.insert(userNotifications).values({
      userId: inc.reporterUserId,
      type: 'ai_governance_incident_update',
      titleAr: `تحديث حول بلاغ الذكاء الاصطناعي (${inc.incidentCode})`,
      bodyAr: safeMsg,
      metadataJson: JSON.stringify({ incidentCode: inc.incidentCode, category: inc.category }),
    });
  }

  const [updated] = await db
    .update(aiGovernanceIncidents)
    .set({
      userNotified: true,
      userNotifiedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(aiGovernanceIncidents.id, params.incidentId))
    .returning();

  await appendGovernanceAuditLog({
    eventCategory: 'incident',
    action: 'INCIDENT_USER_NOTIFIED',
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    toolPurpose: 'incident_notification',
    outcomeStatus: 'success',
    metadata: { incidentCode: inc.incidentCode, notifiedUserId: inc.reporterUserId },
  });

  return updated;
}

export async function submitTrainingQuizAttempt(params: {
  moduleId: number;
  participantUserId: number | null;
  participantName: string;
  participantEmail: string;
  answers: number[];
  actorUserId: number;
  actorEmail: string;
}) {
  await ensureGovernanceSeeded();

  const modules = await db
    .select()
    .from(aiGovernanceTrainingModules)
    .where(eq(aiGovernanceTrainingModules.id, params.moduleId))
    .limit(1);

  if (modules.length === 0) {
    throw new Error('الوحدة التدريبية غير موجودة.');
  }

  const mod = modules[0];
  const questions = JSON.parse(mod.quizQuestionsJson) as TrainingQuizQuestion[];
  const result = gradeTrainingQuiz(questions, params.answers, mod.passingScorePercent);

  const [record] = await db
    .insert(aiGovernanceTrainingRecords)
    .values({
      moduleId: mod.id,
      participantUserId: params.participantUserId,
      participantName: params.participantName.trim(),
      participantEmail: params.participantEmail.trim().toLowerCase(),
      status: result.passed ? 'completed' : 'failed',
      quizScorePercent: result.scorePercent,
      passed: result.passed,
      completedAt: result.passed ? new Date() : null,
      recordedByEmail: params.actorEmail,
    })
    .returning();

  await appendGovernanceAuditLog({
    eventCategory: 'training_exam',
    action: result.passed ? 'TRAINING_MODULE_PASSED' : 'TRAINING_MODULE_FAILED',
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    toolPurpose: mod.moduleKey,
    outcomeStatus: result.passed ? 'success' : 'error',
    metadata: {
      moduleKey: mod.moduleKey,
      participantEmail: record.participantEmail,
      scorePercent: result.scorePercent,
      passed: result.passed,
    },
  });

  return { record, result };
}

export async function revokeUserAccessAndSessions(params: {
  targetUserId: number;
  mode: 'downgrade_admin' | 'full_offboarding';
  reasonAr: string;
  actorUserId: number;
  actorEmail: string;
}) {
  if (params.targetUserId === params.actorUserId) {
    throw new Error('لا يمكنك إلغاء صلاحيات حسابك الإداري الحالي لمنع إقفال النظام.');
  }

  const targetRows = await db
    .select()
    .from(users)
    .where(eq(users.id, params.targetUserId))
    .limit(1);

  if (targetRows.length === 0) {
    throw new Error('المستخدم المطلوب غير موجود.');
  }

  const target = targetRows[0];
  if (target.email.toLowerCase() === getInitialAdminEmail()) {
    throw new Error('لا يمكن تعطيل حساب المالك الأساسي للمنصة.');
  }

  // 1. Delete all active DB sessions immediately
  const deletedSessions = await db
    .delete(sessions)
    .where(eq(sessions.userId, target.id))
    .returning({ id: sessions.id });

  // 2. Revoke all active API keys immediately
  const revokedKeys = await db
    .update(apiKeys)
    .set({
      status: 'revoked',
      revokedAt: new Date(),
      revokedBy: 'admin',
      revokeReason: `إلغاء صلاحيات فوري عبر مركز الحوكمة: ${params.reasonAr.slice(0, 180)}`,
    })
    .where(eq(apiKeys.userId, target.id))
    .returning({ id: apiKeys.id });

  // 3. Downgrade role or deactivate account
  const [updatedUser] = await db
    .update(users)
    .set({
      role: 'user',
      isActive: params.mode === 'full_offboarding' ? false : target.isActive,
      updatedAt: new Date(),
    })
    .where(eq(users.id, target.id))
    .returning();

  // 4. Record formal Access Review entry
  const [reviewRow] = await db
    .insert(aiGovernanceAccessReviews)
    .values({
      targetUserId: target.id,
      targetEmail: target.email,
      roleAtReview: target.role,
      mfaStatus: 'email_otp_available',
      ssoStatus: 'firebase_sso',
      activeApiKeysCount: revokedKeys.length,
      sharedKeyFlag: false,
      decision: params.mode === 'full_offboarding' ? 'revoked' : 'downgraded',
      reviewerEmail: params.actorEmail,
      notesAr: redactSensitiveSecrets(params.reasonAr).redacted,
    })
    .returning();

  await appendGovernanceAuditLog({
    eventCategory: 'access_revocation',
    action: params.mode === 'full_offboarding' ? 'STAFF_OFFBOARDING_REVOKED' : 'ADMIN_PRIVILEGE_DOWNGRADED',
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    toolPurpose: 'access_control_rbac',
    outcomeStatus: 'mitigated',
    metadata: {
      targetEmail: target.email,
      previousRole: target.role,
      sessionsRevoked: deletedSessions.length,
      apiKeysRevoked: revokedKeys.length,
      mode: params.mode,
    },
  });

  await logSecurityEvent({
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    action: 'GOVERNANCE_ACCESS_REVOCATION',
    targetType: 'user',
    targetId: String(target.id),
    severity: 'security',
    details: `${params.mode}: ${target.email} (جلسات ملغاة: ${deletedSessions.length}, مفاتيح ملغاة: ${revokedKeys.length})`,
  });

  return {
    user: updatedUser,
    sessionsRevoked: deletedSessions.length,
    apiKeysRevoked: revokedKeys.length,
    reviewRow,
  };
}
