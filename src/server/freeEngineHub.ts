/**
 * DABERHA AI – FREE AI MULTI-ENGINE HUB 2027
 *
 * Orchestrates:
 * - Dynamic live model discovery for Gemini (GEMINI_API_KE), Groq (GROQ_API_KEY),
 *   OpenRouter (OPENROUTER_API_KEY), GPT-OSS (via Groq & OpenRouter), and strictly-gated Claude.
 * - DABERHA FREE MODEL VERIFICATION ENGINE (strict 8-step $0.00 gate on every call).
 * - DABERHA INTELLIGENT ROUTER (8-category task classification + mode/speed/quality ranking).
 * - DABERHA UNIVERSAL AUTO FALLBACK ENGINE (differentiated 429/401/403/500/503/timeout failover).
 * - DABERHA SELF-HEALING ENGINE (attribution, safe remediation, honest verification, admin alerts).
 */

import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { siteSettings } from '../db/schema.ts';
import {
  classifyIntelligentTask,
  classifyProviderErrorForFallback,
  DABERHA_ENGINES,
  DABERHA_MODES,
  formatSpeedLabelAr,
  isClaudeModelId,
  isGptOssModelId,
  rankFreeModelCandidates,
  VERIFIED_FREE_GEMINI_MODEL_IDS,
  verifyFreeModelCandidate,
  type BackingProviderId,
  type DaberhaEngineId,
  type DaberhaModeId,
  type FreeModelCandidate,
  type IntelligentTaskCategory,
} from '../utils/freeMultiEngineLogic.ts';
import { recordAiDiagnostic } from './aiMonitor.ts';
import {
  appendGovernanceAuditLog,
  checkProviderGovernanceAllowance,
} from './aiGovernanceService.ts';
import { getApiKeySource, isGeminiConfigured } from './gemini.ts';
import {
  generateGroqText,
  getAllObservedProviderLimits,
  getGroqQuotaSnapshot,
  getLiveGroqModels,
  GroqServiceError,
  isGroqConfigured,
  openGroqChatStream,
} from './groq.ts';
import {
  generateOpenRouterText,
  getLiveOpenRouterFreeCatalog,
  invalidateOpenRouterCatalogCache,
  isOpenRouterConfigured,
  openOpenRouterChatStream,
  OpenRouterServiceError,
} from './openrouter.ts';
import {
  generateNvidiaUltraText,
  getNvidiaUltraStatus,
  invalidateNvidiaStatusCache,
  isNvidiaConfigured,
  NvidiaUltraServiceError,
  openNvidiaUltraStream,
  type NvidiaUltraStatusSnapshot,
} from './nvidia.ts';

// =========================================================================
// RUNTIME TELEMETRY, COOLDOWNS, ALERTS & SELF-HEALING LOG
// =========================================================================

export interface EngineTelemetryStats {
  requests: number;
  successes: number;
  errors: number;
  failoversTriggered: number;
  totalLatencyMs: number;
  avgLatencyMs: number | null;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
  lastSuccessAt: string | null;
}

export interface SelfHealingLogEntry {
  id: number;
  timestamp: string;
  engine: DaberhaEngineId | BackingProviderId;
  model: string;
  source: 'site' | 'provider' | 'network' | 'config';
  errorCategory: string;
  httpStatus: number | null;
  errorMessage: string;
  remediationActionAr: string;
  verifiedRecovered: boolean;
  switchedToModel: string | null;
}

export interface AdminQuotaAlert {
  id: number;
  timestamp: string;
  severity: 'warning' | 'critical';
  engine: string;
  model: string;
  titleAr: string;
  detailAr: string;
}

const DEFAULT_PRIORITY_ORDER: DaberhaEngineId[] = [
  'groq',
  'gpt',
  'gemini',
  'openrouter',
  'daberha-ultra',
  'claude',
];
const modelCooldownUntil = new Map<string, number>();
const providerDisabledTemporarilyUntil = new Map<BackingProviderId, number>();

const engineStats = new Map<DaberhaEngineId, EngineTelemetryStats>();
const modelLatencyMap = new Map<string, { count: number; totalMs: number }>();
const selfHealingLog: SelfHealingLogEntry[] = [];
const adminAlerts: AdminQuotaAlert[] = [];
let nextLogId = 1;
let nextAlertId = 1;

function getOrInitEngineStat(engine: DaberhaEngineId): EngineTelemetryStats {
  let stat = engineStats.get(engine);
  if (!stat) {
    stat = {
      requests: 0,
      successes: 0,
      errors: 0,
      failoversTriggered: 0,
      totalLatencyMs: 0,
      avgLatencyMs: null,
      lastErrorAt: null,
      lastErrorMessage: null,
      lastSuccessAt: null,
    };
    engineStats.set(engine, stat);
  }
  return stat;
}

function recordEngineOutcome(params: {
  engines: DaberhaEngineId[];
  modelId: string;
  durationMs: number;
  success: boolean;
  errorMessage?: string;
  triggeredFailover?: boolean;
}) {
  const nowIso = new Date().toISOString();
  for (const eng of params.engines) {
    const stat = getOrInitEngineStat(eng);
    stat.requests += 1;
    if (params.success) {
      stat.successes += 1;
      stat.totalLatencyMs += params.durationMs;
      stat.avgLatencyMs = Math.round(stat.totalLatencyMs / stat.successes);
      stat.lastSuccessAt = nowIso;
    } else {
      stat.errors += 1;
      stat.lastErrorAt = nowIso;
      stat.lastErrorMessage = params.errorMessage || 'خطأ غير محدد';
    }
    if (params.triggeredFailover) {
      stat.failoversTriggered += 1;
    }
  }
  if (params.success && params.durationMs > 0) {
    const cur = modelLatencyMap.get(params.modelId) || { count: 0, totalMs: 0 };
    cur.count += 1;
    cur.totalMs += params.durationMs;
    modelLatencyMap.set(params.modelId, cur);
  }
}

export function getObservedAvgLatencyForModel(modelId: string): number | null {
  const rec = modelLatencyMap.get(modelId);
  if (!rec || rec.count === 0) return null;
  return Math.round(rec.totalMs / rec.count);
}

function pushSelfHealingEntry(entry: Omit<SelfHealingLogEntry, 'id' | 'timestamp'>): SelfHealingLogEntry {
  const full: SelfHealingLogEntry = {
    id: nextLogId++,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  selfHealingLog.unshift(full);
  if (selfHealingLog.length > 80) selfHealingLog.length = 80;
  return full;
}

function pushAdminAlert(alert: Omit<AdminQuotaAlert, 'id' | 'timestamp'>): void {
  // Deduplicate identical alerts within 2 minutes
  const recent = adminAlerts.find(
    (a) =>
      a.engine === alert.engine &&
      a.model === alert.model &&
      a.titleAr === alert.titleAr &&
      Date.now() - Date.parse(a.timestamp) < 120_000
  );
  if (recent) return;
  adminAlerts.unshift({
    id: nextAlertId++,
    timestamp: new Date().toISOString(),
    ...alert,
  });
  if (adminAlerts.length > 40) adminAlerts.length = 40;
}

// =========================================================================
// PERSISTENT ADMIN ENGINE SETTINGS (site_settings table)
// =========================================================================

interface PersistedEngineConfig {
  disabledEngines: DaberhaEngineId[];
  priorityOrder: DaberhaEngineId[];
  fetchedAt: number;
}

let engineConfigCache: PersistedEngineConfig | null = null;

export async function getAdminEngineConfig(forceRefresh = false): Promise<PersistedEngineConfig> {
  const now = Date.now();
  if (!forceRefresh && engineConfigCache && now - engineConfigCache.fetchedAt < 20_000) {
    return engineConfigCache;
  }

  let disabledEngines: DaberhaEngineId[] = [];
  let priorityOrder: DaberhaEngineId[] = [...DEFAULT_PRIORITY_ORDER];

  try {
    const rows = await db
      .select()
      .from(siteSettings)
      .where(inArray(siteSettings.key, ['multi_engine_disabled', 'multi_engine_priority']));
    for (const row of rows) {
      if (row.key === 'multi_engine_disabled') {
        const parsed = JSON.parse(row.value);
        if (Array.isArray(parsed)) {
          disabledEngines = parsed.filter((x): x is DaberhaEngineId => typeof x === 'string');
        }
      }
      if (row.key === 'multi_engine_priority') {
        const parsed = JSON.parse(row.value);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const valid = parsed.filter((x): x is DaberhaEngineId =>
            DEFAULT_PRIORITY_ORDER.includes(x as DaberhaEngineId)
          );
          const missing = DEFAULT_PRIORITY_ORDER.filter((x) => !valid.includes(x));
          priorityOrder = [...valid, ...missing];
        }
      }
    }
  } catch {
    // Graceful fallback to defaults if DB temporarily unavailable
  }

  engineConfigCache = { disabledEngines, priorityOrder, fetchedAt: now };
  return engineConfigCache;
}

