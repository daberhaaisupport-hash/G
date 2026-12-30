import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  Check,
  Compass,
  Globe,
  Hand,
  Info,
  Loader2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import { searchCuratedLanguages } from '../i18n/languageRegistry';
import type { LanguageEntry, LanguageSupportTier } from '../i18n/types';

type SelectorFilterTab =
  | 'all'
  | 'full'
  | 'regional'
  | 'dialect'
  | 'indigenous'
  | 'historical'
  | 'sign'
  | 'sign-study';

interface LanguageStatsResponse {
  totalCatalogEntries: number;
  officialIso6393Count: number;
  fullUiLanguagesCount: number;
  byDirection: { rtl: number; ltr: number };
  byCategory: Record<string, number>;
  bySupportTier: Record<string, number>;
}

interface SignStudyResponse {
  titleAr: string;
  titleEn: string;
  summaryAr: string;
  summaryEn: string;
  catalogedSignLanguagesCount: number;
  currentCapabilities: Array<{
    area: string;
    status: 'supported' | 'planned';
    detailAr: string;
    detailEn: string;
  }>;
  technicalArchitecture: Array<{
    layer: string;
    detailAr: string;
    detailEn: string;
  }>;
  keyChallenges: Array<{
    titleAr: string;
    titleEn: string;
  }>;
}

interface GlobalLanguageSelectorProps {
  compact?: boolean;
  micro?: boolean;
}

export const GlobalLanguageSelector: React.FC<GlobalLanguageSelectorProps> = ({
  compact = false,
  micro = false,
}) => {
  const { activeEntry, t, setSelectorOpen } = useI18n();
  const shortCode = activeEntry.code.split('-')[0].toUpperCase();

  return (
    <button
      type="button"
      onClick={() => setSelectorOpen(true)}
      data-testid="global-language-trigger"
      title={`${t('lang.currentLanguage')}: ${activeEntry.nativeName} (${activeEntry.iso6393.toUpperCase()})`}
      aria-label={`${t('lang.selectorTitle')} — ${activeEntry.nativeName}`}
      className={`inline-flex items-center justify-center gap-1.5 rounded-full border border-sky-400/20 bg-[#09152E]/85 text-slate-100 hover:border-sky-400/55 hover:text-sky-200 transition cursor-pointer shrink-0 whitespace-nowrap ${
        micro
          ? 'h-9 px-2.5 text-[11px]'
          : compact
            ? 'h-9 px-2.5 text-xs'
            : 'h-9 px-3 text-xs'
      }`}
    >
      <Globe className="w-3.5 h-3.5 text-sky-400 shrink-0" />
      {micro ? (
        <span className="font-mono font-bold tracking-wide text-[11px]">{shortCode}</span>
      ) : (
        <>
          <span className="font-semibold max-w-[82px] sm:max-w-[96px] truncate">
            {activeEntry.nativeName}
          </span>
          {!compact && (
            <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded-md bg-sky-500/12 text-sky-300 border border-sky-400/25">
              {shortCode}
            </span>
          )}
        </>
      )}
    </button>
  );
};

