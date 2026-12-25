import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Camera,
  Copy,
  Globe2,
  Heart,
  Image as ImageIcon,
  Images,
  Loader2,
  Menu,
  MessageCircleHeart,
  Mic,
  Music2,
  Pause,
  Phone,
  PhoneOff,
  Play,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Smile,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { isNativePlatform } from '../lib/api.ts';
import {
  applyVoiceTuning,
  claimAudioPlayback,
  releaseAudioPlayback,
  stopAllCompanionAudio,
} from '../lib/audio-manager.ts';
import { authFetch } from '../lib/firebase.ts';
import { pickImageNative, triggerHaptic } from '../lib/native.ts';
import type {
  ArtifactItem,
  CompanionAvatarItem,
  CompanionCharacterMemory,
  CompanionFamilyMember,
  CompanionGalleryItem,
  CompanionMediaAttachment,
  CompanionPersonalityMeta,
  CompanionPersonalitySettings,
  CompanionPresetAvatar,
  CompanionProfile,
  CompanionSongTrack,
  CompanionVoiceDuration,
  CompanionVoiceMeta,
  CompanionVoiceSettings,
  CompanionWorld,
  CompanionWeatherAttachment,
  CompanionWeatherSnapshot,
  ConversationItem,
  MemoryItem,
  MessageItem,
  MusicProviderStatus,
  VoiceEngineMode,
  VoicePersonalityPreset,
} from '../types.ts';
import { ArtifactCard } from './ArtifactCard.tsx';
import { CompanionAvatar } from './CompanionAvatar.tsx';
import { CompanionGalleryPanel } from './CompanionGalleryPanel.tsx';
import { CompanionMediaMessage, ReadAloudButton } from './CompanionMediaMessage.tsx';
import { CompanionMusicPicker } from './CompanionMusicPicker.tsx';
import { CompanionOurLifePanel } from './CompanionOurLifePanel.tsx';
import { CompanionSettingsPanel } from './CompanionSettingsPanel.tsx';
import { CompanionWeatherCard } from './CompanionWeatherCard.tsx';
import { CompanionWorldPanel } from './CompanionWorldPanel.tsx';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';
import { RealtimeVoiceOverlay } from './RealtimeVoiceOverlay.tsx';
import { VektorDreamBar } from './VektorDreamBar.tsx';

interface CompanionViewProps {
  conversation: ConversationItem | null;
  messages: MessageItem[];
  memories: MemoryItem[];
  onMessagesChange: (updater: (prev: MessageItem[]) => MessageItem[]) => void;
  onConversationCreated: (convId: number) => void;
  onNewConversation: () => void;
  onDeleteConversation: (convId: number) => Promise<void>;
  onMemoriesRefresh: () => void;
  onOpenMobileMenu: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

const DEFAULT_VOICE_SETTINGS: CompanionVoiceSettings = {
  voiceSpeed: 1.0,
  voicePitch: 1.04,
  voiceLanguage: 'auto',
  voiceMode: 'text_and_voice',
  autoVoiceReply: false,
  voiceTone: 'cute_sweet',
  voiceExpressiveness: 75,
  voiceDuration: 'standard',
  voiceGender: 'female',
  voicePersonality: 'sweet',
  voiceVolume: 1,
  voiceAutoListen: true,
  voiceInterruptible: true,
  voiceNoiseReduction: true,
  voiceEchoCancellation: true,
  voiceLiveCaptions: true,
  voiceEngineMode: 'auto',
};

function parseClientVoiceSettings(rawPrefs?: Record<string, string>): CompanionVoiceSettings {
  if (!rawPrefs) return DEFAULT_VOICE_SETTINGS;
  const speed = Number(rawPrefs.voiceSpeed);
  const pitch = Number(rawPrefs.voicePitch);
  const volume = Number(rawPrefs.voiceVolume);
  const expr = Number(rawPrefs.voiceExpressiveness);
  const mode = rawPrefs.voiceMode;
  const tone = rawPrefs.voiceTone;
  const duration = rawPrefs.voiceDuration;
  const lang = rawPrefs.voiceLanguage;
  const gender = rawPrefs.voiceGender;
  const personality = rawPrefs.voicePersonality;
  const engine = rawPrefs.voiceEngineMode;
  const validPersonalities: VoicePersonalityPreset[] = [
    'natural',
    'sweet',
    'romantic',
    'caring',
    'playful',
    'calm',
    'professional',
    'friendly',
  ];
  return {
    voiceSpeed: Number.isFinite(speed) ? Math.min(1.5, Math.max(0.75, speed)) : 1.0,
    voicePitch: Number.isFinite(pitch) ? Math.min(1.25, Math.max(0.85, pitch)) : 1.04,
    voiceLanguage: lang === 'ta-IN' || lang === 'en-US' ? lang : 'auto',
    voiceMode:
      mode === 'voice_only' || mode === 'text_only' || mode === 'text_and_voice' || mode === 'match_user'
        ? mode
        : 'text_and_voice',
    autoVoiceReply: rawPrefs.autoVoiceReply === 'true',
    voiceTone:
      tone === 'cute_sweet' ||
      tone === 'warm_romantic' ||
      tone === 'playful_smiling' ||
      tone === 'soft_gentle'
        ? tone
        : 'cute_sweet',
    voiceExpressiveness: Number.isFinite(expr) ? Math.min(100, Math.max(0, Math.round(expr))) : 75,
    voiceDuration:
      duration === 'short' || duration === 'standard' || duration === 'extended'
        ? (duration as CompanionVoiceDuration)
        : 'standard',
    voiceGender: gender === 'female' || gender === 'male' || gender === 'auto' ? gender : 'female',
    voicePersonality: validPersonalities.includes(personality as VoicePersonalityPreset)
      ? (personality as VoicePersonalityPreset)
      : 'sweet',
    voiceVolume: Number.isFinite(volume) ? Math.min(1, Math.max(0.2, volume)) : 1,
    voiceAutoListen: rawPrefs.voiceAutoListen !== 'false',
    voiceInterruptible: rawPrefs.voiceInterruptible !== 'false',
    voiceNoiseReduction: rawPrefs.voiceNoiseReduction !== 'false',
    voiceEchoCancellation: rawPrefs.voiceEchoCancellation !== 'false',
    voiceLiveCaptions: rawPrefs.voiceLiveCaptions !== 'false',
    voiceEngineMode:
      engine === 'live' || engine === 'fallback' || engine === 'auto'
        ? (engine as VoiceEngineMode)
        : 'auto',
  };
}

const DEFAULT_PERSONALITY_SETTINGS: CompanionPersonalitySettings = {
  romance: 85,
  playfulness: 78,
  caring: 90,
  humor: 72,
  emoji: 58,
};

function parseClientPersonalitySettings(rawPrefs?: Record<string, string>): CompanionPersonalitySettings {
  if (!rawPrefs) return DEFAULT_PERSONALITY_SETTINGS;
  const clamp = (val: string | undefined, fallback: number) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : fallback;
  };
  return {
    romance: clamp(rawPrefs.personalityRomance, DEFAULT_PERSONALITY_SETTINGS.romance),
    playfulness: clamp(rawPrefs.personalityPlayfulness, DEFAULT_PERSONALITY_SETTINGS.playfulness),
    caring: clamp(rawPrefs.personalityCaring, DEFAULT_PERSONALITY_SETTINGS.caring),
    humor: clamp(rawPrefs.personalityHumor, DEFAULT_PERSONALITY_SETTINGS.humor),
    emoji: clamp(rawPrefs.personalityEmoji, DEFAULT_PERSONALITY_SETTINGS.emoji),
  };
}

const EMOJI_GROUPS = [
  '😊', '🥰', '❤️', '💕', '💖', '✨', '🌹', '🌸',
  '😍', '😘', '🤗', '💫', '🌙', '☕', '🎶', '💌',
  '😄', '😂', '😉', '🥺', '🙏', '🌈', '🔥', '💜',
];

