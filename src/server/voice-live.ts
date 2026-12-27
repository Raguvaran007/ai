import crypto from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import type { LiveServerMessage } from '@google/genai';
import { Modality } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { messages, userMemories, users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { liveAi, LIVE_VOICE_MODEL } from './ai-client.ts';
import {
  buildCompanionSystemPrompt,
  getCompanionCharacterMemories,
  getCompanionFamilyProfilesRaw,
  getCompanionPreferences,
  getActiveCompanionProfile,
  parseVoiceSettings,
} from './companion.ts';
import {
  analyzeConversationRepetition,
  buildAntiRepetitionPromptBlock,
} from './companion-intelligence.ts';
import { getActiveCompanionWorld } from './companion-worlds.ts';
import { getCachedWeatherSnapshot, getWeatherForLocation } from './location-weather.ts';

export interface VoiceSessionRecord {
  id: string;
  userId: number;
  mode: 'assistant' | 'companion';
  conversationId: number | null;
  createdAt: number;
  lastActivityAt: number;
  liveActive: boolean;
}

const activeSessions = new Map<string, VoiceSessionRecord>();
const activeSocketsByUser = new Map<number, WebSocket>();
const sessionRateByUser = new Map<number, number[]>();

const SESSION_IDLE_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_SESSIONS_PER_MIN = 15;

export function getVoiceProviderStatus() {
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const customTts = Boolean(process.env.TTS_PROVIDER_URL?.trim());
  const customStt = Boolean(process.env.STT_PROVIDER_URL?.trim());
  const customMusic = Boolean(process.env.MUSIC_PROVIDER_URL?.trim());
  return {
    geminiLiveConfigured: hasGemini,
    liveModel: LIVE_VOICE_MODEL,
    liveAvailable: hasGemini,
    fallbackAvailable: hasGemini || customTts || customStt,
    sttProvider: customStt ? 'Custom STT (STT_PROVIDER_URL)' : hasGemini ? 'Gemini Transcribe (gemini-3.5-transcribe)' : 'Browser SpeechRecognition',
    ttsProvider: customTts ? 'Custom TTS (TTS_PROVIDER_URL)' : hasGemini ? 'Gemini TTS (gemini-3.8-flash-lite-tts / flash-tts)' : 'Browser SpeechSynthesis',
    musicProvider: customMusic ? 'Custom Music Provider' : 'Authorized song links & previews',
    paidVoiceModelsEnabled: process.env.ENABLE_PAID_VOICE_MODELS === 'true',
    paidMusicModelsEnabled: process.env.ENABLE_PAID_MUSIC_MODELS === 'true',
  };
}

export function createVoiceSessionRecord(params: {
  userId: number;
  mode: 'assistant' | 'companion';
  conversationId: number | null;
}): { ok: true; session: VoiceSessionRecord } | { ok: false; error: string } {
  const now = Date.now();
  const timestamps = (sessionRateByUser.get(params.userId) ?? []).filter((t) => now - t < 60_000);
  if (timestamps.length >= MAX_SESSIONS_PER_MIN) {
    return { ok: false, error: 'Too many voice sessions started. Please wait a moment and retry.' };
  }
  timestamps.push(now);
  sessionRateByUser.set(params.userId, timestamps);

  const session: VoiceSessionRecord = {
    id: crypto.randomUUID(),
    userId: params.userId,
    mode: params.mode,
    conversationId: params.conversationId,
    createdAt: now,
    lastActivityAt: now,
    liveActive: false,
  };
  activeSessions.set(session.id, session);
  return { ok: true, session };
}

export function endVoiceSessionRecord(userId: number, sessionId?: string): void {
  if (sessionId) {
    const existing = activeSessions.get(sessionId);
    if (existing && existing.userId === userId) {
      activeSessions.delete(sessionId);
    }
  }
  const ws = activeSocketsByUser.get(userId);
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.close(1000, 'Session ended by user');
    } catch {
      // ignore
    }
  }
  activeSocketsByUser.delete(userId);
}

// Periodic cleanup of stale voice session records
setInterval(() => {
  const now = Date.now();
  for (const [id, rec] of activeSessions.entries()) {
    if (now - rec.lastActivityAt > SESSION_IDLE_TIMEOUT_MS && !rec.liveActive) {
      activeSessions.delete(id);
    }
  }
}, 60_000).unref();

