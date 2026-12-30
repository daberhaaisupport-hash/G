import crypto from 'crypto';

export type CanonicalTierKey = 'free' | 'basic' | 'pro' | 'ultra';
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'cancelled' | 'expired' | 'refunded';

export const TIER_RANK: Record<CanonicalTierKey, number> = {
  free: 0,
  basic: 1,
  pro: 2,
  ultra: 3,
};

/**
 * Normalizes legacy or mixed-case tier keys into canonical FREE / BASIC / PRO / ULTRA keys.
 * Preserves backward compatibility with legacy 'advanced' (-> basic) and 'premium' (-> ultra) rows.
 */
export function normalizeTierKey(rawTier: string | null | undefined): CanonicalTierKey {
  const clean = (rawTier || '').trim().toLowerCase();
  if (clean === 'ultra' || clean === 'premium') return 'ultra';
  if (clean === 'pro') return 'pro';
  if (clean === 'basic' || clean === 'advanced') return 'basic';
  return 'free';
}

/**
 * Checks whether a user's effective tier satisfies a tool's minimum required tier.
 */
export function hasTierAccess(
  userTier: string | null | undefined,
  requiredMinTier: string | null | undefined
): boolean {
  const userRank = TIER_RANK[normalizeTierKey(userTier)];
  const requiredRank = TIER_RANK[normalizeTierKey(requiredMinTier)];
  return userRank >= requiredRank;
}

export interface SubscriptionEntitlementInput {
  fallbackPlanTier?: string | null;
  subscription?: {
    planTier: string;
    status: string;
    expiresAt: Date | string;
  } | null;
  now?: Date;
}

/**
 * Determines the effective active plan tier on the server.
 * Paid subscriptions MUST have status === 'active' and expiresAt > now;
 * suspended, cancelled, or expired subscriptions cleanly fall back to 'free'.
 */
export function resolveEffectivePlanTier(input: SubscriptionEntitlementInput): {
  effectiveTier: CanonicalTierKey;
  isExpiredPaidSubscription: boolean;
  isSuspendedSubscription: boolean;
} {
  const now = input.now ?? new Date();
  const sub = input.subscription;

  if (sub) {
    const subTier = normalizeTierKey(sub.planTier);
    const expiresAtDate = sub.expiresAt instanceof Date ? sub.expiresAt : new Date(sub.expiresAt);
    if (subTier === 'free') {
      return {
        effectiveTier: 'free',
        isExpiredPaidSubscription: false,
        isSuspendedSubscription: false,
      };
    }
    if (sub.status === 'suspended') {
      return {
        effectiveTier: 'free',
        isExpiredPaidSubscription: false,
        isSuspendedSubscription: true,
      };
    }
    if (
      sub.status === 'active' &&
      !Number.isNaN(expiresAtDate.getTime()) &&
      expiresAtDate.getTime() > now.getTime()
    ) {
      return {
        effectiveTier: subTier,
        isExpiredPaidSubscription: false,
        isSuspendedSubscription: false,
      };
    }
    return {
      effectiveTier: 'free',
      isExpiredPaidSubscription:
        sub.status === 'active' &&
        !Number.isNaN(expiresAtDate.getTime()) &&
        expiresAtDate.getTime() <= now.getTime(),
      isSuspendedSubscription: false,
    };
  }

  // If no explicit user_subscriptions record exists, honor admin-assigned tier if valid
  return {
    effectiveTier: normalizeTierKey(input.fallbackPlanTier),
    isExpiredPaidSubscription: false,
    isSuspendedSubscription: false,
  };
}

/**
 * Generates a cryptographically unique, URL-safe reference ID for a payment order.
 */
export function generateUniquePaymentReference(userId: number, planTier: CanonicalTierKey): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const randomHex = crypto.randomBytes(6).toString('hex').toUpperCase();
  return `DAB-${y}${m}${d}-${userId}-${planTier.toUpperCase()}-${randomHex}`;
}

/**
 * Maps Qi Card Gateway status strings into Dabberha AI's canonical payment statuses.
 */
export function normalizeQiCardStatus(rawStatus: string | null | undefined): PaymentStatus {
  const s = (rawStatus || '').trim().toUpperCase();
  if (['SUCCESS', 'SUCCEEDED', 'PAID', 'CAPTURED', 'COMPLETED', 'SETTLED', 'APPROVED'].includes(s)) {
    return 'paid';
  }
  if (['CANCELLED', 'CANCELED', 'VOIDED', 'USER_CANCELLED'].includes(s)) {
    return 'cancelled';
  }
  if (['EXPIRED', 'TIMEOUT', 'TIMED_OUT'].includes(s)) {
    return 'expired';
  }
  if (['REFUNDED', 'REVERSED', 'PARTIALLY_REFUNDED'].includes(s)) {
    return 'refunded';
  }
  if (['FAILED', 'DECLINED', 'REJECTED', 'ERROR', 'DENIED'].includes(s)) {
    return 'failed';
  }
  return 'pending';
}

