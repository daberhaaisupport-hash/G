import crypto from 'crypto';
import { EventEmitter } from 'events';
import { and, desc, eq, like, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  giveawayEntries,
  giveaways,
  virtualParticipantWorkerLogs,
  virtualParticipantWorkerState,
} from '../db/schema.ts';
import { formatBaghdadDateTimeAr } from '../utils/giveawayLogic.ts';
import {
  computeNextSequenceNumber,
  computeWorkerProgress,
  DEFAULT_WORKER_BATCH_SIZE,
  DEFAULT_WORKER_INTERVAL_MS,
  DEFAULT_WORKER_MAX_COUNT,
  evaluateWorkerContinuation,
  generateSingleAutomatedVirtualParticipant,
  HARD_MAX_WORKER_RECORDS,
  MAX_CONSECUTIVE_WORKER_ERRORS,
  MAX_WORKER_BATCH_SIZE,
  MAX_WORKER_INTERVAL_MS,
  MIN_WORKER_BATCH_SIZE,
  MIN_WORKER_INTERVAL_MS,
  validateWorkerConfig,
  WORKER_DEADLINE_ISO,
  WORKER_DEFAULT_KEY,
  type VirtualWorkerStatus,
} from '../utils/virtualWorkerLogic.ts';
import { ensureOfficialGiveawaySeeded } from './giveawayService.ts';

export interface PublicLiveCountPush {
  serverNowIso: string;
  participantCount: number;
}

export interface VirtualWorkerSnapshot {
  serverNowIso: string;
  limits: {
    minIntervalMs: number;
    maxIntervalMs: number;
    minBatchSize: number;
    maxBatchSize: number;
    hardMaxRecords: number;
    maxConsecutiveErrors: number;
    deadlineIso: string;
  };
  officialGiveawayStats: {
    totalEligibleInDraw: number;
    realParticipantsInDraw: number;
    virtualParticipantsInDraw: number;
    autoWorkerParticipantsInDraw: number;
    registrationEndsAt: string;
  };
  state: {
    workerKey: string;
    status: VirtualWorkerStatus;
    isLoopActive: boolean;
    intervalMs: number;
    batchSize: number;
    effectivePerSecond: number;
    maxCount: number;
    addedCount: number;
    remainingCount: number;
    progressPercent: number;
    lastGeneratedId: number | null;
    lastGeneratedUid: string | null;
    lastGeneratedSequence: number;
    lastGeneratedAt: string | null;
    emergencyStopped: boolean;
    consecutiveErrors: number;
    lastError: string | null;
    includeInOfficialDraw: boolean;
    startedByAdminEmail: string | null;
    startedAt: string | null;
    stoppedAt: string | null;
    updatedAt: string;
  };
  recentParticipants: Array<{
    id: number;
    participantKey: string;
    entryCode: string;
    displayName: string;
    email: string;
    isEligible: boolean;
    createdAt: string;
  }>;
  logs: Array<{
    id: number;
    eventType: string;
    actorEmail: string | null;
    messageAr: string;
    metadataJson: string | null;
    createdAt: string;
  }>;
}

export interface WorkerActionResult {
  ok: boolean;
  statusCode: number;
  error?: string;
  messageAr?: string;
  snapshot?: VirtualWorkerSnapshot;
}

/**
 * Server-side Background Worker for DABERHA AI Automated Virtual Participant Generator.
 *
 * Behavior:
 * - Runs automatically on the server (default: 5 participants every 5 seconds = 1 participant/sec)
 *   straight until Thursday 2026-12-17 23:59:59 Asia/Baghdad (max cap 100,000,000 so it never stops early).
 * - Inserts each batch of 5 directly into `giveaway_entries` (`is_virtual = true`, `user_id = null`,
 *   `participant_key = 'avp_<uuid>'`, `is_eligible = true`) inside a single atomic PostgreSQL transaction
 *   with `SELECT ... FOR UPDATE` row locking — making every added participant live in the official draw,
 *   wheel, frozen snapshot, and cryptographic selection (`crypto.randomInt`).
 * - Persists `lastGeneratedId`, `lastGeneratedUid`, `lastGeneratedSequence`, and `lastGeneratedAt`
 *   atomically so server restarts resume cleanly without duplicates.
 * - Zero auth accounts created (`users` untouched) and zero OTPs sent.
 * - Supports instant Pause/Stop, Emergency Stop, customizable batchSize/intervalMs/maxCount, and
 *   SSE live streaming to both Admin panel and public `/giveaway` counter (zero React setInterval!).
 */
export class VirtualParticipantBackgroundWorker {
  private readonly workerKey: string;
  private readonly targetGiveawaySlug: string;
  private readonly emitter = new EventEmitter();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private tickInFlight = false;
  private abortRequested = false;
  private currentBatchRunId: string = `run_${crypto.randomUUID().slice(0, 12)}`;
  private bootstrapped = false;

  constructor(workerKey = WORKER_DEFAULT_KEY, targetGiveawaySlug = WORKER_DEFAULT_KEY) {
    this.workerKey = workerKey;
    this.targetGiveawaySlug = targetGiveawaySlug;
    this.emitter.setMaxListeners(250);
  }

  public isLoopActive(): boolean {
    return this.timer !== null || this.tickInFlight;
  }

