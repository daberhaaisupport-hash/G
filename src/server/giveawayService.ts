import crypto from 'crypto';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  announcements,
  giveawayAuditLogs,
  giveawayDraws,
  giveawayEntries,
  giveawayPrizeGrants,
  giveaways,
  subscriptionPlans,
  userNotifications,
  users,
  userSubscriptions,
} from '../db/schema.ts';
import {
  buildFrozenSnapshotCanonicalString,
  computeGiveawayPrizeWindow,
  computeWheelTargetRotationDeg,
  DEFAULT_WHEEL_SPIN_DURATION_MS,
  evaluateGiveawayEntryEligibility,
  formatBaghdadDateTimeAr,
  formatGiveawayEntryCode,
  GIVEAWAY_SUBSCRIPTION_SOURCE,
  isRegistrationClosedAt,
  OFFICIAL_GIVEAWAY_DRAW_ISO,
  OFFICIAL_GIVEAWAY_END_ISO,
  OFFICIAL_GIVEAWAY_HEADLINE_AR,
  OFFICIAL_GIVEAWAY_PRIZE_DAYS,
  OFFICIAL_GIVEAWAY_PRIZE_MONTHS,
  OFFICIAL_GIVEAWAY_PRIZE_TIER,
  OFFICIAL_GIVEAWAY_SLUG,
  OFFICIAL_GIVEAWAY_START_ISO,
  OFFICIAL_GIVEAWAY_TIMEZONE,
  OFFICIAL_GIVEAWAY_TITLE,
  resolveGiveawayStatus,
  sanitizePublicDisplayName,
  sanitizePublicParticipant,
  type PublicGiveawayParticipant,
} from '../utils/giveawayLogic.ts';
import { escapeCsvCell } from '../utils/subscriptionLogic.ts';
import {
  DEFAULT_VIRTUAL_PARTICIPANTS_COUNT,
  generateVirtualParticipantsBatch,
  MAX_VIRTUAL_PARTICIPANTS,
} from '../utils/virtualParticipantGenerator.ts';
import { invalidateUserEntitlementCaches } from './payments/subscriptionService.ts';
import { logSecurityEvent } from './security.ts';

export interface GiveawayAdminActor {
  id: number;
  email: string;
}

export interface GiveawayUserActor {
  id: number;
  email: string;
  displayName: string;
  isActive: boolean;
  emailVerified: boolean;
}

let officialVirtualBootstrapPromise: Promise<void> | null = null;

/**
 * One-time idempotent bootstrap of the 1,000 official virtual participants for a fresh
 * database (such as a newly deployed Production Cloud SQL instance).
 * - Uses PostgreSQL FOR UPDATE row lock so concurrent requests never create duplicates.
 * - Strictly checks `giveaway_audit_logs` so if an Admin ever trimmed or deleted virtual
 *   participants, they are NEVER auto-regenerated.
 */
