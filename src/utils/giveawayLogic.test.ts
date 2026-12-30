import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFrozenSnapshotCanonicalString,
  computeCountdownParts,
  computeGiveawayPrizeWindow,
  computeStrictRegistrationCutoffMs,
  computeVirtualizedWheelTargetStep,
  computeWheelTargetRotationDeg,
  evaluateGiveawayEntryEligibility,
  formatGiveawayEntryCode,
  isRegistrationClosedAt,
  isRegistrationOpenAt,
  MAX_VISIBLE_WHEEL_WEDGES,
  OFFICIAL_GIVEAWAY_DRAW_ISO,
  OFFICIAL_GIVEAWAY_END_ISO,
  OFFICIAL_GIVEAWAY_HARD_CUTOFF_ISO,
  OFFICIAL_GIVEAWAY_PRIZE_DAYS,
  OFFICIAL_GIVEAWAY_START_ISO,
  resolveGiveawayStatus,
  resolveVirtualizedWheelIndex,
  resolveWheelSliceIndexAtRotation,
  sanitizePublicDisplayName,
  sanitizePublicParticipant,
  type GiveawayTimingRecord,
} from './giveawayLogic.ts';

function makeOfficialGiveaway(overrides: Partial<GiveawayTimingRecord> = {}): GiveawayTimingRecord {
  return {
    registrationStartsAt: OFFICIAL_GIVEAWAY_START_ISO, // 2026-12-11 12:00:00 Baghdad
    registrationEndsAt: OFFICIAL_GIVEAWAY_END_ISO, // 2026-12-17 23:59:59 Baghdad
    drawScheduledAt: OFFICIAL_GIVEAWAY_DRAW_ISO, // 2026-12-18 20:00:00 Baghdad
    registrationManuallyClosed: false,
    entriesFrozenAt: null,
    status: 'scheduled',
    winnerEntryId: null,
    ...overrides,
  };
}

describe('DABERHA AI MEGA GIVEAWAY 2026 — Asia/Baghdad Schedule & Boundaries', () => {
  it('blocks registration 1 second before opening (2026-12-11 11:59:59 Baghdad)', () => {
    const giveaway = makeOfficialGiveaway();
    const oneSecBeforeOpen = new Date('2026-12-11T08:59:59.000Z'); // 11:59:59 Baghdad
    assert.equal(isRegistrationOpenAt(giveaway, oneSecBeforeOpen), false);

    const status = resolveGiveawayStatus(giveaway, oneSecBeforeOpen);
    assert.equal(status.status, 'not_started');
    assert.equal(status.labelAr, 'التسجيل لم يبدأ');
    assert.equal(status.countdownMode, 'to_start');

    const eligibility = evaluateGiveawayEntryEligibility({
      giveaway,
      user: { id: 1, isActive: true, emailVerified: true },
      hasExistingEntry: false,
      now: oneSecBeforeOpen,
    });
    assert.equal(eligibility.canEnter, false);
    assert.equal(eligibility.reason, 'not_started');
  });

  it('opens registration at exact start time (2026-12-11 12:00:00 Baghdad)', () => {
    const giveaway = makeOfficialGiveaway();
    const exactStart = new Date('2026-12-11T09:00:00.000Z'); // 12:00:00 Baghdad
    assert.equal(isRegistrationOpenAt(giveaway, exactStart), true);

    const status = resolveGiveawayStatus(giveaway, exactStart);
    assert.equal(status.status, 'open');
    assert.equal(status.labelAr, 'التسجيل مفتوح');
    assert.equal(status.countdownMode, 'to_end');

    const eligibility = evaluateGiveawayEntryEligibility({
      giveaway,
      user: { id: 1, isActive: true, emailVerified: true },
      hasExistingEntry: false,
      now: exactStart,
    });
    assert.equal(eligibility.canEnter, true);
    assert.equal(eligibility.reason, 'eligible');
  });

  it('allows entry at last valid second (Thursday 2026-12-17 23:59:59 Baghdad)', () => {
    const giveaway = makeOfficialGiveaway();
    const lastValidSecond = new Date('2026-12-17T20:59:59.000Z'); // 23:59:59 Baghdad
    assert.equal(isRegistrationOpenAt(giveaway, lastValidSecond), true);
    assert.equal(isRegistrationClosedAt(giveaway, lastValidSecond), false);

    const eligibility = evaluateGiveawayEntryEligibility({
      giveaway,
      user: { id: 5, isActive: true, emailVerified: true },
      hasExistingEntry: false,
      now: lastValidSecond,
    });
    assert.equal(eligibility.canEnter, true);
  });

  it('strictly blocks entry starting Friday 2026-12-18 00:00:00 Baghdad', () => {
    const giveaway = makeOfficialGiveaway();
    const exactCutoff = new Date(OFFICIAL_GIVEAWAY_HARD_CUTOFF_ISO); // 2026-12-18 00:00:00 Baghdad
    assert.equal(computeStrictRegistrationCutoffMs(OFFICIAL_GIVEAWAY_END_ISO), exactCutoff.getTime());
    assert.equal(isRegistrationOpenAt(giveaway, exactCutoff), false);
    assert.equal(isRegistrationClosedAt(giveaway, exactCutoff), true);

    const status = resolveGiveawayStatus(giveaway, exactCutoff);
    assert.equal(status.status, 'closed');
    assert.equal(status.labelAr, 'التسجيل مغلق');

    const eligibility = evaluateGiveawayEntryEligibility({
      giveaway,
      user: { id: 5, isActive: true, emailVerified: true },
      hasExistingEntry: false,
      now: exactCutoff,
    });
    assert.equal(eligibility.canEnter, false);
    assert.equal(eligibility.reason, 'registration_closed');
  });
});

