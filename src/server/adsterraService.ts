/**
 * DABERHA AI – Adsterra Backend Monetization Service
 *
 * Persists configuration cleanly in PostgreSQL `site_settings` (`adsterra_monetization_config_v1`),
 * strictly validates every field against XSS/malicious script injection,
 * enforces Popunder & Social Bar disabled-by-default invariants,
 * and tracks real-time ad loading errors & impressions for the Admin Panel.
 */

import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { siteSettings } from '../db/schema.ts';
import {
  AD_UNIT_IDS,
  ALWAYS_BLOCKED_SENSITIVE_PREFIXES,
  createDefaultAdsterraConfig,
  isValidAdUnitId,
  sanitizeTelemetryText,
  validateAdsterraScriptUrl,
  validateContainerId,
  validatePlacementKey,
  type AdsterraConfig,
  type AdTelemetryEvent,
  type AdUnitConfig,
  type AdUnitHealthStats,
  type AdUnitId,
} from '../utils/adsterraPolicy.ts';
import { logSecurityEvent } from './security.ts';

const CONFIG_SETTING_KEY = 'adsterra_monetization_config_v1';
const METRICS_SETTING_KEY = 'adsterra_monetization_metrics_v1';

interface StoredMetricsSnapshot {
  byUnit: Record<AdUnitId, AdUnitHealthStats>;
  recentEvents: AdTelemetryEvent[];
  updatedAt: string;
}

function createEmptyUnitStats(): AdUnitHealthStats {
  return {
    impressions: 0,
    errors: 0,
    timeouts: 0,
    frequencyCapped: 0,
    lastLoadedAt: null,
    lastErrorAt: null,
    lastErrorMessage: null,
  };
}

function createEmptyMetricsSnapshot(): StoredMetricsSnapshot {
  return {
    byUnit: {
      native_banner: createEmptyUnitStats(),
      banner_300x250: createEmptyUnitStats(),
      banner_728x90: createEmptyUnitStats(),
      popunder: createEmptyUnitStats(),
      social_bar: createEmptyUnitStats(),
    },
    recentEvents: [],
    updatedAt: new Date().toISOString(),
  };
}

let cachedConfig: AdsterraConfig | null = null;
let cachedConfigLoadedAt = 0;
let metricsState: StoredMetricsSnapshot = createEmptyMetricsSnapshot();
let metricsLoadedFromDb = false;
let metricsFlushTimer: NodeJS.Timeout | null = null;