export async function ensureInitialVirtualParticipantsBootstrapped(giveawayId: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM giveaways WHERE id = ${giveawayId} FOR UPDATE`);

    const [fresh] = await tx.select().from(giveaways).where(eq(giveaways.id, giveawayId)).limit(1);
    if (!fresh || fresh.status !== 'scheduled' || fresh.entriesFrozenAt != null) {
      return false;
    }

    // Golden guard: if virtual participants were ever generated, trimmed, or deleted on this DB, never re-seed
    const existingVirtualAudit = await tx
      .select({ id: giveawayAuditLogs.id })
      .from(giveawayAuditLogs)
      .where(
        and(
          eq(giveawayAuditLogs.giveawayId, fresh.id),
          inArray(giveawayAuditLogs.action, [
            'ADMIN_GENERATED_VIRTUAL_PARTICIPANTS',
            'ADMIN_TRIMMED_VIRTUAL_PARTICIPANTS',
            'ADMIN_DELETED_ALL_VIRTUAL_PARTICIPANTS',
          ])
        )
      )
      .limit(1);

    if (existingVirtualAudit.length > 0) {
      return false;
    }

    const [virtualCountRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(giveawayEntries)
      .where(and(eq(giveawayEntries.giveawayId, fresh.id), eq(giveawayEntries.isVirtual, true)));

    if ((virtualCountRow?.count ?? 0) > 0) {
      return false;
    }

    const existingGiveawayRows = await tx
      .select({ emailSnapshot: giveawayEntries.emailSnapshot })
      .from(giveawayEntries)
      .where(eq(giveawayEntries.giveawayId, fresh.id));

    const globalEntryCodes = await tx
      .select({ entryCode: giveawayEntries.entryCode })
      .from(giveawayEntries);

    const existingEmails = new Set(
      existingGiveawayRows.map((r) => r.emailSnapshot.trim().toLowerCase())
    );
    const existingEntryCodes = new Set(globalEntryCodes.map((r) => r.entryCode));

    const generated = generateVirtualParticipantsBatch({
      count: DEFAULT_VIRTUAL_PARTICIPANTS_COUNT,
      startSequenceNumber: existingGiveawayRows.length + 1,
      existingEmails,
      existingEntryCodes,
      windowStartMs: fresh.registrationStartsAt.getTime(),
      windowEndMs: Math.min(Date.now(), fresh.registrationEndsAt.getTime()),
    });

    const CHUNK_SIZE = 250;
    for (let offset = 0; offset < generated.length; offset += CHUNK_SIZE) {
      const chunk = generated.slice(offset, offset + CHUNK_SIZE);
      await tx.insert(giveawayEntries).values(
        chunk.map((item) => ({
          giveawayId: fresh.id,
          userId: null,
          participantKey: item.participantKey,
          isVirtual: true,
          entryCode: item.entryCode,
          displayNameSnapshot: item.displayName,
          emailSnapshot: item.email,
          isEligible: true,
          ipAddress: null,
          createdAt: item.createdAt,
        }))
      );
    }

    await tx.insert(giveawayAuditLogs).values({
      giveawayId: fresh.id,
      actorUserId: null,
      actorEmail: 'system-bootstrap',
      action: 'ADMIN_GENERATED_VIRTUAL_PARTICIPANTS',
      details: `تهيئة أولية تلقائية لـ ${generated.length} مشارك افتراضي في المسابقة الرسمية (الحقيقيون: ${existingGiveawayRows.length}).`,
      metadataJson: JSON.stringify({
        bootstrap: true,
        addedCount: generated.length,
        realParticipantsCount: existingGiveawayRows.length,
        totalParticipantsCount: generated.length + existingGiveawayRows.length,
      }),
      ipAddress: null,
    });

    return true;
  });
}

/**
 * Idempotently seeds the official DABERHA AI MEGA GIVEAWAY 2026 record and ensures
 * the initial 1,000 entries are bootstrapped once per database environment.
 */
export async function ensureOfficialGiveawaySeeded(): Promise<typeof giveaways.$inferSelect> {
  if (!officialVirtualBootstrapPromise) {
    officialVirtualBootstrapPromise = (async () => {
      await db
        .insert(giveaways)
        .values({
          slug: OFFICIAL_GIVEAWAY_SLUG,
          title: OFFICIAL_GIVEAWAY_TITLE,
          headlineAr: OFFICIAL_GIVEAWAY_HEADLINE_AR,
          descriptionAr:
            'المسابقة الرسمية الكبرى لمنصة DABERHA AI لعام 2026 — سحب عشوائي مشفّر وشفاف بالكامل لاختيار فائز واحد يحصل على اشتراك ULTRA الكامل مجاناً لمدة 6 أشهر (180 يوماً) مع تفعيل فوري على حسابه.',
          prizeTier: OFFICIAL_GIVEAWAY_PRIZE_TIER,
          prizeDurationMonths: OFFICIAL_GIVEAWAY_PRIZE_MONTHS,
          prizeDurationDays: OFFICIAL_GIVEAWAY_PRIZE_DAYS,
          timezone: OFFICIAL_GIVEAWAY_TIMEZONE,
          registrationStartsAt: new Date(OFFICIAL_GIVEAWAY_START_ISO),
          registrationEndsAt: new Date(OFFICIAL_GIVEAWAY_END_ISO),
          drawScheduledAt: new Date(OFFICIAL_GIVEAWAY_DRAW_ISO),
          registrationManuallyClosed: false,
          status: 'scheduled',
        })
        .onConflictDoNothing({ target: giveaways.slug });

      const [seeded] = await db
        .select({ id: giveaways.id })
        .from(giveaways)
        .where(eq(giveaways.slug, OFFICIAL_GIVEAWAY_SLUG))
        .limit(1);

      if (seeded) {
        await ensureInitialVirtualParticipantsBootstrapped(seeded.id);
      }
    })().catch((err) => {
      officialVirtualBootstrapPromise = null;
      throw err;
    });
  }

  await officialVirtualBootstrapPromise;

  const [row] = await db
    .select()
    .from(giveaways)
    .where(eq(giveaways.slug, OFFICIAL_GIVEAWAY_SLUG))
    .limit(1);

  return row;
}

async function getGiveawayBySlugOrOfficial(
  slug?: string
): Promise<typeof giveaways.$inferSelect | null> {
  const targetSlug = (slug || OFFICIAL_GIVEAWAY_SLUG).trim() || OFFICIAL_GIVEAWAY_SLUG;
  if (targetSlug === OFFICIAL_GIVEAWAY_SLUG) {
    return ensureOfficialGiveawaySeeded();
  }
  const [row] = await db.select().from(giveaways).where(eq(giveaways.slug, targetSlug)).limit(1);
  return row ?? null;
}

async function getUltraPlanFeatures(): Promise<string[]> {
  const [ultra] = await db
    .select({ featuresJson: subscriptionPlans.featuresJson })
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.tierKey, 'ultra'))
    .limit(1);
  if (!ultra?.featuresJson) {
    return [
      'أعلى أولوية وسرعة وصول لمحركات DABERHA AI ULTRA وجميع النماذج المتقدمة',
      'حدود استخدام يومية موسّعة للمحادثات وتوليد الصور وبناء المشاريع',
      'ذاكرة ذكاء شخصي متقدمة ومساعد PROJECT MASTER و Super AI بكامل الصلاحيات',
      'دعم فني بأولوية قصوى وتفعيل فوري دون أي رسوم طوال 6 أشهر كاملة',
    ];
  }
  try {
    const parsed = JSON.parse(ultra.featuresJson);
    return Array.isArray(parsed) && parsed.length > 0
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}

/**
 * Public giveaway state for /giveaway.
 * Strictly NEVER exposes any user emails or private PII.
 */
export async function getPublicGiveawayState(params: {
  slug?: string;
  currentUser?: GiveawayUserActor | null;
}) {
  const giveaway = await getGiveawayBySlugOrOfficial(params.slug);
  if (!giveaway) {
    return null;
  }

  const now = new Date();
  const lifecycle = resolveGiveawayStatus(giveaway, now);

  const [countRow, ultraFeatures, myEntryRow] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(giveawayEntries)
      .where(and(eq(giveawayEntries.giveawayId, giveaway.id), eq(giveawayEntries.isEligible, true))),
    getUltraPlanFeatures(),
    params.currentUser
      ? db
          .select({
            id: giveawayEntries.id,
            entryCode: giveawayEntries.entryCode,
            displayNameSnapshot: giveawayEntries.displayNameSnapshot,
            isEligible: giveawayEntries.isEligible,
            frozenRank: giveawayEntries.frozenRank,
            createdAt: giveawayEntries.createdAt,
          })
          .from(giveawayEntries)
          .where(
            and(
              eq(giveawayEntries.giveawayId, giveaway.id),
              eq(giveawayEntries.userId, params.currentUser.id)
            )
          )
          .limit(1)
      : Promise.resolve([]),
  ]);

  const participantCount = countRow[0]?.count ?? 0;
  const myEntry = myEntryRow[0] ?? null;

  const eligibility = evaluateGiveawayEntryEligibility({
    giveaway,
    user: params.currentUser
      ? {
          id: params.currentUser.id,
          isActive: params.currentUser.isActive,
          emailVerified: params.currentUser.emailVerified,
        }
      : null,
    hasExistingEntry: Boolean(myEntry),
    now,
  });

  // Public winner summary NEVER exposes full entryCode or email
  const publicWinner =
    giveaway.status === 'completed' && giveaway.winnerEntryId != null
      ? {
          displayName: sanitizePublicDisplayName(giveaway.winnerDisplayName),
          announcedAt: giveaway.drawCompletedAt?.toISOString() ?? null,
          prizeGrantedAt: giveaway.prizeGrantedAt?.toISOString() ?? null,
          prizeTier: giveaway.prizeTier,
          prizeDurationMonths: giveaway.prizeDurationMonths,
          isCurrentUserWinner:
            Boolean(params.currentUser) && giveaway.winnerUserId === params.currentUser?.id,
        }
      : null;

  return {
    serverNowIso: now.toISOString(),
    giveaway: {
      id: giveaway.id,
      slug: giveaway.slug,
      title: giveaway.title,
      headlineAr: giveaway.headlineAr,
      descriptionAr: giveaway.descriptionAr,
      prizeTier: giveaway.prizeTier,
      prizeDurationMonths: giveaway.prizeDurationMonths,
      prizeDurationDays: giveaway.prizeDurationDays,
      timezone: giveaway.timezone,
      registrationStartsAt: giveaway.registrationStartsAt.toISOString(),
      registrationEndsAt: giveaway.registrationEndsAt.toISOString(),
      drawScheduledAt: giveaway.drawScheduledAt.toISOString(),
      registrationManuallyClosed: giveaway.registrationManuallyClosed,
      isFrozen: Boolean(giveaway.entriesFrozenAt),
      entriesFrozenAt: giveaway.entriesFrozenAt?.toISOString() ?? null,
      frozenParticipantsCount: giveaway.frozenParticipantsCount,
      frozenSnapshotHash: giveaway.frozenSnapshotHash,
      dbStatus: giveaway.status,
    },
    lifecycle,
    participantCount,
    ultraFeatures,
    myEntry: myEntry
      ? {
          id: myEntry.id,
          entryCode: myEntry.entryCode,
          displayName: sanitizePublicDisplayName(myEntry.displayNameSnapshot),
          frozenRank: myEntry.frozenRank,
          joinedAt: myEntry.createdAt.toISOString(),
        }
      : null,
    eligibility,
    winner: publicWinner,
  };
}

/**
 * Public live broadcast screen state for /giveaway/live.
 * Strictly sanitized — ZERO email addresses, ZERO private userIds.
 *
 * Includes ALL eligible participants ascending from #1 .. #N when total <= 5,000,
 * and preserves ALL real users + full-range stratified coverage with true 1-based `rank`
 * when total > 5,000 so the roulette counts cleanly forward (#1 -> #2 -> ... -> #Total).
 */
export async function getPublicLiveDrawState(slug?: string) {
  const giveaway = await getGiveawayBySlugOrOfficial(slug);
  if (!giveaway) {
    return null;
  }

  const now = new Date();
  const lifecycle = resolveGiveawayStatus(giveaway, now);

  const [countRow, drawRows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(giveawayEntries)
      .where(and(eq(giveawayEntries.giveawayId, giveaway.id), eq(giveawayEntries.isEligible, true))),
    db
      .select()
      .from(giveawayDraws)
      .where(eq(giveawayDraws.giveawayId, giveaway.id))
      .limit(1),
  ]);

  const participantCount = countRow[0]?.count ?? 0;
  const draw = drawRows[0] ?? null;
  const MAX_LIVE_WHEEL_POOL = 5000;

  // Server-internal list preserves entryId/entryCode ONLY for exact CSPRNG winner index matching;
  // all private fields are stripped before sending `safeParticipants` to public clients.
  let internalPool: Array<{
    entryId: number;
    entryCode: string;
    displayNameSnapshot: string;
    frozenRank: number | null;
    rank: number;
  }> = [];

  if (participantCount <= MAX_LIVE_WHEEL_POOL) {
    const entries = await db
      .select({
        id: giveawayEntries.id,
        entryCode: giveawayEntries.entryCode,
        displayNameSnapshot: giveawayEntries.displayNameSnapshot,
        frozenRank: giveawayEntries.frozenRank,
      })
      .from(giveawayEntries)
      .where(and(eq(giveawayEntries.giveawayId, giveaway.id), eq(giveawayEntries.isEligible, true)))
      .orderBy(asc(giveawayEntries.frozenRank), asc(giveawayEntries.id));

    internalPool = entries.map((row, idx) => ({
      entryId: row.id,
      entryCode: row.entryCode,
      displayNameSnapshot: row.displayNameSnapshot,
      frozenRank: row.frozenRank ?? null,
      rank: row.frozenRank != null ? row.frozenRank + 1 : idx + 1,
    }));
  } else {
    // Stratified full-range sample preserving 100% of real users + exact 1-based global rank
    const stride = Math.max(1, Math.ceil(participantCount / MAX_LIVE_WHEEL_POOL));
    const sampledResult = await db.execute(sql`
      WITH ranked AS (
        SELECT
          id,
          entry_code,
          display_name_snapshot,
          frozen_rank,
          is_virtual,
          ROW_NUMBER() OVER (ORDER BY frozen_rank ASC NULLS LAST, id ASC)::int AS seq_rank
        FROM giveaway_entries
        WHERE giveaway_id = ${giveaway.id} AND is_eligible = true
      )
      SELECT id, entry_code, display_name_snapshot, frozen_rank, seq_rank
      FROM ranked
      WHERE is_virtual = false
         OR ((seq_rank - 1) % ${stride} = 0)
         OR seq_rank = ${participantCount}
      ORDER BY seq_rank ASC
      LIMIT ${MAX_LIVE_WHEEL_POOL}
    `);

    const rawRows = sampledResult.rows as Array<{
      id: number;
      entry_code: string;
      display_name_snapshot: string;
      frozen_rank: number | null;
      seq_rank: number;
    }>;

    internalPool = rawRows.map((row) => ({
      entryId: Number(row.id),
      entryCode: String(row.entry_code),
      displayNameSnapshot: String(row.display_name_snapshot),
      frozenRank: row.frozen_rank != null ? Number(row.frozen_rank) : null,
      rank: Number(row.seq_rank),
    }));
  }

  // If a draw has started/completed, guarantee the real winning entry sits cleanly in the wheel array
  let resolvedWheelWinnerIndex = draw ? draw.randomIndex : 0;
  if (draw && internalPool.length > 0) {
    const existingIdx = internalPool.findIndex(
      (p) => p.entryId === draw.winnerEntryId || p.entryCode === draw.winnerEntryCode
    );
    if (existingIdx >= 0) {
      resolvedWheelWinnerIndex = existingIdx;
    } else {
      const slot =
        ((draw.randomIndex % internalPool.length) + internalPool.length) % internalPool.length;
      internalPool[slot] = {
        entryId: draw.winnerEntryId,
        entryCode: draw.winnerEntryCode,
        displayNameSnapshot: draw.winnerDisplayName,
        frozenRank: draw.randomIndex,
        rank: draw.randomIndex + 1,
      };
      resolvedWheelWinnerIndex = slot;
    }
  }

  // Strip ALL private fields (entryCode, entryId, email, userId) before returning to public roulette
  const safeParticipants = internalPool.map((row) =>
    sanitizePublicParticipant({
      displayNameSnapshot: row.displayNameSnapshot,
      frozenRank: row.frozenRank,
      rank: row.rank,
    })
  );

  // Public draw state NEVER exposes winnerEntryCode or winnerEmail
  const drawPayload = draw
    ? {
        id: draw.id,
        status: draw.status as 'spinning' | 'completed',
        frozenEntriesCount: draw.frozenEntriesCount,
        snapshotHash: draw.snapshotHash,
        winnerIndex: resolvedWheelWinnerIndex,
        winnerDisplayName: sanitizePublicDisplayName(draw.winnerDisplayName),
        wheelSpinDurationMs: draw.wheelSpinDurationMs,
        targetRotationDeg: computeWheelTargetRotationDeg(
          resolvedWheelWinnerIndex,
          Math.max(1, safeParticipants.length),
          8
        ),
        startedAt: draw.startedAt.toISOString(),
        completedAt: draw.completedAt?.toISOString() ?? null,
        elapsedMs: Math.max(0, now.getTime() - draw.startedAt.getTime()),
      }
    : null;

  return {
    serverNowIso: now.toISOString(),
    giveaway: {
      id: giveaway.id,
      slug: giveaway.slug,
      title: giveaway.title,
      headlineAr: giveaway.headlineAr,
      prizeTier: giveaway.prizeTier,
      prizeDurationMonths: giveaway.prizeDurationMonths,
      timezone: giveaway.timezone,
      registrationStartsAt: giveaway.registrationStartsAt.toISOString(),
      registrationEndsAt: giveaway.registrationEndsAt.toISOString(),
      drawScheduledAt: giveaway.drawScheduledAt.toISOString(),
      isFrozen: Boolean(giveaway.entriesFrozenAt),
      entriesFrozenAt: giveaway.entriesFrozenAt?.toISOString() ?? null,
      frozenSnapshotHash: giveaway.frozenSnapshotHash,
      prizeGrantedAt: giveaway.prizeGrantedAt?.toISOString() ?? null,
    },
    lifecycle,
    participantCount,
    participants: safeParticipants,
    draw: drawPayload,
  };
}

/**
 * Public paginated & searchable participant roster (100% of eligible entries, ZERO emails exposed).
 */
export async function getPublicGiveawayParticipantsPage(params: {
  slug?: string;
  page?: number;
  pageSize?: number;
  search?: string;
}) {
  const giveaway = await getGiveawayBySlugOrOfficial(params.slug);
  if (!giveaway) {
    return null;
  }

  const pageSize = Math.min(200, Math.max(10, Math.floor(params.pageSize ?? 60)));
  const requestedPage = Math.max(1, Math.floor(params.page ?? 1));
  const searchTerm = (params.search ?? '').trim().slice(0, 80);

  const [totalRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(giveawayEntries)
    .where(and(eq(giveawayEntries.giveawayId, giveaway.id), eq(giveawayEntries.isEligible, true)));
  const totalCount = totalRow?.count ?? 0;

  if (!searchTerm) {
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const offset = (page - 1) * pageSize;

    const rows = await db
      .select({
        id: giveawayEntries.id,
        entryCode: giveawayEntries.entryCode,
        displayNameSnapshot: giveawayEntries.displayNameSnapshot,
        frozenRank: giveawayEntries.frozenRank,
        createdAt: giveawayEntries.createdAt,
      })
      .from(giveawayEntries)
      .where(and(eq(giveawayEntries.giveawayId, giveaway.id), eq(giveawayEntries.isEligible, true)))
      .orderBy(asc(giveawayEntries.frozenRank), asc(giveawayEntries.id))
      .limit(pageSize)
      .offset(offset);

    return {
      totalCount,
      filteredCount: totalCount,
      page,
      pageSize,
      totalPages,
      participants: rows.map((row, idx) =>
        sanitizePublicParticipant({
          ...row,
          rank: row.frozenRank != null ? row.frozenRank + 1 : offset + idx + 1,
        })
      ),
    };
  }

  const likePattern = `%${searchTerm}%`;
  const [matchCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(giveawayEntries)
    .where(
      and(
        eq(giveawayEntries.giveawayId, giveaway.id),
        eq(giveawayEntries.isEligible, true),
        or(
          ilike(giveawayEntries.displayNameSnapshot, likePattern),
          ilike(giveawayEntries.entryCode, likePattern)
        )
      )
    );

  const filteredCount = matchCountRow?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(filteredCount / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * pageSize;

  // Preserve true 1-based global rank even when searching
  const matchedResult = await db.execute(sql`
    WITH ranked AS (
      SELECT
        id,
        entry_code,
        display_name_snapshot,
        frozen_rank,
        created_at,
        ROW_NUMBER() OVER (ORDER BY frozen_rank ASC NULLS LAST, id ASC)::int AS seq_rank
      FROM giveaway_entries
      WHERE giveaway_id = ${giveaway.id} AND is_eligible = true
    )
    SELECT id, entry_code, display_name_snapshot, frozen_rank, created_at, seq_rank
    FROM ranked
    WHERE display_name_snapshot ILIKE ${likePattern}
       OR entry_code ILIKE ${likePattern}
    ORDER BY seq_rank ASC
    LIMIT ${pageSize}
    OFFSET ${offset}
  `);

  const rawMatched = matchedResult.rows as Array<{
    id: number;
    entry_code: string;
    display_name_snapshot: string;
    frozen_rank: number | null;
    created_at: Date | string;
    seq_rank: number;
  }>;

  return {
    totalCount,
    filteredCount,
    page,
    pageSize,
    totalPages,
    participants: rawMatched.map((row) =>
      sanitizePublicParticipant({
        id: Number(row.id),
        entryCode: String(row.entry_code),
        displayNameSnapshot: String(row.display_name_snapshot),
        frozenRank: row.frozen_rank != null ? Number(row.frozen_rank) : null,
        rank: Number(row.seq_rank),
        createdAt: row.created_at,
      })
    ),
  };
}

/**
 * Registers an authenticated, verified user into the giveaway inside a PostgreSQL transaction.
 * Enforces server-side Baghdad clock boundaries, 1 entry per account, and creates a confirmation notification.
 */
export async function enterGiveawayForUser(params: {
  slug?: string;
  user: GiveawayUserActor;
  ipAddress?: string;
}): Promise<
  | {
      ok: true;
      entry: { id: number; entryCode: string; displayName: string; joinedAt: string };
      participantCount: number;
    }
  | { ok: false; status: number; reason: string; error: string }
> {
  const targetGiveaway = await getGiveawayBySlugOrOfficial(params.slug);
  if (!targetGiveaway) {
    return { ok: false, status: 404, reason: 'not_found', error: 'المسابقة المطلوبة غير موجودة.' };
  }

  try {
    const txResult = await db.transaction(async (tx) => {
      // Lock giveaway row to prevent race conditions with manual close or freeze
      const lockedRows = await tx.execute(
        sql`SELECT * FROM giveaways WHERE id = ${targetGiveaway.id} FOR UPDATE`
      );
      const rawLocked = lockedRows.rows[0] as Record<string, unknown> | undefined;
      if (!rawLocked) {
        return {
          ok: false as const,
          status: 404,
          reason: 'not_found',
          error: 'المسابقة غير موجودة.',
        };
      }

      const [freshGiveaway] = await tx
        .select()
        .from(giveaways)
        .where(eq(giveaways.id, targetGiveaway.id))
        .limit(1);

      const [existingEntry] = await tx
        .select()
        .from(giveawayEntries)
        .where(
          and(
            eq(giveawayEntries.giveawayId, freshGiveaway.id),
            eq(giveawayEntries.userId, params.user.id)
          )
        )
        .limit(1);

      const now = new Date();
      const eligibility = evaluateGiveawayEntryEligibility({
        giveaway: freshGiveaway,
        user: {
          id: params.user.id,
          isActive: params.user.isActive,
          emailVerified: params.user.emailVerified,
        },
        hasExistingEntry: Boolean(existingEntry),
        now,
      });

      if (!eligibility.canEnter) {
        const statusCode =
          eligibility.reason === 'already_entered'
            ? 409
            : eligibility.reason === 'email_unverified' || eligibility.reason === 'account_inactive'
              ? 403
              : 400;
        return {
          ok: false as const,
          status: statusCode,
          reason: eligibility.reason,
          error: eligibility.messageAr,
        };
      }

      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(giveawayEntries)
        .where(eq(giveawayEntries.giveawayId, freshGiveaway.id));

      const nextSeq = (countRow?.count ?? 0) + 1;
      const randomHex = crypto.randomBytes(2).toString('hex');
      const entryCode = formatGiveawayEntryCode(nextSeq, randomHex);

      const [inserted] = await tx
        .insert(giveawayEntries)
        .values({
          giveawayId: freshGiveaway.id,
          userId: params.user.id,
          participantKey: `usr_${params.user.id}`,
          isVirtual: false,
          entryCode,
          displayNameSnapshot: params.user.displayName.trim() || 'مشارك DABERHA',
          emailSnapshot: params.user.email.trim().toLowerCase(),
          isEligible: true,
          ipAddress: params.ipAddress ?? null,
        })
        .returning();

      await tx.insert(userNotifications).values({
        userId: params.user.id,
        type: 'giveaway_entry',
        titleAr: `تم تسجيلك في ${freshGiveaway.title}`,
        bodyAr: `رقم مشاركتك الرسمي هو ${inserted.entryCode}. نتمنى لك التوفيق في السحب المباشر على اشتراك ULTRA مجاني لمدة 6 أشهر يوم ${formatBaghdadDateTimeAr(freshGiveaway.drawScheduledAt)} بتوقيت بغداد!`,
        metadataJson: JSON.stringify({
          giveawayId: freshGiveaway.id,
          giveawaySlug: freshGiveaway.slug,
          entryCode: inserted.entryCode,
          drawScheduledAt: freshGiveaway.drawScheduledAt.toISOString(),
        }),
        isRead: false,
      });

      await tx.insert(giveawayAuditLogs).values({
        giveawayId: freshGiveaway.id,
        actorUserId: params.user.id,
        actorEmail: params.user.email,
        action: 'USER_ENTERED_GIVEAWAY',
        details: `مشاركة جديدة برقم ${inserted.entryCode}`,
        metadataJson: JSON.stringify({ entryId: inserted.id, entryCode: inserted.entryCode }),
        ipAddress: params.ipAddress ?? null,
      });

      return {
        ok: true as const,
        entry: {
          id: inserted.id,
          entryCode: inserted.entryCode,
          displayName: sanitizePublicDisplayName(inserted.displayNameSnapshot),
          joinedAt: inserted.createdAt.toISOString(),
        },
        participantCount: nextSeq,
      };
    });

    return txResult;
  } catch (err: unknown) {
    const pgCode =
      (err as { code?: string; cause?: { code?: string } })?.code ||
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      return {
        ok: false,
        status: 409,
        reason: 'already_entered',
        error: 'أنت مشارك بالفعل في هذه المسابقة. يُسمح بمشاركة واحدة فقط لكل حساب.',
      };
    }
    throw err;
  }
}

/**
 * Admin-only comprehensive giveaway overview (full emails visible ONLY here!).
 */
export async function getAdminGiveawayOverview(params: {
  slug?: string;
  search?: string;
}) {
  const giveaway = await getGiveawayBySlugOrOfficial(params.slug);
  if (!giveaway) {
    return null;
  }

  const now = new Date();
  const lifecycle = resolveGiveawayStatus(giveaway, now);
  const searchTerm = (params.search || '').trim();

  const whereEntries = searchTerm
    ? and(
        eq(giveawayEntries.giveawayId, giveaway.id),
        or(
          ilike(giveawayEntries.emailSnapshot, `%${searchTerm}%`),
          ilike(giveawayEntries.displayNameSnapshot, `%${searchTerm}%`),
          ilike(giveawayEntries.entryCode, `%${searchTerm}%`),
          ilike(giveawayEntries.participantKey, `%${searchTerm}%`)
        )
      )
    : eq(giveawayEntries.giveawayId, giveaway.id);

  const [countRow, entries, drawRows, grantRows, auditRows] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*)::int`,
        eligible: sql<number>`count(*) filter (where ${giveawayEntries.isEligible} = true)::int`,
        virtualCount: sql<number>`count(*) filter (where ${giveawayEntries.isVirtual} = true)::int`,
        realCount: sql<number>`count(*) filter (where ${giveawayEntries.isVirtual} = false)::int`,
      })
      .from(giveawayEntries)
      .where(eq(giveawayEntries.giveawayId, giveaway.id)),
    db
      .select()
      .from(giveawayEntries)
      .where(whereEntries)
      .orderBy(asc(giveawayEntries.frozenRank), asc(giveawayEntries.id))
      .limit(5000),
    db.select().from(giveawayDraws).where(eq(giveawayDraws.giveawayId, giveaway.id)).limit(1),
    db
      .select()
      .from(giveawayPrizeGrants)
      .where(eq(giveawayPrizeGrants.giveawayId, giveaway.id))
      .limit(1),
    db
      .select()
      .from(giveawayAuditLogs)
      .where(eq(giveawayAuditLogs.giveawayId, giveaway.id))
      .orderBy(desc(giveawayAuditLogs.createdAt))
      .limit(100),
  ]);

  const draw = drawRows[0] ?? null;
  const prizeGrant = grantRows[0] ?? null;

  let winnerEmailAdmin: string | null = null;
  let winnerSubscriptionStatus: string | null = null;
  let winnerSubscriptionExpiresAt: string | null = null;

  if (draw) {
    if (draw.winnerUserId != null) {
      const [winnerUser] = await db
        .select({ email: users.email, planTier: users.planTier })
        .from(users)
        .where(eq(users.id, draw.winnerUserId))
        .limit(1);
      winnerEmailAdmin = winnerUser?.email ?? null;
    } else {
      const [winnerEntry] = await db
        .select({ emailSnapshot: giveawayEntries.emailSnapshot })
        .from(giveawayEntries)
        .where(eq(giveawayEntries.id, draw.winnerEntryId))
        .limit(1);
      winnerEmailAdmin = winnerEntry?.emailSnapshot ?? null;
    }
  }

  if (prizeGrant) {
    if (prizeGrant.subscriptionId != null) {
      const [sub] = await db
        .select({
          status: userSubscriptions.status,
          expiresAt: userSubscriptions.expiresAt,
          planTier: userSubscriptions.planTier,
          source: userSubscriptions.source,
        })
        .from(userSubscriptions)
        .where(eq(userSubscriptions.id, prizeGrant.subscriptionId))
        .limit(1);
      winnerSubscriptionStatus = sub?.status ?? null;
      winnerSubscriptionExpiresAt = sub?.expiresAt?.toISOString() ?? null;
    } else {
      winnerSubscriptionStatus = 'active';
      winnerSubscriptionExpiresAt = prizeGrant.expiresAt.toISOString();
    }
  }

  return {
    serverNowIso: now.toISOString(),
    giveaway: {
      id: giveaway.id,
      slug: giveaway.slug,
      title: giveaway.title,
      headlineAr: giveaway.headlineAr,
      prizeTier: giveaway.prizeTier,
      prizeDurationMonths: giveaway.prizeDurationMonths,
      prizeDurationDays: giveaway.prizeDurationDays,
      timezone: giveaway.timezone,
      registrationStartsAt: giveaway.registrationStartsAt.toISOString(),
      registrationEndsAt: giveaway.registrationEndsAt.toISOString(),
      drawScheduledAt: giveaway.drawScheduledAt.toISOString(),
      registrationManuallyClosed: giveaway.registrationManuallyClosed,
      isRegistrationClosedNow: isRegistrationClosedAt(giveaway, now),
      entriesFrozenAt: giveaway.entriesFrozenAt?.toISOString() ?? null,
      frozenParticipantsCount: giveaway.frozenParticipantsCount,
      frozenSnapshotHash: giveaway.frozenSnapshotHash,
      dbStatus: giveaway.status,
      drawStartedAt: giveaway.drawStartedAt?.toISOString() ?? null,
      drawCompletedAt: giveaway.drawCompletedAt?.toISOString() ?? null,
      prizeGrantedAt: giveaway.prizeGrantedAt?.toISOString() ?? null,
      publicAnnouncementId: giveaway.publicAnnouncementId,
    },
    lifecycle,
    stats: {
      totalParticipants: countRow[0]?.total ?? 0,
      eligibleParticipants: countRow[0]?.eligible ?? 0,
      virtualParticipants: countRow[0]?.virtualCount ?? 0,
      realParticipants: countRow[0]?.realCount ?? 0,
    },
    participants: entries.map((e) => ({
      id: e.id,
      userId: e.userId,
      participantKey: e.participantKey,
      isVirtual: e.isVirtual,
      entryCode: e.entryCode,
      displayName: e.displayNameSnapshot,
      email: e.emailSnapshot, // Admin-only
      isEligible: e.isEligible,
      frozenRank: e.frozenRank,
      createdAt: e.createdAt.toISOString(),
    })),
    draw: draw
      ? {
          id: draw.id,
          status: draw.status,
          initiatedByAdminEmail: draw.initiatedByAdminEmail,
          frozenEntriesCount: draw.frozenEntriesCount,
          snapshotHash: draw.snapshotHash,
          randomIndex: draw.randomIndex,
          winnerEntryId: draw.winnerEntryId,
          winnerUserId: draw.winnerUserId,
          winnerDisplayName: draw.winnerDisplayName,
          winnerEmail: winnerEmailAdmin,
          winnerEntryCode: draw.winnerEntryCode,
          wheelSpinDurationMs: draw.wheelSpinDurationMs,
          startedAt: draw.startedAt.toISOString(),
          completedAt: draw.completedAt?.toISOString() ?? null,
        }
      : null,
    prizeGrant: prizeGrant
      ? {
          id: prizeGrant.id,
          planTier: prizeGrant.planTier,
          durationDays: prizeGrant.durationDays,
          subscriptionId: prizeGrant.subscriptionId,
          subscriptionSource: prizeGrant.subscriptionSource,
          subscriptionStatus: winnerSubscriptionStatus,
          startsAt: prizeGrant.startsAt.toISOString(),
          expiresAt: winnerSubscriptionExpiresAt ?? prizeGrant.expiresAt.toISOString(),
          createdAt: prizeGrant.createdAt.toISOString(),
        }
      : null,
    auditLogs: auditRows.map((log) => ({
      id: log.id,
      actorEmail: log.actorEmail,
      action: log.action,
      details: log.details,
      ipAddress: log.ipAddress,
      createdAt: log.createdAt.toISOString(),
    })),
  };
}