describe('DABERHA AI MEGA GIVEAWAY 2026 — Eligibility & Lifecycle States', () => {
  const openNow = new Date('2026-12-13T12:00:00.000Z');

  it('blocks unauthenticated, unverified email, inactive, and duplicate entries', () => {
    const giveaway = makeOfficialGiveaway();

    assert.equal(
      evaluateGiveawayEntryEligibility({ giveaway, user: null, hasExistingEntry: false, now: openNow }).reason,
      'auth_required'
    );
    assert.equal(
      evaluateGiveawayEntryEligibility({
        giveaway,
        user: { id: 2, isActive: true, emailVerified: false },
        hasExistingEntry: false,
        now: openNow,
      }).reason,
      'email_unverified'
    );
    assert.equal(
      evaluateGiveawayEntryEligibility({
        giveaway,
        user: { id: 3, isActive: false, emailVerified: true },
        hasExistingEntry: false,
        now: openNow,
      }).reason,
      'account_inactive'
    );
    assert.equal(
      evaluateGiveawayEntryEligibility({
        giveaway,
        user: { id: 4, isActive: true, emailVerified: true },
        hasExistingEntry: true,
        now: openNow,
      }).reason,
      'already_entered'
    );
  });

  it('resolves all 6 lifecycle states cleanly', () => {
    const base = makeOfficialGiveaway();
    assert.equal(resolveGiveawayStatus(base, new Date('2026-12-10T10:00:00.000Z')).status, 'not_started');
    assert.equal(resolveGiveawayStatus(base, new Date('2026-12-14T10:00:00.000Z')).status, 'open');
    assert.equal(resolveGiveawayStatus(base, new Date('2026-12-18T05:00:00.000Z')).status, 'closed');
    assert.equal(
      resolveGiveawayStatus(
        makeOfficialGiveaway({ entriesFrozenAt: new Date('2026-12-18T10:00:00.000Z') }),
        new Date('2026-12-18T11:00:00.000Z')
      ).status,
      'awaiting_draw'
    );
    assert.equal(
      resolveGiveawayStatus(makeOfficialGiveaway({ status: 'drawing' }), new Date('2026-12-18T17:01:00.000Z')).status,
      'drawing'
    );
    assert.equal(
      resolveGiveawayStatus(
        makeOfficialGiveaway({ status: 'completed', winnerEntryId: 99 }),
        new Date('2026-12-18T17:05:00.000Z')
      ).status,
      'winner_announced'
    );
  });
});

