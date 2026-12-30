import type { PaidTierKey } from './manualSubscriptionLogic';

export type CouponDiscountType = 'percentage' | 'fixed';
export type CouponScope = 'public' | 'user';
export type CouponApplicablePlan = 'all' | PaidTierKey;

export type CouponStatus =
  | 'active'
  | 'disabled'
  | 'expired'
  | 'scheduled'
  | 'exhausted'
  | 'deleted';

export type CouponRejectionCode =
  | 'EMPTY_CODE'
  | 'INVALID_FORMAT'
  | 'NOT_FOUND'
  | 'DELETED'
  | 'INACTIVE'
  | 'NOT_STARTED'
  | 'EXPIRED'
  | 'NOT_ASSIGNED_TO_USER'
  | 'PLAN_NOT_ELIGIBLE'
  | 'MAX_TOTAL_USES_REACHED'
  | 'MAX_USER_USES_REACHED'
  | 'MIN_PURCHASE_NOT_MET'
  | 'NOT_STACKABLE'
  | 'ZERO_DISCOUNT';

export interface CouponRecordForEvaluation {
  id: number;
  code: string;
  name: string;
  discountType: string;
  discountValue: string;
  discountCurrency: string;
  applicablePlansJson: string;
  startsAt: Date | string | null;
  expiresAt: Date | string | null;
  maxTotalUses: number | null;
  usedCount: number;
  maxUsesPerUser: number;
  singleUse: boolean;
  scope: string;
  assignedUserId: number | null;
  minPurchaseUsdCents: number;
  minPurchaseDisplayAmount: string;
  minPurchaseCurrency: string;
  isActive: boolean;
  stackableWithOtherOffers: boolean;
  isDeleted: boolean;
}

export interface CouponAdminInput {
  code: string;
  name: string;
  discountType: CouponDiscountType;
  discountValue: number | string;
  discountCurrency?: string;
  applicablePlans: string[];
  startsAt?: string | Date | null;
  expiresAt?: string | Date | null;
  maxTotalUses?: number | null;
  maxUsesPerUser?: number;
  singleUse?: boolean;
  scope?: CouponScope;
  assignedUserEmail?: string | null;
  minPurchaseAmount?: number | string;
  minPurchaseCurrency?: string;
  isActive?: boolean;
  stackableWithOtherOffers?: boolean;
}

export interface CouponDiscountComputation {
  originalUsdCents: number;
  discountUsdCents: number;
  finalUsdCents: number;
}

export type CouponEligibilityResult =
  | {
      eligible: true;
      applicablePlans: CouponApplicablePlan[];
      effectivePerUserLimit: number;
    }
  | {
      eligible: false;
      reasonCode: CouponRejectionCode;
      messageAr: string;
      messageEn: string;
    };

const VALID_PAID_PLANS: readonly PaidTierKey[] = ['basic', 'pro', 'ultra'];

export function normalizeCouponCode(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function isValidCouponCodeFormat(code: string): boolean {
  const normalized = normalizeCouponCode(code);
  return /^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(normalized);
}

export function parseApplicablePlans(
  raw: string | string[] | null | undefined
): CouponApplicablePlan[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = raw.split(',').map((s) => s.trim());
    }
  }

  const normalized = new Set<CouponApplicablePlan>();
  for (const item of list) {
    const val = String(item || '').trim().toLowerCase();
    if (val === 'all') {
      return ['all'];
    }
    if (val === 'basic' || val === 'pro' || val === 'ultra') {
      normalized.add(val);
    }
  }

  if (normalized.size === 0) return ['all'];
  if (VALID_PAID_PLANS.every((p) => normalized.has(p))) return ['all'];
  return Array.from(normalized);
}

export function isPlanEligibleForCoupon(
  applicablePlans: CouponApplicablePlan[],
  tierKey: PaidTierKey
): boolean {
  if (applicablePlans.includes('all')) return true;
  return applicablePlans.includes(tierKey);
}

