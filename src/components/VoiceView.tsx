import { useEffect, useRef, useState } from 'react';
import { Menu, Mic, MicOff, Square, Volume2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { UserPreferences, VoiceHistoryItem } from '../types.ts';

interface VoiceViewProps {
  preferences: UserPreferences;
  onUpdatePreference: (patch: Partial<UserPreferences>) => Promise<void>;
  onOpenMobileMenu: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

const VOICES: UserPreferences['voiceName'][] = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];

export function VoiceView({
  preferences,
  onUpdatePreference,
  onOpenMobileMenu,
  onToast,
}: VoiceViewProps) {
  const [history, setHistory] = useState<VoiceHistoryItem[]>([]);
  const [language, setLanguage] = useState<'en-US' | 'ta-IN'>(
    preferences.preferredLanguage === 'ta' ? 'ta-IN' : 'en-US'
  );
  const [status, setStatus] = useState<'idle' | 'recording' | 'transcribing' | 'thinking' | 'speaking'>('idle');
  const [lastTranscript, setLastTranscript] = useState('');
  const [lastReply, setLastReply] = useState('');

  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const loadHistory = async () => {
    try {
      const res = await authFetch('/api/voice/history');
      if (res.ok) {
        const data = await res.json();
        setHistory(data.history ?? []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const stopPlayback = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    if (status === 'speaking') setStatus('idle');
  };

  const runVoiceTurn = async (audioBlob: Blob) => {
    setStatus('transcribing');
    try {
      const buf = await audioBlob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
      const audioBase64 = btoa(binary);

      // 1. Speech-to-Text
      const sttRes = await authFetch('/api/voice/transcribe', {
        method: 'POST',
        body: JSON.stringify({
          audioBase64,
          mimeType: audioBlob.type || 'audio/webm',
          language,
        }),
      });
      const sttData = await sttRes.json();
      if (!sttRes.ok) throw new Error(sttData.error || 'Speech recognition failed.');
      const transcript = (sttData.transcript ?? '').trim();
      setLastTranscript(transcript);
      if (!transcript) {
        setStatus('idle');
        onToast('No speech detected. Try speaking clearly.');
        return;
      }

      // 2. AI answer via SSE endpoint (collected concisely for spoken output)
      setStatus('thinking');
      const chatRes = await authFetch('/api/chat/stream', {
        method: 'POST',
        body: JSON.stringify({
          prompt: `${transcript}\n\n(Respond concisely in 2-4 sentences suitable for spoken audio in ${language === 'ta-IN' ? 'Tamil' : 'English'}.)`,
          mode: 'instant',
          assistantType: 'assistant',
          model: 'gemini-helium',
        }),
      });
      if (!chatRes.ok || !chatRes.body) throw new Error('Assistant response failed.');

      const reader = chatRes.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let replyText = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';
        for (const frame of frames) {
          const ev = frame.match(/^event:\s*(.+)$/m)?.[1]?.trim();
          const dt = frame.match(/^data:\s*(.+)$/m)?.[1];
          if (ev === 'delta' && dt) {
            try {
              replyText += String(JSON.parse(dt).text ?? '');
              setLastReply(replyText);
            } catch {
              // ignore
            }
          }
        }
      }

      // 3. Text-to-Speech
      if (replyText.trim()) {
        setStatus('speaking');
        const ttsRes = await authFetch('/api/voice/speak', {
          method: 'POST',
          body: JSON.stringify({
            text: replyText,
            voice: preferences.voiceName,
            language,
          }),
        });
        const ttsData = await ttsRes.json();
        if (!ttsRes.ok) throw new Error(ttsData.error || 'Text-to-speech failed.');
        const audio = new Audio(`data:${ttsData.mimeType};base64,${ttsData.audioBase64}`);
        audioRef.current = audio;
        audio.onended = () => setStatus('idle');
        await audio.play();
      } else {
        setStatus('idle');
      }
      loadHistory();
    } catch (err) {
      setStatus('idle');
      onToast(err instanceof Error ? err.message : 'Voice turn failed.', 'error');
    }
  };

  const toggleRecording = async () => {
    if (status === 'recording') {
      recorderRef.current?.stop();
      return;
    }
    if (status === 'speaking') {
      stopPlayback();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        runVoiceTurn(blob);
      };
      recorderRef.current = recorder;
      recorder.start();
      setStatus('recording');
    } catch {
      onToast('Microphone permission is required to record voice.', 'error');
    }
  };

  return (
    <div className="flex h-full flex-col bg-[var(--bg-main)]">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] md:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <h1 className="font-display text-sm font-semibold text-[var(--text-primary)]">
            Voice Assistant
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as 'en-US' | 'ta-IN')}
            aria-label="Voice language"
            className="rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none"
          >
            <option value="en-US">English</option>
            <option value="ta-IN">Tamil</option>
          </select>
          <select
            value={preferences.voiceName}
            onChange={(e) =>
              onUpdatePreference({ voiceName: e.target.value as UserPreferences['voiceName'] })
            }
            aria-label="Assistant voice"
            className="rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none"
          >
            {VOICES.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-8">
        <div className="mx-auto max-w-2xl">
          <div className="flex flex-col items-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-10 text-center">
            <button
              type="button"
              onClick={toggleRecording}
              disabled={status === 'transcribing' || status === 'thinking'}
              className={`flex h-20 w-20 items-center justify-center rounded-full text-white transition-transform active:scale-95 disabled:opacity-50 ${
                status === 'recording'
                  ? 'bg-red-500'
                  : status === 'speaking'
                    ? 'bg-amber-600'
                    : 'bg-[var(--accent)]'
              }`}
              title={
                status === 'recording'
                  ? 'Stop recording'
                  : status === 'speaking'
                    ? 'Stop playback'
                    : 'Start voice conversation'
              }
            >
              {status === 'recording' ? (
                <MicOff className="h-8 w-8" />
              ) : status === 'speaking' ? (
                <Square className="h-7 w-7 fill-current" />
              ) : (
                <Mic className="h-8 w-8" />
              )}
            </button>
            <h2 className="mt-5 font-display text-lg font-semibold text-[var(--text-primary)]">
              {status === 'idle' && 'Tap to speak'}
              {status === 'recording' && 'Listening… tap to send'}
              {status === 'transcribing' && 'Transcribing your speech…'}
              {status === 'thinking' && 'Preparing response…'}
              {status === 'speaking' && 'Playing voice response… tap to stop'}
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Microphone access is requested only when you click record.
            </p>

            {(lastTranscript || lastReply) && (
              <div className="mt-6 w-full space-y-3 border-t border-[var(--border-subtle)] pt-5 text-left text-sm">
                {lastTranscript && (
                  <div>
                    <div className="text-xs font-medium text-[var(--text-muted)]">You said</div>
                    <p className="mt-0.5 text-[var(--text-primary)]">{lastTranscript}</p>
                  </div>
                )}
                {lastReply && (
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>Assistant reply</span>
                    </div>
                    <p className="mt-0.5 text-[var(--text-secondary)]">{lastReply}</p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Voice History */}
          <div className="mt-8">
            <h3 className="mb-3 text-xs font-semibold text-[var(--text-muted)]">Recent voice activity</h3>
            {history.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No voice interactions recorded yet.</p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                {history.slice(0, 12).map((item) => (
                  <div key={item.id} className="px-4 py-3 text-xs">
                    <div className="flex items-center justify-between text-[var(--text-muted)]">
                      <span>
                        {item.direction === 'stt' ? 'Speech input' : `Voice output · ${item.voiceName ?? 'Kore'}`} · {item.language}
                      </span>
                      <span className="tabular-nums">
                        {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[var(--text-primary)]">{item.transcript}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
