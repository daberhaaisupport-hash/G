/**
 * DABERHA AI API CENTER – Core Pure Logic
 *
 * Pure, deterministic helpers for:
 * - Dynamic 5-tier plan limits (Free, Basic, Advanced, Professional/Pro, Ultra)
 * - Asia/Baghdad daily quota window & next midnight reset calculation
 * - Cryptographically strong API key generation, SHA-256 hashing, masking & validation
 * - Strict OpenAI-compatible Chat Completions request validation & response/SSE builders
 * - Zero-paid-model policy enforcement & shared account quota evaluation
 */

import crypto from 'crypto';
import type { DaberhaEngineId } from './freeMultiEngineLogic.ts';

export type ApiPlanTierKey = 'free' | 'basic' | 'advanced' | 'pro' | 'ultra';

export interface ApiPlanLimitConfig {
  planTier: ApiPlanTierKey;
  displayNameEn: string;
  displayNameAr: string;
  maxKeys: number;
  dailyRequestLimit: number;
  rpmLimit: number;
}

export const API_PLAN_ORDER: readonly ApiPlanTierKey[] = [
  'free',
  'basic',
  'advanced',
  'pro',
  'ultra',
] as const;

export const DEFAULT_API_PLAN_LIMITS: Record<ApiPlanTierKey, ApiPlanLimitConfig> = {
  free: {
    planTier: 'free',
    displayNameEn: 'Free',
    displayNameAr: 'المجانية (Free)',
    maxKeys: 1,
    dailyRequestLimit: 100,
    rpmLimit: 20,
  },
  basic: {
    planTier: 'basic',
    displayNameEn: 'Basic',
    displayNameAr: 'الأساسية (Basic)',
    maxKeys: 3,
    dailyRequestLimit: 500,
    rpmLimit: 40,
  },
  advanced: {
    planTier: 'advanced',
    displayNameEn: 'Advanced',
    displayNameAr: 'المتقدمة (Advanced)',
    maxKeys: 5,
    dailyRequestLimit: 1500,
    rpmLimit: 60,
  },
  pro: {
    planTier: 'pro',
    displayNameEn: 'Professional',
    displayNameAr: 'الاحترافية (Professional)',
    maxKeys: 10,
    dailyRequestLimit: 5000,
    rpmLimit: 90,
  },
  ultra: {
    planTier: 'ultra',
    displayNameEn: 'Ultra',
    displayNameAr: 'ألترا (Ultra)',
    maxKeys: 20,
    dailyRequestLimit: 15000,
    rpmLimit: 120,
  },
};

export interface DefaultApiModelDefinition {
  modelSlug: string;
  displayName: string;
  provider: string;
  backingEngine: DaberhaEngineId;
  descriptionAr: string;
  descriptionEn: string;
  isEnabled: boolean;
  isFreeVerified: boolean;
  freePolicyNoteAr: string;
  freePolicyNoteEn: string;
  priorityOrder: number;
}

