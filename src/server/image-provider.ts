import crypto from 'node:crypto';
import { ai } from './ai-client.ts';
import {
  getValidCloudflareImageCreds,
  getValidHfImageToken,
  getValidTogetherApiKey,
} from './credential-check.ts';
import {
  type ImageInspectionResult,
  type ProviderHealthEntry,
  getProviderCooldownExpiry,
  getProviderHealthSnapshot,
  inspectImageBuffer,
  isProviderCoolingDown,
  recordProviderOutcome,
} from './image-quality.ts';
import {
  type ImageProviderCandidate,
  getDiscoveredGeminiImageModels,
  getImageProviderCandidates,
  getImageProviderStatus,
  getMissingImageConfiguration,
  setDiscoveredGeminiImageModels,
} from './model-registry.ts';
import { validatePublicUrl } from './security.ts';

export { getProviderHealthSnapshot, inspectImageBuffer };
export type { ImageInspectionResult, ProviderHealthEntry };

export interface ImageGenerationResult {
  ok: boolean;
  dataBase64?: string;
  mimeType?: string;
  width?: number | null;
  height?: number | null;
  byteLength?: number;
  qualityScore?: number;
  qualityIssues?: string[];
  provider: string;
  model: string;
  httpCode?: number | null;
  cached?: boolean;
  attempts?: number;
  error?: string;
  userMessage?: string;
  retryAfterSec?: number | null;
  debugError?: string;
  reason?: 'not_configured' | 'requires_paid_key' | 'quota_exhausted' | 'provider_error';
}

export const USER_SAFE_IMAGE_UNAVAILABLE = 'Image generation is currently unavailable.';

export interface ImageAttemptLogEntry {
  timestamp: string;
  operation: 'generate' | 'edit' | 'probe';
  provider: string;
  model: string;
  ok: boolean;
  httpCode: number | null;
  reason: string;
  errorMessage: string | null;
  durationMs: number;
  width?: number | null;
  height?: number | null;
  byteLength?: number;
  qualityScore?: number;
}

const recentImageAttempts: ImageAttemptLogEntry[] = [];
const MAX_IMAGE_ATTEMPTS = 40;

// Bounded LRU-like result cache for identical text-to-image prompts (bypassed when skipCache=true)
interface CachedImageEntry {
  result: ImageGenerationResult;
  expiresAt: number;
}
const resultCache = new Map<string, CachedImageEntry>();
const MAX_CACHE_ENTRIES = 24;
const CACHE_TTL_MS = 10 * 60_000;

function makeCacheKey(prompt: string, aspectRatio?: string, transparent?: boolean): string {
  return crypto
    .createHash('sha256')
    .update(`${aspectRatio || '1:1'}|${Boolean(transparent)}|${prompt.trim()}`)
    .digest('hex');
}

function getCachedImage(key: string): ImageGenerationResult | null {
  const entry = resultCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    resultCache.delete(key);
    return null;
  }
  return { ...entry.result, cached: true };
}

function setCachedImage(key: string, result: ImageGenerationResult): void {
  if (!result.ok || !result.dataBase64) return;
  if (resultCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = resultCache.keys().next().value;
    if (oldest) resultCache.delete(oldest);
  }
  resultCache.set(key, { result, expiresAt: Date.now() + CACHE_TTL_MS });
}

function extractHttpCodeFromMessage(text: string): number | null {
  const m = text.match(/\b(400|401|402|403|404|408|422|429|500|502|503|504)\b/);
  return m ? Number(m[1]) : null;
}

function extractHttpCodeFromError(err: unknown): number | null {
  if (err && typeof err === 'object') {
    const anyErr = err as { status?: number; statusCode?: number; code?: number; message?: string };
    if (typeof anyErr.status === 'number' && anyErr.status >= 400) return anyErr.status;
    if (typeof anyErr.statusCode === 'number' && anyErr.statusCode >= 400) return anyErr.statusCode;
    if (typeof anyErr.code === 'number' && anyErr.code >= 400 && anyErr.code < 600) return anyErr.code;
    if (typeof anyErr.message === 'string') return extractHttpCodeFromMessage(anyErr.message);
  }
  return extractHttpCodeFromMessage(String(err ?? ''));
}

export function recordImageAttempt(entry: Omit<ImageAttemptLogEntry, 'timestamp'>): void {
  const full: ImageAttemptLogEntry = {
    timestamp: new Date().toISOString(),
    ...entry,
  };
  recentImageAttempts.unshift(full);
  if (recentImageAttempts.length > MAX_IMAGE_ATTEMPTS) {
    recentImageAttempts.length = MAX_IMAGE_ATTEMPTS;
  }
  if (!entry.ok) {
    console.warn(
      `[image-provider] ${entry.operation} failed | provider="${entry.provider}" model="${entry.model}" http=${entry.httpCode ?? 'n/a'} reason=${entry.reason} detail="${(entry.errorMessage || '').slice(0, 260)}"`
    );
  }
}

export function getRecentImageAttempts(): ImageAttemptLogEntry[] {
  return [...recentImageAttempts];
}

export function validateImageBuffer(
  bytes: Buffer,
  fallbackMime = 'image/png',
  expectedAspectRatio?: string
): { valid: boolean; mimeType: string; inspection: ImageInspectionResult } {
  const inspection = inspectImageBuffer(bytes, fallbackMime, expectedAspectRatio);
  return { valid: inspection.valid, mimeType: inspection.mimeType, inspection };
}

function buildVerifiedSuccess(params: {
  raw: Buffer;
  fallbackMime: string;
  provider: string;
  model: string;
  expectedAspectRatio?: string;
}): ImageGenerationResult {
  const check = inspectImageBuffer(params.raw, params.fallbackMime, params.expectedAspectRatio);
  if (!check.valid) {
    return {
      ok: false,
      provider: params.provider,
      model: params.model,
      httpCode: 502,
      reason: 'provider_error',
      error: USER_SAFE_IMAGE_UNAVAILABLE,
      debugError: `Invalid image payload: ${check.issues.join(' ') || 'failed integrity validation'}`,
    };
  }
  return {
    ok: true,
    dataBase64: params.raw.toString('base64'),
    mimeType: check.mimeType,
    width: check.width,
    height: check.height,
    byteLength: check.byteLength,
    qualityScore: check.qualityScore,
    qualityIssues: check.issues,
    provider: params.provider,
    model: params.model,
    httpCode: 200,
  };
}

function extractGeminiImageOutput(interaction: {
  output_image?: { data?: string; mime_type?: string };
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; data?: string; mime_type?: string }>;
  }>;
}): { data: string; mimeType: string } | null {
  if (interaction.output_image?.data) {
    return {
      data: interaction.output_image.data,
      mimeType: interaction.output_image.mime_type || 'image/png',
    };
  }
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'image' && block.data) {
          return {
            data: block.data,
            mimeType: block.mime_type || 'image/png',
          };
        }
      }
    }
  }
  return null;
}

function extractGenerateContentImage(response: {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        inlineData?: { data?: string; mimeType?: string };
      }>;
    };
  }>;
}): { data: string; mimeType: string } | null {
  for (const candidate of response.candidates ?? []) {
    for (const part of candidate.content?.parts ?? []) {
      if (part.inlineData?.data) {
        return {
          data: part.inlineData.data,
          mimeType: part.inlineData.mimeType || 'image/png',
        };
      }
    }
  }
  return null;
}

