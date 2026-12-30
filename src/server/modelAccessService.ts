/**
 * DABERHA AI — Central AI Model Permissions & Unified Quota Service
 *
 * Single backend enforcement layer shared by:
 * - Website Chat, Tools, Agents & Free AI
 * - Android APK WebView
 * - Developer API Center (/api/v1/*)
 * - Admin Panel -> AI Model Permissions Management
 *
 * Persists admin-editable permissions in `site_settings` (`ai_model_permissions_v1`)
 * and synchronizes plan daily/API limits with existing `subscription_plans` and `api_plan_limits`
 * without altering or deleting any existing user/subscription/payment records.
 */

import { and, eq, gte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  apiPlanLimits,
  siteSettings,
  subscriptionPlans,
  usageLogs,
} from '../db/schema.ts';
import {
  AUTH_REQUIRED_AI_MESSAGE_AR,
  createDefaultCentralModelPermissionsConfig,
  evaluateModelAccess,
  mergeCentralModelPermissionsConfig,
  normalizePolicyTier,
  POLICY_PLAN_TIERS,
  SUBSCRIPTION_EXPIRED_MESSAGE_AR,
  type CentralModelPermissionsConfig,
  type PolicyPlanTier,
} from '../utils/modelAccessPolicy.ts';
import type { AuthRequest } from './authMiddleware.ts';
import { isGeminiConfigured } from './gemini.ts';
import { isGroqConfigured } from './groq.ts';
import { isNvidiaConfigured } from './nvidia.ts';
import { isOpenRouterConfigured } from './openrouter.ts';
import {
  getUserEffectiveEntitlement,
  invalidateUserEntitlementCaches,
  type EffectiveEntitlement,
} from './payments/subscriptionService.ts';

const SETTINGS_KEY = 'ai_model_permissions_v1';

let cachedConfig: { data: CentralModelPermissionsConfig; fetchedAtMs: number } | null = null;
const CONFIG_CACHE_TTL_MS = 15_000;

// Unified per-user RPM sliding window + in-flight concurrency guard (prevents multi-session bypass)
const userRpmWindow = new Map<number, number[]>();
const userInFlightCount = new Map<number, number>();
const MAX_CONCURRENT_AI_PER_USER = 4;

export function invalidateModelPermissionsCache(): void {
  cachedConfig = null;
}

export function getLiveProviderAvailabilityMap(): Record<
  'auto' | 'gemini' | 'groq' | 'openrouter' | 'nvidia' | 'anthropic',
  boolean
> {
  const gemini = isGeminiConfigured();
  const groq = isGroqConfigured();
  const openrouter = isOpenRouterConfigured();
  const nvidia = isNvidiaConfigured();
  const anthropic = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const auto = gemini || groq || openrouter;
  return { auto, gemini, groq, openrouter, nvidia, anthropic };
}

export async function getCentralModelPermissionsConfig(
  forceRefresh = false
): Promise<CentralModelPermissionsConfig> {
  const now = Date.now();
  if (!forceRefresh && cachedConfig && now - cachedConfig.fetchedAtMs < CONFIG_CACHE_TTL_MS) {
    return cachedConfig.data;
  }

  const base = createDefaultCentralModelPermissionsConfig();

  try {
    const [settingRows, planRows, apiLimitRows] = await Promise.all([
      db.select().from(siteSettings).where(eq(siteSettings.key, SETTINGS_KEY)).limit(1),
      db.select().from(subscriptionPlans),
      db.select().from(apiPlanLimits),
    ]);

    // Sync default limits from existing DB subscription_plans & api_plan_limits first (non-destructive)
    for (const row of planRows) {
      const tier = normalizePolicyTier(row.tierKey);
      if (row.dailyRequestLimit > 0) {
        base.planLimits[tier].dailyMessages = row.dailyRequestLimit;
      }
    }
    for (const row of apiLimitRows) {
      const tier = normalizePolicyTier(row.planTier);
      if (row.dailyRequestLimit > 0) {
        base.planLimits[tier].apiDailyLimit = row.dailyRequestLimit;
      }
      if (row.rpmLimit > 0) {
        base.planLimits[tier].apiRpmLimit = row.rpmLimit;
      }
    }

    let merged = base;
    if (settingRows[0]?.value) {
      try {
        const parsed = JSON.parse(settingRows[0].value);
        merged = mergeCentralModelPermissionsConfig(parsed, base);
      } catch {
        merged = base;
      }
    }

    cachedConfig = { data: merged, fetchedAtMs: now };
    return merged;
  } catch (err) {
    console.error('[ModelAccessService] Failed to load config, using safe defaults:', err);
    return base;
  }
}

