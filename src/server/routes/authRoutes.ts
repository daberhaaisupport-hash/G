import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { and, eq, gte, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  authOtpChallenges,
  sessions,
  siteSettings,
  usageLogs,
  userNotifications,
  users,
  userSettings,
} from '../../db/schema.ts';
import {
  evaluateOtpChallengeState,
  isValidSixDigitOtp,
  maskEmailAddress,
  normalizeOtpInput,
} from '../../utils/otpAuthLogic.ts';
import { isSafeHttpUrl, validateRegistrationInput } from '../../utils/platformLogic.ts';
import {
  canActivateThemeChoice,
  getGtaCampaignStatus,
  resolveEffectiveTheme,
} from '../../utils/themeCampaignLogic.ts';
import {
  clearSessionCookie,
  extractSessionCookieToken,
  optionalAuth,
  requireAuth,
  setSessionCookie,
  type AuthRequest,
} from '../authMiddleware.ts';
import { ensurePlatformSeeded, getInitialAdminEmail } from '../bootstrap.ts';
import {
  generateOtpSalt,
  generateSixDigitOtp,
  getOtpEmailServiceStatus,
  getOtpPolicySettings,
  hashOtpCode,
  recordOtpDeliveryEvent,
  sendOtpLoginEmail,
  verifyOtpCodeHash,
} from '../otpEmailService.ts';
import { SUBSCRIPTION_EXPIRED_MESSAGE_AR } from '../../utils/modelAccessPolicy.ts';
import { consumeMobileAuthBridgeCode, issueMobileAuthBridgeCode } from '../mobileAuthBridge.ts';
import {
  completeQrLoginChallenge,
  createQrLoginChallenge,
  decideQrLoginChallenge,
  inspectQrLoginChallenge,
  pollQrLoginChallenge,
} from '../qrQuickLoginService.ts';
import { parseRequestingDeviceMetadata } from '../../utils/qrQuickLoginLogic.ts';
import { ANDROID_TV_CLIENT_HEADER } from '../../utils/androidTvAuthLogic.ts';
import { getUserEffectiveEntitlement } from '../payments/subscriptionService.ts';
import {
  clearSuspicionForIp,
  getPublicHumanVerificationConfig,
  isIpCurrentlySuspicious,
  recordAuthFailureForSuspicion,
  verifyExpressAuthHumanRequest,
} from '../humanVerificationService.ts';
import {
  createRateLimitMiddleware,
  generateOpaqueToken,
  getClientIp,
  hashToken,
  logSecurityEvent,
} from '../security.ts';

export const authRouter = Router();

// GET /api/auth/human-verification/config — Public Turnstile configuration (NEVER exposes Secret Key)
authRouter.get('/human-verification/config', async (req, res) => {
  try {
    await ensurePlatformSeeded();
    const config = await getPublicHumanVerificationConfig();
    const suspicious = isIpCurrentlySuspicious(getClientIp(req));
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    return res.json({
      ...config,
      suspicious,
    });
  } catch (err) {
    console.error('GET /api/auth/human-verification/config error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل إعدادات التحقق البشري.' });
  }
});

const authLimit = createRateLimitMiddleware('auth');
const qrCreateLimit = createRateLimitMiddleware('qr_create');
const qrPollLimit = createRateLimitMiddleware('qr_poll');
const qrActionLimit = createRateLimitMiddleware('qr_action');

function sanitizeUser(user: typeof users.$inferSelect) {
  return {
    id: user.id,
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    bio: user.bio,
    role: user.role,
    planTier: user.planTier,
    isActive: user.isActive,
    emailVerified: user.emailVerified,
    hasPassword: Boolean(user.passwordHash),
    createdAt: user.createdAt,
  };
}

async function createSessionForUser(
  userId: number,
  durationDays?: number
): Promise<{ rawToken: string; maxAgeSeconds: number; expiresAt: Date }> {
  const policy = durationDays ? null : await getOtpPolicySettings();
  const days = durationDays ?? policy?.sessionDurationDays ?? 30;
  const maxAgeSeconds = days * 24 * 60 * 60;
  const rawToken = generateOpaqueToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + maxAgeSeconds * 1000);
  await db.insert(sessions).values({
    tokenHash,
    userId,
    expiresAt,
  });
  return { rawToken, maxAgeSeconds, expiresAt };
}

async function issueOtpChallengeForUser(params: {
  user: typeof users.$inferSelect;
  ipAddress: string;
  userAgent: string;
  eventType: 'send' | 'resend';
  purpose?: 'login' | 'register';
}) {
  const policy = await getOtpPolicySettings();
  const emailStatus = getOtpEmailServiceStatus();

  if (!emailStatus.configured) {
    await recordOtpDeliveryEvent({
      userId: params.user.id,
      recipientEmail: params.user.email,
      eventType: 'config_error',
      status: 'not_configured',
      provider: emailStatus.provider,
      errorMessage: `Gmail SMTP not configured. Missing secrets: ${emailStatus.missingEnvVars.join(', ')}`,
      ipAddress: params.ipAddress,
    });
    return {
      ok: false as const,
      httpStatus: 503,
      code: 'email_service_not_configured',
      error:
        emailStatus.setupHintAr ||
        'تعذّر إرسال رمز التحقق لأن إعدادات Gmail SMTP غير مكتملة على الخادم حالياً.',
    };
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + policy.expiryMinutes * 60 * 1000);
  const resendAvailableAt = new Date(now.getTime() + policy.resendCooldownSeconds * 1000);

  // Invalidate any previous unused challenges for this user so old codes stop working immediately
  await db
    .update(authOtpChallenges)
    .set({ invalidatedAt: now })
    .where(
      and(
        eq(authOtpChallenges.userId, params.user.id),
        isNull(authOtpChallenges.usedAt),
        isNull(authOtpChallenges.invalidatedAt)
      )
    );

  const otpCode = generateSixDigitOtp();
  const otpSalt = generateOtpSalt();
  const otpHash = hashOtpCode(otpCode, otpSalt);
  const challengeToken = generateOpaqueToken();
  const challengeTokenHash = hashToken(challengeToken);

  const [createdChallenge] = await db
    .insert(authOtpChallenges)
    .values({
      userId: params.user.id,
      email: params.user.email,
      challengeTokenHash,
      otpSalt,
      otpHash,
      attempts: 0,
      maxAttempts: policy.maxAttempts,
      expiresAt,
      resendAvailableAt,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent.slice(0, 240),
    })
    .returning({ id: authOtpChallenges.id });

  const delivery = await sendOtpLoginEmail({
    toEmail: params.user.email,
    displayName: params.user.displayName,
    code: otpCode,
    expiryMinutes: policy.expiryMinutes,
    purpose: params.purpose,
  });

  if (!delivery.sent) {
    // Invalidate the challenge immediately so it cannot linger unused after a failed send
    await db
      .update(authOtpChallenges)
      .set({ invalidatedAt: new Date() })
      .where(eq(authOtpChallenges.id, createdChallenge.id));

    await recordOtpDeliveryEvent({
      userId: params.user.id,
      recipientEmail: params.user.email,
      eventType: params.eventType,
      status: delivery.status,
      provider: delivery.provider,
      errorMessage: delivery.diagnosticError || 'Failed to deliver OTP email.',
      ipAddress: params.ipAddress,
    });

    return {
      ok: false as const,
      httpStatus: delivery.status === 'not_configured' ? 503 : 502,
      code: delivery.status === 'not_configured' ? 'email_service_not_configured' : 'email_delivery_failed',
      error:
        delivery.errorAr ||
        'تعذّر إرسال رمز التحقق إلى بريدك الإلكتروني حالياً. يرجى المحاولة لاحقاً.',
    };
  }

  await recordOtpDeliveryEvent({
    userId: params.user.id,
    recipientEmail: params.user.email,
    eventType: params.eventType,
    status: 'sent',
    provider: delivery.provider,
    ipAddress: params.ipAddress,
  });

  await logSecurityEvent({
    actorUserId: params.user.id,
    actorEmail: params.user.email,
    action: params.eventType === 'resend' ? 'OTP_LOGIN_RESENT' : 'OTP_LOGIN_CHALLENGE_SENT',
    targetType: 'auth_otp',
    targetId: String(createdChallenge.id),
    ipAddress: params.ipAddress,
    severity: 'info',
    details: `إرسال رمز تحقق عبر البريد (${delivery.provider}) · صلاحية ${policy.expiryMinutes} دقائق`,
  });

  return {
    ok: true as const,
    challenge: {
      challengeToken,
      purpose: params.purpose || 'login',
      maskedEmail: maskEmailAddress(params.user.email),
      expiresAt: expiresAt.toISOString(),
      expiresInSeconds: policy.expiryMinutes * 60,
      expiryMinutes: policy.expiryMinutes,
      resendAvailableAt: resendAvailableAt.toISOString(),
      resendCooldownSeconds: policy.resendCooldownSeconds,
      maxAttempts: policy.maxAttempts,
    },
  };
}

