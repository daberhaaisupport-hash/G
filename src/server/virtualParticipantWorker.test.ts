import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { and, eq, like, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  giveawayEntries,
  giveaways,
  users,
  virtualParticipantWorkerLogs,
  virtualParticipantWorkerState,
} from '../db/schema.ts';
import { createVirtualParticipantWorker } from './virtualParticipantWorker.ts';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('Official-Draw Batch Background Worker E2E: 5-per-tick direct giveaway_entries, Stop, Emergency Stop, Server Restart Recovery, Deadline Auto-Stop & Real User Protection', async () => {
  const hex = crypto.randomBytes(4).toString('hex');
  const testSlug = `test-ga-${hex}`;
  const testKey = `test-worker-${hex}`;
  const realGuardKey = `real_guard_${hex}`;
  const now = Date.now();

  const [createdGiveaway] = await db
    .insert(giveaways)
    .values({
      slug: testSlug,
      title: 'Test Official Giveaway Batch Worker',
      headlineAr: 'اختبار مسابقة السحب التلقائي',
      descriptionAr: 'اختبار آلي لإدراج 5 مشاركين كل دفعة مباشرة في جدول المسابقة.',
      prizeTier: 'ultra',
      prizeDurationMonths: 6,
      prizeDurationDays: 180,
      timezone: 'Asia/Baghdad',
      registrationStartsAt: new Date(now - 3600_000),
      registrationEndsAt: new Date(now + 24 * 3600_000),
      drawScheduledAt: new Date(now + 25 * 3600_000),
      status: 'scheduled',
    })
    .returning();

  // Seed 1 real (non-virtual) entry inside the test giveaway to verify it is NEVER harmed
  await db.insert(giveawayEntries).values({
    giveawayId: createdGiveaway.id,
    userId: null,
    participantKey: realGuardKey,
    isVirtual: false,
    entryCode: `DBG26-REAL-${hex.toUpperCase()}`,
    displayNameSnapshot: 'مشارك حقيقي محمي',
    emailSnapshot: `real-guard-${hex}@example.com`,
    isEligible: true,
  });

  const workerA = createVirtualParticipantWorker(testKey, testSlug);
  let workerB: ReturnType<typeof createVirtualParticipantWorker> | null = null;

  const [{ cnt: usersBefore }] = await db.select({ cnt: sql<number>`count(*)::int` }).from(users);

  try {
    // 1. START test (batchSize = 5, intervalMs = 500ms, maxCount = 20)
    const startRes = await workerA.start({
      adminEmail: 'admin-test@example.com',
      batchSize: 5,
      intervalMs: 500,
      maxCount: 20,
    });
    assert.equal(startRes.ok, true);
    assert.equal(startRes.snapshot?.state.status, 'running');
    assert.equal(startRes.snapshot?.state.batchSize, 5);

    // Wait ~1.25s -> should have inserted at least 1-2 batches of 5 directly into giveaway_entries
    await sleep(1250);

    // 2. STOP test
    const stopRes = await workerA.stop({ adminEmail: 'admin-test@example.com' });
    assert.equal(stopRes.ok, true);
    assert.equal(stopRes.snapshot?.state.status, 'stopped');
    const autoCountAfterStop =
      stopRes.snapshot?.officialGiveawayStats.autoWorkerParticipantsInDraw ?? 0;
    assert.ok(
      autoCountAfterStop >= 5 && autoCountAfterStop % 5 === 0,
      `Expected multiple of 5 (>=5) auto participants added directly into giveaway_entries, got ${autoCountAfterStop}`
    );
    assert.equal(
      stopRes.snapshot?.officialGiveawayStats.realParticipantsInDraw,
      1,
      'Real guard participant must be counted separately and intact'
    );
    assert.equal(
      stopRes.snapshot?.officialGiveawayStats.totalEligibleInDraw,
      autoCountAfterStop + 1
    );
    assert.ok(stopRes.snapshot?.state.lastGeneratedId != null);
    assert.ok(stopRes.snapshot?.state.lastGeneratedUid?.startsWith('avp_'));
    assert.ok(stopRes.snapshot?.state.lastGeneratedAt != null);

    // Verify ZERO inserts happen after STOP
    await sleep(750);
    const snapAfterWait = await workerA.getSnapshot();
    assert.equal(
      snapAfterWait.officialGiveawayStats.autoWorkerParticipantsInDraw,
      autoCountAfterStop
    );

    // 3. EMERGENCY STOP test
    const emTarget = autoCountAfterStop + 15;
    const startAgain = await workerA.start({
      adminEmail: 'admin-test@example.com',
      batchSize: 5,
      intervalMs: 500,
      maxCount: emTarget,
    });
    assert.equal(startAgain.ok, true);
    await sleep(650);
    const emRes = await workerA.emergencyStop({ adminEmail: 'admin-test@example.com' });
    assert.equal(emRes.ok, true);
    assert.equal(emRes.snapshot?.state.status, 'emergency_stopped');
    assert.equal(emRes.snapshot?.state.emergencyStopped, true);
    const countAfterEmergency =
      emRes.snapshot?.officialGiveawayStats.autoWorkerParticipantsInDraw ?? 0;
    await sleep(700);
    const snapAfterEmWait = await workerA.getSnapshot();
    assert.equal(
      snapAfterEmWait.officialGiveawayStats.autoWorkerParticipantsInDraw,
      countAfterEmergency
    );

    // 4. SERVER RESTART RECOVERY test (resumes from persisted lastGeneratedSequence + 1, ZERO duplicates)
    const finalTargetMax = countAfterEmergency + 10;
    const resumeStart = await workerA.start({
      adminEmail: 'admin-test@example.com',
      batchSize: 5,
      intervalMs: 500,
      maxCount: finalTargetMax,
    });
    assert.equal(resumeStart.ok, true);
    await sleep(620); // Let workerA insert 1 batch of 5

    // Simulate hard server restart while DB state remains `running`
    workerA.shutdown();

    workerB = createVirtualParticipantWorker(testKey, testSlug);
    const bootResult = await workerB.bootstrapOnServerStart();
    assert.equal(
      bootResult.resumed,
      true,
      'Expected fresh server worker to resume automatically after restart'
    );
    assert.equal(bootResult.status, 'running');

    // Wait for workerB to reach finalTargetMax and auto-complete
    let completed = false;
    for (let i = 0; i < 16; i++) {
      await sleep(350);
      const snap = await workerB.getSnapshot();
      if (snap.state.status === 'completed') {
        completed = true;
        break;
      }
    }
    assert.equal(
      completed,
      true,
      'Expected resumed worker to reach maxCount and transition to completed'
    );

    // Verify exact count in official giveaway_entries, ZERO duplicates, official DBG26 codes & example.* emails
    const autoRows = await db
      .select()
      .from(giveawayEntries)
      .where(
        and(
          eq(giveawayEntries.giveawayId, createdGiveaway.id),
          eq(giveawayEntries.isVirtual, true),
          like(giveawayEntries.participantKey, 'avp_%')
        )
      );

    assert.equal(autoRows.length, finalTargetMax);
    const keys = new Set(autoRows.map((r) => r.participantKey));
    const emails = new Set(autoRows.map((r) => r.emailSnapshot));
    const codes = new Set(autoRows.map((r) => r.entryCode));
    assert.equal(keys.size, finalTargetMax, 'Zero duplicate participantKeys after restart');
    assert.equal(emails.size, finalTargetMax, 'Zero duplicate emails after restart');
    assert.equal(codes.size, finalTargetMax, 'Zero duplicate DBG26 entry codes after restart');

    for (const row of autoRows) {
      assert.equal(row.userId, null, 'Must never create auth users');
      assert.equal(row.isVirtual, true);
      assert.equal(row.isEligible, true, 'Must be eligible for official draw');
      assert.ok(row.entryCode.startsWith('DBG26-'));
      const domain = row.emailSnapshot.split('@')[1];
      assert.ok(
        domain === 'example.com' || domain === 'example.org' || domain === 'example.net',
        `Expected RFC 2606 example.* domain, got ${domain}`
      );
    }

    // 5. DEADLINE AUTO-STOP test (Thursday 23:59:59 Baghdad reached)
    await db
      .update(giveaways)
      .set({ registrationEndsAt: new Date(Date.now() - 5000) })
      .where(eq(giveaways.id, createdGiveaway.id));
    await db
      .update(virtualParticipantWorkerState)
      .set({ status: 'running', maxCount: 100_000_000 })
      .where(eq(virtualParticipantWorkerState.workerKey, testKey));

    const deadlineTick = await workerB.runSingleTransactionalTick();
    assert.equal(deadlineTick.insertedCount, 0);
    assert.equal(deadlineTick.shouldContinue, false);
    assert.equal(deadlineTick.status, 'completed');

    // Verify all key operational logs exist
    const afterDeadlineSnap = await workerB.getSnapshot();
    const logTypes = new Set(afterDeadlineSnap.logs.map((l) => l.eventType));
    assert.ok(logTypes.has('START'));
    assert.ok(logTypes.has('STOP'));
    assert.ok(logTypes.has('EMERGENCY_STOP'));
    assert.ok(logTypes.has('SERVER_RESUMED'));
    assert.ok(logTypes.has('MAX_REACHED'));
    assert.ok(logTypes.has('DEADLINE_REACHED'));

    // 6. CLEAR AUTO-GENERATED ONLY test — must delete ONLY `avp_%`, keeping real entry 100% safe!
    const clearRes = await workerB.clearAutoGeneratedEntries({
      adminEmail: 'admin-test@example.com',
    });
    assert.equal(clearRes.ok, true);
    assert.equal(clearRes.snapshot?.officialGiveawayStats.autoWorkerParticipantsInDraw, 0);
    assert.equal(clearRes.snapshot?.officialGiveawayStats.realParticipantsInDraw, 1);

    const remainingEntries = await db
      .select()
      .from(giveawayEntries)
      .where(eq(giveawayEntries.giveawayId, createdGiveaway.id));
    assert.equal(remainingEntries.length, 1);
    assert.equal(remainingEntries[0].participantKey, realGuardKey);
    assert.equal(remainingEntries[0].isVirtual, false);

    // Verify `users` table was 100% untouched
    const [{ cnt: usersAfter }] = await db.select({ cnt: sql<number>`count(*)::int` }).from(users);
    assert.equal(usersAfter, usersBefore, 'Zero auth accounts created');
  } finally {
    workerA.shutdown();
    workerB?.shutdown();
    await db.delete(giveawayEntries).where(eq(giveawayEntries.giveawayId, createdGiveaway.id));
    await db.delete(giveaways).where(eq(giveaways.id, createdGiveaway.id));
    await db
      .delete(virtualParticipantWorkerLogs)
      .where(eq(virtualParticipantWorkerLogs.workerKey, testKey));
    await db
      .delete(virtualParticipantWorkerState)
      .where(eq(virtualParticipantWorkerState.workerKey, testKey));
  }
});
