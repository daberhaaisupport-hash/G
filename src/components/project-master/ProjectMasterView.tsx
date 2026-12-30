import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Brain,
  Briefcase,
  Code2,
  Cpu,
  FileSearch,
  FileSpreadsheet,
  FolderKanban,
  Globe,
  Globe2,
  ListChecks,
  Menu,
  Palette,
  PenTool,
  Smartphone,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { requireJsonResponse } from '../../utils/safeJson';
import { AgentsWorkspaceTab, TaskExecutionTab } from './AgentsAndTasksTabs';
import { AppBuilderTab } from './AppBuilderTab';
import { BrandStudioTab, BusinessMasterTab, ContentFactoryTab } from './BrandBusinessContentTabs';
import { CodeLabTab } from './CodeLabTab';
import { DocumentFactoryTab } from './DocumentFactoryTab';
import {
  FileIntelligenceTab,
  ModelCenterTab,
  ProjectMemoryTab,
  SmartResearchTab,
} from './FilesResearchModelMemoryTabs';
import { ProjectsHubTab } from './ProjectsHubTab';
import type {
  PmFileRecord,
  PmMemoryRecord,
  PmProjectRecord,
  PmTabId,
  PmTaskRecord,
  ProviderChoice,
  SpeedModeChoice,
} from './types';
import { WebsiteBuilderTab } from './WebsiteBuilderTab';

interface ProjectMasterViewProps {
  onNavigate: (path: string) => void;
  onOpenAuthModal: () => void;
}

const SIDEBAR_GROUPS: Array<{
  titleAr: string;
  titleEn: string;
  items: Array<{ id: PmTabId; labelAr: string; labelEn: string; icon: typeof FolderKanban }>;
}> = [
  {
    titleAr: 'المركز والتخطيط',
    titleEn: 'Command & Planning',
    items: [
      { id: 'hub', labelAr: 'مركز المشاريع والأفكار', labelEn: 'Projects & Idea Engine', icon: FolderKanban },
      { id: 'tasks', labelAr: 'مركز تنفيذ المهام', labelEn: 'Task Execution', icon: ListChecks },
      { id: 'agents', labelAr: 'وكلاء الذكاء الاصطناعي', labelEn: 'AI Agents (9)', icon: Bot },
      { id: 'memory', labelAr: 'ذاكرة المشروع', labelEn: 'Project Memory', icon: Brain },
    ],
  },
  {
    titleAr: 'استوديوهات البناء والإنتاج',
    titleEn: 'Creation Studios',
    items: [
      { id: 'website', labelAr: 'منشئ المواقع AI', labelEn: 'Website Builder', icon: Globe },
      { id: 'app', labelAr: 'منشئ التطبيقات AI', labelEn: 'App Builder', icon: Smartphone },
      { id: 'brand', labelAr: 'استوديو الهوية', labelEn: 'Brand Studio', icon: Palette },
      { id: 'business', labelAr: 'مركز الأعمال والجدوى', labelEn: 'Business Master', icon: Briefcase },
      { id: 'content', labelAr: 'مصنع المحتوى', labelEn: 'Content Factory', icon: PenTool },
      { id: 'documents', labelAr: 'مصنع المستندات', labelEn: 'Document Factory', icon: FileSpreadsheet },
      { id: 'code', labelAr: 'مختبر البرمجة', labelEn: 'Code Lab', icon: Code2 },
    ],
  },
  {
    titleAr: 'الذكاء والبحث والنماذج',
    titleEn: 'Intelligence & Models',
    items: [
      { id: 'files', labelAr: 'ذكاء الملفات', labelEn: 'File Intelligence', icon: FileSearch },
      { id: 'research', labelAr: 'البحث الذكي', labelEn: 'Smart Research', icon: Globe2 },
      { id: 'models', labelAr: 'أوضاع DABERHA AI', labelEn: 'DABERHA AI Modes', icon: Cpu },
    ],
  },
];