// POST /api/auth/register
authRouter.post('/register', authLimit, async (req, res) => {
  try {
    await ensurePlatformSeeded();

    // Respect admin setting for registrations
    const regSetting = await db
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.key, 'allow_registrations'))
      .limit(1);
    if (regSetting[0]?.value === 'false') {
      return res.status(403).json({ error: 'التسجيل الجديد متوقف مؤقتاً من قِبل إدارة المنصة.' });
    }

    const bodySchema = z.object({
      displayName: z.string(),
      email: z.string(),
      password: z.string(),
      turnstileToken: z.string().max(2048).optional(),
      honeypot: z.string().max(256).optional(),
      formRenderedAtMs: z.number().optional(),
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى تعبئة جميع الحقول المطلوبة بشكل صحيح.' });
    }

    const { displayName, email, password, turnstileToken, honeypot, formRenderedAtMs } = parsed.data;
    const validation = validateRegistrationInput(displayName, email, password);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errorAr });
    }

    // Server-side Cloudflare Turnstile + Honeypot + Rate-Limit verification (NEVER trust client alone)
    const humanCheck = await verifyExpressAuthHumanRequest({
      req,
      action: 'register',
      turnstileToken,
      honeypot,
      formRenderedAtMs,
      actorEmail: email.trim().toLowerCase(),
    });
    if (!humanCheck.ok) {
      if (humanCheck.retryAfterSec) {
        res.setHeader('Retry-After', String(humanCheck.retryAfterSec));
      }
      return res.status(humanCheck.httpStatus).json({
        error: humanCheck.errorAr,
        code: humanCheck.code,
        retryable: humanCheck.retryable,
        requiresHumanVerification: true,
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existingRows = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
    const existingUser = existingRows[0] || null;
    const policy = await getOtpPolicySettings();
    const ipAddress = getClientIp(req);

    // Check if an existing unverified local registration (with zero sessions) can be refreshed safely
    let reuseUnverifiedUser = false;
    if (existingUser) {
      if (existingUser.emailVerified || !existingUser.uid.startsWith('local_')) {
        return res.status(409).json({ error: 'هذا البريد الإلكتروني مسجّل بالفعل. جرّب تسجيل الدخول.' });
      }
      const existingSessions = await db
        .select({ id: sessions.id })
        .from(sessions)
        .where(eq(sessions.userId, existingUser.id))
        .limit(1);
      if (existingSessions.length > 0) {
        return res.status(409).json({ error: 'هذا البريد الإلكتروني مسجّل بالفعل. جرّب تسجيل الدخول.' });
      }
      reuseUnverifiedUser = true;
    }

    // When Email OTP is enabled, verify email service is configured BEFORE inserting any new user record
    if (policy.otpEnabled) {
      const emailStatus = getOtpEmailServiceStatus();
      if (!emailStatus.configured) {
        await recordOtpDeliveryEvent({
          userId: existingUser?.id ?? null,
          recipientEmail: normalizedEmail,
          eventType: 'config_error',
          status: 'not_configured',
          provider: emailStatus.provider,
          errorMessage: `Gmail SMTP not configured. Missing secrets: ${emailStatus.missingEnvVars.join(', ')}`,
          ipAddress,
        });
        return res.status(503).json({
          error:
            emailStatus.setupHintAr ||
            'تعذّر إرسال رمز التحقق لإنشاء الحساب لأن إعدادات Gmail SMTP غير مكتملة حالياً.',
          code: 'email_service_not_configured',
        });
      }
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const isInitialAdmin = normalizedEmail === getInitialAdminEmail();
    let user: typeof users.$inferSelect;
    let newlyInsertedUser = false;

    if (reuseUnverifiedUser && existingUser) {
      const [updated] = await db
        .update(users)
        .set({
          displayName: displayName.trim(),
          passwordHash,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existingUser.id))
        .returning();
      user = updated;
    } else {
      const localUid = `local_${crypto.randomUUID()}`;
      const inserted = await db
        .insert(users)
        .values({
          uid: localUid,
          email: normalizedEmail,
          passwordHash,
          displayName: displayName.trim(),
          role: isInitialAdmin ? 'admin' : 'user',
          planTier: 'free',
          isActive: true,
          emailVerified: false,
        })
        .returning();
      user = inserted[0];
      newlyInsertedUser = true;
    }

    await db
      .insert(userSettings)
      .values({
        userId: user.id,
        preferredLanguage: 'ar',
        preferredDialect: 'iraqi',
        notificationsEnabled: true,
      })
      .onConflictDoNothing({ target: userSettings.userId });

    // Standard Email OTP flow for registration — NEVER issue session/cookie until OTP is verified
    if (policy.otpEnabled) {
      const challengeResult = await issueOtpChallengeForUser({
        user,
        ipAddress,
        userAgent: String(req.headers['user-agent'] || ''),
        eventType: 'send',
        purpose: 'register',
      });

      if (!challengeResult.ok) {
        // Roll back newly inserted unverified account if OTP email failed to send
        if (newlyInsertedUser) {
          await db.delete(users).where(eq(users.id, user.id));
        }
        return res.status(challengeResult.httpStatus).json({
          error: challengeResult.error,
          code: challengeResult.code,
        });
      }

      await logSecurityEvent({
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'USER_REGISTRATION_OTP_SENT',
        targetType: 'user',
        targetId: String(user.id),
        ipAddress,
        severity: 'info',
        details: 'تسجيل حساب جديد بالبريد الإلكتروني — بانتظار تأكيد رمز OTP',
      });

      return res.status(201).json({
        requiresOtp: true,
        ...challengeResult.challenge,
        message: 'تم إرسال رمز التحقق إلى بريدك الإلكتروني لإكمال إنشاء حسابك.',
      });
    }

    // Direct registration only when Admin explicitly disabled OTP in security settings
    const session = await createSessionForUser(user.id, policy.sessionDurationDays);
    setSessionCookie(req, res, session.rawToken, session.maxAgeSeconds);

    await logSecurityEvent({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'USER_REGISTERED',
      targetType: 'user',
      targetId: String(user.id),
      ipAddress,
      severity: 'info',
      details: 'تسجيل حساب جديد بالبريد الإلكتروني',
    });

    return res.status(201).json({
      requiresOtp: false,
      token: session.rawToken,
      user: sanitizeUser(user),
      message: 'تم إنشاء حسابك بنجاح! أهلاً بك في دبّرها AI.',
    });
  } catch (error) {
    console.error('Register route error:', error);
    return res.status(500).json({ error: 'حدث خطأ أثناء إنشاء الحساب. يرجى المحاولة مجدداً.' });
  }
});

// POST /api/auth/login — Verifies email+password, then triggers Email OTP verification when enabled
authRouter.post('/login', authLimit, async (req, res) => {
  try {
    await ensurePlatformSeeded();
    const bodySchema = z.object({
      email: z.string().email(),
      password: z.string().min(1),
      turnstileToken: z.string().max(2048).optional(),
      honeypot: z.string().max(256).optional(),
      formRenderedAtMs: z.number().optional(),
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح وكلمة مرور صالحة.' });
    }

    const normalizedEmail = parsed.data.email.trim().toLowerCase();
    const clientIp = getClientIp(req);

    // Server-side Cloudflare Turnstile + Honeypot + Suspicious Auth escalation check
    const humanCheck = await verifyExpressAuthHumanRequest({
      req,
      action: 'login',
      turnstileToken: parsed.data.turnstileToken,
      honeypot: parsed.data.honeypot,
      formRenderedAtMs: parsed.data.formRenderedAtMs,
      actorEmail: normalizedEmail,
    });
    if (!humanCheck.ok) {
      if (humanCheck.retryAfterSec) {
        res.setHeader('Retry-After', String(humanCheck.retryAfterSec));
      }
      return res.status(humanCheck.httpStatus).json({
        error: humanCheck.errorAr,
        code: humanCheck.code,
        retryable: humanCheck.retryable,
        requiresHumanVerification: true,
        suspiciousEscalated: humanCheck.suspiciousEscalated,
      });
    }

    const found = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
    const user = found[0];

    if (!user || !user.passwordHash) {
      recordAuthFailureForSuspicion(clientIp);
      await logSecurityEvent({
        actorEmail: normalizedEmail,
        action: 'LOGIN_FAILED',
        targetType: 'auth',
        ipAddress: clientIp,
        severity: 'warning',
        details: 'بيانات دخول غير صحيحة أو حساب مرتبط بـ Google',
      });
      return res.status(401).json({
        error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة. إذا سجّلت عبر Google، استخدم زر الدخول بحساب Google.',
      });
    }

    if (!user.isActive) {
      return res.status(403).json({ error: 'هذا الحساب موقوف حالياً. تواصل مع مركز المساعدة.' });
    }

    const matches = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!matches) {
      recordAuthFailureForSuspicion(clientIp);
      await logSecurityEvent({
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'LOGIN_FAILED',
        targetType: 'auth',
        ipAddress: clientIp,
        severity: 'warning',
        details: 'كلمة مرور غير صحيحة',
      });
      return res.status(401).json({ error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' });
    }

    // Genuine user authenticated password successfully — clear IP suspicion flag
    clearSuspicionForIp(clientIp);
    const policy = await getOtpPolicySettings();

    // If Admin explicitly disabled 2FA/Email OTP, issue persistent session directly
    if (!policy.otpEnabled) {
      const session = await createSessionForUser(user.id, policy.sessionDurationDays);
      setSessionCookie(req, res, session.rawToken, session.maxAgeSeconds);
      return res.json({
        requiresOtp: false,
        token: session.rawToken,
        user: sanitizeUser(user),
      });
    }

    // Strict Email OTP path — NEVER issues session or cookie before OTP verification succeeds
    const ipAddress = getClientIp(req);
    const userAgent = String(req.headers['user-agent'] || '');
    const challengeResult = await issueOtpChallengeForUser({
      user,
      ipAddress,
      userAgent,
      eventType: 'send',
    });

    if (!challengeResult.ok) {
      return res.status(challengeResult.httpStatus).json({
        error: challengeResult.error,
        code: challengeResult.code,
      });
    }

    return res.json({
      requiresOtp: true,
      ...challengeResult.challenge,
      message: 'تم إرسال رمز التحقق إلى بريدك الإلكتروني. يرجى إدخاله لإكمال تسجيل الدخول.',
    });
  } catch (error) {
    console.error('Login route error:', error);
    return res.status(500).json({ error: 'تعذّر تسجيل الدخول حالياً. حاول مرة أخرى.' });
  }
});

// POST /api/auth/otp/verify — Verifies 6-digit OTP, marks single-use consumed, creates persistent HttpOnly session
authRouter.post('/otp/verify', authLimit, async (req, res) => {
  try {
    await ensurePlatformSeeded();
    const schema = z.object({
      challengeToken: z.string().min(20).max(200),
      code: z.string().min(1).max(20),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى إدخال رمز التحقق المكوّن من 6 أرقام.' });
    }

    const normalizedCode = normalizeOtpInput(parsed.data.code);
    if (!isValidSixDigitOtp(normalizedCode)) {
      return res.status(400).json({ error: 'رمز التحقق يجب أن يتكون من 6 أرقام صحيحة.' });
    }

    const tokenHash = hashToken(parsed.data.challengeToken.trim());
    const [challenge] = await db
      .select()
      .from(authOtpChallenges)
      .where(eq(authOtpChallenges.challengeTokenHash, tokenHash))
      .limit(1);

    if (!challenge) {
      return res.status(400).json({
        error: 'جلسة التحقق غير صالحة أو منتهية. يرجى العودة إلى تسجيل الدخول والمحاولة مجدداً.',
        code: 'invalid_challenge',
      });
    }

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, challenge.userId))
      .limit(1);

    if (!user || !user.isActive) {
      return res.status(403).json({
        error: 'تعذّر إكمال التحقق لأن الحساب غير نشط أو غير موجود.',
        code: 'account_inactive',
      });
    }

    const nowMs = Date.now();
    const canCheckHash =
      challenge.usedAt === null &&
      challenge.invalidatedAt === null &&
      nowMs <= challenge.expiresAt.getTime() &&
      challenge.attempts < challenge.maxAttempts;

    const codeMatched = canCheckHash
      ? verifyOtpCodeHash(normalizedCode, challenge.otpSalt, challenge.otpHash)
      : false;

    const evaluation = evaluateOtpChallengeState({
      usedAtMs: challenge.usedAt ? challenge.usedAt.getTime() : null,
      invalidatedAtMs: challenge.invalidatedAt ? challenge.invalidatedAt.getTime() : null,
      expiresAtMs: challenge.expiresAt.getTime(),
      nowMs,
      attempts: challenge.attempts,
      maxAttempts: challenge.maxAttempts,
      codeMatched,
    });

    const ipAddress = getClientIp(req);

    if (!evaluation.ok) {
      if (evaluation.status === 'mismatch') {
        await db
          .update(authOtpChallenges)
          .set({ attempts: sql`${authOtpChallenges.attempts} + 1` })
          .where(eq(authOtpChallenges.id, challenge.id));

        await recordOtpDeliveryEvent({
          userId: user.id,
          recipientEmail: user.email,
          eventType: evaluation.lockedNow ? 'blocked' : 'verify_failed',
          status: 'rejected',
          provider: 'none',
          errorMessage: evaluation.lockedNow
            ? 'Max OTP verification attempts exceeded.'
            : 'Invalid OTP code entered.',
          ipAddress,
        });
      } else {
        await recordOtpDeliveryEvent({
          userId: user.id,
          recipientEmail: user.email,
          eventType: evaluation.status === 'locked' ? 'blocked' : 'verify_failed',
          status: 'rejected',
          provider: 'none',
          errorMessage: `OTP challenge rejected (${evaluation.status}).`,
          ipAddress,
        });
      }

      return res.status(evaluation.httpStatus).json({
        error: evaluation.errorAr,
        code: evaluation.status,
        remainingAttempts: evaluation.remainingAttempts,
      });
    }

    // Atomically mark OTP challenge consumed (single-use race protection)
    const now = new Date();
    const consumed = await db
      .update(authOtpChallenges)
      .set({ usedAt: now })
      .where(
        and(
          eq(authOtpChallenges.id, challenge.id),
          isNull(authOtpChallenges.usedAt),
          isNull(authOtpChallenges.invalidatedAt)
        )
      )
      .returning({ id: authOtpChallenges.id });

    if (consumed.length === 0) {
      return res.status(400).json({
        error: 'تم استخدام رمز التحقق هذا مسبقاً ولا يمكن إعادة استخدامه.',
        code: 'reused',
      });
    }

    // Invalidate any other stray open challenges for this user
    await db
      .update(authOtpChallenges)
      .set({ invalidatedAt: now })
      .where(
        and(
          eq(authOtpChallenges.userId, user.id),
          isNull(authOtpChallenges.usedAt),
          isNull(authOtpChallenges.invalidatedAt)
        )
      );

    // Mark email verified once user proves ownership of inbox
    let verifiedUser = user;
    if (!user.emailVerified) {
      const [updated] = await db
        .update(users)
        .set({ emailVerified: true, updatedAt: now })
        .where(eq(users.id, user.id))
        .returning();
      if (updated) verifiedUser = updated;
    }

    // Create persistent server-side session + HttpOnly cookie
    const policy = await getOtpPolicySettings();
    const session = await createSessionForUser(verifiedUser.id, policy.sessionDurationDays);
    setSessionCookie(req, res, session.rawToken, session.maxAgeSeconds);

    await recordOtpDeliveryEvent({
      userId: verifiedUser.id,
      recipientEmail: verifiedUser.email,
      eventType: 'verify_success',
      status: 'verified',
      provider: 'none',
      ipAddress,
    });

    await logSecurityEvent({
      actorUserId: verifiedUser.id,
      actorEmail: verifiedUser.email,
      action: 'OTP_LOGIN_VERIFIED',
      targetType: 'auth_otp',
      targetId: String(challenge.id),
      ipAddress,
      severity: 'info',
      details: `تم التحقق بنجاح وإنشاء جلسة آمنة لمدة ${policy.sessionDurationDays} يوماً`,
    });

    return res.json({
      ok: true,
      token: session.rawToken,
      user: sanitizeUser(verifiedUser),
      sessionExpiresAt: session.expiresAt.toISOString(),
      message: 'تم التحقق من هويتك وتسجيل الدخول بنجاح!',
    });
  } catch (error) {
    console.error('OTP verify route error:', error);
    return res.status(500).json({ error: 'حدث خطأ أثناء التحقق من الرمز. يرجى المحاولة مجدداً.' });
  }
});

// POST /api/auth/otp/resend — Enforces cooldown, invalidates old OTP, issues & emails a fresh 6-digit code
authRouter.post('/otp/resend', authLimit, async (req, res) => {
  try {
    await ensurePlatformSeeded();
    const schema = z.object({
      challengeToken: z.string().min(20).max(200),
      turnstileToken: z.string().max(2048).optional(),
      honeypot: z.string().max(256).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'جلسة التحقق غير صالحة. يرجى إعادة تسجيل الدخول.' });
    }

    // Protect suspicious OTP resend requests without disrupting genuine users
    const resendIp = getClientIp(req);
    if (isIpCurrentlySuspicious(resendIp) || Boolean(parsed.data.honeypot)) {
      const suspiciousCheck = await verifyExpressAuthHumanRequest({
        req,
        action: 'suspicious_auth',
        turnstileToken: parsed.data.turnstileToken,
        honeypot: parsed.data.honeypot,
        forceSuspicious: true,
      });
      if (!suspiciousCheck.ok) {
        if (suspiciousCheck.retryAfterSec) {
          res.setHeader('Retry-After', String(suspiciousCheck.retryAfterSec));
        }
        return res.status(suspiciousCheck.httpStatus).json({
          error: suspiciousCheck.errorAr,
          code: suspiciousCheck.code,
          retryable: suspiciousCheck.retryable,
          requiresHumanVerification: true,
        });
      }
    }

    const tokenHash = hashToken(parsed.data.challengeToken.trim());
    const [challenge] = await db
      .select()
      .from(authOtpChallenges)
      .where(eq(authOtpChallenges.challengeTokenHash, tokenHash))
      .limit(1);

    if (!challenge) {
      return res.status(400).json({
        error: 'جلسة التحقق غير صالحة أو منتهية. يرجى العودة لتسجيل الدخول.',
        code: 'invalid_challenge',
      });
    }

    if (challenge.usedAt !== null) {
      return res.status(400).json({
        error: 'تم إكمال التحقق لهذه الجلسة بالفعل.',
        code: 'reused',
      });
    }

    if (challenge.invalidatedAt !== null) {
      return res.status(400).json({
        error: 'تم إصدار رمز أحدث بالفعل لهذه الجلسة. يرجى استخدام آخر رمز أو إعادة تسجيل الدخول.',
        code: 'invalidated',
      });
    }

    const nowMs = Date.now();
    const waitMs = challenge.resendAvailableAt.getTime() - nowMs;
    if (waitMs > 0) {
      const retryAfterSeconds = Math.ceil(waitMs / 1000);
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: `يرجى الانتظار ${retryAfterSeconds} ثانية قبل إعادة إرسال رمز التحقق.`,
        code: 'resend_cooldown',
        retryAfterSeconds,
      });
    }

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, challenge.userId))
      .limit(1);

    if (!user || !user.isActive) {
      return res.status(403).json({ error: 'تعذّر إعادة الإرسال لأن الحساب غير نشط.' });
    }

    const result = await issueOtpChallengeForUser({
      user,
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      eventType: 'resend',
      purpose: user.emailVerified ? 'login' : 'register',
    });

    if (!result.ok) {
      return res.status(result.httpStatus).json({
        error: result.error,
        code: result.code,
      });
    }

    return res.json({
      ok: true,
      ...result.challenge,
      message: 'تم إرسال رمز تحقق جديد إلى بريدك الإلكتروني، وتم إبطال الرمز السابق.',
    });
  } catch (error) {
    console.error('OTP resend route error:', error);
    return res.status(500).json({ error: 'تعذّر إعادة إرسال الرمز حالياً. يرجى المحاولة لاحقاً.' });
  }
});

