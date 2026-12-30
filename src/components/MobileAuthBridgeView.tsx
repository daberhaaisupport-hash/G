import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  buildAndroidCallbackUrls,
  buildMobileAuthLaunchUrl,
  isAndroidMobileBrowser,
  parseMobileCallbackParams,
  sanitizeAndroidPackageName,
  sanitizeMobileReturnTo,
  type AndroidCallbackUrlBundle,
} from '../utils/mobileAuthCallbackLogic';
import {
  ANDROID_TV_CLIENT_HEADER,
  ANDROID_TV_CLIENT_VALUE,
  resolveAndroidTvReturnStrategy,
} from '../utils/androidTvAuthLogic';
import { normalizeOtpInput } from '../utils/otpAuthLogic';
import { validateRegistrationInput } from '../utils/platformLogic';
import { parseJsonResponse } from '../utils/safeJson';
import { BrandLogo } from './BrandLogo';
import type { AppRoute } from './Navbar';

interface MobileAuthBridgeViewProps {
  mode: 'google' | 'complete';
  onNavigate: (next: AppRoute) => void;
}

type ExternalTab = 'login' | 'register' | 'forgot';

function mapPathToAppRoute(safePath: string): AppRoute {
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
  if (clean.startsWith('/tools/')) {
    const slug = clean.slice('/tools/'.length) || 'chat';
    return { page: 'tool', slug };
  }
  return { page: 'home' };
}

