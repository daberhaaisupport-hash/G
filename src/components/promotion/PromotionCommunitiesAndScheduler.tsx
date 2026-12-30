import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Play,
  Plus,
  Send,
  ShieldBan,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  CommunityActivityLevel,
  CommunityPromotionPolicy,
  PromotionCommunity,
  PromotionEngineSettings,
  PromotionPost,
} from '../../utils/globalPromotionLogic';

interface CommunitiesViewProps {
  communities: PromotionCommunity[];
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function PromotionCommunitiesView({
  communities,
  apiFetch,
  onRefresh,
  onNotify,
}: CommunitiesViewProps) {
  const [policyFilter, setPolicyFilter] = useState<string>('all');
  const [discovering, setDiscovering] = useState(false);
  const [focus, setFocus] = useState('AI tools, tech builders, design, Android apps');
  const [showAdd, setShowAdd] = useState(false);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({
    name: '',
    platformSlug: 'reddit',
    url: '',
    topic: '',
    activityLevel: 'high' as CommunityActivityLevel,
    promotionPolicy: 'restricted' as CommunityPromotionPolicy,
    postingRulesAr: '',
    recommendedMethodAr: '',
  });

  const filtered = useMemo(() => {
    return communities.filter((c) => {
      if (policyFilter !== 'all' && c.promotionPolicy !== policyFilter) return false;
      return true;
    });
  }, [communities, policyFilter]);

  const handleDiscover = async () => {
    setDiscovering(true);
    try {
      const res = await apiFetch('/api/promotion/admin/communities/discover', {
        method: 'POST',
        body: JSON.stringify({ focus }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'تعذّر اكتشاف مجتمعات جديدة.', true);
        return;
      }
      onNotify(
        data.added?.length > 0
          ? `تم اكتشاف وإضافة ${data.added.length} مجتمعات نشطة جديدة (${data.engineUsed}).`
          : 'لا توجد مجتمعات جديدة غير مكررة في هذه الدورة.'
      );
      await onRefresh();
    } finally {
      setDiscovering(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdding(true);
    try {
      const res = await apiFetch('/api/promotion/admin/communities', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'تعذّر إضافة المجتمع.', true);
        return;
      }
      onNotify(`تمت إضافة المجتمع "${data.community.name}" بنجاح.`);
      setShowAdd(false);
      setForm({
        name: '',
        platformSlug: 'reddit',
        url: '',
        topic: '',
        activityLevel: 'high',
        promotionPolicy: 'restricted',
        postingRulesAr: '',
        recommendedMethodAr: '',
      });
      await onRefresh();
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="glass-panel rounded-2xl p-4 border border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">
              محرك اكتشاف المجتمعات النشطة ({communities.length} مجتمع)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              يعرض قوانين النشر وسياسة الترويج بوضوح — ويمنع النظام تلقائياً النشر في أي مجتمع يمنع الترويج.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة مجتمع</span>
            </button>
            <button
              type="button"
              disabled={discovering}
              onClick={() => void handleDiscover()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {discovering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>بحث واكتشاف مجتمعات جديدة</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={policyFilter}
            onChange={(e) => setPolicyFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
          >
            <option value="all">جميع السياسات ({communities.length})</option>
            <option value="allowed">ترويج مسموح ({communities.filter((c) => c.promotionPolicy === 'allowed').length})</option>
            <option value="restricted">ترويج مقيد بقواعد ({communities.filter((c) => c.promotionPolicy === 'restricted').length})</option>
            <option value="prohibited">ممنوع الترويج — محظور تلقائياً ({communities.filter((c) => c.promotionPolicy === 'prohibited').length})</option>
          </select>
          <input
            value={focus}
            onChange={(e) => setFocus(e.target.value)}
            placeholder="مجال البحث اليومي عن المجتمعات..."
            className="flex-1 min-w-[220px] px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-slate-200"
          />
        </div>

        {showAdd && (
          <form onSubmit={handleAdd} className="p-4 rounded-xl bg-slate-950/60 border border-sky-500/20 grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="اسم المجتمع (مثال: r/ArabicAI)"
              className="px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
            />
            <input
              required
              type="url"
              value={form.url}
              onChange={(e) => setForm({ ...form, url: e.target.value })}
              placeholder="رابط المجتمع https://..."
              className="px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
            />
            <input
              required
              value={form.platformSlug}
              onChange={(e) => setForm({ ...form, platformSlug: e.target.value })}
              placeholder="معرف المنصة (reddit, discord, telegram...)"
              className="px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
            />
            <input
              required
              value={form.topic}
              onChange={(e) => setForm({ ...form, topic: e.target.value })}
              placeholder="التخصص / الموضوع"
              className="px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
            />
            <select
              value={form.promotionPolicy}
              onChange={(e) => setForm({ ...form, promotionPolicy: e.target.value as CommunityPromotionPolicy })}
              className="px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
            >
              <option value="allowed">الترويج مسموح وفق القواعد</option>
              <option value="restricted">ترويج مقيد (يدوي فقط)</option>
              <option value="prohibited">ممنوع الترويج (حظر تلقائي)</option>
            </select>
            <select
              value={form.activityLevel}
              onChange={(e) => setForm({ ...form, activityLevel: e.target.value as CommunityActivityLevel })}
              className="px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
            >
              <option value="very_high">نشاط مرتفع جداً</option>
              <option value="high">نشاط مرتفع</option>
              <option value="moderate">نشاط متوسط</option>
            </select>
            <input
              required
              value={form.postingRulesAr}
              onChange={(e) => setForm({ ...form, postingRulesAr: e.target.value })}
              placeholder="قوانين النشر في المجتمع..."
              className="md:col-span-2 px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
            />
            <input
              required
              value={form.recommendedMethodAr}
              onChange={(e) => setForm({ ...form, recommendedMethodAr: e.target.value })}
              placeholder="طريقة المشاركة المناسبة..."
              className="md:col-span-2 px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
            />
            <div className="md:col-span-2 flex justify-end gap-2">
              <button type="button" onClick={() => setShowAdd(false)} className="px-3 py-1.5 text-xs text-slate-400 cursor-pointer">
                إلغاء
              </button>
              <button type="submit" disabled={adding} className="px-4 py-1.5 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer">
                حفظ المجتمع
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="glass-panel rounded-2xl border border-white/10 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="bg-slate-950/70 text-slate-400 border-b border-white/10">
              <tr>
                <th className="py-3 px-4 text-start font-semibold">المجتمع والرابط</th>
                <th className="py-3 px-3 text-start font-semibold">الأعضاء والنشاط</th>
                <th className="py-3 px-3 text-start font-semibold">سياسة الترويج</th>
                <th className="py-3 px-3 text-start font-semibold">قوانين النشر وطريقة المشاركة</th>
                <th className="py-3 px-4 text-end font-semibold">فتح</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-white/[0.02]">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-white">{c.name}</div>
                    <div className="text-[11px] text-slate-400">{c.topic} · <span className="font-mono">{c.platformSlug}</span></div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="text-slate-200 font-medium">
                      {c.memberCount !== null ? c.memberCount.toLocaleString() : 'يُتحقق مباشرة'}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      النشاط: {c.activityLevel === 'very_high' ? 'مرتفع جداً' : c.activityLevel === 'high' ? 'مرتفع' : 'متوسط'}
                    </div>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    {c.promotionPolicy === 'allowed' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" /> مسموح وفق القواعد
                      </span>
                    ) : c.promotionPolicy === 'restricted' ? (
                      <span className="inline-flex items-center gap-1 text-amber-300 font-medium">
                        <AlertTriangle className="w-3.5 h-3.5" /> مقيد (يدوي فقط)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-rose-400 font-semibold">
                        <ShieldBan className="w-3.5 h-3.5" /> ممنوع الترويج (محظور)
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 max-w-md space-y-1">
                    <p className="text-slate-300 leading-relaxed">{c.postingRulesAr}</p>
                    <p className="text-[11px] text-sky-300">الموصى به: {c.recommendedMethodAr}</p>
                  </td>
                  <td className="py-3 px-4 text-end">
                    <a
                      href={c.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 text-[11px]"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>زيارة</span>
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface SchedulerViewProps {
  posts: PromotionPost[];
  settings: PromotionEngineSettings;
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function PromotionPublishingSchedulerView({
  posts,
  settings,
  apiFetch,
  onRefresh,
  onNotify,
}: SchedulerViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [runningDue, setRunningDue] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const publishedLast24h = useMemo(() => {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    return posts.filter((p) => p.status === 'published' && p.publishedAt && Date.parse(p.publishedAt) >= cutoff).length;
  }, [posts]);

  const handlePublish = async (postId: string, markManualCompleted = false) => {
    setBusyId(postId);
    try {
      const res = await apiFetch(`/api/promotion/admin/posts/${encodeURIComponent(postId)}/publish`, {
        method: 'POST',
        body: JSON.stringify({ markManualCompleted }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'تعذّر تنفيذ النشر.', true);
      } else if (data.post?.status === 'published') {
        onNotify(markManualCompleted ? 'تم توثيق اكتمال النشر اليدوي بنجاح.' : 'تم النشر بنجاح عبر API الرسمي!');
      } else {
        onNotify(data.post?.errorMessage || 'المنشور جاهز للنشر اليدوي السريع.');
      }
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleRunDue = async () => {
    setRunningDue(true);
    try {
      const res = await apiFetch('/api/promotion/admin/scheduler/run-due', { method: 'POST' });
      const data = await res.json();
      onNotify(`اكتملت دورة الجدولة: تم معالجة ${data.processed || 0} منشورات مستحقة.`);
      await onRefresh();
    } finally {
      setRunningDue(false);
    }
  };

  const handleDelete = async (postId: string) => {
    setBusyId(postId);
    try {
      const res = await apiFetch(`/api/promotion/admin/posts/${encodeURIComponent(postId)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        onNotify('تم حذف المنشور من جدول النشر.');
        await onRefresh();
      }
    } finally {
      setBusyId(null);
    }
  };

  const copyPostText = (post: PromotionPost) => {
    const tags = post.hashtags.map((h) => `#${h}`).join(' ');
    const text = `${post.title}\n\n${post.body}${post.body.includes(post.utmUrl) ? '' : `\n\n${post.utmUrl}`}${tags ? `\n\n${tags}` : ''}`;
    void navigator.clipboard?.writeText(text);
    setCopiedId(post.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <div className="space-y-5">
      <div className="glass-panel rounded-2xl p-4 border border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white">جدول النشر والضوابط اليومية ({posts.length} منشور)</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            الحد اليومي المستخدم خلال آخر 24 ساعة:{' '}
            <span className="text-sky-300 font-semibold tabular-nums">
              {publishedLast24h} / {settings.globalDailyPostLimit}
            </span>{' '}
            · الجدولة التلقائية: {settings.schedulerEnabled ? 'مفعّلة' : 'متوقفة'}
          </p>
        </div>
        <button
          type="button"
          disabled={runningDue}
          onClick={() => void handleRunDue()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
        >
          {runningDue ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          <span>تشغيل المنشورات المستحقة الآن</span>
        </button>
      </div>

      {posts.length === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center border border-white/10">
          <CalendarClock className="w-8 h-8 text-slate-500 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-200">لا توجد منشورات مجدولة أو محفوظة بعد</p>
          <p className="text-xs text-slate-400 mt-1">
            انتقل إلى تبويب Content Generator لتوليد منشور مخصص مع رابط UTM وحفظه أو جدولته هنا.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {posts.map((post) => (
            <div
              key={post.id}
              className="glass-panel rounded-2xl p-4 border border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-mono font-semibold text-sky-300 uppercase">{post.platformSlug}</span>
                  <span className="text-slate-500">·</span>
                  <span className="text-slate-400 uppercase">{post.language} / {post.targetCountry}</span>
                  <span className="text-slate-500">·</span>
                  <span
                    className={`font-semibold ${
                      post.status === 'published'
                        ? 'text-emerald-300'
                        : post.status === 'scheduled'
                          ? 'text-sky-300'
                          : post.status === 'manual_ready'
                            ? 'text-amber-300'
                            : post.status === 'blocked_policy' || post.status === 'failed'
                              ? 'text-rose-400'
                              : 'text-slate-300'
                    }`}
                  >
                    {post.status === 'published'
                      ? 'تم النشر'
                      : post.status === 'scheduled'
                        ? 'مجدول'
                        : post.status === 'manual_ready'
                          ? 'جاهز للنشر اليدوي'
                          : post.status === 'blocked_policy'
                            ? 'محظور بالسياسة'
                            : post.status === 'failed'
                              ? 'فشل النشر'
                              : 'مسودة'}
                  </span>
                  {post.scheduledAt && (
                    <span className="text-slate-400 tabular-nums">
                      موعد النشر: {new Date(post.scheduledAt).toLocaleString('ar-IQ')}
                    </span>
                  )}
                </div>
                <div className="text-sm font-bold text-white truncate">{post.title}</div>
                <p className="text-xs text-slate-300 line-clamp-2">{post.body}</p>
                {post.errorMessage && <p className="text-[11px] text-amber-300">{post.errorMessage}</p>}
                {post.externalPostUrl && (
                  <a
                    href={post.externalPostUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-emerald-300 hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" /> عرض المنشور المنشور
                  </a>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => copyPostText(post)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] text-slate-200 cursor-pointer"
                >
                  {copiedId === post.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>نسخ</span>
                </button>
                <a
                  href={post.manualPublishUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-[11px] text-sky-200"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>نشر يدوي</span>
                </a>
                {post.status !== 'published' && (
                  <>
                    <button
                      type="button"
                      disabled={busyId === post.id}
                      onClick={() => void handlePublish(post.id, false)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg neon-btn-primary text-[11px] font-semibold cursor-pointer"
                    >
                      {busyId === post.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                      <span>نشر API</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === post.id}
                      onClick={() => void handlePublish(post.id, true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-[11px] text-emerald-200 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>تم يدوياً</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={busyId === post.id}
                  onClick={() => void handleDelete(post.id)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  title="حذف"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
