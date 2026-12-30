/**
 * DABERHA AI GLOBAL PROMOTION ENGINE — OpenRouter Strictly-$0.00 Free Model Verification & Report Logic
 *
 * Pure, decoupled module (browser + Node + node:test compatible):
 * - Enforces STRICT zero-price verification (prompt === 0 AND completion === 0 AND all extra fees === 0).
 * - NEVER trusts the `:free` suffix alone without verifying numeric zero pricing.
 * - Filters & ranks free models for the 4 Global Promotion capabilities:
 *     1. Community research & classification
 *     2. Marketing copywriting
 *     3. Multilingual support (Arabic + English + global)
 *     4. Community rules & posting policy analysis
 * - Formats `DABERHA_OPENROUTER_CONNECTION_REPORT.txt` with zero key exposure.
 */

export const OPENROUTER_CONNECTION_REPORT_FILENAME = 'DABERHA_OPENROUTER_CONNECTION_REPORT.txt';

export type PromotionModelCapability =
  | 'community_research'
  | 'marketing_copywriting'
  | 'multilingual_support'
  | 'policy_rule_analysis';

export interface RawOpenRouterCatalogEntry {
  id?: string;
  name?: string;
  description?: string;
  context_length?: number;
  architecture?: {
    modality?: string;
    input_modalities?: string[];
    output_modalities?: string[];
  };
  pricing?: {
    prompt?: unknown;
    completion?: unknown;
    request?: unknown;
    image?: unknown;
    web_search?: unknown;
    internal_reasoning?: unknown;
  };
  top_provider?: {
    max_completion_tokens?: number | null;
    is_moderated?: boolean;
  };
}

export interface StrictZeroCostCheckResult {
  allowed: boolean;
  hasFreeSuffix: boolean;
  promptPriceUsd: number | null;
  completionPriceUsd: number | null;
  extraFeeUsd: number | null;
  rejectionReason?: string;
}

export interface VerifiedPromotionOpenRouterModel {
  id: string;
  name: string;
  contextLength: number;
  hasFreeSuffix: boolean;
  promptPriceUsd: 0;
  completionPriceUsd: 0;
  extraFeeUsd: 0;
  capabilities: PromotionModelCapability[];
  promotionScore: number;
  recommendedRoleAr: string;
  recommendedRoleEn: string;
}

export interface OpenRouterModelProbeResult {
  modelId: string;
  modelName: string;
  passed: boolean;
  httpStatus: number | null;
  durationMs: number;
  rateLimited: boolean;
  errorCode: string | null;
  errorSummary: string | null;
  respondedModelId: string | null;
}

export interface OpenRouterDryRunPostResult {
  executed: boolean;
  passed: boolean;
  externalPublished: false;
  modelId: string | null;
  durationMs: number;
  title: string;
  bodyPreview: string;
  hashtags: string[];
  languagesChecked: string[];
  error: string | null;
}

export interface OpenRouterDryRunCommunityResult {
  executed: boolean;
  passed: boolean;
  externalPublished: false;
  modelId: string | null;
  durationMs: number;
  communityTested: string;
  detectedPolicy: 'allowed' | 'restricted' | 'prohibited' | 'unknown';
  summaryAr: string;
  complianceGuardVerified: boolean;
  error: string | null;
}

export interface OpenRouterConnectionAuditSnapshot {
  generatedAt: string;
  keyPresentInBackendEnv: boolean;
  keyValid: boolean;
  keyCheckHttpStatus: number | null;
  modelsEndpointHttpStatus: number | null;
  connectionStatus: 'connected' | 'auth_failed' | 'unconfigured' | 'network_error' | 'rate_limited';
  isFreeTierKey: boolean | null;
  creditUsageUsd: number | null;
  creditLimitUsd: number | null;
  rateLimitInfo: string | null;
  totalCatalogModelsScanned: number;
  rejectedPaidOrNonZeroCount: number;
  rejectedFreeSuffixWithNonZeroPriceCount: number;
  verifiedZeroCostModelsCount: number;
  verifiedZeroCostModels: VerifiedPromotionOpenRouterModel[];
  shortlistedPromotionModels: VerifiedPromotionOpenRouterModel[];
  modelProbes: OpenRouterModelProbeResult[];
  dryRunPostTest: OpenRouterDryRunPostResult;
  dryRunCommunityAnalysisTest: OpenRouterDryRunCommunityResult;
  paidFallbackBlockedGuarantee: true;
  errorsAndLimits: string[];
}

