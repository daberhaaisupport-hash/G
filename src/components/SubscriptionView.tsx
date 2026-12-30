import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useAuth, type PublicPlan } from '../context/AuthContext';
import {
  ORDER_STATUS_META,
  type PlanEntitlementsConfig,
  type SubscriptionOrderStatus,
} from '../utils/manualSubscriptionLogic';
import { parseJsonResponse } from '../utils/safeJson';
import type { AppRoute } from './Navbar';

interface ManualOrderRecord {
  id: number;
  orderCode: string;
  planTier: string;
  planNameSnapshot: string;
  durationDays: number;
  durationLabel: string;
  amountUsd: number;
  currency: string;
  status: SubscriptionOrderStatus;
  tiktokHandle: string;
  tiktokProfileUrl: string;
  copyMessageAr: string;
  transferReference: string | null;
  userTransferNote: string | null;
  rejectionReason: string | null;
  transferInstructions: {
    transferCode: string;
    recipientName: string;
    instructions: string;
    tiktokHandle: string;
    amountUsd: number;
    orderCode: string;
  } | null;
  createdAt: string;
}

interface UserNotificationItem {
  id: number;
  type: string;
  titleAr: string;
  bodyAr: string;
  metadata: {
    planNameAr?: string;
    planTier?: string;
    startsAt?: string;
    expiresAt?: string;
    status?: string;
    orderCode?: string;
    rejectionReason?: string;
  } | null;
  isRead: boolean;
  createdAt: string;
}

interface MySubscriptionResponse {
  effectiveTier: string;
  isSuspended: boolean;
  isExpired: boolean;
  entitlements: PlanEntitlementsConfig;
  plan: PublicPlan | null;
  subscription: {
    id: number;
    planTier: string;
    status: string;
    startsAt: string;
    expiresAt: string;
    remainingDays: number;
    source: string;
    pausedAt: string | null;
  } | null;
  quota: {
    usedToday: number;
    dailyLimit: number;
    remainingToday: number;
    imageLimitDaily: number;
    videoLimitDaily: number;
    maxProjects: number;
  };
  orders: ManualOrderRecord[];
  notifications: UserNotificationItem[];
  unreadNotificationCount: number;
}

interface SubscriptionViewProps {
  onNavigate: (next: AppRoute) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

function formatDateAr(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('ar-IQ', { year: 'numeric', month: 'short', day: 'numeric' });
}

function orderBadgeClass(status: SubscriptionOrderStatus): string {
  const tone = ORDER_STATUS_META[status]?.tone || 'neutral';
  if (tone === 'emerald') return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30';
  if (tone === 'amber') return 'bg-amber-500/15 text-amber-300 border-amber-400/30';
  if (tone === 'sky') return 'bg-sky-500/15 text-sky-300 border-sky-400/30';
  if (tone === 'rose') return 'bg-rose-500/15 text-rose-300 border-rose-400/30';
  return 'bg-white/10 text-slate-300 border-white/15';
}

function subStatusMeta(status: string | undefined, effectiveTier: string) {
  if (status === 'suspended') {
    return {
      label: 'موقوف مؤقتاً من الإدارة',
      cls: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    };
  }
  if (status === 'active' && effectiveTier !== 'free') {
    return {
      label: 'اشتراك نشط',
      cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    };
  }
  if (status === 'expired') {
    return {
      label: 'منتهي الصلاحية (الخطة المجانية)',
      cls: 'bg-slate-500/15 text-slate-300 border-white/15',
    };
  }
  if (status === 'cancelled') {
    return {
      label: 'ملغي (الخطة المجانية)',
      cls: 'bg-rose-500/15 text-rose-300 border-rose-400/30',
    };
  }
  if (effectiveTier !== 'free') {
    return {
      label: 'اشتراك نشط',
      cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    };
  }
  return {
    label: 'الخطة المجانية (Free)',
    cls: 'bg-white/10 text-slate-200 border-white/15',
  };
}

export function SubscriptionView({ onNavigate, onOpenAuth }: SubscriptionViewProps) {
  const { user, apiFetch, refreshProfile } = useAuth();
  const [data, setData] = useState<MySubscriptionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<ManualOrderRecord | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSubscription = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/subscriptions/me');
      const parsed = await parseJsonResponse<MySubscriptionResponse>(
        res,
        'تعذّر تحميل بيانات الاشتراك والطلبات.'
      );
      if (parsed.ok && parsed.data) {
        setData(parsed.data);
      } else {
        setError(parsed.errorAr || 'تعذّر تحميل بيانات الاشتراك.');
      }
    } catch {
      setError('تعذّر الاتصال بالخادم.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, user]);

  useEffect(() => {
    void loadSubscription();
  }, [loadSubscription]);

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      setError('تعذّر النسخ؛ يمكنك النسخ يدوياً.');
    }
  };

