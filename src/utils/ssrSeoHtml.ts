import { findGuideBySlug, GUIDES_ARTICLES } from '../data/guidesData.ts';
import { FAQ_ITEMS, PLATFORM_TOOLS } from '../data/platformData.ts';
import { resolveHttpRouteStatus } from './routeResolution.ts';
import { resolveRouteSeoMeta } from './seoMetaLogic.ts';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function serializeSafeJsonLd(payload: unknown): string {
  return JSON.stringify(payload).replace(/<\/script>/gi, '<\\/script>');
}

function buildRouteJsonLd(pathname: string, baseUrl: string, canonicalUrl: string, robots: string): Record<string, unknown> {
  const clean = (pathname || '/').split('?')[0].replace(/\/+$/, '') || '/';
  const graph: Record<string, unknown>[] = [
    {
      '@type': 'Organization',
      name: 'دبّرها AI – DABERHA AI',
      alternateName: 'Dabberha AI',
      url: baseUrl,
      logo: `${baseUrl}/pwa-512x512.png`,
    },
    {
      '@type': 'WebSite',
      name: 'دبّرها AI – DABERHA AI',
      alternateName: 'Dabberha AI',
      url: baseUrl,
      inLanguage: 'ar',
      description:
        'منصة ذكاء اصطناعي عربية متكاملة ومكتبة أدلة تعليمية عملية للمحادثة والبرمجة والتشخيص التقني والتعليم وصناعة المحتوى.',
    },
    {
      '@type': 'WebApplication',
      name: 'دبّرها AI',
      alternateName: 'DABERHA AI',
      url: baseUrl,
      inLanguage: 'ar',
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'All',
      description:
        'منصة ذكاء اصطناعي عربية متكاملة تجمع المساعد الذكي ومختبر الصور واستوديو الفيديو ومولد البرومبتات ومساعد البرمجة والتشخيص التقني والتعليم وصناعة المحتوى.',
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
    },
  ];

  if (robots.startsWith('index')) {
    if (clean === '/') {
      graph.push({
        '@type': 'FAQPage',
        mainEntity: FAQ_ITEMS.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.a,
          },
        })),
      });
    } else if (clean.startsWith('/guides/')) {
      const slug = clean.slice('/guides/'.length);
      const article = findGuideBySlug(slug);
      if (article) {
        graph.push({
          '@type': 'Article',
          headline: article.titleAr,
          description: article.summaryAr,
          inLanguage: 'ar',
          author: {
            '@type': 'Organization',
            name: article.authorAr || 'فريق تحرير DABERHA AI',
          },
          publisher: {
            '@type': 'Organization',
            name: 'DABERHA AI',
            logo: {
              '@type': 'ImageObject',
              url: `${baseUrl}/pwa-512x512.png`,
            },
          },
          datePublished: article.publishedAt,
          dateModified: article.updatedAt || article.publishedAt,
          mainEntityOfPage: {
            '@type': 'WebPage',
            '@id': canonicalUrl,
          },
        });
      }
    }
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}

/**
 * Injects route-specific <title>, description, robots, canonical URL, OpenGraph,
 * Twitter cards, and Schema.org JSON-LD into the HTML shell before serving it to
 * crawlers and users (works in both Express production SSR and Vite dev).
 */
