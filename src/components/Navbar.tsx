import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import {
  Bell,
  CheckCheck,
  Headphones,
  LogOut,
  Menu,
  Palette,
  Shield,
  Smartphone,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBrandExperience } from '../context/BrandExperienceContext';
import { useI18n } from '../context/I18nContext';
import { useSupportRealtime, type SupportNotificationItem } from '../context/SupportRealtimeContext';
import { useTheme } from '../context/ThemeContext';
import { isSpaPrimaryClick } from '../utils/seoMetaLogic';
import { BrandLogo } from './BrandLogo';
import { GlobalLanguageSelector } from './GlobalLanguageSelector';
import { PWAInstallButton } from './PWAInstallButton';

export type AppRoute =
  | { page: 'home' }
  | { page: 'discover' }
  | { page: 'agents' }
  | { page: 'history' }
  | { page: 'favorites' }
  | { page: 'settings' }
  | { page: 'super'; section?: string }
  | { page: 'workspace' }
  | { page: 'project-master' }
  | { page: 'free-ai' }
  | { page: 'tool'; slug: string }
  | { page: 'guides'; slug?: string | null }
  | { page: 'about' }
  | { page: 'certifications' }
  | { page: 'privacy' }
  | { page: 'terms' }
  | { page: 'contact' }
  | { page: 'dashboard' }
  | { page: 'support'; ticketId?: number | null }
  | { page: 'pricing' }
  | { page: 'giveaway' }
  | { page: 'giveaway-live' }
  | { page: 'admin-giveaway-draw' }
  | { page: 'subscription' }
  | { page: 'wallet' }
  | { page: 'help' }
  | { page: 'admin'; tab?: string; ticketId?: number | null }
  | { page: 'verify-otp' }
  | { page: 'service-status' }
  | { page: 'download' }
  | { page: 'api-center' }
  | { page: 'mobile-google' }
  | { page: 'mobile-complete' }
  | { page: 'tv-auth-callback' }
  | { page: 'qr-scan' }
  | { page: 'qr-approve'; challengeId?: string | null; manualCode?: string | null }
  | { page: 'not-found'; requestedPath?: string };

interface NavbarProps {
  route: AppRoute;
  onNavigate: (next: AppRoute) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onOpenThemeSettings: () => void;
}

