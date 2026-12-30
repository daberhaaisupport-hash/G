import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Award,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  Flame,
  Gift,
  Loader2,
  RefreshCw,
  Save,
  Search,
  Settings2,
  ShieldCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';

type StreakRequestStatus =
  | 'pending_admin_review'
  | 'approved'
  | 'rejected'
  | 'gift_code_issued'
  | 'redeemed';

interface OverviewPayload {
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
    updatedByAdminEmail: string | null;
    updatedAt: string;
  };
  stats: {
    totalRequests: number;
    pendingAdminReview: number;
    approvedAwaitingCode: number;
    giftCodeIssued: number;
    redeemed: number;
    rejected: number;
    totalIssuedUsdCents: number;
    totalRedeemedUsdCents: number;
    eligibleUsersCount: number;
  };
  supportedTimezones: string[];
  currencies: Array<{
    code: string;
    nameAr: string;
    nameEn: string;
    symbol: string;
    decimals: number;
    ratePerUsd: number;
  }>;
}

interface EligibleUserItem {
  userId: number;
  email: string;
  displayName: string;
  planTier: string;
  currentStreak: number;
  longestStreak: number;
  totalLoginDays: number;
  streakCycleId: number;
  cycleStartDay: string | null;
  lastLoginDay: string | null;
  requiredDays: number;
  loggedInToday: boolean;
}

interface AdminStreakRequestItem {
  id: number;
  referenceId: string;
  userId: number;
  userEmail: string;
  userDisplayName: string;
  streakCycleId: number;
  streakDaysAchieved: number;
  requiredDaysSnapshot: number;
  cycleStartDay: string;
  qualifiedDay: string;
  rewardAmount: string;
  rewardCurrency: string;
  rewardUsdCents: number;
  giftCodeExpiryDaysSnapshot: number;
  status: StreakRequestStatus;
  reviewedByAdminEmail: string | null;
  reviewedAt: string | null;
  adminNote: string | null;
  rejectionReason: string | null;
  giftCardId: number | null;
  giftCardCode: string | null;
  giftCardExpiresAt: string | null;
  giftCardRedeemed: boolean;
  giftCardIsActive: boolean;
  giftCodeIssuedByAdminEmail: string | null;
  giftCodeIssuedAt: string | null;
  redeemedAt: string | null;
  createdAt: string;
}

interface AuditLogItem {
  id: number;
  eventType: string;
  requestId: number | null;
  targetUserId: number | null;
  actorUserId: number | null;
  actorEmail: string | null;
  actorRole: string;
  ipAddress: string | null;
  summary: string;
  createdAt: string;
}

type SectionId = 'overview' | 'requests' | 'eligible' | 'audit';