function aspectToSize(ratio?: string): { width: number; height: number } {
  switch (ratio) {
    case '16:9':
      return { width: 1024, height: 576 };
    case '9:16':
      return { width: 576, height: 1024 };
    case '4:3':
      return { width: 896, height: 672 };
    case '3:4':
      return { width: 672, height: 896 };
    default:
      return { width: 1024, height: 1024 };
  }
}

function getHfToken(): string {
  return getValidHfImageToken();
}

function getImageAuthHeaders(): Record<string, string> {
  const token = getHfToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function failResult(
  provider: string,
  model: string,
  debugError: string,
  httpCode: number | null = null,
  reason?: ImageGenerationResult['reason']
): ImageGenerationResult {
  const code = httpCode ?? extractHttpCodeFromMessage(debugError);
  const resolvedReason: ImageGenerationResult['reason'] =
    reason || (code === 429 || /quota|rate limit/i.test(debugError) ? 'quota_exhausted' : 'provider_error');
  return {
    ok: false,
    provider,
    model,
    httpCode: code,
    reason: resolvedReason,
    error: USER_SAFE_IMAGE_UNAVAILABLE,
    debugError: debugError.slice(0, 420),
  };
}

// ---------------- PROVIDER ADAPTERS ----------------

async function callHuggingFaceInference(params: {
  prompt: string;
  aspectRatio?: string;
  model: string;
  endpointOverride?: string;
  providerLabel: string;
}): Promise<ImageGenerationResult> {
  const token = getHfToken();
  if (!token && !params.endpointOverride) {
    return failResult(
      params.providerLabel,
      params.model,
      'HF_TOKEN is missing or not a valid Hugging Face token.',
      null,
      'not_configured'
    );
  }
  const targetUrl =
    params.endpointOverride && /^https?:\/\//i.test(params.endpointOverride)
      ? params.endpointOverride
      : `https://router.huggingface.co/hf-inference/models/${encodeURIComponent(params.model).replace(/%2F/g, '/')}`;

  const dims = aspectToSize(params.aspectRatio);

  // Allow 1 bounded retry when HF returns HTTP 503 ("model is currently loading")
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'image/png,image/jpeg,image/webp,application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          inputs: params.prompt,
          parameters: {
            width: dims.width,
            height: dims.height,
            num_inference_steps: /schnell/i.test(params.model) ? 4 : 24,
          },
        }),
        signal: AbortSignal.timeout(90_000),
      });

      if (res.status === 503 && attempt === 0) {
        const bodyText = await res.text().catch(() => '');
        if (/loading/i.test(bodyText)) {
          let waitMs = 4000;
          try {
            const parsed = JSON.parse(bodyText) as { estimated_time?: number };
            if (typeof parsed.estimated_time === 'number') {
              waitMs = Math.min(12_000, Math.max(2000, Math.round(parsed.estimated_time * 1000)));
            }
          } catch {
            // default 4s wait
          }
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        return failResult(
          params.providerLabel,
          params.model,
          `Hugging Face returned HTTP 503: ${bodyText.slice(0, 220)}`,
          503
        );
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return failResult(
          params.providerLabel,
          params.model,
          `Hugging Face Inference returned HTTP ${res.status}${errText ? `: ${errText.slice(0, 220)}` : ''}.`,
          res.status
        );
      }

      const contentType = (res.headers.get('content-type') || 'image/png').split(';')[0].trim();
      if (contentType.startsWith('image/')) {
        const buf = Buffer.from(await res.arrayBuffer());
        return buildVerifiedSuccess({
          raw: buf,
          fallbackMime: contentType,
          provider: params.providerLabel,
          model: params.model,
          expectedAspectRatio: params.aspectRatio,
        });
      }

      const json = (await res.json()) as {
        image?: string;
        data?: Array<{ b64_json?: string; url?: string }>;
      };
      const b64 = json.image || json.data?.[0]?.b64_json;
      if (b64) {
        const raw = Buffer.from(b64.replace(/^data:image\/[^;]+;base64,/, ''), 'base64');
        return buildVerifiedSuccess({
          raw,
          fallbackMime: 'image/png',
          provider: params.providerLabel,
          model: params.model,
          expectedAspectRatio: params.aspectRatio,
        });
      }
      return failResult(params.providerLabel, params.model, 'Hugging Face endpoint returned no image bytes.', 502);
    } catch (err) {
      return failResult(
        params.providerLabel,
        params.model,
        err instanceof Error ? err.message : 'Hugging Face request failed.',
        extractHttpCodeFromError(err)
      );
    }
  }

  return failResult(params.providerLabel, params.model, 'Hugging Face model did not become ready.', 503);
}