  const handleMarkAllRead = async () => {
    setBusyAction('read-all');
    try {
      const res = await apiFetch('/api/subscriptions/notifications/read', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (res.ok) {
        await loadSubscription();
        await refreshProfile();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancelOrder = async (orderCode: string) => {
    setBusyAction(`cancel:${orderCode}`);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/subscriptions/orders/${encodeURIComponent(orderCode)}/cancel`, {
        method: 'POST',
      });
      const parsed = await parseJsonResponse<{ message?: string; error?: string }>(
        res,
        'تعذّر إلغاء الطلب.'
      );
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر إلغاء الطلب.');
        return;
      }
      setNotice(parsed.data?.message || 'تم إلغاء الطلب.');
      setSelectedOrder(null);
      await loadSubscription();
    } finally {
      setBusyAction(null);
    }
  };

  if (!user) {
    return (
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center space-y-5">
        <div className="w-12 h-12 rounded-2xl glass-panel mx-auto flex items-center justify-center">
          <CreditCard className="w-6 h-6 text-sky-400" />
        </div>
        <h1 className="font-display text-2xl font-bold text-white">إدارة الاشتراك والطلبات</h1>
        <p className="text-sm text-slate-300/85 max-w-md mx-auto leading-7">
          سجّل الدخول لعرض باقتك الحالية، تواريخ البداية والانتهاء، إشعارات التفعيل، وسجل طلبات الاشتراك.
        </p>
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => onOpenAuth('login')}
            className="px-5 py-2.5 rounded-xl neon-btn-primary font-semibold text-sm"
          >
            تسجيل الدخول
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'pricing' })}
            className="px-5 py-2.5 rounded-xl neon-btn-glass text-slate-100 text-sm"
          >
            استعراض الباقات
          </button>
        </div>
      </main>
    );
  }

  const effectiveTier = data?.effectiveTier || user.planTier || 'free';
  const sub = data?.subscription || null;
  const badge = subStatusMeta(sub?.status, effectiveTier);

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            اشتراكي وإشعارات الباقة
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            تابع حالة اشتراكك الحالية، تواريخ الصلاحية، الحدود اليومية، إشعارات الإدارة، وطلبات الدفع اليدوي.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void loadSubscription();
              void refreshProfile();
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl neon-btn-glass text-xs text-slate-200"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>تحديث</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'pricing' })}
            className="px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold"
          >
            الباقات والترقية
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl bg-rose-500/10 border border-rose-400/35 p-4 flex items-start gap-3 text-xs sm:text-sm text-rose-100">
          <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/35 p-4 flex items-start gap-3 text-xs sm:text-sm text-emerald-100">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {loading ? (
        <div className="py-16 flex items-center justify-center gap-2 text-slate-400 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
          <span>جارٍ تحميل بيانات الاشتراك...</span>
        </div>
      ) : (
        <>
          {/* Current Subscription Card + Notifications Inbox */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Active Subscription Overview */}
            <div className="lg:col-span-7 rounded-2xl glass-card p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-400">الباقة الفعّالة حالياً على الخادم</div>
                  <h2 className="font-display text-2xl font-extrabold text-white mt-1 flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-sky-400" />
                    <span>{data?.plan?.nameAr || effectiveTier.toUpperCase()}</span>
                  </h2>
                </div>
                <span className={`px-3 py-1 rounded-lg text-xs font-semibold border ${badge.cls}`}>
                  {badge.label}
                </span>
              </div>

              {sub?.source === 'GIVEAWAY' && (
                <div className="rounded-xl border border-amber-400/40 bg-gradient-to-l from-amber-500/15 via-violet-500/10 to-sky-500/10 p-3.5 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold">
                    جائزة مسابقة DABERHA AI MEGA GIVEAWAY 2026 — اشتراك ULTRA مجاني لمدة 6 أشهر (0$)
                  </div>
                  <span className="rounded-md border border-amber-400/40 bg-amber-400/20 px-2 py-0.5 font-mono text-[10px] font-black text-amber-200">
                    SOURCE: GIVEAWAY
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-white/10 text-xs">
                <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-3">
                  <div className="text-slate-400 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-sky-400" />
                    <span>تاريخ البداية</span>
                  </div>
                  <div className="text-white font-semibold mt-1 tabular-nums">
                    {sub ? formatDateAr(sub.startsAt) : 'دائم'}
                  </div>
                </div>
                <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-3">
                  <div className="text-slate-400 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-violet-400" />
                    <span>تاريخ الانتهاء</span>
                  </div>
                  <div className="text-white font-semibold mt-1 tabular-nums">
                    {sub ? formatDateAr(sub.expiresAt) : 'بلا انتهاء'}
                  </div>
                </div>
                <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-3">
                  <div className="text-slate-400">الاستخدام اليوم</div>
                  <div className="font-mono text-sky-300 font-bold mt-1 tabular-nums" dir="ltr">
                    {data?.quota.usedToday ?? 0} / {data?.quota.dailyLimit ?? 25}
                  </div>
                </div>
                <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-3">
                  <div className="text-slate-400">الأيام المتبقية</div>
                  <div className="text-emerald-300 font-bold mt-1 tabular-nums">
                    {sub && sub.status === 'active' ? `${sub.remainingDays} يوماً` : '—'}
                  </div>
                </div>
              </div>

              {/* Active Real Limits */}
              <div className="grid grid-cols-3 gap-3 text-xs pt-2 border-t border-white/10">
                <div>
                  <span className="text-slate-400 block">حد الصور اليومي</span>
                  <span className="text-white font-semibold tabular-nums">
                    {data?.entitlements.allowImageGeneration
                      ? `${data?.quota.imageLimitDaily ?? 5} / يوم`
                      : 'غير مشمول'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">حد المشاريع</span>
                  <span className="text-white font-semibold tabular-nums">
                    حتى {data?.quota.maxProjects ?? 15} مشروع
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Project Master</span>
                  <span className="font-semibold text-white">
                    {data?.entitlements.allowProjectMaster ? 'مفعّل' : 'غير مشمول'}
                  </span>
                </div>
              </div>
            </div>

            {/* Notifications Panel */}
            <div className="lg:col-span-5 rounded-2xl glass-panel p-5 flex flex-col justify-between space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-sky-400" />
                  <h2 className="font-display text-sm font-bold text-white">إشعارات الاشتراك</h2>
                  {(data?.unreadNotificationCount ?? 0) > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-sky-500 text-white text-[10px] font-bold tabular-nums">
                      {data?.unreadNotificationCount}
                    </span>
                  )}
                </div>
                {(data?.unreadNotificationCount ?? 0) > 0 && (
                  <button
                    type="button"
                    disabled={busyAction === 'read-all'}
                    onClick={() => void handleMarkAllRead()}
                    className="text-[11px] text-sky-300 hover:text-white font-medium"
                  >
                    تحديد الكل كمقروء
                  </button>
                )}
              </div>

              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {!data?.notifications.length ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    لا توجد إشعارات اشتراك حتى الآن. ستظهر هنا إشعارات الموافقة والتفعيل والتجديد فور صدورها.
                  </div>
                ) : (
                  data.notifications.map((notif) => (
                    <div
                      key={notif.id}
                      className={`rounded-xl p-3 border text-xs space-y-1 ${
                        notif.isRead
                          ? 'bg-[#070A14]/50 border-white/[0.07] text-slate-300'
                          : 'bg-sky-500/10 border-sky-400/30 text-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="font-semibold">{notif.titleAr}</strong>
                        <span className="text-[10px] text-slate-400 font-mono shrink-0">
                          {formatDateAr(notif.createdAt)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300/90 leading-5">{notif.bodyAr}</p>
                      {notif.metadata?.startsAt && notif.metadata?.expiresAt && (
                        <div className="text-[10px] font-mono text-sky-300 pt-0.5">
                          {formatDateAr(notif.metadata.startsAt)} ← {formatDateAr(notif.metadata.expiresAt)}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Selected Order Inspection Panel */}
          {selectedOrder && (
            <section className="rounded-2xl glass-card border-sky-400/40 p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-sky-400" />
                  <h3 className="font-display text-base font-bold text-white">
                    الطلب{' '}
                    <span dir="ltr" className="font-mono text-sky-300">
                      {selectedOrder.orderCode}
                    </span>
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${orderBadgeClass(
                      selectedOrder.status
                    )}`}
                  >
                    {ORDER_STATUS_META[selectedOrder.status]?.labelAr || selectedOrder.status}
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

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-4 space-y-3">
                  <div className="font-semibold text-white">رسالة التواصل مع {selectedOrder.tiktokHandle}</div>
                  <div className="rounded-lg bg-black/40 border border-white/10 p-3 whitespace-pre-wrap leading-6 text-slate-200">
                    {selectedOrder.copyMessageAr}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void copyText('selMsg', selectedOrder.copyMessageAr)}
                      className="px-3.5 py-2 rounded-xl neon-btn-glass text-white font-semibold inline-flex items-center gap-1.5"
                    >
                      {copiedId === 'selMsg' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-sky-300" />
                      )}
                      <span>{copiedId === 'selMsg' ? 'تم النسخ' : 'نسخ الرسالة'}</span>
                    </button>
                    <a
                      href={selectedOrder.tiktokProfileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-2 rounded-xl neon-btn-primary font-semibold inline-flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>فتح TikTok {selectedOrder.tiktokHandle}</span>
                    </a>
                  </div>
                </div>

                <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-4 space-y-2.5">
                  <div className="font-semibold text-white">معلومات التحويل عبر الأمانات</div>
                  {selectedOrder.transferInstructions ? (
                    <div className="space-y-2">
                      <div>
                        <span className="text-slate-400">رقم/رمز التحويل: </span>
                        <strong className="font-mono text-sky-300" dir="ltr">
                          {selectedOrder.transferInstructions.transferCode}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400">اسم المستلم: </span>
                        <strong className="text-white">
                          {selectedOrder.transferInstructions.recipientName}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400">المبلغ المطلوب: </span>
                        <strong className="font-mono text-emerald-300" dir="ltr">
                          ${selectedOrder.transferInstructions.amountUsd} USD
                        </strong>
                      </div>
                      <p className="text-slate-300 whitespace-pre-wrap leading-6 pt-1 border-t border-white/10">
                        {selectedOrder.transferInstructions.instructions}
                      </p>
                    </div>
                  ) : (
                    <p className="text-slate-400 leading-6">
                      {selectedOrder.status === 'approved'
                        ? 'تمت الموافقة على هذا الطلب وتفعيل الاشتراك بنجاح.'
                        : selectedOrder.status === 'rejected'
                        ? `تم رفض الطلب. السبب: ${selectedOrder.rejectionReason || 'غير محدد'}`
                        : 'تواصل عبر TikTok الرسمي لإتمام التحويل وتأكيد الطلب.'}
                    </p>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Manual Subscription Orders History */}
          <section className="rounded-2xl glass-panel p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-sky-400" />
                <h2 className="font-display text-lg font-bold text-white">سجل طلبات الاشتراك</h2>
              </div>
              <span className="text-xs text-slate-400 tabular-nums">
                {data?.orders.length ?? 0} طلب
              </span>
            </div>

            {!data?.orders.length ? (
              <div className="py-10 text-center text-sm text-slate-400 space-y-2">
                <p>لا توجد طلبات اشتراك مسجّلة على حسابك حتى الآن.</p>
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'pricing' })}
                  className="px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold"
                >
                  استعراض الباقات والاشتراك الآن
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="pb-3 font-medium">رقم الطلب</th>
                      <th className="pb-3 font-medium">الباقة</th>
                      <th className="pb-3 font-medium">المدة</th>
                      <th className="pb-3 font-medium">المبلغ</th>
                      <th className="pb-3 font-medium">الحالة</th>
                      <th className="pb-3 font-medium">التاريخ</th>
                      <th className="pb-3 font-medium">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {data.orders.map((ord) => (
                      <tr key={ord.id} className="text-slate-200">
                        <td className="py-3 font-mono text-[11px] text-sky-300" dir="ltr">
                          {ord.orderCode}
                        </td>
                        <td className="py-3 font-semibold">{ord.planNameSnapshot}</td>
                        <td className="py-3">{ord.durationLabel}</td>
                        <td className="py-3 font-mono tabular-nums" dir="ltr">
                          ${ord.amountUsd} USD
                        </td>
                        <td className="py-3">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${orderBadgeClass(
                              ord.status
                            )}`}
                          >
                            {ORDER_STATUS_META[ord.status]?.labelAr || ord.status}
                          </span>
                          {ord.rejectionReason && (
                            <div className="text-[11px] text-rose-300 mt-1 max-w-xs">
                              السبب: {ord.rejectionReason}
                            </div>
                          )}
                        </td>
                        <td className="py-3 font-mono tabular-nums text-slate-400">
                          {formatDateAr(ord.createdAt)}
                        </td>
                        <td className="py-3">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedOrder(ord)}
                              className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-400/30 text-sky-300 hover:bg-sky-500/25 text-[11px] font-medium"
                            >
                              التفاصيل
                            </button>
                            {(ord.status === 'pending' || ord.status === 'awaiting_payment') && (
                              <button
                                type="button"
                                disabled={busyAction === `cancel:${ord.orderCode}`}
                                onClick={() => void handleCancelOrder(ord.orderCode)}
                                className="px-2 py-1 rounded-lg border border-rose-400/30 text-rose-300 hover:bg-rose-500/15 text-[11px] inline-flex items-center gap-1"
                              >
                                <XCircle className="w-3 h-3" />
                                <span>إلغاء</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
