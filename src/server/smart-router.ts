import { FAST_MODEL_ID, ai } from './ai-client.ts';
import {
  type ExternalProviderId,
  type SmartChatMessage,
  getExternalProvidersStatus,
  isPaidLlmProvidersEnabled,
  streamExternalChat,
  testExternalProviderConnection,
} from './external-providers.ts';

export type RouterProviderId = 'gemini' | ExternalProviderId;
export type TaskComplexity = 'simple' | 'moderate' | 'complex';

export interface RouterCandidate {
  key: string; // e.g. 'gemini:gemini-3.5-flash-lite'
  provider: RouterProviderId;
  providerLabel: string;
  model: string;
  displayLabel: string;
  costTier: 'free' | 'local' | 'paid';
  supportsVision: boolean;
  supportsTools: boolean;
  supportsWebSearch: boolean;
  baseSpeedScore: number; // 1..10 (10 fastest)
  strengths: Record<string, number>; // intent -> 1..10
  score: number;
  scoreReason: string;
}

export interface ProviderHealthState {
  key: string;
  provider: RouterProviderId;
  model: string;
  successCount: number;
  failureCount: number;
  consecutiveFailures: number;
  avgLatencyMs: number | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  cooldownUntil: number;
  lastUsedAt: number | null;
}

export interface SmartRouteDecision {
  taskType: string;
  complexity: TaskComplexity;
  language: 'ta' | 'en' | 'ta-en';
  fastPath: boolean;
  useMultiModelVerification: boolean;
  candidates: RouterCandidate[];
  selectedTools: string[];
  reason: string;
}

export interface RoutingLogEntry {
  timestamp: string;
  taskType: string;
  complexity: TaskComplexity;
  selectedKey: string;
  finalKey: string;
  fallbackUsed: boolean;
  attemptedKeys: string[];
  consensusUsed: boolean;
  consensusModels: string[];
  ttftMs: number | null;
  totalDurationMs: number;
  ok: boolean;
}

export interface SmartExecutionResult {
  ok: boolean;
  text: string;
  finalCandidate: RouterCandidate | null;
  attemptedKeys: string[];
  fallbackUsed: boolean;
  consensusUsed: boolean;
  consensusModels: string[];
  verificationNote: string | null;
  ttftMs: number | null;
  totalDurationMs: number;
  lastErrorCode?: string;
  lastError?: string;
}

const healthMap = new Map<string, ProviderHealthState>();
const feedbackScoreMap = new Map<string, { up: number; down: number }>();
const recentDecisions: RoutingLogEntry[] = [];
const MAX_LOG_ENTRIES = 25;

export function recordUserFeedbackScore(model: string, feedback: 'up' | 'down') {
  if (!model) return;
  const key = model.trim();
  const cur = feedbackScoreMap.get(key) ?? { up: 0, down: 0 };
  if (feedback === 'up') cur.up += 1;
  else cur.down += 1;
  feedbackScoreMap.set(key, cur);
}

export function getQualitySignalsSnapshot() {
  return Array.from(feedbackScoreMap.entries()).map(([model, counts]) => {
    const total = counts.up + counts.down;
    return {
      model,
      up: counts.up,
      down: counts.down,
      approvalRate: total > 0 ? Number(((counts.up / total) * 100).toFixed(1)) : null,
    };
  });
}

function getOrCreateHealth(provider: RouterProviderId, model: string): ProviderHealthState {
  const key = `${provider}:${model}`;
  let state = healthMap.get(key);
  if (!state) {
    state = {
      key,
      provider,
      model,
      successCount: 0,
      failureCount: 0,
      consecutiveFailures: 0,
      avgLatencyMs: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      cooldownUntil: 0,
      lastUsedAt: null,
    };
    healthMap.set(key, state);
  }
  return state;
}

export function isCandidateCoolingDown(provider: RouterProviderId, model: string, now = Date.now()): boolean {
  const state = healthMap.get(`${provider}:${model}`);
  return Boolean(state && state.cooldownUntil > now);
}