/**
 * Admin CSV export with strict CSV formula-injection neutralization (escapeCsvCell).
 */
export async function exportAdminGiveawayCsv(slug?: string): Promise<string | null> {
  const giveaway = await getGiveawayBySlugOrOfficial(slug);
  if (!giveaway) return null;

  const entries = await db
    .select()
    .from(giveawayEntries)
    .where(eq(giveawayEntries.giveawayId, giveaway.id))
    .orderBy(asc(giveawayEntries.frozenRank), asc(giveawayEntries.id));

  const header = [
    'Entry Code',
    'Frozen Rank',
    'Participant Key',
    'User ID',
    'Display Name',
    'Email',
    'Eligible',
    'Registered At (UTC)',
  ];

  const rows = entries.map((e) =>
    [
      escapeCsvCell(e.entryCode),
      escapeCsvCell(e.frozenRank ?? ''),
      escapeCsvCell(e.participantKey),
      escapeCsvCell(e.userId ?? ''),
      escapeCsvCell(e.displayNameSnapshot),
      escapeCsvCell(e.emailSnapshot),
      escapeCsvCell(e.isEligible ? 'YES' : 'NO'),
      escapeCsvCell(e.createdAt.toISOString()),
    ].join(',')
  );

  return `\uFEFF${header.join(',')}\n${rows.join('\n')}\n`;
}

