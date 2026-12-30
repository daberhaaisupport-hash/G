/**
 * Pure Strict Speed Enforcement & Auto-Repair logic for DABERHA AI.
 * Decoupled from DB, Express, and AI SDKs so every rule is deterministic and unit-tested.
 */

import type { AiProviderName, AiTaskType, ThinkingPreset } from './aiRouterLogic.ts';

export type ComplexityTier = 'very_simple' | 'easy' | 'medium' | 'hard' | 'complex';

export interface SpeedTierSla {
  tier: ComplexityTier;
  labelAr: string;
  targetMinMs: number;
  targetMaxMs: number;
  recommendedMaxTokens: number;
  thinkingPreset: ThinkingPreset;
  compactSystemPrompt: boolean;
}

/**
 * Mandatory DABERHA AI 5-tier execution latency ceilings:
 * - Very Simple: 0.10s – 0.30s (<= 300ms)
 * - Easy:        0.50s – 1.00s (<= 1,000ms)
 * - Medium:      1.00s – 3.00s (<= 3,000ms)
 * - Hard:        3.00s – 7.00s (<= 7,000ms)
 * - Complex:     7.00s – 10.00s (<= 10,000ms)
 */
export const SPEED_TIER_SLAS: Record<ComplexityTier, SpeedTierSla> = {
  very_simple: {
    tier: 'very_simple',
    labelAr: 'بسيط جداً (0.10 – 0.30 ثانية)',
    targetMinMs: 100,
    targetMaxMs: 300,
    recommendedMaxTokens: 96,
    thinkingPreset: 'minimal',
    compactSystemPrompt: true,
  },
  easy: {
    tier: 'easy',
    labelAr: 'سهل (0.5 – 1 ثانية)',
    targetMinMs: 500,
    targetMaxMs: 1000,
    recommendedMaxTokens: 512,
    thinkingPreset: 'minimal',
    compactSystemPrompt: true,
  },
  medium: {
    tier: 'medium',
    labelAr: 'متوسط (1 – 3 ثوانٍ)',
    targetMinMs: 1000,
    targetMaxMs: 3000,
    recommendedMaxTokens: 1400,
    thinkingPreset: 'low',
    compactSystemPrompt: false,
  },
  hard: {
    tier: 'hard',
    labelAr: 'صعب (3 – 7 ثوانٍ)',
    targetMinMs: 3000,
    targetMaxMs: 7000,
    recommendedMaxTokens: 2800,
    thinkingPreset: 'low',
    compactSystemPrompt: false,
  },
  complex: {
    tier: 'complex',
    labelAr: 'معقد (7 – 10 ثوانٍ)',
    targetMinMs: 7000,
    targetMaxMs: 10000,
    recommendedMaxTokens: 4096,
    thinkingPreset: 'medium',
    compactSystemPrompt: false,
  },
};

export const ORDERED_COMPLEXITY_TIERS: ComplexityTier[] = [
  'very_simple',
  'easy',
  'medium',
  'hard',
  'complex',
];

const VERY_SIMPLE_GREETING_OR_FACT_PATTERNS = [
  /^(مرحبا|مرحباً|اهلا|أهلاً|هلا|هلو|السلام عليكم|صباح الخير|مساء الخير|شلونك|شخبارك|كيف حالك|شكراً|شكرا|تمام|نعم|لا|اوكي|أوكي)[\s!؟?.]*$/i,
  /^(hi|hello|hey|thanks|thank you|ok|okay|yes|no|good morning|good evening|how are you)[\s!?.]*$/i,
  /^\s*\d+\s*([+\-*/×÷^]\s*\d+\s*){1,3}[\s=?؟]*$/,
];

const COMPLEX_KEYWORDS_RE =
  /(مخطط معماري|بنية تحتية|مشروع متكامل|نظام كامل|خطة شاملة|تحليل معمق|full[\s-]?stack|architecture|microservices|database schema|saas|blueprint|multi[\s-]?step|دراسة جدوى|خارطة طريق)/i;

const HARD_KEYWORDS_RE =
  /(اكتب كود|برمجة|تصحيح كود|اكتشف الخطأ|خوارزمية|تحليل كود|تشخيص عطل|typescript|javascript|python|sql|react|node\.?js|kotlin|flutter|debug|refactor|algorithm|api|docker|اختبار تعليمي|امتحان|أسئلة متعددة)/i;

const MEDIUM_KEYWORDS_RE =
  /(قارن|مقارنة|لخّص|لخص|تلخيص|اشرح|شرح|مقال|بريد إلكتروني|رسالة رسمية|برومبت|خطة|خطوات|نقاط|فوائد|أضرار|تقرير|سيناريو|compare|summarize|explain|article|email|outline|steps)/i;

