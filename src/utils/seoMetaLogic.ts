import type { MouseEvent as ReactMouseEvent } from 'react';
import { findGuideBySlug } from '../data/guidesData.ts';
import { PLATFORM_TOOLS } from '../data/platformData.ts';
import { resolveHttpRouteStatus } from './routeResolution.ts';

export interface RouteSeoMeta {
  title: string;
  description: string;
  canonicalPath: string | null;
  ogType: 'website' | 'article';
  robots: 'index, follow' | 'noindex, nofollow';
  httpStatus: 200 | 404 | 410;
}

const DEFAULT_TITLE = 'دبّرها AI – كل أدوات الذكاء الاصطناعي العربية في مكان واحد';
const DEFAULT_DESC =
  'منصة DABERHA AI العربية الشاملة: مساعد ذكي، أدلة تعليمية عربية، مختبر صور وفيديو، مساعد برمجة، تشخيص أجهزة، وصناعة محتوى في واجهة واحدة آمنة وسريعة.';

export function resolveRouteSeoMeta(pathname: string): RouteSeoMeta {
  const httpResolved = resolveHttpRouteStatus(pathname);
  const clean = httpResolved.normalizedPath;

  if (httpResolved.status === 410) {
    return {
      title: '410 – تمت إزالة الصفحة نهائياً | Page Gone – DABERHA AI',
      description: 'تمت إزالة هذه الصفحة نهائياً من منصة DABERHA AI ولم تعد متوفرة.',
      canonicalPath: null,
      ogType: 'website',
      robots: 'noindex, nofollow',
      httpStatus: 410,
    };
  }

  if (httpResolved.status === 404) {
    return {
      title: '404 – الصفحة غير موجودة | Page Not Found – DABERHA AI',
      description:
        'الصفحة التي تبحث عنها غير موجودة أو تم نقلها في منصة DABERHA AI. عد إلى الصفحة الرئيسية لاستكشاف الأدوات الذكية.',
      canonicalPath: null,
      ogType: 'website',
      robots: 'noindex, nofollow',
      httpStatus: 404,
    };
  }

  if (clean === '/') {
    return {
      title: DEFAULT_TITLE,
      description: DEFAULT_DESC,
      canonicalPath: '/',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/guides') {
    return {
      title: 'الأدلة والمقالات التعليمية – DABERHA AI',
      description:
        'مكتبة مقالات وأدلة عربية أصلية حول هندسة البرومبتات، البرمجة، التشخيص التقني للأجهزة، استراتيجيات الدراسة، وصناعة المحتوى الاحترافي.',
      canonicalPath: '/guides',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean.startsWith('/guides/')) {
    const slug = clean.slice('/guides/'.length);
    const article = findGuideBySlug(slug);
    if (article) {
      return {
        title: `${article.titleAr} – DABERHA AI`,
        description: article.summaryAr,
        canonicalPath: `/guides/${article.slug}`,
        ogType: 'article',
        robots: 'index, follow',
        httpStatus: 200,
      };
    }
  }

  if (clean === '/about') {
    return {
      title: 'من نحن – منصة DABERHA AI العربية',
      description:
        'تعرّف على رؤية ورسالة منصة DABERHA AI (دبّرها AI)، معاييرنا التحريرية والتقنية، وكيف نجمع أدوات الإنتاجية والذكاء الاصطناعي في بيئة عربية موثوقة.',
      canonicalPath: '/about',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/certifications') {
    return {
      title: 'International Certifications | الشهادات والالتزامات الدولية – DABERHA AI',
      description:
        'سجل الشهادات والالتزامات الدولية لمنصة DABERHA AI، بما يشمل شهادة الالتزام بالاستخدام المسؤول للذكاء الاصطناعي (RAIUC) مع معاينة وتنزيل ملف PDF الأصلي ورابط التحقق الرسمي.',
      canonicalPath: '/certifications',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/privacy') {
    return {
      title: 'سياسة الخصوصية وملفات تعريف الارتباط – DABERHA AI',
      description:
        'تفاصيل سياسة الخصوصية في منصة DABERHA AI، حماية بيانات المستخدمين، سياسة الإعلانات وملفات تعريف الارتباط (Google AdSense)، وحقوقك الرقمية.',
      canonicalPath: '/privacy',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/terms') {
    return {
      title: 'شروط الاستخدام وإخلاء المسؤولية – DABERHA AI',
      description:
        'الشروط والأحكام المنظمة لاستخدام منصة DABERHA AI، الاستخدام المقبول، الملكية الفكرية، الاشتراكات، وإخلاء المسؤولية التقنية.',
      canonicalPath: '/terms',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/contact') {
    return {
      title: 'اتصل بنا – DABERHA AI',
      description:
        'تواصل مع فريق DABERHA AI للاستفسارات التقنية والتحريرية والخصوصية أو افتح تذكرة دعم فني مباشرة مع متابعة فورية.',
      canonicalPath: '/contact',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean.startsWith('/tools/')) {
    const slug = clean.slice('/tools/'.length);
    const tool = PLATFORM_TOOLS.find((t) => t.slug === slug);
    if (tool) {
      return {
        title: `${tool.nameAr} – DABERHA AI`,
        description: tool.shortDescAr,
        canonicalPath: `/tools/${tool.slug}`,
        ogType: 'website',
        robots: 'index, follow',
        httpStatus: 200,
      };
    }
  }

  if (clean === '/super') {
    return {
      title: 'DABERHA Super Platform – الوكيل الذكي، متصفح AI، البرمجة والصوت – DABERHA AI',
      description:
        'منصة DABERHA AI الموحدة: الوكيل الذكي وفريق الوكلاء المتعددين، متصفح الذكاء الاصطناعي، بيئة البرمجة المعزولة، المحادثة الصوتية، ذكاء الوسائط المتعددة، الاستوديو الإبداعي والأتمتة.',
      canonicalPath: '/super',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/workspace') {
    return {
      title: 'مساحة العمل الذكية (Smart Workspace) – DABERHA AI',
      description:
        'مساحة عمل مشاريع متكاملة في DABERHA AI بذاكرة معزولة لكل مشروع، تنفيذ مهام متعدد المراحل، مراقبة جودة تلقائية، تعاون متعدد المحركات المجانية، وذكاء ملفات.',
      canonicalPath: '/workspace',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/project-master') {
    return {
      title: 'PROJECT MASTER – تخطيط وبناء المشاريع | DABERHA AI',
      description:
        'مساحة عمل متكاملة في DABERHA AI لتخطيط المشاريع البرمجية والتجارية وتوليد المعمارية وخرائط التنفيذ خطوة بخطوة.',
      canonicalPath: '/project-master',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/api-center') {
    return {
      title: 'DABERHA API CENTER – منصة المطورين وواجهة API المجانية | DABERHA AI',
      description:
        'استخدم محركات DABERHA AI المجانية في مواقعك وتطبيقاتك عبر واجهة API متوافقة مع OpenAI، مع مفاتيح API آمنة وحصص يومية مشتركة مرتبطة بباقتك.',
      canonicalPath: '/api-center',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/giveaway') {
    return {
      title: 'DABERHA AI MEGA GIVEAWAY 2026 – اربح اشتراك ULTRA مجاناً لمدة 6 أشهر',
      description:
        'شارك الآن في المسابقة الرسمية الكبرى لمنصة DABERHA AI 2026 واربح اشتراك ULTRA الكامل مجاناً لمدة 6 أشهر بسحب عشوائي مشفّر وشفاف بتوقيت بغداد.',
      canonicalPath: '/giveaway',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/giveaway/live') {
    return {
      title: 'السحب المباشر – DABERHA AI MEGA GIVEAWAY 2026',
      description:
        'شاشة السحب المباشر الرسمية لمسابقة DABERHA AI MEGA GIVEAWAY 2026 لعرض عجلة السحب وإعلان الفائز باشتراك ULTRA لمدة 6 أشهر.',
      canonicalPath: '/giveaway/live',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/admin/giveaway/draw') {
    return {
      title: 'استوديو السحب الإداري – DABERHA AI',
      description: 'شاشة إدارة السحب الرسمي لمسابقة DABERHA AI MEGA GIVEAWAY 2026.',
      canonicalPath: '/admin/giveaway/draw',
      ogType: 'website',
      robots: 'noindex, nofollow',
      httpStatus: 200,
    };
  }

  if (clean === '/free-ai') {
    return {
      title: 'FREE AI – المساعد الذكي السريع المجاني | DABERHA AI',
      description:
        'جرّب DABERHA AI Fast مجاناً للإجابات الفورية باللغة العربية الفصحى واللهجة العراقية دون تعقيد.',
      canonicalPath: '/free-ai',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/pricing') {
    return {
      title: 'باقات الاشتراك والخطط – DABERHA AI',
      description:
        'استعرض باقات منصة DABERHA AI المجانية والاحترافية ومزايا كل خطة وطرق الاشتراك المتاحة.',
      canonicalPath: '/pricing',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/subscription') {
    return {
      title: 'إدارة اشتراكي والطلبات – DABERHA AI',
      description: 'متابعة حالة اشتراكك وطلبات التفعيل في منصة DABERHA AI.',
      canonicalPath: '/subscription',
      ogType: 'website',
      robots: 'noindex, nofollow',
      httpStatus: 200,
    };
  }

  if (clean === '/wallet') {
    return {
      title: 'محفظتي الذكية (DABERHA WALLET) – DABERHA AI',
      description:
        'إدارة الرصيد، العملات العالمية، الإيداع عبر TikTok، بطاقات الهدايا، المكافآت، وشراء الاشتراكات مباشرة في DABERHA AI.',
      canonicalPath: '/wallet',
      ogType: 'website',
      robots: 'noindex, nofollow',
      httpStatus: 200,
    };
  }

  if (clean === '/help') {
    return {
      title: 'مركز المساعدة والأسئلة الشائعة – DABERHA AI',
      description:
        'إجابات مفصلة حول استخدام أدوات DABERHA AI، الحسابات، الخصوصية، والاشتراكات.',
      canonicalPath: '/help',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/support') {
    return {
      title: 'الدعم الفني والتذاكر المباشرة – DABERHA AI',
      description:
        'افتح تذكرة دعم فني وتواصل مباشرة مع فريق DABERHA AI لمتابعة مشكلتك أو اقتراحك.',
      canonicalPath: '/support',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/download') {
    return {
      title: 'تنزيل تطبيق DABERHA AI للأندرويد (APK) – DABERHA AI',
      description:
        'مركز التنزيل الرسمي لتطبيق DABERHA AI بصيغة APK لأجهزة Android مع رقم الإصدار، حجم الملف، سجل التغييرات، بصمة SHA-256 الحقيقية وتعليمات التثبيت بالعربية.',
      canonicalPath: '/download',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/discover') {
    return {
      title: 'اكتشف الأدوات الذكية | Discover AI Tools – DABERHA AI',
      description:
        'استعرض جميع أدوات DABERHA AI للكتابة، البرمجة، توليد الصور والفيديو، الدراسة، والترجمة العالمية في دليل واحد منظم.',
      canonicalPath: '/discover',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/agents') {
    return {
      title: 'وكلاء الذكاء الاصطناعي | AI Agents – DABERHA AI',
      description:
        'وكلاء DABERHA AI المتخصصون للبحث، البرمجة، بناء المشاريع، والأتمتة متعددة الخطوات.',
      canonicalPath: '/agents',
      ogType: 'website',
      robots: 'index, follow',
      httpStatus: 200,
    };
  }

  if (clean === '/history' || clean === '/favorites' || clean === '/settings') {
    return {
      title:
        clean === '/history'
          ? 'سجل المحادثات – DABERHA AI'
          : clean === '/favorites'
            ? 'المفضلة – DABERHA AI'
            : 'الإعدادات – DABERHA AI',
      description: DEFAULT_DESC,
      canonicalPath: clean,
      ogType: 'website',
      robots: 'noindex, nofollow',
      httpStatus: 200,
    };
  }

  if (
    clean === '/admin' ||
    clean === '/dashboard' ||
    clean === '/verify-otp' ||
    clean === '/status' ||
    clean === '/auth/tv-callback' ||
    clean === '/auth/mobile-google' ||
    clean === '/auth/mobile-auth' ||
    clean === '/auth/mobile-complete' ||
    clean === '/auth/qr-scan' ||
    clean === '/auth/qr-approve'
  ) {
    return {
      title:
        clean === '/admin'
          ? 'لوحة الإدارة – DABERHA AI'
          : clean === '/verify-otp'
            ? 'تحقق من بريدك الإلكتروني – DABERHA AI'
            : clean === '/status'
              ? 'حالة الخدمة – DABERHA AI'
              : clean.startsWith('/auth/')
                ? 'تسجيل الدخول الآمن – DABERHA AI'
                : 'لوحة التحكم – DABERHA AI',
      description: DEFAULT_DESC,
      canonicalPath: clean,
      ogType: 'website',
      robots: 'noindex, nofollow',
      httpStatus: 200,
    };
  }

  return {
    title: '404 – الصفحة غير موجودة | Page Not Found – DABERHA AI',
    description:
      'الصفحة التي تبحث عنها غير موجودة أو تم نقلها في منصة DABERHA AI. عد إلى الصفحة الرئيسية لاستكشاف الأدوات الذكية.',
    canonicalPath: null,
    ogType: 'website',
    robots: 'noindex, nofollow',
    httpStatus: 404,
  };
}

/**
 * Returns true if a link click should be intercepted for SPA navigation.
 * Preserves native browser behavior for Ctrl/Cmd/Shift/Alt/middle-click open-in-new-tab.
 */
export function isSpaPrimaryClick(
  e: Pick<ReactMouseEvent<HTMLAnchorElement>, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'defaultPrevented'>
): boolean {
  if (e.defaultPrevented) return false;
  if (e.button !== 0) return false;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  return true;
}