export async function saveCentralModelPermissionsConfig(
  incoming: unknown
): Promise<CentralModelPermissionsConfig> {
  const current = await getCentralModelPermissionsConfig(true);
  const next = mergeCentralModelPermissionsConfig(incoming, current);
  next.updatedAtIso = new Date().toISOString();

  await db
    .insert(siteSettings)
    .values({
      key: SETTINGS_KEY,
      value: JSON.stringify(next),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: {
        value: JSON.stringify(next),
        updatedAt: new Date(),
      },
    });

  // Keep existing subscription_plans & api_plan_limits daily/RPM caps aligned (non-destructive UPDATE only)
  for (const tier of POLICY_PLAN_TIERS) {
    const lim = next.planLimits[tier];
    try {
      await db
        .update(subscriptionPlans)
        .set({ dailyRequestLimit: lim.dailyMessages, updatedAt: new Date() })
        .where(eq(subscriptionPlans.tierKey, tier));
    } catch {
      // Non-fatal if tier row absent
    }
    try {
      await db
        .update(apiPlanLimits)
        .set({
          dailyRequestLimit: lim.apiDailyLimit,
          rpmLimit: lim.apiRpmLimit,
          updatedAt: new Date(),
        })
        .where(eq(apiPlanLimits.planTier, tier));
    } catch {
      // Non-fatal if api_plan_limits row absent
    }
  }

  cachedConfig = { data: next, fetchedAtMs: Date.now() };
  return next;
}

export function checkUnifiedUserRpm(
  userId: number,
  rpmLimit: number
): { allowed: boolean; retryAfterSec: number; remaining: number } {
  const safeLimit = Math.max(1, Math.min(600, Math.floor(rpmLimit)));
  const now = Date.now();
  const cutoff = now - 60_000;
  const timestamps = (userRpmWindow.get(userId) || []).filter((ts) => ts > cutoff);
  if (timestamps.length >= safeLimit) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000));
    userRpmWindow.set(userId, timestamps);
    return { allowed: false, retryAfterSec, remaining: 0 };
  }
  timestamps.push(now);
  userRpmWindow.set(userId, timestamps);
  if (userRpmWindow.size > 5000) {
    for (const [uid, arr] of userRpmWindow.entries()) {
      if (arr.length === 0 || arr[arr.length - 1] < cutoff) userRpmWindow.delete(uid);
    }
  }
  return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, safeLimit - timestamps.length) };
}

export function acquireUserAiConcurrencySlot(userId: number): {
  allowed: boolean;
  release: () => void;
} {
  const current = userInFlightCount.get(userId) ?? 0;
  if (current >= MAX_CONCURRENT_AI_PER_USER) {
    return { allowed: false, release: () => {} };
  }
  userInFlightCount.set(userId, current + 1);
  let released = false;
  return {
    allowed: true,
    release: () => {
      if (released) return;
      released = true;
      const nowCount = userInFlightCount.get(userId) ?? 1;
      if (nowCount <= 1) userInFlightCount.delete(userId);
      else userInFlightCount.set(userId, nowCount - 1);
    },
  };
}

export interface UnifiedAiGuardSuccess {
  ok: true;
  effectiveTier: PolicyPlanTier;
  entitlement: EffectiveEntitlement;
  config: CentralModelPermissionsConfig;
  usedToday: number;
  dailyLimit: number;
  remainingToday: number;
  usedThisMonth: number;
  monthlyLimit: number;
  isExpired: boolean;
  releaseConcurrency: () => void;
}

export interface UnifiedAiGuardFailure {
  ok: false;
  httpStatus: number;
  code: string;
  error: string;
  upgradeRequired?: boolean;
  requiredMinTier?: PolicyPlanTier | null;
  retryAfterSec?: number;
  isExpired?: boolean;
}

