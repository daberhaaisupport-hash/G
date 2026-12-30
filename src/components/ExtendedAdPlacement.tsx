import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Megaphone, ShieldCheck } from 'lucide-react';
import { useAdNetworkExtension } from '../context/AdNetworkExtensionContext';
import { useI18n } from '../context/I18nContext';
import {
  buildIsolatedBannerSrcDoc,
  type ExtendedAdPlacementKey,
} from '../utils/adNetworkExtensionPolicy';

type BannerEntryId = 'banner_160x300' | 'banner_468x60' | 'banner_320x50';

interface ExtendedAdBannerSlotProps {
  entryId: BannerEntryId;
  placementKey: ExtendedAdPlacementKey;
  className?: string;
}

/**
 * Isolated, lazy-loaded, sandboxed iframe renderer for a single banner ad unit
 * (160×300, 468×60, or 320×50).
 *
 * Security & performance guarantees:
 *  - Renders NOTHING (and unmounts iframe immediately) when disabled, emergency-disabled,
 *    on protected routes, during active chat/auth modal, or on non-matching viewports.
 *  - Each banner executes inside its own sandboxed iframe document (`sandbox="allow-scripts
 *    allow-popups allow-popups-to-escape-sandbox"` — STRICTLY NO `allow-same-origin`),
 *    eliminating `atOptions` global collisions and blocking access to app cookies, tokens,
 *    localStorage, or parent DOM.
 *  - Deduplicates mounted slot instances via `claimSlotInstance` so scripts never double-load.
 *  - Lazy-mounts the iframe `srcDoc` only when intersecting the viewport (`IntersectionObserver`).
 *  - Fixed dimensions with `max-w-full overflow-hidden` to prevent layout shift or horizontal scroll.
 */
