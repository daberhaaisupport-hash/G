import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Lock,
  RefreshCw,
  Save,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  POLICY_PLAN_TIERS,
  type CentralModelPermissionsConfig,
  type ModelCategory,
  type ModelPermissionEntry,
  type PolicyPlanTier,
} from '../utils/modelAccessPolicy';
import { parseJsonResponse } from '../utils/safeJson';

type ProviderAvailabilityMap = Record<
  'auto' | 'gemini' | 'groq' | 'openrouter' | 'nvidia' | 'anthropic',
  boolean
>;

const TIER_LABELS_AR: Record<PolicyPlanTier, string> = {
  free: 'Free · مجاني',
  basic: 'Basic · أساسي',
  pro: 'Pro · احترافي',
  ultra: 'Ultra · فائق',
};

const CATEGORY_LABELS_AR: Record<'all' | ModelCategory, string> = {
  all: 'جميع النماذج',
  engine: 'محركات الدردشة',
  mode: 'أوضاع الذكاء',
  media: 'الوسائط',
  agent: 'الوكلاء',
  api: 'مركز API',
};

export function AdminModelPermissionsTab() {
  const { apiFetch } = useAuth();
  const [config, setConfig] = useState<CentralModelPermissionsConfig | null>(null);
  const [providerAvailability, setProviderAvailability] = useState<ProviderAvailabilityMap | null>(
    null
  );
  const [categoryFilter, setCategoryFilter] = useState<'all' | ModelCategory>('all');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/model-permissions');
      const parsed = await parseJsonResponse<{
        config: CentralModelPermissionsConfig;
        providerAvailability: ProviderAvailabilityMap;
      }>(res, 'تعذّر تحميل إعدادات صلاحيات النماذج.');
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر تحميل إعدادات صلاحيات النماذج.');
        return;
      }
      setConfig(parsed.data.config);
      setProviderAvailability(parsed.data.providerAvailability);
    } catch {
      setError('تعذّر الاتصال بالخادم أثناء تحميل صلاحيات النماذج.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const updateModelEntry = (
    modelId: string,
    updater: (entry: ModelPermissionEntry) => ModelPermissionEntry
  ) => {
    setConfig((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        models: prev.models.map((m) => (m.id === modelId ? updater(m) : m)),
      };
    });
    setNotice(null);
  };

  const updatePlanLimitField = (
    tier: PolicyPlanTier,
    field:
      | 'dailyMessages'
      | 'rpmLimit'
      | 'monthlyLimit'
      | 'advancedModelDailyLimit'
      | 'apiDailyLimit'
      | 'apiRpmLimit',
    rawValue: string
  ) => {
    const parsedNum = Number(rawValue);
    if (!Number.isFinite(parsedNum) || parsedNum < 0) return;
    setConfig((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        planLimits: {
          ...prev.planLimits,
          [tier]: {
            ...prev.planLimits[tier],
            [field]: Math.round(parsedNum),
          },
        },
      };
    });
    setNotice(null);
  };

  const handleSave = async () => {
    if (!config) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/admin/model-permissions', {
        method: 'PATCH',
        body: JSON.stringify(config),
      });
      const parsed = await parseJsonResponse<{
        ok?: boolean;
        config?: CentralModelPermissionsConfig;
        providerAvailability?: ProviderAvailabilityMap;
        message?: string;
        error?: string;
      }>(res, 'تعذّر حفظ صلاحيات النماذج.');
      if (!parsed.ok || !parsed.data?.config) {
        setError(parsed.errorAr || 'تعذّر حفظ صلاحيات النماذج.');
        return;
      }
      setConfig(parsed.data.config);
      if (parsed.data.providerAvailability) {
        setProviderAvailability(parsed.data.providerAvailability);
      }
      setNotice(
        parsed.data.message || 'تم حفظ صلاحيات نماذج الذكاء الاصطناعي وحدود الباقات وتفعيلها فوراً.'
      );
    } catch {
      setError('حدث خطأ في الاتصال أثناء حفظ الصلاحيات.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-slate-400">
        جارٍ تحميل إدارة صلاحيات نماذج الذكاء الاصطناعي...
      </div>
    );
  }

  if (!config) {
    return (
      <div className="rounded-2xl glass-panel p-6 text-center space-y-3">
        <p className="text-sm text-rose-300">{error || 'تعذّر تحميل إعدادات صلاحيات النماذج.'}</p>
        <button
          type="button"
          onClick={() => void loadConfig()}
          className="px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const filteredModels =
    categoryFilter === 'all'
      ? config.models
      : config.models.filter((m) => m.category === categoryFilter);

  return (
    <div className="space-y-6" data-testid="admin-model-permissions-tab">
      {/* Header & Save Action */}
      <div className="rounded-2xl glass-panel border border-sky-400/20 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Cpu className="w-5 h-5 text-sky-400" />
            <h2 className="font-display text-lg font-bold text-white">
              إدارة صلاحيات نماذج الذكاء الاصطناعي
            </h2>
          </div>
          <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
            تحكّم مركزي مباشر في النماذج المسموحة لكل باقة (Free / Basic / Pro / Ultra)، تفعيل أو تعطيل النماذج،
            تحديد الأولوية، وتعديل حدود الاستخدام اليومية والشهرية وحدود API — تُطبَّق فوراً على الموقع وتطبيق Android ومركز API.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadConfig()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-glass text-xs text-slate-200"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>تحديث الحالة</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'جارٍ الحفظ...' : 'حفظ وتطبيق الصلاحيات فوراً'}</span>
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

      {/* Live Provider Availability Strip */}
      {providerAvailability && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {(
            [
              { key: 'auto', label: 'التوجيه الذكي' },
              { key: 'groq', label: 'Groq' },
              { key: 'gemini', label: 'Gemini' },
              { key: 'openrouter', label: 'OpenRouter' },
              { key: 'nvidia', label: 'DABERHA ULTRA' },
              { key: 'anthropic', label: 'Anthropic' },
            ] as const
          ).map((item) => {
            const online = providerAvailability[item.key];
            return (
              <div
                key={item.key}
                className="rounded-xl glass-card border border-white/10 p-3 flex items-center justify-between gap-2"
              >
                <span className="text-xs font-semibold text-slate-200">{item.label}</span>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                    online
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/25'
                      : 'bg-slate-800/80 text-slate-400 border border-white/10'
                  }`}
                >
                  {online ? 'مهيأ ومتاح' : 'غير مهيأ'}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Unified Per-Plan Usage Limits Editor */}
      <div className="rounded-2xl glass-panel border border-white/10 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-sky-400" />
          <h3 className="font-display text-sm font-bold text-white">
            حدود الاستخدام الموحّدة لكل باقة (الموقع + التطبيق + مركز API)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="py-2.5 pe-3">الباقة</th>
                <th className="py-2.5 px-2">الرسائل اليومية</th>
                <th className="py-2.5 px-2">الطلبات/دقيقة (RPM)</th>
                <th className="py-2.5 px-2">الحد الشهري</th>
                <th className="py-2.5 px-2">النماذج المتقدمة/يوم</th>
                <th className="py-2.5 px-2">حد API اليومي</th>
                <th className="py-2.5 px-2">API RPM</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {POLICY_PLAN_TIERS.map((tier) => {
                const lim = config.planLimits[tier];
                return (
                  <tr key={tier} className="text-slate-200">
                    <td className="py-2.5 pe-3 font-semibold text-white whitespace-nowrap">
                      {TIER_LABELS_AR[tier]}
                    </td>
                    {(
                      [
                        'dailyMessages',
                        'rpmLimit',
                        'monthlyLimit',
                        'advancedModelDailyLimit',
                        'apiDailyLimit',
                        'apiRpmLimit',
                      ] as const
                    ).map((field) => (
                      <td key={field} className="py-2 px-2">
                        <input
                          type="number"
                          min={field === 'advancedModelDailyLimit' ? 0 : 1}
                          value={lim[field]}
                          onChange={(e) => updatePlanLimitField(tier, field, e.target.value)}
                          aria-label={`${tier}-${field}`}
                          className="w-24 px-2.5 py-1.5 rounded-lg bg-[#09152E] border border-sky-400/20 text-xs text-white font-mono text-center focus:outline-none focus:border-sky-400"
                        />
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Central Registered Models Permissions Matrix */}
      <div className="rounded-2xl glass-panel border border-white/10 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-sky-400" />
            <h3 className="font-display text-sm font-bold text-white">
              جدول صلاحيات النماذج المسجّلة ({filteredModels.length})
            </h3>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'engine', 'mode', 'media', 'agent', 'api'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  categoryFilter === cat
                    ? 'neon-btn-primary'
                    : 'neon-btn-glass text-slate-300 hover:text-white'
                }`}
              >
                {CATEGORY_LABELS_AR[cat]}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="py-2.5 pe-3">النموذج / المعرّف</th>
                <th className="py-2.5 px-2">المزوّد والحالة</th>
                <th className="py-2.5 px-2 text-center">مفعّل</th>
                <th className="py-2.5 px-2 text-center">الأولوية</th>
                <th className="py-2.5 px-2 text-center">Free</th>
                <th className="py-2.5 px-2 text-center">Basic</th>
                <th className="py-2.5 px-2 text-center">Pro</th>
                <th className="py-2.5 px-2 text-center">Ultra</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {filteredModels.map((entry) => {
                const providerOnline = providerAvailability
                  ? providerAvailability[entry.provider]
                  : true;
                return (
                  <tr key={entry.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 pe-3">
                      <div className="font-semibold text-white flex items-center gap-1.5">
                        <span>{entry.displayNameAr}</span>
                        {entry.isPaidCostModel && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-400/25 text-[10px]">
                            <Lock className="w-2.5 h-2.5" />
                            مدفوع
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">{entry.id}</div>
                    </td>
                    <td className="py-3 px-2 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-medium ${
                          providerOnline
                            ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-400/25'
                            : 'bg-rose-500/10 text-rose-300 border border-rose-400/25'
                        }`}
                      >
                        {entry.provider.toUpperCase()} · {providerOnline ? 'متاح' : 'غير مهيأ'}
                      </span>
                    </td>
                    <td className="py-3 px-2 text-center">
                      <input
                        type="checkbox"
                        checked={entry.enabled}
                        onChange={(e) =>
                          updateModelEntry(entry.id, (m) => ({
                            ...m,
                            enabled: e.target.checked,
                          }))
                        }
                        aria-label={`enable-${entry.id}`}
                        className="w-4 h-4 accent-sky-400 cursor-pointer"
                      />
                    </td>
                    <td className="py-3 px-2 text-center">
                      <input
                        type="number"
                        min={1}
                        max={999}
                        value={entry.priority}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v >= 1 && v <= 999) {
                            updateModelEntry(entry.id, (m) => ({ ...m, priority: Math.round(v) }));
                          }
                        }}
                        aria-label={`priority-${entry.id}`}
                        className="w-16 px-2 py-1 rounded-lg bg-[#09152E] border border-white/15 text-center font-mono text-white"
                      />
                    </td>
                    {POLICY_PLAN_TIERS.map((tier) => {
                      const lockedFreePaid = tier === 'free' && entry.isPaidCostModel;
                      return (
                        <td key={tier} className="py-3 px-2 text-center">
                          <input
                            type="checkbox"
                            disabled={lockedFreePaid}
                            title={
                              lockedFreePaid
                                ? 'يُمنع تفعيل النماذج ذات التكلفة المدفوعة للخطة المجانية حمايةً للتكاليف.'
                                : `السماح لباقة ${tier.toUpperCase()}`
                            }
                            checked={lockedFreePaid ? false : entry.allowedPlans[tier]}
                            onChange={(e) =>
                              updateModelEntry(entry.id, (m) => ({
                                ...m,
                                allowedPlans: {
                                  ...m.allowedPlans,
                                  [tier]: e.target.checked,
                                },
                              }))
                            }
                            aria-label={`plan-${tier}-${entry.id}`}
                            className="w-4 h-4 accent-sky-400 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
