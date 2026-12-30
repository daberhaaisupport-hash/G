/**
 * DABERHA AI — SMART WALLET 2.0
 * Pure, decoupled financial math, currency conversion, country detection,
 * gift card code validation, ledger invariant checks, and safe CSV export.
 *
 * Accounting Invariant:
 * - Every wallet balance & ledger entry is canonically denominated in base USD cents (integer).
 * - Switching a user's display currency NEVER modifies `balanceUsdCents`.
 * - Every transaction records the exact `exchangeRateUsed`, `originalAmount`, and `originalCurrency`.
 */

export const WALLET_CONFIG_SETTING_KEY = 'wallet_config_v1';
export const BASE_LEDGER_CURRENCY = 'USD' as const;
export const DEFAULT_MIN_DEPOSIT_USD_CENTS = 100; // $1.00
export const DEFAULT_MAX_DEPOSIT_USD_CENTS = 500_000; // $5,000.00
export const MAX_PROOF_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

export type WalletTxType =
  | 'deposit'
  | 'gift_card'
  | 'promo_gift'
  | 'reward'
  | 'subscription_purchase'
  | 'admin_credit'
  | 'admin_debit'
  | 'reversal';

export type WalletTxDirection = 'credit' | 'debit';

export type DepositRequestStatus =
  | 'pending'
  | 'proof_submitted'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export type GiftCardCategory = 'gift' | 'promo';
export type GiftCardRewardType = 'balance' | 'subscription';
export type RewardCategory = 'contest' | 'task' | 'promo_campaign' | 'referral';

export interface WalletCurrencyDefinition {
  code: string;
  nameAr: string;
  nameEn: string;
  symbol: string;
  decimals: number;
  defaultRatePerUsd: number;
  countryCodes: string[];
}

/**
 * Curated global currency catalog with accurate baseline rates per 1 USD.
 * Live rates are refreshed from open.er-api.com (free, keyless, reliable ECB/global feed)
 * and persisted in `wallet_exchange_rates` with optional Admin manual override.
 */
