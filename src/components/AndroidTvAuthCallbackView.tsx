import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
  Tv,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  TV_OAUTH_PENDING_STORAGE_KEY,
  buildTvAuthCallbackUrl,
  parseTvAuthCallbackParams,
  parseTvPendingAuthState,
} from '../utils/androidTvAuthLogic';
import { sanitizeMobileReturnTo } from '../utils/mobileAuthCallbackLogic';
import { normalizeOtpInput } from '../utils/otpAuthLogic';
import { BrandLogo } from './BrandLogo';
import type { AppRoute } from './Navbar';

interface AndroidTvAuthCallbackViewProps {
  onNavigate: (next: AppRoute) => void;
}

function mapSafePathToAppRoute(safePath: string): AppRoute {
  const clean = safePath.split('?')[0].replace(/\/+$/, '') || '/';
  if (clean === '/dashboard') return { page: 'dashboard' };
  if (clean === '/pricing') return { page: 'pricing' };
  if (clean === '/subscription') return { page: 'subscription' };
  if (clean === '/free-ai') return { page: 'free-ai' };
  if (clean === '/discover') return { page: 'discover' };
  if (clean === '/agents') return { page: 'agents' };
  if (clean === '/history') return { page: 'history' };
  if (clean === '/favorites') return { page: 'favorites' };
  if (clean === '/settings') return { page: 'settings' };
  if (clean === '/api-center') return { page: 'api-center' };
  if (clean === '/workspace') return { page: 'workspace' };
  if (clean === '/project-master') return { page: 'project-master' };
  if (clean === '/support') return { page: 'support' };
  if (clean === '/download') return { page: 'download' };
  if (clean.startsWith('/tools/')) {
    const slug = clean.slice('/tools/'.length) || 'chat';
    return { page: 'tool', slug };
  }
  return { page: 'home' };
}

function readStoredPendingReturnTo(): string | null {
  try {
    const raw =
      window.localStorage.getItem(TV_OAUTH_PENDING_STORAGE_KEY) ||
      window.sessionStorage.getItem(TV_OAUTH_PENDING_STORAGE_KEY);
    const parsed = parseTvPendingAuthState(raw);
    return parsed ? parsed.returnTo : null;
  } catch {
    return null;
  }
}

function clearStoredPendingTvOAuth(): void {
  try {
    window.localStorage.removeItem(TV_OAUTH_PENDING_STORAGE_KEY);
    window.sessionStorage.removeItem(TV_OAUTH_PENDING_STORAGE_KEY);
  } catch {
    // ignore storage errors on restricted TV browsers
  }
}

/**
 * Dedicated Android TV Same-Tab OAuth Redirect & Return Handler (`/auth/tv-callback`).
 *
 * Eliminates the blank white screen on Android TV Chrome / TV browsers by:
 * 1. Running Google OAuth strictly in the SAME tab (`signInWithRedirect`) — never spawning
 *    detached popup tabs that fail to close on Android TV.
 * 2. Replacing `?action=start` with `?from=tv` via `history.replaceState` BEFORE leaving to
 *    Google so returning never loops.
 * 3. Consuming `getRedirectResult` + `onAuthStateChanged` + `/api/auth/google-sync` to write
 *    an Android-TV-compatible `HttpOnly; SameSite=Lax` cookie and verify `/api/auth/session`.
 * 4. Providing D-Pad focusable recovery (popup fallback + inline Email/OTP login) if a newer
 *    Android TV Chrome version partitioned third-party Firebase redirect storage.
 */