const STARTER_CHIPS: Record<string, string[]> = {
  tanglish: [
    'Hi di',
    'Enna panra di?',
    'Un voice kekanum',
    'Voice message anupu di',
    'Love song anupu di',
    'Kavithai sollu',
    'Nature pics anupu',
    'Enakkaga oru song paadu',
  ],
  ta: [
    'வணக்கம் கண்ணா! இன்று உன் நாள் எப்படி போகிறது?',
    'உன் குடும்பத்தைப் பற்றி சொல்லு.',
    'காதல் பாட்டு அனுப்பு.',
    'வாய்ஸ் மெசேஜ் அனுப்பு.',
  ],
  en: [
    'Hey! How is your day going?',
    'Send me a sweet voice message.',
    'Send me a romantic Tamil song.',
    'Sing an original song for me.',
  ],
};

function getCompanionMedia(msg: MessageItem): CompanionMediaAttachment | null {
  const meta = msg.attachmentMetaJson as unknown as CompanionMediaAttachment | null;
  if (
    meta &&
    meta.type === 'companion_media' &&
    (Array.isArray(meta.items) ||
      Array.isArray(meta.songs) ||
      Boolean(meta.fallbackReadAloudText))
  ) {
    return {
      ...meta,
      items: Array.isArray(meta.items) ? meta.items : [],
    };
  }
  return null;
}

function getCompanionWeather(msg: MessageItem): CompanionWeatherAttachment | null {
  const meta = msg.attachmentMetaJson as unknown as CompanionWeatherAttachment | null;
  if (meta && meta.type === 'companion_weather' && meta.weather) {
    return meta;
  }
  return null;
}

function formatRecorderTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function TypingIndicator({
  name,
  statusText,
  onCancel,
}: {
  name: string;
  statusText?: string | null;
  onCancel?: () => void;
}) {
  return (
    <div className="inline-flex flex-wrap items-center gap-2 text-xs font-medium text-[#F472B6]" role="status" aria-live="polite">
      <span>{statusText || `${name} is typing`}</span>
      <span className="inline-flex items-center gap-1" aria-hidden="true">
        <span className="h-1.5 w-1.5 rounded-full bg-[#F472B6] animate-bounce [animation-delay:-0.3s]" />
        <span className="h-1.5 w-1.5 rounded-full bg-[#F472B6] animate-bounce [animation-delay:-0.15s]" />
        <span className="h-1.5 w-1.5 rounded-full bg-[#F472B6] animate-bounce" />
      </span>
      {onCancel && statusText && (
        <button
          type="button"
          onClick={onCancel}
          className="ml-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/80 hover:bg-white/20"
        >
          Cancel
        </button>
      )}
    </div>
  );
}

