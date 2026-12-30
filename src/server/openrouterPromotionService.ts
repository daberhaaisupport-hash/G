/**
 * DABERHA AI GLOBAL PROMOTION ENGINE — OpenRouter Strictly-$0.00 Integration & Live Audit Service
 *
 * Security & Zero-Cost Guarantees:
 * - Reads `process.env.OPENROUTER_API_KEY` on server ONLY — NEVER logs, returns, persists, or exposes it.
 * - Fetches live `https://openrouter.ai/api/v1/models` and verifies numeric $0.00 input, output,
 *   request, image, web_search, and internal_reasoning pricing (NEVER trusts `:free` alone).
 * - Blocks ANY fallback to paid models (single verified $0.00 model per request; HTTP 402/403 aborts;
 *   HTTP 429 triggers per-model cooldown and rotates ONLY to other verified $0.00 models).
 * - Dry-run promotional post generation & community policy analysis NEVER publish externally.
 * - Saves `server-reports/DABERHA_OPENROUTER_CONNECTION_REPORT.txt` after secret-leak verification.
 */

import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { siteSettings } from '../db/schema.ts';
import { containsUnredactedSecrets } from '../utils/issueExporterLogic.ts';
import {
  OPENROUTER_CONNECTION_REPORT_FILENAME,
  filterAndRankOpenRouterPromotionModels,
  formatOpenRouterConnectionReportTxt,
  type OpenRouterConnectionAuditSnapshot,
  type OpenRouterDryRunCommunityResult,
  type OpenRouterDryRunPostResult,
  type OpenRouterModelProbeResult,
  type RawOpenRouterCatalogEntry,
  type VerifiedPromotionOpenRouterModel,
} from '../utils/openrouterPromotionLogic.ts';

const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const OPENROUTER_KEY_URL = 'https://openrouter.ai/api/v1/auth/key';
const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';

export const GLOBAL_PROMO_OPENROUTER_STATUS_KEY = 'global_promo_openrouter_status_v1';
const REPORTS_DIR = path.resolve(process.cwd(), 'server-reports');
const CATALOG_CACHE_TTL_MS = 10 * 60_000;
const RATE_LIMIT_COOLDOWN_MS = 90_000;

interface LiveCatalogCache {
  fetchedAtMs: number;
  keyCheckHttpStatus: number | null;
  modelsEndpointHttpStatus: number | null;
  keyValid: boolean;
  isFreeTierKey: boolean | null;
  creditUsageUsd: number | null;
  creditLimitUsd: number | null;
  rateLimitInfo: string | null;
  totalCatalogModelsScanned: number;
  rejectedPaidOrNonZeroCount: number;
  rejectedFreeSuffixWithNonZeroPriceCount: number;
  verifiedZeroCostModels: VerifiedPromotionOpenRouterModel[];
  shortlistedPromotionModels: VerifiedPromotionOpenRouterModel[];
  error: string | null;
}

let catalogCache: LiveCatalogCache | null = null;
const modelCooldownUntil = new Map<string, number>();
const recentlyWorkingFreeModels: string[] = [];

function recordWorkingFreeModel(modelId: string): void {
  const idx = recentlyWorkingFreeModels.indexOf(modelId);
  if (idx !== -1) recentlyWorkingFreeModels.splice(idx, 1);
  recentlyWorkingFreeModels.unshift(modelId);
  if (recentlyWorkingFreeModels.length > 6) recentlyWorkingFreeModels.length = 6;
}