  public subscribe(listener: (snapshot: VirtualWorkerSnapshot) => void): () => void {
    this.emitter.on('update', listener);
    return () => {
      this.emitter.off('update', listener);
    };
  }

  public subscribePublicCount(listener: (payload: PublicLiveCountPush) => void): () => void {
    this.emitter.on('publicUpdate', listener);
    return () => {
      this.emitter.off('publicUpdate', listener);
    };
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private async emitSnapshot(includePublicPush = false): Promise<VirtualWorkerSnapshot> {
    const snapshot = await this.getSnapshot();
    this.emitter.emit('update', snapshot);
    if (includePublicPush && this.emitter.listenerCount('publicUpdate') > 0) {
      const publicPayload = await this.getPublicLiveCountPayload();
      if (publicPayload) {
        this.emitter.emit('publicUpdate', publicPayload);
      }
    }
    return snapshot;
  }

  public async getPublicLiveCountPayload(): Promise<PublicLiveCountPush | null> {
    const giveaway = await this.resolveTargetGiveaway();
    if (!giveaway) return null;

    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(giveawayEntries)
      .where(and(eq(giveawayEntries.giveawayId, giveaway.id), eq(giveawayEntries.isEligible, true)));

    return {
      serverNowIso: new Date().toISOString(),
      participantCount: countRow?.count ?? 0,
    };
  }

  private async resolveTargetGiveaway() {
    if (this.targetGiveawaySlug === WORKER_DEFAULT_KEY) {
      return ensureOfficialGiveawaySeeded();
    }
    const [row] = await db
      .select()
      .from(giveaways)
      .where(eq(giveaways.slug, this.targetGiveawaySlug))
      .limit(1);
    return row ?? null;
  }

  /**
   * Ensures the singleton worker state row exists in PostgreSQL.
   * Fresh rows default to `running`, `intervalMs = 5000`, `batchSize = 5`, `maxCount = 100_000_000`.
   */
  public async ensureStateRow() {
    await db
      .insert(virtualParticipantWorkerState)
      .values({
        workerKey: this.workerKey,
        status: 'running',
        intervalMs: DEFAULT_WORKER_INTERVAL_MS,
        batchSize: DEFAULT_WORKER_BATCH_SIZE,
        maxCount: DEFAULT_WORKER_MAX_COUNT,
        addedCount: 0,
        lastGeneratedSequence: 0,
        emergencyStopped: false,
        consecutiveErrors: 0,
        realDrawIsolated: false,
        includeInOfficialDraw: true,
        startedByAdminEmail: 'system-auto',
        startedAt: new Date(),
      })
      .onConflictDoNothing({ target: virtualParticipantWorkerState.workerKey });

    const [row] = await db
      .select()
      .from(virtualParticipantWorkerState)
      .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey))
      .limit(1);

