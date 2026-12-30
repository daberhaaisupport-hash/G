import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  addDaysToDayKey,
  buildDailyStreakRequestsCsv,
  computeEffectiveStreak,
  diffDayKeys,
  evaluateDailyLoginTransition,
  evaluateStreakRewardEligibility,
  formatServerDayKey,
  generateDailyStreakReferenceId,
  isValidDailyStreakReferenceId,
  normalizeServerTimezone,
  sanitizeDailyStreakConfigPatch,
} from './dailyStreakLogic';

test('server timezone day-window boundary switches cleanly at midnight in Asia/Baghdad (+03:00)', () => {
  // 2026-06-10 20:59:59 UTC == 2026-06-10 23:59:59 Asia/Baghdad
  const beforeMidnightBaghdad = new Date('2026-06-10T20:59:59.000Z');
  // 2026-06-10 21:00:01 UTC == 2026-06-11 00:00:01 Asia/Baghdad
  const afterMidnightBaghdad = new Date('2026-06-10T21:00:01.000Z');

  assert.equal(formatServerDayKey(beforeMidnightBaghdad, 'Asia/Baghdad'), '2026-06-10');
  assert.equal(formatServerDayKey(afterMidnightBaghdad, 'Asia/Baghdad'), '2026-06-11');

  // Same two UTC instants are BOTH 2026-06-10 in UTC!
  assert.equal(formatServerDayKey(beforeMidnightBaghdad, 'UTC'), '2026-06-10');
  assert.equal(formatServerDayKey(afterMidnightBaghdad, 'UTC'), '2026-06-10');

  // Invalid timezone falls back safely to Asia/Baghdad
  assert.equal(normalizeServerTimezone('Mars/Olympus'), 'Asia/Baghdad');
});

test('calendar day arithmetic handles leap years and month boundaries without DST drift', () => {
  assert.equal(diffDayKeys('2026-02-28', '2026-03-01'), 1);
  assert.equal(diffDayKeys('2024-02-28', '2024-03-01'), 2);
  assert.equal(addDaysToDayKey('2026-12-31', 1), '2027-01-01');
  assert.equal(addDaysToDayKey('2026-03-01', -1), '2026-02-28');
});

test('consecutive daily logins increment streak, same-day logins are idempotent, and missing a full window resets streak', () => {
  // Day 1
  const d1 = evaluateDailyLoginTransition(null, '2026-06-10');
  assert.equal(d1.changed, true);
  assert.equal(d1.recordedNewDay, true);
  assert.equal(d1.resetOccurred, false);
  assert.equal(d1.nextState.currentStreak, 1);
  assert.equal(d1.nextState.streakCycleId, 1);
  assert.equal(d1.nextState.cycleStartDay, '2026-06-10');

  // Same day repeat login -> idempotent no-op
  const d1Repeat = evaluateDailyLoginTransition(d1.nextState, '2026-06-10');
  assert.equal(d1Repeat.changed, false);
  assert.equal(d1Repeat.recordedNewDay, false);
  assert.equal(d1Repeat.nextState.currentStreak, 1);
  assert.equal(d1Repeat.nextState.totalLoginDays, 1);

  // Day 2 consecutive
  const d2 = evaluateDailyLoginTransition(d1.nextState, '2026-06-11');
  assert.equal(d2.changed, true);
  assert.equal(d2.resetOccurred, false);
  assert.equal(d2.nextState.currentStreak, 2);
  assert.equal(d2.nextState.longestStreak, 2);
  assert.equal(d2.nextState.streakCycleId, 1);

  // Day 3 consecutive
  const d3 = evaluateDailyLoginTransition(d2.nextState, '2026-06-12');
  assert.equal(d3.nextState.currentStreak, 3);
  assert.equal(d3.nextState.longestStreak, 3);
  assert.equal(d3.nextState.streakCycleId, 1);

  // Missed full day (2026-06-13 skipped, returns on 2026-06-14) -> RESET!
  const missed = evaluateDailyLoginTransition(d3.nextState, '2026-06-14');
  assert.equal(missed.changed, true);
  assert.equal(missed.resetOccurred, true);
  assert.equal(missed.nextState.currentStreak, 1);
  assert.equal(missed.nextState.longestStreak, 3);
  assert.equal(missed.nextState.streakCycleId, 2);
  assert.equal(missed.nextState.cycleStartDay, '2026-06-14');
  assert.equal(missed.nextState.totalLoginDays, 4);

  // Past timestamp (clock skew) never regresses state
  const past = evaluateDailyLoginTransition(missed.nextState, '2026-06-12');
  assert.equal(past.changed, false);
  assert.equal(past.nextState.currentStreak, 1);
  assert.equal(past.nextState.streakCycleId, 2);
});

