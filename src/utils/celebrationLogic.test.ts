import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPublicCelebrationPayload,
  CELEBRATION_COPY,
  computeCelebrationAvailableActions,
  computeCountdownParts,
  createDefaultStoredCelebrationState,
  parseStoredCelebrationState,
  sanitizeCelebrationDisplayName,
  shouldAcceptIncomingCelebrationState,
  shouldPlayDramaticRevealSequence,
  validateAdminResetReason,
  type StoredCelebrationState,
} from './celebrationLogic';

test('buildPublicCelebrationPayload strictly hides lockedWinner during celebration and live_draw phases', () => {
  const base = createDefaultStoredCelebrationState('2026-12-18T17:00:00.000Z', '2026-12-17T18:00:00.000Z');
  const liveDrawState: StoredCelebrationState = {
    ...base,
    phase: 'live_draw',
    version: 3,
    eligiblePoolCount: 103745,
    tickerNames: ['مروان الحمداني', 'user@secret.com', 'سيف الحسن'],
    lockedWinner: {
      entryId: 42,
      entryCode: 'DBR26-000042-ABCD',
      displayName: 'محمد علي السعدي',
      selectedAtIso: '2026-12-17T18:01:00.000Z',
      selectedByAdminEmail: 'admin@daberha.ai',
      selectionSource: 'csprng_eligible_pool',
    },
  };

  const pub = buildPublicCelebrationPayload(liveDrawState, '2026-12-17T18:01:05.000Z');
  assert.equal(pub.phase, 'live_draw');
  assert.equal(pub.winner, null, 'Winner must NEVER be exposed during live_draw');
  assert.equal(pub.revealEventId, null);
  assert.equal(pub.revealedAtIso, null);
  assert.equal(pub.eligiblePoolCount, 103745);
  // Ticker names must be sanitized and never contain raw emails
  assert.equal(pub.tickerNames.includes('user@secret.com'), false);
  assert.equal(pub.tickerNames.includes('مروان الحمداني'), true);
  assert.equal(JSON.stringify(pub).includes('DBR26-000042-ABCD'), false);
  assert.equal(JSON.stringify(pub).includes('admin@daberha.ai'), false);
});

test('buildPublicCelebrationPayload exposes unified sanitized winner only in winner_revealed and winner_shown', () => {
  const base = createDefaultStoredCelebrationState('2026-12-18T17:00:00.000Z', '2026-12-17T18:00:00.000Z');
  const revealedState: StoredCelebrationState = {
    ...base,
    phase: 'winner_revealed',
    version: 4,
    revealEventId: 'rev-uuid-123',
    revealedAtIso: '2026-12-17T18:02:00.000Z',
    eligiblePoolCount: 103745,
    tickerNames: ['سيف الحسن', 'محمد علي السعدي'],
    lockedWinner: {
      entryId: 42,
      entryCode: 'DBR26-000042-ABCD',
      displayName: 'محمد علي السعدي',
      selectedAtIso: '2026-12-17T18:01:00.000Z',
      selectedByAdminEmail: 'admin@daberha.ai',
      selectionSource: 'csprng_eligible_pool',
    },
  };

  const pubRevealed = buildPublicCelebrationPayload(revealedState);
  assert.deepEqual(pubRevealed.winner, {
    displayName: 'محمد علي السعدي',
    badge: CELEBRATION_COPY.winnerBadge,
    revealedAtIso: '2026-12-17T18:02:00.000Z',
  });
  assert.equal(pubRevealed.revealEventId, 'rev-uuid-123');
  assert.equal(JSON.stringify(pubRevealed).includes('DBR26-000042-ABCD'), false);

  const pubShown = buildPublicCelebrationPayload({ ...revealedState, phase: 'winner_shown' });
  assert.equal(pubShown.winner?.displayName, 'محمد علي السعدي');
  assert.equal(pubShown.tickerNames.length, 0, 'Ticker pool is omitted in settled winner_shown phase');
});

test('sanitizeCelebrationDisplayName preserves Arabic names and strips emails/control characters', () => {
  assert.equal(sanitizeCelebrationDisplayName('  جعفر   الساعدي  '), 'جعفر الساعدي');
  assert.equal(sanitizeCelebrationDisplayName('ahmed.ali@gmail.com'), 'ahmed ali');
  assert.equal(sanitizeCelebrationDisplayName(''), 'مشارك دبرها');
});

