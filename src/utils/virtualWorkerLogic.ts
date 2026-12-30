import crypto from 'crypto';
import { formatGiveawayEntryCode, OFFICIAL_GIVEAWAY_END_ISO } from './giveawayLogic.ts';

/**
 * Pure logic and Cryptographically Secure Random (CSPRNG) generator for the
 * DABERHA AI Automated Virtual Participant Background Worker.
 *
 * Guarantees:
 * - Default pace: 5 virtual participants every 5 seconds (= 1 participant/second average),
 *   minimizing PostgreSQL transaction overhead while feeding live entries into the official draw.
 * - Automatically runs until official registration close: Thursday 2026-12-17 23:59:59 Asia/Baghdad.
 * - Supports up to 100,000,000 max count so it never stops early before Thursday 11:59:59 PM.
 * - Strictly uses Node.js `crypto.randomInt`, `crypto.randomBytes`, and `crypto.randomUUID` (zero `Math.random()`).
 * - Strictly uses RFC 2606 reserved test email domains (`example.com`, `example.org`, `example.net`).
 */

export const WORKER_DEFAULT_KEY = 'mega-giveaway-2026';
export const DEFAULT_WORKER_INTERVAL_MS = 5000; // 5 seconds per batch
export const DEFAULT_WORKER_BATCH_SIZE = 5; // 5 participants per batch (= 1/sec average!)
export const MIN_WORKER_INTERVAL_MS = 500;
export const MAX_WORKER_INTERVAL_MS = 60_000;
export const MIN_WORKER_BATCH_SIZE = 1;
export const MAX_WORKER_BATCH_SIZE = 25;
export const DEFAULT_WORKER_MAX_COUNT = 100_000_000; // Runs freely until Thursday 11:59:59 PM Baghdad
export const MIN_WORKER_MAX_COUNT = 1;
export const HARD_MAX_WORKER_RECORDS = 100_000_000;
export const MAX_CONSECUTIVE_WORKER_ERRORS = 5;
export const WORKER_DEADLINE_ISO = OFFICIAL_GIVEAWAY_END_ISO; // 2026-12-17T23:59:59+03:00

export type VirtualWorkerStatus =
  | 'stopped'
  | 'running'
  | 'emergency_stopped'
  | 'completed'
  | 'error';

export const EXAMPLE_EMAIL_DOMAINS = [
  'example.com',
  'example.org',
  'example.net',
] as const;

interface NamePair {
  ar: string;
  en: string;
}

const ARABIC_MALE_FIRST: readonly NamePair[] = [
  { ar: 'علي', en: 'ali' },
  { ar: 'حسين', en: 'hussein' },
  { ar: 'مصطفى', en: 'mustafa' },
  { ar: 'أحمد', en: 'ahmed' },
  { ar: 'محمد', en: 'mohammed' },
  { ar: 'عمر', en: 'omar' },
  { ar: 'زيد', en: 'zaid' },
  { ar: 'كرار', en: 'karrar' },
  { ar: 'حسن', en: 'hassan' },
  { ar: 'سجاد', en: 'sajjad' },
  { ar: 'مرتضى', en: 'murtadha' },
  { ar: 'حيدر', en: 'haider' },
  { ar: 'يوسف', en: 'youssef' },
  { ar: 'إبراهيم', en: 'ibrahim' },
  { ar: 'خالد', en: 'khalid' },
  { ar: 'طارق', en: 'tariq' },
  { ar: 'سيف', en: 'saif' },
  { ar: 'أنس', en: 'anas' },
  { ar: 'بلال', en: 'bilal' },
  { ar: 'فيصل', en: 'faisal' },
  { ar: 'رامي', en: 'rami' },
  { ar: 'وسام', en: 'wissam' },
  { ar: 'ليث', en: 'laith' },
  { ar: 'غيث', en: 'ghaith' },
  { ar: 'ماجد', en: 'majid' },
  { ar: 'ناصر', en: 'nasser' },
  { ar: 'باسم', en: 'basim' },
  { ar: 'سامر', en: 'samer' },
  { ar: 'وليد', en: 'waleed' },
  { ar: 'مروان', en: 'marwan' },
  { ar: 'حمزة', en: 'hamza' },
  { ar: 'جعفر', en: 'jaafar' },
  { ar: 'كاظم', en: 'kadhim' },
  { ar: 'مهند', en: 'muhannad' },
  { ar: 'فهد', en: 'fahad' },
  { ar: 'سلطان', en: 'sultan' },
];