// POST /api/auth/otp/status — Safely checks remaining validity/cooldown for an active challenge
authRouter.post('/otp/status', authLimit, async (req, res) => {
  try {
    const schema = z.object({
      challengeToken: z.string().min(20).max(200),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ active: false, status: 'invalid' });
    }

    const tokenHash = hashToken(parsed.data.challengeToken.trim());
    const [challenge] = await db
      .select()
      .from(authOtpChallenges)
      .where(eq(authOtpChallenges.challengeTokenHash, tokenHash))
      .limit(1);

    if (!challenge) {
      return res.status(404).json({ active: false, status: 'invalid' });
    }

    const nowMs = Date.now();
    let status: 'pending' | 'expired' | 'used' | 'invalidated' | 'locked' = 'pending';
    if (challenge.usedAt) status = 'used';
    else if (challenge.invalidatedAt) status = 'invalidated';
    else if (challenge.attempts >= challenge.maxAttempts) status = 'locked';
    else if (nowMs > challenge.expiresAt.getTime()) status = 'expired';

    return res.json({
      active: status === 'pending',
      status,
      maskedEmail: maskEmailAddress(challenge.email),
      expiresAt: challenge.expiresAt.toISOString(),
      resendAvailableAt: challenge.resendAvailableAt.toISOString(),
      remainingAttempts: Math.max(0, challenge.maxAttempts - challenge.attempts),
      maxAttempts: challenge.maxAttempts,
    });
  } catch (error) {
    console.error('OTP status route error:', error);
    return res.status(500).json({ active: false, status: 'error' });
  }
});