/**
 * Admin controls: manually close registration early or update draw schedule time.
 * Cannot reopen registration once frozen or drawn.
 */
export async function adminUpdateGiveawayControls(params: {
  slug?: string;
  closeRegistration?: boolean;
  drawScheduledAtIso?: string;
  admin: GiveawayAdminActor;
  ipAddress?: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const giveaway = await getGiveawayBySlugOrOfficial(params.slug);
  if (!giveaway) {
    return { ok: false, status: 404, error: 'المسابقة غير موجودة.' };
  }

  if (giveaway.status !== 'scheduled') {
    return {
      ok: false,
      status: 409,
      error: 'لا يمكن تعديل إعدادات المسابقة بعد بدء السحب أو إعلان الفائز.',
    };
  }

  const updates: Partial<typeof giveaways.$inferInsert> = {
    updatedAt: new Date(),
  };
  const changeNotes: string[] = [];

  if (params.closeRegistration === true && !giveaway.registrationManuallyClosed) {
    updates.registrationManuallyClosed = true;
    changeNotes.push('إغلاق التسجيل يدوياً');
  }

  if (params.drawScheduledAtIso) {
    const parsedDraw = new Date(params.drawScheduledAtIso);
    if (Number.isNaN(parsedDraw.getTime())) {
      return { ok: false, status: 400, error: 'تاريخ السحب المدخل غير صالح.' };
    }
    updates.drawScheduledAt = parsedDraw;
    changeNotes.push(`تحديث موعد السحب إلى ${parsedDraw.toISOString()}`);
  }

  if (changeNotes.length === 0) {
    return { ok: true };
  }

  await db.transaction(async (tx) => {
    await tx.update(giveaways).set(updates).where(eq(giveaways.id, giveaway.id));
    await tx.insert(giveawayAuditLogs).values({
      giveawayId: giveaway.id,
      actorUserId: params.admin.id,
      actorEmail: params.admin.email,
      action: 'ADMIN_UPDATED_GIVEAWAY_CONTROLS',
      details: changeNotes.join(' · '),
      metadataJson: JSON.stringify({
        closeRegistration: params.closeRegistration ?? false,
        drawScheduledAtIso: params.drawScheduledAtIso ?? null,
      }),
      ipAddress: params.ipAddress ?? null,
    });
  });

  await logSecurityEvent({
    actorUserId: params.admin.id,
    actorEmail: params.admin.email,
    action: 'ADMIN_UPDATED_GIVEAWAY_CONTROLS',
    targetType: 'giveaway',
    targetId: String(giveaway.id),
    ipAddress: params.ipAddress,
    severity: 'security',
    details: `${giveaway.slug}: ${changeNotes.join(' · ')}`,
  });

  return { ok: true };
}

/**
 * Freezes the eligible participant snapshot prior to draw, computing a SHA-256 tamper-evident hash.
 * Requires registration to be closed first. Idempotent if already frozen.
 */
export async function adminFreezeGiveawayParticipants(params: {
  slug?: string;
  admin: GiveawayAdminActor;
  ipAddress?: string;
}): Promise<
  | {
      ok: true;
      alreadyFrozen: boolean;
      frozenParticipantsCount: number;
      frozenSnapshotHash: string;
      entriesFrozenAt: string;
    }
  | { ok: false; status: number; error: string }
> {
  const target = await getGiveawayBySlugOrOfficial(params.slug);
  if (!target) {
    return { ok: false, status: 404, error: 'المسابقة غير موجودة.' };
  }

  const txResult = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM giveaways WHERE id = ${target.id} FOR UPDATE`);
    const [fresh] = await tx
      .select()
      .from(giveaways)
      .where(eq(giveaways.id, target.id))
      .limit(1);

    if (fresh.entriesFrozenAt && fresh.frozenSnapshotHash) {
      return {
        ok: true as const,
        alreadyFrozen: true,
        frozenParticipantsCount: fresh.frozenParticipantsCount ?? 0,
        frozenSnapshotHash: fresh.frozenSnapshotHash,
        entriesFrozenAt: fresh.entriesFrozenAt.toISOString(),
      };
    }

    const now = new Date();
    if (!isRegistrationClosedAt(fresh, now)) {
      return {
        ok: false as const,
        status: 400,
        error: 'يجب إغلاق التسجيل أولاً (أو انتظار انتهاء وقت التسجيل الرسمي) قبل تجميد قائمة المشاركين.',
      };
    }

    const [countRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(giveawayEntries)
      .where(and(eq(giveawayEntries.giveawayId, fresh.id), eq(giveawayEntries.isEligible, true)));

    const totalEligible = countRow?.count ?? 0;
    if (totalEligible === 0) {
      return {
        ok: false as const,
        status: 400,
        error: 'لا يوجد مشاركون مؤهلون لتجميد القائمة وإجراء السحب.',
      };
    }

    // Atomic single-statement bulk ranking across 1,000 to 500,000+ eligible entries
    await tx.execute(sql`
      WITH ranked AS (
        SELECT id, (ROW_NUMBER() OVER (ORDER BY id ASC) - 1)::int AS rnk
        FROM giveaway_entries
        WHERE giveaway_id = ${fresh.id} AND is_eligible = true
      )
      UPDATE giveaway_entries ge
      SET frozen_rank = ranked.rnk
      FROM ranked
      WHERE ge.id = ranked.id
    `);

    // Stream canonical SHA-256 hash in bounded chunks (25,000 rows/chunk) for constant RAM at 500k+ scale
    const hasher = crypto.createHash('sha256');
    hasher.update(`giveaway=${fresh.id}|count=${totalEligible}|entries=`);
    const CHUNK = 25_000;
    let firstItem = true;
    for (let offset = 0; offset < totalEligible; offset += CHUNK) {
      const slice = await tx
        .select({
          id: giveawayEntries.id,
          entryCode: giveawayEntries.entryCode,
          userId: giveawayEntries.userId,
          participantKey: giveawayEntries.participantKey,
          frozenRank: giveawayEntries.frozenRank,
        })
        .from(giveawayEntries)
        .where(
          and(
            eq(giveawayEntries.giveawayId, fresh.id),
            eq(giveawayEntries.isEligible, true),
            sql`${giveawayEntries.frozenRank} >= ${offset} AND ${giveawayEntries.frozenRank} < ${offset + CHUNK}`
          )
        )
        .orderBy(asc(giveawayEntries.frozenRank), asc(giveawayEntries.id));

      if (slice.length > 0) {
        const chunkStr = slice
          .map((e, i) => {
            const rnk = e.frozenRank ?? offset + i;
            const actorRef = e.participantKey || (e.userId != null ? `u:${e.userId}` : `e:${e.id}`);
            return `${rnk}:${e.id}:${e.entryCode}:${actorRef}`;
          })
          .join(',');
        hasher.update(firstItem ? chunkStr : `,${chunkStr}`);
        firstItem = false;
      }
    }
    const snapshotHash = hasher.digest('hex');

    await tx
      .update(giveaways)
      .set({
        registrationManuallyClosed: true,
        entriesFrozenAt: now,
        frozenParticipantsCount: totalEligible,
        frozenSnapshotHash: snapshotHash,
        updatedAt: now,
      })
      .where(eq(giveaways.id, fresh.id));

    await tx.insert(giveawayAuditLogs).values({
      giveawayId: fresh.id,
      actorUserId: params.admin.id,
      actorEmail: params.admin.email,
      action: 'ADMIN_FROZE_PARTICIPANTS',
      details: `تم تجميد قائمة ${totalEligible.toLocaleString('en-US')} مشارك مؤهل ببصمة SHA-256: ${snapshotHash.slice(0, 16)}...`,
      metadataJson: JSON.stringify({
        frozenCount: totalEligible,
        snapshotHash,
      }),
      ipAddress: params.ipAddress ?? null,
    });

    return {
      ok: true as const,
      alreadyFrozen: false,
      frozenParticipantsCount: totalEligible,
      frozenSnapshotHash: snapshotHash,
      entriesFrozenAt: now.toISOString(),
    };
  });

  if (txResult.ok && !txResult.alreadyFrozen) {
    await logSecurityEvent({
      actorUserId: params.admin.id,
      actorEmail: params.admin.email,
      action: 'ADMIN_FROZE_GIVEAWAY_PARTICIPANTS',
      targetType: 'giveaway',
      targetId: String(target.id),
      ipAddress: params.ipAddress,
      severity: 'security',
      details: `Frozen ${txResult.frozenParticipantsCount} entries · SHA256=${txResult.frozenSnapshotHash.slice(0, 20)}`,
    });
  }

  return txResult;
}

/**
 * Starts the official live cryptographic draw inside a locked PostgreSQL transaction.
 * - Strictly requires registration closed.
 * - Strictly forbids re-drawing if a draw already exists (409 Conflict).
 * - Uses Node.js `crypto.randomInt(0, frozenEntries.length)` ONLY (never Math.random, never manual winner!).
 */
export async function adminStartCryptographicDraw(params: {
  slug?: string;
  admin: GiveawayAdminActor;
  ipAddress?: string;
}): Promise<
  | {
      ok: true;
      draw: {
        id: number;
        status: 'spinning';
        frozenEntriesCount: number;
        snapshotHash: string;
        winnerIndex: number;
        winnerDisplayName: string;
        winnerEntryCode: string;
        wheelSpinDurationMs: number;
        targetRotationDeg: number;
        startedAt: string;
      };
      participants: PublicGiveawayParticipant[];
    }
  | { ok: false; status: number; error: string }
> {
  const target = await getGiveawayBySlugOrOfficial(params.slug);
  if (!target) {
    return { ok: false, status: 404, error: 'المسابقة غير موجودة.' };
  }

  const txResult = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM giveaways WHERE id = ${target.id} FOR UPDATE`);

    const [fresh] = await tx
      .select()
      .from(giveaways)
      .where(eq(giveaways.id, target.id))
      .limit(1);

    // Strictly prevent any re-draw
    const [existingDraw] = await tx
      .select()
      .from(giveawayDraws)
      .where(eq(giveawayDraws.giveawayId, fresh.id))
      .limit(1);

    if (existingDraw || fresh.status !== 'scheduled' || fresh.winnerEntryId != null) {
      return {
        ok: false as const,
        status: 409,
        error: 'تم إجراء السحب الرسمي مسبقاً ولا يمكن إعادة السحب أو تغيير النتيجة نهائياً.',
      };
    }

    const now = new Date();
    if (!isRegistrationClosedAt(fresh, now)) {
      return {
        ok: false as const,
        status: 400,
        error: 'لا يمكن بدء السحب قبل إغلاق التسجيل رسمياً.',
      };
    }

    const [eligibleCountRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(giveawayEntries)
      .where(and(eq(giveawayEntries.giveawayId, fresh.id), eq(giveawayEntries.isEligible, true)));

    const totalEligible = eligibleCountRow?.count ?? 0;
    if (totalEligible === 0) {
      return {
        ok: false as const,
        status: 400,
        error: 'لا يوجد أي مشارك مؤهل لبدء السحب.',
      };
    }

    // Freeze automatically inside the same lock if not already frozen
    let snapshotHash = fresh.frozenSnapshotHash;
    if (!fresh.entriesFrozenAt || !snapshotHash) {
      await tx.execute(sql`
        WITH ranked AS (
          SELECT id, (ROW_NUMBER() OVER (ORDER BY id ASC) - 1)::int AS rnk
          FROM giveaway_entries
          WHERE giveaway_id = ${fresh.id} AND is_eligible = true
        )
        UPDATE giveaway_entries ge
        SET frozen_rank = ranked.rnk
        FROM ranked
        WHERE ge.id = ranked.id
      `);

      const hasher = crypto.createHash('sha256');
      hasher.update(`giveaway=${fresh.id}|count=${totalEligible}|entries=`);
      const CHUNK = 25_000;
      let firstItem = true;
      for (let offset = 0; offset < totalEligible; offset += CHUNK) {
        const slice = await tx
          .select({
            id: giveawayEntries.id,
            entryCode: giveawayEntries.entryCode,
            userId: giveawayEntries.userId,
            participantKey: giveawayEntries.participantKey,
            frozenRank: giveawayEntries.frozenRank,
          })
          .from(giveawayEntries)
          .where(
            and(
              eq(giveawayEntries.giveawayId, fresh.id),
              eq(giveawayEntries.isEligible, true),
              sql`${giveawayEntries.frozenRank} >= ${offset} AND ${giveawayEntries.frozenRank} < ${offset + CHUNK}`
            )
          )
          .orderBy(asc(giveawayEntries.frozenRank), asc(giveawayEntries.id));

        if (slice.length > 0) {
          const chunkStr = slice
            .map((e, i) => {
              const rnk = e.frozenRank ?? offset + i;
              const actorRef = e.participantKey || (e.userId != null ? `u:${e.userId}` : `e:${e.id}`);
              return `${rnk}:${e.id}:${e.entryCode}:${actorRef}`;
            })
            .join(',');
          hasher.update(firstItem ? chunkStr : `,${chunkStr}`);
          firstItem = false;
        }
      }
      snapshotHash = hasher.digest('hex');

      await tx
        .update(giveaways)
        .set({
          registrationManuallyClosed: true,
          entriesFrozenAt: now,
          frozenParticipantsCount: totalEligible,
          frozenSnapshotHash: snapshotHash,
          updatedAt: now,
        })
        .where(eq(giveaways.id, fresh.id));
    }

    // CRYPTOGRAPHICALLY SECURE UNIFORM RANDOM WINNER SELECTION ACROSS ALL 100% OF ELIGIBLE ENTRIES
    // Strictly crypto.randomInt — NEVER Math.random(), NEVER manual override!
    const winnerIndex = crypto.randomInt(0, totalEligible);
    const [winningEntry] = await tx
      .select()
      .from(giveawayEntries)
      .where(
        and(
          eq(giveawayEntries.giveawayId, fresh.id),
          eq(giveawayEntries.isEligible, true),
          eq(giveawayEntries.frozenRank, winnerIndex)
        )
      )
      .limit(1);

    if (!winningEntry) {
      return {
        ok: false as const,
        status: 500,
        error: 'تعذّر تحديد الفائز من القائمة المجمّدة. يرجى المحاولة مجدداً.',
      };
    }

    const safeWinnerDisplayName = sanitizePublicDisplayName(winningEntry.displayNameSnapshot);

    const [insertedDraw] = await tx
      .insert(giveawayDraws)
      .values({
        giveawayId: fresh.id,
        initiatedByAdminId: params.admin.id,
        initiatedByAdminEmail: params.admin.email,
        frozenEntriesCount: totalEligible,
        snapshotHash,
        randomIndex: winnerIndex,
        winnerEntryId: winningEntry.id,
        winnerUserId: winningEntry.userId ?? null,
        winnerDisplayName: safeWinnerDisplayName,
        winnerEntryCode: winningEntry.entryCode,
        wheelSpinDurationMs: DEFAULT_WHEEL_SPIN_DURATION_MS,
        status: 'spinning',
        startedAt: now,
      })
      .returning();

    await tx
      .update(giveaways)
      .set({
        status: 'drawing',
        drawStartedAt: now,
        updatedAt: now,
      })
      .where(eq(giveaways.id, fresh.id));

    await tx.insert(giveawayAuditLogs).values({
      giveawayId: fresh.id,
      actorUserId: params.admin.id,
      actorEmail: params.admin.email,
      action: 'ADMIN_STARTED_CRYPTOGRAPHIC_DRAW',
      details: `بدأ السحب العشوائي المشفّر (crypto.randomInt) من بين ${totalEligible.toLocaleString('en-US')} مشارك — الفائز المختار: ${winningEntry.entryCode}`,
      metadataJson: JSON.stringify({
        drawId: insertedDraw.id,
        frozenEntriesCount: totalEligible,
        snapshotHash,
        randomIndex: winnerIndex,
        winnerEntryCode: winningEntry.entryCode,
        winnerParticipantKey: winningEntry.participantKey,
        winnerIsVirtual: winningEntry.isVirtual,
      }),
      ipAddress: params.ipAddress ?? null,
    });

    // Bounded wheel display sample (up to 1,000 slices) with winning entry guaranteed at winnerSlot
    const wheelSampleRows = await tx
      .select({
        id: giveawayEntries.id,
        entryCode: giveawayEntries.entryCode,
        displayNameSnapshot: giveawayEntries.displayNameSnapshot,
        frozenRank: giveawayEntries.frozenRank,
        createdAt: giveawayEntries.createdAt,
      })
      .from(giveawayEntries)
      .where(and(eq(giveawayEntries.giveawayId, fresh.id), eq(giveawayEntries.isEligible, true)))
      .orderBy(desc(giveawayEntries.id))
      .limit(1000);

    const orderedSample = wheelSampleRows.reverse();
    let wheelWinnerSlot = orderedSample.findIndex(
      (row) => row.id === winningEntry.id || row.entryCode === winningEntry.entryCode
    );
    const safeParticipants = orderedSample.map((row) => sanitizePublicParticipant(row));
    if (wheelWinnerSlot < 0 && safeParticipants.length > 0) {
      wheelWinnerSlot = winnerIndex % safeParticipants.length;
      safeParticipants[wheelWinnerSlot] = sanitizePublicParticipant(winningEntry);
    }

    return {
      ok: true as const,
      draw: {
        id: insertedDraw.id,
        status: 'spinning' as const,
        frozenEntriesCount: totalEligible,
        snapshotHash,
        winnerIndex: wheelWinnerSlot >= 0 ? wheelWinnerSlot : 0,
        winnerDisplayName: safeWinnerDisplayName,
        winnerEntryCode: winningEntry.entryCode,
        wheelSpinDurationMs: insertedDraw.wheelSpinDurationMs,
        targetRotationDeg: computeWheelTargetRotationDeg(
          wheelWinnerSlot >= 0 ? wheelWinnerSlot : 0,
          Math.max(1, safeParticipants.length),
          8
        ),
        startedAt: insertedDraw.startedAt.toISOString(),
      },
      participants: safeParticipants,
    };
  });

  if (txResult.ok) {
    await logSecurityEvent({
      actorUserId: params.admin.id,
      actorEmail: params.admin.email,
      action: 'ADMIN_STARTED_GIVEAWAY_DRAW',
      targetType: 'giveaway_draw',
      targetId: String(txResult.draw.id),
      ipAddress: params.ipAddress,
      severity: 'security',
      details: `slug=${target.slug} · count=${txResult.draw.frozenEntriesCount} · winnerCode=${txResult.draw.winnerEntryCode} · sha256=${txResult.draw.snapshotHash.slice(0, 16)}`,
    });
  }

  return txResult;
}

