import { getBrandedModeLabel } from './brandIdentity.ts';

export type ImageStudioMode = 'generate' | 'edit' | 'change-bg' | 'remove-bg' | 'upscale';

export interface GeminiPartLike {
  text?: string;
  inlineData?: {
    data?: string;
    mimeType?: string;
  };
}

export interface GeminiCandidateLike {
  content?: {
    parts?: GeminiPartLike[];
  };
}

export interface ExtractedGeminiImage {
  base64: string;
  mimeType: string;
  imageDataUrl: string;
  captionText: string;
}

export const SUPPORTED_IMAGE_ASPECT_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4'] as const;
export type SupportedImageAspectRatio = (typeof SUPPORTED_IMAGE_ASPECT_RATIOS)[number];

export const SUPPORTED_IMAGE_SIZES = ['1K', '2K', '4K'] as const;
export type SupportedImageSize = (typeof SUPPORTED_IMAGE_SIZES)[number];

/**
 * Extracts actual binary/base64 image data from Gemini candidates by iterating ALL parts.
 * Returns null if the model only returned text (strict anti-fake guarantee).
 */
export function extractImageFromGeminiResponse(
  candidates?: GeminiCandidateLike[]
): ExtractedGeminiImage | null {
  const parts = candidates?.[0]?.content?.parts ?? [];
  let imageBase64 = '';
  let imageMime = '';
  const textPieces: string[] = [];

  for (const part of parts) {
    if (part.text && part.text.trim()) {
      textPieces.push(part.text.trim());
    }
    if (!imageBase64 && part.inlineData?.data && part.inlineData.data.trim().length > 64) {
      const mime = (part.inlineData.mimeType || 'image/png').trim().toLowerCase();
      if (mime.startsWith('image/')) {
        imageBase64 = part.inlineData.data.trim();
        imageMime = mime;
      }
    }
  }

  if (!imageBase64 || !imageMime) {
    return null;
  }

  return {
    base64: imageBase64,
    mimeType: imageMime,
    imageDataUrl: `data:${imageMime};base64,${imageBase64}`,
    captionText: textPieces.join('\n').trim(),
  };
}

/**
 * Normalizes any aspect ratio string into one of Gemini Image's supported ratios.
 */
export function normalizeAspectRatio(ratio?: string): SupportedImageAspectRatio {
  const cleaned = (ratio || '').trim();
  if ((SUPPORTED_IMAGE_ASPECT_RATIOS as readonly string[]).includes(cleaned)) {
    return cleaned as SupportedImageAspectRatio;
  }
  return '1:1';
}

/**
 * Maps UI quality labels (e.g. 'قياسية (1K)', '2K', 'فائقة (4K)') into valid Gemini imageSize values.
 */
export function normalizeImageSize(quality?: string): SupportedImageSize {
  const upper = (quality || '').toUpperCase();
  if (upper.includes('4K')) return '4K';
  if (upper.includes('2K') || upper.includes('عالية')) return '2K';
  return '1K';
}

const STYLE_PROMPT_GUIDANCE: Record<string, string> = {
  'صور واقعية فوتوغرافية':
    'ultra-realistic photography, DSLR 85mm lens, natural cinematic lighting, razor sharp focus, high dynamic range, rich realistic textures',
  'صور كرتونية / رسوم متحركة':
    'vibrant polished cartoon illustration, expressive character design, clean crisp linework, studio animation shading and lighting',
  'تصميم ثلاثي الأبعاد 3D':
    'high-end 3D Octane render, volumetric studio lighting, physically based materials, smooth subsurface scattering, cinema 4D quality',
  'تصميم شعارات (Logo)':
    'clean modern minimalist vector brand logo design, centered symmetrical mark, balanced geometry, sharp edges, presentation on dark premium background',
  'تصميم إعلاني ومنتجات':
    'luxury commercial product photography, dramatic studio rim lighting, crisp reflections, clean advertising composition, editorial magazine finish',
  'صورة مصغّرة لليوتيوب (Thumbnail)':
    'high-impact YouTube thumbnail visual composition, bold focal subject, dramatic rim lighting, vivid high-contrast depth of field, eye-catching framing',
  'أنمي ياباني سينمائي':
    'cinematic high-budget Japanese anime illustration, luminous atmospheric lighting, intricate background detail, Makoto Shinkai inspired color grading',
};

/**
 * Builds a clean, production-grade image prompt tailored to the requested Image Studio mode and style.
 */
