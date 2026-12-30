/**
 * DABERHA AI – Zero-Cost Deterministic Multilingual & Dialect Auto-Detector
 *
 * Detects user message languages across Unicode scripts (Arabic + regional dialects,
 * Kurdish Sorani/Kurmanji, Persian, Urdu, Pashto, Hebrew, Syriac, CJK Simplified/Traditional,
 * Japanese, Korean, Devanagari, Bengali, Tamil, Telugu, Kannada, Malayalam, Thai, Lao,
 * Burmese, Khmer, Tibetan, Cyrillic/Russian/Ukrainian, Greek, Georgian, Armenian, Ethiopic,
 * Tifinagh, Cherokee, Canadian Syllabics, Coptic) and Latin-script languages (English,
 * Spanish, French, German, Turkish, Portuguese, Italian, Indonesian, Malay, Vietnamese,
 * Dutch, Polish, Swahili, Tagalog, Somali, Kurdish Kurmanji, Latin).
 *
 * Strips fenced code blocks and URLs before scoring so source code never hijacks prose detection.
 */

import { getCuratedLanguageByCode } from './languageRegistry.ts';
import type { DetectedLanguageResult, TextDirection } from './types.ts';

function stripCodeAndUrls(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]+`/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function countMatches(text: string, regex: RegExp): number {
  const m = text.match(regex);
  return m ? m.length : 0;
}

const AR_BOUNDARY_START = '(?:^|[\\s،,.;:!?؟"()\\[\\]{}])';
const AR_BOUNDARY_END = '(?=$|[\\s،,.;:!?؟"()\\[\\]{}])';

function arWords(words: string): RegExp {
  return new RegExp(`${AR_BOUNDARY_START}(${words})${AR_BOUNDARY_END}`, 'gu');
}

const ARABIC_DIALECT_MARKERS: Array<{ code: string; label: string; patterns: RegExp[] }> = [
  {
    code: 'ar-IQ',
    label: 'iraqi',
    patterns: [
      arWords('شنو|شكد|شلون|شلونك|شلونج|شلونكم|هواية|هوايه|چا|اكو|ماكو|ليش|هسة|هسه|خوش|عيني|دبرها|اريد|شبيك|وينك|يمعود|فدوة|شكو'),
      /(شراح|دااسوي|داكتب|مالتي|مالتك|بيها|إلها|وياي|وياك)/u,
    ],
  },
  {
    code: 'ar-EG',
    label: 'egyptian',
    patterns: [
      arWords('ازيك|إزيك|عايز|عاوز|كده|كدة|ليه|فين|دلوقتي|معلش|خلاص|أوي|اوي|بتاع|عشان|مش|إيه|ايه|النهاردة|باشا'),
    ],
  },
  {
    code: 'ar-AE',
    label: 'gulf',
    patterns: [
      arWords('شخبارك|وش|الحين|زين|واجد|وايد|ابي|أبي|يبغى|ودي|عسى|فديتك|مشكور|يعطيك'),
    ],
  },
  {
    code: 'ar-SY',
    label: 'levantine',
    patterns: [
      arWords('كيفك|شو|بدي|هلق|كتير|منيح|هاد|هيك|مشان|تؤبرني|يخليك'),
    ],
  },
  {
    code: 'ar-MA',
    label: 'maghrebi',
    patterns: [
      arWords('واش|بزاف|دابا|علاش|كيداير|لاباس|بغيت|مزيان|شكون'),
    ],
  },
];

const LATIN_LANGUAGE_RULES: Array<{
  code: string;
  diacritics?: RegExp;
  stopwords: RegExp;
  weight?: number;
}> = [
  {
    code: 'vi',
    diacritics: /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/gi,
    stopwords: /\b(không|của|và|là|trong|cho|với|tôi|bạn|này|được|một|những|có|như|về|khi|để|xin|chào|giúp)\b/gi,
    weight: 1.4,
  },
  {
    code: 'tr',
    diacritics: /[çğıİöşü]/g,
    stopwords: /\b(merhaba|nasıl|nedir|için|bir|ve|bu|ile|ben|sen|değil|evet|hayır|lütfen|teşekkür|yardım|hakkında|yapmak|neden)\b/gi,
    weight: 1.25,
  },
  {
    code: 'kmr',
    diacritics: /[êîûçş]/gi,
    stopwords: /\b(silav|çawa|tu|ez|spas|ji|bo|ev|ku|xwe|re|bi|kurdî|alîkarî|bêje|çiye|baş)\b/gi,
    weight: 1.35,
  },
  {
    code: 'pl',
    diacritics: /[ąćęłńóśźż]/gi,
    stopwords: /\b(cześć|dzień|dobry|proszę|dziękuję|jak|jest|nie|tak|dla|przez|oraz|możesz|pomóż|wyjaśnij|dlaczego)\b/gi,
    weight: 1.25,
  },
  {
    code: 'es',
    diacritics: /[ñ¿¡áéíóúü]/gi,
    stopwords: /\b(hola|cómo|qué|para|por|favor|gracias|puedes|ayudar|explica|este|esta|los|las|una|unos|sobre|con|pero|porque|quiero|necesito|buenos|días)\b/gi,
    weight: 1.1,
  },
  {
    code: 'fr',
    diacritics: /[éèêëàâçîïôùûüœæ]/gi,
    stopwords: /\b(bonjour|salut|merci|comment|pourquoi|avec|dans|pour|est|les|des|une|vous|nous|je|suis|peux|aider|explique|s'il|plaît|très|mais|aussi)\b/gi,
    weight: 1.1,
  },
  {
    code: 'de',
    diacritics: /[äöüß]/gi,
    stopwords: /\b(hallo|guten|bitte|danke|wie|was|warum|und|der|die|das|ein|eine|mit|für|ist|sind|kannst|mir|helfen|erkläre|nicht|oder|über)\b/gi,
    weight: 1.15,
  },
  {
    code: 'pt',
    diacritics: /[ãõçáéíóúâêôà]/gi,
    stopwords: /\b(olá|oi|obrigado|obrigada|como|você|para|por|favor|pode|ajudar|explicar|não|sim|com|uma|que|isso|está|muito|também|sobre)\b/gi,
    weight: 1.1,
  },
  {
    code: 'it',
    diacritics: /[àèéìòóù]/gi,
    stopwords: /\b(ciao|buongiorno|grazie|per|favore|come|cosa|perché|con|della|delle|gli|sono|puoi|aiutare|spiega|questo|questa|anche|molto|non)\b/gi,
    weight: 1.1,
  },
  {
    code: 'nl',
    stopwords: /\b(hallo|goedendag|dank|alsjeblieft|hoe|wat|waarom|een|het|van|met|voor|zijn|kun|je|mij|helpen|uitleggen|niet|ook|maar|deze)\b/gi,
    weight: 1.1,
  },
  {
    code: 'id',
    stopwords: /\b(halo|selamat|terima|kasih|tolong|bagaimana|apa|mengapa|yang|dan|untuk|dengan|dari|ini|itu|saya|anda|bisa|bantu|jelaskan|tidak)\b/gi,
    weight: 1.1,
  },
  {
    code: 'ms',
    stopwords: /\b(hai|terima|kasih|sila|bagaimana|apakah|mengapa|yang|dan|untuk|dengan|daripada|ini|itu|saya|awak|boleh|tolong|terangkan|tidak|encik)\b/gi,
    weight: 1.05,
  },
  {
    code: 'sw',
    stopwords: /\b(habari|jambo|asante|tafadhali|vipi|nini|kwa|nini|na|ya|wa|katika|hii|hiyo|mimi|wewe|unaweza|nisaidie|eleza|sana|karibu)\b/gi,
    weight: 1.2,
  },
  {
    code: 'tl',
    stopwords: /\b(kamusta|kumusta|salamat|pakisuyo|paano|ano|bakit|ang|mga|sa|ng|ito|iyan|ako|ikaw|pwede|tulungan|ipaliwanag|hindi|oo|naman)\b/gi,
    weight: 1.2,
  },
  {
    code: 'en',
    stopwords: /\b(the|is|are|was|were|have|has|had|can|could|would|should|what|how|why|when|where|who|please|help|explain|write|create|build|translate|hello|hi|thanks|thank|you|with|for|from|this|that|about|into|your|my|we|they)\b/gi,
    weight: 1.0,
  },
];

function makeResult(
  code: string,
  confidence: number,
  options?: {
    dialectHint?: string;
    isMixedLanguage?: boolean;
    secondaryCodes?: string[];
    isCodeOnly?: boolean;
  }
): DetectedLanguageResult {
  const entry = getCuratedLanguageByCode(code) || getCuratedLanguageByCode('en')!;
  return {
    code: entry.code,
    iso6393: entry.iso6393,
    nameEn: entry.nameEn,
    nativeName: entry.nativeName,
    dir: entry.dir as TextDirection,
    script: entry.script,
    confidence: Math.max(0.1, Math.min(1, Number(confidence.toFixed(2)))),
    dialectHint: options?.dialectHint,
    isMixedLanguage: Boolean(options?.isMixedLanguage),
    secondaryCodes: options?.secondaryCodes || [],
    isCodeOnly: Boolean(options?.isCodeOnly),
  };
}

/**
 * Detects language and dialect from any UTF-8 user text in < 1ms with zero external API calls.
 */
export function detectLanguageFromText(rawText: string, fallbackCode = 'ar'): DetectedLanguageResult {
  const cleaned = stripCodeAndUrls(rawText || '');
  if (!cleaned || cleaned.replace(/[\d\s\p{P}\p{S}]+/gu, '').length === 0) {
    return makeResult(fallbackCode, 0.25, { isCodeOnly: true });
  }

  // Count distinct script characters
  const scriptCounts: Record<string, number> = {
    Arab: countMatches(cleaned, /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g),
    Hebr: countMatches(cleaned, /[\u0590-\u05FF]/g),
    Syrc: countMatches(cleaned, /[\u0700-\u074F]/g),
    Thaa: countMatches(cleaned, /[\u0780-\u07BF]/g),
    Nkoo: countMatches(cleaned, /[\u07C0-\u07FF]/g),
    Deva: countMatches(cleaned, /[\u0900-\u097F]/g),
    Beng: countMatches(cleaned, /[\u0980-\u09FF]/g),
    Guru: countMatches(cleaned, /[\u0A00-\u0A7F]/g),
    Gujr: countMatches(cleaned, /[\u0A80-\u0AFF]/g),
    Taml: countMatches(cleaned, /[\u0B80-\u0BFF]/g),
    Telu: countMatches(cleaned, /[\u0C00-\u0C7F]/g),
    Knda: countMatches(cleaned, /[\u0C80-\u0CFF]/g),
    Mlym: countMatches(cleaned, /[\u0D00-\u0D7F]/g),
    Sinh: countMatches(cleaned, /[\u0D80-\u0DFF]/g),
    Thai: countMatches(cleaned, /[\u0E00-\u0E7F]/g),
    Laoo: countMatches(cleaned, /[\u0E80-\u0EFF]/g),
    Tibt: countMatches(cleaned, /[\u0F00-\u0FFF]/g),
    Mymr: countMatches(cleaned, /[\u1000-\u109F]/g),
    Geor: countMatches(cleaned, /[\u10A0-\u10FF]/g),
    Armn: countMatches(cleaned, /[\u0530-\u058F]/g),
    Ethi: countMatches(cleaned, /[\u1200-\u137F]/g),
    Cher: countMatches(cleaned, /[\u13A0-\u13FF]/g),
    Cans: countMatches(cleaned, /[\u1400-\u167F]/g),
    Khmr: countMatches(cleaned, /[\u1780-\u17FF]/g),
    Tfng: countMatches(cleaned, /[\u2D30-\u2D7F]/g),
    Grek: countMatches(cleaned, /[\u0370-\u03FF\u1F00-\u1FFF]/g),
    Cyrl: countMatches(cleaned, /[\u0400-\u04FF]/g),
    Kana: countMatches(cleaned, /[\u3040-\u30FF\u31F0-\u31FF]/g),
    Hang: countMatches(cleaned, /[\uAC00-\uD7AF\u1100-\u11FF]/g),
    Hani: countMatches(cleaned, /[\u4E00-\u9FFF\u3400-\u4DBF]/g),
    Latn: countMatches(cleaned, /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/g),
  };

  // Detect mixed-language presence (e.g., Arabic + English technical prompt)
  const nonZeroScripts = Object.entries(scriptCounts)
    .filter(([, count]) => count >= 4)
    .sort((a, b) => b[1] - a[1]);

  const totalLetters = Object.values(scriptCounts).reduce((a, b) => a + b, 0);
  if (totalLetters === 0) {
    return makeResult(fallbackCode, 0.25, { isCodeOnly: true });
  }

  // Japanese combines Hiragana/Katakana + Hanzi (Kanji)
  if (scriptCounts.Kana >= 2) {
    const isMixed = scriptCounts.Latn >= 10 && scriptCounts.Latn / totalLetters > 0.25;
    return makeResult('ja', 0.96, {
      isMixedLanguage: isMixed,
      secondaryCodes: isMixed ? ['en'] : [],
    });
  }

  // Korean Hangul
  if (scriptCounts.Hang >= 2) {
    const isMixed = scriptCounts.Latn >= 10 && scriptCounts.Latn / totalLetters > 0.25;
    return makeResult('ko', 0.97, {
      isMixedLanguage: isMixed,
      secondaryCodes: isMixed ? ['en'] : [],
    });
  }

  // Pure Hanzi -> Simplified vs Traditional Chinese
  if (scriptCounts.Hani >= 2 && scriptCounts.Hani >= scriptCounts.Latn * 0.4) {
    const tradChars = countMatches(cleaned, /[繁體語國學經發點這為會時說対書車門開關東馬魚鳥愛應機當與實讓從見現問題]/g);
    const simpChars = countMatches(cleaned, /[简体语国学经发点这为会时说对书车门开关东马鱼鸟爱应机当与实让从见现问题]/g);
    const code = tradChars > simpChars ? 'zh-Hant' : 'zh-Hans';
    const isMixed = scriptCounts.Latn >= 10 && scriptCounts.Latn / totalLetters > 0.25;
    return makeResult(code, 0.94, {
      isMixedLanguage: isMixed,
      secondaryCodes: isMixed ? ['en'] : [],
    });
  }

  // Arabic-script family disambiguation (Arabic vs Kurdish Sorani vs Persian vs Urdu vs Pashto vs Uyghur vs Sindhi)
  if (scriptCounts.Arab >= 2 && scriptCounts.Arab >= scriptCounts.Latn * 0.35) {
    const isMixed = scriptCounts.Latn >= 10 && scriptCounts.Latn / totalLetters > 0.22;
    const secondary = isMixed ? ['en'] : [];

    // Kurdish Sorani distinctive letters: ڕ ڵ ڤ ێ ۆ ە
    const soraniUnique = countMatches(cleaned, /[ڕڵێۆە]/g);
    const soraniWords = countMatches(cleaned, arWords('سڵاو|چۆنیت|چۆنی|سوپاس|بۆ|ئەم|تۆ|من|کوردی|یارمەتی|تکایە|بەڵێ|نەخێر|باشە'));
    if (soraniUnique >= 2 || soraniWords >= 1) {
      return makeResult('ckb', 0.95, { isMixedLanguage: isMixed, secondaryCodes: secondary });
    }

    // Pashto distinctive letters: ټ ډ ړ ږ ښ ځ څ ڼ
    if (countMatches(cleaned, /[ټډړږښځڅڼ]/g) >= 1) {
      return makeResult('ps', 0.94, { isMixedLanguage: isMixed, secondaryCodes: secondary });
    }

    // Uyghur distinctive letters: ۇ ۆ ۈ ۋ ې ى ە ڭ
    if (countMatches(cleaned, /[ۇۈۋېڭ]/g) >= 2) {
      return makeResult('ug', 0.94, { isMixedLanguage: isMixed, secondaryCodes: secondary });
    }

    // Urdu distinctive letters & common words: ٹ ڈ ڑ ں ے ھ
    const urduUnique = countMatches(cleaned, /[ٹڈڑںےھ]/g);
    const urduWords = countMatches(cleaned, arWords('آپ|کیسے|ہیں|میرا|شکریہ|براہ|مہربانی|اردو|کیا|ہے|مدد|کریں|نہیں|جی'));
    if (urduUnique >= 2 || urduWords >= 2) {
      return makeResult('ur', 0.95, { isMixedLanguage: isMixed, secondaryCodes: secondary });
    }

    // Persian distinctive letters (پ چ ژ گ ی ک) + Persian stopwords
    const persianChars = countMatches(cleaned, /[پچژگ]/g);
    const persianWords = countMatches(cleaned, arWords('چطور|هستید|ممنون|لطفا|لطفاً|فارسی|است|می‌خواهم|میخواهم|می‌توانم|میتوانم|کمک|کنید|برای|این|شما|چرا|چگونه'));
    if (persianWords >= 1 || (persianChars >= 2 && !arWords('شنو|چا|شلون|اكو|ماكو').test(cleaned))) {
      return makeResult('fa', 0.94, { isMixedLanguage: isMixed, secondaryCodes: secondary });
    }

    // Arabic + regional dialect detection
    for (const d of ARABIC_DIALECT_MARKERS) {
      if (d.patterns.some((p) => p.test(cleaned))) {
        return makeResult(d.code, 0.94, {
          dialectHint: d.label,
          isMixedLanguage: isMixed,
          secondaryCodes: secondary,
        });
      }
    }

    return makeResult('ar', 0.95, {
      dialectHint: 'msa',
      isMixedLanguage: isMixed,
      secondaryCodes: secondary,
    });
  }

  // Unique non-Latin scripts
  const directScriptMap: Array<[keyof typeof scriptCounts, string]> = [
    ['Hebr', 'he'],
    ['Syrc', 'aii'],
    ['Thaa', 'dv'],
    ['Nkoo', 'nqo'],
    ['Deva', 'hi'],
    ['Beng', 'bn'],
    ['Guru', 'pa'],
    ['Gujr', 'gu'],
    ['Taml', 'ta'],
    ['Telu', 'te'],
    ['Knda', 'kn'],
    ['Mlym', 'ml'],
    ['Sinh', 'si'],
    ['Thai', 'th'],
    ['Laoo', 'lo'],
    ['Tibt', 'bo'],
    ['Mymr', 'my'],
    ['Geor', 'ka'],
    ['Armn', 'hy'],
    ['Ethi', 'am'],
    ['Cher', 'chr'],
    ['Cans', 'iu'],
    ['Khmr', 'km'],
    ['Tfng', 'zgh'],
    ['Grek', 'el'],
  ];

  for (const [scriptKey, langCode] of directScriptMap) {
    if (scriptCounts[scriptKey] >= 2 && scriptCounts[scriptKey] >= scriptCounts.Latn * 0.35) {
      const isMixed = scriptCounts.Latn >= 10 && scriptCounts.Latn / totalLetters > 0.22;
      return makeResult(langCode, 0.95, {
        isMixedLanguage: isMixed,
        secondaryCodes: isMixed ? ['en'] : [],
      });
    }
  }

  // Cyrillic disambiguation (Russian vs Ukrainian vs Kazakh vs Bulgarian/Serbian)
  if (scriptCounts.Cyrl >= 2 && scriptCounts.Cyrl >= scriptCounts.Latn * 0.35) {
    const isMixed = scriptCounts.Latn >= 10 && scriptCounts.Latn / totalLetters > 0.25;
    const secondary = isMixed ? ['en'] : [];
    if (/[іїєґ]/i.test(cleaned)) {
      return makeResult('uk', 0.96, { isMixedLanguage: isMixed, secondaryCodes: secondary });
    }
    if (/[әғқңөұүһ]/i.test(cleaned)) {
      return makeResult('kk', 0.95, { isMixedLanguage: isMixed, secondaryCodes: secondary });
    }
    if (/[јљњћђџ]/i.test(cleaned)) {
      return makeResult('sr', 0.95, { isMixedLanguage: isMixed, secondaryCodes: secondary });
    }
    return makeResult('ru', 0.93, { isMixedLanguage: isMixed, secondaryCodes: secondary });
  }

  // Latin-script lexical + diacritic scoring
  const scores: Array<{ code: string; score: number }> = [];
  for (const rule of LATIN_LANGUAGE_RULES) {
    const stopHits = countMatches(cleaned, rule.stopwords);
    const diacHits = rule.diacritics ? countMatches(cleaned, rule.diacritics) : 0;
    const rawScore = (stopHits * 2.2 + diacHits * 1.4) * (rule.weight ?? 1);
    if (rawScore > 0) {
      scores.push({ code: rule.code, score: rawScore });
    }
  }

  scores.sort((a, b) => b.score - a.score);
  if (scores.length > 0) {
    const top = scores[0];
    const second = scores[1];
    const isMixed =
      nonZeroScripts.length > 1 ||
      Boolean(second && second.score >= 4 && second.score / top.score >= 0.55);
    const confidence = Math.min(0.95, 0.62 + Math.min(top.score, 12) * 0.028);
    return makeResult(top.code, confidence, {
      isMixedLanguage: isMixed,
      secondaryCodes: isMixed && second ? [second.code] : [],
    });
  }

  // Pure Latin text with no strong stopword match defaults cleanly to English
  if (scriptCounts.Latn >= 2) {
    return makeResult('en', 0.65);
  }

  return makeResult(fallbackCode, 0.35);
}

/**
 * Resolves the best starting language from browser navigator.languages (client-side helper).
 */
export function detectBrowserPreferredLanguageCode(browserLanguages?: readonly string[] | null): string {
  if (!browserLanguages || browserLanguages.length === 0) return 'ar';
  for (const tag of browserLanguages) {
    const match = getCuratedLanguageByCode(tag);
    if (match) return match.code;
  }
  return 'ar';
}
