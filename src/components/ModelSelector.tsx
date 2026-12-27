import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Cpu, Heart, Search, Sparkles } from 'lucide-react';
import type { ModelInfo } from '../types.ts';

interface ModelSelectorProps {
  models: ModelInfo[];
  value: string;
  onChange: (id: string) => void;
}

function availabilityLabel(m: ModelInfo): { text: string; className: string } {
  switch (m.availability) {
    case 'available':
      return { text: 'Available', className: 'text-emerald-400' };
    case 'limited_quota':
      return { text: 'Ready', className: 'text-amber-400' };
    case 'requires_paid_key':
    case 'requires_local_gpu':
    case 'disabled':
      return { text: 'Unavailable', className: 'text-[var(--text-muted)]' };
    default:
      return { text: 'Ready', className: 'text-[var(--text-muted)]' };
  }
}

export function ModelSelector({ models, value, onChange }: ModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const selected = useMemo(
    () =>
      models.find((m) => m.id === value) ||
      models.find((m) => m.id === 'vektor-auto') ||
      models[0],
    [models, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) =>
        m.label.toLowerCase().includes(q) ||
        (m.displayName || '').toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q) ||
        (m.capabilities || []).some((c) => c.toLowerCase().includes(q))
    );
  }, [models, query]);

  const fullLabel = selected?.displayName || selected?.label || 'Auto Intelligence';
  const mobileLabel = useMemo(() => {
    if (!selected || selected.id === 'vektor-auto' || /^auto\b/i.test(fullLabel)) return 'Auto';
    if (selected.id === 'helium-companion') return 'Companion';
    if (/vektor\s+/i.test(fullLabel)) return fullLabel.replace(/^vektor\s+/i, '').split(/\s+/)[0] || fullLabel;
    return fullLabel.split(/\s+/)[0] || fullLabel;
  }, [selected, fullLabel]);

  return (
    <div ref={containerRef} className="relative min-w-0 shrink">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 max-w-full min-w-0 items-center gap-1 rounded-lg bg-[var(--bg-input)]/70 px-2 py-1 font-display text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] focus:outline-none whitespace-nowrap sm:gap-1.5 sm:bg-transparent sm:px-2.5 sm:py-1.5 sm:text-sm"
        aria-haspopup="listbox"
        aria-expanded={open}
        title={fullLabel}
      >
        {selected?.id === 'vektor-auto' ? (
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
        ) : selected?.id === 'helium-companion' ? (
          <Heart className="h-3.5 w-3.5 shrink-0 text-pink-400" />
        ) : (
          <Cpu className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
        )}
        <span className="truncate sm:hidden">{mobileLabel}</span>
        <span className="hidden truncate sm:inline">{fullLabel}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-[var(--text-muted)] sm:h-3.5 sm:w-3.5" />
      </button>

      {open && (
        <div
          className="fixed inset-x-3 top-[62px] z-50 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:mt-1.5 sm:w-[330px] sm:max-w-[90vw]"
          role="listbox"
        >
          <div className="border-b border-[var(--border-subtle)] p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search models or capabilities…"
                className="w-full rounded-lg bg-[var(--bg-input)] py-1.5 pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
            </div>
          </div>

          <div className="max-h-[min(360px,65dvh)] overflow-y-auto p-1.5 space-y-0.5">
            {filtered.map((m) => {
              const isSelected = selected?.id === m.id;
              const badge = availabilityLabel(m);
              const costText =
                m.costTier === 'paid' ? 'Paid' : m.costTier === 'local' ? 'Local' : 'Free';
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onChange(m.id);
                    setOpen(false);
                    setQuery('');
                  }}
                  className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                    isSelected
                      ? 'bg-[var(--accent-soft)]'
                      : 'hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <div className="mt-0.5 w-4 shrink-0">
                    {isSelected && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 truncate text-xs font-semibold text-[var(--text-primary)]">
                        {m.id === 'helium-companion' && <Heart className="h-3 w-3 shrink-0 text-pink-400" />}
                        <span className="truncate">{m.displayName || m.label}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5 text-[10px]">
                        <span className={badge.className}>{badge.text}</span>
                        <span className="text-[var(--text-muted)]">· {costText}</span>
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--text-secondary)]">
                      {m.description}
                    </p>
                    {m.capabilities && m.capabilities.length > 0 && (
                      <p className="mt-1 truncate text-[10px] text-[var(--text-muted)]">
                        {m.capabilities.slice(0, 5).join(' · ')}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
            {filtered.length === 0 && (
              <p className="px-3 py-4 text-center text-xs text-[var(--text-muted)]">
                No matching models found.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
