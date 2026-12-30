/**
 * DABERHA AI – Extended Advertising Network & Ad Units Backend Service
 *
 * Completely independent from:
 *  - Adsterra (`adsterraService.ts` / `/api/ads`)
 *  - Smart Link #1 (`smartLinkService.ts` / `/api/smartlink`)
 *
 * Persists configuration & privacy-preserving impression/click analytics in PostgreSQL `site_settings`:
 *  - `ad_network_extension_config_v1`
 *  - `ad_network_extension_metrics_v1`
 *
 * Security & honesty invariants:
 *  - ALL 4 entries (`smartlink_araplhn`, `banner_160x300`, `banner_468x60`, `banner_320x50`)
 *    are strictly DISABLED by default until manually activated by an admin.
 *  - Strict HTTPS + configured ad-domain allowlists + hex key validation (zero arbitrary admin scripts).
 *  - Banner dimensions (160×300, 468×60, 320×50) and entry kinds are server-locked.
 *  - Disabled/emergency-disabled entries NEVER expose scriptSrc, placementKey, or smartLinkUrl publicly.
 *  - Ephemeral daily-salted HMAC-SHA256 fingerprint for 60s duplicate suppression (ZERO raw IP/PII stored).
 *  - Clearly separates measurable impressions/clicks from verified conversions & actual revenue (never fabricated).
 */

import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { siteSettings } from '../db/schema.ts';
import {
  ALLOWED_EXTENDED_BANNER_SCRIPT_HOSTS,
  ALLOWED_EXTENDED_SMARTLINK_HOSTS,
  EXTENDED_AD_ENTRY_IDS,
  EXTENDED_AD_HARD_BLOCKED_PREFIXES,
  EXTENDED_AD_PLACEMENT_IDS,
  EXTENDED_AD_PLACEMENT_OPTIONS,
  createDefaultExtendedAdNetworkConfig,
  createEmptyExtendedAdAnalytics,
  createEmptyEntryStats,
  getExtendedAdEntryStatus,
  isDuplicateExtendedEvent,
  isExtendedAdHardBlockedRoute,
  isValidExtendedAdEntryId,
  isValidExtendedAdPlacementKey,
  sanitizeExtendedAdText,
  validateExtendedBannerScriptUrl,
  validateExtendedSmartLinkUrl,
  validateHexAdKey,
  type ExtendedAdAnalyticsSnapshot,
  type ExtendedAdEntryConfig,
  type ExtendedAdEntryId,
  type ExtendedAdEventRecord,
  type ExtendedAdNetworkConfig,
  type ExtendedAdPlacementKey,
  type ExtendedAdPublicEntry,
  type ExtendedAdPublicRuntimeConfig,
} from '../utils/adNetworkExtensionPolicy.ts';
import { logSecurityEvent } from './security.ts';

const CONFIG_SETTING_KEY = 'ad_network_extension_config_v1';
const METRICS_SETTING_KEY = 'ad_network_extension_metrics_v1';

// Ephemeral in-memory salt rotated on restart; used ONLY for privacy-preserving
// 60-second duplicate event suppression. Never persisted.
const EPHEMERAL_DEDUP_SALT = crypto.randomBytes(32).toString('hex');
const DEDUP_WINDOW_MS = 60_000;
const recentEventFingerprints = new Map<string, number>();

let cachedConfig: ExtendedAdNetworkConfig | null = null;
let cachedConfigLoadedAt = 0;
let metricsState: ExtendedAdAnalyticsSnapshot = createEmptyExtendedAdAnalytics();
let metricsLoadedFromDb = false;
let metricsFlushTimer: NodeJS.Timeout | null = null;

