import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatCountdownClock, normalizeOtpInput } from '../utils/otpAuthLogic';
import { peekPendingAuthDraft } from '../utils/pendingAuthDraft';
import { parseJsonResponse } from '../utils/safeJson';
import { BrandLogo } from './BrandLogo';
import type { AppRoute } from './Navbar';

interface OtpVerificationViewProps {
  onNavigate: (next: AppRoute) => void;
  onOpenLogin: () => void;
}

const DIGIT_SLOTS = [0, 1, 2, 3, 4, 5] as const;

export function OtpVerificationView({ onNavigate, onOpenLogin }: OtpVerificationViewProps) {
  const {
    user,
    pendingOtpChallenge,
    verifyLoginOtp,
    resendLoginOtp,
    clearPendingOtp,
  } = useAuth();

  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [challengeStatus, setChallengeStatus] = useState<
    'pending' | 'expired' | 'used' | 'invalidated' | 'locked'
  >('pending');
  const [remainingAttempts, setRemainingAttempts] = useState<number | null>(
    pendingOtpChallenge?.maxAttempts ?? null
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  // Track live 1-second clock for expiry & resend cooldown timers
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Track online/offline status for immediate Arabic feedback
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Sync active challenge status with server on mount or when challengeToken rotates (resend)
  useEffect(() => {
    if (!pendingOtpChallenge?.challengeToken) return;
    setRemainingAttempts(pendingOtpChallenge.maxAttempts);
    setChallengeStatus('pending');
    inputRefs.current[0]?.focus();

    let cancelled = false;
    const checkStatus = async () => {
      try {
        const res = await fetch('/api/auth/otp/status', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ challengeToken: pendingOtpChallenge.challengeToken }),
        });
        const parsed = await parseJsonResponse<{
          active: boolean;
          status: 'pending' | 'expired' | 'used' | 'invalidated' | 'locked' | 'invalid';
          remainingAttempts?: number;
        }>(res);
        if (cancelled || !parsed.data) return;
        if (typeof parsed.data.remainingAttempts === 'number') {
          setRemainingAttempts(parsed.data.remainingAttempts);
        }
        if (parsed.data.status !== 'pending' && parsed.data.status !== 'invalid') {
          setChallengeStatus(parsed.data.status);
        }
      } catch {
        // Ignore transient status sync error
      }
    };
    void checkStatus();
    return () => {
      cancelled = true;
    };
  }, [pendingOtpChallenge?.challengeToken, pendingOtpChallenge?.maxAttempts]);

  const expirySecondsLeft = useMemo(() => {
    if (!pendingOtpChallenge) return 0;
    const ms = new Date(pendingOtpChallenge.expiresAt).getTime() - nowMs;
    return Math.max(0, Math.ceil(ms / 1000));
  }, [pendingOtpChallenge, nowMs]);

  const resendSecondsLeft = useMemo(() => {
    if (!pendingOtpChallenge) return 0;
    const ms = new Date(pendingOtpChallenge.resendAvailableAt).getTime() - nowMs;
    return Math.max(0, Math.ceil(ms / 1000));
  }, [pendingOtpChallenge, nowMs]);

  const isExpired = expirySecondsLeft <= 0 || challengeStatus === 'expired';
  const isLocked = challengeStatus === 'locked' || remainingAttempts === 0;
  const fullCode = digits.join('');
  const canSubmit =
    Boolean(pendingOtpChallenge) &&
    fullCode.length === 6 &&
    !busy &&
    !isExpired &&
    !isLocked &&
    challengeStatus === 'pending' &&
    isOnline;

  const focusBox = (index: number) => {
    const clamped = Math.max(0, Math.min(5, index));
    inputRefs.current[clamped]?.focus();
    inputRefs.current[clamped]?.select();
  };

  const handleDigitChange = (index: number, rawValue: string) => {
    setError(null);
    const cleaned = normalizeOtpInput(rawValue);

    if (!cleaned) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    // Handle multi-digit paste or iOS/Android SMS/Email OTP autofill
    if (cleaned.length > 1) {
      const next = ['', '', '', '', '', ''];
      for (let i = 0; i < Math.min(6, cleaned.length); i++) {
        next[i] = cleaned[i];
      }
      setDigits(next);
      focusBox(Math.min(5, cleaned.length - 1));
      return;
    }

    setDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned[0];
      return next;
    });
    if (index < 5) {
      focusBox(index + 1);
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        e.preventDefault();
        setDigits((prev) => {
          const next = [...prev];
          next[index] = '';
          return next;
        });
      } else if (index > 0) {
        e.preventDefault();
        setDigits((prev) => {
          const next = [...prev];
          next[index - 1] = '';
          return next;
        });
        focusBox(index - 1);
      }
      return;
    }

    if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      focusBox(index - 1);
    } else if (e.key === 'ArrowRight' && index < 5) {
      e.preventDefault();
      focusBox(index + 1);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = normalizeOtpInput(e.clipboardData.getData('text'));
    if (!pasted) return;
    setError(null);
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < Math.min(6, pasted.length); i++) {
      next[i] = pasted[i];
    }
    setDigits(next);
    focusBox(Math.min(5, pasted.length - 1));
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingOtpChallenge) return;

    if (!isOnline) {
      setError('أنت غير متصل بالإنترنت حالياً. يرجى استعادة الاتصال ثم المحاولة مجدداً.');
      return;
    }
    if (isExpired) {
      setError('انتهت صلاحية رمز التحقق. يرجى الضغط على «إعادة إرسال الرمز» للحصول على رمز جديد.');
      return;
    }
    if (fullCode.length !== 6) {
      setError('يرجى إدخال جميع الأرقام الستة لرمز التحقق.');
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);

    const res = await verifyLoginOtp(pendingOtpChallenge.challengeToken, fullCode);
    setBusy(false);

    if (!res.ok) {
      setError(res.error || 'رمز التحقق غير صحيح.');
      if (typeof res.remainingAttempts === 'number') {
        setRemainingAttempts(res.remainingAttempts);
      }
      if (res.code === 'expired') setChallengeStatus('expired');
      else if (res.code === 'locked') setChallengeStatus('locked');
      else if (res.code === 'reused') setChallengeStatus('used');
      else if (res.code === 'invalidated') setChallengeStatus('invalidated');

      if (res.code === 'mismatch') {
        setDigits(['', '', '', '', '', '']);
        window.setTimeout(() => focusBox(0), 20);
      }
      return;
    }

    const pendingDraft = peekPendingAuthDraft();
    setNotice(
      res.message ||
        (pendingDraft
          ? 'تم التحقق من هويتك وتسجيل الدخول بنجاح! جارٍ إعادتك لإكمال رسالتك...'
          : 'تم التحقق من هويتك وتسجيل الدخول بنجاح! جارٍ فتح لوحة التحكم...')
    );
    window.setTimeout(() => {
      if (pendingDraft?.routePath) {
        const cleanPath = pendingDraft.routePath.split('?')[0].replace(/\/+$/, '') || '/';
        if (cleanPath === '/free-ai') {
          onNavigate({ page: 'free-ai' });
          return;
        }
        if (cleanPath.startsWith('/tools/')) {
          onNavigate({ page: 'tool', slug: cleanPath.slice('/tools/'.length) || 'chat' });
          return;
        }
        if (cleanPath === '/') {
          onNavigate({ page: 'home' });
          return;
        }
      }
      onNavigate({ page: 'dashboard' });
    }, 650);
  };

  const handleResend = async () => {
    if (!pendingOtpChallenge || resending || resendSecondsLeft > 0) return;
    setResending(true);
    setError(null);
    setNotice(null);

    const res = await resendLoginOtp(pendingOtpChallenge.challengeToken);
    setResending(false);

    if (!res.ok) {
      setError(res.error || 'تعذّر إعادة إرسال رمز التحقق.');
      return;
    }

    setDigits(['', '', '', '', '', '']);
    setChallengeStatus('pending');
    setRemainingAttempts(res.challenge?.maxAttempts ?? 5);
    setNotice(res.message || 'تم إرسال رمز تحقق جديد إلى بريدك الإلكتروني.');
    window.setTimeout(() => focusBox(0), 30);
  };

  const handleBackToLogin = () => {
    clearPendingOtp();
    onNavigate({ page: 'home' });
    window.setTimeout(() => onOpenLogin(), 40);
  };

  // Already authenticated state
  if (user && !pendingOtpChallenge) {
    return (
      <main className="max-w-lg mx-auto px-4 py-14 sm:py-20">
        <div className="rounded-3xl glass-panel border-emerald-400/25 p-7 sm:p-9 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center">
            <ShieldCheck className="w-7 h-7 text-emerald-300" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold text-white">تم تسجيل دخولك بنجاح</h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              جلستك نشطة ومحمية لحساب{' '}
              <span className="font-mono text-sky-300" dir="ltr">
                {user.email}
              </span>
              .
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate({ page: 'dashboard' })}
              className="px-6 py-2.5 rounded-xl neon-btn-primary text-sm font-semibold"
            >
              الانتقال إلى لوحة التحكم
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'home' })}
              className="px-5 py-2.5 rounded-xl neon-btn-glass text-sm text-slate-200"
            >
              الصفحة الرئيسية
            </button>
          </div>
        </div>
      </main>
    );
  }

  // Direct access guard: prevent bypassing login step
  if (!pendingOtpChallenge) {
    return (
      <main className="max-w-lg mx-auto px-4 py-14 sm:py-20">
        <div className="rounded-3xl glass-panel border-sky-400/20 p-7 sm:p-9 text-center space-y-5">
          <div className="flex justify-center">
            <BrandLogo size={36} showWordmark />
          </div>
          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center">
            <KeyRound className="w-7 h-7 text-amber-300" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold text-white">
              يلزم تسجيل الدخول أولاً
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              لا توجد جلسة تحقق OTP نشطة حالياً. يرجى إدخال بريدك الإلكتروني وكلمة المرور أولاً ليتم
              إرسال رمز التحقق المكوّن من 6 أرقام إلى بريدك.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleBackToLogin}
              className="px-6 py-2.5 rounded-xl neon-btn-primary text-sm font-semibold inline-flex items-center gap-2"
            >
              <span>تسجيل الدخول الآن</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'home' })}
              className="px-5 py-2.5 rounded-xl neon-btn-glass text-sm text-slate-200"
            >
              العودة للرئيسية
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-lg mx-auto px-4 py-10 sm:py-16">
      <div className="rounded-3xl glass-panel border-sky-400/25 p-6 sm:p-9 shadow-[0_28px_80px_-28px_rgba(56,189,248,0.35)] space-y-6">
        {/* Header */}
        <div className="text-center space-y-3">
          <div className="flex justify-center">
            <BrandLogo size={34} showWordmark />
          </div>
          <div className="w-14 h-14 mx-auto rounded-2xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center shadow-[0_0_28px_-8px_rgba(56,189,248,0.65)]">
            <Mail className="w-7 h-7 text-sky-300" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
              تحقق من بريدك الإلكتروني
            </h1>
            <p className="text-sm text-slate-300">
              {pendingOtpChallenge.purpose === 'register'
                ? 'أرسلنا رمز التحقق إلى بريدك الإلكتروني لإكمال إنشاء حسابك'
                : 'أرسلنا رمز التحقق إلى بريدك الإلكتروني'}
            </p>
          </div>

          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-xl bg-white/[0.04] border border-white/10 text-xs sm:text-sm text-sky-300 font-mono">
            <span dir="ltr">{pendingOtpChallenge.maskedEmail}</span>
          </div>
        </div>

        {/* Offline warning */}
        {!isOnline && (
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs sm:text-sm flex items-start gap-2.5">
            <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <span>انقطع الاتصال بالإنترنت. يرجى إعادة الاتصال لإتمام التحقق من الرمز.</span>
          </div>
        )}

        {/* Error & Success banners */}
        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs sm:text-sm flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs sm:text-sm flex items-start gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            <span>{notice}</span>
          </div>
        )}

        {/* 6-Digit OTP Input Form */}
        <form onSubmit={handleVerifySubmit} className="space-y-5">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>أدخل الرمز المكوّن من 6 أرقام</span>
              {remainingAttempts !== null && (
                <span className="text-slate-400">
                  المحاولات المتبقية:{' '}
                  <strong className="text-slate-200 font-mono">{remainingAttempts}</strong>
                </span>
              )}
            </div>

            <div
              dir="ltr"
              className="grid grid-cols-6 gap-2 sm:gap-3"
              aria-label="خانات رمز التحقق المكون من 6 أرقام"
            >
              {DIGIT_SLOTS.map((slot) => (
                <input
                  key={slot}
                  ref={(el) => {
                    inputRefs.current[slot] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete={slot === 0 ? 'one-time-code' : 'off'}
                  maxLength={6}
                  disabled={busy || isLocked}
                  aria-label={`الرقم ${slot + 1} من رمز التحقق`}
                  value={digits[slot]}
                  onChange={(e) => handleDigitChange(slot, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(slot, e)}
                  onPaste={handlePaste}
                  onFocus={(e) => e.currentTarget.select()}
                  className={`h-13 sm:h-15 w-full rounded-xl bg-[#070B14] border text-center font-mono text-xl sm:text-2xl font-bold text-white transition-all focus:outline-none ${
                    digits[slot]
                      ? 'border-sky-400 shadow-[0_0_20px_-8px_rgba(56,189,248,0.6)]'
                      : 'border-white/15 focus:border-sky-400'
                  } disabled:opacity-50`}
                />
              ))}
            </div>
          </div>

          {/* Live Expiry Countdown */}
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07] text-xs">
            <div className="flex items-center gap-2 text-slate-300">
              <Clock
                className={`w-4 h-4 ${
                  isExpired
                    ? 'text-rose-400'
                    : expirySecondsLeft <= 60
                      ? 'text-amber-400'
                      : 'text-sky-400'
                }`}
              />
              <span>
                {isExpired ? 'انتهت صلاحية الرمز الحالي' : 'مدة صلاحية الرمز المتبقية'}
              </span>
            </div>
            <span
              dir="ltr"
              className={`font-mono font-bold tabular-nums text-sm ${
                isExpired
                  ? 'text-rose-400'
                  : expirySecondsLeft <= 60
                    ? 'text-amber-300'
                    : 'text-sky-300'
              }`}
            >
              {formatCountdownClock(expirySecondsLeft)}
            </span>
          </div>

          {/* Primary Confirm Button */}
          <button
            type="submit"
            disabled={!canSubmit}
            className="w-full py-3 px-4 rounded-xl neon-btn-primary font-semibold text-sm sm:text-base flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>تأكيد الرمز</span>
          </button>
        </form>

        {/* Resend & Back Controls */}
        <div className="pt-4 border-t border-white/10 space-y-3">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs sm:text-sm">
            <span className="text-slate-400">لم يصلك الرمز أو انتهت صلاحيته؟</span>
            <button
              type="button"
              onClick={() => void handleResend()}
              disabled={resending || resendSecondsLeft > 0 || !isOnline}
              className="inline-flex items-center gap-1.5 font-semibold text-sky-400 hover:text-sky-300 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors"
            >
              {resending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>
                {resendSecondsLeft > 0
                  ? `إعادة الإرسال بعد ${formatCountdownClock(resendSecondsLeft)}`
                  : 'إعادة إرسال الرمز'}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleBackToLogin}
            className="w-full py-2.5 px-4 rounded-xl neon-btn-glass text-xs sm:text-sm text-slate-300 hover:text-white flex items-center justify-center gap-2"
          >
            <ArrowRight className="w-4 h-4" />
            <span>الرجوع إلى تسجيل الدخول</span>
          </button>
        </div>

        {/* Security Note */}
        <p className="text-[11px] text-slate-500 text-center leading-relaxed">
          بعد نجاح التحقق، سيتم حفظ جلستك بأمان عبر ملفات تعريف ارتباط مشفّرة (HttpOnly) حتى لا
          تضطر لإدخال الرمز في كل مرة على هذا الجهاز.
        </p>
      </div>
    </main>
  );
}