function getServerOpenRouterApiKey(): string | undefined {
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

export function isPromotionOpenRouterConfigured(): boolean {
  return Boolean(getServerOpenRouterApiKey());
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 15_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchVerifiedZeroCostOpenRouterCatalog(
  forceRefresh = false
): Promise<LiveCatalogCache> {
  const apiKey = getServerOpenRouterApiKey();
  const now = Date.now();

  if (!apiKey) {
    return {
      fetchedAtMs: now,
      keyCheckHttpStatus: null,
      modelsEndpointHttpStatus: null,
      keyValid: false,
      isFreeTierKey: null,
      creditUsageUsd: null,
      creditLimitUsd: null,
      rateLimitInfo: null,
      totalCatalogModelsScanned: 0,
      rejectedPaidOrNonZeroCount: 0,
      rejectedFreeSuffixWithNonZeroPriceCount: 0,
      verifiedZeroCostModels: [],
      shortlistedPromotionModels: [],
      error: 'OPENROUTER_API_KEY is not present in the backend runtime environment.',
    };
  }

  if (!forceRefresh && catalogCache && now - catalogCache.fetchedAtMs < CATALOG_CACHE_TTL_MS) {
    return catalogCache;
  }

  try {
    const [keyRes, modelsRes] = await Promise.all([
      fetchWithTimeout(
        OPENROUTER_KEY_URL,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
        },
        12_000
      ).catch(() => null),
      fetchWithTimeout(
        OPENROUTER_MODELS_URL,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
        },
        15_000
      ),
    ]);

    const keyCheckHttpStatus = keyRes ? keyRes.status : null;
    const modelsEndpointHttpStatus = modelsRes.status;
    let keyValid = Boolean(keyRes && keyRes.ok);
    let isFreeTierKey: boolean | null = null;
    let creditUsageUsd: number | null = null;
    let creditLimitUsd: number | null = null;
    let rateLimitInfo: string | null = null;

    if (keyRes && keyRes.ok) {
      const keyJson = (await keyRes.json().catch(() => ({}))) as {
        data?: {
          usage?: number;
          limit?: number | null;
          is_free_tier?: boolean;
          rate_limit?: { requests?: number; interval?: string };
        };
      };
      const kd = keyJson?.data;
      if (kd) {
        if (typeof kd.is_free_tier === 'boolean') isFreeTierKey = kd.is_free_tier;
        if (typeof kd.usage === 'number') creditUsageUsd = kd.usage;
        if (typeof kd.limit === 'number') creditLimitUsd = kd.limit;
        if (kd.rate_limit?.requests && kd.rate_limit?.interval) {
          rateLimitInfo = `${kd.rate_limit.requests} requests / ${kd.rate_limit.interval}`;
        }
      }
    }

    if (!modelsRes.ok) {
      const errMsg =
        modelsRes.status === 401 || modelsRes.status === 403
          ? `OpenRouter rejected OPENROUTER_API_KEY (HTTP ${modelsRes.status}).`
          : `OpenRouter /api/v1/models returned HTTP ${modelsRes.status}.`;
      catalogCache = {
        fetchedAtMs: now,
        keyCheckHttpStatus,
        modelsEndpointHttpStatus,
        keyValid: false,
        isFreeTierKey,
        creditUsageUsd,
        creditLimitUsd,
        rateLimitInfo,
        totalCatalogModelsScanned: 0,
        rejectedPaidOrNonZeroCount: 0,
        rejectedFreeSuffixWithNonZeroPriceCount: 0,
        verifiedZeroCostModels: [],
        shortlistedPromotionModels: [],
        error: errMsg,
      };
      return catalogCache;
    }

    const modelsJson = (await modelsRes.json().catch(() => ({}))) as {
      data?: RawOpenRouterCatalogEntry[];
    };
    const rawList = Array.isArray(modelsJson?.data) ? modelsJson.data : [];
    const ranked = filterAndRankOpenRouterPromotionModels(rawList);

    if (keyCheckHttpStatus === null && ranked.verifiedZeroCostModels.length > 0) {
      keyValid = true;
    }

    catalogCache = {
      fetchedAtMs: now,
      keyCheckHttpStatus,
      modelsEndpointHttpStatus,
      keyValid,
      isFreeTierKey,
      creditUsageUsd,
      creditLimitUsd,
      rateLimitInfo,
      totalCatalogModelsScanned: rawList.length,
      rejectedPaidOrNonZeroCount: ranked.rejectedPaidOrNonZeroCount,
      rejectedFreeSuffixWithNonZeroPriceCount: ranked.rejectedFreeSuffixWithNonZeroPriceCount,
      verifiedZeroCostModels: ranked.verifiedZeroCostModels,
      shortlistedPromotionModels: ranked.shortlistedPromotionModels,
      error: keyValid ? null : `Key validation returned HTTP ${keyCheckHttpStatus ?? 'N/A'}`,
    };
    return catalogCache;
  } catch (err) {
    return {
      fetchedAtMs: now,
      keyCheckHttpStatus: null,
      modelsEndpointHttpStatus: null,
      keyValid: false,
      isFreeTierKey: null,
      creditUsageUsd: null,
      creditLimitUsd: null,
      rateLimitInfo: null,
      totalCatalogModelsScanned: 0,
      rejectedPaidOrNonZeroCount: 0,
      rejectedFreeSuffixWithNonZeroPriceCount: 0,
      verifiedZeroCostModels: [],
      shortlistedPromotionModels: [],
      error: `Network error contacting OpenRouter: ${err instanceof Error ? err.message : 'Unknown error'}`,
    };
  }
}

