import crypto from 'crypto';
import type { Response } from 'express';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  giveawayAuditLogs,
  giveawayDraws,
  giveawayEntries,
  giveaways,
  siteSettings,
} from '../db/schema.ts';
import {
  buildPublicCelebrationPayload,
  CELEBRATION_COPY,
  CELEBRATION_SETTINGS_KEY,
  computeCelebrationAvailableActions,
  createDefaultStoredCelebrationState,
  parseStoredCelebrationState,
  sanitizeCelebrationDisplayName,
  validateAdminResetReason,
  type AdminCelebrationOverview,
  type PublicCelebrationState,
  type StoredCelebrationState,
} from '../utils/celebrationLogic.ts';
import { ensureOfficialGiveawaySeeded } from './giveawayService.ts';
import { logSecurityEvent } from './security.ts';

export interface CelebrationAdminActor {
  id: number;
  email: string;
}

interface CelebrationSseClient {
  id: string;
  res: Response;
  heartbeatTimer: NodeJS.Timeout;
}

const sseClients = new Map<string, CelebrationSseClient>();
let sseClientCounter = 0;

function writeCelebrationSseFrame(
  res: Response,
  event: 'celebration:state',
  payload: PublicCelebrationState
): boolean {
  if (res.writableEnded || res.destroyed) return false;
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

export function getCelebrationConnectedViewerCount(): number {
  return sseClients.size;
}

export function broadcastCelebrationState(stored: StoredCelebrationState): void {
  const payload = buildPublicCelebrationPayload(stored, new Date().toISOString());
  for (const [clientId, client] of sseClients.entries()) {
    if (!writeCelebrationSseFrame(client.res, 'celebration:state', payload)) {
      removeCelebrationSseClient(clientId);
    }
  }
}

export function removeCelebrationSseClient(clientId: string): void {
  const client = sseClients.get(clientId);
  if (!client) return;
  clearInterval(client.heartbeatTimer);
  sseClients.delete(clientId);
}

export async function registerCelebrationSseClient(res: Response): Promise<string> {
  const clientId = `cel_${Date.now()}_${++sseClientCounter}`;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const heartbeatTimer = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      removeCelebrationSseClient(clientId);
      return;
    }
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      removeCelebrationSseClient(clientId);
    }
  }, 20_000);
  if (typeof heartbeatTimer.unref === 'function') {
    heartbeatTimer.unref();
  }

  sseClients.set(clientId, {
    id: clientId,
    res,
    heartbeatTimer,
  });

  try {
    const initial = await getPublicCelebrationState();
    writeCelebrationSseFrame(res, 'celebration:state', initial);
  } catch (err) {
    console.error('Celebration SSE initial state error:', err);
  }

  return clientId;
}

async function getEligibleParticipantCount(giveawayId: number): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(giveawayEntries)
    .where(and(eq(giveawayEntries.giveawayId, giveawayId), eq(giveawayEntries.isEligible, true)));
  return row?.count ?? 0;
}

/**
 * Samples up to `sampleSize` real eligible participant display names efficiently even at 100k+ rows.
 * Strictly returns sanitized public display names ONLY — ZERO emails, ZERO user IDs, ZERO private PII.
 */
