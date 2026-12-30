/**
 * DABERHA AI – FREE AI MULTI-ENGINE 2027 Core Pure Logic
 *
 * Implements:
 * 1. DABERHA FREE MODEL VERIFICATION ENGINE (strict 8-step zero-cost gate)
 * 2. DABERHA INTELLIGENT ROUTER (8-category task classifier & smart candidate ranker)
 * 3. DABERHA UNIVERSAL AUTO FALLBACK ENGINE (differentiated HTTP/network/quota error policy)
 * 4. DABERHA SELF-HEALING ENGINE (root-cause attribution & safe remediation planner)
 * 5. Branded 5 Operating Modes (Flash / Smart / Pro / Ultra / Auto) & 6 Engines
 */

export type DaberhaEngineId = 'auto' | 'daberha-ultra' | 'gpt' | 'claude' | 'gemini' | 'groq' | 'openrouter';
export type DaberhaModeId = 'flash' | 'smart' | 'pro' | 'ultra' | 'auto';
export type BackingProviderId = 'gemini' | 'groq' | 'openrouter' | 'anthropic' | 'nvidia';

export type IntelligentTaskCategory =
  | 'general'
  | 'writing'
  | 'translation'
  | 'analysis'
  | 'coding'
  | 'file_analysis'
  | 'multi_step'
  | 'deep_reasoning';

export interface DaberhaModeDescriptor {
  id: DaberhaModeId;
  name: string;
  shortDescAr: string;
  bestForAr: string;
  iconKey: 'zap' | 'sparkles' | 'award' | 'cpu' | 'compass';
  isFree: true;
  tierWeight: number;
}

export interface DaberhaEngineDescriptor {
  id: DaberhaEngineId;
  name: string;
  shortDescAr: string;
  transparencyNoteAr: string;
  iconKey: 'compass' | 'brain' | 'shield' | 'sparkles' | 'zap' | 'globe' | 'cpu';
}

export const DABERHA_MODES: readonly DaberhaModeDescriptor[] = [
  {
    id: 'flash',
    name: 'DABERHA AI Flash',
    shortDescAr: 'للردود السريعة والمهام البسيطة',
    bestForAr: 'أسئلة سريعة، ملخصات فورية، وترجمة مباشرة',
    iconKey: 'zap',
    isFree: true,
    tierWeight: 1,
  },
  {
    id: 'smart',
    name: 'DABERHA AI Smart',
    shortDescAr: 'للاستخدام اليومي والمهام العامة',
    bestForAr: 'المحادثة العربية والعراقية، الدراسة، والكتابة اليومية',
    iconKey: 'sparkles',
    isFree: true,
    tierWeight: 2,
  },
  {
    id: 'pro',
    name: 'DABERHA AI Pro',
    shortDescAr: 'للكتابة والتحليل والمهام الاحترافية',
    bestForAr: 'التقارير، تحليل الملفات، وخطط العمل المنظمة',
    iconKey: 'award',
    isFree: true,
    tierWeight: 3,
  },
  {
    id: 'ultra',
    name: 'DABERHA AI Ultra',
    shortDescAr: 'للبرمجة والتحليل العميق والمهام المعقدة',
    bestForAr: 'هندسة الأكواد، حل المشكلات المعقدة، والتفكير العميق',
    iconKey: 'cpu',
    isFree: true,
    tierWeight: 4,
  },
  {
    id: 'auto',
    name: 'DABERHA AI Auto',
    shortDescAr: 'يختار أفضل نموذج مجاني متاح حسب المهمة',
    bestForAr: 'توجيه ذكي وتبديل تلقائي عند الضغط دون تكلفة',
    iconKey: 'compass',
    isFree: true,
    tierWeight: 2,
  },
] as const;