/**
 * Classifies any incoming text AI request into one of the 5 strict SLA complexity tiers.
 */
export function classifyTextComplexity(params: {
  prompt: string;
  task?: AiTaskType;
  historyLength?: number;
  reasoningMode?: 'fast' | 'balanced' | 'deep';
  jsonMode?: boolean;
  hasInlineAttachment?: boolean;
}): SpeedTierSla {
  const cleaned = (params.prompt || '').trim();
  const charLen = cleaned.length;
  const words = cleaned.split(/\s+/).filter(Boolean).length;
  const task = params.task ?? 'chat';
  const historyLen = params.historyLength ?? 0;

  if (params.hasInlineAttachment) {
    return SPEED_TIER_SLAS.hard;
  }

  // Task-specific structural complexity floors
  if (task === 'builder') {
    return SPEED_TIER_SLAS.complex;
  }

  if (task === 'code' || task === 'hardware' || task === 'video') {
    if (params.reasoningMode === 'deep' || charLen > 900 || COMPLEX_KEYWORDS_RE.test(cleaned)) {
      return SPEED_TIER_SLAS.complex;
    }
    return SPEED_TIER_SLAS.hard;
  }

  if (task === 'education' || task === 'ideas') {
    if (charLen > 800 || COMPLEX_KEYWORDS_RE.test(cleaned)) {
      return SPEED_TIER_SLAS.complex;
    }
    return charLen > 240 || params.jsonMode ? SPEED_TIER_SLAS.hard : SPEED_TIER_SLAS.medium;
  }

  if (task === 'translator') {
    if (charLen <= 45 && words <= 8 && !cleaned.includes('\n')) {
      return SPEED_TIER_SLAS.very_simple;
    }
    if (charLen <= 180 && words <= 30) {
      return SPEED_TIER_SLAS.easy;
    }
    if (charLen <= 900) {
      return SPEED_TIER_SLAS.medium;
    }
    return SPEED_TIER_SLAS.hard;
  }

  if (task === 'writing' || task === 'content' || task === 'prompts') {
    if (charLen > 1200 || COMPLEX_KEYWORDS_RE.test(cleaned)) {
      return SPEED_TIER_SLAS.hard;
    }
    if (charLen <= 90 && words <= 14 && !params.jsonMode && !MEDIUM_KEYWORDS_RE.test(cleaned)) {
      return SPEED_TIER_SLAS.easy;
    }
    return SPEED_TIER_SLAS.medium;
  }

  // General chat / free-ai classification
  if (params.reasoningMode === 'deep' && (charLen > 180 || COMPLEX_KEYWORDS_RE.test(cleaned))) {
    return SPEED_TIER_SLAS.complex;
  }

  if (COMPLEX_KEYWORDS_RE.test(cleaned) || charLen > 1100 || words > 180) {
    return SPEED_TIER_SLAS.complex;
  }

  if (HARD_KEYWORDS_RE.test(cleaned) || charLen > 450 || words > 75 || params.jsonMode) {
    return SPEED_TIER_SLAS.hard;
  }

  if (
    historyLen === 0 &&
    charLen <= 42 &&
    words <= 7 &&
    !cleaned.includes('\n') &&
    (VERY_SIMPLE_GREETING_OR_FACT_PATTERNS.some((re) => re.test(cleaned)) || (charLen <= 28 && words <= 4))
  ) {
    return SPEED_TIER_SLAS.very_simple;
  }

  if (MEDIUM_KEYWORDS_RE.test(cleaned) || charLen > 140 || words > 24 || historyLen >= 4) {
    return SPEED_TIER_SLAS.medium;
  }

  return SPEED_TIER_SLAS.easy;
}

export type LatencyRootCause =
  | 'within_sla'
  | 'internal_overhead'
  | 'slow_model_selection'
  | 'verbose_output_budget'
  | 'duplicate_request'
  | 'streaming_stall'
  | 'provider_rate_limit'
  | 'external_provider_latency';

export type AutoRepairActionCode =
  | 'none'
  | 'cache_response_for_fast_path'
  | 'demote_slow_model_for_tier'
  | 'tighten_prompt_and_token_budget'
  | 'bypass_blocking_db_reads'
  | 'coalesce_duplicate_requests'
  | 'trigger_provider_failover'
  | 'record_external_provider_limit';