test('shouldPlayDramaticRevealSequence prevents duplicate replay on refresh, late arrival, and reduced motion', () => {
  const revealedAtIso = '2026-12-17T18:10:00.000Z';
  const revealedMs = new Date(revealedAtIso).getTime();

  // 1. Live viewer transitioning from live_draw -> plays dramatic reveal once
  assert.equal(
    shouldPlayDramaticRevealSequence({
      phase: 'winner_revealed',
      revealEventId: 'rev-1',
      revealedAtIso,
      serverNowMs: revealedMs + 1000,
      alreadySeenRevealId: false,
      prefersReducedMotion: false,
      transitionedLiveFromDraw: true,
    }),
    true
  );

  // 2. Page reload after already seeing rev-1 -> NEVER replays explosion
  assert.equal(
    shouldPlayDramaticRevealSequence({
      phase: 'winner_revealed',
      revealEventId: 'rev-1',
      revealedAtIso,
      serverNowMs: revealedMs + 2000,
      alreadySeenRevealId: true,
      prefersReducedMotion: false,
      transitionedLiveFromDraw: false,
    }),
    false
  );

  // 3. Late joiner arriving 30 seconds after reveal -> goes straight to settled Winner 2026 screen
  assert.equal(
    shouldPlayDramaticRevealSequence({
      phase: 'winner_revealed',
      revealEventId: 'rev-1',
      revealedAtIso,
      serverNowMs: revealedMs + 30_000,
      alreadySeenRevealId: false,
      prefersReducedMotion: false,
      transitionedLiveFromDraw: false,
    }),
    false
  );

  // 4. Reduced motion enabled -> skips flash/explosion and shows settled Winner 2026 directly
  assert.equal(
    shouldPlayDramaticRevealSequence({
      phase: 'winner_revealed',
      revealEventId: 'rev-1',
      revealedAtIso,
      serverNowMs: revealedMs + 500,
      alreadySeenRevealId: false,
      prefersReducedMotion: true,
      transitionedLiveFromDraw: true,
    }),
    false
  );

  // 5. Settled winner_shown phase -> never plays explosion
  assert.equal(
    shouldPlayDramaticRevealSequence({
      phase: 'winner_shown',
      revealEventId: 'rev-1',
      revealedAtIso,
      serverNowMs: revealedMs + 500,
      alreadySeenRevealId: false,
      prefersReducedMotion: false,
      transitionedLiveFromDraw: false,
    }),
    false
  );
});

test('computeCountdownParts accurately calculates days, hours, minutes, seconds and clamps at 0', () => {
  const target = '2026-12-18T17:00:00.000Z';
  const before = new Date('2026-12-17T15:30:15.000Z').getTime();
  const parts = computeCountdownParts(target, before);
  assert.equal(parts.isReached, false);
  assert.equal(parts.days, 1);
  assert.equal(parts.hours, 1);
  assert.equal(parts.minutes, 29);
  assert.equal(parts.seconds, 45);

  const after = new Date('2026-12-19T00:00:00.000Z').getTime();
  const reached = computeCountdownParts(target, after);
  assert.equal(reached.isReached, true);
  assert.equal(reached.totalMs, 0);
});

test('validateAdminResetReason enforces documented administrative reason', () => {
  assert.equal(validateAdminResetReason('').ok, false);
  assert.equal(validateAdminResetReason('abc').ok, false);
  const valid = validateAdminResetReason('إنهاء فعالية مسابقة 2026 بعد إعلان الفائز');
  assert.equal(valid.ok, true);
});

test('shouldAcceptIncomingCelebrationState enforces monotonic version & eventCycle ordering', () => {
  const base = createDefaultStoredCelebrationState('2026-12-18T17:00:00.000Z');
  const v2 = buildPublicCelebrationPayload({ ...base, phase: 'celebration', version: 2, eventCycle: 1 });
  const v1 = buildPublicCelebrationPayload({ ...base, phase: 'inactive', version: 1, eventCycle: 1 });
  const v3 = buildPublicCelebrationPayload({ ...base, phase: 'live_draw', version: 3, eventCycle: 1 });
  const nextCycle = buildPublicCelebrationPayload({ ...base, phase: 'inactive', version: 1, eventCycle: 2 });

  assert.equal(shouldAcceptIncomingCelebrationState(null, v2), true);
  assert.equal(shouldAcceptIncomingCelebrationState(v2, v1), false);
  assert.equal(shouldAcceptIncomingCelebrationState(v2, v3), true);
  assert.equal(shouldAcceptIncomingCelebrationState(v3, nextCycle), true);
});

test('parseStoredCelebrationState safely handles corrupted JSON and restores defaults', () => {
  const parsed = parseStoredCelebrationState('{bad json', '2026-12-18T17:00:00.000Z');
  assert.equal(parsed.phase, 'inactive');
  assert.equal(parsed.lockedWinner, null);
  const actions = computeCelebrationAvailableActions(parsed);
  assert.equal(actions.canEnableCelebration, true);
  assert.equal(actions.canRevealWinner, false);
  assert.equal(actions.canShowWinner, false);
  assert.equal(actions.canEndCelebration, false);
});