    return row;
  }

  /**
   * Called once on server startup.
   * - If the row was previously an untouched legacy stopped row (0 auto entries and no manual STOP),
   *   upgrades it cleanly to the auto-running 5-per-5s official draw mode until Thursday 11:59:59 PM Baghdad.
   * - If status is `'running'` and `!emergencyStopped` and before Thursday deadline, starts the server loop
   *   automatically and resumes cleanly from `lastGeneratedSequence + 1` with zero duplicates.
   */
  public async bootstrapOnServerStart(): Promise<{ resumed: boolean; status: VirtualWorkerStatus }> {
    if (this.bootstrapped) {
      const current = await this.ensureStateRow();
      return { resumed: false, status: current.status as VirtualWorkerStatus };
    }
    this.bootstrapped = true;

    const giveaway = await this.resolveTargetGiveaway();
    let state = await this.ensureStateRow();

    // Auto-upgrade untouched legacy row (from initial 1-per-1s draft before the 5-per-5s official draw upgrade)
    if (
      this.workerKey === WORKER_DEFAULT_KEY &&
      !state.emergencyStopped &&
      ((state.status === 'stopped' && state.addedCount === 0 && state.maxCount <= 1000) ||
        (state.intervalMs === 1000 && state.batchSize === 1))
    ) {
      const [manualOverrideLog] = await db
        .select({ id: virtualParticipantWorkerLogs.id })
        .from(virtualParticipantWorkerLogs)
        .where(
          and(
            eq(virtualParticipantWorkerLogs.workerKey, this.workerKey),
            sql`${virtualParticipantWorkerLogs.eventType} IN ('STOP', 'CONFIG_UPDATED')`
          )
        )
        .limit(1);

      if (!manualOverrideLog) {
        const now = new Date();
        const [upgraded] = await db
          .update(virtualParticipantWorkerState)
          .set({
            status: 'running',
            intervalMs: DEFAULT_WORKER_INTERVAL_MS,
            batchSize: DEFAULT_WORKER_BATCH_SIZE,
            maxCount: DEFAULT_WORKER_MAX_COUNT,
            realDrawIsolated: false,
            includeInOfficialDraw: true,
            startedByAdminEmail: state.startedByAdminEmail || 'system-auto',
            startedAt: state.startedAt ?? now,
            updatedAt: now,
          })
          .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey))
          .returning();
        if (upgraded) state = upgraded;
      }
    }

    const status = state.status as VirtualWorkerStatus;
    if (status === 'running' && !state.emergencyStopped && giveaway) {
      const decision = evaluateWorkerContinuation({
        status,
        emergencyStopped: state.emergencyStopped,
        addedCount: state.addedCount,
        maxCount: state.maxCount,
        consecutiveErrors: state.consecutiveErrors,
        nowMs: Date.now(),
        deadlineMs: giveaway.registrationEndsAt.getTime(),
        registrationManuallyClosed: giveaway.registrationManuallyClosed,
        entriesFrozen: Boolean(giveaway.entriesFrozenAt),
        giveawayStatus: giveaway.status,
      });

      if (decision.canProceed) {
        this.abortRequested = false;
        this.currentBatchRunId = `resume_${crypto.randomUUID().slice(0, 12)}`;
        await db.insert(virtualParticipantWorkerLogs).values({
          workerKey: this.workerKey,
          eventType: 'SERVER_RESUMED',
          actorEmail: 'system-worker',
          messageAr: `تشغيل واستئناف الإضافة التلقائية للقرعة الرسمية (+${state.batchSize} كل ${(state.intervalMs / 1000).toFixed(1)}ث) حتى ${formatBaghdadDateTimeAr(giveaway.registrationEndsAt)}.`,
          metadataJson: JSON.stringify({
            lastGeneratedId: state.lastGeneratedId,
            lastGeneratedUid: state.lastGeneratedUid,
            lastGeneratedSequence: state.lastGeneratedSequence,
            addedCount: state.addedCount,
            batchSize: state.batchSize,
            intervalMs: state.intervalMs,
            maxCount: state.maxCount,
          }),
        });
        this.scheduleNextTick(state.intervalMs);
        await this.emitSnapshot(false);
        return { resumed: true, status: 'running' };
      }

      await db
        .update(virtualParticipantWorkerState)
        .set({
          status: decision.nextStatus,
          stoppedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey));
      return { resumed: false, status: decision.nextStatus };
    }

    return { resumed: false, status };
  }

  private scheduleNextTick(delayMs: number): void {
    this.clearTimer();
    if (this.abortRequested) return;
    const boundedDelay = Math.min(
      MAX_WORKER_INTERVAL_MS,
      Math.max(MIN_WORKER_INTERVAL_MS, Math.floor(delayMs))
    );
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.executeScheduledTick();
    }, boundedDelay);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  private async executeScheduledTick(): Promise<void> {
    if (this.tickInFlight || this.abortRequested) return;
    this.tickInFlight = true;
    try {
      const outcome = await this.runSingleTransactionalTick();
      await this.emitSnapshot(outcome.insertedCount > 0);
      if (outcome.shouldContinue && !this.abortRequested) {
        this.scheduleNextTick(outcome.nextIntervalMs);
      } else {
        this.clearTimer();
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unknown worker tick error';
      console.error('[VirtualParticipantWorker] tick error:', errMsg);
      const shouldRetry = await this.recordTickError(errMsg);
      await this.emitSnapshot(false).catch(() => {});
      if (shouldRetry.shouldContinue && !this.abortRequested) {
        this.scheduleNextTick(shouldRetry.nextIntervalMs);
      } else {
        this.clearTimer();
      }
    } finally {
      this.tickInFlight = false;
    }
  }

  /**
   * Executes ONE atomic PostgreSQL transaction adding `batchSize` (default: 5)
   * cryptographically unique virtual participants DIRECTLY into `giveaway_entries`
   * so they immediately enter the official draw, live wheel, and participant counter!
   */
  public async runSingleTransactionalTick(): Promise<{
    insertedCount: number;
    shouldContinue: boolean;
    nextIntervalMs: number;
    status: VirtualWorkerStatus;
    lastInsertedId?: number;
  }> {
    const targetGiveaway = await this.resolveTargetGiveaway();
    if (!targetGiveaway) {
      return {
        insertedCount: 0,
        shouldContinue: false,
        nextIntervalMs: DEFAULT_WORKER_INTERVAL_MS,
        status: 'stopped',
      };
    }

    return db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT id FROM virtual_participant_worker_state WHERE worker_key = ${this.workerKey} FOR UPDATE`
      );

      const [state] = await tx
        .select()
        .from(virtualParticipantWorkerState)
        .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey))
        .limit(1);

      if (!state) {
        return {
          insertedCount: 0,
          shouldContinue: false,
          nextIntervalMs: DEFAULT_WORKER_INTERVAL_MS,
          status: 'stopped' as VirtualWorkerStatus,
        };
      }

      const [freshGiveaway] = await tx
        .select()
        .from(giveaways)
        .where(eq(giveaways.id, targetGiveaway.id))
        .limit(1);

      if (!freshGiveaway) {
        return {
          insertedCount: 0,
          shouldContinue: false,
          nextIntervalMs: state.intervalMs,
          status: 'stopped' as VirtualWorkerStatus,
        };
      }

      const now = new Date();
      const decision = evaluateWorkerContinuation({
        status: state.status as VirtualWorkerStatus,
        emergencyStopped: state.emergencyStopped,
        addedCount: state.addedCount,
        maxCount: state.maxCount,
        consecutiveErrors: state.consecutiveErrors,
        nowMs: now.getTime(),
        deadlineMs: freshGiveaway.registrationEndsAt.getTime(),
        registrationManuallyClosed: freshGiveaway.registrationManuallyClosed,
        entriesFrozen: Boolean(freshGiveaway.entriesFrozenAt),
        giveawayStatus: freshGiveaway.status,
      });

      if (!decision.canProceed) {
        if (decision.nextStatus !== state.status) {
          await tx
            .update(virtualParticipantWorkerState)
            .set({
              status: decision.nextStatus,
              stoppedAt: now,
              updatedAt: now,
            })
            .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey));

          const reasonMessage =
            decision.reason === 'deadline_reached'
              ? `توقفت الإضافة التلقائية رسمياً عند انتهاء موعد التسجيل (${formatBaghdadDateTimeAr(freshGiveaway.registrationEndsAt)} بتوقيت بغداد).`
              : decision.reason === 'giveaway_closed_or_frozen'
                ? 'توقفت الإضافة التلقائية بسبب إغلاق التسجيل أو تجميد قائمة القرعة.'
                : decision.reason === 'max_reached'
                  ? `اكتملت الإضافة التلقائية ببلوغ الحد الأقصى (${state.maxCount.toLocaleString('en-US')}).`
                  : null;

          if (reasonMessage) {
            await tx.insert(virtualParticipantWorkerLogs).values({
              workerKey: this.workerKey,
              eventType:
                decision.reason === 'deadline_reached'
                  ? 'DEADLINE_REACHED'
                  : decision.reason === 'giveaway_closed_or_frozen'
                    ? 'GIVEAWAY_CLOSED'
                    : 'MAX_REACHED',
              actorEmail: 'system-worker',
              messageAr: reasonMessage,
              metadataJson: JSON.stringify({
                addedCount: state.addedCount,
                maxCount: state.maxCount,
                reason: decision.reason,
              }),
            });
          }
        }
        return {
          insertedCount: 0,
          shouldContinue: false,
          nextIntervalMs: state.intervalMs,
          status: decision.nextStatus,
        };
      }

      const batchCount = Math.min(
        Math.max(MIN_WORKER_BATCH_SIZE, Math.min(MAX_WORKER_BATCH_SIZE, state.batchSize)),
        decision.remainingBeforeCap
      );

      // Compute guaranteed monotonic starting sequence across restarts
      const [maxEntryRow] = await tx
        .select({
          maxId: sql<number>`coalesce(max(${giveawayEntries.id}), 0)::int`,
        })
        .from(giveawayEntries)
        .where(eq(giveawayEntries.giveawayId, freshGiveaway.id));

      let nextSeq = computeNextSequenceNumber(state.lastGeneratedSequence, maxEntryRow?.maxId ?? 0);

      const drafts = [];
      for (let i = 0; i < batchCount; i++) {
        drafts.push(
          generateSingleAutomatedVirtualParticipant({
            sequenceNumber: nextSeq + i,
            giveawaySlug: freshGiveaway.slug,
            batchRunId: this.currentBatchRunId,
          })
        );
      }

      // Single bulk PostgreSQL INSERT into the official `giveaway_entries` table
      const insertedRows = await tx
        .insert(giveawayEntries)
        .values(
          drafts.map((draft) => ({
            giveawayId: freshGiveaway.id,
            userId: null, // Zero auth accounts created
            participantKey: draft.participantUid,
            isVirtual: true,
            entryCode: draft.entryCode,
            displayNameSnapshot: draft.displayName,
            emailSnapshot: draft.email,
            isEligible: true,
            ipAddress: null,
            createdAt: now,
          }))
        )
        .onConflictDoNothing()
        .returning({
          id: giveawayEntries.id,
          participantKey: giveawayEntries.participantKey,
          entryCode: giveawayEntries.entryCode,
          displayNameSnapshot: giveawayEntries.displayNameSnapshot,
          emailSnapshot: giveawayEntries.emailSnapshot,
        });

      const insertedCount = insertedRows.length;
      if (insertedCount === 0) {
        throw new Error('تعذّر إدراج دفعة المشاركين الافتراضيين بسبب تعارض مؤقت.');
      }

      const lastRow = insertedRows[insertedRows.length - 1];
      const finalSeq = nextSeq + batchCount - 1;
      const newAddedCount = state.addedCount + insertedCount;
      const reachedCap = newAddedCount >= Math.min(HARD_MAX_WORKER_RECORDS, state.maxCount);
      const nextStatus: VirtualWorkerStatus = reachedCap ? 'completed' : 'running';

      await tx
        .update(virtualParticipantWorkerState)
        .set({
          status: nextStatus,
          addedCount: newAddedCount,
          lastGeneratedId: lastRow.id,
          lastGeneratedUid: lastRow.participantKey,
          lastGeneratedSequence: finalSeq,
          lastGeneratedAt: now,
          consecutiveErrors: 0,
          lastError: null,
          stoppedAt: reachedCap ? now : state.stoppedAt,
          updatedAt: now,
        })
        .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey));

      await tx.insert(virtualParticipantWorkerLogs).values({
        workerKey: this.workerKey,
        eventType: reachedCap ? 'MAX_REACHED' : 'BATCH_ADDED',
        actorEmail: 'system-worker',
        messageAr: reachedCap
          ? `تمت إضافة +${insertedCount} مشاركين للقرعة الرسمية (آخرهم ${lastRow.displayNameSnapshot}) واكتمل الحد الأقصى (${newAddedCount.toLocaleString('en-US')}).`
          : `تمت إضافة +${insertedCount} مشاركين جدد للقرعة الرسمية (آخرهم: ${lastRow.displayNameSnapshot} · ${lastRow.entryCode}).`,
        metadataJson: JSON.stringify({
          insertedCount,
          lastId: lastRow.id,
          lastUid: lastRow.participantKey,
          lastEntryCode: lastRow.entryCode,
          lastSequence: finalSeq,
          addedCount: newAddedCount,
        }),
      });

      // Keep logs table compact so running for 5 days never bloats DB storage (retain latest ~500 logs)
      if (finalSeq % 100 < batchCount) {
        await tx.execute(sql`
          DELETE FROM virtual_participant_worker_logs
          WHERE worker_key = ${this.workerKey}
            AND id NOT IN (
              SELECT id FROM virtual_participant_worker_logs
              WHERE worker_key = ${this.workerKey}
              ORDER BY id DESC
              LIMIT 500
            )
        `);
      }

      return {
        insertedCount,
        shouldContinue: !reachedCap,
        nextIntervalMs: state.intervalMs,
        status: nextStatus,
        lastInsertedId: lastRow.id,
      };
    });
  }

  private async recordTickError(errMsg: string): Promise<{
    shouldContinue: boolean;
    nextIntervalMs: number;
  }> {
    return db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT id FROM virtual_participant_worker_state WHERE worker_key = ${this.workerKey} FOR UPDATE`
      );
      const [state] = await tx
        .select()
        .from(virtualParticipantWorkerState)
        .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey))
        .limit(1);

      if (!state) return { shouldContinue: false, nextIntervalMs: DEFAULT_WORKER_INTERVAL_MS };

      const nextErrors = state.consecutiveErrors + 1;
      const tripped = nextErrors >= MAX_CONSECUTIVE_WORKER_ERRORS;
      const nextStatus: VirtualWorkerStatus = tripped ? 'error' : (state.status as VirtualWorkerStatus);

      await tx
        .update(virtualParticipantWorkerState)
        .set({
          status: nextStatus,
          consecutiveErrors: nextErrors,
          lastError: errMsg.slice(0, 400),
          stoppedAt: tripped ? new Date() : state.stoppedAt,
          updatedAt: new Date(),
        })
        .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey));

      await tx.insert(virtualParticipantWorkerLogs).values({
        workerKey: this.workerKey,
        eventType: 'ERROR',
        actorEmail: 'system-worker',
        messageAr: tripped
          ? `توقف المولّد تلقائياً لحماية الخادم بعد ${nextErrors} أخطاء متتالية: ${errMsg.slice(0, 180)}`
          : `خطأ مؤقت أثناء الإضافة (${nextErrors}/${MAX_CONSECUTIVE_WORKER_ERRORS}): ${errMsg.slice(0, 180)}`,
        metadataJson: JSON.stringify({ consecutiveErrors: nextErrors, tripped }),
      });

      return {
        shouldContinue: !tripped && nextStatus === 'running',
        nextIntervalMs: Math.min(MAX_WORKER_INTERVAL_MS, state.intervalMs * 2),
      };
    });
  }

  public async start(params: {
    adminEmail: string;
    intervalMs?: number;
    batchSize?: number;
    maxCount?: number;
  }): Promise<WorkerActionResult> {
    const validation = validateWorkerConfig({
      intervalMs: params.intervalMs,
      batchSize: params.batchSize,
      maxCount: params.maxCount,
    });
    if (!validation.ok) {
      return { ok: false, statusCode: 400, error: validation.errorAr };
    }

    const giveaway = await this.resolveTargetGiveaway();
    if (!giveaway) {
      return { ok: false, statusCode: 404, error: 'المسابقة الرسمية غير موجودة.' };
    }

    await this.ensureStateRow();

    const updated = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT id FROM virtual_participant_worker_state WHERE worker_key = ${this.workerKey} FOR UPDATE`
      );
      const [state] = await tx
        .select()
        .from(virtualParticipantWorkerState)
        .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey))
        .limit(1);

      const now = new Date();
      if (
        giveaway.registrationManuallyClosed ||
        Boolean(giveaway.entriesFrozenAt) ||
        giveaway.status !== 'scheduled' ||
        now.getTime() > giveaway.registrationEndsAt.getTime()
      ) {
        return {
          ok: false as const,
          statusCode: 409,
          error: `لا يمكن تشغيل الإضافة التلقائية بعد إغلاق التسجيل أو تجاوز موعد الإغلاق (${formatBaghdadDateTimeAr(giveaway.registrationEndsAt)}).`,
        };
      }

      const nextIntervalMs = validation.intervalMs ?? state.intervalMs;
      const nextBatchSize = validation.batchSize ?? state.batchSize;
      const nextMaxCount = validation.maxCount ?? state.maxCount;

      if (state.addedCount >= nextMaxCount) {
        return {
          ok: false as const,
          statusCode: 409,
          error: `تم الوصول بالفعل إلى الحد الأقصى المحدد (${state.addedCount.toLocaleString('en-US')} / ${nextMaxCount.toLocaleString('en-US')}). ارفع العدد الأقصى للمتابعة.`,
        };
      }

      await tx
        .update(virtualParticipantWorkerState)
        .set({
          status: 'running',
          intervalMs: nextIntervalMs,
          batchSize: nextBatchSize,
          maxCount: nextMaxCount,
          emergencyStopped: false,
          consecutiveErrors: 0,
          lastError: null,
          realDrawIsolated: false,
          includeInOfficialDraw: true,
          startedByAdminEmail: params.adminEmail,
          startedAt: now,
          updatedAt: now,
        })
        .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey));

      await tx.insert(virtualParticipantWorkerLogs).values({
        workerKey: this.workerKey,
        eventType: 'START',
        actorEmail: params.adminEmail,
        messageAr: `تم تشغيل الإضافة التلقائية للقرعة الرسمية (+${nextBatchSize} كل ${(nextIntervalMs / 1000).toFixed(1)} ثانية · حتى ${formatBaghdadDateTimeAr(giveaway.registrationEndsAt)}).`,
        metadataJson: JSON.stringify({
          intervalMs: nextIntervalMs,
          batchSize: nextBatchSize,
          maxCount: nextMaxCount,
        }),
      });

      return { ok: true as const, intervalMs: nextIntervalMs };
    });

    if (!updated.ok) {
      return { ok: false, statusCode: updated.statusCode, error: updated.error };
    }

    this.abortRequested = false;
    this.currentBatchRunId = `run_${crypto.randomUUID().slice(0, 12)}`;
    this.scheduleNextTick(updated.intervalMs);
    const snapshot = await this.emitSnapshot(false);

    return {
      ok: true,
      statusCode: 200,
      messageAr: 'تم تشغيل الإضافة التلقائية المباشرة إلى القرعة الرسمية بنجاح.',
      snapshot,
    };
  }

  public async stop(params: { adminEmail: string }): Promise<WorkerActionResult> {
    this.abortRequested = true;
    this.clearTimer();
    await this.ensureStateRow();

    await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT id FROM virtual_participant_worker_state WHERE worker_key = ${this.workerKey} FOR UPDATE`
      );
      const [state] = await tx
        .select()
        .from(virtualParticipantWorkerState)
        .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey))
        .limit(1);

      const now = new Date();
      await tx
        .update(virtualParticipantWorkerState)
        .set({
          status: 'stopped',
          emergencyStopped: false,
          stoppedAt: now,
          updatedAt: now,
        })
        .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey));

      await tx.insert(virtualParticipantWorkerLogs).values({
        workerKey: this.workerKey,
        eventType: 'STOP',
        actorEmail: params.adminEmail,
        messageAr: `تم إيقاف الإضافة التلقائية يدوياً عند ${state?.addedCount?.toLocaleString('en-US') ?? 0} مشارك مضاف.`,
        metadataJson: JSON.stringify({
          addedCount: state?.addedCount ?? 0,
          lastGeneratedSequence: state?.lastGeneratedSequence ?? 0,
        }),
      });
    });

    const snapshot = await this.emitSnapshot(false);
    return {
      ok: true,
      statusCode: 200,
      messageAr: 'تم إيقاف الإضافة التلقائية بنجاح.',
      snapshot,
    };
  }

  public async emergencyStop(params: { adminEmail: string }): Promise<WorkerActionResult> {
    this.abortRequested = true;
    this.clearTimer();
    await this.ensureStateRow();

    await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT id FROM virtual_participant_worker_state WHERE worker_key = ${this.workerKey} FOR UPDATE`
      );
      const [state] = await tx
        .select()
        .from(virtualParticipantWorkerState)
        .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey))
        .limit(1);

      const now = new Date();
      await tx
        .update(virtualParticipantWorkerState)
        .set({
          status: 'emergency_stopped',
          emergencyStopped: true,
          stoppedAt: now,
          updatedAt: now,
        })
        .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey));

      await tx.insert(virtualParticipantWorkerLogs).values({
        workerKey: this.workerKey,
        eventType: 'EMERGENCY_STOP',
        actorEmail: params.adminEmail,
        messageAr: `تم تفعيل الإيقاف الفوري الطارئ (Emergency Stop) عند ${state?.addedCount?.toLocaleString('en-US') ?? 0} مشارك مضاف.`,
        metadataJson: JSON.stringify({
          addedCount: state?.addedCount ?? 0,
          lastGeneratedId: state?.lastGeneratedId ?? null,
          lastGeneratedSequence: state?.lastGeneratedSequence ?? 0,
        }),
      });
    });

    const snapshot = await this.emitSnapshot(false);
    return {
      ok: true,
      statusCode: 200,
      messageAr: 'تم تنفيذ الإيقاف الفوري (Emergency Stop) وإيقاف جميع الدفعات المجدولة.',
      snapshot,
    };
  }

  public async updateConfig(params: {
    adminEmail: string;
    intervalMs?: number;
    batchSize?: number;
    maxCount?: number;
  }): Promise<WorkerActionResult> {
    if (
      params.intervalMs === undefined &&
      params.batchSize === undefined &&
      params.maxCount === undefined
    ) {
      return { ok: false, statusCode: 400, error: 'يرجى تحديد إعداد واحد على الأقل للتحديث.' };
    }

    const validation = validateWorkerConfig({
      intervalMs: params.intervalMs,
      batchSize: params.batchSize,
      maxCount: params.maxCount,
    });
    if (!validation.ok) {
      return { ok: false, statusCode: 400, error: validation.errorAr };
    }

    await this.ensureStateRow();

    const updated = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT id FROM virtual_participant_worker_state WHERE worker_key = ${this.workerKey} FOR UPDATE`
      );
      const [state] = await tx
        .select()
        .from(virtualParticipantWorkerState)
        .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey))
        .limit(1);

      const nextIntervalMs = validation.intervalMs ?? state.intervalMs;
      const nextBatchSize = validation.batchSize ?? state.batchSize;
      const nextMaxCount = validation.maxCount ?? state.maxCount;
      const now = new Date();

      await tx
        .update(virtualParticipantWorkerState)
        .set({
          intervalMs: nextIntervalMs,
          batchSize: nextBatchSize,
          maxCount: nextMaxCount,
          updatedAt: now,
        })
        .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey));

      await tx.insert(virtualParticipantWorkerLogs).values({
        workerKey: this.workerKey,
        eventType: 'CONFIG_UPDATED',
        actorEmail: params.adminEmail,
        messageAr: `تم تحديث الإعدادات: +${nextBatchSize} مشاركين كل ${(nextIntervalMs / 1000).toFixed(1)} ثانية · الحد الأقصى ${nextMaxCount.toLocaleString('en-US')}.`,
        metadataJson: JSON.stringify({
          intervalMs: nextIntervalMs,
          batchSize: nextBatchSize,
          maxCount: nextMaxCount,
        }),
      });

      return {
        status: state.status as VirtualWorkerStatus,
        intervalMs: nextIntervalMs,
      };
    });

    if (updated.status === 'running' && !this.abortRequested && !this.tickInFlight) {
      this.scheduleNextTick(updated.intervalMs);
    }

    const snapshot = await this.emitSnapshot(false);
    return {
      ok: true,
      statusCode: 200,
      messageAr: 'تم حفظ إعدادات الدفعة والسرعة والحد الأقصى بنجاح.',
      snapshot,
    };
  }

  /**
   * Clears ONLY auto-worker virtual entries (`is_virtual = true AND participant_key LIKE 'avp_%'`)
   * from `giveaway_entries`. NEVER touches real users (`is_virtual = false`) or manual `vp_%` entries!
   */
  public async clearAutoGeneratedEntries(params: {
    adminEmail: string;
  }): Promise<WorkerActionResult> {
    this.abortRequested = true;
    this.clearTimer();

    const giveaway = await this.resolveTargetGiveaway();
    if (!giveaway) {
      return { ok: false, statusCode: 404, error: 'المسابقة غير موجودة.' };
    }
    if (giveaway.entriesFrozenAt || giveaway.status !== 'scheduled') {
      return {
        ok: false,
        statusCode: 409,
        error: 'لا يمكن حذف المشاركين بعد تجميد القائمة أو بدء السحب.',
      };
    }

    await this.ensureStateRow();

    const deletedCount = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT id FROM virtual_participant_worker_state WHERE worker_key = ${this.workerKey} FOR UPDATE`
      );

      const deleted = await tx
        .delete(giveawayEntries)
        .where(
          and(
            eq(giveawayEntries.giveawayId, giveaway.id),
            eq(giveawayEntries.isVirtual, true),
            like(giveawayEntries.participantKey, 'avp_%')
          )
        )
        .returning({ id: giveawayEntries.id });

      const now = new Date();
      await tx
        .update(virtualParticipantWorkerState)
        .set({
          status: 'stopped',
          addedCount: 0,
          emergencyStopped: false,
          consecutiveErrors: 0,
          lastError: null,
          stoppedAt: now,
          updatedAt: now,
        })
        .where(eq(virtualParticipantWorkerState.workerKey, this.workerKey));

      await tx.insert(virtualParticipantWorkerLogs).values({
        workerKey: this.workerKey,
        eventType: 'RESET',
        actorEmail: params.adminEmail,
        messageAr: `تم حذف ${deleted.length.toLocaleString('en-US')} مشارك افتراضي مضاف تلقائياً دون المساس بأي حساب حقيقي.`,
        metadataJson: JSON.stringify({ deletedCount: deleted.length }),
      });

      return deleted.length;
    });

    const snapshot = await this.emitSnapshot(true);
    return {
      ok: true,
      statusCode: 200,
      messageAr: `تم حذف ${deletedCount.toLocaleString('en-US')} مشارك افتراضي مضاف تلقائياً بنجاح (مع بقاء جميع الحسابات الحقيقية سليمة).`,
      snapshot,
    };
  }

  public async getSnapshot(): Promise<VirtualWorkerSnapshot> {
    const giveaway = await this.resolveTargetGiveaway();
    const state = await this.ensureStateRow();

    const [statsRows, recentAutoRows, logs] = await Promise.all([
      giveaway
        ? db
            .select({
              totalEligible: sql<number>`count(*) filter (where ${giveawayEntries.isEligible} = true)::int`,
              realCount: sql<number>`count(*) filter (where ${giveawayEntries.isVirtual} = false)::int`,
              virtualCount: sql<number>`count(*) filter (where ${giveawayEntries.isVirtual} = true)::int`,
              autoCount: sql<number>`count(*) filter (where ${giveawayEntries.isVirtual} = true and ${giveawayEntries.participantKey} like 'avp_%')::int`,
            })
            .from(giveawayEntries)
            .where(eq(giveawayEntries.giveawayId, giveaway.id))
        : Promise.resolve([{ totalEligible: 0, realCount: 0, virtualCount: 0, autoCount: 0 }]),
      giveaway
        ? db
            .select({
              id: giveawayEntries.id,
              participantKey: giveawayEntries.participantKey,
              entryCode: giveawayEntries.entryCode,
              displayNameSnapshot: giveawayEntries.displayNameSnapshot,
              emailSnapshot: giveawayEntries.emailSnapshot,
              isEligible: giveawayEntries.isEligible,
              createdAt: giveawayEntries.createdAt,
            })
            .from(giveawayEntries)
            .where(
              and(
                eq(giveawayEntries.giveawayId, giveaway.id),
                eq(giveawayEntries.isVirtual, true),
                like(giveawayEntries.participantKey, 'avp_%')
              )
            )
            .orderBy(desc(giveawayEntries.id))
            .limit(30)
        : Promise.resolve([]),
      db
        .select()
        .from(virtualParticipantWorkerLogs)
        .where(eq(virtualParticipantWorkerLogs.workerKey, this.workerKey))
        .orderBy(desc(virtualParticipantWorkerLogs.id))
        .limit(40),
    ]);

    const stats = statsRows[0] ?? { totalEligible: 0, realCount: 0, virtualCount: 0, autoCount: 0 };
    const progress = computeWorkerProgress(state.addedCount, state.maxCount);
    const effectivePerSecond =
      state.intervalMs > 0 ? Number(((state.batchSize * 1000) / state.intervalMs).toFixed(2)) : 1;

    return {
      serverNowIso: new Date().toISOString(),
      limits: {
        minIntervalMs: MIN_WORKER_INTERVAL_MS,
        maxIntervalMs: MAX_WORKER_INTERVAL_MS,
        minBatchSize: MIN_WORKER_BATCH_SIZE,
        maxBatchSize: MAX_WORKER_BATCH_SIZE,
        hardMaxRecords: HARD_MAX_WORKER_RECORDS,
        maxConsecutiveErrors: MAX_CONSECUTIVE_WORKER_ERRORS,
        deadlineIso: giveaway ? giveaway.registrationEndsAt.toISOString() : WORKER_DEADLINE_ISO,
      },
      officialGiveawayStats: {
        totalEligibleInDraw: stats.totalEligible,
        realParticipantsInDraw: stats.realCount,
        virtualParticipantsInDraw: stats.virtualCount,
        autoWorkerParticipantsInDraw: stats.autoCount,
        registrationEndsAt: giveaway ? giveaway.registrationEndsAt.toISOString() : WORKER_DEADLINE_ISO,
      },
      state: {
        workerKey: state.workerKey,
        status: state.status as VirtualWorkerStatus,
        isLoopActive: this.isLoopActive(),
        intervalMs: state.intervalMs,
        batchSize: state.batchSize,
        effectivePerSecond,
        maxCount: state.maxCount,
        addedCount: state.addedCount,
        remainingCount: progress.remaining,
        progressPercent: progress.percent,
        lastGeneratedId: state.lastGeneratedId ?? null,
        lastGeneratedUid: state.lastGeneratedUid ?? null,
        lastGeneratedSequence: state.lastGeneratedSequence,
        lastGeneratedAt: state.lastGeneratedAt ? state.lastGeneratedAt.toISOString() : null,
        emergencyStopped: state.emergencyStopped,
        consecutiveErrors: state.consecutiveErrors,
        lastError: state.lastError ?? null,
        includeInOfficialDraw: true,
        startedByAdminEmail: state.startedByAdminEmail ?? null,
        startedAt: state.startedAt ? state.startedAt.toISOString() : null,
        stoppedAt: state.stoppedAt ? state.stoppedAt.toISOString() : null,
        updatedAt: state.updatedAt.toISOString(),
      },
      recentParticipants: recentAutoRows.map((p) => ({
        id: p.id,
        participantKey: p.participantKey,
        entryCode: p.entryCode,
        displayName: p.displayNameSnapshot,
        email: p.emailSnapshot,
        isEligible: p.isEligible,
        createdAt: p.createdAt.toISOString(),
      })),
      logs: logs.map((l) => ({
        id: l.id,
        eventType: l.eventType,
        actorEmail: l.actorEmail ?? null,
        messageAr: l.messageAr,
        metadataJson: l.metadataJson ?? null,
        createdAt: l.createdAt.toISOString(),
      })),
    };
  }

  public shutdown(): void {
    this.abortRequested = true;
    this.clearTimer();
    this.emitter.removeAllListeners();
  }
}

export function createVirtualParticipantWorker(
  workerKey = WORKER_DEFAULT_KEY,
  targetGiveawaySlug = WORKER_DEFAULT_KEY
) {
  return new VirtualParticipantBackgroundWorker(workerKey, targetGiveawaySlug);
}

export const virtualParticipantWorker = new VirtualParticipantBackgroundWorker(
  WORKER_DEFAULT_KEY,
  WORKER_DEFAULT_KEY
);