function mergeStoredConfigWithDefaults(raw: unknown): AdsterraConfig {
  const defaults = createDefaultAdsterraConfig();
  if (!raw || typeof raw !== 'object') return defaults;

  const obj = raw as Record<string, unknown>;
  const mergedUnits: Record<AdUnitId, AdUnitConfig> = { ...defaults.units };

  if (obj.units && typeof obj.units === 'object') {
    const rawUnits = obj.units as Record<string, unknown>;
    for (const id of AD_UNIT_IDS) {
      const candidate = rawUnits[id];
      if (!candidate || typeof candidate !== 'object') continue;
      const u = candidate as Record<string, unknown>;
      const base = defaults.units[id];

      const srcRes =
        typeof u.scriptSrc === 'string'
          ? validateAdsterraScriptUrl(u.scriptSrc)
          : { valid: true, normalized: base.scriptSrc };
      const keyRes =
        base.format === 'iframe_banner'
          ? validatePlacementKey(typeof u.placementKey === 'string' ? u.placementKey : base.placementKey)
          : { valid: true, normalized: '' };
      const containerRes =
        base.format === 'native'
          ? validateContainerId(typeof u.containerId === 'string' ? u.containerId : base.containerId)
          : { valid: true, normalized: '' };

      mergedUnits[id] = {
        ...base,
        enabled: typeof u.enabled === 'boolean' ? u.enabled : base.enabled,
        scriptSrc: srcRes.valid ? srcRes.normalized : base.scriptSrc,
        ...(base.format === 'iframe_banner'
          ? { placementKey: keyRes.valid ? keyRes.normalized : base.placementKey }
          : {}),
        ...(base.format === 'native'
          ? { containerId: containerRes.valid ? containerRes.normalized : base.containerId }
          : {}),
        cooldownMinutes:
          typeof u.cooldownMinutes === 'number' && Number.isFinite(u.cooldownMinutes)
            ? Math.max(0, Math.min(1440, Math.floor(u.cooldownMinutes)))
            : base.cooldownMinutes,
        maxPerSession:
          typeof u.maxPerSession === 'number' && Number.isFinite(u.maxPerSession)
            ? Math.max(0, Math.min(100, Math.floor(u.maxPerSession)))
            : base.maxPerSession,
        viewport:
          u.viewport === 'all' || u.viewport === 'desktop' || u.viewport === 'mobile'
            ? u.viewport
            : base.viewport,
      };
    }
  }

  const extraExcludedPaths = Array.isArray(obj.extraExcludedPaths)
    ? obj.extraExcludedPaths
        .filter((p): p is string => typeof p === 'string')
        .map((p) => p.trim())
        .filter((p) => p.startsWith('/') && p.length <= 120 && !/[\s"'<>]/.test(p))
        .slice(0, 30)
    : [];

  return {
    masterEnabled: typeof obj.masterEnabled === 'boolean' ? obj.masterEnabled : defaults.masterEnabled,
    hideForPaidPlans:
      typeof obj.hideForPaidPlans === 'boolean' ? obj.hideForPaidPlans : defaults.hideForPaidPlans,
    maxSlotsPerPage:
      typeof obj.maxSlotsPerPage === 'number' && Number.isFinite(obj.maxSlotsPerPage)
        ? Math.max(1, Math.min(6, Math.floor(obj.maxSlotsPerPage)))
        : defaults.maxSlotsPerPage,
    extraExcludedPaths,
    units: mergedUnits,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : defaults.updatedAt,
    updatedBy: typeof obj.updatedBy === 'string' ? obj.updatedBy : null,
  };
}

export async function getAdsterraConfig(forceRefresh = false): Promise<AdsterraConfig> {
  const now = Date.now();
  if (!forceRefresh && cachedConfig && now - cachedConfigLoadedAt < 15_000) {
    return cachedConfig;
  }

  try {
    const rows = await db
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, CONFIG_SETTING_KEY))
      .limit(1);

    if (rows.length > 0) {
      const parsed = JSON.parse(rows[0].value);
      cachedConfig = mergeStoredConfigWithDefaults(parsed);
      cachedConfigLoadedAt = now;
      return cachedConfig;
    }
  } catch (err) {
    console.error('Failed to read Adsterra config from site_settings:', err);
  }

  const defaults = createDefaultAdsterraConfig();
  cachedConfig = defaults;
  cachedConfigLoadedAt = now;
  return defaults;
}

async function persistSetting(key: string, valueObj: unknown): Promise<void> {
  const serialized = JSON.stringify(valueObj);
  const existing = await db
    .select({ id: siteSettings.id })
    .from(siteSettings)
    .where(eq(siteSettings.key, key))
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(siteSettings)
      .set({ value: serialized, updatedAt: new Date() })
      .where(eq(siteSettings.key, key));
  } else {
    await db.insert(siteSettings).values({
      key,
      value: serialized,
      updatedAt: new Date(),
    });
  }
}

export interface UpdateAdsterraConfigInput {
  masterEnabled?: boolean;
  hideForPaidPlans?: boolean;
  maxSlotsPerPage?: number;
  extraExcludedPaths?: string[];
  units?: Partial<
    Record<
      AdUnitId,
      Partial<{
        enabled: boolean;
        scriptSrc: string;
        placementKey: string;
        containerId: string;
        cooldownMinutes: number;
        maxPerSession: number;
        viewport: 'all' | 'desktop' | 'mobile';
      }>
    >
  >;
}

