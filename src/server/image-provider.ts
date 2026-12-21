import { ai } from './ai-client.ts';
import { getImageProviderStatus } from './model-registry.ts';
import { validatePublicUrl } from './security.ts';

export interface ImageGenerationResult {
  ok: boolean;
  dataBase64?: string;
  mimeType?: string;
  provider: string;
  model: string;
  error?: string;
  reason?: 'not_configured' | 'requires_paid_key' | 'provider_error';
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

function getImageAuthHeaders(): Record<string, string> {
  const token = process.env.IMAGE_PROVIDER_API_KEY?.trim() || process.env.HF_TOKEN?.trim() || '';
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function callHuggingFaceInference(params: {
  prompt: string;
  aspectRatio?: string;
  model: string;
  endpointOverride?: string;
  providerLabel: string;
}): Promise<ImageGenerationResult> {
  const token = process.env.IMAGE_PROVIDER_API_KEY?.trim() || process.env.HF_TOKEN?.trim() || '';
  const targetUrl =
    params.endpointOverride && /^https?:\/\//i.test(params.endpointOverride)
      ? params.endpointOverride
      : `https://router.huggingface.co/hf-inference/models/${encodeURIComponent(params.model).replace(/%2F/g, '/')}`;

  const dims = aspectToSize(params.aspectRatio);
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

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        provider: params.providerLabel,
        model: params.model,
        reason: 'provider_error',
        error: `Hugging Face Inference returned HTTP ${res.status}${errText ? `: ${errText.slice(0, 160)}` : ''}.`,
      };
    }

    const contentType = (res.headers.get('content-type') || 'image/png').split(';')[0].trim();
    if (contentType.startsWith('image/')) {
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 500) {
        return {
          ok: false,
          provider: params.providerLabel,
          model: params.model,
          reason: 'provider_error',
          error: 'Image provider returned an empty image payload.',
        };
      }
      return {
        ok: true,
        dataBase64: buf.toString('base64'),
        mimeType: contentType,
        provider: params.providerLabel,
        model: params.model,
      };
    }

    // Some HF wrappers return JSON containing base64 or URL
    const json = (await res.json()) as { image?: string; data?: Array<{ b64_json?: string; url?: string }> };
    const b64 = json.image || json.data?.[0]?.b64_json;
    if (b64) {
      return {
        ok: true,
        dataBase64: b64.replace(/^data:image\/[^;]+;base64,/, ''),
        mimeType: 'image/png',
        provider: params.providerLabel,
        model: params.model,
      };
    }
    return {
      ok: false,
      provider: params.providerLabel,
      model: params.model,
      reason: 'provider_error',
      error: 'Hugging Face endpoint did not return image bytes.',
    };
  } catch (err) {
    return {
      ok: false,
      provider: params.providerLabel,
      model: params.model,
      reason: 'provider_error',
      error: err instanceof Error ? err.message : 'Hugging Face request failed.',
    };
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
      return {
        ok: false,
        provider: params.providerLabel,
        model: params.model,
        reason: 'provider_error',
        error: `ComfyUI returned HTTP ${submitRes.status}.`,
      };
    }
    const { prompt_id: promptId } = (await submitRes.json()) as { prompt_id?: string };
    if (!promptId) {
      return {
        ok: false,
        provider: params.providerLabel,
        model: params.model,
        reason: 'provider_error',
        error: 'ComfyUI did not return a prompt_id.',
      };
    }

    // Poll /history/{promptId} up to ~75 seconds
    for (let attempt = 0; attempt < 30; attempt++) {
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
        return {
          ok: true,
          dataBase64: buf.toString('base64'),
          mimeType: (imgRes.headers.get('content-type') || 'image/png').split(';')[0],
          provider: params.providerLabel,
          model: params.model,
        };
      }
    }

    return {
      ok: false,
      provider: params.providerLabel,
      model: params.model,
      reason: 'provider_error',
      error: 'ComfyUI generation timed out waiting for output image.',
    };
  } catch (err) {
    return {
      ok: false,
      provider: params.providerLabel,
      model: params.model,
      reason: 'provider_error',
      error: err instanceof Error ? err.message : 'ComfyUI request failed.',
    };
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
      return {
        ok: false,
        provider: params.providerLabel,
        model: params.model,
        reason: 'provider_error',
        error: `Image API returned HTTP ${res.status}.`,
      };
    }
    const json = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
    const first = json.data?.[0];
    if (first?.b64_json) {
      return {
        ok: true,
        dataBase64: first.b64_json,
        mimeType: 'image/png',
        provider: params.providerLabel,
        model: params.model,
      };
    }
    if (first?.url) {
      const check = await validatePublicUrl(first.url);
      if (check.safe && check.url) {
        const imgRes = await fetch(check.url.toString(), { signal: AbortSignal.timeout(20_000) });
        if (imgRes.ok) {
          const buf = Buffer.from(await imgRes.arrayBuffer());
          return {
            ok: true,
            dataBase64: buf.toString('base64'),
            mimeType: (imgRes.headers.get('content-type') || 'image/png').split(';')[0],
            provider: params.providerLabel,
            model: params.model,
          };
        }
      }
    }
    return {
      ok: false,
      provider: params.providerLabel,
      model: params.model,
      reason: 'provider_error',
      error: 'Image API returned no image bytes.',
    };
  } catch (err) {
    return {
      ok: false,
      provider: params.providerLabel,
      model: params.model,
      reason: 'provider_error',
      error: err instanceof Error ? err.message : 'Compatible image API failed.',
    };
  }
}

