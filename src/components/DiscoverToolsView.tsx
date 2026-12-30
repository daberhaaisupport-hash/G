import { useMemo, useState } from 'react';
import {
  BookOpen,
  Code2,
  Compass,
  FileText,
  Film,
  Image as ImageIcon,
  Languages,
  Layers,
  Lightbulb,
  Megaphone,
  MessageSquare,
  Search,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import { PLATFORM_TOOLS } from '../data/platformData';
import type { QuickToolTint } from '../design/designSystem';
import { useFavorites } from '../hooks/useFavorites';
import { getLocalizedToolDesc, getLocalizedToolName } from '../i18n/dictionaries';
import { getRedesignCopy } from '../i18n/redesignCopy';
import { useAdNetworkExtension } from '../context/AdNetworkExtensionContext';
import { filterTools } from '../utils/platformLogic';
import {
  ExtendedAdBannerSlot,
  ExtendedResponsiveBannerSlot,
  ExtendedSmartLinkCard,
} from './ExtendedAdPlacement';
import { SmartLinkPromoCard } from './SmartLinkPromoCard';
import type { AppRoute } from './Navbar';
import { DaberhaEmptyState, DaberhaPageHeader, DaberhaToolCard } from './ui/DesignPrimitives';

interface DiscoverToolsViewProps {
  onNavigate: (next: AppRoute) => void;
}

const TOOL_ICONS: Record<string, typeof MessageSquare> = {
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

const TOOL_TINTS: Record<string, QuickToolTint> = {
  chat: 'teal',
  images: 'violet',
  video: 'emerald',
  prompts: 'indigo',
  hardware: 'blue',
  code: 'blue',
  education: 'teal',
  content: 'violet',
  builder: 'indigo',
  translator: 'emerald',
  writing: 'indigo',
  ideas: 'teal',
};

export function DiscoverToolsView({ onNavigate }: DiscoverToolsViewProps) {
  const { toolConfigs } = useAuth();
  const { t, locale } = useI18n();
  const copy = getRedesignCopy(locale);
  const { isToolFavorite, toggleToolFavorite } = useFavorites();
  const { canRenderEntry } = useAdNetworkExtension();
  const showSidebarAd = canRenderEntry('banner_160x300', 'discover').allowed;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');

  const categories = useMemo(
    () => [
      { key: 'all', label: copy.discover.allCategories },
      { key: 'chat', label: t('home.catChat') },
      { key: 'creative', label: t('home.catCreative') },
      { key: 'technical', label: t('home.catTechnical') },
      { key: 'education', label: t('home.catEducation') },
      { key: 'business', label: t('home.catBusiness') },
    ],
    [copy.discover.allCategories, t]
  );

  const mergedTools = useMemo(() => {
    const configMap = new Map(toolConfigs.map((cfg) => [cfg.slug, cfg]));
    return PLATFORM_TOOLS.map((tool) => {
      const cfg = configMap.get(tool.slug);
      return {
        ...tool,
        isEnabled: cfg ? cfg.isEnabled : true,
        isFeatured: cfg ? cfg.isFeatured : tool.isFeatured,
        isNew: cfg ? cfg.isNew : tool.isNew,
      };
    });
  }, [toolConfigs]);

  const filteredTools = useMemo(
    () => filterTools(mergedTools, searchQuery, selectedCategory),
    [mergedTools, searchQuery, selectedCategory]
  );

  return (
    <main className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-7 sm:py-9 space-y-6">
      <DaberhaPageHeader
        eyebrow={copy.discover.eyebrow}
        title={copy.discover.title}
        subtitle={copy.discover.subtitle}
        icon={<Compass className="w-5 h-5" />}
      />

      {/* Search & Category Controls */}
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1 max-w-xl glass-panel rounded-xl neon-focus-ring">
          <Search className="w-4 h-4 text-sky-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="discover-tools-search" className="sr-only">
            {copy.discover.searchPlaceholder}
          </label>
          <input
            id="discover-tools-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={copy.discover.searchPlaceholder}
            className="w-full ps-10 pe-4 py-2.5 bg-transparent text-sm text-white placeholder:text-slate-400 focus:outline-none"
          />
        </div>

        <div
          role="tablist"
          aria-label={copy.discover.title}
          className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0"
        >
          {categories.map((cat) => (
            <button
              key={cat.key}
              type="button"
              role="tab"
              aria-selected={selectedCategory === cat.key}
              onClick={() => setSelectedCategory(cat.key)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap border transition-all cursor-pointer ${
                selectedCategory === cat.key
                  ? 'daberha-sidebar-item-active text-white'
                  : 'glass-panel text-slate-300 hover:text-white hover:border-sky-400/35'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tool Grid */}
      {filteredTools.length === 0 ? (
        <DaberhaEmptyState
          icon={<Search className="w-6 h-6" />}
          title={copy.discover.emptyTitle}
          description={copy.discover.emptyDesc}
          action={
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('all');
              }}
              className="px-4 py-2.5 rounded-xl neon-btn-primary text-xs font-bold cursor-pointer"
            >
              {copy.discover.resetFilters}
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredTools.map((tool) => {
            const Icon = TOOL_ICONS[tool.slug] || Sparkles;
            const fav = isToolFavorite(tool.slug);
            const cfg = toolConfigs.find((item) => item.slug === tool.slug);
            const toolEnabled = cfg ? cfg.isEnabled : true;
            const localizedName = getLocalizedToolName(tool.slug, t, tool.nameAr);
            const localizedDesc = getLocalizedToolDesc(tool.slug, t, tool.shortDescAr);
            return (
              <DaberhaToolCard
                key={tool.slug}
                title={localizedName}
                description={localizedDesc}
                icon={<Icon className="w-5 h-5" />}
                tint={TOOL_TINTS[tool.slug] || 'blue'}
                statusLabel={
                  toolEnabled ? copy.discover.activeStatus : copy.discover.maintenanceStatus
                }
                statusTone={toolEnabled ? 'live' : 'offline'}
                isFavorite={fav}
                favoriteAriaLabel={`${fav ? copy.discover.removeFromFavorites : copy.discover.addToFavorites} - ${localizedName}`}
                onToggleFavorite={() => toggleToolFavorite(tool.slug)}
                ctaLabel={copy.discover.openTool}
                onOpen={() => onNavigate({ page: 'tool', slug: tool.slug })}
              />
            );
          })}
        </div>
      )}

      {/* Optional 160x300 Desktop Sidebar Ad if admin explicitly enabled it on /discover */}
      {showSidebarAd && (
        <div className="hidden lg:flex justify-center">
          <ExtendedAdBannerSlot entryId="banner_160x300" placementKey="discover" />
        </div>
      )}

      {/* Extended Ad Network Responsive Banner (468x60 desktop / 320x50 mobile — disabled by default) */}
      <ExtendedResponsiveBannerSlot placementKey="discover" />

      {/* Independent Admin-Controlled Smart Link #1 Placement (Preserved) */}
      <SmartLinkPromoCard pageKey="discover" />

      {/* Independent Admin-Controlled Smart Link #2 Placement (Disabled by default) */}
      <ExtendedSmartLinkCard placementKey="discover" />
    </main>
  );
}
