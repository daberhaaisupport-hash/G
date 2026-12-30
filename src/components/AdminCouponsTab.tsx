import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  History,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { parseJsonResponse } from '../utils/safeJson';

interface AdminCouponRow {
  id: number;
  code: string;
  name: string;
  discountType: 'percentage' | 'fixed';
  discountValue: string;
  discountCurrency: string;
  applicablePlans: string[];
  startsAt: string | null;
  expiresAt: string | null;
  maxTotalUses: number | null;
  usedCount: number;
  maxUsesPerUser: number;
  singleUse: boolean;
  scope: 'public' | 'user';
  assignedUserId: number | null;
  assignedUserEmail: string | null;
  minPurchaseUsdCents: number;
  minPurchaseDisplayAmount: string;
  minPurchaseCurrency: string;
  isActive: boolean;
  stackableWithOtherOffers: boolean;
  status: 'active' | 'disabled' | 'expired' | 'scheduled' | 'exhausted' | 'deleted';
  createdByAdminEmail: string | null;
  createdAt: string;
  updatedAt: string;
}

interface AdminCouponStats {
  summary: {
    totalCoupons: number;
    activeCoupons: number;
    disabledCoupons: number;
    expiredCoupons: number;
    scheduledCoupons: number;
    exhaustedCoupons: number;
    totalRedemptions: number;
    totalDiscountUsdCents: number;
    totalRevenueAfterDiscountUsdCents: number;
    uniqueUsersCount: number;
  };
  topCoupons: Array<{
    couponId: number;
    couponCode: string;
    usesCount: number;
    totalDiscountUsdCents: number;
  }>;
  latestRedemptions: Array<{
    id: number;
    couponCode: string;
    userName: string;
    userEmail: string;
    planName: string;
    tierKey: string;
    durationPreset: string;
    originalUsdCents: number;
    discountUsdCents: number;
    finalUsdCents: number;
    status: string;
    paymentReference: string;
    createdAt: string;
  }>;
}

interface CouponRedemptionRow {
  id: number;
  couponId: number;
  couponCode: string;
  couponName: string;
  userName: string;
  userEmail: string;
  tierKey: string;
  planName: string;
  durationPreset: string;
  originalUsdCents: number;
  discountUsdCents: number;
  finalUsdCents: number;
  displayCurrency: string;
  originalDisplayAmount: string;
  discountDisplayAmount: string;
  finalDisplayAmount: string;
  status: string;
  paymentReference: string;
  createdAt: string;
}

interface CouponAuditLogRow {
  id: number;
  couponId: number | null;
  couponCode: string | null;
  actorEmail: string | null;
  actorRole: string;
  action: string;
  summary: string;
  ipAddress: string | null;
  createdAt: string;
}

interface CurrencyOption {
  code: string;
  nameAr: string;
  nameEn: string;
  symbol: string;
}

interface CouponFormState {
  code: string;
  name: string;
  discountType: 'percentage' | 'fixed';
  discountValue: string;
  discountCurrency: string;
  applicablePlans: string[];
  startsAt: string;
  expiresAt: string;
  maxTotalUses: string;
  maxUsesPerUser: string;
  singleUse: boolean;
  scope: 'public' | 'user';
  assignedUserEmail: string;
  minPurchaseAmount: string;
  minPurchaseCurrency: string;
  isActive: boolean;
  stackableWithOtherOffers: boolean;
}

const DEFAULT_FORM: CouponFormState = {
  code: '',
  name: '',
  discountType: 'percentage',
  discountValue: '20',
  discountCurrency: 'USD',
  applicablePlans: ['all'],
  startsAt: '',
  expiresAt: '',
  maxTotalUses: '',
  maxUsesPerUser: '1',
  singleUse: false,
  scope: 'public',
  assignedUserEmail: '',
  minPurchaseAmount: '0',
  minPurchaseCurrency: 'USD',
  isActive: true,
  stackableWithOtherOffers: false,
};

function toDateTimeLocalValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatUsd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toISOString().replace('T', ' ').slice(0, 16);
}