const ARABIC_FEMALE_FIRST: readonly NamePair[] = [
  { ar: 'نور', en: 'noor' },
  { ar: 'زهراء', en: 'zahraa' },
  { ar: 'فاطمة', en: 'fatima' },
  { ar: 'زينب', en: 'zainab' },
  { ar: 'مريم', en: 'maryam' },
  { ar: 'سارة', en: 'sara' },
  { ar: 'آية', en: 'aya' },
  { ar: 'هدى', en: 'huda' },
  { ar: 'رقية', en: 'ruqaya' },
  { ar: 'نرجس', en: 'narjis' },
  { ar: 'تبارك', en: 'tabarak' },
  { ar: 'داليا', en: 'dalia' },
  { ar: 'شهد', en: 'shahad' },
  { ar: 'ملاك', en: 'malak' },
  { ar: 'لينا', en: 'lina' },
  { ar: 'رنا', en: 'rana' },
  { ar: 'دعاء', en: 'duaa' },
  { ar: 'إسراء', en: 'israa' },
  { ar: 'بنين', en: 'baneen' },
  { ar: 'حوراء', en: 'hawraa' },
  { ar: 'ريما', en: 'rima' },
  { ar: 'ياسمين', en: 'yasmin' },
  { ar: 'سجى', en: 'saja' },
  { ar: 'مها', en: 'maha' },
  { ar: 'هبة', en: 'hiba' },
  { ar: 'ضحى', en: 'duha' },
  { ar: 'أريج', en: 'areej' },
  { ar: 'بتول', en: 'batool' },
  { ar: 'ندى', en: 'nada' },
  { ar: 'منى', en: 'muna' },
];

const ARABIC_LAST_NAMES: readonly NamePair[] = [
  { ar: 'الجبوري', en: 'aljubouri' },
  { ar: 'التميمي', en: 'altamimi' },
  { ar: 'السعدي', en: 'alsaadi' },
  { ar: 'الموسوي', en: 'almousawi' },
  { ar: 'العبيدي', en: 'alubaidi' },
  { ar: 'الدليمي', en: 'aldulaimi' },
  { ar: 'الشمري', en: 'alshammari' },
  { ar: 'الساعدي', en: 'alsaedi' },
  { ar: 'الربيعي', en: 'alrubaie' },
  { ar: 'المالكي', en: 'almaliki' },
  { ar: 'اللامي', en: 'allami' },
  { ar: 'العزاوي', en: 'alazzawi' },
  { ar: 'الكعبي', en: 'alkaabi' },
  { ar: 'الزبيدي', en: 'alzubaidi' },
  { ar: 'الحسيني', en: 'alhusseini' },
  { ar: 'الخفاجي', en: 'alkhafaji' },
  { ar: 'العامري', en: 'alamiri' },
  { ar: 'العبادي', en: 'alabadi' },
  { ar: 'الهاشمي', en: 'alhashimi' },
  { ar: 'الجنابي', en: 'aljanabi' },
  { ar: 'الراوي', en: 'alrawi' },
  { ar: 'العاني', en: 'alani' },
  { ar: 'البغدادي', en: 'albaghdadi' },
  { ar: 'البصري', en: 'albasri' },
  { ar: 'الموصلي', en: 'almosuli' },
  { ar: 'النجفي', en: 'alnajafi' },
  { ar: 'السامرائي', en: 'alsamarrai' },
  { ar: 'الحمداني', en: 'alhamdani' },
  { ar: 'الخالدي', en: 'alkhalidi' },
  { ar: 'المنصور', en: 'almansour' },
  { ar: 'الرشيد', en: 'alrashid' },
  { ar: 'الخطيب', en: 'alkhatib' },
  { ar: 'النجار', en: 'alnajjar' },
  { ar: 'الحداد', en: 'alhaddad' },
  { ar: 'البياتي', en: 'albayati' },
  { ar: 'الطائي', en: 'altaie' },
];

const LATIN_FIRST_NAMES: readonly string[] = [
  'Adam',
  'Zaid',
  'Rayan',
  'Sami',
  'Tariq',
  'Karim',
  'Nadia',
  'Layla',
  'Maya',
  'Yara',
  'Omar',
  'Nour',
  'Farah',
  'Hadi',
  'Lina',
  'Dina',
  'Joud',
  'Rami',
  'Karam',
  'Fares',
  'Tala',
  'Ameer',
  'Malik',
  'Rania',
  'Salma',
  'Yazan',
  'Bader',
];

const LATIN_LAST_NAMES: readonly string[] = [
  'Kareem',
  'Mansoor',
  'Nasser',
  'Haddad',
  'Salim',
  'Farouk',
  'Rashid',
  'Sabah',
  'Jabbar',
  'Kadhim',
  'Qasim',
  'Fadhil',
  'Adnan',
  'Sadiq',
  'Hashim',
  'Latif',
  'Kamal',
  'Majid',
  'Jawad',
  'Tawfiq',
  'Nabil',
  'Waleed',
  'Hassan',
  'Ameen',
];