/**
 * Finalizes the draw once the wheel finishes spinning and atomically grants the winner
 * a 6-month (180-day) ULTRA subscription inside the EXISTING subscription system (`source = 'GIVEAWAY'`, $0),
 * sends the winner notification, and publishes a public announcement (display name + entry code ONLY).
 * Strictly idempotent & protected by PostgreSQL row lock + UNIQUE constraint so double prize grant is impossible.
 */
export async function adminFinalizeDrawAndGrantPrize(params: {
  slug?: string;
  admin: GiveawayAdminActor;
  ipAddress?: string;
}): Promise<
  | {
      ok: true;
      alreadyGranted: boolean;
      winner: {
        displayName: string;
        entryCode: string;
        userId: number | null;
        isVirtual: boolean;
      };
      prizeGrant: {
        id: number;
        planTier: string;
        durationDays: number;
        subscriptionId: number | null;
        subscriptionSource: string;
        startsAt: string;
        expiresAt: string;
      };
      announcementId: number | null;
    }
  | { ok: false; status: number; error: string }
> {
  const target = await getGiveawayBySlugOrOfficial(params.slug);
  if (!target) {
    return { ok: false, status: 404, error: 'المسابقة غير موجودة.' };
  }

  const txResult = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM giveaways WHERE id = ${target.id} FOR UPDATE`);

    const [fresh] = await tx
      .select()
      .from(giveaways)
      .where(eq(giveaways.id, target.id))
      .limit(1);

    const [draw] = await tx
      .select()
      .from(giveawayDraws)
      .where(eq(giveawayDraws.giveawayId, fresh.id))
      .limit(1);

    if (!draw) {
      return {
        ok: false as const,
        status: 400,
        error: 'لم يتم بدء السحب بعد ولا يوجد فائز لتثبيت الجائزة.',
      };
    }

    const isVirtualWinner = draw.winnerUserId == null;

    // Strict double-grant protection
    const [existingGrant] = await tx
      .select()
      .from(giveawayPrizeGrants)
      .where(eq(giveawayPrizeGrants.giveawayId, fresh.id))
      .limit(1);

    if (existingGrant) {
      return {
        ok: true as const,
        alreadyGranted: true,
        winner: {
          displayName: sanitizePublicDisplayName(draw.winnerDisplayName),
          entryCode: draw.winnerEntryCode,
          userId: draw.winnerUserId ?? null,
          isVirtual: isVirtualWinner,
        },
        prizeGrant: {
          id: existingGrant.id,
          planTier: existingGrant.planTier,
          durationDays: existingGrant.durationDays,
          subscriptionId: existingGrant.subscriptionId ?? null,
          subscriptionSource: existingGrant.subscriptionSource,
          startsAt: existingGrant.startsAt.toISOString(),
          expiresAt: existingGrant.expiresAt.toISOString(),
        },
        announcementId: fresh.publicAnnouncementId ?? null,
      };
    }

    const now = new Date();
    const durationDays = fresh.prizeDurationDays || OFFICIAL_GIVEAWAY_PRIZE_DAYS;
    const prizeTier = fresh.prizeTier || OFFICIAL_GIVEAWAY_PRIZE_TIER;
    const safeWinnerName = sanitizePublicDisplayName(draw.winnerDisplayName);

    let createdSubId: number | null = null;
    let window = computeGiveawayPrizeWindow({
      now,
      existingActiveUltraExpiresAt: null,
      durationDays,
    });

    if (draw.winnerUserId != null) {
      // Real user winner: check if winner already has an active ULTRA subscription to extend cleanly
      const existingActiveSubs = await tx
        .select()
        .from(userSubscriptions)
        .where(
          and(
            eq(userSubscriptions.userId, draw.winnerUserId),
            eq(userSubscriptions.status, 'active')
          )
        )
        .orderBy(desc(userSubscriptions.expiresAt));

      const existingUltra = existingActiveSubs.find(
        (s) => s.planTier.toLowerCase() === 'ultra' && s.expiresAt.getTime() > now.getTime()
      );

      window = computeGiveawayPrizeWindow({
        now,
        existingActiveUltraExpiresAt: existingUltra?.expiresAt ?? null,
        durationDays,
      });

      // Mark any prior active subscriptions superseded so the winner has one clean authoritative active ULTRA row
      if (existingActiveSubs.length > 0) {
        await tx
          .update(userSubscriptions)
          .set({ status: 'expired', updatedAt: now })
          .where(
            and(
              eq(userSubscriptions.userId, draw.winnerUserId),
              eq(userSubscriptions.status, 'active')
            )
          );
      }

      // Activate ULTRA for 6 full months (180 days) directly inside existing user_subscriptions ($0, source='GIVEAWAY')
      const [createdSub] = await tx
        .insert(userSubscriptions)
        .values({
          userId: draw.winnerUserId,
          planTier: prizeTier,
          status: 'active',
          startsAt: window.startsAt,
          expiresAt: window.expiresAt,
          autoRenew: false,
          cancelAtPeriodEnd: false,
          source: GIVEAWAY_SUBSCRIPTION_SOURCE,
          grantedByAdminId: params.admin.id,
          adminNote: `جائزة ${fresh.title} — اشتراك ULTRA مجاني لمدة ${fresh.prizeDurationMonths} أشهر (${durationDays} يوماً · رقم المشاركة ${draw.winnerEntryCode} · مجاني 0$)`,
          updatedAt: now,
        })
        .returning();

      createdSubId = createdSub.id;

      // Update users.planTier immediately
      await tx
        .update(users)
        .set({
          planTier: prizeTier,
          updatedAt: now,
        })
        .where(eq(users.id, draw.winnerUserId));

      // Send winner in-app notification
      await tx.insert(userNotifications).values({
        userId: draw.winnerUserId,
        type: 'giveaway_winner',
        titleAr: `مبروك! فزت في ${fresh.title} باشتراك ULTRA لمدة 6 أشهر مجاناً`,
        bodyAr: `تهانينا ${safeWinnerName}! تم اختيار رقم مشاركتك (${draw.winnerEntryCode}) فائزاً رسمياً في السحب المباشر، وتم تفعيل اشتراك ULTRA الكامل على حسابك فوراً لمدة 6 أشهر مجاناً حتى تاريخ ${formatBaghdadDateTimeAr(window.expiresAt)}.`,
        metadataJson: JSON.stringify({
          giveawayId: fresh.id,
          giveawaySlug: fresh.slug,
          entryCode: draw.winnerEntryCode,
          planTier: prizeTier,
          source: GIVEAWAY_SUBSCRIPTION_SOURCE,
          startsAt: window.startsAt.toISOString(),
          expiresAt: window.expiresAt.toISOString(),
          subscriptionId: createdSub.id,
        }),
        isRead: false,
      });
    }

    // Record immutable prize grant (unique on giveaway_id & draw_id — guarantees ZERO duplicate ULTRA grant)
    const [grant] = await tx
      .insert(giveawayPrizeGrants)
      .values({
        giveawayId: fresh.id,
        drawId: draw.id,
        winnerEntryId: draw.winnerEntryId,
        winnerUserId: draw.winnerUserId ?? null,
        planTier: prizeTier,
        durationDays,
        subscriptionId: createdSubId,
        subscriptionSource: GIVEAWAY_SUBSCRIPTION_SOURCE,
        startsAt: window.startsAt,
        expiresAt: window.expiresAt,
        grantedByAdminId: params.admin.id,
      })
      .returning();

    // Publish site-wide public announcement (NEVER includes winner's email or entry code!)
    const [publicAnnouncement] = await tx
      .insert(announcements)
      .values({
        titleAr: `إعلان الفائز في ${fresh.title}`,
        bodyAr: `نبارك للفائز ${safeWinnerName} بفوزه باشتراك DABERHA AI ULTRA مجاني لمدة 6 أشهر كاملة!`,
        placement: 'banner',
        isActive: true,
      })
      .returning();

    // Mark draw & giveaway officially completed
    await tx
      .update(giveawayDraws)
      .set({
        status: 'completed',
        completedAt: now,
      })
      .where(eq(giveawayDraws.id, draw.id));

    await tx
      .update(giveaways)
      .set({
        status: 'completed',
        drawCompletedAt: now,
        winnerEntryId: draw.winnerEntryId,
        winnerUserId: draw.winnerUserId ?? null,
        winnerDisplayName: safeWinnerName,
        winnerEntryCode: draw.winnerEntryCode,
        prizeGrantedAt: now,
        prizeSubscriptionId: createdSubId,
        publicAnnouncementId: publicAnnouncement.id,
        updatedAt: now,
      })
      .where(eq(giveaways.id, fresh.id));

    await tx.insert(giveawayAuditLogs).values({
      giveawayId: fresh.id,
      actorUserId: params.admin.id,
      actorEmail: params.admin.email,
      action: 'GIVEAWAY_DRAW_FINALIZED_AND_PRIZE_GRANTED',
      details: createdSubId
        ? `تم إعلان الفائز (${draw.winnerEntryCode}) وتفعيل اشتراك ULTRA لمدة ${durationDays} يوماً (source=GIVEAWAY, subId=${createdSubId}) وإرسال الإشعار ونشر الإعلان العام.`
        : `تم إعلان الفائز (${draw.winnerEntryCode}) وتوثيق منحة ULTRA لمدة ${durationDays} يوماً (source=GIVEAWAY, grantId=${grant.id}) ونشر الإعلان العام.`,
      metadataJson: JSON.stringify({
        drawId: draw.id,
        grantId: grant.id,
        subscriptionId: createdSubId,
        winnerIsVirtual: isVirtualWinner,
        announcementId: publicAnnouncement.id,
        expiresAt: window.expiresAt.toISOString(),
      }),
      ipAddress: params.ipAddress ?? null,
    });

    return {
      ok: true as const,
      alreadyGranted: false,
      winner: {
        displayName: safeWinnerName,
        entryCode: draw.winnerEntryCode,
        userId: draw.winnerUserId ?? null,
        isVirtual: isVirtualWinner,
      },
      prizeGrant: {
        id: grant.id,
        planTier: grant.planTier,
        durationDays: grant.durationDays,
        subscriptionId: grant.subscriptionId ?? null,
        subscriptionSource: grant.subscriptionSource,
        startsAt: grant.startsAt.toISOString(),
        expiresAt: grant.expiresAt.toISOString(),
      },
      announcementId: publicAnnouncement.id,
    };
  });

  if (txResult.ok && !txResult.alreadyGranted) {
    // Invalidate entitlement caches immediately when a real user won
    if (txResult.winner.userId != null) {
      invalidateUserEntitlementCaches(txResult.winner.userId);
    }

    await logSecurityEvent({
      actorUserId: params.admin.id,
      actorEmail: params.admin.email,
      action: 'GIVEAWAY_PRIZE_GRANTED_ULTRA_6M',
      targetType: 'giveaway_prize_grant',
      targetId: String(txResult.prizeGrant.id),
      ipAddress: params.ipAddress,
      severity: 'security',
      details: `slug=${target.slug} · winnerCode=${txResult.winner.entryCode} · virtual=${txResult.winner.isVirtual} · subId=${txResult.prizeGrant.subscriptionId ?? 'none'} · expires=${txResult.prizeGrant.expiresAt}`,
    });
  }

  return txResult;
}

/**
 * Admin-only idempotent virtual participants manager.
 * - Generates or trims virtual participants (`isVirtual = true`, `userId = null`) to match `targetCount`.
 * - NEVER creates real `users` rows, NEVER sends OTPs, NEVER deletes or modifies real user entries.
 * - Re-running with the same `targetCount` is strictly idempotent (`addedCount = 0`, `removedCount = 0`).
 * - Logs every change to both `giveaway_audit_logs` and `admin_logs`.
 */
export async function adminSyncVirtualParticipants(params: {
  slug?: string;
  targetCount?: number;
  admin: GiveawayAdminActor;
  ipAddress?: string;
}): Promise<
  | {
      ok: true;
      idempotentNoOp: boolean;
      targetCount: number;
      previousVirtualCount: number;
      currentVirtualCount: number;
      realParticipantsCount: number;
      totalParticipantsCount: number;
      addedCount: number;
      removedCount: number;
    }
  | { ok: false; status: number; error: string }
> {
  const requested =
    params.targetCount == null
      ? DEFAULT_VIRTUAL_PARTICIPANTS_COUNT
      : Math.floor(params.targetCount);

  if (!Number.isFinite(requested) || requested < 0 || requested > MAX_VIRTUAL_PARTICIPANTS) {
    return {
      ok: false,
      status: 400,
      error: `يجب أن يكون عدد المشاركين الافتراضيين بين 0 و ${MAX_VIRTUAL_PARTICIPANTS}.`,
    };
  }

  const target = await getGiveawayBySlugOrOfficial(params.slug);
  if (!target) {
    return { ok: false, status: 404, error: 'المسابقة غير موجودة.' };
  }

  const txResult = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM giveaways WHERE id = ${target.id} FOR UPDATE`);

    const [fresh] = await tx
      .select()
      .from(giveaways)
      .where(eq(giveaways.id, target.id))
      .limit(1);

    if (fresh.status !== 'scheduled' || fresh.entriesFrozenAt != null) {
      return {
        ok: false as const,
        status: 409,
        error: 'لا يمكن تعديل عدد المشاركين الافتراضيين بعد تجميد القائمة أو بدء السحب.',
      };
    }

    const existingVirtualRows = await tx
      .select({ id: giveawayEntries.id })
      .from(giveawayEntries)
      .where(and(eq(giveawayEntries.giveawayId, fresh.id), eq(giveawayEntries.isVirtual, true)))
      .orderBy(desc(giveawayEntries.id));

    const existingGiveawayRows = await tx
      .select({
        emailSnapshot: giveawayEntries.emailSnapshot,
        isVirtual: giveawayEntries.isVirtual,
      })
      .from(giveawayEntries)
      .where(eq(giveawayEntries.giveawayId, fresh.id));

    const globalEntryCodes = await tx
      .select({ entryCode: giveawayEntries.entryCode })
      .from(giveawayEntries);

    const previousVirtualCount = existingVirtualRows.length;
    const realParticipantsCount = existingGiveawayRows.filter((r) => !r.isVirtual).length;

    // Strict idempotency when already at exact targetCount — prevents duplicates on re-run
    if (requested === previousVirtualCount) {
      return {
        ok: true as const,
        idempotentNoOp: true,
        targetCount: requested,
        previousVirtualCount,
        currentVirtualCount: previousVirtualCount,
        realParticipantsCount,
        totalParticipantsCount: previousVirtualCount + realParticipantsCount,
        addedCount: 0,
        removedCount: 0,
      };
    }

    let addedCount = 0;
    let removedCount = 0;

    if (requested > previousVirtualCount) {
      const delta = requested - previousVirtualCount;
      const existingEmails = new Set(
        existingGiveawayRows.map((r) => r.emailSnapshot.trim().toLowerCase())
      );
      const existingEntryCodes = new Set(globalEntryCodes.map((r) => r.entryCode));

      const generated = generateVirtualParticipantsBatch({
        count: delta,
        startSequenceNumber: existingGiveawayRows.length + 1,
        existingEmails,
        existingEntryCodes,
        windowStartMs: fresh.registrationStartsAt.getTime(),
        windowEndMs: Math.min(Date.now(), fresh.registrationEndsAt.getTime()),
      });

      const CHUNK_SIZE = 250;
      for (let offset = 0; offset < generated.length; offset += CHUNK_SIZE) {
        const chunk = generated.slice(offset, offset + CHUNK_SIZE);
        await tx.insert(giveawayEntries).values(
          chunk.map((item) => ({
            giveawayId: fresh.id,
            userId: null,
            participantKey: item.participantKey,
            isVirtual: true,
            entryCode: item.entryCode,
            displayNameSnapshot: item.displayName,
            emailSnapshot: item.email,
            isEligible: true,
            ipAddress: null,
            createdAt: item.createdAt,
          }))
        );
      }

      addedCount = generated.length;

      await tx.insert(giveawayAuditLogs).values({
        giveawayId: fresh.id,
        actorUserId: params.admin.id,
        actorEmail: params.admin.email,
        action: 'ADMIN_GENERATED_VIRTUAL_PARTICIPANTS',
        details: `تم توليد وإضافة ${addedCount} مشارك افتراضي (الإجمالي الافتراضي: ${previousVirtualCount} → ${requested} · الحقيقيون: ${realParticipantsCount}).`,
        metadataJson: JSON.stringify({
          previousVirtualCount,
          targetCount: requested,
          addedCount,
          realParticipantsCount,
          totalParticipantsCount: requested + realParticipantsCount,
        }),
        ipAddress: params.ipAddress ?? null,
      });
    } else {
      const toRemove = previousVirtualCount - requested;
      const idsToDelete = existingVirtualRows.slice(0, toRemove).map((r) => r.id);

      if (idsToDelete.length > 0) {
        const CHUNK_SIZE = 500;
        for (let offset = 0; offset < idsToDelete.length; offset += CHUNK_SIZE) {
          const chunkIds = idsToDelete.slice(offset, offset + CHUNK_SIZE);
          await tx
            .delete(giveawayEntries)
            .where(
              and(
                eq(giveawayEntries.giveawayId, fresh.id),
                eq(giveawayEntries.isVirtual, true),
                inArray(giveawayEntries.id, chunkIds)
              )
            );
        }
        removedCount = idsToDelete.length;
      }

      await tx.insert(giveawayAuditLogs).values({
        giveawayId: fresh.id,
        actorUserId: params.admin.id,
        actorEmail: params.admin.email,
        action: 'ADMIN_TRIMMED_VIRTUAL_PARTICIPANTS',
        details: `تم تقليص وحذف ${removedCount} مشارك افتراضي دون المساس بالحسابات الحقيقية (الافتراضيون: ${previousVirtualCount} → ${requested} · الحقيقيون: ${realParticipantsCount}).`,
        metadataJson: JSON.stringify({
          previousVirtualCount,
          targetCount: requested,
          removedCount,
          realParticipantsCount,
          totalParticipantsCount: requested + realParticipantsCount,
        }),
        ipAddress: params.ipAddress ?? null,
      });
    }

    return {
      ok: true as const,
      idempotentNoOp: false,
      targetCount: requested,
      previousVirtualCount,
      currentVirtualCount: requested,
      realParticipantsCount,
      totalParticipantsCount: requested + realParticipantsCount,
      addedCount,
      removedCount,
    };
  });

  if (txResult.ok && !txResult.idempotentNoOp) {
    await logSecurityEvent({
      actorUserId: params.admin.id,
      actorEmail: params.admin.email,
      action:
        txResult.addedCount > 0
          ? 'ADMIN_GENERATED_VIRTUAL_PARTICIPANTS'
          : 'ADMIN_TRIMMED_VIRTUAL_PARTICIPANTS',
      targetType: 'giveaway',
      targetId: String(target.id),
      ipAddress: params.ipAddress,
      severity: 'security',
      details: `slug=${target.slug} · virtual=${txResult.previousVirtualCount}->${txResult.currentVirtualCount} · added=${txResult.addedCount} · removed=${txResult.removedCount} · real=${txResult.realParticipantsCount}`,
    });
  }

  return txResult;
}