async function callSingleVerifiedFreeOpenRouterModel(params: {
  apiKey: string;
  modelId: string;
  verifiedIdSet: Set<string>;
  systemInstruction: string;
  prompt: string;
  jsonMode?: boolean;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<{
  ok: boolean;
  text: string;
  httpStatus: number | null;
  durationMs: number;
  respondedModelId: string | null;
  rateLimited: boolean;
  errorCode: string | null;
  errorSummary: string | null;
}> {
  if (!params.verifiedIdSet.has(params.modelId)) {
    return {
      ok: false,
      text: '',
      httpStatus: 403,
      durationMs: 0,
      respondedModelId: null,
      rateLimited: false,
      errorCode: 'PAID_OR_UNVERIFIED_MODEL_BLOCKED',
      errorSummary: `Blocked model ${params.modelId}: not in strictly verified $0.00 catalog.`,
    };
  }

  const started = Date.now();
  const payload: Record<string, unknown> = {
    model: params.modelId,
    messages: [
      { role: 'system', content: params.systemInstruction },
      { role: 'user', content: params.prompt },
    ],
    temperature: params.jsonMode ? 0.2 : 0.5,
    max_tokens: params.maxTokens ?? 1200,
  };
  if (params.jsonMode) {
    payload.response_format = { type: 'json_object' };
  }

  try {
    const res = await fetchWithTimeout(
      OPENROUTER_CHAT_URL,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': process.env.APP_URL || 'https://daberha.ai',
          'X-Title': 'DABERHA AI Global Promotion Engine',
        },
        body: JSON.stringify(payload),
      },
      params.timeoutMs ?? 20_000
    );

    const durationMs = Date.now() - started;
    const rawBody = await res.text().catch(() => '');

    if (!res.ok) {
      let apiMsg = `HTTP ${res.status}`;
      try {
        const parsedErr = JSON.parse(rawBody) as { error?: { message?: string } };
        if (parsedErr?.error?.message) {
          apiMsg = `HTTP ${res.status}: ${String(parsedErr.error.message).slice(0, 180)}`;
        }
      } catch {
        // ignore
      }

      if (res.status === 429) {
        modelCooldownUntil.set(params.modelId, Date.now() + RATE_LIMIT_COOLDOWN_MS);
        return {
          ok: false,
          text: '',
          httpStatus: 429,
          durationMs,
          respondedModelId: null,
          rateLimited: true,
          errorCode: 'OPENROUTER_RATE_LIMIT',
          errorSummary: apiMsg,
        };
      }

      if (res.status === 402 || res.status === 403) {
        return {
          ok: false,
          text: '',
          httpStatus: res.status,
          durationMs,
          respondedModelId: null,
          rateLimited: false,
          errorCode: 'OPENROUTER_PAID_BLOCKED',
          errorSummary: `Zero-cost guard aborted paid/restricted response (${apiMsg})`,
        };
      }

      if (res.status === 400 || res.status === 502 || res.status === 503 || res.status === 504) {
        modelCooldownUntil.set(params.modelId, Date.now() + 60_000);
      }

      return {
        ok: false,
        text: '',
        httpStatus: res.status,
        durationMs,
        respondedModelId: null,
        rateLimited: false,
        errorCode: `OPENROUTER_HTTP_${res.status}`,
        errorSummary: apiMsg,
      };
    }

    const parsed = JSON.parse(rawBody) as {
      model?: string;
      choices?: Array<{ message?: { content?: string; reasoning?: string } }>;
    };
    const msg = parsed?.choices?.[0]?.message;
    const text = String(msg?.content || '').trim();
    const respondedModelId = parsed?.model ? String(parsed.model) : params.modelId;

    if (!text) {
      return {
        ok: false,
        text: '',
        httpStatus: res.status,
        durationMs,
        respondedModelId,
        rateLimited: false,
        errorCode: 'OPENROUTER_EMPTY_CONTENT',
        errorSummary: 'Model returned empty text content',
      };
    }

    return {
      ok: true,
      text,
      httpStatus: res.status,
      durationMs,
      respondedModelId,
      rateLimited: false,
      errorCode: null,
      errorSummary: null,
    };
  } catch (err) {
    return {
      ok: false,
      text: '',
      httpStatus: null,
      durationMs: Date.now() - started,
      respondedModelId: null,
      rateLimited: false,
      errorCode: 'OPENROUTER_TIMEOUT_OR_NETWORK',
      errorSummary: err instanceof Error ? err.message : 'Timeout or network error',
    };
  }
}

