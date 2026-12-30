import { useMemo, type MouseEvent } from 'react';
import {
  ArrowLeft,
  Bot,
  Code2,
  Cpu,
  Crown,
  FileText,
  Film,
  Gem,
  Globe,
  Image as ImageIcon,
  Network,
  ShieldCheck,
  Sparkles,
  Workflow,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { QUICK_TOOL_TINT_STYLES } from '../design/designSystem';
import { getRedesignCopy } from '../i18n/redesignCopy';
import { isSpaPrimaryClick } from '../utils/seoMetaLogic';
import { AdsterraAdSlot } from './AdsterraAdSlot';
import {
  ExtendedResponsiveBannerSlot,
  ExtendedSmartLinkCard,
} from './ExtendedAdPlacement';
import { SmartLinkPromoCard } from './SmartLinkPromoCard';
import type { AppRoute } from './Navbar';
import { ChatAssistantView } from './tools/ChatAssistantView';
import { DaberhaStatusTag } from './ui/DesignPrimitives';

interface HomePageProps {
  onNavigate: (next: AppRoute) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onChatActiveChange?: (active: boolean) => void;
}

const QUICK_TOOL_ICONS: Record<string, typeof Globe> = {
  'smart-search': Globe,
  'doc-analysis': FileText,
  'code-assistant': Code2,
  'video-studio': Film,
  'image-studio': ImageIcon,
};

const AGENT_ICONS: Record<string, typeof Bot> = {
  'super-agent': Bot,
  'ai-browser': Globe,
  'coding-sandbox': Code2,
  automation: Workflow,
};

const TRUST_ICONS: Record<string, typeof ShieldCheck> = {
  security: ShieldCheck,
  speed: Zap,
  models: Network,
  experience: Gem,
};

export function HomePage({ onNavigate, onOpenAuth, onChatActiveChange }: HomePageProps) {
  const { user, quota, aiStatus, announcements } = useAuth();
  const { locale, openSelectorWithTab } = useI18n();
  const copy = getRedesignCopy(locale);

  const bannerAnnouncement = announcements.find((a) => a.isActive && a.placement === 'banner');
  const aiOnline = aiStatus ? Boolean(aiStatus.geminiReady) : true;

  const usagePercent = useMemo(() => {
    if (!quota || !quota.dailyLimit || quota.dailyLimit <= 0) return 0;
    return Math.min(100, Math.round((quota.usedToday / quota.dailyLimit) * 100));
  }, [quota]);

  const handleAnchorNav = (e: MouseEvent<HTMLAnchorElement>, target: AppRoute) => {
    if (isSpaPrimaryClick(e)) {
      e.preventDefault();
      onNavigate(target);
    }
  };

  const homeTopBanner = bannerAnnouncement ? (
    <div className="relative z-10 border-b border-sky-400/15 bg-[#071124]/80 backdrop-blur-md">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-center gap-2 text-xs sm:text-sm text-slate-200 text-center">
        <span className="font-semibold text-sky-300">{bannerAnnouncement.titleAr}</span>
        <span aria-hidden="true" className="text-slate-600">·</span>
        <span className="text-slate-300">{bannerAnnouncement.bodyAr}</span>
      </div>
    </div>
  ) : null;

  const homeDashboardBelow = (
    <div className="space-y-10 sm:space-y-12">
      {/* ================================================================
          SECTION 2: QUICK TOOLS (5 Tinted Glowing Cards matching reference)
         ================================================================ */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300">
              <Sparkles className="w-4 h-4" />
            </span>
            <div>
              <h2 className="font-display text-xl font-bold text-white">
                {copy.home.quickToolsTitle}
              </h2>
              <p className="text-xs text-slate-400">{copy.home.quickToolsSubtitle}</p>
            </div>
          </div>
          <a
            href="/discover"
            onClick={(e) => handleAnchorNav(e, { page: 'discover' })}
            className="text-xs sm:text-sm font-semibold text-sky-300 hover:text-sky-200 inline-flex items-center gap-1.5"
          >
            <span>{copy.home.viewAllTools}</span>
            <ArrowLeft className="w-4 h-4 dir-flip" />
          </a>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {copy.home.quickTools.map((tool) => {
            const style = QUICK_TOOL_TINT_STYLES[tool.tint];
            const Icon = QUICK_TOOL_ICONS[tool.id] || Sparkles;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() =>
                  onNavigate(
                    tool.routeType === 'super'
                      ? { page: 'super', section: tool.section }
                      : { page: 'tool', slug: tool.slug }
                  )
                }
                className={`group relative rounded-2xl border p-4 min-h-[126px] text-start flex flex-col justify-between transition-all duration-200 cursor-pointer ${style.card}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${style.iconBg} ${style.iconColor}`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <span
                    aria-hidden="true"
                    className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-all duration-200 ${style.arrowBg}`}
                  >
                    <ArrowLeft className="w-3.5 h-3.5 dir-flip" />
                  </span>
                </div>

                <div className="mt-3.5 space-y-0.5">
                  <h3 className="font-display text-sm font-bold text-white leading-snug">
                    {tool.title}
                  </h3>
                  <p className="text-[11.5px] text-slate-300/85 line-clamp-1">{tool.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* ================================================================
          SECTION 3: AVAILABLE BRANDED INTELLIGENCE MODES (NO VENDOR LEAKS)
         ================================================================ */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
              <Cpu className="w-4 h-4" />
            </span>
            <div>
              <h2 className="font-display text-xl font-bold text-white">
                {copy.home.modelsTitle}
              </h2>
              <p className="text-xs text-slate-400">{copy.home.modelsSubtitle}</p>
            </div>
          </div>
          <DaberhaStatusTag
            label={aiOnline ? copy.home.modelOnline : copy.home.modelReady}
            tone={aiOnline ? 'live' : 'ready'}
            dot
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {copy.home.models.map((model) => (
            <button
              key={model.id}
              type="button"
              onClick={() => {
                const inputEl = document.getElementById('daberha-hero-chat-input');
                if (inputEl) {
                  inputEl.focus();
                  inputEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                } else {
                  onNavigate({ page: 'tool', slug: 'chat' });
                }
              }}
              className="group glass-card neon-card-hover rounded-2xl p-4 text-start flex flex-col justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-sm font-extrabold text-white group-hover:text-sky-200 transition-colors">
                  {model.name}
                </span>
                <DaberhaStatusTag
                  label={model.tag}
                  tone={model.id === 'ultra' ? 'premium' : model.id === 'fast' ? 'live' : 'ready'}
                />
              </div>
              <p className="text-xs text-slate-300/85 leading-relaxed">{model.description}</p>
            </button>
          ))}
        </div>
      </section>

      {/* ================================================================
          SECTION 4: SMART AGENTS + REAL SUBSCRIPTION & USAGE STRIP
         ================================================================ */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Smart Agents (8 cols) */}
        <div className="lg:col-span-8 glass-panel rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-white">
                {copy.home.agentsTitle}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">{copy.home.agentsSubtitle}</p>
            </div>
            <a
              href="/agents"
              onClick={(e) => handleAnchorNav(e, { page: 'agents' })}
              className="text-xs font-semibold text-sky-300 hover:text-sky-200 inline-flex items-center gap-1"
            >
              <span>{copy.home.exploreAgents}</span>
              <ArrowLeft className="w-3.5 h-3.5 dir-flip" />
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {copy.home.agents.map((agent) => {
              const Icon = AGENT_ICONS[agent.id] || Bot;
              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => onNavigate({ page: 'super', section: agent.section })}
                  className="group rounded-2xl bg-[#09152E]/75 border border-sky-400/15 hover:border-sky-400/45 p-4 text-start transition-all flex items-start gap-3 cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0 group-hover:scale-105 transition-transform">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-bold text-white truncate">
                        {agent.title}
                      </h3>
                      <span className="text-[10px] font-semibold text-sky-300/90 shrink-0">
                        {agent.tag}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300/85 leading-relaxed line-clamp-2">
                      {agent.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Real Subscription & Usage Card (4 cols) */}
        <div className="lg:col-span-4 glass-panel rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-white">
                {copy.home.subscriptionTitle}
              </h2>
              <span className="w-8 h-8 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-amber-300">
                <Crown className="w-4 h-4" />
              </span>
            </div>

            {user && quota ? (
              <div className="space-y-4 pt-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">{copy.sidebar.currentPlanLabel}</span>
                  <DaberhaStatusTag label={quota.planNameAr || user.planTier} tone="premium" />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-[#071124] border border-sky-400/14 p-3">
                    <div className="text-[11px] text-slate-400">{copy.home.usedToday}</div>
                    <div className="font-display text-xl font-extrabold text-white tabular-nums mt-0.5">
                      {quota.usedToday}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#071124] border border-sky-400/14 p-3">
                    <div className="text-[11px] text-slate-400">{copy.home.remainingToday}</div>
                    <div className="font-display text-xl font-extrabold text-sky-300 tabular-nums mt-0.5">
                      {quota.remainingToday}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>{copy.home.dailyLimit}</span>
                    <span className="font-mono text-slate-200 tabular-nums">
                      {quota.usedToday} / {quota.dailyLimit}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-800/90 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-blue-500 transition-all"
                      style={{ width: `${usagePercent}%` }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs sm:text-sm text-slate-300/85 leading-relaxed pt-1">
                {copy.home.subscriptionGuestDesc}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'pricing' })}
                  className="w-full py-2.5 px-4 rounded-xl neon-btn-primary text-xs sm:text-sm font-bold cursor-pointer"
                >
                  {copy.home.upgradeAction}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'subscription' })}
                  className="w-full py-2.5 px-4 rounded-xl neon-btn-glass text-xs font-semibold text-slate-200 cursor-pointer"
                >
                  {copy.home.manageBilling}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  className="w-full py-2.5 px-4 rounded-xl neon-btn-primary text-xs sm:text-sm font-bold cursor-pointer"
                >
                  {copy.home.startFreeAccount}
                </button>
                <button
                  type="button"
                  onClick={() => openSelectorWithTab('all')}
                  className="w-full py-2.5 px-4 rounded-xl neon-btn-glass text-xs font-semibold text-sky-200 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>7,867+ ISO 639-3</span>
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Adsterra Responsive Banner Placement (Preserved cleanly) */}
      <AdsterraAdSlot variant="responsive_banner" placementId="home-mid-banner" />

      {/* ================================================================
          SECTION 5: BOTTOM 4-PILLAR TRUST BAR + GLOWING CYAN DABERHA CARD
         ================================================================ */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className="xl:col-span-9 glass-panel rounded-2xl p-4 sm:p-5 grid grid-cols-2 lg:grid-cols-4 gap-4 items-center">
          {copy.home.trustPillars.map((pillar, index) => {
            const Icon = TRUST_ICONS[pillar.id] || ShieldCheck;
            const iconColor =
              pillar.id === 'speed'
                ? 'text-amber-300'
                : pillar.id === 'security'
                  ? 'text-emerald-300'
                  : 'text-sky-300';
            return (
              <div
                key={pillar.id}
                className={`flex items-center gap-3 ${
                  index > 0 ? 'lg:border-s lg:border-sky-400/12 lg:ps-4' : ''
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-xl bg-sky-500/10 border border-sky-400/20 flex items-center justify-center shrink-0 ${iconColor}`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-xs sm:text-sm font-bold text-white truncate">
                    {pillar.title}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">{pillar.subtitle}</div>
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            const inputEl = document.getElementById('daberha-hero-chat-input');
            if (inputEl) {
              inputEl.focus();
              inputEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            } else {
              onNavigate({ page: 'tool', slug: 'chat' });
            }
          }}
          className="xl:col-span-3 daberha-brand-callout rounded-2xl p-4 sm:p-5 text-start flex flex-col justify-center gap-1 hover:brightness-110 transition-all cursor-pointer"
        >
          <div className="font-display text-sm sm:text-base font-extrabold tracking-wide text-white">
            DABERHA <span className="text-sky-300">AI</span>
          </div>
          <p className="text-xs text-sky-100/90 leading-relaxed">
            {copy.home.brandCalloutSubtitle}
          </p>
        </button>
      </section>

      {/* Native Banner Placement (Preserved cleanly) */}
      <AdsterraAdSlot variant="native_banner" placementId="home-native-banner" />

      {/* Extended Ad Network Responsive Banner (468x60 desktop / 320x50 mobile — disabled by default; unmounted during active chat) */}
      <ExtendedResponsiveBannerSlot placementKey="home_below_fold" />

      {/* Independent Admin-Controlled Smart Link #1 Placement (Preserved) */}
      <SmartLinkPromoCard pageKey="home_below_fold" />

      {/* Independent Admin-Controlled Smart Link #2 Placement (Disabled by default; unmounted during active chat) */}
      <ExtendedSmartLinkCard placementKey="home_below_fold" />
    </div>
  );

  return (
    <ChatAssistantView
      isHomeMode
      onNavigate={onNavigate}
      onChatActiveChange={onChatActiveChange}
      homeTopBanner={homeTopBanner}
      homeDashboardBelow={homeDashboardBelow}
    />
  );
}
