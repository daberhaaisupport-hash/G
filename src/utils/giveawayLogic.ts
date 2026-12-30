/**
 * Pure domain logic for DABERHA AI MEGA GIVEAWAY 2026.
 * Zero DB/HTTP dependencies — 100% deterministic and unit-tested via node:test.
 * NOTE: Every relative import in server-loaded files MUST include explicit .ts extensions for Node 22 ESM.
 */

export const OFFICIAL_GIVEAWAY_SLUG = 'mega-giveaway-2026';
export const OFFICIAL_GIVEAWAY_TITLE = 'DABERHA AI MEGA GIVEAWAY 2026';
export const OFFICIAL_GIVEAWAY_HEADLINE_AR = 'اربح اشتراك ULTRA مجاناً لمدة 6 أشهر!';
export const OFFICIAL_GIVEAWAY_TIMEZONE = 'Asia/Baghdad';

// Official Baghdad (UTC+3) timestamps in UTC ISO-8601:
// Friday 2026-12-11 12:00:00 Asia/Baghdad = 2026-12-11T09:00:00.000Z
export const OFFICIAL_GIVEAWAY_START_ISO = '2026-12-11T09:00:00.000Z';
// Thursday 2026-12-17 23:59:59 Asia/Baghdad = 2026-12-17T20:59:59.000Z
export const OFFICIAL_GIVEAWAY_END_ISO = '2026-12-17T20:59:59.000Z';
// Friday 2026-12-18 00:00:00 Asia/Baghdad = 2026-12-17T21:00:00.000Z (strict cutoff: 0 entries allowed from this instant)
export const OFFICIAL_GIVEAWAY_HARD_CUTOFF_ISO = '2026-12-17T21:00:00.000Z';
// Friday 2026-12-18 20:00:00 Asia/Baghdad = 2026-12-18T17:00:00.000Z (official scheduled live draw time)
export const OFFICIAL_GIVEAWAY_DRAW_ISO = '2026-12-18T17:00:00.000Z';

export const OFFICIAL_GIVEAWAY_PRIZE_TIER = 'ultra' as const;
export const OFFICIAL_GIVEAWAY_PRIZE_MONTHS = 6;
export const OFFICIAL_GIVEAWAY_PRIZE_DAYS = 180;
export const GIVEAWAY_SUBSCRIPTION_SOURCE = 'GIVEAWAY' as const;
export const DEFAULT_WHEEL_SPIN_DURATION_MS = 8500;

export type GiveawayDbStatus = 'scheduled' | 'drawing' | 'completed';

export type GiveawayLifecycleStatus =
  | 'not_started'
  | 'open'
  | 'closed'
  | 'awaiting_draw'
  | 'drawing'
  | 'winner_announced';

export interface GiveawayStatusMeta {
  status: GiveawayLifecycleStatus;
  labelAr: string;
  descriptionAr: string;
  tone: 'slate' | 'emerald' | 'amber' | 'violet' | 'gold';
  countdownMode: 'to_start' | 'to_end' | 'to_draw' | 'none';
  countdownTargetIso: string | null;
}

export interface GiveawayTimingRecord {
  registrationStartsAt: Date | string;
  registrationEndsAt: Date | string;
  drawScheduledAt: Date | string;
  registrationManuallyClosed: boolean;
  entriesFrozenAt: Date | string | null;
  status: GiveawayDbStatus | string;
  winnerEntryId: number | null;
}

export type EntryEligibilityReason =
  | 'eligible'
  | 'auth_required'
  | 'already_entered'
  | 'account_inactive'
  | 'email_unverified'
  | 'not_started'
  | 'registration_closed'
  | 'draw_started_or_completed';

export interface EntryEligibilityResult {
  canEnter: boolean;
  reason: EntryEligibilityReason;
  messageAr: string;
}

export interface CountdownParts {
  totalMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isExpired: boolean;
}

export interface PublicGiveawayParticipant {
  displayName: string;
  frozenRank: number | null;
  rank?: number;
}

function toMs(value: Date | string | null | undefined): number {
  if (!value) return Number.NaN;
  const d = value instanceof Date ? value : new Date(value);
  return d.getTime();
}