export const DEFAULT_WALLET_CURRENCIES: readonly WalletCurrencyDefinition[] = [
  { code: 'USD', nameAr: 'دولار أمريكي', nameEn: 'US Dollar', symbol: '$', decimals: 2, defaultRatePerUsd: 1, countryCodes: ['US', 'PR', 'EC', 'SV', 'PA'] },
  { code: 'IQD', nameAr: 'دينار عراقي', nameEn: 'Iraqi Dinar', symbol: 'د.ع', decimals: 0, defaultRatePerUsd: 1310, countryCodes: ['IQ'] },
  { code: 'SAR', nameAr: 'ريال سعودي', nameEn: 'Saudi Riyal', symbol: 'ر.س', decimals: 2, defaultRatePerUsd: 3.75, countryCodes: ['SA'] },
  { code: 'AED', nameAr: 'درهم إماراتي', nameEn: 'UAE Dirham', symbol: 'د.إ', decimals: 2, defaultRatePerUsd: 3.6725, countryCodes: ['AE'] },
  { code: 'KWD', nameAr: 'دينار كويتي', nameEn: 'Kuwaiti Dinar', symbol: 'د.ك', decimals: 3, defaultRatePerUsd: 0.307, countryCodes: ['KW'] },
  { code: 'EGP', nameAr: 'جنيه مصري', nameEn: 'Egyptian Pound', symbol: 'ج.م', decimals: 2, defaultRatePerUsd: 49.5, countryCodes: ['EG'] },
  { code: 'GBP', nameAr: 'جنيه إسترليني', nameEn: 'British Pound', symbol: '£', decimals: 2, defaultRatePerUsd: 0.79, countryCodes: ['GB', 'UK'] },
  { code: 'JOD', nameAr: 'دينار أردني', nameEn: 'Jordanian Dinar', symbol: 'د.أ', decimals: 3, defaultRatePerUsd: 0.709, countryCodes: ['JO'] },
  { code: 'TRY', nameAr: 'ليرة تركية', nameEn: 'Turkish Lira', symbol: '₺', decimals: 2, defaultRatePerUsd: 35.2, countryCodes: ['TR'] },
  { code: 'EUR', nameAr: 'يورو', nameEn: 'Euro', symbol: '€', decimals: 2, defaultRatePerUsd: 0.95, countryCodes: ['DE', 'FR', 'IT', 'ES', 'NL', 'BE', 'AT', 'IE', 'PT', 'FI', 'GR', 'LU', 'SK', 'SI', 'EE', 'LV', 'LT', 'CY', 'MT', 'HR'] },
  { code: 'QAR', nameAr: 'ريال قطري', nameEn: 'Qatari Riyal', symbol: 'ر.ق', decimals: 2, defaultRatePerUsd: 3.64, countryCodes: ['QA'] },
  { code: 'BHD', nameAr: 'دينار بحريني', nameEn: 'Bahraini Dinar', symbol: 'د.ب', decimals: 3, defaultRatePerUsd: 0.376, countryCodes: ['BH'] },
  { code: 'OMR', nameAr: 'ريال عماني', nameEn: 'Omani Rial', symbol: 'ر.ع', decimals: 3, defaultRatePerUsd: 0.385, countryCodes: ['OM'] },
  { code: 'MAD', nameAr: 'درهم مغربي', nameEn: 'Moroccan Dirham', symbol: 'د.م', decimals: 2, defaultRatePerUsd: 10.0, countryCodes: ['MA'] },
  { code: 'TND', nameAr: 'دينار تونسي', nameEn: 'Tunisian Dinar', symbol: 'د.ت', decimals: 3, defaultRatePerUsd: 3.15, countryCodes: ['TN'] },
  { code: 'DZD', nameAr: 'دينار جزائري', nameEn: 'Algerian Dinar', symbol: 'د.ج', decimals: 2, defaultRatePerUsd: 134.5, countryCodes: ['DZ'] },
  { code: 'CAD', nameAr: 'دولار كندي', nameEn: 'Canadian Dollar', symbol: 'CA$', decimals: 2, defaultRatePerUsd: 1.43, countryCodes: ['CA'] },
  { code: 'AUD', nameAr: 'دولار أسترالي', nameEn: 'Australian Dollar', symbol: 'A$', decimals: 2, defaultRatePerUsd: 1.59, countryCodes: ['AU'] },
  { code: 'CHF', nameAr: 'فرنك سويسري', nameEn: 'Swiss Franc', symbol: 'CHF', decimals: 2, defaultRatePerUsd: 0.89, countryCodes: ['CH', 'LI'] },
  { code: 'JPY', nameAr: 'ين ياباني', nameEn: 'Japanese Yen', symbol: '¥', decimals: 0, defaultRatePerUsd: 156, countryCodes: ['JP'] },
  { code: 'INR', nameAr: 'روبية هندية', nameEn: 'Indian Rupee', symbol: '₹', decimals: 2, defaultRatePerUsd: 85.2, countryCodes: ['IN'] },
  { code: 'MYR', nameAr: 'رينغيت ماليزي', nameEn: 'Malaysian Ringgit', symbol: 'RM', decimals: 2, defaultRatePerUsd: 4.48, countryCodes: ['MY'] },
  { code: 'BRL', nameAr: 'ريال برازيلي', nameEn: 'Brazilian Real', symbol: 'R$', decimals: 2, defaultRatePerUsd: 6.1, countryCodes: ['BR'] },
  { code: 'CNY', nameAr: 'يوان صيني', nameEn: 'Chinese Yuan', symbol: '¥', decimals: 2, defaultRatePerUsd: 7.29, countryCodes: ['CN'] },
];

const COUNTRY_TO_CURRENCY_MAP: Readonly<Record<string, string>> = (() => {
  const map: Record<string, string> = {};
  for (const curr of DEFAULT_WALLET_CURRENCIES) {
    for (const cc of curr.countryCodes) {
      map[cc.toUpperCase()] = curr.code;
    }
  }
  return map;
})();

const CURRENCY_DEF_MAP: Readonly<Record<string, WalletCurrencyDefinition>> = (() => {
  const map: Record<string, WalletCurrencyDefinition> = {};
  for (const curr of DEFAULT_WALLET_CURRENCIES) {
    map[curr.code] = curr;
  }
  return map;
})();

export function getCurrencyDefinition(code: string | null | undefined): WalletCurrencyDefinition {
  const upper = String(code || 'USD').trim().toUpperCase();
  return CURRENCY_DEF_MAP[upper] || CURRENCY_DEF_MAP.USD;
}

