import React, { useState } from 'react';
import { AlertCircle, Check, Copy, Film, Loader2, RefreshCw, Sparkles, Square } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAbortableTask } from '../../hooks/useAbortableTask';
import { parseJsonResponse, requireJsonResponse } from '../../utils/safeJson';

interface VideoScene {
  timeRange: string;
  visualAr: string;
  videoPromptEn: string;
  narrationAr: string;
  onScreenText: string;
}

interface VideoStoryboard {
  titleAr: string;
  hookAr: string;
  voiceoverScript: string;
  scenes: VideoScene[];
  youtubeIdeasAr: string[];
  musicAndSfxAr: string;
}

export function VideoStudioView() {
  const { apiFetch, refreshProfile } = useAuth();
  const [format, setFormat] = useState('Shorts / Reels / TikTok');
  const [contentType, setContentType] = useState('إعلاني وتسويقي');
  const [duration, setDuration] = useState('30 ثانية');
  const [aspectRatio, setAspectRatio] = useState('9:16');
  const [language, setLanguage] = useState('العربية (لهجة عراقية سلسة)');
  const [voiceoverStyle, setVoiceoverStyle] = useState('حماسي وسريع');
  const [idea, setIdea] = useState('');

  const task = useAbortableTask(38_000);
  const [renderBusy, setRenderBusy] = useState(false);
  const [serviceNotice, setServiceNotice] = useState<string | null>(null);
  const [storyboard, setStoryboard] = useState<VideoStoryboard | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<string | null>(null);

  const executeStoryboard = async () => {
    if (!idea.trim()) {
      task.setError('يرجى كتابة فكرة الفيديو المطلوب إعداده.');
      return;
    }
    setServiceNotice(null);
    await task.run(async (signal) => {
      const res = await apiFetch('/api/ai/video-script', {
        method: 'POST',
        signal,
        body: JSON.stringify({
          format,
          contentType,
          duration,
          aspectRatio,
          language,
          voiceoverStyle,
          idea: idea.trim(),
        }),
      });
      const data = await requireJsonResponse<{ storyboard: VideoStoryboard }>(
        res,
        'تعذّر إنشاء خطة الفيديو.'
      );
      setStoryboard(data.storyboard);
      void refreshProfile();
    });
  };

  const handleGenerateStoryboard = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeStoryboard();
  };

  const handleDirectVideoRender = async () => {
    setRenderBusy(true);
    setServiceNotice(null);
    try {
      const res = await apiFetch('/api/ai/video-render', {
        method: 'POST',
        body: JSON.stringify({ idea, duration, aspectRatio }),
      });
      const parsed = await parseJsonResponse<{ error?: string }>(
        res,
        'خدمة تصيير الفيديو المباشر غير مفعّلة حالياً.'
      );
      if (!parsed.ok) {
        setServiceNotice(parsed.errorAr || 'خدمة تصيير الفيديو المباشر غير مفعّلة حالياً.');
      }
    } catch {
      setServiceNotice('تعذّر الاتصال بخدمة تصيير الفيديو.');
    } finally {
      setRenderBusy(false);
    }
  };

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedIdx(key);
    setTimeout(() => setCopiedIdx(null), 1600);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Video Configuration Form */}
      <form
        onSubmit={handleGenerateStoryboard}
        className="lg:col-span-5 rounded-2xl bg-[#0D1018] border border-white/10 p-5 space-y-4 h-fit"
      >
        <div>
          <label htmlFor="vid-format" className="block text-xs font-medium text-slate-300 mb-1.5">
            نوع الفيديو والمنصة
          </label>
          <select
            id="vid-format"
            value={format}
            onChange={(e) => setFormat(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400"
          >
            <option>Shorts / Reels / TikTok</option>
            <option>فيديو يوتيوب احترافي</option>
            <option>تحويل النص إلى فيديو (Storyboard)</option>
            <option>تحويل الصورة إلى فيديو</option>
            <option>فيديو إعلاني تجاري</option>
            <option>فيديو تعليمي وشرح</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="vid-duration" className="block text-xs font-medium text-slate-300 mb-1.5">
              مدة الفيديو
            </label>
            <select
              id="vid-duration"
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400"
            >
              <option>15 ثانية</option>
              <option>30 ثانية</option>
              <option>60 ثانية</option>
              <option>3 دقائق</option>
              <option>10 دقائق (يوتيوب)</option>
            </select>
          </div>
          <div>
            <label htmlFor="vid-ratio" className="block text-xs font-medium text-slate-300 mb-1.5">
              أبعاد الفيديو
            </label>
            <select
              id="vid-ratio"
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400"
            >
              <option value="9:16">9:16 (عمودي - Shorts/Reels)</option>
              <option value="16:9">16:9 (أفقي - YouTube)</option>
              <option value="1:1">1:1 (مربع - إعلانات)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="vid-type" className="block text-xs font-medium text-slate-300 mb-1.5">
              نوع المحتوى
            </label>
            <select
              id="vid-type"
              value={contentType}
              onChange={(e) => setContentType(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400"
            >
              <option>إعلاني وتسويقي</option>
              <option>تعليمي وتقني</option>
              <option>قصصي وثائقي</option>
              <option>مراجعة منتجات</option>
              <option>ترفيهي سريع</option>
            </select>
          </div>
          <div>
            <label htmlFor="vid-voice" className="block text-xs font-medium text-slate-300 mb-1.5">
              أسلوب التعليق الصوتي
            </label>
            <select
              id="vid-voice"
              value={voiceoverStyle}
              onChange={(e) => setVoiceoverStyle(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400"
            >
              <option>حماسي وسريع</option>
              <option>هادئ واحترافي</option>
              <option>قصصي مشوّق</option>
              <option>ودود باللهجة اليومية</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="vid-lang" className="block text-xs font-medium text-slate-300 mb-1.5">
            لغة السيناريو
          </label>
          <select
            id="vid-lang"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400"
          >
            <option>العربية (لهجة عراقية سلسة)</option>
            <option>العربية الفصحى</option>
            <option>العربية البيضاء</option>
            <option>English</option>
          </select>
        </div>

        <div>
          <label htmlFor="vid-idea" className="block text-xs font-medium text-slate-300 mb-1.5">
            فكرة الفيديو أو المنتج
          </label>
          <textarea
            id="vid-idea"
            rows={4}
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder="مثال: إعلان سريع لمتجر إلكترونيات يوضح ميزة التوصيل خلال 24 ساعة وضمان سنة كاملة..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
        </div>

        {task.error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{task.error}</span>
            </div>
            <button
              type="button"
              onClick={() => void executeStoryboard()}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>إعادة المحاولة</span>
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {task.busy ? (
            <button
              type="button"
              onClick={task.stop}
              className="py-2.5 px-4 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 font-semibold text-sm flex items-center justify-center gap-2"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>إيقاف ({task.elapsedSec}ث)</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={task.busy}
              className="py-2.5 px-4 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              <span>إنشاء السيناريو والمشاهد</span>
            </button>
          )}

          <button
            type="button"
            disabled={renderBusy}
            onClick={handleDirectVideoRender}
            className="py-2.5 px-4 rounded-xl border border-white/15 bg-[#07090F] hover:border-violet-400/50 text-slate-200 font-medium text-sm flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {renderBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Film className="w-4 h-4 text-violet-400" />}
            <span>تصيير فيديو مباشر</span>
          </button>
        </div>
      </form>

      {/* Output Area */}
      <div className="lg:col-span-7 rounded-2xl bg-[#0D1018] border border-white/10 p-5 sm:p-6 space-y-5">
        {serviceNotice && (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-400/30 text-amber-100 text-xs sm:text-sm leading-7 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <span>{serviceNotice}</span>
          </div>
        )}

        {storyboard ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold text-white">{storyboard.titleAr}</h2>
                <p className="text-xs text-sky-400 mt-1">الخطّاف الافتتاحي (أول 3 ثوانٍ): {storyboard.hookAr}</p>
              </div>
              <button
                type="button"
                onClick={() => void copyText('script', storyboard.voiceoverScript)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs text-slate-200"
              >
                {copiedIdx === 'script' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>نسخ التعليق الصوتي</span>
              </button>
            </div>

            <div className="rounded-xl bg-[#07090F] border border-white/10 p-4">
              <h3 className="text-xs font-semibold text-slate-400 mb-2">نص التعليق الصوتي الكامل</h3>
              <p className="text-sm text-slate-200 leading-7 whitespace-pre-wrap">{storyboard.voiceoverScript}</p>
            </div>

            <div className="space-y-3">
              <h3 className="font-display text-base font-bold text-white">تقطيع المشاهد (Storyboard)</h3>
              {storyboard.scenes?.map((scene, idx) => (
                <div key={idx} className="rounded-xl bg-[#07090F] border border-white/[0.08] p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-sky-400 tabular-nums">{scene.timeRange}</span>
                    <button
                      type="button"
                      onClick={() => void copyText(`scene-${idx}`, scene.videoPromptEn)}
                      className="text-slate-400 hover:text-sky-300 inline-flex items-center gap-1"
                    >
                      {copiedIdx === `scene-${idx}` ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>نسخ برومبت المشهد</span>
                    </button>
                  </div>
                  <p className="text-sm text-white font-medium">{scene.visualAr}</p>
                  <p className="text-xs text-slate-300">التعليق: {scene.narrationAr}</p>
                  {scene.onScreenText && (
                    <p className="text-xs text-violet-300">النص على الشاشة: «{scene.onScreenText}»</p>
                  )}
                  <p className="text-[11px] font-mono text-slate-500 pt-1" dir="ltr">
                    {scene.videoPromptEn}
                  </p>
                </div>
              ))}
            </div>

            {storyboard.musicAndSfxAr && (
              <div className="text-xs text-slate-400 border-t border-white/[0.08] pt-4">
                <strong className="text-slate-200">الموسيقى والمؤثرات الصوتية:</strong> {storyboard.musicAndSfxAr}
              </div>
            )}

            {storyboard.youtubeIdeasAr?.length > 0 && (
              <div className="border-t border-white/[0.08] pt-4">
                <h3 className="text-xs font-semibold text-slate-400 mb-2">أفكار مقاطع متابعة ليوتيوب</h3>
                <ul className="list-disc pr-5 space-y-1 text-sm text-slate-300">
                  {storyboard.youtubeIdeasAr.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl overflow-hidden border border-white/10 h-56 bg-[#07090F]">
              <img
                src="/src/assets/images/studio_video_preview_1795802350593.jpg"
                alt="استوديو إنتاج الفيديو والسيناريو"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <h2 className="font-display text-lg font-bold text-white">استوديو التخطيط والسيناريو المرئي</h2>
            <p className="text-sm text-slate-400 leading-7">
              حدّد مدة الفيديو، أبعاده، نوع المحتوى، وأسلوب التعليق الصوتي، وسيقوم المحرك ببناء سيناريو كامل مقسم بالثواني مع أوامر بصرية جاهزة للمونتاج أو مزودات توليد الفيديو.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
