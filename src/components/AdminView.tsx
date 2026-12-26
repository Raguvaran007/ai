import { useEffect, useState } from 'react';
import { Menu, RefreshCw, Save } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { ModelInfo } from '../types.ts';
import { AdminProviderKeysPanel } from './AdminProviderKeysPanel.tsx';

interface AdminOverviewData {
  stats: {
    totalUsers: number;
    activeUsers: number;
    totalConversations: number;
    totalMessages: number;
    totalDocuments: number;
    totalMemories: number;
    totalRequests: number;
    failedRequests: number;
    avgResponseMs: number;
  };
  system: {
    platform: string;
    arch: string;
    nodeVersion: string;
    cpuCores: number;
    cpuModel: string;
    loadAvg1m: number;
    memoryUsedMb: number;
    memoryTotalMb: number;
    memoryUsedPct: number;
    uptimeSeconds: number;
    activeStreamCount: number;
    databaseStatus: string;
    aiEngineStatus: string;
    searchServiceStatus: string;
  };
  models: ModelInfo[];
  settings: {
    appName: string;
    logoText: string;
    accentColor: string;
    defaultModel: string;
    defaultTheme: 'dark' | 'light';
    systemInstructions: string;
    memoryEnabled: boolean;
    webSearchEnabled: boolean;
    voiceEnabled: boolean;
    visionEnabled: boolean;
    maxContextMessages: number;
    maxRequestsPerMinute: number;
  };
  users: Array<{
    id: number;
    email: string;
    displayName: string | null;
    role: string;
    isActive: boolean;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: number;
    userEmail: string | null;
    action: string;
    resource: string;
    details: string | null;
    createdAt: string;
  }>;
  errorLogs: Array<{
    id: number;
    endpoint: string;
    model: string;
    status: string;
    errorMessage: string | null;
    createdAt: string;
  }>;
}

interface AdminProvidersData {
  image: {
    available: boolean;
    provider: string;
    kind: string;
    model: string;
    supportsConditioning?: boolean;
    note: string;
  };
  imageCandidates?: Array<{
    providerKind: string;
    provider: string;
    model: string;
    tier: 'free' | 'local' | 'paid';
    supportsConditioning: boolean;
  }>;
  discoveredGeminiImageModels?: string[];
  missingImageConfiguration?: string[];
  imageProviderHealth?: Array<{
    key: string;
    provider: string;
    model: string;
    consecutiveFailures: number;
    lastOkAt: string | null;
    lastFailureAt: string | null;
    lastHttpCode: number | null;
    lastError: string | null;
    coolingDown: boolean;
  }>;
  recentImageAttempts?: Array<{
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
  }>;
  tts: {
    available: boolean;
    provider: string;
    model: string;
    note: string;
  };
  music: {
    available: boolean;
    provider: string;
    model: string;
    note: string;
  };
  voice: {
    available: boolean;
    provider?: string;
    model?: string;
    note?: string;
  };
  envFlags: {
    hasGeminiKey: boolean;
    hasImageProviderUrl: boolean;
    hasImageProviderApiKey: boolean;
    hasHfToken: boolean;
    imageProviderModel: string | null;
    paidImageEnabled: boolean;
    hasTtsProviderUrl: boolean;
    hasMusicProviderUrl: boolean;
    paidMusicEnabled: boolean;
    paidVoiceEnabled: boolean;
    hasOllamaUrl?: boolean;
    hasOpenAiKey?: boolean;
    hasOpenAiCompat?: boolean;
    hasAnthropicKey?: boolean;
    hasDeepSeekKey?: boolean;
    hasQwenKey?: boolean;
    hasGroqKey?: boolean;
    hasOpenRouterKey?: boolean;
    paidLlmEnabled?: boolean;
  };
  externalProviders?: Array<{
    id: string;
    label: string;
    tier: string;
    configured: boolean;
    autoRoutingAllowed?: boolean;
    baseUrlConfigured: boolean;
    model: string | null;
    note: string;
  }>;
  router?: {
    paidLlmEnabled: boolean;
    health: Array<{
      key: string;
      provider: string;
      model: string;
      successCount: number;
      failureCount: number;
      consecutiveFailures: number;
      avgLatencyMs: number | null;
      lastErrorCode: string | null;
      coolingDown: boolean;
      cooldownRemainingSec: number;
    }>;
    recentDecisions: Array<{
      timestamp: string;
      taskType: string;
      complexity: string;
      selectedKey: string;
      finalKey: string;
      fallbackUsed: boolean;
      consensusUsed: boolean;
      ttftMs: number | null;
      totalDurationMs: number;
      ok: boolean;
    }>;
    qualitySignals?: Array<{
      model: string;
      up: number;
      down: number;
      approvalRate: number | null;
    }>;
  };
  setupGuide: {
    image: Array<{
      name: string;
      envVars: string[];
      notes: string;
    }>;
  };
}

