import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Eye,
  EyeOff,
  ExternalLink,
  Globe,
  Layers,
  LayoutPanelLeft,
  Link2,
  Loader2,
  Megaphone,
  Monitor,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tv,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAdNetworkExtension } from '../context/AdNetworkExtensionContext';
import { parseJsonResponse } from '../utils/safeJson';
import {
  EXTENDED_AD_ENTRY_IDS,
  buildIsolatedBannerSrcDoc,
  validateExtendedBannerScriptUrl,
  validateExtendedSmartLinkUrl,
  validateHexAdKey,
  type ExtendedAdEntryConfig,
  type ExtendedAdEntryId,
  type ExtendedAdEntryStats,
  type ExtendedAdEventRecord,
  type ExtendedAdNetworkConfig,
  type ExtendedAdPlacementKey,
  type ExtendedAdPlacementMeta,
} from '../utils/adNetworkExtensionPolicy';

interface AdminExtendedAdOverview {
  config: ExtendedAdNetworkConfig;
  statuses: Record<ExtendedAdEntryId, 'active' | 'disabled' | 'emergency_disabled' | 'invalid_config'>;
  placementOptions: ExtendedAdPlacementMeta[];
  hardBlockedPrefixes: string[];
  allowedBannerHosts: string[];
  allowedSmartLinkHosts: string[];
  summary: {
    totalUnits: number;
    activeUnitsCount: number;
    disabledUnitsCount: number;
    emergencyDisabledCount: number;
  };
  analytics: {
    totalImpressions: number;
    totalLegitimateClicks: number;
    totalDuplicatesBlocked: number;
    todayImpressions: number;
    todayClicks: number;
    thisMonthImpressions: number;
    thisMonthClicks: number;
    byEntry: Record<ExtendedAdEntryId, ExtendedAdEntryStats>;
    placementPerformance: Record<ExtendedAdPlacementKey, { impressions: number; clicks: number }>;
    dailySeries: Array<{
      date: string;
      impressions: number;
      clicks: number;
      duplicatesBlocked: number;
    }>;
    monthlySeries: Array<{
      month: string;
      impressions: number;
      clicks: number;
      duplicatesBlocked: number;
    }>;
    recentEvents: ExtendedAdEventRecord[];
    updatedAt: string;
    verifiedConversions: null;
    confirmedRevenueUsd: null;
    networkApprovalStatus: string;
    honestyNoticeAr: string;
    honestyNoticeEn: string;
  };
}

const ENTRY_UI_META: Record<
  ExtendedAdEntryId,
  {
    shortTitle: string;
    badge: string;
    viewportHint: string;
    icon: typeof Link2;
  }
> = {
  smartlink_araplhn: {
    shortTitle: 'New Smart Link',
    badge: 'araplhn.org',
    viewportHint: 'جميع الأجهزة (نقر متعمّد فقط)',
    icon: Link2,
  },
  banner_160x300: {
    shortTitle: 'Banner 160×300',
    badge: '160×300',
    viewportHint: 'الشريط الجانبي لسطح المكتب (≥1024px)',
    icon: LayoutPanelLeft,
  },
  banner_468x60: {
    shortTitle: 'Banner 468×60',
    badge: '468×60',
    viewportHint: 'سطح المكتب والأجهزة اللوحية (≥640px)',
    icon: Monitor,
  },
  banner_320x50: {
    shortTitle: 'Banner 320×50',
    badge: '320×50',
    viewportHint: 'الهواتف المحمولة (<768px)',
    icon: Smartphone,
  },
};

function getStatusBadgeMeta(
  status: 'active' | 'disabled' | 'emergency_disabled' | 'invalid_config'
) {
  switch (status) {
    case 'active':
      return {
        label: 'مُفعّل ونشط (Active)',
        short: 'نشط',
        tone: 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200',
      };
    case 'emergency_disabled':
      return {
        label: 'إيقاف طارئ (Emergency Disabled)',
        short: 'إيقاف طارئ',
        tone: 'bg-rose-500/15 border-rose-400/40 text-rose-200',
      };
    case 'invalid_config':
      return {
        label: 'إعداد غير صالح (Invalid Config)',
        short: 'غير صالح',
        tone: 'bg-amber-500/15 border-amber-400/40 text-amber-200',
      };
    default:
      return {
        label: 'معطّل افتراضياً (Disabled)',
        short: 'معطّل',
        tone: 'bg-slate-700/40 border-slate-500/35 text-slate-200',
      };
  }
}

