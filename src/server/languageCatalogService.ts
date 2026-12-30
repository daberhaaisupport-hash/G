/**
 * DABERHA AI – Full Official ISO 639-3 Worldwide Language Catalog Service
 *
 * Merges the complete SIL ISO 639-3 standard (~7,867 human languages: living,
 * regional, minority, indigenous, endangered, historical, ancient, extinct,
 * constructed, and sign languages) with DABERHA AI's enriched curated catalog
 * and regional dialect presets.
 *
 * Zero external API calls. Zero paid services. Sub-5ms search performance.
 */

import { iso6393 } from 'iso-639-3';
import {
  buildLanguageEntryFromIso6393,
  CURATED_LANGUAGES,
  FULL_UI_LANGUAGE_CODES,
} from '../i18n/languageRegistry.ts';
import type { LanguageEntry } from '../i18n/types.ts';

let cachedCatalog: LanguageEntry[] | null = null;
let cachedByKey: Map<string, LanguageEntry> | null = null;

function ensureCatalogBuilt(): { list: LanguageEntry[]; byKey: Map<string, LanguageEntry> } {
  if (cachedCatalog && cachedByKey) {
    return { list: cachedCatalog, byKey: cachedByKey };
  }

  const list: LanguageEntry[] = [];
  const byKey = new Map<string, LanguageEntry>();
  const seenCodes = new Set<string>();
  const seenIso3 = new Set<string>();

  // 1) Add all richly curated languages & dialects first (highest search priority)
  for (const entry of CURATED_LANGUAGES) {
    const codeKey = entry.code.toLowerCase();
    if (seenCodes.has(codeKey)) continue;
    seenCodes.add(codeKey);
    list.push(entry);
    byKey.set(codeKey, entry);
    if (!byKey.has(entry.iso6393.toLowerCase())) {
      byKey.set(entry.iso6393.toLowerCase(), entry);
    }
    if (entry.iso6391 && !byKey.has(entry.iso6391.toLowerCase())) {
      byKey.set(entry.iso6391.toLowerCase(), entry);
    }
    // Always mark every curated entry's ISO 639-3 code as already represented
    // so SIL loop never emits a duplicate of ar-IQ (acm), ar-EG (arz), etc.
    seenIso3.add(entry.iso6393.toLowerCase());
  }

  // 2) Append every remaining official SIL ISO 639-3 language
  for (const record of iso6393) {
    const iso3 = record.iso6393.toLowerCase();
    if (seenIso3.has(iso3)) continue;
    seenIso3.add(iso3);

    const entry = buildLanguageEntryFromIso6393(record);
    const codeKey = entry.code.toLowerCase();
    if (seenCodes.has(codeKey)) continue;
    seenCodes.add(codeKey);
    list.push(entry);
    if (!byKey.has(codeKey)) {
      byKey.set(codeKey, entry);
    }
    if (!byKey.has(iso3)) {
      byKey.set(iso3, entry);
    }
  }

  cachedCatalog = list;
  cachedByKey = byKey;
  return { list, byKey };
}

export interface LanguageCatalogStats {
  totalCatalogEntries: number;
  officialIso6393Count: number;
  fullUiLanguagesCount: number;
  fullUiLanguageCodes: string[];
  curatedEnrichedCount: number;
  byCategory: {
    international: number;
    regional: number;
    dialect: number;
    minority: number;
    indigenous: number;
    endangered: number;
    historical: number;
    constructed: number;
    sign: number;
  };
  bySupportTier: {
    full: number;
    ai_partial_ui: number;
    ai_limited: number;
    sign_visual: number;
  };
  byDirection: {
    rtl: number;
    ltr: number;
  };
  byIsoType: {
    living: number;
    historical: number;
    ancient: number;
    extinct: number;
    constructed: number;
    special: number;
  };
}

export function getWorldwideLanguageStats(): LanguageCatalogStats {
  const { list } = ensureCatalogBuilt();
  const byCategory = {
    international: 0,
    regional: 0,
    dialect: 0,
    minority: 0,
    indigenous: 0,
    endangered: 0,
    historical: 0,
    constructed: 0,
    sign: 0,
  };
  const bySupportTier = {
    full: 0,
    ai_partial_ui: 0,
    ai_limited: 0,
    sign_visual: 0,
  };
  const byDirection = { rtl: 0, ltr: 0 };
  const byIsoType = {
    living: 0,
    historical: 0,
    ancient: 0,
    extinct: 0,
    constructed: 0,
    special: 0,
  };

  for (const item of list) {
    byCategory[item.category] += 1;
    bySupportTier[item.supportTier] += 1;
    byDirection[item.dir] += 1;
  }
  for (const rec of iso6393) {
    byIsoType[rec.type] += 1;
  }

  return {
    totalCatalogEntries: list.length,
    officialIso6393Count: iso6393.length,
    fullUiLanguagesCount: FULL_UI_LANGUAGE_CODES.length,
    fullUiLanguageCodes: [...FULL_UI_LANGUAGE_CODES],
    curatedEnrichedCount: CURATED_LANGUAGES.length,
    byCategory,
    bySupportTier,
    byDirection,
    byIsoType,
  };
}

