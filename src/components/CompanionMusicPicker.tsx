import { useCallback, useEffect, useState } from 'react';
import { Loader2, Mic2, Music2, Search, Send, Sparkles, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { CompanionGalleryItem, CompanionSongTrack, MusicProviderStatus } from '../types.ts';
import { CompanionAudioBubble, CompanionSongCard } from './CompanionMediaMessage.tsx';

const SONG_MOODS: Array<{ id: string; label: string }> = [
  { id: 'romantic', label: 'Romantic' },
  { id: 'melody', label: 'Melody' },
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
  conversationId,
  musicProvider,
  onClose,
  onShareSong,
  onAskToSing,
  onCustomSongCreated,
  onToast,
}: {
  companionName: string;
  conversationId?: number | null;
  musicProvider: MusicProviderStatus;
  onClose: () => void;
  onShareSong: (song: CompanionSongTrack) => void;
  onAskToSing: (promptText: string) => void;
  onCustomSongCreated?: (item: CompanionGalleryItem, lyrics: string) => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const [view, setView] = useState<'menu' | 'custom'>('menu');
  const [query, setQuery] = useState('');
  const [mood, setMood] = useState('romantic');
  const [songs, setSongs] = useState<CompanionSongTrack[]>([]);
  const [loading, setLoading] = useState(false);

  // Custom song state
  const [customPrompt, setCustomPrompt] = useState('');
  const [customLang, setCustomLang] = useState<'Tamil' | 'Tanglish' | 'English'>('Tanglish');
  const [customVocal, setCustomVocal] = useState<'female' | 'male'>('female');
  const [customMood, setCustomMood] = useState('romantic');
  const [customDuration, setCustomDuration] = useState<15 | 30 | 60>(30);
  const [generating, setGenerating] = useState(false);
  const [customResult, setCustomResult] = useState<{
    ok: boolean;
    item?: CompanionGalleryItem;
    lyrics?: string;
    error?: string;
    suggestedSongs?: CompanionSongTrack[];
  } | null>(null);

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

  const handleGenerateCustomSong = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customPrompt.trim() || generating) return;
    setGenerating(true);
    setCustomResult(null);
    try {
      const res = await authFetch('/api/companion/music', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'original',
          prompt: customPrompt.trim(),
          mood: customMood,
          language: customLang,
          vocalGender: customVocal,
          durationSec: customDuration,
          conversationId: conversationId ?? null,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok && data.item) {
        setCustomResult({ ok: true, item: data.item, lyrics: data.lyrics });
        onCustomSongCreated?.(data.item, data.lyrics || '');
        onToast('Custom song created and saved to Gallery!');
      } else {
        setCustomResult({
          ok: false,
          lyrics: data.lyrics,
          error: data.error || 'Music synthesis provider is not connected yet.',
          suggestedSongs: Array.isArray(data.suggestedSongs) ? data.suggestedSongs : [],
        });
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not create custom song.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-white/15 bg-[#1a1822] text-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2">
            <Music2 className="h-4 w-4 text-[#F472B6]" />
            <h3 className="text-sm font-semibold">Music &amp; Songs</h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setView('menu')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                view === 'menu' ? 'bg-[#DB2777] text-white' : 'bg-[#29262F] text-[#A1A1AA] hover:text-white'
              }`}
            >
              Browse
            </button>
            <button
              type="button"
              onClick={() => setView('custom')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                view === 'custom' ? 'bg-[#DB2777] text-white' : 'bg-[#29262F] text-[#A1A1AA] hover:text-white'
              }`}
            >
              Create Custom
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A1A1AA] hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {view === 'menu' ? (
          <>
            <div className="shrink-0 space-y-2.5 border-b border-white/10 px-4 py-3">
              {/* Quick Music Actions */}
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => onAskToSing('Enakkaga oru song paadu')}
                  className="rounded-lg border border-[#F472B6]/25 bg-[#F472B6]/10 px-2 py-1.5 text-[11px] font-medium text-pink-100 hover:bg-[#F472B6]/20 transition-colors"
                >
                  Sing for me
                </button>
                <button
                  type="button"
                  onClick={() => onAskToSing('Sing a romantic song for me')}
                  className="rounded-lg border border-white/10 bg-[#29262F] px-2 py-1.5 text-[11px] font-medium text-white hover:border-[#F472B6]/50 transition-colors"
                >
                  Romantic song
                </button>
                <button
                  type="button"
                  onClick={() => onAskToSing('Send a romantic melody')}
                  className="rounded-lg border border-white/10 bg-[#29262F] px-2 py-1.5 text-[11px] font-medium text-white hover:border-[#F472B6]/50 transition-colors"
                >
                  Melody song
                </button>
                <button
                  type="button"
                  onClick={() => onAskToSing('Sing a happy song for me')}
                  className="rounded-lg border border-white/10 bg-[#29262F] px-2 py-1.5 text-[11px] font-medium text-white hover:border-[#F472B6]/50 transition-colors"
                >
                  Happy song
                </button>
                <button
                  type="button"
                  onClick={() => onAskToSing('Sing a soft sad song')}
                  className="rounded-lg border border-white/10 bg-[#29262F] px-2 py-1.5 text-[11px] font-medium text-white hover:border-[#F472B6]/50 transition-colors"
                >
                  Sad song
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuery('Tamil melody');
                    setMood('melody');
                    void runSearch('Tamil melody', 'melody');
                  }}
                  className="rounded-lg border border-white/10 bg-[#29262F] px-2 py-1.5 text-[11px] font-medium text-white hover:border-[#F472B6]/50 transition-colors"
                >
                  Tamil song
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuery('English love song');
                    setMood('romantic');
                    void runSearch('English love song', 'romantic');
                  }}
                  className="rounded-lg border border-white/10 bg-[#29262F] px-2 py-1.5 text-[11px] font-medium text-white hover:border-[#F472B6]/50 transition-colors"
                >
                  English song
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const inputEl = document.getElementById('companion-song-search-input');
                    inputEl?.focus();
                  }}
                  className="rounded-lg border border-white/10 bg-[#29262F] px-2 py-1.5 text-[11px] font-medium text-white hover:border-[#F472B6]/50 transition-colors"
                >
                  Find existing
                </button>
                <button
                  type="button"
                  onClick={() => setView('custom')}
                  className="rounded-lg border border-[#F472B6]/35 bg-[#DB2777]/20 px-2 py-1.5 text-[11px] font-medium text-[#F472B6] hover:bg-[#DB2777]/30 transition-colors"
                >
                  Custom song
                </button>
              </div>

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
                    id="companion-song-search-input"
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
                    className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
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
                onClick={() => onAskToSing(`Enakkaga oru ${mood.replace('_', ' ')} song paadu`)}
                className="flex w-full items-center justify-between rounded-xl border border-[#F472B6]/30 bg-[#F472B6]/10 px-3 py-2 text-left text-xs text-pink-100 hover:bg-[#F472B6]/20 transition-colors"
              >
                <span className="flex items-center gap-2 font-medium">
                  <Mic2 className="h-3.5 w-3.5 text-[#F472B6]" />
                  <span>Ask {companionName} to sing an original {mood.replace('_', ' ')} song</span>
                </span>
                <span className="text-[10px] text-[#F472B6]">
                  {musicProvider.available ? 'Audio Ready' : 'Lyrics + Picks'}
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
          </>
        ) : (
          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            <form onSubmit={handleGenerateCustomSong} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#A1A1AA]">Song idea / lyrics prompt</label>
                <textarea
                  rows={3}
                  value={customPrompt}
                  onChange={(e) => setCustomPrompt(e.target.value)}
                  placeholder="Describe the song mood, story, or moment (e.g., rainy evening drive in Ooty with warm acoustic guitar)…"
                  className="w-full resize-none rounded-xl border border-white/10 bg-[#141419] px-3 py-2 text-xs text-white placeholder:text-[#A1A1AA] focus:border-[#F472B6] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <label className="space-y-1 text-[11px]">
                  <span className="text-[#A1A1AA]">Language</span>
                  <select
                    value={customLang}
                    onChange={(e) => setCustomLang(e.target.value as 'Tamil' | 'Tanglish' | 'English')}
                    className="w-full rounded-lg border border-white/10 bg-[#141419] px-2.5 py-2 text-xs text-white focus:border-[#F472B6] focus:outline-none"
                  >
                    <option value="Tanglish">Tanglish</option>
                    <option value="Tamil">Tamil</option>
                    <option value="English">English</option>
                  </select>
                </label>

                <label className="space-y-1 text-[11px]">
                  <span className="text-[#A1A1AA]">Vocal</span>
                  <select
                    value={customVocal}
                    onChange={(e) => setCustomVocal(e.target.value as 'female' | 'male')}
                    className="w-full rounded-lg border border-white/10 bg-[#141419] px-2.5 py-2 text-xs text-white focus:border-[#F472B6] focus:outline-none"
                  >
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                  </select>
                </label>

                <label className="space-y-1 text-[11px]">
                  <span className="text-[#A1A1AA]">Mood</span>
                  <select
                    value={customMood}
                    onChange={(e) => setCustomMood(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#141419] px-2.5 py-2 text-xs text-white focus:border-[#F472B6] focus:outline-none"
                  >
                    <option value="romantic">Romantic</option>
                    <option value="melody">Melody</option>
                    <option value="happy">Happy</option>
                    <option value="sad">Sad</option>
                    <option value="relaxing">Relaxing</option>
                  </select>
                </label>

                <label className="space-y-1 text-[11px]">
                  <span className="text-[#A1A1AA]">Duration</span>
                  <select
                    value={customDuration}
                    onChange={(e) => setCustomDuration(Number(e.target.value) as 15 | 30 | 60)}
                    className="w-full rounded-lg border border-white/10 bg-[#141419] px-2.5 py-2 text-xs text-white focus:border-[#F472B6] focus:outline-none"
                  >
                    <option value={15}>15 sec</option>
                    <option value={30}>30 sec</option>
                    <option value={60}>60 sec</option>
                  </select>
                </label>
              </div>

              {!musicProvider.available && (
                <p className="rounded-xl border border-white/10 bg-[#141419] px-3 py-2 text-[11px] leading-relaxed text-[#A1A1AA]">
                  Singing audio is currently unavailable. Generating here will write original lyrics and suggest matching songs.
                </p>
              )}

              <button
                type="submit"
                disabled={!customPrompt.trim() || generating}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#DB2777] px-4 py-2.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-40"
              >
                {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                <span>{generating ? 'Creating your song…' : musicProvider.available ? 'Generate Custom Song' : 'Write Lyrics & Find Matches'}</span>
              </button>
            </form>

            {customResult && (
              <div className="space-y-3 border-t border-white/10 pt-3">
                {customResult.ok && customResult.item && (
                  <CompanionAudioBubble
                    item={customResult.item}
                    companionName={companionName}
                    onToast={onToast}
                  />
                )}
                {!customResult.ok && customResult.error && (
                  <p className="text-[11px] text-amber-300">{customResult.error}</p>
                )}
                {customResult.lyrics && (
                  <div className="rounded-xl border border-white/10 bg-[#141419] p-3 text-xs leading-relaxed text-white/90 whitespace-pre-wrap">
                    {customResult.lyrics}
                  </div>
                )}
                {customResult.suggestedSongs && customResult.suggestedSongs.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-medium text-[#A1A1AA]">Authorized matching songs</p>
                    {customResult.suggestedSongs.map((s) => (
                      <div key={s.id} className="space-y-1">
                        <CompanionSongCard song={s} onToast={onToast} />
                        <button
                          type="button"
                          onClick={() => onShareSong(s)}
                          className="flex items-center gap-1.5 rounded-lg bg-[#29262F] px-3 py-1.5 text-[11px] font-medium text-[#F472B6] hover:bg-[#DB2777] hover:text-white"
                        >
                          <Send className="h-3 w-3" />
                          <span>Share in chat</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