export function AdminDailyStreakTab() {
  const { apiFetch } = useAuth();
  const { isRtl, formatDate } = useI18n();
  const isAr = isRtl;

  const [section, setSection] = useState<SectionId>('overview');
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [requests, setRequests] = useState<AdminStreakRequestItem[]>([]);
  const [eligibleUsers, setEligibleUsers] = useState<EligibleUserItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Settings form state
  const [cfgEnabled, setCfgEnabled] = useState(true);
  const [cfgRequiredDays, setCfgRequiredDays] = useState('7');
  const [cfgRewardAmount, setCfgRewardAmount] = useState('5.00');
  const [cfgRewardCurrency, setCfgRewardCurrency] = useState('USD');
  const [cfgExpiryDays, setCfgExpiryDays] = useState('30');
  const [cfgTimezone, setCfgTimezone] = useState('Asia/Baghdad');
  const [cfgTiktokHandle, setCfgTiktokHandle] = useState('@Daberha.AI');
  const [cfgTiktokUrl, setCfgTiktokUrl] = useState('https://www.tiktok.com/@Daberha.AI');
  const [savingConfig, setSavingConfig] = useState(false);

  // Requests filter & action state
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [auditEventFilter, setAuditEventFilter] = useState<string>('all');
  const [busyRequestId, setBusyRequestId] = useState<number | null>(null);
  const [rejectingRequestId, setRejectingRequestId] = useState<number | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [approvalNote, setApprovalNote] = useState('');
  const [approvingRequestId, setApprovingRequestId] = useState<number | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
  }, []);

  const loadOverview = useCallback(async () => {
    const res = await apiFetch('/api/daily-streak/admin/overview');
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Failed to load daily streak overview');
    const payload = json as OverviewPayload;
    setOverview(payload);
    setCfgEnabled(payload.config.isEnabled);
    setCfgRequiredDays(String(payload.config.requiredDays));
    setCfgRewardAmount(payload.config.rewardAmount);
    setCfgRewardCurrency(payload.config.rewardCurrency);
    setCfgExpiryDays(String(payload.config.giftCodeExpiryDays));
    setCfgTimezone(payload.config.serverTimezone);
    setCfgTiktokHandle(payload.config.tiktokHandle);
    setCfgTiktokUrl(payload.config.tiktokProfileUrl);
  }, [apiFetch]);

  const loadRequests = useCallback(async () => {
    const qs = new URLSearchParams();
    if (statusFilter !== 'all') qs.set('status', statusFilter);
    if (searchQuery.trim()) qs.set('search', searchQuery.trim());
    const res = await apiFetch(`/api/daily-streak/admin/requests?${qs.toString()}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Failed to load requests');
    setRequests((json.requests || []) as AdminStreakRequestItem[]);
  }, [apiFetch, searchQuery, statusFilter]);

  const loadEligible = useCallback(async () => {
    const res = await apiFetch('/api/daily-streak/admin/eligible-users');
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Failed to load eligible users');
    setEligibleUsers((json.users || []) as EligibleUserItem[]);
  }, [apiFetch]);

  const loadAuditLogs = useCallback(async () => {
    const qs = new URLSearchParams();
    if (auditEventFilter !== 'all') qs.set('eventType', auditEventFilter);
    const res = await apiFetch(`/api/daily-streak/admin/audit-logs?${qs.toString()}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Failed to load audit logs');
    setAuditLogs((json.logs || []) as AuditLogItem[]);
  }, [apiFetch, auditEventFilter]);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([loadOverview(), loadRequests(), loadEligible(), loadAuditLogs()]);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Error loading data');
    } finally {
      setLoading(false);
    }
  }, [loadAuditLogs, loadEligible, loadOverview, loadRequests, showToast]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await apiFetch('/api/daily-streak/admin/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isEnabled: cfgEnabled,
          requiredDays: Number(cfgRequiredDays),
          rewardAmount: Number(cfgRewardAmount),
          rewardCurrency: cfgRewardCurrency,
          giftCodeExpiryDays: Number(cfgExpiryDays),
          serverTimezone: cfgTimezone,
          tiktokHandle: cfgTiktokHandle.trim(),
          tiktokProfileUrl: cfgTiktokUrl.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Failed to save configuration');
      }
      if (json.overview) {
        setOverview(json.overview as OverviewPayload);
      } else {
        await loadOverview();
      }
      await loadAuditLogs();
      showToast(
        'success',
        isAr ? 'تم حفظ إعدادات مكافآت الدخول اليومي بنجاح.' : 'Daily streak settings saved successfully.'
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleReviewRequest = async (
    requestId: number,
    decision: 'approve' | 'reject',
    noteOrReason?: string
  ) => {
    setBusyRequestId(requestId);
    try {
      const res = await apiFetch(`/api/daily-streak/admin/requests/${requestId}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          decision === 'approve'
            ? { decision: 'approve', note: noteOrReason || null }
            : { decision: 'reject', rejectionReason: noteOrReason || '' }
        ),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Review action failed');
      }
      setRejectingRequestId(null);
      setRejectionReason('');
      setApprovingRequestId(null);
      setApprovalNote('');
      await Promise.all([loadOverview(), loadRequests(), loadAuditLogs()]);
      showToast(
        'success',
        decision === 'approve'
          ? isAr
            ? 'تمت الموافقة على الطلب بنجاح. يمكنك الآن إصدار كود بطاقة الهدية صراحةً.'
            : 'Request approved. You can now explicitly generate the single-use gift card.'
          : isAr
            ? 'تم رفض الطلب وتوثيق السبب في سجل التدقيق.'
            : 'Request rejected and recorded in audit log.'
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Review failed');
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleIssueGiftCard = async (requestId: number) => {
    setBusyRequestId(requestId);
    try {
      const res = await apiFetch(`/api/daily-streak/admin/requests/${requestId}/issue-gift-card`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gift card generation failed');
      }
      await Promise.all([loadOverview(), loadRequests(), loadAuditLogs()]);
      showToast(
        'success',
        isAr
          ? `تم توليد بطاقة الهدية بنجاح: ${json.giftCard?.code || ''} وربطها بمحفظة DABERHA WALLET.`
          : `Gift card generated: ${json.giftCard?.code || ''} and registered in DABERHA Wallet.`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gift card issuance failed');
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const res = await apiFetch('/api/daily-streak/admin/export.csv');
      if (!res.ok) {
        throw new Error(isAr ? 'تعذّر تصدير ملف CSV.' : 'Failed to export CSV.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `daberha-daily-streak-rewards-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      await loadAuditLogs();
      showToast('success', isAr ? 'تم تنزيل سجل المكافآت بصيغة CSV بنجاح.' : 'Reward history CSV exported.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExportingCsv(false);
    }
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const statusLabel = (s: StreakRequestStatus) => {
    const map: Record<StreakRequestStatus, [string, string]> = {
      pending_admin_review: ['قيد مراجعة الإدارة', 'Pending Admin Review'],
      approved: ['تمت الموافقة (بانتظار الكود)', 'Approved (Ready for Code)'],
      rejected: ['مرفوض', 'Rejected'],
      gift_code_issued: ['تم إصدار كود الهدية', 'Gift Code Issued'],
      redeemed: ['تم الاسترداد في المحفظة', 'Redeemed'],
    };
    const pair = map[s];
    return pair ? (isAr ? pair[0] : pair[1]) : s;
  };

  const statusTone = (s: StreakRequestStatus) => {
    switch (s) {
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

  const navItems: Array<{ id: SectionId; label: string; icon: typeof Settings2 }> = [
    {
      id: 'overview',
      label: isAr ? 'الإعدادات والنظرة العامة' : 'Overview & Settings',
      icon: Settings2,
    },
    {
      id: 'requests',
      label: isAr
        ? `طلبات المكافآت (${overview?.stats.totalRequests ?? 0})`
        : `Reward Requests (${overview?.stats.totalRequests ?? 0})`,
      icon: Gift,
    },
    {
      id: 'eligible',
      label: isAr
        ? `المستخدمون المؤهلون (${overview?.stats.eligibleUsersCount ?? 0})`
        : `Eligible Users (${overview?.stats.eligibleUsersCount ?? 0})`,
      icon: Users,
    },
    {
      id: 'audit',
      label: isAr ? 'سجل التدقيق الكامل' : 'Complete Audit Log',
      icon: ClipboardList,
    },
  ];

  return (
    <div className="space-y-5" data-testid="admin-daily-streak-panel">
      {/* Header Banner */}
      <div className="rounded-2xl border border-sky-400/20 bg-[#0B1730]/90 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-300 shrink-0">
              <Flame className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-white">
                DAILY STREAK REWARDS MANAGEMENT
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {isAr
                  ? 'إدارة مكافآت الدخول اليومي المتتالي: الإعدادات، المؤهلون، المراجعة اليدوية، إصدار بطاقات الهدايا بعد الاعتماد فقط، وسجل التدقيق.'
                  : 'Manage consecutive daily login rewards: policy config, eligible users, manual approval, post-approval gift card generation, CSV export, and audit trail.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              disabled={exportingCsv}
              className="px-3.5 py-2 rounded-xl border border-sky-400/25 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
            >
              {exportingCsv ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>{isAr ? 'تصدير CSV' : 'Export CSV'}</span>
            </button>
            <button
              type="button"
              onClick={() => void refreshAll()}
              disabled={loading}
              className="px-3.5 py-2 rounded-xl border border-slate-700/70 bg-slate-900/70 hover:text-white text-slate-300 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isAr ? 'تحديث البيانات' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* Sub-navigation segmented buttons */}
        <div className="flex flex-wrap gap-2 pt-1 border-t border-sky-400/10">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-slate-950/60 border border-sky-400/15 text-slate-300 hover:text-white hover:border-sky-400/35'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Feedback Banner */}
      {toast && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs sm:text-sm flex items-center justify-between gap-3 ${
            toast.type === 'success'
              ? 'border-emerald-400/35 bg-emerald-950/40 text-emerald-100'
              : 'border-rose-400/35 bg-rose-950/40 text-rose-100'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Close"
            className="text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      {overview && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            {
              label: isAr ? 'المستخدمون المؤهلون' : 'Eligible Users',
              value: overview.stats.eligibleUsersCount,
              tone: 'text-sky-300',
            },
            {
              label: isAr ? 'قيد مراجعة الإدارة' : 'Pending Review',
              value: overview.stats.pendingAdminReview,
              tone: 'text-amber-300',
            },
            {
              label: isAr ? 'معتمد (بانتظار الكود)' : 'Approved (No Code)',
              value: overview.stats.approvedAwaitingCode,
              tone: 'text-sky-200',
            },
            {
              label: isAr ? 'أكواد صادرة' : 'Codes Issued',
              value: overview.stats.giftCodeIssued,
              tone: 'text-emerald-300',
            },
            {
              label: isAr ? 'تم استردادها' : 'Redeemed',
              value: overview.stats.redeemed,
              tone: 'text-emerald-400',
            },
            {
              label: isAr ? 'إجمالي الصادر (USD)' : 'Total Issued (USD)',
              value: `$${(overview.stats.totalIssuedUsdCents / 100).toFixed(2)}`,
              tone: 'text-white',
            },
          ].map((kpi, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-sky-400/15 bg-[#0B1730]/80 p-4 space-y-1"
            >
              <div className="text-[11px] text-slate-400">{kpi.label}</div>
              <div className={`font-display text-2xl font-extrabold tabular-nums ${kpi.tone}`} dir="ltr">
                {kpi.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SECTION 1: OVERVIEW & SETTINGS */}
      {section === 'overview' && overview && (
        <form
          onSubmit={handleSaveConfig}
          data-testid="admin-daily-streak-config-form"
          className="rounded-2xl border border-sky-400/20 bg-[#0B1730]/85 p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-sky-400/10 pb-4">
            <div>
              <h3 className="text-base font-bold text-white">
                {isAr ? 'إعدادات نظام مكافآت الدخول اليومي' : 'Daily Streak Policy & Reward Configuration'}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {isAr
                  ? `التوقيت المعتمد للخادم: ${overview.config.serverTimezone} · تاريخ اليوم على الخادم: ${overview.config.todayServerDay}`
                  : `Authoritative Server Timezone: ${overview.config.serverTimezone} · Server Day: ${overview.config.todayServerDay}`}
              </p>
            </div>

            <button
              type="button"
              data-testid="admin-daily-streak-toggle-enabled"
              onClick={() => setCfgEnabled((v) => !v)}
              className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap cursor-pointer ${
                cfgEnabled
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                  : 'bg-rose-500/15 border-rose-400/35 text-rose-200'
              }`}
            >
              {cfgEnabled
                ? isAr
                  ? 'النظام مفعّل (اضغط للتعطيل)'
                  : 'System Enabled (Click to Disable)'
                : isAr
                  ? 'النظام معطّل (اضغط للتفعيل)'
                  : 'System Disabled (Click to Enable)'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-300">
                {isAr ? 'أيام الدخول المتتالي المطلوبة' : 'Required Consecutive Login Days'}
              </span>
              <input
                type="number"
                min={1}
                max={365}
                required
                value={cfgRequiredDays}
                onChange={(e) => setCfgRequiredDays(e.target.value)}
                className="w-full rounded-xl border border-sky-400/20 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white tabular-nums focus:border-sky-400 focus:outline-none"
              />
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-300">
                {isAr ? 'قيمة بطاقة الهدية' : 'Reward Amount'}
              </span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={cfgRewardAmount}
                onChange={(e) => setCfgRewardAmount(e.target.value)}
                className="w-full rounded-xl border border-sky-400/20 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white tabular-nums focus:border-sky-400 focus:outline-none"
              />
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-300">
                {isAr ? 'عملة المكافأة (من عملات المحفظة)' : 'Reward Currency'}
              </span>
              <select
                value={cfgRewardCurrency}
                onChange={(e) => setCfgRewardCurrency(e.target.value)}
                className="w-full rounded-xl border border-sky-400/20 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white focus:border-sky-400 focus:outline-none"
              >
                {overview.currencies.map((c) => (
                  <option key={c.code} value={c.code} className="bg-slate-900">
                    {c.code} — {isAr ? c.nameAr : c.nameEn} ({c.symbol})
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-300">
                {isAr ? 'صلاحية كود بطاقة الهدية (بالأيام)' : 'Gift Code Expiration (Days)'}
              </span>
              <input
                type="number"
                min={1}
                max={3650}
                required
                value={cfgExpiryDays}
                onChange={(e) => setCfgExpiryDays(e.target.value)}
                className="w-full rounded-xl border border-sky-400/20 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white tabular-nums focus:border-sky-400 focus:outline-none"
              />
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-300">
                {isAr ? 'المنطقة الزمنية المعتمدة للخادم' : 'Authoritative Server Timezone'}
              </span>
              <select
                value={cfgTimezone}
                onChange={(e) => setCfgTimezone(e.target.value)}
                className="w-full rounded-xl border border-sky-400/20 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white focus:border-sky-400 focus:outline-none"
              >
                {overview.supportedTimezones.map((tz) => (
                  <option key={tz} value={tz} className="bg-slate-900">
                    {tz}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-300">
                {isAr ? 'حساب TikTok الرسمي للتواصل' : 'Official TikTok Handle'}
              </span>
              <input
                type="text"
                dir="ltr"
                value={cfgTiktokHandle}
                onChange={(e) => setCfgTiktokHandle(e.target.value)}
                className="w-full rounded-xl border border-sky-400/20 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white focus:border-sky-400 focus:outline-none"
              />
            </label>
          </div>

          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-300">
              {isAr ? 'رابط حساب TikTok الرسمي' : 'Official TikTok Profile URL'}
            </span>
            <input
              type="url"
              dir="ltr"
              value={cfgTiktokUrl}
              onChange={(e) => setCfgTiktokUrl(e.target.value)}
              className="w-full rounded-xl border border-sky-400/20 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white focus:border-sky-400 focus:outline-none"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-sky-400/10">
            <p className="text-xs text-slate-400">
              {isAr
                ? 'لا يتم إصدار أي بطاقة هدية تلقائياً؛ يجب اعتماد الطلب صراحةً ثم الضغط على إنشاء بطاقة الهدية.'
                : 'Gift cards are NEVER auto-generated. Admin approval followed by explicit gift card generation is enforced server-side.'}
            </p>
            <button
              type="submit"
              disabled={savingConfig}
              className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
            >
              {savingConfig ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{isAr ? 'حفظ الإعدادات' : 'Save Settings'}</span>
            </button>
          </div>
        </form>
      )}

      {/* SECTION 2: REWARD REQUESTS & MANUAL APPROVAL / ISSUANCE */}
      {section === 'requests' && (
        <div className="rounded-2xl border border-sky-400/20 bg-[#0B1730]/85 p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: isAr ? 'الكل' : 'All' },
                { id: 'pending_admin_review', label: isAr ? 'قيد المراجعة' : 'Pending Review' },
                { id: 'approved', label: isAr ? 'معتمد (بانتظار الكود)' : 'Approved' },
                { id: 'gift_code_issued', label: isAr ? 'كود صادر' : 'Code Issued' },
                { id: 'redeemed', label: isAr ? 'مسترد' : 'Redeemed' },
                { id: 'rejected', label: isAr ? 'مرفوض' : 'Rejected' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    statusFilter === f.id
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-slate-950/60 border border-sky-400/15 text-slate-300 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isAr ? 'بحث بالمرجع أو البريد أو الكود...' : 'Search ref, email, code...'}
                  className="w-full rounded-xl border border-sky-400/20 bg-slate-950/70 ps-9 pe-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => void loadRequests()}
                className="px-3 py-2 rounded-xl border border-sky-400/20 bg-slate-950/60 text-xs text-slate-200 hover:text-white cursor-pointer"
              >
                {isAr ? 'بحث' : 'Filter'}
              </button>
            </div>
          </div>

          {requests.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400">
              {isAr ? 'لا توجد طلبات مكافآت مطابقة للفلتر الحالي.' : 'No reward requests match the current filter.'}
            </div>
          ) : (
            <div className="space-y-3">
              {requests.map((req) => {
                const isBusy = busyRequestId === req.id;
                return (
                  <div
                    key={req.id}
                    data-testid={`admin-streak-request-${req.id}`}
                    className="rounded-xl border border-sky-400/15 bg-slate-950/55 p-4 space-y-3"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <code dir="ltr" className="font-mono font-bold text-white text-sm">
                            {req.referenceId}
                          </code>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className={`font-semibold ${statusTone(req.status)}`}>
                            {statusLabel(req.status)}
                          </span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="text-sky-300 font-bold tabular-nums" dir="ltr">
                            {req.rewardAmount} {req.rewardCurrency} (${(req.rewardUsdCents / 100).toFixed(2)})
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                          <span className="text-slate-200 font-medium">{req.userDisplayName}</span>
                          <span aria-hidden="true">·</span>
                          <span dir="ltr">{req.userEmail}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {isAr ? 'السلسلة:' : 'Streak:'} {req.streakDaysAchieved}/{req.requiredDaysSnapshot} (Cycle #{req.streakCycleId})
                          </span>
                          <span aria-hidden="true">·</span>
                          <span dir="ltr" className="tabular-nums">
                            {req.cycleStartDay} → {req.qualifiedDay}
                          </span>
                        </div>
                      </div>

                      {/* Action Controls */}
                      <div className="flex flex-wrap items-center gap-2">
                        {req.status === 'pending_admin_review' && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setApprovingRequestId(approvingRequestId === req.id ? null : req.id);
                                setRejectingRequestId(null);
                              }}
                              className="px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>{isAr ? 'موافقة على الطلب' : 'Approve Request'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectingRequestId(rejectingRequestId === req.id ? null : req.id);
                                setApprovingRequestId(null);
                              }}
                              className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-200 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>{isAr ? 'رفض' : 'Reject'}</span>
                            </button>
                          </>
                        )}

                        {req.status === 'approved' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleIssueGiftCard(req.id)}
                            className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Gift className="w-3.5 h-3.5" />}
                            <span>{isAr ? 'إنشاء بطاقة الهدية الآن' : 'Generate Gift Card'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Inline Approve confirmation with optional admin note */}
                    {approvingRequestId === req.id && (
                      <div className="rounded-xl border border-emerald-400/30 bg-emerald-950/20 p-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <input
                          type="text"
                          value={approvalNote}
                          onChange={(e) => setApprovalNote(e.target.value)}
                          placeholder={isAr ? 'ملاحظة تحقق اختيارية (مثل: تم التحقق من رسالة TikTok)...' : 'Optional verification note (e.g. TikTok DM verified)...'}
                          className="flex-1 rounded-lg border border-emerald-400/25 bg-slate-950/80 px-3 py-2 text-xs text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReviewRequest(req.id, 'approve', approvalNote)}
                          className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs whitespace-nowrap cursor-pointer"
                        >
                          {isBusy ? '...' : isAr ? 'تأكيد الموافقة' : 'Confirm Approval'}
                        </button>
                      </div>
                    )}

                    {/* Inline Reject reason input */}
                    {rejectingRequestId === req.id && (
                      <div className="rounded-xl border border-rose-400/30 bg-rose-950/20 p-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <input
                          type="text"
                          value={rejectionReason}
                          onChange={(e) => setRejectionReason(e.target.value)}
                          placeholder={isAr ? 'اذكر سبب الرفض (إلزامي)...' : 'Enter rejection reason (required)...'}
                          className="flex-1 rounded-lg border border-rose-400/25 bg-slate-950/80 px-3 py-2 text-xs text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={isBusy || !rejectionReason.trim()}
                          onClick={() => void handleReviewRequest(req.id, 'reject', rejectionReason)}
                          className="px-4 py-2 rounded-lg bg-rose-500 hover:bg-rose-400 disabled:opacity-50 text-white font-bold text-xs whitespace-nowrap cursor-pointer"
                        >
                          {isBusy ? '...' : isAr ? 'تأكيد الرفض' : 'Confirm Reject'}
                        </button>
                      </div>
                    )}

                    {/* Issued Gift Card & Redemption Status Row */}
                    {req.giftCardCode && (
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-slate-400">{isAr ? 'كود بطاقة الهدية:' : 'Gift Code:'}</span>
                          <code dir="ltr" className="font-mono font-bold text-emerald-300">
                            {req.giftCardCode}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopy(`card-${req.id}`, req.giftCardCode!)}
                            className="p-1 rounded border border-emerald-400/25 text-emerald-200 hover:bg-emerald-500/15 cursor-pointer"
                            aria-label={isAr ? 'نسخ كود البطاقة' : 'Copy gift code'}
                          >
                            {copiedKey === `card-${req.id}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          </button>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className={req.giftCardRedeemed ? 'text-emerald-300 font-semibold' : 'text-amber-300'}>
                            {req.giftCardRedeemed
                              ? isAr
                                ? 'تم استرداده في المحفظة'
                                : 'Redeemed in Wallet'
                              : isAr
                                ? 'لم يُسترد بعد'
                                : 'Unredeemed'}
                          </span>
                          {req.giftCardExpiresAt && (
                            <>
                              <span aria-hidden="true" className="text-slate-600">·</span>
                              <span className="text-slate-400 tabular-nums">
                                {isAr ? 'ينتهي:' : 'Expires:'} {formatDate(req.giftCardExpiresAt)}
                              </span>
                            </>
                          )}
                        </div>
                        {req.giftCodeIssuedByAdminEmail && (
                          <span className="text-slate-500" dir="ltr">
                            Issued by {req.giftCodeIssuedByAdminEmail}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Review / Rejection Metadata */}
                    {(req.reviewedByAdminEmail || req.rejectionReason) && (
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 pt-1">
                        {req.reviewedByAdminEmail && (
                          <span>
                            {isAr ? 'المراجع:' : 'Reviewed by:'} <span dir="ltr">{req.reviewedByAdminEmail}</span>
                          </span>
                        )}
                        {req.adminNote && (
                          <span>
                            {isAr ? 'ملاحظة:' : 'Note:'} {req.adminNote}
                          </span>
                        )}
                        {req.rejectionReason && (
                          <span className="text-rose-300">
                            {isAr ? 'سبب الرفض:' : 'Rejection:'} {req.rejectionReason}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: ELIGIBLE USERS */}
      {section === 'eligible' && (
        <div className="rounded-2xl border border-sky-400/20 bg-[#0B1730]/85 p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-white">
                {isAr ? 'المستخدمون المؤهلون حالياً للمطالبة' : 'Currently Eligible Users'}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {isAr
                  ? 'المستخدمون الذين وصلوا لعدد الأيام المتتالية المطلوب ولم يقدموا مطالبة لهذه السلسلة بعد.'
                  : 'Users who reached the required consecutive login threshold and have not yet claimed their active streak cycle.'}
              </p>
            </div>
          </div>

          {eligibleUsers.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              {isAr ? 'لا يوجد مستخدمون مؤهلون غير مطالبين حالياً.' : 'No unclaimed eligible users at this moment.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead>
                  <tr className="border-b border-sky-400/15 text-slate-400">
                    <th className="py-2.5 pe-3 font-medium text-start">{isAr ? 'المستخدم' : 'User'}</th>
                    <th className="py-2.5 px-3 font-medium text-start">{isAr ? 'السلسلة الحالية' : 'Current Streak'}</th>
                    <th className="py-2.5 px-3 font-medium text-start">{isAr ? 'أطول سلسلة' : 'Longest'}</th>
                    <th className="py-2.5 px-3 font-medium text-start">{isAr ? 'الدورة' : 'Cycle'}</th>
                    <th className="py-2.5 px-3 font-medium text-start">{isAr ? 'آخر دخول' : 'Last Login Day'}</th>
                    <th className="py-2.5 ps-3 font-medium text-start">{isAr ? 'الحالة' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {eligibleUsers.map((u) => (
                    <tr key={u.userId} className="hover:bg-slate-900/40">
                      <td className="py-3 pe-3">
                        <div className="font-semibold text-white">{u.displayName}</div>
                        <div className="text-slate-400" dir="ltr">{u.email}</div>
                      </td>
                      <td className="py-3 px-3 tabular-nums font-bold text-emerald-300">
                        {u.currentStreak} / {u.requiredDays}
                      </td>
                      <td className="py-3 px-3 tabular-nums text-slate-300">{u.longestStreak}</td>
                      <td className="py-3 px-3 tabular-nums text-slate-300">#{u.streakCycleId}</td>
                      <td className="py-3 px-3 font-mono text-slate-300 whitespace-nowrap" dir="ltr">
                        {u.lastLoginDay || '—'}
                      </td>
                      <td className="py-3 ps-3 text-emerald-300 font-semibold whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Award className="w-3.5 h-3.5" />
                          {isAr ? 'مؤهل للمطالبة' : 'Eligible'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SECTION 4: COMPLETE AUDIT LOG */}
      {section === 'audit' && (
        <div className="rounded-2xl border border-sky-400/20 bg-[#0B1730]/85 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-white">
                {isAr ? 'سجل التدقيق الكامل لمكافآت الدخول اليومي' : 'Complete Daily Streak Audit Log'}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {isAr
                  ? 'توثيق غير قابل للتعديل لكل تغيير إعدادات، مطالبة، موافقة، رفض، إصدار كود، استرداد، وتصدير.'
                  : 'Immutable server-side record of every config change, user claim, admin approval/rejection, gift card issuance, redemption, and CSV export.'}
              </p>
            </div>

            <select
              value={auditEventFilter}
              onChange={(e) => setAuditEventFilter(e.target.value)}
              aria-label={isAr ? 'تصفية نوع الحدث' : 'Filter audit event type'}
              className="rounded-xl border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
            >
              <option value="all" className="bg-slate-900">{isAr ? 'جميع الأحداث' : 'All Events'}</option>
              <option value="CONFIG_UPDATED" className="bg-slate-900">CONFIG_UPDATED</option>
              <option value="STREAK_CLAIMED" className="bg-slate-900">STREAK_CLAIMED</option>
              <option value="REQUEST_APPROVED" className="bg-slate-900">REQUEST_APPROVED</option>
              <option value="REQUEST_REJECTED" className="bg-slate-900">REQUEST_REJECTED</option>
              <option value="GIFT_CARD_ISSUED" className="bg-slate-900">GIFT_CARD_ISSUED</option>
              <option value="GIFT_CARD_REDEEMED" className="bg-slate-900">GIFT_CARD_REDEEMED</option>
              <option value="HISTORY_EXPORTED" className="bg-slate-900">HISTORY_EXPORTED</option>
            </select>
          </div>

          {auditLogs.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              {isAr ? 'لا توجد أحداث مسجلة بعد.' : 'No audit events recorded yet.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead>
                  <tr className="border-b border-sky-400/15 text-slate-400">
                    <th className="py-2.5 pe-3 font-medium text-start">{isAr ? 'الوقت' : 'Timestamp'}</th>
                    <th className="py-2.5 px-3 font-medium text-start">{isAr ? 'الحدث' : 'Event'}</th>
                    <th className="py-2.5 px-3 font-medium text-start">{isAr ? 'المنفّذ' : 'Actor'}</th>
                    <th className="py-2.5 ps-3 font-medium text-start">{isAr ? 'التفاصيل' : 'Summary'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-900/40">
                      <td className="py-2.5 pe-3 text-slate-400 whitespace-nowrap tabular-nums">
                        {formatDate(log.createdAt)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-sky-300 whitespace-nowrap" dir="ltr">
                        {log.eventType}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap" dir="ltr">
                        {log.actorEmail || log.actorRole}
                      </td>
                      <td className="py-2.5 ps-3 text-slate-200 leading-relaxed min-w-[260px]">
                        {log.summary}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
