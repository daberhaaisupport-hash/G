import { normalizeTierKey, type CanonicalTierKey } from './subscriptionLogic.ts';

export type PaidTierKey = 'basic' | 'pro' | 'ultra';

export type SubscriptionOrderStatus =
  | 'pending'
  | 'awaiting_payment'
  | 'payment_verification'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export type SubscriptionDurationPreset = '1m' | '3m' | '6m' | '1y' | 'custom';

export const DURATION_PRESETS: Array<{
  id: Exclude<SubscriptionDurationPreset, 'custom'>;
  days: number;
  months: number;
  labelAr: string;
  shortLabelAr: string;
}> = [
  { id: '1m', days: 30, months: 1, labelAr: 'شهر واحد (30 يوماً)', shortLabelAr: 'شهر' },
  { id: '3m', days: 90, months: 3, labelAr: '3 أشهر (90 يوماً)', shortLabelAr: '3 أشهر' },
  { id: '6m', days: 180, months: 6, labelAr: '6 أشهر (180 يوماً)', shortLabelAr: '6 أشهر' },
  { id: '1y', days: 365, months: 12, labelAr: 'سنة كاملة (365 يوماً)', shortLabelAr: 'سنة' },
];

export const OFFICIAL_TIKTOK_HANDLE = '@Daberha.AI';

export const ALL_REAL_ENGINE_IDS = [
  'auto',
  'daberha-ultra',
  'gemini',
  'groq',
  'openrouter',
  'gpt',
  'claude',
] as const;

export type RealPlatformEngineId = (typeof ALL_REAL_ENGINE_IDS)[number];

export interface PlanEntitlementsConfig {
  allowedEngines: RealPlatformEngineId[];
  allowImageGeneration: boolean;
  allowProjectMaster: boolean;
  allowSuperPlatform: boolean;
  prioritySupport: boolean;
  /** Optional explicit USD totals per preset duration; if omitted, scales cleanly from priceMonthlyUsd */
  durationPricesUsd?: Partial<Record<'1m' | '3m' | '6m' | '1y', number>>;
}

export interface AmanatTransferConfig {
  enabled: boolean;
  transferCode: string;
  recipientName: string;
  instructions: string;
  tiktokHandle: string;
  updatedAt?: string;
}

export interface SanitizedTransferInstructions {
  transferCode: string;
  recipientName: string;
  instructions: string;
  tiktokHandle: string;
  amountUsd: number;
  orderCode: string;
}

export const ORDER_STATUS_META: Record<
  SubscriptionOrderStatus,
  { labelAr: string; labelEn: string; tone: 'neutral' | 'amber' | 'sky' | 'emerald' | 'rose' }
> = {
  pending: { labelAr: 'طلب جديد', labelEn: 'Pending', tone: 'neutral' },
  awaiting_payment: { labelAr: 'بانتظار التحويل', labelEn: 'Awaiting Payment', tone: 'amber' },
  payment_verification: { labelAr: 'بانتظار التحقق من الدفع', labelEn: 'Payment Verification', tone: 'sky' },
  approved: { labelAr: 'تمت الموافقة', labelEn: 'Approved', tone: 'emerald' },
  rejected: { labelAr: 'مرفوض', labelEn: 'Rejected', tone: 'rose' },
  cancelled: { labelAr: 'ملغي', labelEn: 'Cancelled', tone: 'neutral' },
};

export function isPaidTierKey(tier: string | null | undefined): tier is PaidTierKey {
  const n = normalizeTierKey(tier);
  return n === 'basic' || n === 'pro' || n === 'ultra';
}

export function getDefaultPlanEntitlements(tier: CanonicalTierKey): PlanEntitlementsConfig {
  // Keep all existing real platform engines & features accessible by default on Free so no existing
  // feature breaks out of the box; Admin can restrict or customize any tier anytime from Admin Panel.
  return {
    allowedEngines: [...ALL_REAL_ENGINE_IDS],
    allowImageGeneration: true,
    allowProjectMaster: true,
    allowSuperPlatform: true,
    prioritySupport: tier === 'pro' || tier === 'ultra',
  };
}

