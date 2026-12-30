import { useEffect, useState } from 'react';
import {
  Briefcase,
  Check,
  Copy,
  Download,
  Loader2,
  Palette,
  PenTool,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { requireJsonResponse } from '../../utils/safeJson';
import { MarkdownRenderer } from '../MarkdownRenderer';
import type { PmSharedProps } from './types';

// ==========================================
// BRAND STUDIO
// ==========================================

interface BrandKitPayload {
  brandStory?: string;
  taglineAr?: string;
  taglineEn?: string;
  logoPromptEn?: string;
  palette?: Array<{ name: string; hex: string; usage: string }>;
  fonts?: {
    arabicHeading?: string;
    arabicBody?: string;
    englishHeading?: string;
    englishBody?: string;
  };
  businessCardSpec?: string;
  socialCoversSpec?: string;
  adsAndPostersCopy?: string[];
  packagingSpec?: string;
  presentationTemplateSpec?: string;
}

export function BrandStudioTab({
  apiFetch,
  activeProject,
  provider,
  selectedModel,
  starterPrompt,
  onRefreshActiveProject,
}: PmSharedProps) {
  const [brandName, setBrandName] = useState('');
  const [industry, setIndustry] = useState('');
  const [vibe, setVibe] = useState(starterPrompt || 'عصري فاخر بلمسات سيان وبنفسجي');
  const [generateLogo, setGenerateLogo] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    brandKit: BrandKitPayload;
    logoImageUrl: string | null;
    logoStatusAr: string;
  } | null>(null);

  useEffect(() => {
    if (starterPrompt && !vibe) setVibe(starterPrompt);
  }, [starterPrompt, vibe]);

  const handleGenerate = async () => {
    if (!brandName.trim() || !industry.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/pm/brand/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandName: brandName.trim(),
          industry: industry.trim(),
          vibe: vibe.trim(),
          generateLogo,
          projectId: activeProject?.id,
          provider,
          model: selectedModel || undefined,
        }),
      });
      const data = await requireJsonResponse<{
        brandKit: BrandKitPayload;
        logoImageUrl: string | null;
        logoStatusAr: string;
      }>(res, 'تعذّر توليد الهوية البصرية.');
      setResult(data);
      if (activeProject) void onRefreshActiveProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر توليد الهوية البصرية حالياً.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-cyan-500/20 bg-[#0B1020]/90 p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <Palette className="w-5 h-5 text-cyan-400" />
          <div>
            <h2 className="font-display text-lg font-bold text-white">BRAND STUDIO — استوديو الهوية والتصميم</h2>
            <p className="text-xs text-slate-400">
              شعار حقيقي عبر محرك الصور، لوحة ألوان HEX، خطوط عربية وإنجليزية، بطاقات عمل، أغلفة سوشيال، إعلانات، تغليف، وقوالب عروض.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <input
            value={brandName}
            onChange={(e) => setBrandName(e.target.value)}
            placeholder="اسم العلامة التجارية (مثال: دجلة روست)"
            className="rounded-xl bg-slate-950/80 border border-white/15 px-4 py-2.5 text-sm text-white placeholder:text-slate-500"
          />
          <input
            value={industry}
            onChange={(e) => setIndustry(e.target.value)}
            placeholder="المجال (مثال: قهوة مختصة / تقنية / عقارات)"
            className="rounded-xl bg-slate-950/80 border border-white/15 px-4 py-2.5 text-sm text-white placeholder:text-slate-500"
          />
        </div>

        <textarea
          rows={2}
          value={vibe}
          onChange={(e) => setVibe(e.target.value)}
          placeholder="الطابع البصري المطلوب، الجمهور المستهدف، الألوان المفضلة..."
          className="w-full rounded-xl bg-slate-950/80 border border-white/15 px-4 py-2.5 text-sm text-white placeholder:text-slate-500"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={generateLogo}
              onChange={(e) => setGenerateLogo(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>توليد صورة شعار فعلية عبر محرك الصور</span>
          </label>
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={loading || !brandName.trim() || !industry.trim()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 hover:from-cyan-400 hover:to-violet-500 disabled:opacity-50 text-white font-bold text-sm cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{loading ? 'جاري بناء الهوية...' : 'توليد الهوية الكاملة'}</span>
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200">
            {error}
          </div>
        )}
      </div>

      {result && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Logo & Palette */}
          <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">الشعار الفعلي</h3>
              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={loading}
                className="inline-flex items-center gap-1 text-xs text-cyan-300 hover:text-cyan-200 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>إعادة التوليد</span>
              </button>
            </div>
            {result.logoImageUrl ? (
              <div className="space-y-2">
                <img
                  src={result.logoImageUrl}
                  alt={brandName}
                  className="w-full aspect-square object-cover rounded-xl border border-white/15 bg-slate-950"
                />
                <a
                  href={result.logoImageUrl}
                  download={`${brandName || 'brand'}-logo.png`}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-cyan-200 text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تنزيل الشعار</span>
                </a>
              </div>
            ) : (
              <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs text-amber-200">
                {result.logoStatusAr}
              </div>
            )}

            <div className="space-y-2 pt-2 border-t border-white/10">
              <h4 className="text-xs font-bold text-cyan-300">لوحة الألوان</h4>
              <div className="space-y-2">
                {(result.brandKit.palette || []).map((c, idx) => (
                  <div key={idx} className="flex items-center gap-3 rounded-lg bg-slate-950/70 p-2 border border-white/10">
                    <span
                      className="w-8 h-8 rounded-lg border border-white/20 shrink-0"
                      style={{ backgroundColor: c.hex }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white">{c.name}</div>
                      <div className="text-[11px] text-slate-400 truncate">{c.usage}</div>
                    </div>
                    <span className="font-mono text-xs text-cyan-300" dir="ltr">
                      {c.hex}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Complete Brand Guide */}
          <div className="lg:col-span-2 rounded-2xl border border-white/10 bg-[#0B1020]/90 p-5 space-y-4">
            <div className="border-b border-white/10 pb-3">
              <h3 className="font-display text-lg font-bold text-white">{brandName}</h3>
              {result.brandKit.taglineAr && <p className="text-sm text-cyan-300 mt-1">{result.brandKit.taglineAr}</p>}
              {result.brandKit.taglineEn && (
                <p className="text-xs text-violet-300 font-mono mt-0.5" dir="ltr">
                  {result.brandKit.taglineEn}
                </p>
              )}
              {result.brandKit.brandStory && (
                <p className="text-xs text-slate-300 mt-2 leading-relaxed">{result.brandKit.brandStory}</p>
              )}
            </div>

            {result.brandKit.fonts && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-lg bg-slate-950/70 border border-white/10 p-2.5">
                  <div className="text-slate-400 text-[10px]">خط العناوين العربي</div>
                  <div className="text-white font-semibold mt-0.5">{result.brandKit.fonts.arabicHeading}</div>
                </div>
                <div className="rounded-lg bg-slate-950/70 border border-white/10 p-2.5">
                  <div className="text-slate-400 text-[10px]">خط النصوص العربي</div>
                  <div className="text-white font-semibold mt-0.5">{result.brandKit.fonts.arabicBody}</div>
                </div>
                <div className="rounded-lg bg-slate-950/70 border border-white/10 p-2.5">
                  <div className="text-slate-400 text-[10px]">English Heading</div>
                  <div className="text-white font-semibold mt-0.5">{result.brandKit.fonts.englishHeading}</div>
                </div>
                <div className="rounded-lg bg-slate-950/70 border border-white/10 p-2.5">
                  <div className="text-slate-400 text-[10px]">English Body</div>
                  <div className="text-white font-semibold mt-0.5">{result.brandKit.fonts.englishBody}</div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {result.brandKit.businessCardSpec && (
                <div className="rounded-xl bg-slate-950/70 border border-white/10 p-3.5 space-y-1">
                  <div className="font-bold text-cyan-300">بطاقة العمل</div>
                  <p className="text-slate-300 leading-relaxed">{result.brandKit.businessCardSpec}</p>
                </div>
              )}
              {result.brandKit.socialCoversSpec && (
                <div className="rounded-xl bg-slate-950/70 border border-white/10 p-3.5 space-y-1">
                  <div className="font-bold text-violet-300">أغلفة السوشيال ميديا</div>
                  <p className="text-slate-300 leading-relaxed">{result.brandKit.socialCoversSpec}</p>
                </div>
              )}
              {result.brandKit.packagingSpec && (
                <div className="rounded-xl bg-slate-950/70 border border-white/10 p-3.5 space-y-1">
                  <div className="font-bold text-cyan-300">تغليف المنتجات</div>
                  <p className="text-slate-300 leading-relaxed">{result.brandKit.packagingSpec}</p>
                </div>
              )}
              {result.brandKit.presentationTemplateSpec && (
                <div className="rounded-xl bg-slate-950/70 border border-white/10 p-3.5 space-y-1">
                  <div className="font-bold text-violet-300">قالب العروض التقديمية</div>
                  <p className="text-slate-300 leading-relaxed">{result.brandKit.presentationTemplateSpec}</p>
                </div>
              )}
            </div>

            {Array.isArray(result.brandKit.adsAndPostersCopy) && result.brandKit.adsAndPostersCopy.length > 0 && (
              <div className="rounded-xl bg-slate-950/70 border border-white/10 p-3.5 space-y-1.5">
                <div className="text-xs font-bold text-emerald-300">أفكار إعلانات وبوسترات جاهزة</div>
                <ul className="list-disc pr-4 space-y-1 text-xs text-slate-200">
                  {result.brandKit.adsAndPostersCopy.map((ad, i) => (
                    <li key={i}>{ad}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ==========================================
// BUSINESS MASTER
// ==========================================

const BUSINESS_MODULES = [
  { id: 'business_plan', labelAr: 'خطة عمل شاملة' },
  { id: 'feasibility', labelAr: 'دراسة جدوى أولية' },
  { id: 'competitors', labelAr: 'تحليل المنافسين' },
  { id: 'market_analysis', labelAr: 'تحليل السوق' },
  { id: 'marketing_plan', labelAr: 'خطة تسويق' },
  { id: 'product_descriptions', labelAr: 'أوصاف منتجات' },
  { id: 'ad_campaigns', labelAr: 'حملات إعلانية' },
  { id: 'cost_revenue', labelAr: 'التكاليف والأرباح' },
  { id: 'reports', labelAr: 'تقارير تنفيذية' },
  { id: 'growth_plan', labelAr: 'خطة نمو وتوسع' },
] as const;

export function BusinessMasterTab({
  apiFetch,
  activeProject,
  provider,
  selectedModel,
  speedMode,
  starterPrompt,
  onRefreshActiveProject,
}: PmSharedProps) {
  const [moduleType, setModuleType] = useState<(typeof BUSINESS_MODULES)[number]['id']>('business_plan');
  const [region, setRegion] = useState('العراق والشرق الأوسط');
  const [currency, setCurrency] = useState('IQD / USD');
  const [prompt, setPrompt] = useState(starterPrompt || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [content, setContent] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/pm/business/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          moduleType,
          prompt: prompt.trim(),
          region,
          currency,
          projectId: activeProject?.id,
          provider,
          model: selectedModel || undefined,
          mode: speedMode,
        }),
      });
      const data = await requireJsonResponse<{ content: string; assumptionsNoticeAr: string }>(res);
      setContent(data.content);
      setNotice(data.assumptionsNoticeAr);
      if (activeProject) void onRefreshActiveProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر توليد الدراسة حالياً.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-cyan-500/20 bg-[#0B1020]/90 p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <Briefcase className="w-5 h-5 text-cyan-400" />
          <div>
            <h2 className="font-display text-lg font-bold text-white">BUSINESS MASTER — مركز الأعمال ودراسات الجدوى</h2>
            <p className="text-xs text-slate-400">
              خطط أعمال، جدوى أولية، منافسين، تسويق، تكاليف وإيرادات مع تمييز شفاف للافتراضات والتقديرات.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {BUSINESS_MODULES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setModuleType(m.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                moduleType === m.id
                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
              }`}
            >
              {m.labelAr}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            placeholder="السوق المستهدف"
            className="rounded-xl bg-slate-950/80 border border-white/15 px-3.5 py-2 text-sm text-white"
          />
          <input
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            placeholder="العملة (IQD / USD)"
            className="rounded-xl bg-slate-950/80 border border-white/15 px-3.5 py-2 text-sm text-white"
          />
        </div>

        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="صف مشروعك التجاري، رأس المال التقريبي، الفئة المستهدفة، والمنتجات أو الخدمات..."
          className="w-full rounded-xl bg-slate-950/80 border border-white/15 px-4 py-3 text-sm text-white placeholder:text-slate-500"
        />

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={loading || !prompt.trim()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{loading ? 'جاري إعداد التحليل...' : 'توليد مستند الأعمال'}</span>
          </button>
        </div>
        {error && <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</div>}
      </div>

      {content && (
        <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-5 space-y-3">
          {notice && (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              {notice}
            </div>
          )}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(content).catch(() => {});
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'تم النسخ' : 'نسخ التقرير'}</span>
            </button>
          </div>
          <MarkdownRenderer content={content} />
        </div>
      )}
    </div>
  );
}

// ==========================================
// CONTENT FACTORY
// ==========================================

const CONTENT_TYPES = [
  { id: 'article', labelAr: 'مقال احترافي' },
  { id: 'social_posts', labelAr: 'منشورات سوشيال' },
  { id: 'youtube_script', labelAr: 'سكربت يوتيوب' },
  { id: 'shorts_script', labelAr: 'سكربت شورتس / ريلز' },
  { id: 'ad_copy', labelAr: 'نصوص إعلانية' },
  { id: 'titles_descriptions', labelAr: 'عناوين وأوصاف SEO' },
  { id: 'hashtags', labelAr: 'هاشتاغات مستهدفة' },
  { id: 'story', labelAr: 'قصة وسيناريو' },
  { id: 'creative_ideas', labelAr: 'أفكار محتوى إبداعية' },
  { id: 'paraphrase', labelAr: 'إعادة صياغة' },
  { id: 'multi_style_rewrite', labelAr: 'تحويل لعدة أساليب' },
  { id: 'creator_template', labelAr: 'قالب صانع محتوى متكامل' },
] as const;

export function ContentFactoryTab({
  apiFetch,
  activeProject,
  provider,
  selectedModel,
  speedMode,
  starterPrompt,
  onRefreshActiveProject,
}: PmSharedProps) {
  const [contentType, setContentType] = useState<(typeof CONTENT_TYPES)[number]['id']>('youtube_script');
  const [dialect, setDialect] = useState<'arabic_msa' | 'iraqi' | 'english'>('arabic_msa');
  const [tone, setTone] = useState('مشوّق واحترافي');
  const [topic, setTopic] = useState(starterPrompt || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [content, setContent] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleGenerate = async () => {
    if (!topic.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/pm/content/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contentType,
          topic: topic.trim(),
          dialect,
          tone,
          projectId: activeProject?.id,
          provider,
          model: selectedModel || undefined,
          mode: speedMode,
        }),
      });
      const data = await requireJsonResponse<{ content: string }>(res);
      setContent(data.content);
      if (activeProject) void onRefreshActiveProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر توليد المحتوى.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-violet-500/20 bg-[#0B1020]/90 p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <PenTool className="w-5 h-5 text-violet-400" />
          <div>
            <h2 className="font-display text-lg font-bold text-white">CONTENT FACTORY — مصنع المحتوى الإبداعي</h2>
            <p className="text-xs text-slate-400">
              مقالات، يوتيوب، شورتس، إعلانات، قصص، إعادة صياغة وتحويل أساليب بالعربية الفصحى والعراقية والإنجليزية.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {CONTENT_TYPES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setContentType(c.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                contentType === c.id
                  ? 'border-violet-400/60 bg-violet-500/20 text-violet-200'
                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
              }`}
            >
              {c.labelAr}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <select
            value={dialect}
            onChange={(e) => setDialect(e.target.value as 'arabic_msa' | 'iraqi' | 'english')}
            className="rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2 text-sm text-white"
          >
            <option value="arabic_msa">العربية الفصحى</option>
            <option value="iraqi">اللهجة العراقية</option>
            <option value="english">English</option>
          </select>
          <input
            value={tone}
            onChange={(e) => setTone(e.target.value)}
            placeholder="النبرة (رسمية / تسويقية / مشوّقة / تعليمية)"
            className="rounded-xl bg-slate-950/80 border border-white/15 px-3.5 py-2 text-sm text-white"
          />
        </div>

        <textarea
          rows={3}
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="اكتب موضوع المحتوى أو الصق النص المراد إعادة صياغته..."
          className="w-full rounded-xl bg-slate-950/80 border border-white/15 px-4 py-3 text-sm text-white placeholder:text-slate-500"
        />

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={loading || !topic.trim()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 text-white font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{loading ? 'جاري الكتابة...' : 'توليد المحتوى الآن'}</span>
          </button>
        </div>
        {error && <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</div>}
      </div>

      {content && (
        <div className="rounded-2xl border border-white/10 bg-[#0B1020]/90 p-5 space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(content).catch(() => {});
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'تم النسخ' : 'نسخ المحتوى'}</span>
            </button>
          </div>
          <MarkdownRenderer content={content} />
        </div>
      )}
    </div>
  );
}
