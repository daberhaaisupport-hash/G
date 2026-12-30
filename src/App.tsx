import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AdsterraProvider, useAdsterra } from './context/AdsterraContext';
import { SmartLinkProvider, useSmartLink } from './context/SmartLinkContext';
import {
  AdNetworkExtensionProvider,
  useAdNetworkExtension,
} from './context/AdNetworkExtensionContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { OPEN_AUTH_MODAL_EVENT, type AuthModalRequestDetail } from './utils/pendingAuthDraft';
import { SUBSCRIPTION_EXPIRED_MESSAGE_AR } from './utils/modelAccessPolicy';
import { BrandExperienceProvider } from './context/BrandExperienceContext';
import { CelebrationProvider } from './context/CelebrationContext';
import { I18nProvider, useI18n } from './context/I18nContext';
import { SupportRealtimeProvider } from './context/SupportRealtimeContext';
import { ThemeProvider } from './context/ThemeContext';
import { WinterHolidayProvider } from './context/WinterHolidayContext';
import { AppErrorBoundary, lazyWithRetry } from './components/AppErrorBoundary';
import { AppSidebar } from './components/AppSidebar';
import { DaberhaLoader } from './components/BrandLogo';
import { DailyStreakLaunchScreen } from './components/DailyStreakLaunchScreen';
import { Footer } from './components/Footer';
import {
  WinterHolidayAtmosphere,
  WinterHolidayCornerTrees,
} from './components/WinterHolidayAtmosphere';
import { GiveawayCelebrationExperience } from './components/GiveawayCelebrationExperience';
import { GlobalLanguageSelectorModal } from './components/GlobalLanguageSelector';
import { HomePage } from './components/HomePage';
import { LanguageTransparencyBanner } from './components/LanguageTransparencyBanner';
import type { AppRoute } from './components/Navbar';
import { OfflineIndicator } from './components/OfflineIndicator';
import { TopHeaderBar } from './components/TopHeaderBar';
import { TvRemoteNavigator } from './components/TvRemoteNavigator';
import { AndroidTvAuthCallbackView } from './components/AndroidTvAuthCallbackView';
import { ensurePwaAutoUpdateRegistered } from './hooks/usePWAInstall';
import { isValidGuideSlug, isValidToolSlug } from './utils/routeResolution';
import { resolveRouteSeoMeta } from './utils/seoMetaLogic';
import { initPromotionUtmTracking, markPromotionSignupConversion } from './utils/promotionUtmTracker';