/**
 * Provider-independent raster image generation.
 * Supports:
 *   - Hugging Face Inference Providers (FLUX.1 Schnell, SDXL, custom IMAGE_PROVIDER_MODEL)
 *   - External ComfyUI endpoints
 *   - OpenAI-compatible /v1/images/generations APIs
 *   - AUTOMATIC1111 / Forge / Diffusers SDAPI (/sdapi/v1/txt2img)
 *   - Explicitly authorized Gemini paid image model (ENABLE_PAID_IMAGE_MODELS=true ONLY)
 * Never activates paid cloud image models silently.
 */
export async function generateRasterImage(params: {
  prompt: string;
  aspectRatio?: string;
  transparent?: boolean;
}): Promise<ImageGenerationResult> {
  const status = getImageProviderStatus();
  if (!status.available) {
    return {
      ok: false,
      provider: status.provider,
      model: status.model,
      reason: 'not_configured',
      error: status.note,
    };
  }

  const localUrl = process.env.IMAGE_PROVIDER_URL?.trim();

  if (status.providerKind === 'huggingface') {
    return callHuggingFaceInference({
      prompt: params.prompt,
      aspectRatio: params.aspectRatio,
      model: status.model,
      endpointOverride: localUrl || undefined,
      providerLabel: status.provider,
    });
  }

  if (status.providerKind === 'comfyui' && localUrl) {
    return callComfyUi({
      baseUrl: localUrl,
      prompt: params.prompt,
      aspectRatio: params.aspectRatio,
      model: status.model,
      providerLabel: status.provider,
    });
  }

  if (status.providerKind === 'openai_compat' && localUrl) {
    return callOpenAiCompatImageApi({
      baseUrl: localUrl,
      prompt: params.prompt,
      aspectRatio: params.aspectRatio,
      model: status.model,
      providerLabel: status.provider,
    });
  }

  if (status.providerKind === 'sdapi' && localUrl) {
    try {
      const dims = aspectToSize(params.aspectRatio);
      const response = await fetch(`${localUrl.replace(/\/$/, '')}/sdapi/v1/txt2img`, {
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
        return {
          ok: false,
          provider: status.provider,
          model: status.model,
          reason: 'provider_error',
          error: `Image server returned HTTP ${response.status}.`,
        };
      }
      const data = (await response.json()) as { images?: string[] };
      const img = data.images?.[0];
      if (!img) {
        return {
          ok: false,
          provider: status.provider,
          model: status.model,
          reason: 'provider_error',
          error: 'Image server returned no image bytes.',
        };
      }
      return {
        ok: true,
        dataBase64: img.replace(/^data:image\/[^;]+;base64,/, ''),
        mimeType: 'image/png',
        provider: status.provider,
        model: status.model,
      };
    } catch (err) {
      return {
        ok: false,
        provider: status.provider,
        model: status.model,
        reason: 'provider_error',
        error: err instanceof Error ? err.message : 'Image provider request failed.',
      };
    }
  }

  // Explicitly authorized paid cloud image API
  try {
    const interaction = await ai.interactions.create({
      model: status.model || 'gemini-3.1-flash-lite-image',
      input: params.prompt,
      response_format: {
        type: 'image',
        aspect_ratio: (params.aspectRatio || '1:1') as '1:1' | '16:9' | '9:16' | '4:3' | '3:4',
      } as never,
      store: false,
    });
    const out = interaction.output_image;
    if (!out?.data) {
      return {
        ok: false,
        provider: status.provider,
        model: status.model || 'gemini-3.1-flash-lite-image',
        reason: 'provider_error',
        error: 'Cloud image provider did not return image output.',
      };
    }
    return {
      ok: true,
      dataBase64: out.data,
      mimeType: out.mime_type || 'image/png',
      provider: status.provider,
      model: status.model || 'gemini-3.1-flash-lite-image',
    };
  } catch (err) {
    return {
      ok: false,
      provider: status.provider,
      model: status.model || 'gemini-3.1-flash-lite-image',
      reason: 'provider_error',
      error: err instanceof Error ? err.message : 'Cloud image generation failed.',
    };
  }
}

export async function editRasterImage(params: {
  prompt: string;
  imageBase64: string;
  mimeType: string;
}): Promise<ImageGenerationResult> {
  const status = getImageProviderStatus();
  if (!status.available) {
    return {
      ok: false,
      provider: status.provider,
      model: status.model,
      reason: 'not_configured',
      error: status.note,
    };
  }

  const localUrl = process.env.IMAGE_PROVIDER_URL?.trim();
  if (status.providerKind === 'sdapi' && localUrl) {
    try {
      const response = await fetch(`${localUrl.replace(/\/$/, '')}/sdapi/v1/img2img`, {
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
        return {
          ok: false,
          provider: status.provider,
          model: status.model,
          reason: 'provider_error',
          error: `Image edit server returned HTTP ${response.status}.`,
        };
      }
      const data = (await response.json()) as { images?: string[] };
      const img = data.images?.[0];
      if (!img) {
        return {
          ok: false,
          provider: status.provider,
          model: status.model,
          reason: 'provider_error',
          error: 'Image edit server returned no image bytes.',
        };
      }
      return {
        ok: true,
        dataBase64: img.replace(/^data:image\/[^;]+;base64,/, ''),
        mimeType: 'image/png',
        provider: status.provider,
        model: status.model,
      };
    } catch (err) {
      return {
        ok: false,
        provider: status.provider,
        model: status.model,
        reason: 'provider_error',
        error: err instanceof Error ? err.message : 'Image editing failed.',
      };
    }
  }

  if (status.providerKind === 'gemini_paid') {
    try {
      const interaction = await ai.interactions.create({
        model: status.model || 'gemini-3.1-flash-lite-image',
        input: [
          { type: 'image', data: params.imageBase64, mime_type: params.mimeType },
          { type: 'text', text: params.prompt },
        ],
        response_format: { type: 'image' } as never,
        store: false,
      });
      const out = interaction.output_image;
      if (!out?.data) {
        return {
          ok: false,
          provider: status.provider,
          model: status.model || 'gemini-3.1-flash-lite-image',
          reason: 'provider_error',
          error: 'Cloud image edit provider did not return an edited image.',
        };
      }
      return {
        ok: true,
        dataBase64: out.data,
        mimeType: out.mime_type || 'image/png',
        provider: status.provider,
        model: status.model || 'gemini-3.1-flash-lite-image',
      };
    } catch (err) {
      return {
        ok: false,
        provider: status.provider,
        model: status.model || 'gemini-3.1-flash-lite-image',
        reason: 'provider_error',
        error: err instanceof Error ? err.message : 'Cloud image editing failed.',
      };
    }
  }

  // Providers without native img2img (e.g. HF FLUX.1-schnell text2img) fall back to prompt-based generation
  return generateRasterImage({ prompt: params.prompt, aspectRatio: '3:4' });
}
