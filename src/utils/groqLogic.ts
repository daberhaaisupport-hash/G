import {
  DABERHA_IDENTITY_SYSTEM_RULE_AR,
  DABERHA_IDENTITY_SYSTEM_RULE_EN,
  formatBrandedFreeAiOptionLabel,
} from './brandIdentity.ts';

export const GROQ_DAILY_TARGET = 1000;

export interface GroqRawModel {
  id: string;
  object?: string;
  created?: number;
  owned_by?: string;
  active?: boolean;
  context_window?: number;
  max_completion_tokens?: number;
}

export interface GroqChatModelInfo {
  id: string;
  label: string;
  ownedBy: string;
  contextWindow: number | null;
  maxCompletionTokens: number | null;
}

export interface GroqProviderRateLimits {
  limitRequests: number | null;
  remainingRequests: number | null;
  resetRequests: string | null;
  limitTokens: number | null;
  remainingTokens: number | null;
  resetTokens: string | null;
  retryAfterSeconds: number | null;
  updatedAt: string;
}

export interface EffectiveGroqQuota {
  utcDate: string;
  nextUtcResetIso: string;
  targetDailyLimit: number;
  effectiveDailyLimit: number;
  usedToday: number;
  remainingToday: number;
  cappedByProvider: boolean;
  providerLimitRequests: number | null;
  providerRemainingRequests: number | null;
  providerResetRequests: string | null;
  providerLimitTokens: number | null;
  providerRemainingTokens: number | null;
  canSend: boolean;
  quotaSource: 'provider_and_internal' | 'internal_target_unverified';
}

export type GroqDialect = 'iraqi' | 'msa' | 'english';

/**
 * Returns the UTC midnight Date for the current UTC day.
 */
export function getUtcDayStart(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
}

/**
 * Returns YYYY-MM-DD in UTC.
 */
export function getUtcDayKey(now: Date = new Date()): string {
  return getUtcDayStart(now).toISOString().slice(0, 10);
}

/**
 * Returns the ISO timestamp for the next UTC midnight reset.
 */
export function getNextUtcMidnightIso(now: Date = new Date()): string {
  const start = getUtcDayStart(now);
  return new Date(start.getTime() + 24 * 60 * 60 * 1000).toISOString();
}

const NON_CHAT_MODEL_PATTERNS = [
  /whisper/i,
  /distil-whisper/i,
  /tts/i,
  /playai/i,
  /orpheus/i,
  /guard/i,
  /safeguard/i,
  /moderation/i,
  /embed/i,
  /rerank/i,
  /speech/i,
  /audio/i,
  /transcribe/i,
];

const PREFERRED_MODEL_ORDER = [
  'llama-3.3-70b-versatile',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'llama-3.1-8b-instant',
  'qwen/qwen3-32b',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'moonshotai/kimi-k2-instruct',
  'groq/compound',
  'groq/compound-mini',
];

function formatModelDisplayLabel(id: string, duplicateIndex = 0): string {
  return formatBrandedFreeAiOptionLabel(id, duplicateIndex);
}

/**
 * Filters live `/openai/v1/models` items to active text/chat completion models only
 * and orders the best general-purpose Arabic/English chat models first.
 */
export function filterGroqChatModels(rawModels: GroqRawModel[]): GroqChatModelInfo[] {
  if (!Array.isArray(rawModels)) return [];

  const filtered = rawModels
    .filter((m) => {
      if (!m || typeof m.id !== 'string' || !m.id.trim()) return false;
      if (m.active === false) return false;
      return !NON_CHAT_MODEL_PATTERNS.some((re) => re.test(m.id));
    })
    .map((m) => ({
      id: m.id.trim(),
      label: formatModelDisplayLabel(m.id.trim()),
      ownedBy: 'DABERHA AI',
      contextWindow: typeof m.context_window === 'number' ? m.context_window : null,
      maxCompletionTokens: typeof m.max_completion_tokens === 'number' ? m.max_completion_tokens : null,
    }));

  const unique = Array.from(new Map(filtered.map((m) => [m.id, m])).values());

  unique.sort((a, b) => {
    const idxA = PREFERRED_MODEL_ORDER.indexOf(a.id);
    const idxB = PREFERRED_MODEL_ORDER.indexOf(b.id);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.id.localeCompare(b.id);
  });

  // Deduplicate identical display labels cleanly so every dropdown option is distinguishable
  const labelCounts = new Map<string, number>();
  for (const item of unique) {
    const count = labelCounts.get(item.label) ?? 0;
    if (count > 0) {
      item.label = formatModelDisplayLabel(item.id, count);
    }
    labelCounts.set(item.label, count + 1);
  }

  return unique;
}