async function callCloudflareWorkersAi(params: {
  prompt: string;
  aspectRatio?: string;
  model: string;
  providerLabel: string;
}): Promise<ImageGenerationResult> {
  const creds = getValidCloudflareImageCreds();
  if (!creds) {
    return failResult(
      params.providerLabel,
      params.model,
      'CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN is missing or invalid.',
      null,
      'not_configured'
    );
  }
  const { accountId, apiToken: token } = creds;
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${params.model}`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        prompt: params.prompt,
        steps: /schnell/i.test(params.model) ? 4 : 8,
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return failResult(
        params.providerLabel,
        params.model,
        `Cloudflare Workers AI returned HTTP ${res.status}${txt ? `: ${txt.slice(0, 200)}` : ''}.`,
        res.status
      );
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.startsWith('image/')) {
      const buf = Buffer.from(await res.arrayBuffer());
      return buildVerifiedSuccess({
        raw: buf,
        fallbackMime: contentType.split(';')[0],
        provider: params.providerLabel,
        model: params.model,
        expectedAspectRatio: params.aspectRatio,
      });
    }
    const json = (await res.json()) as { result?: { image?: string } };
    const b64 = json.result?.image;
    if (!b64) {
      return failResult(params.providerLabel, params.model, 'Cloudflare Workers AI returned no image payload.', 502);
    }
    return buildVerifiedSuccess({
      raw: Buffer.from(b64, 'base64'),
      fallbackMime: 'image/jpeg',
      provider: params.providerLabel,
      model: params.model,
      expectedAspectRatio: params.aspectRatio,
    });
  } catch (err) {
    return failResult(
      params.providerLabel,
      params.model,
      err instanceof Error ? err.message : 'Cloudflare Workers AI request failed.',
      extractHttpCodeFromError(err)
    );
  }
}

async function callTogetherAi(params: {
  prompt: string;
  aspectRatio?: string;
  model: string;
  providerLabel: string;
}): Promise<ImageGenerationResult> {
  const key = getValidTogetherApiKey();
  if (!key) {
    return failResult(
      params.providerLabel,
      params.model,
      'TOGETHER_API_KEY is missing or invalid.',
      null,
      'not_configured'
    );
  }
  const dims = aspectToSize(params.aspectRatio);
  try {
    const res = await fetch('https://api.together.xyz/v1/images/generations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: params.model,
        prompt: params.prompt,
        width: dims.width,
        height: dims.height,
        steps: 4,
        n: 1,
        response_format: 'b64_json',
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return failResult(
        params.providerLabel,
        params.model,
        `Together AI returned HTTP ${res.status}${txt ? `: ${txt.slice(0, 200)}` : ''}.`,
        res.status
      );
    }
    const json = (await res.json()) as { data?: Array<{ b64_json?: string }> };
    const b64 = json.data?.[0]?.b64_json;
    if (!b64) {
      return failResult(params.providerLabel, params.model, 'Together AI returned no image bytes.', 502);
    }
    return buildVerifiedSuccess({
      raw: Buffer.from(b64.replace(/^data:image\/[^;]+;base64,/, ''), 'base64'),
      fallbackMime: 'image/png',
      provider: params.providerLabel,
      model: params.model,
      expectedAspectRatio: params.aspectRatio,
    });
  } catch (err) {
    return failResult(
      params.providerLabel,
      params.model,
      err instanceof Error ? err.message : 'Together AI request failed.',
      extractHttpCodeFromError(err)
    );
  }
}

function parseRetryAfterSeconds(text: string): number | null {
  const m = text.match(/retry\s+after\s+(\d+)\s*s/i);
  if (m) return Math.max(5, Math.min(180, Number(m[1])));
  return null;
}

async function callPollinationsAi(params: {
  prompt: string;
  aspectRatio?: string;
  model: string;
  providerLabel: string;
}): Promise<ImageGenerationResult> {
  const apiKey = process.env.POLLINATIONS_API_KEY?.trim() || '';
  const dims = aspectToSize(params.aspectRatio);
  // Keep URL well below proxy limits while preserving the core creative prompt details
  const cleanPrompt = params.prompt.replace(/\s+/g, ' ').trim().slice(0, 420);
  const seed = Math.floor(Math.random() * 1_000_000_000);
  const width = Math.min(1024, Math.max(512, dims.width));
  const height = Math.min(1024, Math.max(512, dims.height));
  const query = new URLSearchParams({
    width: String(width),
    height: String(height),
    nologo: 'true',
    safe: 'true',
    seed: String(seed),
  });
  if (params.model) query.set('model', params.model);
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?${query.toString()}`;

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'image/jpeg,image/png,image/webp,application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      signal: AbortSignal.timeout(60_000),
    });

    if (!res.ok) {
      const errContentType = (res.headers.get('content-type') || '').toLowerCase();
      const bodyText = errContentType.startsWith('image/') ? '' : await res.text().catch(() => '');
      const retryAfterHeader = Number(res.headers.get('retry-after') || '');
      const retryAfterSec =
        Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
          ? Math.round(retryAfterHeader)
          : parseRetryAfterSeconds(bodyText);
      const isFreeLimit =
        res.status === 402 ||
        res.status === 429 ||
        /FREE_LIMIT|rate limit|free limit reached/i.test(bodyText);
      const detail = errContentType.startsWith('image/')
        ? `Pollinations AI returned HTTP ${res.status} (rate-limit notice image, retry after ${retryAfterSec ?? 45}s)`
        : `Pollinations AI returned HTTP ${res.status}${bodyText ? `: ${bodyText.slice(0, 260)}` : ''}`;
      if (isFreeLimit) {
        const waitSec = retryAfterSec ?? 45;
        return {
          ok: false,
          provider: params.providerLabel,
          model: params.model,
          httpCode: res.status,
          reason: 'quota_exhausted',
          retryAfterSec: waitSec,
          error: USER_SAFE_IMAGE_UNAVAILABLE,
          userMessage: `Free image generation rate limit reached (1 image every 45s on the free tier). Please wait ${waitSec}s and try again.`,
          debugError: detail.slice(0, 420),
        };
      }
      return failResult(params.providerLabel, params.model, detail, res.status);
    }

    const contentType = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    const buf = Buffer.from(await res.arrayBuffer());
    if (!contentType.startsWith('image/') && buf.length < 4096) {
      const textPreview = buf.toString('utf8', 0, 260);
      const retryAfterSec = parseRetryAfterSeconds(textPreview);
      if (/FREE_LIMIT|free limit/i.test(textPreview)) {
        const waitSec = retryAfterSec ?? 45;
        return {
          ok: false,
          provider: params.providerLabel,
          model: params.model,
          httpCode: 402,
          reason: 'quota_exhausted',
          retryAfterSec: waitSec,
          error: USER_SAFE_IMAGE_UNAVAILABLE,
          userMessage: `Free image generation rate limit reached. Please wait ${waitSec}s and try again.`,
          debugError: textPreview,
        };
      }
      return failResult(
        params.providerLabel,
        params.model,
        `Pollinations AI returned unexpected ${contentType}: ${textPreview}`,
        502
      );
    }

    return buildVerifiedSuccess({
      raw: buf,
      fallbackMime: contentType.startsWith('image/') ? contentType : 'image/jpeg',
      provider: params.providerLabel,
      model: params.model,
      expectedAspectRatio: params.aspectRatio,
    });
  } catch (err) {
    return failResult(
      params.providerLabel,
      params.model,
      err instanceof Error ? err.message : 'Pollinations AI request failed.',
      extractHttpCodeFromError(err)
    );
  }
}

async function callStabilityAi(params: {
  prompt: string;
  aspectRatio?: string;
  model: string;
  providerLabel: string;
}): Promise<ImageGenerationResult> {
  const key = process.env.STABILITY_API_KEY?.trim() || '';
  const form = new FormData();
  form.append('prompt', params.prompt);
  form.append('output_format', 'png');
  form.append('aspect_ratio', params.aspectRatio || '1:1');
  try {
    const res = await fetch(`https://api.stability.ai/v2beta/${params.model}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: 'image/*',
      },
      body: form,
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return failResult(
        params.providerLabel,
        params.model,
        `Stability AI returned HTTP ${res.status}${txt ? `: ${txt.slice(0, 200)}` : ''}.`,
        res.status
      );
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return buildVerifiedSuccess({
      raw: buf,
      fallbackMime: 'image/png',
      provider: params.providerLabel,
      model: params.model,
      expectedAspectRatio: params.aspectRatio,
    });
  } catch (err) {
    return failResult(
      params.providerLabel,
      params.model,
      err instanceof Error ? err.message : 'Stability AI request failed.',
      extractHttpCodeFromError(err)
    );
  }
}

async function fetchImageFromPublicUrl(urlStr: string): Promise<Buffer | null> {
  const checked = await validatePublicUrl(urlStr);
  if (!checked.safe || !checked.url) return null;
  const imgRes = await fetch(checked.url.toString(), { signal: AbortSignal.timeout(25_000) });
  if (!imgRes.ok) return null;
  return Buffer.from(await imgRes.arrayBuffer());
}

async function callFalAi(params: {
  prompt: string;
  aspectRatio?: string;
  model: string;
  providerLabel: string;
}): Promise<ImageGenerationResult> {
  const key = process.env.FAL_KEY?.trim() || '';
  const sizeMap: Record<string, string> = {
    '1:1': 'square_hd',
    '16:9': 'landscape_16_9',
    '9:16': 'portrait_16_9',
    '4:3': 'landscape_4_3',
    '3:4': 'portrait_4_3',
  };
  try {
    const res = await fetch(`https://fal.run/${params.model}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Key ${key}`,
      },
      body: JSON.stringify({
        prompt: params.prompt,
        image_size: sizeMap[params.aspectRatio || '1:1'] || 'square_hd',
        num_images: 1,
      }),
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return failResult(
        params.providerLabel,
        params.model,
        `fal.ai returned HTTP ${res.status}${txt ? `: ${txt.slice(0, 200)}` : ''}.`,
        res.status
      );
    }
    const json = (await res.json()) as { images?: Array<{ url?: string; content_type?: string }> };
    const url = json.images?.[0]?.url;
    if (!url) {
      return failResult(params.providerLabel, params.model, 'fal.ai returned no image URL.', 502);
    }
    const buf = await fetchImageFromPublicUrl(url);
    if (!buf) {
      return failResult(params.providerLabel, params.model, 'Could not download generated image from fal.ai URL.', 502);
    }
    return buildVerifiedSuccess({
      raw: buf,
      fallbackMime: json.images?.[0]?.content_type || 'image/jpeg',
      provider: params.providerLabel,
      model: params.model,
      expectedAspectRatio: params.aspectRatio,
    });
  } catch (err) {
    return failResult(
      params.providerLabel,
      params.model,
      err instanceof Error ? err.message : 'fal.ai request failed.',
      extractHttpCodeFromError(err)
    );
  }
}

