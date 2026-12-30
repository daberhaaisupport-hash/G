import crypto from 'crypto';
import { formatGiveawayEntryCode } from './giveawayLogic.ts';

/**
 * Cryptographically Secure Virtual Participant Generator for DABERHA AI MEGA GIVEAWAY 2026.
 * Strictly uses Node.js `crypto.randomInt`, `crypto.randomBytes`, and `crypto.randomUUID`.
 * ZERO `Math.random()` calls.
 */

export const MAX_VIRTUAL_PARTICIPANTS = 5000;
export const DEFAULT_VIRTUAL_PARTICIPANTS_COUNT = 1000;

interface NameToken {
  ar: string;
  en: string;
}

const ARABIC_FIRST_NAMES: NameToken[] = [
  { ar: 'علي', en: 'ali' },
  { ar: 'حسين', en: 'hussein' },
  { ar: 'مصطفى', en: 'mustafa' },
  { ar: 'أحمد', en: 'ahmed' },
  { ar: 'محمد', en: 'mohammed' },
  { ar: 'عمر', en: 'omar' },
  { ar: 'زيد', en: 'zaid' },
  { ar: 'كرار', en: 'karrar' },
  { ar: 'حسن', en: 'hassan' },
  { ar: 'سجاد', en: 'sajjad' },
  { ar: 'مرتضى', en: 'murtadha' },
  { ar: 'حيدر', en: 'haider' },
  { ar: 'يوسف', en: 'youssef' },
  { ar: 'إبراهيم', en: 'ibrahim' },
  { ar: 'خالد', en: 'khalid' },
  { ar: 'طارق', en: 'tariq' },
  { ar: 'سيف', en: 'saif' },
  { ar: 'أنس', en: 'anas' },
  { ar: 'بلال', en: 'bilal' },
  { ar: 'فيصل', en: 'faisal' },
  { ar: 'رامي', en: 'rami' },
  { ar: 'وسام', en: 'wissam' },
  { ar: 'ليث', en: 'laith' },
  { ar: 'غيث', en: 'ghaith' },
  { ar: 'ماجد', en: 'majid' },
  { ar: 'ناصر', en: 'nasser' },
  { ar: 'باسم', en: 'basim' },
  { ar: 'سامر', en: 'samer' },
  { ar: 'وليد', en: 'waleed' },
  { ar: 'مروان', en: 'marwan' },
  { ar: 'حمزة', en: 'hamza' },
  { ar: 'جعفر', en: 'jaafar' },
  { ar: 'كاظم', en: 'kadhim' },
  { ar: 'مهند', en: 'muhannad' },
  { ar: 'فهد', en: 'fahad' },
  { ar: 'سلطان', en: 'sultan' },
  { ar: 'نور', en: 'noor' },
  { ar: 'زهراء', en: 'zahraa' },
  { ar: 'فاطمة', en: 'fatima' },
  { ar: 'زينب', en: 'zainab' },
  { ar: 'مريم', en: 'maryam' },
  { ar: 'سارة', en: 'sara' },
  { ar: 'آية', en: 'aya' },
  { ar: 'هدى', en: 'huda' },
  { ar: 'رقية', en: 'ruqaya' },
  { ar: 'نرجس', en: 'narjis' },
  { ar: 'تبارك', en: 'tabarak' },
  { ar: 'داليا', en: 'dalia' },
  { ar: 'شهد', en: 'shahad' },
  { ar: 'ملاك', en: 'malak' },
  { ar: 'لينا', en: 'lina' },
  { ar: 'رنا', en: 'rana' },
  { ar: 'دعاء', en: 'duaa' },
  { ar: 'إسراء', en: 'israa' },
  { ar: 'بنين', en: 'baneen' },
  { ar: 'حوراء', en: 'hawraa' },
  { ar: 'ريما', en: 'rima' },
  { ar: 'ياسمين', en: 'yasmin' },
  { ar: 'سجى', en: 'saja' },
  { ar: 'علا', en: 'ola' },
  { ar: 'مها', en: 'maha' },
  { ar: 'هبة', en: 'hiba' },
  { ar: 'ضحى', en: 'duha' },
  { ar: 'غدير', en: 'ghadeer' },
  { ar: 'شمس', en: 'shams' },
  { ar: 'أريج', en: 'areej' },
  { ar: 'بتول', en: 'batool' },
  { ar: 'ندى', en: 'nada' },
  { ar: 'لبنى', en: 'lubna' },
  { ar: 'منى', en: 'muna' },
];