// POST /api/auth/google-sync (verifies Firebase ID token via requireAuth and issues persistent HttpOnly cookie)
authRouter.post('/google-sync', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const user = req.dbUser!;
    const session = await createSessionForUser(user.id);
    setSessionCookie(req, res, session.rawToken, session.maxAgeSeconds);
    return res.json({
      token: session.rawToken,
      user: sanitizeUser(user),
    });
  } catch (error) {
    console.error('Google sync error:', error);
    return res.status(500).json({ error: 'تعذّرت مزامنة حساب Google.' });
  }
});

// POST /api/auth/mobile-bridge/create — Mints a single-use 180s exchange code after external browser auth (Google / Email / Register / OTP)
authRouter.post('/mobile-bridge/create', authLimit, requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const user = req.dbUser!;
    const rawReturnTo = typeof req.body?.returnTo === 'string' ? req.body.returnTo : '/';
    const issued = await issueMobileAuthBridgeCode(user.id, rawReturnTo);
    await logSecurityEvent({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'MOBILE_AUTH_BRIDGE_CODE_ISSUED',
      targetType: 'auth',
      ipAddress: getClientIp(req),
      severity: 'info',
      details: 'إصدار رمز ربط جلسة مؤقت لمرة واحدة لتطبيق DABERHA Android APK.',
    });
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    return res.json({
      ok: true,
      code: issued.code,
      expiresInSec: issued.expiresInSec,
      returnTo: issued.returnTo,
    });
  } catch (error) {
    console.error('Mobile bridge create error:', error);
    return res.status(500).json({ error: 'تعذّر تجهيز ربط الجلسة لتطبيق Android.' });
  }
});