export function AndroidTvAuthCallbackView({ onNavigate }: AndroidTvAuthCallbackViewProps) {
  const {
    user,
    loading: authLoading,
    loginWithGoogle,
    completeAndroidTvGoogleSession,
    loginWithEmail,
    verifyLoginOtp,
    resendLoginOtp,
    pendingOtpChallenge,
    clearPendingOtp,
    refreshProfile,
  } = useAuth();

  const initialState = useMemo(() => {
    const search = typeof window !== 'undefined' ? window.location.search : '';
    const parsed = parseTvAuthCallbackParams(search);
    const storedReturn = typeof window !== 'undefined' ? readStoredPendingReturnTo() : null;
    const effectiveReturnTo =
      parsed.returnTo !== '/' ? parsed.returnTo : sanitizeMobileReturnTo(storedReturn);
    return { ...parsed, effectiveReturnTo };
  }, []);

  const [phase, setPhase] = useState<'starting' | 'completing' | 'success' | 'needs_action' | 'error'>(
    initialState.action === 'start' ? 'starting' : 'completing'
  );
  const [message, setMessage] = useState<string>(
    initialState.action === 'start'
      ? 'جارٍ تحويلك إلى تسجيل الدخول الآمن بحساب Google في نفس النافذة...'
      : 'جارٍ إكمال تسجيل الدخول وتثبيت جلستك على جهاز Android TV...'
  );
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [showEmailFallback, setShowEmailFallback] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [busyForm, setBusyForm] = useState(false);
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const startedRef = useRef(false);
  const completedRef = useRef(false);
  const formRenderedAtRef = useRef<number>(Date.now());
  const primaryActionRef = useRef<HTMLButtonElement | null>(null);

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

  // Auto-focus primary button for TV Remote D-Pad usability
  useEffect(() => {
    if (phase === 'needs_action' || phase === 'error' || phase === 'success') {
      const id = window.setTimeout(() => {
        primaryActionRef.current?.focus();
      }, 80);
      return () => window.clearTimeout(id);
    }
  }, [phase]);

  const navigateBackCleanly = useCallback(
    (destination: string) => {
      const safeDest = sanitizeMobileReturnTo(destination);
      clearStoredPendingTvOAuth();
      onNavigate(mapSafePathToAppRoute(safeDest));
    },
    [onNavigate]
  );

  // MODE A: `?action=start` — Replace URL cleanly first so return NEVER loops, then start same-tab redirect
  useEffect(() => {
    if (initialState.action !== 'start') return;
    if (startedRef.current) return;
    startedRef.current = true;

    const launchRedirect = async () => {
      try {
        const cleanReturnUrl = buildTvAuthCallbackUrl({
          action: 'complete',
          returnTo: initialState.effectiveReturnTo,
          fromApk: initialState.fromApk,
        });
        window.history.replaceState({}, '', cleanReturnUrl);
      } catch {
        // ignore history API restriction
      }

      const res = await loginWithGoogle({
        forceRedirectOnly: true,
        returnTo: initialState.effectiveReturnTo,
      });

      if (!res.ok) {
        setPhase('error');
        setErrorDetail(res.error || 'تعذّر بدء تسجيل الدخول بحساب Google على متصفح التلفزيون.');
        setMessage('يمكنك إعادة المحاولة أو تسجيل الدخول مباشرة بالبريد الإلكتروني أدناه.');
      }
    };

    void launchRedirect();
  }, [initialState.action, initialState.effectiveReturnTo, initialState.fromApk, loginWithGoogle]);

  // MODE B: Returning from Google OAuth — complete session & verify HttpOnly cookie, NEVER white screen
  useEffect(() => {
    if (initialState.action === 'start') return;
    if (completedRef.current) return;

    if (initialState.status === 'cancelled') {
      completedRef.current = true;
      clearStoredPendingTvOAuth();
      setPhase('needs_action');
      setMessage('تم إلغاء عملية تسجيل الدخول قبل إتمامها. يمكنك المحاولة مجدداً أو العودة إلى DABERHA AI.');
      return;
    }

    if (initialState.status === 'error') {
      completedRef.current = true;
      clearStoredPendingTvOAuth();
      setPhase('error');
      setMessage('تعذّر إكمال تسجيل الدخول من المتصفح. جرّب مرة أخرى أو استخدم البريد الإلكتروني.');
      return;
    }

    // If session cookie is already active when landing back on /auth/tv-callback
    if (!authLoading && user) {
      completedRef.current = true;
      setPhase('success');
      setMessage('تم تسجيل الدخول وتثبيت جلستك بنجاح! جارٍ إعادتك إلى DABERHA AI...');
      const timer = window.setTimeout(() => {
        navigateBackCleanly(initialState.effectiveReturnTo);
      }, 450);
      return () => window.clearTimeout(timer);
    }

    if (authLoading) return;
    completedRef.current = true;

    let cancelled = false;
    const finalize = async () => {
      setPhase('completing');
      setMessage('جارٍ التحقق من حساب Google وتثبيت جلسة الدخول على جهاز Android TV...');
      const res = await completeAndroidTvGoogleSession();
      if (cancelled) return;

      if (res.ok) {
        await refreshProfile();
        if (cancelled) return;
        setPhase('success');
        setMessage('تم تسجيل الدخول بنجاح! جارٍ إعادتك تلقائياً إلى DABERHA AI...');
        window.setTimeout(() => {
          if (!cancelled) {
            navigateBackCleanly(initialState.effectiveReturnTo);
          }
        }, 450);
        return;
      }

      if (res.handled && res.error) {
        setPhase('error');
        setErrorDetail(res.error);
        setMessage('لم تكتمل مصادقة Google. يمكنك إعادة المحاولة أو الدخول بالبريد الإلكتروني.');
        return;
      }

      // Chrome 115+ TV third-party storage partitioning prevented cross-origin redirect recovery
      clearStoredPendingTvOAuth();
      setPhase('needs_action');
      setMessage(
        'قيّد متصفح Android TV ملفات تعريف الارتباط المؤقتة أثناء العودة من Google. اختر إحدى الطريقتين المضمونتين أدناه لإكمال الدخول فوراً.'
      );
    };

    void finalize();
    return () => {
      cancelled = true;
    };
  }, [
    authLoading,
    completeAndroidTvGoogleSession,
    initialState.action,
    initialState.effectiveReturnTo,
    initialState.status,
    navigateBackCleanly,
    refreshProfile,
    user,
  ]);

  const handleRetryGoogleRedirect = async () => {
    setErrorDetail(null);
    setFormNotice(null);
    setPhase('starting');
    setMessage('جارٍ إعادة التحويل الآمن إلى Google في نفس النافذة...');
    const res = await loginWithGoogle({
      forceRedirectOnly: true,
      returnTo: initialState.effectiveReturnTo,
    });
    if (!res.ok) {
      setPhase('error');
      setErrorDetail(res.error || 'تعذّر إعادة التوجيه إلى Google.');
    }
  };

  const handleTryDirectGooglePopup = async () => {
    setErrorDetail(null);
    setFormNotice(null);
    setPhase('completing');
    setMessage('جارٍ فتح نافذة Google المباشرة لإتمام الدخول...');
    const res = await loginWithGoogle({
      forceWebPopup: true,
      allowRedirectFallback: false,
      returnTo: initialState.effectiveReturnTo,
    });
    if (!res.ok) {
      setPhase('needs_action');
      setErrorDetail(res.error || 'لم يدعم متصفح التلفزيون النافذة المنبثقة. استخدم الدخول بالبريد الإلكتروني أدناه.');
      setShowEmailFallback(true);
      return;
    }
    setPhase('success');
    setMessage('تم تسجيل الدخول بنجاح! جارٍ نقلك إلى DABERHA AI...');
    window.setTimeout(() => {
      navigateBackCleanly(initialState.effectiveReturnTo);
    }, 350);
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorDetail(null);
    setFormNotice(null);
    if (!email.trim() || !password) {
      setErrorDetail('يرجى إدخال البريد الإلكتروني وكلمة المرور.');
      return;
    }
    setBusyForm(true);
    const res = await loginWithEmail(email.trim(), password, {
      honeypot: '',
      formRenderedAtMs: formRenderedAtRef.current,
    });
    setBusyForm(false);
    if (!res.ok) {
      setErrorDetail(res.error || 'البريد الإلكتروني أو كلمة المرور غير صحيحة.');
      return;
    }
    setPassword('');
    if (res.requiresOtp) {
      setFormNotice(res.message || 'تم إرسال رمز التحقق المكوّن من 6 أرقام إلى بريدك الإلكتروني.');
      return;
    }
    setPhase('success');
    setMessage('تم تسجيل الدخول بنجاح! جارٍ نقلك إلى DABERHA AI...');
    window.setTimeout(() => {
      navigateBackCleanly(initialState.effectiveReturnTo);
    }, 350);
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingOtpChallenge) return;
    const clean = normalizeOtpInput(otpCode);
    if (clean.length !== 6) {
      setErrorDetail('يرجى إدخال رمز التحقق المكوّن من 6 أرقام.');
      return;
    }
    setBusyForm(true);
    setErrorDetail(null);
    const res = await verifyLoginOtp(pendingOtpChallenge.challengeToken, clean);
    setBusyForm(false);
    if (!res.ok) {
      setErrorDetail(res.error || 'رمز التحقق غير صحيح.');
      return;
    }
    setOtpCode('');
    setPhase('success');
    setMessage('تم التحقق وتسجيل الدخول بنجاح! جارٍ نقلك إلى DABERHA AI...');
    window.setTimeout(() => {
      navigateBackCleanly(initialState.effectiveReturnTo);
    }, 350);
  };

  const handleOtpResend = async () => {
    if (!pendingOtpChallenge || busyForm) return;
    setBusyForm(true);
    setErrorDetail(null);
    const res = await resendLoginOtp(pendingOtpChallenge.challengeToken);
    setBusyForm(false);
    if (!res.ok) {
      setErrorDetail(res.error || 'تعذّر إعادة إرسال رمز التحقق.');
      return;
    }
    setFormNotice(res.message || 'تم إرسال رمز تحقق جديد إلى بريدك الإلكتروني.');
  };

  return (
    <main
      data-testid="android-tv-auth-callback"
      data-tv-auth-phase={phase}
      className="min-h-[82vh] flex items-center justify-center px-4 py-8 bg-[#06070B]"
    >
      <div className="w-full max-w-lg rounded-3xl glass-panel border border-sky-400/30 p-7 sm:p-9 space-y-6 shadow-[0_24px_60px_-20px_rgba(14,165,233,0.35)]">
        <div className="text-center space-y-3">
          <div className="flex justify-center">
            <BrandLogo size={38} showWordmark />
          </div>

          <div className="w-14 h-14 mx-auto rounded-2xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-300">
            {phase === 'starting' || phase === 'completing' ? (
              <Loader2 className="w-7 h-7 animate-spin" />
            ) : phase === 'success' ? (
              <CheckCircle2 className="w-7 h-7 text-emerald-400" />
            ) : phase === 'error' ? (
              <AlertCircle className="w-7 h-7 text-rose-400" />
            ) : (
              <Tv className="w-7 h-7 text-sky-300" />
            )}
          </div>

          <div className="space-y-1.5">
            <h1 className="font-display text-2xl font-bold text-white">
              {phase === 'success'
                ? 'تم تسجيل الدخول بنجاح'
                : phase === 'error'
                  ? 'تعذّر إكمال تسجيل الدخول على التلفزيون'
                  : phase === 'needs_action'
                    ? 'إكمال تسجيل الدخول على Android TV'
                    : 'تسجيل الدخول الآمن · Android TV'}
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">{message}</p>
          </div>
        </div>

        {!isOnline && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-amber-500/12 border border-amber-400/35 text-amber-100 text-sm flex items-start gap-2.5"
          >
            <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <span>انقطع الاتصال بالإنترنت. يرجى التحقق من شبكة التلفزيون ثم إعادة المحاولة.</span>
          </div>
        )}

        {errorDetail && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-500/12 border border-rose-500/35 text-rose-200 text-sm flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{errorDetail}</span>
          </div>
        )}

        {formNotice && (
          <div
            role="status"
            className="p-3.5 rounded-xl bg-emerald-500/12 border border-emerald-500/35 text-emerald-200 text-sm flex items-start gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            <span>{formNotice}</span>
          </div>
        )}

        {phase === 'success' && (
          <div className="space-y-3">
            {user && (
              <div className="px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-400/25 text-sm text-emerald-100 text-center">
                أهلاً بك{' '}
                <span className="font-semibold text-white">{user.displayName}</span> (
                <span className="font-mono text-sky-300" dir="ltr">
                  {user.email}
                </span>
                )
              </div>
            )}
            <button
              ref={primaryActionRef}
              type="button"
              data-testid="tv-return-now-cta"
              onClick={() => navigateBackCleanly(initialState.effectiveReturnTo)}
              className="w-full py-3.5 px-5 rounded-xl neon-btn-primary font-bold text-base inline-flex items-center justify-center gap-2 focus:outline-none focus:ring-2 focus:ring-sky-300"
            >
              <ArrowRight className="w-5 h-5" />
              <span>الانتقال الآن إلى DABERHA AI</span>
            </button>
          </div>
        )}

        {(phase === 'needs_action' || phase === 'error') && (
          <div className="space-y-4">
            {pendingOtpChallenge ? (
              <form onSubmit={handleOtpSubmit} className="space-y-4">
                <div className="text-center text-sm text-slate-300 bg-white/[0.04] border border-white/10 rounded-xl p-3">
                  أدخل رمز التحقق المكوّن من 6 أرقام المرسل إلى{' '}
                  <span className="font-mono text-sky-300" dir="ltr">
                    {pendingOtpChallenge.maskedEmail}
                  </span>
                </div>
                <div>
                  <label htmlFor="tv-otp-input" className="block text-sm font-medium text-slate-300 mb-1.5">
                    رمز التحقق (6 أرقام)
                  </label>
                  <input
                    id="tv-otp-input"
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(normalizeOtpInput(e.target.value))}
                    placeholder="000000"
                    className="w-full px-4 py-3 rounded-xl bg-[#09152E] border border-sky-400/35 text-center font-mono text-2xl tracking-[0.35em] text-white focus:outline-none focus:border-sky-300"
                  />
                </div>
                <button
                  ref={primaryActionRef}
                  type="submit"
                  disabled={busyForm || otpCode.length !== 6}
                  className="w-full py-3.5 px-5 rounded-xl neon-btn-primary font-bold text-base flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {busyForm ? <Loader2 className="w-5 h-5 animate-spin" /> : <KeyRound className="w-5 h-5" />}
                  <span>تأكيد الرمز والعودة إلى DABERHA AI</span>
                </button>
                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    disabled={busyForm}
                    onClick={() => void handleOtpResend()}
                    className="text-sky-400 hover:text-sky-300 font-medium"
                  >
                    إعادة إرسال الرمز
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearPendingOtp();
                      setOtpCode('');
                      setErrorDetail(null);
                    }}
                    className="text-slate-400 hover:text-slate-200"
                  >
                    تغيير البريد الإلكتروني
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-2.5">
                  <button
                    ref={primaryActionRef}
                    type="button"
                    data-testid="tv-retry-google-redirect"
                    onClick={() => void handleRetryGoogleRedirect()}
                    className="w-full py-3.5 px-5 rounded-xl bg-white text-slate-950 font-bold text-sm sm:text-base hover:bg-slate-100 transition-colors flex items-center justify-center gap-2.5 focus:outline-none focus:ring-2 focus:ring-sky-300"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>إعادة تسجيل الدخول بحساب Google (في نفس النافذة)</span>
                  </button>

                  <button
                    type="button"
                    data-testid="tv-retry-google-popup"
                    onClick={() => void handleTryDirectGooglePopup()}
                    className="w-full py-3 px-4 rounded-xl neon-btn-glass text-sm font-semibold text-sky-200 hover:text-white flex items-center justify-center gap-2 focus:outline-none focus:ring-2 focus:ring-sky-300"
                  >
                    <span>المحاولة عبر نافذة Google المباشرة (لمتصفح Chrome TV الحديث)</span>
                  </button>

                  <button
                    type="button"
                    data-testid="tv-toggle-email-fallback"
                    onClick={() => setShowEmailFallback((v) => !v)}
                    className="w-full py-3 px-4 rounded-xl neon-btn-glass text-sm font-semibold text-slate-200 hover:text-white flex items-center justify-center gap-2 focus:outline-none focus:ring-2 focus:ring-sky-300"
                  >
                    <Mail className="w-4 h-4 text-sky-400" />
                    <span>{showEmailFallback ? 'إخفاء نموذج البريد الإلكتروني' : 'تسجيل الدخول بالبريد الإلكتروني وكلمة المرور'}</span>
                  </button>
                </div>

                {showEmailFallback && (
                  <form onSubmit={handleEmailSubmit} className="space-y-3 pt-2 border-t border-white/10 text-start">
                    <div>
                      <label htmlFor="tv-auth-email" className="block text-xs font-medium text-slate-300 mb-1">
                        البريد الإلكتروني
                      </label>
                      <input
                        id="tv-auth-email"
                        type="email"
                        dir="ltr"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@example.com"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#09152E] border border-sky-400/25 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-300 text-left"
                      />
                    </div>
                    <div>
                      <label htmlFor="tv-auth-password" className="block text-xs font-medium text-slate-300 mb-1">
                        كلمة المرور
                      </label>
                      <input
                        id="tv-auth-password"
                        type="password"
                        dir="ltr"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#09152E] border border-sky-400/25 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-300 text-left"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busyForm}
                      className="w-full py-3 px-4 rounded-xl neon-btn-primary font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      {busyForm && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>تسجيل الدخول والعودة إلى DABERHA AI</span>
                    </button>
                  </form>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => navigateBackCleanly(initialState.effectiveReturnTo)}
              className="w-full py-2.5 px-4 rounded-xl text-sm text-slate-300 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 inline-flex items-center justify-center gap-2 focus:outline-none focus:ring-2 focus:ring-sky-300"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة إلى موقع DABERHA AI</span>
            </button>
          </div>
        )}

        <div className="pt-3 border-t border-white/10 flex items-center justify-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
          <span>جلسة مشفّرة ومخصصة لتوافق متصفحات Android TV دون شاشة بيضاء</span>
        </div>
      </div>
    </main>
  );
}