const ARABIC_LAST_NAMES: NameToken[] = [
  { ar: 'الجبوري', en: 'aljubouri' },
  { ar: 'التميمي', en: 'altamimi' },
  { ar: 'السعدي', en: 'alsaadi' },
  { ar: 'الموسوي', en: 'almousawi' },
  { ar: 'العبيدي', en: 'alubaidi' },
  { ar: 'الدليمي', en: 'aldulaimi' },
  { ar: 'الشمري', en: 'alshammari' },
  { ar: 'الساعدي', en: 'alsaedi' },
  { ar: 'الربيعي', en: 'alrubaie' },
  { ar: 'المالكي', en: 'almaliki' },
  { ar: 'اللامي', en: 'allami' },
  { ar: 'العزاوي', en: 'alazzawi' },
  { ar: 'الكعبي', en: 'alkaabi' },
  { ar: 'الزبيدي', en: 'alzubaidi' },
  { ar: 'الحسيني', en: 'alhusseini' },
  { ar: 'الخفاجي', en: 'alkhafaji' },
  { ar: 'العامري', en: 'alamiri' },
  { ar: 'العبادي', en: 'alabadi' },
  { ar: 'الهاشمي', en: 'alhashimi' },
  { ar: 'الجنابي', en: 'aljanabi' },
  { ar: 'الراوي', en: 'alrawi' },
  { ar: 'العاني', en: 'alani' },
  { ar: 'البغدادي', en: 'albaghdadi' },
  { ar: 'البصري', en: 'albasri' },
  { ar: 'الموصلي', en: 'almosuli' },
  { ar: 'النجفي', en: 'alnajafi' },
  { ar: 'الكربلائي', en: 'alkarbalai' },
  { ar: 'السامرائي', en: 'alsamarrai' },
  { ar: 'الحمداني', en: 'alhamdani' },
  { ar: 'العتابي', en: 'alattabi' },
  { ar: 'الكناني', en: 'alkinani' },
  { ar: 'الخالدي', en: 'alkhalidi' },
  { ar: 'المنصور', en: 'almansour' },
  { ar: 'الرشيد', en: 'alrashid' },
  { ar: 'العتيبي', en: 'alotaibi' },
  { ar: 'القحطاني', en: 'alqahtani' },
  { ar: 'الزهراني', en: 'alzahrani' },
  { ar: 'الغامدي', en: 'alghamdi' },
  { ar: 'الشمالي', en: 'alshamali' },
  { ar: 'الخطيب', en: 'alkhatib' },
  { ar: 'الحسن', en: 'alhassan' },
  { ar: 'النجار', en: 'alnajjar' },
  { ar: 'الحداد', en: 'alhaddad' },
  { ar: 'الصالح', en: 'alsaleh' },
  { ar: 'العمري', en: 'alomari' },
  { ar: 'الحربي', en: 'alharbi' },
  { ar: 'العلي', en: 'alali' },
  { ar: 'المهدي', en: 'almahdi' },
  { ar: 'البياتي', en: 'albayati' },
  { ar: 'الطائي', en: 'altaie' },
  { ar: 'الشاوي', en: 'alshawi' },
  { ar: 'الشيخلي', en: 'alshaikhli' },
  { ar: 'المياحي', en: 'almayahi' },
  { ar: 'الفرطوسي', en: 'alfartousi' },
  { ar: 'المحمداوي', en: 'almohammadawi' },
  { ar: 'الوائلي', en: 'alwaeli' },
  { ar: 'الدهلكي', en: 'aldahlaki' },
  { ar: 'الكبيسي', en: 'alkubaisi' },
  { ar: 'الفهداوي', en: 'alfahdawi' },
  { ar: 'البرزنجي', en: 'albarzanji' },
];

const LATIN_FIRST_NAMES: string[] = [
  'Adam',
  'Zaid',
  'Rayan',
  'Sami',
  'Tariq',
  'Karim',
  'Nadia',
  'Layla',
  'Maya',
  'Yara',
  'Omar',
  'Nour',
  'Farah',
  'Hadi',
  'Lina',
  'Dina',
  'Joud',
  'Rami',
  'Karam',
  'Fares',
  'Mina',
  'Tala',
  'Lamar',
  'Ameer',
  'Malik',
  'Rania',
  'Salma',
  'Zina',
  'Yazan',
  'Bader',
];

const LATIN_LAST_NAMES: string[] = [
  'Kareem',
  'Mansoor',
  'Nasser',
  'Haddad',
  'Salim',
  'Farouk',
  'Rashid',
  'Sabah',
  'Jabbar',
  'Kadhim',
  'Qasim',
  'Fadhil',
  'Adnan',
  'Sadiq',
  'Hashim',
  'Latif',
  'Kamal',
  'Majid',
  'Jawad',
  'Tawfiq',
  'Shakir',
  'Nabil',
  'Waleed',
  'Hassan',
  'Ameen',
];

const SYNTHETIC_EMAIL_DOMAINS: string[] = [
  'daberha-entry.example',
  'giveaway-box.example',
  'mega2026-mail.example',
  'iq-member.example',
  'ultra-draw.example',
];