function mergeStoredEntryWithDefault(
  entryId: ExtendedAdEntryId,
  rawEntry: unknown,
  defaultEntry: ExtendedAdEntryConfig
): ExtendedAdEntryConfig {
  if (!rawEntry || typeof rawEntry !== 'object') return defaultEntry;
  const obj = rawEntry as Record<string, unknown>;

  const emergencyDisabled =
    typeof obj.emergencyDisabled === 'boolean'
      ? obj.emergencyDisabled
      : defaultEntry.emergencyDisabled;

  const enabled = !emergencyDisabled && typeof obj.enabled === 'boolean' ? obj.enabled : false;

  const placements: ExtendedAdPlacementKey[] = Array.isArray(obj.placements)
    ? Array.from(new Set(obj.placements.filter(isValidExtendedAdPlacementKey)))
    : defaultEntry.placements;

  const merged: ExtendedAdEntryConfig = {
    ...defaultEntry,
    id: entryId,
    kind: defaultEntry.kind,
    viewport: defaultEntry.viewport,
    enabled,
    emergencyDisabled,
    placements,
    hideForPaidPlans:
      typeof obj.hideForPaidPlans === 'boolean'
        ? obj.hideForPaidPlans
        : defaultEntry.hideForPaidPlans,
    allowOnAndroidTv:
      typeof obj.allowOnAndroidTv === 'boolean'
        ? obj.allowOnAndroidTv
        : defaultEntry.allowOnAndroidTv,
    cooldownMinutes:
      typeof obj.cooldownMinutes === 'number' && Number.isFinite(obj.cooldownMinutes)
        ? Math.max(0, Math.min(1440, Math.floor(obj.cooldownMinutes)))
        : defaultEntry.cooldownMinutes,
    maxPerSession:
      typeof obj.maxPerSession === 'number' && Number.isFinite(obj.maxPerSession)
        ? Math.max(1, Math.min(100, Math.floor(obj.maxPerSession)))
        : defaultEntry.maxPerSession,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : defaultEntry.updatedAt,
    updatedBy: typeof obj.updatedBy === 'string' ? obj.updatedBy : null,
  };

  if (defaultEntry.kind === 'smartlink') {
    const urlCheck =
      typeof obj.smartLinkUrl === 'string'
        ? validateExtendedSmartLinkUrl(obj.smartLinkUrl)
        : { valid: true, normalized: defaultEntry.smartLinkUrl || '' };
    merged.smartLinkUrl = urlCheck.valid ? urlCheck.normalized : defaultEntry.smartLinkUrl;
    merged.titleAr = sanitizeExtendedAdText(obj.titleAr, 90, defaultEntry.titleAr || '');
    merged.titleEn = sanitizeExtendedAdText(obj.titleEn, 90, defaultEntry.titleEn || '');
    merged.descriptionAr = sanitizeExtendedAdText(
      obj.descriptionAr,
      220,
      defaultEntry.descriptionAr || ''
    );
    merged.descriptionEn = sanitizeExtendedAdText(
      obj.descriptionEn,
      220,
      defaultEntry.descriptionEn || ''
    );
    merged.ctaLabelAr = sanitizeExtendedAdText(obj.ctaLabelAr, 48, defaultEntry.ctaLabelAr || '');
    merged.ctaLabelEn = sanitizeExtendedAdText(obj.ctaLabelEn, 48, defaultEntry.ctaLabelEn || '');
  } else {
    const keyCheck =
      typeof obj.placementKey === 'string'
        ? validateHexAdKey(obj.placementKey)
        : { valid: true, normalized: defaultEntry.placementKey || '' };
    const srcCheck =
      typeof obj.scriptSrc === 'string'
        ? validateExtendedBannerScriptUrl(obj.scriptSrc)
        : { valid: true, normalized: defaultEntry.scriptSrc || '' };
    merged.placementKey = keyCheck.valid ? keyCheck.normalized : defaultEntry.placementKey;
    merged.scriptSrc = srcCheck.valid ? srcCheck.normalized : defaultEntry.scriptSrc;
    // Banner dimensions remain locked to their exact ad unit spec (160x300, 468x60, 320x50)
    merged.width = defaultEntry.width;
    merged.height = defaultEntry.height;
  }

  return merged;
}

function mergeStoredConfigWithDefaults(raw: unknown): ExtendedAdNetworkConfig {
  const defaults = createDefaultExtendedAdNetworkConfig();
  if (!raw || typeof raw !== 'object') return defaults;

  const obj = raw as Record<string, unknown>;
  const rawEntries =
    obj.entries && typeof obj.entries === 'object'
      ? (obj.entries as Record<string, unknown>)
      : {};

  const entries = {} as Record<ExtendedAdEntryId, ExtendedAdEntryConfig>;
  for (const id of EXTENDED_AD_ENTRY_IDS) {
    entries[id] = mergeStoredEntryWithDefault(id, rawEntries[id], defaults.entries[id]);
  }

  return {
    entries,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : defaults.updatedAt,
    updatedBy: typeof obj.updatedBy === 'string' ? obj.updatedBy : null,
  };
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

export async function getExtendedAdNetworkConfig(
  forceRefresh = false
): Promise<ExtendedAdNetworkConfig> {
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
    console.error('Failed to read extended ad network config from site_settings:', err);
  }

  const defaults = createDefaultExtendedAdNetworkConfig();
  cachedConfig = defaults;
  cachedConfigLoadedAt = now;
  return defaults;
}

