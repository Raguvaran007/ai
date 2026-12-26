import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Captions,
  CaptionsOff,
  Check,
  Copy,
  History,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  Save,
  Settings2,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { getApiBaseUrl } from '../lib/api.ts';
import { applyVoiceTuning, stopAllCompanionAudio } from '../lib/audio-manager.ts';
import { auth, authFetch } from '../lib/firebase.ts';
import { CompanionAvatar } from './CompanionAvatar.tsx';
import type {
  CompanionProfile,
  CompanionVoiceMeta,
  CompanionVoiceSettings,
  CompanionWeatherSnapshot,
  VoiceEngineMode,
  VoicePersonalityPreset,
} from '../types.ts';

export type VoiceChatState =
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'muted'
  | 'reconnecting'
  | 'failed'
  | 'ended';

interface TranscriptEntry {
  id: string;
  speaker: 'user' | 'ai';
  text: string;
  timestamp: string;
}

interface VoiceHistoryEntry {
  id: number;
  kind?: string;
  direction?: string;
  transcript?: string;
  text?: string;
  language?: string | null;
  provider?: string | null;
  durationMs?: number | null;
  createdAt: string;
}

interface RealtimeVoiceOverlayProps {
  open: boolean;
  mode: 'assistant' | 'companion';
  characterName: string;
  companionAvatarUrl?: string | null;
  conversationId: number | null;
  voiceSettings: CompanionVoiceSettings;
  availableVoices: CompanionVoiceMeta[];
  activeVoiceId: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  locationLabel?: string;
  companionProfile?: CompanionProfile | null;
  onVoiceSettingsChange: (patch: Partial<CompanionVoiceSettings>) => void;
  onVoiceIdChange: (voiceId: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr') => void;
  onLocationUpdated?: (profile: CompanionProfile, weather?: CompanionWeatherSnapshot) => void;
  onSaveTranscript?: (entries: Array<{ speaker: 'user' | 'ai'; text: string }>) => Promise<void>;
  onClose: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

const PERSONALITY_PRESETS: Array<{ id: VoicePersonalityPreset; label: string }> = [
  { id: 'natural', label: 'Natural' },
  { id: 'sweet', label: 'Sweet' },
  { id: 'romantic', label: 'Romantic' },
  { id: 'caring', label: 'Caring' },
  { id: 'playful', label: 'Playful' },
  { id: 'calm', label: 'Calm' },
  { id: 'professional', label: 'Professional' },
  { id: 'friendly', label: 'Friendly' },
];

function floatTo16BitPcmBase64(input: Float32Array, inputSampleRate: number, targetSampleRate = 16000): string {
  let samples = input;
  if (inputSampleRate !== targetSampleRate && inputSampleRate > targetSampleRate) {
    const ratio = inputSampleRate / targetSampleRate;
    const newLength = Math.floor(input.length / ratio);
    samples = new Float32Array(newLength);
    for (let i = 0; i < newLength; i++) {
      samples[i] = input[Math.floor(i * ratio)];
    }
  }
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64PcmToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 0x8000;
  }
  return float32;
}

function buildVoiceWsUrl(wsPath: string): string {
  const apiBase = getApiBaseUrl();
  if (apiBase) {
    const parsed = new URL(apiBase);
    parsed.protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    parsed.pathname = wsPath;
    parsed.search = '';
    return parsed.toString();
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${wsPath}`;
}

export function RealtimeVoiceOverlay({
  open,
  mode,
  characterName,
  companionAvatarUrl,
  conversationId,
  voiceSettings,
  availableVoices,
  activeVoiceId,
  locationLabel,
  companionProfile,
  onVoiceSettingsChange,
  onVoiceIdChange,
  onLocationUpdated,
  onSaveTranscript,
  onClose,
  onToast,
}: RealtimeVoiceOverlayProps) {
  const isCompanion = mode === 'companion';
  const [voiceState, setVoiceState] = useState<VoiceChatState>('connecting');
  const [activeEngine, setActiveEngine] = useState<'live' | 'fallback'>('live');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [callHistory, setCallHistory] = useState<VoiceHistoryEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const [captionsEnabled, setCaptionsEnabled] = useState(voiceSettings.voiceLiveCaptions !== false);
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [copiedTranscript, setCopiedTranscript] = useState(false);
  const [savingTranscript, setSavingTranscript] = useState(false);
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);
  const [fallbackListeningSupported, setFallbackListeningSupported] = useState(true);
  const [fallbackManualRecording, setFallbackManualRecording] = useState(false);

  // Refs to avoid stale closures inside audio/WS callbacks
  const wsRef = useRef<WebSocket | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const micMutedRef = useRef(false);
  const speakerMutedRef = useRef(false);
  const voiceStateRef = useRef<VoiceChatState>('connecting');
  const activeEngineRef = useRef<'live' | 'fallback'>('live');
  const reconnectAttemptsRef = useRef(0);
  const endedManuallyRef = useRef(false);
  const fallbackAudioElRef = useRef<HTMLAudioElement | null>(null);
  const fallbackRecognitionRef = useRef<{ stop: () => void; start: () => void; abort: () => void } | null>(null);
  const fallbackMediaRecorderRef = useRef<MediaRecorder | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const energyRef = useRef(0);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const settingsRef = useRef(voiceSettings);
  const voiceIdRef = useRef(activeVoiceId);

  settingsRef.current = voiceSettings;
  voiceIdRef.current = activeVoiceId;
  micMutedRef.current = micMuted;
  speakerMutedRef.current = speakerMuted;
  voiceStateRef.current = voiceState;
  activeEngineRef.current = activeEngine;

  useEffect(() => {
    if (outputGainRef.current) {
      outputGainRef.current.gain.value = speakerMuted ? 0 : (voiceSettings.voiceVolume ?? 1);
    }
    if (fallbackAudioElRef.current) {
      fallbackAudioElRef.current.volume = speakerMuted ? 0 : (voiceSettings.voiceVolume ?? 1);
    }
  }, [speakerMuted, voiceSettings.voiceVolume]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcripts, showTranscript]);

  // Real live call duration timer — ticks ONLY when actually connected
  useEffect(() => {
    if (!open) {
      setCallSeconds(0);
      return;
    }
    const isConnected =
      voiceState === 'listening' ||
      voiceState === 'thinking' ||
      voiceState === 'speaking' ||
      voiceState === 'muted';
    if (!isConnected) return;
    const timer = window.setInterval(() => {
      setCallSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, voiceState]);

  const loadCallHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await authFetch('/api/voice/history');
      const data = await res.json();
      if (res.ok && Array.isArray(data.history)) {
        setCallHistory(data.history);
      }
    } catch {
      onToast('Could not load call history.', 'error');
    } finally {
      setLoadingHistory(false);
    }
  }, [onToast]);

  const handleDeleteHistoryItem = useCallback(
    async (id: number) => {
      try {
        const res = await authFetch(`/api/voice/history/${id}`, { method: 'DELETE' });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || 'Could not delete entry.');
        }
        setCallHistory((prev) => prev.filter((item) => item.id !== id));
        onToast('Call history entry deleted.');
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
      }
    },
    [onToast]
  );

  const formattedCallDuration = `${String(Math.floor(callSeconds / 60)).padStart(2, '0')}:${String(callSeconds % 60).padStart(2, '0')}`;

  const appendTranscript = useCallback((speaker: 'user' | 'ai', text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setTranscripts((prev) => {
      const last = prev[prev.length - 1];
      // Merge streaming chunks for same speaker within same turn
      if (last && last.speaker === speaker && last.id.startsWith('live-')) {
        return [
          ...prev.slice(0, -1),
          { ...last, text: `${last.text}${last.text.endsWith(' ') || clean.startsWith(' ') ? '' : ' '}${clean}` },
        ];
      }
      return [
        ...prev.slice(-80),
        {
          id: `live-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          speaker,
          text: clean,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ];
    });
  }, []);

  const finalizeLiveTurnBubble = useCallback(() => {
    setTranscripts((prev) =>
      prev.map((entry, idx) =>
        idx === prev.length - 1 && entry.id.startsWith('live-')
          ? { ...entry, id: `done-${Date.now()}-${idx}` }
          : entry
      )
    );
  }, []);

  const clearAudioQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    activeSourcesRef.current = [];
    if (outputAudioCtxRef.current) {
      nextStartTimeRef.current = outputAudioCtxRef.current.currentTime;
    }
    if (fallbackAudioElRef.current) {
      fallbackAudioElRef.current.pause();
      fallbackAudioElRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  const stopAllHardware = useCallback(() => {
    clearAudioQueue();
    if (fallbackRecognitionRef.current) {
      try {
        fallbackRecognitionRef.current.abort();
      } catch {
        // ignore
      }
      fallbackRecognitionRef.current = null;
    }
    if (fallbackMediaRecorderRef.current && fallbackMediaRecorderRef.current.state !== 'inactive') {
      try {
        fallbackMediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
      fallbackMediaRecorderRef.current = null;
    }
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
        processorRef.current.onaudioprocess = null;
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      try {
        void inputAudioCtxRef.current.close();
      } catch {
        // ignore
      }
      inputAudioCtxRef.current = null;
    }
    if (outputAudioCtxRef.current) {
      try {
        void outputAudioCtxRef.current.close();
      } catch {
        // ignore
      }
      outputAudioCtxRef.current = null;
      outputGainRef.current = null;
      outputAnalyserRef.current = null;
    }
    inputAnalyserRef.current = null;
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'end' }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    if (sessionIdRef.current) {
      const sid = sessionIdRef.current;
      sessionIdRef.current = null;
      void authFetch('/api/voice/end', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sid }),
      }).catch(() => {});
    }
  }, [clearAudioQueue]);

  // Gapless 24kHz PCM playback scheduler for Gemini Live
  const enqueueLivePcm = useCallback((base64Pcm: string) => {
    const ctx = outputAudioCtxRef.current;
    const gainNode = outputGainRef.current;
    if (!ctx || !gainNode) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const floats = base64PcmToFloat32(base64Pcm);
    if (floats.length === 0) return;

    const buffer = ctx.createBuffer(1, floats.length, 24000);
    buffer.getChannelData(0).set(floats);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(gainNode);

    const startAt = Math.max(ctx.currentTime + 0.02, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;
    activeSourcesRef.current.push(source);

    setVoiceState('speaking');
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
      if (activeSourcesRef.current.length === 0 && !endedManuallyRef.current && voiceStateRef.current === 'speaking') {
        setVoiceState(micMutedRef.current ? 'muted' : 'listening');
      }
    };
  }, []);

  // Fallback Standard Voice turn: Speech text -> /api/chat/stream -> /api/voice/synthesize (or SpeechSynthesis)
  const processFallbackPrompt = useCallback(
    async (userText: string) => {
      const cleaned = userText.trim();
      if (!cleaned || endedManuallyRef.current) return;
      appendTranscript('user', cleaned);
      finalizeLiveTurnBubble();
      setVoiceState('thinking');

      try {
        const res = await authFetch('/api/chat/stream', {
          method: 'POST',
          body: JSON.stringify({
            prompt: cleaned,
            conversationId: conversationId ?? undefined,
            assistantType: isCompanion ? 'companion' : 'assistant',
            companionLanguage:
              settingsRef.current.voiceLanguage === 'ta-IN'
                ? 'ta'
                : settingsRef.current.voiceLanguage === 'en-US'
                  ? 'en'
                  : 'auto',
            mode: 'instant',
          }),
        });
        if (!res.ok || !res.body) {
          throw new Error('Could not reach the AI response service.');
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let replyText = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done || endedManuallyRef.current) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const ev = frame.match(/^event:\s*(.+)$/m)?.[1]?.trim();
            const dt = frame.match(/^data:\s*(.+)$/m)?.[1];
            if (!dt) continue;
            try {
              const payload = JSON.parse(dt);
              if (ev === 'delta' && payload.text) {
                replyText += String(payload.text);
              } else if (ev === 'companion_location' && payload.profile && onLocationUpdated) {
                onLocationUpdated(payload.profile, payload.weather);
              }
            } catch {
              // ignore
            }
          }
        }

        const spoken = replyText
          .replace(/[#*`_~>]/g, ' ')
          .replace(/https?:\/\/\S+/g, '')
          .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (!spoken || endedManuallyRef.current) {
          setVoiceState(micMutedRef.current ? 'muted' : 'listening');
          return;
        }

        appendTranscript('ai', replyText.trim());
        finalizeLiveTurnBubble();
        setVoiceState('speaking');

        const langForTts =
          settingsRef.current.voiceLanguage === 'ta-IN'
            ? 'ta-IN'
            : settingsRef.current.voiceLanguage === 'en-US'
              ? 'en-US'
              : /[\u0B80-\u0BFF]/.test(spoken)
                ? 'ta-IN'
                : 'en-US';

        const finishSpeaking = () => {
          if (endedManuallyRef.current) return;
          if (micMutedRef.current) {
            setVoiceState('muted');
          } else {
            setVoiceState('listening');
            if (settingsRef.current.voiceAutoListen !== false && activeEngineRef.current === 'fallback') {
              startFallbackRecognitionRef.current?.();
            }
          }
        };

        try {
          const ttsRes = await authFetch('/api/voice/synthesize', {
            method: 'POST',
            body: JSON.stringify({
              text: spoken.slice(0, 1200),
              voice: voiceIdRef.current,
              language: langForTts,
              tone: settingsRef.current.voiceTone,
              speed: settingsRef.current.voiceSpeed,
              pitch: settingsRef.current.voicePitch,
            }),
          });
          const ttsData = await ttsRes.json();
          if (!ttsRes.ok || !ttsData.audioBase64) throw new Error('TTS unavailable');
          if (endedManuallyRef.current) return;
          const audio = new Audio(`data:${ttsData.mimeType || 'audio/wav'};base64,${ttsData.audioBase64}`);
          fallbackAudioElRef.current = audio;
          audio.volume = speakerMutedRef.current ? 0 : (settingsRef.current.voiceVolume ?? 1);
          applyVoiceTuning(audio, settingsRef.current.voiceSpeed, settingsRef.current.voicePitch);
          audio.onended = () => {
            fallbackAudioElRef.current = null;
            finishSpeaking();
          };
          audio.onerror = () => {
            fallbackAudioElRef.current = null;
            finishSpeaking();
          };
          await audio.play();
        } catch {
          // Honest browser SpeechSynthesis fallback if server TTS is busy/quota-limited
          if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            window.speechSynthesis.cancel();
            const utt = new SpeechSynthesisUtterance(spoken);
            utt.lang = langForTts;
            utt.rate = settingsRef.current.voiceSpeed || 1;
            utt.pitch = settingsRef.current.voicePitch || 1;
            utt.volume = speakerMutedRef.current ? 0 : (settingsRef.current.voiceVolume ?? 1);
            utt.onend = finishSpeaking;
            utt.onerror = finishSpeaking;
            window.speechSynthesis.speak(utt);
          } else {
            finishSpeaking();
          }
        }
      } catch (err) {
        if (!endedManuallyRef.current) {
          setErrorMessage(err instanceof Error ? err.message : 'Voice response failed.');
          setVoiceState('failed');
        }
      }
    },
    [appendTranscript, conversationId, finalizeLiveTurnBubble, isCompanion, onLocationUpdated]
  );

  const startFallbackRecognitionRef = useRef<(() => void) | null>(null);

  const startFallbackMode = useCallback(
    async (reason?: string) => {
      if (endedManuallyRef.current) return;
      activeEngineRef.current = 'fallback';
      setActiveEngine('fallback');
      setErrorMessage(reason || null);

      const SpeechRec =
        typeof window !== 'undefined'
          ? (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown }).SpeechRecognition ||
            (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition
          : undefined;

      if (!SpeechRec) {
        setFallbackListeningSupported(false);
        setVoiceState(micMutedRef.current ? 'muted' : 'listening');
        return;
      }

      setFallbackListeningSupported(true);
      const launch = () => {
        if (endedManuallyRef.current || micMutedRef.current || activeEngineRef.current !== 'fallback') return;
        try {
          if (fallbackRecognitionRef.current) {
            try {
              fallbackRecognitionRef.current.abort();
            } catch {
              // ignore
            }
          }
          const rec = new SpeechRec() as {
            lang: string;
            interimResults: boolean;
            continuous: boolean;
            onresult: ((ev: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
            onerror: ((ev: { error: string }) => void) | null;
            onend: (() => void) | null;
            start: () => void;
            stop: () => void;
            abort: () => void;
          };
          rec.lang = settingsRef.current.voiceLanguage === 'ta-IN' ? 'ta-IN' : 'en-IN';
          rec.interimResults = false;
          rec.continuous = false;
          rec.onresult = (ev) => {
            const last = ev.results[ev.results.length - 1];
            const transcript = last?.[0]?.transcript?.trim() || '';
            if (transcript) {
              // Barge-in if AI was speaking
              if (voiceStateRef.current === 'speaking' && settingsRef.current.voiceInterruptible !== false) {
                clearAudioQueue();
              }
              void processFallbackPrompt(transcript);
            }
          };
          rec.onerror = (ev) => {
            if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
              setErrorMessage('Microphone permission denied. Please enable microphone access and retry.');
              setVoiceState('failed');
            }
          };
          rec.onend = () => {
            if (
              !endedManuallyRef.current &&
              !micMutedRef.current &&
              voiceStateRef.current === 'listening' &&
              settingsRef.current.voiceAutoListen !== false &&
              activeEngineRef.current === 'fallback'
            ) {
              setTimeout(() => launch(), 250);
            }
          };
          fallbackRecognitionRef.current = rec;
          rec.start();
          setVoiceState('listening');
        } catch {
          setFallbackListeningSupported(false);
        }
      };

      startFallbackRecognitionRef.current = launch;
      launch();
    },
    [clearAudioQueue, processFallbackPrompt]
  );

  // Manual push-to-talk fallback (uses MediaRecorder -> /api/voice/transcribe)
  const toggleManualFallbackRecord = useCallback(async () => {
    if (fallbackManualRecording && fallbackMediaRecorderRef.current) {
      fallbackMediaRecorderRef.current.stop();
      setFallbackManualRecording(false);
      return;
    }
    try {
      clearAudioQueue();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: settingsRef.current.voiceEchoCancellation !== false,
          noiseSuppression: settingsRef.current.voiceNoiseReduction !== false,
          autoGainControl: true,
        },
      });
      const rec = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        setVoiceState('thinking');
        try {
          const buf = await blob.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let binary = '';
          for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
          const res = await authFetch('/api/voice/transcribe', {
            method: 'POST',
            body: JSON.stringify({
              audioBase64: btoa(binary),
              mimeType: blob.type || 'audio/webm',
              language: settingsRef.current.voiceLanguage === 'ta-IN' ? 'ta-IN' : 'en-US',
            }),
          });
          const data = await res.json();
          if (!res.ok || !data.transcript?.trim()) {
            setVoiceState(micMutedRef.current ? 'muted' : 'listening');
            onToast('No speech detected. Try again.', 'info');
            return;
          }
          await processFallbackPrompt(data.transcript);
        } catch (err) {
          setVoiceState(micMutedRef.current ? 'muted' : 'listening');
          onToast(err instanceof Error ? err.message : 'Transcription failed.', 'error');
        }
      };
      fallbackMediaRecorderRef.current = rec;
      rec.start();
      setFallbackManualRecording(true);
      setVoiceState('listening');
    } catch {
      setErrorMessage('Microphone permission denied. Allow microphone access and retry.');
      setVoiceState('failed');
    }
  }, [clearAudioQueue, fallbackManualRecording, onToast, processFallbackPrompt]);

  // Connect real-time Gemini Live WebSocket session
  const connectLiveSession = useCallback(async () => {
    endedManuallyRef.current = false;
    setErrorMessage(null);
    setVoiceState(reconnectAttemptsRef.current > 0 ? 'reconnecting' : 'connecting');
    stopAllCompanionAudio();

    if (settingsRef.current.voiceEngineMode === 'fallback') {
      await startFallbackMode();
      return;
    }

    if (!navigator.onLine) {
      setErrorMessage('Internet disconnected. Check your connection and retry.');
      setVoiceState('failed');
      return;
    }

    // 1. Request microphone permission explicitly
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: settingsRef.current.voiceEchoCancellation !== false,
          noiseSuppression: settingsRef.current.voiceNoiseReduction !== false,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      micStreamRef.current = stream;
    } catch (err) {
      const msg =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow microphone access in browser/device settings to start voice chat.'
          : err instanceof DOMException && err.name === 'NotFoundError'
            ? 'No microphone detected on this device.'
            : 'Could not access microphone.';
      setErrorMessage(msg);
      setVoiceState('failed');
      return;
    }

    // 2. Setup AudioContexts (16kHz input capture + 24kHz output playback)
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const inCtx = new AudioCtx({ sampleRate: 16000 });
      const outCtx = new AudioCtx({ sampleRate: 24000 });
      if (inCtx.state === 'suspended') await inCtx.resume();
      if (outCtx.state === 'suspended') await outCtx.resume();

      const source = inCtx.createMediaStreamSource(stream);
      const inAnalyser = inCtx.createAnalyser();
      inAnalyser.fftSize = 256;
      source.connect(inAnalyser);

      const gain = outCtx.createGain();
      gain.gain.value = speakerMutedRef.current ? 0 : (settingsRef.current.voiceVolume ?? 1);
      const outAnalyser = outCtx.createAnalyser();
      outAnalyser.fftSize = 256;
      gain.connect(outAnalyser);
      outAnalyser.connect(outCtx.destination);

      inputAudioCtxRef.current = inCtx;
      outputAudioCtxRef.current = outCtx;
      inputAnalyserRef.current = inAnalyser;
      outputAnalyserRef.current = outAnalyser;
      outputGainRef.current = gain;
      nextStartTimeRef.current = outCtx.currentTime;
    } catch {
      setErrorMessage('Could not initialize audio engine on this device.');
      setVoiceState('failed');
      stopAllHardware();
      return;
    }

    // 3. Register tracked server session
    let sessionId = '';
    let wsPath = '/api/voice/live';
    try {
      const sRes = await authFetch('/api/voice/session', {
        method: 'POST',
        body: JSON.stringify({ mode, conversationId }),
      });
      const sData = await sRes.json();
      if (!sRes.ok) throw new Error(sData.error || 'Could not create voice session.');
      sessionId = sData.sessionId;
      wsPath = sData.wsPath || '/api/voice/live';
      sessionIdRef.current = sessionId;
      if (!sData.liveAvailable) {
        await startFallbackMode('Live native audio is not configured; using Standard Voice mode.');
        return;
      }
    } catch (err) {
      await startFallbackMode(err instanceof Error ? err.message : 'Switching to Standard Voice mode.');
      return;
    }

    // 4. Open authenticated WebSocket bridge to Gemini Live
    const idToken = await auth.currentUser?.getIdToken().catch(() => null);
    if (!idToken) {
      setErrorMessage('Please sign in to start voice chat.');
      setVoiceState('failed');
      stopAllHardware();
      return;
    }

    const ws = new WebSocket(buildVoiceWsUrl(wsPath));
    wsRef.current = ws;
    activeEngineRef.current = 'live';
    setActiveEngine('live');

    let readyReceived = false;
    const connectTimer = setTimeout(() => {
      if (!readyReceived && !endedManuallyRef.current) {
        ws.close();
        void startFallbackMode('Live audio connection timed out — switched to Standard Voice mode.');
      }
    }, 10_000);

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token: idToken }));
    };

    ws.onmessage = (event) => {
      if (endedManuallyRef.current) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }

      if (msg.type === 'authenticated') {
        ws.send(
          JSON.stringify({
            type: 'start',
            sessionId,
            mode,
            conversationId,
            voiceName: voiceIdRef.current,
            language: settingsRef.current.voiceLanguage,
            personalityPreset: settingsRef.current.voicePersonality,
          })
        );
      } else if (msg.type === 'ready') {
        if (readyReceived) return;
        readyReceived = true;
        clearTimeout(connectTimer);
        reconnectAttemptsRef.current = 0;
        setVoiceState(micMutedRef.current ? 'muted' : 'listening');

        // Start streaming 16kHz PCM mic frames
        const inCtx = inputAudioCtxRef.current;
        const mStream = micStreamRef.current;
        if (inCtx && mStream && !processorRef.current) {
          const src = inCtx.createMediaStreamSource(mStream);
          const proc = inCtx.createScriptProcessor(4096, 1, 1);
          src.connect(proc);
          proc.connect(inCtx.destination);
          proc.onaudioprocess = (e) => {
            if (endedManuallyRef.current || micMutedRef.current) return;
            if (ws.readyState !== WebSocket.OPEN) return;
            const channel = e.inputBuffer.getChannelData(0);
            const pcmB64 = floatTo16BitPcmBase64(channel, inCtx.sampleRate, 16000);
            ws.send(JSON.stringify({ type: 'audio', data: pcmB64 }));
          };
          processorRef.current = proc;
        }
      } else if (msg.type === 'audio' && typeof msg.data === 'string') {
        enqueueLivePcm(msg.data);
      } else if (msg.type === 'transcript' && typeof msg.text === 'string') {
        appendTranscript(msg.speaker === 'user' ? 'user' : 'ai', msg.text);
      } else if (msg.type === 'interrupted') {
        clearAudioQueue();
        finalizeLiveTurnBubble();
        setVoiceState(micMutedRef.current ? 'muted' : 'listening');
      } else if (msg.type === 'turn_complete') {
        finalizeLiveTurnBubble();
        if (activeSourcesRef.current.length === 0) {
          setVoiceState(micMutedRef.current ? 'muted' : 'listening');
        }
      } else if (msg.type === 'error') {
        clearTimeout(connectTimer);
        if (msg.fallbackAvailable) {
          const note = typeof msg.message === 'string' ? msg.message : 'Switched to Standard Voice mode.';
          try {
            ws.close();
          } catch {
            // ignore
          }
          void startFallbackMode(note);
        } else {
          setErrorMessage(typeof msg.message === 'string' ? msg.message : 'Voice connection failed.');
          setVoiceState('failed');
        }
      } else if (msg.type === 'closed' && !endedManuallyRef.current && readyReceived) {
        if (reconnectAttemptsRef.current < 2) {
          reconnectAttemptsRef.current += 1;
          setVoiceState('reconnecting');
          stopAllHardware();
          setTimeout(() => void connectLiveSession(), 1200 * reconnectAttemptsRef.current);
        } else {
          void startFallbackMode('Live connection dropped — switched to Standard Voice mode.');
        }
      }
    };

    ws.onerror = () => {
      clearTimeout(connectTimer);
      if (!readyReceived && !endedManuallyRef.current) {
        void startFallbackMode('Live WebSocket unavailable — switched to Standard Voice mode.');
      }
    };
  }, [
    appendTranscript,
    clearAudioQueue,
    conversationId,
    enqueueLivePcm,
    finalizeLiveTurnBubble,
    mode,
    startFallbackMode,
    stopAllHardware,
  ]);

  // Launch when overlay opens; always release microphone on close/unmount
  useEffect(() => {
    if (!open) {
      stopAllHardware();
      setVoiceState('ended');
      setMinimized(false);
      return;
    }
    reconnectAttemptsRef.current = 0;
    setTranscripts([]);
    setShowSettings(false);
    void connectLiveSession();
    return () => {
      endedManuallyRef.current = true;
      stopAllHardware();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Notify live WS session when Companion location changes mid-call
  useEffect(() => {
    if (open && wsRef.current?.readyState === WebSocket.OPEN && activeEngineRef.current === 'live') {
      wsRef.current.send(
        JSON.stringify({
          type: 'refresh_context',
          language: voiceSettings.voiceLanguage,
          personalityPreset: voiceSettings.voicePersonality,
        })
      );
    }
  }, [
    open,
    locationLabel,
    companionProfile?.locationCity,
    companionProfile?.currentLocation,
    companionProfile?.hometown,
    voiceSettings.voiceLanguage,
    voiceSettings.voicePersonality,
  ]);

  // Audio-reactive Canvas Voice Orb animation
  useEffect(() => {
    if (!open || minimized) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dataBuf = new Uint8Array(64);
    let phase = 0;

    const render = () => {
      phase += 0.032;
      const state = voiceStateRef.current;
      const analyser =
        state === 'speaking' ? outputAnalyserRef.current : inputAnalyserRef.current;

      let targetEnergy = 0;
      if (analyser && (state === 'listening' || state === 'speaking')) {
        analyser.getByteFrequencyData(dataBuf);
        let sum = 0;
        for (let i = 0; i < dataBuf.length; i++) sum += dataBuf[i];
        targetEnergy = Math.min(1, sum / (dataBuf.length * 140));
      } else if (state === 'thinking' || state === 'connecting' || state === 'reconnecting') {
        targetEnergy = 0.28 + Math.sin(phase * 2) * 0.12;
      } else if (state === 'speaking') {
        targetEnergy = 0.45 + Math.abs(Math.sin(phase * 3.1)) * 0.35;
      } else if (state === 'listening') {
        targetEnergy = 0.16 + Math.sin(phase * 1.4) * 0.06;
      }
      energyRef.current += (targetEnergy - energyRef.current) * 0.18;
      const e = energyRef.current;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = 240;
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const baseR = state === 'muted' || state === 'ended' || state === 'failed' ? 58 : 62 + e * 24;

      // Color palette: pink/purple for Companion, blue/cyan for General Assistant
      const primary =
        state === 'muted' || state === 'failed' || state === 'ended'
          ? 'rgba(113, 113, 122, 0.55)'
          : isCompanion
            ? 'rgba(236, 72, 153, 0.85)'
            : 'rgba(14, 165, 233, 0.85)';
      const secondary =
        state === 'muted' || state === 'failed' || state === 'ended'
          ? 'rgba(63, 63, 70, 0.45)'
          : isCompanion
            ? 'rgba(168, 85, 247, 0.7)'
            : 'rgba(34, 211, 238, 0.7)';
      const glow =
        state === 'muted' || state === 'failed' || state === 'ended'
          ? 'rgba(82, 82, 91, 0.12)'
          : isCompanion
            ? 'rgba(244, 114, 182, 0.28)'
            : 'rgba(56, 189, 248, 0.28)';

      // Outer ambient halo
      const halo = ctx.createRadialGradient(cx, cy, baseR * 0.4, cx, cy, baseR * 1.65);
      halo.addColorStop(0, glow);
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 1.65, 0, Math.PI * 2);
      ctx.fill();

      // Subtle orbiting ring while thinking/connecting
      if (state === 'thinking' || state === 'connecting' || state === 'reconnecting') {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(phase * 1.6);
        ctx.strokeStyle = isCompanion ? 'rgba(244, 114, 182, 0.65)' : 'rgba(56, 189, 248, 0.65)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, baseR + 14, 0, Math.PI * 1.15);
        ctx.stroke();
        ctx.restore();
      }

      // Organic reactive orb body
      const grad = ctx.createLinearGradient(
        cx - baseR * Math.cos(phase * 0.7),
        cy - baseR * Math.sin(phase * 0.7),
        cx + baseR * Math.cos(phase * 0.7),
        cy + baseR * Math.sin(phase * 0.7)
      );
      grad.addColorStop(0, primary);
      grad.addColorStop(1, secondary);

      ctx.beginPath();
      const steps = 64;
      for (let i = 0; i <= steps; i++) {
        const theta = (i / steps) * Math.PI * 2;
        const wobble =
          state === 'muted' || state === 'ended' || state === 'failed'
            ? 0
            : (Math.sin(theta * 3 + phase * 2.1) * 4 +
                Math.cos(theta * 5 - phase * 1.7) * 3) *
              (0.25 + e * 1.8);
        const r = baseR + wobble;
        const x = cx + Math.cos(theta) * r;
        const y = cy + Math.sin(theta) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // Inner specular highlight
      const inner = ctx.createRadialGradient(
        cx - baseR * 0.25,
        cy - baseR * 0.25,
        4,
        cx,
        cy,
        baseR
      );
      inner.addColorStop(0, 'rgba(255, 255, 255, 0.35)');
      inner.addColorStop(0.55, 'rgba(255, 255, 255, 0.05)');
      inner.addColorStop(1, 'rgba(0, 0, 0, 0.15)');
      ctx.fillStyle = inner;
      ctx.fill();

      animFrameRef.current = requestAnimationFrame(render);
    };

    animFrameRef.current = requestAnimationFrame(render);
    return () => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
    };
  }, [open, minimized, isCompanion]);

  if (!open) return null;

  const statusLabel = (() => {
    if (voiceState === 'connecting') return 'Connecting…';
    if (voiceState === 'reconnecting') return 'Reconnecting…';
    if (voiceState === 'failed') return 'Connection failed';
    if (voiceState === 'ended') return 'Voice chat ended';
    if (voiceState === 'muted') return 'Microphone muted';
    if (isCompanion) {
      if (voiceState === 'listening') return `${characterName} is listening…`;
      if (voiceState === 'thinking') return `${characterName} is thinking…`;
      if (voiceState === 'speaking') return `${characterName} is speaking…`;
    }
    if (voiceState === 'listening') return 'Listening…';
    if (voiceState === 'thinking') return 'Thinking…';
    return 'Speaking…';
  })();

  const langLabel =
    voiceSettings.voiceLanguage === 'ta-IN'
      ? 'தமிழ்'
      : voiceSettings.voiceLanguage === 'en-US'
        ? 'English'
        : 'Auto (TA / EN)';

  const lastCaption = transcripts[transcripts.length - 1];

  const handleEndVoice = () => {
    endedManuallyRef.current = true;
    stopAllHardware();
    setVoiceState('ended');
    onClose();
  };

  const handleToggleMic = () => {
    const next = !micMuted;
    setMicMuted(next);
    micMutedRef.current = next;
    if (next) {
      if (fallbackRecognitionRef.current) {
        try {
          fallbackRecognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
      if (voiceState === 'listening') setVoiceState('muted');
    } else {
      setVoiceState('listening');
      if (activeEngineRef.current === 'fallback') {
        startFallbackRecognitionRef.current?.();
      }
    }
  };

  const handlePreviewVoice = async (voiceId: CompanionVoiceMeta['id']) => {
    setPreviewingVoice(voiceId);
    try {
      const sample =
        voiceSettings.voiceLanguage === 'ta-IN'
          ? `வணக்கம்! நான் ${characterName}.`
          : `Hey! This is ${characterName}. How are you doing?`;
      const res = await authFetch('/api/voice/synthesize', {
        method: 'POST',
        body: JSON.stringify({
          text: sample,
          voice: voiceId,
          language: voiceSettings.voiceLanguage === 'ta-IN' ? 'ta-IN' : 'en-US',
          speed: voiceSettings.voiceSpeed,
          pitch: voiceSettings.voicePitch,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.audioBase64) throw new Error(data.error || 'Preview unavailable');
      const a = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      a.volume = voiceSettings.voiceVolume ?? 1;
      a.onended = () => setPreviewingVoice(null);
      await a.play();
    } catch (err) {
      setPreviewingVoice(null);
      onToast(err instanceof Error ? err.message : 'Voice preview failed.', 'error');
    }
  };

  const filteredVoices = availableVoices.filter((v) => {
    if (!voiceSettings.voiceGender || voiceSettings.voiceGender === 'auto') return true;
    return v.gender.toLowerCase() === voiceSettings.voiceGender;
  });

  // Minimized floating pill (keeps live session running while browsing chat)
  if (minimized) {
    return (
      <div className="fixed bottom-20 right-4 z-50 flex items-center gap-2.5 rounded-full border border-white/15 bg-[#1a1821]/95 px-3.5 py-2 text-white shadow-2xl backdrop-blur">
        <span
          className={`h-2.5 w-2.5 rounded-full ${
            voiceState === 'muted' || voiceState === 'failed'
              ? 'bg-zinc-500'
              : isCompanion
                ? 'animate-pulse bg-[#F472B6]'
                : 'animate-pulse bg-sky-400'
          }`}
        />
        <span className="max-w-[140px] truncate text-xs font-medium">{statusLabel}</span>
        <button
          type="button"
          onClick={handleToggleMic}
          className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
          title={micMuted ? 'Unmute' : 'Mute'}
        >
          {micMuted ? <MicOff className="h-3.5 w-3.5 text-amber-300" /> : <Mic className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
          title="Expand voice chat"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleEndVoice}
          className="flex h-7 w-7 items-center justify-center rounded-full bg-red-600 hover:bg-red-500"
          title="End voice chat"
        >
          <PhoneOff className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      className={`fixed inset-0 z-50 flex h-[100dvh] flex-col text-white ${
        isCompanion
          ? 'bg-[radial-gradient(circle_at_top,_rgba(236,72,153,0.16),_#111017_55%,_#0d0c12_100%)]'
          : 'bg-[radial-gradient(circle_at_top,_rgba(14,165,233,0.16),_#101218_55%,_#0c0d12_100%)]'
      }`}
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {/* Top Bar */}
      <header className="flex shrink-0 items-center justify-between gap-2 px-4 py-3.5 sm:px-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="truncate font-display text-base font-semibold text-white">
              {characterName}
            </h2>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                activeEngine === 'live'
                  ? isCompanion
                    ? 'bg-[#F472B6]/15 text-[#F472B6]'
                    : 'bg-sky-500/15 text-sky-300'
                  : 'bg-amber-500/15 text-amber-200'
              }`}
            >
              {activeEngine === 'live' ? 'Live Audio' : 'Standard Voice'}
            </span>
          </div>
          <p className="truncate text-[11px] text-[#A1A1AA]">
            {langLabel}
            {locationLabel ? ` · ${locationLabel}` : ''}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const next = !captionsEnabled;
              setCaptionsEnabled(next);
              onVoiceSettingsChange({ voiceLiveCaptions: next });
            }}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
              captionsEnabled ? 'bg-white/15 text-white' : 'bg-white/5 text-[#A1A1AA] hover:text-white'
            }`}
            title={captionsEnabled ? 'Hide live captions' : 'Show live captions'}
          >
            {captionsEnabled ? <Captions className="h-4 w-4" /> : <CaptionsOff className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !showHistory;
              setShowHistory(next);
              setShowTranscript(false);
              setShowSettings(false);
              if (next) void loadCallHistory();
            }}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
              showHistory ? 'bg-white/20 text-white' : 'bg-white/10 text-[#E4E4E7] hover:bg-white/15'
            }`}
            title="Call history"
          >
            <History className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setShowTranscript((v) => !v);
              setShowSettings(false);
              setShowHistory(false);
            }}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
              showTranscript ? 'bg-white/20 text-white' : 'bg-white/10 text-[#E4E4E7] hover:bg-white/15'
            }`}
          >
            Transcript
          </button>
          <button
            type="button"
            onClick={() => {
              setShowSettings((v) => !v);
              setShowTranscript(false);
              setShowHistory(false);
            }}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
              showSettings ? 'bg-white/20 text-white' : 'bg-white/10 text-[#E4E4E7] hover:bg-white/15'
            }`}
            title="Voice settings"
          >
            <Settings2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setMinimized(true)}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-[#E4E4E7] hover:bg-white/15"
            title="Minimize voice chat"
          >
            <Minimize2 className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Center Stage: Companion Avatar + Edge Lighting + Voice Orb + Live Status + Timer + Captions */}
      <main className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-4">
        <div
          className="relative flex h-[min(240px,62vw)] w-[min(240px,62vw)] cursor-pointer items-center justify-center"
          onClick={() => {
            if (voiceState === 'speaking' && voiceSettings.voiceInterruptible !== false) {
              clearAudioQueue();
              setVoiceState(micMuted ? 'muted' : 'listening');
            } else if (activeEngine === 'fallback' && !fallbackListeningSupported) {
              void toggleManualFallbackRecord();
            }
          }}
        >
          <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
          {isCompanion && (
            <div
              className={`relative z-10 rounded-full p-1 transition-all duration-300 ${
                voiceState === 'speaking'
                  ? 'bg-gradient-to-tr from-[#EC4899] via-[#A855F7] to-[#00D9FF] shadow-[0_0_48px_rgba(236,72,153,0.7)] scale-105'
                  : voiceState === 'listening'
                    ? 'bg-gradient-to-tr from-[#EC4899] via-[#9333EA] to-[#EC4899] shadow-[0_0_32px_rgba(168,85,247,0.55)] animate-pulse'
                    : voiceState === 'failed'
                      ? 'bg-red-500/70'
                      : 'bg-gradient-to-tr from-[#EC4899]/70 to-[#9333EA]/70'
              }`}
            >
              <div className="overflow-hidden rounded-full bg-[#0B192B] ring-2 ring-[#030B16]">
                <CompanionAvatar
                  avatarUrl={companionAvatarUrl || companionProfile?.avatarUrl || ''}
                  name={characterName}
                  size="xl"
                  className="!rounded-full !h-24 !w-24 sm:!h-28 sm:!w-28"
                />
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
              voiceState === 'connecting' || voiceState === 'reconnecting'
                ? 'bg-amber-500/20 text-amber-200'
                : voiceState === 'failed'
                  ? 'bg-red-500/20 text-red-200'
                  : voiceState === 'ended'
                    ? 'bg-zinc-600/30 text-zinc-300'
                    : 'bg-emerald-500/20 text-emerald-300'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                voiceState === 'connecting' || voiceState === 'reconnecting'
                  ? 'animate-pulse bg-amber-300'
                  : voiceState === 'failed'
                    ? 'bg-red-400'
                    : voiceState === 'ended'
                      ? 'bg-zinc-400'
                      : 'animate-pulse bg-emerald-400'
              }`}
            />
            {voiceState === 'connecting'
              ? 'Connecting'
              : voiceState === 'reconnecting'
                ? 'Reconnecting'
                : voiceState === 'failed'
                  ? 'Failed'
                  : voiceState === 'ended'
                    ? 'Ended'
                    : 'Connected'}
          </span>
          {(voiceState === 'listening' ||
            voiceState === 'thinking' ||
            voiceState === 'speaking' ||
            voiceState === 'muted' ||
            callSeconds > 0) && (
            <span className="rounded-full bg-white/10 px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-white">
              {formattedCallDuration}
            </span>
          )}
        </div>

        <p className="mt-2 font-display text-lg font-medium text-white">{statusLabel}</p>

        {activeEngine === 'fallback' && !fallbackListeningSupported && (
          <button
            type="button"
            onClick={() => void toggleManualFallbackRecord()}
            className={`mt-3 flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-medium text-white ${
              fallbackManualRecording
                ? 'bg-red-500'
                : isCompanion
                  ? 'bg-[#DB2777]'
                  : 'bg-sky-600'
            }`}
          >
            <Mic className="h-4 w-4" />
            <span>{fallbackManualRecording ? 'Tap to Send' : 'Tap to Speak'}</span>
          </button>
        )}

        {errorMessage && (
          <div className="mt-4 max-w-md rounded-2xl border border-amber-400/25 bg-[#1a1821]/90 px-4 py-3 text-center text-xs text-amber-200">
            <p>{errorMessage}</p>
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  stopAllHardware();
                  reconnectAttemptsRef.current = 0;
                  void connectLiveSession();
                }}
                className="flex items-center gap-1 rounded-lg bg-white/10 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-white/20"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Retry</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onVoiceSettingsChange({ voiceEngineMode: activeEngine === 'live' ? 'fallback' : 'auto' });
                  stopAllHardware();
                  void startFallbackMode();
                }}
                className="rounded-lg bg-white/10 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-white/20"
              >
                Use Standard Voice
              </button>
              <button
                type="button"
                onClick={handleEndVoice}
                className="rounded-lg bg-white/10 px-3 py-1.5 text-[11px] text-[#A1A1AA] hover:text-white"
              >
                Return to Chat
              </button>
            </div>
          </div>
        )}

        {captionsEnabled && lastCaption && !showTranscript && !showSettings && (
          <div className="mt-6 max-w-lg rounded-2xl bg-black/35 px-4 py-2.5 text-center text-sm leading-relaxed text-zinc-100 backdrop-blur">
            <span className={`mr-1.5 text-[11px] font-semibold uppercase ${lastCaption.speaker === 'user' ? 'text-[#A1A1AA]' : isCompanion ? 'text-[#F472B6]' : 'text-sky-300'}`}>
              {lastCaption.speaker === 'user' ? 'You' : characterName}:
            </span>
            <span>{lastCaption.text}</span>
          </div>
        )}

        {voiceState === 'speaking' && voiceSettings.voiceInterruptible !== false && (
          <p className="mt-3 text-[11px] text-[#A1A1AA]">
            Speak anytime or tap the orb to interrupt
          </p>
        )}

        {/* Live Transcript Drawer */}
        {showTranscript && (
          <div className="absolute inset-x-4 bottom-4 top-2 mx-auto flex max-w-xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#141419]/95 shadow-2xl backdrop-blur">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
              <span className="text-xs font-semibold text-white">Live Transcript</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={transcripts.length === 0}
                  onClick={async () => {
                    const text = transcripts
                      .map((t) => `${t.speaker === 'user' ? 'You' : characterName}: ${t.text}`)
                      .join('\n');
                    await navigator.clipboard.writeText(text);
                    setCopiedTranscript(true);
                    setTimeout(() => setCopiedTranscript(false), 1500);
                  }}
                  className="flex items-center gap-1 rounded-lg bg-[#29262F] px-2 py-1 text-[10px] text-zinc-200 disabled:opacity-40"
                >
                  {copiedTranscript ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  <span>Copy</span>
                </button>
                {onSaveTranscript && (
                  <button
                    type="button"
                    disabled={transcripts.length === 0 || savingTranscript}
                    onClick={async () => {
                      setSavingTranscript(true);
                      try {
                        await onSaveTranscript(transcripts.map((t) => ({ speaker: t.speaker, text: t.text })));
                        onToast('Transcript saved to chat.');
                      } catch {
                        onToast('Could not save transcript.', 'error');
                      } finally {
                        setSavingTranscript(false);
                      }
                    }}
                    className="flex items-center gap-1 rounded-lg bg-[#29262F] px-2 py-1 text-[10px] text-zinc-200 disabled:opacity-40"
                  >
                    <Save className="h-3 w-3" />
                    <span>Save</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setTranscripts([])}
                  className="rounded-lg bg-[#29262F] p-1 text-[#A1A1AA] hover:text-red-400"
                  title="Clear transcript"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowTranscript(false)}
                  className="rounded-lg p-1 text-[#A1A1AA] hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto p-4 text-xs">
              {transcripts.length === 0 ? (
                <p className="text-center text-[#A1A1AA]">Start speaking to see live captions here. Audio recordings are not stored.</p>
              ) : (
                transcripts.map((t) => (
                  <div key={t.id} className={t.speaker === 'user' ? 'text-right' : 'text-left'}>
                    <div className="mb-0.5 text-[10px] text-[#A1A1AA]">
                      {t.speaker === 'user' ? 'You' : characterName} · {t.timestamp}
                    </div>
                    <div
                      className={`inline-block max-w-[85%] rounded-2xl px-3 py-2 text-left leading-relaxed ${
                        t.speaker === 'user'
                          ? 'bg-white/10 text-white'
                          : isCompanion
                            ? 'bg-[#F472B6]/15 text-pink-50'
                            : 'bg-sky-500/15 text-sky-50'
                      }`}
                    >
                      {t.text}
                    </div>
                  </div>
                ))
              )}
              <div ref={transcriptEndRef} />
            </div>
          </div>
        )}

        {/* Voice Settings Drawer */}
        {showSettings && (
          <div className="absolute inset-x-4 bottom-4 top-2 mx-auto flex max-w-xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#141419]/95 shadow-2xl backdrop-blur">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
              <span className="text-xs font-semibold text-white">Voice Settings</span>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="rounded-lg p-1 text-[#A1A1AA] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[#A1A1AA]">Language</span>
                  <select
                    value={voiceSettings.voiceLanguage}
                    onChange={(e) =>
                      onVoiceSettingsChange({
                        voiceLanguage: e.target.value as CompanionVoiceSettings['voiceLanguage'],
                      })
                    }
                    className="w-full rounded-lg bg-[#29262F] px-2.5 py-2 text-white"
                  >
                    <option value="auto">Auto (Tamil / Tanglish / EN)</option>
                    <option value="ta-IN">Tamil (தமிழ்)</option>
                    <option value="en-US">English</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#A1A1AA]">Voice Engine</span>
                  <select
                    value={voiceSettings.voiceEngineMode || 'auto'}
                    onChange={(e) =>
                      onVoiceSettingsChange({
                        voiceEngineMode: e.target.value as VoiceEngineMode,
                      })
                    }
                    className="w-full rounded-lg bg-[#29262F] px-2.5 py-2 text-white"
                  >
                    <option value="auto">Auto (Live + Fallback)</option>
                    <option value="live">Gemini Live Audio</option>
                    <option value="fallback">Standard Voice (STT→TTS)</option>
                  </select>
                </label>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[#A1A1AA]">Voice Gender</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['auto', 'female', 'male'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => onVoiceSettingsChange({ voiceGender: g })}
                      className={`rounded-lg py-1.5 capitalize ${
                        (voiceSettings.voiceGender || 'auto') === g
                          ? isCompanion
                            ? 'bg-[#DB2777] text-white'
                            : 'bg-sky-600 text-white'
                          : 'bg-[#29262F] text-[#A1A1AA]'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[#A1A1AA]">Select Voice</span>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {filteredVoices.map((v) => (
                    <div
                      key={v.id}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2 ${
                        activeVoiceId === v.id
                          ? isCompanion
                            ? 'border-[#F472B6] bg-[#F472B6]/10'
                            : 'border-sky-400 bg-sky-500/10'
                          : 'border-white/10 bg-[#29262F]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onVoiceIdChange(v.id)}
                        className="flex-1 text-left"
                      >
                        <div className="font-medium text-white">{v.label}</div>
                        <div className="text-[10px] text-[#A1A1AA]">
                          {v.gender} · {v.tone}
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={previewingVoice === v.id}
                        onClick={() => void handlePreviewVoice(v.id)}
                        className="rounded-lg bg-white/10 px-2 py-1 text-[10px] text-white hover:bg-white/20"
                      >
                        {previewingVoice === v.id ? '…' : 'Play'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-[#A1A1AA]">Voice Personality Preset</span>
                <div className="flex flex-wrap gap-1.5">
                  {PERSONALITY_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onVoiceSettingsChange({ voicePersonality: p.id })}
                      className={`rounded-full px-3 py-1 text-[11px] font-medium ${
                        (voiceSettings.voicePersonality || 'sweet') === p.id
                          ? isCompanion
                            ? 'bg-[#DB2777] text-white'
                            : 'bg-sky-600 text-white'
                          : 'bg-[#29262F] text-[#A1A1AA]'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <div className="flex justify-between text-[#A1A1AA]">
                    <span>Speed</span>
                    <span className="tabular-nums text-white">{voiceSettings.voiceSpeed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.35}
                    step={0.05}
                    value={voiceSettings.voiceSpeed}
                    onChange={(e) => onVoiceSettingsChange({ voiceSpeed: Number(e.target.value) })}
                    className={`w-full ${isCompanion ? 'accent-[#DB2777]' : 'accent-sky-500'}`}
                  />
                </label>
                <label className="space-y-1">
                  <div className="flex justify-between text-[#A1A1AA]">
                    <span>Pitch</span>
                    <span className="tabular-nums text-white">{voiceSettings.voicePitch.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.85}
                    max={1.25}
                    step={0.02}
                    value={voiceSettings.voicePitch}
                    onChange={(e) => onVoiceSettingsChange({ voicePitch: Number(e.target.value) })}
                    className={`w-full ${isCompanion ? 'accent-[#DB2777]' : 'accent-sky-500'}`}
                  />
                </label>
                <label className="space-y-1">
                  <div className="flex justify-between text-[#A1A1AA]">
                    <span>Volume</span>
                    <span className="tabular-nums text-white">{Math.round((voiceSettings.voiceVolume ?? 1) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={voiceSettings.voiceVolume ?? 1}
                    onChange={(e) => onVoiceSettingsChange({ voiceVolume: Number(e.target.value) })}
                    className={`w-full ${isCompanion ? 'accent-[#DB2777]' : 'accent-sky-500'}`}
                  />
                </label>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    { key: 'voiceAutoListen', label: 'Automatic listening' },
                    { key: 'voiceInterruptible', label: 'Interruptible responses (barge-in)' },
                    { key: 'voiceNoiseReduction', label: 'Noise reduction' },
                    { key: 'voiceEchoCancellation', label: 'Echo cancellation' },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className="flex cursor-pointer items-center justify-between rounded-xl bg-[#29262F] px-3 py-2"
                  >
                    <span className="text-zinc-200">{item.label}</span>
                    <input
                      type="checkbox"
                      checked={voiceSettings[item.key] !== false}
                      onChange={(e) => onVoiceSettingsChange({ [item.key]: e.target.checked })}
                      className={`h-4 w-4 ${isCompanion ? 'accent-[#DB2777]' : 'accent-sky-500'}`}
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}
        {/* Call History Drawer */}
        {showHistory && (
          <div className="absolute inset-x-4 bottom-4 top-2 mx-auto flex max-w-xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#141419]/95 shadow-2xl backdrop-blur">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
              <span className="text-xs font-semibold text-white">Call &amp; Voice History</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowHistory(false);
                    setCallSeconds(0);
                    stopAllHardware();
                    reconnectAttemptsRef.current = 0;
                    void connectLiveSession();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#DB2777] px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90"
                >
                  <PhoneCall className="h-3 w-3" />
                  <span>Call Again</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowHistory(false)}
                  className="rounded-lg p-1 text-[#A1A1AA] hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-3 text-xs">
              {loadingHistory ? (
                <p className="py-8 text-center text-[#A1A1AA]">Loading call history…</p>
              ) : callHistory.length === 0 ? (
                <p className="py-8 text-center text-[#A1A1AA]">No saved voice calls yet.</p>
              ) : (
                callHistory.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-white/10 bg-[#1f1c28] px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[#A1A1AA]">
                        <span className="font-medium text-zinc-200">
                          {new Date(item.createdAt).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {item.durationMs ? (
                          <span className="tabular-nums">· {Math.max(1, Math.round(item.durationMs / 1000))}s</span>
                        ) : null}
                        {item.language ? <span>· {item.language}</span> : null}
                      </div>
                      <p className="line-clamp-2 text-xs text-zinc-200">
                        {item.transcript || item.text || 'Voice session'}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setShowHistory(false);
                          setCallSeconds(0);
                          stopAllHardware();
                          reconnectAttemptsRef.current = 0;
                          void connectLiveSession();
                        }}
                        className="rounded-lg bg-white/10 p-2 text-emerald-300 hover:bg-white/20"
                        title="Call again"
                      >
                        <PhoneCall className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteHistoryItem(item.id)}
                        className="rounded-lg bg-white/10 p-2 text-[#A1A1AA] hover:bg-red-500/20 hover:text-red-400"
                        title="Delete entry"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </main>

      {/* Bottom Controls Bar */}
      <footer className="flex shrink-0 items-center justify-center gap-4 px-4 pb-[max(env(safe-area-inset-bottom,0px),1.5rem)] pt-3 sm:gap-6">
        <button
          type="button"
          onClick={handleToggleMic}
          className={`flex h-14 w-14 items-center justify-center rounded-full transition-transform active:scale-95 ${
            micMuted ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/50' : 'bg-white/10 text-white hover:bg-white/20'
          }`}
          title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
        >
          {micMuted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
        </button>

        <button
          type="button"
          onClick={() => setSpeakerMuted((v) => !v)}
          className={`flex h-14 w-14 items-center justify-center rounded-full transition-transform active:scale-95 ${
            speakerMuted ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/50' : 'bg-white/10 text-white hover:bg-white/20'
          }`}
          title={speakerMuted ? 'Unmute speaker' : 'Mute speaker'}
        >
          {speakerMuted ? <VolumeX className="h-6 w-6" /> : <Volume2 className="h-6 w-6" />}
        </button>

        <button
          type="button"
          onClick={handleEndVoice}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-white transition-transform hover:bg-red-500 active:scale-95"
          title="End voice chat"
        >
          <X className="h-6 w-6" />
        </button>
      </footer>
    </div>
  );
}
