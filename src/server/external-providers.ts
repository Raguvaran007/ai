import { validatePublicUrl } from './security.ts';
import { getValidEnvSecret } from './credential-check.ts';

export type ExternalProviderId =
  | 'openai'
  | 'anthropic'
  | 'deepseek'
  | 'qwen'
  | 'groq'
  | 'openrouter'
  | 'huggingface'
  | 'ollama'
  | 'openai_compatible';

export interface SmartChatMessage {
  role: 'user' | 'assistant';
  text: string;
  image?: { mimeType: string; data: string };
}

export interface ExternalProviderStatus {
  id: ExternalProviderId;
  label: string;
  tier: 'local' | 'free_or_custom' | 'paid_opt_in';
  configured: boolean;
  autoRoutingAllowed: boolean;
  paidGateRequired: boolean;
  baseUrlConfigured: boolean;
  model: string | null;
  supportsVision: boolean;
  supportsStreaming: boolean;
  note: string;
}

export interface OllamaProbeResult {
  reachable: boolean;
  baseUrl: string | null;
  models: string[];
  latencyMs: number;
  message: string;
}

export interface ExternalStreamResult {
  ok: boolean;
  text: string;
  provider: ExternalProviderId;
  model: string;
  latencyMs: number;
  ttftMs: number | null;
  errorCode?: 'not_configured' | 'paid_disabled' | 'rate_limit' | 'timeout' | 'auth' | 'blocked_url' | 'upstream' | 'empty';
  error?: string;
}

export function isPaidLlmProvidersEnabled(): boolean {
  return process.env.ENABLE_PAID_LLM_PROVIDERS === 'true';
}

function normalizeLocalOrHttpUrl(raw?: string): string | null {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname);
  } catch {
    return null;
  }
}

function sanitizeErrorText(raw: string): string {
  return raw
    .replace(/(sk-[A-Za-z0-9_\-]{8,}|hf_[A-Za-z0-9_\-]{8,}|AIza[A-Za-z0-9_\-]{8,}|Bearer\s+[A-Za-z0-9_\-.]{8,})/gi, '[redacted]')
    .slice(0, 180);
}

function isLoopbackHost(urlStr: string): boolean {
  try {
    const h = new URL(urlStr).hostname.toLowerCase();
    return h === '127.0.0.1' || h === 'localhost' || h === '::1';
  } catch {
    return false;
  }
}

