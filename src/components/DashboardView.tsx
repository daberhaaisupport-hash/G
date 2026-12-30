import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Globe,
  Headphones,
  KeyRound,
  Loader2,
  MailCheck,
  Settings,
  Trash2,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { PLATFORM_TOOLS } from '../data/platformData';
import { getLocalizedToolName } from '../i18n/dictionaries';
import { parseJsonResponse, requireJsonResponse } from '../utils/safeJson';
import type { AppRoute } from './Navbar';
import { DailyStreakRewardsCard } from './DailyStreakRewardsCard';
import { PersonalIntelligencePanel } from './PersonalIntelligencePanel';
import { ThemeSettingsCard } from './ThemeSettingsCard';

interface DashboardData {
  stats: {
    totalUses: number;
    usedToday: number;
    dailyLimit: number;
    remainingToday: number;
    planTier: string;
    planNameAr: string;
    maxProjects: number;
  };
  toolBreakdown: Array<{ toolSlug: string; count: number }>;
  recentProjects: Array<{
    id: number;
    toolSlug: string;
    title: string;
    inputSummary: string;
    outputContent: string;
    createdAt: string;
  }>;
  recentActivity: Array<{
    id: number;
    toolSlug: string;
    modelName: string;
    status: string;
    durationMs: number;
    createdAt: string;
  }>;
}

interface DashboardViewProps {
  onNavigate: (next: AppRoute) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

export function DashboardView({ onNavigate, onOpenAuth }: DashboardViewProps) {
  const { user, settings, subscription, unreadNotificationCount, apiFetch, refreshProfile, logout } = useAuth();
  const {
    t,
    dictionaryCode,
    activeEntry,
    aiLanguageMode,
    setAiLanguageMode,
    setSelectorOpen,
    formatDate,
  } = useI18n();
  const [activeTab, setActiveTab] = useState<'overview' | 'intelligence' | 'projects' | 'settings'>('overview');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);

  // Account Settings State
  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [bio, setBio] = useState('');
  const [preferredDialect, setPreferredDialect] = useState('iraqi');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const toolNameMap = new Map(
    PLATFORM_TOOLS.map((tool) => [tool.slug, getLocalizedToolName(tool.slug, t, tool.nameAr)])
  );

