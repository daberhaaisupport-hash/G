import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useAuth, type QiCardStatusInfo } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { parseJsonResponse } from '../utils/safeJson';
import { AdminSupportCenterTab } from './AdminSupportCenterTab';
import { AdminSpeedEnforcementSection } from './AdminSpeedEnforcementSection';
import { AdminEngineCenterTab } from './AdminEngineCenterTab';
import { AdminOtpSettingsSection } from './AdminOtpSettingsSection';
import { AdminHumanVerificationSection } from './AdminHumanVerificationSection';
import { AdminAndroidReleaseSection } from './AdminAndroidReleaseSection';
import { AdminIosReleaseSection } from './AdminIosReleaseSection';
import { AdminSubscriptionManagementSection } from './AdminSubscriptionManagementSection';
import { AdminSelfImprovementTab } from './AdminSelfImprovementTab';
import { AdminGiveawayManagementTab } from './AdminGiveawayManagementTab';
import { AdminApiCenterTab } from './AdminApiCenterTab';
import { AdminMonitoringCenterTab } from './AdminMonitoringCenterTab';
import { AdminAdvertisingManagementTab } from './AdminAdvertisingManagementTab';
import { AdminGovernanceCenterTab } from './AdminGovernanceCenterTab';
import { AdminCertificationsTab } from './AdminCertificationsTab';
import { AdminModelPermissionsTab } from './AdminModelPermissionsTab';
import { AdminIssuesExporterSection } from './AdminIssuesExporterSection';
import { AdminGlobalPromotionTab } from './promotion/AdminGlobalPromotionTab';
import { AdminFinancialManagementTab } from './AdminFinancialManagementTab';
import { AdminDailyStreakTab } from './AdminDailyStreakTab';
import { AdminCouponsTab } from './AdminCouponsTab';
import type { AppRoute } from './Navbar';

interface AdminStats {
  overview: {
    totalUsers: number;
    activeUsers: number;
    totalRequests: number;
    totalProjects: number;
    totalConversations: number;
    openReports: number;
  };
  aiByTool: Array<{ toolSlug: string; requests: number; tokens: number }>;
}

interface AdminUserRow {
  id: number;
  email: string;
  displayName: string;
  role: string;
  planTier: string;
  isActive: boolean;
  createdAt: string;
}

interface AdminPlanRow {
  id: number;
  tierKey: string;
  nameAr: string;
  priceMonthlyUsd: number;
  priceIqd: number;
  durationDays: number;
  currency: string;
  dailyRequestLimit: number;
  imageLimitDaily: number;
  videoLimitDaily: number;
  maxProjects: number;
  isActive: boolean;
}

interface AdminToolRow {
  slug: string;
  nameAr: string;
  category: string;
  isEnabled: boolean;
  isFeatured: boolean;
  isNew: boolean;
  minTier: string;
}

interface AdminAnnouncementRow {
  id: number;
  titleAr: string;
  bodyAr: string;
  placement: string;
  isActive: boolean;
}

interface AdminReportRow {
  id: number;
  email: string;
  subject: string;
  message: string;
  category: string;
  status: string;
  createdAt: string;
}

interface AdminSettingRow {
  key: string;
  value: string;
}

interface AdminLogRow {
  id: number;
  actorEmail: string | null;
  action: string;
  targetType: string;
  severity: string;
  ipAddress: string | null;
  details: string | null;
  createdAt: string;
}

interface AdminSubscriptionRow {
  id: number;
  userId: number;
  userEmail: string | null;
  userName: string | null;
  planTier: string;
  status: string;
  startsAt: string;
  expiresAt: string;
  autoRenew: boolean;
  cancelAtPeriodEnd: boolean;
}

interface AdminPaymentRow {
  id: number;
  referenceId: string | null;
  userId: number;
  userEmail: string | null;
  userName: string | null;
  planTier: string;
  amountUsd: number;
  amountIqd: number;
  durationDays: number;
  currency: string;
  gateway: string;
  status: string;
  gatewayPaymentId: string | null;
  failureReason: string | null;
  verifiedAt: string | null;
  createdAt: string;
}

interface AdminRevenueReport {
  totalRevenueIqd: number;
  totalRevenueUsd: number;
  paidCount: number;
  pendingCount: number;
  failedCount: number;
  cancelledCount: number;
  activeSubscriptions: number;
  byTier: Record<string, { count: number; totalIqd: number; totalUsd: number }>;
}

interface AdminPmProjectRow {
  id: number;
  title: string;
  projectType: string;
  status: string;
  progressPercent: number;
  ownerEmail: string | null;
  ownerName: string | null;
  updatedAt: string;
}

interface AdminProviderSnapshot {
  providers: Array<{
    id: string;
    name: string;
    envVarName: string;
    configured: boolean;
    connected: boolean;
    defaultModel: string | null;
    statusNoteAr: string;
  }>;
  diagnostics: {
    totalRecorded: number;
    successRate: number;
    avgLatencyMs: number;
  };
  recentRequests: Array<{
    id: number;
    toolSlug: string;
    provider: string;
    model: string;
    durationMs: number;
    success: boolean;
    errorCode: string | null;
  }>;
}

interface AdminPanelViewProps {
  initialTab?: string;
  initialTicketId?: number | null;
  onNavigate?: (next: AppRoute) => void;
}

type AdminTabId =
  | 'overview'
  | 'financial'
  | 'coupons'
  | 'daily-streak'
  | 'global-promotion'
  | 'issues-exporter'
  | 'model-permissions'
  | 'ai-governance'
  | 'certifications'
  | 'ai-monitoring'
  | 'api-center'
  | 'subscriptions'
  | 'giveaway'
  | 'self-improvement'
  | 'support'
  | 'pm-projects'
  | 'providers'
  | 'billing'
  | 'plans'
  | 'users'
  | 'tools'
  | 'announcements'
  | 'reports'
  | 'human-verification'
  | 'otp-security'
  | 'monetization'
  | 'settings'
  | 'logs';

const VALID_ADMIN_TABS: AdminTabId[] = [
  'overview',
  'financial',
  'coupons',
  'daily-streak',
  'global-promotion',
  'issues-exporter',
  'model-permissions',
  'ai-governance',
  'certifications',
  'ai-monitoring',
  'api-center',
  'monetization',
  'subscriptions',
  'giveaway',
  'self-improvement',
  'support',
  'pm-projects',
  'providers',
  'billing',
  'plans',
  'users',
  'tools',
  'announcements',
  'reports',
  'human-verification',
  'otp-security',
  'settings',
  'logs',
];

