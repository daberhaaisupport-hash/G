import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
  History,
  Loader2,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  ALL_REAL_ENGINE_IDS,
  DURATION_PRESETS,
  OFFICIAL_TIKTOK_HANDLE,
  ORDER_STATUS_META,
  type AmanatTransferConfig,
  type PlanEntitlementsConfig,
  type RealPlatformEngineId,
  type SubscriptionOrderStatus,
} from '../utils/manualSubscriptionLogic';
import { parseJsonResponse } from '../utils/safeJson';

interface SubscriberRow {
  userId: number;
  email: string;
  displayName: string;
  role: string;
  isActive: boolean;
  effectiveTier: string;
  subscriptionStatus: string;
  subscription: {
    id: number;
    planTier: string;
    status: string;
    startsAt: string;
    expiresAt: string;
    source: string;
    adminNote: string | null;
    pausedAt: string | null;
    orderId: number | null;
    remainingDays: number;
  } | null;
  createdAt: string;
}

interface AdminOrderRow {
  id: number;
  orderCode: string;
  userId: number;
  userEmail: string | null;
  userName: string | null;
  userPlanTier: string | null;
  planTier: string;
  planNameSnapshot: string;
  durationDays: number;
  durationLabel: string;
  amountUsd: number;
  currency: string;
  status: SubscriptionOrderStatus;
  paymentMethod: string;
  tiktokHandle: string;
  transferReference: string | null;
  userTransferNote: string | null;
  paymentProofSubmittedAt: string | null;
  reviewedByAdminId: number | null;
  reviewedByAdminEmail: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  approvedDurationDays: number | null;
  activatedSubscriptionId: number | null;
  createdAt: string;
}

interface AdminEditablePlan {
  id: number;
  tierKey: string;
  nameAr: string;
  audienceAr: string;
  priceMonthlyUsd: number;
  priceIqd: number;
  durationDays: number;
  currency: 'USD' | 'IQD';
  dailyRequestLimit: number;
  imageLimitDaily: number;
  videoLimitDaily: number;
  maxProjects: number;
  features: string[];
  entitlements: PlanEntitlementsConfig;
  isActive: boolean;
}

interface UserAuditLogRow {
  id: number;
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  severity: string;
  details: string | null;
  createdAt: string;
}

const ENGINE_LABELS: Record<RealPlatformEngineId, string> = {
  auto: 'DABERHA Auto',
  'daberha-ultra': 'DABERHA ULTRA',
  gemini: 'Gemini Engine',
  groq: 'Groq Engine',
  openrouter: 'OpenRouter',
  gpt: 'GPT Bucket',
  claude: 'Claude Bucket',
};

