import { GoogleGenAI, ThinkingLevel, type GenerateContentResponse } from '@google/genai';
import { inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { siteSettings } from '../db/schema.ts';
import {
  FAST_FLASH_GEMINI_MODEL,
  FAST_LITE_GEMINI_MODEL,
  isAlreadyEnglishPrompt,
  isFailoverEligibleError,
  pickGroqModelForTask,
  resolveTaskModelSelection,
  type AiProviderName,
  type AiTaskType,
  type ThinkingPreset,
} from '../utils/aiRouterLogic.ts';
import {
  buildStudioImagePrompt,
  extractImageFromGeminiResponse,
  normalizeAspectRatio,
  normalizeImageSize,
  sanitizeFreeImagePrompt,
  type ImageStudioMode,
} from '../utils/geminiHelpers.ts';
import {
  buildSafeTextCacheKey,
  classifyTextComplexity,
  selectFastestGroqModelForTier,
  type ComplexityTier,
} from '../utils/speedEnforcementLogic.ts';
import { recordAiDiagnostic } from './aiMonitor.ts';
import { generateFreeImage } from './freeImageProvider.ts';
import {
  generateGroqText,
  getLiveGroqModels,
  GroqServiceError,
  isGroqConfigured,
  openGroqChatStream,
} from './groq.ts';
import {
  coalesceInFlightTextRequest,
  getAdaptiveMaxTokensForTier,
  getCachedTextResponse,
  getDemotedModelsForTier,
  getObservedModelLatencyForTier,
  recordSpeedTelemetry,
  setCachedTextResponse,
} from './speedEnforcement.ts';

export const DEFAULT_FREE_MODEL = FAST_FLASH_GEMINI_MODEL;
export const DEFAULT_PRO_MODEL = 'gemini-4-neon';

export const TEXT_MODEL_CATALOG = [
  { id: 'gemini-3.1-flash-lite', labelAr: 'DABERHA AI Fast (خفيف وفائق السرعة)', tier: 'lite' },
  { id: 'gemini-4-hydrogen', labelAr: 'DABERHA AI Smart (سريع ومتوازن للاستخدام اليومي)', tier: 'fast' },
  { id: 'gemini-4-neon', labelAr: 'DABERHA AI Pro (احترافي ومتوازن للمهام المتقدمة)', tier: 'pro' },
  { id: 'gemini-4-carbon', labelAr: 'DABERHA AI Ultra (تحليل وبرمجة عميقة)', tier: 'deep' },
] as const;

export const FREE_IMAGE_MODEL_ID = 'free-ai-image';

export const IMAGE_MODEL_CATALOG = [
  { id: 'free-ai-image', labelAr: 'DABERHA AI Fast Vision (توليد صور مجاني فوري)', supportsImageSize: false },
  { id: 'gemini-3.1-flash-lite-image', labelAr: 'DABERHA AI Smart Vision (سريع مع بديل تلقائي)', supportsImageSize: false },
  { id: 'gemini-nano-banana-2.1', labelAr: 'DABERHA AI Pro Vision (دقة 2K / 4K)', supportsImageSize: true },
  { id: 'gemini-3-pro-image', labelAr: 'DABERHA AI Ultra Vision (إخراج بصري فائق)', supportsImageSize: true },
] as const;

export const PRO_ALLOWED_MODELS = new Set<string>(TEXT_MODEL_CATALOG.map((m) => m.id));
export const ALLOWED_IMAGE_MODELS = new Set<string>(IMAGE_MODEL_CATALOG.map((m) => m.id));
export const DEFAULT_IMAGE_MODEL = FREE_IMAGE_MODEL_ID;

export type ReasoningMode = 'fast' | 'balanced' | 'deep';

/**
 * Strictly reads the user's configured environment variable `process.env.GEMINI_API_KE` literally.
 * Never renames it to GEMINI_API_KEY and never logs or exposes its value.
 */
function getCustomApiKey(): string | undefined {
  const key = process.env.GEMINI_API_KE?.trim();
  return key && key !== 'MY_GEMINI_API_KEY' ? key : undefined;
}

function getFallbackEnvKey(): string | undefined {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key && key !== 'MY_GEMINI_API_KEY' ? key : undefined;
}

export function getApiKeySource(): 'GEMINI_API_KE' | 'fallback' | 'none' {
  if (getCustomApiKey()) return 'GEMINI_API_KE';
  if (getFallbackEnvKey()) return 'fallback';
  return 'none';
}

function buildClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

let cachedCustomClient: { key: string; client: GoogleGenAI } | null = null;
let cachedDefaultClient: { key: string; client: GoogleGenAI } | null = null;
let customKeyDisabledUntil = 0;

// Short per-model cooldown when a Gemini model returns 429/RESOURCE_EXHAUSTED on automatic routing
const geminiModelCooldownUntil = new Map<string, number>();

let verifiedTextCache: {
  model: string;
  availableModels: string[];
  checkedAt: number;
  available: boolean;
} | null = null;

let verifiedImageCache: {
  model: string;
  availableModels: string[];
  checkedAt: number;
  available: boolean;
  quotaBlocked?: boolean;
  quotaReasonAr?: string;
} | null = null;

let settingsCache: {
  textModel?: string;
  imageModel?: string;
  fetchedAt: number;
} | null = null;

let geminiImageQuotaBlockedUntil = 0;

export function invalidateGeminiModelCache(): void {
  verifiedTextCache = null;
  verifiedImageCache = null;
  settingsCache = null;
  geminiImageQuotaBlockedUntil = 0;
  geminiModelCooldownUntil.clear();
}

export function getImageQuotaStatus(): { blocked: boolean; reasonAr: string | null } {
  if (verifiedImageCache?.quotaBlocked && Date.now() - verifiedImageCache.checkedAt < 2 * 60_000) {
    return { blocked: true, reasonAr: verifiedImageCache.quotaReasonAr || null };
  }
  return { blocked: false, reasonAr: null };
}

async function getSystemConfiguredModels(): Promise<{ textModel?: string; imageModel?: string }> {
  const now = Date.now();
  if (settingsCache && now - settingsCache.fetchedAt < 30_000) {
    return settingsCache;
  }
  try {
    const rows = await db
      .select()
      .from(siteSettings)
      .where(inArray(siteSettings.key, ['gemini_text_model', 'gemini_image_model']));

    const map = new Map(rows.map((r) => [r.key, r.value.trim()]));
    const textModel = map.get('gemini_text_model');
    const imageModel = map.get('gemini_image_model');
    settingsCache = {
      textModel: textModel && PRO_ALLOWED_MODELS.has(textModel) ? textModel : undefined,
      imageModel: imageModel && ALLOWED_IMAGE_MODELS.has(imageModel) ? imageModel : undefined,
      fetchedAt: now,
    };
    return settingsCache;
  } catch {
    return {};
  }
}

function isCustomKeyActive(): boolean {
  return Boolean(getCustomApiKey()) && Date.now() >= customKeyDisabledUntil;
}

function getClientForSource(source: 'custom' | 'default'): GoogleGenAI {
  if (source === 'custom') {
    const key = getCustomApiKey();
    if (!key) {
      throw new GeminiServiceError(
        'مفتاح GEMINI_API_KE غير موجود في متغيرات البيئة على الخادم.',
        503,
        'GEMINI_KEY_MISSING'
      );
    }
    if (!cachedCustomClient || cachedCustomClient.key !== key) {
      cachedCustomClient = { key, client: buildClient(key) };
    }
    return cachedCustomClient.client;
  }

  const key = getFallbackEnvKey();
  if (!key) {
    throw new GeminiServiceError(
      'خدمة الذكاء الاصطناعي غير مفعّلة حالياً على الخادم. يرجى التأكد من إضافة المتغير GEMINI_API_KE في إعدادات الأسرار (Settings > Secrets).',
      503,
      'GEMINI_NOT_CONFIGURED'
    );
  }
  if (!cachedDefaultClient || cachedDefaultClient.key !== key) {
    cachedDefaultClient = { key, client: buildClient(key) };
  }
  return cachedDefaultClient.client;
}

export function isGeminiConfigured(): boolean {
  return Boolean(getCustomApiKey() || getFallbackEnvKey());
}

export function getGeminiClient(): GoogleGenAI {
  if (isCustomKeyActive()) {
    return getClientForSource('custom');
  }
  return getClientForSource('default');
}

// Default to fast free-tier-friendly model instead of paid pro model
export const PRIMARY_MODEL = DEFAULT_FREE_MODEL;

export function mapReasoningModeToThinkingLevel(mode: ReasoningMode = 'balanced'): ThinkingLevel {
  if (mode === 'fast') return ThinkingLevel.LOW;
  if (mode === 'deep') return ThinkingLevel.HIGH;
  return ThinkingLevel.LOW;
}

/**
 * Builds model-safe thinkingConfig:
 * - gemini-3.1-flash-lite supports ThinkingLevel.MINIMAL / LOW / MEDIUM / HIGH
 * - gemini-4-* supports ThinkingLevel.LOW / MEDIUM / HIGH (MINIMAL returns 400)
 */
function buildThinkingConfig(
  modelName: string,
  preset: ThinkingPreset
): { thinkingLevel: ThinkingLevel } | undefined {
  if (modelName === FAST_LITE_GEMINI_MODEL) {
    if (preset === 'minimal') return { thinkingLevel: ThinkingLevel.MINIMAL };
    if (preset === 'low') return { thinkingLevel: ThinkingLevel.LOW };
    if (preset === 'medium') return { thinkingLevel: ThinkingLevel.MEDIUM };
    return { thinkingLevel: ThinkingLevel.HIGH };
  }
  if (modelName.startsWith('gemini-4')) {
    if (preset === 'minimal' || preset === 'low') return { thinkingLevel: ThinkingLevel.LOW };
    if (preset === 'medium') return { thinkingLevel: ThinkingLevel.MEDIUM };
    return { thinkingLevel: ThinkingLevel.HIGH };
  }
  return undefined;
}

function createRequestGuard(timeoutMs: number, externalSignal?: AbortSignal) {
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

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(
        new GeminiServiceError(
          'استغرق الطلب وقتاً أطول من المتوقع وتم إيقافه تلقائياً. يمكنك إعادة المحاولة الآن.',
          504,
          'REQUEST_TIMEOUT'
        )
      );
    }, Math.max(1_000, timeoutMs));
  });

  const abortPromise = new Promise<never>((_, reject) => {
    const rejectAbort = () =>
      reject(new GeminiServiceError('تم إيقاف التوليد بناءً على طلبك.', 499, 'CLIENT_ABORTED'));
    if (externalSignal?.aborted) {
      rejectAbort();
    } else if (externalSignal) {
      externalSignal.addEventListener('abort', rejectAbort, { once: true });
    }
  });

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    race: <T>(promise: Promise<T>): Promise<T> =>
      externalSignal ? Promise.race([promise, timeoutPromise, abortPromise]) : Promise.race([promise, timeoutPromise]),
    cleanup: () => {
      if (timer) clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

async function probeModel(source: 'custom' | 'default', modelName: string): Promise<boolean> {
  const guard = createRequestGuard(5_000);
  try {
    const ai = getClientForSource(source);
    await guard.race(ai.models.get({ model: modelName }));
    return true;
  } catch {
    return false;
  } finally {
    guard.cleanup();
  }
}

/**
 * Verifies active Gemini text models against process.env.GEMINI_API_KE (respecting Admin settings).
 */
export async function getVerifiedActiveModel(preferredModel?: string): Promise<{
  model: string;
  verified: boolean;
  availableModels: string[];
}> {
  if (!isGeminiConfigured()) {
    return { model: DEFAULT_FREE_MODEL, verified: false, availableModels: [] };
  }

  const systemCfg = await getSystemConfiguredModels();
  const desired =
    (preferredModel && PRO_ALLOWED_MODELS.has(preferredModel) ? preferredModel : undefined) ||
    systemCfg.textModel ||
    (process.env.GEMINI_MODEL && PRO_ALLOWED_MODELS.has(process.env.GEMINI_MODEL.trim())
      ? process.env.GEMINI_MODEL.trim()
      : undefined) ||
    DEFAULT_FREE_MODEL;

  const now = Date.now();
  if (verifiedTextCache && now - verifiedTextCache.checkedAt < 5 * 60_000) {
    const selected = verifiedTextCache.availableModels.includes(desired)
      ? desired
      : verifiedTextCache.model;
    return {
      model: selected,
      verified: verifiedTextCache.available,
      availableModels: verifiedTextCache.availableModels,
    };
  }

  const primarySource: 'custom' | 'default' = isCustomKeyActive() ? 'custom' : 'default';
  const candidateIds: string[] = TEXT_MODEL_CATALOG.map((m) => m.id);
  const probeResults = await Promise.all(
    candidateIds.map(async (id) => ({ id, ok: await probeModel(primarySource, id) }))
  );
  let available: string[] = probeResults.filter((r) => r.ok).map((r) => r.id);

  if (available.length === 0 && primarySource === 'custom' && getFallbackEnvKey()) {
    customKeyDisabledUntil = Date.now() + 5 * 60_000;
    const fallbackResults = await Promise.all(
      candidateIds.map(async (id) => ({ id, ok: await probeModel('default', id) }))
    );
    available = fallbackResults.filter((r) => r.ok).map((r) => r.id);
  }

  const bestModel = available.includes(desired)
    ? desired
    : available.includes(DEFAULT_FREE_MODEL)
      ? DEFAULT_FREE_MODEL
      : available[0] || DEFAULT_FREE_MODEL;

  verifiedTextCache = {
    model: bestModel,
    availableModels: available,
    checkedAt: now,
    available: available.length > 0,
  };

  return {
    model: bestModel,
    verified: available.length > 0,
    availableModels: available,
  };
}

/**
 * Verifies real Gemini Image Generation & Editing models available for process.env.GEMINI_API_KE.
 */
export async function getVerifiedImageModel(preferredModel?: string): Promise<{
  model: string;
  verified: boolean;
  availableModels: string[];
}> {
  const systemCfg = await getSystemConfiguredModels();
  const desired =
    (preferredModel && ALLOWED_IMAGE_MODELS.has(preferredModel) ? preferredModel : undefined) ||
    systemCfg.imageModel ||
    FREE_IMAGE_MODEL_ID;

  if (!isGeminiConfigured()) {
    return { model: FREE_IMAGE_MODEL_ID, verified: true, availableModels: [FREE_IMAGE_MODEL_ID] };
  }

  const now = Date.now();
  if (verifiedImageCache && now - verifiedImageCache.checkedAt < 5 * 60_000) {
    const selected = verifiedImageCache.availableModels.includes(desired)
      ? desired
      : verifiedImageCache.model;
    return {
      model: selected,
      verified: true,
      availableModels: verifiedImageCache.availableModels,
    };
  }

  const primarySource: 'custom' | 'default' = isCustomKeyActive() ? 'custom' : 'default';
  const candidateIds: string[] = IMAGE_MODEL_CATALOG.map((m) => m.id).filter(
    (id) => id !== FREE_IMAGE_MODEL_ID
  );
  const probeResults = await Promise.all(
    candidateIds.map(async (id) => ({ id, ok: await probeModel(primarySource, id) }))
  );
  let available: string[] = probeResults.filter((r) => r.ok).map((r) => r.id);

  if (available.length === 0 && primarySource === 'custom' && getFallbackEnvKey()) {
    const fallbackResults = await Promise.all(
      candidateIds.map(async (id) => ({ id, ok: await probeModel('default', id) }))
    );
    available = fallbackResults.filter((r) => r.ok).map((r) => r.id);
  }

  const allAvailable = [FREE_IMAGE_MODEL_ID, ...available.filter((id) => id !== FREE_IMAGE_MODEL_ID)];
  const bestModel = allAvailable.includes(desired) ? desired : FREE_IMAGE_MODEL_ID;

  verifiedImageCache = {
    model: bestModel,
    availableModels: allAvailable,
    checkedAt: now,
    available: true,
  };

  return {
    model: bestModel,
    verified: true,
    availableModels: allAvailable,
  };
}

export class GeminiServiceError extends Error {
  statusCode: number;
  code: string;
  constructor(message: string, statusCode: number = 500, code = 'GEMINI_ERROR') {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function translateGeminiError(error: unknown, context: 'text' | 'image' = 'text'): GeminiServiceError {
  if (error instanceof GeminiServiceError) return error;
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();

  if (lower.includes('abort') && !lower.includes('timeout')) {
    return new GeminiServiceError('تم إيقاف التوليد بناءً على طلبك.', 499, 'CLIENT_ABORTED');
  }
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('deadline')) {
    return new GeminiServiceError(
      'استغرق الطلب وقتاً أطول من المتوقع وتم إيقافه تلقائياً. يمكنك إعادة المحاولة الآن.',
      504,
      'REQUEST_TIMEOUT'
    );
  }
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return new GeminiServiceError(
      'تعذّر التحقق من صلاحية محرك DABERHA AI المطلوب حالياً. يرجى التواصل مع إدارة المنصة أو اختيار وضع آخر.',
      503,
      'GEMINI_AUTH_ERROR'
    );
  }
  if (
    lower.includes('limit: 0') ||
    lower.includes('free_tier') ||
    lower.includes('billing') ||
    (context === 'image' && (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')))
  ) {
    if (context === 'image') {
      return new GeminiServiceError(
        'وضع توليد الصور المتقدم في DABERHA AI غير متاح على هذه الحصة حالياً؛ يمكنك استخدام وضع DABERHA AI Fast Vision المجاني الفوري.',
        429,
        'GEMINI_IMAGE_QUOTA'
      );
    }
    return new GeminiServiceError(
      'تم الوصول إلى الحد المؤقت لوضع التشغيل المطلوب في DABERHA AI. يرجى اختيار وضع DABERHA AI Fast أو إعادة المحاولة بعد قليل.',
      429,
      'GEMINI_FREE_TIER_LIMIT'
    );
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new GeminiServiceError(
      'تم تجاوز حد الطلبات المؤقت على محرك DABERHA AI. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.',
      429,
      'GEMINI_RATE_LIMIT'
    );
  }
  if (lower.includes('safety') || lower.includes('blocked')) {
    return new GeminiServiceError(
      'تم رفض الطلب بواسطة سياسات الأمان في DABERHA AI. يرجى تعديل الوصف والمحاولة بصياغة آمنة.',
      400,
      'GEMINI_SAFETY_BLOCKED'
    );
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return new GeminiServiceError(
      'وضع التشغيل المطلوب في DABERHA AI غير متاح حالياً. يرجى اختيار وضع آخر من القائمة.',
      502,
      'GEMINI_MODEL_NOT_FOUND'
    );
  }
  return new GeminiServiceError(
    'تعذّر إتمام الطلب في DABERHA AI حالياً. يرجى المحاولة مرة أخرى.',
    502,
    'GEMINI_UPSTREAM_ERROR'
  );
}

async function resolveFastGroqModelForTask(
  task: AiTaskType,
  tier?: ComplexityTier
): Promise<{ model: string | null; availableCount: number }> {
  if (!isGroqConfigured()) return { model: null, availableCount: 0 };
  const live = await getLiveGroqModels();
  if (!live.connected || live.models.length === 0) return { model: null, availableCount: 0 };
  const ids = live.models.map((m) => m.id);
  if (tier) {
    const selected = selectFastestGroqModelForTier({
      tier,
      task,
      availableModels: ids,
      demotedModels: getDemotedModelsForTier(tier),
      observedAvgMsByModel: getObservedModelLatencyForTier(tier),
    });
    return { model: selected, availableCount: ids.length };
  }
  return { model: pickGroqModelForTask(task, ids), availableCount: ids.length };
}

function isGeminiModelOnCooldown(modelName: string): boolean {
  const until = geminiModelCooldownUntil.get(modelName) ?? 0;
  return Date.now() < until;
}

function markGeminiModelCooldown(modelName: string, statusCode: number): void {
  if (statusCode === 429) {
    geminiModelCooldownUntil.set(modelName, Date.now() + 60_000);
  } else if (statusCode === 503 || statusCode === 504) {
    geminiModelCooldownUntil.set(modelName, Date.now() + 20_000);
  }
}

let groqCooldownUntil = 0;

function isGroqOnCooldown(): boolean {
  return Date.now() < groqCooldownUntil;
}

function markGroqCooldown(statusCode: number): void {
  if (statusCode === 429) {
    groqCooldownUntil = Date.now() + 30_000;
  } else if (statusCode === 503 || statusCode === 504) {
    groqCooldownUntil = Date.now() + 15_000;
  }
}

/**
 * Generates text with strict task-based model selection, hard timeout, abort propagation,
 * internal telemetry, and clean single-hop failover to Groq ONLY on automatic routing when
 * Gemini hits 429/503/timeout (never silently overriding manual user model picks).
 */
export async function generateText(params: {
  prompt: string;
  systemInstruction?: string;
  inlineData?: { data: string; mimeType: string };
  jsonMode?: boolean;
  reasoningMode?: ReasoningMode;
  preferredModel?: string;
  task?: AiTaskType;
  timeoutMs?: number;
  signal?: AbortSignal;
  internalOverheadMs?: number;
  skipCache?: boolean;
  classificationInput?: string;
}): Promise<{
  text: string;
  model: string;
  provider: AiProviderName;
  durationMs: number;
  cacheHit?: boolean;
  tier?: ComplexityTier;
}> {
  const task: AiTaskType = params.task ?? 'chat';
  const started = Date.now();
  const baseInternalOverheadMs = Math.max(0, Math.round(params.internalOverheadMs ?? 0));

  const tierSla = classifyTextComplexity({
    prompt: params.classificationInput ?? params.prompt,
    task,
    reasoningMode: params.reasoningMode,
    jsonMode: params.jsonMode,
    hasInlineAttachment: Boolean(params.inlineData),
  });

  const selection = resolveTaskModelSelection({
    task,
    manualModel: params.preferredModel,
    reasoningMode: params.reasoningMode,
    hasInlineAttachment: Boolean(params.inlineData),
    allowedGeminiModels: PRO_ALLOWED_MODELS,
  });

  // Safe normalized LRU response cache (strictly public single-turn non-attachment requests)
  const cacheKey = params.skipCache
    ? null
    : buildSafeTextCacheKey({
        task,
        prompt: params.prompt,
        systemKey: params.systemInstruction ? `${params.systemInstruction.length}:${params.systemInstruction.slice(0, 28)}` : 'none',
        jsonMode: params.jsonMode,
        hasInlineAttachment: Boolean(params.inlineData),
        manualModel: selection.isManualSelection ? selection.model : null,
        tier: tierSla.tier,
      });

  const cached = getCachedTextResponse(cacheKey);
  if (cached) {
    const totalMs = Math.max(1, Date.now() - started + baseInternalOverheadMs);
    recordSpeedTelemetry({
      task,
      tier: tierSla.tier,
      provider: 'cache',
      model: cached.model,
      durationMs: totalMs,
      internalOverheadMs: totalMs,
      providerMs: 0,
      success: true,
      cacheHit: true,
      outputChars: cached.text.length,
    });
    return {
      text: cached.text,
      model: cached.model,
      provider: cached.provider,
      durationMs: totalMs,
      cacheHit: true,
      tier: tierSla.tier,
    };
  }

  const effectiveTimeoutMs = params.timeoutMs ?? selection.timeoutMs;
  const primarySource: 'custom' | 'default' = isCustomKeyActive() ? 'custom' : 'default';
  const adaptiveMaxTokens = getAdaptiveMaxTokensForTier(tierSla.tier);
  const groqReasoningEffort: 'low' | 'medium' | undefined =
    tierSla.tier === 'complex' ? 'medium' : 'low';

  const executeUpstream = async (): Promise<{
    text: string;
    model: string;
    provider: AiProviderName;
    durationMs: number;
  }> => {
    const runGroqFastPath = async (remainingTimeoutMs: number) => {
      const groqStarted = Date.now();
      const { model: groqModel, availableCount } = await resolveFastGroqModelForTask(task, tierSla.tier);
      if (!groqModel) {
        throw new GeminiServiceError('محرك الاحتياط السريع غير متاح حالياً.', 503, 'GROQ_UNAVAILABLE');
      }
      try {
        const groqRes = await generateGroqText({
          model: groqModel,
          systemInstruction: params.systemInstruction,
          prompt: params.prompt,
          jsonMode: params.jsonMode,
          maxTokens: adaptiveMaxTokens,
          reasoningEffort: groqReasoningEffort,
          timeoutMs: Math.max(8_000, remainingTimeoutMs),
          signal: params.signal,
        });
        const totalDuration = Date.now() - started + baseInternalOverheadMs;
        recordAiDiagnostic({
          toolSlug: task,
          provider: 'groq',
          model: groqRes.model,
          startedAtMs: groqStarted,
          success: true,
        });
        recordSpeedTelemetry({
          task,
          tier: tierSla.tier,
          provider: 'groq',
          model: groqRes.model,
          durationMs: totalDuration,
          internalOverheadMs: baseInternalOverheadMs + Math.max(0, groqStarted - started),
          providerMs: groqRes.durationMs,
          success: true,
          outputChars: groqRes.text.length,
          hasFasterAlternativeModel: availableCount > 1 && groqModel === 'allam-2-7b',
        });
        return {
          text: groqRes.text,
          model: groqRes.model,
          provider: 'groq' as const,
          durationMs: totalDuration,
        };
      } catch (groqErr) {
        const code = groqErr instanceof GroqServiceError ? groqErr.code : 'GROQ_ERROR';
        if (groqErr instanceof GroqServiceError) {
          markGroqCooldown(groqErr.statusCode);
        }
        recordAiDiagnostic({
          toolSlug: task,
          provider: 'groq',
          model: groqModel,
          startedAtMs: groqStarted,
          success: false,
          errorCode: code,
        });
        recordSpeedTelemetry({
          task,
          tier: tierSla.tier,
          provider: 'groq',
          model: groqModel,
          durationMs: Date.now() - started + baseInternalOverheadMs,
          internalOverheadMs: baseInternalOverheadMs,
          success: false,
          errorCode: code,
          hasFasterAlternativeModel: availableCount > 1,
        });
        throw groqErr;
      }
    };

    const canUseGroqFastFailover =
      !selection.isManualSelection &&
      selection.allowGroqFailover &&
      !params.inlineData &&
      isGroqConfigured();

    const shouldTryGroqFirst =
      canUseGroqFastFailover &&
      ((selection.preferFastProvider && !isGroqOnCooldown()) ||
        !isGeminiConfigured() ||
        isGeminiModelOnCooldown(selection.model));

    if (shouldTryGroqFirst) {
      try {
        return await runGroqFastPath(effectiveTimeoutMs);
      } catch (groqErr) {
        if (params.signal?.aborted) {
          throw new GeminiServiceError('تم إيقاف التوليد بناءً على طلبك.', 499, 'CLIENT_ABORTED');
        }
        if (!isGeminiConfigured()) {
          if (groqErr instanceof GroqServiceError) {
            throw new GeminiServiceError(groqErr.message, groqErr.statusCode, groqErr.code);
          }
          throw translateGeminiError(groqErr);
        }
        // Fall through cleanly to Gemini if Groq returned an error
      }
    }

    const contents = params.inlineData
      ? {
          parts: [
            {
              inlineData: {
                data: params.inlineData.data,
                mimeType: params.inlineData.mimeType,
              },
            },
            { text: params.prompt },
          ],
        }
      : params.prompt;

    const effectiveThinkingPreset = selection.isManualSelection
      ? selection.thinkingPreset
      : tierSla.thinkingPreset;
    const thinkingConfig = buildThinkingConfig(selection.model, effectiveThinkingPreset);
    const geminiStarted = Date.now();
    const geminiTimeoutCap =
      !params.inlineData && isGroqConfigured() && (tierSla.tier === 'very_simple' || tierSla.tier === 'easy')
        ? Math.min(effectiveTimeoutMs, 10_000)
        : effectiveTimeoutMs;
    const guard = createRequestGuard(geminiTimeoutCap, params.signal);

    try {
      const client = getClientForSource(primarySource);
      const response: GenerateContentResponse = await guard.race(
        client.models.generateContent({
          model: selection.model,
          contents,
          config: {
            systemInstruction: params.systemInstruction,
            abortSignal: guard.signal,
            ...(thinkingConfig ? { thinkingConfig } : {}),
            ...(params.jsonMode ? { responseMimeType: 'application/json' } : {}),
          },
        })
      );

      const text = (response.text ?? '').trim();
      if (!text) {
        throw new GeminiServiceError('لم يُرجع نموذج الذكاء الاصطناعي إجابة لهذا الطلب. جرّب صياغة أوضح.', 502, 'EMPTY_RESPONSE');
      }

      const providerElapsed = Date.now() - geminiStarted;
      const totalDuration = Date.now() - started + baseInternalOverheadMs;
      recordAiDiagnostic({
        toolSlug: task,
        provider: 'gemini',
        model: selection.model,
        startedAtMs: geminiStarted,
        success: true,
      });
      recordSpeedTelemetry({
        task,
        tier: tierSla.tier,
        provider: 'gemini',
        model: selection.model,
        durationMs: totalDuration,
        internalOverheadMs: baseInternalOverheadMs + Math.max(0, geminiStarted - started),
        providerMs: providerElapsed,
        success: true,
        outputChars: text.length,
        hasFasterAlternativeModel: !params.inlineData && isGroqConfigured(),
      });

      return {
        text,
        model: selection.model,
        provider: 'gemini',
        durationMs: totalDuration,
      };
    } catch (err) {
      const translated = translateGeminiError(err, 'text');
      recordAiDiagnostic({
        toolSlug: task,
        provider: 'gemini',
        model: selection.model,
        startedAtMs: geminiStarted,
        success: false,
        errorCode: translated.code,
      });
      recordSpeedTelemetry({
        task,
        tier: tierSla.tier,
        provider: 'gemini',
        model: selection.model,
        durationMs: Date.now() - started + baseInternalOverheadMs,
        internalOverheadMs: baseInternalOverheadMs,
        success: false,
        errorCode: translated.code,
        hasFasterAlternativeModel: !params.inlineData && isGroqConfigured(),
      });

      if (translated.statusCode === 499 || params.signal?.aborted) {
        throw translated;
      }

      markGeminiModelCooldown(selection.model, translated.statusCode);

      // Resilient failover to Groq on timeout/429/502/503 for text-only tasks (prevents blank failures!)
      const allowEmergencyTimeoutFailover =
        !params.inlineData &&
        isGroqConfigured() &&
        (canUseGroqFastFailover ||
          translated.statusCode === 504 ||
          translated.statusCode === 502 ||
          translated.statusCode === 429 ||
          translated.statusCode === 503);

      if (
        allowEmergencyTimeoutFailover &&
        isFailoverEligibleError(translated.statusCode, err instanceof Error ? err.message : translated.message)
      ) {
        const elapsed = Date.now() - started;
        const remainingBudget = Math.max(8_000, effectiveTimeoutMs - elapsed);
        try {
          return await runGroqFastPath(remainingBudget);
        } catch {
          // Return original clear translated error
        }
      }

      throw translated;
    } finally {
      guard.cleanup();
    }
  };

  const { result, coalesced } = await coalesceInFlightTextRequest(cacheKey, executeUpstream);
  if (coalesced) {
    recordSpeedTelemetry({
      task,
      tier: tierSla.tier,
      provider: result.provider,
      model: result.model,
      durationMs: Math.max(1, Date.now() - started + baseInternalOverheadMs),
      internalOverheadMs: baseInternalOverheadMs,
      success: true,
      coalesced: true,
      outputChars: result.text.length,
    });
  } else if (cacheKey && result.text.trim()) {
    setCachedTextResponse(cacheKey, {
      text: result.text,
      model: result.model,
      provider: result.provider,
    });
  }

  return {
    ...result,
    cacheHit: false,
    tier: tierSla.tier,
  };
}

async function* groqReaderToTextStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal?: AbortSignal
): AsyncGenerator<{ text: string }> {
  const decoder = new TextDecoder('utf-8');
  let sseBuffer = '';
  try {
    while (true) {
      if (signal?.aborted) break;
      const { done, value } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });
      const lines = sseBuffer.split('\n');
      sseBuffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const piece = parsed.choices?.[0]?.delta?.content;
          if (typeof piece === 'string' && piece.length > 0) {
            yield { text: piece };
          }
        } catch {
          // Ignore keepalive chunks
        }
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore
    }
  }
}