export const ExtendedAdBannerSlot: React.FC<ExtendedAdBannerSlotProps> = ({
  entryId,
  placementKey,
  className = '',
}) => {
  const {
    canRenderEntry,
    claimSlotInstance,
    releaseSlotInstance,
    recordImpression,
  } = useAdNetworkExtension();
  const { dir } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(false);
  const [slotClaimed, setSlotClaimed] = useState(false);
  const impressionSentRef = useRef(false);

  const eligibility = canRenderEntry(entryId, placementKey);
  const activeEntry = eligibility.allowed ? eligibility.entry : null;

  const srcDoc = useMemo(() => {
    if (!activeEntry) return null;
    return buildIsolatedBannerSrcDoc(activeEntry);
  }, [activeEntry]);

  const slotInstanceKey = `${entryId}:${placementKey}`;

  // Claim a unique slot instance to guarantee zero duplicate script loading
  useEffect(() => {
    if (!activeEntry || !srcDoc) {
      setSlotClaimed(false);
      impressionSentRef.current = false;
      return;
    }

    const ok = claimSlotInstance(slotInstanceKey);
    setSlotClaimed(ok);

    return () => {
      if (ok) {
        releaseSlotInstance(slotInstanceKey);
      }
      setSlotClaimed(false);
    };
  }, [activeEntry, srcDoc, slotInstanceKey, claimSlotInstance, releaseSlotInstance]);

  // Lazy-load iframe only when scrolled near viewport
  useEffect(() => {
    if (!activeEntry || !srcDoc || !slotClaimed) {
      setInView(false);
      return;
    }

    const node = containerRef.current;
    if (!node) return;

    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((item) => item.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '160px 0px' }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [activeEntry, srcDoc, slotClaimed]);

  // Record a single measurable impression once the isolated iframe mounts in viewport
  useEffect(() => {
    if (inView && activeEntry && srcDoc && slotClaimed && !impressionSentRef.current) {
      impressionSentRef.current = true;
      recordImpression(entryId, placementKey);
    }
  }, [inView, activeEntry, srcDoc, slotClaimed, recordImpression, entryId, placementKey]);

  if (!activeEntry || !srcDoc || !slotClaimed) {
    return null;
  }

  const width = activeEntry.width || (entryId === 'banner_160x300' ? 160 : entryId === 'banner_468x60' ? 468 : 320);
  const height = activeEntry.height || (entryId === 'banner_160x300' ? 300 : entryId === 'banner_468x60' ? 60 : 50);
  const isRtl = dir === 'rtl';

  return (
    <aside
      ref={containerRef}
      aria-label={isRtl ? `مساحة إعلانية (${width}×${height})` : `Advertisement (${width}×${height})`}
      data-testid={`extended-ad-${entryId}-${placementKey}`}
      data-ad-entry-id={entryId}
      className={`w-full max-w-full flex flex-col items-center justify-center overflow-hidden ${className}`}
    >
      <div className="max-w-full rounded-2xl glass-panel border border-sky-400/15 bg-[#071124]/85 p-2.5 flex flex-col items-center gap-1.5 overflow-hidden">
        <div className="w-full flex items-center justify-between gap-2 px-1 text-[10px] text-slate-400">
          <span className="font-semibold tracking-wide uppercase">
            {isRtl ? 'إعلان' : 'Advertisement'}
          </span>
          <span className="font-mono text-[9.5px] text-slate-500">
            {width}×{height}
          </span>
        </div>

        <div
          className="relative max-w-full overflow-hidden rounded-xl bg-[#050C1B] flex items-center justify-center"
          style={{
            width: `${width}px`,
            height: `${height}px`,
            maxWidth: '100%',
          }}
        >
          {inView ? (
            <iframe
              title={`DABERHA AI Advertisement ${width}x${height}`}
              srcDoc={srcDoc}
              width={width}
              height={height}
              loading="lazy"
              referrerPolicy="no-referrer"
              scrolling="no"
              sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
              data-testid={`extended-ad-iframe-${entryId}-${placementKey}`}
              className="border-0 block max-w-full overflow-hidden bg-transparent"
              style={{ width: `${width}px`, height: `${height}px` }}
            />
          ) : (
            <div
              className="w-full h-full flex items-center justify-center text-[10px] text-slate-500"
              aria-hidden="true"
            >
              {isRtl ? 'مساحة إعلانية' : 'Ad Slot'}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};

interface ExtendedResponsiveBannerSlotProps {
  placementKey: ExtendedAdPlacementKey;
  className?: string;
}

/**
 * Responsive horizontal banner wrapper:
 *  - Desktop (>=768px): renders `banner_468x60` if enabled & eligible.
 *  - Mobile (<768px): renders `banner_320x50` if enabled & eligible (falls back to `banner_468x60`
 *    only on 640–767px if `banner_320x50` is disabled and `banner_468x60` fits).
 *  - Guarantees at most ONE horizontal banner renders per placement with zero overflow.
 */
export const ExtendedResponsiveBannerSlot: React.FC<ExtendedResponsiveBannerSlotProps> = ({
  placementKey,
  className = '',
}) => {
  const { viewportWidth, canRenderEntry } = useAdNetworkExtension();

  if (viewportWidth >= 768) {
    return (
      <ExtendedAdBannerSlot
        entryId="banner_468x60"
        placementKey={placementKey}
        className={className}
      />
    );
  }

  const mobileEligible = canRenderEntry('banner_320x50', placementKey).allowed;
  if (mobileEligible) {
    return (
      <ExtendedAdBannerSlot
        entryId="banner_320x50"
        placementKey={placementKey}
        className={className}
      />
    );
  }

  if (viewportWidth >= 640 && canRenderEntry('banner_468x60', placementKey).allowed) {
    return (
      <ExtendedAdBannerSlot
        entryId="banner_468x60"
        placementKey={placementKey}
        className={className}
      />
    );
  }

  return null;
};

interface ExtendedSmartLinkCardProps {
  placementKey: ExtendedAdPlacementKey;
  className?: string;
}

/**
 * Independent, clearly labeled Sponsored Partner Card for Smart Link #2 (`smartlink_araplhn`).
 * Completely independent from Smart Link #1 (`asiafilm.org`) and Adsterra.
 *
 * Guarantees:
 *  - Renders NOTHING when disabled (default), emergency-disabled, or on protected routes/chat.
 *  - Never auto-redirects; opens strictly in a new tab ONLY on an intentional trusted user click.
 */
export const ExtendedSmartLinkCard: React.FC<ExtendedSmartLinkCardProps> = ({
  placementKey,
  className = '',
}) => {
  const { canRenderEntry, recordImpression, recordClick } = useAdNetworkExtension();
  const { dir } = useI18n();
  const [clickedHint, setClickedHint] = useState(false);
  const impressionRecordedRef = useRef(false);

  const eligibility = canRenderEntry('smartlink_araplhn', placementKey);
  const activeEntry = eligibility.allowed ? eligibility.entry : null;
  const targetUrl = activeEntry?.smartLinkUrl || '';

  useEffect(() => {
    if (activeEntry && targetUrl && !impressionRecordedRef.current) {
      impressionRecordedRef.current = true;
      recordImpression('smartlink_araplhn', placementKey);
    }
    if (!activeEntry) {
      impressionRecordedRef.current = false;
    }
  }, [activeEntry, targetUrl, recordImpression, placementKey]);

  if (!activeEntry || !targetUrl) {
    return null;
  }

  const isRtl = dir === 'rtl';
  const title = isRtl ? activeEntry.titleAr : activeEntry.titleEn;
  const description = isRtl ? activeEntry.descriptionAr : activeEntry.descriptionEn;
  const ctaLabel = isRtl ? activeEntry.ctaLabelAr : activeEntry.ctaLabelEn;

  const handlePartnerClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!e.isTrusted) {
      e.preventDefault();
      return;
    }
    const accepted = recordClick('smartlink_araplhn', placementKey);
    if (!accepted) {
      e.preventDefault();
      return;
    }
    setClickedHint(true);
  };

  return (
    <aside
      aria-label={isRtl ? 'رابط إعلاني مموّل (شريك خارجي)' : 'Sponsored Partner Promotion'}
      data-testid={`extended-smartlink-${placementKey}`}
      className={`w-full rounded-2xl glass-panel border border-cyan-400/20 bg-gradient-to-br from-[#081733]/95 via-[#071124]/95 to-[#061022]/95 p-4 sm:p-5 transition-colors hover:border-cyan-400/35 ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-cyan-500/15 border border-cyan-400/30 text-cyan-200">
              <Megaphone className="w-3 h-3 text-cyan-300 shrink-0" />
              <span>{isRtl ? 'إعلان مموّل · رابط ترويجي' : 'Sponsored · Promotional Link'}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>
                {isRtl ? 'رابط خارجي — يُفتح في تبويب جديد فقط عند نقرك' : 'External link — opens in new tab on click'}
              </span>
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
            href={targetUrl}
            target="_blank"
            rel="noopener noreferrer sponsored nofollow"
            onClick={handlePartnerClick}
            data-testid={`extended-smartlink-cta-${placementKey}`}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-sky-500 hover:from-cyan-400 hover:to-sky-400 text-slate-950 font-bold text-xs sm:text-sm shadow-[0_8px_24px_-10px_rgba(34,211,238,0.65)] transition-all whitespace-nowrap cursor-pointer"
          >
            <span>{ctaLabel}</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          </a>
          {clickedHint && (
            <span className="text-[10px] text-emerald-300">
              {isRtl ? 'تم فتح الرابط الترويجي في تبويب جديد' : 'Opened in a new tab'}
            </span>
          )}
        </div>
      </div>
    </aside>
  );
};