export function recordProviderSuccess(provider: RouterProviderId, model: string, latencyMs: number) {
  const s = getOrCreateHealth(provider, model);
  s.successCount += 1;
  s.consecutiveFailures = 0;
  s.cooldownUntil = 0;
  s.lastErrorCode = null;
  s.lastErrorMessage = null;
  s.lastUsedAt = Date.now();
  s.avgLatencyMs =
    s.avgLatencyMs === null
      ? Math.round(latencyMs)
      : Math.round(s.avgLatencyMs * 0.7 + latencyMs * 0.3);
}

export function recordProviderFailure(
  provider: RouterProviderId,
  model: string,
  errorCode: string,
  message: string
) {
  const s = getOrCreateHealth(provider, model);
  s.failureCount += 1;
  s.consecutiveFailures += 1;
  s.lastErrorCode = errorCode;
  s.lastErrorMessage = message.slice(0, 140);
  s.lastUsedAt = Date.now();
  const now = Date.now();

  if (errorCode === 'rate_limit' || /429|quota|rate limit/i.test(message)) {
    // 10-minute cooldown so quota-exhausted models aren't hammered
    s.cooldownUntil = now + 10 * 60_000;
  } else if (errorCode === 'auth' || /401|403|invalid_credentials/i.test(message)) {
    s.cooldownUntil = now + 30 * 60_000;
  } else if (s.consecutiveFailures >= 2) {
    const backoffMs = Math.min(5 * 60_000, 30_000 * Math.pow(2, s.consecutiveFailures - 2));
    s.cooldownUntil = now + backoffMs;
  }
}

export function recordRoutingDecision(entry: RoutingLogEntry) {
  recentDecisions.unshift(entry);
  if (recentDecisions.length > MAX_LOG_ENTRIES) {
    recentDecisions.length = MAX_LOG_ENTRIES;
  }
}

export function getRouterHealthSnapshot() {
  const now = Date.now();
  return Array.from(healthMap.values()).map((s) => ({
    ...s,
    coolingDown: s.cooldownUntil > now,
    cooldownRemainingSec: s.cooldownUntil > now ? Math.ceil((s.cooldownUntil - now) / 1000) : 0,
  }));
}

export function getRecentRoutingDecisions(): RoutingLogEntry[] {
  return [...recentDecisions];
}

export function classifyTaskComplexity(params: {
  text: string;
  intent: string;
  mode: 'instant' | 'standard' | 'deep_research';
  assistantType: string;
  fastPath: boolean;
}): TaskComplexity {
  const trimmed = params.text.trim();
  const lower = trimmed.toLowerCase();

  if (params.assistantType === 'companion') return 'simple';
  if (params.mode === 'deep_research') return 'complex';
  if (params.fastPath || params.mode === 'instant') return 'simple';

  const complexSignals =
    /\b(architect|architecture|system design|security audit|vulnerability|threat model|trade-?off|compare\s+.*\s+vs|root cause|distributed|concurrency|deadlock|memory leak|proof|theorem|derive|optimize|benchmark|multi-step|comprehensive|strategy|migration plan|enterprise|scalability|refactor\s+entire)\b/i;
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;

  if (complexSignals.test(lower) || (wordCount >= 60 && /coding|reasoning|research|math|data/.test(params.intent))) {
    return 'complex';
  }
  if (wordCount <= 18 && /^(hi|hello|hey|what is|who is|define|translate|calculate|convert)\b/i.test(lower)) {
    return 'simple';
  }
  return 'moderate';
}

