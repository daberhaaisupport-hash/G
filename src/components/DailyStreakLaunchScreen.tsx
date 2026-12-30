import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Flame,
  Gift,
  Loader2,
  LogIn,
  ShieldCheck,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import type { AppRoute } from './Navbar';

type RequestStatus =
  | 'pending_admin_review'
  | 'approved'
  | 'rejected'
  | 'gift_code_issued'
  | 'redeemed';

type DisplayStatus = 'disabled' | 'in_progress' | 'eligible' | RequestStatus;

interface PublicStreakConfig {
  isEnabled: boolean;
  requiredDays: number;
  rewardAmount: string;
  rewardCurrency: string;
  rewardCurrencySymbol: string;
  rewardUsdCents: number;
  giftCodeExpiryDays: number;
  serverTimezone: string;
  todayServerDay: string;
  tiktokHandle: string;
  tiktokProfileUrl: string;
}

interface StreakRequestItem {
  id: number;
  referenceId: string;
  streakCycleId: number;
  streakDaysAchieved: number;
  requiredDaysSnapshot: number;
  cycleStartDay: string;
  qualifiedDay: string;
  rewardAmount: string;
  rewardCurrency: string;
  rewardUsdCents: number;
  status: RequestStatus;
  rejectionReason: string | null;
  giftCardCode: string | null;
  giftCardExpiresAt: string | null;
  giftCardRedeemed: boolean;
}

interface CheckInResponsePayload {
  checkIn: {
    recordedNewDay: boolean;
    alreadyCheckedInToday: boolean;
    resetOccurred: boolean;
    todayServerDay: string;
    serverTimezone: string;
  };
  summary: {
    config: PublicStreakConfig;
    streak: {
      currentStreak: number;
      longestStreak: number;
      totalLoginDays: number;
      streakCycleId: number;
      cycleStartDay: string | null;
      lastLoginDay: string | null;
      loggedInToday: boolean;
      isMissedWindowReset: boolean;
    };
    eligibility: {
      displayStatus: DisplayStatus;
      canClaim: boolean;
      remainingDays: number;
      progressPercent: number;
    };
    activeRequest: StreakRequestItem | null;
  };
}

interface DailyStreakLaunchScreenProps {
  open: boolean;
  onContinue: () => void;
  onOpenAuth: (mode: 'login' | 'register', notice?: string) => void;
  onNavigate: (next: AppRoute) => void;
}

/**
 * Mandatory Daily Streak Screen displayed on EVERY fresh website/app opening
 * for both logged-in users and guest users.
 *
 * CRITICAL RULE:
 * - Never reads or writes localStorage/sessionStorage to skip display.
 * - Always runs server-side check-in for logged-in users (idempotent per server day).
 * - If already checked in today, displays "Today's check-in completed ✓" with the exact same streak.
 */
