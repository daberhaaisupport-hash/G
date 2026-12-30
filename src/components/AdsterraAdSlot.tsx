import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAdsterra } from '../context/AdsterraContext';
import { useI18n } from '../context/I18nContext';
import {
  buildSafeIframeBannerSrcDoc,
  validateAdsterraScriptUrl,
  validateContainerId,
  type AdUnitId,
} from '../utils/adsterraPolicy';

export type AdSlotVariant = 'responsive_banner' | 'banner_728x90' | 'banner_300x250' | 'native_banner';

interface AdsterraAdSlotProps {
  variant: AdSlotVariant;
  placementId: string;
  className?: string;
}

/**
 * Safe, deduplicated, responsive Adsterra ad placement component.
 * - Never renders on sensitive routes (login, register, OTP, pricing, payments, dashboard, admin, support, API center) or when Auth modal is open.
 * - Isolates 300x250 and 728x90 banners inside a sandboxed iframe (strict hex key + HTTPS allowlisted srcDoc) so atOptions cannot collide or access host React state.
 * - Deduplicates Native Banner script injection and collapses gracefully on script error.
 */
export const AdsterraAdSlot: React.FC<AdsterraAdSlotProps> = ({
  variant,
  placementId,
  className = '',
}) => {
  const {
    config,
    isCurrentRouteSensitive,
    viewportWidth,
    canRenderUnit,
    recordUnitImpression,
    reportAdEvent,
  } = useAdsterra();
  const { isRtl } = useI18n();
  const [failed, setFailed] = useState(false);
  const nativeContainerRef = useRef<HTMLDivElement | null>(null);
  const impressionRecordedRef = useRef(false);

  // Resolve responsive unit: 728x90 on desktop (>=768px), 300x250 on mobile (<768px)
  const resolvedUnitId: AdUnitId = useMemo(() => {
    if (variant === 'responsive_banner') {
      return viewportWidth >= 768 ? 'banner_728x90' : 'banner_300x250';
    }
    return variant;
  }, [variant, viewportWidth]);

  const eligibility = useMemo(
    () => canRenderUnit(resolvedUnitId),
    [canRenderUnit, resolvedUnitId]
  );

  const unit = config?.units[resolvedUnitId] ?? null;

  // Reset failure state if unit switches (e.g. viewport resize desktop <-> mobile)
  useEffect(() => {
    setFailed(false);
    impressionRecordedRef.current = false;
  }, [resolvedUnitId]);

  const iframeSrcDoc = useMemo(() => {
    if (!unit || unit.format !== 'iframe_banner' || !eligibility.allowed) return null;
    return buildSafeIframeBannerSrcDoc(unit);
  }, [unit, eligibility.allowed]);

  // Native Banner safe script injection + deduplication + error monitoring
  useEffect(() => {
    if (
      !unit ||
      unit.format !== 'native' ||
      !eligibility.allowed ||
      isCurrentRouteSensitive ||
      failed
    ) {
      return;
    }

    const srcCheck = validateAdsterraScriptUrl(unit.scriptSrc);
    const idCheck = validateContainerId(unit.containerId);
    if (!srcCheck.valid || !srcCheck.normalized || !idCheck.valid || !idCheck.normalized) {
      setFailed(true);
      return;
    }

    const hostEl = nativeContainerRef.current;
    if (!hostEl) return;

    // Deduplicate: Adsterra native script binds to the single container ID on the page
    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[data-adsterra-native-src="${srcCheck.normalized}"]`
    );
    if (existingScript) {
      if (!impressionRecordedRef.current) {
        impressionRecordedRef.current = true;
        recordUnitImpression('native_banner');
      }
      return;
    }

    const script = document.createElement('script');
    script.async = true;
    script.setAttribute('fetchpriority', 'high');
    script.setAttribute('data-cfasync', 'false');
    script.setAttribute('data-adsterra-native-src', srcCheck.normalized);
    script.src = srcCheck.normalized;

    script.onload = () => {
      if (!impressionRecordedRef.current) {
        impressionRecordedRef.current = true;
        recordUnitImpression('native_banner');
      }
    };
    script.onerror = () => {
      setFailed(true);
      reportAdEvent('load_error', 'native_banner', `Native banner script blocked or failed at ${placementId}`);
    };

    hostEl.appendChild(script);
  }, [unit, eligibility.allowed, isCurrentRouteSensitive, failed, placementId, recordUnitImpression, reportAdEvent]);

  // Hard guard: render nothing on sensitive routes, disabled state, missing config, or load failure
  if (isCurrentRouteSensitive || !unit || !eligibility.allowed || failed) {
    return null;
  }

  const labelText = isRtl ? 'إعلان مُموّل' : 'Sponsored';

  if (unit.format === 'iframe_banner') {
    if (!iframeSrcDoc) return null;
    const width = unit.width || 300;
    const height = unit.height || 250;

    return (
      <aside
        aria-label={labelText}
        data-testid={`adsterra-slot-${placementId}`}
        data-ad-unit={unit.id}
        className={`w-full max-w-full flex flex-col items-center justify-center my-4 px-2 ${className}`}
      >
        <div className="w-full max-w-full flex flex-col items-center">
          <span className="text-[10px] tracking-wider uppercase text-slate-500/80 mb-1 select-none">
            {labelText}
          </span>
          <div
            className="rounded-xl border border-white/[0.07] bg-[#090E1E]/65 overflow-hidden flex items-center justify-center max-w-full"
            style={{ width: `min(100%, ${width}px)`, height: `${height}px` }}
          >
            <iframe
              title={unit.nameEn}
              srcDoc={iframeSrcDoc}
              width={width}
              height={height}
              loading="lazy"
              scrolling="no"
              referrerPolicy="strict-origin-when-cross-origin"
              sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
              onLoad={() => {
                if (!impressionRecordedRef.current) {
                  impressionRecordedRef.current = true;
                  recordUnitImpression(unit.id);
                }
              }}
              className="border-0 block max-w-full bg-transparent"
              style={{
                width: `${width}px`,
                height: `${height}px`,
                colorScheme: 'dark',
                backgroundColor: 'transparent',
              }}
            />
          </div>
        </div>
      </aside>
    );
  }

  if (unit.format === 'native') {
    const idCheck = validateContainerId(unit.containerId);
    if (!idCheck.valid || !idCheck.normalized) return null;

    return (
      <aside
        aria-label={labelText}
        data-testid={`adsterra-slot-${placementId}`}
        data-ad-unit="native_banner"
        className={`w-full max-w-5xl mx-auto my-5 px-3 sm:px-4 ${className}`}
      >
        <div className="rounded-2xl border border-white/[0.07] bg-[#090E1E]/65 px-3.5 py-3 overflow-hidden">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] tracking-wider uppercase text-slate-500 select-none">
              {labelText}
            </span>
          </div>
          <div ref={nativeContainerRef} className="w-full min-h-[84px] overflow-hidden">
            <div id={idCheck.normalized} />
          </div>
        </div>
      </aside>
    );
  }

  return null;
};
