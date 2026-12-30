/**
 * DABERHA AI – Smart Link Advertising Backend Service
 *
 * Completely independent from Adsterra (`adsterraService.ts`).
 * Persists configuration & privacy-preserving click analytics in PostgreSQL `site_settings`:
 *  - `smartlink_advertising_config_v1`
 *  - `smartlink_advertising_metrics_v1`
 *
 * Security & privacy invariants:
 *  - Disabled by default (`enabled: false`) until explicitly activated by an admin.
 *  - Strict HTTPS URL validation (blocks javascript:, data:, http:, private/local hosts).
 *  - Server-side allowlist validation for eligible pages (never allows AI tools, chat, auth, payments, API Center, admin).
 *  - Ephemeral daily-salted SHA-256 fingerprint for duplicate click suppression (ZERO raw IP or PII persisted).
 *  - Never invents paid conversions or unverified advertising revenue.
 */

import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { siteSettings } from '../db/schema.ts';
import {
  SMARTLINK_ELIGIBLE_PAGE_IDS,
  SMARTLINK_ELIGIBLE_PAGE_OPTIONS,
  SMARTLINK_HARD_BLOCKED_PREFIXES,
  createDefaultSmartLinkConfig,
  createEmptySmartLinkAnalytics,
  getSmartLinkIntegrationStatus,
  isDuplicateClickWithinWindow,
  isSmartLinkHardBlockedRoute,
  isValidSmartLinkPageKey,
  sanitizeSmartLinkText,
  validateSmartLinkUrl,
  type SmartLinkAnalyticsSnapshot,
  type SmartLinkConfig,
  type SmartLinkInteractionRecord,
  type SmartLinkPageKey,
  type SmartLinkPublicRuntimeConfig,
} from '../utils/smartLinkPolicy.ts';
import { logSecurityEvent } from './security.ts';

const CONFIG_SETTING_KEY = 'smartlink_advertising_config_v1';
const METRICS_SETTING_KEY = 'smartlink_advertising_metrics_v1';

// Ephemeral in-memory salt rotated on restart; used ONLY for privacy-preserving
// duplicate-click suppression within a 60-second window. Never persisted.
const EPHEMERAL_DEDUP_SALT = crypto.randomBytes(32).toString('hex');
const DEDUP_WINDOW_MS = 60_000;
const recentClickFingerprints = new Map<string, number>();

let cachedConfig: SmartLinkConfig | null = null;
let cachedConfigLoadedAt = 0;
let metricsState: SmartLinkAnalyticsSnapshot = createEmptySmartLinkAnalytics();
let metricsLoadedFromDb = false;
let metricsFlushTimer: NodeJS.Timeout | null = null;

