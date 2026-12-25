import { useEffect, useId, useRef, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  FileText,
  Heart,
  Loader2,
  Maximize2,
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
 * Ensures images & audio work seamlessly on both Web and Capacitor Android.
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

const WAVE_BARS = [28, 52, 76, 40, 88, 62, 34, 70, 94, 48, 66, 82, 36, 58, 90, 44, 72, 32, 60, 46, 80, 54, 38, 64];

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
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
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
        speaking
          ? 'border-[#F472B6] bg-[#F472B6]/20 text-[#F472B6]'
          : 'border-white/10 bg-[#1e1b24] text-white/90 hover:border-[#F472B6]/50 hover:text-[#F472B6]'
      }`}
      title="Browser Read Aloud (fallback when downloadable audio is unavailable)"
    >
      {speaking ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
      <span>{speaking ? 'Stop Reading' : label}</span>
    </button>
  );
}

export function CompanionAudioBubble({
  item,
  autoPlay = false,
  companionAvatarUrl,
  companionName,
  timestamp,
  defaultSpeed = 1,
  defaultPitch = 1,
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
  onPlayed?: (itemId: number) => void;
  onToast?: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const playerId = useId();
  const isPrivateFile = Boolean(item.fileUrl && item.fileUrl.startsWith('/api/'));
  const { blobUrl, blob, error } = usePrivateMediaUrl(isPrivateFile ? item.fileUrl : null);
  const effectiveSrc = isPrivateFile ? blobUrl : item.externalUrl || null;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playedLoggedRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(item.durationSec || 0);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState(defaultSpeed || 1);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);

  useEffect(() => {
    if (audioRef.current) {
      applyVoiceTuning(audioRef.current, speed, defaultPitch);
    }
  }, [speed, defaultPitch, effectiveSrc]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted, effectiveSrc]);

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
    el.volume = muted ? 0 : volume;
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

  const replay = () => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = 0;
    setCurrentTime(0);
    setProgress(0);
    startPlayback(el);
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
    const steps = [0.75, 1, 1.25, 1.5, 2];
    const idx = steps.findIndex((s) => Math.abs(s - speed) < 0.05);
    const next = steps[(idx + 1) % steps.length];
    setSpeed(next);
  };

  const handleSave = async (share: boolean) => {
    if (!blob) return;
    const m = item.mimeType.toLowerCase();
    const ext =
      m.includes('mp3') || m.includes('mpeg')
        ? 'mp3'
        : m.includes('ogg')
          ? 'ogg'
          : m.includes('webm')
            ? 'webm'
            : m.includes('aac')
              ? 'aac'
              : m.includes('mp4') || m.includes('m4a')
                ? 'm4a'
                : m.includes('flac')
                  ? 'flac'
                  : 'wav';
    try {
      await saveAndShareBlob({
        blob,
        filename: `${item.title.replace(/\s+/g, '_')}.${ext}`,
        title: item.title,
        share,
      });
      onToast?.(share ? 'Opened share sheet.' : 'Saved audio file.');
    } catch {
      onToast?.('Could not save audio file.', 'error');
    }
  };

  if (error || mediaError || !effectiveSrc) {
    if (isPrivateFile && !error && !mediaError) {
      return (
        <div className="w-full max-w-sm rounded-2xl border border-[#F472B6]/15 bg-[#1e1b24] px-3.5 py-2.5 text-xs text-[#A1A1AA]">
          Loading audio note…
        </div>
      );
    }
    return (
      <div className="w-full max-w-sm space-y-2 rounded-xl border border-pink-500/20 bg-[#1e1b24] px-3 py-2.5 text-xs text-[#A1A1AA]">
        <p>Audio message could not be played on this device.</p>
        {item.caption && (
          <ReadAloudButton
            text={item.caption}
            lang={/[\u0B80-\u0BFF]/.test(item.caption) ? 'ta' : 'en'}
            speed={defaultSpeed}
            pitch={defaultPitch}
            label="Read Aloud (Fallback)"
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
    <div className="w-full max-w-sm rounded-2xl border border-[#F472B6]/25 bg-[#1e1b24] p-3">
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
          setProgress(100);
          releaseAudioPlayback(`audio-${playerId}`);
        }}
        onError={() => {
          setPlaying(false);
          setMediaError(true);
          releaseAudioPlayback(`audio-${playerId}`);
        }}
      />

      <div className="flex items-center gap-2.5">
        {companionAvatarUrl && (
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
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#DB2777] text-white hover:opacity-90"
          title={playing ? 'Pause' : 'Play voice message'}
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
        </button>

        <div className="flex flex-1 flex-col gap-1 min-w-0">
          <div
            role="slider"
            aria-label="Audio progress"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            onClick={handleSeek}
            className="flex h-7 cursor-pointer items-center gap-[2px]"
          >
            {WAVE_BARS.map((h, i) => {
              const filled = (i / WAVE_BARS.length) * 100 <= progress;
              return (
                <div
                  key={i}
                  style={{ height: `${Math.max(18, h)}%` }}
                  className={`flex-1 rounded-full transition-colors ${
                    filled ? 'bg-[#F472B6]' : 'bg-white/20'
                  }`}
                />
              );
            })}
          </div>
          <div className="flex items-center justify-between text-[10px] text-[#A1A1AA] tabular-nums">
            <span>{fmtTime(currentTime)} / {fmtTime(duration)}</span>
            <span className="truncate pl-2">
              {item.source === 'song' ? 'Original Song' : 'Voice Note'}
              {formattedTime ? ` · ${formattedTime}` : ''}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 border-t border-white/10 pt-2 text-[10px] text-[#A1A1AA]">
        <div className="flex items-center gap-2">
          <button type="button" onClick={replay} className="hover:text-white" title="Replay">
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={cycleSpeed}
            className="rounded bg-white/10 px-1.5 py-0.5 font-medium text-white hover:bg-white/20"
            title="Playback speed"
          >
            {speed}x
          </button>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="hover:text-white"
            title={muted ? 'Unmute' : 'Mute'}
          >
            {muted || volume === 0 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            onChange={(e) => {
              const v = Number(e.target.value);
              setVolume(v);
              setMuted(v === 0);
            }}
            aria-label="Volume"
            className="h-1 w-14 accent-[#F472B6] cursor-pointer"
          />
        </div>
        <div className="flex items-center gap-2">
          {(item.prompt || item.caption) && (
            <button
              type="button"
              onClick={() => setShowTranscript((v) => !v)}
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors ${
                showTranscript ? 'bg-[#F472B6]/20 text-[#F472B6]' : 'hover:bg-white/10 hover:text-white'
              }`}
              title="Show transcript"
            >
              <FileText className="h-3 w-3" />
              <span>Transcript</span>
            </button>
          )}
          {blob && (item.source === 'tts' || item.source === 'song' || item.source === 'uploaded') && (
            <>
              <button type="button" onClick={() => handleSave(false)} className="hover:text-[#F472B6]" title="Download">
                <Download className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => handleSave(true)} className="hover:text-[#F472B6]" title="Share">
                <Share2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {showTranscript && (item.prompt || item.caption) && (
        <div className="mt-2 rounded-xl border border-white/10 bg-[#141419]/80 px-2.5 py-2 text-[11px] leading-relaxed text-white/85 whitespace-pre-wrap">
          {item.prompt || item.caption}
        </div>
      )}
    </div>
  );
}

