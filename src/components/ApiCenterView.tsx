import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Ban,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  CreditCard,
  Gauge,
  History,
  KeyRound,
  Languages,
  LayoutDashboard,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  Trash2,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { parseJsonResponse } from '../utils/safeJson';
import { ApiCenterDocsTab } from './ApiCenterDocsTab';
import type { AppRoute } from './Navbar';

interface ApiCenterViewProps {
  onNavigate: (next: AppRoute) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

type PortalTab =
  | 'overview'
  | 'keys'
  | 'usage'
  | 'limits'
  | 'history'
  | 'models'
  | 'docs'
  | 'plan'
  | 'security';

interface PlanLimitRow {
  planTier: string;
  displayNameEn: string;
  displayNameAr: string;
  maxKeys: number;
  dailyRequestLimit: number;
  rpmLimit: number;
}

interface ApiKeyItem {
  id: number;
  name: string;
  maskedKey: string;
  keyPrefix: string;
  keyLast4: string;
  status: 'active' | 'revoked';
  totalRequests: number;
  lastUsedAt: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
  createdAt: string;
  canDelete: boolean;
}

interface ApiModelItem {
  id: string;
  displayName: string;
  provider: string;
  backingEngine: string;
  descriptionAr: string;
  descriptionEn: string;
  available: boolean;
  isEnabledByAdmin: boolean;
  isFreeVerified: boolean;
  costUsd: 0;
  freePolicyNoteAr: string;
  freePolicyNoteEn: string;
  liveModelCount: number;
  sampleBackingModels: string[];
  statusLabelAr: string;
  statusLabelEn: string;
}

interface DailySeriesPoint {
  date: string;
  used: number;
  success: number;
  failed: number;
  tokens: number;
}

interface DeveloperOverviewResponse {
  entitlement: {
    userId: number;
    apiPlanTier: string;
    planLimit: PlanLimitRow;
    subscriptionStatus: string;
    subscriptionExpiresAt: string | null;
    isSuspended: boolean;
    isApiSuspended: boolean;
    apiSuspendReason: string | null;
    effectiveRpmLimit: number;
    activeKeysCount: number;
    totalKeysCount: number;
    dailyQuota: {
      dateBaghdad: string;
      used: number;
      limit: number;
      remaining: number;
      percentUsed: number;
      resetAtIso: string;
    };
  };
  stats: {
    totalRequests: number;
    successRequests: number;
    failedRequests: number;
    avgLatencyMs: number;
    totalTokens: number;
    topModel: string | null;
    dailySeries: DailySeriesPoint[];
  };
  keys: ApiKeyItem[];
  planLimitsTable: PlanLimitRow[];
  models: ApiModelItem[];
  recentAudit: Array<{
    id: number;
    action: string;
    details: string;
    createdAt: string;
  }>;
  apiGateway?: {
    baseUrl: string;
    isPreviewProxy: boolean;
    isPublicReady: boolean;
  };
}

interface RequestHistoryRow {
  id: number;
  requestId: string;
  keyName: string | null;
  endpoint: string;
  requestedModel: string;
  resolvedModel: string | null;
  provider: string | null;
  isStream: boolean;
  httpStatus: number;
  status: string;
  errorCode: string | null;
  latencyMs: number;
  promptTokensEst: number;
  completionTokensEst: number;
  createdAt: string;
}

function formatDateTime(iso: string | null, lang: 'ar' | 'en'): string {
  if (!iso) return lang === 'ar' ? 'لم يُستخدم بعد' : 'Never';
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-IQ' : 'en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function ApiCenterView({ onNavigate, onOpenAuth }: ApiCenterViewProps) {
  const { user, apiFetch } = useAuth();
  const { t, dictionaryCode, dir } = useI18n();
  const [lang, setLang] = useState<'ar' | 'en'>(() => (dictionaryCode === 'ar' ? 'ar' : 'en'));
  const [activeTab, setActiveTab] = useState<PortalTab>('overview');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLang(dictionaryCode === 'ar' ? 'ar' : 'en');
  }, [dictionaryCode]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [overview, setOverview] = useState<DeveloperOverviewResponse | null>(null);
  const [publicPlans, setPublicPlans] = useState<PlanLimitRow[]>([]);
  const [publicModels, setPublicModels] = useState<ApiModelItem[]>([]);
  const [gatewayInfo, setGatewayInfo] = useState<{
    baseUrl: string;
    isPreviewProxy: boolean;
    isPublicReady: boolean;
  } | null>(null);
  const [history, setHistory] = useState<RequestHistoryRow[]>([]);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'success' | 'error'>('all');

  // Key creation state (newly created rawKey lives ONLY in transient React memory — NEVER localStorage!)
  const [newKeyName, setNewKeyName] = useState('');
  const [creatingKey, setCreatingKey] = useState(false);
  const [revealedNewKey, setRevealedNewKey] = useState<{ name: string; rawKey: string } | null>(null);
  const [copiedNewKey, setCopiedNewKey] = useState(false);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [busyKeyId, setBusyKeyId] = useState<number | null>(null);
  const [confirmRevokeAll, setConfirmRevokeAll] = useState(false);
  const [revokingAll, setRevokingAll] = useState(false);

  const isAr = lang === 'ar';

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!user) {
        const res = await fetch('/api/api-center/public-catalog');
        const parsed = await parseJsonResponse<{
          planLimitsTable?: PlanLimitRow[];
          models?: ApiModelItem[];
          apiGateway?: { baseUrl: string; isPreviewProxy: boolean; isPublicReady: boolean };
        }>(res);
        if (parsed.ok && parsed.data) {
          setPublicPlans(parsed.data.planLimitsTable || []);
          setPublicModels(parsed.data.models || []);
          if (parsed.data.apiGateway) setGatewayInfo(parsed.data.apiGateway);
        }
        setOverview(null);
        setHistory([]);
        return;
      }

