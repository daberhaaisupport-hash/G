import { Globe, Moon, Palette, QrCode, Settings, Sun, User, Volume2, VolumeX } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBrandExperience } from '../context/BrandExperienceContext';
import { useI18n } from '../context/I18nContext';
import { useTheme } from '../context/ThemeContext';
import { getQuickLoginCopy } from '../i18n/quickLoginCopy';
import { getRedesignCopy } from '../i18n/redesignCopy';
import { DashboardView } from './DashboardView';
import type { AppRoute } from './Navbar';
import { DaberhaPageHeader } from './ui/DesignPrimitives';

interface SettingsPageViewProps {
  onNavigate: (next: AppRoute) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onOpenThemeSettings: () => void;
}

export function SettingsPageView({
  onNavigate,
  onOpenAuth,
  onOpenThemeSettings,
}: SettingsPageViewProps) {
  const { user } = useAuth();
  const { locale, activeEntry, openSelectorWithTab } = useI18n();
  const { activeTheme, selectTheme } = useTheme();
  const { soundEnabled, toggleSound } = useBrandExperience();
  const copy = getRedesignCopy(locale);
  const quickCopy = getQuickLoginCopy(locale);

  return (
    <div className="space-y-6">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 pt-7 sm:pt-9 space-y-6">
        <DaberhaPageHeader
          eyebrow={copy.settingsPage.eyebrow}
          title={copy.settingsPage.title}
          subtitle={copy.settingsPage.subtitle}
          icon={<Settings className="w-5 h-5" />}
        />

        {/* Universal Preferences Grid (Works for Guests & Signed-In Users) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Appearance */}
          <div className="glass-card rounded-2xl p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300">
                <Palette className="w-5 h-5" />
              </div>
              <h2 className="font-display text-base font-bold text-white">
                {copy.settingsPage.appearanceTitle}
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                {copy.settingsPage.appearanceDesc}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => selectTheme('default')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 border cursor-pointer ${
                  activeTheme !== 'light'
                    ? 'daberha-sidebar-item-active text-white'
                    : 'neon-btn-glass text-slate-300'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>Dark</span>
              </button>
              <button
                type="button"
                onClick={() => selectTheme('light')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 border cursor-pointer ${
                  activeTheme === 'light'
                    ? 'daberha-sidebar-item-active text-white'
                    : 'neon-btn-glass text-slate-300'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>Light</span>
              </button>
              <button
                type="button"
                onClick={onOpenThemeSettings}
                className="w-full py-2 px-3 rounded-xl neon-btn-glass text-xs font-semibold text-sky-200 cursor-pointer"
              >
                {copy.settingsPage.openThemeStudio}
              </button>
            </div>
          </div>

          {/* Language */}
          <div className="glass-card rounded-2xl p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                <Globe className="w-5 h-5" />
              </div>
              <h2 className="font-display text-base font-bold text-white">
                {copy.settingsPage.languageTitle}
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                {copy.settingsPage.languageDesc}
              </p>
            </div>
            <div className="space-y-2">
              <div className="text-xs text-sky-300 font-semibold">
                {activeEntry.nativeName} ({activeEntry.code.toUpperCase()})
              </div>
              <button
                type="button"
                onClick={() => openSelectorWithTab('full')}
                className="w-full py-2.5 px-3 rounded-xl neon-btn-primary text-xs font-bold cursor-pointer"
              >
                {copy.settingsPage.openLanguageSelector}
              </button>
            </div>
          </div>

          {/* Audio Feedback */}
          <div className="glass-card rounded-2xl p-5 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
                {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
              </div>
              <h2 className="font-display text-base font-bold text-white">
                {copy.settingsPage.soundTitle}
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                {copy.settingsPage.soundDesc}
              </p>
            </div>
            <button
              type="button"
              onClick={toggleSound}
              aria-pressed={soundEnabled}
              className="w-full py-2.5 px-3 rounded-xl neon-btn-glass text-xs font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-sky-300" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
              <span>{soundEnabled ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>

        {/* DABERHA Quick Login (QR Camera Scanner for Signed-In Trusted Devices) */}
        {user && (
          <div
            data-testid="settings-qr-quick-login-card"
            className="glass-panel rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border border-sky-400/20"
          >
            <div className="flex items-start gap-3.5">
              <span className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
                <QrCode className="w-5 h-5" />
              </span>
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  {quickCopy.settingsCardTitle}
                </h2>
                <p className="text-xs sm:text-sm text-slate-300/85 mt-1 leading-relaxed">
                  {quickCopy.settingsCardDesc}
                </p>
              </div>
            </div>
            <button
              type="button"
              data-testid="settings-open-qr-scanner-btn"
              onClick={() => onNavigate({ page: 'qr-scan' })}
              className="px-5 py-2.5 rounded-xl neon-btn-primary text-xs sm:text-sm font-bold shrink-0 inline-flex items-center gap-2 cursor-pointer"
            >
              <QrCode className="w-4 h-4 shrink-0" />
              <span>{quickCopy.settingsOpenScanner}</span>
            </button>
          </div>
        )}

        {/* Account Section */}
        {!user && (
          <div className="glass-panel rounded-3xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <span className="w-11 h-11 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0">
                <User className="w-5 h-5" />
              </span>
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  {copy.settingsPage.accountTitle}
                </h2>
                <p className="text-xs sm:text-sm text-slate-300/85 mt-1">
                  {copy.settingsPage.accountGuestDesc}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="px-5 py-2.5 rounded-xl neon-btn-primary text-xs sm:text-sm font-bold shrink-0 cursor-pointer"
            >
              {copy.settingsPage.signInCta}
            </button>
          </div>
        )}
      </div>

      {/* When signed in, also render full Account Dashboard Settings below */}
      {user && <DashboardView onNavigate={onNavigate} onOpenAuth={onOpenAuth} />}
    </div>
  );
}