export const DEFAULT_API_MODELS: readonly DefaultApiModelDefinition[] = [
  {
    modelSlug: 'auto',
    displayName: 'DABERHA AI Auto (Free)',
    provider: 'auto',
    backingEngine: 'auto',
    descriptionAr: 'يختار تلقائياً أفضل نموذج مجاني متاح ($0) مع تحويل تلقائي عند الضغط دون أي تكلفة مدفوعة.',
    descriptionEn: 'Automatically selects the best verified $0 free model with zero-cost failover.',
    isEnabled: true,
    isFreeVerified: true,
    freePolicyNoteAr: 'مجاني 100% — يوجّه حصراً إلى المحركات المجانية المُتحقَّق منها ($0.00).',
    freePolicyNoteEn: '100% Free — routes exclusively to verified $0.00 free engines.',
    priorityOrder: 1,
  },
  {
    modelSlug: 'daberha-groq-free',
    displayName: 'Groq Free (Fast Inference)',
    provider: 'groq',
    backingEngine: 'groq',
    descriptionAr: 'محرك Groq المجاني فائق السرعة للنماذج المفتوحة (Llama / Qwen) واستجابة فورية.',
    descriptionEn: 'Ultra-fast Groq free-tier inference for open-weight models (Llama / Qwen).',
    isEnabled: true,
    isFreeVerified: true,
    freePolicyNoteAr: 'مجاني ضمن حصة Groq المجانية الرسمية ($0.00).',
    freePolicyNoteEn: 'Free under official Groq free tier ($0.00).',
    priorityOrder: 2,
  },
  {
    modelSlug: 'daberha-gemini-free',
    displayName: 'Gemini Free',
    provider: 'gemini',
    backingEngine: 'gemini',
    descriptionAr: 'نماذج Google Gemini المجانية للغة العربية والإنجليزية والتحليل والبرمجة.',
    descriptionEn: 'Google Gemini free-tier models for Arabic, English, reasoning, and coding.',
    isEnabled: true,
    isFreeVerified: true,
    freePolicyNoteAr: 'مجاني عبر طبقة Google AI API المجانية الرسمية ($0.00).',
    freePolicyNoteEn: 'Free via official Google AI API free tier ($0.00).',
    priorityOrder: 3,
  },
  {
    modelSlug: 'daberha-gpt-free',
    displayName: 'DABERHA GPT (Open-Weight Free)',
    provider: 'gpt',
    backingEngine: 'gpt',
    descriptionAr: 'نماذج GPT-OSS مفتوحة الأوزان المستضافة مجاناً على مزودي Groq / OpenRouter.',
    descriptionEn: 'Open-weight GPT-OSS models hosted for free on Groq / OpenRouter.',
    isEnabled: true,
    isFreeVerified: true,
    freePolicyNoteAr: 'مجاني 100% عبر نماذج GPT-OSS المفتوحة (وليس عبر خدمة مدفوعة).',
    freePolicyNoteEn: '100% Free via open-weight GPT-OSS hosts (never paid ChatGPT API).',
    priorityOrder: 4,
  },
  {
    modelSlug: 'daberha-openrouter-free',
    displayName: 'OpenRouter Free Models',
    provider: 'openrouter',
    backingEngine: 'openrouter',
    descriptionAr: 'نماذج كتالوج OpenRouter المجانية الرسمية فقط (:free بسعر إدخال وإخراج 0$).',
    descriptionEn: 'Official OpenRouter :free catalog models verified at $0.00 input/output.',
    isEnabled: true,
    isFreeVerified: true,
    freePolicyNoteAr: 'مجاني 100% — يتم التحقق من سعر $0.00 قبل كل طلب.',
    freePolicyNoteEn: '100% Free — $0.00 pricing verified before every request.',
    priorityOrder: 5,
  },
  {
    modelSlug: 'daberha-ultra',
    displayName: 'DABERHA ULTRA (Policy-Gated)',
    provider: 'daberha-ultra',
    backingEngine: 'daberha-ultra',
    descriptionAr: 'محرك DABERHA ULTRA (NVIDIA Nemotron) — يُفعّل فقط وفق سياسة مجانية صريحة ومثبتة من الإدارة.',
    descriptionEn: 'DABERHA ULTRA (NVIDIA Nemotron) — enabled only under an admin-verified free quota policy.',
    isEnabled: false,
    isFreeVerified: false,
    freePolicyNoteAr: 'معطّل افتراضياً حتى تتحقق الإدارة من توفر حصة مجانية صريحة دون فوترة.',
    freePolicyNoteEn: 'Disabled by default until an admin verifies an explicit non-billed free quota policy.',
    priorityOrder: 6,
  },
] as const;

export const API_KEY_PREFIX = 'dbr_live_';
export const MAX_CHAT_MESSAGES = 40;
export const MAX_SINGLE_MESSAGE_CHARS = 16_000;
export const MAX_TOTAL_PROMPT_CHARS = 64_000;
export const MAX_COMPLETION_TOKENS = 4096;
export const DEFAULT_COMPLETION_TOKENS = 1024;
export const BAGHDAD_UTC_OFFSET_MS = 3 * 60 * 60 * 1000; // Asia/Baghdad is UTC+3 year-round (no DST)

/**
 * Normalizes a raw subscription tier string into one of the 5 API Center plan tiers.
 * Preserves 'advanced' distinctly while mapping 'professional' -> 'pro'.
 */