function buildAvailablePool(): Array<Omit<RouterCandidate, 'score' | 'scoreReason'>> {
  const pool: Array<Omit<RouterCandidate, 'score' | 'scoreReason'>> = [];
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());

  if (hasGemini) {
    pool.push(
      {
        key: `gemini:${FAST_MODEL_ID}`,
        provider: 'gemini',
        providerLabel: 'Gemini',
        model: FAST_MODEL_ID,
        displayLabel: 'Vektor Fast',
        costTier: 'free',
        supportsVision: true,
        supportsTools: true,
        supportsWebSearch: true,
        baseSpeedScore: 10,
        strengths: {
          general: 8,
          coding: 8,
          debugging: 8,
          math: 8,
          reasoning: 7,
          research: 8,
          vision: 9,
          translation: 9,
          tamil: 9,
          companion: 10,
          data: 8,
          document: 8,
        },
      },
      {
        key: 'gemini:gemini-helium',
        provider: 'gemini',
        providerLabel: 'Gemini',
        model: 'gemini-helium',
        displayLabel: 'Vektor Balanced',
        costTier: 'free',
        supportsVision: true,
        supportsTools: true,
        supportsWebSearch: true,
        baseSpeedScore: 6,
        strengths: {
          general: 9,
          coding: 9,
          debugging: 9,
          math: 9,
          reasoning: 9,
          research: 9,
          vision: 9,
          translation: 9,
          tamil: 9,
          companion: 8,
          data: 9,
          document: 9,
        },
      },
      {
        key: 'gemini:gemini-4-hydrogen',
        provider: 'gemini',
        providerLabel: 'Gemini',
        model: 'gemini-4-hydrogen',
        displayLabel: 'Vektor Deep Reasoning',
        costTier: 'free',
        supportsVision: true,
        supportsTools: true,
        supportsWebSearch: true,
        baseSpeedScore: 4,
        strengths: {
          general: 9,
          coding: 10,
          debugging: 10,
          math: 10,
          reasoning: 10,
          research: 9,
          vision: 8,
          translation: 8,
          tamil: 8,
          companion: 6,
          data: 10,
          document: 9,
        },
      }
    );
  }

  for (const ext of getExternalProvidersStatus()) {
    if (!ext.configured || !ext.autoRoutingAllowed) continue;
    const model = ext.model || ext.id;
    const isPaid = ext.tier === 'paid_opt_in';
    const costTier: 'free' | 'local' | 'paid' = ext.tier === 'local' ? 'local' : isPaid ? 'paid' : 'free';

    let strengths: Record<string, number> = { general: 7, coding: 7, reasoning: 7, math: 7, research: 6, translation: 7, tamil: 6, data: 7, document: 7, companion: 6 };
    let baseSpeedScore = 7;

    if (ext.id === 'anthropic') {
      baseSpeedScore = 7;
      strengths = { general: 9, coding: 10, debugging: 10, reasoning: 10, math: 9, research: 8, vision: 9, translation: 8, tamil: 7, data: 9, document: 10, companion: 8 };
    } else if (ext.id === 'openai') {
      baseSpeedScore = 8;
      strengths = { general: 9, coding: 9, debugging: 9, reasoning: 9, math: 9, research: 8, vision: 9, translation: 9, tamil: 7, data: 9, document: 9, companion: 8 };
    } else if (ext.id === 'deepseek') {
      baseSpeedScore = 7;
      strengths = { general: 8, coding: 10, debugging: 10, reasoning: 10, math: 10, research: 7, translation: 7, tamil: 5, data: 9, document: 8, companion: 6 };
    } else if (ext.id === 'qwen') {
      baseSpeedScore = 8;
      strengths = { general: 8, coding: 9, debugging: 9, reasoning: 9, math: 9, research: 7, translation: 9, tamil: 7, data: 8, document: 8, companion: 7 };
    } else if (ext.id === 'huggingface') {
      baseSpeedScore = 6;
      strengths = { general: 7, coding: 8, debugging: 7, reasoning: 7, math: 7, research: 6, translation: 8, tamil: 6, data: 7, document: 7, companion: 6 };
    } else if (ext.id === 'ollama') {
      baseSpeedScore = 6;
      strengths = { general: 6, coding: 7, debugging: 6, reasoning: 6, math: 6, research: 5, translation: 6, tamil: 5, data: 6, document: 6, companion: 6 };
    } else if (ext.id === 'openai_compatible') {
      baseSpeedScore = 8;
      strengths = { general: 8, coding: 8, debugging: 8, reasoning: 8, math: 8, research: 7, vision: 8, translation: 8, tamil: 6, data: 8, document: 8, companion: 7 };
    }

    pool.push({
      key: `${ext.id}:${model}`,
      provider: ext.id,
      providerLabel: ext.label,
      model,
      displayLabel: `Vektor (${ext.label.split(' ')[0]})`,
      costTier,
      supportsVision: ext.supportsVision,
      supportsTools: false,
      supportsWebSearch: false,
      baseSpeedScore,
      strengths,
    });
  }

  return pool;
}

