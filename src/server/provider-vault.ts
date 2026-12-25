import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { refreshGeminiClients } from './ai-client.ts';
import { validatePublicUrl } from './security.ts';
import { getImageProviderCandidates, getImageProviderStatus } from './model-registry.ts';
import { probeOllamaStatus } from './external-providers.ts';
import {
  getCredentialFormatHint,
  getCredentialKindForKeyName,
  getValidCloudflareImageCreds,
  getValidEnvSecret,
  getValidTogetherApiKey,
  isPlausibleCredentialValue,
} from './credential-check.ts';

export const SUPPORTED_PROVIDER_KEYS = [
  'GEMINI_API_KEY',
  'HF_TOKEN',
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_API_TOKEN',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'DEEPSEEK_API_KEY',
  'QWEN_API_KEY',
  'GROQ_API_KEY',
  'OPENROUTER_API_KEY',
  'TOGETHER_API_KEY',
  'IMAGE_PROVIDER_API_KEY',
  'IMAGE_PROVIDER_URL',
  'MUSIC_PROVIDER_URL',
  'TTS_PROVIDER_URL',
  'OLLAMA_BASE_URL',
  'OPENAI_COMPAT_BASE_URL',
  'OPENAI_COMPAT_API_KEY',
] as const;

export type SupportedProviderKeyName = (typeof SUPPORTED_PROVIDER_KEYS)[number];

export interface ProviderKeyMeta {
  key: SupportedProviderKeyName;
  label: string;
  providerId: string;
  category: 'Core AI' | 'Image & Media' | 'Reasoning & Chat' | 'Audio & Local';
  secret: boolean;
  isUrl?: boolean;
  tier: 'free' | 'free_or_custom' | 'local' | 'paid_opt_in';
  defaultModel: string;
  hint: string;
}