export function normalizeApiPlanTier(rawTier: string | null | undefined): ApiPlanTierKey {
  const clean = (rawTier || '').trim().toLowerCase();
  if (clean === 'ultra' || clean === 'premium') return 'ultra';
  if (clean === 'pro' || clean === 'professional') return 'pro';
  if (clean === 'advanced') return 'advanced';
  if (clean === 'basic') return 'basic';
  return 'free';
}

/**
 * Resolves the user's API plan tier from existing subscription entitlement data.
 * Never trusts client-supplied tiers; reads exclusively from DB entitlement state.
 */
export function resolveApiPlanTierFromSubscription(params: {
  effectiveTier: string;
  rawSubscriptionTier?: string | null;
  subscriptionStatus?: string | null;
  subscriptionExpiresAt?: Date | string | null;
  now?: Date;
}): ApiPlanTierKey {
  const now = params.now ?? new Date();
  if (params.rawSubscriptionTier && params.subscriptionStatus === 'active') {
    const exp = params.subscriptionExpiresAt
      ? params.subscriptionExpiresAt instanceof Date
        ? params.subscriptionExpiresAt
        : new Date(params.subscriptionExpiresAt)
      : null;
    if (exp && !Number.isNaN(exp.getTime()) && exp.getTime() > now.getTime()) {
      const rawClean = params.rawSubscriptionTier.trim().toLowerCase();
      if (rawClean === 'advanced') return 'advanced';
    }
  }
  return normalizeApiPlanTier(params.effectiveTier);
}

/**
 * Returns the YYYY-MM-DD calendar date in Asia/Baghdad timezone (UTC+3, no DST).
 */
export function getBaghdadDateKey(now: Date = new Date()): string {
  const baghdadMs = now.getTime() + BAGHDAD_UTC_OFFSET_MS;
  const d = new Date(baghdadMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Returns the ISO timestamp of the next midnight (00:00:00) in Asia/Baghdad timezone.
 */
export function getNextBaghdadResetIso(now: Date = new Date()): string {
  const baghdadMs = now.getTime() + BAGHDAD_UTC_OFFSET_MS;
  const d = new Date(baghdadMs);
  const nextMidnightBaghdadUtcMs =
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0) -
    BAGHDAD_UTC_OFFSET_MS;
  return new Date(nextMidnightBaghdadUtcMs).toISOString();
}

/**
 * Returns the last N calendar date keys (oldest to newest) in Asia/Baghdad timezone.
 */
export function getRecentBaghdadDateKeys(days = 7, now: Date = new Date()): string[] {
  const safeDays = Math.max(1, Math.min(30, Math.floor(days)));
  const keys: string[] = [];
  for (let i = safeDays - 1; i >= 0; i--) {
    const t = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    keys.push(getBaghdadDateKey(t));
  }
  return keys;
}

/**
 * Generates a cryptographically strong DABERHA AI API key (256-bit CSPRNG).
 * Only the SHA-256 hash, short prefix, and last 4 chars are ever stored in PostgreSQL.
 */
export function generateDaberhaApiKey(): {
  rawKey: string;
  keyHash: string;
  keyPrefix: string;
  keyLast4: string;
} {
  const randomSecret = crypto.randomBytes(32).toString('base64url'); // 43 URL-safe chars, 256 bits entropy
  const rawKey = `${API_KEY_PREFIX}${randomSecret}`;
  const keyHash = hashDaberhaApiKey(rawKey);
  const keyPrefix = rawKey.slice(0, API_KEY_PREFIX.length + 6); // e.g. 'dbr_live_Ab12Cd'
  const keyLast4 = rawKey.slice(-4);
  return { rawKey, keyHash, keyPrefix, keyLast4 };
}

export function hashDaberhaApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey.trim()).digest('hex');
}

