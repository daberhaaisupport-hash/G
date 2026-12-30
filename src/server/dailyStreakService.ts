import crypto from 'crypto';
import { and, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  adminLogs,
  dailyStreakAuditLogs,
  dailyStreakConfigs,
  dailyStreakRewardRequests,
  userDailyLoginDays,
  userDailyStreaks,
  userNotifications,
  users,
  walletGiftCardRedemptions,
  walletGiftCards,
} from '../db/schema.ts';
import {
  buildDailyStreakRequestsCsv,
  computeEffectiveStreak,
  DEFAULT_DAILY_STREAK_CONFIG,
  evaluateDailyLoginTransition,
  evaluateStreakRewardEligibility,
  formatServerDayKey,
  generateDailyStreakReferenceId,
  normalizeServerTimezone,
  sanitizeDailyStreakConfigPatch,
  SUPPORTED_SERVER_TIMEZONES,
  type DailyStreakConfigView,
  type DailyStreakRequestStatus,
} from '../utils/dailyStreakLogic.ts';
import {
  convertLocalAmountToUsdCents,
  generateGiftCardCode,
  normalizeWalletTikTokConfig,
} from '../utils/walletLogic.ts';
import {
  ensureWalletExchangeRatesSeeded,
  getCurrencyRateRecord,
  getWalletSystemConfig,
  listWalletCurrencies,
  type AdminActor,
} from './walletService.ts';

export class DailyStreakServiceError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    status = 400,
    code = 'DAILY_STREAK_ERROR',
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'DailyStreakServiceError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type DbExecutor = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

const CONFIG_KEY = 'default';
const ADVISORY_LOCK_LOGIN_NS = 78241;
const ADVISORY_LOCK_CLAIM_NS = 78242;
const ADVISORY_LOCK_ISSUE_NS = 78243;

// ============================================================
// 1. CONFIGURATION MANAGEMENT
// ============================================================

export async function getOrCreateDailyStreakConfig(executor: DbExecutor = db) {
  const [existing] = await executor
    .select()
    .from(dailyStreakConfigs)
    .where(eq(dailyStreakConfigs.configKey, CONFIG_KEY))
    .limit(1);

  if (existing) {
    return existing;
  }

  // Inherit the official TikTok handle/profile URL from Wallet System Config so there is a single source of truth
  const walletCfg = await getWalletSystemConfig().catch(() => null);
  const tiktok = normalizeWalletTikTokConfig(
    walletCfg?.tiktokHandle || DEFAULT_DAILY_STREAK_CONFIG.tiktokHandle,
    walletCfg?.tiktokProfileUrl || DEFAULT_DAILY_STREAK_CONFIG.tiktokProfileUrl
  );

  const now = new Date();
  const [inserted] = await executor
    .insert(dailyStreakConfigs)
    .values({
      configKey: CONFIG_KEY,
      isEnabled: DEFAULT_DAILY_STREAK_CONFIG.isEnabled,
      requiredDays: DEFAULT_DAILY_STREAK_CONFIG.requiredDays,
      rewardAmount: DEFAULT_DAILY_STREAK_CONFIG.rewardAmount,
      rewardCurrency: DEFAULT_DAILY_STREAK_CONFIG.rewardCurrency,
      giftCodeExpiryDays: DEFAULT_DAILY_STREAK_CONFIG.giftCodeExpiryDays,
      serverTimezone: DEFAULT_DAILY_STREAK_CONFIG.serverTimezone,
      tiktokHandle: tiktok.tiktokHandle,
      tiktokProfileUrl: tiktok.tiktokProfileUrl,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: dailyStreakConfigs.configKey })
    .returning();

  if (inserted) return inserted;

  const [reloaded] = await executor
    .select()
    .from(dailyStreakConfigs)
    .where(eq(dailyStreakConfigs.configKey, CONFIG_KEY))
    .limit(1);

  return reloaded!;
}

export async function adminUpdateDailyStreakConfig(
  admin: AdminActor,
  patch: {
    isEnabled?: boolean;
    requiredDays?: number;
    rewardAmount?: number | string;
    rewardCurrency?: string;
    giftCodeExpiryDays?: number;
    serverTimezone?: string;
    tiktokHandle?: string;
    tiktokProfileUrl?: string;
  }
) {
  await ensureWalletExchangeRatesSeeded();
  const validated = sanitizeDailyStreakConfigPatch(patch);
  if (!validated.ok) {
    throw new DailyStreakServiceError(validated.error, 400, 'INVALID_CONFIG');
  }

  const current = await getOrCreateDailyStreakConfig();
  const nextCurrency = validated.value.rewardCurrency ?? current.rewardCurrency;
  const rateRec = await getCurrencyRateRecord(nextCurrency);
  const nextAmountNum =
    validated.value.rewardAmountNum !== undefined
      ? validated.value.rewardAmountNum
      : Number(current.rewardAmount);
  const rewardUsdCents = convertLocalAmountToUsdCents(nextAmountNum, rateRec.ratePerUsd);

  if (rewardUsdCents <= 0) {
    throw new DailyStreakServiceError(
      'قيمة المكافأة المحوّلة يجب أن تكون أكبر من صفر.',
      400,
      'INVALID_REWARD_AMOUNT'
    );
  }

  const nextTikTok =
    patch.tiktokHandle !== undefined || patch.tiktokProfileUrl !== undefined
      ? normalizeWalletTikTokConfig(
          patch.tiktokHandle ?? current.tiktokHandle,
          patch.tiktokProfileUrl ?? current.tiktokProfileUrl
        )
      : {
          tiktokHandle: current.tiktokHandle,
          tiktokProfileUrl: current.tiktokProfileUrl,
        };

  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(dailyStreakConfigs)
      .set({
        isEnabled: validated.value.isEnabled ?? current.isEnabled,
        requiredDays: validated.value.requiredDays ?? current.requiredDays,
        rewardAmount: nextAmountNum.toFixed(rateRec.decimals),
        rewardCurrency: rateRec.code,
        giftCodeExpiryDays: validated.value.giftCodeExpiryDays ?? current.giftCodeExpiryDays,
        serverTimezone: validated.value.serverTimezone ?? current.serverTimezone,
        tiktokHandle: nextTikTok.tiktokHandle,
        tiktokProfileUrl: nextTikTok.tiktokProfileUrl,
        updatedByAdminId: admin.id,
        updatedByAdminEmail: admin.email,
        updatedAt: now,
      })
      .where(eq(dailyStreakConfigs.id, current.id))
      .returning();

    const summary = `Updated Daily Streak config: enabled=${row.isEnabled}, requiredDays=${row.requiredDays}, reward=${row.rewardAmount} ${row.rewardCurrency}, expiryDays=${row.giftCodeExpiryDays}, tz=${row.serverTimezone}`;

    await tx.insert(dailyStreakAuditLogs).values({
      eventType: 'CONFIG_UPDATED',
      actorUserId: admin.id,
      actorEmail: admin.email,
      actorRole: 'admin',
      ipAddress: admin.ipAddress || null,
      summary,
      metadataJson: JSON.stringify({
        before: {
          isEnabled: current.isEnabled,
          requiredDays: current.requiredDays,
          rewardAmount: current.rewardAmount,
          rewardCurrency: current.rewardCurrency,
          giftCodeExpiryDays: current.giftCodeExpiryDays,
          serverTimezone: current.serverTimezone,
          tiktokHandle: current.tiktokHandle,
        },
        after: {
          isEnabled: row.isEnabled,
          requiredDays: row.requiredDays,
          rewardAmount: row.rewardAmount,
          rewardCurrency: row.rewardCurrency,
          giftCodeExpiryDays: row.giftCodeExpiryDays,
          serverTimezone: row.serverTimezone,
          tiktokHandle: row.tiktokHandle,
        },
      }),
      createdAt: now,
    });

    await tx.insert(adminLogs).values({
      actorUserId: admin.id,
      actorEmail: admin.email,
      action: 'DAILY_STREAK_CONFIG_UPDATED',
      targetType: 'daily_streak_config',
      targetId: CONFIG_KEY,
      ipAddress: admin.ipAddress || null,
      severity: 'info',
      details: summary,
    });

    return row;
  });

  return updated;
}