export interface UpdateExtendedAdEntryInput {
  enabled?: boolean;
  emergencyDisabled?: boolean;
  placements?: string[];
  hideForPaidPlans?: boolean;
  allowOnAndroidTv?: boolean;
  cooldownMinutes?: number;
  maxPerSession?: number;
  // Smart Link fields
  smartLinkUrl?: string;
  titleAr?: string;
  titleEn?: string;
  descriptionAr?: string;
  descriptionEn?: string;
  ctaLabelAr?: string;
  ctaLabelEn?: string;
  // Isolated Iframe Banner fields
  placementKey?: string;
  scriptSrc?: string;
}

export async function updateExtendedAdEntry(
  entryId: ExtendedAdEntryId,
  input: UpdateExtendedAdEntryInput,
  actor: { userId: number; email: string; ipAddress: string }
): Promise<{ ok: true; config: ExtendedAdNetworkConfig } | { ok: false; error: string }> {
  if (!isValidExtendedAdEntryId(entryId)) {
    return { ok: false, error: 'معرّف الوحدة الإعلانية غير صالح.' };
  }

  const currentConfig = await getExtendedAdNetworkConfig(true);
  const current = currentConfig.entries[entryId];
  const next: ExtendedAdEntryConfig = {
    ...current,
    placements: [...current.placements],
  };

  if (Array.isArray(input.placements)) {
    const invalid = input.placements.filter((p) => !isValidExtendedAdPlacementKey(p));
    if (invalid.length > 0) {
      return {
        ok: false,
        error: `تم رفض مواضع غير مسموح بها للعرض الإعلاني: ${sanitizeExtendedAdText(
          invalid.join(', '),
          80
        )}`,
      };
    }
    next.placements = Array.from(new Set(input.placements.filter(isValidExtendedAdPlacementKey)));
  }

  if (typeof input.hideForPaidPlans === 'boolean') {
    next.hideForPaidPlans = input.hideForPaidPlans;
  }
  if (typeof input.allowOnAndroidTv === 'boolean') {
    next.allowOnAndroidTv = input.allowOnAndroidTv;
  }
  if (typeof input.cooldownMinutes === 'number' && Number.isFinite(input.cooldownMinutes)) {
    next.cooldownMinutes = Math.max(0, Math.min(1440, Math.floor(input.cooldownMinutes)));
  }
  if (typeof input.maxPerSession === 'number' && Number.isFinite(input.maxPerSession)) {
    next.maxPerSession = Math.max(1, Math.min(100, Math.floor(input.maxPerSession)));
  }

  if (next.kind === 'smartlink') {
    if (typeof input.smartLinkUrl === 'string') {
      const check = validateExtendedSmartLinkUrl(input.smartLinkUrl);
      if (!check.valid) {
        return {
          ok: false,
          error: `رابط Smart Link مرفوض أمنياً: ${check.reason}`,
        };
      }
      next.smartLinkUrl = check.normalized;
    }
    if (typeof input.titleAr === 'string') {
      next.titleAr = sanitizeExtendedAdText(input.titleAr, 90, current.titleAr || '');
    }
    if (typeof input.titleEn === 'string') {
      next.titleEn = sanitizeExtendedAdText(input.titleEn, 90, current.titleEn || '');
    }
    if (typeof input.descriptionAr === 'string') {
      next.descriptionAr = sanitizeExtendedAdText(
        input.descriptionAr,
        220,
        current.descriptionAr || ''
      );
    }
    if (typeof input.descriptionEn === 'string') {
      next.descriptionEn = sanitizeExtendedAdText(
        input.descriptionEn,
        220,
        current.descriptionEn || ''
      );
    }
    if (typeof input.ctaLabelAr === 'string') {
      next.ctaLabelAr = sanitizeExtendedAdText(input.ctaLabelAr, 48, current.ctaLabelAr || '');
    }
    if (typeof input.ctaLabelEn === 'string') {
      next.ctaLabelEn = sanitizeExtendedAdText(input.ctaLabelEn, 48, current.ctaLabelEn || '');
    }
  } else {
    if (typeof input.placementKey === 'string') {
      const keyCheck = validateHexAdKey(input.placementKey);
      if (!keyCheck.valid) {
        return {
          ok: false,
          error: `مفتاح الوحدة الإعلانية غير صالح: ${keyCheck.reason}`,
        };
      }
      next.placementKey = keyCheck.normalized;
    }
    if (typeof input.scriptSrc === 'string') {
      const srcCheck = validateExtendedBannerScriptUrl(input.scriptSrc);
      if (!srcCheck.valid) {
        return {
          ok: false,
          error: `مصدر سكربت البانر مرفوض أمنياً (يجب أن يكون من النطاقات الإعلانية المعتمدة فقط): ${srcCheck.reason}`,
        };
      }
      next.scriptSrc = srcCheck.normalized;
    }
  }

  if (typeof input.emergencyDisabled === 'boolean') {
    next.emergencyDisabled = input.emergencyDisabled;
  }

  if (typeof input.enabled === 'boolean') {
    if (input.enabled) {
      if (next.emergencyDisabled) {
        return {
          ok: false,
          error: 'لا يمكن تفعيل الوحدة الإعلانية أثناء نشاط الإيقاف الطارئ. قم برفع الإيقاف الطارئ أولاً.',
        };
      }
      if (next.placements.length === 0) {
        return {
          ok: false,
          error: 'اختر موضع عرض مؤهلاً واحداً على الأقل قبل تفعيل هذه الوحدة الإعلانية.',
        };
      }
      if (next.kind === 'smartlink') {
        const check = validateExtendedSmartLinkUrl(next.smartLinkUrl);
        if (!check.valid) {
          return {
            ok: false,
            error: `تعذر التفعيل: ${check.reason}`,
          };
        }
      } else {
        const keyCheck = validateHexAdKey(next.placementKey);
        const srcCheck = validateExtendedBannerScriptUrl(next.scriptSrc);
        if (!keyCheck.valid || !srcCheck.valid) {
          return {
            ok: false,
            error: `تعذر التفعيل: ${keyCheck.reason || srcCheck.reason}`,
          };
        }
      }
    }
    next.enabled = input.enabled;
  }

  if (next.emergencyDisabled) {
    next.enabled = false;
  }

  const nowIso = new Date().toISOString();
  next.updatedAt = nowIso;
  next.updatedBy = actor.email;

  const updatedConfig: ExtendedAdNetworkConfig = {
    entries: {
      ...currentConfig.entries,
      [entryId]: next,
    },
    updatedAt: nowIso,
    updatedBy: actor.email,
  };

  await persistSetting(CONFIG_SETTING_KEY, updatedConfig);
  cachedConfig = updatedConfig;
  cachedConfigLoadedAt = Date.now();

  await logSecurityEvent({
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: 'EXTENDED_AD_ENTRY_UPDATED',
    targetType: 'monetization',
    targetId: entryId,
    ipAddress: actor.ipAddress,
    severity: 'info',
    details: `entry=${entryId} | enabled=${next.enabled ? 'ON' : 'OFF'} | emergency=${
      next.emergencyDisabled ? 'ON' : 'OFF'
    } | placements=${next.placements.join(',')}`,
  });

  return { ok: true, config: updatedConfig };
}