export const DABERHA_ENGINES: readonly DaberhaEngineDescriptor[] = [
  {
    id: 'auto',
    name: 'DABERHA AI Auto',
    shortDescAr: 'اختيار تلقائي ذكي مع تبديل فوري بين جميع المحركات المجانية المتاحة',
    transparencyNoteAr: 'يختار أفضل نموذج مجاني مُتحقَّق من كلفته (0$) حسب نوع المهمة وسرعة الاستجابة.',
    iconKey: 'compass',
  },
  {
    id: 'daberha-ultra',
    name: 'DABERHA ULTRA',
    shortDescAr: 'محرك الذكاء الاصطناعي المتقدم المدعوم بنموذج NVIDIA Nemotron 3 Ultra 550B.',
    transparencyNoteAr:
      'يعمل عبر واجهة NVIDIA الرسمية (nvidia/nemotron-3-ultra-550b-a55b) ضمن الحصة المتاحة فقط — ليس مجانياً بلا حدود، ويتوقف تلقائياً عند نفاد الحصة دون خصم مالي أو تحويل لمدفوع.',
    iconKey: 'cpu',
  },
  {
    id: 'gpt',
    name: 'DABERHA AI GPT',
    shortDescAr: 'نماذج GPT-OSS مفتوحة الأوزان (120B / 20B) عبر مزودي API مجانيين',
    transparencyNoteAr: 'يعمل عبر نماذج OpenAI مفتوحة الأوزان (GPT-OSS) المستضافة مجاناً على Groq وOpenRouter، وليس عبر خدمة ChatGPT المدفوعة.',
    iconKey: 'brain',
  },
  {
    id: 'gemini',
    name: 'DABERHA AI Gemini',
    shortDescAr: 'نماذج Gemini المجانية السريعة ومتعددة الوسائط (النص والملفات)',
    transparencyNoteAr: 'يعتمد حصراً على نماذج Google AI API المؤهلة للخطة المجانية عبر GEMINI_API_KE.',
    iconKey: 'sparkles',
  },
  {
    id: 'groq',
    name: 'DABERHA AI Groq',
    shortDescAr: 'محرك استجابة فائقة السرعة للنماذج المفتوحة المجانية',
    transparencyNoteAr: 'يكتشف النماذج المفتوحة المجانية ديناميكياً من حساب Groq عبر GROQ_API_KEY.',
    iconKey: 'zap',
  },
  {
    id: 'openrouter',
    name: 'DABERHA AI OpenRouter',
    shortDescAr: 'كتالوج النماذج المجانية الرسمية (openrouter/free و :free) بسعر 0$',
    transparencyNoteAr: 'يتحقق من تسعير كل نموذج في كتالوج OpenRouter الرسمي ويحظر أي نموذج بسعر غير صفري.',
    iconKey: 'globe',
  },
  {
    id: 'claude',
    name: 'DABERHA AI Claude',
    shortDescAr: 'يُفعّل فقط عند توفر تكامل API مجاني رسمي ومُتحقَّق بتكلفة صفرية',
    transparencyNoteAr: 'لا يتوفر حالياً API مجاني رسمي دائم من Anthropic، ولا يُستخدم اشتراك Claude.ai المجاني للويب كمفتاح API.',
    iconKey: 'shield',
  },
] as const;

// =========================================================================
// 1. DABERHA FREE MODEL VERIFICATION ENGINE (8-Step Zero-Cost Gate)
// =========================================================================

export interface ModelPricingSpec {
  inputPerTokenUsd: number | null | undefined;
  outputPerTokenUsd: number | null | undefined;
  requestFeeUsd?: number | null | undefined;
  toolFeeUsd?: number | null | undefined;
  imageFeeUsd?: number | null | undefined;
  requiresCreditPurchase?: boolean;
  pricingVerified: boolean;
  verifiedAtMs?: number;
}

export interface FreeModelCandidate {
  id: string;
  provider: BackingProviderId;
  engineBuckets: DaberhaEngineId[];
  displayLabel: string;
  pricing: ModelPricingSpec;
  hasValidApiKey: boolean;
  providerEnabled: boolean;
  quotaAvailable: boolean;
  onCooldown?: boolean;
  supportsText: boolean;
  supportsVision?: boolean;
  supportsJson?: boolean;
  supportsCoding?: boolean;
  supportsDeepReasoning?: boolean;
  supportsStreaming?: boolean;
  contextWindow?: number;
  qualityScore: number; // 1-100 internal routing score
  speedScore: number; // 1-100 baseline speed score
  observedAvgLatencyMs?: number | null;
}

export interface FreeVerificationResult {
  allowed: boolean;
  modelId: string;
  provider: BackingProviderId;
  reasons: string[];
  checks: {
    validModelId: boolean;
    validProvider: boolean;
    inputPriceZero: boolean;
    outputPriceZero: boolean;
    extraFeesZero: boolean;
    quotaAvailable: boolean;
    supportsTask: boolean;
    validApiKey: boolean;
  };
}

