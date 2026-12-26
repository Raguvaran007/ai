import { useState } from 'react';
import { Download, Menu, Moon, Sun, Trash2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { ReasoningMode, UserPreferences, UserProfile, WorkspaceConfig } from '../types.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface SettingsViewProps {
  config: WorkspaceConfig;
  user: UserProfile;
  preferences: UserPreferences;
  onUpdatePreference: (patch: Partial<UserPreferences>) => Promise<void>;
  onAccountDeleted: () => void;
  onOpenMobileMenu: () => void;
  onOpenInstall?: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

const ACCENT_PRESETS = ['#8B5CF6', '#6366F1', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899'];

export function SettingsView({
  config,
  user,
  preferences,
  onUpdatePreference,
  onAccountDeleted,
  onOpenMobileMenu,
  onOpenInstall,
  onToast,
}: SettingsViewProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);

  const handleExportData = async () => {
    setExporting(true);
    try {
      const res = await authFetch('/api/me/export');
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Could not export account data.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vektor-ai-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast('Your data export has downloaded.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Export failed.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      const res = await authFetch('/api/me', { method: 'DELETE' });
      if (!res.ok) throw new Error('Account deletion failed.');
      onToast('Account and personal data deleted.');
      onAccountDeleted();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not delete account.', 'error');
      setDeleting(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[var(--bg-main)]">
      <header className="flex h-[56px] min-h-[56px] shrink-0 items-center gap-2.5 border-b border-[var(--border-subtle)] px-3 sm:px-4">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open menu"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>
        <h1 className="truncate font-display text-sm font-semibold text-[var(--text-primary)]">Settings</h1>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-2xl space-y-6">
          {/* Appearance */}
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">Appearance</h2>
            <div className="mt-4 space-y-4">
              <div className="flex flex-col items-start gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm text-[var(--text-primary)]">Theme</p>
                  <p className="text-xs text-[var(--text-muted)]">Switch between dark and light workspace surfaces</p>
                </div>
                <div className="flex shrink-0 items-center gap-1 rounded-lg bg-[var(--bg-input)] p-1">
                  <button
                    type="button"
                    onClick={() => onUpdatePreference({ theme: 'dark' })}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      preferences.theme === 'dark'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <Moon className="h-3.5 w-3.5" />
                    <span>Dark</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdatePreference({ theme: 'light' })}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      preferences.theme === 'light'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <Sun className="h-3.5 w-3.5" />
                    <span>Light</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col items-start gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm text-[var(--text-primary)]">Accent color</p>
                  <p className="text-xs text-[var(--text-muted)]">Customize your personal highlight color</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {ACCENT_PRESETS.map((hex) => {
                    const active = (preferences.accentColor ?? config.accentColor).toLowerCase() === hex.toLowerCase();
                    return (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => onUpdatePreference({ accentColor: hex })}
                        aria-label={`Accent ${hex}`}
                        className={`h-6 w-6 rounded-full transition-transform ${
                          active ? 'scale-110 ring-2 ring-[var(--text-primary)] ring-offset-2 ring-offset-[var(--bg-surface)]' : ''
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Assistant Defaults */}
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">Assistant defaults</h2>
            <div className="mt-4 space-y-4">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div>
                  <p className="text-sm text-[var(--text-primary)]">Default model</p>
                  <p className="text-xs text-[var(--text-muted)]">Used when opening new conversations</p>
                </div>
                <select
                  value={preferences.defaultModel}
                  onChange={(e) => onUpdatePreference({ defaultModel: e.target.value })}
                  className="w-full rounded-lg bg-[var(--bg-input)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none sm:w-auto"
                >
                  {config.models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div>
                  <p className="text-sm text-[var(--text-primary)]">Reasoning mode</p>
                  <p className="text-xs text-[var(--text-muted)]">Balance speed vs depth of research and tools</p>
                </div>
                <select
                  value={preferences.defaultMode}
                  onChange={(e) => onUpdatePreference({ defaultMode: e.target.value as ReasoningMode })}
                  className="w-full rounded-lg bg-[var(--bg-input)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none sm:w-auto"
                >
                  <option value="instant">Instant</option>
                  <option value="standard">Standard</option>
                  <option value="deep_research">Deep Research</option>
                </select>
              </div>

              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm text-[var(--text-primary)]">Response language</p>
                  <p className="text-xs text-[var(--text-muted)]">Automatic detection supports English and Tamil</p>
                </div>
                <select
                  value={preferences.preferredLanguage}
                  onChange={(e) =>
                    onUpdatePreference({ preferredLanguage: e.target.value as 'auto' | 'en' | 'ta' })
                  }
                  className="rounded-lg bg-[var(--bg-input)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none"
                >
                  <option value="auto">Auto-detect</option>
                  <option value="en">English</option>
                  <option value="ta">Tamil</option>
                </select>
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-4">
                <div>
                  <p className="text-sm text-[var(--text-primary)]">Long-term memory</p>
                  <p className="text-xs text-[var(--text-muted)]">Include saved memories during future conversations</p>
                </div>
                <input
                  type="checkbox"
                  checked={preferences.memoryEnabled}
                  onChange={(e) => onUpdatePreference({ memoryEnabled: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
              </label>
            </div>
          </section>

          {/* Optional 18+ Mature Mode (global across Assistant, Companion, Studio, Voice) */}
          <MatureModeSection
            preferences={preferences}
            onUpdatePreference={onUpdatePreference}
            onToast={onToast}
          />

          {/* App & Downloads */}
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
              App &amp; Downloads
            </h2>
            <p className="mt-1.5 text-xs text-[var(--text-muted)]">
              Install Vektor AI as a standalone web app or check the Android APK build status.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <PWAInstallButton compact />
              {onOpenInstall && (
                <button
                  type="button"
                  onClick={onOpenInstall}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Open Install Page</span>
                </button>
              )}
            </div>
          </section>

          {/* Account */}
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">Account</h2>
            <p className="mt-2 text-xs text-[var(--text-secondary)]">
              {(() => {
                const contact = user.email || user.phoneNumber || '';
                const label = user.displayName || contact || 'User';
                return contact && contact !== label
                  ? `Signed in as ${label} (${contact}) · Role: ${user.role}`
                  : `Signed in as ${label} · Role: ${user.role}`;
              })()}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={exporting}
                onClick={handleExportData}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{exporting ? 'Preparing export…' : 'Download my data (JSON)'}</span>
              </button>
            </div>
            <div className="mt-4 border-t border-[var(--border-subtle)] pt-4">
              {confirmDelete ? (
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="text-red-500">
                    Permanently delete your account, conversations, memories, and documents?
                  </span>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleDeleteAccount}
                    className="rounded-lg bg-red-600 px-3 py-1.5 font-medium text-white disabled:opacity-50"
                  >
                    {deleting ? 'Deleting…' : 'Delete permanently'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="flex items-center gap-1.5 text-xs font-medium text-red-500 hover:underline"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete my account and data</span>
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function MatureModeSection({
  preferences,
  onUpdatePreference,
  onToast,
}: {
  preferences: UserPreferences;
  onUpdatePreference: (patch: Partial<UserPreferences>) => Promise<void>;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const [showConsent, setShowConsent] = useState(false);
  const [confirmAdult, setConfirmAdult] = useState(false);
  const [confirmConsent, setConfirmConsent] = useState(false);
  const [saving, setSaving] = useState(false);

  const isVerified = Boolean(preferences.ageVerified && preferences.matureConsentAccepted);
  const isEnabled = Boolean(preferences.matureModeEnabled && isVerified);

  const handleToggle = async (next: boolean) => {
    if (next && !isVerified) {
      setShowConsent(true);
      return;
    }
    await onUpdatePreference({ matureModeEnabled: next });
  };

  const handleVerify = async () => {
    if (!confirmAdult || !confirmConsent) return;
    setSaving(true);
    try {
      const res = await authFetch('/api/preferences/verify-age', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmedAdult: true,
          consentAccepted: true,
          enableMatureMode: true,
          matureStylePref: preferences.matureStylePref || 'romantic_tasteful',
        }),
      });
      const data = (await res.json()) as { ok?: boolean; preferences?: UserPreferences; error?: string };
      if (!res.ok || !data.preferences) throw new Error(data.error || 'Verification failed.');
      await onUpdatePreference({
        matureModeEnabled: true,
        matureStylePref: data.preferences.matureStylePref,
      });
      setShowConsent(false);
      onToast('Mature Mode (18+) preferences saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save verification.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
      <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
        Mature Mode (18+)
      </h2>
      <p className="mt-1 text-xs text-[var(--text-muted)]">
        Optional private preference across Assistant, Vektor Dream, Creative Studio, and Voice. Disabled by default. Non-explicit adult content only.
      </p>

      <div className="mt-4 space-y-3">
        <label className="flex cursor-pointer items-center justify-between gap-4">
          <span className="text-sm text-[var(--text-primary)]">Enable Mature Mode (18+)</span>
          <input
            type="checkbox"
            checked={isEnabled}
            onChange={(e) => handleToggle(e.target.checked)}
            className="h-4 w-4 accent-pink-500"
          />
        </label>

        {isEnabled && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-xs text-[var(--text-secondary)]">Content preference</span>
            <select
              value={preferences.matureStylePref || 'romantic_tasteful'}
              onChange={(e) =>
                onUpdatePreference({
                  matureStylePref: e.target.value as UserPreferences['matureStylePref'],
                })
              }
              className="rounded-lg bg-[var(--bg-input)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none"
            >
              <option value="romantic_tasteful">Romantic &amp; Relationship</option>
              <option value="glamour_fashion">Glamour, Fashion &amp; Swimwear</option>
              <option value="adult_education">Adult Health Education</option>
              <option value="off">Off</option>
            </select>
          </div>
        )}

        {showConsent && !isVerified && (
          <div className="space-y-2.5 rounded-lg border border-pink-500/25 bg-pink-950/15 p-3.5 text-xs">
            <label className="flex items-start gap-2 text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={confirmAdult}
                onChange={(e) => setConfirmAdult(e.target.checked)}
                className="mt-0.5 accent-pink-500"
              />
              <span>I confirm that I am 18 years of age or older.</span>
            </label>
            <label className="flex items-start gap-2 text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={confirmConsent}
                onChange={(e) => setConfirmConsent(e.target.checked)}
                className="mt-0.5 accent-pink-500"
              />
              <span>
                I consent to optional mature romantic conversations and non-explicit adult imagery within provider policies.
              </span>
            </label>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowConsent(false)}
                className="px-2.5 py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving || !confirmAdult || !confirmConsent}
                onClick={handleVerify}
                className="rounded-md bg-pink-600 px-3 py-1 font-medium text-white disabled:opacity-40"
              >
                {saving ? 'Saving…' : 'Confirm & Enable'}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
