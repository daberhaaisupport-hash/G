/**
 * DABERHA AI — Multimodal Intelligence, Voice AI, Creative Studio & Capabilities Engine
 * - Strict pre-dispatch modality capability verification (Text, Image/OCR, PDF, DOCX, XLSX, PPTX, CSV, Audio, Video).
 * - Multi-file analysis in a single request.
 * - Free Voice AI turn (browser Web Speech API STT/TTS + server AI response with Smart Memory)
 *   plus optional server-side audio transcription when GEMINI_API_KE is active.
 * - Creative Studio (scripts, ads, social posts, Reels/Shorts ideas, storyboards, marketing,
 *   video titles/descriptions, valid downloadable SRT subtitles, and real verified image generation).
 * - Honest capability reporting: never fakes unavailable video generation APIs or paid providers.
 */

import { desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { userMemories } from '../../db/schema.ts';
import {
  checkModalitySupport,
  CREATIVE_PLATFORM_FORMATS,
  generateSrtSubtitles,
  rankRelevantMemories,
  type InputModalityType,
  type SrtCueInput,
} from '../../utils/superPlatformLogic.ts';
import { parseIntelFile } from '../fileIntelligence.ts';
import {
  discoverAllVerifiedFreeCandidates,
  executeFreeMultiEngineText,
} from '../freeEngineHub.ts';
import {
  FREE_IMAGE_MODEL_ID,
  generateImageWithGemini,
  getGeminiClient,
  getVerifiedImageModel,
  isGeminiConfigured,
} from '../gemini.ts';

export interface IncomingMultimodalFile {
  fileName: string;
  mimeType: string;
  base64Data: string;
}

export async function getSuperPlatformCapabilities() {
  const [discovery, imageStatus] = await Promise.all([
    discoverAllVerifiedFreeCandidates(),
    getVerifiedImageModel(),
  ]);

  const hasGeminiKey = isGeminiConfigured();
  const hasTextEngine = discovery.candidates.length > 0;

  const modalities: InputModalityType[] = [
    'text',
    'image',
    'pdf',
    'docx',
    'xlsx',
    'pptx',
    'csv',
    'audio',
    'video',
  ];

  const modalityMatrix = modalities.map((m) => ({
    modality: m,
    ...checkModalitySupport({ modality: m, hasGeminiKey, hasTextEngine }),
  }));

  return {
    verifiedZeroCostOnly: true,
    totalVerifiedFreeModels: discovery.candidates.length,
    connectedEngines: Array.from(
      new Set(discovery.candidates.flatMap((c) => c.engineBuckets))
    ),
    modalities: modalityMatrix,
    features: {
      superAgent: { supported: hasTextEngine, modes: 5, agents: 8 },
      aiBrowser: {
        supported: hasTextEngine,
        ssrfProtected: true,
        approvalGateRequired: true,
      },
      codingSandbox: {
        supported: true,
        isolatedJsVm: true,
        htmlLivePreview: true,
      },
      voiceAi: {
        browserWebSpeechFree: true,
        serverAudioTranscription: hasGeminiKey,
        noteAr: hasGeminiKey
          ? 'المحادثة الصوتية تعمل مجاناً عبر المتصفح (Web Speech API) مع دعم تفريغ التسجيلات الصوتية على الخادم.'
          : 'المحادثة الصوتية تعمل مجاناً عبر المتصفح (Web Speech API). تفريغ الملفات الصوتية المرفوعة يتطلب GEMINI_API_KE.',
      },
      creativeImageGeneration: {
        supported: imageStatus.verified,
        model: imageStatus.model || FREE_IMAGE_MODEL_ID,
        noteAr: 'توليد صور حقيقي مجاني عبر محرك الصور المعتمد في DABERHA AI.',
      },
      creativeVideoGeneration: {
        supported: false,
        noteAr:
          'توليد ملفات الفيديو الحقيقية يتطلب واجهة API مدفوعة منفصلة غير مفعّلة حالياً (للالتزام بسياسة 0$ مجاني). يمكنك توليد السيناريو والستوري بورد والـ SRT والصور المرجعية الحقيقية مجاناً.',
      },
    },
    creativeFormats: CREATIVE_PLATFORM_FORMATS,
  };
}

function detectExtendedModality(fileName: string, mimeType: string): InputModalityType {
  const name = fileName.toLowerCase();
  const mime = mimeType.toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(name)) return 'image';
  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|webm|aac|flac)$/.test(name)) return 'audio';
  if (mime.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi)$/.test(name)) return 'video';
  if (mime === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (mime.includes('wordprocessingml') || name.endsWith('.docx')) return 'docx';
  if (mime.includes('spreadsheetml') || name.endsWith('.xlsx')) return 'xlsx';
  if (mime.includes('presentationml') || name.endsWith('.pptx')) return 'pptx';
  if (mime.includes('csv') || name.endsWith('.csv')) return 'csv';
  return 'text';
}

