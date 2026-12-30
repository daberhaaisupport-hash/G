import { useMemo } from 'react';
import { useWinterHoliday } from '../context/WinterHolidayContext';

interface SnowflakeSpec {
  id: number;
  leftPct: number;
  sizePx: number;
  durationSec: number;
  delaySec: number;
  driftPx: number;
  opacity: number;
  isStar: boolean;
}

const FAIRY_BULB_COLORS = [
  { fill: '#FDE68A', glow: 'rgba(253, 230, 138, 0.72)' }, // Champagne warm gold
  { fill: '#7DD3FC', glow: 'rgba(125, 211, 252, 0.72)' }, // Frosty ice blue
  { fill: '#FBBF24', glow: 'rgba(251, 191, 36, 0.68)' },  // Festive amber gold
  { fill: '#E0F2FE', glow: 'rgba(224, 242, 254, 0.75)' }, // Crisp snow white
  { fill: '#FDA4AF', glow: 'rgba(253, 164, 175, 0.62)' }, // Soft ruby accent
];

function buildDeterministicSnowflakes(count: number): SnowflakeSpec[] {
  const items: SnowflakeSpec[] = [];
  for (let i = 0; i < count; i += 1) {
    // Golden-ratio quasirandom spread for even, natural visual distribution
    const leftPct = Math.round((((i * 38.1966) % 96) + 2) * 10) / 10;
    const isStar = i % 4 === 0;
    const sizePx = isStar ? 8 + (i % 4) : 2.6 + (i % 3) * 1.1;
    const durationSec = 13 + (i % 7) * 2.4;
    const delaySec = -((i * 1.93) % durationSec);
    const driftPx = (i % 2 === 0 ? 1 : -1) * (14 + (i % 5) * 7);
    const opacity = isStar ? 0.34 + (i % 3) * 0.08 : 0.24 + (i % 4) * 0.07;

    items.push({
      id: i,
      leftPct,
      sizePx,
      durationSec,
      delaySec,
      driftPx,
      opacity,
      isStar,
    });
  }
  return items;
}

/**
 * Miniature elegant frosted Christmas tree silhouette SVG.
 * Strictly decorative (aria-hidden), lightweight inline SVG.
 */
function FrostedPineCluster({ flipped = false }: { flipped?: boolean }) {
  return (
    <svg
      width="116"
      height="86"
      viewBox="0 0 116 86"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={flipped ? '-scale-x-100 opacity-50' : 'opacity-50'}
    >
      <defs>
        <linearGradient id={flipped ? 'pineGradR' : 'pineGradL'} x1="0" y1="0" x2="0" y2="86" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E3A5F" stopOpacity="0.88" />
          <stop offset="55%" stopColor="#0F2942" stopOpacity="0.82" />
          <stop offset="100%" stopColor="#071526" stopOpacity="0.35" />
        </linearGradient>
        <linearGradient id={flipped ? 'pineSnowR' : 'pineSnowL'} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#E0F2FE" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#7DD3FC" stopOpacity="0.08" />
        </linearGradient>
      </defs>

      {/* Primary taller frosted spruce */}
      <path
        d="M36 10L51 34H43L56 56H47L61 82H11L25 56H16L29 34H21L36 10Z"
        fill={`url(#${flipped ? 'pineGradR' : 'pineGradL'})`}
        stroke="#7DD3FC"
        strokeOpacity="0.22"
        strokeWidth="0.9"
      />
      {/* Snow dusting on primary spruce */}
      <path
        d="M36 10L44 23C40 24.5 32 24.5 28 23L36 10Z"
        fill={`url(#${flipped ? 'pineSnowR' : 'pineSnowL'})`}
      />
      {/* Warm star topper */}
      <path
        d="M36 3.5L37.4 7.1L41.2 7.4L38.3 9.8L39.2 13.5L36 11.5L32.8 13.5L33.7 9.8L30.8 7.4L34.6 7.1L36 3.5Z"
        fill="#FDE68A"
        fillOpacity="0.9"
      />
      {/* Tiny ornament lights on primary tree */}
      <circle cx="31" cy="39" r="1.7" fill="#FDE68A" className="winter-fairy-twinkle-a" />
      <circle cx="42" cy="49" r="1.6" fill="#7DD3FC" className="winter-fairy-twinkle-b" />
      <circle cx="28" cy="61" r="1.8" fill="#FDA4AF" className="winter-fairy-twinkle-c" />
      <circle cx="44" cy="68" r="1.6" fill="#FBBF24" className="winter-fairy-twinkle-a" />

      {/* Companion smaller spruce */}
      <path
        d="M84 30L95 49H89L100 68H93L104 84H64L75 68H68L79 49H73L84 30Z"
        fill={`url(#${flipped ? 'pineGradR' : 'pineGradL'})`}
        stroke="#7DD3FC"
        strokeOpacity="0.18"
        strokeWidth="0.8"
      />
      <path
        d="M84 30L90 40C87 41 81 41 78 40L84 30Z"
        fill={`url(#${flipped ? 'pineSnowR' : 'pineSnowL'})`}
      />
      <circle cx="84" cy="27.5" r="2" fill="#FDE68A" fillOpacity="0.85" />
      <circle cx="80" cy="54" r="1.4" fill="#FDE68A" className="winter-fairy-twinkle-b" />
      <circle cx="89" cy="64" r="1.5" fill="#7DD3FC" className="winter-fairy-twinkle-c" />
      <circle cx="77" cy="74" r="1.4" fill="#FBBF24" className="winter-fairy-twinkle-a" />
    </svg>
  );
}