export function DailyStreakLaunchScreen({
  open,
  onContinue,
  onOpenAuth,
  onNavigate,
}: DailyStreakLaunchScreenProps) {
  const { user, loading: authLoading, apiFetch } = useAuth();
  const { isRtl, dir } = useI18n();
  const isAr = isRtl;

  const [fetching, setFetching] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [guestConfig, setGuestConfig] = useState<PublicStreakConfig | null>(null);
  const [loggedInData, setLoggedInData] = useState<CheckInResponsePayload | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
  const [actionNotice, setActionNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Guard against double React StrictMode POST within the same mount while still calling server once per open/user
  const lastFetchedModeRef = useRef<string | null>(null);

  const loadForCurrentState = useCallback(async () => {
    if (!open || authLoading) return;

    const modeKey = user ? `user:${user.id}` : 'guest';
    if (lastFetchedModeRef.current === modeKey) {
      return;
    }
    lastFetchedModeRef.current = modeKey;

    setFetching(true);
    setError(null);

    try {
      if (user) {
        const res = await apiFetch('/api/daily-streak/check-in', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(
            json.error || (isAr ? 'تعذّر التحقق من تسجيل الدخول اليومي.' : 'Failed to verify daily check-in.')
          );
        }
        setLoggedInData(json as CheckInResponsePayload);
        setGuestConfig(null);
      } else {
        const res = await fetch('/api/daily-streak/public-config', {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
        });
        const json = await res.json();
        if (!res.ok || !json.config) {
          throw new Error(
            json.error || (isAr ? 'تعذّر تحميل تفاصيل المكافآت اليومية.' : 'Failed to load daily rewards info.')
          );
        }
        setGuestConfig(json.config as PublicStreakConfig);
        setLoggedInData(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : (isAr ? 'حدث خطأ غير متوقع.' : 'Unexpected error.'));
    } finally {
      setFetching(false);
    }
  }, [apiFetch, authLoading, isAr, open, user]);

  useEffect(() => {
    void loadForCurrentState();
  }, [loadForCurrentState]);

  const activeConfig = loggedInData?.summary.config ?? guestConfig;
  const currentStreak = loggedInData?.summary.streak.currentStreak ?? 0;
  const requiredDays = activeConfig?.requiredDays ?? 7;
  const remainingDays = loggedInData
    ? loggedInData.summary.eligibility.remainingDays
    : requiredDays;
  const progressPercent = loggedInData
    ? loggedInData.summary.eligibility.progressPercent
    : 0;

  const stepSlots = useMemo(() => {
    if (requiredDays > 14) return null;
    return Array.from({ length: requiredDays }, (_, idx) => ({
      dayNum: idx + 1,
      reached: idx + 1 <= currentStreak,
    }));
  }, [currentStreak, requiredDays]);

  if (!open) return null;

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleClaim = async () => {
    if (!loggedInData?.summary.eligibility.canClaim || claiming) return;
    setClaiming(true);
    setActionNotice(null);
    try {
      const idemKey = `streak-cycle-${loggedInData.summary.streak.streakCycleId}`;
      const res = await apiFetch('/api/daily-streak/claim', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idemKey,
        },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || (isAr ? 'تعذّر إرسال طلب المكافأة.' : 'Could not submit reward claim.'));
      }
      if (json.summary) {
        setLoggedInData((prev) =>
          prev
            ? {
                ...prev,
                summary: json.summary,
              }
            : prev
        );
      }
      setActionNotice({
        type: 'success',
        text: isAr
          ? `تم تسجيل طلب المكافأة برقم مرجعي ${json.referenceId}. أرسله لحساب DABERHA AI الرسمي على TikTok للمراجعة اليدوية.`
          : `Reward request created (${json.referenceId}). Send it to official DABERHA AI TikTok for manual admin review.`,
      });
    } catch (err) {
      setActionNotice({
        type: 'error',
        text: err instanceof Error ? err.message : (isAr ? 'تعذّر تنفيذ المطالبة.' : 'Claim failed.'),
      });
    } finally {
      setClaiming(false);
    }
  };

  const handleRedeem = async (code: string) => {
    if (!code || redeeming) return;
    setRedeeming(true);
    setActionNotice(null);
    try {
      const res = await apiFetch('/api/wallet/gift-cards/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || (isAr ? 'تعذّر استرداد بطاقة الهدية.' : 'Failed to redeem gift card.'));
      }
      // Refresh summary without re-recording
      const summaryRes = await apiFetch('/api/daily-streak/me');
      if (summaryRes.ok) {
        const refreshed = await summaryRes.json();
        setLoggedInData((prev) =>
          prev
            ? {
                ...prev,
                summary: refreshed,
              }
            : prev
        );
      }
      setActionNotice({
        type: 'success',
        text: isAr
          ? 'تم استرداد بطاقة الهدية وإضافة الرصيد إلى محفظة DABERHA WALLET بنجاح!'
          : 'Gift card redeemed into your DABERHA WALLET!',
      });
    } catch (err) {
      setActionNotice({
        type: 'error',
        text: err instanceof Error ? err.message : (isAr ? 'فشل الاسترداد.' : 'Redemption failed.'),
      });
    } finally {
      setRedeeming(false);
    }
  };

  const rewardFormatted = activeConfig
    ? `${activeConfig.rewardAmount} ${activeConfig.rewardCurrency}`
    : '5.00 USD';

  const activeRequest = loggedInData?.summary.activeRequest ?? null;
  const checkInInfo = loggedInData?.checkIn ?? null;
  const ContinueArrow = isAr ? ArrowLeft : ArrowRight;

  const requestStatusLabel = (status: RequestStatus) => {
    const map: Record<RequestStatus, [string, string]> = {
      pending_admin_review: ['قيد مراجعة الإدارة', 'Pending Admin Review'],
      approved: ['تمت الموافقة', 'Approved'],
      rejected: ['مرفوض', 'Rejected'],
      gift_code_issued: ['تم إصدار كود الهدية', 'Gift Code Issued'],
      redeemed: ['تم الاسترداد في المحفظة', 'Redeemed'],
    };
    const pair = map[status];
    return pair ? (isAr ? pair[0] : pair[1]) : status;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="daily-streak-launch-title"
      data-testid="daily-streak-launch-screen"
      dir={dir}
      className="fixed inset-0 z-40 overflow-y-auto bg-[#030917]/95 backdrop-blur-xl flex items-center justify-center p-4 sm:p-6"
    >
      <div className="w-full max-w-xl rounded-2xl border border-sky-400/25 bg-gradient-to-b from-[#0D1D3D] via-[#09152E] to-[#060E20] shadow-[0_32px_90px_-24px_rgba(2,6,23,0.95)] p-5 sm:p-7 space-y-5 my-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-sky-400/15 pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className="font-bold text-sky-300">DABERHA DAILY STREAK REWARDS</span>
              {activeConfig && (
                <>
                  <span aria-hidden="true">·</span>
                  <span dir="ltr" className="tabular-nums">
                    {activeConfig.todayServerDay} ({activeConfig.serverTimezone})
                  </span>
                </>
              )}
            </div>
            <h1
              id="daily-streak-launch-title"
              className="font-display text-xl sm:text-2xl font-extrabold text-white tracking-tight"
            >
              {isAr ? 'مكافأة الدخول اليومي المتتالي' : 'Daily Login Streak Check-In'}
            </h1>
          </div>

          <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
            <Flame className="w-5 h-5" />
          </div>
        </div>

        {/* Loading State */}
        {authLoading || fetching ? (
          <div
            data-testid="daily-streak-launch-loading"
            className="py-10 flex flex-col items-center justify-center gap-3 text-center"
          >
            <Loader2 className="w-7 h-7 text-sky-400 animate-spin" />
            <p className="text-sm text-slate-300">
              {isAr
                ? 'جارٍ التحقق من حالة الدخول اليومي من الخادم...'
                : 'Verifying your daily check-in status with the server...'}
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {error && (
              <div className="rounded-xl border border-rose-400/30 bg-rose-950/35 px-4 py-3 text-xs sm:text-sm text-rose-200">
                {error}
              </div>
            )}

            {/* Daily Check-In Status Banner */}
            {user && checkInInfo ? (
              <div
                data-testid="daily-streak-checkin-banner"
                data-already-checked-in={checkInInfo.alreadyCheckedInToday ? 'true' : 'false'}
                className={`rounded-xl border px-4 py-3.5 flex items-start gap-3 ${
                  checkInInfo.alreadyCheckedInToday
                    ? 'border-sky-400/30 bg-sky-950/40 text-sky-100'
                    : 'border-emerald-400/35 bg-emerald-950/35 text-emerald-100'
                }`}
              >
                <CheckCircle2
                  className={`w-5 h-5 shrink-0 mt-0.5 ${
                    checkInInfo.alreadyCheckedInToday ? 'text-sky-300' : 'text-emerald-300'
                  }`}
                />
                <div className="space-y-0.5">
                  <div className="text-sm font-bold" data-testid="daily-streak-checkin-status-text">
                    {checkInInfo.alreadyCheckedInToday
                      ? isAr
                        ? 'تم تسجيل دخولك اليوم ✓'
                        : "Today's check-in completed ✓"
                      : isAr
                        ? 'تم تسجيل دخولك اليوم بنجاح ✓'
                        : "Today's check-in recorded ✓"}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {checkInInfo.alreadyCheckedInToday
                      ? isAr
                        ? 'لقد سجّلت دخولك لهذا اليوم مسبقاً. يتم عرض سلسلتك الحالية كما هي دون زيادة مكررة.'
                        : "Today's check-in completed ✓ — your current streak remains unchanged and repeat visits today are never double-counted."
                      : checkInInfo.resetOccurred
                        ? isAr
                          ? 'تم بدء سلسلة جديدة بعد انقطاع يوم كامل. واصل الدخول يومياً للوصول إلى المكافأة.'
                          : 'A fresh streak cycle started after a missed daily window. Keep logging in daily to unlock your reward.'
                        : isAr
                          ? 'تم توثيق دخولك اليومي عبر الخادم وتحديث سلسلتك المتتالية.'
                          : 'Your daily login has been verified server-side and added to your consecutive streak.'}
                  </p>
                </div>
              </div>
            ) : !user ? (
              <div
                data-testid="daily-streak-guest-banner"
                className="rounded-xl border border-sky-400/25 bg-sky-950/30 px-4 py-3.5 text-xs sm:text-sm text-slate-200 leading-relaxed"
              >
                {isAr
                  ? `سجّل دخولك يومياً لمدة ${requiredDays} أيام متتالية لتحصل على بطاقة هدية بقيمة ${rewardFormatted} في محفظة DABERHA WALLET بعد مراجعة واعتماد الإدارة.`
                  : `Log in for ${requiredDays} consecutive days to earn a ${rewardFormatted} DABERHA Wallet gift card (manually verified and approved by admin). Sign in to start tracking your daily streak.`}
              </div>
            ) : null}

            {/* Metrics Grid */}
            <div className="grid grid-cols-3 gap-3 sm:gap-4 border-y border-sky-400/10 py-4">
              <div className="space-y-1">
                <div className="text-[11px] sm:text-xs text-slate-400">
                  {isAr ? 'السلسلة الحالية' : 'Current Streak'}
                </div>
                <div className="flex items-baseline gap-1">
                  <span
                    data-testid="daily-streak-launch-count"
                    className="font-display text-2xl sm:text-3xl font-extrabold text-white tabular-nums"
                  >
                    {currentStreak}
                  </span>
                  <span className="text-xs text-slate-400 tabular-nums">/ {requiredDays}</span>
                </div>
              </div>

              <div className="space-y-1 border-s border-sky-400/10 ps-3 sm:ps-4">
                <div className="text-[11px] sm:text-xs text-slate-400">
                  {isAr ? 'قيمة المكافأة' : 'Reward Value'}
                </div>
                <div className="font-display text-xl sm:text-2xl font-extrabold text-sky-300 tabular-nums">
                  <span dir="ltr" className="inline-block">
                    {rewardFormatted}
                  </span>
                </div>
              </div>

              <div className="space-y-1 border-s border-sky-400/10 ps-3 sm:ps-4">
                <div className="text-[11px] sm:text-xs text-slate-400">
                  {isAr ? 'الأيام المتبقية' : 'Days Left'}
                </div>
                <div className="font-display text-xl sm:text-2xl font-extrabold text-white tabular-nums">
                  {remainingDays === 0 ? (isAr ? 'مكتمل!' : 'Ready!') : remainingDays}
                </div>
              </div>
            </div>

            {/* Progress Bar & Step Slots */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-slate-300 tabular-nums">
                <span>{isAr ? 'التقدم نحو بطاقة الهدية' : 'Progress Toward Gift Card'}</span>
                <span className="font-semibold text-sky-300">{progressPercent}%</span>
              </div>
              <div
                className="h-2.5 w-full rounded-full bg-slate-950/90 overflow-hidden border border-sky-400/15"
                role="progressbar"
                aria-valuenow={progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              {stepSlots && (
                <div className="grid grid-cols-7 gap-1.5 pt-1">
                  {stepSlots.map((slot) => (
                    <div
                      key={slot.dayNum}
                      className={`py-1.5 rounded-lg text-center text-[11px] font-semibold tabular-nums border ${
                        slot.reached
                          ? 'bg-sky-500/20 border-sky-400/45 text-sky-100'
                          : 'bg-slate-950/55 border-slate-800 text-slate-500'
                      }`}
                    >
                      {isAr ? `ي${slot.dayNum}` : `D${slot.dayNum}`}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {actionNotice && (
              <div
                role="status"
                className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                  actionNotice.type === 'success'
                    ? 'border-emerald-400/35 bg-emerald-950/40 text-emerald-100'
                    : 'border-rose-400/35 bg-rose-950/40 text-rose-100'
                }`}
              >
                {actionNotice.text}
              </div>
            )}

            {/* Eligible Claim CTA or Active Request Status */}
            {user && loggedInData?.summary.eligibility.canClaim && (
              <div className="rounded-xl border border-emerald-400/35 bg-emerald-950/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 text-xs">
                  <div className="font-bold text-emerald-200 flex items-center gap-1.5">
                    <Award className="w-4 h-4 shrink-0" />
                    <span>{isAr ? 'مؤهل للمطالبة بالمكافأة!' : 'Eligible to Claim Reward!'}</span>
                  </div>
                  <p className="text-slate-300">
                    {isAr
                      ? 'اضغط لإنشاء الرقم المرجعي وإرساله للإدارة للمراجعة والاعتماد.'
                      : 'Generate your unique reference ID for manual admin approval.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={claiming}
                  onClick={() => void handleClaim()}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-bold text-xs whitespace-nowrap inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  {claiming ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Gift className="w-3.5 h-3.5" />}
                  <span>{isAr ? 'المطالبة بالمكافأة' : 'Claim Reward'}</span>
                </button>
              </div>
            )}

            {user && activeRequest && (
              <div className="rounded-xl border border-sky-400/20 bg-slate-950/60 p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">{isAr ? 'الرقم المرجعي:' : 'Reference:'}</span>
                    <code dir="ltr" className="font-mono font-bold text-white">
                      {activeRequest.referenceId}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopy('ref', activeRequest.referenceId)}
                      aria-label={isAr ? 'نسخ الرقم المرجعي' : 'Copy reference ID'}
                      className="p-1 rounded border border-sky-400/25 text-sky-200 hover:bg-sky-500/15 cursor-pointer"
                    >
                      {copiedKey === 'ref' ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>
                  <span className="font-semibold text-sky-300 inline-flex items-center gap-1">
                    {activeRequest.status === 'pending_admin_review' && <Clock className="w-3.5 h-3.5 text-amber-300" />}
                    {activeRequest.status === 'approved' && <ShieldCheck className="w-3.5 h-3.5 text-sky-300" />}
                    {activeRequest.status === 'rejected' && <XCircle className="w-3.5 h-3.5 text-rose-300" />}
                    {(activeRequest.status === 'gift_code_issued' || activeRequest.status === 'redeemed') && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
                    )}
                    <span>{requestStatusLabel(activeRequest.status)}</span>
                  </span>
                </div>

                {activeRequest.status === 'pending_admin_review' && activeConfig && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-slate-300">
                    <span>
                      {isAr
                        ? `أرسل الرقم المرجعي لحسابنا الرسمي ${activeConfig.tiktokHandle} على TikTok للمراجعة.`
                        : `Send your reference ID to ${activeConfig.tiktokHandle} on TikTok for admin review.`}
                    </span>
                    <a
                      href={activeConfig.tiktokProfileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 font-semibold whitespace-nowrap"
                    >
                      <span dir="ltr">{activeConfig.tiktokHandle}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}

                {activeRequest.status === 'gift_code_issued' && activeRequest.giftCardCode && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800">
                    <div className="flex items-center gap-2">
                      <code dir="ltr" className="font-mono font-bold text-emerald-300">
                        {activeRequest.giftCardCode}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopy('code', activeRequest.giftCardCode!)}
                        aria-label={isAr ? 'نسخ كود بطاقة الهدية' : 'Copy gift card code'}
                        className="p-1 rounded border border-emerald-400/25 text-emerald-200 hover:bg-emerald-500/15 cursor-pointer"
                      >
                        {copiedKey === 'code' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={redeeming}
                      onClick={() => void handleRedeem(activeRequest.giftCardCode!)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      {redeeming ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wallet className="w-3 h-3" />}
                      <span>{isAr ? 'استرداد في محفظتي' : 'Redeem to Wallet'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Footer Action Buttons (Always visible after displaying daily status) */}
            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 pt-2">
              {!user ? (
                <button
                  type="button"
                  data-testid="daily-streak-guest-signin-btn"
                  onClick={() =>
                    onOpenAuth(
                      'login',
                      isAr
                        ? 'سجّل الدخول لتسجيل حضورك اليومي وبدء سلسلة مكافآت DABERHA AI.'
                        : 'Sign in to record your daily check-in and start your DABERHA AI reward streak.'
                    )
                  }
                  className="px-4 py-2.5 rounded-xl border border-sky-400/30 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 font-semibold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer"
                >
                  <LogIn className="w-4 h-4 shrink-0" />
                  <span>{isAr ? 'تسجيل الدخول لتتبع السلسلة' : 'Sign In to Track Streak'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onContinue();
                    onNavigate({ page: 'dashboard' });
                  }}
                  className="px-4 py-2.5 rounded-xl border border-sky-400/20 bg-slate-950/60 hover:border-sky-400/40 text-slate-200 hover:text-white font-semibold text-xs sm:text-sm whitespace-nowrap transition-colors cursor-pointer"
                >
                  {isAr ? 'عرض التفاصيل في لوحة التحكم' : 'View Details on Dashboard'}
                </button>
              )}

              <button
                type="button"
                data-testid="daily-streak-continue-btn"
                onClick={onContinue}
                className="px-6 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer sm:ms-auto"
              >
                <span>{isAr ? 'متابعة إلى DABERHA AI' : 'Continue'}</span>
                <ContinueArrow className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