export function planSmartRoute(params: {
  text: string;
  intent: string;
  language: 'ta' | 'en' | 'ta-en';
  mode: 'instant' | 'standard' | 'deep_research';
  assistantType: string;
  fastPath: boolean;
  needsVision: boolean;
  needsTools: boolean;
  needsWebSearch: boolean;
  preferredGeminiModel?: string;
  selectedTools?: string[];
  allowMultiModel?: boolean;
}): SmartRouteDecision {
  const complexity = classifyTaskComplexity({
    text: params.text,
    intent: params.intent,
    mode: params.mode,
    assistantType: params.assistantType,
    fastPath: params.fastPath,
  });

  const strengthKey =
    params.needsVision
      ? 'vision'
      : params.language === 'ta' || params.language === 'ta-en'
        ? params.intent === 'coding'
          ? 'coding'
          : 'tamil'
        : params.intent || 'general';

  const now = Date.now();
  const rawPool = buildAvailablePool();
  const paidAllowed = isPaidLlmProvidersEnabled();

  const candidates: RouterCandidate[] = rawPool
    .filter((c) => {
      if (params.needsVision && !c.supportsVision) return false;
      if (c.costTier === 'paid' && !paidAllowed) return false;
      return true;
    })
    .map((c) => {
      const h = healthMap.get(c.key);
      const cooling = Boolean(h && h.cooldownUntil > now);
      const affinity = c.strengths[strengthKey] ?? c.strengths.general ?? 7;

      // Cost priority (free > local > paid)
      let score = c.costTier === 'free' ? 35 : c.costTier === 'local' ? 30 : 0;

      // Task suitability vs speed weighting
      if (complexity === 'simple' || params.fastPath) {
        score += c.baseSpeedScore * 4 + affinity * 2;
      } else if (complexity === 'complex') {
        score += affinity * 5 + c.baseSpeedScore * 1;
      } else {
        score += affinity * 3.5 + c.baseSpeedScore * 2.5;
      }

      // Capability bonuses when tools/web search are required
      if (params.needsTools && c.supportsTools) score += 18;
      if (params.needsWebSearch && c.supportsWebSearch) score += 18;

      // Explicit preference boost (e.g. Helium Reasoning / Helium General)
      if (params.preferredGeminiModel && c.provider === 'gemini' && c.model === params.preferredGeminiModel) {
        score += complexity === 'complex' ? 12 : 6;
      }

      // Keep simple fast-path on FAST_MODEL_ID when healthy (avoid burning scarce daily quotas)
      if (params.fastPath && c.provider === 'gemini' && c.model !== FAST_MODEL_ID) {
        score -= 14;
      }

      // Live latency bonus/penalty
      if (h?.avgLatencyMs != null) {
        if (h.avgLatencyMs < 1500) score += 6;
        else if (h.avgLatencyMs > 12000) score -= 8;
      }

      // Live feedback-based quality signal (bounded -15..+15, never claims retraining)
      const fb = feedbackScoreMap.get(c.model);
      if (fb && fb.up + fb.down >= 2) {
        const ratio = (fb.up - fb.down) / (fb.up + fb.down);
        score += Math.round(ratio * 15);
      }

      // Circuit-breaker penalty for cooling-down or flaky candidates
      if (cooling) score -= 80;
      else if (h && h.consecutiveFailures > 0) score -= h.consecutiveFailures * 12;

      const reasonParts = [
        c.costTier,
        `fit:${affinity}`,
        `spd:${c.baseSpeedScore}`,
        ...(cooling ? ['cooldown'] : []),
      ];

      return {
        ...c,
        score: Number(score.toFixed(1)),
        scoreReason: reasonParts.join(' '),
      };
    })
    .sort((a, b) => b.score - a.score);

  const healthyCount = candidates.filter((c) => !isCandidateCoolingDown(c.provider, c.model, now)).length;
  const useMultiModelVerification =
    params.allowMultiModel !== false &&
    complexity === 'complex' &&
    !params.fastPath &&
    params.assistantType !== 'companion' &&
    !params.needsTools &&
    !params.needsWebSearch &&
    healthyCount >= 2;

  const top = candidates[0];
  return {
    taskType: params.intent || 'general',
    complexity,
    language: params.language,
    fastPath: params.fastPath,
    useMultiModelVerification,
    candidates,
    selectedTools: params.selectedTools ?? [],
    reason: top
      ? `Selected ${top.displayLabel} (${complexity} ${params.intent}; ${top.scoreReason})`
      : 'No providers available.',
  };
}