async function callReplicate(params: {
  prompt: string;
  aspectRatio?: string;
  model: string;
  providerLabel: string;
}): Promise<ImageGenerationResult> {
  const token = process.env.REPLICATE_API_TOKEN?.trim() || '';
  try {
    const res = await fetch(`https://api.replicate.com/v1/models/${params.model}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        Prefer: 'wait=60',
      },
      body: JSON.stringify({
        input: {
          prompt: params.prompt,
          aspect_ratio: params.aspectRatio || '1:1',
          output_format: 'png',
        },
      }),
      signal: AbortSignal.timeout(70_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return failResult(
        params.providerLabel,
        params.model,
        `Replicate returned HTTP ${res.status}${txt ? `: ${txt.slice(0, 200)}` : ''}.`,
        res.status
      );
    }
    const json = (await res.json()) as { output?: string | string[] };
    const outUrl = Array.isArray(json.output) ? json.output[0] : json.output;
    if (!outUrl) {
      return failResult(params.providerLabel, params.model, 'Replicate prediction did not return an output URL.', 502);
    }
    const buf = await fetchImageFromPublicUrl(outUrl);
    if (!buf) {
      return failResult(params.providerLabel, params.model, 'Failed to download Replicate output image.', 502);
    }
    return buildVerifiedSuccess({
      raw: buf,
      fallbackMime: 'image/png',
      provider: params.providerLabel,
      model: params.model,
      expectedAspectRatio: params.aspectRatio,
    });
  } catch (err) {
    return failResult(
      params.providerLabel,
      params.model,
      err instanceof Error ? err.message : 'Replicate request failed.',
      extractHttpCodeFromError(err)
    );
  }
}

async function callComfyUi(params: {
  baseUrl: string;
  prompt: string;
  aspectRatio?: string;
  model: string;
  providerLabel: string;
}): Promise<ImageGenerationResult> {
  const cleanBase = params.baseUrl.replace(/\/prompt\/?$/i, '').replace(/\/+$/, '');
  const dims = aspectToSize(params.aspectRatio);
  const seed = Math.floor(Math.random() * 1_000_000_000);
  const workflow = {
    '3': {
      class_type: 'KSampler',
      inputs: {
        seed,
        steps: 20,
        cfg: 7,
        sampler_name: 'euler',
        scheduler: 'normal',
        denoise: 1,
        model: ['4', 0],
        positive: ['6', 0],
        negative: ['7', 0],
        latent_image: ['5', 0],
      },
    },
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: params.model } },
    '5': { class_type: 'EmptyLatentImage', inputs: { width: dims.width, height: dims.height, batch_size: 1 } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: params.prompt, clip: ['4', 1] } },
    '7': {
      class_type: 'CLIPTextEncode',
      inputs: { text: 'blurry, low quality, deformed, watermark, text, nsfw, explicit', clip: ['4', 1] },
    },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'vektor', images: ['8', 0] } },
  };

  try {
    const authHeaders = getImageAuthHeaders();
    const submitRes = await fetch(`${cleanBase}/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({ prompt: workflow }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!submitRes.ok) {
      return failResult(params.providerLabel, params.model, `ComfyUI returned HTTP ${submitRes.status}.`, submitRes.status);
    }
    const { prompt_id: promptId } = (await submitRes.json()) as { prompt_id?: string };
    if (!promptId) {
      return failResult(params.providerLabel, params.model, 'ComfyUI did not return a prompt_id.', 502);
    }

    for (let attempt = 0; attempt < 30; attempt += 1) {
      await new Promise((r) => setTimeout(r, 2500));
      const histRes = await fetch(`${cleanBase}/history/${encodeURIComponent(promptId)}`, {
        headers: authHeaders,
        signal: AbortSignal.timeout(10_000),
      });
      if (!histRes.ok) continue;
      const hist = (await histRes.json()) as Record<
        string,
        { outputs?: Record<string, { images?: Array<{ filename: string; subfolder?: string; type?: string }> }> }
      >;
      const entry = hist[promptId];
      if (!entry?.outputs) continue;
      for (const outNode of Object.values(entry.outputs)) {
        const img = outNode.images?.[0];
        if (!img?.filename) continue;
        const viewUrl = `${cleanBase}/view?filename=${encodeURIComponent(img.filename)}&subfolder=${encodeURIComponent(
          img.subfolder || ''
        )}&type=${encodeURIComponent(img.type || 'output')}`;
        const imgRes = await fetch(viewUrl, { headers: authHeaders, signal: AbortSignal.timeout(20_000) });
        if (!imgRes.ok) continue;
        const buf = Buffer.from(await imgRes.arrayBuffer());
        const verified = buildVerifiedSuccess({
          raw: buf,
          fallbackMime: (imgRes.headers.get('content-type') || 'image/png').split(';')[0],
          provider: params.providerLabel,
          model: params.model,
          expectedAspectRatio: params.aspectRatio,
        });
        if (verified.ok) return verified;
      }
    }

    return failResult(params.providerLabel, params.model, 'ComfyUI generation timed out waiting for output image.', 504);
  } catch (err) {
    return failResult(
      params.providerLabel,
      params.model,
      err instanceof Error ? err.message : 'ComfyUI request failed.',
      extractHttpCodeFromError(err)
    );
  }
}

async function callOpenAiCompatImageApi(params: {
  baseUrl: string;
  prompt: string;
  aspectRatio?: string;
  model: string;
  providerLabel: string;
}): Promise<ImageGenerationResult> {
  const endpoint = params.baseUrl.includes('/images/generations')
    ? params.baseUrl
    : `${params.baseUrl.replace(/\/+$/, '')}/images/generations`;
  const dims = aspectToSize(params.aspectRatio);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getImageAuthHeaders() },
      body: JSON.stringify({
        model: params.model,
        prompt: params.prompt,
        n: 1,
        size: `${dims.width}x${dims.height}`,
        response_format: 'b64_json',
      }),
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) {
      return failResult(params.providerLabel, params.model, `Compatible Image API returned HTTP ${res.status}.`, res.status);
    }
    const json = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
    const first = json.data?.[0];
    if (first?.b64_json) {
      const raw = Buffer.from(first.b64_json.replace(/^data:image\/[^;]+;base64,/, ''), 'base64');
      return buildVerifiedSuccess({
        raw,
        fallbackMime: 'image/png',
        provider: params.providerLabel,
        model: params.model,
        expectedAspectRatio: params.aspectRatio,
      });
    }
    if (first?.url) {
      const buf = await fetchImageFromPublicUrl(first.url);
      if (buf) {
        return buildVerifiedSuccess({
          raw: buf,
          fallbackMime: 'image/png',
          provider: params.providerLabel,
          model: params.model,
          expectedAspectRatio: params.aspectRatio,
        });
      }
    }
    return failResult(params.providerLabel, params.model, 'Compatible Image API returned no image bytes.', 502);
  } catch (err) {
    return failResult(
      params.providerLabel,
      params.model,
      err instanceof Error ? err.message : 'Compatible image API failed.',
      extractHttpCodeFromError(err)
    );
  }
}

