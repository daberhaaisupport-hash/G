import { useEffect, useState, type MouseEvent } from 'react';
import {
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  FileCheck2,
  Headphones,
  Info,
  Loader2,
  Mail,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import { DABERHA_TRANSPARENCY_NOTE_AR } from '../utils/brandIdentity';
import { getCertificationsUiCopy } from '../utils/certificationsI18n';
import { parseJsonResponse } from '../utils/safeJson';
import { isSpaPrimaryClick } from '../utils/seoMetaLogic';
import { CertificateCard } from './certifications/CertificateCard';
import { CertificatePreviewModal } from './certifications/CertificatePreviewModal';
import type { CertificationItem } from './certifications/types';
import type { AppRoute } from './Navbar';
import {
  ExtendedResponsiveBannerSlot,
  ExtendedSmartLinkCard,
} from './ExtendedAdPlacement';
import { SmartLinkPromoCard } from './SmartLinkPromoCard';

export type LegalPageKind = 'about' | 'privacy' | 'terms' | 'contact';

interface LegalPagesViewProps {
  page: LegalPageKind;
  onNavigate: (next: AppRoute) => void;
}

const LEGAL_TABS: Array<{ id: LegalPageKind; href: string; labelAr: string }> = [
  { id: 'about', href: '/about', labelAr: 'من نحن' },
  { id: 'privacy', href: '/privacy', labelAr: 'سياسة الخصوصية' },
  { id: 'terms', href: '/terms', labelAr: 'شروط الاستخدام' },
  { id: 'contact', href: '/contact', labelAr: 'اتصل بنا' },
];

export function LegalPagesView({ page, onNavigate }: LegalPagesViewProps) {
  const { dictionaryCode } = useI18n();
  const certCopy = getCertificationsUiCopy(dictionaryCode);

  const handleLink = (e: MouseEvent<HTMLAnchorElement>, target: AppRoute) => {
    if (isSpaPrimaryClick(e)) {
      e.preventDefault();
      onNavigate(target);
    }
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      {/* Cross-navigation bar between trust & legal pages */}
      <nav
        aria-label="الصفحات التعريفية والقانونية"
        className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-4"
      >
        {LEGAL_TABS.map((tab) => {
          const active = tab.id === page;
          return (
            <a
              key={tab.id}
              href={tab.href}
              onClick={(e) => handleLink(e, { page: tab.id })}
              className={`px-4 py-2 rounded-xl text-sm font-medium transition-all ${
                active
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.05] border border-transparent'
              }`}
            >
              {tab.labelAr}
            </a>
          );
        })}
        <a
          href="/certifications"
          onClick={(e) => handleLink(e, { page: 'certifications' })}
          className="px-4 py-2 rounded-xl text-sm font-medium text-emerald-300 hover:text-emerald-200 hover:bg-white/[0.05] border border-transparent transition-all"
        >
          {certCopy.navLabel}
        </a>
        <a
          href="/guides"
          onClick={(e) => handleLink(e, { page: 'guides' })}
          className="px-4 py-2 rounded-xl text-sm font-medium text-slate-300 hover:text-white hover:bg-white/[0.05] border border-transparent transition-all"
        >
          الأدلة والمقالات
        </a>
      </nav>

      {page === 'about' && (
        <>
          <AboutSection onLink={handleLink} />
          <ExtendedResponsiveBannerSlot placementKey="about" />
          <SmartLinkPromoCard pageKey="about" />
          <ExtendedSmartLinkCard placementKey="about" />
        </>
      )}
      {page === 'privacy' && <PrivacySection onLink={handleLink} />}
      {page === 'terms' && <TermsSection onLink={handleLink} />}
      {page === 'contact' && <ContactSection onLink={handleLink} />}
    </main>
  );
}

interface SectionProps {
  onLink: (e: MouseEvent<HTMLAnchorElement>, target: AppRoute) => void;
}

function AboutSection({ onLink }: SectionProps) {
  return (
    <article className="space-y-8">
      <header className="space-y-4">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-sky-300">
          <Info className="w-4 h-4" />
          <span>التعريف بالمنصة</span>
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white leading-tight">
          من نحن – منصة DABERHA AI (دبّرها AI)
        </h1>
        <p className="text-base sm:text-lg text-slate-300 leading-8">
          منصة <strong className="text-white">DABERHA AI (دبّرها AI)</strong> هي منصة تقنية عربية متكاملة صُمّمت لتقريب أدوات الذكاء الاصطناعي العملية والمعرفة الرقمية الأصيلة للمستخدم العربي والعراقي في مساحة عمل واحدة واضحة، سريعة، وآمنة.
        </p>
      </header>

      <section className="glass-panel rounded-2xl p-6 sm:p-8 space-y-4">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-white">رسالتنا ورؤيتنا</h2>
        <p className="text-sm sm:text-base text-slate-300 leading-8">
          انطلقت فكرة دبّرها AI من حاجة حقيقية لاحظها الطلاب والمطورون وصنّاع المحتوى وأصحاب المشاريع في العالم العربي: تشتّت أدوات الذكاء الاصطناعي بين عشرات المواقع الإنجليزية المعقدة، وغياب الدعم الدقيق للغة العربية الفصحى واللهجة العراقية، إضافةً إلى صعوبة إيجاد أدلة عربية عملية تشرح كيفية استخدام هذه التقنيات بطريقة مسؤولة وفعّالة.
        </p>
        <p className="text-sm sm:text-base text-slate-300 leading-8">
          نسعى في DABERHA AI إلى توفير تجربة عربية متكاملة تجمع بين الأدوات التطبيقية اليومية وبين مكتبة مقالات وأدلة تعليمية أصلية تساعد المستخدم على رفع إنتاجيته في الدراسة، البرمجة، الصيانة التقنية، الترجمة، وصناعة المحتوى.
        </p>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="glass-card rounded-2xl p-6 space-y-3">
          <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-sky-400" />
            <span>ماذا تقدّم المنصة؟</span>
          </h3>
          <ul className="space-y-2.5 text-sm text-slate-300 leading-7">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0 mt-1.5" />
              <span>أكثر من 12 أداة واستوديو متخصص للمحادثة، البرمجة، التعليم، الترجمة، هندسة البرومبتات، وتشخيص أعطال الأجهزة.</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0 mt-1.5" />
              <span>مساحة PROJECT MASTER لتخطيط المشاريع البرمجية والتجارية وإعداد خطط التنفيذ والمعمارية.</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0 mt-1.5" />
              <span>مكتبة أدلة ومقالات تعليمية عربية مكتوبة بعناية لمساعدة القارئ على التطبيق العملي.</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0 mt-1.5" />
              <span>نظام دعم فني مباشر وتذاكر متابعة حقيقية مرتبطة بحساب المستخدم.</span>
            </li>
          </ul>
        </div>

        <div className="glass-card rounded-2xl p-6 space-y-3">
          <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <span>معايير الشفافية والجودة</span>
          </h3>
          <p className="text-sm text-slate-300 leading-7">
            نلتزم في DABERHA AI بالوضوح الكامل مع مستخدمينا في طريقة عمل المنصة ومصادر التشغيل. {DABERHA_TRANSPARENCY_NOTE_AR}
          </p>
          <p className="text-sm text-slate-300 leading-7">
            كما نحرص على مراجعة جميع الأدلة والمقالات التعليمية المنشورة في المنصة للتأكد من دقتها وفائدتها المباشرة للقارئ، ونشجّع المستخدمين دائماً على مراجعة المخرجات التقنية والطبية والقانونية قبل الاعتماد النهائي عليها.
          </p>
        </div>
      </section>

      {/* Verified International Certifications Section inside About Us */}
      <AboutCertificationsBlock onLink={onLink} />

      <section className="glass-panel rounded-2xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-white">استكشف أدلة المنصة أو تواصل معنا</h2>
          <p className="text-sm text-slate-400">
            يمكنك قراءة أحدث مقالاتنا التعليمية أو التواصل مباشرة مع فريق DABERHA AI لأي استفسار أو اقتراح.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <a
            href="/guides"
            onClick={(e) => onLink(e, { page: 'guides' })}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl neon-btn-primary text-sm font-semibold"
          >
            <BookOpen className="w-4 h-4" />
            <span>تصفح الأدلة والمقالات</span>
          </a>
          <a
            href="/contact"
            onClick={(e) => onLink(e, { page: 'contact' })}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl neon-btn-glass text-sm font-medium text-slate-200"
          >
            <span>اتصل بنا</span>
            <ArrowLeft className="w-4 h-4" />
          </a>
        </div>
      </section>
    </article>
  );
}

function AboutCertificationsBlock({ onLink }: SectionProps) {
  const { dictionaryCode } = useI18n();
  const copy = getCertificationsUiCopy(dictionaryCode);
  const [certs, setCerts] = useState<CertificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [previewCert, setPreviewCert] = useState<CertificationItem | null>(null);

  useEffect(() => {
    let mounted = true;
    fetch('/api/certifications?aboutOnly=1')
      .then((res) => parseJsonResponse<{ certifications?: CertificationItem[] }>(res))
      .then((parsed) => {
        if (mounted && parsed.ok && parsed.data?.certifications) {
          setCerts(parsed.data.certifications);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  if (!loading && certs.length === 0) return null;

  return (
    <section aria-labelledby="about-certifications-heading" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-400">
            <Award className="w-4 h-4" />
            <span>{copy.pageKicker}</span>
          </div>
          <h2 id="about-certifications-heading" className="font-display text-xl sm:text-2xl font-bold text-white">
            {copy.aboutSectionTitle}
          </h2>
          <p className="text-sm text-slate-400 max-w-2xl">{copy.aboutSectionSubtitle}</p>
        </div>

        <a
          href="/certifications"
          onClick={(e) => onLink(e, { page: 'certifications' })}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-medium text-sky-300 hover:text-sky-200 transition-colors whitespace-nowrap"
        >
          <span>{copy.viewAllCertifications}</span>
          <ArrowLeft className="w-3.5 h-3.5" />
        </a>
      </div>

      {loading ? (
        <div className="rounded-2xl bg-[#0d1424] border border-white/10 py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
          <span>{copy.loadingText}</span>
        </div>
      ) : (
        <div className="space-y-5">
          {certs.map((cert) => (
            <CertificateCard
              key={cert.id}
              certificate={cert}
              onViewPdf={setPreviewCert}
              compact
            />
          ))}
        </div>
      )}

      <CertificatePreviewModal certificate={previewCert} onClose={() => setPreviewCert(null)} />
    </section>
  );
}

function PrivacySection({ onLink }: SectionProps) {
  return (
    <article className="space-y-8">
      <header className="space-y-4">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-sky-300">
          <ShieldCheck className="w-4 h-4" />
          <span>الخصوصية وحماية البيانات</span>
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white leading-tight">
          سياسة الخصوصية وملفات تعريف الارتباط
        </h1>
        <p className="text-sm text-slate-400">آخر تحديث: مارس 2026 · تنطبق على جميع صفحات وأدوات منصة DABERHA AI</p>
        <p className="text-base text-slate-300 leading-8">
          تحترم منصة <strong className="text-white">DABERHA AI (دبّرها AI)</strong> خصوصية جميع الزوار والمستخدمين وتلتزم بحماية البيانات الشخصية بشفافية كاملة. توضّح هذه الوثيقة نوعية المعلومات التي نجمعها، كيفية استخدامها، سياسة الإعلانات وملفات تعريف الارتباط، وحقوقك الكاملة في التحكم ببياناتك.
        </p>
      </header>

      <section className="glass-panel rounded-2xl p-6 sm:p-8 space-y-6 text-sm sm:text-base text-slate-300 leading-8">
        <div className="space-y-2.5">
          <h2 className="font-display text-xl font-bold text-white">1. المعلومات التي نجمعها</h2>
          <p>نقتصر على جمع الحد الأدنى من المعلومات اللازمة لتشغيل الحساب وتقديم الخدمة بأمان:</p>
          <ul className="list-disc pr-6 space-y-2">
            <li>
              <strong className="text-white">بيانات الحساب عند التسجيل:</strong> الاسم الظاهر، عنوان البريد الإلكتروني، وكلمة المرور المخزنة بشكل مشفّر أحادي الاتجاه (Hash) لا يمكن لأي شخص قراءته.
            </li>
            <li>
              <strong className="text-white">بيانات الاستخدام والدعم الفني:</strong> سجل المحادثات والمشاريع التي يختار المستخدم حفظها داخل حسابه، وتذاكر الدعم الفني والمرفقات التي يرسلها طوعاً لحل مشكلته.
            </li>
            <li>
              <strong className="text-white">البيانات التقنية الأساسية:</strong> معلومات تقنية قياسية مثل نوع المتصفح وحالة الاستجابة والأداء لحماية المنصة من الهجمات الإلكترونية وتحسين سرعة الاستجابة.
            </li>
          </ul>
        </div>

        <div className="space-y-2.5 border-t border-white/10 pt-6">
          <h2 className="font-display text-xl font-bold text-white">2. كيفية استخدام البيانات</h2>
          <p>تُستخدم المعلومات حصراً للأغراض التالية:</p>
          <ul className="list-disc pr-6 space-y-2">
            <li>توفير الوصول إلى أدوات DABERHA AI وحفظ تفضيلاتك وسجل أعمالك ومشاريعك.</li>
            <li>إدارة الاشتراكات وتفعيل الباقات ومتابعة تذاكر الدعم الفني والإشعارات المرتبطة بها.</li>
            <li>مراقبة جودة الأداء ومنع إساءة الاستخدام والطلبات الآلية الضارة.</li>
          </ul>
          <p>نحن <strong className="text-white">لا نبيع ولا نؤجّر</strong> بياناتك الشخصية أو بريدك الإلكتروني لأي جهة خارجية تحت أي ظرف.</p>
        </div>

        <div className="space-y-2.5 border-t border-white/10 pt-6">
          <h2 className="font-display text-xl font-bold text-white">
            3. الإعلانات وملفات تعريف الارتباط (Google AdSense &amp; Cookies)
          </h2>
          <p>
            تستخدم منصة DABERHA AI ملفات تعريف الارتباط (Cookies) الأساسية لتسجيل الدخول الآمن وتذكّر إعدادات الجلسة. كما قد نعرض إعلانات عبر خدمة <strong className="text-white">Google AdSense</strong> وشركاء الإعلان المعتمدين للمساعدة في تغطية تكاليف تشغيل المنصة وتوفير الأدوات المجانية والمحتوى التعليمي.
          </p>
          <ul className="list-disc pr-6 space-y-2">
            <li>
              يستخدم موردو الجهات الخارجية، بمن فيهم شركة <strong className="text-white">Google</strong>، ملفات تعريف الارتباط لعرض إعلانات بناءً على زيارات المستخدم السابقة لموقعنا أو لمواقع أخرى على الإنترنت.
            </li>
            <li>
              يتيح استخدام Google لملفات تعريف الارتباط الإعلانية (بما في ذلك ملفات DoubleClick / الإعلانات المخصّصة) لشركة Google وشركائها عرض إعلانات أكثر ملاءمة للمستخدمين استناداً إلى زياراتهم لموقعنا ومواقع أخرى.
            </li>
            <li>
              يمكنك في أي وقت تعطيل الإعلانات المخصّصة وإدارة تفضيلاتك عبر صفحة{' '}
              <a
                href="https://adssettings.google.com"
                target="_blank"
                rel="noopener noreferrer"
                className="text-sky-300 underline hover:text-sky-200"
              >
                إعدادات إعلانات Google (Google Ads Settings)
              </a>
              ، أو إدارة ملفات تعريف ارتباط الموردين الخارجيين عبر{' '}
              <a
                href="https://www.aboutads.info/choices/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-sky-300 underline hover:text-sky-200"
              >
                aboutads.info
              </a>
              .
            </li>
            <li>
              يمكنك أيضاً ضبط متصفحك لرفض ملفات تعريف الارتباط أو تنبيهك عند إرسالها، مع ملاحظة أن تعطيل ملفات الجلسة الأساسية قد يؤثر على تسجيل الدخول إلى حسابك.
            </li>
          </ul>
        </div>

        <div className="space-y-2.5 border-t border-white/10 pt-6">
          <h2 className="font-display text-xl font-bold text-white">4. تصنيف البيانات، منع تسرب الأسرار (DLP)، والاحتفاظ بالحساب</h2>
          <p>
            تُحفظ بيانات الحسابات وتذاكر الدعم في قاعدة بيانات سحابية محمية، مع تشفير الاتصالات عبر بروتوكول HTTPS وتطبيق صلاحيات وصول صارمة (RBAC) تضمن عدم اطلاع أي مستخدم على بيانات مستخدم آخر.
          </p>
          <ul className="list-disc pr-6 space-y-2">
            <li>
              <strong className="text-white">البيانات الممنوع إدخالها في أدوات الذكاء الاصطناعي:</strong> يُحظر إدخال كلمات المرور، مفاتيح API، المفاتيح الخاصة (Private Keys)، رموز الجلسات، أو أرقام البطاقات المالية داخل المحادثات. يطبّق النظام محرك حماية فوري (DLP) يحجب هذه البيانات المقيدة قبل إرسالها إلى مزودي الذكاء الاصطناعي الخارجيين.
            </li>
            <li>
              <strong className="text-white">خصوصية سجلات التدقيق:</strong> تسجّل المنصة بيانات تشغيلية تقنية فقط (اسم المزود، النموذج، الغرض، زمن الاستجابة، ونتيجة التشغيل) داخل سجل تدقيق محمي من التعديل، ولا تخزّن نصوص محادثات المستخدمين أو أسرارهم في سجلات التدقيق.
            </li>
            <li>
              <strong className="text-white">الاحتفاظ بالبيانات وحذفها:</strong> يمكنك حذف محادثاتك ومشاريعك في أي وقت من مساحة عملك، كما يمكنك طلب الحذف النهائي لحسابك وبياناتك الشخصية عبر نظام الدعم الفني.
            </li>
          </ul>
        </div>

        <div className="space-y-2.5 border-t border-white/10 pt-6">
          <h2 className="font-display text-xl font-bold text-white">5. حقوقك والتواصل بخصوص الخصوصية</h2>
          <p>
            يحق لك طلب الاطلاع على بيانات حسابك أو تعديلها أو طلب حذف حسابك وسجل محادثاتك نهائياً في أي وقت. لتقديم أي طلب متعلق بالخصوصية، يرجى التواصل معنا عبر صفحة{' '}
            <a
              href="/contact"
              onClick={(e) => onLink(e, { page: 'contact' })}
              className="text-sky-300 underline hover:text-sky-200"
            >
              اتصل بنا
            </a>{' '}
            أو فتح تذكرة مباشرة عبر{' '}
            <a
              href="/support"
              onClick={(e) => onLink(e, { page: 'support' })}
              className="text-sky-300 underline hover:text-sky-200"
            >
              نظام الدعم الفني
            </a>
            .
          </p>
        </div>
      </section>
    </article>
  );
}

function TermsSection({ onLink }: SectionProps) {
  return (
    <article className="space-y-8">
      <header className="space-y-4">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-sky-300">
          <FileCheck2 className="w-4 h-4" />
          <span>الشروط والأحكام</span>
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white leading-tight">
          شروط الاستخدام وإخلاء المسؤولية
        </h1>
        <p className="text-sm text-slate-400">آخر تحديث: مارس 2026 · باستخدامك لمنصة DABERHA AI فإنك توافق على هذه الشروط</p>
      </header>

      <section className="glass-panel rounded-2xl p-6 sm:p-8 space-y-6 text-sm sm:text-base text-slate-300 leading-8">
        <div className="space-y-2.5">
          <h2 className="font-display text-xl font-bold text-white">1. نطاق الخدمة والاستخدام المقبول</h2>
          <p>
            توفر منصة <strong className="text-white">DABERHA AI (دبّرها AI)</strong> أدوات إنتاجية وتعليمية وتقنية ومقالات إرشادية باللغة العربية. يلتزم المستخدم باستخدام المنصة في أغراض مشروعة وبنّاءة، ويُحظر استخدامها في أي نشاط غير قانوني، أو توليد محتوى مسيء أو مضلّل أو ينتهك حقوق الملكية الفكرية أو يلحق ضرراً بالآخرين، أو محاولة تجاوز حدود الاستخدام العادل أو اختراق البنية التحتية للموقع.
          </p>
        </div>

        <div className="space-y-2.5 border-t border-white/10 pt-6">
          <h2 className="font-display text-xl font-bold text-white">2. حسابات المستخدمين ومسؤولية الحماية</h2>
          <p>
            أنت مسؤول عن الحفاظ على سرية بيانات الدخول الخاصة بحسابك وعن جميع الأنشطة التي تتم من خلاله. نحتفظ بالحق في تعليق أو تقييد أي حساب يثبت تورطه في إساءة استخدام الخدمة أو انتهاك هذه الشروط لحماية بقية المستخدمين واستقرار المنصة.
          </p>
        </div>

        <div className="space-y-2.5 border-t border-white/10 pt-6">
          <h2 className="font-display text-xl font-bold text-white">3. الإفصاح عن الذكاء الاصطناعي، المراجعة البشرية، والعدالة</h2>
          <p>
            {DABERHA_TRANSPARENCY_NOTE_AR} لا تدّعي المنصة بأي حال أن المخرجات المولدة عبر أدواتها صادرة عن عمل بشري بالكامل؛ بل هي مخرجات ذكاء اصطناعي توليدي قد تحتوي أحياناً على معلومات غير دقيقة (هلوسة) أو تفاوت في الجودة بين اللغات وتحتاج إلى مراجعة وتدقيق بشري.
          </p>
          <p>
            <strong className="text-white">حظر القرارات الحساسة دون مراجعة بشرية:</strong> جميع الإجابات والأدلة مخصصة لأغراض المساعدة العامة والتثقيف ورفع الإنتاجية فقط، ويُمنع الاعتماد الآلي عليها في القرارات الحساسة المؤثرة على الأفراد (مثل التشخيص الطبي، الفتوى أو الاستشارة القانونية، قرارات التوظيف أو التقييم المصيري، القرارات المالية/الائتمانية، أو صيانة الكهرباء عالية الجهد) دون مراجعة بشرية مختصة.
          </p>
          <p>
            <strong className="text-white">الإبلاغ عن المخرجات الخاطئة أو الضارة أو المتحيزة:</strong> توفر المنصة زر إبلاغ مباشر داخل واجهة المحادثة للإبلاغ عن أي مخرج غير دقيق أو ضار أو غير عادل، ويتم توجيه البلاغ فوراً إلى سجل حوادث حوكمة الذكاء الاصطناعي للتحقيق واتخاذ الإجراء التصحيحي المناسب.
          </p>
        </div>

        <div className="space-y-2.5 border-t border-white/10 pt-6">
          <h2 className="font-display text-xl font-bold text-white">4. الملكية الفكرية والمحتوى التحريري</h2>
          <p>
            جميع التصاميم والشعارات والبرمجيات والمقالات والأدلة التعليمية المنشورة في موقع DABERHA AI محمية بموجب حقوق الملكية الفكرية للمنصة، ولا يجوز إعادة نشرها تجارياً أو نسخها آلياً دون إذن مسبق. أما النصوص والأكواد التي تنشئها لاستخدامك الشخصي أو التجاري عبر أدوات المنصة فتبقى متاحة لاستخدامك وفق القوانين السارية.
          </p>
        </div>

        <div className="space-y-2.5 border-t border-white/10 pt-6">
          <h2 className="font-display text-xl font-bold text-white">5. الاشتراكات والتحديثات</h2>
          <p>
            تتوفر معظم أدوات ومقالات DABERHA AI بباقة مجانية، مع توفر باقات مدفوعة اختيارية تمنح حدود استخدام أعلى وميزات إضافية. قد نقوم بتحديث هذه الشروط أو تطوير مزايا الباقات من وقت لآخر مع توضيح تاريخ آخر تحديث في أعلى هذه الصفحة. لأي استفسار يتعلق بالباقات أو الشروط، يمكنك مراجعة{' '}
            <a
              href="/privacy"
              onClick={(e) => onLink(e, { page: 'privacy' })}
              className="text-sky-300 underline hover:text-sky-200"
            >
              سياسة الخصوصية
            </a>{' '}
            أو التواصل معنا عبر{' '}
            <a
              href="/contact"
              onClick={(e) => onLink(e, { page: 'contact' })}
              className="text-sky-300 underline hover:text-sky-200"
            >
              صفحة اتصل بنا
            </a>
            .
          </p>
        </div>
      </section>
    </article>
  );
}

function ContactSection({ onLink }: SectionProps) {
  return (
    <article className="space-y-8">
      <header className="space-y-4">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-sky-300">
          <Mail className="w-4 h-4" />
          <span>التواصل والدعم</span>
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white leading-tight">
          اتصل بفريق DABERHA AI
        </h1>
        <p className="text-base text-slate-300 leading-8">
          نرحب دائماً بأسئلتكم، ملاحظاتكم التحريرية، استفسارات الخصوصية والشراكات، وأي مشكلة تقنية تواجهكم أثناء استخدام المنصة.
        </p>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="glass-card rounded-2xl p-6 sm:p-7 space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300">
              <Headphones className="w-5 h-5" />
            </div>
            <h2 className="font-display text-xl font-bold text-white">الدعم الفني المباشر والتذاكر</h2>
            <p className="text-sm text-slate-300 leading-7">
              أسرع وسيلة لحل المشاكل التقنية، متابعة الاشتراكات، إرسال مرفقات توضيحية، أو استلام رد مباشر ومستمر من إدارة المنصة داخل حسابك.
            </p>
            <ul className="space-y-1.5 text-xs sm:text-sm text-slate-400">
              <li>• رقم تذكرة خاص لكل طلب مع سجل محادثة كامل</li>
              <li>• متوسط زمن الاستجابة: خلال 24 ساعة في أيام العمل</li>
            </ul>
          </div>
          <div className="pt-2">
            <a
              href="/support"
              onClick={(e) => onLink(e, { page: 'support' })}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl neon-btn-primary text-sm font-semibold"
            >
              <span>فتح تذكرة دعم فني الآن</span>
              <ArrowLeft className="w-4 h-4" />
            </a>
          </div>
        </section>

        <section className="glass-card rounded-2xl p-6 sm:p-7 space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="w-11 h-11 rounded-xl bg-violet-500/15 border border-violet-400/30 flex items-center justify-center text-violet-300">
              <Mail className="w-5 h-5" />
            </div>
            <h2 className="font-display text-xl font-bold text-white">استفسارات الإدارة والخصوصية والتحرير</h2>
            <p className="text-sm text-slate-300 leading-7">
              لطلبات حقوق الخصوصية، الإبلاغ عن أخطاء محتوى في الأدلة التعليمية، أو استفسارات الشراكة والإعلانات، يمكنك التواصل عبر البريد الرسمي أو عبر مركز المساعدة:
            </p>
            <div className="rounded-xl bg-white/[0.04] border border-white/10 p-4 space-y-2 text-sm">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-400">البريد الرسمي للدعم:</span>
                <a
                  href="mailto:daberha.ai.support@gmail.com"
                  dir="ltr"
                  className="font-mono text-sky-300 hover:text-sky-200 underline"
                >
                  daberha.ai.support@gmail.com
                </a>
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-400">ساعات المراجعة:</span>
                <span className="text-slate-200">يومياً · 09:00 صباحاً – 11:00 مساءً (توقيت بغداد)</span>
              </div>
            </div>
          </div>
          <div className="pt-2">
            <a
              href="/help"
              onClick={(e) => onLink(e, { page: 'help' })}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl neon-btn-glass text-sm font-medium text-slate-200"
            >
              <span>تصفح الأسئلة الشائعة</span>
              <ArrowLeft className="w-4 h-4" />
            </a>
          </div>
        </section>
      </div>
    </article>
  );
}