export function normalizeCurrencyCode(code: string | null | undefined): string {
  const upper = String(code || '').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(upper) ? upper : 'USD';
}

export function resolveCurrencyForCountry(countryCode: string | null | undefined): string {
  const cc = String(countryCode || '').trim().toUpperCase();
  if (!cc || cc === 'XX' || cc === 'ZZ' || cc === 'T1') return 'USD';
  return COUNTRY_TO_CURRENCY_MAP[cc] || 'USD';
}

/**
 * Automatically detects user country & currency from reverse-proxy geo headers
 * (Cloud Run / Google App Engine / Cloudflare / Vercel) with Accept-Language region fallback.
 */
export function detectCountryAndCurrencyFromHeaders(headers: {
  'x-appengine-country'?: string | string[];
  'cf-ipcountry'?: string | string[];
  'x-vercel-ip-country'?: string | string[];
  'x-country-code'?: string | string[];
  'x-geo-country'?: string | string[];
  'accept-language'?: string | string[];
}): { countryCode: string; currencyCode: string; detectionSource: 'geo_header' | 'accept_language' | 'default' } {
  const firstHeaderVal = (v: string | string[] | undefined): string =>
    Array.isArray(v) ? String(v[0] || '').trim() : String(v || '').trim();

  const geoCandidates = [
    firstHeaderVal(headers['cf-ipcountry']),
    firstHeaderVal(headers['x-appengine-country']),
    firstHeaderVal(headers['x-vercel-ip-country']),
    firstHeaderVal(headers['x-country-code']),
    firstHeaderVal(headers['x-geo-country']),
  ];

  for (const raw of geoCandidates) {
    const cc = raw.toUpperCase();
    if (/^[A-Z]{2}$/.test(cc) && cc !== 'XX' && cc !== 'ZZ' && cc !== 'T1') {
      return {
        countryCode: cc,
        currencyCode: resolveCurrencyForCountry(cc),
        detectionSource: 'geo_header',
      };
    }
  }

  // Accept-Language fallback (e.g. ar-IQ, ar-SA, en-GB, tr-TR)
  const acceptLang = firstHeaderVal(headers['accept-language']);
  if (acceptLang) {
    const tags = acceptLang.split(',').map((part) => part.split(';')[0].trim());
    for (const tag of tags) {
      const m = tag.match(/^[a-z]{2,3}[-_]([A-Za-z]{2})$/);
      if (m) {
        const cc = m[1].toUpperCase();
        if (COUNTRY_TO_CURRENCY_MAP[cc]) {
          return {
            countryCode: cc,
            currencyCode: COUNTRY_TO_CURRENCY_MAP[cc],
            detectionSource: 'accept_language',
          };
        }
      }
    }
    // Pure 'ar' without country code defaults nicely to IQ / IQD for DABERHA's core audience if unmatched?
    // Keep neutral USD unless an explicit country tag or geo header was present!
  }

  return {
    countryCode: 'US',
    currencyCode: 'USD',
    detectionSource: 'default',
  };
}

/**
 * Formats a positive exchange rate cleanly to 6 decimal places for immutable ledger recording.
 */
export function formatExchangeRateString(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return '1.000000';
  return rate.toFixed(6);
}

export function parseExchangeRateString(raw: string | number | null | undefined): number {
  const num = typeof raw === 'number' ? raw : Number(String(raw || '').trim());
  return Number.isFinite(num) && num > 0 ? num : 1;
}

/**
 * Converts canonical USD cents to display currency value without modifying the base cents.
 */
export function convertUsdCentsToDisplay(
  usdCents: number,
  ratePerUsd: number,
  decimals = 2
): number {
  if (!Number.isFinite(usdCents) || !Number.isFinite(ratePerUsd) || ratePerUsd <= 0) {
    return 0;
  }
  const usd = usdCents / 100;
  const converted = usd * ratePerUsd;
  const safeDecimals = Math.max(0, Math.min(4, Math.floor(decimals)));
  const factor = Math.pow(10, safeDecimals);
  return Math.round(converted * factor) / factor;
}

/**
 * Converts a local currency amount into canonical integer USD cents.
 * Rejects zero/negative/non-finite inputs and sub-cent dust.
 */