// ============================================================
// 2. SERVER-SIDE VERIFIED DAILY LOGIN TRACKING
// ============================================================

/**
 * Records a verified server-side daily login for `userId` using ONLY authoritative server time
 * in the configured server timezone. Uses a PostgreSQL transaction-scoped advisory lock +
 * unique (user_id, login_day) constraint to guarantee atomic idempotency under concurrency.
 *
 * NEVER generates gift codes or credits wallet balance!
 */
export async function recordServerSideDailyLogin(
  userId: number,
  options?: {
    source?: 'login' | 'otp_verify' | 'server_session';
    ipAddress?: string | null;
    /** Internal-only override strictly for automated timezone/missed-day tests. NEVER exposed via HTTP. */
    serverNow?: Date;
  }
) {
  const now = options?.serverNow instanceof Date ? options.serverNow : new Date();
  const source = options?.source || 'server_session';
  const ipAddress = options?.ipAddress || null;

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_LOGIN_NS}, ${userId})`);

    const config = await getOrCreateDailyStreakConfig(tx);
    const serverTimezone = normalizeServerTimezone(config.serverTimezone);
    const todayDayKey = formatServerDayKey(now, serverTimezone);

    const [existing] = await tx
      .select()
      .from(userDailyStreaks)
      .where(eq(userDailyStreaks.userId, userId))
      .limit(1);

    const transition = evaluateDailyLoginTransition(
      existing
        ? {
            currentStreak: existing.currentStreak,
            longestStreak: existing.longestStreak,
            totalLoginDays: existing.totalLoginDays,
            streakCycleId: existing.streakCycleId,
            cycleStartDay: existing.cycleStartDay,
            lastLoginDay: existing.lastLoginDay,
          }
        : null,
      todayDayKey
    );

    if (!existing) {
      const [inserted] = await tx
        .insert(userDailyStreaks)
        .values({
          userId,
          currentStreak: transition.nextState.currentStreak,
          longestStreak: transition.nextState.longestStreak,
          totalLoginDays: transition.nextState.totalLoginDays,
          streakCycleId: transition.nextState.streakCycleId,
          cycleStartDay: transition.nextState.cycleStartDay,
          lastLoginDay: transition.nextState.lastLoginDay,
          lastLoginAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await tx
        .insert(userDailyLoginDays)
        .values({
          userId,
          loginDay: todayDayKey,
          timezoneUsed: serverTimezone,
          streakCountOnDay: transition.nextState.currentStreak,
          streakCycleId: transition.nextState.streakCycleId,
          source,
          ipAddress,
          createdAt: now,
        })
        .onConflictDoNothing({
          target: [userDailyLoginDays.userId, userDailyLoginDays.loginDay],
        });

      return {
        streak: inserted,
        todayDayKey,
        serverTimezone,
        recordedNewDay: true,
        resetOccurred: false,
      };
    }

    if (!transition.changed) {
      return {
        streak: existing,
        todayDayKey,
        serverTimezone,
        recordedNewDay: false,
        resetOccurred: false,
      };
    }

    const [updated] = await tx
      .update(userDailyStreaks)
      .set({
        currentStreak: transition.nextState.currentStreak,
        longestStreak: transition.nextState.longestStreak,
        totalLoginDays: transition.nextState.totalLoginDays,
        streakCycleId: transition.nextState.streakCycleId,
        cycleStartDay: transition.nextState.cycleStartDay,
        lastLoginDay: transition.nextState.lastLoginDay,
        lastLoginAt: now,
        updatedAt: now,
      })
      .where(eq(userDailyStreaks.id, existing.id))
      .returning();

    await tx
      .insert(userDailyLoginDays)
      .values({
        userId,
        loginDay: todayDayKey,
        timezoneUsed: serverTimezone,
        streakCountOnDay: transition.nextState.currentStreak,
        streakCycleId: transition.nextState.streakCycleId,
        source,
        ipAddress,
        createdAt: now,
      })
      .onConflictDoNothing({
        target: [userDailyLoginDays.userId, userDailyLoginDays.loginDay],
      });

    return {
      streak: updated,
      todayDayKey,
      serverTimezone,
      recordedNewDay: transition.recordedNewDay,
      resetOccurred: transition.resetOccurred,
    };
  });
}

/**
 * Returns safe public configuration metadata for guest users opening the mandatory Daily Streak screen.
 * NEVER exposes user records, streaks, or gift card codes.
 */
export async function getPublicDailyStreakConfig(options?: { serverNow?: Date }) {
  await ensureWalletExchangeRatesSeeded();
  const now = options?.serverNow instanceof Date ? options.serverNow : new Date();
  const config = await getOrCreateDailyStreakConfig();
  const serverTimezone = normalizeServerTimezone(config.serverTimezone);
  const todayDayKey = formatServerDayKey(now, serverTimezone);
  const rateRec = await getCurrencyRateRecord(config.rewardCurrency);
  const rewardUsdCents = convertLocalAmountToUsdCents(Number(config.rewardAmount), rateRec.ratePerUsd);
  const walletCfg = await getWalletSystemConfig().catch(() => null);

  return {
    isEnabled: config.isEnabled,
    requiredDays: config.requiredDays,
    rewardAmount: config.rewardAmount,
    rewardCurrency: config.rewardCurrency,
    rewardCurrencySymbol: rateRec.symbol,
    rewardUsdCents,
    giftCodeExpiryDays: config.giftCodeExpiryDays,
    serverTimezone,
    todayServerDay: todayDayKey,
    tiktokHandle: walletCfg?.tiktokHandle || config.tiktokHandle,
    tiktokProfileUrl: walletCfg?.tiktokProfileUrl || config.tiktokProfileUrl,
  };
}

/**
 * Performs an idempotent server-side daily check-in for the mandatory launch screen.
 * - First visit of the server day: records today's check-in & increments (or resets) streak.
 * - Repeat visits on the same server day: returns alreadyCheckedInToday=true, keeps the exact same
 *   streak number, and does NOT create another check-in row.
 */
export async function performDailyCheckInForUser(
  userId: number,
  options?: {
    ipAddress?: string | null;
    serverNow?: Date;
  }
) {
  const now = options?.serverNow instanceof Date ? options.serverNow : new Date();
  const checkInResult = await recordServerSideDailyLogin(userId, {
    source: 'server_session',
    ipAddress: options?.ipAddress || null,
    serverNow: now,
  });

  const summary = await getUserDailyStreakSummary(userId, {
    recordTodayLogin: false,
    serverNow: now,
  });

  return {
    checkIn: {
      recordedNewDay: checkInResult.recordedNewDay,
      alreadyCheckedInToday: !checkInResult.recordedNewDay,
      resetOccurred: checkInResult.resetOccurred,
      todayServerDay: checkInResult.todayDayKey,
      serverTimezone: checkInResult.serverTimezone,
    },
    summary,
  };
}

// ============================================================
// 3. USER DASHBOARD SUMMARY & CLAIM FLOW
// ============================================================

export async function getUserDailyStreakSummary(
  userId: number,
  options?: {
    recordTodayLogin?: boolean;
    source?: 'login' | 'otp_verify' | 'server_session';
    ipAddress?: string | null;
    serverNow?: Date;
  }
) {
  await ensureWalletExchangeRatesSeeded();
  const now = options?.serverNow instanceof Date ? options.serverNow : new Date();

  if (options?.recordTodayLogin !== false) {
    await recordServerSideDailyLogin(userId, {
      source: options?.source || 'server_session',
      ipAddress: options?.ipAddress || null,
      serverNow: now,
    });
  }

  const config = await getOrCreateDailyStreakConfig();
  const serverTimezone = normalizeServerTimezone(config.serverTimezone);
  const todayDayKey = formatServerDayKey(now, serverTimezone);
  const rateRec = await getCurrencyRateRecord(config.rewardCurrency);
  const rewardUsdCents = convertLocalAmountToUsdCents(Number(config.rewardAmount), rateRec.ratePerUsd);

  // Sync official TikTok handle with Wallet config if Wallet config was updated
  const walletCfg = await getWalletSystemConfig().catch(() => null);
  const effectiveTiktokHandle = walletCfg?.tiktokHandle || config.tiktokHandle;
  const effectiveTiktokUrl = walletCfg?.tiktokProfileUrl || config.tiktokProfileUrl;

  const [streakRow] = await db
    .select()
    .from(userDailyStreaks)
    .where(eq(userDailyStreaks.userId, userId))
    .limit(1);

  const effective = computeEffectiveStreak(
    streakRow
      ? { currentStreak: streakRow.currentStreak, lastLoginDay: streakRow.lastLoginDay }
      : null,
    todayDayKey
  );

  const rawRequests = await db
    .select({
      request: dailyStreakRewardRequests,
      giftCardCode: walletGiftCards.code,
      giftCardExpiresAt: walletGiftCards.expiresAt,
      giftCardRedeemedCount: walletGiftCards.redeemedCount,
      giftCardIsActive: walletGiftCards.isActive,
    })
    .from(dailyStreakRewardRequests)
    .leftJoin(walletGiftCards, eq(dailyStreakRewardRequests.giftCardId, walletGiftCards.id))
    .where(eq(dailyStreakRewardRequests.userId, userId))
    .orderBy(desc(dailyStreakRewardRequests.createdAt))
    .limit(25);

  // SECURITY: Never expose any gift code unless status is explicitly gift_code_issued or redeemed
  const history = rawRequests.map(({ request, giftCardCode, giftCardExpiresAt, giftCardRedeemedCount, giftCardIsActive }) => {
    const canRevealCode =
      request.userId === userId &&
      (request.status === 'gift_code_issued' || request.status === 'redeemed') &&
      Boolean(giftCardCode);

    return {
      id: request.id,
      referenceId: request.referenceId,
      streakCycleId: request.streakCycleId,
      streakDaysAchieved: request.streakDaysAchieved,
      requiredDaysSnapshot: request.requiredDaysSnapshot,
      cycleStartDay: request.cycleStartDay,
      qualifiedDay: request.qualifiedDay,
      rewardAmount: request.rewardAmount,
      rewardCurrency: request.rewardCurrency,
      rewardUsdCents: request.rewardUsdCents,
      status: request.status as DailyStreakRequestStatus,
      rejectionReason: request.rejectionReason,
      giftCardCode: canRevealCode ? giftCardCode : null,
      giftCardExpiresAt: canRevealCode ? giftCardExpiresAt : null,
      giftCardRedeemed: canRevealCode ? (giftCardRedeemedCount ?? 0) > 0 || request.status === 'redeemed' : false,
      giftCardIsActive: canRevealCode ? Boolean(giftCardIsActive) : false,
      reviewedAt: request.reviewedAt,
      giftCodeIssuedAt: request.giftCodeIssuedAt,
      redeemedAt: request.redeemedAt,
      createdAt: request.createdAt,
    };
  });

  const activeCycleId = streakRow?.streakCycleId ?? 1;
  const currentCycleRequest =
    !effective.isMissedWindowReset
      ? history.find((item) => item.streakCycleId === activeCycleId) || null
      : null;

  const eligibility = evaluateStreakRewardEligibility({
    isEnabled: config.isEnabled,
    effectiveCurrentStreak: effective.effectiveCurrentStreak,
    requiredDays: config.requiredDays,
    currentCycleRequestStatus: currentCycleRequest?.status ?? null,
  });

  const recentLoginDaysRows = await db
    .select({
      loginDay: userDailyLoginDays.loginDay,
      streakCountOnDay: userDailyLoginDays.streakCountOnDay,
      streakCycleId: userDailyLoginDays.streakCycleId,
    })
    .from(userDailyLoginDays)
    .where(eq(userDailyLoginDays.userId, userId))
    .orderBy(desc(userDailyLoginDays.loginDay))
    .limit(14);

  return {
    config: {
      isEnabled: config.isEnabled,
      requiredDays: config.requiredDays,
      rewardAmount: config.rewardAmount,
      rewardCurrency: config.rewardCurrency,
      rewardCurrencySymbol: rateRec.symbol,
      rewardUsdCents,
      giftCodeExpiryDays: config.giftCodeExpiryDays,
      serverTimezone,
      todayServerDay: todayDayKey,
      tiktokHandle: effectiveTiktokHandle,
      tiktokProfileUrl: effectiveTiktokUrl,
    },
    streak: {
      currentStreak: effective.effectiveCurrentStreak,
      longestStreak: streakRow?.longestStreak ?? 0,
      totalLoginDays: streakRow?.totalLoginDays ?? 0,
      streakCycleId: activeCycleId,
      cycleStartDay: streakRow?.cycleStartDay ?? todayDayKey,
      lastLoginDay: streakRow?.lastLoginDay ?? null,
      loggedInToday: effective.loggedInToday,
      isMissedWindowReset: effective.isMissedWindowReset,
    },
    eligibility,
    activeRequest: currentCycleRequest,
    recentLoginDays: recentLoginDaysRows,
    history,
  };
}

/**
 * Atomically submits a reward claim for the user's current qualifying streak cycle.
 *
 * STRICT RULES ENFORCED:
 * - Only allowed when system is enabled & server-verified streak >= requiredDays.
 * - One reward per qualifying streak (enforced by transaction advisory lock + UNIQUE(user_id, streak_cycle_id)).
 * - Idempotency key support for retry safety.
 * - NEVER generates a gift code automatically.
 * - NEVER issues wallet credit before admin approval & explicit gift card generation + user redemption.
 */
export async function claimDailyStreakRewardForUser(
  userId: number,
  options?: {
    idempotencyKey?: string | null;
    ipAddress?: string | null;
    serverNow?: Date;
  }
) {
  await ensureWalletExchangeRatesSeeded();
  const now = options?.serverNow instanceof Date ? options.serverNow : new Date();
  const ipAddress = options?.ipAddress || null;
  const rawClientIdemKey = String(options?.idempotencyKey || '')
    .trim()
    .slice(0, 120);

  // First ensure today's verified login is recorded atomically before claim evaluation
  await recordServerSideDailyLogin(userId, {
    source: 'server_session',
    ipAddress,
    serverNow: now,
  });

  return db.transaction(async (tx) => {
    // Serialize all concurrent claim attempts for this user
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_CLAIM_NS}, ${userId})`);

    const config = await getOrCreateDailyStreakConfig(tx);
    if (!config.isEnabled) {
      throw new DailyStreakServiceError(
        'نظام مكافآت الدخول اليومي المتتالي متوقف حالياً من قِبل الإدارة.',
        403,
        'DAILY_STREAK_DISABLED'
      );
    }

    const serverTimezone = normalizeServerTimezone(config.serverTimezone);
    const todayDayKey = formatServerDayKey(now, serverTimezone);

    // Check explicit client idempotency key replay for this same user
    if (rawClientIdemKey) {
      const scopedClientKey = `u${userId}:client:${rawClientIdemKey}`;
      const [replayed] = await tx
        .select()
        .from(dailyStreakRewardRequests)
        .where(
          and(
            eq(dailyStreakRewardRequests.userId, userId),
            eq(dailyStreakRewardRequests.idempotencyKey, scopedClientKey)
          )
        )
        .limit(1);

      if (replayed) {
        return {
          request: replayed,
          idempotentReplay: true,
        };
      }
    }

    const [streakRow] = await tx
      .select()
      .from(userDailyStreaks)
      .where(eq(userDailyStreaks.userId, userId))
      .limit(1);

    const effective = computeEffectiveStreak(
      streakRow
        ? { currentStreak: streakRow.currentStreak, lastLoginDay: streakRow.lastLoginDay }
        : null,
      todayDayKey
    );

    if (!streakRow || effective.isMissedWindowReset || effective.effectiveCurrentStreak < config.requiredDays) {
      const remaining = Math.max(0, config.requiredDays - effective.effectiveCurrentStreak);
      throw new DailyStreakServiceError(
        `لم تصل بعد إلى عدد أيام الدخول المتتالي المطلوبة (${effective.effectiveCurrentStreak}/${config.requiredDays}). يتبقى ${remaining} يوم.`,
        400,
        'STREAK_THRESHOLD_NOT_MET',
        {
          currentStreak: effective.effectiveCurrentStreak,
          requiredDays: config.requiredDays,
          remainingDays: remaining,
        }
      );
    }

    // Check existing claim for this qualifying streak cycle (strictly one reward per qualifying streak)
    const [existingCycleClaim] = await tx
      .select()
      .from(dailyStreakRewardRequests)
      .where(
        and(
          eq(dailyStreakRewardRequests.userId, userId),
          eq(dailyStreakRewardRequests.streakCycleId, streakRow.streakCycleId)
        )
      )
      .limit(1);

    if (existingCycleClaim) {
      throw new DailyStreakServiceError(
        `تم تقديم طلب مكافأة مسبقاً لهذه السلسلة برقم مرجعي ${existingCycleClaim.referenceId}. يُسمح بمكافأة واحدة فقط لكل سلسلة مؤهلة.`,
        409,
        'DUPLICATE_STREAK_CLAIM',
        {
          existingReferenceId: existingCycleClaim.referenceId,
          existingStatus: existingCycleClaim.status,
        }
      );
    }

    const rateRec = await getCurrencyRateRecord(config.rewardCurrency, tx);
    const rewardUsdCents = convertLocalAmountToUsdCents(Number(config.rewardAmount), rateRec.ratePerUsd);
    if (rewardUsdCents <= 0) {
      throw new DailyStreakServiceError(
        'إعداد قيمة المكافأة الحالي غير صالح. يرجى التواصل مع الإدارة.',
        500,
        'INVALID_REWARD_CONFIG'
      );
    }

    const [userRow] = await tx
      .select({ email: users.email, displayName: users.displayName })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const referenceId = generateDailyStreakReferenceId(todayDayKey, (size) =>
      crypto.randomBytes(size)
    );
    const finalIdempotencyKey = rawClientIdemKey
      ? `u${userId}:client:${rawClientIdemKey}`
      : `u${userId}:cycle:${streakRow.streakCycleId}`;

    const [created] = await tx
      .insert(dailyStreakRewardRequests)
      .values({
        referenceId,
        idempotencyKey: finalIdempotencyKey,
        userId,
        streakCycleId: streakRow.streakCycleId,
        streakDaysAchieved: effective.effectiveCurrentStreak,
        requiredDaysSnapshot: config.requiredDays,
        cycleStartDay: streakRow.cycleStartDay || todayDayKey,
        qualifiedDay: todayDayKey,
        rewardAmount: config.rewardAmount,
        rewardCurrency: rateRec.code,
        rewardUsdCents,
        giftCodeExpiryDaysSnapshot: config.giftCodeExpiryDays,
        status: 'pending_admin_review',
        giftCardId: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const walletCfg = await getWalletSystemConfig().catch(() => null);
    const tiktokHandle = walletCfg?.tiktokHandle || config.tiktokHandle;

    await tx.insert(dailyStreakAuditLogs).values({
      eventType: 'STREAK_CLAIMED',
      requestId: created.id,
      targetUserId: userId,
      actorUserId: userId,
      actorEmail: userRow?.email || null,
      actorRole: 'user',
      ipAddress,
      summary: `User claimed daily streak reward (${effective.effectiveCurrentStreak}/${config.requiredDays} days, cycle #${streakRow.streakCycleId}) -> ${referenceId}. Awaiting manual admin approval.`,
      metadataJson: JSON.stringify({
        referenceId,
        streakCycleId: streakRow.streakCycleId,
        streakDaysAchieved: effective.effectiveCurrentStreak,
        rewardAmount: config.rewardAmount,
        rewardCurrency: rateRec.code,
        rewardUsdCents,
      }),
      createdAt: now,
    });

    await tx.insert(userNotifications).values({
      userId,
      type: 'daily_streak_claimed',
      titleAr: 'تم استلام طلب مكافأة الدخول اليومي',
      bodyAr: `رقمك المرجعي هو ${referenceId}. يرجى التواصل مع حساب DABERHA AI الرسمي على TikTok (${tiktokHandle}) وإرسال الرقم المرجعي لمراجعة الطلب واعتماده من الإدارة.`,
      metadataJson: JSON.stringify({
        referenceId,
        tiktokHandle,
        status: 'pending_admin_review',
      }),
      isRead: false,
      createdAt: now,
    });

    return {
      request: created,
      idempotentReplay: false,
    };
  });
}