export const PROVIDER_KEY_CATALOG: ProviderKeyMeta[] = [
  {
    key: 'GEMINI_API_KEY',
    label: 'Google Gemini API Key',
    providerId: 'gemini',
    category: 'Core AI',
    secret: true,
    tier: 'free',
    defaultModel: 'gemini-3.5-flash-lite',
    hint: 'Default engine for chat, reasoning, vision, TTS, and Live Voice (free tier does not include image generation).',
  },
  {
    key: 'HF_TOKEN',
    label: 'Hugging Face Token',
    providerId: 'huggingface',
    category: 'Image & Media',
    secret: true,
    tier: 'free_or_custom',
    defaultModel: 'black-forest-labs/FLUX.1-schnell',
    hint: 'Enables Hugging Face FLUX.1 Schnell / SDXL image generation and open-weights chat models.',
  },
  {
    key: 'CLOUDFLARE_ACCOUNT_ID',
    label: 'Cloudflare Account ID',
    providerId: 'cloudflare',
    category: 'Image & Media',
    secret: true,
    tier: 'free',
    defaultModel: '@cf/black-forest-labs/flux-1-schnell',
    hint: 'Required together with CLOUDFLARE_API_TOKEN for Workers AI FLUX.1 Schnell daily free tier.',
  },
  {
    key: 'CLOUDFLARE_API_TOKEN',
    label: 'Cloudflare Workers AI Token',
    providerId: 'cloudflare',
    category: 'Image & Media',
    secret: true,
    tier: 'free',
    defaultModel: '@cf/black-forest-labs/flux-1-schnell',
    hint: 'Token with Workers AI Read/Edit permission for fast free-tier FLUX image generation.',
  },
  {
    key: 'TOGETHER_API_KEY',
    label: 'Together AI API Key',
    providerId: 'together',
    category: 'Image & Media',
    secret: true,
    tier: 'free_or_custom',
    defaultModel: 'black-forest-labs/FLUX.1-schnell-Free',
    hint: 'Enables Together FLUX.1 Schnell image generation when configured.',
  },
  {
    key: 'IMAGE_PROVIDER_URL',
    label: 'Custom Image Provider URL',
    providerId: 'custom_image',
    category: 'Image & Media',
    secret: false,
    isUrl: true,
    tier: 'local',
    defaultModel: 'ComfyUI / SDAPI / OpenAI-compat',
    hint: 'Public HTTPS URL for ComfyUI (/prompt), AUTOMATIC1111/Forge, or OpenAI-compatible /v1/images/generations.',
  },
  {
    key: 'IMAGE_PROVIDER_API_KEY',
    label: 'Custom Image Provider API Key',
    providerId: 'custom_image',
    category: 'Image & Media',
    secret: true,
    tier: 'free_or_custom',
    defaultModel: 'Custom image endpoint',
    hint: 'Optional bearer token for IMAGE_PROVIDER_URL (or alternative Hugging Face token).',
  },
  {
    key: 'GROQ_API_KEY',
    label: 'Groq API Key',
    providerId: 'groq',
    category: 'Reasoning & Chat',
    secret: true,
    tier: 'free_or_custom',
    defaultModel: 'llama-3.3-70b-versatile',
    hint: 'Ultra-fast free-tier inference for Llama and Mixtral chat/reasoning.',
  },
  {
    key: 'OPENROUTER_API_KEY',
    label: 'OpenRouter API Key',
    providerId: 'openrouter',
    category: 'Reasoning & Chat',
    secret: true,
    tier: 'free_or_custom',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
    hint: 'Gateway to free and custom community LLMs via a single key.',
  },
  {
    key: 'OPENAI_API_KEY',
    label: 'OpenAI API Key',
    providerId: 'openai',
    category: 'Reasoning & Chat',
    secret: true,
    tier: 'paid_opt_in',
    defaultModel: 'gpt-4o-mini',
    hint: 'Optional paid provider. Stays paused while Free-Only Mode is active.',
  },
  {
    key: 'ANTHROPIC_API_KEY',
    label: 'Anthropic Claude API Key',
    providerId: 'anthropic',
    category: 'Reasoning & Chat',
    secret: true,
    tier: 'paid_opt_in',
    defaultModel: 'claude-3-5-haiku-latest',
    hint: 'Optional paid provider. Stays paused while Free-Only Mode is active.',
  },
  {
    key: 'DEEPSEEK_API_KEY',
    label: 'DeepSeek API Key',
    providerId: 'deepseek',
    category: 'Reasoning & Chat',
    secret: true,
    tier: 'paid_opt_in',
    defaultModel: 'deepseek-chat',
    hint: 'Optional paid provider. Stays paused while Free-Only Mode is active.',
  },
  {
    key: 'QWEN_API_KEY',
    label: 'Qwen (DashScope) API Key',
    providerId: 'qwen',
    category: 'Reasoning & Chat',
    secret: true,
    tier: 'paid_opt_in',
    defaultModel: 'qwen-plus',
    hint: 'Optional paid provider. Stays paused while Free-Only Mode is active.',
  },
  {
    key: 'OPENAI_COMPAT_BASE_URL',
    label: 'OpenAI-Compatible Base URL',
    providerId: 'openai_compatible',
    category: 'Reasoning & Chat',
    secret: false,
    isUrl: true,
    tier: 'free_or_custom',
    defaultModel: 'Custom /v1/chat/completions',
    hint: 'Public HTTPS base URL (e.g. https://api.example.com/v1) for any OpenAI-compatible gateway.',
  },
  {
    key: 'OPENAI_COMPAT_API_KEY',
    label: 'OpenAI-Compatible API Key',
    providerId: 'openai_compatible',
    category: 'Reasoning & Chat',
    secret: true,
    tier: 'free_or_custom',
    defaultModel: 'Custom /v1/chat/completions',
    hint: 'Bearer API key paired with OPENAI_COMPAT_BASE_URL.',
  },
  {
    key: 'TTS_PROVIDER_URL',
    label: 'Custom TTS Provider URL',
    providerId: 'tts',
    category: 'Audio & Local',
    secret: false,
    isUrl: true,
    tier: 'local',
    defaultModel: 'Gemini TTS default',
    hint: 'Optional self-hosted TTS endpoint. When unset, Gemini TTS is used automatically.',
  },
  {
    key: 'MUSIC_PROVIDER_URL',
    label: 'Custom Music Provider URL',
    providerId: 'music',
    category: 'Audio & Local',
    secret: false,
    isUrl: true,
    tier: 'local',
    defaultModel: 'Optional music generator',
    hint: 'Optional audio/music generation server endpoint.',
  },
  {
    key: 'OLLAMA_BASE_URL',
    label: 'Ollama Server URL',
    providerId: 'ollama',
    category: 'Audio & Local',
    secret: false,
    isUrl: true,
    tier: 'local',
    defaultModel: 'llama3.2',
    hint: 'Optional local/remote Ollama endpoint for offline model execution.',
  },
];

export interface DefaultProviderRoutes {
  chat: string;
  instant: string;
  reasoning: string;
  coding: string;
  image: string;
  imageEdit: string;
  vision: string;
  voice: string;
  liveVoice: string;
  music: string;
  video: string;
  local: string;
}

const DEFAULT_ROUTES: DefaultProviderRoutes = {
  chat: 'gemini',
  instant: 'gemini',
  reasoning: 'gemini',
  coding: 'gemini',
  image: 'auto',
  imageEdit: 'auto',
  vision: 'gemini',
  voice: 'gemini',
  liveVoice: 'gemini',
  music: 'auto',
  video: 'unavailable',
  local: 'ollama',
};

interface VaultPayload {
  keys: Partial<Record<SupportedProviderKeyName, string>>;
  defaults: DefaultProviderRoutes;
  freeOnlyMode: boolean;
  updatedAt: string;
}