export async function updateAdsterraConfig(
  input: UpdateAdsterraConfigInput,
  actor: { userId: number; email: string; ipAddress: string }
): Promise<{ ok: true; config: AdsterraConfig } | { ok: false; error: string }> {
  const current = await getAdsterraConfig(true);
  const next: AdsterraConfig = {
    ...current,
    units: {
      native_banner: { ...current.units.native_banner },
      banner_300x250: { ...current.units.banner_300x250 },
      banner_728x90: { ...current.units.banner_728x90 },
      popunder: { ...current.units.popunder },
      social_bar: { ...current.units.social_bar },
    },
  };

  if (typeof input.masterEnabled === 'boolean') {
    next.masterEnabled = input.masterEnabled;
  }
  if (typeof input.hideForPaidPlans === 'boolean') {
    next.hideForPaidPlans = input.hideForPaidPlans;
  }
  if (typeof input.maxSlotsPerPage === 'number' && Number.isFinite(input.maxSlotsPerPage)) {
    next.maxSlotsPerPage = Math.max(1, Math.min(6, Math.floor(input.maxSlotsPerPage)));
  }
  if (Array.isArray(input.extraExcludedPaths)) {
    const cleanedPaths: string[] = [];
    for (const rawPath of input.extraExcludedPaths) {
      if (typeof rawPath !== 'string') continue;
      const p = rawPath.trim();
      if (!p) continue;
      if (!p.startsWith('/') || p.length > 120 || /[\s"'<>]/.test(p)) {
        return {
          ok: false,
          error: `مسار الاستثناء غير صالح: "${sanitizeTelemetryText(p, 40)}". يجب أن يبدأ بـ / وبدون رموز HTML.`,
        };
      }
      if (!cleanedPaths.includes(p)) cleanedPaths.push(p);
    }
    next.extraExcludedPaths = cleanedPaths.slice(0, 30);
  }

  if (input.units && typeof input.units === 'object') {
    for (const [rawId, patch] of Object.entries(input.units)) {
      if (!isValidAdUnitId(rawId) || !patch || typeof patch !== 'object') continue;
      const unit = next.units[rawId];

      if (typeof patch.scriptSrc === 'string') {
        const check = validateAdsterraScriptUrl(patch.scriptSrc);
        if (!check.valid) {
          return {
            ok: false,
            error: `رابط السكربت لوحدة ${unit.nameEn} مرفوض أمنياً: ${check.reason}`,
          };
        }
        unit.scriptSrc = check.normalized;
      }

      if (unit.format === 'iframe_banner' && typeof patch.placementKey === 'string') {
        const keyCheck = validatePlacementKey(patch.placementKey);
        if (!keyCheck.valid) {
          return {
            ok: false,
            error: `مفتاح الإعلان لوحدة ${unit.nameEn} غير صالح: ${keyCheck.reason}`,
          };
        }
        unit.placementKey = keyCheck.normalized;
      }

      if (unit.format === 'native' && typeof patch.containerId === 'string') {
        const idCheck = validateContainerId(patch.containerId);
        if (!idCheck.valid) {
          return {
            ok: false,
            error: `معرّف الحاوية لوحدة ${unit.nameEn} غير صالح: ${idCheck.reason}`,
          };
        }
        unit.containerId = idCheck.normalized;
      }

      if (typeof patch.cooldownMinutes === 'number' && Number.isFinite(patch.cooldownMinutes)) {
        unit.cooldownMinutes = Math.max(0, Math.min(1440, Math.floor(patch.cooldownMinutes)));
      }
      if (typeof patch.maxPerSession === 'number' && Number.isFinite(patch.maxPerSession)) {
        unit.maxPerSession = Math.max(0, Math.min(100, Math.floor(patch.maxPerSession)));
      }
      if (patch.viewport === 'all' || patch.viewport === 'desktop' || patch.viewport === 'mobile') {
        unit.viewport = patch.viewport;
      }
      if (typeof patch.enabled === 'boolean') {
        // Prevent enabling a unit that has no valid placement code configured
        if (patch.enabled) {
          if (!unit.scriptSrc) {
            return {
              ok: false,
              error: `لا يمكن تفعيل ${unit.nameEn} قبل إدخال رابط سكربت Adsterra موثّق.`,
            };
          }
          if (unit.format === 'iframe_banner' && !unit.placementKey) {
            return {
              ok: false,
              error: `لا يمكن تفعيل ${unit.nameEn} قبل إدخال مفتاح Placement Key صالح.`,
            };
          }
          if (unit.format === 'native' && !unit.containerId) {
            return {
              ok: false,
              error: `لا يمكن تفعيل ${unit.nameEn} قبل إدخال معرّف Container ID صالح.`,
            };
          }
        }
        unit.enabled = patch.enabled;
      }
    }
  }

  next.updatedAt = new Date().toISOString();
  next.updatedBy = actor.email;

  await persistSetting(CONFIG_SETTING_KEY, next);
  cachedConfig = next;
  cachedConfigLoadedAt = Date.now();

  const summary = AD_UNIT_IDS.map((id) => `${id}:${next.units[id].enabled ? 'ON' : 'OFF'}`).join(', ');
  await logSecurityEvent({
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: 'ADSTERRA_CONFIG_UPDATED',
    targetType: 'monetization',
    targetId: 'adsterra',
    ipAddress: actor.ipAddress,
    severity: next.units.popunder.enabled || next.units.social_bar.enabled ? 'warning' : 'info',
    details: `master=${next.masterEnabled ? 'ON' : 'OFF'} | hideForPaid=${next.hideForPaidPlans} | ${summary}`,
  });

  return { ok: true, config: next };
}

async function ensureMetricsLoaded(): Promise<void> {
  if (metricsLoadedFromDb) return;
  metricsLoadedFromDb = true;
  try {
    const rows = await db
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, METRICS_SETTING_KEY))
      .limit(1);
    if (rows.length > 0) {
      const parsed = JSON.parse(rows[0].value) as Partial<StoredMetricsSnapshot>;
      const base = createEmptyMetricsSnapshot();
      if (parsed.byUnit) {
        for (const id of AD_UNIT_IDS) {
          if (parsed.byUnit[id]) {
            base.byUnit[id] = { ...createEmptyUnitStats(), ...parsed.byUnit[id] };
          }
        }
      }
      if (Array.isArray(parsed.recentEvents)) {
        base.recentEvents = parsed.recentEvents.slice(0, 60);
      }
      metricsState = base;
    }
  } catch (err) {
    console.error('Failed to load Adsterra metrics snapshot:', err);
  }
}