/**
 * Unified server-side AI execution guard:
 * 1. Verifies authenticated active user (HTTP 401 for guests).
 * 2. Resolves real DB subscription & auto-downgrades expired subscriptions to Free.
 * 3. Evaluates requested model(s) / mode(s) against Admin Model Permissions.
 * 4. Enforces unified per-user RPM, daily limit, monthly limit, and concurrency guard.
 */
export async function enforceUnifiedAiAccess(params: {
  req: AuthRequest;
  modelIds: string[];
  checkProviderAvailability?: boolean;
}): Promise<UnifiedAiGuardSuccess | UnifiedAiGuardFailure> {
  const user = params.req.dbUser;
  if (!user) {
    return {
      ok: false,
      httpStatus: 401,
      code: 'AUTH_REQUIRED',
      error: AUTH_REQUIRED_AI_MESSAGE_AR,
    };
  }

  if (!user.isActive) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'ACCOUNT_SUSPENDED',
      error: 'حسابك موقوف حالياً من قِبل الإدارة. يرجى التواصل مع الدعم الفني.',
    };
  }

  const [entitlement, config] = await Promise.all([
    getUserEffectiveEntitlement(user.id, user.planTier),
    getCentralModelPermissionsConfig(),
  ]);

  const effectiveTier = normalizePolicyTier(entitlement.effectiveTier);
  user.planTier = effectiveTier;

  const providerMap = getLiveProviderAvailabilityMap();

  for (const rawModelId of params.modelIds) {
    if (!rawModelId) continue;
    const entryMatch = config.models.find(
      (m) => m.id.toLowerCase() === rawModelId.trim().toLowerCase()
    );
    const providerAvailable =
      params.checkProviderAvailability && entryMatch
        ? providerMap[entryMatch.provider]
        : true;

    const evaluation = evaluateModelAccess({
      config,
      modelId: rawModelId,
      effectiveTier,
      providerAvailable,
    });
    if (!evaluation.allowed) {
      return {
        ok: false,
        httpStatus: evaluation.httpStatus,
        code: evaluation.reasonCode.toUpperCase(),
        error:
          entitlement.isExpired && evaluation.upgradeRequired
            ? `${evaluation.messageAr} ${SUBSCRIPTION_EXPIRED_MESSAGE_AR}`
            : evaluation.messageAr,
        upgradeRequired: evaluation.upgradeRequired,
        requiredMinTier: evaluation.requiredMinTier,
        isExpired: entitlement.isExpired,
      };
    }
  }

  const limits = config.planLimits[effectiveTier];
  const dailyLimit = Math.max(
    1,
    limits.dailyMessages || entitlement.planRow?.dailyRequestLimit || 25
  );

  // Unified RPM check across all sessions/devices of this user
  const rpm = checkUnifiedUserRpm(user.id, limits.rpmLimit);
  if (!rpm.allowed) {
    return {
      ok: false,
      httpStatus: 429,
      code: 'RPM_LIMIT_EXCEEDED',
      error: `تم تجاوز الحد المسموح من الطلبات في الدقيقة لباقتك (${limits.rpmLimit} طلب/دقيقة). يرجى الانتظار ${rpm.retryAfterSec} ثانية.`,
      retryAfterSec: rpm.retryAfterSec,
    };
  }

  // Real DB daily + monthly counts (authoritative across website, APK, and multiple tabs/sessions)
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const startOfMonth = new Date(startOfDay.getFullYear(), startOfDay.getMonth(), 1);

  const [[dayRow], [monthRow]] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(usageLogs)
      .where(
        and(
          eq(usageLogs.userId, user.id),
          eq(usageLogs.status, 'success'),
          gte(usageLogs.createdAt, startOfDay)
        )
      ),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(usageLogs)
      .where(
        and(
          eq(usageLogs.userId, user.id),
          eq(usageLogs.status, 'success'),
          gte(usageLogs.createdAt, startOfMonth)
        )
      ),
  ]);

  const usedToday = dayRow?.count ?? 0;
  const usedThisMonth = monthRow?.count ?? 0;

  if (usedToday >= dailyLimit) {
    return {
      ok: false,
      httpStatus: 429,
      code: 'DAILY_QUOTA_EXCEEDED',
      error: `وصلت إلى الحد اليومي لباقتك (${dailyLimit} رسالة/يوم). يمكنك ترقية اشتراكك من صفحة الباقات.`,
      upgradeRequired: effectiveTier !== 'ultra',
      isExpired: entitlement.isExpired,
    };
  }

  if (usedThisMonth >= limits.monthlyLimit) {
    return {
      ok: false,
      httpStatus: 429,
      code: 'MONTHLY_QUOTA_EXCEEDED',
      error: `وصلت إلى الحد الشهري لباقتك (${limits.monthlyLimit} طلب/شهر). يرجى الترقية من صفحة الاشتراكات.`,
      upgradeRequired: effectiveTier !== 'ultra',
      isExpired: entitlement.isExpired,
    };
  }

  const slot = acquireUserAiConcurrencySlot(user.id);
  if (!slot.allowed) {
    return {
      ok: false,
      httpStatus: 429,
      code: 'CONCURRENT_LIMIT_EXCEEDED',
      error: 'يوجد عدد كبير من الطلبات المتزامنة قيد التنفيذ لحسابك. يرجى انتظار اكتمال الطلب الحالي.',
      retryAfterSec: 3,
    };
  }

  return {
    ok: true,
    effectiveTier,
    entitlement,
    config,
    usedToday,
    dailyLimit,
    remainingToday: Math.max(0, dailyLimit - usedToday),
    usedThisMonth,
    monthlyLimit: limits.monthlyLimit,
    isExpired: entitlement.isExpired,
    releaseConcurrency: slot.release,
  };
}