function mergeStoredConfigWithDefaults(raw: unknown): SmartLinkConfig {
  const defaults = createDefaultSmartLinkConfig();
  if (!raw || typeof raw !== 'object') return defaults;

  const obj = raw as Record<string, unknown>;
  const urlCheck =
    typeof obj.smartLinkUrl === 'string'
      ? validateSmartLinkUrl(obj.smartLinkUrl)
      : { valid: true, normalized: defaults.smartLinkUrl };

  const eligiblePages: SmartLinkPageKey[] = Array.isArray(obj.eligiblePages)
    ? Array.from(new Set(obj.eligiblePages.filter(isValidSmartLinkPageKey)))
    : defaults.eligiblePages;

  const emergencyDisabled =
    typeof obj.emergencyDisabled === 'boolean' ? obj.emergencyDisabled : defaults.emergencyDisabled;

  const enabled =
    !emergencyDisabled && typeof obj.enabled === 'boolean' ? obj.enabled : false;

  return {
    enabled,
    emergencyDisabled,
    smartLinkUrl: urlCheck.valid ? urlCheck.normalized : defaults.smartLinkUrl,
    eligiblePages,
    cooldownMinutes:
      typeof obj.cooldownMinutes === 'number' && Number.isFinite(obj.cooldownMinutes)
        ? Math.max(0, Math.min(1440, Math.floor(obj.cooldownMinutes)))
        : defaults.cooldownMinutes,
    maxClicksPerSession:
      typeof obj.maxClicksPerSession === 'number' && Number.isFinite(obj.maxClicksPerSession)
        ? Math.max(1, Math.min(20, Math.floor(obj.maxClicksPerSession)))
        : defaults.maxClicksPerSession,
    hideForPaidPlans:
      typeof obj.hideForPaidPlans === 'boolean' ? obj.hideForPaidPlans : defaults.hideForPaidPlans,
    allowOnAndroidTv:
      typeof obj.allowOnAndroidTv === 'boolean' ? obj.allowOnAndroidTv : defaults.allowOnAndroidTv,
    titleAr: sanitizeSmartLinkText(obj.titleAr, 90, defaults.titleAr),
    titleEn: sanitizeSmartLinkText(obj.titleEn, 90, defaults.titleEn),
    descriptionAr: sanitizeSmartLinkText(obj.descriptionAr, 220, defaults.descriptionAr),
    descriptionEn: sanitizeSmartLinkText(obj.descriptionEn, 220, defaults.descriptionEn),
    ctaLabelAr: sanitizeSmartLinkText(obj.ctaLabelAr, 48, defaults.ctaLabelAr),
    ctaLabelEn: sanitizeSmartLinkText(obj.ctaLabelEn, 48, defaults.ctaLabelEn),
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

export async function getSmartLinkConfig(forceRefresh = false): Promise<SmartLinkConfig> {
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
    console.error('Failed to read Smart Link config from site_settings:', err);
  }

  const defaults = createDefaultSmartLinkConfig();
  cachedConfig = defaults;
  cachedConfigLoadedAt = now;
  return defaults;
}

export interface UpdateSmartLinkConfigInput {
  enabled?: boolean;
  emergencyDisabled?: boolean;
  smartLinkUrl?: string;
  eligiblePages?: string[];
  cooldownMinutes?: number;
  maxClicksPerSession?: number;
  hideForPaidPlans?: boolean;
  allowOnAndroidTv?: boolean;
  titleAr?: string;
  titleEn?: string;
  descriptionAr?: string;
  descriptionEn?: string;
  ctaLabelAr?: string;
  ctaLabelEn?: string;
}

export async function updateSmartLinkConfig(
  input: UpdateSmartLinkConfigInput,
  actor: { userId: number; email: string; ipAddress: string }
): Promise<{ ok: true; config: SmartLinkConfig } | { ok: false; error: string }> {
  const current = await getSmartLinkConfig(true);
  const next: SmartLinkConfig = {
    ...current,
    eligiblePages: [...current.eligiblePages],
  };

  if (typeof input.smartLinkUrl === 'string') {
    const urlCheck = validateSmartLinkUrl(input.smartLinkUrl);
    if (!urlCheck.valid) {
      return {
        ok: false,
        error: `رابط Smart Link مرفوض أمنياً: ${urlCheck.reason}`,
      };
    }
    next.smartLinkUrl = urlCheck.normalized;
  }

  if (Array.isArray(input.eligiblePages)) {
    const invalidPages = input.eligiblePages.filter((p) => !isValidSmartLinkPageKey(p));
    if (invalidPages.length > 0) {
      return {
        ok: false,
        error: `تم رفض صفحات غير مسموح بها للعرض الإعلاني: ${sanitizeSmartLinkText(
          invalidPages.join(', '),
          80
        )}`,
      };
    }
    next.eligiblePages = Array.from(
      new Set(input.eligiblePages.filter(isValidSmartLinkPageKey))
    );
  }

  if (typeof input.cooldownMinutes === 'number' && Number.isFinite(input.cooldownMinutes)) {
    next.cooldownMinutes = Math.max(0, Math.min(1440, Math.floor(input.cooldownMinutes)));
  }

  if (typeof input.maxClicksPerSession === 'number' && Number.isFinite(input.maxClicksPerSession)) {
    next.maxClicksPerSession = Math.max(1, Math.min(20, Math.floor(input.maxClicksPerSession)));
  }

  if (typeof input.hideForPaidPlans === 'boolean') {
    next.hideForPaidPlans = input.hideForPaidPlans;
  }

  if (typeof input.allowOnAndroidTv === 'boolean') {
    next.allowOnAndroidTv = input.allowOnAndroidTv;
  }

  if (typeof input.titleAr === 'string') {
    next.titleAr = sanitizeSmartLinkText(input.titleAr, 90, current.titleAr);
  }
  if (typeof input.titleEn === 'string') {
    next.titleEn = sanitizeSmartLinkText(input.titleEn, 90, current.titleEn);
  }
  if (typeof input.descriptionAr === 'string') {
    next.descriptionAr = sanitizeSmartLinkText(input.descriptionAr, 220, current.descriptionAr);
  }
  if (typeof input.descriptionEn === 'string') {
    next.descriptionEn = sanitizeSmartLinkText(input.descriptionEn, 220, current.descriptionEn);
  }
  if (typeof input.ctaLabelAr === 'string') {
    next.ctaLabelAr = sanitizeSmartLinkText(input.ctaLabelAr, 48, current.ctaLabelAr);
  }
  if (typeof input.ctaLabelEn === 'string') {
    next.ctaLabelEn = sanitizeSmartLinkText(input.ctaLabelEn, 48, current.ctaLabelEn);
  }

  if (typeof input.emergencyDisabled === 'boolean') {
    next.emergencyDisabled = input.emergencyDisabled;
  }

  if (typeof input.enabled === 'boolean') {
    if (input.enabled) {
      if (next.emergencyDisabled) {
        return {
          ok: false,
          error: 'لا يمكن تفعيل Smart Link أثناء نشاط الإيقاف الطارئ. قم برفع الإيقاف الطارئ أولاً.',
        };
      }
      const check = validateSmartLinkUrl(next.smartLinkUrl);
      if (!check.valid) {
        return {
          ok: false,
          error: `لا يمكن تفعيل Smart Link قبل إدخال رابط HTTPS صالح وموثّق: ${check.reason}`,
        };
      }
      if (next.eligiblePages.length === 0) {
        return {
          ok: false,
          error: 'اختر صفحة مؤهلة واحدة على الأقل قبل تفعيل Smart Link.',
        };
      }
    }
    next.enabled = input.enabled;
  }

  if (next.emergencyDisabled) {
    next.enabled = false;
  }

  next.updatedAt = new Date().toISOString();
  next.updatedBy = actor.email;

  await persistSetting(CONFIG_SETTING_KEY, next);
  cachedConfig = next;
  cachedConfigLoadedAt = Date.now();

  await logSecurityEvent({
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: 'SMARTLINK_CONFIG_UPDATED',
    targetType: 'monetization',
    targetId: 'smartlink',
    ipAddress: actor.ipAddress,
    severity: next.enabled ? 'info' : 'info',
    details: `enabled=${next.enabled ? 'ON' : 'OFF'} | emergency=${next.emergencyDisabled ? 'ON' : 'OFF'} | pages=${next.eligiblePages.join(',')} | cooldown=${next.cooldownMinutes}m | maxSession=${next.maxClicksPerSession}`,
  });

  return { ok: true, config: next };
}

export async function triggerSmartLinkEmergencyDisable(actor: {
  userId: number;
  email: string;
  ipAddress: string;
  reason?: string;
}): Promise<SmartLinkConfig> {
  const current = await getSmartLinkConfig(true);
  const next: SmartLinkConfig = {
    ...current,
    enabled: false,
    emergencyDisabled: true,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.email,
  };

  await persistSetting(CONFIG_SETTING_KEY, next);
  cachedConfig = next;
  cachedConfigLoadedAt = Date.now();

  const cleanReason = sanitizeSmartLinkText(actor.reason || 'Admin emergency kill switch activated', 140);
  await logSecurityEvent({
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: 'SMARTLINK_EMERGENCY_DISABLED',
    targetType: 'monetization',
    targetId: 'smartlink',
    ipAddress: actor.ipAddress,
    severity: 'warning',
    details: cleanReason,
  });

  return next;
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
      const parsed = JSON.parse(rows[0].value) as Partial<SmartLinkAnalyticsSnapshot>;
      const base = createEmptySmartLinkAnalytics();
      base.totalLegitimateClicks =
        typeof parsed.totalLegitimateClicks === 'number' && Number.isFinite(parsed.totalLegitimateClicks)
          ? Math.max(0, Math.floor(parsed.totalLegitimateClicks))
          : 0;
      base.duplicateClicksBlocked =
        typeof parsed.duplicateClicksBlocked === 'number' && Number.isFinite(parsed.duplicateClicksBlocked)
          ? Math.max(0, Math.floor(parsed.duplicateClicksBlocked))
          : 0;
      if (parsed.clicksByPage && typeof parsed.clicksByPage === 'object') {
        for (const pageKey of SMARTLINK_ELIGIBLE_PAGE_IDS) {
          const val = (parsed.clicksByPage as Record<string, unknown>)[pageKey];
          if (typeof val === 'number' && Number.isFinite(val)) {
            base.clicksByPage[pageKey] = Math.max(0, Math.floor(val));
          }
        }
      }
      if (parsed.dailyStats && typeof parsed.dailyStats === 'object') {
        base.dailyStats = parsed.dailyStats;
      }
      if (parsed.monthlyStats && typeof parsed.monthlyStats === 'object') {
        base.monthlyStats = parsed.monthlyStats;
      }
      if (Array.isArray(parsed.recentInteractions)) {
        base.recentInteractions = parsed.recentInteractions.slice(0, 50);
      }
      base.lastClickAt = typeof parsed.lastClickAt === 'string' ? parsed.lastClickAt : null;
      base.updatedAt = typeof parsed.updatedAt === 'string' ? parsed.updatedAt : base.updatedAt;
      metricsState = base;
    }
  } catch (err) {
    console.error('Failed to load Smart Link analytics from site_settings:', err);
  }
}