// POST /api/auth/mobile-bridge/exchange — Consumes single-use code inside Android WebView and sets persistent HttpOnly cookie
authRouter.post('/mobile-bridge/exchange', authLimit, async (req, res) => {
  try {
    await ensurePlatformSeeded();
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const consumed = await consumeMobileAuthBridgeCode(code);
    if (!consumed.ok) {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      return res.status(401).json({
        error: 'انتهت صلاحية رمز تسجيل الدخول المؤقت أو تم استخدامه مسبقاً. يرجى المحاولة مرة أخرى.',
        code: 'MOBILE_BRIDGE_INVALID',
      });
    }

    const [user] = await db.select().from(users).where(eq(users.id, consumed.userId)).limit(1);
    if (!user || !user.isActive) {
      return res.status(403).json({
        error: 'هذا الحساب غير متاح أو موقوف حالياً.',
        code: 'ACCOUNT_INACTIVE',
      });
    }

    const session = await createSessionForUser(user.id);
    setSessionCookie(req, res, session.rawToken, session.maxAgeSeconds);
    const payload = await buildUserProfilePayload(user);
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    return res.json({
      ...payload,
      token: session.rawToken,
      returnTo: consumed.returnTo,
    });
  } catch (error) {
    console.error('Mobile bridge exchange error:', error);
    return res.status(500).json({ error: 'تعذّر إتمام تسجيل الدخول في تطبيق Android.' });
  }
});

// ============================================================================
// DABERHA Quick Login (QR Code Authentication — Backup Login Method)
// ============================================================================

