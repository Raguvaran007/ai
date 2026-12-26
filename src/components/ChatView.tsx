import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  AudioLines,
  BookmarkPlus,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  History,
  Image as ImageIcon,
  Menu,
  Mic,
  MicOff,
  PanelRightOpen,
  Paperclip,
  Pencil,
  RefreshCw,
  Share2,
  ShieldCheck,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { isNativePlatform } from '../lib/api.ts';
import { pickImageNative, triggerHaptic } from '../lib/native.ts';
import type {
  ArtifactItem,
  CanvasFile,
  ChartSpec,
  CompanionVoiceMeta,
  CompanionVoiceSettings,
  ConversationItem,
  DocumentItem,
  MessageItem,
  ProjectItem,
  ReasoningMode,
  SearchHistoryItem,
  SourceCitation,
  ToolRecord,
  UserPreferences,
  VerificationReport,
  WorkspaceConfig,
} from '../types.ts';
import { ArtifactCard } from './ArtifactCard.tsx';
import { CanvasDrawer } from './CanvasDrawer.tsx';
import { DataChart } from './DataChart.tsx';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';
import { ModelSelector } from './ModelSelector.tsx';
import { RealtimeVoiceOverlay } from './RealtimeVoiceOverlay.tsx';

function extensionForLanguage(lang: string): string {
  const l = (lang || '').toLowerCase();
  if (l === 'typescript' || l === 'ts') return 'ts';
  if (l === 'tsx') return 'tsx';
  if (l === 'javascript' || l === 'js') return 'js';
  if (l === 'jsx') return 'jsx';
  if (l === 'python' || l === 'py') return 'py';
  if (l === 'html' || l === 'htm') return 'html';
  if (l === 'svg') return 'svg';
  if (l === 'css') return 'css';
  if (l === 'json') return 'json';
  if (l === 'sql') return 'sql';
  if (l === 'markdown' || l === 'md') return 'md';
  if (l === 'csharp' || l === 'cs') return 'cs';
  if (l === 'java') return 'java';
  if (l === 'bash' || l === 'sh') return 'sh';
  return 'txt';
}

const ASSISTANT_VOICE_STORAGE_KEY = 'vektor_assistant_voice_settings';
const ASSISTANT_VOICES: CompanionVoiceMeta[] = [
  { id: 'Kore', label: 'Kore', gender: 'Female', tone: 'Warm & balanced', languages: 'EN / TA / Tanglish' },
  { id: 'Zephyr', label: 'Zephyr', gender: 'Female', tone: 'Bright & clear', languages: 'EN / TA / Tanglish' },
  { id: 'Puck', label: 'Puck', gender: 'Male', tone: 'Upbeat & friendly', languages: 'EN / TA / Tanglish' },
  { id: 'Charon', label: 'Charon', gender: 'Male', tone: 'Calm & informative', languages: 'EN / TA / Tanglish' },
  { id: 'Fenrir', label: 'Fenrir', gender: 'Male', tone: 'Deep & expressive', languages: 'EN / TA / Tanglish' },
];
const DEFAULT_ASSISTANT_VOICE_SETTINGS: CompanionVoiceSettings = {
  voiceSpeed: 1.0,
  voicePitch: 1.0,
  voiceLanguage: 'auto',
  voiceMode: 'text_and_voice',
  autoVoiceReply: false,
  voiceTone: 'soft_gentle',
  voiceGender: 'auto',
  voicePersonality: 'natural',
  voiceVolume: 1,
  voiceAutoListen: true,
  voiceInterruptible: true,
  voiceNoiseReduction: true,
  voiceEchoCancellation: true,
  voiceLiveCaptions: true,
  voiceEngineMode: 'auto',
};

