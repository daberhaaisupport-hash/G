import {
  detectImageMimeFromBytes,
  mapAspectRatioToDimensions,
  sanitizeFreeImagePrompt,
} from '../utils/geminiHelpers.ts';
import { parseJsonResponse } from '../utils/safeJson.ts';

export interface FreeImageResult {
  imageDataUrl: string;
  mimeType: string;
  model: string;
  provider: 'pollinations' | 'ai-horde';
}

let pollinationsCooldownUntil = 0;

function parseRetryAfterSeconds(rawText: string): number {
  const match = rawText.match(/retry after\s+(\d+)\s*s/i);
  if (match) {
    const secs = Number(match[1]);
    if (Number.isFinite(secs) && secs > 0 && secs <= 120) return secs;
  }
  return 45;
}

async function fetchWithDeadline(
  url: string,
  init: RequestInit,
  maxMs: number,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const onExternal = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternal, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), Math.max(1_000, maxMs));
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternal);
  }
}

async function generateViaPollinations(
  englishPrompt: string,
  aspectRatio: string | undefined,
  deadlineAt: number,
  signal?: AbortSignal
): Promise<FreeImageResult> {
  const now = Date.now();
  if (now < pollinationsCooldownUntil) {
    const waitSec = Math.ceil((pollinationsCooldownUntil - now) / 1000);
    throw new Error(`POLLINATIONS_COOLDOWN:${waitSec}`);
  }

  const remainingMs = Math.min(24_000, deadlineAt - Date.now());
  if (remainingMs < 3_000) throw new Error('POLLINATIONS_BUDGET_EXCEEDED');

  const { width, height } = mapAspectRatioToDimensions(aspectRatio, 'standard');
  const promptText = sanitizeFreeImagePrompt(englishPrompt, 360);
  const seed = Math.floor(Math.random() * 900_000) + 100_000;
  const encodedPrompt = encodeURIComponent(promptText);
  const url = `https://image.pollinations.ai/prompt/${encodedPrompt}?width=${width}&height=${height}&nologo=true&seed=${seed}`;

  const res = await fetchWithDeadline(
    url,
    {
      method: 'GET',
      headers: {
        Accept: 'image/*',
        'User-Agent': 'DabberhaAI/3.0',
      },
    },
    remainingMs,
    signal
  );

  if (res.status === 402 || res.status === 429) {
    const bodyText = await res.text().catch(() => '');
    const retrySec = parseRetryAfterSeconds(bodyText);
    pollinationsCooldownUntil = Date.now() + retrySec * 1000;
    throw new Error(`POLLINATIONS_RATE_LIMIT:${retrySec}`);
  }

  if (!res.ok) {
    throw new Error(`POLLINATIONS_HTTP_${res.status}`);
  }

  const arrayBuf = await res.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);
  const detectedMime = detectImageMimeFromBytes(bytes);
  if (!detectedMime) {
    throw new Error('POLLINATIONS_INVALID_IMAGE_BYTES');
  }

  const base64 = Buffer.from(bytes).toString('base64');
  return {
    imageDataUrl: `data:${detectedMime};base64,${base64}`,
    mimeType: detectedMime,
    model: 'free-ai-image (Pollinations)',
    provider: 'pollinations',
  };
}

