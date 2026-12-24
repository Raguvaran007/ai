import { GoogleGenAI } from '@google/genai';

export let ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
    timeout: 45_000,
  },
});

// Dedicated v1beta client for transcription and text-to-speech
export let audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
    timeout: 45_000,
  },
});

// Dedicated v1beta client for Gemini Live real-time bidirectional audio API
export let liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

export function refreshGeminiClients(): void {
  const key = process.env.GEMINI_API_KEY;
  ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: 45_000,
    },
  });
  audioAi = new GoogleGenAI({
    apiKey: key,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: 45_000,
    },
  });
  liveAi = new GoogleGenAI({
    apiKey: key,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
}

export const LIVE_VOICE_MODEL = process.env.GEMINI_LIVE_MODEL?.trim() || 'gemini-4-live';
export const FAST_MODEL_ID = 'gemini-3.5-flash-lite';

export interface ModelDescriptor {
  id: string;
  label: string;
  role: string;
  description: string;
  contextLimit: number;
  supportsVision: boolean;
  supportsSearch: boolean;
  tier: 'standard' | 'lightweight' | 'reasoning';
}

export const AVAILABLE_MODELS: ModelDescriptor[] = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Flash Lite Fast',
    role: 'Fast Default',
    description: 'Lowest-latency streaming model for instant everyday answers, definitions, code, and Tamil/English.',
    contextLimit: 16384,
    supportsVision: true,
    supportsSearch: true,
    tier: 'lightweight',
  },
  {
    id: 'gemini-helium',
    label: 'Helium General',
    role: 'General Intelligence',
    description: 'Balanced assistant for conversation, coding, Tamil & English, vision, and complex tasks (strict free-tier daily quota).',
    contextLimit: 32768,
    supportsVision: true,
    supportsSearch: true,
    tier: 'standard',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Hydrogen Reasoning',
    role: 'Deep Reasoning & Code',
    description: 'Enhanced multi-step reasoning for complex architecture, research synthesis, and math (higher latency).',
    contextLimit: 32768,
    supportsVision: true,
    supportsSearch: true,
    tier: 'reasoning',
  },
];

export const VALID_MODEL_IDS = new Set(AVAILABLE_MODELS.map((m) => m.id));

export function resolveModelId(requested?: string | null): string {
  if (requested && VALID_MODEL_IDS.has(requested)) {
    return requested;
  }
  return FAST_MODEL_ID;
}

export type AiErrorCode =
  | 'rate_limit'
  | 'timeout'
  | 'invalid_credentials'
  | 'model_unavailable'
  | 'connection_failed'
  | 'resource_exhausted'
  | 'unknown';

export interface ClassifiedAiError {
  code: AiErrorCode;
  message: string;
  retryable: boolean;
  suggestModelSwitch: boolean;
}

export function classifyAiError(error: unknown, model?: string): ClassifiedAiError {
  const raw = error instanceof Error ? error.message : String(error ?? 'Unknown error');
  const lower = raw.toLowerCase();

  if (
    lower.includes('429') ||
    lower.includes('rate limit') ||
    lower.includes('quota') ||
    lower.includes('too many requests')
  ) {
    const retryMatch = raw.match(/retry in\s+([0-9hms.\s]+)/i);
    const waitHint = retryMatch ? ` Retry in ${retryMatch[1].trim()}.` : '';
    const modelHint = model && model !== FAST_MODEL_ID ? ` Switch to Flash Lite Fast for immediate responses.` : '';
    return {
      code: 'rate_limit',
      message: `Rate limit or quota exceeded for ${model || 'this provider'}.${waitHint}${modelHint}`.trim(),
      retryable: true,
      suggestModelSwitch: model !== FAST_MODEL_ID,
    };
  }

  if (lower.includes('timed out') || lower.includes('timeout') || lower.includes('etimedout') || lower.includes('abort')) {
    return {
      code: 'timeout',
      message: `The request to ${model || 'the AI provider'} timed out. Please retry or switch to Flash Lite Fast.`,
      retryable: true,
      suggestModelSwitch: model !== FAST_MODEL_ID,
    };
  }

  if (
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('api key') ||
    lower.includes('unauthenticated') ||
    lower.includes('permission_denied') ||
    lower.includes('invalid credentials')
  ) {
    return {
      code: 'invalid_credentials',
      message: 'AI provider authentication failed. Check server API key configuration.',
      retryable: false,
      suggestModelSwitch: false,
    };
  }

  if (
    lower.includes('404') ||
    lower.includes('not found') ||
    lower.includes('model unavailable') ||
    lower.includes('does not exist') ||
    lower.includes('unsupported model')
  ) {
    return {
      code: 'model_unavailable',
      message: `Model "${model || 'selected'}" is currently unavailable. Switch to Flash Lite Fast or another available model.`,
      retryable: false,
      suggestModelSwitch: true,
    };
  }

  if (
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('fetch failed') ||
    lower.includes('network') ||
    lower.includes('socket hang up') ||
    lower.includes('econnreset')
  ) {
    return {
      code: 'connection_failed',
      message: 'Could not connect to the AI provider. Check internet connectivity and retry.',
      retryable: true,
      suggestModelSwitch: false,
    };
  }

  if (lower.includes('resource_exhausted') || lower.includes('overloaded') || lower.includes('503') || lower.includes('insufficient')) {
    return {
      code: 'resource_exhausted',
      message: 'AI service capacity is temporarily exhausted. Please retry or switch to Flash Lite Fast.',
      retryable: true,
      suggestModelSwitch: model !== FAST_MODEL_ID,
    };
  }

  return {
    code: 'unknown',
    message: raw.slice(0, 260) || 'Model generation failed unexpectedly.',
    retryable: true,
    suggestModelSwitch: model !== FAST_MODEL_ID,
  };
}

export async function embedTexts(texts: string[]): Promise<Array<number[] | null>> {
  const cleaned = texts.map((t) => t.trim().slice(0, 6000));
  if (cleaned.length === 0) return [];
  try {
    const result = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: cleaned,
    });
    const embeddings = result.embeddings ?? [];
    return cleaned.map((_, idx) => {
      const values = embeddings[idx]?.values;
      return Array.isArray(values) && values.length > 0 ? values : null;
    });
  } catch (error) {
    console.warn('Embedding call skipped due to error:', error instanceof Error ? error.message : error);
    return cleaned.map(() => null);
  }
}

export function cosineSimilarity(a: number[] | null | undefined, b: number[] | null | undefined): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function lexicalOverlapScore(query: string, text: string): number {
  const qTokens = query
    .toLowerCase()
    .split(/[^a-z0-9\u0B80-\u0BFF]+/)
    .filter((w) => w.length > 2);
  if (qTokens.length === 0) return 0;
  const hay = text.toLowerCase();
  let hits = 0;
  for (const tok of qTokens) {
    if (hay.includes(tok)) hits++;
  }
  return hits / qTokens.length;
}
