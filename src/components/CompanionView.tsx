import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Camera,
  Copy,
  Heart,
  Image as ImageIcon,
  Images,
  Menu,
  MessageCircleHeart,
  Mic,
  MicOff,
  Music2,
  Phone,
  PhoneOff,
  Plus,
  RefreshCw,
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
  CompanionMediaAttachment,
  CompanionPersonalityMeta,
  CompanionPersonalitySettings,
  CompanionPresetAvatar,
  CompanionProfile,
  CompanionSongTrack,
  CompanionVoiceMeta,
  CompanionVoiceSettings,
  ConversationItem,
  MemoryItem,
  MessageItem,
  MusicProviderStatus,
} from '../types.ts';
import { ArtifactCard } from './ArtifactCard.tsx';
import { CompanionAvatar } from './CompanionAvatar.tsx';
import { CompanionGalleryPanel } from './CompanionGalleryPanel.tsx';
import { CompanionMediaMessage, ReadAloudButton } from './CompanionMediaMessage.tsx';
import { CompanionMusicPicker } from './CompanionMusicPicker.tsx';
import { CompanionSettingsPanel } from './CompanionSettingsPanel.tsx';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';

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
};

function parseClientVoiceSettings(rawPrefs?: Record<string, string>): CompanionVoiceSettings {
  if (!rawPrefs) return DEFAULT_VOICE_SETTINGS;
  const speed = Number(rawPrefs.voiceSpeed);
  const pitch = Number(rawPrefs.voicePitch);
  const mode = rawPrefs.voiceMode;
  const tone = rawPrefs.voiceTone;
  const lang = rawPrefs.voiceLanguage;
  return {
    voiceSpeed: Number.isFinite(speed) ? Math.min(1.5, Math.max(0.75, speed)) : 1.0,
    voicePitch: Number.isFinite(pitch) ? Math.min(1.25, Math.max(0.85, pitch)) : 1.04,
    voiceLanguage: lang === 'ta-IN' || lang === 'en-US' ? lang : 'auto',
    voiceMode:
      mode === 'voice_only' || mode === 'text_only' || mode === 'text_and_voice'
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

function TypingIndicator({ name }: { name: string }) {
  return (
    <div className="inline-flex items-center gap-2 text-xs font-medium text-[#F472B6]" role="status" aria-live="polite">
      <span>{name} is typing</span>
      <span className="inline-flex items-center gap-1" aria-hidden="true">
        <span className="h-1.5 w-1.5 rounded-full bg-[#F472B6] animate-bounce [animation-delay:-0.3s]" />
        <span className="h-1.5 w-1.5 rounded-full bg-[#F472B6] animate-bounce [animation-delay:-0.15s]" />
        <span className="h-1.5 w-1.5 rounded-full bg-[#F472B6] animate-bounce" />
      </span>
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
  const [activeTab, setActiveTab] = useState<'chat' | 'gallery' | 'settings'>('chat');
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<CompanionProfile | null>(null);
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
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showMusicPicker, setShowMusicPicker] = useState(false);
  const [imageAttachment, setImageAttachment] = useState<{
    name: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
    data: string;
    previewUrl: string;
  } | null>(null);

  // Voice conversation state
  const [isRecording, setIsRecording] = useState(false);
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
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const voiceCallActiveRef = useRef(false);
  const micMutedRef = useRef(false);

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

  const loadCompanionData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/companion/profile');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load Companion profile.');
      setProfile(data.profile);
      setVoiceSettings(parseClientVoiceSettings(data.preferences));
      setPersonalitySettings(parseClientPersonalitySettings(data.preferences));
      setPersonalities(data.personalities || []);
      setVoices(data.voices || []);
      setPresetAvatars(data.presetAvatars || []);
      setAvatarHistory(data.avatarHistory || []);
      setFamilyMembers(data.familyMembers || []);
      setCharacterMemories(data.characterMemories || []);
      if (data.imageProvider) setImageProvider(data.imageProvider);
      if (data.musicProvider) setMusicProvider(data.musicProvider);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load AI Companion.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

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
              // Gentle turn-taking prompt back to listening when unmuted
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

  const sendMessage = async (textOverride?: string, speakReply = false) => {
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
          } else if (ev === 'delta' && typeof payload.text === 'string') {
            // Note: we deliberately ignore technical 'status' SSE events in Companion chat
            // so the user always sees "{name} is typing..." with bouncing dots until real text streams!
            finalReply += payload.text;
            onMessagesChange((prev) =>
              prev.map((m) => (m.id === tempAssistantId ? { ...m, content: finalReply } : m))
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
            const saved = payload.message as MessageItem;
            resolvedMsgId = saved.id;
            onMessagesChange((prev) =>
              prev.map((m) => (m.id === tempAssistantId ? { ...saved } : m))
            );
            if (saved.content) finalReply = saved.content;
            if (!conversation?.id && resolvedConvId) onConversationCreated(resolvedConvId);
            onMemoriesRefresh();
          } else if (ev === 'error') {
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

      const shouldSpeak =
        !streamFailed &&
        !receivedMediaAudio &&
        finalReply.trim() &&
        !controller.signal.aborted &&
        (speakReply ||
          voiceSettings.voiceMode === 'voice_only' ||
          (voiceSettings.voiceMode === 'text_and_voice' && voiceSettings.autoVoiceReply));

      if (shouldSpeak) {
        await playTtsForText(finalReply, resolvedMsgId, speakReply);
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
      abortRef.current = null;
    }
  };

  const toggleMicRecord = async (autoSendVoiceTurn = false) => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      return;
    }
    if (autoSendVoiceTurn && micMutedRef.current) {
      onToast('Microphone is muted — unmute to speak.');
      return;
    }
    stopPlayback();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setIsRecording(false);
        setIsTranscribing(true);
        if (autoSendVoiceTurn) setVoiceCallState('transcribing');
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          const buf = await blob.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let binary = '';
          for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
          const audioBase64 = btoa(binary);

          const res = await authFetch('/api/voice/transcribe', {
            method: 'POST',
            body: JSON.stringify({
              audioBase64,
              mimeType: blob.type || 'audio/webm',
              language: profile?.preferredLanguage === 'ta' ? 'ta-IN' : 'en-US',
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
            await sendMessage(transcript, true);
          } else {
            setPrompt((cur) => (cur ? `${cur} ${transcript}` : transcript));
          }
        } catch (err) {
          if (autoSendVoiceTurn) setVoiceCallState('idle');
          onToast(err instanceof Error ? err.message : 'Transcription failed.', 'error');
        } finally {
          setIsTranscribing(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      if (autoSendVoiceTurn) setVoiceCallState('listening');
    } catch {
      onToast('Microphone permission is required for voice chat.', 'error');
    }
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
    <div className="flex h-full flex-col bg-[#141419] text-white">
      {/* Compact Header */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#1a1821] px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#A1A1AA] hover:bg-white/10 md:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <CompanionAvatar avatarUrl={profile.avatarUrl} name={profile.companionName} size="sm" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate font-display text-sm font-semibold text-white">
                {profile.companionName}
              </span>
              <span className="hidden rounded-full bg-[#F472B6]/15 px-2 py-0.5 text-[10px] font-medium text-[#F472B6] sm:inline-block">
                {activeMeta?.shortLabel || 'Girlfriend'} · AI
              </span>
            </div>
            <p className="truncate text-[10px] text-[#A1A1AA]">
              {isStreaming ? `${profile.companionName} is typing…` : `Age ${profile.characterAge} · ${profile.hometown}`}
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

      {/* Primary 3-Tab Companion Navigation: Chat | Gallery | Settings */}
      <nav className="flex shrink-0 items-center gap-1 border-b border-white/10 bg-[#141419] px-3 sm:px-4">
        {(
          [
            { id: 'chat', label: 'Chat', icon: MessageCircleHeart },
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
              className={`flex flex-1 sm:flex-initial items-center justify-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-medium transition-colors ${
                active
                  ? 'border-[#F472B6] text-[#F472B6]'
                  : 'border-transparent text-[#A1A1AA] hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* GALLERY TAB */}
      {activeTab === 'gallery' && (
        <div className="flex-1 overflow-hidden">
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
            onBack={() => setActiveTab('chat')}
            onProfileUpdated={(nextProfile, nextHistory, nextFamily, nextCharMems) => {
              setProfile(nextProfile);
              if (nextHistory) setAvatarHistory(nextHistory);
              if (nextFamily) setFamilyMembers(nextFamily);
              if (nextCharMems) setCharacterMemories(nextCharMems);
            }}
            onVoiceSettingsUpdated={setVoiceSettings}
            onPersonalitySettingsUpdated={setPersonalitySettings}
            onMemoriesRefresh={onMemoriesRefresh}
            onConversationsCleared={onNewConversation}
            onToast={onToast}
          />
        </div>
      )}

      {/* CHAT TAB */}
      {activeTab === 'chat' && (
        <>
          {voiceCallActive && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#F472B6]/20 bg-[#F472B6]/10 px-4 py-2.5">
              <div className="flex items-center gap-2.5 text-xs text-pink-100">
                <CompanionAvatar avatarUrl={profile.avatarUrl} name={profile.companionName} size="xs" />
                <span>
                  {voiceCallState === 'idle' && (micMuted ? 'Microphone muted' : `Voice call active (${profile.voiceId}) — tap Speak`)}
                  {voiceCallState === 'listening' && 'Listening… tap Send when done'}
                  {voiceCallState === 'transcribing' && 'Understanding your voice…'}
                  {voiceCallState === 'thinking' && `${profile.companionName} is typing…`}
                  {voiceCallState === 'speaking' && `${profile.companionName} is speaking…`}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const next = !micMuted;
                    setMicMuted(next);
                    if (next && isRecording) mediaRecorderRef.current?.stop();
                  }}
                  className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs ${
                    micMuted ? 'bg-amber-500/30 text-amber-200' : 'bg-[#29262F] text-white/90 hover:bg-white/10'
                  }`}
                  title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                >
                  {micMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  <span className="hidden sm:inline">{micMuted ? 'Unmute' : 'Mute'}</span>
                </button>
                {voiceCallState === 'speaking' && (
                  <button
                    type="button"
                    onClick={stopPlayback}
                    className="rounded-lg bg-[#29262F] px-2.5 py-1 text-xs text-white hover:bg-white/10"
                  >
                    Stop
                  </button>
                )}
                <button
                  type="button"
                  disabled={micMuted || voiceCallState === 'transcribing' || voiceCallState === 'thinking'}
                  onClick={() => toggleMicRecord(true)}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium text-white disabled:opacity-40 ${
                    isRecording ? 'bg-red-500' : 'bg-[#DB2777]'
                  }`}
                >
                  {isRecording ? <Square className="h-3 w-3 fill-current" /> : <Mic className="h-3.5 w-3.5" />}
                  <span>{isRecording ? 'Send' : 'Speak'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopAllCompanionAudio();
                    if (isRecording) mediaRecorderRef.current?.stop();
                    setVoiceCallActive(false);
                    setVoiceCallState('idle');
                    setMicMuted(false);
                  }}
                  className="rounded-lg bg-red-600/80 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-600"
                >
                  End
                </button>
              </div>
            </div>
          )}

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
                          className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed text-white ${
                            isUser ? 'rounded-br-md bg-[#075985]' : 'rounded-bl-md bg-[#29262F]'
                          }`}
                        >
                          {msg.content ? (
                            isUser ? (
                              <p className="whitespace-pre-wrap">{msg.content}</p>
                            ) : (
                              <MarkdownRenderer content={msg.content} />
                            )
                          ) : msg.status === 'streaming' ? (
                            <TypingIndicator name={profile.companionName} />
                          ) : null}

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

          {/* Bottom-fixed Composer */}
          <div className="shrink-0 border-t border-white/10 bg-[#141419] px-3 pt-2.5 pb-safe sm:px-4">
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

              <div className="relative flex items-end gap-1 rounded-2xl border border-white/10 bg-[#29262F] p-2 focus-within:border-[#F472B6]/60">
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
                  title="Voice input"
                >
                  {isRecording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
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
          musicProvider={musicProvider}
          onClose={() => setShowMusicPicker(false)}
          onShareSong={handleShareSongToChat}
          onAskToSing={(mood) => {
            setShowMusicPicker(false);
            void sendMessage(`Enakkaga oru ${mood.replace('_', ' ')} song paadu`);
          }}
          onToast={onToast}
        />
      )}
    </div>
  );
}
