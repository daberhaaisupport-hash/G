import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { sessions, users, userSettings } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  ANDROID_TV_CLIENT_HEADER,
  isAndroidTvServerRequest,
  isIosAppWebViewRequest,
  resolveSessionCookieAttributes,
} from '../utils/androidTvAuthLogic.ts';
import { OTP_SESSION_COOKIE_NAME, parseCookieHeader } from '../utils/otpAuthLogic.ts';
import { getInitialAdminEmail } from './bootstrap.ts';
import { getClientIp, hashToken, logSecurityEvent } from './security.ts';

export type DbUser = typeof users.$inferSelect;

export interface AuthRequest extends Request {
  dbUser?: DbUser;
  authMode?: 'firebase' | 'session' | 'cookie';
}

export function isSecureHttpRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

export function extractSessionCookieToken(req: Request): string | null {
  const cookies = parseCookieHeader(req.headers.cookie);
  const val = cookies[OTP_SESSION_COOKIE_NAME];
  return val && val.trim().length >= 32 ? val.trim() : null;
}

function isAndroidApkWebViewRequest(req: Request): boolean {
  const ua = String(req.headers['user-agent'] || '');
  return /DaberhaAndroidApp\//i.test(ua);
}

function isAndroidTvRequest(req: Request): boolean {
  return isAndroidTvServerRequest(
    String(req.headers['user-agent'] || ''),
    req.headers[ANDROID_TV_CLIENT_HEADER]
  );
}

function isIosAppRequest(req: Request): boolean {
  return isIosAppWebViewRequest(String(req.headers['user-agent'] || ''));
}

export function setSessionCookie(
  req: Request,
  res: Response,
  rawToken: string,
  maxAgeSeconds: number
): void {
  const secure = isSecureHttpRequest(req);
  const isApkWebView = isAndroidApkWebViewRequest(req);
  const isAndroidTv = isAndroidTvRequest(req);
  const isIosAppWebView = isIosAppRequest(req);
  const policy = resolveSessionCookieAttributes({
    secure,
    isApkWebView,
    isAndroidTv,
    isIosAppWebView,
  });
  const safeMaxAge = Math.max(60, Math.floor(maxAgeSeconds));
  const parts = [
    `${OTP_SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    `Max-Age=${safeMaxAge}`,
    'HttpOnly',
  ];
  if (policy.secure) {
    parts.push('Secure');
  }
  parts.push(`SameSite=${policy.sameSite}`);
  if (policy.partitioned) {
    parts.push('Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isSecureHttpRequest(req);
  const isApkWebView = isAndroidApkWebViewRequest(req);
  const isAndroidTv = isAndroidTvRequest(req);
  const isIosAppWebView = isIosAppRequest(req);
  const policy = resolveSessionCookieAttributes({
    secure,
    isApkWebView,
    isAndroidTv,
    isIosAppWebView,
  });
  const baseParts = [
    `${OTP_SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
  ];
  const primaryParts = [...baseParts];
  if (policy.secure) {
    primaryParts.push('Secure');
  }
  primaryParts.push(`SameSite=${policy.sameSite}`);
  if (policy.partitioned) {
    primaryParts.push('Partitioned');
  }
  res.append('Set-Cookie', primaryParts.join('; '));

  // On Android TV or iOS WKWebView HTTPS, also clear any legacy Partitioned cookie left from earlier sessions
  if ((isAndroidTv || isIosAppWebView) && secure) {
    res.append(
      'Set-Cookie',
      [...baseParts, 'Secure', 'SameSite=None', 'Partitioned'].join('; ')
    );
  }
}

function isStateChangingMethod(method: string): boolean {
  const m = method.toUpperCase();
  return m === 'POST' || m === 'PUT' || m === 'PATCH' || m === 'DELETE';
}

function passesCookieCsrfCheck(req: Request): boolean {
  // Custom header set by fetch clients (browsers block cross-site custom headers without CORS preflight)
  const xrw = String(req.headers['x-requested-with'] || '').trim();
  if (xrw.toLowerCase() === 'xmlhttprequest') {
    return true;
  }

  // Fallback: verify same-origin Origin or Referer host
  const host = (req.get('host') || '').trim().toLowerCase();
  if (!host) return false;
  const originHeader = req.headers.origin || req.headers.referer;
  if (typeof originHeader === 'string' && originHeader.length > 0) {
    try {
      const parsed = new URL(originHeader);
      if (parsed.host.toLowerCase() === host) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

export async function upsertFirebaseUser(
  uid: string,
  email: string,
  displayName?: string | null,
  avatarUrl?: string | null,
  emailVerified?: boolean
): Promise<DbUser> {
  const normalizedEmail = email.trim().toLowerCase();
  const isInitialAdmin = normalizedEmail === getInitialAdminEmail();
  const fallbackName = displayName?.trim() || normalizedEmail.split('@')[0] || 'مستخدم دبّرها';

  try {
    const existingByEmail = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existingByEmail.length > 0) {
      const existing = existingByEmail[0];
      const updated = await db
        .update(users)
        .set({
          uid,
          emailVerified: existing.emailVerified || Boolean(emailVerified),
          avatarUrl: existing.avatarUrl || avatarUrl || null,
          role: isInitialAdmin ? 'admin' : existing.role,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.id))
        .returning();
      return updated[0];
    }

    const inserted = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        displayName: fallbackName,
        avatarUrl: avatarUrl || null,
        role: isInitialAdmin ? 'admin' : 'user',
        planTier: 'free',
        isActive: true,
        emailVerified: Boolean(emailVerified),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          updatedAt: new Date(),
        },
      })
      .returning();

    const userRecord = inserted[0];

    await db
      .insert(userSettings)
      .values({
        userId: userRecord.id,
        preferredLanguage: 'ar',
        preferredDialect: 'iraqi',
        notificationsEnabled: true,
      })
      .onConflictDoNothing({ target: userSettings.userId });

    return userRecord;
  } catch (error) {
    console.error('Database error upserting Firebase user:', error);
    throw new Error('تعذّر مزامنة بيانات الحساب مع قاعدة البيانات.', { cause: error });
  }
}