// ============================================================
// 4. ADMIN APPROVAL, EXPLICIT GIFT CARD ISSUANCE & WALLET SYNC
// ============================================================

/**
 * Step 1 (Admin Only): Explicitly approve or reject a Pending Admin Review request.
 * Approval transitions status to 'approved' ONLY — it NEVER generates a gift card or credits balance automatically.
 */
export async function adminReviewDailyStreakRequest(
  admin: AdminActor,
  requestId: number,
  params: {
    decision: 'approve' | 'reject';
    note?: string | null;
    rejectionReason?: string | null;
  }
) {
  const now = new Date();
  const cleanNote = String(params.note || '').trim().slice(0, 400) || null;
  const cleanReason = String(params.rejectionReason || '').trim().slice(0, 400) || null;

  if (params.decision === 'reject' && !cleanReason) {
    throw new DailyStreakServiceError(
      'يرجى ذكر سبب الرفض عند رفض طلب المكافأة.',
      400,
      'REJECTION_REASON_REQUIRED'
    );
  }

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_ISSUE_NS}, ${requestId})`);

    const [existing] = await tx
      .select()
      .from(dailyStreakRewardRequests)
      .where(eq(dailyStreakRewardRequests.id, requestId))
      .limit(1);

    if (!existing) {
      throw new DailyStreakServiceError('طلب المكافأة غير موجود.', 404, 'REQUEST_NOT_FOUND');
    }

    if (existing.status !== 'pending_admin_review') {
      throw new DailyStreakServiceError(
        `لا يمكن تعديل حالة الطلب لأن حالته الحالية هي (${existing.status}).`,
        409,
        'INVALID_STATE_TRANSITION',
        { currentStatus: existing.status }
      );
    }

    const nextStatus: DailyStreakRequestStatus =
      params.decision === 'approve' ? 'approved' : 'rejected';

    const [updated] = await tx
      .update(dailyStreakRewardRequests)
      .set({
        status: nextStatus,
        reviewedByAdminId: admin.id,
        reviewedByAdminEmail: admin.email,
        reviewedAt: now,
        adminNote: cleanNote,
        rejectionReason: nextStatus === 'rejected' ? cleanReason : null,
        updatedAt: now,
      })
      .where(
        and(
          eq(dailyStreakRewardRequests.id, requestId),
          eq(dailyStreakRewardRequests.status, 'pending_admin_review')
        )
      )
      .returning();

    if (!updated) {
      throw new DailyStreakServiceError(
        'تمت معالجة هذا الطلب للتو من قِبل مشرف آخر.',
        409,
        'CONCURRENT_REVIEW_CONFLICT'
      );
    }

    const eventType = nextStatus === 'approved' ? 'REQUEST_APPROVED' : 'REQUEST_REJECTED';
    const summary =
      nextStatus === 'approved'
        ? `Admin ${admin.email} explicitly approved ${updated.referenceId} (${updated.rewardAmount} ${updated.rewardCurrency}). Ready for explicit gift card generation.`
        : `Admin ${admin.email} rejected ${updated.referenceId}. Reason: ${cleanReason}`;

    await tx.insert(dailyStreakAuditLogs).values({
      eventType,
      requestId: updated.id,
      targetUserId: updated.userId,
      actorUserId: admin.id,
      actorEmail: admin.email,
      actorRole: 'admin',
      ipAddress: admin.ipAddress || null,
      summary,
      metadataJson: JSON.stringify({
        referenceId: updated.referenceId,
        decision: params.decision,
        adminNote: cleanNote,
        rejectionReason: cleanReason,
      }),
      createdAt: now,
    });

    await tx.insert(adminLogs).values({
      actorUserId: admin.id,
      actorEmail: admin.email,
      action:
        nextStatus === 'approved'
          ? 'DAILY_STREAK_REQUEST_APPROVED'
          : 'DAILY_STREAK_REQUEST_REJECTED',
      targetType: 'daily_streak_reward_request',
      targetId: updated.referenceId,
      ipAddress: admin.ipAddress || null,
      severity: nextStatus === 'approved' ? 'info' : 'warning',
      details: summary,
    });

    await tx.insert(userNotifications).values({
      userId: updated.userId,
      type:
        nextStatus === 'approved' ? 'daily_streak_approved' : 'daily_streak_rejected',
      titleAr:
        nextStatus === 'approved'
          ? 'تمت الموافقة على طلب مكافأة الدخول اليومي'
          : 'تم رفض طلب مكافأة الدخول اليومي',
      bodyAr:
        nextStatus === 'approved'
          ? `تمت الموافقة على طلبك المرجعي ${updated.referenceId}. ستقوم الإدارة بإصدار كود بطاقة الهدية الخاص بك قريباً.`
          : `تم رفض طلبك المرجعي ${updated.referenceId}. السبب: ${cleanReason}`,
      metadataJson: JSON.stringify({
        referenceId: updated.referenceId,
        status: nextStatus,
        rejectionReason: cleanReason,
      }),
      isRead: false,
      createdAt: now,
    });

    return updated;
  });
}

/**
 * Step 2 (Admin Only): Explicitly generates a single-use gift card in the EXISTING
 * `wallet_gift_cards` table ONLY AFTER the request has been explicitly approved (`status === 'approved'`).
 *
 * Atomic & idempotent: cannot issue twice even under concurrent admin clicks.
 * Wallet balance is STILL NOT credited until the user redeems the gift card in DABERHA Wallet.
 */
export async function adminIssueGiftCardForApprovedStreakRequest(
  admin: AdminActor,
  requestId: number
) {
  await ensureWalletExchangeRatesSeeded();
  const now = new Date();

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_ISSUE_NS}, ${requestId})`);

    const [existing] = await tx
      .select()
      .from(dailyStreakRewardRequests)
      .where(eq(dailyStreakRewardRequests.id, requestId))
      .limit(1);

    if (!existing) {
      throw new DailyStreakServiceError('طلب المكافأة غير موجود.', 404, 'REQUEST_NOT_FOUND');
    }

    if (existing.status === 'pending_admin_review') {
      throw new DailyStreakServiceError(
        'لا يمكن إنشاء بطاقة الهدية قبل اعتماد الطلب صراحةً من قِبل الإدارة أولاً.',
        409,
        'APPROVAL_REQUIRED_BEFORE_ISSUANCE'
      );
    }

    if (existing.status === 'rejected') {
      throw new DailyStreakServiceError(
        'لا يمكن إنشاء بطاقة هدية لطلب مرفوض.',
        409,
        'REQUEST_ALREADY_REJECTED'
      );
    }

    if (
      existing.status === 'gift_code_issued' ||
      existing.status === 'redeemed' ||
      existing.giftCardId !== null
    ) {
      throw new DailyStreakServiceError(
        'تم إصدار بطاقة هدية لهذا الطلب مسبقاً ولا يمكن إصدار كود مكرر.',
        409,
        'GIFT_CARD_ALREADY_ISSUED'
      );
    }

    if (existing.status !== 'approved') {
      throw new DailyStreakServiceError(
        `حالة الطلب الحالية (${existing.status}) لا تسمح بإصدار بطاقة هدية.`,
        409,
        'INVALID_STATE_FOR_ISSUANCE'
      );
    }

    const expiryDays = Math.max(1, Math.min(3650, existing.giftCodeExpiryDaysSnapshot || 30));
    const expiresAt = new Date(now.getTime() + expiryDays * 86_400_000);
    const batchCode = `STREAK-${now.toISOString().slice(0, 10).replace(/-/g, '')}`;

    // Generate cryptographically unique gift card code reusing DABERHA Wallet gift card format
    let generatedCode = '';
    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = generateGiftCardCode('gift', (size) => crypto.randomBytes(size));
      const [collision] = await tx
        .select({ id: walletGiftCards.id })
        .from(walletGiftCards)
        .where(eq(walletGiftCards.code, candidate))
        .limit(1);
      if (!collision) {
        generatedCode = candidate;
        break;
      }
    }

    if (!generatedCode) {
      throw new DailyStreakServiceError(
        'تعذّر توليد كود بطاقة هدية فريد، يرجى المحاولة مرة أخرى.',
        500,
        'CODE_GENERATION_FAILED'
      );
    }

    // REUSE existing wallet_gift_cards table — single-use balance gift card
    const [createdCard] = await tx
      .insert(walletGiftCards)
      .values({
        code: generatedCode,
        batchCode,
        cardCategory: 'gift',
        rewardType: 'balance',
        valueAmount: existing.rewardAmount,
        currency: existing.rewardCurrency,
        valueUsdCents: existing.rewardUsdCents,
        subscriptionTier: null,
        subscriptionDurationDays: null,
        maxRedemptions: 1,
        redeemedCount: 0,
        isActive: true,
        expiresAt,
        campaignLabel: `DAILY_STREAK:${existing.referenceId}`,
        createdByAdminId: admin.id,
        createdByAdminEmail: admin.email,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const [updatedRequest] = await tx
      .update(dailyStreakRewardRequests)
      .set({
        status: 'gift_code_issued',
        giftCardId: createdCard.id,
        giftCodeIssuedByAdminId: admin.id,
        giftCodeIssuedByAdminEmail: admin.email,
        giftCodeIssuedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(dailyStreakRewardRequests.id, existing.id),
          eq(dailyStreakRewardRequests.status, 'approved'),
          isNull(dailyStreakRewardRequests.giftCardId)
        )
      )
      .returning();

    if (!updatedRequest) {
      throw new DailyStreakServiceError(
        'تعارض متزامن أثناء إصدار بطاقة الهدية.',
        409,
        'CONCURRENT_ISSUANCE_CONFLICT'
      );
    }

    const summary = `Admin ${admin.email} generated single-use gift card ${createdCard.code} (${createdCard.valueAmount} ${createdCard.currency}, expires ${expiresAt.toISOString().slice(0, 10)}) for approved streak request ${updatedRequest.referenceId}.`;

    await tx.insert(dailyStreakAuditLogs).values({
      eventType: 'GIFT_CARD_ISSUED',
      requestId: updatedRequest.id,
      targetUserId: updatedRequest.userId,
      actorUserId: admin.id,
      actorEmail: admin.email,
      actorRole: 'admin',
      ipAddress: admin.ipAddress || null,
      summary,
      metadataJson: JSON.stringify({
        referenceId: updatedRequest.referenceId,
        giftCardId: createdCard.id,
        giftCardCode: createdCard.code,
        valueAmount: createdCard.valueAmount,
        currency: createdCard.currency,
        valueUsdCents: createdCard.valueUsdCents,
        expiresAt: expiresAt.toISOString(),
      }),
      createdAt: now,
    });

    await tx.insert(adminLogs).values({
      actorUserId: admin.id,
      actorEmail: admin.email,
      action: 'DAILY_STREAK_GIFT_CARD_ISSUED',
      targetType: 'daily_streak_reward_request',
      targetId: updatedRequest.referenceId,
      ipAddress: admin.ipAddress || null,
      severity: 'info',
      details: summary,
    });

    await tx.insert(userNotifications).values({
      userId: updatedRequest.userId,
      type: 'daily_streak_gift_issued',
      titleAr: 'تم إصدار بطاقة هدية مكافأة الدخول اليومي!',
      bodyAr: `تهانينا! تم إصدار بطاقة الهدية لطلبك ${updatedRequest.referenceId} بقيمة ${createdCard.valueAmount} ${createdCard.currency}. يمكنك عرض الكود واسترداده مباشرة في محفظة DABERHA WALLET من لوحة التحكم.`,
      metadataJson: JSON.stringify({
        referenceId: updatedRequest.referenceId,
        status: 'gift_code_issued',
      }),
      isRead: false,
      createdAt: now,
    });

    return {
      request: updatedRequest,
      giftCard: createdCard,
    };
  });
}