/**
 * Computes the strict exclusive registration cutoff instant in ms.
 * If registrationEndsAt is 23:59:59.000, the whole second 23:59:59 is allowed
 * and the exact next second (00:00:00.000) is strictly blocked.
 */
export function computeStrictRegistrationCutoffMs(registrationEndsAt: Date | string): number {
  const endMs = toMs(registrationEndsAt);
  if (!Number.isFinite(endMs)) return 0;
  // Floor to whole second + 1000ms so 23:59:59.000..999 is included and 00:00:00.000 is strictly excluded.
  return Math.floor(endMs / 1000) * 1000 + 1000;
}

export function isRegistrationClosedAt(
  giveaway: Pick<
    GiveawayTimingRecord,
    'registrationStartsAt' | 'registrationEndsAt' | 'registrationManuallyClosed' | 'entriesFrozenAt' | 'status'
  >,
  now: Date | number = Date.now()
): boolean {
  const nowMs = now instanceof Date ? now.getTime() : now;
  if (giveaway.status === 'drawing' || giveaway.status === 'completed') return true;
  if (giveaway.registrationManuallyClosed) return true;
  if (giveaway.entriesFrozenAt) return true;
  const cutoffMs = computeStrictRegistrationCutoffMs(giveaway.registrationEndsAt);
  return nowMs >= cutoffMs;
}

export function isRegistrationOpenAt(
  giveaway: Pick<
    GiveawayTimingRecord,
    'registrationStartsAt' | 'registrationEndsAt' | 'registrationManuallyClosed' | 'entriesFrozenAt' | 'status'
  >,
  now: Date | number = Date.now()
): boolean {
  const nowMs = now instanceof Date ? now.getTime() : now;
  if (giveaway.status === 'drawing' || giveaway.status === 'completed') return false;
  if (giveaway.registrationManuallyClosed || giveaway.entriesFrozenAt) return false;
  const startMs = toMs(giveaway.registrationStartsAt);
  const cutoffMs = computeStrictRegistrationCutoffMs(giveaway.registrationEndsAt);
  return nowMs >= startMs && nowMs < cutoffMs;
}

/**
 * Resolves the exact 6-state lifecycle of the giveaway strictly using server time.
 */
export function resolveGiveawayStatus(
  giveaway: GiveawayTimingRecord,
  now: Date | number = Date.now()
): GiveawayStatusMeta {
  const nowMs = now instanceof Date ? now.getTime() : now;
  const startMs = toMs(giveaway.registrationStartsAt);
  const cutoffMs = computeStrictRegistrationCutoffMs(giveaway.registrationEndsAt);
  const drawMs = toMs(giveaway.drawScheduledAt);
  const startIso = new Date(startMs).toISOString();
  const endIso = new Date(cutoffMs).toISOString();
  const drawIso = Number.isFinite(drawMs) ? new Date(drawMs).toISOString() : null;

  if (giveaway.status === 'completed' && giveaway.winnerEntryId != null) {
    return {
      status: 'winner_announced',
      labelAr: 'تم إعلان الفائز',
      descriptionAr: 'انتهى السحب الرسمي وتم اختيار الفائز وتفعيل جائزة ULTRA لمدة 6 أشهر.',
      tone: 'gold',
      countdownMode: 'none',
      countdownTargetIso: null,
    };
  }

  if (giveaway.status === 'drawing') {
    return {
      status: 'drawing',
      labelAr: 'السحب جارٍ',
      descriptionAr: 'السحب المباشر قيد التشغيل الآن — تابع الشاشة المباشرة لإعلان الفائز!',
      tone: 'violet',
      countdownMode: 'none',
      countdownTargetIso: null,
    };
  }

  if (!giveaway.registrationManuallyClosed && !giveaway.entriesFrozenAt && nowMs < startMs) {
    return {
      status: 'not_started',
      labelAr: 'التسجيل لم يبدأ',
      descriptionAr: 'يفتح باب التسجيل الرسمي تلقائياً وفق توقيت بغداد (Asia/Baghdad).',
      tone: 'slate',
      countdownMode: 'to_start',
      countdownTargetIso: startIso,
    };
  }

  if (isRegistrationOpenAt(giveaway, nowMs)) {
    return {
      status: 'open',
      labelAr: 'التسجيل مفتوح',
      descriptionAr: 'باب المشاركة مفتوح الآن لحسابات DABERHA AI المفعّلة.',
      tone: 'emerald',
      countdownMode: 'to_end',
      countdownTargetIso: endIso,
    };
  }

  // Registration is closed — distinguish between "closed" and "awaiting_draw"
  if (giveaway.entriesFrozenAt || (Number.isFinite(drawMs) && nowMs >= drawMs)) {
    return {
      status: 'awaiting_draw',
      labelAr: 'بانتظار السحب',
      descriptionAr: 'تم إغلاق التسجيل وتجهيز قائمة المشاركين الرسمية — بانتظار بدء السحب المباشر.',
      tone: 'amber',
      countdownMode: drawIso && nowMs < drawMs ? 'to_draw' : 'none',
      countdownTargetIso: drawIso && nowMs < drawMs ? drawIso : null,
    };
  }

  return {
    status: 'closed',
    labelAr: 'التسجيل مغلق',
    descriptionAr: 'انتهت فترة التسجيل الرسمية ولا يُسمح بأي مشاركات جديدة قبل السحب.',
    tone: 'amber',
    countdownMode: drawIso && nowMs < drawMs ? 'to_draw' : 'none',
    countdownTargetIso: drawIso && nowMs < drawMs ? drawIso : null,
  };
}