export async function saveAdminEngineConfig(update: {
  disabledEngines?: DaberhaEngineId[];
  priorityOrder?: DaberhaEngineId[];
}): Promise<PersistedEngineConfig> {
  const current = await getAdminEngineConfig(true);
  const nextDisabled = update.disabledEngines ?? current.disabledEngines;
  const nextPriority = update.priorityOrder ?? current.priorityOrder;

  const upsertSetting = async (key: string, value: string) => {
    await db
      .insert(siteSettings)
      .values({ key, value, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: { value, updatedAt: new Date() },
      });
  };

  await Promise.all([
    upsertSetting('multi_engine_disabled', JSON.stringify(nextDisabled)),
    upsertSetting('multi_engine_priority', JSON.stringify(nextPriority)),
  ]);

  engineConfigCache = {
    disabledEngines: nextDisabled,
    priorityOrder: nextPriority,
    fetchedAt: Date.now(),
  };
  cachedDiscoverySnapshot = null;
  return engineConfigCache;
}

// =========================================================================
// LIVE FREE GEMINI DISCOVERY (STRICTLY PRESERVING process.env.GEMINI_API_KE)
// =========================================================================

const GEMINI_FREE_PROBE_CANDIDATES = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Flash (Free Tier)', quality: 90, speed: 88, coding: true, deep: true, vision: true },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite (Free Tier)', quality: 80, speed: 95, coding: true, deep: false, vision: true },
] as const;

let geminiFreeCatalogCache: {
  verifiedIds: string[];
  blockedPaidIds: string[];
  fetchedAtMs: number;
  connected: boolean;
  error: string | null;
} | null = null;

function getGeminiApiKeyLiteral(): string | undefined {
  // Strictly preserve GEMINI_API_KE literally as required
  const custom = process.env.GEMINI_API_KE?.trim();
  if (custom && custom !== 'MY_GEMINI_API_KEY') return custom;
  const fallback = process.env.GEMINI_API_KEY?.trim();
  if (fallback && fallback !== 'MY_GEMINI_API_KEY') return fallback;
  return undefined;
}

async function discoverLiveFreeGeminiModels(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && geminiFreeCatalogCache && now - geminiFreeCatalogCache.fetchedAtMs < 10 * 60_000) {
    return geminiFreeCatalogCache;
  }

  const key = getGeminiApiKeyLiteral();
  if (!key) {
    geminiFreeCatalogCache = {
      verifiedIds: [],
      blockedPaidIds: ['gemini-4-neon', 'gemini-4-carbon'],
      fetchedAtMs: now,
      connected: false,
      error: 'مفتاح GEMINI_API_KE غير مضاف في إعدادات البيئة.',
    };
    return geminiFreeCatalogCache;
  }

  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const probes = await Promise.all(
    GEMINI_FREE_PROBE_CANDIDATES.map(async (item) => {
      if (!VERIFIED_FREE_GEMINI_MODEL_IDS.has(item.id)) {
        return { id: item.id, ok: false };
      }
      try {
        await Promise.race([
          ai.models.get({ model: item.id }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 5_000)),
        ]);
        return { id: item.id, ok: true };
      } catch {
        return { id: item.id, ok: false };
      }
    })
  );

  const verifiedIds = probes.filter((p) => p.ok).map((p) => p.id);
  geminiFreeCatalogCache = {
    verifiedIds,
    blockedPaidIds: ['gemini-4-neon', 'gemini-4-carbon', 'gemini-3-pro', 'gemini-2.5-pro'],
    fetchedAtMs: now,
    connected: verifiedIds.length > 0,
    error: verifiedIds.length > 0 ? null : 'لم يتم العثور على نماذج Gemini مجانية نشطة في هذا الحساب.',
  };
  return geminiFreeCatalogCache;
}

// =========================================================================
// UNIFIED VERIFIED CANDIDATE BUILDER (ALL 6 ENGINES)
// =========================================================================

interface DiscoverySnapshot {
  candidates: FreeModelCandidate[];
  config: PersistedEngineConfig;
  lastRefreshedAt: string;
  groqLive: Awaited<ReturnType<typeof getLiveGroqModels>>;
  geminiLive: Awaited<ReturnType<typeof discoverLiveFreeGeminiModels>>;
  openRouterLive: Awaited<ReturnType<typeof getLiveOpenRouterFreeCatalog>>;
  nvidiaLive: NvidiaUltraStatusSnapshot;
  claudeStatus: { available: boolean; reasonAr: string; models: FreeModelCandidate[] };
}

const DISCOVERY_FRESH_TTL_MS = 45_000;
const DISCOVERY_STALE_TTL_MS = 10 * 60_000;
let cachedDiscoverySnapshot: { fetchedAtMs: number; data: DiscoverySnapshot } | null = null;
let inFlightDiscoveryPromise: Promise<DiscoverySnapshot> | null = null;

function withFreshRuntimeSignals(snapshot: DiscoverySnapshot): DiscoverySnapshot {
  const now = Date.now();
  return {
    ...snapshot,
    candidates: snapshot.candidates.map((c) => ({
      ...c,
      providerEnabled:
        c.provider === 'nvidia'
          ? c.providerEnabled && now >= (providerDisabledTemporarilyUntil.get('nvidia') ?? 0)
          : now >= (providerDisabledTemporarilyUntil.get(c.provider) ?? 0),
      onCooldown: now < (modelCooldownUntil.get(`${c.provider}:${c.id}`) ?? 0),
      observedAvgLatencyMs: getObservedAvgLatencyForModel(c.id) ?? c.observedAvgLatencyMs,
    })),
  };
}

export async function discoverAllVerifiedFreeCandidates(
  forceRefresh = false
): Promise<DiscoverySnapshot> {
  const now = Date.now();
  if (!forceRefresh && cachedDiscoverySnapshot) {
    const ageMs = now - cachedDiscoverySnapshot.fetchedAtMs;
    if (ageMs < DISCOVERY_FRESH_TTL_MS) {
      return withFreshRuntimeSignals(cachedDiscoverySnapshot.data);
    }
    if (ageMs < DISCOVERY_STALE_TTL_MS) {
      // Serve immediately for near-zero TTFT and refresh catalogs in background
      if (!inFlightDiscoveryPromise) {
        inFlightDiscoveryPromise = runDiscoverAllVerifiedFreeCandidates(false).finally(() => {
          inFlightDiscoveryPromise = null;
        });
      }
      return withFreshRuntimeSignals(cachedDiscoverySnapshot.data);
    }
  }

  if (!forceRefresh && inFlightDiscoveryPromise) {
    return inFlightDiscoveryPromise;
  }

  const runPromise = runDiscoverAllVerifiedFreeCandidates(forceRefresh).finally(() => {
    if (inFlightDiscoveryPromise === runPromise) {
      inFlightDiscoveryPromise = null;
    }
  });
  inFlightDiscoveryPromise = runPromise;
  return runPromise;
}

