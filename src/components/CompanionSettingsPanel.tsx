import { useRef, useState } from 'react';
import {
  ArrowLeft,
  Brain,
  Check,
  Heart,
  ImagePlus,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { applyVoiceTuning, claimAudioPlayback, releaseAudioPlayback } from '../lib/audio-manager.ts';
import { authFetch } from '../lib/firebase.ts';
import type {
  CompanionAvatarItem,
  CompanionCharacterMemory,
  CompanionFamilyMember,
  CompanionFamilyRelation,
  CompanionPersonalityMeta,
  CompanionPersonalitySettings,
  CompanionPresetAvatar,
  CompanionProfile,
  CompanionVoiceMeta,
  CompanionVoiceMode,
  CompanionVoiceSettings,
  CompanionVoiceTone,
  MemoryItem,
} from '../types.ts';
import { CompanionAvatar } from './CompanionAvatar.tsx';
import { usePrivateMediaUrl } from './CompanionMediaMessage.tsx';

interface CompanionSettingsPanelProps {
  profile: CompanionProfile;
  personalities: CompanionPersonalityMeta[];
  voices: CompanionVoiceMeta[];
  presetAvatars: CompanionPresetAvatar[];
  avatarHistory: CompanionAvatarItem[];
  familyMembers: CompanionFamilyMember[];
  characterMemories: CompanionCharacterMemory[];
  imageProvider: { available: boolean; provider: string; note: string };
  memories: MemoryItem[];
  voiceSettings: CompanionVoiceSettings;
  personalitySettings: CompanionPersonalitySettings;
  embedded?: boolean;
  onBack: () => void;
  onProfileUpdated: (
    profile: CompanionProfile,
    avatarHistory?: CompanionAvatarItem[],
    familyMembers?: CompanionFamilyMember[],
    characterMemories?: CompanionCharacterMemory[]
  ) => void;
  onVoiceSettingsUpdated: (settings: CompanionVoiceSettings) => void;
  onPersonalitySettingsUpdated: (settings: CompanionPersonalitySettings) => void;
  onMemoriesRefresh: () => void;
  onConversationsCleared: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

const USER_MEMORY_CATEGORIES: Array<{ id: MemoryItem['category']; label: string }> = [
  { id: 'nickname', label: 'My Nickname' },
  { id: 'hobby', label: 'My Hobby' },
  { id: 'song', label: 'Favorite Song' },
  { id: 'poetry', label: 'Favorite Poetry' },
  { id: 'date', label: 'Important Date' },
  { id: 'language', label: 'Language' },
  { id: 'preference', label: 'Preference' },
  { id: 'personal', label: 'About Me' },
];

const CHAR_MEMORY_CATEGORIES: Array<{ id: CompanionCharacterMemory['category']; label: string }> = [
  { id: 'family', label: 'Family' },
  { id: 'hobby', label: 'Hobby' },
  { id: 'favorite', label: 'Favorite' },
  { id: 'story', label: 'Story' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'date', label: 'Date' },
];

function FamilyRefThumb({ url, name }: { url?: string | null; name: string }) {
  const { blobUrl } = usePrivateMediaUrl(url);
  if (!url || !blobUrl) {
    return (
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#141419] text-sm font-semibold text-[#F472B6]">
        {name.slice(0, 1).toUpperCase()}
      </div>
    );
  }
  return <img src={blobUrl} alt={name} className="h-12 w-12 shrink-0 rounded-xl object-cover" />;
}

export function CompanionSettingsPanel({
  profile,
  personalities,
  voices,
  presetAvatars,
  avatarHistory,
  familyMembers,
  characterMemories,
  imageProvider,
  memories,
  voiceSettings,
  personalitySettings,
  embedded = false,
  onBack,
  onProfileUpdated,
  onVoiceSettingsUpdated,
  onPersonalitySettingsUpdated,
  onMemoriesRefresh,
  onConversationsCleared,
  onToast,
}: CompanionSettingsPanelProps) {
  const [tab, setTab] = useState<'profile' | 'family' | 'avatar' | 'voice' | 'memory'>('profile');
  const [draft, setDraft] = useState<CompanionProfile>(profile);
  const [voiceDraft, setVoiceDraft] = useState<CompanionVoiceSettings>(voiceSettings);
  const [personalityDraft, setPersonalityDraft] = useState<CompanionPersonalitySettings>(personalitySettings);
  const [saving, setSaving] = useState(false);

  // Family form
  const [newFamRelation, setNewFamRelation] = useState<CompanionFamilyRelation>('sister');
  const [newFamName, setNewFamName] = useState('');
  const [newFamAge, setNewFamAge] = useState('');
  const [newFamDesc, setNewFamDesc] = useState('');
  const [newFamLook, setNewFamLook] = useState('');
  const [addingFam, setAddingFam] = useState(false);

  // Avatar state
  const [uploading, setUploading] = useState(false);
  const [genPrompt, setGenPrompt] = useState('Soft pink silk saree smiling warmly in golden evening light');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Voice preview state
  const [testingVoiceId, setTestingVoiceId] = useState<string | null>(null);
  const testAudioRef = useRef<HTMLAudioElement | null>(null);

  const saveVoicePrefs = async (patch: Partial<CompanionVoiceSettings>) => {
    const next = { ...voiceDraft, ...patch };
    setVoiceDraft(next);
    onVoiceSettingsUpdated(next);
    try {
      const res = await authFetch('/api/companion/preferences', {
        method: 'PUT',
        body: JSON.stringify({
          voiceSpeed: String(next.voiceSpeed),
          voicePitch: String(next.voicePitch),
          voiceLanguage: next.voiceLanguage,
          voiceMode: next.voiceMode,
          autoVoiceReply: String(next.autoVoiceReply),
          voiceTone: next.voiceTone,
        }),
      });
      if (!res.ok) throw new Error('Save failed');
    } catch {
      onToast('Could not save voice settings.', 'error');
    }
  };

  const savePersonalityPrefs = async (patch: Partial<CompanionPersonalitySettings>) => {
    const next = { ...personalityDraft, ...patch };
    setPersonalityDraft(next);
    onPersonalitySettingsUpdated(next);
    try {
      const res = await authFetch('/api/companion/preferences', {
        method: 'PUT',
        body: JSON.stringify({
          personalityRomance: String(next.romance),
          personalityPlayfulness: String(next.playfulness),
          personalityCaring: String(next.caring),
          personalityHumor: String(next.humor),
          personalityEmoji: String(next.emoji),
        }),
      });
      if (!res.ok) throw new Error('Save failed');
    } catch {
      onToast('Could not save personality settings.', 'error');
    }
  };

  const toggleNicknameChip = (nick: string) => {
    const current = draft.nicknamePreference
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = current.some((s) => s.toLowerCase() === nick.toLowerCase());
    const nextList = exists
      ? current.filter((s) => s.toLowerCase() !== nick.toLowerCase())
      : [...current, nick];
    setDraft((c) => ({ ...c, nicknamePreference: nextList.join(', ') }));
  };

  // Character memory state
  const [charCat, setCharCat] = useState<CompanionCharacterMemory['category']>('story');
  const [charText, setCharText] = useState('');
  const [savingCharMem, setSavingCharMem] = useState(false);

  // User memory state
  const [memCat, setMemCat] = useState<MemoryItem['category']>('nickname');
  const [memText, setMemText] = useState('');
  const [savingMem, setSavingMem] = useState(false);
  const [editingMemId, setEditingMemId] = useState<number | null>(null);
  const [editingMemText, setEditingMemText] = useState('');

  // Danger zone confirm state
  const [confirmClearChats, setConfirmClearChats] = useState(false);
  const [confirmClearMedia, setConfirmClearMedia] = useState(false);

  const saveProfile = async (patch: Partial<CompanionProfile>) => {
    setSaving(true);
    try {
      const res = await authFetch('/api/companion/profile', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save companion settings.');
      setDraft(data.profile);
      onProfileUpdated(data.profile, data.avatarHistory);
      onToast('Companion settings saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetNila = async () => {
    setSaving(true);
    try {
      const res = await authFetch('/api/companion/reset-nila', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Reset failed.');
      setDraft(data.profile);
      onProfileUpdated(data.profile, undefined, data.familyMembers, data.characterMemories);
      onToast('Character profile restored to Nila (23, Coimbatore).');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not reset.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFamName.trim()) return;
    setAddingFam(true);
    try {
      const res = await authFetch('/api/companion/family', {
        method: 'POST',
        body: JSON.stringify({
          relation: newFamRelation,
          name: newFamName.trim(),
          age: newFamAge ? Number(newFamAge) : null,
          description: newFamDesc.trim(),
          appearanceNotes: newFamLook.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not add family member.');
      onProfileUpdated(draft, undefined, data.familyMembers);
      setNewFamName('');
      setNewFamAge('');
      setNewFamDesc('');
      setNewFamLook('');
      onToast('Fictional family profile added.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Add failed.', 'error');
    } finally {
      setAddingFam(false);
    }
  };

  const handleDeleteFamily = async (id: number) => {
    try {
      const res = await authFetch(`/api/companion/family/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (res.ok) {
        onProfileUpdated(draft, undefined, data.familyMembers);
        onToast('Family member removed.');
      }
    } catch {
      onToast('Could not remove family member.', 'error');
    }
  };

  const handleUploadFamilyRef = async (member: CompanionFamilyMember, file: File) => {
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('category', 'family_photos');
      form.append('title', `${member.name} (${member.relation}) reference`);
      form.append('isReference', 'true');
      form.append('referenceRole', member.relation);
      form.append('familyMemberId', String(member.id));
      const res = await authFetch('/api/companion/gallery/upload', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      const nextProf = await authFetch('/api/companion/profile');
      const pData = await nextProf.json();
      if (nextProf.ok) onProfileUpdated(draft, undefined, pData.familyMembers);
      onToast(`Saved reference photo for ${member.name}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reference upload failed.', 'error');
    }
  };

  const handleUploadAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      onToast('Please choose a PNG, JPEG, or WebP image.', 'error');
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append('avatar', file);
      const res = await authFetch('/api/companion/avatar/upload', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      const nextProfile = { ...draft, avatarUrl: data.avatar.avatarUrl };
      setDraft(nextProfile);
      onProfileUpdated(nextProfile, data.avatarHistory);
      onToast('Custom avatar uploaded.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Avatar upload failed.', 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleGenerateAvatar = async () => {
    if (!genPrompt.trim()) return;
    setGenerating(true);
    setGenError(null);
    try {
      const res = await authFetch('/api/companion/avatar/generate', {
        method: 'POST',
        body: JSON.stringify({ prompt: genPrompt.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setGenError(data.message || data.error || 'Image generation is currently unavailable.');
        return;
      }
      const nextProfile = { ...draft, avatarUrl: data.avatar.avatarUrl };
      setDraft(nextProfile);
      onProfileUpdated(nextProfile, data.avatarHistory);
      onToast('Generated new companion avatar.');
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Avatar generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDeleteAvatar = async (id: number) => {
    try {
      const res = await authFetch(`/api/companion/avatars/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      setDraft(data.profile);
      onProfileUpdated(data.profile, data.avatarHistory);
      onToast('Avatar removed.');
    } catch {
      onToast('Could not delete avatar.', 'error');
    }
  };

  const stopTestVoice = () => {
    testAudioRef.current?.pause();
    testAudioRef.current = null;
    releaseAudioPlayback('companion-voice-test');
    setTestingVoiceId(null);
  };

  const handleTestVoice = async (voice: CompanionVoiceMeta) => {
    if (testingVoiceId === voice.id) {
      stopTestVoice();
      return;
    }
    stopTestVoice();
    setTestingVoiceId(voice.id);
    try {
      const lang =
        voiceDraft.voiceLanguage === 'ta-IN'
          ? 'ta-IN'
          : voiceDraft.voiceLanguage === 'en-US'
            ? 'en-US'
            : draft.preferredLanguage === 'ta'
              ? 'ta-IN'
              : 'en-US';
      const sampleText =
        lang === 'ta-IN'
          ? `வணக்கம் கண்ணா, நான் ${draft.companionName}. உங்கிட்ட பேச ரொம்ப சந்தோஷமா இருக்கு!`
          : `Hey da, it's ${draft.companionName}! So happy to talk with you today.`;
      const res = await authFetch('/api/voice/speak', {
        method: 'POST',
        body: JSON.stringify({
          text: sampleText,
          voice: voice.id,
          language: lang,
          tone: voiceDraft.voiceTone,
          speed: voiceDraft.voiceSpeed,
          pitch: voiceDraft.voicePitch,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Voice test failed.');
      const audio = new Audio(`data:${data.mimeType};base64,${data.audioBase64}`);
      testAudioRef.current = audio;
      applyVoiceTuning(audio, voiceDraft.voiceSpeed, voiceDraft.voicePitch);
      claimAudioPlayback('companion-voice-test', () => {
        audio.pause();
        setTestingVoiceId(null);
      });
      audio.onended = () => {
        releaseAudioPlayback('companion-voice-test');
        setTestingVoiceId(null);
      };
      audio.onerror = () => {
        releaseAudioPlayback('companion-voice-test');
        setTestingVoiceId(null);
      };
      await audio.play();
    } catch (err) {
      releaseAudioPlayback('companion-voice-test');
      setTestingVoiceId(null);
      onToast(err instanceof Error ? err.message : 'Voice preview failed.', 'error');
    }
  };

  const handleAddCharMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!charText.trim()) return;
    setSavingCharMem(true);
    try {
      const res = await authFetch('/api/companion/character-memories', {
        method: 'POST',
        body: JSON.stringify({ category: charCat, content: charText.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save.');
      setCharText('');
      onProfileUpdated(draft, undefined, undefined, data.characterMemories);
      onToast('Saved fictional character detail.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSavingCharMem(false);
    }
  };

  const handleDeleteCharMemory = async (id: number) => {
    const res = await authFetch(`/api/companion/character-memories/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (res.ok) onProfileUpdated(draft, undefined, undefined, data.characterMemories);
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memText.trim()) return;
    setSavingMem(true);
    try {
      const res = await authFetch('/api/memories', {
        method: 'POST',
        body: JSON.stringify({ category: memCat, content: memText.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save memory.');
      setMemText('');
      onMemoriesRefresh();
      onToast('Personal memory saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Memory save failed.', 'error');
    } finally {
      setSavingMem(false);
    }
  };

  const handleSaveMemoryEdit = async (id: number) => {
    if (!editingMemText.trim()) return;
    const res = await authFetch(`/api/memories/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ content: editingMemText.trim() }),
    });
    if (res.ok) {
      setEditingMemId(null);
      onMemoriesRefresh();
      onToast('Memory updated.');
    }
  };

  const handleDeleteMemory = async (id: number) => {
    const res = await authFetch(`/api/memories/${id}`, { method: 'DELETE' });
    if (res.ok) {
      onMemoriesRefresh();
      onToast('Memory deleted.');
    }
  };

  const handleClearConversations = async () => {
    const res = await authFetch('/api/companion/conversations/all', { method: 'DELETE' });
    if (res.ok) {
      setConfirmClearChats(false);
      onConversationsCleared();
      onToast('All Companion conversations deleted.');
    }
  };

  const handleClearGeneratedMedia = async () => {
    const res = await authFetch('/api/companion/gallery/generated/all', { method: 'DELETE' });
    const data = await res.json();
    if (res.ok) {
      setConfirmClearMedia(false);
      onToast(`Removed ${data.deletedCount ?? 0} generated/fetched gallery item(s).`);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#141419] text-white">
      {/* Top Save Bar */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#1a1821] px-4 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          {!embedded && (
            <button
              type="button"
              onClick={onBack}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A1A1AA] hover:bg-white/10 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <CompanionAvatar avatarUrl={draft.avatarUrl} name={draft.companionName} size="sm" />
          <div className="min-w-0">
            <h2 className="truncate font-display text-sm font-semibold text-white">
              {draft.companionName} · Age {draft.characterAge}
            </h2>
            <p className="truncate text-[11px] text-[#A1A1AA]">
              {draft.hometown} · Private to your account
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={handleResetNila}
            className="hidden sm:flex items-center gap-1 rounded-lg bg-[#29262F] px-2.5 py-1.5 text-xs text-[#A1A1AA] hover:text-white"
            title="Restore default Nila profile"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset to Nila</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() =>
              saveProfile({
                companionName: draft.companionName,
                characterAge: draft.characterAge,
                gender: draft.gender,
                birthday: draft.birthday,
                hometown: draft.hometown,
                familyBackground: draft.familyBackground,
                fictionalBiography: draft.fictionalBiography,
                hobbies: draft.hobbies,
                favoriteThings: draft.favoriteThings,
                nicknamePreference: draft.nicknamePreference,
                appearanceDescription: draft.appearanceDescription,
                personalityType: draft.personalityType,
                avatarUrl: draft.avatarUrl,
                preferredLanguage: draft.preferredLanguage,
                voiceId: draft.voiceId,
                conversationStyle: draft.conversationStyle,
                romanticStyle: draft.romanticStyle,
                playfulnessLevel: draft.playfulnessLevel,
                humorLevel: draft.humorLevel,
                emojiLevel: draft.emojiLevel,
                responseLength: draft.responseLength,
                customInstructions: draft.customInstructions,
                memoryEnabled: draft.memoryEnabled,
                autoPlayVoice: draft.autoPlayVoice,
                matureModeEnabled: draft.matureModeEnabled,
                ageVerified: draft.ageVerified,
                galleryPrivate: draft.galleryPrivate,
              })
            }
            className="flex items-center gap-1.5 rounded-lg bg-[#DB2777] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            <span>{saving ? 'Saving…' : 'Save'}</span>
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-white/10 px-4 pt-1">
        {(
          [
            { id: 'profile', label: 'Character & Style' },
            { id: 'family', label: 'Family & Refs' },
            { id: 'avatar', label: 'Avatar' },
            { id: 'voice', label: 'Voice' },
            { id: 'memory', label: 'Memory & 18+ Privacy' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === t.id
                ? 'border-[#F472B6] text-[#F472B6]'
                : 'border-transparent text-[#A1A1AA] hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="mx-auto max-w-3xl space-y-5">
          {/* CHARACTER & STYLE */}
          {tab === 'profile' && (
            <>
              <section className="rounded-2xl border border-white/10 bg-[#29262F] p-5 space-y-4">
                <h3 className="font-display text-xs font-semibold uppercase tracking-wide text-[#F472B6]">
                  Fictional Character Identity
                </h3>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">Character Name</label>
                    <input
                      value={draft.companionName}
                      onChange={(e) => setDraft((c) => ({ ...c, companionName: e.target.value }))}
                      className="w-full rounded-lg bg-[#141419] px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">Age (18+ adult)</label>
                    <input
                      type="number"
                      min={18}
                      max={80}
                      value={draft.characterAge}
                      onChange={(e) =>
                        setDraft((c) => ({ ...c, characterAge: Math.max(18, Number(e.target.value) || 18) }))
                      }
                      className="w-full rounded-lg bg-[#141419] px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">Birthday</label>
                    <input
                      value={draft.birthday}
                      onChange={(e) => setDraft((c) => ({ ...c, birthday: e.target.value }))}
                      className="w-full rounded-lg bg-[#141419] px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">Gender</label>
                    <input
                      value={draft.gender}
                      onChange={(e) => setDraft((c) => ({ ...c, gender: e.target.value }))}
                      className="w-full rounded-lg bg-[#141419] px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">Hometown</label>
                    <input
                      value={draft.hometown}
                      onChange={(e) => setDraft((c) => ({ ...c, hometown: e.target.value }))}
                      className="w-full rounded-lg bg-[#141419] px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">Nicknames</label>
                    <input
                      value={draft.nicknamePreference}
                      onChange={(e) => setDraft((c) => ({ ...c, nicknamePreference: e.target.value }))}
                      placeholder="chellam, kutty, thangam"
                      className="w-full rounded-lg bg-[#141419] px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[#A1A1AA] mr-1">Quick nicknames:</span>
                  {['chellam', 'kutty', 'thangam', 'mama', 'purusha', 'uyire', 'da', 'kanna'].map((nick) => {
                    const active = draft.nicknamePreference
                      .split(',')
                      .map((s) => s.trim().toLowerCase())
                      .includes(nick);
                    return (
                      <button
                        key={nick}
                        type="button"
                        onClick={() => toggleNicknameChip(nick)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          active
                            ? 'bg-[#DB2777]/25 text-[#F472B6] border border-[#F472B6]/40'
                            : 'bg-[#141419] text-[#A1A1AA] border border-white/10 hover:text-white'
                        }`}
                      >
                        {nick}
                      </button>
                    );
                  })}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">Hobbies</label>
                    <input
                      value={draft.hobbies}
                      onChange={(e) => setDraft((c) => ({ ...c, hobbies: e.target.value }))}
                      className="w-full rounded-lg bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">Favorite Things</label>
                    <input
                      value={draft.favoriteThings}
                      onChange={(e) => setDraft((c) => ({ ...c, favoriteThings: e.target.value }))}
                      className="w-full rounded-lg bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-[#A1A1AA]">Fictional Biography</label>
                  <textarea
                    rows={2}
                    value={draft.fictionalBiography}
                    onChange={(e) => setDraft((c) => ({ ...c, fictionalBiography: e.target.value }))}
                    className="w-full rounded-lg bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs text-[#A1A1AA]">
                    Consistent Visual Appearance Description (used for generated images)
                  </label>
                  <textarea
                    rows={2}
                    value={draft.appearanceDescription}
                    onChange={(e) => setDraft((c) => ({ ...c, appearanceDescription: e.target.value }))}
                    className="w-full rounded-lg bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                  />
                </div>
              </section>

              <section className="rounded-2xl border border-white/10 bg-[#29262F] p-5 space-y-4">
                <h3 className="font-display text-xs font-semibold uppercase tracking-wide text-[#F472B6]">
                  Personality &amp; Conversation Style
                </h3>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {personalities.map((p) => {
                    const active = draft.personalityType === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setDraft((c) => ({ ...c, personalityType: p.id, conversationStyle: p.defaultStyle }))
                        }
                        className={`rounded-xl border p-3 text-left transition-colors ${
                          active
                            ? 'border-[#F472B6] bg-[#F472B6]/10'
                            : 'border-white/10 bg-[#141419] hover:bg-white/5'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                            {p.isRomantic && <Heart className="h-3.5 w-3.5 text-[#F472B6]" />}
                            {p.label}
                          </span>
                          {active && <Check className="h-3.5 w-3.5 text-[#F472B6]" />}
                        </div>
                        <p className="mt-1 text-[11px] text-[#A1A1AA]">{p.description}</p>
                      </button>
                    );
                  })}
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">Language</label>
                    <select
                      value={draft.preferredLanguage}
                      onChange={(e) =>
                        setDraft((c) => ({
                          ...c,
                          preferredLanguage: e.target.value as CompanionProfile['preferredLanguage'],
                        }))
                      }
                      className="w-full rounded-lg bg-[#141419] px-2.5 py-2 text-xs text-white"
                    >
                      <option value="tanglish">Tanglish</option>
                      <option value="ta">Tamil (தமிழ்)</option>
                      <option value="en">English</option>
                      <option value="auto">Auto-detect</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">Romantic Style</label>
                    <select
                      value={draft.romanticStyle}
                      onChange={(e) =>
                        setDraft((c) => ({
                          ...c,
                          romanticStyle: e.target.value as CompanionProfile['romanticStyle'],
                        }))
                      }
                      className="w-full rounded-lg bg-[#141419] px-2.5 py-2 text-xs text-white"
                    >
                      <option value="sweet_caring">Sweet &amp; Caring</option>
                      <option value="playful_flirty">Playful &amp; Flirty</option>
                      <option value="poetic_soulful">Poetic &amp; Soulful</option>
                      <option value="mature_romantic" disabled={!draft.matureModeEnabled || !draft.ageVerified}>
                        Mature Romantic (18+)
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">Playfulness</label>
                    <select
                      value={draft.playfulnessLevel}
                      onChange={(e) => {
                        const val = e.target.value as CompanionProfile['playfulnessLevel'];
                        const pct = val === 'high' ? 85 : val === 'medium' ? 60 : 25;
                        setDraft((c) => ({
                          ...c,
                          playfulnessLevel: val,
                          humorLevel: val,
                        }));
                        void savePersonalityPrefs({ playfulness: pct, humor: pct });
                      }}
                      className="w-full rounded-lg bg-[#141419] px-2.5 py-2 text-xs text-white"
                    >
                      <option value="high">High (Playful &amp; witty)</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low (Calm)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">Emoji Frequency</label>
                    <select
                      value={draft.emojiLevel}
                      onChange={(e) => {
                        const val = e.target.value as CompanionProfile['emojiLevel'];
                        const pct = val === 'high' ? 85 : val === 'medium' ? 60 : val === 'low' ? 25 : 0;
                        setDraft((c) => ({ ...c, emojiLevel: val }));
                        void savePersonalityPrefs({ emoji: pct });
                      }}
                      className="w-full rounded-lg bg-[#141419] px-2.5 py-2 text-xs text-white"
                    >
                      <option value="none">None</option>
                      <option value="low">Low</option>
                      <option value="medium">Natural</option>
                      <option value="high">Expressive</option>
                    </select>
                  </div>
                </div>

                {/* Fine-grained Personality Sliders (stored in companion_preferences) */}
                <div className="rounded-xl border border-white/10 bg-[#141419] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">Personality Mix</span>
                    <span className="text-[10px] text-[#A1A1AA]">Auto-saved &amp; applied on every reply</span>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(
                      [
                        { key: 'romance', label: 'Romance', low: 'Subtle', high: 'Deeply romantic' },
                        { key: 'playfulness', label: 'Playfulness', low: 'Calm', high: 'Cheeky & flirty' },
                        { key: 'caring', label: 'Caring & Comfort', low: 'Easygoing', high: 'Deeply caring' },
                        { key: 'humor', label: 'Humor & Teasing', low: 'Gentle', high: 'Witty & funny' },
                        { key: 'emoji', label: 'Emoji Usage', low: 'None / minimal', high: 'Expressive' },
                      ] as const
                    ).map((item) => (
                      <label key={item.key} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[#E4E4E7]">{item.label}</span>
                          <span className="font-medium text-[#F472B6] tabular-nums">
                            {personalityDraft[item.key]}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={personalityDraft[item.key]}
                          onChange={(e) =>
                            setPersonalityDraft((c) => ({ ...c, [item.key]: Number(e.target.value) }))
                          }
                          onMouseUp={(e) =>
                            savePersonalityPrefs({ [item.key]: Number((e.target as HTMLInputElement).value) })
                          }
                          onTouchEnd={(e) =>
                            savePersonalityPrefs({ [item.key]: Number((e.target as HTMLInputElement).value) })
                          }
                          onKeyUp={(e) =>
                            savePersonalityPrefs({ [item.key]: Number((e.target as HTMLInputElement).value) })
                          }
                          className="w-full accent-[#DB2777]"
                        />
                        <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                          <span>{item.low}</span>
                          <span>{item.high}</span>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-[#A1A1AA]">Custom Instructions (optional)</label>
                  <textarea
                    rows={2}
                    value={draft.customInstructions}
                    onChange={(e) => setDraft((c) => ({ ...c, customInstructions: e.target.value }))}
                    placeholder="e.g., Always greet warmly in Tanglish and share Ilaiyaraaja song vibes."
                    className="w-full rounded-lg bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                  />
                </div>
              </section>
            </>
          )}

          {/* FAMILY & VISUAL REFERENCES */}
          {tab === 'family' && (
            <div className="space-y-4">
              <section className="rounded-2xl border border-white/10 bg-[#29262F] p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-[#F472B6]" />
                  <h3 className="text-sm font-semibold text-white">Fictional Family &amp; Home Profiles</h3>
                </div>
                <p className="text-xs text-[#A1A1AA]">
                  These fictional profiles keep {draft.companionName}&apos;s stories consistent whenever you ask about her amma, appa, thambi, or home — and let you upload reference photos for future consistent image generation.
                </p>

                <div className="space-y-2.5">
                  {familyMembers.map((m) => (
                    <div
                      key={m.id}
                      className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#141419] p-3.5 sm:flex-row sm:items-start"
                    >
                      <FamilyRefThumb url={m.referenceUrl} name={m.name} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-white">{m.name}</span>
                          <span className="rounded-full bg-[#F472B6]/15 px-2 py-0.5 text-[10px] capitalize text-[#F472B6]">
                            {m.relation}{m.age ? ` · ${m.age}` : ''}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#A1A1AA]">{m.description}</p>
                        {m.appearanceNotes && (
                          <p className="mt-1 text-[11px] text-white/60">Look: {m.appearanceNotes}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <label className="cursor-pointer rounded-lg bg-[#29262F] px-2.5 py-1.5 text-[11px] text-white hover:bg-[#DB2777]">
                          Ref Photo
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleUploadFamilyRef(m, f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => handleDeleteFamily(m.id)}
                          className="rounded-lg p-1.5 text-[#A1A1AA] hover:text-red-400"
                          title="Remove"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <form onSubmit={handleAddFamily} className="rounded-2xl border border-white/10 bg-[#29262F] p-5 space-y-3">
                <h4 className="text-xs font-semibold text-white">Add Family Member / Friend / Place</h4>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <select
                    value={newFamRelation}
                    onChange={(e) => setNewFamRelation(e.target.value as CompanionFamilyRelation)}
                    className="rounded-lg bg-[#141419] px-3 py-2 text-xs text-white"
                  >
                    <option value="sister">Sister</option>
                    <option value="grandparent">Grandparent</option>
                    <option value="friend">Best Friend</option>
                    <option value="brother">Brother</option>
                    <option value="mother">Mother</option>
                    <option value="father">Father</option>
                    <option value="home">Home / Garden</option>
                  </select>
                  <input
                    value={newFamName}
                    onChange={(e) => setNewFamName(e.target.value)}
                    placeholder="Name (e.g., Priya)"
                    className="rounded-lg bg-[#141419] px-3 py-2 text-xs text-white"
                  />
                  <input
                    type="number"
                    value={newFamAge}
                    onChange={(e) => setNewFamAge(e.target.value)}
                    placeholder="Age (optional)"
                    className="rounded-lg bg-[#141419] px-3 py-2 text-xs text-white"
                  />
                </div>
                <input
                  value={newFamDesc}
                  onChange={(e) => setNewFamDesc(e.target.value)}
                  placeholder="Short personality / story description…"
                  className="w-full rounded-lg bg-[#141419] px-3 py-2 text-xs text-white"
                />
                <input
                  value={newFamLook}
                  onChange={(e) => setNewFamLook(e.target.value)}
                  placeholder="Appearance notes for consistent photos…"
                  className="w-full rounded-lg bg-[#141419] px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={addingFam || !newFamName.trim()}
                  className="flex items-center gap-1.5 rounded-lg bg-[#DB2777] px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Profile</span>
                </button>
              </form>
            </div>
          )}

          {/* AVATAR */}
          {tab === 'avatar' && (
            <div className="space-y-5">
              <section className="flex flex-col items-center gap-4 rounded-2xl border border-white/10 bg-[#29262F] p-5 sm:flex-row">
                <CompanionAvatar avatarUrl={draft.avatarUrl} name={draft.companionName} size="xl" />
                <div className="flex-1 text-center sm:text-left">
                  <h3 className="text-base font-semibold text-white">{draft.companionName}</h3>
                  <p className="mt-1 text-xs text-[#A1A1AA]">
                    Upload a custom PNG/JPEG/WebP avatar (max 3 MB) or pick a built-in icon.
                  </p>
                  <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleUploadAvatar} />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileRef.current?.click()}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#DB2777] px-3.5 py-1.5 text-xs font-medium text-white"
                  >
                    {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                    <span>Upload Avatar</span>
                  </button>
                </div>
              </section>

              <section className="rounded-2xl border border-white/10 bg-[#29262F] p-5">
                <h4 className="mb-3 text-xs font-semibold text-[#A1A1AA]">Built-in Icons</h4>
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                  {presetAvatars.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setDraft((c) => ({ ...c, avatarUrl: preset.id }));
                        saveProfile({ avatarUrl: preset.id });
                      }}
                      className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5 ${
                        draft.avatarUrl === preset.id ? 'border-[#F472B6] bg-[#F472B6]/10' : 'border-white/10'
                      }`}
                    >
                      <CompanionAvatar avatarUrl={preset.id} name={preset.label} size="md" />
                      <span className="text-[11px] text-[#A1A1AA]">{preset.label}</span>
                    </button>
                  ))}
                </div>
              </section>

              <section className="rounded-2xl border border-white/10 bg-[#29262F] p-5 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-semibold text-white">
                    <Sparkles className="h-3.5 w-3.5 text-[#F472B6]" />
                    <span>Generate Fictional Avatar</span>
                  </span>
                  <span className={imageProvider.available ? 'text-emerald-400' : 'text-amber-300'}>
                    {imageProvider.available ? 'Active' : 'Requires image provider'}
                  </span>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    value={genPrompt}
                    onChange={(e) => setGenPrompt(e.target.value)}
                    className="flex-1 rounded-lg bg-[#141419] px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={generating}
                    onClick={handleGenerateAvatar}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#141419] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/10"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>{generating ? 'Generating…' : 'Generate'}</span>
                  </button>
                </div>
                {genError && <p className="text-xs text-amber-300">{genError}</p>}
              </section>

              {avatarHistory.length > 0 && (
                <section className="rounded-2xl border border-white/10 bg-[#29262F] p-5">
                  <h4 className="mb-3 text-xs font-semibold text-[#A1A1AA]">Avatar History</h4>
                  <div className="flex flex-wrap gap-3">
                    {avatarHistory.map((item) => (
                      <div key={item.id} className="group relative flex flex-col items-center gap-1 rounded-xl border border-white/10 p-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDraft((c) => ({ ...c, avatarUrl: item.avatarUrl }));
                            saveProfile({ avatarUrl: item.avatarUrl });
                          }}
                        >
                          <CompanionAvatar avatarUrl={item.avatarUrl} name={item.source} size="lg" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAvatar(item.id)}
                          className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#141419] text-[#A1A1AA] hover:text-red-400"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* VOICE */}
          {tab === 'voice' && (
            <div className="space-y-4">
              {/* Conversation Voice Mode */}
              <section className="rounded-2xl border border-white/10 bg-[#29262F] p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-white">Conversation Voice Mode</h3>
                  <p className="text-xs text-[#A1A1AA]">
                    Choose how {draft.companionName} replies during normal chats.
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'text_and_voice', label: 'Text & Voice' },
                      { id: 'voice_only', label: 'Voice Only' },
                      { id: 'text_only', label: 'Text Only' },
                    ] as Array<{ id: CompanionVoiceMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => saveVoicePrefs({ voiceMode: m.id, autoVoiceReply: m.id === 'voice_only' ? true : voiceDraft.autoVoiceReply })}
                      className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                        voiceDraft.voiceMode === m.id
                          ? 'border-[#F472B6] bg-[#F472B6]/15 text-[#F472B6]'
                          : 'border-white/10 bg-[#141419] text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="flex items-center justify-between gap-3 rounded-xl bg-[#141419] p-3 text-xs text-white cursor-pointer">
                    <div>
                      <p className="font-medium">Automatic voice replies</p>
                      <p className="text-[10px] text-[#A1A1AA]">Generate audio for every reply</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={voiceDraft.autoVoiceReply}
                      onChange={(e) => saveVoicePrefs({ autoVoiceReply: e.target.checked })}
                      className="h-4 w-4 accent-[#DB2777]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 rounded-xl bg-[#141419] p-3 text-xs text-white cursor-pointer">
                    <div>
                      <p className="font-medium">Auto-play voice notes</p>
                      <p className="text-[10px] text-[#A1A1AA]">Play automatically when received</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={draft.autoPlayVoice}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setDraft((c) => ({ ...c, autoPlayVoice: next }));
                        saveProfile({ autoPlayVoice: next });
                      }}
                      className="h-4 w-4 accent-[#DB2777]"
                    />
                  </label>
                </div>
              </section>

              {/* Voice Tuning: Language, Tone, Speed & Pitch */}
              <section className="rounded-2xl border border-white/10 bg-[#29262F] p-5 space-y-4">
                <h3 className="text-sm font-semibold text-white">Voice Tone, Speed &amp; Pitch</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1.5 text-xs">
                    <span className="text-[#A1A1AA]">Voice language</span>
                    <select
                      value={voiceDraft.voiceLanguage}
                      onChange={(e) =>
                        saveVoicePrefs({
                          voiceLanguage: e.target.value as CompanionVoiceSettings['voiceLanguage'],
                        })
                      }
                      className="w-full rounded-xl bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    >
                      <option value="auto">Auto (Match Tanglish / தமிழ் / EN)</option>
                      <option value="ta-IN">தமிழ் (Tamil)</option>
                      <option value="en-US">English (Soft Indian / Neutral)</option>
                    </select>
                  </label>
                  <label className="space-y-1.5 text-xs">
                    <span className="text-[#A1A1AA]">Speaking style</span>
                    <select
                      value={voiceDraft.voiceTone}
                      onChange={(e) =>
                        saveVoicePrefs({
                          voiceTone: e.target.value as CompanionVoiceTone,
                        })
                      }
                      className="w-full rounded-xl bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    >
                      <option value="cute_sweet">Cute &amp; Sweet</option>
                      <option value="warm_romantic">Warm &amp; Romantic</option>
                      <option value="playful_smiling">Playful &amp; Smiling</option>
                      <option value="soft_gentle">Soft &amp; Gentle</option>
                    </select>
                  </label>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[#A1A1AA]">Speaking speed</span>
                      <span className="font-medium text-[#F472B6] tabular-nums">{voiceDraft.voiceSpeed.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.75}
                      max={1.35}
                      step={0.05}
                      value={voiceDraft.voiceSpeed}
                      onChange={(e) => setVoiceDraft((c) => ({ ...c, voiceSpeed: Number(e.target.value) }))}
                      onMouseUp={(e) => saveVoicePrefs({ voiceSpeed: Number((e.target as HTMLInputElement).value) })}
                      onTouchEnd={(e) => saveVoicePrefs({ voiceSpeed: Number((e.target as HTMLInputElement).value) })}
                      className="w-full accent-[#DB2777]"
                    />
                    <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                      <span>Slower</span>
                      <span>Natural</span>
                      <span>Faster</span>
                    </div>
                  </label>
                  <label className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[#A1A1AA]">Voice pitch</span>
                      <span className="font-medium text-[#F472B6] tabular-nums">{voiceDraft.voicePitch.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.85}
                      max={1.25}
                      step={0.02}
                      value={voiceDraft.voicePitch}
                      onChange={(e) => setVoiceDraft((c) => ({ ...c, voicePitch: Number(e.target.value) }))}
                      onMouseUp={(e) => saveVoicePrefs({ voicePitch: Number((e.target as HTMLInputElement).value) })}
                      onTouchEnd={(e) => saveVoicePrefs({ voicePitch: Number((e.target as HTMLInputElement).value) })}
                      className="w-full accent-[#DB2777]"
                    />
                    <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                      <span>Deeper</span>
                      <span>Normal</span>
                      <span>Cuter / Brighter</span>
                    </div>
                  </label>
                </div>
              </section>

              {/* Voice Selection */}
              <section className="rounded-2xl border border-white/10 bg-[#29262F] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-white">Select Companion Voice</h3>
                  <span className="text-[11px] text-[#A1A1AA]">Preview applies speed, pitch &amp; style</span>
                </div>
                <div className="space-y-2">
                  {voices.map((v) => {
                    const selected = draft.voiceId === v.id;
                    const playing = testingVoiceId === v.id;
                    return (
                      <div
                        key={v.id}
                        className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                          selected ? 'border-[#F472B6] bg-[#F472B6]/10' : 'border-white/10 bg-[#141419]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setDraft((c) => ({ ...c, voiceId: v.id }));
                            saveProfile({ voiceId: v.id });
                          }}
                          className="flex flex-1 items-center gap-3 text-left"
                        >
                          <Volume2 className={`h-4 w-4 ${selected ? 'text-[#F472B6]' : 'text-[#A1A1AA]'}`} />
                          <div>
                            <p className="text-sm font-medium text-white">
                              {v.label} <span className="text-xs text-[#F472B6]">· {v.gender}</span>
                            </p>
                            <p className="text-[11px] text-[#A1A1AA]">{v.tone} · {v.languages}</p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTestVoice(v)}
                          className="flex items-center gap-1.5 rounded-lg bg-[#29262F] px-3 py-1.5 text-xs text-white hover:bg-white/10"
                        >
                          {playing ? <Square className="h-3 w-3 fill-current" /> : <Volume2 className="h-3.5 w-3.5" />}
                          <span>{playing ? 'Stop' : 'Preview'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* MEMORY & 18+ PRIVACY */}
          {tab === 'memory' && (
            <div className="space-y-5">
              {/* 18+ Mature Romantic Mode */}
              <section className="rounded-2xl border border-[#F472B6]/25 bg-[#29262F] p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                      <Lock className="h-4 w-4 text-[#F472B6]" />
                      <span>Mature Romantic Mode (18+)</span>
                    </h3>
                    <p className="mt-1 text-xs text-[#A1A1AA]">
                      Disabled by default. Allows mature romantic conversation and tasteful non-explicit glamour imagery within safety boundaries. No ID documents are collected or stored.
                    </p>
                  </div>
                </div>
                <label className="flex items-center gap-2.5 rounded-xl bg-[#141419] p-3 text-xs text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.ageVerified}
                    onChange={(e) => {
                      const verified = e.target.checked;
                      setDraft((c) => ({
                        ...c,
                        ageVerified: verified,
                        matureModeEnabled: verified ? c.matureModeEnabled : false,
                      }));
                      saveProfile({
                        ageVerified: verified,
                        matureModeEnabled: verified ? draft.matureModeEnabled : false,
                      });
                    }}
                    className="h-4 w-4 accent-[#DB2777]"
                  />
                  <span>I confirm that I am 18 years or older (self-attestation only).</span>
                </label>
                <label className={`flex items-center justify-between gap-3 rounded-xl bg-[#141419] p-3 text-xs ${draft.ageVerified ? 'text-white cursor-pointer' : 'text-[#A1A1AA] opacity-60'}`}>
                  <span>Enable Mature Romantic Mode</span>
                  <input
                    type="checkbox"
                    disabled={!draft.ageVerified}
                    checked={draft.matureModeEnabled}
                    onChange={(e) => {
                      const enabled = e.target.checked;
                      setDraft((c) => ({ ...c, matureModeEnabled: enabled }));
                      saveProfile({ matureModeEnabled: enabled, ageVerified: draft.ageVerified });
                    }}
                    className="h-4 w-4 accent-[#DB2777]"
                  />
                </label>
              </section>

              {/* Fictional Character Memory (Separate) */}
              <section className="rounded-2xl border border-white/10 bg-[#29262F] p-5 space-y-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Heart className="h-4 w-4 text-[#F472B6]" />
                  <span>{draft.companionName}&apos;s Fictional Character Memory</span>
                </h3>
                <p className="text-xs text-[#A1A1AA]">
                  Stored separately from your personal memories so fictional stories never mix with real user info.
                </p>
                <form onSubmit={handleAddCharMemory} className="flex flex-col gap-2 sm:flex-row">
                  <select
                    value={charCat}
                    onChange={(e) => setCharCat(e.target.value as CompanionCharacterMemory['category'])}
                    className="rounded-lg bg-[#141419] px-2.5 py-2 text-xs text-white"
                  >
                    {CHAR_MEMORY_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>{c.label}</option>
                    ))}
                  </select>
                  <input
                    value={charText}
                    onChange={(e) => setCharText(e.target.value)}
                    placeholder="e.g., Adopted a stray puppy named Milo in Coimbatore"
                    className="flex-1 rounded-lg bg-[#141419] px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="submit"
                    disabled={savingCharMem || !charText.trim()}
                    className="rounded-lg bg-[#DB2777] px-3.5 py-2 text-xs font-medium text-white disabled:opacity-40"
                  >
                    Add
                  </button>
                </form>
                <div className="divide-y divide-white/10">
                  {characterMemories.map((cm) => (
                    <div key={cm.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="text-white">{cm.content}</p>
                        <p className="text-[10px] capitalize text-[#A1A1AA]">{cm.category} · fictional</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteCharMemory(cm.id)}
                        className="rounded p-1 text-[#A1A1AA] hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>

              {/* User Personal Memory (Separate) */}
              <section className="rounded-2xl border border-white/10 bg-[#29262F] p-5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                      <Brain className="h-4 w-4 text-[#F472B6]" />
                      <span>Your Personal Memory</span>
                    </h3>
                    <p className="text-xs text-[#A1A1AA]">
                      Your nickname, favorite songs, foods, hobbies, and important dates.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.memoryEnabled}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setDraft((c) => ({ ...c, memoryEnabled: next }));
                      saveProfile({ memoryEnabled: next });
                    }}
                    className="h-4 w-4 accent-[#DB2777]"
                  />
                </div>
                <form onSubmit={handleAddMemory} className="flex flex-col gap-2 sm:flex-row">
                  <select
                    value={memCat}
                    onChange={(e) => setMemCat(e.target.value as MemoryItem['category'])}
                    className="rounded-lg bg-[#141419] px-2.5 py-2 text-xs text-white"
                  >
                    {USER_MEMORY_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>{c.label}</option>
                    ))}
                  </select>
                  <input
                    value={memText}
                    onChange={(e) => setMemText(e.target.value)}
                    placeholder="e.g., My favorite song is Munbe Vaa"
                    className="flex-1 rounded-lg bg-[#141419] px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="submit"
                    disabled={savingMem || !memText.trim()}
                    className="rounded-lg bg-[#DB2777] px-3.5 py-2 text-xs font-medium text-white disabled:opacity-40"
                  >
                    Add
                  </button>
                </form>
                <div className="divide-y divide-white/10">
                  {memories.length === 0 ? (
                    <p className="py-3 text-xs text-[#A1A1AA]">No personal memories saved yet.</p>
                  ) : (
                    memories.map((mem) => (
                      <div key={mem.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                        {editingMemId === mem.id ? (
                          <div className="flex flex-1 items-center gap-2">
                            <input
                              value={editingMemText}
                              onChange={(e) => setEditingMemText(e.target.value)}
                              className="flex-1 rounded-lg bg-[#141419] px-2.5 py-1 text-xs text-white"
                            />
                            <button type="button" onClick={() => handleSaveMemoryEdit(mem.id)} className="text-emerald-400">
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button type="button" onClick={() => setEditingMemId(null)} className="text-[#A1A1AA]">
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="min-w-0">
                              <p className={mem.isActive ? 'text-white' : 'line-through text-[#A1A1AA]'}>{mem.content}</p>
                              <p className="text-[10px] capitalize text-[#A1A1AA]">{mem.category}</p>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMemId(mem.id);
                                  setEditingMemText(mem.content);
                                }}
                                className="rounded p-1 text-[#A1A1AA] hover:text-white"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteMemory(mem.id)}
                                className="rounded p-1 text-[#A1A1AA] hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </section>

              {/* Privacy & Data Cleanup */}
              <section className="rounded-2xl border border-[#F472B6]/20 bg-[#29262F] p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#F472B6]">
                  <ShieldCheck className="h-4 w-4" />
                  <span>Privacy, Disclosure &amp; Data Controls</span>
                </div>
                <p className="text-xs leading-relaxed text-[#A1A1AA]">
                  {draft.companionName} is a fictional AI companion — not a real human partner. All chats and gallery items are private to your authenticated account.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {confirmClearChats ? (
                    <button
                      type="button"
                      onClick={handleClearConversations}
                      className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white"
                    >
                      Confirm Delete All Chats
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearChats(true)}
                      className="rounded-lg bg-[#141419] px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/20"
                    >
                      Delete All Conversations
                    </button>
                  )}

                  {confirmClearMedia ? (
                    <button
                      type="button"
                      onClick={handleClearGeneratedMedia}
                      className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white"
                    >
                      Confirm Clear Generated Images
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearMedia(true)}
                      className="rounded-lg bg-[#141419] px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/20"
                    >
                      Delete Generated Images
                    </button>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
