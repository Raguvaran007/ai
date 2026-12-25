import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  Film,
  Heart,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  PackageOpen,
  RefreshCw,
  Star,
  Trash2,
} from 'lucide-react';
import { resolveApiUrl } from '../lib/api.ts';
import { authFetch } from '../lib/firebase.ts';
import { saveAndShareBlob } from '../lib/native.ts';
import type { CompanionGalleryItem, CompanionWorld } from '../types.ts';
import { CompanionImageLightbox, usePrivateMediaUrl } from './CompanionMediaMessage.tsx';

export type WorldAlbumId =
  | 'all'
  | 'wedding'
  | 'honeymoon'
  | 'romance'
  | 'family'
  | 'daily_life'
  | 'travel'
  | 'memories';

const ALBUMS: Array<{ id: WorldAlbumId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'wedding', label: 'Wedding' },
  { id: 'honeymoon', label: 'Honeymoon' },
  { id: 'romance', label: 'Romance' },
  { id: 'family', label: 'Family' },
  { id: 'daily_life', label: 'Daily Life' },
  { id: 'travel', label: 'Travel' },
  { id: 'memories', label: 'Memories' },
];

function classifyAlbum(item: CompanionGalleryItem): WorldAlbumId {
  const hay = `${item.title} ${item.caption} ${item.prompt || ''} ${(item.tags || []).join(' ')} ${item.category}`.toLowerCase();
  // Keep Family/children's albums strictly separate from couple/romantic albums
  if (
    item.category === 'family_photos' ||
    /\b(family|kids?|child|children|school|son|daughter|parents|amma|appa|brother|sister)\b/.test(hay)
  ) {
    return 'family';
  }
  if (/\b(wedding|marriage|kalyanam|bridal|thaali|reception)\b/.test(hay)) return 'wedding';
  if (/\b(honeymoon|ooty|kodaikanal|resort|suite)\b/.test(hay)) return 'honeymoon';
  if (
    item.category === 'nature' ||
    /\b(travel|trip|beach|mountain|sunset|hills?|garden|vacation|tour|flight|road)\b/.test(hay)
  ) {
    return 'travel';
  }
  if (
    item.category === 'romantic' ||
    item.category === 'mature_romantic' ||
    /\b(romantic|romance|kiss|hug|cuddle|couple|love|date|anniversary)\b/.test(hay)
  ) {
    return 'romance';
  }
  if (/\b(daily|morning|coffee|kitchen|cooking|home|portrait|selfie|saree|outfit|casual)\b/.test(hay)) {
    return 'daily_life';
  }
  return 'memories';
}

