import { and, eq, gte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { usageLogs } from '../db/schema.ts';
import {
  computeEffectiveGroqQuota,
  filterGroqChatModels,
  getUtcDayKey,
  getUtcDayStart,
  GROQ_DAILY_TARGET,
  parseGroqRateLimitHeaders,
  translateGroqHttpError,
  type EffectiveGroqQuota,
  type GroqChatModelInfo,
  type GroqProviderRateLimits,
} from '../utils/groqLogic.ts';
import { parseJsonStringSafe } from '../utils/safeJson.ts';

const GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models';
const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';

export class GroqServiceError extends Error {
  statusCode: number;
  code: string;
  retryAfterSec: number | null;
  constructor(message: string, statusCode = 500, code = 'GROQ_ERROR', retryAfterSec: number | null = null) {
    super(message);
    this.name = 'GroqServiceError';
    this.statusCode = statusCode;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

/**
 * Strictly reads process.env.GROQ_API_KEY on the server only.
 * Never exposed to client responses or console logs.
 */
function getGroqApiKey(): string | undefined {
  const direct = process.env.GROQ_API_KEY?.trim();
  if (direct && direct.length > 8 && direct !== 'MY_GROQ_API_KEY') {
    return direct;
  }
  for (const [envName, envVal] of Object.entries(process.env)) {
    const normalized = envName.trim().toUpperCase();
    if (normalized === 'GROQ_API_KEY' && typeof envVal === 'string') {
      const cleaned = envVal.trim();
      if (cleaned.length > 8 && cleaned !== 'MY_GROQ_API_KEY') {
        return cleaned;
      }
    }
  }
  return undefined;
}

export function isGroqConfigured(): boolean {
  return Boolean(getGroqApiKey());
}

// Cache live fetched Groq chat models with stale-while-revalidate (0ms read after boot warmup)
let modelsCache: {
  models: GroqChatModelInfo[];
  fetchedAt: number;
  connected: boolean;
  lastError: string | null;
} | null = null;
let modelsRefreshInFlight: Promise<void> | null = null;

// Track real observed Groq provider rate-limit headers per model (resets automatically on UTC day rollover)
let observedProviderLimitsDay = getUtcDayKey();
const providerLimitsByModel = new Map<string, GroqProviderRateLimits>();

// Fast in-memory UTC counter synchronized with Cloud SQL (eliminates blocking SELECT count(*) on every chat request)
let fallbackMemoryDay = getUtcDayKey();
let fallbackMemorySuccessCount = 0;
let dbCountSyncedAt = 0;
const DB_COUNT_SYNC_TTL_MS = 30_000;

function ensureUtcMemoryFresh() {
  const today = getUtcDayKey();
  if (observedProviderLimitsDay !== today) {
    observedProviderLimitsDay = today;
    providerLimitsByModel.clear();
  }
  if (fallbackMemoryDay !== today) {
    fallbackMemoryDay = today;
    fallbackMemorySuccessCount = 0;
    dbCountSyncedAt = 0;
  }
}

export function getObservedProviderLimits(modelId?: string): GroqProviderRateLimits | null {
  ensureUtcMemoryFresh();
  if (modelId && providerLimitsByModel.has(modelId)) {
    return providerLimitsByModel.get(modelId) || null;
  }
  const first = providerLimitsByModel.values().next();
  return first.done ? null : first.value;
}

export function getAllObservedProviderLimits(): Record<string, GroqProviderRateLimits> {
  ensureUtcMemoryFresh();
  return Object.fromEntries(providerLimitsByModel.entries());
}

/**
 * Fetches live active chat models directly from the user's Groq account.
 */
export async function getLiveGroqModels(forceRefresh = false): Promise<{
  connected: boolean;
  models: GroqChatModelInfo[];
  defaultModel: string | null;
  error: string | null;
}> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    return {
      connected: false,
      models: [],
      defaultModel: null,
      error: 'خدمة الوضع السريع المجاني في DABERHA AI غير مهيأة على الخادم حالياً.',
    };
  }

  const now = Date.now();
  if (!forceRefresh && modelsCache && modelsCache.models.length > 0) {
    const age = now - modelsCache.fetchedAt;
    if (age < 5 * 60_000) {
      return {
        connected: modelsCache.connected,
        models: modelsCache.models,
        defaultModel: modelsCache.models[0]?.id ?? null,
        error: modelsCache.lastError,
      };
    }
    // Stale-while-revalidate: serve warm cache in 0ms and refresh silently in background
    if (!modelsRefreshInFlight) {
      modelsRefreshInFlight = getLiveGroqModels(true)
        .then(() => {})
        .catch(() => {})
        .finally(() => {
          modelsRefreshInFlight = null;
        });
    }
    return {
      connected: modelsCache.connected,
      models: modelsCache.models,
      defaultModel: modelsCache.models[0]?.id ?? null,
      error: modelsCache.lastError,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(GROQ_MODELS_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      const translated = translateGroqHttpError(res.status, bodyText);
      modelsCache = {
        models: [],
        fetchedAt: now,
        connected: false,
        lastError: translated.errorAr,
      };
      return {
        connected: false,
        models: [],
        defaultModel: null,
        error: translated.errorAr,
      };
    }

    const rawModelsText = await res.text();
    const parsedModels = parseJsonStringSafe<{
      data?: Array<{
        id: string;
        owned_by?: string;
        active?: boolean;
        context_window?: number;
        max_completion_tokens?: number;
      }>;
    }>(rawModelsText, res.headers.get('content-type'), res.status);
    if (!parsedModels.ok) {
      modelsCache = {
        models: [],
        fetchedAt: now,
        connected: false,
        lastError: 'استجاب خادم Groq بصيغة غير متوقعة مؤقتاً. يرجى إعادة المحاولة بعد لحظات.',
      };
      return {
        connected: false,
        models: [],
        defaultModel: null,
        error: modelsCache.lastError,
      };
    }
    const chatModels = filterGroqChatModels(parsedModels.data.data || []);

    modelsCache = {
      models: chatModels,
      fetchedAt: now,
      connected: chatModels.length > 0,
      lastError: chatModels.length > 0 ? null : 'لم يتم العثور على نماذج محادثة نشطة في حساب Groq.',
    };

    return {
      connected: chatModels.length > 0,
      models: chatModels,
      defaultModel: chatModels[0]?.id ?? null,
      error: modelsCache.lastError,
    };
  } catch {
    const errMsg = 'تعذّر الاتصال بخادم Groq للتحقق من النماذج المتاحة حالياً.';
    return {
      connected: false,
      models: modelsCache?.models || [],
      defaultModel: modelsCache?.models[0]?.id ?? null,
      error: errMsg,
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Counts successful FREE AI (Groq) requests for the current UTC day.
 * Uses a 30s synced memory cache so requests never stall on a redundant DB COUNT(*) before streaming.
 */
export async function getGroqSuccessfulCountTodayUtc(forceDbSync = false): Promise<number> {
  ensureUtcMemoryFresh();
  const now = Date.now();
  if (!forceDbSync && dbCountSyncedAt > 0 && now - dbCountSyncedAt < DB_COUNT_SYNC_TTL_MS) {
    return fallbackMemorySuccessCount;
  }
  try {
    const utcStart = getUtcDayStart();
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(usageLogs)
      .where(
        and(
          eq(usageLogs.toolSlug, 'free-ai'),
          eq(usageLogs.status, 'success'),
          gte(usageLogs.createdAt, utcStart)
        )
      );
    const dbCount = row?.count ?? 0;
    fallbackMemorySuccessCount = Math.max(fallbackMemorySuccessCount, dbCount);
    dbCountSyncedAt = now;
    return fallbackMemorySuccessCount;
  } catch {
    return fallbackMemorySuccessCount;
  }
}

/**
 * Records a successful FREE AI request ONLY after Groq completes a real answer.
 * Updates the in-memory UTC counter immediately (0ms) and persists to Cloud SQL.
 */
export async function recordGroqSuccessUsage(params: {
  userId?: number;
  modelName: string;
  tokensEstimate: number;
  durationMs: number;
}): Promise<void> {
  ensureUtcMemoryFresh();
  fallbackMemorySuccessCount += 1;
  if (dbCountSyncedAt === 0) {
    dbCountSyncedAt = Date.now();
  }
  try {
    await db.insert(usageLogs).values({
      userId: params.userId ?? null,
      toolSlug: 'free-ai',
      modelName: params.modelName,
      status: 'success',
      tokensEstimate: Math.max(0, Math.floor(params.tokensEstimate)),
      durationMs: Math.max(0, Math.floor(params.durationMs)),
    });
  } catch (err) {
    console.error('[FREE AI Groq] Failed to persist usage log:', err);
  }
}

export function getGroqQuotaSnapshotFast(selectedModel?: string): EffectiveGroqQuota {
  ensureUtcMemoryFresh();
  const providerLimits = getObservedProviderLimits(selectedModel);
  return computeEffectiveGroqQuota({
    internalUsedToday: fallbackMemorySuccessCount,
    targetDailyLimit: GROQ_DAILY_TARGET,
    providerLimits,
  });
}

export async function getGroqQuotaSnapshot(selectedModel?: string, forceDbSync = false): Promise<EffectiveGroqQuota> {
  const usedToday = await getGroqSuccessfulCountTodayUtc(forceDbSync);
  const providerLimits = getObservedProviderLimits(selectedModel);
  return computeEffectiveGroqQuota({
    internalUsedToday: usedToday,
    targetDailyLimit: GROQ_DAILY_TARGET,
    providerLimits,
  });
}

function createLinkedAbortController(
  timeoutMs: number,
  externalSignal?: AbortSignal
): { controller: AbortController; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(1_000, timeoutMs));

  return {
    controller,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

/**
 * Calls the official Groq OpenAI-compatible Chat Completions endpoint with SSE streaming.
 * Captures real Groq x-ratelimit-* headers so the platform never exaggerates available quota.
 */
export async function openGroqChatStream(params: {
  model: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  signal?: AbortSignal;
  timeoutMs?: number;
  maxTokens?: number;
  temperature?: number;
  reasoningEffort?: 'low' | 'medium' | 'high';
}): Promise<{
  reader: ReadableStreamDefaultReader<Uint8Array>;
  model: string;
  providerLimits: GroqProviderRateLimits | null;
}> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    throw new GroqServiceError(
      'خدمة الوضع السريع في DABERHA AI غير مهيأة على الخادم حالياً.',
      503,
      'GROQ_NOT_CONFIGURED'
    );
  }

  ensureUtcMemoryFresh();

  const linked = createLinkedAbortController(params.timeoutMs ?? 20_000, params.signal);
  try {
    const streamPayload: Record<string, unknown> = {
      model: params.model,
      messages: params.messages,
      stream: true,
      temperature: params.temperature ?? 0.55,
      max_tokens: params.maxTokens ?? 4096,
    };
    if (params.reasoningEffort && params.model.startsWith('openai/gpt-oss')) {
      streamPayload.reasoning_effort = params.reasoningEffort;
    }

    const res = await fetch(GROQ_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(streamPayload),
      signal: linked.controller.signal,
    });

    const limits = parseGroqRateLimitHeaders((name) => res.headers.get(name));
    if (limits) {
      providerLimitsByModel.set(params.model, limits);
    }

    if (!res.ok) {
      const rawErrText = await res.text().catch(() => '');
      const parsedErr = parseJsonStringSafe<{ error?: { message?: string } }>(
        rawErrText,
        res.headers.get('content-type'),
        res.status
      );
      const providerMsg = parsedErr.ok ? parsedErr.data?.error?.message || '' : rawErrText.slice(0, 300);
      const retryAfter = limits?.retryAfterSeconds ?? null;
      const translated = translateGroqHttpError(res.status, providerMsg, retryAfter);
      throw new GroqServiceError(translated.errorAr, translated.statusCode, translated.code, retryAfter);
    }

    if (!res.body) {
      throw new GroqServiceError('لم يتم استلام تدفق البيانات من محرك DABERHA AI.', 502, 'GROQ_EMPTY_STREAM');
    }

    return {
      reader: res.body.getReader(),
      model: params.model,
      providerLimits: limits,
    };
  } catch (err) {
    if (err instanceof GroqServiceError) throw err;
    if (linked.didTimeout()) {
      throw new GroqServiceError(
        'انتهت المهلة الزمنية للاتصال بمحرك DABERHA AI. يرجى إعادة المحاولة الآن.',
        504,
        'GROQ_TIMEOUT'
      );
    }
    if (params.signal?.aborted) {
      throw new GroqServiceError('تم إيقاف الطلب بناءً على رغبتك.', 499, 'GROQ_ABORTED');
    }
    throw new GroqServiceError(
      'تعذّر الاتصال بمحرك DABERHA AI حالياً. يرجى المحاولة مرة أخرى.',
      502,
      'GROQ_NETWORK_ERROR'
    );
  } finally {
    linked.cleanup();
  }
}

/**
 * Fast non-streaming Groq completion with strict AbortController timeout.
 * Used as a clean single-hop failover for text tools when Gemini hits quota/outage.
 */
export async function generateGroqText(params: {
  model: string;
  systemInstruction?: string;
  prompt: string;
  jsonMode?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  temperature?: number;
  maxTokens?: number;
  reasoningEffort?: 'low' | 'medium' | 'high';
}): Promise<{ text: string; model: string; durationMs: number }> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    throw new GroqServiceError('خدمة الوضع السريع في DABERHA AI غير مهيأة على الخادم حالياً.', 503, 'GROQ_NOT_CONFIGURED');
  }

  ensureUtcMemoryFresh();
  const started = Date.now();
  const linked = createLinkedAbortController(params.timeoutMs ?? 20_000, params.signal);

  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (params.systemInstruction) {
    const sysText =
      params.jsonMode &&
      !params.systemInstruction.toLowerCase().includes('json') &&
      !params.prompt.toLowerCase().includes('json')
        ? `${params.systemInstruction}\nReturn valid JSON only.`
        : params.systemInstruction;
    messages.push({ role: 'system', content: sysText });
  } else if (params.jsonMode && !params.prompt.toLowerCase().includes('json')) {
    messages.push({ role: 'system', content: 'Return valid JSON only.' });
  }
  messages.push({ role: 'user', content: params.prompt });

  const bodyPayload: Record<string, unknown> = {
    model: params.model,
    messages,
    stream: false,
    temperature: params.temperature ?? (params.jsonMode ? 0.2 : 0.4),
    max_tokens: params.maxTokens ?? 4096,
  };
  if (params.reasoningEffort && params.model.startsWith('openai/gpt-oss')) {
    bodyPayload.reasoning_effort = params.reasoningEffort;
  }
  if (params.jsonMode) {
    bodyPayload.response_format = { type: 'json_object' };
  }

  try {
    const res = await fetch(GROQ_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyPayload),
      signal: linked.controller.signal,
    });

    const limits = parseGroqRateLimitHeaders((name) => res.headers.get(name));
    if (limits) {
      providerLimitsByModel.set(params.model, limits);
    }

    const rawText = await res.text();
    if (!res.ok) {
      const parsedErr = parseJsonStringSafe<{ error?: { message?: string } }>(
        rawText,
        res.headers.get('content-type'),
        res.status
      );
      const providerMsg = parsedErr.ok ? parsedErr.data?.error?.message || '' : rawText.slice(0, 300);
      const retryAfter = limits?.retryAfterSeconds ?? null;
      const translated = translateGroqHttpError(res.status, providerMsg, retryAfter);
      throw new GroqServiceError(translated.errorAr, translated.statusCode, translated.code, retryAfter);
    }

    const parsed = parseJsonStringSafe<{
      choices?: Array<{ message?: { content?: string } }>;
    }>(rawText, res.headers.get('content-type'), res.status);

    if (!parsed.ok) {
      throw new GroqServiceError('استجاب محرك DABERHA AI بصيغة غير صالحة.', 502, 'GROQ_INVALID_JSON');
    }

    const content = (parsed.data.choices?.[0]?.message?.content ?? '').trim();
    if (!content) {
      throw new GroqServiceError('لم يُرجع محرك DABERHA AI إجابة صالحة.', 502, 'GROQ_EMPTY_RESPONSE');
    }

    return {
      text: content,
      model: params.model,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    if (err instanceof GroqServiceError) throw err;
    if (linked.didTimeout()) {
      throw new GroqServiceError('انتهت المهلة الزمنية للطلب في DABERHA AI. يرجى إعادة المحاولة.', 504, 'GROQ_TIMEOUT');
    }
    if (params.signal?.aborted) {
      throw new GroqServiceError('تم إيقاف الطلب بناءً على رغبتك.', 499, 'GROQ_ABORTED');
    }
    throw new GroqServiceError('تعذّر إتمام الطلب في DABERHA AI حالياً.', 502, 'GROQ_NETWORK_ERROR');
  } finally {
    linked.cleanup();
  }
}