export async function analyzeMultimodalBundle(params: {
  prompt: string;
  files: IncomingMultimodalFile[];
  language?: 'ar' | 'en';
  signal?: AbortSignal;
}): Promise<{
  analysisMarkdown: string;
  processedFiles: Array<{
    fileName: string;
    modality: InputModalityType;
    sizeBytes: number;
    extractedPreview: string;
  }>;
  engineUsed: string;
  modelUsed: string;
  durationMs: number;
}> {
  const started = Date.now();
  const hasGeminiKey = isGeminiConfigured();
  const discovery = await discoverAllVerifiedFreeCandidates();
  const hasTextEngine = discovery.candidates.length > 0;

  if (!params.files || params.files.length === 0) {
    const err = new Error('يرجى إرفاق ملف واحد على الأقل للتحليل متعدد الوسائط.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const filesSlice = params.files.slice(0, 5);
  const processedFiles: Array<{
    fileName: string;
    modality: InputModalityType;
    sizeBytes: number;
    extractedPreview: string;
  }> = [];
  const docTextSections: string[] = [];
  const inlineMediaParts: Array<{ data: string; mimeType: string; fileName: string; modality: InputModalityType }> = [];

  for (const file of filesSlice) {
    const modality = detectExtendedModality(file.fileName, file.mimeType);
    const support = checkModalitySupport({ modality, hasGeminiKey, hasTextEngine });
    if (!support.supported) {
      const err = new Error(
        `الملف "${file.fileName}" (${modality.toUpperCase()}) غير مدعوم حالياً: ${support.engineNoteAr}`
      ) as Error & { statusCode?: number };
      err.statusCode = 422;
      throw err;
    }

    const cleanBase64 = file.base64Data.includes(',')
      ? file.base64Data.slice(file.base64Data.indexOf(',') + 1)
      : file.base64Data;
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0) {
      const err = new Error(`الملف "${file.fileName}" فارغ أو غير صالح.`) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }

    if (modality === 'audio' || modality === 'video') {
      const maxBytes = modality === 'video' ? 12 * 1024 * 1024 : 10 * 1024 * 1024;
      if (buffer.length > maxBytes) {
        const err = new Error(
          `حجم الملف "${file.fileName}" يتجاوز الحد المسموح (${Math.round(maxBytes / (1024 * 1024))}MB).`
        ) as Error & { statusCode?: number };
        err.statusCode = 413;
        throw err;
      }
      const fallbackMime = modality === 'audio' ? 'audio/mpeg' : 'video/mp4';
      inlineMediaParts.push({
        data: cleanBase64,
        mimeType: file.mimeType || fallbackMime,
        fileName: file.fileName,
        modality,
      });
      processedFiles.push({
        fileName: file.fileName,
        modality,
        sizeBytes: buffer.length,
        extractedPreview: `[وسائط ${modality.toUpperCase()} مرفقة للتحليل المباشر]`,
      });
      continue;
    }

    // Use existing real server parser for PDF, DOCX, XLSX, PPTX, CSV, TXT, and Image
    const parsed = await parseIntelFile(file);
    processedFiles.push({
      fileName: parsed.fileName,
      modality,
      sizeBytes: parsed.sizeBytes,
      extractedPreview: parsed.extractedText.slice(0, 260),
    });

    if (parsed.inlineImage) {
      inlineMediaParts.push({
        data: parsed.inlineImage.data,
        mimeType: parsed.inlineImage.mimeType,
        fileName: parsed.fileName,
        modality: 'image',
      });
    } else {
      docTextSections.push(
        `=== ملف: ${parsed.fileName} (${parsed.fileType.toUpperCase()}) ===\n${parsed.extractedText.slice(0, 14_000)}`
      );
    }
  }

  const langRule =
    params.language === 'en'
      ? 'Write the multimodal analysis in clear structured English.'
      : 'اكتب التحليل الشامل باللغة العربية الاحترافية والمنظمة مع جداول أو نقاط واضحة.';

  const userTask = params.prompt.trim() || 'حلّل جميع الملفات المرفقة واستخرج المعلومات الأساسية والمقارنات والنتائج العملية.';

  // If binary media (images, audio, video) are present, send directly to Gemini multimodal model
  if (inlineMediaParts.length > 0) {
    const ai = getGeminiClient();
    const modelId = 'gemini-4-hydrogen';
    const parts: Array<Record<string, unknown>> = [];
    for (const m of inlineMediaParts) {
      parts.push({ inlineData: { data: m.data, mimeType: m.mimeType } });
    }
    const textPayload = [
      `طلب المستخدم:\n${userTask}`,
      docTextSections.length > 0 ? `محتوى المستندات المستخرج:\n${docTextSections.join('\n\n')}` : '',
      `قائمة الملفات المرفقة (${processedFiles.length}): ${processedFiles.map((f) => `${f.fileName} (${f.modality})`).join('، ')}`,
    ]
      .filter(Boolean)
      .join('\n\n');
    parts.push({ text: textPayload });

    const response = await ai.models.generateContent({
      model: modelId,
      contents: { parts },
      config: {
        systemInstruction: `أنت محرك الذكاء متعدد الوسائط (Multimodal Intelligence) في DABERHA AI.
حلّل الصور (مع استخراج النصوص OCR بدقة)، والملفات الصوتية، ومقاطع الفيديو، والمستندات معاً في سياق واحد موحد.
لا تختلق أي معلومة غير موجودة في الملفات المرفقة. ${langRule}`,
        abortSignal: params.signal,
      },
    });

    const text = (response.text ?? '').trim();
    if (!text) {
      throw new Error('لم يُرجع محرك الوسائط المتعددة نتيجة لهذه الملفات. جرّب صياغة سؤال أوضح.');
    }

    return {
      analysisMarkdown: text,
      processedFiles,
      engineUsed: 'gemini',
      modelUsed: modelId,
      durationMs: Date.now() - started,
    };
  }

  // Document-only bundle: run through full multi-engine hub with failover
  const textResult = await executeFreeMultiEngineText({
    prompt: `طلب المستخدم:\n${userTask}\n\nالمحتوى المستخرج من ${processedFiles.length} ملفات:\n${docTextSections.join('\n\n')}`,
    systemInstruction: `أنت محرك تحليل الملفات متعدد الوسائط (File Intelligence) في DABERHA AI.
اربط بين جميع المستندات المرفقة، استخرج الحقائق والأرقام والجداول، ولا تختلق أي بيانات خارج الملفات. ${langRule}`,
    mode: 'pro',
    toolSlug: 'super-multimodal-docs',
    timeoutMs: 32_000,
    signal: params.signal,
  });

  return {
    analysisMarkdown: textResult.text,
    processedFiles,
    engineUsed: textResult.engineUsed,
    modelUsed: textResult.actualModelId,
    durationMs: Date.now() - started,
  };
}

export async function runVoiceAiTurn(params: {
  transcript: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  dialect?: 'ar-SA' | 'ar-IQ' | 'en-US';
  userId?: number;
  signal?: AbortSignal;
}): Promise<{
  replyText: string;
  spokenText: string;
  engineUsed: string;
  modelUsed: string;
  durationMs: number;
}> {
  const started = Date.now();
  let memorySnippet = '';
  if (params.userId) {
    try {
      const mems = await db
        .select()
        .from(userMemories)
        .where(eq(userMemories.userId, params.userId))
        .orderBy(desc(userMemories.updatedAt))
        .limit(20);
      const top = rankRelevantMemories(params.transcript, mems, 3);
      if (top.length > 0) {
        memorySnippet = top.map((m) => `- ${m.title}: ${m.content.slice(0, 180)}`).join('\n');
      }
    } catch {
      // non-fatal
    }
  }

  const dialectGuide =
    params.dialect === 'en-US'
      ? 'Respond naturally in concise, clear spoken English.'
      : params.dialect === 'ar-IQ'
        ? 'أجب بلغة عربية طبيعية قريبة وواضحة مع لمسة عراقية لطيفة ومهذبة، مختصرة ومناسبة للنطق الصوتي.'
        : 'أجب بلغة عربية فصحى سلسة وطبيعية ومختصرة، مناسبة جداً للقراءة الصوتية المباشرة.';

  const historyLines = (params.history || [])
    .slice(-6)
    .map((h) => `${h.role === 'user' ? 'المستخدم' : 'DABERHA AI'}: ${h.text}`)
    .join('\n');

  const res = await executeFreeMultiEngineText({
    prompt: `${memorySnippet ? `معلومات معروفة عن المستخدم:\n${memorySnippet}\n\n` : ''}${
      historyLines ? `المحادثة السابقة:\n${historyLines}\n\n` : ''
    }المستخدم (صوتياً): ${params.transcript}`,
    systemInstruction: `أنت المساعد الصوتي الذكي في منصة DABERHA AI.
${dialectGuide}
أجب بإيجاز ذكي (2 إلى 5 جمل غالباً ما لم يطلب المستخدم تفصيلاً طويلاً) وتجنب الرموز البرمجية أو علامات الماركداون المعقدة لتكون الإجابة سلسة عند النطق.`,
    mode: 'flash',
    toolSlug: 'super-voice-ai',
    timeoutMs: 18_000,
    signal: params.signal,
  });

  const spokenText = res.text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*#_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    replyText: res.text,
    spokenText,
    engineUsed: res.engineUsed,
    modelUsed: res.actualModelId,
    durationMs: Date.now() - started,
  };
}

