import { findGuideBySlug } from '../data/guidesData.ts';
import { PLATFORM_TOOLS } from '../data/platformData.ts';

export const VALID_TOOL_SLUGS: readonly string[] = PLATFORM_TOOLS.map((tool) => tool.slug);

const VALID_TOOL_SLUG_SET: ReadonlySet<string> = new Set(VALID_TOOL_SLUGS);

export const STATIC_INDEXABLE_ROUTES: ReadonlySet<string> = new Set([
  '/',
  '/discover',
  '/agents',
  '/guides',
  '/about',
  '/certifications',
  '/privacy',
  '/terms',
  '/contact',
  '/super',
  '/workspace',
  '/project-master',
  '/free-ai',
  '/pricing',
  '/giveaway',
  '/giveaway/live',
  '/help',
  '/support',
  '/download',
  '/api-center',
]);

export const STATIC_PRIVATE_ROUTES: ReadonlySet<string> = new Set([
  '/history',
  '/favorites',
  '/settings',
  '/dashboard',
  '/subscription',
  '/wallet',
  '/admin',
  '/admin/giveaway/draw',
  '/verify-otp',
  '/status',
  '/auth/mobile-google',
  '/auth/mobile-auth',
  '/auth/mobile-complete',
  '/auth/tv-callback',
  '/auth/qr-scan',
  '/auth/qr-approve',
]);

/**
 * Explicit HTTP 301 Permanent Redirects for moved or shortcut routes ONLY.
 * Missing/unknown URLs are NEVER redirected to Home — they return real HTTP 404.
 */
export const PERMANENT_REDIRECTS: Readonly<Record<string, string>> = {
  '/tools': '/discover',
  '/apk': '/download',
  '/android': '/download',
  '/qr-scan': '/auth/qr-scan',
  '/home': '/',
};

/**
 * Explicit HTTP 410 Gone paths for permanently retired pages.
 * Add retired paths here whenever a previously public page is permanently removed.
 */
export const GONE_PATHS: ReadonlySet<string> = new Set<string>([]);

export type RouteResolutionReason =
  | 'static_public'
  | 'static_private'
  | 'tool'
  | 'guide'
  | 'redirect_301'
  | 'gone_410'
  | 'not_found';

export interface ResolvedHttpRoute {
  status: 200 | 301 | 404 | 410;
  normalizedPath: string;
  redirectTo?: string;
  isKnownRoute: boolean;
  isIndexable: boolean;
  reason: RouteResolutionReason;
}

export interface RouteResolutionOptions {
  redirects?: Readonly<Record<string, string>>;
  gonePaths?: ReadonlySet<string>;
}

export function normalizeRoutePath(rawPathname: string): string {
  const withoutHash = (rawPathname || '/').split('#')[0];
  const withoutQuery = withoutHash.split('?')[0];
  if (!withoutQuery || withoutQuery === '/') return '/';
  const ensuredLeading = withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
  const trimmedTrailing = ensuredLeading.replace(/\/+$/, '');
  return trimmedTrailing || '/';
}

export function isValidToolSlug(slug: string): boolean {
  if (!slug || slug.includes('/')) return false;
  return VALID_TOOL_SLUG_SET.has(slug);
}

export function isValidGuideSlug(slug: string): boolean {
  if (!slug || slug.includes('/')) return false;
  return Boolean(findGuideBySlug(slug));
}

/**
 * Single source of truth used by BOTH Express (`server.ts`) and React/SEO (`App.tsx`,
 * `seoMetaLogic.ts`, `ssrSeoHtml.ts`) so HTTP status codes, rendered views, canonicals,
 * and sitemap entries are always 100% consistent and free of Soft 404 errors.
 */
export function resolveHttpRouteStatus(
  rawPathname: string,
  options?: RouteResolutionOptions
): ResolvedHttpRoute {
  const normalizedPath = normalizeRoutePath(rawPathname);
  const redirects = options?.redirects ?? PERMANENT_REDIRECTS;
  const gonePaths = options?.gonePaths ?? GONE_PATHS;

  // Reject malformed paths containing double slashes (e.g. //about or /tools//chat)
  if (normalizedPath.includes('//')) {
    return {
      status: 404,
      normalizedPath,
      isKnownRoute: false,
      isIndexable: false,
      reason: 'not_found',
    };
  }

  if (gonePaths.has(normalizedPath)) {
    return {
      status: 410,
      normalizedPath,
      isKnownRoute: false,
      isIndexable: false,
      reason: 'gone_410',
    };
  }

  const redirectTarget = redirects[normalizedPath];
  if (redirectTarget) {
    return {
      status: 301,
      normalizedPath,
      redirectTo: redirectTarget,
      isKnownRoute: true,
      isIndexable: false,
      reason: 'redirect_301',
    };
  }

  if (STATIC_INDEXABLE_ROUTES.has(normalizedPath)) {
    return {
      status: 200,
      normalizedPath,
      isKnownRoute: true,
      isIndexable: true,
      reason: 'static_public',
    };
  }

  if (STATIC_PRIVATE_ROUTES.has(normalizedPath)) {
    return {
      status: 200,
      normalizedPath,
      isKnownRoute: true,
      isIndexable: false,
      reason: 'static_private',
    };
  }

  if (normalizedPath.startsWith('/tools/')) {
    const slug = normalizedPath.slice('/tools/'.length);
    if (isValidToolSlug(slug)) {
      return {
        status: 200,
        normalizedPath,
        isKnownRoute: true,
        isIndexable: true,
        reason: 'tool',
      };
    }
    return {
      status: 404,
      normalizedPath,
      isKnownRoute: false,
      isIndexable: false,
      reason: 'not_found',
    };
  }

  if (normalizedPath.startsWith('/guides/')) {
    const slug = normalizedPath.slice('/guides/'.length);
    if (isValidGuideSlug(slug)) {
      return {
        status: 200,
        normalizedPath,
        isKnownRoute: true,
        isIndexable: true,
        reason: 'guide',
      };
    }
    return {
      status: 404,
      normalizedPath,
      isKnownRoute: false,
      isIndexable: false,
      reason: 'not_found',
    };
  }

  return {
    status: 404,
    normalizedPath,
    isKnownRoute: false,
    isIndexable: false,
    reason: 'not_found',
  };
}
