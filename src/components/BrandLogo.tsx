import { useId } from 'react';
import { useWinterHoliday } from '../context/WinterHolidayContext';

interface BrandLogoProps {
  size?: number;
  showWordmark?: boolean;
  animated?: boolean;
  processing?: boolean;
  className?: string;
}

export function BrandLogo({
  size = 30,
  showWordmark = true,
  animated = false,
  processing = false,
  className = '',
}: BrandLogoProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `daberha-grad-${uid}`;
  const sheenId = `daberha-sheen-${uid}`;
  const bgId = `daberha-bg-${uid}`;
  const hatRedId = `daberha-hat-red-${uid}`;
  const { isHolidayActive } = useWinterHoliday();

  const hatWidth = Math.max(16, Math.round(size * 0.72));
  const hatHeight = Math.max(12, Math.round(size * 0.56));

  return (
    <span
      className={`daberha-logo-mark group relative inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none ${
        animated ? 'daberha-logo-entrance' : ''
      } ${isHolidayActive ? 'winter-logo-festive' : ''} ${className}`}
    >
      <span className="relative inline-flex items-center justify-center shrink-0">
        {isHolidayActive && (
          <svg
            width={hatWidth}
            height={hatHeight}
            viewBox="0 0 32 24"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            data-testid="brand-logo-santa-hat"
            className="winter-santa-hat pointer-events-none select-none absolute z-20"
            style={{
              top: `${-Math.round(hatHeight * 0.52)}px`,
              insetInlineStart: `${-Math.round(hatWidth * 0.14)}px`,
            }}
          >
            <defs>
              <linearGradient id={hatRedId} x1="4" y1="3" x2="26" y2="18" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#EF4444" />
                <stop offset="55%" stopColor="#DC2626" />
                <stop offset="100%" stopColor="#991B1B" />
              </linearGradient>
            </defs>
            {/* Classic curved festive Santa cap */}
            <path
              d="M4.5 17.5C6.2 9.4 13.4 4.2 21.5 5.4C24.8 5.9 27.3 8.1 28.4 11.1C25.5 9.8 22.8 10.2 20.6 12.1C18.5 14 17.6 16 17.3 17.5H4.5Z"
              fill={`url(#${hatRedId})`}
              stroke="#FCA5A5"
              strokeOpacity="0.35"
              strokeWidth="0.6"
            />
            {/* Soft snow-white trim band */}
            <rect
              x="2.8"
              y="16.2"
              width="16.4"
              height="4.4"
              rx="2.2"
              fill="#F8FAFC"
              stroke="#BAE6FD"
              strokeWidth="0.6"
            />
            {/* Fluffy pom-pom */}
            <circle cx="28.3" cy="11.8" r="2.7" fill="#FFFFFF" stroke="#BAE6FD" strokeWidth="0.6" />
          </svg>
        )}

        <svg
          width={size}
          height={size}
          viewBox="0 0 44 44"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          data-processing={processing ? 'true' : undefined}
          className={`shrink-0 daberha-logo-svg transition-transform duration-300 ease-out group-hover:scale-[1.04] ${
            processing ? 'daberha-logo-processing' : ''
          }`}
        >
          <defs>
            <linearGradient id={gradId} x1="5" y1="5" x2="39" y2="39" gradientUnits="userSpaceOnUse">
              <stop offset="0%" style={{ stopColor: 'var(--brand-accent-1, #38BDF8)' }} />
              <stop offset="52%" style={{ stopColor: 'var(--brand-accent-mid, #6366F1)' }} />
              <stop offset="100%" style={{ stopColor: 'var(--brand-accent-2, #8B5CF6)' }} />
            </linearGradient>
            <linearGradient id={sheenId} x1="6" y1="2" x2="36" y2="24" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={bgId} x1="4" y1="4" x2="40" y2="40" gradientUnits="userSpaceOnUse">
              <stop offset="0%" style={{ stopColor: 'var(--brand-mark-bg-1, #11182C)' }} />
              <stop offset="100%" style={{ stopColor: 'var(--brand-mark-bg-2, #070B16)' }} />
            </linearGradient>
          </defs>

          {/* Outer luxury chamfered tile */}
          <rect
            x="2"
            y="2"
            width="40"
            height="40"
            rx="11.5"
            fill={`url(#${bgId})`}
            stroke={`url(#${gradId})`}
            strokeWidth="1.65"
          />
          {/* Specular top glass edge */}
          <rect
            x="3.5"
            y="3.5"
            width="37"
            height="19"
            rx="10"
            fill={`url(#${sheenId})`}
          />

          {/* Geometric Arabic-inspired neural diamond prism */}
          <path
            d="M22 9L33.5 22L22 35L10.5 22L22 9Z"
            stroke={`url(#${gradId})`}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {/* Inner faceted crystal core */}
          <path
            d="M22 14.5L28.2 22L22 29.5L15.8 22L22 14.5Z"
            fill={`url(#${gradId})`}
            fillOpacity="0.9"
            className="daberha-logo-core"
          />
          <path
            d="M22 14.5L28.2 22L22 22V14.5Z"
            fill="#FFFFFF"
            fillOpacity="0.22"
            className="daberha-logo-core"
          />

          {/* Precision vertex nodes */}
          <circle
            cx="22"
            cy="9"
            r="2"
            className="daberha-logo-node-1"
            style={{ fill: 'var(--brand-accent-1, #38BDF8)' }}
          />
          <circle
            cx="33.5"
            cy="22"
            r="2"
            className="daberha-logo-node-2"
            style={{ fill: 'var(--brand-accent-2, #8B5CF6)' }}
          />
          <circle
            cx="10.5"
            cy="22"
            r="2"
            className="daberha-logo-node-3"
            style={{ fill: 'var(--brand-accent-1, #38BDF8)' }}
          />
        </svg>

        {isHolidayActive && (
          <span
            aria-hidden="true"
            data-testid="brand-logo-snow-shimmer"
            className="winter-logo-snow-sweep pointer-events-none absolute inset-0 rounded-[28%] overflow-hidden"
          />
        )}
      </span>

      {showWordmark && (
        <span className="relative font-display text-[17px] font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 inline-flex items-baseline gap-1 overflow-hidden">
          <span>دبّرها</span>
          <span className="neon-text-gradient font-extrabold tracking-wide">AI</span>
          {isHolidayActive && (
            <span
              aria-hidden="true"
              className="winter-wordmark-shimmer pointer-events-none absolute inset-0"
            />
          )}
        </span>
      )}
    </span>
  );
}

interface DaberhaLoaderProps {
  label?: string;
  compact?: boolean;
}

export function DaberhaLoader({
  label = 'جارٍ تجهيز مساحة DABERHA AI...',
  compact = false,
}: DaberhaLoaderProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center gap-3.5 text-slate-300 ${
        compact ? 'py-6' : 'min-h-[380px] py-12'
      }`}
    >
      <div className="relative flex items-center justify-center">
        <span
          aria-hidden="true"
          className="daberha-loader-ring absolute w-16 h-16 rounded-2xl border border-sky-400/35"
        />
        <div className="daberha-loader-core">
          <BrandLogo size={42} showWordmark={false} processing />
        </div>
      </div>
      <div className="flex flex-col items-center gap-2">
        <span className="text-sm font-medium text-slate-200">{label}</span>
        <div className="w-28 h-[2px] rounded-full bg-white/10 overflow-hidden">
          <div className="daberha-loader-bar h-full w-1/2 rounded-full bg-gradient-to-r from-sky-400 via-indigo-400 to-violet-500" />
        </div>
      </div>
    </div>
  );
}
