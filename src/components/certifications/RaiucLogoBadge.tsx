import React from 'react';

interface RaiucLogoBadgeProps {
  issuingOrgKey?: string;
  size?: 'sm' | 'md';
}

/**
 * Crisp inline vector mark faithfully reflecting the Responsible AI Use Campaign (RAIUC)
 * navy-and-emerald shield emblem, with a refined institutional seal fallback for future issuers.
 */
export function RaiucLogoBadge({ issuingOrgKey = 'raiuc', size = 'md' }: RaiucLogoBadgeProps) {
  const iconDims = size === 'sm' ? 'w-10 h-11' : 'w-12 h-14';

  if (issuingOrgKey !== 'raiuc') {
    return (
      <div className="inline-flex items-center gap-3 shrink-0">
        <svg
          viewBox="0 0 48 54"
          className={iconDims}
          role="img"
          aria-label="Institutional Certificate Emblem"
        >
          <path
            d="M24 3L43 9.5V24.5C43 37.5 34.8 46.7 24 51C13.2 46.7 5 37.5 5 24.5V9.5L24 3Z"
            fill="#132B55"
            stroke="#38BDF8"
            strokeWidth="2"
          />
          <circle cx="24" cy="23" r="9" fill="none" stroke="#E2E8F0" strokeWidth="2" />
          <path
            d="M19.5 23.5L22.5 26.5L29 19.5"
            fill="none"
            stroke="#34D399"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-3 shrink-0" dir="ltr">
      <svg
        viewBox="0 0 56 64"
        className={iconDims}
        role="img"
        aria-label="Responsible AI Use Campaign (RAIUC) Logo"
      >
        {/* Upper navy shield */}
        <path
          d="M28 3L50 10.5V29C50 43.2 40.8 54.4 28 60C15.2 54.4 6 43.2 6 29V10.5L28 3Z"
          fill="#122B56"
        />
        {/* Lower emerald sweep */}
        <path
          d="M10.5 39.5C15.8 48.2 21.6 54.4 28 57.5C35.8 53.5 42.6 46.2 46.8 36.2L26.2 48.5L10.5 39.5Z"
          fill="#0F7B47"
        />
        {/* Crisp white checkmark ribbon */}
        <path
          d="M14.5 36.5L24.5 45.2L44.5 26.8"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Stylized AI head icon inside upper shield */}
        <rect
          x="19"
          y="15.5"
          width="18"
          height="14"
          rx="4.5"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.3"
        />
        <circle cx="24.5" cy="22.5" r="1.8" fill="#FFFFFF" />
        <circle cx="31.5" cy="22.5" r="1.8" fill="#FFFFFF" />
        <path
          d="M24 12V15.5M28 11V15.5M32 12V15.5M15.5 20H19M15.5 24.5H19M37 20H40.5M37 24.5H40.5"
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      <div className="leading-tight text-left">
        <div className="font-display font-bold text-sm text-white tracking-tight">
          Responsible AI
        </div>
        <div className="font-display font-semibold text-xs text-emerald-400">
          Use Campaign
        </div>
      </div>
    </div>
  );
}