export function buildStudioImagePrompt(params: {
  prompt: string;
  mode: ImageStudioMode;
  style?: string;
  hasReferenceImage?: boolean;
}): string {
  const userPrompt = params.prompt.trim();
  const styleHint = params.style ? STYLE_PROMPT_GUIDANCE[params.style] || params.style : '';

  switch (params.mode) {
    case 'remove-bg':
      return [
        'Remove the entire background from the provided image cleanly and accurately.',
        'Keep the main subject intact with crisp, natural edges, preserving every fine detail of hair, textures, lighting, and proportions.',
        'Place the isolated subject cleanly centered on a pure solid studio neutral white (#FFFFFF) background with no extra objects or artifacts.',
        userPrompt ? `Additional user instructions: ${userPrompt}` : '',
      ]
        .filter(Boolean)
        .join(' ');

    case 'change-bg':
      return [
        'Keep the main foreground subject from the provided image completely consistent in identity, pose, clothing, and proportions.',
        `Replace the background completely with: ${userPrompt || 'a sleek futuristic dark studio environment with subtle cyan and violet rim lighting'}.`,
        'Match lighting direction, color temperature, reflections, and ground shadows realistically so the subject blends seamlessly into the new background.',
        styleHint ? `Visual aesthetic: ${styleHint}.` : '',
      ]
        .filter(Boolean)
        .join(' ');

    case 'upscale':
      return [
        'Enhance and upscale the provided image to ultra-high crisp resolution.',
        'Sharpen fine textures, improve lighting clarity, remove compression noise and blur, and enrich natural color fidelity while faithfully preserving the original composition and subject identity.',
        userPrompt ? `Specific enhancement focus: ${userPrompt}.` : '',
      ]
        .filter(Boolean)
        .join(' ');

    case 'edit':
      return [
        'Edit the provided image according to these exact instructions while keeping all unmentioned elements naturally consistent:',
        userPrompt,
        styleHint ? `Target visual style: ${styleHint}.` : '',
      ]
        .filter(Boolean)
        .join(' ');

    case 'generate':
    default:
      return [
        params.hasReferenceImage
          ? 'Using the attached image as a visual reference, generate a high-quality finished image:'
          : 'Generate a high-quality finished image directly based on this description:',
        userPrompt,
        styleHint ? `Art direction & style: ${styleHint}.` : '',
        'Ensure clean composition, coherent anatomy and details, and visually stunning professional quality.',
      ]
        .filter(Boolean)
        .join(' ');
  }
}

export interface SearchableConversation {
  id: number | string;
  title: string;
  isPinned?: boolean;
  updatedAt: string;
}

/**
 * Filters conversations by tab ('all' | 'pinned') and Arabic/English search query,
 * then sorts pinned items first followed by newest updatedAt.
 */
export function filterAndSearchConversations<T extends SearchableConversation>(
  list: T[],
  filter: 'all' | 'pinned' = 'all',
  searchQuery: string = ''
): T[] {
  const q = searchQuery.trim().toLowerCase();
  return list
    .filter((item) => {
      if (filter === 'pinned' && !item.isPinned) return false;
      if (!q) return true;
      return item.title.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      const pinDiff = Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned));
      if (pinDiff !== 0) return pinDiff;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
}

/**
 * Formats an assistant answer or conversation snippet into clean Arabic Markdown for sharing.
 */
export function formatShareMessageText(content: string, modelUsed?: string | null): string {
  const brandedMode = modelUsed ? getBrandedModeLabel(modelUsed) : null;
  const footer = brandedMode
    ? `\n\n— تم التوليد عبر DABERHA AI · دبّرها (${brandedMode})`
    : '\n\n— تم التوليد عبر DABERHA AI · دبّرها';
  return `${content.trim()}${footer}`;
}

/**
 * Returns a clean file extension for an image MIME type.
 */
export function getImageFileExtension(mimeType?: string): string {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  if (lower.includes('webp')) return 'webp';
  return 'png';
}

/**
 * Maps supported aspect ratios to pixel dimensions for free image engines.
 * - 'standard': up to 1024px (Pollinations)
 * - 'horde': multiples of 64 capped within AI Horde anonymous free-kudos limits (<= 512px)
 */
export function mapAspectRatioToDimensions(
  ratio?: string,
  profile: 'standard' | 'horde' = 'standard'
): { width: number; height: number } {
  const normalized = normalizeAspectRatio(ratio);
  if (profile === 'horde') {
    switch (normalized) {
      case '16:9':
        return { width: 512, height: 320 };
      case '9:16':
        return { width: 320, height: 512 };
      case '4:3':
        return { width: 512, height: 384 };
      case '3:4':
        return { width: 384, height: 512 };
      case '1:1':
      default:
        return { width: 512, height: 512 };
    }
  }

  switch (normalized) {
    case '16:9':
      return { width: 1024, height: 576 };
    case '9:16':
      return { width: 576, height: 1024 };
    case '4:3':
      return { width: 896, height: 672 };
    case '3:4':
      return { width: 672, height: 896 };
    case '1:1':
    default:
      return { width: 768, height: 768 };
  }
}

/**
 * Verifies actual binary image file headers (JPEG, PNG, WEBP) so JSON/HTML errors
 * are never mistaken for real generated images.
 */
export function detectImageMimeFromBytes(bytes: Uint8Array): string | null {
  if (!bytes || bytes.length < 1024) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WEBP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

/**
 * Cleans and caps an English visual prompt for URL-based image engines.
 */
export function sanitizeFreeImagePrompt(rawPrompt: string, maxLength = 360): string {
  const cleaned = rawPrompt
    .replace(/[`"'\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLength) return cleaned;
  return cleaned.slice(0, maxLength).replace(/\s+\S*$/, '').trim();
}