function scheduleMetricsFlush(): void {
  if (metricsFlushTimer) return;
  metricsFlushTimer = setTimeout(() => {
    metricsFlushTimer = null;
    void persistSetting(METRICS_SETTING_KEY, metricsState).catch((err) => {
      console.error('Failed to flush Adsterra metrics:', err);
    });
  }, 5_000);
  metricsFlushTimer.unref();
}

export async function recordAdTelemetry(params: {
  eventType: AdTelemetryEvent['eventType'];
  unitId: AdUnitId;
  routePath: string;
  message?: string;
}): Promise<void> {
  await ensureMetricsLoaded();
  const nowIso = new Date().toISOString();
  const unitStats = metricsState.byUnit[params.unitId];
  const cleanRoute = sanitizeTelemetryText(params.routePath || '/', 100) || '/';
  const cleanMessage = sanitizeTelemetryText(params.message || '', 180);

  if (params.eventType === 'impression') {
    unitStats.impressions += 1;
    unitStats.lastLoadedAt = nowIso;
  } else if (params.eventType === 'load_error') {
    unitStats.errors += 1;
    unitStats.lastErrorAt = nowIso;
    unitStats.lastErrorMessage = cleanMessage || 'Script failed to load or blocked by browser';
  } else if (params.eventType === 'timeout') {
    unitStats.timeouts += 1;
    unitStats.lastErrorAt = nowIso;
    unitStats.lastErrorMessage = cleanMessage || 'Ad load timed out';
  } else if (params.eventType === 'frequency_capped') {
    unitStats.frequencyCapped += 1;
  }

  if (params.eventType === 'load_error' || params.eventType === 'timeout') {
    metricsState.recentEvents.unshift({
      id: crypto.randomUUID(),
      eventType: params.eventType,
      unitId: params.unitId,
      routePath: cleanRoute,
      message: cleanMessage || params.eventType,
      timestamp: nowIso,
    });
    if (metricsState.recentEvents.length > 60) {
      metricsState.recentEvents.length = 60;
    }
  }

  metricsState.updatedAt = nowIso;
  scheduleMetricsFlush();
}