      const [ovRes, histRes] = await Promise.all([
        apiFetch('/api/api-center/overview'),
        apiFetch(
          `/api/api-center/history?limit=60${historyFilter !== 'all' ? `&status=${historyFilter}` : ''}`
        ),
      ]);
      const [ovParsed, histParsed] = await Promise.all([
        parseJsonResponse<DeveloperOverviewResponse>(ovRes),
        parseJsonResponse<{ history?: RequestHistoryRow[] }>(histRes),
      ]);
      if (ovParsed.ok && ovParsed.data) {
        setOverview(ovParsed.data);
        setPublicPlans(ovParsed.data.planLimitsTable);
        setPublicModels(ovParsed.data.models);
        if (ovParsed.data.apiGateway) setGatewayInfo(ovParsed.data.apiGateway);
      } else {
        setError(ovParsed.errorAr || (isAr ? 'تعذّر تحميل بيانات API Center.' : 'Failed to load API Center data.'));
      }
      if (histParsed.ok && histParsed.data) {
        setHistory(histParsed.data.history || []);
      }
    } catch {
      setError(isAr ? 'حدث خطأ أثناء الاتصال بالخادم.' : 'Network error loading API Center.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, historyFilter, isAr, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) {
      setError(isAr ? 'يرجى إدخال اسم لمفتاح API.' : 'Please enter a name for your API key.');
      return;
    }
    setCreatingKey(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/api-center/keys', {
        method: 'POST',
        body: JSON.stringify({ name: newKeyName.trim() }),
      });
      const parsed = await parseJsonResponse<{
        key?: ApiKeyItem;
        rawKey?: string;
        error?: string;
      }>(res);
      if (!parsed.ok || !parsed.data?.rawKey) {
        setError(parsed.errorAr || (isAr ? 'تعذّر إنشاء المفتاح.' : 'Failed to create API key.'));
        return;
      }
      setRevealedNewKey({
        name: parsed.data.key?.name || newKeyName.trim(),
        rawKey: parsed.data.rawKey,
      });
      setCopiedNewKey(false);
      setNewKeyName('');
      setNotice(
        isAr
          ? 'تم إنشاء مفتاح API بنجاح. انسخه الآن فلن يُعرض مرة أخرى.'
          : 'API key created. Copy it now — it will never be shown again.'
      );
      await loadData();
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRevokeKey = async (keyId: number) => {
    setBusyKeyId(keyId);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/api-center/keys/${keyId}/revoke`, { method: 'POST' });
      const parsed = await parseJsonResponse<{ error?: string }>(res);
      if (!parsed.ok) {
        setError(parsed.errorAr || (isAr ? 'تعذّر إلغاء المفتاح.' : 'Failed to revoke key.'));
        return;
      }
      setNotice(isAr ? 'تم إلغاء المفتاح فوراً ولم يعد صالحاً للاستخدام.' : 'API key revoked immediately.');
      await loadData();
    } finally {
      setBusyKeyId(null);
    }
  };

  const handleDeleteKey = async (keyId: number) => {
    setBusyKeyId(keyId);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/api-center/keys/${keyId}`, { method: 'DELETE' });
      const parsed = await parseJsonResponse<{ error?: string }>(res);
      if (!parsed.ok) {
        setError(parsed.errorAr || (isAr ? 'تعذّر حذف المفتاح.' : 'Failed to delete key.'));
        return;
      }
      setNotice(isAr ? 'تم حذف المفتاح نهائياً.' : 'API key deleted.');
      await loadData();
    } finally {
      setBusyKeyId(null);
    }
  };

  const handleRevokeAll = async () => {
    setRevokingAll(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/api-center/keys/revoke-all', { method: 'POST' });
      const parsed = await parseJsonResponse<{ revokedCount?: number; error?: string }>(res);
      if (!parsed.ok) {
        setError(parsed.errorAr || (isAr ? 'تعذّر إلغاء المفاتيح.' : 'Failed to revoke keys.'));
        return;
      }
      setConfirmRevokeAll(false);
      setRevealedNewKey(null);
      setNotice(
        isAr
          ? `تم إلغاء ${parsed.data?.revokedCount ?? 0} مفتاح API نشط بنجاح.`
          : `Revoked ${parsed.data?.revokedCount ?? 0} active API key(s).`
      );
      await loadData();
    } finally {
      setRevokingAll(false);
    }
  };

  const copyRawKey = async () => {
    if (!revealedNewKey) return;
    try {
      await navigator.clipboard.writeText(revealedNewKey.rawKey);
      setCopiedNewKey(true);
      setTimeout(() => setCopiedNewKey(false), 2200);
    } catch {
      // ignore
    }
  };

  const copyModelSlug = async (slug: string) => {
    try {
      await navigator.clipboard.writeText(slug);
      setCopiedSlug(slug);
      setTimeout(() => setCopiedSlug((p) => (p === slug ? null : p)), 1800);
    } catch {
      // ignore
    }
  };

  const navTabs: Array<{ id: PortalTab; labelAr: string; labelEn: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', labelAr: t('api.tabOverview'), labelEn: t('api.tabOverview'), icon: LayoutDashboard },
    { id: 'keys', labelAr: t('api.tabKeys'), labelEn: t('api.tabKeys'), icon: KeyRound },
    { id: 'usage', labelAr: t('api.tabUsage'), labelEn: t('api.tabUsage'), icon: BarChart3 },
    { id: 'limits', labelAr: t('api.tabLimits'), labelEn: t('api.tabLimits'), icon: Gauge },
    { id: 'history', labelAr: t('api.tabHistory'), labelEn: t('api.tabHistory'), icon: History },
    { id: 'models', labelAr: t('api.tabModels'), labelEn: t('api.tabModels'), icon: Cpu },
    { id: 'docs', labelAr: t('api.tabDocs'), labelEn: t('api.tabDocs'), icon: BookOpen },
    { id: 'plan', labelAr: t('api.tabPlan'), labelEn: t('api.tabPlan'), icon: CreditCard },
    { id: 'security', labelAr: t('api.tabSecurity'), labelEn: t('api.tabSecurity'), icon: Shield },
  ];

  const plansTable = overview?.planLimitsTable || publicPlans;
  const modelsList = overview?.models || publicModels;
  const ent = overview?.entitlement;
  const stats = overview?.stats;
  const maxDailyBar = Math.max(1, ...(stats?.dailySeries.map((d) => d.used) || [1]));

  const renderGuestGate = (titleAr: string, titleEn: string) => (
    <div className="rounded-2xl glass-panel p-8 text-center space-y-4">
      <div className="w-12 h-12 mx-auto rounded-2xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center">
        <Lock className="w-6 h-6 text-cyan-300" />
      </div>
      <h3 className="font-display text-lg font-bold text-white">
        {dictionaryCode === 'ar' ? titleAr : dictionaryCode === 'en' ? titleEn : t('api.guestTitle')}
      </h3>
      <p className="text-sm text-slate-400 max-w-md mx-auto">
        {t('api.guestDesc')}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
        <button
          type="button"
          onClick={() => onOpenAuth('login')}
          className="px-5 py-2.5 rounded-xl neon-btn-primary text-sm font-semibold cursor-pointer"
        >
          {t('nav.login')}
        </button>
        <button
          type="button"
          onClick={() => onOpenAuth('register')}
          className="px-5 py-2.5 rounded-xl neon-btn-glass text-sm font-semibold text-slate-200 cursor-pointer"
        >
          {t('nav.createFreeAccount')}
        </button>
      </div>
    </div>
  );

  return (
    <main
      className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6"
      dir={dir}
      data-testid="daberha-api-center"
    >
      {/* Top Header */}
      <div className="rounded-2xl glass-panel p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-400/35 text-cyan-300 text-[11px] font-mono font-bold">
              FREE DEVELOPER PLATFORM · v1
            </span>
            <span className="px-2.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[11px] font-semibold">
              {isAr ? 'مجاني 100% · بدون نماذج مدفوعة' : '100% Free · Zero Paid Models'}
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            {t('api.title')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
            {t('api.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs font-semibold text-slate-200 cursor-pointer"
          >
            <Languages className="w-3.5 h-3.5 text-cyan-300" />
            <span>{isAr ? 'English (LTR)' : 'العربية (RTL)'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('admin.refresh')}</span>
          </button>
          {user ? (
            <button
              type="button"
              onClick={() => setActiveTab('keys')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('api.createKey')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>{t('pricing.startFree')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Suspended Account Alert */}
      {ent?.isApiSuspended && (
        <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-100 text-xs sm:text-sm flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">
              {isAr ? 'تم تعليق صلاحية API لهذا الحساب من قِبل الإدارة' : 'API Access Suspended by Administration'}
            </div>
            <p className="text-rose-200/80 mt-0.5">
              {ent.apiSuspendReason ||
                (isAr ? 'تواصل مع الدعم الفني لمراجعة حالة الحساب.' : 'Please contact support to review your account.')}
            </p>
          </div>
        </div>
      )}

      {/* Alerts */}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-200 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/35 text-emerald-200 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* One-time Raw API Key Reveal Banner */}
      {revealedNewKey && (
        <div
          className="rounded-2xl bg-amber-500/10 border border-amber-400/45 p-5 space-y-3"
          data-testid="api-key-once-reveal"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-200 font-bold text-sm">
              <KeyRound className="w-4 h-4 text-amber-300" />
              <span>
                {isAr
                  ? `تم إنشاء المفتاح "${revealedNewKey.name}" — انسخه الآن (يُعرض مرة واحدة فقط!)`
                  : `Created key "${revealedNewKey.name}" — Copy it now (shown ONCE only!)`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setRevealedNewKey(null)}
              className="text-xs text-slate-300 hover:text-white underline cursor-pointer"
            >
              {isAr ? 'إغلاق وإخفاء المفتاح' : 'Dismiss & Hide Key'}
            </button>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <code
              className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-950/90 border border-amber-400/30 font-mono text-xs text-amber-200 break-all select-all"
              dir="ltr"
            >
              {revealedNewKey.rawKey}
            </code>
            <button
              type="button"
              onClick={() => void copyRawKey()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-100 text-xs font-semibold cursor-pointer shrink-0"
            >
              {copiedNewKey ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
              <span>{copiedNewKey ? (isAr ? 'تم النسخ!' : 'Copied!') : (isAr ? 'نسخ المفتاح' : 'Copy Key')}</span>
            </button>
          </div>
          <p className="text-[11px] text-amber-200/80">
            {isAr
              ? 'تحذير أمني: لا يُحفظ هذا المفتاح في LocalStorage ولا يُخزّن كنص مكشوف على الخادم (يُخزن Hash تشفيري فقط). إذا فقدته يمكنك إلغاؤه وإنشاء مفتاح جديد.'
              : 'Security note: This key is never saved to localStorage and never stored in plaintext on our servers (SHA-256 hash only). If lost, revoke it and generate a new one.'}
          </p>
        </div>
      )}

      {/* 9-Section Developer Navigation Strip */}
      <nav
        aria-label="API Center Sections"
        className="flex flex-wrap gap-1.5 border-b border-white/10 pb-3"
      >
        {navTabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                active
                  ? 'neon-btn-primary font-semibold text-white'
                  : 'neon-btn-glass text-slate-300 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{isAr ? t.labelAr : t.labelEn}</span>
            </button>
          );
        })}
      </nav>

      {/* SECTION 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {!user ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded-2xl glass-panel p-5 space-y-2">
                  <Zap className="w-5 h-5 text-cyan-400" />
                  <h2 className="font-bold text-white text-sm">
                    {isAr ? 'بوابة OpenAI موحّدة ومجانية' : 'Unified Free OpenAI-Compatible API'}
                  </h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {isAr
                      ? 'استخدم POST /api/v1/chat/completions مع Streaming SSE ومحركات Gemini Free وGroq Free وOpenRouter Free بدون أي تكلفة.'
                      : 'Use POST /api/v1/chat/completions with SSE streaming across Gemini Free, Groq Free, and OpenRouter Free at $0 cost.'}
                  </p>
                </div>
                <div className="rounded-2xl glass-panel p-5 space-y-2">
                  <Gauge className="w-5 h-5 text-violet-400" />
                  <h2 className="font-bold text-white text-sm">
                    {isAr ? 'حصص يومية مرتبطة بباقتك' : 'Plan-Synced Shared Daily Quotas'}
                  </h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {isAr
                      ? 'تبدأ من 100 طلب/يوم ومفتاح واحد في الباقة المجانية، وتصل إلى 15,000 طلب/يوم و20 مفتاحاً في Ultra.'
                      : 'Starts at 100 requests/day & 1 key on Free, scaling up to 15,000 requests/day & 20 keys on Ultra.'}
                  </p>
                </div>
                <div className="rounded-2xl glass-panel p-5 space-y-2">
                  <Shield className="w-5 h-5 text-emerald-400" />
                  <h2 className="font-bold text-white text-sm">
                    {isAr ? 'أمان تشفيري وخصوصية كاملة' : 'Cryptographic Security & Privacy'}
                  </h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {isAr
                      ? 'تخزين Hash فقط للمفاتيح، لا تسجيل لمحتوى المحادثات، وحماية ضد هجمات Brute Force والطلبات المتزامنة.'
                      : 'SHA-256 hash-only key storage, zero conversation logging, brute-force protection, and atomic concurrency locks.'}
                  </p>
                </div>
              </div>
              {renderGuestGate(
                'سجّل الدخول لإدارة مفاتيح API ومتابعة حصتك اليومية',
                'Sign In to Manage Your API Keys & Daily Quota'
              )}
            </>
          ) : ent && stats ? (
            <>
              {/* KPI Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-2xl glass-panel p-5 space-y-1.5">
                  <div className="text-xs text-slate-400">{isAr ? 'الباقة الحالية' : 'Current Plan'}</div>
                  <div className="font-display text-2xl font-extrabold text-cyan-300">
                    {isAr ? ent.planLimit.displayNameAr : ent.planLimit.displayNameEn}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {isAr
                      ? `حد السرعة: ${ent.effectiveRpmLimit} طلب/دقيقة`
                      : `Rate limit: ${ent.effectiveRpmLimit} req/min`}
                  </div>
                </div>

                <div className="rounded-2xl glass-panel p-5 space-y-1.5">
                  <div className="text-xs text-slate-400">{isAr ? 'المفاتيح النشطة / المتاحة' : 'Active / Allowed Keys'}</div>
                  <div className="font-mono text-2xl font-extrabold text-white">
                    {ent.activeKeysCount} <span className="text-slate-500 text-base">/ {ent.planLimit.maxKeys}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {ent.activeKeysCount > ent.planLimit.maxKeys
                      ? isAr
                        ? 'تجاوز الحد بعد تخفيض الباقة (المفاتيح محفوظة)'
                        : 'Over limit after downgrade (existing keys kept)'
                      : isAr
                        ? `متاح إنشاء ${Math.max(0, ent.planLimit.maxKeys - ent.activeKeysCount)} مفتاح`
                        : `${Math.max(0, ent.planLimit.maxKeys - ent.activeKeysCount)} key slots available`}
                  </div>
                </div>

                <div className="rounded-2xl glass-panel p-5 space-y-1.5">
                  <div className="text-xs text-slate-400">{isAr ? 'استهلاك اليوم (مشترك)' : 'Daily Shared Quota'}</div>
                  <div className="font-mono text-2xl font-extrabold text-white">
                    {ent.dailyQuota.used.toLocaleString('en-US')}{' '}
                    <span className="text-slate-500 text-base">/ {ent.dailyQuota.limit.toLocaleString('en-US')}</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden mt-1">
                    <div
                      className={`h-full rounded-full transition-all ${
                        ent.dailyQuota.percentUsed >= 90 ? 'bg-rose-500' : 'bg-cyan-400'
                      }`}
                      style={{ width: `${ent.dailyQuota.percentUsed}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-emerald-300">
                    {isAr
                      ? `المتبقي: ${ent.dailyQuota.remaining.toLocaleString('en-US')} طلب`
                      : `Remaining: ${ent.dailyQuota.remaining.toLocaleString('en-US')} requests`}
                  </div>
                </div>

                <div className="rounded-2xl glass-panel p-5 space-y-1.5">
                  <div className="text-xs text-slate-400">{isAr ? 'الأداء والموثوقية' : 'Performance & Reliability'}</div>
                  <div className="font-mono text-2xl font-extrabold text-white">
                    {stats.avgLatencyMs > 0 ? `${stats.avgLatencyMs}ms` : '—'}
                  </div>
                  <div className="text-[11px] text-slate-400 flex items-center gap-2">
                    <span className="text-emerald-400">
                      {isAr ? `ناجح: ${stats.successRequests}` : `OK: ${stats.successRequests}`}
                    </span>
                    <span>·</span>
                    <span className="text-rose-400">
                      {isAr ? `فاشل: ${stats.failedRequests}` : `Err: ${stats.failedRequests}`}
                    </span>
                  </div>
                  <div className="text-[11px] text-cyan-300 truncate" dir="ltr">
                    {stats.topModel ? `Top: ${stats.topModel}` : isAr ? 'لا توجد طلبات بعد' : 'No requests yet'}
                  </div>
                </div>
              </div>

              {/* 7-Day Usage Chart + Key Activity */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 rounded-2xl glass-panel p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
                      <Activity className="w-4 h-4 text-cyan-400" />
                      <span>{isAr ? 'الاستهلاك اليومي (آخر 7 أيام · بتوقيت بغداد)' : 'Daily Usage (Last 7 Days · Asia/Baghdad)'}</span>
                    </h2>
                    <span className="text-[11px] text-slate-400 font-mono" dir="ltr">
                      Reset: {formatDateTime(ent.dailyQuota.resetAtIso, lang)}
                    </span>
                  </div>
                  <div className="grid grid-cols-7 gap-2 items-end h-44 pt-4" dir="ltr">
                    {stats.dailySeries.map((pt) => {
                      const heightPct = Math.max(4, Math.round((pt.used / maxDailyBar) * 100));
                      return (
                        <div key={pt.date} className="flex flex-col items-center gap-1.5 h-full justify-end">
                          <span className="text-[10px] font-mono text-cyan-300">{pt.used}</span>
                          <div className="w-full max-w-[36px] h-28 bg-white/[0.04] rounded-lg flex items-end overflow-hidden border border-white/5">
                            <div
                              className="w-full bg-gradient-to-t from-cyan-500 to-violet-500 rounded-t-md transition-all"
                              style={{ height: `${heightPct}%` }}
                              title={`${pt.date}: ${pt.used} requests (${pt.success} OK, ${pt.failed} Err)`}
                            />
                          </div>
                          <span className="text-[10px] font-mono text-slate-400">{pt.date.slice(5)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-2xl glass-panel p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-sm font-bold text-white">
                      {isAr ? 'آخر نشاط للمفاتيح' : 'Recent Key Activity'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('keys')}
                      className="text-xs text-cyan-300 hover:text-cyan-200 cursor-pointer"
                    >
                      {isAr ? 'إدارة' : 'Manage'}
                    </button>
                  </div>
                  {overview.keys.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">
                      {isAr ? 'لم تقم بإنشاء أي مفتاح API بعد.' : 'No API keys created yet.'}
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {overview.keys.slice(0, 5).map((k) => (
                        <div
                          key={k.id}
                          className="rounded-xl bg-white/[0.03] border border-white/10 p-3 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-white truncate">{k.name}</div>
                            <div className="font-mono text-[10px] text-slate-400" dir="ltr">
                              {k.maskedKey}
                            </div>
                          </div>
                          <div className="text-end shrink-0">
                            <div className="font-mono text-xs text-cyan-300">{k.totalRequests} req</div>
                            <div className="text-[10px] text-slate-500">{formatDateTime(k.lastUsedAt, lang)}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* SECTION 2: API KEYS */}
      {activeTab === 'keys' && (
        <div className="space-y-5">
          {!user ? (
            renderGuestGate('سجّل الدخول لإنشاء وإدارة مفاتيح API', 'Sign In to Create & Manage API Keys')
          ) : (
            <>
              <form
                onSubmit={handleCreateKey}
                className="rounded-2xl glass-panel p-5 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
              >
                <div className="flex-1 space-y-1.5">
                  <label htmlFor="new-api-key-name" className="block text-xs font-semibold text-slate-200">
                    {isAr ? 'اسم مفتاح API الجديد' : 'New API Key Name'}
                  </label>
                  <input
                    id="new-api-key-name"
                    type="text"
                    value={newKeyName}
                    onChange={(e) => setNewKeyName(e.target.value)}
                    placeholder={isAr ? 'مثال: موقع متجري الإلكتروني / بوت تيليجرام' : 'e.g. Production Storefront / Mobile App'}
                    maxLength={60}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950/80 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <button
                  type="submit"
                  disabled={creatingKey || (ent ? ent.activeKeysCount >= ent.planLimit.maxKeys || ent.isApiSuspended : false)}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl neon-btn-primary text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    {creatingKey
                      ? isAr
                        ? 'جارٍ الإنشاء...'
                        : 'Creating...'
                      : isAr
                        ? 'إنشاء مفتاح API'
                        : 'Create API Key'}
                  </span>
                </button>
              </form>

              {ent && ent.activeKeysCount >= ent.planLimit.maxKeys && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-400/35 text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {isAr
                      ? `بلغت الحد الأقصى للمفاتيح النشطة في باقتك الحالية (${ent.activeKeysCount}/${ent.planLimit.maxKeys}). قم بإلغاء مفتاح قديم أو ترقية اشتراكك.`
                      : `You reached the active API key limit for your plan (${ent.activeKeysCount}/${ent.planLimit.maxKeys}). Revoke an old key or upgrade your plan.`}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate({ page: 'pricing' })}
                    className="px-3 py-1 rounded-lg bg-amber-500/20 text-amber-100 font-semibold cursor-pointer"
                  >
                    {isAr ? 'ترقية الباقة' : 'Upgrade Plan'}
                  </button>
                </div>
              )}

              <div className="rounded-2xl glass-panel p-5 overflow-x-auto">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-display text-sm font-bold text-white">
                    {isAr ? 'مفاتيح API المرتبطة بحسابك' : 'Your Account API Keys'}
                  </h2>
                  <span className="text-xs text-slate-400">
                    {isAr
                      ? 'جميع المفاتيح تتشارك نفس الحصة اليومية ولا يمكن نقلها لحساب آخر.'
                      : 'All keys share your single account daily quota and cannot be transferred.'}
                  </span>
                </div>

                {!overview || overview.keys.length === 0 ? (
                  <p className="text-sm text-slate-400 py-8 text-center">
                    {isAr ? 'لا توجد مفاتيح API بعد. أنشئ مفتاحك الأول من النموذج أعلاه.' : 'No API keys yet. Create your first key above.'}
                  </p>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-slate-400">
                        <th className={`pb-2.5 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'الاسم' : 'Name'}</th>
                        <th className={`pb-2.5 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'المفتاح (مُقنّع)' : 'Key (Masked)'}</th>
                        <th className={`pb-2.5 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'الحالة' : 'Status'}</th>
                        <th className={`pb-2.5 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'الطلبات' : 'Requests'}</th>
                        <th className={`pb-2.5 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'الإنشاء' : 'Created'}</th>
                        <th className={`pb-2.5 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'آخر استخدام' : 'Last Used'}</th>
                        <th className={`pb-2.5 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'إجراءات' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] text-slate-200">
                      {overview.keys.map((k) => (
                        <tr key={k.id}>
                          <td className="py-3 font-semibold text-white">{k.name}</td>
                          <td className="py-3 font-mono text-cyan-300" dir="ltr">
                            {k.maskedKey}
                          </td>
                          <td className="py-3">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                k.status === 'active'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {k.status === 'active' ? 'Active' : 'Revoked'}
                            </span>
                          </td>
                          <td className="py-3 font-mono">{k.totalRequests.toLocaleString('en-US')}</td>
                          <td className="py-3 text-slate-400">{formatDateTime(k.createdAt, lang)}</td>
                          <td className="py-3 text-slate-400">{formatDateTime(k.lastUsedAt, lang)}</td>
                          <td className="py-3">
                            <div className="flex items-center gap-1.5">
                              {k.status === 'active' && (
                                <button
                                  type="button"
                                  disabled={busyKeyId === k.id}
                                  onClick={() => void handleRevokeKey(k.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-[11px] font-semibold cursor-pointer"
                                >
                                  <Ban className="w-3 h-3" />
                                  <span>{isAr ? 'إلغاء' : 'Revoke'}</span>
                                </button>
                              )}
                              {k.canDelete && (
                                <button
                                  type="button"
                                  disabled={busyKeyId === k.id}
                                  onClick={() => void handleDeleteKey(k.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-[11px] font-semibold cursor-pointer"
                                  title={isAr ? 'حذف المفتاح' : 'Delete Key'}
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>{isAr ? 'حذف' : 'Delete'}</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* SECTION 3: USAGE STATISTICS */}
      {activeTab === 'usage' && (
        <div className="space-y-5">
          {!user || !stats || !ent ? (
            renderGuestGate('سجّل الدخول لعرض إحصائيات الاستخدام التفصيلية', 'Sign In to View Detailed Usage Statistics')
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                {[
                  { labelAr: 'إجمالي الطلبات', labelEn: 'Total Requests', val: stats.totalRequests.toLocaleString('en-US'), cls: 'text-white' },
                  { labelAr: 'الطلبات الناجحة', labelEn: 'Successful', val: stats.successRequests.toLocaleString('en-US'), cls: 'text-emerald-300' },
                  { labelAr: 'الطلبات الفاشلة', labelEn: 'Failed', val: stats.failedRequests.toLocaleString('en-US'), cls: 'text-rose-300' },
                  { labelAr: 'متوسط الاستجابة', labelEn: 'Avg Latency', val: stats.avgLatencyMs ? `${stats.avgLatencyMs}ms` : '—', cls: 'text-cyan-300' },
                  { labelAr: 'إجمالي التوكنز (تقديري)', labelEn: 'Est. Tokens', val: stats.totalTokens.toLocaleString('en-US'), cls: 'text-violet-300' },
                ].map((card) => (
                  <div key={card.labelEn} className="rounded-2xl glass-panel p-4 space-y-1">
                    <div className="text-[11px] text-slate-400">{isAr ? card.labelAr : card.labelEn}</div>
                    <div className={`font-mono text-xl font-extrabold ${card.cls}`}>{card.val}</div>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl glass-panel p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-sm font-bold text-white">
                    {isAr ? 'تفصيل الطلبات اليومية (ناجح مقابل فاشل)' : 'Daily Requests Breakdown (Success vs Failed)'}
                  </h2>
                  <span className="text-xs text-cyan-300 font-mono" dir="ltr">
                    {isAr ? 'النموذج الأكثر استخداماً: ' : 'Most Used Model: '}
                    {stats.topModel || '—'}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-slate-400">
                        <th className={`pb-2 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'التاريخ (بغداد)' : 'Date (Baghdad)'}</th>
                        <th className={`pb-2 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'المستخدم' : 'Used'}</th>
                        <th className={`pb-2 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'الناجح' : 'Success'}</th>
                        <th className={`pb-2 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'الفاشل' : 'Failed'}</th>
                        <th className={`pb-2 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'التوكنز التقديرية' : 'Est. Tokens'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] font-mono text-slate-200">
                      {stats.dailySeries.map((pt) => (
                        <tr key={pt.date}>
                          <td className="py-2.5 text-slate-300">{pt.date}</td>
                          <td className="py-2.5 text-white font-bold">{pt.used}</td>
                          <td className="py-2.5 text-emerald-400">{pt.success}</td>
                          <td className="py-2.5 text-rose-400">{pt.failed}</td>
                          <td className="py-2.5 text-violet-300">{pt.tokens.toLocaleString('en-US')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* SECTION 4: DAILY LIMITS */}
      {activeTab === 'limits' && (
        <div className="space-y-5">
          {ent && (
            <div className="rounded-2xl glass-panel p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-white">
                    {isAr ? 'حصتك اليومية المشتركة الحالية' : 'Your Active Shared Daily Quota'}
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isAr
                      ? 'تُحتسب جميع مفاتيح حسابك ضمن هذه الحصة الواحدة، وتُعاد يومياً الساعة 12:00 منتصف الليل بتوقيت بغداد (Asia/Baghdad).'
                      : 'All keys in your account draw from this single shared daily quota, resetting daily at 00:00 Asia/Baghdad.'}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs text-cyan-300 font-mono" dir="ltr">
                  <Clock className="w-4 h-4" />
                  <span>Reset: {formatDateTime(ent.dailyQuota.resetAtIso, lang)}</span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-white">
                    {ent.dailyQuota.used.toLocaleString('en-US')} / {ent.dailyQuota.limit.toLocaleString('en-US')}
                  </span>
                  <span className="text-emerald-300">
                    {isAr
                      ? `المتبقي: ${ent.dailyQuota.remaining.toLocaleString('en-US')}`
                      : `Remaining: ${ent.dailyQuota.remaining.toLocaleString('en-US')}`}
                  </span>
                </div>
                <div className="w-full h-3 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      ent.dailyQuota.percentUsed >= 90 ? 'bg-rose-500' : 'bg-gradient-to-r from-cyan-400 to-violet-500'
                    }`}
                    style={{ width: `${ent.dailyQuota.percentUsed}%` }}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="rounded-2xl glass-panel p-5 sm:p-6 overflow-x-auto space-y-3">
            <h3 className="font-display text-base font-bold text-white">
              {isAr ? 'جدول حدود API حسب الباقة (مُدار مركزياً من المنصة)' : 'API Limits by Subscription Plan (Centrally Managed)'}
            </h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className={`pb-2.5 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'الباقة' : 'Plan'}</th>
                  <th className={`pb-2.5 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'عدد المفاتيح الأقصى' : 'Max API Keys'}</th>
                  <th className={`pb-2.5 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'الطلبات اليومية المشتركة' : 'Shared Daily Requests'}</th>
                  <th className={`pb-2.5 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'حد السرعة (RPM)' : 'Rate Limit (RPM)'}</th>
                  <th className={`pb-2.5 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'التكلفة' : 'API Cost'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-slate-200">
                {plansTable.map((row) => {
                  const isCurrent = ent?.apiPlanTier === row.planTier;
                  return (
                    <tr
                      key={row.planTier}
                      className={isCurrent ? 'bg-cyan-500/10' : ''}
                    >
                      <td className="py-3 font-bold text-white">
                        <span>{isAr ? row.displayNameAr : row.displayNameEn}</span>
                        {isCurrent && (
                          <span className="ms-2 px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[10px]">
                            {isAr ? 'باقتك الحالية' : 'Current'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 font-mono font-semibold text-cyan-300">{row.maxKeys}</td>
                      <td className="py-3 font-mono font-semibold text-white">
                        {row.dailyRequestLimit.toLocaleString('en-US')}
                      </td>
                      <td className="py-3 font-mono text-slate-300">{row.rpmLimit} / min</td>
                      <td className="py-3 font-semibold text-emerald-400">$0.00</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 5: REQUEST HISTORY */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          {!user ? (
            renderGuestGate('سجّل الدخول لعرض سجل طلبات API', 'Sign In to View API Request History')
          ) : (
            <div className="rounded-2xl glass-panel p-5 space-y-4 overflow-x-auto">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-bold text-white">
                    {isAr ? 'سجل طلبات API (بيانات وصفية فقط — بدون محتوى محادثات)' : 'API Request History (Metadata Only — Zero Prompt Logging)'}
                  </h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {isAr
                      ? 'لحماية خصوصيتك، لا نسجّل أبداً نصوص المحادثات أو مفاتيح API السرية.'
                      : 'For strict privacy, conversation messages and secret keys are never logged.'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {(['all', 'success', 'error'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setHistoryFilter(f)}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                        historyFilter === f
                          ? 'neon-btn-primary text-white'
                          : 'bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {f === 'all'
                        ? isAr
                          ? 'الكل'
                          : 'All'
                        : f === 'success'
                          ? isAr
                            ? 'ناجح'
                            : 'Success'
                          : isAr
                            ? 'أخطاء'
                            : 'Errors'}
                    </button>
                  ))}
                </div>
              </div>

              {history.length === 0 ? (
                <p className="text-sm text-slate-400 py-8 text-center">
                  {isAr ? 'لا توجد طلبات مسجّلة حتى الآن.' : 'No API requests logged yet.'}
                </p>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className={`pb-2 ${isAr ? 'text-right' : 'text-left'}`}>Request ID</th>
                      <th className={`pb-2 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'المفتاح' : 'Key'}</th>
                      <th className={`pb-2 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'النموذج الفعلي' : 'Resolved Model'}</th>
                      <th className={`pb-2 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'المزود' : 'Provider'}</th>
                      <th className={`pb-2 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'الحالة' : 'Status'}</th>
                      <th className={`pb-2 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'الزمن' : 'Latency'}</th>
                      <th className={`pb-2 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'التوقيت' : 'Time'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] text-slate-200">
                    {history.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 font-mono text-[11px] text-slate-400" dir="ltr">
                          {r.requestId}
                        </td>
                        <td className="py-2.5 text-slate-200">{r.keyName || '—'}</td>
                        <td className="py-2.5 font-mono text-cyan-300" dir="ltr">
                          {r.resolvedModel || r.requestedModel}
                          {r.isStream && (
                            <span className="ms-1.5 px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 text-[10px]">
                              SSE
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 font-mono text-slate-300">{r.provider || '—'}</td>
                        <td className="py-2.5 font-mono">
                          <span className={r.status === 'success' ? 'text-emerald-400' : 'text-rose-400'}>
                            {r.httpStatus} {r.errorCode ? `(${r.errorCode})` : 'OK'}
                          </span>
                        </td>
                        <td className="py-2.5 font-mono text-slate-300">{r.latencyMs}ms</td>
                        <td className="py-2.5 text-slate-400">{formatDateTime(r.createdAt, lang)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}

      {/* SECTION 6: AVAILABLE MODELS */}
      {activeTab === 'models' && (
        <div className="space-y-4">
          <div className="rounded-2xl glass-panel p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-white">
                {isAr ? 'المحركات والنماذج المجانية المتاحة عبر API' : 'Verified Free Models Available via API'}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {isAr
                  ? 'يتم التحقق من تكلفة $0.00 قبل كل طلب، ويُحظر تماماً التحويل التلقائي إلى أي نموذج مدفوع.'
                  : '$0.00 pricing is strictly verified before every call. Automatic fallback to paid models is permanently disabled.'}
              </p>
            </div>
            <span className="px-3 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-mono font-bold">
              0.00 USD / Token
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {modelsList.map((m) => (
              <div key={m.id} className="rounded-2xl glass-panel p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-sm text-white">{m.displayName}</h3>
                    <div className="flex items-center gap-2 mt-1">
                      <code className="text-xs font-mono text-cyan-300 bg-slate-950/70 px-2 py-0.5 rounded" dir="ltr">
                        {m.id}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copyModelSlug(m.id)}
                        className="text-[11px] text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedSlug === m.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedSlug === m.id ? (isAr ? 'نُسخ' : 'Copied') : (isAr ? 'نسخ' : 'Copy')}</span>
                      </button>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 ${
                      m.available
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                        : 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
                    }`}
                  >
                    {isAr ? m.statusLabelAr : m.statusLabelEn}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {isAr ? m.descriptionAr : m.descriptionEn}
                </p>
                <div className="text-[11px] text-slate-400 border-t border-white/10 pt-2.5">
                  {isAr ? m.freePolicyNoteAr : m.freePolicyNoteEn}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 7: API DOCUMENTATION */}
      {activeTab === 'docs' && <ApiCenterDocsTab lang={lang} gatewayInfo={gatewayInfo} />}

      {/* SECTION 8: ACCOUNT PLAN */}
      {activeTab === 'plan' && (
        <div className="space-y-5">
          {!user || !ent ? (
            renderGuestGate('سجّل الدخول لمراجعة باقة حسابك المرتبطة بـ API', 'Sign In to View Your Synced Account Plan')
          ) : (
            <div className="rounded-2xl glass-panel p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="text-xs text-slate-400">{isAr ? 'الباقة الفعلية المسجّلة في قاعدة البيانات' : 'Active Verified Plan in Database'}</span>
                  <h2 className="font-display text-2xl font-extrabold text-cyan-300 mt-1">
                    {isAr ? ent.planLimit.displayNameAr : ent.planLimit.displayNameEn}
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    {ent.subscriptionExpiresAt
                      ? isAr
                        ? `تاريخ الانتهاء: ${formatDateTime(ent.subscriptionExpiresAt, lang)}`
                        : `Expires: ${formatDateTime(ent.subscriptionExpiresAt, lang)}`
                      : isAr
                        ? 'خطة مجانية مستمرة بدون تاريخ انتهاء'
                        : 'Ongoing free tier without expiration'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate({ page: 'pricing' })}
                    className="px-4 py-2.5 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer"
                  >
                    {isAr ? 'ترقية الاشتراك لرفع حدود API' : 'Upgrade Subscription'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate({ page: 'subscription' })}
                    className="px-4 py-2.5 rounded-xl neon-btn-glass text-xs font-semibold text-slate-200 cursor-pointer"
                  >
                    {isAr ? 'إدارة اشتراكي' : 'Manage Subscription'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-1.5">
                  <div className="font-bold text-emerald-300">{isAr ? 'عند ترقية الاشتراك' : 'On Plan Upgrade'}</div>
                  <p className="text-slate-400 leading-relaxed">
                    {isAr
                      ? 'ترتفع حدود المفاتيح والطلبات اليومية المشتركة تلقائياً وفوراً دون الحاجة لإنشاء مفاتيح جديدة.'
                      : 'Your key limits and shared daily quota automatically increase immediately on all existing keys.'}
                  </p>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-1.5">
                  <div className="font-bold text-amber-300">{isAr ? 'عند تخفيض الاشتراك' : 'On Plan Downgrade'}</div>
                  <p className="text-slate-400 leading-relaxed">
                    {isAr
                      ? 'لا يتم حذف مفاتيحك الموجودة. تُطبّق الحدود اليومية الجديدة فوراً، ويُمنع إنشاء مفاتيح إضافية حتى يصبح عددها ضمن الحد الجديد.'
                      : 'Existing keys are never deleted. New daily limits apply immediately, and new key creation pauses until active keys are within the new limit.'}
                  </p>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-1.5">
                  <div className="font-bold text-cyan-300">{isAr ? 'عند انتهاء الاشتراك' : 'On Subscription Expiry'}</div>
                  <p className="text-slate-400 leading-relaxed">
                    {isAr
                      ? 'يعود الحساب تلقائياً إلى حدود باقة Free (100 طلب/يوم ومفتاح واحد) دون فقدان سجلاتك.'
                      : 'Your account cleanly reverts to Free plan limits (100 req/day, 1 key limit) without losing history.'}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 9: SECURITY SETTINGS */}
      {activeTab === 'security' && (
        <div className="space-y-5">
          {!user || !overview ? (
            renderGuestGate('سجّل الدخول لإدارة إعدادات أمان API', 'Sign In to Manage API Security Settings')
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-2xl glass-panel p-5 space-y-3">
                  <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
                    <Shield className="w-4 h-4 text-emerald-400" />
                    <span>{isAr ? 'ضمانات الحماية المفعّلة تلقائياً' : 'Active Security Protections'}</span>
                  </h2>
                  <ul className="space-y-2 text-xs text-slate-300">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>
                        {isAr
                          ? 'تُخزَّن المفاتيح كبصمة تشفيرية (SHA-256 Hash) فقط ولا تُحفظ كنص مكشوف ولا في LocalStorage.'
                          : 'API keys are stored strictly as SHA-256 hashes — never plaintext and never in browser localStorage.'}
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>
                        {isAr
                          ? 'محتوى المحادثات والرسائل لا يُسجَّل أبداً في سجلات الاستخدام.'
                          : 'Conversation prompts and model outputs are never saved in API usage logs.'}
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>
                        {isAr
                          ? 'حماية متعددة الطبقات (Rate Limit لكل IP وحساب ومفتاح) + قفل تلقائي ضد محاولات التخمين (Brute Force).'
                          : 'Multi-layer rate limiting (IP, account, key) plus automatic brute-force lockout protection.'}
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>
                        {isAr
                          ? 'جميع مفاتيح مزودي النماذج محفوظة حصراً على الخادم ولا تُكشف أبداً للمطورين أو المتصفح.'
                          : 'Upstream AI provider secrets stay strictly on the server and are never exposed.'}
                      </span>
                    </li>
                  </ul>
                </div>

                <div className="rounded-2xl glass-panel p-5 space-y-3 border border-rose-500/25">
                  <h2 className="font-display text-sm font-bold text-rose-200 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-400" />
                    <span>{isAr ? 'إجراء الطوارئ: إلغاء جميع المفاتيح النشطة' : 'Emergency Action: Revoke All Active Keys'}</span>
                  </h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {isAr
                      ? 'إذا اشتبهت في تسريب أي مفتاح، يمكنك إيقاف جميع مفاتيح API النشطة المرتبطة بحسابك فوراً بضغطة واحدة.'
                      : 'If you suspect any credential exposure, immediately revoke every active API key on your account.'}
                  </p>
                  {!confirmRevokeAll ? (
                    <button
                      type="button"
                      disabled={overview.entitlement.activeKeysCount === 0}
                      onClick={() => setConfirmRevokeAll(true)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      <Ban className="w-4 h-4" />
                      <span>
                        {isAr
                          ? `إلغاء جميع المفاتيح النشطة (${overview.entitlement.activeKeysCount})`
                          : `Revoke All Active Keys (${overview.entitlement.activeKeysCount})`}
                      </span>
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={revokingAll}
                        onClick={() => void handleRevokeAll()}
                        className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                      >
                        {revokingAll
                          ? isAr
                            ? 'جارٍ الإلغاء...'
                            : 'Revoking...'
                          : isAr
                            ? 'تأكيد الإلغاء الفوري للكل'
                            : 'Confirm Revoke All'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRevokeAll(false)}
                        className="px-4 py-2 rounded-xl bg-white/10 text-slate-200 text-xs cursor-pointer"
                      >
                        {isAr ? 'تراجع' : 'Cancel'}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Account Security Audit Log */}
              <div className="rounded-2xl glass-panel p-5 overflow-x-auto space-y-3">
                <h3 className="font-display text-sm font-bold text-white">
                  {isAr ? 'سجل التدقيق الأمني لعمليات API الخاصة بك' : 'Your API Security Audit Log'}
                </h3>
                {overview.recentAudit.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">
                    {isAr ? 'لا توجد أحداث مسجلة بعد.' : 'No security events recorded yet.'}
                  </p>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-slate-400">
                        <th className={`pb-2 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'العملية' : 'Action'}</th>
                        <th className={`pb-2 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'التفاصيل' : 'Details'}</th>
                        <th className={`pb-2 ${isAr ? 'text-right' : 'text-left'}`}>{isAr ? 'التوقيت' : 'Timestamp'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] text-slate-300">
                      {overview.recentAudit.map((a) => (
                        <tr key={a.id}>
                          <td className="py-2.5 font-mono text-cyan-300">{a.action}</td>
                          <td className="py-2.5">{a.details}</td>
                          <td className="py-2.5 text-slate-400">{formatDateTime(a.createdAt, lang)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </main>
  );
}
