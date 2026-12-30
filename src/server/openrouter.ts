/**
 * DABERHA AI – Dynamic Strictly-Free OpenRouter Integration
 *
 * - Strictly reads process.env.OPENROUTER_API_KEY on the server only.
 * - Dynamically discovers free models from OpenRouter's official /api/v1/models catalog.
 * - Verifies input, output, request, image, and web_search pricing === 0 before allowing ANY model.
 * - Supports `openrouter/free` and verified `:free` models ONLY — zero hardcoded paid models!
 */

import { isStrictlyZeroCostOpenRouterEntry } from '../utils/freeMultiEngineLogic.ts';
import { parseJsonStringSafe } from '../utils/safeJson.ts';

const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_KEY_URL = 'https://openrouter.ai/api/v1/auth/key';

export interface OpenRouterFreeModelInfo {
  id: string;
  name: string;
  contextLength: number;
  inputPriceUsd: number;
  outputPriceUsd: number;
  extraFeeUsd: number;
  isFreeRouter: boolean;
  isGptOss: boolean;
  isClaude: boolean;
  supportsVision: boolean;
  verifiedAtMs: number;
}

export interface OpenRouterCatalogSnapshot {
  configured: boolean;
  connected: boolean;
  models: OpenRouterFreeModelInfo[];
  rejectedPaidCount: number;
  fetchedAtMs: number;
  creditUsageUsd: number | null;
  creditLimitUsd: number | null;
  error: string | null;
}

export class OpenRouterServiceError extends Error {
  statusCode: number;
  code: string;
  constructor(message: string, statusCode = 500, code = 'OPENROUTER_ERROR') {
    super(message);
    this.name = 'OpenRouterServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function getOpenRouterApiKey(): string | undefined {
  const direct = process.env.OPENROUTER_API_KEY?.trim();
  if (direct && direct.length > 8 && direct !== 'MY_OPENROUTER_API_KEY') {
    return direct;
  }
  for (const [k, v] of Object.entries(process.env)) {
    if (k.trim().toUpperCase() === 'OPENROUTER_API_KEY' && typeof v === 'string') {
      const cleaned = v.trim();
      if (cleaned.length > 8 && cleaned !== 'MY_OPENROUTER_API_KEY') {
        return cleaned;
      }
    }
  }
  return undefined;
}

export function isOpenRouterConfigured(): boolean {
  return Boolean(getOpenRouterApiKey());
}

// Keep export name for backward compatibility (strictly zero-cost only!)
export const OPENROUTER_RECOMMENDED_MODELS: Array<{ id: string; label: string; tier: 'free' }> = [
  { id: 'openrouter/free', label: 'DABERHA AI OpenRouter Auto Free', tier: 'free' },
];

let catalogCache: OpenRouterCatalogSnapshot | null = null;
const CATALOG_TTL_MS = 10 * 60_000;

export function invalidateOpenRouterCatalogCache(): void {
  catalogCache = null;
}

/**
 * Fetches official OpenRouter model catalog and filters STRICTLY to verified $0.00 models.
 * Re-verifies periodically because OpenRouter pricing and free model availability change over time.
 */
export async function getLiveOpenRouterFreeCatalog(forceRefresh = false): Promise<OpenRouterCatalogSnapshot> {
  const apiKey = getOpenRouterApiKey();
  const configured = Boolean(apiKey);
  const now = Date.now();

  if (!configured) {
    return {
      configured: false,
      connected: false,
      models: [],
      rejectedPaidCount: 0,
      fetchedAtMs: now,
      creditUsageUsd: null,
      creditLimitUsd: null,
      error: 'مفتاح OPENROUTER_API_KEY غير مضاف في إعدادات أسرار الخادم.',
    };
  }

  if (!forceRefresh && catalogCache && now - catalogCache.fetchedAtMs < CATALOG_TTL_MS) {
    return catalogCache;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);

  try {
    const [modelsRes, keyRes] = await Promise.all([
      fetch(OPENROUTER_MODELS_URL, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      }),
      fetch(OPENROUTER_KEY_URL, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      }).catch(() => null),
    ]);

