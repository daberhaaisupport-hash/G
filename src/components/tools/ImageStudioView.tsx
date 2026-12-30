import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Layers,
  Loader2,
  Maximize2,
  RefreshCw,
  Scissors,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wand2,
  X,
  ZoomIn,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getBrandedModeLabel } from '../../utils/brandIdentity';
import {
  getImageFileExtension,
  SUPPORTED_IMAGE_ASPECT_RATIOS,
  type ImageStudioMode,
  type SupportedImageAspectRatio,
} from '../../utils/geminiHelpers';
import { validateUploadedFile } from '../../utils/platformLogic';
import { parseJsonResponse, requireJsonResponse } from '../../utils/safeJson';

interface SavedGalleryImage {
  id: number;
  prompt: string;
  style: string;
  aspectRatio: string;
  quality: string;
  imageDataUrl: string;
  createdAt: string;
}

interface GeneratedResultState {
  imageDataUrl: string;
  mimeType: string;
  caption: string;
  model: string;
  durationMs: number;
  promptUsed: string;
  aspectRatio: string;
}

interface ImagePlanResult {
  arabicSummary: string;
  engineeredPromptEn: string;
  lightingAndCompositionAr: string;
  editChecklistAr: string[];
}

const STUDIO_MODES: Array<{
  id: ImageStudioMode;
  label: string;
  requiresImage: boolean;
  placeholder: string;
}> = [
  {
    id: 'generate',
    label: 'توليد من وصف',
    requiresImage: false,
    placeholder:
      'مثال: فنجان قهوة عربية فاخرة على طاولة رخام سوداء بإضاءة استوديو دافئة وبخار ناعم، تصوير إعلاني احترافي...',
  },
  {
    id: 'edit',
    label: 'تعديل صورة',
    requiresImage: true,
    placeholder:
      'مثال: أضف إضاءة نيون سماوية وبنفسجية على الحواف وحوّل الجو إلى مسائي سينمائي مع الحفاظ على الملامح...',
  },
  {
    id: 'change-bg',
    label: 'تغيير الخلفية',
    requiresImage: true,
    placeholder:
      'مثال: استبدل الخلفية بمكتب عصري فاخر يطل على مدينة حديثة وقت الغروب مع إضاءة طبيعية متناسقة...',
  },
  {
    id: 'remove-bg',
    label: 'إزالة الخلفية',
    requiresImage: true,
    placeholder: 'اختياري: أضف ملاحظة مثل «حافظ على الظل الناعم أسفل المنتج»...',
  },
  {
    id: 'upscale',
    label: 'تحسين الدقة',
    requiresImage: true,
    placeholder: 'اختياري: ركّز على توضيح تفاصيل الوجه والإضاءة وإزالة التشويش...',
  },
];

const ART_STYLES = [
  'صور واقعية فوتوغرافية',
  'صور كرتونية / رسوم متحركة',
  'تصميم ثلاثي الأبعاد 3D',
  'تصميم شعارات (Logo)',
  'تصميم إعلاني ومنتجات',
  'صورة مصغّرة لليوتيوب (Thumbnail)',
  'أنمي ياباني سينمائي',
];

const QUALITIES = [
  { id: '1K', label: 'قياسية سريعة (1K)' },
  { id: '2K', label: 'عالية التفاصيل (2K)' },
  { id: '4K', label: 'فائقة الدقة (4K)' },
];

const SAMPLE_PROMPTS = [
  {
    label: 'إعلان منتج فاخر',
    style: 'تصميم إعلاني ومنتجات',
    ratio: '1:1' as SupportedImageAspectRatio,
    prompt: 'زجاجة عطر فاخرة سوداء وذهبية على صخرة بركانية مع رذاذ ماء وإضاءة استوديو درامية',
  },
  {
    label: 'شعار تقني نيون',
    style: 'تصميم شعارات (Logo)',
    ratio: '1:1' as SupportedImageAspectRatio,
    prompt: 'شعار هندسي عصري نظيف لمنصة ذكاء اصطناعي عربية بألوان سماوي وبنفسجي متوهج على خلفية داكنة',
  },
  {
    label: 'مصغّرة يوتيوب تقنية',
    style: 'صورة مصغّرة لليوتيوب (Thumbnail)',
    ratio: '16:9' as SupportedImageAspectRatio,
    prompt: 'مكتب مبرمج مستقبلي بشاشات هولوغرام نيون سماوية وبنفسجية وإضاءة سينمائية جذابة للعين',
  },
  {
    label: 'مجسم 3D إبداعي',
    style: 'تصميم ثلاثي الأبعاد 3D',
    ratio: '1:1' as SupportedImageAspectRatio,
    prompt: 'روبوت مساعد ذكي لطيف ثلاثي الأبعاد بتصميم زجاجي أبيض وتفاصيل نيون سماوية يلوّح بيده',
  },
];

