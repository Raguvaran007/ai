import { useEffect, useState } from 'react';
import { Menu, RefreshCw, Save } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { ModelInfo } from '../types.ts';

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

interface AdminViewProps {
  onConfigUpdated: () => void;
  onOpenMobileMenu: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

export function AdminView({ onConfigUpdated, onOpenMobileMenu, onToast }: AdminViewProps) {
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'overview' | 'models' | 'settings' | 'users' | 'logs'>('overview');
  const [draft, setDraft] = useState<AdminOverviewData['settings'] | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingModelId, setTestingModelId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; message: string; latencyMs: number }>>({});

  const loadOverview = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/overview');
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Failed to load admin dashboard.');
      setData(payload);
      setDraft(payload.settings);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Admin access error.', 'error');
    } finally {
      setLoading(false);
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
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] md:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <h1 className="font-display text-sm font-semibold text-[var(--text-primary)]">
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
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--bg-input)] p-1 w-fit">
            {(['overview', 'models', 'settings', 'users', 'logs'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                  tab === t
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t}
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