  const loadDashboard = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch('/api/ai/dashboard');
      const parsed = await parseJsonResponse<DashboardData>(res);
      if (parsed.ok && parsed.data) {
        setData(parsed.data);
      }
    } finally {
      setLoading(false);
    }
  }, [apiFetch, user]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName || '');
      setAvatarUrl(user.avatarUrl || '');
      setBio(user.bio || '');
    }
    if (settings) {
      setPreferredDialect(settings.preferredDialect || 'iraqi');
    }
  }, [user, settings]);

  if (!user) {
    return (
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center space-y-5">
        <div className="w-12 h-12 rounded-2xl glass-panel mx-auto flex items-center justify-center">
          <User className="w-6 h-6 text-sky-400" />
        </div>
        <h1 className="font-display text-2xl font-bold text-white">{t('dash.title')}</h1>
        <p className="text-sm text-slate-300/85 max-w-md mx-auto leading-7">
          {t('dash.guestDesc')}
        </p>
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => onOpenAuth('login')}
            className="px-5 py-2.5 rounded-xl neon-btn-primary font-semibold text-sm"
          >
            {t('nav.login')}
          </button>
          <button
            type="button"
            onClick={() => onOpenAuth('register')}
            className="px-5 py-2.5 rounded-xl neon-btn-glass text-slate-100 text-sm"
          >
            {t('nav.register')}
          </button>
        </div>
      </main>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName, avatarUrl, bio, preferredDialect }),
      });
      const json = await requireJsonResponse<{ message?: string }>(res, 'تعذّر حفظ الإعدادات.');
      setNotice(json.message || 'تم تحديث ملفك الشخصي بنجاح.');
      await refreshProfile();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'حدث خطأ.');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = await requireJsonResponse<{ message?: string }>(res, 'تعذّر تغيير كلمة المرور.');
      setNotice(json.message || 'تم تغيير كلمة المرور بنجاح.');
      setCurrentPassword('');
      setNewPassword('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'حدث خطأ.');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyEmail = async () => {
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/auth/verify-email-request', { method: 'POST' });
      const parsed = await parseJsonResponse<{ message?: string }>(
        res,
        'تعذّر إرسال طلب تأكيد البريد الإلكتروني.'
      );
      if (parsed.ok && parsed.data) {
        setNotice(parsed.data.message || 'تم إرسال طلب تأكيد البريد الإلكتروني.');
      } else {
        setError(parsed.errorAr || 'تعذّر إرسال طلب تأكيد البريد الإلكتروني.');
      }
    } catch {
      setError('تعذّر الاتصال بالخادم.');
    }
  };

  const handleDeleteAccount = async () => {
    setSaving(true);
    try {
      const res = await apiFetch('/api/auth/account', { method: 'DELETE' });
      if (res.ok) {
        await logout();
        onNavigate({ page: 'home' });
      } else {
        const parsed = await parseJsonResponse<{ error?: string }>(res, 'تعذّر حذف الحساب.');
        setError(parsed.errorAr || 'تعذّر حذف الحساب.');
      }
    } catch {
      setError('تعذّر الاتصال بالخادم.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProject = async (id: number) => {
    const res = await apiFetch(`/api/ai/projects/${id}`, { method: 'DELETE' });
    if (res.ok && data) {
      setData({
        ...data,
        recentProjects: data.recentProjects.filter((p) => p.id !== id),
      });
      if (selectedProjectId === id) setSelectedProjectId(null);
    }
  };

  const selectedProject = data?.recentProjects.find((p) => p.id === selectedProjectId);

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* User Header Banner */}
      <div className="rounded-2xl glass-panel p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="flex items-center gap-4">
          {user.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={user.displayName}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-2xl object-cover border border-sky-400/35"
            />
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-sky-500/20 to-violet-500/25 border border-sky-400/40 flex items-center justify-center font-display text-2xl font-bold text-sky-200">
              {user.displayName.charAt(0)}
            </div>
          )}
          <div>
            <h1 className="font-display text-2xl font-bold text-white">{user.displayName}</h1>
            <div className="text-xs sm:text-sm text-slate-300/85 flex flex-wrap items-center gap-2 mt-1">
              <span dir="ltr">{user.email}</span>
              <span aria-hidden="true">·</span>
              <span className="text-sky-300 font-medium">
                الاشتراك: {data?.stats.planNameAr || 'المجاني'}
              </span>
              <span aria-hidden="true">·</span>
              <span className={user.emailVerified ? 'text-emerald-400' : 'text-amber-300'}>
                {user.emailVerified ? 'بريد موثّق' : 'بانتظار توثيق البريد'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'overview', label: t('dash.tabOverview') },
            { id: 'intelligence', label: t('dash.tabIntelligence') },
            { id: 'projects', label: t('dash.tabProjects') },
            { id: 'settings', label: t('dash.tabSettings') },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-medium transition-all ${
                activeTab === tab.id
                  ? 'neon-btn-primary font-semibold'
                  : 'neon-btn-glass text-slate-300 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onNavigate({ page: 'support' })}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-500/15 border border-sky-400/35 text-sky-200 hover:bg-sky-500/25 text-xs sm:text-sm font-medium transition-all"
          >
            <Headphones className="w-4 h-4" />
            <span>{t('nav.support')}</span>
          </button>
        </div>
      </div>

      {loading && activeTab !== 'intelligence' ? (
        <div className="py-16 flex items-center justify-center gap-2 text-slate-400 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
          <span>جارٍ تحميل بيانات لوحة التحكم...</span>
        </div>
      ) : activeTab === 'intelligence' ? (
        <PersonalIntelligencePanel />
      ) : activeTab === 'overview' ? (
        <div className="space-y-6">
          {unreadNotificationCount > 0 && (
            <div className="rounded-2xl border border-sky-400/35 bg-sky-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 text-sm text-sky-100">
                <Bell className="w-4 h-4 text-sky-300 shrink-0" />
                <span>
                  لديك <strong className="text-white tabular-nums">{unreadNotificationCount}</strong> إشعار
                  جديد يتعلق بحالة اشتراكك وطلبات الدفع.
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'subscription' })}
                className="px-3.5 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-xs font-semibold text-sky-100 transition-all"
              >
                عرض إشعارات الاشتراك ←
              </button>
            </div>
          )}

          {/* 4 KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl glass-panel p-5">
              <div className="text-xs text-slate-400">{t('dash.totalUses')}</div>
              <div className="font-display text-3xl font-bold text-white mt-2 tabular-nums">
                {data?.stats.totalUses ?? 0}
              </div>
            </div>
            <div className="rounded-2xl glass-panel p-5">
              <div className="text-xs text-slate-400">{t('dash.remainingToday')}</div>
              <div className="font-display text-3xl font-bold text-sky-400 mt-2 tabular-nums">
                {data?.stats.remainingToday ?? 0}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                / {data?.stats.dailyLimit ?? 25}
              </div>
            </div>
            <div className="rounded-2xl glass-panel p-5">
              <div className="text-xs text-slate-400">{t('dash.savedProjects')}</div>
              <div className="font-display text-3xl font-bold text-violet-400 mt-2 tabular-nums">
                {data?.recentProjects.length ?? 0}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                Max {data?.stats.maxProjects ?? 15}
              </div>
            </div>
            <div className="rounded-2xl glass-panel p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs text-slate-400">{t('dash.currentPlan')}</div>
                  {subscription?.status && (
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                        subscription.status === 'active'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : subscription.status === 'suspended'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-slate-500/15 text-slate-300'
                      }`}
                    >
                      {subscription.status === 'active' ? t('common.active') : subscription.status}
                    </span>
                  )}
                </div>
                <div className="font-display text-2xl font-bold text-white mt-2">
                  {data?.stats.planNameAr || 'FREE'}
                </div>
                {subscription?.expiresAt && subscription.status === 'active' && (
                  <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
                    {formatDate(subscription.expiresAt)}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'subscription' })}
                  className="text-xs text-sky-400 hover:text-sky-300 font-medium"
                >
                  إدارة اشتراكي ←
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'pricing' })}
                  className="text-xs text-violet-300 hover:text-violet-200"
                >
                  ترقية الباقة
                </button>
              </div>
            </div>
          </div>

          {/* DABERHA Daily Streak Rewards Card */}
          <DailyStreakRewardsCard onNavigate={onNavigate} />

          {/* Tools Breakdown & Activity Log */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 rounded-2xl glass-panel p-5 space-y-4">
              <h2 className="font-display text-lg font-bold text-white">الأدوات المستخدمة</h2>
              {!data?.toolBreakdown.length ? (
                <div className="space-y-3">
                  <p className="text-sm text-slate-500">لم تستخدم أي أداة بعد. ابدأ الآن من مساحة العمل.</p>
                  <button
                    type="button"
                    onClick={() => onNavigate({ page: 'tool', slug: 'chat' })}
                    className="px-4 py-2 rounded-xl bg-sky-400/15 border border-sky-400/30 text-sky-300 hover:bg-sky-400/20 text-xs font-medium transition-colors"
                  >
                    افتح المساعد الذكي ←
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {data.toolBreakdown.map((item) => (
                    <div key={item.toolSlug} className="flex items-center justify-between text-sm pb-2.5 border-b border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => onNavigate({ page: 'tool', slug: item.toolSlug })}
                        className="text-slate-200 hover:text-sky-400"
                      >
                        {toolNameMap.get(item.toolSlug) || item.toolSlug}
                      </button>
                      <span className="font-mono text-xs text-sky-400 tabular-nums">{item.count} مرة</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-7 rounded-2xl glass-panel p-5 space-y-4">
              <h2 className="font-display text-lg font-bold text-white">{t('dash.recentActivity')}</h2>
              {!data?.recentActivity.length ? (
                <div className="space-y-3">
                  <p className="text-sm text-slate-500">{t('chat.noHistory')}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigate({ page: 'tool', slug: 'code' })}
                      className="px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-slate-200 hover:border-sky-400/40 text-xs font-medium transition-colors"
                    >
                      {t('tool.code.name')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate({ page: 'tool', slug: 'hardware' })}
                      className="px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-slate-200 hover:border-sky-400/40 text-xs font-medium transition-colors"
                    >
                      {t('tool.hardware.name')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-start text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-slate-400">
                        <th className="pb-2.5 font-medium">{t('workspace.toolsCrumb')}</th>
                        <th className="pb-2.5 font-medium">Status</th>
                        <th className="pb-2.5 font-medium">Latency</th>
                        <th className="pb-2.5 font-medium">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05]">
                      {data.recentActivity.map((act) => (
                        <tr key={act.id} className="text-slate-300">
                          <td className="py-2.5">{toolNameMap.get(act.toolSlug) || act.toolSlug}</td>
                          <td className="py-2.5">
                            <span className={act.status === 'success' ? 'text-emerald-400' : 'text-rose-400'}>
                              {act.status === 'success' ? 'OK' : 'Error'}
                            </span>
                          </td>
                          <td className="py-2.5 font-mono tabular-nums text-slate-400">{act.durationMs}ms</td>
                          <td className="py-2.5 font-mono tabular-nums text-slate-500">
                            {formatDate(act.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : activeTab === 'projects' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 rounded-2xl glass-panel p-5 space-y-3">
            <h2 className="font-display text-lg font-bold text-white">آخر المشاريع والمخرجات</h2>
            {!data?.recentProjects.length ? (
              <p className="text-sm text-slate-500 py-6">
                لا توجد مشاريع محفوظة بعد. تُحفظ نتائجك تلقائياً عند استخدام الأدوات وأنت مسجّل الدخول.
              </p>
            ) : (
              <div className="space-y-2">
                {data.recentProjects.map((proj) => (
                  <div
                    key={proj.id}
                    className={`rounded-xl border p-3.5 transition-colors flex items-start justify-between gap-2 ${
                      selectedProjectId === proj.id
                        ? 'bg-sky-400/10 border-sky-400/40'
                        : 'bg-[#07090F] border-white/[0.08] hover:border-white/20'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedProjectId(proj.id)}
                      className="flex-1 text-right min-w-0"
                    >
                      <div className="text-[11px] text-sky-400">{toolNameMap.get(proj.toolSlug) || proj.toolSlug}</div>
                      <div className="text-sm font-semibold text-white truncate mt-0.5">{proj.title}</div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">{proj.inputSummary}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteProject(proj.id)}
                      aria-label={`حذف المشروع ${proj.title}`}
                      className="p-1.5 text-slate-500 hover:text-rose-400 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-7 rounded-2xl glass-panel p-5 sm:p-6">
            {selectedProject ? (
              <div className="space-y-4">
                <div className="pb-3 border-b border-white/[0.08]">
                  <span className="text-xs text-sky-400">
                    {toolNameMap.get(selectedProject.toolSlug) || selectedProject.toolSlug}
                  </span>
                  <h3 className="font-display text-xl font-bold text-white mt-1">{selectedProject.title}</h3>
                </div>
                <pre className="p-4 rounded-xl bg-[#07090F] border border-white/[0.08] text-xs sm:text-sm text-slate-200 whitespace-pre-wrap overflow-x-auto max-h-[480px] leading-7">
                  {selectedProject.outputContent}
                </pre>
              </div>
            ) : (
              <div className="py-16 text-center text-sm text-slate-500">
                اختر مشروعاً من القائمة لعرض تفاصيله ومخرجاته المحفوظة.
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Account Settings Tab */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {(error || notice) && (
            <div className="lg:col-span-2">
              {error && (
                <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-sm flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              {notice && (
                <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-sm flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{notice}</span>
                </div>
              )}
            </div>
          )}

          {/* Personal Intelligence Quick Access Card inside Settings */}
          <div className="lg:col-span-2 rounded-2xl glass-panel p-5 flex flex-wrap items-center justify-between gap-4 border border-sky-400/20">
            <div className="space-y-1">
              <h2 className="font-display text-base font-bold text-white">
                إعدادات الذكاء الشخصي والذاكرة والمهام المستمرة
              </h2>
              <p className="text-xs text-slate-300/85">
                تحكّم بذاكرتك الدائمة المعزولة، تفضيلات اللهجة والأسلوب، وضع النماذج المجانية الصارم، والمهام القابلة للاستكمال.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('intelligence')}
              className="px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold shrink-0"
            >
              فتح مركز الذكاء الشخصي ←
            </button>
          </div>

          {/* Global Language & AI Multilingual Preferences Card */}
          <div className="lg:col-span-2 rounded-2xl glass-panel p-5 sm:p-6 border border-sky-400/25 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-300">
                  <Globe className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-white">
                    {t('dash.languagePreferences')}
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {t('lang.selectorSubtitle')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectorOpen(true)}
                className="px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold inline-flex items-center gap-2"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{t('lang.selectorTitle')}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-[#070B16]/80 border border-white/10 p-3.5 flex items-center justify-between gap-3">
                <div>
                  <div className="text-slate-400">{t('dash.interfaceLanguage')}</div>
                  <div className="text-sm font-bold text-white mt-0.5">
                    {activeEntry.nativeName}{' '}
                    <span className="text-xs font-normal text-slate-400">({activeEntry.nameEn})</span>
                  </div>
                </div>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/30 text-sky-300 uppercase">
                  ISO {activeEntry.iso6393} · {activeEntry.dir.toUpperCase()}
                </span>
              </div>

              <div className="rounded-xl bg-[#070B16]/80 border border-white/10 p-3.5 space-y-2">
                <div className="text-slate-400">{t('dash.aiResponsePolicy')}</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAiLanguageMode('auto')}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all ${
                      aiLanguageMode === 'auto'
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-100'
                        : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {t('lang.aiPolicyAuto')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiLanguageMode('manual')}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all ${
                      aiLanguageMode === 'manual'
                        ? 'bg-violet-500/20 border-violet-400/50 text-violet-100'
                        : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {t('lang.aiPolicyManual')}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* GTA VI SPECIAL EDITION Theme Settings */}
          <div className="lg:col-span-2">
            <ThemeSettingsCard />
          </div>

          {/* Profile Form */}
          <form onSubmit={handleSaveProfile} className="rounded-2xl glass-panel p-6 space-y-4">
            <div className="flex items-center gap-2 font-display text-lg font-bold text-white">
              <Settings className="w-5 h-5 text-sky-400" />
              <h2>{t('dash.profileSettings')}</h2>
            </div>

            <div>
              <label htmlFor="prof-name" className="block text-xs text-slate-300 mb-1.5">الاسم الظاهر</label>
              <input
                id="prof-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>

            <div>
              <label htmlFor="prof-avatar" className="block text-xs text-slate-300 mb-1.5">رابط الصورة الشخصية (HTTPS)</label>
              <input
                id="prof-avatar"
                type="url"
                dir="ltr"
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="https://example.com/avatar.jpg"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white text-left focus:outline-none focus:border-sky-400"
              />
            </div>

            <div>
              <label htmlFor="prof-dialect" className="block text-xs text-slate-300 mb-1.5">اللهجة الافتراضية للمساعد</label>
              <select
                id="prof-dialect"
                value={preferredDialect}
                onChange={(e) => setPreferredDialect(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white"
              >
                <option value="iraqi">اللهجة العراقية</option>
                <option value="msa">العربية الفصحى</option>
                <option value="gulf">الخليجية</option>
                <option value="egyptian">المصرية</option>
                <option value="levantine">الشامية</option>
                <option value="english">English</option>
              </select>
            </div>

            <div>
              <label htmlFor="prof-bio" className="block text-xs text-slate-300 mb-1.5">نبذة مختصرة</label>
              <textarea
                id="prof-bio"
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white focus:outline-none focus:border-sky-400"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-sm disabled:opacity-50"
              >
                {saving ? t('dash.saving') : t('dash.saveChanges')}
              </button>
              {!user.emailVerified && (
                <button
                  type="button"
                  onClick={() => void handleVerifyEmail()}
                  className="inline-flex items-center gap-1.5 text-xs text-sky-400 hover:text-sky-300"
                >
                  <MailCheck className="w-4 h-4" />
                  <span>{t('auth.email')}</span>
                </button>
              )}
            </div>
          </form>

          {/* Security: Change Password & Delete Account */}
          <div className="space-y-6">
            <form onSubmit={handleChangePassword} className="rounded-2xl glass-panel p-6 space-y-4">
              <div className="flex items-center gap-2 font-display text-lg font-bold text-white">
                <KeyRound className="w-5 h-5 text-violet-400" />
                <h2>{t('dash.changePassword')}</h2>
              </div>

              {user.hasPassword && (
                <div>
                  <label htmlFor="cur-pass" className="block text-xs text-slate-300 mb-1.5">{t('dash.currentPassword')}</label>
                  <input
                    id="cur-pass"
                    type="password"
                    dir="ltr"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white text-left"
                  />
                </div>
              )}

              <div>
                <label htmlFor="new-pass" className="block text-xs text-slate-300 mb-1.5">{t('dash.newPassword')}</label>
                <input
                  id="new-pass"
                  type="password"
                  dir="ltr"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white text-left"
                />
                <p className="text-[11px] text-slate-500 mt-1">{t('auth.passwordHint')}</p>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-violet-500 hover:bg-violet-400 text-white font-semibold text-sm disabled:opacity-50"
              >
                {t('dash.changePassword')}
              </button>
            </form>

            <div className="rounded-2xl bg-[#0D1018] border border-rose-500/25 p-6 space-y-3">
              <h2 className="font-display text-base font-bold text-rose-300">{t('dash.dangerZone')}</h2>
              <p className="text-xs text-slate-400 leading-6">
                {t('dash.deleteAccount')}
              </p>
              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="px-4 py-2 rounded-xl border border-rose-500/40 text-rose-300 hover:bg-rose-500/15 text-xs font-semibold"
                >
                  {t('dash.deleteAccount')}
                </button>
              ) : (
                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDeleteAccount()}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                  >
                    نعم، تأكيد الحذف النهائي
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-4 py-2 rounded-xl border border-white/10 text-slate-300 text-xs"
                  >
                    إلغاء
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