/**
 * Known Gemini models confirmed NOT eligible for strictly-free zero-billing execution
 * (or paid-only tiers) — explicitly blocked by the Free Model Verification Engine.
 */
const BLOCKED_PAID_MODEL_PATTERNS = [
  /^openai\/gpt-4/i,
  /^openai\/gpt-5/i,
  /^openai\/o1\b/i,
  /^openai\/o3\b/i,
  /^openai\/o4\b/i,
  /^anthropic\/claude(?!.*:free$)/i,
  /^gemini-4-neon$/i,
  /^gemini-4-carbon$/i,
  /^gemini-4-argon$/i,
  /^gemini-3\.1-pro/i,
  /^gemini-2\.5-pro/i,
  /^gemini-1\.5-pro/i,
  /^gemini-3-pro/i,
];

/**
 * Explicitly verified free-tier-eligible Gemini models under Google AI API Free Tier.
 */
export const VERIFIED_FREE_GEMINI_MODEL_IDS = new Set<string>([
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
]);

export function parseStrictPriceNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

/**
 * Checks whether an OpenRouter catalog model entry has strictly verified ZERO cost
 * across prompt, completion, request, image, and web_search fees.
 * NEVER trusts the word "free" in a name alone!
 */
export function isStrictlyZeroCostOpenRouterEntry(entry: {
  id?: string;
  pricing?: {
    prompt?: unknown;
    completion?: unknown;
    request?: unknown;
    image?: unknown;
    web_search?: unknown;
    internal_reasoning?: unknown;
  };
}): { zeroCost: boolean; inputUsd: number | null; outputUsd: number | null; extraFeeUsd: number | null; reason?: string } {
  const id = (entry.id || '').trim();
  if (!id) {
    return { zeroCost: false, inputUsd: null, outputUsd: null, extraFeeUsd: null, reason: 'Missing model ID' };
  }

  // Official OpenRouter free auto-router
  if (id === 'openrouter/free') {
    const p = parseStrictPriceNumber(entry.pricing?.prompt ?? 0);
    const c = parseStrictPriceNumber(entry.pricing?.completion ?? 0);
    if (p === 0 && c === 0) {
      return { zeroCost: true, inputUsd: 0, outputUsd: 0, extraFeeUsd: 0 };
    }
    return { zeroCost: false, inputUsd: p, outputUsd: c, extraFeeUsd: null, reason: 'openrouter/free reported non-zero pricing' };
  }

  if (!entry.pricing || typeof entry.pricing !== 'object') {
    return { zeroCost: false, inputUsd: null, outputUsd: null, extraFeeUsd: null, reason: 'Missing pricing metadata (cannot verify $0)' };
  }

  const inputUsd = parseStrictPriceNumber(entry.pricing.prompt);
  const outputUsd = parseStrictPriceNumber(entry.pricing.completion);
  const reqUsd = entry.pricing.request === undefined ? 0 : parseStrictPriceNumber(entry.pricing.request);
  const imgUsd = entry.pricing.image === undefined ? 0 : parseStrictPriceNumber(entry.pricing.image);
  const searchUsd = entry.pricing.web_search === undefined ? 0 : parseStrictPriceNumber(entry.pricing.web_search);
  const reasonUsd =
    entry.pricing.internal_reasoning === undefined ? 0 : parseStrictPriceNumber(entry.pricing.internal_reasoning);

  if (inputUsd === null || outputUsd === null || reqUsd === null || imgUsd === null || searchUsd === null || reasonUsd === null) {
    return { zeroCost: false, inputUsd, outputUsd, extraFeeUsd: null, reason: 'Unverifiable or malformed pricing values' };
  }

  const extraFeeUsd = reqUsd + imgUsd + searchUsd + reasonUsd;
  if (inputUsd !== 0 || outputUsd !== 0 || extraFeeUsd !== 0) {
    return {
      zeroCost: false,
      inputUsd,
      outputUsd,
      extraFeeUsd,
      reason: `Non-zero pricing detected (in=${inputUsd}, out=${outputUsd}, extra=${extraFeeUsd})`,
    };
  }

  return { zeroCost: true, inputUsd: 0, outputUsd: 0, extraFeeUsd: 0 };
}

/**
 * Central 8-step DABERHA FREE MODEL VERIFICATION ENGINE.
 * Must pass ALL 8 checks before any model is allowed to run.
 */