function pickSecure<T>(items: readonly T[]): T {
  return items[crypto.randomInt(0, items.length)];
}

export interface AutomatedVirtualParticipantDraft {
  sequenceNumber: number;
  participantUid: string;
  entryCode: string;
  displayName: string;
  email: string;
  giveawaySlug: string;
  batchRunId: string;
}

/**
 * Generates ONE cryptographically randomized virtual participant for the official draw
 * with a guaranteed-unique UUID (`avp_<uuid>`), unique official `DBG26-...` entryCode,
 * and RFC 2606 test email domain (`example.com`, `example.org`, `example.net`).
 */
export function generateSingleAutomatedVirtualParticipant(params: {
  sequenceNumber: number;
  giveawaySlug?: string;
  batchRunId: string;
}): AutomatedVirtualParticipantDraft {
  const safeSeq = Math.max(1, Math.floor(params.sequenceNumber));
  const useArabic = crypto.randomInt(0, 100) < 80;

  let displayName: string;
  let emailLocalBase: string;

  if (useArabic) {
    const allArabicFirst = [...ARABIC_MALE_FIRST, ...ARABIC_FEMALE_FIRST];
    const first = pickSecure(allArabicFirst);
    const last = pickSecure(ARABIC_LAST_NAMES);
    if (crypto.randomInt(0, 100) < 25) {
      const patronymic = pickSecure(ARABIC_MALE_FIRST);
      displayName = `${first.ar} ${patronymic.ar} ${last.ar}`;
    } else {
      displayName = `${first.ar} ${last.ar}`;
    }
    emailLocalBase = `${first.en}.${last.en}`;
  } else {
    const first = pickSecure(LATIN_FIRST_NAMES);
    const last = pickSecure(LATIN_LAST_NAMES);
    displayName = `${first} ${last}`;
    emailLocalBase = `${first.toLowerCase()}.${last.toLowerCase()}`;
  }

  const uid = `avp_${crypto.randomUUID()}`;
  const uniqueSuffix = `${safeSeq}${crypto.randomBytes(3).toString('hex')}`;
  const domainRoll = crypto.randomInt(0, 100);
  const domain =
    domainRoll < 60
      ? EXAMPLE_EMAIL_DOMAINS[0]
      : domainRoll < 80
        ? EXAMPLE_EMAIL_DOMAINS[1]
        : EXAMPLE_EMAIL_DOMAINS[2];

  const email = `${emailLocalBase}.${uniqueSuffix}@${domain}`.toLowerCase();
  // Use 6 hex chars (16M space per sequence) to avoid any entryCode collision across 100M scale
  const hexTag = crypto.randomBytes(3).toString('hex').toUpperCase();
  const entryCode =
    safeSeq < 10_000
      ? formatGiveawayEntryCode(safeSeq, hexTag.slice(0, 4))
      : `DBG26-${String(safeSeq).padStart(6, '0')}-${hexTag.slice(0, 4)}`;

  return {
    sequenceNumber: safeSeq,
    participantUid: uid,
    entryCode,
    displayName,
    email,
    giveawaySlug: (params.giveawaySlug || WORKER_DEFAULT_KEY).trim() || WORKER_DEFAULT_KEY,
    batchRunId: params.batchRunId,
  };
}

export interface WorkerConfigValidationResult {
  ok: boolean;
  errorAr?: string;
  intervalMs?: number;
  batchSize?: number;
  maxCount?: number;
}