export async function transcribeAudioFile(params: {
  base64Data: string;
  mimeType: string;
  language?: 'ar' | 'en';
  signal?: AbortSignal;
}): Promise<{ transcript: string; modelUsed: string; durationMs: number }> {
  const started = Date.now();
  if (!isGeminiConfigured()) {
    const err = new Error(
      'تفريغ التسجيلات الصوتية على الخادم يتطلب تفعيل GEMINI_API_KE. يمكنك استخدام الميكروفون المباشر في المتصفح (Web Speech API) مجاناً.'
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }

  const cleanBase64 = params.base64Data.includes(',')
    ? params.base64Data.slice(params.base64Data.indexOf(',') + 1)
    : params.base64Data;
  const buf = Buffer.from(cleanBase64, 'base64');
  if (buf.length === 0 || buf.length > 10 * 1024 * 1024) {
    const err = new Error('ملف الصوت فارغ أو يتجاوز الحد الأقصى (10MB).') as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const ai = getGeminiClient();
  const modelId = 'gemini-4-hydrogen';
  const response = await ai.models.generateContent({
    model: modelId,
    contents: {
      parts: [
        { inlineData: { data: cleanBase64, mimeType: params.mimeType || 'audio/webm' } },
        {
          text:
            params.language === 'en'
              ? 'Transcribe the spoken audio accurately verbatim. Output only the clean transcript text.'
              : 'فرّغ الكلام المسموع في هذا التسجيل الصوتي بدقة عالية وبنفس لغته الأصلية (عربي أو إنجليزي). أخرج النص المفرّغ فقط بدون مقدمات.',
        },
      ],
    },
    config: { abortSignal: params.signal },
  });

  const transcript = (response.text ?? '').trim();
  if (!transcript) {
    throw new Error('لم يتم رصد كلام واضح داخل التسجيل الصوتي.');
  }

  return { transcript, modelUsed: modelId, durationMs: Date.now() - started };
}

export type CreativeStudioTaskType =
  | 'script'
  | 'ad'
  | 'social'
  | 'reels_ideas'
  | 'storyboard'
  | 'marketing'
  | 'video_seo'
  | 'subtitles';

export async function runCreativeStudioTask(params: {
  taskType: CreativeStudioTaskType;
  topic: string;
  platform?: string;
  tone?: string;
  language?: 'ar' | 'en';
  generateVisual?: boolean;
  signal?: AbortSignal;
}): Promise<{
  taskType: CreativeStudioTaskType;
  platformFormat: (typeof CREATIVE_PLATFORM_FORMATS)[number];
  contentMarkdown: string;
  srtContent: string | null;
  imageResult: {
    imageDataUrl: string;
    model: string;
    provider: string;
  } | null;
  imageError?: string | null;
  engineUsed: string;
  modelUsed: string;
  durationMs: number;
}> {
  const started = Date.now();
  const format =
    CREATIVE_PLATFORM_FORMATS.find((f) => f.id === params.platform) ||
    CREATIVE_PLATFORM_FORMATS[0];

  const langRule =
    params.language === 'en'
      ? 'Write the creative deliverable in natural, persuasive English.'
      : 'اكتب المحتوى الإبداعي بلغة عربية جذابة وعصرية ومناسبة للجمهور العربي.';

  const taskPrompts: Record<CreativeStudioTaskType, string> = {
    script:
      'اكتب سيناريو فيديو احترافي متكامل (Hook أول 3 ثوانٍ، المشاهد، الحوار، الإرشادات البصرية، وCTA قوي).',
    ad: 'اكتب 3 نسخ إعلانية عالية التحويل (AIDA / PAS) مع العنوان، النص الأساسي، وزر الدعوة للإجراء CTA.',
    social:
      'اكتب حزمة منشورات سوشال ميديا جاهزة للنشر مع خطاف افتتاحي وهاشتاغات مدروسة وأفكار تفاعل.',
    reels_ideas:
      'ابتكر 7 أفكار قوية لـ Reels / Shorts / TikTok مع الخطاف الافتتاحي وزاوية التصوير ومدة كل فكرة.',
    storyboard:
      'صمّم لوحة قصصية (Storyboard) مفصّلة في جدول (رقم المشهد | المدة | اللقطة البصرية | النص الصوتي | النص على الشاشة | المؤثر الصوتي).',
    marketing:
      'ابنِ خطة فكرة تسويقية متكاملة (الجمهور المستهدف، الرسالة الجوهرية، زوايا الإبداع، القنوات، ومؤشرات القياس).',
    video_seo:
      'اقترح 8 عناوين فيديو عالية النقر (CTR)، وصف SEO متكامل، وفصول زمنية (Timestamps) وكلمات مفتاحية.',
    subtitles:
      'اكتب حواراً مقسّماً بدقة إلى 6 إلى 10 جمل قصيرة للترجمة/السبتايتل، كل جملة في سطر مستقل تبدأ بالصيغة: [0-4] النص هنا (ثوانٍ واضحة ومرتبة) ثم قدّم ملخصاً قصيراً.',
  };

  const textRes = await executeFreeMultiEngineText({
    prompt: `الموضوع / المنتج: ${params.topic}
المنصة والمقاس: ${format.labelAr} (${format.ratio} — ${format.dimensions})
النبرة المطلوبة: ${params.tone || 'احترافية وجذابة'}`,
    systemInstruction: `أنت الاستوديو الإبداعي (Creative Studio) في DABERHA AI.
${taskPrompts[params.taskType]}
${langRule}`,
    mode: 'pro',
    toolSlug: `super-creative-${params.taskType}`,
    timeoutMs: 28_000,
    signal: params.signal,
  });

  // Build real valid .srt subtitles when subtitles task or script is generated
  let srtContent: string | null = null;
  if (params.taskType === 'subtitles' || params.taskType === 'script') {
    const cues: SrtCueInput[] = [];
    const lines = textRes.text.split('\n').map((l) => l.trim()).filter(Boolean);
    let cursor = 0;
    for (const line of lines) {
      const m = /^\[(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\]\s*(.+)$/.exec(line);
      if (m) {
        cues.push({
          startSeconds: Number(m[1]),
          endSeconds: Number(m[2]),
          text: m[3].trim(),
        });
      }
    }
    if (cues.length === 0 && params.taskType === 'subtitles') {
      const cleanLines = lines
        .filter((l) => !l.startsWith('#') && l.length > 4)
        .slice(0, 10);
      for (const l of cleanLines) {
        const clean = l.replace(/^[-*•\d.)]+\s*/, '').trim();
        if (!clean) continue;
        cues.push({ startSeconds: cursor, endSeconds: cursor + 3.5, text: clean });
        cursor += 3.5;
      }
    }
    if (cues.length > 0) {
      srtContent = generateSrtSubtitles(cues);
    }
  }

  let imageResult: { imageDataUrl: string; model: string; provider: string } | null = null;
  let imageError: string | null = null;
  if (params.generateVisual) {
    try {
      const img = await generateImageWithGemini({
        prompt: `${params.topic} — professional visual concept for ${format.labelAr}, high-impact studio art direction, clean composition`,
        aspectRatio: format.ratio === '4:5' ? '3:4' : format.ratio,
        preferredModel: FREE_IMAGE_MODEL_ID,
        signal: params.signal,
      });
      imageResult = {
        imageDataUrl: img.imageDataUrl,
        model: img.model,
        provider: img.provider,
      };
    } catch (err) {
      imageError =
        err instanceof Error ? err.message : 'تعذّر توليد الصورة المرجعية حالياً.';
    }
  }

  return {
    taskType: params.taskType,
    platformFormat: format,
    contentMarkdown: textRes.text,
    srtContent,
    imageResult,
    imageError,
    engineUsed: textRes.engineUsed,
    modelUsed: textRes.actualModelId,
    durationMs: Date.now() - started,
  };
}
