import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Bot,
  CalendarClock,
  CheckCircle2,
  Compass,
  DollarSign,
  Download,
  FileText,
  Globe2,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Megaphone,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  DEFAULT_PROMOTION_SETTINGS,
  type AdsterraRevenueSnapshot,
  type ConnectedAccountPublic,
  type PlatformCategoryMeta,
  type PromotionAuditLogEntry,
  type PromotionCommunity,
  type PromotionEngineSettings,
  type PromotionPlatform,
  type PromotionPost,
  type PromotionTrafficEvent,
  type RealTrafficAnalyticsSummary,
  type SavedPromotionAiReport,
} from '../../utils/globalPromotionLogic';
import {
  PromotionAllPlatformsView,
  PromotionConnectedAccountsView,
} from './PromotionPlatformsAndAccounts';
import {
  PromotionCampaignManagerView,
  PromotionContentGeneratorView,
  type EnrichedCampaign,
} from './PromotionCampaignsAndContent';
import {
  PromotionCommunitiesView,
  PromotionPublishingSchedulerView,
} from './PromotionCommunitiesAndScheduler';
import {
  PromotionReportsAndAssistantView,
  PromotionRevenueAnalyticsView,
  PromotionSettingsAndAuditView,
  PromotionTrafficAnalyticsView,
} from './PromotionAnalyticsAndReports';
import { PromotionAutonomousPublisherView } from './PromotionAutonomousPublisher';

type PromoSectionId =
  | 'overview'
  | 'autonomous'
  | 'platforms'
  | 'accounts'
  | 'campaigns'
  | 'content'
  | 'communities'
  | 'scheduler'
  | 'traffic'
  | 'revenue'
  | 'reports'
  | 'settings';

const PROMO_SECTIONS: Array<{
  id: PromoSectionId;
  labelAr: string;
  labelEn: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', labelAr: 'نظرة عامة', labelEn: 'Overview', icon: LayoutDashboard },
  { id: 'autonomous', labelAr: 'الناشر المستقل (بدون تسجيل)', labelEn: 'AUTONOMOUS NO-LOGIN PUBLISHER', icon: Bot },
  { id: 'platforms', labelAr: 'جميع المنصات', labelEn: 'All Platforms', icon: Globe2 },
  { id: 'accounts', labelAr: 'الحسابات المربوطة', labelEn: 'Connected Accounts', icon: KeyRound },
  { id: 'campaigns', labelAr: 'إدارة الحملات', labelEn: 'Campaign Manager', icon: Megaphone },
  { id: 'content', labelAr: 'مولّد المحتوى', labelEn: 'Content Generator', icon: Sparkles },
  { id: 'communities', labelAr: 'اكتشاف المجتمعات', labelEn: 'Community Discovery', icon: Compass },
  { id: 'scheduler', labelAr: 'جدول النشر', labelEn: 'Publishing Scheduler', icon: CalendarClock },
  { id: 'traffic', labelAr: 'تحليلات الزيارات', labelEn: 'Traffic Analytics', icon: BarChart3 },
  { id: 'revenue', labelAr: 'تحليلات الأرباح', labelEn: 'Revenue Analytics', icon: DollarSign },
  { id: 'reports', labelAr: 'التقارير وAI', labelEn: 'Reports', icon: FileText },
  { id: 'settings', labelAr: 'الإعدادات', labelEn: 'Settings', icon: Settings2 },
];