function toGeminiInput(messages: SmartChatMessage[]): unknown {
  if (messages.length === 1 && !messages[0].image) {
    return messages[0].text;
  }
  return messages.map((m) => {
    const content: Array<Record<string, unknown>> = [];
    if (m.image) {
      content.push({
        type: 'image',
        mime_type: m.image.mimeType,
        data: m.image.data,
      });
    }
    content.push({ type: 'text', text: m.text });
    return {
      type: m.role === 'assistant' ? 'model_output' : 'user_input',
      content,
    };
  });
}

async function runSingleCandidateStream(params: {
  candidate: RouterCandidate;
  systemPrompt: string;
  messages: SmartChatMessage[];
  thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
  timeoutMs: number;
  signal: AbortSignal;
  onDelta?: (text: string) => void;
  onCitations?: (steps: unknown[]) => void;
}): Promise<{ ok: boolean; text: string; ttftMs: number | null; latencyMs: number; errorCode?: string; error?: string }> {
  const start = Date.now();
  const { candidate } = params;

  if (candidate.provider !== 'gemini') {
    const res = await streamExternalChat({
      provider: candidate.provider,
      systemPrompt: params.systemPrompt,
      messages: params.messages,
      model: candidate.model,
      timeoutMs: params.timeoutMs,
      signal: params.signal,
      onDelta: params.onDelta,
    });
    if (res.ok) recordProviderSuccess(candidate.provider, candidate.model, res.latencyMs);
    else if (!params.signal.aborted) {
      recordProviderFailure(candidate.provider, candidate.model, res.errorCode || 'upstream', res.error || 'failed');
    }
    return {
      ok: res.ok,
      text: res.text,
      ttftMs: res.ttftMs,
      latencyMs: res.latencyMs,
      errorCode: res.errorCode,
      error: res.error,
    };
  }

  let accumulated = '';
  let ttftMs: number | null = null;
  const emit = (chunk: string) => {
    if (!chunk) return;
    if (ttftMs === null) ttftMs = Date.now() - start;
    accumulated += chunk;
    params.onDelta?.(chunk);
  };

  try {
    const geminiInput = toGeminiInput(params.messages);
    const effectiveThinking =
      candidate.model === 'gemini-4-hydrogen' && params.thinkingLevel === 'minimal'
        ? 'low'
        : params.thinkingLevel;

    if (params.onDelta) {
      const stream = await ai.interactions.create({
        model: candidate.model,
        input: geminiInput as never,
        system_instruction: params.systemPrompt,
        generation_config: { thinking_level: effectiveThinking },
        stream: true,
        store: false,
      });
      for await (const event of stream) {
        if (params.signal.aborted) break;
        if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
          emit(event.delta.text);
        } else if (event.event_type === 'interaction.completed') {
          params.onCitations?.((event.interaction?.steps ?? []) as unknown[]);
        }
      }
    } else {
      const res = await ai.interactions.create({
        model: candidate.model,
        input: geminiInput as never,
        system_instruction: params.systemPrompt,
        generation_config: { thinking_level: effectiveThinking },
        stream: false,
        store: false,
      });
      if (Array.isArray(res.steps)) params.onCitations?.(res.steps as unknown[]);
      if (res.output_text) emit(res.output_text);
    }

    const latencyMs = Date.now() - start;
    if (!accumulated.trim() && !params.signal.aborted) {
      recordProviderFailure('gemini', candidate.model, 'empty', 'Empty response from Gemini.');
      return { ok: false, text: '', ttftMs, latencyMs, errorCode: 'empty', error: 'Empty response.' };
    }
    recordProviderSuccess('gemini', candidate.model, latencyMs);
    return { ok: true, text: accumulated, ttftMs, latencyMs };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const raw = err instanceof Error ? err.message : String(err);
    const errorCode = /429|quota|rate limit/i.test(raw)
      ? 'rate_limit'
      : /timeout|abort/i.test(raw)
        ? 'timeout'
        : /401|403|api key/i.test(raw)
          ? 'auth'
          : 'upstream';
    if (!params.signal.aborted) {
      recordProviderFailure('gemini', candidate.model, errorCode, raw);
    }
    return { ok: false, text: accumulated, ttftMs, latencyMs, errorCode, error: raw.slice(0, 180) };
  }
}