export function timingSafeHashEqual(aHex: string, bHex: string): boolean {
  if (!aHex || !bHex || aHex.length !== bHex.length) return false;
  try {
    const a = Buffer.from(aHex, 'hex');
    const b = Buffer.from(bHex, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function isValidApiKeyFormat(rawKey: string | null | undefined): boolean {
  if (!rawKey || typeof rawKey !== 'string') return false;
  const trimmed = rawKey.trim();
  return /^dbr_live_[A-Za-z0-9_-]{32,80}$/.test(trimmed);
}

export function maskApiKey(keyPrefix: string, keyLast4: string): string {
  return `${keyPrefix}...${keyLast4}`;
}

export function hashIpForLog(ip: string | null | undefined): string {
  const clean = (ip || 'unknown').trim();
  return crypto.createHash('sha256').update(`daberha-api-ip:${clean}`).digest('hex').slice(0, 16);
}

export function sanitizeApiKeyName(rawName: unknown): { ok: true; name: string } | { ok: false; error: string } {
  if (typeof rawName !== 'string') {
    return { ok: false, error: 'يرجى إدخال اسم صالح لمفتاح API.' };
  }
  const clean = rawName.replace(/[\r\n\t]+/g, ' ').trim();
  if (clean.length < 2) {
    return { ok: false, error: 'يجب أن يكون اسم المفتاح حرفين على الأقل.' };
  }
  if (clean.length > 60) {
    return { ok: false, error: 'اسم المفتاح يجب ألا يتجاوز 60 حرفاً.' };
  }
  return { ok: true, name: clean };
}

/**
 * Pure check for whether an account can create an additional API key under its active plan limit.
 * On downgrade, existing keys are preserved, and creation is blocked until activeKeyCount < maxKeys.
 */
export function evaluateKeyCreationEligibility(params: {
  activeKeyCount: number;
  maxKeys: number;
  isApiSuspended?: boolean;
}): { allowed: boolean; remainingSlots: number; overLimitBy: number; reasonAr?: string } {
  const maxKeys = Math.max(0, Math.floor(params.maxKeys));
  const activeKeyCount = Math.max(0, Math.floor(params.activeKeyCount));
  if (params.isApiSuspended) {
    return {
      allowed: false,
      remainingSlots: 0,
      overLimitBy: Math.max(0, activeKeyCount - maxKeys),
      reasonAr: 'تم تعليق صلاحية API لهذا الحساب من قِبل الإدارة.',
    };
  }
  const overLimitBy = Math.max(0, activeKeyCount - maxKeys);
  const remainingSlots = Math.max(0, maxKeys - activeKeyCount);
  if (activeKeyCount >= maxKeys) {
    return {
      allowed: false,
      remainingSlots: 0,
      overLimitBy,
      reasonAr:
        overLimitBy > 0
          ? `لديك حالياً ${activeKeyCount} مفاتيح نشطة بينما حد باقتك الحالية هو ${maxKeys}. تم الاحتفاظ بمفاتيحك الحالية ولكن لا يمكن إنشاء مفاتيح جديدة حتى يصبح العدد ضمن الحد أو ترقية الباقة.`
          : `وصلت للحد الأقصى لعدد مفاتيح API النشطة في باقتك الحالية (${maxKeys}). يمكنك إلغاء مفتاح قديم أو ترقية باقتك.`,
    };
  }
  return { allowed: true, remainingSlots, overLimitBy: 0 };
}

/**
 * Evaluates shared account daily quota.
 */
export function evaluateDailyQuota(params: {
  usedRequests: number;
  dailyLimit: number;
}): { allowed: boolean; used: number; limit: number; remaining: number; percentUsed: number } {
  const limit = Math.max(0, Math.floor(params.dailyLimit));
  const used = Math.max(0, Math.floor(params.usedRequests));
  const remaining = Math.max(0, limit - used);
  const percentUsed = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  return {
    allowed: used < limit,
    used,
    limit,
    remaining,
    percentUsed,
  };
}

export interface ValidatedChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ValidatedChatCompletionRequest {
  model: string;
  messages: ValidatedChatMessage[];
  stream: boolean;
  temperature?: number;
  topP?: number;
  maxTokens: number;
  totalChars: number;
}

/**
 * Validates an OpenAI-compatible POST /api/v1/chat/completions payload strictly.
 */
export function validateChatCompletionRequest(
  body: unknown
): { ok: true; data: ValidatedChatCompletionRequest } | { ok: false; code: string; message: string; param?: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {
      ok: false,
      code: 'invalid_request_error',
      message: 'Request body must be a valid JSON object.',
    };
  }

  const raw = body as Record<string, unknown>;
  const rawModel = raw.model === undefined ? 'auto' : raw.model;
  if (typeof rawModel !== 'string' || rawModel.trim().length === 0 || rawModel.trim().length > 80) {
    return {
      ok: false,
      code: 'invalid_model',
      param: 'model',
      message: 'Field "model" must be a non-empty string (e.g. "auto").',
    };
  }
  const model = rawModel.trim().toLowerCase();

  if (!Array.isArray(raw.messages) || raw.messages.length === 0) {
    return {
      ok: false,
      code: 'invalid_messages',
      param: 'messages',
      message: 'Field "messages" must be a non-empty array of chat messages.',
    };
  }

  if (raw.messages.length > MAX_CHAT_MESSAGES) {
    return {
      ok: false,
      code: 'messages_limit_exceeded',
      param: 'messages',
      message: `Maximum ${MAX_CHAT_MESSAGES} messages are allowed per request.`,
    };
  }

  const normalizedMessages: ValidatedChatMessage[] = [];
  let totalChars = 0;
  let hasUserMessage = false;

  for (let i = 0; i < raw.messages.length; i++) {
    const item = raw.messages[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return {
        ok: false,
        code: 'invalid_messages',
        param: `messages[${i}]`,
        message: `Message at index ${i} must be an object with "role" and "content".`,
      };
    }
    const rec = item as Record<string, unknown>;
    const role = typeof rec.role === 'string' ? rec.role.trim().toLowerCase() : '';
    if (role !== 'system' && role !== 'user' && role !== 'assistant') {
      return {
        ok: false,
        code: 'invalid_role',
        param: `messages[${i}].role`,
        message: `Unsupported role "${String(rec.role)}". Allowed roles: system, user, assistant.`,
      };
    }

    let contentStr = '';
    if (typeof rec.content === 'string') {
      contentStr = rec.content;
    } else if (Array.isArray(rec.content)) {
      // Support OpenAI multi-part text content array cleanly
      const textParts: string[] = [];
      for (const part of rec.content) {
        if (part && typeof part === 'object' && (part as Record<string, unknown>).type === 'text') {
          const txt = (part as Record<string, unknown>).text;
          if (typeof txt === 'string') textParts.push(txt);
        }
      }
      contentStr = textParts.join('\n');
    } else {
      return {
        ok: false,
        code: 'invalid_content',
        param: `messages[${i}].content`,
        message: `Message content at index ${i} must be a non-empty string.`,
      };
    }

    const trimmedContent = contentStr.trim();
    if (!trimmedContent) {
      return {
        ok: false,
        code: 'empty_content',
        param: `messages[${i}].content`,
        message: `Message content at index ${i} cannot be empty.`,
      };
    }
    if (trimmedContent.length > MAX_SINGLE_MESSAGE_CHARS) {
      return {
        ok: false,
        code: 'content_too_large',
        param: `messages[${i}].content`,
        message: `Message at index ${i} exceeds the maximum allowed length of ${MAX_SINGLE_MESSAGE_CHARS} characters.`,
      };
    }

    totalChars += trimmedContent.length;
    if (totalChars > MAX_TOTAL_PROMPT_CHARS) {
      return {
        ok: false,
        code: 'payload_too_large',
        param: 'messages',
        message: `Total messages length exceeds the maximum allowed ${MAX_TOTAL_PROMPT_CHARS} characters.`,
      };
    }

    if (role === 'user') hasUserMessage = true;
    normalizedMessages.push({ role, content: trimmedContent });
  }

  if (!hasUserMessage) {
    return {
      ok: false,
      code: 'missing_user_message',
      param: 'messages',
      message: 'At least one message with role "user" is required.',
    };
  }

  const stream = raw.stream === undefined ? false : raw.stream;
  if (typeof stream !== 'boolean') {
    return {
      ok: false,
      code: 'invalid_stream',
      param: 'stream',
      message: 'Field "stream" must be a boolean.',
    };
  }

  let temperature: number | undefined;
  if (raw.temperature !== undefined) {
    if (typeof raw.temperature !== 'number' || !Number.isFinite(raw.temperature) || raw.temperature < 0 || raw.temperature > 2) {
      return {
        ok: false,
        code: 'invalid_temperature',
        param: 'temperature',
        message: 'Field "temperature" must be a number between 0 and 2.',
      };
    }
    temperature = raw.temperature;
  }

  let topP: number | undefined;
  if (raw.top_p !== undefined) {
    if (typeof raw.top_p !== 'number' || !Number.isFinite(raw.top_p) || raw.top_p <= 0 || raw.top_p > 1) {
      return {
        ok: false,
        code: 'invalid_top_p',
        param: 'top_p',
        message: 'Field "top_p" must be a number between 0 (exclusive) and 1.',
      };
    }
    topP = raw.top_p;
  }

  let maxTokens = DEFAULT_COMPLETION_TOKENS;
  const rawMax = raw.max_tokens ?? raw.max_completion_tokens;
  if (rawMax !== undefined) {
    if (typeof rawMax !== 'number' || !Number.isInteger(rawMax) || rawMax < 1 || rawMax > MAX_COMPLETION_TOKENS) {
      return {
        ok: false,
        code: 'invalid_max_tokens',
        param: 'max_tokens',
        message: `Field "max_tokens" must be an integer between 1 and ${MAX_COMPLETION_TOKENS}.`,
      };
    }
    maxTokens = rawMax;
  }

  return {
    ok: true,
    data: {
      model,
      messages: normalizedMessages,
      stream,
      temperature,
      topP,
      maxTokens,
      totalChars,
    },
  };
}

export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  // Works reliably for both Arabic UTF-8 and English text
  return Math.max(1, Math.ceil(text.length / 3.5));
}

export function buildOpenAiErrorPayload(params: {
  message: string;
  type:
    | 'invalid_request_error'
    | 'authentication_error'
    | 'permission_error'
    | 'rate_limit_error'
    | 'service_unavailable_error'
    | 'server_error';
  code: string;
  param?: string | null;
}) {
  return {
    error: {
      message: params.message,
      type: params.type,
      param: params.param ?? null,
      code: params.code,
    },
  };
}

export function buildOpenAiChatCompletionResponse(params: {
  requestId: string;
  model: string;
  requestedModel: string;
  provider: string;
  content: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  createdUnix?: number;
}) {
  const created = params.createdUnix ?? Math.floor(Date.now() / 1000);
  return {
    id: params.requestId,
    object: 'chat.completion',
    created,
    model: params.model,
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: params.content,
        },
        finish_reason: 'stop',
      },
    ],
    usage: {
      prompt_tokens: params.promptTokens,
      completion_tokens: params.completionTokens,
      total_tokens: params.promptTokens + params.completionTokens,
    },
    daberha: {
      requested_model: params.requestedModel,
      actual_model: params.model,
      provider: params.provider,
      latency_ms: params.latencyMs,
      cost_usd: 0,
      free_tier_verified: true,
    },
  };
}