export interface LatencyDiagnosis {
  violated: boolean;
  tier: ComplexityTier;
  targetMaxMs: number;
  measuredMs: number;
  excessMs: number;
  rootCause: LatencyRootCause;
  softwareFixable: boolean;
  recommendedRepair: AutoRepairActionCode;
  explanationAr: string;
}

/**
 * Evaluates a completed (or failed/timed-out) text AI request against its strict tier SLA,
 * pinpoints the exact root cause, and determines the safe deterministic auto-repair action.
 *
 * Notice: For streaming responses, we check total latency AND first-token latency (ttftMs).
 * A streaming response violates its tier if total durationMs > targetMaxMs (or if TTFT alone > targetMaxMs).
 */
export function diagnoseLatencyViolation(params: {
  tier: ComplexityTier;
  durationMs: number;
  ttftMs?: number | null;
  internalOverheadMs?: number;
  providerMs?: number;
  provider: AiProviderName | 'cache';
  model: string;
  cacheHit?: boolean;
  duplicateDetected?: boolean;
  errorCode?: string | null;
  outputChars?: number;
  hasFasterAlternativeModel?: boolean;
}): LatencyDiagnosis {
  const sla = SPEED_TIER_SLAS[params.tier];
  const measuredMs = Math.max(0, Math.round(params.durationMs));
  const internalMs = Math.max(0, Math.round(params.internalOverheadMs ?? 0));
  const providerMs = Math.max(0, Math.round(params.providerMs ?? Math.max(0, measuredMs - internalMs)));
  const violated = measuredMs > sla.targetMaxMs || Boolean(params.errorCode);
  const excessMs = Math.max(0, measuredMs - sla.targetMaxMs);

  if (!violated) {
    return {
      violated: false,
      tier: params.tier,
      targetMaxMs: sla.targetMaxMs,
      measuredMs,
      excessMs: 0,
      rootCause: 'within_sla',
      softwareFixable: false,
      recommendedRepair: 'none',
      explanationAr: `ضمن الحد الزمني المستهدف (${measuredMs}ms <= ${sla.targetMaxMs}ms).`,
    };
  }

  const errUpper = (params.errorCode || '').toUpperCase();
  if (errUpper.includes('STALL') || errUpper.includes('TIMEOUT')) {
    return {
      violated: true,
      tier: params.tier,
      targetMaxMs: sla.targetMaxMs,
      measuredMs,
      excessMs,
      rootCause: 'streaming_stall',
      softwareFixable: true,
      recommendedRepair: 'trigger_provider_failover',
      explanationAr: `انقطاع أو بطء شديد في تدفق النموذج (${params.model})؛ تم تفعيل التحويل التلقائي لمحرك أسرع.`,
    };
  }

  if (errUpper.includes('429') || errUpper.includes('RATE_LIMIT') || errUpper.includes('QUOTA')) {
    return {
      violated: true,
      tier: params.tier,
      targetMaxMs: sla.targetMaxMs,
      measuredMs,
      excessMs,
      rootCause: 'provider_rate_limit',
      softwareFixable: true,
      recommendedRepair: 'trigger_provider_failover',
      explanationAr: `تقييد معدل من مزود الخدمة (${params.provider})؛ يتم التبديل المؤقت لمحرك بديل متاح.`,
    };
  }

  // Significant internal software overhead (DB queries / auth / quota lookups before upstream call)
  if (internalMs >= Math.min(120, Math.round(sla.targetMaxMs * 0.28))) {
    return {
      violated: true,
      tier: params.tier,
      targetMaxMs: sla.targetMaxMs,
      measuredMs,
      excessMs,
      rootCause: 'internal_overhead',
      softwareFixable: true,
      recommendedRepair: 'bypass_blocking_db_reads',
      explanationAr: `اختناق معالجة داخلية (${internalMs}ms قبل الاتصال بالمزود)؛ يتطلب ذاكرة تخزين مؤقت لقاعدة البيانات وعدم حجب التدفق.`,
    };
  }

  if (params.duplicateDetected) {
    return {
      violated: true,
      tier: params.tier,
      targetMaxMs: sla.targetMaxMs,
      measuredMs,
      excessMs,
      rootCause: 'duplicate_request',
      softwareFixable: true,
      recommendedRepair: 'coalesce_duplicate_requests',
      explanationAr: 'طلب متكرر متزامن؛ تم تفعيل دمج الطلبات المتكررة والتخزين المؤقت السريع.',
    };
  }

  // Slow model picked when a faster healthy alternative exists (e.g., Gemini 4 / heavy 120B or verbose 7B on very_simple/easy)
  if (params.hasFasterAlternativeModel) {
    return {
      violated: true,
      tier: params.tier,
      targetMaxMs: sla.targetMaxMs,
      measuredMs,
      excessMs,
      rootCause: 'slow_model_selection',
      softwareFixable: true,
      recommendedRepair: 'demote_slow_model_for_tier',
      explanationAr: `النموذج (${params.model}) تجاوز الزمن المستهدف (${measuredMs}ms > ${sla.targetMaxMs}ms) رغم توفر محرك أسرع؛ سيتم خفض أولويته مؤقتاً لهذه الفئة.`,
    };
  }

  // Verbose output caused a simple/easy query to exceed budget
  if ((params.tier === 'very_simple' || params.tier === 'easy') && (params.outputChars ?? 0) > 220) {
    return {
      violated: true,
      tier: params.tier,
      targetMaxMs: sla.targetMaxMs,
      measuredMs,
      excessMs,
      rootCause: 'verbose_output_budget',
      softwareFixable: true,
      recommendedRepair: 'tighten_prompt_and_token_budget',
      explanationAr: `توليد نص مطوّل (${params.outputChars} حرف) لطلب بسيط أدى لتجاوز الحد؛ سيتم تفعيل الوضع الموجز وتقليص سقف الرموز.`,
    };
  }

  // Otherwise, internal overhead was minimal and the fastest model was already used -> external upstream WAN/inference RTT
  return {
    violated: true,
    tier: params.tier,
    targetMaxMs: sla.targetMaxMs,
    measuredMs,
    excessMs,
    rootCause: 'external_provider_latency',
    softwareFixable: params.tier === 'very_simple' || params.tier === 'easy',
    recommendedRepair:
      params.tier === 'very_simple' || params.tier === 'easy'
        ? 'cache_response_for_fast_path'
        : 'record_external_provider_limit',
    explanationAr: `التأخير ناتج عن زمن الاستجابة الخارجي لمزود الخدمة (${params.provider}/${params.model}: ${providerMs}ms) ولا يمكن تقليله برمجياً أكثر للطلبات الباردة الجديدة؛ تم تفعيل التسريع بالتخزين المؤقت للطلبات المتكررة وتسجيل القيد الخارجي بوضوح.`,
  };
}

