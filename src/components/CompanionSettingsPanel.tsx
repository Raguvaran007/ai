import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Brain,
  Check,
  Globe,
  Heart,
  ImagePlus,
  Loader2,
  Lock,
  MapPin,
  Navigation,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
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
import { requestCurrentDevicePosition } from '../lib/location.ts';
import type {
  ChatWallpaperSettings,
  CompanionAvatarItem,
  CompanionCharacterMemory,
  CompanionFamilyMember,
  CompanionFamilyRelation,
  CompanionPersonalityMeta,
  CompanionPersonalitySettings,
  CompanionPresetAvatar,
  CompanionProfile,
  CompanionVoiceDuration,
  CompanionVoiceMeta,
  CompanionVoiceMode,
  CompanionVoiceSettings,
  CompanionVoiceTone,
  CompanionWeatherSnapshot,
  LocationSearchResult,
  MemoryItem,
  VoiceEngineMode,
  VoicePersonalityPreset,
} from '../types.ts';
import { CompanionAvatar } from './CompanionAvatar.tsx';
import { usePrivateMediaUrl } from './CompanionMediaMessage.tsx';
import { CompanionWeatherCard } from './CompanionWeatherCard.tsx';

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
  linkHometownLocation?: boolean;
  onLinkHometownChange?: (linked: boolean) => void;
  embedded?: boolean;
  onBack: () => void;
  onProfileUpdated: (
    profile: CompanionProfile,
    avatarHistory?: CompanionAvatarItem[],
    familyMembers?: CompanionFamilyMember[],
    characterMemories?: CompanionCharacterMemory[],
    weather?: CompanionWeatherSnapshot | null
  ) => void;
  onWorldSynced?: (payload: {
    worlds: import('../types.ts').CompanionWorld[];
    activeWorldId: string;
    activeWorld: import('../types.ts').CompanionWorld;
  }) => void;
  onVoiceSettingsUpdated: (settings: CompanionVoiceSettings) => void;
  onPersonalitySettingsUpdated: (settings: CompanionPersonalitySettings) => void;
  onWeatherUpdated?: (weather: CompanionWeatherSnapshot | null) => void;
  onMemoriesRefresh: () => void;
  onConversationsCleared: () => void;
  wallpaperSettings?: ChatWallpaperSettings;
  wallpaperPreviewUrl?: string | null;
  onOpenWallpaperPicker?: () => void;
  onResetWallpaper?: () => void;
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
  linkHometownLocation = true,
  onLinkHometownChange,
  embedded = false,
  onBack,
  onProfileUpdated,
  onWorldSynced,
  onVoiceSettingsUpdated,
  onPersonalitySettingsUpdated,
  onWeatherUpdated,
  onMemoriesRefresh,
  onConversationsCleared,
  wallpaperSettings,
  wallpaperPreviewUrl,
  onOpenWallpaperPicker,
  onResetWallpaper,
  onToast,
}: CompanionSettingsPanelProps) {
  const [tab, setTab] = useState<'profile' | 'location' | 'family' | 'avatar' | 'voice' | 'memory'>('profile');
  const [draft, setDraft] = useState<CompanionProfile>(profile);
  const [ageInput, setAgeInput] = useState<string>(String(profile.characterAge));
  const [ageError, setAgeError] = useState<string | null>(null);
  const [voiceDraft, setVoiceDraft] = useState<CompanionVoiceSettings>(voiceSettings);
  const [personalityDraft, setPersonalityDraft] = useState<CompanionPersonalitySettings>(personalitySettings);
  const [saving, setSaving] = useState(false);

  // Location & Environment state (kept strictly separate from character hometown & user device location)
  const [locSearch, setLocSearch] = useState('');
  const [locResults, setLocResults] = useState<LocationSearchResult[]>([]);
  const [locSearching, setLocSearching] = useState(false);
  const [locCity, setLocCity] = useState(profile.locationCity || profile.currentLocation || profile.hometown);
  const [locState, setLocState] = useState(profile.locationState || 'Tamil Nadu');
  const [locCountry, setLocCountry] = useState(profile.locationCountry || 'India');
  const [locTimezone, setLocTimezone] = useState(profile.locationTimezone || 'Asia/Kolkata');
  const [locLat, setLocLat] = useState<number | null>(profile.locationLat ?? null);
  const [locLon, setLocLon] = useState<number | null>(profile.locationLon ?? null);
  const [linkEnabled, setLinkEnabled] = useState<boolean>(linkHometownLocation);
  const [locSaving, setLocSaving] = useState(false);
  const [locWeather, setLocWeather] = useState<CompanionWeatherSnapshot | null>(null);
  const [locWeatherLoading, setLocWeatherLoading] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [userDeviceLocation, setUserDeviceLocation] = useState<LocationSearchResult | null>(null);
  const weatherSeqRef = useRef(0);

  useEffect(() => {
    setLinkEnabled(linkHometownLocation);
  }, [linkHometownLocation]);

  useEffect(() => {
    setDraft(profile);
    setLocCity(profile.locationCity || profile.currentLocation || profile.hometown);
    setLocState(profile.locationState || '');
    setLocCountry(profile.locationCountry || '');
    setLocTimezone(profile.locationTimezone || 'Asia/Kolkata');
    setLocLat(profile.locationLat ?? null);
    setLocLon(profile.locationLon ?? null);
  }, [profile]);

  useEffect(() => {
    setPersonalityDraft(personalitySettings);
  }, [personalitySettings]);

  const fetchWeatherPreview = async (forceRefresh = false) => {
    const seq = ++weatherSeqRef.current;
    setLocWeatherLoading(true);
    try {
      const res = await authFetch(`/api/companion/weather${forceRefresh ? '?refresh=1' : ''}`);
      const data = await res.json();
      if (seq !== weatherSeqRef.current) return;
      if (res.ok && data.weather) {
        setLocWeather(data.weather as CompanionWeatherSnapshot);
        onWeatherUpdated?.(data.weather as CompanionWeatherSnapshot);
      }
    } catch {
      // handled silently; weather card shows honest unavailable state
    } finally {
      if (seq === weatherSeqRef.current) {
        setLocWeatherLoading(false);
      }
    }
  };

  useEffect(() => {
    if (tab === 'location' && !locWeather && !locWeatherLoading) {
      void fetchWeatherPreview(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  useEffect(() => {
    const q = locSearch.trim();
    if (q.length < 2) {
      setLocResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setLocSearching(true);
      try {
        const res = await authFetch(`/api/location/search?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        if (res.ok && Array.isArray(data.results)) {
          setLocResults(data.results as LocationSearchResult[]);
        }
      } catch {
        setLocResults([]);
      } finally {
        setLocSearching(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [locSearch]);

  const handleSelectSearchLocation = (loc: LocationSearchResult) => {
    setLocCity(loc.city);
    setLocState(loc.state);
    setLocCountry(loc.country);
    setLocTimezone(loc.timezone);
    setLocLat(loc.latitude);
    setLocLon(loc.longitude);
    setLocSearch('');
    setLocResults([]);
  };

  const handleUseCurrentLocation = async () => {
    setGpsLoading(true);
    setGpsStatus(null);
    try {
      const pos = await requestCurrentDevicePosition();
      const res = await authFetch('/api/location/reverse', {
        method: 'POST',
        body: JSON.stringify({ latitude: pos.latitude, longitude: pos.longitude }),
      });
      const data = await res.json();
      if (!res.ok || !data.location) {
        throw new Error(data.error || 'Could not resolve your city name.');
      }
      const loc = data.location as LocationSearchResult;
      setUserDeviceLocation(loc);
      setGpsStatus(`Detected your device location: ${loc.displayName}. Tap "Apply to Character" or "Save Location" if you want ${draft.companionName} there too.`);
    } catch (err) {
      setGpsStatus(
        err instanceof Error
          ? err.message
          : 'Location permission denied or unavailable. You can search and select a city manually above.'
      );
    } finally {
      setGpsLoading(false);
    }
  };

  const handleSaveLocation = async () => {
    const cleanCity = locCity.trim();
    if (!cleanCity) {
      onToast('Please enter or select a city.', 'error');
      return;
    }
    setLocSaving(true);
    try {
      const matchesHometown =
        cleanCity.toLowerCase() === (draft.hometown || '').trim().toLowerCase();
      const nextLinked = matchesHometown ? linkEnabled : false;
      const res = await authFetch('/api/companion/location', {
        method: 'PUT',
        body: JSON.stringify({
          currentLocation: cleanCity,
          city: cleanCity,
          state: locState.trim(),
          country: locCountry.trim() || 'India',
          latitude: locLat,
          longitude: locLon,
          timezone: locTimezone.trim() || 'Asia/Kolkata',
          linkHometownLocation: nextLinked,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update location.');
      const nextProf = data.profile as CompanionProfile;
      setDraft(nextProf);
      setLocCity(nextProf.locationCity || nextProf.currentLocation || cleanCity);
      setLocState(nextProf.locationState || locState);
      setLocCountry(nextProf.locationCountry || locCountry);
      setLocTimezone(nextProf.locationTimezone || locTimezone);
      setLocLat(nextProf.locationLat ?? null);
      setLocLon(nextProf.locationLon ?? null);
      setLinkEnabled(nextLinked);
      onLinkHometownChange?.(nextLinked);
      weatherSeqRef.current += 1;
      const nextWeather = (data.weather ?? null) as CompanionWeatherSnapshot | null;
      setLocWeather(nextWeather);
      onWeatherUpdated?.(nextWeather);
      onProfileUpdated(nextProf, undefined, undefined, undefined, nextWeather);
      onToast(`${nextProf.companionName}'s location updated to ${nextProf.locationCity || cleanCity}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Location save failed.', 'error');
    } finally {
      setLocSaving(false);
    }
  };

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
      const payload: Record<string, string> = {
        voiceSpeed: String(next.voiceSpeed),
        voicePitch: String(next.voicePitch),
        voiceLanguage: next.voiceLanguage,
        voiceMode: next.voiceMode,
        autoVoiceReply: String(next.autoVoiceReply),
        voiceTone: next.voiceTone,
        voiceExpressiveness: String(next.voiceExpressiveness ?? 75),
        voiceDuration: next.voiceDuration || 'standard',
        voiceGender: next.voiceGender || 'auto',
        voicePersonality: next.voicePersonality || 'sweet',
        voiceVolume: String(next.voiceVolume ?? 1),
        voiceAutoListen: String(next.voiceAutoListen ?? true),
        voiceInterruptible: String(next.voiceInterruptible ?? true),
        voiceNoiseReduction: String(next.voiceNoiseReduction ?? true),
        voiceEchoCancellation: String(next.voiceEchoCancellation ?? true),
        voiceLiveCaptions: String(next.voiceLiveCaptions ?? true),
        voiceEngineMode: next.voiceEngineMode || 'auto',
      };
      const res = await authFetch('/api/companion/preferences', {
        method: 'PUT',
        body: JSON.stringify(payload),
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
          galleryOnly: next.galleryOnly ? 'true' : 'false',
        }),
      });
      if (!res.ok) throw new Error('Save failed');
    } catch {
      onToast('Could not save companion preferences.', 'error');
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

  const saveProfile = async (patch: Partial<CompanionProfile> & { linkHometownLocation?: boolean }) => {
    setSaving(true);
    try {
      const res = await authFetch('/api/companion/profile', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save companion settings.');
      const nextProf = data.profile as CompanionProfile;
      setDraft(nextProf);
      setLocCity(nextProf.locationCity || nextProf.currentLocation || nextProf.hometown);
      setLocState(nextProf.locationState || '');
      setLocCountry(nextProf.locationCountry || '');
      setLocTimezone(nextProf.locationTimezone || 'Asia/Kolkata');
      setLocLat(nextProf.locationLat ?? null);
      setLocLon(nextProf.locationLon ?? null);
      if (data.preferences?.linkHometownLocation !== undefined) {
        const nextLinked = data.preferences.linkHometownLocation !== 'false';
        setLinkEnabled(nextLinked);
        onLinkHometownChange?.(nextLinked);
      }
      if (patch.characterAge !== undefined) {
        setAgeInput(String(nextProf.characterAge));
        setAgeError(null);
      }
      const nextWeather = data.weather !== undefined
        ? (data.weather as CompanionWeatherSnapshot | null)
        : undefined;
      if (nextWeather !== undefined) {
        weatherSeqRef.current += 1;
        setLocWeather(nextWeather);
        onWeatherUpdated?.(nextWeather);
      }
      onProfileUpdated(nextProf, data.avatarHistory, undefined, undefined, nextWeather);
      if (data.activeWorld && data.activeWorldId && data.worlds) {
        onWorldSynced?.({
          worlds: data.worlds,
          activeWorldId: data.activeWorldId,
          activeWorld: data.activeWorld,
        });
      }
      onToast(
        patch.relationshipStage
          ? `Relationship set to ${patch.relationshipStage.replace(/_/g, ' ')} & synced everywhere.`
          : 'Companion settings saved.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetSettings = async () => {
    setSaving(true);
    try {
      const res = await authFetch('/api/companion/reset-settings', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Reset failed.');
      setDraft(data.profile);
      setAgeInput(String(data.profile.characterAge));
      setAgeError(null);
      weatherSeqRef.current += 1;
      setLocWeather(null);
      onProfileUpdated(data.profile, undefined, data.familyMembers, data.characterMemories, null);
      onToast('Companion style and voice settings reset.');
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
          age: newFamAge.trim() ? Number.parseInt(newFamAge.trim(), 10) : null,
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
        setGenError('Image generation is currently unavailable.');
        return;
      }
      const nextProfile = { ...draft, avatarUrl: data.avatar.avatarUrl };
      setDraft(nextProfile);
      onProfileUpdated(nextProfile, data.avatarHistory);
      onToast('Generated new companion avatar.');
    } catch {
      setGenError('Image generation is currently unavailable.');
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
          expressiveness: voiceDraft.voiceExpressiveness ?? 75,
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
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#1a1821] px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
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
              {draft.hometown ? `${draft.hometown} · Private to your account` : 'Private to your account'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={handleResetSettings}
            className="hidden sm:flex items-center gap-1 rounded-lg bg-[#29262F] px-2.5 py-1.5 text-xs text-[#A1A1AA] hover:text-white"
            title="Reset style and voice settings"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Settings</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              const trimmedAge = ageInput.trim();
              if (!/^\d+$/.test(trimmedAge)) {
                const msg = 'Please enter a whole number age (18 or older).';
                setAgeError(msg);
                setTab('profile');
                onToast(msg, 'error');
                return;
              }
              const parsedAge = Number.parseInt(trimmedAge, 10);
              if (parsedAge < 18) {
                const msg = 'Character age must be 18 or older.';
                setAgeError(msg);
                setTab('profile');
                onToast(msg, 'error');
                return;
              }
              if (parsedAge > 80) {
                const msg = 'Character age must be between 18 and 80.';
                setAgeError(msg);
                setTab('profile');
                onToast(msg, 'error');
                return;
              }
              setAgeError(null);
              saveProfile({
                companionName: draft.companionName,
                characterAge: parsedAge,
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
                linkHometownLocation: linkEnabled,
              });
            }}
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
            { id: 'location', label: 'Location & Environment' },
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

      <div className="flex-1 overflow-y-auto px-4 pt-5 pb-24 md:pb-6">
        <div className="mx-auto max-w-3xl space-y-5">
          {/* CHARACTER & STYLE */}
          {tab === 'profile' && (
            <>
              {onOpenWallpaperPicker && (
                <section className="rounded-2xl border border-[#EC4899]/25 bg-[#0B192B] p-4 sm:p-5 shadow-[0_0_24px_rgba(236,72,153,0.08)]">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative h-16 w-12 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-[#071018]">
                        {wallpaperSettings?.hasImage && wallpaperSettings.enabled && wallpaperPreviewUrl ? (
                          <img
                            src={wallpaperPreviewUrl}
                            alt="Current chat wallpaper"
                            className="h-full w-full object-cover"
                            style={{
                              objectPosition: `${wallpaperSettings.posX}% ${wallpaperSettings.posY}%`,
                              transform: `scale(${wallpaperSettings.scale || 1})`,
                              transformOrigin: `${wallpaperSettings.posX}% ${wallpaperSettings.posY}%`,
                              filter: wallpaperSettings.blur > 0 ? `blur(${Math.min(4, wallpaperSettings.blur)}px)` : undefined,
                            }}
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-0.5 text-[#EC4899]">
                            <ImagePlus className="h-4 w-4" />
                            <span className="text-[8px] font-medium text-[#94A3B8]">Default</span>
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
                            Chat Appearance
                          </h3>
                          <span className="rounded-full border border-white/10 bg-[#142C45] px-2 py-0.5 text-[10px] font-medium text-[#CBD5E1]">
                            {wallpaperSettings?.hasImage && wallpaperSettings.enabled
                              ? 'Custom Photo'
                              : 'Default (#071018)'}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#94A3B8]">
                          Choose manually from your Phone Gallery or {profile.companionName}&apos;s Private Gallery. Changes apply only when you click Save Changes, stored privately per user &amp; character.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={onOpenWallpaperPicker}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#EC4899] px-3.5 text-xs font-semibold text-white hover:opacity-90 whitespace-nowrap"
                      >
                        <Smartphone className="h-3.5 w-3.5" />
                        <span>{wallpaperSettings?.hasImage ? 'Change Wallpaper' : 'Choose Wallpaper'}</span>
                      </button>
                      {wallpaperSettings?.hasImage && onResetWallpaper && (
                        <>
                          <button
                            type="button"
                            onClick={onResetWallpaper}
                            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-red-400/25 bg-red-500/10 px-3 text-xs font-medium text-red-200 hover:bg-red-500/20 whitespace-nowrap"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Remove Wallpaper</span>
                          </button>
                          <button
                            type="button"
                            onClick={onResetWallpaper}
                            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#142C45] px-3 text-xs font-medium text-[#CBD5E1] hover:bg-[#1b3a59] whitespace-nowrap"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Reset Default</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </section>
              )}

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
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete="off"
                      value={ageInput}
                      onChange={(e) => {
                        const digitsOnly = e.target.value.replace(/\D/g, '');
                        setAgeInput(digitsOnly);
                        if (ageError) setAgeError(null);
                      }}
                      className="w-full rounded-lg bg-[#141419] px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    />
                    {ageError && <p className="mt-1 text-[11px] text-rose-400">{ageError}</p>}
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

              <section className="rounded-2xl border border-[#235475] bg-[#10243A] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-xs font-semibold uppercase tracking-wide text-[#EC4899]">
                    Relationship Stage (Single Source of Truth)
                  </h3>
                  <span className="rounded-md border border-[#39F5A6]/40 bg-[#39F5A6]/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-[#39F5A6]">
                    Current: {(draft.relationshipStage || 'dating').replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="text-[11px] text-[#94A3B8]">
                  No affection scores or message counts required. Changing this updates Chat, Header, My World, and Our Life immediately.
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(
                    [
                      { id: 'friend', label: 'Friends', desc: 'Warm close friend' },
                      { id: 'dating', label: 'Dating', desc: 'Loving relationship' },
                      { id: 'engaged', label: 'Engaged', desc: 'Wedding planning' },
                      { id: 'married', label: 'Married', desc: 'Confirmed spouse' },
                    ] as const
                  ).map((st) => {
                    const currentNorm =
                      draft.relationshipStage === 'married'
                        ? 'married'
                        : draft.relationshipStage === 'engaged'
                          ? 'engaged'
                          : draft.relationshipStage === 'dating' ||
                              draft.relationshipStage === 'romantic_partner' ||
                              draft.relationshipStage === 'devoted_partner'
                            ? 'dating'
                            : 'friend';
                    const active = currentNorm === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        disabled={saving}
                        onClick={() => void saveProfile({ relationshipStage: st.id })}
                        className={`rounded-xl border p-3 text-left transition-colors disabled:opacity-60 ${
                          active
                            ? 'border-[#EC4899] bg-[#302039] text-[#F1F5F9]'
                            : 'border-[#235475] bg-[#0B192B] text-[#94A3B8] hover:border-[#00D9FF]/60 hover:text-[#F1F5F9]'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold">{st.label}</span>
                          {active && <Check className="h-3.5 w-3.5 text-[#39F5A6]" />}
                        </div>
                        <p className="mt-0.5 text-[10px] opacity-80">{st.desc}</p>
                      </button>
                    );
                  })}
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

          {/* LOCATION & ENVIRONMENT */}
          {tab === 'location' && (
            <div className="space-y-4">
              <section className="rounded-2xl border border-white/10 bg-[#29262F] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-2 font-display text-xs font-semibold uppercase tracking-wide text-[#F472B6]">
                      <MapPin className="h-3.5 w-3.5" />
                      <span>Location &amp; Environment</span>
                    </h3>
                    <p className="mt-1 text-xs text-[#A1A1AA]">
                      Set where {draft.companionName} currently is for live weather, local time, festivals, places, and food awareness. Changes apply immediately in chat.
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-[#141419] px-3 py-1.5 text-[11px] text-[#A1A1AA]">
                    Hometown: <span className="font-medium text-white">{draft.hometown}</span>
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#141419] p-3 text-xs text-white cursor-pointer">
                  <div>
                    <p className="font-medium">Use hometown as current location</p>
                    <p className="text-[10px] text-[#A1A1AA]">
                      Automatically updates location, biography, time zone, and weather whenever you change Hometown in Character &amp; Style.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={linkEnabled}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setLinkEnabled(next);
                      onLinkHometownChange?.(next);
                      void saveProfile({ hometown: draft.hometown, linkHometownLocation: next });
                    }}
                    className="h-4 w-4 shrink-0 accent-[#DB2777]"
                  />
                </label>

                {/* Searchable location input */}
                <div className="relative">
                  <label className="mb-1 block text-xs text-[#A1A1AA]">Search Current Character Location</label>
                  <div className="relative flex items-center">
                    <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#A1A1AA]" />
                    <input
                      type="text"
                      value={locSearch}
                      onChange={(e) => setLocSearch(e.target.value)}
                      placeholder="Search city (e.g., Ooty, Chennai, Madurai, Kodaikanal, Bengaluru)..."
                      className="w-full rounded-lg bg-[#141419] py-2 pl-9 pr-9 text-sm text-white placeholder:text-[#71717A] focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    />
                    {locSearching && (
                      <Loader2 className="absolute right-3 h-3.5 w-3.5 animate-spin text-[#F472B6]" />
                    )}
                  </div>
                  {locResults.length > 0 && (
                    <div className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-white/15 bg-[#1a1821] p-1 shadow-xl">
                      {locResults.map((res, idx) => (
                        <button
                          key={`${res.city}-${res.latitude}-${res.longitude}-${idx}`}
                          type="button"
                          onClick={() => handleSelectSearchLocation(res)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-[#F472B6]/15"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-white">{res.city}</p>
                            <p className="truncate text-[11px] text-[#A1A1AA]">
                              {[res.state, res.country].filter(Boolean).join(', ')}
                            </p>
                          </div>
                          <span className="shrink-0 text-[10px] text-[#F472B6]">{res.timezone}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Editable location details */}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">City</label>
                    <input
                      value={locCity}
                      onChange={(e) => {
                        setLocCity(e.target.value);
                        setLocLat(null);
                        setLocLon(null);
                      }}
                      placeholder="Enter city"
                      className="w-full rounded-lg bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">State / Region</label>
                    <input
                      value={locState}
                      onChange={(e) => setLocState(e.target.value)}
                      placeholder="Tamil Nadu"
                      className="w-full rounded-lg bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">Country</label>
                    <input
                      value={locCountry}
                      onChange={(e) => setLocCountry(e.target.value)}
                      placeholder="India"
                      className="w-full rounded-lg bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1AA]">Time Zone</label>
                    <input
                      value={locTimezone}
                      onChange={(e) => setLocTimezone(e.target.value)}
                      placeholder="Asia/Kolkata"
                      className="w-full rounded-lg bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    />
                  </div>
                </div>

                {/* Quick Tamil Nadu / India shortcuts */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[11px] text-[#A1A1AA]">Quick places:</span>
                  {[
                    { city: 'Coimbatore', state: 'Tamil Nadu', country: 'India', lat: 11.0168, lon: 76.9558, tz: 'Asia/Kolkata' },
                    { city: 'Ooty', state: 'Tamil Nadu', country: 'India', lat: 11.4102, lon: 76.695, tz: 'Asia/Kolkata' },
                    { city: 'Chennai', state: 'Tamil Nadu', country: 'India', lat: 13.0827, lon: 80.2707, tz: 'Asia/Kolkata' },
                    { city: 'Madurai', state: 'Tamil Nadu', country: 'India', lat: 9.9252, lon: 78.1198, tz: 'Asia/Kolkata' },
                    { city: 'Kodaikanal', state: 'Tamil Nadu', country: 'India', lat: 10.2381, lon: 77.4892, tz: 'Asia/Kolkata' },
                    { city: 'Bengaluru', state: 'Karnataka', country: 'India', lat: 12.9716, lon: 77.5946, tz: 'Asia/Kolkata' },
                  ].map((q) => {
                    const active = locCity.toLowerCase() === q.city.toLowerCase();
                    return (
                      <button
                        key={q.city}
                        type="button"
                        onClick={() => {
                          setLocCity(q.city);
                          setLocState(q.state);
                          setLocCountry(q.country);
                          setLocLat(q.lat);
                          setLocLon(q.lon);
                          setLocTimezone(q.tz);
                        }}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          active
                            ? 'border border-[#F472B6]/40 bg-[#DB2777]/25 text-[#F472B6]'
                            : 'border border-white/10 bg-[#141419] text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        {q.city}
                      </button>
                    );
                  })}
                </div>

                {/* Action row: optional GPS + Save Location */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={gpsLoading}
                    onClick={handleUseCurrentLocation}
                    className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#141419] px-3 py-2 text-xs text-white hover:border-[#F472B6]/50 hover:text-[#F472B6] disabled:opacity-50"
                  >
                    {gpsLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Navigation className="h-3.5 w-3.5" />
                    )}
                    <span>Use My Current Location</span>
                  </button>

                  <button
                    type="button"
                    disabled={locSaving || !locCity.trim()}
                    onClick={handleSaveLocation}
                    className="flex items-center gap-1.5 rounded-lg bg-[#DB2777] px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
                  >
                    {locSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    <span>{locSaving ? 'Saving…' : 'Save Location'}</span>
                  </button>
                </div>

                {/* Separate user device location note */}
                {gpsStatus && (
                  <div className="rounded-xl border border-white/10 bg-[#141419] p-3 text-xs text-[#A1A1AA] space-y-2">
                    <div className="flex items-start gap-2">
                      <Globe className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F472B6]" />
                      <p>{gpsStatus}</p>
                    </div>
                    {userDeviceLocation && (
                      <button
                        type="button"
                        onClick={() => handleSelectSearchLocation(userDeviceLocation)}
                        className="rounded-lg bg-[#DB2777]/20 px-2.5 py-1 text-[11px] font-medium text-[#F472B6] hover:bg-[#DB2777]/30"
                      >
                        Apply {userDeviceLocation.city} to {draft.companionName}
                      </button>
                    )}
                  </div>
                )}
              </section>

              {/* Environmental Context Card */}
              <section className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-medium text-[#A1A1AA]">
                    Environmental Context ({draft.locationCity || draft.currentLocation || draft.hometown})
                  </span>
                  <button
                    type="button"
                    onClick={() => fetchWeatherPreview(true)}
                    disabled={locWeatherLoading}
                    className="flex items-center gap-1 text-[11px] text-[#F472B6] hover:underline disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${locWeatherLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
                {locWeather ? (
                  <CompanionWeatherCard
                    weather={locWeather}
                    onRefresh={() => fetchWeatherPreview(true)}
                    refreshing={locWeatherLoading}
                  />
                ) : (
                  <div className="rounded-2xl border border-white/10 bg-[#29262F] p-4 text-xs text-[#A1A1AA]">
                    {locWeatherLoading ? 'Loading live weather…' : 'Save a location to inspect live weather and forecast.'}
                  </div>
                )}
              </section>
            </div>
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
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="off"
                    value={newFamAge}
                    onChange={(e) => setNewFamAge(e.target.value.replace(/\D/g, ''))}
                    placeholder="Age (optional)"
                    className="rounded-lg bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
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
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(
                    [
                      { id: 'text_only', label: 'Text Only' },
                      { id: 'voice_only', label: 'Voice Only' },
                      { id: 'text_and_voice', label: 'Text & Voice' },
                      { id: 'match_user', label: 'Match My Message' },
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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">Voice Tone, Speed &amp; Pitch</h3>
                  <button
                    type="button"
                    onClick={() => {
                      const activeVoice =
                        voices.find((v) => v.id === draft.voiceId) || voices[0];
                      if (activeVoice) void handleTestVoice(activeVoice);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#F472B6]/40 bg-[#F472B6]/15 px-3 py-1.5 text-xs font-medium text-[#F472B6] hover:bg-[#F472B6]/25 transition-colors"
                  >
                    {testingVoiceId ? <Square className="h-3.5 w-3.5 fill-current" /> : <Volume2 className="h-3.5 w-3.5" />}
                    <span>{testingVoiceId ? 'Stop Test' : 'Test Voice'}</span>
                  </button>
                </div>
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
                  <label className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[#A1A1AA]">Expressiveness</span>
                      <span className="font-medium text-[#F472B6] tabular-nums">
                        {voiceDraft.voiceExpressiveness ?? 75}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={voiceDraft.voiceExpressiveness ?? 75}
                      onChange={(e) =>
                        setVoiceDraft((c) => ({ ...c, voiceExpressiveness: Number(e.target.value) }))
                      }
                      onMouseUp={(e) =>
                        saveVoicePrefs({ voiceExpressiveness: Number((e.target as HTMLInputElement).value) })
                      }
                      onTouchEnd={(e) =>
                        saveVoicePrefs({ voiceExpressiveness: Number((e.target as HTMLInputElement).value) })
                      }
                      className="w-full accent-[#DB2777]"
                    />
                    <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                      <span>Calm</span>
                      <span>Natural</span>
                      <span>Expressive</span>
                    </div>
                  </label>

                  <label className="space-y-1.5 text-xs">
                    <span className="text-[#A1A1AA]">Voice message duration</span>
                    <select
                      value={voiceDraft.voiceDuration || 'standard'}
                      onChange={(e) =>
                        saveVoicePrefs({
                          voiceDuration: e.target.value as CompanionVoiceDuration,
                        })
                      }
                      className="w-full rounded-xl bg-[#141419] px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                    >
                      <option value="short">Short (5–15 sec)</option>
                      <option value="standard">Standard (15–30 sec)</option>
                      <option value="extended">Extended (30–60 sec)</option>
                    </select>
                  </label>

                  <label className="space-y-1.5 text-xs sm:col-span-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[#A1A1AA]">Playback volume</span>
                      <span className="font-medium text-[#F472B6] tabular-nums">
                        {Math.round((voiceDraft.voiceVolume ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={1}
                      step={0.05}
                      value={voiceDraft.voiceVolume ?? 1}
                      onChange={(e) => setVoiceDraft((c) => ({ ...c, voiceVolume: Number(e.target.value) }))}
                      onMouseUp={(e) => saveVoicePrefs({ voiceVolume: Number((e.target as HTMLInputElement).value) })}
                      onTouchEnd={(e) => saveVoicePrefs({ voiceVolume: Number((e.target as HTMLInputElement).value) })}
                      className="w-full accent-[#DB2777]"
                    />
                  </label>
                </div>

                {/* Voice Personality Presets */}
                <div className="space-y-1.5">
                  <span className="block text-xs text-[#A1A1AA]">Real-time Voice Personality Preset</span>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'natural', label: 'Natural' },
                        { id: 'sweet', label: 'Sweet' },
                        { id: 'romantic', label: 'Romantic' },
                        { id: 'caring', label: 'Caring' },
                        { id: 'playful', label: 'Playful' },
                        { id: 'calm', label: 'Calm' },
                        { id: 'professional', label: 'Professional' },
                        { id: 'friendly', label: 'Friendly' },
                      ] as Array<{ id: VoicePersonalityPreset; label: string }>
                    ).map((preset) => {
                      const active = (voiceDraft.voicePersonality || 'sweet') === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => saveVoicePrefs({ voicePersonality: preset.id })}
                          className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                            active
                              ? 'border border-[#F472B6] bg-[#DB2777]/25 text-[#F472B6]'
                              : 'border border-white/10 bg-[#141419] text-[#A1A1AA] hover:text-white'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* Real-Time Voice Call Controls */}
              <section className="rounded-2xl border border-white/10 bg-[#29262F] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-white">Real-Time Voice Chat Engine</h3>
                    <p className="text-[11px] text-[#A1A1AA]">
                      Uses Gemini Live bidirectional audio when available, with automatic Standard Voice fallback.
                    </p>
                  </div>
                  <select
                    value={voiceDraft.voiceEngineMode || 'auto'}
                    onChange={(e) => saveVoicePrefs({ voiceEngineMode: e.target.value as VoiceEngineMode })}
                    className="rounded-lg bg-[#141419] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#F472B6]"
                  >
                    <option value="auto">Auto (Live Audio → Standard Fallback)</option>
                    <option value="live">Live Audio Preferred</option>
                    <option value="fallback">Standard Voice (STT → LLM → TTS)</option>
                  </select>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      { key: 'voiceAutoListen', label: 'Auto-listen hands-free', desc: 'Resume mic automatically after reply' },
                      { key: 'voiceInterruptible', label: 'Allow barge-in interrupt', desc: 'Speak anytime to interrupt response' },
                      { key: 'voiceNoiseReduction', label: 'Noise suppression', desc: 'Filter background mic noise' },
                      { key: 'voiceEchoCancellation', label: 'Echo cancellation', desc: 'Prevent speaker feedback loops' },
                      { key: 'voiceLiveCaptions', label: 'Live captions', desc: 'Show spoken transcript on screen' },
                    ] as const
                  ).map((opt) => (
                    <label
                      key={opt.key}
                      className="flex items-center justify-between gap-3 rounded-xl bg-[#141419] p-3 text-xs text-white cursor-pointer"
                    >
                      <div>
                        <p className="font-medium">{opt.label}</p>
                        <p className="text-[10px] text-[#A1A1AA]">{opt.desc}</p>
                      </div>
                      <input
                        type="checkbox"
                        checked={voiceDraft[opt.key] ?? true}
                        onChange={(e) => saveVoicePrefs({ [opt.key]: e.target.checked })}
                        className="h-4 w-4 accent-[#DB2777]"
                      />
                    </label>
                  ))}
                </div>
              </section>

              {/* Voice Selection */}
              <section className="rounded-2xl border border-white/10 bg-[#29262F] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">Select Companion Voice</h3>
                  <div className="flex items-center gap-1 rounded-lg bg-[#141419] p-0.5">
                    {(['auto', 'female', 'male'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => saveVoicePrefs({ voiceGender: g })}
                        className={`rounded-md px-2 py-1 text-[10px] font-medium capitalize transition-colors ${
                          (voiceDraft.voiceGender || 'auto') === g
                            ? 'bg-[#DB2777] text-white'
                            : 'text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        {g === 'auto' ? 'All' : g}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-2">
                  {voices
                    .filter((v) => {
                      const filter = voiceDraft.voiceGender || 'auto';
                      if (filter === 'auto') return true;
                      return v.gender.toLowerCase().includes(filter);
                    })
                    .map((v) => {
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
              {/* 18+ Adult Conversation & Mature Romantic Mode */}
              <AdultConversationSettingsCard
                profile={draft}
                onSyncProfile={(patch) => {
                  setDraft((c) => ({ ...c, ...patch }));
                  onProfileUpdated({ ...draft, ...patch });
                }}
                onToast={onToast}
              />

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
                    placeholder="e.g., Adopted a stray puppy named Milo"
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

                {/* Gallery Only toggle (enabled by default per companion) */}
                <div className="flex items-start justify-between gap-3 rounded-xl border border-white/10 bg-[#141419] p-3.5">
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs font-semibold text-white">Gallery Only</div>
                    <p className="text-[11px] leading-relaxed text-[#A1A1AA]">
                      Send only uploaded photos, GIFs, and videos from {draft.companionName}&apos;s private Gallery. Disables automatic AI image generation and internet photo fetching in chat.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={personalityDraft.galleryOnly}
                    aria-label="Gallery Only"
                    onClick={() => {
                      const nextVal = !personalityDraft.galleryOnly;
                      void savePersonalityPrefs({ galleryOnly: nextVal });
                      onToast(
                        nextVal
                          ? `Gallery Only enabled for ${draft.companionName}.`
                          : `Gallery Only disabled for ${draft.companionName}.`
                      );
                    }}
                    className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      personalityDraft.galleryOnly ? 'bg-[#DB2777]' : 'bg-white/15'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        personalityDraft.galleryOnly ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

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

interface AdultSettingsState {
  enabled: boolean;
  ageVerified: boolean;
  consentAccepted: boolean;
  conversationStyle: 'balanced' | 'romantic_intimate' | 'education_health' | 'off';
  directVocabulary: boolean;
  fadeToBlackStorytelling: boolean;
  respectfulBoundaries: boolean;
}

function AdultConversationSettingsCard({
  profile,
  onSyncProfile,
  onToast,
}: {
  profile: CompanionProfile;
  onSyncProfile: (patch: Partial<CompanionProfile>) => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const [settings, setSettings] = useState<AdultSettingsState>({
    enabled: Boolean(profile.matureModeEnabled && profile.ageVerified),
    ageVerified: Boolean(profile.ageVerified),
    consentAccepted: Boolean(profile.ageVerified),
    conversationStyle: profile.matureModeEnabled ? 'balanced' : 'off',
    directVocabulary: true,
    fadeToBlackStorytelling: true,
    respectfulBoundaries: true,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    authFetch('/api/companion/adult-settings')
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; settings?: AdultSettingsState };
        if (active && data.ok && data.settings) {
          setSettings(data.settings);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [profile.id]);

  const saveAdultPatch = async (patch: Partial<AdultSettingsState>, toastMsg?: string) => {
    setSaving(true);
    try {
      const res = await authFetch('/api/companion/adult-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as { ok?: boolean; settings?: AdultSettingsState; error?: string };
      if (!res.ok || !data.settings) {
        onToast(data.error || 'Could not save adult conversation settings.', 'error');
        return;
      }
      setSettings(data.settings);
      onSyncProfile({
        ageVerified: data.settings.ageVerified,
        matureModeEnabled: data.settings.enabled,
      });
      if (toastMsg) onToast(toastMsg);
    } catch {
      onToast('Could not save adult conversation settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-[#F472B6]/25 bg-[#29262F] p-5 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Lock className="h-4 w-4 text-[#F472B6]" />
            <span>18+ Adult Conversation &amp; Mature Mode</span>
          </h3>
          <p className="mt-1 text-xs text-[#A1A1AA]">
            Optional and saved privately per account. Supports Tamil, Tanglish, and English adult relationship discussions, sexual health &amp; intimacy education, mutual consent, and tasteful non-graphic fade-to-black storytelling. Strictly separated from children&apos;s and family activities. No ID documents are collected.
          </p>
        </div>
        {saving && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#F472B6]" />}
      </div>

      <label className="flex items-center gap-2.5 rounded-xl bg-[#141419] p-3 text-xs text-white cursor-pointer">
        <input
          type="checkbox"
          disabled={loading || saving}
          checked={settings.ageVerified}
          onChange={(e) => {
            const verified = e.target.checked;
            void saveAdultPatch(
              {
                ageVerified: verified,
                consentAccepted: verified,
                enabled: verified ? settings.enabled : false,
              },
              verified ? '18+ age confirmation saved privately.' : '18+ mode disabled.'
            );
          }}
          className="h-4 w-4 accent-[#DB2777]"
        />
        <span>I confirm that I am 18 years or older and consent to private adult conversations.</span>
      </label>

      <label
        className={`flex items-center justify-between gap-3 rounded-xl bg-[#141419] p-3 text-xs ${
          settings.ageVerified ? 'text-white cursor-pointer' : 'text-[#A1A1AA] opacity-60'
        }`}
      >
        <span>Enable 18+ Adult Conversation Mode</span>
        <input
          type="checkbox"
          disabled={!settings.ageVerified || loading || saving}
          checked={settings.enabled}
          onChange={(e) => {
            const enabled = e.target.checked;
            void saveAdultPatch(
              {
                enabled,
                conversationStyle:
                  enabled && settings.conversationStyle === 'off'
                    ? 'balanced'
                    : enabled
                      ? settings.conversationStyle
                      : 'off',
              },
              enabled ? '18+ Adult Conversation Mode enabled.' : '18+ Adult Conversation Mode turned off.'
            );
          }}
          className="h-4 w-4 accent-[#DB2777]"
        />
      </label>

      {settings.ageVerified && settings.enabled && (
        <div className="space-y-2.5 pt-1">
          <div className="flex flex-col gap-1.5 rounded-xl bg-[#141419] p-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs text-white">Conversation Focus</span>
            <select
              disabled={saving}
              value={settings.conversationStyle}
              onChange={(e) => {
                const style = e.target.value as AdultSettingsState['conversationStyle'];
                void saveAdultPatch(
                  { conversationStyle: style, enabled: style !== 'off' },
                  'Adult conversation focus saved.'
                );
              }}
              className="rounded-lg bg-[#29262F] px-3 py-1.5 text-xs text-white focus:outline-none"
            >
              <option value="balanced">Balanced (Romance + Adult Education)</option>
              <option value="romantic_intimate">Romantic &amp; Intimate (Fade-to-Black)</option>
              <option value="education_health">Sexual Health &amp; Intimacy Education</option>
              <option value="off">Off</option>
            </select>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-xl bg-[#141419] p-3 text-xs text-white cursor-pointer">
            <span>Allow clear mature terminology in educational &amp; relationship contexts</span>
            <input
              type="checkbox"
              disabled={saving}
              checked={settings.directVocabulary}
              onChange={(e) =>
                void saveAdultPatch({ directVocabulary: e.target.checked }, 'Vocabulary preference saved.')
              }
              className="h-4 w-4 accent-[#DB2777]"
            />
          </label>

          <label className="flex items-center justify-between gap-3 rounded-xl bg-[#141419] p-3 text-xs text-white cursor-pointer">
            <span>Non-graphic fade-to-black storytelling for fictional intimacy</span>
            <input
              type="checkbox"
              disabled={saving}
              checked={settings.fadeToBlackStorytelling}
              onChange={(e) =>
                void saveAdultPatch(
                  { fadeToBlackStorytelling: e.target.checked },
                  'Storytelling preference saved.'
                )
              }
              className="h-4 w-4 accent-[#DB2777]"
            />
          </label>

          <p className="flex items-center gap-1.5 px-1 text-[11px] text-[#A1A1AA]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#F472B6]" />
            <span>Saved privately in your account · Mutual consent &amp; family separation enforced automatically.</span>
          </p>
        </div>
      )}
    </section>
  );
}

