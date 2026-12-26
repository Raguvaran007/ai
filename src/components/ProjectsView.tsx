import { useState } from 'react';
import { FolderKanban, Menu, MessageSquarePlus, Plus, Trash2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { ProjectItem } from '../types.ts';

interface ProjectsViewProps {
  projects: ProjectItem[];
  onRefresh: () => void;
  onStartProjectChat: (projectId: number) => void;
  onOpenMobileMenu: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

export function ProjectsView({
  projects,
  onRefresh,
  onStartProjectChat,
  onOpenMobileMenu,
  onToast,
}: ProjectsViewProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [creating, setCreating] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    try {
      const res = await authFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          instructions: instructions.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create project.');
      setName('');
      setDescription('');
      setInstructions('');
      onRefresh();
      onToast(`Created project "${data.project.name}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Project creation failed.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      const res = await authFetch(`/api/projects/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed.');
      onRefresh();
      onToast('Project removed.');
    } catch {
      onToast('Failed to delete project.', 'error');
    }
  };

  return (
    <div className="flex h-full flex-col bg-[var(--bg-main)]">
      <header className="flex h-[56px] min-h-[56px] shrink-0 items-center gap-2 border-b border-[var(--border-subtle)] px-3 sm:gap-3 sm:px-4">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open menu"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>
        <h1 className="min-w-0 truncate font-display text-sm font-semibold text-[var(--text-primary)]">Projects</h1>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-4xl space-y-6">
          <p className="text-sm text-[var(--text-secondary)]">
            Group related conversations under dedicated project instructions so the assistant stays focused on your goals, stack, and conventions.
          </p>

          <form
            onSubmit={handleCreate}
            className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Project name"
                className="rounded-lg bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short description (optional)"
                className="rounded-lg bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
            </div>
            <textarea
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              rows={2}
              placeholder="Custom instructions applied to chats inside this project (e.g., always use PostgreSQL syntax and explain trade-offs)"
              className="w-full resize-none rounded-lg bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creating || !name.trim()}
                className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{creating ? 'Creating…' : 'Create Project'}</span>
              </button>
            </div>
          </form>

          {projects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-12 text-center">
              <FolderKanban className="mx-auto mb-3 h-8 w-8 text-[var(--text-muted)]" />
              <h2 className="text-sm font-medium text-[var(--text-primary)]">No projects yet</h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Create a project above to organize workstreams and reusable system guidance.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {projects.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                >
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">{p.name}</h3>
                    {p.description && (
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">{p.description}</p>
                    )}
                    {p.instructions && (
                      <p className="mt-2 line-clamp-3 text-xs text-[var(--text-muted)]">{p.instructions}</p>
                    )}
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
                    <button
                      type="button"
                      onClick={() => onStartProjectChat(p.id)}
                      className="flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" />
                      <span>Start chat</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(p.id)}
                      className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-red-500"
                      title="Delete project"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