function scheduleMetricsFlush(): void {
  if (metricsFlushTimer) return;
  metricsFlushTimer = setTimeout(() => {
    metricsFlushTimer = null;
    void persistSetting(METRICS_SETTING_KEY, metricsState).catch((err) => {
      console.error('Failed to flush Smart Link analytics:', err);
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

function buildPrivacyPreservingClickHash(params: {
  ipAddress: string;
  userAgent: string;
  pageKey: SmartLinkPageKey;
  dayKey: string;
}): string {
  return crypto
    .createHmac('sha256', EPHEMERAL_DEDUP_SALT)
    .update(`${params.dayKey}|${params.ipAddress}|${params.userAgent.slice(0, 80)}|${params.pageKey}`)
    .digest('hex');
}

function pruneFingerprintCache(nowMs: number): void {
  if (recentClickFingerprints.size < 500) return;
  for (const [k, ts] of recentClickFingerprints.entries()) {
    if (nowMs - ts > DEDUP_WINDOW_MS * 2) {
      recentClickFingerprints.delete(k);
    }
  }
}

export async function recordSmartLinkClick(params: {
  pageKey: SmartLinkPageKey;
  routePath: string;
  deviceType: SmartLinkInteractionRecord['deviceType'];
  ipAddress: string;
  userAgent: string;
}): Promise<{ ok: true; status: 'recorded' | 'duplicate_blocked' } | { ok: false; reason: string }> {
  const config = await getSmartLinkConfig();
  if (config.emergencyDisabled || !config.enabled) {
    return { ok: false, reason: 'integration_disabled' };
  }
  if (!config.eligiblePages.includes(params.pageKey)) {
    return { ok: false, reason: 'page_not_eligible' };
  }
  if (isSmartLinkHardBlockedRoute(params.routePath)) {
    return { ok: false, reason: 'protected_route_blocked' };
  }

  await ensureMetricsLoaded();

  const now = new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const dayKey = nowIso.slice(0, 10); // YYYY-MM-DD
  const monthKey = nowIso.slice(0, 7); // YYYY-MM

  pruneFingerprintCache(nowMs);
  const fingerprint = buildPrivacyPreservingClickHash({
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    pageKey: params.pageKey,
    dayKey,
  });

  const lastSeenMs = recentClickFingerprints.get(fingerprint);
  const isDuplicate = isDuplicateClickWithinWindow(lastSeenMs, nowMs, DEDUP_WINDOW_MS);

  if (!metricsState.dailyStats[dayKey]) {
    metricsState.dailyStats[dayKey] = { clicks: 0, duplicatesBlocked: 0 };
  }
  if (!metricsState.monthlyStats[monthKey]) {
    metricsState.monthlyStats[monthKey] = { clicks: 0, duplicatesBlocked: 0 };
  }

  const cleanRoute = sanitizeSmartLinkText(params.routePath || '/', 100, '/');
  const status: 'recorded' | 'duplicate_blocked' = isDuplicate ? 'duplicate_blocked' : 'recorded';

  if (isDuplicate) {
    metricsState.duplicateClicksBlocked += 1;
    metricsState.dailyStats[dayKey].duplicatesBlocked += 1;
    metricsState.monthlyStats[monthKey].duplicatesBlocked += 1;
  } else {
    recentClickFingerprints.set(fingerprint, nowMs);
    metricsState.totalLegitimateClicks += 1;
    metricsState.clicksByPage[params.pageKey] = (metricsState.clicksByPage[params.pageKey] || 0) + 1;
    metricsState.dailyStats[dayKey].clicks += 1;
    metricsState.monthlyStats[monthKey].clicks += 1;
    metricsState.lastClickAt = nowIso;
  }

  metricsState.recentInteractions.unshift({
    id: crypto.randomUUID(),
    pageKey: params.pageKey,
    routePath: cleanRoute,
    deviceType: params.deviceType,
    status,
    timestamp: nowIso,
  });
  if (metricsState.recentInteractions.length > 50) {
    metricsState.recentInteractions.length = 50;
  }

  pruneTimeSeries();
  metricsState.updatedAt = nowIso;
  scheduleMetricsFlush();

  return { ok: true, status };
}

export async function resetSmartLinkAnalytics(actor: {
  userId: number;
  email: string;
  ipAddress: string;
}): Promise<void> {
  await ensureMetricsLoaded();
  metricsState = createEmptySmartLinkAnalytics();
  recentClickFingerprints.clear();
  await persistSetting(METRICS_SETTING_KEY, metricsState);

  await logSecurityEvent({
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: 'SMARTLINK_ANALYTICS_RESET',
    targetType: 'monetization',
    targetId: 'smartlink',
    ipAddress: actor.ipAddress,
    severity: 'info',
    details: 'Cleared Smart Link outbound click analytics counters.',
  });
}

/**
 * Public sanitized runtime config.
 * Never exposes admin emails, audit data, or inactive destination URLs.
 */
export async function getPublicSmartLinkRuntimeConfig(
  userPlanTier?: string | null
): Promise<SmartLinkPublicRuntimeConfig> {
  const config = await getSmartLinkConfig();
  const status = getSmartLinkIntegrationStatus(config);
  const active = status === 'active';

  return {
    enabled: config.enabled,
    emergencyDisabled: config.emergencyDisabled,
    active,
    smartLinkUrl: active ? config.smartLinkUrl : '',
    eligiblePages: active ? config.eligiblePages : [],
    cooldownMinutes: config.cooldownMinutes,
    maxClicksPerSession: config.maxClicksPerSession,
    hideForPaidPlans: config.hideForPaidPlans,
    allowOnAndroidTv: config.allowOnAndroidTv,
    hardBlockedPrefixes: [...SMARTLINK_HARD_BLOCKED_PREFIXES],
    titleAr: config.titleAr,
    titleEn: config.titleEn,
    descriptionAr: config.descriptionAr,
    descriptionEn: config.descriptionEn,
    ctaLabelAr: config.ctaLabelAr,
    ctaLabelEn: config.ctaLabelEn,
    userPlanTier: (userPlanTier || 'free').toLowerCase(),
    updatedAt: config.updatedAt,
  };
}

/**
 * Strictly Admin-only overview with full config, status, and honest click analytics.
 */
export async function getAdminSmartLinkOverview() {
  const config = await getSmartLinkConfig(true);
  await ensureMetricsLoaded();
  const status = getSmartLinkIntegrationStatus(config);

  const dailySeries = Object.entries(metricsState.dailyStats)
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 30)
    .map(([date, row]) => ({ date, clicks: row.clicks, duplicatesBlocked: row.duplicatesBlocked }));

  const monthlySeries = Object.entries(metricsState.monthlyStats)
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 12)
    .map(([month, row]) => ({ month, clicks: row.clicks, duplicatesBlocked: row.duplicatesBlocked }));

  const todayKey = new Date().toISOString().slice(0, 10);
  const monthKey = todayKey.slice(0, 7);

  return {
    config,
    status,
    eligiblePageOptions: [...SMARTLINK_ELIGIBLE_PAGE_OPTIONS],
    hardBlockedPrefixes: [...SMARTLINK_HARD_BLOCKED_PREFIXES],
    analytics: {
      totalLegitimateClicks: metricsState.totalLegitimateClicks,
      duplicateClicksBlocked: metricsState.duplicateClicksBlocked,
      todayClicks: metricsState.dailyStats[todayKey]?.clicks ?? 0,
      thisMonthClicks: metricsState.monthlyStats[monthKey]?.clicks ?? 0,
      clicksByPage: metricsState.clicksByPage,
      dailySeries,
      monthlySeries,
      recentInteractions: metricsState.recentInteractions.slice(0, 30),
      lastClickAt: metricsState.lastClickAt,
      updatedAt: metricsState.updatedAt,
      // Strict honesty fields: DABERHA AI never invents conversions or confirmed revenue
      verifiedPaidConversions: null,
      confirmedRevenueUsd: null,
      revenueVerificationNoticeAr:
        'تُعرض هنا النقرات المشروعة المسجّلة داخل DABERHA AI فقط. التحويلات المدفوعة والأرباح الفعلية لا تُعدّ مؤكدة إلا عبر لوحة مزوّد الإعلان الرسمية.',
      revenueVerificationNoticeEn:
        'These figures represent legitimate outbound clicks recorded on DABERHA AI only. Verified paid conversions and actual earnings can only be confirmed inside your official advertising provider dashboard.',
    },
  };
}
