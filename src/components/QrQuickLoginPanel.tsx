import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { getQuickLoginCopy } from '../i18n/quickLoginCopy';
import {
  ANDROID_TV_CLIENT_HEADER,
  ANDROID_TV_CLIENT_VALUE,
} from '../utils/androidTvAuthLogic';
import {
  QR_CHALLENGE_TTL_SECONDS,
  assertQrPayloadContainsNoSecrets,
  buildQrApprovalUrl,
  computeQrRemainingSeconds,
} from '../utils/qrQuickLoginLogic';
import { parseJsonResponse } from '../utils/safeJson';

interface QrQuickLoginPanelProps {
  onBack: () => void;
  onSuccess: () => void;
}

type QrPanelUiState =
  | 'loading'
  | 'waiting_scan'
  | 'scanned'
  | 'completing'
  | 'success'
  | 'expired'
  | 'rejected'
  | 'failed'
  | 'rate_limited';

interface ActiveChallengeRef {
  challengeId: string;
  pollSecret: string;
  expiresAtMs: number;
}

export function QrQuickLoginPanel({ onBack, onSuccess }: QrQuickLoginPanelProps) {
  const { isTvDevice, refreshProfile } = useAuth();
  const { locale, dir } = useI18n();
  const copy = getQuickLoginCopy(locale);

  const [uiState, setUiState] = useState<QrPanelUiState>('loading');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState<string>('');
  const [remainingSec, setRemainingSec] = useState<number>(QR_CHALLENGE_TTL_SECONDS);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);

  // Private secrets stay strictly in React memory (never localStorage, never URL, never QR)
  const activeChallengeRef = useRef<ActiveChallengeRef | null>(null);
  const mountedRef = useRef<boolean>(true);
  const completingRef = useRef<boolean>(false);
  const requestIdRef = useRef<number>(0);
  const autoRefreshTimerRef = useRef<number | null>(null);

  const buildHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (isTvDevice) {
      headers[ANDROID_TV_CLIENT_HEADER] = ANDROID_TV_CLIENT_VALUE;
    }
    return headers;
  }, [isTvDevice]);

  const clearAutoRefreshTimer = useCallback(() => {
    if (autoRefreshTimerRef.current !== null) {
      window.clearTimeout(autoRefreshTimerRef.current);
      autoRefreshTimerRef.current = null;
    }
  }, []);

  const createChallenge = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    clearAutoRefreshTimer();
    completingRef.current = false;
    activeChallengeRef.current = null;
    setErrorDetail(null);
    setVerifyCode('');
    setUiState('loading');

    try {
      const res = await fetch('/api/auth/qr/create', {
        method: 'POST',
        credentials: 'include',
        headers: buildHeaders(),
        body: JSON.stringify({}),
      });

      if (!mountedRef.current || requestIdRef.current !== reqId) return;

      if (res.status === 429) {
        setUiState('rate_limited');
        return;
      }

      const parsed = await parseJsonResponse<{
        ok?: boolean;
        challengeId?: string;
        pollSecret?: string;
        verifyCode?: string;
        expiresAtMs?: number;
        expiresInSec?: number;
        error?: string;
      }>(res);

      if (!mountedRef.current || requestIdRef.current !== reqId) return;

      if (
        !parsed.ok ||
        !parsed.data?.ok ||
        !parsed.data.challengeId ||
        !parsed.data.pollSecret
      ) {
        setErrorDetail(parsed.data?.error || null);
        setUiState('failed');
        return;
      }

      const approvalUrl = buildQrApprovalUrl(window.location.origin, parsed.data.challengeId);
      // Security invariant: guarantee QR payload contains ONLY the safe approval URL (no secrets/tokens)
      if (!assertQrPayloadContainsNoSecrets(approvalUrl)) {
        setUiState('failed');
        return;
      }

      const dataUrl = await QRCode.toDataURL(approvalUrl, {
        width: isTvDevice ? 240 : 224,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#06070B',
          light: '#FFFFFF',
        },
      });

      if (!mountedRef.current || requestIdRef.current !== reqId) return;

      const expiresAtMs =
        typeof parsed.data.expiresAtMs === 'number'
          ? parsed.data.expiresAtMs
          : Date.now() + QR_CHALLENGE_TTL_SECONDS * 1000;

      activeChallengeRef.current = {
        challengeId: parsed.data.challengeId,
        pollSecret: parsed.data.pollSecret,
        expiresAtMs,
      };
      setQrDataUrl(dataUrl);
      setVerifyCode(parsed.data.verifyCode || '');
      setRemainingSec(computeQrRemainingSeconds(expiresAtMs));
      setUiState('waiting_scan');
    } catch {
      if (mountedRef.current && requestIdRef.current === reqId) {
        setUiState('failed');
      }
    }
  }, [buildHeaders, clearAutoRefreshTimer, isTvDevice]);

  // Initial creation on mount
  useEffect(() => {
    mountedRef.current = true;
    void createChallenge();
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
      clearAutoRefreshTimer();
      activeChallengeRef.current = null;
    };
  }, [createChallenge, clearAutoRefreshTimer]);

  const isPollingPhase = uiState === 'waiting_scan' || uiState === 'scanned';

  // 1-second visual countdown + automatic refresh on 60s expiry
  useEffect(() => {
    if (!isPollingPhase) return;
    const tick = window.setInterval(() => {
      const current = activeChallengeRef.current;
      if (!current || completingRef.current) return;
      const secs = computeQrRemainingSeconds(current.expiresAtMs);
      setRemainingSec(secs);
      if (secs <= 0) {
        activeChallengeRef.current = null;
        setUiState('expired');
        clearAutoRefreshTimer();
        autoRefreshTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) {
            void createChallenge();
          }
        }, 1400);
      }
    }, 1000);
    return () => window.clearInterval(tick);
  }, [isPollingPhase, createChallenge, clearAutoRefreshTimer]);

  // Dedicated session completion helper — isolated from poll effect cleanup so state change never cancels it
  const finalizeApprovedChallenge = useCallback(
    async (challenge: ActiveChallengeRef, claimToken: string) => {
      try {
        const completeRes = await fetch('/api/auth/qr/complete', {
          method: 'POST',
          credentials: 'include',
          headers: buildHeaders(),
          body: JSON.stringify({
            challengeId: challenge.challengeId,
            pollSecret: challenge.pollSecret,
            claimToken,
          }),
        });

        if (!mountedRef.current) return;

        const completeParsed = await parseJsonResponse<{
          authenticated?: boolean;
          error?: string;
        }>(completeRes);

        activeChallengeRef.current = null;

        if (!completeParsed.ok || !completeParsed.data?.authenticated) {
          completingRef.current = false;
          setErrorDetail(completeParsed.data?.error || null);
          setUiState('failed');
          return;
        }

        setUiState('success');
        await refreshProfile();
        if (mountedRef.current) {
          window.setTimeout(() => {
            if (mountedRef.current) onSuccess();
          }, 550);
        }
      } catch {
        if (mountedRef.current) {
          completingRef.current = false;
          setUiState('failed');
        }
      }
    },
    [buildHeaders, refreshProfile, onSuccess]
  );

  // Server polling every 1.8 seconds using private in-memory pollSecret
  useEffect(() => {
    if (!isPollingPhase) return;

    let effectStopped = false;

    const pollOnce = async () => {
      const current = activeChallengeRef.current;
      if (!current || effectStopped || completingRef.current) return;

      try {
        const res = await fetch('/api/auth/qr/poll', {
          method: 'POST',
          credentials: 'include',
          headers: buildHeaders(),
          body: JSON.stringify({
            challengeId: current.challengeId,
            pollSecret: current.pollSecret,
          }),
        });

        if (effectStopped || !mountedRef.current || completingRef.current) return;

        if (res.status === 429) {
          activeChallengeRef.current = null;
          setUiState('rate_limited');
          return;
        }

        const parsed = await parseJsonResponse<{
          ok?: boolean;
          status?: string;
          remainingSec?: number;
          claimToken?: string;
        }>(res);

        if (!parsed.ok || !parsed.data) {
          return;
        }

        const status = parsed.data.status;
        if (typeof parsed.data.remainingSec === 'number') {
          setRemainingSec(parsed.data.remainingSec);
        }

        if (status === 'scanned') {
          setUiState('scanned');
          return;
        }

        if (status === 'rejected') {
          activeChallengeRef.current = null;
          setUiState('rejected');
          return;
        }

        if (status === 'expired') {
          activeChallengeRef.current = null;
          setUiState('expired');
          clearAutoRefreshTimer();
          autoRefreshTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current) void createChallenge();
          }, 1400);
          return;
        }

        if (status === 'approved' && parsed.data.claimToken) {
          completingRef.current = true;
          setUiState('completing');
          void finalizeApprovedChallenge(current, parsed.data.claimToken);
        }
      } catch {
        // Transient network hiccup — next poll interval will retry cleanly
      }
    };

    const intervalId = window.setInterval(() => {
      void pollOnce();
    }, 1800);

    return () => {
      effectStopped = true;
      window.clearInterval(intervalId);
    };
  }, [
    isPollingPhase,
    buildHeaders,
    clearAutoRefreshTimer,
    createChallenge,
    finalizeApprovedChallenge,
  ]);

  const progressPct = Math.max(
    0,
    Math.min(100, Math.round((remainingSec / QR_CHALLENGE_TTL_SECONDS) * 100))
  );

  const BackIcon = dir === 'rtl' ? ArrowRight : ArrowLeft;

  return (
    <div data-testid="qr-quick-login-panel" className="space-y-4">
      {/* Status Banner (Explicit text + icon, never hue-only) */}
      <div
        role="status"
        aria-live="polite"
        data-testid="qr-login-status"
        data-qr-state={uiState}
        className={`p-3 rounded-xl border text-xs sm:text-sm flex items-start gap-2.5 ${
          uiState === 'success'
            ? 'bg-emerald-500/12 border-emerald-400/35 text-emerald-100'
            : uiState === 'scanned' || uiState === 'completing'
              ? 'bg-sky-500/14 border-sky-400/40 text-sky-100'
              : uiState === 'expired'
                ? 'bg-amber-500/12 border-amber-400/35 text-amber-100'
                : uiState === 'rejected' || uiState === 'failed' || uiState === 'rate_limited'
                  ? 'bg-rose-500/12 border-rose-400/35 text-rose-100'
                  : 'bg-[#09152E] border-sky-400/20 text-slate-200'
        }`}
      >
        {uiState === 'loading' || uiState === 'completing' ? (
          <Loader2 className="w-4 h-4 shrink-0 mt-0.5 animate-spin text-sky-300" />
        ) : uiState === 'success' ? (
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
        ) : uiState === 'scanned' ? (
          <Smartphone className="w-4 h-4 shrink-0 mt-0.5 text-sky-300" />
        ) : uiState === 'expired' ? (
          <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
        ) : uiState === 'rejected' || uiState === 'failed' || uiState === 'rate_limited' ? (
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
        ) : (
          <QrCode className="w-4 h-4 shrink-0 mt-0.5 text-sky-300" />
        )}
        <span className="leading-relaxed">
          {uiState === 'loading' && copy.statusLoading}
          {uiState === 'waiting_scan' && copy.statusWaitingScan}
          {(uiState === 'scanned' || uiState === 'completing') && copy.statusScanned}
          {uiState === 'success' && copy.statusSuccess}
          {uiState === 'expired' && copy.statusExpired}
          {uiState === 'rejected' && copy.statusRejected}
          {uiState === 'rate_limited' && copy.statusRateLimited}
          {uiState === 'failed' && (errorDetail || copy.statusFailed)}
        </span>
      </div>

      {/* Responsive 2-Column Layout on TV / Desktop (fits 100% above the fold on 1280x720 Android TV!) */}
      <div className="grid grid-cols-1 md:grid-cols-[auto_minmax(0,1fr)] items-center gap-5">
        {/* Left/Start Column: High-Contrast QR Code Stage + Countdown */}
        <div className="flex flex-col items-center gap-2.5">
          <div className="relative p-3 rounded-2xl bg-white shadow-[0_12px_40px_-16px_rgba(56,189,248,0.45)]">
            {qrDataUrl && uiState !== 'loading' ? (
              <img
                src={qrDataUrl}
                alt={copy.panelTitle}
                data-testid="qr-code-image"
                className={`block rounded-lg transition-opacity duration-200 w-48 h-48 sm:w-52 sm:h-52 ${
                  uiState === 'expired' || uiState === 'rejected' || uiState === 'failed'
                    ? 'opacity-20'
                    : 'opacity-100'
                }`}
              />
            ) : (
              <div className="flex items-center justify-center rounded-lg bg-slate-100 text-slate-500 w-48 h-48 sm:w-52 sm:h-52">
                <Loader2 className="w-8 h-8 animate-spin text-sky-600" />
              </div>
            )}

            {uiState === 'success' && (
              <div className="absolute inset-0 rounded-2xl bg-slate-950/80 flex flex-col items-center justify-center gap-2 text-emerald-300">
                <CheckCircle2 className="w-12 h-12" />
              </div>
            )}
          </div>

          <div className="w-full max-w-[232px] space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
              <span className="inline-flex items-center gap-1 font-medium tabular-nums">
                <Clock className="w-3.5 h-3.5 text-sky-400" />
                <span data-testid="qr-countdown">{copy.secondsRemaining(remainingSec)}</span>
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  remainingSec <= 12 ? 'bg-amber-400' : 'bg-sky-400'
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Right/End Column: Verification Match Code, Steps, Actions */}
        <div className="space-y-3.5 min-w-0">
          {verifyCode && (
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#09152E] border border-sky-400/20">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-400">{copy.verifyCodeLabel}</div>
                <div className="text-[11px] text-slate-500 leading-snug">{copy.verifyCodeHint}</div>
              </div>
              <span
                dir="ltr"
                data-testid="qr-verify-code"
                className="font-mono tabular-nums text-lg font-bold tracking-wider text-sky-200 shrink-0"
              >
                {verifyCode}
              </span>
            </div>
          )}

          <ol className="text-xs text-slate-300/90 space-y-1.5 px-1 list-decimal list-inside leading-relaxed">
            <li>{copy.step1}</li>
            <li>{copy.step2}</li>
            <li>{copy.step3}</li>
          </ol>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
            <button
              type="button"
              data-testid="qr-refresh-btn"
              disabled={uiState === 'loading' || uiState === 'completing' || uiState === 'success'}
              onClick={() => void createChallenge()}
              className="flex-1 py-2.5 px-3.5 rounded-xl neon-btn-glass text-xs font-semibold text-sky-200 hover:text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span className="whitespace-nowrap">{copy.refreshCodeNow}</span>
            </button>

            <button
              type="button"
              data-testid="qr-back-btn"
              onClick={onBack}
              className="flex-1 py-2.5 px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-slate-200 inline-flex items-center justify-center gap-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              <BackIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{copy.backToStandardLogin}</span>
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-400 pt-0.5">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-sky-400/80 shrink-0" />
              <span>{copy.brandName}</span>
            </span>
            <span>{copy.singleUseBadge}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