function parseOptionalInt(val: string | null | undefined): number | null {
  if (!val) return null;
  const n = Number.parseInt(val.trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Parses official Groq rate-limit response headers (case-insensitive).
 */
export function parseGroqRateLimitHeaders(
  getHeader: (name: string) => string | null | undefined,
  now: Date = new Date()
): GroqProviderRateLimits | null {
  const limitRequests = parseOptionalInt(getHeader('x-ratelimit-limit-requests'));
  const remainingRequests = parseOptionalInt(getHeader('x-ratelimit-remaining-requests'));
  const resetRequests = getHeader('x-ratelimit-reset-requests')?.trim() || null;
  const limitTokens = parseOptionalInt(getHeader('x-ratelimit-limit-tokens'));
  const remainingTokens = parseOptionalInt(getHeader('x-ratelimit-remaining-tokens'));
  const resetTokens = getHeader('x-ratelimit-reset-tokens')?.trim() || null;
  const retryAfterSeconds = parseOptionalInt(getHeader('retry-after'));

  if (
    limitRequests === null &&
    remainingRequests === null &&
    limitTokens === null &&
    remainingTokens === null &&
    retryAfterSeconds === null
  ) {
    return null;
  }

  return {
    limitRequests,
    remainingRequests,
    resetRequests,
    limitTokens,
    remainingTokens,
    resetTokens,
    retryAfterSeconds,
    updatedAt: now.toISOString(),
  };
}

/**
 * Computes honest daily UTC quota combining our internal 1000/day target
 * with real Groq account headers. Never claims 1000 are available if Groq's
 * observed account limit or remaining quota is smaller.
 */
export function computeEffectiveGroqQuota(params: {
  internalUsedToday: number;
  targetDailyLimit?: number;
  providerLimits?: GroqProviderRateLimits | null;
  now?: Date;
}): EffectiveGroqQuota {
  const now = params.now ?? new Date();
  const target = params.targetDailyLimit ?? GROQ_DAILY_TARGET;
  const used = Math.max(0, Math.floor(params.internalUsedToday));
  const p = params.providerLimits ?? null;

  const providerLimit = p?.limitRequests ?? null;
  const providerRemaining = p?.remainingRequests ?? null;

  const effectiveDailyLimit =
    providerLimit !== null ? Math.min(target, providerLimit) : target;

  const cappedByProvider = providerLimit !== null && providerLimit < target;

  const internalRemaining = Math.max(0, effectiveDailyLimit - used);
  const remainingToday =
    providerRemaining !== null
      ? Math.max(0, Math.min(internalRemaining, providerRemaining))
      : internalRemaining;

  const effectiveUsed =
    providerLimit !== null && providerRemaining !== null
      ? Math.max(used, Math.max(0, effectiveDailyLimit - remainingToday))
      : Math.min(used, effectiveDailyLimit);

  return {
    utcDate: getUtcDayKey(now),
    nextUtcResetIso: getNextUtcMidnightIso(now),
    targetDailyLimit: target,
    effectiveDailyLimit,
    usedToday: effectiveUsed,
    remainingToday,
    cappedByProvider,
    providerLimitRequests: providerLimit,
    providerRemainingRequests: providerRemaining,
    providerResetRequests: p?.resetRequests ?? null,
    providerLimitTokens: p?.limitTokens ?? null,
    providerRemainingTokens: p?.remainingTokens ?? null,
    canSend: remainingToday > 0,
    quotaSource: providerLimit !== null ? 'provider_and_internal' : 'internal_target_unverified',
  };
}

/**
 * Builds the Arabic/Iraqi/English system instruction for DABERHA AI Fast / FREE AI mode.
 */
export function buildGroqSystemPrompt(dialect: GroqDialect = 'iraqi'): string {
  const formattingRule =
    'نظّم إجاباتك بوضوح باستخدام Markdown احترافي: عناوين، قوائم مرتبة، جداول Markdown عند المقارنة، وكتل كود برمجي محددة اللغة (مثل ```python أو ```ts) عند كتابة الأكواد.';

  switch (dialect) {
    case 'english':
      return `You are the DABERHA AI assistant.${DABERHA_IDENTITY_SYSTEM_RULE_EN} Reply in clear, accurate, helpful English. Format your answers using clean Markdown with headings, tables for comparisons, and syntax-tagged fenced code blocks for code.`;
    case 'msa':
      return `أنت مساعد DABERHA AI الذكي.${DABERHA_IDENTITY_SYSTEM_RULE_AR} أجب باللغة العربية الفصحى الواضحة والدقيقة والمهذبة. ${formattingRule}`;
    case 'iraqi':
    default:
      return `أنت مساعد DABERHA AI الذكي.${DABERHA_IDENTITY_SYSTEM_RULE_AR} أجب بلغة عربية طبيعية قريبة من اللهجة العراقية المهذبة والودودة والواضحة في الحوار العام، مع استخدام المصطلحات العلمية والبرمجية بدقة عالية. ${formattingRule}`;
  }
}

/**
 * Translates Fast-engine HTTP errors into clear, safe Arabic user-facing DABERHA AI errors without leaking secrets or vendor names.
 */
export function translateGroqHttpError(
  status: number,
  providerMessage?: string,
  retryAfterSec?: number | null
): { statusCode: number; errorAr: string; code: string } {
  const lower = (providerMessage || '').toLowerCase();

  if (status === 401 || status === 403 || lower.includes('invalid api key')) {
    return {
      statusCode: 401,
      code: 'GROQ_AUTH_ERROR',
      errorAr:
        'تعذّر التحقق من صلاحية المحرك السريع في DABERHA AI حالياً (401). يرجى التواصل مع إدارة المنصة أو المحاولة لاحقاً.',
    };
  }

  if (status === 429 || lower.includes('rate limit') || lower.includes('quota')) {
    const waitHint =
      retryAfterSec && retryAfterSec > 0
        ? ` يرجى المحاولة بعد ${retryAfterSec} ثانية.`
        : ' يمكنك اختيار وضع تشغيل آخر من القائمة أو الانتظار حتى إعادة ضبط الحصة.';
    return {
      statusCode: 429,
      code: 'GROQ_RATE_LIMIT',
      errorAr: `وصل وضع التشغيل المختار في DABERHA AI إلى حد الطلبات المؤقت حالياً (429). لم يُحتسب هذا الطلب ضمن حصتك اليومية.${waitHint}`,
    };
  }

  if (status === 404 || lower.includes('model_not_found') || lower.includes('decommissioned')) {
    return {
      statusCode: 400,
      code: 'GROQ_MODEL_UNAVAILABLE',
      errorAr: 'وضع التشغيل المختار في DABERHA AI لم يعد متاحاً حالياً. يرجى اختيار وضع آخر من القائمة المحدّثة.',
    };
  }

  if (status === 400) {
    return {
      statusCode: 400,
      code: 'GROQ_BAD_REQUEST',
      errorAr: 'الطلب المرسل غير صالح أو يتجاوز طول السياق المسموح لهذا الوضع. جرّب تقصير الرسالة أو بدء محادثة جديدة.',
    };
  }

  return {
    statusCode: status >= 500 ? 502 : 500,
    code: 'GROQ_UPSTREAM_ERROR',
    errorAr:
      'حدث خطأ مؤقت في خادم DABERHA AI (500). لم يُحتسب هذا الطلب ضمن حصتك اليومية، يرجى المحاولة مرة أخرى بعد قليل.',
  };
}