export function CompanionView({
  conversation,
  messages,
  memories,
  onMessagesChange,
  onConversationCreated,
  onNewConversation,
  onDeleteConversation,
  onMemoriesRefresh,
  onOpenMobileMenu,
  onToast,
}: CompanionViewProps) {
  const [activeTab, setActiveTab] = useState<'chat' | 'world' | 'life' | 'gallery' | 'settings'>('chat');
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<CompanionProfile | null>(null);
  const [companions, setCompanions] = useState<CompanionProfile[]>([]);
  const [worlds, setWorlds] = useState<CompanionWorld[]>([]);
  const [activeWorldId, setActiveWorldId] = useState<string | null>(null);
  const [activeWorld, setActiveWorld] = useState<CompanionWorld | null>(null);
  const [currentWeather, setCurrentWeather] = useState<CompanionWeatherSnapshot | null>(null);
  const [linkHometownLocation, setLinkHometownLocation] = useState(true);
  const [voiceSettings, setVoiceSettings] = useState<CompanionVoiceSettings>(DEFAULT_VOICE_SETTINGS);
  const [personalitySettings, setPersonalitySettings] = useState<CompanionPersonalitySettings>(
    DEFAULT_PERSONALITY_SETTINGS
  );
  const [personalities, setPersonalities] = useState<CompanionPersonalityMeta[]>([]);
  const [voices, setVoices] = useState<CompanionVoiceMeta[]>([]);
  const [presetAvatars, setPresetAvatars] = useState<CompanionPresetAvatar[]>([]);
  const [avatarHistory, setAvatarHistory] = useState<CompanionAvatarItem[]>([]);
  const [familyMembers, setFamilyMembers] = useState<CompanionFamilyMember[]>([]);
  const [characterMemories, setCharacterMemories] = useState<CompanionCharacterMemory[]>([]);
  const [imageProvider, setImageProvider] = useState<{ available: boolean; provider: string; note: string }>({
    available: false,
    provider: 'None',
    note: '',
  });
  const [musicProvider, setMusicProvider] = useState<MusicProviderStatus>({
    available: false,
    provider: 'None',
    model: 'none',
    note: '',
  });

  // Composer state
  const [prompt, setPrompt] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [companionStatus, setCompanionStatus] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showMusicPicker, setShowMusicPicker] = useState(false);
  const [imageAttachment, setImageAttachment] = useState<{
    name: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
    data: string;
    previewUrl: string;
  } | null>(null);

  // Voice conversation & inline recorder state
  const [isRecording, setIsRecording] = useState(false);
  const [isRecPaused, setIsRecPaused] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [recLevels, setRecLevels] = useState<number[]>(() => Array(18).fill(14));
  const [recPreviewBlob, setRecPreviewBlob] = useState<Blob | null>(null);
  const [recPreviewUrl, setRecPreviewUrl] = useState<string | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [voiceCallActive, setVoiceCallActive] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [voiceCallState, setVoiceCallState] = useState<'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking'>('idle');
  const [speakingMsgId, setSpeakingMsgId] = useState<number | null>(null);
  const [ttsFallbackMsgIds, setTtsFallbackMsgIds] = useState<Set<number>>(new Set());

  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const emojiRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recStreamRef = useRef<MediaStream | null>(null);
  const recChunksRef = useRef<BlobPart[]>([]);
  const recCancelledRef = useRef(false);
  const recTimerRef = useRef<number | null>(null);
  const recAudioCtxRef = useRef<AudioContext | null>(null);
  const recRafRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const voiceCallActiveRef = useRef(false);
  const micMutedRef = useRef(false);
  const weatherReqSeqRef = useRef(0);
  const profileRef = useRef<CompanionProfile | null>(null);
  profileRef.current = profile;

  useEffect(() => {
    voiceCallActiveRef.current = voiceCallActive;
  }, [voiceCallActive]);

  useEffect(() => {
    micMutedRef.current = micMuted;
  }, [micMuted]);

  useEffect(() => {
    return () => {
      stopAllCompanionAudio();
      abortRef.current?.abort();
    };
  }, []);

  const weatherMatchesCity = useCallback(
    (w: CompanionWeatherSnapshot | null, city: string): boolean => {
      if (!w || !w.ok || !w.city || !city.trim()) return false;
      const wc = w.city.trim().toLowerCase();
      const tc = city.trim().toLowerCase();
      if (wc === tc || wc.includes(tc) || tc.includes(wc)) return true;
      const aliasGroups = [
        ['ooty', 'udhagamandalam', 'ootacamund'],
        ['coimbatore', 'kovai', 'cbe'],
        ['chennai', 'madras'],
        ['bengaluru', 'bangalore'],
        ['mumbai', 'bombay'],
        ['kolkata', 'calcutta'],
        ['kochi', 'cochin'],
        ['tiruchirappalli', 'trichy'],
        ['thiruvananthapuram', 'trivandrum'],
        ['puducherry', 'pondicherry'],
      ];
      if (aliasGroups.some((g) => g.some((a) => wc.includes(a)) && g.some((a) => tc.includes(a)))) {
        return true;
      }
      const p = profileRef.current;
      if (
        p &&
        typeof p.locationLat === 'number' &&
        typeof p.locationLon === 'number' &&
        Math.abs(p.locationLat - w.latitude) < 0.35 &&
        Math.abs(p.locationLon - w.longitude) < 0.35
      ) {
        return true;
      }
      return false;
    },
    []
  );

  const refreshHeaderWeather = useCallback(
    async (targetCity: string, forceRefresh = false) => {
      const seq = ++weatherReqSeqRef.current;
      setCurrentWeather((prev) => (weatherMatchesCity(prev, targetCity) ? prev : null));
      try {
        const res = await authFetch(`/api/companion/weather${forceRefresh ? '?refresh=1' : ''}`);
        if (!res.ok) return;
        const w = await res.json();
        if (seq !== weatherReqSeqRef.current) return;
        if (w?.weather && weatherMatchesCity(w.weather as CompanionWeatherSnapshot, targetCity)) {
          setCurrentWeather(w.weather as CompanionWeatherSnapshot);
        } else {
          setCurrentWeather(null);
        }
      } catch {
        // leave hidden if unavailable
      }
    },
    [weatherMatchesCity]
  );

  const loadCompanionData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/companion/profile');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load Companion profile.');
      const loadedProfile = data.profile as CompanionProfile;
      setProfile(loadedProfile);
      setLinkHometownLocation(data.preferences?.linkHometownLocation !== 'false');
      authFetch('/api/companions')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.companions) setCompanions(d.companions);
          else setCompanions([loadedProfile]);
        })
        .catch(() => setCompanions([loadedProfile]));
      setVoiceSettings(parseClientVoiceSettings(data.preferences));
      setPersonalitySettings(parseClientPersonalitySettings(data.preferences));
      setPersonalities(data.personalities || []);
      setVoices(data.voices || []);
      setPresetAvatars(data.presetAvatars || []);
      setAvatarHistory(data.avatarHistory || []);
      setFamilyMembers(data.familyMembers || []);
      setCharacterMemories(data.characterMemories || []);
      if (Array.isArray(data.worlds)) setWorlds(data.worlds);
      if (data.activeWorldId) setActiveWorldId(data.activeWorldId);
      if (data.activeWorld) setActiveWorld(data.activeWorld);
      if (data.imageProvider) setImageProvider(data.imageProvider);
      if (data.musicProvider) setMusicProvider(data.musicProvider);
      const city = loadedProfile.locationCity || loadedProfile.currentLocation || loadedProfile.hometown;
      void refreshHeaderWeather(city, false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load AI Companion.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast, refreshHeaderWeather]);

  useEffect(() => {
    loadCompanionData();
  }, [loadCompanionData]);

  useEffect(() => {
    if (activeTab === 'chat') {
      scrollEndRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
    }
  }, [messages.length, isStreaming, activeTab]);

  useEffect(() => {
    const onOutside = (ev: MouseEvent) => {
      if (emojiRef.current && !emojiRef.current.contains(ev.target as Node)) setShowEmoji(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const stopPlayback = useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    releaseAudioPlayback('companion-tts-reply');
    setSpeakingMsgId(null);
    setVoiceCallState((s) => (s === 'speaking' ? 'idle' : s));
  }, []);

  const quickUpdateProfile = async (patch: Partial<CompanionProfile>) => {
    if (!profile) return;
    setProfile({ ...profile, ...patch });
    try {
      const res = await authFetch('/api/companion/profile', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = await res.json();
        setProfile(data.profile);
      }
    } catch {
      onToast('Could not save quick preference.', 'error');
    }
  };

  const playTtsForText = useCallback(
    async (text: string, msgId: number, isVoiceTurn = false) => {
      if (!profile) return;
      stopPlayback();
      setSpeakingMsgId(msgId);
      if (voiceCallActiveRef.current) setVoiceCallState('speaking');
      try {
        const lang =
          voiceSettings.voiceLanguage === 'ta-IN'
            ? 'ta-IN'
            : voiceSettings.voiceLanguage === 'en-US'
              ? 'en-US'
              : profile.preferredLanguage === 'ta' || /[\u0B80-\u0BFF]/.test(text)
                ? 'ta-IN'
                : 'en-US';
        const res = await authFetch('/api/voice/speak', {
          method: 'POST',
          body: JSON.stringify({
            text,
            voice: profile.voiceId,
            language: lang,
            tone: voiceSettings.voiceTone,
            speed: voiceSettings.voiceSpeed,
            pitch: voiceSettings.voicePitch,
            expressiveness: voiceSettings.voiceExpressiveness,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Voice playback unavailable.');
        const audio = new Audio(`data:${data.mimeType};base64,${data.audioBase64}`);
        audioRef.current = audio;
        applyVoiceTuning(audio, voiceSettings.voiceSpeed, voiceSettings.voicePitch);
        claimAudioPlayback('companion-tts-reply', () => {
          audio.pause();
          setSpeakingMsgId(null);
          setVoiceCallState((s) => (s === 'speaking' ? 'idle' : s));
        });
        audio.onended = () => {
          releaseAudioPlayback('companion-tts-reply');
          setSpeakingMsgId(null);
          if (voiceCallActiveRef.current) {
            setVoiceCallState('idle');
            if (isVoiceTurn && !micMutedRef.current) {
              setTimeout(() => {
                if (voiceCallActiveRef.current && !micMutedRef.current) {
                  void toggleMicRecord(true);
                }
              }, 350);
            }
          }
        };
        audio.onerror = () => {
          releaseAudioPlayback('companion-tts-reply');
          setSpeakingMsgId(null);
          if (voiceCallActiveRef.current) setVoiceCallState('idle');
        };
        await audio.play();
      } catch {
        releaseAudioPlayback('companion-tts-reply');
        setSpeakingMsgId(null);
        setTtsFallbackMsgIds((prev) => new Set(prev).add(msgId));
        if (voiceCallActiveRef.current) setVoiceCallState('idle');
        onToast('Voice audio unavailable right now — tap Read Aloud on the message.', 'info');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profile, voiceSettings, stopPlayback, onToast]
  );

  const attachSavedVoiceReply = useCallback(
    async (text: string, msgId: number, convId?: number | null): Promise<boolean> => {
      if (!profile) return false;
      try {
        const cleaned = text.replace(/[*#`_]/g, '').trim();
        if (!cleaned) return false;
        const lang =
          voiceSettings.voiceLanguage === 'ta-IN'
            ? 'ta-IN'
            : voiceSettings.voiceLanguage === 'en-US'
              ? 'en-US'
              : profile.preferredLanguage === 'ta' || /[\u0B80-\u0BFF]/.test(cleaned)
                ? 'ta-IN'
                : 'en-US';
        const res = await authFetch('/api/companion/voice', {
          method: 'POST',
          body: JSON.stringify({
            text: cleaned.slice(0, 1400),
            language: lang,
            conversationId: convId ?? null,
            voiceId: profile.voiceId,
            tone: voiceSettings.voiceTone,
            speed: voiceSettings.voiceSpeed,
            pitch: voiceSettings.voicePitch,
            expressiveness: voiceSettings.voiceExpressiveness,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.item) return false;
        const mediaPayload: CompanionMediaAttachment = {
          type: 'companion_media',
          mediaType: 'audio',
          items: [data.item as CompanionGalleryItem],
        };
        onMessagesChange((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? { ...m, attachmentMetaJson: mediaPayload as unknown as MessageItem['attachmentMetaJson'] }
              : m
          )
        );
        return true;
      } catch {
        return false;
      }
    },
    [profile, voiceSettings, onMessagesChange]
  );

  const sendMessage = async (textOverride?: string, speakReply = false, fromMicVoiceNote = false) => {
    const text = (textOverride ?? prompt).trim();
    if ((!text && !imageAttachment) || isStreaming || !profile) return;
    void triggerHaptic('light');

    const currentImage = imageAttachment;
    if (!textOverride) setPrompt('');
    setImageAttachment(null);
    setShowEmoji(false);
    setLastFailedPrompt(null);

    const tempUserId = -Date.now();
    const tempAssistantId = tempUserId - 1;
    const nowIso = new Date().toISOString();

    onMessagesChange((prev) => [
      ...prev,
      {
        id: tempUserId,
        conversationId: conversation?.id ?? 0,
        role: 'user',
        content: text,
        status: 'completed',
        attachmentMetaJson: currentImage
          ? { type: 'image', name: currentImage.name, mimeType: currentImage.mimeType }
          : null,
        createdAt: nowIso,
      },
      {
        id: tempAssistantId,
        conversationId: conversation?.id ?? 0,
        role: 'assistant',
        content: '',
        status: 'streaming',
        createdAt: nowIso,
      },
    ]);

    setIsStreaming(true);
    setCompanionStatus(null);
    const controller = new AbortController();
    abortRef.current = controller;

    let finalReply = '';
    let resolvedConvId = conversation?.id;
    let resolvedMsgId = tempAssistantId;
    let receivedMediaAudio = false;
    let streamFailed = false;

    try {
      const res = await authFetch('/api/chat/stream', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          conversationId: conversation?.id,
          prompt: text,
          mode: 'instant',
          assistantType: 'companion',
          model: 'helium-companion',
          companionPersonality: profile.personalityType,
          companionLanguage: profile.preferredLanguage,
          imageAttachment: currentImage
            ? { mimeType: currentImage.mimeType, data: currentImage.data, name: currentImage.name }
            : null,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error('Could not reach reply right now. Please tap Retry.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const ev = frame.match(/^event:\s*(.+)$/m)?.[1]?.trim();
          const dt = frame.match(/^data:\s*(.+)$/m)?.[1];
          if (!ev || !dt) continue;
          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(dt);
          } catch {
            continue;
          }

          if (ev === 'init' && typeof payload.conversationId === 'number') {
            resolvedConvId = payload.conversationId;
            if (!conversation?.id) onConversationCreated(payload.conversationId);
          } else if (ev === 'status' && typeof payload.step === 'string') {
            const stepLower = payload.step.toLowerCase();
            if (
              stepLower.includes('record') ||
              stepLower.includes('voice') ||
              stepLower.includes('audio') ||
              stepLower.includes('song') ||
              stepLower.includes('finding a song')
            ) {
              setCompanionStatus(payload.step);
            }
          } else if (ev === 'delta' && typeof payload.text === 'string') {
            setCompanionStatus(null);
            finalReply += payload.text;
            onMessagesChange((prev) =>
              prev.map((m) => (m.id === tempAssistantId ? { ...m, content: finalReply } : m))
            );
          } else if (ev === 'companion_location') {
            const updatedProf = payload.profile as CompanionProfile | undefined;
            const updatedWeather = payload.weather as CompanionWeatherSnapshot | undefined;
            if (updatedProf) {
              setProfile(updatedProf);
              const nextCity =
                updatedProf.locationCity || updatedProf.currentLocation || updatedProf.hometown;
              weatherReqSeqRef.current += 1;
              if (updatedWeather && weatherMatchesCity(updatedWeather, nextCity)) {
                setCurrentWeather(updatedWeather);
              } else {
                setCurrentWeather(null);
                void refreshHeaderWeather(nextCity, true);
              }
            }
          } else if (ev === 'companion_weather') {
            const weatherPayload = payload as unknown as CompanionWeatherAttachment;
            if (weatherPayload.weather) {
              setCurrentWeather(weatherPayload.weather);
            }
            onMessagesChange((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? { ...m, attachmentMetaJson: weatherPayload as unknown as MessageItem['attachmentMetaJson'] }
                  : m
              )
            );
          } else if (ev === 'companion_media') {
            const mediaPayload = payload as unknown as CompanionMediaAttachment;
            if (mediaPayload.mediaType === 'audio' && Array.isArray(mediaPayload.items) && mediaPayload.items.length > 0) {
              receivedMediaAudio = true;
            }
            onMessagesChange((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? { ...m, attachmentMetaJson: mediaPayload as unknown as MessageItem['attachmentMetaJson'] }
                  : m
              )
            );
          } else if (ev === 'artifact') {
            const art = payload as unknown as ArtifactItem;
            onMessagesChange((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? { ...m, artifactsJson: [...(m.artifactsJson ?? []), art] }
                  : m
              )
            );
          } else if (ev === 'done' && payload.message) {
            setCompanionStatus(null);
            const saved = payload.message as MessageItem;
            resolvedMsgId = saved.id;
            onMessagesChange((prev) =>
              prev.map((m) => (m.id === tempAssistantId ? { ...saved } : m))
            );
            if (saved.content) finalReply = saved.content;
            if (!conversation?.id && resolvedConvId) onConversationCreated(resolvedConvId);
            onMemoriesRefresh();
          } else if (ev === 'error') {
            setCompanionStatus(null);
            streamFailed = true;
            setLastFailedPrompt(text);
            const friendlyErr = `Oops, ${profile.companionName} couldn't reply right now. Please tap Retry 💕`;
            onMessagesChange((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId ? { ...m, content: friendlyErr, status: 'error' } : m
              )
            );
          }
        }
      }

      const shouldAutoVoice =
        !streamFailed &&
        !receivedMediaAudio &&
        finalReply.trim() &&
        !controller.signal.aborted &&
        (speakReply ||
          voiceSettings.voiceMode === 'voice_only' ||
          (voiceSettings.voiceMode === 'match_user' && fromMicVoiceNote) ||
          (voiceSettings.voiceMode === 'text_and_voice' && voiceSettings.autoVoiceReply));

      if (shouldAutoVoice) {
        if (voiceSettings.voiceMode === 'voice_only' || (voiceSettings.voiceMode === 'match_user' && fromMicVoiceNote) || fromMicVoiceNote) {
          setCompanionStatus('Preparing voice message...');
          const saved = await attachSavedVoiceReply(finalReply, resolvedMsgId, resolvedConvId ?? null);
          setCompanionStatus(null);
          if (!saved) {
            await playTtsForText(finalReply, resolvedMsgId, speakReply);
          }
        } else {
          await playTtsForText(finalReply, resolvedMsgId, speakReply);
        }
      } else if (voiceCallActiveRef.current) {
        setVoiceCallState('idle');
      }
    } catch {
      if (controller.signal.aborted) {
        onMessagesChange((prev) =>
          prev.map((m) =>
            m.id === tempAssistantId
              ? { ...m, status: 'interrupted', content: m.content || '*(Stopped)*' }
              : m
          )
        );
      } else {
        setLastFailedPrompt(text);
        const friendlyErr = `Couldn't send that message to ${profile.companionName}. Check your connection and tap Retry 💕`;
        onMessagesChange((prev) =>
          prev.map((m) => (m.id === tempAssistantId ? { ...m, content: friendlyErr, status: 'error' } : m))
        );
      }
      if (voiceCallActiveRef.current) setVoiceCallState('idle');
    } finally {
      setIsStreaming(false);
      setCompanionStatus(null);
      abortRef.current = null;
    }
  };

  const cleanupRecorderResources = useCallback(() => {
    if (recTimerRef.current) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (recRafRef.current) {
      cancelAnimationFrame(recRafRef.current);
      recRafRef.current = null;
    }
    if (recAudioCtxRef.current) {
      void recAudioCtxRef.current.close().catch(() => {});
      recAudioCtxRef.current = null;
    }
    if (recStreamRef.current) {
      recStreamRef.current.getTracks().forEach((t) => t.stop());
      recStreamRef.current = null;
    }
  }, []);

  const clearPreviewAudio = useCallback(() => {
    if (recPreviewUrl) URL.revokeObjectURL(recPreviewUrl);
    setRecPreviewUrl(null);
    setRecPreviewBlob(null);
    setRecSeconds(0);
    setIsRecPaused(false);
  }, [recPreviewUrl]);

  useEffect(() => {
    return () => {
      cleanupRecorderResources();
      if (recPreviewUrl) URL.revokeObjectURL(recPreviewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const transcribeAndSendVoiceBlob = async (blob: Blob, autoSendVoiceTurn: boolean) => {
    setIsTranscribing(true);
    if (autoSendVoiceTurn) setVoiceCallState('transcribing');
    try {
      const buf = await blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
      const audioBase64 = btoa(binary);

      const res = await authFetch('/api/companion/transcribe', {
        method: 'POST',
        body: JSON.stringify({
          audioBase64,
          mimeType: blob.type || 'audio/webm',
          language: profile?.preferredLanguage === 'ta' ? 'ta-IN' : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Speech recognition failed.');
      const transcript = String(data.transcript || '').trim();
      if (!transcript) {
        onToast('No speech detected. Try speaking clearly.');
        if (autoSendVoiceTurn) setVoiceCallState('idle');
        return;
      }
      if (autoSendVoiceTurn) {
        setVoiceCallState('thinking');
        await sendMessage(transcript, true, true);
      } else {
        const shouldVoiceReply =
          voiceSettings.voiceMode === 'voice_only' ||
          voiceSettings.voiceMode === 'match_user' ||
          (voiceSettings.voiceMode === 'text_and_voice' && voiceSettings.autoVoiceReply);
        await sendMessage(transcript, shouldVoiceReply, true);
      }
    } catch (err) {
      if (autoSendVoiceTurn) setVoiceCallState('idle');
      onToast(err instanceof Error ? err.message : 'Transcription failed.', 'error');
    } finally {
      setIsTranscribing(false);
    }
  };

  const toggleMicRecord = async (autoSendVoiceTurn = false) => {
    if (isRecording) {
      recCancelledRef.current = false;
      mediaRecorderRef.current?.stop();
      return;
    }
    if (autoSendVoiceTurn && micMutedRef.current) {
      onToast('Microphone is muted — unmute to speak.');
      return;
    }
    clearPreviewAudio();
    stopPlayback();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recStreamRef.current = stream;
      recChunksRef.current = [];
      recCancelledRef.current = false;
      setRecSeconds(0);
      setIsRecPaused(false);

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        recAudioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        const dataArr = new Uint8Array(analyser.frequencyBinCount);
        const updateBars = () => {
          if (!recAudioCtxRef.current) return;
          analyser.getByteFrequencyData(dataArr);
          const nextBars = Array.from({ length: 18 }, (_, i) => {
            const val = dataArr[i % dataArr.length] ?? 0;
            return Math.max(12, Math.min(100, Math.round((val / 255) * 100)));
          });
          setRecLevels(nextBars);
          recRafRef.current = requestAnimationFrame(updateBars);
        };
        recRafRef.current = requestAnimationFrame(updateBars);
      }

      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        cleanupRecorderResources();
        setIsRecording(false);
        setIsRecPaused(false);
        if (recCancelledRef.current) {
          recChunksRef.current = [];
          setRecSeconds(0);
          return;
        }
        const blob = new Blob(recChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) {
          onToast('Recording was too short. Try again.');
          return;
        }
        if (autoSendVoiceTurn) {
          await transcribeAndSendVoiceBlob(blob, true);
        } else {
          const url = URL.createObjectURL(blob);
          setRecPreviewBlob(blob);
          setRecPreviewUrl(url);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      recTimerRef.current = window.setInterval(() => {
        setRecSeconds((s) => s + 1);
      }, 1000);
      if (autoSendVoiceTurn) setVoiceCallState('listening');
    } catch {
      cleanupRecorderResources();
      onToast('Microphone permission is required for voice messages.', 'error');
    }
  };

  const togglePauseRecording = () => {
    const rec = mediaRecorderRef.current;
    if (!rec || !isRecording) return;
    if (rec.state === 'recording' && typeof rec.pause === 'function') {
      rec.pause();
      setIsRecPaused(true);
      if (recTimerRef.current) {
        window.clearInterval(recTimerRef.current);
        recTimerRef.current = null;
      }
    } else if (rec.state === 'paused' && typeof rec.resume === 'function') {
      rec.resume();
      setIsRecPaused(false);
      recTimerRef.current = window.setInterval(() => {
        setRecSeconds((s) => s + 1);
      }, 1000);
    }
  };

  const cancelRecording = () => {
    recCancelledRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecorderResources();
      setIsRecording(false);
      setIsRecPaused(false);
    }
    clearPreviewAudio();
  };

  const sendRecordedPreview = async () => {
    if (!recPreviewBlob) return;
    const blob = recPreviewBlob;
    clearPreviewAudio();
    await transcribeAndSendVoiceBlob(blob, false);
  };

  const handleShareSongToChat = async (song: CompanionSongTrack) => {
    if (!profile) return;
    setShowMusicPicker(false);
    try {
      const res = await authFetch('/api/companion/music/share', {
        method: 'POST',
        body: JSON.stringify({ conversationId: conversation?.id ?? null, song }),
      });
      const data = await res.json();
      const savedItem = res.ok && data.item ? data.item : null;
      const nowIso = new Date().toISOString();
      const mediaPayload: CompanionMediaAttachment = {
        type: 'companion_media',
        mediaType: 'song',
        items: savedItem ? [savedItem] : [],
        songs: [{ ...song, galleryItemId: savedItem?.id }],
        note: 'Official 30s preview & authorized full-song links.',
      };
      onMessagesChange((prev) => [
        ...prev,
        {
          id: -Date.now(),
          conversationId: conversation?.id ?? 0,
          role: 'assistant',
          content: `Shared **${song.title}** by *${song.artist}* 🎶`,
          status: 'completed',
          attachmentMetaJson: mediaPayload as unknown as MessageItem['attachmentMetaJson'],
          createdAt: nowIso,
        },
      ]);
      onToast(`Shared "${song.title}" in chat & saved to Shared Songs!`);
    } catch {
      onToast('Could not share song right now.', 'error');
    }
  };

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      onToast('Please attach a PNG, JPEG, WebP, or GIF image.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setImageAttachment({
        name: file.name,
        mimeType: file.type as 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif',
        data: dataUrl.split(',')[1] || '',
        previewUrl: dataUrl,
      });
    };
    reader.readAsDataURL(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleNativeCamera = async () => {
    try {
      const captured = await pickImageNative('camera');
      if (captured) setImageAttachment(captured);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Camera capture was cancelled.', 'error');
    }
  };

  if (loading || !profile) {
    return (
      <div className="flex h-full items-center justify-center bg-[#141419] text-xs text-[#A1A1AA]">
        Loading {profile?.companionName || 'AI Companion'}…
      </div>
    );
  }

  const starterKey =
    profile.preferredLanguage === 'ta'
      ? 'ta'
      : profile.preferredLanguage === 'en'
        ? 'en'
        : 'tanglish';
  const activeMeta = personalities.find((p) => p.id === profile.personalityType);

  return (
    <div className="flex h-full flex-col bg-[#030B16] text-[#F1F5F9]">
      {/* Compact Midnight Neon Header */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[#235475] bg-[#0B192B] px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#142C45] md:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <CompanionAvatar avatarUrl={profile.avatarUrl} name={profile.companionName} size="sm" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate font-display text-sm font-semibold text-[#F1F5F9]">
                {profile.companionName}
              </span>
              <span className="hidden rounded-md border border-[#EC4899]/40 bg-[#302039] px-2 py-0.5 text-[10px] font-semibold capitalize text-[#F9A8D4] sm:inline-block">
                {(activeWorld?.relationshipStatus || profile.relationshipStage || 'dating').replace(/_/g, ' ')}
              </span>
              {activeWorld && (
                <span className="hidden truncate rounded-md border border-[#235475] bg-[#10243A] px-2 py-0.5 text-[10px] font-medium text-[#00D9FF] lg:inline-block max-w-[160px]">
                  {activeWorld.name}
                </span>
              )}
            </div>
            <p className="flex items-center gap-1 truncate text-[10px] text-[#A1A1AA]">
              {isStreaming ? (
                <span>{profile.companionName} is typing…</span>
              ) : (
                (() => {
                  const activeCity =
                    profile.locationCity || profile.currentLocation || profile.hometown;
                  const showTemp = weatherMatchesCity(currentWeather, activeCity);
                  return (
                    <>
                      <span className="shrink-0">Age {profile.characterAge}</span>
                      <span className="shrink-0">·</span>
                      <span className="truncate">{activeCity}</span>
                      {showTemp && currentWeather && (
                        <span className="shrink-0 tabular-nums text-[#F472B6]">
                          · {Math.round(currentWeather.temperature)}°C
                        </span>
                      )}
                    </>
                  );
                })()
              )}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <select
            value={profile.preferredLanguage}
            onChange={(e) =>
              quickUpdateProfile({ preferredLanguage: e.target.value as CompanionProfile['preferredLanguage'] })
            }
            aria-label="Companion language"
            className="hidden sm:block rounded-lg bg-[#29262F] px-2 py-1.5 text-xs text-white focus:outline-none"
          >
            <option value="tanglish">Tanglish</option>
            <option value="ta">தமிழ்</option>
            <option value="en">EN</option>
            <option value="auto">Auto</option>
          </select>

          <button
            type="button"
            onClick={() => {
              if (voiceCallActive) {
                stopAllCompanionAudio();
                if (isRecording) mediaRecorderRef.current?.stop();
                setVoiceCallActive(false);
                setVoiceCallState('idle');
                setMicMuted(false);
              } else {
                setActiveTab('chat');
                setVoiceCallActive(true);
                setVoiceCallState('idle');
              }
            }}
            className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors ${
              voiceCallActive ? 'bg-[#DB2777] text-white' : 'bg-[#29262F] text-[#A1A1AA] hover:text-[#F472B6]'
            }`}
            title="Voice conversation"
          >
            {voiceCallActive ? <PhoneOff className="h-3.5 w-3.5" /> : <Phone className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{voiceCallActive ? 'End' : 'Voice'}</span>
          </button>

          {activeTab === 'chat' && (
            <>
              <button
                type="button"
                onClick={onNewConversation}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A1A1AA] hover:bg-white/10 hover:text-white"
                title="New chat"
              >
                <Plus className="h-4 w-4" />
              </button>
              {conversation && (
                <button
                  type="button"
                  onClick={() => onDeleteConversation(conversation.id)}
                  className="hidden sm:flex h-8 w-8 items-center justify-center rounded-lg text-[#A1A1AA] hover:bg-white/10 hover:text-red-400"
                  title="Delete chat"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </>
          )}
        </div>
      </header>

      <VektorDreamBar
        companions={companions.length > 0 ? companions : profile ? [profile] : []}
        activeCompanion={profile}
        activeWorldName={activeWorld?.name || null}
        onSelectCompanion={(nextProfile, nextList) => {
          setProfile(nextProfile);
          setCompanions(nextList);
          void loadCompanionData();
        }}
        onOpenWorldTab={() => setActiveTab('world')}
        onOpenOurLifeTab={() => setActiveTab('life')}
        onToast={onToast}
      />

      {/* Desktop 5-Tab Companion Navigation: Chat | My World | Our Life | Gallery | Settings */}
      <nav className="hidden shrink-0 items-center gap-1 overflow-x-auto border-b border-[#235475] bg-[#0B192B] px-4 md:flex">
        {(
          [
            { id: 'chat', label: 'Chat', icon: MessageCircleHeart },
            { id: 'world', label: 'My World', icon: Globe2 },
            { id: 'life', label: 'Our Life', icon: Heart },
            { id: 'gallery', label: 'Gallery', icon: Images },
            { id: 'settings', label: 'Settings', icon: Settings2 },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`flex shrink-0 items-center justify-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'border-[#00D9FF] text-[#00D9FF]'
                  : 'border-transparent text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* MY WORLD TAB */}
      {activeTab === 'world' && (
        <div className="flex-1 overflow-hidden">
          <CompanionWorldPanel
            companionName={profile.companionName}
            worlds={worlds}
            activeWorldId={activeWorldId}
            onWorldsUpdated={({ worlds: nextWorlds, activeWorldId: nextId, activeWorld: nextActive, profile: nextProf }) => {
              setWorlds(nextWorlds);
              setActiveWorldId(nextId);
              setActiveWorld(nextActive);
              if (nextProf) setProfile(nextProf);
            }}
            onOpenOurLife={() => setActiveTab('life')}
            onOpenChat={() => setActiveTab('chat')}
            onToast={onToast}
          />
        </div>
      )}

      {/* OUR LIFE TAB */}
      {activeTab === 'life' && (
        <div className="flex-1 overflow-hidden">
          <CompanionOurLifePanel
            companionName={profile.companionName}
            activeWorld={activeWorld}
            familyMembers={familyMembers}
            onWorldSaved={({ worlds: nextWorlds, activeWorldId: nextId, activeWorld: nextActive, profile: nextProf }) => {
              setWorlds(nextWorlds);
              setActiveWorldId(nextId);
              setActiveWorld(nextActive);
              if (nextProf) setProfile(nextProf);
            }}
            onFamilyUpdated={setFamilyMembers}
            onOpenMyWorld={() => setActiveTab('world')}
            onOpenSettings={() => setActiveTab('settings')}
            onToast={onToast}
          />
        </div>
      )}

      {/* GALLERY TAB */}
      {activeTab === 'gallery' && (
        <div className="flex-1 overflow-hidden bg-[#030B16]">
          <CompanionGalleryPanel
            profile={profile}
            imageProvider={imageProvider}
            musicProvider={musicProvider}
            voiceSpeed={voiceSettings.voiceSpeed}
            voicePitch={voiceSettings.voicePitch}
            onToast={onToast}
            onOpenSettings={() => setActiveTab('settings')}
          />
        </div>
      )}

      {/* SETTINGS TAB */}
      {activeTab === 'settings' && (
        <div className="flex-1 overflow-hidden">
          <CompanionSettingsPanel
            embedded
            profile={profile}
            personalities={personalities}
            voices={voices}
            presetAvatars={presetAvatars}
            avatarHistory={avatarHistory}
            familyMembers={familyMembers}
            characterMemories={characterMemories}
            imageProvider={imageProvider}
            memories={memories}
            voiceSettings={voiceSettings}
            personalitySettings={personalitySettings}
            linkHometownLocation={linkHometownLocation}
            onLinkHometownChange={setLinkHometownLocation}
            onBack={() => setActiveTab('chat')}
            onProfileUpdated={(nextProfile, nextHistory, nextFamily, nextCharMems, nextWeather) => {
              const prevCity = profile.locationCity || profile.currentLocation || profile.hometown;
              const nextCity =
                nextProfile.locationCity || nextProfile.currentLocation || nextProfile.hometown;
              const locChanged =
                prevCity.toLowerCase() !== nextCity.toLowerCase() ||
                profile.locationLat !== nextProfile.locationLat ||
                profile.locationLon !== nextProfile.locationLon;
              setProfile(nextProfile);
              if (nextHistory) setAvatarHistory(nextHistory);
              if (nextFamily) setFamilyMembers(nextFamily);
              if (nextCharMems) setCharacterMemories(nextCharMems);
              if (nextWeather !== undefined) {
                weatherReqSeqRef.current += 1;
                setCurrentWeather(
                  nextWeather && weatherMatchesCity(nextWeather, nextCity) ? nextWeather : null
                );
              } else if (locChanged) {
                void refreshHeaderWeather(nextCity, true);
              }
            }}
            onWorldSynced={({ worlds: nextWorlds, activeWorldId: nextId, activeWorld: nextActive }) => {
              setWorlds(nextWorlds);
              setActiveWorldId(nextId);
              setActiveWorld(nextActive);
            }}
            onVoiceSettingsUpdated={setVoiceSettings}
            onPersonalitySettingsUpdated={setPersonalitySettings}
            onWeatherUpdated={(nextWeather) => {
              const activeCity = profile.locationCity || profile.currentLocation || profile.hometown;
              weatherReqSeqRef.current += 1;
              setCurrentWeather(
                nextWeather && weatherMatchesCity(nextWeather, activeCity) ? nextWeather : null
              );
            }}
            onMemoriesRefresh={onMemoriesRefresh}
            onConversationsCleared={onNewConversation}
            onToast={onToast}
          />
        </div>
      )}

      {/* CHAT TAB */}
      {activeTab === 'chat' && (
        <>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-3 py-5 sm:px-4">
            <div className="mx-auto max-w-3xl space-y-3.5">
              {messages.length === 0 ? (
                <div className="flex flex-col items-center py-8 text-center">
                  <CompanionAvatar avatarUrl={profile.avatarUrl} name={profile.companionName} size="xl" />
                  <h2 className="mt-4 font-display text-xl font-semibold text-white">
                    Hey, it&apos;s {profile.companionName} ❤️
                  </h2>
                  <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#A1A1AA]">
                    Fictional {profile.characterAge}-year-old AI companion from {profile.hometown}. Chat naturally in Tanglish, தமிழ், or English — or ask for voice notes, romantic Tamil songs, nature photos, and love kavithai.
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2 max-w-xl">
                    {STARTER_CHIPS[starterKey].map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => sendMessage(chip)}
                        className="flex items-center gap-1.5 rounded-full border border-white/10 bg-[#29262F] px-3.5 py-2 text-xs text-white hover:border-[#F472B6]/60 hover:bg-[#F472B6]/10 transition-colors"
                      >
                        <Heart className="h-3 w-3 text-[#F472B6]" />
                        <span>{chip}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const media = getCompanionMedia(msg);
                  const weatherAtt = getCompanionWeather(msg);
                  const needsReadAloud = ttsFallbackMsgIds.has(msg.id);
                  return (
                    <div
                      key={msg.id}
                      className={`flex items-end gap-2.5 ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      {!isUser && (
                        <CompanionAvatar avatarUrl={profile.avatarUrl} name={profile.companionName} size="xs" />
                      )}
                      <div className={`max-w-[85%] sm:max-w-[78%] space-y-1 ${isUser ? 'items-end' : 'items-start'}`}>
                        <div
                          className={`rounded-2xl border px-4 py-2.5 text-sm leading-relaxed text-[#F1F5F9] ${
                            isUser
                              ? 'rounded-br-md border-[#235475] bg-[#123B50]'
                              : 'rounded-bl-md border-[#EC4899]/25 bg-[#302039]'
                          }`}
                        >
                          {msg.content ? (
                            isUser ? (
                              <p className="whitespace-pre-wrap">{msg.content}</p>
                            ) : (
                              <MarkdownRenderer content={msg.content} />
                            )
                          ) : msg.status === 'streaming' ? (
                            <TypingIndicator
                              name={profile.companionName}
                              statusText={companionStatus}
                              onCancel={() => abortRef.current?.abort()}
                            />
                          ) : null}

                          {weatherAtt && (
                            <div className="mt-2.5">
                              <CompanionWeatherCard
                                weather={weatherAtt.weather}
                                locationChanged={weatherAtt.locationChanged}
                                previousCity={weatherAtt.previousCity}
                                compact
                              />
                            </div>
                          )}

                          {media && (
                            <CompanionMediaMessage
                              items={media.items}
                              songs={media.songs}
                              note={media.note}
                              fallbackReadAloudText={media.fallbackReadAloudText}
                              autoPlayVoice={profile.autoPlayVoice}
                              companionAvatarUrl={profile.avatarUrl}
                              companionName={profile.companionName}
                              timestamp={msg.createdAt}
                              voiceSpeed={voiceSettings.voiceSpeed}
                              voicePitch={voiceSettings.voicePitch}
                              voiceLanguage={voiceSettings.voiceLanguage === 'auto' ? profile.preferredLanguage : voiceSettings.voiceLanguage}
                              onToast={onToast}
                            />
                          )}

                          {needsReadAloud && !media?.fallbackReadAloudText && msg.content && (
                            <div className="mt-2">
                              <ReadAloudButton
                                text={msg.content}
                                lang={profile.preferredLanguage === 'ta' ? 'ta' : 'en'}
                                speed={voiceSettings.voiceSpeed}
                                pitch={voiceSettings.voicePitch}
                              />
                            </div>
                          )}

                          {msg.artifactsJson && msg.artifactsJson.length > 0 && (
                            <div className="mt-3 space-y-2">
                              {msg.artifactsJson.map((art) => (
                                <ArtifactCard key={art.id} artifact={art} />
                              ))}
                            </div>
                          )}
                        </div>

                        <div
                          className={`flex items-center gap-2 px-1 text-[10px] text-[#A1A1AA] ${
                            isUser ? 'justify-end' : 'justify-start'
                          }`}
                        >
                          <span className="tabular-nums">
                            {new Date(msg.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {!isUser && msg.content && msg.status !== 'streaming' && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(msg.content);
                                  onToast('Copied message.');
                                }}
                                className="hover:text-white"
                                title="Copy"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  speakingMsgId === msg.id ? stopPlayback() : playTtsForText(msg.content, msg.id)
                                }
                                className="hover:text-[#F472B6]"
                                title={speakingMsgId === msg.id ? 'Stop voice' : 'Listen as voice note'}
                              >
                                {speakingMsgId === msg.id ? (
                                  <VolumeX className="h-3 w-3 text-[#F472B6]" />
                                ) : (
                                  <Volume2 className="h-3 w-3" />
                                )}
                              </button>
                            </>
                          )}
                          {msg.status === 'error' && lastFailedPrompt && (
                            <button
                              type="button"
                              onClick={() => sendMessage(lastFailedPrompt)}
                              className="flex items-center gap-1 text-[#F472B6] hover:underline"
                            >
                              <RefreshCw className="h-3 w-3" />
                              <span>Retry</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={scrollEndRef} />
            </div>
          </div>

          {/* Bottom-fixed Composer (clears fixed 5-item mobile bottom nav) */}
          <div className="shrink-0 border-t border-[#235475] bg-[#0B192B] px-3 pt-2.5 pb-[calc(env(safe-area-inset-bottom,0px)+66px)] sm:px-4 md:pb-safe">
            <div className="mx-auto max-w-3xl">
              {imageAttachment && (
                <div className="mb-2 flex items-center gap-2 rounded-xl border border-white/10 bg-[#29262F] p-2">
                  <img
                    src={imageAttachment.previewUrl}
                    alt={imageAttachment.name}
                    className="h-10 w-10 rounded-lg object-cover"
                  />
                  <span className="flex-1 truncate text-xs text-white">{imageAttachment.name}</span>
                  <button
                    type="button"
                    onClick={() => setImageAttachment(null)}
                    className="rounded p-1 text-[#A1A1AA] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {(isRecording || recPreviewUrl) && (
                <div className="mb-2 flex flex-wrap items-center gap-2 rounded-2xl border border-[#F472B6]/30 bg-[#1e1b24] px-3 py-2">
                  {isRecording ? (
                    <>
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-500 animate-pulse" />
                      <span className="text-xs font-medium text-white tabular-nums w-10">
                        {formatRecorderTime(recSeconds)}
                      </span>
                      <div className="flex h-6 flex-1 items-center gap-[2px] min-w-[100px]">
                        {recLevels.map((lvl, idx) => (
                          <div
                            key={idx}
                            style={{ height: `${isRecPaused ? 18 : lvl}%` }}
                            className="flex-1 rounded-full bg-[#F472B6] transition-all duration-75"
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={togglePauseRecording}
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
                        title={isRecPaused ? 'Resume recording' : 'Pause recording'}
                      >
                        {isRecPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={cancelRecording}
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-[#A1A1AA] hover:text-red-400"
                        title="Cancel recording"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleMicRecord(false)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#DB2777] px-2.5 text-[11px] font-medium text-white hover:opacity-90"
                        title="Finish & preview"
                      >
                        <Square className="h-3 w-3 fill-current" />
                        <span>Done</span>
                      </button>
                    </>
                  ) : recPreviewUrl ? (
                    <>
                      <audio src={recPreviewUrl} controls className="h-8 flex-1 min-w-[160px]" />
                      <button
                        type="button"
                        onClick={clearPreviewAudio}
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-[#A1A1AA] hover:text-red-400"
                        title="Discard recording"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isTranscribing}
                        onClick={sendRecordedPreview}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#DB2777] px-3 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                        title="Send voice message"
                      >
                        {isTranscribing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                        <span>Send</span>
                      </button>
                    </>
                  ) : null}
                </div>
              )}

              <div className="relative flex items-end gap-1 rounded-2xl border border-[#235475] bg-[#142C45] p-2 focus-within:border-[#00D9FF]">
                <div ref={emojiRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setShowEmoji((s) => !s)}
                    className="flex h-8 w-8 items-center justify-center rounded-xl text-[#A1A1AA] hover:bg-white/10 hover:text-[#F472B6]"
                    title="Emoji"
                  >
                    <Smile className="h-4 w-4" />
                  </button>
                  {showEmoji && (
                    <div className="absolute bottom-11 left-0 z-30 grid w-64 grid-cols-8 gap-1 rounded-xl border border-white/15 bg-[#1a1821] p-2 shadow-xl">
                      {EMOJI_GROUPS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => setPrompt((cur) => `${cur}${em}`)}
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-base hover:bg-white/10"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={handleImagePick}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex h-8 w-8 items-center justify-center rounded-xl text-[#A1A1AA] hover:bg-white/10 hover:text-[#F472B6]"
                  title="Attach photo"
                >
                  <ImageIcon className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowMusicPicker(true)}
                  className="flex h-8 w-8 items-center justify-center rounded-xl text-[#A1A1AA] hover:bg-white/10 hover:text-[#F472B6]"
                  title="Songs & Music"
                >
                  <Music2 className="h-4 w-4" />
                </button>
                {isNativePlatform() && (
                  <button
                    type="button"
                    onClick={handleNativeCamera}
                    className="flex h-8 w-8 items-center justify-center rounded-xl text-[#A1A1AA] hover:bg-white/10 hover:text-[#F472B6]"
                    title="Camera"
                  >
                    <Camera className="h-4 w-4" />
                  </button>
                )}

                <textarea
                  rows={1}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      sendMessage();
                    }
                  }}
                  placeholder={isTranscribing ? 'Transcribing…' : `Message ${profile.companionName}…`}
                  className="max-h-32 flex-1 resize-none bg-transparent py-1.5 px-1 text-sm text-white placeholder:text-[#A1A1AA] focus:outline-none"
                />

                <button
                  type="button"
                  onClick={() => toggleMicRecord(false)}
                  disabled={isTranscribing}
                  className={`flex h-8 w-8 items-center justify-center rounded-xl transition-colors ${
                    isRecording ? 'bg-red-500 text-white' : 'text-[#A1A1AA] hover:bg-white/10 hover:text-[#F472B6]'
                  }`}
                  title={isRecording ? 'Stop recording' : 'Record voice message'}
                >
                  {isTranscribing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className="h-4 w-4" />}
                </button>

                {isStreaming ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F472B6]/25 text-[#F472B6]"
                    title="Stop"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!prompt.trim() && !imageAttachment}
                    onClick={() => sendMessage()}
                    className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#DB2777] text-white hover:opacity-90 disabled:opacity-40 transition-opacity"
                    title="Send"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {showMusicPicker && (
        <CompanionMusicPicker
          companionName={profile.companionName}
          conversationId={conversation?.id ?? null}
          musicProvider={musicProvider}
          onClose={() => setShowMusicPicker(false)}
          onShareSong={handleShareSongToChat}
          onAskToSing={(promptText) => {
            setShowMusicPicker(false);
            void sendMessage(promptText);
          }}
          onCustomSongCreated={(item, lyrics) => {
            setShowMusicPicker(false);
            const nowIso = new Date().toISOString();
            const mediaPayload: CompanionMediaAttachment = {
              type: 'companion_media',
              mediaType: 'audio',
              items: [item],
              note: 'Original AI-generated singing track',
            };
            onMessagesChange((prev) => [
              ...prev,
              {
                id: -Date.now(),
                conversationId: conversation?.id ?? 0,
                role: 'assistant',
                content: lyrics
                  ? `Here's your custom song 🎤\n\n${lyrics}`
                  : `Here's your custom song 🎤`,
                status: 'completed',
                attachmentMetaJson: mediaPayload as unknown as MessageItem['attachmentMetaJson'],
                createdAt: nowIso,
              },
            ]);
          }}
          onToast={onToast}
        />
      )}

      {voiceCallActive && (
        <RealtimeVoiceOverlay
          open={voiceCallActive}
          mode="companion"
          characterName={profile.companionName}
          companionAvatarUrl={profile.avatarUrl}
          conversationId={conversation?.id ?? null}
          voiceSettings={voiceSettings}
          availableVoices={voices}
          activeVoiceId={profile.voiceId}
          locationLabel={
            [
              profile.locationCity || profile.currentLocation || profile.hometown,
              currentWeather?.ok ? `${Math.round(currentWeather.temperature)}°C` : null,
            ]
              .filter(Boolean)
              .join(' · ')
          }
          companionProfile={profile}
          onVoiceSettingsChange={(patch) => {
            const next = { ...voiceSettings, ...patch };
            setVoiceSettings(next);
            void authFetch('/api/companion/preferences', {
              method: 'PUT',
              body: JSON.stringify({
                voiceSpeed: String(next.voiceSpeed),
                voicePitch: String(next.voicePitch),
                voiceLanguage: next.voiceLanguage,
                voiceMode: next.voiceMode,
                autoVoiceReply: String(next.autoVoiceReply),
                voiceTone: next.voiceTone,
                voiceExpressiveness: String(next.voiceExpressiveness ?? 75),
                voiceDuration: next.voiceDuration || 'standard',
                voiceGender: next.voiceGender || 'female',
                voicePersonality: next.voicePersonality || 'sweet',
                voiceVolume: String(next.voiceVolume ?? 1),
                voiceAutoListen: String(next.voiceAutoListen ?? true),
                voiceInterruptible: String(next.voiceInterruptible ?? true),
                voiceNoiseReduction: String(next.voiceNoiseReduction ?? true),
                voiceEchoCancellation: String(next.voiceEchoCancellation ?? true),
                voiceLiveCaptions: String(next.voiceLiveCaptions ?? true),
                voiceEngineMode: next.voiceEngineMode || 'auto',
              }),
            }).catch(() => {});
          }}
          onVoiceIdChange={(voiceId) => {
            void quickUpdateProfile({ voiceId });
          }}
          onLocationUpdated={(nextProf, nextWeather) => {
            setProfile(nextProf);
            if (nextWeather) setCurrentWeather(nextWeather);
          }}
          onSaveTranscript={async (entries) => {
            if (entries.length === 0) return;
            const nowIso = new Date().toISOString();
            onMessagesChange((prev) => [
              ...prev,
              ...entries.map((e, i) => ({
                id: -Date.now() - i,
                conversationId: conversation?.id ?? 0,
                role: (e.speaker === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
                content: e.text,
                status: 'completed' as const,
                createdAt: nowIso,
              })),
            ]);
            onToast(`Added ${entries.length} voice transcript line(s) to chat.`);
          }}
          onClose={() => {
            stopAllCompanionAudio();
            setVoiceCallActive(false);
            setVoiceCallState('idle');
            setMicMuted(false);
          }}
          onToast={onToast}
        />
      )}

      {/* Fixed 5-item Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Companion navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex items-stretch justify-around border-t border-[#235475] bg-[#07111F]/95 backdrop-blur-md md:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        {(
          [
            { id: 'chat', label: 'Chat', icon: MessageCircleHeart },
            { id: 'world', label: 'World', icon: Globe2 },
            { id: 'life', label: 'Our Life', icon: Heart },
            { id: 'gallery', label: 'Gallery', icon: Images },
            { id: 'settings', label: 'Settings', icon: Settings2 },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`relative flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium transition-colors ${
                active ? 'text-[#00D9FF]' : 'text-[#94A3B8] active:text-[#F1F5F9]'
              }`}
            >
              {active && (
                <span className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-gradient-to-r from-[#00D9FF] to-[#EC4899]" />
              )}
              <Icon className={`h-5 w-5 ${active ? 'text-[#00D9FF]' : ''}`} />
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
