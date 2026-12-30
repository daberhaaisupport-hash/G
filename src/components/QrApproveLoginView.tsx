import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Globe,
  Loader2,
  Monitor,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  Tv,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { getQuickLoginCopy } from '../i18n/quickLoginCopy';
import {
  computeQrRemainingSeconds,
  normalizeQrHexToken,
  normalizeQrManualCode,
  type QrDeviceSummary,
} from '../utils/qrQuickLoginLogic';
import { parseJsonResponse } from '../utils/safeJson';
import type { AppRoute } from './Navbar';

interface QrApproveLoginViewProps {
  initialChallengeId?: string | null;
  initialManualCode?: string | null;
  onNavigate: (next: AppRoute) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

type ApprovePhase =
  | 'need_signin'
  | 'loading'
  | 'confirm'
  | 'submitting'
  | 'approved'
  | 'rejected'
  | 'expired'
  | 'already_used'
  | 'invalid';

interface InspectedChallenge {
  challengeId: string | null;
  manualCode: string | null;
  deviceSummary: QrDeviceSummary;
  verifyCode: string;
  expiresAtMs: number;
  accountDisplayName: string;
  accountEmail: string;
}

function DeviceCategoryIcon({ category }: { category: QrDeviceSummary['category'] }) {
  if (category === 'android_tv') return <Tv className="w-6 h-6 text-sky-300" />;
  if (category === 'mobile') return <Smartphone className="w-6 h-6 text-sky-300" />;
  if (category === 'tablet') return <Tablet className="w-6 h-6 text-sky-300" />;
  return <Monitor className="w-6 h-6 text-sky-300" />;
}

export function QrApproveLoginView({
  initialChallengeId,
  initialManualCode,
  onNavigate,
  onOpenAuth,
}: QrApproveLoginViewProps) {
  const { user, loading: authLoading, getAuthToken } = useAuth();
  const { locale } = useI18n();
  const copy = getQuickLoginCopy(locale);

  const resolvedChallengeId = (() => {
    if (initialChallengeId) return normalizeQrHexToken(initialChallengeId);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      return normalizeQrHexToken(params.get('c'));
    }
    return null;
  })();