export function getExternalProvidersStatus(): ExternalProviderStatus[] {
  const paidAllowed = isPaidLlmProvidersEnabled();
  const hasOpenAi = Boolean(process.env.OPENAI_API_KEY?.trim());
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const hasDeepSeek = Boolean(process.env.DEEPSEEK_API_KEY?.trim());
  const hasQwen = Boolean((process.env.QWEN_API_KEY || process.env.DASHSCOPE_API_KEY)?.trim());
  const hasHf = Boolean(getValidEnvSecret('HF_TOKEN', 'hf'));
  const hasGroq = Boolean(process.env.GROQ_API_KEY?.trim());
  const hasOpenRouter = Boolean(process.env.OPENROUTER_API_KEY?.trim());
  const ollamaUrl = normalizeLocalOrHttpUrl(process.env.OLLAMA_BASE_URL);
  const oaiCompatUrl = normalizeLocalOrHttpUrl(process.env.OPENAI_COMPAT_BASE_URL);
  const hasOaiCompatKey = Boolean(process.env.OPENAI_COMPAT_API_KEY?.trim());

  return [
    {
      id: 'ollama',
      label: 'Ollama (Local / Offline)',
      tier: 'local',
      configured: Boolean(ollamaUrl),
      autoRoutingAllowed: Boolean(ollamaUrl),
      paidGateRequired: false,
      baseUrlConfigured: Boolean(ollamaUrl),
      model: process.env.OLLAMA_MODEL?.trim() || 'llama3.2',
      supportsVision: false,
      supportsStreaming: true,
      note: ollamaUrl
        ? `Local endpoint configured. Click Probe Local Ollama to verify live models.`
        : 'Optional local provider. Set OLLAMA_BASE_URL (e.g. http://127.0.0.1:11434) for offline inference.',
    },
    {
      id: 'huggingface',
      label: 'Hugging Face Inference',
      tier: 'free_or_custom',
      configured: hasHf,
      autoRoutingAllowed: hasHf,
      paidGateRequired: false,
      baseUrlConfigured: true,
      model: process.env.HF_CHAT_MODEL?.trim() || 'Qwen/Qwen2.5-72B-Instruct',
      supportsVision: false,
      supportsStreaming: true,
      note: hasHf
        ? 'Token configured for Hugging Face router chat models (and FLUX image fallback).'
        : 'Optional free/custom provider. Set HF_TOKEN (and optional HF_CHAT_MODEL).',
    },
    {
      id: 'groq',
      label: 'Groq (Fast Free Tier)',
      tier: 'free_or_custom',
      configured: hasGroq,
      autoRoutingAllowed: hasGroq,
      paidGateRequired: false,
      baseUrlConfigured: true,
      model: process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile',
      supportsVision: false,
      supportsStreaming: true,
      note: hasGroq
        ? 'Groq API key configured for low-latency chat and reasoning.'
        : 'Optional free-tier fast inference. Set GROQ_API_KEY.',
    },
    {
      id: 'openrouter',
      label: 'OpenRouter Gateway',
      tier: 'free_or_custom',
      configured: hasOpenRouter,
      autoRoutingAllowed: hasOpenRouter,
      paidGateRequired: false,
      baseUrlConfigured: true,
      model: process.env.OPENROUTER_MODEL?.trim() || 'meta-llama/llama-3.3-70b-instruct:free',
      supportsVision: false,
      supportsStreaming: true,
      note: hasOpenRouter
        ? 'OpenRouter API key configured (defaults to free community route).'
        : 'Optional multi-model gateway. Set OPENROUTER_API_KEY.',
    },
    {
      id: 'openai_compatible',
      label: 'OpenAI-Compatible Endpoint',
      tier: 'free_or_custom',
      configured: Boolean(oaiCompatUrl && hasOaiCompatKey),
      autoRoutingAllowed: Boolean(oaiCompatUrl && hasOaiCompatKey),
      paidGateRequired: false,
      baseUrlConfigured: Boolean(oaiCompatUrl),
      model: process.env.OPENAI_COMPAT_MODEL?.trim() || null,
      supportsVision: true,
      supportsStreaming: true,
      note:
        oaiCompatUrl && hasOaiCompatKey
          ? 'Custom OpenAI-compatible endpoint configured.'
          : 'Optional. Set OPENAI_COMPAT_BASE_URL and OPENAI_COMPAT_API_KEY (Groq, OpenRouter, Together, vLLM, etc.).',
    },
    {
      id: 'openai',
      label: 'OpenAI',
      tier: 'paid_opt_in',
      configured: hasOpenAi,
      autoRoutingAllowed: hasOpenAi && paidAllowed,
      paidGateRequired: true,
      baseUrlConfigured: true,
      model: process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini',
      supportsVision: true,
      supportsStreaming: true,
      note: hasOpenAi
        ? paidAllowed
          ? 'API key configured and authorized for smart routing.'
          : 'API key set, but paused until ENABLE_PAID_LLM_PROVIDERS=true.'
        : 'Optional paid provider. Set OPENAI_API_KEY and ENABLE_PAID_LLM_PROVIDERS=true.',
    },
    {
      id: 'anthropic',
      label: 'Anthropic Claude',
      tier: 'paid_opt_in',
      configured: hasAnthropic,
      autoRoutingAllowed: hasAnthropic && paidAllowed,
      paidGateRequired: true,
      baseUrlConfigured: true,
      model: process.env.ANTHROPIC_MODEL?.trim() || 'claude-3-5-haiku-latest',
      supportsVision: true,
      supportsStreaming: true,
      note: hasAnthropic
        ? paidAllowed
          ? 'API key configured and authorized for smart routing.'
          : 'API key set, but paused until ENABLE_PAID_LLM_PROVIDERS=true.'
        : 'Optional paid provider. Set ANTHROPIC_API_KEY and ENABLE_PAID_LLM_PROVIDERS=true.',
    },
    {
      id: 'deepseek',
      label: 'DeepSeek',
      tier: 'paid_opt_in',
      configured: hasDeepSeek,
      autoRoutingAllowed: hasDeepSeek && paidAllowed,
      paidGateRequired: true,
      baseUrlConfigured: true,
      model: process.env.DEEPSEEK_MODEL?.trim() || 'deepseek-chat',
      supportsVision: false,
      supportsStreaming: true,
      note: hasDeepSeek
        ? paidAllowed
          ? 'API key configured and authorized for smart routing.'
          : 'API key set, but paused until ENABLE_PAID_LLM_PROVIDERS=true.'
        : 'Optional paid provider. Set DEEPSEEK_API_KEY and ENABLE_PAID_LLM_PROVIDERS=true.',
    },
    {
      id: 'qwen',
      label: 'Qwen (DashScope)',
      tier: 'paid_opt_in',
      configured: hasQwen,
      autoRoutingAllowed: hasQwen && paidAllowed,
      paidGateRequired: true,
      baseUrlConfigured: true,
      model: process.env.QWEN_MODEL?.trim() || 'qwen-plus',
      supportsVision: false,
      supportsStreaming: true,
      note: hasQwen
        ? paidAllowed
          ? 'API key configured and authorized for smart routing.'
          : 'API key set, but paused until ENABLE_PAID_LLM_PROVIDERS=true.'
        : 'Optional paid provider. Set QWEN_API_KEY (or DASHSCOPE_API_KEY) and ENABLE_PAID_LLM_PROVIDERS=true.',
    },
  ];
}

