import type { ReactNode } from 'react';
import { ArrowLeft, Star } from 'lucide-react';
import {
  QUICK_TOOL_TINT_STYLES,
  STATUS_TONE_CLASSES,
  type DaberhaStatusTone,
  type QuickToolTint,
} from '../../design/designSystem';

interface DaberhaPageHeaderProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  eyebrow?: string;
  actions?: ReactNode;
  className?: string;
}

export function DaberhaPageHeader({
  title,
  subtitle,
  icon,
  eyebrow,
  actions,
  className = '',
}: DaberhaPageHeaderProps) {
  return (
    <div
      className={`flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-sky-400/12 ${className}`}
    >
      <div className="space-y-2 min-w-0">
        {eyebrow && (
          <div className="text-[11px] font-bold tracking-wider uppercase text-sky-300/90">
            {eyebrow}
          </div>
        )}
        <div className="flex items-center gap-3">
          {icon && (
            <div className="w-11 h-11 rounded-2xl bg-sky-500/14 border border-sky-400/25 flex items-center justify-center text-sky-300 shrink-0 shadow-[0_0_24px_-10px_rgba(56,189,248,0.5)]">
              {icon}
            </div>
          )}
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            {title}
          </h1>
        </div>
        {subtitle && (
          <p className="text-sm text-slate-300/90 max-w-2xl leading-relaxed">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex items-center flex-wrap gap-2.5 shrink-0">{actions}</div>}
    </div>
  );
}

interface DaberhaCardProps {
  children: ReactNode;
  className?: string;
  interactive?: boolean;
  onClick?: () => void;
}

export function DaberhaCard({
  children,
  className = '',
  interactive = false,
  onClick,
}: DaberhaCardProps) {
  const base = `glass-card rounded-2xl border border-sky-400/14 ${
    interactive ? 'neon-card-hover cursor-pointer' : ''
  } ${className}`;

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`${base} text-start w-full`}>
        {children}
      </button>
    );
  }
  return <div className={base}>{children}</div>;
}

interface DaberhaStatusTagProps {
  label: string;
  tone?: DaberhaStatusTone;
  dot?: boolean;
  className?: string;
}

export function DaberhaStatusTag({
  label,
  tone = 'ready',
  dot = false,
  className = '',
}: DaberhaStatusTagProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold ${STATUS_TONE_CLASSES[tone]} ${className}`}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={`w-1.5 h-1.5 rounded-full ${
            tone === 'live'
              ? 'bg-emerald-400'
              : tone === 'offline'
                ? 'bg-rose-400'
                : tone === 'premium'
                  ? 'bg-amber-400'
                  : 'bg-sky-400'
          }`}
        />
      )}
      <span>{label}</span>
    </span>
  );
}

interface DaberhaEmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}

export function DaberhaEmptyState({
  icon,
  title,
  description,
  action,
}: DaberhaEmptyStateProps) {
  return (
    <div className="glass-panel rounded-3xl border border-sky-400/15 px-6 py-12 text-center flex flex-col items-center justify-center gap-4">
      <div className="w-14 h-14 rounded-2xl bg-sky-500/12 border border-sky-400/25 flex items-center justify-center text-sky-300">
        {icon}
      </div>
      <div className="space-y-1.5 max-w-md">
        <h3 className="font-display text-lg font-bold text-white">{title}</h3>
        <p className="text-sm text-slate-400 leading-relaxed">{description}</p>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

export function DaberhaSkeleton({ className = 'h-24 w-full' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`rounded-2xl bg-slate-800/45 border border-sky-400/10 animate-pulse ${className}`}
    />
  );
}

interface DaberhaToolCardProps {
  title: string;
  description: string;
  icon: ReactNode;
  tint: QuickToolTint;
  categoryLabel?: string;
  statusLabel?: string;
  statusTone?: DaberhaStatusTone;
  isFavorite?: boolean;
  favoriteAriaLabel?: string;
  onToggleFavorite?: () => void;
  onOpen: () => void;
  ctaLabel?: string;
  compact?: boolean;
}

export function DaberhaToolCard({
  title,
  description,
  icon,
  tint,
  categoryLabel,
  statusLabel,
  statusTone = 'ready',
  isFavorite = false,
  favoriteAriaLabel,
  onToggleFavorite,
  onOpen,
  ctaLabel,
  compact = false,
}: DaberhaToolCardProps) {
  const style = QUICK_TOOL_TINT_STYLES[tint];

  return (
    <div
      className={`group relative rounded-2xl border transition-all duration-200 overflow-hidden flex flex-col justify-between ${style.card} ${
        compact ? 'p-4 min-h-[132px]' : 'p-5 min-h-[196px]'
      }`}
    >
      {/* Subtle top specular highlight */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b ${style.glowBorder}`}
      />

      <div className="relative z-10 flex items-start justify-between gap-2">
        <div
          className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${style.iconBg} ${style.iconColor}`}
        >
          {icon}
        </div>
        <div className="flex items-center gap-1.5">
          {statusLabel && <DaberhaStatusTag label={statusLabel} tone={statusTone} />}
          {onToggleFavorite && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite();
              }}
              aria-label={favoriteAriaLabel || title}
              aria-pressed={isFavorite}
              className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                isFavorite
                  ? 'bg-amber-500/20 border-amber-400/45 text-amber-300'
                  : 'bg-slate-900/50 border-white/10 text-slate-400 hover:text-amber-300 hover:border-amber-400/35'
              }`}
            >
              <Star className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
            </button>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onOpen}
        className="relative z-10 mt-3.5 text-start w-full flex-1 flex flex-col justify-between gap-3 cursor-pointer focus-visible:outline-none"
      >
        <div className="space-y-1">
          {categoryLabel && (
            <div className="text-[11px] font-semibold text-sky-300/80">{categoryLabel}</div>
          )}
          <h3 className="font-display text-base font-bold text-white leading-snug group-hover:text-sky-100 transition-colors">
            {title}
          </h3>
          {!compact && (
            <p className="text-xs text-slate-300/85 leading-relaxed line-clamp-2">{description}</p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-xs font-semibold text-slate-300 group-hover:text-white transition-colors truncate">
            {compact ? description : ctaLabel || ''}
          </span>
          <span
            aria-hidden="true"
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-all duration-200 ${style.arrowBg}`}
          >
            <ArrowLeft className="w-3.5 h-3.5 dir-flip" />
          </span>
        </div>
      </button>
    </div>
  );
}