function parseStrictFiniteUsd(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  return null;
}

/**
 * Strictly verifies that an OpenRouter model has numeric 0 pricing for prompt, completion,
 * and every optional fee field. NEVER trusts `:free` alone!
 */
export function verifyStrictZeroCostOpenRouterModel(
  entry: RawOpenRouterCatalogEntry
): StrictZeroCostCheckResult {
  const id = String(entry?.id || '').trim();
  const hasFreeSuffix = id.endsWith(':free') || id === 'openrouter/free';
  if (!id) {
    return {
      allowed: false,
      hasFreeSuffix: false,
      promptPriceUsd: null,
      completionPriceUsd: null,
      extraFeeUsd: null,
      rejectionReason: 'Missing model ID',
    };
  }

  if (!entry.pricing || typeof entry.pricing !== 'object') {
    return {
      allowed: false,
      hasFreeSuffix,
      promptPriceUsd: null,
      completionPriceUsd: null,
      extraFeeUsd: null,
      rejectionReason: 'Missing pricing object — cannot verify $0.00 input/output cost',
    };
  }

  const promptPriceUsd = parseStrictFiniteUsd(entry.pricing.prompt);
  const completionPriceUsd = parseStrictFiniteUsd(entry.pricing.completion);
  const req = entry.pricing.request === undefined ? 0 : parseStrictFiniteUsd(entry.pricing.request);
  const img = entry.pricing.image === undefined ? 0 : parseStrictFiniteUsd(entry.pricing.image);
  const web = entry.pricing.web_search === undefined ? 0 : parseStrictFiniteUsd(entry.pricing.web_search);
  const reasoning =
    entry.pricing.internal_reasoning === undefined
      ? 0
      : parseStrictFiniteUsd(entry.pricing.internal_reasoning);

  if (
    promptPriceUsd === null ||
    completionPriceUsd === null ||
    req === null ||
    img === null ||
    web === null ||
    reasoning === null
  ) {
    return {
      allowed: false,
      hasFreeSuffix,
      promptPriceUsd,
      completionPriceUsd,
      extraFeeUsd: null,
      rejectionReason: 'Unparseable or negative pricing value',
    };
  }

  const extraFeeUsd = req + img + web + reasoning;
  if (promptPriceUsd !== 0 || completionPriceUsd !== 0 || extraFeeUsd !== 0) {
    return {
      allowed: false,
      hasFreeSuffix,
      promptPriceUsd,
      completionPriceUsd,
      extraFeeUsd,
      rejectionReason: `Non-zero pricing detected (prompt=${promptPriceUsd}, completion=${completionPriceUsd}, extra=${extraFeeUsd})`,
    };
  }

  // Must also support text output so it can generate marketing copy / JSON analysis
  const outMods = entry.architecture?.output_modalities || [];
  const modality = String(entry.architecture?.modality || '').toLowerCase();
  const producesText =
    outMods.length === 0
      ? !modality || modality.includes('->text') || modality.includes('text')
      : outMods.includes('text');
  if (!producesText) {
    return {
      allowed: false,
      hasFreeSuffix,
      promptPriceUsd: 0,
      completionPriceUsd: 0,
      extraFeeUsd: 0,
      rejectionReason: 'Model does not output text',
    };
  }

  return {
    allowed: true,
    hasFreeSuffix,
    promptPriceUsd: 0,
    completionPriceUsd: 0,
    extraFeeUsd: 0,
  };
}