export async function resetAdTelemetryErrors(actor: {
  userId: number;
  email: string;
  ipAddress: string;
}): Promise<void> {
  await ensureMetricsLoaded();
  for (const id of AD_UNIT_IDS) {
    metricsState.byUnit[id].errors = 0;
    metricsState.byUnit[id].timeouts = 0;
    metricsState.byUnit[id].lastErrorAt = null;
    metricsState.byUnit[id].lastErrorMessage = null;
  }
  metricsState.recentEvents = [];
  metricsState.updatedAt = new Date().toISOString();
  await persistSetting(METRICS_SETTING_KEY, metricsState);

  await logSecurityEvent({
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: 'ADSTERRA_ERRORS_CLEARED',
    targetType: 'monetization',
    targetId: 'adsterra',
    ipAddress: actor.ipAddress,
    severity: 'info',
    details: 'Cleared Adsterra monitoring error counters and event log.',
  });
}

export async function getPublicAdsterraRuntimeConfig(userPlanTier?: string | null) {
  const config = await getAdsterraConfig();
  return {
    masterEnabled: config.masterEnabled,
    hideForPaidPlans: config.hideForPaidPlans,
    maxSlotsPerPage: config.maxSlotsPerPage,
    extraExcludedPaths: config.extraExcludedPaths,
    alwaysBlockedPrefixes: [...ALWAYS_BLOCKED_SENSITIVE_PREFIXES],
    userPlanTier: (userPlanTier || 'free').toLowerCase(),
    units: config.units,
    updatedAt: config.updatedAt,
  };
}

export async function getAdminAdsterraOverview() {
  const config = await getAdsterraConfig(true);
  await ensureMetricsLoaded();

  const unitStatuses = AD_UNIT_IDS.map((id) => {
    const unit = config.units[id];
    const stats = metricsState.byUnit[id];
    const srcCheck = validateAdsterraScriptUrl(unit.scriptSrc);
    const keyCheck =
      unit.format === 'iframe_banner'
        ? validatePlacementKey(unit.placementKey)
        : { valid: true, normalized: '' };
    const containerCheck =
      unit.format === 'native'
        ? validateContainerId(unit.containerId)
        : { valid: true, normalized: '' };

    const codeConfigured = Boolean(
      srcCheck.valid &&
        srcCheck.normalized &&
        (unit.format !== 'iframe_banner' || (keyCheck.valid && keyCheck.normalized)) &&
        (unit.format !== 'native' || (containerCheck.valid && containerCheck.normalized))
    );

    let healthStatus: 'healthy' | 'degraded' | 'disabled' | 'unconfigured' = 'healthy';
    if (!codeConfigured) {
      healthStatus = 'unconfigured';
    } else if (!config.masterEnabled || !unit.enabled) {
      healthStatus = 'disabled';
    } else if (stats.errors + stats.timeouts > 0 && stats.errors + stats.timeouts >= stats.impressions) {
      healthStatus = 'degraded';
    }

    return {
      id,
      codeConfigured,
      healthStatus,
      stats,
    };
  });

  const totalImpressions = AD_UNIT_IDS.reduce((acc, id) => acc + metricsState.byUnit[id].impressions, 0);
  const totalErrors = AD_UNIT_IDS.reduce(
    (acc, id) => acc + metricsState.byUnit[id].errors + metricsState.byUnit[id].timeouts,
    0
  );
  const enabledUnitsCount = AD_UNIT_IDS.filter((id) => config.units[id].enabled).length;

  return {
    config,
    alwaysBlockedPrefixes: [...ALWAYS_BLOCKED_SENSITIVE_PREFIXES],
    summary: {
      masterEnabled: config.masterEnabled,
      enabledUnitsCount,
      totalUnitsCount: AD_UNIT_IDS.length,
      totalImpressions,
      totalErrors,
      errorRatePercent:
        totalImpressions + totalErrors > 0
          ? Number(((totalErrors / (totalImpressions + totalErrors)) * 100).toFixed(1))
          : 0,
    },
    unitStatuses,
    recentEvents: metricsState.recentEvents.slice(0, 40),
  };
}
