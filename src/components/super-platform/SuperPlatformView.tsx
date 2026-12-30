import { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  Brain,
  Code2,
  FolderKanban,
  Globe,
  Languages,
  Layers,
  MessageSquare,
  Mic,
  Palette,
  Workflow,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { parseJsonResponse } from '../../utils/safeJson';
import type { AppRoute } from '../Navbar';
import { AiBrowserPanel } from './AiBrowserPanel';
import { CodingSandboxPanel } from './CodingSandboxPanel';
import {
  AutomationWorkflowsPanel,
  ControlCenterPanel,
  CreativeStudioPanel,
  SmartMemoryPanel,
} from './CreativeMemoryControlPanels';
import {
  MultimodalPanel,
  VoiceAiPanel,
  type ModalityCapabilityItem,
} from './MultimodalVoicePanel';
import { SuperAgentPanel } from './SuperAgentPanel';

export type SuperPlatformTabId =
  | 'agent'
  | 'browser'
  | 'coding'
  | 'multimodal'
  | 'voice'
  | 'creative'
  | 'workflows'
  | 'memory'
  | 'control';

interface SuperPlatformViewProps {
  initialSection?: string;
  onNavigate: (next: AppRoute) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

const VALID_TABS: SuperPlatformTabId[] = [
  'agent',
  'browser',
  'coding',
  'multimodal',
  'voice',
  'creative',
  'workflows',
  'memory',
  'control',
];

export function SuperPlatformView({
  initialSection,
  onNavigate,
  onOpenAuth,
}: SuperPlatformViewProps) {
  const { apiFetch } = useAuth();
  const { dictionaryCode } = useI18n();
  const [activeTab, setActiveTab] = useState<SuperPlatformTabId>(() =>
    initialSection && VALID_TABS.includes(initialSection as SuperPlatformTabId)
      ? (initialSection as SuperPlatformTabId)
      : 'agent'
  );
  const [uiLang, setUiLang] = useState<'ar' | 'en'>(() => (dictionaryCode === 'ar' ? 'ar' : 'en'));

  useEffect(() => {
    setUiLang(dictionaryCode === 'ar' ? 'ar' : 'en');
  }, [dictionaryCode]);
  const [modalities, setModalities] = useState<ModalityCapabilityItem[]>([]);
  const [connectedCount, setConnectedCount] = useState<number | null>(null);
  const [serverTranscriptionSupported, setServerTranscriptionSupported] = useState(false);
  const [videoNoteAr, setVideoNoteAr] = useState(
    'توليد ملفات الفيديو الحقيقية يتطلب واجهة API مدفوعة منفصلة غير مفعّلة مجاناً حالياً. يمكنك توليد السيناريو والستوري بورد والـ SRT والصور المرجعية الحقيقية مجاناً.'
  );

  useEffect(() => {
    let active = true;
    apiFetch('/api/super/capabilities')
      .then((res) =>
        parseJsonResponse<{
          totalVerifiedFreeModels: number;
          modalities: ModalityCapabilityItem[];
          features: {
            voiceAi?: { serverAudioTranscription?: boolean };
            creativeVideoGeneration?: { noteAr?: string };
          };
        }>(res, '')
      )
      .then((parsed) => {
        if (!active || !parsed.ok || !parsed.data) return;
        setModalities(parsed.data.modalities || []);
        setConnectedCount(parsed.data.totalVerifiedFreeModels ?? null);
        setServerTranscriptionSupported(
          Boolean(parsed.data.features?.voiceAi?.serverAudioTranscription)
        );
        if (parsed.data.features?.creativeVideoGeneration?.noteAr) {
          setVideoNoteAr(parsed.data.features.creativeVideoGeneration.noteAr);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [apiFetch]);

  const isEn = uiLang === 'en';

  const navTabs: Array<{
    id: SuperPlatformTabId;
    labelAr: string;
    labelEn: string;
    icon: typeof Bot;
  }> = [
    { id: 'agent', labelAr: 'الوكيل الذكي والفريق', labelEn: 'Super & Multi-Agent', icon: Bot },
    { id: 'browser', labelAr: 'متصفح AI والبحث', labelEn: 'AI Browser & Research', icon: Globe },
    { id: 'coding', labelAr: 'البرمجة والـ Sandbox', labelEn: 'Coding & Sandbox', icon: Code2 },
    { id: 'multimodal', labelAr: 'الوسائط والملفات', labelEn: 'File Intelligence', icon: Layers },
    { id: 'voice', labelAr: 'المحادثة الصوتية', labelEn: 'Voice AI', icon: Mic },
    { id: 'creative', labelAr: 'الاستوديو الإبداعي', labelEn: 'Creative Studio', icon: Palette },
    { id: 'workflows', labelAr: 'الأتمتة والمسارات', labelEn: 'Workflows', icon: Workflow },
    { id: 'memory', labelAr: 'الذاكرة الذكية', labelEn: 'Smart Memory', icon: Brain },
    { id: 'control', labelAr: 'مركز التحكم', labelEn: 'Control Center', icon: Activity },
  ];

  return (
    <div dir={isEn ? 'ltr' : 'rtl'} className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Compact Super Platform Header */}
      <header className="rounded-2xl glass-panel px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white tracking-tight">
            {isEn ? 'DABERHA AI — Super Platform' : 'منصة DABERHA AI الموحّدة — Super Platform'}
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            {isEn
              ? 'Unified intelligence hub for Multi-Agent execution, AI Browser, Coding Sandbox, Voice AI, Multimodal Analysis, Creative Studio & Automation.'
              : 'مركز الذكاء الموحّد: الوكلاء المتعددون، متصفح الويب، البرمجة المعزولة، الصوت التفاعلي، الوسائط المتعددة، الاستوديو الإبداعي والأتمتة.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {connectedCount !== null && (
            <span className="text-xs font-semibold text-sky-200 tabular-nums px-3 py-1.5 rounded-xl bg-[#09152E] border border-sky-400/20">
              {isEn ? `${connectedCount} Free Models Active` : `${connectedCount} نموذج مجاني متصل`}
            </span>
          )}
          <button
            type="button"
            onClick={() => setUiLang((l) => (l === 'ar' ? 'en' : 'ar'))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-sky-400/25 bg-[#09152E] hover:border-sky-400/55 text-xs font-semibold text-slate-200 cursor-pointer"
          >
            <Languages className="w-3.5 h-3.5 text-sky-400" />
            <span>{isEn ? 'العربية RTL' : 'English LTR'}</span>
          </button>
        </div>
      </header>

      {/* Mobile Horizontal Scroll Navigation */}
      <div className="lg:hidden overflow-x-auto pb-1">
        <div className="flex items-center gap-2 min-w-max">
          {navTabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  active
                    ? 'neon-btn-primary border-sky-300/60'
                    : 'bg-[#09152E]/85 text-slate-300 border-sky-400/18 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{isEn ? t.labelEn : t.labelAr}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Layout: Desktop Sidebar + Active Module */}
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        <aside className="hidden lg:flex flex-col w-64 shrink-0 rounded-2xl glass-panel p-3 space-y-1 sticky top-[4.5rem]">
          {navTabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'daberha-sidebar-item-active text-white'
                    : 'text-slate-300 hover:bg-sky-400/[0.08] hover:text-white border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-300' : 'text-slate-400'}`} />
                <span>{isEn ? t.labelEn : t.labelAr}</span>
              </button>
            );
          })}

          <div className="pt-3 mt-3 border-t border-sky-400/14 space-y-1">
            <button
              type="button"
              onClick={() => onNavigate({ page: 'tool', slug: 'chat' })}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs text-slate-300 hover:text-white hover:bg-sky-400/[0.08] cursor-pointer"
            >
              <MessageSquare className="w-4 h-4 shrink-0 text-sky-400" />
              <span>{isEn ? 'Open Multi-Engine Chat' : 'فتح المحادثة المباشرة'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'workspace' })}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs text-slate-300 hover:text-white hover:bg-sky-400/[0.08] cursor-pointer"
            >
              <FolderKanban className="w-4 h-4 shrink-0 text-sky-400" />
              <span>{isEn ? 'Smart Projects Workspace' : 'مساحة مشاريع العمل'}</span>
            </button>
          </div>
        </aside>

        <section className="flex-1 min-w-0 w-full">
          {activeTab === 'agent' && (
            <SuperAgentPanel uiLang={uiLang} onOpenAuth={onOpenAuth} />
          )}
          {activeTab === 'browser' && <AiBrowserPanel uiLang={uiLang} />}
          {activeTab === 'coding' && (
            <CodingSandboxPanel uiLang={uiLang} onOpenAuth={onOpenAuth} />
          )}
          {activeTab === 'multimodal' && (
            <MultimodalPanel uiLang={uiLang} modalities={modalities} />
          )}
          {activeTab === 'voice' && (
            <VoiceAiPanel
              uiLang={uiLang}
              serverTranscriptionSupported={serverTranscriptionSupported}
            />
          )}
          {activeTab === 'creative' && (
            <CreativeStudioPanel uiLang={uiLang} videoNoteAr={videoNoteAr} />
          )}
          {activeTab === 'workflows' && (
            <AutomationWorkflowsPanel uiLang={uiLang} onOpenAuth={onOpenAuth} />
          )}
          {activeTab === 'memory' && (
            <SmartMemoryPanel uiLang={uiLang} onOpenAuth={onOpenAuth} />
          )}
          {activeTab === 'control' && (
            <ControlCenterPanel uiLang={uiLang} onOpenAuth={onOpenAuth} />
          )}
        </section>
      </div>
    </div>
  );
}