export async function probeOllamaStatus(): Promise<OllamaProbeResult> {
  const start = Date.now();
  const baseUrl = normalizeLocalOrHttpUrl(process.env.OLLAMA_BASE_URL);
  if (!baseUrl) {
    return {
      reachable: false,
      baseUrl: null,
      models: [],
      latencyMs: 0,
      message: 'OLLAMA_BASE_URL is not configured.',
    };
  }

  if (!isLoopbackHost(baseUrl)) {
    const check = await validatePublicUrl(baseUrl);
    if (!check.safe) {
      return {
        reachable: false,
        baseUrl,
        models: [],
        latencyMs: Date.now() - start,
        message: check.reason || 'Endpoint rejected by network policy.',
      };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${baseUrl}/api/tags`, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return {
        reachable: false,
        baseUrl,
        models: [],
        latencyMs: Date.now() - start,
        message: `Ollama responded with HTTP ${res.status}.`,
      };
    }
    const data = (await res.json()) as { models?: Array<{ name?: string }> };
    const models = (data.models || [])
      .map((m) => m.name)
      .filter((n): n is string => typeof n === 'string' && n.length > 0);
    return {
      reachable: true,
      baseUrl,
      models,
      latencyMs: Date.now() - start,
      message:
        models.length > 0
          ? `Connected — ${models.length} local model(s) detected.`
          : 'Connected — no local models pulled yet.',
    };
  } catch (err) {
    return {
      reachable: false,
      baseUrl,
      models: [],
      latencyMs: Date.now() - start,
      message: sanitizeErrorText(err instanceof Error ? err.message : 'Could not reach Ollama.'),
    };
  } finally {
    clearTimeout(timer);
  }
}

interface ResolvedExternalEndpoint {
  endpoint: string;
  apiKey: string;
  model: string;
  protocol: 'openai_compat' | 'anthropic';
  errorCode?: ExternalStreamResult['errorCode'];
  error?: string;
}

async function resolveExternalEndpoint(
  provider: ExternalProviderId,
  overrideModel?: string,
  allowPaidOverride = false
): Promise<ResolvedExternalEndpoint> {
  const paidAllowed = allowPaidOverride || isPaidLlmProvidersEnabled();

  if (provider === 'ollama') {
    const base = normalizeLocalOrHttpUrl(process.env.OLLAMA_BASE_URL);
    if (!base) {
      return { endpoint: '', apiKey: '', model: '', protocol: 'openai_compat', errorCode: 'not_configured', error: 'Ollama not configured.' };
    }
    if (!isLoopbackHost(base)) {
      const check = await validatePublicUrl(base);
      if (!check.safe) {
        return { endpoint: '', apiKey: '', model: '', protocol: 'openai_compat', errorCode: 'blocked_url', error: check.reason || 'Blocked URL.' };
      }
    }
    return {
      endpoint: `${base.replace(/\/v1$/i, '')}/v1/chat/completions`,
      apiKey: '',
      model: overrideModel || process.env.OLLAMA_MODEL?.trim() || 'llama3.2',
      protocol: 'openai_compat',
    };
  }

  if (provider === 'huggingface') {
    const apiKey = getValidEnvSecret('HF_TOKEN', 'hf');
    if (!apiKey) {
      return { endpoint: '', apiKey: '', model: '', protocol: 'openai_compat', errorCode: 'not_configured', error: 'HF_TOKEN not configured.' };
    }
    return {
      endpoint: 'https://router.huggingface.co/v1/chat/completions',
      apiKey,
      model: overrideModel || process.env.HF_CHAT_MODEL?.trim() || 'Qwen/Qwen2.5-72B-Instruct',
      protocol: 'openai_compat',
    };
  }

  if (provider === 'groq') {
    const apiKey = process.env.GROQ_API_KEY?.trim() || '';
    if (!apiKey) {
      return { endpoint: '', apiKey: '', model: '', protocol: 'openai_compat', errorCode: 'not_configured', error: 'GROQ_API_KEY not configured.' };
    }
    return {
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey,
      model: overrideModel || process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile',
      protocol: 'openai_compat',
    };
  }

  if (provider === 'openrouter') {
    const apiKey = process.env.OPENROUTER_API_KEY?.trim() || '';
    if (!apiKey) {
      return { endpoint: '', apiKey: '', model: '', protocol: 'openai_compat', errorCode: 'not_configured', error: 'OPENROUTER_API_KEY not configured.' };
    }
    return {
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey,
      model: overrideModel || process.env.OPENROUTER_MODEL?.trim() || 'meta-llama/llama-3.3-70b-instruct:free',
      protocol: 'openai_compat',
    };
  }

  if (provider === 'openai_compatible') {
    const base = normalizeLocalOrHttpUrl(process.env.OPENAI_COMPAT_BASE_URL);
    const apiKey = process.env.OPENAI_COMPAT_API_KEY?.trim() || '';
    if (!base || !apiKey) {
      return { endpoint: '', apiKey: '', model: '', protocol: 'openai_compat', errorCode: 'not_configured', error: 'OpenAI-compatible endpoint not configured.' };
    }
    const check = await validatePublicUrl(base);
    if (!check.safe) {
      return { endpoint: '', apiKey: '', model: '', protocol: 'openai_compat', errorCode: 'blocked_url', error: check.reason || 'Blocked URL.' };
    }
    return {
      endpoint: `${base.replace(/\/v1$/i, '')}/v1/chat/completions`,
      apiKey,
      model: overrideModel || process.env.OPENAI_COMPAT_MODEL?.trim() || 'gpt-4o-mini',
      protocol: 'openai_compat',
    };
  }

  if (provider === 'openai') {
    const apiKey = process.env.OPENAI_API_KEY?.trim() || '';
    if (!apiKey) {
      return { endpoint: '', apiKey: '', model: '', protocol: 'openai_compat', errorCode: 'not_configured', error: 'OPENAI_API_KEY not configured.' };
    }
    if (!paidAllowed) {
      return { endpoint: '', apiKey: '', model: '', protocol: 'openai_compat', errorCode: 'paid_disabled', error: 'Paid LLM providers are disabled.' };
    }
    return {
      endpoint: 'https://api.openai.com/v1/chat/completions',
      apiKey,
      model: overrideModel || process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini',
      protocol: 'openai_compat',
    };
  }

  if (provider === 'deepseek') {
    const apiKey = process.env.DEEPSEEK_API_KEY?.trim() || '';
    if (!apiKey) {
      return { endpoint: '', apiKey: '', model: '', protocol: 'openai_compat', errorCode: 'not_configured', error: 'DEEPSEEK_API_KEY not configured.' };
    }
    if (!paidAllowed) {
      return { endpoint: '', apiKey: '', model: '', protocol: 'openai_compat', errorCode: 'paid_disabled', error: 'Paid LLM providers are disabled.' };
    }
    return {
      endpoint: 'https://api.deepseek.com/v1/chat/completions',
      apiKey,
      model: overrideModel || process.env.DEEPSEEK_MODEL?.trim() || 'deepseek-chat',
      protocol: 'openai_compat',
    };
  }

  if (provider === 'qwen') {
    const apiKey = (process.env.QWEN_API_KEY || process.env.DASHSCOPE_API_KEY)?.trim() || '';
    if (!apiKey) {
      return { endpoint: '', apiKey: '', model: '', protocol: 'openai_compat', errorCode: 'not_configured', error: 'QWEN_API_KEY not configured.' };
    }
    if (!paidAllowed) {
      return { endpoint: '', apiKey: '', model: '', protocol: 'openai_compat', errorCode: 'paid_disabled', error: 'Paid LLM providers are disabled.' };
    }
    const base = normalizeLocalOrHttpUrl(process.env.QWEN_BASE_URL) || 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1';
    const check = await validatePublicUrl(base);
    if (!check.safe) {
      return { endpoint: '', apiKey: '', model: '', protocol: 'openai_compat', errorCode: 'blocked_url', error: check.reason || 'Blocked URL.' };
    }
    return {
      endpoint: `${base.replace(/\/v1$/i, '')}/v1/chat/completions`,
      apiKey,
      model: overrideModel || process.env.QWEN_MODEL?.trim() || 'qwen-plus',
      protocol: 'openai_compat',
    };
  }

  // anthropic
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim() || '';
  if (!apiKey) {
    return { endpoint: '', apiKey: '', model: '', protocol: 'anthropic', errorCode: 'not_configured', error: 'ANTHROPIC_API_KEY not configured.' };
  }
  if (!paidAllowed) {
    return { endpoint: '', apiKey: '', model: '', protocol: 'anthropic', errorCode: 'paid_disabled', error: 'Paid LLM providers are disabled.' };
  }
  return {
    endpoint: 'https://api.anthropic.com/v1/messages',
    apiKey,
    model: overrideModel || process.env.ANTHROPIC_MODEL?.trim() || 'claude-3-5-haiku-latest',
    protocol: 'anthropic',
  };
}

function classifyHttpError(status: number): ExternalStreamResult['errorCode'] {
  if (status === 429) return 'rate_limit';
  if (status === 401 || status === 403) return 'auth';
  if (status === 408 || status === 504) return 'timeout';
  return 'upstream';
}

function combineSignals(timeoutMs: number, external?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
  const onAbort = () => controller.abort(external?.reason);
  if (external) {
    if (external.aborted) controller.abort(external.reason);
    else external.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      external?.removeEventListener('abort', onAbort);
    },
  };
}

export async function streamExternalChat(params: {
  provider: ExternalProviderId;
  systemPrompt: string;
  messages: SmartChatMessage[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  allowPaidOverride?: boolean;
  onDelta?: (text: string) => void;
}): Promise<ExternalStreamResult> {
  const start = Date.now();
  const resolved = await resolveExternalEndpoint(params.provider, params.model, params.allowPaidOverride);
  if (resolved.errorCode || !resolved.endpoint) {
    return {
      ok: false,
      text: '',
      provider: params.provider,
      model: resolved.model,
      latencyMs: Date.now() - start,
      ttftMs: null,
      errorCode: resolved.errorCode || 'not_configured',
      error: resolved.error || 'Provider not configured.',
    };
  }

  const shouldStream = Boolean(params.onDelta);
  const { signal, cleanup } = combineSignals(params.timeoutMs ?? 30_000, params.signal);
  let ttftMs: number | null = null;
  let accumulated = '';

  const emitChunk = (chunk: string) => {
    if (!chunk) return;
    if (ttftMs === null) ttftMs = Date.now() - start;
    accumulated += chunk;
    params.onDelta?.(chunk);
  };

  try {
    let res: Response;
    if (resolved.protocol === 'anthropic') {
      const anthropicMessages = params.messages.map((m) => {
        if (m.image) {
          return {
            role: m.role,
            content: [
              {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: m.image.mimeType,
                  data: m.image.data,
                },
              },
              { type: 'text', text: m.text },
            ],
          };
        }
        return { role: m.role, content: m.text };
      });
      res = await fetch(resolved.endpoint, {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': resolved.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: resolved.model,
          max_tokens: params.maxTokens ?? 2048,
          system: params.systemPrompt,
          messages: anthropicMessages,
          temperature: params.temperature ?? 0.4,
          stream: shouldStream,
        }),
      });
    } else {
      const oaiMessages: Array<Record<string, unknown>> = [
        { role: 'system', content: params.systemPrompt },
        ...params.messages.map((m) => {
          if (m.image) {
            return {
              role: m.role,
              content: [
                { type: 'text', text: m.text },
                {
                  type: 'image_url',
                  image_url: { url: `data:${m.image.mimeType};base64,${m.image.data}` },
                },
              ],
            };
          }
          return { role: m.role, content: m.text };
        }),
      ];
      res = await fetch(resolved.endpoint, {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          ...(resolved.apiKey ? { Authorization: `Bearer ${resolved.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: resolved.model,
          messages: oaiMessages,
          temperature: params.temperature ?? 0.4,
          ...(params.maxTokens ? { max_tokens: params.maxTokens } : {}),
          stream: shouldStream,
        }),
      });
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return {
        ok: false,
        text: '',
        provider: params.provider,
        model: resolved.model,
        latencyMs: Date.now() - start,
        ttftMs,
        errorCode: classifyHttpError(res.status),
        error: sanitizeErrorText(`HTTP ${res.status}: ${errBody || res.statusText}`),
      };
    }

    if (!shouldStream || !res.body) {
      if (resolved.protocol === 'anthropic') {
        const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
        const text = (data.content || [])
          .filter((b) => b.type === 'text' && b.text)
          .map((b) => b.text)
          .join('')
          .trim();
        if (text) emitChunk(text);
      } else {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = data.choices?.[0]?.message?.content?.trim() || '';
        if (text) emitChunk(text);
      }
    } else {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payloadStr = line.slice(5).trim();
          if (!payloadStr || payloadStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payloadStr) as {
              type?: string;
              delta?: { type?: string; text?: string };
              choices?: Array<{ delta?: { content?: string } }>;
            };
            if (resolved.protocol === 'anthropic') {
              if (parsed.type === 'content_block_delta' && parsed.delta?.text) {
                emitChunk(parsed.delta.text);
              }
            } else {
              const piece = parsed.choices?.[0]?.delta?.content;
              if (piece) emitChunk(piece);
            }
          } catch {
            // ignore incomplete/non-JSON keepalive lines
          }
        }
      }
    }

    if (!accumulated.trim()) {
      return {
        ok: false,
        text: '',
        provider: params.provider,
        model: resolved.model,
        latencyMs: Date.now() - start,
        ttftMs,
        errorCode: 'empty',
        error: 'Empty provider response.',
      };
    }

    return {
      ok: true,
      text: accumulated,
      provider: params.provider,
      model: resolved.model,
      latencyMs: Date.now() - start,
      ttftMs,
    };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const isTimeout = /timeout|abort/i.test(raw);
    return {
      ok: false,
      text: accumulated,
      provider: params.provider,
      model: resolved.model,
      latencyMs: Date.now() - start,
      ttftMs,
      errorCode: isTimeout ? 'timeout' : 'upstream',
      error: sanitizeErrorText(raw || 'External request failed.'),
    };
  } finally {
    cleanup();
  }
}