// ============================================================
// 5. ADMIN DASHBOARD QUERIES, AUDIT LOG & CSV EXPORT
// ============================================================

export async function adminGetDailyStreakOverview(options?: { serverNow?: Date }) {
  await ensureWalletExchangeRatesSeeded();
  const now = options?.serverNow instanceof Date ? options.serverNow : new Date();
  const config = await getOrCreateDailyStreakConfig();
  const serverTimezone = normalizeServerTimezone(config.serverTimezone);
  const todayDayKey = formatServerDayKey(now, serverTimezone);
  const currencies = await listWalletCurrencies({ includeDisabled: false });
  const rateRec = await getCurrencyRateRecord(config.rewardCurrency);
  const rewardUsdCents = convertLocalAmountToUsdCents(Number(config.rewardAmount), rateRec.ratePerUsd);

  const allRequests = await db
    .select({
      status: dailyStreakRewardRequests.status,
      rewardUsdCents: dailyStreakRewardRequests.rewardUsdCents,
    })
    .from(dailyStreakRewardRequests);

  const counts = {
    totalRequests: allRequests.length,
    pendingAdminReview: 0,
    approvedAwaitingCode: 0,
    giftCodeIssued: 0,
    redeemed: 0,
    rejected: 0,
    totalIssuedUsdCents: 0,
    totalRedeemedUsdCents: 0,
  };

  for (const r of allRequests) {
    if (r.status === 'pending_admin_review') counts.pendingAdminReview++;
    else if (r.status === 'approved') counts.approvedAwaitingCode++;
    else if (r.status === 'gift_code_issued') {
      counts.giftCodeIssued++;
      counts.totalIssuedUsdCents += r.rewardUsdCents;
    } else if (r.status === 'redeemed') {
      counts.redeemed++;
      counts.totalIssuedUsdCents += r.rewardUsdCents;
      counts.totalRedeemedUsdCents += r.rewardUsdCents;
    } else if (r.status === 'rejected') {
      counts.rejected++;
    }
  }

  const eligibleUsers = await adminListEligibleStreakUsers({ serverNow: now });

  return {
    config: {
      isEnabled: config.isEnabled,
      requiredDays: config.requiredDays,
      rewardAmount: config.rewardAmount,
      rewardCurrency: config.rewardCurrency,
      rewardCurrencySymbol: rateRec.symbol,
      rewardUsdCents,
      giftCodeExpiryDays: config.giftCodeExpiryDays,
      serverTimezone,
      todayServerDay: todayDayKey,
      tiktokHandle: config.tiktokHandle,
      tiktokProfileUrl: config.tiktokProfileUrl,
      updatedByAdminEmail: config.updatedByAdminEmail,
      updatedAt: config.updatedAt,
    },
    stats: {
      ...counts,
      eligibleUsersCount: eligibleUsers.length,
    },
    supportedTimezones: [...SUPPORTED_SERVER_TIMEZONES],
    currencies: currencies.map((c) => ({
      code: c.code,
      nameAr: c.nameAr,
      nameEn: c.nameEn,
      symbol: c.symbol,
      decimals: c.decimals,
      ratePerUsd: c.ratePerUsd,
    })),
  };
}

