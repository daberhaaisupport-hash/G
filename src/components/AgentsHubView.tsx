import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Code2,
  FolderKanban,
  Globe,
  Mic,
  Sparkles,
  Users,
  Wand2,
  Workflow,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../context/I18nContext';
import type { QuickToolTint } from '../design/designSystem';
import { useFavorites } from '../hooks/useFavorites';
import { getRedesignCopy } from '../i18n/redesignCopy';
import { parseJsonResponse } from '../utils/safeJson';
import type { AppRoute } from './Navbar';
import { DaberhaPageHeader, DaberhaToolCard } from './ui/DesignPrimitives';

interface AgentsHubViewProps {
  onNavigate: (next: AppRoute) => void;
}

interface AgentDirectoryEntry {
  id: string;
  section: string;
  tint: QuickToolTint;
  icon: typeof Bot;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
  tagAr: string;
  tagEn: string;
}

export const DABERHA_AGENTS_CATALOG: AgentDirectoryEntry[] = [
  {
    id: 'super-agent',
    section: 'super-agent',
    tint: 'teal',
    icon: Bot,
    titleAr: 'الوكيل الفائق (Super Agent)',
    titleEn: 'Super Agent',
    descAr: 'يحلل الطلبات المعقدة، يضع خطة عمل مرحلية، وينفذ التحليل والكتابة بدقة عالية.',
    descEn: 'Breaks down complex objectives, creates multi-step plans, and executes them accurately.',
    tagAr: 'تنفيذ شامل',
    tagEn: 'Autonomous',
  },
  {
    id: 'multi-agent',
    section: 'multi-agent',
    tint: 'indigo',
    icon: Users,
    titleAr: 'فريق الوكلاء المتعددين',
    titleEn: 'Multi-Agent Crew',
    descAr: 'تعاون فوري بين وكيل محلل، وكيل مبرمج، ووكيل مراجع لتسليم نتيجة متكاملة.',
    descEn: 'Collaborating analyst, engineer, and reviewer agents delivering verified outputs.',
    tagAr: 'تعاون ذكي',
    tagEn: 'Collaborative',
  },
  {
    id: 'ai-browser',
    section: 'ai-browser',
    tint: 'blue',
    icon: Globe,
    titleAr: 'وكيل البحث ومتصفح AI',
    titleEn: 'AI Web Browser Agent',
    descAr: 'استكشاف المعلومات، مقارنة البيانات، وتلخيص صفحات الويب والتقارير البحثية.',
    descEn: 'Explore topics, synthesize comparisons, and extract structured research insights.',
    tagAr: 'بحث فوري',
    tagEn: 'Research',
  },
  {
    id: 'coding-sandbox',
    section: 'coding-sandbox',
    tint: 'emerald',
    icon: Code2,
    titleAr: 'وكيل البرمجة وبيئة التطوير',
    titleEn: 'Coding Sandbox Agent',
    descAr: 'كتابة ومراجعة الكود، إصلاح الأخطاء، وبناء مكونات وتطبيقات قابلة للتشغيل.',
    descEn: 'Write, debug, and refactor production code inside an interactive dev workspace.',
    tagAr: 'برمجة',
    tagEn: 'Engineering',
  },
  {
    id: 'voice-assistant',
    section: 'voice',
    tint: 'violet',
    icon: Mic,
    titleAr: 'الوكيل الصوتي التفاعلي',
    titleEn: 'Voice AI Agent',
    descAr: 'محادثة صوتية طبيعية مع استماع واستجابة فورية متعددة اللغات.',
    descEn: 'Natural multilingual voice conversation with fast spoken responses.',
    tagAr: 'صوتي',
    tagEn: 'Voice',
  },
  {
    id: 'automation',
    section: 'automation',
    tint: 'teal',
    icon: Workflow,
    titleAr: 'وكيل الأتمتة وسير العمل',
    titleEn: 'Workflow Automator',
    descAr: 'تصميم مسارات أتمتة ذكية للمهام اليومية والتقارير المتكررة بدون تعقيد.',
    descEn: 'Design repeatable smart workflows for recurring tasks, digests, and checklists.',
    tagAr: 'أتمتة',
    tagEn: 'Automation',
  },
  {
    id: 'creative-studio',
    section: 'creative',
    tint: 'violet',
    icon: Wand2,
    titleAr: 'الوكيل الإبداعي للوسائط',
    titleEn: 'Creative Media Agent',
    descAr: 'توليد أفكار بصرية، سيناريوهات، حملات تسويقية، ومحتوى احترافي جاهز للنشر.',
    descEn: 'Craft visual concepts, scripts, marketing campaigns, and publish-ready copy.',
    tagAr: 'إبداعي',
    tagEn: 'Creative',
  },
];

