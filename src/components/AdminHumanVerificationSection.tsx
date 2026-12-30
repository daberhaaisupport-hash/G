import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Globe,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type {
  HumanVerificationPolicy,
  HumanVerificationStats,
} from '../utils/humanVerificationLogic';
import { parseJsonResponse } from '../utils/safeJson';

interface HumanVerificationRuntime {
  isProduction: boolean;
  active: boolean;
  configured: boolean;
  hasSiteKey: boolean;
  hasSecretKey: boolean;
  siteKeySource: 'admin_settings' | 'environment' | 'none';
  effectiveSiteKeyPreview: string | null;
  testKeyDetected: boolean;
  productionBlockedTestKey: boolean;
  activeSuspiciousIps: number;
  secretEnvVarName: string;
  siteEnvVarName: string;
}

interface HumanVerificationEventRow {
  id: number;
  action: string;
  actorEmail: string | null;
  targetId: string | null;
  ipAddress: string | null;
  severity: string;
  details: string | null;
  createdAt: string;
}

interface AdminHumanVerificationOverview {
  policy: HumanVerificationPolicy;
  stats: HumanVerificationStats;
  runtime: HumanVerificationRuntime;
  recentEvents: HumanVerificationEventRow[];
}

const EVENT_LABELS: Record<string, { label: string; cls: string }> = {
  HUMAN_VERIFY_PASSED: {
    label: 'تحقق بشري ناجح',
    cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
  },
  HUMAN_VERIFY_FAILED: {
    label: 'فشل التحقق (رمز غير صالح)',
    cls: 'bg-rose-500/15 text-rose-300 border-rose-400/30',
  },
  HUMAN_VERIFY_MISSING_TOKEN: {
    label: 'طلب بدون رمز تحقق',
    cls: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
  },
  BOT_SUSPICIOUS_AUTH_NO_TOKEN: {
    label: 'اشتباه روبوت (مصادقة مشبوهة)',
    cls: 'bg-rose-500/20 text-rose-200 border-rose-400/40',
  },
  BOT_HONEYPOT_BLOCKED: {
    label: 'حجب روبوت (Honeypot)',
    cls: 'bg-rose-500/20 text-rose-200 border-rose-400/40',
  },
  BOT_FAST_SUBMIT_BLOCKED: {
    label: 'حجب إرسال آلي سريع',
    cls: 'bg-rose-500/20 text-rose-200 border-rose-400/40',
  },
  BOT_REPLAY_BLOCKED: {
    label: 'حجب إعادة استخدام رمز',
    cls: 'bg-rose-500/20 text-rose-200 border-rose-400/40',
  },
  BOT_EXPIRED_TOKEN: {
    label: 'رفض رمز منتهي الصلاحية',
    cls: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
  },
  BOT_HOSTNAME_MISMATCH: {
    label: 'رفض نطاق غير مطابق',
    cls: 'bg-rose-500/20 text-rose-200 border-rose-400/40',
  },
  BOT_ACTION_MISMATCH: {
    label: 'رفض إجراء غير مطابق',
    cls: 'bg-rose-500/20 text-rose-200 border-rose-400/40',
  },
  BOT_RATE_LIMITED: {
    label: 'تجاوز حد المحاولات',
    cls: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
  },
  BOT_RAPID_REPEAT_BLOCKED: {
    label: 'منع إرسال آلي متكرر',
    cls: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
  },
  TURNSTILE_PROVIDER_ERROR: {
    label: 'عطل مؤقت في خدمة التحقق',
    cls: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
  },
  ADMIN_UPDATE_HUMAN_VERIFICATION: {
    label: 'تحديث إعدادات الحماية',
    cls: 'bg-violet-500/15 text-violet-300 border-violet-400/30',
  },
};

const PAGE_LABELS: Record<string, string> = {
  register: 'إنشاء حساب',
  login: 'تسجيل الدخول',
  forgot_password: 'استعادة كلمة المرور',
  suspicious_auth: 'مصادقة مشبوهة',
};

