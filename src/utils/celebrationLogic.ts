/**
 * Pure business logic & state machine for:
 * DABERHA AI MEGA GIVEAWAY 2026 – LIVE WINNER CELEBRATION EXPERIENCE
 *
 * Zero framework or database dependencies so every invariant is deterministically unit-testable:
 * - Strict separation between Winner Selection (locked server-side) and Public Reveal
 * - Zero private PII (emails, user IDs, IPs) in public payloads
 * - Unified synchronized state across all connected devices & late joiners
 * - Zero duplicate reveal animation replay on page reload
 * - Documented admin audit requirement for Event Reset / Winner changes
 */

export type CelebrationPhase =
  | 'inactive'
  | 'celebration'
  | 'live_draw'
  | 'winner_revealed'
  | 'winner_shown';

export const VALID_CELEBRATION_PHASES: readonly CelebrationPhase[] = [
  'inactive',
  'celebration',
  'live_draw',
  'winner_revealed',
  'winner_shown',
] as const;

export const CELEBRATION_SETTINGS_KEY = 'giveaway_celebration_state_v1';

export const CELEBRATION_COPY = {
  eventTitle: 'DABERHA AI MEGA GIVEAWAY 2026',
  preDrawHeadlineAr: 'اللحظة المنتظرة اقتربت!',
  preDrawSubheadlineAr: 'استعدوا لمعرفة الفائز المحظوظ!',
  liveDrawHeadlineAr: 'يجري الآن اختيار الفائز...',
  winnerBadge: 'WINNER 2026',
  winnerCongratsAr: 'مبروك للفائز المحظوظ!',
  winnerCongratsEn: 'Congratulations!',
  prizeSummaryAr: 'اشتراك DABERHA AI ULTRA مجاني لمدة 6 أشهر كاملة',
} as const;

/**
 * Internal server-persisted celebration record (stored in site_settings).
 * Never sent raw to public clients.
 */
export interface StoredCelebrationState {
  phase: CelebrationPhase;
  version: number;
  eventCycle: number;
  giveawaySlug: string;
  eventTitle: string;
  prizeSummaryAr: string;
  drawScheduledAtIso: string;
  updatedAtIso: string;
  updatedByAdminEmail: string | null;
  celebrationStartedAtIso: string | null;
  liveDrawStartedAtIso: string | null;
  revealEventId: string | null;
  revealedAtIso: string | null;
  eligiblePoolCount: number;
  /** Safe public display names sampled from real eligible participants for the Live Draw ticker */
  tickerNames: string[];
  /**
   * Server-locked real winner selected via CSPRNG from eligible giveaway_entries
   * (or synchronized from an existing official giveaway_draws row).
   * STRICTLY HIDDEN from public payloads until phase === 'winner_revealed' | 'winner_shown'.
   */
  lockedWinner: {
    entryId: number;
    entryCode: string;
    displayName: string;
    selectedAtIso: string;
    selectedByAdminEmail: string;
    selectionSource: 'official_draw' | 'csprng_eligible_pool';
  } | null;
}

/**
 * Public-safe celebration state broadcast via SSE and GET /api/giveaway/celebration/state.
 * Guaranteed NEVER to include emails, userIds, entryCodes, or hidden winner during live_draw.
 */
export interface PublicCelebrationState {
  phase: CelebrationPhase;
  version: number;
  eventCycle: number;
  eventTitle: string;
  prizeSummaryAr: string;
  drawScheduledAtIso: string;
  serverNowIso: string;
  updatedAtIso: string;
  celebrationStartedAtIso: string | null;
  liveDrawStartedAtIso: string | null;
  revealEventId: string | null;
  revealedAtIso: string | null;
  eligiblePoolCount: number;
  /** Real eligible participant display names (sanitized, zero PII) only during live_draw / winner_revealed */
  tickerNames: string[];
  /** Strictly null unless phase is 'winner_revealed' or 'winner_shown' */
  winner: {
    displayName: string;
    badge: string;
    revealedAtIso: string;
  } | null;
}

/**
 * Admin-only celebration overview returned by GET /api/giveaway/admin/celebration/state.
 * Includes private lockedWinner preview BEFORE public reveal so admins can verify selection.
 */
