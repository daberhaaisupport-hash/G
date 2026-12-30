/**
 * DABERHA AI — Centralized 360° Visual Design System Tokens & Presets
 * Deep Midnight Navy + Calm Cobalt & Cyan Blue Premium Identity
 * Compatible with Dark (default), Light, GTA VI, and Android TV Lite Graphics modes.
 */

export const DABERHA_TOKENS = {
  palette: {
    canvasDeep: '#050A18',
    canvasMid: '#071124',
    sidebarBg: '#060D1E',
    surfaceGlass: 'rgba(10, 20, 42, 0.78)',
    surfaceElevated: 'rgba(13, 25, 52, 0.86)',
    borderSubtle: 'rgba(56, 189, 248, 0.14)',
    borderActive: 'rgba(56, 189, 248, 0.45)',
    cyanPrimary: '#0EA5E9',
    cyanGlow: '#38BDF8',
    cyanBright: '#22D3EE',
    goldAccent: '#F59E0B',
    goldSoft: '#FCD34D',
    textPrimary: '#F8FAFC',
    textSecondary: '#CBD5E1',
    textMuted: '#94A3B8',
  },
  radii: {
    card: 'rounded-2xl',
    panel: 'rounded-3xl',
    button: 'rounded-xl',
    chip: 'rounded-xl',
    input: 'rounded-2xl',
  },
  spacing: {
    pageContainer: 'max-w-[1340px] mx-auto px-4 sm:px-6 lg:px-8',
    sectionGap: 'space-y-8 sm:space-y-10',
    cardPadding: 'p-5 sm:p-6',
  },
} as const;

export type QuickToolTint = 'teal' | 'indigo' | 'blue' | 'emerald' | 'violet';

export const QUICK_TOOL_TINT_STYLES: Record<
  QuickToolTint,
  {
    card: string;
    iconBg: string;
    iconColor: string;
    arrowBg: string;
    glowBorder: string;
  }
> = {
  teal: {
    card: 'bg-gradient-to-br from-[#0A2535]/90 via-[#091B2C]/88 to-[#071324]/92 border-cyan-400/25 hover:border-cyan-300/60 hover:shadow-[0_14px_34px_-14px_rgba(34,211,238,0.42)]',
    iconBg: 'bg-cyan-400/15 border border-cyan-300/30',
    iconColor: 'text-cyan-300',
    arrowBg: 'bg-cyan-400/20 text-cyan-200 group-hover:bg-cyan-400 group-hover:text-slate-950',
    glowBorder: 'from-cyan-400/20 via-transparent to-transparent',
  },
  indigo: {
    card: 'bg-gradient-to-br from-[#131942]/90 via-[#0D1433]/88 to-[#081024]/92 border-indigo-400/25 hover:border-indigo-300/60 hover:shadow-[0_14px_34px_-14px_rgba(129,140,248,0.42)]',
    iconBg: 'bg-indigo-400/15 border border-indigo-300/30',
    iconColor: 'text-indigo-300',
    arrowBg: 'bg-indigo-400/20 text-indigo-200 group-hover:bg-indigo-400 group-hover:text-slate-950',
    glowBorder: 'from-indigo-400/20 via-transparent to-transparent',
  },
  blue: {
    card: 'bg-gradient-to-br from-[#0A2245]/90 via-[#081934]/88 to-[#071126]/92 border-sky-400/25 hover:border-sky-300/60 hover:shadow-[0_14px_34px_-14px_rgba(56,189,248,0.44)]',
    iconBg: 'bg-sky-400/15 border border-sky-300/30',
    iconColor: 'text-sky-300',
    arrowBg: 'bg-sky-400/20 text-sky-200 group-hover:bg-sky-400 group-hover:text-slate-950',
    glowBorder: 'from-sky-400/20 via-transparent to-transparent',
  },
  emerald: {
    card: 'bg-gradient-to-br from-[#082A30]/90 via-[#071E27]/88 to-[#061420]/92 border-emerald-400/25 hover:border-emerald-300/60 hover:shadow-[0_14px_34px_-14px_rgba(52,211,153,0.38)]',
    iconBg: 'bg-emerald-400/15 border border-emerald-300/30',
    iconColor: 'text-emerald-300',
    arrowBg: 'bg-emerald-400/20 text-emerald-200 group-hover:bg-emerald-400 group-hover:text-slate-950',
    glowBorder: 'from-emerald-400/20 via-transparent to-transparent',
  },
  violet: {
    card: 'bg-gradient-to-br from-[#1C1540]/90 via-[#131032]/88 to-[#0B0F24]/92 border-violet-400/25 hover:border-violet-300/60 hover:shadow-[0_14px_34px_-14px_rgba(167,139,250,0.4)]',
    iconBg: 'bg-violet-400/15 border border-violet-300/30',
    iconColor: 'text-violet-300',
    arrowBg: 'bg-violet-400/20 text-violet-200 group-hover:bg-violet-400 group-hover:text-slate-950',
    glowBorder: 'from-violet-400/20 via-transparent to-transparent',
  },
};

export type DaberhaStatusTone = 'live' | 'ready' | 'premium' | 'beta' | 'offline' | 'neutral';

export const STATUS_TONE_CLASSES: Record<DaberhaStatusTone, string> = {
  live: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
  ready: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
  premium: 'bg-amber-500/15 text-amber-300 border-amber-400/35',
  beta: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30',
  offline: 'bg-rose-500/15 text-rose-300 border-rose-400/30',
  neutral: 'bg-slate-500/15 text-slate-300 border-slate-400/25',
};

/**
 * Maps internal intelligence mode IDs to clean, user-facing DABERHA AI labels.
 * Never exposes internal upstream vendor/provider names.
 */
export function formatBrandedModelTier(modeId?: string | null): {
  id: 'fast' | 'smart' | 'pro' | 'ultra';
  label: string;
} {
  const raw = String(modeId || '').toLowerCase();
  if (raw.includes('ultra') || raw.includes('elite') || raw.includes('deep')) {
    return { id: 'ultra', label: 'DABERHA Ultra' };
  }
  if (raw.includes('pro') || raw.includes('max') || raw.includes('code')) {
    return { id: 'pro', label: 'DABERHA Pro' };
  }
  if (raw.includes('fast') || raw.includes('flash') || raw.includes('lite') || raw.includes('mini')) {
    return { id: 'fast', label: 'DABERHA Fast' };
  }
  return { id: 'smart', label: 'DABERHA Smart' };
}