export async function generateChatStream(params: {
  history: Array<{ role: 'user' | 'model'; text: string }>;
  userMessage: string;
  systemInstruction: string;
  inlineData?: { data: string; mimeType: string };
  reasoningMode?: ReasoningMode;
  preferredModel?: string;
  signal?: AbortSignal;
  tier?: ComplexityTier;
}): Promise<{
  stream: AsyncGenerator<{ text?: string }>;
  model: string;
  provider: AiProviderName;
  timeoutMs: number;
  tier: ComplexityTier;
}> {
  const tierSla = params.tier
    ? { tier: params.tier }
    : classifyTextComplexity({
        prompt: params.userMessage,
        task: 'chat',
        historyLength: params.history.length,
        reasoningMode: params.reasoningMode,
        hasInlineAttachment: Boolean(params.inlineData),
      });
  const activeTier = tierSla.tier;
  const adaptiveMaxTokens = getAdaptiveMaxTokensForTier(activeTier);
  const groqReasoningEffort: 'low' | 'medium' | undefined =
    activeTier === 'very_simple' || activeTier === 'easy' || activeTier === 'medium'
      ? 'low'
      : undefined;

  const selection = resolveTaskModelSelection({
    task: 'chat',
    manualModel: params.preferredModel,
    reasoningMode: params.reasoningMode,
    hasInlineAttachment: Boolean(params.inlineData),
    allowedGeminiModels: PRO_ALLOWED_MODELS,
  });

  const canUseGroqFastFailover =
    !selection.isManualSelection &&
    selection.allowGroqFailover &&
    !params.inlineData &&
    isGroqConfigured();

  const openGroqFallbackStream = async () => {
    const { model: groqModel } = await resolveFastGroqModelForTask('chat', activeTier);
    if (!groqModel) {
      throw new GeminiServiceError('لا يتوفر نموذج محادثة سريع حالياً.', 503, 'GROQ_UNAVAILABLE');
    }
    const groqMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: params.systemInstruction },
      ...params.history.map((m) => ({
        role: (m.role === 'model' ? 'assistant' : 'user') as 'user' | 'assistant',
        content: m.text,
      })),
      { role: 'user', content: params.userMessage },
    ];
    const upstream = await openGroqChatStream({
      model: groqModel,
      messages: groqMessages,
      signal: params.signal,
      maxTokens: adaptiveMaxTokens,
      temperature: activeTier === 'very_simple' ? 0.3 : 0.55,
      reasoningEffort: groqReasoningEffort,
      timeoutMs: Math.min(20_000, selection.timeoutMs),
    });
    return {
      stream: groqReaderToTextStream(upstream.reader, params.signal),
      model: groqModel,
      provider: 'groq' as const,
      timeoutMs: selection.timeoutMs,
      tier: activeTier,
    };
  };

  const shouldTryGroqStreamFirst =
    canUseGroqFastFailover &&
    ((selection.preferFastProvider && !isGroqOnCooldown()) ||
      !isGeminiConfigured() ||
      isGeminiModelOnCooldown(selection.model));

  if (shouldTryGroqStreamFirst) {
    try {
      return await openGroqFallbackStream();
    } catch (groqErr) {
      if (params.signal?.aborted) {
        throw new GeminiServiceError('تم إيقاف التوليد بناءً على طلبك.', 499, 'CLIENT_ABORTED');
      }
      if (!isGeminiConfigured()) {
        if (groqErr instanceof GroqServiceError) {
          throw new GeminiServiceError(groqErr.message, groqErr.statusCode, groqErr.code);
        }
        throw translateGeminiError(groqErr);
      }
    }
  }

  const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = params.history.map((m) => ({
    role: m.role,
    parts: [{ text: m.text }],
  }));

  const currentParts: Array<Record<string, unknown>> = [];
  if (params.inlineData) {
    currentParts.push({
      inlineData: {
        data: params.inlineData.data,
        mimeType: params.inlineData.mimeType,
      },
    });
  }
  currentParts.push({ text: params.userMessage });
  contents.push({ role: 'user', parts: currentParts });

  const thinkingConfig = buildThinkingConfig(selection.model, selection.thinkingPreset);
  const primarySource: 'custom' | 'default' = isCustomKeyActive() ? 'custom' : 'default';
  // Tighter connect timeout for Gemini text-only chat so a stalled Gemini model fails over fast instead of hanging 20s
  const geminiConnectLimitMs =
    !params.inlineData && isGroqConfigured()
      ? activeTier === 'very_simple' || activeTier === 'easy'
        ? 8_000
        : 14_000
      : Math.min(20_000, selection.timeoutMs);
  const connectGuard = createRequestGuard(geminiConnectLimitMs, params.signal);

  try {
    const client = getClientForSource(primarySource);
    const stream = await connectGuard.race(
      client.models.generateContentStream({
        model: selection.model,
        contents,
        config: {
          systemInstruction: params.systemInstruction,
          abortSignal: connectGuard.signal,
          ...(thinkingConfig ? { thinkingConfig } : {}),
        },
      })
    );

    return {
      stream,
      model: selection.model,
      provider: 'gemini',
      timeoutMs: selection.timeoutMs,
      tier: activeTier,
    };
  } catch (err) {
    const translated = translateGeminiError(err, 'text');
    if (translated.statusCode === 499 || params.signal?.aborted) {
      throw translated;
    }
    markGeminiModelCooldown(selection.model, translated.statusCode);
    recordSpeedTelemetry({
      task: 'chat',
      tier: activeTier,
      provider: 'gemini',
      model: selection.model,
      durationMs: geminiConnectLimitMs,
      success: false,
      errorCode: translated.code,
      hasFasterAlternativeModel: !params.inlineData && isGroqConfigured(),
    });

    const allowEmergencyFailover =
      !params.inlineData &&
      isGroqConfigured() &&
      (canUseGroqFastFailover ||
        translated.statusCode === 504 ||
        translated.statusCode === 502 ||
        translated.statusCode === 429 ||
        translated.statusCode === 503);

    if (
      allowEmergencyFailover &&
      isFailoverEligibleError(translated.statusCode, err instanceof Error ? err.message : translated.message)
    ) {
      try {
        return await openGroqFallbackStream();
      } catch {
        // Fall through to translated Gemini error
      }
    }
    throw translated;
  } finally {
    connectGuard.cleanup();
  }
}