// POST /api/auth/qr/create — Generates a random 60s single-use QR login challenge for TV/Desktop/Mobile
authRouter.post('/qr/create', qrCreateLimit, async (req, res) => {
  try {
    await ensurePlatformSeeded();
    const userAgent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
    const clientHeader =
      typeof req.headers[ANDROID_TV_CLIENT_HEADER] === 'string'
        ? req.headers[ANDROID_TV_CLIENT_HEADER]
        : null;
    const ipAddress = getClientIp(req);
    const deviceSummary = parseRequestingDeviceMetadata(userAgent, clientHeader, ipAddress);

    const created = await createQrLoginChallenge(deviceSummary);
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    return res.json({
      ok: true,
      challengeId: created.challengeId,
      pollSecret: created.pollSecret,
      verifyCode: created.verifyCode,
      expiresAtMs: created.expiresAtMs,
      expiresInSec: created.expiresInSec,
      deviceSummary: created.deviceSummary,
    });
  } catch (error) {
    console.error('POST /api/auth/qr/create error:', error);
    return res.status(500).json({ error: 'تعذّر إنشاء رمز تسجيل الدخول السريع.' });
  }
});

// POST /api/auth/qr/poll — Target device polls status with private pollSecret (never inside QR)
authRouter.post('/qr/poll', qrPollLimit, async (req, res) => {
  try {
    const schema = z.object({
      challengeId: z.string().min(64).max(64),
      pollSecret: z.string().min(64).max(64),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      return res.status(400).json({ status: 'failed', code: 'QR_INVALID_FORMAT' });
    }

    const result = await pollQrLoginChallenge({
      rawChallengeId: parsed.data.challengeId,
      rawPollSecret: parsed.data.pollSecret,
    });

    res.setHeader('Cache-Control', 'no-store, max-age=0');
    if (!result.ok) {
      if (result.reason === 'rate_limited') {
        return res.status(429).json({ status: 'expired', code: 'QR_POLL_LIMIT' });
      }
      return res.status(401).json({ status: 'failed', code: 'QR_UNAUTHORIZED' });
    }

    return res.json({
      ok: true,
      status: result.status,
      remainingSec: result.remainingSec,
      ...(result.claimToken ? { claimToken: result.claimToken } : {}),
    });
  } catch (error) {
    console.error('POST /api/auth/qr/poll error:', error);
    return res.status(500).json({ status: 'failed', code: 'QR_SERVER_ERROR' });
  }
});

// GET /api/auth/qr/inspect?c=<challengeId> OR ?code=<580-562> — Trusted signed-in phone inspects requesting device before confirming
authRouter.get('/qr/inspect', qrActionLimit, requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const rawChallengeId = typeof req.query.c === 'string' ? req.query.c : undefined;
    const rawManualCode = typeof req.query.code === 'string' ? req.query.code : undefined;
    const result = await inspectQrLoginChallenge(rawChallengeId, rawManualCode);
    res.setHeader('Cache-Control', 'no-store, max-age=0');

    if (!result.ok) {
      const statusMap: Record<typeof result.reason, number> = {
        invalid_format: 400,
        not_found: 404,
        expired: 410,
        already_used: 409,
        rejected: 410,
      };
      return res.status(statusMap[result.reason]).json({
        ok: false,
        reason: result.reason,
        code: `QR_${result.reason.toUpperCase()}`,
      });
    }

    return res.json({
      ok: true,
      status: result.status,
      deviceSummary: result.deviceSummary,
      verifyCode: result.verifyCode,
      remainingSec: result.remainingSec,
      createdAtMs: result.createdAtMs,
      expiresAtMs: result.expiresAtMs,
      account: {
        displayName: req.dbUser!.displayName,
        email: req.dbUser!.email,
      },
    });
  } catch (error) {
    console.error('GET /api/auth/qr/inspect error:', error);
    return res.status(500).json({ ok: false, reason: 'server_error' });
  }
});

// POST /api/auth/qr/approve — Trusted signed-in phone explicitly approves or rejects via challengeId OR 6-digit manualCode
authRouter.post('/qr/approve', qrActionLimit, requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const user = req.dbUser!;
    if (!user.isActive) {
      return res.status(403).json({
        ok: false,
        error: 'هذا الحساب غير نشط حالياً.',
        code: 'ACCOUNT_INACTIVE',
      });
    }

    const schema = z
      .object({
        challengeId: z.string().min(64).max(64).optional(),
        manualCode: z.string().min(6).max(24).optional(),
        decision: z.enum(['approve', 'reject']),
      })
      .refine((v) => Boolean(v.challengeId || v.manualCode), {
        message: 'challengeId or manualCode is required',
      });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        reason: 'invalid_format',
        code: 'QR_INVALID_FORMAT',
      });
    }

    const decided = await decideQrLoginChallenge({
      rawChallengeId: parsed.data.challengeId,
      rawManualCode: parsed.data.manualCode,
      approverUserId: user.id,
      decision: parsed.data.decision,
    });

    res.setHeader('Cache-Control', 'no-store, max-age=0');
    if (!decided.ok) {
      const codeStatus =
        decided.reason === 'expired' ? 410 : decided.reason === 'already_decided' ? 409 : 404;
      return res.status(codeStatus).json({
        ok: false,
        reason: decided.reason,
        code: `QR_${decided.reason.toUpperCase()}`,
      });
    }

    await logSecurityEvent({
      actorUserId: user.id,
      actorEmail: user.email,
      action:
        decided.decision === 'approve'
          ? 'QR_QUICK_LOGIN_APPROVED'
          : 'QR_QUICK_LOGIN_REJECTED',
      targetType: 'auth',
      ipAddress: getClientIp(req),
      severity: decided.decision === 'approve' ? 'info' : 'warning',
      details:
        decided.decision === 'approve'
          ? `موافقة صريحة على تسجيل دخول جهاز (${decided.deviceSummary.deviceLabel}) عبر DABERHA Quick Login.`
          : `رفض طلب تسجيل دخول جهاز (${decided.deviceSummary.deviceLabel}) عبر DABERHA Quick Login.`,
    });

    return res.json({
      ok: true,
      decision: decided.decision,
      deviceSummary: decided.deviceSummary,
    });
  } catch (error) {
    console.error('POST /api/auth/qr/approve error:', error);
    return res.status(500).json({ ok: false, error: 'تعذّر معالجة قرار تسجيل الدخول.' });
  }
});

