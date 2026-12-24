import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Code2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  History,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Pencil,
  Presentation,
  Printer,
  RefreshCw,
  Repeat2,
  Share2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { saveAndShareBlob } from '../lib/native.ts';
import type { ArtifactItem, ArtifactKind } from '../types.ts';

interface ArtifactCardProps {
  artifact: ArtifactItem;
  onToast?: (msg: string, kind?: 'info' | 'error') => void;
  onArtifactCreated?: (artifact: ArtifactItem, summary?: string) => void;
  onImageAction?: (prompt: string) => void;
}

interface DocSpecPreview {
  title?: string;
  subtitle?: string;
  theme?: { accentHex?: string; headerBgHex?: string; fontFamily?: string };
  sections?: Array<{
    heading: string;
    paragraphs?: string[];
    bullets?: string[];
    table?: { headers: string[]; rows: string[][] };
  }>;
}

interface SheetSpecPreview {
  title?: string;
  theme?: { accentHex?: string; headerBgHex?: string };
  sheets?: Array<{
    name: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  }>;
}

interface DeckSpecPreview {
  title?: string;
  subtitle?: string;
  theme?: { accentHex?: string; headerBgHex?: string; slideStyle?: 'dark' | 'light' };
  slides?: Array<{
    title: string;
    bullets: string[];
    table?: { headers: string[]; rows: string[][] };
    note?: string;
  }>;
}

