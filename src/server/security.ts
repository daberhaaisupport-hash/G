import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from '../db/index.ts';
import { adminLogs } from '../db/schema.ts';
import { SlidingWindowRateLimiter } from '../utils/platformLogic.ts';

const apiRateLimiter = new SlidingWindowRateLimiter(120, 60_000); // 120 req/min general
const aiRateLimiter = new SlidingWindowRateLimiter(30, 60_000); // 30 req/min AI endpoints
const authRateLimiter = new SlidingWindowRateLimiter(20, 60_000); // 20 req/min auth endpoints
const qrCreateRateLimiter = new SlidingWindowRateLimiter(15, 60_000); // 15 req/min QR generation
const qrPollRateLimiter = new SlidingWindowRateLimiter(60, 60_000); // 60 req/min QR polling
const qrActionRateLimiter = new SlidingWindowRateLimiter(25, 60_000); // 25 req/min QR inspect/approve/complete

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  next();
}

export function createRateLimitMiddleware(
  kind: 'api' | 'ai' | 'auth' | 'qr_create' | 'qr_poll' | 'qr_action'
) {
  const limiter =
    kind === 'ai'
      ? aiRateLimiter
      : kind === 'auth'
        ? authRateLimiter
        : kind === 'qr_create'
          ? qrCreateRateLimiter
          : kind === 'qr_poll'
            ? qrPollRateLimiter
            : kind === 'qr_action'
              ? qrActionRateLimiter
              : apiRateLimiter;
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${kind}:${getClientIp(req)}`;
    const result = limiter.check(key);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      return res.status(429).json({
        error: `تم تجاوز الحد المسموح للطلبات مؤقتاً. يرجى المحاولة بعد ${result.retryAfterSec} ثانية.`,
        code: 'RATE_LIMITED',
        retryAfterSec: result.retryAfterSec,
      });
    }
    return next();
  };
}

export async function logSecurityEvent(params: {
  actorUserId?: number | null;
  actorEmail?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  ipAddress?: string;
  severity?: 'info' | 'warning' | 'security';
  details?: string;
}): Promise<void> {
  try {
    await db.insert(adminLogs).values({
      actorUserId: params.actorUserId ?? null,
      actorEmail: params.actorEmail ?? null,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId ?? null,
      ipAddress: params.ipAddress ?? null,
      severity: params.severity ?? 'info',
      details: params.details ?? null,
    });
  } catch (err) {
    console.error('Failed to persist security audit log:', err);
  }
}