// POST /api/auth/qr/complete — Atomically consumes single-use approved challenge and mints a fresh session for target device
authRouter.post('/qr/complete', qrActionLimit, async (req, res) => {
  try {
    await ensurePlatformSeeded();
    const schema = z.object({
      challengeId: z.string().min(64).max(64),
      pollSecret: z.string().min(64).max(64),
      claimToken: z.string().min(64).max(64),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      return res.status(400).json({
        ok: false,
        error: 'بيانات تأكيد الجلسة غير صالحة.',
        code: 'QR_INVALID_FORMAT',
      });
    }

    const consumed = await completeQrLoginChallenge({
      rawChallengeId: parsed.data.challengeId,
      rawPollSecret: parsed.data.pollSecret,
      rawClaimToken: parsed.data.claimToken,
    });

    res.setHeader('Cache-Control', 'no-store, max-age=0');
    if (!consumed.ok) {
      return res.status(401).json({
        ok: false,
        error: 'انتهت صلاحية رمز QR أو تم استخدامه مسبقاً.',
        code: 'QR_CLAIM_INVALID',
      });
    }

    const [user] = await db.select().from(users).where(eq(users.id, consumed.userId)).limit(1);
    if (!user || !user.isActive) {
      return res.status(403).json({
        ok: false,
        error: 'هذا الحساب غير متاح أو موقوف حالياً.',
        code: 'ACCOUNT_INACTIVE',
      });
    }

    const session = await createSessionForUser(user.id);
    setSessionCookie(req, res, session.rawToken, session.maxAgeSeconds);
    const payload = await buildUserProfilePayload(user);

    await logSecurityEvent({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'QR_QUICK_LOGIN_COMPLETED',
      targetType: 'auth',
      ipAddress: getClientIp(req),
      severity: 'info',
      details: `اكتمل تسجيل الدخول عبر DABERHA Quick Login على الجهاز (${consumed.deviceSummary.deviceLabel}).`,
    });

    return res.json({
      ...payload,
      token: session.rawToken,
    });
  } catch (error) {
    console.error('POST /api/auth/qr/complete error:', error);
    return res.status(500).json({ ok: false, error: 'تعذّر إتمام تسجيل الدخول السريع.' });
  }
});

// POST /api/auth/logout — Revokes both Bearer and HttpOnly cookie sessions from DB and clears cookie
authRouter.post('/logout', async (req, res) => {
  try {
    const tokensToRevoke = new Set<string>();
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      if (token) tokensToRevoke.add(token);
    }
    const cookieToken = extractSessionCookieToken(req);
    if (cookieToken) {
      tokensToRevoke.add(cookieToken);
    }

    for (const rawToken of tokensToRevoke) {
      await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(rawToken)));
    }
    clearSessionCookie(req, res);
    return res.json({ ok: true });
  } catch (error) {
    console.error('Logout error:', error);
    clearSessionCookie(req, res);
    return res.status(500).json({ error: 'تعذّر إنهاء الجلسة.' });
  }
});

async function buildUserProfilePayload(user: typeof users.$inferSelect) {
  const [[settingsRow], entitlement, [unreadNotifRow]] = await Promise.all([
    db.select().from(userSettings).where(eq(userSettings.userId, user.id)).limit(1),
    getUserEffectiveEntitlement(user.id, user.planTier),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(userNotifications)
      .where(and(eq(userNotifications.userId, user.id), eq(userNotifications.isRead, false))),
  ]);

  const planRow = entitlement.planRow;
  const effectiveUser = { ...user, planTier: entitlement.effectiveTier };

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const [todayCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(usageLogs)
    .where(and(eq(usageLogs.userId, user.id), gte(usageLogs.createdAt, startOfDay)));

  const usedToday = todayCountRow?.count ?? 0;
  const dailyLimit = planRow?.dailyRequestLimit ?? 25;

  return {
    authenticated: true,
    user: sanitizeUser(effectiveUser),
    settings: settingsRow
      ? {
          ...settingsRow,
          themePreference: resolveEffectiveTheme({
            userChoice: settingsRow.themePreference,
            serverNowMs: Date.now(),
          }).effectiveTheme,
        }
      : {
          preferredLanguage: 'ar',
          preferredDialect: 'iraqi',
          notificationsEnabled: true,
          themePreference: 'default',
        },
    subscription: entitlement.subscription
      ? {
          id: entitlement.subscription.id,
          planTier: entitlement.subscription.planTier,
          status: entitlement.subscription.status,
          startsAt: entitlement.subscription.startsAt,
          expiresAt: entitlement.subscription.expiresAt,
          source: entitlement.subscription.source,
          pausedAt: entitlement.subscription.pausedAt,
          autoRenew: entitlement.subscription.autoRenew,
          cancelAtPeriodEnd: entitlement.subscription.cancelAtPeriodEnd,
        }
      : null,
    entitlements: entitlement.entitlements,
    isSubscriptionExpired: entitlement.isExpired,
    expiredNoticeAr: entitlement.isExpired ? SUBSCRIPTION_EXPIRED_MESSAGE_AR : null,
    unreadNotificationCount: unreadNotifRow?.count ?? 0,
    quota: {
      usedToday,
      dailyLimit,
      remainingToday: Math.max(0, dailyLimit - usedToday),
      planNameAr: planRow?.nameAr ?? 'Free · المجانية',
      maxProjects: planRow?.maxProjects ?? 15,
      imageLimitDaily: planRow?.imageLimitDaily ?? 5,
      videoLimitDaily: planRow?.videoLimitDaily ?? 2,
    },
  };
}

// GET /api/auth/session — Clean browser bootstrap check (restores HttpOnly cookie session without noisy 401 for guests)
authRouter.get('/session', optionalAuth, async (req: AuthRequest, res) => {
  try {
    if (!req.dbUser) {
      return res.json({ authenticated: false, user: null });
    }
    await ensurePlatformSeeded();
    const payload = await buildUserProfilePayload(req.dbUser);
    return res.json(payload);
  } catch (error) {
    console.error('GET /api/auth/session error:', error);
    return res.status(500).json({ error: 'تعذّر التحقق من الجلسة الحالية.' });
  }
});

// GET /api/auth/me (strictly requires authentication -> 401 if unauthenticated)
authRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensurePlatformSeeded();
    const payload = await buildUserProfilePayload(req.dbUser!);
    return res.json(payload);
  } catch (error) {
    console.error('GET /api/auth/me error:', error);
    return res.status(500).json({ error: 'تعذّر جلب بيانات الحساب.' });
  }
});

// PATCH /api/auth/profile
authRouter.patch('/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      displayName: z.string().min(2).max(80).optional(),
      bio: z.string().max(300).optional(),
      avatarUrl: z.string().max(500).optional(),
      preferredDialect: z.string().max(32).optional(),
      preferredLanguage: z.string().max(24).optional(),
      notificationsEnabled: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'البيانات المدخلة غير صالحة.' });
    }

    const data = parsed.data;
    if (data.avatarUrl !== undefined && !isSafeHttpUrl(data.avatarUrl)) {
      return res.status(400).json({ error: 'رابط الصورة الشخصية يجب أن يكون رابط http أو https صحيحاً.' });
    }

    const user = req.dbUser!;
    const [updatedUser] = await db
      .update(users)
      .set({
        ...(data.displayName !== undefined ? { displayName: data.displayName.trim() } : {}),
        ...(data.bio !== undefined ? { bio: data.bio.trim() } : {}),
        ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl.trim() || null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id))
      .returning();

    if (
      data.preferredDialect !== undefined ||
      data.preferredLanguage !== undefined ||
      data.notificationsEnabled !== undefined
    ) {
      await db
        .insert(userSettings)
        .values({
          userId: user.id,
          preferredDialect: data.preferredDialect ?? 'iraqi',
          preferredLanguage: data.preferredLanguage ?? 'ar',
          notificationsEnabled: data.notificationsEnabled ?? true,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: userSettings.userId,
          set: {
            ...(data.preferredDialect !== undefined ? { preferredDialect: data.preferredDialect } : {}),
            ...(data.preferredLanguage !== undefined ? { preferredLanguage: data.preferredLanguage } : {}),
            ...(data.notificationsEnabled !== undefined ? { notificationsEnabled: data.notificationsEnabled } : {}),
            updatedAt: new Date(),
          },
        });
    }

    return res.json({
      user: sanitizeUser(updatedUser),
      message: 'تم تحديث ملفك الشخصي بنجاح.',
    });
  } catch (error) {
    console.error('Profile update error:', error);
    return res.status(500).json({ error: 'تعذّر تحديث الملف الشخصي.' });
  }
});

