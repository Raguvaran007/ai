import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderOpen,
  HardDrive,
  Heart,
  ImagePlus,
  Loader2,
  Lock,
  Music,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import { resolveApiUrl } from '../lib/api.ts';
import { auth, authFetch } from '../lib/firebase.ts';
import { saveAndShareBlob } from '../lib/native.ts';
import type {
  CompanionGalleryCategory,
  CompanionGalleryItem,
  CompanionProfile,
  CompanionSongTrack,
  GalleryStatsSummary,
  MusicProviderStatus,
} from '../types.ts';
import {
  CompanionAudioBubble,
  CompanionImageLightbox,
  CompanionSongCard,
  usePrivateMediaUrl,
} from './CompanionMediaMessage.tsx';

interface CompanionGalleryPanelProps {
  profile: CompanionProfile;
  imageProvider: { available: boolean; provider: string; note: string };
  musicProvider: MusicProviderStatus;
  voiceSpeed?: number;
  voicePitch?: number;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
  onOpenSettings: () => void;
}

type GalleryFilterId = 'all' | 'missing' | CompanionGalleryCategory;

const PAGE_SIZE = 24;

const CATEGORIES: Array<{ id: GalleryFilterId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'her_photos', label: 'Her Photos' },
  { id: 'romantic', label: 'Romantic' },
  { id: 'glamour', label: 'Glamour' },
  { id: 'mature_romantic', label: 'Mature Romantic' },
  { id: 'family_photos', label: 'Family Photos' },
  { id: 'nature', label: 'Nature' },
  { id: 'shared_images', label: 'Shared Images' },
  { id: 'voice_messages', label: 'Voice Messages' },
  { id: 'shared_songs', label: 'Shared Songs' },
  { id: 'original_songs', label: 'Original Songs' },
  { id: 'favorite_songs', label: 'Favorite Songs' },
  { id: 'recently_played', label: 'Recently Played' },
  { id: 'missing', label: 'Missing Files' },
];