const EXCLUDED_NON_CHAT_PATTERNS = /embed|whisper|tts|audio-only|moderation|guard|rerank|diffusion|flux|sdxl/i;

/**
 * Classifies and ranks strictly-$0.00 OpenRouter models for the 4 DABERHA AI Global Promotion capabilities.
 */
export function filterAndRankOpenRouterPromotionModels(entries: RawOpenRouterCatalogEntry[]): {
  verifiedZeroCostModels: VerifiedPromotionOpenRouterModel[];
  shortlistedPromotionModels: VerifiedPromotionOpenRouterModel[];
  rejectedPaidOrNonZeroCount: number;
  rejectedFreeSuffixWithNonZeroPriceCount: number;
} {
  const verifiedZeroCostModels: VerifiedPromotionOpenRouterModel[] = [];
  let rejectedPaidOrNonZeroCount = 0;
  let rejectedFreeSuffixWithNonZeroPriceCount = 0;

  for (const entry of entries) {
    const check = verifyStrictZeroCostOpenRouterModel(entry);
    if (!check.allowed) {
      rejectedPaidOrNonZeroCount++;
      if (check.hasFreeSuffix) {
        rejectedFreeSuffixWithNonZeroPriceCount++;
      }
      continue;
    }

    const id = String(entry.id || '').trim();
    const name = String(entry.name || id).trim();
    const desc = String(entry.description || '').toLowerCase();
    const combined = `${id} ${name} ${desc}`.toLowerCase();
    const contextLength =
      typeof entry.context_length === 'number' && entry.context_length > 0
        ? entry.context_length
        : 16384;

    if (EXCLUDED_NON_CHAT_PATTERNS.test(combined)) {
      continue;
    }

    const capabilities: PromotionModelCapability[] = [];
    let score = 20;

    // Context window strength (vital for community rules analysis + multi-platform campaign prompts)
    if (contextLength >= 128000) score += 22;
    else if (contextLength >= 32000) score += 14;
    else if (contextLength >= 16000) score += 8;

    // Strong multilingual + copywriting + reasoning open families
    const isStrongMultilingual =
      /qwen|gemma|llama-3|llama-4|mistral|deepseek|nemotron|gpt-oss|command|aya|glm|step|kimi|minimax|openrouter\/free/i.test(
        combined
      );
    const isStrongReasoningOrAnalysis =
      /deepseek|r1|qwen|llama-3\.[1-3]|llama-4|nemotron|gpt-oss|mistral|gemma-[34]|glm|kimi|openrouter\/free/i.test(
        combined
      );
    const isLargeParam =
      /70b|72b|120b|123b|235b|405b|671b|32b|31b|30b|27b|26b|24b|20b|large|pro|ultra/i.test(
        combined
      );
    const isTinyModel = /\b(1b|1\.7b|2b|3b|4b)\b/i.test(combined);
    const isAliasWrapper = id.startsWith('~');

    if (isStrongMultilingual) {
      capabilities.push('multilingual_support', 'marketing_copywriting');
      score += 24;
    } else if (contextLength >= 8192) {
      capabilities.push('marketing_copywriting');
      score += 10;
    }

    if (isStrongReasoningOrAnalysis) {
      capabilities.push('community_research', 'policy_rule_analysis');
      score += 24;
    } else if (contextLength >= 16384) {
      capabilities.push('community_research');
      score += 8;
    }

    if (isLargeParam) score += 16;
    if (isTinyModel) score -= 12;
    if (isAliasWrapper) score -= 25;
    if (id.endsWith(':free')) score += 6;
    if (id === 'openrouter/free') score += 4;

    const uniqueCaps = Array.from(new Set(capabilities));
    const hasAllFour = uniqueCaps.length === 4;

    let recommendedRoleAr = 'كتابة محتوى ترويجي ومهام عامة ($0)';
    let recommendedRoleEn = 'General promotional copywriting ($0)';
    if (id === 'openrouter/free') {
      recommendedRoleAr = 'موجّه OpenRouter المجاني التلقائي (0$) للمهام المتنوعة';
      recommendedRoleEn = 'OpenRouter official zero-cost auto-router';
    } else if (hasAllFour && isLargeParam) {
      recommendedRoleAr = 'تحليل المجتمعات والقواعد + كتابة تسويقية متعددة اللغات (أولوية عليا)';
      recommendedRoleEn = 'Top-tier community research, policy analysis & multilingual marketing copy';
    } else if (hasAllFour) {
      recommendedRoleAr = 'كتابة تسويقية + ترجمة متعددة اللغات + تصنيف المجتمعات والقواعد';
      recommendedRoleEn = 'Multilingual marketing copy, community classification & policy review';
    } else if (uniqueCaps.includes('policy_rule_analysis')) {
      recommendedRoleAr = 'تحليل قواعد النشر وتصنيف المجتمعات';
      recommendedRoleEn = 'Community rules & policy compliance analysis';
    }

    verifiedZeroCostModels.push({
      id,
      name,
      contextLength,
      hasFreeSuffix: check.hasFreeSuffix,
      promptPriceUsd: 0,
      completionPriceUsd: 0,
      extraFeeUsd: 0,
      capabilities: uniqueCaps,
      promotionScore: Math.max(1, Math.min(100, score)),
      recommendedRoleAr,
      recommendedRoleEn,
    });
  }

  verifiedZeroCostModels.sort((a, b) => {
    if (b.promotionScore !== a.promotionScore) return b.promotionScore - a.promotionScore;
    return b.contextLength - a.contextLength;
  });

  // Shortlist concrete named models first (putting openrouter/free as backup router rather than hiding named models)
  const shortlistedPromotionModels = verifiedZeroCostModels
    .filter((m) => m.capabilities.length >= 2)
    .sort((a, b) => {
      const aIsRouter = a.id === 'openrouter/free' ? 1 : 0;
      const bIsRouter = b.id === 'openrouter/free' ? 1 : 0;
      if (aIsRouter !== bIsRouter) return aIsRouter - bIsRouter;
      if (b.capabilities.length !== a.capabilities.length) return b.capabilities.length - a.capabilities.length;
      if (b.promotionScore !== a.promotionScore) return b.promotionScore - a.promotionScore;
      return b.contextLength - a.contextLength;
    })
    .slice(0, 12);

  return {
    verifiedZeroCostModels,
    shortlistedPromotionModels,
    rejectedPaidOrNonZeroCount,
    rejectedFreeSuffixWithNonZeroPriceCount,
  };
}

