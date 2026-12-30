/**
 * Pure server-authoritative business logic for DABERHA DAILY STREAK REWARDS.
 * Zero DB or browser dependencies — thoroughly unit-tested with node:test.
 */

export type DailyStreakRequestStatus =
  | 'pending_admin_review'
  | 'approved'
  | 'rejected'
  | 'gift_code_issued'
  | 'redeemed';

export type DailyStreakUserDisplayStatus =
  | 'disabled'
  | 'in_progress'
  | 'eligible'
  | DailyStreakRequestStatus;

export interface DailyStreakConfigView {
  isEnabled: boolean;
  requiredDays: number;
  rewardAmount: string;
  rewardCurrency: string;
  giftCodeExpiryDays: number;
  serverTimezone: string;
  tiktokHandle: string;
  tiktokProfileUrl: string;
}

export const DEFAULT_DAILY_STREAK_CONFIG: DailyStreakConfigView = {
  isEnabled: true,
  requiredDays: 7,
  rewardAmount: '5.00',
  rewardCurrency: 'USD',
  giftCodeExpiryDays: 30,
  serverTimezone: 'Asia/Baghdad',
  tiktokHandle: '@Daberha.AI',
  tiktokProfileUrl: 'https://www.tiktok.com/@Daberha.AI',
};

export const SUPPORTED_SERVER_TIMEZONES = [
  'Asia/Baghdad',
  'UTC',
  'Asia/Riyadh',
  'Asia/Dubai',
  'Asia/Kuwait',
  'Asia/Amman',
  'Africa/Cairo',
  'Europe/London',
  'Europe/Istanbul',
  'America/New_York',
] as const;

/**
 * Validates and normalizes an IANA timezone string using Intl.DateTimeFormat.
 * Falls back safely to Asia/Baghdad if invalid.
 */
export function normalizeServerTimezone(rawTimezone?: string | null): string {
  const candidate = String(rawTimezone || '').trim();
  if (!candidate) return DEFAULT_DAILY_STREAK_CONFIG.serverTimezone;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate }).format(new Date(0));
    return candidate;
  } catch {
    return DEFAULT_DAILY_STREAK_CONFIG.serverTimezone;
  }
}

/**
 * Formats an authoritative server Date into a canonical calendar day key `YYYY-MM-DD`
 * strictly within the configured server timezone.
 */
export function formatServerDayKey(date: Date, rawTimezone?: string | null): string {
  const timeZone = normalizeServerTimezone(rawTimezone);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value || '1970';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  return `${year}-${month}-${day}`;
}

