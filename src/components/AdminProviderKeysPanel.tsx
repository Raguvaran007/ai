import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wifi,
  AlertCircle,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';

interface VaultKeyItem {
  key: string;
  label: string;
  providerId: string;
  category: 'Core AI' | 'Image & Media' | 'Reasoning & Chat' | 'Audio & Local';
  secret: boolean;
  isUrl: boolean;
  tier: 'free' | 'free_or_custom' | 'local' | 'paid_opt_in';
  defaultModel: string;
  hint: string;
  configured: boolean;
  source: 'vault' | 'env' | 'unset';
  masked: string;
}

interface CapabilityItem {
  id: string;
  label: string;
  status: 'active' | 'limited' | 'unavailable';
  provider: string;
  reason: string;
}

interface VaultSummary {
  ok: boolean;
  freeOnlyMode: boolean;
  updatedAt: string;
  defaults: Record<string, string>;
  keys: VaultKeyItem[];
  capabilities: CapabilityItem[];
  defaultOptions: {
    chat: string[];
    image: string[];
    voice: string[];
    music: string[];
    local: string[];
  };
}

interface TestResult {
  ok: boolean;
  providerId: string;
  httpCode: number | null;
  model: string | null;
  latencyMs: number;
  quotaStatus: string;
  message: string;
}

interface AdminProviderKeysPanelProps {
  onToast: (msg: string, kind?: 'info' | 'error') => void;
  onUpdated?: () => void;
}

const CATEGORIES: VaultKeyItem['category'][] = [
  'Core AI',
  'Image & Media',
  'Reasoning & Chat',
  'Audio & Local',
];

const ROUTE_ROWS: Array<{ field: string; label: string; optionGroup: keyof VaultSummary['defaultOptions'] }> = [
  { field: 'chat', label: 'Default Chat', optionGroup: 'chat' },
  { field: 'instant', label: 'Helium Instant', optionGroup: 'chat' },
  { field: 'reasoning', label: 'Thinking / Reasoning', optionGroup: 'chat' },
  { field: 'coding', label: 'Developer / Coding', optionGroup: 'chat' },
  { field: 'image', label: 'Image Generation', optionGroup: 'image' },
  { field: 'imageEdit', label: 'Image Editing', optionGroup: 'image' },
  { field: 'vision', label: 'Vision / OCR', optionGroup: 'chat' },
  { field: 'voice', label: 'Voice / TTS', optionGroup: 'voice' },
  { field: 'liveVoice', label: 'Live Voice', optionGroup: 'voice' },
  { field: 'music', label: 'Music / Audio', optionGroup: 'music' },
  { field: 'local', label: 'Local / Offline', optionGroup: 'local' },
];

