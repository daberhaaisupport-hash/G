/**
 * DABERHA AI — GTA VI SPECIAL EDITION (Limited-Time Global Theme Campaign)
 * Pure deterministic domain logic (zero DB/network/DOM dependencies).
 * Uses authoritative Iraq local time (Asia/Baghdad, UTC+3, no DST) for expiry:
 * Available immediately and remains active until the end of 2026-12-10 (23:59:59.999+03:00).
 */

export type AppThemeId = 'default' | 'light' | 'gta-vi';

export const GTA_THEME_ID: AppThemeId = 'gta-vi';
export const DEFAULT_THEME_ID: AppThemeId = 'default';
export const LIGHT_THEME_ID: AppThemeId = 'light';

export const GTA_CAMPAIGN_ID = 'gta-vi-special-edition-2026';
export const GTA_CAMPAIGN_NAME = 'GTA VI SPECIAL EDITION';
export const GTA_CAMPAIGN_TIMEZONE = 'Asia/Baghdad';
export const GTA_CAMPAIGN_EXPIRY_DATE = '2026-12-10';
// End of December 10, 2026 in Iraq local time (Asia/Baghdad = UTC+03:00)
export const GTA_CAMPAIGN_EXPIRY_ISO = '2026-12-10T23:59:59.999+03:00';
export const GTA_CAMPAIGN_EXPIRY_UTC_MS = Date.parse(GTA_CAMPAIGN_EXPIRY_ISO);

export interface GtaCampaignStatus {
  campaignId: string;
  campaignName: string;
  timezone: string;
  expiresDate: string;
  expiresAtIso: string;
  expiresAtUtcMs: number;
  serverNowMs: number;
  serverNowIso: string;
  active: boolean;
  expired: boolean;
  remainingMs: number;
  remainingDays: number;
  remainingHours: number;
  remainingMinutes: number;
  statusLabelAr: string;
}

export function sanitizeThemePreference(raw: unknown): AppThemeId {
  if (raw === 'gta-vi' || raw === 'light' || raw === 'default') {
    return raw;
  }
  return 'default';
}

/**
 * Evaluates whether the GTA VI Special Edition campaign is currently active
 * using an authoritative reference timestamp (server UTC epoch ms).
 */
export function getGtaCampaignStatus(referenceNowMs: number): GtaCampaignStatus {
  const safeNowMs = Number.isFinite(referenceNowMs) ? Math.floor(referenceNowMs) : Date.now();
  const remainingMs = Math.max(0, GTA_CAMPAIGN_EXPIRY_UTC_MS - safeNowMs);
  const expired = safeNowMs > GTA_CAMPAIGN_EXPIRY_UTC_MS;
  const active = !expired;

  const totalMinutes = Math.floor(remainingMs / 60_000);
  const remainingDays = Math.floor(totalMinutes / (60 * 24));
  const remainingHours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const remainingMinutes = totalMinutes % 60;

  const statusLabelAr = active
    ? `متاح حتى نهاية 10 ديسمبر 2026 (بتوقيت بغداد)`
    : 'انتهت فترة تحديث GTA VI المؤقت وتمت استعادة التصميم الأصلي تلقائياً.';

  return {
    campaignId: GTA_CAMPAIGN_ID,
    campaignName: GTA_CAMPAIGN_NAME,
    timezone: GTA_CAMPAIGN_TIMEZONE,
    expiresDate: GTA_CAMPAIGN_EXPIRY_DATE,
    expiresAtIso: GTA_CAMPAIGN_EXPIRY_ISO,
    expiresAtUtcMs: GTA_CAMPAIGN_EXPIRY_UTC_MS,
    serverNowMs: safeNowMs,
    serverNowIso: new Date(safeNowMs).toISOString(),
    active,
    expired,
    remainingMs,
    remainingDays,
    remainingHours,
    remainingMinutes,
    statusLabelAr,
  };
}

/**
 * Resolves the effective UI theme for a given user preference and authoritative server timestamp.
 * Strictly blocks GTA VI after expiry and restores the original theme automatically.
 */
export function resolveEffectiveTheme(params: {
  userChoice: unknown;
  serverNowMs: number;
}): {
  effectiveTheme: AppThemeId;
  requestedTheme: AppThemeId;
  campaign: GtaCampaignStatus;
  forcedFallback: boolean;
} {
  const requestedTheme = sanitizeThemePreference(params.userChoice);
  const campaign = getGtaCampaignStatus(params.serverNowMs);

  if (requestedTheme === 'gta-vi' && campaign.expired) {
    return {
      effectiveTheme: 'default',
      requestedTheme,
      campaign,
      forcedFallback: true,
    };
  }

  return {
    effectiveTheme: requestedTheme,
    requestedTheme,
    campaign,
    forcedFallback: false,
  };
}

/**
 * Validates whether a user is allowed to persist a requested theme choice
 * against the server's authoritative clock.
 */
export function canActivateThemeChoice(params: {
  requestedTheme: unknown;
  serverNowMs: number;
}): { allowed: boolean; sanitizedTheme: AppThemeId; reasonAr?: string } {
  const sanitizedTheme = sanitizeThemePreference(params.requestedTheme);
  if (sanitizedTheme !== 'gta-vi') {
    return { allowed: true, sanitizedTheme };
  }

  const campaign = getGtaCampaignStatus(params.serverNowMs);
  if (campaign.expired) {
    return {
      allowed: false,
      sanitizedTheme: 'default',
      reasonAr:
        'انتهت فترة ثيم GTA VI SPECIAL EDITION بتاريخ 10 ديسمبر 2026 (توقيت بغداد) ولا يمكن تفعيله بعد انتهاء المدة.',
    };
  }

  return { allowed: true, sanitizedTheme: 'gta-vi' };
}