function downloadDataUrl(dataUrl: string, namePrefix = 'dabberha-studio') {
  const mimeMatch = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
  const ext = getImageFileExtension(mimeMatch?.[1] || 'image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${namePrefix}-${Date.now()}.${ext}`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function ImageStudioView() {
  const { user, aiStatus, apiFetch, refreshProfile } = useAuth();
  const [mode, setMode] = useState<ImageStudioMode>('generate');
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState(ART_STYLES[0]);
  const [aspectRatio, setAspectRatio] = useState<SupportedImageAspectRatio>('1:1');
  const [quality, setQuality] = useState('1K');
  const [selectedImageModel, setSelectedImageModel] = useState<string>('');
  const [uploadedImage, setUploadedImage] = useState<{
    name: string;
    mimeType: string;
    base64: string;
    sizeBytes: number;
  } | null>(null);

  const [generating, setGenerating] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [generatedResult, setGeneratedResult] = useState<GeneratedResultState | null>(null);
  const [planResult, setPlanResult] = useState<ImagePlanResult | null>(null);
  const [gallery, setGallery] = useState<SavedGalleryImage[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const genAbortRef = useRef<AbortController | null>(null);
  const analyzeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      genAbortRef.current?.abort();
      analyzeAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (aiStatus?.imageModel && !selectedImageModel) {
      setSelectedImageModel(aiStatus.imageModel);
    }
  }, [aiStatus?.imageModel, selectedImageModel]);

  useEffect(() => {
    if (!generating && !analyzing) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [generating, analyzing]);

  const loadGallery = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch('/api/ai/images');
      const parsed = await parseJsonResponse<{ images?: SavedGalleryImage[] }>(res);
      if (parsed.ok && parsed.data) {
        setGallery(parsed.data.images || []);
      }
    } catch {
      // ignore
    }
  }, [apiFetch, user]);

  useEffect(() => {
    void loadGallery();
  }, [loadGallery]);

  const currentModeConfig = useMemo(
    () => STUDIO_MODES.find((m) => m.id === mode) || STUDIO_MODES[0],
    [mode]
  );

  const imageModelOptions = useMemo(() => {
    const catalog = aiStatus?.imageModelCatalog || [
      { id: 'free-ai-image', labelAr: 'DABERHA AI Fast Vision (توليد صور مجاني فوري)' },
      { id: 'gemini-3.1-flash-lite-image', labelAr: 'DABERHA AI Smart Vision (سريع مع بديل تلقائي)' },
      { id: 'gemini-nano-banana-2.1', labelAr: 'DABERHA AI Pro Vision (دقة 2K / 4K)' },
      { id: 'gemini-3-pro-image', labelAr: 'DABERHA AI Ultra Vision (إخراج بصري فائق)' },
    ];
    const available = aiStatus?.availableImageModels;
    if (available && available.length > 0) {
      return catalog.filter((m) => available.includes(m.id));
    }
    return catalog;
  }, [aiStatus]);

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const check = validateUploadedFile(file.type, file.size);
    if (!check.valid || !file.type.startsWith('image/')) {
      setError('يرجى اختيار صورة صالحة بصيغة PNG أو JPG أو WEBP بحجم أقل من 5 ميجابايت.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setUploadedImage({
        name: file.name,
        mimeType: file.type,
        base64: String(reader.result || ''),
        sizeBytes: file.size,
      });
      setError(null);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const stopAllImageTasks = () => {
    genAbortRef.current?.abort();
    analyzeAbortRef.current?.abort();
  };

  const handleRealGenerate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (generating) return;
    if (currentModeConfig.requiresImage && !uploadedImage) {
      setError('يرجى رفع أو اختيار صورة أولاً لتنفيذ هذا الوضع.');
      return;
    }
    if (mode === 'generate' && prompt.trim().length < 2) {
      setError('يرجى كتابة وصف واضح للصورة المراد توليدها.');
      return;
    }

    const controller = new AbortController();
    genAbortRef.current = controller;
    let timedOut = false;
    const timer = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 65_000);

    setGenerating(true);
    setError(null);
    try {
      const res = await apiFetch('/api/ai/image-generate', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          prompt: prompt.trim(),
          mode,
          style,
          aspectRatio,
          quality,
          model: selectedImageModel || undefined,
          referenceImage: uploadedImage || undefined,
        }),
      });
      const parsed = await parseJsonResponse<{
        imageDataUrl?: string;
        mimeType?: string;
        caption?: string;
        model?: string;
        durationMs?: number;
        savedImage?: SavedGalleryImage;
        error?: string;
      }>(res, 'تعذّر توليد الصورة الحقيقية من محرك الصور.');
      if (!parsed.ok || !parsed.data || !parsed.data.imageDataUrl) {
        throw new Error(parsed.errorAr || 'تعذّر توليد الصورة الحقيقية من محرك الصور.');
      }
      const data = parsed.data;
      const resolvedImageDataUrl: string = parsed.data.imageDataUrl;

      setGeneratedResult({
        imageDataUrl: resolvedImageDataUrl,
        mimeType: data.mimeType || 'image/png',
        caption: data.caption || '',
        model: data.model || 'DABERHA AI Fast Vision',
        durationMs: data.durationMs || 0,
        promptUsed: prompt.trim() || currentModeConfig.label,
        aspectRatio,
      });

      const savedImg = data.savedImage;
      if (savedImg) {
        setGallery((prev) => [savedImg, ...prev.filter((i) => i.id !== savedImg.id)]);
      }
      void refreshProfile();
    } catch (err: unknown) {
      if (timedOut) {
        setError('استغرق توليد الصورة وقتاً أطول من 65 ثانية وتم إيقافه تلقائياً. يمكنك إعادة المحاولة الآن.');
      } else if (err instanceof DOMException && err.name === 'AbortError') {
        // user manually stopped
      } else {
        setError(err instanceof Error ? err.message : 'تعذّر الاتصال بخدمة توليد الصور.');
      }
    } finally {
      window.clearTimeout(timer);
      if (genAbortRef.current === controller) {
        genAbortRef.current = null;
      }
      setGenerating(false);
    }
  };

  const handleAnalyzeOrPlan = async () => {
    if (analyzing) return;
    if (!prompt.trim() && !uploadedImage) {
      setError('يرجى كتابة وصف للصورة أو رفع صورة لتحليلها.');
      return;
    }

    const controller = new AbortController();
    analyzeAbortRef.current = controller;
    let timedOut = false;
    const timer = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 38_000);

    setAnalyzing(true);
    setError(null);
    try {
      const mappedMode =
        mode === 'generate' || mode === 'change-bg' ? 'plan' : mode;
      const res = await apiFetch('/api/ai/image-analyze', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          mode: mappedMode,
          prompt: prompt.trim() || 'تحليل الصورة المرفقة وتجهيز وصف احترافي لتعديلها',
          style,
          aspectRatio,
          quality,
          attachment: uploadedImage || undefined,
        }),
      });
      const data = await requireJsonResponse<{ plan: ImagePlanResult }>(res, 'تعذّر تحليل الصورة.');
      setPlanResult(data.plan);
      void refreshProfile();
    } catch (err: unknown) {
      if (timedOut) {
        setError('استغرق تحليل الصورة وقتاً أطول من المتوقع وتم إيقافه تلقائياً. يرجى إعادة المحاولة.');
      } else if (err instanceof DOMException && err.name === 'AbortError') {
        // user cancelled
      } else {
        setError(err instanceof Error ? err.message : 'حدث خطأ غير متوقع.');
      }
    } finally {
      window.clearTimeout(timer);
      if (analyzeAbortRef.current === controller) {
        analyzeAbortRef.current = null;
      }
      setAnalyzing(false);
    }
  };

  const loadImageIntoEditor = (dataUrl: string, name = 'studio-result.png', targetMode: ImageStudioMode = 'edit') => {
    const mimeMatch = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
    const mimeType = mimeMatch?.[1] || 'image/png';
    setUploadedImage({
      name,
      mimeType,
      base64: dataUrl,
      sizeBytes: Math.floor((dataUrl.length * 3) / 4),
    });
    setMode(targetMode);
    setError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteGalleryItem = async (id: number) => {
    setConfirmDeleteId(null);
    const res = await apiFetch(`/api/ai/images/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setGallery((prev) => prev.filter((item) => item.id !== id));
    }
  };

  const copyPrompt = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Controls Panel */}
        <form
          onSubmit={handleRealGenerate}
          className="lg:col-span-5 rounded-2xl glass-panel p-5 space-y-4"
        >
          {/* 5 Real Image Studio Mode Tabs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#050812]/90 border border-white/10">
            {STUDIO_MODES.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setError(null);
                }}
                className={`py-2 px-2.5 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-all ${
                  mode === tab.id
                    ? 'bg-gradient-to-l from-sky-500/30 to-violet-500/30 text-white border border-sky-400/50 shadow-[0_0_16px_-6px_rgba(56,189,248,0.5)]'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                {tab.id === 'remove-bg' ? (
                  <Scissors className="w-3.5 h-3.5" />
                ) : tab.id === 'upscale' ? (
                  <ZoomIn className="w-3.5 h-3.5" />
                ) : tab.id === 'change-bg' ? (
                  <Layers className="w-3.5 h-3.5" />
                ) : tab.id === 'edit' ? (
                  <Wand2 className="w-3.5 h-3.5" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          {/* Sample One-Click Presets (for Generate mode) */}
          {mode === 'generate' && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-slate-400">أفكار جاهزة للتجربة السريعة:</span>
              <div className="flex flex-wrap gap-1.5">
                {SAMPLE_PROMPTS.map((sp) => (
                  <button
                    key={sp.label}
                    type="button"
                    onClick={() => {
                      setPrompt(sp.prompt);
                      setStyle(sp.style);
                      setAspectRatio(sp.ratio);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-sky-400/15 border border-white/10 hover:border-sky-400/35 text-[11px] text-slate-300 hover:text-sky-200 transition-colors"
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Prompt Input */}
          <div>
            <label htmlFor="img-prompt" className="block text-xs font-medium text-slate-300 mb-1.5">
              {mode === 'change-bg'
                ? 'وصف الخلفية الجديدة'
                : mode === 'edit'
                  ? 'التعديلات المطلوبة على الصورة'
                  : 'وصف الصورة المطلوبة'}
            </label>
            <textarea
              id="img-prompt"
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={currentModeConfig.placeholder}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          {/* Style & Quality & Model */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="img-style" className="block text-xs font-medium text-slate-300 mb-1.5">
                النمط الفني
              </label>
              <select
                id="img-style"
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
              >
                {ART_STYLES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="img-quality" className="block text-xs font-medium text-slate-300 mb-1.5">
                الدقة المستهدفة
              </label>
              <select
                id="img-quality"
                value={quality}
                onChange={(e) => setQuality(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
              >
                {QUALITIES.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="img-model" className="block text-xs font-medium text-slate-300 mb-1.5">
              وضع توليد الصور في DABERHA AI
            </label>
            <select
              id="img-model"
              value={selectedImageModel || aiStatus?.imageModel || 'free-ai-image'}
              onChange={(e) => setSelectedImageModel(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#050812] border border-violet-400/30 text-xs text-violet-100 focus:outline-none focus:border-violet-400"
            >
              {imageModelOptions.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.labelAr}
                </option>
              ))}
            </select>
          </div>

          {/* Aspect Ratio Selector */}
          <div>
            <span className="block text-xs font-medium text-slate-300 mb-1.5">الأبعاد (Aspect Ratio)</span>
            <div className="flex flex-wrap gap-2">
              {SUPPORTED_IMAGE_ASPECT_RATIOS.map((dim) => (
                <button
                  key={dim}
                  type="button"
                  onClick={() => setAspectRatio(dim)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono border transition-all ${
                    aspectRatio === dim
                      ? 'bg-sky-400/20 border-sky-400/60 text-sky-200 shadow-[0_0_12px_-4px_rgba(56,189,248,0.5)]'
                      : 'bg-[#050812] border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {dim}
                </button>
              ))}
            </div>
          </div>

          {/* Reference Image Upload */}
          <div>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleUpload}
              className="hidden"
            />
            {uploadedImage ? (
              <div className="relative rounded-xl overflow-hidden border border-sky-400/35 bg-[#050812] p-2.5 flex items-center gap-3">
                <img
                  src={uploadedImage.base64}
                  alt={uploadedImage.name}
                  className="w-16 h-16 rounded-lg object-cover shrink-0 border border-white/10"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-white truncate">{uploadedImage.name}</p>
                  <p className="text-[11px] text-sky-300 mt-0.5">
                    جاهزة للتعديل أو تغيير/إزالة الخلفية أو رفع الدقة
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setUploadedImage(null)}
                  aria-label="إزالة الصورة المرفوعة"
                  className="p-1.5 text-slate-400 hover:text-rose-400"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className={`w-full py-3.5 px-4 rounded-xl border border-dashed text-xs flex items-center justify-center gap-2 transition-colors ${
                  currentModeConfig.requiresImage
                    ? 'border-violet-400/50 bg-violet-500/10 text-violet-100 hover:border-violet-300'
                    : 'border-white/15 hover:border-sky-400/50 text-slate-300'
                }`}
              >
                <Upload className="w-4 h-4 text-sky-400" />
                <span>
                  {currentModeConfig.requiresImage
                    ? 'ارفع الصورة المطلوب تعديلها (مطلوب لهذا الوضع)'
                    : 'رفع صورة مرجعية اختيارية للتعديل أو الاستلهام'}
                </span>
              </button>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-200 text-xs flex items-center justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleRealGenerate()}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                <span>إعادة المحاولة</span>
              </button>
            </div>
          )}

          {/* Action Buttons */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={generating || analyzing}
                className="flex-1 py-3 px-4 rounded-xl neon-btn-primary font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جارٍ توليد الصورة الحقيقية... ({elapsedSec}ث)</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-4 h-4" />
                    <span>
                      {mode === 'generate'
                        ? 'توليد الصورة الحقيقية الآن'
                        : `تنفيذ «${currentModeConfig.label}» الآن`}
                    </span>
                  </>
                )}
              </button>
              {(generating || analyzing) && (
                <button
                  type="button"
                  onClick={stopAllImageTasks}
                  className="px-4 py-3 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>إيقاف</span>
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={analyzing || generating}
              onClick={() => void handleAnalyzeOrPlan()}
              className="w-full py-2.5 px-4 rounded-xl neon-btn-glass text-slate-200 hover:text-sky-200 font-medium text-xs flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {analyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-sky-400" />}
              <span>
                {analyzing ? `جارٍ التحليل (${elapsedSec}ث)...` : 'تحليل الصورة وتجهيز برومبت إنجليزي احترافي'}
              </span>
            </button>
          </div>
        </form>

        {/* Real Generated Image Canvas + Art Direction Panel */}
        <div className="lg:col-span-7 rounded-2xl glass-panel p-5 sm:p-6 space-y-5">
          {generating ? (
            <div className="min-h-[420px] rounded-2xl bg-[#050812]/90 border border-sky-400/25 flex flex-col items-center justify-center p-8 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-sky-500/25 to-violet-500/25 border border-sky-400/40 flex items-center justify-center">
                <Loader2 className="w-8 h-8 text-sky-300 animate-spin" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-lg font-bold text-white">
                  DABERHA AI يصمّم صورتك الآن...
                </h2>
                <p className="text-xs sm:text-sm text-slate-400">
                  يتم تحسين الوصف وتوليد صورة حقيقية عبر <span className="font-mono text-sky-300" dir="ltr">{getBrandedModeLabel(selectedImageModel || aiStatus?.imageModel || 'free-ai-image')}</span> · {elapsedSec} ثانية
                </p>
              </div>
              <div className="w-56 h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div className="w-full h-full bg-gradient-to-l from-sky-400 via-indigo-400 to-violet-500 neon-thinking-bar" />
              </div>
              <button
                type="button"
                onClick={stopAllImageTasks}
                className="px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>إيقاف التوليد</span>
              </button>
            </div>
          ) : generatedResult ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
                    <ImageIcon className="w-5 h-5 text-sky-400" />
                    <span>النتيجة المولّدة · DABERHA AI</span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5 line-clamp-1">
                    {generatedResult.promptUsed}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-[11px] font-mono text-sky-300 bg-[#050812] border border-white/10 px-2.5 py-1 rounded-lg" dir="ltr">
                  <span>{getBrandedModeLabel(generatedResult.model)}</span>
                  <span>·</span>
                  <span>{generatedResult.aspectRatio}</span>
                  {generatedResult.durationMs > 0 && (
                    <>
                      <span>·</span>
                      <span>{(generatedResult.durationMs / 1000).toFixed(1)}s</span>
                    </>
                  )}
                </div>
              </div>

              <div className="relative rounded-2xl overflow-hidden border border-sky-400/30 bg-[#04060D] flex items-center justify-center">
                <img
                  src={generatedResult.imageDataUrl}
                  alt={generatedResult.promptUsed}
                  onClick={() => setLightboxImage(generatedResult.imageDataUrl)}
                  className="w-full max-h-[540px] object-contain cursor-zoom-in"
                />
                <button
                  type="button"
                  onClick={() => setLightboxImage(generatedResult.imageDataUrl)}
                  aria-label="عرض الصورة بالحجم الكامل"
                  className="absolute top-3 left-3 p-2 rounded-lg bg-black/60 hover:bg-black/80 text-white border border-white/15"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
              </div>

              {/* Action Bar for Generated Image */}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => downloadDataUrl(generatedResult.imageDataUrl, 'dabberha-ai')}
                  className="px-4 py-2.5 rounded-xl neon-btn-primary text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>تنزيل بالجودة الأصلية</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleRealGenerate()}
                  className="px-4 py-2.5 rounded-xl neon-btn-glass text-xs sm:text-sm text-slate-100 inline-flex items-center gap-2"
                >
                  <RefreshCw className="w-4 h-4 text-sky-300" />
                  <span>إعادة التوليد</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    loadImageIntoEditor(
                      generatedResult.imageDataUrl,
                      'generated-edit.png',
                      'edit'
                    )
                  }
                  className="px-4 py-2.5 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/35 text-xs sm:text-sm text-violet-100 inline-flex items-center gap-2 transition-colors"
                >
                  <Wand2 className="w-4 h-4 text-violet-300" />
                  <span>تعديل هذه النتيجة</span>
                </button>
              </div>

              {generatedResult.caption && (
                <p className="text-xs text-slate-300 bg-[#050812]/80 border border-white/10 rounded-xl p-3 leading-6">
                  {generatedResult.caption}
                </p>
              )}
            </div>
          ) : (
            <div className="min-h-[380px] rounded-2xl border border-dashed border-sky-400/25 bg-[#050812]/70 flex flex-col items-center justify-center p-8 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-sky-500/20 to-violet-500/25 border border-sky-400/35 flex items-center justify-center shadow-[0_0_28px_-6px_rgba(56,189,248,0.45)]">
                <ImageIcon className="w-8 h-8 text-sky-300" />
              </div>
              <div className="space-y-2 max-w-md">
                <h2 className="font-display text-xl font-bold neon-text-gradient">
                  استوديو الصور الحقيقي · DABERHA AI
                </h2>
                <p className="text-xs sm:text-sm text-slate-300/85 leading-7">
                  ولّد صوراً واقعية، شعارات، إعلانات، ومصغّرات يوتيوب عبر أوضاع DABERHA AI Vision بجودة عالية وفورية، أو ارفع صورتك لتحليلها وتعديلها وتنزيلها بالجودة الأصلية.
                </p>
              </div>
            </div>
          )}

          {/* Optional Prompt Engineering / Analysis Card */}
          {planResult && (
            <div className="pt-4 border-t border-white/10 space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-white">التحليل الفني والبرومبت الاحترافي</h3>
                <button
                  type="button"
                  onClick={() => setPrompt(planResult.engineeredPromptEn)}
                  className="text-xs text-sky-300 hover:text-sky-200 underline"
                >
                  استخدام البرومبت للتوليد
                </button>
              </div>
              <p className="text-xs sm:text-sm text-slate-300 leading-6">{planResult.arabicSummary}</p>

              <div className="rounded-xl bg-[#050812] border border-white/10 p-3.5">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-semibold text-sky-400">Engineered Prompt</span>
                  <button
                    type="button"
                    onClick={() => void copyPrompt(planResult.engineeredPromptEn)}
                    className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-sky-300"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'تم النسخ' : 'نسخ'}</span>
                  </button>
                </div>
                <p className="text-xs font-mono text-slate-200 leading-relaxed" dir="ltr">
                  {planResult.engineeredPromptEn}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* User Saved Gallery */}
      <section className="rounded-2xl glass-panel p-5 sm:p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-lg font-bold text-white">معرض صورك المحفوظة</h2>
          <span className="text-xs text-slate-400 tabular-nums">{gallery.length} صورة</span>
        </div>

        {!user ? (
          <p className="text-sm text-slate-400">
            يمكنك التوليد والتنزيل الفوري الآن؛ وسجّل الدخول لحفظ جميع صورك المولّدة تلقائياً في معرضك الدائم.
          </p>
        ) : gallery.length === 0 ? (
          <p className="text-sm text-slate-400">
            معرضك فارغ حالياً. ولّد أول صورة أعلاه وستُحفظ هنا تلقائياً مع إمكانية التنزيل والتعديل لاحقاً.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {gallery.map((item) => (
              <div
                key={item.id}
                className="rounded-xl overflow-hidden bg-[#050812] border border-white/10 hover:border-sky-400/35 transition-colors flex flex-col"
              >
                <img
                  src={item.imageDataUrl}
                  alt={item.prompt}
                  onClick={() => setLightboxImage(item.imageDataUrl)}
                  className="w-full h-44 object-cover cursor-zoom-in"
                />
                <div className="p-3 space-y-2.5 flex-1 flex flex-col justify-between">
                  <p className="text-xs text-slate-200 line-clamp-2 leading-5">{item.prompt}</p>
                  <div className="space-y-2">
                    <div className="text-[11px] text-slate-400 font-mono">
                      {item.aspectRatio} · {item.style}
                    </div>
                    {confirmDeleteId === item.id ? (
                      <div className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-white/10">
                        <span className="text-rose-200">حذف الصورة؟</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void deleteGalleryItem(item.id)}
                            className="px-2 py-0.5 rounded bg-rose-500/30 text-rose-100 hover:bg-rose-500/45"
                          >
                            نعم
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-0.5 rounded bg-white/10 text-slate-300"
                          >
                            لا
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between pt-1 border-t border-white/10">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => downloadDataUrl(item.imageDataUrl, `dabberha-${item.id}`)}
                            aria-label="تنزيل الصورة"
                            title="تنزيل"
                            className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-sky-400/20 text-slate-300 hover:text-sky-200"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              loadImageIntoEditor(item.imageDataUrl, `gallery-${item.id}.png`, 'edit')
                            }
                            aria-label="تعديل الصورة في الاستوديو"
                            title="تعديل"
                            className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-violet-500/20 text-slate-300 hover:text-violet-200"
                          >
                            <Wand2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          aria-label="حذف الصورة من المعرض"
                          title="حذف"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Lightbox Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
          role="dialog"
          aria-modal="true"
          aria-label="معاينة الصورة"
        >
          <div className="max-w-5xl max-h-[90vh] flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
            <img
              src={lightboxImage}
              alt="معاينة الصورة بالحجم الكامل"
              className="max-h-[80vh] max-w-full rounded-2xl border border-sky-400/30 object-contain"
            />
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => downloadDataUrl(lightboxImage, 'dabberha-full')}
                className="px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>تنزيل بالجودة الأصلية</span>
              </button>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="px-4 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 inline-flex items-center gap-1.5"
              >
                <X className="w-4 h-4" />
                <span>إغلاق</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