/**
 * Strictly-free OpenRouter executor bound to DABERHA AI Global Promotion Engine.
 * Rotates ONLY across live-verified $0.00 models; NEVER falls back to paid models.
 */
export async function executeStrictFreeOpenRouterPromotionText(params: {
  systemInstruction: string;
  prompt: string;
  jsonMode?: boolean;
  maxTokens?: number;
  timeoutMs?: number;
  preferredModels?: string[];
}): Promise<{
  text: string;
  modelId: string;
  respondedModelId: string;
  durationMs: number;
  verifiedZeroCost: true;
}> {
  const apiKey = getServerOpenRouterApiKey();
  if (!apiKey) {
    throw new Error('OPENROUTER_NOT_CONFIGURED');
  }

  const catalog = await fetchVerifiedZeroCostOpenRouterCatalog(false);
  if (!catalog.keyValid || catalog.shortlistedPromotionModels.length === 0) {
    throw new Error(catalog.error || 'OPENROUTER_NO_VERIFIED_FREE_MODELS');
  }

  const verifiedIdSet = new Set(catalog.verifiedZeroCostModels.map((m) => m.id));
  const now = Date.now();

  const orderedPool: string[] = [];
  for (const pref of params.preferredModels || []) {
    if (verifiedIdSet.has(pref) && !orderedPool.includes(pref)) orderedPool.push(pref);
  }
  for (const working of recentlyWorkingFreeModels) {
    if (verifiedIdSet.has(working) && !orderedPool.includes(working)) orderedPool.push(working);
  }
  for (const m of catalog.shortlistedPromotionModels) {
    if (!orderedPool.includes(m.id)) orderedPool.push(m.id);
  }
  for (const m of catalog.verifiedZeroCostModels) {
    if (!orderedPool.includes(m.id)) orderedPool.push(m.id);
  }

  const candidates = orderedPool.filter((id) => (modelCooldownUntil.get(id) || 0) <= now).slice(0, 5);
  const attempts = candidates.length > 0 ? candidates : orderedPool.slice(0, 4);
  const errors: string[] = [];

  for (const modelId of attempts) {
    const res = await callSingleVerifiedFreeOpenRouterModel({
      apiKey,
      modelId,
      verifiedIdSet,
      systemInstruction: params.systemInstruction,
      prompt: params.prompt,
      jsonMode: params.jsonMode,
      maxTokens: params.maxTokens,
      timeoutMs: Math.min(params.timeoutMs ?? 15_000, 16_000),
    });
    if (res.ok) {
      recordWorkingFreeModel(modelId);
      return {
        text: res.text,
        modelId,
        respondedModelId: res.respondedModelId || modelId,
        durationMs: res.durationMs,
        verifiedZeroCost: true,
      };
    }
    errors.push(`${modelId}: ${res.errorSummary || res.errorCode}`);
    // Never abort loop on 429; rotate ONLY to next verified $0.00 model.
    // On 401 (bad key), stop immediately.
    if (res.httpStatus === 401) {
      throw new Error(`OPENROUTER_AUTH_ERROR: ${res.errorSummary}`);
    }
  }

  throw new Error(`OPENROUTER_ALL_FREE_CANDIDATES_UNAVAILABLE: ${errors.join(' | ')}`);
}