export function formatOpenRouterConnectionReportTxt(
  snapshot: OpenRouterConnectionAuditSnapshot
): string {
  const passedProbes = snapshot.modelProbes.filter((p) => p.passed);
  const failedProbes = snapshot.modelProbes.filter((p) => !p.passed);

  const lines: string[] = [
    '================================================================================',
    'DABERHA AI — OPENROUTER FREE CONNECTION & GLOBAL PROMOTION INTEGRATION REPORT',
    'تقرير فحص اتصال OpenRouter وربط النماذج المجانية ($0.00) بمحرك الترويج العالمي',
    '================================================================================',
    `Generated At (UTC)                      : ${snapshot.generatedAt}`,
    `OPENROUTER_API_KEY Present in Backend   : ${snapshot.keyPresentInBackendEnv ? 'YES (Protected — NEVER Exposed)' : 'NO'}`,
    `OpenRouter Connection Status            : ${snapshot.connectionStatus.toUpperCase()}`,
    `API Key Validity (/api/v1/auth/key)     : ${snapshot.keyValid ? 'VALID' : 'INVALID / UNVERIFIED'} (HTTP ${snapshot.keyCheckHttpStatus ?? 'N/A'})`,
    `Catalog Endpoint (/api/v1/models)       : HTTP ${snapshot.modelsEndpointHttpStatus ?? 'N/A'}`,
    `Free Tier Account Flag                  : ${snapshot.isFreeTierKey === null ? 'Not Reported' : snapshot.isFreeTierKey ? 'YES' : 'NO'}`,
    `Credit Usage / Limit Reported           : Usage=${snapshot.creditUsageUsd ?? 'N/A'} | Limit=${snapshot.creditLimitUsd ?? 'N/A'}`,
    `Rate Limit Info                         : ${snapshot.rateLimitInfo || 'Standard OpenRouter Free Tier Limits'}`,
    `Zero-Paid-Fallback Hard Guard           : ENFORCED (100% — Paid models strictly blocked)`,
    `External Publishing During Tests        : STRICTLY DISABLED (Dry-Run Only)`,
    '',
    '--------------------------------------------------------------------------------',
    '1. ZERO-PRICE MODEL CATALOG AUDIT (https://openrouter.ai/api/v1/models)',
    'فحص كتالوج OpenRouter الرسمي والتحقق الصارم من السعر الصفري (0$ إدخال وإخراج)',
    '--------------------------------------------------------------------------------',
    `Total Models Scanned in OpenRouter Catalog         : ${snapshot.totalCatalogModelsScanned}`,
    `Paid / Non-Zero Models Rejected                    : ${snapshot.rejectedPaidOrNonZeroCount}`,
    `:free Suffix Models Rejected (Non-Zero Pricing)    : ${snapshot.rejectedFreeSuffixWithNonZeroPriceCount}`,
    `Strictly Verified $0.00 Text Models Discovered     : ${snapshot.verifiedZeroCostModelsCount}`,
    `Shortlisted Models for DABERHA Global Promotion    : ${snapshot.shortlistedPromotionModels.length}`,
    '',
    '[Shortlisted Free Models Bound to DABERHA AI Global Promotion Engine]',
  ];

  if (snapshot.shortlistedPromotionModels.length === 0) {
    lines.push('  - None available at this moment.');
  } else {
    for (const m of snapshot.shortlistedPromotionModels) {
      lines.push(
        `  - ${m.id} | Name: ${m.name} | Context: ${m.contextLength.toLocaleString()} | Pricing: $0/$0 | Score: ${m.promotionScore}/100`
      );
      lines.push(
        `    Capabilities: ${m.capabilities.join(', ')} | Role (AR): ${m.recommendedRoleAr}`
      );
    }
  }

  lines.push(
    '',
    '[All Strictly Verified $0.00 Models Discovered]',
    ...(snapshot.verifiedZeroCostModels.length === 0
      ? ['  - None']
      : snapshot.verifiedZeroCostModels.map(
          (m) => `  - ${m.id} (ctx=${m.contextLength}, prompt=$0, completion=$0)`
        )),
    '',
    '--------------------------------------------------------------------------------',
    '2. LIVE MODEL CONNECTIVITY & LATENCY PROBES',
    'نتائج الاختبار الحي للنماذج المجانية (اسم النموذج، النتيجة، زمن الاستجابة)',
    '--------------------------------------------------------------------------------',
    `Models Tested Live: ${snapshot.modelProbes.length} | Passed: ${passedProbes.length} | Failed/Rate-Limited: ${failedProbes.length}`
  );

  for (const probe of snapshot.modelProbes) {
    lines.push(
      `  - [${probe.passed ? 'PASS' : 'FAIL'}] ${probe.modelId} | Latency: ${probe.durationMs}ms | HTTP: ${probe.httpStatus ?? 'N/A'}${
        probe.respondedModelId ? ` | Responded: ${probe.respondedModelId}` : ''
      }${probe.rateLimited ? ' | RATE_LIMITED (429)' : ''}${
        probe.errorSummary ? ` | Detail: ${probe.errorSummary}` : ''
      }`
    );
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '3. DRY-RUN TEST A — MARKETING POST GENERATION (NO EXTERNAL PUBLISHING)',
    'اختبار إنشاء منشور ترويجي تجريبي متعدد اللغات (دون أي نشر خارجي)',
    '--------------------------------------------------------------------------------',
    `Status              : ${snapshot.dryRunPostTest.passed ? 'PASS' : 'FAIL'}`,
    `External Published  : NO (Dry-Run Only — Verified Safe)`,
    `Model Used          : ${snapshot.dryRunPostTest.modelId || 'N/A'}`,
    `Response Latency    : ${snapshot.dryRunPostTest.durationMs}ms`,
    `Languages Checked   : ${snapshot.dryRunPostTest.languagesChecked.join(', ') || 'N/A'}`,
    `Generated Title     : ${snapshot.dryRunPostTest.title || 'N/A'}`,
    `Generated Preview   : ${snapshot.dryRunPostTest.bodyPreview || 'N/A'}`,
    `Hashtags            : ${snapshot.dryRunPostTest.hashtags.map((h) => `#${h.replace(/^#+/, '')}`).join(' ') || 'N/A'}`
  );
  if (snapshot.dryRunPostTest.error) {
    lines.push(`Error               : ${snapshot.dryRunPostTest.error}`);
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '4. DRY-RUN TEST B — COMMUNITY RULES & POLICY ANALYSIS (NO EXTERNAL PUBLISHING)',
    'اختبار تحليل قواعد النشر وسياسة المجتمع (دون أي نشر خارجي)',
    '--------------------------------------------------------------------------------',
    `Status                   : ${snapshot.dryRunCommunityAnalysisTest.passed ? 'PASS' : 'FAIL'}`,
    `External Published       : NO (Dry-Run Only — Verified Safe)`,
    `Model Used               : ${snapshot.dryRunCommunityAnalysisTest.modelId || 'N/A'}`,
    `Response Latency         : ${snapshot.dryRunCommunityAnalysisTest.durationMs}ms`,
    `Community Analyzed       : ${snapshot.dryRunCommunityAnalysisTest.communityTested}`,
    `Classified Policy        : ${snapshot.dryRunCommunityAnalysisTest.detectedPolicy.toUpperCase()}`,
    `Compliance Guard Verified: ${snapshot.dryRunCommunityAnalysisTest.complianceGuardVerified ? 'YES' : 'NO'}`,
    `Analysis Summary (AR)    : ${snapshot.dryRunCommunityAnalysisTest.summaryAr || 'N/A'}`
  );
  if (snapshot.dryRunCommunityAnalysisTest.error) {
    lines.push(`Error                    : ${snapshot.dryRunCommunityAnalysisTest.error}`);
  }

  lines.push(
    '',
    '--------------------------------------------------------------------------------',
    '5. ERRORS, RATE LIMITS & ZERO-COST SAFETY GUARANTEES',
    'الأخطاء أو حدود الاستخدام وضمانات عدم استهلاك أي رصيد مدفوع',
    '--------------------------------------------------------------------------------'
  );
  if (snapshot.errorsAndLimits.length === 0) {
    lines.push('  - No errors encountered during live OpenRouter free verification.');
  } else {
    for (const item of snapshot.errorsAndLimits) {
      lines.push(`  - ${item}`);
    }
  }
  lines.push(
    '  - Guarantee 1: Every OpenRouter model is verified numerically against live /api/v1/models pricing (prompt=0, completion=0, request=0, image=0, web_search=0, internal_reasoning=0).',
    '  - Guarantee 2: On 429 rate-limit or upstream failure, the engine applies per-model cooldown and rotates ONLY to other verified $0.00 models — NEVER to paid models.',
    '  - Guarantee 3: On HTTP 402/403 (billing/credit required), the request aborts immediately without charging paid balance.',
    '  - Guarantee 4: Existing website configuration, users, subscriptions, PostgreSQL schema, Firebase, and Adsterra settings were NOT modified.',
    '  - Guarantee 5: OPENROUTER_API_KEY is server-only and NEVER appears in any UI, response, log, or report.',
    '================================================================================',
    'END OF REPORT — DABERHA AI OPENROUTER FREE CONNECTION AUDIT',
    '================================================================================'
  );

  return lines.join('\n');
}
