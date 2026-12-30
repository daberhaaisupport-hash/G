import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOtpEmailTemplate,
  classifySmtpErrorAr,
  DEFAULT_OTP_POLICY,
  evaluateOtpChallengeState,
  formatCountdownClock,
  isValidSixDigitOtp,
  maskEmailAddress,
  normalizeOtpInput,
  parseCookieHeader,
  sanitizeOtpLogText,
  sanitizeOtpPolicySettings,
  validateSmtpOtpConfig,
} from './otpAuthLogic.ts';

test('maskEmailAddress hides local-part characters safely for standard and short emails', () => {
  assert.equal(maskEmailAddress('axr5984@gmail.com'), 'ax***4@gmail.com');
  assert.equal(maskEmailAddress('ali@daberha.ai'), 'a***i@daberha.ai');
  assert.equal(maskEmailAddress('ab@example.com'), 'a***@example.com');
  assert.equal(maskEmailAddress('invalid'), '***@***');
});

test('normalizeOtpInput converts Arabic-Indic/Persian digits and strips non-digits to 6 chars', () => {
  assert.equal(normalizeOtpInput('١٢٣٤٥٦'), '123456');
  assert.equal(normalizeOtpInput('۱۲۳-۴۵۶-۷۸'), '123456');
  assert.equal(normalizeOtpInput(' 48 92 01 '), '489201');
  assert.equal(isValidSixDigitOtp(normalizeOtpInput('١٢٣٤٥٦')), true);
  assert.equal(isValidSixDigitOtp(normalizeOtpInput('12345')), false);
});

test('sanitizeOtpPolicySettings clamps bounds and preserves safe defaults', () => {
  const defaults = sanitizeOtpPolicySettings({});
  assert.deepEqual(defaults, DEFAULT_OTP_POLICY);

  const clamped = sanitizeOtpPolicySettings({
    otpEnabled: 'false',
    expiryMinutes: 99,
    resendCooldownSeconds: 5,
    maxAttempts: 50,
    sessionDurationDays: 0,
  });
  assert.equal(clamped.otpEnabled, false);
  assert.equal(clamped.expiryMinutes, 30);
  assert.equal(clamped.resendCooldownSeconds, 30);
  assert.equal(clamped.maxAttempts, 10);
  assert.equal(clamped.sessionDurationDays, 1);
});

test('buildOtpEmailTemplate produces branded Arabic RTL email with zero AI vendor mentions', () => {
  const tpl = buildOtpEmailTemplate({
    code: '482910',
    displayName: 'أحمد <script>alert(1)</script>',
    expiryMinutes: 5,
  });

  assert.equal(tpl.subject, 'رمز التحقق لتسجيل الدخول إلى DABERHA AI');
  assert.match(tpl.html, /dir="rtl"/);
  assert.match(tpl.html, /DABERHA AI/);
  assert.match(tpl.html, /تأكيد تسجيل الدخول/);
  assert.match(tpl.html, /مرحباً بك في DABERHA AI/);
  assert.match(tpl.html, /482910/);
  assert.match(tpl.html, /5 دقائق/);
  assert.match(tpl.html, /لا تشارك/);
  // Must escape HTML in display name
  assert.equal(tpl.html.includes('<script>'), false);

  // Strict requirement: zero mentions of Gemini, Google, Groq, OpenRouter, Claude, OpenAI
  const forbidden = /(gemini|google|groq|openrouter|anthropic|openai|claude)/i;
  assert.equal(forbidden.test(tpl.html), false);
  assert.equal(forbidden.test(tpl.text), false);
  assert.equal(forbidden.test(tpl.subject), false);
});