const SONG_TAB_IDS = new Set<string>(['shared_songs', 'original_songs', 'favorite_songs', 'songs']);

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function GalleryCard({
  item,
  companionAvatarUrl,
  companionName,
  voiceSpeed,
  voicePitch,
  reuploading,
  onOpen,
  onFavorite,
  onSetRef,
  onRegenerate,
  onReuploadRequest,
  onDelete,
  onToast,
}: {
  item: CompanionGalleryItem;
  companionAvatarUrl: string;
  companionName: string;
  voiceSpeed?: number;
  voicePitch?: number;
  reuploading: boolean;
  onOpen: (item: CompanionGalleryItem) => void;
  onFavorite: (item: CompanionGalleryItem) => void;
  onSetRef: (item: CompanionGalleryItem) => void;
  onRegenerate: (item: CompanionGalleryItem) => void;
  onReuploadRequest: (item: CompanionGalleryItem) => void;
  onDelete: (item: CompanionGalleryItem) => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const knownMissing = item.isAvailable === false;
  const shouldFetch =
    !knownMissing && (item.mediaType === 'image' || item.mediaType === 'video') && Boolean(item.fileUrl);
  const { blobUrl, blob, error, retry } = usePrivateMediaUrl(shouldFetch ? item.fileUrl : null);

  const handleSave = async (share: boolean) => {
    if (!blob) return;
    const m = (item.mimeType || '').toLowerCase();
    const ext = m.includes('gif')
      ? 'gif'
      : m.includes('png')
        ? 'png'
        : m.includes('webp')
          ? 'webp'
          : m.includes('webm')
            ? 'webm'
            : m.includes('quicktime') || m.includes('mov')
              ? 'mov'
              : m.includes('mp4') || item.mediaType === 'video'
                ? 'mp4'
                : 'jpg';
    try {
      await saveAndShareBlob({
        blob,
        filename: `${item.title.replace(/\s+/g, '_')}.${ext}`,
        title: item.title,
        share,
      });
      onToast(share ? 'Opened share sheet.' : 'Downloaded.');
    } catch {
      onToast('Could not save file.', 'error');
    }
  };

  if (item.source === 'shared_song' && item.songMeta) {
    return (
      <div className="space-y-1.5 rounded-2xl border border-[#A855F7]/20 bg-[#0B192B]/90 p-2">
        <CompanionSongCard
          song={{ ...item.songMeta, galleryItemId: item.id, isFavorite: item.isFavorite }}
          onToggleFavorite={() => onFavorite(item)}
          onToast={onToast}
        />
        <div className="flex items-center justify-between px-1 text-[10px] text-[#94A3B8]">
          <span>Shared {new Date(item.createdAt).toLocaleDateString()}</span>
          <button
            type="button"
            onClick={() => onDelete(item)}
            className="flex items-center gap-1 hover:text-red-400"
          >
            <Trash2 className="h-3 w-3" />
            <span>Remove</span>
          </button>
        </div>
      </div>
    );
  }

  if (item.mediaType === 'audio') {
    return (
      <div className="rounded-2xl border border-[#EC4899]/20 bg-[#0B192B] p-3 space-y-2 shadow-[0_0_20px_rgba(236,72,153,0.06)]">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-[#F1F5F9]">{item.title}</p>
            <p className="truncate text-[10px] text-[#94A3B8]">{item.caption || 'Voice message'}</p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onFavorite(item)}
              className={`rounded p-1 hover:bg-white/10 ${item.isFavorite ? 'text-[#EC4899]' : 'text-[#94A3B8]'}`}
              title="Favorite"
            >
              <Heart className={`h-3.5 w-3.5 ${item.isFavorite ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => onDelete(item)}
              className="rounded p-1 text-[#94A3B8] hover:text-red-400"
              title="Delete audio"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        {knownMissing ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-500/10 px-2.5 py-2 text-[10px] text-amber-200">
            <span className="truncate">Missing file</span>
            <button
              type="button"
              disabled={reuploading}
              onClick={() => onReuploadRequest(item)}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/25 px-2.5 py-1 font-semibold text-amber-100 hover:bg-amber-500/35 disabled:opacity-50"
            >
              {reuploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
              <span>Re-upload</span>
            </button>
          </div>
        ) : (
          <CompanionAudioBubble
            item={item}
            companionAvatarUrl={companionAvatarUrl}
            companionName={companionName}
            defaultSpeed={voiceSpeed}
            defaultPitch={voicePitch}
            onToast={onToast}
          />
        )}
      </div>
    );
  }

  return (
    <div
      className={`group flex flex-col overflow-hidden rounded-2xl border bg-[#0B192B] transition-all ${
        knownMissing
          ? 'border-amber-400/30 shadow-[0_0_16px_rgba(251,191,36,0.06)]'
          : 'border-[#EC4899]/20 hover:border-[#EC4899]/50 shadow-[0_0_20px_rgba(168,85,247,0.07)]'
      }`}
    >
      <div className="relative h-44 w-full overflow-hidden bg-[#060E17]">
        {blobUrl ? (
          item.mediaType === 'video' ? (
            <video
              src={blobUrl}
              controls
              playsInline
              preload="metadata"
              className="h-full w-full bg-black object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <button
              type="button"
              onClick={() => onOpen(item)}
              className="h-full w-full"
              aria-label={`Preview ${item.title}`}
            >
              <img
                src={blobUrl}
                alt={item.title}
                loading="lazy"
                className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
              />
            </button>
          )
        ) : knownMissing ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-3 text-center">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-500/15 text-amber-300">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[11px] font-medium text-amber-200">File missing</p>
              <p className="text-[9.5px] text-[#94A3B8]">Record &amp; chat links kept</p>
            </div>
            <button
              type="button"
              disabled={reuploading}
              onClick={() => onReuploadRequest(item)}
              className="inline-flex items-center gap-1 rounded-full bg-[#EC4899] px-3 py-1 text-[10px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {reuploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
              <span>Re-upload</span>
            </button>
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 text-xs text-[#94A3B8]">
            {error ? (
              <>
                <span className="text-amber-300">Unavailable</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={retry}
                    className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[10px] font-medium text-white hover:bg-white/20"
                  >
                    <RefreshCw className="h-2.5 w-2.5" />
                    <span>Retry</span>
                  </button>
                  <button
                    type="button"
                    disabled={reuploading}
                    onClick={() => onReuploadRequest(item)}
                    className="inline-flex items-center gap-1 rounded-full bg-[#EC4899]/80 px-2.5 py-0.5 text-[10px] font-medium text-white hover:bg-[#EC4899]"
                  >
                    <Upload className="h-2.5 w-2.5" />
                    <span>Re-upload</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-[#EC4899]" />
                <span className="text-[10px]">Loading…</span>
              </>
            )}
          </div>
        )}

        {item.isReference && (
          <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-[#EC4899]/90 px-2 py-0.5 text-[9.5px] font-semibold text-white shadow">
            Ref
          </span>
        )}
        <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/65 px-2 py-0.5 text-[9.5px] text-white/90">
          {item.mimeType === 'image/gif'
            ? 'GIF'
            : item.mediaType === 'video'
              ? 'VIDEO'
              : item.isFictional
                ? 'Private'
                : 'Photo'}
        </span>
      </div>

      <div className="flex flex-col gap-1.5 p-2.5">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-[#F1F5F9]">{item.title}</p>
          <p className="truncate text-[10px] text-[#94A3B8]">
            {item.archiveName || item.attribution || new Date(item.createdAt).toLocaleDateString()}
            {item.fileSize > 0 ? ` · ${formatBytes(item.fileSize)}` : ''}
          </p>
        </div>
        <div className="flex items-center justify-between gap-1 text-[#94A3B8]">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onFavorite(item)}
              className={`rounded-lg p-1.5 hover:bg-white/10 ${item.isFavorite ? 'text-[#EC4899]' : ''}`}
              title="Favorite"
            >
              <Heart className={`h-3.5 w-3.5 ${item.isFavorite ? 'fill-current' : ''}`} />
            </button>
            {blob && (
              <>
                <button
                  type="button"
                  onClick={() => handleSave(false)}
                  className="rounded-lg p-1.5 hover:bg-white/10 hover:text-white"
                  title="Download"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleSave(true)}
                  className="rounded-lg p-1.5 hover:bg-white/10 hover:text-white"
                  title="Share"
                >
                  <Share2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            {item.prompt && !knownMissing && (
              <button
                type="button"
                onClick={() => onRegenerate(item)}
                className="rounded-lg p-1.5 hover:bg-white/10 hover:text-[#EC4899]"
                title="Regenerate"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1">
            {(item.category === 'her_photos' || item.category === 'family_photos') && !knownMissing && (
              <button
                type="button"
                onClick={() => onSetRef(item)}
                className="rounded-full bg-[#142C45] px-2 py-0.5 text-[9.5px] font-medium text-[#CBD5E1] hover:bg-[#EC4899] hover:text-white"
                title="Use as face/character reference"
              >
                {item.isReference ? 'Ref ✓' : 'Use Ref'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onDelete(item)}
              className="rounded-lg p-1.5 hover:bg-red-500/20 hover:text-red-400"
              title="Delete"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function CompanionGalleryPanel({
  profile,
  musicProvider,
  voiceSpeed,
  voicePitch,
  onToast,
  onOpenSettings,
}: CompanionGalleryPanelProps) {
  const [category, setCategory] = useState<GalleryFilterId>('all');
  const [archiveFilter, setArchiveFilter] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<CompanionGalleryItem[]>([]);
  const [stats, setStats] = useState<GalleryStatsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [importingZip, setImportingZip] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [reuploadingId, setReuploadingId] = useState<number | null>(null);
  const [showTools, setShowTools] = useState(false);
  const [confirmClearGenerated, setConfirmClearGenerated] = useState(false);
  const [clearingGenerated, setClearingGenerated] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ pct: number; label: string } | null>(null);

  const [natureQuery, setNatureQuery] = useState('misty mountains sunset');
  const [searchingNature, setSearchingNature] = useState(false);
  const [songQuery, setSongQuery] = useState('');
  const [searchingSongs, setSearchingSongs] = useState(false);
  const [songResults, setSongResults] = useState<CompanionSongTrack[]>([]);
  const [genPrompt, setGenPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<CompanionGalleryItem | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const zipFileRef = useRef<HTMLInputElement | null>(null);
  const reuploadFileRef = useRef<HTMLInputElement | null>(null);
  const pendingReuploadItemRef = useRef<CompanionGalleryItem | null>(null);

  const safeParseJson = async <T,>(res: Response, fallbackMsg: string): Promise<T> => {
    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();
    if (!contentType.toLowerCase().includes('application/json')) {
      const snippet = text.trim().slice(0, 120);
      if (snippet.startsWith('<')) {
        throw new Error(`${fallbackMsg} (Server returned HTML instead of JSON — HTTP ${res.status}.)`);
      }
      throw new Error(snippet || `${fallbackMsg} (HTTP ${res.status})`);
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error(`${fallbackMsg} (Invalid JSON response — HTTP ${res.status})`);
    }
  };

  const uploadWithProgress = async <T,>(
    endpoint: string,
    form: FormData,
    extractingLabel: string,
    fallbackMsg: string,
    method: 'POST' | 'PUT' = 'POST'
  ): Promise<T> => {
    const user = await auth.authStateReady().then(() => auth.currentUser);
    if (!user) throw new Error('Please sign in to upload media.');
    const token = await user.getIdToken(false);
    const url = resolveApiUrl(endpoint);

    return new Promise<T>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.timeout = 120_000;
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          const pct = Math.min(95, Math.round((ev.loaded / ev.total) * 100));
          setUploadProgress({ pct, label: pct >= 95 ? extractingLabel : `Uploading… ${pct}%` });
        }
      };
      xhr.onload = () => {
        const ct = xhr.getResponseHeader('content-type') || '';
        const raw = xhr.responseText || '';
        if (!ct.toLowerCase().includes('application/json')) {
          if (raw.trim().startsWith('<')) {
            reject(new Error(`${fallbackMsg} (Server returned HTML — HTTP ${xhr.status}).`));
            return;
          }
          reject(new Error(raw.trim().slice(0, 140) || `${fallbackMsg} (HTTP ${xhr.status}).`));
          return;
        }
        try {
          const parsed = JSON.parse(raw) as T & { error?: string; ok?: boolean };
          if (xhr.status < 200 || xhr.status >= 300) {
            reject(new Error(parsed.error || `${fallbackMsg} (HTTP ${xhr.status}).`));
            return;
          }
          resolve(parsed);
        } catch {
          reject(new Error(`${fallbackMsg} (Invalid JSON — HTTP ${xhr.status}).`));
        }
      };
      xhr.onerror = () => reject(new Error('Network error during upload. Check your connection and retry.'));
      xhr.ontimeout = () => reject(new Error('Upload timed out. Try a smaller file or retry.'));
      xhr.send(form);
    });
  };

  const loadGallery = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (category !== 'all') qs.set('category', category);
      if (search.trim()) qs.set('search', search.trim());
      if (dateFilter) qs.set('date', dateFilter);
      if (archiveFilter) qs.set('archive', archiveFilter);
      if (favoritesOnly) qs.set('favoritesOnly', 'true');
      const res = await authFetch(`/api/companion/gallery?${qs.toString()}`);
      const data = await safeParseJson<{
        items?: CompanionGalleryItem[];
        stats?: GalleryStatsSummary;
        error?: string;
      }>(res, 'Could not load private gallery');
      if (!res.ok) {
        onToast(data.error || 'Could not load private gallery.', 'error');
        return;
      }
      setItems(data.items || []);
      if (data.stats) setStats(data.stats);
      setPage(1);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not load private gallery.', 'error');
    } finally {
      setLoading(false);
    }
  }, [category, search, dateFilter, archiveFilter, favoritesOnly, onToast]);

  useEffect(() => {
    void loadGallery();
  }, [loadGallery]);

  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const pagedItems = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return items.slice(start, start + PAGE_SIZE);
  }, [items, page]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadProgress({ pct: 5, label: `Uploading ${file.name}…` });
    try {
      const form = new FormData();
      form.append('file', file);
      const targetCat =
        category === 'all' || category === 'missing'
          ? 'her_photos'
          : SONG_TAB_IDS.has(category)
            ? 'songs'
            : category === 'recently_played'
              ? 'voice_messages'
              : category;
      form.append('category', targetCat);
      if (targetCat === 'her_photos') {
        form.append('isReference', 'true');
        form.append('referenceRole', 'companion');
      }
      const data = await uploadWithProgress<{ item?: CompanionGalleryItem; error?: string }>(
        '/api/companion/gallery/upload',
        form,
        'Verifying durable storage…',
        'Upload failed'
      );
      if (!data.item) throw new Error(data.error || 'Upload failed.');
      setUploadProgress({ pct: 100, label: 'Saved permanently!' });
      onToast('Saved permanently to your private gallery.');
      await loadGallery();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setUploading(false);
      setTimeout(() => setUploadProgress(null), 900);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleReuploadRequest = (item: CompanionGalleryItem) => {
    pendingReuploadItemRef.current = item;
    reuploadFileRef.current?.click();
  };

  const handleReuploadFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = pendingReuploadItemRef.current;
    if (reuploadFileRef.current) reuploadFileRef.current.value = '';
    pendingReuploadItemRef.current = null;
    if (!file || !target) return;

    setReuploadingId(target.id);
    setUploadProgress({ pct: 10, label: `Restoring "${target.title}"…` });
    try {
      const form = new FormData();
      form.append('file', file);
      const data = await uploadWithProgress<{ ok?: boolean; item?: CompanionGalleryItem; error?: string }>(
        `/api/companion/gallery/${target.id}/reupload`,
        form,
        'Verifying persistent database copy…',
        'Re-upload failed',
        'PUT'
      );
      if (!data.item) throw new Error(data.error || 'Re-upload failed.');
      setUploadProgress({ pct: 100, label: 'Restored!' });
      onToast(`Restored "${target.title}" permanently. Chat links preserved.`);
      await loadGallery();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Re-upload failed.', 'error');
    } finally {
      setReuploadingId(null);
      setTimeout(() => setUploadProgress(null), 900);
    }
  };

  const handleRecoverScan = async () => {
    if (recovering) return;
    setRecovering(true);
    try {
      const res = await authFetch('/api/companion/gallery/recover', { method: 'POST' });
      const data = await safeParseJson<{
        ok?: boolean;
        total?: number;
        available?: number;
        recoveredFromDisk?: number;
        repairedMetadata?: number;
        missing?: number;
        error?: string;
      }>(res, 'Recovery scan failed');
      if (!res.ok || !data.ok) throw new Error(data.error || 'Recovery scan failed.');
      onToast(
        `Scan complete: ${data.available ?? 0} usable, ${data.recoveredFromDisk ?? 0} recovered from disk, ${data.missing ?? 0} still missing.`
      );
      await loadGallery();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Recovery scan failed.', 'error');
    } finally {
      setRecovering(false);
    }
  };

  const handleClearGenerated = async () => {
    if (clearingGenerated) return;
    setClearingGenerated(true);
    try {
      const res = await authFetch('/api/companion/gallery/generated/all', { method: 'DELETE' });
      const data = await safeParseJson<{ deletedCount?: number; error?: string }>(res, 'Clear failed');
      if (!res.ok) throw new Error(data.error || 'Failed to clear AI-generated items.');
      onToast(`Cleared ${data.deletedCount ?? 0} AI-generated item(s).`);
      setConfirmClearGenerated(false);
      await loadGallery();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Clear failed.', 'error');
    } finally {
      setClearingGenerated(false);
    }
  };

  const handleImportZip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingZip(true);
    setUploadProgress({ pct: 5, label: `Preparing ${file.name}…` });
    try {
      const CHUNK_THRESHOLD = 4 * 1024 * 1024;
      let data: { ok?: boolean; importedCount?: number; skippedCount?: number; error?: string };

      if (file.size > CHUNK_THRESHOLD) {
        const cfgRes = await authFetch('/api/companion/gallery/import-zip/config');
        const cfg = await safeParseJson<{ ok?: boolean; chunkSizeBytes?: number; maxUploadBytes?: number; maxUploadMb?: number }>(
          cfgRes,
          'Could not read ZIP upload limits'
        );
        const chunkSize = cfg.chunkSizeBytes || 4 * 1024 * 1024;
        if (cfg.maxUploadBytes && file.size > cfg.maxUploadBytes) {
          throw new Error(`Archive exceeds maximum upload limit of ${cfg.maxUploadMb ?? 250} MB.`);
        }
        const totalChunks = Math.ceil(file.size / chunkSize);
        const initRes = await authFetch('/api/companion/gallery/import-zip/init', {
          method: 'POST',
          body: JSON.stringify({
            archiveName: file.name,
            totalBytes: file.size,
            totalChunks,
          }),
        });
        const initData = await safeParseJson<{ ok?: boolean; uploadId?: string; error?: string }>(
          initRes,
          'Could not initialize chunked ZIP upload'
        );
        if (!initRes.ok || !initData.ok || !initData.uploadId) {
          throw new Error(initData.error || 'Could not initialize chunked ZIP upload.');
        }

        const token = await auth.currentUser?.getIdToken(false);
        if (!token) throw new Error('Please sign in to upload media.');

        for (let idx = 0; idx < totalChunks; idx += 1) {
          const start = idx * chunkSize;
          const end = Math.min(file.size, start + chunkSize);
          const chunkForm = new FormData();
          chunkForm.append('chunk', file.slice(start, end), `part_${idx}.bin`);
          const pct = Math.min(92, Math.round(((idx + 1) / totalChunks) * 90));
          setUploadProgress({ pct, label: `Uploading chunk ${idx + 1}/${totalChunks}…` });
          const chunkRes = await fetch(
            resolveApiUrl(`/api/companion/gallery/import-zip/chunk/${encodeURIComponent(initData.uploadId)}/${idx}`),
            {
              method: 'PUT',
              headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
              body: chunkForm,
            }
          );
          const chunkData = await safeParseJson<{ ok?: boolean; error?: string }>(chunkRes, 'Chunk upload failed');
          if (!chunkRes.ok || !chunkData.ok) {
            throw new Error(chunkData.error || `Failed uploading chunk ${idx + 1}/${totalChunks}.`);
          }
        }

        setUploadProgress({ pct: 95, label: 'Extracting & verifying persistent storage…' });
        const finRes = await authFetch(
          `/api/companion/gallery/import-zip/finalize/${encodeURIComponent(initData.uploadId)}`,
          { method: 'POST' }
        );
        data = await safeParseJson(finRes, 'ZIP extraction failed');
        if (!finRes.ok && !data.error) throw new Error('ZIP extraction failed.');
      } else {
        const form = new FormData();
        form.append('file', file);
        data = await uploadWithProgress<{
          ok?: boolean;
          importedCount?: number;
          skippedCount?: number;
          error?: string;
        }>(
          '/api/companion/gallery/import-zip',
          form,
          'Extracting & verifying persistent storage…',
          'ZIP import failed'
        );
      }

      if (!data.ok) {
        throw new Error(data.error || 'No valid media files found in ZIP archive.');
      }
      setUploadProgress({ pct: 100, label: `Imported ${data.importedCount ?? 0} file(s)!` });
      onToast(
        `Saved ${data.importedCount ?? 0} media file(s) permanently${data.skippedCount ? ` (${data.skippedCount} skipped)` : ''}.`
      );
      await loadGallery();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'ZIP import failed.', 'error');
    } finally {
      setImportingZip(false);
      setTimeout(() => setUploadProgress(null), 1200);
      if (zipFileRef.current) zipFileRef.current.value = '';
    }
  };

  const handleNatureFetch = async () => {
    if (!natureQuery.trim()) return;
    setSearchingNature(true);
    try {
      const res = await authFetch('/api/companion/gallery/nature', {
        method: 'POST',
        body: JSON.stringify({ query: natureQuery.trim(), limit: 3 }),
      });
      const data = await safeParseJson<{ ok?: boolean; items?: CompanionGalleryItem[]; error?: string }>(
        res,
        'Nature search failed'
      );
      if (!res.ok || !data.ok) throw new Error(data.error || 'Nature search failed.');
      onToast(`Saved ${(data.items || []).length} real nature photo(s) to Gallery!`);
      setCategory('nature');
      await loadGallery();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not fetch nature photos.', 'error');
    } finally {
      setSearchingNature(false);
    }
  };

  const handleSongSearch = async () => {
    setSearchingSongs(true);
    try {
      const qs = new URLSearchParams();
      if (songQuery.trim()) qs.set('q', songQuery.trim());
      qs.set('mood', 'romantic');
      qs.set('limit', '4');
      const res = await authFetch(`/api/companion/music/search?${qs.toString()}`);
      const data = await safeParseJson<{ ok?: boolean; songs?: CompanionSongTrack[]; error?: string }>(
        res,
        'Song search failed'
      );
      if (!res.ok || !data.ok) throw new Error(data.error || 'Song search failed.');
      setSongResults(data.songs || []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not search songs.', 'error');
    } finally {
      setSearchingSongs(false);
    }
  };

  const handleSaveSong = async (song: CompanionSongTrack) => {
    try {
      const res = await authFetch('/api/companion/music/share', {
        method: 'POST',
        body: JSON.stringify({ song }),
      });
      if (res.ok) {
        onToast(`Saved "${song.title}" to Shared Songs.`);
        setSongResults((cur) => cur.filter((x) => x.id !== song.id));
        if (category !== 'shared_songs') setCategory('shared_songs');
        else await loadGallery();
      }
    } catch {
      onToast('Could not save song.', 'error');
    }
  };

  const handleGenerate = async (promptOverride?: string, catOverride?: CompanionGalleryCategory) => {
    const prompt = (promptOverride ?? genPrompt).trim();
    if (!prompt) return;
    setGenerating(true);
    setGenError(null);
    try {
      const targetCat =
        catOverride ||
        (category === 'all' ||
        category === 'missing' ||
        category === 'voice_messages' ||
        SONG_TAB_IDS.has(category) ||
        category === 'recently_played' ||
        category === 'shared_images'
          ? 'her_photos'
          : category);
      const res = await authFetch('/api/companion/gallery/generate', {
        method: 'POST',
        body: JSON.stringify({
          category: targetCat,
          title: `${profile.companionName} — ${prompt.slice(0, 32)}`,
          prompt,
        }),
      });
      const data = await safeParseJson<{ ok?: boolean; reason?: string; error?: string }>(
        res,
        'Image generation failed'
      );
      if (!res.ok || !data.ok) {
        const msg =
          data.reason === 'mature_mode_locked' && data.error
            ? data.error
            : data.error || 'Image generation is currently unavailable.';
        setGenError(msg);
        onToast(msg, 'error');
        return;
      }
      setGenPrompt('');
      onToast('Generated fictional image and saved permanently.');
      await loadGallery();
    } catch {
      const msg = 'Image generation is currently unavailable.';
      setGenError(msg);
      onToast(msg, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleFavorite = async (item: CompanionGalleryItem) => {
    try {
      const res = await authFetch(`/api/companion/gallery/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isFavorite: !item.isFavorite }),
      });
      if (res.ok) {
        const data = await safeParseJson<{ item?: CompanionGalleryItem }>(res, 'Could not update favorite');
        if (data.item) {
          setItems((cur) => cur.map((x) => (x.id === item.id ? data.item! : x)));
          if (previewItem?.id === item.id) setPreviewItem(data.item);
        }
      }
    } catch {
      onToast('Could not update favorite.', 'error');
    }
  };

  const handleSetRef = async (item: CompanionGalleryItem) => {
    try {
      const res = await authFetch(`/api/companion/gallery/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          isReference: true,
          referenceRole: item.category === 'family_photos' ? 'family' : 'companion',
        }),
      });
      if (res.ok) {
        onToast('Set as character visual reference.');
        await loadGallery();
      }
    } catch {
      onToast('Could not update reference.', 'error');
    }
  };

  const handleDelete = async (item: CompanionGalleryItem) => {
    try {
      const res = await authFetch(`/api/companion/gallery/${item.id}`, { method: 'DELETE' });
      if (res.ok) {
        setItems((cur) => cur.filter((x) => x.id !== item.id));
        onToast('Removed from private gallery.');
        void loadGallery();
      }
    } catch {
      onToast('Delete failed.', 'error');
    }
  };

  const storagePct = stats
    ? Math.min(100, Math.round((stats.totalBytes / Math.max(1, stats.quotaBytes)) * 100))
    : 0;

  const matureLocked =
    category === 'mature_romantic' && (!profile.matureModeEnabled || !profile.ageVerified);

  return (
    <div className="flex h-full overflow-hidden bg-[#071018] text-[#F1F5F9]">
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime,audio/wav,audio/mpeg,audio/ogg,audio/webm"
        className="hidden"
        onChange={handleUpload}
      />
      <input
        ref={zipFileRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        className="hidden"
        onChange={handleImportZip}
      />
      <input
        ref={reuploadFileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime,audio/wav,audio/mpeg,audio/ogg,audio/webm,audio/mp4"
        className="hidden"
        onChange={handleReuploadFilePicked}
      />

      {/* Desktop Left Sidebar (Albums + Storage + ZIP Collections) */}
      <aside className="hidden md:flex w-[228px] shrink-0 flex-col border-r border-white/10 bg-[#081320]">
        <div className="border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EC4899]/15 text-[#EC4899]">
              <FolderOpen className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate font-display text-xs font-semibold text-[#F1F5F9]">
                {profile.companionName} Gallery
              </p>
              <p className="text-[10px] text-[#94A3B8]">Durable private storage</p>
            </div>
          </div>
        </div>

        {/* Album List */}
        <nav className="flex-1 overflow-y-auto px-2 py-2 space-y-0.5">
          {CATEGORIES.map((c) => {
            const count = stats?.categoryCounts?.[c.id];
            const active = category === c.id && !archiveFilter;
            const isMissing = c.id === 'missing';
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setCategory(c.id);
                  setArchiveFilter(null);
                }}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors ${
                  active
                    ? isMissing
                      ? 'bg-amber-500/20 text-amber-200 border border-amber-400/35'
                      : 'bg-gradient-to-r from-[#EC4899]/20 to-[#A855F7]/20 text-white border border-[#EC4899]/40'
                    : isMissing
                      ? 'text-amber-300/90 hover:bg-amber-500/10 border border-transparent'
                      : 'text-[#94A3B8] hover:bg-white/5 hover:text-white border border-transparent'
                }`}
              >
                <span className="truncate">{c.label}</span>
                {typeof count === 'number' && (
                  <span
                    className={`ml-2 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-mono tabular-nums ${
                      active
                        ? 'bg-white/15 text-white'
                        : isMissing && count > 0
                          ? 'bg-amber-500/20 text-amber-200'
                          : 'bg-white/5 text-[#64748B]'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}

          {stats && stats.zipCollections.length > 0 && (
            <div className="pt-3 mt-2 border-t border-white/10 space-y-1 px-1">
              <p className="px-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#A855F7]">
                ZIP Collections
              </p>
              {stats.zipCollections.map((col) => {
                const active = archiveFilter === col.name;
                return (
                  <button
                    key={col.name}
                    type="button"
                    onClick={() => {
                      setCategory('all');
                      setArchiveFilter(active ? null : col.name);
                    }}
                    className={`flex w-full items-center justify-between gap-1.5 rounded-xl px-2 py-1.5 text-left text-[11px] transition-colors ${
                      active
                        ? 'bg-[#A855F7]/20 text-[#E9D5FF] border border-[#A855F7]/40'
                        : 'text-[#94A3B8] hover:bg-white/5 hover:text-white border border-transparent'
                    }`}
                  >
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <Archive className="h-3 w-3 shrink-0 text-[#A855F7]" />
                      <span className="truncate">{col.name}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[9.5px] text-[#64748B]">
                      {col.usableCount}/{col.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </nav>

        {/* Storage Usage Bar */}
        {stats && (
          <div className="border-t border-white/10 bg-[#071018] p-3 space-y-2">
            <div className="flex items-center justify-between text-[10.5px]">
              <span className="inline-flex items-center gap-1 font-medium text-[#CBD5E1]">
                <HardDrive className="h-3 w-3 text-[#EC4899]" />
                Storage Usage
              </span>
              <span className="font-mono text-[#94A3B8] tabular-nums">{storagePct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#142C45]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#EC4899] to-[#A855F7] transition-all"
                style={{ width: `${Math.max(stats.totalBytes > 0 ? 2 : 0, storagePct)}%` }}
              />
            </div>
            <p className="text-[10px] text-[#94A3B8] tabular-nums">
              {formatBytes(stats.totalBytes)} / {formatBytes(stats.quotaBytes)} · {stats.usableCount} usable
              {stats.missingCount > 0 ? ` · ${stats.missingCount} missing` : ''}
            </p>
          </div>
        )}
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Mobile Album Tabs */}
        <div className="md:hidden shrink-0 overflow-x-auto border-b border-white/10 bg-[#081320] px-3 py-2">
          <div className="flex items-center gap-1.5 min-w-max">
            {CATEGORIES.map((c) => {
              const count = stats?.categoryCounts?.[c.id];
              const active = category === c.id && !archiveFilter;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setCategory(c.id);
                    setArchiveFilter(null);
                  }}
                  className={`rounded-full px-3 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                    active
                      ? c.id === 'missing'
                        ? 'bg-amber-500 text-black'
                        : 'bg-[#EC4899] text-white'
                      : 'bg-[#0B192B] text-[#94A3B8] border border-white/10'
                  }`}
                >
                  {c.label}
                  {typeof count === 'number' ? ` (${count})` : ''}
                </button>
              );
            })}
          </div>
        </div>

        {/* Mobile Storage + ZIP strip */}
        {stats && (
          <div className="md:hidden shrink-0 flex items-center justify-between gap-2 border-b border-white/10 bg-[#071018] px-3 py-1.5 text-[10px] text-[#94A3B8]">
            <span className="truncate">
              <strong className="text-[#F1F5F9]">{formatBytes(stats.totalBytes)}</strong> / {formatBytes(stats.quotaBytes)} · {stats.usableCount} usable
              {stats.missingCount > 0 ? (
                <span className="text-amber-300"> · {stats.missingCount} missing</span>
              ) : null}
            </span>
            <button
              type="button"
              onClick={handleRecoverScan}
              disabled={recovering}
              className="shrink-0 rounded-full border border-[#A855F7]/35 bg-[#A855F7]/15 px-2.5 py-0.5 font-medium text-[#E9D5FF]"
            >
              {recovering ? 'Scanning…' : 'Scan'}
            </button>
          </div>
        )}

        {/* Toolbar */}
        <div className="shrink-0 flex flex-wrap items-center gap-2 border-b border-white/10 bg-[#0B192B] px-3 py-2.5 sm:px-4">
          <div className="relative min-w-0 flex-1 basis-[150px]">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#94A3B8]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search titles, tags, archives…"
              className="w-full rounded-xl border border-white/10 bg-[#071018] py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-[#64748B] focus:border-[#EC4899]/50 focus:outline-none"
            />
          </div>
          <div className="relative min-w-0">
            <Calendar className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#94A3B8]" />
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="max-w-[140px] rounded-xl border border-white/10 bg-[#071018] py-1.5 pl-8 pr-2 text-xs text-white focus:outline-none sm:max-w-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setFavoritesOnly((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium ${
              favoritesOnly
                ? 'border-[#EC4899]/50 bg-[#EC4899]/20 text-[#F9A8D4]'
                : 'border-white/10 bg-[#071018] text-[#94A3B8] hover:text-white'
            }`}
          >
            <Heart className={`h-3.5 w-3.5 ${favoritesOnly ? 'fill-current' : ''}`} />
            <span className="hidden sm:inline">Favorites</span>
          </button>

          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#EC4899] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
          >
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            <span>Upload</span>
          </button>
          <button
            type="button"
            disabled={importingZip}
            onClick={() => zipFileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#A855F7]/45 bg-[#A855F7]/20 px-3 py-1.5 text-xs font-medium text-[#E9D5FF] hover:bg-[#A855F7]/30 disabled:opacity-50"
          >
            {importingZip ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{importingZip ? 'Importing…' : 'Import ZIP'}</span>
            <span className="sm:hidden">ZIP</span>
          </button>
          <button
            type="button"
            onClick={() => setShowTools((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium ${
              showTools
                ? 'border-[#38BDF8]/50 bg-[#38BDF8]/15 text-[#BAE6FD]'
                : 'border-white/10 bg-[#071018] text-[#CBD5E1] hover:text-white'
            }`}
          >
            <Wrench className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Tools</span>
          </button>
        </div>

        {/* Active Archive Pill */}
        {archiveFilter && (
          <div className="shrink-0 flex items-center gap-2 border-b border-white/10 bg-[#081320] px-4 py-1.5 text-xs text-[#E9D5FF]">
            <Archive className="h-3.5 w-3.5 text-[#A855F7]" />
            <span className="truncate">Collection: {archiveFilter}</span>
            <button
              type="button"
              onClick={() => setArchiveFilter(null)}
              className="ml-auto inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white hover:bg-white/20"
            >
              <X className="h-3 w-3" />
              <span>Clear</span>
            </button>
          </div>
        )}

        {/* Collapsible Gallery Tools Panel */}
        {showTools && (
          <div className="shrink-0 border-b border-white/10 bg-[#081320] px-3 py-3 sm:px-4">
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-xl border border-[#A855F7]/25 bg-[#0B192B] p-3 flex flex-col justify-between gap-2">
                <div>
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F9]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#38BDF8]" />
                    Scan &amp; Recover Storage
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-[#94A3B8]">
                    Checks every record, promotes disk-only files into durable database storage, and reports exact missing files without deleting rows.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={recovering}
                  onClick={handleRecoverScan}
                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-[#142C45] px-3 text-xs font-medium text-[#E2E8F0] hover:bg-[#1b3a59] disabled:opacity-50"
                >
                  {recovering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  <span>{recovering ? 'Scanning…' : 'Scan & Recover Now'}</span>
                </button>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#0B192B] p-3 flex flex-col justify-between gap-2">
                <div>
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F9]">
                    <Archive className="h-3.5 w-3.5 text-[#A855F7]" />
                    Restore Missing ZIP Media
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-[#94A3B8]">
                    Re-import Vektor_Dream_Full_Images.zip (up to 250 MB) to restore missing files in-place with original IDs and chat links intact.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={importingZip}
                  onClick={() => zipFileRef.current?.click()}
                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-[#A855F7]/25 px-3 text-xs font-medium text-[#E9D5FF] hover:bg-[#A855F7]/35 disabled:opacity-50"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>Import / Restore ZIP</span>
                </button>
              </div>

              <div className="rounded-xl border border-red-400/20 bg-[#0B192B] p-3 flex flex-col justify-between gap-2">
                <div>
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F1F5F9]">
                    <Trash2 className="h-3.5 w-3.5 text-red-400" />
                    Clear AI-Generated Images
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-[#94A3B8]">
                    Removes only AI-generated entries. Uploaded photos, ZIP media, references, and chat memories stay safe.
                  </p>
                </div>
                {confirmClearGenerated ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={clearingGenerated}
                      onClick={handleClearGenerated}
                      className="flex-1 h-8 rounded-lg bg-red-600 px-2.5 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
                    >
                      {clearingGenerated ? 'Clearing…' : 'Confirm Clear'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearGenerated(false)}
                      className="h-8 rounded-lg bg-[#142C45] px-2.5 text-xs text-[#CBD5E1]"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearGenerated(true)}
                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-red-400/30 bg-red-500/10 px-3 text-xs font-medium text-red-200 hover:bg-red-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear AI-Generated</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Upload / Restore Progress Bar */}
        {uploadProgress && (
          <div className="shrink-0 border-b border-[#EC4899]/30 bg-[#0B192B] px-3 py-2 sm:px-4">
            <div className="flex items-center justify-between text-[11px] font-medium text-[#F9A8D4] mb-1">
              <span>{uploadProgress.label}</span>
              <span className="font-mono tabular-nums">{uploadProgress.pct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#142C45]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#EC4899] to-[#A855F7] transition-all duration-200"
                style={{ width: `${Math.max(4, Math.min(100, uploadProgress.pct))}%` }}
              />
            </div>
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-4 space-y-4">
          {/* Missing Banner (honest status + one-tap ZIP restore / Scan) */}
          {stats && stats.missingCount > 0 && category !== 'missing' && !archiveFilter && (
            <div className="flex flex-col gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2 text-xs text-amber-100">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <div>
                  <span className="font-semibold">{stats.missingCount} older file(s) need re-upload.</span>{' '}
                  <span className="text-amber-200/80">
                    New uploads are now permanently verified in database storage. Re-import your ZIP or tap Re-upload on missing items to restore them in-place.
                  </span>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCategory('missing')}
                  className="rounded-full border border-amber-400/35 bg-amber-500/20 px-3 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/30"
                >
                  View Missing
                </button>
                <button
                  type="button"
                  onClick={handleRecoverScan}
                  disabled={recovering}
                  className="rounded-full bg-[#142C45] px-3 py-1 text-[11px] font-medium text-white hover:bg-[#1b3a59]"
                >
                  {recovering ? 'Scanning…' : 'Scan'}
                </button>
              </div>
            </div>
          )}

          {/* Contextual Action Strips */}
          {category === 'nature' && (
            <div className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-[#0B192B] p-3 sm:flex-row sm:items-center">
              <input
                type="text"
                value={natureQuery}
                onChange={(e) => setNatureQuery(e.target.value)}
                placeholder="Search real nature photos (e.g., waterfalls, rain, full moon)…"
                className="flex-1 rounded-xl border border-white/10 bg-[#071018] px-3 py-2 text-xs text-white focus:border-[#EC4899]/50 focus:outline-none"
              />
              <button
                type="button"
                disabled={searchingNature}
                onClick={handleNatureFetch}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#EC4899] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {searchingNature ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                <span>Fetch Nature Photos</span>
              </button>
            </div>
          )}

          {(category === 'shared_songs' || category === 'songs') && (
            <div className="rounded-2xl border border-white/10 bg-[#0B192B] p-3.5 space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="text"
                  value={songQuery}
                  onChange={(e) => setSongQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSongSearch();
                  }}
                  placeholder="Search Tamil or English songs to preview & save…"
                  className="flex-1 rounded-xl border border-white/10 bg-[#071018] px-3 py-2 text-xs text-white focus:border-[#EC4899]/50 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={searchingSongs}
                  onClick={handleSongSearch}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#EC4899] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {searchingSongs ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Music className="h-3.5 w-3.5" />}
                  <span>Find Songs</span>
                </button>
              </div>
              {songResults.length > 0 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {songResults.map((s) => (
                    <div key={s.id} className="space-y-1.5">
                      <CompanionSongCard song={s} onToast={onToast} />
                      <button
                        type="button"
                        onClick={() => handleSaveSong(s)}
                        className="rounded-lg bg-[#142C45] px-3 py-1 text-[11px] font-medium text-[#F9A8D4] hover:bg-[#EC4899] hover:text-white"
                      >
                        Save to Shared Songs
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {category === 'original_songs' && !musicProvider.available && (
            <div className="rounded-2xl border border-white/10 bg-[#0B192B] p-3.5 text-xs text-[#94A3B8]">
              <div className="flex items-center gap-1.5 font-semibold text-white">
                <Music className="h-4 w-4 text-[#EC4899]" />
                <span>Original Songs</span>
              </div>
              <p className="mt-1">Singing audio is currently unavailable. Original lyrics and matching song search are ready.</p>
            </div>
          )}

          {(category === 'her_photos' ||
            category === 'romantic' ||
            category === 'glamour' ||
            category === 'family_photos') && (
            <div className="rounded-2xl border border-[#EC4899]/20 bg-[#0B192B] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-[#F1F5F9]">
                  <Sparkles className="h-3.5 w-3.5 text-[#EC4899]" />
                  <span>Generate Fictional Photo ({profile.companionName})</span>
                </span>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={genPrompt}
                  onChange={(e) => setGenPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && genPrompt.trim() && !generating) {
                      void handleGenerate();
                    }
                  }}
                  placeholder="e.g., smiling in a pink silk saree on a rainy evening balcony…"
                  className="flex-1 rounded-xl border border-white/10 bg-[#071018] px-3 py-2 text-xs text-white focus:border-[#EC4899]/50 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={generating || !genPrompt.trim()}
                  onClick={() => handleGenerate()}
                  className="rounded-xl bg-[#EC4899] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-40"
                >
                  {generating ? 'Generating…' : 'Generate'}
                </button>
              </div>
              {genError && <p className="text-[11px] text-amber-300">{genError}</p>}
            </div>
          )}

          {/* Main Grid */}
          {matureLocked ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[#EC4899]/25 bg-[#0B192B] px-6 py-12 text-center">
              <Lock className="h-8 w-8 text-[#EC4899]" />
              <h3 className="mt-3 text-sm font-semibold text-white">Mature Romantic Mode (18+) Locked</h3>
              <p className="mt-1 max-w-md text-xs text-[#94A3B8]">
                Mature Romantic Mode is disabled by default. Confirm you are 18+ and turn it on in Companion Settings to unlock tasteful adult romantic content.
              </p>
              <button
                type="button"
                onClick={onOpenSettings}
                className="mt-4 rounded-full bg-[#EC4899] px-4 py-2 text-xs font-semibold text-white"
              >
                Open Settings
              </button>
            </div>
          ) : loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-xs text-[#94A3B8]">
              <Loader2 className="h-4 w-4 animate-spin text-[#EC4899]" />
              <span>Loading your private gallery…</span>
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-[#0B192B]/40 py-14 text-center px-4">
              {category === 'voice_messages' ? (
                <Volume2 className="h-7 w-7 text-[#EC4899]/60" />
              ) : SONG_TAB_IDS.has(category) || category === 'recently_played' ? (
                <Music className="h-7 w-7 text-[#EC4899]/60" />
              ) : category === 'missing' ? (
                <ShieldCheck className="h-7 w-7 text-emerald-400" />
              ) : (
                <ImagePlus className="h-7 w-7 text-[#EC4899]/60" />
              )}
              <p className="mt-3 text-sm font-medium text-white">
                {category === 'missing' ? 'No missing files!' : 'No items here yet'}
              </p>
              <p className="mt-1 max-w-sm text-xs text-[#94A3B8]">
                {category === 'missing'
                  ? 'Every item in your private gallery has a verified binary copy stored permanently.'
                  : SONG_TAB_IDS.has(category)
                    ? `Ask ${profile.companionName} for "love song anupu" or use Find Songs above.`
                    : `Upload photos, GIFs, videos, or import a ZIP archive. Every upload is verified in durable database storage.`}
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3 xl:grid-cols-4">
                {pagedItems.map((item) => (
                  <GalleryCard
                    key={item.id}
                    item={item}
                    companionAvatarUrl={profile.avatarUrl}
                    companionName={profile.companionName}
                    voiceSpeed={voiceSpeed}
                    voicePitch={voicePitch}
                    reuploading={reuploadingId === item.id}
                    onOpen={setPreviewItem}
                    onFavorite={handleFavorite}
                    onSetRef={handleSetRef}
                    onRegenerate={(it) => handleGenerate(it.prompt || it.title, it.category)}
                    onReuploadRequest={handleReuploadRequest}
                    onDelete={handleDelete}
                    onToast={onToast}
                  />
                ))}
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between gap-2 pb-20 md:pb-4 pt-2 border-t border-white/10 text-xs text-[#94A3B8]">
                  <span className="tabular-nums">
                    Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, items.length)} of {items.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-[#0B192B] border border-white/10 px-3 text-white hover:bg-[#142C45] disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      <span>Prev</span>
                    </button>
                    <span className="px-2 font-mono text-[11px] tabular-nums text-[#CBD5E1]">
                      {page}/{totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-[#0B192B] border border-white/10 px-3 text-white hover:bg-[#142C45] disabled:opacity-40"
                    >
                      <span>Next</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
              {totalPages <= 1 && <div className="h-16 md:h-2" />}
            </>
          )}
        </div>
      </div>

      {previewItem && (
        <CompanionImageLightbox
          item={previewItem}
          onClose={() => setPreviewItem(null)}
          onToggleFavorite={handleFavorite}
          onToast={onToast}
        />
      )}
    </div>
  );
}
