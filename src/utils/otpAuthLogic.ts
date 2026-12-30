/**
 * Pure business logic for DABERHA AI Email OTP Authentication & Persistent Sessions.
 * Zero framework or database dependencies so every rule is deterministically unit-testable.
 */

export const OTP_SESSION_COOKIE_NAME = 'daberha_session';

export interface OtpPolicySettings {
  otpEnabled: boolean;
  expiryMinutes: number;
  resendCooldownSeconds: number;
  maxAttempts: number;
  sessionDurationDays: number;
}

export const DEFAULT_OTP_POLICY: OtpPolicySettings = {
  otpEnabled: true,
  expiryMinutes: 5,
  resendCooldownSeconds: 60,
  maxAttempts: 5,
  sessionDurationDays: 30,
};

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function sanitizeOtpPolicySettings(
  input: Partial<{
    otpEnabled: boolean | string;
    expiryMinutes: number | string;
    resendCooldownSeconds: number | string;
    maxAttempts: number | string;
    sessionDurationDays: number | string;
  }>
): OtpPolicySettings {
  const otpEnabled =
    typeof input.otpEnabled === 'boolean'
      ? input.otpEnabled
      : typeof input.otpEnabled === 'string'
        ? input.otpEnabled.trim().toLowerCase() !== 'false'
        : DEFAULT_OTP_POLICY.otpEnabled;

  return {
    otpEnabled,
    expiryMinutes: clampInt(input.expiryMinutes, 1, 30, DEFAULT_OTP_POLICY.expiryMinutes),
    resendCooldownSeconds: clampInt(
      input.resendCooldownSeconds,
      30,
      300,
      DEFAULT_OTP_POLICY.resendCooldownSeconds
    ),
    maxAttempts: clampInt(input.maxAttempts, 3, 10, DEFAULT_OTP_POLICY.maxAttempts),
    sessionDurationDays: clampInt(
      input.sessionDurationDays,
      1,
      90,
      DEFAULT_OTP_POLICY.sessionDurationDays
    ),
  };
}

/**
 * Partially masks an email address for safe display on the OTP verification screen.
 * Example: axr5984@gmail.com -> ax***4@gmail.com
 */
export function maskEmailAddress(email: string): string {
  const cleaned = String(email || '').trim().toLowerCase();
  const atIndex = cleaned.indexOf('@');
  if (atIndex <= 0 || atIndex === cleaned.length - 1) {
    return '***@***';
  }
  const local = cleaned.slice(0, atIndex);
  const domain = cleaned.slice(atIndex + 1);

  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  if (local.length <= 4) {
    return `${local[0]}***${local[local.length - 1]}@${domain}`;
  }
  return `${local.slice(0, 2)}***${local[local.length - 1]}@${domain}`;
}

/**
 * Normalizes user OTP input (supporting Arabic-Indic & Persian digits) to up to 6 ASCII digits.
 */