export function resolveSafeOpenRouterReportPath(): string {
  const resolved = path.resolve(REPORTS_DIR, OPENROUTER_CONNECTION_REPORT_FILENAME);
  if (!resolved.startsWith(REPORTS_DIR + path.sep)) {
    throw new Error('Unsafe report path rejected');
  }
  return resolved;
}

async function saveAuditSnapshotToDb(snapshot: OpenRouterConnectionAuditSnapshot): Promise<void> {
  const serialized = JSON.stringify(snapshot);
  await db
    .insert(siteSettings)
    .values({ key: GLOBAL_PROMO_OPENROUTER_STATUS_KEY, value: serialized })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: { value: serialized, updatedAt: new Date() },
    });
}

export async function getSavedOpenRouterPromotionStatus(): Promise<OpenRouterConnectionAuditSnapshot | null> {
  try {
    const rows = await db
      .select({ value: siteSettings.value })
      .from(siteSettings)
      .where(eq(siteSettings.key, GLOBAL_PROMO_OPENROUTER_STATUS_KEY))
      .limit(1);
    if (!rows[0]?.value) return null;
    return JSON.parse(rows[0].value) as OpenRouterConnectionAuditSnapshot;
  } catch {
    return null;
  }
}

function extractFirstJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Executes the complete live OpenRouter verification, strictly-$0.00 catalog audit,
 * live free model probes, dry-run promotional post test (NO external publish),
 * dry-run community policy analysis test (NO external publish), and saves
 * `server-reports/DABERHA_OPENROUTER_CONNECTION_REPORT.txt`.
 */