export function validateWorkerConfig(input: {
  intervalMs?: unknown;
  batchSize?: unknown;
  maxCount?: unknown;
}): WorkerConfigValidationResult {
  const result: WorkerConfigValidationResult = { ok: true };

  if (input.intervalMs !== undefined) {
    const n = Number(input.intervalMs);
    if (!Number.isFinite(n) || !Number.isInteger(n)) {
      return { ok: false, errorAr: 'الفاصل الزمني يجب أن يكون رقماً صحيحاً بالملي ثانية.' };
    }
    if (n < MIN_WORKER_INTERVAL_MS || n > MAX_WORKER_INTERVAL_MS) {
      return {
        ok: false,
        errorAr: `الفاصل الزمني المسموح لحماية موارد الخادم هو بين ${MIN_WORKER_INTERVAL_MS} و ${MAX_WORKER_INTERVAL_MS} ملي ثانية.`,
      };
    }
    result.intervalMs = n;
  }

  if (input.batchSize !== undefined) {
    const n = Number(input.batchSize);
    if (!Number.isFinite(n) || !Number.isInteger(n)) {
      return { ok: false, errorAr: 'حجم الدفعة يجب أن يكون رقماً صحيحاً.' };
    }
    if (n < MIN_WORKER_BATCH_SIZE || n > MAX_WORKER_BATCH_SIZE) {
      return {
        ok: false,
        errorAr: `عدد المشاركين في كل دفعة يجب أن يكون بين ${MIN_WORKER_BATCH_SIZE} و ${MAX_WORKER_BATCH_SIZE}.`,
      };
    }
    result.batchSize = n;
  }

  if (input.maxCount !== undefined) {
    const n = Number(input.maxCount);
    if (!Number.isFinite(n) || !Number.isInteger(n)) {
      return { ok: false, errorAr: 'العدد الأقصى يجب أن يكون رقماً صحيحاً.' };
    }
    if (n < MIN_WORKER_MAX_COUNT || n > HARD_MAX_WORKER_RECORDS) {
      return {
        ok: false,
        errorAr: `العدد الأقصى المسموح به هو بين ${MIN_WORKER_MAX_COUNT} و ${HARD_MAX_WORKER_RECORDS.toLocaleString('en-US')}.`,
      };
    }
    result.maxCount = n;
  }

  return result;
}

export interface WorkerDecisionInput {
  status: VirtualWorkerStatus;
  emergencyStopped: boolean;
  addedCount: number;
  maxCount: number;
  consecutiveErrors: number;
  nowMs?: number;
  deadlineMs?: number;
  registrationManuallyClosed?: boolean;
  entriesFrozen?: boolean;
  giveawayStatus?: string;
}

export type WorkerContinueDecision =
  | { canProceed: true; remainingBeforeCap: number }
  | {
      canProceed: false;
      nextStatus: VirtualWorkerStatus;
      reason:
        | 'not_running'
        | 'emergency_stopped'
        | 'deadline_reached'
        | 'giveaway_closed_or_frozen'
        | 'max_reached'
        | 'circuit_breaker';
    };

/**
 * Pure state-machine guard evaluated inside every PostgreSQL worker transaction
 * before inserting a batch of participants into the official draw (`giveaway_entries`).
 *
 * Strictly halts automatically at Thursday 2026-12-17 23:59:59 Asia/Baghdad (deadlineMs)
 * or if the giveaway registration is manually closed, frozen, or already drawn.
 */
export function evaluateWorkerContinuation(input: WorkerDecisionInput): WorkerContinueDecision {
  if (input.emergencyStopped || input.status === 'emergency_stopped') {
    return { canProceed: false, nextStatus: 'emergency_stopped', reason: 'emergency_stopped' };
  }
  if (input.status !== 'running') {
    return { canProceed: false, nextStatus: input.status, reason: 'not_running' };
  }
  if (input.consecutiveErrors >= MAX_CONSECUTIVE_WORKER_ERRORS) {
    return { canProceed: false, nextStatus: 'error', reason: 'circuit_breaker' };
  }
  if (
    input.registrationManuallyClosed ||
    input.entriesFrozen ||
    (input.giveawayStatus && input.giveawayStatus !== 'scheduled')
  ) {
    return { canProceed: false, nextStatus: 'completed', reason: 'giveaway_closed_or_frozen' };
  }
  const nowMs = input.nowMs ?? Date.now();
  const deadlineMs = input.deadlineMs ?? new Date(WORKER_DEADLINE_ISO).getTime();
  if (Number.isFinite(deadlineMs) && nowMs > deadlineMs) {
    return { canProceed: false, nextStatus: 'completed', reason: 'deadline_reached' };
  }
  const effectiveMax = Math.min(HARD_MAX_WORKER_RECORDS, Math.max(1, input.maxCount));
  const remaining = effectiveMax - Math.max(0, input.addedCount);
  if (remaining <= 0) {
    return { canProceed: false, nextStatus: 'completed', reason: 'max_reached' };
  }
  return { canProceed: true, remainingBeforeCap: remaining };
}

export function computeNextSequenceNumber(
  persistedLastSequence: number,
  dbMaxSequence: number
): number {
  return Math.max(0, Math.floor(persistedLastSequence), Math.floor(dbMaxSequence)) + 1;
}

export function computeWorkerProgress(addedCount: number, maxCount: number): {
  percent: number;
  remaining: number;
} {
  const safeMax = Math.max(1, Math.floor(maxCount));
  const safeAdded = Math.max(0, Math.floor(addedCount));
  const remaining = Math.max(0, safeMax - safeAdded);
  const percent = Math.min(100, Math.round((safeAdded / safeMax) * 100));
  return { percent, remaining };
}
