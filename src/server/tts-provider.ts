import { audioAi } from './ai-client.ts';

const GEMINI_TTS_MODELS = [
  'gemini-3.8-flash-tts',
  'gemini-3.1-flash-tts-preview',
  'gemini-2.5-flash-preview-tts',
  'gemini-3.8-flash-lite-tts',
] as const;

// Per-model cooldown map so a 429/exhausted model is skipped immediately for 15 min
const modelCooldownUntil = new Map<string, number>();

export interface SynthesizeSpeechParams {
  text: string;
  voice?: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  language?: string;
  style?: string;
  speed?: number;
  pitch?: number;
  maxChars?: number;
}

export interface SynthesizeSpeechResult {
  ok: boolean;
  audioBase64?: string;
  mimeType?: string;
  provider?: string;
  error?: string;
}

export function getTtsProviderStatus() {
  const customUrl = process.env.TTS_PROVIDER_URL?.trim();
  if (customUrl) {
    return {
      available: true,
      provider: 'Custom Open-Source TTS (TTS_PROVIDER_URL)',
      model: process.env.TTS_PROVIDER_MODEL?.trim() || 'custom-tts',
    };
  }
  if (process.env.GEMINI_API_KEY) {
    return {
      available: true,
      provider: 'Gemini TTS (multi-model fallback)',
      model: GEMINI_TTS_MODELS[0],
    };
  }
  return {
    available: false,
    provider: 'None configured',
    model: 'none',
  };
}

function cleanSpeechText(raw: string, maxChars: number): string {
  return raw
    .replace(/[#*`_~>]/g, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxChars);
}

/**
 * Supports configurable self-hosted open-source TTS servers (Kokoro, Piper, XTTS, Coqui,
 * or OpenAI-compatible /v1/audio/speech endpoints) via TTS_PROVIDER_URL.
 */
async function tryCustomTtsProvider(params: {
  url: string;
  text: string;
  voice: string;
  language: string;
  style?: string;
  speed?: number;
  pitch?: number;
}): Promise<SynthesizeSpeechResult> {
  try {
    const endpoint = params.url.replace(/\/+$/, '');
    const apiKey = process.env.TTS_PROVIDER_API_KEY?.trim();
    const isOpenAiCompat = /\/audio\/speech$/i.test(endpoint);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const body = isOpenAiCompat
      ? {
          model: process.env.TTS_PROVIDER_MODEL?.trim() || 'tts-1',
          input: params.text,
          voice: params.voice.toLowerCase(),
          speed: params.speed ?? 1.0,
          response_format: 'mp3',
        }
      : {
          text: params.text,
          voice: params.voice,
          language: params.language,
          style: params.style,
          speed: params.speed ?? 1.0,
          pitch: params.pitch ?? 1.0,
        };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      return { ok: false, error: `TTS_PROVIDER_URL returned HTTP ${res.status}.` };
    }

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = (await res.json()) as {
        audioBase64?: string;
        audio?: string;
        mimeType?: string;
        mime_type?: string;
      };
      const b64 = json.audioBase64 || json.audio;
      if (!b64) return { ok: false, error: 'TTS_PROVIDER_URL returned empty JSON audio.' };
      return {
        ok: true,
        audioBase64: b64,
        mimeType: json.mimeType || json.mime_type || 'audio/wav',
        provider: process.env.TTS_PROVIDER_MODEL?.trim() || 'TTS_PROVIDER_URL',
      };
    }

    const arr = Buffer.from(await res.arrayBuffer());
    if (arr.length < 100) {
      return { ok: false, error: 'TTS_PROVIDER_URL returned insufficient audio bytes.' };
    }
    return {
      ok: true,
      audioBase64: arr.toString('base64'),
      mimeType: contentType.split(';')[0] || (isOpenAiCompat ? 'audio/mpeg' : 'audio/wav'),
      provider: process.env.TTS_PROVIDER_MODEL?.trim() || 'TTS_PROVIDER_URL',
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not reach TTS_PROVIDER_URL.',
    };
  }
}