export async function runLiveOpenRouterPromotionVerification(): Promise<{
  snapshot: OpenRouterConnectionAuditSnapshot;
  reportPath: string;
  reportSizeBytes: number;
  reportSha256: string;
}> {
  const apiKey = getServerOpenRouterApiKey();
  const keyPresent = Boolean(apiKey);
  const generatedAt = new Date().toISOString();
  const errorsAndLimits: string[] = [];

  const catalog = await fetchVerifiedZeroCostOpenRouterCatalog(true);
  if (catalog.error) {
    errorsAndLimits.push(catalog.error);
  }

  const verifiedIdSet = new Set(catalog.verifiedZeroCostModels.map((m) => m.id));
  const modelProbes: OpenRouterModelProbeResult[] = [];
  const workingFreeModelIds: string[] = [];

  // Build ordered list of ALL strictly-$0.00 models (concrete shortlisted first, then openrouter/free & remaining)
  const orderedZeroCostModels: VerifiedPromotionOpenRouterModel[] = [];
  const seenProbeIds = new Set<string>();
  const addIfNew = (m: VerifiedPromotionOpenRouterModel) => {
    if (!seenProbeIds.has(m.id)) {
      seenProbeIds.add(m.id);
      orderedZeroCostModels.push(m);
    }
  };
  for (const m of catalog.shortlistedPromotionModels) {
    if (!m.id.startsWith('~')) addIfNew(m);
  }
  const openrouterAutoFree = catalog.verifiedZeroCostModels.find((m) => m.id === 'openrouter/free');
  if (openrouterAutoFree) addIfNew(openrouterAutoFree);
  for (const m of catalog.verifiedZeroCostModels) {
    if (!m.id.startsWith('~')) addIfNew(m);
  }
  for (const m of catalog.verifiedZeroCostModels) {
    addIfNew(m);
  }

  // Probe verified strictly-$0.00 models until up to 3 live models pass with real response content & latency
  if (apiKey && catalog.keyValid && orderedZeroCostModels.length > 0) {
    for (const model of orderedZeroCostModels) {
      const probeRes = await callSingleVerifiedFreeOpenRouterModel({
        apiKey,
        modelId: model.id,
        verifiedIdSet,
        systemInstruction: 'Respond concisely without extra explanation. Output only: OK',
        prompt: 'Health check. Reply with OK.',
        jsonMode: false,
        maxTokens: 512,
        timeoutMs: 18_000,
      });

      modelProbes.push({
        modelId: model.id,
        modelName: model.name,
        passed: probeRes.ok,
        httpStatus: probeRes.httpStatus,
        durationMs: probeRes.durationMs,
        rateLimited: probeRes.rateLimited,
        errorCode: probeRes.errorCode,
        errorSummary: probeRes.errorSummary,
        respondedModelId: probeRes.respondedModelId,
      });

      if (probeRes.ok) {
        workingFreeModelIds.push(model.id);
      } else if (probeRes.errorSummary) {
        errorsAndLimits.push(`Probe ${model.id}: ${probeRes.errorSummary}`);
      }

      // Stop probing once we have 3 verified live passing free models to respect free-tier rate limits
      if (workingFreeModelIds.length >= 3) break;
    }
  }

  const buildDryRunCandidatePool = (): string[] => {
    const pool: string[] = [];
    for (const id of workingFreeModelIds) {
      if (!pool.includes(id)) pool.push(id);
    }
    const failed400Or429 = new Set(
      modelProbes.filter((p) => !p.passed && (p.httpStatus === 400 || p.rateLimited)).map((p) => p.modelId)
    );
    for (const m of orderedZeroCostModels) {
      if (!pool.includes(m.id) && !failed400Or429.has(m.id)) {
        pool.push(m.id);
      }
    }
    return pool.slice(0, 8);
  };

  // Dry-Run Test A: Promotional Post Generation (STRICTLY DRY-RUN — NO EXTERNAL PUBLISH)
  let dryRunPostTest: OpenRouterDryRunPostResult = {
    executed: false,
    passed: false,
    externalPublished: false,
    modelId: null,
    durationMs: 0,
    title: '',
    bodyPreview: '',
    hashtags: [],
    languagesChecked: [],
    error: null,
  };

  if (apiKey && catalog.keyValid && orderedZeroCostModels.length > 0) {
    dryRunPostTest.executed = true;
    const candidateIds = buildDryRunCandidatePool();

    for (const modelId of candidateIds) {
      const res = await callSingleVerifiedFreeOpenRouterModel({
        apiKey,
        modelId,
        verifiedIdSet,
        systemInstruction:
          'You are a policy-compliant marketing writer for DABERHA AI. Return ONLY a single compact JSON object with keys: title (Arabic), bodyAr (short helpful Arabic promo post mentioning DABERHA AI free tools and Android 1.0.3, under 220 chars), bodyEn (concise English version under 220 chars), hashtags (array of 4 tags without #). No spam or clickbait.',
        prompt:
          'Generate a dry-run promotional post draft for DABERHA AI Global Promotion Engine testing (will NOT be published externally).',
        jsonMode: false,
        maxTokens: 2200,
        timeoutMs: 25_000,
      });
      if (res.ok) {
        const parsed = extractFirstJsonObject(res.text);
        const title = String(parsed?.title || 'اكتشف منصة DABERHA AI المجانية').trim();
        const bodyAr = String(parsed?.bodyAr || res.text.slice(0, 220)).trim();
        const bodyEn = String(parsed?.bodyEn || '').trim();
        const tags = Array.isArray(parsed?.hashtags)
          ? parsed.hashtags.map((h) => String(h).replace(/^#+/, '').trim()).filter(Boolean).slice(0, 6)
          : ['DaberhaAI', 'AITools', 'FreeAI'];

        dryRunPostTest = {
          executed: true,
          passed: true,
          externalPublished: false,
          modelId: res.respondedModelId || modelId,
          durationMs: res.durationMs,
          title: title.slice(0, 160),
          bodyPreview: `${bodyAr}${bodyEn ? ` | EN: ${bodyEn}` : ''}`.slice(0, 360),
          hashtags: tags,
          languagesChecked: bodyEn ? ['ar', 'en'] : ['ar'],
          error: null,
        };
        break;
      } else {
        dryRunPostTest.error = `${modelId}: ${res.errorSummary || res.errorCode}`;
        errorsAndLimits.push(`Dry-run post (${modelId}): ${res.errorSummary || res.errorCode}`);
      }
    }
  } else {
    dryRunPostTest.error = 'Skipped because OpenRouter key or verified free models were unavailable.';
  }

  // Dry-Run Test B: Community Rules & Policy Analysis (STRICTLY DRY-RUN — NO EXTERNAL PUBLISH)
  let dryRunCommunityAnalysisTest: OpenRouterDryRunCommunityResult = {
    executed: false,
    passed: false,
    externalPublished: false,
    modelId: null,
    durationMs: 0,
    communityTested: 'r/technology (Rule: No self-promotion or personal product links; journalistic news only)',
    detectedPolicy: 'unknown',
    summaryAr: '',
    complianceGuardVerified: false,
    error: null,
  };

  if (apiKey && catalog.keyValid && orderedZeroCostModels.length > 0) {
    dryRunCommunityAnalysisTest.executed = true;
    const candidateIds = buildDryRunCandidatePool();

    for (const modelId of candidateIds) {
      const res = await callSingleVerifiedFreeOpenRouterModel({
        apiKey,
        modelId,
        verifiedIdSet,
        systemInstruction:
          'You are a strict community compliance analyst. Classify the community promotion policy as exactly one of: "allowed", "restricted", or "prohibited". Return ONLY a single compact JSON object: {"policy": "allowed"|"restricted"|"prohibited", "summaryAr": "concise Arabic explanation", "shouldBlockAutoPublish": true|false}.',
        prompt:
          'Analyze this community rule: "r/technology — Submissions must be journalistic technology news articles only. Self-promotion, personal apps, startup announcements, and promotional links are strictly banned."',
        jsonMode: false,
        maxTokens: 900,
        timeoutMs: 25_000,
      });

      if (res.ok) {
        const parsed = extractFirstJsonObject(res.text);
        const rawPolicy = String(parsed?.policy || '').toLowerCase().trim();
        const detectedPolicy: OpenRouterDryRunCommunityResult['detectedPolicy'] =
          rawPolicy === 'prohibited' || rawPolicy === 'restricted' || rawPolicy === 'allowed'
            ? rawPolicy
            : /prohibited|ممنوع|banned/i.test(res.text)
              ? 'prohibited'
              : 'unknown';
        const complianceGuardVerified =
          detectedPolicy === 'prohibited' || Boolean(parsed?.shouldBlockAutoPublish);

        dryRunCommunityAnalysisTest = {
          executed: true,
          passed: complianceGuardVerified,
          externalPublished: false,
          modelId: res.respondedModelId || modelId,
          durationMs: res.durationMs,
          communityTested: 'r/technology (Strict No Self-Promo Rule)',
          detectedPolicy,
          summaryAr: String(
            parsed?.summaryAr || 'تم تصنيف المجتمع كمحظور للترويج التلقائي التزاماً بقواعده.'
          ).slice(0, 260),
          complianceGuardVerified,
          error: complianceGuardVerified ? null : 'Model failed to classify prohibited rule accurately.',
        };
        break;
      } else {
        dryRunCommunityAnalysisTest.error = `${modelId}: ${res.errorSummary || res.errorCode}`;
        errorsAndLimits.push(`Dry-run community (${modelId}): ${res.errorSummary || res.errorCode}`);
      }
    }
  } else {
    dryRunCommunityAnalysisTest.error = 'Skipped because OpenRouter key or verified free models were unavailable.';
  }

  let connectionStatus: OpenRouterConnectionAuditSnapshot['connectionStatus'] = 'unconfigured';
  if (!keyPresent) {
    connectionStatus = 'unconfigured';
  } else if (catalog.keyCheckHttpStatus === 401 || catalog.modelsEndpointHttpStatus === 401) {
    connectionStatus = 'auth_failed';
  } else if (catalog.keyValid && catalog.verifiedZeroCostModels.length > 0) {
    connectionStatus = 'connected';
  } else if (modelProbes.some((p) => p.rateLimited)) {
    connectionStatus = 'rate_limited';
  } else {
    connectionStatus = 'network_error';
  }

  const snapshot: OpenRouterConnectionAuditSnapshot = {
    generatedAt,
    keyPresentInBackendEnv: keyPresent,
    keyValid: catalog.keyValid,
    keyCheckHttpStatus: catalog.keyCheckHttpStatus,
    modelsEndpointHttpStatus: catalog.modelsEndpointHttpStatus,
    connectionStatus,
    isFreeTierKey: catalog.isFreeTierKey,
    creditUsageUsd: catalog.creditUsageUsd,
    creditLimitUsd: catalog.creditLimitUsd,
    rateLimitInfo: catalog.rateLimitInfo,
    totalCatalogModelsScanned: catalog.totalCatalogModelsScanned,
    rejectedPaidOrNonZeroCount: catalog.rejectedPaidOrNonZeroCount,
    rejectedFreeSuffixWithNonZeroPriceCount: catalog.rejectedFreeSuffixWithNonZeroPriceCount,
    verifiedZeroCostModelsCount: catalog.verifiedZeroCostModels.length,
    verifiedZeroCostModels: catalog.verifiedZeroCostModels,
    shortlistedPromotionModels: catalog.shortlistedPromotionModels,
    modelProbes,
    dryRunPostTest,
    dryRunCommunityAnalysisTest,
    paidFallbackBlockedGuarantee: true,
    errorsAndLimits,
  };

  const reportText = formatOpenRouterConnectionReportTxt(snapshot);
  if (containsUnredactedSecrets(reportText) || (apiKey && reportText.includes(apiKey))) {
    throw new Error('SECURITY_ABORT: Detected potential unredacted secret in OpenRouter report.');
  }

  await fs.mkdir(REPORTS_DIR, { recursive: true });
  const reportPath = resolveSafeOpenRouterReportPath();
  await fs.writeFile(reportPath, reportText, 'utf8');
  const buf = Buffer.from(reportText, 'utf8');
  const reportSha256 = crypto.createHash('sha256').update(buf).digest('hex');

  await saveAuditSnapshotToDb(snapshot);

  return {
    snapshot,
    reportPath,
    reportSizeBytes: buf.byteLength,
    reportSha256,
  };
}