// PATCH /api/auth/theme — Persist user's theme preference across sessions with server-authoritative expiry check
authRouter.patch('/theme', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      themePreference: z.enum(['default', 'light', 'gta-vi']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'خيار المظهر غير صالح.' });
    }

    const nowMs = Date.now();
    const check = canActivateThemeChoice({
      requestedTheme: parsed.data.themePreference,
      serverNowMs: nowMs,
    });
    if (!check.allowed) {
      return res.status(400).json({
        error: check.reasonAr || 'انتهت مدة ثيم GTA VI المؤقت.',
        campaign: getGtaCampaignStatus(nowMs),
      });
    }

    await db
      .insert(userSettings)
      .values({
        userId: req.dbUser!.id,
        themePreference: check.sanitizedTheme,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: {
          themePreference: check.sanitizedTheme,
          updatedAt: new Date(),
        },
      });

    return res.json({
      ok: true,
      themePreference: check.sanitizedTheme,
      campaign: getGtaCampaignStatus(nowMs),
    });
  } catch (error) {
    console.error('Theme update error:', error);
    return res.status(500).json({ error: 'تعذّر حفظ إعداد المظهر حالياً.' });
  }
});

// POST /api/auth/change-password
authRouter.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      currentPassword: z.string().optional(),
      newPassword: z.string().min(8),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل.' });
    }

    const { currentPassword, newPassword } = parsed.data;
    if (!/[A-Za-zأ-ي]/.test(newPassword) || !/\d/.test(newPassword)) {
      return res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تحتوي على أحرف وأرقام.' });
    }

    const user = req.dbUser!;
    if (user.passwordHash) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'يرجى إدخال كلمة المرور الحالية.' });
      }
      const ok = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!ok) {
        return res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
      }
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    await db
      .update(users)
      .set({ passwordHash: newHash, updatedAt: new Date() })
      .where(eq(users.id, user.id));

    await logSecurityEvent({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'PASSWORD_CHANGED',
      targetType: 'user',
      targetId: String(user.id),
      ipAddress: getClientIp(req),
      severity: 'security',
      details: 'تم تحديث كلمة المرور بنجاح',
    });

    return res.json({ message: 'تم تغيير كلمة المرور بنجاح.' });
  } catch (error) {
    console.error('Change password error:', error);
    return res.status(500).json({ error: 'تعذّر تغيير كلمة المرور.' });
  }
});

// POST /api/auth/forgot-password
authRouter.post('/forgot-password', authLimit, async (req, res) => {
  try {
    const schema = z.object({
      email: z.string().email(),
      turnstileToken: z.string().max(2048).optional(),
      honeypot: z.string().max(256).optional(),
      formRenderedAtMs: z.number().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح.' });
    }

    const normalizedEmail = parsed.data.email.trim().toLowerCase();

    // Server-side Cloudflare Turnstile + Honeypot + Rate-Limit verification on password recovery
    const humanCheck = await verifyExpressAuthHumanRequest({
      req,
      action: 'forgot_password',
      turnstileToken: parsed.data.turnstileToken,
      honeypot: parsed.data.honeypot,
      formRenderedAtMs: parsed.data.formRenderedAtMs,
      actorEmail: normalizedEmail,
    });
    if (!humanCheck.ok) {
      if (humanCheck.retryAfterSec) {
        res.setHeader('Retry-After', String(humanCheck.retryAfterSec));
      }
      return res.status(humanCheck.httpStatus).json({
        error: humanCheck.errorAr,
        code: humanCheck.code,
        retryable: humanCheck.retryable,
        requiresHumanVerification: true,
      });
    }

    const [user] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);

    if (user) {
      const resetToken = generateOpaqueToken();
      const resetHash = hashToken(resetToken);
      const expires = new Date(Date.now() + 30 * 60 * 1000);
      await db
        .update(users)
        .set({ resetTokenHash: resetHash, resetTokenExpires: expires, updatedAt: new Date() })
        .where(eq(users.id, user.id));

      await logSecurityEvent({
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'PASSWORD_RESET_REQUESTED',
        targetType: 'auth',
        ipAddress: getClientIp(req),
        severity: 'security',
        details: 'طلب استعادة كلمة المرور (بانتظار ربط مزود بريد SMTP)',
      });
    }

    return res.json({
      message:
        'تم تسجيل طلب استعادة كلمة المرور بأمان. ملاحظة: إرسال رسائل البريد الآلية يتطلب تهيئة مزود SMTP في إعدادات الخادم، أو يمكنك الدخول بحساب Google المرتبط.',
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    return res.status(500).json({ error: 'تعذّر معالجة طلب استعادة كلمة المرور.' });
  }
});

// POST /api/auth/verify-email-request
authRouter.post('/verify-email-request', requireAuth, async (req: AuthRequest, res) => {
  const user = req.dbUser!;
  if (user.emailVerified) {
    return res.json({ message: 'بريدك الإلكتروني موثّق بالفعل.', verified: true });
  }
  await logSecurityEvent({
    actorUserId: user.id,
    actorEmail: user.email,
    action: 'EMAIL_VERIFICATION_REQUESTED',
    targetType: 'user',
    targetId: String(user.id),
    ipAddress: getClientIp(req),
    severity: 'info',
    details: 'طلب توثيق البريد الإلكتروني',
  });
  return res.json({
    verified: false,
    message:
      'تم تسجيل طلب توثيق البريد الإلكتروني. لتوثيق فوري دون انتظار SMTP، يمكنك ربط حسابك عبر تسجيل الدخول بحساب Google.',
  });
});

// DELETE /api/auth/account
authRouter.delete('/account', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    await logSecurityEvent({
      actorUserId: null,
      actorEmail: user.email,
      action: 'ACCOUNT_DELETED_BY_USER',
      targetType: 'user',
      targetId: String(user.id),
      ipAddress: getClientIp(req),
      severity: 'security',
      details: `حذف المستخدم حسابه نهائياً (${user.email})`,
    });

    await db.delete(users).where(eq(users.id, user.id));
    clearSessionCookie(req, res);
    return res.json({ message: 'تم حذف حسابك وجميع بياناتك نهائياً.' });
  } catch (error) {
    console.error('Delete account error:', error);
    return res.status(500).json({ error: 'تعذّر حذف الحساب حالياً.' });
  }
});