export function AdminPanelView({ initialTab, initialTicketId, onNavigate }: AdminPanelViewProps) {
  const { user, apiFetch, refreshPublicConfig } = useAuth();
  const { t } = useI18n();
  const [tab, setTab] = useState<AdminTabId>(() => {
    const normalizedInitial = initialTab === 'advertising' ? 'monetization' : initialTab;
    return normalizedInitial && VALID_ADMIN_TABS.includes(normalizedInitial as AdminTabId)
      ? (normalizedInitial as AdminTabId)
      : 'overview';
  });
  const [supportUnreadCount, setSupportUnreadCount] = useState(0);
  const [supportFocusTicketId, setSupportFocusTicketId] = useState<number | null>(
    initialTicketId ?? null
  );

  useEffect(() => {
    if (initialTab && VALID_ADMIN_TABS.includes(initialTab as AdminTabId)) {
      setTab(initialTab as AdminTabId);
    }
  }, [initialTab]);

  useEffect(() => {
    if (initialTicketId) {
      setSupportFocusTicketId(initialTicketId);
    }
  }, [initialTicketId]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [usersList, setUsersList] = useState<AdminUserRow[]>([]);
  const [plansList, setPlansList] = useState<AdminPlanRow[]>([]);
  const [toolsList, setToolsList] = useState<AdminToolRow[]>([]);
  const [announcementsList, setAnnouncementsList] = useState<AdminAnnouncementRow[]>([]);
  const [reportsList, setReportsList] = useState<AdminReportRow[]>([]);
  const [settingsList, setSettingsList] = useState<AdminSettingRow[]>([]);
  const [logsList, setLogsList] = useState<AdminLogRow[]>([]);
  const [pmProjectsList, setPmProjectsList] = useState<AdminPmProjectRow[]>([]);
  const [providersSnapshot, setProvidersSnapshot] = useState<AdminProviderSnapshot | null>(null);

  // Billing & Subscriptions state
  const [subscriptionsList, setSubscriptionsList] = useState<AdminSubscriptionRow[]>([]);
  const [paymentsList, setPaymentsList] = useState<AdminPaymentRow[]>([]);
  const [revenueReport, setRevenueReport] = useState<AdminRevenueReport | null>(null);
  const [gatewayStatus, setGatewayStatus] = useState<QiCardStatusInfo | null>(null);
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<string>('all');
  const [exportingCsv, setExportingCsv] = useState(false);

  const [newAdTitle, setNewAdTitle] = useState('');
  const [newAdBody, setNewAdBody] = useState('');

  const loadPayments = useCallback(
    async (statusFilter: string) => {
      try {
        const res = await apiFetch(`/api/admin/payments?status=${encodeURIComponent(statusFilter)}`);
        const parsed = await parseJsonResponse<{
          payments?: AdminPaymentRow[];
          report?: AdminRevenueReport | null;
          gatewayStatus?: QiCardStatusInfo | null;
        }>(res);
        if (parsed.ok && parsed.data) {
          setPaymentsList(parsed.data.payments || []);
          setRevenueReport(parsed.data.report || null);
          setGatewayStatus(parsed.data.gatewayStatus || null);
        }
      } catch {
        // ignore transient errors
      }
    },
    [apiFetch]
  );

  const loadAll = useCallback(async () => {
    if (!user || user.role !== 'admin') {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [sRes, uRes, pRes, tRes, aRes, rRes, setRes, lRes, subRes, payRes, pmRes, provRes] = await Promise.all([
        apiFetch('/api/admin/stats'),
        apiFetch('/api/admin/users'),
        apiFetch('/api/admin/plans'),
        apiFetch('/api/admin/tools'),
        apiFetch('/api/admin/announcements'),
        apiFetch('/api/admin/reports'),
        apiFetch('/api/admin/settings'),
        apiFetch('/api/admin/logs'),
        apiFetch('/api/admin/subscriptions'),
        apiFetch(`/api/admin/payments?status=${encodeURIComponent(paymentStatusFilter)}`),
        apiFetch('/api/admin/pm-projects'),
        apiFetch('/api/admin/providers'),
      ]);
      if (sRes.status === 403 || sRes.status === 401) {
        setError('غير مصرح لك بالوصول إلى لوحة الإدارة (تم التحقق من جهة الخادم).');
        return;
      }
      const [sP, uP, pP, tP, aP, rP, setP, lP, subP, payP, pmP, provP] = await Promise.all([
        parseJsonResponse<AdminStats>(sRes),
        parseJsonResponse<{ users?: AdminUserRow[] }>(uRes),
        parseJsonResponse<{ plans?: AdminPlanRow[] }>(pRes),
        parseJsonResponse<{ tools?: AdminToolRow[] }>(tRes),
        parseJsonResponse<{ announcements?: AdminAnnouncementRow[] }>(aRes),
        parseJsonResponse<{ reports?: AdminReportRow[] }>(rRes),
        parseJsonResponse<{ settings?: AdminSettingRow[] }>(setRes),
        parseJsonResponse<{ logs?: AdminLogRow[] }>(lRes),
        parseJsonResponse<{ subscriptions?: AdminSubscriptionRow[] }>(subRes),
        parseJsonResponse<{
          payments?: AdminPaymentRow[];
          report?: AdminRevenueReport | null;
          gatewayStatus?: QiCardStatusInfo | null;
        }>(payRes),
        parseJsonResponse<{ projects?: AdminPmProjectRow[] }>(pmRes),
        parseJsonResponse<AdminProviderSnapshot>(provRes),
      ]);
      if (sP.ok && sP.data) setStats(sP.data);
      if (uP.ok && uP.data) setUsersList(uP.data.users || []);
      if (pP.ok && pP.data) setPlansList(pP.data.plans || []);
      if (tP.ok && tP.data) setToolsList(tP.data.tools || []);
      if (aP.ok && aP.data) setAnnouncementsList(aP.data.announcements || []);
      if (rP.ok && rP.data) setReportsList(rP.data.reports || []);
      if (setP.ok && setP.data) setSettingsList(setP.data.settings || []);
      if (lP.ok && lP.data) setLogsList(lP.data.logs || []);
      if (subP.ok && subP.data) setSubscriptionsList(subP.data.subscriptions || []);
      if (payP.ok && payP.data) {
        setPaymentsList(payP.data.payments || []);
        setRevenueReport(payP.data.report || null);
        setGatewayStatus(payP.data.gatewayStatus || null);
      }
      if (pmP.ok && pmP.data) setPmProjectsList(pmP.data.projects || []);
      if (provP.ok && provP.data) setProvidersSnapshot(provP.data);
    } catch {
      setError('تعذّر تحميل بيانات لوحة الإدارة.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, paymentStatusFilter, user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Strict client guard (real security is enforced on every /api/admin/* route server-side!)
  if (!user || user.role !== 'admin') {
    return (
      <main className="max-w-2xl mx-auto px-4 py-20 text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-rose-400 mx-auto" />
        <h1 className="font-display text-2xl font-bold text-white">{t('common.forbidden')}</h1>
        <p className="text-sm text-slate-400">
          {t('admin.accessDenied')}
        </p>
      </main>
    );
  }

  const updateUser = async (id: number, patch: Partial<AdminUserRow>) => {
    const res = await apiFetch(`/api/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      setNotice('تم تحديث بيانات المستخدم بنجاح.');
      void loadAll();
    } else {
      const parsed = await parseJsonResponse<{ error?: string }>(res, 'تعذّر التحديث.');
      setError(parsed.errorAr || 'تعذّر التحديث.');
    }
  };

  const updatePlan = async (plan: AdminPlanRow) => {
    setError(null);
    setNotice(null);
    const res = await apiFetch(`/api/admin/plans/${plan.tierKey}`, {
      method: 'PATCH',
      body: JSON.stringify({
        priceMonthlyUsd: Number(plan.priceMonthlyUsd),
        priceIqd: Number(plan.priceIqd),
        durationDays: Number(plan.durationDays),
        currency: plan.currency === 'USD' ? 'USD' : 'IQD',
        dailyRequestLimit: Number(plan.dailyRequestLimit),
        imageLimitDaily: Number(plan.imageLimitDaily),
        videoLimitDaily: Number(plan.videoLimitDaily),
        maxProjects: Number(plan.maxProjects),
        isActive: Boolean(plan.isActive),
      }),
    });
    if (res.ok) {
      setNotice(`تم حفظ أسعار وحدود وحالة باقة ${plan.nameAr} في قاعدة البيانات.`);
      void refreshPublicConfig();
    } else {
      const parsed = await parseJsonResponse<{ error?: string }>(res, 'تعذّر حفظ إعدادات الباقة.');
      setError(parsed.errorAr || 'تعذّر حفظ إعدادات الباقة.');
    }
  };

  const recheckPendingPayment = async (referenceId: string) => {
    setError(null);
    setNotice(null);
    const res = await apiFetch(`/api/admin/payments/${encodeURIComponent(referenceId)}/recheck`, {
      method: 'POST',
    });
    const parsed = await parseJsonResponse<{ message?: string; error?: string }>(
      res,
      'تعذّر فحص العملية.'
    );
    if (parsed.ok) {
      setNotice(parsed.data?.message || 'تم فحص العملية لدى بوابة Qi Card.');
      void loadAll();
    } else {
      setError(parsed.errorAr || 'تعذّر فحص العملية.');
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/payments/export');
      if (!res.ok) {
        const parsed = await parseJsonResponse<{ error?: string }>(res, 'تعذّر تصدير سجل العمليات.');
        setError(parsed.errorAr || 'تعذّر تصدير سجل العمليات.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dabberha-payments-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice('تم تنزيل سجل عمليات الدفع بصيغة CSV بنجاح.');
    } catch {
      setError('تعذّر تصدير الملف.');
    } finally {
      setExportingCsv(false);
    }
  };

  const updateTool = async (slug: string, patch: Partial<AdminToolRow>) => {
    const res = await apiFetch(`/api/admin/tools/${slug}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      setNotice('تم تحديث إعدادات الأداة.');
      void loadAll();
      void refreshPublicConfig();
    }
  };

  const createAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdTitle.trim() || !newAdBody.trim()) return;
    const res = await apiFetch('/api/admin/announcements', {
      method: 'POST',
      body: JSON.stringify({ titleAr: newAdTitle.trim(), bodyAr: newAdBody.trim(), placement: 'banner' }),
    });
    if (res.ok) {
      setNewAdTitle('');
      setNewAdBody('');
      setNotice('تم نشر الإعلان في المنصة.');
      void loadAll();
      void refreshPublicConfig();
    }
  };

  const toggleAnnouncement = async (id: number, isActive: boolean) => {
    const res = await apiFetch(`/api/admin/announcements/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    });
    if (res.ok) {
      void loadAll();
      void refreshPublicConfig();
    }
  };

  const deleteAnnouncement = async (id: number) => {
    const res = await apiFetch(`/api/admin/announcements/${id}`, { method: 'DELETE' });
    if (res.ok) {
      void loadAll();
      void refreshPublicConfig();
    }
  };

  const updateReportStatus = async (id: number, status: string) => {
    const res = await apiFetch(`/api/admin/reports/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      setNotice('تم تحديث حالة البلاغ.');
      void loadAll();
    }
  };

  const updateSetting = async (key: string, value: string) => {
    const res = await apiFetch('/api/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify({ key, value }),
    });
    if (res.ok) {
      setNotice('تم حفظ إعداد الموقع.');
      void refreshPublicConfig();
    }
  };

  const deletePmProject = async (id: number) => {
    const res = await apiFetch(`/api/admin/pm-projects/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setNotice('تم حذف المشروع من مركز المشاريع.');
      void loadAll();
    }
  };

  const tabs = [
    { id: 'overview', label: t('admin.tabOverview') },
    { id: 'financial', label: 'FINANCIAL MANAGEMENT' },
    { id: 'coupons', label: 'DABERHA COUPONS' },
    { id: 'daily-streak', label: 'DAILY STREAK REWARDS MANAGEMENT' },
    { id: 'global-promotion', label: 'GLOBAL PROMOTION' },
    { id: 'issues-exporter', label: 'تصدير الأخطاء TXT' },
    { id: 'model-permissions', label: 'صلاحيات النماذج' },
    { id: 'ai-governance', label: 'AI Governance' },
    { id: 'certifications', label: 'Certifications' },
    { id: 'ai-monitoring', label: t('admin.tabMonitoring') },
    { id: 'api-center', label: t('admin.tabApiCenter') },
    { id: 'monetization', label: 'Advertising Management' },
    { id: 'subscriptions', label: 'Subscription Management' },
    { id: 'giveaway', label: t('admin.tabGiveaway') },
    { id: 'self-improvement', label: t('admin.tabSelfImprove') },
    { id: 'support', label: t('admin.tabSupport') },
    { id: 'pm-projects', label: 'Project Master' },
    { id: 'providers', label: t('admin.tabEngines') },
    { id: 'billing', label: 'Qi Card Billing' },
    { id: 'plans', label: t('admin.tabPlans') },
    { id: 'users', label: t('admin.tabUsers') },
    { id: 'tools', label: t('admin.tabTools') },
    { id: 'announcements', label: 'Announcements' },
    { id: 'reports', label: 'Legacy Reports' },
    { id: 'human-verification', label: 'Turnstile' },
    { id: 'otp-security', label: 'OTP & Security' },
    { id: 'settings', label: t('admin.tabSettings') },
    { id: 'logs', label: t('admin.tabLogs') },
  ] as const;

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-violet-500/15 border border-violet-400/35 shadow-[0_0_24px_-8px_rgba(139,92,246,0.5)]">
            <Shield className="w-5 h-5 text-violet-300" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold text-white">{t('admin.title')}</h1>
            <p className="text-xs text-slate-400">
              {t('admin.subtitle')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="admin-header-open-exporter-btn"
            onClick={() => {
              setTab('issues-exporter');
              setNotice(null);
              setError(null);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl neon-btn-primary text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>تصدير تقرير جميع الأخطاء TXT</span>
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t('admin.refresh')}</span>
          </button>
        </div>
      </div>

      {/* Tab Strip */}
      <div className="flex flex-wrap gap-1.5 border-b border-white/10 pb-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setNotice(null);
              setError(null);
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-all whitespace-nowrap inline-flex items-center gap-1.5 ${
              tab === t.id ? 'neon-btn-primary font-semibold' : 'neon-btn-glass text-slate-300 hover:text-white'
            }`}
          >
            <span>{t.label}</span>
            {t.id === 'support' && supportUnreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                {supportUnreadCount}
              </span>
            )}
          </button>
        ))}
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

      {loading &&
      tab !== 'financial' &&
      tab !== 'coupons' &&
      tab !== 'daily-streak' &&
      tab !== 'global-promotion' &&
      tab !== 'issues-exporter' &&
      tab !== 'support' &&
      tab !== 'model-permissions' &&
      tab !== 'ai-governance' &&
      tab !== 'certifications' &&
      tab !== 'ai-monitoring' &&
      tab !== 'human-verification' &&
      tab !== 'otp-security' &&
      tab !== 'subscriptions' &&
      tab !== 'giveaway' &&
      tab !== 'api-center' &&
      tab !== 'monetization' &&
      tab !== 'self-improvement' ? (
        <div className="py-16 flex items-center justify-center gap-2 text-slate-400 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
          <span>جارٍ تحميل بيانات الإدارة...</span>
        </div>
      ) : tab === 'financial' ? (
        <AdminFinancialManagementTab />
      ) : tab === 'coupons' ? (
        <AdminCouponsTab />
      ) : tab === 'daily-streak' ? (
        <AdminDailyStreakTab />
      ) : tab === 'global-promotion' ? (
        <AdminGlobalPromotionTab />
      ) : tab === 'issues-exporter' ? (
        <AdminIssuesExporterSection />
      ) : tab === 'model-permissions' ? (
        <AdminModelPermissionsTab />
      ) : tab === 'ai-governance' ? (
        <AdminGovernanceCenterTab />
      ) : tab === 'certifications' ? (
        <AdminCertificationsTab />
      ) : tab === 'ai-monitoring' ? (
        <AdminMonitoringCenterTab
          onOpenSupportTickets={(ticketId) => {
            setSupportFocusTicketId(ticketId ?? null);
            setTab('support');
          }}
        />
      ) : tab === 'api-center' ? (
        <AdminApiCenterTab />
      ) : tab === 'monetization' ? (
        <AdminAdvertisingManagementTab />
      ) : tab === 'subscriptions' ? (
        <AdminSubscriptionManagementSection />
      ) : tab === 'giveaway' ? (
        <AdminGiveawayManagementTab onNavigate={onNavigate} />
      ) : tab === 'self-improvement' ? (
        <AdminSelfImprovementTab />
      ) : tab === 'support' ? (
        <AdminSupportCenterTab
          initialTicketId={supportFocusTicketId}
          onUnreadCountChange={setSupportUnreadCount}
        />
      ) : tab === 'human-verification' ? (
        <AdminHumanVerificationSection />
      ) : tab === 'otp-security' ? (
        <AdminOtpSettingsSection />
      ) : tab === 'overview' && stats ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
            {[
              { label: 'إجمالي المستخدمين', value: stats.overview.totalUsers },
              { label: 'الحسابات النشطة', value: stats.overview.activeUsers },
              { label: 'إجمالي الطلبات', value: stats.overview.totalRequests },
              { label: 'المشاريع المحفوظة', value: stats.overview.totalProjects },
              { label: 'المحادثات', value: stats.overview.totalConversations },
              { label: 'بلاغات مفتوحة', value: stats.overview.openReports },
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-2xl glass-panel p-4">
                <div className="text-xs text-slate-400">{kpi.label}</div>
                <div className="font-display text-2xl font-bold text-white mt-1.5 tabular-nums">{kpi.value}</div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl glass-panel p-5">
            <h2 className="font-display text-base font-bold text-white mb-4">
              مراقبة استهلاك خدمات الذكاء الاصطناعي حسب الأداة
            </h2>
            {stats.aiByTool.length === 0 ? (
              <p className="text-sm text-slate-500">لا توجد طلبات مسجلة بعد.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="pb-2.5">الأداة</th>
                      <th className="pb-2.5">عدد الطلبات</th>
                      <th className="pb-2.5">الرموز المقدّرة (Tokens)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {stats.aiByTool.map((row) => (
                      <tr key={row.toolSlug} className="text-slate-200">
                        <td className="py-2.5 font-mono">{row.toolSlug}</td>
                        <td className="py-2.5 font-mono tabular-nums text-sky-400">{row.requests}</td>
                        <td className="py-2.5 font-mono tabular-nums text-slate-400">{row.tokens}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : tab === 'billing' ? (
        <div className="space-y-6">
          {/* Revenue Reports Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
            <div className="rounded-2xl glass-panel p-4">
              <div className="text-xs text-slate-400">الإيرادات المؤكّدة (IQD)</div>
              <div className="font-display text-xl font-bold text-emerald-300 mt-1.5 tabular-nums">
                {Number(revenueReport?.totalRevenueIqd ?? 0).toLocaleString('en-US')} د.ع
              </div>
            </div>
            <div className="rounded-2xl glass-panel p-4">
              <div className="text-xs text-slate-400">الإيرادات المؤكّدة (USD)</div>
              <div className="font-display text-xl font-bold text-sky-300 mt-1.5 tabular-nums">
                ${revenueReport?.totalRevenueUsd ?? 0}
              </div>
            </div>
            <div className="rounded-2xl glass-panel p-4">
              <div className="text-xs text-slate-400">الاشتراكات النشطة</div>
              <div className="font-display text-2xl font-bold text-white mt-1.5 tabular-nums">
                {revenueReport?.activeSubscriptions ?? 0}
              </div>
            </div>
            <div className="rounded-2xl glass-panel p-4">
              <div className="text-xs text-slate-400">الدفعات الناجحة</div>
              <div className="font-display text-2xl font-bold text-emerald-400 mt-1.5 tabular-nums">
                {revenueReport?.paidCount ?? 0}
              </div>
            </div>
            <div className="rounded-2xl glass-panel p-4">
              <div className="text-xs text-slate-400">العمليات المعلّقة</div>
              <div className="font-display text-2xl font-bold text-amber-300 mt-1.5 tabular-nums">
                {revenueReport?.pendingCount ?? 0}
              </div>
            </div>
            <div className="rounded-2xl glass-panel p-4">
              <div className="text-xs text-slate-400">المرفوضة والملغاة</div>
              <div className="font-display text-2xl font-bold text-rose-300 mt-1.5 tabular-nums">
                {(revenueReport?.failedCount ?? 0) + (revenueReport?.cancelledCount ?? 0)}
              </div>
            </div>
          </div>

          {/* Official Qi Card Gateway Configuration Readiness Card */}
          <div className="rounded-2xl glass-panel p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-sky-400" />
                <h2 className="font-display text-base font-bold text-white">
                  حالة ربط بوابة Qi Card الرسمية على الخادم
                </h2>
              </div>
              <span
                className={`px-3 py-1 rounded-lg text-xs font-semibold border ${
                  gatewayStatus?.configured
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                    : 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                }`}
              >
                {gatewayStatus?.configured
                  ? `مهيأة (${gatewayStatus.apiHost})`
                  : 'بانتظار إدخال بيانات التاجر في Secrets'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-300 leading-6">
              <div className="rounded-xl bg-[#070A14]/70 border border-white/10 p-3.5 space-y-1.5">
                <div className="text-white font-semibold">المتغيرات المطلوبة في إعدادات الخادم (Secrets):</div>
                {gatewayStatus?.missingEnvKeys?.length ? (
                  <ul className="list-disc list-inside text-amber-200/90 font-mono text-[11px] space-y-1">
                    {gatewayStatus.missingEnvKeys.map((k) => (
                      <li key={k}>{k}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-emerald-300">جميع متغيرات التاجر وتوقيع Webhook مهيأة على الخادم.</p>
                )}
              </div>
              <div className="rounded-xl bg-[#070A14]/70 border border-white/10 p-3.5 space-y-1.5">
                <div className="text-white font-semibold">نقطة Webhook الموقّعة وبوابة مطوري Qi Card:</div>
                <div className="font-mono text-[11px] text-sky-300" dir="ltr">
                  POST {gatewayStatus?.webhookPath || '/api/payments/qicard/webhook'}
                </div>
                <p className="text-slate-400">
                  التحقق من التوقيع الرقمي:{' '}
                  <strong className={gatewayStatus?.webhookVerificationConfigured ? 'text-emerald-300' : 'text-amber-300'}>
                    {gatewayStatus?.webhookVerificationConfigured ? 'مفعّل' : 'غير مهيأ بعد'}
                  </strong>
                </p>
                <a
                  href="https://developers-gate.qi.iq/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium"
                >
                  <span>بوابة مطوري Qi Card الرسمية</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>

          {/* Payments Log + Filter + CSV Export */}
          <div className="rounded-2xl glass-panel p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-base font-bold text-white">سجل عمليات الدفع ومراجعة المعلّقة</h2>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="تصفية عمليات الدفع حسب الحالة"
                  value={paymentStatusFilter}
                  onChange={(e) => {
                    const next = e.target.value;
                    setPaymentStatusFilter(next);
                    void loadPayments(next);
                  }}
                  className="px-3 py-2 rounded-xl bg-[#070A14] border border-white/15 text-xs text-white"
                >
                  <option value="all">جميع الحالات</option>
                  <option value="pending">العمليات المعلّقة فقط</option>
                  <option value="paid">المدفوعة والمؤكّدة</option>
                  <option value="failed">المرفوضة</option>
                  <option value="cancelled">الملغاة</option>
                  <option value="expired">المنتهية</option>
                </select>
                <button
                  type="button"
                  disabled={exportingCsv}
                  onClick={() => void handleExportCsv()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-primary text-xs font-semibold disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exportingCsv ? 'جارٍ التصدير...' : 'تصدير CSV'}</span>
                </button>
              </div>
            </div>

            {paymentsList.length === 0 ? (
              <p className="text-sm text-slate-400 py-6 text-center">
                لا توجد عمليات دفع مطابقة للتصفية الحالية.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="pb-2.5">الرقم المرجعي</th>
                      <th className="pb-2.5">المستخدم</th>
                      <th className="pb-2.5">الباقة</th>
                      <th className="pb-2.5">المبلغ</th>
                      <th className="pb-2.5">الحالة</th>
                      <th className="pb-2.5">التاريخ</th>
                      <th className="pb-2.5">مراجعة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {paymentsList.map((p) => (
                      <tr key={p.id} className="text-slate-200">
                        <td className="py-2.5 font-mono text-[11px] text-sky-300" dir="ltr">
                          {p.referenceId || `#${p.id}`}
                        </td>
                        <td className="py-2.5">
                          <div>{p.userName || '—'}</div>
                          <div className="font-mono text-[11px] text-slate-400" dir="ltr">
                            {p.userEmail || '—'}
                          </div>
                        </td>
                        <td className="py-2.5 font-semibold uppercase">{p.planTier}</td>
                        <td className="py-2.5 font-mono tabular-nums">
                          {p.currency === 'USD'
                            ? `$${p.amountUsd}`
                            : `${Number(p.amountIqd || 0).toLocaleString('en-US')} د.ع`}
                        </td>
                        <td className="py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] ${
                              p.status === 'paid'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : p.status === 'pending'
                                ? 'bg-amber-500/15 text-amber-300'
                                : 'bg-rose-500/15 text-rose-300'
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="py-2.5 font-mono text-slate-400 tabular-nums">
                          {new Date(p.createdAt).toLocaleDateString('ar-IQ')}
                        </td>
                        <td className="py-2.5">
                          {p.status === 'pending' && p.referenceId ? (
                            <button
                              type="button"
                              onClick={() => void recheckPendingPayment(p.referenceId!)}
                              className="px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 text-[11px]"
                            >
                              فحص من Qi Card
                            </button>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* User Subscriptions Table */}
          <div className="rounded-2xl glass-panel p-5 space-y-4">
            <h2 className="font-display text-base font-bold text-white">سجل اشتراكات المستخدمين</h2>
            {subscriptionsList.length === 0 ? (
              <p className="text-sm text-slate-400 py-6 text-center">
                لا توجد اشتراكات مدفوعة مسجّلة بعد (تُضاف تلقائياً بعد تأكيد عمليات Qi Card).
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="pb-2.5">المستخدم</th>
                      <th className="pb-2.5">الباقة</th>
                      <th className="pb-2.5">الحالة</th>
                      <th className="pb-2.5">تاريخ البداية</th>
                      <th className="pb-2.5">تاريخ الانتهاء</th>
                      <th className="pb-2.5">التجديد</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {subscriptionsList.map((s) => (
                      <tr key={s.id} className="text-slate-200">
                        <td className="py-2.5">
                          <div>{s.userName || '—'}</div>
                          <div className="font-mono text-[11px] text-slate-400" dir="ltr">
                            {s.userEmail || '—'}
                          </div>
                        </td>
                        <td className="py-2.5 font-semibold uppercase">{s.planTier}</td>
                        <td className="py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] ${
                              s.status === 'active'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-white/10 text-slate-400'
                            }`}
                          >
                            {s.status}
                          </span>
                        </td>
                        <td className="py-2.5 font-mono text-slate-400">
                          {new Date(s.startsAt).toLocaleDateString('ar-IQ')}
                        </td>
                        <td className="py-2.5 font-mono text-slate-400">
                          {new Date(s.expiresAt).toLocaleDateString('ar-IQ')}
                        </td>
                        <td className="py-2.5 text-slate-400">
                          {s.cancelAtPeriodEnd ? 'أُلغي عند الانتهاء' : s.autoRenew ? 'تلقائي' : 'يدوي'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : tab === 'plans' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {plansList.map((plan, idx) => (
            <div key={plan.tierKey} className="rounded-2xl glass-panel p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-white">{plan.nameAr}</h2>
                <button
                  type="button"
                  onClick={() => {
                    const updated = { ...plan, isActive: !plan.isActive };
                    setPlansList((prev) => prev.map((p, i) => (i === idx ? updated : p)));
                    void updatePlan(updated);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                    plan.isActive
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                      : 'bg-rose-500/15 text-rose-300 border border-rose-400/30'
                  }`}
                >
                  {plan.isActive ? 'مفعّلة' : 'موقوفة'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">السعر (دينار عراقي IQD)</label>
                  <input
                    type="number"
                    min={0}
                    value={plan.priceIqd ?? 0}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setPlansList((prev) => prev.map((p, i) => (i === idx ? { ...p, priceIqd: val } : p)));
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-[#070A14] border border-white/10 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">السعر (دولار USD)</label>
                  <input
                    type="number"
                    min={0}
                    value={plan.priceMonthlyUsd}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setPlansList((prev) =>
                        prev.map((p, i) => (i === idx ? { ...p, priceMonthlyUsd: val } : p))
                      );
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-[#070A14] border border-white/10 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">مدة الباقة (بالأيام)</label>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={plan.durationDays ?? 30}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setPlansList((prev) =>
                        prev.map((p, i) => (i === idx ? { ...p, durationDays: val } : p))
                      );
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-[#070A14] border border-white/10 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">عملة الفوترة</label>
                  <select
                    value={plan.currency || 'IQD'}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPlansList((prev) => prev.map((p, i) => (i === idx ? { ...p, currency: val } : p)));
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-[#070A14] border border-white/10 text-xs font-mono text-white"
                  >
                    <option value="IQD">IQD</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
              </div>

              {[
                { field: 'dailyRequestLimit', label: 'الحد اليومي للطلبات' },
                { field: 'imageLimitDaily', label: 'حد الصور اليومي' },
                { field: 'videoLimitDaily', label: 'حد الفيديو اليومي' },
                { field: 'maxProjects', label: 'أقصى عدد مشاريع' },
              ].map((item) => (
                <div key={item.field}>
                  <label className="block text-xs text-slate-400 mb-1">{item.label}</label>
                  <input
                    type="number"
                    min={0}
                    value={plan[item.field as keyof AdminPlanRow] as number}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setPlansList((prev) =>
                        prev.map((p, i) => (i === idx ? { ...p, [item.field]: val } : p))
                      );
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-[#070A14] border border-white/10 text-xs font-mono text-white"
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={() => void updatePlan(plan)}
                className="w-full py-2.5 rounded-xl neon-btn-primary font-semibold text-xs"
              >
                حفظ أسعار وحدود الباقة
              </button>
            </div>
          ))}
        </div>
      ) : tab === 'users' ? (
        <div className="rounded-2xl glass-panel p-5 overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="pb-3">المستخدم</th>
                <th className="pb-3">البريد</th>
                <th className="pb-3">الصلاحية</th>
                <th className="pb-3">الباقة</th>
                <th className="pb-3">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {usersList.map((u) => (
                <tr key={u.id} className="text-slate-200">
                  <td className="py-3 font-medium">{u.displayName}</td>
                  <td className="py-3 font-mono text-slate-400" dir="ltr">
                    {u.email}
                  </td>
                  <td className="py-3">
                    <select
                      aria-label={`صلاحية ${u.email}`}
                      value={u.role}
                      onChange={(e) => void updateUser(u.id, { role: e.target.value })}
                      className="px-2 py-1 rounded bg-[#070A14] border border-white/10 text-xs"
                    >
                      <option value="user">مستخدم</option>
                      <option value="admin">مدير</option>
                    </select>
                  </td>
                  <td className="py-3">
                    <select
                      aria-label={`باقة ${u.email}`}
                      value={u.planTier}
                      onChange={(e) => void updateUser(u.id, { planTier: e.target.value })}
                      className="px-2 py-1 rounded bg-[#070A14] border border-white/10 text-xs"
                    >
                      <option value="free">FREE · المجاني</option>
                      <option value="basic">BASIC · الأساسي</option>
                      <option value="pro">PRO · الاحترافي</option>
                      <option value="ultra">ULTRA · ألترا</option>
                    </select>
                  </td>
                  <td className="py-3">
                    <button
                      type="button"
                      onClick={() => void updateUser(u.id, { isActive: !u.isActive })}
                      className={`px-2.5 py-1 rounded text-xs font-medium ${
                        u.isActive ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {u.isActive ? 'نشط' : 'موقوف'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : tab === 'tools' ? (
        <div className="rounded-2xl glass-panel p-5 overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="pb-3">الأداة</th>
                <th className="pb-3">الحالة</th>
                <th className="pb-3">أقل باقة مطلوبة</th>
                <th className="pb-3">مميزة</th>
                <th className="pb-3">جديدة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {toolsList.map((tool) => (
                <tr key={tool.slug} className="text-slate-200">
                  <td className="py-3 font-medium">{tool.nameAr}</td>
                  <td className="py-3">
                    <button
                      type="button"
                      onClick={() => void updateTool(tool.slug, { isEnabled: !tool.isEnabled })}
                      className={`px-2.5 py-1 rounded text-xs ${
                        tool.isEnabled ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {tool.isEnabled ? 'مفعّلة' : 'معطّلة'}
                    </button>
                  </td>
                  <td className="py-3">
                    <select
                      aria-label={`أقل باقة لأداة ${tool.nameAr}`}
                      value={tool.minTier}
                      onChange={(e) => void updateTool(tool.slug, { minTier: e.target.value })}
                      className="px-2 py-1 rounded bg-[#070A14] border border-white/10 text-xs"
                    >
                      <option value="free">FREE</option>
                      <option value="basic">BASIC</option>
                      <option value="pro">PRO</option>
                      <option value="ultra">ULTRA</option>
                    </select>
                  </td>
                  <td className="py-3">
                    <button
                      type="button"
                      onClick={() => void updateTool(tool.slug, { isFeatured: !tool.isFeatured })}
                      className="text-sky-400 hover:underline"
                    >
                      {tool.isFeatured ? 'نعم' : 'لا'}
                    </button>
                  </td>
                  <td className="py-3">
                    <button
                      type="button"
                      onClick={() => void updateTool(tool.slug, { isNew: !tool.isNew })}
                      className="text-violet-400 hover:underline"
                    >
                      {tool.isNew ? 'نعم' : 'لا'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : tab === 'announcements' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={createAnnouncement} className="lg:col-span-5 rounded-2xl glass-panel p-5 space-y-3 h-fit">
            <h2 className="font-display text-base font-bold text-white">إضافة إعلان أو تنبيه جديد</h2>
            <input
              type="text"
              value={newAdTitle}
              onChange={(e) => setNewAdTitle(e.target.value)}
              placeholder="عنوان الإعلان"
              required
              className="w-full px-3 py-2 rounded-xl bg-[#070A14] border border-white/10 text-xs text-white"
            />
            <textarea
              rows={3}
              value={newAdBody}
              onChange={(e) => setNewAdBody(e.target.value)}
              placeholder="نص الإعلان الظاهر للمستخدمين..."
              required
              className="w-full px-3 py-2 rounded-xl bg-[#070A14] border border-white/10 text-xs text-white"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl neon-btn-primary font-semibold text-xs inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>نشر الإعلان</span>
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {announcementsList.map((ad) => (
              <div key={ad.id} className="rounded-2xl glass-panel p-4 flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-display text-sm font-bold text-white">{ad.titleAr}</h3>
                  <p className="text-xs text-slate-400 mt-1">{ad.bodyAr}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void toggleAnnouncement(ad.id, !ad.isActive)}
                    className={`px-2.5 py-1 rounded text-xs ${
                      ad.isActive ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/10 text-slate-400'
                    }`}
                  >
                    {ad.isActive ? 'ظاهر' : 'مخفي'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteAnnouncement(ad.id)}
                    aria-label="حذف الإعلان"
                    className="p-1.5 text-slate-400 hover:text-rose-400"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : tab === 'reports' ? (
        <div className="space-y-3">
          {reportsList.length === 0 ? (
            <div className="rounded-2xl glass-panel p-8 text-center text-sm text-slate-500">
              لا توجد بلاغات أو تذاكر دعم حالياً.
            </div>
          ) : (
            reportsList.map((rep) => (
              <div key={rep.id} className="rounded-2xl glass-panel p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs text-sky-400">
                    #{rep.id} · {rep.category} · <span dir="ltr">{rep.email}</span>
                  </div>
                  <h3 className="font-display text-base font-bold text-white">{rep.subject}</h3>
                  <p className="text-xs text-slate-300 leading-6">{rep.message}</p>
                </div>
                <select
                  aria-label={`حالة البلاغ ${rep.id}`}
                  value={rep.status}
                  onChange={(e) => void updateReportStatus(rep.id, e.target.value)}
                  className="px-3 py-1.5 rounded-lg bg-[#070A14] border border-white/10 text-xs text-white shrink-0"
                >
                  <option value="open">مفتوح</option>
                  <option value="in_progress">قيد المعالجة</option>
                  <option value="resolved">تم الحل</option>
                </select>
              </div>
            ))
          )}
        </div>
      ) : tab === 'settings' ? (
        <div className="space-y-6">
          <AdminAndroidReleaseSection />
          <AdminIosReleaseSection />
          <div className="rounded-2xl glass-panel p-5 space-y-4">
            <div className="pb-2 border-b border-white/10">
              <h2 className="font-display text-base font-bold text-white">إعدادات المنصة ونماذج Gemini</h2>
              <p className="text-xs text-slate-400 mt-1">
                يمكنك تعديل النموذج النصي الافتراضي ونموذج توليد الصور مباشرة؛ ويُطبّق التغيير فوراً على جميع المستخدمين.
              </p>
            </div>
            {settingsList
              .filter(
                (s) =>
                  s.key !== 'android_app_release_v1' &&
                  s.key !== 'ios_app_release_v1' &&
                  s.key !== 'human_verification_policy_v1' &&
                  s.key !== 'human_verification_stats_v1' &&
                  !s.key.startsWith('monitoring_assistant_chat_')
              )
              .map((s) => {
                const idx = settingsList.findIndex((row) => row.key === s.key);
                return (
              <div key={s.key} className="flex flex-col sm:flex-row sm:items-center gap-3 pb-3 border-b border-white/[0.06]">
              <span className="font-mono text-xs text-sky-400 sm:w-48 shrink-0" dir="ltr">
                {s.key}
              </span>
              {s.key === 'gemini_text_model' ? (
                <select
                  aria-label="نموذج Gemini النصي الافتراضي"
                  value={s.value}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSettingsList((prev) => prev.map((row, i) => (i === idx ? { ...row, value: val } : row)));
                  }}
                  className="flex-1 px-3 py-2 rounded-lg bg-[#070A14] border border-sky-400/30 text-xs text-white"
                >
                  <option value="gemini-4-neon">gemini-4-neon (Gemini Pro · متوازن وذكي)</option>
                  <option value="gemini-4-hydrogen">gemini-4-hydrogen (Gemini Fast · سريع)</option>
                  <option value="gemini-4-carbon">gemini-4-carbon (Gemini Deep · تحليل عميق)</option>
                  <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite (Gemini Lite · خفيف)</option>
                </select>
              ) : s.key === 'gemini_image_model' ? (
                <select
                  aria-label="نموذج Gemini الافتراضي لتوليد الصور"
                  value={s.value}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSettingsList((prev) => prev.map((row, i) => (i === idx ? { ...row, value: val } : row)));
                  }}
                  className="flex-1 px-3 py-2 rounded-lg bg-[#070A14] border border-violet-400/30 text-xs text-white"
                >
                  <option value="free-ai-image">free-ai-image (توليد صور مجاني فوري · بدون فوترة)</option>
                  <option value="gemini-3.1-flash-lite-image">gemini-3.1-flash-lite-image (مع بديل مجاني تلقائي)</option>
                  <option value="gemini-nano-banana-2.1">gemini-nano-banana-2.1 (دقة 2K / 4K · مع بديل مجاني)</option>
                  <option value="gemini-3-pro-image">gemini-3-pro-image (Gemini Pro Image)</option>
                </select>
              ) : (
                <input
                  type="text"
                  value={s.value}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSettingsList((prev) => prev.map((row, i) => (i === idx ? { ...row, value: val } : row)));
                  }}
                  className="flex-1 px-3 py-2 rounded-lg bg-[#070A14] border border-white/10 text-xs text-white"
                />
              )}
              <button
                type="button"
                onClick={() => void updateSetting(s.key, s.value)}
                className="px-4 py-2 rounded-lg bg-sky-400/15 text-sky-300 hover:bg-sky-400/25 text-xs font-medium shrink-0"
              >
                حفظ
              </button>
            </div>
                );
              })}
          </div>
        </div>
      ) : tab === 'pm-projects' ? (
        <div className="rounded-2xl glass-panel p-5 overflow-x-auto space-y-4">
          <h2 className="font-display text-base font-bold text-white">
            إدارة مشاريع PROJECT MASTER 5.0 ({pmProjectsList.length})
          </h2>
          {pmProjectsList.length === 0 ? (
            <p className="text-xs text-slate-400">لا توجد مشاريع محفوظة في Project Master بعد.</p>
          ) : (
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="pb-2.5">المشروع</th>
                  <th className="pb-2.5">المالك</th>
                  <th className="pb-2.5">النوع</th>
                  <th className="pb-2.5">الحالة</th>
                  <th className="pb-2.5">التقدم</th>
                  <th className="pb-2.5">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {pmProjectsList.map((proj) => (
                  <tr key={proj.id} className="text-slate-200">
                    <td className="py-2.5 font-semibold">{proj.title}</td>
                    <td className="py-2.5 font-mono text-slate-400" dir="ltr">
                      {proj.ownerEmail || proj.ownerName || '-'}
                    </td>
                    <td className="py-2.5 text-cyan-300">{proj.projectType}</td>
                    <td className="py-2.5">{proj.status}</td>
                    <td className="py-2.5 font-mono">{proj.progressPercent}%</td>
                    <td className="py-2.5">
                      <button
                        type="button"
                        onClick={() => void deletePmProject(proj.id)}
                        className="p-1.5 rounded-lg bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                        title="حذف المشروع"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : tab === 'providers' ? (
        <div className="space-y-6">
          <AdminEngineCenterTab />
          <AdminSpeedEnforcementSection />
          {providersSnapshot && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {providersSnapshot.providers.map((p) => (
                  <div key={p.id} className="rounded-2xl glass-panel p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm text-white">{p.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          p.connected ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {p.connected ? 'متصل' : 'غير مفعّل'}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-cyan-300" dir="ltr">
                      {p.envVarName} · {p.defaultModel || '—'}
                    </div>
                    <p className="text-xs text-slate-400">{p.statusNoteAr}</p>
                  </div>
                ))}
              </div>
              <div className="rounded-2xl glass-panel p-5 space-y-3 overflow-x-auto">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-white">أحدث تشخيصات السرعة والأخطاء</h3>
                  <span className="text-xs text-cyan-300 font-mono">
                    نجاح {providersSnapshot.diagnostics.successRate}% · متوسط{' '}
                    {(providersSnapshot.diagnostics.avgLatencyMs / 1000).toFixed(2)}s
                  </span>
                </div>
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="pb-2">الأداة</th>
                      <th className="pb-2">المزود</th>
                      <th className="pb-2">النموذج</th>
                      <th className="pb-2">المدة</th>
                      <th className="pb-2">النتيجة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] text-slate-200">
                    {providersSnapshot.recentRequests.slice(0, 20).map((r) => (
                      <tr key={r.id}>
                        <td className="py-2 font-mono">{r.toolSlug}</td>
                        <td className="py-2">{r.provider}</td>
                        <td className="py-2 font-mono text-cyan-300" dir="ltr">
                          {r.model}
                        </td>
                        <td className="py-2 font-mono">{(r.durationMs / 1000).toFixed(2)}s</td>
                        <td className="py-2">
                          <span className={r.success ? 'text-emerald-400' : 'text-rose-400'}>
                            {r.success ? 'OK' : r.errorCode || 'ERR'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="rounded-2xl glass-panel p-5 overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="pb-2.5">الحدث</th>
                <th className="pb-2.5">الفاعل</th>
                <th className="pb-2.5">المستوى</th>
                <th className="pb-2.5">التفاصيل</th>
                <th className="pb-2.5">التاريخ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {logsList.map((log) => (
                <tr key={log.id} className="text-slate-300">
                  <td className="py-2.5 font-mono text-sky-300">{log.action}</td>
                  <td className="py-2.5 font-mono text-slate-400" dir="ltr">
                    {log.actorEmail || '-'}
                  </td>
                  <td className="py-2.5">
                    <span className={log.severity === 'security' ? 'text-rose-400 font-semibold' : 'text-slate-400'}>
                      {log.severity}
                    </span>
                  </td>
                  <td className="py-2.5 text-slate-400 max-w-xs truncate">{log.details || '-'}</td>
                  <td className="py-2.5 font-mono tabular-nums text-slate-500">
                    {new Date(log.createdAt).toLocaleString('ar-IQ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
