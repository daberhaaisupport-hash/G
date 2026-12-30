import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  Brain,
  Check,
  ChevronDown,
  Compass,
  Cpu,
  Gauge,
  Globe,
  Lock,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { DaberhaEngineId, DaberhaModeId } from '../utils/freeMultiEngineLogic';
import { MODEL_LOCKED_MESSAGE_AR, type PolicyPlanTier } from '../utils/modelAccessPolicy';
import { parseJsonResponse } from '../utils/safeJson';
import { DaberhaUltraCard, type NvidiaUltraStatusPayload } from './DaberhaUltraCard';

interface ModelCatalogItem {
  id: string;
  accessibleForUser: boolean;
  lockedForUser: boolean;
  requiredMinTier: PolicyPlanTier | null;
  unavailableReasonAr: string | null;
  isFreeCost: boolean;
}

interface ModelCatalogSnapshot {
  effectiveTier: PolicyPlanTier;
  isExpired: boolean;
  models: ModelCatalogItem[];
}

export type { NvidiaUltraStatusPayload };

export interface SelectorModeCard {
  id: DaberhaModeId;
  name: string;
  shortDescAr: string;
  bestForAr: string;
  iconKey: 'zap' | 'sparkles' | 'award' | 'cpu' | 'compass';
  isFree: boolean;
  available: boolean;
  statusLabelAr: string;
  speedLabelAr: string;
  avgLatencyMs: number | null;
  verifiedZeroCost: boolean;
}

export interface SelectorEngineCard {
  id: DaberhaEngineId;
  name: string;
  shortDescAr: string;
  transparencyNoteAr: string;
  iconKey: 'compass' | 'brain' | 'shield' | 'sparkles' | 'zap' | 'globe' | 'cpu';
  configured: boolean;
  available: boolean;
  selectable: boolean;
  freeVerified: boolean;
  quotaPolicyLabelAr?: string;
  modelId?: string;
  modelAvailable?: boolean;
  quotaState?: string;
  lastTtftMs?: number | null;
  errorAr?: string | null;
  modelCount: number;
  avgLatencyMs: number | null;
  speedLabelAr: string;
  statusLabelAr: string;
}

export interface IntelligenceSelectorPayload {
  titleAr: string;
  modes: SelectorModeCard[];
  engines: SelectorEngineCard[];
  nvidiaStatus?: NvidiaUltraStatusPayload | null;
  totalVerifiedFreeModels: number;
  lastRefreshedAt: string;
}

interface DaberhaIntelligenceSelectorProps {
  selectedMode: DaberhaModeId;
  selectedEngine: DaberhaEngineId;
  onSelectMode: (mode: DaberhaModeId) => void;
  onSelectEngine: (engine: DaberhaEngineId) => void;
  disabled?: boolean;
  compact?: boolean;
  streaming?: boolean;
  streamPhase?: 'idle' | 'thinking' | 'generating' | 'imaging';
  error?: string | null;
  canRetry?: boolean;
  onStop?: () => void;
  onRetry?: () => void;
  onStatusLoaded?: (payload: IntelligenceSelectorPayload) => void;
}

function ModeIcon({ iconKey, className }: { iconKey: SelectorModeCard['iconKey']; className?: string }) {
  switch (iconKey) {
    case 'zap':
      return <Zap className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'award':
      return <Award className={className} />;
    case 'compass':
      return <Compass className={className} />;
    case 'cpu':
    default:
      return <Cpu className={className} />;
  }
}

function EngineIcon({ iconKey, className }: { iconKey: SelectorEngineCard['iconKey']; className?: string }) {
  switch (iconKey) {
    case 'compass':
      return <Compass className={className} />;
    case 'brain':
      return <Brain className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'zap':
      return <Zap className={className} />;
    case 'globe':
      return <Globe className={className} />;
    case 'cpu':
      return <Cpu className={className} />;
    case 'shield':
    default:
      return <Shield className={className} />;
  }
}