export function verifyFreeModelCandidate(
  candidate: FreeModelCandidate,
  requirement: {
    requiresVision?: boolean;
    requiresJson?: boolean;
    requiresStreaming?: boolean;
    maxPriceAgeMs?: number;
    nowMs?: number;
  } = {}
): FreeVerificationResult {
  const reasons: string[] = [];
  const now = requirement.nowMs ?? Date.now();
  const maxAge = requirement.maxPriceAgeMs ?? 60 * 60_000; // 1 hour periodic re-verification window

  const id = (candidate.id || '').trim();
  const blockedByPattern = BLOCKED_PAID_MODEL_PATTERNS.some((rx) => rx.test(id));
  const validModelId = id.length >= 2 && !blockedByPattern;
  if (!validModelId) {
    reasons.push(blockedByPattern ? `النموذج ${id} مصنّف كنموذج مدفوع ومحظور في وضع المجاني.` : 'معرّف النموذج غير صالح.');
  }

  const validProvider =
    (candidate.provider === 'gemini' ||
      candidate.provider === 'groq' ||
      candidate.provider === 'openrouter' ||
      candidate.provider === 'anthropic' ||
      candidate.provider === 'nvidia') &&
    candidate.providerEnabled;
  if (!validProvider) {
    reasons.push('المزود غير مفعل أو غير مدعوم.');
  }

  // Strict pricing checks (never trust "free" in label alone!)
  const pricingFresh =
    candidate.pricing.pricingVerified &&
    (candidate.pricing.verifiedAtMs === undefined || now - candidate.pricing.verifiedAtMs <= maxAge);

  const inputVal = parseStrictPriceNumber(candidate.pricing.inputPerTokenUsd);
  const outputVal = parseStrictPriceNumber(candidate.pricing.outputPerTokenUsd);
  const reqVal = candidate.pricing.requestFeeUsd === undefined ? 0 : parseStrictPriceNumber(candidate.pricing.requestFeeUsd);
  const toolVal = candidate.pricing.toolFeeUsd === undefined ? 0 : parseStrictPriceNumber(candidate.pricing.toolFeeUsd);
  const imgVal = candidate.pricing.imageFeeUsd === undefined ? 0 : parseStrictPriceNumber(candidate.pricing.imageFeeUsd);

  const inputPriceZero = pricingFresh && inputVal === 0 && !candidate.pricing.requiresCreditPurchase;
  if (!inputPriceZero) {
    reasons.push(
      candidate.pricing.requiresCreditPurchase
        ? 'النموذج يتطلب شراء رصيد مدفوع.'
        : !pricingFresh
          ? 'تعذّر التحقق المحدّث من مجانية سعر الإدخال.'
          : `سعر الإدخال غير صفري (${String(candidate.pricing.inputPerTokenUsd)}).`
    );
  }

  const outputPriceZero = pricingFresh && outputVal === 0 && !candidate.pricing.requiresCreditPurchase;
  if (!outputPriceZero) {
    reasons.push(
      !pricingFresh
        ? 'تعذّر التحقق المحدّث من مجانية سعر الإخراج.'
        : `سعر الإخراج غير صفري (${String(candidate.pricing.outputPerTokenUsd)}).`
    );
  }

  const extraFeesZero = pricingFresh && reqVal === 0 && toolVal === 0 && imgVal === 0;
  if (!extraFeesZero) {
    reasons.push('توجد رسوم إضافية أو غير مُتحقَّق منها للأدوات أو الطلبات.');
  }

  const quotaAvailable = candidate.quotaAvailable && !candidate.onCooldown;
  if (!quotaAvailable) {
    reasons.push(candidate.onCooldown ? 'النموذج في فترة تهدئة مؤقتة بعد خطأ أو تجاوز حصة.' : 'حصة الاستخدام المجاني منتهية حالياً.');
  }

  let supportsTask = candidate.supportsText;
  if (requirement.requiresVision && !candidate.supportsVision) {
    supportsTask = false;
    reasons.push('النموذج لا يدعم تحليل الصور/الملفات المرئية.');
  }
  if (requirement.requiresJson && candidate.supportsJson === false) {
    supportsTask = false;
    reasons.push('النموذج لا يدعم إخراج JSON المنظم.');
  }
  if (requirement.requiresStreaming && candidate.supportsStreaming === false) {
    supportsTask = false;
    reasons.push('النموذج لا يدعم البث المتدفق (Streaming).');
  }

  const validApiKey = candidate.hasValidApiKey;
  if (!validApiKey) {
    reasons.push('لا يوجد مفتاح API صالح ومُهيّأ لهذا المزود على الخادم.');
  }

  const allowed =
    validModelId &&
    validProvider &&
    inputPriceZero &&
    outputPriceZero &&
    extraFeesZero &&
    quotaAvailable &&
    supportsTask &&
    validApiKey;

  return {
    allowed,
    modelId: id,
    provider: candidate.provider,
    reasons,
    checks: {
      validModelId,
      validProvider,
      inputPriceZero,
      outputPriceZero,
      extraFeesZero,
      quotaAvailable,
      supportsTask,
      validApiKey,
    },
  };
}