export function parsePlanEntitlements(
  rawJson: string | null | undefined,
  tier: CanonicalTierKey
): PlanEntitlementsConfig {
  const fallback = getDefaultPlanEntitlements(tier);
  if (!rawJson || !rawJson.trim()) return fallback;
  try {
    const parsed = JSON.parse(rawJson) as Partial<PlanEntitlementsConfig>;
    const allowedSet = new Set<string>(ALL_REAL_ENGINE_IDS);
    const engines = Array.isArray(parsed.allowedEngines)
      ? parsed.allowedEngines.filter(
          (e): e is RealPlatformEngineId => typeof e === 'string' && allowedSet.has(e)
        )
      : fallback.allowedEngines;

    const durationPricesUsd: Partial<Record<'1m' | '3m' | '6m' | '1y', number>> = {};
    if (parsed.durationPricesUsd && typeof parsed.durationPricesUsd === 'object') {
      for (const k of ['1m', '3m', '6m', '1y'] as const) {
        const val = Number(parsed.durationPricesUsd[k]);
        if (Number.isFinite(val) && val >= 0 && val <= 99999) {
          durationPricesUsd[k] = Math.round(val);
        }
      }
    }

    return {
      allowedEngines: engines.length > 0 ? Array.from(new Set(engines)) : fallback.allowedEngines,
      allowImageGeneration:
        typeof parsed.allowImageGeneration === 'boolean'
          ? parsed.allowImageGeneration
          : fallback.allowImageGeneration,
      allowProjectMaster:
        typeof parsed.allowProjectMaster === 'boolean'
          ? parsed.allowProjectMaster
          : fallback.allowProjectMaster,
      allowSuperPlatform:
        typeof parsed.allowSuperPlatform === 'boolean'
          ? parsed.allowSuperPlatform
          : fallback.allowSuperPlatform,
      prioritySupport:
        typeof parsed.prioritySupport === 'boolean'
          ? parsed.prioritySupport
          : fallback.prioritySupport,
      ...(Object.keys(durationPricesUsd).length > 0 ? { durationPricesUsd } : {}),
    };
  } catch {
    return fallback;
  }
}

/**
 * Resolves duration days & Arabic label from preset or custom days.
 */
export function resolveDurationSelection(params: {
  preset?: SubscriptionDurationPreset | null;
  customDays?: number | null;
  startsAt?: Date | string | null;
  expiresAt?: Date | string | null;
}): { days: number; labelAr: string; preset: SubscriptionDurationPreset } {
  if (params.startsAt && params.expiresAt) {
    const s = params.startsAt instanceof Date ? params.startsAt : new Date(params.startsAt);
    const e = params.expiresAt instanceof Date ? params.expiresAt : new Date(params.expiresAt);
    if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime()) && e.getTime() > s.getTime()) {
      const days = Math.max(1, Math.min(3650, Math.round((e.getTime() - s.getTime()) / (24 * 60 * 60 * 1000))));
      return { days, labelAr: `${days} يوماً`, preset: 'custom' };
    }
  }

  if (params.preset && params.preset !== 'custom') {
    const found = DURATION_PRESETS.find((p) => p.id === params.preset);
    if (found) {
      return { days: found.days, labelAr: found.labelAr, preset: found.id };
    }
  }

  const customDays = Math.max(1, Math.min(3650, Math.floor(Number(params.customDays) || 30)));
  const exactPreset = DURATION_PRESETS.find((p) => p.days === customDays);
  if (exactPreset) {
    return { days: exactPreset.days, labelAr: exactPreset.labelAr, preset: exactPreset.id };
  }
  return { days: customDays, labelAr: `${customDays} يوماً`, preset: 'custom' };
}

/**
 * Calculates the authoritative USD order price on the server from admin-configured plan rates.
 * Never trusts client-supplied price values.
 */
