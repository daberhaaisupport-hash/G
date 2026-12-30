import React, { useState } from 'react';
import {
  CalendarClock,
  Check,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Languages,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Video,
} from 'lucide-react';
import type {
  PromotionCampaign,
  PromotionCommunity,
  PromotionPlatform,
  VideoStoryboardSpec,
} from '../../utils/globalPromotionLogic';

export interface EnrichedCampaign extends PromotionCampaign {
  postCount: number;
  publishedCount: number;
  realVisits: number;
  realConversions: number;
  sampleUtmUrl: string;
}

interface CampaignsViewProps {
  campaigns: EnrichedCampaign[];
  platforms: PromotionPlatform[];
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
  onCreatePostForCampaign: (campaignId: string, platformSlug: string) => void;
}

export function PromotionCampaignManagerView({
  campaigns,
  platforms,
  apiFetch,
  onRefresh,
  onNotify,
  onCreatePostForCampaign,
}: CampaignsViewProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    objective: '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10),
    targetPlatforms: ['telegram', 'x', 'linkedin'],
    targetCountries: 'GLOBAL, IQ, SA, AE, US',
    targetLanguages: 'ar, en',
    landingPath: '/',
    status: 'active' as PromotionCampaign['status'],
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await apiFetch('/api/promotion/admin/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name,
          objective: form.objective,
          status: form.status,
          startDate: form.startDate,
          endDate: form.endDate,
          targetPlatforms: form.targetPlatforms,
          targetCountries: form.targetCountries.split(',').map((s) => s.trim()).filter(Boolean),
          targetLanguages: form.targetLanguages.split(',').map((s) => s.trim()).filter(Boolean),
          landingPath: form.landingPath,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'تعذّر إنشاء الحملة.', true);
        return;
      }
      onNotify(`تم إنشاء الحملة "${data.campaign.name}" بنجاح.`);
      setShowCreate(false);
      setForm({ ...form, name: '', objective: '' });
      await onRefresh();
    } finally {
      setCreating(false);
    }
  };

  const handleStatusChange = async (id: string, status: PromotionCampaign['status']) => {
    const res = await apiFetch(`/api/promotion/admin/campaigns/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      onNotify('تم تحديث حالة الحملة.');
      await onRefresh();
    }
  };

  const handleDelete = async (id: string) => {
    const res = await apiFetch(`/api/promotion/admin/campaigns/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      onNotify('تم حذف الحملة.');
      await onRefresh();
    }
  };

  const copyUtm = (id: string, url: string) => {
    void navigator.clipboard?.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <div className="space-y-5">
      <div className="glass-panel rounded-2xl p-4 border border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white">إدارة الحملات التسويقية ({campaigns.length})</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            تضم الحملات الأساسية الست لمنصة DABERHA AI مع روابط UTM فريدة وقياس حقيقي للزيارات والتحويلات.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>حملة جديدة</span>
        </button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="glass-panel rounded-2xl p-5 border border-sky-500/25 grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="اسم الحملة (مثال: حملة إطلاق أدوات البرمجة)"
            className="px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
          />
          <input
            required
            value={form.landingPath}
            onChange={(e) => setForm({ ...form, landingPath: e.target.value })}
            placeholder="مسار الهبوط (/ أو /download أو /tools)"
            className="px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white font-mono"
          />
          <textarea
            required
            rows={2}
            value={form.objective}
            onChange={(e) => setForm({ ...form, objective: e.target.value })}
            placeholder="الهدف التسويقي والجمهور المستهدف..."
            className="md:col-span-2 px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
          />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">تاريخ البدء</label>
              <input
                type="date"
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">تاريخ الانتهاء</label>
              <input
                type="date"
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">الدول المستهدفة</label>
              <input
                value={form.targetCountries}
                onChange={(e) => setForm({ ...form, targetCountries: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">اللغات</label>
              <input
                value={form.targetLanguages}
                onChange={(e) => setForm({ ...form, targetLanguages: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
              />
            </div>
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] text-slate-400 mb-1.5">المنصات المستهدفة</label>
            <div className="flex flex-wrap gap-1.5">
              {platforms.slice(0, 18).map((p) => {
                const active = form.targetPlatforms.includes(p.slug);
                return (
                  <button
                    key={p.slug}
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        targetPlatforms: active
                          ? form.targetPlatforms.filter((s) => s !== p.slug)
                          : [...form.targetPlatforms, p.slug],
                      })
                    }
                    className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer transition-colors ${
                      active
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                        : 'bg-slate-950/60 border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="md:col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-3 py-1.5 text-xs text-slate-400 cursor-pointer">
              إلغاء
            </button>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer"
            >
              {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>حفظ الحملة</span>
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {campaigns.map((c) => (
          <div key={c.id} className="glass-panel rounded-2xl p-5 border border-white/10 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-white">{c.name}</h4>
                  <p className="text-[11px] text-slate-400 mt-0.5">{c.objective}</p>
                </div>
                <select
                  value={c.status}
                  onChange={(e) => void handleStatusChange(c.id, e.target.value as PromotionCampaign['status'])}
                  className="px-2.5 py-1 rounded-lg bg-slate-950/80 border border-white/15 text-[11px] text-sky-200"
                >
                  <option value="active">نشطة</option>
                  <option value="draft">مسودة</option>
                  <option value="paused">متوقفة</option>
                  <option value="completed">مكتملة</option>
                </select>
              </div>

              <div className="grid grid-cols-4 gap-2 py-2.5 border-y border-white/5 text-center">
                <div>
                  <div className="text-sm font-bold text-white tabular-nums">{c.postCount}</div>
                  <div className="text-[10px] text-slate-400">المنشورات</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-sky-300 tabular-nums">{c.publishedCount}</div>
                  <div className="text-[10px] text-slate-400">المنشورة</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-emerald-300 tabular-nums">{c.realVisits}</div>
                  <div className="text-[10px] text-slate-400">زيارات UTM</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-indigo-300 tabular-nums">{c.realConversions}</div>
                  <div className="text-[10px] text-slate-400">التسجيلات</div>
                </div>
              </div>

              <div className="text-[11px] text-slate-400 space-y-1">
                <div>
                  الفترة: <span className="text-slate-200 tabular-nums">{c.startDate} → {c.endDate}</span> · اللغات:{' '}
                  <span className="text-slate-200 uppercase">{c.targetLanguages.join(', ')}</span>
                </div>
                <div>
                  المنصات: <span className="text-slate-300">{c.targetPlatforms.join(' · ')}</span>
                </div>
                <div className="flex items-center gap-2 bg-slate-950/70 px-2.5 py-1.5 rounded-lg border border-white/5">
                  <span className="truncate font-mono text-[10px] text-sky-300 flex-1" dir="ltr">
                    {c.sampleUtmUrl}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyUtm(c.id, c.sampleUtmUrl)}
                    className="text-slate-300 hover:text-white cursor-pointer shrink-0"
                    title="نسخ رابط UTM"
                  >
                    {copiedId === c.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => onCreatePostForCampaign(c.id, c.targetPlatforms[0] || 'telegram')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 text-xs font-medium cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>توليد منشور لهذه الحملة</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(c.id)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                title="حذف الحملة"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface ContentGeneratorProps {
  platforms: PromotionPlatform[];
  campaigns: EnrichedCampaign[];
  communities: PromotionCommunity[];
  initialPlatformSlug: string;
  initialCampaignId: string | null;
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function PromotionContentGeneratorView({
  platforms,
  campaigns,
  communities,
  initialPlatformSlug,
  initialCampaignId,
  apiFetch,
  onRefresh,
  onNotify,
}: ContentGeneratorProps) {
  const [platformSlug, setPlatformSlug] = useState(initialPlatformSlug || 'telegram');
  const [campaignId, setCampaignId] = useState<string>(initialCampaignId || campaigns[0]?.id || '');
  const [communityId, setCommunityId] = useState<string>('');
  const [language, setLanguage] = useState('ar');
  const [targetCountry, setTargetCountry] = useState('GLOBAL');
  const [brief, setBrief] = useState(
    'التعريف بمنصة DABERHA AI للذكاء الاصطناعي المجاني وتطبيق Android 1.0.3 وميزة QR Quick Login.'
  );
  const [includeVideo, setIncludeVideo] = useState(true);

  const [generating, setGenerating] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [generatingImg, setGeneratingImg] = useState(false);
  const [savingPost, setSavingPost] = useState(false);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [hashtagsText, setHashtagsText] = useState('DaberhaAI, AITools, AndroidApp');
  const [utmUrl, setUtmUrl] = useState('');
  const [manualPublishUrl, setManualPublishUrl] = useState('');
  const [imagePrompt, setImagePrompt] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [videoSpec, setVideoSpec] = useState<VideoStoryboardSpec | null>(null);
  const [scheduledAt, setScheduledAt] = useState('');
  const [copiedFull, setCopiedFull] = useState(false);

  const platformCommunities = communities.filter((c) => c.platformSlug === platformSlug);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const res = await apiFetch('/api/promotion/admin/content/generate', {
        method: 'POST',
        body: JSON.stringify({
          platformSlug,
          campaignId: campaignId || null,
          topicOrBrief: brief,
          language,
          targetCountry,
          includeVideoStoryboard: includeVideo,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'تعذّر توليد المحتوى.', true);
        return;
      }
      setTitle(data.title || '');
      setBody(data.body || '');
      setHashtagsText((data.hashtags || []).join(', '));
      setUtmUrl(data.utmUrl || '');
      setManualPublishUrl(data.manualPublishUrl || '');
      setImagePrompt(data.imagePrompt || '');
      setVideoSpec(data.videoSpec || null);
      onNotify(`تم توليد محتوى مخصص لمنصة ${platformSlug} (${data.engineUsed}).`);
    } finally {
      setGenerating(false);
    }
  };

  const handleTranslate = async (targetLang: string) => {
    if (!title && !body) return;
    setTranslating(true);
    try {
      const res = await apiFetch('/api/promotion/admin/content/translate', {
        method: 'POST',
        body: JSON.stringify({ title, body, targetLanguage: targetLang }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'فشلت الترجمة.', true);
        return;
      }
      setTitle(data.title);
      setBody(data.body);
      setLanguage(targetLang);
      onNotify(`تمت الترجمة إلى (${targetLang}) مع الحفاظ على روابط UTM.`);
    } finally {
      setTranslating(false);
    }
  };

  const handleGenerateImage = async () => {
    const promptToUse =
      imagePrompt.trim() ||
      'Modern dark navy and luminous electric blue promotional visual for DABERHA AI multilingual workspace, clean editorial tech design';
    setGeneratingImg(true);
    try {
      const res = await apiFetch('/api/promotion/admin/content/generate-image', {
        method: 'POST',
        body: JSON.stringify({
          englishPrompt: promptToUse,
          aspectRatio: platformSlug === 'tiktok' || platformSlug === 'instagram' ? '9:16' : '16:9',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'تعذّر توليد الصورة المجانية حالياً.', true);
        return;
      }
      setImageDataUrl(data.imageDataUrl);
      onNotify(`تم توليد الصورة الترويجية مجاناً عبر ${data.provider}.`);
    } finally {
      setGeneratingImg(false);
    }
  };

  const handleSaveAndOptionallyPublish = async (publishImmediately: boolean) => {
    if (!title.trim() || !body.trim()) {
      onNotify('يرجى توليد أو كتابة عنوان ونص المنشور أولاً.', true);
      return;
    }
    setSavingPost(true);
    try {
      const hashtags = hashtagsText
        .split(/[,\s]+/)
        .map((h) => h.replace(/^#+/, '').trim())
        .filter(Boolean);

      const res = await apiFetch('/api/promotion/admin/posts', {
        method: 'POST',
        body: JSON.stringify({
          campaignId: campaignId || null,
          platformSlug,
          communityId: communityId || null,
          language,
          targetCountry,
          title,
          body,
          hashtags,
          utmUrl: utmUrl || undefined,
          imageDataUrl,
          imagePrompt: imagePrompt || null,
          videoSpec,
          scheduledAt: !publishImmediately && scheduledAt ? new Date(scheduledAt).toISOString() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'تم رفض حفظ المنشور.', true);
        return;
      }

      if (publishImmediately && data.post?.id) {
        const pubRes = await apiFetch(`/api/promotion/admin/posts/${encodeURIComponent(data.post.id)}/publish`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
        const pubData = await pubRes.json();
        if (!pubRes.ok) {
          onNotify(pubData.error || 'تعذّر النشر.', true);
        } else if (pubData.post?.status === 'published') {
          onNotify(`تم النشر المباشر بنجاح عبر API الرسمي على ${platformSlug}!`);
        } else {
          onNotify(
            `المنشور جاهز للنشر اليدوي السريع في جدول النشر (${pubData.post?.errorMessage || 'افتح رابط المشاركة الرسمي'}).`
          );
        }
      } else {
        onNotify(scheduledAt ? 'تمت جدولة المنشور في Publishing Scheduler بنجاح.' : 'تم حفظ المنشور كمسودة.');
      }
      await onRefresh();
    } finally {
      setSavingPost(false);
    }
  };

  const copyCompletePackage = () => {
    const tags = hashtagsText
      .split(/[,\s]+/)
      .map((h) => h.replace(/^#+/, '').trim())
      .filter(Boolean)
      .map((h) => `#${h}`)
      .join(' ');
    const full = `${title}\n\n${body}${utmUrl && !body.includes(utmUrl) ? `\n\n${utmUrl}` : ''}${tags ? `\n\n${tags}` : ''}`;
    void navigator.clipboard?.writeText(full);
    setCopiedFull(true);
    setTimeout(() => setCopiedFull(false), 1800);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left Column: Controls & AI Generator */}
      <div className="lg:col-span-7 glass-panel rounded-2xl p-5 border border-white/10 space-y-4">
        <div>
          <h3 className="text-base font-bold text-white">مولّد المحتوى الترويجي متعدد المنصات ($0 مجاني)</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            توليد نصوص مخصصة لكل منصة، ترجمة لعدة لغات، تصميم صور ترويجية مجانية، وسيناريو فيديو قصير متكامل.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-slate-300 mb-1">المنصة المستهدفة</label>
            <select
              value={platformSlug}
              onChange={(e) => {
                setPlatformSlug(e.target.value);
                setCommunityId('');
              }}
              className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
            >
              {platforms.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.name} ({p.publishMode === 'direct_api' ? 'API مباشر' : 'يدوي مجهّز'})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-300 mb-1">الحملة المرتبطة</label>
            <select
              value={campaignId}
              onChange={(e) => setCampaignId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
            >
              <option value="">بدون حملة محددة</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-300 mb-1">اللغة</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
            >
              <option value="ar">العربية (Arabic)</option>
              <option value="en">English</option>
              <option value="fr">Français</option>
              <option value="es">Español</option>
              <option value="de">Deutsch</option>
              <option value="tr">Türkçe</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-300 mb-1">الدولة / الجمهور المستهدف</label>
            <input
              value={targetCountry}
              onChange={(e) => setTargetCountry(e.target.value)}
              placeholder="GLOBAL / IQ / SA / US"
              className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
            />
          </div>
          {platformCommunities.length > 0 && (
            <div className="sm:col-span-2">
              <label className="block text-[11px] text-slate-300 mb-1">المجتمع المستهدف (اختياري — يفحص سياسة الترويج تلقائياً)</label>
              <select
                value={communityId}
                onChange={(e) => setCommunityId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
              >
                <option value="">نشر عام على المنصة</option>
                {platformCommunities.map((comm) => (
                  <option key={comm.id} value={comm.id}>
                    {comm.name} — [{comm.promotionPolicy === 'allowed' ? 'مسموح' : comm.promotionPolicy === 'restricted' ? 'مقيد' : 'ممنوع الترويج'}]
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div>
          <label className="block text-[11px] text-slate-300 mb-1">الفكرة أو الرسالة الترويجية</label>
          <textarea
            rows={2}
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeVideo}
              onChange={(e) => setIncludeVideo(e.target.checked)}
              className="rounded border-white/20 bg-slate-900"
            />
            <span>توليد سيناريو فيديو ترويجي قصير (Reels / Shorts / TikTok)</span>
          </label>
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>توليد المحتوى والهاشتاغات وUTM</span>
          </button>
        </div>

        {/* Editable Draft Area */}
        <div className="space-y-3 pt-3 border-t border-white/10">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="عنوان المنشور..."
            className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs font-semibold text-white"
          />
          <textarea
            rows={5}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="نص المنشور المخصص للمنصة..."
            className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-slate-100 leading-relaxed"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              value={hashtagsText}
              onChange={(e) => setHashtagsText(e.target.value)}
              placeholder="الهاشتاغات (مفصولة بفاصلة)"
              className="px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-sky-300"
            />
            <input
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className="px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
            />
          </div>

          {/* Quick Translation & Promo Image Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
              <Languages className="w-3.5 h-3.5" /> ترجمة فورية:
            </span>
            {(['ar', 'en', 'fr', 'es', 'tr'] as const).map((langCode) => (
              <button
                key={langCode}
                type="button"
                disabled={translating || !body}
                onClick={() => void handleTranslate(langCode)}
                className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] text-slate-200 uppercase cursor-pointer disabled:opacity-40"
              >
                {langCode}
              </button>
            ))}
            <button
              type="button"
              disabled={generatingImg}
              onClick={() => void handleGenerateImage()}
              className="ms-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl neon-btn-glass text-xs text-sky-200 cursor-pointer disabled:opacity-50"
            >
              {generatingImg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
              <span>توليد صورة ترويجية مجانية</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="button"
              disabled={savingPost}
              onClick={() => void handleSaveAndOptionallyPublish(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-glass text-xs text-white cursor-pointer"
            >
              <CalendarClock className="w-3.5 h-3.5" />
              <span>{scheduledAt ? 'جدولة المنشور' : 'حفظ كمسودة'}</span>
            </button>
            <button
              type="button"
              disabled={savingPost}
              onClick={() => void handleSaveAndOptionallyPublish(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer"
            >
              {savingPost ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>نشر الآن (API مباشر أو تجهيز يدوي)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Right Column: Live Post Preview + Storyboard + Manual Share Handoff */}
      <div className="lg:col-span-5 space-y-4">
        <div className="glass-panel rounded-2xl p-5 border border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-white">معاينة المنشور قبل النشر</h4>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={copyCompletePackage}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] text-slate-200 cursor-pointer"
              >
                {copiedFull ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>نسخ كامل</span>
              </button>
              {manualPublishUrl && (
                <a
                  href={manualPublishUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-[11px] text-sky-200"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>فتح رابط النشر</span>
                </a>
              )}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/75 border border-white/10 space-y-3">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="font-semibold text-sky-300">DABERHA AI</span>
              <span className="font-mono">{platformSlug} · {language.toUpperCase()} · {targetCountry}</span>
            </div>
            {imageDataUrl && (
              <img
                src={imageDataUrl}
                alt="DABERHA AI Promo Visual"
                className="w-full rounded-xl border border-white/10 object-cover max-h-56"
              />
            )}
            <div className="text-sm font-bold text-white">{title || 'سيظهر عنوان المنشور هنا...'}</div>
            <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed">
              {body || 'اضغط "توليد المحتوى والهاشتاغات وUTM" للحصول على منشور مخصص جاهز للمعاينة.'}
            </p>
            {hashtagsText && (
              <div className="text-[11px] text-sky-400">
                {hashtagsText
                  .split(/[,\s]+/)
                  .map((h) => h.replace(/^#+/, '').trim())
                  .filter(Boolean)
                  .map((h) => `#${h}`)
                  .join(' ')}
              </div>
            )}
            {utmUrl && (
              <div className="text-[10px] font-mono text-slate-400 break-all border-t border-white/5 pt-2" dir="ltr">
                {utmUrl}
              </div>
            )}
          </div>
        </div>

        {videoSpec && (
          <div className="glass-panel rounded-2xl p-4 border border-white/10 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <Video className="w-4 h-4 text-sky-400" />
              <span>سيناريو الفيديو الترويجي القصير ({videoSpec.durationSec}s · {videoSpec.aspectRatio})</span>
            </div>
            <p className="text-xs text-sky-200">{videoSpec.hookAr}</p>
            <div className="space-y-2">
              {videoSpec.scenes.map((sc, i) => (
                <div key={i} className="p-2.5 rounded-xl bg-slate-950/60 border border-white/5 text-[11px] space-y-0.5">
                  <div className="font-mono text-sky-300">{sc.secondRange} — {sc.onScreenCaption}</div>
                  <div className="text-slate-300">{sc.voiceoverText}</div>
                  <div className="text-slate-500">المشهد: {sc.visualDirection}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