export interface AdminCelebrationOverview {
  publicState: PublicCelebrationState;
  connectedViewers: number;
  updatedByAdminEmail: string | null;
  lockedWinnerPreview: {
    entryId: number;
    entryCode: string;
    displayName: string;
    selectedAtIso: string;
    selectedByAdminEmail: string;
    selectionSource: 'official_draw' | 'csprng_eligible_pool';
    isPubliclyRevealed: boolean;
  } | null;
  availableActions: {
    canEnableCelebration: boolean;
    canStartLiveDraw: boolean;
    canRevealWinner: boolean;
    canShowWinner: boolean;
    canEndCelebration: boolean;
    canResetEvent: boolean;
  };
  recentAuditLogs: Array<{
    id: number;
    actorEmail: string | null;
    action: string;
    details: string;
    createdAt: string;
  }>;
}

export interface CountdownParts {
  totalMs: number;
  isReached: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export function createDefaultStoredCelebrationState(
  drawScheduledAtIso: string,
  nowIso = new Date().toISOString()
): StoredCelebrationState {
  return {
    phase: 'inactive',
    version: 1,
    eventCycle: 1,
    giveawaySlug: 'mega-giveaway-2026',
    eventTitle: CELEBRATION_COPY.eventTitle,
    prizeSummaryAr: CELEBRATION_COPY.prizeSummaryAr,
    drawScheduledAtIso,
    updatedAtIso: nowIso,
    updatedByAdminEmail: null,
    celebrationStartedAtIso: null,
    liveDrawStartedAtIso: null,
    revealEventId: null,
    revealedAtIso: null,
    eligiblePoolCount: 0,
    tickerNames: [],
    lockedWinner: null,
  };
}

/**
 * Sanitizes any participant display name for safe public display on the Live Draw & Winner stage.
 * Strips email patterns, control chars, and excessive whitespace while preserving Arabic/English names.
 */
export function sanitizeCelebrationDisplayName(raw: string | null | undefined): string {
  const cleaned = String(raw || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return 'مشارك دبرها';

  // Never allow an email address to leak publicly on stage
  if (cleaned.includes('@')) {
    const localPart = cleaned.split('@')[0]?.replace(/[._+-]+/g, ' ').trim();
    return localPart && localPart.length >= 2 ? localPart.slice(0, 48) : 'مشارك دبرها';
  }

  return cleaned.slice(0, 64);
}

/**
 * Safely parses stored JSON from site_settings with full schema validation and fallback.
 */
export function parseStoredCelebrationState(
  rawJson: string | null | undefined,
  fallbackDrawScheduledAtIso: string
): StoredCelebrationState {
  const fallback = createDefaultStoredCelebrationState(fallbackDrawScheduledAtIso);
  if (!rawJson) return fallback;

  try {
    const parsed = JSON.parse(rawJson) as Partial<StoredCelebrationState>;
    const phase: CelebrationPhase = VALID_CELEBRATION_PHASES.includes(
      parsed.phase as CelebrationPhase
    )
      ? (parsed.phase as CelebrationPhase)
      : 'inactive';

    const lockedWinner =
      parsed.lockedWinner &&
      typeof parsed.lockedWinner.entryId === 'number' &&
      typeof parsed.lockedWinner.displayName === 'string' &&
      typeof parsed.lockedWinner.entryCode === 'string'
        ? {
            entryId: parsed.lockedWinner.entryId,
            entryCode: parsed.lockedWinner.entryCode,
            displayName: sanitizeCelebrationDisplayName(parsed.lockedWinner.displayName),
            selectedAtIso:
              typeof parsed.lockedWinner.selectedAtIso === 'string'
                ? parsed.lockedWinner.selectedAtIso
                : fallback.updatedAtIso,
            selectedByAdminEmail:
              typeof parsed.lockedWinner.selectedByAdminEmail === 'string'
                ? parsed.lockedWinner.selectedByAdminEmail
                : 'admin',
            selectionSource:
              parsed.lockedWinner.selectionSource === 'official_draw'
                ? ('official_draw' as const)
                : ('csprng_eligible_pool' as const),
          }
        : null;

    const tickerNames = Array.isArray(parsed.tickerNames)
      ? parsed.tickerNames
          .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
          .map((n) => sanitizeCelebrationDisplayName(n))
          .slice(0, 96)
      : [];

    return {
      phase,
      version:
        typeof parsed.version === 'number' && Number.isFinite(parsed.version) && parsed.version >= 1
          ? Math.floor(parsed.version)
          : 1,
      eventCycle:
        typeof parsed.eventCycle === 'number' &&
        Number.isFinite(parsed.eventCycle) &&
        parsed.eventCycle >= 1
          ? Math.floor(parsed.eventCycle)
          : 1,
      giveawaySlug:
        typeof parsed.giveawaySlug === 'string' && parsed.giveawaySlug.trim()
          ? parsed.giveawaySlug.trim()
          : fallback.giveawaySlug,
      eventTitle:
        typeof parsed.eventTitle === 'string' && parsed.eventTitle.trim()
          ? parsed.eventTitle.trim()
          : CELEBRATION_COPY.eventTitle,
      prizeSummaryAr:
        typeof parsed.prizeSummaryAr === 'string' && parsed.prizeSummaryAr.trim()
          ? parsed.prizeSummaryAr.trim()
          : CELEBRATION_COPY.prizeSummaryAr,
      drawScheduledAtIso:
        typeof parsed.drawScheduledAtIso === 'string' &&
        !Number.isNaN(new Date(parsed.drawScheduledAtIso).getTime())
          ? parsed.drawScheduledAtIso
          : fallbackDrawScheduledAtIso,
      updatedAtIso:
        typeof parsed.updatedAtIso === 'string' ? parsed.updatedAtIso : fallback.updatedAtIso,
      updatedByAdminEmail:
        typeof parsed.updatedByAdminEmail === 'string' ? parsed.updatedByAdminEmail : null,
      celebrationStartedAtIso:
        typeof parsed.celebrationStartedAtIso === 'string' ? parsed.celebrationStartedAtIso : null,
      liveDrawStartedAtIso:
        typeof parsed.liveDrawStartedAtIso === 'string' ? parsed.liveDrawStartedAtIso : null,
      revealEventId: typeof parsed.revealEventId === 'string' ? parsed.revealEventId : null,
      revealedAtIso: typeof parsed.revealedAtIso === 'string' ? parsed.revealedAtIso : null,
      eligiblePoolCount:
        typeof parsed.eligiblePoolCount === 'number' && parsed.eligiblePoolCount >= 0
          ? Math.floor(parsed.eligiblePoolCount)
          : 0,
      tickerNames,
      lockedWinner,
    };
  } catch {
    return fallback;
  }
}

/**
 * Converts internal server state into a strictly sanitized public payload.
 * Security & fairness guarantees:
 * 1. NEVER exposes lockedWinner during 'inactive', 'celebration', or 'live_draw'.
 * 2. NEVER exposes emails, user IDs, or entry codes publicly.
 * 3. Only includes tickerNames when actively needed for live_draw or reveal deceleration.
 */
export function buildPublicCelebrationPayload(
  stored: StoredCelebrationState,
  serverNowIso = new Date().toISOString()
): PublicCelebrationState {
  const isWinnerPublic =
    (stored.phase === 'winner_revealed' || stored.phase === 'winner_shown') &&
    stored.lockedWinner !== null;

  const includeTicker = stored.phase === 'live_draw' || stored.phase === 'winner_revealed';

  return {
    phase: stored.phase,
    version: stored.version,
    eventCycle: stored.eventCycle,
    eventTitle: stored.eventTitle || CELEBRATION_COPY.eventTitle,
    prizeSummaryAr: stored.prizeSummaryAr || CELEBRATION_COPY.prizeSummaryAr,
    drawScheduledAtIso: stored.drawScheduledAtIso,
    serverNowIso,
    updatedAtIso: stored.updatedAtIso,
    celebrationStartedAtIso: stored.celebrationStartedAtIso,
    liveDrawStartedAtIso: stored.liveDrawStartedAtIso,
    revealEventId: isWinnerPublic ? stored.revealEventId : null,
    revealedAtIso: isWinnerPublic ? stored.revealedAtIso : null,
    eligiblePoolCount: stored.eligiblePoolCount,
    tickerNames: includeTicker ? stored.tickerNames.map(sanitizeCelebrationDisplayName) : [],
    winner: isWinnerPublic
      ? {
          displayName: sanitizeCelebrationDisplayName(stored.lockedWinner!.displayName),
          badge: CELEBRATION_COPY.winnerBadge,
          revealedAtIso: stored.revealedAtIso || stored.updatedAtIso,
        }
      : null,
  };
}

/**
 * Computes which Admin actions are currently valid given the authoritative stored state.
 */
export function computeCelebrationAvailableActions(stored: StoredCelebrationState) {
  const hasWinner = stored.lockedWinner !== null;
  return {
    canEnableCelebration: stored.phase !== 'celebration',
    canStartLiveDraw: stored.phase !== 'live_draw',
    canRevealWinner: hasWinner && stored.phase !== 'winner_revealed',
    canShowWinner: hasWinner && stored.phase !== 'winner_shown',
    canEndCelebration: stored.phase !== 'inactive',
    canResetEvent: true,
  };
}

/**
 * Validates the mandatory administrative audit reason for resetting the celebration event.
 */
export function validateAdminResetReason(reason: unknown): { ok: true; reason: string } | { ok: false; error: string } {
  const trimmed = typeof reason === 'string' ? reason.trim() : '';
  if (trimmed.length < 6) {
    return {
      ok: false,
      error: 'يرجى كتابة سبب إداري واضح (6 أحرف على الأقل) لتوثيق عملية إعادة ضبط المسابقة في سجل التدقيق.',
    };
  }
  if (trimmed.length > 300) {
    return {
      ok: false,
      error: 'يجب ألا يتجاوز سبب إعادة الضبط 300 حرف.',
    };
  }
  return { ok: true, reason: trimmed };
}

/**
 * Computes deterministic countdown parts using server-synchronized current time.
 */
export function computeCountdownParts(targetIso: string, nowMs: number): CountdownParts {
  const targetMs = new Date(targetIso).getTime();
  if (!Number.isFinite(targetMs) || !Number.isFinite(nowMs)) {
    return { totalMs: 0, isReached: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const diff = Math.max(0, targetMs - nowMs);
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return {
    totalMs: diff,
    isReached: diff === 0,
    days,
    hours,
    minutes,
    seconds,
  };
}

/**
 * Determines whether the client should play the dramatic cinematic reveal sequence
 * (deceleration -> dim -> golden flash -> fireworks burst) or jump directly to the
 * settled Winner 2026 showcase.
 *
 * Guarantees:
 * - Page refresh / reload NEVER replays the dramatic explosion (checked via alreadySeenRevealId).
 * - Late joiners arriving > 14s after revealedAtIso see the settled Winner 2026 showcase directly.
 * - Visitors in 'winner_shown' see the settled showcase directly.
 * - Visitors with prefers-reduced-motion skip the flash/explosion and see the settled showcase directly.
 */
export function shouldPlayDramaticRevealSequence(params: {
  phase: CelebrationPhase;
  revealEventId: string | null;
  revealedAtIso: string | null;
  serverNowMs: number;
  alreadySeenRevealId: boolean;
  prefersReducedMotion: boolean;
  transitionedLiveFromDraw: boolean;
}): boolean {
  if (params.phase !== 'winner_revealed') return false;
  if (!params.revealEventId) return false;
  if (params.prefersReducedMotion) return false;
  if (params.alreadySeenRevealId) return false;

  // If the visitor was actively watching when the live SSE event arrived, always play it once
  if (params.transitionedLiveFromDraw) return true;

  // Otherwise check recency: only play if reveal just happened within the last 14 seconds
  if (!params.revealedAtIso) return false;
  const revealedMs = new Date(params.revealedAtIso).getTime();
  if (!Number.isFinite(revealedMs)) return false;
  const elapsedMs = params.serverNowMs - revealedMs;
  return elapsedMs >= -5000 && elapsedMs <= 14_000;
}

/**
 * Pure monotonic version guard for real-time SSE + REST reconciliation.
 * Prevents an out-of-order stale response from overwriting a newer synchronized state.
 */
export function shouldAcceptIncomingCelebrationState(
  current: PublicCelebrationState | null,
  incoming: PublicCelebrationState
): boolean {
  if (!current) return true;
  if (incoming.eventCycle > current.eventCycle) return true;
  if (incoming.eventCycle < current.eventCycle) return false;
  return incoming.version >= current.version;
}