async function sampleRealParticipantTickerNames(
  giveawayId: number,
  eligibleCount: number,
  sampleSize = 60
): Promise<string[]> {
  if (eligibleCount <= 0) return [];

  const targetCount = Math.min(sampleSize, eligibleCount);
  const pickedNames: string[] = [];
  const seen = new Set<string>();

  if (eligibleCount <= 200) {
    const rows = await db
      .select({ displayNameSnapshot: giveawayEntries.displayNameSnapshot })
      .from(giveawayEntries)
      .where(and(eq(giveawayEntries.giveawayId, giveawayId), eq(giveawayEntries.isEligible, true)))
      .orderBy(asc(giveawayEntries.id))
      .limit(200);

    // Fisher-Yates shuffle via crypto.randomInt
    const copy = rows.map((r) => sanitizeCelebrationDisplayName(r.displayNameSnapshot));
    for (let i = copy.length - 1; i > 0; i--) {
      const j = crypto.randomInt(0, i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    for (const name of copy) {
      if (!seen.has(name)) {
        seen.add(name);
        pickedNames.push(name);
      }
      if (pickedNames.length >= targetCount) break;
    }
    return pickedNames;
  }

  // Fast bounded stride sampling across large pools (e.g. 103k+ rows) using 4 random windows
  const windowCount = 4;
  const perWindow = Math.ceil(targetCount / windowCount) + 6;
  const maxOffset = Math.max(0, eligibleCount - perWindow);

  for (let w = 0; w < windowCount; w++) {
    const randomOffset = maxOffset > 0 ? crypto.randomInt(0, maxOffset + 1) : 0;
    const rows = await db
      .select({ displayNameSnapshot: giveawayEntries.displayNameSnapshot })
      .from(giveawayEntries)
      .where(and(eq(giveawayEntries.giveawayId, giveawayId), eq(giveawayEntries.isEligible, true)))
      .orderBy(asc(giveawayEntries.id))
      .limit(perWindow)
      .offset(randomOffset);

    for (const r of rows) {
      const safe = sanitizeCelebrationDisplayName(r.displayNameSnapshot);
      if (!seen.has(safe)) {
        seen.add(safe);
        pickedNames.push(safe);
      }
    }
  }

  // Cryptographically shuffle final ticker names
  for (let i = pickedNames.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [pickedNames[i], pickedNames[j]] = [pickedNames[j], pickedNames[i]];
  }

  return pickedNames.slice(0, targetCount);
}

/**
 * Selects a real eligible participant using Node.js CSPRNG (`crypto.randomInt`).
 * If an official draw already exists in `giveaway_draws`, ALWAYS returns that exact official winner
 * so the celebration never conflicts with the official draw record.
 */
async function selectAuthoritativeWinnerFromDatabase(
  giveawayId: number,
  eligibleCount: number,
  adminEmail: string
): Promise<NonNullable<StoredCelebrationState['lockedWinner']> | null> {
  const [officialDraw] = await db
    .select()
    .from(giveawayDraws)
    .where(eq(giveawayDraws.giveawayId, giveawayId))
    .limit(1);

  if (officialDraw) {
    return {
      entryId: officialDraw.winnerEntryId,
      entryCode: officialDraw.winnerEntryCode,
      displayName: sanitizeCelebrationDisplayName(officialDraw.winnerDisplayName),
      selectedAtIso: officialDraw.startedAt.toISOString(),
      selectedByAdminEmail: officialDraw.initiatedByAdminEmail || adminEmail,
      selectionSource: 'official_draw',
    };
  }

  if (eligibleCount <= 0) return null;

  const randomIndex = crypto.randomInt(0, eligibleCount);
  const [winnerRow] = await db
    .select({
      id: giveawayEntries.id,
      entryCode: giveawayEntries.entryCode,
      displayNameSnapshot: giveawayEntries.displayNameSnapshot,
    })
    .from(giveawayEntries)
    .where(and(eq(giveawayEntries.giveawayId, giveawayId), eq(giveawayEntries.isEligible, true)))
    .orderBy(asc(giveawayEntries.id))
    .limit(1)
    .offset(randomIndex);

  if (!winnerRow) return null;

  return {
    entryId: winnerRow.id,
    entryCode: winnerRow.entryCode,
    displayName: sanitizeCelebrationDisplayName(winnerRow.displayNameSnapshot),
    selectedAtIso: new Date().toISOString(),
    selectedByAdminEmail: adminEmail,
    selectionSource: 'csprng_eligible_pool',
  };
}

async function readStoredCelebrationState(): Promise<{
  giveaway: typeof giveaways.$inferSelect;
  stored: StoredCelebrationState;
  eligibleCount: number;
}> {
  const giveaway = await ensureOfficialGiveawaySeeded();
  const [settingRow, eligibleCount] = await Promise.all([
    db
      .select({ value: siteSettings.value })
      .from(siteSettings)
      .where(eq(siteSettings.key, CELEBRATION_SETTINGS_KEY))
      .limit(1)
      .then((rows) => rows[0] ?? null),
    getEligibleParticipantCount(giveaway.id),
  ]);

  const fallbackIso = giveaway.drawScheduledAt.toISOString();
  const parsed = settingRow
    ? parseStoredCelebrationState(settingRow.value, fallbackIso)
    : createDefaultStoredCelebrationState(fallbackIso);

  const synced: StoredCelebrationState = {
    ...parsed,
    giveawaySlug: giveaway.slug,
    eventTitle: giveaway.title || CELEBRATION_COPY.eventTitle,
    drawScheduledAtIso: giveaway.drawScheduledAt.toISOString(),
    eligiblePoolCount: eligibleCount,
  };

  return { giveaway, stored: synced, eligibleCount };
}

async function persistStoredCelebrationState(next: StoredCelebrationState): Promise<void> {
  const now = new Date();
  const serialized = JSON.stringify(next);
  await db
    .insert(siteSettings)
    .values({
      key: CELEBRATION_SETTINGS_KEY,
      value: serialized,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: {
        value: serialized,
        updatedAt: now,
      },
    });
}

async function recordCelebrationAudit(params: {
  giveawayId: number;
  admin: CelebrationAdminActor;
  action: string;
  details: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
  severity?: 'info' | 'warning' | 'security';
}): Promise<void> {
  await db.insert(giveawayAuditLogs).values({
    giveawayId: params.giveawayId,
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: params.action,
    details: params.details,
    metadataJson: params.metadata ? JSON.stringify(params.metadata) : null,
    ipAddress: params.ipAddress ?? null,
  });

  await logSecurityEvent({
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: params.action,
    targetType: 'giveaway_celebration',
    targetId: String(params.giveawayId),
    ipAddress: params.ipAddress,
    severity: params.severity ?? 'security',
    details: params.details,
  });
}

// ============================================================
// PUBLIC READ API
// ============================================================

export async function getPublicCelebrationState(): Promise<PublicCelebrationState> {
  const { stored } = await readStoredCelebrationState();
  return buildPublicCelebrationPayload(stored, new Date().toISOString());
}

// ============================================================
// ADMIN OVERVIEW & CONTROL ACTIONS
// ============================================================

const CELEBRATION_AUDIT_ACTIONS = [
  'ADMIN_CELEBRATION_ENABLED',
  'ADMIN_CELEBRATION_START_LIVE_DRAW',
  'ADMIN_CELEBRATION_REVEAL_WINNER',
  'ADMIN_CELEBRATION_SHOW_WINNER',
  'ADMIN_CELEBRATION_ENDED',
  'ADMIN_CELEBRATION_RESET_EVENT',
];

export async function getAdminCelebrationOverview(): Promise<AdminCelebrationOverview> {
  const { giveaway, stored } = await readStoredCelebrationState();
  const auditRows = await db
    .select({
      id: giveawayAuditLogs.id,
      actorEmail: giveawayAuditLogs.actorEmail,
      action: giveawayAuditLogs.action,
      details: giveawayAuditLogs.details,
      createdAt: giveawayAuditLogs.createdAt,
    })
    .from(giveawayAuditLogs)
    .where(
      and(
        eq(giveawayAuditLogs.giveawayId, giveaway.id),
        inArray(giveawayAuditLogs.action, CELEBRATION_AUDIT_ACTIONS)
      )
    )
    .orderBy(desc(giveawayAuditLogs.createdAt))
    .limit(15);

  const isPubliclyRevealed =
    (stored.phase === 'winner_revealed' || stored.phase === 'winner_shown') &&
    stored.lockedWinner !== null;

  return {
    publicState: buildPublicCelebrationPayload(stored, new Date().toISOString()),
    connectedViewers: getCelebrationConnectedViewerCount(),
    updatedByAdminEmail: stored.updatedByAdminEmail,
    lockedWinnerPreview: stored.lockedWinner
      ? {
          ...stored.lockedWinner,
          isPubliclyRevealed,
        }
      : null,
    availableActions: computeCelebrationAvailableActions(stored),
    recentAuditLogs: auditRows.map((row) => ({
      id: row.id,
      actorEmail: row.actorEmail,
      action: row.action,
      details: row.details,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

/**
 * 1. Enable Celebration Mode (Pre-Draw Festive Atmosphere across all devices)
 */
export async function adminEnableCelebrationMode(params: {
  admin: CelebrationAdminActor;
  ipAddress?: string;
}): Promise<{ ok: true; overview: AdminCelebrationOverview }> {
  const { giveaway, stored } = await readStoredCelebrationState();
  const nowIso = new Date().toISOString();

  const next: StoredCelebrationState = {
    ...stored,
    phase: 'celebration',
    version: stored.version + 1,
    updatedAtIso: nowIso,
    updatedByAdminEmail: params.admin.email,
    celebrationStartedAtIso: stored.celebrationStartedAtIso || nowIso,
  };

  await persistStoredCelebrationState(next);
  await recordCelebrationAudit({
    giveawayId: giveaway.id,
    admin: params.admin,
    action: 'ADMIN_CELEBRATION_ENABLED',
    details: 'تفعيل وضع الاحتفال لمسابقة DABERHA AI MEGA GIVEAWAY 2026 لجميع الزوار.',
    metadata: { version: next.version, eventCycle: next.eventCycle },
    ipAddress: params.ipAddress,
    severity: 'info',
  });

  broadcastCelebrationState(next);
  return { ok: true, overview: await getAdminCelebrationOverview() };
}

/**
 * 2. Start Live Draw
 * - Strictly separates winner selection (locked server-side) from public reveal!
 * - Selects a real eligible participant via CSPRNG if none is locked yet (or syncs with official draw).
 * - NEVER changes an already-locked winner silently.
 * - Broadcasts `phase: 'live_draw'` with real sanitized participant names (`winner` remains strictly null publicly!).
 */
export async function adminStartCelebrationLiveDraw(params: {
  admin: CelebrationAdminActor;
  ipAddress?: string;
}): Promise<
  | { ok: true; overview: AdminCelebrationOverview; alreadyLockedWinner: boolean }
  | { ok: false; status: number; error: string }
> {
  const { giveaway, stored, eligibleCount } = await readStoredCelebrationState();
  if (eligibleCount <= 0) {
    return {
      ok: false,
      status: 400,
      error: 'لا يوجد مشاركون مؤهلون في قاعدة البيانات لبدء السحب المباشر.',
    };
  }

  const alreadyLockedWinner = stored.lockedWinner !== null;
  const lockedWinner =
    stored.lockedWinner ??
    (await selectAuthoritativeWinnerFromDatabase(giveaway.id, eligibleCount, params.admin.email));

  if (!lockedWinner) {
    return {
      ok: false,
      status: 400,
      error: 'تعذّر اختيار فائز مؤهل من قاعدة بيانات المشاركين.',
    };
  }

  const tickerNames = await sampleRealParticipantTickerNames(giveaway.id, eligibleCount, 64);
  const nowIso = new Date().toISOString();

  const next: StoredCelebrationState = {
    ...stored,
    phase: 'live_draw',
    version: stored.version + 1,
    updatedAtIso: nowIso,
    updatedByAdminEmail: params.admin.email,
    celebrationStartedAtIso: stored.celebrationStartedAtIso || nowIso,
    liveDrawStartedAtIso: nowIso,
    eligiblePoolCount: eligibleCount,
    tickerNames,
    lockedWinner,
  };

  await persistStoredCelebrationState(next);
  await recordCelebrationAudit({
    giveawayId: giveaway.id,
    admin: params.admin,
    action: 'ADMIN_CELEBRATION_START_LIVE_DRAW',
    details: alreadyLockedWinner
      ? `بدء بث وضع السحب المباشر (مع الحفاظ على الفائز المقفول مسبقاً ${lockedWinner.entryCode} دون تغيير).`
      : `بدء السحب المباشر واختيار الفائز الحقيقي مشفّراً من بين ${eligibleCount.toLocaleString('en-US')} مشارك مؤهل (مقفول بانتظار الإعلان: ${lockedWinner.entryCode}).`,
    metadata: {
      version: next.version,
      eventCycle: next.eventCycle,
      eligiblePoolCount: eligibleCount,
      lockedWinnerEntryId: lockedWinner.entryId,
      lockedWinnerEntryCode: lockedWinner.entryCode,
      selectionSource: lockedWinner.selectionSource,
      alreadyLockedWinner,
    },
    ipAddress: params.ipAddress,
    severity: 'security',
  });

  broadcastCelebrationState(next);
  return {
    ok: true,
    alreadyLockedWinner,
    overview: await getAdminCelebrationOverview(),
  };
}

/**
 * 3. Reveal Winner
 * - Requires a server-locked winner first (enforcing separation between Selection & Reveal).
 * - Idempotent: if already revealed in this cycle, NEVER re-triggers duplicate reveal or changes winner!
 * - Broadcasts `phase: 'winner_revealed'` with unified winner name & unique revealEventId to all devices.
 */
export async function adminRevealCelebrationWinner(params: {
  admin: CelebrationAdminActor;
  ipAddress?: string;
}): Promise<
  | { ok: true; alreadyRevealed: boolean; overview: AdminCelebrationOverview }
  | { ok: false; status: number; error: string }
> {
  const { giveaway, stored } = await readStoredCelebrationState();
  if (!stored.lockedWinner) {
    return {
      ok: false,
      status: 400,
      error: 'يجب بدء السحب المباشر (Start Live Draw) لاختيار الفائز المؤهل أولاً قبل إعلان النتيجة.',
    };
  }

  // Prevent duplicate winner reveal & never mutate the locked winner
  if (stored.phase === 'winner_revealed' && stored.revealEventId) {
    return {
      ok: true,
      alreadyRevealed: true,
      overview: await getAdminCelebrationOverview(),
    };
  }

  const nowIso = new Date().toISOString();
  const revealEventId = stored.revealEventId || `rev_${crypto.randomUUID()}`;
  const revealedAtIso = stored.revealedAtIso || nowIso;

  const next: StoredCelebrationState = {
    ...stored,
    phase: 'winner_revealed',
    version: stored.version + 1,
    updatedAtIso: nowIso,
    updatedByAdminEmail: params.admin.email,
    revealEventId,
    revealedAtIso,
  };

  await persistStoredCelebrationState(next);
  await recordCelebrationAudit({
    giveawayId: giveaway.id,
    admin: params.admin,
    action: 'ADMIN_CELEBRATION_REVEAL_WINNER',
    details: `إعلان الفائز الرسمي أمام جميع الزوار: ${stored.lockedWinner.displayName} (${stored.lockedWinner.entryCode}).`,
    metadata: {
      version: next.version,
      eventCycle: next.eventCycle,
      revealEventId,
      revealedAtIso,
      winnerEntryId: stored.lockedWinner.entryId,
      winnerEntryCode: stored.lockedWinner.entryCode,
      winnerDisplayName: stored.lockedWinner.displayName,
    },
    ipAddress: params.ipAddress,
    severity: 'security',
  });

  broadcastCelebrationState(next);
  return {
    ok: true,
    alreadyRevealed: false,
    overview: await getAdminCelebrationOverview(),
  };
}

/**
 * 4. Show Winner (Persistent Final Winner Showcase for all devices & late joiners)
 */
export async function adminShowCelebrationWinner(params: {
  admin: CelebrationAdminActor;
  ipAddress?: string;
}): Promise<
  | { ok: true; overview: AdminCelebrationOverview }
  | { ok: false; status: number; error: string }
> {
  const { giveaway, stored } = await readStoredCelebrationState();
  if (!stored.lockedWinner) {
    return {
      ok: false,
      status: 400,
      error: 'لا يوجد فائز معتمد بعد لعرضه. يرجى تنفيذ Start Live Draw أولاً.',
    };
  }

  const nowIso = new Date().toISOString();
  const revealEventId = stored.revealEventId || `rev_${crypto.randomUUID()}`;
  const revealedAtIso = stored.revealedAtIso || nowIso;

  const next: StoredCelebrationState = {
    ...stored,
    phase: 'winner_shown',
    version: stored.version + 1,
    updatedAtIso: nowIso,
    updatedByAdminEmail: params.admin.email,
    revealEventId,
    revealedAtIso,
  };

  await persistStoredCelebrationState(next);
  await recordCelebrationAudit({
    giveawayId: giveaway.id,
    admin: params.admin,
    action: 'ADMIN_CELEBRATION_SHOW_WINNER',
    details: `تثبيت عرض الفائز المعتمد (${stored.lockedWinner.displayName}) للزوار الحاليين والجدد دون إعادة السحب.`,
    metadata: {
      version: next.version,
      eventCycle: next.eventCycle,
      revealEventId,
      winnerEntryCode: stored.lockedWinner.entryCode,
    },
    ipAddress: params.ipAddress,
    severity: 'info',
  });

  broadcastCelebrationState(next);
  return { ok: true, overview: await getAdminCelebrationOverview() };
}

/**
 * 5. End Celebration (Restores normal site UI across all devices WITHOUT deleting winner or giveaway data)
 */
export async function adminEndCelebrationMode(params: {
  admin: CelebrationAdminActor;
  ipAddress?: string;
}): Promise<{ ok: true; overview: AdminCelebrationOverview }> {
  const { giveaway, stored } = await readStoredCelebrationState();
  const nowIso = new Date().toISOString();

  const next: StoredCelebrationState = {
    ...stored,
    phase: 'inactive',
    version: stored.version + 1,
    updatedAtIso: nowIso,
    updatedByAdminEmail: params.admin.email,
    // Strictly preserve lockedWinner, revealEventId, revealedAtIso & all giveaway records!
  };

  await persistStoredCelebrationState(next);
  await recordCelebrationAudit({
    giveawayId: giveaway.id,
    admin: params.admin,
    action: 'ADMIN_CELEBRATION_ENDED',
    details: 'إيقاف وضع الاحتفال وإعادة واجهة الموقع إلى تصميمها الأصلي مع الحفاظ الكامل على سجل الفائز وبيانات المسابقة.',
    metadata: {
      version: next.version,
      eventCycle: next.eventCycle,
      preservedWinnerEntryCode: stored.lockedWinner?.entryCode ?? null,
    },
    ipAddress: params.ipAddress,
    severity: 'info',
  });

  broadcastCelebrationState(next);
  return { ok: true, overview: await getAdminCelebrationOverview() };
}

/**
 * 6. Reset Event (Admin-only, requires documented reason; logs previous winner archive before resetting)
 * NEVER deletes participants (`giveaway_entries`), user accounts, or historical audit logs.
 */
export async function adminResetCelebrationEvent(params: {
  admin: CelebrationAdminActor;
  reason: unknown;
  ipAddress?: string;
}): Promise<
  | { ok: true; overview: AdminCelebrationOverview }
  | { ok: false; status: number; error: string }
> {
  const validated = validateAdminResetReason(params.reason);
  if (!validated.ok) {
    return { ok: false, status: 400, error: validated.error };
  }

  const { giveaway, stored, eligibleCount } = await readStoredCelebrationState();
  const nowIso = new Date().toISOString();

  const next: StoredCelebrationState = {
    ...createDefaultStoredCelebrationState(giveaway.drawScheduledAt.toISOString(), nowIso),
    version: 1,
    eventCycle: stored.eventCycle + 1,
    giveawaySlug: giveaway.slug,
    eventTitle: giveaway.title || CELEBRATION_COPY.eventTitle,
    eligiblePoolCount: eligibleCount,
    updatedByAdminEmail: params.admin.email,
  };

  await persistStoredCelebrationState(next);
  await recordCelebrationAudit({
    giveawayId: giveaway.id,
    admin: params.admin,
    action: 'ADMIN_CELEBRATION_RESET_EVENT',
    details: `إعادة ضبط فعالية الاحتفال (الدورة #${stored.eventCycle} → #${next.eventCycle}) · السبب الموثّق: ${validated.reason}${
      stored.lockedWinner
        ? ` · الفائز المؤرشف السابق: ${stored.lockedWinner.displayName} (${stored.lockedWinner.entryCode})`
        : ''
    }`,
    metadata: {
      previousEventCycle: stored.eventCycle,
      nextEventCycle: next.eventCycle,
      reason: validated.reason,
      archivedPreviousWinner: stored.lockedWinner,
      archivedRevealEventId: stored.revealEventId,
    },
    ipAddress: params.ipAddress,
    severity: 'security',
  });

  broadcastCelebrationState(next);
  return { ok: true, overview: await getAdminCelebrationOverview() };
}