/**
 * Evaluates whether a given user can submit a giveaway entry at server time `now`.
 */
export function evaluateGiveawayEntryEligibility(params: {
  giveaway: GiveawayTimingRecord;
  user: {
    id: number;
    isActive: boolean;
    emailVerified: boolean;
  } | null;
  hasExistingEntry: boolean;
  now?: Date | number;
}): EntryEligibilityResult {
  const nowMs = params.now instanceof Date ? params.now.getTime() : (params.now ?? Date.now());

  if (!params.user) {
    return {
      canEnter: false,
      reason: 'auth_required',
      messageAr: 'يجب تسجيل الدخول أو إنشاء حساب في DABERHA AI للمشاركة في السحب.',
    };
  }

  if (params.hasExistingEntry) {
    return {
      canEnter: false,
      reason: 'already_entered',
      messageAr: 'أنت مشارك بالفعل في هذه المسابقة. يُسمح بمشاركة واحدة فقط لكل حساب.',
    };
  }

  if (!params.user.isActive) {
    return {
      canEnter: false,
      reason: 'account_inactive',
      messageAr: 'حسابك غير نشط حالياً ولا يمكنه المشاركة في السحب.',
    };
  }

  if (!params.user.emailVerified) {
    return {
      canEnter: false,
      reason: 'email_unverified',
      messageAr: 'يجب تأكيد بريدك الإلكتروني أولاً عبر رمز التحقق (OTP) قبل الاشتراك في السحب.',
    };
  }

  if (params.giveaway.status === 'drawing' || params.giveaway.status === 'completed') {
    return {
      canEnter: false,
      reason: 'draw_started_or_completed',
      messageAr: 'لا يمكن التسجيل بعد بدء السحب أو إعلان الفائز.',
    };
  }

  const startMs = toMs(params.giveaway.registrationStartsAt);
  const cutoffMs = computeStrictRegistrationCutoffMs(params.giveaway.registrationEndsAt);

  if (params.giveaway.registrationManuallyClosed || params.giveaway.entriesFrozenAt) {
    return {
      canEnter: false,
      reason: 'registration_closed',
      messageAr: 'تم إغلاق التسجيل في المسابقة ولا يمكن قبول مشاركات جديدة.',
    };
  }

  if (nowMs < startMs) {
    return {
      canEnter: false,
      reason: 'not_started',
      messageAr: 'لم يبدأ وقت التسجيل بعد. يفتح التسجيل يوم الجمعة 11 ديسمبر 2026 الساعة 12:00 ظهراً بتوقيت بغداد.',
    };
  }

  if (nowMs >= cutoffMs) {
    return {
      canEnter: false,
      reason: 'registration_closed',
      messageAr: 'انتهى وقت التسجيل في المسابقة (آخر موعد كان الخميس 17 ديسمبر 2026 الساعة 11:59 مساءً بتوقيت بغداد).',
    };
  }

  return {
    canEnter: true,
    reason: 'eligible',
    messageAr: 'حسابك مؤهل للمشاركة في السحب الرسمي الآن.',
  };
}