export function normalizeOtpInput(raw: string): string {
  const converted = String(raw || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  return converted.replace(/\D/g, '').slice(0, 6);
}

export function isValidSixDigitOtp(code: string): boolean {
  return /^\d{6}$/.test(code);
}

export function formatCountdownClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Parses an HTTP Cookie header into key-value pairs safely without external dependencies.
 */
export function parseCookieHeader(cookieHeader?: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;

  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    const rawVal = pair.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

export type OtpChallengeEvalStatus =
  | 'valid'
  | 'invalidated'
  | 'reused'
  | 'expired'
  | 'locked'
  | 'mismatch';

export interface OtpChallengeEvalResult {
  ok: boolean;
  status: OtpChallengeEvalStatus;
  httpStatus: number;
  errorAr?: string;
  remainingAttempts?: number;
  lockedNow?: boolean;
}

/**
 * Deterministic state machine evaluating an OTP verification attempt.
 */
export function evaluateOtpChallengeState(params: {
  usedAtMs: number | null;
  invalidatedAtMs: number | null;
  expiresAtMs: number;
  nowMs: number;
  attempts: number;
  maxAttempts: number;
  codeMatched: boolean;
}): OtpChallengeEvalResult {
  if (params.usedAtMs !== null) {
    return {
      ok: false,
      status: 'reused',
      httpStatus: 400,
      errorAr: 'تم استخدام رمز التحقق هذا مسبقاً ولا يمكن إعادة استخدامه. يرجى تسجيل الدخول لطلب رمز جديد.',
    };
  }

  if (params.invalidatedAtMs !== null) {
    return {
      ok: false,
      status: 'invalidated',
      httpStatus: 400,
      errorAr: 'تم إبطال هذا الرمز بعد إصدار رمز أحدث. يرجى استخدام آخر رمز وصلك عبر البريد الإلكتروني.',
    };
  }

  if (params.nowMs > params.expiresAtMs) {
    return {
      ok: false,
      status: 'expired',
      httpStatus: 400,
      errorAr: 'انتهت صلاحية رمز التحقق. اضغط على «إعادة إرسال الرمز» للحصول على رمز جديد.',
    };
  }

  if (params.attempts >= params.maxAttempts) {
    return {
      ok: false,
      status: 'locked',
      httpStatus: 429,
      remainingAttempts: 0,
      lockedNow: true,
      errorAr: 'تم تجاوز الحد الأقصى لمحاولات التحقق. يرجى طلب رمز جديد أو إعادة تسجيل الدخول.',
    };
  }

  if (!params.codeMatched) {
    const nextAttempts = params.attempts + 1;
    const remaining = Math.max(0, params.maxAttempts - nextAttempts);
    const lockedNow = remaining === 0;
    return {
      ok: false,
      status: 'mismatch',
      httpStatus: lockedNow ? 429 : 401,
      remainingAttempts: remaining,
      lockedNow,
      errorAr: lockedNow
        ? 'رمز التحقق غير صحيح وقد استنفدت جميع المحاولات المتاحة. يرجى طلب رمز تحقق جديد.'
        : `رمز التحقق غير صحيح. تبقّى لديك ${remaining} ${remaining === 1 ? 'محاولة' : 'محاولات'}.`,
    };
  }

  return {
    ok: true,
    status: 'valid',
    httpStatus: 200,
  };
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Strips any accidental 6-digit codes, SMTP passwords, or API secret tokens from error text before logging.
 */
export function sanitizeOtpLogText(text: string): string {
  return String(text || '')
    .replace(/\b\d{6}\b/g, '[REDACTED]')
    .replace(/(?:re_|sk-|gsk_|AIza)[A-Za-z0-9_-]{8,}/g, '[SECRET_REDACTED]')
    .replace(/(?:pass|password|auth)\s*[:=]\s*\S+/gi, '[CREDENTIAL_REDACTED]')
    .slice(0, 320);
}

export interface SmtpOtpEnvInput {
  host?: string | null;
  port?: string | number | null;
  secure?: string | boolean | null;
  user?: string | null;
  pass?: string | null;
  from?: string | null;
}

export interface SmtpOtpConfigValidation {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromEmail: string | null;
  fromHeader: string | null;
  missingEnvVars: string[];
  validationErrorAr?: string;
}

const SIMPLE_EMAIL_REGEX = /^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]{2,}$/;

function extractCleanEmailAddress(raw: string): string | null {
  const cleaned = String(raw || '').replace(/[\r\n]/g, '').trim();
  if (!cleaned) return null;
  const angleMatch = cleaned.match(/^[^<>\r\n]*<([^<>\s@\r\n]+@[^<>\s@\r\n]+\.[^<>\s@\r\n]{2,})>$/);
  const candidate = angleMatch ? angleMatch[1].trim() : cleaned;
  return SIMPLE_EMAIL_REGEX.test(candidate) ? candidate.toLowerCase() : null;
}

/**
 * Pure validator for Gmail SMTP (Nodemailer) environment variables.
 * Enforces all 6 required Secrets: SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM.
 * Strips spaces from Google App Passwords safely and prevents email header injection.
 */
export function validateSmtpOtpConfig(env: SmtpOtpEnvInput): SmtpOtpConfigValidation {
  const host = String(env.host ?? '').replace(/[\r\n]/g, '').trim();
  const portRaw = String(env.port ?? '').trim();
  const portNum = portRaw ? Number(portRaw) : NaN;
  const secureRaw =
    typeof env.secure === 'boolean'
      ? String(env.secure)
      : String(env.secure ?? '').trim().toLowerCase();
  const userRaw = String(env.user ?? '').replace(/[\r\n]/g, '').trim();
  const passRaw = String(env.pass ?? '').replace(/\s+/g, '').trim();
  const fromRaw = String(env.from ?? '').replace(/[\r\n]/g, '').trim();

  const missingEnvVars: string[] = [];
  if (!host) missingEnvVars.push('SMTP_HOST');
  if (!portRaw) missingEnvVars.push('SMTP_PORT');
  if (!secureRaw) missingEnvVars.push('SMTP_SECURE');
  if (!userRaw) missingEnvVars.push('SMTP_USER');
  if (!passRaw) missingEnvVars.push('SMTP_PASS');
  if (!fromRaw) missingEnvVars.push('SMTP_FROM');

  const validPort = Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535;
  const secure = secureRaw === 'true' || (secureRaw !== 'false' && portNum === 465);
  const userEmail = extractCleanEmailAddress(userRaw);
  const fromEmail = extractCleanEmailAddress(fromRaw);

  if (missingEnvVars.length > 0) {
    return {
      configured: false,
      host,
      port: validPort ? portNum : 465,
      secure,
      user: userEmail || userRaw,
      pass: passRaw,
      fromEmail,
      fromHeader: null,
      missingEnvVars,
      validationErrorAr: `إعدادات Gmail SMTP غير مكتملة على الخادم. المتغيرات الناقصة في Settings > Secrets: ${missingEnvVars.join('، ')}.`,
    };
  }

  if (!/^[a-zA-Z0-9.-]+$/.test(host)) {
    return {
      configured: false,
      host,
      port: validPort ? portNum : 465,
      secure,
      user: userEmail || userRaw,
      pass: passRaw,
      fromEmail,
      fromHeader: null,
      missingEnvVars: ['SMTP_HOST'],
      validationErrorAr: 'قيمة SMTP_HOST غير صالحة. استخدم smtp.gmail.com.',
    };
  }

  if (!validPort) {
    return {
      configured: false,
      host,
      port: 465,
      secure,
      user: userEmail || userRaw,
      pass: passRaw,
      fromEmail,
      fromHeader: null,
      missingEnvVars: ['SMTP_PORT'],
      validationErrorAr: 'قيمة SMTP_PORT غير صالحة. استخدم 465 مع SMTP_SECURE=true لخدمة Gmail SMTP.',
    };
  }

  if (!userEmail) {
    return {
      configured: false,
      host,
      port: portNum,
      secure,
      user: userRaw,
      pass: passRaw,
      fromEmail,
      fromHeader: null,
      missingEnvVars: ['SMTP_USER'],
      validationErrorAr: 'قيمة SMTP_USER يجب أن تكون عنوان بريد Gmail صالحاً.',
    };
  }

  if (!fromEmail) {
    return {
      configured: false,
      host,
      port: portNum,
      secure,
      user: userEmail,
      pass: passRaw,
      fromEmail: null,
      fromHeader: null,
      missingEnvVars: ['SMTP_FROM'],
      validationErrorAr: 'قيمة SMTP_FROM يجب أن تكون عنوان بريد Gmail صالحاً (مثل بريد المدير نفسه).',
    };
  }

  // Format clean display header while always preserving the exact verified Gmail sender address
  const hasDisplayName = fromRaw.includes('<') && fromRaw.includes('>');
  const fromHeader = hasDisplayName ? fromRaw : `"DABERHA AI" <${fromEmail}>`;

  return {
    configured: true,
    host,
    port: portNum,
    secure,
    user: userEmail,
    pass: passRaw,
    fromEmail,
    fromHeader,
    missingEnvVars: [],
  };
}

/**
 * Classifies Nodemailer / Gmail SMTP errors into clear, honest Arabic error messages
 * without leaking credentials or OTP codes.
 */
export function classifySmtpErrorAr(rawMessage: string, errorCode?: string): string {
  const combined = `${errorCode || ''} ${rawMessage || ''}`.toLowerCase();
  if (
    combined.includes('eauth') ||
    combined.includes('535') ||
    combined.includes('534') ||
    combined.includes('invalid login') ||
    combined.includes('username and password not accepted') ||
    combined.includes('application-specific password')
  ) {
    return 'فشلت مصادقة Gmail SMTP. تأكد من تفعيل التحقق بخطوتين في حساب Gmail واستخدام كلمة مرور التطبيقات (Google App Password) في SMTP_PASS.';
  }
  if (
    combined.includes('etimedout') ||
    combined.includes('econnrefused') ||
    combined.includes('enotfound') ||
    combined.includes('esocket') ||
    combined.includes('econnection')
  ) {
    return 'تعذّر الاتصال بخادم Gmail SMTP (smtp.gmail.com:465). تحقق من إعدادات SMTP_HOST و SMTP_PORT و SMTP_SECURE ثم حاول مجدداً.';
  }
  if (combined.includes('550') || combined.includes('553') || combined.includes('recipient')) {
    return 'رفض خادم البريد عنوان المستلم. تأكد من كتابة البريد الإلكتروني بشكل صحيح.';
  }
  return 'تعذّر إرسال رمز التحقق عبر Gmail SMTP حالياً. يرجى المحاولة مجدداً بعد لحظات.';
}

/**
 * Builds the official Arabic RTL responsive DABERHA AI OTP verification email.
 * Strictly zero mentions of external AI providers (Gemini, Google, Groq, OpenRouter, etc.).
 */
export function buildOtpEmailTemplate(params: {
  code: string;
  displayName?: string | null;
  expiryMinutes?: number;
  purpose?: 'login' | 'register';
}): { subject: string; html: string; text: string } {
  const safeCode = normalizeOtpInput(params.code);
  const minutes = clampInt(params.expiryMinutes, 1, 30, DEFAULT_OTP_POLICY.expiryMinutes);
  const nameRaw = (params.displayName || '').trim();
  const safeName = nameRaw ? escapeHtml(nameRaw) : '';
  const minutesLabel = minutes === 1 ? 'دقيقة واحدة' : minutes === 2 ? 'دقيقتين' : `${minutes} دقائق`;
  const isRegister = params.purpose === 'register';

  const subject = isRegister
    ? 'رمز التحقق لإنشاء حسابك في DABERHA AI'
    : 'رمز التحقق لتسجيل الدخول إلى DABERHA AI';
  const headingAr = isRegister ? 'تأكيد إنشاء الحساب' : 'تأكيد تسجيل الدخول';
  const introAr = isRegister
    ? 'تلقّينا طلباً لإنشاء حساب جديد في DABERHA AI. لإكمال التسجيل وتفعيل حسابك بأمان، يرجى إدخال رمز التحقق المكوّن من 6 أرقام في صفحة التحقق:'
    : 'تلقّينا طلباً لتسجيل الدخول إلى حسابك. لإكمال عملية الدخول بأمان، يرجى إدخال رمز التحقق المكوّن من 6 أرقام في صفحة التحقق:';
  const securityWarningText = isRegister
    ? 'لا تشارك هذا الرمز مع أي شخص آخر. فريق DABERHA AI لن يطلب منك هذا الرمز أبداً. إذا لم تكن أنت من طلب إنشاء حساب، يمكنك تجاهل هذه الرسالة بأمان.'
    : 'لا تشارك هذا الرمز مع أي شخص آخر. فريق DABERHA AI لن يطلب منك هذا الرمز أبداً. إذا لم تكن أنت من حاول تسجيل الدخول، يُنصح بتغيير كلمة المرور فوراً.';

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
          <!-- Header with DABERHA AI Brand Identity -->
          <tr>
            <td style="background:linear-gradient(135deg,#0B1120 0%,#0F172A 55%,#0C2540 100%);padding:26px 28px;border-bottom:1px solid #1E293B;text-align:center;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center" style="margin:0 auto 12px auto;">
                <tr>
                  <td style="width:42px;height:42px;border-radius:12px;background:linear-gradient(135deg,#38BDF8,#6366F1);text-align:center;vertical-align:middle;font-size:20px;font-weight:800;color:#020617;letter-spacing:-0.5px;">
                    D
                  </td>
                  <td style="padding-right:12px;text-align:right;">
                    <div style="font-size:21px;font-weight:800;color:#FFFFFF;letter-spacing:0.4px;">DABERHA AI</div>
                    <div style="font-size:12px;color:#38BDF8;">منصة الذكاء الاصطناعي العربية</div>
                  </td>
                </tr>
              </table>
              <h1 style="margin:10px 0 0 0;font-size:22px;font-weight:800;color:#F8FAFC;">${headingAr}</h1>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding:28px 28px 24px 28px;text-align:right;line-height:1.8;">
              <p style="margin:0 0 12px 0;font-size:16px;font-weight:700;color:#FFFFFF;">
                مرحباً بك في DABERHA AI${safeName ? `، ${safeName}` : ''}
              </p>
              <p style="margin:0 0 22px 0;font-size:14px;color:#CBD5E1;">
                ${introAr}
              </p>

              <!-- 6-Digit Code Container -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 22px 0;">
                <tr>
                  <td align="center" style="background-color:#070B14;border:1.5px solid #38BDF8;border-radius:14px;padding:20px 16px;">
                    <div style="font-size:12px;color:#94A3B8;margin-bottom:8px;">رمز التحقق الخاص بك</div>
                    <div dir="ltr" style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:34px;font-weight:800;letter-spacing:10px;color:#38BDF8;line-height:1.2;">
                      ${safeCode}
                    </div>
                  </td>
                </tr>
              </table>

              <!-- Validity & Security Notice -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 16px 0;background-color:#172554;border:1px solid #1D4ED8;border-radius:12px;">
                <tr>
                  <td style="padding:12px 16px;font-size:13px;color:#DBEAFE;">
                    <strong>مدة صلاحية الرمز:</strong> ${minutesLabel} فقط، ويُستخدم لمرة واحدة فقط.
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 8px 0;background-color:#2A1215;border:1px solid #7F1D1D;border-radius:12px;">
                <tr>
                  <td style="padding:12px 16px;font-size:13px;color:#FECACA;">
                    <strong>تنبيه أمني مهم:</strong> ${securityWarningText}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:18px 28px;background-color:#0B1120;border-top:1px solid #1E293B;text-align:center;font-size:12px;color:#64748B;">
              رسالة أمنية تلقائية من منصة DABERHA AI · جميع الحقوق محفوظة
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `DABERHA AI — ${headingAr}`,
    '',
    `مرحباً بك في DABERHA AI${nameRaw ? `، ${nameRaw}` : ''}`,
    '',
    `رمز التحقق الخاص بك هو: ${safeCode}`,
    `مدة صلاحية الرمز: ${minutesLabel} فقط (يُستخدم لمرة واحدة).`,
    '',
    `تنبيه أمني: ${securityWarningText}`,
  ].join('\n');

  return { subject, html, text };
}
