import { useEffect, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import {
  Activity,
  ArrowLeft,
  Award,
  BookOpen,
  Bot,
  ChevronDown,
  Code2,
  Compass,
  Crown,
  FolderKanban,
  Gift,
  HelpCircle,
  History,
  Home,
  Info,
  MessageSquarePlus,
  Moon,
  Settings,
  Shield,
  Smartphone,
  Star,
  Sun,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { useTheme } from '../context/ThemeContext';
import { getRedesignCopy } from '../i18n/redesignCopy';
import { clearActiveChatSession, queueChatHandoff } from '../utils/chatHandoff';
import { isSpaPrimaryClick } from '../utils/seoMetaLogic';
import { BrandLogo } from './BrandLogo';
import type { AppRoute } from './Navbar';

interface AppSidebarProps {
  route: AppRoute;
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onNavigate: (next: AppRoute) => void;
}

interface SidebarLinkItem {
  id: string;
  label: string;
  href: string;
  target: AppRoute;
  active: boolean;
  icon: ReactNode;
  accentClass?: string;
  onBeforeNavigate?: () => void;
}

export function AppSidebar({
  route,
  collapsed,
  mobileOpen,
  onCloseMobile,
  onNavigate,
}: AppSidebarProps) {
  const { user } = useAuth();
  const { locale } = useI18n();
  const { activeTheme, selectTheme } = useTheme();
  const copy = getRedesignCopy(locale);
  const [moreExpanded, setMoreExpanded] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const primaryItems: SidebarLinkItem[] = [
    {
      id: 'home',
      label: copy.sidebar.home,
      href: '/',
      target: { page: 'home' },
      active: route.page === 'home',
      icon: <Home className="w-[18px] h-[18px] shrink-0" />,
      onBeforeNavigate: () => {
        clearActiveChatSession();
        queueChatHandoff({ returnHome: true });
      },
    },
    {
      id: 'new-chat',
      label: copy.sidebar.newChat,
      href: '/tools/chat',
      target: { page: 'tool', slug: 'chat' },
      active: route.page === 'tool' && route.slug === 'chat',
      icon: <MessageSquarePlus className="w-[18px] h-[18px] shrink-0" />,
      onBeforeNavigate: () => {
        clearActiveChatSession();
        queueChatHandoff({ newChat: true });
      },
    },
    {
      id: 'discover',
      label: copy.sidebar.discover,
      href: '/discover',
      target: { page: 'discover' },
      active: route.page === 'discover' || (route.page === 'tool' && route.slug !== 'chat'),
      icon: <Compass className="w-[18px] h-[18px] shrink-0" />,
    },
    {
      id: 'agents',
      label: copy.sidebar.agents,
      href: '/agents',
      target: { page: 'agents' },
      active: route.page === 'agents' || route.page === 'super' || route.page === 'project-master',
      icon: <Bot className="w-[18px] h-[18px] shrink-0" />,
    },
    {
      id: 'projects',
      label: copy.sidebar.projects,
      href: '/workspace',
      target: { page: 'workspace' },
      active: route.page === 'workspace',
      icon: <FolderKanban className="w-[18px] h-[18px] shrink-0" />,
    },
    {
      id: 'history',
      label: copy.sidebar.history,
      href: '/history',
      target: { page: 'history' },
      active: route.page === 'history',
      icon: <History className="w-[18px] h-[18px] shrink-0" />,
    },
    {
      id: 'favorites',
      label: copy.sidebar.favorites,
      href: '/favorites',
      target: { page: 'favorites' },
      active: route.page === 'favorites',
      icon: <Star className="w-[18px] h-[18px] shrink-0" />,
    },
  ];

  const accountItems: SidebarLinkItem[] = [
    {
      id: 'wallet',
      label: locale === 'ar' ? 'محفظتي' : 'My Wallet',
      href: '/wallet',
      target: { page: 'wallet' },
      active: route.page === 'wallet',
      icon: <Wallet className="w-[18px] h-[18px] shrink-0 text-sky-400" />,
    },
    {
      id: 'subscriptions',
      label: copy.sidebar.subscriptions,
      href: '/pricing',
      target: { page: 'pricing' },
      active: route.page === 'pricing' || route.page === 'subscription',
      icon: <Crown className="w-[18px] h-[18px] shrink-0 text-amber-400" />,
    },
    {
      id: 'settings',
      label: copy.sidebar.settings,
      href: '/settings',
      target: { page: 'settings' },
      active: route.page === 'settings',
      icon: <Settings className="w-[18px] h-[18px] shrink-0" />,
    },
    {
      id: 'support',
      label: copy.sidebar.support,
      href: '/support',
      target: { page: 'support' },
      active: route.page === 'support' || route.page === 'help' || route.page === 'contact',
      icon: <HelpCircle className="w-[18px] h-[18px] shrink-0" />,
    },
    {
      id: 'about',
      label: copy.sidebar.about,
      href: '/about',
      target: { page: 'about' },
      active: route.page === 'about',
      icon: <Info className="w-[18px] h-[18px] shrink-0" />,
    },
  ];

  const platformItems: SidebarLinkItem[] = [
    {
      id: 'api-center',
      label: copy.sidebar.apiCenter,
      href: '/api-center',
      target: { page: 'api-center' },
      active: route.page === 'api-center',
      icon: <Code2 className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'certifications',
      label: copy.sidebar.certifications,
      href: '/certifications',
      target: { page: 'certifications' },
      active: route.page === 'certifications',
      icon: <Award className="w-4 h-4 shrink-0 text-emerald-400" />,
    },
    {
      id: 'download',
      label: copy.sidebar.downloadApp,
      href: '/download',
      target: { page: 'download' },
      active: route.page === 'download',
      icon: <Smartphone className="w-4 h-4 shrink-0 text-sky-400" />,
    },
    {
      id: 'guides',
      label: copy.sidebar.guides,
      href: '/guides',
      target: { page: 'guides' },
      active: route.page === 'guides',
      icon: <BookOpen className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'giveaway',
      label: copy.sidebar.giveaway,
      href: '/giveaway',
      target: { page: 'giveaway' },
      active: route.page === 'giveaway',
      icon: <Gift className="w-4 h-4 shrink-0 text-amber-300" />,
    },
    ...(user?.role === 'admin'
      ? [
          {
            id: 'admin',
            label: copy.sidebar.adminPanel,
            href: '/admin',
            target: { page: 'admin' } as AppRoute,
            active: route.page === 'admin' && route.tab !== 'monitoring',
            icon: <Shield className="w-4 h-4 shrink-0 text-violet-400" />,
          },
          {
            id: 'monitoring',
            label: copy.sidebar.monitoringCenter,
            href: '/admin?tab=monitoring',
            target: { page: 'admin', tab: 'monitoring' } as AppRoute,
            active: route.page === 'admin' && route.tab === 'monitoring',
            icon: <Activity className="w-4 h-4 shrink-0 text-cyan-400" />,
          },
        ]
      : []),
  ];

  const handleLinkClick = (e: ReactMouseEvent<HTMLAnchorElement>, item: SidebarLinkItem) => {
    if (isSpaPrimaryClick(e)) {
      e.preventDefault();
      item.onBeforeNavigate?.();
      onCloseMobile();
      onNavigate(item.target);
    }
  };

  const userPlanSlug = String(user?.planTier || 'free').toLowerCase();
  const isPaidPlan = userPlanSlug === 'pro' || userPlanSlug === 'ultra' || userPlanSlug === 'premium';

  const renderItem = (item: SidebarLinkItem, isCompactRail: boolean) => (
    <a
      key={item.id}
      href={item.href}
      onClick={(e) => handleLinkClick(e, item)}
      title={isCompactRail ? item.label : undefined}
      aria-current={item.active ? 'page' : undefined}
      className={`group flex items-center gap-3 rounded-xl transition-all duration-150 min-h-[42px] ${
        isCompactRail ? 'justify-center px-2 py-2.5' : 'px-3.5 py-2.5'
      } ${
        item.active
          ? 'daberha-sidebar-item-active text-white font-semibold'
          : 'border border-transparent text-slate-300 hover:text-white hover:bg-sky-400/[0.08] hover:border-sky-400/20'
      }`}
    >
      <span
        className={`transition-colors ${
          item.active ? 'text-sky-300' : 'text-slate-400 group-hover:text-sky-300'
        }`}
      >
        {item.icon}
      </span>
      {!isCompactRail && <span className="text-[13.5px] leading-snug truncate">{item.label}</span>}
    </a>
  );

  const sidebarContent = (isCompactRail: boolean, isMobileDrawer: boolean) => (
    <div className="flex flex-col h-full">
      {/* Top Brand Header */}
      <div
        className={`flex items-center border-b border-sky-400/12 shrink-0 h-14 ${
          isCompactRail ? 'justify-center px-2' : 'justify-between px-4'
        }`}
      >
        <a
          href="/"
          onClick={(e) => {
            if (isSpaPrimaryClick(e)) {
              e.preventDefault();
              clearActiveChatSession();
              queueChatHandoff({ returnHome: true });
              onCloseMobile();
              onNavigate({ page: 'home' });
            }
          }}
          aria-label="DABERHA AI"
          className="rounded-xl focus-visible:outline-2 focus-visible:outline-sky-400 transition-transform hover:scale-[1.01]"
        >
          <BrandLogo size={28} showWordmark={!isCompactRail} />
        </a>
        {isMobileDrawer && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label={copy.sidebar.closeDrawer}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-300 hover:text-white bg-white/[0.04] border border-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Navigation Lists */}
      <nav
        aria-label={copy.sidebar.mainGroup}
        className="flex-1 overflow-y-auto px-2.5 py-3.5 space-y-4"
      >
        <div className="space-y-1">
          {primaryItems.map((item) => renderItem(item, isCompactRail))}
        </div>

        <div className="border-t border-sky-400/12 pt-3 space-y-1">
          {accountItems.map((item) => renderItem(item, isCompactRail))}
        </div>

        <div className="border-t border-sky-400/12 pt-2.5">
          {!isCompactRail ? (
            <>
              <button
                type="button"
                onClick={() => setMoreExpanded((prev) => !prev)}
                aria-expanded={moreExpanded}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-[11.5px] font-semibold text-slate-400 hover:text-sky-200 hover:bg-white/[0.04] transition-colors cursor-pointer"
              >
                <span>{copy.sidebar.moreGroup}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    moreExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {(moreExpanded ||
                platformItems.some((item) => item.active) ||
                user?.role === 'admin') && (
                <div className="mt-1 space-y-1">
                  {platformItems.map((item) => renderItem(item, false))}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-1">
              {platformItems.slice(0, 3).map((item) => renderItem(item, true))}
              {user?.role === 'admin' &&
                platformItems
                  .filter((i) => i.id === 'admin' || i.id === 'monitoring')
                  .map((item) => renderItem(item, true))}
            </div>
          )}
        </div>
      </nav>

      {/* Bottom Controls & Ultra Upgrade / Plan Card */}
      <div className="p-3 border-t border-sky-400/12 shrink-0 space-y-2.5">
        {isMobileDrawer && (
          <div
            role="group"
            aria-label={copy.topbar.themeStudio}
            className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#09152E]/90 border border-sky-400/20"
          >
            <button
              type="button"
              onClick={() => selectTheme('light')}
              aria-pressed={activeTheme === 'light'}
              className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTheme === 'light'
                  ? 'bg-sky-500/25 text-sky-200 border border-sky-400/45'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              <Sun className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="truncate">{copy.topbar.switchToLight}</span>
            </button>
            <button
              type="button"
              onClick={() => selectTheme('default')}
              aria-pressed={activeTheme !== 'light'}
              className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                activeTheme !== 'light'
                  ? 'bg-sky-500/25 text-sky-200 border border-sky-400/45'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              <Moon className="w-3.5 h-3.5 text-sky-300 shrink-0" />
              <span className="truncate">{copy.topbar.switchToDark}</span>
            </button>
          </div>
        )}
        {isCompactRail ? (
          <a
            href={isPaidPlan ? '/subscription' : '/pricing'}
            onClick={(e) => {
              if (isSpaPrimaryClick(e)) {
                e.preventDefault();
                onNavigate({ page: isPaidPlan ? 'subscription' : 'pricing' });
              }
            }}
            title={isPaidPlan ? copy.sidebar.managePlanCta : copy.sidebar.upgradeTitle}
            aria-label={isPaidPlan ? copy.sidebar.managePlanCta : copy.sidebar.upgradeTitle}
            className="w-full h-11 rounded-xl daberha-upgrade-card flex items-center justify-center text-amber-300 hover:brightness-110 transition-all"
          >
            <Crown className="w-5 h-5" />
          </a>
        ) : (
          <div className="daberha-upgrade-card rounded-2xl p-3.5 text-center space-y-2.5">
            <div className="w-9 h-9 mx-auto rounded-xl bg-amber-400/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shadow-[0_0_20px_-6px_rgba(251,191,36,0.55)]">
              <Crown className="w-5 h-5" />
            </div>
            <div className="space-y-0.5">
              <div className="text-[11px] font-extrabold tracking-wider text-amber-300 uppercase">
                DABERHA AI
              </div>
              <div className="text-xs font-bold text-white leading-snug">
                {isPaidPlan
                  ? `${copy.sidebar.currentPlanLabel}: ${userPlanSlug.toUpperCase()}`
                  : copy.sidebar.upgradeTitle}
              </div>
              <p className="text-[11px] text-slate-300/85 leading-relaxed">
                {copy.sidebar.upgradeSubtitle}
              </p>
            </div>
            <a
              href={isPaidPlan ? '/subscription' : '/pricing'}
              onClick={(e) => {
                if (isSpaPrimaryClick(e)) {
                  e.preventDefault();
                  onCloseMobile();
                  onNavigate({ page: isPaidPlan ? 'subscription' : 'pricing' });
                }
              }}
              className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-bold text-xs inline-flex items-center justify-center gap-1.5 shadow-[0_8px_20px_-8px_rgba(245,158,11,0.75)] hover:brightness-105 transition-all"
            >
              <span>{isPaidPlan ? copy.sidebar.managePlanCta : copy.sidebar.upgradeCta}</span>
              <ArrowLeft className="w-3.5 h-3.5 dir-flip" />
            </a>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed/Sticky Collapsible Sidebar */}
      <aside
        aria-label="Sidebar Navigation"
        className={`hidden lg:flex flex-col shrink-0 sticky top-0 h-screen daberha-sidebar-surface border-e transition-[width] duration-200 ease-out z-30 ${
          collapsed ? 'w-[76px]' : 'w-[258px]'
        }`}
      >
        {sidebarContent(collapsed, false)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true">
          <div
            aria-hidden="true"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-[#020617]/75 backdrop-blur-sm"
          />
          <aside className="relative z-10 w-[285px] max-w-[85vw] h-full daberha-sidebar-surface border-e shadow-2xl daberha-drawer-enter">
            {sidebarContent(false, true)}
          </aside>
        </div>
      )}
    </>
  );
}