export const AdminExtendedAdUnitsPanel: React.FC = () => {
  const { apiFetch } = useAuth();
  const { refreshExtendedAdConfig } = useAdNetworkExtension();

  const [overview, setOverview] = useState<AdminExtendedAdOverview | null>(null);
  const [selectedId, setSelectedId] = useState<ExtendedAdEntryId>('smartlink_araplhn');
  const [drafts, setDrafts] = useState<Record<ExtendedAdEntryId, ExtendedAdEntryConfig> | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<ExtendedAdEntryId | null>(null);
  const [emergencyBusy, setEmergencyBusy] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [liveSandboxPreview, setLiveSandboxPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/ad-network/admin/overview');
      const parsed = await parseJsonResponse<AdminExtendedAdOverview & { error?: string }>(res);
      if (!parsed.ok || !parsed.data || !parsed.data.config) {
        setError(parsed.data?.error || 'تعذر تحميل لوحة إدارة الوحدات الإعلانية الجديدة.');
        return;
      }
      setOverview(parsed.data);
      setDrafts(parsed.data.config.entries);
    } catch {
      setError('فشل الاتصال بالخادم أثناء جلب بيانات الشبكة الإعلانية الجديدة.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  // Reset live sandbox iframe when switching selected ad unit
  useEffect(() => {
    setLiveSandboxPreview(false);
  }, [selectedId]);

  const activeDraft = drafts ? drafts[selectedId] : null;

  const updateSelectedDraft = (patch: Partial<ExtendedAdEntryConfig>) => {
    setDrafts((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        [selectedId]: {
          ...prev[selectedId],
          ...patch,
        },
      };
    });
  };

  const togglePlacement = (key: ExtendedAdPlacementKey) => {
    if (!activeDraft) return;
    const exists = activeDraft.placements.includes(key);
    const next = exists
      ? activeDraft.placements.filter((p) => p !== key)
      : [...activeDraft.placements, key];
    updateSelectedDraft({ placements: next });
  };

  const validateCurrentDraft = () => {
    if (!activeDraft) return { valid: false, reason: 'لا توجد بيانات' };
    if (activeDraft.kind === 'smartlink') {
      return validateExtendedSmartLinkUrl(activeDraft.smartLinkUrl);
    }
    const keyCheck = validateHexAdKey(activeDraft.placementKey);
    if (!keyCheck.valid) return keyCheck;
    return validateExtendedBannerScriptUrl(activeDraft.scriptSrc);
  };

  const draftValidation = validateCurrentDraft();

  const handleSaveEntry = async (entryId: ExtendedAdEntryId) => {
    if (!drafts) return;
    const entry = drafts[entryId];
    setSavingId(entryId);
    setError(null);
    setNotice(null);

    try {
      const payload =
        entry.kind === 'smartlink'
          ? {
              enabled: entry.enabled,
              emergencyDisabled: entry.emergencyDisabled,
              placements: entry.placements,
              hideForPaidPlans: entry.hideForPaidPlans,
              allowOnAndroidTv: entry.allowOnAndroidTv,
              cooldownMinutes: entry.cooldownMinutes,
              maxPerSession: entry.maxPerSession,
              smartLinkUrl: entry.smartLinkUrl,
              titleAr: entry.titleAr,
              titleEn: entry.titleEn,
              descriptionAr: entry.descriptionAr,
              descriptionEn: entry.descriptionEn,
              ctaLabelAr: entry.ctaLabelAr,
              ctaLabelEn: entry.ctaLabelEn,
            }
          : {
              enabled: entry.enabled,
              emergencyDisabled: entry.emergencyDisabled,
              placements: entry.placements,
              hideForPaidPlans: entry.hideForPaidPlans,
              allowOnAndroidTv: entry.allowOnAndroidTv,
              cooldownMinutes: entry.cooldownMinutes,
              maxPerSession: entry.maxPerSession,
              placementKey: entry.placementKey,
              scriptSrc: entry.scriptSrc,
            };

      const res = await apiFetch(`/api/ad-network/admin/entry/${entryId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const parsed = await parseJsonResponse<AdminExtendedAdOverview & { error?: string }>(res);
      if (!parsed.ok || !parsed.data || !parsed.data.config) {
        setError(parsed.data?.error || 'تعذر حفظ إعدادات الوحدة الإعلانية.');
        return;
      }
      setOverview(parsed.data);
      setDrafts(parsed.data.config.entries);
      setNotice(`تم حفظ إعدادات «${entry.nameAr}» وتطبيقها بأمان.`);
      await refreshExtendedAdConfig();
    } catch {
      setError('حدث خطأ في الشبكة أثناء حفظ إعدادات الوحدة الإعلانية.');
    } finally {
      setSavingId(null);
    }
  };

  const handleEntryEmergencyDisable = async (entryId: ExtendedAdEntryId) => {
    setEmergencyBusy(entryId);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/ad-network/admin/entry/${entryId}/emergency-disable`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: `Admin emergency kill switch for ${entryId}` }),
      });
      const parsed = await parseJsonResponse<AdminExtendedAdOverview & { error?: string }>(res);
      if (!parsed.ok || !parsed.data || !parsed.data.config) {
        setError(parsed.data?.error || 'تعذر تنفيذ الإيقاف الطارئ للوحدة.');
        return;
      }
      setOverview(parsed.data);
      setDrafts(parsed.data.config.entries);
      setNotice(`تم إيقاف «${parsed.data.config.entries[entryId].nameAr}» فوراً عبر الإيقاف الطارئ.`);
      await refreshExtendedAdConfig();
    } catch {
      setError('فشل الاتصال بالخادم أثناء تنفيذ الإيقاف الطارئ.');
    } finally {
      setEmergencyBusy(null);
    }
  };

  const handleAllEmergencyDisable = async () => {
    setEmergencyBusy('all');
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/ad-network/admin/emergency-disable-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: 'Admin triggered network-wide emergency disable for all 4 extended ad entries',
        }),
      });
      const parsed = await parseJsonResponse<AdminExtendedAdOverview & { error?: string }>(res);
      if (!parsed.ok || !parsed.data || !parsed.data.config) {
        setError(parsed.data?.error || 'تعذر تنفيذ الإيقاف الطارئ الشامل.');
        return;
      }
      setOverview(parsed.data);
      setDrafts(parsed.data.config.entries);
      setNotice('تم تفعيل الإيقاف الطارئ الشامل — جميع الوحدات الأربع الجديدة متوقفة فوراً.');
      await refreshExtendedAdConfig();
    } catch {
      setError('فشل الاتصال بالخادم أثناء تنفيذ الإيقاف الطارئ الشامل.');
    } finally {
      setEmergencyBusy(null);
    }
  };

  const handleResetAnalytics = async () => {
    setResetting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/ad-network/admin/reset-analytics', { method: 'POST' });
      const parsed = await parseJsonResponse<AdminExtendedAdOverview & { error?: string }>(res);
      if (!parsed.ok || !parsed.data || !parsed.data.config) {
        setError(parsed.data?.error || 'تعذر تصفير الإحصاءات.');
        return;
      }
      setOverview(parsed.data);
      setNotice('تم تصفير إحصاءات مرات الظهور والنقرات للوحدات الجديدة بنجاح.');
    } catch {
      setError('فشل الاتصال بالخادم أثناء تصفير الإحصاءات.');
    } finally {
      setResetting(false);
    }
  };

  if (loading) {
    return (
      <div className="py-14 flex items-center justify-center gap-2 text-slate-400 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
        <span>جارٍ تحميل وحدات الشبكة الإعلانية الجديدة...</span>
      </div>
    );
  }

  if (!overview || !drafts || !activeDraft) {
    return (
      <div className="rounded-2xl glass-panel border border-rose-500/30 p-5 text-sm text-rose-200 flex items-center justify-between gap-3">
        <span>{error || 'تعذر تحميل بيانات الشبكة الإعلانية الجديدة.'}</span>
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

  const selectedStatus = overview.statuses[selectedId];
  const selectedStatusMeta = getStatusBadgeMeta(selectedStatus);
  const selectedStats = overview.analytics.byEntry[selectedId];
  const previewSrcDoc =
    activeDraft.kind === 'iframe_banner' ? buildIsolatedBannerSrcDoc(activeDraft) : null;

  return (
    <div className="space-y-6" data-testid="admin-extended-ad-units-panel">
      {/* Feedback Alerts */}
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

      {/* Top Network Status & Emergency Kill Switch */}
      <div className="rounded-2xl glass-panel border border-cyan-400/20 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-cyan-400" />
              <span>الشبكة الإعلانية الجديدة — 4 وحدات مستقلة (معطّلة افتراضياً)</span>
            </h3>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 tabular-nums">
              نشط: {overview.summary.activeUnitsCount} / {overview.summary.totalUnits}
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-700/50 border border-slate-500/35 text-slate-200 tabular-nums">
              معطّل: {overview.summary.disabledUnitsCount}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            امتداد مستقل تماماً — يحافظ على Smart Link #1 (asiafilm.org) وAdsterra دون تعديل. كل بانر معزول في iframe محمي بـ Sandbox لمنع تعارض atOptions وحماية جلسات المستخدمين.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            disabled={emergencyBusy === 'all'}
            onClick={() => void handleAllEmergencyDisable()}
            data-testid="extended-ads-emergency-disable-all-btn"
            className="px-3.5 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/50 text-rose-100 text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-50 cursor-pointer"
          >
            {emergencyBusy === 'all' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <AlertOctagon className="w-3.5 h-3.5 text-rose-300" />
            )}
            <span>إيقاف طارئ لجميع الوحدات الأربع</span>
          </button>
        </div>
      </div>

      {/* 4 Independent Advertising Entry Selector Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {EXTENDED_AD_ENTRY_IDS.map((id) => {
          const entry = drafts[id];
          const status = overview.statuses[id];
          const badge = getStatusBadgeMeta(status);
          const uiMeta = ENTRY_UI_META[id];
          const Icon = uiMeta.icon;
          const stats = overview.analytics.byEntry[id];
          const isSelected = selectedId === id;

          return (
            <button
              key={id}
              type="button"
              onClick={() => setSelectedId(id)}
              data-testid={`extended-ad-card-${id}`}
              className={`rounded-2xl p-4 text-start border transition-all flex flex-col justify-between gap-3 cursor-pointer ${
                isSelected
                  ? 'bg-sky-500/12 border-sky-400/50 shadow-[0_0_24px_-12px_rgba(56,189,248,0.6)]'
                  : 'glass-panel border-white/10 hover:border-sky-400/30'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/25 flex items-center justify-center text-sky-300 shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <span
                  data-testid={`extended-ad-status-${id}`}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${badge.tone}`}
                >
                  {badge.short}
                </span>
              </div>

              <div className="space-y-0.5">
                <div className="font-display text-sm font-bold text-white flex items-center justify-between gap-2">
                  <span>{uiMeta.shortTitle}</span>
                  <span className="text-[10px] font-mono text-cyan-300">{uiMeta.badge}</span>
                </div>
                <div className="text-[11px] text-slate-400">{uiMeta.viewportHint}</div>
              </div>

              <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-300 tabular-nums">
                <span>ظهور: {stats?.impressions ?? 0}</span>
                <span>نقرات: {stats?.legitimateClicks ?? 0}</span>
                <span className="text-sky-300 font-semibold">{entry.placements.length} مواضع</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Entry Configuration + Placement + Preview Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Entry Controls, Config Validation, Preview Mode */}
        <div className="lg:col-span-7 space-y-5">
          <div className="rounded-2xl glass-panel border border-sky-400/20 p-5 space-y-4">
            {/* Entry Header & Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-display text-base font-bold text-white">
                    {activeDraft.nameAr}
                  </h4>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${selectedStatusMeta.tone}`}
                  >
                    {selectedStatusMeta.label}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  المعرّف المستقل: <code className="font-mono text-sky-300">{activeDraft.id}</code>
                  {activeDraft.width && activeDraft.height
                    ? ` · الأبعاد المقفلة: ${activeDraft.width}×${activeDraft.height}px`
                    : ''}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewOpen((v) => !v)}
                  data-testid={`extended-ad-preview-toggle-${selectedId}`}
                  className="px-3 py-2 rounded-xl neon-btn-glass text-xs text-sky-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {previewOpen ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{previewOpen ? 'إخفاء المعاينة' : 'وضع المعاينة (Preview)'}</span>
                </button>

                <button
                  type="button"
                  disabled={emergencyBusy === selectedId}
                  onClick={() => void handleEntryEmergencyDisable(selectedId)}
                  data-testid={`extended-ad-emergency-btn-${selectedId}`}
                  className="px-3 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/45 text-rose-100 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {emergencyBusy === selectedId ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <AlertOctagon className="w-3.5 h-3.5 text-rose-300" />
                  )}
                  <span>إيقاف طارئ</span>
                </button>

                <button
                  type="button"
                  disabled={savingId === selectedId || !draftValidation.valid}
                  onClick={() => void handleSaveEntry(selectedId)}
                  data-testid={`extended-ad-save-btn-${selectedId}`}
                  className="px-4 py-2 rounded-xl neon-btn-primary text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {savingId === selectedId ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>حفظ الوحدة</span>
                </button>
              </div>
            </div>

            {/* Emergency Lock Banner */}
            {activeDraft.emergencyDisabled && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-rose-200 space-y-0.5">
                  <div className="font-bold">قفل الإيقاف الطارئ مُفعّل لهذه الوحدة</div>
                  <div className="text-rose-200/80">
                    ارفع القفل ثم اضغط «حفظ الوحدة» لإتاحة التفعيل مرة أخرى.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => updateSelectedDraft({ emergencyDisabled: false })}
                  className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs font-semibold text-rose-100 cursor-pointer"
                >
                  رفع قفل الإيقاف الطارئ
                </button>
              </div>
            )}

            {/* Independent Enable / Disable Switch */}
            <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#071124] border border-sky-400/15 cursor-pointer">
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-white">
                  تفعيل هذه الوحدة بشكل مستقل ({ENTRY_UI_META[selectedId].shortTitle})
                </div>
                <div className="text-xs text-slate-400">
                  معطّلة افتراضياً. عند التعطيل يتوقف تحميل السكربت وعرض الوحدة فوراً دون التأثير على باقي الوحدات.
                </div>
              </div>
              <input
                type="checkbox"
                checked={activeDraft.enabled}
                disabled={activeDraft.emergencyDisabled}
                onChange={(e) => updateSelectedDraft({ enabled: e.target.checked })}
                data-testid={`extended-ad-enable-toggle-${selectedId}`}
                className="w-5 h-5 accent-sky-400 rounded cursor-pointer disabled:opacity-40"
              />
            </label>

            {/* Entry-Specific Secure Configuration Fields */}
            {activeDraft.kind === 'smartlink' ? (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="ext-smartlink-url"
                    className="block text-xs font-semibold text-slate-200"
                  >
                    رابط Smart Link الجديد (HTTPS فقط — من النطاقات المعتمدة)
                  </label>
                  <input
                    id="ext-smartlink-url"
                    type="url"
                    dir="ltr"
                    value={activeDraft.smartLinkUrl || ''}
                    onChange={(e) => updateSelectedDraft({ smartLinkUrl: e.target.value })}
                    className={`w-full px-3.5 py-2.5 rounded-xl bg-[#071124] border text-sm text-white font-mono focus:outline-none ${
                      draftValidation.valid
                        ? 'border-sky-400/25 focus:border-sky-400'
                        : 'border-rose-500/60 focus:border-rose-400'
                    }`}
                  />
                  {draftValidation.valid ? (
                    <div className="flex items-center gap-1.5 text-[11px] text-emerald-300">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        رابط HTTPS موثّق ومستقل تماماً عن Smart Link #1 (asiafilm.org).
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-[11px] text-rose-300">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      <span>{draftValidation.reason}</span>
                    </div>
                  )}
                </div>

                {/* Smart Link Bilingual Copy */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] text-slate-300 mb-1">العنوان (العربية)</label>
                    <input
                      type="text"
                      maxLength={90}
                      value={activeDraft.titleAr || ''}
                      onChange={(e) => updateSelectedDraft({ titleAr: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-300 mb-1">Title (English)</label>
                    <input
                      type="text"
                      dir="ltr"
                      maxLength={90}
                      value={activeDraft.titleEn || ''}
                      onChange={(e) => updateSelectedDraft({ titleEn: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-300 mb-1">الوصف (العربية)</label>
                    <textarea
                      rows={2}
                      maxLength={220}
                      value={activeDraft.descriptionAr || ''}
                      onChange={(e) => updateSelectedDraft({ descriptionAr: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-300 mb-1">
                      Description (English)
                    </label>
                    <textarea
                      rows={2}
                      dir="ltr"
                      maxLength={220}
                      value={activeDraft.descriptionEn || ''}
                      onChange={(e) => updateSelectedDraft({ descriptionEn: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-300 mb-1">نص الزر (العربية)</label>
                    <input
                      type="text"
                      maxLength={48}
                      value={activeDraft.ctaLabelAr || ''}
                      onChange={(e) => updateSelectedDraft({ ctaLabelAr: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-300 mb-1">
                      CTA Button (English)
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      maxLength={48}
                      value={activeDraft.ctaLabelEn || ''}
                      onChange={(e) => updateSelectedDraft({ ctaLabelEn: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-xs text-white"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="ext-banner-key"
                      className="block text-xs font-semibold text-slate-200"
                    >
                      مفتاح الوحدة الإعلانية (atOptions.key — Hex فقط)
                    </label>
                    <input
                      id="ext-banner-key"
                      type="text"
                      dir="ltr"
                      value={activeDraft.placementKey || ''}
                      onChange={(e) => updateSelectedDraft({ placementKey: e.target.value })}
                      className={`w-full px-3 py-2.5 rounded-xl bg-[#071124] border text-xs text-white font-mono focus:outline-none ${
                        validateHexAdKey(activeDraft.placementKey).valid
                          ? 'border-sky-400/25 focus:border-sky-400'
                          : 'border-rose-500/60 focus:border-rose-400'
                      }`}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-200">
                      الأبعاد والوضع (مقفلة أمنياً لمنع تشويه التخطيط)
                    </label>
                    <div className="px-3 py-2.5 rounded-xl bg-[#060E22] border border-white/10 text-xs font-mono text-sky-300 flex items-center justify-between">
                      <span>
                        {activeDraft.width}×{activeDraft.height}px · iframe
                      </span>
                      <span className="text-slate-400">{activeDraft.viewport}</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="ext-banner-src"
                    className="block text-xs font-semibold text-slate-200"
                  >
                    رابط سكربت الشبكة الإعلانية (النطاقات المسموحة فقط — بدون سكربت عشوائي)
                  </label>
                  <input
                    id="ext-banner-src"
                    type="url"
                    dir="ltr"
                    value={activeDraft.scriptSrc || ''}
                    onChange={(e) => updateSelectedDraft({ scriptSrc: e.target.value })}
                    className={`w-full px-3.5 py-2.5 rounded-xl bg-[#071124] border text-xs text-white font-mono focus:outline-none ${
                      validateExtendedBannerScriptUrl(activeDraft.scriptSrc).valid
                        ? 'border-sky-400/25 focus:border-sky-400'
                        : 'border-rose-500/60 focus:border-rose-400'
                    }`}
                  />
                  {draftValidation.valid ? (
                    <div className="flex items-center gap-1.5 text-[11px] text-emerald-300">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        معتمد ومعزول داخل iframe Sandbox بدون allow-same-origin لمنع تعارض atOptions وحماية التوكنات.
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-[11px] text-rose-300">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      <span>{draftValidation.reason}</span>
                    </div>
                  )}
                </div>

                <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5">
                  <span>النطاقات الإعلانية المسموحة:</span>
                  {overview.allowedBannerHosts.slice(0, 5).map((host) => (
                    <span
                      key={host}
                      dir="ltr"
                      className="px-2 py-0.5 rounded bg-[#071124] border border-white/10 font-mono text-[10px] text-slate-300"
                    >
                      {host}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Shared Frequency & Device Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/10">
              <div className="space-y-1">
                <label className="block text-[11px] text-slate-300">
                  فترة التهدئة (دقيقة)
                </label>
                <input
                  type="number"
                  min={0}
                  max={1440}
                  value={activeDraft.cooldownMinutes}
                  onChange={(e) =>
                    updateSelectedDraft({
                      cooldownMinutes: Math.max(0, Math.min(1440, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-xs text-white tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] text-slate-300">
                  الحد الأقصى للجلسة
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={activeDraft.maxPerSession}
                  onChange={(e) =>
                    updateSelectedDraft({
                      maxPerSession: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-[#071124] border border-sky-400/20 text-xs text-white tabular-nums"
                />
              </div>

              <label className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#071124] border border-sky-400/15 text-xs text-slate-200 cursor-pointer">
                <span>إخفاء للباقات المدفوعة (Pro/Ultra)</span>
                <input
                  type="checkbox"
                  checked={activeDraft.hideForPaidPlans}
                  onChange={(e) => updateSelectedDraft({ hideForPaidPlans: e.target.checked })}
                  className="w-4 h-4 accent-sky-400"
                />
              </label>

              <label className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#071124] border border-sky-400/15 text-xs text-slate-200 cursor-pointer">
                <span className="inline-flex items-center gap-1.5">
                  <Tv className="w-3.5 h-3.5 text-sky-400" />
                  <span>السماح على Android TV</span>
                </span>
                <input
                  type="checkbox"
                  checked={activeDraft.allowOnAndroidTv}
                  onChange={(e) => updateSelectedDraft({ allowOnAndroidTv: e.target.checked })}
                  className="w-4 h-4 accent-sky-400"
                />
              </label>
            </div>
          </div>

          {/* Admin Safe Preview Mode Panel */}
          {previewOpen && (
            <div
              data-testid={`extended-ad-preview-panel-${selectedId}`}
              className="rounded-2xl glass-panel border border-cyan-400/30 p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="font-display text-sm font-bold text-white flex items-center gap-2">
                    <Eye className="w-4 h-4 text-cyan-300" />
                    <span>وضع المعاينة الآمن (Admin Preview Mode — بدون تسجيل إحصاءات)</span>
                  </h4>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    يُظهر الشكل الحقيقي للوحدة وأبعادها الدقيقة داخل لوحة الإدارة فقط دون التأثير على الزوار أو العدادات.
                  </p>
                </div>

                {activeDraft.kind === 'iframe_banner' && previewSrcDoc && (
                  <button
                    type="button"
                    onClick={() => setLiveSandboxPreview((v) => !v)}
                    className="px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-[11px] font-semibold text-cyan-200 cursor-pointer"
                  >
                    {liveSandboxPreview
                      ? 'العودة للمعاينة الهندسية الآمنة'
                      : 'تحميل معاينة Iframe معزولة حية'}
                  </button>
                )}
              </div>

              {activeDraft.kind === 'smartlink' ? (
                <div className="rounded-2xl border border-cyan-400/25 bg-gradient-to-br from-[#081733] via-[#071124] to-[#061022] p-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-cyan-500/15 border border-cyan-400/30 text-cyan-200">
                      <Megaphone className="w-3 h-3" />
                      <span>إعلان مموّل · رابط ترويجي (معاينة)</span>
                    </span>
                    <span className="text-[11px] text-slate-400">
                      يُفتح في تبويب جديد عند نقر المستخدم فقط
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="font-display text-sm font-bold text-white">
                        {activeDraft.titleAr}
                      </div>
                      <p className="text-xs text-slate-300">{activeDraft.descriptionAr}</p>
                    </div>
                    <span className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-sky-500 text-slate-950 font-bold text-xs shrink-0">
                      <span>{activeDraft.ctaLabelAr}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 truncate" dir="ltr">
                    Target: {activeDraft.smartLinkUrl}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center p-4 rounded-xl bg-[#050C1B] border border-white/10 overflow-x-auto">
                  <div className="rounded-2xl border border-sky-400/20 bg-[#071124] p-2.5 flex flex-col items-center gap-1.5 max-w-full">
                    <div className="w-full flex items-center justify-between gap-2 px-1 text-[10px] text-slate-400">
                      <span>إعلان · معاينة</span>
                      <span className="font-mono">
                        {activeDraft.width}×{activeDraft.height}
                      </span>
                    </div>

                    {liveSandboxPreview && previewSrcDoc ? (
                      <iframe
                        title={`Admin Isolated Preview ${activeDraft.width}x${activeDraft.height}`}
                        srcDoc={previewSrcDoc}
                        width={activeDraft.width}
                        height={activeDraft.height}
                        referrerPolicy="no-referrer"
                        scrolling="no"
                        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
                        className="border-0 rounded-xl bg-[#040914] max-w-full"
                        style={{
                          width: `${activeDraft.width}px`,
                          height: `${activeDraft.height}px`,
                        }}
                      />
                    ) : (
                      <div
                        className="rounded-xl border border-dashed border-cyan-400/40 bg-cyan-500/[0.06] flex flex-col items-center justify-center text-center p-2 gap-1 max-w-full"
                        style={{
                          width: `${activeDraft.width}px`,
                          height: `${activeDraft.height}px`,
                        }}
                      >
                        <span className="text-xs font-bold text-cyan-200">
                          {ENTRY_UI_META[selectedId].shortTitle}
                        </span>
                        <span className="text-[10px] font-mono text-slate-300">
                          {activeDraft.width}×{activeDraft.height}px · Isolated Sandbox
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Placement Selection + Hard-Blocked Route Shield */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-2xl glass-panel border border-sky-400/15 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-white flex items-center gap-1.5">
                <Globe className="w-4 h-4 text-sky-400" />
                <span>مواضع العرض المؤهلة (الصفحات غير الحساسة)</span>
              </span>
              <span className="text-[11px] font-mono text-sky-300">
                {activeDraft.placements.length} / {overview.placementOptions.length}
              </span>
            </div>

            <div className="space-y-2">
              {overview.placementOptions.map((opt) => {
                const checked = activeDraft.placements.includes(opt.key);
                const recommended = opt.recommendedFor.includes(selectedId);
                return (
                  <label
                    key={opt.key}
                    className={`flex items-start gap-3 p-3 rounded-xl border transition cursor-pointer ${
                      checked
                        ? 'bg-sky-500/10 border-sky-400/35'
                        : 'bg-[#071124] border-white/10 hover:border-sky-400/25'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePlacement(opt.key)}
                      className="mt-0.5 w-4 h-4 accent-sky-400 shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-white">{opt.labelAr}</span>
                        {recommended && (
                          <span className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-cyan-500/15 text-cyan-200 border border-cyan-400/25">
                            موصى به
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono" dir="ltr">
                        {opt.pathPattern}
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
              <span>مسارات مستثناة أمنياً بشكل إجباري (محظور عرض أي إعلان فيها)</span>
            </div>
            <p className="text-[11px] text-slate-300/90 leading-relaxed">
              تسجيل الدخول والإنشاء، استعادة كلمة المرور، OTP، الدفع والاشتراكات، أمان الحساب، مركز مفاتيح API، لوحة الإدارة، والمحادثات النشطة للذكاء الاصطناعي ورفع الملفات.
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1" dir="ltr">
              {overview.hardBlockedPrefixes.slice(0, 15).map((p) => (
                <span
                  key={p}
                  className="px-2 py-0.5 rounded-md bg-[#060E22] border border-emerald-400/20 text-[10px] font-mono text-emerald-200/90"
                >
                  {p}
                </span>
              ))}
            </div>
          </div>

          {/* Selected Entry Quick Stats */}
          <div className="rounded-2xl glass-panel border border-sky-400/15 p-4 grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-xl bg-[#071124] border border-white/10 p-3">
              <div className="text-[10px] text-slate-400">ظهور هذه الوحدة</div>
              <div className="font-display text-lg font-bold text-white tabular-nums mt-0.5">
                {selectedStats?.impressions ?? 0}
              </div>
            </div>
            <div className="rounded-xl bg-[#071124] border border-white/10 p-3">
              <div className="text-[10px] text-slate-400">نقرات مشروعة</div>
              <div className="font-display text-lg font-bold text-sky-300 tabular-nums mt-0.5">
                {selectedStats?.legitimateClicks ?? 0}
              </div>
            </div>
            <div className="rounded-xl bg-[#071124] border border-white/10 p-3">
              <div className="text-[10px] text-slate-400">مكررات محجوبة</div>
              <div className="font-display text-lg font-bold text-emerald-300 tabular-nums mt-0.5">
                {selectedStats?.duplicatesBlocked ?? 0}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* =================================================================
          EXTENDED ADVERTISING ANALYTICS DASHBOARD (HONEST FIRST-PARTY METRICS)
         ================================================================= */}
      <div
        className="rounded-2xl glass-panel border border-sky-400/20 p-5 space-y-5"
        data-testid="extended-ads-analytics-section"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
              <MousePointerClick className="w-4 h-4 text-cyan-400" />
              <span>تحليلات الشبكة الإعلانية الجديدة (مرات الظهور والنقرات المشروعة)</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              إحصاءات طرف أول قابلة للقياس بدون جمع بيانات شخصية — مع التمييز الصريح عن التحويلات المؤكدة والأرباح الفعلية.
            </p>
          </div>

          <button
            type="button"
            disabled={resetting}
            onClick={() => void handleResetAnalytics()}
            className="px-3 py-1.5 rounded-xl neon-btn-glass text-xs text-slate-300 hover:text-white inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            {resetting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5" />
            )}
            <span>تصفير الإحصاءات</span>
          </button>
        </div>

        {/* Honesty & Transparency Disclaimer */}
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-100/95 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-bold">
              تمييز واضح: الأداء التقديري المحلي مقابل التحويلات والأرباح المؤكدة
            </div>
            <p className="text-amber-100/85 leading-relaxed">
              {overview.analytics.honestyNoticeAr}
            </p>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="rounded-xl bg-[#071124] border border-sky-400/15 p-3.5">
            <div className="text-[11px] text-slate-400">الوحدات النشطة / المعطّلة</div>
            <div className="font-display text-xl font-bold text-white mt-1 tabular-nums">
              {overview.summary.activeUnitsCount}{' '}
              <span className="text-xs font-normal text-slate-400">
                / {overview.summary.disabledUnitsCount} معطّل
              </span>
            </div>
          </div>
          <div className="rounded-xl bg-[#071124] border border-sky-400/15 p-3.5">
            <div className="text-[11px] text-slate-400">مرات الظهور القابلة للقياس</div>
            <div className="font-display text-xl font-bold text-sky-300 mt-1 tabular-nums">
              {overview.analytics.totalImpressions}
            </div>
          </div>
          <div className="rounded-xl bg-[#071124] border border-sky-400/15 p-3.5">
            <div className="text-[11px] text-slate-400">النقرات المشروعة</div>
            <div className="font-display text-xl font-bold text-cyan-300 mt-1 tabular-nums">
              {overview.analytics.totalLegitimateClicks}
            </div>
          </div>
          <div className="rounded-xl bg-[#071124] border border-sky-400/15 p-3.5">
            <div className="text-[11px] text-slate-400">أداء اليوم (ظهور / نقر)</div>
            <div className="font-display text-lg font-bold text-white mt-1 tabular-nums">
              {overview.analytics.todayImpressions} / {overview.analytics.todayClicks}
            </div>
          </div>
          <div className="rounded-xl bg-[#071124] border border-sky-400/15 p-3.5">
            <div className="text-[11px] text-slate-400">أحداث مكررة محجوبة</div>
            <div className="font-display text-xl font-bold text-emerald-300 mt-1 tabular-nums">
              {overview.analytics.totalDuplicatesBlocked}
            </div>
          </div>
          <div className="rounded-xl bg-[#071124] border border-amber-400/25 p-3.5">
            <div className="text-[11px] text-amber-200/90">التحويلات / الأرباح الفعلية</div>
            <div className="text-xs font-bold text-amber-300 mt-1.5">غير مؤكدة محلياً</div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              تُراجع فقط في لوحة الشبكة الرسمية
            </div>
          </div>
        </div>

        {/* Placement Performance + Daily + Monthly */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Placement Performance */}
          <div className="rounded-xl bg-[#071124] border border-sky-400/15 p-4 space-y-3">
            <div className="text-xs font-bold text-white">أداء المواضع (ظهور / نقرات)</div>
            <div className="space-y-2.5">
              {overview.placementOptions.map((opt) => {
                const row = overview.analytics.placementPerformance[opt.key] || {
                  impressions: 0,
                  clicks: 0,
                };
                const total = Math.max(1, overview.analytics.totalImpressions);
                const pct =
                  overview.analytics.totalImpressions > 0
                    ? Math.round((row.impressions / total) * 100)
                    : 0;
                return (
                  <div key={opt.key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-300 truncate">{opt.labelAr}</span>
                      <span className="font-mono text-sky-300 tabular-nums shrink-0">
                        {row.impressions} / {row.clicks}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-400"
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
              <p className="text-xs text-slate-500 py-4 text-center">
                لا توجد بيانات يومية مسجّلة بعد.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto divide-y divide-white/5 text-xs">
                {overview.analytics.dailySeries.slice(0, 14).map((row) => (
                  <div key={row.date} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-slate-300">{row.date}</span>
                    <div className="flex items-center gap-2.5 tabular-nums text-[11px]">
                      <span className="text-sky-300">{row.impressions} ظهور</span>
                      <span className="text-cyan-300 font-semibold">{row.clicks} نقرة</span>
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
              <p className="text-xs text-slate-500 py-4 text-center">
                لا توجد إحصاءات شهرية مسجّلة بعد.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto divide-y divide-white/5 text-xs">
                {overview.analytics.monthlySeries.map((row) => (
                  <div key={row.month} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-slate-300">{row.month}</span>
                    <div className="flex items-center gap-2.5 tabular-nums text-[11px]">
                      <span className="text-sky-300">{row.impressions} ظهور</span>
                      <span className="text-cyan-300 font-semibold">{row.clicks} نقرة</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Recent Anonymized Events */}
        {overview.analytics.recentEvents.length > 0 && (
          <div className="rounded-xl bg-[#071124] border border-sky-400/15 p-4 space-y-2.5">
            <div className="text-xs font-bold text-white flex items-center justify-between">
              <span>آخر الأحداث الإعلانية المسجّلة (بدون بيانات شخصية)</span>
              <span className="text-[10px] text-slate-400">
                أحدث {overview.analytics.recentEvents.length} حدث
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="text-[11px] text-slate-400 border-b border-white/10">
                  <tr>
                    <th className="py-2 pe-3 text-start">الوقت</th>
                    <th className="py-2 pe-3 text-start">الوحدة</th>
                    <th className="py-2 pe-3 text-start">النوع</th>
                    <th className="py-2 pe-3 text-start">الموضع</th>
                    <th className="py-2 pe-3 text-start">الجهاز</th>
                    <th className="py-2 text-start">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {overview.analytics.recentEvents.slice(0, 15).map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-2 pe-3 text-slate-300 whitespace-nowrap">
                        {new Date(ev.timestamp).toLocaleString('ar-IQ')}
                      </td>
                      <td className="py-2 pe-3 font-mono text-cyan-300">{ev.entryId}</td>
                      <td className="py-2 pe-3 text-slate-200">
                        {ev.eventType === 'click' ? 'نقر' : 'ظهور'}
                      </td>
                      <td className="py-2 pe-3 font-mono text-sky-300">{ev.placementKey}</td>
                      <td className="py-2 pe-3 text-slate-300 uppercase">{ev.deviceType}</td>
                      <td className="py-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            ev.status === 'recorded'
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                              : 'bg-amber-500/15 text-amber-200 border border-amber-400/30'
                          }`}
                        >
                          {ev.status === 'recorded' ? 'مسجّل' : 'مكرر محجوب'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