export async function executeWithSmartFallback(params: {
  plan: SmartRouteDecision;
  systemPrompt: string;
  messages: SmartChatMessage[];
  thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
  signal: AbortSignal;
  onDelta: (text: string) => void;
  onCitations?: (steps: unknown[]) => void;
  onSwitching?: (from: RouterCandidate, to: RouterCandidate, reason: string) => void;
  maxAttempts?: number;
}): Promise<SmartExecutionResult> {
  const startedAt = Date.now();
  const maxAttempts = Math.min(params.maxAttempts ?? 4, params.plan.candidates.length);
  const attemptedKeys: string[] = [];
  let lastErrorCode: string | undefined;
  let lastError: string | undefined;

  // For complex non-tool tasks with >=2 healthy candidates, compare top 2 and verify before emitting
  if (params.plan.useMultiModelVerification && params.plan.candidates.length >= 2) {
    const topTwo = params.plan.candidates.slice(0, 2);
    attemptedKeys.push(...topTwo.map((c) => c.key));

    const settled = await Promise.all(
      topTwo.map((candidate) =>
        runSingleCandidateStream({
          candidate,
          systemPrompt: params.systemPrompt,
          messages: params.messages,
          thinkingLevel: params.thinkingLevel === 'minimal' ? 'low' : params.thinkingLevel,
          timeoutMs: 25_000,
          signal: params.signal,
          onCitations: params.onCitations,
        })
      )
    );

    const successes = topTwo
      .map((candidate, idx) => ({ candidate, res: settled[idx] }))
      .filter((item) => item.res.ok && item.res.text.trim().length > 0);

    if (successes.length === 2 && !params.signal.aborted) {
      const [a, b] = successes;
      const synthesisPrompt = [
        params.systemPrompt,
        'You are the final verification & synthesis stage for Vektor AI.',
        'Two independent analyses were generated for the user’s complex request.',
        'Compare them carefully: keep accurate facts, resolve contradictions, fix any math/code/logic gaps, remove filler, and write ONE clear, complete, well-structured final response.',
        'Do not mention internal model names or that two drafts were compared.',
      ].join('\n\n');

      const userSummary = [
        `Original user question:\n${params.messages[params.messages.length - 1]?.text || ''}`,
        `--- Draft A ---\n${a.res.text.slice(0, 6000)}`,
        `--- Draft B ---\n${b.res.text.slice(0, 6000)}`,
        'Write the verified final answer now.',
      ].join('\n\n');

      const synth = await runSingleCandidateStream({
        candidate: a.candidate,
        systemPrompt: synthesisPrompt,
        messages: [{ role: 'user', text: userSummary }],
        thinkingLevel: 'low',
        timeoutMs: 25_000,
        signal: params.signal,
        onDelta: params.onDelta,
      });

      if (synth.ok && synth.text.trim()) {
        const entry: SmartExecutionResult = {
          ok: true,
          text: synth.text,
          finalCandidate: a.candidate,
          attemptedKeys,
          fallbackUsed: false,
          consensusUsed: true,
          consensusModels: [a.candidate.displayLabel, b.candidate.displayLabel],
          verificationNote: 'Cross-checked across 2 independent intelligence routes.',
          ttftMs: synth.ttftMs,
          totalDurationMs: Date.now() - startedAt,
        };
        recordRoutingDecision({
          timestamp: new Date().toISOString(),
          taskType: params.plan.taskType,
          complexity: params.plan.complexity,
          selectedKey: topTwo[0].key,
          finalKey: a.candidate.key,
          fallbackUsed: false,
          attemptedKeys,
          consensusUsed: true,
          consensusModels: entry.consensusModels,
          ttftMs: entry.ttftMs,
          totalDurationMs: entry.totalDurationMs,
          ok: true,
        });
        return entry;
      }

      // If synthesis itself failed, honestly return Draft A (still verified usable)
      params.onDelta(a.res.text);
      return {
        ok: true,
        text: a.res.text,
        finalCandidate: a.candidate,
        attemptedKeys,
        fallbackUsed: true,
        consensusUsed: false,
        consensusModels: [a.candidate.displayLabel],
        verificationNote: null,
        ttftMs: Date.now() - startedAt,
        totalDurationMs: Date.now() - startedAt,
      };
    }

    if (successes.length === 1 && !params.signal.aborted) {
      const only = successes[0];
      params.onDelta(only.res.text);
      const entry: SmartExecutionResult = {
        ok: true,
        text: only.res.text,
        finalCandidate: only.candidate,
        attemptedKeys,
        fallbackUsed: only.candidate.key !== topTwo[0].key,
        consensusUsed: false,
        consensusModels: [only.candidate.displayLabel],
        verificationNote: null,
        ttftMs: Date.now() - startedAt,
        totalDurationMs: Date.now() - startedAt,
      };
      recordRoutingDecision({
        timestamp: new Date().toISOString(),
        taskType: params.plan.taskType,
        complexity: params.plan.complexity,
        selectedKey: topTwo[0].key,
        finalKey: only.candidate.key,
        fallbackUsed: entry.fallbackUsed,
        attemptedKeys,
        consensusUsed: false,
        consensusModels: entry.consensusModels,
        ttftMs: entry.ttftMs,
        totalDurationMs: entry.totalDurationMs,
        ok: true,
      });
      return entry;
    }
    // If both failed, fall through to remaining candidates in the ordered chain
  }

  for (let i = 0; i < maxAttempts; i++) {
    if (params.signal.aborted) break;
    const candidate = params.plan.candidates[i];
    if (attemptedKeys.includes(candidate.key)) continue;
    attemptedKeys.push(candidate.key);

    let emittedAny = false;
    const res = await runSingleCandidateStream({
      candidate,
      systemPrompt: params.systemPrompt,
      messages: params.messages,
      thinkingLevel: params.thinkingLevel,
      timeoutMs: candidate.provider === 'gemini' ? 45_000 : 30_000,
      signal: params.signal,
      onCitations: params.onCitations,
      onDelta: (chunk) => {
        emittedAny = true;
        params.onDelta(chunk);
      },
    });

    if (res.ok && res.text.trim()) {
      const fallbackUsed = i > 0 || attemptedKeys.length > 1;
      const entry: SmartExecutionResult = {
        ok: true,
        text: res.text,
        finalCandidate: candidate,
        attemptedKeys,
        fallbackUsed,
        consensusUsed: false,
        consensusModels: [candidate.displayLabel],
        verificationNote: fallbackUsed ? 'Automatically routed via backup provider for reliability.' : null,
        ttftMs: res.ttftMs,
        totalDurationMs: Date.now() - startedAt,
      };
      recordRoutingDecision({
        timestamp: new Date().toISOString(),
        taskType: params.plan.taskType,
        complexity: params.plan.complexity,
        selectedKey: params.plan.candidates[0]?.key || candidate.key,
        finalKey: candidate.key,
        fallbackUsed,
        attemptedKeys,
        consensusUsed: false,
        consensusModels: entry.consensusModels,
        ttftMs: entry.ttftMs,
        totalDurationMs: entry.totalDurationMs,
        ok: true,
      });
      return entry;
    }

    lastErrorCode = res.errorCode;
    lastError = res.error;

    // Never duplicate/corrupt output mid-stream if text was already sent to the user
    if (emittedAny) {
      return {
        ok: false,
        text: res.text,
        finalCandidate: candidate,
        attemptedKeys,
        fallbackUsed: i > 0,
        consensusUsed: false,
        consensusModels: [candidate.displayLabel],
        verificationNote: null,
        ttftMs: res.ttftMs,
        totalDurationMs: Date.now() - startedAt,
        lastErrorCode,
        lastError,
      };
    }

    const nextCandidate = params.plan.candidates[i + 1];
    if (nextCandidate && i + 1 < maxAttempts) {
      params.onSwitching?.(candidate, nextCandidate, lastErrorCode || 'error');
    }
  }

  recordRoutingDecision({
    timestamp: new Date().toISOString(),
    taskType: params.plan.taskType,
    complexity: params.plan.complexity,
    selectedKey: params.plan.candidates[0]?.key || 'none',
    finalKey: 'none',
    fallbackUsed: attemptedKeys.length > 1,
    attemptedKeys,
    consensusUsed: false,
    consensusModels: [],
    ttftMs: null,
    totalDurationMs: Date.now() - startedAt,
    ok: false,
  });

  return {
    ok: false,
    text: '',
    finalCandidate: null,
    attemptedKeys,
    fallbackUsed: attemptedKeys.length > 1,
    consensusUsed: false,
    consensusModels: [],
    verificationNote: null,
    ttftMs: null,
    totalDurationMs: Date.now() - startedAt,
    lastErrorCode: lastErrorCode || 'no_providers',
    lastError: lastError || 'No AI providers are currently available.',
  };
}