    let creditUsageUsd: number | null = null;
    let creditLimitUsd: number | null = null;
    if (keyRes && keyRes.ok) {
      const keyRaw = await keyRes.text().catch(() => '');
      const keyParsed = parseJsonStringSafe<{ data?: { usage?: number; limit?: number | null } }>(
        keyRaw,
        keyRes.headers.get('content-type'),
        keyRes.status
      );
      if (keyParsed.ok && keyParsed.data?.data) {
        if (typeof keyParsed.data.data.usage === 'number') creditUsageUsd = keyParsed.data.data.usage;
        if (typeof keyParsed.data.data.limit === 'number') creditLimitUsd = keyParsed.data.data.limit;
      }
    }

    if (!modelsRes.ok) {
      const errMsg =
        modelsRes.status === 401 || modelsRes.status === 403
          ? 'مفتاح OPENROUTER_API_KEY غير صالح أو مرفوض من OpenRouter.'
          : `تعذّر جلب كتالوج OpenRouter الرسمي (HTTP ${modelsRes.status}).`;
      catalogCache = {
        configured: true,
        connected: false,
        models: [],
        rejectedPaidCount: 0,
        fetchedAtMs: now,
        creditUsageUsd,
        creditLimitUsd,
        error: errMsg,
      };
      return catalogCache;
    }

    const rawText = await modelsRes.text();
    const parsed = parseJsonStringSafe<{
      data?: Array<{
        id?: string;
        name?: string;
        context_length?: number;
        architecture?: { modality?: string; input_modalities?: string[] };
        pricing?: {
          prompt?: unknown;
          completion?: unknown;
          request?: unknown;
          image?: unknown;
          web_search?: unknown;
          internal_reasoning?: unknown;
        };
      }>;
    }>(rawText, modelsRes.headers.get('content-type'), modelsRes.status);

    if (!parsed.ok || !Array.isArray(parsed.data?.data)) {
      catalogCache = {
        configured: true,
        connected: false,
        models: [],
        rejectedPaidCount: 0,
        fetchedAtMs: now,
        creditUsageUsd,
        creditLimitUsd,
        error: 'استجاب كتالوج OpenRouter بصيغة غير متوقعة.',
      };
      return catalogCache;
    }

    const freeModels: OpenRouterFreeModelInfo[] = [];
    let rejectedPaidCount = 0;
    let sawFreeRouter = false;

    for (const item of parsed.data.data) {
      const id = (item.id || '').trim();
      if (!id) continue;
      const check = isStrictlyZeroCostOpenRouterEntry(item);
      if (!check.zeroCost) {
        rejectedPaidCount += 1;
        continue;
      }

      // Accept official openrouter/free OR models verified strictly $0 (preferring :free IDs)
      const isFreeRouter = id === 'openrouter/free';
      if (isFreeRouter) sawFreeRouter = true;

      const modalities = item.architecture?.input_modalities || [];
      const modalityStr = (item.architecture?.modality || '').toLowerCase();
      const supportsVision =
        modalities.includes('image') || modalityStr.includes('image->') || modalityStr.includes('text+image');

      freeModels.push({
        id,
        name: (item.name || id).trim(),
        contextLength: typeof item.context_length === 'number' ? item.context_length : 32768,
        inputPriceUsd: 0,
        outputPriceUsd: 0,
        extraFeeUsd: 0,
        isFreeRouter,
        isGptOss: id.toLowerCase().includes('gpt-oss'),
        isClaude: id.toLowerCase().includes('claude'),
        supportsVision,
        verifiedAtMs: now,
      });
    }

    // Ensure official `openrouter/free` auto-router is present at top when catalog is live
    if (!sawFreeRouter && freeModels.length > 0) {
      freeModels.unshift({
        id: 'openrouter/free',
        name: 'OpenRouter Free Auto Router',
        contextLength: 131072,
        inputPriceUsd: 0,
        outputPriceUsd: 0,
        extraFeeUsd: 0,
        isFreeRouter: true,
        isGptOss: false,
        isClaude: false,
        supportsVision: false,
        verifiedAtMs: now,
      });
    }

    // Prioritize openrouter/free, then GPT-OSS free models, then :free models with largest context
    freeModels.sort((a, b) => {
      if (a.isFreeRouter !== b.isFreeRouter) return a.isFreeRouter ? -1 : 1;
      if (a.isGptOss !== b.isGptOss) return a.isGptOss ? -1 : 1;
      const aFreeTag = a.id.endsWith(':free') ? 1 : 0;
      const bFreeTag = b.id.endsWith(':free') ? 1 : 0;
      if (aFreeTag !== bFreeTag) return bFreeTag - aFreeTag;
      return b.contextLength - a.contextLength;
    });