/**
 * Computes new subscription start and expiration dates.
 * If renewing the SAME active tier with remaining time, extends seamlessly from currentExpiresAt.
 */
export function calculateSubscriptionPeriod(params: {
  currentPlanTier?: string | null;
  currentExpiresAt?: Date | string | null;
  newPlanTier: CanonicalTierKey;
  durationDays: number;
  now?: Date;
}): { startsAt: Date; expiresAt: Date } {
  const now = params.now ?? new Date();
  const safeDays = Math.max(1, Math.min(3650, Math.floor(params.durationDays || 30)));
  const msToAdd = safeDays * 24 * 60 * 60 * 1000;

  if (
    params.currentExpiresAt &&
    normalizeTierKey(params.currentPlanTier) === params.newPlanTier
  ) {
    const existingExpiry =
      params.currentExpiresAt instanceof Date
        ? params.currentExpiresAt
        : new Date(params.currentExpiresAt);
    if (!Number.isNaN(existingExpiry.getTime()) && existingExpiry.getTime() > now.getTime()) {
      return {
        startsAt: now,
        expiresAt: new Date(existingExpiry.getTime() + msToAdd),
      };
    }
  }

  return {
    startsAt: now,
    expiresAt: new Date(now.getTime() + msToAdd),
  };
}

/**
 * Verifies an RSA-SHA256 webhook signature (base64 or hex) using Qi Card's PEM public key.
 */
export function verifyQiCardRsaSignature(
  rawPayload: Buffer | string,
  signature: string,
  publicKeyPem: string
): boolean {
  try {
    const trimmedSig = signature.trim();
    const trimmedKey = publicKeyPem.trim().replace(/\\n/g, '\n');
    if (!trimmedSig || !trimmedKey) return false;

    const payloadBuf = Buffer.isBuffer(rawPayload) ? rawPayload : Buffer.from(rawPayload, 'utf8');

    const verifierBase64 = crypto.createVerify('RSA-SHA256');
    verifierBase64.update(payloadBuf);
    verifierBase64.end();
    if (verifierBase64.verify(trimmedKey, trimmedSig, 'base64')) {
      return true;
    }

    // Some gateways transmit hex-encoded RSA signatures
    if (/^[0-9a-fA-F]+$/.test(trimmedSig) && trimmedSig.length % 2 === 0) {
      const verifierHex = crypto.createVerify('RSA-SHA256');
      verifierHex.update(payloadBuf);
      verifierHex.end();
      if (verifierHex.verify(trimmedKey, trimmedSig, 'hex')) {
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
}

/**
 * Timing-safe HMAC-SHA256 verification for gateways/webhooks configured with a shared webhook secret.
 */
export function verifyHmacSha256Signature(
  rawPayload: Buffer | string,
  signature: string,
  secret: string
): boolean {
  try {
    const cleanSig = signature.trim().replace(/^sha256=/i, '');
    if (!cleanSig || !secret.trim()) return false;
    const payloadBuf = Buffer.isBuffer(rawPayload) ? rawPayload : Buffer.from(rawPayload, 'utf8');
    const expectedHex = crypto.createHmac('sha256', secret.trim()).update(payloadBuf).digest('hex');
    const expectedBase64 = crypto.createHmac('sha256', secret.trim()).update(payloadBuf).digest('base64');

    const sigBuf = Buffer.from(cleanSig, 'utf8');
    const hexBuf = Buffer.from(expectedHex, 'utf8');
    if (sigBuf.length === hexBuf.length && crypto.timingSafeEqual(sigBuf, hexBuf)) {
      return true;
    }
    const b64Buf = Buffer.from(expectedBase64, 'utf8');
    if (sigBuf.length === b64Buf.length && crypto.timingSafeEqual(sigBuf, b64Buf)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Validates that the configured Qi Card API base URL is a legitimate public HTTPS URL
 * (prevents SSRF to localhost, loopback, or private RFC1918 networks).
 */
export function validateQiCardBaseUrl(rawUrl: string | null | undefined): {
  valid: boolean;
  normalizedUrl?: string;
  host?: string;
} {
  if (!rawUrl || !rawUrl.trim()) return { valid: false };
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return { valid: false };
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return { valid: false };
    }
    return {
      valid: true,
      normalizedUrl: parsed.origin + parsed.pathname.replace(/\/+$/, ''),
      host,
    };
  } catch {
    return { valid: false };
  }
}

/**
 * Escapes a CSV cell safely and mitigates spreadsheet formula injection (=, +, -, @, tab, CR).
 */
export function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
