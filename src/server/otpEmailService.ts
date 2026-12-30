import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { desc, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { otpDeliveryLogs, siteSettings } from '../db/schema.ts';
import {
  buildOtpEmailTemplate,
  classifySmtpErrorAr,
  sanitizeOtpLogText,
  sanitizeOtpPolicySettings,
  validateSmtpOtpConfig,
  type OtpPolicySettings,
  type SmtpOtpConfigValidation,
} from '../utils/otpAuthLogic.ts';

export type OtpEmailProvider = 'smtp' | 'none';

export interface OtpEmailServiceStatus {
  configured: boolean;
  provider: OtpEmailProvider;
  providerLabelAr: string;
  fromAddress: string | null;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpSecure: boolean | null;
  missingEnvVars: string[];
  setupHintAr: string;
}

export interface SendOtpEmailResult {
  sent: boolean;
  provider: OtpEmailProvider;
  status: 'sent' | 'failed' | 'not_configured';
  messageId?: string;
  errorAr?: string;
  diagnosticError?: string;
}

const OTP_SETTING_KEYS = [
  'otp_enabled',
  'otp_expiry_minutes',
  'otp_resend_cooldown_seconds',
  'otp_max_attempts',
  'session_duration_days',
] as const;

/**
 * Generates a cryptographically secure 6-digit numeric OTP code.
 * Never log or return this value in API responses or admin views.
 */
export function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function generateOtpSalt(): string {
  return crypto.randomBytes(16).toString('hex');
}

/**
 * Derives a strong salted scrypt hash for a 6-digit OTP code.
 */
export function hashOtpCode(code: string, salt: string): string {
  return crypto.scryptSync(code, salt, 32).toString('hex');
}

/**
 * Constant-time comparison of an incoming OTP code against its stored salted hash.
 */
export function verifyOtpCodeHash(code: string, salt: string, storedHash: string): boolean {
  try {
    const computed = hashOtpCode(code, salt);
    const a = Buffer.from(computed, 'hex');
    const b = Buffer.from(storedHash, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Reads Gmail SMTP configuration strictly from server-side environment secrets.
 * Credentials are NEVER hardcoded and NEVER exposed to client code or logs.
 */
function readValidatedSmtpConfig(): SmtpOtpConfigValidation {
  return validateSmtpOtpConfig({
    host: process.env.SMTP_HOST,
    port: process.env.SMTP_PORT,
    secure: process.env.SMTP_SECURE,
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.SMTP_FROM,
  });
}

function createSmtpTransporter(cfg: SmtpOtpConfigValidation) {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    requireTLS: !cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    connectionTimeout: 12_000,
    greetingTimeout: 12_000,
    socketTimeout: 20_000,
  });
}

function extractSmtpErrorDetails(err: unknown): { code?: string; message: string } {
  if (err && typeof err === 'object') {
    const rec = err as { code?: unknown; responseCode?: unknown; message?: unknown; response?: unknown };
    const code =
      typeof rec.code === 'string'
        ? rec.code
        : typeof rec.responseCode === 'number'
          ? String(rec.responseCode)
          : undefined;
    const message =
      typeof rec.message === 'string'
        ? rec.message
        : typeof rec.response === 'string'
          ? rec.response
          : 'SMTP transport error';
    return { code, message };
  }
  return { message: String(err || 'SMTP transport error') };
}

export function getOtpEmailServiceStatus(): OtpEmailServiceStatus {
  const cfg = readValidatedSmtpConfig();

  if (cfg.configured && cfg.fromHeader) {
    const isGmail = cfg.host.toLowerCase().includes('gmail');
    return {
      configured: true,
      provider: 'smtp',
      providerLabelAr: isGmail ? 'Gmail SMTP (Nodemailer)' : 'خادم SMTP (Nodemailer)',
      fromAddress: cfg.fromEmail,
      smtpHost: cfg.host,
      smtpPort: cfg.port,
      smtpSecure: cfg.secure,
      missingEnvVars: [],
      setupHintAr: `خدمة إرسال رموز OTP عبر ${isGmail ? 'Gmail SMTP' : cfg.host} (المنفذ ${cfg.port}${cfg.secure ? ' / TLS' : ''}) مفعّلة وجاهزة للعمل.`,
    };
  }

  return {
    configured: false,
    provider: 'none',
    providerLabelAr: 'Gmail SMTP غير مهيأ بعد',
    fromAddress: cfg.fromEmail,
    smtpHost: cfg.host || null,
    smtpPort: cfg.host ? cfg.port : null,
    smtpSecure: cfg.host ? cfg.secure : null,
    missingEnvVars: cfg.missingEnvVars,
    setupHintAr:
      cfg.validationErrorAr ||
      'لإرسال رموز OTP حقيقية عبر Gmail SMTP، أضف المتغيرات المطلوبة في Settings > Secrets: SMTP_HOST و SMTP_PORT و SMTP_SECURE و SMTP_USER و SMTP_PASS و SMTP_FROM.',
  };
}

/**
 * Sends the real DABERHA AI OTP verification email exclusively via Gmail SMTP (Nodemailer).
 * Strictly honest: NEVER fakes delivery and NEVER marks an email as sent unless SMTP accepts the recipient and returns a messageId.
 */
export async function sendOtpLoginEmail(params: {
  toEmail: string;
  displayName?: string | null;
  code: string;
  expiryMinutes: number;
  purpose?: 'login' | 'register';
}): Promise<SendOtpEmailResult> {
  const cfg = readValidatedSmtpConfig();
  if (!cfg.configured || !cfg.fromHeader) {
    return {
      sent: false,
      provider: 'none',
      status: 'not_configured',
      errorAr:
        cfg.validationErrorAr ||
        'تعذّر إرسال رمز التحقق لأن إعدادات Gmail SMTP غير مكتملة على الخادم. يرجى ضبط متغيرات SMTP في Settings > Secrets.',
      diagnosticError: sanitizeOtpLogText(
        `Gmail SMTP not configured. Missing/invalid secrets: ${cfg.missingEnvVars.join(', ')}`
      ),
    };
  }

  const cleanRecipient = String(params.toEmail || '').replace(/[\r\n]/g, '').trim().toLowerCase();
  if (!cleanRecipient || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(cleanRecipient)) {
    return {
      sent: false,
      provider: 'smtp',
      status: 'failed',
      errorAr: 'عنوان البريد الإلكتروني للمستلم غير صالح.',
      diagnosticError: 'Invalid recipient email address format.',
    };
  }

  const template = buildOtpEmailTemplate({
    code: params.code,
    displayName: params.displayName,
    expiryMinutes: params.expiryMinutes,
    purpose: params.purpose,
  });

  const transporter = createSmtpTransporter(cfg);

  try {
    const info = await transporter.sendMail({
      from: cfg.fromHeader,
      to: cleanRecipient,
      subject: template.subject,
      html: template.html,
      text: template.text,
    });

    const acceptedList = Array.isArray(info.accepted)
      ? info.accepted.map((v) => String(v).toLowerCase())
      : [];
    const rejectedList = Array.isArray(info.rejected)
      ? info.rejected.map((v) => String(v).toLowerCase())
      : [];

    const wasAccepted =
      Boolean(info.messageId) &&
      acceptedList.some((addr) => addr.includes(cleanRecipient)) &&
      !rejectedList.some((addr) => addr.includes(cleanRecipient));

    if (!wasAccepted) {
      return {
        sent: false,
        provider: 'smtp',
        status: 'failed',
        errorAr: 'لم يؤكّد خادم Gmail SMTP استلام الرسالة للمستلم المحدد. يرجى المحاولة مجدداً.',
        diagnosticError: sanitizeOtpLogText(
          `SMTP delivery not accepted (messageId=${Boolean(info.messageId)}, rejected=${rejectedList.length}).`
        ),
      };
    }

    return {
      sent: true,
      provider: 'smtp',
      status: 'sent',
      messageId: info.messageId,
    };
  } catch (err) {
    const { code, message } = extractSmtpErrorDetails(err);
    return {
      sent: false,
      provider: 'smtp',
      status: 'failed',
      errorAr: classifySmtpErrorAr(message, code),
      diagnosticError: sanitizeOtpLogText(
        `Gmail SMTP error${code ? ` [${code}]` : ''}: ${message}`
      ),
    };
  } finally {
    transporter.close();
  }
}

/**
 * Admin-only real Gmail SMTP connectivity + delivery test.
 * Verifies SMTP handshake/authentication with transporter.verify() and delivers a real branded Arabic RTL test email.
 * Never fakes success and never exposes SMTP credentials.
 */
export async function sendSmtpDiagnosticTestEmail(toEmail: string): Promise<SendOtpEmailResult> {
  const cfg = readValidatedSmtpConfig();
  if (!cfg.configured || !cfg.fromHeader) {
    return {
      sent: false,
      provider: 'none',
      status: 'not_configured',
      errorAr:
        cfg.validationErrorAr ||
        'إعدادات Gmail SMTP غير مكتملة في Settings > Secrets.',
      diagnosticError: sanitizeOtpLogText(
        `Gmail SMTP not configured. Missing: ${cfg.missingEnvVars.join(', ')}`
      ),
    };
  }

  const cleanRecipient = String(toEmail || '').replace(/[\r\n]/g, '').trim().toLowerCase();
  if (!cleanRecipient || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(cleanRecipient)) {
    return {
      sent: false,
      provider: 'smtp',
      status: 'failed',
      errorAr: 'يرجى إدخال عنوان بريد إلكتروني صالح للاختبار.',
      diagnosticError: 'Invalid test recipient email.',
    };
  }

  const transporter = createSmtpTransporter(cfg);

  try {
    await transporter.verify();

    const nowText = new Date().toLocaleString('ar-IQ', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    const subject = 'اختبار اتصال Gmail SMTP — منصة DABERHA AI';
    const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:#070B14;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Tahoma,Arial,sans-serif;direction:rtl;color:#F8FAFC;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#070B14;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#0F172A;border:1px solid #1E293B;border-radius:18px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#0B1120 0%,#0F172A 55%,#0C2540 100%);padding:24px 28px;border-bottom:1px solid #1E293B;text-align:center;">
              <div style="font-size:21px;font-weight:800;color:#FFFFFF;">DABERHA AI</div>
              <div style="font-size:12px;color:#38BDF8;margin-top:4px;">اختبار خدمة إرسال رموز التحقق (OTP)</div>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 28px;text-align:right;line-height:1.8;">
              <p style="margin:0 0 12px 0;font-size:16px;font-weight:700;color:#FFFFFF;">تم تفعيل الاتصال بنجاح</p>
              <p style="margin:0 0 14px 0;font-size:14px;color:#CBD5E1;">
                هذه رسالة اختبار حقيقية من منصة <strong>DABERHA AI</strong> تؤكد نجاح الربط والمصادقة مع خادم البريد الإلكتروني وجاهزية إرسال رموز التحقق (OTP) لعمليات تسجيل الدخول وإنشاء الحسابات.
              </p>
              <div style="padding:12px 16px;border-radius:12px;background-color:#070B14;border:1px solid #1E293B;font-size:12px;color:#94A3B8;">
                وقت الإرسال: ${nowText}
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const text = `DABERHA AI — اختبار اتصال البريد\n\nتم تفعيل خدمة إرسال رموز التحقق (OTP) بنجاح وجاهزيتها لإرسال رسائل التحقق.\nوقت الإرسال: ${nowText}`;

    const info = await transporter.sendMail({
      from: cfg.fromHeader,
      to: cleanRecipient,
      subject,
      html,
      text,
    });

    const acceptedList = Array.isArray(info.accepted)
      ? info.accepted.map((v) => String(v).toLowerCase())
      : [];
    const rejectedList = Array.isArray(info.rejected)
      ? info.rejected.map((v) => String(v).toLowerCase())
      : [];

    const wasAccepted =
      Boolean(info.messageId) &&
      acceptedList.some((addr) => addr.includes(cleanRecipient)) &&
      !rejectedList.some((addr) => addr.includes(cleanRecipient));

    if (!wasAccepted) {
      return {
        sent: false,
        provider: 'smtp',
        status: 'failed',
        errorAr: 'نجح الاتصال بالخادم لكن لم يتم تأكيد قبول رسالة الاختبار للمستلم.',
        diagnosticError: sanitizeOtpLogText(
          `SMTP test not accepted (rejected=${rejectedList.length}).`
        ),
      };
    }

    return {
      sent: true,
      provider: 'smtp',
      status: 'sent',
      messageId: info.messageId,
    };
  } catch (err) {
    const { code, message } = extractSmtpErrorDetails(err);
    return {
      sent: false,
      provider: 'smtp',
      status: 'failed',
      errorAr: classifySmtpErrorAr(message, code),
      diagnosticError: sanitizeOtpLogText(
        `Gmail SMTP test error${code ? ` [${code}]` : ''}: ${message}`
      ),
    };
  } finally {
    transporter.close();
  }
}

export async function getOtpPolicySettings(): Promise<OtpPolicySettings> {
  try {
    const rows = await db
      .select()
      .from(siteSettings)
      .where(inArray(siteSettings.key, [...OTP_SETTING_KEYS]));

    const map: Record<string, string> = {};
    for (const row of rows) {
      map[row.key] = row.value;
    }

    return sanitizeOtpPolicySettings({
      otpEnabled: map.otp_enabled,
      expiryMinutes: map.otp_expiry_minutes,
      resendCooldownSeconds: map.otp_resend_cooldown_seconds,
      maxAttempts: map.otp_max_attempts,
      sessionDurationDays: map.session_duration_days,
    });
  } catch (err) {
    console.error('Failed to read OTP policy settings:', err);
    return sanitizeOtpPolicySettings({});
  }
}

export async function updateOtpPolicySettings(
  patch: Partial<OtpPolicySettings>
): Promise<OtpPolicySettings> {
  const current = await getOtpPolicySettings();
  const next = sanitizeOtpPolicySettings({
    otpEnabled: patch.otpEnabled ?? current.otpEnabled,
    expiryMinutes: patch.expiryMinutes ?? current.expiryMinutes,
    resendCooldownSeconds: patch.resendCooldownSeconds ?? current.resendCooldownSeconds,
    maxAttempts: patch.maxAttempts ?? current.maxAttempts,
    sessionDurationDays: patch.sessionDurationDays ?? current.sessionDurationDays,
  });

  const pairs: Array<{ key: string; value: string }> = [
    { key: 'otp_enabled', value: String(next.otpEnabled) },
    { key: 'otp_expiry_minutes', value: String(next.expiryMinutes) },
    { key: 'otp_resend_cooldown_seconds', value: String(next.resendCooldownSeconds) },
    { key: 'otp_max_attempts', value: String(next.maxAttempts) },
    { key: 'session_duration_days', value: String(next.sessionDurationDays) },
  ];

  const now = new Date();
  for (const item of pairs) {
    await db
      .insert(siteSettings)
      .values({ key: item.key, value: item.value, updatedAt: now })
      .onConflictDoUpdate({
        target: siteSettings.key,
        set: { value: item.value, updatedAt: now },
      });
  }

  return next;
}

export async function recordOtpDeliveryEvent(params: {
  userId?: number | null;
  recipientEmail: string;
  eventType: 'send' | 'resend' | 'verify_success' | 'verify_failed' | 'blocked' | 'config_error';
  status: 'sent' | 'failed' | 'not_configured' | 'verified' | 'rejected';
  provider?: OtpEmailProvider;
  errorMessage?: string | null;
  ipAddress?: string | null;
}): Promise<void> {
  try {
    await db.insert(otpDeliveryLogs).values({
      userId: params.userId ?? null,
      recipientEmail: params.recipientEmail.trim().toLowerCase(),
      eventType: params.eventType,
      status: params.status,
      provider: params.provider ?? 'none',
      errorMessage: params.errorMessage ? sanitizeOtpLogText(params.errorMessage) : null,
      ipAddress: params.ipAddress ?? null,
    });
  } catch (err) {
    console.error('Failed to record OTP delivery event:', err);
  }
}

export async function getAdminOtpOverview() {
  const [policy, countsByStatus, recentLogs] = await Promise.all([
    getOtpPolicySettings(),
    db
      .select({
        status: otpDeliveryLogs.status,
        count: sql<number>`count(*)::int`,
      })
      .from(otpDeliveryLogs)
      .groupBy(otpDeliveryLogs.status),
    db
      .select({
        id: otpDeliveryLogs.id,
        recipientEmail: otpDeliveryLogs.recipientEmail,
        eventType: otpDeliveryLogs.eventType,
        status: otpDeliveryLogs.status,
        provider: otpDeliveryLogs.provider,
        errorMessage: otpDeliveryLogs.errorMessage,
        ipAddress: otpDeliveryLogs.ipAddress,
        createdAt: otpDeliveryLogs.createdAt,
      })
      .from(otpDeliveryLogs)
      .orderBy(desc(otpDeliveryLogs.createdAt))
      .limit(50),
  ]);

  let totalSent = 0;
  let totalFailed = 0;
  let totalVerified = 0;
  let totalRejected = 0;

  for (const row of countsByStatus) {
    if (row.status === 'sent') totalSent += row.count;
    else if (row.status === 'failed' || row.status === 'not_configured') totalFailed += row.count;
    else if (row.status === 'verified') totalVerified += row.count;
    else if (row.status === 'rejected') totalRejected += row.count;
  }

  return {
    policy,
    emailService: getOtpEmailServiceStatus(),
    stats: {
      totalSent,
      totalFailed,
      totalVerified,
      totalRejected,
    },
    recentLogs,
  };
}
