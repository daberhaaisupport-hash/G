import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  ConnectedAccountPublic,
  PlatformCategoryMeta,
  PromotionPlatform,
  PromotionPlatformCategory,
} from '../../utils/globalPromotionLogic';

interface PlatformsSectionProps {
  platforms: PromotionPlatform[];
  categories: PlatformCategoryMeta[];
  accounts: ConnectedAccountPublic[];
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
  onSelectForContent: (platformSlug: string) => void;
}

export function PromotionAllPlatformsView({
  platforms,
  categories,
  accounts,
  apiFetch,
  onRefresh,
  onNotify,
  onSelectForContent,
}: PlatformsSectionProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [modeFilter, setModeFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [discovering, setDiscovering] = useState(false);
  const [discoverFocus, setDiscoverFocus] = useState('AI tools, Android apps, SaaS directories');
  const [showAddForm, setShowAddForm] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newPlatform, setNewPlatform] = useState({
    name: '',
    category: 'ai_communities' as PromotionPlatformCategory,
    websiteUrl: '',
    submitOrShareUrl: '',
    policyNotesAr: '',
  });

  const connectedSet = useMemo(
    () => new Set(accounts.filter((a) => a.status === 'connected').map((a) => a.platformSlug)),
    [accounts]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return platforms.filter((p) => {
      if (selectedCategory !== 'all' && p.category !== selectedCategory) return false;
      if (modeFilter !== 'all' && p.publishMode !== modeFilter) return false;
      if (q) {
        const hay = `${p.name} ${p.slug} ${p.policyNotesAr} ${p.websiteUrl}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [platforms, selectedCategory, modeFilter, searchQuery]);

  const handleDiscover = async () => {
    setDiscovering(true);
    try {
      const res = await apiFetch('/api/promotion/admin/platforms/discover', {
        method: 'POST',
        body: JSON.stringify({ focus: discoverFocus }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'تعذّر اكتشاف منصات جديدة.', true);
        return;
      }
      onNotify(
        data.added?.length > 0
          ? `تم اكتشاف وإضافة ${data.added.length} منصات جديدة بنجاح (${data.engineUsed}).`
          : 'قاعدة البيانات محدّثة بالفعل ولم يتم العثور على منصات غير مكررة في هذه الدورة.'
      );
      await onRefresh();
    } catch {
      onNotify('تعذّر الاتصال بمحرك الاكتشاف حالياً.', true);
    } finally {
      setDiscovering(false);
    }
  };

  const handleAddCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdding(true);
    try {
      const res = await apiFetch('/api/promotion/admin/platforms', {
        method: 'POST',
        body: JSON.stringify({
          ...newPlatform,
          submitOrShareUrl: newPlatform.submitOrShareUrl || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'تعذّر إضافة المنصة.', true);
        return;
      }
      onNotify(`تمت إضافة منصة "${data.platform.name}" إلى قاعدة البيانات.`);
      setNewPlatform({
        name: '',
        category: 'ai_communities',
        websiteUrl: '',
        submitOrShareUrl: '',
        policyNotesAr: '',
      });
      setShowAddForm(false);
      await onRefresh();
    } catch {
      onNotify('حدث خطأ أثناء إضافة المنصة.', true);
    } finally {
      setAdding(false);
    }
  };

  const categoryLabelMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.labelAr])),
    [categories]
  );

  return (
    <div className="space-y-5">
      <div className="glass-panel rounded-2xl p-4 border border-white/10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">
              محرك اكتشاف جميع منصات الترويج ({platforms.length} منصة ضمن {categories.length} فئة)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              قاعدة بيانات قابلة للتحديث المستمر تصنّف المنصات بوضوح بين النشر المباشر الرسمي API والمنصات التي تتطلب موافقة أو نشر يدوي مجهّز.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة منصة يدوياً</span>
            </button>
            <button
              type="button"
              disabled={discovering}
              onClick={() => void handleDiscover()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {discovering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>اكتشاف منصات جديدة بالذكاء الاصطناعي</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث عن منصة (Reddit, Product Hunt, Telegram...)"
              className="w-full ps-9 pe-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/50"
            />
          </div>
          <div className="md:col-span-3">
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400/50"
            >
              <option value="all">كل الفئات ({categories.length})</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.labelAr}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400/50"
            >
              <option value="all">كل أوضاع النشر</option>
              <option value="direct_api">نشر مباشر API</option>
              <option value="oauth_approval_required">يتطلب موافقة OAuth</option>
              <option value="manual_handoff">نشر يدوي مجهّز</option>
            </select>
          </div>
          <div className="md:col-span-3">
            <input
              type="text"
              value={discoverFocus}
              onChange={(e) => setDiscoverFocus(e.target.value)}
              placeholder="مجال الاكتشاف الذكي..."
              className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-400/50"
            />
          </div>
        </div>

        {showAddForm && (
          <form onSubmit={handleAddCustom} className="p-4 rounded-xl bg-slate-950/60 border border-sky-500/20 grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              required
              value={newPlatform.name}
              onChange={(e) => setNewPlatform({ ...newPlatform, name: e.target.value })}
              placeholder="اسم المنصة (مثال: Peerlist)"
              className="px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
            />
            <select
              value={newPlatform.category}
              onChange={(e) => setNewPlatform({ ...newPlatform, category: e.target.value as PromotionPlatformCategory })}
              className="px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.labelAr}</option>
              ))}
            </select>
            <input
              required
              type="url"
              value={newPlatform.websiteUrl}
              onChange={(e) => setNewPlatform({ ...newPlatform, websiteUrl: e.target.value })}
              placeholder="رابط الموقع الرسمي https://..."
              className="px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
            />
            <input
              type="url"
              value={newPlatform.submitOrShareUrl}
              onChange={(e) => setNewPlatform({ ...newPlatform, submitOrShareUrl: e.target.value })}
              placeholder="رابط النشر / الإدراج الرسمي (اختياري) https://..."
              className="px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
            />
            <input
              value={newPlatform.policyNotesAr}
              onChange={(e) => setNewPlatform({ ...newPlatform, policyNotesAr: e.target.value })}
              placeholder="ملاحظات سياسة النشر والامتثال..."
              className="md:col-span-2 px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white"
            />
            <div className="md:col-span-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={adding}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer"
              >
                {adding && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>حفظ المنصة</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Platforms Table — clean high-density scannable directory */}
      <div className="glass-panel rounded-2xl border border-white/10 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="bg-slate-950/70 text-slate-400 border-b border-white/10">
              <tr>
                <th className="py-3 px-4 font-semibold text-start">المنصة</th>
                <th className="py-3 px-3 font-semibold text-start">الفئة</th>
                <th className="py-3 px-3 font-semibold text-start">وضع النشر</th>
                <th className="py-3 px-3 font-semibold text-start">حالة الربط</th>
                <th className="py-3 px-3 font-semibold text-start">سياسة المنصة</th>
                <th className="py-3 px-4 font-semibold text-end">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filtered.map((p) => {
                const isConnected = connectedSet.has(p.slug);
                return (
                  <tr key={p.slug} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-white">{p.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">{p.slug} · {p.characterLimit.toLocaleString()} حرف</div>
                    </td>
                    <td className="py-3 px-3 text-slate-300 whitespace-nowrap">
                      {categoryLabelMap.get(p.category) || p.category}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {p.publishMode === 'direct_api' ? (
                        <span className="text-sky-300 font-medium">API مباشر رسمي</span>
                      ) : p.publishMode === 'oauth_approval_required' ? (
                        <span className="text-amber-300 font-medium">يتطلب موافقة OAuth + يدوي</span>
                      ) : (
                        <span className="text-slate-300 font-medium">نشر يدوي مجهّز</span>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {isConnected ? (
                        <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> مربوط ومُتحقق
                        </span>
                      ) : p.supportsDirectApi ? (
                        <span className="text-slate-400">غير مربوط بعد</span>
                      ) : (
                        <span className="text-slate-500">يدوي / غير مربوط</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-400 max-w-xs">
                      <p className="line-clamp-2 leading-relaxed">{p.policyNotesAr}</p>
                    </td>
                    <td className="py-3 px-4 text-end whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectForContent(p.slug)}
                          className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 text-[11px] font-medium cursor-pointer"
                        >
                          تجهيز منشور
                        </button>
                        <a
                          href={p.submitOrShareUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
                          title="فتح الرابط الرسمي للمنصة"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    لا توجد منصات مطابقة لمعايير البحث الحالية.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface ConnectedAccountsProps {
  platforms: PromotionPlatform[];
  accounts: ConnectedAccountPublic[];
  apiFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function PromotionConnectedAccountsView({
  platforms,
  accounts,
  apiFetch,
  onRefresh,
  onNotify,
}: ConnectedAccountsProps) {
  const directPlatforms = useMemo(() => platforms.filter((p) => p.supportsDirectApi), [platforms]);
  const approvalPlatforms = useMemo(() => platforms.filter((p) => !p.supportsDirectApi), [platforms]);

  const [selectedSlug, setSelectedSlug] = useState<string>(directPlatforms[0]?.slug || 'telegram');
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [busySlug, setBusySlug] = useState<string | null>(null);

  const selectedPlatform = useMemo(
    () => directPlatforms.find((p) => p.slug === selectedSlug) || directPlatforms[0],
    [directPlatforms, selectedSlug]
  );

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlatform) return;
    setSaving(true);
    try {
      const res = await apiFetch('/api/promotion/admin/accounts', {
        method: 'POST',
        body: JSON.stringify({
          platformSlug: selectedPlatform.slug,
          credentials: formValues,
        }),
      });
      const data = await res.json();
      if (data.account?.status === 'connected') {
        onNotify(`تم الربط والتحقق الحي بنجاح من ${selectedPlatform.name} (${data.account.accountLabel}).`);
        setFormValues({});
      } else {
        onNotify(
          data.account?.lastError || data.error || 'فشل التحقق الحي من بيانات الاتصال — لم يتم تفعيل الربط.',
          true
        );
      }
      await onRefresh();
    } catch {
      onNotify('تعذّر تنفيذ التحقق الحي من الاتصال.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleReverify = async (slug: string) => {
    setBusySlug(slug);
    try {
      const res = await apiFetch(`/api/promotion/admin/accounts/${encodeURIComponent(slug)}/verify`, {
        method: 'POST',
      });
      const data = await res.json();
      if (data.account?.status === 'connected') {
        onNotify(`الاتصال الحي مع ${data.account.platformName} يعمل بنجاح.`);
      } else {
        onNotify(data.account?.lastError || data.error || 'فشل إعادة التحقق من الحساب.', true);
      }
      await onRefresh();
    } finally {
      setBusySlug(null);
    }
  };

  const handleDisconnect = async (slug: string) => {
    setBusySlug(slug);
    try {
      const res = await apiFetch(`/api/promotion/admin/accounts/${encodeURIComponent(slug)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        onNotify(`تم فصل الحساب وحذف بيانات الاعتماد المشفرة لمنصة ${slug}.`);
        await onRefresh();
      }
    } finally {
      setBusySlug(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Connect Official API Form */}
        <div className="lg:col-span-5 glass-panel rounded-2xl p-5 border border-white/10 space-y-4">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-sky-400" />
            <div>
              <h3 className="text-sm font-bold text-white">ربط حساب رسمي للنشر المباشر</h3>
              <p className="text-[11px] text-slate-400">
                تُشفّر جميع الرموز والمفاتيح بـ AES-256-GCM على الخادم فقط وتُفحص فعلياً قبل اعتمادها.
              </p>
            </div>
          </div>

          <form onSubmit={handleConnect} className="space-y-3">
            <div>
              <label className="block text-[11px] text-slate-300 mb-1">المنصة الرسمية المدعومة</label>
              <select
                value={selectedSlug}
                onChange={(e) => {
                  setSelectedSlug(e.target.value);
                  setFormValues({});
                }}
                className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white"
              >
                {directPlatforms.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.name} ({p.officialApiType})
                  </option>
                ))}
              </select>
            </div>

            {selectedPlatform && (
              <>
                <p className="text-[11px] text-slate-400 leading-relaxed bg-slate-950/50 p-3 rounded-xl border border-white/5">
                  {selectedPlatform.policyNotesAr}
                </p>
                {selectedPlatform.credentialFields.map((field) => (
                  <div key={field.key}>
                    <label className="block text-[11px] text-slate-300 mb-1">{field.labelAr}</label>
                    <input
                      type={field.secret ? 'password' : 'text'}
                      required={field.required}
                      autoComplete="off"
                      value={formValues[field.key] || ''}
                      onChange={(e) => setFormValues({ ...formValues, [field.key]: e.target.value })}
                      placeholder={field.placeholder}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/10 text-xs text-white placeholder:text-slate-500 font-mono"
                    />
                  </div>
                ))}
              </>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl neon-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
              <span>تشفير وربط وفحص الاتصال الحي</span>
            </button>
          </form>
        </div>

        {/* Right: Current Connected Accounts Status */}
        <div className="lg:col-span-7 space-y-4">
          <div className="glass-panel rounded-2xl p-5 border border-white/10 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">
                الحسابات المربوطة فعلياً ({accounts.filter((a) => a.status === 'connected').length})
              </h3>
              <span className="text-[11px] text-slate-400">لا يتم ادّعاء ربط أي منصة دون تحقق حي</span>
            </div>

            {accounts.length === 0 ? (
              <div className="py-8 text-center rounded-xl bg-slate-950/50 border border-dashed border-white/10 px-4">
                <p className="text-xs text-slate-300 font-medium">
                  لا توجد حسابات مربوطة حالياً (0 حسابات مفعّلة).
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  يمكنك ربط Telegram أو Discord أو Mastodon أو Dev.to أو Hashnode أو Bluesky من النموذج المجاور للنشر المباشر، أو استخدام النشر اليدوي المجهّز لبقية المنصات.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {accounts.map((acc) => (
                  <div
                    key={acc.platformSlug}
                    className="p-3.5 rounded-xl bg-slate-950/60 border border-white/10 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        {acc.status === 'connected' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <XCircle className="w-4 h-4 text-rose-400" />
                        )}
                        <span className="text-xs font-bold text-white">{acc.platformName}</span>
                        <span className="text-[11px] text-slate-400 font-mono">{acc.accountLabel}</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        الهدف: {acc.targetChannelOrHandle || '—'} · المفتاح: <span className="font-mono">{acc.maskedSecretHint}</span>
                        {acc.lastVerifiedAt && ` · آخر تحقق: ${new Date(acc.lastVerifiedAt).toLocaleString('ar-IQ')}`}
                      </div>
                      {acc.lastError && <p className="text-[11px] text-rose-300">{acc.lastError}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busySlug === acc.platformSlug}
                        onClick={() => void handleReverify(acc.platformSlug)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 text-[11px] cursor-pointer"
                      >
                        <RefreshCw className={`w-3 h-3 ${busySlug === acc.platformSlug ? 'animate-spin' : ''}`} />
                        <span>فحص</span>
                      </button>
                      <button
                        type="button"
                        disabled={busySlug === acc.platformSlug}
                        onClick={() => void handleDisconnect(acc.platformSlug)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-[11px] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>فصل</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="glass-panel rounded-2xl p-4 border border-white/10">
            <h4 className="text-xs font-bold text-slate-200 mb-2">
              منصات تتطلب موافقة OAuth / API رسمية ({approvalPlatforms.length} منصة — جاهزة للنشر اليدوي السريع)
            </h4>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              منصات مثل Reddit وFacebook وInstagram وTikTok وYouTube وX وLinkedIn وPinterest وProduct Hunt وHacker News لا تسمح بالنشر التلقائي دون موافقة رسمية أو تحظره بالكامل. يجهّز محرك DABERHA AI لها روابط المشاركة الرسمية والنص المنسّق والهاشتاغات ورابط UTM لنسخها ونشرها بضغطة زر دون أي مخالفة.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