function formatDateAr(val: string | null | undefined): string {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('ar-IQ', { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatDateTimeAr(val: string | null | undefined): string {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ar-IQ', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusPillClass(status: string): string {
  switch (status) {
    case 'active':
    case 'approved':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30';
    case 'suspended':
    case 'awaiting_payment':
      return 'bg-amber-500/15 text-amber-300 border-amber-400/30';
    case 'payment_verification':
      return 'bg-sky-500/15 text-sky-300 border-sky-400/30';
    case 'rejected':
    case 'cancelled':
      return 'bg-rose-500/15 text-rose-300 border-rose-400/30';
    default:
      return 'bg-white/10 text-slate-300 border-white/15';
  }
}

function subStatusLabel(status: string): string {
  switch (status) {
    case 'active':
      return 'نشط';
    case 'suspended':
      return 'موقوف مؤقتاً';
    case 'expired':
      return 'منتهي';
    case 'cancelled':
      return 'ملغي';
    default:
      return 'مجاني';
  }
}

export function AdminSubscriptionManagementSection() {
  const { apiFetch, refreshPublicConfig } = useAuth();
  const [subTab, setSubTab] = useState<'subscribers' | 'orders' | 'plans' | 'transfer'>('subscribers');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 1. Subscribers & Manual Grant state
  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [subscribers, setSubscribers] = useState<SubscriberRow[]>([]);

  // Grant Modal/Drawer state
  const [grantTarget, setGrantTarget] = useState<SubscriberRow | null>(null);
  const [grantTier, setGrantTier] = useState<'basic' | 'pro' | 'ultra'>('pro');
  const [grantPreset, setGrantPreset] = useState<'1m' | '3m' | '6m' | '1y' | 'custom'>('1m');
  const [grantCustomDays, setGrantCustomDays] = useState<number>(30);
  const [grantStartsAt, setGrantStartsAt] = useState('');
  const [grantExpiresAt, setGrantExpiresAt] = useState('');
  const [grantNote, setGrantNote] = useState('');

  // Adjust Days Inline State
  const [adjustTarget, setAdjustTarget] = useState<{
    user: SubscriberRow;
    mode: 'extend' | 'shorten';
  } | null>(null);
  const [adjustDays, setAdjustDays] = useState<number>(30);
  const [adjustNote, setAdjustNote] = useState('');

  // Per-User Audit Logs Drawer
  const [logsTarget, setLogsTarget] = useState<SubscriberRow | null>(null);
  const [userLogs, setUserLogs] = useState<UserAuditLogRow[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // 2. Payment Orders Tracking Board state
  const [orders, setOrders] = useState<AdminOrderRow[]>([]);
  const [orderCounts, setOrderCounts] = useState<Record<string, number>>({});
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<AdminOrderRow | null>(null);
  const [approveCustomDays, setApproveCustomDays] = useState<string>('');
  const [approveNote, setApproveNote] = useState('');
  const [rejectReason, setRejectReason] = useState('');

  // 3. Plans & Entitlements Editor state
  const [editablePlans, setEditablePlans] = useState<AdminEditablePlan[]>([]);
  const [featuresTextMap, setFeaturesTextMap] = useState<Record<string, string>>({});

  // 4. Amanat Transfer Config state
  const [transferConfig, setTransferConfig] = useState<AmanatTransferConfig>({
    enabled: false,
    transferCode: '',
    recipientName: '',
    instructions: '',
    tiktokHandle: OFFICIAL_TIKTOK_HANDLE,
  });
  const [transferComplete, setTransferComplete] = useState(false);

  const loadSubscribers = useCallback(async () => {
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    if (tierFilter !== 'all') params.set('tier', tierFilter);
    if (statusFilter !== 'all') params.set('status', statusFilter);
    const res = await apiFetch(`/api/admin/subscriptions/subscribers?${params.toString()}`);
    const parsed = await parseJsonResponse<{ subscribers?: SubscriberRow[] }>(res);
    if (parsed.ok && parsed.data?.subscribers) {
      setSubscribers(parsed.data.subscribers);
    }
  }, [apiFetch, searchQuery, statusFilter, tierFilter]);

  const loadOrders = useCallback(async () => {
    const params = new URLSearchParams();
    if (orderStatusFilter !== 'all') params.set('status', orderStatusFilter);
    if (orderSearch.trim()) params.set('q', orderSearch.trim());
    const res = await apiFetch(`/api/admin/subscriptions/orders?${params.toString()}`);
    const parsed = await parseJsonResponse<{
      orders?: AdminOrderRow[];
      counts?: Record<string, number>;
    }>(res);
    if (parsed.ok && parsed.data) {
      setOrders(parsed.data.orders || []);
      setOrderCounts(parsed.data.counts || {});
    }
  }, [apiFetch, orderSearch, orderStatusFilter]);

  const loadPlans = useCallback(async () => {
    const res = await apiFetch('/api/admin/plans');
    const parsed = await parseJsonResponse<{ plans?: AdminEditablePlan[] }>(res);
    if (parsed.ok && parsed.data?.plans) {
      setEditablePlans(parsed.data.plans);
      const nextText: Record<string, string> = {};
      for (const p of parsed.data.plans) {
        nextText[p.tierKey] = (p.features || []).join('\n');
      }
      setFeaturesTextMap(nextText);
    }
  }, [apiFetch]);

  const loadTransferConfig = useCallback(async () => {
    const res = await apiFetch('/api/admin/subscriptions/transfer-config');
    const parsed = await parseJsonResponse<{
      config?: AmanatTransferConfig;
      isCompleteAndEnabled?: boolean;
    }>(res);
    if (parsed.ok && parsed.data?.config) {
      setTransferConfig(parsed.data.config);
      setTransferComplete(Boolean(parsed.data.isCompleteAndEnabled));
    }
  }, [apiFetch]);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await Promise.all([loadSubscribers(), loadOrders(), loadPlans(), loadTransferConfig()]);
    } catch {
      setError('تعذّر تحميل بيانات نظام الاشتراكات.');
    } finally {
      setLoading(false);
    }
  }, [loadOrders, loadPlans, loadSubscribers, loadTransferConfig]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const openUserLogs = async (row: SubscriberRow) => {
    setLogsTarget(row);
    setLoadingLogs(true);
    setUserLogs([]);
    try {
      const res = await apiFetch(`/api/admin/subscriptions/users/${row.userId}/logs`);
      const parsed = await parseJsonResponse<{ logs?: UserAuditLogRow[] }>(res);
      if (parsed.ok && parsed.data?.logs) {
        setUserLogs(parsed.data.logs);
      }
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleGrantSubscription = async () => {
    if (!grantTarget) return;
    setBusy('grant');
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/admin/subscriptions/grant', {
        method: 'POST',
        body: JSON.stringify({
          userId: grantTarget.userId,
          planTier: grantTier,
          durationPreset: grantPreset,
          customDays: grantPreset === 'custom' ? Number(grantCustomDays) || 30 : undefined,
          startsAt: grantStartsAt ? new Date(grantStartsAt).toISOString() : undefined,
          expiresAt: grantExpiresAt ? new Date(grantExpiresAt).toISOString() : undefined,
          adminNote: grantNote.trim() || undefined,
        }),
      });
      const parsed = await parseJsonResponse<{ message?: string; error?: string }>(
        res,
        'تعذّر منح الاشتراك.'
      );
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر منح الاشتراك.');
        return;
      }
      setNotice(parsed.data?.message || 'تم منح الاشتراك وتحديث الصلاحيات فوراً.');
      setGrantTarget(null);
      setGrantNote('');
      setGrantStartsAt('');
      setGrantExpiresAt('');
      await loadSubscribers();
    } finally {
      setBusy(null);
    }
  };

  const handleLifecycleAction = async (
    userId: number,
    action: 'extend' | 'shorten' | 'suspend' | 'reactivate' | 'cancel',
    days?: number,
    note?: string
  ) => {
    setBusy(`${action}:${userId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/admin/subscriptions/users/${userId}/action`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          days,
          adminNote: note?.trim() || undefined,
        }),
      });
      const parsed = await parseJsonResponse<{ message?: string; error?: string }>(
        res,
        'تعذّر تنفيذ الإجراء على الاشتراك.'
      );
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر تنفيذ الإجراء.');
        return;
      }
      setNotice(parsed.data?.message || 'تم تحديث الاشتراك بنجاح.');
      setAdjustTarget(null);
      setAdjustNote('');
      await loadSubscribers();
    } finally {
      setBusy(null);
    }
  };

  const handleApproveOrder = async (order: AdminOrderRow) => {
    setBusy(`approve:${order.id}`);
    setError(null);
    setNotice(null);
    try {
      const customDaysNum = approveCustomDays.trim() ? Number(approveCustomDays.trim()) : undefined;
      const res = await apiFetch(`/api/admin/subscriptions/orders/${order.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          customDurationDays:
            customDaysNum && Number.isInteger(customDaysNum) && customDaysNum > 0
              ? customDaysNum
              : undefined,
          adminNote: approveNote.trim() || undefined,
        }),
      });
      const parsed = await parseJsonResponse<{ message?: string; error?: string }>(
        res,
        'تعذّر الموافقة على الطلب.'
      );
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر الموافقة على الطلب.');
        return;
      }
      setNotice(parsed.data?.message || 'تمت الموافقة على الطلب وتفعيل الاشتراك فوراً.');
      setSelectedOrder(null);
      setApproveCustomDays('');
      setApproveNote('');
      await Promise.all([loadOrders(), loadSubscribers()]);
    } finally {
      setBusy(null);
    }
  };

  const handleRejectOrder = async (order: AdminOrderRow) => {
    if (rejectReason.trim().length < 3) {
      setError('يرجى كتابة سبب واضح للرفض (3 أحرف على الأقل).');
      return;
    }
    setBusy(`reject:${order.id}`);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/admin/subscriptions/orders/${order.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ rejectionReason: rejectReason.trim() }),
      });
      const parsed = await parseJsonResponse<{ message?: string; error?: string }>(
        res,
        'تعذّر رفض الطلب.'
      );
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر رفض الطلب.');
        return;
      }
      setNotice(parsed.data?.message || 'تم رفض الطلب وتسجيل السبب.');
      setSelectedOrder(null);
      setRejectReason('');
      await loadOrders();
    } finally {
      setBusy(null);
    }
  };

  const handleOrderStatusChange = async (
    orderId: number,
    nextStatus: 'pending' | 'awaiting_payment' | 'payment_verification' | 'cancelled'
  ) => {
    setBusy(`status:${orderId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/admin/subscriptions/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      const parsed = await parseJsonResponse<{ message?: string; error?: string }>(
        res,
        'تعذّر تحديث حالة الطلب.'
      );
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر تحديث حالة الطلب.');
        return;
      }
      setNotice(parsed.data?.message || 'تم تحديث حالة الطلب.');
      await loadOrders();
    } finally {
      setBusy(null);
    }
  };

  const handleSavePlan = async (plan: AdminEditablePlan) => {
    setBusy(`plan:${plan.tierKey}`);
    setError(null);
    setNotice(null);
    try {
      const featuresList = (featuresTextMap[plan.tierKey] || '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

      const res = await apiFetch(`/api/admin/plans/${encodeURIComponent(plan.tierKey)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          nameAr: plan.nameAr,
          audienceAr: plan.audienceAr,
          priceMonthlyUsd: Number(plan.priceMonthlyUsd),
          durationDays: Number(plan.durationDays),
          currency: 'USD',
          dailyRequestLimit: Number(plan.dailyRequestLimit),
          imageLimitDaily: Number(plan.imageLimitDaily),
          videoLimitDaily: Number(plan.videoLimitDaily),
          maxProjects: Number(plan.maxProjects),
          features: featuresList,
          entitlements: plan.entitlements,
          isActive: plan.isActive,
        }),
      });
      const parsed = await parseJsonResponse<{ error?: string }>(res, 'تعذّر حفظ تعديلات الباقة.');
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر حفظ تعديلات الباقة.');
        return;
      }
      setNotice(`تم حفظ باقة ${plan.nameAr} وتحديث صفحة /pricing وصلاحيات الخادم فوراً.`);
      await Promise.all([loadPlans(), refreshPublicConfig()]);
    } finally {
      setBusy(null);
    }
  };

  const handleSaveTransferConfig = async () => {
    setBusy('transfer');
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/admin/subscriptions/transfer-config', {
        method: 'PUT',
        body: JSON.stringify(transferConfig),
      });
      const parsed = await parseJsonResponse<{
        config?: AmanatTransferConfig;
        isCompleteAndEnabled?: boolean;
        message?: string;
        error?: string;
      }>(res, 'تعذّر حفظ إعدادات التحويل عبر الأمانات.');
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر حفظ إعدادات التحويل.');
        return;
      }
      if (parsed.data?.config) {
        setTransferConfig(parsed.data.config);
        setTransferComplete(Boolean(parsed.data.isCompleteAndEnabled));
      }
      setNotice(parsed.data?.message || 'تم حفظ إعدادات التحويل بنجاح.');
    } finally {
      setBusy(null);
    }
  };

  const pendingActionCount =
    (orderCounts.pending || 0) +
    (orderCounts.awaiting_payment || 0) +
    (orderCounts.payment_verification || 0);

  return (
    <div className="space-y-6" data-testid="admin-subscription-management">
      {/* Section Header + Sub-tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h2 className="font-display text-xl font-bold text-white flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-sky-400" />
            <span>Subscription Management · إدارة الاشتراكات والدفع اليدوي</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            تحكم كامل بالمشتركين، المنح اليدوي، التحقق من طلبات الدفع عبر TikTok، تعديل الباقات والصلاحيات، وإعدادات التحويل عبر الأمانات.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('subscribers')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
              subTab === 'subscribers' ? 'neon-btn-primary' : 'neon-btn-glass text-slate-300'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>المشتركون والمنح اليدوي</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('orders')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
              subTab === 'orders' ? 'neon-btn-primary' : 'neon-btn-glass text-slate-300'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>طلبات الدفع</span>
            {pendingActionCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold tabular-nums">
                {pendingActionCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('plans')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
              subTab === 'plans' ? 'neon-btn-primary' : 'neon-btn-glass text-slate-300'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>الباقات والصلاحيات</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('transfer')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
              subTab === 'transfer' ? 'neon-btn-primary' : 'neon-btn-glass text-slate-300'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>معلومات التحويل (الأمانات)</span>
          </button>
          <button
            type="button"
            onClick={() => void refreshAll()}
            className="p-2 rounded-xl neon-btn-glass text-slate-300 hover:text-white"
            title="تحديث"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {loading ? (
        <div className="py-16 flex items-center justify-center gap-2 text-slate-400 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
          <span>جارٍ تحميل بيانات إدارة الاشتراكات...</span>
        </div>
      ) : subTab === 'subscribers' ? (
        /* ================= SUB-TAB 1: SUBSCRIBERS & MANUAL GRANTS ================= */
        <div className="space-y-5">
          {/* Search & Filters */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void loadSubscribers();
                }}
                placeholder="ابحث بالبريد الإلكتروني أو اسم الحساب..."
                className="w-full pr-9 pl-3 py-2 rounded-xl bg-[#070A14]/75 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
              />
            </div>
            <select
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value)}
              className="px-3 py-2 rounded-xl bg-[#070A14]/85 border border-white/15 text-xs text-white"
            >
              <option value="all">جميع الباقات</option>
              <option value="free">Free</option>
              <option value="basic">Basic</option>
              <option value="pro">Pro</option>
              <option value="ultra">Ultra</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-xl bg-[#070A14]/85 border border-white/15 text-xs text-white"
            >
              <option value="all">جميع الحالات</option>
              <option value="active">نشط</option>
              <option value="suspended">موقوف مؤقتاً</option>
              <option value="expired">منتهي</option>
              <option value="cancelled">ملغي</option>
              <option value="free">مجاني</option>
            </select>
            <button
              type="button"
              onClick={() => void loadSubscribers()}
              className="px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold"
            >
              بحث وتصفية
            </button>
          </div>

          {/* Manual Grant Form Panel */}
          {grantTarget && (
            <div className="rounded-2xl glass-card border-sky-400/45 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div>
                  <h3 className="font-display text-base font-bold text-white">
                    منح اشتراك يدوي — {grantTarget.displayName}
                  </h3>
                  <div className="text-xs text-slate-400" dir="ltr">
                    {grantTarget.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setGrantTarget(null)}
                  className="p-1.5 rounded-lg neon-btn-glass text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-300 block">اختر الباقة</span>
                  <select
                    value={grantTier}
                    onChange={(e) => setGrantTier(e.target.value as 'basic' | 'pro' | 'ultra')}
                    className="w-full px-3 py-2 rounded-xl bg-[#070A14]/90 border border-white/15 text-white"
                  >
                    <option value="basic">Basic · الأساسية</option>
                    <option value="pro">Pro · الاحترافية</option>
                    <option value="ultra">Ultra · ألترا</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-slate-300 block">المدة</span>
                  <select
                    value={grantPreset}
                    onChange={(e) =>
                      setGrantPreset(e.target.value as '1m' | '3m' | '6m' | '1y' | 'custom')
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#070A14]/90 border border-white/15 text-white"
                  >
                    {DURATION_PRESETS.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.labelAr}
                      </option>
                    ))}
                    <option value="custom">مدة مخصصة بالأيام أو التواريخ</option>
                  </select>
                </label>

                {grantPreset === 'custom' && (
                  <label className="space-y-1">
                    <span className="text-slate-300 block">عدد الأيام المخصص</span>
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={grantCustomDays}
                      onChange={(e) => setGrantCustomDays(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl bg-[#070A14]/90 border border-white/15 text-white font-mono"
                    />
                  </label>
                )}

                <label className="space-y-1">
                  <span className="text-slate-300 block">ملاحظة إدارية (اختياري)</span>
                  <input
                    type="text"
                    value={grantNote}
                    onChange={(e) => setGrantNote(e.target.value)}
                    placeholder="مثال: اشتراك يدوي بعد التحقق عبر TikTok"
                    className="w-full px-3 py-2 rounded-xl bg-[#070A14]/90 border border-white/15 text-white"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-400 block">تاريخ البداية المخصص (اختياري — الافتراضي الآن)</span>
                  <input
                    type="date"
                    value={grantStartsAt}
                    onChange={(e) => setGrantStartsAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#070A14]/90 border border-white/15 text-white font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">تاريخ الانتهاء المخصص (اختياري — يتجاوز المدة)</span>
                  <input
                    type="date"
                    value={grantExpiresAt}
                    onChange={(e) => setGrantExpiresAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#070A14]/90 border border-white/15 text-white font-mono"
                  />
                </label>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setGrantTarget(null)}
                  className="px-4 py-2 rounded-xl neon-btn-glass text-xs text-slate-300"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={busy === 'grant'}
                  onClick={() => void handleGrantSubscription()}
                  className="px-5 py-2 rounded-xl neon-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  {busy === 'grant' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  )}
                  <span>تفعيل الاشتراك فوراً</span>
                </button>
              </div>
            </div>
          )}

          {/* Extend / Shorten Inline Panel */}
          {adjustTarget && (
            <div className="rounded-2xl glass-card border-amber-400/40 p-4 flex flex-wrap items-end gap-3 text-xs">
              <div className="flex-1 min-w-[200px]">
                <div className="font-bold text-white">
                  {adjustTarget.mode === 'extend' ? 'تمديد اشتراك' : 'تقصير مدة اشتراك'}:{' '}
                  {adjustTarget.user.displayName} ({adjustTarget.user.email})
                </div>
                <div className="text-slate-400 mt-0.5">
                  الانتهاء الحالي: {formatDateAr(adjustTarget.user.subscription?.expiresAt)}
                </div>
              </div>
              <label className="space-y-1">
                <span className="text-slate-300 block">عدد الأيام</span>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={adjustDays}
                  onChange={(e) => setAdjustDays(Number(e.target.value))}
                  className="w-28 px-3 py-2 rounded-xl bg-[#070A14]/90 border border-white/15 text-white font-mono"
                />
              </label>
              <label className="space-y-1 flex-1 min-w-[180px]">
                <span className="text-slate-300 block">ملاحظة</span>
                <input
                  type="text"
                  value={adjustNote}
                  onChange={(e) => setAdjustNote(e.target.value)}
                  placeholder="سبب التمديد أو التقصير"
                  className="w-full px-3 py-2 rounded-xl bg-[#070A14]/90 border border-white/15 text-white"
                />
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleLifecycleAction(
                      adjustTarget.user.userId,
                      adjustTarget.mode,
                      adjustDays,
                      adjustNote
                    )
                  }
                  className="px-4 py-2 rounded-xl neon-btn-primary font-semibold"
                >
                  تأكيد
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  className="px-3 py-2 rounded-xl neon-btn-glass text-slate-300"
                >
                  إلغاء
                </button>
              </div>
            </div>
          )}

          {/* Per-User Admin Audit Logs Panel */}
          {logsTarget && (
            <div className="rounded-2xl glass-panel border border-violet-400/35 p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <History className="w-4 h-4 text-violet-300" />
                  <span>
                    سجل عمليات الإدارة — {logsTarget.displayName} ({logsTarget.email})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setLogsTarget(null)}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  إغلاق ✕
                </button>
              </div>
              {loadingLogs ? (
                <div className="py-6 text-center text-xs text-slate-400">جارٍ تحميل السجل...</div>
              ) : userLogs.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  لا توجد عمليات إدارية مسجّلة على اشتراك هذا المستخدم بعد.
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
                  {userLogs.map((l) => (
                    <div
                      key={l.id}
                      className="rounded-xl bg-[#070A14]/70 border border-white/10 p-3 flex flex-wrap items-start justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <div className="font-mono text-sky-300 font-semibold">{l.action}</div>
                        <div className="text-slate-200">{l.details || '—'}</div>
                        <div className="text-[11px] text-slate-400">
                          المدير: {l.actorEmail || 'System'}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400">
                        {formatDateTimeAr(l.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Subscribers Data Grid */}
          <div className="rounded-2xl glass-panel p-4 sm:p-5 overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="pb-3 font-medium">المستخدم</th>
                  <th className="pb-3 font-medium">الباقة الفعّالة</th>
                  <th className="pb-3 font-medium">الحالة</th>
                  <th className="pb-3 font-medium">البداية / الانتهاء</th>
                  <th className="pb-3 font-medium">المتبقي</th>
                  <th className="pb-3 font-medium">إجراءات الإدارة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {subscribers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      لم يتم العثور على مستخدمين مطابقين لمعايير البحث.
                    </td>
                  </tr>
                ) : (
                  subscribers.map((row) => (
                    <tr key={row.userId} className="text-slate-200 hover:bg-white/[0.02]">
                      <td className="py-3">
                        <div className="font-semibold text-white">{row.displayName}</div>
                        <div className="text-[11px] text-slate-400 font-mono" dir="ltr">
                          {row.email}
                        </div>
                      </td>
                      <td className="py-3 font-mono font-bold uppercase text-sky-300">
                        {row.effectiveTier}
                        {row.subscription && row.subscription.planTier !== row.effectiveTier && (
                          <span className="block text-[10px] text-slate-400 font-normal">
                            (الأصل: {row.subscription.planTier})
                          </span>
                        )}
                      </td>
                      <td className="py-3">
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusPillClass(
                            row.subscriptionStatus
                          )}`}
                        >
                          {subStatusLabel(row.subscriptionStatus)}
                        </span>
                      </td>
                      <td className="py-3 font-mono text-[11px] text-slate-300 tabular-nums">
                        {row.subscription ? (
                          <div>
                            <div>{formatDateAr(row.subscription.startsAt)}</div>
                            <div className="text-slate-400">
                              ← {formatDateAr(row.subscription.expiresAt)}
                            </div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 font-mono tabular-nums">
                        {row.subscription && row.subscriptionStatus === 'active'
                          ? `${row.subscription.remainingDays} يوم`
                          : '—'}
                      </td>
                      <td className="py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setGrantTarget(row);
                              setGrantTier(
                                row.effectiveTier === 'basic' ||
                                  row.effectiveTier === 'pro' ||
                                  row.effectiveTier === 'ultra'
                                  ? row.effectiveTier
                                  : 'pro'
                              );
                            }}
                            className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-400/30 text-sky-300 hover:bg-sky-500/25 text-[11px] font-medium inline-flex items-center gap-1"
                          >
                            <Plus className="w-3 h-3" />
                            <span>منح باقة</span>
                          </button>

                          {row.subscription && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjustTarget({ user: row, mode: 'extend' });
                                  setAdjustDays(30);
                                }}
                                className="px-2 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 hover:bg-emerald-500/25 text-[11px]"
                                title="تمديد"
                              >
                                تمديد
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjustTarget({ user: row, mode: 'shorten' });
                                  setAdjustDays(7);
                                }}
                                className="px-2 py-1 rounded-lg bg-white/[0.06] border border-white/15 text-slate-200 hover:bg-white/10 text-[11px]"
                                title="تقصير"
                              >
                                تقصير
                              </button>

                              {row.subscriptionStatus === 'active' ? (
                                <button
                                  type="button"
                                  disabled={busy === `suspend:${row.userId}`}
                                  onClick={() => void handleLifecycleAction(row.userId, 'suspend')}
                                  className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-400/30 text-amber-300 hover:bg-amber-500/25 text-[11px] inline-flex items-center gap-1"
                                >
                                  <PauseCircle className="w-3 h-3" />
                                  <span>إيقاف مؤقت</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy === `reactivate:${row.userId}`}
                                  onClick={() =>
                                    void handleLifecycleAction(row.userId, 'reactivate', 30)
                                  }
                                  className="px-2 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 hover:bg-emerald-500/25 text-[11px] inline-flex items-center gap-1"
                                >
                                  <PlayCircle className="w-3 h-3" />
                                  <span>إعادة تفعيل</span>
                                </button>
                              )}

                              {row.subscriptionStatus !== 'cancelled' && (
                                <button
                                  type="button"
                                  disabled={busy === `cancel:${row.userId}`}
                                  onClick={() => void handleLifecycleAction(row.userId, 'cancel')}
                                  className="px-2 py-1 rounded-lg bg-rose-500/15 border border-rose-400/30 text-rose-300 hover:bg-rose-500/25 text-[11px] inline-flex items-center gap-1"
                                >
                                  <Ban className="w-3 h-3" />
                                  <span>إلغاء</span>
                                </button>
                              )}
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => void openUserLogs(row)}
                            className="px-2 py-1 rounded-lg bg-violet-500/15 border border-violet-400/30 text-violet-300 hover:bg-violet-500/25 text-[11px] inline-flex items-center gap-1"
                          >
                            <History className="w-3 h-3" />
                            <span>السجل</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : subTab === 'orders' ? (
        /* ================= SUB-TAB 2: PAYMENT ORDERS TRACKING BOARD ================= */
        <div className="space-y-5">
          {/* 6-Status Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', 'الكل'],
                  ['pending', 'Pending · طلب جديد'],
                  ['awaiting_payment', 'Awaiting Payment · بانتظار التحويل'],
                  ['payment_verification', 'Payment Verification · بانتظار التحقق'],
                  ['approved', 'Approved · تمت الموافقة'],
                  ['rejected', 'Rejected · مرفوض'],
                  ['cancelled', 'Cancelled · ملغي'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setOrderStatusFilter(key)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-all ${
                    orderStatusFilter === key
                      ? 'bg-sky-500/20 border-sky-400/50 text-white'
                      : 'bg-white/[0.03] border-white/10 text-slate-300 hover:text-white'
                  }`}
                >
                  {label}{' '}
                  <span className="font-mono text-sky-300 tabular-nums">
                    ({orderCounts[key] ?? 0})
                  </span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="رقم الطلب أو البريد أو المرجع..."
                className="px-3 py-1.5 rounded-xl bg-[#070A14]/75 border border-white/15 text-xs text-white placeholder:text-slate-500"
              />
              <button
                type="button"
                onClick={() => void loadOrders()}
                className="px-3 py-1.5 rounded-xl neon-btn-glass text-xs text-white"
              >
                تحديث
              </button>
            </div>
          </div>

          {/* Order Detail & Verification Drawer */}
          {selectedOrder && (
            <div className="rounded-2xl glass-card border-sky-400/50 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <ClipboardList className="w-5 h-5 text-sky-400" />
                  <h3 className="font-display text-base font-bold text-white">
                    مراجعة الطلب{' '}
                    <span className="font-mono text-sky-300" dir="ltr">
                      {selectedOrder.orderCode}
                    </span>
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${statusPillClass(
                      selectedOrder.status
                    )}`}
                  >
                    {ORDER_STATUS_META[selectedOrder.status]?.labelAr}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  إغلاق ✕
                </button>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-3">
                  <div className="text-slate-400">المستخدم</div>
                  <div className="font-semibold text-white mt-0.5">{selectedOrder.userName || '—'}</div>
                  <div className="text-[11px] font-mono text-slate-400" dir="ltr">
                    {selectedOrder.userEmail}
                  </div>
                </div>
                <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-3">
                  <div className="text-slate-400">الباقة المحفوظة</div>
                  <div className="font-bold text-white mt-0.5">{selectedOrder.planNameSnapshot}</div>
                </div>
                <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-3">
                  <div className="text-slate-400">المدة</div>
                  <div className="font-semibold text-white mt-0.5">{selectedOrder.durationLabel}</div>
                </div>
                <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-3">
                  <div className="text-slate-400">المبلغ المثبّت</div>
                  <div className="font-mono text-lg font-extrabold text-emerald-300 tabular-nums" dir="ltr">
                    ${selectedOrder.amountUsd} USD
                  </div>
                </div>
                <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-3">
                  <div className="text-slate-400">مرجع / ملاحظة التحويل</div>
                  <div className="font-mono text-sky-300 mt-0.5">
                    {selectedOrder.transferReference || 'لم يُدخل مرجع'}
                  </div>
                  {selectedOrder.userTransferNote && (
                    <div className="text-[11px] text-slate-300 mt-0.5">
                      {selectedOrder.userTransferNote}
                    </div>
                  )}
                </div>
              </div>

              {/* Action Controls ONLY for open orders */}
              {selectedOrder.status !== 'approved' &&
              selectedOrder.status !== 'rejected' &&
              selectedOrder.status !== 'cancelled' ? (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-white/10 text-xs">
                  {/* Approve & Activate */}
                  <div className="rounded-xl bg-emerald-500/5 border border-emerald-400/25 p-4 space-y-3">
                    <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>تأكيد استلام المبلغ والموافقة وتفعيل الاشتراك</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="text-slate-400 block">
                          مدة مختلفة بالأيام (اختياري — الافتراضي {selectedOrder.durationDays} يوم)
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={3650}
                          value={approveCustomDays}
                          onChange={(e) => setApproveCustomDays(e.target.value)}
                          placeholder={String(selectedOrder.durationDays)}
                          className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white font-mono"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-slate-400 block">ملاحظة داخلية (اختياري)</span>
                        <input
                          type="text"
                          value={approveNote}
                          onChange={(e) => setApproveNote(e.target.value)}
                          placeholder="تم التحقق من استلام الأمانات"
                          className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white"
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      disabled={busy === `approve:${selectedOrder.id}`}
                      onClick={() => void handleApproveOrder(selectedOrder)}
                      className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {busy === `approve:${selectedOrder.id}` ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-4 h-4" />
                      )}
                      <span>تأكيد الاستلام والموافقة وتفعيل الباقة فوراً</span>
                    </button>
                  </div>

                  {/* Reject with mandatory reason */}
                  <div className="rounded-xl bg-rose-500/5 border border-rose-400/25 p-4 space-y-3">
                    <div className="font-bold text-rose-300 flex items-center gap-1.5">
                      <XCircle className="w-4 h-4" />
                      <span>رفض الطلب مع تسجيل السبب</span>
                    </div>
                    <textarea
                      rows={2}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="اكتب سبب الرفض ليظهر للمستخدم في الإشعارات..."
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-white placeholder:text-slate-500"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy === `reject:${selectedOrder.id}`}
                        onClick={() => void handleRejectOrder(selectedOrder)}
                        className="flex-1 py-2 px-4 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200 font-semibold disabled:opacity-50"
                      >
                        رفض الطلب
                      </button>
                      <select
                        value={selectedOrder.status}
                        onChange={(e) =>
                          void handleOrderStatusChange(
                            selectedOrder.id,
                            e.target.value as
                              | 'pending'
                              | 'awaiting_payment'
                              | 'payment_verification'
                              | 'cancelled'
                          )
                        }
                        className="px-3 py-2 rounded-xl bg-[#070A14]/90 border border-white/15 text-slate-200"
                      >
                        <option value="pending">Pending · جديد</option>
                        <option value="awaiting_payment">Awaiting Payment · بانتظار التحويل</option>
                        <option value="payment_verification">Payment Verification · بانتظار التحقق</option>
                        <option value="cancelled">Cancelled · إلغاء الطلب</option>
                      </select>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3.5 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    تمت المراجعة بواسطة:{' '}
                    <strong className="text-white font-mono">
                      {selectedOrder.reviewedByAdminEmail || '—'}
                    </strong>{' '}
                    ({formatDateTimeAr(selectedOrder.reviewedAt)})
                  </span>
                  {selectedOrder.rejectionReason && (
                    <span className="text-rose-300">السبب: {selectedOrder.rejectionReason}</span>
                  )}
                  {selectedOrder.approvedDurationDays && (
                    <span className="text-emerald-300 font-mono">
                      المدة المفعّلة: {selectedOrder.approvedDurationDays} يوماً
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Orders Table */}
          <div className="rounded-2xl glass-panel p-4 sm:p-5 overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="pb-3 font-medium">رقم الطلب</th>
                  <th className="pb-3 font-medium">المستخدم</th>
                  <th className="pb-3 font-medium">الباقة والمدة</th>
                  <th className="pb-3 font-medium">المبلغ</th>
                  <th className="pb-3 font-medium">الحالة</th>
                  <th className="pb-3 font-medium">التاريخ</th>
                  <th className="pb-3 font-medium">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {orders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      لا توجد طلبات اشتراك مطابقة حالياً.
                    </td>
                  </tr>
                ) : (
                  orders.map((ord) => (
                    <tr key={ord.id} className="text-slate-200 hover:bg-white/[0.02]">
                      <td className="py-3 font-mono text-sky-300" dir="ltr">
                        {ord.orderCode}
                      </td>
                      <td className="py-3">
                        <div className="font-semibold text-white">{ord.userName || '—'}</div>
                        <div className="text-[11px] text-slate-400 font-mono" dir="ltr">
                          {ord.userEmail}
                        </div>
                      </td>
                      <td className="py-3">
                        <div className="font-semibold">{ord.planNameSnapshot}</div>
                        <div className="text-[11px] text-slate-400">{ord.durationLabel}</div>
                      </td>
                      <td className="py-3 font-mono font-bold text-emerald-300 tabular-nums" dir="ltr">
                        ${ord.amountUsd} USD
                      </td>
                      <td className="py-3">
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusPillClass(
                            ord.status
                          )}`}
                        >
                          {ORDER_STATUS_META[ord.status]?.labelAr || ord.status}
                        </span>
                      </td>
                      <td className="py-3 font-mono text-[11px] text-slate-400 tabular-nums">
                        {formatDateTimeAr(ord.createdAt)}
                      </td>
                      <td className="py-3">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedOrder(ord);
                            setApproveCustomDays('');
                            setApproveNote('');
                            setRejectReason('');
                          }}
                          className="px-3 py-1 rounded-lg bg-sky-500/15 border border-sky-400/30 text-sky-300 hover:bg-sky-500/25 text-[11px] font-semibold"
                        >
                          مراجعة الطلب
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : subTab === 'plans' ? (
        /* ================= SUB-TAB 3: DYNAMIC PLANS, USD PRICING & REAL ENTITLEMENTS ================= */
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {editablePlans.map((plan) => (
            <div key={plan.tierKey} className="rounded-2xl glass-panel p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div>
                  <span className="font-mono text-xs uppercase text-sky-300 font-bold">
                    {plan.tierKey}
                  </span>
                  <h3 className="font-display text-base font-bold text-white">{plan.nameAr}</h3>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={plan.isActive}
                    onChange={(e) =>
                      setEditablePlans((prev) =>
                        prev.map((p) =>
                          p.tierKey === plan.tierKey ? { ...p, isActive: e.target.checked } : p
                        )
                      )
                    }
                    className="accent-sky-500"
                  />
                  <span>مفعّلة في /pricing</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-400 block">اسم الباقة</span>
                  <input
                    type="text"
                    value={plan.nameAr}
                    onChange={(e) =>
                      setEditablePlans((prev) =>
                        prev.map((p) =>
                          p.tierKey === plan.tierKey ? { ...p, nameAr: e.target.value } : p
                        )
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#070A14]/80 border border-white/15 text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">الوصف المختصر / الفئة</span>
                  <input
                    type="text"
                    value={plan.audienceAr}
                    onChange={(e) =>
                      setEditablePlans((prev) =>
                        prev.map((p) =>
                          p.tierKey === plan.tierKey ? { ...p, audienceAr: e.target.value } : p
                        )
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#070A14]/80 border border-white/15 text-white"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-400 block">السعر الشهري (USD)</span>
                  <input
                    type="number"
                    min={0}
                    value={plan.priceMonthlyUsd}
                    onChange={(e) =>
                      setEditablePlans((prev) =>
                        prev.map((p) =>
                          p.tierKey === plan.tierKey
                            ? { ...p, priceMonthlyUsd: Number(e.target.value) }
                            : p
                        )
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#070A14]/80 border border-white/15 text-white font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">الطلبات اليومية</span>
                  <input
                    type="number"
                    min={1}
                    value={plan.dailyRequestLimit}
                    onChange={(e) =>
                      setEditablePlans((prev) =>
                        prev.map((p) =>
                          p.tierKey === plan.tierKey
                            ? { ...p, dailyRequestLimit: Number(e.target.value) }
                            : p
                        )
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#070A14]/80 border border-white/15 text-white font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">حد المشاريع</span>
                  <input
                    type="number"
                    min={1}
                    value={plan.maxProjects}
                    onChange={(e) =>
                      setEditablePlans((prev) =>
                        prev.map((p) =>
                          p.tierKey === plan.tierKey
                            ? { ...p, maxProjects: Number(e.target.value) }
                            : p
                        )
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#070A14]/80 border border-white/15 text-white font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">صور / يوم</span>
                  <input
                    type="number"
                    min={0}
                    value={plan.imageLimitDaily}
                    onChange={(e) =>
                      setEditablePlans((prev) =>
                        prev.map((p) =>
                          p.tierKey === plan.tierKey
                            ? { ...p, imageLimitDaily: Number(e.target.value) }
                            : p
                        )
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#070A14]/80 border border-white/15 text-white font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">فيديو / يوم</span>
                  <input
                    type="number"
                    min={0}
                    value={plan.videoLimitDaily}
                    onChange={(e) =>
                      setEditablePlans((prev) =>
                        prev.map((p) =>
                          p.tierKey === plan.tierKey
                            ? { ...p, videoLimitDaily: Number(e.target.value) }
                            : p
                        )
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#070A14]/80 border border-white/15 text-white font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400 block">المدة الافتراضية (يوم)</span>
                  <input
                    type="number"
                    min={1}
                    value={plan.durationDays}
                    onChange={(e) =>
                      setEditablePlans((prev) =>
                        prev.map((p) =>
                          p.tierKey === plan.tierKey
                            ? { ...p, durationDays: Number(e.target.value) }
                            : p
                        )
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#070A14]/80 border border-white/15 text-white font-mono"
                  />
                </label>
              </div>

              {/* Real Server-Enforced Entitlements */}
              <div className="rounded-xl bg-[#070A14]/70 border border-white/10 p-3.5 space-y-2.5 text-xs">
                <div className="font-semibold text-white">صلاحيات الخادم الفعلية (Backend Enforcement)</div>
                <div className="flex flex-wrap gap-3">
                  {(
                    [
                      ['allowImageGeneration', 'توليد الصور'],
                      ['allowProjectMaster', 'Project Master'],
                      ['allowSuperPlatform', 'الوكيل الفائق (Super)'],
                      ['prioritySupport', 'أولوية الدعم'],
                    ] as const
                  ).map(([field, label]) => (
                    <label key={field} className="inline-flex items-center gap-1.5 text-slate-200">
                      <input
                        type="checkbox"
                        checked={Boolean(plan.entitlements[field])}
                        onChange={(e) =>
                          setEditablePlans((prev) =>
                            prev.map((p) =>
                              p.tierKey === plan.tierKey
                                ? {
                                    ...p,
                                    entitlements: {
                                      ...p.entitlements,
                                      [field]: e.target.checked,
                                    },
                                  }
                                : p
                            )
                          )
                        }
                        className="accent-sky-500"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>

                <div className="pt-2 border-t border-white/10">
                  <div className="text-[11px] text-slate-400 mb-1.5">المحركات المتاحة لهذه الباقة:</div>
                  <div className="flex flex-wrap gap-2">
                    {ALL_REAL_ENGINE_IDS.map((engId) => {
                      const active = plan.entitlements.allowedEngines.includes(engId);
                      return (
                        <button
                          key={engId}
                          type="button"
                          onClick={() =>
                            setEditablePlans((prev) =>
                              prev.map((p) => {
                                if (p.tierKey !== plan.tierKey) return p;
                                const curr = p.entitlements.allowedEngines;
                                const next = active
                                  ? curr.filter((x) => x !== engId)
                                  : [...curr, engId];
                                return {
                                  ...p,
                                  entitlements: {
                                    ...p.entitlements,
                                    allowedEngines: next.length > 0 ? next : ['auto'],
                                  },
                                };
                              })
                            )
                          }
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                            active
                              ? 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                              : 'bg-white/[0.03] border-white/10 text-slate-500'
                          }`}
                        >
                          {ENGINE_LABELS[engId]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Dynamic Features List */}
              <label className="space-y-1 block text-xs">
                <span className="text-slate-400 block">
                  مميزات الباقة الظاهرة في /pricing (ميزة في كل سطر)
                </span>
                <textarea
                  rows={4}
                  value={featuresTextMap[plan.tierKey] || ''}
                  onChange={(e) =>
                    setFeaturesTextMap((prev) => ({ ...prev, [plan.tierKey]: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl bg-[#070A14]/80 border border-white/15 text-white leading-6"
                />
              </label>

              <button
                type="button"
                disabled={busy === `plan:${plan.tierKey}`}
                onClick={() => void handleSavePlan(plan)}
                className="w-full py-2.5 px-4 rounded-xl neon-btn-primary text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {busy === `plan:${plan.tierKey}` ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>حفظ تعديلات باقة {plan.nameAr}</span>
              </button>
            </div>
          ))}
        </div>
      ) : (
        /* ================= SUB-TAB 4: AMANAT TRANSFER INSTRUCTIONS ================= */
        <div className="max-w-3xl rounded-2xl glass-panel p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
            <div>
              <h3 className="font-display text-lg font-bold text-white">
                إعدادات التحويل عبر الأمانات وحساب TikTok
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                تُعرض هذه المعلومات حصراً لصاحب الطلب المفتوح بعد إنشاء طلبه؛ ولا توجد أي بيانات وهمية أو ثابتة داخل الكود.
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded-lg text-xs font-semibold border ${
                transferComplete
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                  : 'bg-amber-500/15 text-amber-300 border-amber-400/30'
              }`}
            >
              {transferComplete ? 'مكتملة ومفعّلة لأصحاب الطلبات' : 'غير مفعّلة / غير مكتملة'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <label className="space-y-1.5">
              <span className="text-slate-300 font-medium block">رقم أو رمز التحويل (الأمانات)</span>
              <input
                type="text"
                value={transferConfig.transferCode}
                onChange={(e) =>
                  setTransferConfig((prev) => ({ ...prev, transferCode: e.target.value }))
                }
                placeholder="أدخل رقم أو رمز التحويل المعتمد"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#070A14]/85 border border-white/15 text-white font-mono"
              />
            </label>

            <label className="space-y-1.5">
              <span className="text-slate-300 font-medium block">اسم المستلم</span>
              <input
                type="text"
                value={transferConfig.recipientName}
                onChange={(e) =>
                  setTransferConfig((prev) => ({ ...prev, recipientName: e.target.value }))
                }
                placeholder="الاسم الكامل للمستلم المعتمد"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#070A14]/85 border border-white/15 text-white"
              />
            </label>
          </div>

          <label className="space-y-1.5 block text-xs">
            <span className="text-slate-300 font-medium block">حساب TikTok الرسمي لاستلام الطلبات</span>
            <input
              type="text"
              dir="ltr"
              value={transferConfig.tiktokHandle}
              onChange={(e) =>
                setTransferConfig((prev) => ({ ...prev, tiktokHandle: e.target.value }))
              }
              placeholder="@Daberha.AI"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070A14]/85 border border-white/15 text-sky-300 font-mono"
            />
          </label>

          <label className="space-y-1.5 block text-xs">
            <span className="text-slate-300 font-medium block">تعليمات الدفع عبر الأمانات</span>
            <textarea
              rows={4}
              value={transferConfig.instructions}
              onChange={(e) =>
                setTransferConfig((prev) => ({ ...prev, instructions: e.target.value }))
              }
              placeholder="اكتب خطوات التحويل الواضحة للمستخدم (كيفية التحويل، إرسال رقم الطلب والوصل عبر TikTok @Daberha.AI، إلخ)..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070A14]/85 border border-white/15 text-white leading-6"
            />
          </label>

          <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={transferConfig.enabled}
              onChange={(e) =>
                setTransferConfig((prev) => ({ ...prev, enabled: e.target.checked }))
              }
              className="accent-sky-500 w-4 h-4"
            />
            <span>
              إظهار تعليمات التحويل أعلاه للمستخدم صاحب الطلب (لن تظهر إن كان أي حقل ناقصاً)
            </span>
          </label>

          <div className="flex items-center justify-end pt-2">
            <button
              type="button"
              disabled={busy === 'transfer'}
              onClick={() => void handleSaveTransferConfig()}
              className="px-6 py-2.5 rounded-xl neon-btn-primary text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50"
            >
              {busy === 'transfer' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>حفظ إعدادات التحويل</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