describe('Privacy Sanitization, Entry Codes, Wheel Angles & Prize Window', () => {
  it('never leaks emails, entry codes, or internal IDs in public display names or wheel DTOs', () => {
    assert.equal(sanitizePublicDisplayName('ahmed.ali@gmail.com'), 'ahme***');
    assert.equal(sanitizePublicDisplayName('أحمد العراقي'), 'أحمد العراقي');
    assert.equal(sanitizePublicDisplayName('   '), 'مشارك DABERHA');

    const safe = sanitizePublicParticipant({
      id: 10,
      entryCode: 'DBG26-0010-AB12',
      displayNameSnapshot: 'secret.user@example.com',
      frozenRank: 2,
      rank: 3,
      createdAt: new Date('2026-12-12T10:00:00.000Z'),
    });
    assert.equal(safe.displayName, 'secr***');
    assert.equal(safe.frozenRank, 2);
    assert.equal(safe.rank, 3);
    assert.equal('email' in safe, false);
    assert.equal('emailSnapshot' in safe, false);
    assert.equal('userId' in safe, false);
    assert.equal('entryCode' in safe, false);
    assert.equal('id' in safe, false);
    assert.equal('participantKey' in safe, false);
    assert.equal(JSON.stringify(safe).includes('DBG26-'), false);
  });

  it('formats unique entry codes and canonical frozen snapshots deterministically', () => {
    assert.equal(formatGiveawayEntryCode(7, 'a9f2'), 'DBG26-0007-A9F2');
    const a = buildFrozenSnapshotCanonicalString(1, [
      { id: 20, entryCode: 'DBG26-0002-BBBB', userId: 2, frozenRank: 1 },
      { id: 10, entryCode: 'DBG26-0001-AAAA', userId: 1, frozenRank: 0 },
    ]);
    const b = buildFrozenSnapshotCanonicalString(1, [
      { id: 10, entryCode: 'DBG26-0001-AAAA', userId: 1, frozenRank: 0 },
      { id: 20, entryCode: 'DBG26-0002-BBBB', userId: 2, frozenRank: 1 },
    ]);
    assert.equal(a, b);
    assert.match(a, /^giveaway=1\|count=2\|entries=0:10:/);
  });

  it('computes exact wheel target angle landing on winnerIndex at 12 oclock across all 1000 slices', () => {
    // 4 segments => each 90 deg; index 1 spans [90, 180], center=135 -> alignDeg=225
    const deg = computeWheelTargetRotationDeg(1, 4, 6);
    assert.equal(deg, 6 * 360 + 225);
    assert.equal((135 + deg) % 360, 0);

    // 10 segments => index 7 center=270 -> alignDeg=90
    const deg2 = computeWheelTargetRotationDeg(7, 10, 7);
    assert.equal((270 + deg2) % 360, 0);

    // All 1,000 real slices resolve back to the exact winnerIndex under the 12 o'clock needle
    for (let idx = 0; idx < 1000; idx++) {
      const target = computeWheelTargetRotationDeg(idx, 1000, 8);
      assert.equal(resolveWheelSliceIndexAtRotation(target, 1000), idx);
    }

    // Virtualized 36-wedge mega wheel walks strictly forward (#1 -> #2 -> #3 ...) and lands dead-center on every winner
    assert.equal(resolveVirtualizedWheelIndex(0, 1500), 0);
    assert.equal(resolveVirtualizedWheelIndex(1, 1500), 1);
    assert.equal(resolveVirtualizedWheelIndex(2, 1500), 2);
    assert.equal(resolveVirtualizedWheelIndex(1499, 1500), 1499);
    assert.equal(resolveVirtualizedWheelIndex(1500, 1500), 0);

    for (let idx = 0; idx < 1500; idx += 7) {
      const targetStep = computeVirtualizedWheelTargetStep(idx, 1500, MAX_VISIBLE_WHEEL_WEDGES, 8);
      assert.ok(targetStep >= 8 * MAX_VISIBLE_WHEEL_WEDGES);
      assert.equal(resolveVirtualizedWheelIndex(targetStep, 1500), idx);
    }
  });

  it('computes countdown parts and 180-day ULTRA prize extension cleanly', () => {
    const parts = computeCountdownParts('2026-12-11T09:00:00.000Z', new Date('2026-12-10T08:00:00.000Z').getTime());
    assert.equal(parts.days, 1);
    assert.equal(parts.hours, 1);
    assert.equal(parts.isExpired, false);

    const now = new Date('2026-12-18T17:00:00.000Z');
    const fresh = computeGiveawayPrizeWindow({ now });
    assert.equal(fresh.extendedExisting, false);
    assert.equal(
      Math.round((fresh.expiresAt.getTime() - fresh.startsAt.getTime()) / (24 * 60 * 60 * 1000)),
      OFFICIAL_GIVEAWAY_PRIZE_DAYS
    );

    const futureExpiry = new Date('2027-01-18T17:00:00.000Z');
    const stacked = computeGiveawayPrizeWindow({ now, existingActiveUltraExpiresAt: futureExpiry });
    assert.equal(stacked.extendedExisting, true);
    assert.equal(
      Math.round((stacked.expiresAt.getTime() - futureExpiry.getTime()) / (24 * 60 * 60 * 1000)),
      180
    );
  });
});