/**
 * Sanitizes a participant display name for PUBLIC views (/giveaway, /giveaway/live, announcements).
 * Guarantees that full email addresses are NEVER exposed even if a user set their displayName to an email.
 */
export function sanitizePublicDisplayName(rawName: string | null | undefined): string {
  const cleaned = (rawName ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'مشارك DABERHA';

  // If the name looks like or contains an email address, mask it strictly
  if (cleaned.includes('@')) {
    const [localPart] = cleaned.split('@');
    const visible = (localPart || '').replace(/[^a-zA-Z0-9\u0600-\u06FF._-]/g, '').slice(0, 4);
    return visible ? `${visible}***` : 'مشارك DABERHA';
  }

  return cleaned.slice(0, 42);
}

/**
 * Strips all private user and ticket fields (email, emailSnapshot, userId, entryCode, internal id)
 * before sending participant names to public roulette clients.
 */
export function sanitizePublicParticipant(row: {
  displayNameSnapshot: string;
  frozenRank?: number | null;
  rank?: number;
  id?: number;
  entryCode?: string;
  createdAt?: Date | string;
}): PublicGiveawayParticipant {
  return {
    displayName: sanitizePublicDisplayName(row.displayNameSnapshot),
    frozenRank: row.frozenRank ?? null,
    ...(typeof row.rank === 'number' && Number.isFinite(row.rank) ? { rank: row.rank } : {}),
  };
}

/**
 * Formats a unique human-readable entry code such as DBG26-0001-A9F2.
 */
export function formatGiveawayEntryCode(sequenceNumber: number, randomHex4: string): string {
  const seq = String(Math.max(1, Math.floor(sequenceNumber))).padStart(4, '0');
  const suffix = randomHex4
    .replace(/[^a-fA-F0-9]/g, '')
    .toUpperCase()
    .slice(0, 4)
    .padEnd(4, 'X');
  return `DBG26-${seq}-${suffix}`;
}

/**
 * Deterministic canonical payload hashed with SHA-256 when freezing participants.
 */
export function buildFrozenSnapshotCanonicalString(
  giveawayId: number,
  entries: Array<{
    id: number;
    entryCode: string;
    userId?: number | null;
    participantKey?: string | null;
    frozenRank: number;
  }>
): string {
  const ordered = [...entries].sort((a, b) => a.frozenRank - b.frozenRank || a.id - b.id);
  const rows = ordered.map((e) => {
    const actorRef = e.participantKey || (e.userId != null ? `u:${e.userId}` : `e:${e.id}`);
    return `${e.frozenRank}:${e.id}:${e.entryCode}:${actorRef}`;
  });
  return `giveaway=${giveawayId}|count=${ordered.length}|entries=${rows.join(',')}`;
}

/**
 * Computes exact clockwise target wheel angle (in degrees) so segment `winnerIndex`
 * lands dead-center under the top 12-o'clock pointer.
 *
 * Wheel slice i spans [i * sliceAngle, (i + 1) * sliceAngle] clockwise from top (0 deg).
 * Rotating the wheel clockwise by theta moves slice i center to (center + theta) mod 360.
 * To land center at 0 deg (12 o'clock): theta = fullSpins * 360 + (360 - center).
 */
export function computeWheelTargetRotationDeg(
  winnerIndex: number,
  totalSegments: number,
  fullSpins = 7
): number {
  const count = Math.max(1, Math.floor(totalSegments));
  const safeIndex = ((Math.floor(winnerIndex) % count) + count) % count;
  const sliceAngle = 360 / count;
  const sliceCenter = safeIndex * sliceAngle + sliceAngle / 2;
  const alignDeg = (360 - sliceCenter + 360) % 360;
  return Math.max(1, Math.floor(fullSpins)) * 360 + alignDeg;
}

/**
 * Resolves the exact 0-based segment index sitting under the 12-o'clock pointer
 * for any clockwise canvas rotation in degrees.
 */
export function resolveWheelSliceIndexAtRotation(
  rotationDeg: number,
  totalSegments: number
): number {
  const count = Math.max(1, Math.floor(totalSegments));
  const pointerAngleOnDisk = (((-rotationDeg) % 360) + 360) % 360;
  const sliceAngle = 360 / count;
  return Math.floor(pointerAngleOnDisk / sliceAngle) % count;
}

export const MAX_VISIBLE_WHEEL_WEDGES = 36;

/**
 * Computes exact integer target step for a virtualized rotating wheel so that:
 * 1) It travels forward (#1 -> #2 -> #3 ... -> #N, never backwards)
 * 2) It completes at least `minFullRevolutions` full turns of the visible wheel
 * 3) `targetStep % totalParticipants === safeWinnerIndex` (dead-center under 12 o'clock pointer)
 */
export function computeVirtualizedWheelTargetStep(
  winnerIndex: number,
  totalParticipants: number,
  visibleWedges = MAX_VISIBLE_WHEEL_WEDGES,
  minFullRevolutions = 8
): number {
  const count = Math.max(1, Math.floor(totalParticipants));
  const safeWinner = ((Math.floor(winnerIndex) % count) + count) % count;
  const wedges = Math.max(1, Math.min(count, Math.floor(visibleWedges)));
  const minSteps = Math.max(wedges * Math.max(1, Math.floor(minFullRevolutions)), 180);
  const delta = (((safeWinner - (minSteps % count)) % count) + count) % count;
  return minSteps + delta;
}

/**
 * Resolves the 0-based active participant index centered under the 12 o'clock pointer
 * for any continuous forward step position `stepFloat`.
 */
export function resolveVirtualizedWheelIndex(
  stepFloat: number,
  totalParticipants: number
): number {
  const count = Math.max(1, Math.floor(totalParticipants));
  const centerStep = Math.floor(stepFloat + 0.5);
  return ((centerStep % count) + count) % count;
}

/**
 * Breaks a target ISO timestamp minus current server-synced ms into d/h/m/s parts.
 */
export function computeCountdownParts(targetIso: string | null, nowMs: number): CountdownParts {
  if (!targetIso) {
    return { totalMs: 0, days: 0, hours: 0, minutes: 0, seconds: 0, isExpired: true };
  }
  const targetMs = new Date(targetIso).getTime();
  if (!Number.isFinite(targetMs)) {
    return { totalMs: 0, days: 0, hours: 0, minutes: 0, seconds: 0, isExpired: true };
  }
  const diff = Math.max(0, targetMs - nowMs);
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return {
    totalMs: diff,
    days,
    hours,
    minutes,
    seconds,
    isExpired: diff <= 0,
  };
}

/**
 * Formats a Date or ISO timestamp in Asia/Baghdad Arabic format.
 */
export function formatBaghdadDateTimeAr(value: Date | string | null | undefined): string {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('ar-IQ', {
      timeZone: OFFICIAL_GIVEAWAY_TIMEZONE,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

/**
 * Calculates the 6-month (180-day) ULTRA prize subscription window.
 * If the winner already has an active ULTRA subscription expiring in the future,
 * stacks 180 full days on top of their current expiry; otherwise starts immediately.
 */
export function computeGiveawayPrizeWindow(params: {
  now: Date;
  existingActiveUltraExpiresAt?: Date | null;
  durationDays?: number;
}): { startsAt: Date; expiresAt: Date; extendedExisting: boolean } {
  const days = Math.max(1, Math.floor(params.durationDays ?? OFFICIAL_GIVEAWAY_PRIZE_DAYS));
  const msToAdd = days * 24 * 60 * 60 * 1000;
  const existing = params.existingActiveUltraExpiresAt;
  if (existing && existing.getTime() > params.now.getTime()) {
    return {
      startsAt: params.now,
      expiresAt: new Date(existing.getTime() + msToAdd),
      extendedExisting: true,
    };
  }
  return {
    startsAt: params.now,
    expiresAt: new Date(params.now.getTime() + msToAdd),
    extendedExisting: false,
  };
}
