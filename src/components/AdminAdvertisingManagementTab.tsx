import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Globe,
  Layers,
  Link2,
  Loader2,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Tv,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSmartLink } from '../context/SmartLinkContext';
import { parseJsonResponse } from '../utils/safeJson';
import {
  validateSmartLinkUrl,
  type SmartLinkConfig,
  type SmartLinkEligiblePageMeta,
  type SmartLinkInteractionRecord,
  type SmartLinkPageKey,
} from '../utils/smartLinkPolicy';
import { AdminExtendedAdUnitsPanel } from './AdminExtendedAdUnitsPanel';
import { AdminMonetizationTab } from './AdminMonetizationTab';

interface AdminSmartLinkOverview {
  config: SmartLinkConfig;
  status: 'active' | 'disabled' | 'emergency_disabled' | 'invalid_url';
  eligiblePageOptions: SmartLinkEligiblePageMeta[];
  hardBlockedPrefixes: string[];
  analytics: {
    totalLegitimateClicks: number;
    duplicateClicksBlocked: number;
    todayClicks: number;
    thisMonthClicks: number;
    clicksByPage: Record<SmartLinkPageKey, number>;
    dailySeries: Array<{ date: string; clicks: number; duplicatesBlocked: number }>;
    monthlySeries: Array<{ month: string; clicks: number; duplicatesBlocked: number }>;
    recentInteractions: SmartLinkInteractionRecord[];
    lastClickAt: string | null;
    updatedAt: string;
    verifiedPaidConversions: null;
    confirmedRevenueUsd: null;
    revenueVerificationNoticeAr: string;
    revenueVerificationNoticeEn: string;
  };
}