/**
 * Admin-only deletion of ALL virtual participants (`isVirtual = true`) in a giveaway.
 * Strictly NEVER touches real user entries (`isVirtual = false`) or the `users` table.
 */
export async function adminDeleteAllVirtualParticipants(params: {
  slug?: string;
  admin: GiveawayAdminActor;
  ipAddress?: string;
}): Promise<
  | {
      ok: true;
      deletedCount: number;
      remainingRealParticipantsCount: number;
    }
  | { ok: false; status: number; error: string }
> {
  const target = await getGiveawayBySlugOrOfficial(params.slug);
  if (!target) {
    return { ok: false, status: 404, error: 'المسابقة غير موجودة.' };
  }

  const txResult = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM giveaways WHERE id = ${target.id} FOR UPDATE`);

    const [fresh] = await tx
      .select()
      .from(giveaways)
      .where(eq(giveaways.id, target.id))
      .limit(1);

    if (fresh.status !== 'scheduled' || fresh.entriesFrozenAt != null) {
      return {
        ok: false as const,
        status: 409,
        error: 'لا يمكن حذف المشاركين الافتراضيين بعد تجميد القائمة أو بدء السحب.',
      };
    }

    const deletedRows = await tx
      .delete(giveawayEntries)
      .where(and(eq(giveawayEntries.giveawayId, fresh.id), eq(giveawayEntries.isVirtual, true)))
      .returning({ id: giveawayEntries.id });

    const [realCountRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(giveawayEntries)
      .where(and(eq(giveawayEntries.giveawayId, fresh.id), eq(giveawayEntries.isVirtual, false)));

    const deletedCount = deletedRows.length;
    const remainingRealParticipantsCount = realCountRow?.count ?? 0;

    await tx.insert(giveawayAuditLogs).values({
      giveawayId: fresh.id,
      actorUserId: params.admin.id,
      actorEmail: params.admin.email,
      action: 'ADMIN_DELETED_ALL_VIRTUAL_PARTICIPANTS',
      details: `تم حذف جميع المشاركين الافتراضيين (${deletedCount} مشارك) مع الإبقاء على جميع المشاركين الحقيقيين (${remainingRealParticipantsCount}) دون أي تأثير.`,
      metadataJson: JSON.stringify({
        deletedCount,
        remainingRealParticipantsCount,
      }),
      ipAddress: params.ipAddress ?? null,
    });

    return {
      ok: true as const,
      deletedCount,
      remainingRealParticipantsCount,
    };
  });

  if (txResult.ok) {
    await logSecurityEvent({
      actorUserId: params.admin.id,
      actorEmail: params.admin.email,
      action: 'ADMIN_DELETED_ALL_VIRTUAL_PARTICIPANTS',
      targetType: 'giveaway',
      targetId: String(target.id),
      ipAddress: params.ipAddress,
      severity: 'security',
      details: `slug=${target.slug} · deletedVirtual=${txResult.deletedCount} · remainingReal=${txResult.remainingRealParticipantsCount}`,
    });
  }

  return txResult;
}