export function AdminCouponsTab() {
  const { apiFetch } = useAuth();
  const { locale } = useI18n();
  const isAr = locale === 'ar';

  const [subTab, setSubTab] = useState<'coupons' | 'redemptions' | 'audit'>('coupons');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [stats, setStats] = useState<AdminCouponStats | null>(null);
  const [couponsList, setCouponsList] = useState<AdminCouponRow[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyOption[]>([
    { code: 'USD', nameAr: 'دولار أمريكي', nameEn: 'US Dollar', symbol: '$' },
    { code: 'IQD', nameAr: 'دينار عراقي', nameEn: 'Iraqi Dinar', symbol: 'IQD' },
    { code: 'SAR', nameAr: 'ريال سعودي', nameEn: 'Saudi Riyal', symbol: 'SAR' },
    { code: 'AED', nameAr: 'درهم إماراتي', nameEn: 'UAE Dirham', symbol: 'AED' },
  ]);
  const [redemptions, setRedemptions] = useState<CouponRedemptionRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<CouponAuditLogRow[]>([]);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [redemptionSearch, setRedemptionSearch] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCouponId, setEditingCouponId] = useState<number | null>(null);
  const [form, setForm] = useState<CouponFormState>(DEFAULT_FORM);
  const [savingForm, setSavingForm] = useState(false);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Delete confirmation & actions
  const [confirmDeleteCoupon, setConfirmDeleteCoupon] = useState<AdminCouponRow | null>(null);
  const [busyCouponId, setBusyCouponId] = useState<number | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsRes, listRes, redRes, auditRes] = await Promise.all([
        apiFetch('/api/coupons/admin/stats'),
        apiFetch(
          `/api/coupons/admin/list?search=${encodeURIComponent(searchQuery)}&status=${encodeURIComponent(statusFilter)}`
        ),
        apiFetch(
          `/api/coupons/admin/redemptions?search=${encodeURIComponent(redemptionSearch)}`
        ),
        apiFetch('/api/coupons/admin/audit-logs?limit=100'),
      ]);

      const [statsP, listP, redP, auditP] = await Promise.all([
        parseJsonResponse<AdminCouponStats>(statsRes),
        parseJsonResponse<{ coupons?: AdminCouponRow[]; currencies?: CurrencyOption[] }>(listRes),
        parseJsonResponse<{ redemptions?: CouponRedemptionRow[] }>(redRes),
        parseJsonResponse<{ logs?: CouponAuditLogRow[] }>(auditRes),
      ]);

      if (statsP.ok && statsP.data) setStats(statsP.data);
      if (listP.ok && listP.data) {
        setCouponsList(listP.data.coupons || []);
        if (listP.data.currencies && listP.data.currencies.length > 0) {
          setCurrencies(listP.data.currencies);
        }
      }
      if (redP.ok && redP.data) setRedemptions(redP.data.redemptions || []);
      if (auditP.ok && auditP.data) setAuditLogs(auditP.data.logs || []);
    } catch {
      setError(isAr ? 'تعذّر تحميل بيانات أكواد الخصم.' : 'Failed to load coupon data.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, isAr, redemptionSearch, searchQuery, statusFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openCreateModal = () => {
    setEditingCouponId(null);
    setForm(DEFAULT_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (coupon: AdminCouponRow) => {
    setEditingCouponId(coupon.id);
    setForm({
      code: coupon.code,
      name: coupon.name,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      discountCurrency: coupon.discountCurrency || 'USD',
      applicablePlans: coupon.applicablePlans.length > 0 ? coupon.applicablePlans : ['all'],
      startsAt: toDateTimeLocalValue(coupon.startsAt),
      expiresAt: toDateTimeLocalValue(coupon.expiresAt),
      maxTotalUses: coupon.maxTotalUses !== null ? String(coupon.maxTotalUses) : '',
      maxUsesPerUser: String(coupon.maxUsesPerUser || 1),
      singleUse: coupon.singleUse,
      scope: coupon.scope,
      assignedUserEmail: coupon.assignedUserEmail || '',
      minPurchaseAmount: coupon.minPurchaseDisplayAmount || '0',
      minPurchaseCurrency: coupon.minPurchaseCurrency || 'USD',
      isActive: coupon.isActive,
      stackableWithOtherOffers: coupon.stackableWithOtherOffers,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleGenerateRandomCode = async () => {
    setGeneratingCode(true);
    setFormError(null);
    try {
      const res = await apiFetch('/api/coupons/admin/generate-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefix: 'DAB' }),
      });
      const parsed = await parseJsonResponse<{ code?: string; error?: string }>(res);
      if (parsed.ok && parsed.data?.code) {
        setForm((prev) => ({ ...prev, code: parsed.data!.code! }));
      } else {
        setFormError(parsed.errorAr || (isAr ? 'تعذّر توليد الكود.' : 'Failed to generate code.'));
      }
    } catch {
      setFormError(isAr ? 'تعذّر الاتصال بالخادم.' : 'Network error.');
    } finally {
      setGeneratingCode(false);
    }
  };

  const togglePlanSelection = (planKey: string) => {
    setForm((prev) => {
      if (planKey === 'all') {
        return { ...prev, applicablePlans: ['all'] };
      }
      const withoutAll = prev.applicablePlans.filter((p) => p !== 'all');
      const exists = withoutAll.includes(planKey);
      const next = exists
        ? withoutAll.filter((p) => p !== planKey)
        : [...withoutAll, planKey];
      if (next.length === 0 || next.length === 3) {
        return { ...prev, applicablePlans: ['all'] };
      }
      return { ...prev, applicablePlans: next };
    });
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingForm(true);
    setFormError(null);
    setNotice(null);

    try {
      const payload = {
        code: form.code.trim().toUpperCase(),
        name: form.name.trim() || form.code.trim().toUpperCase(),
        discountType: form.discountType,
        discountValue: form.discountValue,
        discountCurrency: form.discountType === 'fixed' ? form.discountCurrency : 'USD',
        applicablePlans: form.applicablePlans,
        startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null,
        expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
        maxTotalUses: form.maxTotalUses.trim() === '' ? null : Number(form.maxTotalUses),
        maxUsesPerUser: form.singleUse ? 1 : Number(form.maxUsesPerUser || 1),
        singleUse: form.singleUse,
        scope: form.scope,
        assignedUserEmail: form.scope === 'user' ? form.assignedUserEmail.trim() : null,
        minPurchaseAmount: form.minPurchaseAmount || '0',
        minPurchaseCurrency: form.minPurchaseCurrency || 'USD',
        isActive: form.isActive,
        stackableWithOtherOffers: form.stackableWithOtherOffers,
      };

      const url = editingCouponId
        ? `/api/coupons/admin/${editingCouponId}`
        : '/api/coupons/admin/create';
      const method = editingCouponId ? 'PATCH' : 'POST';

      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const parsed = await parseJsonResponse<{ message?: string; error?: string; errorEn?: string }>(res);
      if (!parsed.ok) {
        setFormError(
          (isAr ? parsed.errorAr : parsed.data?.errorEn || parsed.errorAr) ||
            (isAr ? 'تعذّر حفظ كود الخصم.' : 'Failed to save coupon.')
        );
        return;
      }

      setModalOpen(false);
      setNotice(
        parsed.data?.message ||
          (isAr ? 'تم حفظ كود الخصم بنجاح.' : 'Coupon saved successfully.')
      );
      await loadAll();
    } catch {
      setFormError(isAr ? 'تعذّر الاتصال بالخادم.' : 'Network error.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleToggleActive = async (coupon: AdminCouponRow) => {
    setBusyCouponId(coupon.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/coupons/admin/${coupon.id}/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !coupon.isActive }),
      });
      const parsed = await parseJsonResponse<{ message?: string; error?: string }>(res);
      if (!parsed.ok) {
        setError(parsed.errorAr || (isAr ? 'تعذّر تغيير الحالة.' : 'Failed to toggle coupon.'));
        return;
      }
      setNotice(parsed.data?.message || (isAr ? 'تم تحديث حالة الكود.' : 'Coupon status updated.'));
      await loadAll();
    } catch {
      setError(isAr ? 'تعذّر الاتصال بالخادم.' : 'Network error.');
    } finally {
      setBusyCouponId(null);
    }
  };

  const handleSoftDelete = async (coupon: AdminCouponRow) => {
    setBusyCouponId(coupon.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/coupons/admin/${coupon.id}`, {
        method: 'DELETE',
      });
      const parsed = await parseJsonResponse<{ message?: string; error?: string }>(res);
      if (!parsed.ok) {
        setError(parsed.errorAr || (isAr ? 'تعذّر حذف الكود.' : 'Failed to delete coupon.'));
        return;
      }
      setConfirmDeleteCoupon(null);
      setNotice(
        parsed.data?.message ||
          (isAr
            ? 'تم حذف الكود من اللوحة مع الاحتفاظ بالسجل المالي.'
            : 'Coupon archived cleanly while preserving financial logs.')
      );
      await loadAll();
    } catch {
      setError(isAr ? 'تعذّر الاتصال بالخادم.' : 'Network error.');
    } finally {
      setBusyCouponId(null);
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 1800);
    } catch {
      setError(isAr ? 'تعذّر نسخ الكود.' : 'Unable to copy code.');
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    setError(null);
    try {
      const res = await apiFetch('/api/coupons/admin/export-csv');
      if (!res.ok) {
        setError(isAr ? 'تعذّر تصدير تقرير CSV.' : 'Failed to export CSV report.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `daberha-coupons-report-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice(
        isAr
          ? 'تم تصدير تقرير أكواد الخصم بصيغة CSV بنجاح.'
          : 'Coupons CSV report downloaded successfully.'
      );
      void loadAll();
    } catch {
      setError(isAr ? 'تعذّر تصدير الملف.' : 'Export failed.');
    } finally {
      setExportingCsv(false);
    }
  };

  const statusMeta = (status: AdminCouponRow['status']) => {
    switch (status) {
      case 'active':
        return { labelAr: 'نشط', labelEn: 'Active', cls: 'text-emerald-400' };
      case 'disabled':
        return { labelAr: 'معطّل', labelEn: 'Disabled', cls: 'text-slate-400' };
      case 'expired':
        return { labelAr: 'منتهي الصلاحية', labelEn: 'Expired', cls: 'text-rose-400' };
      case 'scheduled':
        return { labelAr: 'مجدول', labelEn: 'Scheduled', cls: 'text-amber-300' };
      case 'exhausted':
        return { labelAr: 'مكتمل الاستخدام', labelEn: 'Exhausted', cls: 'text-amber-400' };
      default:
        return { labelAr: 'محذوف', labelEn: 'Archived', cls: 'text-slate-500' };
    }
  };

  return (
    <section
      data-testid="admin-coupons-panel"
      className="space-y-6"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-sky-500/12 border border-sky-400/30">
            <Tag className="w-5 h-5 text-sky-400" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-white tracking-tight">
              DABERHA COUPONS
            </h2>
            <p className="text-xs text-slate-400">
              {isAr
                ? 'نظام إدارة أكواد الخصم، سجل الاستخدام المالي، والتحليلات المرتبطة بـ DABERHA WALLET'
                : 'Discount code governance, financial redemption ledger, and DABERHA WALLET analytics'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="admin-coupons-create-btn"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{isAr ? 'إنشاء كود خصم' : 'Create Coupon'}</span>
          </button>
          <button
            type="button"
            data-testid="admin-coupons-export-csv-btn"
            disabled={exportingCsv}
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {exportingCsv ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5 text-sky-400" />
            )}
            <span>{isAr ? 'تصدير CSV' : 'Export CSV'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            aria-label={isAr ? 'تحديث بيانات أكواد الخصم' : 'Refresh coupons'}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 hover:text-white text-xs cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isAr ? 'تحديث' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Feedback banners */}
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

      {/* Analytics KPI Strip (Single-Elevation, Tabular Numerals, Zero Pills) */}
      <div
        data-testid="admin-coupons-stats-grid"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3"
      >
        {[
          {
            label: isAr ? 'إجمالي الأكواد' : 'Total Coupons',
            value: stats?.summary.totalCoupons ?? 0,
            accent: 'text-white',
          },
          {
            label: isAr ? 'الأكواد النشطة' : 'Active',
            value: stats?.summary.activeCoupons ?? 0,
            accent: 'text-emerald-400',
          },
          {
            label: isAr ? 'الأكواد المعطلة' : 'Disabled',
            value: stats?.summary.disabledCoupons ?? 0,
            accent: 'text-slate-300',
          },
          {
            label: isAr ? 'منتهية الصلاحية' : 'Expired',
            value: stats?.summary.expiredCoupons ?? 0,
            accent: 'text-rose-400',
          },
          {
            label: isAr ? 'مرات الاستخدام' : 'Redemptions',
            value: stats?.summary.totalRedemptions ?? 0,
            accent: 'text-sky-400',
          },
          {
            label: isAr ? 'إجمالي الخصومات' : 'Total Discount',
            value: formatUsd(stats?.summary.totalDiscountUsdCents ?? 0),
            accent: 'text-emerald-300',
            ltr: true,
          },
          {
            label: isAr ? 'المستفيدون' : 'Unique Users',
            value: stats?.summary.uniqueUsersCount ?? 0,
            accent: 'text-sky-300',
          },
        ].map((item, idx) => (
          <div
            key={idx}
            className="rounded-xl bg-[#0A1122] border border-white/10 p-3.5 space-y-1"
          >
            <div className="text-[11px] text-slate-400 truncate">{item.label}</div>
            <div
              dir={item.ltr ? 'ltr' : undefined}
              className={`font-mono text-xl font-bold tabular-nums ${item.accent}`}
            >
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {/* Top Coupons & Latest Redemptions Insights */}
      {stats && (stats.topCoupons.length > 0 || stats.latestRedemptions.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl bg-[#0A1122] border border-white/10 p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <h3 className="font-display font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-sky-400" />
                <span>{isAr ? 'أكثر الأكواد استخداماً' : 'Top Used Coupons'}</span>
              </h3>
              <span className="text-slate-400">{isAr ? 'أعلى 5' : 'Top 5'}</span>
            </div>
            {stats.topCoupons.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">
                {isAr ? 'لا توجد استخدامات مسجلة بعد.' : 'No redemptions recorded yet.'}
              </p>
            ) : (
              <div className="divide-y divide-white/[0.06] text-xs">
                {stats.topCoupons.map((tc) => (
                  <div
                    key={tc.couponId}
                    className="py-2 flex items-center justify-between gap-2"
                  >
                    <span className="font-mono font-bold text-sky-300" dir="ltr">
                      {tc.couponCode}
                    </span>
                    <div className="flex items-center gap-4 tabular-nums">
                      <span className="text-slate-300">
                        {tc.usesCount} {isAr ? 'استخدام' : 'uses'}
                      </span>
                      <span className="font-mono text-emerald-400 font-semibold" dir="ltr">
                        -{formatUsd(tc.totalDiscountUsdCents)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-[#0A1122] border border-white/10 p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <h3 className="font-display font-bold text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-sky-400" />
                <span>{isAr ? 'أحدث عمليات الاستخدام' : 'Latest Redemptions'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setSubTab('redemptions')}
                className="text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
              >
                {isAr ? 'عرض السجل الكامل' : 'View Full Log'}
              </button>
            </div>
            <div className="divide-y divide-white/[0.06] text-xs">
              {stats.latestRedemptions.slice(0, 5).map((r) => (
                <div
                  key={r.id}
                  className="py-2 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-sky-300 me-2" dir="ltr">
                      {r.couponCode}
                    </span>
                    <span className="text-slate-300 truncate">{r.userEmail}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums text-[11px]" dir="ltr">
                    <span className="text-emerald-400">-{formatUsd(r.discountUsdCents)}</span>
                    <span className="text-white font-semibold">{formatUsd(r.finalUsdCents)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div className="inline-flex items-center gap-1.5" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'coupons'}
            data-testid="admin-coupons-subtab-list"
            onClick={() => setSubTab('coupons')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'coupons'
                ? 'bg-sky-500/20 border border-sky-400/40 text-sky-200'
                : 'border border-white/10 text-slate-300 hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            {isAr ? `أكواد الخصم (${couponsList.length})` : `Coupons (${couponsList.length})`}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'redemptions'}
            data-testid="admin-coupons-subtab-redemptions"
            onClick={() => setSubTab('redemptions')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'redemptions'
                ? 'bg-sky-500/20 border border-sky-400/40 text-sky-200'
                : 'border border-white/10 text-slate-300 hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            {isAr ? `سجل الاستخدام (${redemptions.length})` : `Usage Log (${redemptions.length})`}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'audit'}
            data-testid="admin-coupons-subtab-audit"
            onClick={() => setSubTab('audit')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              subTab === 'audit'
                ? 'bg-sky-500/20 border border-sky-400/40 text-sky-200'
                : 'border border-white/10 text-slate-300 hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>{isAr ? `سجل التدقيق (${auditLogs.length})` : `Audit Logs (${auditLogs.length})`}</span>
          </button>
        </div>

        {/* Contextual Search & Filter */}
        {subTab === 'coupons' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isAr ? 'بحث بالكود أو الاسم أو الإيميل...' : 'Search code, name, or email...'}
                aria-label={isAr ? 'بحث في أكواد الخصم' : 'Search coupons'}
                className="ps-8 pe-3 py-2 rounded-xl bg-[#0A1122] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400 w-56"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label={isAr ? 'تصفية حسب الحالة' : 'Filter by status'}
              className="px-3 py-2 rounded-xl bg-[#0A1122] border border-white/15 text-xs text-slate-200 focus:outline-none focus:border-sky-400"
            >
              <option value="all">{isAr ? 'كل الحالات' : 'All Statuses'}</option>
              <option value="active">{isAr ? 'نشط' : 'Active'}</option>
              <option value="disabled">{isAr ? 'معطّل' : 'Disabled'}</option>
              <option value="expired">{isAr ? 'منتهي الصلاحية' : 'Expired'}</option>
              <option value="scheduled">{isAr ? 'مجدول' : 'Scheduled'}</option>
              <option value="exhausted">{isAr ? 'مكتمل الاستخدام' : 'Exhausted'}</option>
            </select>
          </div>
        )}

        {subTab === 'redemptions' && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="text"
              value={redemptionSearch}
              onChange={(e) => setRedemptionSearch(e.target.value)}
              placeholder={isAr ? 'بحث بالكود أو الإيميل أو المرجع...' : 'Search code, email, reference...'}
              aria-label={isAr ? 'بحث في سجل الاستخدام' : 'Search redemptions'}
              className="ps-8 pe-3 py-2 rounded-xl bg-[#0A1122] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400 w-64"
            />
          </div>
        )}
      </div>

      {/* TAB 1: COUPONS TABLE */}
      {subTab === 'coupons' && (
        <div className="rounded-xl bg-[#0A1122] border border-white/10 overflow-hidden">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-slate-400 text-xs">
              <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
              <span>{isAr ? 'جارٍ تحميل أكواد الخصم...' : 'Loading coupons...'}</span>
            </div>
          ) : couponsList.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-3">
              <Tag className="w-8 h-8 text-slate-600 mx-auto" />
              <div className="text-sm font-semibold text-white">
                {isAr ? 'لا توجد أكواد خصم مطابقة حالياً' : 'No coupons found'}
              </div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {isAr
                  ? 'أنشئ أول كود خصم بنسبة مئوية أو مبلغ ثابت وحدد الباقات المشمولة وحدود الاستخدام.'
                  : 'Create your first percentage or fixed discount coupon with plan eligibility and usage limits.'}
              </p>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{isAr ? 'إنشاء أول كود خصم' : 'Create First Coupon'}</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400 bg-white/[0.02]">
                    <th className="py-3 px-4 font-medium">{isAr ? 'الكود والاسم' : 'Code & Name'}</th>
                    <th className="py-3 px-3 font-medium">{isAr ? 'قيمة الخصم' : 'Discount'}</th>
                    <th className="py-3 px-3 font-medium">{isAr ? 'الباقات والنطاق' : 'Plans & Scope'}</th>
                    <th className="py-3 px-3 font-medium">{isAr ? 'الاستخدام' : 'Usage'}</th>
                    <th className="py-3 px-3 font-medium">{isAr ? 'الصلاحية' : 'Validity'}</th>
                    <th className="py-3 px-3 font-medium">{isAr ? 'الحالة' : 'Status'}</th>
                    <th className="py-3 px-4 font-medium text-end">{isAr ? 'إجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {couponsList.map((c) => {
                    const meta = statusMeta(c.status);
                    const isBusy = busyCouponId === c.id;
                    return (
                      <tr
                        key={c.id}
                        data-testid={`admin-coupon-row-${c.code}`}
                        className="hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <span
                              className="font-mono font-bold text-sky-300 text-xs tracking-wide"
                              dir="ltr"
                            >
                              {c.code}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyCode(c.code)}
                              aria-label={`${isAr ? 'نسخ الكود' : 'Copy code'} ${c.code}`}
                              className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                            >
                              {copiedCode === c.code ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 truncate max-w-[200px]">
                            {c.name}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums">
                          <div className="text-white font-bold" dir="ltr">
                            {c.discountType === 'percentage'
                              ? `${c.discountValue}%`
                              : `${c.discountValue} ${c.discountCurrency}`}
                          </div>
                          {c.minPurchaseUsdCents > 0 && (
                            <div className="text-[11px] text-slate-400" dir="ltr">
                              min {c.minPurchaseDisplayAmount} {c.minPurchaseCurrency}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-mono text-[11px] text-slate-200 uppercase" dir="ltr">
                            {c.applicablePlans.join(' · ')}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {c.scope === 'user'
                              ? `${isAr ? 'مخصّص:' : 'User:'} ${c.assignedUserEmail || '—'}`
                              : isAr
                                ? 'عام لجميع المستخدمين'
                                : 'Public (All Users)'}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums">
                          <div className="text-white font-semibold" dir="ltr">
                            {c.usedCount} / {c.maxTotalUses ?? '∞'}
                          </div>
                          <div className="text-[11px] text-slate-400 font-sans">
                            {c.singleUse
                              ? isAr
                                ? 'مرة واحدة لكل مستخدم'
                                : 'Single-use'
                              : isAr
                                ? `حد ${c.maxUsesPerUser} لكل مستخدم`
                                : `${c.maxUsesPerUser} / user`}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-[11px] text-slate-300 tabular-nums">
                          <div className="font-mono" dir="ltr">
                            {c.startsAt ? formatShortDate(c.startsAt) : isAr ? 'فوري' : 'Now'}
                          </div>
                          <div className="text-slate-400 font-mono" dir="ltr">
                            → {c.expiresAt ? formatShortDate(c.expiresAt) : isAr ? 'بدون انتهاء' : 'No expiry'}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <span className={`font-semibold text-xs ${meta.cls}`}>
                            {isAr ? meta.labelAr : meta.labelEn}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToggleActive(c)}
                              aria-label={`${c.isActive ? 'Disable' : 'Enable'} ${c.code}`}
                              title={c.isActive ? (isAr ? 'تعطيل الكود' : 'Disable') : (isAr ? 'تفعيل الكود' : 'Enable')}
                              className={`p-1.5 rounded-lg border text-xs transition-colors cursor-pointer disabled:opacity-50 ${
                                c.isActive
                                  ? 'border-amber-400/30 text-amber-300 hover:bg-amber-500/15'
                                  : 'border-emerald-400/30 text-emerald-300 hover:bg-emerald-500/15'
                              }`}
                            >
                              <Power className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openEditModal(c)}
                              aria-label={`Edit ${c.code}`}
                              title={isAr ? 'تعديل' : 'Edit'}
                              className="p-1.5 rounded-lg border border-white/15 text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteCoupon(c)}
                              aria-label={`Delete ${c.code}`}
                              title={isAr ? 'حذف ناعم' : 'Soft Delete'}
                              className="p-1.5 rounded-lg border border-rose-400/30 text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: REDEMPTIONS USAGE LOG */}
      {subTab === 'redemptions' && (
        <div className="rounded-xl bg-[#0A1122] border border-white/10 overflow-hidden">
          {redemptions.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-slate-400">
              {isAr
                ? 'لا توجد عمليات استخدام مسجلة لأكواد الخصم حتى الآن.'
                : 'No coupon redemptions have been recorded yet.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400 bg-white/[0.02]">
                    <th className="py-3 px-4 font-medium">{isAr ? 'الكود' : 'Code'}</th>
                    <th className="py-3 px-3 font-medium">{isAr ? 'المستخدم' : 'User'}</th>
                    <th className="py-3 px-3 font-medium">{isAr ? 'الباقة' : 'Plan'}</th>
                    <th className="py-3 px-3 font-medium">{isAr ? 'الأصلي' : 'Original'}</th>
                    <th className="py-3 px-3 font-medium">{isAr ? 'الخصم' : 'Discount'}</th>
                    <th className="py-3 px-3 font-medium">{isAr ? 'النهائي المدفوع' : 'Final Paid'}</th>
                    <th className="py-3 px-3 font-medium">{isAr ? 'الحالة' : 'Status'}</th>
                    <th className="py-3 px-3 font-medium">{isAr ? 'المرجع' : 'Reference'}</th>
                    <th className="py-3 px-4 font-medium">{isAr ? 'التاريخ' : 'Date'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {redemptions.map((r) => (
                    <tr key={r.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4 font-mono font-bold text-sky-300" dir="ltr">
                        {r.couponCode}
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-white font-medium">{r.userName}</div>
                        <div className="text-[11px] text-slate-400" dir="ltr">
                          {r.userEmail}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-slate-200 font-medium">{r.planName}</div>
                        <div className="text-[11px] text-slate-400 font-mono uppercase" dir="ltr">
                          {r.tierKey} · {r.durationPreset}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-300" dir="ltr">
                        {formatUsd(r.originalUsdCents)}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-emerald-400 font-semibold" dir="ltr">
                        -{formatUsd(r.discountUsdCents)}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-white font-bold" dir="ltr">
                        {formatUsd(r.finalUsdCents)}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`font-semibold ${
                            r.status === 'succeeded'
                              ? 'text-emerald-400'
                              : r.status === 'reversed'
                                ? 'text-amber-400'
                                : 'text-rose-400'
                          }`}
                        >
                          {r.status === 'succeeded'
                            ? isAr
                              ? 'ناجحة'
                              : 'Succeeded'
                            : r.status}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-400" dir="ltr">
                        {r.paymentReference}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-400 tabular-nums" dir="ltr">
                        {formatShortDate(r.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: AUDIT LOGS */}
      {subTab === 'audit' && (
        <div className="rounded-xl bg-[#0A1122] border border-white/10 overflow-hidden">
          {auditLogs.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-slate-400">
              {isAr ? 'لا توجد سجلات تدقيق بعد.' : 'No audit logs yet.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400 bg-white/[0.02]">
                    <th className="py-3 px-4 font-medium">{isAr ? 'التاريخ' : 'Timestamp'}</th>
                    <th className="py-3 px-3 font-medium">{isAr ? 'الإجراء' : 'Action'}</th>
                    <th className="py-3 px-3 font-medium">{isAr ? 'الكود' : 'Code'}</th>
                    <th className="py-3 px-3 font-medium">{isAr ? 'المنفّذ' : 'Actor'}</th>
                    <th className="py-3 px-4 font-medium">{isAr ? 'التفاصيل' : 'Summary'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-400 tabular-nums whitespace-nowrap" dir="ltr">
                        {formatShortDate(log.createdAt)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-sky-300 uppercase" dir="ltr">
                        {log.action}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-white" dir="ltr">
                        {log.couponCode || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300" dir="ltr">
                        {log.actorEmail || log.actorRole}
                      </td>
                      <td className="py-2.5 px-4 text-slate-200">{log.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* CREATE / EDIT COUPON MODAL */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={editingCouponId ? 'Edit Coupon' : 'Create Coupon'}
        >
          <div className="w-full max-w-2xl rounded-2xl bg-[#0B1325] border border-white/15 shadow-2xl overflow-hidden my-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-sky-400" />
                <span>
                  {editingCouponId
                    ? isAr
                      ? 'تعديل كود الخصم'
                      : 'Edit Coupon'
                    : isAr
                      ? 'إنشاء كود خصم جديد'
                      : 'Create New Coupon'}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label={isAr ? 'إغلاق' : 'Close'}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCoupon} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto text-xs">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/35 text-rose-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Code + Random Generator */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="coupon-form-code" className="block text-slate-300 font-semibold">
                    {isAr ? 'كود الخصم *' : 'Coupon Code *'}
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="coupon-form-code"
                      type="text"
                      required
                      dir="ltr"
                      value={form.code}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, code: e.target.value.toUpperCase() }))
                      }
                      placeholder="WELCOME20"
                      className="flex-1 px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 font-mono text-white uppercase focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="button"
                      disabled={generatingCode}
                      data-testid="coupon-form-generate-btn"
                      onClick={() => void handleGenerateRandomCode()}
                      className="px-3 py-2 rounded-xl border border-sky-400/35 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      {generatingCode ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isAr ? (
                        'توليد تلقائي'
                      ) : (
                        'Generate'
                      )}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="coupon-form-name" className="block text-slate-300 font-semibold">
                    {isAr ? 'اسم / وصف الكود' : 'Coupon Name / Label'}
                  </label>
                  <input
                    id="coupon-form-name"
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder={isAr ? 'مثال: خصم الإطلاق 20%' : 'e.g. Launch 20% Off'}
                    className="w-full px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-white focus:outline-none focus:border-sky-400"
                  />
                </div>
              </div>

              {/* Discount Type, Value & Currency */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="coupon-form-type" className="block text-slate-300 font-semibold">
                    {isAr ? 'نوع الخصم *' : 'Discount Type *'}
                  </label>
                  <select
                    id="coupon-form-type"
                    value={form.discountType}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        discountType: e.target.value === 'fixed' ? 'fixed' : 'percentage',
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-white focus:outline-none focus:border-sky-400"
                  >
                    <option value="percentage">{isAr ? 'نسبة مئوية (%)' : 'Percentage (%)'}</option>
                    <option value="fixed">{isAr ? 'مبلغ ثابت' : 'Fixed Amount'}</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="coupon-form-value" className="block text-slate-300 font-semibold">
                    {form.discountType === 'percentage'
                      ? isAr
                        ? 'نسبة الخصم (1–100%) *'
                        : 'Discount % (1–100) *'
                      : isAr
                        ? 'قيمة الخصم الثابتة *'
                        : 'Fixed Discount Amount *'}
                  </label>
                  <input
                    id="coupon-form-value"
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={form.discountType === 'percentage' ? 100 : 100000000}
                    required
                    dir="ltr"
                    value={form.discountValue}
                    onChange={(e) => setForm((prev) => ({ ...prev, discountValue: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 font-mono text-white focus:outline-none focus:border-sky-400"
                  />
                </div>

                {form.discountType === 'fixed' && (
                  <div className="space-y-1.5">
                    <label htmlFor="coupon-form-currency" className="block text-slate-300 font-semibold">
                      {isAr ? 'عملة الخصم' : 'Discount Currency'}
                    </label>
                    <select
                      id="coupon-form-currency"
                      value={form.discountCurrency}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, discountCurrency: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-white focus:outline-none focus:border-sky-400"
                    >
                      {currencies.map((cur) => (
                        <option key={cur.code} value={cur.code}>
                          {cur.code} — {isAr ? cur.nameAr : cur.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Eligible Plans */}
              <div className="space-y-1.5">
                <div className="text-slate-300 font-semibold">
                  {isAr ? 'الباقات المشمولة بالكود' : 'Eligible Subscription Plans'}
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'all', label: isAr ? 'الكل (Basic + Pro + Ultra)' : 'All Plans' },
                    { id: 'basic', label: 'Basic' },
                    { id: 'pro', label: 'Pro' },
                    { id: 'ultra', label: 'Ultra' },
                  ].map((plan) => {
                    const selected = form.applicablePlans.includes(plan.id);
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => togglePlanSelection(plan.id)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          selected
                            ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                            : 'bg-[#070B16] border-white/15 text-slate-400 hover:text-white'
                        }`}
                      >
                        {plan.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Validity Dates */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="coupon-form-starts" className="block text-slate-300 font-semibold">
                    {isAr ? 'تاريخ البداية (اختياري)' : 'Start Date (Optional)'}
                  </label>
                  <input
                    id="coupon-form-starts"
                    type="datetime-local"
                    dir="ltr"
                    value={form.startsAt}
                    onChange={(e) => setForm((prev) => ({ ...prev, startsAt: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-white font-mono focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="coupon-form-expires" className="block text-slate-300 font-semibold">
                    {isAr ? 'تاريخ الانتهاء (اختياري)' : 'Expiry Date (Optional)'}
                  </label>
                  <input
                    id="coupon-form-expires"
                    type="datetime-local"
                    dir="ltr"
                    value={form.expiresAt}
                    onChange={(e) => setForm((prev) => ({ ...prev, expiresAt: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-white font-mono focus:outline-none focus:border-sky-400"
                  />
                </div>
              </div>

              {/* Usage Limits */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="coupon-form-max-total" className="block text-slate-300 font-semibold">
                    {isAr ? 'الحد الأقصى العام (فارغ = مفتوح)' : 'Max Total Uses (Blank = Unlimited)'}
                  </label>
                  <input
                    id="coupon-form-max-total"
                    type="number"
                    min="1"
                    dir="ltr"
                    value={form.maxTotalUses}
                    onChange={(e) => setForm((prev) => ({ ...prev, maxTotalUses: e.target.value }))}
                    placeholder="∞"
                    className="w-full px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-white font-mono focus:outline-none focus:border-sky-400"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="coupon-form-max-user" className="block text-slate-300 font-semibold">
                    {isAr ? 'الحد لكل مستخدم' : 'Max Uses Per User'}
                  </label>
                  <input
                    id="coupon-form-max-user"
                    type="number"
                    min="1"
                    disabled={form.singleUse}
                    dir="ltr"
                    value={form.singleUse ? '1' : form.maxUsesPerUser}
                    onChange={(e) => setForm((prev) => ({ ...prev, maxUsesPerUser: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-white font-mono focus:outline-none focus:border-sky-400 disabled:opacity-50"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="coupon-form-min-purchase" className="block text-slate-300 font-semibold">
                    {isAr ? 'الحد الأدنى للشراء (USD)' : 'Min Purchase (USD)'}
                  </label>
                  <input
                    id="coupon-form-min-purchase"
                    type="number"
                    step="0.01"
                    min="0"
                    dir="ltr"
                    value={form.minPurchaseAmount}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, minPurchaseAmount: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-white font-mono focus:outline-none focus:border-sky-400"
                  />
                </div>
              </div>

              {/* Scope (Public vs Specific User) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="coupon-form-scope" className="block text-slate-300 font-semibold">
                    {isAr ? 'نطاق الكود' : 'Coupon Scope'}
                  </label>
                  <select
                    id="coupon-form-scope"
                    value={form.scope}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        scope: e.target.value === 'user' ? 'user' : 'public',
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-white focus:outline-none focus:border-sky-400"
                  >
                    <option value="public">{isAr ? 'عام لجميع المستخدمين' : 'Public (All Users)'}</option>
                    <option value="user">{isAr ? 'مخصّص لمستخدم محدد' : 'Targeted to Specific User'}</option>
                  </select>
                </div>

                {form.scope === 'user' && (
                  <div className="space-y-1.5">
                    <label htmlFor="coupon-form-user-email" className="block text-slate-300 font-semibold">
                      {isAr ? 'البريد الإلكتروني للمستخدم *' : 'Assigned User Email *'}
                    </label>
                    <input
                      id="coupon-form-user-email"
                      type="email"
                      required
                      dir="ltr"
                      value={form.assignedUserEmail}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, assignedUserEmail: e.target.value }))
                      }
                      placeholder="user@example.com"
                      className="w-full px-3 py-2 rounded-xl bg-[#070B16] border border-white/15 text-white font-mono focus:outline-none focus:border-sky-400"
                    />
                  </div>
                )}
              </div>

              {/* Checkboxes */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#070B16] border border-white/10 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                    className="accent-sky-400"
                  />
                  <span className="text-slate-200">{isAr ? 'مفعّل فوراً' : 'Active immediately'}</span>
                </label>

                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#070B16] border border-white/10 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.singleUse}
                    onChange={(e) => setForm((prev) => ({ ...prev, singleUse: e.target.checked }))}
                    className="accent-sky-400"
                  />
                  <span className="text-slate-200">{isAr ? 'استخدام مرة واحدة' : 'Single-use per user'}</span>
                </label>

                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#070B16] border border-white/10 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.stackableWithOtherOffers}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, stackableWithOtherOffers: e.target.checked }))
                    }
                    className="accent-sky-400"
                  />
                  <span className="text-slate-200">
                    {isAr ? 'قابل للدمج مع العروض' : 'Stackable with offers'}
                  </span>
                </label>
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-white/15 text-slate-300 hover:text-white cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  data-testid="coupon-form-submit-btn"
                  className="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {savingForm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {editingCouponId
                      ? isAr
                        ? 'حفظ التعديلات'
                        : 'Save Changes'
                      : isAr
                        ? 'إنشاء الكود'
                        : 'Create Coupon'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SOFT DELETE CONFIRMATION MODAL */}
      {confirmDeleteCoupon && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Soft Delete Coupon"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#0B1325] border border-rose-500/30 p-5 space-y-4">
            <div className="flex items-start gap-3">
              <Trash2 className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-white">
                  {isAr ? 'تأكيد حذف كود الخصم' : 'Confirm Coupon Archive'}
                </h3>
                <p className="text-xs text-slate-300 leading-5">
                  {isAr
                    ? `سيتم إيقاف وإخفاء الكود ${confirmDeleteCoupon.code} من لوحة الإدارة ومنع استخدامه مستقبلاً، مع الاحتفاظ الكامل بجميع سجلات الاستخدام المالية السابقة.`
                    : `Coupon ${confirmDeleteCoupon.code} will be disabled and removed from active management while strictly preserving all historical financial redemption records.`}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteCoupon(null)}
                className="px-4 py-2 rounded-xl border border-white/15 text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={busyCouponId === confirmDeleteCoupon.id}
                data-testid="confirm-soft-delete-coupon-btn"
                onClick={() => void handleSoftDelete(confirmDeleteCoupon)}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {busyCouponId === confirmDeleteCoupon.id && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>{isAr ? 'تأكيد الحذف الناعم' : 'Confirm Archive'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