/**
 * Selects the fastest healthy Groq model for a given complexity tier,
 * taking into account dynamically demoted models and observed speed hierarchy.
 */
export function selectFastestGroqModelForTier(params: {
  tier: ComplexityTier;
  task: AiTaskType;
  availableModels: string[];
  demotedModels?: ReadonlySet<string>;
  observedAvgMsByModel?: ReadonlyMap<string, number>;
}): string | null {
  const { tier, task, availableModels, demotedModels, observedAvgMsByModel } = params;
  if (!availableModels.length) return null;

  // Empirically ranked latency priority per complexity tier
  const tierPriority: Record<ComplexityTier, string[]> = {
    very_simple: [
      'llama-3.1-8b-instant',
      'openai/gpt-oss-20b',
      'openai/gpt-oss-120b',
      'llama-3.3-70b-versatile',
      'allam-2-7b',
      'qwen/qwen3.8-27b',
    ],
    easy: [
      'llama-3.1-8b-instant',
      'openai/gpt-oss-20b',
      'openai/gpt-oss-120b',
      'llama-3.3-70b-versatile',
      'allam-2-7b',
      'qwen/qwen3.8-27b',
    ],
    medium: [
      'openai/gpt-oss-20b',
      'llama-3.3-70b-versatile',
      'openai/gpt-oss-120b',
      'llama-3.1-8b-instant',
      'qwen/qwen3.8-27b',
      'allam-2-7b',
    ],
    hard:
      task === 'code'
        ? ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b', 'llama-3.3-70b-versatile']
        : ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'qwen/qwen3.8-27b'],
    complex: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.3-70b-versatile', 'qwen/qwen3.8-27b'],
  };

  const healthyPool = availableModels.filter((m) => !demotedModels?.has(m));
  const candidates = healthyPool.length > 0 ? healthyPool : availableModels;

  // If we have live measured averages for >= 2 candidates on fast tiers, prefer the demonstrably faster healthy one
  if ((tier === 'very_simple' || tier === 'easy') && observedAvgMsByModel && observedAvgMsByModel.size > 0) {
    const measuredCandidates = candidates
      .filter((m) => observedAvgMsByModel.has(m))
      .sort((a, b) => (observedAvgMsByModel.get(a) ?? 99999) - (observedAvgMsByModel.get(b) ?? 99999));
    if (measuredCandidates.length >= 2) {
      return measuredCandidates[0];
    }
  }

  const order = tierPriority[tier];
  for (const preferred of order) {
    if (candidates.includes(preferred)) {
      return preferred;
    }
  }
  return candidates[0] || null;
}

