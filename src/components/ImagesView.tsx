import { useRef, useState } from 'react';
import {
  Archive,
  Image as ImageIcon,
  Loader2,
  Menu,
  MessageSquarePlus,
  Paperclip,
  RefreshCw,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { saveAndShareBlob } from '../lib/native.ts';
import type { ArtifactItem, WorkspaceConfig } from '../types.ts';
import { ArtifactCard } from './ArtifactCard.tsx';

interface ImagesViewProps {
  config: WorkspaceConfig;
  onOpenMobileMenu: () => void;
  onStartSvgPrompt: (prompt: string) => void;
}

type StudioMode = 'auto' | 'raster' | 'vector';

interface StudioItem {
  artifact: ArtifactItem;
  prompt: string;
  mode: 'raster' | 'vector';
  aspectRatio: '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
}

const STARTER_CHIPS = ['school', 'cute adult woman', 'nature', 'Vektor AI logo'];

const FOLLOW_UP_CHIPS = [
  'More',
  'Make realistic',
  'Different dress',
  'Change background',
  'Traditional style',
  'Cinematic',
];

export function ImagesView({ onOpenMobileMenu, onStartSvgPrompt }: ImagesViewProps) {
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<StudioMode>('auto');
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '9:16' | '4:3' | '3:4'>('1:1');
  const [imageCount, setImageCount] = useState<1 | 2>(1);
  const [busy, setBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [items, setItems] = useState<StudioItem[]>([]);
  const [exportingZip, setExportingZip] = useState(false);

  const [refImage, setRefImage] = useState<{
    name: string;
    dataUrl: string;
    base64: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const hasRasterResult = items.some((i) => i.mode === 'raster');

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setStatusError('Please select a PNG, JPEG, or WebP reference image.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setStatusError('Reference image must be 6 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setRefImage({
        name: file.name,
        dataUrl,
        base64,
        mimeType: file.type as 'image/png' | 'image/jpeg' | 'image/webp',
      });
      setStatusError(null);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const runStudio = async (
    rawPrompt: string,
    overrides?: { mode?: StudioMode; aspectRatio?: '1:1' | '16:9' | '9:16' | '4:3' | '3:4' }
  ) => {
    const clean = rawPrompt.trim();
    if (!clean || busy) return;
    const effectiveMode = overrides?.mode ?? mode;
    const effectiveRatio = overrides?.aspectRatio ?? aspectRatio;
    setBusy(true);
    setStatusError(null);
    try {
      const res = await authFetch('/api/images/studio', {
        method: 'POST',
        body: JSON.stringify({
          prompt: clean,
          mode: effectiveMode,
          aspectRatio: effectiveRatio,
          count: imageCount,
          ...(refImage && effectiveMode !== 'vector'
            ? { imageBase64: refImage.base64, mimeType: refImage.mimeType }
            : {}),
        }),
      });
      const data = await res.json();
      const created: ArtifactItem[] =
        Array.isArray(data.artifacts) && data.artifacts.length > 0
          ? data.artifacts
          : data.artifact
            ? [data.artifact]
            : [];
      if (!res.ok || created.length === 0) {
        setStatusError(
          res.status === 400 && typeof data.error === 'string'
            ? data.error
            : 'Image generation is currently unavailable.'
        );
        return;
      }
      const resolvedMode: 'raster' | 'vector' = data.mode === 'vector' ? 'vector' : 'raster';
      const newItems: StudioItem[] = created.map((artifact) => ({
        artifact,
        prompt: clean,
        mode: resolvedMode,
        aspectRatio: effectiveRatio,
      }));
      setItems((prev) => [...newItems, ...prev]);
      if (!overrides) {
        setPrompt('');
      }
    } catch {
      setStatusError('Image generation is currently unavailable.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await runStudio(prompt);
  };

  const handleExportZip = async () => {
    if (items.length === 0 || exportingZip) return;
    setExportingZip(true);
    setStatusError(null);
    try {
      const res = await authFetch('/api/artifacts/export-zip', {
        method: 'POST',
        body: JSON.stringify({
          archiveName: 'vektor-studio-creations',
          artifactIds: items.map((i) => i.artifact.id),
        }),
      });
      if (!res.ok) throw new Error('Could not export ZIP archive.');
      const blob = await res.blob();
      await saveAndShareBlob({
        blob,
        filename: 'vektor-studio-creations.zip',
        title: 'Vektor Studio Creations',
      });
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'ZIP export failed.');
    } finally {
      setExportingZip(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[var(--bg-main)]">
      <header className="flex h-[56px] min-h-[56px] shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open menu"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <Sparkles className="h-4 w-4 shrink-0 text-cyan-400" />
          <h1 className="min-w-0 truncate font-display text-sm font-semibold text-[var(--text-primary)]">
            Creative Studio
          </h1>
        </div>
        {items.length >= 2 && (
          <button
            type="button"
            onClick={handleExportZip}
            disabled={exportingZip}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50 sm:px-3"
          >
            {exportingZip ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">Export ZIP ({items.length})</span>
            <span className="sm:hidden">ZIP</span>
          </button>
        )}
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-3xl space-y-5">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                  Create Images, Logos & Diagrams
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Describe anything in English, Tamil, or Tanglish — Auto mode chooses photo or vector output for you.
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-input)] p-0.5">
                {(
                  [
                    { id: 'auto', label: 'Auto' },
                    { id: 'raster', label: 'Image' },
                    { id: 'vector', label: 'Vector' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMode(opt.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      mode === opt.id
                        ? 'bg-cyan-600 text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex flex-1 items-center">
                  <input
                    type="text"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder='e.g., "school", "nature", "cute adult woman", or "Vektor AI logo"'
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] py-2.5 pl-3.5 pr-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach reference photo"
                    className="absolute right-2 flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-cyan-300"
                  >
                    <Paperclip className="h-4 w-4" />
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!prompt.trim() || busy}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-cyan-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-cyan-500 disabled:opacity-40 whitespace-nowrap"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                  <span>{busy ? 'Generating…' : 'Generate'}</span>
                </button>
              </div>

              {refImage && (
                <div className="flex items-center gap-2.5 rounded-lg border border-cyan-500/30 bg-cyan-500/5 px-2.5 py-1.5">
                  <img
                    src={refImage.dataUrl}
                    alt={refImage.name}
                    className="h-9 w-9 rounded object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-[var(--text-primary)]">{refImage.name}</p>
                    <p className="text-[10px] text-cyan-300">Reference image attached</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRefImage(null)}
                    className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                    aria-label="Remove reference image"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex flex-wrap gap-1.5">
                  {(['1:1', '16:9', '9:16', '4:3', '3:4'] as const).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => setAspectRatio(ratio)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        aspectRatio === ratio
                          ? 'bg-cyan-600/90 text-white'
                          : 'bg-[var(--bg-input)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
                {mode !== 'vector' && !refImage && (
                  <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-input)] p-0.5">
                    {([1, 2] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setImageCount(cnt)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          imageCount === cnt
                            ? 'bg-cyan-600 text-white'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {cnt === 1 ? '1' : '2'}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </form>

            <div className="mt-3.5 flex flex-wrap gap-1.5">
              {(hasRasterResult ? FOLLOW_UP_CHIPS : STARTER_CHIPS).map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (hasRasterResult) {
                      void runStudio(chip, { mode: 'raster' });
                    } else {
                      setPrompt(chip);
                      void runStudio(chip);
                    }
                  }}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-cyan-500/40 hover:text-cyan-300 disabled:opacity-40"
                >
                  {chip}
                </button>
              ))}
            </div>

            {statusError && (
              <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                {statusError}
              </p>
            )}
          </div>

          {items.length === 0 && !busy && (
            <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] px-6 py-10 text-center">
              <ImageIcon className="mx-auto h-7 w-7 text-cyan-400/70" />
              <p className="mt-2 text-xs text-[var(--text-secondary)]">
                Your generated images, logos, and diagrams will appear here with fullscreen preview and instant downloads.
              </p>
            </div>
          )}

          {items.map((entry) => (
            <div key={entry.artifact.id} className="space-y-1.5">
              <ArtifactCard artifact={entry.artifact} />
              <div className="flex flex-wrap items-center justify-end gap-2 px-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runStudio(entry.prompt, { mode: entry.mode, aspectRatio: entry.aspectRatio })
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-cyan-300 disabled:opacity-40"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Regenerate</span>
                </button>
                <button
                  type="button"
                  onClick={() => onStartSvgPrompt(entry.prompt)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-cyan-300"
                >
                  <MessageSquarePlus className="h-3 w-3" />
                  <span>Open in Chat</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
