import { useMemo, useState, type MouseEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  Clock,
  Lightbulb,
  Search,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {
  GUIDE_CATEGORIES,
  GUIDES_ARTICLES,
  findGuideBySlug,
  type GuideArticle,
} from '../data/guidesData';
import { useAdNetworkExtension } from '../context/AdNetworkExtensionContext';
import { isSpaPrimaryClick } from '../utils/seoMetaLogic';
import { AdsterraAdSlot } from './AdsterraAdSlot';
import {
  ExtendedAdBannerSlot,
  ExtendedResponsiveBannerSlot,
  ExtendedSmartLinkCard,
} from './ExtendedAdPlacement';
import { SmartLinkPromoCard } from './SmartLinkPromoCard';
import type { AppRoute } from './Navbar';

interface GuidesViewProps {
  slug?: string | null;
  onNavigate: (next: AppRoute) => void;
}

export function GuidesView({ slug, onNavigate }: GuidesViewProps) {
  const activeArticle = findGuideBySlug(slug);

  if (activeArticle) {
    return <GuideArticleDetail article={activeArticle} onNavigate={onNavigate} />;
  }

  return <GuidesHubList onNavigate={onNavigate} />;
}

function GuidesHubList({ onNavigate }: { onNavigate: (next: AppRoute) => void }) {
  const { canRenderEntry } = useAdNetworkExtension();
  const [selectedCategory, setSelectedCategory] = useState<string>('الكل');
  const [searchQuery, setSearchQuery] = useState('');
  const showSidebarAd = canRenderEntry('banner_160x300', 'guides_sidebar').allowed;

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return GUIDES_ARTICLES.filter((article) => {
      const catMatch = selectedCategory === 'الكل' || article.categoryAr === selectedCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        article.titleAr.toLowerCase().includes(q) ||
        article.summaryAr.toLowerCase().includes(q) ||
        article.categoryAr.toLowerCase().includes(q) ||
        article.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [selectedCategory, searchQuery]);

  const handleLink = (e: MouseEvent<HTMLAnchorElement>, target: AppRoute) => {
    if (isSpaPrimaryClick(e)) {
      e.preventDefault();
      onNavigate(target);
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      <header className="max-w-3xl space-y-4">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-sky-300">
          <BookOpen className="w-4 h-4" />
          <span>مكتبة المعرفة العربية · DABERHA AI</span>
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white leading-tight">
          الأدلة والمقالات التعليمية
        </h1>
        <p className="text-base text-slate-300 leading-8">
          مقالات عربية أصلية وشروحات عملية مكتوبة بعناية لمساعدتك على إتقان هندسة البرومبتات، البرمجة، التشخيص التقني للأجهزة، الدراسة الذكية، وصناعة المحتوى الرقمي.
        </p>
      </header>

      {/* Filter & Search Bar */}
      <div className="glass-panel rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {GUIDE_CATEGORIES.map((category) => {
            const active = selectedCategory === category;
            return (
              <button
                key={category}
                type="button"
                onClick={() => setSelectedCategory(category)}
                className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium transition-all ${
                  active
                    ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.05] border border-transparent'
                }`}
              >
                {category}
              </button>
            );
          })}
        </div>

        <label className="relative block lg:w-72 shrink-0">
          <span className="sr-only">ابحث في المقالات والأدلة</span>
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث في الأدلة التعليمية..."
            className="w-full pr-10 pl-3.5 py-2.5 rounded-xl bg-[#070B16]/80 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/60"
          />
        </label>
      </div>

      {/* Articles Grid + Optional Dedicated 160x300 Desktop Sidebar Ad Area */}
      <div
        className={
          showSidebarAd
            ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_200px] gap-6 items-start'
            : ''
        }
      >
        <div className="min-w-0">
          {filtered.length === 0 ? (
            <div className="glass-panel rounded-2xl p-10 text-center space-y-3">
              <p className="text-slate-300 text-base">لم نعثر على مقالات مطابقة لبحثك الحالي.</p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('الكل');
                  setSearchQuery('');
                }}
                className="px-4 py-2 rounded-xl neon-btn-glass text-sm text-sky-300"
              >
                عرض جميع المقالات
              </button>
            </div>
          ) : (
            <div
              className={`grid grid-cols-1 md:grid-cols-2 ${
                showSidebarAd ? 'xl:grid-cols-3' : 'lg:grid-cols-3'
              } gap-6`}
            >
              {filtered.map((article) => (
                <article
                  key={article.slug}
                  className="glass-card neon-card-hover rounded-2xl p-6 flex flex-col justify-between gap-5"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                      <span className="text-sky-300 font-semibold">{article.categoryAr}</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        <span>{article.readMinutes} دقائق قراءة</span>
                      </span>
                    </div>

                    <h2 className="font-display text-lg font-bold text-white leading-snug">
                      <a
                        href={`/guides/${article.slug}`}
                        onClick={(e) => handleLink(e, { page: 'guides', slug: article.slug })}
                        className="hover:text-sky-300 transition-colors"
                      >
                        {article.titleAr}
                      </a>
                    </h2>

                    <p className="text-sm text-slate-300/85 leading-7">{article.summaryAr}</p>
                  </div>

                  <div className="pt-4 border-t border-white/[0.08] flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-400">{article.authorAr}</span>
                    <a
                      href={`/guides/${article.slug}`}
                      onClick={(e) => handleLink(e, { page: 'guides', slug: article.slug })}
                      className="inline-flex items-center gap-1.5 font-semibold text-sky-300 hover:text-sky-200"
                    >
                      <span>اقرأ الدليل</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        {showSidebarAd && (
          <div className="hidden lg:block sticky top-24 shrink-0">
            <ExtendedAdBannerSlot entryId="banner_160x300" placementKey="guides_sidebar" />
          </div>
        )}
      </div>

      {/* Extended Ad Network Responsive Banner (468x60 desktop / 320x50 mobile — disabled by default) */}
      <ExtendedResponsiveBannerSlot placementKey="guides_directory" />

      {/* Native Banner on Public Guides Directory (Preserved) */}
      <AdsterraAdSlot variant="native_banner" placementId="guides-index-native" />

      {/* Independent Admin-Controlled Smart Link #1 Placement (Preserved) */}
      <SmartLinkPromoCard pageKey="guides_directory" />

      {/* Independent Admin-Controlled Smart Link #2 Placement (Disabled by default) */}
      <ExtendedSmartLinkCard placementKey="guides_directory" />
    </main>
  );
}

function GuideArticleDetail({
  article,
  onNavigate,
}: {
  article: GuideArticle;
  onNavigate: (next: AppRoute) => void;
}) {
  const related = useMemo(
    () => GUIDES_ARTICLES.filter((a) => a.slug !== article.slug).slice(0, 3),
    [article.slug]
  );

  const handleLink = (e: MouseEvent<HTMLAnchorElement>, target: AppRoute) => {
    if (isSpaPrimaryClick(e)) {
      e.preventDefault();
      onNavigate(target);
    }
  };

  const { canRenderEntry } = useAdNetworkExtension();
  const showSidebarAd = canRenderEntry('banner_160x300', 'guides_sidebar').allowed;

  return (
    <main
      className={`${
        showSidebarAd ? 'max-w-6xl' : 'max-w-4xl'
      } mx-auto px-4 sm:px-6 py-12 space-y-10`}
    >
      {/* Breadcrumb */}
      <nav aria-label="مسار الصفحة" className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-slate-400">
        <a
          href="/"
          onClick={(e) => handleLink(e, { page: 'home' })}
          className="hover:text-sky-300 transition-colors"
        >
          الرئيسية
        </a>
        <span aria-hidden="true">/</span>
        <a
          href="/guides"
          onClick={(e) => handleLink(e, { page: 'guides' })}
          className="hover:text-sky-300 transition-colors"
        >
          الأدلة والمقالات
        </a>
        <span aria-hidden="true">/</span>
        <span className="text-slate-200">{article.categoryAr}</span>
      </nav>

      {/* Article Body */}
      <article className="space-y-8">
        <header className="space-y-5 border-b border-white/10 pb-8">
          <div className="text-xs font-semibold text-sky-300">{article.categoryAr}</div>
          <h1 className="font-display text-2xl sm:text-4xl font-extrabold text-white leading-snug">
            {article.titleAr}
          </h1>
          <p className="text-base sm:text-lg text-slate-300 leading-8">{article.summaryAr}</p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs sm:text-sm text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <UserCheck className="w-4 h-4 text-sky-400" />
              <span>{article.authorAr}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-sky-400" />
              <span>تحديث: {article.updatedAt}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-sky-400" />
              <span>مدة القراءة: {article.readMinutes} دقائق</span>
            </span>
          </div>
        </header>

        <div className="space-y-8">
          {article.sections.map((section, idx) => (
            <section
              key={section.headingAr}
              className="glass-panel rounded-2xl p-6 sm:p-8 space-y-4"
            >
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white leading-snug">
                {idx + 1}. {section.headingAr}
              </h2>

              {section.paragraphs.map((paragraph, pIdx) => (
                <p
                  key={pIdx}
                  className="text-sm sm:text-base text-slate-200/90 leading-8"
                >
                  {paragraph}
                </p>
              ))}

              {section.bullets && section.bullets.length > 0 && (
                <ul className="list-disc pr-6 space-y-2.5 text-sm sm:text-base text-slate-200/90 leading-8">
                  {section.bullets.map((bullet, bIdx) => (
                    <li key={bIdx}>{bullet}</li>
                  ))}
                </ul>
              )}

              {section.tipAr && (
                <div className="rounded-xl bg-sky-500/10 border border-sky-400/25 p-4 flex items-start gap-3 text-sm text-sky-100 leading-7">
                  <Lightbulb className="w-5 h-5 text-sky-300 shrink-0 mt-0.5" />
                  <p>{section.tipAr}</p>
                </div>
              )}
            </section>
          ))}
        </div>

        {/* Contextual Tool CTA */}
        <section className="glass-card rounded-2xl p-6 sm:p-7 border border-sky-400/25 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-sky-300">
              <Sparkles className="w-4 h-4" />
              <span>التطبيق العملي داخل DABERHA AI</span>
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              جرّب ما تعلمته مباشرة في الأداة المتخصصة
            </h2>
            <p className="text-sm text-slate-300">
              طبّق الخطوات الواردة في هذا الدليل الآن واحصل على نتائج منظمة خلال ثوانٍ.
            </p>
          </div>
          <a
            href={`/tools/${article.relatedToolSlug}`}
            onClick={(e) => handleLink(e, { page: 'tool', slug: article.relatedToolSlug })}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl neon-btn-primary text-sm font-semibold whitespace-nowrap shrink-0"
          >
            <span>{article.relatedToolLabelAr}</span>
            <ArrowLeft className="w-4 h-4" />
          </a>
        </section>
      </article>

      {/* Responsive Banner between Article and Related Guides (Preserved) */}
      <AdsterraAdSlot variant="responsive_banner" placementId="guide-article-banner" />

      {/* Extended Ad Network Responsive Banner (468x60 desktop / 320x50 mobile — disabled by default) */}
      <ExtendedResponsiveBannerSlot placementKey="guide_article" />

      {/* Optional 160x300 Sidebar Placement below article if active on guides_sidebar */}
      {showSidebarAd && (
        <div className="hidden lg:flex justify-center">
          <ExtendedAdBannerSlot entryId="banner_160x300" placementKey="guides_sidebar" />
        </div>
      )}

      {/* Related Guides */}
      <section className="space-y-5 pt-4 border-t border-white/10">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-xl font-bold text-white">أدلة ومقالات أخرى مقترحة</h2>
          <a
            href="/guides"
            onClick={(e) => handleLink(e, { page: 'guides' })}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-sky-300 hover:text-sky-200"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة لكل المقالات</span>
          </a>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {related.map((item) => (
            <a
              key={item.slug}
              href={`/guides/${item.slug}`}
              onClick={(e) => handleLink(e, { page: 'guides', slug: item.slug })}
              className="group glass-card neon-card-hover rounded-2xl p-5 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <span className="text-xs font-semibold text-sky-300">{item.categoryAr}</span>
                <h3 className="font-display text-base font-bold text-white group-hover:text-sky-300 transition-colors leading-snug">
                  {item.titleAr}
                </h3>
              </div>
              <span className="text-xs font-medium text-slate-300 group-hover:text-sky-300 inline-flex items-center gap-1">
                <span>اقرأ المقال</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </span>
            </a>
          ))}
        </div>
      </section>

      {/* Independent Admin-Controlled Smart Link #1 Placement (Preserved) */}
      <SmartLinkPromoCard pageKey="guide_article" />

      {/* Independent Admin-Controlled Smart Link #2 Placement (Disabled by default) */}
      <ExtendedSmartLinkCard placementKey="guide_article" />
    </main>
  );
}
