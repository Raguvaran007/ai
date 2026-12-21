import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Download,
  Heart,
  ImagePlus,
  Loader2,
  Lock,
  Music,
  RefreshCw,
  Search,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { saveAndShareBlob } from '../lib/native.ts';
import type {
  CompanionGalleryCategory,
  CompanionGalleryItem,
  CompanionProfile,
  CompanionSongTrack,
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

const CATEGORIES: Array<{ id: 'all' | CompanionGalleryCategory; label: string }> = [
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
];

const SONG_TAB_IDS = new Set<string>(['shared_songs', 'original_songs', 'favorite_songs', 'songs']);

function GalleryCard({
  item,
  companionAvatarUrl,
  companionName,
  voiceSpeed,
  voicePitch,
  onOpen,
  onFavorite,
  onSetRef,
  onRegenerate,
  onDelete,
  onToast,
}: {
  item: CompanionGalleryItem;
  companionAvatarUrl: string;
  companionName: string;
  voiceSpeed?: number;
  voicePitch?: number;
  onOpen: (item: CompanionGalleryItem) => void;
  onFavorite: (item: CompanionGalleryItem) => void;
  onSetRef: (item: CompanionGalleryItem) => void;
  onRegenerate: (item: CompanionGalleryItem) => void;
  onDelete: (item: CompanionGalleryItem) => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const { blobUrl, blob } = usePrivateMediaUrl(item.mediaType === 'image' ? item.fileUrl : null);

  const handleSave = async (share: boolean) => {
    if (!blob) return;
    const ext = item.mimeType.includes('png') ? 'png' : item.mimeType.includes('webp') ? 'webp' : 'jpg';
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
      <div className="space-y-1.5">
        <CompanionSongCard
          song={{ ...item.songMeta, galleryItemId: item.id, isFavorite: item.isFavorite }}
          onToggleFavorite={() => onFavorite(item)}
          onToast={onToast}
        />
        <div className="flex items-center justify-between px-1 text-[10px] text-[#A1A1AA]">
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
      <div className="rounded-2xl border border-white/10 bg-[#29262F] p-3 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-white">{item.title}</p>
            <p className="truncate text-[10px] text-[#A1A1AA]">{item.caption}</p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onFavorite(item)}
              className={`rounded p-1 hover:bg-white/10 ${item.isFavorite ? 'text-[#F472B6]' : 'text-[#A1A1AA]'}`}
              title="Favorite"
            >
              <Heart className={`h-3.5 w-3.5 ${item.isFavorite ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => onDelete(item)}
              className="rounded p-1 text-[#A1A1AA] hover:text-red-400"
              title="Delete audio"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <CompanionAudioBubble
          item={item}
          companionAvatarUrl={companionAvatarUrl}
          companionName={companionName}
          defaultSpeed={voiceSpeed}
          defaultPitch={voicePitch}
          onToast={onToast}
        />
      </div>
    );
  }

  return (
    <div className="group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#29262F]">
      <button
        type="button"
        onClick={() => onOpen(item)}
        className="relative h-48 w-full overflow-hidden bg-[#1b1922]"
      >
        {blobUrl ? (
          <img
            src={blobUrl}
            alt={item.title}
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-[#A1A1AA]">Loading…</div>
        )}
        {item.isReference && (
          <span className="absolute left-2 top-2 rounded-full bg-[#DB2777]/90 px-2 py-0.5 text-[10px] font-medium text-white">
            Reference
          </span>
        )}
        <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white/90">
          {item.isFictional ? 'Fictional' : 'Real Photo'}
        </span>
      </button>

      <div className="flex flex-col gap-2 p-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-white">{item.title}</p>
          <p className="truncate text-[10px] text-[#A1A1AA]">
            {item.attribution || new Date(item.createdAt).toLocaleDateString()}
          </p>
        </div>
        <div className="flex items-center justify-between gap-1 text-[#A1A1AA]">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onFavorite(item)}
              className={`rounded-lg p-1.5 hover:bg-white/10 ${item.isFavorite ? 'text-[#F472B6]' : ''}`}
              title="Favorite"
            >
              <Heart className={`h-3.5 w-3.5 ${item.isFavorite ? 'fill-current' : ''}`} />
            </button>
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
            {item.prompt && (
              <button
                type="button"
                onClick={() => onRegenerate(item)}
                className="rounded-lg p-1.5 hover:bg-white/10 hover:text-[#F472B6]"
                title="Regenerate"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1">
            {(item.category === 'her_photos' || item.category === 'family_photos') && (
              <button
                type="button"
                onClick={() => onSetRef(item)}
                className="rounded-md bg-white/10 px-2 py-1 text-[10px] font-medium text-white hover:bg-[#DB2777]"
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
  imageProvider,
  musicProvider,
  voiceSpeed,
  voicePitch,
  onToast,
  onOpenSettings,
}: CompanionGalleryPanelProps) {
  const [category, setCategory] = useState<'all' | CompanionGalleryCategory>('all');
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [items, setItems] = useState<CompanionGalleryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [natureQuery, setNatureQuery] = useState('misty mountains sunset');
  const [searchingNature, setSearchingNature] = useState(false);
  const [songQuery, setSongQuery] = useState('');
  const [searchingSongs, setSearchingSongs] = useState(false);
  const [songResults, setSongResults] = useState<CompanionSongTrack[]>([]);
  const [genPrompt, setGenPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [previewItem, setPreviewItem] = useState<CompanionGalleryItem | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const loadGallery = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (category !== 'all') qs.set('category', category);
      if (search.trim()) qs.set('search', search.trim());
      if (dateFilter) qs.set('date', dateFilter);
      if (favoritesOnly) qs.set('favoritesOnly', 'true');
      const res = await authFetch(`/api/companion/gallery?${qs.toString()}`);
      const data = await res.json();
      if (res.ok) setItems(data.items || []);
    } catch {
      onToast('Could not load private gallery.', 'error');
    } finally {
      setLoading(false);
    }
  }, [category, search, dateFilter, favoritesOnly, onToast]);

  useEffect(() => {
    loadGallery();
  }, [loadGallery]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const targetCat =
        category === 'all'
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
      const res = await authFetch('/api/companion/gallery/upload', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      onToast('Saved to your private gallery.');
      loadGallery();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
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
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Nature search failed.');
      onToast(`Saved ${data.items.length} real nature photo(s) to Gallery!`);
      setCategory('nature');
      loadGallery();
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
      const data = await res.json();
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
        else loadGallery();
      }
    } catch {
      onToast('Could not save song.', 'error');
    }
  };

  const handleGenerate = async (promptOverride?: string, catOverride?: CompanionGalleryCategory) => {
    const prompt = (promptOverride ?? genPrompt).trim();
    if (!prompt) return;
    setGenerating(true);
    try {
      const targetCat =
        catOverride ||
        (category === 'all' ||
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
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Image provider unavailable.');
      setGenPrompt('');
      onToast('Generated fictional image and saved privately.');
      loadGallery();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Image generation unavailable.', 'error');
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
        const data = await res.json();
        setItems((cur) => cur.map((x) => (x.id === item.id ? data.item : x)));
        if (previewItem?.id === item.id) setPreviewItem(data.item);
      }
    } catch {
      onToast('Could not update favorite.', 'error');
    }
  };

  const handleSetRef = async (item: CompanionGalleryItem) => {
    try {
      const res = await authFetch(`/api/companion/gallery/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isReference: true, referenceRole: item.category === 'family_photos' ? 'family' : 'companion' }),
      });
      if (res.ok) {
        onToast('Set as character visual reference.');
        loadGallery();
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
      }
    } catch {
      onToast('Delete failed.', 'error');
    }
  };

  const matureLocked =
    category === 'mature_romantic' && (!profile.matureModeEnabled || !profile.ageVerified);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#141419] text-white">
      {/* Category Tabs */}
      <div className="shrink-0 overflow-x-auto border-b border-white/10 px-3 py-2.5 sm:px-4">
        <div className="flex items-center gap-1.5 min-w-max">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                category === c.id
                  ? 'bg-[#DB2777] text-white'
                  : 'bg-[#29262F] text-[#A1A1AA] hover:text-white'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {/* Filters & Upload Toolbar */}
      <div className="shrink-0 flex flex-wrap items-center gap-2 border-b border-white/10 bg-[#1a1821] px-3 py-2.5 sm:px-4">
        <div className="relative flex-1 min-w-[160px]">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#A1A1AA]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search private gallery…"
            className="w-full rounded-lg bg-[#29262F] py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-[#A1A1AA] focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
          />
        </div>
        <div className="relative">
          <Calendar className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#A1A1AA]" />
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="rounded-lg bg-[#29262F] py-1.5 pl-8 pr-2 text-xs text-white focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => setFavoritesOnly((v) => !v)}
          className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
            favoritesOnly ? 'bg-[#F472B6]/20 text-[#F472B6]' : 'bg-[#29262F] text-[#A1A1AA]'
          }`}
        >
          <Heart className={`h-3.5 w-3.5 ${favoritesOnly ? 'fill-current' : ''}`} />
          <span>Favorites</span>
        </button>

        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,audio/wav,audio/mpeg,audio/ogg,audio/webm"
          className="hidden"
          onChange={handleUpload}
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileRef.current?.click()}
          className="flex items-center gap-1.5 rounded-lg bg-[#DB2777] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
        >
          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
          <span>Upload</span>
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-4 space-y-4">
        {/* Contextual action strip */}
        {category === 'nature' && (
          <div className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-[#29262F] p-3 sm:flex-row sm:items-center">
            <input
              type="text"
              value={natureQuery}
              onChange={(e) => setNatureQuery(e.target.value)}
              placeholder="Search real nature photos (e.g., waterfalls, rain, full moon)…"
              className="flex-1 rounded-lg bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
            />
            <button
              type="button"
              disabled={searchingNature}
              onClick={handleNatureFetch}
              className="flex items-center justify-center gap-1.5 rounded-lg bg-[#DB2777] px-3.5 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              {searchingNature ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
              <span>Fetch Nature Photos</span>
            </button>
          </div>
        )}

        {(category === 'shared_songs' || category === 'songs') && (
          <div className="rounded-2xl border border-white/10 bg-[#29262F] p-3.5 space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                type="text"
                value={songQuery}
                onChange={(e) => setSongQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSongSearch();
                }}
                placeholder="Search Tamil or English songs to preview & save…"
                className="flex-1 rounded-lg bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
              />
              <button
                type="button"
                disabled={searchingSongs}
                onClick={handleSongSearch}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-[#DB2777] px-3.5 py-2 text-xs font-medium text-white disabled:opacity-50"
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
                      className="rounded-lg bg-[#141419] px-3 py-1 text-[11px] font-medium text-[#F472B6] hover:bg-[#DB2777] hover:text-white"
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
          <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-3.5 text-xs text-amber-100">
            <div className="flex items-center gap-1.5 font-semibold text-amber-300">
              <Music className="h-4 w-4" />
              <span>Original AI Singing Engine Not Connected</span>
            </div>
            <p className="mt-1 text-amber-100/80">{musicProvider.note}</p>
          </div>
        )}

        {(category === 'her_photos' || category === 'romantic' || category === 'glamour' || category === 'family_photos') && (
          <div className="rounded-2xl border border-white/10 bg-[#29262F] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5 font-medium text-white">
                <Sparkles className="h-3.5 w-3.5 text-[#F472B6]" />
                <span>Generate Fictional Photo ({profile.companionName})</span>
              </span>
              <span className={imageProvider.available ? 'text-emerald-400' : 'text-amber-300'}>
                {imageProvider.available ? 'Provider active' : 'Upload reference or connect provider'}
              </span>
            </div>
            {!imageProvider.available && (
              <p className="text-[11px] text-[#A1A1AA]">
                No raster image provider is active yet on this free-tier host. Upload a reference photo above to preserve {profile.companionName}&apos;s look, or connect <code className="text-white">IMAGE_PROVIDER_URL</code> / <code className="text-white">ENABLE_PAID_IMAGE_MODELS=true</code>.
              </p>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={genPrompt}
                onChange={(e) => setGenPrompt(e.target.value)}
                placeholder="e.g., smiling in a pink silk saree on a rainy evening balcony…"
                className="flex-1 rounded-lg bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
              />
              <button
                type="button"
                disabled={generating || !genPrompt.trim() || !imageProvider.available}
                onClick={() => handleGenerate()}
                className="rounded-lg bg-[#DB2777] px-3.5 py-2 text-xs font-medium text-white disabled:opacity-40"
              >
                {generating ? 'Generating…' : 'Generate'}
              </button>
            </div>
          </div>
        )}

        {matureLocked ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-[#F472B6]/20 bg-[#29262F] px-6 py-12 text-center">
            <Lock className="h-8 w-8 text-[#F472B6]" />
            <h3 className="mt-3 text-sm font-semibold text-white">Mature Romantic Mode (18+) Locked</h3>
            <p className="mt-1 max-w-md text-xs text-[#A1A1AA]">
              Mature Romantic Mode is disabled by default. Confirm you are 18+ and turn it on in Companion Settings to unlock tasteful adult romantic content.
            </p>
            <button
              type="button"
              onClick={onOpenSettings}
              className="mt-4 rounded-lg bg-[#DB2777] px-4 py-2 text-xs font-medium text-white"
            >
              Open Settings
            </button>
          </div>
        ) : loading ? (
          <div className="py-12 text-center text-xs text-[#A1A1AA]">Loading your private gallery…</div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 py-14 text-center">
            {category === 'voice_messages' ? (
              <Volume2 className="h-7 w-7 text-[#F472B6]/60" />
            ) : SONG_TAB_IDS.has(category) || category === 'recently_played' ? (
              <Music className="h-7 w-7 text-[#F472B6]/60" />
            ) : (
              <ImagePlus className="h-7 w-7 text-[#F472B6]/60" />
            )}
            <p className="mt-3 text-sm font-medium text-white">No items here yet</p>
            <p className="mt-1 max-w-sm text-xs text-[#A1A1AA]">
              {SONG_TAB_IDS.has(category)
                ? `Ask ${profile.companionName} for "love song anupu" or use Find Songs above to save authorized music previews.`
                : category === 'recently_played'
                  ? 'Voice messages and songs you play will appear here.'
                  : `Upload photos, ask ${profile.companionName} for "nature pics anupu" or "voice message anupu" in Chat, and everything saves privately to your account.`}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <GalleryCard
                key={item.id}
                item={item}
                companionAvatarUrl={profile.avatarUrl}
                companionName={profile.companionName}
                voiceSpeed={voiceSpeed}
                voicePitch={voicePitch}
                onOpen={setPreviewItem}
                onFavorite={handleFavorite}
                onSetRef={handleSetRef}
                onRegenerate={(it) => handleGenerate(it.prompt || it.title, it.category)}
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
          onToggleFavorite={handleFavorite}
          onToast={onToast}
        />
      )}
    </div>
  );
}