export async function runExternalChatCompletion(params: {
  provider: ExternalProviderId;
  systemPrompt: string;
  userPrompt: string;
  model?: string;
  allowPaidOverride?: boolean;
}): Promise<{ ok: boolean; text?: string; error?: string }> {
  const res = await streamExternalChat({
    provider: params.provider,
    systemPrompt: params.systemPrompt,
    messages: [{ role: 'user', text: params.userPrompt }],
    model: params.model,
    allowPaidOverride: params.allowPaidOverride,
  });
  return res.ok ? { ok: true, text: res.text } : { ok: false, error: res.error };
}

export async function testExternalProviderConnection(provider: ExternalProviderId): Promise<{
  provider: ExternalProviderId;
  ok: boolean;
  configured: boolean;
  autoRoutingAllowed: boolean;
  model: string | null;
  latencyMs: number;
  message: string;
}> {
  const statuses = getExternalProvidersStatus();
  const status = statuses.find((s) => s.id === provider);
  if (!status || !status.configured) {
    return {
      provider,
      ok: false,
      configured: false,
      autoRoutingAllowed: false,
      model: status?.model ?? null,
      latencyMs: 0,
      message: 'Not configured.',
    };
  }

  if (provider === 'ollama') {
    const probe = await probeOllamaStatus();
    return {
      provider,
      ok: probe.reachable,
      configured: true,
      autoRoutingAllowed: status.autoRoutingAllowed,
      model: probe.models[0] || status.model,
      latencyMs: probe.latencyMs,
      message: probe.message,
    };
  }

  const res = await streamExternalChat({
    provider,
    systemPrompt: 'Reply concisely with OK.',
    messages: [{ role: 'user', text: 'Ping' }],
    maxTokens: 16,
    timeoutMs: 10_000,
    allowPaidOverride: true, // admin explicitly triggered connection test
  });
  return {
    provider,
    ok: res.ok,
    configured: true,
    autoRoutingAllowed: status.autoRoutingAllowed,
    model: res.model || status.model,
    latencyMs: res.latencyMs,
    message: res.ok
      ? `Connected (${res.text.trim().slice(0, 32)})`
      : res.error || 'Connection failed.',
  };
}