const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseDayKeyToUtcMidnightMs(dayKey: string): number {
  const match = DAY_KEY_RE.exec(String(dayKey || '').trim());
  if (!match) {
    throw new Error(`Invalid day key: ${dayKey}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return Date.UTC(year, month - 1, day);
}

/**
 * Computes exact whole-calendar-day difference `toDay - fromDay` (immune to DST shifts).
 */
export function diffDayKeys(fromDay: string, toDay: string): number {
  const msA = parseDayKeyToUtcMidnightMs(fromDay);
  const msB = parseDayKeyToUtcMidnightMs(toDay);
  return Math.round((msB - msA) / 86_400_000);
}

/**
 * Adds a signed integer number of calendar days to a `YYYY-MM-DD` day key.
 */
export function addDaysToDayKey(dayKey: string, deltaDays: number): string {
  const ms = parseDayKeyToUtcMidnightMs(dayKey) + Math.trunc(deltaDays) * 86_400_000;
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export interface StreakStateSnapshot {
  currentStreak: number;
  longestStreak: number;
  totalLoginDays: number;
  streakCycleId: number;
  cycleStartDay: string | null;
  lastLoginDay: string | null;
}

export interface StreakTransitionResult {
  changed: boolean;
  recordedNewDay: boolean;
  resetOccurred: boolean;
  nextState: StreakStateSnapshot;
}

/**
 * Pure state machine for evaluating a verified server-side daily login on `todayDayKey`.
 *
 * Rules:
 * - Same server day (`diff === 0`): idempotent no-op (prevents double-counting).
 * - Past timestamp (`diff < 0`): ignored safely (prevents clock skew regression).
 * - Consecutive next server day (`diff === 1`): increments currentStreak, preserves streakCycleId.
 * - First login or missed full daily window (`diff > 1`): resets currentStreak to 1 and starts a new streakCycleId.
 */
export function evaluateDailyLoginTransition(
  prev: StreakStateSnapshot | null,
  todayDayKey: string
): StreakTransitionResult {
  if (!prev || !prev.lastLoginDay) {
    return {
      changed: true,
      recordedNewDay: true,
      resetOccurred: false,
      nextState: {
        currentStreak: 1,
        longestStreak: Math.max(1, prev?.longestStreak ?? 0),
        totalLoginDays: (prev?.totalLoginDays ?? 0) + 1,
        streakCycleId: Math.max(1, prev?.streakCycleId ?? 1),
        cycleStartDay: todayDayKey,
        lastLoginDay: todayDayKey,
      },
    };
  }

  const diff = diffDayKeys(prev.lastLoginDay, todayDayKey);

  if (diff <= 0) {
    // Same daily window (or older clock skew) — idempotent no-op
    return {
      changed: false,
      recordedNewDay: false,
      resetOccurred: false,
      nextState: { ...prev },
    };
  }

  if (diff === 1) {
    const nextStreak = prev.currentStreak + 1;
    return {
      changed: true,
      recordedNewDay: true,
      resetOccurred: false,
      nextState: {
        currentStreak: nextStreak,
        longestStreak: Math.max(prev.longestStreak, nextStreak),
        totalLoginDays: prev.totalLoginDays + 1,
        streakCycleId: prev.streakCycleId,
        cycleStartDay: prev.cycleStartDay || prev.lastLoginDay,
        lastLoginDay: todayDayKey,
      },
    };
  }

  // Missed at least one full daily window (diff >= 2): RESET streak and start new cycle
  return {
    changed: true,
    recordedNewDay: true,
    resetOccurred: true,
    nextState: {
      currentStreak: 1,
      longestStreak: Math.max(prev.longestStreak, 1),
      totalLoginDays: prev.totalLoginDays + 1,
      streakCycleId: prev.streakCycleId + 1,
      cycleStartDay: todayDayKey,
      lastLoginDay: todayDayKey,
    },
  };
}

/**
 * Computes the effective current streak for display or admin eligibility checks at `todayDayKey`
 * WITHOUT mutating state. If a user missed a full daily window (`diff > 1`), effective streak is 0.
 */
export function computeEffectiveStreak(
  state: Pick<StreakStateSnapshot, 'currentStreak' | 'lastLoginDay'> | null,
  todayDayKey: string
): {
  effectiveCurrentStreak: number;
  isMissedWindowReset: boolean;
  loggedInToday: boolean;
} {
  if (!state || !state.lastLoginDay || state.currentStreak <= 0) {
    return {
      effectiveCurrentStreak: 0,
      isMissedWindowReset: false,
      loggedInToday: false,
    };
  }

  const diff = diffDayKeys(state.lastLoginDay, todayDayKey);
  if (diff > 1) {
    return {
      effectiveCurrentStreak: 0,
      isMissedWindowReset: true,
      loggedInToday: false,
    };
  }

  return {
    effectiveCurrentStreak: state.currentStreak,
    isMissedWindowReset: false,
    loggedInToday: diff === 0,
  };
}

export interface EligibilityEvaluation {
  displayStatus: DailyStreakUserDisplayStatus;
  canClaim: boolean;
  remainingDays: number;
  progressPercent: number;
}

/**
 * Resolves the authoritative user display status & claim eligibility for the active streak cycle.
 */
export function evaluateStreakRewardEligibility(params: {
  isEnabled: boolean;
  effectiveCurrentStreak: number;
  requiredDays: number;
  currentCycleRequestStatus: DailyStreakRequestStatus | null;
}): EligibilityEvaluation {
  const required = Math.max(1, Math.floor(params.requiredDays || 1));
  const current = Math.max(0, Math.floor(params.effectiveCurrentStreak || 0));
  const remainingDays = Math.max(0, required - current);
  const progressPercent = Math.min(100, Math.round((Math.min(current, required) / required) * 100));

  if (params.currentCycleRequestStatus) {
    return {
      displayStatus: params.currentCycleRequestStatus,
      canClaim: false,
      remainingDays,
      progressPercent,
    };
  }

  if (!params.isEnabled) {
    return {
      displayStatus: 'disabled',
      canClaim: false,
      remainingDays,
      progressPercent,
    };
  }

  if (current >= required) {
    return {
      displayStatus: 'eligible',
      canClaim: true,
      remainingDays: 0,
      progressPercent: 100,
    };
  }

  return {
    displayStatus: 'in_progress',
    canClaim: false,
    remainingDays,
    progressPercent,
  };
}

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Generates a unique, human-readable reward request reference ID: `DSR-YYYYMMDD-XXXXXX`.
 */
export function generateDailyStreakReferenceId(
  dayKey: string,
  randomBytesFn: (size: number) => Uint8Array
): string {
  const compactDate = dayKey.replace(/-/g, '').slice(0, 8);
  const bytes = randomBytesFn(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += REF_ALPHABET[bytes[i] % REF_ALPHABET.length];
  }
  return `DSR-${compactDate}-${suffix}`;
}

export function isValidDailyStreakReferenceId(refId: string): boolean {
  return /^DSR-\d{8}-[A-Z2-9]{6}$/.test(String(refId || '').trim().toUpperCase());
}

/**
 * Validates and clamps admin configuration values strictly.
 */
export function sanitizeDailyStreakConfigPatch(input: {
  isEnabled?: boolean;
  requiredDays?: number;
  rewardAmount?: number | string;
  rewardCurrency?: string;
  giftCodeExpiryDays?: number;
  serverTimezone?: string;
}): {
  ok: true;
  value: {
    isEnabled?: boolean;
    requiredDays?: number;
    rewardAmountNum?: number;
    rewardCurrency?: string;
    giftCodeExpiryDays?: number;
    serverTimezone?: string;
  };
} | { ok: false; error: string } {
  const out: {
    isEnabled?: boolean;
    requiredDays?: number;
    rewardAmountNum?: number;
    rewardCurrency?: string;
    giftCodeExpiryDays?: number;
    serverTimezone?: string;
  } = {};

  if (input.isEnabled !== undefined) {
    out.isEnabled = Boolean(input.isEnabled);
  }

  if (input.requiredDays !== undefined) {
    const days = Math.floor(Number(input.requiredDays));
    if (!Number.isFinite(days) || days < 1 || days > 365) {
      return { ok: false, error: 'Required consecutive login days must be between 1 and 365.' };
    }
    out.requiredDays = days;
  }

  if (input.rewardAmount !== undefined) {
    const amt = Number(input.rewardAmount);
    if (!Number.isFinite(amt) || amt <= 0 || amt > 1_000_000_000) {
      return { ok: false, error: 'Reward amount must be a positive number.' };
    }
    out.rewardAmountNum = amt;
  }

  if (input.rewardCurrency !== undefined) {
    const curr = String(input.rewardCurrency || '').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(curr)) {
      return { ok: false, error: 'Reward currency must be a valid 3-letter ISO currency code.' };
    }
    out.rewardCurrency = curr;
  }

  if (input.giftCodeExpiryDays !== undefined) {
    const expiryDays = Math.floor(Number(input.giftCodeExpiryDays));
    if (!Number.isFinite(expiryDays) || expiryDays < 1 || expiryDays > 3650) {
      return { ok: false, error: 'Gift code expiration must be between 1 and 3650 days.' };
    }
    out.giftCodeExpiryDays = expiryDays;
  }

  if (input.serverTimezone !== undefined) {
    const tz = String(input.serverTimezone || '').trim();
    try {
      new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(0));
      out.serverTimezone = tz;
    } catch {
      return { ok: false, error: 'Invalid server IANA timezone.' };
    }
  }

  return { ok: true, value: out };
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) and escapes CSV fields safely.
 */
export function escapeSafeCsvCell(raw: unknown): string {
  let str = raw === null || raw === undefined ? '' : String(raw);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export interface DailyStreakCsvRow {
  referenceId: string;
  userEmail: string;
  userDisplayName: string;
  streakCycleId: number;
  streakDaysAchieved: number;
  requiredDaysSnapshot: number;
  cycleStartDay: string;
  qualifiedDay: string;
  rewardAmount: string;
  rewardCurrency: string;
  rewardUsdCents: number;
  status: string;
  giftCardCode: string | null;
  giftCardRedeemed: boolean;
  reviewedByAdminEmail: string | null;
  reviewedAt: string | null;
  giftCodeIssuedByAdminEmail: string | null;
  giftCodeIssuedAt: string | null;
  redeemedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
}

export function buildDailyStreakRequestsCsv(rows: DailyStreakCsvRow[]): string {
  const headers = [
    'reference_id',
    'user_email',
    'user_name',
    'streak_cycle_id',
    'streak_days_achieved',
    'required_days',
    'cycle_start_day',
    'qualified_day',
    'reward_amount',
    'reward_currency',
    'reward_usd',
    'status',
    'gift_card_code',
    'gift_card_redeemed',
    'reviewed_by_admin',
    'reviewed_at',
    'gift_code_issued_by',
    'gift_code_issued_at',
    'redeemed_at',
    'rejection_reason',
    'created_at',
  ];

  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.referenceId,
        r.userEmail,
        r.userDisplayName,
        r.streakCycleId,
        r.streakDaysAchieved,
        r.requiredDaysSnapshot,
        r.cycleStartDay,
        r.qualifiedDay,
        r.rewardAmount,
        r.rewardCurrency,
        (r.rewardUsdCents / 100).toFixed(2),
        r.status,
        r.giftCardCode || '',
        r.giftCardRedeemed ? 'YES' : 'NO',
        r.reviewedByAdminEmail || '',
        r.reviewedAt || '',
        r.giftCodeIssuedByAdminEmail || '',
        r.giftCodeIssuedAt || '',
        r.redeemedAt || '',
        r.rejectionReason || '',
        r.createdAt,
      ]
        .map(escapeSafeCsvCell)
        .join(',')
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