/**
 * Builds a complete, honest client-safe model catalog & user entitlement snapshot
 * for Website, Android APK, and Admin Panel.
 */
export async function getUserModelCatalogSnapshot(params: {
  userId?: number | null;
  fallbackPlanTier?: string | null;
}) {
  const config = await getCentralModelPermissionsConfig();
  const providerAvailability = getLiveProviderAvailabilityMap();

  let effectiveTier: PolicyPlanTier = 'free';
  let isExpired = false;
  let expiresAtIso: string | null = null;
  let subscriptionStatus = 'guest';
  let usedToday = 0;

  if (params.userId) {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const [ent, [dayRow]] = await Promise.all([
      getUserEffectiveEntitlement(params.userId, params.fallbackPlanTier || 'free'),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(usageLogs)
        .where(
          and(
            eq(usageLogs.userId, params.userId),
            eq(usageLogs.status, 'success'),
            gte(usageLogs.createdAt, startOfDay)
          )
        ),
    ]);
    effectiveTier = normalizePolicyTier(ent.effectiveTier);
    isExpired = ent.isExpired;
    expiresAtIso = ent.subscription?.expiresAt ? ent.subscription.expiresAt.toISOString() : null;
    subscriptionStatus = ent.subscription?.status || (effectiveTier === 'free' ? 'free' : 'active');
    usedToday = dayRow?.count ?? 0;
  }

  const limits = config.planLimits[effectiveTier];
  const models = config.models.map((entry) => {
    const providerOnline = providerAvailability[entry.provider];
    const evalRes = evaluateModelAccess({
      config,
      modelId: entry.id,
      effectiveTier,
      providerAvailable: providerOnline,
    });
    return {
      ...entry,
      providerOnline,
      accessibleForUser: evalRes.allowed,
      lockedForUser: !evalRes.allowed && evalRes.upgradeRequired,
      requiredMinTier: evalRes.requiredMinTier,
      unavailableReasonAr: evalRes.allowed ? null : evalRes.messageAr,
    };
  });

  return {
    effectiveTier,
    isAuthenticated: Boolean(params.userId),
    isExpired,
    expiredNoticeAr: isExpired ? SUBSCRIPTION_EXPIRED_MESSAGE_AR : null,
    subscriptionStatus,
    expiresAt: expiresAtIso,
    limits,
    usage: {
      usedToday,
      dailyLimit: limits.dailyMessages,
      remainingToday: Math.max(0, limits.dailyMessages - usedToday),
    },
    providerAvailability,
    models,
    updatedAtIso: config.updatedAtIso,
  };
}

export { invalidateUserEntitlementCaches };
