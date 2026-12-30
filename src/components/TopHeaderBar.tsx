import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import {
  Bell,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crown,
  Headphones,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Palette,
  QrCode,
  Settings,
  Sun,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBrandExperience } from '../context/BrandExperienceContext';
import { useI18n } from '../context/I18nContext';
import { useSupportRealtime, type SupportNotificationItem } from '../context/SupportRealtimeContext';
import { useTheme } from '../context/ThemeContext';
import { getQuickLoginCopy } from '../i18n/quickLoginCopy';
import { getRedesignCopy } from '../i18n/redesignCopy';
import { clearActiveChatSession, queueChatHandoff } from '../utils/chatHandoff';
import { isSpaPrimaryClick } from '../utils/seoMetaLogic';
import { BrandLogo } from './BrandLogo';
import { GlobalLanguageSelector } from './GlobalLanguageSelector';
import type { AppRoute } from './Navbar';
import { PWAInstallButton } from './PWAInstallButton';
import { WinterHolidayAudioControl } from './WinterHolidayAudioControl';

interface TopHeaderBarProps {
  sidebarCollapsed: boolean;
  onToggleSidebarCollapse: () => void;
  onOpenMobileDrawer: () => void;
  onNavigate: (next: AppRoute) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onOpenThemeSettings: () => void;
}