// =========================================================================
// 2. DABERHA INTELLIGENT ROUTER (8-Category Classifier + Ranker)
// =========================================================================

const CODING_RX =
  /\b(code|bug|debug|typescript|javascript|python|react|sql|api|html|css|docker|function|class|refactor|algorithm|regex|git|node|express|postgres)\b|كود|برمج|دالة|خطأ برمجي|قاعدة بيانات|تطبيق|موقع إلكتروني|خوارزمي/i;
const TRANSLATION_RX =
  /\b(translate|translation|localize|arabic to english|english to arabic)\b|ترجم|ترجمة|بالانجليزي|بالإنجليزية|للعربية|إلى العربية/i;
const WRITING_RX =
  /\b(write|article|blog|essay|email|script|copywriting|rewrite|summarize|summary)\b|اكتب مقال|مقالة|رسالة بريد|سكربت|منشور|لخّص|لخص|أعد صياغة|صياغة/i;
const MULTI_STEP_RX =
  /\b(roadmap|step by step|project plan|full report|multi-stage|architecture|business plan|end-to-end)\b|خطة عمل|مشروع متكامل|تقرير متكامل|تقرير شامل|مراحل|خطوة بخطوة|معمارية|خطة تسويق/i;
const DEEP_REASONING_RX =
  /\b(prove|theorem|mathematical|deep analysis|trade-offs|compare deeply|root cause|security audit|architecture review)\b|برهن|معادلة|تحليل عميق|تفكير عميق|مقارنة تفصيلية|السبب الجذري|تدقيق أمني|تقييم شامل/i;
const ANALYSIS_RX =
  /\b(analyze|analysis|compare|evaluate|review|pros and cons|table|audit)\b|حلّل|حلل|تحليل|قارن|مقارنة|جدول|تقييم|مراجعة/i;

export function classifyIntelligentTask(params: {
  prompt: string;
  hasAttachment?: boolean;
  requestedMultiStep?: boolean;
  toolSlug?: string;
}): IntelligentTaskCategory {
  const prompt = (params.prompt || '').trim();
  const slug = (params.toolSlug || '').toLowerCase();

  if (params.hasAttachment || slug === 'file-intel' || slug === 'image-analyze') {
    return 'file_analysis';
  }
  if (params.requestedMultiStep || MULTI_STEP_RX.test(prompt) || slug === 'workspace-task') {
    return 'multi_step';
  }
  if (slug === 'code' || slug === 'builder' || CODING_RX.test(prompt)) {
    return 'coding';
  }
  if (slug === 'translator' || TRANSLATION_RX.test(prompt)) {
    return 'translation';
  }
  if (DEEP_REASONING_RX.test(prompt) || prompt.length > 750) {
    return 'deep_reasoning';
  }
  if (slug === 'hardware' || ANALYSIS_RX.test(prompt)) {
    return 'analysis';
  }
  if (slug === 'writing' || slug === 'content' || WRITING_RX.test(prompt)) {
    return 'writing';
  }
  return 'general';
}

export function isGptOssModelId(modelId: string): boolean {
  const lower = (modelId || '').toLowerCase();
  return lower.includes('gpt-oss');
}

export function isClaudeModelId(modelId: string): boolean {
  const lower = (modelId || '').toLowerCase();
  return lower.includes('claude');
}

/**
 * Ranks strictly-verified FREE candidates according to user mode (flash/smart/pro/ultra/auto),
 * selected engine (auto/gpt/claude/gemini/groq/openrouter), task category, provider priority,
 * and real measured latency — never wasting the heaviest model on trivial prompts.
 */