async function runDiscoverAllVerifiedFreeCandidates(forceRefresh = false): Promise<DiscoverySnapshot> {
  if (forceRefresh) {
    cachedDiscoverySnapshot = null;
    invalidateOpenRouterCatalogCache();
    invalidateNvidiaStatusCache();
    geminiFreeCatalogCache = null;
  }

  const [config, groqLive, geminiLive, openRouterLive, groqQuota, nvidiaLive] = await Promise.all([
    getAdminEngineConfig(forceRefresh),
    getLiveGroqModels(forceRefresh).catch(() => ({
      connected: false,
      models: [],
      defaultModel: null,
      error: 'تعذّر الاتصال بـ Groq.',
    })),
    discoverLiveFreeGeminiModels(forceRefresh).catch(() => ({
      verifiedIds: [] as string[],
      blockedPaidIds: [] as string[],
      fetchedAtMs: Date.now(),
      connected: false,
      error: 'تعذّر فحص نماذج Gemini المجانية.',
    })),
    getLiveOpenRouterFreeCatalog(forceRefresh).catch(() => ({
      configured: isOpenRouterConfigured(),
      connected: false,
      models: [],
      rejectedPaidCount: 0,
      fetchedAtMs: Date.now(),
      creditUsageUsd: null,
      creditLimitUsd: null,
      error: 'تعذّر جلب كتالوج OpenRouter.',
    })),
    getGroqQuotaSnapshot().catch(() => null),
    getNvidiaUltraStatus(forceRefresh).catch(
      (): NvidiaUltraStatusSnapshot => ({
        configured: isNvidiaConfigured(),
        connected: false,
        keyValid: false,
        modelAvailable: false,
        modelId: 'nvidia/nemotron-3-ultra-550b-a55b',
        baseUrl: 'https://integrate.api.nvidia.com/v1',
        quotaState: 'degraded',
        remainingRequests: null,
        remainingTokens: null,
        quotaExhaustedUntilIso: null,
        billingRequired: false,
        avgLatencyMs: null,
        lastTtftMs: null,
        lastDurationMs: null,
        statusLabelAr: 'غير متصل حالياً',
        quotaNoteAr: 'تعذّر فحص حالة NVIDIA API حالياً.',
        errorAr: 'تعذّر فحص حالة محرك DABERHA ULTRA حالياً.',
        checkedAtIso: new Date().toISOString(),
      })
    ),
  ]);

  const now = Date.now();
  const isEngineAdminDisabled = (eng: DaberhaEngineId) => config.disabledEngines.includes(eng);
  const candidates: FreeModelCandidate[] = [];

  // 1) Groq Live Models (and GPT-OSS models hosted free on Groq!)
  const groqKeyValid = isGroqConfigured() && groqLive.connected;
  const groqProviderDisabled = now < (providerDisabledTemporarilyUntil.get('groq') ?? 0);
  const groqQuotaOk = groqQuota ? groqQuota.canSend : true;

  for (const m of groqLive.models) {
    const idLower = m.id.toLowerCase();
    const isGpt = isGptOssModelId(m.id);
    const engineBuckets: DaberhaEngineId[] = [];
    if (!isEngineAdminDisabled('groq')) engineBuckets.push('groq');
    if (isGpt && !isEngineAdminDisabled('gpt')) engineBuckets.push('gpt');
    if (engineBuckets.length === 0) continue;

    const qualityScore = idLower.includes('120b')
      ? 94
      : idLower.includes('70b') || idLower.includes('maverick') || idLower.includes('qwen3')
        ? 89
        : idLower.includes('20b') || idLower.includes('scout')
          ? 83
          : idLower.includes('allam')
            ? 81
            : 76;

    const speedScore = idLower.includes('8b') || idLower.includes('20b')
      ? 97
      : idLower.includes('allam')
        ? 90
        : idLower.includes('qwen')
          ? 88
          : 82;

    candidates.push({
      id: m.id,
      provider: 'groq',
      engineBuckets,
      displayLabel: isGpt ? `DABERHA AI GPT (${m.id})` : `DABERHA AI Groq (${m.id})`,
      pricing: {
        inputPerTokenUsd: 0,
        outputPerTokenUsd: 0,
        requestFeeUsd: 0,
        toolFeeUsd: 0,
        imageFeeUsd: 0,
        requiresCreditPurchase: false,
        pricingVerified: true,
        verifiedAtMs: now,
      },
      hasValidApiKey: groqKeyValid,
      providerEnabled: !groqProviderDisabled,
      quotaAvailable: groqQuotaOk,
      onCooldown: now < (modelCooldownUntil.get(`groq:${m.id}`) ?? 0),
      supportsText: true,
      supportsVision: false,
      supportsJson: true,
      supportsCoding: idLower.includes('120b') || idLower.includes('qwen') || idLower.includes('70b') || idLower.includes('20b'),
      supportsDeepReasoning: idLower.includes('120b') || idLower.includes('qwen') || idLower.includes('kimi'),
      supportsStreaming: true,
      contextWindow: m.contextWindow || 131072,
      qualityScore,
      speedScore,
      observedAvgLatencyMs: getObservedAvgLatencyForModel(m.id),
    });
  }

  // 2) Gemini Free-Tier Eligible Live Models (via GEMINI_API_KE)
  const geminiKeyValid = isGeminiConfigured() && geminiLive.connected;
  const geminiProviderDisabled = now < (providerDisabledTemporarilyUntil.get('gemini') ?? 0);

  if (!isEngineAdminDisabled('gemini')) {
    for (const meta of GEMINI_FREE_PROBE_CANDIDATES) {
      if (!geminiLive.verifiedIds.includes(meta.id)) continue;
      candidates.push({
        id: meta.id,
        provider: 'gemini',
        engineBuckets: ['gemini'],
        displayLabel: `DABERHA AI Gemini (${meta.id})`,
        pricing: {
          inputPerTokenUsd: 0,
          outputPerTokenUsd: 0,
          requestFeeUsd: 0,
          toolFeeUsd: 0,
          imageFeeUsd: 0,
          requiresCreditPurchase: false,
          pricingVerified: true,
          verifiedAtMs: geminiLive.fetchedAtMs,
        },
        hasValidApiKey: geminiKeyValid,
        providerEnabled: !geminiProviderDisabled,
        quotaAvailable: true,
        onCooldown: now < (modelCooldownUntil.get(`gemini:${meta.id}`) ?? 0),
        supportsText: true,
        supportsVision: meta.vision,
        supportsJson: true,
        supportsCoding: meta.coding,
        supportsDeepReasoning: meta.deep,
        supportsStreaming: true,
        contextWindow: 1_000_000,
        qualityScore: meta.quality,
        speedScore: meta.speed,
        observedAvgLatencyMs: getObservedAvgLatencyForModel(meta.id),
      });
    }
  }

  // 3) OpenRouter Verified Strictly-$0 Catalog Models (+ GPT-OSS or verified $0 Claude if present)
  const orKeyValid = openRouterLive.configured && openRouterLive.connected;
  const orProviderDisabled = now < (providerDisabledTemporarilyUntil.get('openrouter') ?? 0);
  const claudeFreeModels: FreeModelCandidate[] = [];

  for (const m of openRouterLive.models.slice(0, 40)) {
    const engineBuckets: DaberhaEngineId[] = [];
    if (!isEngineAdminDisabled('openrouter')) engineBuckets.push('openrouter');
    if (m.isGptOss && !isEngineAdminDisabled('gpt')) engineBuckets.push('gpt');
    if (m.isClaude && !isEngineAdminDisabled('claude')) engineBuckets.push('claude');
    if (engineBuckets.length === 0) continue;

    const idLower = m.id.toLowerCase();
    const cand: FreeModelCandidate = {
      id: m.id,
      provider: 'openrouter',
      engineBuckets,
      displayLabel: m.isGptOss ? `DABERHA AI GPT (${m.id})` : `DABERHA AI OpenRouter (${m.id})`,
      pricing: {
        inputPerTokenUsd: m.inputPriceUsd,
        outputPerTokenUsd: m.outputPriceUsd,
        requestFeeUsd: m.extraFeeUsd,
        toolFeeUsd: 0,
        imageFeeUsd: 0,
        requiresCreditPurchase: false,
        pricingVerified: true,
        verifiedAtMs: m.verifiedAtMs,
      },
      hasValidApiKey: orKeyValid,
      providerEnabled: !orProviderDisabled,
      quotaAvailable: true,
      onCooldown: now < (modelCooldownUntil.get(`openrouter:${m.id}`) ?? 0),
      supportsText: true,
      supportsVision: m.supportsVision,
      supportsJson: true,
      supportsCoding: idLower.includes('coder') || idLower.includes('deepseek') || idLower.includes('qwen') || idLower.includes('gpt-oss'),
      supportsDeepReasoning: idLower.includes('r1') || idLower.includes('120b') || idLower.includes('thinking') || idLower.includes('deepseek'),
      supportsStreaming: true,
      contextWindow: m.contextLength,
      qualityScore: m.isFreeRouter ? 84 : idLower.includes('120b') || idLower.includes('70b') || idLower.includes('deepseek') ? 88 : 80,
      speedScore: m.isFreeRouter ? 82 : 76,
      observedAvgLatencyMs: getObservedAvgLatencyForModel(m.id),
    };
    candidates.push(cand);
    if (m.isClaude) claudeFreeModels.push(cand);
  }

  // 4) DABERHA ULTRA — NVIDIA Nemotron 3 Ultra 550B (scoped to Ultra mode or explicit manual selection, strict quota/billing gate)
  if (!isEngineAdminDisabled('daberha-ultra') && nvidiaLive.configured) {
    const nvidiaProviderDisabled = now < (providerDisabledTemporarilyUntil.get('nvidia') ?? 0);
    const nvidiaQuotaOk =
      nvidiaLive.connected &&
      nvidiaLive.modelAvailable &&
      !nvidiaLive.billingRequired &&
      nvidiaLive.quotaState === 'ready_limited_quota';

    candidates.push({
      id: nvidiaLive.modelId,
      provider: 'nvidia',
      engineBuckets: ['daberha-ultra'],
      displayLabel: 'DABERHA ULTRA (NVIDIA Nemotron 3 Ultra 550B)',
      pricing: {
        inputPerTokenUsd: 0,
        outputPerTokenUsd: 0,
        requestFeeUsd: 0,
        toolFeeUsd: 0,
        imageFeeUsd: 0,
        requiresCreditPurchase: nvidiaLive.billingRequired,
        pricingVerified: nvidiaLive.connected && !nvidiaLive.billingRequired,
        verifiedAtMs: Date.parse(nvidiaLive.checkedAtIso) || now,
      },
      hasValidApiKey: nvidiaLive.configured && nvidiaLive.keyValid,
      providerEnabled: !nvidiaProviderDisabled && nvidiaLive.modelAvailable,
      quotaAvailable: nvidiaQuotaOk,
      onCooldown: now < (modelCooldownUntil.get(`nvidia:${nvidiaLive.modelId}`) ?? 0),
      supportsText: true,
      supportsVision: false,
      supportsJson: true,
      supportsCoding: true,
      supportsDeepReasoning: true,
      supportsStreaming: true,
      contextWindow: 131072,
      qualityScore: 98,
      speedScore: 80,
      observedAvgLatencyMs: nvidiaLive.avgLatencyMs ?? getObservedAvgLatencyForModel(nvidiaLive.modelId),
    });
  }

  // 5) Strict Anthropic Claude Honesty Gate:
  // Never claim Claude is available unless an official zero-cost API or verified $0 provider entry exists.
  const claudeStatus =
    claudeFreeModels.length > 0 && !isEngineAdminDisabled('claude')
      ? {
          available: true,
          reasonAr: `تم العثور على ${claudeFreeModels.length} نموذج Claude مجاني مُتحقَّق بسعر 0$ عبر OpenRouter.`,
          models: claudeFreeModels,
        }
      : {
          available: false,
          reasonAr:
            'لا يتوفر حالياً API مجاني رسمي دائم من Anthropic Claude (واشتراك Claude.ai المجاني للويب ليس مفتاح API). لا يُفعّل هذا المحرك إلا عند توفر تكامل مجاني رسمي بتكلفة 0$.',
          models: [],
        };

  const snapshot: DiscoverySnapshot = {
    candidates,
    config,
    lastRefreshedAt: new Date().toISOString(),
    groqLive,
    geminiLive,
    openRouterLive,
    nvidiaLive,
    claudeStatus,
  };
  cachedDiscoverySnapshot = { fetchedAtMs: Date.now(), data: snapshot };
  return snapshot;
}

