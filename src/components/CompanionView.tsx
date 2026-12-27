import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Clock,
  Globe2,
  Heart,
  ImagePlus,
  Images,
  Loader2,
  Menu,
  MessageCircleHeart,
  Mic,
  MoreVertical,
  Paperclip,
  Pause,
  Phone,
  PhoneOff,
  Play,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  Settings2,
  Smile,
  Square,
  Trash2,
  UserPlus,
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
import { pickImageNative, saveAndShareBlob, triggerHaptic } from '../lib/native.ts';
import type {
  ArtifactItem,
  ChatWallpaperSettings,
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
  ReplySnippet,
  VoiceEngineMode,
  VoicePersonalityPreset,
} from '../types.ts';
import { ArtifactCard } from './ArtifactCard.tsx';
import { ChatWallpaperModal } from './ChatWallpaperModal.tsx';
import { CompanionAvatar } from './CompanionAvatar.tsx';
import {
  AttachmentPickerSheet,
  MessageActionSheet,
  extractMessageReaction,
  extractReplySnippet,
  getDateKey,
  getDateSeparatorLabel,
} from './CompanionChatSheets.tsx';
import { CompanionGalleryPanel } from './CompanionGalleryPanel.tsx';
import { CompanionMediaMessage, ReadAloudButton } from './CompanionMediaMessage.tsx';
import { CompanionMusicPicker } from './CompanionMusicPicker.tsx';
import { CompanionOurLifePanel } from './CompanionOurLifePanel.tsx';
import { CompanionSettingsPanel } from './CompanionSettingsPanel.tsx';
import { CompanionWeatherCard } from './CompanionWeatherCard.tsx';
import { CompanionWorldPanel } from './CompanionWorldPanel.tsx';
import { CreateCompanionModal } from './CreateCompanionModal.tsx';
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

const DEFAULT_WALLPAPER_SETTINGS: ChatWallpaperSettings = {
  enabled: false,
  hasImage: false,
  scale: 1,
  posX: 50,
  posY: 50,
  blur: 0,
  dim: 28,
};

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
  galleryOnly: true,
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
    galleryOnly: rawPrefs.galleryOnly !== 'false',
  };
}

const EMOJI_GROUPS = [
  '😘', '💋', '❤️', '🫂', '🥰', '😊', '💕', '💖',
  '😍', '🤗', '😉', '🥺', '😂', '😄', '🌹', '✨',
  '🌸', '💫', '🌙', '☕', '🎶', '💌', '🔥', '💜',
];

const STARTER_CHIPS: Record<string, string[]> = {
  tanglish: [
    'Hi chellam',
    'Oru kiss kudu 😘',
    'Enna panra di?',
    'Un voice kekanum',
    'Tight hug kudu 🫂',
    'Love song anupu di',
  ],
  ta: [
    'ஹாய் செல்லம் 😘',
    'என்ன பண்ற?',
    'ஒரு முத்தம் குடு',
    'வாய்ஸ் மெசேஜ் அனுப்பு',
  ],
  en: [
    'Hey love 😘',
    'Miss you so much',
    'Send me a voice note',
    'Send me a Tamil love song',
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

function formatMsgTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function DeliveryTicks({ status, onRetry }: { status: MessageItem['status']; onRetry?: () => void }) {
  if (status === 'streaming') {
    return <Clock className="h-3 w-3 shrink-0 text-[#CBD5E1]/70" />;
  }
  if (status === 'error') {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onRetry?.();
        }}
        className="inline-flex items-center gap-0.5 text-rose-400 hover:text-rose-300"
        title="Tap to retry"
      >
        <AlertCircle className="h-3 w-3" />
      </button>
    );
  }
  return <CheckCheck className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />;
}