export function Navbar({ route, onNavigate, onOpenAuth, onOpenThemeSettings }: NavbarProps) {
  const { user, logout } = useAuth();
  const { t, formatDate } = useI18n();
  const { activeTheme, campaign } = useTheme();
  const { soundEnabled, toggleSound } = useBrandExperience();
  const {
    notifications,
    unreadCount,
    markNotificationRead,
    markAllNotificationsRead,
  } = useSupportRealtime();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifMenuRef = useRef<HTMLDivElement | null>(null);

  const formatNotifTime = (iso: string) =>
    formatDate(iso, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  useEffect(() => {
    if (!notifOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (notifMenuRef.current && !notifMenuRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [notifOpen]);

  const navItems: Array<{ id: string; label: string; href: string; target: AppRoute; active: boolean }> = [
    { id: 'home', label: t('nav.home'), href: '/', target: { page: 'home' }, active: route.page === 'home' },
    {
      id: 'super',
      label: t('nav.superAi'),
      href: '/super',
      target: { page: 'super' },
      active: route.page === 'super',
    },
    {
      id: 'workspace',
      label: t('nav.workspace'),
      href: '/workspace',
      target: { page: 'workspace' },
      active: route.page === 'workspace',
    },
    {
      id: 'project-master',
      label: t('nav.projectMaster'),
      href: '/project-master',
      target: { page: 'project-master' },
      active: route.page === 'project-master',
    },
    { id: 'free-ai', label: t('nav.freeAi'), href: '/free-ai', target: { page: 'free-ai' }, active: route.page === 'free-ai' },
    {
      id: 'api-center',
      label: t('nav.apiCenter'),
      href: '/api-center',
      target: { page: 'api-center' },
      active: route.page === 'api-center',
    },
    {
      id: 'tools',
      label: t('nav.smartTools'),
      href: '/tools/chat',
      target: { page: 'tool', slug: 'chat' },
      active: route.page === 'tool',
    },
    {
      id: 'guides',
      label: t('nav.guides'),
      href: '/guides',
      target: { page: 'guides' },
      active: route.page === 'guides',
    },
    { id: 'pricing', label: t('nav.pricing'), href: '/pricing', target: { page: 'pricing' }, active: route.page === 'pricing' },
    {
      id: 'giveaway',
      label: t('nav.giveaway'),
      href: '/giveaway',
      target: { page: 'giveaway' },
      active: route.page === 'giveaway' || route.page === 'giveaway-live',
    },
    {
      id: 'download',
      label: t('nav.apk'),
      href: '/download',
      target: { page: 'download' },
      active: route.page === 'download',
    },
    ...(user
      ? [
          {
            id: 'dashboard',
            label: t('nav.dashboard'),
            href: '/dashboard',
            target: { page: 'dashboard' } as AppRoute,
            active: route.page === 'dashboard',
          },
          {
            id: 'support',
            label: t('nav.support'),
            href: '/support',
            target: { page: 'support' } as AppRoute,
            active: route.page === 'support',
          },
        ]
      : [
          {
            id: 'support',
            label: t('nav.support'),
            href: '/support',
            target: { page: 'support' } as AppRoute,
            active: route.page === 'support',
          },
        ]),
    ...(user?.role === 'admin'
      ? [
          {
            id: 'admin',
            label: t('nav.admin'),
            href: '/admin',
            target: { page: 'admin' } as AppRoute,
            active: route.page === 'admin',
          },
        ]
      : []),
  ];

  const handleNav = (target: AppRoute) => {
    setMobileOpen(false);
    setNotifOpen(false);
    onNavigate(target);
  };

  const handleAnchorNav = (e: ReactMouseEvent<HTMLAnchorElement>, target: AppRoute) => {
    if (isSpaPrimaryClick(e)) {
      e.preventDefault();
      handleNav(target);
    }
  };

  const handleNotificationClick = (item: SupportNotificationItem) => {
    setNotifOpen(false);
    setMobileOpen(false);
    void markNotificationRead(item.id);
    if (
      user?.role === 'admin' &&
      (item.notificationType === 'new_ticket' || item.notificationType === 'user_reply')
    ) {
      onNavigate({ page: 'admin', tab: 'support', ticketId: item.ticketId });
    } else {
      onNavigate({ page: 'support', ticketId: item.ticketId });
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-sky-400/15 bg-[#05070E]/80 backdrop-blur-xl shadow-[0_8px_32px_-16px_rgba(56,189,248,0.22)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-5 h-16 flex items-center justify-between gap-3">
        {/* Zone 1: Clean single-line brand wordmark */}
        <a
          href="/"
          onClick={(e) => handleAnchorNav(e, { page: 'home' })}
          className="focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-400 rounded-lg transition-transform hover:scale-[1.01] shrink-0"
          aria-label={t('nav.backHome')}
        >
          <BrandLogo size={28} showWordmark animated />
        </a>

        {/* Zone 2: Concise single-line crawlable navigation links */}
        <nav aria-label="Main Navigation" className="hidden lg:flex items-center gap-2 xl:gap-2.5 text-xs font-medium overflow-x-auto no-scrollbar">
          {navItems.map((item) => (
            <a
              key={item.id}
              href={item.href}
              data-active={item.active ? 'true' : undefined}
              onClick={(e) => handleAnchorNav(e, item.target)}
              className={`daberha-nav-link whitespace-nowrap shrink-0 py-1.5 transition-colors ${
                item.active
                  ? 'text-white font-semibold'
                  : 'text-slate-300 hover:text-sky-200'
              }`}
            >
              {item.label}
            </a>
          ))}
        </nav>

        {/* Zone 3: Global Language + Sound + Theme + Live Notifications + Auth */}
        <div className="hidden lg:flex items-center gap-1.5 shrink-0">
          <GlobalLanguageSelector />
          <PWAInstallButton variant="navbar" />
          <button
            type="button"
            data-sound-custom="true"
            onClick={toggleSound}
            aria-pressed={soundEnabled}
            aria-label={soundEnabled ? t('nav.soundOff') : t('nav.soundOn')}
            title={soundEnabled ? t('nav.soundOff') : t('nav.soundOn')}
            className={`p-2 rounded-xl neon-btn-glass transition-all cursor-pointer ${
              soundEnabled
                ? 'text-sky-300 border-sky-400/45'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onOpenThemeSettings}
            aria-label={t('nav.themeSettings')}
            title={t('nav.themeSettings')}
            className={`relative p-2 rounded-xl neon-btn-glass transition-all cursor-pointer ${
              activeTheme === 'gta-vi'
                ? 'text-sky-300 border-sky-400/55 shadow-[0_0_16px_rgba(255,46,151,0.38)]'
                : 'text-slate-200 hover:text-sky-300'
            }`}
          >
            <Palette className="w-4 h-4" />
            {campaign.active && (
              <span
                aria-hidden="true"
                className={`absolute -top-0.5 -end-0.5 w-2 h-2 rounded-full ${
                  activeTheme === 'gta-vi'
                    ? 'bg-cyan-300 shadow-[0_0_8px_rgba(0,229,255,0.9)]'
                    : 'bg-pink-500 shadow-[0_0_8px_rgba(255,46,151,0.9)]'
                }`}
              />
            )}
          </button>

          {user ? (
            <>
              {/* Live Support Notification Bell */}
              <div className="relative" ref={notifMenuRef}>
                <button
                  type="button"
                  onClick={() => setNotifOpen((prev) => !prev)}
                  aria-label={t('nav.notifications')}
                  title={t('nav.notifications')}
                  className="relative p-2 rounded-xl neon-btn-glass text-slate-200 hover:text-sky-300 transition-colors"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -end-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow-[0_0_12px_rgba(244,63,94,0.8)]">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute end-0 mt-2 w-80 sm:w-96 rounded-2xl bg-[#070B16]/98 border border-sky-400/25 shadow-2xl backdrop-blur-xl overflow-hidden z-50">
                    <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
                      <div className="text-xs font-bold text-white flex items-center gap-1.5">
                        <Headphones className="w-3.5 h-3.5 text-sky-400" />
                        <span>{t('nav.notifications')}</span>
                        {unreadCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px]">
                            {t('nav.unreadCount', { count: unreadCount })}
                          </span>
                        )}
                      </div>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void markAllNotificationsRead()}
                          className="text-[11px] text-sky-300 hover:text-sky-200 inline-flex items-center gap-1"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          <span>{t('nav.markAllRead')}</span>
                        </button>
                      )}
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-white/[0.06]">
                      {notifications.length === 0 ? (
                        <div className="py-8 px-4 text-center text-xs text-slate-400">
                          {t('nav.noNotifications')}
                        </div>
                      ) : (
                        notifications.slice(0, 15).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleNotificationClick(item)}
                            className={`w-full text-start px-4 py-3 hover:bg-white/[0.05] transition-colors block space-y-1 ${
                              item.isRead ? 'opacity-70' : 'bg-sky-500/[0.07]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-white line-clamp-1">
                                {item.titleAr}
                              </span>
                              {!item.isRead && (
                                <span className="w-2 h-2 rounded-full bg-sky-400 shrink-0" />
                              )}
                            </div>
                            <p className="text-[11px] text-slate-300 line-clamp-2 leading-5">
                              {item.bodyAr}
                            </p>
                            <div className="text-[10px] text-slate-500">
                              {formatNotifTime(item.createdAt)}
                            </div>
                          </button>
                        ))
                      )}
                    </div>

                    <div className="p-2.5 border-t border-white/10 bg-[#050812]/90">
                      <button
                        type="button"
                        onClick={() =>
                          handleNav(
                            user.role === 'admin'
                              ? { page: 'admin', tab: 'support' }
                              : { page: 'support' }
                          )
                        }
                        className="w-full py-2 rounded-xl neon-btn-glass text-xs text-sky-300 font-medium"
                      >
                        {user.role === 'admin'
                          ? t('nav.openAdminSupport')
                          : t('nav.openMyTickets')}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleNav({ page: 'dashboard' })}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-xl neon-btn-glass text-xs xl:text-sm text-slate-100 whitespace-nowrap shrink-0"
              >
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.displayName}
                    referrerPolicy="no-referrer"
                    className="w-5 h-5 rounded-full object-cover ring-1 ring-sky-400/50"
                  />
                ) : (
                  <User className="w-4 h-4 text-sky-400" />
                )}
                <span className="max-w-[110px] truncate">{user.displayName}</span>
              </button>
              <button
                type="button"
                onClick={() => void logout()}
                aria-label={t('nav.logout')}
                title={t('nav.logout')}
                className="p-2 rounded-xl text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 border border-transparent hover:border-rose-400/25 transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="px-2 py-1.5 text-xs font-medium text-slate-300 hover:text-sky-200 transition-colors whitespace-nowrap shrink-0"
              >
                {t('nav.login')}
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="px-3 py-2 text-xs font-semibold rounded-xl neon-btn-primary whitespace-nowrap shrink-0"
              >
                {t('nav.register')}
              </button>
            </>
          )}
        </div>

        {/* Mobile Actions: Global Language + Sound + Theme + Notification Bell + Menu Trigger */}
        <div className="flex lg:hidden items-center gap-1.5">
          <GlobalLanguageSelector compact />
          <button
            type="button"
            data-sound-custom="true"
            onClick={toggleSound}
            aria-pressed={soundEnabled}
            aria-label={soundEnabled ? t('nav.soundOff') : t('nav.soundOn')}
            className={`daberha-pressable p-2 rounded-xl border ${
              soundEnabled
                ? 'text-sky-300 bg-sky-500/15 border-sky-400/45'
                : 'text-slate-400 bg-white/[0.04] border-white/10'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onOpenThemeSettings}
            aria-label={t('nav.themeSettings')}
            className={`daberha-pressable relative p-2 rounded-xl border ${
              activeTheme === 'gta-vi'
                ? 'text-sky-300 bg-sky-500/15 border-sky-400/45'
                : 'text-slate-200 bg-white/[0.04] border-white/10'
            }`}
          >
            <Palette className="w-4 h-4" />
            {campaign.active && (
              <span
                aria-hidden="true"
                className="absolute -top-0.5 -end-0.5 w-2 h-2 rounded-full bg-pink-500"
              />
            )}
          </button>
          {user && (
            <button
              type="button"
              onClick={() =>
                handleNav(
                  user.role === 'admin' ? { page: 'admin', tab: 'support' } : { page: 'support' }
                )
              }
              aria-label={t('nav.notifications')}
              className="daberha-pressable relative p-2 rounded-xl text-slate-200 bg-white/[0.04] border border-white/10"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -end-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? t('nav.closeMenu') : t('nav.openMenu')}
            aria-expanded={mobileOpen}
            className="daberha-pressable p-2 rounded-xl text-slate-200 hover:text-sky-300 bg-white/[0.04] border border-white/10"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="daberha-drawer-enter lg:hidden border-t border-sky-400/15 bg-[#070B16]/95 backdrop-blur-xl px-4 py-4 space-y-2">
          {navItems.map((item) => (
            <a
              key={item.id}
              href={item.href}
              onClick={(e) => handleAnchorNav(e, item.target)}
              className={`w-full text-start px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between transition-colors ${
                item.active
                  ? 'bg-gradient-to-l from-sky-500/20 to-violet-500/15 text-sky-200 border border-sky-400/35'
                  : 'text-slate-300 hover:bg-white/[0.05]'
              }`}
            >
              <span>{item.id === 'download' ? t('nav.apkFull') : item.label}</span>
              {item.id === 'admin' && <Shield className="w-4 h-4 text-violet-400" />}
              {item.id === 'support' && <Headphones className="w-4 h-4 text-sky-400" />}
              {item.id === 'download' && <Smartphone className="w-4 h-4 text-emerald-400" />}
            </a>
          ))}
          <div className="pt-3 mt-2 border-t border-white/10 flex flex-col gap-2">
            <PWAInstallButton variant="drawer" />
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenThemeSettings();
              }}
              className="w-full py-2.5 px-4 rounded-xl neon-btn-glass text-sm text-sky-200 flex items-center justify-center gap-2"
            >
              <Palette className="w-4 h-4" />
              <span>{t('nav.themeSettings')}</span>
            </button>
            {user ? (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  void logout();
                }}
                className="w-full py-2.5 px-4 rounded-xl border border-rose-400/25 text-sm text-rose-300 hover:bg-rose-500/10 text-center"
              >
                {t('nav.logout')} ({user.displayName})
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenAuth('login');
                  }}
                  className="w-full py-2.5 px-4 rounded-xl neon-btn-glass text-sm text-slate-200"
                >
                  {t('nav.login')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenAuth('register');
                  }}
                  className="w-full py-2.5 px-4 rounded-xl neon-btn-primary font-semibold text-sm"
                >
                  {t('nav.createFreeAccount')}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