async function generateViaAiHorde(
  englishPrompt: string,
  aspectRatio: string | undefined,
  deadlineAt: number,
  signal?: AbortSignal
): Promise<FreeImageResult> {
  if (deadlineAt - Date.now() < 6_000) throw new Error('HORDE_BUDGET_EXCEEDED');

  const { width, height } = mapAspectRatioToDimensions(aspectRatio, 'horde');
  const promptText = sanitizeFreeImagePrompt(englishPrompt, 420);

  const submitRes = await fetchWithDeadline(
    'https://stablehorde.net/api/v2/generate/async',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: process.env.AI_HORDE_API_KEY?.trim() || '0000000000',
        'Client-Agent': 'DabberhaAI:3.0:web',
      },
      body: JSON.stringify({
        prompt: `${promptText}, high quality, detailed ### blurry, distorted, low quality, watermark, text artifacts`,
        params: {
          width,
          height,
          steps: 18,
          cfg_scale: 7,
          n: 1,
        },
        nsfw: false,
        censor_nsfw: true,
        r2: true,
        shared: true,
      }),
    },
    Math.min(10_000, deadlineAt - Date.now()),
    signal
  );

  if (!submitRes.ok) {
    throw new Error(`HORDE_SUBMIT_HTTP_${submitRes.status}`);
  }

  const submitParsed = await parseJsonResponse<{ id?: string }>(submitRes);
  if (!submitParsed.ok || !submitParsed.data?.id) {
    throw new Error('HORDE_NO_JOB_ID');
  }

  const jobId = submitParsed.data.id;
  let isDone = false;

  while (Date.now() < deadlineAt - 5_000) {
    if (signal?.aborted) throw new Error('HORDE_ABORTED');
    await new Promise((r) => setTimeout(r, 2000));
    if (signal?.aborted) throw new Error('HORDE_ABORTED');

    const checkRes = await fetchWithDeadline(
      `https://stablehorde.net/api/v2/generate/check/${jobId}`,
      { headers: { 'Client-Agent': 'DabberhaAI:3.0:web' } },
      Math.min(6_000, Math.max(1_500, deadlineAt - Date.now())),
      signal
    ).catch(() => null);

    if (!checkRes || !checkRes.ok) continue;
    const checkParsed = await parseJsonResponse<{
      done?: boolean;
      faulted?: boolean;
      is_possible?: boolean;
    }>(checkRes);
    if (!checkParsed.ok || !checkParsed.data) continue;
    if (checkParsed.data.faulted || checkParsed.data.is_possible === false) {
      throw new Error('HORDE_JOB_FAULTED');
    }
    if (checkParsed.data.done) {
      isDone = true;
      break;
    }
  }

  if (!isDone) {
    throw new Error('HORDE_TIMEOUT');
  }

  const statusRes = await fetchWithDeadline(
    `https://stablehorde.net/api/v2/generate/status/${jobId}`,
    { headers: { 'Client-Agent': 'DabberhaAI:3.0:web' } },
    Math.min(8_000, Math.max(2_000, deadlineAt - Date.now())),
    signal
  );
  if (!statusRes.ok) {
    throw new Error(`HORDE_STATUS_HTTP_${statusRes.status}`);
  }

  const statusParsed = await parseJsonResponse<{
    generations?: Array<{ img?: string; model?: string; censored?: boolean }>;
  }>(statusRes);
  const firstGen = statusParsed.ok ? statusParsed.data?.generations?.[0] : undefined;
  if (!firstGen?.img || firstGen.censored) {
    throw new Error('HORDE_EMPTY_OR_CENSORED');
  }

  let bytes: Uint8Array;
  if (firstGen.img.startsWith('http://') || firstGen.img.startsWith('https://')) {
    const imgRes = await fetchWithDeadline(
      firstGen.img,
      {},
      Math.min(10_000, Math.max(2_000, deadlineAt - Date.now())),
      signal
    );
    if (!imgRes.ok) throw new Error(`HORDE_DOWNLOAD_HTTP_${imgRes.status}`);
    bytes = new Uint8Array(await imgRes.arrayBuffer());
  } else {
    bytes = new Uint8Array(Buffer.from(firstGen.img, 'base64'));
  }

  const detectedMime = detectImageMimeFromBytes(bytes);
  if (!detectedMime) {
    throw new Error('HORDE_INVALID_IMAGE_BYTES');
  }

  const base64 = Buffer.from(bytes).toString('base64');
  const modelLabel = firstGen.model ? `free-ai-image (${firstGen.model})` : 'free-ai-image (AI Horde)';
  return {
    imageDataUrl: `data:${detectedMime};base64,${base64}`,
    mimeType: detectedMime,
    model: modelLabel,
    provider: 'ai-horde',
  };
}

/**
 * Real free AI image generation pipeline (no API key or paid billing required):
 * 1) Pollinations AI (~4s crisp high-res generation)
 * 2) AI Horde decentralized GPU network (automatic fallback when Pollinations is on cooldown)
 * Strictly bounded by totalTimeoutMs (default 52s) and validates real binary image headers.
 */
export async function generateFreeImage(params: {
  englishPrompt: string;
  aspectRatio?: string;
  totalTimeoutMs?: number;
  signal?: AbortSignal;
}): Promise<FreeImageResult> {
  const deadlineAt = Date.now() + (params.totalTimeoutMs ?? 52_000);
  const errors: string[] = [];

  try {
    return await generateViaPollinations(params.englishPrompt, params.aspectRatio, deadlineAt, params.signal);
  } catch (err) {
    if (params.signal?.aborted) throw err;
    errors.push(err instanceof Error ? err.message : String(err));
  }

  try {
    return await generateViaAiHorde(params.englishPrompt, params.aspectRatio, deadlineAt, params.signal);
  } catch (err) {
    if (params.signal?.aborted) throw err;
    errors.push(err instanceof Error ? err.message : String(err));
  }

  throw new Error(`ALL_FREE_IMAGE_PROVIDERS_FAILED: ${errors.join(' | ')}`);
}
