import { useState } from 'react';
import { Brain, Check, Menu, Pencil, Plus, Trash2, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { MemoryItem, UserPreferences } from '../types.ts';

interface MemoryViewProps {
  memories: MemoryItem[];
  preferences: UserPreferences;
  onRefresh: () => void;
  onUpdatePreference: (patch: Partial<UserPreferences>) => Promise<void>;
  onOpenMobileMenu: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

const CATEGORIES: MemoryItem['category'][] = [
  'preference',
  'language',
  'project',
  'decision',
  'fact',
  'nickname',
  'hobby',
  'song',
  'poetry',
  'date',
  'personal',
];

export function MemoryView({
  memories,
  preferences,
  onRefresh,
  onUpdatePreference,
  onOpenMobileMenu,
  onToast,
}: MemoryViewProps) {
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryItem['category']>('preference');
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    setSaving(true);
    try {
      const res = await authFetch('/api/memories', {
        method: 'POST',
        body: JSON.stringify({ category, content: content.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save memory.');
      setContent('');
      onRefresh();
      onToast('Memory saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save memory.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (id: number) => {
    if (!editingText.trim()) return;
    try {
      const res = await authFetch(`/api/memories/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ content: editingText.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed.');
      setEditingId(null);
      onRefresh();
      onToast('Memory updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update memory.', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      const res = await authFetch(`/api/memories/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed.');
      onRefresh();
      onToast('Memory deleted.');
    } catch {
      onToast('Failed to delete memory.', 'error');
    }
  };

  const handleClearAll = async () => {
    try {
      const res = await authFetch('/api/memories', { method: 'DELETE' });
      if (!res.ok) throw new Error('Clear failed.');
      setConfirmClear(false);
      onRefresh();
      onToast('All memories cleared.');
    } catch {
      onToast('Failed to clear memories.', 'error');
    }
  };

  return (
    <div className="flex h-full flex-col bg-[var(--bg-main)]">
      <header className="flex h-[56px] min-h-[56px] shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open menu"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <h1 className="min-w-0 truncate font-display text-sm font-semibold text-[var(--text-primary)]">
            Long-Term Memory
          </h1>
        </div>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)] whitespace-nowrap">
          <span className="hidden sm:inline">Use memory in chats</span>
          <span className="sm:hidden">Active</span>
          <input
            type="checkbox"
            checked={preferences.memoryEnabled}
            onChange={(e) => onUpdatePreference({ memoryEnabled: e.target.checked })}
            className="h-4 w-4 accent-[var(--accent)]"
          />
        </label>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-3xl space-y-6">
          <p className="text-sm text-[var(--text-secondary)]">
            Control what the assistant remembers about your preferences, language, and ongoing projects. Passwords, API keys, and sensitive personal IDs are blocked automatically.
          </p>

          {/* Add memory form */}
          <form
            onSubmit={handleAdd}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
          >
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as MemoryItem['category'])}
                className="rounded-lg bg-[var(--bg-input)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.charAt(0).toUpperCase() + c.slice(1)}
                  </option>
                ))}
              </select>
              <span className="text-xs text-[var(--text-muted)]">Indexed semantically for future chats</span>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="e.g., Prefer concise TypeScript examples with strict types"
                className="flex-1 rounded-lg bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={saving || !content.trim()}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white disabled:opacity-40 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{saving ? 'Saving…' : 'Save Memory'}</span>
              </button>
            </div>
          </form>

          {/* Clear all bar */}
          {memories.length > 0 && (
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span className="tabular-nums">{memories.length} saved item(s)</span>
              {confirmClear ? (
                <div className="flex items-center gap-2">
                  <span>Delete every memory?</span>
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="font-medium text-red-500 hover:underline"
                  >
                    Confirm Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="hover:text-[var(--text-primary)]"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="hover:text-red-500 transition-colors"
                >
                  Clear all memories
                </button>
              )}
            </div>
          )}

          {/* Memory list */}
          {memories.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-12 text-center">
              <Brain className="mx-auto mb-3 h-8 w-8 text-[var(--text-muted)]" />
              <h2 className="text-sm font-medium text-[var(--text-primary)]">No saved memories yet</h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Add preferences or project context above so future answers stay tailored to you.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              {memories.map((mem) => (
                <div key={mem.id} className="flex items-start justify-between gap-3 p-4">
                  {editingId === mem.id ? (
                    <div className="flex flex-1 items-center gap-2">
                      <input
                        type="text"
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        className="flex-1 rounded-lg bg-[var(--bg-input)] px-3 py-1.5 text-sm text-[var(--text-primary)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(mem.id)}
                        className="rounded-lg p-1.5 text-emerald-500 hover:bg-[var(--bg-surface-hover)]"
                        title="Save"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)]"
                        title="Cancel"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-[var(--text-primary)]">{mem.content}</p>
                        <p className="mt-1 text-xs text-[var(--text-muted)]">
                          {mem.category.charAt(0).toUpperCase() + mem.category.slice(1)} · Updated{' '}
                          {new Date(mem.updatedAt).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(mem.id);
                            setEditingText(mem.content);
                          }}
                          className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                          title="Edit memory"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(mem.id)}
                          className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-red-500"
                          title="Delete memory"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
