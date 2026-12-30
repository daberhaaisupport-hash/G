import React from 'react';
import {
  ArrowRight,
  BookOpen,
  Code2,
  FileText,
  Film,
  FolderKanban,
  Image as ImageIcon,
  Languages,
  Layers,
  Lightbulb,
  Megaphone,
  MessageSquare,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { PLATFORM_TOOLS } from '../data/platformData';
import { getLocalizedToolDesc, getLocalizedToolName } from '../i18n/dictionaries';
import type { AppRoute } from './Navbar';

interface WorkspaceShellProps {
  activeSlug: string;
  onNavigate: (next: AppRoute) => void;
  children: React.ReactNode;
}

const ICONS: Record<string, typeof MessageSquare> = {
  chat: MessageSquare,
  images: ImageIcon,
  video: Film,
  prompts: Sparkles,
  hardware: Wrench,
  code: Code2,
  education: BookOpen,
  content: Megaphone,
  builder: Layers,
  translator: Languages,
  writing: FileText,
  ideas: Lightbulb,
};

export function WorkspaceShell({ activeSlug, onNavigate, children }: WorkspaceShellProps) {
  const { quota, toolConfigs } = useAuth();
  const { t } = useI18n();
  const configMap = new Map(toolConfigs.map((tc) => [tc.slug, tc]));

  const enabledTools = PLATFORM_TOOLS.filter((tool) => {
    const cfg = configMap.get(tool.slug);
    return cfg ? cfg.isEnabled : true;
  });

  const activeTool = PLATFORM_TOOLS.find((tool) => tool.slug === activeSlug) || PLATFORM_TOOLS[0];
  const activeToolName = getLocalizedToolName(activeTool.slug, t, activeTool.nameAr);
  const activeToolDesc = getLocalizedToolDesc(activeTool.slug, t, activeTool.shortDescAr);

  const isChatView = activeSlug === 'chat';

  return (
    <div
      className={`max-w-[1440px] mx-auto px-3.5 sm:px-6 ${
        isChatView ? 'py-3 sm:py-4' : 'py-5 sm:py-6'
      } flex flex-col gap-4 min-h-[calc(100vh-3.5rem)]`}
    >
      {/* Compact Horizontal Tool Switcher Strip (eliminates double-sidebar next to AppSidebar) */}
      <div className="flex items-center justify-between gap-3">
        <div
          role="navigation"
          aria-label={t('workspace.studiosTitle')}
          className="flex items-center gap-1.5 overflow-x-auto pb-1 flex-1 min-w-0"
        >
          {enabledTools.map((tool) => {
            const Icon = ICONS[tool.slug] || Sparkles;
            const isActive = tool.slug === activeSlug;
            return (
              <button
                key={tool.slug}
                type="button"
                onClick={() => onNavigate({ page: 'tool', slug: tool.slug })}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 border transition-all cursor-pointer ${
                  isActive
                    ? 'daberha-sidebar-item-active text-white font-semibold'
                    : 'bg-[#09152E]/70 border-sky-400/14 text-slate-300 hover:text-white hover:border-sky-400/35'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-sky-300' : 'text-slate-400'}`} />
                <span>{getLocalizedToolName(tool.slug, t, tool.nameAr)}</span>
              </button>
            );
          })}
        </div>

        {quota && (
          <button
            type="button"
            onClick={() => onNavigate({ page: 'pricing' })}
            className="hidden xl:inline-flex items-center gap-2 px-3 py-1.5 rounded-xl glass-panel text-xs shrink-0 hover:border-sky-400/40 transition-colors cursor-pointer"
          >
            <span className="text-sky-300 font-semibold">{quota.planNameAr}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="font-mono text-slate-200 tabular-nums">
              {quota.remainingToday}/{quota.dailyLimit}
            </span>
          </button>
        )}
      </div>

      {/* Main Spacious Tool Viewport */}
      <main className="flex-1 min-w-0">
        {!isChatView && (
          <div className="mb-5 pb-4 border-b border-sky-400/15 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mb-1.5">
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'home' })}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-200 hover:text-sky-300 transition-colors cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5 dir-flip" />
                  <span>{t('nav.backHome')}</span>
                </button>
                <span aria-hidden="true">/</span>
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'discover' })}
                  className="hover:text-sky-300 transition-colors cursor-pointer"
                >
                  {t('workspace.toolsCrumb')}
                </button>
                <span aria-hidden="true">/</span>
                <span className="text-sky-300">{activeToolName}</span>
              </div>
              <h1 className="font-display text-2xl font-bold text-white">{activeToolName}</h1>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-xs sm:text-sm text-slate-300/80 max-w-md">{activeToolDesc}</p>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'project-master' })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/15 border border-sky-400/35 text-xs font-semibold text-sky-200 hover:text-white cursor-pointer"
              >
                <FolderKanban className="w-3.5 h-3.5" />
                <span>PROJECT MASTER</span>
              </button>
            </div>
          </div>
        )}

        {children}
      </main>
    </div>
  );
}