export async function triggerEntryEmergencyDisable(
  entryId: ExtendedAdEntryId,
  actor: { userId: number; email: string; ipAddress: string; reason?: string }
): Promise<ExtendedAdNetworkConfig> {
  const currentConfig = await getExtendedAdNetworkConfig(true);
  const current = currentConfig.entries[entryId];
  const nowIso = new Date().toISOString();

  const updatedConfig: ExtendedAdNetworkConfig = {
    entries: {
      ...currentConfig.entries,
      [entryId]: {
        ...current,
        enabled: false,
        emergencyDisabled: true,
        updatedAt: nowIso,
        updatedBy: actor.email,
      },
    },
    updatedAt: nowIso,
    updatedBy: actor.email,
  };

  await persistSetting(CONFIG_SETTING_KEY, updatedConfig);
  cachedConfig = updatedConfig;
  cachedConfigLoadedAt = Date.now();

  await logSecurityEvent({
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: 'EXTENDED_AD_ENTRY_EMERGENCY_DISABLED',
    targetType: 'monetization',
    targetId: entryId,
    ipAddress: actor.ipAddress,
    severity: 'warning',
    details: sanitizeExtendedAdText(
      actor.reason || `Emergency kill switch activated for ${entryId}`,
      140
    ),
  });

  return updatedConfig;
}