export function convertLocalAmountToUsdCents(
  localAmount: number,
  ratePerUsd: number
): number {
  if (!Number.isFinite(localAmount) || localAmount <= 0) return 0;
  if (!Number.isFinite(ratePerUsd) || ratePerUsd <= 0) return 0;
  const usd = localAmount / ratePerUsd;
  const cents = Math.round(usd * 100);
  return cents > 0 ? cents : 0;
}

/**
 * Formats a USD cents value into a clean tabular display string in the chosen currency.
 */
export function formatWalletMoney(params: {
  usdCents: number;
  currencyCode: string;
  ratePerUsd: number;
  decimals?: number;
  symbol?: string;
  isArabic?: boolean;
}): string {
  const def = getCurrencyDefinition(params.currencyCode);
  const decimals = params.decimals ?? def.decimals;
  const value = convertUsdCentsToDisplay(params.usdCents, params.ratePerUsd, decimals);
  const formattedNumber = value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const code = params.currencyCode.toUpperCase();
  if (code === 'USD') {
    return `$${formattedNumber}`;
  }
  if (params.isArabic && (params.symbol || def.symbol)) {
    return `${formattedNumber} ${params.symbol || def.symbol}`;
  }
  return `${formattedNumber} ${code}`;
}

const GIFT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Generates an unambiguous, cryptographically random gift card code:
 * e.g. DABERHA-GIFT-X8K9-P2M7 or DABERHA-PROMO-4F9N-K7R2
 */
export function generateGiftCardCode(
  category: GiftCardCategory,
  randomBytesProvider: (size: number) => Uint8Array
): string {
  const bytes = randomBytesProvider(8);
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) {
    part1 += GIFT_CODE_ALPHABET[bytes[i] % GIFT_CODE_ALPHABET.length];
  }
  for (let i = 4; i < 8; i++) {
    part2 += GIFT_CODE_ALPHABET[bytes[i] % GIFT_CODE_ALPHABET.length];
  }
  const prefix = category === 'promo' ? 'DABERHA-PROMO' : 'DABERHA-GIFT';
  return `${prefix}-${part1}-${part2}`;
}

export function normalizeGiftCardCode(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function isValidGiftCardCodeFormat(code: string): boolean {
  return /^[A-Z0-9][A-Z0-9-]{7,47}$/.test(code);
}

export function generateDepositReferenceCode(hex6: string, now = new Date()): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const cleanHex = hex6.replace(/[^a-fA-F0-9]/g, '').toUpperCase().slice(0, 6).padEnd(6, '0');
  return `DEP-${yyyy}${mm}${dd}-${cleanHex}`;
}

export function generateLedgerTxReference(hex8: string, now = new Date()): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const cleanHex = hex8.replace(/[^a-fA-F0-9]/g, '').toUpperCase().slice(0, 8).padEnd(8, '0');
  return `TXN-${yyyy}${mm}${dd}-${cleanHex}`;
}

/**
 * Pure accounting invariant check for every central ledger entry.
 */
export function verifyLedgerEntryInvariant(entry: {
  direction: WalletTxDirection;
  amountUsdCents: number;
  balanceBeforeUsdCents: number;
  balanceAfterUsdCents: number;
}): { valid: boolean; reason?: string } {
  if (!Number.isInteger(entry.amountUsdCents) || entry.amountUsdCents <= 0) {
    return { valid: false, reason: 'amountUsdCents must be a positive integer.' };
  }
  if (!Number.isInteger(entry.balanceBeforeUsdCents) || entry.balanceBeforeUsdCents < 0) {
    return { valid: false, reason: 'balanceBeforeUsdCents cannot be negative.' };
  }
  if (!Number.isInteger(entry.balanceAfterUsdCents) || entry.balanceAfterUsdCents < 0) {
    return { valid: false, reason: 'balanceAfterUsdCents cannot be negative.' };
  }
  const expectedAfter =
    entry.direction === 'credit'
      ? entry.balanceBeforeUsdCents + entry.amountUsdCents
      : entry.balanceBeforeUsdCents - entry.amountUsdCents;
  if (entry.balanceAfterUsdCents !== expectedAfter) {
    return {
      valid: false,
      reason: `Expected balanceAfter=${expectedAfter}, got ${entry.balanceAfterUsdCents}.`,
    };
  }
  return { valid: true };
}

