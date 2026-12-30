import React, { useState } from 'react';
import {
  Activity,
  Bot,
  Check,
  Copy,
  DollarSign,
  Download,
  FileText,
  Globe2,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AdsterraRevenueSnapshot,
  PromotionAuditLogEntry,
  PromotionEngineSettings,
  PromotionTrafficEvent,
  RealTrafficAnalyticsSummary,
  SavedPromotionAiReport,
} from '../../utils/globalPromotionLogic';

interface TrafficViewProps {
  summary: RealTrafficAnalyticsSummary;
  recentEvents: PromotionTrafficEvent[];
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function PromotionTrafficAnalyticsView({
  summary,
  recentEvents,
  apiFetch,
  onNotify,
}: TrafficViewProps) {
  const [utmForm, setUtmForm] = useState({
    landingPath: '/',
    source: 'telegram',
    medium: 'organic_promo',
    campaign: 'daberha_global_intro',
    content: 'ar_launch',
  });
  const [builtUrl, setBuiltUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const handleBuildUtm = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/promotion/admin/utm/build', {
      method: 'POST',
      body: JSON.stringify(utmForm),
    });
    const data = await res.json();
    if (res.ok && data.url) {
      setBuiltUrl(data.url);
      onNotify('تم إنشاء رابط UTM فريد جاهز للمشاركة والتتبع الحقيقي.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Honest Real Data Banner + KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {[
          { label: 'إجمالي الزيارات الحقيقية', value: summary.totalVisits.toLocaleString() },
          { label: 'الزوار الفريدون', value: summary.uniqueVisitors.toLocaleString() },
          { label: 'التحويلات / التسجيلات', value: summary.totalConversions.toLocaleString() },
          { label: 'معدل التفاعل', value: `${summary.engagementRatePercent}%` },
          { label: 'متوسط مدة الجلسة', value: `${summary.avgSessionDurationSec}s` },
          { label: 'معدل العودة', value: `${summary.returnRatePercent}%` },
        ].map((kpi) => (
          <div key={kpi.label} className="glass-panel rounded-2xl p-4 border border-white/10">
            <div className="text-[11px] text-slate-400">{kpi.label}</div>
            <div className="text-xl font-bold text-white tabular-nums mt-1">{kpi.value}</div>
          </div>
        ))}
      </div>