async function callGeminiTtsModel(params: {
  model: string;
  text: string;
  voice: string;
  language: string;
  style?: string;
  includeStyleAnnotation: boolean;
}): Promise<SynthesizeSpeechResult> {
  const inputPart =
    params.includeStyleAnnotation && params.style
      ? [
          {
            type: 'text' as const,
            text: params.text,
            annotations: [{ type: 'speech_metadata' as const, style: params.style }],
          },
        ]
      : [{ type: 'text' as const, text: params.text }];

  const interaction = await audioAi.interactions.create({
    model: params.model,
    input: inputPart as never,
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [{ language: params.language, voice: params.voice }],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    return { ok: false, error: `${params.model} returned no audio bytes.` };
  }
  return {
    ok: true,
    audioBase64: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
    provider: params.model,
  };
}

function isQuotaOrUnavailableError(msg: string): boolean {
  return /\b(429|rate limit|quota|resource_exhausted|not found|404|unsupported|503|unavailable)\b/i.test(msg);
}

/**
 * Synthesizes real spoken audio bytes using:
 * 1) Optional self-hosted open-source TTS endpoint (TTS_PROVIDER_URL) if configured
 * 2) Gemini TTS multi-model cascade (skips models currently in 429 cooldown)
 */
export async function synthesizeSpeech(params: SynthesizeSpeechParams): Promise<SynthesizeSpeechResult> {
  const cleanText = cleanSpeechText(params.text, params.maxChars ?? 1200);
  if (!cleanText) return { ok: false, error: 'Empty message text.' };

  const voice = params.voice || 'Kore';
  const language = params.language || 'en-US';
  const customUrl = process.env.TTS_PROVIDER_URL?.trim();

  if (customUrl) {
    const customRes = await tryCustomTtsProvider({
      url: customUrl,
      text: cleanText,
      voice,
      language,
      style: params.style,
      speed: params.speed,
      pitch: params.pitch,
    });
    if (customRes.ok && customRes.audioBase64) return customRes;
    console.warn('Custom TTS_PROVIDER_URL failed, falling back to Gemini TTS:', customRes.error);
  }

  if (!process.env.GEMINI_API_KEY) {
    return {
      ok: false,
      error: 'No TTS provider configured. Set GEMINI_API_KEY or TTS_PROVIDER_URL.',
    };
  }

  const now = Date.now();
  const errors: string[] = [];

  for (const model of GEMINI_TTS_MODELS) {
    const cooldown = modelCooldownUntil.get(model);
    if (cooldown && cooldown > now) {
      errors.push(`${model}: cooldown active`);
      continue;
    }

    try {
      const res = await callGeminiTtsModel({
        model,
        text: cleanText,
        voice,
        language,
        style: params.style,
        includeStyleAnnotation: true,
      });
      if (res.ok && res.audioBase64) return res;
      errors.push(`${model}: ${res.error || 'empty audio'}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Some preview TTS models reject speech_metadata annotations — retry plain text once
      if (/annotation|speech_metadata|invalid argument/i.test(msg)) {
        try {
          const retryRes = await callGeminiTtsModel({
            model,
            text: cleanText,
            voice,
            language,
            includeStyleAnnotation: false,
          });
          if (retryRes.ok && retryRes.audioBase64) return retryRes;
        } catch (retryErr) {
          const rMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
          if (isQuotaOrUnavailableError(rMsg)) {
            modelCooldownUntil.set(model, Date.now() + 15 * 60 * 1000);
          }
          errors.push(`${model}: ${rMsg.slice(0, 140)}`);
          continue;
        }
      }
      if (isQuotaOrUnavailableError(msg)) {
        modelCooldownUntil.set(model, Date.now() + 15 * 60 * 1000);
      }
      errors.push(`${model}: ${msg.slice(0, 140)}`);
    }
  }

  return {
    ok: false,
    error: `All configured TTS models are temporarily busy or quota-limited. (${errors[0] || 'try again shortly'})`,
  };
}