const CONVERT_TARGETS: Array<{ kind: ArtifactKind; label: string }> = [
  { kind: 'pdf', label: 'PDF (.pdf)' },
  { kind: 'docx', label: 'Word (.docx)' },
  { kind: 'xlsx', label: 'Excel (.xlsx)' },
  { kind: 'pptx', label: 'PowerPoint (.pptx)' },
  { kind: 'csv', label: 'CSV (.csv)' },
  { kind: 'html', label: 'HTML (.html)' },
  { kind: 'md', label: 'Markdown (.md)' },
  { kind: 'txt', label: 'Text (.txt)' },
  { kind: 'json', label: 'JSON (.json)' },
  { kind: 'zip', label: 'ZIP (.zip)' },
];

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function colLetter(idx: number): string {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function iconForKind(kind: ArtifactItem['kind']) {
  switch (kind) {
    case 'xlsx':
    case 'csv':
      return FileSpreadsheet;
    case 'pptx':
      return Presentation;
    case 'zip':
      return Archive;
    case 'html':
    case 'json':
      return Code2;
    case 'svg':
    case 'image':
      return ImageIcon;
    default:
      return FileText;
  }
}

export function ArtifactCard({
  artifact: initialArtifact,
  onToast,
  onArtifactCreated,
  onImageAction,
}: ArtifactCardProps) {
  const [activeArtifact, setActiveArtifact] = useState<ArtifactItem>(initialArtifact);
  const [showPreview, setShowPreview] = useState(
    initialArtifact.kind === 'svg' ||
      initialArtifact.kind === 'image' ||
      initialArtifact.kind === 'pdf' ||
      initialArtifact.kind === 'xlsx' ||
      initialArtifact.kind === 'pptx'
  );
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [busyAction, setBusyAction] = useState<'edit' | 'convert' | 'regen' | null>(null);

  // Edit / Revision bar
  const [editOpen, setEditOpen] = useState(false);
  const [editInstruction, setEditInstruction] = useState('');

  // Convert dropdown
  const [convertOpen, setConvertOpen] = useState(false);

  // Version history switcher
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versions, setVersions] = useState<ArtifactItem[]>([]);

  // Spreadsheet & Slide deck preview state
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);

  // Full-screen lightbox state for SVG / image artifacts
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);

  useEffect(() => {
    setActiveArtifact(initialArtifact);
  }, [initialArtifact]);

  const artifact = activeArtifact;
  const svgMarkup = artifact.metadata?.svgMarkup;

  useEffect(() => {
    const needsBlob =
      artifact.kind === 'image' ||
      (showPreview && (artifact.kind === 'html' || artifact.kind === 'pdf'));
    if (!needsBlob) {
      return;
    }
    let active = true;
    let createdUrl: string | null = null;
    (async () => {
      try {
        const res = await authFetch(artifact.previewUrl || artifact.downloadUrl);
        if (!res.ok) return;
        const rawBlob = await res.blob();
        const typedBlob =
          artifact.kind === 'pdf' && rawBlob.type !== 'application/pdf'
            ? new Blob([rawBlob], { type: 'application/pdf' })
            : rawBlob;
        if (!active) return;
        createdUrl = URL.createObjectURL(typedBlob);
        setBlobUrl(createdUrl);
      } catch {
        // ignore preview fetch error
      }
    })();
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [artifact.id, artifact.kind, artifact.previewUrl, artifact.downloadUrl, showPreview]);

  const handleSaveOrShare = async (share: boolean) => {
    if (share) setSharing(true);
    else setDownloading(true);
    try {
      const res = await authFetch(artifact.downloadUrl);
      if (!res.ok) throw new Error('Download failed.');
      const blob = await res.blob();
      const result = await saveAndShareBlob({
        blob,
        filename: artifact.filename,
        title: artifact.title,
        share,
      });
      if (result.saved && !result.shared) {
        onToast?.(`Saved ${artifact.filename}.`);
      }
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : share ? 'Share failed.' : 'Download failed.', 'error');
    } finally {
      setDownloading(false);
      setSharing(false);
    }
  };

  const handlePrint = async () => {
    try {
      const res = await authFetch(artifact.previewUrl || artifact.downloadUrl);
      if (!res.ok) throw new Error('Could not load printable file.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.src = url;
      iframe.onload = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          onToast?.('Use Download to print on this device.');
        } finally {
          setTimeout(() => {
            iframe.remove();
            URL.revokeObjectURL(url);
          }, 5000);
        }
      };
      document.body.appendChild(iframe);
    } catch {
      window.print();
    }
  };

  const handleRevise = async (instructionText: string) => {
    const clean = instructionText.trim();
    if (!clean || busyAction) return;
    setBusyAction('edit');
    try {
      const res = await authFetch(`/api/artifacts/${artifact.id}/revise`, {
        method: 'POST',
        body: JSON.stringify({ instruction: clean }),
      });
      const data = await res.json();
      if (!res.ok || !data.artifact) {
        throw new Error(data.error || 'Could not update file.');
      }
      setActiveArtifact(data.artifact);
      setActiveSheetIdx(0);
      setActiveSlideIdx(0);
      setEditOpen(false);
      setEditInstruction('');
      setShowPreview(true);
      onArtifactCreated?.(data.artifact, data.summary);
      onToast?.(`Updated ${data.artifact.filename}`);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Revision failed.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConvert = async (targetFormat: ArtifactKind) => {
    if (busyAction || targetFormat === artifact.kind) return;
    setConvertOpen(false);
    setBusyAction('convert');
    try {
      const res = await authFetch(`/api/artifacts/${artifact.id}/convert`, {
        method: 'POST',
        body: JSON.stringify({ targetFormat }),
      });
      const data = await res.json();
      if (!res.ok || !data.artifact) {
        throw new Error(data.error || 'Conversion failed.');
      }
      setActiveArtifact(data.artifact);
      setActiveSheetIdx(0);
      setActiveSlideIdx(0);
      setShowPreview(true);
      onArtifactCreated?.(data.artifact, data.summary);
      onToast?.(`Converted to ${targetFormat.toUpperCase()}`);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Conversion failed.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRegenerate = async () => {
    if (busyAction) return;
    setBusyAction('regen');
    try {
      const res = await authFetch(`/api/artifacts/${artifact.id}/regenerate`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok || !data.artifact) {
        throw new Error(data.error || 'Regeneration failed.');
      }
      setActiveArtifact(data.artifact);
      setActiveSheetIdx(0);
      setActiveSlideIdx(0);
      setShowPreview(true);
      onArtifactCreated?.(data.artifact, data.summary);
      onToast?.(`Regenerated ${data.artifact.filename}`);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Regeneration failed.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleVersions = async () => {
    if (versionsOpen) {
      setVersionsOpen(false);
      return;
    }
    try {
      const res = await authFetch(`/api/artifacts/${artifact.id}/versions`);
      if (!res.ok) return;
      const data = await res.json();
      setVersions(data.versions ?? []);
      setVersionsOpen(true);
    } catch {
      onToast?.('Could not load version history.', 'error');
    }
  };

  const handleExportSvgAsPng = async (share = false) => {
    if (!svgMarkup) return;
    try {
      const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = artifact.metadata?.width || 1024;
        canvas.height = artifact.metadata?.height || 1024;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(async (pngBlob) => {
            if (!pngBlob) return;
            await saveAndShareBlob({
              blob: pngBlob,
              filename: artifact.filename.replace(/\.svg$/i, '') + '.png',
              title: artifact.title,
              share,
            });
          }, 'image/png');
        }
        URL.revokeObjectURL(url);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        onToast?.('Could not convert SVG to PNG.', 'error');
      };
      img.src = url;
    } catch {
      onToast?.('PNG export failed.', 'error');
    }
  };

  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
      pinchStartZoomRef.current = zoom;
    }
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const next = Math.min(4, Math.max(0.75, pinchStartZoomRef.current * (dist / pinchStartDistRef.current)));
      setZoom(next);
    }
  };

  const onTouchEnd = () => {
    pinchStartDistRef.current = null;
  };

  const renderLightbox = (src: string) => {
    if (!lightboxOpen) return null;
    return (
      <div
        className="fixed inset-0 z-50 flex flex-col bg-black/95 pt-safe pb-safe"
        role="dialog"
        aria-label={artifact.title}
      >
        <div className="flex items-center justify-between px-4 py-3 text-white">
          <span className="truncate text-sm font-medium">{artifact.title}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.35).toFixed(2))))}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
              aria-label="Zoom out"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(4, Number((z + 0.35).toFixed(2))))}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
              aria-label="Zoom in"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => handleSaveOrShare(true)}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
              aria-label="Share"
            >
              <Share2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => handleSaveOrShare(false)}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
              aria-label="Download"
            >
              <Download className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setLightboxOpen(false);
                setZoom(1);
              }}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/15 hover:bg-white/25"
              aria-label="Close preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div
          className="flex flex-1 touch-none items-center justify-center overflow-auto p-4"
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
        >
          <img
            src={src}
            alt={artifact.title}
            style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
            className="max-h-full max-w-full rounded-lg object-contain transition-transform duration-75"
          />
        </div>
      </div>
    );
  };

  const Icon = iconForKind(artifact.kind);

  // Vector SVG visual card
  if (artifact.kind === 'svg' && svgMarkup) {
    const svgDataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
    return (
      <>
        <div className="my-3 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{artifact.title}</p>
              <p className="text-[10px] text-[var(--text-muted)]">
                Vector SVG output · {formatBytes(artifact.fileSize)}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleExportSvgAsPng(false)}
                className="rounded-md bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              >
                PNG
              </button>
              <button
                type="button"
                onClick={() => handleExportSvgAsPng(true)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[var(--bg-input)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                title="Share"
              >
                <Share2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleSaveOrShare(false)}
                disabled={downloading}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1.5 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                <Download className="h-3 w-3" />
                <span>SVG</span>
              </button>
            </div>
          </div>
          <div className="relative flex items-center justify-center bg-[#0d0e11] p-4 sm:p-6">
            <img
              src={svgDataUri}
              alt={artifact.title}
              onClick={() => setLightboxOpen(true)}
              className="max-h-[340px] max-w-full cursor-zoom-in rounded-lg object-contain"
            />
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              className="absolute bottom-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-lg bg-black/60 text-white/90 hover:bg-black/80"
              title="Full screen"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
          {artifact.metadata?.note && (
            <p className="border-t border-[var(--border-subtle)] px-3.5 py-2 text-[11px] text-[var(--text-muted)]">
              {artifact.metadata.note}
            </p>
          )}
        </div>
        {renderLightbox(svgDataUri)}
      </>
    );
  }

  // Raster generated / edited image card
  if (artifact.kind === 'image') {
    const sourcePrompt =
      (typeof artifact.metadata?.sourcePrompt === 'string' && artifact.metadata.sourcePrompt.trim()) ||
      artifact.title;
    const submitImageEdit = () => {
      const clean = editInstruction.trim();
      if (!clean || !onImageAction) return;
      onImageAction(`Edit the previous image: ${clean}`);
      setEditInstruction('');
      setEditOpen(false);
    };

    return (
      <>
        <div className="my-3 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{artifact.title}</p>
              <p className="text-[10px] text-[var(--text-muted)]">
                {artifact.metadata?.provider || 'Image'}
                {artifact.metadata?.width && artifact.metadata?.height
                  ? ` · ${artifact.metadata.width}×${artifact.metadata.height}`
                  : ''}{' '}
                · {formatBytes(artifact.fileSize)}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {onImageAction && (
                <>
                  <button
                    type="button"
                    onClick={() => setEditOpen((v) => !v)}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--bg-input)] px-2 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    title="Edit image"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onImageAction(`Regenerate image: ${sourcePrompt}`)}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--bg-input)] px-2 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    title="Regenerate"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Regenerate</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => handleSaveOrShare(true)}
                disabled={sharing}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[var(--bg-input)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                title="Share"
              >
                <Share2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleSaveOrShare(false)}
                disabled={downloading}
                className="btn-neon-cyan inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold hover:opacity-95 disabled:opacity-50"
              >
                <Download className="h-3 w-3" />
                <span>Download</span>
              </button>
            </div>
          </div>
          {editOpen && onImageAction && (
            <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-3.5 py-2">
              <input
                type="text"
                value={editInstruction}
                onChange={(e) => setEditInstruction(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submitImageEdit();
                }}
                placeholder="Describe change (e.g., sunset background, blue jacket)..."
                className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="button"
                onClick={submitImageEdit}
                disabled={!editInstruction.trim()}
                className="btn-neon-cyan shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
              >
                Apply
              </button>
            </div>
          )}
          <div className="relative flex items-center justify-center bg-[#030B16]/85 p-4">
            {blobUrl ? (
              <>
                <img
                  src={blobUrl}
                  alt={artifact.title}
                  onClick={() => setLightboxOpen(true)}
                  className="max-h-[420px] max-w-full cursor-zoom-in rounded-lg object-contain"
                />
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  className="absolute bottom-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-lg bg-black/60 text-white/90 hover:bg-black/80"
                  title="Full screen"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">Loading image…</p>
            )}
          </div>
        </div>
        {blobUrl && renderLightbox(blobUrl)}
      </>
    );
  }

  // Format-specific structured preview renderers
  const spec = artifact.metadata?.spec as unknown;
  const docSpec =
    (artifact.kind === 'pdf' || artifact.kind === 'docx') && spec && typeof spec === 'object'
      ? (spec as DocSpecPreview)
      : null;
  const sheetSpec =
    (artifact.kind === 'xlsx' || artifact.kind === 'csv') && spec && typeof spec === 'object'
      ? (spec as SheetSpecPreview)
      : null;
  const deckSpec =
    artifact.kind === 'pptx' && spec && typeof spec === 'object'
      ? (spec as DeckSpecPreview)
      : null;

  const metaParts: string[] = [artifact.kind.toUpperCase(), formatBytes(artifact.fileSize)];
  if (artifact.metadata?.version) metaParts.push(`v${artifact.metadata.version}`);
  if (artifact.metadata?.slideCount) metaParts.push(`${artifact.metadata.slideCount} slides`);
  if (artifact.metadata?.rowCount) metaParts.push(`${artifact.metadata.rowCount} rows`);
  if (artifact.metadata?.sectionCount) metaParts.push(`${artifact.metadata.sectionCount} sections`);
  if (artifact.metadata?.fileCount) metaParts.push(`${artifact.metadata.fileCount} files`);
  if (artifact.metadata?.convertedFrom) metaParts.push(`from ${artifact.metadata.convertedFrom.toUpperCase()}`);

  const renderFormatPreview = () => {
    if (!showPreview) return null;

    // 1. Real embedded PDF viewer (+ clean fallback open button)
    if (artifact.kind === 'pdf') {
      return (
        <div className="border-t border-[var(--border-subtle)] bg-[#1e1f26]">
          <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-[11px] text-[var(--text-muted)]">
            <span>Actual PDF Page Preview</span>
            {blobUrl && (
              <a
                href={blobUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
              >
                <ExternalLink className="h-3 w-3" />
                <span>Open PDF</span>
              </a>
            )}
          </div>
          {blobUrl ? (
            <iframe
              src={blobUrl}
              title={artifact.title}
              className="h-[460px] w-full border-0 bg-white"
            />
          ) : (
            <div className="flex h-[240px] items-center justify-center text-xs text-[var(--text-muted)]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading PDF preview…
            </div>
          )}
        </div>
      );
    }

    // 2. Formatted Word (.docx) document preview
    if (artifact.kind === 'docx' && docSpec?.sections?.length) {
      const headerBg = docSpec.theme?.headerBgHex || '#0F172A';
      const accent = docSpec.theme?.accentHex || '#8B5CF6';
      return (
        <div className="max-h-[460px] overflow-auto border-t border-[var(--border-subtle)] bg-[#14141c] p-3 sm:p-5">
          <div className="mx-auto max-w-2xl overflow-hidden rounded-lg bg-white text-slate-800 shadow-lg">
            <div style={{ backgroundColor: headerBg, borderBottom: `4px solid ${accent}` }} className="px-6 py-5 text-white">
              <h3 className="text-lg font-bold leading-tight">{docSpec.title || artifact.title}</h3>
              {docSpec.subtitle && <p className="mt-1 text-xs text-slate-300">{docSpec.subtitle}</p>}
            </div>
            <div className="space-y-5 px-6 py-5 text-xs leading-relaxed">
              {docSpec.sections.map((sec, si) => (
                <section key={si}>
                  <h4
                    style={{ borderLeft: `3px solid ${accent}`, color: '#0F172A' }}
                    className="mb-2 pl-2.5 text-sm font-bold"
                  >
                    {sec.heading}
                  </h4>
                  {(sec.paragraphs || []).map((p, pi) => (
                    <p key={pi} className="mb-2 text-slate-700">{p}</p>
                  ))}
                  {sec.bullets && sec.bullets.length > 0 && (
                    <ul className="mb-2 list-disc space-y-1 pl-5 text-slate-700">
                      {sec.bullets.map((b, bi) => (
                        <li key={bi}>{b}</li>
                      ))}
                    </ul>
                  )}
                  {sec.table?.headers?.length ? (
                    <div className="mt-2 overflow-x-auto">
                      <table className="w-full border-collapse text-[11px]">
                        <thead>
                          <tr style={{ backgroundColor: headerBg }} className="text-white">
                            {sec.table.headers.map((h, hi) => (
                              <th key={hi} className="border border-slate-300 px-2.5 py-1.5 text-left font-semibold">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {(sec.table.rows || []).map((row, ri) => (
                            <tr key={ri} className={ri % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                              {sec.table!.headers.map((_, ci) => (
                                <td key={ci} className="border border-slate-200 px-2.5 py-1.5 text-slate-700">
                                  {String(row[ci] ?? '')}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </section>
              ))}
            </div>
          </div>
        </div>
      );
    }

    // 3. Interactive Spreadsheet Grid Preview (.xlsx / .csv)
    if ((artifact.kind === 'xlsx' || artifact.kind === 'csv') && sheetSpec?.sheets?.length) {
      const safeIdx = Math.min(activeSheetIdx, sheetSpec.sheets.length - 1);
      const sheet = sheetSpec.sheets[safeIdx];
      const headers = sheet.headers || [];
      const rows = sheet.rows || [];
      const accent = sheetSpec.theme?.accentHex || '#8B5CF6';
      return (
        <div className="border-t border-[var(--border-subtle)] bg-[#0f1016]">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-[#1b1924] text-[var(--text-muted)]">
                  <th className="w-9 border border-white/10 px-2 py-1 text-center font-normal">#</th>
                  {headers.map((_, ci) => (
                    <th key={ci} className="border border-white/10 px-2.5 py-1 text-center font-mono text-[10px]">
                      {colLetter(ci)}
                    </th>
                  ))}
                </tr>
                <tr style={{ backgroundColor: sheetSpec.theme?.headerBgHex || '#0F172A' }} className="text-white">
                  <th className="border border-white/10 px-2 py-1.5 text-center text-[10px] font-normal text-white/60">1</th>
                  {headers.map((h, ci) => (
                    <th key={ci} className="whitespace-nowrap border border-white/10 px-3 py-1.5 text-left font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 60).map((row, ri) => (
                  <tr key={ri} className={ri % 2 === 1 ? 'bg-white/[0.03]' : 'bg-transparent'}>
                    <td className="border border-white/10 bg-[#1b1924]/70 px-2 py-1.5 text-center font-mono text-[10px] text-[var(--text-muted)]">
                      {ri + 2}
                    </td>
                    {headers.map((_, ci) => (
                      <td
                        key={ci}
                        className={`whitespace-nowrap border border-white/10 px-3 py-1.5 text-[var(--text-primary)] ${
                          typeof row[ci] === 'number' ? 'text-right font-mono' : 'text-left'
                        }`}
                      >
                        {String(row[ci] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {sheetSpec.sheets.length > 1 && (
            <div className="flex items-center gap-1 border-t border-white/10 bg-[#16151f] px-2 py-1.5">
              {sheetSpec.sheets.map((s, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActiveSheetIdx(idx)}
                  style={idx === safeIdx ? { borderBottomColor: accent } : undefined}
                  className={`rounded px-2.5 py-1 text-[11px] font-medium ${
                    idx === safeIdx
                      ? 'border-b-2 bg-white/10 text-white'
                      : 'text-[var(--text-muted)] hover:bg-white/5 hover:text-white'
                  }`}
                >
                  {s.name}
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    // 4. Interactive PowerPoint Slide Carousel Preview (.pptx)
    if (artifact.kind === 'pptx' && deckSpec?.slides?.length) {
      const totalSlides = deckSpec.slides.length + 1;
      const safeSlide = Math.min(activeSlideIdx, totalSlides - 1);
      const isCover = safeSlide === 0;
      const current = !isCover ? deckSpec.slides[safeSlide - 1] : null;
      const accent = deckSpec.theme?.accentHex || '#8B5CF6';
      const darkBg = deckSpec.theme?.headerBgHex || '#0F172A';
      const isDarkContent = deckSpec.theme?.slideStyle === 'dark';

      return (
        <div className="border-t border-[var(--border-subtle)] bg-[#101016] p-3">
          <div
            style={{
              backgroundColor: isCover ? darkBg : isDarkContent ? '#111827' : '#F8FAFC',
              color: isCover || isDarkContent ? '#F8FAFC' : '#0F172A',
            }}
            className="relative mx-auto flex aspect-[16/9] max-w-2xl flex-col justify-between overflow-hidden rounded-lg border border-white/10 shadow-xl"
          >
            <div style={{ backgroundColor: accent }} className="h-1.5 w-full" />
            {isCover ? (
              <div className="flex flex-1 flex-col justify-center px-8 py-6">
                <div style={{ backgroundColor: accent }} className="mb-3 h-1 w-14 rounded-full" />
                <h3 className="text-xl font-bold sm:text-2xl">{deckSpec.title || artifact.title}</h3>
                {deckSpec.subtitle && <p className="mt-2 text-xs text-slate-300 sm:text-sm">{deckSpec.subtitle}</p>}
              </div>
            ) : current ? (
              <div className="flex flex-1 flex-col overflow-auto px-6 py-4">
                <h4 className="mb-3 text-base font-bold sm:text-lg">{current.title}</h4>
                <ul className="list-disc space-y-1.5 pl-5 text-xs sm:text-[13px]">
                  {(current.bullets || []).map((b, bi) => (
                    <li key={bi}>{b}</li>
                  ))}
                </ul>
                {current.table?.headers?.length ? (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full border-collapse text-[10px]">
                      <thead>
                        <tr style={{ backgroundColor: darkBg }} className="text-white">
                          {current.table.headers.map((h, hi) => (
                            <th key={hi} className="border border-slate-400/30 px-2 py-1 text-left">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {(current.table.rows || []).slice(0, 4).map((r, ri) => (
                          <tr key={ri}>
                            {current.table!.headers.map((_, ci) => (
                              <td key={ci} className="border border-slate-400/30 px-2 py-1">
                                {String(r[ci] ?? '')}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="flex items-center justify-between px-4 py-1.5 text-[10px] opacity-70">
              <span>{deckSpec.title || 'Presentation'}</span>
              <span>
                Slide {safeSlide + 1} / {totalSlides}
              </span>
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setActiveSlideIdx((s) => Math.max(0, s - 1))}
              disabled={safeSlide === 0}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-input)] px-2.5 py-1 text-xs text-[var(--text-primary)] disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Prev</span>
            </button>
            <span className="truncate text-[11px] text-[var(--text-muted)]">
              {current?.note ? `Note: ${current.note}` : `Slide ${safeSlide + 1} of ${totalSlides}`}
            </span>
            <button
              type="button"
              onClick={() => setActiveSlideIdx((s) => Math.min(totalSlides - 1, s + 1))}
              disabled={safeSlide >= totalSlides - 1}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-input)] px-2.5 py-1 text-xs text-[var(--text-primary)] disabled:opacity-40"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      );
    }

    // 5. Sandboxed HTML Preview
    if (artifact.kind === 'html' && blobUrl) {
      return (
        <div className="border-t border-[var(--border-subtle)] bg-white">
          <iframe
            src={blobUrl}
            sandbox=""
            title={artifact.title}
            className="h-[360px] w-full border-0"
          />
        </div>
      );
    }

    // 6. ZIP archive file list preview
    if (artifact.kind === 'zip' && artifact.metadata?.fileList?.length) {
      return (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-main)] px-4 py-3">
          <p className="mb-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">Archive Contents</p>
          <ul className="space-y-1 text-xs text-[var(--text-primary)]">
            {artifact.metadata.fileList.map((name, i) => (
              <li key={i} className="flex items-center gap-2">
                <FileText className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>{name}</span>
              </li>
            ))}
          </ul>
        </div>
      );
    }

    // 7. Formatted text / markdown / JSON fallback viewer
    if (artifact.previewText) {
      return (
        <pre className="max-h-[300px] overflow-auto whitespace-pre-wrap border-t border-[var(--border-subtle)] bg-[var(--bg-main)] px-4 py-3 text-[11px] leading-relaxed text-[var(--text-secondary)]">
          {artifact.previewText}
        </pre>
      );
    }
    return null;
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
            <Icon className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-[var(--text-primary)]">{artifact.filename}</p>
            <p className="truncate text-[11px] text-[var(--text-muted)]">{metaParts.join(' · ')}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
            title="Toggle preview"
          >
            {showPreview ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{showPreview ? 'Hide' : 'Preview'}</span>
          </button>

          <button
            type="button"
            onClick={() => setEditOpen((v) => !v)}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            title="Edit or refine this file"
          >
            <Pencil className="h-3 w-3" />
            <span>Edit</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setConvertOpen((v) => !v)}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
              title="Convert to another format"
            >
              {busyAction === 'convert' ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Repeat2 className="h-3.5 w-3.5" />
              )}
              <span>Convert</span>
            </button>
            {convertOpen && (
              <div className="absolute right-0 top-9 z-30 w-44 overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[#1b1924] p-1 shadow-2xl">
                {CONVERT_TARGETS.filter((t) => t.kind !== artifact.kind).map((t) => (
                  <button
                    key={t.kind}
                    type="button"
                    onClick={() => handleConvert(t.kind)}
                    className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[11px] text-[var(--text-primary)] hover:bg-white/10"
                  >
                    Convert to {t.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleRegenerate}
            disabled={busyAction !== null}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg-input)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            title="Regenerate file"
          >
            {busyAction === 'regen' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
          </button>

          {(artifact.kind === 'pdf' || artifact.kind === 'html' || artifact.kind === 'docx') && (
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg-input)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              title="Print"
            >
              <Printer className="h-3.5 w-3.5" />
            </button>
          )}

          {(artifact.metadata?.version ?? 1) > 1 && (
            <button
              type="button"
              onClick={handleToggleVersions}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg-input)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              title="Version history"
            >
              <History className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => handleSaveOrShare(true)}
            disabled={sharing}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg-input)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
            title="Share file"
          >
            <Share2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => handleSaveOrShare(false)}
            disabled={downloading}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{downloading ? 'Saving…' : 'Download'}</span>
          </button>
        </div>
      </div>

      {artifact.metadata?.legacyNote && (
        <p className="border-t border-[var(--border-subtle)] bg-amber-500/10 px-4 py-1.5 text-[11px] text-amber-300">
          {artifact.metadata.legacyNote}
        </p>
      )}

      {versionsOpen && versions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] bg-[#14141c] px-4 py-2">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            Versions:
          </span>
          {versions.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => {
                setActiveArtifact(v);
                setActiveSheetIdx(0);
                setActiveSlideIdx(0);
              }}
              className={`rounded-md px-2 py-0.5 text-[11px] ${
                v.id === artifact.id
                  ? 'bg-[var(--accent)] text-white'
                  : 'bg-white/5 text-[var(--text-secondary)] hover:bg-white/10'
              }`}
            >
              v{v.metadata?.version ?? 1} · {v.kind.toUpperCase()}
            </button>
          ))}
        </div>
      )}

      {editOpen && (
        <div className="space-y-2 border-t border-[var(--border-subtle)] bg-[#14141c] px-4 py-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              'Add more details',
              'Change design to cyan theme',
              'Change layout to landscape',
              'Translate to Tamil',
              ...(artifact.kind === 'xlsx' ? ['Add another column for Remarks'] : []),
            ].map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => handleRevise(chip)}
                disabled={busyAction !== null}
                className="rounded-md bg-white/5 px-2.5 py-1 text-[10px] text-[var(--text-secondary)] hover:bg-white/10 hover:text-white"
              >
                {chip}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleRevise(editInstruction);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={editInstruction}
              onChange={(e) => setEditInstruction(e.target.value)}
              placeholder="e.g. Add a summary table, change color to green, translate to Tamil..."
              className="flex-1 rounded-lg bg-[var(--bg-input)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
            />
            <button
              type="submit"
              disabled={!editInstruction.trim() || busyAction !== null}
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
            >
              {busyAction === 'edit' && <Loader2 className="h-3 w-3 animate-spin" />}
              <span>Apply</span>
            </button>
          </form>
        </div>
      )}

      {renderFormatPreview()}
    </div>
  );
}