function TypingBubble({
  statusText,
  onCancel,
}: {
  statusText?: string | null;
  onCancel?: () => void;
}) {
  return (
    <div className="inline-flex items-center gap-2 py-0.5" role="status" aria-live="polite">
      <span className="inline-flex items-center gap-1" aria-hidden="true">
        <span className="h-1.5 w-1.5 rounded-full bg-[#EC4899] animate-bounce [animation-delay:-0.3s]" />
        <span className="h-1.5 w-1.5 rounded-full bg-[#EC4899] animate-bounce [animation-delay:-0.15s]" />
        <span className="h-1.5 w-1.5 rounded-full bg-[#EC4899] animate-bounce" />
      </span>
      {statusText && (
        <span className="text-[11px] text-[#F9A8D4]">{statusText}</span>
      )}
      {onCancel && statusText && (
        <button
          type="button"
          onClick={onCancel}
          className="ml-1 rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] text-white/80 hover:bg-white/20"
        >
          Stop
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
  const [showCreateModal, setShowCreateModal] = useState(false);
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

  // Wallpaper state
  const [wallpaperSettings, setWallpaperSettings] = useState<ChatWallpaperSettings>(DEFAULT_WALLPAPER_SETTINGS);
  const [wallpaperServerUrl, setWallpaperServerUrl] = useState<string | null>(null);
  const [wallpaperBlobUrl, setWallpaperBlobUrl] = useState<string | null>(null);
  const [showWallpaperModal, setShowWallpaperModal] = useState(false);

  // Composer & sheets state
  const [prompt, setPrompt] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [companionStatus, setCompanionStatus] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showAttachSheet, setShowAttachSheet] = useState(false);
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);
  const [showMusicPicker, setShowMusicPicker] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [replyTarget, setReplyTarget] = useState<ReplySnippet | null>(null);
  const [imageAttachment, setImageAttachment] = useState<{
    name: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
    data: string;
    previewUrl: string;
    file?: File;
  } | null>(null);

  // Message actions, multi-select & search state
  const [actionMsg, setActionMsg] = useState<MessageItem | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [swipeState, setSwipeState] = useState<{ id: number; dx: number } | null>(null);

  // Voice conversation & inline recorder state
  const [isRecording, setIsRecording] = useState(false);
  const [isRecPaused, setIsRecPaused] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [recLevels, setRecLevels] = useState<number[]>(() => Array(20).fill(14));
  const [recPreviewBlob, setRecPreviewBlob] = useState<Blob | null>(null);
  const [recPreviewUrl, setRecPreviewUrl] = useState<string | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [voiceCallActive, setVoiceCallActive] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [, setVoiceCallState] = useState<'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking'>('idle');
  const [, setSpeakingMsgId] = useState<number | null>(null);
  const [ttsFallbackMsgIds, setTtsFallbackMsgIds] = useState<Set<number>>(new Set());

  const abortRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const msgRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const emojiRef = useRef<HTMLDivElement | null>(null);
  const headerMenuRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const touchOriginRef = useRef<{ id: number; x: number; y: number } | null>(null);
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
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    };
  }, []);

  // Load saved wallpaper from backend (permanent across restarts & devices)
  const loadWallpaper = useCallback(async () => {
    try {
      const res = await authFetch('/api/companion/wallpaper');
      if (!res.ok) return;
      const data = await res.json();
      if (data?.settings) setWallpaperSettings(data.settings as ChatWallpaperSettings);
      if (data?.fileUrl) {
        setWallpaperServerUrl(data.fileUrl as string);
        const imgRes = await authFetch(data.fileUrl as string);
        if (imgRes.ok) {
          const blob = await imgRes.blob();
          if (blob.size > 0) {
            const url = URL.createObjectURL(blob);
            setWallpaperBlobUrl((prev) => {
              if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
              return url;
            });
          }
        }
      } else {
        setWallpaperServerUrl(null);
        setWallpaperBlobUrl((prev) => {
          if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
          return null;
        });
      }
    } catch {
      // keep default navy background silently
    }
  }, []);

  const handleResetWallpaperDirect = useCallback(async () => {
    try {
      const res = await authFetch('/api/companion/wallpaper', { method: 'DELETE' });
      if (!res.ok) throw new Error('Reset failed');
      setWallpaperSettings(DEFAULT_WALLPAPER_SETTINGS);
      setWallpaperServerUrl(null);
      setWallpaperBlobUrl((prev) => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return null;
      });
      onToast('Chat wallpaper reset to default.');
    } catch {
      onToast('Could not reset wallpaper.', 'error');
    }
  }, [onToast]);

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
      if (!res.ok) throw new Error(data.error || 'Could not load AI Companion.');
      setPersonalities(data.personalities || []);
      setVoices(data.voices || []);
      setPresetAvatars(data.presetAvatars || []);
      if (data.imageProvider) setImageProvider(data.imageProvider);
      if (data.musicProvider) setMusicProvider(data.musicProvider);
      const loadedList = Array.isArray(data.companions) ? (data.companions as CompanionProfile[]) : [];

      if (!data.profile) {
        setProfile(null);
        setCompanions(loadedList);
        setWorlds([]);
        setActiveWorldId(null);
        setActiveWorld(null);
        setAvatarHistory([]);
        setFamilyMembers([]);
        setCharacterMemories([]);
        setCurrentWeather(null);
        setWallpaperSettings(DEFAULT_WALLPAPER_SETTINGS);
        setWallpaperServerUrl(null);
        setWallpaperBlobUrl((prev) => {
          if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
          return null;
        });
        return;
      }

      const loadedProfile = data.profile as CompanionProfile;
      setProfile(loadedProfile);
      setLinkHometownLocation(data.preferences?.linkHometownLocation !== 'false');
      if (loadedList.length > 0) {
        setCompanions(loadedList);
      } else {
        authFetch('/api/companions')
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (d?.companions) setCompanions(d.companions);
            else setCompanions([loadedProfile]);
          })
          .catch(() => setCompanions([loadedProfile]));
      }
      setVoiceSettings(parseClientVoiceSettings(data.preferences));
      setPersonalitySettings(parseClientPersonalitySettings(data.preferences));
      setAvatarHistory(data.avatarHistory || []);
      setFamilyMembers(data.familyMembers || []);
      setCharacterMemories(data.characterMemories || []);
      setWorlds(Array.isArray(data.worlds) ? data.worlds : []);
      setActiveWorldId(data.activeWorldId || null);
      setActiveWorld(data.activeWorld || null);
      const city = loadedProfile.locationCity || loadedProfile.currentLocation || loadedProfile.hometown;
      if (city) {
        void refreshHeaderWeather(city, false);
      } else {
        setCurrentWeather(null);
      }
      void loadWallpaper();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load AI Companion.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast, refreshHeaderWeather, loadWallpaper]);

  const handleCompanionCreated = useCallback(
    (created: CompanionProfile, nextList: CompanionProfile[]) => {
      setShowCreateModal(false);
      setProfile(created);
      setCompanions(nextList.length > 0 ? nextList : [created]);
      setActiveTab('chat');
      void loadCompanionData();
    },
    [loadCompanionData]
  );

  const handleSwitchCompanion = useCallback(
    async (targetId: number) => {
      if (profile?.id === targetId) return;
      try {
        const res = await authFetch(`/api/companions/${targetId}/activate`, { method: 'POST' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not switch companion.');
        setActiveTab('chat');
        await loadCompanionData();
        onToast(`Switched to ${data.profile?.companionName || 'companion'}.`);
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Could not switch companion.', 'error');
      }
    },
    [profile?.id, loadCompanionData, onToast]
  );

  useEffect(() => {
    loadCompanionData();
  }, [loadCompanionData]);

  useEffect(() => {
    if (activeTab === 'chat' && !searchOpen) {
      scrollEndRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
    }
  }, [messages.length, isStreaming, activeTab, searchOpen]);

  useEffect(() => {
    const onOutside = (ev: MouseEvent) => {
      if (emojiRef.current && !emojiRef.current.contains(ev.target as Node)) setShowEmoji(false);
      if (headerMenuRef.current && !headerMenuRef.current.contains(ev.target as Node)) setShowHeaderMenu(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  // In-chat search matches
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return messages.filter((m) => (m.content || '').toLowerCase().includes(q)).map((m) => m.id);
  }, [messages, searchQuery]);

  useEffect(() => {
    if (searchMatches.length === 0) {
      setActiveMatchIdx(0);
      return;
    }
    const targetId = searchMatches[activeMatchIdx % searchMatches.length];
    const el = msgRefs.current.get(targetId);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeMatchIdx, searchMatches]);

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
        onToast('Voice audio unavailable right now.', 'info');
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

  const findPrecedingUserPrompt = useCallback(
    (assistantMsgId: number): string | null => {
      const idx = messages.findIndex((m) => m.id === assistantMsgId);
      if (idx <= 0) return null;
      for (let i = idx - 1; i >= 0; i--) {
        if (messages[i].role === 'user' && messages[i].content.trim()) {
          return messages[i].content.trim();
        }
      }
      return null;
    },
    [messages]
  );

  const sendMessage = async (
    textOverride?: string,
    speakReply = false,
    fromMicVoiceNote = false,
    opts?: { regenerateFromMessageId?: number; replaceAssistantId?: number }
  ) => {
    const text = (textOverride ?? prompt).trim();
    const isReplacing = opts?.replaceAssistantId !== undefined;
    if ((!text && !imageAttachment) || isStreaming || !profile) return;
    void triggerHaptic('light');

    const currentImage = isReplacing ? null : imageAttachment;
    const currentReply = isReplacing ? null : replyTarget;
    if (!textOverride && !isReplacing) setPrompt('');
    if (!isReplacing) {
      setImageAttachment(null);
      setReplyTarget(null);
    }
    setShowEmoji(false);
    setLastFailedPrompt(null);

    const tempUserId = -Date.now();
    const tempAssistantId = isReplacing ? opts!.replaceAssistantId! : tempUserId - 1;
    const nowIso = new Date().toISOString();

    const userMeta =
      currentImage || currentReply
        ? {
            ...(currentImage ? { type: 'image', name: currentImage.name, mimeType: currentImage.mimeType } : {}),
            ...(currentReply ? { replyTo: currentReply } : {}),
          }
        : null;

    if (isReplacing) {
      onMessagesChange((prev) =>
        prev.map((m) =>
          m.id === tempAssistantId
            ? {
                ...m,
                content: '',
                status: 'streaming',
                attachmentMetaJson: null,
                artifactsJson: null,
              }
            : m
        )
      );
    } else {
      onMessagesChange((prev) => [
        ...prev,
        {
          id: tempUserId,
          conversationId: conversation?.id ?? 0,
          role: 'user',
          content: text,
          status: 'completed',
          attachmentMetaJson: userMeta as MessageItem['attachmentMetaJson'],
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
    }

    setIsStreaming(true);
    setCompanionStatus(null);
    const controller = new AbortController();
    abortRef.current = controller;

    let finalReply = '';
    let resolvedConvId = conversation?.id;
    let resolvedMsgId = tempAssistantId;
    let receivedMediaAudio = false;
    let streamFailed = false;
    let receivedDone = false;

    try {
      const promptWithReply = currentReply
        ? `[Replying to "${currentReply.content.slice(0, 140)}"]\n${text}`
        : text;
      const res = await authFetch('/api/chat/stream', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          conversationId: conversation?.id,
          prompt: promptWithReply,
          mode: 'instant',
          assistantType: 'companion',
          model: 'helium-companion',
          companionPersonality: profile.personalityType,
          companionLanguage: profile.preferredLanguage,
          regenerateFromMessageId: opts?.regenerateFromMessageId,
          imageAttachment: currentImage
            ? { mimeType: currentImage.mimeType, data: currentImage.data, name: currentImage.name }
            : null,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error('Could not reach reply right now.');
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
              stepLower.includes('song')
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
            if (weatherPayload.weather) setCurrentWeather(weatherPayload.weather);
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
            receivedDone = true;
            setCompanionStatus(null);
            const saved = payload.message as MessageItem;
            resolvedMsgId = saved.id;
            if (saved.status === 'error' || saved.status === 'interrupted') {
              streamFailed = true;
              setLastFailedPrompt(text);
            }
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
            onMessagesChange((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? { ...m, content: `Message failed. Tap to retry 💕`, status: 'error' }
                  : m
              )
            );
          }
        }
      }

      if (!receivedDone && !streamFailed && !controller.signal.aborted) {
        streamFailed = true;
        setLastFailedPrompt(text);
        if (!finalReply.trim()) {
          onMessagesChange((prev) =>
            prev.map((m) =>
              m.id === tempAssistantId
                ? { ...m, content: 'Incomplete reply. Tap to retry.', status: 'error' }
                : m
            )
          );
        } else {
          onMessagesChange((prev) =>
            prev.map((m) =>
              m.id === tempAssistantId
                ? { ...m, status: 'interrupted' }
                : m
            )
          );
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
          setCompanionStatus('Recording voice note…');
          const saved = await attachSavedVoiceReply(finalReply, resolvedMsgId, resolvedConvId ?? null);
          setCompanionStatus(null);
          if (!saved) await playTtsForText(finalReply, resolvedMsgId, speakReply);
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
            m.id === tempAssistantId ? { ...m, status: 'interrupted', content: m.content || 'Stopped' } : m
          )
        );
      } else {
        setLastFailedPrompt(text);
        onMessagesChange((prev) =>
          prev.map((m) =>
            m.id === tempAssistantId ? { ...m, content: 'Connection lost. Tap to retry.', status: 'error' } : m
          )
        );
      }
      if (voiceCallActiveRef.current) setVoiceCallState('idle');
    } finally {
      setIsStreaming(false);
      setCompanionStatus(null);
      abortRef.current = null;
    }
  };

  const handleRetryOrRegenerate = async (msg: MessageItem) => {
    if (isStreaming || msg.role !== 'assistant') return;
    const preceding = findPrecedingUserPrompt(msg.id) || lastFailedPrompt;
    if (!preceding) return;
    await sendMessage(preceding, false, false, {
      regenerateFromMessageId: msg.id > 0 ? msg.id : undefined,
      replaceAssistantId: msg.id,
    });
  };

  // Upload photo, GIF, video, or audio directly to private Gallery and persist as a WhatsApp-style user bubble
  const uploadAndSendMedia = async (file: File, mediaType: 'image' | 'video' | 'audio', caption = '') => {
    if (!profile || uploadingMedia) return;
    setUploadingMedia(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('category', mediaType === 'audio' ? 'voice_messages' : 'shared_images');
      fd.append('caption', caption);
      const upRes = await authFetch('/api/companion/gallery/upload', { method: 'POST', body: fd });
      const upData = await upRes.json();
      if (!upRes.ok || !upData.item) throw new Error(upData.error || 'Upload failed.');
      const galleryItem = upData.item as CompanionGalleryItem;

      const msgRes = await authFetch('/api/companion/messages/media', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: conversation?.id ?? null,
          role: 'user',
          content: caption,
          galleryItemId: galleryItem.id,
          mediaType,
          replyTo: replyTarget,
        }),
      });
      const msgData = await msgRes.json();
      if (!msgRes.ok || !msgData.message) throw new Error(msgData.error || 'Could not send media.');

      if (!conversation?.id && msgData.conversationId) {
        onConversationCreated(msgData.conversationId);
      }
      onMessagesChange((prev) => [...prev, msgData.message as MessageItem]);
      setReplyTarget(null);
      onToast(mediaType === 'video' ? 'Video sent.' : mediaType === 'audio' ? 'Audio sent.' : 'Photo sent.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to upload media.', 'error');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleDocumentUpload = async (file: File) => {
    setUploadingMedia(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await authFetch('/api/documents/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Document upload failed.');
      onToast(`Uploaded "${file.name}".`);
      void sendMessage(`I just shared a document: ${file.name}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Document upload failed.', 'error');
    } finally {
      setUploadingMedia(false);
    }
  };

  // Message actions: reaction, delete, bulk-delete, save, share, forward
  const handleReactMessage = async (msg: MessageItem, emoji: string | null) => {
    const prevMeta = (msg.attachmentMetaJson || {}) as Record<string, unknown>;
    onMessagesChange((prev) =>
      prev.map((m) =>
        m.id === msg.id
          ? {
              ...m,
              attachmentMetaJson: { ...prevMeta, reaction: emoji } as unknown as MessageItem['attachmentMetaJson'],
            }
          : m
      )
    );
    if (msg.id > 0) {
      try {
        await authFetch(`/api/messages/${msg.id}/reaction`, {
          method: 'PATCH',
          body: JSON.stringify({ reaction: emoji }),
        });
      } catch {
        onToast('Could not save reaction.', 'error');
      }
    }
  };

  const handleDeleteMessage = async (msg: MessageItem) => {
    onMessagesChange((prev) => prev.filter((m) => m.id !== msg.id));
    if (msg.id > 0) {
      try {
        const res = await authFetch(`/api/messages/${msg.id}`, { method: 'DELETE' });
        if (!res.ok) throw new Error('Delete failed');
        onToast('Message deleted.');
      } catch {
        onToast('Could not delete message from server.', 'error');
      }
    }
  };

  const handleBulkDeleteSelected = async () => {
    const ids = Array.from(selectedIds).filter((id) => id > 0);
    if (selectedIds.size === 0) return;
    onMessagesChange((prev) => prev.filter((m) => !selectedIds.has(m.id)));
    setSelectedIds(new Set());
    setSelectMode(false);
    if (ids.length > 0) {
      try {
        const res = await authFetch('/api/messages/bulk-delete', {
          method: 'POST',
          body: JSON.stringify({ ids }),
        });
        if (!res.ok) throw new Error('Delete failed');
        onToast(`Deleted ${ids.length} message${ids.length === 1 ? '' : 's'}.`);
      } catch {
        onToast('Could not delete selected messages.', 'error');
      }
    }
  };

  const handleForwardMessage = async (msg: MessageItem) => {
    const text = msg.content || `Shared from ${profile?.companionName || 'AI Companion'}'s chat`;
    try {
      if (navigator.share) {
        await navigator.share({ text });
      } else {
        await navigator.clipboard.writeText(text);
        onToast('Copied message to forward.');
      }
    } catch {
      // dismissed
    }
  };

  const handleSaveOrShareMediaItem = async (item: CompanionGalleryItem, share: boolean) => {
    try {
      const res = await authFetch(item.fileUrl);
      if (!res.ok) throw new Error('Unavailable');
      const blob = await res.blob();
      const mime = (item.mimeType || '').toLowerCase();
      const ext = mime.includes('gif')
        ? 'gif'
        : mime.includes('png')
          ? 'png'
          : mime.includes('webp')
            ? 'webp'
            : mime.includes('webm')
              ? 'webm'
              : item.mediaType === 'video'
                ? 'mp4'
                : item.mediaType === 'audio'
                  ? 'webm'
                  : 'jpg';
      await saveAndShareBlob({
        blob,
        filename: `companion_media_${item.id}.${ext}`,
        title: item.caption || 'Shared media',
        share,
      });
      onToast(share ? 'Opened share sheet.' : 'Saved to device.');
    } catch {
      onToast('Could not save media file.', 'error');
    }
  };

  // Recorder helpers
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
      // Save real voice note bubble for user when sent from chat composer
      if (!autoSendVoiceTurn && profile) {
        const ext = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : 'webm';
        const voiceFile = new File([blob], `voice_${Date.now()}.${ext}`, { type: blob.type || 'audio/webm' });
        await uploadAndSendMedia(voiceFile, 'audio', '');
      }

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
      if (!res.ok) return;
      const transcript = String(data.transcript || '').trim();
      if (!transcript) {
        if (autoSendVoiceTurn) {
          onToast('No speech detected.');
          setVoiceCallState('idle');
        }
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
    } catch {
      if (autoSendVoiceTurn) setVoiceCallState('idle');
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
      onToast('Microphone is muted.');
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
          const nextBars = Array.from({ length: 20 }, (_, i) => {
            const val = dataArr[i % dataArr.length] ?? 0;
            return Math.max(14, Math.min(100, Math.round((val / 255) * 100)));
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
          onToast('Recording was too short.');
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
      onToast('Microphone permission is required.', 'error');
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
      };
      onMessagesChange((prev) => [
        ...prev,
        {
          id: -Date.now(),
          conversationId: conversation?.id ?? 0,
          role: 'assistant',
          content: '',
          status: 'completed',
          attachmentMetaJson: mediaPayload as unknown as MessageItem['attachmentMetaJson'],
          createdAt: nowIso,
        },
      ]);
      onToast(`Shared "${song.title}".`);
    } catch {
      onToast('Could not share song.', 'error');
    }
  };

  const handleGalleryFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (galleryInputRef.current) galleryInputRef.current.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      onToast('Please choose a PNG, JPEG, WebP, or GIF.', 'error');
      return;
    }
    // Send GIFs directly as WhatsApp animated media bubbles; stage images with optional caption
    if (file.type === 'image/gif') {
      void uploadAndSendMedia(file, 'image', '');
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
        file,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleCameraTrigger = async () => {
    if (isNativePlatform()) {
      try {
        const captured = await pickImageNative('camera');
        if (captured) setImageAttachment(captured);
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Camera cancelled.', 'info');
      }
      return;
    }
    cameraInputRef.current?.click();
  };

  const handleBubbleTouchStart = (msg: MessageItem, e: React.TouchEvent) => {
    if (selectMode) return;
    const t = e.touches[0];
    touchOriginRef.current = { id: msg.id, x: t.clientX, y: t.clientY };
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      void triggerHaptic('medium');
      setActionMsg(msg);
      touchOriginRef.current = null;
    }, 480);
  };

  const handleBubbleTouchMove = (msg: MessageItem, e: React.TouchEvent) => {
    const origin = touchOriginRef.current;
    if (!origin || origin.id !== msg.id) return;
    const t = e.touches[0];
    const dx = t.clientX - origin.x;
    const dy = t.clientY - origin.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    }
    if (dx > 8 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      setSwipeState({ id: msg.id, dx: Math.min(72, dx) });
    }
  };

  const handleBubbleTouchEnd = (msg: MessageItem) => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (swipeState && swipeState.id === msg.id && swipeState.dx >= 52) {
      void triggerHaptic('light');
      setReplyTarget({
        id: msg.id,
        role: msg.role,
        content: (msg.content || 'Media message').slice(0, 120),
      });
    }
    setSwipeState(null);
    touchOriginRef.current = null;
  };

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 180);
  };

  const toggleSelectMessage = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const activeWallpaperUrl = wallpaperBlobUrl || null;
  const showCustomWallpaper = Boolean(wallpaperSettings.enabled && wallpaperSettings.hasImage && activeWallpaperUrl);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center bg-[#071018] text-xs text-[#94A3B8]">
        Loading AI Companion…
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="flex h-full flex-col overflow-hidden bg-[#071018] text-[#F1F5F9]">
        <header className="flex h-[56px] min-h-[56px] shrink-0 items-center gap-2 border-b border-white/10 bg-[#0B192B] px-3 sm:px-4">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open menu"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#CBD5E1] hover:bg-white/10 lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#00D9FF]/25 to-[#EC4899]/25 text-[#EC4899] ring-1 ring-white/10">
              <MessageCircleHeart className="h-4 w-4" />
            </div>
            <h1 className="truncate font-display text-[15px] font-semibold text-[#F1F5F9]">
              AI Companion
            </h1>
          </div>
        </header>

        <main className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
          <div className="flex h-20 w-20 items-center justify-center rounded-3xl border border-[#235475] bg-gradient-to-br from-[#0B192B] via-[#12263F] to-[#261831] shadow-2xl">
            <MessageCircleHeart className="h-10 w-10 text-[#EC4899]" />
          </div>
          <h2 className="mt-5 font-display text-xl font-semibold text-[#F1F5F9]">
            AI Companion
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#94A3B8]">
            Create your own custom AI companion with your chosen name, personality, language, voice, and photo. Nothing is pre-created until you confirm.
          </p>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#00D9FF] to-[#EC4899] px-5 py-2.5 text-sm font-semibold text-[#030B16] shadow-lg transition-opacity hover:opacity-90"
          >
            <UserPlus className="h-4 w-4" />
            <span>Create Companion</span>
          </button>
        </main>

        <CreateCompanionModal
          open={showCreateModal}
          personalities={personalities}
          voices={voices}
          onClose={() => setShowCreateModal(false)}
          onCreated={handleCompanionCreated}
          onToast={onToast}
        />
      </div>
    );
  }

  const starterKey =
    profile.preferredLanguage === 'ta'
      ? 'ta'
      : profile.preferredLanguage === 'en'
        ? 'en'
        : 'tanglish';

  const statusCity = profile.locationCity || profile.currentLocation || profile.hometown;
  const statusLine = isStreaming
    ? 'typing…'
    : activeTab === 'chat'
      ? 'online'
      : statusCity
        ? `Age ${profile.characterAge} · ${statusCity}`
        : `Age ${profile.characterAge}`;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#071018] text-[#F1F5F9]">
      {/* Hidden file pickers for WhatsApp-style Attachment Menu */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={handleGalleryFilePick}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleGalleryFilePick}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (videoInputRef.current) videoInputRef.current.value = '';
          if (f) void uploadAndSendMedia(f, 'video', '');
        }}
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (audioInputRef.current) audioInputRef.current.value = '';
          if (f) void uploadAndSendMedia(f, 'audio', '');
        }}
      />
      <input
        ref={docInputRef}
        type="file"
        accept=".pdf,.txt,.md,.doc,.docx,.csv,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (docInputRef.current) docInputRef.current.value = '';
          if (f) void handleDocumentUpload(f);
        }}
      />

      {/* HEADER — Multi-select mode OR Compact Single-Row WhatsApp Header (56px) */}
      {selectMode && activeTab === 'chat' ? (
        <header className="flex h-[56px] min-h-[56px] shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#0B192B] px-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectMode(false);
                setSelectedIds(new Set());
              }}
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#F1F5F9] hover:bg-white/10"
              aria-label="Cancel selection"
            >
              <X className="h-5 w-5" />
            </button>
            <span className="text-sm font-semibold tabular-nums">{selectedIds.size} selected</span>
          </div>
          <button
            type="button"
            disabled={selectedIds.size === 0}
            onClick={handleBulkDeleteSelected}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-rose-500/20 px-3.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/30 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete</span>
          </button>
        </header>
      ) : (
        <header className="relative z-20 flex h-[56px] min-h-[56px] w-full shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#0B192B] px-2 sm:px-4">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="Open menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#CBD5E1] hover:bg-white/10 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'chat' ? 'settings' : 'chat')}
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
            >
              <CompanionAvatar avatarUrl={profile.avatarUrl} name={profile.companionName} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-[15px] font-semibold leading-tight text-[#F1F5F9]">
                  {profile.companionName}
                </p>
                <p className={`truncate text-[11px] leading-tight ${isStreaming ? 'text-[#EC4899]' : 'text-[#94A3B8]'}`}>
                  {statusLine}
                </p>
              </div>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            {/* Voice Call */}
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
              className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                voiceCallActive ? 'bg-[#EC4899] text-white' : 'text-[#F1F5F9] hover:bg-white/10'
              }`}
              aria-label={voiceCallActive ? 'End voice call' : `Call ${profile.companionName}`}
              title={voiceCallActive ? 'End voice call' : `Call ${profile.companionName}`}
            >
              {voiceCallActive ? <PhoneOff className="h-5 w-5" /> : <Phone className="h-5 w-5" />}
            </button>

            {/* In-chat Search */}
            {activeTab === 'chat' && (
              <button
                type="button"
                onClick={() => {
                  setSearchOpen((v) => !v);
                  if (searchOpen) setSearchQuery('');
                }}
                className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                  searchOpen ? 'bg-white/10 text-[#00D9FF]' : 'text-[#F1F5F9] hover:bg-white/10'
                }`}
                aria-label="Search chat"
                title="Search messages"
              >
                <Search className="h-5 w-5" />
              </button>
            )}

            {/* More Menu */}
            <div ref={headerMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setShowHeaderMenu((v) => !v)}
                className="flex h-10 w-10 items-center justify-center rounded-full text-[#F1F5F9] hover:bg-white/10"
                aria-label="More options"
              >
                <MoreVertical className="h-5 w-5" />
              </button>

              {showHeaderMenu && (
                <div className="absolute right-0 top-12 z-40 w-52 overflow-hidden rounded-2xl border border-white/10 bg-[#0B192B] py-1.5 text-sm shadow-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      setShowHeaderMenu(false);
                      setShowWallpaperModal(true);
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[#F1F5F9] hover:bg-white/10"
                  >
                    <ImagePlus className="h-4 w-4 text-[#EC4899]" />
                    <span>Chat Wallpaper</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowHeaderMenu(false);
                      onNewConversation();
                      setActiveTab('chat');
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[#F1F5F9] hover:bg-white/10"
                  >
                    <Plus className="h-4 w-4 text-[#00D9FF]" />
                    <span>New Chat</span>
                  </button>
                  {activeTab === 'chat' && messages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowHeaderMenu(false);
                        setSelectMode(true);
                        setSelectedIds(new Set());
                      }}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[#F1F5F9] hover:bg-white/10"
                    >
                      <Check className="h-4 w-4 text-[#CBD5E1]" />
                      <span>Select Messages</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowHeaderMenu(false);
                      setShowCreateModal(true);
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[#F1F5F9] hover:bg-white/10"
                  >
                    <UserPlus className="h-4 w-4 text-[#00D9FF]" />
                    <span>Create Companion</span>
                  </button>
                  {companions.length > 1 && (
                    <div className="my-1 border-t border-white/10 px-4 py-2">
                      <p className="mb-1 text-[10px] text-[#94A3B8]">Switch Companion</p>
                      <div className="flex flex-col gap-1">
                        {companions.map((c) => {
                          const isActiveComp = c.id === profile.id;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setShowHeaderMenu(false);
                                void handleSwitchCompanion(c.id);
                              }}
                              className={`flex items-center justify-between rounded-lg px-2 py-1 text-left text-xs transition-colors ${
                                isActiveComp
                                  ? 'bg-[#302039] font-semibold text-[#F9A8D4]'
                                  : 'text-[#CBD5E1] hover:bg-white/10'
                              }`}
                            >
                              <span className="truncate">{c.companionName}</span>
                              {isActiveComp && <Check className="h-3 w-3 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div className="my-1 border-t border-white/10 px-4 py-2">
                    <label className="mb-1 block text-[10px] text-[#94A3B8]">Language</label>
                    <select
                      value={profile.preferredLanguage}
                      onChange={(e) => {
                        void quickUpdateProfile({
                          preferredLanguage: e.target.value as CompanionProfile['preferredLanguage'],
                        });
                        setShowHeaderMenu(false);
                      }}
                      className="w-full rounded-lg bg-[#142C45] px-2 py-1.5 text-xs text-white focus:outline-none"
                    >
                      <option value="tanglish">Tanglish</option>
                      <option value="ta">தமிழ்</option>
                      <option value="en">English</option>
                      <option value="auto">Auto</option>
                    </select>
                  </div>
                  {conversation && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowHeaderMenu(false);
                        void onDeleteConversation(conversation.id);
                      }}
                      className="flex w-full items-center gap-2.5 border-t border-white/10 px-4 py-2.5 text-left text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>Delete Chat</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>
      )}

      {/* Slim In-Chat Search Bar */}
      {searchOpen && activeTab === 'chat' && (
        <div className="flex shrink-0 items-center gap-2 border-b border-white/10 bg-[#0B192B] px-3 py-2">
          <Search className="h-4 w-4 shrink-0 text-[#94A3B8]" />
          <input
            autoFocus
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setActiveMatchIdx(0);
            }}
            placeholder="Search messages…"
            className="min-w-0 flex-1 bg-transparent text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none"
          />
          {searchQuery && (
            <span className="shrink-0 text-[11px] text-[#94A3B8] tabular-nums">
              {searchMatches.length === 0 ? '0' : `${(activeMatchIdx % searchMatches.length) + 1}/${searchMatches.length}`}
            </span>
          )}
          {searchMatches.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => setActiveMatchIdx((i) => (i - 1 + searchMatches.length) % searchMatches.length)}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#CBD5E1] hover:bg-white/10"
                aria-label="Previous match"
              >
                <ChevronUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setActiveMatchIdx((i) => (i + 1) % searchMatches.length)}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#CBD5E1] hover:bg-white/10"
                aria-label="Next match"
              >
                <ChevronDown className="h-4 w-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery('');
            }}
            className="flex h-7 w-7 items-center justify-center rounded-full text-[#94A3B8] hover:bg-white/10 hover:text-white"
            aria-label="Close search"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Desktop Companion Switcher & Navigation */}
      <div className="hidden md:block">
        <VektorDreamBar
          companions={companions.length > 0 ? companions : [profile]}
          activeCompanion={profile}
          activeWorldName={activeWorld?.name || null}
          onSelectCompanion={(nextProfile, nextList) => {
            setProfile(nextProfile);
            setCompanions(nextList);
            void loadCompanionData();
          }}
          onOpenWorldTab={() => setActiveTab('world')}
          onOpenOurLifeTab={() => setActiveTab('life')}
          onOpenCreateCompanion={() => setShowCreateModal(true)}
          onToast={onToast}
        />
      </div>

      <nav className="hidden shrink-0 items-center gap-1 overflow-x-auto border-b border-white/10 bg-[#0B192B] px-4 md:flex">
        {(
          [
            { id: 'chat', label: 'Chat', icon: MessageCircleHeart },
            { id: 'world', label: `${profile.companionName}'s World`, icon: Globe2 },
            { id: 'life', label: 'Our Life', icon: Heart },
            { id: 'gallery', label: `${profile.companionName}'s Gallery`, icon: Images },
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
                  ? 'border-[#EC4899] text-[#F9A8D4]'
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
        <div className="flex-1 overflow-hidden bg-[#071018]">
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
            wallpaperSettings={wallpaperSettings}
            wallpaperPreviewUrl={activeWallpaperUrl}
            onOpenWallpaperPicker={() => setShowWallpaperModal(true)}
            onResetWallpaper={handleResetWallpaperDirect}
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
          <div className="relative flex-1 overflow-hidden bg-[#071018]">
            {/* Custom Wallpaper strictly behind chat messages */}
            {showCustomWallpaper && activeWallpaperUrl && (
              <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
                <img
                  src={activeWallpaperUrl}
                  alt=""
                  aria-hidden="true"
                  className="h-full w-full object-cover"
                  style={{
                    objectPosition: `${wallpaperSettings.posX}% ${wallpaperSettings.posY}%`,
                    transform: `scale(${wallpaperSettings.scale})`,
                    transformOrigin: `${wallpaperSettings.posX}% ${wallpaperSettings.posY}%`,
                    filter: wallpaperSettings.blur > 0 ? `blur(${wallpaperSettings.blur}px)` : undefined,
                  }}
                />
                <div
                  className="absolute inset-0"
                  style={{ backgroundColor: `rgba(7, 16, 24, ${wallpaperSettings.dim / 100})` }}
                />
              </div>
            )}

            {/* Scrollable Messages */}
            <div
              ref={scrollContainerRef}
              onScroll={handleScroll}
              className="relative z-10 h-full overflow-y-auto overflow-x-hidden px-2.5 py-3 sm:px-4"
            >
              <div className="mx-auto max-w-2xl space-y-1.5">
                {messages.length === 0 ? (
                  <div className="flex flex-col items-center py-10 text-center">
                    <CompanionAvatar avatarUrl={profile.avatarUrl} name={profile.companionName} size="xl" />
                    <h2 className="mt-4 font-display text-lg font-semibold text-[#F1F5F9]">
                      {profile.companionName} ❤️
                    </h2>
                    <p className="mt-1 max-w-xs text-xs text-[#94A3B8]">
                      Chat naturally in Tamil, Tanglish, or English — send photos, voice notes, or start a call anytime.
                    </p>
                    <div className="mt-5 flex max-w-md flex-wrap justify-center gap-2">
                      {STARTER_CHIPS[starterKey].map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => sendMessage(chip)}
                          className="rounded-full bg-[#0B192B]/90 px-3.5 py-2 text-xs text-[#F1F5F9] shadow-sm hover:bg-[#302039] transition-colors"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg, idx) => {
                    const isUser = msg.role === 'user';
                    const media = getCompanionMedia(msg);
                    const weatherAtt = getCompanionWeather(msg);
                    const reaction = extractMessageReaction(msg);
                    const replySnippet = extractReplySnippet(msg);
                    const needsReadAloud = ttsFallbackMsgIds.has(msg.id);
                    const prevMsg = idx > 0 ? messages[idx - 1] : null;
                    const showDateSep = !prevMsg || getDateKey(prevMsg.createdAt) !== getDateKey(msg.createdAt);
                    const sameSenderAsPrev = Boolean(prevMsg && !showDateSep && prevMsg.role === msg.role);
                    const hasText = Boolean(msg.content && msg.content.trim().length > 0);
                    const isAudioOnly = Boolean(
                      media &&
                        !hasText &&
                        media.items.every((it) => it.mediaType === 'audio') &&
                        (!media.songs || media.songs.length === 0)
                    );
                    const isVisualOnly = Boolean(
                      media &&
                        !hasText &&
                        media.items.some((it) => it.mediaType === 'image' || it.mediaType === 'video') &&
                        !isAudioOnly
                    );
                    const isSelected = selectedIds.has(msg.id);
                    const isSearchMatch =
                      searchQuery.trim().length > 0 && searchMatches.includes(msg.id);
                    const isActiveMatch =
                      isSearchMatch && searchMatches[activeMatchIdx % searchMatches.length] === msg.id;
                    const swipeDx = swipeState?.id === msg.id ? swipeState.dx : 0;

                    return (
                      <Fragment key={msg.id}>
                        {showDateSep && (
                          <div className="my-2.5 flex justify-center">
                            <span className="rounded-full bg-[#0B192B]/85 px-3 py-0.5 text-[11px] font-medium text-[#CBD5E1] backdrop-blur-sm">
                              {getDateSeparatorLabel(msg.createdAt)}
                            </span>
                          </div>
                        )}

                        <div
                          ref={(el) => {
                            if (el) msgRefs.current.set(msg.id, el);
                            else msgRefs.current.delete(msg.id);
                          }}
                          onClick={() => {
                            if (selectMode) toggleSelectMessage(msg.id);
                          }}
                          className={`group relative flex items-end gap-2 ${sameSenderAsPrev ? 'mt-0.5' : 'mt-2'} ${
                            isUser ? 'justify-end' : 'justify-start'
                          } ${isSelected ? 'rounded-xl bg-[#EC4899]/15 px-1.5 py-0.5 -mx-1.5' : ''} ${
                            isActiveMatch ? 'rounded-xl bg-[#00D9FF]/15 px-1 py-0.5 -mx-1' : ''
                          }`}
                        >
                          {selectMode && (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectMessage(msg.id)}
                              onClick={(e) => e.stopPropagation()}
                              className="mb-2 h-4 w-4 shrink-0 accent-[#EC4899]"
                              aria-label="Select message"
                            />
                          )}

                          {/* Swipe-to-reply visual icon */}
                          {swipeDx > 16 && (
                            <div
                              className="absolute left-2 top-1/2 -translate-y-1/2 text-[#EC4899]"
                              style={{ opacity: Math.min(1, swipeDx / 52) }}
                            >
                              <Reply className="h-4 w-4" />
                            </div>
                          )}

                          <div
                            onTouchStart={(e) => handleBubbleTouchStart(msg, e)}
                            onTouchMove={(e) => handleBubbleTouchMove(msg, e)}
                            onTouchEnd={() => handleBubbleTouchEnd(msg)}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              if (!selectMode) setActionMsg(msg);
                            }}
                            style={swipeDx > 0 ? { transform: `translateX(${swipeDx}px)` } : undefined}
                            className={`relative max-w-[75%] sm:max-w-[68%] select-text transition-transform duration-100 ${
                              reaction ? 'mb-3.5' : ''
                            }`}
                          >
                            <div
                              className={`relative overflow-hidden shadow-sm ${
                                isVisualOnly ? 'p-1' : 'px-3 py-1.5'
                              } rounded-2xl ${
                                isUser
                                  ? `${sameSenderAsPrev ? '' : 'rounded-br-[4px]'} bg-[#064456] text-[#F1F5F9]`
                                  : `${sameSenderAsPrev ? '' : 'rounded-bl-[4px]'} bg-[#302039] text-[#F1F5F9]`
                              } ${isSearchMatch && !isActiveMatch ? 'ring-1 ring-[#00D9FF]/50' : ''}`}
                            >
                              {replySnippet && (
                                <div className={`mb-1.5 rounded-lg bg-black/25 px-2.5 py-1 text-[11px] ${isVisualOnly ? 'mx-1 mt-1' : ''}`}>
                                  <p className="font-semibold text-[#F9A8D4]">
                                    {replySnippet.role === 'user' ? 'You' : profile.companionName}
                                  </p>
                                  <p className="truncate text-[#CBD5E1]/85">{replySnippet.content}</p>
                                </div>
                              )}

                              {media && (
                                <CompanionMediaMessage
                                  items={media.items}
                                  songs={media.songs}
                                  fallbackReadAloudText={media.fallbackReadAloudText}
                                  autoPlayVoice={profile.autoPlayVoice}
                                  companionAvatarUrl={profile.avatarUrl}
                                  companionName={profile.companionName}
                                  timestamp={msg.createdAt}
                                  hasCaption={hasText}
                                  isUser={isUser}
                                  voiceSpeed={voiceSettings.voiceSpeed}
                                  voicePitch={voiceSettings.voicePitch}
                                  voiceLanguage={
                                    voiceSettings.voiceLanguage === 'auto'
                                      ? profile.preferredLanguage
                                      : voiceSettings.voiceLanguage
                                  }
                                  onToast={onToast}
                                />
                              )}

                              {weatherAtt && (
                                <div className={media ? 'mt-1.5' : ''}>
                                  <CompanionWeatherCard
                                    weather={weatherAtt.weather}
                                    locationChanged={weatherAtt.locationChanged}
                                    previousCity={weatherAtt.previousCity}
                                    compact
                                  />
                                </div>
                              )}

                              {msg.content ? (
                                <div className={`${media ? 'mt-1.5 px-1 pb-0.5' : ''} text-[14px] leading-[1.38] break-words`}>
                                  {isUser ? (
                                    <span className="whitespace-pre-wrap">{msg.content}</span>
                                  ) : (
                                    <MarkdownRenderer content={msg.content} />
                                  )}
                                  <span className="ml-2 inline-flex translate-y-[2px] items-center gap-0.5 align-bottom text-[10px] text-[#CBD5E1]/75 tabular-nums whitespace-nowrap">
                                    <span>{formatMsgTime(msg.createdAt)}</span>
                                    {isUser && (
                                      <DeliveryTicks
                                        status={msg.status}
                                        onRetry={
                                          msg.status === 'error' && lastFailedPrompt
                                            ? () => sendMessage(lastFailedPrompt)
                                            : undefined
                                        }
                                      />
                                    )}
                                  </span>
                                </div>
                              ) : msg.status === 'streaming' ? (
                                <TypingBubble
                                  statusText={companionStatus}
                                  onCancel={() => abortRef.current?.abort()}
                                />
                              ) : null}

                              {needsReadAloud && !media?.fallbackReadAloudText && msg.content && (
                                <div className="mt-1">
                                  <ReadAloudButton
                                    text={msg.content}
                                    lang={profile.preferredLanguage === 'ta' ? 'ta' : 'en'}
                                    speed={voiceSettings.voiceSpeed}
                                    pitch={voiceSettings.voicePitch}
                                  />
                                </div>
                              )}

                              {msg.artifactsJson && msg.artifactsJson.length > 0 && (
                                <div className="mt-2 space-y-2">
                                  {msg.artifactsJson.map((art) => (
                                    <ArtifactCard key={art.id} artifact={art} />
                                  ))}
                                </div>
                              )}

                              {(msg.status === 'error' || msg.status === 'interrupted') &&
                                !isUser &&
                                Boolean(findPrecedingUserPrompt(msg.id) || lastFailedPrompt) && (
                                  <button
                                    type="button"
                                    disabled={isStreaming}
                                    onClick={() => void handleRetryOrRegenerate(msg)}
                                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#F9A8D4] hover:underline disabled:opacity-50"
                                  >
                                    <RefreshCw className="h-3 w-3" />
                                    <span>Retry</span>
                                  </button>
                                )}

                              {/* Subtle desktop hover trigger for action sheet */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActionMsg(msg);
                                }}
                                className="absolute right-1 top-1 hidden h-6 w-6 items-center justify-center rounded-full bg-black/45 text-white/90 sm:group-hover:flex"
                                aria-label="Message options"
                              >
                                <ChevronDown className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            {/* Reaction chip overlapping bottom corner */}
                            {reaction && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActionMsg(msg);
                                }}
                                className={`absolute -bottom-3 ${isUser ? 'right-2' : 'left-2'} flex h-6 min-w-[24px] items-center justify-center rounded-full bg-[#0B192B] px-1.5 text-xs shadow ring-1 ring-white/15`}
                                aria-label={`Reaction ${reaction}`}
                              >
                                {reaction}
                              </button>
                            )}
                          </div>
                        </div>
                      </Fragment>
                    );
                  })
                )}
                <div ref={scrollEndRef} />
              </div>
            </div>

            {/* Floating scroll-to-bottom button */}
            {showScrollBottom && (
              <button
                type="button"
                onClick={() => scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' })}
                aria-label="Scroll to latest messages"
                className="absolute bottom-3 right-3 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-[#0B192B] text-[#F1F5F9] shadow-lg ring-1 ring-white/15 hover:bg-[#142C45]"
              >
                <ChevronDown className="h-5 w-5" />
              </button>
            )}
          </div>

          {/* Bottom Composer — Fixed cleanly above mobile keyboard */}
          <div className="shrink-0 bg-[#0B192B] px-2 pt-2 pb-2 sm:px-3 md:pb-safe">
            <div className="mx-auto max-w-2xl space-y-2">
              {uploadingMedia && (
                <div className="flex items-center gap-2 rounded-full bg-[#142C45] px-3.5 py-1.5 text-xs text-[#CBD5E1]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#EC4899]" />
                  <span>Sending media…</span>
                </div>
              )}

              {replyTarget && (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-[#142C45] px-3 py-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-[#F9A8D4]">
                      {replyTarget.role === 'user' ? 'You' : profile.companionName}
                    </p>
                    <p className="truncate text-[#CBD5E1]/85">{replyTarget.content}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#94A3B8] hover:bg-white/10"
                    aria-label="Cancel reply"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {imageAttachment && (
                <div className="flex items-center gap-2 rounded-xl bg-[#142C45] p-2">
                  <img
                    src={imageAttachment.previewUrl}
                    alt="Selected attachment"
                    className="h-11 w-11 rounded-lg object-cover"
                  />
                  <span className="flex-1 truncate text-xs text-[#F1F5F9]">Ready to send</span>
                  <button
                    type="button"
                    onClick={() => setImageAttachment(null)}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-[#94A3B8] hover:bg-white/10"
                    aria-label="Remove attachment"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {(isRecording || recPreviewUrl) && (
                <div className="flex items-center gap-2 rounded-full bg-[#142C45] px-3 py-2">
                  {isRecording ? (
                    <>
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-rose-500 animate-pulse" />
                      <span className="w-10 shrink-0 text-xs font-medium text-white tabular-nums">
                        {formatRecorderTime(recSeconds)}
                      </span>
                      <div className="flex h-6 min-w-0 flex-1 items-center gap-[2px]">
                        {recLevels.map((lvl, idx) => (
                          <div
                            key={idx}
                            style={{ height: `${isRecPaused ? 20 : lvl}%` }}
                            className="flex-1 rounded-full bg-[#EC4899] transition-all duration-75"
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={togglePauseRecording}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-white"
                        aria-label={isRecPaused ? 'Resume' : 'Pause'}
                      >
                        {isRecPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={cancelRecording}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-rose-400"
                        aria-label="Cancel recording"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleMicRecord(false)}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EC4899] text-white"
                        aria-label="Stop and preview"
                      >
                        <Square className="h-3 w-3 fill-current" />
                      </button>
                    </>
                  ) : recPreviewUrl ? (
                    <>
                      <audio src={recPreviewUrl} controls className="h-8 min-w-0 flex-1" />
                      <button
                        type="button"
                        onClick={clearPreviewAudio}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-rose-400"
                        aria-label="Discard recording"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isTranscribing}
                        onClick={sendRecordedPreview}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EC4899] text-white disabled:opacity-50"
                        aria-label="Send voice message"
                      >
                        {isTranscribing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      </button>
                    </>
                  ) : null}
                </div>
              )}

              {/* Rounded WhatsApp Input Bar + Circular Mic/Send Button */}
              <div className="flex items-end gap-1.5">
                <div className="relative flex min-w-0 flex-1 items-end rounded-3xl bg-[#142C45] px-1.5 py-1">
                  <div ref={emojiRef} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowEmoji((s) => !s)}
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[#94A3B8] hover:text-[#EC4899]"
                      aria-label="Emoji"
                    >
                      <Smile className="h-5 w-5" />
                    </button>
                    {showEmoji && (
                      <div className="absolute bottom-12 left-0 z-40 grid w-64 max-w-[calc(100vw-24px)] grid-cols-8 gap-1 rounded-2xl border border-white/10 bg-[#0B192B] p-2 shadow-2xl">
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

                  <textarea
                    rows={1}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if (imageAttachment?.file && !prompt.trim()) {
                          const f = imageAttachment.file;
                          setImageAttachment(null);
                          void uploadAndSendMedia(f, 'image', '');
                        } else {
                          void sendMessage();
                        }
                      }
                    }}
                    placeholder={isTranscribing ? 'Sending voice…' : `Message ${profile.companionName}`}
                    className="min-w-0 max-h-28 flex-1 resize-none bg-transparent py-2 px-1 text-[14px] text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none"
                  />

                  <button
                    type="button"
                    onClick={() => setShowAttachSheet(true)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#94A3B8] hover:text-[#00D9FF]"
                    aria-label="Attach"
                  >
                    <Paperclip className="h-5 w-5" />
                  </button>

                  {!prompt.trim() && (
                    <button
                      type="button"
                      onClick={handleCameraTrigger}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#94A3B8] hover:text-[#EC4899]"
                      aria-label="Camera"
                    >
                      <Camera className="h-5 w-5" />
                    </button>
                  )}
                </div>

                {/* Dynamic Mic / Send / Stop circular button */}
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#302039] text-[#F9A8D4] shadow-md"
                    aria-label="Stop"
                  >
                    <Square className="h-4 w-4 fill-current" />
                  </button>
                ) : prompt.trim() || imageAttachment ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (imageAttachment?.file && !prompt.trim()) {
                        const f = imageAttachment.file;
                        setImageAttachment(null);
                        void uploadAndSendMedia(f, 'image', '');
                      } else {
                        void sendMessage();
                      }
                    }}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#EC4899] text-white shadow-md transition-transform active:scale-95"
                    aria-label="Send"
                  >
                    <Send className="h-4.5 w-4.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isTranscribing}
                    onClick={() => toggleMicRecord(false)}
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full shadow-md transition-colors ${
                      isRecording ? 'bg-rose-500 text-white' : 'bg-[#EC4899] text-white'
                    }`}
                    aria-label={isRecording ? 'Stop recording' : 'Record voice message'}
                  >
                    {isTranscribing ? <Loader2 className="h-5 w-5 animate-spin" /> : <Mic className="h-5 w-5" />}
                  </button>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Long-Press Action Sheet */}
      {actionMsg && (
        <MessageActionSheet
          message={actionMsg}
          mediaItems={getCompanionMedia(actionMsg)?.items || []}
          onClose={() => setActionMsg(null)}
          onReact={(emoji) => void handleReactMessage(actionMsg, emoji)}
          onReply={() =>
            setReplyTarget({
              id: actionMsg.id,
              role: actionMsg.role,
              content: (actionMsg.content || 'Media message').slice(0, 120),
            })
          }
          onCopy={() => {
            if (actionMsg.content) {
              void navigator.clipboard.writeText(actionMsg.content);
              onToast('Copied message.');
            }
          }}
          onRegenerate={
            actionMsg.role === 'assistant' &&
            Boolean(findPrecedingUserPrompt(actionMsg.id) || lastFailedPrompt)
              ? () => void handleRetryOrRegenerate(actionMsg)
              : undefined
          }
          onForward={() => void handleForwardMessage(actionMsg)}
          onSaveMedia={(item) => void handleSaveOrShareMediaItem(item, false)}
          onShareMedia={(item) => void handleSaveOrShareMediaItem(item, true)}
          onSelect={() => {
            setSelectMode(true);
            setSelectedIds(new Set([actionMsg.id]));
          }}
          onDelete={() => void handleDeleteMessage(actionMsg)}
        />
      )}

      {/* Attachment Bottom Sheet */}
      <AttachmentPickerSheet
        open={showAttachSheet}
        onClose={() => setShowAttachSheet(false)}
        onPickCamera={() => void handleCameraTrigger()}
        onPickGallery={() => galleryInputRef.current?.click()}
        onPickVideo={() => videoInputRef.current?.click()}
        onPickAudio={() => audioInputRef.current?.click()}
        onPickDocument={() => docInputRef.current?.click()}
        onPickSongs={() => setShowMusicPicker(true)}
      />

      {/* Chat Wallpaper Studio Modal ("My Phone Gallery") */}
      <ChatWallpaperModal
        open={showWallpaperModal}
        companionName={profile.companionName}
        initialSettings={wallpaperSettings}
        currentImageUrl={activeWallpaperUrl}
        onClose={() => setShowWallpaperModal(false)}
        onSaved={(nextSettings, nextFileUrl) => {
          setWallpaperSettings(nextSettings);
          setWallpaperServerUrl(nextFileUrl);
          if (nextFileUrl) {
            void loadWallpaper();
          } else {
            setWallpaperBlobUrl((prev) => {
              if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
              return null;
            });
          }
        }}
        onToast={onToast}
      />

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
            };
            onMessagesChange((prev) => [
              ...prev,
              {
                id: -Date.now(),
                conversationId: conversation?.id ?? 0,
                role: 'assistant',
                content: lyrics || '',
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
          locationLabel={[
            profile.locationCity || profile.currentLocation || profile.hometown,
            currentWeather?.ok ? `${Math.round(currentWeather.temperature)}°C` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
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
            onToast(`Added ${entries.length} call transcript line(s).`);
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

      {/* 5-item Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Companion navigation"
        className="relative z-30 flex shrink-0 items-stretch justify-around border-t border-white/10 bg-[#0B192B]/95 backdrop-blur-md md:hidden"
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
              className={`relative flex min-h-[54px] flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium transition-colors ${
                active ? 'text-[#EC4899]' : 'text-[#94A3B8] active:text-[#F1F5F9]'
              }`}
            >
              {active && <span className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-[#EC4899]" />}
              <Icon className="h-5 w-5" />
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </nav>
      <CreateCompanionModal
        open={showCreateModal}
        personalities={personalities}
        voices={voices}
        onClose={() => setShowCreateModal(false)}
        onCreated={handleCompanionCreated}
        onToast={onToast}
      />
    </div>
  );
}