export function injectRouteSeoIntoHtml(
  templateHtml: string,
  pathname: string,
  rawBaseUrl: string
): string {
  const baseUrl = rawBaseUrl.replace(/\/+$/, '');
  const meta = resolveRouteSeoMeta(pathname);
  const canonicalUrl = meta.canonicalPath
    ? `${baseUrl}${meta.canonicalPath === '/' ? '/' : meta.canonicalPath}`
    : null;
  const ogImageUrl = `${baseUrl}/src/assets/images/hero_dabberha_ai_1795802348257.jpg`;

  const safeTitle = escapeHtml(meta.title);
  const safeDesc = escapeHtml(meta.description);
  const safeRobots = escapeHtml(meta.robots);
  const safeCanonical = canonicalUrl ? escapeHtml(canonicalUrl) : null;
  const safeOgType = escapeHtml(meta.ogType);
  const safeOgImage = escapeHtml(ogImageUrl);

  let html = templateHtml;

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
  html = html.replace(
    /<meta\s+name="description"[\s\S]*?\/>/i,
    `<meta name="description" content="${safeDesc}" />`
  );
  html = html.replace(
    /<meta\s+name="robots"[\s\S]*?\/>/i,
    `<meta name="robots" content="${safeRobots}" />`
  );

  if (safeCanonical) {
    if (/<link\s+rel="canonical"[\s\S]*?\/>/i.test(html)) {
      html = html.replace(
        /<link\s+rel="canonical"[\s\S]*?\/>/i,
        `<link rel="canonical" href="${safeCanonical}" />`
      );
    } else {
      html = html.replace('</head>', `    <link rel="canonical" href="${safeCanonical}" />\n  </head>`);
    }
  } else {
    // 404 / 410 pages must NOT declare an indexable canonical URL
    html = html.replace(/\s*<link\s+rel="canonical"[\s\S]*?\/>/gi, '');
  }

  html = html.replace(
    /<meta\s+property="og:type"[\s\S]*?\/>/i,
    `<meta property="og:type" content="${safeOgType}" />`
  );
  html = html.replace(
    /<meta\s+property="og:title"[\s\S]*?\/>/i,
    `<meta property="og:title" content="${safeTitle}" />`
  );
  html = html.replace(
    /<meta\s+property="og:description"[\s\S]*?\/>/i,
    `<meta property="og:description" content="${safeDesc}" />`
  );

  if (safeCanonical) {
    if (!/<meta\s+property="og:url"/i.test(html)) {
      html = html.replace(
        /<meta\s+property="og:site_name"[\s\S]*?\/>/i,
        (match) =>
          `${match}\n    <meta property="og:url" content="${safeCanonical}" />\n    <meta property="og:image" content="${safeOgImage}" />`
      );
    } else {
      html = html.replace(
        /<meta\s+property="og:url"[\s\S]*?\/>/i,
        `<meta property="og:url" content="${safeCanonical}" />`
      );
    }
  } else {
    html = html.replace(/\s*<meta\s+property="og:url"[\s\S]*?\/>/gi, '');
  }

  html = html.replace(
    /<meta\s+name="twitter:title"[\s\S]*?\/>/i,
    `<meta name="twitter:title" content="${safeTitle}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:description"[\s\S]*?\/>/i,
    `<meta name="twitter:description" content="${safeDesc}" />`
  );

  const jsonLd = serializeSafeJsonLd(
    buildRouteJsonLd(pathname, baseUrl, canonicalUrl || `${baseUrl}/`, meta.robots)
  );
  html = html.replace(
    /<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
    `<script type="application/ld+json">${jsonLd}</script>`
  );

  return html;
}

/**
 * Generates an always-in-sync XML sitemap directly from GUIDES_ARTICLES and PLATFORM_TOOLS,
 * strictly excluding private, admin, account, and verification routes.
 */
export function buildDynamicSitemapXml(
  rawBaseUrl: string,
  lastmod: string = new Date().toISOString().split('T')[0]
): string {
  const baseUrl = rawBaseUrl.replace(/\/+$/, '');
  const staticPublicPaths = [
    '/',
    '/discover',
    '/agents',
    '/guides',
    '/super',
    '/workspace',
    '/project-master',
    '/free-ai',
    '/api-center',
    '/pricing',
    '/giveaway',
    '/giveaway/live',
    '/download',
    '/help',
    '/support',
    '/about',
    '/certifications',
    '/privacy',
    '/terms',
    '/contact',
  ];

  const guidePaths = GUIDES_ARTICLES.map((g) => `/guides/${g.slug}`);
  const toolPaths = PLATFORM_TOOLS.map((t) => `/tools/${t.slug}`);

  const allPaths = Array.from(new Set([...staticPublicPaths, ...guidePaths, ...toolPaths])).filter(
    (p) => {
      const resolved = resolveHttpRouteStatus(p);
      return resolved.status === 200 && resolved.isIndexable;
    }
  );

  const urlsXml = allPaths
    .map((p) => {
      const priority = p === '/' ? '1.0' : p.startsWith('/guides/') || p === '/super' ? '0.9' : '0.8';
      const changefreq = p === '/' || p === '/giveaway' || p === '/free-ai' ? 'daily' : 'weekly';
      return `  <url>\n    <loc>${escapeHtml(`${baseUrl}${p}`)}</loc>\n    <lastmod>${escapeHtml(lastmod)}</lastmod>\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlsXml}\n</urlset>`;
}
