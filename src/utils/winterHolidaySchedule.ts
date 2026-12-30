/**
 * DABERHA AI — Christmas & New Year 2026–2027 Seasonal Schedule Logic
 *
 * Strictly time-boxed in Asia/Baghdad (UTC+03:00, no DST):
 *   Start: 2026-12-29 00:00:00.000 Asia/Baghdad (2026-12-28T21:00:00.000Z)
 *   End:   2027-01-04 23:59:59.999 Asia/Baghdad (2027-01-04T20:59:59.999Z)
 *
 * After 2027-01-04 23:59:59 Asia/Baghdad, the seasonal experience automatically
 * deactivates and restores the exact original DABERHA AI design.
 */

export const WINTER_HOLIDAY_TIMEZONE = 'Asia/Baghdad';
export const WINTER_HOLIDAY_UTC_OFFSET_HOURS = 3;
export const WINTER_HOLIDAY_START_ISO = '2026-12-29T00:00:00+03:00';
export const WINTER_HOLIDAY_END_ISO = '2027-01-04T23:59:59.999+03:00';

export const WINTER_HOLIDAY_START_MS = Date.parse(WINTER_HOLIDAY_START_ISO);
export const WINTER_HOLIDAY_END_MS = Date.parse(WINTER_HOLIDAY_END_ISO);

export const WINTER_AUDIO_STORAGE_KEY = 'daberha_winter_holiday_audio_v1';

export type WinterHolidayPhase = 'before' | 'active' | 'ended';
export type SeasonalPreviewOverride = 'on' | 'off' | null;

export interface BaghdadDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export interface WinterHolidayStatus {
  active: boolean;
  phase: WinterHolidayPhase;
  startMs: number;
  endMs: number;
  msUntilStart: number;
  msUntilEnd: number;
  timezone: string;
  startsAtBaghdad: string;
  endsAtBaghdad: string;
  baghdadNowFormatted: string;
}

export interface WinterAudioPrefs {
  volume: number;
  muted: boolean;
  effectsEnabled: boolean;
}

export const DEFAULT_WINTER_AUDIO_PREFS: WinterAudioPrefs = {
  volume: 0.36,
  muted: false,
  effectsEnabled: true,
};

function pad2(n: number): string {
  return String(Math.floor(Math.abs(n))).padStart(2, '0');
}

/**
 * Returns deterministic wall-clock date parts in Asia/Baghdad (UTC+03:00).
 * Uses Intl.DateTimeFormat when available, falling back to fixed UTC+3 arithmetic
 * (Iraq abolished DST in 2008 and remains permanently UTC+03:00).
 */
export function getBaghdadDateParts(date: Date): BaghdadDateParts {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: WINTER_HOLIDAY_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const parts = formatter.formatToParts(date);
    const getNum = (type: string): number => {
      const found = parts.find((p) => p.type === type)?.value;
      return found ? Number.parseInt(found, 10) : 0;
    };
    const year = getNum('year');
    const month = getNum('month');
    const day = getNum('day');
    const hour = getNum('hour') % 24;
    const minute = getNum('minute');
    const second = getNum('second');
    if (year > 0 && month > 0 && day > 0) {
      return { year, month, day, hour, minute, second };
    }
  } catch {
    // Fallback below
  }

  const shifted = new Date(date.getTime() + WINTER_HOLIDAY_UTC_OFFSET_HOURS * 3_600_000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
}

export function formatBaghdadDateTime(date: Date): string {
  const p = getBaghdadDateParts(date);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)} Asia/Baghdad`;
}

export function parseSeasonalPreviewOverride(search: string): SeasonalPreviewOverride {
  if (!search) return null;
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    const val = params.get('seasonal_preview')?.trim().toLowerCase();
    if (val === 'off' || val === '0' || val === 'false') return 'off';
    if (val === 'on' || val === '1' || val === 'true') return 'on';
    return null;
  } catch {
    return null;
  }
}

export function isWinterHolidayActive(
  now: Date | number = Date.now(),
  previewOverride: SeasonalPreviewOverride = null
): boolean {
  if (previewOverride === 'off') return false;
  if (previewOverride === 'on') return true;
  const nowMs = typeof now === 'number' ? now : now.getTime();
  if (!Number.isFinite(nowMs)) return false;
  return nowMs >= WINTER_HOLIDAY_START_MS && nowMs <= WINTER_HOLIDAY_END_MS;
}

export function getWinterHolidayStatus(
  now: Date | number = Date.now(),
  previewOverride: SeasonalPreviewOverride = null
): WinterHolidayStatus {
  const nowMs = typeof now === 'number' ? now : now.getTime();
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const dateObj = new Date(safeNow);

  let phase: WinterHolidayPhase;
  if (previewOverride === 'on') {
    phase = 'active';
  } else if (previewOverride === 'off') {
    phase = 'ended';
  } else if (safeNow < WINTER_HOLIDAY_START_MS) {
    phase = 'before';
  } else if (safeNow <= WINTER_HOLIDAY_END_MS) {
    phase = 'active';
  } else {
    phase = 'ended';
  }

  return {
    active: phase === 'active',
    phase,
    startMs: WINTER_HOLIDAY_START_MS,
    endMs: WINTER_HOLIDAY_END_MS,
    msUntilStart: Math.max(0, WINTER_HOLIDAY_START_MS - safeNow),
    msUntilEnd: Math.max(0, WINTER_HOLIDAY_END_MS - safeNow),
    timezone: WINTER_HOLIDAY_TIMEZONE,
    startsAtBaghdad: '2026-12-29 00:00:00 Asia/Baghdad',
    endsAtBaghdad: '2027-01-04 23:59:59 Asia/Baghdad',
    baghdadNowFormatted: formatBaghdadDateTime(dateObj),
  };
}

/**
 * Adaptive snowflake density budget ensuring lightweight GPU performance across
 * desktop, tablet, mobile, Android TV / lite-graphics devices, and reduced-motion.
 */
export function getSnowflakeBudget(params: {
  viewportWidth: number;
  reducedMotion: boolean;
  liteGraphics: boolean;
}): number {
  if (params.reducedMotion || params.liteGraphics) return 0;
  if (params.viewportWidth < 640) return 14;
  if (params.viewportWidth < 1024) return 20;
  return 26;
}

export function sanitizeWinterAudioPrefs(raw: unknown): WinterAudioPrefs {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_WINTER_AUDIO_PREFS };
  }
  const obj = raw as Record<string, unknown>;
  const rawVolume = typeof obj.volume === 'number' && Number.isFinite(obj.volume)
    ? obj.volume
    : DEFAULT_WINTER_AUDIO_PREFS.volume;
  const clampedVolume = Math.min(1, Math.max(0, Math.round(rawVolume * 100) / 100));
  return {
    volume: clampedVolume,
    muted: typeof obj.muted === 'boolean' ? obj.muted : DEFAULT_WINTER_AUDIO_PREFS.muted,
    effectsEnabled:
      typeof obj.effectsEnabled === 'boolean'
        ? obj.effectsEnabled
        : DEFAULT_WINTER_AUDIO_PREFS.effectsEnabled,
  };
}