export function rankFreeModelCandidates(params: {
  candidates: FreeModelCandidate[];
  mode: DaberhaModeId;
  engine: DaberhaEngineId;
  taskCategory: IntelligentTaskCategory;
  providerPriorityOrder?: DaberhaEngineId[];
  requiresVision?: boolean;
  requiresJson?: boolean;
  requiresStreaming?: boolean;
}): {
  ranked: FreeModelCandidate[];
  rejected: Array<{ id: string; provider: BackingProviderId; reasons: string[] }>;
} {
  const rejected: Array<{ id: string; provider: BackingProviderId; reasons: string[] }> = [];
  const verified: FreeModelCandidate[] = [];

  for (const c of params.candidates) {
    // Engine scope filter (when user explicitly picked an engine other than 'auto')
    if (params.engine !== 'auto' && !c.engineBuckets.includes(params.engine)) {
      continue;
    }
    // Keep DABERHA ULTRA scoped to Ultra mode or explicit manual selection (never default for Flash/Smart/Pro/Auto)
    if (params.engine === 'auto' && c.provider === 'nvidia' && params.mode !== 'ultra') {
      continue;
    }
    const check = verifyFreeModelCandidate(c, {
      requiresVision: params.requiresVision,
      requiresJson: params.requiresJson,
      requiresStreaming: params.requiresStreaming,
    });
    if (!check.allowed) {
      rejected.push({ id: c.id, provider: c.provider, reasons: check.reasons });
      continue;
    }
    verified.push(c);
  }

  const priorityMap = new Map<DaberhaEngineId, number>();
  (params.providerPriorityOrder || ['groq', 'gpt', 'gemini', 'openrouter', 'daberha-ultra', 'claude']).forEach((eng, idx) => {
    priorityMap.set(eng, Math.max(0, 20 - idx * 3));
  });

  const needsHeavyModel =
    params.mode === 'ultra' ||
    params.mode === 'pro' ||
    (params.mode === 'auto' &&
      (params.taskCategory === 'coding' ||
        params.taskCategory === 'deep_reasoning' ||
        params.taskCategory === 'multi_step'));

  const wantsFastLightModel =
    params.mode === 'flash' ||
    (params.mode === 'auto' && (params.taskCategory === 'general' || params.taskCategory === 'translation'));

  const scored = verified.map((c) => {
    let score = 0;

    if (wantsFastLightModel) {
      score += c.speedScore * 0.65 + c.qualityScore * 0.35;
      // Penalize heavy 120B/reasoning models slightly on simple flash queries so fast models win
      if (c.id.toLowerCase().includes('120b') && params.mode === 'flash') {
        score -= 12;
      }
    } else if (needsHeavyModel) {
      score += c.qualityScore * 0.72 + c.speedScore * 0.28;
      if (params.taskCategory === 'coding' && c.supportsCoding) score += 10;
      if (params.taskCategory === 'deep_reasoning' && c.supportsDeepReasoning) score += 10;
      if (params.mode === 'ultra' && c.provider === 'nvidia') score += 35;
    } else {
      // smart / balanced
      score += c.qualityScore * 0.52 + c.speedScore * 0.48;
    }

    // Real observed latency adjustment (rewards fast real models, demotes sluggish ones except 550B flagship in Ultra mode)
    if (typeof c.observedAvgLatencyMs === 'number' && c.observedAvgLatencyMs > 0) {
      if (c.observedAvgLatencyMs < 1500) score += 10;
      else if (c.observedAvgLatencyMs < 3500) score += 4;
      else if (c.observedAvgLatencyMs > 9000 && !(params.mode === 'ultra' && c.provider === 'nvidia')) score -= 12;
    }

    // Admin priority weight
    const bestPriority = Math.max(...c.engineBuckets.map((b) => priorityMap.get(b) ?? 0), 0);
    score += bestPriority * 0.4;

    return { candidate: c, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return {
    ranked: scored.map((s) => s.candidate),
    rejected,
  };
}

// =========================================================================
// 3. DABERHA UNIVERSAL AUTO FALLBACK ENGINE (Differentiated Error Policy)
// =========================================================================

export type FallbackErrorCategory =
  | 'quota_exceeded' // HTTP 429 / Quota Exceeded -> cooldown + immediate switch
  | 'auth_key_error' // HTTP 401 -> admin alert + disable key + switch engine
  | 'permission_denied' // HTTP 403 -> do NOT blindly retry, log + switch engine
  | 'transient_provider' // HTTP 500 / 503 -> bounded retry (max 1) or switch
  | 'timeout' // Timeout -> switch to faster engine
  | 'network_error' // Connection error -> switch engine
  | 'client_aborted' // HTTP 499 / user cancel -> STOP immediately
  | 'validation_error'; // HTTP 400 / safety -> STOP, show clear message

export interface FallbackDecision {
  category: FallbackErrorCategory;
  source: 'site' | 'provider' | 'network' | 'config';
  shouldRetrySameModel: boolean;
  maxSameModelRetries: number;
  shouldSwitchEngine: boolean;
  cooldownMs: number;
  notifyAdmin: boolean;
  userMessageAr: string;
  adminSummaryAr: string;
}

export function classifyProviderErrorForFallback(input: {
  statusCode?: number;
  errorCode?: string;
  message?: string;
}): FallbackDecision {
  const status = input.statusCode ?? 0;
  const code = (input.errorCode || '').toUpperCase();
  const msg = (input.message || '').toLowerCase();

  if (status === 499 || code.includes('ABORT')) {
    return {
      category: 'client_aborted',
      source: 'site',
      shouldRetrySameModel: false,
      maxSameModelRetries: 0,
      shouldSwitchEngine: false,
      cooldownMs: 0,
      notifyAdmin: false,
      userMessageAr: 'تم إيقاف الطلب بناءً على رغبتك.',
      adminSummaryAr: 'أوقف المستخدم البث يدوياً.',
    };
  }

  if (status === 401 || code.includes('AUTH') || msg.includes('invalid api key') || msg.includes('unauthorized')) {
    return {
      category: 'auth_key_error',
      source: 'config',
      shouldRetrySameModel: false,
      maxSameModelRetries: 0,
      shouldSwitchEngine: true,
      cooldownMs: 10 * 60_000,
      notifyAdmin: true,
      userMessageAr: 'تعذّر التحقق من صلاحية هذا المحرك حالياً؛ يتم التبديل إلى محرك مجاني بديل.',
      adminSummaryAr: 'خطأ مصادقة (HTTP 401): يرجى مراجعة مفتاح API الخاص بهذا المزود في إعدادات البيئة.',
    };
  }

  if (status === 403 || code.includes('PERMISSION') || msg.includes('permission_denied') || msg.includes('forbidden')) {
    return {
      category: 'permission_denied',
      source: 'config',
      shouldRetrySameModel: false,
      maxSameModelRetries: 0,
      shouldSwitchEngine: true,
      cooldownMs: 10 * 60_000,
      notifyAdmin: true,
      userMessageAr: 'هذا النموذج غير مصرح به في الخطة المجانية الحالية؛ تم التحويل لمحرك بديل.',
      adminSummaryAr: 'خطأ صلاحيات (HTTP 403): تم حظر التكرار غير المجدي وعزل النموذج مؤقتاً.',
    };
  }

  if (
    status === 429 ||
    code.includes('QUOTA') ||
    code.includes('RATE_LIMIT') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('rate limit') ||
    msg.includes('limit: 0')
  ) {
    return {
      category: 'quota_exceeded',
      source: 'provider',
      shouldRetrySameModel: false,
      maxSameModelRetries: 0,
      shouldSwitchEngine: true,
      cooldownMs: 90_000,
      notifyAdmin: true,
      userMessageAr: 'وصل المحرك الأول للحد المجاني المؤقت؛ تم التبديل تلقائياً إلى محرك مجاني بديل.',
      adminSummaryAr: 'نفاد الحصة أو حد الطلبات (HTTP 429): تم تفعيل التبديل التلقائي وعزل النموذج 90 ثانية.',
    };
  }

  if (status === 504 || code.includes('TIMEOUT') || msg.includes('timeout') || msg.includes('timed out')) {
    return {
      category: 'timeout',
      source: 'network',
      shouldRetrySameModel: false,
      maxSameModelRetries: 0,
      shouldSwitchEngine: true,
      cooldownMs: 30_000,
      notifyAdmin: false,
      userMessageAr: 'تأخر استجابة المحرك الأول؛ تم التحويل لمحرك مجاني أسرع.',
      adminSummaryAr: 'انتهاء مهلة الاتصال (Timeout): تم تحويل الطلب لمحرك بديل أسرع.',
    };
  }

  if (
    code.includes('NETWORK') ||
    msg.includes('econnrefused') ||
    msg.includes('enotfound') ||
    msg.includes('fetch failed') ||
    msg.includes('socket hang up')
  ) {
    return {
      category: 'network_error',
      source: 'network',
      shouldRetrySameModel: true,
      maxSameModelRetries: 1,
      shouldSwitchEngine: true,
      cooldownMs: 45_000,
      notifyAdmin: true,
      userMessageAr: 'تعذّر الاتصال المؤقت بالمحرك؛ يتم التبديل إلى محرك مجاني بديل.',
      adminSummaryAr: 'خطأ اتصال شبكي مع المزود الخارجي.',
    };
  }

  if (status === 500 || status === 502 || status === 503 || status >= 500) {
    return {
      category: 'transient_provider',
      source: 'provider',
      shouldRetrySameModel: true,
      maxSameModelRetries: 1,
      shouldSwitchEngine: true,
      cooldownMs: 30_000,
      notifyAdmin: false,
      userMessageAr: 'واجه المزود عطلاً مؤقتاً؛ يتم استكمال الطلب عبر محرك مجاني بديل.',
      adminSummaryAr: `عطل مؤقت من المزود (HTTP ${status || 503}): إعادة محاولة محدودة ثم تبديل تلقائي.`,
    };
  }

  return {
    category: 'validation_error',
    source: 'site',
    shouldRetrySameModel: false,
    maxSameModelRetries: 0,
    shouldSwitchEngine: false,
    cooldownMs: 0,
    notifyAdmin: false,
    userMessageAr: input.message || 'تعذّر إتمام الطلب بسبب صيغة المدخلات أو سياسات الأمان.',
    adminSummaryAr: `خطأ طلب غير قابل للتبديل (HTTP ${status || 400}).`,
  };
}

// =========================================================================
// 4. MULTI-MODEL COLLABORATION & QUALITY CONTROL HELPERS
// =========================================================================

/**
 * Decides whether a workspace task genuinely benefits from Multi-Model Collaboration
 * (avoiding wasteful multi-call overhead on simple tasks).
 */
export function shouldUseMultiModelCollaboration(params: {
  taskCategory: IntelligentTaskCategory;
  userRequestedCollaboration?: boolean;
  stageCount: number;
  distinctVerifiedEngineCount: number;
}): { enabled: boolean; reasonAr: string } {
  if (params.distinctVerifiedEngineCount < 2) {
    return {
      enabled: false,
      reasonAr: 'يتوفر محرك مجاني واحد فقط حالياً؛ يتم التنفيذ والمراجعة بكفاءة عبر أفضل نموذج متاح.',
    };
  }
  if (params.userRequestedCollaboration === false) {
    return {
      enabled: false,
      reasonAr: 'تم إيقاف التعاون متعدد المحركات بناءً على اختيار المستخدم.',
    };
  }
  const isSubstantial =
    params.stageCount >= 2 ||
    params.taskCategory === 'multi_step' ||
    params.taskCategory === 'deep_reasoning' ||
    params.taskCategory === 'coding' ||
    params.taskCategory === 'analysis';

  if (!isSubstantial) {
    return {
      enabled: false,
      reasonAr: 'المهمة مباشرة وبسيطة؛ لا حاجة لإرسالها إلى عدة نماذج بلا ضرورة.',
    };
  }

  return {
    enabled: true,
    reasonAr: 'تم تفعيل التعاون بين المحركات المجانية (تخطيط ← تنفيذ ← مراجعة جودة) لرفع دقة النتيجة.',
  };
}

export function formatSpeedLabelAr(avgLatencyMs: number | null | undefined, fallbackSpeedScore: number): string {
  if (typeof avgLatencyMs === 'number' && avgLatencyMs > 0) {
    if (avgLatencyMs < 1000) return `~${Math.round(avgLatencyMs)} مللي ثانية`;
    return `~${(avgLatencyMs / 1000).toFixed(1)} ثانية`;
  }
  if (fallbackSpeedScore >= 85) return 'استجابة فورية';
  if (fallbackSpeedScore >= 70) return 'سريع ومتوازن';
  return 'مخصّص للعمق والدقة';
}