interface EncryptedEnvelope {
  v: 1;
  iv: string;
  tag: string;
  data: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const VAULT_FILE = path.resolve(DATA_DIR, 'provider-vault.enc.json');
const KEY_FILE = path.resolve(DATA_DIR, '.vault.key');

const SUPPORTED_KEY_SET = new Set<string>(SUPPORTED_PROVIDER_KEYS);
const URL_KEY_SET = new Set<string>(PROVIDER_KEY_CATALOG.filter((m) => m.isUrl).map((m) => m.key));

let hostEnvSnapshot: Partial<Record<SupportedProviderKeyName, string | undefined>> | null = null;
let cachedVault: VaultPayload = {
  keys: {},
  defaults: { ...DEFAULT_ROUTES },
  freeOnlyMode: true,
  updatedAt: new Date().toISOString(),
};
let vaultLoaded = false;

function redactSecret(raw: string): string {
  return raw
    .replace(
      /(sk-[A-Za-z0-9_\-]{6,}|hf_[A-Za-z0-9_\-]{6,}|AIza[A-Za-z0-9_\-]{6,}|gsk_[A-Za-z0-9_\-]{6,}|Bearer\s+[A-Za-z0-9_\-.]{6,})/gi,
      '[redacted]'
    )
    .slice(0, 200);
}

function maskValue(value: string, meta: ProviderKeyMeta): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (meta.isUrl) {
    try {
      const parsed = new URL(trimmed);
      return `${parsed.protocol}//${parsed.host}${parsed.pathname !== '/' ? parsed.pathname : ''}`;
    } catch {
      return trimmed.slice(0, 40);
    }
  }
  if (trimmed.length <= 6) return '••••••';
  return `••••${trimmed.slice(-4)}`;
}