export function AdminGlobalPromotionTab() {
  const { apiFetch } = useAuth();
  const [section, setSection] = useState<PromoSectionId>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  const [settings, setSettings] = useState<PromotionEngineSettings>(DEFAULT_PROMOTION_SETTINGS);
  const [categories, setCategories] = useState<PlatformCategoryMeta[]>([]);
  const [platforms, setPlatforms] = useState<PromotionPlatform[]>([]);
  const [accounts, setAccounts] = useState<ConnectedAccountPublic[]>([]);
  const [campaigns, setCampaigns] = useState<EnrichedCampaign[]>([]);
  const [posts, setPosts] = useState<PromotionPost[]>([]);
  const [communities, setCommunities] = useState<PromotionCommunity[]>([]);
  const [trafficSummary, setTrafficSummary] = useState<RealTrafficAnalyticsSummary>({
    totalVisits: 0,
    uniqueVisitors: 0,
    totalConversions: 0,
    conversionRatePercent: 0,
    avgSessionDurationSec: 0,
    engagementRatePercent: 0,
    returnRatePercent: 0,
    bySource: [],
    byCampaign: [],
    byCountry: [],
    byDevice: [],
    topPages: [],
    dailySeries: [],
    isRealDataOnly: true,
    lastEventAt: null,
  });
  const [recentTrafficEvents, setRecentTrafficEvents] = useState<PromotionTrafficEvent[]>([]);
  const [revenue, setRevenue] = useState<AdsterraRevenueSnapshot>({
    apiConnected: false,
    apiKeyHint: null,
    lastSyncAt: null,
    lastSyncError: null,
    dataMode: 'not_connected_no_revenue_claimed',
    totals: { revenueUsd: null, impressions: null, clicks: null, ctrPercent: null, rpmUsd: null },
    byCountry: [],
    byPlacement: [],
    byDate: [],
    complianceNoticeAr: '',
  });
  const [siteUnitsSummary, setSiteUnitsSummary] = useState({
    masterEnabled: false,
    enabledUnitsCount: 0,
    totalUnitsCount: 0,
    totalImpressions: 0,
    totalErrors: 0,
    errorRatePercent: 0,
  });
  const [unitStatuses, setUnitStatuses] = useState<
    Array<{
      id: string;
      codeConfigured: boolean;
      healthStatus: string;
      stats: { impressions: number; errors: number; timeouts: number };
    }>
  >([]);
  const [reports, setReports] = useState<SavedPromotionAiReport[]>([]);
  const [logs, setLogs] = useState<PromotionAuditLogEntry[]>([]);

  const [contentPreselectPlatform, setContentPreselectPlatform] = useState('telegram');
  const [contentPreselectCampaign, setContentPreselectCampaign] = useState<string | null>(null);
  const [downloadingReport, setDownloadingReport] = useState(false);

  const notify = useCallback((text: string, isError = false) => {
    setNotice({ text, isError });
  }, []);

  const loadAllData = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const [
          platRes,
          campRes,
          postRes,
          commRes,
          trfRes,
          revRes,
          repRes,
          setRes,
        ] = await Promise.all([
          apiFetch('/api/promotion/admin/platforms'),
          apiFetch('/api/promotion/admin/campaigns'),
          apiFetch('/api/promotion/admin/posts'),
          apiFetch('/api/promotion/admin/communities'),
          apiFetch('/api/promotion/admin/traffic'),
          apiFetch('/api/promotion/admin/revenue'),
          apiFetch('/api/promotion/admin/reports'),
          apiFetch('/api/promotion/admin/settings'),
        ]);

        if (platRes.ok) {
          const d = await platRes.json();
          setCategories(d.categories || []);
          setPlatforms(d.platforms || []);
          setAccounts(d.accounts || []);
        }
        if (campRes.ok) {
          const d = await campRes.json();
          setCampaigns(d.campaigns || []);
        }
        if (postRes.ok) {
          const d = await postRes.json();
          setPosts(d.posts || []);
        }
        if (commRes.ok) {
          const d = await commRes.json();
          setCommunities(d.communities || []);
        }
        if (trfRes.ok) {
          const d = await trfRes.json();
          if (d.summary) setTrafficSummary(d.summary);
          setRecentTrafficEvents(d.recentEvents || []);
        }
        if (revRes.ok) {
          const d = await revRes.json();
          if (d.revenue) setRevenue(d.revenue);
          if (d.siteUnitsOverview?.summary) setSiteUnitsSummary(d.siteUnitsOverview.summary);
          if (d.siteUnitsOverview?.unitStatuses) setUnitStatuses(d.siteUnitsOverview.unitStatuses);
        }
        if (repRes.ok) {
          const d = await repRes.json();
          setReports(d.reports || []);
        }
        if (setRes.ok) {
          const d = await setRes.json();
          if (d.settings) setSettings(d.settings);
          setLogs(d.logs || []);
        }
      } catch {
        notify('تعذّر تحميل بيانات محرك الترويج العالمي.', true);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [apiFetch, notify]
  );

  useEffect(() => {
    void loadAllData(false);
  }, [loadAllData]);

  const handleQuickDownloadReport = async () => {
    setDownloadingReport(true);
    try {
      const res = await apiFetch('/api/promotion/admin/report/download');
      if (!res.ok) {
        notify('تعذّر تنزيل تقرير الترويج العالمي.', true);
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
      notify('تم تنزيل DABERHA_GLOBAL_PROMOTION_REPORT.txt بنجاح.');
    } finally {
      setDownloadingReport(false);
    }
  };

  const verifiedConnectedCount = accounts.filter((a) => a.status === 'connected').length;
  const directApiCount = platforms.filter((p) => p.publishMode === 'direct_api').length;
  const prohibitedCommCount = communities.filter((c) => c.promotionPolicy === 'prohibited').length;

  return (
    <div className="space-y-5" data-testid="global-promotion-dashboard">
      {/* Header Banner */}
      <div className="glass-panel rounded-2xl p-5 border border-sky-400/20 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Globe2 className="w-5 h-5 text-sky-400" />
            <h2 className="font-display text-lg font-bold text-white">
              DABERHA AI GLOBAL PROMOTION ENGINE
            </h2>
          </div>
          <p className="text-xs text-slate-400 max-w-2xl">
            محرك الترويج والانتشار العالمي الذكي لجلب زيارات حقيقية وعضوية متوافقة بالكامل مع سياسات المنصات وAdsterra دون أي حركة مرور وهمية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={downloadingReport}
            onClick={() => void handleQuickDownloadReport()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            {downloadingReport ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>تقرير TXT الرسمي</span>
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadAllData(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {/* 11-Section Navigation Rail */}
      <div className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-white/10">
        {PROMO_SECTIONS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`promo-subtab-${item.id}`}
              onClick={() => {
                setSection(item.id);
                setNotice(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs whitespace-nowrap transition-all cursor-pointer ${
                active
                  ? 'neon-btn-primary font-semibold'
                  : 'neon-btn-glass text-slate-300 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{item.labelAr}</span>
            </button>
          );
        })}
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
            notice.isError
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
          }`}
        >
          {notice.isError ? (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {loading ? (
        <div className="py-16 flex items-center justify-center gap-2 text-slate-400 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
          <span>جارٍ تحميل محرك الترويج العالمي...</span>
        </div>
      ) : section === 'overview' ? (
        <div className="space-y-5">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
            {[
              {
                label: 'المنصات المكتشفة',
                value: platforms.length,
                detail: `${categories.length} فئة · ${directApiCount} API مباشر`,
                action: () => setSection('platforms'),
              },
              {
                label: 'الحسابات المربوطة فعلياً',
                value: verifiedConnectedCount,
                detail: verifiedConnectedCount === 0 ? 'لم يُربط حساب بعد (شفافية تامة)' : 'مُتحقق منها حياً',
                action: () => setSection('accounts'),
              },
              {
                label: 'الحملات التسويقية',
                value: campaigns.length,
                detail: `${campaigns.filter((c) => c.status === 'active').length} نشطة · ${posts.length} منشورات`,
                action: () => setSection('campaigns'),
              },
              {
                label: 'زيارات UTM الحقيقية',
                value: trafficSummary.totalVisits,
                detail: `${trafficSummary.totalConversions} تسجيلات · بيانات حقيقية 100%`,
                action: () => setSection('traffic'),
              },
            ].map((card) => (
              <button
                key={card.label}
                type="button"
                onClick={card.action}
                className="text-start glass-panel rounded-2xl p-4 border border-white/10 hover:border-sky-400/35 transition-colors cursor-pointer"
              >
                <div className="text-[11px] text-slate-400">{card.label}</div>
                <div className="text-2xl font-bold text-white tabular-nums mt-1">{card.value}</div>
                <div className="text-[11px] text-sky-300/90 mt-1">{card.detail}</div>
              </button>
            ))}
          </div>

          {/* Operational Readiness Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 glass-panel rounded-2xl p-5 border border-white/10 space-y-3">
              <h3 className="text-sm font-bold text-white">جاهزية الترويج السريع والمتوافق مع السياسات</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-950/60 border border-white/5 space-y-1">
                  <div className="font-semibold text-sky-300">النشر المباشر عبر API الرسمي</div>
                  <p className="text-slate-400 leading-relaxed">
                    {directApiCount} منصات مدعومة مباشرة (Telegram, Discord, Mastodon, Dev.to, Hashnode, Bluesky) فور إدخال مفاتيحها المشفرة.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-950/60 border border-white/5 space-y-1">
                  <div className="font-semibold text-amber-300">النشر اليدوي المجهّز بضغطة زر</div>
                  <p className="text-slate-400 leading-relaxed">
                    {platforms.length - directApiCount} منصات ودليل عالمي جاهزة بروابط مشاركة رسمية ونصوص وهاشتاغات وروابط UTM فريدة.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-950/60 border border-white/5 space-y-1">
                  <div className="font-semibold text-emerald-300">حماية المجتمعات والامتثال</div>
                  <p className="text-slate-400 leading-relaxed">
                    {communities.length} مجتمعات مصنّفة بدقة مع حظر تلقائي صارم على {prohibitedCommCount} مجتمعات تمنع الترويج.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-950/60 border border-white/5 space-y-1">
                  <div className="font-semibold text-indigo-300">تحليلات Adsterra الآمنة</div>
                  <p className="text-slate-400 leading-relaxed">
                    {revenue.apiConnected
                      ? `متصل بالـ API الرسمي (${revenue.totals.revenueUsd?.toFixed(2) ?? '0.00'}$).`
                      : `مرات ظهور وحدات الموقع: ${siteUnitsSummary.totalImpressions.toLocaleString()} (إعدادات الوحدات محمية 100%).`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSection('autonomous')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer"
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>فتح الناشر المستقل بدون تسجيل</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('content')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>توليد منشور عالمي الآن</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('accounts')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>ربط حساب API رسمي</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('communities')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>استكشاف المجتمعات النشطة</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 glass-panel rounded-2xl p-5 border border-white/10 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-white">أحدث نشاط وسجل الامتثال</h3>
              </div>
              {logs.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  السجل نظيف وجاهز لتوثيق كل عملية ربط أو نشر أو حظر سياسة.
                </p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {logs.slice(0, 6).map((l) => (
                    <div key={l.id} className="p-2.5 rounded-xl bg-slate-950/60 border border-white/5 text-[11px]">
                      <div className="flex justify-between text-sky-300 font-mono">
                        <span>{l.action}</span>
                        <span className="text-slate-500">{l.platformSlug}</span>
                      </div>
                      <div className="text-slate-300 mt-0.5">{l.detail}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : section === 'autonomous' ? (
        <PromotionAutonomousPublisherView apiFetch={apiFetch} onNotify={notify} />
      ) : section === 'platforms' ? (
        <PromotionAllPlatformsView
          platforms={platforms}
          categories={categories}
          accounts={accounts}
          apiFetch={apiFetch}
          onRefresh={() => loadAllData(true)}
          onNotify={notify}
          onSelectForContent={(slug) => {
            setContentPreselectPlatform(slug);
            setSection('content');
          }}
        />
      ) : section === 'accounts' ? (
        <PromotionConnectedAccountsView
          platforms={platforms}
          accounts={accounts}
          apiFetch={apiFetch}
          onRefresh={() => loadAllData(true)}
          onNotify={notify}
        />
      ) : section === 'campaigns' ? (
        <PromotionCampaignManagerView
          campaigns={campaigns}
          platforms={platforms}
          apiFetch={apiFetch}
          onRefresh={() => loadAllData(true)}
          onNotify={notify}
          onCreatePostForCampaign={(campId, slug) => {
            setContentPreselectCampaign(campId);
            setContentPreselectPlatform(slug);
            setSection('content');
          }}
        />
      ) : section === 'content' ? (
        <PromotionContentGeneratorView
          platforms={platforms}
          campaigns={campaigns}
          communities={communities}
          initialPlatformSlug={contentPreselectPlatform}
          initialCampaignId={contentPreselectCampaign}
          apiFetch={apiFetch}
          onRefresh={() => loadAllData(true)}
          onNotify={notify}
        />
      ) : section === 'communities' ? (
        <PromotionCommunitiesView
          communities={communities}
          apiFetch={apiFetch}
          onRefresh={() => loadAllData(true)}
          onNotify={notify}
        />
      ) : section === 'scheduler' ? (
        <PromotionPublishingSchedulerView
          posts={posts}
          settings={settings}
          apiFetch={apiFetch}
          onRefresh={() => loadAllData(true)}
          onNotify={notify}
        />
      ) : section === 'traffic' ? (
        <PromotionTrafficAnalyticsView
          summary={trafficSummary}
          recentEvents={recentTrafficEvents}
          apiFetch={apiFetch}
          onNotify={notify}
        />
      ) : section === 'revenue' ? (
        <PromotionRevenueAnalyticsView
          revenue={revenue}
          siteUnitsSummary={siteUnitsSummary}
          unitStatuses={unitStatuses}
          apiFetch={apiFetch}
          onRefresh={() => loadAllData(true)}
          onNotify={notify}
        />
      ) : section === 'reports' ? (
        <PromotionReportsAndAssistantView
          reports={reports}
          apiFetch={apiFetch}
          onRefresh={() => loadAllData(true)}
          onNotify={notify}
        />
      ) : (
        <PromotionSettingsAndAuditView
          settings={settings}
          logs={logs}
          apiFetch={apiFetch}
          onRefresh={() => loadAllData(true)}
          onNotify={notify}
        />
      )}
    </div>
  );
}