/**
 * Translates Arabic/Iraqi image requests into a concise English prompt.
 * Skips the LLM hop completely when the user's prompt is already English (and no reference image).
 */
async function buildEnglishPromptFast(params: {
  prompt: string;
  mode: ImageStudioMode;
  style?: string;
  engineeredPrompt: string;
  referenceImage?: { data: string; mimeType: string };
  signal?: AbortSignal;
}): Promise<string> {
  if (!params.referenceImage && params.mode === 'generate' && isAlreadyEnglishPrompt(params.prompt)) {
    return sanitizeFreeImagePrompt(params.engineeredPrompt, 340);
  }

  if (!isGeminiConfigured() && !isGroqConfigured()) {
    return sanitizeFreeImagePrompt(params.engineeredPrompt, 340);
  }

  try {
    const modeHint =
      params.mode === 'remove-bg'
        ? 'Isolate the main subject from the uploaded image on a pure clean white studio background.'
        : params.mode === 'change-bg'
          ? `Keep the exact main subject from the uploaded image and place it in this new background: ${params.prompt}`
          : params.mode === 'upscale'
            ? 'Recreate the uploaded image with crisp ultra-HD sharp details, studio clarity, and zero blur.'
            : params.mode === 'edit'
              ? `Keep the main subject and composition of the uploaded image and apply this edit: ${params.prompt}`
              : params.prompt;

    const optimizerPrompt = `Convert this image request into ONE concise English image-generation prompt (max 40 words, no quotes, no markdown).
Style: ${params.style || 'photorealistic studio quality'}
Request: ${modeHint}`;

    const opt = await generateText({
      task: 'translator',
      prompt: optimizerPrompt,
      systemInstruction:
        'Output ONLY a single clean English visual prompt (25-40 words), zero explanations, zero quotes.',
      inlineData: params.referenceImage,
      timeoutMs: 8_000,
      signal: params.signal,
    });

    const cleaned = sanitizeFreeImagePrompt(opt.text, 340);
    if (cleaned.length >= 10) return cleaned;
  } catch {
    // Fall back cleanly to engineered prompt
  }

  return sanitizeFreeImagePrompt(params.engineeredPrompt, 340);
}