export function lookupWorldwideLanguage(codeOrIso: string): LanguageEntry | null {
  const { byKey } = ensureCatalogBuilt();
  const clean = (codeOrIso || '').trim().toLowerCase();
  if (!clean) return null;
  return byKey.get(clean) || byKey.get(clean.split(/[-_]/)[0]) || null;
}

export function searchWorldwideLanguages(params: {
  q?: string;
  filter?: 'all' | 'full' | 'regional' | 'dialect' | 'indigenous' | 'historical' | 'sign';
  dir?: 'rtl' | 'ltr' | 'all';
  limit?: number;
  offset?: number;
}): { total: number; items: LanguageEntry[] } {
  const { list } = ensureCatalogBuilt();
  const q = (params.q || '').trim().toLowerCase();
  const filter = params.filter || 'all';
  const dirFilter = params.dir || 'all';
  const limit = Math.max(1, Math.min(200, params.limit ?? 60));
  const offset = Math.max(0, params.offset ?? 0);

  const matchesFilter = (entry: LanguageEntry): boolean => {
    if (dirFilter !== 'all' && entry.dir !== dirFilter) return false;
    switch (filter) {
      case 'full':
        return entry.supportTier === 'full';
      case 'regional':
        return entry.category === 'international' || entry.category === 'regional';
      case 'dialect':
        return entry.category === 'dialect';
      case 'indigenous':
        return (
          entry.category === 'minority' ||
          entry.category === 'indigenous' ||
          entry.category === 'endangered'
        );
      case 'historical':
        return entry.category === 'historical' || entry.category === 'constructed';
      case 'sign':
        return entry.category === 'sign';
      default:
        return true;
    }
  };

  if (!q) {
    const filtered = list.filter(matchesFilter);
    return {
      total: filtered.length,
      items: filtered.slice(offset, offset + limit),
    };
  }

  const exactMatches: LanguageEntry[] = [];
  const prefixMatches: LanguageEntry[] = [];
  const containsMatches: LanguageEntry[] = [];

  for (const entry of list) {
    if (!matchesFilter(entry)) continue;

    const codeL = entry.code.toLowerCase();
    const iso3L = entry.iso6393.toLowerCase();
    const iso1L = entry.iso6391?.toLowerCase() || '';
    const nativeL = entry.nativeName.toLowerCase();
    const enL = entry.nameEn.toLowerCase();
    const arL = entry.nameAr.toLowerCase();

    if (codeL === q || iso3L === q || iso1L === q || nativeL === q || enL === q || arL === q) {
      exactMatches.push(entry);
    } else if (
      codeL.startsWith(q) ||
      iso3L.startsWith(q) ||
      nativeL.startsWith(q) ||
      enL.startsWith(q) ||
      arL.startsWith(q)
    ) {
      prefixMatches.push(entry);
    } else if (
      nativeL.includes(q) ||
      enL.includes(q) ||
      arL.includes(q) ||
      entry.region.toLowerCase().includes(q) ||
      (entry.aliases && entry.aliases.some((a) => a.toLowerCase().includes(q)))
    ) {
      containsMatches.push(entry);
    }
  }

  const combined = [...exactMatches, ...prefixMatches, ...containsMatches];
  return {
    total: combined.length,
    items: combined.slice(offset, offset + limit),
  };
}

export interface SignLanguageFeasibilityStudy {
  titleEn: string;
  titleAr: string;
  summaryEn: string;
  summaryAr: string;
  catalogedSignLanguagesCount: number;
  currentCapabilities: Array<{ area: string; status: 'supported' | 'planned'; detailEn: string; detailAr: string }>;
  technicalArchitecture: Array<{ layer: string; detailEn: string; detailAr: string }>;
  keyChallenges: Array<{ titleEn: string; titleAr: string }>;
}