export function DaberhaIntelligenceSelector({
  selectedMode,
  selectedEngine,
  onSelectMode,
  onSelectEngine,
  disabled = false,
  compact = false,
  streaming = false,
  streamPhase = 'idle',
  error = null,
  canRetry = false,
  onStop,
  onRetry,
  onStatusLoaded,
}: DaberhaIntelligenceSelectorProps) {
  const { user, apiFetch } = useAuth();
  const [data, setData] = useState<IntelligenceSelectorPayload | null>(null);
  const [catalog, setCatalog] = useState<ModelCatalogSnapshot | null>(null);
  const [lockedNotice, setLockedNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [modeModalOpen, setModeModalOpen] = useState(false);
  const [engineModalOpen, setEngineModalOpen] = useState(false);

  const onStatusLoadedRef = useRef(onStatusLoaded);
  const onSelectEngineRef = useRef(onSelectEngine);
  const selectedEngineRef = useRef(selectedEngine);

  useEffect(() => {
    onStatusLoadedRef.current = onStatusLoaded;
  }, [onStatusLoaded]);

  useEffect(() => {
    onSelectEngineRef.current = onSelectEngine;
  }, [onSelectEngine]);

  useEffect(() => {
    selectedEngineRef.current = selectedEngine;
  }, [selectedEngine]);

  const loadSelector = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    try {
      const [res, catalogRes] = await Promise.all([
        fetch(`/api/engines/selector${forceRefresh ? '?refresh=1' : ''}`, {
          credentials: 'include',
        }),
        apiFetch('/api/engines/model-catalog'),
      ]);
      const [parsed, catalogParsed] = await Promise.all([
        parseJsonResponse<IntelligenceSelectorPayload>(
          res,
          'تعذّر تحميل أوضاع ومحركات DABERHA AI.'
        ),
        parseJsonResponse<ModelCatalogSnapshot>(catalogRes),
      ]);
      if (catalogParsed.ok && catalogParsed.data) {
        setCatalog(catalogParsed.data);
      }
      if (parsed.ok && parsed.data) {
        setData(parsed.data);
        onStatusLoadedRef.current?.(parsed.data);
        // If the currently chosen engine is unavailable (e.g., Claude), reset safely to auto
        const curEngine = selectedEngineRef.current;
        const activeEng = parsed.data.engines.find((e) => e.id === curEngine);
        if (activeEng && !activeEng.selectable && curEngine !== 'auto') {
          onSelectEngineRef.current('auto');
        }
      }
    } catch {
      // Silent retry available via refresh button
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadSelector(false);
  }, [loadSelector, user?.id, user?.planTier]);

  const getCatalogItem = useCallback(
    (modelId: string): ModelCatalogItem | null => {
      if (!catalog) return null;
      return catalog.models.find((m) => m.id === modelId) || null;
    },
    [catalog]
  );

  const tierBadgeLabel = (tier: PolicyPlanTier | null): string => {
    if (tier === 'basic') return 'Basic+';
    if (tier === 'pro') return 'Pro+';
    if (tier === 'ultra') return 'Ultra';
    return 'للمشتركين';
  };

  useEffect(() => {
    if (!modeModalOpen && !engineModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModeModalOpen(false);
        setEngineModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modeModalOpen, engineModalOpen]);

  const activeMode =
    data?.modes.find((m) => m.id === selectedMode) || {
      id: selectedMode,
      name:
        selectedMode === 'flash'
          ? 'DABERHA AI Flash'
          : selectedMode === 'smart'
            ? 'DABERHA AI Smart'
            : selectedMode === 'pro'
              ? 'DABERHA AI Pro'
              : selectedMode === 'ultra'
                ? 'DABERHA AI Ultra'
                : 'DABERHA AI Auto',
      shortDescAr: 'يختار أفضل نموذج مجاني متاح حسب المهمة',
      bestForAr: 'توجيه ذكي وتبديل تلقائي عند الضغط دون تكلفة',
      iconKey: 'compass' as const,
      isFree: true,
      available: true,
      statusLabelAr: 'متاح الآن',
      speedLabelAr: 'سريع',
      avgLatencyMs: null,
      verifiedZeroCost: true,
    };

  const activeEngine =
    data?.engines.find((e) => e.id === selectedEngine) || {
      id: selectedEngine,
      name:
        selectedEngine === 'daberha-ultra'
          ? 'DABERHA ULTRA'
          : selectedEngine === 'gpt'
            ? 'DABERHA AI GPT'
            : selectedEngine === 'gemini'
              ? 'DABERHA AI Gemini'
              : selectedEngine === 'groq'
                ? 'DABERHA AI Groq'
                : selectedEngine === 'openrouter'
                  ? 'DABERHA AI OpenRouter'
                  : selectedEngine === 'claude'
                    ? 'DABERHA AI Claude'
                    : 'DABERHA AI Auto',
      shortDescAr: 'اختيار تلقائي ذكي بين جميع المحركات المجانية المتاحة',
      transparencyNoteAr: '',
      iconKey: selectedEngine === 'daberha-ultra' ? ('cpu' as const) : ('compass' as const),
      configured: true,
      available: true,
      selectable: true,
      freeVerified: selectedEngine !== 'daberha-ultra',
      modelCount: 0,
      avgLatencyMs: null,
      speedLabelAr: 'تلقائي',
      statusLabelAr: 'متصل',
    };

  const ultraEngineEntry = data?.engines.find((e) => e.id === 'daberha-ultra') || null;
  const ultraAdminDisabled = ultraEngineEntry?.statusLabelAr === 'متوقف من الإدارة';

  return (
    <>
      {/* Trigger Controls — Clean, Zero Old Select Dropdowns */}
      <div className="flex flex-wrap items-center gap-2" dir="rtl">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setModeModalOpen(true)}
          data-testid="open-intelligence-mode-modal"
          className={`inline-flex items-center gap-2 rounded-xl bg-[#090F20] hover:bg-[#0D162E] border border-sky-400/35 hover:border-sky-400/60 text-right transition-all disabled:opacity-50 ${
            compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs sm:text-sm'
          }`}
        >
          <span className="w-6 h-6 rounded-lg bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
            <ModeIcon iconKey={activeMode.iconKey} className="w-3.5 h-3.5" />
          </span>
          <span className="flex flex-col items-start leading-tight min-w-0">
            <span className="font-bold text-white truncate max-w-[160px] sm:max-w-[200px]" dir="ltr">
              {activeMode.name}
            </span>
            <span className="text-[10px] text-emerald-300 font-medium">
              {loading
                ? 'جارٍ التحقق...'
                : selectedEngine === 'daberha-ultra'
                  ? 'ضمن حصة NVIDIA · Streaming'
                  : `مجاني · ${activeMode.speedLabelAr}`}
            </span>
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => setEngineModalOpen(true)}
          data-testid="open-engine-switcher-modal"
          className={`inline-flex items-center gap-2 rounded-xl bg-[#0A0E1C] hover:bg-[#10182E] border border-white/15 hover:border-violet-400/50 text-slate-200 transition-all disabled:opacity-50 ${
            compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs'
          }`}
        >
          <Cpu className="w-3.5 h-3.5 text-violet-300 shrink-0" />
          <span className="flex flex-col items-start leading-tight">
            <span className="text-[10px] text-slate-400">تغيير محرك الذكاء الاصطناعي</span>
            <span className="font-semibold text-violet-100 truncate max-w-[150px]" dir="ltr">
              {activeEngine.name}
            </span>
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </button>
      </div>

      {/* Modal 1: اختر ذكاء دبّرها AI (5 Mode Cards) */}
      {modeModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="daberha-mode-modal-title"
          dir="rtl"
          onClick={() => setModeModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl bg-[#070C18] border border-sky-400/25 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 bg-[#090F20]">
              <div className="space-y-0.5">
                <h2 id="daberha-mode-modal-title" className="font-display text-lg font-bold text-white">
                  {data?.titleAr || 'اختر ذكاء دبّرها AI'}
                </h2>
                <p className="text-xs text-slate-400">
                  جميع الأوضاع تعمل عبر نماذج مجانية مُتحقَّقة (0.00$) مع تبديل تلقائي عند الازدحام.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadSelector(true)}
                  disabled={refreshing}
                  title="تحديث حالة الأوضاع"
                  className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-slate-300"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-sky-400' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setModeModalOpen(false)}
                  aria-label="إغلاق"
                  className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {lockedNotice && (
              <div
                data-testid="model-locked-notice"
                className="mx-4 sm:mx-5 mt-3 p-3 rounded-xl bg-amber-500/12 border border-amber-400/35 text-amber-100 text-xs flex flex-wrap items-center justify-between gap-2"
              >
                <span className="font-medium">{lockedNotice}</span>
                <a
                  href="/pricing"
                  className="px-3 py-1 rounded-lg bg-amber-400 text-slate-950 font-bold text-[11px] hover:bg-amber-300 transition-colors shrink-0"
                >
                  ترقية الاشتراك
                </a>
              </div>
            )}

            {/* Mode Cards Grid */}
            <div className="p-4 sm:p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(data?.modes || []).map((mode) => {
                const isSelected = selectedMode === mode.id;
                const catEntry = mode.id === 'auto' ? getCatalogItem('auto') : getCatalogItem(`mode:${mode.id}`);
                const isLockedByPlan = Boolean(catEntry?.lockedForUser);
                return (
                  <button
                    key={mode.id}
                    type="button"
                    disabled={!mode.available && !isLockedByPlan}
                    data-testid={`mode-card-${mode.id}`}
                    onClick={() => {
                      if (isLockedByPlan) {
                        setLockedNotice(catEntry?.unavailableReasonAr || MODEL_LOCKED_MESSAGE_AR);
                        return;
                      }
                      setLockedNotice(null);
                      onSelectMode(mode.id);
                      setModeModalOpen(false);
                    }}
                    className={`group text-right rounded-xl p-4 border transition-all flex flex-col justify-between gap-3 ${
                      isSelected
                        ? 'bg-sky-500/12 border-sky-400 ring-1 ring-sky-400/60'
                        : isLockedByPlan
                          ? 'bg-[#090E1B] border-amber-400/25 hover:border-amber-400/50 opacity-85'
                          : mode.available
                            ? 'bg-[#0B1224] border-white/10 hover:border-sky-400/45 hover:bg-[#0E172E]'
                            : 'bg-[#080C17] border-white/5 opacity-55 cursor-not-allowed'
                    } ${mode.id === 'auto' ? 'sm:col-span-2' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 ${
                            isSelected
                              ? 'bg-sky-500/20 border-sky-400/50 text-sky-300'
                              : isLockedByPlan
                                ? 'bg-amber-500/10 border-amber-400/30 text-amber-300'
                                : 'bg-white/[0.04] border-white/10 text-slate-300 group-hover:text-sky-300'
                          }`}
                        >
                          <ModeIcon iconKey={mode.iconKey} className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-white truncate" dir="ltr">
                            {mode.name}
                          </div>
                          <div className="text-[11px] text-sky-300/90 mt-0.5">{mode.shortDescAr}</div>
                        </div>
                      </div>

                      {isLockedByPlan ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-200 bg-amber-500/15 border border-amber-400/35 px-2 py-0.5 rounded-md shrink-0">
                          <Lock className="w-3 h-3" />
                          <span dir="ltr">{tierBadgeLabel(catEntry?.requiredMinTier ?? null)}</span>
                        </span>
                      ) : isSelected ? (
                        <span className="w-6 h-6 rounded-full bg-sky-500 text-slate-950 flex items-center justify-center shrink-0">
                          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-emerald-300 bg-emerald-500/10 border border-emerald-400/25 px-2 py-0.5 rounded-md shrink-0">
                          متاح لباقتك
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-300 leading-6">
                      {mode.id === 'ultra' && data?.nvidiaStatus?.connected && !ultraAdminDisabled
                        ? `${mode.bestForAr} — يدعم DABERHA ULTRA (NVIDIA Nemotron 3 Ultra 550B) ضمن الحصة المتاحة.`
                        : mode.bestForAr}
                    </p>

                    <div className="pt-2 border-t border-white/[0.07] flex items-center justify-between gap-2 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1.5 font-medium ${
                          isLockedByPlan
                            ? 'text-amber-300'
                            : mode.available
                              ? 'text-emerald-300'
                              : 'text-amber-300'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isLockedByPlan
                              ? 'bg-amber-400'
                              : mode.available
                                ? 'bg-emerald-400'
                                : 'bg-amber-400'
                          }`}
                        />
                        {isLockedByPlan ? 'يتطلب ترقية الاشتراك' : mode.statusLabelAr}
                      </span>
                      <span className="inline-flex items-center gap-1 text-slate-400 tabular-nums">
                        <Gauge className="w-3.5 h-3.5 text-sky-400" />
                        <span>{mode.speedLabelAr}</span>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Footer with Engine Switcher Shortcut */}
            <div className="px-5 py-3.5 border-t border-white/10 bg-[#050811] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  المحرك النشط:{' '}
                  <strong className="text-white" dir="ltr">
                    {activeEngine.name}
                  </strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModeModalOpen(false);
                  setEngineModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/35 text-xs font-semibold text-violet-200 transition-colors"
              >
                <Cpu className="w-3.5 h-3.5" />
                <span>تغيير محرك الذكاء الاصطناعي</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: تغيير محرك الذكاء الاصطناعي (6 Engine Cards) */}
      {engineModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="daberha-engine-modal-title"
          dir="rtl"
          onClick={() => setEngineModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl bg-[#070C18] border border-violet-400/25 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 bg-[#090F20]">
              <div className="space-y-0.5">
                <h2 id="daberha-engine-modal-title" className="font-display text-lg font-bold text-white">
                  تغيير محرك الذكاء الاصطناعي
                </h2>
                <p className="text-xs text-slate-400">
                  يشمل المحركات المجانية المُتحقَّقة (0.00$) بالإضافة إلى محرك DABERHA ULTRA (NVIDIA Nemotron 3 Ultra 550B) وفق فحص الحصة المتاحة دون أي رسوم خفية.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadSelector(true)}
                  disabled={refreshing}
                  title="إعادة فحص المحركات"
                  className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-slate-300"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-violet-400' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setEngineModalOpen(false)}
                  aria-label="إغلاق"
                  className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {lockedNotice && (
              <div
                data-testid="engine-locked-notice"
                className="mx-4 sm:mx-5 mt-3 p-3 rounded-xl bg-amber-500/12 border border-amber-400/35 text-amber-100 text-xs flex flex-wrap items-center justify-between gap-2"
              >
                <span className="font-medium">{lockedNotice}</span>
                <a
                  href="/pricing"
                  className="px-3 py-1 rounded-lg bg-amber-400 text-slate-950 font-bold text-[11px] hover:bg-amber-300 transition-colors shrink-0"
                >
                  ترقية الاشتراك
                </a>
              </div>
            )}

            <div className="p-4 sm:p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Flagship DABERHA ULTRA Card (NVIDIA Nemotron 3 Ultra 550B) */}
              <div className="sm:col-span-2">
                {getCatalogItem('daberha-ultra')?.lockedForUser && (
                  <div className="mb-2 px-3 py-1.5 rounded-lg bg-amber-500/12 border border-amber-400/30 text-amber-200 text-[11px] flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        DABERHA ULTRA متاح لباقات{' '}
                        {tierBadgeLabel(getCatalogItem('daberha-ultra')?.requiredMinTier ?? 'pro')}
                      </span>
                    </span>
                    <a href="/pricing" className="underline font-bold text-amber-300">
                      ترقية الاشتراك
                    </a>
                  </div>
                )}
                <DaberhaUltraCard
                  status={data?.nvidiaStatus ?? null}
                  selected={selectedEngine === 'daberha-ultra'}
                  disabled={disabled}
                  adminDisabled={ultraAdminDisabled}
                  streaming={streaming}
                  streamPhase={streamPhase}
                  error={selectedEngine === 'daberha-ultra' ? error : null}
                  canRetry={canRetry}
                  refreshing={refreshing}
                  onSelect={() => {
                    const ultraCat = getCatalogItem('daberha-ultra');
                    if (ultraCat?.lockedForUser) {
                      setLockedNotice(ultraCat.unavailableReasonAr || MODEL_LOCKED_MESSAGE_AR);
                      return;
                    }
                    setLockedNotice(null);
                    onSelectEngine('daberha-ultra');
                    onSelectMode('ultra');
                    setEngineModalOpen(false);
                  }}
                  onStop={onStop}
                  onRetry={onRetry}
                  onRefreshStatus={() => void loadSelector(true)}
                />
              </div>

              {(data?.engines || [])
                .filter((eng) => eng.id !== 'daberha-ultra')
                .map((eng) => {
                  const isSelected = selectedEngine === eng.id;
                  const catEntry = getCatalogItem(eng.id);
                  const isLockedByPlan = Boolean(catEntry?.lockedForUser);
                  const isDisabled = !eng.selectable && !isLockedByPlan;
                  return (
                    <button
                      key={eng.id}
                      type="button"
                      disabled={isDisabled}
                      data-testid={`engine-card-${eng.id}`}
                      onClick={() => {
                        if (isLockedByPlan) {
                          setLockedNotice(catEntry?.unavailableReasonAr || MODEL_LOCKED_MESSAGE_AR);
                          return;
                        }
                        if (!isDisabled) {
                          setLockedNotice(null);
                          onSelectEngine(eng.id);
                          setEngineModalOpen(false);
                        }
                      }}
                      className={`text-right rounded-xl p-4 border transition-all flex flex-col justify-between gap-2.5 ${
                        isSelected
                          ? 'bg-violet-500/15 border-violet-400 ring-1 ring-violet-400/60'
                          : isLockedByPlan
                            ? 'bg-[#090E1B] border-amber-400/25 hover:border-amber-400/50 opacity-85'
                            : !isDisabled
                              ? 'bg-[#0B1224] border-white/10 hover:border-violet-400/45 hover:bg-[#0F172D]'
                              : 'bg-[#080B14] border-white/[0.06] opacity-60 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-violet-500/20 border-violet-400/50 text-violet-300'
                                : isLockedByPlan
                                  ? 'bg-amber-500/10 border-amber-400/30 text-amber-300'
                                  : !isDisabled
                                    ? 'bg-white/[0.04] border-white/10 text-slate-300'
                                    : 'bg-white/[0.02] border-white/[0.06] text-slate-500'
                            }`}
                          >
                            <EngineIcon iconKey={eng.iconKey} className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-white truncate" dir="ltr">
                              {eng.name}
                            </div>
                            <div
                              className={`text-[11px] mt-0.5 font-medium ${
                                isLockedByPlan
                                  ? 'text-amber-300'
                                  : eng.available
                                    ? 'text-emerald-300'
                                    : 'text-amber-300'
                              }`}
                            >
                              {isLockedByPlan ? 'يتطلب ترقية الاشتراك' : eng.statusLabelAr}
                            </div>
                          </div>
                        </div>
                        {isLockedByPlan ? (
                          <span className="inline-flex items-center gap-1 text-[10px] text-amber-200 bg-amber-500/15 border border-amber-400/35 px-2 py-0.5 rounded-md shrink-0">
                            <Lock className="w-3 h-3" />
                            <span dir="ltr">{tierBadgeLabel(catEntry?.requiredMinTier ?? null)}</span>
                          </span>
                        ) : isSelected ? (
                          <span className="w-6 h-6 rounded-full bg-violet-400 text-slate-950 flex items-center justify-center shrink-0">
                            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                          </span>
                        ) : isDisabled ? (
                          <span className="inline-flex items-center gap-1 text-[10px] text-amber-300 bg-amber-500/10 border border-amber-400/25 px-2 py-0.5 rounded-md shrink-0">
                            <Lock className="w-3 h-3" />
                            <span>غير متاح</span>
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-emerald-300 bg-emerald-500/10 border border-emerald-400/25 px-2 py-0.5 rounded-md shrink-0">
                            متاح لباقتك
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-300 leading-5">{eng.shortDescAr}</p>
                      <p className="text-[11px] text-slate-400 leading-5 border-t border-white/[0.06] pt-2">
                        {eng.transparencyNoteAr}
                      </p>
                    </button>
                  );
                })}
            </div>

            <div className="px-5 py-3 border-t border-white/10 bg-[#050811] flex items-center justify-between text-xs text-slate-400">
              <span>
                إجمالي النماذج المجانية المُتحقَّقة حالياً:{' '}
                <strong className="text-emerald-300 tabular-nums">{data?.totalVerifiedFreeModels ?? 0}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setEngineModalOpen(false);
                  setModeModalOpen(true);
                }}
                className="text-sky-300 hover:text-sky-200 font-medium"
              >
                العودة لاختيار وضع الذكاء
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
