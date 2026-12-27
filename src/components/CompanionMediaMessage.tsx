import { useEffect, useId, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Heart,
  Loader2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Share2,
  Volume2,
  VolumeX,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  applyVoiceTuning,
  claimAudioPlayback,
  releaseAudioPlayback,
  speakReadAloud,
} from '../lib/audio-manager.ts';
import { authFetch } from '../lib/firebase.ts';
import { saveAndShareBlob } from '../lib/native.ts';
import type { CompanionGalleryItem, CompanionSongTrack } from '../types.ts';
import { CompanionAvatar } from './CompanionAvatar.tsx';

/**
 * Fetches a private owner-only media item using Firebase Bearer auth and returns an object URL.
 * Ensures images, animated GIFs, videos, & audio work seamlessly on both Web and Capacitor Android.
 */
export function usePrivateMediaUrl(fileUrl: string | null | undefined) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [attemptKey, setAttemptKey] = useState(0);

  const retry = () => setAttemptKey((k) => k + 1);

  useEffect(() => {
    if (!fileUrl) {
      setBlobUrl(null);
      setBlob(null);
      setError(false);
      setLoading(false);
      return;
    }
    let active = true;
    let created: string | null = null;
    let timer: number | null = null;
    setError(false);
    setLoading(true);

    const load = async (attempt: number, forceRefresh: boolean) => {
      try {
        const res = await authFetch(
          fileUrl,
          { headers: { Accept: '*/*' } },
          { forceRefresh }
        );
        if (!res.ok) {
          const retryable =
            res.status === 401 ||
            res.status === 408 ||
            res.status === 429 ||
            res.status === 502 ||
            res.status === 503 ||
            res.status === 504;
          if (retryable && attempt < 2 && active) {
            const delayMs = attempt === 0 ? 400 : 1000;
            timer = window.setTimeout(() => {
              void load(attempt + 1, res.status === 401);
            }, delayMs);
            return;
          }
          throw new Error(`Media unavailable (${res.status})`);
        }
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html') || ct.includes('application/json')) {
          throw new Error('Unexpected non-media response');
        }
        const b = await res.blob();
        if (!b || b.size === 0) {
          throw new Error('Empty media response');
        }
        if (!active) return;
        if (created) URL.revokeObjectURL(created);
        created = URL.createObjectURL(b);
        setBlob(b);
        setBlobUrl(created);
        setError(false);
        setLoading(false);
      } catch {
        if (!active) return;
        if (attempt < 2) {
          const delayMs = attempt === 0 ? 450 : 1100;
          timer = window.setTimeout(() => {
            void load(attempt + 1, attempt === 1);
          }, delayMs);
          return;
        }
        setBlobUrl(null);
        setBlob(null);
        setError(true);
        setLoading(false);
      }
    };

    void load(0, false);

    return () => {
      active = false;
      if (timer !== null) window.clearTimeout(timer);
      if (created) URL.revokeObjectURL(created);
    };
  }, [fileUrl, attemptKey]);

  return { blobUrl, blob, error, loading, retry };
}

const WAVE_BARS = [26, 48, 72, 38, 86, 60, 32, 74, 92, 46, 68, 82, 36, 58, 88, 44, 70, 30, 62, 46, 78, 52, 38, 64];

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function getMediaFileExtension(mimeType: string, mediaType: CompanionGalleryItem['mediaType']): string {
  const m = (mimeType || '').toLowerCase();
  if (m.includes('gif')) return 'gif';
  if (m.includes('png')) return 'png';
  if (m.includes('webp')) return 'webp';
  if (m.includes('webm')) return 'webm';
  if (m.includes('quicktime') || m.includes('mov')) return 'mov';
  if (m.includes('mp4')) return 'mp4';
  if (mediaType === 'video') return 'mp4';
  return 'jpg';
}

