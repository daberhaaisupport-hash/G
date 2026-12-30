import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Flame,
  Gift,
  History,
  Loader2,
  RefreshCw,
  ShieldAlert,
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
  giftCardIsActive: boolean;
  reviewedAt: string | null;
  giftCodeIssuedAt: string | null;
  redeemedAt: string | null;
  createdAt: string;
}

interface DailyStreakSummaryPayload {
  config: {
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
  };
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
  recentLoginDays: Array<{
    loginDay: string;
    streakCountOnDay: number;
    streakCycleId: number;
  }>;
  history: StreakRequestItem[];
}

interface DailyStreakRewardsCardProps {
  onNavigate: (next: AppRoute) => void;
}

export function DailyStreakRewardsCard({ onNavigate }: DailyStreakRewardsCardProps) {
  const { user, apiFetch } = useAuth();
  const { isRtl, formatDate } = useI18n();
  const isAr = isRtl;

  const [data, setData] = useState<DailyStreakSummaryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [redeemingCode, setRedeemingCode] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const loadSummary = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/daily-streak/me');
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || (isAr ? 'تعذّر تحميل مكافآت الدخول اليومي.' : 'Failed to load daily streak rewards.'));
      }
      setData(json as DailyStreakSummaryPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : (isAr ? 'خطأ غير متوقع.' : 'Unexpected error.'));
    } finally {
      setLoading(false);
    }
  }, [apiFetch, isAr, user]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const statusMeta = useMemo(() => {
    const status = data?.eligibility.displayStatus || 'in_progress';
    switch (status) {
      case 'eligible':
        return {
          label: isAr ? 'مؤهل للمطالبة' : 'Eligible',
          tone: 'text-emerald-300',
          icon: <Award className="w-4 h-4 text-emerald-300 shrink-0" />,
        };
      case 'pending_admin_review':
        return {
          label: isAr ? 'قيد مراجعة الإدارة' : 'Pending Admin Review',
          tone: 'text-amber-300',
          icon: <Clock className="w-4 h-4 text-amber-300 shrink-0" />,
        };
      case 'approved':
        return {
          label: isAr ? 'تمت الموافقة' : 'Approved',
          tone: 'text-sky-300',
          icon: <ShieldCheck className="w-4 h-4 text-sky-300 shrink-0" />,
        };
      case 'rejected':
        return {
          label: isAr ? 'مرفوض' : 'Rejected',
          tone: 'text-rose-300',
          icon: <XCircle className="w-4 h-4 text-rose-300 shrink-0" />,
        };
      case 'gift_code_issued':
        return {
          label: isAr ? 'تم إصدار كود الهدية' : 'Gift Code Issued',
          tone: 'text-emerald-300',
          icon: <Gift className="w-4 h-4 text-emerald-300 shrink-0" />,
        };
      case 'redeemed':
        return {
          label: isAr ? 'تم الاسترداد في المحفظة' : 'Redeemed',
          tone: 'text-emerald-300',
          icon: <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />,
        };
      case 'disabled':
        return {
          label: isAr ? 'متوقف مؤقتاً' : 'Paused by Admin',
          tone: 'text-slate-400',
          icon: <ShieldAlert className="w-4 h-4 text-slate-400 shrink-0" />,
        };
      default:
        return {
          label: isAr ? 'قيد التقدم' : 'In Progress',
          tone: 'text-sky-300',
          icon: <Flame className="w-4 h-4 text-sky-300 shrink-0" />,
        };
    }
  }, [data?.eligibility.displayStatus, isAr]);

  const stepSlots = useMemo(() => {
    const req = data?.config.requiredDays ?? 7;
    if (req > 14) return null;
    const current = data?.streak.currentStreak ?? 0;
    return Array.from({ length: req }, (_, idx) => ({
      dayNum: idx + 1,
      reached: idx + 1 <= current,
    }));
  }, [data?.config.requiredDays, data?.streak.currentStreak]);

  if (!user) return null;

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleClaimReward = async () => {
    if (!data?.eligibility.canClaim || claiming) return;
    setClaiming(true);
    setFeedback(null);
    try {
      const idemKey = `streak-cycle-${data.streak.streakCycleId}`;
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
        setData(json.summary as DailyStreakSummaryPayload);
      } else {
        await loadSummary();
      }
      setFeedback({
        type: 'success',
        text: isAr
          ? `تم تسجيل طلب المكافأة بنجاح برقم مرجعي ${json.referenceId}. أرسل الرقم لحساب DABERHA AI الرسمي على TikTok للمراجعة.`
          : `Reward request submitted with reference ${json.referenceId}. Send this reference to official DABERHA AI TikTok for review.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : (isAr ? 'حدث خطأ أثناء المطالبة.' : 'Failed to claim reward.'),
      });
    } finally {
      setClaiming(false);
    }
  };

  const handleRedeemIssuedCode = async (code: string) => {
    if (!code || redeemingCode) return;
    setRedeemingCode(code);
    setFeedback(null);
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
      await loadSummary();
      setFeedback({
        type: 'success',
        text: isAr
          ? 'تم استرداد بطاقة الهدية وإضافة الرصيد إلى محفظة DABERHA WALLET بنجاح!'
          : 'Gift card redeemed! Balance has been credited to your DABERHA WALLET.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : (isAr ? 'حدث خطأ أثناء الاسترداد.' : 'Redemption error.'),
      });
    } finally {
      setRedeemingCode(null);
    }
  };

  const requestStatusLabel = (status: RequestStatus) => {
    const labels: Record<RequestStatus, [string, string]> = {
      pending_admin_review: ['قيد مراجعة الإدارة', 'Pending Admin Review'],
      approved: ['تمت الموافقة', 'Approved'],
      rejected: ['مرفوض', 'Rejected'],
      gift_code_issued: ['تم إصدار كود الهدية', 'Gift Code Issued'],
      redeemed: ['تم الاسترداد', 'Redeemed'],
    };
    const pair = labels[status];
    return pair ? (isAr ? pair[0] : pair[1]) : status;
  };

  const requestStatusColor = (status: RequestStatus) => {
    switch (status) {
      case 'pending_admin_review':
        return 'text-amber-300';
      case 'approved':
        return 'text-sky-300';
      case 'rejected':
        return 'text-rose-300';
      case 'gift_code_issued':
      case 'redeemed':
        return 'text-emerald-300';
    }
  };

  if (loading && !data) {
    return (
      <section
        className="rounded-2xl border border-sky-400/20 bg-[#0B1730]/85 p-6 animate-pulse space-y-4"
        aria-label={isAr ? 'مكافآت الدخول اليومي المتتالي' : 'DABERHA Daily Streak Rewards'}
      >
        <div className="h-5 w-52 bg-slate-800/80 rounded" />
        <div className="h-24 w-full bg-slate-900/70 rounded-xl" />
      </section>
    );
  }

  if (error && !data) {
    return (
      <section className="rounded-2xl border border-rose-400/25 bg-rose-950/30 p-5 flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-rose-200">{error}</span>
        <button
          type="button"
          onClick={() => void loadSummary()}
          className="px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold text-rose-100 transition-colors cursor-pointer"
        >
          {isAr ? 'إعادة المحاولة' : 'Retry'}
        </button>
      </section>
    );
  }

  if (!data) return null;

  const { config, streak, eligibility, activeRequest, history } = data;
  const rewardFormatted = `${config.rewardAmount} ${config.rewardCurrency}`;

  return (
    <section
      data-testid="daily-streak-rewards-card"
      className="rounded-2xl border border-sky-400/20 bg-gradient-to-br from-[#0D1D3D]/95 via-[#0A1630]/95 to-[#071022]/95 p-5 sm:p-6 space-y-5"
    >
      {/* Card Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-sky-400/10 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="font-semibold text-sky-300">DABERHA DAILY STREAK REWARDS</span>
            <span aria-hidden="true">·</span>
            <span dir="ltr" className="tabular-nums">
              {config.serverTimezone} ({config.todayServerDay})
            </span>
          </div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-white">
            {isAr ? 'مكافآت الدخول اليومي المتتالي' : 'Daily Login Streak Rewards'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            data-testid="daily-streak-status-label"
            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${statusMeta.tone}`}
          >
            {statusMeta.icon}
            <span>{statusMeta.label}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadSummary()}
            disabled={loading}
            aria-label={isAr ? 'تحديث حالة السلسلة اليومية' : 'Refresh daily streak'}
            className="p-2 rounded-xl border border-sky-400/20 bg-slate-950/50 text-slate-300 hover:text-white hover:border-sky-400/40 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs sm:text-sm leading-relaxed ${
            feedback.type === 'success'
              ? 'border-emerald-400/35 bg-emerald-950/45 text-emerald-100'
              : 'border-rose-400/35 bg-rose-950/45 text-rose-100'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Main Metric Row — 3 clean data columns (No nested card sandwiches) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6">
        <div className="space-y-1">
          <div className="text-xs text-slate-400">
            {isAr ? 'سلسلة الدخول الحالية' : 'Current Consecutive Streak'}
          </div>
          <div className="flex items-baseline gap-2">
            <span
              data-testid="daily-streak-current-days"
              className="font-display text-3xl sm:text-4xl font-extrabold text-white tabular-nums"
            >
              {streak.currentStreak}
            </span>
            <span className="text-sm text-slate-400 tabular-nums">
              / {config.requiredDays} {isAr ? 'يوم' : 'days'}
            </span>
          </div>
          <div className="text-xs text-slate-400 tabular-nums">
            {isAr ? 'أطول سلسلة:' : 'Longest:'} <strong className="text-slate-200">{streak.longestStreak}</strong>
            <span className="mx-1.5" aria-hidden="true">·</span>
            {isAr ? 'أيام موثّقة:' : 'Verified days:'} <strong className="text-slate-200">{streak.totalLoginDays}</strong>
          </div>
        </div>

        <div className="space-y-1 sm:border-s sm:border-sky-400/10 sm:ps-6">
          <div className="text-xs text-slate-400">
            {isAr ? 'قيمة بطاقة الهدية' : 'Configured Gift Card Reward'}
          </div>
          <div
            data-testid="daily-streak-reward-value"
            className="font-display text-2xl sm:text-3xl font-extrabold text-sky-300 tabular-nums"
          >
            <span dir="ltr" className="inline-block">{rewardFormatted}</span>
          </div>
          <div className="text-xs text-slate-400 tabular-nums">
            {isAr ? 'صلاحية الكود بعد الإصدار:' : 'Code validity:'}{' '}
            <strong className="text-slate-200">
              {config.giftCodeExpiryDays} {isAr ? 'يوم' : 'days'}
            </strong>
          </div>
        </div>

        <div className="space-y-1 sm:border-s sm:border-sky-400/10 sm:ps-6">
          <div className="text-xs text-slate-400">
            {isAr ? 'الأيام المتبقية للمكافأة' : 'Remaining Days'}
          </div>
          <div
            data-testid="daily-streak-remaining-days"
            className="font-display text-2xl sm:text-3xl font-extrabold text-white tabular-nums"
          >
            {eligibility.remainingDays === 0
              ? isAr
                ? 'مكتمل!'
                : 'Ready!'
              : `${eligibility.remainingDays} ${isAr ? 'يوم' : eligibility.remainingDays === 1 ? 'day' : 'days'}`}
          </div>
          <div className="text-xs text-slate-400">
            {streak.loggedInToday
              ? isAr
                ? 'تم تسجيل دخولك اليوم بنجاح'
                : 'Today’s server check-in recorded'
              : isAr
                ? 'سجّل دخولك يومياً دون انقطاع'
                : 'Log in daily without missing a window'}
          </div>
        </div>
      </div>

      {/* Progress Bar & Step Indicators */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs text-slate-300 tabular-nums">
          <span>{isAr ? 'التقدم نحو المكافأة التالية' : 'Progress Toward Next Reward'}</span>
          <span className="font-semibold text-sky-300">{eligibility.progressPercent}%</span>
        </div>
        <div
          className="h-2.5 w-full rounded-full bg-slate-900/90 overflow-hidden border border-sky-400/15"
          role="progressbar"
          aria-valuenow={eligibility.progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-300"
            style={{ width: `${eligibility.progressPercent}%` }}
          />
        </div>
        {stepSlots && (
          <div className="grid grid-cols-7 gap-1.5 pt-1">
            {stepSlots.map((slot) => (
              <div
                key={slot.dayNum}
                className={`py-1.5 rounded-lg text-center text-[11px] font-semibold tabular-nums border transition-colors ${
                  slot.reached
                    ? 'bg-sky-500/20 border-sky-400/40 text-sky-100'
                    : 'bg-slate-950/50 border-slate-800/80 text-slate-500'
                }`}
              >
                {isAr ? `ي${slot.dayNum}` : `D${slot.dayNum}`}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Action / Status Panel */}
      {!config.isEnabled && !activeRequest ? (
        <div className="rounded-xl border border-slate-700/60 bg-slate-950/60 p-4 text-xs sm:text-sm text-slate-300">
          {isAr
            ? 'نظام مكافآت الدخول اليومي متوقف مؤقتاً من قِبل الإدارة. يتم حفظ أيام دخولك المتتالية تلقائياً.'
            : 'Daily streak rewards are currently paused by the administrator. Your consecutive login progress remains safely recorded.'}
        </div>
      ) : eligibility.canClaim ? (
        <div className="rounded-xl border border-emerald-400/30 bg-emerald-950/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-bold text-emerald-200">
              {isAr
                ? 'تهانينا! لقد أتممت سلسلة الدخول اليومي المطلوبة.'
                : 'Congratulations! You reached the consecutive login threshold.'}
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {isAr
                ? `اضغط للمطالبة بمكافأة ${rewardFormatted}. سيتم إنشاء رقم مرجعي فريد لمراجعته واعتماده يدوياً من الإدارة قبل إصدار بطاقة الهدية.`
                : `Claim your ${rewardFormatted} reward request. A unique reference ID will be created for manual admin review before gift card issuance.`}
            </p>
          </div>
          <button
            type="button"
            data-testid="daily-streak-claim-btn"
            disabled={claiming}
            onClick={() => void handleClaimReward()}
            className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-bold text-sm whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {claiming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Gift className="w-4 h-4" />}
            <span>{isAr ? 'المطالبة بالمكافأة' : 'Claim Reward'}</span>
          </button>
        </div>
      ) : activeRequest ? (
        <div
          data-testid="daily-streak-active-request"
          className="rounded-xl border border-sky-400/20 bg-slate-950/55 p-4 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs text-slate-400">
                {isAr ? 'الرقم المرجعي لطلب المكافأة' : 'Reward Request Reference ID'}
              </div>
              <div className="flex items-center gap-2">
                <code
                  data-testid="daily-streak-reference-id"
                  dir="ltr"
                  className="font-mono text-base sm:text-lg font-bold text-white tracking-wider tabular-nums"
                >
                  {activeRequest.referenceId}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopy('ref', activeRequest.referenceId)}
                  className="p-1.5 rounded-lg border border-sky-400/25 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20 transition-colors cursor-pointer"
                  aria-label={isAr ? 'نسخ الرقم المرجعي' : 'Copy reference ID'}
                >
                  {copiedKey === 'ref' ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="text-xs text-slate-300 space-y-0.5 sm:text-end">
              <div>
                {isAr ? 'الحالة:' : 'Status:'}{' '}
                <strong className={requestStatusColor(activeRequest.status)}>
                  {requestStatusLabel(activeRequest.status)}
                </strong>
              </div>
              <div className="text-slate-400 tabular-nums">
                <span dir="ltr" className="inline-block">
                  {activeRequest.rewardAmount} {activeRequest.rewardCurrency}
                </span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span dir="ltr" className="inline-block">
                  {activeRequest.streakDaysAchieved}/{activeRequest.requiredDaysSnapshot}
                </span>{' '}
                {isAr ? 'أيام' : 'days'}
              </div>
            </div>
          </div>

          {/* Pending or Approved -> Official TikTok verification instructions */}
          {(activeRequest.status === 'pending_admin_review' || activeRequest.status === 'approved') && (
            <div className="rounded-xl border border-sky-400/20 bg-sky-950/25 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 text-xs text-slate-200 leading-relaxed">
                <div className="font-semibold text-white">
                  {activeRequest.status === 'pending_admin_review'
                    ? isAr
                      ? 'الخطوة التالية: تواصل مع حساب DABERHA AI الرسمي على TikTok'
                      : 'Next Step: Contact Official DABERHA AI on TikTok'
                    : isAr
                      ? 'تمت موافقة الإدارة! جارٍ تجهيز بطاقة الهدية الخاصة بك'
                      : 'Admin Approved! Your Gift Card Is Being Prepared'}
                </div>
                <p className="text-slate-300">
                  {activeRequest.status === 'pending_admin_review'
                    ? isAr
                      ? `أرسل الرقم المرجعي (${activeRequest.referenceId}) إلى حسابنا الرسمي ${config.tiktokHandle} على TikTok لإتمام المراجعة اليدوية والموافقة. لا يتم إصدار أي كود أو رصيد قبل اعتماد الإدارة.`
                      : `Send your reference ID (${activeRequest.referenceId}) to our official TikTok account ${config.tiktokHandle} for manual admin verification. No gift code or wallet credit is issued before admin approval.`
                    : isAr
                      ? 'تمت الموافقة على طلبك بنجاح. سيظهر كود بطاقة الهدية هنا فور قيام الإدارة بإصداره.'
                      : 'Your request has been explicitly approved. Your single-use gift code will appear here once issued by an administrator.'}
                </p>
              </div>
              <a
                href={config.tiktokProfileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-100 text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <span dir="ltr">{config.tiktokHandle}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}

          {/* Rejected -> Clear rejection reason */}
          {activeRequest.status === 'rejected' && (
            <div className="rounded-xl border border-rose-400/30 bg-rose-950/30 p-3.5 text-xs text-rose-200 leading-relaxed">
              <strong className="text-rose-100">{isAr ? 'سبب الرفض:' : 'Rejection Reason:'}</strong>{' '}
              {activeRequest.rejectionReason || (isAr ? 'لم يستوفِ شروط المراجعة.' : 'Did not pass manual review.')}
            </div>
          )}

          {/* Gift Code Issued -> Reveal code ONLY to owner + direct redeem into DABERHA Wallet */}
          {activeRequest.status === 'gift_code_issued' && activeRequest.giftCardCode && (
            <div className="rounded-xl border border-emerald-400/35 bg-emerald-950/25 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-emerald-300">
                    {isAr ? 'كود بطاقة الهدية الصادر لك' : 'Your Issued Gift Card Code'}
                  </div>
                  <div className="flex items-center gap-2">
                    <code
                      data-testid="daily-streak-issued-code"
                      dir="ltr"
                      className="font-mono text-base sm:text-lg font-extrabold text-white tracking-wider"
                    >
                      {activeRequest.giftCardCode}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopy('code', activeRequest.giftCardCode!)}
                      className="p-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25 transition-colors cursor-pointer"
                      aria-label={isAr ? 'نسخ كود بطاقة الهدية' : 'Copy gift card code'}
                    >
                      {copiedKey === 'code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  {activeRequest.giftCardExpiresAt && (
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      {isAr ? 'صالح حتى:' : 'Expires:'} {formatDate(activeRequest.giftCardExpiresAt)}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="daily-streak-redeem-btn"
                    disabled={redeemingCode === activeRequest.giftCardCode}
                    onClick={() => void handleRedeemIssuedCode(activeRequest.giftCardCode!)}
                    className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-bold text-xs whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {redeemingCode === activeRequest.giftCardCode ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Wallet className="w-3.5 h-3.5" />
                    )}
                    <span>{isAr ? 'استرداد في محفظتي الآن' : 'Redeem to My Wallet'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Redeemed -> Confirmation + jump to Wallet */}
          {activeRequest.status === 'redeemed' && (
            <div className="rounded-xl border border-emerald-400/25 bg-emerald-950/20 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-200">
              <span>
                {isAr
                  ? `تم استرداد بطاقة الهدية (${activeRequest.giftCardCode || ''}) وإضافة الرصيد إلى محفظة DABERHA WALLET بنجاح.`
                  : `Gift card (${activeRequest.giftCardCode || ''}) has been redeemed into your DABERHA WALLET.`}
              </span>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'wallet' })}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-100 font-semibold whitespace-nowrap cursor-pointer"
              >
                {isAr ? 'فتح محفظتي' : 'Open My Wallet'}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-slate-400">
          <span>
            {isAr
              ? `واصل تسجيل الدخول لمدة ${eligibility.remainingDays} ${eligibility.remainingDays === 1 ? 'يوم إضافي' : 'أيام إضافية'} لفتح زر المطالبة بمكافأة ${rewardFormatted}. تفويت يوم كامل يعيد السلسلة إلى البداية.`
              : `Log in for ${eligibility.remainingDays} more consecutive ${eligibility.remainingDays === 1 ? 'day' : 'days'} to unlock the ${rewardFormatted} gift card claim. Missing a full server day resets the streak.`}
          </span>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'wallet' })}
            className="inline-flex items-center gap-1.5 text-sky-300 hover:text-sky-200 font-semibold whitespace-nowrap cursor-pointer"
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>{isAr ? 'فتح محفظتي الذكية' : 'Open DABERHA Wallet'}</span>
          </button>
        </div>
      )}

      {/* Optional History Disclosure */}
      {history.length > 0 && (
        <div className="border-t border-sky-400/10 pt-3">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            aria-expanded={showHistory}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-sky-300" />
            <span>
              {isAr
                ? `سجل طلبات المكافآت اليومية (${history.length})`
                : `Daily Streak Reward Requests (${history.length})`}
            </span>
          </button>

          {showHistory && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead>
                  <tr className="border-b border-sky-400/15 text-slate-400">
                    <th className="py-2 pe-3 font-medium text-start">{isAr ? 'المرجع' : 'Reference'}</th>
                    <th className="py-2 px-3 font-medium text-start">{isAr ? 'السلسلة' : 'Streak'}</th>
                    <th className="py-2 px-3 font-medium text-start">{isAr ? 'المكافأة' : 'Reward'}</th>
                    <th className="py-2 px-3 font-medium text-start">{isAr ? 'الحالة' : 'Status'}</th>
                    <th className="py-2 ps-3 font-medium text-start">{isAr ? 'الكود' : 'Code'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {history.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-900/40">
                      <td className="py-2.5 pe-3 font-mono text-slate-200 whitespace-nowrap" dir="ltr">
                        {item.referenceId}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-slate-300 whitespace-nowrap">
                        {item.streakDaysAchieved}/{item.requiredDaysSnapshot}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-sky-300 whitespace-nowrap" dir="ltr">
                        {item.rewardAmount} {item.rewardCurrency}
                      </td>
                      <td className={`py-2.5 px-3 font-semibold whitespace-nowrap ${requestStatusColor(item.status)}`}>
                        {requestStatusLabel(item.status)}
                      </td>
                      <td className="py-2.5 ps-3 font-mono text-emerald-300 whitespace-nowrap" dir="ltr">
                        {item.giftCardCode ? item.giftCardCode : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