      {/* UTM Link Builder */}
      <form onSubmit={handleBuildUtm} className="glass-panel rounded-2xl p-5 border border-white/10 space-y-3">
        <div className="flex items-center gap-2">
          <Link2 className="w-4 h-4 text-sky-400" />
          <h3 className="text-sm font-bold text-white">مولّد روابط التتبع الحقيقية (UTM Builder)</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
          <input
            value={utmForm.landingPath}
            onChange={(e) => setUtmForm({ ...utmForm, landingPath: e.target.value })}
            placeholder="/download"
            className="px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white font-mono"
          />
          <input
            value={utmForm.source}
            onChange={(e) => setUtmForm({ ...utmForm, source: e.target.value })}
            placeholder="utm_source (reddit, x...)"
            className="px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
          />
          <input
            value={utmForm.medium}
            onChange={(e) => setUtmForm({ ...utmForm, medium: e.target.value })}
            placeholder="utm_medium"
            className="px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
          />
          <input
            value={utmForm.campaign}
            onChange={(e) => setUtmForm({ ...utmForm, campaign: e.target.value })}
            placeholder="utm_campaign"
            className="px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer"
          >
            توليد رابط UTM
          </button>
        </div>
        {builtUrl && (
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950/80 border border-sky-500/25">
            <span className="text-xs font-mono text-sky-300 truncate flex-1" dir="ltr">
              {builtUrl}
            </span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(builtUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 text-xs text-white cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>نسخ</span>
            </button>
          </div>
        )}
      </form>

      {/* Breakdown Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel rounded-2xl p-4 border border-white/10 space-y-2.5">
          <h4 className="text-xs font-bold text-white">مصادر الزيارات (utm_source)</h4>
          {summary.bySource.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">لا توجد زيارات UTM مسجّلة بعد (بيانات حقيقية فقط).</p>
          ) : (
            <div className="space-y-2">
              {summary.bySource.slice(0, 8).map((row) => (
                <div key={row.source} className="flex items-center justify-between text-xs">
                  <span className="text-slate-200 font-mono">{row.source}</span>
                  <span className="text-sky-300 tabular-nums font-semibold">
                    {row.visits} زيارة · {row.conversions} تسجيل
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-panel rounded-2xl p-4 border border-white/10 space-y-2.5">
          <h4 className="text-xs font-bold text-white">الدول</h4>
          {summary.byCountry.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">ستظهر الدول الحقيقية فور وصول الزوار.</p>
          ) : (
            <div className="space-y-2">
              {summary.byCountry.slice(0, 8).map((row) => (
                <div key={row.country} className="flex items-center justify-between text-xs">
                  <span className="text-slate-200 font-mono">{row.country}</span>
                  <span className="text-slate-300 tabular-nums">
                    {row.visits} ({row.sharePercent}%)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-panel rounded-2xl p-4 border border-white/10 space-y-2.5">
          <h4 className="text-xs font-bold text-white">الأجهزة</h4>
          {summary.byDevice.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">لا توجد بيانات أجهزة بعد.</p>
          ) : (
            <div className="space-y-2">
              {summary.byDevice.map((row) => (
                <div key={row.device} className="flex items-center justify-between text-xs">
                  <span className="text-slate-200 uppercase">{row.device}</span>
                  <span className="text-slate-300 tabular-nums">
                    {row.visits} ({row.sharePercent}%)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-panel rounded-2xl p-4 border border-white/10 space-y-2.5">
          <h4 className="text-xs font-bold text-white">أكثر الصفحات زيارة</h4>
          {summary.topPages.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">لا توجد صفحات مسجّلة بعد.</p>
          ) : (
            <div className="space-y-2">
              {summary.topPages.slice(0, 8).map((row) => (
                <div key={row.path} className="flex items-center justify-between text-xs">
                  <span className="text-slate-200 font-mono truncate max-w-[140px]" dir="ltr">{row.path}</span>
                  <span className="text-sky-300 tabular-nums font-semibold">{row.visits}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {recentEvents.length > 0 && (
        <div className="glass-panel rounded-2xl border border-white/10 overflow-hidden">
          <div className="px-4 py-3 border-b border-white/10 text-xs font-bold text-white">
            أحدث زيارات UTM الحقيقية المسجّلة ({recentEvents.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-950/60 text-slate-400">
                <tr>
                  <th className="py-2.5 px-4 text-start">الوقت</th>
                  <th className="py-2.5 px-3 text-start">المصدر</th>
                  <th className="py-2.5 px-3 text-start">الحملة</th>
                  <th className="py-2.5 px-3 text-start">الصفحة</th>
                  <th className="py-2.5 px-3 text-start">الدولة / الجهاز</th>
                  <th className="py-2.5 px-4 text-end">المدة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {recentEvents.slice(0, 12).map((ev) => (
                  <tr key={ev.id}>
                    <td className="py-2.5 px-4 text-slate-400 tabular-nums">{new Date(ev.timestamp).toLocaleString('ar-IQ')}</td>
                    <td className="py-2.5 px-3 font-mono text-sky-300">{ev.utmSource}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-300">{ev.utmCampaign}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-300" dir="ltr">{ev.landingPath}</td>
                    <td className="py-2.5 px-3 text-slate-300">{ev.countryCode} · {ev.deviceType}</td>
                    <td className="py-2.5 px-4 text-end tabular-nums text-slate-200">{ev.durationSec}s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

interface RevenueViewProps {
  revenue: AdsterraRevenueSnapshot;
  siteUnitsSummary: {
    masterEnabled: boolean;
    enabledUnitsCount: number;
    totalUnitsCount: number;
    totalImpressions: number;
    totalErrors: number;
    errorRatePercent: number;
  };
  unitStatuses: Array<{
    id: string;
    codeConfigured: boolean;
    healthStatus: string;
    stats: { impressions: number; errors: number; timeouts: number };
  }>;
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function PromotionRevenueAnalyticsView({
  revenue,
  siteUnitsSummary,
  unitStatuses,
  apiFetch,
  onRefresh,
  onNotify,
}: RevenueViewProps) {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKeyInput.trim()) return;
    setBusy(true);
    try {
      const res = await apiFetch('/api/promotion/admin/revenue/adsterra-key', {
        method: 'POST',
        body: JSON.stringify({ apiKey: apiKeyInput.trim() }),
      });
      const data = await res.json();
      if (data.revenue?.apiConnected) {
        onNotify('تم ربط ومزامنة Adsterra Publisher API الرسمي بنجاح!');
        setApiKeyInput('');
      } else {
        onNotify(data.revenue?.lastSyncError || data.error || 'تعذّرت مزامنة مفتاح Adsterra.', true);
      }
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleResync = async () => {
    setBusy(true);
    try {
      const res = await apiFetch('/api/promotion/admin/revenue/adsterra-sync', { method: 'POST' });
      const data = await res.json();
      if (data.revenue?.apiConnected) {
        onNotify('تم تحديث بيانات الأرباح الفعلية من Adsterra API.');
      } else {
        onNotify(data.revenue?.lastSyncError || data.error || 'فشل التحديث.', true);
      }
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      const res = await apiFetch('/api/promotion/admin/revenue/adsterra-key', { method: 'DELETE' });
      if (res.ok) {
        onNotify('تم حذف مفتاح Adsterra API المشفر (إعدادات إعلانات الموقع لم تتأثر).');
        await onRefresh();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Policy Compliance Banner */}
      <div className="p-4 rounded-2xl bg-sky-500/10 border border-sky-400/25 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
        <div className="text-xs text-slate-200 leading-relaxed">
          <div className="font-bold text-white mb-0.5">ضوابط الامتثال الصارمة لأرباح Adsterra</div>
          <p>{revenue.complianceNoticeAr}</p>
        </div>
      </div>

      {/* Actual API Revenue KPIs (NEVER fabricated) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          {
            label: 'الأرباح الفعلية (Adsterra API)',
            value: revenue.apiConnected && revenue.totals.revenueUsd !== null ? `$${revenue.totals.revenueUsd.toFixed(2)}` : 'غير متصل',
            sub: revenue.apiConnected ? 'آخر 30 يوماً (فعلي)' : 'اربط API الرسمي لعرض الأرباح',
          },
          {
            label: 'RPM الفعلي',
            value: revenue.apiConnected && revenue.totals.rpmUsd !== null ? `$${revenue.totals.rpmUsd.toFixed(3)}` : '—',
            sub: 'عائد كل 1000 ظهور',
          },
          {
            label: 'CTR الفعلي',
            value: revenue.apiConnected && revenue.totals.ctrPercent !== null ? `${revenue.totals.ctrPercent}%` : '—',
            sub: 'نسبة النقر الرسمية',
          },
          {
            label: 'مرات ظهور الموقع الحقيقية',
            value: siteUnitsSummary.totalImpressions.toLocaleString(),
            sub: `${siteUnitsSummary.enabledUnitsCount}/${siteUnitsSummary.totalUnitsCount} وحدات مفعّلة`,
          },
          {
            label: 'سلامة عرض الإعلانات',
            value: `${(100 - siteUnitsSummary.errorRatePercent).toFixed(1)}%`,
            sub: `معدل أخطاء ${siteUnitsSummary.errorRatePercent}%`,
          },
        ].map((card) => (
          <div key={card.label} className="glass-panel rounded-2xl p-4 border border-white/10">
            <div className="text-[11px] text-slate-400">{card.label}</div>
            <div className="text-xl font-bold text-white tabular-nums mt-1">{card.value}</div>
            <div className="text-[10px] text-slate-500 mt-1">{card.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Official Adsterra API Connector */}
        <div className="lg:col-span-5 glass-panel rounded-2xl p-5 border border-white/10 space-y-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-bold text-white">ربط Adsterra Publisher API الرسمي (اختياري)</h3>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            يعرض هذا القسم الأرباح الفعلية من <span className="font-mono text-slate-300">api3.adsterratools.com</span> فقط بعد إدخال مفتاحك الرسمي، ويُشفّر المفتاح على الخادم دون المساس بإعدادات الوحدات الحالية.
          </p>

          {revenue.apiKeyHint && (
            <div className="p-3 rounded-xl bg-slate-950/60 border border-white/10 text-xs space-y-1">
              <div className="text-slate-200">
                المفتاح المحفوظ: <span className="font-mono text-sky-300">{revenue.apiKeyHint}</span>
              </div>
              <div className="text-[11px] text-slate-400">
                الحالة: {revenue.apiConnected ? 'متصل — بيانات فعلية' : 'غير متزامن'}
                {revenue.lastSyncAt && ` · آخر مزامنة: ${new Date(revenue.lastSyncAt).toLocaleString('ar-IQ')}`}
              </div>
              {revenue.lastSyncError && <div className="text-[11px] text-rose-300">{revenue.lastSyncError}</div>}
              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleResync()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500/15 text-sky-200 text-[11px] cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} /> مزامنة الآن
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDisconnect()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 text-rose-300 text-[11px] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" /> إزالة المفتاح
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleSaveKey} className="space-y-2.5">
            <input
              type="password"
              required
              autoComplete="off"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="أدخل مفتاح Adsterra Publisher API Key..."
              className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white font-mono"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <DollarSign className="w-3.5 h-3.5" />}
              <span>تشفير المفتاح ومزامنة الأرباح الفعلية</span>
            </button>
          </form>
        </div>

        {/* Read-Only Existing Adsterra Unit Performance */}
        <div className="lg:col-span-7 glass-panel rounded-2xl p-5 border border-white/10 space-y-3">
          <h3 className="text-sm font-bold text-white">
            أداء وحدات Adsterra الحالية على الموقع (قراءة فقط — الإعدادات محمية)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="text-slate-400 border-b border-white/10">
                <tr>
                  <th className="py-2.5 px-2.5 text-start">الوحدة</th>
                  <th className="py-2.5 px-2.5 text-start">التهيئة</th>
                  <th className="py-2.5 px-2.5 text-start">الحالة</th>
                  <th className="py-2.5 px-2.5 text-end">مرات الظهور</th>
                  <th className="py-2.5 px-2.5 text-end">الأخطاء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {unitStatuses.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 px-2.5 font-mono text-slate-200 whitespace-nowrap" dir="ltr">{u.id}</td>
                    <td className="py-2.5 px-2.5 text-slate-400 whitespace-nowrap">{u.codeConfigured ? 'مضبوطة' : 'غير مضبوطة'}</td>
                    <td className="py-2.5 px-2.5 text-slate-300 whitespace-nowrap">{u.healthStatus}</td>
                    <td className="py-2.5 px-2.5 text-end tabular-nums text-sky-300 font-semibold">{u.stats.impressions}</td>
                    <td className="py-2.5 px-2.5 text-end tabular-nums text-slate-400">{u.stats.errors + u.stats.timeouts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {revenue.apiConnected && revenue.byCountry.length > 0 && (
            <div className="pt-3 border-t border-white/10">
              <h4 className="text-xs font-bold text-white mb-2">أعلى الدول ربحاً (بيانات API الفعلية)</h4>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {revenue.byCountry.slice(0, 6).map((c) => (
                  <div key={c.dimension} className="p-2.5 rounded-xl bg-slate-950/60 border border-white/5 text-xs">
                    <div className="font-mono text-slate-300">{c.dimension}</div>
                    <div className="text-emerald-300 font-bold tabular-nums">${c.revenueUsd.toFixed(3)}</div>
                    <div className="text-[10px] text-slate-500 tabular-nums">CPM ${c.cpm.toFixed(2)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface ReportsViewProps {
  reports: SavedPromotionAiReport[];
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function PromotionReportsAndAssistantView({
  reports,
  apiFetch,
  onRefresh,
  onNotify,
}: ReportsViewProps) {
  const [question, setQuestion] = useState('');
  const [runningAi, setRunningAi] = useState(false);
  const [downloadingTxt, setDownloadingTxt] = useState(false);
  const [verifyingOpenRouter, setVerifyingOpenRouter] = useState(false);
  const [downloadingOrTxt, setDownloadingOrTxt] = useState(false);
  const [orSummary, setOrSummary] = useState<{
    status: string;
    freeCount: number;
    shortlisted: number;
    postPassed: boolean;
    commPassed: boolean;
  } | null>(null);

  const runAssistant = async (period: 'daily' | 'weekly' | 'ad_hoc') => {
    setRunningAi(true);
    try {
      const res = await apiFetch('/api/promotion/admin/assistant/analyze', {
        method: 'POST',
        body: JSON.stringify({
          period,
          question: question.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'تعذّر تشغيل مساعد النمو.', true);
        return;
      }
      onNotify(`تم توليد التقرير عبر ${data.report.engineUsed} بناءً على البيانات الفعلية.`);
      setQuestion('');
      await onRefresh();
    } finally {
      setRunningAi(false);
    }
  };

  const handleVerifyOpenRouter = async () => {
    setVerifyingOpenRouter(true);
    try {
      const res = await apiFetch('/api/promotion/admin/openrouter/verify', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'تعذّر فحص اتصال OpenRouter المجاني.', true);
        return;
      }
      const s = data.snapshot;
      setOrSummary({
        status: s.connectionStatus,
        freeCount: s.verifiedZeroCostModelsCount,
        shortlisted: s.shortlistedPromotionModels?.length || 0,
        postPassed: Boolean(s.dryRunPostTest?.passed),
        commPassed: Boolean(s.dryRunCommunityAnalysisTest?.passed),
      });
      onNotify(
        `فحص OpenRouter المجاني ($0): ${s.verifiedZeroCostModelsCount} نماذج مجانية مُتحقّق منها (الاختبار التجريبي دون نشر: ${s.dryRunPostTest?.passed ? 'ناجح' : 'جزئي'}).`
      );
    } finally {
      setVerifyingOpenRouter(false);
    }
  };

  const handleDownloadOpenRouterReport = async () => {
    setDownloadingOrTxt(true);
    try {
      const res = await apiFetch('/api/promotion/admin/openrouter/report/download');
      if (!res.ok) {
        onNotify('تعذّر تنزيل تقرير اتصال OpenRouter.', true);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'DABERHA_OPENROUTER_CONNECTION_REPORT.txt';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify('تم تنزيل DABERHA_OPENROUTER_CONNECTION_REPORT.txt بنجاح.');
    } finally {
      setDownloadingOrTxt(false);
    }
  };

  const handleDownloadOfficialTxt = async () => {
    setDownloadingTxt(true);
    try {
      const res = await apiFetch('/api/promotion/admin/report/download');
      if (!res.ok) {
        onNotify('تعذّر تنزيل ملف التقرير الرسمي.', true);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'DABERHA_GLOBAL_PROMOTION_REPORT.txt';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify('تم توليد وتنزيل DABERHA_GLOBAL_PROMOTION_REPORT.txt بنجاح.');
    } finally {
      setDownloadingTxt(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Official Deliverable TXT Card */}
      <div className="glass-panel rounded-2xl p-5 border border-sky-400/25 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <FileText className="w-6 h-6 text-sky-400 shrink-0 mt-0.5" />
          <div>
            <h3 className="text-sm font-bold text-white">
              التقرير الرسمي الشامل: DABERHA_GLOBAL_PROMOTION_REPORT.txt
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              يتضمن جميع المنصات المكتشفة، الحسابات المربوطة فعلياً، المنصات التي تحتاج موافقة/API، المنصات المباشرة واليدوية، الاختبارات المنفذة، وخطة التشغيل القانونية الكاملة.
            </p>
          </div>
        </div>
        <button
          type="button"
          data-testid="download-global-promotion-report-btn"
          disabled={downloadingTxt}
          onClick={() => void handleDownloadOfficialTxt()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
        >
          {downloadingTxt ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          <span>توليد وتنزيل التقرير TXT</span>
        </button>
      </div>

      {/* OpenRouter Strictly-$0.00 Verification & Connection Report Card */}
      <div className="glass-panel rounded-2xl p-5 border border-emerald-400/20 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <h3 className="text-sm font-bold text-white">
              ربط وفحص OpenRouter المجاني ($0.00): DABERHA_OPENROUTER_CONNECTION_REPORT.txt
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              يتحقق من تسعير الإدخال والإخراج الصفري (0$) فقط دون الاكتفاء بـ :free، ويمنع الانتقال لأي نموذج مدفوع، مع اختبار تجريبي دون نشر خارجي.
            </p>
            {orSummary && (
              <p className="text-[11px] text-emerald-300 mt-1 tabular-nums">
                الحالة: {orSummary.status} · نماذج مجانية 0$: {orSummary.freeCount} · مرشّحة للترويج: {orSummary.shortlisted} · منشور تجريبي: {orSummary.postPassed ? 'نجح' : 'تعذّر'} · تحليل مجتمع: {orSummary.commPassed ? 'نجح' : 'تعذّر'}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={verifyingOpenRouter}
            onClick={() => void handleVerifyOpenRouter()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-glass text-xs text-slate-100 cursor-pointer disabled:opacity-60"
          >
            {verifyingOpenRouter ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>فحص OpenRouter (دون نشر)</span>
          </button>
          <button
            type="button"
            data-testid="download-openrouter-report-btn"
            disabled={downloadingOrTxt}
            onClick={() => void handleDownloadOpenRouterReport()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            {downloadingOrTxt ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>تنزيل تقرير OpenRouter TXT</span>
          </button>
        </div>
      </div>

      {/* AI Growth Assistant ($0 Free Engines) */}
      <div className="glass-panel rounded-2xl p-5 border border-white/10 space-y-4">
        <div className="flex items-center gap-2.5">
          <Bot className="w-5 h-5 text-sky-400" />
          <div>
            <h3 className="text-sm font-bold text-white">مساعد النمو الذكي بالذكاء الاصطناعي ($0 مجاني)</h3>
            <p className="text-xs text-slate-400">
              يحلل بيانات الحملات والزيارات الحقيقية فقط ويقترح أفضل المنصات وأوقات النشر والتحسينات دون تنفيذ أي نشر خارجي دون صلاحية.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="اسأل مساعد النمو (مثال: ما أفضل خطة لزيادة تحميلات Android 1.0.3 هذا الأسبوع؟)"
            className="flex-1 min-w-[240px] px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
          />
          <button
            type="button"
            disabled={runningAi}
            onClick={() => void runAssistant('ad_hoc')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            {runningAi ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>تحليل ذكي</span>
          </button>
          <button
            type="button"
            disabled={runningAi}
            onClick={() => void runAssistant('daily')}
            className="px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 cursor-pointer"
          >
            تقرير يومي
          </button>
          <button
            type="button"
            disabled={runningAi}
            onClick={() => void runAssistant('weekly')}
            className="px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 cursor-pointer"
          >
            تقرير أسبوعي
          </button>
        </div>
      </div>

      {/* Saved AI Reports List */}
      <div className="space-y-3">
        {reports.map((rep) => (
          <div key={rep.id} className="glass-panel rounded-2xl p-5 border border-white/10 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-white">{rep.title}</h4>
              <span className="text-[11px] font-mono text-slate-400">
                {rep.engineUsed} · {new Date(rep.createdAt).toLocaleString('ar-IQ')}
              </span>
            </div>
            <p className="text-xs text-slate-200 leading-relaxed">{rep.summary}</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="space-y-1.5">
                <div className="font-semibold text-sky-300">التوصيات العملية</div>
                <ul className="space-y-1 text-slate-300 list-disc list-inside">
                  {rep.recommendations.map((r, idx) => <li key={idx}>{r}</li>)}
                </ul>
              </div>
              <div className="space-y-1.5">
                <div className="font-semibold text-emerald-300">أوقات النشر المثلى والحملات المقترحة</div>
                <ul className="space-y-1 text-slate-300 list-disc list-inside">
                  {rep.bestPostingTimes.map((t, idx) => <li key={`t-${idx}`}>{t}</li>)}
                  {rep.suggestedCampaigns.map((c, idx) => <li key={`c-${idx}`}>{c}</li>)}
                </ul>
              </div>
            </div>
          </div>
        ))}
        {reports.length === 0 && (
          <div className="glass-panel rounded-2xl p-8 text-center border border-white/10 text-xs text-slate-400">
            اضغط "تقرير يومي" أو "تحليل ذكي" لتوليد أول تقرير نمو مبني على بيانات منصتك الفعلية.
          </div>
        )}
      </div>
    </div>
  );
}

interface SettingsViewProps {
  settings: PromotionEngineSettings;
  logs: PromotionAuditLogEntry[];
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function PromotionSettingsAndAuditView({
  settings,
  logs,
  apiFetch,
  onRefresh,
  onNotify,
}: SettingsViewProps) {
  const [form, setForm] = useState<PromotionEngineSettings>(settings);
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch('/api/promotion/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          baseSiteUrl: form.baseSiteUrl,
          schedulerEnabled: form.schedulerEnabled,
          globalDailyPostLimit: Number(form.globalDailyPostLimit),
          perPlatformDailyPostLimit: Number(form.perPlatformDailyPostLimit),
          duplicateCooldownHours: Number(form.duplicateCooldownHours),
          strictCommunityPolicyEnforcement: form.strictCommunityPolicyEnforcement,
          autoFallbackToManualHandoff: form.autoFallbackToManualHandoff,
          defaultLanguage: form.defaultLanguage,
        }),
      });
      if (!res.ok) {
        onNotify('تعذّر حفظ إعدادات محرك الترويج.', true);
        return;
      }
      onNotify('تم حفظ إعدادات الأمان والجدولة لمحرك الترويج العالمي.');
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <form onSubmit={handleSave} className="lg:col-span-5 glass-panel rounded-2xl p-5 border border-white/10 space-y-4">
        <div className="flex items-center gap-2">
          <Globe2 className="w-4 h-4 text-sky-400" />
          <h3 className="text-sm font-bold text-white">إعدادات الأمان والجدولة والامتثال</h3>
        </div>

        <div>
          <label className="block text-[11px] text-slate-300 mb-1">الرابط الرسمي للموقع (لروابط UTM)</label>
          <input
            type="url"
            value={form.baseSiteUrl}
            onChange={(e) => setForm({ ...form, baseSiteUrl: e.target.value })}
            className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white font-mono"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-slate-300 mb-1">الحد اليومي العام للمنشورات</label>
            <input
              type="number"
              min={1}
              max={100}
              value={form.globalDailyPostLimit}
              onChange={(e) => setForm({ ...form, globalDailyPostLimit: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-300 mb-1">الحد اليومي لكل منصة</label>
            <input
              type="number"
              min={1}
              max={20}
              value={form.perPlatformDailyPostLimit}
              onChange={(e) => setForm({ ...form, perPlatformDailyPostLimit: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white tabular-nums"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] text-slate-300 mb-1">نافذة منع المنشورات المكررة (ساعات)</label>
          <input
            type="number"
            min={1}
            max={720}
            value={form.duplicateCooldownHours}
            onChange={(e) => setForm({ ...form, duplicateCooldownHours: Number(e.target.value) })}
            className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white tabular-nums"
          />
        </div>

        <div className="space-y-2.5 pt-1">
          <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={form.schedulerEnabled}
              onChange={(e) => setForm({ ...form, schedulerEnabled: e.target.checked })}
            />
            <span>تفعيل جدولة النشر الخلفية التلقائية</span>
          </label>
          <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={form.strictCommunityPolicyEnforcement}
              onChange={(e) => setForm({ ...form, strictCommunityPolicyEnforcement: e.target.checked })}
            />
            <span>الحظر الصارم للنشر في المجتمعات التي تمنع الترويج</span>
          </label>
          <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={form.autoFallbackToManualHandoff}
              onChange={(e) => setForm({ ...form, autoFallbackToManualHandoff: e.target.checked })}
            />
            <span>التحويل التلقائي للنشر اليدوي السريع عند غياب API مباشر</span>
          </label>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>حفظ إعدادات المحرك</span>
        </button>
      </form>

      {/* Immutable Audit Log */}
      <div className="lg:col-span-7 glass-panel rounded-2xl p-5 border border-white/10 space-y-3">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-sky-400" />
          <h3 className="text-sm font-bold text-white">سجل النشر والأمان الكامل ({logs.length})</h3>
        </div>
        {logs.length === 0 ? (
          <p className="text-xs text-slate-500 py-8 text-center">لم تُسجّل عمليات نشر أو ربط بعد.</p>
        ) : (
          <div className="space-y-2 max-h-[440px] overflow-y-auto pe-1">
            {logs.map((entry) => (
              <div
                key={entry.id}
                className="p-3 rounded-xl bg-slate-950/60 border border-white/5 text-xs space-y-0.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-sky-300">{entry.action} · {entry.platformSlug}</span>
                  <span className="text-slate-500 tabular-nums">{new Date(entry.timestamp).toLocaleString('ar-IQ')}</span>
                </div>
                <div className="text-slate-200">{entry.detail}</div>
                <div className="text-[10px] text-slate-500">بواسطة: {entry.actorEmail}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