async function buildVoiceSystemContext(params: {
  userId: number;
  mode: 'assistant' | 'companion';
  conversationId: number | null;
  language?: string;
  personalityPreset?: string;
}): Promise<{ systemInstruction: string; voiceName: string; characterName: string }> {
  const userMemRows = await db
    .select()
    .from(userMemories)
    .where(eq(userMemories.userId, params.userId))
    .orderBy(desc(userMemories.updatedAt))
    .limit(12);
  const activeUserMems = userMemRows.filter((m) => m.isActive);
  const userMemoryBlock =
    activeUserMems.length > 0
      ? activeUserMems.map((m) => `- [${m.category}] ${m.content}`).join('\n')
      : '';

  let recentChatContext = '';
  let recentMsgsOrdered: Array<{ role: string; content: string }> = [];
  if (params.conversationId) {
    const recentMsgs = await db
      .select({ role: messages.role, content: messages.content })
      .from(messages)
      .where(eq(messages.conversationId, params.conversationId))
      .orderBy(desc(messages.createdAt))
      .limit(20);
    if (recentMsgs.length > 0) {
      recentMsgsOrdered = [...recentMsgs].reverse();
      recentChatContext = recentMsgsOrdered
        .slice(-10)
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 300)}`)
        .join('\n');
    }
  }

  if (params.mode === 'companion') {
    const profile = await getActiveCompanionProfile(params.userId);
    if (!profile) {
      throw new Error('Create your AI Companion before starting a voice call.');
    }
    const [famRows, charMems, prefRows, activeWorld] = await Promise.all([
      getCompanionFamilyProfilesRaw(profile.id, params.userId),
      getCompanionCharacterMemories(profile.id, params.userId),
      getCompanionPreferences(profile.id, params.userId),
      getActiveCompanionWorld(params.userId, profile.id),
    ]);
    const prefsMap: Record<string, string> = {};
    for (const r of prefRows) prefsMap[r.preferenceKey] = r.preferenceValue;
    const voicePrefs = parseVoiceSettings(prefsMap);

    const activeCity = profile.locationCity || profile.currentLocation || profile.hometown;
    let weather = getCachedWeatherSnapshot(profile.locationLat, profile.locationLon);
    const coordsMatch =
      weather?.ok &&
      typeof profile.locationLat === 'number' &&
      typeof profile.locationLon === 'number' &&
      Math.abs(profile.locationLat - weather.latitude) < 0.35 &&
      Math.abs(profile.locationLon - weather.longitude) < 0.35;
    if (
      !weather ||
      (weather.ok &&
        !coordsMatch &&
        activeCity &&
        !weather.city.toLowerCase().includes(activeCity.toLowerCase()) &&
        !activeCity.toLowerCase().includes(weather.city.toLowerCase()))
    ) {
      weather = await getWeatherForLocation({
        latitude: profile.locationLat,
        longitude: profile.locationLon,
        city: activeCity,
        state: profile.locationState,
        country: profile.locationCountry,
        timezone: profile.locationTimezone || 'Asia/Kolkata',
        forceRefresh: true,
      });
    }

    const voiceCompanionLang: 'ta' | 'tanglish' | 'en' =
      params.language === 'ta-IN' || voicePrefs.voiceLanguage === 'ta-IN' || profile.preferredLanguage === 'ta'
        ? 'ta'
        : profile.preferredLanguage === 'en' || params.language === 'en-US'
          ? 'en'
          : 'tanglish';

    const antiRepetitionBlock = buildAntiRepetitionPromptBlock(
      analyzeConversationRepetition(recentMsgsOrdered, ''),
      { effectiveLang: voiceCompanionLang }
    );

    const basePrompt = buildCompanionSystemPrompt({
      profile,
      familyMembers: famRows,
      characterMemories: charMems.filter((m) => m.isActive),
      extraPreferences: prefRows,
      languageOverride: voiceCompanionLang,
      detectedLanguage: voiceCompanionLang === 'ta' ? 'ta' : voiceCompanionLang === 'en' ? 'en' : 'ta-en',
      userMemoryBlock,
      userPromptIsPoetry: false,
      isDirectIdentityAsk: false,
      appName: 'Vektor',
      providerStatus: {
        imageAvailable: Boolean(process.env.IMAGE_PROVIDER_API_KEY || process.env.IMAGE_PROVIDER_URL),
        ttsAvailable: true,
        musicAvailable: Boolean(process.env.MUSIC_PROVIDER_URL),
      },
      weatherSnapshot: weather,
      voiceCallMode: true,
      antiRepetitionBlock,
      activeWorld,
    });

    const presetHint = params.personalityPreset
      ? `\nVOICE PERSONALITY PRESET: Speak with a ${params.personalityPreset} delivery and natural cadence.`
      : '';

    const voiceLangText =
      voiceCompanionLang === 'ta'
        ? 'natural spoken Tamil'
        : voiceCompanionLang === 'en'
          ? 'natural spoken English'
          : 'natural spoken Tanglish';

    const voiceBehaviorRule =
      `LIVE VOICE CALL RULE (ENGINE 7.0 — STRICT): Speak as ${profile.companionName} (age ${profile.characterAge}) in ${voiceLangText}. Keep every normal reply SHORT — 1 warm spoken sentence (3 to 20 words). Do NOT speak stage directions, asterisks, italic narration, English descriptions, or emojis aloud. Answer directly with zero tiredness/sleeping/postponement excuses, and do NOT force romance into everyday questions. Keep all World, Our Life, family, and saved relationship memories intact.`;

    const fullSystem = [
      basePrompt,
      voiceBehaviorRule,
      presetHint,
      recentChatContext ? `RECENT CHAT CONTEXT (continue smoothly):\n${recentChatContext}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const maleVoices = new Set(['Puck', 'Charon', 'Fenrir']);
    const isFemaleCompanion = /female|woman|girl/i.test(profile.gender || 'Female') && voicePrefs.voiceGender !== 'male';
    const safeVoice =
      isFemaleCompanion && (!profile.voiceId || maleVoices.has(profile.voiceId))
        ? 'Kore'
        : profile.voiceId || 'Kore';

    return {
      systemInstruction: fullSystem,
      voiceName: safeVoice,
      characterName: profile.companionName || 'Companion',
    };
  }

  // General AI Assistant real-time voice mode
  const presetHint = params.personalityPreset
    ? `Adopt a ${params.personalityPreset} conversational speaking style.`
    : 'Adopt a clear, warm, helpful conversational speaking style.';

  const langHint =
    params.language === 'ta-IN'
      ? 'Respond in natural spoken Tamil unless the user switches languages.'
      : params.language === 'en-US'
        ? 'Respond in natural spoken English unless the user switches languages.'
        : 'Automatically match the language spoken by the user (English, Tamil, or Tanglish).';

  const systemInstruction = [
    'You are Vektor AI, an intelligent, natural, real-time voice assistant.',
    presetHint,
    langHint,
    'Speak concisely in 1 to 3 natural conversational sentences unless the user asks for more detail.',
    'Do NOT speak markdown formatting, asterisks, bullet symbols, code fences, emojis, or URLs aloud.',
    userMemoryBlock ? `User memories:\n${userMemoryBlock}` : '',
    recentChatContext ? `Recent conversation context:\n${recentChatContext}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    systemInstruction,
    voiceName: 'Kore',
    characterName: 'Vektor AI',
  };
}

export function attachVoiceLiveWebSocket(server: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });

  server.on('upgrade', (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', 'http://127.0.0.1');
      if (reqUrl.pathname !== '/api/voice/live') {
        return; // Let Vite HMR or other upgrade handlers handle their own paths
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let authenticatedUserId: number | null = null;
    let activeSessionId: string | null = null;
    let liveSession: {
      sendRealtimeInput: (payload: { audio?: { data: string; mimeType: string }; text?: string }) => void;
      sendContextUpdate?: (payload: { systemInstruction?: string }) => void;
      close: () => void;
    } | null = null;
    let currentMode: 'assistant' | 'companion' = 'assistant';
    let currentConversationId: number | null = null;
    let idleTimer: NodeJS.Timeout | null = null;
    let closed = false;

    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (!closed) {
          sendJson({ type: 'error', code: 'idle_timeout', message: 'Voice session closed after inactivity.' });
          cleanup();
        }
      }, SESSION_IDLE_TIMEOUT_MS);
    };

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (idleTimer) clearTimeout(idleTimer);
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }
      if (activeSessionId) {
        const rec = activeSessions.get(activeSessionId);
        if (rec) rec.liveActive = false;
        activeSessions.delete(activeSessionId);
      }
      if (authenticatedUserId !== null && activeSocketsByUser.get(authenticatedUserId) === clientWs) {
        activeSocketsByUser.delete(authenticatedUserId);
      }
      if (clientWs.readyState === WebSocket.OPEN || clientWs.readyState === WebSocket.CONNECTING) {
        try {
          clientWs.close();
        } catch {
          // ignore
        }
      }
    };

    const authTimeout = setTimeout(() => {
      if (!authenticatedUserId && !closed) {
        sendJson({ type: 'error', code: 'auth_timeout', message: 'Authentication required to start voice session.' });
        cleanup();
      }
    }, 10_000);

    clientWs.on('message', async (raw) => {
      if (closed) return;
      resetIdleTimer();
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');

      // 1. Authenticate using Firebase ID token inside WS message (never passed in query string logs)
      if (type === 'auth') {
        try {
          const token = String(msg.token || '').trim();
          if (!token) throw new Error('Missing authentication token.');
          const decoded = await adminAuth.verifyIdToken(token);
          const [dbUser] = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
          if (!dbUser || !dbUser.isActive) {
            throw new Error('Account is inactive or not registered.');
          }
          clearTimeout(authTimeout);
          authenticatedUserId = dbUser.id;

          // Replace any older live socket owned by the same user
          const prevSocket = activeSocketsByUser.get(dbUser.id);
          if (prevSocket && prevSocket !== clientWs && prevSocket.readyState === WebSocket.OPEN) {
            try {
              prevSocket.close(1000, 'Replaced by new voice session');
            } catch {
              // ignore
            }
          }
          activeSocketsByUser.set(dbUser.id, clientWs);
          sendJson({ type: 'authenticated', userId: dbUser.id });
        } catch (err) {
          sendJson({
            type: 'error',
            code: 'unauthorized',
            message: err instanceof Error ? err.message : 'Authentication failed.',
            fallbackAvailable: false,
          });
          cleanup();
        }
        return;
      }

      if (!authenticatedUserId) {
        sendJson({ type: 'error', code: 'unauthorized', message: 'Authenticate before starting voice chat.' });
        return;
      }

      // 2. Start Gemini Live bidirectional audio session
      if (type === 'start') {
        if (!process.env.GEMINI_API_KEY?.trim()) {
          sendJson({
            type: 'error',
            code: 'provider_unavailable',
            message: 'Gemini Live API is not configured on the server.',
            fallbackAvailable: true,
          });
          return;
        }
        currentMode = msg.mode === 'companion' ? 'companion' : 'assistant';
        currentConversationId =
          typeof msg.conversationId === 'number' && Number.isFinite(msg.conversationId)
            ? msg.conversationId
            : null;
        if (typeof msg.sessionId === 'string') {
          activeSessionId = msg.sessionId;
          const rec = activeSessions.get(activeSessionId);
          if (rec && rec.userId === authenticatedUserId) rec.liveActive = true;
        }

        const requestedVoice =
          typeof msg.voiceName === 'string' &&
          ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].includes(msg.voiceName)
            ? msg.voiceName
            : undefined;
        const language = typeof msg.language === 'string' ? msg.language : 'auto';
        const personalityPreset =
          typeof msg.personalityPreset === 'string' ? msg.personalityPreset : undefined;

        try {
          const ctx = await buildVoiceSystemContext({
            userId: authenticatedUserId,
            mode: currentMode,
            conversationId: currentConversationId,
            language,
            personalityPreset,
          });

          const selectedVoice = requestedVoice || ctx.voiceName || 'Kore';

          const session = await liveAi.live.connect({
            model: LIVE_VOICE_MODEL,
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: selectedVoice },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction: ctx.systemInstruction,
            },
            callbacks: {
              onopen: () => {
                sendJson({
                  type: 'ready',
                  model: LIVE_VOICE_MODEL,
                  voiceName: selectedVoice,
                  characterName: ctx.characterName,
                  mode: currentMode,
                });
              },
              onmessage: (message: LiveServerMessage) => {
                if (closed) return;
                const sc = message.serverContent;
                if (sc?.inputTranscription?.text) {
                  sendJson({
                    type: 'transcript',
                    speaker: 'user',
                    text: sc.inputTranscription.text,
                  });
                }
                if (sc?.outputTranscription?.text) {
                  sendJson({
                    type: 'transcript',
                    speaker: 'ai',
                    text: sc.outputTranscription.text,
                  });
                }
                for (const part of sc?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendJson({
                      type: 'audio',
                      data: part.inlineData.data,
                      mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                    });
                  }
                }
                if (sc?.interrupted) {
                  sendJson({ type: 'interrupted' });
                }
                if (sc?.turnComplete) {
                  sendJson({ type: 'turn_complete' });
                }
              },
              onerror: (err: unknown) => {
                const detail = err instanceof Error ? err.message : String(err ?? 'Live voice error');
                const isQuota = /429|quota|resource_exhausted/i.test(detail);
                sendJson({
                  type: 'error',
                  code: isQuota ? 'quota_exceeded' : 'live_error',
                  message: isQuota
                    ? 'Live audio quota exceeded. Switching to standard voice mode.'
                    : `Live audio error: ${detail.slice(0, 180)}`,
                  fallbackAvailable: true,
                });
              },
              onclose: () => {
                if (!closed) {
                  sendJson({ type: 'closed', reason: 'upstream_closed' });
                  cleanup();
                }
              },
            },
          });

          liveSession = session as unknown as typeof liveSession;
          sendJson({
            type: 'ready',
            model: LIVE_VOICE_MODEL,
            voiceName: selectedVoice,
            characterName: ctx.characterName,
            mode: currentMode,
          });
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err ?? 'Failed to start live audio session');
          const isQuota = /429|quota|resource_exhausted/i.test(detail);
          const isNotFound = /404|not found|unsupported/i.test(detail);
          sendJson({
            type: 'error',
            code: isQuota ? 'quota_exceeded' : isNotFound ? 'model_unavailable' : 'connect_failed',
            message: isQuota
              ? 'Live audio quota reached. You can continue in Standard Voice mode.'
              : isNotFound
                ? `Live audio model (${LIVE_VOICE_MODEL}) is unavailable on this tier. Use Standard Voice mode.`
                : detail.slice(0, 200),
            fallbackAvailable: true,
          });
        }
        return;
      }

      // 3. Stream 16kHz PCM audio chunk from client microphone
      if (type === 'audio' && liveSession && typeof msg.data === 'string' && msg.data.length > 0) {
        try {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } catch {
          // ignore transient send errors
        }
        return;
      }

      // 4. Mid-session text prompt (optional)
      if (type === 'text' && liveSession && typeof msg.text === 'string' && msg.text.trim()) {
        try {
          liveSession.sendRealtimeInput({ text: msg.text.trim().slice(0, 1000) });
        } catch {
          // ignore
        }
        return;
      }

      // 5. Refresh live system context (e.g., after Companion location or weather updates mid-call)
      if (type === 'refresh_context' && liveSession?.sendContextUpdate) {
        try {
          const ctx = await buildVoiceSystemContext({
            userId: authenticatedUserId,
            mode: currentMode,
            conversationId: currentConversationId,
            language: typeof msg.language === 'string' ? msg.language : undefined,
            personalityPreset:
              typeof msg.personalityPreset === 'string' ? msg.personalityPreset : undefined,
          });
          liveSession.sendContextUpdate({ systemInstruction: ctx.systemInstruction });
          sendJson({ type: 'context_updated', characterName: ctx.characterName });
        } catch {
          // ignore
        }
        return;
      }

      // 6. Client requested graceful stop
      if (type === 'end') {
        sendJson({ type: 'closed', reason: 'user_ended' });
        cleanup();
      }
    });

    clientWs.on('close', () => {
      clearTimeout(authTimeout);
      cleanup();
    });

    clientWs.on('error', () => {
      clearTimeout(authTimeout);
      cleanup();
    });
  });
}