/**
 * Validates an optional uploaded payment proof image (base64 data URL).
 * Strictly allows PNG, JPEG, or WEBP up to 2 MB; rejects SVG/HTML/JS schemes.
 */
export function validateProofImageDataUrl(raw: string | null | undefined): {
  valid: boolean;
  sanitized: string | null;
  errorAr?: string;
} {
  if (!raw || !raw.trim()) {
    return { valid: true, sanitized: null };
  }
  const trimmed = raw.trim();
  const match = trimmed.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return {
      valid: false,
      sanitized: null,
      errorAr: 'صيغة صورة إثبات الدفع غير مدعومة. يُسمح فقط بصور PNG أو JPG أو WEBP.',
    };
  }
  const base64Body = match[2];
  const approxBytes = Math.floor((base64Body.length * 3) / 4);
  if (approxBytes > MAX_PROOF_IMAGE_BYTES) {
    return {
      valid: false,
      sanitized: null,
      errorAr: 'حجم صورة إثبات الدفع يتجاوز الحد الأقصى المسموح به (2 ميجابايت).',
    };
  }
  return { valid: true, sanitized: trimmed };
}

export interface WalletSystemConfig {
  tiktokHandle: string;
  tiktokProfileUrl: string;
  depositInstructionsAr: string;
  depositInstructionsEn: string;
  autoSyncRatesEnabled: boolean;
  lastRateSyncAtIso: string | null;
  minDepositUsdCents: number;
  maxDepositUsdCents: number;
}

export function normalizeWalletTikTokConfig(
  rawHandle?: string | null,
  rawProfileUrl?: string | null
): { tiktokHandle: string; tiktokProfileUrl: string } {
  const cleanedHandle = String(rawHandle || '@Daberha.AI')
    .trim()
    .replace(/^https?:\/\/(www\.)?tiktok\.com\//i, '')
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '');
  const handle = `@${cleanedHandle || 'Daberha.AI'}`;

  let profileUrl = `https://www.tiktok.com/${handle}`;
  if (rawProfileUrl && rawProfileUrl.trim()) {
    try {
      const parsed = new URL(rawProfileUrl.trim());
      if (
        parsed.protocol === 'https:' &&
        (parsed.hostname === 'tiktok.com' || parsed.hostname.endsWith('.tiktok.com'))
      ) {
        profileUrl = parsed.toString();
      }
    } catch {
      // Keep canonical TikTok profile URL
    }
  }
  return { tiktokHandle: handle, tiktokProfileUrl: profileUrl };
}

export function parseWalletSystemConfig(rawJson: string | null | undefined): WalletSystemConfig {
  const defaults: WalletSystemConfig = {
    tiktokHandle: '@Daberha.AI',
    tiktokProfileUrl: 'https://www.tiktok.com/@Daberha.AI',
    depositInstructionsAr:
      'أرسل رقم الطلب المرجعي والمبلغ المطلوب إلى حساب TikTok الرسمي لمنصة DABERHA AI، وبعد إتمام التحويل ارفع إثبات الدفع هنا ليقوم الفريق المالي بمراجعته وإضافة الرصيد إلى محفظتك.',
    depositInstructionsEn:
      'Send your deposit reference code and amount to the official DABERHA AI TikTok account. After completing payment, upload your payment proof here so our finance team verifies and credits your wallet.',
    autoSyncRatesEnabled: true,
    lastRateSyncAtIso: null,
    minDepositUsdCents: DEFAULT_MIN_DEPOSIT_USD_CENTS,
    maxDepositUsdCents: DEFAULT_MAX_DEPOSIT_USD_CENTS,
  };

  if (!rawJson) return defaults;
  try {
    const parsed = JSON.parse(rawJson) as Partial<WalletSystemConfig>;
    const normalizedTk = normalizeWalletTikTokConfig(parsed.tiktokHandle, parsed.tiktokProfileUrl);
    return {
      tiktokHandle: normalizedTk.tiktokHandle,
      tiktokProfileUrl: normalizedTk.tiktokProfileUrl,
      depositInstructionsAr:
        typeof parsed.depositInstructionsAr === 'string' && parsed.depositInstructionsAr.trim()
          ? parsed.depositInstructionsAr.trim().slice(0, 1200)
          : defaults.depositInstructionsAr,
      depositInstructionsEn:
        typeof parsed.depositInstructionsEn === 'string' && parsed.depositInstructionsEn.trim()
          ? parsed.depositInstructionsEn.trim().slice(0, 1200)
          : defaults.depositInstructionsEn,
      autoSyncRatesEnabled:
        typeof parsed.autoSyncRatesEnabled === 'boolean'
          ? parsed.autoSyncRatesEnabled
          : defaults.autoSyncRatesEnabled,
      lastRateSyncAtIso:
        typeof parsed.lastRateSyncAtIso === 'string' ? parsed.lastRateSyncAtIso : null,
      minDepositUsdCents:
        typeof parsed.minDepositUsdCents === 'number' &&
        Number.isInteger(parsed.minDepositUsdCents) &&
        parsed.minDepositUsdCents >= 100
          ? parsed.minDepositUsdCents
          : defaults.minDepositUsdCents,
      maxDepositUsdCents:
        typeof parsed.maxDepositUsdCents === 'number' &&
        Number.isInteger(parsed.maxDepositUsdCents) &&
        parsed.maxDepositUsdCents >= 1000
          ? parsed.maxDepositUsdCents
          : defaults.maxDepositUsdCents,
    };
  } catch {
    return defaults;
  }
}