export function MobileAuthBridgeView({ mode, onNavigate }: MobileAuthBridgeViewProps) {
  const {
    user,
    loading: authLoading,
    isAndroidApp,
    isIosApp,
    isTvDevice,
    loginWithGoogle,
    consumeGoogleRedirectResult,
    completeAndroidTvGoogleSession,
    completeIosGoogleSession,
    loginWithEmail,
    registerWithEmail,
    verifyLoginOtp,
    resendLoginOtp,
    pendingOtpChallenge,
    clearPendingOtp,
    getAuthToken,
    completeMobileBridgeCode,
    refreshProfile,
    logout,
  } = useAuth();

  const initialQuery = useMemo(() => {
    const search = typeof window !== 'undefined' ? window.location.search : '';
    const params = new URLSearchParams(search);
    const rawTab = (params.get('mode') || '').trim().toLowerCase();
    const initialTab: ExternalTab = rawTab === 'register' ? 'register' : 'login';
    const returnTo = sanitizeMobileReturnTo(params.get('returnTo'));
    const packageName = sanitizeAndroidPackageName(params.get('pkg'));
    const fromParam = (params.get('from') || '').trim().toLowerCase();
    const fromApk = fromParam === 'apk';
    const fromIos = fromParam === 'ios';
    const fromTvParam = fromParam === 'tv';
    const parsedComplete = parseMobileCallbackParams(search);
    return { initialTab, returnTo, packageName, fromApk, fromIos, fromTvParam, parsedComplete };
  }, []);

  const isTvFlow = isTvDevice || initialQuery.fromTvParam;
  const isIosFlow = isIosApp || initialQuery.fromIos;

  // Shared UI state (never renders a blank white screen)
  const [status, setStatus] = useState<'idle' | 'working' | 'success' | 'cancelled' | 'error'>(
    mode === 'complete' ? 'working' : 'idle'
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [message, setMessage] = useState<string>(
    mode === 'complete'
      ? 'جارٍ إكمال تسجيل الدخول واستعادة حسابك في تطبيق DABERHA AI...'
      : 'سجّل الدخول أو أنشئ حساباً جديداً عبر المتصفح الآمن ثم سنعيدك مباشرة إلى تطبيق DABERHA AI.'
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ExternalTab>(initialQuery.initialTab);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [busyForm, setBusyForm] = useState(false);
  const [callbackUrls, setCallbackUrls] = useState<AndroidCallbackUrlBundle | null>(null);
  const [autoReturnAttempted, setAutoReturnAttempted] = useState(false);

  const exchangeTriggeredRef = useRef<string | null>(null);
  const bridgeIssuingRef = useRef(false);
  const formRenderedAtRef = useRef<number>(Date.now());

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

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://daberha-ai.ai.studio';
  const preferAndroidIntent =
    typeof navigator !== 'undefined' && isAndroidMobileBrowser(navigator.userAgent);

  const cancelUrls = useMemo(
    () =>
      buildAndroidCallbackUrls({
        status: 'cancelled',
        returnTo: initialQuery.returnTo,
        origin,
        packageName: initialQuery.packageName,
        fromTv: isTvFlow,
      }),
    [initialQuery.packageName, initialQuery.returnTo, isTvFlow, origin]
  );

  // Helper: issue single-use PostgreSQL-backed bridge code & trigger return to DABERHA AI APK (or TV site)
  const issueAndReturnToApp = useCallback(async () => {
    if (bridgeIssuingRef.current) return;
    bridgeIssuingRef.current = true;
    setStatus('working');
    setFormError(null);
    setMessage(
      isTvFlow && !initialQuery.fromApk
        ? 'تم التحقق من حسابك! جارٍ إعادتك إلى موقع DABERHA AI...'
        : 'تم التحقق من حسابك! جارٍ تجهيز العودة الآمنة إلى تطبيق DABERHA AI...'
    );

    try {
      // Android TV Browser (NOT launched from APK): session cookie is already active; return directly to site!
      if (isTvFlow && !initialQuery.fromApk) {
        await refreshProfile();
        setStatus('success');
        setMessage('تم تسجيل الدخول بنجاح! جارٍ إعادتك تلقائياً إلى DABERHA AI...');
        window.setTimeout(() => {
          onNavigate(mapPathToAppRoute(initialQuery.returnTo));
        }, 350);
        return;
      }

      const token = await getAuthToken();
      const bridgeRes = await fetch('/api/auth/mobile-bridge/create', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(isTvFlow ? { [ANDROID_TV_CLIENT_HEADER]: ANDROID_TV_CLIENT_VALUE } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ returnTo: initialQuery.returnTo }),
      });

      const parsed = await parseJsonResponse<{
        ok?: boolean;
        code?: string;
        returnTo?: string;
        error?: string;
      }>(bridgeRes, 'تعذّر إنشاء رمز العودة إلى التطبيق.');

      if (!parsed.ok || !parsed.data?.code) {
        setStatus('error');
        setMessage(parsed.errorAr || 'تعذّر تجهيز رمز العودة إلى التطبيق. يرجى المحاولة مجدداً.');
        return;
      }

      const urls = buildAndroidCallbackUrls({
        code: parsed.data.code,
        returnTo: parsed.data.returnTo || initialQuery.returnTo,
        origin,
        packageName: initialQuery.packageName,
        fromTv: isTvFlow,
      });
      setCallbackUrls(urls);
      setStatus('success');
      setMessage(
        isTvFlow
          ? 'تم تسجيل الدخول بنجاح! اختر «العودة إلى تطبيق DABERHA AI» أو «المتابعة مباشرة في الموقع».'
          : 'تم تسجيل الدخول بنجاح! إذا لم يُفتح تطبيق DABERHA AI تلقائياً، اضغط على الزر أدناه للعودة فوراً.'
      );
      await refreshProfile();

      if (isTvFlow) {
        const strategy = resolveAndroidTvReturnStrategy({
          fromApk: initialQuery.fromApk,
          userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
          callbackUrls: urls,
        });
        if (strategy.autoNavigateUrl) {
          setAutoReturnAttempted(true);
          window.setTimeout(() => {
            window.location.href = strategy.autoNavigateUrl!;
          }, 260);
        }
      } else if (isIosFlow) {
        // iOS ASWebAuthenticationSession captures `daberha://auth/callback?...` directly and returns to the app
        setAutoReturnAttempted(true);
        window.setTimeout(() => {
          window.location.href = urls.customSchemeUrl;
        }, 180);
      } else {
        // Standard Mobile APK behavior — 100% unchanged
        setAutoReturnAttempted(true);
        const targetReturnUrl = preferAndroidIntent ? urls.androidIntentUrl : urls.customSchemeUrl;
        window.setTimeout(() => {
          window.location.href = targetReturnUrl;
        }, 220);
      }
    } catch {
      setStatus('error');
      setMessage('تعذّر الاتصال بالخادم لتجهيز العودة إلى التطبيق. يرجى المحاولة مرة أخرى.');
    } finally {
      bridgeIssuingRef.current = false;
    }
  }, [
    getAuthToken,
    initialQuery.fromApk,
    initialQuery.packageName,
    initialQuery.returnTo,
    isIosFlow,
    isTvFlow,
    onNavigate,
    origin,
    preferAndroidIntent,
    refreshProfile,
  ]);

  // MODE 1 (`google` / external browser): Handle Firebase redirect return automatically on mount
  useEffect(() => {
    if (mode !== 'google') return;
    let cancelled = false;

    const checkGoogleRedirect = async () => {
      const res = isTvFlow
        ? await completeAndroidTvGoogleSession()
        : isIosFlow
          ? await completeIosGoogleSession()
          : await consumeGoogleRedirectResult();
      if (cancelled) return;
      if (res.handled) {
        if (res.ok) {
          await issueAndReturnToApp();
        } else {
          setStatus('error');
          setMessage(res.error || 'تعذّر إكمال تسجيل الدخول بحساب Google.');
        }
      }
    };
    void checkGoogleRedirect();
    return () => {
      cancelled = true;
    };
  }, [
    mode,
    isIosFlow,
    isTvFlow,
    completeAndroidTvGoogleSession,
    completeIosGoogleSession,
    consumeGoogleRedirectResult,
    issueAndReturnToApp,
  ]);

  // MODE 1 (`google` / external browser): If user is ALREADY signed in in Chrome, auto-prepare the return handoff!
  useEffect(() => {
    if (mode !== 'google') return;
    if (authLoading || !user || pendingOtpChallenge) return;
    if (status === 'success' || status === 'working') return;
    void issueAndReturnToApp();
  }, [mode, authLoading, user, pendingOtpChallenge, status, issueAndReturnToApp]);

  // MODE 2 (`complete` / inside Android APK WebView): Exhaustive handling — NEVER white screen!
  useEffect(() => {
    if (mode !== 'complete') return;
    const parsed = initialQuery.parsedComplete;

    if (parsed.kind === 'cancelled') {
      setStatus('cancelled');
      setMessage('تم إلغاء عملية تسجيل الدخول قبل إتمامها. يمكنك المحاولة مجدداً أو متابعة التصفح.');
      return;
    }

    if (parsed.kind === 'error' || parsed.kind === 'invalid') {
      setStatus('error');
      setMessage(
        parsed.kind === 'invalid' && parsed.errorCode === 'missing_code'
          ? 'لم يصل رمز التحقق من المتصفح. يرجى إعادة محاولة تسجيل الدخول.'
          : 'انتهت صلاحية رمز تسجيل الدخول المؤقت أو كان الرابط غير صالح. يمكنك المحاولة مرة أخرى فوراً.'
      );
      return;
    }

    // React StrictMode guard: never double-consume single-use code
    if (exchangeTriggeredRef.current === parsed.code) return;
    exchangeTriggeredRef.current = parsed.code;

    let cancelled = false;
    const exchange = async () => {
      setStatus('working');
      setMessage('جارٍ تفعيل جلستك واستعادة حسابك واشتراكك في DABERHA AI...');
      try {
        const res = await completeMobileBridgeCode(parsed.code);
        if (cancelled) return;
        if (!res.ok) {
          // On Android TV, remote double-press or bfcache reload may hit /auth/mobile-complete
          // after the single-use code was already consumed and session cookie is already active.
          if (isTvFlow) {
            await refreshProfile();
            const checkRes = await fetch('/api/auth/session', {
              credentials: 'include',
              headers: {
                Accept: 'application/json',
                [ANDROID_TV_CLIENT_HEADER]: ANDROID_TV_CLIENT_VALUE,
              },
            });
            const checkData = await parseJsonResponse<{ authenticated?: boolean }>(checkRes);
            if (!cancelled && checkData.ok && checkData.data?.authenticated) {
              const safeDestination = sanitizeMobileReturnTo(parsed.returnTo);
              setStatus('success');
              setMessage('جلستك مفعّلة بالفعل! جارٍ نقلك إلى DABERHA AI...');
              window.setTimeout(() => {
                if (!cancelled) {
                  onNavigate(mapPathToAppRoute(safeDestination));
                }
              }, 350);
              return;
            }
          }
          setStatus('error');
          setMessage(
            res.error || 'انتهت صلاحية رمز تسجيل الدخول المؤقت أو تم استخدامه مسبقاً. يرجى المحاولة مجدداً.'
          );
          return;
        }

        const safeDestination = sanitizeMobileReturnTo(res.returnTo || parsed.returnTo);
        setStatus('success');
        setMessage('تم تسجيل الدخول بنجاح! جارٍ نقلك إلى حسابك في DABERHA AI...');

        window.setTimeout(() => {
          if (cancelled) return;
          if (isAndroidApp || isIosApp) {
            // Top-level navigation triggers MainActivity.onPageFinished / WKNavigationDelegate.didFinish
            // so the HttpOnly session cookie is guaranteed persisted to disk across app restarts.
            window.location.replace(safeDestination);
          } else {
            onNavigate(mapPathToAppRoute(safeDestination));
          }
        }, 450);
      } catch {
        if (!cancelled) {
          setStatus('error');
          setMessage('حدث خطأ مؤقت أثناء الاتصال بالخادم. يرجى المحاولة مرة أخرى.');
        }
      }
    };

    void exchange();
    return () => {
      cancelled = true;
    };
  }, [
    mode,
    initialQuery.parsedComplete,
    completeMobileBridgeCode,
    isAndroidApp,
    isIosApp,
    isTvFlow,
    onNavigate,
    refreshProfile,
  ]);

  // Handlers for Mode 1 (External Browser Auth)
  const handleStartExternalGoogle = async () => {
    setFormError(null);
    setFormNotice(null);
    setStatus('working');
    setMessage('جارٍ الاتصال بحساب Google الآمن...');
    const res = await loginWithGoogle(
      isTvFlow || isIosFlow
        ? {
            // Android TV Chrome & iOS ASWebAuthenticationSession: NEVER use popup tab (blocked/loses opener); use same-tab redirect!
            forceRedirectOnly: true,
            returnTo: initialQuery.returnTo,
          }
        : {
            forceWebPopup: true,
            allowRedirectFallback: true,
            returnTo: initialQuery.returnTo,
          }
    );
    if (res.redirected) {
      // Browser is navigating to Google OAuth redirect; keep dark loading state visible
      setMessage('جارٍ تحويلك إلى صفحة Google الآمنة...');
      return;
    }
    if (!res.ok) {
      setStatus('idle');
      setFormError(res.error || 'تعذّر إتمام تسجيل الدخول بحساب Google.');
      return;
    }
    await issueAndReturnToApp();
  };

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormNotice(null);

    if (activeTab === 'forgot') {
      if (!email.trim()) {
        setFormError('يرجى إدخال البريد الإلكتروني لاستعادة كلمة المرور.');
        return;
      }
      setBusyForm(true);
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
            formRenderedAtMs: formRenderedAtRef.current,
          }),
        });
        const parsed = await parseJsonResponse<{ message?: string; error?: string }>(
          res,
          'تعذّر إرسال طلب استعادة كلمة المرور.'
        );
        if (!parsed.ok) {
          setFormError(parsed.errorAr || 'تعذّر إرسال طلب استعادة كلمة المرور.');
        } else {
          setFormNotice(
            parsed.data?.message ||
              'إذا كان البريد الإلكتروني مسجلاً لدينا فستصلك تعليمات استعادة كلمة المرور.'
          );
        }
      } catch {
        setFormError('تعذّر الاتصال بالخادم حالياً. يرجى المحاولة لاحقاً.');
      } finally {
        setBusyForm(false);
      }
      return;
    }

    const securityPayload = {
      honeypot: '',
      formRenderedAtMs: formRenderedAtRef.current,
    };

    if (activeTab === 'register') {
      const check = validateRegistrationInput(displayName, email, password);
      if (!check.valid) {
        setFormError(check.errorAr || 'يرجى مراجعة بيانات التسجيل.');
        return;
      }
      setBusyForm(true);
      const res = await registerWithEmail(displayName, email, password, securityPayload);
      setBusyForm(false);
      if (!res.ok) {
        setFormError(res.error || 'تعذّر إنشاء الحساب.');
        return;
      }
      setPassword('');
      if (res.requiresOtp) {
        setFormNotice(res.message || 'تم إرسال رمز التحقق المكوّن من 6 أرقام إلى بريدك الإلكتروني.');
        return;
      }
      await issueAndReturnToApp();
      return;
    }

    if (!email.trim() || !password) {
      setFormError('يرجى إدخال البريد الإلكتروني وكلمة المرور.');
      return;
    }
    setBusyForm(true);
    const res = await loginWithEmail(email, password, securityPayload);
    setBusyForm(false);
    if (!res.ok) {
      setFormError(res.error || 'البريد الإلكتروني أو كلمة المرور غير صحيحة.');
      return;
    }
    setPassword('');
    if (res.requiresOtp) {
      setFormNotice(res.message || 'تم إرسال رمز التحقق إلى بريدك الإلكتروني. أدخله أدناه للمتابعة.');
      return;
    }
    await issueAndReturnToApp();
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingOtpChallenge) return;
    const clean = normalizeOtpInput(otpCode);
    if (clean.length !== 6) {
      setFormError('يرجى إدخال رمز التحقق المكوّن من 6 أرقام.');
      return;
    }
    setBusyForm(true);
    setFormError(null);
    const res = await verifyLoginOtp(pendingOtpChallenge.challengeToken, clean);
    setBusyForm(false);
    if (!res.ok) {
      setFormError(res.error || 'رمز التحقق غير صحيح.');
      return;
    }
    setOtpCode('');
    await issueAndReturnToApp();
  };

  const handleOtpResend = async () => {
    if (!pendingOtpChallenge || busyForm) return;
    setBusyForm(true);
    setFormError(null);
    const res = await resendLoginOtp(pendingOtpChallenge.challengeToken);
    setBusyForm(false);
    if (!res.ok) {
      setFormError(res.error || 'تعذّر إعادة إرسال رمز التحقق.');
      return;
    }
    setFormNotice(res.message || 'تم إرسال رمز تحقق جديد إلى بريدك الإلكتروني.');
  };

  const handleSwitchAccount = async () => {
    await logout();
    setCallbackUrls(null);
    setAutoReturnAttempted(false);
    setStatus('idle');
    setFormError(null);
    setFormNotice(null);
    setMessage('سجّل الدخول بالحساب المطلوب وسنعيدك مباشرة إلى تطبيق DABERHA AI.');
  };

  const handleRetryFromApkComplete = () => {
    if (isIosFlow) {
      const safeRet = sanitizeMobileReturnTo(initialQuery.parsedComplete.returnTo);
      const qs = new URLSearchParams();
      qs.set('mode', 'google');
      qs.set('from', 'ios');
      if (safeRet !== '/') {
        qs.set('returnTo', safeRet);
      }
      window.location.href = `${origin.replace(/\/+$/, '')}/auth/mobile-google?${qs.toString()}`;
      return;
    }
    const launchUrl = buildMobileAuthLaunchUrl({
      origin,
      mode: 'google',
      returnTo: initialQuery.parsedComplete.returnTo,
    });
    window.location.href = launchUrl;
  };

  const primaryReturnHref = callbackUrls
    ? preferAndroidIntent
      ? callbackUrls.androidIntentUrl
      : callbackUrls.customSchemeUrl
    : null;

  const cancelReturnHref = preferAndroidIntent
    ? cancelUrls.androidIntentUrl
    : cancelUrls.customSchemeUrl;

  return (
    <main
      data-testid={`mobile-auth-bridge-${mode}`}
      data-auth-status={status}
      className="min-h-[80vh] flex items-center justify-center px-4 py-8 sm:py-12"
    >
      <div className="w-full max-w-md rounded-3xl glass-panel border border-sky-400/25 p-6 sm:p-8 space-y-5 shadow-[0_24px_60px_-20px_rgba(14,165,233,0.35)]">
        {/* Header */}
        <div className="text-center space-y-3">
          <div className="flex justify-center">
            <BrandLogo size={36} showWordmark />
          </div>

          <div className="w-12 h-12 mx-auto rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300">
            {status === 'working' ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : status === 'success' ? (
              <CheckCircle2 className="w-6 h-6 text-emerald-400" />
            ) : status === 'cancelled' ? (
              <ArrowRight className="w-6 h-6 text-amber-400" />
            ) : status === 'error' ? (
              <AlertCircle className="w-6 h-6 text-rose-400" />
            ) : pendingOtpChallenge ? (
              <KeyRound className="w-6 h-6 text-sky-300" />
            ) : (
              <Smartphone className="w-6 h-6" />
            )}
          </div>

          <div className="space-y-1.5">
            <h1 className="font-display text-xl font-bold text-white">
              {mode === 'complete'
                ? status === 'cancelled'
                  ? 'تم إلغاء تسجيل الدخول'
                  : status === 'error'
                    ? 'تعذّر إكمال تسجيل الدخول'
                    : status === 'success'
                      ? 'أهلاً بك في DABERHA AI'
                      : 'إكمال تسجيل الدخول في التطبيق'
                : status === 'success'
                  ? 'تم تسجيل الدخول بنجاح'
                  : 'تسجيل الدخول الآمن لتطبيق DABERHA AI'}
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">{message}</p>
          </div>
        </div>

        {/* Offline Warning Banner (Scenario #15: Network drop mid-auth — never blank/stuck) */}
        {!isOnline && (
          <div
            role="alert"
            data-testid="mobile-auth-offline-banner"
            className="p-3 rounded-xl bg-amber-500/12 border border-amber-400/35 text-amber-100 text-xs sm:text-sm flex items-start gap-2"
          >
            <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <span>انقطع الاتصال بالإنترنت. يرجى إعادة الاتصال بالشبكة ثم الضغط على «إعادة المحاولة» دون فقدان حسابك.</span>
          </div>
        )}

        {/* Inline Alerts */}
        {formError && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs sm:text-sm flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{formError}</span>
          </div>
        )}

        {formNotice && (
          <div
            role="status"
            className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs sm:text-sm flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            <span>{formNotice}</span>
          </div>
        )}

        {/* MODE 1: External Browser Auth (Google + Email Login + Register + OTP + Forgot Password) */}
        {mode === 'google' && status !== 'success' && (
          <div className="space-y-4">
            {pendingOtpChallenge ? (
              <form onSubmit={handleOtpSubmit} className="space-y-4">
                <div className="text-center text-xs text-slate-300 bg-white/[0.04] border border-white/10 rounded-xl p-3">
                  أدخل رمز التحقق المكوّن من 6 أرقام المرسل إلى{' '}
                  <span className="font-mono text-sky-300" dir="ltr">
                    {pendingOtpChallenge.maskedEmail}
                  </span>
                </div>
                <div>
                  <label htmlFor="mobile-otp-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                    رمز التحقق (6 أرقام)
                  </label>
                  <input
                    id="mobile-otp-input"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    dir="ltr"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(normalizeOtpInput(e.target.value))}
                    placeholder="000000"
                    className="w-full px-4 py-3 rounded-xl bg-[#09152E] border border-sky-400/30 text-center font-mono text-xl tracking-[0.35em] text-white focus:outline-none focus:border-sky-400"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyForm || otpCode.length !== 6}
                  className="w-full py-3 px-4 rounded-xl neon-btn-primary font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {busyForm && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>تأكيد الرمز والعودة إلى التطبيق</span>
                </button>
                <div className="flex items-center justify-between text-xs pt-1">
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
                      setFormError(null);
                    }}
                    className="text-slate-400 hover:text-slate-200"
                  >
                    تغيير البريد الإلكتروني
                  </button>
                </div>
              </form>
            ) : (
              <>
                <button
                  type="button"
                  disabled={status === 'working' || busyForm}
                  onClick={() => void handleStartExternalGoogle()}
                  className="w-full py-3 px-4 rounded-xl bg-white text-slate-950 font-semibold text-sm hover:bg-slate-100 transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60"
                >
                  {status === 'working' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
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
                  )}
                  <span>المتابعة بحساب Google</span>
                </button>

                <div className="flex items-center gap-3 text-xs text-slate-500">
                  <div className="flex-1 h-px bg-white/10" />
                  <span>أو عبر البريد الإلكتروني</span>
                  <div className="flex-1 h-px bg-white/10" />
                </div>

                {/* Login / Register Switcher */}
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#071226]/90 border border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('login');
                      setFormError(null);
                      setFormNotice(null);
                    }}
                    className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
                      activeTab === 'login'
                        ? 'bg-sky-500/25 text-sky-100 border border-sky-400/45'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    تسجيل الدخول
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('register');
                      setFormError(null);
                      setFormNotice(null);
                    }}
                    className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
                      activeTab === 'register'
                        ? 'bg-sky-500/25 text-sky-100 border border-sky-400/45'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    إنشاء حساب جديد
                  </button>
                </div>

                <form onSubmit={handleEmailAuthSubmit} className="space-y-3.5 text-start">
                  {activeTab === 'register' && (
                    <div>
                      <label htmlFor="mobile-auth-name" className="block text-xs font-medium text-slate-300 mb-1">
                        الاسم الكامل
                      </label>
                      <input
                        id="mobile-auth-name"
                        type="text"
                        required
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="أدخل اسمك"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#09152E] border border-sky-400/20 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-400"
                      />
                    </div>
                  )}

                  <div>
                    <label htmlFor="mobile-auth-email" className="block text-xs font-medium text-slate-300 mb-1">
                      البريد الإلكتروني
                    </label>
                    <input
                      id="mobile-auth-email"
                      type="email"
                      dir="ltr"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#09152E] border border-sky-400/20 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-400 text-left"
                    />
                  </div>

                  {activeTab !== 'forgot' && (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="mobile-auth-password" className="text-xs font-medium text-slate-300">
                          كلمة المرور
                        </label>
                        {activeTab === 'login' && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('forgot');
                              setFormError(null);
                              setFormNotice(null);
                            }}
                            className="text-xs text-sky-400 hover:text-sky-300"
                          >
                            نسيت كلمة المرور؟
                          </button>
                        )}
                      </div>
                      <input
                        id="mobile-auth-password"
                        type="password"
                        dir="ltr"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#09152E] border border-sky-400/20 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-400 text-left"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busyForm || status === 'working'}
                    className="w-full py-2.5 px-4 rounded-xl neon-btn-primary font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {busyForm && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {activeTab === 'login'
                        ? 'تسجيل الدخول والعودة للتطبيق'
                        : activeTab === 'register'
                          ? 'إنشاء الحساب والعودة للتطبيق'
                          : 'إرسال رابط استعادة كلمة المرور'}
                    </span>
                  </button>

                  {activeTab === 'forgot' && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('login');
                        setFormError(null);
                      }}
                      className="w-full py-2 text-xs text-sky-400 hover:text-sky-300 text-center"
                    >
                      العودة إلى تسجيل الدخول
                    </button>
                  )}
                </form>
              </>
            )}

            <a
              href={cancelReturnHref}
              className="w-full py-2.5 px-4 rounded-xl neon-btn-glass text-xs font-medium text-slate-300 hover:text-white inline-flex items-center justify-center gap-2"
            >
              <ArrowRight className="w-4 h-4" />
              <span>إلغاء والعودة إلى التطبيق</span>
            </a>
          </div>
        )}

        {/* MODE 1 SUCCESS: Clear User-Gesture Handoff Buttons (Bypasses Chrome async custom-scheme blocking) */}
        {mode === 'google' && status === 'success' && callbackUrls && primaryReturnHref && (
          <div className="space-y-3">
            {user && (
              <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/25 text-xs text-emerald-100 text-center">
                تم تسجيل الدخول بحساب{' '}
                <span className="font-mono text-sky-300" dir="ltr">
                  {user.email}
                </span>
              </div>
            )}

            <a
              href={primaryReturnHref}
              data-testid="mobile-return-to-app-cta"
              className="w-full py-3.5 px-4 rounded-xl neon-btn-primary font-bold text-sm inline-flex items-center justify-center gap-2 shadow-[0_12px_32px_-10px_rgba(56,189,248,0.65)]"
            >
              <ExternalLink className="w-4 h-4" />
              <span>العودة إلى تطبيق DABERHA AI الآن</span>
            </a>

            {preferAndroidIntent && (
              <a
                href={callbackUrls.customSchemeUrl}
                className="w-full py-2.5 px-4 rounded-xl neon-btn-glass text-xs font-medium text-slate-200 inline-flex items-center justify-center gap-2"
              >
                <Smartphone className="w-4 h-4 text-sky-400" />
                <span>فتح التطبيق بالرابط المباشر (البديل)</span>
              </a>
            )}

            {isTvFlow && (
              <button
                type="button"
                data-testid="tv-continue-in-site-cta"
                onClick={() => onNavigate(mapPathToAppRoute(callbackUrls.safeReturnTo))}
                className="w-full py-3 px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-100 font-semibold text-sm inline-flex items-center justify-center gap-2 focus:outline-none focus:ring-2 focus:ring-sky-300"
              >
                <ArrowRight className="w-4 h-4" />
                <span>المتابعة مباشرة في موقع DABERHA AI</span>
              </button>
            )}

            {autoReturnAttempted && (
              <p className="text-[11px] text-slate-400 text-center leading-relaxed">
                بعض متصفحات Android تتطلب ضغطة يدوية للعودة إلى التطبيق لأسباب أمنية. اضغط الزر الأزرق أعلاه لفتح حسابك فوراً.
              </p>
            )}

            <button
              type="button"
              onClick={() => void handleSwitchAccount()}
              className="w-full py-2 text-xs text-slate-400 hover:text-slate-200 inline-flex items-center justify-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>تبديل الحساب وتسجيل الدخول بحساب آخر</span>
            </button>
          </div>
        )}

        {/* MODE 2 RECOVERY ACTIONS (Cancelled / Error / Invalid Callback inside APK WebView) */}
        {mode === 'complete' && (status === 'error' || status === 'cancelled') && (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleRetryFromApkComplete}
              className="w-full py-3 px-4 rounded-xl neon-btn-primary font-semibold text-sm inline-flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة محاولة تسجيل الدخول</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate(mapPathToAppRoute(initialQuery.parsedComplete.returnTo))}
              className="w-full py-2.5 px-4 rounded-xl neon-btn-glass text-sm font-medium text-slate-200"
            >
              العودة إلى الصفحة الرئيسية
            </button>
          </div>
        )}

        {/* MODE 1 ERROR RECOVERY */}
        {mode === 'google' && status === 'error' && (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => {
                setStatus('idle');
                setFormError(null);
                setMessage('يمكنك إعادة محاولة تسجيل الدخول عبر Google أو البريد الإلكتروني.');
              }}
              className="w-full py-2.5 px-4 rounded-xl neon-btn-primary text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة المحاولة</span>
            </button>
            <a
              href={cancelReturnHref}
              className="w-full py-2.5 px-4 rounded-xl neon-btn-glass text-sm font-medium text-slate-200 inline-flex items-center justify-center gap-2"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة إلى تطبيق DABERHA AI</span>
            </a>
          </div>
        )}

        <div className="pt-2 border-t border-white/10 flex items-center justify-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
          <span>ربط جلسة مشفّر لمرة واحدة · يحفظ حسابك واشتراكك بأمان</span>
        </div>
      </div>
    </main>
  );
}
