import { useState } from 'react';
import { Image as ImageIcon, Loader2, Menu, MessageSquarePlus, Sparkles } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { ArtifactItem, WorkspaceConfig } from '../types.ts';
import { ArtifactCard } from './ArtifactCard.tsx';

interface ImagesViewProps {
  config: WorkspaceConfig;
  onOpenMobileMenu: () => void;
  onStartSvgPrompt: (prompt: string) => void;
}

export function ImagesView({ config, onOpenMobileMenu, onStartSvgPrompt }: ImagesViewProps) {
  const [prompt, setPrompt] = useState('');
  const [kindLabel, setKindLabel] = useState<'logo' | 'diagram' | 'illustration'>('logo');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [artifacts, setArtifacts] = useState<ArtifactItem[]>([]);

  const handleGenerateVector = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch('/api/images/vector', {
        method: 'POST',
        body: JSON.stringify({ prompt: prompt.trim(), kindLabel }),
      });
      const data = await res.json();
      if (!res.ok || !data.artifact) {
        throw new Error(data.error || 'Vector generation failed.');
      }
      setArtifacts((prev) => [data.artifact, ...prev]);
      setPrompt('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[var(--bg-main)]">
      <header className="flex h-14 shrink-0 items-center border-b border-[var(--border-subtle)] px-4">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="mr-3 flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] md:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>
        <h1 className="font-display text-sm font-semibold text-[var(--text-primary)]">
          Images & Vector Studio
        </h1>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-8">
        <div className="mx-auto max-w-3xl space-y-6">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-start gap-3">
              <ImageIcon className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-muted)]" />
              <div>
                <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                  Raster Provider Status: {config.imageGenerationAvailable ? 'Active' : 'Not Configured'}
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {config.imageGenerationNote ??
                    'Photorealistic image generation and editing support Hugging Face Inference (IMAGE_PROVIDER_API_KEY, default FLUX.1 Schnell or SDXL via IMAGE_PROVIDER_MODEL), ComfyUI or AUTOMATIC1111/Forge (IMAGE_PROVIDER_URL), OpenAI-compatible image APIs, or opt-in paid Gemini image models (ENABLE_PAID_IMAGE_MODELS=true).'}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                Vector Logo & Diagram Studio (Free, Instant SVG + PNG Export)
              </h3>
            </div>
            <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
              Create sanitized vector logos, icons, and architecture diagrams rendered visually with one-click SVG and PNG downloads.
            </p>
            <form onSubmit={handleGenerateVector} className="mt-4 space-y-3">
              <div className="flex flex-wrap gap-2">
                {(['logo', 'diagram', 'illustration'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKindLabel(k)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                      kindLabel === k
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--bg-input)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="e.g., Minimalist geometric cyan logo for a cloud AI platform"
                  className="flex-1 rounded-lg bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                />
                <button
                  type="submit"
                  disabled={!prompt.trim() || busy}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white disabled:opacity-40 whitespace-nowrap"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  <span>{busy ? 'Generating…' : 'Generate'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!prompt.trim()) return;
                    onStartSvgPrompt(`Create a modern ${kindLabel}: ${prompt.trim()}`);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--bg-input)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] whitespace-nowrap"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  <span>Open in Chat</span>
                </button>
              </div>
            </form>
            {error && <p className="mt-3 text-xs text-red-400">{error}</p>}
          </div>

          {artifacts.map((art) => (
            <ArtifactCard key={art.id} artifact={art} />
          ))}
        </div>
      </div>
    </div>
  );
}