/**
 * Balanced miniature frosted Christmas trees anchored softly at both corners
 * of the main content stage (so neither side is obscured by the sidebar).
 */
export function WinterHolidayCornerTrees() {
  const { isHolidayActive } = useWinterHoliday();
  if (!isHolidayActive) return null;

  return (
    <div
      aria-hidden="true"
      data-testid="winter-holiday-trees"
      className="pointer-events-none select-none sticky bottom-0 inset-x-0 z-10 h-0 overflow-visible hidden md:flex items-end justify-between px-4"
    >
      <div className="-translate-y-full">
        <FrostedPineCluster />
      </div>
      <div className="-translate-y-full">
        <FrostedPineCluster flipped />
      </div>
    </div>
  );
}

/**
 * Global seasonal visual atmosphere for Christmas & New Year 2026–2027.
 * Strictly pointer-events: none, GPU-composited, auto-unmounts after 2027-01-04 23:59:59 Asia/Baghdad.
 */
export function WinterHolidayAtmosphere() {
  const { isHolidayActive, snowflakeCount, prefersReducedMotion } = useWinterHoliday();

  const snowflakes = useMemo(
    () => buildDeterministicSnowflakes(snowflakeCount),
    [snowflakeCount]
  );

  if (!isHolidayActive) return null;

  return (
    <>
      {/* 1. Ultra-slim top festive fairy lights strand hugging the top 12px browser edge */}
      <div
        aria-hidden="true"
        data-testid="winter-holiday-lights"
        className="winter-holiday-lights fixed top-0 inset-x-0 z-40 h-3 pointer-events-none select-none overflow-hidden opacity-85"
      >
        <svg
          className="w-full h-3"
          viewBox="0 0 1200 12"
          preserveAspectRatio="none"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M0 1 Q100 6 200 2 T400 2 T600 2 T800 2 T1000 2 T1200 1"
            stroke="rgba(186, 230, 253, 0.22)"
            strokeWidth="0.9"
          />
          {Array.from({ length: 20 }).map((_, idx) => {
            const cx = 26 + idx * 60;
            const waveOffset = idx % 2 === 0 ? 5.2 : 3.2;
            const color = FAIRY_BULB_COLORS[idx % FAIRY_BULB_COLORS.length];
            const twinkleClass =
              idx % 3 === 0
                ? 'winter-fairy-twinkle-a'
                : idx % 3 === 1
                  ? 'winter-fairy-twinkle-b'
                  : 'winter-fairy-twinkle-c';
            return (
              <g key={idx} className={prefersReducedMotion ? undefined : twinkleClass}>
                <circle cx={cx} cy={waveOffset} r="3.6" fill={color.glow} opacity="0.32" />
                <circle cx={cx} cy={waveOffset} r="1.75" fill={color.fill} />
              </g>
            );
          })}
        </svg>
      </div>

      {/* 2. Gentle GPU-composited snowfall overlay across all pages */}
      {snowflakes.length > 0 && (
        <div
          aria-hidden="true"
          data-testid="winter-holiday-snow"
          className="winter-snow-layer fixed inset-0 z-20 pointer-events-none select-none overflow-hidden"
        >
          {snowflakes.map((flake) => (
            <span
              key={flake.id}
              className={flake.isStar ? 'winter-snowflake winter-snowflake-star' : 'winter-snowflake'}
              style={
                {
                  left: `${flake.leftPct}%`,
                  width: `${flake.sizePx}px`,
                  height: `${flake.sizePx}px`,
                  opacity: flake.opacity,
                  animationDuration: `${flake.durationSec}s`,
                  animationDelay: `${flake.delaySec}s`,
                  '--snow-drift': `${flake.driftPx}px`,
                } as React.CSSProperties
              }
            >
              {flake.isStar ? '❄' : null}
            </span>
          ))}
        </div>
      )}
    </>
  );
}