async function callGeminiImageDual(params: {
  model: string;
  providerLabel: string;
  prompt: string;
  aspectRatio?: string;
  editImage?: { base64: string; mimeType: string };
}): Promise<ImageGenerationResult> {
  // 1. Primary: modern Interactions API
  let primaryErr = '';
  let primaryCode: number | null = null;
  try {
    const inputPayload = params.editImage
      ? [
          { type: 'image' as const, data: params.editImage.base64, mime_type: params.editImage.mimeType },
          { type: 'text' as const, text: params.prompt },
        ]
      : params.prompt;
    const interaction = await ai.interactions.create({
      model: params.model,
      input: inputPayload,
      response_format: {
        type: 'image',
        ...(params.aspectRatio ? { aspect_ratio: params.aspectRatio } : {}),
      } as never,
      store: false,
    });
    const out = extractGeminiImageOutput(interaction as never);
    if (out?.data) {
      return buildVerifiedSuccess({
        raw: Buffer.from(out.data, 'base64'),
        fallbackMime: out.mimeType,
        provider: params.providerLabel,
        model: params.model,
        expectedAspectRatio: params.aspectRatio,
      });
    }
    primaryErr = 'Interactions API returned no image output.';
  } catch (err) {
    primaryErr = err instanceof Error ? err.message : String(err);
    primaryCode = extractHttpCodeFromError(err);
    // Stop immediately on quota/auth errors — retrying via generateContent hits the same billing gate
    if (primaryCode === 429 || primaryCode === 401 || primaryCode === 403 || /quota|rate limit|billing/i.test(primaryErr)) {
      return failResult(params.providerLabel, params.model, primaryErr, primaryCode);
    }
  }

  // 2. Fallback: generateContent with responseModalities: ['IMAGE', 'TEXT']
  try {
    const contents = params.editImage
      ? [
          {
            role: 'user',
            parts: [
              { inlineData: { data: params.editImage.base64, mimeType: params.editImage.mimeType } },
              { text: params.prompt },
            ],
          },
        ]
      : params.prompt;

    const genRes = await ai.models.generateContent({
      model: params.model,
      contents,
      config: {
        responseModalities: ['IMAGE', 'TEXT'],
        ...(params.aspectRatio ? { imageConfig: { aspectRatio: params.aspectRatio } } : {}),
      } as never,
    });
    const extracted = extractGenerateContentImage(genRes as never);
    if (extracted?.data) {
      return buildVerifiedSuccess({
        raw: Buffer.from(extracted.data, 'base64'),
        fallbackMime: extracted.mimeType,
        provider: params.providerLabel,
        model: params.model,
        expectedAspectRatio: params.aspectRatio,
      });
    }
    return failResult(
      params.providerLabel,
      params.model,
      `Neither Interactions API (${primaryErr.slice(0, 120)}) nor generateContent returned image bytes.`,
      502
    );
  } catch (err) {
    const fallbackErr = err instanceof Error ? err.message : String(err);
    const fallbackCode = extractHttpCodeFromError(err);
    return failResult(
      params.providerLabel,
      params.model,
      fallbackErr || primaryErr,
      fallbackCode ?? primaryCode
    );
  }
}

async function runRasterCandidate(
  candidate: ImageProviderCandidate,
  params: { prompt: string; aspectRatio?: string; transparent?: boolean }
): Promise<ImageGenerationResult> {
  const localUrl = candidate.endpointOverride || process.env.IMAGE_PROVIDER_URL?.trim();

  switch (candidate.providerKind) {
    case 'huggingface':
      return callHuggingFaceInference({
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        model: candidate.model,
        endpointOverride: candidate.endpointOverride,
        providerLabel: candidate.provider,
      });
    case 'cloudflare':
      return callCloudflareWorkersAi({
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        model: candidate.model,
        providerLabel: candidate.provider,
      });
    case 'together':
      return callTogetherAi({
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        model: candidate.model,
        providerLabel: candidate.provider,
      });
    case 'pollinations':
      return callPollinationsAi({
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        model: candidate.model,
        providerLabel: candidate.provider,
      });
    case 'stability':
      return callStabilityAi({
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        model: candidate.model,
        providerLabel: candidate.provider,
      });
    case 'fal':
      return callFalAi({
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        model: candidate.model,
        providerLabel: candidate.provider,
      });
    case 'replicate':
      return callReplicate({
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        model: candidate.model,
        providerLabel: candidate.provider,
      });
    case 'comfyui':
      if (!localUrl) return failResult(candidate.provider, candidate.model, 'IMAGE_PROVIDER_URL missing.', null, 'not_configured');
      return callComfyUi({
        baseUrl: localUrl,
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        model: candidate.model,
        providerLabel: candidate.provider,
      });
    case 'openai_compat':
      if (!localUrl) return failResult(candidate.provider, candidate.model, 'IMAGE_PROVIDER_URL missing.', null, 'not_configured');
      return callOpenAiCompatImageApi({
        baseUrl: localUrl,
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        model: candidate.model,
        providerLabel: candidate.provider,
      });
    case 'sdapi': {
      if (!localUrl) return failResult(candidate.provider, candidate.model, 'IMAGE_PROVIDER_URL missing.', null, 'not_configured');
      try {
        const dims = aspectToSize(params.aspectRatio);
        const response = await fetch(`${localUrl.replace(/\/+$/, '')}/sdapi/v1/txt2img`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getImageAuthHeaders() },
          body: JSON.stringify({
            prompt: params.prompt,
            negative_prompt: 'blurry, deformed, watermark, text, nsfw, explicit',
            width: dims.width,
            height: dims.height,
            steps: 24,
          }),
          signal: AbortSignal.timeout(90_000),
        });
        if (!response.ok) {
          return failResult(candidate.provider, candidate.model, `SDAPI server returned HTTP ${response.status}.`, response.status);
        }
        const data = (await response.json()) as { images?: string[] };
        const img = data.images?.[0];
        if (!img) {
          return failResult(candidate.provider, candidate.model, 'SDAPI server returned no image bytes.', 502);
        }
        const raw = Buffer.from(img.replace(/^data:image\/[^;]+;base64,/, ''), 'base64');
        return buildVerifiedSuccess({
          raw,
          fallbackMime: 'image/png',
          provider: candidate.provider,
          model: candidate.model,
          expectedAspectRatio: params.aspectRatio,
        });
      } catch (err) {
        return failResult(
          candidate.provider,
          candidate.model,
          err instanceof Error ? err.message : 'SDAPI request failed.',
          extractHttpCodeFromError(err)
        );
      }
    }
    case 'openai_paid': {
      const apiKey = process.env.OPENAI_API_KEY?.trim() || '';
      const sizeMap: Record<string, string> = {
        '16:9': '1536x1024',
        '9:16': '1024x1536',
        '4:3': '1536x1024',
        '3:4': '1024x1536',
        '1:1': '1024x1024',
      };
      try {
        const body: Record<string, unknown> = {
          model: candidate.model || 'gpt-image-1',
          prompt: params.prompt,
          n: 1,
          size: sizeMap[params.aspectRatio || '1:1'] || '1024x1024',
        };
        if (params.transparent && (candidate.model || 'gpt-image-1').startsWith('gpt-image')) {
          body.background = 'transparent';
        }
        const res = await fetch('https://api.openai.com/v1/images/generations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(90_000),
        });
        if (!res.ok) {
          const txt = await res.text().catch(() => '');
          return failResult(
            candidate.provider,
            candidate.model,
            `OpenAI Image API returned HTTP ${res.status}${txt ? `: ${txt.slice(0, 200)}` : ''}.`,
            res.status
          );
        }
        const json = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
        const first = json.data?.[0];
        if (first?.b64_json) {
          return buildVerifiedSuccess({
            raw: Buffer.from(first.b64_json, 'base64'),
            fallbackMime: 'image/png',
            provider: candidate.provider,
            model: candidate.model,
            expectedAspectRatio: params.aspectRatio,
          });
        }
        if (first?.url) {
          const buf = await fetchImageFromPublicUrl(first.url);
          if (buf) {
            return buildVerifiedSuccess({
              raw: buf,
              fallbackMime: 'image/png',
              provider: candidate.provider,
              model: candidate.model,
              expectedAspectRatio: params.aspectRatio,
            });
          }
        }
        return failResult(candidate.provider, candidate.model, 'OpenAI Image API returned no image bytes.', 502);
      } catch (err) {
        return failResult(
          candidate.provider,
          candidate.model,
          err instanceof Error ? err.message : 'OpenAI image generation failed.',
          extractHttpCodeFromError(err)
        );
      }
    }
    case 'gemini_paid':
      return callGeminiImageDual({
        model: candidate.model || 'gemini-3.1-flash-lite-image',
        providerLabel: candidate.provider,
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
      });
  }
}