test('evaluateOtpChallengeState enforces single-use, invalidation, expiry, max attempts, and mismatch', () => {
  const now = 1_700_000_000_000;
  const future = now + 5 * 60_000;
  const past = now - 1000;

  // 1. Valid code
  const valid = evaluateOtpChallengeState({
    usedAtMs: null,
    invalidatedAtMs: null,
    expiresAtMs: future,
    nowMs: now,
    attempts: 0,
    maxAttempts: 5,
    codeMatched: true,
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.status, 'valid');

  // 2. Wrong code decrements remaining attempts
  const wrong = evaluateOtpChallengeState({
    usedAtMs: null,
    invalidatedAtMs: null,
    expiresAtMs: future,
    nowMs: now,
    attempts: 1,
    maxAttempts: 5,
    codeMatched: false,
  });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.status, 'mismatch');
  assert.equal(wrong.remainingAttempts, 3);
  assert.equal(wrong.httpStatus, 401);

  // 3. Final failed attempt locks challenge
  const finalWrong = evaluateOtpChallengeState({
    usedAtMs: null,
    invalidatedAtMs: null,
    expiresAtMs: future,
    nowMs: now,
    attempts: 4,
    maxAttempts: 5,
    codeMatched: false,
  });
  assert.equal(finalWrong.ok, false);
  assert.equal(finalWrong.lockedNow, true);
  assert.equal(finalWrong.httpStatus, 429);

  // 4. Reused code rejected
  const reused = evaluateOtpChallengeState({
    usedAtMs: now - 5000,
    invalidatedAtMs: null,
    expiresAtMs: future,
    nowMs: now,
    attempts: 0,
    maxAttempts: 5,
    codeMatched: true,
  });
  assert.equal(reused.ok, false);
  assert.equal(reused.status, 'reused');

  // 5. Invalidated (superseded by resend) rejected
  const invalidated = evaluateOtpChallengeState({
    usedAtMs: null,
    invalidatedAtMs: now - 2000,
    expiresAtMs: future,
    nowMs: now,
    attempts: 0,
    maxAttempts: 5,
    codeMatched: true,
  });
  assert.equal(invalidated.ok, false);
  assert.equal(invalidated.status, 'invalidated');

  // 6. Expired code rejected
  const expired = evaluateOtpChallengeState({
    usedAtMs: null,
    invalidatedAtMs: null,
    expiresAtMs: past,
    nowMs: now,
    attempts: 0,
    maxAttempts: 5,
    codeMatched: true,
  });
  assert.equal(expired.ok, false);
  assert.equal(expired.status, 'expired');
});

test('parseCookieHeader and formatCountdownClock and sanitizeOtpLogText work safely', () => {
  const cookies = parseCookieHeader('foo=bar; daberha_session=abc123token%3D; theme=dark');
  assert.equal(cookies.daberha_session, 'abc123token=');
  assert.equal(cookies.foo, 'bar');
  assert.deepEqual(parseCookieHeader(undefined), {});

  assert.equal(formatCountdownClock(299), '04:59');
  assert.equal(formatCountdownClock(5), '00:05');
  assert.equal(formatCountdownClock(-10), '00:00');

  const sanitized = sanitizeOtpLogText('Error sending 482910 with key re_1234567890abcd');
  assert.equal(sanitized.includes('482910'), false);
  assert.equal(sanitized.includes('re_1234567890abcd'), false);
});

test('validateSmtpOtpConfig enforces all 6 Gmail SMTP secrets, strips App Password spaces, and validates emails', () => {
  const empty = validateSmtpOtpConfig({});
  assert.equal(empty.configured, false);
  assert.deepEqual(empty.missingEnvVars, [
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_SECURE',
    'SMTP_USER',
    'SMTP_PASS',
    'SMTP_FROM',
  ]);

  const invalidEmail = validateSmtpOtpConfig({
    host: 'smtp.gmail.com',
    port: '465',
    secure: 'true',
    user: 'not-an-email',
    pass: 'abcd efgh ijkl mnop',
    from: 'admin@gmail.com',
  });
  assert.equal(invalidEmail.configured, false);
  assert.deepEqual(invalidEmail.missingEnvVars, ['SMTP_USER']);

  const valid = validateSmtpOtpConfig({
    host: 'smtp.gmail.com',
    port: '465',
    secure: 'true',
    user: 'axr5984@gmail.com',
    pass: 'abcd efgh ijkl mnop',
    from: 'axr5984@gmail.com',
  });
  assert.equal(valid.configured, true);
  assert.equal(valid.host, 'smtp.gmail.com');
  assert.equal(valid.port, 465);
  assert.equal(valid.secure, true);
  assert.equal(valid.user, 'axr5984@gmail.com');
  assert.equal(valid.pass, 'abcdefghijklmnop');
  assert.equal(valid.fromEmail, 'axr5984@gmail.com');
  assert.equal(valid.fromHeader, '"DABERHA AI" <axr5984@gmail.com>');
  assert.deepEqual(valid.missingEnvVars, []);

  assert.match(classifySmtpErrorAr('Invalid login: 535-5.7.8 Username and Password not accepted', 'EAUTH'), /App Password/);
  assert.match(classifySmtpErrorAr('Connection timeout', 'ETIMEDOUT'), /smtp\.gmail\.com/);
});

test('buildOtpEmailTemplate supports register purpose with Arabic RTL branding and zero AI vendor mentions', () => {
  const regTpl = buildOtpEmailTemplate({
    code: '918273',
    displayName: 'نور',
    expiryMinutes: 5,
    purpose: 'register',
  });
  assert.equal(regTpl.subject, 'رمز التحقق لإنشاء حسابك في DABERHA AI');
  assert.match(regTpl.html, /تأكيد إنشاء الحساب/);
  assert.match(regTpl.html, /918273/);
  assert.equal(/(gemini|google|groq|openrouter|anthropic|openai|claude)/i.test(regTpl.html), false);
});