interface AdminViewProps {
  onConfigUpdated: () => void;
  onOpenMobileMenu: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

export function AdminView({ onConfigUpdated, onOpenMobileMenu, onToast }: AdminViewProps) {
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [providers, setProviders] = useState<AdminProvidersData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'overview' | 'models' | 'providers' | 'settings' | 'users' | 'logs'>('overview');
  const [draft, setDraft] = useState<AdminOverviewData['settings'] | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingModelId, setTestingModelId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; message: string; latencyMs: number }>>({});
  const [testingImageProvider, setTestingImageProvider] = useState(false);
  const [imageProbeResult, setImageProbeResult] = useState<{
    ok: boolean;
    provider?: string;
    model?: string;
    httpCode?: number | null;
    width?: number | null;
    height?: number | null;
    bytesLength?: number;
    qualityScore?: number | null;
    latencyMs?: number;
    missingConfiguration?: string[];
    message: string;
  } | null>(null);
  const [diagnosingImages, setDiagnosingImages] = useState(false);
  const [imageDiagResult, setImageDiagResult] = useState<{
    checkedAt: string;
    activeCandidateCount: number;
    paidImageModelsEnabled: boolean;
    geminiImageModelsDetected: string[];
    summary: string;
    entries: Array<{
      provider: string;
      model: string;
      tier: 'free' | 'local' | 'paid';
      configured: boolean;
      available: boolean;
      reason: string;
      httpCode?: number | null;
    }>;
  } | null>(null);
  const [probingOllama, setProbingOllama] = useState(false);
  const [ollamaProbeResult, setOllamaProbeResult] = useState<{
    reachable: boolean;
    models?: string[];
    message?: string;
    error?: string;
  } | null>(null);
  const [testingAllProviders, setTestingAllProviders] = useState(false);
  const [allProviderResults, setAllProviderResults] = useState<
    Array<{
      provider: string;
      label: string;
      model: string | null;
      costTier: string;
      configured: boolean;
      autoRoutingAllowed: boolean;
      ok: boolean;
      latencyMs: number;
      message: string;
    }>
  >([]);

