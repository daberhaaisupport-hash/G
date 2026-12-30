import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNextSequenceNumber,
  DEFAULT_WORKER_BATCH_SIZE,
  DEFAULT_WORKER_INTERVAL_MS,
  DEFAULT_WORKER_MAX_COUNT,
  evaluateWorkerContinuation,
  EXAMPLE_EMAIL_DOMAINS,
  generateSingleAutomatedVirtualParticipant,
  HARD_MAX_WORKER_RECORDS,
  MAX_CONSECUTIVE_WORKER_ERRORS,
  MAX_WORKER_BATCH_SIZE,
  MAX_WORKER_INTERVAL_MS,
  MIN_WORKER_INTERVAL_MS,
  validateWorkerConfig,
  WORKER_DEADLINE_ISO,
} from './virtualWorkerLogic';

test('defaults are configured for 5 participants every 5 seconds (= 1/sec) up to 100M until Thursday 11:59:59 PM Baghdad', () => {
  assert.equal(DEFAULT_WORKER_BATCH_SIZE, 5);
  assert.equal(DEFAULT_WORKER_INTERVAL_MS, 5000);
  assert.equal(DEFAULT_WORKER_MAX_COUNT, 100_000_000);
  assert.equal(HARD_MAX_WORKER_RECORDS, 100_000_000);
  assert.equal(
    new Date(WORKER_DEADLINE_ISO).getTime(),
    new Date('2026-12-17T23:59:59+03:00').getTime()
  );
});

test('generateSingleAutomatedVirtualParticipant creates 1,000 unique official giveaway entries with example.* domains', () => {
  const uids = new Set<string>();
  const emails = new Set<string>();
  const codes = new Set<string>();

  for (let seq = 1; seq <= 1000; seq++) {
    const draft = generateSingleAutomatedVirtualParticipant({
      sequenceNumber: seq,
      giveawaySlug: 'mega-giveaway-2026',
      batchRunId: 'test-run-1',
    });

    assert.equal(draft.sequenceNumber, seq);
    assert.ok(draft.participantUid.startsWith('avp_'));
    assert.ok(draft.entryCode.startsWith('DBG26-'));
    assert.ok(draft.displayName.trim().length >= 3);

    const domain = draft.email.split('@')[1];
    assert.ok((EXAMPLE_EMAIL_DOMAINS as readonly string[]).includes(domain));

    assert.ok(!uids.has(draft.participantUid));
    assert.ok(!emails.has(draft.email));
    assert.ok(!codes.has(draft.entryCode));

    uids.add(draft.participantUid);
    emails.add(draft.email);
    codes.add(draft.entryCode);
  }

  assert.equal(uids.size, 1000);
  assert.equal(emails.size, 1000);
  assert.equal(codes.size, 1000);
});

test('validateWorkerConfig validates intervalMs, batchSize, and maxCount up to 100M', () => {
  assert.deepEqual(
    validateWorkerConfig({ intervalMs: 5000, batchSize: 5, maxCount: 100_000_000 }),
    { ok: true, intervalMs: 5000, batchSize: 5, maxCount: 100_000_000 }
  );

  assert.equal(validateWorkerConfig({ intervalMs: MIN_WORKER_INTERVAL_MS - 1 }).ok, false);
  assert.equal(validateWorkerConfig({ intervalMs: MAX_WORKER_INTERVAL_MS + 1 }).ok, false);
  assert.equal(validateWorkerConfig({ batchSize: 0 }).ok, false);
  assert.equal(validateWorkerConfig({ batchSize: MAX_WORKER_BATCH_SIZE + 1 }).ok, false);
  assert.equal(validateWorkerConfig({ maxCount: 0 }).ok, false);
  assert.equal(validateWorkerConfig({ maxCount: HARD_MAX_WORKER_RECORDS + 1 }).ok, false);
});

test('evaluateWorkerContinuation runs right up to Thursday 2026-12-17 23:59:59 Baghdad and stops at Friday 00:00:00', () => {
  const deadlineMs = new Date('2026-12-17T23:59:59+03:00').getTime();

  // Last allowed second (23:59:59 Baghdad) -> still proceeds!
  const beforeEnd = evaluateWorkerContinuation({
    status: 'running',
    emergencyStopped: false,
    addedCount: 450_000,
    maxCount: 100_000_000,
    consecutiveErrors: 0,
    nowMs: deadlineMs,
    deadlineMs,
  });
  assert.equal(beforeEnd.canProceed, true);

  // 1 second after deadline (2026-12-18 00:00:00 Baghdad) -> auto-completes!
  const afterEnd = evaluateWorkerContinuation({
    status: 'running',
    emergencyStopped: false,
    addedCount: 450_000,
    maxCount: 100_000_000,
    consecutiveErrors: 0,
    nowMs: deadlineMs + 1000,
    deadlineMs,
  });
  assert.equal(afterEnd.canProceed, false);
  if (!afterEnd.canProceed) {
    assert.equal(afterEnd.reason, 'deadline_reached');
    assert.equal(afterEnd.nextStatus, 'completed');
  }

  // Emergency stop always blocks
  const em = evaluateWorkerContinuation({
    status: 'running',
    emergencyStopped: true,
    addedCount: 10,
    maxCount: 100_000_000,
    consecutiveErrors: 0,
    nowMs: deadlineMs - 60_000,
    deadlineMs,
  });
  assert.equal(em.canProceed, false);
  if (!em.canProceed) assert.equal(em.reason, 'emergency_stopped');

  // Frozen giveaway blocks immediately
  const frozen = evaluateWorkerContinuation({
    status: 'running',
    emergencyStopped: false,
    addedCount: 10,
    maxCount: 100_000_000,
    consecutiveErrors: 0,
    nowMs: deadlineMs - 60_000,
    deadlineMs,
    entriesFrozen: true,
  });
  assert.equal(frozen.canProceed, false);
  if (!frozen.canProceed) assert.equal(frozen.reason, 'giveaway_closed_or_frozen');

  // Circuit breaker trips after repeated DB errors
  const cb = evaluateWorkerContinuation({
    status: 'running',
    emergencyStopped: false,
    addedCount: 10,
    maxCount: 100_000_000,
    consecutiveErrors: MAX_CONSECUTIVE_WORKER_ERRORS,
    nowMs: deadlineMs - 60_000,
    deadlineMs,
  });
  assert.equal(cb.canProceed, false);
  if (!cb.canProceed) assert.equal(cb.reason, 'circuit_breaker');
});

test('computeNextSequenceNumber strictly advances without duplicates after restarts', () => {
  assert.equal(computeNextSequenceNumber(0, 0), 1);
  assert.equal(computeNextSequenceNumber(100, 100), 101);
  assert.equal(computeNextSequenceNumber(100, 105), 106);
});