export async function testAllConfiguredProviders(): Promise<
  Array<{
    provider: string;
    label: string;
    model: string | null;
    costTier: 'free' | 'local' | 'paid';
    configured: boolean;
    autoRoutingAllowed: boolean;
    ok: boolean;
    latencyMs: number;
    message: string;
  }>
> {
  const results: Array<{
    provider: string;
    label: string;
    model: string | null;
    costTier: 'free' | 'local' | 'paid';
    configured: boolean;
    autoRoutingAllowed: boolean;
    ok: boolean;
    latencyMs: number;
    message: string;
  }> = [];

  // Test primary Gemini models (real calls)
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const geminiModels = [
    { id: FAST_MODEL_ID, label: 'Gemini Flash Lite (Primary Free)' },
    { id: 'gemini-helium', label: 'Gemini Helium (Balanced Free)' },
    { id: 'gemini-4-hydrogen', label: 'Gemini Hydrogen (Reasoning Free)' },
  ];

  const geminiChecks = geminiModels.map(async (gm) => {
    if (!hasGemini) {
      return {
        provider: 'gemini',
        label: gm.label,
        model: gm.id,
        costTier: 'free' as const,
        configured: false,
        autoRoutingAllowed: false,
        ok: false,
        latencyMs: 0,
        message: 'GEMINI_API_KEY not configured.',
      };
    }
    const start = Date.now();
    try {
      const res = await ai.interactions.create({
        model: gm.id,
        input: 'Reply with OK',
        generation_config: { thinking_level: gm.id === 'gemini-4-hydrogen' ? 'low' : 'minimal' },
        store: false,
      });
      const latencyMs = Date.now() - start;
      recordProviderSuccess('gemini', gm.id, latencyMs);
      return {
        provider: 'gemini',
        label: gm.label,
        model: gm.id,
        costTier: 'free' as const,
        configured: true,
        autoRoutingAllowed: true,
        ok: true,
        latencyMs,
        message: `Connected (${(res.output_text || 'OK').trim().slice(0, 24)})`,
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const raw = err instanceof Error ? err.message : String(err);
      const isQuota = /429|quota|rate limit/i.test(raw);
      recordProviderFailure('gemini', gm.id, isQuota ? 'rate_limit' : 'upstream', raw);
      return {
        provider: 'gemini',
        label: gm.label,
        model: gm.id,
        costTier: 'free' as const,
        configured: true,
        autoRoutingAllowed: true,
        ok: false,
        latencyMs,
        message: isQuota ? 'Rate limit or daily quota reached (429).' : raw.slice(0, 120),
      };
    }
  });

  const extStatuses = getExternalProvidersStatus();
  const extChecks = extStatuses.map(async (s) => {
    const r = await testExternalProviderConnection(s.id);
    return {
      provider: s.id,
      label: s.label,
      model: r.model,
      costTier: (s.tier === 'local' ? 'local' : s.tier === 'paid_opt_in' ? 'paid' : 'free') as 'free' | 'local' | 'paid',
      configured: r.configured,
      autoRoutingAllowed: r.autoRoutingAllowed,
      ok: r.ok,
      latencyMs: r.latencyMs,
      message: r.message,
    };
  });

  const all = await Promise.all([...geminiChecks, ...extChecks]);
  results.push(...all);
  return results;
}