export const GlobalLanguageSelectorModal: React.FC = () => {
  const {
    activeEntry,
    dir,
    isRtl,
    aiLanguageMode,
    setAiLanguageMode,
    setLanguage,
    detectBrowserLanguage,
    t,
    formatNumber,
    selectorOpen,
    setSelectorOpen,
    selectorInitialTab,
  } = useI18n();

  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<SelectorFilterTab>('all');
  const [remoteItems, setRemoteItems] = useState<LanguageEntry[] | null>(null);
  const [remoteTotal, setRemoteTotal] = useState<number>(0);
  const [searching, setSearching] = useState(false);
  const [stats, setStats] = useState<LanguageStatsResponse | null>(null);
  const [signStudy, setSignStudy] = useState<SignStudyResponse | null>(null);
  const [loadingSignStudy, setLoadingSignStudy] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (selectorOpen) {
      setActiveTab(selectorInitialTab || 'all');
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
    }
  }, [selectorOpen, selectorInitialTab]);

  // Close on Escape
  useEffect(() => {
    if (!selectorOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectorOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectorOpen, setSelectorOpen]);

  // Fetch ISO 639-3 global catalog stats once when modal opens
  useEffect(() => {
    if (!selectorOpen || stats) return;
    void fetch('/api/languages/stats')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: LanguageStatsResponse | null) => {
        if (data) setStats(data);
      })
      .catch(() => {});
  }, [selectorOpen, stats]);

  // Fetch Sign Language Feasibility Study when user opens the study tab
  useEffect(() => {
    if (!selectorOpen || activeTab !== 'sign-study' || signStudy) return;
    setLoadingSignStudy(true);
    void fetch('/api/languages/sign-study')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SignStudyResponse | null) => {
        if (data) setSignStudy(data);
      })
      .catch(() => {})
      .finally(() => setLoadingSignStudy(false));
  }, [selectorOpen, activeTab, signStudy]);

  // Instant curated client results while live ISO 639-3 search loads
  const curatedResults = useMemo(() => {
    if (activeTab === 'sign-study') return [];
    return searchCuratedLanguages(query, activeTab);
  }, [query, activeTab]);

  // Live debounced search across all 7,867+ ISO 639-3 languages
  useEffect(() => {
    if (!selectorOpen || activeTab === 'sign-study') return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearching(true);
      const params = new URLSearchParams({
        q: query.trim(),
        filter: activeTab,
        limit: '80',
      });
      void fetch(`/api/languages/search?${params.toString()}`, { signal: controller.signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { total: number; items: LanguageEntry[] } | null) => {
          if (data && Array.isArray(data.items)) {
            setRemoteItems(data.items);
            setRemoteTotal(data.total);
          }
        })
        .catch(() => {})
        .finally(() => setSearching(false));
    }, query.trim() ? 160 : 40);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [selectorOpen, query, activeTab]);

  const displayedItems = remoteItems ?? curatedResults;
  const displayedTotal = remoteItems ? remoteTotal : curatedResults.length;

  const getTierBadge = (tier: LanguageSupportTier) => {
    switch (tier) {
      case 'full':
        return {
          label: t('lang.tierFull'),
          cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
        };
      case 'ai_partial_ui':
        return {
          label: t('lang.tierAiPartial'),
          cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
        };
      case 'sign_visual':
        return {
          label: t('lang.tierSign'),
          cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
        };
      default:
        return {
          label: t('lang.tierAiLimited'),
          cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
        };
    }
  };

  const handleSelectLanguage = (entry: LanguageEntry) => {
    setLanguage(entry);
    setSelectorOpen(false);
  };

  const tabs: Array<{ id: SelectorFilterTab; label: string }> = [
    { id: 'all', label: t('lang.filterAll') },
    { id: 'full', label: t('lang.filterFullUi') },
    { id: 'regional', label: t('lang.filterRegional') },
    { id: 'dialect', label: t('lang.filterDialects') },
    { id: 'indigenous', label: t('lang.filterIndigenous') },
    { id: 'historical', label: t('lang.filterHistorical') },
    { id: 'sign', label: t('lang.filterSign') },
  ];

  const isArabicUi = activeEntry.uiDictionaryCode === 'ar';

  if (!selectorOpen || typeof document === 'undefined') return null;

  return createPortal(
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-md"
            dir={dir}
            role="dialog"
            aria-modal="true"
            aria-label={t('lang.selectorTitle')}
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectorOpen(false);
            }}
          >
            <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl border border-sky-400/25 bg-[#060F24]/96 text-slate-100 shadow-[0_24px_70px_-18px_rgba(2,6,23,0.95)] overflow-hidden">
              {/* Header */}
              <div className="px-5 py-4 border-b border-sky-400/15 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-400 shrink-0">
                      <Globe className="w-4 h-4" />
                    </div>
                    <h2 className="font-display text-base sm:text-lg font-extrabold text-white truncate">
                      {t('lang.selectorTitle')}
                    </h2>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    {t('lang.selectorSubtitle')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectorOpen(false)}
                  aria-label={t('lang.closeSelector')}
                  className="p-2 rounded-xl border border-sky-400/20 bg-[#09152E] text-slate-300 hover:text-white hover:border-sky-400/50 transition cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Controls: Search + Browser Auto-Detect + AI Policy */}
              <div className="px-5 py-3.5 border-b border-sky-400/15 space-y-3 bg-[#050A18]/65">
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-sky-400/80 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        if (activeTab === 'sign-study') setActiveTab('all');
                      }}
                      data-testid="global-language-search"
                      placeholder={t('lang.searchPlaceholder')}
                      className="w-full rounded-xl bg-[#09152E] border border-sky-400/22 ps-10 pe-9 py-2.5 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-400/70"
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery('')}
                        aria-label={t('common.close')}
                        className="absolute top-1/2 -translate-y-1/2 end-2.5 p-1 text-slate-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      detectBrowserLanguage();
                      setSelectorOpen(false);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-sky-500/35 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20 text-xs font-semibold transition cursor-pointer shrink-0"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>{t('lang.autoDetectBrowser')}</span>
                  </button>
                </div>

                {/* AI Response Language Policy Toggle */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-slate-800/90 bg-slate-900/60 px-3.5 py-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <Sparkles className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                    <span className="text-xs font-semibold text-slate-200 truncate">
                      {t('lang.aiPolicyTitle')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setAiLanguageMode('auto')}
                      data-testid="ai-policy-auto"
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                        aiLanguageMode === 'auto'
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-400/45'
                          : 'bg-slate-800/70 text-slate-400 border border-transparent hover:text-slate-200'
                      }`}
                    >
                      {t('lang.aiPolicyAuto')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiLanguageMode('manual')}
                      data-testid="ai-policy-manual"
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                        aiLanguageMode === 'manual'
                          ? 'bg-violet-500/20 text-violet-300 border border-violet-400/45'
                          : 'bg-slate-800/70 text-slate-400 border border-transparent hover:text-slate-200'
                      }`}
                    >
                      {t('lang.aiPolicyManual')}
                    </button>
                  </div>
                </div>

                {/* Category Filter Tabs */}
                <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
                  {tabs.map((tab) => {
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                          active
                            ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                            : 'bg-slate-900/70 text-slate-400 border border-slate-800/80 hover:text-slate-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setActiveTab('sign-study')}
                    data-testid="open-sign-study-tab"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                      activeTab === 'sign-study'
                        ? 'bg-violet-500/20 text-violet-200 border border-violet-400/50'
                        : 'bg-violet-500/10 text-violet-300 border border-violet-500/25 hover:bg-violet-500/20'
                    }`}
                  >
                    <Hand className="w-3.5 h-3.5" />
                    <span>{t('lang.signStudyButton')}</span>
                  </button>
                </div>
              </div>

              {/* Body: Either Language List or Sign Language Feasibility Study */}
              <div className="flex-1 overflow-y-auto px-5 py-3.5">
                {activeTab === 'sign-study' ? (
                  <div className="space-y-4">
                    {loadingSignStudy && !signStudy ? (
                      <div className="py-12 flex items-center justify-center gap-2 text-slate-400 text-sm">
                        <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
                        <span>{t('common.loading')}</span>
                      </div>
                    ) : signStudy ? (
                      <>
                        <div className="rounded-xl border border-violet-500/35 bg-violet-500/10 p-4 space-y-2">
                          <div className="flex items-center gap-2 text-violet-300 font-bold text-sm">
                            <BookOpen className="w-4 h-4 shrink-0" />
                            <span>{isArabicUi ? signStudy.titleAr : signStudy.titleEn}</span>
                          </div>
                          <p className="text-xs text-slate-200 leading-relaxed">
                            {isArabicUi ? signStudy.summaryAr : signStudy.summaryEn}
                          </p>
                          <div className="text-[11px] font-mono text-violet-300/90">
                            ISO 639-3 Sign Languages Cataloged: {formatNumber(signStudy.catalogedSignLanguagesCount ?? 0)}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div className="rounded-xl border border-emerald-500/25 bg-slate-900/70 p-3.5 space-y-2">
                            <h3 className="text-xs font-bold text-emerald-300">
                              {isArabicUi ? 'القدرات الحالية والخطط المستقبلية' : 'Current Capabilities & Planned'}
                            </h3>
                            <ul className="space-y-2 text-xs text-slate-300">
                              {(signStudy.currentCapabilities ?? []).map((item, idx) => (
                                <li key={idx} className="flex items-start gap-2">
                                  {item.status === 'supported' ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                                  ) : (
                                    <Info className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                                  )}
                                  <div className="min-w-0">
                                    <div className="font-semibold text-white text-[11px]">{item.area}</div>
                                    <div className="text-[11px] text-slate-400 leading-relaxed">
                                      {isArabicUi ? item.detailAr : item.detailEn}
                                    </div>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          </div>

                          <div className="rounded-xl border border-amber-500/25 bg-slate-900/70 p-3.5 space-y-2">
                            <h3 className="text-xs font-bold text-amber-300">
                              {isArabicUi ? 'التحديات التقنية واللغوية الأساسية' : 'Key Technical & Linguistic Challenges'}
                            </h3>
                            <ul className="space-y-2 text-xs text-slate-300">
                              {(signStudy.keyChallenges ?? []).map((item, idx) => (
                                <li key={idx} className="flex items-start gap-2">
                                  <Info className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                                  <span className="leading-relaxed">{isArabicUi ? item.titleAr : item.titleEn}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        </div>

                        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-2.5">
                          <h3 className="text-xs font-bold text-sky-300">
                            {isArabicUi
                              ? 'المعمارية التقنية لدعم الفيديو والإيماءات الحية'
                              : 'Technical Architecture for Live Video & Gesture Recognition'}
                          </h3>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            {(signStudy.technicalArchitecture ?? []).map((req, idx) => (
                              <div key={idx} className="rounded-lg border border-slate-800/90 bg-slate-950/60 p-2.5">
                                <div className="text-xs font-semibold text-white">
                                  {req.layer}
                                </div>
                                <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                                  {isArabicUi ? req.detailAr : req.detailEn}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      </>
                    ) : null}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 pb-1">
                      <span>
                        {t('lang.totalRegistryNote', {
                          total: formatNumber(stats?.totalCatalogEntries ?? 7878),
                          full: formatNumber(stats?.fullUiLanguagesCount ?? 30),
                        })}
                      </span>
                      <span className="flex items-center gap-1.5">
                        {searching && <Loader2 className="w-3 h-3 animate-spin text-sky-400" />}
                        <span className="font-mono">
                          {formatNumber(displayedTotal)}
                        </span>
                      </span>
                    </div>

                    {displayedItems.length === 0 ? (
                      <div className="py-10 text-center text-sm text-slate-400">
                        {t('lang.noResults')}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {displayedItems.map((entry) => {
                          const isSelected =
                            entry.code.toLowerCase() === activeEntry.code.toLowerCase();
                          const badge = getTierBadge(entry.supportTier);
                          return (
                            <button
                              key={`${entry.code}-${entry.iso6393}`}
                              type="button"
                              onClick={() => handleSelectLanguage(entry)}
                              data-testid={`lang-option-${entry.code}`}
                              className={`w-full text-start rounded-xl border p-3 transition flex items-start justify-between gap-2.5 cursor-pointer ${
                                isSelected
                                  ? 'border-sky-400/70 bg-sky-500/12 shadow-sm shadow-sky-500/10'
                                  : 'border-slate-800/90 bg-slate-900/55 hover:border-slate-600 hover:bg-slate-900/90'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span
                                    className="font-bold text-sm text-white truncate"
                                    dir={entry.dir}
                                  >
                                    {entry.nativeName}
                                  </span>
                                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700/70">
                                    {entry.iso6393}
                                  </span>
                                  <span className="text-[10px] font-mono uppercase text-slate-500">
                                    {entry.dir}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                                  {entry.nameEn}
                                  {entry.nameAr && entry.nameAr !== entry.nameEn
                                    ? ` · ${entry.nameAr}`
                                    : ''}
                                </div>
                                <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-medium border ${badge.cls}`}
                                  >
                                    {badge.label}
                                  </span>
                                  <span className="text-[10px] text-slate-500 truncate max-w-[140px]">
                                    {entry.region}
                                  </span>
                                </div>
                              </div>
                              {isSelected && (
                                <div className="w-5 h-5 rounded-full bg-sky-500/20 border border-sky-400/50 flex items-center justify-center text-sky-300 shrink-0 mt-0.5">
                                  <Check className="w-3 h-3" />
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Footer note */}
              <div className="px-5 py-2.5 border-t border-sky-400/15 bg-[#050A18]/80 flex items-center justify-between gap-3 text-[11px] text-slate-400">
                <span className="truncate">{t('lang.preservingChatHint')}</span>
                <span className="font-mono text-slate-500 shrink-0">
                  {isRtl ? 'RTL' : 'LTR'} · {activeEntry.iso6393.toUpperCase()}
                </span>
              </div>
            </div>
          </div>,
          document.body
        );
};