export function buildOpenAiSseChunk(params: {
  requestId: string;
  model: string;
  createdUnix: number;
  delta: { role?: 'assistant'; content?: string };
  finishReason?: 'stop' | null;
  daberhaMeta?: {
    requested_model: string;
    actual_model: string;
    provider: string;
    latency_ms: number;
    cost_usd: 0;
    free_tier_verified: true;
  };
}): string {
  const payload: Record<string, unknown> = {
    id: params.requestId,
    object: 'chat.completion.chunk',
    created: params.createdUnix,
    model: params.model,
    choices: [
      {
        index: 0,
        delta: params.delta,
        finish_reason: params.finishReason ?? null,
      },
    ],
  };
  if (params.daberhaMeta) {
    payload.daberha = params.daberhaMeta;
  }
  return `data: ${JSON.stringify(payload)}\n\n`;
}

/**
 * Formats multi-turn conversation messages cleanly for single-prompt free engines
 * while preserving full conversation context and Arabic UTF-8 fidelity.
 */
export function buildMultiTurnPromptParts(messages: ValidatedChatMessage[]): {
  systemInstruction: string;
  prompt: string;
} {
  const systemParts: string[] = [];
  const turns: ValidatedChatMessage[] = [];
  for (const m of messages) {
    if (m.role === 'system') {
      systemParts.push(m.content);
    } else {
      turns.push(m);
    }
  }
  const systemInstruction =
    systemParts.join('\n\n').trim() ||
    'You are DABERHA AI, a helpful, accurate assistant. Respond naturally in the user language (Arabic or English).';

  if (turns.length === 1 && turns[0].role === 'user') {
    return { systemInstruction, prompt: turns[0].content };
  }

  const transcript = turns
    .map((t) => `${t.role === 'assistant' ? 'Assistant' : 'User'}: ${t.content}`)
    .join('\n\n');
  return {
    systemInstruction,
    prompt: `${transcript}\n\nAssistant:`,
  };
}