interface ChatViewProps {
  config: WorkspaceConfig;
  preferences: UserPreferences;
  assistantType: 'assistant' | 'developer' | 'research';
  conversation: ConversationItem | null;
  messages: MessageItem[];
  documents: DocumentItem[];
  projects: ProjectItem[];
  activeProjectId: number | null;
  preselectedDocIds?: number[];
  onClearPreselectedDocs?: () => void;
  initialPrompt?: string;
  onClearInitialPrompt?: () => void;
  onSelectProject: (id: number | null) => void;
  onOpenMobileMenu: () => void;
  onConversationCreated: (convId: number) => void;
  onRenameConversation: (convId: number, title: string) => Promise<void>;
  onUpdatePreference: (patch: Partial<UserPreferences>) => Promise<void>;
  onMessagesChange: (updater: (prev: MessageItem[]) => MessageItem[]) => void;
  onDocumentsRefresh: () => void;
  onMemorySaved: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

const SUGGESTED_PROMPTS: Record<'assistant' | 'developer' | 'research', string[]> = {
  assistant: [
    'Compare compound interest vs simple interest on ₹1,00,000 at 8.5% for 5 years and show a chart.',
    'Explain artificial intelligence in simple Tamil with 3 practical everyday examples.',
    'What is the exact number of days between 2026-12-20 and 2027-06-15?',
    'Draft a concise product requirements checklist for a web application.',
  ],
  developer: [
    'Design a normalized PostgreSQL schema for a multi-tenant project management API.',
    'Review this React hook pattern for memory leaks and race conditions.',
    'Write a clean TypeScript binary search utility with edge-case unit tests.',
    'Compare REST SSE streaming vs WebSockets for incremental AI responses.',
  ],
  research: [
    'Summarize recent open-weight language model benchmarks and trade-offs with sources.',
    'Compare PostgreSQL vs SQL Server for small-team self-hosted web apps.',
    'What are current best practices for preventing prompt injection in RAG apps?',
    'Research the latest renewable energy adoption trends in India with citations.',
  ],
};

export function ChatView({
  config,
  preferences,
  assistantType,
  conversation,
  messages,
  documents,
  projects,
  activeProjectId,
  preselectedDocIds,
  onClearPreselectedDocs,
  initialPrompt,
  onClearInitialPrompt,
  onSelectProject,
  onOpenMobileMenu,
  onConversationCreated,
  onRenameConversation,
  onUpdatePreference,
  onMessagesChange,
  onDocumentsRefresh,
  onMemorySaved,
  onToast,
}: ChatViewProps) {
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState<string>(conversation?.model || 'vektor-auto');
  const [mode, setMode] = useState<ReasoningMode>(
    assistantType === 'research' ? 'deep_research' : conversation?.mode || 'instant'
  );
  const [webSearch, setWebSearch] = useState<boolean>(
    assistantType === 'research' ? true : Boolean(conversation?.webSearchDefault)
  );
  const [isStreaming, setIsStreaming] = useState(false);
  const [progressSteps, setProgressSteps] = useState<string[]>([]);
  const [liveStatusLabel, setLiveStatusLabel] = useState<string>('');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [expandedSourcesId, setExpandedSourcesId] = useState<number | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  const [selectedDocIds, setSelectedDocIds] = useState<number[]>([]);
  const [imageAttachment, setImageAttachment] = useState<{
    name: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
    data: string;
    previewUrl: string;
  } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<number | null>(null);
  const [renamingConv, setRenamingConv] = useState(false);
  const [renameText, setRenameText] = useState('');
  const [showResearchHistory, setShowResearchHistory] = useState(false);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [savedMemoryMsgId, setSavedMemoryMsgId] = useState<number | null>(null);
  const [voiceOverlayOpen, setVoiceOverlayOpen] = useState(false);
  const [canvasOpen, setCanvasOpen] = useState(false);
  const [canvasFiles, setCanvasFiles] = useState<CanvasFile[]>([]);
  const [activeCanvasId, setActiveCanvasId] = useState<string | null>(null);
  const [assistantVoiceSettings, setAssistantVoiceSettings] = useState<CompanionVoiceSettings>(() => {
    try {
      const raw = localStorage.getItem(ASSISTANT_VOICE_STORAGE_KEY);
      if (raw) return { ...DEFAULT_ASSISTANT_VOICE_SETTINGS, ...JSON.parse(raw) };
    } catch {
      // ignore storage errors
    }
    return DEFAULT_ASSISTANT_VOICE_SETTINGS;
  });

  const [langMenuOpen, setLangMenuOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const langMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!langMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLangMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [langMenuOpen]);

  useEffect(() => {
    if (conversation) {
      setModel(conversation.model);
      setMode(conversation.mode);
      setWebSearch(conversation.webSearchDefault);
    } else {
      setModel('vektor-auto');
      setMode(assistantType === 'research' ? 'deep_research' : 'instant');
      setWebSearch(assistantType === 'research');
    }
  }, [conversation, assistantType]);

  useEffect(() => {
    if (preselectedDocIds && preselectedDocIds.length > 0) {
      setSelectedDocIds((prev) => Array.from(new Set([...prev, ...preselectedDocIds])));
      onClearPreselectedDocs?.();
    }
  }, [preselectedDocIds, onClearPreselectedDocs]);

  useEffect(() => {
    if (initialPrompt && initialPrompt.trim()) {
      setPrompt(initialPrompt);
      onClearInitialPrompt?.();
      textareaRef.current?.focus();
    }
  }, [initialPrompt, onClearInitialPrompt]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
  }, [messages.length, isStreaming]);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [prompt]);

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
    setLiveStatusLabel('');
    setProgressSteps([]);
  };

  const sendMessage = async (textOverride?: string, regenerateFromId?: number, modelOverride?: string) => {
    const text = (textOverride ?? prompt).trim();
    if (!text || isStreaming) return;
    void triggerHaptic('light');
    const activeModel = modelOverride || model;
    if (modelOverride) {
      setModel(modelOverride);
    }

    if (!textOverride) {
      setPrompt('');
    }
    const imgToSend = imageAttachment
      ? {
          name: imageAttachment.name,
          mimeType: imageAttachment.mimeType,
          data: imageAttachment.data,
        }
      : null;
    const docsToSend = [...selectedDocIds];
    setImageAttachment(null);

    const tempUserId = -Date.now();
    const tempAssistantId = -(Date.now() + 1);

    if (!regenerateFromId) {
      const userMsg: MessageItem = {
        id: tempUserId,
        conversationId: conversation?.id ?? 0,
        role: 'user',
        content: text,
        status: 'completed',
        model: activeModel,
        mode,
        attachmentMetaJson: imgToSend
          ? { type: 'image', name: imgToSend.name, mimeType: imgToSend.mimeType }
          : docsToSend.length > 0
            ? { type: 'documents', documentIds: docsToSend }
            : null,
        createdAt: new Date().toISOString(),
      };
      onMessagesChange((prev) => [...prev, userMsg]);
    }

    const assistantPlaceholder: MessageItem = {
      id: tempAssistantId,
      conversationId: conversation?.id ?? 0,
      role: 'assistant',
      content: '',
      status: 'streaming',
      model,
      mode,
      sourcesJson: [],
      toolCallsJson: [],
      chartDataJson: [],
      artifactsJson: [],
      progressStepsJson: [],
      createdAt: new Date().toISOString(),
    };
    onMessagesChange((prev) => [...prev, assistantPlaceholder]);

    setIsStreaming(true);
    setProgressSteps(['Connecting to AI']);
    setLiveStatusLabel('Connecting to AI');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await authFetch('/api/chat/stream', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          conversationId: conversation?.id,
          prompt: text,
          mode,
          assistantType,
          model: activeModel,
          webSearch,
          projectId: activeProjectId,
          documentIds: docsToSend.length > 0 ? docsToSend : undefined,
          regenerateFromMessageId: regenerateFromId,
          imageAttachment: imgToSend,
        }),
      });

      if (!response.ok || !response.body) {
        const errPayload = await response.json().catch(() => ({ error: 'Request failed.' }));
        throw new Error(errPayload.error || `HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const eventMatch = frame.match(/^event:\s*(.+)$/m);
          const dataMatch = frame.match(/^data:\s*(.+)$/m);
          if (!eventMatch || !dataMatch) continue;
          const eventName = eventMatch[1].trim();
          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(dataMatch[1]);
          } catch {
            continue;
          }

          if (eventName === 'init') {
            const newConvId = Number(payload.conversationId);
            if (!conversation && newConvId) {
              onConversationCreated(newConvId);
            }
          } else if (eventName === 'status') {
            if (Array.isArray(payload.steps)) {
              setProgressSteps(payload.steps as string[]);
            }
            if (typeof payload.label === 'string' && payload.label) {
              setLiveStatusLabel(payload.label);
            }
          } else if (eventName === 'delta') {
            const deltaText = String(payload.text ?? '');
            if (deltaText) {
              setLiveStatusLabel('');
            }
            onMessagesChange((prev) =>
              prev.map((m) => (m.id === tempAssistantId ? { ...m, content: m.content + deltaText } : m))
            );
          } else if (eventName === 'tool_done') {
            const rec = payload as unknown as ToolRecord;
            onMessagesChange((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? { ...m, toolCallsJson: [...(m.toolCallsJson ?? []), rec] }
                  : m
              )
            );
          } else if (eventName === 'chart') {
            const chart = payload as unknown as ChartSpec;
            onMessagesChange((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? { ...m, chartDataJson: [...(m.chartDataJson ?? []), chart] }
                  : m
              )
            );
          } else if (eventName === 'artifact') {
            const art = payload as unknown as ArtifactItem;
            setLiveStatusLabel('');
            onMessagesChange((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? { ...m, artifactsJson: [...(m.artifactsJson ?? []), art] }
                  : m
              )
            );
          } else if (eventName === 'sources') {
            const sources = payload as unknown as SourceCitation[];
            onMessagesChange((prev) =>
              prev.map((m) => (m.id === tempAssistantId ? { ...m, sourcesJson: sources } : m))
            );
          } else if (eventName === 'verification') {
            const v = payload as unknown as VerificationReport;
            onMessagesChange((prev) =>
              prev.map((m) => (m.id === tempAssistantId ? { ...m, verificationJson: v } : m))
            );
          } else if (eventName === 'done') {
            const saved = payload.message as MessageItem | undefined;
            if (saved) {
              onMessagesChange((prev) =>
                prev.map((m) => (m.id === tempAssistantId ? saved : m))
              );
            }
            if (typeof payload.conversationId === 'number') {
              onConversationCreated(payload.conversationId);
            }
          } else if (eventName === 'error') {
            const msg = String(payload.message ?? 'Generation failed.');
            const errCode = typeof payload.code === 'string' ? payload.code : undefined;
            const suggestSwitch = Boolean(payload.suggestModelSwitch);
            setLiveStatusLabel('Connection failed');
            onToast(msg, 'error');
            onMessagesChange((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? {
                      ...m,
                      status: 'error',
                      errorCode: errCode,
                      suggestModelSwitch: suggestSwitch,
                      content: m.content || `Error: ${msg}`,
                    }
                  : m
              )
            );
          }
        }
      }
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') {
        onMessagesChange((prev) =>
          prev.map((m) =>
            m.id === tempAssistantId
              ? { ...m, status: 'interrupted', content: m.content || '*(Generation stopped)*' }
              : m
          )
        );
      } else {
        const msg = error instanceof Error ? error.message : 'Unable to complete request.';
        setLiveStatusLabel('Connection failed');
        onToast(msg, 'error');
        onMessagesChange((prev) =>
          prev.map((m) =>
            m.id === tempAssistantId
              ? {
                  ...m,
                  status: 'error',
                  suggestModelSwitch: activeModel !== 'gemini-3.5-flash-lite',
                  content: `Error: ${msg}`,
                }
              : m
          )
        );
      }
    } finally {
      setIsStreaming(false);
      setProgressSteps([]);
      setLiveStatusLabel('');
      abortRef.current = null;
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.type.startsWith('image/')) {
      const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
      if (!allowed.includes(file.type)) {
        onToast('Supported image formats: PNG, JPEG, WebP, GIF.', 'error');
        return;
      }
      if (file.size > 6 * 1024 * 1024) {
        onToast('Image must be smaller than 6 MB.', 'error');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result);
        const base64 = dataUrl.split(',')[1] ?? '';
        setImageAttachment({
          name: file.name,
          mimeType: file.type as 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif',
          data: base64,
          previewUrl: dataUrl,
        });
      };
      reader.readAsDataURL(file);
      return;
    }

    // Upload document into RAG Knowledge Base
    const formData = new FormData();
    formData.append('file', file);
    onToast(`Processing ${file.name}…`);
    try {
      const res = await authFetch('/api/documents/upload', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      onDocumentsRefresh();
      setSelectedDocIds((prev) => [...prev, data.document.id]);
      onToast(`Attached ${file.name} to this conversation.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Document upload failed.', 'error');
    }
  };

  const handleNativeCamera = async () => {
    try {
      const captured = await pickImageNative('camera');
      if (captured) {
        setImageAttachment(captured);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Camera capture was cancelled or denied.', 'error');
    }
  };

  const toggleRecording = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        setIsTranscribing(true);
        try {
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
              language: preferences.preferredLanguage === 'ta' ? 'ta-IN' : 'en-US',
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Transcription failed.');
          if (data.transcript) {
            setPrompt((prev) => (prev ? `${prev} ${data.transcript}` : data.transcript));
          }
        } catch (err) {
          onToast(err instanceof Error ? err.message : 'Voice transcription failed.', 'error');
        } finally {
          setIsTranscribing(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      onToast('Microphone permission is required for voice input.', 'error');
    }
  };

  const handleCopy = async (id: number, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleReadAloud = async (msg: MessageItem) => {
    if (speakingMsgId === msg.id) {
      audioRef.current?.pause();
      setSpeakingMsgId(null);
      return;
    }
    try {
      setSpeakingMsgId(msg.id);
      const res = await authFetch('/api/voice/speak', {
        method: 'POST',
        body: JSON.stringify({
          text: msg.content,
          voice: preferences.voiceName || 'Kore',
          language: msg.language === 'ta' ? 'ta-IN' : 'en-US',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Speech synthesis failed.');
      audioRef.current?.pause();
      const audio = new Audio(`data:${data.mimeType};base64,${data.audioBase64}`);
      audioRef.current = audio;
      audio.onended = () => setSpeakingMsgId(null);
      await audio.play();
    } catch (err) {
      setSpeakingMsgId(null);
      onToast(err instanceof Error ? err.message : 'Could not play audio.', 'error');
    }
  };

  const handleFeedback = async (msgId: number, value: 'up' | 'down') => {
    if (msgId < 0) return;
    const current = messages.find((m) => m.id === msgId)?.feedback;
    const next = current === value ? null : value;
    try {
      await authFetch(`/api/messages/${msgId}/feedback`, {
        method: 'PATCH',
        body: JSON.stringify({ feedback: next }),
      });
      onMessagesChange((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, feedback: next } : m))
      );
    } catch {
      onToast('Could not save feedback.', 'error');
    }
  };

  const handleDeleteMessage = async (msgId: number) => {
    if (msgId < 0) {
      onMessagesChange((prev) => prev.filter((m) => m.id !== msgId));
      return;
    }
    try {
      await authFetch(`/api/messages/${msgId}`, { method: 'DELETE' });
      onMessagesChange((prev) => prev.filter((m) => m.id !== msgId));
    } catch {
      onToast('Could not delete message.', 'error');
    }
  };

  const handleExportMarkdown = (msg: MessageItem) => {
    const sources = msg.sourcesJson ?? [];
    const md = [
      msg.content,
      sources.length > 0
        ? `\n\n## Sources\n${sources.map((s) => `- [${s.title}](${s.url})`).join('\n')}`
        : '',
    ].join('');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `response-${msg.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportConversation = () => {
    if (messages.length === 0) return;
    const title = conversation?.title || 'Conversation';
    const body = messages
      .map((m) => {
        const heading = m.role === 'user' ? '## You' : `## ${config.appName}`;
        const sources =
          m.sourcesJson && m.sourcesJson.length > 0
            ? `\n\n### Sources\n${m.sourcesJson.map((s) => `- [${s.title}](${s.url})`).join('\n')}`
            : '';
        return `${heading}\n\n${m.content}${sources}`;
      })
      .join('\n\n---\n\n');
    const md = `# ${title}\n\n${body}\n`;
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'conversation'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveToMemory = async (msg: MessageItem) => {
    const snippet = msg.content.replace(/```[\s\S]*?```/g, '[code omitted]').replace(/\s+/g, ' ').trim().slice(0, 500);
    if (snippet.length < 4) {
      onToast('Message is too short to save to memory.', 'error');
      return;
    }
    try {
      const res = await authFetch('/api/memories', {
        method: 'POST',
        body: JSON.stringify({
          category: msg.role === 'user' ? 'fact' : 'decision',
          content: snippet,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save memory.');
      setSavedMemoryMsgId(msg.id);
      setTimeout(() => setSavedMemoryMsgId((cur) => (cur === msg.id ? null : cur)), 2000);
      onMemorySaved();
      onToast('Saved to long-term memory.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save memory.', 'error');
    }
  };

  const loadResearchHistory = async () => {
    setLoadingHistory(true);
    try {
      const res = await authFetch('/api/search-history');
      if (res.ok) {
        const data = await res.json();
        setSearchHistory(data.history ?? []);
      }
    } catch {
      onToast('Could not load research history.', 'error');
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleToggleHistory = () => {
    const next = !showResearchHistory;
    setShowResearchHistory(next);
    if (next) loadResearchHistory();
  };

  const handleDeleteHistoryItem = async (id: number) => {
    try {
      const res = await authFetch(`/api/search-history/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error();
      setSearchHistory((prev) => prev.filter((item) => item.id !== id));
    } catch {
      onToast('Could not delete search history item.', 'error');
    }
  };

  const handleCommitRename = async () => {
    if (!conversation) return;
    const next = renameText.trim();
    setRenamingConv(false);
    if (next && next !== conversation.title) {
      await onRenameConversation(conversation.id, next);
    }
  };

  const handleRegenerate = (assistantIdx: number) => {
    for (let i = assistantIdx - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        sendMessage(messages[i].content, messages[assistantIdx].id > 0 ? messages[assistantIdx].id : undefined);
        return;
      }
    }
  };

  const titleLabel =
    assistantType === 'developer'
      ? 'AI Developer'
      : assistantType === 'research'
        ? 'Deep Research'
        : config.appName;

  const openInCanvas = (code: string, language: string) => {
    const ext = extensionForLanguage(language);
    const id = `cf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nextIndex = canvasFiles.length + 1;
    const file: CanvasFile = {
      id,
      filename: `snippet-${nextIndex}.${ext}`,
      language: language || 'text',
      content: code,
      history: [code],
      historyIndex: 0,
    };
    setCanvasFiles((prev) => [...prev, file]);
    setActiveCanvasId(id);
    setCanvasOpen(true);
  };

  const handleAddCanvasFile = () => {
    const id = `cf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nextIndex = canvasFiles.length + 1;
    const file: CanvasFile = {
      id,
      filename: `note-${nextIndex}.md`,
      language: 'markdown',
      content: '',
      history: [''],
      historyIndex: 0,
    };
    setCanvasFiles((prev) => [...prev, file]);
    setActiveCanvasId(id);
    setCanvasOpen(true);
  };

  const handleCloseCanvasFile = (id: string) => {
    setCanvasFiles((prev) => {
      const remaining = prev.filter((f) => f.id !== id);
      if (activeCanvasId === id) {
        setActiveCanvasId(remaining.length > 0 ? remaining[remaining.length - 1].id : null);
      }
      return remaining;
    });
  };

  const handleRenameCanvasFile = (id: string, filename: string) => {
    setCanvasFiles((prev) => prev.map((f) => (f.id === id ? { ...f, filename } : f)));
  };

  const handleUpdateCanvasContent = (id: string, content: string) => {
    setCanvasFiles((prev) =>
      prev.map((f) => {
        if (f.id !== id) return f;
        const base = f.history.slice(0, f.historyIndex + 1);
        const nextHistory = [...base, content].slice(-40);
        return {
          ...f,
          content,
          history: nextHistory,
          historyIndex: nextHistory.length - 1,
        };
      })
    );
  };

  const handleUndoCanvas = (id: string) => {
    setCanvasFiles((prev) =>
      prev.map((f) => {
        if (f.id !== id || f.historyIndex <= 0) return f;
        const nextIndex = f.historyIndex - 1;
        return { ...f, historyIndex: nextIndex, content: f.history[nextIndex] };
      })
    );
  };

  const handleRedoCanvas = (id: string) => {
    setCanvasFiles((prev) =>
      prev.map((f) => {
        if (f.id !== id || f.historyIndex >= f.history.length - 1) return f;
        const nextIndex = f.historyIndex + 1;
        return { ...f, historyIndex: nextIndex, content: f.history[nextIndex] };
      })
    );
  };

  const attachedDocs = documents.filter((d) => selectedDocIds.includes(d.id));

  return (
    <div className="flex h-full w-full overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col bg-[var(--bg-main)]">
      {/* Compact single-row header — exact 56px height; Mobile: Menu | Vektor AI | Auto | Language */}
      <header className="flex h-[56px] min-h-[56px] w-full shrink-0 items-center justify-between gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-header,var(--bg-sidebar))]/95 px-2 backdrop-blur-sm sm:gap-2.5 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2.5">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] lg:hidden"
            title="Open menu"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>

          {renamingConv && conversation ? (
            <div className="flex min-w-0 flex-1 items-center gap-1">
              <input
                type="text"
                value={renameText}
                autoFocus
                onChange={(e) => setRenameText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCommitRename();
                  if (e.key === 'Escape') setRenamingConv(false);
                }}
                className="min-w-0 flex-1 max-w-[200px] rounded-lg bg-[var(--bg-input)] px-2.5 py-1 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
              <button
                type="button"
                onClick={handleCommitRename}
                className="shrink-0 rounded p-1 text-emerald-500 hover:bg-[var(--bg-surface-hover)]"
                title="Save title"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex min-w-0 shrink items-center gap-1">
              <span className="truncate font-display text-[13px] font-semibold text-[var(--text-primary)] whitespace-nowrap sm:max-w-[180px] sm:text-sm md:max-w-[220px]">
                {conversation ? conversation.title : titleLabel}
              </span>
              {conversation && (
                <button
                  type="button"
                  onClick={() => {
                    setRenameText(conversation.title);
                    setRenamingConv(true);
                  }}
                  className="hidden shrink-0 rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] sm:inline-flex"
                  title="Rename conversation"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              )}
            </div>
          )}

          <ModelSelector
            models={config.models}
            value={model}
            onChange={(nextId) => setModel(nextId)}
          />
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* Mobile & Tablet Language Dropdown */}
          <div ref={langMenuRef} className="relative md:hidden">
            <button
              type="button"
              onClick={() => setLangMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={langMenuOpen}
              aria-label="Response language"
              className="flex h-9 items-center gap-1 rounded-lg bg-[var(--bg-input)] px-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] whitespace-nowrap"
            >
              <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span>
                {preferences.preferredLanguage === 'ta'
                  ? 'தமிழ்'
                  : preferences.preferredLanguage === 'en'
                    ? 'EN'
                    : 'Auto'}
              </span>
              <ChevronDown className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
            </button>

            {langMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full z-50 mt-1.5 w-36 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-2xl"
              >
                {(
                  [
                    { value: 'auto', label: 'Auto Detect' },
                    { value: 'en', label: 'English (EN)' },
                    { value: 'ta', label: 'தமிழ் (Tamil)' },
                  ] as const
                ).map((opt) => {
                  const active = preferences.preferredLanguage === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onUpdatePreference({ preferredLanguage: opt.value });
                        setLangMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                        active
                          ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                          : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Desktop inline Tamil & English quick-switch (preserved) */}
          <div
            role="group"
            aria-label="Response language"
            className="hidden items-center rounded-lg bg-[var(--bg-input)] p-0.5 md:flex"
          >
            {(
              [
                { value: 'auto', label: 'Auto' },
                { value: 'en', label: 'EN' },
                { value: 'ta', label: 'தமிழ்' },
              ] as const
            ).map((opt) => {
              const active = preferences.preferredLanguage === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onUpdatePreference({ preferredLanguage: opt.value })}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  title={
                    opt.value === 'auto'
                      ? 'Auto-detect language'
                      : opt.value === 'en'
                        ? 'Respond in English'
                        : 'Respond in Tamil'
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {projects.length > 0 && !conversation && (
            <select
              value={activeProjectId ?? ''}
              onChange={(e) => onSelectProject(e.target.value ? Number(e.target.value) : null)}
              aria-label="Project scope"
              className="hidden rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] focus:outline-none lg:block"
            >
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}

          {assistantType === 'research' && (
            <button
              type="button"
              onClick={handleToggleHistory}
              className={`hidden items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 md:flex ${
                showResearchHistory
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
              }`}
              title="Research history"
            >
              <History className="h-3.5 w-3.5" />
              <span>History</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (!canvasOpen && canvasFiles.length === 0) {
                handleAddCanvasFile();
              } else {
                setCanvasOpen((v) => !v);
              }
            }}
            className={`hidden h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 md:flex ${
              canvasOpen
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
            }`}
            title="Toggle Canvas editor"
          >
            <PanelRightOpen className="h-3.5 w-3.5" />
            <span>Canvas</span>
            {canvasFiles.length > 0 && (
              <span className="text-[10px] tabular-nums opacity-80">({canvasFiles.length})</span>
            )}
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleExportConversation}
              className="hidden h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] md:flex"
              title="Export full conversation as Markdown"
            >
              <Download className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Collapsible Research History Panel */}
      {assistantType === 'research' && showResearchHistory && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
          <div className="mx-auto max-w-3xl">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Recent web research history
              </span>
              <button
                type="button"
                onClick={() => setShowResearchHistory(false)}
                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)]"
                title="Close history"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {loadingHistory ? (
              <p className="text-xs text-[var(--text-muted)]">Loading history…</p>
            ) : searchHistory.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No grounded searches recorded yet.</p>
            ) : (
              <div className="max-h-56 divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-main)]">
                {searchHistory.map((item) => (
                  <div key={item.id} className="flex items-start justify-between gap-3 px-3 py-2.5 text-xs">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => {
                          setShowResearchHistory(false);
                          setPrompt(item.query);
                          textareaRef.current?.focus();
                        }}
                        className="line-clamp-1 text-left font-medium text-[var(--text-primary)] hover:text-[var(--accent)]"
                        title="Reuse query"
                      >
                        {item.query}
                      </button>
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                        {item.resultCount} source(s) · {new Date(item.createdAt).toLocaleDateString()}
                      </p>
                      {item.sourcesJson && item.sourcesJson.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                          {item.sourcesJson.slice(0, 3).map((s) => (
                            <a
                              key={s.url}
                              href={s.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
                            >
                              <ExternalLink className="h-2.5 w-2.5" />
                              <span className="max-w-[160px] truncate">{s.title}</span>
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteHistoryItem(item.id)}
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-red-500"
                      title="Remove history entry"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Scrollable conversation area */}
      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-3xl">
          {messages.length === 0 ? (
            <div className="flex min-h-[56vh] flex-col items-center justify-center text-center">
              <div
                className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl text-lg font-bold text-white"
                style={{ backgroundColor: config.accentColor }}
              >
                {config.logoText || 'V'}
              </div>
              <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
                {assistantType === 'developer'
                  ? 'What are we building or debugging?'
                  : assistantType === 'research'
                    ? 'What would you like to research?'
                    : 'How can I help today?'}
              </h1>
              <p className="mt-2 max-w-lg text-sm text-[var(--text-secondary)]">
                Ask in English or Tamil. Use tools for calculations, code review, live web search with citations, charts, and document analysis.
              </p>
              <div className="mt-8 grid w-full max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                {SUGGESTED_PROMPTS[assistantType].map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => sendMessage(suggestion)}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-left text-xs leading-relaxed text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] transition-colors"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {messages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                const sources = msg.sourcesJson ?? [];
                const tools = msg.toolCallsJson ?? [];
                const charts = msg.chartDataJson ?? [];
                const artifacts = msg.artifactsJson ?? [];
                const verification = msg.verificationJson;

                return (
                  <div key={msg.id} className={`group flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                    {isUser ? (
                      <div className="max-w-[85%]">
                        {editingMsgId === msg.id ? (
                          <div className="w-full min-w-0 max-w-full rounded-2xl bg-[var(--bg-input)] p-3">
                            <textarea
                              value={editingText}
                              onChange={(e) => setEditingText(e.target.value)}
                              rows={3}
                              className="w-full resize-none bg-transparent text-sm text-[var(--text-primary)] focus:outline-none"
                            />
                            <div className="mt-2 flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingMsgId(null)}
                                className="rounded-lg px-3 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = editingText.trim();
                                  setEditingMsgId(null);
                                  if (next) sendMessage(next);
                                }}
                                className="rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-medium text-white"
                              >
                                Resend
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="rounded-2xl bg-[var(--bg-input)] px-4 py-2.5 text-sm leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap">
                              {msg.attachmentMetaJson?.type === 'image' && (
                                <div className="mb-1.5 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                                  <ImageIcon className="h-3.5 w-3.5" />
                                  <span>{msg.attachmentMetaJson.name}</span>
                                </div>
                              )}
                              {msg.attachmentMetaJson?.type === 'documents' && (
                                <div className="mb-1.5 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                                  <FileText className="h-3.5 w-3.5" />
                                  <span>{msg.attachmentMetaJson.documentIds?.length ?? 1} document(s) attached</span>
                                </div>
                              )}
                              {msg.content}
                            </div>
                            <div className="mt-1 flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsgId(msg.id);
                                  setEditingText(msg.content);
                                }}
                                className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                                title="Edit and resend"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopy(msg.id, msg.content)}
                                className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                                title="Copy"
                              >
                                {copiedId === msg.id ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSaveToMemory(msg)}
                                className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                                title="Save to memory"
                              >
                                {savedMemoryMsgId === msg.id ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                                ) : (
                                  <BookmarkPlus className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteMessage(msg.id)}
                                className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-red-500"
                                title="Delete"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="w-full">
                        {/* Live status line (shown only while streaming before first content token arrives) */}
                        {msg.status === 'streaming' && !msg.content && (
                          <div className="mb-2 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                            <Wrench className="h-3.5 w-3.5 shrink-0" />
                            <span>{liveStatusLabel || progressSteps[progressSteps.length - 1] || 'Connecting to AI'}…</span>
                          </div>
                        )}
                        {tools.length > 0 && msg.status !== 'streaming' && (
                          <div className="mb-2 text-xs text-[var(--text-muted)]">
                            Tools: {tools.map((t) => `${t.name.replace('Tool', '')} (${t.status})`).join(' · ')}
                          </div>
                        )}

                        {msg.content ? (
                          <MarkdownRenderer content={msg.content} onOpenInCanvas={openInCanvas} />
                        ) : null}

                        {/* Error recovery actions */}
                        {msg.status === 'error' && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleRegenerate(idx)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                            >
                              <RefreshCw className="h-3 w-3" />
                              <span>Retry</span>
                            </button>
                            {(msg.suggestModelSwitch || model !== 'gemini-3.5-flash-lite') && (
                              <button
                                type="button"
                                onClick={() => {
                                  const prevUser = [...messages.slice(0, idx)]
                                    .reverse()
                                    .find((m) => m.role === 'user');
                                  onUpdatePreference({ defaultModel: 'gemini-3.5-flash-lite' }).catch(() => {});
                                  if (prevUser) {
                                    sendMessage(prevUser.content, prevUser.id > 0 ? prevUser.id : undefined, 'gemini-3.5-flash-lite');
                                  } else {
                                    setModel('gemini-3.5-flash-lite');
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
                              >
                                <span>Switch to Flash Lite Fast</span>
                              </button>
                            )}
                          </div>
                        )}

                        {/* Charts */}
                        {charts.map((spec, ci) => (
                          <DataChart key={ci} spec={spec} />
                        ))}

                        {/* Unified Generated Artifacts (PDF, DOCX, XLSX, PPTX, SVG, Images, HTML Preview) */}
                        {artifacts.map((art) => (
                          <ArtifactCard
                            key={art.id}
                            artifact={art}
                            onToast={onToast}
                            onImageAction={(prompt) => void sendMessage(prompt)}
                          />
                        ))}

                        {/* Sources & verification inline panel */}
                        {expandedSourcesId === msg.id && (sources.length > 0 || verification) && (
                          <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs">
                            {verification && verification.checks.length > 0 && (
                              <div className="mb-3">
                                <div className="mb-1.5 flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                                  <span>Verification summary</span>
                                </div>
                                <ul className="space-y-1 text-[var(--text-secondary)]">
                                  {verification.checks.map((c, i) => (
                                    <li key={i} className="flex items-start gap-1.5">
                                      <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-500" />
                                      <span>{c}</span>
                                    </li>
                                  ))}
                                </ul>
                                <p className="mt-2 text-[11px] text-[var(--text-muted)]">{verification.disclaimer}</p>
                              </div>
                            )}
                            {sources.length > 0 && (
                              <div>
                                <div className="mb-1.5 font-medium text-[var(--text-primary)]">
                                  Sources ({sources.length})
                                </div>
                                <ul className="space-y-1.5">
                                  {sources.map((s) => (
                                    <li key={s.url}>
                                      <a
                                        href={s.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="flex items-center gap-1.5 text-[var(--accent)] hover:underline"
                                      >
                                        <ExternalLink className="h-3 w-3 shrink-0" />
                                        <span className="truncate">{s.title}</span>
                                      </a>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Action bar */}
                        {msg.status !== 'streaming' && (
                          <div className="mt-2 flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleCopy(msg.id, msg.content)}
                              className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                              title="Copy response"
                            >
                              {copiedId === msg.id ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                            </button>
                            {config.voiceEnabled && (
                              <button
                                type="button"
                                onClick={() => handleReadAloud(msg)}
                                className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                                title={speakingMsgId === msg.id ? 'Stop reading' : 'Read aloud'}
                              >
                                {speakingMsgId === msg.id ? <VolumeX className="h-3.5 w-3.5 text-[var(--accent)]" /> : <Volume2 className="h-3.5 w-3.5" />}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleFeedback(msg.id, 'up')}
                              className={`rounded-md p-1.5 hover:bg-[var(--bg-surface-hover)] ${
                                msg.feedback === 'up' ? 'text-emerald-500' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                              }`}
                              title="Helpful"
                            >
                              <ThumbsUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFeedback(msg.id, 'down')}
                              className={`rounded-md p-1.5 hover:bg-[var(--bg-surface-hover)] ${
                                msg.feedback === 'down' ? 'text-red-500' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                              }`}
                              title="Not helpful"
                            >
                              <ThumbsDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRegenerate(idx)}
                              className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                              title="Regenerate response"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveToMemory(msg)}
                              className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                              title="Save summary to memory"
                            >
                              {savedMemoryMsgId === msg.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-500" />
                              ) : (
                                <BookmarkPlus className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExportMarkdown(msg)}
                              className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                              title="Export as Markdown"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopy(msg.id, msg.content)}
                              className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                              title="Share (copy text)"
                            >
                              <Share2 className="h-3.5 w-3.5" />
                            </button>
                            {(sources.length > 0 || (verification?.checks?.length ?? 0) > 0) && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSourcesId((cur) => (cur === msg.id ? null : msg.id))
                                }
                                className="ml-1 rounded-md px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] whitespace-nowrap"
                              >
                                {sources.length > 0
                                  ? `Sources (${sources.length})`
                                  : 'Verification'}
                              </button>
                            )}
                            {msg.durationMs ? (
                              <span className="ml-2 text-[11px] text-[var(--text-muted)] tabular-nums">
                                {(msg.durationMs / 1000).toFixed(1)}s
                                {msg.metrics?.ttftMs != null ? ` · TTFT ${(msg.metrics.ttftMs / 1000).toFixed(1)}s` : ''}
                                {msg.routingProfile ? ` · ${msg.routingProfile}` : ''}
                                {msg.metrics?.consensusUsed ? ' · Verified' : ''}
                                {msg.metrics?.fallbackUsed ? ' · Backup route' : ''}
                              </span>
                            ) : null}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              <div ref={scrollEndRef} />
            </div>
          )}
        </div>
      </div>

      {/* Composer */}
      <div className="shrink-0 px-3 sm:px-4 pb-safe pt-2">
        <div className="mx-auto max-w-3xl">
          {/* Attached image or document chips */}
          {(imageAttachment || attachedDocs.length > 0) && (
            <div className="mb-2 flex flex-wrap items-center gap-2">
              {imageAttachment && (
                <div className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 pr-2.5 text-xs">
                  <img
                    src={imageAttachment.previewUrl}
                    alt={imageAttachment.name}
                    className="h-7 w-7 rounded object-cover"
                  />
                  <span className="max-w-[160px] truncate text-[var(--text-secondary)]">
                    {imageAttachment.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setImageAttachment(null)}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    title="Remove image"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              {attachedDocs.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)]"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span className="max-w-[180px] truncate">{doc.filename}</span>
                  <button
                    type="button"
                    onClick={() => setSelectedDocIds((prev) => prev.filter((id) => id !== doc.id))}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    title="Detach document"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 sm:px-3.5 sm:py-2.5 focus-within:border-[var(--border-strong)]">
            <textarea
              ref={textareaRef}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
              rows={1}
              placeholder={
                isTranscribing
                  ? 'Transcribing audio…'
                  : 'Ask anything in English or Tamil…'
              }
              className="w-full min-w-0 resize-none bg-transparent py-1 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            <div className="mt-2 flex min-w-0 items-center justify-between gap-1.5 sm:gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto no-scrollbar sm:gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  accept=".pdf,.docx,.txt,.md,.csv,.json,.xml,.html,.htm,.js,.ts,.tsx,.jsx,.py,.cs,.sql,.java,.php,.c,.cpp,.h,.css,image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleFilePick}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] transition-colors"
                  title="Attach image or document"
                >
                  <Paperclip className="h-4 w-4" />
                </button>
                {isNativePlatform() && (
                  <button
                    type="button"
                    onClick={handleNativeCamera}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] transition-colors"
                    title="Take photo with camera"
                  >
                    <Camera className="h-4 w-4" />
                  </button>
                )}
                {config.webSearchEnabled && (
                  <button
                    type="button"
                    onClick={() => setWebSearch((v) => !v)}
                    className={`flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap sm:gap-1.5 sm:px-2.5 ${
                      webSearch
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                    }`}
                    title="Toggle live web search"
                  >
                    <Globe className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden sm:inline">Search</span>
                  </button>
                )}
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as ReasoningMode)}
                  aria-label="Reasoning mode"
                  className="h-8 max-w-[96px] shrink-0 rounded-lg bg-transparent px-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] focus:outline-none sm:max-w-none sm:px-2"
                >
                  <option value="instant">Instant</option>
                  <option value="standard">Standard</option>
                  <option value="deep_research">Deep Research</option>
                </select>
                {assistantType === 'research' && (
                  <button
                    type="button"
                    onClick={handleToggleHistory}
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors md:hidden ${
                      showResearchHistory
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                    }`}
                    title="Research history"
                    aria-label="Research history"
                  >
                    <History className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (!canvasOpen && canvasFiles.length === 0) {
                      handleAddCanvasFile();
                    } else {
                      setCanvasOpen((v) => !v);
                    }
                  }}
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors md:hidden ${
                    canvasOpen
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                  }`}
                  title="Toggle Canvas editor"
                  aria-label="Toggle Canvas editor"
                >
                  <PanelRightOpen className="h-3.5 w-3.5" />
                </button>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportConversation}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] md:hidden"
                    title="Export full conversation as Markdown"
                    aria-label="Export conversation"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
                {config.voiceEnabled && (
                  <>
                    <button
                      type="button"
                      onClick={() => setVoiceOverlayOpen(true)}
                      className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-cyan-500/15 px-2 text-xs font-medium text-cyan-300 hover:bg-cyan-500/25 transition-colors sm:px-2.5"
                      title="Open real-time voice chat"
                    >
                      <AudioLines className="h-3.5 w-3.5 shrink-0" />
                      <span className="hidden sm:inline">Voice</span>
                    </button>
                    <button
                      type="button"
                      onClick={toggleRecording}
                      disabled={isTranscribing}
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                        isRecording
                          ? 'bg-red-500/20 text-red-500'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                      }`}
                      title={isRecording ? 'Stop recording' : 'Voice dictation'}
                    >
                      {isRecording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                    </button>
                  </>
                )}
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={stopGeneration}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--text-primary)] text-[var(--bg-main)] hover:opacity-90 transition-opacity"
                    title="Stop generation"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => sendMessage()}
                    disabled={!prompt.trim() && !imageAttachment}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-white disabled:opacity-40 hover:opacity-90 transition-opacity"
                    title="Send message"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
          <p className="mt-1.5 text-center text-[10px] leading-snug text-[var(--text-muted)] sm:mt-2 sm:text-[11px]">
            Verify critical facts, calculations, and generated code before relying on them in production.
          </p>
        </div>
      </div>

      {voiceOverlayOpen && (
        <RealtimeVoiceOverlay
          open={voiceOverlayOpen}
          mode="assistant"
          characterName={config.appName || 'Vektor AI'}
          conversationId={conversation?.id ?? null}
          voiceSettings={assistantVoiceSettings}
          availableVoices={ASSISTANT_VOICES}
          activeVoiceId={preferences.voiceName || 'Kore'}
          onVoiceSettingsChange={(patch) => {
            setAssistantVoiceSettings((prev) => {
              const next = { ...prev, ...patch };
              try {
                localStorage.setItem(ASSISTANT_VOICE_STORAGE_KEY, JSON.stringify(next));
              } catch {
                // ignore
              }
              return next;
            });
          }}
          onVoiceIdChange={(voiceName) => {
            void onUpdatePreference({ voiceName });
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
          onClose={() => setVoiceOverlayOpen(false)}
          onToast={onToast}
        />
      )}
      </div>

      <CanvasDrawer
        open={canvasOpen}
        files={canvasFiles}
        activeFileId={activeCanvasId}
        onClose={() => setCanvasOpen(false)}
        onSelectFile={setActiveCanvasId}
        onAddFile={handleAddCanvasFile}
        onCloseFile={handleCloseCanvasFile}
        onRenameFile={handleRenameCanvasFile}
        onUpdateContent={handleUpdateCanvasContent}
        onUndo={handleUndoCanvas}
        onRedo={handleRedoCanvas}
        onToast={onToast}
      />
    </div>
  );
}