export async function adminListEligibleStreakUsers(options?: { serverNow?: Date }) {
  const now = options?.serverNow instanceof Date ? options.serverNow : new Date();
  const config = await getOrCreateDailyStreakConfig();
  const serverTimezone = normalizeServerTimezone(config.serverTimezone);
  const todayDayKey = formatServerDayKey(now, serverTimezone);

  const candidates = await db
    .select({
      streak: userDailyStreaks,
      userEmail: users.email,
      userDisplayName: users.displayName,
      userPlanTier: users.planTier,
    })
    .from(userDailyStreaks)
    .innerJoin(users, eq(userDailyStreaks.userId, users.id))
    .orderBy(desc(userDailyStreaks.currentStreak), desc(userDailyStreaks.updatedAt))
    .limit(500);

  if (candidates.length === 0) return [];

  const userIds = candidates.map((c) => c.streak.userId);
  const existingClaims = await db
    .select({
      userId: dailyStreakRewardRequests.userId,
      streakCycleId: dailyStreakRewardRequests.streakCycleId,
      status: dailyStreakRewardRequests.status,
      referenceId: dailyStreakRewardRequests.referenceId,
    })
    .from(dailyStreakRewardRequests)
    .where(inArray(dailyStreakRewardRequests.userId, userIds));

  const claimKeySet = new Set(existingClaims.map((c) => `${c.userId}:${c.streakCycleId}`));

  const eligible: Array<{
    userId: number;
    email: string;
    displayName: string;
    planTier: string;
    currentStreak: number;
    longestStreak: number;
    totalLoginDays: number;
    streakCycleId: number;
    cycleStartDay: string | null;
    lastLoginDay: string | null;
    requiredDays: number;
    loggedInToday: boolean;
  }> = [];

  for (const row of candidates) {
    const eff = computeEffectiveStreak(
      { currentStreak: row.streak.currentStreak, lastLoginDay: row.streak.lastLoginDay },
      todayDayKey
    );
    if (eff.isMissedWindowReset || eff.effectiveCurrentStreak < config.requiredDays) continue;
    if (claimKeySet.has(`${row.streak.userId}:${row.streak.streakCycleId}`)) continue;

    eligible.push({
      userId: row.streak.userId,
      email: row.userEmail,
      displayName: row.userDisplayName,
      planTier: row.userPlanTier,
      currentStreak: eff.effectiveCurrentStreak,
      longestStreak: row.streak.longestStreak,
      totalLoginDays: row.streak.totalLoginDays,
      streakCycleId: row.streak.streakCycleId,
      cycleStartDay: row.streak.cycleStartDay,
      lastLoginDay: row.streak.lastLoginDay,
      requiredDays: config.requiredDays,
      loggedInToday: eff.loggedInToday,
    });
  }

  return eligible;
}