export function ReadAloudButton({
  text,
  lang,
  speed = 1,
  pitch = 1.04,
  label = 'Read Aloud',
}: {
  text: string;
  lang?: string;
  speed?: number;
  pitch?: number;
  label?: string;
}) {
  const uid = useId();
  const [speaking, setSpeaking] = useState(false);

  const toggle = () => {
    if (speaking) {
      window.speechSynthesis?.cancel();
      releaseAudioPlayback(`read-aloud-${uid}`);
      setSpeaking(false);
      return;
    }
    speakReadAloud({
      id: `read-aloud-${uid}`,
      text,
      lang,
      speed,
      pitch,
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
      onError: () => setSpeaking(false),
    });
  };

  return (
    <button
      type="button"
      onClick={toggle}
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
        speaking
          ? 'bg-[#EC4899]/25 text-[#F9A8D4]'
          : 'bg-white/10 text-[#F1F5F9] hover:bg-white/15'
      }`}
    >
      {speaking ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
      <span>{speaking ? 'Stop' : label}</span>
    </button>
  );
}

/**
 * WhatsApp-style Voice Note bubble with compact waveform, duration, speed toggle, and real audio playback.
 */
export function CompanionAudioBubble({
  item,
  autoPlay = false,
  companionAvatarUrl,
  companionName,
  timestamp,
  defaultSpeed = 1,
  defaultPitch = 1,
  isUser = false,
  onPlayed,
  onToast,
}: {
  item: CompanionGalleryItem;
  autoPlay?: boolean;
  companionAvatarUrl?: string;
  companionName?: string;
  timestamp?: string;
  defaultSpeed?: number;
  defaultPitch?: number;
  isUser?: boolean;
  onPlayed?: (itemId: number) => void;
  onToast?: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const playerId = useId();
  const isPrivateFile = Boolean(item.fileUrl && item.fileUrl.startsWith('/api/'));
  const { blobUrl, error } = usePrivateMediaUrl(isPrivateFile ? item.fileUrl : null);
  const effectiveSrc = isPrivateFile ? blobUrl : item.externalUrl || null;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playedLoggedRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(item.durationSec || 0);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState(defaultSpeed || 1);
  const [mediaError, setMediaError] = useState(false);

  useEffect(() => {
    if (audioRef.current) {
      applyVoiceTuning(audioRef.current, speed, defaultPitch);
    }
  }, [speed, defaultPitch, effectiveSrc]);

  useEffect(() => {
    return () => {
      releaseAudioPlayback(`audio-${playerId}`);
    };
  }, [playerId]);

  const startPlayback = (el: HTMLAudioElement) => {
    claimAudioPlayback(`audio-${playerId}`, () => {
      el.pause();
      setPlaying(false);
    });
    applyVoiceTuning(el, speed, defaultPitch);
    el.play()
      .then(() => {
        setPlaying(true);
        if (!playedLoggedRef.current) {
          playedLoggedRef.current = true;
          onPlayed?.(item.id);
          void authFetch(`/api/companion/gallery/${item.id}/played`, { method: 'POST' }).catch(() => {});
        }
      })
      .catch(() => {
        releaseAudioPlayback(`audio-${playerId}`);
        onToast?.('Audio playback blocked — tap play again.', 'error');
      });
  };

  useEffect(() => {
    if (autoPlay && effectiveSrc && audioRef.current) {
      startPlayback(audioRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPlay, effectiveSrc]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !effectiveSrc) return;
    if (playing) {
      el.pause();
      setPlaying(false);
      releaseAudioPlayback(`audio-${playerId}`);
    } else {
      startPlayback(el);
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = audioRef.current;
    if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * el.duration;
    setCurrentTime(el.currentTime);
    setProgress(ratio * 100);
  };

  const cycleSpeed = () => {
    const steps = [1, 1.25, 1.5, 2];
    const idx = steps.findIndex((s) => Math.abs(s - speed) < 0.05);
    setSpeed(steps[(idx + 1) % steps.length]);
  };

  if (error || mediaError || !effectiveSrc) {
    if (isPrivateFile && !error && !mediaError) {
      return (
        <div className="flex w-[220px] items-center gap-2 py-1 text-[11px] text-[#CBD5E1]">
          <Loader2 className="h-4 w-4 animate-spin text-[#EC4899]" />
          <span>Loading voice note…</span>
        </div>
      );
    }
    return (
      <div className="w-[220px] space-y-1.5 py-1 text-[11px] text-[#CBD5E1]">
        <p>Voice note unavailable.</p>
        {item.caption && (
          <ReadAloudButton
            text={item.caption}
            lang={/[\u0B80-\u0BFF]/.test(item.caption) ? 'ta' : 'en'}
            speed={defaultSpeed}
            pitch={defaultPitch}
            label="Play"
          />
        )}
      </div>
    );
  }

  const displayTime = timestamp || item.createdAt;
  const formattedTime = displayTime
    ? new Date(displayTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '';

  return (
    <div className="w-[220px] sm:w-[250px] py-0.5">
      <audio
        ref={audioRef}
        src={effectiveSrc}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
          applyVoiceTuning(e.currentTarget, speed, defaultPitch);
        }}
        onTimeUpdate={(e) => {
          const ct = e.currentTarget.currentTime;
          const d = e.currentTarget.duration || duration || 1;
          setCurrentTime(ct);
          setProgress(Math.min(100, (ct / d) * 100));
        }}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
          setCurrentTime(0);
          releaseAudioPlayback(`audio-${playerId}`);
        }}
        onError={() => {
          setPlaying(false);
          setMediaError(true);
          releaseAudioPlayback(`audio-${playerId}`);
        }}
      />

      <div className="flex items-center gap-2">
        {!isUser && companionAvatarUrl && (
          <div className="shrink-0">
            <CompanionAvatar
              avatarUrl={companionAvatarUrl}
              name={companionName || 'Companion'}
              size="xs"
            />
          </div>
        )}

        <button
          type="button"
          onClick={togglePlay}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white transition-transform active:scale-95 ${
            isUser ? 'bg-[#00D9FF]/85 text-[#071018]' : 'bg-[#EC4899]'
          }`}
          aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
        </button>

        <div className="min-w-0 flex-1 space-y-1">
          <div
            role="slider"
            aria-label="Audio progress"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            onClick={handleSeek}
            className="flex h-6 cursor-pointer items-center gap-[2px]"
          >
            {WAVE_BARS.map((h, i) => {
              const filled = (i / WAVE_BARS.length) * 100 <= progress;
              return (
                <div
                  key={i}
                  style={{ height: `${Math.max(20, h)}%` }}
                  className={`flex-1 rounded-full transition-colors ${
                    filled
                      ? isUser
                        ? 'bg-[#00D9FF]'
                        : 'bg-[#EC4899]'
                      : 'bg-white/25'
                  }`}
                />
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 text-[10px] text-[#CBD5E1]/80 tabular-nums">
            <div className="flex items-center gap-1.5">
              <span>{playing || currentTime > 0 ? fmtTime(currentTime) : fmtTime(duration)}</span>
              <button
                type="button"
                onClick={cycleSpeed}
                className="rounded bg-white/10 px-1 py-px text-[9px] font-semibold text-white hover:bg-white/20"
              >
                {speed}x
              </button>
            </div>
            {formattedTime && <span>{formattedTime}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Authorized Song Card & Inline Preview Player (30s official preview).
 */
export function CompanionSongCard({
  song,
  onToggleFavorite,
  onPlayed,
  onToast,
}: {
  song: CompanionSongTrack;
  onToggleFavorite?: (song: CompanionSongTrack) => void;
  onPlayed?: (song: CompanionSongTrack) => void;
  onToast?: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const playerId = useId();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playedLoggedRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(song.previewUrl ? 30 : song.durationSec || 0);
  const [currentTime, setCurrentTime] = useState(0);
  const [localFav, setLocalFav] = useState(Boolean(song.isFavorite));

  useEffect(() => {
    setLocalFav(Boolean(song.isFavorite));
  }, [song.isFavorite]);

  useEffect(() => {
    return () => {
      releaseAudioPlayback(`song-${playerId}`);
    };
  }, [playerId]);

  const startPlayback = () => {
    const el = audioRef.current;
    if (!el || !song.previewUrl) return;
    claimAudioPlayback(`song-${playerId}`, () => {
      el.pause();
      setPlaying(false);
    });
    el.play()
      .then(() => {
        setPlaying(true);
        if (!playedLoggedRef.current) {
          playedLoggedRef.current = true;
          onPlayed?.(song);
          if (song.galleryItemId) {
            void authFetch(`/api/companion/gallery/${song.galleryItemId}/played`, { method: 'POST' }).catch(() => {});
          }
        }
      })
      .catch(() => {
        releaseAudioPlayback(`song-${playerId}`);
        onToast?.('Preview playback was blocked — tap Play again.', 'error');
      });
  };

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !song.previewUrl) return;
    if (playing) {
      el.pause();
      setPlaying(false);
      releaseAudioPlayback(`song-${playerId}`);
    } else {
      startPlayback();
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = audioRef.current;
    if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * el.duration;
    setCurrentTime(el.currentTime);
    setProgress(ratio * 100);
  };

  const handleFavoriteClick = async () => {
    if (onToggleFavorite) {
      onToggleFavorite(song);
      setLocalFav((f) => !f);
      return;
    }
    try {
      if (song.galleryItemId) {
        const next = !localFav;
        const res = await authFetch(`/api/companion/gallery/${song.galleryItemId}`, {
          method: 'PUT',
          body: JSON.stringify({ isFavorite: next }),
        });
        if (res.ok) {
          setLocalFav(next);
          onToast?.(next ? 'Added to Favorite Songs.' : 'Removed from favorites.');
        }
      } else {
        const res = await authFetch('/api/companion/music/share', {
          method: 'POST',
          body: JSON.stringify({ song: { ...song, isFavorite: true } }),
        });
        if (res.ok) {
          setLocalFav(true);
          onToast?.('Saved to Favorite Songs.');
        }
      }
    } catch {
      onToast?.('Could not update favorite.', 'error');
    }
  };

  return (
    <div className="w-[235px] sm:w-[290px] overflow-hidden rounded-xl bg-black/25">
      {song.previewUrl && (
        <audio
          ref={audioRef}
          src={song.previewUrl}
          preload="none"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onTimeUpdate={(e) => {
            const ct = e.currentTarget.currentTime;
            const d = e.currentTarget.duration || duration || 30;
            setCurrentTime(ct);
            setProgress(Math.min(100, (ct / d) * 100));
          }}
          onEnded={() => {
            setPlaying(false);
            setProgress(100);
            releaseAudioPlayback(`song-${playerId}`);
          }}
        />
      )}

      <div className="flex items-center gap-2.5 p-2">
        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#0B192B]">
          {song.artworkUrl ? (
            <img src={song.artworkUrl} alt={song.title} loading="lazy" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[#EC4899]">
              <Music2 className="h-5 w-5" />
            </div>
          )}
          {song.previewUrl && (
            <button
              type="button"
              onClick={togglePlay}
              className="absolute inset-0 flex items-center justify-center bg-black/45 text-white"
              aria-label={playing ? 'Pause preview' : 'Play preview'}
            >
              {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
            </button>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-1">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[#F1F5F9]">{song.title}</p>
              <p className="truncate text-[10px] text-[#F9A8D4]">{song.artist}</p>
            </div>
            <button
              type="button"
              onClick={handleFavoriteClick}
              className={`shrink-0 rounded p-1 ${localFav ? 'text-[#EC4899]' : 'text-[#94A3B8] hover:text-white'}`}
              aria-label="Favorite song"
            >
              <Heart className={`h-3.5 w-3.5 ${localFav ? 'fill-current' : ''}`} />
            </button>
          </div>
          {song.previewUrl && (
            <div className="mt-1.5 flex items-center gap-2">
              <div
                role="slider"
                aria-label="Song progress"
                onClick={handleSeek}
                className="h-1 flex-1 cursor-pointer overflow-hidden rounded-full bg-white/15"
              >
                <div style={{ width: `${progress}%` }} className="h-full rounded-full bg-[#EC4899]" />
              </div>
              <span className="text-[9px] text-[#CBD5E1]/80 tabular-nums">{fmtTime(currentTime)}</span>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-end gap-3 border-t border-white/10 px-2.5 py-1.5 text-[10px]">
        <a href={song.youtubeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[#CBD5E1] hover:text-[#EC4899]">
          <span>YouTube</span><ExternalLink className="h-2.5 w-2.5" />
        </a>
        <a href={song.spotifyUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[#CBD5E1] hover:text-[#EC4899]">
          <span>Spotify</span><ExternalLink className="h-2.5 w-2.5" />
        </a>
      </div>
    </div>
  );
}

/**
 * Fullscreen WhatsApp-style Media Lightbox supporting:
 * - Native video controls inside the player only
 * - Pinch-to-zoom & double-tap zoom for photos/GIFs
 * - Swipe left/right between album photos
 * - Save, Share, Favorite, and Edit
 */
export function CompanionImageLightbox({
  item,
  albumItems,
  onClose,
  onToggleFavorite,
  onItemCreated,
  onToast,
}: {
  item: CompanionGalleryItem;
  albumItems?: CompanionGalleryItem[];
  onClose: () => void;
  onToggleFavorite?: (item: CompanionGalleryItem) => void;
  onItemCreated?: (item: CompanionGalleryItem) => void;
  onToast?: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const list = albumItems && albumItems.length > 0 ? albumItems : [item];
  const initialIndex = Math.max(0, list.findIndex((x) => x.id === item.id));
  const [index, setIndex] = useState(initialIndex);
  const current = list[index] || item;

  const { blobUrl, blob, error, retry } = usePrivateMediaUrl(current.fileUrl);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [localFav, setLocalFav] = useState(Boolean(current.isFavorite));
  const [editOpen, setEditOpen] = useState(false);
  const [editPrompt, setEditPrompt] = useState('');
  const [regenBusy, setRegenBusy] = useState(false);
  const [editBusy, setEditBusy] = useState(false);

  const pinchRef = useRef<{ dist: number; scale: number } | null>(null);
  const swipeRef = useRef<{ x: number; y: number } | null>(null);
  const lastTapRef = useRef<number>(0);

  useEffect(() => {
    setIndex(Math.max(0, list.findIndex((x) => x.id === item.id)));
  }, [item.id, list.length]);

  useEffect(() => {
    setLocalFav(Boolean(current.isFavorite));
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, [current.id, current.isFavorite]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && index < list.length - 1) setIndex((i) => i + 1);
      if (e.key === 'ArrowLeft' && index > 0) setIndex((i) => i - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, list.length, onClose]);

  const isVideo = current.mediaType === 'video' || (current.mimeType || '').startsWith('video/');
  const isGif = (current.mimeType || '').toLowerCase() === 'image/gif';

  const handleToggleFav = async () => {
    if (onToggleFavorite) {
      onToggleFavorite(current);
      setLocalFav((v) => !v);
      return;
    }
    const next = !localFav;
    try {
      const res = await authFetch(`/api/companion/gallery/${current.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isFavorite: next }),
      });
      if (!res.ok) throw new Error('Update failed');
      setLocalFav(next);
      onToast?.(next ? 'Saved to favorites.' : 'Removed from favorites.');
    } catch {
      onToast?.('Could not update favorite.', 'error');
    }
  };

  const handleSave = async (share: boolean) => {
    if (!blob) return;
    const ext = getMediaFileExtension(current.mimeType, current.mediaType);
    try {
      await saveAndShareBlob({
        blob,
        filename: `companion_media_${current.id}.${ext}`,
        title: current.caption || 'Shared media',
        share,
      });
      onToast?.(share ? 'Opened share sheet.' : isVideo ? 'Video saved.' : 'Photo saved.');
    } catch {
      onToast?.('Could not save file.', 'error');
    }
  };

  const handleRegenerate = async () => {
    if (regenBusy || editBusy) return;
    setRegenBusy(true);
    try {
      const res = await authFetch('/api/companion/gallery/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: current.prompt || current.caption || current.title,
          title: `${current.title.replace(/\s+\(v\d+\)$/, '')} (Regenerated)`,
          category: current.category || 'portraits',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.item) throw new Error('Unavailable');
      onToast?.('New photo saved to Gallery.');
      onItemCreated?.(data.item);
    } catch {
      onToast?.('Image generation is currently unavailable.', 'error');
    } finally {
      setRegenBusy(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPrompt.trim() || editBusy || regenBusy) return;
    setEditBusy(true);
    try {
      const res = await authFetch(`/api/companion/gallery/${current.id}/edit`, {
        method: 'POST',
        body: JSON.stringify({ instruction: editPrompt.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.item) throw new Error('Unavailable');
      setEditPrompt('');
      setEditOpen(false);
      onToast?.('Edited photo saved to Gallery.');
      onItemCreated?.(data.item);
    } catch {
      onToast?.('Image generation is currently unavailable.', 'error');
    } finally {
      setEditBusy(false);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isVideo) return;
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = { dist: Math.hypot(dx, dy), scale };
      swipeRef.current = null;
    } else if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 260) {
        setScale((s) => (s > 1 ? 1 : 2.2));
        setOffset({ x: 0, y: 0 });
      }
      lastTapRef.current = now;
      swipeRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isVideo) return;
    if (e.touches.length === 2 && pinchRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const ratio = Math.hypot(dx, dy) / Math.max(1, pinchRef.current.dist);
      setScale(Math.min(4, Math.max(1, Number((pinchRef.current.scale * ratio).toFixed(2)))));
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    pinchRef.current = null;
    if (swipeRef.current && scale <= 1.05 && list.length > 1 && e.changedTouches.length === 1) {
      const dx = e.changedTouches[0].clientX - swipeRef.current.x;
      const dy = e.changedTouches[0].clientY - swipeRef.current.y;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0 && index < list.length - 1) setIndex((i) => i + 1);
        else if (dx > 0 && index > 0) setIndex((i) => i - 1);
      }
    }
    swipeRef.current = null;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black pt-safe pb-safe"
      onClick={onClose}
    >
      <div
        className="flex shrink-0 items-center justify-between gap-2 bg-gradient-to-b from-black/85 to-transparent px-3 py-3 text-white sm:px-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-white/10"
            aria-label="Close viewer"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">
              {list.length > 1 ? `${index + 1} of ${list.length}` : isVideo ? 'Video' : 'Photo'}
            </p>
            <p className="truncate text-[11px] text-white/65 tabular-nums">
              {current.createdAt
                ? new Date(current.createdAt).toLocaleString([], {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : ''}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!isVideo && (
            <>
              <button
                type="button"
                onClick={() => {
                  setScale((s) => Math.max(1, Number((s - 0.5).toFixed(1))));
                  if (scale <= 1.5) setOffset({ x: 0, y: 0 });
                }}
                className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"
                aria-label="Zoom out"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setScale((s) => Math.min(4, Number((s + 0.5).toFixed(1))))}
                className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"
                aria-label="Zoom in"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleToggleFav}
            className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"
            aria-label={localFav ? 'Remove favorite' : 'Favorite'}
          >
            <Heart className={`h-4 w-4 ${localFav ? 'fill-[#EC4899] text-[#EC4899]' : ''}`} />
          </button>
          {current.isFictional && !isVideo && !isGif && (
            <>
              <button
                type="button"
                onClick={handleRegenerate}
                disabled={regenBusy || editBusy}
                className="hidden sm:flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-40"
                aria-label="Regenerate photo"
              >
                {regenBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setEditOpen((v) => !v)}
                className={`hidden sm:flex h-9 w-9 items-center justify-center rounded-full ${
                  editOpen ? 'bg-[#EC4899] text-white' : 'hover:bg-white/10'
                }`}
                aria-label="Edit photo"
              >
                <Wand2 className="h-4 w-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => handleSave(false)}
            className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"
            aria-label="Save"
          >
            <Download className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => handleSave(true)}
            className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"
            aria-label="Share"
          >
            <Share2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        className="relative flex flex-1 items-center justify-center overflow-hidden p-2 sm:p-4"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {list.length > 1 && index > 0 && (
          <button
            type="button"
            onClick={() => setIndex((i) => i - 1)}
            className="absolute left-3 z-10 hidden sm:flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/80"
            aria-label="Previous photo"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        {blobUrl ? (
          isVideo ? (
            <video
              src={blobUrl}
              controls
              playsInline
              autoPlay
              loop
              className="max-h-full max-w-full rounded-lg bg-black object-contain"
            />
          ) : (
            <img
              src={blobUrl}
              alt={current.caption || 'Shared photo'}
              draggable={false}
              style={{
                transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
                transformOrigin: 'center center',
              }}
              className="max-h-full max-w-full select-none object-contain transition-transform duration-150"
            />
          )
        ) : error ? (
          <div className="flex flex-col items-center gap-2 text-xs text-white/75">
            <p>Media could not be loaded.</p>
            <button
              type="button"
              onClick={retry}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/25"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : (
          <Loader2 className="h-6 w-6 animate-spin text-white/70" />
        )}

        {list.length > 1 && index < list.length - 1 && (
          <button
            type="button"
            onClick={() => setIndex((i) => i + 1)}
            className="absolute right-3 z-10 hidden sm:flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/80"
            aria-label="Next photo"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>

      {list.length > 1 && (
        <div className="flex shrink-0 items-center justify-center gap-1.5 py-2" onClick={(e) => e.stopPropagation()}>
          {list.map((it, idx) => (
            <button
              key={it.id}
              type="button"
              onClick={() => setIndex(idx)}
              className={`h-1.5 rounded-full transition-all ${idx === index ? 'w-5 bg-[#EC4899]' : 'w-1.5 bg-white/35'}`}
              aria-label={`View item ${idx + 1}`}
            />
          ))}
        </div>
      )}

      {editOpen && (
        <form
          onSubmit={handleEditSubmit}
          onClick={(e) => e.stopPropagation()}
          className="shrink-0 border-t border-white/10 bg-[#0B192B] px-4 py-3"
        >
          <div className="mx-auto flex max-w-2xl flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={editPrompt}
              onChange={(e) => setEditPrompt(e.target.value)}
              placeholder="Describe the edit…"
              className="flex-1 rounded-full bg-[#142C45] px-4 py-2 text-xs text-white placeholder:text-[#94A3B8] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!editPrompt.trim() || editBusy}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#EC4899] px-4 py-2 text-xs font-medium text-white disabled:opacity-40 whitespace-nowrap"
            >
              {editBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
              <span>Apply Edit</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/**
 * Clean WhatsApp-style image/GIF thumbnail:
 * - Zero filenames, zero source tags, zero overlay buttons
 * - Preserves original aspect ratio without cropping
 * - Animated GIFs play directly inline
 */
function ImageTile({
  item,
  compactGrid,
  timestampLabel,
  showOverlayTime,
  extraCount,
  onOpen,
}: {
  item: CompanionGalleryItem;
  compactGrid?: boolean;
  timestampLabel?: string;
  showOverlayTime?: boolean;
  extraCount?: number;
  onOpen: (item: CompanionGalleryItem) => void;
}) {
  const { blobUrl, error, loading, retry } = usePrivateMediaUrl(item.fileUrl);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onOpen(item);
      }}
      className="relative cursor-pointer overflow-hidden rounded-xl bg-black/35"
    >
      {blobUrl ? (
        <img
          src={blobUrl}
          alt="Shared photo"
          loading="lazy"
          className={
            compactGrid
              ? 'block h-32 w-full bg-black/35 object-contain'
              : 'block h-auto max-h-[290px] w-full max-w-[220px] sm:max-w-[260px] object-contain'
          }
        />
      ) : error ? (
        <div className="flex h-36 w-[200px] max-w-full flex-col items-center justify-center gap-1.5 px-3 text-center text-[11px] text-[#94A3B8]">
          <span>Tap to retry</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              retry();
            }}
            className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[10px] text-white"
          >
            <RefreshCw className="h-2.5 w-2.5" />
            <span>Retry</span>
          </button>
        </div>
      ) : (
        <div className="flex h-36 w-[200px] max-w-full items-center justify-center bg-white/5">
          {loading && <Loader2 className="h-4 w-4 animate-spin text-[#CBD5E1]/60" />}
        </div>
      )}

      {extraCount && extraCount > 0 ? (
        <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-lg font-semibold text-white">
          +{extraCount}
        </div>
      ) : null}

      {showOverlayTime && timestampLabel && blobUrl && !extraCount && (
        <span className="pointer-events-none absolute right-2 bottom-1.5 rounded-full bg-black/55 px-1.5 py-px text-[10px] text-white/95 tabular-nums backdrop-blur-[2px]">
          {timestampLabel}
        </span>
      )}
    </div>
  );
}

/**
 * Clean WhatsApp-style video thumbnail:
 * - Centered play button, duration at bottom-left, timestamp at bottom-right
 * - Zero filenames, zero VIDEO badge, no inline controls (controls open inside fullscreen player!)
 */
function VideoTile({
  item,
  timestampLabel,
  showOverlayTime,
  onOpen,
}: {
  item: CompanionGalleryItem;
  timestampLabel?: string;
  showOverlayTime?: boolean;
  onOpen: (item: CompanionGalleryItem) => void;
}) {
  const { blobUrl, error, loading, retry } = usePrivateMediaUrl(item.fileUrl);
  const [detectedDuration, setDetectedDuration] = useState<number>(item.durationSec || 0);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onOpen(item);
      }}
      className="relative cursor-pointer overflow-hidden rounded-xl bg-black"
    >
      {blobUrl ? (
        <>
          <video
            src={blobUrl}
            muted
            playsInline
            preload="metadata"
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setDetectedDuration(d);
            }}
            className="block h-auto max-h-[290px] w-full max-w-[220px] sm:max-w-[260px] bg-black object-contain"
          />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm">
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            </div>
          </div>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/75 via-black/30 to-transparent px-2.5 pb-1.5 pt-5 text-[10px] text-white/95 tabular-nums">
            <span>{detectedDuration > 0 ? fmtTime(detectedDuration) : ''}</span>
            {showOverlayTime && timestampLabel ? <span>{timestampLabel}</span> : <span />}
          </div>
        </>
      ) : error ? (
        <div className="flex h-36 w-[200px] max-w-full flex-col items-center justify-center gap-1.5 px-3 text-center text-[11px] text-[#94A3B8]">
          <span>Video unavailable</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              retry();
            }}
            className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[10px] text-white"
          >
            <RefreshCw className="h-2.5 w-2.5" />
            <span>Retry</span>
          </button>
        </div>
      ) : (
        <div className="flex h-36 w-[200px] max-w-full items-center justify-center bg-black/70">
          {loading && <Loader2 className="h-4 w-4 animate-spin text-white/60" />}
        </div>
      )}
    </div>
  );
}

export function CompanionMediaMessage({
  items,
  songs,
  fallbackReadAloudText,
  autoPlayVoice,
  companionAvatarUrl,
  companionName,
  timestamp,
  hasCaption = false,
  isUser = false,
  voiceSpeed = 1,
  voicePitch = 1,
  voiceLanguage = 'en',
  onToast,
}: {
  items: CompanionGalleryItem[];
  songs?: CompanionSongTrack[];
  note?: string;
  fallbackReadAloudText?: string;
  autoPlayVoice?: boolean;
  companionAvatarUrl?: string;
  companionName?: string;
  timestamp?: string;
  hasCaption?: boolean;
  isUser?: boolean;
  voiceSpeed?: number;
  voicePitch?: number;
  voiceLanguage?: string;
  onToast?: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const [localItems, setLocalItems] = useState<CompanionGalleryItem[]>(items);
  const [previewItem, setPreviewItem] = useState<CompanionGalleryItem | null>(null);

  useEffect(() => {
    setLocalItems(items);
  }, [items]);

  const handleToggleFavorite = async (target: CompanionGalleryItem) => {
    const next = !target.isFavorite;
    try {
      const res = await authFetch(`/api/companion/gallery/${target.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isFavorite: next }),
      });
      if (!res.ok) throw new Error('Update failed');
      setLocalItems((prev) => prev.map((it) => (it.id === target.id ? { ...it, isFavorite: next } : it)));
      setPreviewItem((cur) => (cur && cur.id === target.id ? { ...cur, isFavorite: next } : cur));
      onToast?.(next ? 'Saved to favorites.' : 'Removed from favorites.');
    } catch {
      onToast?.('Could not update favorite.', 'error');
    }
  };

  const handleItemCreated = (created: CompanionGalleryItem) => {
    setLocalItems((prev) => [...prev, created]);
    setPreviewItem(created);
  };

  const images = localItems.filter((i) => i.mediaType === 'image');
  const videos = localItems.filter((i) => i.mediaType === 'video');
  const audios = localItems.filter((i) => i.mediaType === 'audio' && i.source !== 'shared_song');
  const sharedSongs: CompanionSongTrack[] =
    songs && songs.length > 0
      ? songs
      : localItems
          .filter((i) => i.source === 'shared_song' && i.songMeta)
          .map((i) => i.songMeta!);

  const visualAlbum = [...images, ...videos];
  const visibleImages = images.slice(0, 4);
  const overflowCount = Math.max(0, images.length - 4);
  const timeLabel = timestamp
    ? new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : '';
  const showOverlayTimeOnMedia = !hasCaption && audios.length === 0 && sharedSongs.length === 0;

  return (
    <div className="space-y-1.5">
      {images.length === 1 && (
        <ImageTile
          item={images[0]}
          timestampLabel={timeLabel}
          showOverlayTime={showOverlayTimeOnMedia && videos.length === 0}
          onOpen={setPreviewItem}
        />
      )}

      {images.length > 1 && (
        <div className="grid w-[220px] sm:w-[260px] grid-cols-2 gap-1 overflow-hidden rounded-xl">
          {visibleImages.map((item, idx) => (
            <ImageTile
              key={item.id}
              item={item}
              compactGrid
              extraCount={idx === 3 && overflowCount > 0 ? overflowCount : undefined}
              timestampLabel={timeLabel}
              showOverlayTime={showOverlayTimeOnMedia && videos.length === 0 && idx === visibleImages.length - 1}
              onOpen={setPreviewItem}
            />
          ))}
        </div>
      )}

      {videos.map((item, idx) => (
        <VideoTile
          key={item.id}
          item={item}
          timestampLabel={timeLabel}
          showOverlayTime={showOverlayTimeOnMedia && idx === videos.length - 1}
          onOpen={setPreviewItem}
        />
      ))}

      {audios.map((item) => (
        <CompanionAudioBubble
          key={item.id}
          item={item}
          autoPlay={autoPlayVoice}
          companionAvatarUrl={companionAvatarUrl}
          companionName={companionName}
          timestamp={timestamp}
          isUser={isUser}
          defaultSpeed={voiceSpeed}
          defaultPitch={voicePitch}
          onToast={onToast}
        />
      ))}

      {sharedSongs.length > 0 && (
        <div className="space-y-1.5">
          {sharedSongs.map((s) => (
            <CompanionSongCard key={s.id} song={s} onToast={onToast} />
          ))}
        </div>
      )}

      {fallbackReadAloudText && audios.length === 0 && (
        <div className="pt-0.5">
          <ReadAloudButton
            text={fallbackReadAloudText}
            lang={voiceLanguage === 'ta-IN' || voiceLanguage === 'ta' ? 'ta' : 'en'}
            speed={voiceSpeed}
            pitch={voicePitch}
            label="Play"
          />
        </div>
      )}

      {previewItem && (
        <CompanionImageLightbox
          item={previewItem}
          albumItems={visualAlbum.length > 1 ? visualAlbum : undefined}
          onClose={() => setPreviewItem(null)}
          onToggleFavorite={handleToggleFavorite}
          onItemCreated={handleItemCreated}
          onToast={onToast}
        />
      )}
    </div>
  );
}
