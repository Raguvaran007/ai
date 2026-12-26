import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Menu,
  MessageSquarePlus,
  Pause,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { TaskItem } from '../types.ts';

interface TasksViewProps {
  onOpenMobileMenu: () => void;
  onRunInChat: (prompt: string) => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

export function TasksView({ onOpenMobileMenu, onRunInChat, onToast }: TasksViewProps) {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'active' | 'paused' | 'completed'>('all');

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<TaskItem['category']>('reminder');
  const [schedule, setSchedule] = useState<TaskItem['schedule']>('once');
  const [dueLocal, setDueLocal] = useState('');
  const [creating, setCreating] = useState(false);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/tasks');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load tasks.');
      setTasks(data.tasks || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load tasks.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || creating) return;
    setCreating(true);
    try {
      const dueAt = dueLocal ? new Date(dueLocal).toISOString() : null;
      const res = await authFetch('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          category,
          schedule,
          dueAt,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create task.');
      setTasks((cur) => [data.task, ...cur]);
      setTitle('');
      setDescription('');
      setDueLocal('');
      onToast('Task saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save task.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleStatusChange = async (id: number, status: TaskItem['status']) => {
    try {
      const res = await authFetch(`/api/tasks/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed.');
      setTasks((cur) => cur.map((t) => (t.id === id ? data.task : t)));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update task.', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      const res = await authFetch(`/api/tasks/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed.');
      setTasks((cur) => cur.filter((t) => t.id !== id));
      onToast('Task deleted.');
    } catch {
      onToast('Could not delete task.', 'error');
    }
  };

  const filtered = tasks.filter((t) => filter === 'all' || t.status === filter);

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
            Tasks & Reminders
          </h1>
        </div>
        <span className="shrink-0 text-xs text-[var(--text-muted)] tabular-nums whitespace-nowrap">
          {tasks.filter((t) => t.status === 'active').length} active
        </span>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-4xl space-y-5">
          <form
            onSubmit={handleCreate}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3"
          >
            <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
              Create reminder or scheduled task
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Weekly project summary report"
                className="rounded-lg bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
              <input
                type="datetime-local"
                value={dueLocal}
                onChange={(e) => setDueLocal(e.target.value)}
                aria-label="Due date and time"
                className="rounded-lg bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
            </div>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional instructions or prompt to run in chat"
              className="w-full rounded-lg bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as TaskItem['category'])}
                  aria-label="Category"
                  className="rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none"
                >
                  <option value="reminder">Reminder</option>
                  <option value="task">Task</option>
                  <option value="report">Report</option>
                  <option value="automation">Automation</option>
                </select>
                <select
                  value={schedule}
                  onChange={(e) => setSchedule(e.target.value as TaskItem['schedule'])}
                  aria-label="Schedule"
                  className="rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none"
                >
                  <option value="once">One-time</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={!title.trim() || creating}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white disabled:opacity-40 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{creating ? 'Saving…' : 'Add Task'}</span>
              </button>
            </div>
          </form>

          <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-input)] p-1 w-fit">
            {(['all', 'active', 'paused', 'completed'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition-colors ${
                  filter === tab
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center text-xs text-[var(--text-muted)]">
              Loading tasks…
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-xs text-[var(--text-muted)]">
              No {filter === 'all' ? '' : `${filter} `}tasks yet. Add a reminder or recurring prompt above.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              {filtered.map((task) => {
                const isDue =
                  task.status === 'active' &&
                  task.dueAt &&
                  new Date(task.dueAt).getTime() <= Date.now();
                return (
                  <div key={task.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-sm font-medium ${
                            task.status === 'completed'
                              ? 'line-through text-[var(--text-muted)]'
                              : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {task.title}
                        </span>
                        {isDue && (
                          <span className="text-[11px] font-medium text-amber-400">Due</span>
                        )}
                      </div>
                      {task.description && (
                        <p className="text-xs text-[var(--text-secondary)]">{task.description}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)] tabular-nums">
                        <span className="capitalize">{task.category}</span>
                        <span>·</span>
                        <span className="capitalize">{task.schedule}</span>
                        <span>·</span>
                        <span className="capitalize">{task.status}</span>
                        {task.dueAt && (
                          <>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              {new Date(task.dueAt).toLocaleString()}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onRunInChat(task.description ? `${task.title}: ${task.description}` : task.title)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--accent)]"
                        title="Run in AI Assistant"
                      >
                        <MessageSquarePlus className="h-4 w-4" />
                      </button>
                      {task.status === 'active' ? (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(task.id, 'paused')}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                          title="Pause"
                        >
                          <Pause className="h-4 w-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(task.id, 'active')}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                          title="Resume"
                        >
                          <Play className="h-4 w-4" />
                        </button>
                      )}
                      {task.status !== 'completed' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(task.id, 'completed')}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-emerald-400"
                          title="Mark completed"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDelete(task.id)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-red-400"
                        title="Delete"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