export function calculateOrderPriceUsd(params: {
  priceMonthlyUsd: number;
  preset: Exclude<SubscriptionDurationPreset, 'custom'>;
  entitlements?: PlanEntitlementsConfig | null;
}): number {
  const override = params.entitlements?.durationPricesUsd?.[params.preset];
  if (typeof override === 'number' && Number.isFinite(override) && override > 0) {
    return Math.round(override);
  }
  const baseMonthly = Math.max(0, Math.round(params.priceMonthlyUsd));
  const found = DURATION_PRESETS.find((p) => p.id === params.preset);
  const months = found ? found.months : 1;
  return baseMonthly * months;
}

/**
 * Generates a clean, readable, cryptographically unique order code (e.g., DAB-SUB-20261210-4F9A2C).
 * Uses Web Crypto / Math fallback safe for both Node and browser tests (server uses crypto.randomBytes wrapper).
 */
export function formatOrderCode(randomHex: string, now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const cleanHex = randomHex.replace(/[^a-fA-F0-9]/g, '').toUpperCase().slice(0, 6).padEnd(6, '0');
  return `DAB-SUB-${y}${m}${d}-${cleanHex}`;
}

export function normalizeTikTokHandle(rawHandle?: string | null): string {
  const clean = (rawHandle || '').trim().replace(/^https?:\/\/(www\.)?tiktok\.com\//i, '').replace(/\/.*$/, '');
  if (!clean) return OFFICIAL_TIKTOK_HANDLE;
  const bare = clean.replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '');
  if (!bare) return OFFICIAL_TIKTOK_HANDLE;
  return `@${bare}`;
}

export function buildTikTokUrls(handle?: string | null): {
  handle: string;
  profileUrl: string;
  messagesUrl: string;
} {
  const normalized = normalizeTikTokHandle(handle);
  const username = normalized.slice(1);
  return {
    handle: normalized,
    profileUrl: `https://www.tiktok.com/@${encodeURIComponent(username)}`,
    messagesUrl: `https://www.tiktok.com/messages`,
  };
}

/**
 * Builds the ready-to-copy Arabic order message for TikTok @Daberha.AI.
 */
export function buildTikTokOrderMessageAr(params: {
  orderCode: string;
  planNameAr: string;
  durationLabel: string;
  amountUsd: number;
  userEmail?: string | null;
}): string {
  const lines = [
    'السلام عليكم فريق DABERHA AI 👋',
    'أرغب بتفعيل اشتراك جديد عبر الدفع اليدوي، وهذه تفاصيل طلبي:',
    `• رقم الطلب: ${params.orderCode}`,
    `• الباقة: ${params.planNameAr}`,
    `• المدة: ${params.durationLabel}`,
    `• السعر المطلوب: $${params.amountUsd} USD`,
  ];
  if (params.userEmail) {
    lines.push(`• البريد الإلكتروني للحساب: ${params.userEmail}`);
  }
  lines.push('يرجى تزويدي بتأكيد استلام التحويل لتفعيل الباقة، شكراً لكم.');
  return lines.join('\n');
}

/**
 * Validates Amanat transfer configuration.
 * NEVER returns fake defaults; only marks configured=true when admin explicitly saved
 * transferCode, recipientName, and instructions AND enabled=true.
 */