export function parseOptionalDate(val: string | Date | null | undefined): Date | null {
  if (val === null || val === undefined || val === '') return null;
  const d = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

export function validateCouponAdminInput(input: CouponAdminInput):
  | {
      valid: true;
      normalized: {
        code: string;
        name: string;
        discountType: CouponDiscountType;
        discountValueNum: number;
        discountValueStr: string;
        discountCurrency: string;
        applicablePlans: CouponApplicablePlan[];
        startsAt: Date | null;
        expiresAt: Date | null;
        maxTotalUses: number | null;
        maxUsesPerUser: number;
        singleUse: boolean;
        scope: CouponScope;
        assignedUserEmail: string | null;
        minPurchaseAmountNum: number;
        minPurchaseCurrency: string;
        isActive: boolean;
        stackableWithOtherOffers: boolean;
      };
    }
  | { valid: false; errorAr: string; errorEn: string } {
  const code = normalizeCouponCode(input.code);
  if (!code) {
    return {
      valid: false,
      errorAr: 'يرجى إدخال كود الخصم.',
      errorEn: 'Coupon code is required.',
    };
  }
  if (!isValidCouponCodeFormat(code)) {
    return {
      valid: false,
      errorAr: 'كود الخصم يجب أن يتكون من 3 إلى 32 حرفاً إنجليزياً أو أرقاماً (يُسمح بـ - و _).',
      errorEn: 'Coupon code must be 3–32 uppercase letters, digits, hyphens, or underscores.',
    };
  }

  const name = String(input.name || '').trim() || code;
  if (name.length > 120) {
    return {
      valid: false,
      errorAr: 'اسم الكود طويل جداً (الحد الأقصى 120 حرفاً).',
      errorEn: 'Coupon name cannot exceed 120 characters.',
    };
  }

  const discountType: CouponDiscountType =
    input.discountType === 'fixed' ? 'fixed' : 'percentage';
  const discountValueNum = Number(input.discountValue);
  if (!Number.isFinite(discountValueNum) || discountValueNum <= 0) {
    return {
      valid: false,
      errorAr: 'قيمة الخصم يجب أن تكون أكبر من صفر.',
      errorEn: 'Discount value must be greater than zero.',
    };
  }
  if (discountType === 'percentage' && discountValueNum > 100) {
    return {
      valid: false,
      errorAr: 'نسبة الخصم لا يمكن أن تتجاوز 100%.',
      errorEn: 'Percentage discount cannot exceed 100%.',
    };
  }
  if (discountType === 'fixed' && discountValueNum > 100_000_000) {
    return {
      valid: false,
      errorAr: 'قيمة الخصم الثابتة تتجاوز الحد المسموح.',
      errorEn: 'Fixed discount amount exceeds allowed maximum.',
    };
  }

  const discountCurrency = String(input.discountCurrency || 'USD')
    .trim()
    .toUpperCase();
  if (!/^[A-Z]{3}$/.test(discountCurrency)) {
    return {
      valid: false,
      errorAr: 'رمز عملة الخصم غير صالح.',
      errorEn: 'Invalid discount currency code.',
    };
  }

  const applicablePlans = parseApplicablePlans(input.applicablePlans);

  const startsAt =
    input.startsAt !== undefined && input.startsAt !== null && input.startsAt !== ''
      ? parseOptionalDate(input.startsAt)
      : null;
  if (
    input.startsAt !== undefined &&
    input.startsAt !== null &&
    input.startsAt !== '' &&
    !startsAt
  ) {
    return {
      valid: false,
      errorAr: 'تاريخ بداية الكود غير صالح.',
      errorEn: 'Invalid start date.',
    };
  }

  const expiresAt =
    input.expiresAt !== undefined && input.expiresAt !== null && input.expiresAt !== ''
      ? parseOptionalDate(input.expiresAt)
      : null;
  if (
    input.expiresAt !== undefined &&
    input.expiresAt !== null &&
    input.expiresAt !== '' &&
    !expiresAt
  ) {
    return {
      valid: false,
      errorAr: 'تاريخ انتهاء الكود غير صالح.',
      errorEn: 'Invalid expiry date.',
    };
  }

  if (startsAt && expiresAt && expiresAt.getTime() <= startsAt.getTime()) {
    return {
      valid: false,
      errorAr: 'تاريخ الانتهاء يجب أن يكون بعد تاريخ البداية.',
      errorEn: 'Expiry date must be after start date.',
    };
  }

  let maxTotalUses: number | null = null;
  if (
    input.maxTotalUses !== undefined &&
    input.maxTotalUses !== null &&
    String(input.maxTotalUses) !== ''
  ) {
    const parsedMax = Number(input.maxTotalUses);
    if (!Number.isInteger(parsedMax) || parsedMax < 1) {
      return {
        valid: false,
        errorAr: 'الحد الأقصى للاستخدام العام يجب أن يكون عدداً صحيحاً موجباً.',
        errorEn: 'Global max uses must be a positive integer.',
      };
    }
    maxTotalUses = parsedMax;
  }

  const singleUse = Boolean(input.singleUse);
  const rawMaxPerUser =
    input.maxUsesPerUser === undefined || input.maxUsesPerUser === null
      ? 1
      : Number(input.maxUsesPerUser);
  if (!Number.isInteger(rawMaxPerUser) || rawMaxPerUser < 1) {
    return {
      valid: false,
      errorAr: 'الحد الأقصى للاستخدام لكل مستخدم يجب أن يكون 1 على الأقل.',
      errorEn: 'Max uses per user must be at least 1.',
    };
  }
  const maxUsesPerUser = singleUse ? 1 : rawMaxPerUser;

  const scope: CouponScope = input.scope === 'user' ? 'user' : 'public';
  const assignedUserEmail = input.assignedUserEmail
    ? String(input.assignedUserEmail).trim().toLowerCase()
    : null;
  if (scope === 'user' && (!assignedUserEmail || !assignedUserEmail.includes('@'))) {
    return {
      valid: false,
      errorAr: 'يرجى تحديد البريد الإلكتروني للمستخدم المخصص لهذا الكود.',
      errorEn: 'A valid user email is required for a user-targeted coupon.',
    };
  }

  const minPurchaseAmountNum =
    input.minPurchaseAmount === undefined ||
    input.minPurchaseAmount === null ||
    input.minPurchaseAmount === ''
      ? 0
      : Number(input.minPurchaseAmount);
  if (!Number.isFinite(minPurchaseAmountNum) || minPurchaseAmountNum < 0) {
    return {
      valid: false,
      errorAr: 'الحد الأدنى للشراء لا يمكن أن يكون سالباً.',
      errorEn: 'Minimum purchase amount cannot be negative.',
    };
  }

  const minPurchaseCurrency = String(input.minPurchaseCurrency || 'USD')
    .trim()
    .toUpperCase();
  if (!/^[A-Z]{3}$/.test(minPurchaseCurrency)) {
    return {
      valid: false,
      errorAr: 'رمز عملة الحد الأدنى غير صالح.',
      errorEn: 'Invalid minimum purchase currency code.',
    };
  }

  const discountValueStr =
    discountType === 'percentage'
      ? Number(discountValueNum.toFixed(2)).toString()
      : Number(discountValueNum.toFixed(2)).toString();

  return {
    valid: true,
    normalized: {
      code,
      name,
      discountType,
      discountValueNum,
      discountValueStr,
      discountCurrency: discountType === 'fixed' ? discountCurrency : 'USD',
      applicablePlans,
      startsAt,
      expiresAt,
      maxTotalUses,
      maxUsesPerUser,
      singleUse,
      scope,
      assignedUserEmail: scope === 'user' ? assignedUserEmail : null,
      minPurchaseAmountNum,
      minPurchaseCurrency,
      isActive: input.isActive !== undefined ? Boolean(input.isActive) : true,
      stackableWithOtherOffers: Boolean(input.stackableWithOtherOffers),
    },
  };
}

export function computeCouponDiscountUsdCents(params: {
  discountType: string;
  discountValue: string | number;
  discountCurrencyRatePerUsd: number;
  originalUsdCents: number;
}): CouponDiscountComputation {
  const original = Math.max(0, Math.round(params.originalUsdCents));
  if (original <= 0) {
    return { originalUsdCents: 0, discountUsdCents: 0, finalUsdCents: 0 };
  }

  const value = Number(params.discountValue);
  if (!Number.isFinite(value) || value <= 0) {
    return { originalUsdCents: original, discountUsdCents: 0, finalUsdCents: original };
  }

  let rawDiscountUsdCents = 0;
  if (params.discountType === 'percentage') {
    const clampedPct = Math.min(100, Math.max(0, value));
    rawDiscountUsdCents = Math.round((original * clampedPct) / 100);
  } else {
    const rate = params.discountCurrencyRatePerUsd;
    if (!Number.isFinite(rate) || rate <= 0) {
      return { originalUsdCents: original, discountUsdCents: 0, finalUsdCents: original };
    }
    rawDiscountUsdCents = Math.round((value / rate) * 100);
  }

  // Strictly clamp discount so it NEVER exceeds original price and NEVER produces a negative total!
  const discountUsdCents = Math.min(original, Math.max(0, rawDiscountUsdCents));
  const finalUsdCents = Math.max(0, original - discountUsdCents);

  return {
    originalUsdCents: original,
    discountUsdCents,
    finalUsdCents,
  };
}

export function evaluateCouponEligibility(params: {
  coupon: CouponRecordForEvaluation | null;
  userId: number;
  tierKey: PaidTierKey;
  originalUsdCents: number;
  discountUsdCents: number;
  totalSuccessfulUses: number;
  userSuccessfulUses: number;
  hasOtherOfferDiscount: boolean;
  now?: Date;
}): CouponEligibilityResult {
  const now = params.now ?? new Date();
  const coupon = params.coupon;

  if (!coupon) {
    return {
      eligible: false,
      reasonCode: 'NOT_FOUND',
      messageAr: 'كود الخصم غير موجود. يرجى التأكد من كتابة الكود بشكل صحيح.',
      messageEn: 'Coupon code not found. Please check the code and try again.',
    };
  }

  if (coupon.isDeleted) {
    return {
      eligible: false,
      reasonCode: 'DELETED',
      messageAr: 'كود الخصم لم يعد متاحاً.',
      messageEn: 'This coupon code is no longer available.',
    };
  }

  if (!coupon.isActive) {
    return {
      eligible: false,
      reasonCode: 'INACTIVE',
      messageAr: 'كود الخصم موقوف أو غير مفعّل حالياً.',
      messageEn: 'This coupon code is currently disabled.',
    };
  }

  const startsAt = parseOptionalDate(coupon.startsAt);
  if (startsAt && now.getTime() < startsAt.getTime()) {
    return {
      eligible: false,
      reasonCode: 'NOT_STARTED',
      messageAr: 'لم يبدأ وقت سريان كود الخصم بعد.',
      messageEn: 'This coupon code is not active yet.',
    };
  }

  const expiresAt = parseOptionalDate(coupon.expiresAt);
  if (expiresAt && now.getTime() > expiresAt.getTime()) {
    return {
      eligible: false,
      reasonCode: 'EXPIRED',
      messageAr: 'انتهت صلاحية كود الخصم.',
      messageEn: 'This coupon code has expired.',
    };
  }

  if (coupon.scope === 'user' && coupon.assignedUserId !== params.userId) {
    return {
      eligible: false,
      reasonCode: 'NOT_ASSIGNED_TO_USER',
      messageAr: 'هذا الكود مخصّص لحساب مستخدم آخر ولا يمكن استخدامه في حسابك.',
      messageEn: 'This coupon code is assigned to another account and cannot be used here.',
    };
  }

  const applicablePlans = parseApplicablePlans(coupon.applicablePlansJson);
  if (!isPlanEligibleForCoupon(applicablePlans, params.tierKey)) {
    const allowedLabels = applicablePlans
      .map((p) => p.toUpperCase())
      .join(' / ');
    return {
      eligible: false,
      reasonCode: 'PLAN_NOT_ELIGIBLE',
      messageAr: `كود الخصم غير صالح لباقة ${params.tierKey.toUpperCase()}. الكود مخصّص لباقات: ${allowedLabels}.`,
      messageEn: `This coupon is not valid for ${params.tierKey.toUpperCase()}. Eligible plans: ${allowedLabels}.`,
    };
  }

  if (coupon.maxTotalUses !== null && params.totalSuccessfulUses >= coupon.maxTotalUses) {
    return {
      eligible: false,
      reasonCode: 'MAX_TOTAL_USES_REACHED',
      messageAr: 'تم استنفاد العدد الأقصى لاستخدام هذا الكود.',
      messageEn: 'This coupon has reached its maximum total redemption limit.',
    };
  }

  const effectivePerUserLimit = coupon.singleUse ? 1 : Math.max(1, coupon.maxUsesPerUser || 1);
  if (params.userSuccessfulUses >= effectivePerUserLimit) {
    return {
      eligible: false,
      reasonCode: 'MAX_USER_USES_REACHED',
      messageAr: 'لقد استخدمت هذا الكود بالفعل بالحد الأقصى المسموح لحسابك.',
      messageEn: 'You have already reached the usage limit for this coupon.',
    };
  }

  if (coupon.minPurchaseUsdCents > 0 && params.originalUsdCents < coupon.minPurchaseUsdCents) {
    const minUsd = (coupon.minPurchaseUsdCents / 100).toFixed(2);
    return {
      eligible: false,
      reasonCode: 'MIN_PURCHASE_NOT_MET',
      messageAr: `الحد الأدنى لتطبيق هذا الكود هو $${minUsd} USD.`,
      messageEn: `Minimum subscription amount of $${minUsd} USD is required for this coupon.`,
    };
  }

  if (params.hasOtherOfferDiscount && !coupon.stackableWithOtherOffers) {
    return {
      eligible: false,
      reasonCode: 'NOT_STACKABLE',
      messageAr: 'لا يمكن دمج هذا الكود مع خصومات أو عروض أخرى نشطة على هذه الباقة.',
      messageEn: 'This coupon cannot be combined with other active offers on this plan.',
    };
  }

  if (params.discountUsdCents <= 0) {
    return {
      eligible: false,
      reasonCode: 'ZERO_DISCOUNT',
      messageAr: 'لا ينتج عن هذا الكود خصم صالح للباقة المختارة.',
      messageEn: 'This coupon does not yield a valid discount for the selected plan.',
    };
  }

  return {
    eligible: true,
    applicablePlans,
    effectivePerUserLimit,
  };
}

export function deriveCouponStatus(
  coupon: Pick<
    CouponRecordForEvaluation,
    'isDeleted' | 'isActive' | 'startsAt' | 'expiresAt' | 'maxTotalUses' | 'usedCount'
  >,
  now: Date = new Date()
): CouponStatus {
  if (coupon.isDeleted) return 'deleted';
  if (!coupon.isActive) return 'disabled';
  const expiresAt = parseOptionalDate(coupon.expiresAt);
  if (expiresAt && now.getTime() > expiresAt.getTime()) return 'expired';
  const startsAt = parseOptionalDate(coupon.startsAt);
  if (startsAt && now.getTime() < startsAt.getTime()) return 'scheduled';
  if (coupon.maxTotalUses !== null && coupon.usedCount >= coupon.maxTotalUses) return 'exhausted';
  return 'active';
}

export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const trimmedLeading = raw.replace(/[\r\n]+/g, ' ');
  // Neutralize Excel / Google Sheets formula injection prefixes
  const neutralized = /^[=+\-@\t\r]/.test(trimmedLeading)
    ? `'${trimmedLeading}`
    : trimmedLeading;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildCouponsRedemptionsCsv(
  rows: Array<{
    redemptionId: number;
    couponCode: string;
    userName: string;
    userEmail: string;
    planName: string;
    tierKey: string;
    durationPreset: string;
    originalUsdCents: number;
    discountUsdCents: number;
    finalUsdCents: number;
    displayCurrency: string;
    originalDisplayAmount: string;
    discountDisplayAmount: string;
    finalDisplayAmount: string;
    status: string;
    paymentReference: string;
    createdAt: string;
  }>
): string {
  const headers = [
    'Redemption ID',
    'Coupon Code',
    'User Name',
    'User Email',
    'Plan',
    'Tier',
    'Duration',
    'Original (USD)',
    'Discount (USD)',
    'Final Paid (USD)',
    'Display Currency',
    'Original (Local)',
    'Discount (Local)',
    'Final Paid (Local)',
    'Status',
    'Payment Reference',
    'Redeemed At',
  ];

  const lines = [headers.map(sanitizeCsvCell).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.redemptionId,
        r.couponCode,
        r.userName,
        r.userEmail,
        r.planName,
        r.tierKey,
        r.durationPreset,
        (r.originalUsdCents / 100).toFixed(2),
        (r.discountUsdCents / 100).toFixed(2),
        (r.finalUsdCents / 100).toFixed(2),
        r.displayCurrency,
        r.originalDisplayAmount,
        r.discountDisplayAmount,
        r.finalDisplayAmount,
        r.status,
        r.paymentReference,
        r.createdAt,
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );
  }

  return '\uFEFF' + lines.join('\n');
}