export async function adminListDailyStreakRequests(filters?: {
  status?: string;
  search?: string;
  limit?: number;
}) {
  const limit = Math.max(1, Math.min(500, Math.floor(filters?.limit || 200)));
  const conditions = [];

  if (
    filters?.status &&
    ['pending_admin_review', 'approved', 'rejected', 'gift_code_issued', 'redeemed'].includes(
      filters.status
    )
  ) {
    conditions.push(eq(dailyStreakRewardRequests.status, filters.status));
  }

  const q = String(filters?.search || '').trim();
  if (q) {
    const pattern = `%${q}%`;
    conditions.push(
      or(
        ilike(dailyStreakRewardRequests.referenceId, pattern),
        ilike(users.email, pattern),
        ilike(users.displayName, pattern),
        ilike(walletGiftCards.code, pattern)
      )
    );
  }

  const rows = await db
    .select({
      request: dailyStreakRewardRequests,
      userEmail: users.email,
      userDisplayName: users.displayName,
      giftCardCode: walletGiftCards.code,
      giftCardExpiresAt: walletGiftCards.expiresAt,
      giftCardRedeemedCount: walletGiftCards.redeemedCount,
      giftCardIsActive: walletGiftCards.isActive,
    })
    .from(dailyStreakRewardRequests)
    .innerJoin(users, eq(dailyStreakRewardRequests.userId, users.id))
    .leftJoin(walletGiftCards, eq(dailyStreakRewardRequests.giftCardId, walletGiftCards.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(dailyStreakRewardRequests.createdAt))
    .limit(limit);

  return rows.map((row) => ({
    id: row.request.id,
    referenceId: row.request.referenceId,
    userId: row.request.userId,
    userEmail: row.userEmail,
    userDisplayName: row.userDisplayName,
    streakCycleId: row.request.streakCycleId,
    streakDaysAchieved: row.request.streakDaysAchieved,
    requiredDaysSnapshot: row.request.requiredDaysSnapshot,
    cycleStartDay: row.request.cycleStartDay,
    qualifiedDay: row.request.qualifiedDay,
    rewardAmount: row.request.rewardAmount,
    rewardCurrency: row.request.rewardCurrency,
    rewardUsdCents: row.request.rewardUsdCents,
    giftCodeExpiryDaysSnapshot: row.request.giftCodeExpiryDaysSnapshot,
    status: row.request.status as DailyStreakRequestStatus,
    reviewedByAdminEmail: row.request.reviewedByAdminEmail,
    reviewedAt: row.request.reviewedAt,
    adminNote: row.request.adminNote,
    rejectionReason: row.request.rejectionReason,
    giftCardId: row.request.giftCardId,
    giftCardCode: row.giftCardCode || null,
    giftCardExpiresAt: row.giftCardExpiresAt || null,
    giftCardRedeemed:
      (row.giftCardRedeemedCount ?? 0) > 0 || row.request.status === 'redeemed',
    giftCardIsActive: row.giftCardIsActive ?? false,
    giftCodeIssuedByAdminEmail: row.request.giftCodeIssuedByAdminEmail,
    giftCodeIssuedAt: row.request.giftCodeIssuedAt,
    redeemedAt: row.request.redeemedAt,
    createdAt: row.request.createdAt,
  }));
}

export async function adminListDailyStreakAuditLogs(filters?: {
  eventType?: string;
  limit?: number;
}) {
  const limit = Math.max(1, Math.min(300, Math.floor(filters?.limit || 120)));
  const conditions = [];
  if (filters?.eventType && filters.eventType !== 'all') {
    conditions.push(eq(dailyStreakAuditLogs.eventType, filters.eventType));
  }

  return db
    .select()
    .from(dailyStreakAuditLogs)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(dailyStreakAuditLogs.createdAt))
    .limit(limit);
}

