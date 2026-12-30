import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  DollarSign,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAdsterra } from '../context/AdsterraContext';
import { parseJsonResponse } from '../utils/safeJson';
import {
  AD_UNIT_IDS,
  type AdsterraConfig,
  type AdTelemetryEvent,
  type AdUnitHealthStats,
  type AdUnitId,
} from '../utils/adsterraPolicy';

interface AdminUnitStatusRow {
  id: AdUnitId;
  codeConfigured: boolean;
  healthStatus: 'healthy' | 'degraded' | 'disabled' | 'unconfigured';
  stats: AdUnitHealthStats;
}

interface AdminAdsterraOverview {
  config: AdsterraConfig;
  alwaysBlockedPrefixes: string[];
  summary: {
    masterEnabled: boolean;
    enabledUnitsCount: number;
    totalUnitsCount: number;
    totalImpressions: number;
    totalErrors: number;
    errorRatePercent: number;
  };
  unitStatuses: AdminUnitStatusRow[];
  recentEvents: AdTelemetryEvent[];
}

export const AdminMonetizationTab: React.FC = () => {
  const { apiFetch } = useAuth();
  const { refreshAdsConfig } = useAdsterra();

  const [overview, setOverview] = useState<AdminAdsterraOverview | null>(null);
  const [draft, setDraft] = useState<AdsterraConfig | null>(null);
  const [excludedPathsText, setExcludedPathsText] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/ads/admin/overview');
      const parsed = await parseJsonResponse<AdminAdsterraOverview & { error?: string }>(res);
      if (!parsed.ok || !parsed.data || !parsed.data.config) {
        setError(parsed.data?.error || 'تعذر تحميل بيانات نظام Adsterra.');
        return;
      }
      setOverview(parsed.data);
      setDraft(parsed.data.config);
      setExcludedPathsText((parsed.data.config.extraExcludedPaths || []).join('\n'));
    } catch {
      setError('فشل الاتصال بالخادم أثناء جلب إعدادات الإعلانات.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      const extraExcludedPaths = excludedPathsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

      const res = await apiFetch('/api/ads/admin/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          masterEnabled: draft.masterEnabled,
          hideForPaidPlans: draft.hideForPaidPlans,
          maxSlotsPerPage: draft.maxSlotsPerPage,
          extraExcludedPaths,
          units: draft.units,
        }),
      });

      const parsed = await parseJsonResponse<AdminAdsterraOverview & { error?: string }>(res);
      if (!parsed.ok || !parsed.data || !parsed.data.config) {
        setError(parsed.data?.error || 'تعذر حفظ إعدادات Adsterra. تحقق من صحة الروابط والمفاتيح.');
        return;
      }

      setOverview(parsed.data);
      setDraft(parsed.data.config);
      setExcludedPathsText((parsed.data.config.extraExcludedPaths || []).join('\n'));
      setNotice('تم حفظ وتحديث إعدادات Adsterra بنجاح وتطبيقها فوراً مع التحقق الأمني الكامل.');
      await refreshAdsConfig();
    } catch {
      setError('حدث خطأ غير متوقع أثناء حفظ الإعدادات.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetErrors = async () => {
    setResetting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/ads/admin/reset-errors', { method: 'POST' });
      const parsed = await parseJsonResponse<AdminAdsterraOverview & { error?: string }>(res);
      if (!parsed.ok || !parsed.data) {
        setError(parsed.data?.error || 'تعذر تصفير سجل الأخطاء.');
        return;
      }
      setOverview(parsed.data);
      setNotice('تم تصفير عدادات وسجل أخطاء تحميل الإعلانات بنجاح.');
    } catch {
      setError('تعذر الاتصال بالخادم لتصفير الأخطاء.');
    } finally {
      setResetting(false);
    }
  };

  const updateUnitField = <K extends keyof AdsterraConfig['units'][AdUnitId]>(
    unitId: AdUnitId,
    field: K,
    value: AdsterraConfig['units'][AdUnitId][K]
  ) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        units: {
          ...prev.units,
          [unitId]: {
            ...prev.units[unitId],
            [field]: value,
          },
        },
      };
    });
  };

  const getHealthBadge = (status: AdminUnitStatusRow['healthStatus']) => {
    switch (status) {
      case 'healthy':
        return {
          label: 'سليم ويعمل',
          cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35',
        };
      case 'degraded':
        return {
          label: 'أخطاء تحميل مرتفعة',
          cls: 'bg-rose-500/15 text-rose-300 border-rose-400/35',
        };
      case 'unconfigured':
        return {
          label: 'الكود ناقص — أدخل الكود',
          cls: 'bg-amber-500/15 text-amber-300 border-amber-400/35',
        };
      default:
        return {
          label: 'معطّل',
          cls: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
        };
    }
  };

  if (loading && !overview) {
    return (
      <div className="rounded-2xl glass-panel p-10 flex items-center justify-center gap-3 text-slate-300">
        <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
        <span>جارٍ تحميل مركز إدارة إعلانات Adsterra...</span>
      </div>
    );
  }

  if (!overview || !draft) {
    return (
      <div className="rounded-2xl glass-panel p-6 border border-rose-500/30 text-rose-200 space-y-3">
        <div className="flex items-center gap-2 font-bold">
          <AlertTriangle className="w-5 h-5 text-rose-400" />
          <span>{error || 'تعذر تحميل إعدادات Adsterra.'}</span>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="px-4 py-2 rounded-xl bg-sky-500/20 border border-sky-400/40 text-sky-200 text-xs font-semibold hover:bg-sky-500/30 cursor-pointer"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const statusMap = new Map(overview.unitStatuses.map((s) => [s.id, s]));

  return (
    <div className="space-y-5" data-testid="admin-monetization-tab">
      {/* Header & Global Controls */}
      <div className="rounded-2xl glass-panel p-5 border border-emerald-400/20 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
                <DollarSign className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-extrabold text-white">
                  مركز إدارة إعلانات Adsterra (Monetization Center)
                </h2>
                <p className="text-xs text-slate-400">
                  تحكّم فردي كامل بجميع الوحدات الـ 5 مع حماية ضد السكربتات الضارة ومنع الإعلانات في المسارات الحساسة.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadOverview()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-xs text-slate-200 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              data-testid="save-adsterra-config-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-l from-emerald-500 to-sky-500 hover:from-emerald-400 hover:to-sky-400 text-white font-bold text-xs shadow-lg cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>حفظ الإعدادات</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl bg-[#070B17]/80 border border-white/10 p-3.5">
            <div className="text-[11px] text-slate-400">حالة النظام الرئيسية</div>
            <div className="mt-1 flex items-center gap-2">
              <span
                className={`text-sm font-extrabold ${
                  draft.masterEnabled ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {draft.masterEnabled ? 'مُفعّل (ACTIVE)' : 'متوقف مؤقتاً (PAUSED)'}
              </span>
            </div>
          </div>

          <div className="rounded-xl bg-[#070B17]/80 border border-white/10 p-3.5">
            <div className="text-[11px] text-slate-400">الوحدات النشطة</div>
            <div className="mt-1 text-lg font-extrabold text-sky-300 font-mono">
              {overview.summary.enabledUnitsCount} / {overview.summary.totalUnitsCount}
            </div>
          </div>

          <div className="rounded-xl bg-[#070B17]/80 border border-white/10 p-3.5">
            <div className="text-[11px] text-slate-400">مرات التحميل الناجحة</div>
            <div className="mt-1 text-lg font-extrabold text-emerald-300 font-mono">
              {overview.summary.totalImpressions.toLocaleString('en-US')}
            </div>
          </div>

          <div className="rounded-xl bg-[#070B17]/80 border border-white/10 p-3.5">
            <div className="text-[11px] text-slate-400">أخطاء / حظر التحميل</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className={`text-lg font-extrabold font-mono ${
                  overview.summary.totalErrors > 0 ? 'text-amber-300' : 'text-slate-200'
                }`}
              >
                {overview.summary.totalErrors.toLocaleString('en-US')}
              </span>
              <span className="text-[11px] text-slate-400 font-mono">
                ({overview.summary.errorRatePercent}%)
              </span>
            </div>
          </div>
        </div>

        {/* Global Switches */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          <label className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#070B17]/70 px-3.5 py-3 cursor-pointer">
            <div>
              <div className="text-xs font-bold text-white">تفعيل نظام الإعلانات العام</div>
              <div className="text-[11px] text-slate-400">إيقاف فوري لجميع الوحدات بضغطة واحدة</div>
            </div>
            <input
              type="checkbox"
              checked={draft.masterEnabled}
              onChange={(e) => setDraft({ ...draft, masterEnabled: e.target.checked })}
              className="w-4 h-4 accent-emerald-500 cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#070B17]/70 px-3.5 py-3 cursor-pointer">
            <div>
              <div className="text-xs font-bold text-white">إخفاء الإعلانات عن المشتركين المدفوعين</div>
              <div className="text-[11px] text-slate-400">باقات PRO و PREMIUM بدون إعلانات</div>
            </div>
            <input
              type="checkbox"
              checked={draft.hideForPaidPlans}
              onChange={(e) => setDraft({ ...draft, hideForPaidPlans: e.target.checked })}
              className="w-4 h-4 accent-sky-500 cursor-pointer"
            />
          </label>

          <div className="rounded-xl border border-white/10 bg-[#070B17]/70 px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-white">الحد الأقصى للوحدات بالصفحة</div>
              <div className="text-[11px] text-slate-400">يمنع تكدّس الإعلانات (1 – 6)</div>
            </div>
            <input
              type="number"
              min={1}
              max={6}
              value={draft.maxSlotsPerPage}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  maxSlotsPerPage: Math.max(1, Math.min(6, Number(e.target.value) || 3)),
                })
              }
              className="w-16 rounded-lg bg-slate-900 border border-white/15 px-2.5 py-1.5 text-center text-xs font-mono text-white"
            />
          </div>
        </div>
      </div>

      {/* Individual 5 Ad Formats Management */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-white px-1">
          <SlidersHorizontal className="w-4 h-4 text-sky-400" />
          <span>إدارة وحدات Adsterra الخمسة (تحكّم فردي وأكواد التحقق الآمنة)</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {AD_UNIT_IDS.map((unitId) => {
            const unit = draft.units[unitId];
            const statusRow = statusMap.get(unitId);
            const badge = getHealthBadge(statusRow?.healthStatus || 'disabled');
            const isHighImpact = unitId === 'popunder' || unitId === 'social_bar';

            return (
              <div
                key={unitId}
                data-testid={`admin-ad-unit-${unitId}`}
                className={`rounded-2xl glass-panel p-4 space-y-3.5 border ${
                  isHighImpact
                    ? 'border-amber-500/25'
                    : unit.enabled
                      ? 'border-sky-400/25'
                      : 'border-white/10'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-extrabold text-white">{unit.nameAr}</h3>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5" dir="ltr">
                      {unit.nameEn}
                      {unit.width && unit.height ? ` · ${unit.width}×${unit.height}` : ''}
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900/90 border border-white/10 cursor-pointer shrink-0">
                    <span className="text-[11px] font-semibold text-slate-200">
                      {unit.enabled ? 'مُفعّل' : 'معطّل'}
                    </span>
                    <input
                      type="checkbox"
                      checked={unit.enabled}
                      data-testid={`toggle-ad-unit-${unitId}`}
                      onChange={(e) => updateUnitField(unitId, 'enabled', e.target.checked)}
                      className="w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                  </label>
                </div>

                {isHighImpact && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      صيغة عالية التأثير — تبقى معطّلة افتراضياً ولا تُحمّل إلا بعد التفعيل الصريح من الإدارة، مع حد تكرار صارم واستبعاد كامل للمسارات الحساسة.
                    </span>
                  </div>
                )}

                {/* Secure Structured Fields (Zero raw HTML injection) */}
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                      رابط سكربت Adsterra (HTTPS مُتحقَّق فقط)
                    </label>
                    <input
                      type="url"
                      dir="ltr"
                      value={unit.scriptSrc}
                      onChange={(e) => updateUnitField(unitId, 'scriptSrc', e.target.value)}
                      placeholder="https://bauval.org/..."
                      className="w-full rounded-xl bg-[#050812] border border-white/15 px-3 py-2 text-xs font-mono text-cyan-200 focus:outline-none focus:border-sky-400"
                    />
                  </div>

                  {unit.format === 'iframe_banner' && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                        مفتاح الوحدة (Placement Key — Hex)
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={unit.placementKey || ''}
                        onChange={(e) => updateUnitField(unitId, 'placementKey', e.target.value)}
                        placeholder="0a63a85dda56358656dfbfa1f3a5de0b"
                        className="w-full rounded-xl bg-[#050812] border border-white/15 px-3 py-2 text-xs font-mono text-emerald-200 focus:outline-none focus:border-sky-400"
                      />
                    </div>
                  )}

                  {unit.format === 'native' && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                        معرّف الحاوية (Container ID)
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={unit.containerId || ''}
                        onChange={(e) => updateUnitField(unitId, 'containerId', e.target.value)}
                        placeholder="container-b359a3912b2ede26e6086873e9f35e62"
                        className="w-full rounded-xl bg-[#050812] border border-white/15 px-3 py-2 text-xs font-mono text-emerald-200 focus:outline-none focus:border-sky-400"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">التهدئة (دقيقة)</label>
                      <input
                        type="number"
                        min={0}
                        max={1440}
                        value={unit.cooldownMinutes}
                        onChange={(e) =>
                          updateUnitField(
                            unitId,
                            'cooldownMinutes',
                            Math.max(0, Math.min(1440, Number(e.target.value) || 0))
                          )
                        }
                        className="w-full rounded-lg bg-[#050812] border border-white/15 px-2.5 py-1.5 text-xs font-mono text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">حد الجلسة</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={unit.maxPerSession}
                        onChange={(e) =>
                          updateUnitField(
                            unitId,
                            'maxPerSession',
                            Math.max(0, Math.min(100, Number(e.target.value) || 0))
                          )
                        }
                        className="w-full rounded-lg bg-[#050812] border border-white/15 px-2.5 py-1.5 text-xs font-mono text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">الشاشة</label>
                      <select
                        value={unit.viewport}
                        onChange={(e) =>
                          updateUnitField(
                            unitId,
                            'viewport',
                            e.target.value as 'all' | 'desktop' | 'mobile'
                          )
                        }
                        className="w-full rounded-lg bg-[#050812] border border-white/15 px-2 py-1.5 text-xs text-white"
                      >
                        <option value="all">الكل</option>
                        <option value="desktop">سطح المكتب</option>
                        <option value="mobile">الهاتف</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Live Per-Unit Telemetry */}
                {statusRow && (
                  <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <div className="flex items-center gap-3 font-mono">
                      <span className="text-emerald-300">OK: {statusRow.stats.impressions}</span>
                      <span className={statusRow.stats.errors > 0 ? 'text-rose-300' : ''}>
                        ERR: {statusRow.stats.errors}
                      </span>
                      <span>CAP: {statusRow.stats.frequencyCapped}</span>
                    </div>
                    {statusRow.stats.lastErrorMessage && (
                      <span className="text-rose-300/90 truncate max-w-[240px]" title={statusRow.stats.lastErrorMessage}>
                        {statusRow.stats.lastErrorMessage}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Sensitive Routes Protection & Extra Exclusions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl glass-panel p-5 border border-sky-400/20 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Shield className="w-4 h-4 text-sky-400" />
            <span>المسارات الحساسة المحظورة تلقائياً (دائمة)</span>
          </div>
          <p className="text-xs text-slate-400">
            يُمنع تحميل أو عرض أي إعلان تلقائياً في صفحات تسجيل الدخول والتسجيل والتحقق OTP والدفع والاشتراكات ولوحة الحساب والإدارة والدعم ومركز API، وكذلك عند فتح نافذة تسجيل الدخول.
          </p>
          <div className="flex flex-wrap gap-1.5" dir="ltr">
            {overview.alwaysBlockedPrefixes.map((prefix) => (
              <span
                key={prefix}
                className="px-2 py-1 rounded-lg bg-sky-500/10 border border-sky-400/25 text-[11px] font-mono text-sky-200"
              >
                {prefix}
              </span>
            ))}
          </div>
        </div>

        <div className="rounded-2xl glass-panel p-5 border border-white/10 space-y-3">
          <div className="text-sm font-bold text-white">مسارات استثناء إضافية (اختياري)</div>
          <p className="text-xs text-slate-400">
            أدخل مساراً واحداً في كل سطر يبدأ بـ <code className="font-mono text-sky-300">/</code> لمنع الإعلانات فيه.
          </p>
          <textarea
            dir="ltr"
            rows={4}
            value={excludedPathsText}
            onChange={(e) => setExcludedPathsText(e.target.value)}
            placeholder="/project-master&#10;/workspace"
            className="w-full rounded-xl bg-[#050812] border border-white/15 px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-sky-400"
          />
        </div>
      </div>

      {/* Error Monitoring Feed */}
      <div className="rounded-2xl glass-panel p-5 border border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-bold text-white">مراقبة أخطاء تحميل الإعلانات (Live Error Monitor)</h3>
          </div>
          <button
            type="button"
            onClick={() => void handleResetErrors()}
            disabled={resetting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-400/30 bg-rose-500/10 hover:bg-rose-500/20 text-xs text-rose-200 cursor-pointer disabled:opacity-50"
          >
            {resetting ? <RotateCcw className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            <span>تصفير سجل الأخطاء</span>
          </button>
        </div>

        {overview.recentEvents.length === 0 ? (
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-5 text-center text-xs text-emerald-200">
            لا توجد أخطاء تحميل مسجّلة حالياً — جميع الوحدات النشطة تعمل بشكل مستقر.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="pb-2">الوحدة</th>
                  <th className="pb-2">النوع</th>
                  <th className="pb-2">المسار</th>
                  <th className="pb-2">الرسالة</th>
                  <th className="pb-2">الوقت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-slate-200">
                {overview.recentEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="py-2 font-mono text-sky-300">{ev.unitId}</td>
                    <td className="py-2 font-mono text-rose-300">{ev.eventType}</td>
                    <td className="py-2 font-mono text-slate-400" dir="ltr">
                      {ev.routePath}
                    </td>
                    <td className="py-2 text-slate-300 max-w-xs truncate">{ev.message}</td>
                    <td className="py-2 font-mono text-slate-500">
                      {new Date(ev.timestamp).toLocaleString('ar-IQ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