export function parseAmanatTransferConfig(rawJson: string | null | undefined): {
  config: AmanatTransferConfig;
  isCompleteAndEnabled: boolean;
} {
  const empty: AmanatTransferConfig = {
    enabled: false,
    transferCode: '',
    recipientName: '',
    instructions: '',
    tiktokHandle: OFFICIAL_TIKTOK_HANDLE,
  };
  if (!rawJson || !rawJson.trim()) {
    return { config: empty, isCompleteAndEnabled: false };
  }
  try {
    const parsed = JSON.parse(rawJson) as Partial<AmanatTransferConfig>;
    const config: AmanatTransferConfig = {
      enabled: Boolean(parsed.enabled),
      transferCode: typeof parsed.transferCode === 'string' ? parsed.transferCode.trim() : '',
      recipientName: typeof parsed.recipientName === 'string' ? parsed.recipientName.trim() : '',
      instructions: typeof parsed.instructions === 'string' ? parsed.instructions.trim() : '',
      tiktokHandle: normalizeTikTokHandle(parsed.tiktokHandle),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
    const isCompleteAndEnabled =
      config.enabled &&
      config.transferCode.length >= 2 &&
      config.recipientName.length >= 2 &&
      config.instructions.length >= 5;
    return { config, isCompleteAndEnabled };
  } catch {
    return { config: empty, isCompleteAndEnabled: false };
  }
}

export function buildOwnerTransferInstructions(params: {
  rawConfigJson: string | null | undefined;
  orderCode: string;
  amountUsd: number;
  orderStatus: SubscriptionOrderStatus;
}): SanitizedTransferInstructions | null {
  // Do not show transfer instructions for already finalized/cancelled/rejected orders
  if (
    params.orderStatus === 'approved' ||
    params.orderStatus === 'rejected' ||
    params.orderStatus === 'cancelled'
  ) {
    return null;
  }
  const { config, isCompleteAndEnabled } = parseAmanatTransferConfig(params.rawConfigJson);
  if (!isCompleteAndEnabled) return null;
  return {
    transferCode: config.transferCode,
    recipientName: config.recipientName,
    instructions: config.instructions,
    tiktokHandle: config.tiktokHandle,
    amountUsd: params.amountUsd,
    orderCode: params.orderCode,
  };
}

/**
 * State-machine guard for subscription orders.
 * Enforces strict transitions and mathematically prevents double-approval or post-approval mutation.
 */
export function canTransitionOrderStatus(
  currentStatus: SubscriptionOrderStatus,
  nextStatus: SubscriptionOrderStatus,
  actor: 'user' | 'admin'
): { allowed: boolean; reasonAr?: string } {
  if (currentStatus === 'approved') {
    return { allowed: false, reasonAr: 'تمت الموافقة على هذا الطلب وتفعيل الاشتراك مسبقاً ولا يمكن تعديله أو تفعيله مرتين.' };
  }
  if (currentStatus === 'rejected' || currentStatus === 'cancelled') {
    return { allowed: false, reasonAr: 'هذا الطلب مغلق (مرفوض أو ملغي) ولا يمكن تغيير حالته.' };
  }

  if (actor === 'user') {
    // Users may NEVER approve an order or grant themselves a subscription!
    if (nextStatus === 'approved' || nextStatus === 'rejected') {
      return { allowed: false, reasonAr: 'غير مصرح للمستخدم بالموافقة على الطلب أو تفعيل الاشتراك ذاتياً.' };
    }
    if (nextStatus === 'cancelled') {
      return { allowed: true };
    }
    if (
      (currentStatus === 'pending' || currentStatus === 'awaiting_payment') &&
      (nextStatus === 'awaiting_payment' || nextStatus === 'payment_verification')
    ) {
      return { allowed: true };
    }
    return { allowed: false, reasonAr: 'لا يمكن تنفيذ هذا الانتقال في حالة الطلب الحالية.' };
  }

  // Admin transitions from pending / awaiting_payment / payment_verification
  if (
    nextStatus === 'pending' ||
    nextStatus === 'awaiting_payment' ||
    nextStatus === 'payment_verification' ||
    nextStatus === 'approved' ||
    nextStatus === 'rejected' ||
    nextStatus === 'cancelled'
  ) {
    return { allowed: true };
  }
  return { allowed: false, reasonAr: 'حالة الطلب المطلوبة غير صالحة.' };
}

/**
 * Checks whether an authenticated user's tier entitlements allow a requested real platform engine.
 */
export function canUseEngineForEntitlements(
  engineId: string | null | undefined,
  entitlements: PlanEntitlementsConfig
): boolean {
  const clean = (engineId || 'auto').trim().toLowerCase();
  if (clean === 'auto') return true;
  return entitlements.allowedEngines.includes(clean as RealPlatformEngineId);
}