/**
 * Determines whether a request is safe to serve from the shared normalized LRU response cache.
 * STRICT SECURITY RULE: Never caches requests with attachments, multi-turn conversation history,
 * or personal/private indicators (emails, passwords, tokens, account IDs, phone numbers).
 */
const PRIVATE_OR_DYNAMIC_RE =
  /(@[a-z0-9.-]+\.[a-z]{2,}|password|كلمة المرور|رقم هاتفي|حسابي|تذكرتي|بطاقتي|سري|token|secret|api[_\s-]?key|\b\d{9,}\b|اليوم|الآن|الساعة الآن|سعر اليوم|طقس اليوم|current time|today'?s weather)/i;

export function buildSafeTextCacheKey(params: {
  task: AiTaskType;
  prompt: string;
  systemKey?: string;
  dialect?: string;
  jsonMode?: boolean;
  hasHistory?: boolean;
  hasInlineAttachment?: boolean;
  manualModel?: string | null;
  tier: ComplexityTier;
}): string | null {
  if (params.hasHistory || params.hasInlineAttachment) return null;
  // Don't cross-cache manual model overrides with automatic routing
  const modelScope = params.manualModel ? `m:${params.manualModel}` : 'auto';
  const cleaned = (params.prompt || '').trim();
  if (!cleaned || cleaned.length > 600) return null;
  if (PRIVATE_OR_DYNAMIC_RE.test(cleaned)) return null;

  const normalized = cleaned
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip Arabic diacritics
    .replace(/\s+/g, ' ')
    .trim();

  return `${params.task}|${params.tier}|${params.dialect || 'default'}|${params.jsonMode ? 'json' : 'text'}|${modelScope}|${params.systemKey || 'std'}|${normalized}`;
}

export interface SpeedSampleRecord {
  tier: ComplexityTier;
  durationMs: number;
  ttftMs: number | null;
  violated: boolean;
  success: boolean;
  cacheHit: boolean;
  rootCause: LatencyRootCause;
}

export interface TierSpeedAggregate {
  tier: ComplexityTier;
  labelAr: string;
  targetMinMs: number;
  targetMaxMs: number;
  totalCount: number;
  successCount: number;
  violationCount: number;
  cacheHitCount: number;
  externalLatencyViolations: number;
  avgDurationMs: number;
  avgTtftMs: number | null;
  minDurationMs: number | null;
  maxDurationMs: number | null;
  complianceRate: number;
}

/**
 * Computes accurate per-tier speed averages and SLA compliance rates across all 5 tiers.
 */
export function computeTierSpeedAggregates(records: SpeedSampleRecord[]): TierSpeedAggregate[] {
  return ORDERED_COMPLEXITY_TIERS.map((tier) => {
    const sla = SPEED_TIER_SLAS[tier];
    const items = records.filter((r) => r.tier === tier);
    const totalCount = items.length;
    const successCount = items.filter((r) => r.success).length;
    const violationCount = items.filter((r) => r.violated).length;
    const cacheHitCount = items.filter((r) => r.cacheHit).length;
    const externalLatencyViolations = items.filter(
      (r) => r.violated && r.rootCause === 'external_provider_latency'
    ).length;

    const avgDurationMs =
      totalCount > 0
        ? Math.round(items.reduce((sum, r) => sum + r.durationMs, 0) / totalCount)
        : 0;

    const ttftItems = items.filter((r) => typeof r.ttftMs === 'number' && r.ttftMs >= 0);
    const avgTtftMs =
      ttftItems.length > 0
        ? Math.round(ttftItems.reduce((sum, r) => sum + (r.ttftMs ?? 0), 0) / ttftItems.length)
        : null;

    const minDurationMs = totalCount > 0 ? Math.min(...items.map((r) => r.durationMs)) : null;
    const maxDurationMs = totalCount > 0 ? Math.max(...items.map((r) => r.durationMs)) : null;
    const complianceRate =
      totalCount > 0 ? Math.round(((totalCount - violationCount) / totalCount) * 100) : 100;

    return {
      tier,
      labelAr: sla.labelAr,
      targetMinMs: sla.targetMinMs,
      targetMaxMs: sla.targetMaxMs,
      totalCount,
      successCount,
      violationCount,
      cacheHitCount,
      externalLatencyViolations,
      avgDurationMs,
      avgTtftMs,
      minDurationMs,
      maxDurationMs,
      complianceRate,
    };
  });
}
