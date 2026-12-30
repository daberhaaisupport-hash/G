/**
 * DABERHA ULTRA — Server-Side NVIDIA NIM Integration (OpenAI SDK)
 *
 * - Strictly reads process.env.NVIDIA_API_KEY on the server ONLY (never exposed to browser or logs).
 * - Endpoint: https://integrate.api.nvidia.com/v1
 * - Model:    nvidia/nemotron-3-ultra-550b-a55b
 * - Supports: Streaming Chat Completions, multi-turn history, system instructions,
 *             Temperature, Top P, Max Tokens, AbortSignal cancellation, bounded retry (max 1)
 *             on transient 500/502/503/network errors, duplicate-request guard,
 *             TTFT & total latency telemetry, pre-flight quota/billing verification,
 *             and hidden internal thinking (only exposes processing/generating status).
 */

import OpenAI from 'openai';
import {
  classifyNvidiaError,
  createThinkingStreamFilter,
  evaluateNvidiaPreflight,
  NVIDIA_API_BASE_URL,
  NVIDIA_NEMOTRON_ULTRA_MODEL,
  sanitizeNvidiaErrorText,
  sanitizeNvidiaGenerationParams,
  stripThinkBlocksComplete,
  type NvidiaErrorCode,
  type NvidiaQuotaPolicyState,
} from '../utils/nvidiaUltraLogic.ts';