export async function triggerAllEntriesEmergencyDisable(actor: {
  userId: number;
  email: string;
  ipAddress: string;
  reason?: string;
}): Promise<ExtendedAdNetworkConfig> {
  const currentConfig = await getExtendedAdNetworkConfig(true);
  const nowIso = new Date().toISOString();
  const nextEntries = {} as Record<ExtendedAdEntryId, ExtendedAdEntryConfig>;

  for (const id of EXTENDED_AD_ENTRY_IDS) {
    nextEntries[id] = {
      ...currentConfig.entries[id],
      enabled: false,
      emergencyDisabled: true,
      updatedAt: nowIso,
      updatedBy: actor.email,
    };
  }

  const updatedConfig: ExtendedAdNetworkConfig = {
    entries: nextEntries,
    updatedAt: nowIso,
    updatedBy: actor.email,
  };

  await persistSetting(CONFIG_SETTING_KEY, updatedConfig);
  cachedConfig = updatedConfig;
  cachedConfigLoadedAt = Date.now();

  await logSecurityEvent({
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: 'EXTENDED_AD_ALL_EMERGENCY_DISABLED',
    targetType: 'monetization',
    targetId: 'ad_network_extension_all',
    ipAddress: actor.ipAddress,
    severity: 'warning',
    details: sanitizeExtendedAdText(
      actor.reason || 'Admin emergency kill switch activated for all 4 extended ad units',
      140
    ),
  });

  return updatedConfig;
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
      const parsed = JSON.parse(rows[0].value) as Partial<ExtendedAdAnalyticsSnapshot>;
      const base = createEmptyExtendedAdAnalytics();

      if (parsed.byEntry && typeof parsed.byEntry === 'object') {
        for (const id of EXTENDED_AD_ENTRY_IDS) {
          const rawEntry = (parsed.byEntry as Record<string, unknown>)[id] as
            | Partial<ReturnType<typeof createEmptyEntryStats>>
            | undefined;
          if (!rawEntry || typeof rawEntry !== 'object') continue;
          const entryBase = createEmptyEntryStats();
          entryBase.impressions =
            typeof rawEntry.impressions === 'number' && Number.isFinite(rawEntry.impressions)
              ? Math.max(0, Math.floor(rawEntry.impressions))
              : 0;
          entryBase.legitimateClicks =
            typeof rawEntry.legitimateClicks === 'number' &&
            Number.isFinite(rawEntry.legitimateClicks)
              ? Math.max(0, Math.floor(rawEntry.legitimateClicks))
              : 0;
          entryBase.duplicatesBlocked =
            typeof rawEntry.duplicatesBlocked === 'number' &&
            Number.isFinite(rawEntry.duplicatesBlocked)
              ? Math.max(0, Math.floor(rawEntry.duplicatesBlocked))
              : 0;
          entryBase.lastEventAt =
            typeof rawEntry.lastEventAt === 'string' ? rawEntry.lastEventAt : null;

          if (rawEntry.byPlacement && typeof rawEntry.byPlacement === 'object') {
            for (const pKey of EXTENDED_AD_PLACEMENT_IDS) {
              const pRow = (rawEntry.byPlacement as Record<string, unknown>)[pKey] as
                | { impressions?: unknown; clicks?: unknown }
                | undefined;
              if (pRow && typeof pRow === 'object') {
                entryBase.byPlacement[pKey] = {
                  impressions:
                    typeof pRow.impressions === 'number' && Number.isFinite(pRow.impressions)
                      ? Math.max(0, Math.floor(pRow.impressions))
                      : 0,
                  clicks:
                    typeof pRow.clicks === 'number' && Number.isFinite(pRow.clicks)
                      ? Math.max(0, Math.floor(pRow.clicks))
                      : 0,
                };
              }
            }
          }
          base.byEntry[id] = entryBase;
        }
      }

      if (parsed.dailyStats && typeof parsed.dailyStats === 'object') {
        base.dailyStats = parsed.dailyStats;
      }
      if (parsed.monthlyStats && typeof parsed.monthlyStats === 'object') {
        base.monthlyStats = parsed.monthlyStats;
      }
      if (Array.isArray(parsed.recentEvents)) {
        base.recentEvents = parsed.recentEvents.slice(0, 60);
      }
      base.updatedAt = typeof parsed.updatedAt === 'string' ? parsed.updatedAt : base.updatedAt;
      metricsState = base;
    }
  } catch (err) {
    console.error('Failed to load extended ad analytics from site_settings:', err);
  }
}

