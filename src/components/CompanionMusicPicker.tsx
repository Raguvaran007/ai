import { useCallback, useEffect, useState } from 'react';
import { Loader2, Mic2, Music2, Search, Send, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { CompanionSongTrack, MusicProviderStatus } from '../types.ts';
import { CompanionSongCard } from './CompanionMediaMessage.tsx';

const SONG_MOODS: Array<{ id: string; label: string }> = [
  { id: 'romantic', label: 'Romantic' },
  { id: 'happy', label: 'Happy' },
  { id: 'sad', label: 'Sad' },
  { id: 'relaxing', label: 'Relaxing' },
  { id: 'motivational', label: 'Motivational' },
  { id: 'friendship', label: 'Friendship' },
  { id: 'good_morning', label: 'Good morning' },
  { id: 'good_night', label: 'Good night' },
];

export function CompanionMusicPicker({
  companionName,
  musicProvider,
  onClose,
  onShareSong,
  onAskToSing,
  onToast,
}: {
  companionName: string;
  musicProvider: MusicProviderStatus;
  onClose: () => void;
  onShareSong: (song: CompanionSongTrack) => void;
  onAskToSing: (mood: string) => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const [query, setQuery] = useState('');
  const [mood, setMood] = useState('romantic');
  const [songs, setSongs] = useState<CompanionSongTrack[]>([]);
  const [loading, setLoading] = useState(false);

  const runSearch = useCallback(
    async (searchText: string, selectedMood: string) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams();
        if (searchText.trim()) qs.set('q', searchText.trim());
        qs.set('mood', selectedMood);
        qs.set('limit', '6');
        const res = await authFetch(`/api/companion/music/search?${qs.toString()}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not search songs.');
        setSongs(data.songs || []);
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Song search failed.', 'error');
      } finally {
        setLoading(false);
      }
    },
    [onToast]
  );

  useEffect(() => {
    void runSearch('', mood);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-white/15 bg-[#1a1822] text-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2">
            <Music2 className="h-4 w-4 text-[#F472B6]" />
            <h3 className="text-sm font-semibold">Music &amp; Songs</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A1A1AA] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="shrink-0 space-y-2.5 border-b border-white/10 px-4 py-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch(query, mood);
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#A1A1AA]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search Tamil or English songs…"
                className="w-full rounded-xl bg-[#141419] py-2 pl-9 pr-3 text-xs text-white placeholder:text-[#A1A1AA] focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="rounded-xl bg-[#DB2777] px-3.5 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Search'}
            </button>
          </form>

          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {SONG_MOODS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setMood(m.id);
                  void runSearch('', m.id);
                }}
                className={`whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                  mood === m.id
                    ? 'bg-[#DB2777] text-white'
                    : 'bg-[#29262F] text-[#A1A1AA] hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onAskToSing(mood)}
            className="flex w-full items-center justify-between rounded-xl border border-[#F472B6]/30 bg-[#F472B6]/10 px-3 py-2 text-left text-xs text-pink-100 hover:bg-[#F472B6]/20 transition-colors"
          >
            <span className="flex items-center gap-2 font-medium">
              <Mic2 className="h-3.5 w-3.5 text-[#F472B6]" />
              <span>Ask {companionName} to sing an original {mood.replace('_', ' ')} song</span>
            </span>
            <span className="text-[10px] text-[#F472B6]">
              {musicProvider.available ? 'AI Audio Ready' : 'Lyrics + Honesty'}
            </span>
          </button>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-[#A1A1AA]">
              <Loader2 className="h-4 w-4 animate-spin text-[#F472B6]" />
              <span>Searching authorized music catalog…</span>
            </div>
          ) : songs.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#A1A1AA]">
              No songs found. Try another song name, singer, or mood.
            </p>
          ) : (
            songs.map((song) => (
              <div key={song.id} className="space-y-1.5">
                <CompanionSongCard song={song} onToast={onToast} />
                <button
                  type="button"
                  onClick={() => onShareSong(song)}
                  className="flex items-center gap-1.5 rounded-lg bg-[#29262F] px-3 py-1.5 text-[11px] font-medium text-[#F472B6] hover:bg-[#DB2777] hover:text-white transition-colors"
                >
                  <Send className="h-3 w-3" />
                  <span>Share in chat</span>
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