export function TopHeaderBar({
  sidebarCollapsed,
  onToggleSidebarCollapse,
  onOpenMobileDrawer,
  onNavigate,
  onOpenAuth,
  onOpenThemeSettings,
}: TopHeaderBarProps) {
  const { user, logout } = useAuth();
  const { t, locale, dir, formatDate } = useI18n();
  const copy = getRedesignCopy(locale);
  const quickCopy = getQuickLoginCopy(locale);
  const { activeTheme, campaign, selectTheme } = useTheme();
  const { soundEnabled, toggleSound } = useBrandExperience();
  const {
    notifications,
    unreadCount,
    markNotificationRead,
    markAllNotificationsRead,
  } = useSupportRealtime();

  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  const notifMenuRef = useRef<HTMLDivElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  const isLight = activeTheme === 'light';

  useEffect(() => {
    setAvatarLoadError(false);
  }, [user?.avatarUrl]);

  useEffect(() => {
    if (!notifOpen && !profileOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (notifOpen && notifMenuRef.current && !notifMenuRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (profileOpen && profileMenuRef.current && !profileMenuRef.current.contains(target)) {
        setProfileOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [notifOpen, profileOpen]);

  const formatNotifTime = (iso: string) =>
    formatDate(iso, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  const handleNotificationClick = (item: SupportNotificationItem) => {
    setNotifOpen(false);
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

  const handleAnchorHome = (e: ReactMouseEvent<HTMLAnchorElement>) => {
    if (isSpaPrimaryClick(e)) {
      e.preventDefault();
      clearActiveChatSession();
      queueChatHandoff({ returnHome: true });
      onNavigate({ page: 'home' });
    }
  };

  const userPlanSlug = String(user?.planTier || 'free').toLowerCase();
  const planDisplayLabel =
    userPlanSlug === 'ultra' || userPlanSlug === 'premium'
      ? copy.topbar.ultraPlan
      : userPlanSlug === 'pro'
        ? copy.topbar.proPlan
        : copy.topbar.freePlan;

  const userInitial = (user?.displayName || user?.email || 'D').trim().charAt(0).toUpperCase();

  const CollapseChevron =
    dir === 'rtl'
      ? sidebarCollapsed
        ? ChevronLeft
        : ChevronRight
      : sidebarCollapsed
        ? ChevronRight
        : ChevronLeft;

  return (
    <header
      data-testid="app-top-header"
      className="sticky top-0 z-30 h-14 border-b border-sky-400/14 bg-[#050A18]/92 backdrop-blur-xl"
    >
      {/* Strict 3-Zone CSS Grid prevents any overlap between Brand, Center Controls, and Account Avatar across all viewports & RTL/LTR */}
      <div className="h-full px-3 sm:px-5 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 sm:gap-3">
        {/* ZONE 1: Brand / Sidebar Toggle (strictly isolated from Account Avatar) */}
        <div
          data-testid="header-brand-zone"
          className="flex items-center gap-2 shrink-0 min-w-0"
        >
          {/* Mobile & Tablet Drawer Trigger */}
          <button
            type="button"
            onClick={onOpenMobileDrawer}
            aria-label={copy.topbar.openMenu}
            className="lg:hidden w-9 h-9 sm:w-10 sm:h-10 rounded-xl neon-btn-glass flex items-center justify-center text-slate-200 hover:text-sky-300 shrink-0 cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>

          {/* Mobile & Tablet Original BrandLogo — aspect ratio locked, zero distortion */}
          <a
            href="/"
            onClick={handleAnchorHome}
            aria-label="DABERHA AI"
            data-testid="header-mobile-logo"
            className="lg:hidden inline-flex items-center shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <BrandLogo size={26} showWordmark />
          </a>

          {/* Desktop Sidebar Collapse Toggle (Desktop logo sits cleanly inside AppSidebar) */}
          <button
            type="button"
            onClick={onToggleSidebarCollapse}
            aria-label={
              sidebarCollapsed ? copy.sidebar.expandSidebar : copy.sidebar.collapseSidebar
            }
            title={sidebarCollapsed ? copy.sidebar.expandSidebar : copy.sidebar.collapseSidebar}
            className="hidden lg:inline-flex w-9 h-9 rounded-full neon-btn-glass items-center justify-center text-slate-200 hover:text-sky-300 shrink-0 cursor-pointer"
          >
            <CollapseChevron className="w-4 h-4" />
          </button>
        </div>

        {/* ZONE 2: Center Utilities (Language + Theme Switcher + Studio/Sound) */}
        <div
          data-testid="header-center-zone"
          className="flex items-center justify-center lg:justify-start gap-2 min-w-0 overflow-hidden"
        >
          {/* Responsive Global Language Selector (micro on phones -> compact on tablets -> full on desktop) */}
          <div className="sm:hidden shrink-0">
            <GlobalLanguageSelector micro />
          </div>
          <div className="hidden sm:block lg:hidden shrink-0">
            <GlobalLanguageSelector compact />
          </div>
          <div className="hidden lg:block shrink-0">
            <GlobalLanguageSelector />
          </div>

          {/* Sun / Moon Segmented Quick Toggle (matches visual reference) */}
          <div
            role="group"
            aria-label={copy.topbar.themeStudio}
            className="hidden md:inline-flex items-center p-1 rounded-full bg-[#09152E]/88 border border-sky-400/20 shrink-0"
          >
            <button
              type="button"
              onClick={() => selectTheme('light')}
              aria-pressed={isLight}
              aria-label={copy.topbar.switchToLight}
              title={copy.topbar.switchToLight}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                isLight
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-amber-300/80 hover:text-amber-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => selectTheme('default')}
              aria-pressed={!isLight}
              aria-label={copy.topbar.switchToDark}
              title={copy.topbar.switchToDark}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                !isLight
                  ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                  : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Theme Studio Button */}
          <button
            type="button"
            onClick={onOpenThemeSettings}
            aria-label={copy.topbar.themeStudio}
            title={copy.topbar.themeStudio}
            className="hidden lg:inline-flex relative w-9 h-9 rounded-full neon-btn-glass items-center justify-center text-slate-300 hover:text-sky-300 transition-all shrink-0 cursor-pointer"
          >
            <Palette className="w-4 h-4" />
            {campaign.active && (
              <span
                aria-hidden="true"
                className="absolute -top-0.5 -end-0.5 w-2 h-2 rounded-full bg-pink-500"
              />
            )}
          </button>

          {/* Sound Feedback Toggle */}
          <button
            type="button"
            data-sound-custom="true"
            onClick={toggleSound}
            aria-pressed={soundEnabled}
            aria-label={soundEnabled ? t('nav.soundOff') : t('nav.soundOn')}
            title={soundEnabled ? t('nav.soundOff') : t('nav.soundOn')}
            className={`hidden xl:inline-flex w-9 h-9 rounded-full neon-btn-glass items-center justify-center transition-all shrink-0 cursor-pointer ${
              soundEnabled
                ? 'text-sky-300 border-sky-400/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
        </div>

        {/* ZONE 3: Account Zone (PWA + Notifications Bell + Fixed Clear User Avatar / Auth) */}
        <div
          data-testid="header-account-zone"
          className="flex items-center justify-end gap-1.5 sm:gap-2 shrink-0"
        >
          <div className="hidden 2xl:block shrink-0">
            <PWAInstallButton variant="navbar" />
          </div>

          {/* Seasonal Christmas Instrumental Music & Audio Control (auto-hidden outside Dec 29 – Jan 4 Baghdad) */}
          <WinterHolidayAudioControl />

          {/* Live Notifications Bell */}
          {user && (
            <div className="relative shrink-0" ref={notifMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  setNotifOpen((prev) => !prev);
                }}
                aria-expanded={notifOpen}
                aria-label={t('nav.notifications')}
                title={t('nav.notifications')}
                className="relative w-9 h-9 rounded-full neon-btn-glass flex items-center justify-center text-slate-200 hover:text-sky-300 transition-colors cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -end-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow-[0_0_12px_rgba(244,63,94,0.85)]">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute end-0 mt-2 w-80 sm:w-96 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-[#071124]/98 border border-sky-400/25 shadow-2xl backdrop-blur-xl overflow-hidden z-50">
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
                        className="text-[11px] text-sky-300 hover:text-sky-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        <span>{t('nav.markAllRead')}</span>
                      </button>
                    )}
                  </div>

                  <div className="max-h-72 overflow-y-auto divide-y divide-white/[0.06]">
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
                          className={`w-full text-start px-4 py-3 hover:bg-white/[0.05] transition-colors block space-y-1 cursor-pointer ${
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

                  <div className="p-2.5 border-t border-white/10 bg-[#050A18]/90">
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        onNavigate(
                          user.role === 'admin'
                            ? { page: 'admin', tab: 'support' }
                            : { page: 'support' }
                        );
                      }}
                      className="w-full py-2 rounded-xl neon-btn-glass text-xs text-sky-300 font-medium cursor-pointer"
                    >
                      {user.role === 'admin' ? t('nav.openAdminSupport') : t('nav.openMyTickets')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Fixed Clear User Profile Avatar & Popover Menu (or Guest Auth Buttons) */}
          {user ? (
            <div className="relative shrink-0" ref={profileMenuRef}>
              <button
                type="button"
                data-testid="header-user-avatar-btn"
                onClick={() => {
                  setNotifOpen(false);
                  setProfileOpen((prev) => !prev);
                }}
                aria-expanded={profileOpen}
                aria-label={copy.topbar.profileMenu}
                className="inline-flex items-center gap-2 p-1 md:pe-3 rounded-full neon-btn-glass cursor-pointer shrink-0"
              >
                <span className="w-8 h-8 rounded-full overflow-hidden ring-1 ring-sky-400/55 bg-gradient-to-br from-sky-500/30 to-indigo-600/30 flex items-center justify-center text-sky-100 font-bold text-xs shrink-0">
                  {user.avatarUrl && !avatarLoadError ? (
                    <img
                      src={user.avatarUrl}
                      alt={user.displayName}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarLoadError(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : userInitial ? (
                    <span>{userInitial}</span>
                  ) : (
                    <User className="w-4 h-4" />
                  )}
                </span>

                <span className="hidden md:flex flex-col text-start leading-tight max-w-[118px] min-w-0">
                  <span className="text-xs font-bold text-white truncate">
                    {user.displayName}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-300 truncate">
                    <Crown className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">{planDisplayLabel}</span>
                  </span>
                </span>

                <ChevronDown
                  className={`hidden md:block w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-150 ${
                    profileOpen ? 'rotate-180 text-sky-300' : ''
                  }`}
                />
              </button>

              {profileOpen && (
                <div
                  role="menu"
                  className="absolute end-0 mt-2 w-60 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-[#071124]/98 border border-sky-400/25 shadow-2xl backdrop-blur-xl overflow-hidden z-50"
                >
                  <div className="px-4 py-3 border-b border-sky-400/14 bg-[#050A18]/65">
                    <div className="text-xs font-bold text-white truncate">{user.displayName}</div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5" dir="ltr">
                      {user.email}
                    </div>
                    <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-300 mt-1.5">
                      <Crown className="w-3 h-3" />
                      <span>{planDisplayLabel}</span>
                    </div>
                  </div>

                  <div className="p-1.5 space-y-0.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false);
                        onNavigate({ page: 'dashboard' });
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-slate-200 hover:text-white hover:bg-sky-400/10 transition-colors cursor-pointer"
                    >
                      <LayoutDashboard className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span>{copy.topbar.profileMenu}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false);
                        onNavigate({ page: 'settings' });
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-slate-200 hover:text-white hover:bg-sky-400/10 transition-colors cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span>{copy.sidebar.settings}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="menu-qr-scan-btn"
                      onClick={() => {
                        setProfileOpen(false);
                        onNavigate({ page: 'qr-scan' });
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-slate-200 hover:text-white hover:bg-sky-400/10 transition-colors cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span>{quickCopy.menuScanQr}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false);
                        onNavigate({ page: 'subscription' });
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-slate-200 hover:text-white hover:bg-sky-400/10 transition-colors cursor-pointer"
                    >
                      <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>{copy.sidebar.subscriptions}</span>
                    </button>
                    <div className="my-1 border-t border-white/10" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false);
                        void logout();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-rose-300 hover:text-rose-200 hover:bg-rose-500/12 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('nav.logout')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="header-login-btn"
                onClick={() => onOpenAuth('login')}
                className="h-9 px-2.5 sm:px-3.5 rounded-full text-xs font-semibold text-slate-100 hover:text-sky-200 neon-btn-glass whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t('nav.login')}
              </button>
              <button
                type="button"
                data-testid="header-register-btn"
                onClick={() => onOpenAuth('register')}
                className="hidden sm:inline-flex items-center h-9 px-4 rounded-full text-xs font-bold neon-btn-primary whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t('nav.register')}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