function orderCandidatesByHealth(candidates: ImageProviderCandidate[]): ImageProviderCandidate[] {
  const healthy = candidates.filter((c) => !isProviderCoolingDown(c.providerKind, c.model));
  if (healthy.length > 0) return healthy;
  // All cooling: probe the soonest-expiring candidate so recovery happens automatically
  return [...candidates].sort(
    (a, b) =>
      getProviderCooldownExpiry(a.providerKind, a.model) -
      getProviderCooldownExpiry(b.providerKind, b.model)
  );
}

function isFailoverEligible(result: ImageGenerationResult): boolean {
  if (result.ok) return false;
  if (result.httpCode && [400, 401, 402, 403, 404, 408, 429, 500, 502, 503, 504].includes(result.httpCode)) {
    return true;
  }
  const msg = `${result.debugError || ''} ${result.reason || ''}`;
  return /quota|rate limit|timeout|abort|timed out|no image bytes|invalid|fetch failed|econnrefused|enotfound/i.test(
    msg
  );
}

/**
 * Self-healing, provider-independent raster image generation with free-first
 * failover, binary integrity/dimension verification, and bounded caching.
 */
export async function generateRasterImage(params: {
  prompt: string;
  aspectRatio?: string;
  transparent?: boolean;
  skipCache?: boolean;
}): Promise<ImageGenerationResult> {
  const cacheKey = makeCacheKey(params.prompt, params.aspectRatio, params.transparent);
  if (!params.skipCache) {
    const cached = getCachedImage(cacheKey);
    if (cached) return cached;
  }

  const allCandidates = getImageProviderCandidates();
  if (allCandidates.length === 0) {
    const status = getImageProviderStatus();
    recordImageAttempt({
      operation: 'generate',
      provider: status.provider,
      model: status.model,
      ok: false,
      httpCode: null,
      reason: 'not_configured',
      errorMessage: status.note,
      durationMs: 0,
    });
    return {
      ok: false,
      provider: status.provider,
      model: status.model,
      httpCode: null,
      attempts: 0,
      reason: 'not_configured',
      error: USER_SAFE_IMAGE_UNAVAILABLE,
      debugError: status.note,
    };
  }

  const ordered = orderCandidatesByHealth(allCandidates);
  let lastFailure: ImageGenerationResult | null = null;
  let attempts = 0;

  for (const candidate of ordered) {
    attempts += 1;
    const started = Date.now();
    const res = await runRasterCandidate(candidate, params);
    const detail = res.debugError || (res.ok ? null : res.error || null);
    const code = res.httpCode ?? (detail ? extractHttpCodeFromMessage(detail) : res.ok ? 200 : null);

    recordProviderOutcome({
      providerKind: candidate.providerKind,
      provider: res.provider,
      model: res.model,
      ok: Boolean(res.ok && res.dataBase64),
      httpCode: code,
      errorMessage: detail,
      cooldownOverrideMs: res.retryAfterSec ? res.retryAfterSec * 1000 : null,
    });

    recordImageAttempt({
      operation: 'generate',
      provider: res.provider,
      model: res.model,
      ok: Boolean(res.ok && res.dataBase64),
      httpCode: code,
      reason: res.reason || (res.ok ? 'ok' : 'provider_error'),
      errorMessage: detail,
      durationMs: Date.now() - started,
      width: res.width ?? null,
      height: res.height ?? null,
      byteLength: res.byteLength,
      qualityScore: res.qualityScore,
    });

    if (res.ok && res.dataBase64) {
      const finalRes = { ...res, attempts };
      setCachedImage(cacheKey, finalRes);
      return finalRes;
    }

    lastFailure = { ...res, attempts, httpCode: code };
    if (!isFailoverEligible(lastFailure)) {
      break;
    }
  }

  return (
    lastFailure || {
      ok: false,
      provider: ordered[0].provider,
      model: ordered[0].model,
      attempts,
      reason: 'provider_error',
      error: USER_SAFE_IMAGE_UNAVAILABLE,
      debugError: 'All configured image providers failed.',
    }
  );
}