    catalogCache = {
      configured: true,
      connected: freeModels.length > 0,
      models: freeModels,
      rejectedPaidCount,
      fetchedAtMs: now,
      creditUsageUsd,
      creditLimitUsd,
      error: freeModels.length > 0 ? null : 'لم يتم العثور على نماذج بتكلفة 0$ في كتالوج OpenRouter حالياً.',
    };
    return catalogCache;
  } catch {
    const err = 'تعذّر الاتصال بخادم OpenRouter للتحقق من كتالوج النماذج المجانية.';
    return {
      configured: true,
      connected: false,
      models: catalogCache?.models || [],
      rejectedPaidCount: catalogCache?.rejectedPaidCount || 0,
      fetchedAtMs: now,
      creditUsageUsd: catalogCache?.creditUsageUsd ?? null,
      creditLimitUsd: catalogCache?.creditLimitUsd ?? null,
      error: err,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function resolveVerifiedOpenRouterModel(requested?: string): Promise<string> {
  const catalog = await getLiveOpenRouterFreeCatalog();
  if (!catalog.connected || catalog.models.length === 0) {
    throw new OpenRouterServiceError(
      catalog.error || 'لا توجد نماذج مجانية مُتحقَّق منها في OpenRouter حالياً.',
      503,
      'OPENROUTER_NO_FREE_MODELS'
    );
  }
  if (requested) {
    const found = catalog.models.find((m) => m.id === requested.trim());
    if (!found) {
      throw new OpenRouterServiceError(
        `تم حظر النموذج (${requested}) لأنه غير مُدرج ضمن النماذج المجانية ذات التكلفة الصفرية في OpenRouter.`,
        403,
        'OPENROUTER_PAID_MODEL_BLOCKED'
      );
    }
    return found.id;
  }
  return catalog.models[0].id;
}

export async function generateOpenRouterText(params: {
  model?: string;
  systemInstruction?: string;
  prompt: string;
  jsonMode?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  temperature?: number;
  maxTokens?: number;
}): Promise<{ text: string; model: string; durationMs: number }> {
  const apiKey = getOpenRouterApiKey();
  if (!apiKey) {
    throw new OpenRouterServiceError(
      'محرك DABERHA AI OpenRouter غير مهيأ على الخادم حالياً (مفتاح OPENROUTER_API_KEY غير مضاف).',
      503,
      'OPENROUTER_NOT_CONFIGURED'
    );
  }

  const selectedModel = await resolveVerifiedOpenRouterModel(params.model);
  const started = Date.now();
  const controller = new AbortController();
  let timedOut = false;

  const onAbort = () => controller.abort();
  if (params.signal) {
    if (params.signal.aborted) controller.abort();
    else params.signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(5_000, params.timeoutMs ?? 30_000));

  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (params.systemInstruction) {
    messages.push({ role: 'system', content: params.systemInstruction });
  }
  messages.push({ role: 'user', content: params.prompt });

  const payload: Record<string, unknown> = {
    model: selectedModel,
    messages,
    temperature: params.temperature ?? (params.jsonMode ? 0.2 : 0.5),
    max_tokens: params.maxTokens ?? 4096,
  };
  if (params.jsonMode) {
    payload.response_format = { type: 'json_object' };
  }

  try {
    const res = await fetch(OPENROUTER_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.APP_URL || 'https://daberha-ai.ai.studio',
        'X-Title': 'DABERHA AI',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const rawText = await res.text();
    if (!res.ok) {
      if (res.status === 401) {
        throw new OpenRouterServiceError('مفتاح OPENROUTER_API_KEY غير صالح أو منتهي الصلاحية.', 401, 'OPENROUTER_AUTH');
      }
      if (res.status === 403 || res.status === 402) {
        throw new OpenRouterServiceError(
          'رفض OpenRouter الطلب لأنه يتطلب رصيداً أو صلاحية غير مجانية — تم إيقاف الطلب حمايةً من التكلفة.',
          403,
          'OPENROUTER_PAYMENT_OR_FORBIDDEN'
        );
      }
      if (res.status === 429) {
        throw new OpenRouterServiceError('تم تجاوز حد الطلبات المجانية المؤقت في OpenRouter.', 429, 'OPENROUTER_RATE_LIMIT');
      }
      throw new OpenRouterServiceError(
        `تعذّر إتمام الطلب عبر OpenRouter (HTTP ${res.status}).`,
        res.status >= 500 ? 503 : res.status,
        `OPENROUTER_HTTP_${res.status}`
      );
    }

    const parsed = parseJsonStringSafe<{
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
    }>(rawText, res.headers.get('content-type'), res.status);

    if (!parsed.ok) {
      throw new OpenRouterServiceError('استجاب محرك OpenRouter بصيغة غير صالحة.', 502, 'OPENROUTER_INVALID_JSON');
    }

    const text = (parsed.data.choices?.[0]?.message?.content ?? '').trim();
    if (!text) {
      throw new OpenRouterServiceError('لم يُرجع محرك OpenRouter إجابة.', 502, 'OPENROUTER_EMPTY');
    }

    return {
      text,
      model: parsed.data.model || selectedModel,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    if (err instanceof OpenRouterServiceError) throw err;
    if (timedOut) {
      throw new OpenRouterServiceError('انتهت مهلة الاتصال بمحرك OpenRouter.', 504, 'OPENROUTER_TIMEOUT');
    }
    if (params.signal?.aborted) {
      throw new OpenRouterServiceError('تم إيقاف الطلب بناءً على رغبتك.', 499, 'CLIENT_ABORTED');
    }
    throw new OpenRouterServiceError('تعذّر الاتصال بمحرك OpenRouter حالياً.', 502, 'OPENROUTER_NETWORK');
  } finally {
    clearTimeout(timer);
    if (params.signal) params.signal.removeEventListener('abort', onAbort);
  }
}

export async function openOpenRouterChatStream(params: {
  model?: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  timeoutMs?: number;
  signal?: AbortSignal;
  temperature?: number;
  maxTokens?: number;
}): Promise<{ reader: ReadableStreamDefaultReader<Uint8Array>; model: string }> {
  const apiKey = getOpenRouterApiKey();
  if (!apiKey) {
    throw new OpenRouterServiceError('محرك OpenRouter غير مهيأ على الخادم حالياً.', 503, 'OPENROUTER_NOT_CONFIGURED');
  }

  const selectedModel = await resolveVerifiedOpenRouterModel(params.model);
  const controller = new AbortController();
  let timedOut = false;

  const onAbort = () => controller.abort();
  if (params.signal) {
    if (params.signal.aborted) controller.abort();
    else params.signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(8_000, params.timeoutMs ?? 25_000));

  try {
    const res = await fetch(OPENROUTER_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.APP_URL || 'https://daberha-ai.ai.studio',
        'X-Title': 'DABERHA AI',
      },
      body: JSON.stringify({
        model: selectedModel,
        messages: params.messages,
        stream: true,
        temperature: params.temperature ?? 0.55,
        max_tokens: params.maxTokens ?? 4096,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      if (res.status === 401) {
        throw new OpenRouterServiceError('مفتاح OPENROUTER_API_KEY غير صالح.', 401, 'OPENROUTER_AUTH');
      }
      if (res.status === 402 || res.status === 403) {
        throw new OpenRouterServiceError('رفض OpenRouter الطلب لعدم توفر صلاحية مجانية.', 403, 'OPENROUTER_FORBIDDEN');
      }
      if (res.status === 429) {
        throw new OpenRouterServiceError('تم تجاوز حد الطلبات المجانية المؤقت في OpenRouter.', 429, 'OPENROUTER_RATE_LIMIT');
      }
      throw new OpenRouterServiceError(`خطأ من OpenRouter (HTTP ${res.status}).`, res.status >= 500 ? 503 : res.status, `OPENROUTER_HTTP_${res.status}`);
    }

    if (!res.body) {
      throw new OpenRouterServiceError('لم يتم استلام تدفق البث من OpenRouter.', 502, 'OPENROUTER_EMPTY_STREAM');
    }

    return { reader: res.body.getReader(), model: selectedModel };
  } catch (err) {
    if (err instanceof OpenRouterServiceError) throw err;
    if (timedOut) {
      throw new OpenRouterServiceError('انتهت مهلة الاتصال بمحرك OpenRouter.', 504, 'OPENROUTER_TIMEOUT');
    }
    if (params.signal?.aborted) {
      throw new OpenRouterServiceError('تم إيقاف الطلب بناءً على رغبتك.', 499, 'CLIENT_ABORTED');
    }
    throw new OpenRouterServiceError('تعذّر الاتصال بمحرك OpenRouter حالياً.', 502, 'OPENROUTER_NETWORK');
  } finally {
    clearTimeout(timer);
    if (params.signal) params.signal.removeEventListener('abort', onAbort);
  }
}