export const AdminAdvertisingManagementTab: React.FC = () => {
  const [providerTab, setProviderTab] = useState<'extended' | 'smartlink' | 'adsterra'>('extended');

  return (
    <div className="space-y-5" data-testid="admin-advertising-management-tab">
      {/* Top Advertising Management Provider Switcher (All 3 Providers Completely Independent) */}
      <div className="rounded-2xl glass-panel border border-sky-400/20 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-sky-400" />
            <span>إدارة الإعلانات (Advertising Management)</span>
          </h2>
          <p className="text-xs text-slate-400">
            إدارة مستقلة لكل شبكة ووحدة إعلانية على حدة — تفعيل أو تعديل أي وحدة لا يؤثر على الوحدات الأخرى أو على محادثات وأدوات الذكاء الاصطناعي.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[#071124] border border-sky-400/20">
          <button
            type="button"
            onClick={() => setProviderTab('extended')}
            data-testid="ad-provider-tab-extended"
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
              providerTab === 'extended'
                ? 'bg-cyan-500/20 text-cyan-100 border border-cyan-400/40'
                : 'text-slate-300 hover:text-white border border-transparent'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-cyan-300" />
            <span>الشبكة والوحدات الجديدة (4)</span>
          </button>

          <button
            type="button"
            onClick={() => setProviderTab('smartlink')}
            data-testid="ad-provider-tab-smartlink"
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
              providerTab === 'smartlink'
                ? 'bg-sky-500/20 text-sky-100 border border-sky-400/40'
                : 'text-slate-300 hover:text-white border border-transparent'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 text-sky-300" />
            <span>Smart Link #1 (asiafilm)</span>
          </button>

          <button
            type="button"
            onClick={() => setProviderTab('adsterra')}
            data-testid="ad-provider-tab-adsterra"
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
              providerTab === 'adsterra'
                ? 'bg-sky-500/20 text-sky-100 border border-sky-400/40'
                : 'text-slate-300 hover:text-white border border-transparent'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-emerald-300" />
            <span>Adsterra Ads (مستقل)</span>
          </button>
        </div>
      </div>

      {providerTab === 'extended' ? (
        <AdminExtendedAdUnitsPanel />
      ) : providerTab === 'smartlink' ? (
        <SmartLinkAdminPanel />
      ) : (
        <AdminMonetizationTab />
      )}
    </div>
  );
};

const SmartLinkAdminPanel: React.FC = () => {
  const { apiFetch } = useAuth();
  const { refreshSmartLinkConfig } = useSmartLink();

  const [overview, setOverview] = useState<AdminSmartLinkOverview | null>(null);
  const [draft, setDraft] = useState<SmartLinkConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [emergencyBusy, setEmergencyBusy] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/smartlink/admin/overview');
      const parsed = await parseJsonResponse<AdminSmartLinkOverview & { error?: string }>(res);
      if (!parsed.ok || !parsed.data || !parsed.data.config) {
        setError(parsed.data?.error || 'تعذر تحميل إعدادات وإحصاءات Smart Link.');
        return;
      }
      setOverview(parsed.data);
      setDraft(parsed.data.config);
    } catch {
      setError('فشل الاتصال بالخادم أثناء جلب بيانات Smart Link.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const urlValidation = draft ? validateSmartLinkUrl(draft.smartLinkUrl) : { valid: true, normalized: '' };

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      const res = await apiFetch('/api/smartlink/admin/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: draft.enabled,
          emergencyDisabled: draft.emergencyDisabled,
          smartLinkUrl: draft.smartLinkUrl,
          eligiblePages: draft.eligiblePages,
          cooldownMinutes: draft.cooldownMinutes,
          maxClicksPerSession: draft.maxClicksPerSession,
          hideForPaidPlans: draft.hideForPaidPlans,
          allowOnAndroidTv: draft.allowOnAndroidTv,
          titleAr: draft.titleAr,
          titleEn: draft.titleEn,
          descriptionAr: draft.descriptionAr,
          descriptionEn: draft.descriptionEn,
          ctaLabelAr: draft.ctaLabelAr,
          ctaLabelEn: draft.ctaLabelEn,
        }),
      });
      const parsed = await parseJsonResponse<AdminSmartLinkOverview & { error?: string }>(res);
      if (!parsed.ok || !parsed.data || !parsed.data.config) {
        setError(parsed.data?.error || 'تعذر حفظ إعدادات Smart Link.');
        return;
      }
      setOverview(parsed.data);
      setDraft(parsed.data.config);
      setNotice('تم حفظ إعدادات Smart Link وتطبيقها بأمان.');
      await refreshSmartLinkConfig();
    } catch {
      setError('حدث خطأ في الشبكة أثناء حفظ إعدادات Smart Link.');
    } finally {
      setSaving(false);
    }
  };

  const handleEmergencyDisable = async () => {
    setEmergencyBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/smartlink/admin/emergency-disable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Admin triggered emergency kill switch from Advertising Management' }),
      });
      const parsed = await parseJsonResponse<AdminSmartLinkOverview & { error?: string }>(res);
      if (!parsed.ok || !parsed.data || !parsed.data.config) {
        setError(parsed.data?.error || 'تعذر تنفيذ الإيقاف الطارئ.');
        return;
      }
      setOverview(parsed.data);
      setDraft(parsed.data.config);
      setNotice('تم تفعيل الإيقاف الطارئ الفوري — تم تعطيل Smart Link في جميع أنحاء المنصة.');
      await refreshSmartLinkConfig();
    } catch {
      setError('فشل الاتصال بالخادم أثناء تنفيذ الإيقاف الطارئ.');
    } finally {
      setEmergencyBusy(false);
    }
  };

  const handleResetAnalytics = async () => {
    setResetting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/smartlink/admin/reset-analytics', { method: 'POST' });
      const parsed = await parseJsonResponse<AdminSmartLinkOverview & { error?: string }>(res);
      if (!parsed.ok || !parsed.data || !parsed.data.config) {
        setError(parsed.data?.error || 'تعذر تصفير الإحصاءات.');
        return;
      }
      setOverview(parsed.data);
      setNotice('تم تصفير عدادات النقرات المسجّلة بنجاح.');
    } catch {
      setError('فشل الاتصال بالخادم أثناء تصفير الإحصاءات.');
    } finally {
      setResetting(false);
    }
  };

  const toggleEligiblePage = (key: SmartLinkPageKey) => {
    if (!draft) return;
    const exists = draft.eligiblePages.includes(key);
    const nextPages = exists
      ? draft.eligiblePages.filter((p) => p !== key)
      : [...draft.eligiblePages, key];
    setDraft({ ...draft, eligiblePages: nextPages });
  };

  if (loading) {
    return (
      <div className="py-14 flex items-center justify-center gap-2 text-slate-400 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
        <span>جارٍ تحميل وحدة إدارة Smart Link...</span>
      </div>
    );
  }

  if (!overview || !draft) {
    return (
      <div className="rounded-2xl glass-panel border border-rose-500/30 p-5 text-sm text-rose-200 flex items-center justify-between gap-3">
        <span>{error || 'تعذر تحميل بيانات Smart Link.'}</span>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="px-3 py-1.5 rounded-xl neon-btn-glass text-xs text-white cursor-pointer"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const statusMeta =
    overview.status === 'active'
      ? {
          label: 'مُفعّل ونشط (Active)',
          tone: 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200',
        }
      : overview.status === 'emergency_disabled'
        ? {
            label: 'إيقاف طارئ نشط (Emergency Disabled)',
            tone: 'bg-rose-500/15 border-rose-400/40 text-rose-200',
          }
        : overview.status === 'invalid_url'
          ? {
              label: 'رابط غير صالح (Invalid URL)',
              tone: 'bg-amber-500/15 border-amber-400/40 text-amber-200',
            }
          : {
              label: 'معطّل افتراضياً (Disabled)',
              tone: 'bg-slate-700/40 border-slate-500/35 text-slate-200',
            };

  return (
    <div className="space-y-6" data-testid="admin-smartlink-panel">
      {/* Alerts */}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-200 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/35 text-emerald-200 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Status + Emergency Kill Switch Header */}
      <div className="rounded-2xl glass-panel border border-sky-400/20 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="font-display text-base font-bold text-white">
              حالة تكامل Smart Link المستقل
            </h3>
            <span
              data-testid="smartlink-status-badge"
              className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${statusMeta.tone}`}
            >
              {statusMeta.label}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            آخر تحديث: {overview.config.updatedBy ? `${overview.config.updatedBy} · ` : ''}
            {overview.config.updatedAt === new Date(0).toISOString()
              ? 'الإعداد الافتراضي (معطّل حتى التفعيل اليدوي)'
              : new Date(overview.config.updatedAt).toLocaleString('ar-IQ')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>تحديث</span>
          </button>

          <button
            type="button"
            disabled={emergencyBusy}
            onClick={() => void handleEmergencyDisable()}
            data-testid="smartlink-emergency-disable-btn"
            className="px-3.5 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/50 text-rose-100 text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-50 cursor-pointer"
          >
            {emergencyBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <AlertOctagon className="w-3.5 h-3.5 text-rose-300" />
            )}
            <span>إيقاف طارئ فوري (Emergency Disable)</span>
          </button>

          <button
            type="button"
            disabled={saving || !urlValidation.valid}
            onClick={() => void handleSave()}
            data-testid="smartlink-save-config-btn"
            className="px-4 py-2 rounded-xl neon-btn-primary text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>حفظ الإعدادات</span>
          </button>
        </div>
      </div>

      {/* Configuration Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Activation, URL Validation & Frequency */}
        <div className="lg:col-span-7 space-y-5">
          <div className="rounded-2xl glass-panel border border-sky-400/15 p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <SlidersHorizontal className="w-4 h-4 text-sky-400" />
              <span>التفعيل والرابط الإعلاني وتكرار الظهور</span>
            </div>

            {/* Emergency Lock Banner (if active) */}
            {draft.emergencyDisabled && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-rose-200 space-y-0.5">
                  <div className="font-bold">قفل الإيقاف الطارئ مُفعّل حالياً</div>
                  <div className="text-rose-200/80">
                    لا يمكن إعادة تشغيل Smart Link قبل رفع قفل الإيقاف الطارئ وحفظ الإعدادات.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDraft({ ...draft, emergencyDisabled: false })}
                  className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs font-semibold text-rose-100 cursor-pointer"
                >
                  رفع قفل الإيقاف الطارئ
                </button>
              </div>
            )}

            {/* Independent Enable / Disable Toggle */}
            <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#071124] border border-sky-400/15 cursor-pointer">
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-white">
                  تفعيل مزوّد Smart Link (مستقل عن Adsterra)
                </div>
                <div className="text-xs text-slate-400">
                  معطّل افتراضياً. عند التفعيل يظهر فقط كبطاقة شريك إعلاني واضحة في الصفحات المؤهلة المختارة دون أي تحويل تلقائي.
                </div>
              </div>
              <input
                type="checkbox"
                checked={draft.enabled}
                disabled={draft.emergencyDisabled}
                onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
                data-testid="smartlink-enable-toggle"
                className="w-5 h-5 accent-sky-400 rounded cursor-pointer disabled:opacity-40"
              />
            </label>

            {/* Smart Link URL Input with Security Validation */}
            <div className="space-y-1.5">
              <label htmlFor="smartlink-url-input" className="block text-xs font-semibold text-slate-200">
                رابط Smart Link الإعلاني (HTTPS فقط — خاضع للتحقق الأمني)
              </label>
              <input
                id="smartlink-url-input"
                type="url"
                dir="ltr"
                value={draft.smartLinkUrl}
                onChange={(e) => setDraft({ ...draft, smartLinkUrl: e.target.value })}
                placeholder="https://example.com/..."
                data-testid="smartlink-url-input"
                className={`w-full px-3.5 py-2.5 rounded-xl bg-[#071124] border text-sm text-white font-mono focus:outline-none ${
                  urlValidation.valid
                    ? 'border-sky-400/25 focus:border-sky-400'
                    : 'border-rose-500/60 focus:border-rose-400'
                }`}
              />
              {urlValidation.valid ? (
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-300">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>رابط HTTPS صالح وخالٍ من السكربتات الضارة أو العناوين المحلية.</span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] text-rose-300">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>{urlValidation.reason}</span>
                </div>
              )}
            </div>

            {/* Frequency & Device Rules */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div className="space-y-1.5">
                <label htmlFor="smartlink-cooldown" className="block text-xs font-medium text-slate-300">
                  فترة التهدئة بين النقرات (بالدقائق)
                </label>
                <input
                  id="smartlink-cooldown"
                  type="number"
                  min={0}
                  max={1440}
                  value={draft.cooldownMinutes}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      cooldownMinutes: Math.max(0, Math.min(1440, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-sm text-white tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="smartlink-max-session" className="block text-xs font-medium text-slate-300">
                  الحد الأقصى للنقرات لكل جلسة (1–20)
                </label>
                <input
                  id="smartlink-max-session"
                  type="number"
                  min={1}
                  max={20}
                  value={draft.maxClicksPerSession}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      maxClicksPerSession: Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-sm text-white tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#071124] border border-sky-400/15 text-xs text-slate-200 cursor-pointer">
                <span>إخفاء للمشتركين بالخطط المدفوعة (Pro/Ultra)</span>
                <input
                  type="checkbox"
                  checked={draft.hideForPaidPlans}
                  onChange={(e) => setDraft({ ...draft, hideForPaidPlans: e.target.checked })}
                  className="w-4 h-4 accent-sky-400"
                />
              </label>

              <label className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#071124] border border-sky-400/15 text-xs text-slate-200 cursor-pointer">
                <span className="inline-flex items-center gap-1.5">
                  <Tv className="w-3.5 h-3.5 text-sky-400" />
                  <span>السماح بالعرض على Android TV</span>
                </span>
                <input
                  type="checkbox"
                  checked={draft.allowOnAndroidTv}
                  onChange={(e) => setDraft({ ...draft, allowOnAndroidTv: e.target.checked })}
                  className="w-4 h-4 accent-sky-400"
                />
              </label>
            </div>
          </div>

          {/* Honest Promotional Card Copy */}
          <div className="rounded-2xl glass-panel border border-sky-400/15 p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Globe className="w-4 h-4 text-sky-400" />
              <span>نص البطاقة الترويجية الواضحة (عربي / إنجليزي)</span>
            </div>
            <p className="text-[11px] text-slate-400">
              يتم وسم البطاقة تلقائياً بشارة «إعلان مموّل · شريك إعلاني» ولا يُسمح بأزرار تنزيل مضللة أو كود HTML.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-300 mb-1">العنوان (العربية)</label>
                <input
                  type="text"
                  maxLength={90}
                  value={draft.titleAr}
                  onChange={(e) => setDraft({ ...draft, titleAr: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-300 mb-1">Title (English)</label>
                <input
                  type="text"
                  dir="ltr"
                  maxLength={90}
                  value={draft.titleEn}
                  onChange={(e) => setDraft({ ...draft, titleEn: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-300 mb-1">الوصف (العربية)</label>
                <textarea
                  rows={2}
                  maxLength={220}
                  value={draft.descriptionAr}
                  onChange={(e) => setDraft({ ...draft, descriptionAr: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-300 mb-1">Description (English)</label>
                <textarea
                  rows={2}
                  dir="ltr"
                  maxLength={220}
                  value={draft.descriptionEn}
                  onChange={(e) => setDraft({ ...draft, descriptionEn: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-300 mb-1">نص الزر (العربية)</label>
                <input
                  type="text"
                  maxLength={48}
                  value={draft.ctaLabelAr}
                  onChange={(e) => setDraft({ ...draft, ctaLabelAr: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-300 mb-1">CTA Button (English)</label>
                <input
                  type="text"
                  dir="ltr"
                  maxLength={48}
                  value={draft.ctaLabelEn}
                  onChange={(e) => setDraft({ ...draft, ctaLabelEn: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-xs text-white"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right: Eligible Pages & Hard-Blocked Security Guard */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-2xl glass-panel border border-sky-400/15 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-white">الصفحات المؤهلة للعرض (غير الحساسة)</span>
              <span className="text-[11px] font-mono text-sky-300">
                {draft.eligiblePages.length} / {overview.eligiblePageOptions.length}
              </span>
            </div>
            <div className="space-y-2">
              {overview.eligiblePageOptions.map((pageOpt) => {
                const checked = draft.eligiblePages.includes(pageOpt.key);
                return (
                  <label
                    key={pageOpt.key}
                    className={`flex items-start gap-3 p-3 rounded-xl border transition cursor-pointer ${
                      checked
                        ? 'bg-sky-500/10 border-sky-400/35'
                        : 'bg-[#071124] border-white/10 hover:border-sky-400/25'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleEligiblePage(pageOpt.key)}
                      className="mt-0.5 w-4 h-4 accent-sky-400 shrink-0"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-semibold text-white">{pageOpt.labelAr}</div>
                      <div className="text-[11px] text-slate-400 leading-relaxed">
                        {pageOpt.descriptionAr}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl bg-emerald-500/[0.06] border border-emerald-400/25 p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-200">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>مسارات محمية ومستثناة إجبارياً (لا يظهر فيها Smart Link أبداً)</span>
            </div>
            <p className="text-[11px] text-slate-300/90 leading-relaxed">
              محادثة الذكاء الاصطناعي، جميع أدوات AI، مركز API Center، تسجيل الدخول والإنشاء وOTP، الاشتراكات والدفع، لوحة المستخدم، الدعم الفني، وصفحة التنزيل، ولوحة الإدارة.
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1" dir="ltr">
              {overview.hardBlockedPrefixes.slice(0, 14).map((p) => (
                <span
                  key={p}
                  className="px-2 py-0.5 rounded-md bg-[#060E22] border border-emerald-400/20 text-[10px] font-mono text-emerald-200/90"
                >
                  {p}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* =================================================================
          ADVERTISING ANALYTICS SECTION (HONEST CLICK TRACKING)
         ================================================================= */}
      <div className="rounded-2xl glass-panel border border-sky-400/20 p-5 space-y-5" data-testid="smartlink-analytics-section">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
              <MousePointerClick className="w-4 h-4 text-sky-400" />
              <span>تحليلات Smart Link (النقرات والتفاعلات المشروعة)</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              إحصاءات النقرات المسجّلة بدون جمع بيانات شخصية — مع منع النقرات المكررة تلقائياً.
            </p>
          </div>

          <button
            type="button"
            disabled={resetting}
            onClick={() => void handleResetAnalytics()}
            className="px-3 py-1.5 rounded-xl neon-btn-glass text-xs text-slate-300 hover:text-white inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            {resetting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
            <span>تصفير عدادات النقرات</span>
          </button>
        </div>

        {/* Strict Honesty Disclaimer Banner */}
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-100/95 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-bold">تنبيه شفافية مهم: تمييز النقرات عن الأرباح المؤكدة</div>
            <p className="text-amber-100/85 leading-relaxed">
              {overview.analytics.revenueVerificationNoticeAr}
            </p>
          </div>
        </div>

        {/* KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-xl bg-[#071124] border border-sky-400/15 p-4">
            <div className="text-[11px] text-slate-400">إجمالي النقرات المشروعة</div>
            <div className="font-display text-2xl font-bold text-white mt-1 tabular-nums">
              {overview.analytics.totalLegitimateClicks}
            </div>
          </div>
          <div className="rounded-xl bg-[#071124] border border-sky-400/15 p-4">
            <div className="text-[11px] text-slate-400">نقرات اليوم</div>
            <div className="font-display text-2xl font-bold text-sky-300 mt-1 tabular-nums">
              {overview.analytics.todayClicks}
            </div>
          </div>
          <div className="rounded-xl bg-[#071124] border border-sky-400/15 p-4">
            <div className="text-[11px] text-slate-400">نقرات هذا الشهر</div>
            <div className="font-display text-2xl font-bold text-cyan-300 mt-1 tabular-nums">
              {overview.analytics.thisMonthClicks}
            </div>
          </div>
          <div className="rounded-xl bg-[#071124] border border-sky-400/15 p-4">
            <div className="text-[11px] text-slate-400">نقرات مكررة تم حجبها</div>
            <div className="font-display text-2xl font-bold text-emerald-300 mt-1 tabular-nums">
              {overview.analytics.duplicateClicksBlocked}
            </div>
          </div>
          <div className="rounded-xl bg-[#071124] border border-amber-400/25 p-4 col-span-2 lg:col-span-1">
            <div className="text-[11px] text-amber-200/90">التحويلات المدفوعة / الأرباح</div>
            <div className="text-xs font-bold text-amber-300 mt-2">
              غير مؤكدة محلياً
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">تُراجع من لوحة مزوّد الإعلان فقط</div>
          </div>
        </div>

        {/* Clicks by Page + Daily/Monthly Stats */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Clicks by Page */}
          <div className="rounded-xl bg-[#071124] border border-sky-400/15 p-4 space-y-3">
            <div className="text-xs font-bold text-white">النقرات حسب الصفحة</div>
            <div className="space-y-2.5">
              {overview.eligiblePageOptions.map((opt) => {
                const count = overview.analytics.clicksByPage[opt.key] || 0;
                const pct =
                  overview.analytics.totalLegitimateClicks > 0
                    ? Math.round((count / overview.analytics.totalLegitimateClicks) * 100)
                    : 0;
                return (
                  <div key={opt.key} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-300 truncate">{opt.labelAr}</span>
                      <span className="font-mono text-sky-300 tabular-nums shrink-0">{count}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-400"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Daily Stats */}
          <div className="rounded-xl bg-[#071124] border border-sky-400/15 p-4 space-y-3">
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-sky-400" />
              <span>الإحصاءات اليومية</span>
            </div>
            {overview.analytics.dailySeries.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">لا توجد نقرات يومية مسجّلة بعد.</p>
            ) : (
              <div className="max-h-48 overflow-y-auto divide-y divide-white/5 text-xs">
                {overview.analytics.dailySeries.slice(0, 14).map((row) => (
                  <div key={row.date} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-slate-300">{row.date}</span>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="text-sky-300 font-semibold">{row.clicks} نقرة</span>
                      {row.duplicatesBlocked > 0 && (
                        <span className="text-[10px] text-slate-400">({row.duplicatesBlocked} مكرر)</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Monthly Stats */}
          <div className="rounded-xl bg-[#071124] border border-sky-400/15 p-4 space-y-3">
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <BarChart3 className="w-3.5 h-3.5 text-cyan-400" />
              <span>الإحصاءات الشهرية</span>
            </div>
            {overview.analytics.monthlySeries.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">لا توجد إحصاءات شهرية مسجّلة بعد.</p>
            ) : (
              <div className="max-h-48 overflow-y-auto divide-y divide-white/5 text-xs">
                {overview.analytics.monthlySeries.map((row) => (
                  <div key={row.month} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-slate-300">{row.month}</span>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="text-cyan-300 font-semibold">{row.clicks} نقرة</span>
                      {row.duplicatesBlocked > 0 && (
                        <span className="text-[10px] text-slate-400">({row.duplicatesBlocked} مكرر)</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Recent Interactions Log (Anonymized, Zero PII) */}
        {overview.analytics.recentInteractions.length > 0 && (
          <div className="rounded-xl bg-[#071124] border border-sky-400/15 p-4 space-y-2.5">
            <div className="text-xs font-bold text-white flex items-center justify-between">
              <span>آخر التفاعلات المسجّلة (بدون بيانات شخصية)</span>
              <span className="text-[10px] text-slate-400">أحدث {overview.analytics.recentInteractions.length} تفاعل</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="text-[11px] text-slate-400 border-b border-white/10">
                  <tr>
                    <th className="py-2 pe-3 text-start">الوقت</th>
                    <th className="py-2 pe-3 text-start">الموضع</th>
                    <th className="py-2 pe-3 text-start">المسار</th>
                    <th className="py-2 pe-3 text-start">الجهاز</th>
                    <th className="py-2 text-start">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {overview.analytics.recentInteractions.slice(0, 15).map((item) => (
                    <tr key={item.id}>
                      <td className="py-2 pe-3 text-slate-300 whitespace-nowrap">
                        {new Date(item.timestamp).toLocaleString('ar-IQ')}
                      </td>
                      <td className="py-2 pe-3 font-mono text-sky-300">{item.pageKey}</td>
                      <td className="py-2 pe-3 font-mono text-slate-400" dir="ltr">
                        {item.routePath}
                      </td>
                      <td className="py-2 pe-3 text-slate-300 uppercase">{item.deviceType}</td>
                      <td className="py-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            item.status === 'recorded'
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                              : 'bg-amber-500/15 text-amber-200 border border-amber-400/30'
                          }`}
                        >
                          {item.status === 'recorded' ? 'نقرة مشروعة' : 'مكرر محجوب'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Quick Link Preview for Admin Verification */}
        {urlValidation.valid && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1 border-t border-white/10">
            <span className="truncate font-mono" dir="ltr">
              Configured URL: {urlValidation.normalized}
            </span>
            <a
              href={urlValidation.normalized}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 shrink-0"
            >
              <span>معاينة الرابط في تبويب جديد</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}
      </div>
    </div>
  );
};