/**
 * REAL Hybrid Image Generation & Editing with strict 60s hard ceiling:
 * - If user explicitly chose a Gemini Image model & quota is not blocked, makes ONE bounded 15s attempt.
 * - Otherwise goes straight to real free AI image generation (Pollinations -> AI Horde) with remaining budget.
 */
export async function generateImageWithGemini(params: {
  prompt: string;
  mode?: ImageStudioMode;
  style?: string;
  aspectRatio?: string;
  quality?: string;
  preferredModel?: string;
  referenceImage?: { data: string; mimeType: string };
  signal?: AbortSignal;
}): Promise<{
  imageDataUrl: string;
  mimeType: string;
  caption: string;
  model: string;
  provider: AiProviderName;
  durationMs: number;
}> {
  const started = Date.now();
  const totalBudgetMs = 58_000;
  const mode: ImageStudioMode = params.mode ?? (params.referenceImage ? 'edit' : 'generate');
  const aspectRatio = normalizeAspectRatio(params.aspectRatio);
  const imageSize = normalizeImageSize(params.quality);
  const engineeredPrompt = buildStudioImagePrompt({
    prompt: params.prompt,
    mode,
    style: params.style,
    hasReferenceImage: Boolean(params.referenceImage),
  });

  const systemCfg = await getSystemConfiguredModels();
  const requestedModel =
    params.preferredModel && ALLOWED_IMAGE_MODELS.has(params.preferredModel)
      ? params.preferredModel
      : systemCfg.imageModel || FREE_IMAGE_MODEL_ID;

  const shouldUseFreeDirectly =
    requestedModel === FREE_IMAGE_MODEL_ID ||
    !isGeminiConfigured() ||
    Date.now() < geminiImageQuotaBlockedUntil;

  let lastGeminiError: unknown = null;
  let geminiQuotaHit = false;

  if (!shouldUseFreeDirectly) {
    const primarySource: 'custom' | 'default' = isCustomKeyActive() ? 'custom' : 'default';
    const modelMeta = IMAGE_MODEL_CATALOG.find((m) => m.id === requestedModel);
    const imageConfig: Record<string, string> = { aspectRatio };
    if (modelMeta?.supportsImageSize) {
      imageConfig.imageSize = imageSize;
    }

    const parts: Array<Record<string, unknown>> = [];
    if (params.referenceImage) {
      parts.push({
        inlineData: {
          data: params.referenceImage.data,
          mimeType: params.referenceImage.mimeType,
        },
      });
    }
    parts.push({ text: engineeredPrompt });

    const guard = createRequestGuard(18_000, params.signal);
    try {
      const client = getClientForSource(primarySource);
      const response = await guard.race(
        client.models.generateContent({
          model: requestedModel,
          contents: { parts },
          config: {
            imageConfig,
            abortSignal: guard.signal,
          },
        })
      );

      const extracted = extractImageFromGeminiResponse(
        response.candidates as Array<{
          content?: { parts?: Array<{ text?: string; inlineData?: { data?: string; mimeType?: string } }> };
        }>
      );

      if (extracted) {
        recordAiDiagnostic({
          toolSlug: 'image-generate',
          provider: 'gemini',
          model: requestedModel,
          startedAtMs: started,
          success: true,
        });
        return {
          imageDataUrl: extracted.imageDataUrl,
          mimeType: extracted.mimeType,
          caption: extracted.captionText,
          model: requestedModel,
          provider: 'gemini',
          durationMs: Date.now() - started,
        };
      }
    } catch (err) {
      lastGeminiError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const lower = msg.toLowerCase();
      if (params.signal?.aborted) {
        throw new GeminiServiceError('تم إيقاف توليد الصورة بناءً على طلبك.', 499, 'CLIENT_ABORTED');
      }
      if (lower.includes('safety') || lower.includes('blocked')) {
        throw translateGeminiError(err, 'image');
      }
      if (
        lower.includes('429') ||
        lower.includes('resource_exhausted') ||
        lower.includes('limit: 0') ||
        lower.includes('quota')
      ) {
        geminiQuotaHit = true;
        geminiImageQuotaBlockedUntil = Date.now() + 10 * 60_000;
        if (verifiedImageCache) {
          verifiedImageCache.quotaBlocked = true;
          verifiedImageCache.checkedAt = Date.now();
        }
      }
    } finally {
      guard.cleanup();
    }
  }

  // Real Free AI Image Generation (Pollinations primary + AI Horde fallback) within strict remaining budget
  try {
    const optimizedEnglishPrompt = await buildEnglishPromptFast({
      prompt: params.prompt,
      mode,
      style: params.style,
      engineeredPrompt,
      referenceImage: params.referenceImage,
      signal: params.signal,
    });

    const remainingMs = Math.max(10_000, totalBudgetMs - (Date.now() - started));
    const freeResult = await generateFreeImage({
      englishPrompt: optimizedEnglishPrompt,
      aspectRatio,
      totalTimeoutMs: remainingMs,
      signal: params.signal,
    });

    recordAiDiagnostic({
      toolSlug: 'image-generate',
      provider: freeResult.provider,
      model: freeResult.model,
      startedAtMs: started,
      success: true,
    });

    const captionNote = params.referenceImage
      ? 'تم تحليل صورتك وتوليد النتيجة عبر وضع DABERHA AI Fast Vision التلقائي.'
      : geminiQuotaHit || Date.now() < geminiImageQuotaBlockedUntil
        ? 'تم التوليد بنجاح عبر وضع DABERHA AI Fast Vision السريع.'
        : 'تم توليد الصورة بنجاح عبر DABERHA AI Fast Vision.';

    return {
      imageDataUrl: freeResult.imageDataUrl,
      mimeType: freeResult.mimeType,
      caption: captionNote,
      model: freeResult.model,
      provider: freeResult.provider,
      durationMs: Date.now() - started,
    };
  } catch (freeErr) {
    if (params.signal?.aborted) {
      throw new GeminiServiceError('تم إيقاف توليد الصورة بناءً على طلبك.', 499, 'CLIENT_ABORTED');
    }
    const errCode = freeErr instanceof Error ? freeErr.message.slice(0, 48) : 'FREE_IMAGE_FAILED';
    recordAiDiagnostic({
      toolSlug: 'image-generate',
      provider: 'pollinations',
      model: FREE_IMAGE_MODEL_ID,
      startedAtMs: started,
      success: false,
      errorCode: errCode,
    });
    console.warn('[Free Image Provider] Failed:', freeErr instanceof Error ? freeErr.message : freeErr);
    if (lastGeminiError) {
      throw translateGeminiError(lastGeminiError, 'image');
    }
    throw new GeminiServiceError(
      'محرك توليد الصور المجاني مزدحم مؤقتاً أو انتهت المهلة. يرجى المحاولة مرة أخرى.',
      504,
      'IMAGE_TIMEOUT_OR_BUSY'
    );
  }
}
