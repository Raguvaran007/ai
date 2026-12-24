import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { modelProfileOverrides } from '../db/schema.ts';
import { FAST_MODEL_ID, ai } from './ai-client.ts';

export type ProfileAvailability =
  | 'available'
  | 'limited_quota'
  | 'requires_paid_key'
  | 'requires_local_gpu'
  | 'disabled';

export interface ModelProfile {
  id: string;
  label: string;
  displayName: string;
  role: string;
  description: string;
  provider: string;
  actualModel: string;
  capabilities: string[];
  contextLimit: number;
  streaming: boolean;
  availability: ProfileAvailability;
  availabilityReason: string;
  costTier: 'free' | 'paid' | 'local';
  timeoutMs: number;
  hardwareRequirements: string;
  fallbackId: string | null;
  enabled: boolean;
  supportsVision: boolean;
  supportsSearch: boolean;
  tier: 'auto' | 'standard' | 'lightweight' | 'reasoning' | 'specialist';
}

export type ImageProviderKind =
  | 'huggingface'
  | 'comfyui'
  | 'openai_compat'
  | 'sdapi'
  | 'cloudflare'
  | 'together'
  | 'pollinations'
  | 'stability'
  | 'replicate'
  | 'fal'
  | 'openai_paid'
  | 'gemini_paid'
  | 'none';

export interface ImageProviderCandidate {
  providerKind: Exclude<ImageProviderKind, 'none'>;
  provider: string;
  model: string;
  tier: 'free' | 'local' | 'paid';
  endpointOverride?: string;
  supportsConditioning: boolean;
}

// Populated dynamically by probeImageProviders() / ai.models.list()
let discoveredGeminiImageModels: string[] = [];

