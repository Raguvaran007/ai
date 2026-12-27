import { useState } from 'react';
import { Globe2, Heart, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { CompanionPersonalityId, CompanionProfile } from '../types.ts';
import { DreamLifeModal } from './DreamLifeModal.tsx';

interface DreamWorldState {
  homeSetting: string;
  activeOutfit: string;
  wardrobeItems: string[];
  vehicle: string;
  currentScene: string;
  currentDateScenario: string;
  storyArcNote: string;
}

interface VektorDreamBarProps {
  companions: CompanionProfile[];
  activeCompanion: CompanionProfile | null;
  activeWorldName?: string | null;
  onSelectCompanion: (profile: CompanionProfile, list: CompanionProfile[]) => void;
  onOpenWorldTab?: () => void;
  onOpenOurLifeTab?: () => void;
  onOpenCreateCompanion?: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

const STAGE_LABEL: Record<string, string> = {
  new_match: 'New Match',
  friend: 'Friend',
  close_friend: 'Close Friend',
  dating: 'Dating',
  engaged: 'Engaged',
  married: 'Married',
  romantic_partner: 'Romantic Partner',
  devoted_partner: 'Devoted Partner',
};

const STYLES = ['realistic', 'anime', 'cinematic', 'traditional', '3d', 'fantasy'] as const;

export function VektorDreamBar({
  companions,
  activeCompanion,
  activeWorldName,
  onSelectCompanion,
  onOpenWorldTab,
  onOpenOurLifeTab,
  onOpenCreateCompanion,
  onToast,
}: VektorDreamBarProps) {
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [worldOpen, setWorldOpen] = useState(false);
  const [lifeOpen, setLifeOpen] = useState(false);
  const [loadingWorld, setLoadingWorld] = useState(false);
  const [savingWorld, setSavingWorld] = useState(false);
  const [worldDraft, setWorldDraft] = useState<DreamWorldState>({
    homeSetting: '',
    activeOutfit: '',
    wardrobeItems: [],
    vehicle: '',
    currentScene: '',
    currentDateScenario: '',
    storyArcNote: '',
  });
  const [wardrobeText, setWardrobeText] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const openDreamWorld = async () => {
    setWorldOpen(true);
    setLoadingWorld(true);
    try {
      const res = await authFetch('/api/companion/world');
      const data = (await res.json()) as { ok?: boolean; world?: DreamWorldState; error?: string };
      if (!res.ok || !data.world) throw new Error(data.error || 'Could not load Dream World.');
      setWorldDraft(data.world);
      setWardrobeText((data.world.wardrobeItems || []).join(', '));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Load failed.', 'error');
    } finally {
      setLoadingWorld(false);
    }
  };

  const handleSaveWorld = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWorld(true);
    try {
      const wardrobeItems = wardrobeText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12);
      const res = await authFetch('/api/companion/world', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...worldDraft, wardrobeItems }),
      });
      const data = (await res.json()) as { ok?: boolean; world?: DreamWorldState; error?: string };
      if (!res.ok || !data.world) throw new Error(data.error || 'Could not save Dream World.');
      setWorldDraft(data.world);
      setWardrobeText((data.world.wardrobeItems || []).join(', '));
      setWorldOpen(false);
      onToast('Dream World updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSavingWorld(false);
    }
  };

  const [name, setName] = useState('');
  const [age, setAge] = useState(24);
  const [gender, setGender] = useState('Female');
  const [personality, setPersonality] = useState<CompanionPersonalityId>('girlfriend');
  const [style, setStyle] = useState<(typeof STYLES)[number]>('realistic');
  const [bodyType, setBodyType] = useState('slim_natural');
  const [skinTone, setSkinTone] = useState('warm_medium');
  const [eyeColor, setEyeColor] = useState('dark_brown');
  const [hairstyle, setHairstyle] = useState('long_wavy_dark');
  const [defaultOutfit, setDefaultOutfit] = useState('pastel_kurti');
  const [hometown, setHometown] = useState('Chennai');
  const [language, setLanguage] = useState<'tanglish' | 'ta' | 'en' | 'auto'>('tanglish');
  const [voiceId, setVoiceId] = useState<'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr'>('Kore');
  const [bio, setBio] = useState('');

  const handleActivate = async (id: number) => {
    if (activeCompanion?.id === id) return;
    setBusyId(id);
    try {
      const res = await authFetch(`/api/companions/${id}/activate`, { method: 'POST' });
      const data = (await res.json()) as { ok?: boolean; profile?: CompanionProfile; companions?: CompanionProfile[]; error?: string };
      if (!res.ok || !data.profile) throw new Error(data.error || 'Could not switch companion.');
      onSelectCompanion(data.profile, data.companions || companions);
      onToast(`Switched to ${data.profile.companionName}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Switch failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: number) => {
    setBusyId(id);
    try {
      const res = await authFetch(`/api/companions/${id}`, { method: 'DELETE' });
      const data = (await res.json()) as { ok?: boolean; companions?: CompanionProfile[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not delete companion.');
      const nextList = data.companions || [];
      const nextActive = nextList.find((c) => c.isActive) || nextList[0];
      if (nextActive) onSelectCompanion(nextActive, nextList);
      setConfirmDeleteId(null);
      onToast('Companion deleted.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onToast('Enter a name for your character.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await authFetch('/api/companions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companionName: name.trim(),
          characterAge: Math.max(18, Math.min(80, Number(age) || 24)),
          gender,
          personalityType: personality,
          characterStyle: style,
          bodyType,
          skinTone,
          eyeColor,
          hairstyle,
          defaultOutfit,
          hometown: hometown.trim() || 'Chennai',
          preferredLanguage: language,
          voiceId,
          fictionalBiography: bio.trim(),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; profile?: CompanionProfile; companions?: CompanionProfile[]; error?: string };
      if (!res.ok || !data.profile) throw new Error(data.error || 'Could not create companion.');
      onSelectCompanion(data.profile, data.companions || [data.profile]);
      setCreatorOpen(false);
      setName('');
      setBio('');
      onToast(`${data.profile.companionName} joined Vektor Dream.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Create failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const stageKey = activeCompanion?.relationshipStage || 'close_friend';

  return (
    <>
      <div className="flex w-full min-w-0 items-center justify-between gap-2 border-b border-[#235475] bg-[#071525] px-2.5 py-1.5 sm:px-3">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar">
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold tracking-wide text-[#00D9FF]">
            <Sparkles className="h-3 w-3" />
            Vektor Dream
          </span>
          {companions.map((c) => {
            const active = c.id === activeCompanion?.id;
            return (
              <div key={c.id} className="inline-flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  disabled={busyId === c.id}
                  onClick={() => handleActivate(c.id)}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[#302039] text-[#F1F5F9] ring-1 ring-[#EC4899]/50'
                      : 'bg-[#10243A] text-[#94A3B8] hover:bg-[#142C45] hover:text-[#F1F5F9]'
                  }`}
                >
                  {c.companionName}
                </button>
                {companions.length > 1 && !active && (
                  confirmDeleteId === c.id ? (
                    <button
                      type="button"
                      onClick={() => handleDelete(c.id)}
                      className="rounded px-1 text-[10px] font-semibold text-red-400 hover:text-red-300"
                    >
                      Confirm
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Delete ${c.companionName}`}
                      onClick={() => setConfirmDeleteId(c.id)}
                      className="p-0.5 text-[#94A3B8] hover:text-red-400"
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                    </button>
                  )
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => (onOpenCreateCompanion ? onOpenCreateCompanion() : setCreatorOpen(true))}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#EC4899]/40 bg-[#302039] px-2 py-0.5 text-[11px] font-medium text-[#F9A8D4] hover:border-[#EC4899]"
          >
            <Plus className="h-3 w-3" />
            New
          </button>
          <button
            type="button"
            onClick={() => (onOpenWorldTab ? onOpenWorldTab() : void openDreamWorld())}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#235475] bg-[#10243A] px-2 py-0.5 text-[11px] font-medium text-[#00D9FF] hover:border-[#00D9FF]/60"
          >
            <Globe2 className="h-3 w-3" />
            {activeWorldName ? activeWorldName.slice(0, 18) : 'My World'}
          </button>
          <button
            type="button"
            onClick={() => (onOpenOurLifeTab ? onOpenOurLifeTab() : setLifeOpen(true))}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#235475] bg-[#10243A] px-2 py-0.5 text-[11px] font-medium text-[#39F5A6] hover:border-[#39F5A6]/60"
          >
            <Heart className="h-3 w-3" />
            Our Life
          </button>
        </div>

        {STAGE_LABEL[stageKey] && (
          <div className="hidden items-center gap-2 sm:flex">
            <Heart className={`h-3 w-3 ${stageKey === 'married' ? 'fill-[#EC4899] text-[#EC4899]' : 'text-[#EC4899]'}`} />
            <span
              className={
                stageKey === 'married'
                  ? 'rounded-md border border-[#EC4899]/50 bg-[#302039] px-2 py-0.5 text-[10px] font-semibold text-[#F9A8D4]'
                  : 'rounded-md border border-[#235475] bg-[#10243A] px-2 py-0.5 text-[10px] font-medium text-[#F1F5F9]'
              }
            >
              {STAGE_LABEL[stageKey]}
            </span>
          </div>
        )}
      </div>

      {creatorOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleCreate}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-pink-500/25 bg-[var(--bg-surface)] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-sm font-semibold text-pink-200">
                  Create Vektor Dream Character
                </h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Fictional adult character (18+) with independent memory, voice &amp; gallery
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreatorOpen(false)}
                className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-white/5 hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <label className="col-span-1 space-y-1">
                <span className="text-[var(--text-secondary)]">Name</span>
                <input
                  required
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Ananya, Aarav"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)] focus:border-pink-400/50 focus:outline-none"
                />
              </label>

              <label className="col-span-1 space-y-1">
                <span className="text-[var(--text-secondary)]">Age (18+)</span>
                <input
                  type="number"
                  min={18}
                  max={80}
                  value={age}
                  onChange={(e) => setAge(Number(e.target.value))}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)] focus:border-pink-400/50 focus:outline-none"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Gender</span>
                <select
                  value={gender}
                  onChange={(e) => {
                    setGender(e.target.value);
                    setVoiceId(e.target.value === 'Male' ? 'Charon' : 'Kore');
                  }}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                >
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Non-binary">Non-binary</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Relationship Role</span>
                <select
                  value={personality}
                  onChange={(e) => setPersonality(e.target.value as CompanionPersonalityId)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                >
                  <option value="girlfriend">Girlfriend</option>
                  <option value="boyfriend">Boyfriend</option>
                  <option value="best_friend">Best Friend</option>
                  <option value="romantic_poet">Romantic Poet</option>
                  <option value="emotional_support">Supportive Partner</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Visual Style</span>
                <select
                  value={style}
                  onChange={(e) => setStyle(e.target.value as (typeof STYLES)[number])}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 capitalize text-[var(--text-primary)]"
                >
                  {STYLES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Language</span>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as 'tanglish' | 'ta' | 'en' | 'auto')}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                >
                  <option value="tanglish">Tanglish</option>
                  <option value="en">English</option>
                  <option value="ta">Tamil</option>
                  <option value="auto">Auto</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Body Type</span>
                <input
                  value={bodyType}
                  onChange={(e) => setBodyType(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Skin Tone</span>
                <input
                  value={skinTone}
                  onChange={(e) => setSkinTone(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Eye Color</span>
                <input
                  value={eyeColor}
                  onChange={(e) => setEyeColor(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Hairstyle</span>
                <input
                  value={hairstyle}
                  onChange={(e) => setHairstyle(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Default Outfit</span>
                <input
                  value={defaultOutfit}
                  onChange={(e) => setDefaultOutfit(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Hometown</span>
                <input
                  value={hometown}
                  onChange={(e) => setHometown(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                />
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="text-[var(--text-secondary)]">Biography &amp; Vibe</span>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Optional hobbies, personality, interests..."
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)] focus:border-pink-400/50 focus:outline-none"
                />
              </label>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreatorOpen(false)}
                className="rounded-lg px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-gradient-to-r from-pink-600 to-purple-600 px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {submitting ? 'Creating…' : 'Create Character'}
              </button>
            </div>
          </form>
        </div>
      )}
      {worldOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveWorld}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-purple-500/30 bg-[var(--bg-surface)] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-sm font-semibold text-purple-200">
                  Dream World — {activeCompanion?.companionName || 'Companion'}
                </h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Saved fictional home, wardrobe, ride &amp; story context for chats and portraits
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWorldOpen(false)}
                className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-white/5 hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {loadingWorld ? (
              <p className="py-8 text-center text-xs text-[var(--text-muted)]">Loading Dream World…</p>
            ) : (
              <div className="mt-4 space-y-3 text-xs">
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Fictional Home</span>
                  <input
                    maxLength={200}
                    value={worldDraft.homeSetting}
                    onChange={(e) => setWorldDraft({ ...worldDraft, homeSetting: e.target.value })}
                    placeholder="e.g. Cozy sunlit terrace apartment with fairy lights & plants"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)] focus:border-purple-400/50 focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-[var(--text-secondary)]">Current Outfit</span>
                    <input
                      maxLength={160}
                      value={worldDraft.activeOutfit}
                      onChange={(e) => setWorldDraft({ ...worldDraft, activeOutfit: e.target.value })}
                      placeholder="e.g. Lavender cotton kurti"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)] focus:border-purple-400/50 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[var(--text-secondary)]">Preferred Vehicle / Ride</span>
                    <input
                      maxLength={120}
                      value={worldDraft.vehicle}
                      onChange={(e) => setWorldDraft({ ...worldDraft, vehicle: e.target.value })}
                      placeholder="e.g. Midnight blue hatchback / scooter"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)] focus:border-purple-400/50 focus:outline-none"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Wardrobe Items (comma-separated)</span>
                  <input
                    maxLength={400}
                    value={wardrobeText}
                    onChange={(e) => setWardrobeText(e.target.value)}
                    placeholder="Silk saree, pastel hoodie, denim jacket, evening gown"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)] focus:border-purple-400/50 focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-[var(--text-secondary)]">Current Spot / Scene</span>
                    <input
                      maxLength={200}
                      value={worldDraft.currentScene}
                      onChange={(e) => setWorldDraft({ ...worldDraft, currentScene: e.target.value })}
                      placeholder="e.g. Rainy rooftop café"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)] focus:border-purple-400/50 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[var(--text-secondary)]">Active Date / Scenario</span>
                    <input
                      maxLength={200}
                      value={worldDraft.currentDateScenario}
                      onChange={(e) => setWorldDraft({ ...worldDraft, currentDateScenario: e.target.value })}
                      placeholder="e.g. Evening beach walk & coffee"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)] focus:border-purple-400/50 focus:outline-none"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Ongoing Story Arc Note</span>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={worldDraft.storyArcNote}
                    onChange={(e) => setWorldDraft({ ...worldDraft, storyArcNote: e.target.value })}
                    placeholder="Optional fictional storyline or branch note..."
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)] focus:border-purple-400/50 focus:outline-none"
                  />
                </label>
              </div>
            )}

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setWorldOpen(false)}
                className="rounded-lg px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingWorld || loadingWorld}
                className="rounded-lg bg-gradient-to-r from-purple-600 to-pink-600 px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {savingWorld ? 'Saving…' : 'Save World'}
              </button>
            </div>
          </form>
        </div>
      )}
      <DreamLifeModal
        open={lifeOpen}
        companionName={activeCompanion?.companionName || 'Companion'}
        onClose={() => setLifeOpen(false)}
        onToast={onToast}
      />
    </>
  );
}