export async function editRasterImage(params: {
  prompt: string;
  imageBase64: string;
  mimeType: string;
  aspectRatio?: string;
}): Promise<ImageGenerationResult> {
  const allCandidates = getImageProviderCandidates();
  if (allCandidates.length === 0) {
    const status = getImageProviderStatus();
    recordImageAttempt({
      operation: 'edit',
      provider: status.provider,
      model: status.model,
      ok: false,
      httpCode: null,
      reason: 'not_configured',
      errorMessage: status.note,
      durationMs: 0,
    });
    return {
      ok: false,
      provider: status.provider,
      model: status.model,
      httpCode: null,
      attempts: 0,
      reason: 'not_configured',
      error: USER_SAFE_IMAGE_UNAVAILABLE,
      debugError: status.note,
    };
  }

  // Prefer conditioning-capable providers first when editing a reference image
  const orderedBase = orderCandidatesByHealth(allCandidates);
  const ordered = [
    ...orderedBase.filter((c) => c.supportsConditioning),
    ...orderedBase.filter((c) => !c.supportsConditioning),
  ];

  let lastFailure: ImageGenerationResult | null = null;
  let attempts = 0;

  for (const candidate of ordered) {
    attempts += 1;
    const started = Date.now();
    const localUrl = candidate.endpointOverride || process.env.IMAGE_PROVIDER_URL?.trim();
    let res: ImageGenerationResult;

    if (candidate.providerKind === 'sdapi' && localUrl) {
      try {
        const response = await fetch(`${localUrl.replace(/\/+$/, '')}/sdapi/v1/img2img`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getImageAuthHeaders() },
          body: JSON.stringify({
            prompt: params.prompt,
            init_images: [`data:${params.mimeType};base64,${params.imageBase64}`],
            denoising_strength: 0.62,
            steps: 24,
          }),
          signal: AbortSignal.timeout(90_000),
        });
        if (!response.ok) {
          res = failResult(candidate.provider, candidate.model, `SDAPI img2img returned HTTP ${response.status}.`, response.status);
        } else {
          const data = (await response.json()) as { images?: string[] };
          const img = data.images?.[0];
          res = img
            ? buildVerifiedSuccess({
                raw: Buffer.from(img.replace(/^data:image\/[^;]+;base64,/, ''), 'base64'),
                fallbackMime: 'image/png',
                provider: candidate.provider,
                model: candidate.model,
                expectedAspectRatio: params.aspectRatio,
              })
            : failResult(candidate.provider, candidate.model, 'SDAPI img2img returned no image bytes.', 502);
        }
      } catch (err) {
        res = failResult(
          candidate.provider,
          candidate.model,
          err instanceof Error ? err.message : 'SDAPI img2img failed.',
          extractHttpCodeFromError(err)
        );
      }
    } else if (candidate.providerKind === 'openai_paid') {
      try {
        const apiKey = process.env.OPENAI_API_KEY?.trim() || '';
        const imgBuf = Buffer.from(params.imageBase64, 'base64');
        const ext = params.mimeType === 'image/jpeg' ? 'jpg' : params.mimeType === 'image/webp' ? 'webp' : 'png';
        const form = new FormData();
        form.append('model', candidate.model || 'gpt-image-1');
        form.append('prompt', params.prompt);
        form.append('image', new Blob([imgBuf], { type: params.mimeType }), `input.${ext}`);
        const response = await fetch('https://api.openai.com/v1/images/edits', {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}` },
          body: form,
          signal: AbortSignal.timeout(90_000),
        });
        if (!response.ok) {
          const txt = await response.text().catch(() => '');
          res = failResult(
            candidate.provider,
            candidate.model,
            `OpenAI Image Edit returned HTTP ${response.status}${txt ? `: ${txt.slice(0, 200)}` : ''}.`,
            response.status
          );
        } else {
          const json = (await response.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
          const first = json.data?.[0];
          if (first?.b64_json) {
            res = buildVerifiedSuccess({
              raw: Buffer.from(first.b64_json, 'base64'),
              fallbackMime: 'image/png',
              provider: candidate.provider,
              model: candidate.model,
              expectedAspectRatio: params.aspectRatio,
            });
          } else if (first?.url) {
            const buf = await fetchImageFromPublicUrl(first.url);
            res = buf
              ? buildVerifiedSuccess({
                  raw: buf,
                  fallbackMime: 'image/png',
                  provider: candidate.provider,
                  model: candidate.model,
                  expectedAspectRatio: params.aspectRatio,
                })
              : failResult(candidate.provider, candidate.model, 'Failed to download OpenAI edit output URL.', 502);
          } else {
            res = failResult(candidate.provider, candidate.model, 'OpenAI Image Edit returned no image bytes.', 502);
          }
        }
      } catch (err) {
        res = failResult(
          candidate.provider,
          candidate.model,
          err instanceof Error ? err.message : 'OpenAI image edit failed.',
          extractHttpCodeFromError(err)
        );
      }
    } else if (candidate.providerKind === 'gemini_paid') {
      res = await callGeminiImageDual({
        model: candidate.model || 'gemini-3.1-flash-lite-image',
        providerLabel: candidate.provider,
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        editImage: { base64: params.imageBase64, mimeType: params.mimeType },
      });
    } else {
      // Providers without native img2img fall back cleanly to prompt-based generation
      res = await runRasterCandidate(candidate, {
        prompt: params.prompt,
        aspectRatio: params.aspectRatio || '3:4',
      });
    }

    const detail = res.debugError || (res.ok ? null : res.error || null);
    const code = res.httpCode ?? (detail ? extractHttpCodeFromMessage(detail) : res.ok ? 200 : null);

    recordProviderOutcome({
      providerKind: candidate.providerKind,
      provider: res.provider,
      model: res.model,
      ok: Boolean(res.ok && res.dataBase64),
      httpCode: code,
      errorMessage: detail,
      cooldownOverrideMs: res.retryAfterSec ? res.retryAfterSec * 1000 : null,
    });

    recordImageAttempt({
      operation: 'edit',
      provider: res.provider,
      model: res.model,
      ok: Boolean(res.ok && res.dataBase64),
      httpCode: code,
      reason: res.reason || (res.ok ? 'ok' : 'provider_error'),
      errorMessage: detail,
      durationMs: Date.now() - started,
      width: res.width ?? null,
      height: res.height ?? null,
      byteLength: res.byteLength,
      qualityScore: res.qualityScore,
    });

    if (res.ok && res.dataBase64) return { ...res, attempts };
    lastFailure = { ...res, attempts, httpCode: code };
    if (!isFailoverEligible(lastFailure)) break;
  }

  return (
    lastFailure || {
      ok: false,
      provider: ordered[0].provider,
      model: ordered[0].model,
      attempts,
      reason: 'provider_error',
      error: USER_SAFE_IMAGE_UNAVAILABLE,
      debugError: 'All configured image edit providers failed.',
    }
  );
}

// ---------------- ADMIN DIAGNOSTICS & LIVE DISCOVERY ----------------

export interface ImageProviderDiagnosticEntry {
  provider: string;
  model: string;
  tier: 'free' | 'local' | 'paid';
  configured: boolean;
  available: boolean;
  reason: string;
  httpCode?: number | null;
}

export async function probeImageProviders(): Promise<{
  checkedAt: string;
  activeCandidateCount: number;
  paidImageModelsEnabled: boolean;
  geminiImageModelsDetected: string[];
  missingConfiguration: string[];
  providerHealth: ProviderHealthEntry[];
  entries: ImageProviderDiagnosticEntry[];
  summary: string;
}> {
  const paidEnabled = process.env.ENABLE_PAID_IMAGE_MODELS === 'true';
  const hasHf = Boolean(getHfToken());
  const hasCf = Boolean(getValidCloudflareImageCreds());
  const hasTogether = Boolean(getValidTogetherApiKey());
  const hasCustomUrl = Boolean(process.env.IMAGE_PROVIDER_URL?.trim());
  const hasOpenAi = Boolean(process.env.OPENAI_API_KEY?.trim());
  const hasStability = Boolean(process.env.STABILITY_API_KEY?.trim());
  const hasFal = Boolean(process.env.FAL_KEY?.trim());
  const hasReplicate = Boolean(process.env.REPLICATE_API_TOKEN?.trim());
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const entries: ImageProviderDiagnosticEntry[] = [];
  const detectedGeminiModels: string[] = [];

  if (hasCustomUrl) {
    const url = process.env.IMAGE_PROVIDER_URL!.trim();
    const low = url.toLowerCase();
    const label = low.includes('comfy')
      ? 'ComfyUI'
      : low.includes('huggingface') || low.includes('hf.space')
        ? 'Hugging Face Custom Endpoint'
        : low.includes('/images/generations') || low.replace(/\/+$/, '').endsWith('/v1')
          ? 'OpenAI-Compatible Image API'
          : 'Stable Diffusion / FLUX (SDAPI)';
    entries.push({
      provider: label,
      model: process.env.IMAGE_PROVIDER_MODEL?.trim() || 'configured-default',
      tier: low.includes('huggingface') ? 'free' : 'local',
      configured: true,
      available: true,
      reason: 'Endpoint URL is configured and prioritized first.',
      httpCode: null,
    });
  } else {
    entries.push({
      provider: 'ComfyUI / Stable Diffusion / Custom URL',
      model: 'IMAGE_PROVIDER_URL',
      tier: 'local',
      configured: false,
      available: false,
      reason: 'IMAGE_PROVIDER_URL is not configured.',
      httpCode: null,
    });
  }

  entries.push({
    provider: 'Hugging Face Inference (FLUX.1 Schnell / SDXL)',
    model: process.env.IMAGE_PROVIDER_MODEL?.trim() || 'black-forest-labs/FLUX.1-schnell',
    tier: 'free',
    configured: hasHf,
    available: hasHf,
    reason: hasHf
      ? 'Token configured; prioritized automatically before paid providers.'
      : 'HF_TOKEN / HUGGINGFACE_API_KEY / IMAGE_PROVIDER_API_KEY is not configured.',
    httpCode: null,
  });

  entries.push({
    provider: 'Cloudflare Workers AI',
    model: '@cf/black-forest-labs/flux-1-schnell',
    tier: 'free',
    configured: hasCf,
    available: hasCf,
    reason: hasCf
      ? 'Account ID and token configured; eligible in free-tier failover.'
      : 'CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN not configured.',
    httpCode: null,
  });

  entries.push({
    provider: 'Together AI (FLUX.1 Schnell Free)',
    model: 'black-forest-labs/FLUX.1-schnell-Free',
    tier: 'free',
    configured: hasTogether,
    available: hasTogether,
    reason: hasTogether ? 'Key configured; eligible in free-tier failover.' : 'TOGETHER_API_KEY not configured.',
    httpCode: null,
  });

  const pollinationsDisabled = process.env.DISABLE_POLLINATIONS_FREE === 'true';
  const hasPolliKey = Boolean(process.env.POLLINATIONS_API_KEY?.trim());
  entries.push({
    provider: hasPolliKey ? 'Pollinations AI' : 'Pollinations AI (Free Tier)',
    model: 'flux',
    tier: 'free',
    configured: !pollinationsDisabled,
    available: !pollinationsDisabled,
    reason: pollinationsDisabled
      ? 'Disabled via DISABLE_POLLINATIONS_FREE=true.'
      : hasPolliKey
        ? 'POLLINATIONS_API_KEY configured for higher limits.'
        : 'Active zero-key free raster fallback (1 image every 45s per network, ₹0 cost).',
    httpCode: null,
  });

  if (hasGemini) {
    try {
      const pager = await ai.models.list();
      for await (const m of pager) {
        const name = String(m.name || '').replace(/^models\//, '');
        if (/image|imagen|banana|flash-lite-image|pro-image/i.test(name)) {
          detectedGeminiModels.push(name);
        }
      }
      if (detectedGeminiModels.length > 0) {
        setDiscoveredGeminiImageModels(detectedGeminiModels);
      }
    } catch {
      // preserve previously discovered list if list() errors transiently
    }

    const activeList = detectedGeminiModels.length > 0 ? detectedGeminiModels : getDiscoveredGeminiImageModels();
    const probeModel =
      activeList.find((m) => m === 'gemini-3.1-flash-lite-image') ||
      activeList[0] ||
      'gemini-3.1-flash-lite-image';
    const probeStart = Date.now();
    const probeRes = await callGeminiImageDual({
      model: probeModel,
      providerLabel: 'Google Gemini Image API',
      prompt: 'tiny cobalt blue square icon',
      aspectRatio: '1:1',
    });

    recordImageAttempt({
      operation: 'probe',
      provider: 'Google Gemini Image API',
      model: probeModel,
      ok: probeRes.ok,
      httpCode: probeRes.httpCode ?? null,
      reason: probeRes.ok ? 'ok' : probeRes.reason || 'provider_error',
      errorMessage: probeRes.ok ? null : probeRes.debugError || probeRes.error || null,
      durationMs: Date.now() - probeStart,
      width: probeRes.width ?? null,
      height: probeRes.height ?? null,
      byteLength: probeRes.byteLength,
      qualityScore: probeRes.qualityScore,
    });

    entries.push({
      provider: 'Google Gemini Image API',
      model: probeModel,
      tier: 'paid',
      configured: true,
      available: probeRes.ok,
      reason: probeRes.ok
        ? paidEnabled
          ? `Available (${probeRes.width ?? '?'}x${probeRes.height ?? '?'}, ${probeRes.byteLength ?? 0} bytes) and enabled via ENABLE_PAID_IMAGE_MODELS=true.`
          : 'Responded with real image bytes (still gated behind ENABLE_PAID_IMAGE_MODELS=true for automatic use).'
        : `${probeRes.httpCode ? `HTTP ${probeRes.httpCode}: ` : ''}${probeRes.debugError || probeRes.error || 'Unavailable.'}`.slice(0, 260),
      httpCode: probeRes.httpCode ?? null,
    });
  } else {
    entries.push({
      provider: 'Google Gemini Image API',
      model: 'gemini-3.1-flash-lite-image',
      tier: 'paid',
      configured: false,
      available: false,
      reason: 'GEMINI_API_KEY is not configured.',
      httpCode: null,
    });
  }

  for (const [label, model, present, envName] of [
    ['OpenAI Image API', 'gpt-image-1', hasOpenAi, 'OPENAI_API_KEY'],
    ['Stability AI', 'stable-image/generate/core', hasStability, 'STABILITY_API_KEY'],
    ['fal.ai FLUX', 'fal-ai/flux/schnell', hasFal, 'FAL_KEY'],
    ['Replicate FLUX', 'black-forest-labs/flux-schnell', hasReplicate, 'REPLICATE_API_TOKEN'],
  ] as const) {
    entries.push({
      provider: label,
      model,
      tier: 'paid',
      configured: present,
      available: present && paidEnabled,
      reason: !present
        ? `${envName} is not configured.`
        : !paidEnabled
          ? 'Key present, gated behind ENABLE_PAID_IMAGE_MODELS=true.'
          : 'Enabled and eligible as failover.',
      httpCode: null,
    });
  }

  const candidates = getImageProviderCandidates();
  const vectorReady = hasGemini;
  const summary =
    candidates.length > 0
      ? `${candidates.length} raster candidate(s) active (free/local prioritized). Vector SVG generation is ${vectorReady ? 'active' : 'unavailable'}.`
      : `0 raster providers active (Gemini Free Tier returns HTTP 429 quota limit 0; no external free/local image provider is configured). Vector SVG logo & diagram generation is ${vectorReady ? 'active' : 'unavailable'}.`;

  return {
    checkedAt: new Date().toISOString(),
    activeCandidateCount: candidates.length,
    paidImageModelsEnabled: paidEnabled,
    geminiImageModelsDetected: detectedGeminiModels.length > 0 ? detectedGeminiModels : getDiscoveredGeminiImageModels(),
    missingConfiguration: getMissingImageConfiguration(),
    providerHealth: getProviderHealthSnapshot(),
    entries,
    summary,
  };
}