async function lookupSessionUser(rawToken: string): Promise<DbUser | null> {
  try {
    const tokenHash = hashToken(rawToken);
    const now = new Date();
    const rows = await db
      .select({ user: users })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
      .limit(1);

    return rows.length > 0 ? rows[0].user : null;
  } catch (err) {
    console.error('Session lookup error:', err);
    return null;
  }
}

async function resolveUserFromRequest(req: AuthRequest): Promise<DbUser | null> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      // 1. Check PostgreSQL opaque session token first
      const sessionUser = await lookupSessionUser(token);
      if (sessionUser) {
        req.authMode = 'session';
        return sessionUser;
      }

      // 2. Fallback to Firebase ID Token verification
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        if (decoded.email) {
          const syncedUser = await upsertFirebaseUser(
            decoded.uid,
            decoded.email,
            decoded.name,
            decoded.picture,
            decoded.email_verified
          );
          req.authMode = 'firebase';
          return syncedUser;
        }
      } catch {
        // Fall through to check HttpOnly session cookie
      }
    }
  }

  // 3. Check persistent HttpOnly session cookie (survives page reloads & browser restarts)
  const cookieToken = extractSessionCookieToken(req);
  if (cookieToken) {
    const cookieUser = await lookupSessionUser(cookieToken);
    if (cookieUser) {
      req.authMode = 'cookie';
      return cookieUser;
    }
  }

  return null;
}

export async function optionalAuth(req: AuthRequest, _res: Response, next: NextFunction) {
  try {
    const user = await resolveUserFromRequest(req);
    if (user && user.isActive) {
      req.dbUser = user;
    }
  } catch (err) {
    console.error('optionalAuth error:', err);
  }
  return next();
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const user = await resolveUserFromRequest(req);
    if (!user) {
      return res.status(401).json({ error: 'يرجى تسجيل الدخول للمتابعة.', code: 'AUTH_REQUIRED' });
    }
    if (req.authMode === 'cookie' && isStateChangingMethod(req.method) && !passesCookieCsrfCheck(req)) {
      return res.status(403).json({
        error: 'تم رفض الطلب لأسباب أمنية (التحقق من مصدر الطلب). يرجى تحديث الصفحة والمحاولة مجدداً.',
      });
    }
    if (!user.isActive) {
      return res.status(403).json({ error: 'تم تعليق هذا الحساب من قِبل الإدارة. تواصل مع الدعم الفني.' });
    }
    req.dbUser = user;
    return next();
  } catch (err) {
    console.error('requireAuth error:', err);
    return res.status(401).json({ error: 'جلسة الدخول غير صالحة أو منتهية.', code: 'AUTH_REQUIRED' });
  }
}

export async function requireAuthForAi(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const user = await resolveUserFromRequest(req);
    if (!user) {
      return res.status(401).json({
        error: 'سجّل الدخول حتى تتمكن من استخدام الذكاء الاصطناعي.',
        code: 'AUTH_REQUIRED',
      });
    }
    if (req.authMode === 'cookie' && isStateChangingMethod(req.method) && !passesCookieCsrfCheck(req)) {
      return res.status(403).json({
        error: 'تم رفض الطلب لأسباب أمنية (التحقق من مصدر الطلب). يرجى تحديث الصفحة والمحاولة مجدداً.',
        code: 'CSRF_CHECK_FAILED',
      });
    }
    if (!user.isActive) {
      return res.status(403).json({
        error: 'تم تعليق هذا الحساب من قِبل الإدارة. تواصل مع الدعم الفني.',
        code: 'ACCOUNT_SUSPENDED',
      });
    }
    req.dbUser = user;
    return next();
  } catch (err) {
    console.error('requireAuthForAi error:', err);
    return res.status(401).json({
      error: 'سجّل الدخول حتى تتمكن من استخدام الذكاء الاصطناعي.',
      code: 'AUTH_REQUIRED',
    });
  }
}

export async function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.dbUser) {
    return res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
  }
  if (req.dbUser.role !== 'admin') {
    await logSecurityEvent({
      actorUserId: req.dbUser.id,
      actorEmail: req.dbUser.email,
      action: 'UNAUTHORIZED_ADMIN_ACCESS_ATTEMPT',
      targetType: 'admin_panel',
      ipAddress: getClientIp(req),
      severity: 'security',
      details: `محاولة وصول غير مصرح بها إلى ${req.originalUrl}`,
    });
    return res.status(403).json({ error: 'غير مصرح لك بالوصول إلى لوحة الإدارة.' });
  }
  return next();
}

