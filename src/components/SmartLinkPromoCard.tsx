import React, { useState } from 'react';
import { ExternalLink, Megaphone, ShieldCheck } from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import { useSmartLink } from '../context/SmartLinkContext';
import type { SmartLinkPageKey } from '../utils/smartLinkPolicy';

interface SmartLinkPromoCardProps {
  pageKey: SmartLinkPageKey;
  className?: string;
}

/**
 * Non-intrusive, clearly labeled Sponsored Partner Card powered by the independent
 * Smart Link provider.
 *
 * Guarantees:
 *  - Renders NOTHING when disabled (default), emergency-disabled, on protected routes,
 *    during active AI chat, during Auth modal, or when frequency/cooldown caps apply.
 *  - Opens strictly in a new tab (`target="_blank" rel="noopener noreferrer sponsored nofollow"`)
 *    ONLY upon a legitimate user click — never auto-redirects or triggers popunders.
 *  - Clearly marked as Sponsored / Partner Link — never mimics a fake download or system CTA.
 */
export const SmartLinkPromoCard: React.FC<SmartLinkPromoCardProps> = ({
  pageKey,
  className = '',
}) => {
  const { config, canRenderPlacement, recordLegitimateClick } = useSmartLink();
  const { dir } = useI18n();
  const [clickedCooldownHint, setClickedCooldownHint] = useState(false);

  const eligibility = canRenderPlacement(pageKey);
  if (!config || !eligibility.allowed || !eligibility.url) {
    return null;
  }

  const isRtl = dir === 'rtl';
  const title = isRtl ? config.titleAr : config.titleEn;
  const description = isRtl ? config.descriptionAr : config.descriptionEn;
  const ctaLabel = isRtl ? config.ctaLabelAr : config.ctaLabelEn;

  const handlePartnerClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    // Enforce legitimate user click + duplicate suppression
    if (!e.isTrusted) {
      e.preventDefault();
      return;
    }
    const accepted = recordLegitimateClick(pageKey);
    if (!accepted) {
      e.preventDefault();
      return;
    }
    setClickedCooldownHint(true);
  };

  return (
    <aside
      aria-label={isRtl ? 'رابط إعلاني مموّل من شريك' : 'Sponsored Partner Promotion'}
      data-testid={`smartlink-promo-${pageKey}`}
      className={`w-full rounded-2xl glass-panel border border-sky-400/20 bg-gradient-to-br from-[#08152E]/95 via-[#071124]/95 to-[#061022]/95 p-4 sm:p-5 transition-colors hover:border-sky-400/35 ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sky-500/15 border border-sky-400/30 text-sky-200">
              <Megaphone className="w-3 h-3 text-sky-300 shrink-0" />
              <span>{isRtl ? 'إعلان مموّل · شريك إعلاني' : 'Sponsored · Partner Link'}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>{isRtl ? 'يُفتح في تبويب خارجي جديد' : 'Opens external site in new tab'}</span>
            </span>
          </div>

          <h3 className="font-display text-sm sm:text-base font-bold text-white leading-snug">
            {title}
          </h3>
          <p className="text-xs sm:text-sm text-slate-300/85 leading-relaxed max-w-2xl">
            {description}
          </p>
        </div>

        <div className="shrink-0 flex flex-col items-stretch sm:items-end gap-1.5">
          <a
            href={eligibility.url}
            target="_blank"
            rel="noopener noreferrer sponsored nofollow"
            onClick={handlePartnerClick}
            data-testid={`smartlink-cta-${pageKey}`}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-400 hover:to-cyan-400 text-slate-950 font-bold text-xs sm:text-sm shadow-[0_8px_24px_-10px_rgba(56,189,248,0.65)] transition-all whitespace-nowrap cursor-pointer"
          >
            <span>{ctaLabel}</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          </a>
          {clickedCooldownHint && (
            <span className="text-[10px] text-emerald-300">
              {isRtl ? 'تم فتح الرابط في تبويب جديد' : 'Opened in a new tab'}
            </span>
          )}
        </div>
      </div>
    </aside>
  );
};