function scheduleMetricsFlush(): void {
  if (metricsFlushTimer) return;
  metricsFlushTimer = setTimeout(() => {
    metricsFlushTimer = null;
    void persistSetting(METRICS_SETTING_KEY, metricsState).catch((err) => {
      console.error('Failed to flush extended ad analytics:', err);
    });
  }, 4_000);
  metricsFlushTimer.unref();
}

function pruneTimeSeries(): void {
  const dailyKeys = Object.keys(metricsState.dailyStats).sort();
  if (dailyKeys.length > 90) {
    for (const oldKey of dailyKeys.slice(0, dailyKeys.length - 90)) {
      delete metricsState.dailyStats[oldKey];
    }
  }
  const monthlyKeys = Object.keys(metricsState.monthlyStats).sort();
  if (monthlyKeys.length > 24) {
    for (const oldKey of monthlyKeys.slice(0, monthlyKeys.length - 24)) {
      delete metricsState.monthlyStats[oldKey];
    }
  }
}

function buildPrivacyPreservingEventHash(params: {
  ipAddress: string;
  userAgent: string;
  entryId: ExtendedAdEntryId;
  eventType: 'impression' | 'click';
  placementKey: ExtendedAdPlacementKey;
  dayKey: string;
}): string {
  return crypto
    .createHmac('sha256', EPHEMERAL_DEDUP_SALT)
    .update(
      `${params.dayKey}|${params.ipAddress}|${params.userAgent.slice(0, 80)}|${params.entryId}|${
        params.eventType
      }|${params.placementKey}`
    )
    .digest('hex');
}

function pruneFingerprintCache(nowMs: number): void {
  if (recentEventFingerprints.size < 1000) return;
  for (const [k, ts] of recentEventFingerprints.entries()) {
    if (nowMs - ts > DEDUP_WINDOW_MS * 2) {
      recentEventFingerprints.delete(k);
    }
  }
}

export async function recordExtendedAdEvent(params: {
  entryId: ExtendedAdEntryId;
  eventType: 'impression' | 'click';
  placementKey: ExtendedAdPlacementKey;
  routePath: string;
  deviceType: ExtendedAdEventRecord['deviceType'];
  ipAddress: string;
  userAgent: string;
}): Promise<
  { ok: true; status: 'recorded' | 'duplicate_blocked' } | { ok: false; reason: string }
> {
  const config = await getExtendedAdNetworkConfig();
  const entry = config.entries[params.entryId];
  if (!entry || entry.emergencyDisabled || !entry.enabled) {
    return { ok: false, reason: 'entry_disabled' };
  }
  if (!entry.placements.includes(params.placementKey)) {
    return { ok: false, reason: 'placement_not_eligible' };
  }
  if (isExtendedAdHardBlockedRoute(params.routePath)) {
    return { ok: false, reason: 'protected_route_blocked' };
  }

  await ensureMetricsLoaded();

  const now = new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const dayKey = nowIso.slice(0, 10);
  const monthKey = nowIso.slice(0, 7);

  pruneFingerprintCache(nowMs);
  const fingerprint = buildPrivacyPreservingEventHash({
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    entryId: params.entryId,
    eventType: params.eventType,
    placementKey: params.placementKey,
    dayKey,
  });

  const lastSeenMs = recentEventFingerprints.get(fingerprint);
  const isDuplicate = isDuplicateExtendedEvent(lastSeenMs, nowMs, DEDUP_WINDOW_MS);

  if (!metricsState.dailyStats[dayKey]) {
    metricsState.dailyStats[dayKey] = { impressions: 0, clicks: 0, duplicatesBlocked: 0 };
  }
  if (!metricsState.monthlyStats[monthKey]) {
    metricsState.monthlyStats[monthKey] = { impressions: 0, clicks: 0, duplicatesBlocked: 0 };
  }

  const entryStats = metricsState.byEntry[params.entryId];
  const cleanRoute = sanitizeExtendedAdText(params.routePath || '/', 100, '/');
  const status: 'recorded' | 'duplicate_blocked' = isDuplicate ? 'duplicate_blocked' : 'recorded';

  if (isDuplicate) {
    entryStats.duplicatesBlocked += 1;
    metricsState.dailyStats[dayKey].duplicatesBlocked += 1;
    metricsState.monthlyStats[monthKey].duplicatesBlocked += 1;
  } else {
    recentEventFingerprints.set(fingerprint, nowMs);
    if (params.eventType === 'impression') {
      entryStats.impressions += 1;
      entryStats.byPlacement[params.placementKey].impressions += 1;
      metricsState.dailyStats[dayKey].impressions += 1;
      metricsState.monthlyStats[monthKey].impressions += 1;
    } else {
      entryStats.legitimateClicks += 1;
      entryStats.byPlacement[params.placementKey].clicks += 1;
      metricsState.dailyStats[dayKey].clicks += 1;
      metricsState.monthlyStats[monthKey].clicks += 1;
    }
    entryStats.lastEventAt = nowIso;
  }

  metricsState.recentEvents.unshift({
    id: crypto.randomUUID(),
    entryId: params.entryId,
    eventType: params.eventType,
    placementKey: params.placementKey,
    routePath: cleanRoute,
    deviceType: params.deviceType,
    status,
    timestamp: nowIso,
  });
  if (metricsState.recentEvents.length > 60) {
    metricsState.recentEvents.length = 60;
  }

  pruneTimeSeries();
  metricsState.updatedAt = nowIso;
  scheduleMetricsFlush();

  return { ok: true, status };
}