export function AdminHumanVerificationSection() {
  const { apiFetch, refreshPublicConfig } = useAuth();
  const [data, setData] = useState<AdminHumanVerificationOverview | null>(null);
  const [form, setForm] = useState<HumanVerificationPolicy>({
    enabled: true,
    siteKey: '',
    requireOnRegister: true,
    requireOnLogin: true,
    requireOnForgotPassword: true,
    requireOnSuspiciousAuth: true,
    allowedHostnames: [],
    maxRegisterAttemptsPer15Min: 5,
    maxLoginAttemptsPer15Min: 10,
    maxForgotAttemptsPer15Min: 5,
    minSubmitDelayMs: 700,
    tokenMaxAgeSeconds: 300,
    language: 'ar',
  });
  const [hostnamesText, setHostnamesText] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/human-verification');
      const parsed = await parseJsonResponse<AdminHumanVerificationOverview>(
        res,
        'تعذّر جلب إعدادات وإحصائيات التحقق البشري.'
      );
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر جلب إعدادات وإحصائيات التحقق البشري.');
      } else {
        setData(parsed.data);
        setForm(parsed.data.policy);
        setHostnamesText((parsed.data.policy.allowedHostnames || []).join(', '));
      }
    } catch {
      setError('تعذّر الاتصال بالخادم لجلب إعدادات التحقق البشري.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);

    const parsedHostnames = hostnamesText
      .split(/[\n,]+/)
      .map((h) => h.trim())
      .filter(Boolean);

    try {
      const res = await apiFetch('/api/admin/human-verification', {
        method: 'PATCH',
        body: JSON.stringify({
          ...form,
          allowedHostnames: parsedHostnames,
        }),
      });
      const parsed = await parseJsonResponse<AdminHumanVerificationOverview>(
        res,
        'تعذّر حفظ إعدادات نظام التحقق البشري.'
      );
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر حفظ إعدادات نظام التحقق البشري.');
      } else {
        setData(parsed.data);
        setForm(parsed.data.policy);
        setHostnamesText((parsed.data.policy.allowedHostnames || []).join(', '));
        setNotice('تم حفظ إعدادات نظام التحقق البشري (Cloudflare Turnstile) بنجاح.');
        void refreshPublicConfig();
      }
    } catch {
      setError('تعذّر الاتصال بالخادم أثناء حفظ الإعدادات.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-12 flex items-center justify-center gap-2 text-slate-400 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
        <span>جارٍ تحميل مركز حماية التحقق البشري ومكافحة الروبوتات...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-cyan-500/15 border border-cyan-400/30">
            <ShieldCheck className="w-5 h-5 text-cyan-300" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              نظام التحقق من المستخدم البشري ومكافحة الروبوتات (Cloudflare Turnstile)
            </h2>
            <p className="text-xs text-slate-400">
              تحقق خادمي عبر Siteverify + حماية Honeypot وحدود المحاولات + رصد المصادقة المشبوهة
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>تحديث الإحصائيات</span>
        </button>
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

      {data && (
        <>
          {/* Runtime Status Banner */}
          <div
            className={`rounded-2xl glass-panel p-5 border ${
              data.runtime.active
                ? 'border-emerald-400/30 bg-emerald-500/[0.04]'
                : data.runtime.productionBlockedTestKey
                  ? 'border-rose-400/40 bg-rose-500/[0.06]'
                  : 'border-amber-400/35 bg-amber-500/[0.05]'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div
                  className={`p-2.5 rounded-xl border ${
                    data.runtime.active
                      ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-400/30 text-amber-300'
                  }`}
                >
                  <KeyRound className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-sm font-bold text-white">
                      حالة ربط Cloudflare Turnstile
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                        data.runtime.active
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                          : 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                      }`}
                    >
                      {data.runtime.active
                        ? 'مفعّل ويعمل بالكامل'
                        : !data.policy.enabled
                          ? 'موقوف من لوحة الإدارة'
                          : 'بانتظار مفاتيح Cloudflare Turnstile'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-3 text-xs text-slate-300">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          data.runtime.hasSiteKey ? 'bg-emerald-400' : 'bg-amber-400'
                        }`}
                      />
                      Site Key (واجهة عامة):{' '}
                      <strong className="text-white">
                        {data.runtime.hasSiteKey
                          ? data.runtime.effectiveSiteKeyPreview
                          : 'غير مُضاف'}
                      </strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          data.runtime.hasSecretKey ? 'bg-emerald-400' : 'bg-amber-400'
                        }`}
                      />
                      Secret Key (خادم فقط):{' '}
                      <strong className="text-white">
                        {data.runtime.hasSecretKey ? 'مهيأ بأمان في بيئة الخادم' : 'غير مهيأ في Secrets'}
                      </strong>
                    </span>
                  </div>

                  <p className="text-xs text-slate-400 leading-relaxed">
                    لأمان المنصة: يُخزَّن المفتاح السري{' '}
                    <code className="font-mono text-sky-300" dir="ltr">
                      TURNSTILE_SECRET_KEY
                    </code>{' '}
                    في متغيرات البيئة على الخادم فقط ولا يُرسل أو يُعرض في المتصفح أبداً. حتى اكتمال
                    المفاتيح، تبقى حماية Honeypot وحدود المحاولات فعّالة دون تعطيل دخول المستخدمين
                    الحقيقيين.
                  </p>

                  {data.runtime.testKeyDetected && (
                    <div className="mt-2 p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-200 text-xs flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
                      <span>
                        تحذير: تم رصد مفتاح Cloudflare Turnstile تجريبي. يُمنع استخدام المفاتيح
                        التجريبية في بيئة الإنتاج — يرجى استخدام مفاتيح حقيقية من لوحة Cloudflare.
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* KPI Statistics Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              {
                label: 'المحاولات الناجحة',
                value: data.stats.totalPassed,
                color: 'text-emerald-300',
              },
              {
                label: 'المحاولات الفاشلة',
                value: data.stats.totalFailed,
                color: 'text-rose-300',
              },
              {
                label: 'حالات الاشتباه بالروبوتات',
                value: data.stats.botSuspectedCount,
                color: 'text-amber-300',
              },
              {
                label: 'حجب Honeypot / تكرار / انتهاء',
                value:
                  data.stats.honeypotBlockedCount +
                  data.stats.replayBlockedCount +
                  data.stats.expiredBlockedCount,
                color: 'text-violet-300',
              },
              {
                label: 'حجب تجاوز الحد (Rate Limit)',
                value: data.stats.rateLimitedCount,
                color: 'text-sky-300',
              },
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-2xl glass-panel p-4">
                <div className="text-xs text-slate-400">{kpi.label}</div>
                <div className={`font-display text-2xl font-bold mt-1.5 tabular-nums ${kpi.color}`}>
                  {kpi.value}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Configuration Form */}
      <form onSubmit={handleSave} className="rounded-2xl glass-panel p-5 sm:p-6 space-y-6">
        {/* Master Enable Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            {form.enabled ? (
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            ) : (
              <ShieldOff className="w-5 h-5 text-amber-400" />
            )}
            <div>
              <h3 className="font-display text-sm font-bold text-white">
                تفعيل نظام التحقق من المستخدم البشري (Cloudflare Turnstile)
              </h3>
              <p className="text-xs text-slate-400">
                تشغيل أو إيقاف التحقق التلقائي على واجهات المصادقة مع إبقاء Honeypot وحدود الأمان نشطة
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={form.enabled}
            onClick={() => setForm((prev) => ({ ...prev, enabled: !prev.enabled }))}
            className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors ${
              form.enabled
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                : 'bg-slate-800 text-slate-300 border-white/15'
            }`}
          >
            {form.enabled ? 'مفعّل' : 'متوقف مؤقتاً'}
          </button>
        </div>

        {/* Page Protection Toggles */}
        <div className="space-y-3">
          <h3 className="font-display text-sm font-bold text-white">
            الصفحات والعمليات التي يتطلب فيها التحقق
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              {
                key: 'requireOnRegister' as const,
                title: 'صفحة إنشاء حساب جديد',
                desc: 'منع إنشاء الحسابات الوهمية والآلية عبر POST /api/auth/register',
              },
              {
                key: 'requireOnLogin' as const,
                title: 'صفحة تسجيل الدخول',
                desc: 'حماية تسجيل الدخول من هجمات التخمين وملء بيانات الاعتماد',
              },
              {
                key: 'requireOnForgotPassword' as const,
                title: 'صفحة استعادة كلمة المرور',
                desc: 'منع إساءة استخدام طلبات إعادة تعيين كلمة المرور الآلية',
              },
              {
                key: 'requireOnSuspiciousAuth' as const,
                title: 'طلبات المصادقة المشبوهة',
                desc: 'تصعيد التحقق تلقائياً عند رصد محاولات فاشلة متكررة من نفس العنوان',
              },
            ].map((item) => {
              const active = form[item.key];
              return (
                <div
                  key={item.key}
                  className="p-3.5 rounded-xl bg-[#070B14]/70 border border-white/10 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-bold text-white">{item.title}</div>
                    <p className="text-[11px] text-slate-400 mt-0.5">{item.desc}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={active}
                    aria-label={item.title}
                    onClick={() => setForm((prev) => ({ ...prev, [item.key]: !prev[item.key] }))}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border shrink-0 transition-colors ${
                      active
                        ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40'
                        : 'bg-slate-800/80 text-slate-400 border-white/10'
                    }`}
                  >
                    {active ? 'مطلوب' : 'معطّل'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Public Site Key, Language & Hostnames */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-white/10">
          <div className="space-y-1.5">
            <label htmlFor="hv-site-key" className="block text-xs font-medium text-slate-300">
              Cloudflare Turnstile Site Key (المفتاح العام للواجهة فقط)
            </label>
            <input
              id="hv-site-key"
              type="text"
              dir="ltr"
              value={form.siteKey}
              onChange={(e) => setForm((prev) => ({ ...prev, siteKey: e.target.value }))}
              placeholder="0x4AAAAAAA..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070B14] border border-white/15 text-xs sm:text-sm text-white font-mono focus:outline-none focus:border-sky-400"
            />
            <p className="text-[11px] text-slate-500">
              يمكن تركه فارغاً لاستخدام{' '}
              <code className="font-mono text-slate-400">TURNSTILE_SITE_KEY</code> من متغيرات
              البيئة. لا تضع Secret Key هنا أبداً.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="hv-hostnames" className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
              <Globe className="w-3.5 h-3.5 text-sky-400" />
              <span>النطاقات المسموحة للتحقق (اختياري، مفصولة بفاصلة)</span>
            </label>
            <input
              id="hv-hostnames"
              type="text"
              dir="ltr"
              value={hostnamesText}
              onChange={(e) => setHostnamesText(e.target.value)}
              placeholder="daberha.ai, *.daberha.ai"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070B14] border border-white/15 text-xs sm:text-sm text-white font-mono focus:outline-none focus:border-sky-400"
            />
            <p className="text-[11px] text-slate-500">
              عند تركه فارغاً يتم التحقق تلقائياً من مطابقة نطاق الطلب الحالي و APP_URL.
            </p>
          </div>
        </div>

        {/* Rate Limits & Language */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="hv-reg-limit" className="block text-xs font-medium text-slate-300">
              حد محاولات التسجيل / 15د
            </label>
            <input
              id="hv-reg-limit"
              type="number"
              min={2}
              max={50}
              value={form.maxRegisterAttemptsPer15Min}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  maxRegisterAttemptsPer15Min: Number(e.target.value) || 5,
                }))
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070B14] border border-white/15 text-sm text-white font-mono focus:outline-none focus:border-sky-400"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="hv-login-limit" className="block text-xs font-medium text-slate-300">
              حد محاولات الدخول / 15د
            </label>
            <input
              id="hv-login-limit"
              type="number"
              min={3}
              max={60}
              value={form.maxLoginAttemptsPer15Min}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  maxLoginAttemptsPer15Min: Number(e.target.value) || 10,
                }))
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070B14] border border-white/15 text-sm text-white font-mono focus:outline-none focus:border-sky-400"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="hv-min-delay" className="block text-xs font-medium text-slate-300">
              أدنى زمن لتعبئة النموذج (ms)
            </label>
            <input
              id="hv-min-delay"
              type="number"
              min={0}
              max={5000}
              step={100}
              value={form.minSubmitDelayMs}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  minSubmitDelayMs: Math.max(0, Number(e.target.value) || 0),
                }))
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070B14] border border-white/15 text-sm text-white font-mono focus:outline-none focus:border-sky-400"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="hv-lang" className="block text-xs font-medium text-slate-300">
              لغة عنصر التحقق
            </label>
            <select
              id="hv-lang"
              value={form.language}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  language: e.target.value as 'auto' | 'ar' | 'en',
                }))
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070B14] border border-white/15 text-sm text-white focus:outline-none focus:border-sky-400"
            >
              <option value="ar">العربية (ar)</option>
              <option value="en">الإنجليزية (en)</option>
              <option value="auto">تلقائي حسب المتصفح (auto)</option>
            </select>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl neon-btn-primary text-xs sm:text-sm font-semibold disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>حفظ إعدادات التحقق البشري</span>
          </button>
        </div>
      </form>

      {/* Bot Suspicion & Verification Audit Log */}
      {data && (
        <div className="rounded-2xl glass-panel p-5 overflow-x-auto space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-amber-400" />
              <h3 className="font-display text-sm font-bold text-white">
                سجل حالات الاشتباه بالروبوتات ومحاولات التحقق (آخر {data.recentEvents.length} حدث)
              </h3>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
              <ShieldAlert className="w-3.5 h-3.5 text-cyan-400" />
              <span>عناوين IP قيد المراقبة حالياً: {data.runtime.activeSuspiciousIps}</span>
            </span>
          </div>

          {data.recentEvents.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">
              لا توجد محاولات تحقق أو حالات اشتباه مسجلة حتى الآن.
            </p>
          ) : (
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="pb-2.5">الحدث</th>
                  <th className="pb-2.5">الصفحة</th>
                  <th className="pb-2.5">الحساب / IP</th>
                  <th className="pb-2.5">التفاصيل</th>
                  <th className="pb-2.5">الوقت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {data.recentEvents.map((ev) => {
                  const badge = EVENT_LABELS[ev.action] || {
                    label: ev.action,
                    cls: 'bg-slate-800 text-slate-300 border-white/10',
                  };
                  return (
                    <tr key={ev.id} className="text-slate-200">
                      <td className="py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold border ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-2.5 text-slate-300 whitespace-nowrap">
                        {ev.targetId ? PAGE_LABELS[ev.targetId] || ev.targetId : '—'}
                      </td>
                      <td className="py-2.5 font-mono text-slate-400" dir="ltr">
                        {ev.actorEmail || ev.ipAddress || '—'}
                      </td>
                      <td className="py-2.5 text-slate-400 max-w-sm truncate">
                        {ev.details || '—'}
                      </td>
                      <td className="py-2.5 font-mono text-slate-500 whitespace-nowrap">
                        {new Date(ev.createdAt).toLocaleString('ar-IQ')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