/**
 * Authorized Song Card & Inline Preview Player.
 * Plays official 30s catalog preview (never downloads copyrighted full tracks).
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
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [localFav, setLocalFav] = useState(Boolean(song.isFavorite));

  useEffect(() => {
    setLocalFav(Boolean(song.isFavorite));
  }, [song.isFavorite]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted]);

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
    el.volume = muted ? 0 : volume;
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

  const replay = () => {
    const el = audioRef.current;
    if (!el || !song.previewUrl) return;
    el.currentTime = 0;
    setCurrentTime(0);
    setProgress(0);
    startPlayback();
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
          onToast?.('Saved to Favorite Songs in Gallery.');
        }
      }
    } catch {
      onToast?.('Could not update favorite.', 'error');
    }
  };

  const handleShare = async () => {
    const shareText = `${song.title} — ${song.artist} (${song.album})`;
    const shareUrl = song.appleMusicUrl || song.spotifyUrl || song.youtubeUrl;
    try {
      if (navigator.share) {
        await navigator.share({ title: song.title, text: shareText, url: shareUrl });
      } else {
        await navigator.clipboard.writeText(`${shareText}\n${shareUrl}`);
        onToast?.('Song link copied to clipboard.');
      }
    } catch {
      // user dismissed share
    }
  };

  return (
    <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#F472B6]/25 bg-[#1a1822]">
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

      <div className="flex items-start gap-3 p-3">
        <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-[#29262F]">
          {song.artworkUrl ? (
            <img src={song.artworkUrl} alt={song.title} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[#F472B6]">
              <Music2 className="h-6 w-6" />
            </div>
          )}
          {song.previewUrl && (
            <button
              type="button"
              onClick={togglePlay}
              className="absolute inset-0 flex items-center justify-center bg-black/40 text-white transition-opacity hover:bg-black/55"
              title={playing ? 'Pause preview' : 'Play 30s preview'}
            >
              {playing ? <Pause className="h-5 w-5" /> : <Play className="ml-0.5 h-5 w-5" />}
            </button>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-white">{song.title}</p>
              <p className="truncate text-[11px] text-[#F472B6]">{song.artist}</p>
              <p className="truncate text-[10px] text-[#A1A1AA]">
                {song.album}
                {song.releaseYear ? ` · ${song.releaseYear}` : ''}
                {song.musicDirector ? ` · Music: ${song.musicDirector}` : ''}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={handleFavoriteClick}
                className={`rounded-lg p-1.5 hover:bg-white/10 ${localFav ? 'text-[#F472B6]' : 'text-[#A1A1AA]'}`}
                title="Favorite song"
              >
                <Heart className={`h-3.5 w-3.5 ${localFav ? 'fill-current' : ''}`} />
              </button>
              <button
                type="button"
                onClick={handleShare}
                className="rounded-lg p-1.5 text-[#A1A1AA] hover:bg-white/10 hover:text-white"
                title="Share song link"
              >
                <Share2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {song.previewUrl && (
            <div className="mt-2 space-y-1">
              <div
                role="slider"
                aria-label="Song preview progress"
                onClick={handleSeek}
                className="h-1.5 w-full cursor-pointer overflow-hidden rounded-full bg-white/15"
              >
                <div
                  style={{ width: `${progress}%` }}
                  className="h-full rounded-full bg-[#F472B6] transition-all duration-100"
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-[#A1A1AA] tabular-nums">
                <div className="flex items-center gap-2">
                  <span>{fmtTime(currentTime)} / {fmtTime(duration)}</span>
                  <button type="button" onClick={replay} className="hover:text-white" title="Replay">
                    <RotateCcw className="h-3 w-3" />
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    className="hover:text-white"
                    title={muted ? 'Unmute' : 'Mute'}
                  >
                    {muted || volume === 0 ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setVolume(v);
                      setMuted(v === 0);
                    }}
                    aria-label="Song volume"
                    className="h-1 w-14 accent-[#F472B6] cursor-pointer"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Authorized full-song external playback links */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#141419]/70 px-3 py-2 text-[10px]">
        <span className="text-[#A1A1AA]">
          {song.previewUrl ? '30s official preview' : 'Open full song'}
          {song.mood ? ` · ${song.mood.replace('_', ' ')}` : ''}
        </span>
        <div className="flex items-center gap-2">
          <a
            href={song.youtubeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-white/90 hover:text-[#F472B6]"
          >
            <span>YouTube</span>
            <ExternalLink className="h-2.5 w-2.5" />
          </a>
          <a
            href={song.spotifyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-white/90 hover:text-[#F472B6]"
          >
            <span>Spotify</span>
            <ExternalLink className="h-2.5 w-2.5" />
          </a>
          {song.appleMusicUrl && (
            <a
              href={song.appleMusicUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-white/90 hover:text-[#F472B6]"
            >
              <span>Apple</span>
              <ExternalLink className="h-2.5 w-2.5" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

export function CompanionImageLightbox({
  item,
  onClose,
  onToggleFavorite,
  onItemCreated,
  onToast,
}: {
  item: CompanionGalleryItem;
  onClose: () => void;
  onToggleFavorite?: (item: CompanionGalleryItem) => void;
  onItemCreated?: (item: CompanionGalleryItem) => void;
  onToast?: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const { blobUrl, blob, error, retry } = usePrivateMediaUrl(item.fileUrl);
  const [scale, setScale] = useState(1);
  const [localFav, setLocalFav] = useState(Boolean(item.isFavorite));
  const [editOpen, setEditOpen] = useState(false);
  const [editPrompt, setEditPrompt] = useState('');
  const [regenBusy, setRegenBusy] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setLocalFav(Boolean(item.isFavorite));
    setScale(1);
    setActionError(null);
  }, [item.id, item.isFavorite]);

  const handleToggleFav = async () => {
    if (onToggleFavorite) {
      onToggleFavorite(item);
      setLocalFav((v) => !v);
      return;
    }
    const next = !localFav;
    try {
      const res = await authFetch(`/api/companion/gallery/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isFavorite: next }),
      });
      if (!res.ok) throw new Error('Update failed');
      setLocalFav(next);
      onToast?.(next ? 'Saved to Favorite Photos.' : 'Removed from favorites.');
    } catch {
      onToast?.('Could not update favorite.', 'error');
    }
  };

  const handleRegenerate = async () => {
    if (regenBusy || editBusy) return;
    setRegenBusy(true);
    setActionError(null);
    try {
      const res = await authFetch('/api/companion/gallery/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: item.prompt || item.caption || item.title,
          title: `${item.title.replace(/\s+\(v\d+\)$/, '')} (Regenerated)`,
          category: item.category || 'portraits',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.item) {
        const msg = 'Image generation is currently unavailable.';
        setActionError(msg);
        onToast?.(msg, 'error');
        return;
      }
      onToast?.('New photo generated and saved to Private Gallery.');
      onItemCreated?.(data.item);
    } catch {
      const msg = 'Image generation is currently unavailable.';
      setActionError(msg);
      onToast?.(msg, 'error');
    } finally {
      setRegenBusy(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPrompt.trim() || editBusy || regenBusy) return;
    setEditBusy(true);
    setActionError(null);
    try {
      const res = await authFetch(`/api/companion/gallery/${item.id}/edit`, {
        method: 'POST',
        body: JSON.stringify({ instruction: editPrompt.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.item) {
        const msg = 'Image generation is currently unavailable.';
        setActionError(msg);
        onToast?.(msg, 'error');
        return;
      }
      setEditPrompt('');
      setEditOpen(false);
      onToast?.('Edited photo saved to Private Gallery.');
      onItemCreated?.(data.item);
    } catch {
      const msg = 'Image generation is currently unavailable.';
      setActionError(msg);
      onToast?.(msg, 'error');
    } finally {
      setEditBusy(false);
    }
  };

  const handleSave = async (share: boolean) => {
    if (!blob) return;
    const ext = getMediaFileExtension(item.mimeType, item.mediaType);
    try {
      await saveAndShareBlob({
        blob,
        filename: `${item.title.replace(/\s+/g, '_')}.${ext}`,
        title: item.title,
        share,
      });
      onToast?.(share ? 'Opened share sheet.' : item.mediaType === 'video' ? 'Video saved.' : 'Image saved.');
    } catch {
      onToast?.('Could not save file.', 'error');
    }
  };

  const isVideo = item.mediaType === 'video' || item.mimeType.startsWith('video/');
  const isGif = item.mimeType === 'image/gif';

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/95 pt-safe pb-safe"
      onClick={onClose}
    >
      <div
        className="flex shrink-0 items-center justify-between gap-2 px-4 py-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-semibold">{item.title}</p>
            <span className="hidden shrink-0 items-center gap-1 rounded-full bg-[#F472B6]/15 px-2 py-0.5 text-[10px] font-medium text-[#F472B6] sm:inline-flex">
              <Check className="h-2.5 w-2.5" />
              Saved in Gallery
            </span>
          </div>
          <p className="truncate text-[11px] text-[#A1A1AA]">
            {item.isFictional ? 'Fictional / AI-generated' : item.attribution || item.provider}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {!isVideo && (
            <>
              <button
                type="button"
                onClick={() => setScale((s) => Math.max(1, Number((s - 0.5).toFixed(1))))}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
                title="Zoom out"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setScale((s) => Math.min(3.5, Number((s + 0.5).toFixed(1))))}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
                title="Zoom in"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleToggleFav}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
            title={localFav ? 'Remove from favorites' : 'Save to favorites'}
          >
            <Heart className={`h-4 w-4 ${localFav ? 'fill-[#F472B6] text-[#F472B6]' : ''}`} />
          </button>
          {item.isFictional && !isVideo && !isGif && (
            <>
              <button
                type="button"
                onClick={handleRegenerate}
                disabled={regenBusy || editBusy}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40"
                title="Regenerate photo"
              >
                {regenBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setEditOpen((v) => !v)}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                  editOpen ? 'bg-[#DB2777] text-white' : 'bg-white/10 hover:bg-white/20'
                }`}
                title="Edit image"
              >
                <Wand2 className="h-4 w-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => handleSave(false)}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
            title="Download"
          >
            <Download className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => handleSave(true)}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
            title="Share"
          >
            <Share2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 hover:bg-white/25"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        className="flex flex-1 items-center justify-center overflow-auto p-4 touch-pinch-zoom"
        onClick={(e) => e.stopPropagation()}
      >
        {blobUrl ? (
          isVideo ? (
            <video
              src={blobUrl}
              controls
              playsInline
              autoPlay
              loop
              className="max-h-full max-w-full rounded-xl bg-black object-contain"
            />
          ) : (
            <img
              src={blobUrl}
              alt={item.title}
              style={{ transform: `scale(${scale})`, transformOrigin: 'center center' }}
              className="max-h-full max-w-full rounded-xl object-contain transition-transform duration-150"
            />
          )
        ) : error ? (
          <div className="flex flex-col items-center gap-2 text-xs text-[#A1A1AA]">
            <p>Media file is currently unavailable.</p>
            <button
              type="button"
              onClick={retry}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-white/20"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Retry</span>
            </button>
          </div>
        ) : (
          <p className="text-xs text-[#A1A1AA]">Loading full-size preview…</p>
        )}
      </div>

      {editOpen && (
        <form
          onSubmit={handleEditSubmit}
          onClick={(e) => e.stopPropagation()}
          className="shrink-0 border-t border-white/10 bg-[#1e1b24] px-4 py-3"
        >
          <div className="mx-auto flex max-w-2xl flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={editPrompt}
              onChange={(e) => setEditPrompt(e.target.value)}
              placeholder="Describe the edit (e.g., warmer sunset lighting, beach background, soft saree)…"
              className="flex-1 rounded-lg border border-white/15 bg-[#29262F] px-3 py-2 text-xs text-white placeholder:text-[#A1A1AA] focus:border-[#F472B6] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!editPrompt.trim() || editBusy}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#DB2777] px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-40 whitespace-nowrap"
            >
              {editBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
              <span>{editBusy ? 'Editing…' : 'Apply Edit'}</span>
            </button>
          </div>
          {actionError && <p className="mx-auto mt-2 max-w-2xl text-[11px] text-amber-300">{actionError}</p>}
        </form>
      )}
    </div>
  );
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

function ImageTile({
  item,
  onOpen,
  onToggleFavorite,
  onToast,
}: {
  item: CompanionGalleryItem;
  onOpen: (item: CompanionGalleryItem) => void;
  onToggleFavorite: (item: CompanionGalleryItem) => void;
  onToast?: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const { blobUrl, blob, error, retry } = usePrivateMediaUrl(item.fileUrl);
  const isGif = (item.mimeType || '').toLowerCase() === 'image/gif';

  const handleQuickDownload = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!blob) return;
    const ext = getMediaFileExtension(item.mimeType, item.mediaType);
    try {
      await saveAndShareBlob({
        blob,
        filename: `${item.title.replace(/\s+/g, '_')}.${ext}`,
        title: item.title,
        share: false,
      });
      onToast?.(isGif ? 'GIF saved.' : 'Image saved.');
    } catch {
      onToast?.('Could not save image.', 'error');
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onOpen(item);
      }}
      className="group relative cursor-pointer overflow-hidden rounded-xl border border-[#F472B6]/15 bg-[#1e1b24] text-left"
    >
      {blobUrl ? (
        <div className="flex w-full items-center justify-center bg-black/50">
          <img
            src={blobUrl}
            alt={item.title}
            className="h-auto max-h-[26rem] w-auto max-w-full object-contain transition-transform duration-200 group-hover:scale-[1.01]"
          />
        </div>
      ) : (
        <div className="flex h-44 w-full flex-col items-center justify-center gap-2 px-3 text-center text-[11px] text-[#A1A1AA]">
          <span>{error ? 'Unavailable' : 'Loading…'}</span>
          {error && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                retry();
              }}
              className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-[10px] font-medium text-white hover:bg-white/20"
            >
              <RefreshCw className="h-2.5 w-2.5" />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}
      {isGif && (
        <span className="absolute left-2 top-2 rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-[#F472B6] backdrop-blur-sm">
          GIF
        </span>
      )}
      <div className="absolute right-2 top-2 flex items-center gap-1 opacity-90 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(item);
          }}
          className="flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-sm hover:bg-black/85"
          title={item.isFavorite ? 'Remove favorite' : 'Favorite'}
        >
          <Heart className={`h-3.5 w-3.5 ${item.isFavorite ? 'fill-[#F472B6] text-[#F472B6]' : ''}`} />
        </button>
        {blob && (
          <button
            type="button"
            onClick={handleQuickDownload}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-sm hover:bg-black/85"
            title={isGif ? 'Download GIF' : 'Download photo'}
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-2.5 pb-2 pt-5">
        <p className="truncate text-[11px] font-medium text-white">{item.title}</p>
        <p className="truncate text-[9px] text-white/75">
          {item.attribution ||
            (isGif
              ? 'Animated GIF · Saved in Private Gallery'
              : item.isFictional
                ? 'Saved in Private Gallery · Tap for edit & actions'
                : item.provider)}
        </p>
      </div>
    </div>
  );
}

function VideoTile({
  item,
  onOpen,
  onToggleFavorite,
  onToast,
}: {
  item: CompanionGalleryItem;
  onOpen: (item: CompanionGalleryItem) => void;
  onToggleFavorite: (item: CompanionGalleryItem) => void;
  onToast?: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const { blobUrl, blob, error, retry } = usePrivateMediaUrl(item.fileUrl);

  const handleQuickDownload = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!blob) return;
    const ext = getMediaFileExtension(item.mimeType, 'video');
    try {
      await saveAndShareBlob({
        blob,
        filename: `${item.title.replace(/\s+/g, '_')}.${ext}`,
        title: item.title,
        share: false,
      });
      onToast?.('Video saved.');
    } catch {
      onToast?.('Could not save video.', 'error');
    }
  };

  return (
    <div className="overflow-hidden rounded-xl border border-[#F472B6]/20 bg-[#1e1b24]">
      <div className="relative bg-black">
        {blobUrl ? (
          <video
            src={blobUrl}
            controls
            playsInline
            preload="metadata"
            className="mx-auto h-auto max-h-[26rem] w-auto max-w-full bg-black object-contain"
          />
        ) : (
          <div className="flex h-44 w-full flex-col items-center justify-center gap-2 px-3 text-center text-[11px] text-[#A1A1AA]">
            <span>{error ? 'Video unavailable' : 'Loading video…'}</span>
            {error && (
              <button
                type="button"
                onClick={retry}
                className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-[10px] font-medium text-white hover:bg-white/20"
              >
                <RefreshCw className="h-2.5 w-2.5" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}
        <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-[#F472B6] backdrop-blur-sm">
          VIDEO
        </span>
      </div>
      <div className="flex items-center justify-between gap-2 px-2.5 py-2">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-medium text-white">{item.title}</p>
          <p className="truncate text-[9px] text-[#A1A1AA]">Saved video · Tap fullscreen to expand</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onToggleFavorite(item)}
            className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
            title={item.isFavorite ? 'Remove favorite' : 'Favorite'}
          >
            <Heart className={`h-3.5 w-3.5 ${item.isFavorite ? 'fill-[#F472B6] text-[#F472B6]' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => onOpen(item)}
            className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
            title="Fullscreen preview"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          {blob && (
            <button
              type="button"
              onClick={handleQuickDownload}
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
              title="Download video"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function CompanionMediaMessage({
  items,
  songs,
  note,
  fallbackReadAloudText,
  autoPlayVoice,
  companionAvatarUrl,
  companionName,
  timestamp,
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
      onToast?.(next ? 'Saved to Favorite Photos.' : 'Removed from favorites.');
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

  return (
    <div className="mt-2.5 space-y-2.5">
      {images.length > 0 && (
        <div className={`grid gap-2 ${images.length === 1 ? 'grid-cols-1 max-w-sm' : 'grid-cols-2 sm:grid-cols-3'}`}>
          {images.map((item) => (
            <ImageTile
              key={item.id}
              item={item}
              onOpen={setPreviewItem}
              onToggleFavorite={handleToggleFavorite}
              onToast={onToast}
            />
          ))}
        </div>
      )}

      {videos.length > 0 && (
        <div className="space-y-2 max-w-md">
          {videos.map((item) => (
            <VideoTile
              key={item.id}
              item={item}
              onOpen={setPreviewItem}
              onToggleFavorite={handleToggleFavorite}
              onToast={onToast}
            />
          ))}
        </div>
      )}

      {audios.map((item) => (
        <CompanionAudioBubble
          key={item.id}
          item={item}
          autoPlay={autoPlayVoice}
          companionAvatarUrl={companionAvatarUrl}
          companionName={companionName}
          timestamp={timestamp}
          defaultSpeed={voiceSpeed}
          defaultPitch={voicePitch}
          onToast={onToast}
        />
      ))}

      {sharedSongs.length > 0 && (
        <div className="space-y-2">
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
            label="Read Aloud"
          />
        </div>
      )}

      {note && <p className="text-[10px] text-[#A1A1AA]">{note}</p>}

      {previewItem && (
        <CompanionImageLightbox
          item={previewItem}
          onClose={() => setPreviewItem(null)}
          onToggleFavorite={handleToggleFavorite}
          onItemCreated={handleItemCreated}
          onToast={onToast}
        />
      )}
    </div>
  );
}