/**
 * RFC 4180 CSV cell escaping with formula-injection neutralization (=, +, -, @, tab, CR).
 */
export function escapeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildGiftCardsCsv(
  cards: Array<{
    code: string;
    batchCode: string | null;
    cardCategory: string;
    rewardType: string;
    valueAmount: string;
    currency: string;
    valueUsdCents: number;
    subscriptionTier: string | null;
    subscriptionDurationDays: number | null;
    maxRedemptions: number;
    redeemedCount: number;
    isActive: boolean;
    expiresAt: Date | string | null;
    campaignLabel: string | null;
    createdAt: Date | string;
  }>
): string {
  const header = [
    'Code',
    'Batch',
    'Category',
    'RewardType',
    'ValueAmount',
    'Currency',
    'ValueUSD',
    'SubscriptionTier',
    'DurationDays',
    'MaxRedemptions',
    'RedeemedCount',
    'Active',
    'ExpiresAt',
    'CampaignLabel',
    'CreatedAt',
  ].join(',');

  const lines = cards.map((c) =>
    [
      c.code,
      c.batchCode || '',
      c.cardCategory,
      c.rewardType,
      c.valueAmount,
      c.currency,
      (c.valueUsdCents / 100).toFixed(2),
      c.subscriptionTier || '',
      c.subscriptionDurationDays ?? '',
      c.maxRedemptions,
      c.redeemedCount,
      c.isActive ? 'true' : 'false',
      c.expiresAt ? new Date(c.expiresAt).toISOString() : '',
      c.campaignLabel || '',
      new Date(c.createdAt).toISOString(),
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [header, ...lines].join('\r\n');
}

export function buildLedgerCsv(
  rows: Array<{
    txReference: string;
    userId: number;
    userEmail?: string | null;
    txType: string;
    direction: string;
    amountUsdCents: number;
    originalAmount: string;
    originalCurrency: string;
    exchangeRateUsed: string;
    balanceBeforeUsdCents: number;
    balanceAfterUsdCents: number;
    status: string;
    source: string;
    adminActorEmail: string | null;
    descriptionEn: string;
    createdAt: Date | string;
  }>
): string {
  const header = [
    'TxReference',
    'UserID',
    'UserEmail',
    'Type',
    'Direction',
    'AmountUSD',
    'OriginalAmount',
    'OriginalCurrency',
    'ExchangeRateUsed',
    'BalanceBeforeUSD',
    'BalanceAfterUSD',
    'Status',
    'Source',
    'AdminActor',
    'Description',
    'CreatedAt',
  ].join(',');

  const lines = rows.map((r) =>
    [
      r.txReference,
      r.userId,
      r.userEmail || '',
      r.txType,
      r.direction,
      (r.amountUsdCents / 100).toFixed(2),
      r.originalAmount,
      r.originalCurrency,
      r.exchangeRateUsed,
      (r.balanceBeforeUsdCents / 100).toFixed(2),
      (r.balanceAfterUsdCents / 100).toFixed(2),
      r.status,
      r.source,
      r.adminActorEmail || '',
      r.descriptionEn,
      new Date(r.createdAt).toISOString(),
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [header, ...lines].join('\r\n');
}
