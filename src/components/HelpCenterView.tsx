import React, { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Headphones,
  HelpCircle,
  Loader2,
  Send,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { FAQ_ITEMS, HELP_GUIDES } from '../data/platformData';
import { requireJsonResponse } from '../utils/safeJson';
import type { AppRoute } from './Navbar';
import {
  ExtendedResponsiveBannerSlot,
  ExtendedSmartLinkCard,
} from './ExtendedAdPlacement';
import { SmartLinkPromoCard } from './SmartLinkPromoCard';

interface HelpCenterViewProps {
  onNavigate?: (next: AppRoute) => void;
}

export function HelpCenterView({ onNavigate }: HelpCenterViewProps) {
  const { user, apiFetch } = useAuth();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [email, setEmail] = useState(user?.email || '');
  const [category, setCategory] = useState<'support' | 'billing' | 'bug' | 'abuse' | 'feature'>('support');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await apiFetch('/api/public/support', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          category,
          subject: subject.trim(),
          message: message.trim(),
        }),
      });
      const data = await requireJsonResponse<{ message?: string }>(res, 'تعذّر إرسال الرسالة.');
      setSuccessMsg(data.message || 'تم إرسال رسالتك إلى فريق الدعم بنجاح.');
      setSubject('');
      setMessage('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء الإرسال.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white">مركز المساعدة والدعم</h1>
          <p className="text-sm sm:text-base text-slate-400 mt-2 leading-7">
            شروحات واضحة لاستخدام الأدوات، إدارة الحسابات، الاشتراكات، والتواصل المباشر مع فريق دعم دبّرها AI.
          </p>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate({ page: 'support' })}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl neon-btn-primary text-sm font-semibold"
          >
            <Headphones className="w-4 h-4" />
            <span>فتح تذكرة دعم فني ومحادثة مباشرة</span>
          </button>
        )}
      </div>

      {/* Step-by-Step Guides */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {HELP_GUIDES.map((guide) => (
          <div key={guide.id} className="rounded-2xl glass-card neon-card-hover p-6 space-y-3">
            <div className="flex items-center gap-2.5 text-sky-400">
              <BookOpen className="w-4 h-4 shrink-0" />
              <h2 className="font-display text-lg font-bold text-white">{guide.title}</h2>
            </div>
            <ol className="list-decimal pr-5 space-y-2 text-sm text-slate-300 leading-7">
              {guide.steps.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          </div>
        ))}
      </section>

      {/* FAQ + Contact Support Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <section className="lg:col-span-6 space-y-4">
          <div className="flex items-center gap-2 text-white">
            <HelpCircle className="w-5 h-5 text-sky-400" />
            <h2 className="font-display text-2xl font-bold">الأسئلة الشائعة</h2>
          </div>

          <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full py-4 flex items-center justify-between gap-4 text-right text-white hover:text-sky-300"
                  >
                    <span className="font-display text-sm sm:text-base font-semibold">{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${
                        isOpen ? 'rotate-180 text-sky-400' : ''
                      }`}
                    />
                  </button>
                  {isOpen && <p className="pb-4 text-sm text-slate-400 leading-7">{item.a}</p>}
                </div>
              );
            })}
          </div>
        </section>

        {/* Support Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-6 rounded-2xl glass-panel p-6 space-y-4"
        >
          <div>
            <h2 className="font-display text-xl font-bold text-white">التواصل مع الدعم أو إرسال بلاغ</h2>
            <p className="text-xs text-slate-400 mt-1">
              يُحفظ طلبك مباشرة في نظام البلاغات ليتابعه فريق الإدارة.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="sup-email" className="block text-xs text-slate-300 mb-1.5">البريد الإلكتروني</label>
              <input
                id="sup-email"
                type="email"
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="name@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white text-left focus:outline-none focus:border-sky-400"
              />
            </div>
            <div>
              <label htmlFor="sup-cat" className="block text-xs text-slate-300 mb-1.5">نوع الطلب</label>
              <select
                id="sup-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as typeof category)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white"
              >
                <option value="support">دعم فني وحسابات</option>
                <option value="billing">الاشتراكات والترقية</option>
                <option value="bug">الإبلاغ عن عطل تقني</option>
                <option value="feature">اقتراح ميزة جديدة</option>
                <option value="abuse">بلاغ مخالفة</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="sup-subject" className="block text-xs text-slate-300 mb-1.5">عنوان الموضوع</label>
            <input
              id="sup-subject"
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              required
              placeholder="مثال: استفسار حول تفعيل الباقة المتقدمة"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white focus:outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label htmlFor="sup-msg" className="block text-xs text-slate-300 mb-1.5">تفاصيل رسالتك</label>
            <textarea
              id="sup-msg"
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              required
              placeholder="اشرح مشكلتك أو طلبك بالتفصيل..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white focus:outline-none focus:border-sky-400"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 px-4 rounded-xl neon-btn-primary font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>إرسال إلى فريق الدعم</span>
          </button>
        </form>
      </div>

      {/* Extended Ad Network Responsive Banner (468x60 desktop / 320x50 mobile — disabled by default) */}
      <ExtendedResponsiveBannerSlot placementKey="help_center" />

      {/* Independent Admin-Controlled Smart Link #1 Placement (Preserved) */}
      <SmartLinkPromoCard pageKey="help_center" />

      {/* Independent Admin-Controlled Smart Link #2 Placement (Disabled by default) */}
      <ExtendedSmartLinkCard placementKey="help_center" />
    </main>
  );
}
