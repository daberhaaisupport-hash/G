import type { MouseEvent } from 'react';
import { useI18n } from '../context/I18nContext';
import { useWinterHoliday } from '../context/WinterHolidayContext';
import { PLATFORM_TOOLS } from '../data/platformData';
import { getLocalizedToolName } from '../i18n/dictionaries';
import { getCertificationsUiCopy } from '../utils/certificationsI18n';
import { isSpaPrimaryClick } from '../utils/seoMetaLogic';
import { BrandLogo } from './BrandLogo';
import type { AppRoute } from './Navbar';

interface FooterProps {
  onNavigate: (next: AppRoute) => void;
}

export function Footer({ onNavigate }: FooterProps) {
  const { t, dictionaryCode, locale } = useI18n();
  const { isHolidayActive } = useWinterHoliday();
  const certCopy = getCertificationsUiCopy(dictionaryCode);
  const isArabic = locale.toLowerCase().startsWith('ar');

  const handleLink = (e: MouseEvent<HTMLAnchorElement>, target: AppRoute) => {
    if (isSpaPrimaryClick(e)) {
      e.preventDefault();
      onNavigate(target);
    }
  };

  return (
    <footer className="relative border-t border-sky-400/15 bg-[#040916]/94 backdrop-blur-lg mt-16">
      <div className="h-[1px] w-full bg-gradient-to-r from-transparent via-sky-400/45 to-transparent" />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10">
          {/* Brand Column */}
          <div className="space-y-4">
            <a href="/" onClick={(e) => handleLink(e, { page: 'home' })} className="inline-block">
              <BrandLogo size={32} showWordmark />
            </a>
            <p className="text-sm text-slate-400 leading-relaxed">
              {t('brand.slogan')}. {t('brand.heroSubhead')}
            </p>
            {isHolidayActive && (
              <div
                data-testid="footer-winter-greeting"
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-sky-500/10 border border-amber-300/25 text-xs text-amber-100/95"
              >
                <span aria-hidden="true" className="text-amber-300">✦</span>
                <span>
                  {isArabic
                    ? 'أطيب تمنيات أعياد الميلاد ورأس السنة 2027'
                    : 'Season’s Greetings & Happy New Year 2027'}
                </span>
              </div>
            )}
          </div>

          {/* Core Tools Column */}
          <div>
            <h3 className="font-display text-sm font-bold text-white mb-4">{t('footer.coreTools')}</h3>
            <ul className="space-y-2.5 text-sm text-slate-400">
              {PLATFORM_TOOLS.slice(0, 6).map((tool) => (
                <li key={tool.slug}>
                  <a
                    href={`/tools/${tool.slug}`}
                    onClick={(e) => handleLink(e, { page: 'tool', slug: tool.slug })}
                    className="hover:text-sky-400 transition-colors"
                  >
                    {getLocalizedToolName(tool.slug, t, tool.nameAr)}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Specialized Tools & Guides Column */}
          <div>
            <h3 className="font-display text-sm font-bold text-white mb-4">{t('footer.studiosKnowledge')}</h3>
            <ul className="space-y-2.5 text-sm text-slate-400">
              <li>
                <a
                  href="/discover"
                  onClick={(e) => handleLink(e, { page: 'discover' })}
                  className="text-sky-300 font-medium hover:text-sky-200 transition-colors"
                >
                  {t('home.allToolsTitle')}
                </a>
              </li>
              <li>
                <a
                  href="/agents"
                  onClick={(e) => handleLink(e, { page: 'agents' })}
                  className="hover:text-sky-400 transition-colors"
                >
                  AI Agents
                </a>
              </li>
              <li>
                <a
                  href="/workspace"
                  onClick={(e) => handleLink(e, { page: 'workspace' })}
                  className="text-emerald-300 font-medium hover:text-emerald-200 transition-colors"
                >
                  {t('nav.workspace')}
                </a>
              </li>
              <li>
                <a
                  href="/api-center"
                  onClick={(e) => handleLink(e, { page: 'api-center' })}
                  className="hover:text-sky-400 transition-colors"
                >
                  API Center
                </a>
              </li>
              <li>
                <a
                  href="/guides"
                  onClick={(e) => handleLink(e, { page: 'guides' })}
                  className="text-sky-300 font-medium hover:text-sky-200 transition-colors"
                >
                  {t('nav.guides')}
                </a>
              </li>
              {PLATFORM_TOOLS.slice(6).map((tool) => (
                <li key={tool.slug}>
                  <a
                    href={`/tools/${tool.slug}`}
                    onClick={(e) => handleLink(e, { page: 'tool', slug: tool.slug })}
                    className="hover:text-sky-400 transition-colors"
                  >
                    {getLocalizedToolName(tool.slug, t, tool.nameAr)}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Platform, Legal & Support Column */}
          <div>
            <h3 className="font-display text-sm font-bold text-white mb-4">{t('footer.platformLegal')}</h3>
            <ul className="space-y-2.5 text-sm text-slate-400">
              <li>
                <a
                  href="/download"
                  onClick={(e) => handleLink(e, { page: 'download' })}
                  className="text-emerald-300 font-medium hover:text-emerald-200 transition-colors"
                >
                  {t('nav.apkFull')}
                </a>
              </li>
              <li>
                <a
                  href="/about"
                  onClick={(e) => handleLink(e, { page: 'about' })}
                  className="hover:text-sky-400 transition-colors"
                >
                  {t('footer.about')}
                </a>
              </li>
              <li>
                <a
                  href="/certifications"
                  onClick={(e) => handleLink(e, { page: 'certifications' })}
                  className="text-emerald-300 font-medium hover:text-emerald-200 transition-colors"
                >
                  {certCopy.navLabel}
                </a>
              </li>
              <li>
                <a
                  href="/privacy"
                  onClick={(e) => handleLink(e, { page: 'privacy' })}
                  className="hover:text-sky-400 transition-colors"
                >
                  {t('footer.privacy')}
                </a>
              </li>
              <li>
                <a
                  href="/terms"
                  onClick={(e) => handleLink(e, { page: 'terms' })}
                  className="hover:text-sky-400 transition-colors"
                >
                  {t('footer.terms')}
                </a>
              </li>
              <li>
                <a
                  href="/contact"
                  onClick={(e) => handleLink(e, { page: 'contact' })}
                  className="hover:text-sky-400 transition-colors"
                >
                  {t('footer.contact')}
                </a>
              </li>
              <li>
                <a
                  href="/support"
                  onClick={(e) => handleLink(e, { page: 'support' })}
                  className="hover:text-sky-400 transition-colors"
                >
                  {t('nav.support')}
                </a>
              </li>
              <li>
                <a
                  href="/help"
                  onClick={(e) => handleLink(e, { page: 'help' })}
                  className="hover:text-sky-400 transition-colors"
                >
                  {t('footer.helpCenter')}
                </a>
              </li>
              <li>
                <a
                  href="/pricing"
                  onClick={(e) => handleLink(e, { page: 'pricing' })}
                  className="hover:text-sky-400 transition-colors"
                >
                  {t('nav.pricing')}
                </a>
              </li>
              <li>
                <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer" className="hover:text-sky-400 transition-colors">
                  {t('footer.sitemap')}
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 pt-5 border-t border-white/[0.06] space-y-3 text-xs text-slate-500">
          <p className="text-[11px] text-slate-400/80 leading-5">
            {t('brand.transparencyNote')}
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span>{t('brand.copyright', { year: new Date().getFullYear() })}</span>
              <span aria-hidden="true">·</span>
              <a
                href="mailto:daberha.ai.support@gmail.com"
                dir="ltr"
                className="font-mono text-sky-300/90 hover:text-sky-200"
              >
                daberha.ai.support@gmail.com
              </a>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-slate-400">
              <a href="/about" onClick={(e) => handleLink(e, { page: 'about' })} className="hover:text-sky-300">
                {t('footer.about')}
              </a>
              <span aria-hidden="true">·</span>
              <a
                href="/certifications"
                onClick={(e) => handleLink(e, { page: 'certifications' })}
                className="text-emerald-300 hover:text-emerald-200"
              >
                {certCopy.navLabel}
              </a>
              <span aria-hidden="true">·</span>
              <a href="/privacy" onClick={(e) => handleLink(e, { page: 'privacy' })} className="hover:text-sky-300">
                {t('footer.privacy')}
              </a>
              <span aria-hidden="true">·</span>
              <a href="/terms" onClick={(e) => handleLink(e, { page: 'terms' })} className="hover:text-sky-300">
                {t('footer.terms')}
              </a>
              <span aria-hidden="true">·</span>
              <a href="/contact" onClick={(e) => handleLink(e, { page: 'contact' })} className="hover:text-sky-300">
                {t('footer.contact')}
              </a>
              <span aria-hidden="true">·</span>
              <a href="/download" onClick={(e) => handleLink(e, { page: 'download' })} className="text-emerald-300 hover:text-emerald-200">
                {t('nav.apk')}
              </a>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