export async function resetExtendedAdAnalytics(actor: {
  userId: number;
  email: string;
  ipAddress: string;
}): Promise<void> {
  await ensureMetricsLoaded();
  metricsState = createEmptyExtendedAdAnalytics();
  recentEventFingerprints.clear();
  await persistSetting(METRICS_SETTING_KEY, metricsState);

  await logSecurityEvent({
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: 'EXTENDED_AD_ANALYTICS_RESET',
    targetType: 'monetization',
    targetId: 'ad_network_extension_all',
    ipAddress: actor.ipAddress,
    severity: 'info',
    details: 'Cleared extended ad network impression & click analytics counters.',
  });
}

/**
 * Public sanitized runtime config.
 * NEVER exposes scriptSrc, placementKey, smartLinkUrl, admin emails, or audit data for disabled entries.
 */
export async function getPublicExtendedAdRuntimeConfig(
  userPlanTier?: string | null
): Promise<ExtendedAdPublicRuntimeConfig> {
  const config = await getExtendedAdNetworkConfig();
  const entries = {} as Record<ExtendedAdEntryId, ExtendedAdPublicEntry>;

  for (const id of EXTENDED_AD_ENTRY_IDS) {
    const entry = config.entries[id];
    const status = getExtendedAdEntryStatus(entry);
    const active = status === 'active';

    const publicEntry: ExtendedAdPublicEntry = {
      id: entry.id,
      kind: entry.kind,
      nameAr: entry.nameAr,
      nameEn: entry.nameEn,
      enabled: entry.enabled,
      emergencyDisabled: entry.emergencyDisabled,
      active,
      placements: active ? [...entry.placements] : [],
      viewport: entry.viewport,
      hideForPaidPlans: entry.hideForPaidPlans,
      allowOnAndroidTv: entry.allowOnAndroidTv,
      cooldownMinutes: entry.cooldownMinutes,
      maxPerSession: entry.maxPerSession,
    };

    if (entry.kind === 'smartlink') {
      publicEntry.titleAr = entry.titleAr;
      publicEntry.titleEn = entry.titleEn;
      publicEntry.descriptionAr = entry.descriptionAr;
      publicEntry.descriptionEn = entry.descriptionEn;
      publicEntry.ctaLabelAr = entry.ctaLabelAr;
      publicEntry.ctaLabelEn = entry.ctaLabelEn;
      if (active) {
        publicEntry.smartLinkUrl = entry.smartLinkUrl;
      }
    } else {
      publicEntry.width = entry.width;
      publicEntry.height = entry.height;
      if (active) {
        publicEntry.placementKey = entry.placementKey;
        publicEntry.scriptSrc = entry.scriptSrc;
      }
    }

    entries[id] = publicEntry;
  }

  return {
    entries,
    hardBlockedPrefixes: [...EXTENDED_AD_HARD_BLOCKED_PREFIXES],
    userPlanTier: (userPlanTier || 'free').toLowerCase(),
    updatedAt: config.updatedAt,
  };
}

/**
 * Strictly Admin-only overview with all 4 independent entry configs, statuses,
 * placement/daily/monthly analytics, and explicit honesty boundaries.
 */