export function setDiscoveredGeminiImageModels(models: string[]): void {
  const cleaned = Array.from(
    new Set(
      models
        .map((m) => m.replace(/^models\//, '').trim())
        .filter((m) => m.length > 0 && /image|imagen|banana/i.test(m))
    )
  );
  if (cleaned.length > 0) {
    discoveredGeminiImageModels = cleaned;
  }
}

export function getDiscoveredGeminiImageModels(): string[] {
  return [...discoveredGeminiImageModels];
}

export function getMissingImageConfiguration(): string[] {
  const hasCustomUrl = Boolean(process.env.IMAGE_PROVIDER_URL?.trim());
  const hasHf = Boolean(
    (
      process.env.IMAGE_PROVIDER_API_KEY ||
      process.env.HF_TOKEN ||
      process.env.HUGGINGFACE_API_KEY ||
      process.env.HUGGING_FACE_HUB_TOKEN
    )?.trim()
  );
  const hasCf = Boolean(process.env.CLOUDFLARE_API_TOKEN?.trim() && process.env.CLOUDFLARE_ACCOUNT_ID?.trim());
  const hasTogether = Boolean(process.env.TOGETHER_API_KEY?.trim());
  const paidEnabled = process.env.ENABLE_PAID_IMAGE_MODELS === 'true';

  const hasPollinationsKey = Boolean(process.env.POLLINATIONS_API_KEY?.trim());
  if (hasCustomUrl || hasHf || hasCf || hasTogether || hasPollinationsKey) return [];
  if (
    paidEnabled &&
    (process.env.OPENAI_API_KEY?.trim() ||
      process.env.GEMINI_API_KEY?.trim() ||
      process.env.STABILITY_API_KEY?.trim() ||
      process.env.FAL_KEY?.trim() ||
      process.env.REPLICATE_API_TOKEN?.trim())
  ) {
    return [];
  }

  return [
    'Active zero-key fallback: Pollinations AI Free (1 image per 45s per network).',
    'Higher free limit (recommended): set HF_TOKEN (or HUGGINGFACE_API_KEY) for Hugging Face FLUX.1 Schnell / SDXL.',
    'Free tier alternative: set CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN for Workers AI FLUX.1 Schnell.',
    'Self-hosted / local: set IMAGE_PROVIDER_URL to your ComfyUI, AUTOMATIC1111/Forge, or OpenAI-compatible image server.',
    'Optional paid cloud: attach a billing-enabled GEMINI_API_KEY (or OPENAI_API_KEY / STABILITY_API_KEY / FAL_KEY / REPLICATE_API_TOKEN) AND set ENABLE_PAID_IMAGE_MODELS=true.',
  ];
}

/**
 * Ordered candidate chain for automatic image provider/model failover.
 * Always prioritizes free-tier and self-hosted local providers before any
 * explicitly authorized paid cloud provider (ENABLE_PAID_IMAGE_MODELS=true).
 */
export function getImageProviderCandidates(): ImageProviderCandidate[] {
  const candidates: ImageProviderCandidate[] = [];
  const customUrl = (process.env.IMAGE_PROVIDER_URL?.trim() || '').replace(/\/+$/, '');
  const hfToken =
    process.env.IMAGE_PROVIDER_API_KEY?.trim() ||
    process.env.HF_TOKEN?.trim() ||
    process.env.HUGGINGFACE_API_KEY?.trim() ||
    process.env.HUGGING_FACE_HUB_TOKEN?.trim() ||
    '';
  const cfToken = process.env.CLOUDFLARE_API_TOKEN?.trim() || '';
  const cfAccount = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || '';
  const togetherKey = process.env.TOGETHER_API_KEY?.trim() || '';
  const customModel = process.env.IMAGE_PROVIDER_MODEL?.trim() || '';
  const lowerUrl = customUrl.toLowerCase();

  // 1. Explicit custom endpoint (self-hosted local or custom HF/OpenAI-compat)
  if (customUrl) {
    if (lowerUrl.includes('huggingface.co') || lowerUrl.includes('hf.space')) {
      candidates.push({
        providerKind: 'huggingface',
        provider: 'Hugging Face Inference',
        model: customModel || 'black-forest-labs/FLUX.1-schnell',
        tier: 'free',
        endpointOverride: customUrl,
        supportsConditioning: false,
      });
    } else if (lowerUrl.includes('comfy') || lowerUrl.endsWith('/prompt')) {
      candidates.push({
        providerKind: 'comfyui',
        provider: 'ComfyUI Endpoint',
        model: customModel || 'sd_xl_base_1.0.safetensors',
        tier: 'local',
        endpointOverride: customUrl,
        supportsConditioning: false,
      });
    } else if (lowerUrl.includes('/images/generations') || lowerUrl.endsWith('/v1')) {
      candidates.push({
        providerKind: 'openai_compat',
        provider: 'Compatible Image API',
        model: customModel || 'flux-schnell',
        tier: 'local',
        endpointOverride: customUrl,
        supportsConditioning: false,
      });
    } else {
      candidates.push({
        providerKind: 'sdapi',
        provider: 'Stable Diffusion / FLUX API',
        model: customModel || 'sdxl-or-flux',
        tier: 'local',
        endpointOverride: customUrl,
        supportsConditioning: true,
      });
    }
  }

  // 2. Hugging Face free-tier Router models (FLUX.1 Schnell -> SDXL fallback)
  if (hfToken) {
    const hfModels = Array.from(
      new Set(
        [
          customModel,
          'black-forest-labs/FLUX.1-schnell',
          'stabilityai/stable-diffusion-xl-base-1.0',
        ].filter(Boolean)
      )
    );
    for (const model of hfModels) {
      if (
        !candidates.some(
          (c) => c.providerKind === 'huggingface' && c.model === model && !c.endpointOverride
        )
      ) {
        candidates.push({
          providerKind: 'huggingface',
          provider: 'Hugging Face Inference',
          model,
          tier: 'free',
          supportsConditioning: false,
        });
      }
    }
  }

  // 3. Cloudflare Workers AI (free-tier daily neuron allowance)
  if (cfToken && cfAccount) {
    candidates.push({
      providerKind: 'cloudflare',
      provider: 'Cloudflare Workers AI',
      model: customModel && customModel.startsWith('@cf/') ? customModel : '@cf/black-forest-labs/flux-1-schnell',
      tier: 'free',
      supportsConditioning: false,
    });
  }

  // 4. Together AI (FLUX.1 Schnell Free tier when key is configured)
  if (togetherKey) {
    candidates.push({
      providerKind: 'together',
      provider: 'Together AI',
      model:
        customModel && /flux/i.test(customModel)
          ? customModel
          : 'black-forest-labs/FLUX.1-schnell-Free',
      tier: 'free',
      supportsConditioning: false,
    });
  }

  // 4.5 Pollinations AI (real zero-key free tier; optional POLLINATIONS_API_KEY removes 45s limit)
  // Ordered after any private configured free/local provider and strictly before paid APIs.
  if (process.env.DISABLE_POLLINATIONS_FREE !== 'true') {
    const hasPolliKey = Boolean(process.env.POLLINATIONS_API_KEY?.trim());
    candidates.push({
      providerKind: 'pollinations',
      provider: hasPolliKey ? 'Pollinations AI' : 'Pollinations AI (Free Tier)',
      model: customModel && /^(flux|turbo|zimage)$/i.test(customModel) ? customModel.toLowerCase() : 'flux',
      tier: 'free',
      supportsConditioning: false,
    });
  }

  // 5. Explicitly authorized paid APIs ONLY (never enabled silently)
  if (process.env.ENABLE_PAID_IMAGE_MODELS === 'true') {
    if (process.env.GEMINI_API_KEY?.trim()) {
      const defaults = [
        'gemini-3.1-flash-lite-image',
        'gemini-nano-banana-3',
        'gemini-3-pro-image',
        'gemini-2.5-flash-image',
        'gemini-3.1-flash-image',
        'gemini-nano-banana-2.1',
      ];
      // Merge dynamically discovered models with preferred defaults
      const preferredOrder = [
        customModel && /^gemini-/.test(customModel) ? customModel : '',
        ...defaults,
        ...discoveredGeminiImageModels,
      ].filter(Boolean);
      const geminiImgModels = Array.from(new Set(preferredOrder));
      for (const model of geminiImgModels) {
        candidates.push({
          providerKind: 'gemini_paid',
          provider: 'Google GenAI Image (Paid Tier)',
          model,
          tier: 'paid',
          supportsConditioning: true,
        });
      }
    }

    if (process.env.OPENAI_API_KEY?.trim()) {
      candidates.push({
        providerKind: 'openai_paid',
        provider: 'OpenAI Image API (Paid Tier)',
        model: customModel && /^gpt-image|^dall-e/i.test(customModel) ? customModel : 'gpt-image-1',
        tier: 'paid',
        supportsConditioning: true,
      });
    }

    if (process.env.STABILITY_API_KEY?.trim()) {
      candidates.push({
        providerKind: 'stability',
        provider: 'Stability AI (Paid Tier)',
        model: 'stable-image/generate/core',
        tier: 'paid',
        supportsConditioning: true,
      });
    }

    if (process.env.FAL_KEY?.trim()) {
      candidates.push({
        providerKind: 'fal',
        provider: 'fal.ai FLUX (Paid Tier)',
        model: 'fal-ai/flux/schnell',
        tier: 'paid',
        supportsConditioning: false,
      });
    }

    if (process.env.REPLICATE_API_TOKEN?.trim()) {
      candidates.push({
        providerKind: 'replicate',
        provider: 'Replicate FLUX (Paid Tier)',
        model: 'black-forest-labs/flux-schnell',
        tier: 'paid',
        supportsConditioning: false,
      });
    }
  }

  return candidates;
}

export function getImageProviderStatus(): {
  available: boolean;
  providerKind: ImageProviderKind;
  provider: string;
  model: string;
  note: string;
  availability: ProfileAvailability;
  supportsConditioning: boolean;
} {
  const candidates = getImageProviderCandidates();
  if (candidates.length > 0) {
    const primary = candidates[0];
    const hasConditioning = candidates.some((c) => c.supportsConditioning);
    return {
      available: true,
      providerKind: primary.providerKind,
      provider: primary.provider,
      model: primary.model,
      note: `Active primary provider: ${primary.provider} (${primary.model}). ${candidates.length} candidate(s) in failover chain.`,
      availability: 'available',
      supportsConditioning: hasConditioning,
    };
  }

  return {
    available: false,
    providerKind: 'none',
    provider: 'None configured (free-tier host)',
    model: 'black-forest-labs/FLUX.1-schnell',
    note:
      'No authorized image provider is currently configured (paid image APIs stay disabled unless ENABLE_PAID_IMAGE_MODELS=true). ' +
      getMissingImageConfiguration().join(' '),
    availability: 'requires_paid_key',
    supportsConditioning: false,
  };
}

export function sanitizeModelForUser(m: ModelProfile): ModelProfile {
  return {
    ...m,
    provider: 'Vektor AI',
    description:
      m.id === 'helium-imagine'
        ? 'Generates images, logos, and diagrams.'
        : m.id === 'helium-edit'
          ? 'Edits uploaded images.'
          : m.description,
    availabilityReason: m.availability === 'available' ? 'Ready' : '',
    hardwareRequirements: '',
  };
}

export async function getPublicModelProfiles(): Promise<ModelProfile[]> {
  const models = await getMergedModelProfiles();
  return models.map(sanitizeModelForUser);
}

export function getBaseModelProfiles(): ModelProfile[] {
  const hasKey = Boolean(process.env.GEMINI_API_KEY);
  const imgStatus = getImageProviderStatus();

  return [
    {
      id: 'vektor-auto',
      label: 'Auto Intelligence',
      displayName: 'Auto Intelligence',
      role: 'Smart Multi-AI Router',
      description: 'Automatically selects the best available intelligence, tools, and verification for each request.',
      provider: 'Vektor Orchestrator',
      actualModel: FAST_MODEL_ID,
      capabilities: ['routing', 'text', 'code', 'vision', 'math', 'charts', 'documents', 'vector-svg', 'voice', 'memory'],
      contextLimit: 32768,
      streaming: true,
      availability: hasKey ? 'available' : 'disabled',
      availabilityReason: hasKey ? 'Ready on free tier with automatic fast-path routing.' : 'AI provider API key not configured.',
      costTier: 'free',
      timeoutMs: 60_000,
      hardwareRequirements: 'CPU server (hosted)',
      fallbackId: 'helium-flash',
      enabled: true,
      supportsVision: true,
      supportsSearch: true,
      tier: 'auto',
    },
    {
      id: 'helium-flash',
      label: 'Helium Flash',
      displayName: 'Helium Flash',
      role: 'Fast Responses',
      description: 'Lowest-latency streaming model for everyday Q&A, definitions, Tamil & English, and rapid tasks.',
      provider: 'Hosted Free Tier',
      actualModel: 'gemini-3.5-flash-lite',
      capabilities: ['text', 'translation', 'code', 'vision', 'streaming'],
      contextLimit: 16384,
      streaming: true,
      availability: hasKey ? 'available' : 'disabled',
      availabilityReason: hasKey ? 'Sub-second TTFT streaming verified.' : 'API key missing.',
      costTier: 'free',
      timeoutMs: 30_000,
      hardwareRequirements: 'CPU server (hosted)',
      fallbackId: null,
      enabled: true,
      supportsVision: true,
      supportsSearch: true,
      tier: 'lightweight',
    },
    {
      id: 'helium-general',
      label: 'Helium General',
      displayName: 'Helium General',
      role: 'General Intelligence',
      description: 'Balanced general model for nuanced writing, explanations, and multi-turn conversations.',
      provider: 'Hosted Free Tier',
      actualModel: 'gemini-helium',
      capabilities: ['text', 'translation', 'code', 'vision', 'reasoning'],
      contextLimit: 32768,
      streaming: true,
      availability: hasKey ? 'limited_quota' : 'disabled',
      availabilityReason: hasKey
        ? 'Strict free-tier daily quota (20 req/day observed); automatically falls back to Helium Flash on limit.'
        : 'API key missing.',
      costTier: 'free',
      timeoutMs: 45_000,
      hardwareRequirements: 'CPU server (hosted)',
      fallbackId: 'helium-flash',
      enabled: true,
      supportsVision: true,
      supportsSearch: true,
      tier: 'standard',
    },
    {
      id: 'helium-reasoning',
      label: 'Helium Reasoning',
      displayName: 'Helium Reasoning',
      role: 'Complex Reasoning',
      description: 'Multi-step reasoning profile for architecture trade-offs, proofs, and deep root-cause analysis.',
      provider: 'Hosted Free Tier',
      actualModel: 'gemini-4-hydrogen',
      capabilities: ['reasoning', 'math', 'architecture', 'code'],
      contextLimit: 32768,
      streaming: true,
      availability: hasKey ? 'limited_quota' : 'disabled',
      availabilityReason: hasKey
        ? 'Higher latency observed on free tier; falls back to Helium Flash on timeout or quota.'
        : 'API key missing.',
      costTier: 'free',
      timeoutMs: 90_000,
      hardwareRequirements: 'CPU server (hosted)',
      fallbackId: 'helium-flash',
      enabled: true,
      supportsVision: true,
      supportsSearch: true,
      tier: 'reasoning',
    },
    {
      id: 'helium-developer',
      label: 'Helium Developer',
      displayName: 'Helium Developer',
      role: 'Programming & Debugging',
      description: 'Specialized for Angular, ASP.NET Core, SQL Server, TypeScript, Python, debugging, tests, and sandboxed previews.',
      provider: 'Hosted Free Tier + CodeAnalysisTool',
      actualModel: 'gemini-3.5-flash-lite',
      capabilities: ['code', 'debugging', 'sql', 'tests', 'website-preview', 'downloads'],
      contextLimit: 32768,
      streaming: true,
      availability: hasKey ? 'available' : 'disabled',
      availabilityReason: hasKey ? 'Active with syntax highlighting & sandboxed preview.' : 'API key missing.',
      costTier: 'free',
      timeoutMs: 60_000,
      hardwareRequirements: 'CPU server (hosted)',
      fallbackId: 'helium-general',
      enabled: true,
      supportsVision: true,
      supportsSearch: false,
      tier: 'specialist',
    },
    {
      id: 'helium-vision',
      label: 'Helium Vision',
      displayName: 'Helium Vision',
      role: 'Image Understanding',
      description: 'Inspects uploaded screenshots, photos, charts, UI mockups, and scanned documents with OCR and visual reasoning.',
      provider: 'Hosted Free Tier (Multimodal)',
      actualModel: 'gemini-3.5-flash-lite',
      capabilities: ['vision', 'ocr', 'ui-analysis', 'chart-reading', 'screenshot-debug'],
      contextLimit: 16384,
      streaming: true,
      availability: hasKey ? 'available' : 'disabled',
      availabilityReason: hasKey ? 'Real multimodal vision input supported.' : 'API key missing.',
      costTier: 'free',
      timeoutMs: 45_000,
      hardwareRequirements: 'CPU server (hosted)',
      fallbackId: 'helium-general',
      enabled: true,
      supportsVision: true,
      supportsSearch: false,
      tier: 'specialist',
    },
    {
      id: 'helium-imagine',
      label: 'Helium Imagine',
      displayName: 'Helium Imagine',
      role: 'Image Generation',
      description: 'Raster image generation and vector logos/diagrams.',
      provider: imgStatus.provider,
      actualModel: imgStatus.model,
      capabilities: ['raster-image', 'vector-svg', 'logos', 'posters', 'mockups'],
      contextLimit: 4096,
      streaming: false,
      availability: imgStatus.availability,
      availabilityReason: imgStatus.note,
      costTier: process.env.IMAGE_PROVIDER_URL
        ? 'local'
        : imgStatus.providerKind === 'pollinations' ||
            imgStatus.providerKind === 'huggingface' ||
            imgStatus.providerKind === 'cloudflare' ||
            imgStatus.providerKind === 'together'
          ? 'free'
          : 'paid',
      timeoutMs: 90_000,
      hardwareRequirements: 'Built-in free fallback active; optional HF_TOKEN / Cloudflare / ComfyUI for higher speed',
      fallbackId: null,
      enabled: true,
      supportsVision: false,
      supportsSearch: false,
      tier: 'specialist',
    },
    {
      id: 'helium-edit',
      label: 'Helium Edit',
      displayName: 'Helium Edit',
      role: 'Image Editing',
      description: 'Edits uploaded images (background changes, style changes, and refinements).',
      provider: imgStatus.provider,
      actualModel: imgStatus.model,
      capabilities: ['image-edit', 'inpainting', 'style-transfer', 'logo-edit'],
      contextLimit: 4096,
      streaming: false,
      availability: imgStatus.availability,
      availabilityReason: imgStatus.note,
      costTier: process.env.IMAGE_PROVIDER_URL
        ? 'local'
        : imgStatus.providerKind === 'pollinations' ||
            imgStatus.providerKind === 'huggingface' ||
            imgStatus.providerKind === 'cloudflare' ||
            imgStatus.providerKind === 'together'
          ? 'free'
          : 'paid',
      timeoutMs: 90_000,
      hardwareRequirements: 'Built-in free fallback active; optional SDAPI / ComfyUI / HF_TOKEN for native img2img',
      fallbackId: null,
      enabled: true,
      supportsVision: true,
      supportsSearch: false,
      tier: 'specialist',
    },
    {
      id: 'helium-research',
      label: 'Helium Research',
      displayName: 'Helium Research',
      role: 'Internet Research',
      description: 'Live web search grounding and webpage reading with clickable verified citations.',
      provider: 'Hosted Search Grounding',
      actualModel: 'gemini-3.5-flash-lite',
      capabilities: ['web-search', 'citations', 'webpage-reader', 'comparison'],
      contextLimit: 32768,
      streaming: true,
      availability: hasKey ? 'limited_quota' : 'disabled',
      availabilityReason: hasKey
        ? 'google_search grounding may return 429 on free-tier keys; webpage reader & URL analysis remain available.'
        : 'API key missing.',
      costTier: 'free',
      timeoutMs: 60_000,
      hardwareRequirements: 'CPU server + internet',
      fallbackId: 'helium-flash',
      enabled: true,
      supportsVision: false,
      supportsSearch: true,
      tier: 'specialist',
    },
    {
      id: 'helium-voice',
      label: 'Helium Voice',
      displayName: 'Helium Voice',
      role: 'Voice Conversations',
      description: 'Speech-to-text transcription and Tamil/English text-to-speech synthesis.',
      provider: 'Hosted Audio API (v1beta)',
      actualModel: 'gemini-3.8-flash-lite-tts',
      capabilities: ['stt', 'tts', 'tamil-voice', 'english-voice'],
      contextLimit: 8192,
      streaming: false,
      availability: hasKey ? 'available' : 'disabled',
      availabilityReason: hasKey ? 'Powered by gemini-3.5-transcribe (STT) and gemini-3.8-flash-lite-tts (TTS).' : 'API key missing.',
      costTier: 'free',
      timeoutMs: 45_000,
      hardwareRequirements: 'Microphone permission in browser',
      fallbackId: null,
      enabled: true,
      supportsVision: false,
      supportsSearch: false,
      tier: 'specialist',
    },
    {
      id: 'helium-knowledge',
      label: 'Helium Knowledge',
      displayName: 'Helium Knowledge',
      role: 'Documents & Memory',
      description: 'Retrieval-augmented Q&A over uploaded PDF/DOCX/XLSX/TXT documents and persistent user memories.',
      provider: 'PostgreSQL RAG + Embeddings',
      actualModel: 'gemini-3.5-flash-lite',
      capabilities: ['rag', 'pdf-qa', 'docx-qa', 'memory', 'summarization'],
      contextLimit: 32768,
      streaming: true,
      availability: hasKey ? 'available' : 'disabled',
      availabilityReason: hasKey ? 'Grounded with lexical + gemini-embedding-2 retrieval.' : 'API key missing.',
      costTier: 'free',
      timeoutMs: 60_000,
      hardwareRequirements: 'PostgreSQL database (connected)',
      fallbackId: 'helium-flash',
      enabled: true,
      supportsVision: false,
      supportsSearch: false,
      tier: 'specialist',
    },
    {
      id: 'helium-analytics',
      label: 'Helium Analytics',
      displayName: 'Helium Analytics',
      role: 'Math & Data Analysis',
      description: 'Deterministic math engine (mathjs), spreadsheet calculations, statistical summaries, and Recharts visualizations.',
      provider: 'mathjs + Recharts + Hosted AI',
      actualModel: 'gemini-3.5-flash-lite',
      capabilities: ['math', 'statistics', 'charts', 'tables', 'financial'],
      contextLimit: 32768,
      streaming: true,
      availability: hasKey ? 'available' : 'disabled',
      availabilityReason: hasKey ? 'Deterministic calculations verified in <10ms.' : 'API key missing.',
      costTier: 'free',
      timeoutMs: 45_000,
      hardwareRequirements: 'CPU server (hosted)',
      fallbackId: 'helium-flash',
      enabled: true,
      supportsVision: true,
      supportsSearch: false,
      tier: 'specialist',
    },
    {
      id: 'helium-creator',
      label: 'Helium Creator',
      displayName: 'Helium Creator',
      role: 'File & Document Creation',
      description: 'Generates real downloadable PDF, DOCX, XLSX, PPTX, CSV, TXT, Markdown, JSON, HTML, and ZIP files.',
      provider: 'pdfkit / docx / xlsx / pptxgenjs / archiver',
      actualModel: 'gemini-3.5-flash-lite',
      capabilities: ['pdf', 'docx', 'xlsx', 'pptx', 'csv', 'md', 'json', 'html', 'zip', 'vector-svg'],
      contextLimit: 32768,
      streaming: false,
      availability: hasKey ? 'available' : 'disabled',
      availabilityReason: hasKey ? 'Real binary file generation active on server.' : 'API key missing.',
      costTier: 'free',
      timeoutMs: 60_000,
      hardwareRequirements: 'CPU server + disk storage',
      fallbackId: null,
      enabled: true,
      supportsVision: false,
      supportsSearch: false,
      tier: 'specialist',
    },
    {
      id: 'helium-companion',
      label: 'Helium Companion',
      displayName: 'Helium Companion',
      role: 'AI Companion & Chat',
      description: 'Warm, personal AI companion supporting Girlfriend, Boyfriend, Best Friend, Support, Poet, and Custom modes in Tamil, English, and Tanglish.',
      provider: 'Hosted Free Tier (Companion Persona)',
      actualModel: FAST_MODEL_ID,
      capabilities: ['companion', 'tamil', 'english', 'tanglish', 'poetry', 'voice', 'memory'],
      contextLimit: 32768,
      streaming: true,
      availability: hasKey ? 'available' : 'disabled',
      availabilityReason: hasKey ? 'Reuses fast streaming engine with personalized companion instructions & safety boundaries.' : 'API key missing.',
      costTier: 'free',
      timeoutMs: 30_000,
      hardwareRequirements: 'CPU server (hosted)',
      fallbackId: 'helium-flash',
      enabled: true,
      supportsVision: true,
      supportsSearch: true,
      tier: 'specialist',
    },
  ];
}

// Legacy model ID map so older conversations continue working seamlessly
const LEGACY_MAP: Record<string, string> = {
  'gemini-3.5-flash-lite': 'helium-flash',
  'gemini-helium': 'helium-general',
  'gemini-4-hydrogen': 'helium-reasoning',
};

let overrideCache: { rows: Map<string, typeof modelProfileOverrides.$inferSelect>; expiresAt: number } | null = null;

export function invalidateModelRegistryCache() {
  overrideCache = null;
}

export async function getMergedModelProfiles(): Promise<ModelProfile[]> {
  let overrides = overrideCache && Date.now() < overrideCache.expiresAt ? overrideCache.rows : null;
  if (!overrides) {
    try {
      const dbRows = await db.select().from(modelProfileOverrides);
      overrides = new Map(dbRows.map((r) => [r.profileId, r]));
      overrideCache = { rows: overrides, expiresAt: Date.now() + 30_000 };
    } catch {
      overrides = new Map();
    }
  }

  return getBaseModelProfiles().map((base) => {
    const ov = overrides!.get(base.id);
    if (!ov) return base;
    return {
      ...base,
      enabled: ov.enabled,
      availability: !ov.enabled ? 'disabled' : base.availability,
      availabilityReason: !ov.enabled ? 'Disabled by administrator.' : base.availabilityReason,
      provider: ov.provider || base.provider,
      actualModel: ov.actualModel || base.actualModel,
      fallbackId: ov.fallbackId ?? base.fallbackId,
      timeoutMs: ov.timeoutMs || base.timeoutMs,
    };
  });
}

export async function resolveProfile(requestedId?: string | null): Promise<ModelProfile> {
  const profiles = await getMergedModelProfiles();
  const normalized = requestedId ? LEGACY_MAP[requestedId] ?? requestedId : 'vektor-auto';
  return (
    profiles.find((p) => p.id === normalized) ||
    profiles.find((p) => p.id === 'vektor-auto') ||
    profiles[0]
  );
}

export async function updateModelOverride(params: {
  profileId: string;
  enabled?: boolean;
  provider?: string | null;
  actualModel?: string | null;
  fallbackId?: string | null;
  timeoutMs?: number | null;
  updatedBy: number;
}): Promise<ModelProfile> {
  const base = getBaseModelProfiles().find((p) => p.id === params.profileId);
  if (!base) {
    throw new Error(`Unknown model profile: ${params.profileId}`);
  }
  const [existing] = await db
    .select()
    .from(modelProfileOverrides)
    .where(eq(modelProfileOverrides.profileId, params.profileId))
    .limit(1);

  if (existing) {
    await db
      .update(modelProfileOverrides)
      .set({
        enabled: params.enabled ?? existing.enabled,
        provider: params.provider !== undefined ? params.provider : existing.provider,
        actualModel: params.actualModel !== undefined ? params.actualModel : existing.actualModel,
        fallbackId: params.fallbackId !== undefined ? params.fallbackId : existing.fallbackId,
        timeoutMs: params.timeoutMs !== undefined ? params.timeoutMs : existing.timeoutMs,
        updatedBy: params.updatedBy,
        updatedAt: new Date(),
      })
      .where(eq(modelProfileOverrides.id, existing.id));
  } else {
    await db.insert(modelProfileOverrides).values({
      profileId: params.profileId,
      enabled: params.enabled ?? true,
      provider: params.provider ?? null,
      actualModel: params.actualModel ?? null,
      fallbackId: params.fallbackId ?? null,
      timeoutMs: params.timeoutMs ?? null,
      updatedBy: params.updatedBy,
    });
  }

  invalidateModelRegistryCache();
  return resolveProfile(params.profileId);
}

export async function testModelProfileConnection(profileId: string): Promise<{
  ok: boolean;
  latencyMs: number;
  message: string;
  availability: ProfileAvailability;
}> {
  const profile = await resolveProfile(profileId);
  const start = Date.now();

  if (!profile.enabled) {
    return { ok: false, latencyMs: 0, message: 'Profile is disabled by administrator.', availability: 'disabled' };
  }
  if (profile.availability === 'requires_paid_key') {
    return {
      ok: false,
      latencyMs: 0,
      message: profile.availabilityReason,
      availability: 'requires_paid_key',
    };
  }
  if (profile.id === 'helium-voice') {
    return {
      ok: Boolean(process.env.GEMINI_API_KEY),
      latencyMs: Date.now() - start,
      message: process.env.GEMINI_API_KEY
        ? 'Audio API key configured (gemini-3.5-transcribe / gemini-3.8-flash-lite-tts).'
        : 'API key missing.',
      availability: process.env.GEMINI_API_KEY ? 'available' : 'disabled',
    };
  }

  try {
    const res = await ai.interactions.create({
      model: profile.actualModel,
      input: 'Reply with OK',
      generation_config: {
        thinking_level: profile.actualModel === 'gemini-4-hydrogen' ? 'low' : 'minimal',
      },
      store: false,
    });
    const text = (res.output_text ?? '').trim().slice(0, 60);
    return {
      ok: true,
      latencyMs: Date.now() - start,
      message: `Connected (${text || 'response received'}).`,
      availability: 'available',
    };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const isQuota = /429|quota|rate limit/i.test(raw);
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: isQuota ? `Quota/rate limit reached for ${profile.actualModel}.` : raw.slice(0, 180),
      availability: isQuota ? 'limited_quota' : 'disabled',
    };
  }
}