export async function adminExportDailyStreakHistoryCsv(admin: AdminActor): Promise<string> {
  const rows = await adminListDailyStreakRequests({ limit: 500 });
  const now = new Date();

  await db.insert(dailyStreakAuditLogs).values({
    eventType: 'HISTORY_EXPORTED',
    actorUserId: admin.id,
    actorEmail: admin.email,
    actorRole: 'admin',
    ipAddress: admin.ipAddress || null,
    summary: `Admin ${admin.email} exported ${rows.length} daily streak reward records to CSV.`,
    metadataJson: JSON.stringify({ exportedRows: rows.length }),
    createdAt: now,
  });

  await db.insert(adminLogs).values({
    actorUserId: admin.id,
    actorEmail: admin.email,
    action: 'DAILY_STREAK_CSV_EXPORTED',
    targetType: 'daily_streak_reward_requests',
    targetId: 'csv_export',
    ipAddress: admin.ipAddress || null,
    severity: 'info',
    details: `Exported ${rows.length} daily streak reward rows to CSV.`,
  });

  return buildDailyStreakRequestsCsv(
    rows.map((r) => ({
      referenceId: r.referenceId,
      userEmail: r.userEmail,
      userDisplayName: r.userDisplayName,
      streakCycleId: r.streakCycleId,
      streakDaysAchieved: r.streakDaysAchieved,
      requiredDaysSnapshot: r.requiredDaysSnapshot,
      cycleStartDay: r.cycleStartDay,
      qualifiedDay: r.qualifiedDay,
      rewardAmount: r.rewardAmount,
      rewardCurrency: r.rewardCurrency,
      rewardUsdCents: r.rewardUsdCents,
      status: r.status,
      giftCardCode: r.giftCardCode,
      giftCardRedeemed: r.giftCardRedeemed,
      reviewedByAdminEmail: r.reviewedByAdminEmail,
      reviewedAt: r.reviewedAt ? new Date(r.reviewedAt).toISOString() : null,
      giftCodeIssuedByAdminEmail: r.giftCodeIssuedByAdminEmail,
      giftCodeIssuedAt: r.giftCodeIssuedAt ? new Date(r.giftCodeIssuedAt).toISOString() : null,
      redeemedAt: r.redeemedAt ? new Date(r.redeemedAt).toISOString() : null,
      rejectionReason: r.rejectionReason,
      createdAt: new Date(r.createdAt).toISOString(),
    }))
  );
}
