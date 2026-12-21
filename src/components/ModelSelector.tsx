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
      return { text: 'Quota limit', className: 'text-amber-400' };
    case 'requires_paid_key':
      return { text: 'Paid key req.', className: 'text-orange-400' };
    case 'requires_local_gpu':
      return { text: 'GPU req.', className: 'text-orange-400' };
    case 'disabled':
      return { text: 'Disabled', className: 'text-red-400' };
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

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 rounded-lg bg-transparent px-2.5 py-1.5 font-display text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] focus:outline-none whitespace-nowrap"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        {selected?.id === 'vektor-auto' ? (
          <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
        ) : selected?.id === 'helium-companion' ? (
          <Heart className="h-3.5 w-3.5 text-pink-400" />
        ) : (
          <Cpu className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
        )}
        <span>{selected?.displayName || selected?.label || 'Vektor Auto'}</span>
        <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
      </button>

      {open && (
        <div
          className="absolute left-0 top-full z-40 mt-1.5 w-[330px] max-w-[90vw] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl"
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

          <div className="max-h-[360px] overflow-y-auto p-1.5 space-y-0.5">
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
                    {m.availability !== 'available' && m.availabilityReason && (
                      <p className="mt-1 text-[10px] leading-tight text-amber-400/90">
                        {m.availabilityReason}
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