export function getSignLanguageFeasibilityStudy(): SignLanguageFeasibilityStudy {
  const signCount = iso6393.filter((r) => /sign language/i.test(r.name)).length;
  return {
    titleEn: 'Sign Language Video & Gesture Recognition Feasibility Study',
    titleAr: 'دراسة جدوى دعم لغات الإشارة عبر الفيديو والتعرف على الإيماءات',
    summaryEn:
      'Sign languages (such as ASL, Arab Unified/Iraqi/Egyptian/Saudi Sign Languages, BSL, LSF, DGS, JSL) are full visual-spatial languages using handshapes, motion trajectories, facial expressions, and torso posture. DABERHA AI currently catalogs all official ISO 639-3 sign languages and supports written sign gloss & grammar explanations in chat, while real-time video sign translation requires a dedicated multi-frame vision & pose-landmark pipeline.',
    summaryAr:
      'لغات الإشارة (مثل لغة الإشارة العربية والعراقية والمصرية والسعودية وASL وBSL وغيرها) لغات بصرية-مكانية متكاملة تعتمد على شكل اليد وحركتها وتعابير الوجه ووضعية الجسد. يوثّق DABERHA AI حالياً جميع لغات الإشارة المسجلة في ISO 639-3 ويدعم شروحات القواعد وكتابة الـ Gloss النصي داخل المحادثة، بينما تتطلب الترجمة الحية بالفيديو بنية مخصصة لتتبع الإيماءات عبر الإطارات.',
    catalogedSignLanguagesCount: signCount,
    currentCapabilities: [
      {
        area: 'ISO 639-3 Sign Language Registry',
        status: 'supported',
        detailEn: `${signCount} official ISO 639-3 sign languages searchable and selectable with transparent visual-modality notices.`,
        detailAr: `${signCount} لغة إشارة مسجلة رسمياً وفق ISO 639-3 قابلة للبحث والاختيار مع إشعار شفاف بطبيعتها البصرية.`,
      },
      {
        area: 'Written Sign Gloss & Grammar Assistance',
        status: 'supported',
        detailEn: 'AI explains sign grammar, converts sentences to written ASL/Arabic Sign gloss notation, and assists deaf/hard-of-hearing accessibility workflows.',
        detailAr: 'يشرح الذكاء الاصطناعي قواعد لغة الإشارة ويكتب صيغ الـ Gloss النصية ويساعد في تسهيل الوصول النصي.',
      },
      {
        area: 'Real-Time Camera Hand & Facial Landmark Recognition',
        status: 'planned',
        detailEn: 'Requires on-device WebRTC + MediaPipe Holistic (hand/pose/face keypoints) feeding a temporal sequence classifier (Sign-to-Gloss-to-Text) to preserve privacy and stay zero-cost.',
        detailAr: 'يتطلب دمج WebRTC + MediaPipe Holistic على جهاز المستخدم لاستخراج نقاط اليدين والوجه وتمريرها إلى نموذج تسلسلي زمني لتحويل الإشارة إلى نص مع الحفاظ على الخصوصية ومجانية التشغيل.',
      },
      {
        area: '3D Signing Avatar Output (Text-to-Sign)',
        status: 'planned',
        detailEn: 'Requires WebGL rigged skeletal avatar + verified sign-lexicon motion animations per regional sign language.',
        detailAr: 'يتطلب شخصية ثلاثية الأبعاد (WebGL Avatar) مع مكتبة حركات إشارية موثّقة لكل لغة إشارة إقليمية.',
      },
    ],
    technicalArchitecture: [
      {
        layer: '1. Capture Layer (Client Browser)',
        detailEn: 'WebRTC getUserMedia (30fps) with explicit user consent and local frame processing so raw camera video never leaves the browser.',
        detailAr: 'التقاط عبر WebRTC بموافقة صريحة من المستخدم ومعالجة محلية داخل المتصفح حتى لا تغادر صورة الكاميرا جهاز المستخدم.',
      },
      {
        layer: '2. Pose & Hand Keypoint Extraction',
        detailEn: 'On-device WASM/WebGPU hand + face + upper-body landmark extraction (21 keypoints per hand + 468 facial non-manual markers).',
        detailAr: 'استخراج نقاط اليدين والوجه والجزء العلوي من الجسم محلياً عبر WASM/WebGPU (21 نقطة لكل يد مع تعابير الوجه غير اليدوية).',
      },
      {
        layer: '3. Temporal Sign Recognition & LLM Gloss Fluency',
        detailEn: 'Lightweight temporal transformer converts keypoint sequences to gloss tokens; DABERHA AI LLM converts gloss to fluent natural language in any target language.',
        detailAr: 'نموذج تسلسلي يحول تتابع النقاط إلى رموز Gloss، ثم يحوّلها محرك DABERHA AI إلى نص طبيعي سلس بأي لغة.',
      },
    ],
    keyChallenges: [
      {
        titleEn: 'Sign languages are not universal: Iraqi, Egyptian, Gulf, American, and British sign languages have distinct lexicons and grammars.',
        titleAr: 'لغات الإشارة ليست موحّدة عالمياً؛ فالإشارة العراقية والمصرية والخليجية والأمريكية لكل منها مفرداتها وقواعدها المستقلة.',
      },
      {
        titleEn: 'Non-manual signals (eyebrow raise, head tilt, mouthing) carry grammatical meaning and cannot be ignored.',
        titleAr: 'الإشارات غير اليدوية (حركة الحاجبين والرأس وتعابير الوجه) تحمل معاني نحوية أساسية لا يمكن إغفالها.',
      },
      {
        titleEn: 'Scarcity of open, high-accuracy Arabic regional sign datasets requires community-validated dataset partnerships.',
        titleAr: 'ندرة قواعد البيانات المفتوحة عالية الدقة للغات الإشارة العربية والإقليمية تتطلب شراكات مجتمعية موثّقة.',
      },
    ],
  };
}