  const loadOverview = async () => {
    setLoading(true);
    try {
      const [overviewRes, providersRes] = await Promise.all([
        authFetch('/api/admin/overview'),
        authFetch('/api/admin/providers'),
      ]);
      const payload = await overviewRes.json();
      if (!overviewRes.ok) throw new Error(payload.error || 'Failed to load admin dashboard.');
      setData(payload);
      setDraft(payload.settings);
      if (providersRes.ok) {
        const provPayload = await providersRes.json();
        setProviders(provPayload);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Admin access error.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleTestImageProvider = async () => {
    setTestingImageProvider(true);
    try {
      const res = await authFetch('/api/admin/providers/test-image', { method: 'POST' });
      const result = await res.json();
      setImageProbeResult(result);
      onToast(result.ok ? 'Image provider probe succeeded.' : result.message || 'Image provider unavailable.', result.ok ? 'info' : 'error');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Probe failed.';
      setImageProbeResult({ ok: false, message: msg });
      onToast(msg, 'error');
    } finally {
      setTestingImageProvider(false);
    }
  };

  const handleDiagnoseImages = async () => {
    setDiagnosingImages(true);
    try {
      const res = await authFetch('/api/admin/providers/diagnose-images', { method: 'POST' });
      const result = await res.json();
      if (!res.ok) {
        throw new Error(result.error || 'Image diagnostics failed.');
      }
      setImageDiagResult(result);
      onToast('Image model diagnostics completed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Diagnostics failed.', 'error');
    } finally {
      setDiagnosingImages(false);
    }
  };

  const handleProbeOllama = async () => {
    setProbingOllama(true);
    try {
      const res = await authFetch('/api/admin/providers/probe-ollama', { method: 'POST' });
      const result = await res.json();
      setOllamaProbeResult(result);
      onToast(
        result.reachable
          ? `Ollama reachable (${result.models?.length ?? 0} model(s) detected).`
          : result.error || 'Ollama not reachable.',
        result.reachable ? 'info' : 'error'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Probe failed.';
      setOllamaProbeResult({ reachable: false, error: msg });
      onToast(msg, 'error');
    } finally {
      setProbingOllama(false);
    }
  };

  const handleTestAllProviders = async () => {
    setTestingAllProviders(true);
    try {
      const res = await authFetch('/api/admin/providers/test-all', { method: 'POST' });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Provider check failed.');
      setAllProviderResults(payload.results || []);
      const okCount = (payload.results || []).filter((r: { ok: boolean }) => r.ok).length;
      const cfgCount = (payload.results || []).filter((r: { configured: boolean }) => r.configured).length;
      onToast(`Live check complete: ${okCount}/${cfgCount} configured route(s) responded.`);
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Diagnostics failed.', 'error');
    } finally {
      setTestingAllProviders(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    try {
      const res = await authFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(draft),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Failed to save settings.');
      setData((cur) => (cur ? { ...cur, settings: payload.settings } : cur));
      onConfigUpdated();
      onToast('Global workspace settings saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Settings save failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUserToggle = async (id: number, patch: { role?: 'user' | 'admin'; isActive?: boolean }) => {
    try {
      const res = await authFetch(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Update failed.');
      setData((cur) =>
        cur ? { ...cur, users: cur.users.map((u) => (u.id === id ? { ...u, ...payload.user } : u)) } : cur
      );
      onToast('User updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update user.', 'error');
    }
  };

  const handleToggleModel = async (profileId: string, enabled: boolean) => {
    try {
      const res = await authFetch(`/api/admin/models/${encodeURIComponent(profileId)}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Model update failed.');
      setData((cur) =>
        cur
          ? {
              ...cur,
              models: cur.models.map((m) => (m.id === profileId ? payload.model : m)),
            }
          : cur
      );
      onConfigUpdated();
      onToast(`${payload.model.displayName || profileId} ${enabled ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update model.', 'error');
    }
  };

  const handleTestModel = async (profileId: string) => {
    setTestingModelId(profileId);
    try {
      const res = await authFetch(`/api/admin/models/${encodeURIComponent(profileId)}/test`, {
        method: 'POST',
      });
      const result = await res.json();
      setTestResults((cur) => ({ ...cur, [profileId]: result }));
      onToast(result.message, result.ok ? 'info' : 'error');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Connection test failed.', 'error');
    } finally {
      setTestingModelId(null);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[var(--bg-main)]">
      <header className="flex h-[56px] min-h-[56px] shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open menu"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <h1 className="truncate font-display text-sm font-semibold text-[var(--text-primary)]">
            Admin Dashboard
          </h1>
        </div>
        <button
          type="button"
          onClick={loadOverview}
          className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-input)] px-3 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-5xl space-y-6">
          {/* Segmented tabs */}
          <div className="flex w-full max-w-full items-center gap-1 overflow-x-auto no-scrollbar rounded-lg bg-[var(--bg-input)] p-1 sm:w-fit">
            {(
              [
                ['overview', 'Overview'],
                ['models', 'Models'],
                ['providers', 'AI Providers'],
                ['settings', 'Settings'],
                ['users', 'Users'],
                ['logs', 'Logs'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  tab === id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {loading || !data ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-muted)]">
              Loading live system metrics…
            </div>
          ) : tab === 'models' ? (
            <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Profile</th>
                    <th className="px-4 py-3 font-medium">Provider / Model</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Tier</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {data.models.map((m) => {
                    const tr = testResults[m.id];
                    const enabled = m.enabled !== false;
                    return (
                      <tr key={m.id}>
                        <td className="px-4 py-3 align-top">
                          <div className="font-semibold text-[var(--text-primary)]">{m.displayName || m.label}</div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{m.role}</div>
                          {m.capabilities && (
                            <div className="mt-1 text-[10px] text-[var(--text-secondary)]">
                              {m.capabilities.slice(0, 4).join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top">
                          <div className="text-[var(--text-primary)]">{m.provider || 'Hosted'}</div>
                          <div className="font-mono text-[11px] text-[var(--text-muted)]">{m.actualModel || m.id}</div>
                          {m.fallbackId && (
                            <div className="text-[10px] text-[var(--text-muted)]">Fallback: {m.fallbackId}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top">
                          <div
                            className={`font-medium ${
                              m.availability === 'available'
                                ? 'text-emerald-400'
                                : m.availability === 'limited_quota'
                                  ? 'text-amber-400'
                                  : 'text-orange-400'
                            }`}
                          >
                            {(m.availability || 'available').replace(/_/g, ' ')}
                          </div>
                          {tr && (
                            <div className={`mt-1 text-[10px] ${tr.ok ? 'text-emerald-400' : 'text-red-400'}`}>
                              {tr.ok ? `OK (${tr.latencyMs}ms)` : tr.message}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top uppercase text-[10px] text-[var(--text-secondary)]">
                          {m.costTier || 'free'}
                        </td>
                        <td className="px-4 py-3 align-top text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => handleTestModel(m.id)}
                            disabled={testingModelId === m.id}
                            className="rounded-md bg-[var(--bg-input)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
                          >
                            {testingModelId === m.id ? 'Testing…' : 'Test'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleModel(m.id, !enabled)}
                            className="rounded-md bg-[var(--bg-input)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--bg-surface-hover)]"
                          >
                            {enabled ? 'Disable' : 'Enable'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : tab === 'providers' ? (
            <div className="space-y-5">
              <AdminProviderKeysPanel
                onToast={onToast}
                onUpdated={() => {
                  void loadOverview();
                }}
              />
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                      Image Generation Provider
                    </h2>
                    <span
                      className={`text-xs font-medium ${
                        providers?.image.available ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {providers?.image.available ? 'Active' : 'Not configured'}
                    </span>
                  </div>
                  <dl className="space-y-1.5 text-xs">
                    <div className="flex justify-between gap-4">
                      <dt className="text-[var(--text-muted)]">Provider</dt>
                      <dd className="text-[var(--text-primary)] font-mono">{providers?.image.provider || 'None'}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-[var(--text-muted)]">Kind / Model</dt>
                      <dd className="text-[var(--text-primary)] font-mono text-right">
                        {providers?.image.kind || 'none'} / {providers?.image.model || 'none'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-[var(--text-muted)]">Conditioning (img2img)</dt>
                      <dd className="text-[var(--text-primary)]">{providers?.image.supportsConditioning ? 'Supported' : 'No'}</dd>
                    </div>
                  </dl>
                  {providers?.image.note && (
                    <p className="rounded-lg bg-[var(--bg-input)] p-2.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      {providers.image.note}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={testingImageProvider}
                      onClick={handleTestImageProvider}
                      className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                    >
                      {testingImageProvider ? 'Testing…' : 'Test Image Provider'}
                    </button>
                    <button
                      type="button"
                      disabled={diagnosingImages}
                      onClick={handleDiagnoseImages}
                      className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50"
                    >
                      {diagnosingImages ? 'Scanning…' : 'Diagnose Image Models'}
                    </button>
                    {imageProbeResult && (
                      <div className={`w-full rounded-lg bg-[var(--bg-input)] p-2.5 text-[11px] ${imageProbeResult.ok ? 'text-emerald-400' : 'text-amber-300'}`}>
                        <p>
                          {imageProbeResult.message}
                          {imageProbeResult.httpCode ? ` · HTTP ${imageProbeResult.httpCode}` : ''}
                          {typeof imageProbeResult.latencyMs === 'number' ? ` (${imageProbeResult.latencyMs}ms)` : ''}
                        </p>
                        {imageProbeResult.ok && imageProbeResult.width && imageProbeResult.height && (
                          <p className="mt-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                            {imageProbeResult.width}×{imageProbeResult.height} · {imageProbeResult.bytesLength ?? 0} bytes · Quality {imageProbeResult.qualityScore ?? '?'}/100
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                  {providers?.imageCandidates && providers.imageCandidates.length > 0 && (
                    <div className="space-y-1.5 pt-1 text-[11px]">
                      <h3 className="font-semibold text-[var(--text-secondary)]">
                        Active Failover Queue ({providers.imageCandidates.length})
                      </h3>
                      <div className="space-y-1">
                        {providers.imageCandidates.map((cand, i) => (
                          <div key={`${cand.providerKind}-${cand.model}-${i}`} className="flex items-center justify-between gap-2 rounded-md bg-[var(--bg-input)] px-2.5 py-1.5">
                            <span className="truncate text-[var(--text-primary)]">
                              <span className="font-mono text-[10px] text-[var(--text-muted)]">#{i + 1}</span> {cand.provider}{' '}
                              <span className="font-mono text-[10px] text-cyan-300">{cand.model}</span>
                            </span>
                            <span className="shrink-0 uppercase text-[10px] text-[var(--text-muted)]">
                              {cand.tier}{cand.supportsConditioning ? ' · img2img' : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {providers?.missingImageConfiguration && providers.missingImageConfiguration.length > 0 && (
                    <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-2.5 text-[10px] leading-relaxed text-amber-200/90">
                      <span className="font-semibold">Missing optional config:</span>{' '}
                      <span className="font-mono">{providers.missingImageConfiguration.join(' · ')}</span>
                    </div>
                  )}
                  {providers?.imageProviderHealth && providers.imageProviderHealth.length > 0 && (
                    <div className="space-y-1 pt-1 text-[10px]">
                      <h3 className="font-semibold text-[var(--text-secondary)]">Provider Health &amp; Cooldowns</h3>
                      <div className="divide-y divide-[var(--border-subtle)] rounded-md bg-[var(--bg-input)]">
                        {providers.imageProviderHealth.map((h) => (
                          <div key={h.key} className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
                            <span className="font-mono text-[var(--text-primary)]">{h.provider} / {h.model}</span>
                            <span className={h.coolingDown ? 'text-amber-300' : h.consecutiveFailures > 0 ? 'text-orange-300' : 'text-emerald-400'}>
                              {h.coolingDown ? 'Cooldown' : h.consecutiveFailures > 0 ? `${h.consecutiveFailures} fail` : 'Healthy'}
                              {h.lastHttpCode ? ` · HTTP ${h.lastHttpCode}` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {providers?.recentImageAttempts && providers.recentImageAttempts.length > 0 && (
                    <div className="space-y-1 pt-1 text-[10px]">
                      <h3 className="font-semibold text-[var(--text-secondary)]">Recent Image Attempts</h3>
                      <div className="max-h-40 overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-md bg-[var(--bg-input)]">
                        {providers.recentImageAttempts.slice(0, 10).map((att, idx) => (
                          <div key={`${att.timestamp}-${idx}`} className="px-2.5 py-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className={att.ok ? 'text-emerald-400' : 'text-amber-300'}>
                                {att.operation} · {att.provider} ({att.model})
                              </span>
                              <span className="font-mono text-[var(--text-muted)] tabular-nums">
                                {att.httpCode ? `HTTP ${att.httpCode} · ` : ''}{att.durationMs}ms
                              </span>
                            </div>
                            {att.errorMessage && (
                              <p className="mt-0.5 truncate text-[var(--text-muted)]">{att.errorMessage}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {imageDiagResult && (
                    <div className="mt-3 space-y-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 text-[11px]">
                      <p className="text-[var(--text-primary)] font-medium">{imageDiagResult.summary}</p>
                      <div className="space-y-1.5">
                        {imageDiagResult.entries.map((entry) => (
                          <div
                            key={`${entry.provider}-${entry.model}`}
                            className="flex flex-col gap-0.5 rounded-md bg-[var(--bg-surface)] px-2.5 py-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--text-primary)]">
                                {entry.provider}{' '}
                                <span className="font-normal uppercase text-[10px] text-[var(--text-muted)]">
                                  ({entry.tier})
                                </span>
                              </span>
                              <span
                                className={`text-[10px] font-medium ${
                                  entry.available
                                    ? 'text-emerald-400'
                                    : entry.httpCode === 429
                                      ? 'text-amber-300'
                                      : 'text-[var(--text-muted)]'
                                }`}
                              >
                                {entry.available
                                  ? 'Ready'
                                  : entry.httpCode
                                    ? `HTTP ${entry.httpCode}`
                                    : entry.configured
                                      ? 'Gated'
                                      : 'Not set'}
                              </span>
                            </div>
                            <span className="font-mono text-[10px] text-cyan-300">{entry.model}</span>
                            <span className="text-[10px] leading-relaxed text-[var(--text-secondary)]">
                              {entry.reason}
                            </span>
                          </div>
                        ))}
                      </div>
                      {imageDiagResult.geminiImageModelsDetected.length > 0 && (
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Detected Gemini image models:{' '}
                          <span className="font-mono text-[var(--text-secondary)]">
                            {imageDiagResult.geminiImageModelsDetected.join(', ')}
                          </span>
                        </p>
                      )}
                    </div>
                  )}
                </section>

                <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
                  <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                    Environment Configuration Flags
                  </h2>
                  <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                    {[
                      ['GEMINI_API_KEY', providers?.envFlags.hasGeminiKey],
                      ['IMAGE_PROVIDER_URL', providers?.envFlags.hasImageProviderUrl],
                      ['IMAGE_PROVIDER_API_KEY', providers?.envFlags.hasImageProviderApiKey],
                      ['HF_TOKEN', providers?.envFlags.hasHfToken],
                      ['ENABLE_PAID_IMAGE_MODELS', providers?.envFlags.paidImageEnabled],
                      ['TTS_PROVIDER_URL', providers?.envFlags.hasTtsProviderUrl],
                      ['MUSIC_PROVIDER_URL', providers?.envFlags.hasMusicProviderUrl],
                      ['ENABLE_PAID_MUSIC_MODELS', providers?.envFlags.paidMusicEnabled],
                      ['ENABLE_PAID_VOICE_MODELS', providers?.envFlags.paidVoiceEnabled],
                      ['ENABLE_PAID_LLM_PROVIDERS', providers?.envFlags.paidLlmEnabled],
                      ['OLLAMA_BASE_URL', providers?.envFlags.hasOllamaUrl],
                      ['OPENAI_API_KEY', providers?.envFlags.hasOpenAiKey],
                      ['OPENAI_COMPAT_BASE_URL', providers?.envFlags.hasOpenAiCompat],
                      ['ANTHROPIC_API_KEY', providers?.envFlags.hasAnthropicKey],
                      ['DEEPSEEK_API_KEY', providers?.envFlags.hasDeepSeekKey],
                      ['QWEN_API_KEY', providers?.envFlags.hasQwenKey],
                    ].map(([label, enabled]) => (
                      <div key={String(label)} className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5">
                        <dt className="truncate font-mono text-[10px] text-[var(--text-secondary)]">{String(label)}</dt>
                        <dd className={`text-[10px] font-medium ${enabled ? 'text-emerald-400' : 'text-[var(--text-muted)]'}`}>
                          {enabled ? 'Set' : 'Unset'}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {providers?.envFlags.imageProviderModel && (
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      IMAGE_PROVIDER_MODEL: <span className="font-mono text-[var(--text-primary)]">{providers.envFlags.imageProviderModel}</span>
                    </p>
                  )}
                </section>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {[
                  { title: 'Voice / TTS', info: providers?.tts },
                  { title: 'Music / Singing', info: providers?.music },
                  { title: 'Live Voice', info: providers?.voice },
                ].map(({ title, info }) => (
                  <section key={title} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-xs font-semibold text-[var(--text-primary)]">{title}</h3>
                      <span className={`text-[11px] font-medium ${info?.available ? 'text-emerald-400' : 'text-amber-400'}`}>
                        {info?.available ? 'Active' : 'Unavailable'}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                      {info?.provider || 'None'}{info?.model ? ` · ${info.model}` : ''}
                    </p>
                    {info?.note && (
                      <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">{info.note}</p>
                    )}
                  </section>
                ))}
              </div>

              {providers?.externalProviders && providers.externalProviders.length > 0 && (
                <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                        Multi-AI Smart Router &amp; Providers
                      </h2>
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                        Free-tier and local providers are prioritized. Paid APIs stay paused unless ENABLE_PAID_LLM_PROVIDERS=true.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={testingAllProviders}
                        onClick={handleTestAllProviders}
                        className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                      >
                        {testingAllProviders ? 'Testing…' : 'Test All Connections'}
                      </button>
                      <button
                        type="button"
                        disabled={probingOllama}
                        onClick={handleProbeOllama}
                        className="rounded-lg bg-[var(--bg-input)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
                      >
                        {probingOllama ? 'Probing Ollama…' : 'Probe Local Ollama'}
                      </button>
                    </div>
                  </div>

                  {ollamaProbeResult && (
                    <p className={`rounded-lg bg-[var(--bg-input)] p-2.5 text-[11px] ${ollamaProbeResult.reachable ? 'text-emerald-400' : 'text-amber-300'}`}>
                      {ollamaProbeResult.reachable
                        ? `Ollama online — ${(ollamaProbeResult.models || []).length} model(s): ${(ollamaProbeResult.models || []).slice(0, 5).join(', ') || 'none pulled yet'}`
                        : ollamaProbeResult.error || ollamaProbeResult.message || 'Ollama not configured or unreachable.'}
                    </p>
                  )}

                  {allProviderResults.length > 0 && (
                    <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)]">
                      <table className="w-full text-left text-[11px]">
                        <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                          <tr>
                            <th className="px-3 py-2 font-medium">Route</th>
                            <th className="px-3 py-2 font-medium">Tier</th>
                            <th className="px-3 py-2 font-medium">Status</th>
                            <th className="px-3 py-2 font-medium text-right">Latency</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                          {allProviderResults.map((r) => (
                            <tr key={`${r.provider}:${r.model || 'none'}`}>
                              <td className="px-3 py-2">
                                <div className="font-medium text-[var(--text-primary)]">{r.label}</div>
                                <div className="font-mono text-[10px] text-[var(--text-muted)]">{r.model || '—'}</div>
                              </td>
                              <td className="px-3 py-2 uppercase text-[10px] text-[var(--text-secondary)]">
                                {r.costTier}
                                {!r.autoRoutingAllowed && r.configured ? ' (gated)' : ''}
                              </td>
                              <td className="px-3 py-2">
                                <span className={r.ok ? 'text-emerald-400' : r.configured ? 'text-amber-300' : 'text-[var(--text-muted)]'}>
                                  {r.message}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-[var(--text-secondary)] tabular-nums">
                                {r.latencyMs > 0 ? `${r.latencyMs}ms` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                    {providers.externalProviders.map((ep) => (
                      <div key={ep.id} className="rounded-lg bg-[var(--bg-input)] p-3.5 space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">{ep.label}</span>
                          <span
                            className={`text-[10px] font-medium ${
                              ep.configured && ep.autoRoutingAllowed !== false
                                ? 'text-emerald-400'
                                : ep.configured
                                  ? 'text-amber-300'
                                  : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {ep.configured
                              ? ep.autoRoutingAllowed === false
                                ? 'Gated (paid off)'
                                : 'Active'
                              : 'Not set'}
                          </span>
                        </div>
                        <p className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
                          {ep.tier.replace(/_/g, ' ')}{ep.model ? ` · ${ep.model}` : ''}
                        </p>
                        <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">{ep.note}</p>
                      </div>
                    ))}
                  </div>

                  {providers.router && providers.router.recentDecisions.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                        Recent Smart Router Decisions
                      </h3>
                      <div className="max-h-48 overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-lg bg-[var(--bg-input)] text-[11px]">
                        {providers.router.recentDecisions.slice(0, 12).map((d, idx) => (
                          <div key={`${d.timestamp}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                            <span className="text-[var(--text-primary)]">
                              <span className="font-medium capitalize">{d.taskType}</span> · {d.complexity}
                              {d.consensusUsed ? ' · Verified (2 routes)' : ''}
                              {d.fallbackUsed ? ' · Fallback' : ''}
                            </span>
                            <span className="font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
                              {d.finalKey} · {d.totalDurationMs}ms
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {providers.router?.qualitySignals && providers.router.qualitySignals.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div>
                        <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                          Feedback Quality Signals
                        </h3>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Ratings gently tune routing priority scores between configured models (does not retrain foundation models).
                        </p>
                      </div>
                      <div className="divide-y divide-[var(--border-subtle)] rounded-lg bg-[var(--bg-input)] text-[11px]">
                        {providers.router.qualitySignals.map((sig) => (
                          <div key={sig.model} className="flex items-center justify-between gap-2 px-3 py-2">
                            <span className="font-mono text-[11px] text-[var(--text-primary)]">{sig.model}</span>
                            <span className="font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
                              +{sig.up} / -{sig.down}
                              {sig.approvalRate !== null ? ` · ${sig.approvalRate}%` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}

              <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
                <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                  Supported Image Provider Setup Reference
                </h2>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {(providers?.setupGuide.image || []).map((item) => (
                    <div key={item.name} className="rounded-lg bg-[var(--bg-input)] p-3.5 space-y-1.5 text-xs">
                      <div className="font-semibold text-[var(--text-primary)]">{item.name}</div>
                      <div className="font-mono text-[10px] text-[var(--accent)]">
                        {item.envVars.join(' · ')}
                      </div>
                      <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">{item.notes}</p>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          ) : tab === 'overview' ? (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[
                  { label: 'Total users', value: data.stats.totalUsers },
                  { label: 'Active users', value: data.stats.activeUsers },
                  { label: 'Conversations', value: data.stats.totalConversations },
                  { label: 'Messages', value: data.stats.totalMessages },
                  { label: 'AI requests', value: data.stats.totalRequests },
                  { label: 'Failed requests', value: data.stats.failedRequests },
                  { label: 'Avg response', value: `${data.stats.avgResponseMs} ms` },
                  { label: 'Documents', value: data.stats.totalDocuments },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                  >
                    <p className="text-xs text-[var(--text-muted)]">{stat.label}</p>
                    <p className="mt-1 font-display text-2xl font-semibold text-[var(--text-primary)] tabular-nums">
                      {stat.value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                  <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                    Host runtime
                  </h2>
                  <dl className="mt-3 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-[var(--text-muted)]">Platform</dt>
                      <dd className="text-[var(--text-primary)] font-mono">
                        {data.system.platform} / {data.system.arch} · Node {data.system.nodeVersion}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[var(--text-muted)]">CPU cores / Load (1m)</dt>
                      <dd className="text-[var(--text-primary)] tabular-nums">
                        {data.system.cpuCores} cores · {data.system.loadAvg1m}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[var(--text-muted)]">RAM usage</dt>
                      <dd className="text-[var(--text-primary)] tabular-nums">
                        {data.system.memoryUsedMb} / {data.system.memoryTotalMb} MB ({data.system.memoryUsedPct}%)
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[var(--text-muted)]">Uptime</dt>
                      <dd className="text-[var(--text-primary)] tabular-nums">
                        {Math.floor(data.system.uptimeSeconds / 60)} min {data.system.uptimeSeconds % 60}s
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[var(--text-muted)]">Active streams</dt>
                      <dd className="text-[var(--text-primary)] tabular-nums">
                        {data.system.activeStreamCount}
                      </dd>
                    </div>
                  </dl>
                </section>

                <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                  <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                    Services
                  </h2>
                  <dl className="mt-3 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-[var(--text-muted)]">Database (PostgreSQL)</dt>
                      <dd className="text-emerald-500 font-medium capitalize">{data.system.databaseStatus}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[var(--text-muted)]">AI engine</dt>
                      <dd className="text-[var(--text-primary)] capitalize">
                        {data.system.aiEngineStatus.replace('_', ' ')}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[var(--text-muted)]">Web search</dt>
                      <dd className="text-[var(--text-primary)] capitalize">{data.system.searchServiceStatus}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[var(--text-muted)]">Default model</dt>
                      <dd className="text-[var(--text-primary)] font-mono">{data.settings.defaultModel}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[var(--text-muted)]">Saved memories</dt>
                      <dd className="text-[var(--text-primary)] tabular-nums">{data.stats.totalMemories}</dd>
                    </div>
                  </dl>
                </section>
              </div>
            </>
          ) : tab === 'settings' && draft ? (
            <form
              onSubmit={handleSaveSettings}
              className="space-y-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <label className="space-y-1 text-xs">
                  <span className="text-[var(--text-muted)]">Application name</span>
                  <input
                    type="text"
                    value={draft.appName}
                    onChange={(e) => setDraft({ ...draft, appName: e.target.value })}
                    className="w-full rounded-lg bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-[var(--text-muted)]">Logo monogram</span>
                  <input
                    type="text"
                    maxLength={3}
                    value={draft.logoText}
                    onChange={(e) => setDraft({ ...draft, logoText: e.target.value })}
                    className="w-full rounded-lg bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-[var(--text-muted)]">Accent hex</span>
                  <input
                    type="text"
                    value={draft.accentColor}
                    onChange={(e) => setDraft({ ...draft, accentColor: e.target.value })}
                    className="w-full rounded-lg bg-[var(--bg-input)] px-3 py-2 font-mono text-sm text-[var(--text-primary)] focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <label className="space-y-1 text-xs">
                  <span className="text-[var(--text-muted)]">Default model</span>
                  <select
                    value={draft.defaultModel}
                    onChange={(e) => setDraft({ ...draft, defaultModel: e.target.value })}
                    className="w-full rounded-lg bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none"
                  >
                    {data.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-[var(--text-muted)]">Context messages limit</span>
                  <input
                    type="number"
                    min={4}
                    max={50}
                    value={draft.maxContextMessages}
                    onChange={(e) => setDraft({ ...draft, maxContextMessages: Number(e.target.value) })}
                    className="w-full rounded-lg bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] tabular-nums focus:outline-none"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-[var(--text-muted)]">Rate limit (req/min)</span>
                  <input
                    type="number"
                    min={5}
                    max={200}
                    value={draft.maxRequestsPerMinute}
                    onChange={(e) => setDraft({ ...draft, maxRequestsPerMinute: Number(e.target.value) })}
                    className="w-full rounded-lg bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] tabular-nums focus:outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1 text-xs">
                <span className="text-[var(--text-muted)]">Global system instructions</span>
                <textarea
                  rows={4}
                  value={draft.systemInstructions}
                  onChange={(e) => setDraft({ ...draft, systemInstructions: e.target.value })}
                  className="w-full rounded-lg bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                {(
                  [
                    ['memoryEnabled', 'Memory'],
                    ['webSearchEnabled', 'Web Search'],
                    ['voiceEnabled', 'Voice'],
                    ['visionEnabled', 'Vision'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={draft[key]}
                      onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{saving ? 'Saving…' : 'Save Settings'}</span>
                </button>
              </div>
            </form>
          ) : tab === 'users' ? (
            <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-3 font-medium">User</th>
                    <th className="px-4 py-3 font-medium">Role</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Joined</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {data.users.map((u) => (
                    <tr key={u.id} className="hover:bg-[var(--bg-surface-hover)]">
                      <td className="px-4 py-3">
                        <div className="font-medium text-[var(--text-primary)]">{u.displayName ?? 'User'}</div>
                        <div className="text-[var(--text-muted)]">{u.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={u.role}
                          onChange={(e) =>
                            handleUserToggle(u.id, { role: e.target.value as 'user' | 'admin' })
                          }
                          className="rounded bg-[var(--bg-input)] px-2 py-1 text-xs text-[var(--text-primary)]"
                        >
                          <option value="user">user</option>
                          <option value="admin">admin</option>
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => handleUserToggle(u.id, { isActive: !u.isActive })}
                          className="text-xs font-medium text-[var(--accent)] hover:underline"
                        >
                          {u.isActive ? 'Active (Disable)' : 'Disabled (Enable)'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-[var(--text-muted)] tabular-nums">
                        {new Date(u.createdAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <h2 className="border-b border-[var(--border-subtle)] px-4 py-3 font-display text-sm font-semibold text-[var(--text-primary)]">
                  Audit logs
                </h2>
                <div className="divide-y divide-[var(--border-subtle)] max-h-96 overflow-y-auto">
                  {data.auditLogs.length === 0 ? (
                    <p className="p-4 text-xs text-[var(--text-muted)]">No audit events yet.</p>
                  ) : (
                    data.auditLogs.map((log) => (
                      <div key={log.id} className="px-4 py-3 text-xs">
                        <div className="flex justify-between">
                          <span className="font-medium text-[var(--text-primary)]">
                            {log.action} · {log.resource}
                          </span>
                          <span className="text-[var(--text-muted)] tabular-nums">
                            {new Date(log.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[var(--text-muted)]">
                          {log.userEmail ?? 'system'} {log.details ? `— ${log.details}` : ''}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <h2 className="border-b border-[var(--border-subtle)] px-4 py-3 font-display text-sm font-semibold text-[var(--text-primary)]">
                  Error & interruption logs
                </h2>
                <div className="divide-y divide-[var(--border-subtle)] max-h-96 overflow-y-auto">
                  {data.errorLogs.length === 0 ? (
                    <p className="p-4 text-xs text-[var(--text-muted)]">No errors recorded.</p>
                  ) : (
                    data.errorLogs.map((log) => (
                      <div key={log.id} className="px-4 py-3 text-xs">
                        <div className="flex justify-between">
                          <span className="font-medium text-red-500">
                            {log.status} · {log.model}
                          </span>
                          <span className="text-[var(--text-muted)] tabular-nums">
                            {new Date(log.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[var(--text-secondary)]">
                          {log.errorMessage ?? 'Interrupted by client.'}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