export function ProjectMasterView({ onNavigate, onOpenAuthModal }: ProjectMasterViewProps) {
  const { user, apiFetch } = useAuth();
  const { dir } = useI18n();
  const [activeTab, setActiveTab] = useState<PmTabId>('hub');
  const [starterPrompt, setStarterPrompt] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [uiDir, setUiDir] = useState<'rtl' | 'ltr'>(dir);

  useEffect(() => {
    setUiDir(dir);
  }, [dir]);

  // Unified AI Model Center preferences
  const [provider, setProvider] = useState<ProviderChoice>('auto');
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [speedMode, setSpeedMode] = useState<SpeedModeChoice>('auto');

  // Active Project State (Cloud SQL isolated per user)
  const [projects, setProjects] = useState<PmProjectRecord[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [activeProject, setActiveProject] = useState<PmProjectRecord | null>(null);
  const [tasks, setTasks] = useState<PmTaskRecord[]>([]);
  const [memory, setMemory] = useState<PmMemoryRecord[]>([]);
  const [savedFiles, setSavedFiles] = useState<PmFileRecord[]>([]);

  const loadProjects = useCallback(async () => {
    if (!user) {
      setProjects([]);
      setActiveProject(null);
      setTasks([]);
      setMemory([]);
      setSavedFiles([]);
      return;
    }
    setLoadingProjects(true);
    try {
      const res = await apiFetch('/api/pm/projects');
      const data = await requireJsonResponse<{ projects: PmProjectRecord[] }>(res);
      setProjects(data.projects || []);
    } catch {
      // ignore
    } finally {
      setLoadingProjects(false);
    }
  }, [apiFetch, user]);

  const loadProjectDetails = useCallback(
    async (projectId: number) => {
      if (!user) return;
      try {
        const res = await apiFetch(`/api/pm/projects/${projectId}`);
        const data = await requireJsonResponse<{
          project: PmProjectRecord;
          tasks: PmTaskRecord[];
          memory: PmMemoryRecord[];
          files: PmFileRecord[];
        }>(res);
        setActiveProject(data.project);
        setTasks(data.tasks || []);
        setMemory(data.memory || []);
        setSavedFiles(data.files || []);
      } catch {
        // ignore
      }
    },
    [apiFetch, user]
  );

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const handleSelectProject = async (proj: PmProjectRecord) => {
    setActiveProject(proj);
    await loadProjectDetails(proj.id);
  };

  const handleRefreshActiveProject = async () => {
    if (activeProject) {
      await loadProjectDetails(activeProject.id);
    }
    await loadProjects();
  };

  const handleSwitchTab = (tab: PmTabId, promptSeed?: string) => {
    if (promptSeed) setStarterPrompt(promptSeed);
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const sharedProps = {
    apiFetch,
    activeProject,
    provider,
    selectedModel,
    speedMode,
    uiDir,
    starterPrompt,
    onOpenAuthModal,
    onRefreshActiveProject: handleRefreshActiveProject,
    onSwitchTab: handleSwitchTab,
  };

  return (
    <div dir={uiDir} className="min-h-screen bg-transparent text-slate-100 overflow-x-clip">
      {/* Top 5.0 Workspace Header */}
      <div className="sticky top-14 z-20 border-b border-sky-400/18 bg-[#050A18]/90 backdrop-blur-xl">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-2.5 sm:py-3 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 max-w-full">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden shrink-0 p-2 rounded-lg bg-white/5 border border-white/10 text-slate-200 cursor-pointer"
              aria-label="قائمة الاستوديوهات"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="shrink-0 inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-xs font-medium text-slate-200 cursor-pointer"
            >
              <ArrowRight className={`w-3.5 h-3.5 ${uiDir === 'ltr' ? 'rotate-180' : ''}`} />
              <span>{uiDir === 'rtl' ? 'الرئيسية' : 'Home'}</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-display text-xs sm:text-base font-extrabold tracking-tight truncate bg-gradient-to-l from-cyan-300 via-white to-violet-300 bg-clip-text text-transparent">
                  DABERHA AI 5.0 · PROJECT MASTER
                </h1>
              </div>
              {activeProject && (
                <div className="text-[11px] text-cyan-300 truncate">
                  {uiDir === 'rtl' ? 'المشروع النشط:' : 'Active:'} {activeProject.title} ({activeProject.progressPercent}%)
                </div>
              )}
            </div>
          </div>

          {/* Quick Model & Direction Controls */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 max-w-full">
            <select
              aria-label="اختيار محرك DABERHA AI"
              value={provider}
              onChange={(e) => {
                setProvider(e.target.value as ProviderChoice);
                setSelectedModel('');
              }}
              className="min-w-0 max-w-full rounded-lg bg-slate-950 border border-cyan-500/25 px-2 sm:px-2.5 py-1.5 text-xs text-cyan-200"
            >
              <option value="auto">DABERHA AI Auto (تلقائي)</option>
              <option value="gemini">DABERHA AI Smart</option>
              <option value="groq">DABERHA AI Fast</option>
              <option value="openrouter">DABERHA AI Ultra</option>
            </select>

            <select
              aria-label="وضع السرعة والدقة"
              value={speedMode}
              onChange={(e) => setSpeedMode(e.target.value as SpeedModeChoice)}
              className="min-w-0 rounded-lg bg-slate-950 border border-violet-500/25 px-2 sm:px-2.5 py-1.5 text-xs text-violet-200"
            >
              <option value="auto">Smart</option>
              <option value="fast">Fast</option>
              <option value="quality">Pro / Ultra</option>
            </select>

            <button
              type="button"
              onClick={() => setUiDir((d) => (d === 'rtl' ? 'ltr' : 'rtl'))}
              className="shrink-0 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-mono text-slate-200 cursor-pointer"
            >
              {uiDir === 'rtl' ? 'LTR' : 'RTL'}
            </button>
          </div>
        </div>
      </div>

      {/* Main Layout: Organized Sidebar + Studio Canvas */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6">
        <aside
          className={`${
            mobileMenuOpen ? 'block' : 'hidden'
          } lg:block rounded-2xl glass-panel p-4 h-fit lg:sticky lg:top-32 space-y-5`}
        >
          {SIDEBAR_GROUPS.map((group) => (
            <div key={group.titleEn} className="space-y-1.5">
              <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {uiDir === 'rtl' ? group.titleAr : group.titleEn}
              </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSwitchTab(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                      isActive
                        ? 'daberha-sidebar-item-active text-white'
                        : 'text-slate-300 hover:bg-sky-400/[0.08] hover:text-white border border-transparent'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-sky-300' : 'text-slate-400'}`} />
                    <span className="truncate">{uiDir === 'rtl' ? item.labelAr : item.labelEn}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </aside>

        <main className="min-w-0">
          {activeTab === 'hub' && (
            <ProjectsHubTab
              {...sharedProps}
              isAuthenticated={Boolean(user)}
              projects={projects}
              loadingProjects={loadingProjects}
              onSelectProject={handleSelectProject}
              onRefreshProjects={loadProjects}
            />
          )}
          {activeTab === 'website' && <WebsiteBuilderTab {...sharedProps} />}
          {activeTab === 'app' && <AppBuilderTab {...sharedProps} />}
          {activeTab === 'brand' && <BrandStudioTab {...sharedProps} />}
          {activeTab === 'business' && <BusinessMasterTab {...sharedProps} />}
          {activeTab === 'content' && <ContentFactoryTab {...sharedProps} />}
          {activeTab === 'documents' && <DocumentFactoryTab {...sharedProps} />}
          {activeTab === 'code' && <CodeLabTab {...sharedProps} />}
          {activeTab === 'agents' && <AgentsWorkspaceTab {...sharedProps} />}
          {activeTab === 'tasks' && (
            <TaskExecutionTab {...sharedProps} isAuthenticated={Boolean(user)} tasks={tasks} />
          )}
          {activeTab === 'files' && <FileIntelligenceTab {...sharedProps} savedFiles={savedFiles} />}
          {activeTab === 'research' && <SmartResearchTab {...sharedProps} />}
          {activeTab === 'models' && (
            <ModelCenterTab
              apiFetch={apiFetch}
              provider={provider}
              speedMode={speedMode}
              onChangeProvider={setProvider}
              onChangeModel={setSelectedModel}
              onChangeSpeedMode={setSpeedMode}
            />
          )}
          {activeTab === 'memory' && (
            <ProjectMemoryTab {...sharedProps} isAuthenticated={Boolean(user)} memory={memory} />
          )}
        </main>
      </div>
    </div>
  );
}
