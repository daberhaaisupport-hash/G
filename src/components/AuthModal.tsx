import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, QrCode, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBrandExperience } from '../context/BrandExperienceContext';
import { useI18n } from '../context/I18nContext';
import { getQuickLoginCopy } from '../i18n/quickLoginCopy';
import type {
  HumanVerificationAction,
  PublicHumanVerificationConfig,
} from '../utils/humanVerificationLogic';
import { validateRegistrationInput } from '../utils/platformLogic';
import { parseJsonResponse } from '../utils/safeJson';
import { BrandLogo } from './BrandLogo';
import { QrQuickLoginPanel } from './QrQuickLoginPanel';
import { TurnstileWidget, type TurnstileWidgetStatus } from './TurnstileWidget';

interface AuthModalProps {
  open: boolean;
  initialMode: 'login' | 'register';
  reasonNotice?: string | null;
  onClose: () => void;
  onSuccess?: () => void;
  onRequireOtp?: () => void;
}

export function AuthModal({
  open,
  initialMode,
  reasonNotice,
  onClose,
  onSuccess,
  onRequireOtp,
}: AuthModalProps) {
  const { user, loginWithEmail, registerWithEmail, loginWithGoogle, humanVerification } = useAuth();
  const { playSound } = useBrandExperience();
  const { t, locale, dictionaryCode } = useI18n();
  const quickCopy = getQuickLoginCopy(locale);
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'qr'>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorRetryable, setErrorRetryable] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [awaitingBrowserAuth, setAwaitingBrowserAuth] = useState(false);

  // Cloudflare Turnstile live config + token + dynamic suspicious-auth escalation
  const [hvConfig, setHvConfig] = useState<
    (PublicHumanVerificationConfig & { suspicious?: boolean }) | null
  >(humanVerification);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileStatus, setTurnstileStatus] = useState<TurnstileWidgetStatus>('idle');
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [suspiciousEscalated, setSuspiciousEscalated] = useState(false);
  const formRenderedAtRef = useRef<number>(Date.now());

  useEffect(() => {
    if (error) playSound('alert');
  }, [error, playSound]);

  useEffect(() => {
    if (notice) playSound('success');
  }, [notice, playSound]);

  useEffect(() => {
    if (humanVerification && !hvConfig) {
      setHvConfig(humanVerification);
    }
  }, [humanVerification, hvConfig]);

  // Fetch fresh non-cached human verification config + suspicious flag whenever modal opens
  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setError(null);
    setErrorRetryable(false);
    setNotice(null);
    setAwaitingBrowserAuth(false);
    setHoneypot('');
    setTurnstileToken(null);
    setSuspiciousEscalated(false);
    formRenderedAtRef.current = Date.now();

    let cancelled = false;
    const loadHvConfig = async () => {
      try {
        const res = await fetch('/api/auth/human-verification/config', {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        const parsed = await parseJsonResponse<
          PublicHumanVerificationConfig & { suspicious?: boolean }
        >(res);
        if (!cancelled && parsed.ok && parsed.data) {
          setHvConfig(parsed.data);
          if (parsed.data.suspicious) {
            setSuspiciousEscalated(true);
          }
        }
      } catch {
        // Fallback to cached AuthContext public config cleanly
      }
    };
    void loadHvConfig();
    return () => {
      cancelled = true;
    };
  }, [open, initialMode]);

  // Reset form timing & single-use Turnstile token when switching between login/register/forgot
  useEffect(() => {
    if (!open) return;
    formRenderedAtRef.current = Date.now();
    setTurnstileToken(null);
    setErrorRetryable(false);
  }, [mode, open]);

  // Close on Escape / TV Remote Back key
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'BrowserBack' || e.key === 'GoBack') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Auto-close modal if session completes (e.g., returning from external Android browser auth)
  useEffect(() => {
    if (open && user) {
      setAwaitingBrowserAuth(false);
      onClose();
      onSuccess?.();
    }
  }, [open, user, onClose, onSuccess]);

  if (!open) return null;

  const activeConfig = hvConfig ?? humanVerification;
  const currentAction: HumanVerificationAction =
    mode === 'register' ? 'register' : mode === 'forgot' ? 'forgot_password' : 'login';

  const pageNeedsTurnstile = Boolean(
    activeConfig &&
      ((mode === 'register' && activeConfig.pages.register) ||
        (mode === 'login' && activeConfig.pages.login) ||
        (mode === 'forgot' && activeConfig.pages.forgotPassword) ||
        (suspiciousEscalated && activeConfig.pages.suspiciousAuth))
  );

  const turnstileWidgetVisible = Boolean(
    activeConfig?.enabled &&
      (activeConfig.widgetReady || activeConfig.active) &&
      activeConfig.siteKey &&
      pageNeedsTurnstile
  );

  const turnstileRequiredForMode = Boolean(
    activeConfig?.active && activeConfig?.siteKey && pageNeedsTurnstile
  );

  const resetTurnstileWidget = () => {
    setTurnstileToken(null);
    setTurnstileResetSignal((n) => n + 1);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorRetryable(false);
    setNotice(null);

    if (turnstileRequiredForMode && !turnstileToken) {
      if (turnstileStatus === 'error' || turnstileStatus === 'expired') {
        setError(t('auth.errTurnstileRetry'));
        setErrorRetryable(true);
      } else {
        setError(t('auth.errTurnstileWait'));
      }
      return;
    }

    const securityPayload = {
      turnstileToken: turnstileToken || undefined,
      honeypot,
      formRenderedAtMs: formRenderedAtRef.current,
    };

    if (mode === 'register') {
      const check = validateRegistrationInput(displayName, email, password);
      if (!check.valid) {
        setError(check.errorAr || 'بيانات غير صالحة.');
        return;
      }
      setBusy(true);
      const res = await registerWithEmail(displayName, email, password, securityPayload);
      setBusy(false);
      if (!res.ok) {
        setError(res.error || 'تعذّر إنشاء الحساب.');
        setErrorRetryable(Boolean(res.retryable));
        if (turnstileRequiredForMode) resetTurnstileWidget();
        return;
      }
      setPassword('');
      onClose();
      if (res.requiresOtp) {
        onRequireOtp?.();
        return;
      }
      onSuccess?.();
      return;
    }

    if (mode === 'login') {
      if (!email.trim() || !password) {
        setError(t('auth.errMissingCredentials'));
        return;
      }
      setBusy(true);
      const res = await loginWithEmail(email, password, securityPayload);
      setBusy(false);
      if (!res.ok) {
        if (res.suspiciousEscalated || res.requiresHumanVerification) {
          setSuspiciousEscalated(true);
        }
        setError(res.error || t('common.errorGeneric'));
        setErrorRetryable(Boolean(res.retryable));
        if (turnstileRequiredForMode || res.requiresHumanVerification) {
          resetTurnstileWidget();
        }
        return;
      }
      setPassword('');
      onClose();
      if (res.requiresOtp) {
        onRequireOtp?.();
        return;
      }
      onSuccess?.();
      return;
    }

    // Forgot password
    if (!email.trim()) {
      setError(t('auth.errMissingEmail'));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          email: email.trim(),
          ...securityPayload,
        }),
      });
      const parsed = await parseJsonResponse<{
        message?: string;
        error?: string;
        retryable?: boolean;
      }>(res, t('common.errorGeneric'));
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || t('common.errorGeneric'));
        setErrorRetryable(Boolean(parsed.data?.retryable));
        if (turnstileRequiredForMode) resetTurnstileWidget();
      } else {
        setNotice(parsed.data.message || t('dash.savedSuccess'));
        if (turnstileRequiredForMode) resetTurnstileWidget();
      }
    } catch {
      setError(t('auth.errServerConnection'));
      setErrorRetryable(true);
    } finally {
      setBusy(false);
    }
  };

  const isTvEnv =
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-tv-mode') === 'true';

  const handleGoogle = async () => {
    setError(null);
    setErrorRetryable(false);
    setNotice(null);
    setBusy(true);
    const res = await loginWithGoogle({
      returnTo: `${window.location.pathname}${window.location.search}`,
    });
    setBusy(false);
    if (!res.ok) {
      const baseErr = res.error || 'تعذّر الدخول بحساب Google.';
      setError(
        isTvEnv
          ? `${baseErr} (على متصفحات Android TV يُفضّل تسجيل الدخول بالبريد الإلكتروني وكلمة المرور أدناه.)`
          : baseErr
      );
      return;
    }
    if (res.redirected) {
      // APK WebView opened the external browser — or Android TV browser is navigating in the same tab.
      // Keep a clear dark waiting message so pressing Back NEVER shows a blank screen or confusing dead state.
      setAwaitingBrowserAuth(true);
      setNotice(
        isTvEnv
          ? 'جارٍ تحويلك في نفس النافذة إلى تسجيل الدخول الآمن بحساب Google ثم العودة تلقائياً إلى DABERHA AI...'
          : 'تم فتح المتصفح الآمن لإكمال تسجيل الدخول بحساب Google. بعد إتمام الدخول اضغط «العودة إلى تطبيق DABERHA AI» أو سجّل دخولك بالبريد الإلكتروني أدناه.'
      );
      return;
    }
    onClose();
    onSuccess?.();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020617]/80 backdrop-blur-md p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div
        className={`w-full ${
          mode === 'qr' ? 'max-w-2xl' : 'max-w-md'
        } my-auto rounded-2xl glass-panel border-sky-400/25 p-5 sm:p-6 relative shadow-[0_24px_60px_-20px_rgba(14,165,233,0.4)]`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t('auth.closeModal')}
          className="absolute end-4 top-4 p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06]"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="mb-4">
          <BrandLogo size={30} showWordmark />
        </div>

        <h2 id="auth-modal-title" className="font-display text-2xl font-bold text-white mb-1.5">
          {mode === 'login' && t('auth.loginTitle')}
          {mode === 'register' && t('auth.registerTitle')}
          {mode === 'forgot' && t('auth.forgotTitle')}
          {mode === 'qr' && quickCopy.panelTitle}
        </h2>
        <p className="text-sm text-slate-400 mb-4">
          {mode === 'login' && t('auth.loginSubtitle')}
          {mode === 'register' && t('auth.registerSubtitle')}
          {mode === 'forgot' && t('auth.forgotSubtitle')}
          {mode === 'qr' && quickCopy.panelSubtitle}
        </p>

        {reasonNotice && (
          <div
            data-testid="auth-modal-reason-notice"
            className="mb-4 p-3 rounded-xl bg-sky-500/12 border border-sky-400/35 text-sky-100 text-xs sm:text-sm space-y-2.5"
          >
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-sky-400" />
              <span className="font-medium leading-6">{reasonNotice}</span>
            </div>
            {mode !== 'forgot' && (
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#071226]/90 border border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`py-1.5 px-2.5 rounded-md text-xs font-semibold transition-colors ${
                    mode === 'login'
                      ? 'bg-sky-500/25 text-sky-100 border border-sky-400/45'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {t('nav.login')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`py-1.5 px-2.5 rounded-md text-xs font-semibold transition-colors ${
                    mode === 'register'
                      ? 'bg-sky-500/25 text-sky-100 border border-sky-400/45'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {t('nav.register')}
                </button>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="daberha-alert mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-200 text-sm space-y-2">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{error}</span>
            </div>
            {errorRetryable && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setErrorRetryable(false);
                    if (turnstileRequiredForMode) resetTurnstileWidget();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{t('auth.retryNow')}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {notice && (
          <div className="daberha-alert mb-4 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-200 text-sm space-y-2">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              <span>{notice}</span>
            </div>
            {awaitingBrowserAuth && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void handleGoogle()}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-xs font-semibold text-sky-100 transition-colors"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>إعادة فتح المتصفح لإكمال الدخول</span>
                </button>
              </div>
            )}
          </div>
        )}

        {mode === 'qr' ? (
          <QrQuickLoginPanel
            onBack={() => {
              setMode('login');
              setError(null);
            }}
            onSuccess={() => {
              onClose();
              onSuccess?.();
            }}
          />
        ) : (
          <>
            {mode !== 'forgot' && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGoogle}
                  className="w-full py-2.5 px-4 rounded-xl bg-white text-slate-950 font-semibold text-sm hover:bg-slate-100 transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                    />
                    <path
                      fill="#34A853"
                      d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                    />
                  </svg>
                  <span>{t('auth.continueGoogle')}</span>
                </button>

                {mode === 'login' && (
                  <button
                    type="button"
                    data-testid="auth-qr-login-btn"
                    disabled={busy}
                    onClick={() => {
                      setError(null);
                      setNotice(null);
                      setMode('qr');
                    }}
                    className="mt-2.5 w-full py-2.5 px-4 rounded-xl bg-sky-500/12 hover:bg-sky-500/20 border border-sky-400/35 text-sky-100 font-semibold text-sm transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
                  >
                    <QrCode className="w-4 h-4 text-sky-300 shrink-0" />
                    <span>{quickCopy.loginOptionButton}</span>
                  </button>
                )}

                <div className="my-4 flex items-center gap-3 text-xs text-slate-500">
                  <div className="flex-1 h-px bg-white/10" />
                  <span>{t('auth.orWithEmail')}</span>
                  <div className="flex-1 h-px bg-white/10" />
                </div>
              </>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
          {/* Hidden Anti-Bot Honeypot Field (invisible to humans & screen readers; catches automated form fillers) */}
          <div
            aria-hidden="true"
            className="absolute -left-[9999px] top-auto w-px h-px overflow-hidden opacity-0 pointer-events-none"
          >
            <label htmlFor="auth-company-website">Website</label>
            <input
              id="auth-company-website"
              name="website_url"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </div>

          {mode === 'register' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                {t('auth.fullName')}
              </label>
              <input
                id="auth-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t('auth.fullNamePlaceholder')}
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#09152E] border border-sky-400/20 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-400"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300 mb-1.5">
              {t('auth.email')}
            </label>
            <input
              id="auth-email"
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              required
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#09152E] border border-sky-400/20 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-400 text-left"
            />
          </div>

          {mode !== 'forgot' && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="auth-password" className="text-xs font-medium text-slate-300">
                  {t('auth.password')}
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setError(null);
                    }}
                    className="text-xs text-sky-400 hover:text-sky-300"
                  >
                    {t('auth.forgotPassword')}
                  </button>
                )}
              </div>
              <input
                id="auth-password"
                type="password"
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#09152E] border border-sky-400/20 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-400 text-left"
              />
              {mode === 'register' && (
                <p className="mt-1 text-xs text-slate-500">{t('auth.passwordHint')}</p>
              )}
            </div>
          )}

          {/* Cloudflare Turnstile Human Verification (auto / interaction-only) */}
          {turnstileWidgetVisible && activeConfig?.siteKey ? (
            <TurnstileWidget
              key={`${mode}-${suspiciousEscalated ? 's' : 'n'}-${dictionaryCode}`}
              siteKey={activeConfig.siteKey}
              action={currentAction}
              language={dictionaryCode === 'zh-Hans' ? 'zh-cn' : dictionaryCode === 'zh-Hant' ? 'zh-tw' : dictionaryCode}
              resetSignal={turnstileResetSignal}
              onTokenChange={setTurnstileToken}
              onStatusChange={setTurnstileStatus}
            />
          ) : (
            <div className="flex items-center gap-2 text-[11px] text-slate-400 px-1">
              <ShieldCheck className="w-3.5 h-3.5 text-sky-400/80 shrink-0" />
              <span>{t('auth.protectedNotice')}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={busy || (turnstileRequiredForMode && turnstileStatus === 'loading')}
            className="w-full py-2.5 px-4 rounded-xl neon-btn-primary font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {mode === 'login' && t('auth.submitLogin')}
              {mode === 'register' && t('auth.submitRegister')}
              {mode === 'forgot' && t('auth.submitForgot')}
            </span>
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-white/10 text-center text-sm text-slate-400">
          {mode === 'login' ? (
            <>
              {t('auth.noAccount')}{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className="text-sky-400 hover:text-sky-300 font-medium"
              >
                {t('auth.createNow')}
              </button>
            </>
          ) : (
            <>
              {t('auth.haveAccount')}{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className="text-sky-400 hover:text-sky-300 font-medium"
              >
                {t('nav.login')}
              </button>
            </>
          )}
        </div>
          </>
        )}
      </div>
    </div>
  );
}