export async function getAdminExtendedAdOverview() {
  const config = await getExtendedAdNetworkConfig(true);
  await ensureMetricsLoaded();

  const statuses = {} as Record<
    ExtendedAdEntryId,
    ReturnType<typeof getExtendedAdEntryStatus>
  >;
  let activeUnitsCount = 0;
  let disabledUnitsCount = 0;
  let emergencyDisabledCount = 0;
  let totalImpressions = 0;
  let totalLegitimateClicks = 0;
  let totalDuplicatesBlocked = 0;

  const placementPerformance = {} as Record<
    ExtendedAdPlacementKey,
    { impressions: number; clicks: number }
  >;
  for (const pKey of EXTENDED_AD_PLACEMENT_IDS) {
    placementPerformance[pKey] = { impressions: 0, clicks: 0 };
  }

  for (const id of EXTENDED_AD_ENTRY_IDS) {
    const status = getExtendedAdEntryStatus(config.entries[id]);
    statuses[id] = status;
    if (status === 'active') activeUnitsCount += 1;
    else disabledUnitsCount += 1;
    if (status === 'emergency_disabled') emergencyDisabledCount += 1;

    const eStats = metricsState.byEntry[id];
    totalImpressions += eStats.impressions;
    totalLegitimateClicks += eStats.legitimateClicks;
    totalDuplicatesBlocked += eStats.duplicatesBlocked;

    for (const pKey of EXTENDED_AD_PLACEMENT_IDS) {
      placementPerformance[pKey].impressions += eStats.byPlacement[pKey]?.impressions ?? 0;
      placementPerformance[pKey].clicks += eStats.byPlacement[pKey]?.clicks ?? 0;
    }
  }

  const dailySeries = Object.entries(metricsState.dailyStats)
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 30)
    .map(([date, row]) => ({
      date,
      impressions: row.impressions,
      clicks: row.clicks,
      duplicatesBlocked: row.duplicatesBlocked,
    }));

  const monthlySeries = Object.entries(metricsState.monthlyStats)
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 12)
    .map(([month, row]) => ({
      month,
      impressions: row.impressions,
      clicks: row.clicks,
      duplicatesBlocked: row.duplicatesBlocked,
    }));

  const todayKey = new Date().toISOString().slice(0, 10);
  const monthKey = todayKey.slice(0, 7);

  return {
    config,
    statuses,
    placementOptions: [...EXTENDED_AD_PLACEMENT_OPTIONS],
    hardBlockedPrefixes: [...EXTENDED_AD_HARD_BLOCKED_PREFIXES],
    allowedBannerHosts: [...ALLOWED_EXTENDED_BANNER_SCRIPT_HOSTS],
    allowedSmartLinkHosts: [...ALLOWED_EXTENDED_SMARTLINK_HOSTS],
    summary: {
      totalUnits: EXTENDED_AD_ENTRY_IDS.length,
      activeUnitsCount,
      disabledUnitsCount,
      emergencyDisabledCount,
    },
    analytics: {
      totalImpressions,
      totalLegitimateClicks,
      totalDuplicatesBlocked,
      todayImpressions: metricsState.dailyStats[todayKey]?.impressions ?? 0,
      todayClicks: metricsState.dailyStats[todayKey]?.clicks ?? 0,
      thisMonthImpressions: metricsState.monthlyStats[monthKey]?.impressions ?? 0,
      thisMonthClicks: metricsState.monthlyStats[monthKey]?.clicks ?? 0,
      byEntry: metricsState.byEntry,
      placementPerformance,
      dailySeries,
      monthlySeries,
      recentEvents: metricsState.recentEvents.slice(0, 40),
      updatedAt: metricsState.updatedAt,
      // Strict honesty fields: NEVER fabricate verified conversions or actual earnings
      verifiedConversions: null,
      confirmedRevenueUsd: null,
      networkApprovalStatus: 'unverified_external',
      honestyNoticeAr:
        'تنبيه شفافية: الأرقام المعروضة هنا تمثّل فقط مرات الظهور القابلة للقياس والنقرات المشروعة داخل DABERHA AI (تقديرات طرف أول). لا تُعدّ التحويلات المدفوعة أو الأرباح الفعلية أو حالة قبول الشبكة الإعلانية مؤكدة إلا من داخل لوحة التحكم الرسمية لمزوّد الإعلان.',
      honestyNoticeEn:
        'Transparency Notice: Numbers shown here reflect measurable first-party impressions and legitimate clicks logged on DABERHA AI only. Verified conversions, actual revenue, and network approval status can only be confirmed inside your official advertising network dashboard.',
    },
  };
}
