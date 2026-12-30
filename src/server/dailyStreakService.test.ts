import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  dailyStreakAuditLogs,
  dailyStreakConfigs,
  dailyStreakRewardRequests,
  userDailyLoginDays,
  users,
  walletGiftCards,
} from '../db/schema.ts';
import {
  adminExportDailyStreakHistoryCsv,
  adminGetDailyStreakOverview,
  adminIssueGiftCardForApprovedStreakRequest,
  adminListDailyStreakAuditLogs,
  adminListDailyStreakRequests,
  adminListEligibleStreakUsers,
  adminReviewDailyStreakRequest,
  adminUpdateDailyStreakConfig,
  claimDailyStreakRewardForUser,
  DailyStreakServiceError,
  getOrCreateDailyStreakConfig,
  getPublicDailyStreakConfig,
  getUserDailyStreakSummary,
  performDailyCheckInForUser,
  recordServerSideDailyLogin,
} from './dailyStreakService.ts';
import {
  getOrCreateUserWallet,
  redeemGiftCardForUser,
  WalletServiceError,
} from './walletService.ts';

test('DABERHA Daily Streak Rewards end-to-end atomic DB integration suite', async (t) => {
  const createdUserIds: number[] = [];
  const createdGiftCardIds: number[] = [];
  const createdRequestIds: number[] = [];

  // Snapshot existing config so we restore it cleanly after tests
  const originalConfig = await getOrCreateDailyStreakConfig();

  const createTempUser = async (role: 'user' | 'admin') => {
    const token = crypto.randomBytes(6).toString('hex');
    const [u] = await db
      .insert(users)
      .values({
        uid: `test-streak-${role}-${token}`,
        email: `test-streak-${role}-${token}@daberha-test.invalid`,
        displayName: `Streak Test ${role} ${token}`,
        role,
        planTier: 'free',
        isActive: true,
        emailVerified: true,
      })
      .returning();
    createdUserIds.push(u.id);
    return u;
  };

  t.after(async () => {
    // Restore original config cleanly
    await db
      .update(dailyStreakConfigs)
      .set({
        isEnabled: originalConfig.isEnabled,
        requiredDays: originalConfig.requiredDays,
        rewardAmount: originalConfig.rewardAmount,
        rewardCurrency: originalConfig.rewardCurrency,
        giftCodeExpiryDays: originalConfig.giftCodeExpiryDays,
        serverTimezone: originalConfig.serverTimezone,
        tiktokHandle: originalConfig.tiktokHandle,
        tiktokProfileUrl: originalConfig.tiktokProfileUrl,
        updatedAt: new Date(),
      })
      .where(eq(dailyStreakConfigs.id, originalConfig.id));

    if (createdRequestIds.length > 0) {
      await db
        .delete(dailyStreakAuditLogs)
        .where(inArray(dailyStreakAuditLogs.requestId, createdRequestIds));
    }
    if (createdUserIds.length > 0) {
      await db
        .delete(dailyStreakAuditLogs)
        .where(inArray(dailyStreakAuditLogs.targetUserId, createdUserIds));
      await db
        .delete(dailyStreakAuditLogs)
        .where(inArray(dailyStreakAuditLogs.actorUserId, createdUserIds));
    }
    if (createdGiftCardIds.length > 0) {
      await db
        .delete(walletGiftCards)
        .where(inArray(walletGiftCards.id, createdGiftCardIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
  });

  const adminUser = await createTempUser('admin');
  const mainUser = await createTempUser('user');
  const otherUser = await createTempUser('user');
  const adminActor = { id: adminUser.id, email: adminUser.email, ipAddress: '127.0.0.1' };

  // 1. Configure system for deterministic 3-day threshold in Asia/Baghdad (+03:00), $5 USD, 30d expiry
  await adminUpdateDailyStreakConfig(adminActor, {
    isEnabled: true,
    requiredDays: 3,
    rewardAmount: 5,
    rewardCurrency: 'USD',
    giftCodeExpiryDays: 30,
    serverTimezone: 'Asia/Baghdad',
  });

  // 2. Timezone boundary test: 2026-08-01 23:59:55 Asia/Baghdad (20:59:55Z) -> Day 1
  const day1Late = new Date('2026-08-01T20:59:55.000Z');
  const r1 = await recordServerSideDailyLogin(mainUser.id, { serverNow: day1Late });
  assert.equal(r1.todayDayKey, '2026-08-01');
  assert.equal(r1.streak.currentStreak, 1);

  // Same server day repeat login (2026-08-01 23:59:59 Baghdad = 20:59:59Z) -> idempotent no-op
  const r1Same = await recordServerSideDailyLogin(mainUser.id, {
    serverNow: new Date('2026-08-01T20:59:59.000Z'),
  });
  assert.equal(r1Same.recordedNewDay, false);
  assert.equal(r1Same.streak.currentStreak, 1);

  // 2 seconds later across Baghdad midnight -> 2026-08-02 00:00:01 Baghdad (21:00:01Z) -> Day 2!
  const day2Early = new Date('2026-08-01T21:00:01.000Z');
  const r2 = await recordServerSideDailyLogin(mainUser.id, { serverNow: day2Early });
  assert.equal(r2.todayDayKey, '2026-08-02');
  assert.equal(r2.streak.currentStreak, 2);

  // Cannot claim before threshold (2/3)
  await assert.rejects(
    () => claimDailyStreakRewardForUser(mainUser.id, { serverNow: day2Early }),
    (err: unknown) => err instanceof DailyStreakServiceError && err.code === 'STREAK_THRESHOLD_NOT_MET'
  );

  // 3. Missed full daily window test: skip 2026-08-03 completely, log in on 2026-08-04 -> RESET to 1, cycle #2!
  const day4AfterMiss = new Date('2026-08-04T10:00:00.000Z');
  const rReset = await recordServerSideDailyLogin(mainUser.id, { serverNow: day4AfterMiss });
  assert.equal(rReset.resetOccurred, true);
  assert.equal(rReset.streak.currentStreak, 1);
  assert.equal(rReset.streak.longestStreak, 2);
  assert.equal(rReset.streak.streakCycleId, 2);

  // Complete a full qualifying 3-day consecutive streak in cycle #2 (Aug 4, Aug 5, Aug 6)
  await recordServerSideDailyLogin(mainUser.id, { serverNow: new Date('2026-08-05T10:00:00.000Z') });
  const day6Now = new Date('2026-08-06T10:00:00.000Z');
  await recordServerSideDailyLogin(mainUser.id, { serverNow: day6Now });

  const eligibleSummary = await getUserDailyStreakSummary(mainUser.id, {
    recordTodayLogin: false,
    serverNow: day6Now,
  });
  assert.equal(eligibleSummary.streak.currentStreak, 3);
  assert.equal(eligibleSummary.eligibility.displayStatus, 'eligible');
  assert.equal(eligibleSummary.eligibility.canClaim, true);
  assert.equal(eligibleSummary.eligibility.remainingDays, 0);

  // Admin Eligible Users list includes mainUser
  const eligibleUsers = await adminListEligibleStreakUsers({ serverNow: day6Now });
  assert.ok(eligibleUsers.some((u) => u.userId === mainUser.id));

  // Verify zero wallet balance & zero auto gift cards before claim
  const walletBefore = await getOrCreateUserWallet(mainUser.id);
  assert.equal(walletBefore.balanceUsdCents, 0);

  // 4. CONCURRENT CLAIM STORM (5 parallel requests): strictly ONE request created, others blocked!
  const stormResults = await Promise.allSettled([
    claimDailyStreakRewardForUser(mainUser.id, { serverNow: day6Now }),
    claimDailyStreakRewardForUser(mainUser.id, { serverNow: day6Now }),
    claimDailyStreakRewardForUser(mainUser.id, { serverNow: day6Now }),
    claimDailyStreakRewardForUser(mainUser.id, { serverNow: day6Now }),
    claimDailyStreakRewardForUser(mainUser.id, { serverNow: day6Now }),
  ]);

  const fulfilled = stormResults.filter((r) => r.status === 'fulfilled');
  const rejected = stormResults.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1, 'Exactly 1 concurrent claim must succeed');
  assert.equal(rejected.length, 4, 'All 4 duplicate concurrent claims must be rejected');

  const claimRes = (fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof claimDailyStreakRewardForUser>>>).value;
  createdRequestIds.push(claimRes.request.id);
  assert.equal(claimRes.request.status, 'pending_admin_review');
  assert.equal(claimRes.request.giftCardId, null);
  assert.ok(claimRes.request.referenceId.startsWith('DSR-20260806-'));

  // Even on Day 7 of the SAME qualifying streak cycle, duplicate claim is STILL blocked (one reward per qualifying streak)
  const day7Now = new Date('2026-08-07T10:00:00.000Z');
  await assert.rejects(
    () => claimDailyStreakRewardForUser(mainUser.id, { serverNow: day7Now }),
    (err: unknown) => err instanceof DailyStreakServiceError && err.code === 'DUPLICATE_STREAK_CLAIM'
  );

  // User summary shows Pending Admin Review and NEVER exposes any gift card code
  const pendingSummary = await getUserDailyStreakSummary(mainUser.id, {
    recordTodayLogin: false,
    serverNow: day6Now,
  });
  assert.equal(pendingSummary.eligibility.displayStatus, 'pending_admin_review');
  assert.equal(pendingSummary.activeRequest?.giftCardCode, null);

  // 5. Admin CANNOT generate a gift card before explicit approval!
  await assert.rejects(
    () => adminIssueGiftCardForApprovedStreakRequest(adminActor, claimRes.request.id),
    (err: unknown) =>
      err instanceof DailyStreakServiceError && err.code === 'APPROVAL_REQUIRED_BEFORE_ISSUANCE'
  );

  // 6. Admin explicitly approves -> status becomes 'approved', STILL zero gift card & zero wallet balance!
  const approvedReq = await adminReviewDailyStreakRequest(adminActor, claimRes.request.id, {
    decision: 'approve',
    note: 'Verified TikTok message with reference ID',
  });
  assert.equal(approvedReq.status, 'approved');
  assert.equal(approvedReq.giftCardId, null);

  const walletAfterApprove = await getOrCreateUserWallet(mainUser.id);
  assert.equal(walletAfterApprove.balanceUsdCents, 0, 'Wallet must NOT be credited on approval');

  // 7. Admin explicitly generates gift card -> concurrent double-issue must create ONLY ONE card!
  const issueStorm = await Promise.allSettled([
    adminIssueGiftCardForApprovedStreakRequest(adminActor, claimRes.request.id),
    adminIssueGiftCardForApprovedStreakRequest(adminActor, claimRes.request.id),
  ]);
  const issueSuccess = issueStorm.filter((r) => r.status === 'fulfilled');
  assert.equal(issueSuccess.length, 1, 'Exactly one gift card must be generated per approved request');

  const issued = (issueSuccess[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof adminIssueGiftCardForApprovedStreakRequest>>>).value;
  createdGiftCardIds.push(issued.giftCard.id);
  assert.equal(issued.request.status, 'gift_code_issued');
  assert.equal(issued.giftCard.maxRedemptions, 1);
  assert.equal(issued.giftCard.valueUsdCents, 500);

  // Owner now sees issued gift code; otherUser CANNOT see it and CANNOT redeem it!
  const issuedSummary = await getUserDailyStreakSummary(mainUser.id, {
    recordTodayLogin: false,
    serverNow: day6Now,
  });
  assert.equal(issuedSummary.eligibility.displayStatus, 'gift_code_issued');
  assert.equal(issuedSummary.activeRequest?.giftCardCode, issued.giftCard.code);

  const otherSummary = await getUserDailyStreakSummary(otherUser.id, {
    recordTodayLogin: false,
    serverNow: day6Now,
  });
  assert.equal(otherSummary.history.length, 0);

  await assert.rejects(
    () => redeemGiftCardForUser(otherUser.id, issued.giftCard.code),
    (err: unknown) => err instanceof WalletServiceError && err.code === 'STREAK_GIFT_CARD_USER_MISMATCH'
  );

  // 8. Owner redeems via EXISTING DABERHA Wallet gift card redemption -> wallet credited + status becomes 'redeemed'!
  const redeemed = await redeemGiftCardForUser(mainUser.id, issued.giftCard.code);
  assert.equal(redeemed.wallet.balanceUsdCents, 500);

  const redeemedSummary = await getUserDailyStreakSummary(mainUser.id, {
    recordTodayLogin: false,
    serverNow: day6Now,
  });
  assert.equal(redeemedSummary.eligibility.displayStatus, 'redeemed');
  assert.equal(redeemedSummary.activeRequest?.status, 'redeemed');
  assert.equal(redeemedSummary.activeRequest?.giftCardRedeemed, true);

  // Duplicate redemption of same gift card fails
  await assert.rejects(() => redeemGiftCardForUser(mainUser.id, issued.giftCard.code));

  // 9. Admin overview, requests list, audit log & CSV export all reflect full lifecycle
  const overview = await adminGetDailyStreakOverview({ serverNow: day6Now });
  assert.ok(overview.stats.redeemed >= 1);

  const reqList = await adminListDailyStreakRequests({ search: claimRes.request.referenceId });
  assert.equal(reqList.length, 1);
  assert.equal(reqList[0].giftCardCode, issued.giftCard.code);
  assert.equal(reqList[0].status, 'redeemed');

  const logs = await adminListDailyStreakAuditLogs({ limit: 50 });
  const eventTypes = new Set(logs.filter((l) => l.requestId === claimRes.request.id).map((l) => l.eventType));
  assert.ok(eventTypes.has('STREAK_CLAIMED'));
  assert.ok(eventTypes.has('REQUEST_APPROVED'));
  assert.ok(eventTypes.has('GIFT_CARD_ISSUED'));
  assert.ok(eventTypes.has('GIFT_CARD_REDEEMED'));

  const csv = await adminExportDailyStreakHistoryCsv(adminActor);
  assert.ok(csv.includes(claimRes.request.referenceId));
  assert.ok(csv.includes(issued.giftCard.code));

  // 10. Mandatory Daily Streak Launch Screen check-in rules:
  //     - First open today records check-in (recordedNewDay=true, alreadyCheckedInToday=false)
  //     - Subsequent / concurrent opens on the SAME day return alreadyCheckedInToday=true,
  //       keep the exact same streak number, and NEVER create duplicate check-in rows!
  const repeatUser = await createTempUser('user');
  const launchDay = new Date('2026-09-15T10:00:00.000Z');
  const firstOpen = await performDailyCheckInForUser(repeatUser.id, { serverNow: launchDay });
  assert.equal(firstOpen.checkIn.recordedNewDay, true);
  assert.equal(firstOpen.checkIn.alreadyCheckedInToday, false);
  assert.equal(firstOpen.summary.streak.currentStreak, 1);

  const sameDayReopens = await Promise.all([
    performDailyCheckInForUser(repeatUser.id, { serverNow: new Date('2026-09-15T12:00:00.000Z') }),
    performDailyCheckInForUser(repeatUser.id, { serverNow: new Date('2026-09-15T14:00:00.000Z') }),
    performDailyCheckInForUser(repeatUser.id, { serverNow: new Date('2026-09-15T17:59:59.000Z') }),
  ]);
  for (const reopen of sameDayReopens) {
    assert.equal(reopen.checkIn.recordedNewDay, false);
    assert.equal(reopen.checkIn.alreadyCheckedInToday, true);
    assert.equal(reopen.summary.streak.currentStreak, 1);
    assert.equal(reopen.summary.streak.totalLoginDays, 1);
  }

  const loginRows = await db
    .select()
    .from(userDailyLoginDays)
    .where(eq(userDailyLoginDays.userId, repeatUser.id));
  assert.equal(loginRows.length, 1, 'Must never create more than 1 check-in record on the same day');

  // Public guest config exposes only safe policy fields (no user data / no gift codes)
  const publicCfg = await getPublicDailyStreakConfig({ serverNow: launchDay });
  assert.equal(publicCfg.requiredDays, 3);
  assert.equal(publicCfg.rewardCurrency, 'USD');
  assert.equal('giftCardCode' in (publicCfg as unknown as Record<string, unknown>), false);
});