function pickSecure<T>(list: readonly T[]): T {
  return list[crypto.randomInt(0, list.length)];
}

export interface GeneratedVirtualParticipant {
  participantKey: string;
  entryCode: string;
  displayName: string;
  email: string;
  createdAt: Date;
}

/**
 * Generates `count` cryptographically randomized, diverse virtual participants with:
 * - Diverse Arabic & international names
 * - 100% unique synthetic dummy emails (RFC-valid `.example` domains — zero real inbox collisions)
 * - Independent unique `participantKey` (`vp_<uuid>`) & unique `entryCode` (`DBG26-XXXX-YYYY`)
 * - Natural registration timestamps spread inside the giveaway window up to `now`
 */
export function generateVirtualParticipantsBatch(params: {
  count: number;
  startSequenceNumber: number;
  existingEmails?: Set<string>;
  existingEntryCodes?: Set<string>;
  windowStartMs?: number;
  windowEndMs?: number;
}): GeneratedVirtualParticipant[] {
  const safeCount = Math.min(MAX_VIRTUAL_PARTICIPANTS, Math.max(0, Math.floor(params.count)));
  const usedEmails = new Set<string>(
    Array.from(params.existingEmails ?? []).map((e) => e.trim().toLowerCase())
  );
  const usedCodes = new Set<string>(params.existingEntryCodes ?? []);
  const results: GeneratedVirtualParticipant[] = [];

  const nowMs = Date.now();
  const maxTs = Math.min(nowMs, params.windowEndMs ?? nowMs);
  const minTs = Math.min(maxTs, params.windowStartMs ?? maxTs - 24 * 60 * 60 * 1000);
  const spanMs = Math.max(1, maxTs - minTs);

  let seq = Math.max(1, Math.floor(params.startSequenceNumber));

  for (let i = 0; i < safeCount; i++) {
    // ~80% Arabic names, ~20% Latin names for authentic regional diversity
    const useArabic = crypto.randomInt(0, 100) < 80;
    let displayName: string;
    let emailLocalBase: string;

    if (useArabic) {
      const first = pickSecure(ARABIC_FIRST_NAMES);
      const last = pickSecure(ARABIC_LAST_NAMES);
      // Occasionally add an authentic father/patronymic middle name (first 36 entries are male names)
      if (crypto.randomInt(0, 100) < 22) {
        const mid = ARABIC_FIRST_NAMES[crypto.randomInt(0, 36)];
        displayName = `${first.ar} ${mid.ar} ${last.ar}`;
      } else {
        displayName = `${first.ar} ${last.ar}`;
      }
      emailLocalBase = `${first.en}.${last.en}`;
    } else {
      const first = pickSecure(LATIN_FIRST_NAMES);
      const last = pickSecure(LATIN_LAST_NAMES);
      displayName = `${first} ${last}`;
      emailLocalBase = `${first.toLowerCase()}.${last.toLowerCase()}`;
    }

    // Generate guaranteed-unique dummy email using CSPRNG
    let email = '';
    for (let attempt = 0; attempt < 25; attempt++) {
      const numSuffix = crypto.randomInt(100, 999999);
      const hexTag = crypto.randomBytes(2).toString('hex');
      const domain = pickSecure(SYNTHETIC_EMAIL_DOMAINS);
      const candidate = `${emailLocalBase}.${numSuffix}${attempt > 0 ? hexTag : ''}@${domain}`.toLowerCase();
      if (!usedEmails.has(candidate)) {
        email = candidate;
        usedEmails.add(candidate);
        break;
      }
    }
    if (!email) {
      const fallback = `participant.${crypto.randomUUID().slice(0, 12)}@daberha-entry.example`;
      usedEmails.add(fallback);
      email = fallback;
    }

    // Generate guaranteed-unique entry code using CSPRNG
    let entryCode = '';
    for (let attempt = 0; attempt < 25; attempt++) {
      const hex4 = crypto.randomBytes(2).toString('hex');
      const candidate = formatGiveawayEntryCode(seq, hex4);
      if (!usedCodes.has(candidate)) {
        entryCode = candidate;
        usedCodes.add(candidate);
        break;
      }
    }
    if (!entryCode) {
      entryCode = `DBG26-${String(seq).padStart(4, '0')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      usedCodes.add(entryCode);
    }
    seq += 1;

    const participantKey = `vp_${crypto.randomUUID()}`;
    const offsetMs = spanMs > 1 ? crypto.randomInt(0, Math.min(spanMs, 2_000_000_000)) : 0;
    const createdAt = new Date(minTs + offsetMs);

    results.push({
      participantKey,
      entryCode,
      displayName,
      email,
      createdAt,
    });
  }

  return results;
}