function AlbumMediaCard({
  item,
  isCover,
  onOpen,
  onSetCover,
  onDelete,
  onToast,
}: {
  item: CompanionGalleryItem;
  isCover: boolean;
  onOpen: (item: CompanionGalleryItem) => void;
  onSetCover: (item: CompanionGalleryItem) => void;
  onDelete: (item: CompanionGalleryItem) => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const { blobUrl, blob, error, retry } = usePrivateMediaUrl(item.fileUrl);
  const isVideo = item.mediaType === 'video' || item.mimeType.startsWith('video/');
  const isGif = item.mimeType === 'image/gif';

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!blob) return;
    const ext = isGif ? 'gif' : isVideo ? (item.mimeType.includes('webm') ? 'webm' : 'mp4') : item.mimeType.includes('png') ? 'png' : item.mimeType.includes('webp') ? 'webp' : 'jpg';
    try {
      await saveAndShareBlob({
        blob,
        filename: `${item.title.replace(/\s+/g, '_')}.${ext}`,
        title: item.title,
        share: false,
      });
      onToast(isVideo ? 'Video saved.' : isGif ? 'GIF saved.' : 'Photo saved.');
    } catch {
      onToast('Could not save file.', 'error');
    }
  };

  return (
    <article
      className={`group flex flex-col overflow-hidden rounded-xl border bg-[#0B192B] transition-colors ${
        isCover ? 'border-[#EC4899] ring-1 ring-[#EC4899]/50' : 'border-[#235475] hover:border-[#00D9FF]/50'
      }`}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpen(item)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') onOpen(item);
        }}
        className="relative flex aspect-[4/3] w-full cursor-pointer items-center justify-center overflow-hidden bg-black/60"
      >
        {blobUrl ? (
          isVideo ? (
            <video
              src={blobUrl}
              controls
              playsInline
              preload="metadata"
              onClick={(e) => e.stopPropagation()}
              className="max-h-full max-w-full bg-black object-contain"
            />
          ) : (
            <img
              src={blobUrl}
              alt={item.title}
              className="max-h-full max-w-full object-contain"
            />
          )
        ) : (
          <div className="flex flex-col items-center gap-1.5 px-2 text-center text-[11px] text-[#94A3B8]">
            <span>{error ? 'Unavailable' : 'Loading…'}</span>
            {error && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  retry();
                }}
                className="inline-flex items-center gap-1 rounded-md border border-[#235475] bg-[#142C45] px-2 py-0.5 text-[10px] text-white hover:border-[#00D9FF]"
              >
                <RefreshCw className="h-2.5 w-2.5" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

        {isGif && (
          <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold text-[#F472B6]">
            GIF
          </span>
        )}
        {isVideo && (
          <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold text-[#00D9FF]">
            VIDEO
          </span>
        )}
        {isCover && (
          <span className="pointer-events-none absolute right-1.5 top-1.5 inline-flex items-center gap-0.5 rounded bg-[#EC4899] px-1.5 py-0.5 text-[9px] font-semibold text-white">
            <Star className="h-2.5 w-2.5 fill-current" />
            Cover
          </span>
        )}
      </div>

      <div className="flex items-center justify-between gap-1.5 px-2.5 py-2">
        <p className="min-w-0 truncate text-[11px] font-medium text-[#F1F5F9]" title={item.title}>
          {item.title}
        </p>
        <div className="flex shrink-0 items-center gap-0.5">
          {!isVideo && (
            <button
              type="button"
              onClick={() => onSetCover(item)}
              className={`rounded-md p-1.5 hover:bg-[#142C45] ${isCover ? 'text-[#EC4899]' : 'text-[#94A3B8] hover:text-[#EC4899]'}`}
              title="Set as World cover photo"
            >
              <Star className={`h-3.5 w-3.5 ${isCover ? 'fill-current' : ''}`} />
            </button>
          )}
          {blob && (
            <button
              type="button"
              onClick={handleDownload}
              className="rounded-md p-1.5 text-[#94A3B8] hover:bg-[#142C45] hover:text-white"
              title="Download"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onDelete(item)}
            className="rounded-md p-1.5 text-[#94A3B8] hover:bg-red-500/15 hover:text-red-400"
            title="Delete"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </article>
  );
}

export function CompanionOurPhotosPanel({
  activeWorld,
  coverMediaId,
  onSetCoverMediaId,
  onBack,
  onToast,
}: {
  activeWorld: CompanionWorld | null;
  coverMediaId: number | null;
  onSetCoverMediaId: (mediaId: number) => void;
  onBack: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const [items, setItems] = useState<CompanionGalleryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [album, setAlbum] = useState<WorldAlbumId>('all');
  const [uploading, setUploading] = useState(false);
  const [previewItem, setPreviewItem] = useState<CompanionGalleryItem | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const zipInputRef = useRef<HTMLInputElement | null>(null);

  const loadMedia = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/companion/gallery');
      const data = await res.json();
      if (res.ok && Array.isArray(data.items)) {
        const visual = (data.items as CompanionGalleryItem[]).filter(
          (i) => i.mediaType === 'image' || i.mediaType === 'video'
        );
        setItems(visual);
      }
    } catch {
      onToast('Could not load saved photos.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadMedia();
  }, [loadMedia]);

  const albumCounts = useMemo(() => {
    const counts: Record<WorldAlbumId, number> = {
      all: items.length,
      wedding: 0,
      honeymoon: 0,
      romance: 0,
      family: 0,
      daily_life: 0,
      travel: 0,
      memories: 0,
    };
    for (const it of items) {
      counts[classifyAlbum(it)] += 1;
    }
    return counts;
  }, [items]);

  const filtered = useMemo(() => {
    if (album === 'all') return items;
    return items.filter((it) => classifyAlbum(it) === album);
  }, [items, album]);

  const handleUploadFiles = async (files: FileList | null, kind: 'image' | 'video') => {
    if (!files || files.length === 0) return;
    setUploading(true);
    let okCount = 0;
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('title', file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
        fd.append(
          'category',
          album === 'family'
            ? 'family_photos'
            : album === 'travel'
              ? 'nature'
              : album === 'romance' || album === 'wedding' || album === 'honeymoon'
                ? 'romantic'
                : 'her_photos'
        );
        const res = await authFetch('/api/companion/gallery/upload', { method: 'POST', body: fd });
        if (res.ok) okCount += 1;
      }
      if (okCount > 0) {
        onToast(`Uploaded ${okCount} ${kind}${okCount === 1 ? '' : 's'} to Our Photos.`);
        await loadMedia();
      } else {
        onToast(`Could not upload ${kind}.`, 'error');
      }
    } catch {
      onToast(`Upload failed.`, 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleImportZip = async (file: File | null | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const cfgRes = await authFetch('/api/companion/gallery/import-zip/config');
      const cfg = await cfgRes.json().catch(() => ({ chunkSizeBytes: 4 * 1024 * 1024 }));
      const chunkSize = Number(cfg.chunkSizeBytes) || 4 * 1024 * 1024;

      if (file.size > chunkSize) {
        const totalChunks = Math.ceil(file.size / chunkSize);
        const initRes = await authFetch('/api/companion/gallery/import-zip/init', {
          method: 'POST',
          body: JSON.stringify({
            archiveName: file.name,
            totalBytes: file.size,
            totalChunks,
          }),
        });
        const initData = await initRes.json();
        if (!initRes.ok || !initData.uploadId) throw new Error(initData.error || 'ZIP init failed.');

        for (let idx = 0; idx < totalChunks; idx += 1) {
          const slice = file.slice(idx * chunkSize, Math.min(file.size, (idx + 1) * chunkSize));
          const fd = new FormData();
          fd.append('chunk', slice, `part_${idx}.bin`);
          const cRes = await authFetch(
            resolveApiUrl(`/api/companion/gallery/import-zip/chunk/${encodeURIComponent(initData.uploadId)}/${idx}`),
            { method: 'POST', body: fd }
          );
          if (!cRes.ok) throw new Error('Chunk upload failed.');
        }

        const finRes = await authFetch(
          `/api/companion/gallery/import-zip/finalize/${encodeURIComponent(initData.uploadId)}`,
          { method: 'POST' }
        );
        const finData = await finRes.json();
        if (!finRes.ok || !finData.ok) throw new Error(finData.error || 'ZIP import failed.');
        onToast(`Imported ${finData.importedCount} media file(s) into Our Photos.`);
      } else {
        const fd = new FormData();
        fd.append('file', file);
        const res = await authFetch('/api/companion/gallery/import-zip', { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || 'ZIP import failed.');
        onToast(`Imported ${data.importedCount} media file(s) into Our Photos.`);
      }
      await loadMedia();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'ZIP import failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleSetCover = async (item: CompanionGalleryItem) => {
    if (!activeWorld) return;
    try {
      const res = await authFetch('/api/companion/preferences', {
        method: 'PUT',
        body: JSON.stringify({
          [`world_cover_media_${activeWorld.id}`]: String(item.id),
        }),
      });
      if (!res.ok) throw new Error('Failed');
      onSetCoverMediaId(item.id);
      onToast(`Set "${item.title}" as cover photo for ${activeWorld.name}.`);
    } catch {
      onToast('Could not save World cover photo.', 'error');
    }
  };

  const handleDelete = async (item: CompanionGalleryItem) => {
    try {
      const res = await authFetch(`/api/companion/gallery/${item.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      onToast('Removed from Our Photos & Gallery.');
    } catch {
      onToast('Could not delete media.', 'error');
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#030B16] px-3 py-4 pb-24 text-[#F1F5F9] sm:px-6 sm:py-6 lg:pb-6">
      <div className="mx-auto max-w-5xl space-y-4">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#235475] bg-[#0B192B] p-3.5 sm:p-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border border-[#235475] bg-[#142C45] text-[#F1F5F9] hover:border-[#00D9FF]"
              title="Back to My World"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Heart className="h-4 w-4 shrink-0 text-[#EC4899]" />
                <h2 className="truncate font-display text-base font-semibold text-white">Our Photos</h2>
              </div>
              <p className="truncate text-[11px] text-[#94A3B8]">
                {activeWorld ? `${activeWorld.name} · ` : ''}{items.length} saved photos, GIFs &amp; videos
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleUploadFiles(e.target.files, 'image');
                e.currentTarget.value = '';
              }}
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleUploadFiles(e.target.files, 'video');
                e.currentTarget.value = '';
              }}
            />
            <input
              ref={zipInputRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              onChange={(e) => {
                void handleImportZip(e.target.files?.[0]);
                e.currentTarget.value = '';
              }}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => photoInputRef.current?.click()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#EC4899] px-3 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
              <span>Upload Photos</span>
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => videoInputRef.current?.click()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#235475] bg-[#142C45] px-3 text-xs font-medium text-[#00D9FF] hover:border-[#00D9FF] disabled:opacity-50"
            >
              <Film className="h-3.5 w-3.5" />
              <span>Upload Videos</span>
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => zipInputRef.current?.click()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#A855F7]/50 bg-[#A855F7]/15 px-3 text-xs font-medium text-purple-200 hover:bg-[#A855F7]/25 disabled:opacity-50"
            >
              <PackageOpen className="h-3.5 w-3.5" />
              <span>Import ZIP</span>
            </button>
          </div>
        </div>

        {/* Album Pills */}
        <div className="overflow-x-auto pb-1">
          <div className="flex min-w-max items-center gap-1.5">
            {ALBUMS.map((a) => {
              const active = album === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setAlbum(a.id)}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'border-[#EC4899] bg-[#EC4899]/20 text-pink-200'
                      : 'border-[#235475] bg-[#0B192B] text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <span>{a.label}</span>
                  <span className="rounded-md bg-black/30 px-1.5 py-0.5 text-[10px] tabular-nums">
                    {albumCounts[a.id]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Grid: 2 columns mobile, 4 columns desktop */}
        {loading ? (
          <div className="flex h-48 items-center justify-center gap-2 text-xs text-[#94A3B8]">
            <Loader2 className="h-4 w-4 animate-spin text-[#00D9FF]" />
            <span>Loading Our Photos…</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#235475] bg-[#0B192B] px-4 py-12 text-center">
            <ImageIcon className="h-8 w-8 text-[#94A3B8]/60" />
            <p className="mt-2 text-sm font-medium text-[#F1F5F9]">No media in {ALBUMS.find((x) => x.id === album)?.label}</p>
            <p className="mt-1 max-w-sm text-xs text-[#94A3B8]">
              Upload photos, videos, or import your ZIP archive directly — no image generation API key required.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 sm:gap-3">
            {filtered.map((item) => (
              <AlbumMediaCard
                key={item.id}
                item={item}
                isCover={coverMediaId === item.id}
                onOpen={setPreviewItem}
                onSetCover={handleSetCover}
                onDelete={handleDelete}
                onToast={onToast}
              />
            ))}
          </div>
        )}
      </div>

      {previewItem && (
        <CompanionImageLightbox
          item={previewItem}
          onClose={() => setPreviewItem(null)}
          onToast={onToast}
        />
      )}
    </div>
  );
}