async function getOrCreateEncryptionKey(): Promise<Buffer> {
  const envSecret = (process.env.PROVIDER_VAULT_SECRET || process.env.SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  try {
    const existingHex = (await fs.readFile(KEY_FILE, 'utf8')).trim();
    if (/^[a-f0-9]{64}$/i.test(existingHex)) {
      return Buffer.from(existingHex, 'hex');
    }
  } catch {
    // Generate a new random 256-bit key file on first run
  }
  const generated = crypto.randomBytes(32);
  await fs.writeFile(KEY_FILE, generated.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  return generated;
}

async function writeEncryptedVault(payload: VaultPayload): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  const key = await getOrCreateEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plain = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope: EncryptedEnvelope = {
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  };
  const tmpFile = `${VAULT_FILE}.tmp`;
  await fs.writeFile(tmpFile, JSON.stringify(envelope), { encoding: 'utf8', mode: 0o600 });
  await fs.rename(tmpFile, VAULT_FILE);
}

async function readEncryptedVault(): Promise<VaultPayload | null> {
  try {
    const raw = await fs.readFile(VAULT_FILE, 'utf8');
    const envelope = JSON.parse(raw) as EncryptedEnvelope;
    if (envelope.v !== 1 || !envelope.iv || !envelope.tag || !envelope.data) return null;
    const key = await getOrCreateEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(envelope.data, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    const parsed = JSON.parse(decrypted) as Partial<VaultPayload>;
    const cleanKeys: Partial<Record<SupportedProviderKeyName, string>> = {};
    if (parsed.keys && typeof parsed.keys === 'object') {
      for (const [k, v] of Object.entries(parsed.keys)) {
        if (SUPPORTED_KEY_SET.has(k) && typeof v === 'string' && v.trim()) {
          cleanKeys[k as SupportedProviderKeyName] = v.trim();
        }
      }
    }
    return {
      keys: cleanKeys,
      defaults: { ...DEFAULT_ROUTES, ...(parsed.defaults || {}) },
      freeOnlyMode: parsed.freeOnlyMode !== false,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function captureHostEnvSnapshot(): void {
  if (hostEnvSnapshot) return;
  const snap: Partial<Record<SupportedProviderKeyName, string | undefined>> = {};
  for (const k of SUPPORTED_PROVIDER_KEYS) {
    snap[k] = process.env[k];
  }
  hostEnvSnapshot = snap;
}

function applyVaultToProcessEnv(refreshGemini: boolean): void {
  captureHostEnvSnapshot();
  const prevGemini = process.env.GEMINI_API_KEY;
  for (const k of SUPPORTED_PROVIDER_KEYS) {
    const vaultVal = cachedVault.keys[k];
    if (vaultVal && vaultVal.trim()) {
      process.env[k] = vaultVal.trim();
    } else {
      const orig = hostEnvSnapshot?.[k];
      if (orig !== undefined && orig.trim()) {
        process.env[k] = orig;
      } else {
        delete process.env[k];
      }
    }
  }
  // Enforce Free-Only Mode safely: never silently activate paid providers
  if (cachedVault.freeOnlyMode) {
    process.env.ENABLE_PAID_IMAGE_MODELS = 'false';
    process.env.ENABLE_PAID_LLM_PROVIDERS = 'false';
    process.env.ENABLE_PAID_MUSIC_MODELS = 'false';
    process.env.ENABLE_PAID_VOICE_MODELS = 'false';
  }
  if (refreshGemini || prevGemini !== process.env.GEMINI_API_KEY) {
    refreshGeminiClients();
  }
}

export async function loadVaultOnStartup(): Promise<{ vaultKeysCount: number; activeEnvCount: number; freeOnlyMode: boolean }> {
  captureHostEnvSnapshot();
  const loaded = await readEncryptedVault();
  if (loaded) {
    cachedVault = loaded;
  } else {
    cachedVault = {
      keys: {},
      defaults: { ...DEFAULT_ROUTES },
      freeOnlyMode: true,
      updatedAt: new Date().toISOString(),
    };
  }
  vaultLoaded = true;
  applyVaultToProcessEnv(true);
  const vaultKeysCount = Object.keys(cachedVault.keys).length;
  const activeEnvCount = SUPPORTED_PROVIDER_KEYS.filter((k) => Boolean(process.env[k]?.trim())).length;
  return { vaultKeysCount, activeEnvCount, freeOnlyMode: cachedVault.freeOnlyMode };
}

export function isValidProviderKeyName(name: string): name is SupportedProviderKeyName {
  return SUPPORTED_KEY_SET.has(name);
}

export async function setVaultKey(
  keyName: SupportedProviderKeyName,
  rawValue: string
): Promise<{ ok: true; key: SupportedProviderKeyName; masked: string }> {
  if (!vaultLoaded) await loadVaultOnStartup();
  const value = rawValue.trim();
  if (!value) {
    throw new Error('Value cannot be empty.');
  }
  if (value.length > 4096) {
    throw new Error('Value exceeds maximum length.');
  }
  if (URL_KEY_SET.has(keyName)) {
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error('Must be a valid http:// or https:// URL.');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only http:// and https:// URLs are allowed.');
    }
    if (parsed.hostname.toLowerCase() === 'metadata.google.internal' || parsed.hostname === '169.254.169.254') {
      throw new Error('Metadata host addresses are blocked.');
    }
  } else if (!isPlausibleCredentialValue(value, getCredentialKindForKeyName(keyName))) {
    throw new Error(getCredentialFormatHint(keyName));
  }
  cachedVault.keys[keyName] = value;
  cachedVault.updatedAt = new Date().toISOString();
  await writeEncryptedVault(cachedVault);
  applyVaultToProcessEnv(keyName === 'GEMINI_API_KEY');
  const meta = PROVIDER_KEY_CATALOG.find((m) => m.key === keyName)!;
  return { ok: true, key: keyName, masked: maskValue(value, meta) };
}

export async function removeVaultKey(keyName: SupportedProviderKeyName): Promise<{ ok: true; key: SupportedProviderKeyName; revertedToEnv: boolean }> {
  if (!vaultLoaded) await loadVaultOnStartup();
  delete cachedVault.keys[keyName];
  cachedVault.updatedAt = new Date().toISOString();
  await writeEncryptedVault(cachedVault);
  applyVaultToProcessEnv(keyName === 'GEMINI_API_KEY');
  return {
    ok: true,
    key: keyName,
    revertedToEnv: Boolean(hostEnvSnapshot?.[keyName]?.trim()),
  };
}

export async function updateVaultDefaults(patch: {
  defaults?: Partial<DefaultProviderRoutes>;
  freeOnlyMode?: boolean;
}): Promise<{ defaults: DefaultProviderRoutes; freeOnlyMode: boolean }> {
  if (!vaultLoaded) await loadVaultOnStartup();
  if (patch.defaults) {
    cachedVault.defaults = { ...cachedVault.defaults, ...patch.defaults };
  }
  if (typeof patch.freeOnlyMode === 'boolean') {
    cachedVault.freeOnlyMode = patch.freeOnlyMode;
    if (!patch.freeOnlyMode) {
      // Admin explicitly opted out of Free-Only Mode — still require individual keys
      process.env.ENABLE_PAID_LLM_PROVIDERS = 'true';
      process.env.ENABLE_PAID_IMAGE_MODELS = 'true';
    } else {
      process.env.ENABLE_PAID_LLM_PROVIDERS = 'false';
      process.env.ENABLE_PAID_IMAGE_MODELS = 'false';
      process.env.ENABLE_PAID_MUSIC_MODELS = 'false';
      process.env.ENABLE_PAID_VOICE_MODELS = 'false';
    }
  }
  cachedVault.updatedAt = new Date().toISOString();
  await writeEncryptedVault(cachedVault);
  applyVaultToProcessEnv(false);
  return { defaults: { ...cachedVault.defaults }, freeOnlyMode: cachedVault.freeOnlyMode };
}

export interface MaskedKeyStatus {
  key: SupportedProviderKeyName;
  label: string;
  providerId: string;
  category: ProviderKeyMeta['category'];
  secret: boolean;
  isUrl: boolean;
  tier: ProviderKeyMeta['tier'];
  defaultModel: string;
  hint: string;
  configured: boolean;
  source: 'vault' | 'env' | 'unset';
  masked: string;
}

export interface CapabilityStatus {
  id: string;
  label: string;
  status: 'active' | 'limited' | 'unavailable';
  provider: string;
  reason: string;
}

export function getAllCapabilitiesStatus(): CapabilityStatus[] {
  const hasGemini = Boolean(getValidEnvSecret('GEMINI_API_KEY'));
  const hasHf = Boolean(getValidEnvSecret('HF_TOKEN', 'hf'));
  const hasGroq = Boolean(getValidEnvSecret('GROQ_API_KEY'));
  const hasOpenRouter = Boolean(getValidEnvSecret('OPENROUTER_API_KEY'));
  const hasOllama = Boolean(process.env.OLLAMA_BASE_URL?.trim());
  const hasMusicUrl = Boolean(process.env.MUSIC_PROVIDER_URL?.trim());
  const imgStatus = getImageProviderStatus();
  const candidates = getImageProviderCandidates();
  const hasPrivateImg = candidates.some((c) => c.providerKind !== 'pollinations');
  const hasChat = hasGemini || hasGroq || hasOpenRouter || hasHf || hasOllama;

  return [
    {
      id: 'vektor-auto',
      label: 'Vektor Auto',
      status: hasChat ? 'active' : 'unavailable',
      provider: hasGemini ? 'Gemini' : hasGroq ? 'Groq' : hasOpenRouter ? 'OpenRouter' : hasHf ? 'Hugging Face' : 'None',
      reason: hasChat ? 'Smart multi-AI routing active.' : 'Configure GEMINI_API_KEY or a chat provider.',
    },
    {
      id: 'helium-instant',
      label: 'Helium Instant',
      status: hasGemini || hasGroq ? 'active' : 'unavailable',
      provider: hasGemini ? 'gemini-3.5-flash-lite' : hasGroq ? 'Groq Llama 3.3' : 'None',
      reason: hasGemini || hasGroq ? 'Fast streaming ready.' : 'Requires GEMINI_API_KEY or GROQ_API_KEY.',
    },
    {
      id: 'thinking',
      label: 'Thinking',
      status: hasGemini || hasGroq || hasOpenRouter ? 'active' : 'unavailable',
      provider: hasGemini ? 'Gemini Reasoning' : hasGroq ? 'Groq' : hasOpenRouter ? 'OpenRouter' : 'None',
      reason: hasGemini ? 'Available (falls back to Flash Lite on free-tier quota).' : 'Requires GEMINI_API_KEY.',
    },
    {
      id: 'ultra',
      label: 'Ultra',
      status: hasGemini ? 'limited' : 'unavailable',
      provider: hasGemini ? 'gemini-4-hydrogen (free tier)' : 'None',
      reason: hasGemini
        ? 'Uses free-tier reasoning with automatic Flash Lite failover.'
        : 'Requires GEMINI_API_KEY.',
    },
    {
      id: 'developer',
      label: 'Developer',
      status: hasChat ? 'active' : 'unavailable',
      provider: hasGemini ? 'Gemini + Code Analysis' : 'Configured LLM',
      reason: hasChat ? 'Code generation, debugging, and previews ready.' : 'Requires a chat provider key.',
    },
    {
      id: 'imagine',
      label: 'Imagine',
      status: imgStatus.available ? (hasPrivateImg ? 'active' : 'limited') : 'unavailable',
      provider: imgStatus.provider,
      reason: hasPrivateImg
        ? `${imgStatus.model} ready with failover.`
        : imgStatus.available
          ? 'Pollinations Free Tier active (1 img/45s). Add HF_TOKEN or Cloudflare Workers AI for higher speed.'
          : 'No free image provider active.',
    },
    {
      id: 'vision',
      label: 'Vision',
      status: hasGemini ? 'active' : 'unavailable',
      provider: hasGemini ? 'gemini-3.5-flash-lite' : 'None',
      reason: hasGemini ? 'Image inspection and OCR ready.' : 'Requires GEMINI_API_KEY.',
    },
    {
      id: 'motion',
      label: 'Motion',
      status: 'unavailable',
      provider: 'Video generation',
      reason: 'No free video generation API is configured.',
    },
    {
      id: 'live',
      label: 'Live',
      status: hasGemini ? 'active' : 'unavailable',
      provider: hasGemini ? 'Gemini Live Voice' : 'None',
      reason: hasGemini ? 'Bidirectional voice & TTS/STT active.' : 'Requires GEMINI_API_KEY.',
    },
    {
      id: 'music',
      label: 'Music',
      status: hasMusicUrl ? 'active' : 'unavailable',
      provider: hasMusicUrl ? 'Custom Music Endpoint' : 'Song search only',
      reason: hasMusicUrl ? 'Custom music provider URL configured.' : 'Set MUSIC_PROVIDER_URL to enable audio synthesis.',
    },
    {
      id: 'research',
      label: 'Research',
      status: hasGemini ? 'limited' : 'unavailable',
      provider: hasGemini ? 'Gemini Search + URL reader' : 'None',
      reason: hasGemini
        ? 'Webpage reader active; Google Search grounding may hit free-tier 429 limits.'
        : 'Requires GEMINI_API_KEY.',
    },
    {
      id: 'documents',
      label: 'Documents',
      status: hasGemini ? 'active' : 'unavailable',
      provider: 'PostgreSQL RAG + Binary Export',
      reason: hasGemini ? 'PDF/DOCX/XLSX/PPTX upload, RAG, and export active.' : 'Requires GEMINI_API_KEY.',
    },
    {
      id: 'agent',
      label: 'Agent',
      status: hasChat ? 'active' : 'unavailable',
      provider: hasGemini ? 'Vektor Tool Orchestrator' : 'Configured LLM',
      reason: hasChat ? 'Multi-step tools and scheduled tasks ready.' : 'Requires a chat provider key.',
    },
    {
      id: 'dream',
      label: 'Dream',
      status: hasGemini ? 'active' : 'unavailable',
      provider: hasGemini ? 'Gemini Companion + Multi-World' : 'None',
      reason: hasGemini ? 'Persistent relationship worlds, memories, and voice active.' : 'Requires GEMINI_API_KEY.',
    },
    {
      id: 'local',
      label: 'Local',
      status: hasOllama ? 'limited' : 'unavailable',
      provider: hasOllama ? 'Ollama' : 'None',
      reason: hasOllama
        ? 'OLLAMA_BASE_URL set — click Test Connection to confirm reachability.'
        : 'Set OLLAMA_BASE_URL to enable local offline inference.',
    },
  ];
}

export function getVaultAdminSummary() {
  captureHostEnvSnapshot();
  const keys: MaskedKeyStatus[] = PROVIDER_KEY_CATALOG.map((meta) => {
    const vaultVal = cachedVault.keys[meta.key];
    const rawEffective = process.env[meta.key]?.trim() || '';
    const isValidEffective = meta.isUrl
      ? Boolean(rawEffective)
      : isPlausibleCredentialValue(rawEffective, getCredentialKindForKeyName(meta.key));
    const source: MaskedKeyStatus['source'] = !isValidEffective
      ? 'unset'
      : vaultVal?.trim()
        ? 'vault'
        : 'env';
    return {
      key: meta.key,
      label: meta.label,
      providerId: meta.providerId,
      category: meta.category,
      secret: meta.secret,
      isUrl: Boolean(meta.isUrl),
      tier: meta.tier,
      defaultModel: meta.defaultModel,
      hint: meta.hint,
      configured: isValidEffective,
      source,
      masked: isValidEffective ? maskValue(rawEffective, meta) : '',
    };
  });

  return {
    ok: true,
    freeOnlyMode: cachedVault.freeOnlyMode,
    updatedAt: cachedVault.updatedAt,
    defaults: { ...cachedVault.defaults },
    keys,
    capabilities: getAllCapabilitiesStatus(),
    defaultOptions: {
      chat: ['gemini', 'groq', 'openrouter', 'huggingface', 'openai_compatible', 'ollama', 'openai', 'anthropic', 'deepseek', 'qwen'],
      image: ['auto', 'cloudflare', 'huggingface', 'together', 'custom_image', 'pollinations'],
      voice: ['gemini', 'tts'],
      music: ['auto', 'music'],
      local: ['ollama'],
    },
  };
}

export interface ProviderTestResult {
  ok: boolean;
  providerId: string;
  httpCode: number | null;
  model: string | null;
  latencyMs: number;
  quotaStatus: 'ok' | 'rate_limited' | 'auth_error' | 'not_configured' | 'gated' | 'unreachable' | 'error';
  message: string;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 10_000): Promise<globalThis.Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function testSingleProvider(providerId: string): Promise<ProviderTestResult> {
  const start = Date.now();
  const done = (
    ok: boolean,
    httpCode: number | null,
    model: string | null,
    quotaStatus: ProviderTestResult['quotaStatus'],
    message: string
  ): ProviderTestResult => ({
    ok,
    providerId,
    httpCode,
    model,
    latencyMs: Date.now() - start,
    quotaStatus,
    message: redactSecret(message),
  });

  try {
    switch (providerId) {
      case 'gemini': {
        const key = process.env.GEMINI_API_KEY?.trim();
        if (!key) return done(false, null, null, 'not_configured', 'GEMINI_API_KEY is not set.');
        const client = new GoogleGenAI({ apiKey: key, httpOptions: { timeout: 10_000 } });
        const res = await client.interactions.create({
          model: 'gemini-3.5-flash-lite',
          input: 'Reply OK',
          generation_config: { thinking_level: 'minimal' },
          store: false,
        });
        const out = (res.output_text || '').trim().slice(0, 40);
        return done(true, 200, 'gemini-3.5-flash-lite', 'ok', `Connected (${out || 'OK'}). Chat, vision, TTS & Live ready.`);
      }

      case 'huggingface': {
        const token = getValidEnvSecret('HF_TOKEN', 'hf');
        if (!token) {
          return done(false, null, null, 'not_configured', getCredentialFormatHint('HF_TOKEN'));
        }
        const res = await fetchWithTimeout('https://huggingface.co/api/whoami-v2', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          return done(false, res.status, null, res.status === 401 || res.status === 403 ? 'auth_error' : 'error', `Hugging Face returned HTTP ${res.status}.`);
        }
        const json = (await res.json()) as { name?: string };
        return done(true, res.status, 'FLUX.1-schnell', 'ok', `Authenticated as ${json.name || 'HF user'}. FLUX/SDXL ready.`);
      }

      case 'cloudflare': {
        const creds = getValidCloudflareImageCreds();
        if (!creds) {
          const rawAcc = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
          const msg =
            rawAcc && !isPlausibleCredentialValue(rawAcc, 'cloudflare_account')
              ? getCredentialFormatHint('CLOUDFLARE_ACCOUNT_ID')
              : 'Both a valid CLOUDFLARE_ACCOUNT_ID (32 hex chars) and CLOUDFLARE_API_TOKEN are required.';
          return done(false, null, null, 'not_configured', msg);
        }
        const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(creds.accountId)}/ai/models/search?per_page=1`;
        const res = await fetchWithTimeout(url, {
          headers: { Authorization: `Bearer ${creds.apiToken}` },
        });
        if (!res.ok) {
          return done(false, res.status, '@cf/black-forest-labs/flux-1-schnell', res.status === 401 || res.status === 403 ? 'auth_error' : 'error', `Cloudflare Workers AI returned HTTP ${res.status}.`);
        }
        return done(true, res.status, '@cf/black-forest-labs/flux-1-schnell', 'ok', 'Cloudflare Workers AI verified. Free-tier FLUX active.');
      }

      case 'together': {
        const key = getValidTogetherApiKey();
        if (!key) {
          return done(false, null, null, 'not_configured', getCredentialFormatHint('TOGETHER_API_KEY'));
        }
        const res = await fetchWithTimeout('https://api.together.xyz/v1/models', {
          headers: { Authorization: `Bearer ${key}` },
        });
        return done(
          res.ok,
          res.status,
          'FLUX.1-schnell-Free',
          res.ok ? 'ok' : res.status === 401 ? 'auth_error' : res.status === 429 ? 'rate_limited' : 'error',
          res.ok ? 'Together AI verified.' : `Together AI returned HTTP ${res.status}.`
        );
      }

      case 'groq': {
        const key = process.env.GROQ_API_KEY?.trim();
        if (!key) return done(false, null, null, 'not_configured', 'GROQ_API_KEY is not set.');
        const res = await fetchWithTimeout('https://api.groq.com/openai/v1/models', {
          headers: { Authorization: `Bearer ${key}` },
        });
        return done(
          res.ok,
          res.status,
          'llama-3.3-70b-versatile',
          res.ok ? 'ok' : res.status === 401 ? 'auth_error' : res.status === 429 ? 'rate_limited' : 'error',
          res.ok ? 'Groq API verified.' : `Groq returned HTTP ${res.status}.`
        );
      }

      case 'openrouter': {
        const key = process.env.OPENROUTER_API_KEY?.trim();
        if (!key) return done(false, null, null, 'not_configured', 'OPENROUTER_API_KEY is not set.');
        const res = await fetchWithTimeout('https://openrouter.ai/api/v1/auth/key', {
          headers: { Authorization: `Bearer ${key}` },
        });
        return done(
          res.ok,
          res.status,
          'openrouter/free',
          res.ok ? 'ok' : res.status === 401 ? 'auth_error' : res.status === 429 ? 'rate_limited' : 'error',
          res.ok ? 'OpenRouter API verified.' : `OpenRouter returned HTTP ${res.status}.`
        );
      }

      case 'openai': {
        const key = process.env.OPENAI_API_KEY?.trim();
        if (!key) return done(false, null, null, 'not_configured', 'OPENAI_API_KEY is not set.');
        if (cachedVault.freeOnlyMode) {
          return done(false, null, 'gpt-4o-mini', 'gated', 'Key stored, paused by Free-Only Mode.');
        }
        const res = await fetchWithTimeout('https://api.openai.com/v1/models', {
          headers: { Authorization: `Bearer ${key}` },
        });
        return done(
          res.ok,
          res.status,
          'gpt-4o-mini',
          res.ok ? 'ok' : res.status === 401 ? 'auth_error' : res.status === 429 ? 'rate_limited' : 'error',
          res.ok ? 'OpenAI API verified.' : `OpenAI returned HTTP ${res.status}.`
        );
      }

      case 'anthropic': {
        const key = process.env.ANTHROPIC_API_KEY?.trim();
        if (!key) return done(false, null, null, 'not_configured', 'ANTHROPIC_API_KEY is not set.');
        if (cachedVault.freeOnlyMode) {
          return done(false, null, 'claude-3-5-haiku-latest', 'gated', 'Key stored, paused by Free-Only Mode.');
        }
        const res = await fetchWithTimeout('https://api.anthropic.com/v1/models', {
          headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        });
        return done(
          res.ok,
          res.status,
          'claude-3-5-haiku-latest',
          res.ok ? 'ok' : res.status === 401 ? 'auth_error' : res.status === 429 ? 'rate_limited' : 'error',
          res.ok ? 'Anthropic API verified.' : `Anthropic returned HTTP ${res.status}.`
        );
      }

      case 'deepseek': {
        const key = process.env.DEEPSEEK_API_KEY?.trim();
        if (!key) return done(false, null, null, 'not_configured', 'DEEPSEEK_API_KEY is not set.');
        if (cachedVault.freeOnlyMode) {
          return done(false, null, 'deepseek-chat', 'gated', 'Key stored, paused by Free-Only Mode.');
        }
        const res = await fetchWithTimeout('https://api.deepseek.com/models', {
          headers: { Authorization: `Bearer ${key}` },
        });
        return done(
          res.ok,
          res.status,
          'deepseek-chat',
          res.ok ? 'ok' : res.status === 401 ? 'auth_error' : res.status === 429 ? 'rate_limited' : 'error',
          res.ok ? 'DeepSeek API verified.' : `DeepSeek returned HTTP ${res.status}.`
        );
      }

      case 'qwen': {
        const key = process.env.QWEN_API_KEY?.trim();
        if (!key) return done(false, null, null, 'not_configured', 'QWEN_API_KEY is not set.');
        if (cachedVault.freeOnlyMode) {
          return done(false, null, 'qwen-plus', 'gated', 'Key stored, paused by Free-Only Mode.');
        }
        const res = await fetchWithTimeout('https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models', {
          headers: { Authorization: `Bearer ${key}` },
        });
        return done(
          res.ok,
          res.status,
          'qwen-plus',
          res.ok ? 'ok' : res.status === 401 ? 'auth_error' : res.status === 429 ? 'rate_limited' : 'error',
          res.ok ? 'Qwen DashScope API verified.' : `Qwen returned HTTP ${res.status}.`
        );
      }

      case 'ollama': {
        const probe = await probeOllamaStatus();
        return done(
          probe.reachable,
          probe.reachable ? 200 : null,
          probe.models[0] || process.env.OLLAMA_MODEL || 'llama3.2',
          probe.reachable ? 'ok' : process.env.OLLAMA_BASE_URL ? 'unreachable' : 'not_configured',
          probe.message
        );
      }

      case 'openai_compatible':
      case 'custom_image':
      case 'tts':
      case 'music': {
        const urlEnv =
          providerId === 'openai_compatible'
            ? process.env.OPENAI_COMPAT_BASE_URL?.trim()
            : providerId === 'custom_image'
              ? process.env.IMAGE_PROVIDER_URL?.trim()
              : providerId === 'tts'
                ? process.env.TTS_PROVIDER_URL?.trim()
                : process.env.MUSIC_PROVIDER_URL?.trim();
        if (!urlEnv) {
          return done(false, null, null, 'not_configured', `Endpoint URL for ${providerId} is not configured.`);
        }
        const check = await validatePublicUrl(urlEnv);
        if (!check.safe || !check.url) {
          return done(false, null, null, 'unreachable', check.reason || 'Endpoint URL blocked.');
        }
        const authKey =
          providerId === 'openai_compatible'
            ? process.env.OPENAI_COMPAT_API_KEY?.trim()
            : providerId === 'custom_image'
              ? process.env.IMAGE_PROVIDER_API_KEY?.trim()
              : undefined;
        const headers: Record<string, string> = {};
        if (authKey) headers.Authorization = `Bearer ${authKey}`;
        const res = await fetchWithTimeout(check.url.toString(), { method: 'GET', headers }, 8_000);
        const reachable = res.status >= 200 && res.status < 500;
        return done(
          reachable && res.status !== 401 && res.status !== 403,
          res.status,
          null,
          res.status === 401 || res.status === 403 ? 'auth_error' : reachable ? 'ok' : 'unreachable',
          `Endpoint responded with HTTP ${res.status}.`
        );
      }

      default:
        return done(false, null, null, 'error', `Unknown provider: ${providerId}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isQuota = /429|quota|rate.?limit/i.test(msg);
    const isTimeout = /abort|timeout/i.test(msg);
    return done(
      false,
      isQuota ? 429 : null,
      null,
      isQuota ? 'rate_limited' : isTimeout ? 'unreachable' : 'error',
      isTimeout ? 'Connection timed out.' : msg
    );
  }
}