export function AgentsHubView({ onNavigate }: AgentsHubViewProps) {
  const { apiFetch } = useAuth();
  const { locale } = useI18n();
  const copy = getRedesignCopy(locale);
  const isArabic = locale.startsWith('ar');
  const { isAgentFavorite, toggleAgentFavorite } = useFavorites();
  const [liveReady, setLiveReady] = useState(true);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await apiFetch('/api/super/capabilities');
        const parsed = await parseJsonResponse<{ ok?: boolean }>(res);
        if (active && parsed.ok) {
          setLiveReady(true);
        }
      } catch {
        // non-fatal
      }
    })();
    return () => {
      active = false;
    };
  }, [apiFetch]);

  return (
    <main className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-7 sm:py-9 space-y-6">
      <DaberhaPageHeader
        eyebrow={copy.agentsPage.eyebrow}
        title={copy.agentsPage.title}
        subtitle={copy.agentsPage.subtitle}
        icon={<Bot className="w-5 h-5" />}
        actions={
          <button
            type="button"
            onClick={() => onNavigate({ page: 'super' })}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl neon-btn-primary text-xs sm:text-sm font-bold cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>{copy.agentsPage.openSuperPlatform}</span>
          </button>
        }
      />

      {/* Featured Autonomous Architect Card: Project Master */}
      <div className="glass-panel rounded-3xl p-5 sm:p-6 border-sky-400/25 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-300 shrink-0">
            <FolderKanban className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg sm:text-xl font-bold text-white">
              {copy.agentsPage.projectMasterTitle}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300/85 max-w-2xl leading-relaxed">
              {copy.agentsPage.projectMasterDesc}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate({ page: 'project-master' })}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl neon-btn-glass text-xs sm:text-sm font-semibold text-sky-200 hover:text-white shrink-0 cursor-pointer"
        >
          <span>{copy.agentsPage.openProjectMaster}</span>
          <ArrowLeft className="w-4 h-4 dir-flip" />
        </button>
      </div>

      {/* Specialized Agents Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {DABERHA_AGENTS_CATALOG.map((agent) => {
          const Icon = agent.icon;
          const fav = isAgentFavorite(agent.id);
          const title = isArabic ? agent.titleAr : agent.titleEn;
          const desc = isArabic ? agent.descAr : agent.descEn;
          const tag = isArabic ? agent.tagAr : agent.tagEn;

          return (
            <DaberhaToolCard
              key={agent.id}
              title={title}
              description={desc}
              icon={<Icon className="w-5 h-5" />}
              tint={agent.tint}
              categoryLabel={tag}
              statusLabel={liveReady ? copy.agentsPage.liveStatus : copy.agentsPage.readyStatus}
              statusTone="live"
              isFavorite={fav}
              favoriteAriaLabel={`${fav ? copy.agentsPage.removeFromFavorites : copy.agentsPage.addToFavorites} - ${title}`}
              onToggleFavorite={() => toggleAgentFavorite(agent.id)}
              ctaLabel={copy.agentsPage.openAgent}
              onOpen={() => onNavigate({ page: 'super', section: agent.section })}
            />
          );
        })}
      </div>
    </main>
  );
}
