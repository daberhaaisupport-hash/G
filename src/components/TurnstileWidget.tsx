import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import type { HumanVerificationAction } from '../utils/humanVerificationLogic';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          action?: string;
          theme?: 'light' | 'dark' | 'auto';
          size?: 'normal' | 'compact' | 'flexible';
          appearance?: 'always' | 'execute' | 'interaction-only';
          language?: string;
          retry?: 'auto' | 'never';
          'retry-interval'?: number;
          'refresh-expired'?: 'auto' | 'manual' | 'never';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: (errorCode?: string) => void;
          'timeout-callback'?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

const TURNSTILE_SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile && typeof window.turnstile.render === 'function') {
    return Promise.resolve();
  }
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src^="${TURNSTILE_SCRIPT_SRC}"]`
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          turnstileScriptPromise = null;
          reject(new Error('Failed to load Cloudflare Turnstile script'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      turnstileScriptPromise = null;
      script.remove();
      reject(new Error('Failed to load Cloudflare Turnstile script'));
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export type TurnstileWidgetStatus = 'idle' | 'loading' | 'verified' | 'expired' | 'error';

interface TurnstileWidgetProps {
  siteKey: string;
  action: HumanVerificationAction;
  language?: string;
  resetSignal?: number;
  onTokenChange: (token: string | null) => void;
  onStatusChange?: (status: TurnstileWidgetStatus) => void;
}

export function TurnstileWidget({
  siteKey,
  action,
  language = 'ar',
  resetSignal = 0,
  onTokenChange,
  onStatusChange,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useRef(onTokenChange);
  const onStatusRef = useRef(onStatusChange);
  onTokenRef.current = onTokenChange;
  onStatusRef.current = onStatusChange;

  const [status, setStatus] = useState<TurnstileWidgetStatus>('loading');
  const [errorNote, setErrorNote] = useState<string | null>(null);
  const [mountNonce, setMountNonce] = useState(0);

  const updateStatus = useCallback((next: TurnstileWidgetStatus) => {
    setStatus(next);
    onStatusRef.current?.(next);
  }, []);

  const mountWidget = useCallback(async () => {
    if (!siteKey) return;
    updateStatus('loading');
    setErrorNote(null);
    onTokenRef.current(null);

    try {
      await loadTurnstileScript();
      if (!containerRef.current || !window.turnstile) {
        throw new Error('Turnstile API unavailable');
      }

      if (widgetIdRef.current) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore stale widget id
        }
        widgetIdRef.current = null;
      }

      const resolvedLang =
        language === 'auto'
          ? (typeof navigator !== 'undefined' && navigator.language?.startsWith('en') ? 'en' : 'ar')
          : language;

      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        action,
        theme: 'dark',
        size: 'flexible',
        appearance: 'interaction-only',
        language: resolvedLang,
        retry: 'auto',
        'retry-interval': 4000,
        'refresh-expired': 'auto',
        callback: (token: string) => {
          setErrorNote(null);
          onTokenRef.current(token);
          updateStatus('verified');
        },
        'expired-callback': () => {
          onTokenRef.current(null);
          setErrorNote('انتهت صلاحية التحقق البشري. اضغط «إعادة المحاولة» لتجديده.');
          updateStatus('expired');
        },
        'timeout-callback': () => {
          onTokenRef.current(null);
          setErrorNote('انتهت مهلة التحقق التلقائي. يمكنك إعادة المحاولة فوراً.');
          updateStatus('expired');
        },
        'error-callback': (errorCode?: string) => {
          onTokenRef.current(null);
          const codeStr = String(errorCode || '');
          if (codeStr.startsWith('110200')) {
            setErrorNote(
              'نطاق هذه الصفحة غير مُدرج بعد ضمن نطاقات Cloudflare Turnstile لهذا المفتاح. أضف النطاق الفعلي في لوحة Cloudflare ثم أعد المحاولة.'
            );
          } else if (codeStr.startsWith('400020')) {
            setErrorNote(
              'مفتاح Turnstile Site Key غير صالح (رمز 400020). تأكد من استخدام المفتاح العام (24 حرفاً) وليس المفتاح السري.'
            );
          } else {
            setErrorNote('حدث خلل مؤقت في تحميل التحقق البشري. اضغط «إعادة المحاولة».');
          }
          updateStatus('error');
        },
      });
    } catch {
      onTokenRef.current(null);
      setErrorNote('تعذّر الاتصال بخدمة التحقق (Cloudflare Turnstile). تحقق من الشبكة ثم أعد المحاولة.');
      updateStatus('error');
    }
  }, [action, language, siteKey, updateStatus]);

  useEffect(() => {
    void mountWidget();
    return () => {
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore cleanup failure
        }
        widgetIdRef.current = null;
      }
    };
  }, [mountWidget, mountNonce]);

  // Reset token automatically when parent form retries after an auth error (prevents token replay)
  useEffect(() => {
    if (resetSignal === 0) return;
    onTokenRef.current(null);
    if (widgetIdRef.current && window.turnstile) {
      try {
        updateStatus('loading');
        setErrorNote(null);
        window.turnstile.reset(widgetIdRef.current);
        return;
      } catch {
        // fallback to full remount
      }
    }
    setMountNonce((n) => n + 1);
  }, [resetSignal, updateStatus]);

  const handleRetry = () => {
    onTokenRef.current(null);
    setErrorNote(null);
    if (widgetIdRef.current && window.turnstile) {
      try {
        updateStatus('loading');
        window.turnstile.reset(widgetIdRef.current);
        return;
      } catch {
        // remount below
      }
    }
    setMountNonce((n) => n + 1);
  };

  return (
    <div
      className="rounded-xl border border-white/10 bg-[#070B14]/90 p-3 space-y-2.5"
      data-testid="turnstile-widget-box"
      data-status={status}
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          {status === 'loading' && (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
              <span className="text-slate-300 truncate">جارٍ التحقق البشري التلقائي...</span>
            </>
          )}
          {status === 'verified' && (
            <>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-emerald-300 font-medium truncate">
                تم التحقق البشري بنجاح
              </span>
            </>
          )}
          {(status === 'expired' || status === 'error') && (
            <>
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="text-amber-200 font-medium truncate">
                {status === 'expired' ? 'انتهت صلاحية التحقق' : 'تعذّر التحقق مؤقتاً'}
              </span>
            </>
          )}
          {status === 'idle' && (
            <>
              <ShieldCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span className="text-slate-300 truncate">حماية التحقق البشري</span>
            </>
          )}
        </div>

        {(status === 'expired' || status === 'error') ? (
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-400/30 text-sky-200 hover:bg-sky-500/25 text-[11px] font-semibold shrink-0 transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            <span>إعادة المحاولة</span>
          </button>
        ) : (
          <span className="text-[10px] font-mono text-slate-500 shrink-0" dir="ltr">
            Cloudflare Turnstile
          </span>
        )}
      </div>

      {/* Turnstile mount container — stays unobtrusive in interaction-only mode unless Cloudflare needs visual challenge */}
      <div
        ref={containerRef}
        className="w-full overflow-hidden flex justify-center [&>iframe]:max-w-full"
      />

      {errorNote && (
        <p className="text-[11px] text-amber-200/90 leading-relaxed">{errorNote}</p>
      )}
    </div>
  );
}