/**
 * Detects Google AI Studio private preview proxy hosts (ais-dev-*.run.app / ais-pre-*.run.app)
 * which intercept external unauthenticated HTTP clients with HTTP 302 -> /__cookie_check.html.
 */
export function isAiStudioPreviewOrigin(urlOrHost: string | undefined | null): boolean {
  const raw = (urlOrHost || '').trim();
  if (!raw) return false;
  let host = raw.toLowerCase();
  try {
    if (host.includes('://')) {
      host = new URL(host).hostname.toLowerCase();
    } else {
      host = host.split('/')[0].split(':')[0].toLowerCase();
    }
  } catch {
    host = host.split('/')[0].split(':')[0].toLowerCase();
  }
  return /^ais-(?:dev|pre)-[a-z0-9.-]+\.run\.app$/.test(host);
}

/**
 * Resolves the canonical API Base URL for external developers and reports whether
 * the current host is sitting behind the AI Studio Preview Cookie Check proxy.
 */
export function resolvePublicApiBaseUrl(params: {
  configuredPublicApiUrl?: string | null;
  currentOrigin?: string | null;
}): {
  baseUrl: string;
  isPreviewProxy: boolean;
  isPublicReady: boolean;
} {
  const normalizeUrl = (input?: string | null): string => {
    const trimmed = (input || '').trim().replace(/\/+$/, '');
    if (!trimmed) return '';
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      return '';
    }
  };

  const configured = normalizeUrl(params.configuredPublicApiUrl);
  if (configured) {
    const preview = isAiStudioPreviewOrigin(configured);
    return {
      baseUrl: configured,
      isPreviewProxy: preview,
      isPublicReady: !preview,
    };
  }

  const current = normalizeUrl(params.currentOrigin);
  if (current) {
    const preview = isAiStudioPreviewOrigin(current);
    const isLocal = /^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?$/i.test(current);
    return {
      baseUrl: current,
      isPreviewProxy: preview,
      isPublicReady: !preview && !isLocal,
    };
  }

  return {
    baseUrl: 'https://api.daberha.ai',
    isPreviewProxy: false,
    isPublicReady: false,
  };
}

/**
 * Token-only CORS origin resolution for /api/v1/* (NEVER sets Access-Control-Allow-Credentials).
 * - If API_ALLOWED_ORIGINS is empty or '*', permits any external developer origin with '*'.
 * - If API_ALLOWED_ORIGINS lists explicit origins (comma-separated), reflects only exact matches.
 */
export function resolveGatewayCorsOrigin(
  requestOrigin: string | undefined,
  allowedOriginsEnv?: string
): { allowOrigin: string | null; varyOrigin: boolean } {
  const rawList = (allowedOriginsEnv || '').trim();
  if (!rawList || rawList === '*') {
    return { allowOrigin: '*', varyOrigin: false };
  }

  const allowed = rawList
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean);

  if (allowed.includes('*')) {
    return { allowOrigin: '*', varyOrigin: false };
  }

  const origin = (requestOrigin || '').trim().replace(/\/+$/, '');
  if (!origin) {
    return { allowOrigin: null, varyOrigin: true };
  }

  const normalized = origin.toLowerCase();
  if (allowed.includes(normalized)) {
    return { allowOrigin: origin, varyOrigin: true };
  }
  return { allowOrigin: null, varyOrigin: true };
}