export class NvidiaUltraServiceError extends Error {
  statusCode: number;
  code: NvidiaErrorCode;
  constructor(message: string, statusCode = 503, code: NvidiaErrorCode = 'NVIDIA_UNKNOWN_ERROR') {
    super(message);
    this.name = 'NvidiaUltraServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface NvidiaUltraStatusSnapshot {
  configured: boolean;
  connected: boolean;
  keyValid: boolean;
  modelAvailable: boolean;
  modelId: string;
  baseUrl: string;
  quotaState: NvidiaQuotaPolicyState;
  remainingRequests: number | null;
  remainingTokens: number | null;
  quotaExhaustedUntilIso: string | null;
  billingRequired: boolean;
  avgLatencyMs: number | null;
  lastTtftMs: number | null;
  lastDurationMs: number | null;
  statusLabelAr: string;
  quotaNoteAr: string;
  errorAr: string | null;
  checkedAtIso: string;
}

// =========================================================================
// SERVER-SIDE KEY ACCESS (NEVER LOGGED, NEVER RETURNED TO CLIENT)
// =========================================================================

function getNvidiaApiKey(): string | undefined {
  const direct = process.env.NVIDIA_API_KEY?.trim();
  if (direct && direct.length > 8 && direct !== 'MY_NVIDIA_API_KEY') {
    return direct;
  }
  for (const [k, v] of Object.entries(process.env)) {
    if (k.trim().toUpperCase() === 'NVIDIA_API_KEY' && typeof v === 'string') {
      const cleaned = v.trim();
      if (cleaned.length > 8 && cleaned !== 'MY_NVIDIA_API_KEY') {
        return cleaned;
      }
    }
  }
  return undefined;
}

export function isNvidiaConfigured(): boolean {
  return Boolean(getNvidiaApiKey());
}

function createNvidiaClient(apiKey: string, timeoutMs: number): OpenAI {
  return new OpenAI({
    apiKey,
    baseURL: NVIDIA_API_BASE_URL,
    timeout: timeoutMs,
    maxRetries: 0, // We enforce deterministic bounded retry (max 1) only for 500/502/503/network
  });
}

// =========================================================================
// LIVE QUOTA, HEALTH, TELEMETRY & DUPLICATE REQUEST GUARD
// =========================================================================

interface NvidiaRuntimeState {
  checkedAtMs: number;
  keyValid: boolean;
  modelAvailable: boolean;
  billingRequired: boolean;
  quotaExhaustedUntilMs: number;
  remainingRequests: number | null;
  remainingTokens: number | null;
  lastErrorAr: string | null;
  lastErrorCode: NvidiaErrorCode | null;
  successCount: number;
  totalDurationMs: number;
  lastTtftMs: number | null;
  lastDurationMs: number | null;
}

const runtimeState: NvidiaRuntimeState = {
  checkedAtMs: 0,
  keyValid: true,
  modelAvailable: false,
  billingRequired: false,
  quotaExhaustedUntilMs: 0,
  remainingRequests: null,
  remainingTokens: null,
  lastErrorAr: null,
  lastErrorCode: null,
  successCount: 0,
  totalDurationMs: 0,
  lastTtftMs: null,
  lastDurationMs: null,
};

const STATUS_CACHE_TTL_MS = 3 * 60_000;
const inFlightFingerprints = new Map<string, number>();

export function invalidateNvidiaStatusCache(): void {
  runtimeState.checkedAtMs = 0;
}

function captureRateLimitHeaders(headers: Headers | Record<string, string | null | undefined> | null | undefined): void {
  if (!headers) return;
  const getHeader = (name: string): string | null => {
    if (typeof (headers as Headers).get === 'function') {
      return (headers as Headers).get(name);
    }
    const rec = headers as Record<string, string | null | undefined>;
    return rec[name] ?? rec[name.toLowerCase()] ?? null;
  };

  const remReq = getHeader('x-ratelimit-remaining-requests');
  if (remReq !== null && Number.isFinite(Number(remReq))) {
    runtimeState.remainingRequests = Math.max(0, Number(remReq));
  }
  const remTok = getHeader('x-ratelimit-remaining-tokens');
  if (remTok !== null && Number.isFinite(Number(remTok))) {
    runtimeState.remainingTokens = Math.max(0, Number(remTok));
  }
  const retryAfter = getHeader('retry-after');
  if (retryAfter !== null && Number.isFinite(Number(retryAfter)) && Number(retryAfter) > 0) {
    runtimeState.quotaExhaustedUntilMs = Math.max(
      runtimeState.quotaExhaustedUntilMs,
      Date.now() + Math.min(Number(retryAfter), 600) * 1000
    );
  }
}

function recordErrorIntoState(err: unknown, abortedByUser = false) {
  const e = err as {
    status?: number;
    statusCode?: number;
    code?: string;
    message?: string;
    headers?: Headers | Record<string, string | null | undefined>;
    error?: { message?: string; code?: string };
  };
  captureRateLimitHeaders(e?.headers);
  const classified = classifyNvidiaError({
    statusCode: e?.status ?? e?.statusCode ?? null,
    code: e?.code ?? e?.error?.code ?? null,
    message: e?.error?.message ?? e?.message ?? String(err),
    abortedByUser,
  });

  if (classified.marksAuthInvalid) {
    runtimeState.keyValid = false;
  }
  if (classified.marksBillingRequired) {
    runtimeState.billingRequired = true;
  }
  if (classified.marksModelUnavailable) {
    runtimeState.modelAvailable = false;
  }
  if (classified.marksQuotaExhausted) {
    runtimeState.quotaExhaustedUntilMs = Math.max(
      runtimeState.quotaExhaustedUntilMs,
      Date.now() + classified.triggersCooldownMs
    );
  }
  if (classified.code !== 'NVIDIA_CLIENT_ABORTED') {
    runtimeState.lastErrorAr = classified.userMessageAr;
    runtimeState.lastErrorCode = classified.code;
  }

  return classified;
}

/**
 * Live pre-flight check against NVIDIA NIM /v1/models endpoint to verify:
 * 1) NVIDIA_API_KEY is configured and accepted (not 401/403)
 * 2) Model `nvidia/nemotron-3-ultra-550b-a55b` is present & available
 * 3) Quota / billing / rate-limit state is respected honestly
 */
export async function getNvidiaUltraStatus(forceRefresh = false): Promise<NvidiaUltraStatusSnapshot> {
  const apiKey = getNvidiaApiKey();
  const now = Date.now();

  if (!apiKey) {
    return {
      configured: false,
      connected: false,
      keyValid: false,
      modelAvailable: false,
      modelId: NVIDIA_NEMOTRON_ULTRA_MODEL,
      baseUrl: NVIDIA_API_BASE_URL,
      quotaState: 'unconfigured',
      remainingRequests: null,
      remainingTokens: null,
      quotaExhaustedUntilIso: null,
      billingRequired: false,
      avgLatencyMs: null,
      lastTtftMs: null,
      lastDurationMs: null,
      statusLabelAr: 'غير مهيأ على الخادم',
      quotaNoteAr: 'يتطلب إضافة NVIDIA_API_KEY في أسرار الخادم (Secrets). يعمل ضمن الحصة المتاحة فقط وليس مجانياً بلا حدود.',
      errorAr: 'مفتاح NVIDIA_API_KEY غير مضاف في إعدادات أسرار الخادم.',
      checkedAtIso: new Date(now).toISOString(),
    };
  }

  const shouldProbe = forceRefresh || runtimeState.checkedAtMs === 0 || now - runtimeState.checkedAtMs > STATUS_CACHE_TTL_MS;

  if (shouldProbe) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(`${NVIDIA_API_BASE_URL}/models`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      captureRateLimitHeaders(res.headers);

      if (res.ok) {
        const json = (await res.json()) as { data?: Array<{ id?: string }> };
        const list = Array.isArray(json?.data) ? json.data : [];
        const hasModel = list.some((m) => m?.id === NVIDIA_NEMOTRON_ULTRA_MODEL);
        runtimeState.checkedAtMs = now;
        runtimeState.keyValid = true;
        runtimeState.modelAvailable = hasModel;
        // Clear billing lock only on explicit manual refresh if key succeeds
        if (forceRefresh) {
          runtimeState.billingRequired = false;
          if (now >= runtimeState.quotaExhaustedUntilMs) {
            runtimeState.lastErrorAr = null;
            runtimeState.lastErrorCode = null;
          }
        }
        if (!hasModel) {
          runtimeState.lastErrorAr = `النموذج ${NVIDIA_NEMOTRON_ULTRA_MODEL} غير مدرج ضمن قائمة النماذج المتاحة لهذا المفتاح حالياً.`;
          runtimeState.lastErrorCode = 'NVIDIA_MODEL_NOT_FOUND';
        }
      } else {
        const errBody = await res.text().catch(() => '');
        runtimeState.checkedAtMs = now;
        recordErrorIntoState({
          status: res.status,
          message: sanitizeNvidiaErrorText(errBody || res.statusText),
          headers: res.headers,
        });
      }
    } catch (err: unknown) {
      runtimeState.checkedAtMs = now;
      const msg = err instanceof Error ? err.message : String(err);
      const isTimeout = (err as { name?: string })?.name === 'AbortError';
      recordErrorIntoState({
        status: isTimeout ? 504 : 503,
        code: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
        message: msg,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  const preflight = evaluateNvidiaPreflight({
    configured: true,
    keyValid: runtimeState.keyValid,
    modelAvailable: runtimeState.modelAvailable,
    billingRequired: runtimeState.billingRequired,
    quotaExhaustedUntilMs: runtimeState.quotaExhaustedUntilMs,
    remainingRequests: runtimeState.remainingRequests,
    remainingTokens: runtimeState.remainingTokens,
    nowMs: now,
  });

  const avgLatencyMs =
    runtimeState.successCount > 0
      ? Math.round(runtimeState.totalDurationMs / runtimeState.successCount)
      : null;

  const statusLabelAr = preflight.allowed
    ? 'متصل · ضمن الحصة المتاحة'
    : preflight.quotaState === 'quota_exhausted'
      ? 'انتهت الحصة المؤقتة (متوقف)'
      : preflight.quotaState === 'billing_required'
        ? 'يتطلب رصيداً (متوقف تلقائياً)'
        : preflight.quotaState === 'auth_error'
          ? 'مفتاح غير صالح (401)'
          : preflight.quotaState === 'model_unavailable'
            ? 'النموذج غير متاح حالياً'
            : 'غير متصل حالياً';

  const quotaNoteAr = preflight.allowed
    ? runtimeState.remainingRequests !== null
      ? `يعمل ضمن الحصة المحددة لحساب NVIDIA (الطلبات المتبقية المرصودة: ${runtimeState.remainingRequests}) — يتوقف تلقائياً عند الانتهاء دون خصم مالي.`
      : 'يعمل ضمن حصة NVIDIA المتاحة فقط (ليس مجانياً بلا حدود) — يتوقف تلقائياً عند نفاد الحصة دون أي خصم أو تحويل لمدفوع.'
    : preflight.reasonAr || 'تعذّر التحقق من الحصة المتاحة حالياً.';

  return {
    configured: true,
    connected: preflight.allowed,
    keyValid: runtimeState.keyValid,
    modelAvailable: runtimeState.modelAvailable,
    modelId: NVIDIA_NEMOTRON_ULTRA_MODEL,
    baseUrl: NVIDIA_API_BASE_URL,
    quotaState: preflight.quotaState,
    remainingRequests: runtimeState.remainingRequests,
    remainingTokens: runtimeState.remainingTokens,
    quotaExhaustedUntilIso:
      runtimeState.quotaExhaustedUntilMs > now
        ? new Date(runtimeState.quotaExhaustedUntilMs).toISOString()
        : null,
    billingRequired: runtimeState.billingRequired,
    avgLatencyMs,
    lastTtftMs: runtimeState.lastTtftMs,
    lastDurationMs: runtimeState.lastDurationMs,
    statusLabelAr,
    quotaNoteAr,
    errorAr: preflight.allowed ? null : preflight.reasonAr || runtimeState.lastErrorAr,
    checkedAtIso: new Date(runtimeState.checkedAtMs || now).toISOString(),
  };
}

// =========================================================================
// PRE-FLIGHT GUARD SHARED BY STREAM & NON-STREAM CALLS
// =========================================================================

async function ensureNvidiaPreflightReady(): Promise<string> {
  const apiKey = getNvidiaApiKey();
  if (!apiKey) {
    throw new NvidiaUltraServiceError(
      'مفتاح NVIDIA_API_KEY غير مضاف في أسرار الخادم (Secrets) حالياً. يرجى إضافته لتفعيل محرك DABERHA ULTRA.',
      503,
      'NVIDIA_NOT_CONFIGURED'
    );
  }

  // Run fresh/cached status check so we verify key, model availability, and quota BEFORE sending a request
  const status = await getNvidiaUltraStatus(false);
  const preflight = evaluateNvidiaPreflight({
    configured: status.configured,
    keyValid: status.keyValid,
    modelAvailable: status.modelAvailable,
    billingRequired: status.billingRequired,
    quotaExhaustedUntilMs: runtimeState.quotaExhaustedUntilMs,
    remainingRequests: status.remainingRequests,
    remainingTokens: status.remainingTokens,
  });

  if (!preflight.allowed) {
    throw new NvidiaUltraServiceError(
      preflight.reasonAr || 'محرك DABERHA ULTRA غير متاح حالياً.',
      preflight.statusCode,
      preflight.code === 'OK' ? 'NVIDIA_UNKNOWN_ERROR' : preflight.code
    );
  }

  return apiKey;
}

// =========================================================================
// STREAMING CHAT COMPLETIONS (OPENAI SDK -> NVIDIA NIM)
// =========================================================================

export interface NvidiaStreamChunkEvent {
  text?: string;
  phase?: 'thinking' | 'generating';
}

export async function openNvidiaUltraStream(params: {
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  dedupeKey?: string;
}): Promise<{
  stream: AsyncGenerator<NvidiaStreamChunkEvent>;
  model: string;
}> {
  const apiKey = await ensureNvidiaPreflightReady();
  const genParams = sanitizeNvidiaGenerationParams({
    temperature: params.temperature,
    topP: params.topP,
    maxTokens: params.maxTokens,
  });

  // Prevent accidental duplicate simultaneous requests
  const dedupeKey = params.dedupeKey?.trim() || '';
  if (dedupeKey) {
    const existingStarted = inFlightFingerprints.get(dedupeKey);
    if (existingStarted && Date.now() - existingStarted < 15_000) {
      throw new NvidiaUltraServiceError(
        'يوجد طلب مطابق قيد المعالجة حالياً في محرك DABERHA ULTRA. يرجى الانتظار أو إيقاف الطلب السابق.',
        429,
        'NVIDIA_DUPLICATE_REQUEST'
      );
    }
    inFlightFingerprints.set(dedupeKey, Date.now());
  }

  const timeoutMs = Math.max(30_000, params.timeoutMs ?? 180_000);
  const client = createNvidiaClient(apiKey, timeoutMs);
  const startedAt = Date.now();

  const createUpstreamStream = async () => {
    return client.chat.completions.create(
      {
        model: NVIDIA_NEMOTRON_ULTRA_MODEL,
        messages: params.messages,
        temperature: genParams.temperature,
        top_p: genParams.topP,
        max_tokens: genParams.maxTokens,
        stream: true,
      },
      { signal: params.signal }
    );
  };

  const generator = (async function* (): AsyncGenerator<NvidiaStreamChunkEvent> {
    const thinkFilter = createThinkingStreamFilter();
    let ttftRecorded = false;
    let lastEmittedPhase: 'thinking' | 'generating' | null = 'thinking';

    try {
      // Emit thinking phase immediately so SSE headers flush and keepalive protects the connection during 550B prefill
      yield { phase: 'thinking' };

      let upstreamStream: AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk> | null = null;
      let attempts = 0;

      while (attempts < 2) {
        attempts += 1;
        try {
          upstreamStream = await createUpstreamStream();
          break;
        } catch (err: unknown) {
          if (params.signal?.aborted) {
            recordErrorIntoState(err, true);
            return;
          }

          const status = (err as { status?: number })?.status;
          const classified = recordErrorIntoState(err, false);
          console.warn(
            `[DABERHA ULTRA] NVIDIA stream open failed (attempt ${attempts}, HTTP ${status ?? classified.statusCode}, code ${classified.code}): ${sanitizeNvidiaErrorText(
              err instanceof Error ? err.message : String(err)
            )}`
          );
          if (classified.retryable && attempts <= classified.maxRetries) {
            await new Promise((r) => setTimeout(r, 450));
            continue;
          }
          throw new NvidiaUltraServiceError(classified.userMessageAr, classified.statusCode, classified.code);
        }
      }

      if (!upstreamStream) {
        throw new NvidiaUltraServiceError(
          'تعذّر فتح البث المباشر مع محرك DABERHA ULTRA حالياً.',
          503,
          'NVIDIA_SERVER_ERROR'
        );
      }

      for await (const chunk of upstreamStream) {
        if (params.signal?.aborted) break;
        const choice = chunk.choices?.[0];
        const delta = choice?.delta as
          | { content?: string | null; reasoning_content?: string | null }
          | undefined;

        if (!delta) continue;

        // Hidden internal thinking from reasoning_content -> emit ONLY status, NEVER thought text
        if (typeof delta.reasoning_content === 'string' && delta.reasoning_content.length > 0) {
          if (lastEmittedPhase !== 'thinking') {
            lastEmittedPhase = 'thinking';
            yield { phase: 'thinking' };
          }
        }

        if (typeof delta.content === 'string' && delta.content.length > 0) {
          const filtered = thinkFilter.processChunk(delta.content);
          if (filtered.isThinking && !filtered.visibleText) {
            if (lastEmittedPhase !== 'thinking') {
              lastEmittedPhase = 'thinking';
              yield { phase: 'thinking' };
            }
          }
          if (filtered.visibleText.length > 0) {
            if (!ttftRecorded) {
              ttftRecorded = true;
              runtimeState.lastTtftMs = Date.now() - startedAt;
            }
            if (lastEmittedPhase !== 'generating') {
              lastEmittedPhase = 'generating';
              yield { phase: 'generating' };
            }
            yield { text: filtered.visibleText };
          }
        }
      }

      const trailing = thinkFilter.flush();
      if (trailing && !params.signal?.aborted) {
        if (!ttftRecorded) {
          ttftRecorded = true;
          runtimeState.lastTtftMs = Date.now() - startedAt;
        }
        yield { text: trailing };
      }

      if (!params.signal?.aborted) {
        const totalMs = Math.max(50, Date.now() - startedAt);
        runtimeState.successCount += 1;
        runtimeState.totalDurationMs += totalMs;
        runtimeState.lastDurationMs = totalMs;
        runtimeState.lastErrorAr = null;
        runtimeState.lastErrorCode = null;
      }
    } catch (err: unknown) {
      if (err instanceof NvidiaUltraServiceError) throw err;
      if (params.signal?.aborted) {
        return;
      }
      const classified = recordErrorIntoState(err, false);
      console.warn(
        `[DABERHA ULTRA] NVIDIA stream chunk error (HTTP ${classified.statusCode}, code ${classified.code}): ${sanitizeNvidiaErrorText(
          err instanceof Error ? err.message : String(err)
        )}`
      );
      throw new NvidiaUltraServiceError(classified.userMessageAr, classified.statusCode, classified.code);
    } finally {
      if (dedupeKey) inFlightFingerprints.delete(dedupeKey);
    }
  })();

  return {
    stream: generator,
    model: NVIDIA_NEMOTRON_ULTRA_MODEL,
  };
}

// =========================================================================
// NON-STREAMING TEXT HELPER (USES INTERNAL STREAMING TO AVOID 60s GATEWAY IDLE DROPS)
// =========================================================================

export async function generateNvidiaUltraText(params: {
  prompt: string;
  systemInstruction?: string;
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<{ text: string; model: string; durationMs: number }> {
  const startedAt = Date.now();
  const msgs: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (params.systemInstruction?.trim()) {
    msgs.push({ role: 'system', content: params.systemInstruction.trim() });
  }
  msgs.push({ role: 'user', content: params.prompt });

  const { stream, model } = await openNvidiaUltraStream({
    messages: msgs,
    temperature: params.temperature,
    topP: params.topP,
    maxTokens: params.maxTokens,
    timeoutMs: Math.max(30_000, params.timeoutMs ?? 180_000),
    signal: params.signal,
  });

  let assembled = '';
  for await (const ev of stream) {
    if (params.signal?.aborted) break;
    if (ev.text) assembled += ev.text;
  }

  const cleanText = stripThinkBlocksComplete(assembled);
  if (!cleanText) {
    throw new NvidiaUltraServiceError(
      'لم يُرجع نموذج DABERHA ULTRA نصاً مرئياً. يرجى إعادة المحاولة.',
      502,
      'NVIDIA_SERVER_ERROR'
    );
  }

  return {
    text: cleanText,
    model,
    durationMs: Math.max(50, Date.now() - startedAt),
  };
}