test('computeEffectiveStreak returns 0 on read when a full daily window was missed', () => {
  const activeToday = computeEffectiveStreak({ currentStreak: 5, lastLoginDay: '2026-06-10' }, '2026-06-10');
  assert.equal(activeToday.effectiveCurrentStreak, 5);
  assert.equal(activeToday.loggedInToday, true);
  assert.equal(activeToday.isMissedWindowReset, false);

  const activeYesterday = computeEffectiveStreak({ currentStreak: 5, lastLoginDay: '2026-06-10' }, '2026-06-11');
  assert.equal(activeYesterday.effectiveCurrentStreak, 5);
  assert.equal(activeYesterday.loggedInToday, false);
  assert.equal(activeYesterday.isMissedWindowReset, false);

  const missedWindow = computeEffectiveStreak({ currentStreak: 5, lastLoginDay: '2026-06-10' }, '2026-06-12');
  assert.equal(missedWindow.effectiveCurrentStreak, 0);
  assert.equal(missedWindow.isMissedWindowReset, true);
});

test('eligibility evaluation enforces threshold, disabled toggle, and one reward per streak cycle', () => {
  const inProgress = evaluateStreakRewardEligibility({
    isEnabled: true,
    effectiveCurrentStreak: 4,
    requiredDays: 7,
    currentCycleRequestStatus: null,
  });
  assert.equal(inProgress.displayStatus, 'in_progress');
  assert.equal(inProgress.canClaim, false);
  assert.equal(inProgress.remainingDays, 3);
  assert.equal(inProgress.progressPercent, 57);

  const eligible = evaluateStreakRewardEligibility({
    isEnabled: true,
    effectiveCurrentStreak: 7,
    requiredDays: 7,
    currentCycleRequestStatus: null,
  });
  assert.equal(eligible.displayStatus, 'eligible');
  assert.equal(eligible.canClaim, true);
  assert.equal(eligible.remainingDays, 0);
  assert.equal(eligible.progressPercent, 100);

  const alreadyClaimed = evaluateStreakRewardEligibility({
    isEnabled: true,
    effectiveCurrentStreak: 9,
    requiredDays: 7,
    currentCycleRequestStatus: 'pending_admin_review',
  });
  assert.equal(alreadyClaimed.displayStatus, 'pending_admin_review');
  assert.equal(alreadyClaimed.canClaim, false);

  const disabled = evaluateStreakRewardEligibility({
    isEnabled: false,
    effectiveCurrentStreak: 10,
    requiredDays: 7,
    currentCycleRequestStatus: null,
  });
  assert.equal(disabled.displayStatus, 'disabled');
  assert.equal(disabled.canClaim, false);
});

test('reference IDs, config validation, and CSV formula injection protection work properly', () => {
  const ref = generateDailyStreakReferenceId('2026-12-27', (n) => crypto.randomBytes(n));
  assert.equal(isValidDailyStreakReferenceId(ref), true);
  assert.equal(ref.startsWith('DSR-20261227-'), true);

  assert.equal(sanitizeDailyStreakConfigPatch({ requiredDays: 0 }).ok, false);
  assert.equal(sanitizeDailyStreakConfigPatch({ rewardAmount: -5 }).ok, false);
  assert.equal(sanitizeDailyStreakConfigPatch({ rewardCurrency: 'BAD1' }).ok, false);
  assert.equal(sanitizeDailyStreakConfigPatch({ serverTimezone: 'Invalid/Zone' }).ok, false);
  assert.equal(
    sanitizeDailyStreakConfigPatch({
      isEnabled: true,
      requiredDays: 10,
      rewardAmount: 15,
      rewardCurrency: 'usd',
      giftCodeExpiryDays: 45,
      serverTimezone: 'Asia/Baghdad',
    }).ok,
    true
  );

  const csv = buildDailyStreakRequestsCsv([
    {
      referenceId: 'DSR-20261227-ABC123',
      userEmail: '=CMD|calc',
      userDisplayName: '+Malicious,Name',
      streakCycleId: 1,
      streakDaysAchieved: 7,
      requiredDaysSnapshot: 7,
      cycleStartDay: '2026-12-21',
      qualifiedDay: '2026-12-27',
      rewardAmount: '5.00',
      rewardCurrency: 'USD',
      rewardUsdCents: 500,
      status: 'gift_code_issued',
      giftCardCode: 'DBR-GIFT-AAAA-BBBB',
      giftCardRedeemed: false,
      reviewedByAdminEmail: 'admin@daberha.ai',
      reviewedAt: '2026-12-27T10:00:00.000Z',
      giftCodeIssuedByAdminEmail: 'admin@daberha.ai',
      giftCodeIssuedAt: '2026-12-27T10:05:00.000Z',
      redeemedAt: null,
      rejectionReason: null,
      createdAt: '2026-12-27T09:00:00.000Z',
    },
  ]);

  assert.ok(csv.includes("'=CMD|calc"));
  assert.ok(csv.includes("\"'"+'+Malicious,Name"'));
});