// Lazy-load modals, shells, secondary views & tools with automatic retry for TV/mobile networks
const AuthModal = lazyWithRetry(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const ThemeSettingsModal = lazyWithRetry(() =>
  import('./components/ThemeSettingsCard').then((m) => ({ default: m.ThemeSettingsModal }))
);
const WorkspaceShell = lazyWithRetry(() =>
  import('./components/WorkspaceShell').then((m) => ({ default: m.WorkspaceShell }))
);
const DiscoverToolsView = lazyWithRetry(() =>
  import('./components/DiscoverToolsView').then((m) => ({ default: m.DiscoverToolsView }))
);
const AgentsHubView = lazyWithRetry(() =>
  import('./components/AgentsHubView').then((m) => ({ default: m.AgentsHubView }))
);
const ChatHistoryView = lazyWithRetry(() =>
  import('./components/ChatHistoryView').then((m) => ({ default: m.ChatHistoryView }))
);
const FavoritesView = lazyWithRetry(() =>
  import('./components/FavoritesView').then((m) => ({ default: m.FavoritesView }))
);
const SettingsPageView = lazyWithRetry(() =>
  import('./components/SettingsPageView').then((m) => ({ default: m.SettingsPageView }))
);
const AdminPanelView = lazyWithRetry(() =>
  import('./components/AdminPanelView').then((m) => ({ default: m.AdminPanelView }))
);
const DashboardView = lazyWithRetry(() =>
  import('./components/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const GuidesView = lazyWithRetry(() =>
  import('./components/GuidesView').then((m) => ({ default: m.GuidesView }))
);
const LegalPagesView = lazyWithRetry(() =>
  import('./components/LegalPagesView').then((m) => ({ default: m.LegalPagesView }))
);
const CertificationsPageView = lazyWithRetry(() =>
  import('./components/CertificationsPageView').then((m) => ({ default: m.CertificationsPageView }))
);
const HelpCenterView = lazyWithRetry(() =>
  import('./components/HelpCenterView').then((m) => ({ default: m.HelpCenterView }))
);
const PricingView = lazyWithRetry(() =>
  import('./components/PricingView').then((m) => ({ default: m.PricingView }))
);
const ServiceUnavailableView = lazyWithRetry(() =>
  import('./components/ServiceUnavailableView').then((m) => ({ default: m.ServiceUnavailableView }))
);
const SubscriptionView = lazyWithRetry(() =>
  import('./components/SubscriptionView').then((m) => ({ default: m.SubscriptionView }))
);
const WalletView = lazyWithRetry(() =>
  import('./components/WalletView').then((m) => ({ default: m.WalletView }))
);
const SupportCenterView = lazyWithRetry(() =>
  import('./components/SupportCenterView').then((m) => ({ default: m.SupportCenterView }))
);
const FreeAiGroqSection = lazyWithRetry(() =>
  import('./components/FreeAiGroqSection').then((m) => ({ default: m.FreeAiGroqSection }))
);
const ProjectMasterView = lazyWithRetry(() =>
  import('./components/project-master/ProjectMasterView').then((m) => ({ default: m.ProjectMasterView }))
);
const SmartWorkspaceView = lazyWithRetry(() =>
  import('./components/SmartWorkspaceView').then((m) => ({ default: m.SmartWorkspaceView }))
);
const OtpVerificationView = lazyWithRetry(() =>
  import('./components/OtpVerificationView').then((m) => ({ default: m.OtpVerificationView }))
);
const SuperPlatformView = lazyWithRetry(() =>
  import('./components/super-platform/SuperPlatformView').then((m) => ({
    default: m.SuperPlatformView,
  }))
);
const AndroidDownloadView = lazyWithRetry(() =>
  import('./components/AndroidDownloadView').then((m) => ({ default: m.AndroidDownloadView }))
);
const GiveawayPageView = lazyWithRetry(() =>
  import('./components/GiveawayPageView').then((m) => ({ default: m.GiveawayPageView }))
);
const GiveawayLiveView = lazyWithRetry(() =>
  import('./components/GiveawayLiveView').then((m) => ({ default: m.GiveawayLiveView }))
);
const AdminGiveawayDrawView = lazyWithRetry(() =>
  import('./components/AdminGiveawayDrawView').then((m) => ({ default: m.AdminGiveawayDrawView }))
);
const ApiCenterView = lazyWithRetry(() =>
  import('./components/ApiCenterView').then((m) => ({ default: m.ApiCenterView }))
);
const MobileAuthBridgeView = lazyWithRetry(() =>
  import('./components/MobileAuthBridgeView').then((m) => ({ default: m.MobileAuthBridgeView }))
);
const QrCameraScannerView = lazyWithRetry(() =>
  import('./components/QrCameraScannerView').then((m) => ({ default: m.QrCameraScannerView }))
);
const QrApproveLoginView = lazyWithRetry(() =>
  import('./components/QrApproveLoginView').then((m) => ({ default: m.QrApproveLoginView }))
);
const NotFoundView = lazyWithRetry(() =>
  import('./components/NotFoundView').then((m) => ({ default: m.NotFoundView }))
);

const AppBuilderView = lazyWithRetry(() =>
  import('./components/tools/AppBuilderView').then((m) => ({ default: m.AppBuilderView }))
);
const ChatAssistantView = lazyWithRetry(() =>
  import('./components/tools/ChatAssistantView').then((m) => ({ default: m.ChatAssistantView }))
);
const CodeAssistantView = lazyWithRetry(() =>
  import('./components/tools/CodeAssistantView').then((m) => ({ default: m.CodeAssistantView }))
);
const ContentCreatorView = lazyWithRetry(() =>
  import('./components/tools/ContentCreatorView').then((m) => ({ default: m.ContentCreatorView }))
);
const EducationAssistantView = lazyWithRetry(() =>
  import('./components/tools/EducationAssistantView').then((m) => ({ default: m.EducationAssistantView }))
);
const HardwareDiagnosticsView = lazyWithRetry(() =>
  import('./components/tools/HardwareDiagnosticsView').then((m) => ({ default: m.HardwareDiagnosticsView }))
);
const ImageStudioView = lazyWithRetry(() =>
  import('./components/tools/ImageStudioView').then((m) => ({ default: m.ImageStudioView }))
);
const PromptGeneratorView = lazyWithRetry(() =>
  import('./components/tools/PromptGeneratorView').then((m) => ({ default: m.PromptGeneratorView }))
);
const SmartToolsView = lazyWithRetry(() =>
  import('./components/tools/SmartToolsView').then((m) => ({ default: m.SmartToolsView }))
);
const VideoStudioView = lazyWithRetry(() =>
  import('./components/tools/VideoStudioView').then((m) => ({ default: m.VideoStudioView }))
);

const SIDEBAR_COLLAPSE_KEY = 'daberha_sidebar_collapsed_v1';

function parsePathToRoute(pathname: string, search = ''): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const ticketRaw = Number(params.get('ticket'));
  const ticketId = Number.isInteger(ticketRaw) && ticketRaw > 0 ? ticketRaw : null;

  if (clean.includes('//')) return { page: 'not-found', requestedPath: clean };
  if (clean === '/') return { page: 'home' };
  if (clean === '/discover') return { page: 'discover' };
  if (clean === '/agents') return { page: 'agents' };
  if (clean === '/history') return { page: 'history' };
  if (clean === '/favorites') return { page: 'favorites' };
  if (clean === '/settings') return { page: 'settings' };

  if (clean.startsWith('/tools/')) {
    const slug = clean.slice('/tools/'.length);
    if (isValidToolSlug(slug)) {
      return { page: 'tool', slug };
    }
    return { page: 'not-found', requestedPath: clean };
  }
  if (clean === '/guides') return { page: 'guides', slug: null };
  if (clean.startsWith('/guides/')) {
    const slug = clean.slice('/guides/'.length);
    if (isValidGuideSlug(slug)) {
      return { page: 'guides', slug };
    }
    return { page: 'not-found', requestedPath: clean };
  }
  if (clean === '/about') return { page: 'about' };
  if (clean === '/certifications') return { page: 'certifications' };
  if (clean === '/privacy') return { page: 'privacy' };
  if (clean === '/terms') return { page: 'terms' };
  if (clean === '/contact') return { page: 'contact' };
  if (clean === '/super') {
    const section = params.get('section') || undefined;
    return { page: 'super', section };
  }
  if (clean === '/workspace') return { page: 'workspace' };
  if (clean === '/project-master') return { page: 'project-master' };
  if (clean === '/free-ai') return { page: 'free-ai' };
  if (clean === '/dashboard') return { page: 'dashboard' };
  if (clean === '/support') return { page: 'support', ticketId };
  if (clean === '/pricing') return { page: 'pricing' };
  if (clean === '/giveaway') return { page: 'giveaway' };
  if (clean === '/giveaway/live') return { page: 'giveaway-live' };
  if (clean === '/admin/giveaway/draw') return { page: 'admin-giveaway-draw' };
  if (clean === '/subscription') return { page: 'subscription' };
  if (clean === '/wallet') return { page: 'wallet' };
  if (clean === '/help') return { page: 'help' };
  if (clean === '/admin') {
    const tab = params.get('tab') || undefined;
    return { page: 'admin', tab, ticketId };
  }
  if (clean === '/verify-otp') return { page: 'verify-otp' };
  if (clean === '/status') return { page: 'service-status' };
  if (clean === '/download') return { page: 'download' };
  if (clean === '/api-center') return { page: 'api-center' };
  if (clean === '/auth/mobile-google' || clean === '/auth/mobile-auth') return { page: 'mobile-google' };
  if (clean === '/auth/mobile-complete') return { page: 'mobile-complete' };
  if (clean === '/auth/tv-callback') return { page: 'tv-auth-callback' };
  if (clean === '/auth/qr-scan') return { page: 'qr-scan' };
  if (clean === '/auth/qr-approve') {
    return {
      page: 'qr-approve',
      challengeId: params.get('c') || null,
      manualCode: params.get('code') || null,
    };
  }
  return { page: 'not-found', requestedPath: clean };
}

function routeToPath(route: AppRoute): string {
  switch (route.page) {
    case 'discover':
      return '/discover';
    case 'agents':
      return '/agents';
    case 'history':
      return '/history';
    case 'favorites':
      return '/favorites';
    case 'settings':
      return '/settings';
    case 'super':
      return route.section ? `/super?section=${encodeURIComponent(route.section)}` : '/super';
    case 'workspace':
      return '/workspace';
    case 'project-master':
      return '/project-master';
    case 'free-ai':
      return '/free-ai';
    case 'tool':
      return `/tools/${route.slug}`;
    case 'guides':
      return route.slug ? `/guides/${route.slug}` : '/guides';
    case 'about':
      return '/about';
    case 'certifications':
      return '/certifications';
    case 'privacy':
      return '/privacy';
    case 'terms':
      return '/terms';
    case 'contact':
      return '/contact';
    case 'dashboard':
      return '/dashboard';
    case 'support':
      return route.ticketId ? `/support?ticket=${route.ticketId}` : '/support';
    case 'pricing':
      return '/pricing';
    case 'giveaway':
      return '/giveaway';
    case 'giveaway-live':
      return '/giveaway/live';
    case 'admin-giveaway-draw':
      return '/admin/giveaway/draw';
    case 'subscription':
      return '/subscription';
    case 'wallet':
      return '/wallet';
    case 'help':
      return '/help';
    case 'admin': {
      const qs = new URLSearchParams();
      if (route.tab) qs.set('tab', route.tab);
      if (route.ticketId) qs.set('ticket', String(route.ticketId));
      const str = qs.toString();
      return str ? `/admin?${str}` : '/admin';
    }
    case 'verify-otp':
      return '/verify-otp';
    case 'service-status':
      return '/status';
    case 'download':
      return '/download';
    case 'api-center':
      return '/api-center';
    case 'mobile-google':
      return '/auth/mobile-google';
    case 'mobile-complete':
      return '/auth/mobile-complete';
    case 'tv-auth-callback':
      return '/auth/tv-callback';
    case 'qr-scan':
      return '/auth/qr-scan';
    case 'qr-approve':
      if (route.challengeId) {
        return `/auth/qr-approve?c=${encodeURIComponent(route.challengeId)}`;
      }
      if (route.manualCode) {
        return `/auth/qr-approve?code=${encodeURIComponent(route.manualCode)}`;
      }
      return '/auth/qr-approve';
    case 'not-found':
      return route.requestedPath || '/404';
    default:
      return '/';
  }
}

function renderToolView(slug: string, onNavigate: (next: AppRoute) => void) {
  switch (slug) {
    case 'images':
      return <ImageStudioView />;
    case 'video':
      return <VideoStudioView />;
    case 'prompts':
      return <PromptGeneratorView />;
    case 'hardware':
      return <HardwareDiagnosticsView />;
    case 'code':
      return <CodeAssistantView />;
    case 'education':
      return <EducationAssistantView />;
    case 'content':
      return <ContentCreatorView />;
    case 'builder':
      return <AppBuilderView />;
    case 'translator':
      return <SmartToolsView mode="translator" />;
    case 'writing':
      return <SmartToolsView mode="writing" />;
    case 'ideas':
      return <SmartToolsView mode="ideas" />;
    case 'chat':
    default:
      return <ChatAssistantView onNavigate={onNavigate} />;
  }
}

function RouteFallback() {
  const { t } = useI18n();
  return <DaberhaLoader label={t('brand.loadingWorkspace')} />;
}

function DabberhaPlatformApp() {
  const { user, isSubscriptionExpired, expiredNoticeAr } = useAuth();
  const { dir } = useI18n();
  const { setRuntimeRouteContext } = useAdsterra();
  const { setRouteContext: setSmartLinkRouteContext } = useSmartLink();
  const { setRouteContext: setExtendedAdRouteContext } = useAdNetworkExtension();
  const [route, setRoute] = useState<AppRoute>(() =>
    parsePathToRoute(window.location.pathname, window.location.search)
  );
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');
  const [authModalNotice, setAuthModalNotice] = useState<string | null>(null);
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [homeChatActive, setHomeChatActive] = useState(false);
  // Strictly React in-memory state: NEVER persisted to localStorage/sessionStorage so the
  // mandatory Daily Streak screen appears on EVERY fresh website/app opening.
  const [dailyStreakDismissed, setDailyStreakDismissed] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const hasNavigatedRef = useRef(false);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const navigate = useCallback((next: AppRoute) => {
    hasNavigatedRef.current = true;
    setMobileDrawerOpen(false);
    setRoute(next);
    const nextPath = routeToPath(next);
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (currentFull !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    ensurePwaAutoUpdateRegistered();
    initPromotionUtmTracking();
  }, []);

  useEffect(() => {
    if (user?.id) {
      markPromotionSignupConversion();
    }
  }, [user?.id]);

  useEffect(() => {
    const onPopState = () => {
      hasNavigatedRef.current = true;
      setMobileDrawerOpen(false);
      setRoute(parsePathToRoute(window.location.pathname, window.location.search));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const meta = resolveRouteSeoMeta(routeToPath(route));
    document.title = meta.title;

    const setMetaTag = (selector: string, attr: 'name' | 'property', key: string, content: string) => {
      let el = document.head.querySelector<HTMLMetaElement>(selector);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    setMetaTag('meta[name="description"]', 'name', 'description', meta.description);
    setMetaTag('meta[name="robots"]', 'name', 'robots', meta.robots);
    setMetaTag('meta[property="og:title"]', 'property', 'og:title', meta.title);
    setMetaTag('meta[property="og:description"]', 'property', 'og:description', meta.description);
    setMetaTag('meta[property="og:type"]', 'property', 'og:type', meta.ogType);

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (meta.canonicalPath) {
      if (!canonical) {
        canonical = document.createElement('link');
        canonical.setAttribute('rel', 'canonical');
        document.head.appendChild(canonical);
      }
      canonical.setAttribute('href', `${window.location.origin}${meta.canonicalPath}`);
    } else if (canonical) {
      canonical.remove();
    }
  }, [route]);

  const openAuth = useCallback((mode: 'login' | 'register', notice?: string | null) => {
    setAuthModalMode(mode);
    setAuthModalNotice(notice ?? null);
    setAuthModalOpen(true);
  }, []);

  useEffect(() => {
    const onRequestAuth = (event: Event) => {
      const custom = event as CustomEvent<AuthModalRequestDetail>;
      const mode = custom.detail?.mode === 'register' ? 'register' : 'login';
      const notice = custom.detail?.noticeAr ?? null;
      setAuthModalMode(mode);
      setAuthModalNotice(notice);
      setAuthModalOpen(true);
    };
    window.addEventListener(OPEN_AUTH_MODAL_EVENT, onRequestAuth as EventListener);
    return () => window.removeEventListener(OPEN_AUTH_MODAL_EVENT, onRequestAuth as EventListener);
  }, []);

  const routeKey = routeToPath(route);
  const isFullscreenBroadcast =
    route.page === 'giveaway-live' || route.page === 'admin-giveaway-draw';

  const showMandatoryDailyStreak =
    !dailyStreakDismissed && !isFullscreenBroadcast && route.page !== 'mobile-google';

  useEffect(() => {
    const overlayOpen = authModalOpen || showMandatoryDailyStreak;
    setRuntimeRouteContext(routeKey, overlayOpen);
    setSmartLinkRouteContext(routeKey, overlayOpen, route.page === 'home' && homeChatActive);
    setExtendedAdRouteContext(routeKey, overlayOpen, route.page === 'home' && homeChatActive);
    if (route.page !== 'home') {
      setHomeChatActive(false);
    }
  }, [
    routeKey,
    authModalOpen,
    showMandatoryDailyStreak,
    homeChatActive,
    route.page,
    setRuntimeRouteContext,
    setSmartLinkRouteContext,
    setExtendedAdRouteContext,
  ]);

  return (
    <div className="min-h-screen flex neon-ambient-bg text-slate-100" dir={dir}>
      <TvRemoteNavigator />
      {!isFullscreenBroadcast && <WinterHolidayAtmosphere />}

      {/* Persistent Collapsible Sidebar (Desktop) + Slide-Over Drawer (Mobile) */}
      {!isFullscreenBroadcast && (
        <AppSidebar
          route={route}
          collapsed={sidebarCollapsed}
          mobileOpen={mobileDrawerOpen}
          onCloseMobile={() => setMobileDrawerOpen(false)}
          onNavigate={navigate}
        />
      )}

      {/* Main Content Shell Column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {!isFullscreenBroadcast && (
          <TopHeaderBar
            sidebarCollapsed={sidebarCollapsed}
            onToggleSidebarCollapse={toggleSidebarCollapsed}
            onOpenMobileDrawer={() => setMobileDrawerOpen(true)}
            onNavigate={navigate}
            onOpenAuth={openAuth}
            onOpenThemeSettings={() => setThemeModalOpen(true)}
          />
        )}

        {!isFullscreenBroadcast && <LanguageTransparencyBanner />}

        {!isFullscreenBroadcast && user && isSubscriptionExpired && (
          <div
            role="status"
            data-testid="subscription-expired-banner"
            className="mx-3 sm:mx-6 mt-3 px-4 py-3 rounded-xl bg-amber-500/12 border border-amber-400/35 text-amber-100 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-3"
          >
            <span className="font-medium leading-6">
              {expiredNoticeAr || SUBSCRIPTION_EXPIRED_MESSAGE_AR}
            </span>
            <button
              type="button"
              onClick={() => navigate({ page: 'pricing' })}
              className="px-3.5 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-bold text-xs hover:bg-amber-300 transition-colors shrink-0 cursor-pointer"
            >
              تجديد الاشتراك
            </button>
          </div>
        )}

        {!isFullscreenBroadcast && (
          <AppErrorBoundary scope="section" resetKey={routeKey}>
            <GiveawayCelebrationExperience currentPage={route.page} onNavigate={navigate} />
          </AppErrorBoundary>
        )}

        <div
          key={hasNavigatedRef.current ? routeKey : 'initial-stage'}
          className={
            hasNavigatedRef.current
              ? 'relative z-10 flex-1 page-stage-enter min-w-0'
              : 'relative z-10 flex-1 min-w-0'
          }
        >
          <AppErrorBoundary
            scope="route"
            resetKey={routeKey}
            onNavigateHome={() => navigate({ page: 'home' })}
            onNavigateDownload={() => navigate({ page: 'download' })}
          >
            <Suspense fallback={<RouteFallback />}>
              {route.page === 'home' && (
                <HomePage
                  onNavigate={navigate}
                  onOpenAuth={openAuth}
                  onChatActiveChange={setHomeChatActive}
                />
              )}
              {route.page === 'discover' && <DiscoverToolsView onNavigate={navigate} />}
              {route.page === 'agents' && <AgentsHubView onNavigate={navigate} />}
              {route.page === 'history' && (
                <ChatHistoryView onNavigate={navigate} onOpenAuth={openAuth} />
              )}
              {route.page === 'favorites' && <FavoritesView onNavigate={navigate} />}
              {route.page === 'settings' && (
                <SettingsPageView
                  onNavigate={navigate}
                  onOpenAuth={openAuth}
                  onOpenThemeSettings={() => setThemeModalOpen(true)}
                />
              )}
              {route.page === 'guides' && <GuidesView slug={route.slug} onNavigate={navigate} />}
              {(route.page === 'about' ||
                route.page === 'privacy' ||
                route.page === 'terms' ||
                route.page === 'contact') && <LegalPagesView page={route.page} onNavigate={navigate} />}
              {route.page === 'certifications' && <CertificationsPageView onNavigate={navigate} />}
              {route.page === 'super' && (
                <SuperPlatformView
                  initialSection={route.section}
                  onNavigate={navigate}
                  onOpenAuth={openAuth}
                />
              )}
              {route.page === 'workspace' && <SmartWorkspaceView onOpenAuth={openAuth} />}
              {route.page === 'project-master' && (
                <ProjectMasterView
                  onNavigate={(p) => navigate(parsePathToRoute(p))}
                  onOpenAuthModal={() => openAuth('login')}
                />
              )}
              {route.page === 'free-ai' && <FreeAiGroqSection standalone />}
              {route.page === 'tool' && route.slug === 'chat' && (
                <ChatAssistantView onNavigate={navigate} />
              )}
              {route.page === 'tool' && route.slug !== 'chat' && (
                <WorkspaceShell activeSlug={route.slug} onNavigate={navigate}>
                  {renderToolView(route.slug, navigate)}
                </WorkspaceShell>
              )}
              {route.page === 'dashboard' && <DashboardView onNavigate={navigate} onOpenAuth={openAuth} />}
              {route.page === 'support' && (
                <SupportCenterView
                  initialTicketId={route.ticketId}
                  onNavigate={navigate}
                  onOpenAuth={openAuth}
                />
              )}
              {route.page === 'pricing' && <PricingView onNavigate={navigate} onOpenAuth={openAuth} />}
              {route.page === 'giveaway' && <GiveawayPageView onNavigate={navigate} onOpenAuth={openAuth} />}
              {route.page === 'giveaway-live' && <GiveawayLiveView onNavigate={navigate} />}
              {route.page === 'admin-giveaway-draw' && <AdminGiveawayDrawView onNavigate={navigate} />}
              {route.page === 'subscription' && <SubscriptionView onNavigate={navigate} onOpenAuth={openAuth} />}
              {route.page === 'wallet' && <WalletView onNavigate={navigate} onOpenAuth={openAuth} />}
              {route.page === 'help' && <HelpCenterView onNavigate={navigate} />}
              {route.page === 'admin' && (
                <AdminPanelView
                  initialTab={route.tab}
                  initialTicketId={route.ticketId}
                  onNavigate={navigate}
                />
              )}
              {route.page === 'verify-otp' && (
                <OtpVerificationView
                  onNavigate={navigate}
                  onOpenLogin={() => openAuth('login')}
                />
              )}
              {route.page === 'service-status' && <ServiceUnavailableView onNavigate={navigate} />}
              {route.page === 'download' && <AndroidDownloadView onNavigate={navigate} />}
              {route.page === 'api-center' && <ApiCenterView onNavigate={navigate} onOpenAuth={openAuth} />}
              {route.page === 'mobile-google' && (
                <MobileAuthBridgeView mode="google" onNavigate={navigate} />
              )}
              {route.page === 'mobile-complete' && (
                <MobileAuthBridgeView mode="complete" onNavigate={navigate} />
              )}
              {route.page === 'tv-auth-callback' && (
                <AndroidTvAuthCallbackView onNavigate={navigate} />
              )}
              {route.page === 'qr-scan' && (
                <QrCameraScannerView onNavigate={navigate} onOpenAuth={openAuth} />
              )}
              {route.page === 'qr-approve' && (
                <QrApproveLoginView
                  initialChallengeId={route.challengeId}
                  initialManualCode={route.manualCode}
                  onNavigate={navigate}
                  onOpenAuth={openAuth}
                />
              )}
              {route.page === 'not-found' && (
                <NotFoundView requestedPath={route.requestedPath} onNavigate={navigate} />
              )}
            </Suspense>
          </AppErrorBoundary>
        </div>

        {!isFullscreenBroadcast &&
          route.page !== 'tool' &&
          route.page !== 'project-master' && <Footer onNavigate={navigate} />}

        {!isFullscreenBroadcast && <WinterHolidayCornerTrees />}
      </div>

      {showMandatoryDailyStreak && (
        <AppErrorBoundary scope="section" resetKey="daily-streak-launch">
          <DailyStreakLaunchScreen
            open={showMandatoryDailyStreak}
            onContinue={() => setDailyStreakDismissed(true)}
            onOpenAuth={openAuth}
            onNavigate={navigate}
          />
        </AppErrorBoundary>
      )}

      {authModalOpen && (
        <AppErrorBoundary scope="section" resetKey={`auth-${authModalMode}`}>
          <Suspense fallback={null}>
            <AuthModal
              open={authModalOpen}
              initialMode={authModalMode}
              reasonNotice={authModalNotice}
              onClose={() => {
                setAuthModalOpen(false);
                setAuthModalNotice(null);
              }}
              onRequireOtp={() => navigate({ page: 'verify-otp' })}
            />
          </Suspense>
        </AppErrorBoundary>
      )}

      {themeModalOpen && (
        <AppErrorBoundary scope="section" resetKey="theme-modal">
          <Suspense fallback={null}>
            <ThemeSettingsModal open={themeModalOpen} onClose={() => setThemeModalOpen(false)} />
          </Suspense>
        </AppErrorBoundary>
      )}
      <GlobalLanguageSelectorModal />
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AdsterraProvider>
        <SmartLinkProvider>
          <AdNetworkExtensionProvider>
            <I18nProvider>
              <ThemeProvider>
                <WinterHolidayProvider>
                  <BrandExperienceProvider>
                    <SupportRealtimeProvider>
                      <CelebrationProvider>
                        <DabberhaPlatformApp />
                      </CelebrationProvider>
                    </SupportRealtimeProvider>
                  </BrandExperienceProvider>
                </WinterHolidayProvider>
              </ThemeProvider>
            </I18nProvider>
          </AdNetworkExtensionProvider>
        </SmartLinkProvider>
      </AdsterraProvider>
    </AuthProvider>
  );
}