// =========================================================================
// SINGLE-MODEL EXECUTION HELPERS (GEMINI / GROQ / OPENROUTER)
// =========================================================================

async function runSingleGeminiFreeCall(params: {
  model: string;
  prompt: string;
  systemInstruction?: string;
  inlineData?: { data: string; mimeType: string };
  jsonMode?: boolean;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<{ text: string; model: string; durationMs: number }> {
  const key = getGeminiApiKeyLiteral();
  if (!key) {
    const err = new Error('مفتاح GEMINI_API_KE غير مضاف على الخادم.');
    (err as Error & { statusCode?: number; code?: string }).statusCode = 401;
    (err as Error & { code?: string }).code = 'GEMINI_KEY_MISSING';
    throw err;
  }

  const started = Date.now();
  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (params.signal) {
    if (params.signal.aborted) controller.abort();
    else params.signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), Math.max(6_000, params.timeoutMs));

  const contents = params.inlineData
    ? {
        parts: [
          { inlineData: { data: params.inlineData.data, mimeType: params.inlineData.mimeType } },
          { text: params.prompt },
        ],
      }
    : params.prompt;

  try {
    const response = await ai.models.generateContent({
      model: params.model,
      contents,
      config: {
        systemInstruction: params.systemInstruction,
        abortSignal: controller.signal,
        ...(params.jsonMode ? { responseMimeType: 'application/json' } : {}),
      },
    });
    const text = (response.text ?? '').trim();
    if (!text) {
      const err = new Error('لم يُرجع نموذج Gemini المجاني إجابة.');
      (err as Error & { statusCode?: number; code?: string }).statusCode = 502;
      (err as Error & { code?: string }).code = 'GEMINI_EMPTY';
      throw err;
    }
    return { text, model: params.model, durationMs: Date.now() - started };
  } catch (err: unknown) {
    if (params.signal?.aborted) {
      const abortErr = new Error('تم إيقاف الطلب بناءً على رغبتك.');
      (abortErr as Error & { statusCode?: number; code?: string }).statusCode = 499;
      (abortErr as Error & { code?: string }).code = 'CLIENT_ABORTED';
      throw abortErr;
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    const lower = rawMsg.toLowerCase();
    const wrapped = new Error(rawMsg) as Error & { statusCode?: number; code?: string };
    if (lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted')) {
      wrapped.statusCode = 429;
      wrapped.code = 'GEMINI_QUOTA_EXCEEDED';
    } else if (lower.includes('401') || lower.includes('api_key_invalid')) {
      wrapped.statusCode = 401;
      wrapped.code = 'GEMINI_AUTH_ERROR';
    } else if (lower.includes('403') || lower.includes('permission_denied')) {
      wrapped.statusCode = 403;
      wrapped.code = 'GEMINI_PERMISSION_DENIED';
    } else if (lower.includes('abort') || lower.includes('timeout')) {
      wrapped.statusCode = 504;
      wrapped.code = 'GEMINI_TIMEOUT';
    } else {
      wrapped.statusCode = 503;
      wrapped.code = 'GEMINI_UPSTREAM_ERROR';
    }
    throw wrapped;
  } finally {
    clearTimeout(timer);
    if (params.signal) params.signal.removeEventListener('abort', onAbort);
  }
}

async function* sseReaderToTextChunks(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal?: AbortSignal
): AsyncGenerator<{ text: string }> {
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  try {
    while (true) {
      if (signal?.aborted) break;
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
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

function extractHttpStatusAndCode(err: unknown): { statusCode: number; code: string; message: string } {
  if (err instanceof NvidiaUltraServiceError) {
    return { statusCode: err.statusCode, code: err.code, message: err.message };
  }
  if (err instanceof GroqServiceError) {
    return { statusCode: err.statusCode, code: err.code, message: err.message };
  }
  if (err instanceof OpenRouterServiceError) {
    return { statusCode: err.statusCode, code: err.code, message: err.message };
  }
  const e = err as { statusCode?: number; status?: number; code?: string; message?: string };
  return {
    statusCode: e?.statusCode || e?.status || 503,
    code: e?.code || 'PROVIDER_ERROR',
    message: e?.message || String(err),
  };
}

// =========================================================================
// PUBLIC MULTI-ENGINE TEXT EXECUTION (WITH AUTO FALLBACK & SELF-HEALING)
// =========================================================================

export interface FreeMultiEngineTextResult {
  text: string;
  modeUsed: DaberhaModeId;
  engineUsed: DaberhaEngineId;
  backingProvider: BackingProviderId;
  actualModelId: string;
  taskCategory: IntelligentTaskCategory;
  durationMs: number;
  fallbackUsed: boolean;
  failoverTrail: Array<{ provider: string; model: string; reason: string }>;
  verifiedZeroCost: true;
}

export async function executeFreeMultiEngineText(params: {
  prompt: string;
  systemInstruction?: string;
  mode?: DaberhaModeId;
  engine?: DaberhaEngineId;
  inlineData?: { data: string; mimeType: string };
  jsonMode?: boolean;
  toolSlug?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  excludeModels?: string[];
  allowFallbackAcrossEngines?: boolean;
}): Promise<FreeMultiEngineTextResult> {
  const mode: DaberhaModeId = params.mode || 'auto';
  const requestedEngine: DaberhaEngineId = params.engine || 'auto';
  const taskCategory = classifyIntelligentTask({
    prompt: params.prompt,
    hasAttachment: Boolean(params.inlineData),
    toolSlug: params.toolSlug,
  });

  const discovery = await discoverAllVerifiedFreeCandidates();
  const excludeSet = new Set(params.excludeModels || []);

  // Build ranked candidate queue strictly verified as $0.00
  const primaryPool = discovery.candidates.filter((c) => !excludeSet.has(c.id));
  const { ranked } = rankFreeModelCandidates({
    candidates: primaryPool,
    mode,
    engine: requestedEngine,
    taskCategory,
    providerPriorityOrder: discovery.config.priorityOrder,
    requiresVision: Boolean(params.inlineData),
    requiresJson: params.jsonMode,
  });

  // If user explicitly chose an unavailable engine (e.g., DABERHA ULTRA quota/key error, Claude, or unconfigured OpenRouter),
  // strictly return an honest error instead of silently pretending that engine ran or switching to paid models.
  if (requestedEngine !== 'auto' && ranked.length === 0) {
    if (requestedEngine === 'daberha-ultra') {
      const errMsg =
        discovery.nvidiaLive.errorAr ||
        'محرك DABERHA ULTRA (NVIDIA Nemotron 3 Ultra 550B) غير متاح حالياً. يرجى التحقق من مفتاح NVIDIA_API_KEY أو الحصة المتاحة.';
      const status =
        discovery.nvidiaLive.quotaState === 'billing_required'
          ? 402
          : discovery.nvidiaLive.quotaState === 'quota_exhausted'
            ? 429
            : discovery.nvidiaLive.quotaState === 'auth_error'
              ? 401
              : discovery.nvidiaLive.quotaState === 'model_unavailable'
                ? 404
                : 503;
      const errCode =
        discovery.nvidiaLive.quotaState === 'unconfigured'
          ? 'NVIDIA_NOT_CONFIGURED'
          : discovery.nvidiaLive.quotaState === 'billing_required'
            ? 'NVIDIA_BILLING_REQUIRED'
            : discovery.nvidiaLive.quotaState === 'quota_exhausted'
              ? 'NVIDIA_QUOTA_EXCEEDED'
              : discovery.nvidiaLive.quotaState === 'auth_error'
                ? 'NVIDIA_AUTH_INVALID'
                : discovery.nvidiaLive.quotaState === 'model_unavailable'
                  ? 'NVIDIA_MODEL_NOT_FOUND'
                  : 'NVIDIA_SERVER_ERROR';
      throw new NvidiaUltraServiceError(errMsg, status, errCode);
    }
    const engineLabel = DABERHA_ENGINES.find((e) => e.id === requestedEngine)?.name || 'DABERHA AI';
    const err = new Error(
      requestedEngine === 'claude'
        ? discovery.claudeStatus.reasonAr
        : `محرك ${engineLabel} غير متاح أو غير مهيأ بنماذج مجانية (0$) حالياً. يرجى اختيار محرك متاح أو DABERHA AI Auto.`
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 503;
    err.code = 'ENGINE_UNAVAILABLE_FREE';
    throw err;
  }

  // Also prepare cross-engine free fallback queue ONLY if the available primary engine fails at runtime (never paid, and never when user explicitly requested daberha-ultra!)
  let fallbackQueue: FreeModelCandidate[] = [];
  if (
    params.allowFallbackAcrossEngines !== false &&
    requestedEngine !== 'auto' &&
    requestedEngine !== 'daberha-ultra'
  ) {
    const cross = rankFreeModelCandidates({
      candidates: primaryPool.filter((c) => !ranked.some((r) => r.id === c.id && r.provider === c.provider)),
      mode,
      engine: 'auto',
      taskCategory,
      providerPriorityOrder: discovery.config.priorityOrder,
      requiresVision: Boolean(params.inlineData),
      requiresJson: params.jsonMode,
    });
    fallbackQueue = cross.ranked;
  }

  const queue = [...ranked, ...fallbackQueue];
  if (queue.length === 0) {
    const err = new Error(
      'لا توجد نماذج مجانية مُتحقَّق من تكلفتها (0$) متاحة حالياً. يرجى المحاولة لاحقاً.'
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 503;
    err.code = 'NO_VERIFIED_FREE_MODEL';
    throw err;
  }

  const startedTotal = Date.now();
  const failoverTrail: Array<{ provider: string; model: string; reason: string }> = [];
  let lastError: Error | null = null;
  const maxAttempts = Math.min(queue.length, 4);

  for (let i = 0; i < maxAttempts; i++) {
    const candidate = queue[i];
    // Re-verify right before call (strict 8-step zero-cost gate)
    const gate = verifyFreeModelCandidate(candidate, {
      requiresVision: Boolean(params.inlineData),
      requiresJson: params.jsonMode,
    });
    if (!gate.allowed) {
      failoverTrail.push({ provider: candidate.provider, model: candidate.id, reason: gate.reasons.join('; ') });
      continue;
    }

    // AI Governance Emergency Kill-Switch & Provider Approval Gate
    const govGate = await checkProviderGovernanceAllowance(candidate.provider);
    if (!govGate.allowed) {
      failoverTrail.push({
        provider: candidate.provider,
        model: candidate.id,
        reason: govGate.reasonAr || 'Provider halted by AI Governance',
      });
      continue;
    }

    const attemptTimeout = params.timeoutMs ?? (mode === 'flash' ? 18_000 : 32_000);
    let retriesLeft = 1;

    while (retriesLeft >= 0) {
      const attemptStart = Date.now();
      try {
        let res: { text: string; model: string; durationMs: number };

        if (candidate.provider === 'groq') {
          res = await generateGroqText({
            model: candidate.id,
            systemInstruction: params.systemInstruction,
            prompt: params.prompt,
            jsonMode: params.jsonMode,
            timeoutMs: attemptTimeout,
            signal: params.signal,
            reasoningEffort: mode === 'flash' ? 'low' : mode === 'ultra' ? 'medium' : 'low',
          });
        } else if (candidate.provider === 'gemini') {
          res = await runSingleGeminiFreeCall({
            model: candidate.id,
            prompt: params.prompt,
            systemInstruction: params.systemInstruction,
            inlineData: params.inlineData,
            jsonMode: params.jsonMode,
            timeoutMs: attemptTimeout,
            signal: params.signal,
          });
        } else if (candidate.provider === 'openrouter') {
          res = await generateOpenRouterText({
            model: candidate.id,
            systemInstruction: params.systemInstruction,
            prompt: params.prompt,
            jsonMode: params.jsonMode,
            timeoutMs: attemptTimeout,
            signal: params.signal,
          });
        } else if (candidate.provider === 'nvidia') {
          res = await generateNvidiaUltraText({
            systemInstruction: params.systemInstruction,
            prompt: params.prompt,
            timeoutMs: Math.max(attemptTimeout, 45_000),
            signal: params.signal,
          });
        } else {
          throw new Error('مزود غير مدعوم.');
        }

        const elapsed = Date.now() - attemptStart;
        const resolvedEngine: DaberhaEngineId =
          requestedEngine !== 'auto' && candidate.engineBuckets.includes(requestedEngine)
            ? requestedEngine
            : candidate.provider === 'nvidia'
              ? 'daberha-ultra'
              : isGptOssModelId(candidate.id)
                ? 'gpt'
                : candidate.provider === 'gemini'
                  ? 'gemini'
                  : candidate.provider === 'openrouter'
                    ? 'openrouter'
                    : 'groq';

        recordEngineOutcome({
          engines: candidate.engineBuckets,
          modelId: candidate.id,
          durationMs: elapsed,
          success: true,
        });
        recordAiDiagnostic({
          toolSlug: params.toolSlug || taskCategory,
          provider: candidate.provider,
          model: res.model,
          startedAtMs: attemptStart,
          success: true,
        });
        void appendGovernanceAuditLog({
          eventCategory: 'ai_inference',
          action: 'MULTI_ENGINE_TEXT_COMPLETED',
          providerKey: candidate.provider,
          modelId: res.model,
          toolPurpose: params.toolSlug || taskCategory,
          outcomeStatus: 'success',
          latencyMs: elapsed,
          metadata: { mode, fallbackUsed: i > 0 },
        });

        // If we recovered after a prior failure, verify recovery in Self-Healing log!
        if (failoverTrail.length > 0 && selfHealingLog.length > 0) {
          selfHealingLog[0].verifiedRecovered = true;
          selfHealingLog[0].switchedToModel = res.model;
        }

        return {
          text: res.text,
          modeUsed: mode,
          engineUsed: resolvedEngine,
          backingProvider: candidate.provider,
          actualModelId: res.model,
          taskCategory,
          durationMs: Date.now() - startedTotal,
          fallbackUsed: i > 0,
          failoverTrail,
          verifiedZeroCost: true,
        };
      } catch (err: unknown) {
        const info = extractHttpStatusAndCode(err);
        const decision = classifyProviderErrorForFallback({
          statusCode: info.statusCode,
          errorCode: info.code,
          message: info.message,
        });

        recordEngineOutcome({
          engines: candidate.engineBuckets,
          modelId: candidate.id,
          durationMs: Date.now() - attemptStart,
          success: false,
          errorMessage: info.message,
          triggeredFailover: decision.shouldSwitchEngine,
        });
        recordAiDiagnostic({
          toolSlug: params.toolSlug || taskCategory,
          provider: candidate.provider === 'anthropic' ? 'openrouter' : candidate.provider,
          model: candidate.id,
          startedAtMs: attemptStart,
          success: false,
          errorCode: info.code,
        });

        // Apply cooldown / temporary provider isolation per differentiated policy
        if (decision.cooldownMs > 0) {
          modelCooldownUntil.set(`${candidate.provider}:${candidate.id}`, Date.now() + decision.cooldownMs);
        }
        if (decision.category === 'auth_key_error') {
          providerDisabledTemporarilyUntil.set(candidate.provider, Date.now() + decision.cooldownMs);
        }

        if (decision.notifyAdmin) {
          pushAdminAlert({
            severity: decision.category === 'auth_key_error' ? 'critical' : 'warning',
            engine: candidate.provider,
            model: candidate.id,
            titleAr:
              decision.category === 'quota_exceeded'
                ? `نفاد الحصة المجانية المؤقتة (${candidate.provider})`
                : decision.category === 'auth_key_error'
                  ? `خطأ في مفتاح API (${candidate.provider})`
                  : `تنبيه محرك (${candidate.provider})`,
            detailAr: decision.adminSummaryAr,
          });
        }

        pushSelfHealingEntry({
          engine: candidate.provider,
          model: candidate.id,
          source: decision.source,
          errorCategory: decision.category,
          httpStatus: info.statusCode || null,
          errorMessage: info.message.slice(0, 240),
          remediationActionAr: decision.shouldSwitchEngine
            ? `عزل النموذج مؤقتاً (${Math.round(decision.cooldownMs / 1000)}ث) والتحويل التلقائي لمحرك مجاني بديل`
            : decision.adminSummaryAr,
          verifiedRecovered: false,
          switchedToModel: null,
        });

        lastError = err instanceof Error ? err : new Error(info.message);

        if (!decision.shouldSwitchEngine) {
          throw lastError;
        }

        if (decision.shouldRetrySameModel && retriesLeft > 0) {
          retriesLeft -= 1;
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }

        failoverTrail.push({
          provider: candidate.provider,
          model: candidate.id,
          reason: `${decision.category} (HTTP ${info.statusCode})`,
        });
        break;
      }
    }
  }

  throw (
    lastError ||
    new Error('تعذّر إتمام الطلب عبر جميع المحركات المجانية المتاحة حالياً. لم يتم استخدام أي نموذج مدفوع.')
  );
}

// =========================================================================
// PUBLIC MULTI-ENGINE STREAMING (GROQ / GEMINI / OPENROUTER WITH AUTO FALLBACK)
// =========================================================================

export async function openFreeMultiEngineStream(params: {
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  mode?: DaberhaModeId;
  engine?: DaberhaEngineId;
  inlineData?: { data: string; mimeType: string };
  toolSlug?: string;
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  dedupeKey?: string;
  signal?: AbortSignal;
}): Promise<{
  stream: AsyncGenerator<{ text?: string; phase?: 'thinking' | 'generating' }>;
  modeUsed: DaberhaModeId;
  engineUsed: DaberhaEngineId;
  backingProvider: BackingProviderId;
  actualModelId: string;
  taskCategory: IntelligentTaskCategory;
  fallbackUsed: boolean;
}> {
  const mode: DaberhaModeId = params.mode || 'auto';
  const requestedEngine: DaberhaEngineId = params.engine || 'auto';
  const lastUserMsg = [...params.messages].reverse().find((m) => m.role === 'user')?.content || '';
  const taskCategory = classifyIntelligentTask({
    prompt: lastUserMsg,
    hasAttachment: Boolean(params.inlineData),
    toolSlug: params.toolSlug,
  });

  const discovery = await discoverAllVerifiedFreeCandidates();
  const { ranked } = rankFreeModelCandidates({
    candidates: discovery.candidates,
    mode,
    engine: requestedEngine,
    taskCategory,
    providerPriorityOrder: discovery.config.priorityOrder,
    requiresVision: Boolean(params.inlineData),
    requiresStreaming: true,
  });

  // Strictly block explicit requests for unavailable engines (including DABERHA ULTRA quota/key/billing errors)
  if (requestedEngine !== 'auto' && ranked.length === 0) {
    if (requestedEngine === 'daberha-ultra') {
      const errMsg =
        discovery.nvidiaLive.errorAr ||
        'محرك DABERHA ULTRA (NVIDIA Nemotron 3 Ultra 550B) غير متاح حالياً. يرجى التحقق من مفتاح NVIDIA_API_KEY أو الحصة المتاحة.';
      const status =
        discovery.nvidiaLive.quotaState === 'billing_required'
          ? 402
          : discovery.nvidiaLive.quotaState === 'quota_exhausted'
            ? 429
            : discovery.nvidiaLive.quotaState === 'auth_error'
              ? 401
              : discovery.nvidiaLive.quotaState === 'model_unavailable'
                ? 404
                : 503;
      const errCode =
        discovery.nvidiaLive.quotaState === 'unconfigured'
          ? 'NVIDIA_NOT_CONFIGURED'
          : discovery.nvidiaLive.quotaState === 'billing_required'
            ? 'NVIDIA_BILLING_REQUIRED'
            : discovery.nvidiaLive.quotaState === 'quota_exhausted'
              ? 'NVIDIA_QUOTA_EXCEEDED'
              : discovery.nvidiaLive.quotaState === 'auth_error'
                ? 'NVIDIA_AUTH_INVALID'
                : discovery.nvidiaLive.quotaState === 'model_unavailable'
                  ? 'NVIDIA_MODEL_NOT_FOUND'
                  : 'NVIDIA_SERVER_ERROR';
      throw new NvidiaUltraServiceError(errMsg, status, errCode);
    }
    const engineLabel = DABERHA_ENGINES.find((e) => e.id === requestedEngine)?.name || 'DABERHA AI';
    throw new Error(
      requestedEngine === 'claude'
        ? discovery.claudeStatus.reasonAr
        : `محرك ${engineLabel} غير متاح بنماذج مجانية (0$) حالياً. يرجى اختيار محرك متصل أو DABERHA AI Auto.`
    );
  }

  const cross =
    requestedEngine !== 'auto' && requestedEngine !== 'daberha-ultra'
      ? rankFreeModelCandidates({
          candidates: discovery.candidates.filter(
            (c) => !ranked.some((r) => r.id === c.id && r.provider === c.provider)
          ),
          mode,
          engine: 'auto',
          taskCategory,
          providerPriorityOrder: discovery.config.priorityOrder,
          requiresVision: Boolean(params.inlineData),
          requiresStreaming: true,
        }).ranked
      : [];

  const queue = [...ranked, ...cross];
  if (queue.length === 0) {
    throw new Error(
      'لا يتوفر حالياً محرك بث مجاني مُتحقَّق من تكلفته (0$). يرجى المحاولة لاحقاً.'
    );
  }

  let lastErr: Error | null = null;
  for (let i = 0; i < Math.min(queue.length, 4); i++) {
    const candidate = queue[i];
    const govGate = await checkProviderGovernanceAllowance(candidate.provider);
    if (!govGate.allowed) {
      lastErr = new Error(govGate.reasonAr || 'تم إيقاف هذا المزود عبر حوكمة الذكاء الاصطناعي.');
      continue;
    }
    const started = Date.now();
    try {
      let gen: AsyncGenerator<{ text?: string; phase?: 'thinking' | 'generating' }>;

      if (candidate.provider === 'nvidia') {
        const up = await openNvidiaUltraStream({
          messages: params.messages,
          temperature: params.temperature,
          topP: params.topP,
          maxTokens: params.maxTokens,
          timeoutMs: 180_000,
          dedupeKey: params.dedupeKey,
          signal: params.signal,
        });
        gen = up.stream;
      } else if (candidate.provider === 'groq') {
        const up = await openGroqChatStream({
          model: candidate.id,
          messages: params.messages,
          signal: params.signal,
          reasoningEffort: mode === 'flash' ? 'low' : undefined,
          timeoutMs: 22_000,
        });
        gen = sseReaderToTextChunks(up.reader, params.signal);
      } else if (candidate.provider === 'openrouter') {
        const up = await openOpenRouterChatStream({
          model: candidate.id,
          messages: params.messages,
          signal: params.signal,
          timeoutMs: 25_000,
        });
        gen = sseReaderToTextChunks(up.reader, params.signal);
      } else if (candidate.provider === 'gemini') {
        const primaryKey = getGeminiApiKeyLiteral();
        const fallbackKey = process.env.GEMINI_API_KEY?.trim();
        const keysToTry = [primaryKey, fallbackKey && fallbackKey !== 'MY_GEMINI_API_KEY' && fallbackKey !== primaryKey ? fallbackKey : undefined].filter(
          (k): k is string => Boolean(k)
        );
        if (keysToTry.length === 0) throw new Error('مفتاح GEMINI_API_KE غير مهيأ.');

        const sysMsg = params.messages.find((m) => m.role === 'system')?.content;
        const chatTurns = params.messages.filter((m) => m.role !== 'system');
        const contents = chatTurns.map((m, idx) => {
          const parts: Array<Record<string, unknown>> = [];
          if (idx === chatTurns.length - 1 && params.inlineData) {
            parts.push({
              inlineData: { data: params.inlineData.data, mimeType: params.inlineData.mimeType },
            });
          }
          parts.push({ text: m.content });
          return { role: m.role === 'assistant' ? 'model' : 'user', parts };
        });

        const isGemini4 = candidate.id.startsWith('gemini-4-');
        let gemStream: AsyncIterable<{ text?: string }> | null = null;
        let lastGemErr: unknown = null;
        for (const apiKey of keysToTry) {
          try {
            const ai = new GoogleGenAI({
              apiKey,
              httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
            });
            gemStream = await ai.models.generateContentStream({
              model: candidate.id,
              contents,
              config: {
                systemInstruction: sysMsg,
                abortSignal: params.signal,
                ...(isGemini4 && (mode === 'flash' || mode === 'auto')
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : {}),
              },
            });
            break;
          } catch (gErr) {
            lastGemErr = gErr;
          }
        }
        if (!gemStream) throw lastGemErr || new Error('تعذّر فتح بث Gemini.');
        const activeGemStream = gemStream;
        gen = (async function* () {
          for await (const chunk of activeGemStream) {
            if (params.signal?.aborted) break;
            if (chunk.text) yield { text: chunk.text };
          }
        })();
      } else {
        continue;
      }

      const resolvedEngine: DaberhaEngineId =
        requestedEngine !== 'auto' && candidate.engineBuckets.includes(requestedEngine)
          ? requestedEngine
          : candidate.provider === 'nvidia'
            ? 'daberha-ultra'
            : isGptOssModelId(candidate.id)
              ? 'gpt'
              : candidate.provider === 'gemini'
                ? 'gemini'
                : candidate.provider === 'openrouter'
                  ? 'openrouter'
                  : 'groq';

      recordEngineOutcome({
        engines: candidate.engineBuckets,
        modelId: candidate.id,
        durationMs: Math.max(50, Date.now() - started),
        success: true,
      });

      return {
        stream: gen,
        modeUsed: mode,
        engineUsed: resolvedEngine,
        backingProvider: candidate.provider,
        actualModelId: candidate.id,
        taskCategory,
        fallbackUsed: i > 0,
      };
    } catch (err: unknown) {
      const info = extractHttpStatusAndCode(err);
      const decision = classifyProviderErrorForFallback({
        statusCode: info.statusCode,
        errorCode: info.code,
        message: info.message,
      });
      recordEngineOutcome({
        engines: candidate.engineBuckets,
        modelId: candidate.id,
        durationMs: Date.now() - started,
        success: false,
        errorMessage: info.message,
        triggeredFailover: decision.shouldSwitchEngine,
      });
      if (decision.cooldownMs > 0) {
        modelCooldownUntil.set(`${candidate.provider}:${candidate.id}`, Date.now() + decision.cooldownMs);
      }
      pushSelfHealingEntry({
        engine: candidate.provider,
        model: candidate.id,
        source: decision.source,
        errorCategory: decision.category,
        httpStatus: info.statusCode || null,
        errorMessage: info.message.slice(0, 240),
        remediationActionAr: decision.shouldSwitchEngine
          ? 'تحويل البث تلقائياً قبل بدء الإرسال إلى محرك مجاني بديل دون تكرار'
          : decision.adminSummaryAr,
        verifiedRecovered: false,
        switchedToModel: null,
      });
      lastErr = err instanceof Error ? err : new Error(info.message);
      if (!decision.shouldSwitchEngine) throw lastErr;
    }
  }

  throw lastErr || new Error('تعذّر فتح بث مباشر عبر المحركات المجانية المتاحة حالياً.');
}

// =========================================================================
// PUBLIC SELECTOR STATE & ADMIN AI ENGINE CENTER SNAPSHOT
// =========================================================================

export async function getPublicIntelligenceSelectorState(forceRefresh = false) {
  const discovery = await discoverAllVerifiedFreeCandidates(forceRefresh);
  const { candidates, config } = discovery;

  const isDisabled = (eng: DaberhaEngineId) => config.disabledEngines.includes(eng);

  const engineCards = DABERHA_ENGINES.map((meta) => {
    const stat = getOrInitEngineStat(meta.id);
    if (meta.id === 'auto') {
      const totalAvailableModels = candidates.filter(
        (c) => c.provider !== 'nvidia' && verifyFreeModelCandidate(c).allowed
      ).length;
      const connected = totalAvailableModels > 0;
      return {
        ...meta,
        configured: connected,
        available: connected,
        selectable: connected,
        freeVerified: true,
        modelCount: totalAvailableModels,
        avgLatencyMs: stat.avgLatencyMs,
        speedLabelAr: formatSpeedLabelAr(stat.avgLatencyMs, 90),
        statusLabelAr: connected ? `متصل (${totalAvailableModels} نموذج مجاني)` : 'لا توجد محركات متصلة حالياً',
      };
    }

    if (meta.id === 'daberha-ultra') {
      const nv = discovery.nvidiaLive;
      const adminOff = isDisabled('daberha-ultra');
      const available = !adminOff && nv.connected && nv.modelAvailable && !nv.billingRequired;
      return {
        ...meta,
        configured: nv.configured,
        available,
        selectable: available,
        freeVerified: false, // Honest policy: limited quota/trial via NVIDIA, NOT unlimited free
        quotaPolicyLabelAr: available ? 'ضمن الحصة المتاحة' : nv.statusLabelAr,
        modelId: nv.modelId,
        modelAvailable: nv.modelAvailable,
        quotaState: nv.quotaState,
        lastTtftMs: nv.lastTtftMs,
        errorAr: adminOff ? 'متوقف من إعدادات الإدارة' : nv.errorAr,
        modelCount: nv.modelAvailable ? 1 : 0,
        avgLatencyMs: nv.avgLatencyMs ?? stat.avgLatencyMs,
        speedLabelAr: available ? formatSpeedLabelAr(nv.avgLatencyMs ?? stat.avgLatencyMs, 80) : nv.statusLabelAr,
        statusLabelAr: adminOff ? 'متوقف من الإدارة' : nv.statusLabelAr,
      };
    }

    if (meta.id === 'claude') {
      return {
        ...meta,
        configured: discovery.claudeStatus.available,
        available: discovery.claudeStatus.available,
        selectable: discovery.claudeStatus.available && !isDisabled('claude'),
        freeVerified: discovery.claudeStatus.available,
        modelCount: discovery.claudeStatus.models.length,
        avgLatencyMs: stat.avgLatencyMs,
        speedLabelAr: discovery.claudeStatus.available ? formatSpeedLabelAr(stat.avgLatencyMs, 80) : 'غير متاح حالياً',
        statusLabelAr: discovery.claudeStatus.available
          ? 'متاح مجاناً (0$ مُتحقَّق)'
          : 'غير متاح مجاناً (لا يوجد API مجاني رسمي)',
      };
    }

    const matching = candidates.filter(
      (c) => c.engineBuckets.includes(meta.id) && verifyFreeModelCandidate(c).allowed
    );
    const configured =
      meta.id === 'gemini'
        ? isGeminiConfigured()
        : meta.id === 'groq'
          ? isGroqConfigured()
          : meta.id === 'openrouter'
            ? isOpenRouterConfigured()
            : isGroqConfigured() || isOpenRouterConfigured();

    const adminOff = isDisabled(meta.id);
    const available = !adminOff && matching.length > 0;
    const avgMs =
      stat.avgLatencyMs ??
      matching.find((m) => typeof m.observedAvgLatencyMs === 'number')?.observedAvgLatencyMs ??
      null;
    const baseSpeed = matching.length > 0 ? Math.max(...matching.map((m) => m.speedScore)) : 0;

    return {
      ...meta,
      configured,
      available,
      selectable: available,
      freeVerified: available,
      modelCount: matching.length,
      avgLatencyMs: avgMs,
      speedLabelAr: available ? formatSpeedLabelAr(avgMs, baseSpeed) : 'غير متصل',
      statusLabelAr: adminOff
        ? 'متوقف من الإدارة'
        : available
          ? `متصل · مجاني (${matching.length})`
          : configured
            ? 'متصل بدون نماذج مجانية نشطة'
            : 'غير مهيأ على الخادم',
    };
  });

  const modeCards = DABERHA_MODES.map((mode) => {
    const ranked = rankFreeModelCandidates({
      candidates,
      mode: mode.id,
      engine: 'auto',
      taskCategory: mode.id === 'ultra' ? 'coding' : mode.id === 'pro' ? 'analysis' : 'general',
      providerPriorityOrder: config.priorityOrder,
    }).ranked;

    const top = ranked[0] || null;
    const available = Boolean(top);
    const avgMs = top?.observedAvgLatencyMs ?? null;
    return {
      ...mode,
      available,
      statusLabelAr: available ? 'متاح الآن' : 'غير متاح حالياً',
      speedLabelAr: available ? formatSpeedLabelAr(avgMs, top!.speedScore) : 'غير متصل',
      avgLatencyMs: avgMs,
      verifiedZeroCost: true,
    };
  });

  return {
    titleAr: 'اختر ذكاء دبّرها AI',
    modes: modeCards,
    engines: engineCards,
    nvidiaStatus: discovery.nvidiaLive,
    totalVerifiedFreeModels: candidates.filter((c) => c.provider !== 'nvidia' && verifyFreeModelCandidate(c).allowed).length,
    lastRefreshedAt: discovery.lastRefreshedAt,
  };
}

export async function getAdminEngineCenterSnapshot(forceRefresh = false) {
  const discovery = await discoverAllVerifiedFreeCandidates(forceRefresh);
  const { candidates, config, groqLive, geminiLive, openRouterLive, nvidiaLive, claudeStatus } = discovery;
  const groqLimits = getAllObservedProviderLimits();

  const engines = (['daberha-ultra', 'gpt', 'gemini', 'groq', 'openrouter', 'claude'] as DaberhaEngineId[]).map((id) => {
    const meta = DABERHA_ENGINES.find((e) => e.id === id)!;
    const stat = getOrInitEngineStat(id);
    const matching = candidates.filter((c) => c.engineBuckets.includes(id));
    const verifiedModels = matching.map((m) => {
      const check = verifyFreeModelCandidate(m);
      return {
        id: m.id,
        provider: m.provider,
        allowed: check.allowed,
        inputPriceUsd: m.pricing.inputPerTokenUsd ?? null,
        outputPriceUsd: m.pricing.outputPerTokenUsd ?? null,
        extraFeeUsd: (m.pricing.requestFeeUsd ?? 0) + (m.pricing.toolFeeUsd ?? 0),
        pricingVerified: m.pricing.pricingVerified,
        contextWindow: m.contextWindow ?? null,
        avgLatencyMs: m.observedAvgLatencyMs ?? null,
        onCooldown: Boolean(m.onCooldown),
        reasons: check.reasons,
      };
    });

    const envVarLabel =
      id === 'daberha-ultra'
        ? 'NVIDIA_API_KEY'
        : id === 'gemini'
          ? `GEMINI_API_KE (${getApiKeySource()})`
          : id === 'groq'
            ? 'GROQ_API_KEY'
            : id === 'openrouter'
              ? 'OPENROUTER_API_KEY'
              : id === 'gpt'
                ? 'GROQ_API_KEY / OPENROUTER_API_KEY (GPT-OSS)'
                : 'لا يوجد مفتاح API مجاني رسمي';

    const configured =
      id === 'daberha-ultra'
        ? nvidiaLive.configured
        : id === 'gemini'
          ? isGeminiConfigured()
          : id === 'groq'
            ? isGroqConfigured()
            : id === 'openrouter'
              ? isOpenRouterConfigured()
              : id === 'gpt'
                ? isGroqConfigured() || isOpenRouterConfigured()
                : claudeStatus.available;

    const connected = id === 'daberha-ultra' ? nvidiaLive.connected : verifiedModels.some((m) => m.allowed);

    return {
      id,
      name: meta.name,
      envVarName: envVarLabel,
      enabledByAdmin: !config.disabledEngines.includes(id),
      priorityRank: config.priorityOrder.indexOf(id) + 1 || 99,
      configured,
      connected,
      freeStatusAr:
        id === 'daberha-ultra'
          ? nvidiaLive.statusLabelAr
          : connected
            ? 'مجاني مُتحقَّق (0.00$ إدخال / 0.00$ إخراج)'
            : id === 'claude'
              ? 'محجوب لعدم توفر API مجاني رسمي'
              : 'غير متصل / غير مهيأ',
      models: verifiedModels,
      blockedPaidCount:
        id === 'openrouter'
          ? openRouterLive.rejectedPaidCount
          : id === 'gemini'
            ? geminiLive.blockedPaidIds.length
            : 0,
      creditInfo:
        id === 'openrouter' && openRouterLive.configured
          ? { usageUsd: openRouterLive.creditUsageUsd, limitUsd: openRouterLive.creditLimitUsd }
          : null,
      rateLimits:
        id === 'groq' || id === 'gpt'
          ? groqLimits
          : id === 'daberha-ultra'
            ? {
                remainingRequests: nvidiaLive.remainingRequests,
                remainingTokens: nvidiaLive.remainingTokens,
                quotaState: nvidiaLive.quotaState,
                lastTtftMs: nvidiaLive.lastTtftMs,
              }
            : null,
      stats: stat,
      noteAr:
        id === 'daberha-ultra'
          ? nvidiaLive.errorAr || nvidiaLive.quotaNoteAr
          : id === 'claude'
            ? claudeStatus.reasonAr
            : id === 'openrouter' && openRouterLive.error
              ? openRouterLive.error
              : id === 'gemini' && geminiLive.error
                ? geminiLive.error
                : id === 'groq' && groqLive.error
                  ? groqLive.error
                  : meta.transparencyNoteAr,
    };
  });

  engines.sort((a, b) => a.priorityRank - b.priorityRank);

  return {
    engines,
    priorityOrder: config.priorityOrder,
    disabledEngines: config.disabledEngines,
    lastRefreshedAt: discovery.lastRefreshedAt,
    totalVerifiedFreeModels: candidates.filter((c) => c.provider !== 'nvidia' && verifyFreeModelCandidate(c).allowed).length,
    alerts: adminAlerts.slice(0, 20),
    selfHealingLog: selfHealingLog.slice(0, 30),
  };
}

export async function testLiveEngineConnection(engineId: DaberhaEngineId): Promise<{
  ok: boolean;
  engine: DaberhaEngineId;
  actualModelId: string | null;
  backingProvider: string | null;
  durationMs: number;
  replyPreview: string | null;
  error: string | null;
}> {
  const started = Date.now();
  try {
    const res = await executeFreeMultiEngineText({
      prompt: 'أجب بكلمة واحدة فقط: متصل',
      systemInstruction: 'أجب بكلمة عربية واحدة قصيرة فقط.',
      mode: engineId === 'daberha-ultra' ? 'ultra' : 'flash',
      engine: engineId,
      allowFallbackAcrossEngines: false,
      timeoutMs: engineId === 'daberha-ultra' ? 25_000 : 12_000,
      toolSlug: 'admin-engine-test',
    });
    return {
      ok: true,
      engine: engineId,
      actualModelId: res.actualModelId,
      backingProvider: res.backingProvider,
      durationMs: res.durationMs,
      replyPreview: res.text.slice(0, 80),
      error: null,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      engine: engineId,
      actualModelId: null,
      backingProvider: null,
      durationMs: Date.now() - started,
      replyPreview: null,
      error: err instanceof Error ? err.message : 'فشل اختبار الاتصال بالمحرك.',
    };
  }
}