export function AdminProviderKeysPanel({ onToast, onUpdated }: AdminProviderKeysPanelProps) {
  const [summary, setSummary] = useState<VaultSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({});
  const [savingDefaults, setSavingDefaults] = useState(false);

  const loadVault = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/providers/keys');
      const data = (await res.json()) as VaultSummary & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not load API configuration.');
      }
      setSummary(data);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not load API configuration.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadVault();
  }, [loadVault]);

  const handleSaveKey = async (item: VaultKeyItem) => {
    const val = (drafts[item.key] || '').trim();
    if (!val) {
      onToast(`Enter a value for ${item.key} first.`, 'error');
      return;
    }
    setBusyKey(item.key);
    try {
      const res = await authFetch('/api/admin/providers/keys', {
        method: 'PUT',
        body: JSON.stringify({ key: item.key, value: val }),
      });
      const data = (await res.json()) as { ok?: boolean; vault?: VaultSummary; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Failed to save ${item.key}.`);
      }
      setDrafts((cur) => ({ ...cur, [item.key]: '' }));
      if (data.vault) setSummary(data.vault);
      onToast(`${item.key} saved encrypted on server.`);
      onUpdated?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveKey = async (item: VaultKeyItem) => {
    setBusyKey(item.key);
    try {
      const res = await authFetch(`/api/admin/providers/keys/${encodeURIComponent(item.key)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { ok?: boolean; vault?: VaultSummary; revertedToEnv?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Failed to remove ${item.key}.`);
      }
      if (data.vault) setSummary(data.vault);
      onToast(
        data.revertedToEnv
          ? `${item.key} removed from vault (reverted to host env value).`
          : `${item.key} removed from vault.`
      );
      onUpdated?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Remove failed.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleTestProvider = async (providerId: string) => {
    setTestingProvider(providerId);
    try {
      const res = await authFetch(`/api/admin/providers/test/${encodeURIComponent(providerId)}`, {
        method: 'POST',
      });
      const result = (await res.json()) as TestResult;
      setTestResults((cur) => ({ ...cur, [providerId]: result }));
      onToast(result.message, result.ok ? 'info' : 'error');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection test failed.';
      setTestResults((cur) => ({
        ...cur,
        [providerId]: {
          ok: false,
          providerId,
          httpCode: null,
          model: null,
          latencyMs: 0,
          quotaStatus: 'error',
          message: msg,
        },
      }));
      onToast(msg, 'error');
    } finally {
      setTestingProvider(null);
    }
  };

  const handleToggleFreeOnly = async () => {
    if (!summary) return;
    const next = !summary.freeOnlyMode;
    setSavingDefaults(true);
    try {
      const res = await authFetch('/api/admin/providers/defaults', {
        method: 'PUT',
        body: JSON.stringify({ freeOnlyMode: next }),
      });
      const data = (await res.json()) as VaultSummary & { error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not update billing guard.');
      setSummary(data);
      onToast(
        next
          ? 'Free-Only Mode enabled. Paid providers are paused.'
          : 'Free-Only Mode disabled. Paid keys will only run if configured.'
      );
      onUpdated?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    } finally {
      setSavingDefaults(false);
    }
  };

  const handleSetDefaultRoute = async (field: string, value: string) => {
    if (!summary) return;
    setSavingDefaults(true);
    try {
      const res = await authFetch('/api/admin/providers/defaults', {
        method: 'PUT',
        body: JSON.stringify({ defaults: { [field]: value } }),
      });
      const data = (await res.json()) as VaultSummary & { error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not save default route.');
      setSummary(data);
      onToast(`Default ${field} provider set to ${value}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    } finally {
      setSavingDefaults(false);
    }
  };

  if (loading && !summary) {
    return (
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-xs text-[var(--text-muted)] flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
        <span>Loading encrypted API configuration…</span>
      </section>
    );
  }

  if (!summary) return null;

  const configuredCount = summary.keys.filter((k) => k.configured).length;

  return (
    <div className="space-y-5">
      {/* Header & Free-Only Protection Banner */}
      <section className="rounded-xl border border-cyan-500/30 bg-[var(--bg-surface)] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-[var(--text-primary)]">
              <KeyRound className="h-4 w-4 text-cyan-400" />
              <span>API Configuration (Encrypted Server Vault)</span>
            </h2>
            <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
              {configuredCount} of {summary.keys.length} supported keys configured. Credentials are encrypted with AES-256-GCM on the server, never exposed unmasked, and never stored in browser storage.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={savingDefaults}
              onClick={handleToggleFreeOnly}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                summary.freeOnlyMode
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{summary.freeOnlyMode ? 'Free-Only Mode: ON' : 'Free-Only Mode: OFF'}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadVault()}
              className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-input)] px-3 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* 15 Intelligence Modes Live Status */}
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
            Intelligence Mode Readiness (15 Modes)
          </h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {summary.capabilities.map((cap) => (
              <div
                key={cap.id}
                title={`${cap.provider}: ${cap.reason}`}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-2 space-y-0.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-[11px] font-semibold text-[var(--text-primary)]">
                    {cap.label}
                  </span>
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      cap.status === 'active'
                        ? 'bg-emerald-400'
                        : cap.status === 'limited'
                          ? 'bg-amber-400'
                          : 'bg-slate-500'
                    }`}
                  />
                </div>
                <p className="truncate text-[10px] text-[var(--text-muted)]">{cap.provider}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Default Provider Routing */}
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
        <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
          Default Provider Routing
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {ROUTE_ROWS.map((row) => (
            <label key={row.field} className="space-y-1 text-xs">
              <span className="text-[11px] text-[var(--text-muted)]">{row.label}</span>
              <select
                value={summary.defaults[row.field] || 'gemini'}
                disabled={savingDefaults}
                onChange={(e) => void handleSetDefaultRoute(row.field, e.target.value)}
                className="w-full rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-cyan-500/60"
              >
                {summary.defaultOptions[row.optionGroup].map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </section>

      {/* Grouped API Keys */}
      {CATEGORIES.map((category) => {
        const group = summary.keys.filter((k) => k.category === category);
        return (
          <section
            key={category}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3"
          >
            <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">{category}</h3>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {group.map((item) => {
                const tr = testResults[item.providerId];
                const isBusy = busyKey === item.key;
                const isTesting = testingProvider === item.providerId;
                return (
                  <div
                    key={item.key}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            {item.label}
                          </span>
                          {item.tier === 'paid_opt_in' && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-medium uppercase text-amber-300">
                              <Lock className="h-2.5 w-2.5" />
                              Paid Opt-In
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-[10px] text-cyan-300/90">{item.key}</p>
                      </div>
                      <span
                        className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-medium ${
                          item.configured
                            ? item.source === 'vault'
                              ? 'bg-cyan-500/15 text-cyan-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-white/5 text-[var(--text-muted)]'
                        }`}
                      >
                        {item.configured
                          ? `${item.source === 'vault' ? 'Vault' : 'Env'} · ${item.masked}`
                          : 'Not Set'}
                      </span>
                    </div>

                    <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">{item.hint}</p>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type={item.secret ? 'password' : 'text'}
                        autoComplete="off"
                        value={drafts[item.key] || ''}
                        onChange={(e) => setDrafts((cur) => ({ ...cur, [item.key]: e.target.value }))}
                        placeholder={
                          item.configured
                            ? `Enter new value to update (${item.masked})`
                            : item.isUrl
                              ? 'https://...'
                              : 'Paste key...'
                        }
                        className="min-w-[160px] flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-cyan-500/60"
                      />
                      <button
                        type="button"
                        disabled={isBusy || !(drafts[item.key] || '').trim()}
                        onClick={() => void handleSaveKey(item)}
                        className="rounded-md bg-[var(--accent)] px-2.5 py-1.5 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-40"
                      >
                        {isBusy ? 'Saving…' : item.configured ? 'Update' : 'Add'}
                      </button>
                      <button
                        type="button"
                        disabled={isTesting}
                        onClick={() => void handleTestProvider(item.providerId)}
                        className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
                        title={`Test live connection for ${item.providerId}`}
                      >
                        {isTesting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wifi className="h-3 w-3 text-cyan-400" />}
                        <span>Test</span>
                      </button>
                      {item.source === 'vault' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRemoveKey(item)}
                          className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-red-500/15 hover:text-red-400"
                          title={`Remove ${item.key} from vault`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    {tr && (
                      <div
                        className={`flex items-start gap-1.5 rounded-md px-2.5 py-1.5 text-[10px] ${
                          tr.ok
                            ? 'bg-emerald-500/10 text-emerald-300'
                            : tr.quotaStatus === 'gated'
                              ? 'bg-amber-500/10 text-amber-200'
                              : 'bg-red-500/10 text-red-300'
                        }`}
                      >
                        {tr.ok ? (
                          <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" />
                        ) : (
                          <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
                        )}
                        <span className="leading-relaxed">
                          {tr.message}
                          {tr.httpCode ? ` · HTTP ${tr.httpCode}` : ''}
                          {tr.latencyMs > 0 ? ` · ${tr.latencyMs}ms` : ''}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