  const resolvedManualCode = (() => {
    if (resolvedChallengeId) return null;
    if (initialManualCode) return normalizeQrManualCode(initialManualCode)?.formatted ?? null;
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      return normalizeQrManualCode(params.get('code'))?.formatted ?? null;
    }
    return null;
  })();

  const hasValidIdentifier = Boolean(resolvedChallengeId || resolvedManualCode);

  const [phase, setPhase] = useState<ApprovePhase>(() =>
    hasValidIdentifier ? 'loading' : 'invalid'
  );
  const [details, setDetails] = useState<InspectedChallenge | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(60);
  const [actionError, setActionError] = useState<string | null>(null);

  const inspectChallenge = useCallback(
    async (params: { challengeId: string | null; manualCode: string | null }) => {
      setPhase('loading');
      setActionError(null);
      try {
        const queryStr = params.challengeId
          ? `c=${encodeURIComponent(params.challengeId)}`
          : `code=${encodeURIComponent(params.manualCode || '')}`;
        const token = await getAuthToken();
        const res = await fetch(`/api/auth/qr/inspect?${queryStr}`, {
          method: 'GET',
          credentials: 'include',
          headers: {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        });

        if (res.status === 401) {
          setPhase('need_signin');
          return;
        }

        const parsed = await parseJsonResponse<{
          ok?: boolean;
          reason?: string;
          deviceSummary?: QrDeviceSummary;
          verifyCode?: string;
          remainingSec?: number;
          expiresAtMs?: number;
          account?: { displayName?: string; email?: string };
        }>(res);

        if (!parsed.ok || !parsed.data?.ok || !parsed.data.deviceSummary) {
          const reason = parsed.data?.reason;
          if (reason === 'expired') setPhase('expired');
          else if (reason === 'already_used') setPhase('already_used');
          else if (reason === 'rejected') setPhase('rejected');
          else setPhase('invalid');
          return;
        }

        const expiresAtMs =
          typeof parsed.data.expiresAtMs === 'number'
            ? parsed.data.expiresAtMs
            : Date.now() + (parsed.data.remainingSec ?? 60) * 1000;

        setDetails({
          challengeId: params.challengeId,
          manualCode: params.manualCode,
          deviceSummary: parsed.data.deviceSummary,
          verifyCode: parsed.data.verifyCode || params.manualCode || '000-000',
          expiresAtMs,
          accountDisplayName: parsed.data.account?.displayName || user?.displayName || '',
          accountEmail: parsed.data.account?.email || user?.email || '',
        });
        setRemainingSec(computeQrRemainingSeconds(expiresAtMs));
        setPhase('confirm');
      } catch {
        setPhase('invalid');
      }
    },
    [getAuthToken, user?.displayName, user?.email]
  );

  useEffect(() => {
    if (!hasValidIdentifier) {
      setPhase('invalid');
      return;
    }
    if (authLoading) return;
    if (!user) {
      setPhase('need_signin');
      return;
    }
    void inspectChallenge({
      challengeId: resolvedChallengeId,
      manualCode: resolvedManualCode,
    });
  }, [hasValidIdentifier, resolvedChallengeId, resolvedManualCode, authLoading, user, inspectChallenge]);

  // Live countdown while waiting for user explicit button tap
  useEffect(() => {
    if (phase !== 'confirm' || !details) return;
    const id = window.setInterval(() => {
      const secs = computeQrRemainingSeconds(details.expiresAtMs);
      setRemainingSec(secs);
      if (secs <= 0) {
        setPhase('expired');
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase, details]);

  const submitDecision = async (decision: 'approve' | 'reject') => {
    if (!details) return;
    setActionError(null);
    setPhase('submitting');
    try {
      const bodyPayload = details.challengeId
        ? { challengeId: details.challengeId, decision }
        : { manualCode: details.manualCode, decision };
      const token = await getAuthToken();
      const res = await fetch('/api/auth/qr/approve', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(bodyPayload),
      });

      const parsed = await parseJsonResponse<{
        ok?: boolean;
        decision?: 'approve' | 'reject';
        reason?: string;
        error?: string;
      }>(res);

      if (!parsed.ok || !parsed.data?.ok) {
        const reason = parsed.data?.reason;
        if (reason === 'expired') {
          setPhase('expired');
          return;
        }
        if (reason === 'already_decided') {
          setPhase('already_used');
          return;
        }
        setActionError(parsed.data?.error || copy.statusFailed);
        setPhase('confirm');
        return;
      }

      setPhase(decision === 'approve' ? 'approved' : 'rejected');
    } catch {
      setActionError(copy.statusFailed);
      setPhase('confirm');
    }
  };

  return (
    <div
      data-testid="qr-approve-view"
      data-approve-phase={phase}
      className="min-h-[calc(100vh-4rem)] flex items-center justify-center px-4 py-8"
    >
      <div className="w-full max-w-md rounded-2xl glass-panel border border-sky-400/25 p-5 sm:p-7 space-y-5 shadow-[0_24px_60px_-20px_rgba(14,165,233,0.35)]">
        {/* Header */}
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs font-medium text-sky-300">{copy.brandName}</div>
            <h1 className="font-display text-xl font-bold text-white mt-0.5">
              {copy.approveTitle}
            </h1>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">{copy.approveSubtitle}</p>
          </div>
        </div>

        {/* Unauthenticated Phone Gate */}
        {phase === 'need_signin' && (
          <div className="p-4 sm:p-5 rounded-xl bg-[#09152E] border border-sky-400/25 space-y-4">
            <div className="flex items-start gap-3">
              <Smartphone className="w-5 h-5 text-sky-300 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-white">{copy.approveNeedSignInTitle}</h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {copy.approveNeedSignInDesc}
                </p>
              </div>
            </div>
            <button
              type="button"
              data-testid="qr-approve-signin-btn"
              onClick={() => onOpenAuth('login')}
              className="w-full py-2.5 px-4 rounded-xl neon-btn-primary text-sm font-bold cursor-pointer"
            >
              {copy.approveSignInFirstBtn}
            </button>
          </div>
        )}

        {/* Loading / Submitting */}
        {(phase === 'loading' || phase === 'submitting') && (
          <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-300">
            <Loader2 className="w-8 h-8 animate-spin text-sky-400" />
            <p className="text-sm">{copy.approveProcessing}</p>
          </div>
        )}

        {/* Explicit Device Confirmation Card */}
        {phase === 'confirm' && details && (
          <div className="space-y-4">
            {actionError && (
              <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-400/35 text-rose-100 text-xs sm:text-sm flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
                <span>{actionError}</span>
              </div>
            )}

            {/* Requesting Device Details */}
            <div className="rounded-xl bg-[#09152E] border border-sky-400/20 divide-y divide-white/[0.07]">
              <div className="p-4 flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-xl bg-sky-500/12 border border-sky-400/25 flex items-center justify-center shrink-0">
                  <DeviceCategoryIcon category={details.deviceSummary.category} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400">{copy.approveDeviceLabel}</div>
                  <div
                    data-testid="qr-approve-device-category"
                    className="text-sm font-bold text-white truncate"
                  >
                    {copy.deviceCategories[details.deviceSummary.category]}
                  </div>
                  <div
                    data-testid="qr-approve-device-label"
                    className="text-xs text-sky-200/90 mt-0.5 truncate"
                  >
                    {details.deviceSummary.deviceLabel}
                  </div>
                </div>
              </div>

              <div className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-400 inline-flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-slate-400" />
                  <span>{copy.approveNetworkLabel}</span>
                </span>
                <span dir="ltr" className="font-mono text-slate-200">
                  {details.deviceSummary.ipMasked}
                </span>
              </div>

              <div className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-400 inline-flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{copy.approveAccountLabel}</span>
                </span>
                <span className="text-white font-semibold truncate max-w-[60%]">
                  {details.accountDisplayName || details.accountEmail}
                </span>
              </div>

              <div className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-400 inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-sky-400" />
                  <span>{copy.secondsRemaining(remainingSec)}</span>
                </span>
                <span className="text-sky-300 font-semibold">{copy.singleUseBadge}</span>
              </div>
            </div>

            {/* Visual Verification Code Match */}
            <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-400/30 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-sky-100">
                  {copy.approveVerifyMatchLabel}
                </div>
                <div className="text-[11px] text-slate-300/90 mt-0.5 leading-snug">
                  {copy.approveVerifyMatchHint}
                </div>
              </div>
              <span
                dir="ltr"
                data-testid="qr-approve-verify-code"
                className="font-mono tabular-nums text-lg font-bold tracking-wider text-white shrink-0"
              >
                {details.verifyCode}
              </span>
            </div>

            <div className="flex items-start gap-2 text-xs text-amber-200/90 px-1 leading-relaxed">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
              <span>{copy.approveWarning}</span>
            </div>

            {/* Explicit Confirm & Reject Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                data-testid="qr-approve-confirm-btn"
                onClick={() => void submitDecision('approve')}
                className="py-3 px-4 rounded-xl neon-btn-primary text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{copy.approveConfirmBtn}</span>
              </button>
              <button
                type="button"
                data-testid="qr-approve-reject-btn"
                onClick={() => void submitDecision('reject')}
                className="py-3 px-4 rounded-xl bg-rose-500/14 hover:bg-rose-500/24 border border-rose-400/35 text-rose-100 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <XCircle className="w-4 h-4 shrink-0" />
                <span>{copy.approveRejectBtn}</span>
              </button>
            </div>
          </div>
        )}

        {/* Post-decision & Terminal States */}
        {phase === 'approved' && (
          <div
            data-testid="qr-approve-success"
            className="p-5 rounded-xl bg-emerald-500/12 border border-emerald-400/35 text-center space-y-2.5"
          >
            <CheckCircle2 className="w-11 h-11 text-emerald-400 mx-auto" />
            <h2 className="font-display text-lg font-bold text-white">
              {copy.approveSuccessTitle}
            </h2>
            <p className="text-xs sm:text-sm text-emerald-100/90 leading-relaxed">
              {copy.approveSuccessDesc}
            </p>
          </div>
        )}

        {phase === 'rejected' && (
          <div
            data-testid="qr-approve-rejected"
            className="p-5 rounded-xl bg-rose-500/12 border border-rose-400/35 text-center space-y-2.5"
          >
            <XCircle className="w-11 h-11 text-rose-400 mx-auto" />
            <h2 className="font-display text-lg font-bold text-white">
              {copy.approveRejectedTitle}
            </h2>
            <p className="text-xs sm:text-sm text-rose-100/90 leading-relaxed">
              {copy.approveRejectedDesc}
            </p>
          </div>
        )}

        {phase === 'expired' && (
          <div
            data-testid="qr-approve-expired"
            className="p-5 rounded-xl bg-amber-500/12 border border-amber-400/35 text-center space-y-2.5"
          >
            <Clock className="w-11 h-11 text-amber-300 mx-auto" />
            <h2 className="font-display text-lg font-bold text-white">
              {copy.approveExpiredTitle}
            </h2>
            <p className="text-xs sm:text-sm text-amber-100/90 leading-relaxed">
              {copy.approveExpiredDesc}
            </p>
          </div>
        )}

        {phase === 'already_used' && (
          <div
            data-testid="qr-approve-used"
            className="p-5 rounded-xl bg-sky-500/12 border border-sky-400/35 text-center space-y-2.5"
          >
            <QrCode className="w-11 h-11 text-sky-300 mx-auto" />
            <h2 className="font-display text-lg font-bold text-white">
              {copy.approveAlreadyUsedTitle}
            </h2>
            <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
              {copy.approveAlreadyUsedDesc}
            </p>
          </div>
        )}

        {phase === 'invalid' && (
          <div
            data-testid="qr-approve-invalid"
            className="p-5 rounded-xl bg-rose-500/10 border border-rose-400/30 text-center space-y-2.5"
          >
            <AlertCircle className="w-11 h-11 text-rose-400 mx-auto" />
            <h2 className="font-display text-lg font-bold text-white">
              {copy.approveInvalidTitle}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {copy.approveInvalidDesc}
            </p>
          </div>
        )}

        {/* Footer Navigation */}
        <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10 text-xs">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'qr-scan' })}
            className="text-sky-300 hover:text-sky-200 font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>{copy.scanAnotherDevice}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'home' })}
            className="text-slate-300 hover:text-white font-medium cursor-pointer"
          >
            {copy.returnHome}
          </button>
        </div>
      </div>
    </div>
  );
}
