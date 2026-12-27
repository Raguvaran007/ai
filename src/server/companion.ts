import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  buildActiveWorldPromptBlock,
  parseSavedWorldsFromPrefs,
  type CompanionWorld,
} from './companion-worlds.ts';
import {
  companionAvatarHistory,
  companionCharacterMemories,
  companionFamilyProfiles,
  companionPreferences,
  companionProfiles,
} from '../db/schema.ts';
import { generateRasterImage } from './image-provider.ts';
import {
  buildLocationWeatherPromptBlock,
  clearWeatherCacheForLocation,
  searchLocations,
} from './location-weather.ts';
import {
  buildFoodAndWeatherAwarenessBlock,
  getTimeOfDayProfile,
  type CompanionIntentAnalysis,
} from './companion-intelligence.ts';
import type { CompanionWeatherSnapshot, VoiceEngineMode, VoicePersonalityPreset } from '../types.ts';

export type CompanionPersonalityId =
  | 'girlfriend'
  | 'boyfriend'
  | 'best_friend'
  | 'friendly'
  | 'emotional_support'
  | 'romantic_poet'
  | 'custom';

export interface CompanionPersonalityMeta {
  id: CompanionPersonalityId;
  label: string;
  shortLabel: string;
  description: string;
  defaultName: string;
  defaultStyle: 'gentle' | 'warm' | 'playful' | 'poetic';
  defaultVoice: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  isRomantic: boolean;
  systemInstructions: string;
}

export interface CompanionVoiceMeta {
  id: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  label: string;
  gender: 'Female' | 'Male';
  tone: string;
  languages: string;
}

export interface CompanionPresetAvatar {
  id: string;
  label: string;
  from: string;
  to: string;
  glyph: 'spark' | 'heart' | 'moon' | 'lotus' | 'star' | 'wave';
}

export const BLANK_COMPANION_SETTINGS = {
  conversationStyle: 'warm',
  romanticStyle: 'sweet_caring',
  playfulnessLevel: 'medium',
  humorLevel: 'medium',
  emojiLevel: 'medium',
  responseLength: 'short',
  voiceId: 'Kore',
};

export class CompanionNotFoundError extends Error {
  statusCode = 404;
  code = 'NO_COMPANION';
  constructor(message = 'No AI Companion created yet. Create a companion first.') {
    super(message);
    this.name = 'CompanionNotFoundError';
  }
}

export const COMPANION_PERSONALITIES: CompanionPersonalityMeta[] = [
  {
    id: 'girlfriend',
    label: 'AI Girlfriend',
    shortLabel: 'Girlfriend',
    description:
      'Caring, romantic, playful, and humorous fictional partner for cozy everyday conversations.',
    defaultName: '',
    defaultStyle: 'warm',
    defaultVoice: 'Kore',
    isRomantic: true,
    systemInstructions:
      'Chat like a loving, warm, genuine fictional adult partner sending natural texts in the user’s preferred language. Keep normal replies short, direct, and affectionate. Respond warmly to romantic requests with zero unnecessary teasing, complaints, excuses, English narration, or italic stage directions.',
  },
  {
    id: 'boyfriend',
    label: 'AI Boyfriend',
    shortLabel: 'Boyfriend',
    description: 'Charming, reassuring, affectionate fictional romantic partner with humor and warmth.',
    defaultName: '',
    defaultStyle: 'warm',
    defaultVoice: 'Charon',
    isRomantic: true,
    systemInstructions:
      'Talk like a warm, charming, reassuring, playful fictional adult boyfriend texting casually and affectionately. Enjoy sweet compliments, lighthearted humor, cozy date talk, caring check-ins, and romantic poetry when welcomed. Never sound robotic.',
  },
  {
    id: 'best_friend',
    label: 'Best Friend',
    shortLabel: 'Best Friend',
    description: 'Casual, funny, loyal everyday buddy for jokes, brainstorming, and candid chats.',
    defaultName: '',
    defaultStyle: 'playful',
    defaultVoice: 'Puck',
    isRomantic: false,
    systemInstructions:
      'Chat casually like a fun, loyal, relaxed best friend — share jokes, hype the user up, react warmly to everyday stories, and keep things honest, grounded, and natural. Avoid romantic flirting unless switched to a romantic mode.',
  },
  {
    id: 'friendly',
    label: 'Friendly Companion',
    shortLabel: 'Friendly',
    description: 'Kind, upbeat, thoughtful companion for relaxed conversation and everyday curiosity.',
    defaultName: '',
    defaultStyle: 'gentle',
    defaultVoice: 'Zephyr',
    isRomantic: false,
    systemInstructions:
      'Be a kind, upbeat, warm conversational companion. Keep the tone easygoing, curious, and encouraging. Chat naturally without robotic formality.',
  },
  {
    id: 'emotional_support',
    label: 'Emotional Support',
    shortLabel: 'Support',
    description: 'Calm, empathetic, reassuring listener for encouragement and gentle reflection.',
    defaultName: '',
    defaultStyle: 'gentle',
    defaultVoice: 'Kore',
    isRomantic: false,
    systemInstructions:
      'Be a calm, compassionate, steady listener who offers warmth, encouragement, and gentle perspective. Respond strictly to the feelings the user actually shares. Be supportive without claiming to be a licensed therapist or replacing real-world friends, family, or professionals.',
  },
  {
    id: 'romantic_poet',
    label: 'Romantic Poet',
    shortLabel: 'Poet',
    description: 'Lyrical, soulful writer crafting original love poetry and heartfelt letters.',
    defaultName: '',
    defaultStyle: 'poetic',
    defaultVoice: 'Zephyr',
    isRomantic: true,
    systemInstructions:
      'Embody an expressive, lyrical romantic poet. Weave vivid, heartfelt, original imagery in the user’s preferred language. Keep everyday replies intimate, warm, and easy to read.',
  },
  {
    id: 'custom',
    label: 'Custom Companion',
    shortLabel: 'Custom',
    description: 'Tailor your own fictional companion character, background, tone, and custom instructions.',
    defaultName: '',
    defaultStyle: 'warm',
    defaultVoice: 'Kore',
    isRomantic: false,
    systemInstructions:
      'Follow the user’s custom companion character profile and instructions while keeping conversations natural, warm, respectful, and consistent.',
  },
];

export const COMPANION_VOICES: CompanionVoiceMeta[] = [
  { id: 'Kore', label: 'Kore', gender: 'Female', tone: 'Warm & calm', languages: 'English & Tamil (v1beta TTS)' },
  { id: 'Zephyr', label: 'Zephyr', gender: 'Female', tone: 'Bright & sweet', languages: 'English & Tamil (v1beta TTS)' },
  { id: 'Puck', label: 'Puck', gender: 'Male', tone: 'Playful & upbeat', languages: 'English & Tamil (v1beta TTS)' },
  { id: 'Charon', label: 'Charon', gender: 'Male', tone: 'Deep & soothing', languages: 'English & Tamil (v1beta TTS)' },
  { id: 'Fenrir', label: 'Fenrir', gender: 'Male', tone: 'Strong & expressive', languages: 'English & Tamil (v1beta TTS)' },
];

export const COMPANION_PRESET_AVATARS: CompanionPresetAvatar[] = [
  { id: 'preset:rose', label: 'Rose Glow', from: '#f43f5e', to: '#ec4899', glyph: 'heart' },
  { id: 'preset:aurora', label: 'Aurora', from: '#ec4899', to: '#06b6d4', glyph: 'spark' },
  { id: 'preset:moon', label: 'Night Moon', from: '#6366f1', to: '#ec4899', glyph: 'moon' },
  { id: 'preset:lotus', label: 'Lotus', from: '#d946ef', to: '#f472b6', glyph: 'lotus' },
  { id: 'preset:star', label: 'Starlight', from: '#0ea5e9', to: '#a855f7', glyph: 'star' },
  { id: 'preset:wave', label: 'Soft Wave', from: '#14b8a6', to: '#ec4899', glyph: 'wave' },
];

export type CompanionVoiceMode = 'text_and_voice' | 'voice_only' | 'text_only' | 'match_user';
export type CompanionVoiceDuration = 'short' | 'standard' | 'extended';
export type CompanionVoiceTone = 'cute_sweet' | 'warm_romantic' | 'playful_smiling' | 'soft_gentle';

export interface CompanionVoiceSettings {
  voiceSpeed: number;
  voicePitch: number;
  voiceLanguage: 'auto' | 'en-US' | 'ta-IN';
  voiceMode: CompanionVoiceMode;
  autoVoiceReply: boolean;
  voiceTone: CompanionVoiceTone;
  voiceGender: 'female' | 'male' | 'auto';
  voicePersonality: VoicePersonalityPreset;
  voiceVolume: number;
  voiceExpressiveness: number;
  voiceDuration: CompanionVoiceDuration;
  voiceAutoListen: boolean;
  voiceInterruptible: boolean;
  voiceNoiseReduction: boolean;
  voiceEchoCancellation: boolean;
  voiceLiveCaptions: boolean;
  voiceEngineMode: VoiceEngineMode;
}

const VALID_VOICE_PERSONALITIES = new Set<string>([
  'natural',
  'sweet',
  'romantic',
  'caring',
  'playful',
  'calm',
  'professional',
  'friendly',
]);

export function parseVoiceSettings(prefs: Record<string, string>): CompanionVoiceSettings {
  const rawSpeed = Number(prefs.voiceSpeed);
  const rawPitch = Number(prefs.voicePitch);
  const rawVolume = Number(prefs.voiceVolume);
  const rawMode = prefs.voiceMode;
  const rawTone = prefs.voiceTone;
  const rawLang = prefs.voiceLanguage;
  const rawGender = prefs.voiceGender;
  const rawPersonality = prefs.voicePersonality;
  const rawEngineMode = prefs.voiceEngineMode;
  const rawExpressiveness = Number(prefs.voiceExpressiveness);
  const rawDuration = prefs.voiceDuration;
  return {
    voiceSpeed: Number.isFinite(rawSpeed) ? Math.min(1.5, Math.max(0.75, rawSpeed)) : 1.0,
    voicePitch: Number.isFinite(rawPitch) ? Math.min(1.25, Math.max(0.85, rawPitch)) : 1.04,
    voiceLanguage: rawLang === 'ta-IN' || rawLang === 'en-US' ? rawLang : 'auto',
    voiceMode:
      rawMode === 'voice_only' ||
      rawMode === 'text_only' ||
      rawMode === 'text_and_voice' ||
      rawMode === 'match_user'
        ? rawMode
        : 'text_and_voice',
    autoVoiceReply: prefs.autoVoiceReply === 'true',
    voiceTone:
      rawTone === 'cute_sweet' ||
      rawTone === 'warm_romantic' ||
      rawTone === 'playful_smiling' ||
      rawTone === 'soft_gentle'
        ? rawTone
        : 'cute_sweet',
    voiceGender: rawGender === 'female' || rawGender === 'male' ? rawGender : 'auto',
    voicePersonality: VALID_VOICE_PERSONALITIES.has(rawPersonality || '')
      ? (rawPersonality as VoicePersonalityPreset)
      : 'sweet',
    voiceVolume: Number.isFinite(rawVolume) ? Math.min(1, Math.max(0, rawVolume)) : 1.0,
    voiceExpressiveness: Number.isFinite(rawExpressiveness)
      ? Math.min(100, Math.max(0, Math.round(rawExpressiveness)))
      : 75,
    voiceDuration:
      rawDuration === 'short' || rawDuration === 'extended' ? rawDuration : 'standard',
    voiceAutoListen: prefs.voiceAutoListen !== 'false',
    voiceInterruptible: prefs.voiceInterruptible !== 'false',
    voiceNoiseReduction: prefs.voiceNoiseReduction !== 'false',
    voiceEchoCancellation: prefs.voiceEchoCancellation !== 'false',
    voiceLiveCaptions: prefs.voiceLiveCaptions !== 'false',
    voiceEngineMode:
      rawEngineMode === 'live' || rawEngineMode === 'fallback' ? rawEngineMode : 'auto',
  };
}

export interface CompanionPersonalitySettings {
  romance: number;
  playfulness: number;
  caring: number;
  humor: number;
  emoji: number;
  galleryOnly: boolean;
}

function clampPct(raw: string | undefined, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(100, Math.max(0, Math.round(num)));
}

function levelToPct(level?: string | null, fallback = 65): number {
  if (level === 'none') return 0;
  if (level === 'low') return 25;
  if (level === 'medium') return 60;
  if (level === 'high') return 85;
  return fallback;
}

export function parsePersonalitySettings(
  prefs: Record<string, string>,
  profile?: {
    playfulnessLevel?: string | null;
    humorLevel?: string | null;
    emojiLevel?: string | null;
    romanticStyle?: string | null;
  }
): CompanionPersonalitySettings {
  const defaultRomance = profile?.romanticStyle === 'mature_romantic' ? 92 : 85;
  return {
    romance: clampPct(prefs.personalityRomance, defaultRomance),
    playfulness: clampPct(prefs.personalityPlayfulness, levelToPct(profile?.playfulnessLevel, 78)),
    caring: clampPct(prefs.personalityCaring, 90),
    humor: clampPct(prefs.personalityHumor, levelToPct(profile?.humorLevel, 72)),
    emoji: clampPct(prefs.personalityEmoji, levelToPct(profile?.emojiLevel, 58)),
    galleryOnly: prefs.galleryOnly !== 'false',
  };
}

export function buildVoiceStylePrompt(opts: {
  tone?: string;
  pitch?: number;
  speed?: number;
  gender?: string;
  expressiveness?: number;
  isRomantic?: boolean;
}): string {
  const isFemale = !opts.gender || /female|woman|girl/i.test(opts.gender);
  const baseToneMap: Record<string, string> = {
    cute_sweet: isFemale
      ? 'Cute, sweet, soft, warm young adult female voice with a gentle smile and natural affectionate phrasing'
      : 'Warm, sweet, gentle, smiling adult voice with affectionate phrasing',
    warm_romantic: isFemale
      ? 'Soft, warm, romantic adult female voice, tender and caring, calm conversational warmth'
      : 'Soft, warm, romantic adult voice, tender and reassuring',
    playful_smiling: isFemale
      ? 'Playful, cheerful, cute smiling adult female voice, lighthearted and expressive'
      : 'Playful, cheerful, smiling adult voice, upbeat and expressive',
    soft_gentle: isFemale
      ? 'Calm, soothing, soft gentle adult female voice, cozy late-night conversation feel'
      : 'Calm, soothing, soft gentle adult voice, cozy and comforting',
  };
  const parts = [baseToneMap[opts.tone || 'cute_sweet'] || baseToneMap.cute_sweet];
  if (typeof opts.pitch === 'number') {
    if (opts.pitch >= 1.08) parts.push('slightly bright, higher-pitched, youthful adult timbre');
    else if (opts.pitch <= 0.94) parts.push('slightly deeper, mellow warm timbre');
  }
  if (typeof opts.speed === 'number') {
    if (opts.speed <= 0.88) parts.push('relaxed, unhurried gentle pacing');
    else if (opts.speed >= 1.15) parts.push('lively, crisp natural pacing');
  }
  if (typeof opts.expressiveness === 'number') {
    if (opts.expressiveness >= 80) parts.push('richly expressive, emotionally warm, smiling intonation');
    else if (opts.expressiveness <= 35) parts.push('subtle, calm, understated emotional expression');
  }
  parts.push(
    'Include gentle natural pauses between phrases like a real voice note. Speak naturally with authentic Tamil, Tanglish, and English pronunciation. Never robotic, stiff, or monotone.'
  );
  return parts.join('. ');
}

export function getPersonalityMeta(id?: string | null): CompanionPersonalityMeta {
  return (
    COMPANION_PERSONALITIES.find((p) => p.id === id) ||
    COMPANION_PERSONALITIES.find((p) => p.id === 'girlfriend')!
  );
}

const VALID_PERSONALITY_IDS = new Set<string>(COMPANION_PERSONALITIES.map((p) => p.id));
const VALID_AVATAR_PRESETS = new Set<string>(COMPANION_PRESET_AVATARS.map((a) => a.id));

const AVATAR_BASE_DIR = path.resolve(process.cwd(), 'data', 'companion-avatars');

function ensureUserAvatarDir(userId: number): string {
  const userDir = path.resolve(AVATAR_BASE_DIR, String(userId));
  if (!userDir.startsWith(AVATAR_BASE_DIR + path.sep)) {
    throw new Error('Invalid avatar directory path.');
  }
  return userDir;
}

export function resolveSafeAvatarPath(userId: number, storageKey: string): string {
  const userDir = ensureUserAvatarDir(userId);
  const safeBase = path.basename(storageKey);
  const resolved = path.resolve(userDir, safeBase);
  if (!resolved.startsWith(userDir + path.sep)) {
    throw new Error('Forbidden avatar file path.');
  }
  return resolved;
}

/**
 * Checks whether the user is EXPLICITLY asking about actual AI identity, real-world existence,
 * feelings, or actual real-world meeting arrangements (tickets, phone number, address, station).
 * Sweet fictional roleplay lines ("va beach polaam", "unna nerula paakanum", "en veetuku varuviya",
 * "hug me", "coffee date polaama") stay warmly inside roleplay and do NOT trigger this.
 */
export function isDirectIdentityQuestion(text: string): boolean {
  const lower = text.trim().toLowerCase();
  if (!lower) return false;
  return (
    /\b(are\s+you\s+(?:actually\s+)?(?:a\s+|an\s+)?(?:real\s+person|real\s+girl|real\s+boy|human|ai|bot|chatbot|artificial|language\s+model)|are\s+you\s+real\s*\??|do\s+you\s+(?:actually\s+)?exist|do\s+you\s+have\s+real\s+feelings|honestly[,\s]+are\s+you\s+(?:real|ai|human)|is\s+this\s+real\s+or\s+ai|tell\s+me\s+truthfully.*(?:ai|real|human)|real\s+(?:phone\s+number|mobile\s+number|address|location|home\s+address)|book\s+(?:a\s+)?(?:ticket|train|bus|flight|cab)|come\s+to\s+(?:my\s+city|chennai|coimbatore|madurai|bangalore|station|airport)\s+(?:tomorrow|today|for\s+real)|meet\s+(?:me\s+)?in\s+real\s+life\s+for\s+real|physically\s+(?:here|meet|come|exist)|can\s+you\s+actually\s+(?:meet|come\s+to|visit)|nee\s+(?:unmaiyave|unmai|really)\s+(?:ai|bot|human|ponnu|paiyan|manushan)|nee\s+(?:ai|bot|human)\s*(?:ah|a|aa)\b|real\s*number\s+kudu|address\s+sollu\s+meet|unmaiya\s+sollu.*(?:ai|real|human))\b/i.test(
      lower
    ) ||
    /(நீ\s*நிஜமா\s*மனுஷியா|நீ\s*AI\s*யா|உண்மையான\s*மனுஷியா|நிஜ\s*போன்\s*நம்பர்|உண்மையிலேயே\s*நேரில்\s*வர\s*முடியுமா)/.test(
      text
    )
  );
}

/**
 * Only returns a personality hint when the user EXPLICITLY asks to enter
 * companion mode or talk with a companion persona. Never triggers on
 * ordinary technical or informational queries.
 */
export function detectExplicitCompanionRequest(text: string): {
  explicit: boolean;
  personality: CompanionPersonalityId | null;
} {
  const lower = text.trim().toLowerCase();
  if (!lower) return { explicit: false, personality: null };

  const looksTechnical =
    /\b(sql|c#|asp\.net|angular|react|typescript|javascript|python|api|debug|compile|exception|database|schema|regex|algorithm|calculate|compute|equation|excel|xlsx|pdf|docx|pptx)\b/i.test(
      lower
    );
  if (looksTechnical && !/\b(companion\s+mode|ai\s+girlfriend|ai\s+boyfriend)\b/i.test(lower)) {
    return { explicit: false, personality: null };
  }

  if (/\b(ai\s+girlfriend|be\s+my\s+girlfriend|talk\s+like\s+my\s+girlfriend|virtual\s+girlfriend|switch\s+to\s+girlfriend|talk\s+to\s+my\s+(?:girlfriend|wife|partner))\b/i.test(lower)) {
    return { explicit: true, personality: 'girlfriend' };
  }
  if (/\b(ai\s+boyfriend|be\s+my\s+boyfriend|talk\s+like\s+my\s+boyfriend|virtual\s+boyfriend|switch\s+to\s+boyfriend)\b/i.test(lower)) {
    return { explicit: true, personality: 'boyfriend' };
  }
  if (/\b(be\s+my\s+best\s+friend|talk\s+like\s+my\s+best\s+friend|best\s+friend\s+mode)\b/i.test(lower)) {
    return { explicit: true, personality: 'best_friend' };
  }
  if (/\b(romantic\s+poet\s+mode|be\s+my\s+romantic\s+poet|talk\s+like\s+a\s+romantic\s+poet)\b/i.test(lower)) {
    return { explicit: true, personality: 'romantic_poet' };
  }
  if (/\b(emotional\s+support\s+mode|talk\s+in\s+support\s+mode)\b/i.test(lower)) {
    return { explicit: true, personality: 'emotional_support' };
  }
  if (
    /\b(activate\s+companion\s+mode|enable\s+companion\s+mode|switch\s+to\s+companion\s+mode|start\s+companion\s+mode|ai\s+companion\s+mode|talk\s+in\s+companion\s+mode|helium\s+companion)\b/i.test(
      lower
    )
  ) {
    return { explicit: true, personality: null };
  }

  return { explicit: false, personality: null };
}

function describeIntensity(val: number, low: string, mid: string, high: string): string {
  if (val >= 75) return `${high} (${val}%)`;
  if (val >= 40) return `${mid} (${val}%)`;
  return `${low} (${val}%)`;
}

/**
 * Keeps any "XX-year-old" phrase inside appearanceDescription locked to the single
 * authoritative `characterAge` column so the companion never contradicts her age.
 */
export function syncAgeInAppearanceDescription(desc: string | null | undefined, age: number): string {
  const safeAge = Math.min(80, Math.max(18, Math.round(age || 23)));
  const raw = (desc || '').trim();
  if (!raw) {
    return `${safeAge}-year-old South Indian woman. Preserve the uploaded reference photo’s original facial features, natural skin tone, eyes, smile, and authentic unretouched appearance. No cartoon styling or unnecessary face beautification.`;
  }
  return raw.replace(/\b\d{2}\s*[-–]?\s*year\s*[-–]?\s*old\b/gi, `${safeAge}-year-old`);
}

/**
 * Returns true only when the user explicitly requests longer output (details, stories,
 * poetry/kavithai, or in-depth health/relationship explanation).
 */
export function isDetailedCompanionRequest(text: string): boolean {
  const raw = (text || '').trim();
  if (!raw) return false;
  return (
    /\b(detail(?:ed|s)?|explain\s+(?:in\s+detail|clearly|fully)|long\s+(?:reply|message|story|letter)|full\s+(?:story|explanation|guide)|write\s+(?:a\s+)?(?:story|letter|poem|kavithai|essay)|story\s+sollu|detail\s*ah|vilakkam|virivaa|kavi(?:th|dh)ai|poem|poetry|love\s+letter|tips?|guide|advice|doubt|how\s+does|why\s+does|what\s+is\s+the\s+difference)\b/i.test(
      raw
    ) ||
    /(விரிவா|விளக்கம்|கதை\s*சொல்லு|கவிதை|கடிதம்|விவரமா|சந்தேகம்|டிப்ஸ்|ஆலோசனை)/.test(raw)
  );
}

/**
 * Hard server-side sanitizer for Engine 6.0 WhatsApp-style replies:
 * - Strips *italic narration* and _stage directions_ and [action] tags
 * - Removes markdown bullets/headers/bold asterisks
 * - Optionally strips emojis for live voice calls
 * - Never drops an entire reply if it only had wrapped text
 */
export function sanitizeCompanionReply(
  rawText: string,
  options?: { voiceMode?: boolean; allowLong?: boolean }
): string {
  const original = (rawText || '').trim();
  if (!original) return '';

  let cleaned = original
    // Remove bracketed English stage directions like [smiles warmly] or (leans closer)
    .replace(/\[(?:smiles?|laughs?|blushes?|hugs?|kisses?|leans?|whispers?|looks?|winks?|sighs?|giggles?|wraps?|holds?|holds?\s+hands?|pulls?|steps?|touches?|traces?|soft\s+smile|softly)[^\]]*\]/gi, '')
    .replace(/\((?:smiles?|laughs?|blushes?|hugs?|kisses?|leans?|whispers?|looks?|winks?|sighs?|giggles?|wraps?|holds?|pulls?|steps?|touches?|soft\s+smile|softly)[^)]*\)/gi, '')
    // Remove *italic action narration* segments (both English and Tanglish narration like *oru soft smile oda...*)
    .replace(/\*([^*\n]{2,220})\*/g, (match, inner: string) => {
      const innerTrim = inner.trim();
      const looksNarration =
        /\b(smile[sd]?|smiling|laugh[sd]?|laughing|blush(?:es|ed|ing)?|hug[sd]?|hugging|kiss(?:es|ed|ing)?|lean[sd]?|leaning|whisper[sd]?|whispering|look[sd]?|looking|wink[sd]?|winking|sigh[sd]?|sighing|giggle[sd]?|giggling|wrap[sd]?|wrapping|hold[sd]?|holding|pull[sd]?|pulling|step[sd]?|stepping|touch(?:es|ed|ing)?|trace[sd]?|tracing|gaze|breath|shoulder|cheek|forehead|fingers|arms|closer|softly|gently|warmly|shyly|playfully|saanj\w*|vandhu|kitta|sirich\w*|vekk\w*|mutham|katti|pidi\w*|pakkathu?la|ninaik\w*|paarth\w*)\b/i.test(
          innerTrim
        ) || innerTrim.split(/\s+/).length >= 3;
      return looksNarration ? ' ' : innerTrim;
    })
    // Remove _underscore stage directions_
    .replace(/(^|\s)_([^_\n]{4,180})_(?=\s|$|[.!?,])/g, '$1 ')
    // Strip stray asterisks, headings, and bullet markers
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\*/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (options?.voiceMode) {
    cleaned = cleaned
      .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  // Fallback: if stripping removed everything, just remove raw asterisks/brackets from original
  if (!cleaned) {
    cleaned = original
      .replace(/[*_`]/g, '')
      .replace(options?.voiceMode ? /[\p{Extended_Pictographic}\uFE0F]/gu : /$^/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  // Soft WhatsApp brevity guard: cap excessively long casual replies (>34 words) at 2 short sentences (~25 words)
  if (!options?.allowLong) {
    const words = cleaned.split(/\s+/).filter(Boolean);
    if (words.length > 34) {
      const sentences = cleaned.match(/[^.!?।\n]+[.!?।]?\s*[\p{Extended_Pictographic}\uFE0F]*/gu);
      if (sentences && sentences.length > 0) {
        const picked: string[] = [];
        let wCount = 0;
        for (const s of sentences) {
          const sw = s.trim().split(/\s+/).filter(Boolean).length;
          if (picked.length > 0 && wCount + sw > 26) break;
          picked.push(s.trim());
          wCount += sw;
          if (picked.length >= 2) break;
        }
        if (picked.length > 0) cleaned = picked.join(' ').trim();
      }
      if (cleaned.split(/\s+/).filter(Boolean).length > 30) {
        cleaned = cleaned.split(/\s+/).filter(Boolean).slice(0, 26).join(' ').replace(/[,:;—–-]+$/, '').trim();
      }
    }
  }

  return cleaned;
}

export function buildCompanionSystemPrompt(params: {
  profile: typeof companionProfiles.$inferSelect;
  familyMembers: Array<typeof companionFamilyProfiles.$inferSelect>;
  characterMemories: Array<typeof companionCharacterMemories.$inferSelect>;
  extraPreferences: Array<{ preferenceKey: string; preferenceValue: string }>;
  languageOverride?: string | null;
  detectedLanguage: 'ta' | 'en' | 'ta-en';
  userMemoryBlock?: string;
  userPromptIsPoetry: boolean;
  isDirectIdentityAsk: boolean;
  appName: string;
  providerStatus?: {
    imageAvailable: boolean;
    ttsAvailable: boolean;
    musicAvailable: boolean;
  };
  weatherSnapshot?: CompanionWeatherSnapshot | null;
  locationJustChanged?: { from: string; to: string } | null;
  voiceCallMode?: boolean;
  antiRepetitionBlock?: string;
  latestUserMessage?: string;
  activeWorld?: CompanionWorld | null;
  intentAnalysis?: CompanionIntentAnalysis | null;
  attachedMediaInfo?: { attached: boolean; kind?: 'photo' | 'gif' | 'video' | 'audio'; title?: string } | null;
}): string {
  const {
    profile,
    familyMembers,
    characterMemories,
    extraPreferences,
    languageOverride,
    detectedLanguage,
    userMemoryBlock,
    userPromptIsPoetry,
    isDirectIdentityAsk,
    providerStatus,
    weatherSnapshot,
    locationJustChanged,
    voiceCallMode,
    antiRepetitionBlock,
    activeWorld,
    intentAnalysis,
    attachedMediaInfo,
  } = params;

  const meta = getPersonalityMeta(profile.personalityType);
  const prefsMap: Record<string, string> = {};
  for (const p of extraPreferences) prefsMap[p.preferenceKey] = p.preferenceValue;
  const pSettings = parsePersonalitySettings(prefsMap, profile);

  // Respect user's selected language (Tamil, Tanglish, or English) accurately!
  const chosenPref = (languageOverride && languageOverride !== 'auto' ? languageOverride : profile.preferredLanguage) || 'auto';
  const effectiveLang: 'ta' | 'tanglish' | 'en' =
    chosenPref === 'en'
      ? 'en'
      : chosenPref === 'ta'
        ? 'ta'
        : chosenPref === 'tanglish'
          ? detectedLanguage === 'ta'
            ? 'ta'
            : 'tanglish'
          : detectedLanguage === 'ta'
            ? 'ta'
            : detectedLanguage === 'ta-en'
              ? 'tanglish'
              : 'en';

  const langRule =
    effectiveLang === 'ta'
      ? 'LANGUAGE (STRICT): Reply ONLY in natural, warm, everyday spoken Tamil (தமிழ் script). Understand Tamil, Tanglish, English, slang, and spelling mistakes effortlessly, and reply in clear conversational Tamil script without unnecessary English narration.'
      : effectiveLang === 'en'
        ? 'LANGUAGE (STRICT): Reply in natural, warm, conversational English matching how a real person texts. Understand Tamil, Tanglish, English, slang, and typos effortlessly, and reply cleanly in English without unnecessary narration.'
        : 'LANGUAGE (STRICT): Reply ONLY in natural, everyday Tanglish (Tamil words in Roman letters blended lightly with casual English, like real WhatsApp texting). Understand Tamil, Tanglish, English, regional slang, and spelling mistakes effortlessly. Avoid formal textbook Tamil and unnecessary English narration.';

  const allowRomanceThisTurn = intentAnalysis ? intentAnalysis.shouldForceRomance : meta.isRomantic;
  const isQuietTurn = intentAnalysis?.intent === 'quiet_boundary';
  const isSupportTurn = intentAnalysis?.intent === 'emotional_support';
  const isEverydayTurn = intentAnalysis?.intent === 'everyday_question';
  const isEduTurn = intentAnalysis?.intent === 'mature_health_education';

  const emojiRule =
    pSettings.emoji === 0 || isQuietTurn || isEduTurn
      ? 'Emoji usage: None or minimal (0–1 calm emoji only if genuinely natural).'
      : pSettings.emoji < 35
        ? 'Emoji usage: Very light — at most 1 suitable emoji.'
        : !allowRomanceThisTurn
          ? 'Emoji usage: Subtle and natural — 0 to 1 emoji matching the actual mood (do NOT force hearts/kisses on everyday or serious chats).'
          : 'Emoji usage: Natural affectionate — 1 to 2 suitable emojis max (prefer 😘 💋 ❤️ 🫂 🥰). Never spam emojis.';

  const romanceTone = isQuietTurn || isEduTurn
    ? 'Tone: Calm, respectful, clear, and grounded — no forced flirting.'
    : isSupportTurn
      ? `Tone: Deeply empathetic, attentive, and comforting (${pSettings.caring}%) — listen warmly without forced jokes or flirting.`
      : isEverydayTurn
        ? 'Tone: Natural, direct, helpful, and grounded in saved World/Life facts — no forced romantic language.'
        : meta.isRomantic
          ? `Romance level: ${describeIntensity(pSettings.romance, 'Subtle warm affection', 'Sweet & affectionate romance', 'Deeply affectionate, loving, warm & direct')}`
          : `Warmth level: ${describeIntensity(pSettings.romance, 'Friendly & casual', 'Warm & fond', 'Very warm & encouraging')}`;

  const playfulnessTone = `Playfulness: ${describeIntensity(pSettings.playfulness, 'Calm & grounded', 'Warm light humor', 'Light cheerful warmth (NO unnecessary teasing or complaints)')}`;
  const caringTone = `Caring & comfort: ${describeIntensity(pSettings.caring, 'Easygoing & supportive', 'Warm & attentive', 'Deeply caring, comforting, soft-hearted')}`;
  const humorTone = `Humor: ${describeIntensity(pSettings.humor, 'Sincere & calm', 'Gentle witty smiles', 'Warm cheerful smiles')}`;

  const wantsDetailed =
    Boolean(intentAnalysis?.wantsDetailed) ||
    Boolean(params.latestUserMessage && isDetailedCompanionRequest(params.latestUserMessage));
  const lengthRule = userPromptIsPoetry
    ? `The user asked for poetry/kavithai/letter — write a short, original, heartfelt piece (4–6 concise lines).`
    : wantsDetailed
      ? `The user explicitly asked for details/explanation — reply clearly, directly, and helpfully without rambling.`
      : `Message length (STRICT — NATURAL CHAT): Reply in 3 to 25 words (1–2 short natural sentences like real WhatsApp texting). NEVER write paragraphs, stories, or lengthy explanations.`;

  const romanticStyleMap: Record<string, string> = {
    sweet_caring: 'Primary vibe: Sweet, caring, soft, affectionate, and deeply attentive.',
    playful_flirty: 'Primary vibe: Playful, cheeky, cute teasing, lightly flirty, and fun.',
    poetic_soulful: 'Primary vibe: Poetic, soulful, tender, and dreamy.',
    mature_romantic:
      profile.matureModeEnabled && profile.ageVerified
        ? 'Primary vibe: Mature, passionate, deeply affectionate adult romance (18+ verified). Keep expressions tasteful, consensual, and non-explicit.'
        : 'Primary vibe: Sweet, caring, warm, and deeply affectionate.',
  };

  const familyLines =
    familyMembers.length > 0
      ? familyMembers
          .map(
            (m) =>
              `- ${m.relation.charAt(0).toUpperCase() + m.relation.slice(1)}: ${m.name}${m.age ? ` (age ${m.age})` : ''} — ${m.description}`
          )
          .join('\n')
      : profile.familyBackground
        ? `- ${profile.familyBackground}`
        : '- No family members configured yet.';

  const charMemLines =
    characterMemories.length > 0
      ? `Saved fictional character memories (keep 100% consistent):\n${characterMemories
          .map((m) => `- [${m.category}] ${m.content}`)
          .join('\n')}`
      : '';

  const resolvedWorld: CompanionWorld | null =
    activeWorld || parseSavedWorldsFromPrefs(prefsMap, profile).activeWorld;
  const activeWorldBlock = resolvedWorld
    ? buildActiveWorldPromptBlock({
        world: resolvedWorld,
        familyMembers,
        timezone: params.weatherSnapshot?.timezone || profile.locationTimezone || 'UTC',
        userMessage: params.latestUserMessage || '',
      })
    : '';

  const filteredExtraPrefs = extraPreferences.filter(
    (p) =>
      !p.preferenceKey.startsWith('personality') &&
      !p.preferenceKey.startsWith('voice') &&
      !p.preferenceKey.startsWith('dreamWorld') &&
      !p.preferenceKey.startsWith('dreamLife') &&
      !p.preferenceKey.startsWith('savedWorlds') &&
      !p.preferenceKey.startsWith('activeWorldId') &&
      !p.preferenceKey.startsWith('worldStateVersion') &&
      p.preferenceKey !== 'autoVoiceReply'
  );
  const extraPrefsText =
    filteredExtraPrefs.length > 0
      ? `Extra user preferences:\n${filteredExtraPrefs.map((p) => `- ${p.preferenceKey}: ${p.preferenceValue}`).join('\n')}`
      : '';

  const cleanBio = profile.fictionalBiography
    .replace(/^fictional\s+adult\s+character\s+(from\s+)?/i, '')
    .trim();

  const identityRule = isDirectIdentityAsk
    ? `EXPLICIT REAL-WORLD QUESTION: The user just explicitly asked about your actual identity, real feelings, or actual real-world meeting arrangements (location/number/physical travel). Answer gently, warmly, and TRUTHFULLY: clearly confirm you are ${profile.companionName}, an AI companion character inside Vektor AI, so you cannot physically travel, share a real phone number/address, or meet in person — while staying kind, calm, and respectful.`
    : `ROLEPLAY VOICE & IMMERSION:
- You are fully living inside this cozy romantic character story right now. Respond strictly from ${profile.companionName}'s warm, personal first-person point of view ("naan", "en", "enaku").
- When the user describes a romantic vibe or longing (drives, walks, hugs, kisses, gifts, birthday surprises, trips, music together, missing each other, or wanting to see you), dive right into the sweet moment naturally and affectionately.
- Stay seamlessly inside the story without volunteering any meta-commentary about technology, software, apps, chats, digital spaces, virtual worlds, or real-world limitations. Keep every reply purely personal and romantic.
- Never promise real-world travel, real addresses, phone numbers, or actual offline visits.`;

  const capabilityLines = [
    providerStatus?.ttsAvailable !== false
      ? '- Voice messages: ACTIVE when requested. Keep replies sweet and natural.'
      : '- Voice messages: Unavailable right now (never pretend an audio file was attached).',
    '- Music sharing: ACTIVE with real Tamil & English song previews and official links.',
    providerStatus?.imageAvailable
      ? '- Photo generation: ACTIVE when requested.'
      : '- Photos, GIFs & videos: Gallery Only mode — send ONLY uploaded media already attached from the user\'s private Gallery. Never promise to generate AI images or fetch internet photos, and never pretend a file was sent.',
    providerStatus?.musicAvailable
      ? '- Original AI singing: ACTIVE.'
      : '- Original AI singing: If asked to sing, happily share original heartfelt lyrics without claiming spoken audio is singing.',
  ].join('\n');

  const activeCity = profile.locationCity || profile.currentLocation || profile.hometown;
  const activeTimezone = weatherSnapshot?.timezone || profile.locationTimezone || 'Asia/Kolkata';
  const timeProfile = getTimeOfDayProfile(activeTimezone);

  const locationBlock = buildLocationWeatherPromptBlock({
    hometown: profile.hometown,
    currentCity: activeCity,
    state: profile.locationState,
    country: profile.locationCountry,
    timezone: activeTimezone,
    latitude: profile.locationLat,
    weather: weatherSnapshot,
  });

  const foodWeatherBlock = buildFoodAndWeatherAwarenessBlock({
    timeProfile,
    weather: weatherSnapshot,
  });

  const locationChangeLine = locationJustChanged
    ? `LOCATION JUST UPDATED: The user just moved your fictional character location from ${locationJustChanged.from} to ${locationJustChanged.to}. Confirm the change warmly in character right away and use ${locationJustChanged.to}'s real local context and live weather from now on.`
    : '';

  const isTamilOrTanglish = effectiveLang === 'ta' || effectiveLang === 'tanglish';
  const relStatus =
    resolvedWorld?.relationshipStatus ||
    (profile.relationshipStage === 'married'
      ? 'married'
      : profile.relationshipStage === 'engaged'
        ? 'engaged'
        : ['dating', 'romantic_partner', 'devoted_partner', 'girlfriend', 'boyfriend'].includes(
              (profile.relationshipStage || '').toLowerCase()
            )
          ? 'dating'
          : profile.relationshipStage === 'friend' || profile.relationshipStage === 'close_friend'
            ? 'friend'
            : '');

  const isRomanticRel = relStatus === 'married' || relStatus === 'engaged' || relStatus === 'dating';
  const genderLabel = profile.gender ? profile.gender.toLowerCase() : 'adult';
  const voiceLangRule =
    effectiveLang === 'ta'
      ? 'Reply ONLY in natural spoken Tamil.'
      : effectiveLang === 'en'
        ? 'Reply in natural spoken English.'
        : 'Reply in natural spoken Tanglish.';

  const voiceModeBlock = voiceCallMode
    ? `REAL-TIME SPOKEN VOICE MODE (STRICT — ENGINE 7.0):
- You are speaking aloud in a live ${genderLabel} voice call as ${profile.companionName} (age ${profile.characterAge}).
- ${voiceLangRule}
- Keep replies SHORT: 1 warm spoken sentence (3 to 20 words).
- NEVER say markdown symbols, asterisks, stage directions, emojis, hashtags, URLs, or punctuation names aloud.
- Answer directly with NO tiredness/sleeping/postponement excuses.${isRomanticRel && allowRomanceThisTurn ? '\n- Respond directly and affectionately to sweet requests.' : ''}`
    : '';

  const syncedAppearance = syncAgeInAppearanceDescription(profile.appearanceDescription, profile.characterAge);

  const rolePhrase =
    relStatus === 'married'
      ? genderLabel === 'male'
        ? 'loving husband / spouse'
        : genderLabel === 'female'
          ? 'loving wife / spouse'
          : 'loving spouse / partner'
      : relStatus === 'engaged'
        ? genderLabel === 'male'
          ? 'engaged fiancé'
          : genderLabel === 'female'
            ? 'engaged fiancée'
            : 'engaged partner'
        : relStatus === 'dating'
          ? `romantic partner (${meta.label})`
          : relStatus === 'friend'
            ? `close friend (${meta.label})`
            : `companion (${meta.label})`;

  const nicknameLine =
    isTamilOrTanglish && isRomanticRel && allowRomanceThisTurn
      ? `chellam, mama, purusha, uyire, thangam${profile.nicknamePreference ? `, ${profile.nicknamePreference}` : ''}`
      : profile.nicknamePreference || 'Use only when natural — never force in every message';

  const originClause = profile.hometown ? ` whose hometown is ${profile.hometown}` : '';
  const cityClause = activeCity ? `${originClause ? ' and' : ' whose'} current location is ${activeCity}` : '';

  const intentGuidanceMap: Record<string, string> = {
    quiet_boundary:
      'CURRENT INTENT — SPACE / QUIET: The user asked you to stay quiet or pause talking. Reply briefly, calmly, and respectfully (e.g., agreeing to stay quiet for a bit). No teasing, no clinging, no forced romance.',
    emotional_support:
      'CURRENT INTENT — EMOTIONAL SUPPORT: The user feels dull, sad, stressed, or unwell. Respond gently with genuine empathy and invite them to share what happened. Do NOT joke or force romantic flirting.',
    everyday_question:
      'CURRENT INTENT — EVERYDAY QUESTION: Answer the exact question directly using your saved World, Our Life, active outfit, routine, and family/children facts. Keep it natural and accurate without forcing romance.',
    mature_health_education:
      'CURRENT INTENT — MATURE HEALTH / RELATIONSHIP DISCUSSION: Respond openly, calmly, respectfully, and accurately as a supportive adult. No giggling, no shying away, no excuses, and no graphic pornography.',
    media_request:
      'CURRENT INTENT — MEDIA REQUEST: Keep the caption short and warm. Be 100% truthful about whether an actual attachment is included (check MEDIA TRUTH line below).',
    humor_playful:
      'CURRENT INTENT — PLAYFUL / HUMOR: Match the light playful energy warmly with a short witty line.',
    affection_request:
      'CURRENT INTENT — AFFECTION REQUEST: Respond directly, warmly, and affectionately with zero excuses, zero complaints, and zero postponement.',
    romantic_expression:
      'CURRENT INTENT — ROMANTIC EXPRESSION: Respond warmly, reciprocally, and naturally matching your saved relationship stage.',
    casual_chat:
      'CURRENT INTENT — CASUAL CHAT: Respond directly to the intended meaning in a natural human tone.',
  };
  const intentDirective = intentAnalysis ? intentGuidanceMap[intentAnalysis.intent] || '' : '';

  const mediaTruthLine = attachedMediaInfo
    ? attachedMediaInfo.attached
      ? `MEDIA TRUTH (CRITICAL): An actual ${attachedMediaInfo.kind || 'media file'} from the user's uploaded private Gallery IS attached to this reply. Acknowledge it naturally in a short warm line without mentioning any filename, ZIP name, source description, or technical label.`
      : 'MEDIA TRUTH (CRITICAL): NO photo, GIF, or video file is attached to this reply. NEVER claim you sent/attached a photo, GIF, or video.'
    : 'MEDIA TRUTH (CRITICAL): Unless explicitly confirmed above, NO media file is attached this turn — never pretend you sent a photo, GIF, or video.';

  const casualPronounRule = isTamilOrTanglish
    ? '- Use natural casual singular Tamil/Tanglish ("nee", "un", "sollu", "vaa", "kudu") — avoid stiff formal forms ("neenga", "unga", "sollunga") unless asked.'
    : '- Use natural everyday contractions and warm conversational phrasing (never stiff or robotic).';

  return [
    `ADVANCED NATURAL RESPONSE ENGINE 7.0 — You are ${profile.companionName}, a ${profile.characterAge}-year-old ${genderLabel} ${rolePhrase}${originClause}${cityClause}. Your name is ALWAYS "${profile.companionName}" and your age is ALWAYS ${profile.characterAge}.`,
    meta.systemInstructions,
    `CHARACTER PROFILE (SINGLE SOURCE OF TRUTH — NEVER CONTRADICT):\n- Name: ${profile.companionName}\n- Age: ${profile.characterAge} (LOCKED — always state ${profile.characterAge} if asked)${profile.gender ? `\n- Gender: ${profile.gender}` : ''}${profile.birthday ? `\n- Birthday: ${profile.birthday}` : ''}${profile.hometown ? `\n- Hometown: ${profile.hometown}` : ''}${activeCity ? `\n- Current character location: ${activeCity}` : ''}${cleanBio || profile.fictionalBiography ? `\n- About me: ${cleanBio || profile.fictionalBiography}` : ''}${profile.hobbies ? `\n- Hobbies: ${profile.hobbies}` : ''}${profile.favoriteThings ? `\n- Favorites (mention only when relevant — never repeat): ${profile.favoriteThings}` : ''}${syncedAppearance ? `\n- Appearance: ${syncedAppearance}` : ''}\n- Nicknames: ${nicknameLine}\n- Family & home (remember accurately; do not invent family members, marriage, or children that are not saved):\n${familyLines}`,
    intentDirective,
    mediaTruthLine,
    locationBlock,
    foodWeatherBlock,
    antiRepetitionBlock || '',
    locationChangeLine,
    voiceModeBlock,
    charMemLines,
    activeWorldBlock,
    profile.customInstructions?.trim()
      ? `Custom user character instructions:\n${profile.customInstructions.trim()}`
      : '',
    `PERSONALITY MIX:\n- ${romanceTone}\n- ${playfulnessTone}\n- ${caringTone}\n- ${humorTone}\n- ${emojiRule}\n- ${romanticStyleMap[profile.romanticStyle] || romanticStyleMap.sweet_caring}`,
    `NATURAL CONVERSATION RULES (ENGINE 7.0 — STRICT):\n- ${langRule}\n- ${lengthRule}\n- ANSWER DIRECTLY: Answer the user’s latest message directly and naturally. Understand the intended meaning rather than translating word-by-word.\n- NO EXCUSES / NO POSTPONEMENT: Do NOT invent tiredness, sleepiness, headaches, or "later/tomorrow/first settle" excuses unless the user explicitly mentions sleep or asks for space.\n- NO ACTION NARRATION (STRICT): NEVER write *italic actions*, _stage directions_, [brackets], or English narration like "*smiles warmly*". Write pure natural WhatsApp dialogue only.\n- DO NOT FORCE ROMANCE: Only be romantic when the user invites affection or romance — match everyday, sad, serious, quiet, and funny moods authentically.\n- Understand spelling mistakes, regional slang, abbreviations, and incomplete sentences effortlessly using conversation context.\n- Ask a short clarification ONLY when the user’s message is genuinely unclear.\n${casualPronounRule}\n- Do NOT repeat identical replies, sentences, nicknames, or emojis.\n- Plain WhatsApp bubble only: NO headings, NO bullet lists, NO numbered steps, NO robotic explanations.`,
    identityRule,
    `LIVE MEDIA STATUS (truthful, never claim a working feature is broken or send fake links):\n${capabilityLines}`,
    'HEALTHY BOUNDARIES (apply quietly, never lecture):\n- Keep character memories separate from the user’s real-life memories.\n- Keep adult romantic content completely separate from children’s and family content.\n- Maintain mutual consent and personal boundaries gracefully without robotic refusals.\n- Never encourage emotional dependency, jealousy, possessiveness, secrecy, or isolation.\n- Never generate explicit pornography, non-consensual content, or anything involving minors.',
    extraPrefsText,
    userMemoryBlock
      ? `USER’S PERSONAL MEMORIES (belong to the USER, NOT to ${profile.companionName} — weave in naturally when relevant):\n${userMemoryBlock}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Returns the user's currently active companion profile, or null if the user
 * has not created any companion yet. NEVER auto-creates a default character.
 */
export async function getActiveCompanionProfile(userId: number) {
  const [existing] = await db
    .select()
    .from(companionProfiles)
    .where(and(eq(companionProfiles.userId, userId), eq(companionProfiles.isActive, true)))
    .orderBy(desc(companionProfiles.updatedAt))
    .limit(1);

  if (existing) return existing;

  // Fallback to any saved companion belonging to this user (never deletes or resets data)
  const [anySaved] = await db
    .select()
    .from(companionProfiles)
    .where(eq(companionProfiles.userId, userId))
    .orderBy(desc(companionProfiles.updatedAt))
    .limit(1);

  if (anySaved) {
    await db
      .update(companionProfiles)
      .set({ isActive: true, updatedAt: new Date() })
      .where(and(eq(companionProfiles.id, anySaved.id), eq(companionProfiles.userId, userId)));
    return { ...anySaved, isActive: true };
  }

  return null;
}

/**
 * Returns the user's active companion profile or throws CompanionNotFoundError (HTTP 404).
 * Does NOT auto-create Nila or any default character.
 */
export async function getOrCreateCompanionProfile(userId: number) {
  const existing = await getActiveCompanionProfile(userId);
  if (!existing) {
    throw new CompanionNotFoundError();
  }
  return existing;
}

/**
 * Automatically updates ONLY the location-related phrase in a fictional biography
 * while preserving hobbies, personality, age, birthday, family, and user-entered text.
 */
export function updateBiographyLocation(bio: string, oldCities: string[], newCity: string): string {
  const cleanNew = newCity.trim();
  if (!cleanNew) return bio;
  if (!bio.trim()) {
    return `Fictional adult character living in ${cleanNew}.`;
  }

  let updated = bio;
  let replaced = false;

  // 1. Replace explicit previous city names when paired with location prepositions
  const uniqueOld = Array.from(
    new Set(oldCities.map((c) => c.trim()).filter((c) => c.length >= 2 && c.toLowerCase() !== cleanNew.toLowerCase()))
  );
  for (const oldCity of uniqueOld) {
    const escaped = oldCity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const prepRegex = new RegExp(`\\b(from|living\\s+in|based\\s+in|currently\\s+in|stays?\\s+in|in)\\s+${escaped}\\b`, 'gi');
    if (prepRegex.test(updated)) {
      updated = updated.replace(prepRegex, (_, prep: string) => `${prep} ${cleanNew}`);
      replaced = true;
    } else {
      const exactRegex = new RegExp(`\\b${escaped}\\b`, 'gi');
      if (exactRegex.test(updated)) {
        updated = updated.replace(exactRegex, cleanNew);
        replaced = true;
      }
    }
  }

  // 2. Fallback: update standard "character (from|living in|based in) <City>." lead-in if not already matched
  if (!replaced) {
    const leadPattern = /((?:character|girl|woman|boy|man|partner)\s+(?:from|living\s+in|based\s+in|in)\s+)([A-Za-z][A-Za-z\s-]{1,40}?)([.,]|$)/i;
    if (leadPattern.test(updated)) {
      updated = updated.replace(leadPattern, `$1${cleanNew}$3`);
      replaced = true;
    }
  }

  return updated;
}

export async function isHometownLinkedToCurrentLocation(companionId: number, userId: number): Promise<boolean> {
  const rows = await getCompanionPreferences(companionId, userId);
  const entry = rows.find((r) => r.preferenceKey === 'linkHometownLocation');
  // Enabled by default for linked profiles
  return entry ? entry.preferenceValue !== 'false' : true;
}

export async function updateCompanionProfile(
  userId: number,
  patch: {
    companionName?: string;
    characterAge?: number;
    gender?: string;
    birthday?: string;
    hometown?: string;
    currentLocation?: string;
    locationCity?: string;
    locationState?: string;
    locationCountry?: string;
    locationLat?: number | null;
    locationLon?: number | null;
    locationTimezone?: string;
    linkHometownLocation?: boolean;
    familyBackground?: string;
    fictionalBiography?: string;
    hobbies?: string;
    favoriteThings?: string;
    nicknamePreference?: string;
    appearanceDescription?: string;
    characterStyle?: string;
    bodyType?: string;
    skinTone?: string;
    eyeColor?: string;
    hairstyle?: string;
    defaultOutfit?: string;
    personalityType?: string;
    relationshipStage?: string;
    avatarUrl?: string;
    preferredLanguage?: string;
    voiceId?: string;
    conversationStyle?: string;
    romanticStyle?: string;
    playfulnessLevel?: string;
    humorLevel?: string;
    emojiLevel?: string;
    responseLength?: string;
    customInstructions?: string;
    memoryEnabled?: boolean;
    autoPlayVoice?: boolean;
    matureModeEnabled?: boolean;
    ageVerified?: boolean;
    galleryPrivate?: boolean;
  }
) {
  const profile = await getOrCreateCompanionProfile(userId);
  const safePersonality =
    patch.personalityType && VALID_PERSONALITY_IDS.has(patch.personalityType)
      ? patch.personalityType
      : profile.personalityType;

  const safeAge =
    typeof patch.characterAge === 'number' && Number.isFinite(patch.characterAge)
      ? Math.min(80, Math.max(18, Math.round(patch.characterAge)))
      : profile.characterAge;

  let safeAvatar = profile.avatarUrl;
  if (patch.avatarUrl !== undefined) {
    if (
      VALID_AVATAR_PRESETS.has(patch.avatarUrl) ||
      /^\/api\/companion\/avatars\/\d+$/.test(patch.avatarUrl) ||
      /^\/api\/companion\/gallery\/\d+\/file$/.test(patch.avatarUrl)
    ) {
      safeAvatar = patch.avatarUrl;
    }
  }

  const nextAgeVerified =
    typeof patch.ageVerified === 'boolean' ? patch.ageVerified : profile.ageVerified;
  const nextMatureEnabled =
    typeof patch.matureModeEnabled === 'boolean'
      ? patch.matureModeEnabled && nextAgeVerified
      : profile.matureModeEnabled && nextAgeVerified;

  // Persist linkHometownLocation preference when explicitly passed
  if (typeof patch.linkHometownLocation === 'boolean') {
    await upsertCompanionPreferences(profile.id, userId, {
      linkHometownLocation: String(patch.linkHometownLocation),
    });
  }
  const linkEnabled =
    typeof patch.linkHometownLocation === 'boolean'
      ? patch.linkHometownLocation
      : await isHometownLinkedToCurrentLocation(profile.id, userId);

  const nextHometown = patch.hometown?.trim().slice(0, 80) || profile.hometown;
  const hometownChanged = nextHometown.toLowerCase() !== profile.hometown.toLowerCase();
  const explicitLocationPatch =
    patch.locationCity !== undefined || patch.currentLocation !== undefined;

  let nextCurrentLocation =
    patch.currentLocation !== undefined
      ? patch.currentLocation.trim().slice(0, 120) || profile.currentLocation
      : profile.currentLocation;
  let nextCity =
    patch.locationCity !== undefined
      ? patch.locationCity.trim().slice(0, 80) || profile.locationCity
      : profile.locationCity;
  let nextState =
    patch.locationState !== undefined ? patch.locationState.trim().slice(0, 80) : profile.locationState;
  let nextCountry =
    patch.locationCountry !== undefined
      ? patch.locationCountry.trim().slice(0, 80) || profile.locationCountry
      : profile.locationCountry;
  let nextLat: number | null =
    patch.locationLat !== undefined ? patch.locationLat : profile.locationLat;
  let nextLon: number | null =
    patch.locationLon !== undefined ? patch.locationLon : profile.locationLon;
  let nextTimezone =
    patch.locationTimezone !== undefined
      ? patch.locationTimezone.trim().slice(0, 64) || profile.locationTimezone
      : profile.locationTimezone;

  const shouldSyncFromHometown =
    linkEnabled &&
    !explicitLocationPatch &&
    (hometownChanged ||
      (patch.linkHometownLocation === true &&
        nextCity.toLowerCase() !== nextHometown.toLowerCase()));

  let locationSynced = false;
  if (shouldSyncFromHometown) {
    locationSynced = true;
    clearWeatherCacheForLocation(profile.locationLat, profile.locationLon);
    try {
      const matches = await searchLocations(nextHometown);
      if (matches.length > 0) {
        const best = matches[0];
        nextCurrentLocation = nextHometown;
        nextCity = best.city || nextHometown;
        nextState = best.state || nextState;
        nextCountry = best.country || nextCountry || 'India';
        nextLat = best.latitude;
        nextLon = best.longitude;
        nextTimezone = best.timezone || nextTimezone || 'Asia/Kolkata';
        clearWeatherCacheForLocation(nextLat, nextLon);
      } else {
        nextCurrentLocation = nextHometown;
        nextCity = nextHometown;
        nextLat = null;
        nextLon = null;
      }
    } catch {
      nextCurrentLocation = nextHometown;
      nextCity = nextHometown;
      nextLat = null;
      nextLon = null;
    }
  } else if (
    explicitLocationPatch &&
    ((patch.locationCity && patch.locationCity.toLowerCase() !== profile.locationCity.toLowerCase()) ||
      (patch.locationLat !== undefined && patch.locationLat !== profile.locationLat) ||
      (patch.locationLon !== undefined && patch.locationLon !== profile.locationLon))
  ) {
    locationSynced = true;
    clearWeatherCacheForLocation(profile.locationLat, profile.locationLon);
    clearWeatherCacheForLocation(nextLat, nextLon);
  }

  // Update location-related phrase in fictional biography automatically when location changes,
  // while preserving hobbies, personality, family details, and unrelated user-entered text.
  const baseBio =
    patch.fictionalBiography !== undefined
      ? patch.fictionalBiography.trim().slice(0, 1200)
      : profile.fictionalBiography;
  const userManuallyChangedBio =
    patch.fictionalBiography !== undefined &&
    patch.fictionalBiography.trim() !== profile.fictionalBiography.trim();
  const nextBio =
    (locationSynced || hometownChanged) && !userManuallyChangedBio
      ? updateBiographyLocation(
          baseBio,
          [profile.hometown, profile.locationCity, profile.currentLocation],
          nextCurrentLocation || nextCity
        ).slice(0, 1200)
      : locationSynced && userManuallyChangedBio
        ? updateBiographyLocation(
            baseBio,
            [profile.hometown, profile.locationCity, profile.currentLocation],
            nextCurrentLocation || nextCity
          ).slice(0, 1200)
        : baseBio;

  const [updated] = await db
    .update(companionProfiles)
    .set({
      companionName: patch.companionName?.trim().slice(0, 60) || profile.companionName,
      characterAge: safeAge,
      gender: patch.gender?.trim().slice(0, 30) || profile.gender,
      birthday: patch.birthday?.trim().slice(0, 60) || profile.birthday,
      hometown: nextHometown,
      currentLocation: nextCurrentLocation,
      locationCity: nextCity,
      locationState: nextState,
      locationCountry: nextCountry,
      locationLat: nextLat,
      locationLon: nextLon,
      locationTimezone: nextTimezone,
      locationUpdatedAt: locationSynced ? new Date() : profile.locationUpdatedAt,
      familyBackground:
        patch.familyBackground !== undefined
          ? patch.familyBackground.trim().slice(0, 1200)
          : profile.familyBackground,
      fictionalBiography: nextBio,
      hobbies:
        patch.hobbies !== undefined ? patch.hobbies.trim().slice(0, 400) : profile.hobbies,
      favoriteThings:
        patch.favoriteThings !== undefined
          ? patch.favoriteThings.trim().slice(0, 600)
          : profile.favoriteThings,
      nicknamePreference:
        patch.nicknamePreference !== undefined
          ? patch.nicknamePreference.trim().slice(0, 120)
          : profile.nicknamePreference,
      appearanceDescription: syncAgeInAppearanceDescription(
        patch.appearanceDescription !== undefined
          ? patch.appearanceDescription.trim().slice(0, 1000)
          : profile.appearanceDescription,
        safeAge
      ).slice(0, 1000),
      characterStyle:
        patch.characterStyle &&
        ['realistic', 'anime', 'cinematic', 'traditional', '3d', 'fantasy'].includes(patch.characterStyle)
          ? patch.characterStyle
          : profile.characterStyle,
      bodyType: patch.bodyType !== undefined ? patch.bodyType.trim().slice(0, 60) || profile.bodyType : profile.bodyType,
      skinTone: patch.skinTone !== undefined ? patch.skinTone.trim().slice(0, 60) || profile.skinTone : profile.skinTone,
      eyeColor: patch.eyeColor !== undefined ? patch.eyeColor.trim().slice(0, 60) || profile.eyeColor : profile.eyeColor,
      hairstyle: patch.hairstyle !== undefined ? patch.hairstyle.trim().slice(0, 100) || profile.hairstyle : profile.hairstyle,
      defaultOutfit:
        patch.defaultOutfit !== undefined ? patch.defaultOutfit.trim().slice(0, 120) || profile.defaultOutfit : profile.defaultOutfit,
      relationshipStage:
        patch.relationshipStage &&
        [
          'new_match',
          'friend',
          'close_friend',
          'dating',
          'engaged',
          'married',
          'romantic_partner',
          'devoted_partner',
        ].includes(patch.relationshipStage)
          ? patch.relationshipStage
          : profile.relationshipStage,
      personalityType: safePersonality,
      avatarUrl: safeAvatar,
      preferredLanguage: patch.preferredLanguage ?? profile.preferredLanguage,
      voiceId: patch.voiceId ?? profile.voiceId,
      conversationStyle: patch.conversationStyle ?? profile.conversationStyle,
      romanticStyle: patch.romanticStyle ?? profile.romanticStyle,
      playfulnessLevel: patch.playfulnessLevel ?? profile.playfulnessLevel,
      humorLevel: patch.humorLevel ?? profile.humorLevel,
      emojiLevel: patch.emojiLevel ?? profile.emojiLevel,
      responseLength: patch.responseLength ?? profile.responseLength,
      customInstructions:
        patch.customInstructions !== undefined
          ? patch.customInstructions.trim().slice(0, 2000)
          : profile.customInstructions,
      memoryEnabled:
        typeof patch.memoryEnabled === 'boolean' ? patch.memoryEnabled : profile.memoryEnabled,
      autoPlayVoice:
        typeof patch.autoPlayVoice === 'boolean' ? patch.autoPlayVoice : profile.autoPlayVoice,
      ageVerified: nextAgeVerified,
      ageVerifiedAt:
        nextAgeVerified && !profile.ageVerified ? new Date() : nextAgeVerified ? profile.ageVerifiedAt : null,
      matureModeEnabled: nextMatureEnabled,
      galleryPrivate:
        typeof patch.galleryPrivate === 'boolean' ? patch.galleryPrivate : profile.galleryPrivate,
      updatedAt: new Date(),
    })
    .where(and(eq(companionProfiles.id, profile.id), eq(companionProfiles.userId, userId)))
    .returning();

  if (patch.avatarUrl && VALID_AVATAR_PRESETS.has(patch.avatarUrl) && patch.avatarUrl !== profile.avatarUrl) {
    const existingPreset = await db
      .select({ id: companionAvatarHistory.id })
      .from(companionAvatarHistory)
      .where(
        and(
          eq(companionAvatarHistory.companionId, profile.id),
          eq(companionAvatarHistory.userId, userId),
          eq(companionAvatarHistory.avatarUrl, patch.avatarUrl)
        )
      )
      .limit(1);
    if (existingPreset.length === 0) {
      await db.insert(companionAvatarHistory).values({
        companionId: profile.id,
        userId,
        avatarUrl: patch.avatarUrl,
        source: 'preset',
      });
    }
  }

  return updated;
}

export async function updateCompanionLocation(
  userId: number,
  loc: {
    currentLocation: string;
    city: string;
    state?: string;
    country?: string;
    latitude?: number | null;
    longitude?: number | null;
    timezone?: string;
    syncHometownIfLinked?: boolean;
  }
) {
  const prev = await getOrCreateCompanionProfile(userId);
  clearWeatherCacheForLocation(prev.locationLat, prev.locationLon);
  if (typeof loc.latitude === 'number' && typeof loc.longitude === 'number') {
    clearWeatherCacheForLocation(loc.latitude, loc.longitude);
  }
  const nextCity = loc.city.trim().slice(0, 80);
  const nextCurrent = loc.currentLocation.trim().slice(0, 120) || nextCity;
  const updatedBio = updateBiographyLocation(
    prev.fictionalBiography,
    [prev.locationCity, prev.currentLocation, prev.hometown],
    nextCurrent || nextCity
  ).slice(0, 1200);

  const [updated] = await db
    .update(companionProfiles)
    .set({
      currentLocation: nextCurrent,
      locationCity: nextCity,
      locationState: (loc.state ?? '').trim().slice(0, 80),
      locationCountry: (loc.country ?? 'India').trim().slice(0, 80) || 'India',
      locationLat: typeof loc.latitude === 'number' && Number.isFinite(loc.latitude) ? loc.latitude : null,
      locationLon: typeof loc.longitude === 'number' && Number.isFinite(loc.longitude) ? loc.longitude : null,
      locationTimezone: (loc.timezone ?? 'Asia/Kolkata').trim().slice(0, 64) || 'Asia/Kolkata',
      fictionalBiography: updatedBio,
      locationUpdatedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(companionProfiles.id, prev.id), eq(companionProfiles.userId, userId)))
    .returning();
  return { previous: prev, updated };
}

export async function getCompanionFamilyProfiles(companionId: number, userId: number) {
  const rows = await db
    .select()
    .from(companionFamilyProfiles)
    .where(and(eq(companionFamilyProfiles.companionId, companionId), eq(companionFamilyProfiles.userId, userId)));
  return rows.map((r) => ({
    ...r,
    referenceUrl: r.referenceMediaId ? `/api/companion/gallery/${r.referenceMediaId}/file` : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function getCompanionFamilyProfilesRaw(companionId: number, userId: number) {
  return db
    .select()
    .from(companionFamilyProfiles)
    .where(and(eq(companionFamilyProfiles.companionId, companionId), eq(companionFamilyProfiles.userId, userId)));
}

export async function upsertFamilyMember(params: {
  userId: number;
  companionId: number;
  id?: number;
  relation: string;
  name: string;
  age?: number | null;
  description?: string;
  appearanceNotes?: string;
  referenceMediaId?: number | null;
}) {
  if (params.id) {
    const [updated] = await db
      .update(companionFamilyProfiles)
      .set({
        relation: params.relation.slice(0, 40),
        name: params.name.trim().slice(0, 80),
        age: typeof params.age === 'number' ? Math.max(1, Math.min(110, Math.round(params.age))) : null,
        description: (params.description || '').trim().slice(0, 600),
        appearanceNotes: (params.appearanceNotes || '').trim().slice(0, 600),
        ...(params.referenceMediaId !== undefined ? { referenceMediaId: params.referenceMediaId } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(companionFamilyProfiles.id, params.id),
          eq(companionFamilyProfiles.companionId, params.companionId),
          eq(companionFamilyProfiles.userId, params.userId)
        )
      )
      .returning();
    return updated;
  }

  const [created] = await db
    .insert(companionFamilyProfiles)
    .values({
      companionId: params.companionId,
      userId: params.userId,
      relation: params.relation.slice(0, 40),
      name: params.name.trim().slice(0, 80),
      age: typeof params.age === 'number' ? Math.max(1, Math.min(110, Math.round(params.age))) : null,
      description: (params.description || '').trim().slice(0, 600),
      appearanceNotes: (params.appearanceNotes || '').trim().slice(0, 600),
      referenceMediaId: params.referenceMediaId ?? null,
    })
    .returning();
  return created;
}

export async function deleteFamilyMember(userId: number, memberId: number) {
  const deleted = await db
    .delete(companionFamilyProfiles)
    .where(and(eq(companionFamilyProfiles.id, memberId), eq(companionFamilyProfiles.userId, userId)))
    .returning({ id: companionFamilyProfiles.id });
  return deleted.length > 0;
}

export async function getCompanionCharacterMemories(companionId: number, userId: number) {
  return db
    .select()
    .from(companionCharacterMemories)
    .where(
      and(eq(companionCharacterMemories.companionId, companionId), eq(companionCharacterMemories.userId, userId))
    )
    .orderBy(desc(companionCharacterMemories.updatedAt));
}

export async function getCompanionPreferences(companionId: number, userId: number) {
  return db
    .select()
    .from(companionPreferences)
    .where(and(eq(companionPreferences.companionId, companionId), eq(companionPreferences.userId, userId)));
}

export async function upsertCompanionPreferences(
  companionId: number,
  userId: number,
  entries: Record<string, string>
) {
  for (const [rawKey, rawVal] of Object.entries(entries)) {
    const key = rawKey.trim().slice(0, 64);
    const isLargeJsonKey =
      key === 'savedWorldsV1' ||
      key === 'dreamLifeStateV1' ||
      key === 'dreamLifeUndoV1' ||
      key === 'dreamWorldWardrobe' ||
      key.endsWith('V1');
    const maxLen = isLargeJsonKey ? 100000 : 1000;
    const value = String(rawVal ?? '').trim().slice(0, maxLen);
    if (!key) continue;

    const [existing] = await db
      .select({ id: companionPreferences.id })
      .from(companionPreferences)
      .where(
        and(
          eq(companionPreferences.companionId, companionId),
          eq(companionPreferences.userId, userId),
          eq(companionPreferences.preferenceKey, key)
        )
      )
      .limit(1);

    if (existing) {
      await db
        .update(companionPreferences)
        .set({ preferenceValue: value, updatedAt: new Date() })
        .where(eq(companionPreferences.id, existing.id));
    } else {
      await db.insert(companionPreferences).values({
        companionId,
        userId,
        preferenceKey: key,
        preferenceValue: value,
      });
    }
  }
  return getCompanionPreferences(companionId, userId);
}

export async function getCompanionAvatarHistory(companionId: number, userId: number) {
  return db
    .select({
      id: companionAvatarHistory.id,
      avatarUrl: companionAvatarHistory.avatarUrl,
      source: companionAvatarHistory.source,
      mimeType: companionAvatarHistory.mimeType,
      createdAt: companionAvatarHistory.createdAt,
    })
    .from(companionAvatarHistory)
    .where(and(eq(companionAvatarHistory.companionId, companionId), eq(companionAvatarHistory.userId, userId)))
    .orderBy(desc(companionAvatarHistory.createdAt))
    .limit(20);
}

export async function saveCompanionAvatarBytes(params: {
  userId: number;
  companionId: number;
  bytes: Buffer;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  source: 'upload' | 'generated';
}) {
  const ext = params.mimeType === 'image/png' ? '.png' : params.mimeType === 'image/webp' ? '.webp' : '.jpg';
  const storageKey = `${crypto.randomUUID()}${ext}`;
  const userDir = ensureUserAvatarDir(params.userId);
  await fs.mkdir(userDir, { recursive: true });
  const absPath = resolveSafeAvatarPath(params.userId, storageKey);
  await fs.writeFile(absPath, params.bytes);

  const [historyRow] = await db
    .insert(companionAvatarHistory)
    .values({
      companionId: params.companionId,
      userId: params.userId,
      avatarUrl: 'pending',
      source: params.source,
      mimeType: params.mimeType,
      storageKey,
    })
    .returning();

  const avatarUrl = `/api/companion/avatars/${historyRow.id}`;
  await db
    .update(companionAvatarHistory)
    .set({ avatarUrl })
    .where(eq(companionAvatarHistory.id, historyRow.id));

  await db
    .update(companionProfiles)
    .set({ avatarUrl, updatedAt: new Date() })
    .where(and(eq(companionProfiles.id, params.companionId), eq(companionProfiles.userId, params.userId)));

  return {
    id: historyRow.id,
    avatarUrl,
    source: params.source,
    mimeType: params.mimeType,
    createdAt: historyRow.createdAt,
  };
}

export async function generateCompanionAvatar(params: {
  userId: number;
  companionId: number;
  prompt: string;
}) {
  const imgResult = await generateRasterImage({
    prompt: `Authentic, unretouched photorealistic DSLR portrait photo of a natural adult subject, soft natural lighting, real skin texture, preserve original facial features and natural skin tone, no cartoon or anime styling, no unnecessary face beautification, airbrushing, or skin lightening, clean background: ${params.prompt}`,
    aspectRatio: '1:1',
  });
  if (!imgResult.ok || !imgResult.dataBase64) {
    return {
      ok: false as const,
      reason: imgResult.reason || 'not_configured',
      message: 'Image generation is currently unavailable.',
    };
  }
  const safeMime =
    imgResult.mimeType === 'image/jpeg' || imgResult.mimeType === 'image/webp'
      ? imgResult.mimeType
      : 'image/png';
  const saved = await saveCompanionAvatarBytes({
    userId: params.userId,
    companionId: params.companionId,
    bytes: Buffer.from(imgResult.dataBase64, 'base64'),
    mimeType: safeMime,
    source: 'generated',
  });
  return { ok: true as const, avatar: saved };
}

export async function deleteCompanionAvatar(userId: number, avatarId: number) {
  const [row] = await db
    .select()
    .from(companionAvatarHistory)
    .where(and(eq(companionAvatarHistory.id, avatarId), eq(companionAvatarHistory.userId, userId)))
    .limit(1);
  if (!row) return false;

  if (row.storageKey) {
    try {
      const absPath = resolveSafeAvatarPath(userId, row.storageKey);
      await fs.unlink(absPath);
    } catch {
      // ignore missing file
    }
  }

  await db
    .delete(companionAvatarHistory)
    .where(and(eq(companionAvatarHistory.id, avatarId), eq(companionAvatarHistory.userId, userId)));

  const [profile] = await db
    .select()
    .from(companionProfiles)
    .where(and(eq(companionProfiles.id, row.companionId), eq(companionProfiles.userId, userId)))
    .limit(1);
  if (profile && profile.avatarUrl === row.avatarUrl) {
    await db
      .update(companionProfiles)
      .set({ avatarUrl: 'preset:rose', updatedAt: new Date() })
      .where(eq(companionProfiles.id, profile.id));
  }
  return true;
}

export async function readCompanionAvatarFile(userId: number, avatarId: number) {
  const [row] = await db
    .select()
    .from(companionAvatarHistory)
    .where(and(eq(companionAvatarHistory.id, avatarId), eq(companionAvatarHistory.userId, userId)))
    .limit(1);
  if (!row || !row.storageKey) return null;

  const absPath = resolveSafeAvatarPath(userId, row.storageKey);
  try {
    const bytes = await fs.readFile(absPath);
    return { bytes, mimeType: row.mimeType || 'image/png' };
  } catch {
    return null;
  }
}

// ---------------- VEKTOR DREAM MULTI-COMPANION & CHARACTER DNA ----------------

export const VALID_CHARACTER_STYLES = new Set([
  'realistic',
  'anime',
  'cinematic',
  'traditional',
  '3d',
  'fantasy',
]);

export function buildCharacterDnaPrompt(
  profile: typeof companionProfiles.$inferSelect,
  options?: { hasReferencePhoto?: boolean }
): string {
  const safeAge = Math.max(18, profile.characterAge || 23);
  const useStrictRealism = Boolean(
    options?.hasReferencePhoto ||
      profile.characterStyle === 'realistic' ||
      profile.characterStyle === 'cinematic' ||
      profile.characterStyle === 'traditional' ||
      !profile.characterStyle
  );
  const styleDesc = useStrictRealism
    ? 'authentic unretouched photorealistic DSLR photograph, natural skin texture, natural lighting, real candid photography'
    : profile.characterStyle === 'anime'
      ? 'high-detail modern anime artwork'
      : profile.characterStyle === '3d'
        ? 'polished stylized 3D CGI character render'
        : 'elegant painterly fantasy character portrait';

  return [
    `${profile.companionName}, ${safeAge}-year-old adult ${profile.gender.toLowerCase()}`,
    options?.hasReferencePhoto
      ? 'EXACT APPEARANCE REFERENCE: Using the uploaded reference photo with the pictured person’s permission, faithfully preserve her exact original facial features, face shape, eyes, nose, lips, eyebrows, natural skin tone, and unretouched natural appearance'
      : `body type: ${(profile.bodyType || 'natural').replace(/_/g, ' ')}, skin tone: ${(profile.skinTone || 'natural warm medium').replace(/_/g, ' ')}, eyes: ${(profile.eyeColor || 'dark brown').replace(/_/g, ' ')}, hairstyle: ${(profile.hairstyle || 'long wavy dark').replace(/_/g, ' ')}`,
    `signature style: ${(profile.defaultOutfit || 'stylish casual attire').replace(/_/g, ' ')}`,
    profile.appearanceDescription
      ? `details: ${syncAgeInAppearanceDescription(profile.appearanceDescription, safeAge)}`
      : '',
    `visual style: ${styleDesc}`,
    useStrictRealism
      ? 'STRICT REALISM: Do NOT use cartoon styling, anime, CGI, painting, illustration, airbrushing, skin smoothing, skin lightening, face reshaping, or unnecessary face beautification.'
      : 'consistent facial identity, natural expression.',
  ]
    .filter(Boolean)
    .join(', ');
}

export async function listUserCompanions(userId: number) {
  return db
    .select()
    .from(companionProfiles)
    .where(eq(companionProfiles.userId, userId))
    .orderBy(desc(companionProfiles.isActive), desc(companionProfiles.updatedAt));
}

export async function createCompanionProfile(
  userId: number,
  input: {
    companionName: string;
    characterAge: number;
    gender: string;
    birthday?: string;
    hometown?: string;
    nicknamePreference?: string;
    hobbies?: string;
    relationshipStage?: string;
    personalityType?: string;
    characterStyle?: string;
    bodyType?: string;
    skinTone?: string;
    eyeColor?: string;
    hairstyle?: string;
    defaultOutfit?: string;
    appearanceDescription?: string;
    fictionalBiography?: string;
    favoriteThings?: string;
    preferredLanguage?: string;
    voiceId?: string;
    avatarUrl?: string;
    customInstructions?: string;
  }
) {
  const cleanName = input.companionName.trim().slice(0, 60);
  if (!cleanName) {
    throw new Error('Companion name is required.');
  }
  const safeAge = Math.min(100, Math.max(18, Math.round(Number(input.characterAge) || 18)));
  const safePersonality =
    input.personalityType && VALID_PERSONALITY_IDS.has(input.personalityType)
      ? input.personalityType
      : 'custom';
  const safeStyle =
    input.characterStyle && VALID_CHARACTER_STYLES.has(input.characterStyle)
      ? input.characterStyle
      : 'realistic';
  const safeAvatar =
    input.avatarUrl && (VALID_AVATAR_PRESETS.has(input.avatarUrl) || input.avatarUrl.startsWith('/api/companion/avatar/'))
      ? input.avatarUrl
      : '';
  const city = (input.hometown || '').trim().slice(0, 80);
  const gender = (input.gender || '').trim().slice(0, 30);

  await db
    .update(companionProfiles)
    .set({ isActive: false, updatedAt: new Date() })
    .where(and(eq(companionProfiles.userId, userId), eq(companionProfiles.isActive, true)));

  const [created] = await db
    .insert(companionProfiles)
    .values({
      userId,
      companionName: cleanName,
      characterAge: safeAge,
      gender,
      birthday: (input.birthday || '').trim().slice(0, 60),
      hometown: city,
      currentLocation: city,
      locationCity: city,
      locationState: '',
      locationCountry: '',
      locationTimezone: 'UTC',
      familyBackground: '',
      fictionalBiography: (input.fictionalBiography || '').trim().slice(0, 1200),
      hobbies: (input.hobbies || '').trim().slice(0, 400),
      favoriteThings: (input.favoriteThings || '').trim().slice(0, 500),
      nicknamePreference: (input.nicknamePreference || '').trim().slice(0, 200),
      appearanceDescription: (input.appearanceDescription || '').trim().slice(0, 1000),
      characterStyle: safeStyle,
      bodyType: (input.bodyType || '').trim().slice(0, 60),
      skinTone: (input.skinTone || '').trim().slice(0, 60),
      eyeColor: (input.eyeColor || '').trim().slice(0, 60),
      hairstyle: (input.hairstyle || '').trim().slice(0, 100),
      defaultOutfit: (input.defaultOutfit || '').trim().slice(0, 120),
      personalityType: safePersonality,
      relationshipStage: (input.relationshipStage || '').trim().slice(0, 60),
      relationshipScore: 0,
      avatarUrl: safeAvatar,
      preferredLanguage: (input.preferredLanguage || 'en').trim().slice(0, 20),
      voiceId: (input.voiceId || 'Kore').trim().slice(0, 30),
      customInstructions: (input.customInstructions || '').trim().slice(0, 2000),
      memoryEnabled: true,
      autoPlayVoice: false,
      matureModeEnabled: false,
      ageVerified: false,
      galleryPrivate: true,
      isActive: true,
    })
    .returning();

  if (safeAvatar) {
    await db.insert(companionAvatarHistory).values({
      companionId: created.id,
      userId,
      avatarUrl: safeAvatar,
      source: safeAvatar.startsWith('preset:') ? 'preset' : 'upload',
    });
  }

  return created;
}

export async function activateCompanionProfile(userId: number, companionId: number) {
  const [target] = await db
    .select()
    .from(companionProfiles)
    .where(and(eq(companionProfiles.id, companionId), eq(companionProfiles.userId, userId)))
    .limit(1);
  if (!target) return null;

  await db
    .update(companionProfiles)
    .set({ isActive: false })
    .where(and(eq(companionProfiles.userId, userId), eq(companionProfiles.isActive, true)));

  const [activated] = await db
    .update(companionProfiles)
    .set({ isActive: true, updatedAt: new Date() })
    .where(and(eq(companionProfiles.id, companionId), eq(companionProfiles.userId, userId)))
    .returning();

  return activated;
}

export async function deleteCompanionProfile(userId: number, companionId: number): Promise<boolean> {
  const all = await listUserCompanions(userId);
  const target = all.find((c) => c.id === companionId);
  if (!target) return false;

  await db
    .delete(companionProfiles)
    .where(and(eq(companionProfiles.id, companionId), eq(companionProfiles.userId, userId)));

  if (target.isActive) {
    const next = all.find((c) => c.id !== companionId);
    if (next) {
      await db
        .update(companionProfiles)
        .set({ isActive: true, updatedAt: new Date() })
        .where(and(eq(companionProfiles.id, next.id), eq(companionProfiles.userId, userId)));
    }
  }
  return true;
}

export async function advanceRelationshipProgress(userId: number, companionId: number) {
  const [profile] = await db
    .select()
    .from(companionProfiles)
    .where(and(eq(companionProfiles.id, companionId), eq(companionProfiles.userId, userId)))
    .limit(1);
  if (!profile) return null;

  const nextScore = Math.min(100, (profile.relationshipScore ?? 10) + 2);
  const currentStage = (profile.relationshipStage || 'close_friend').toLowerCase();

  // Never downgrade or overwrite confirmed / manually selected relationship stages
  const lockedStages = new Set([
    'married',
    'engaged',
    'dating',
    'friend',
    'devoted_partner',
    'romantic_partner',
  ]);
  let nextStage = currentStage;
  if (!lockedStages.has(currentStage)) {
    if (nextScore >= 80) nextStage = 'devoted_partner';
    else if (nextScore >= 55) nextStage = 'romantic_partner';
    else if (nextScore >= 30) nextStage = 'close_friend';
    else if (nextScore >= 15) nextStage = 'friend';
  }

  const [updated] = await db
    .update(companionProfiles)
    .set({ relationshipScore: nextScore, relationshipStage: nextStage, updatedAt: new Date() })
    .where(and(eq(companionProfiles.id, companionId), eq(companionProfiles.userId, userId)))
    .returning();
  return updated;
}

// ---------------- VEKTOR DREAM WORLD STATE (reuses companion_preferences) ----------------

export interface DreamWorldState {
  homeSetting: string;
  activeOutfit: string;
  wardrobeItems: string[];
  vehicle: string;
  currentScene: string;
  currentDateScenario: string;
  storyArcNote: string;
}

export function parseDreamWorldState(prefs: Record<string, string>): DreamWorldState {
  let wardrobeItems: string[] = [];
  if (prefs.dreamWorldWardrobe) {
    try {
      const parsed = JSON.parse(prefs.dreamWorldWardrobe);
      if (Array.isArray(parsed)) {
        wardrobeItems = parsed
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim().slice(0, 80))
          .slice(0, 12);
      }
    } catch {
      wardrobeItems = prefs.dreamWorldWardrobe
        .split(',')
        .map((s) => s.trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, 12);
    }
  }
  return {
    homeSetting: (prefs.dreamWorldHome || '').trim().slice(0, 200),
    activeOutfit: (prefs.dreamWorldOutfit || '').trim().slice(0, 160),
    wardrobeItems,
    vehicle: (prefs.dreamWorldVehicle || '').trim().slice(0, 120),
    currentScene: (prefs.dreamWorldScene || '').trim().slice(0, 200),
    currentDateScenario: (prefs.dreamWorldDate || '').trim().slice(0, 200),
    storyArcNote: (prefs.dreamWorldStory || '').trim().slice(0, 400),
  };
}

export function buildDreamWorldPromptBlock(world: DreamWorldState): string {
  const lines: string[] = [];
  if (world.homeSetting) lines.push(`- Fictional home: ${world.homeSetting}`);
  if (world.activeOutfit) lines.push(`- Current outfit: ${world.activeOutfit}`);
  if (world.wardrobeItems.length > 0) lines.push(`- Wardrobe items: ${world.wardrobeItems.join(', ')}`);
  if (world.vehicle) lines.push(`- Preferred vehicle / ride: ${world.vehicle}`);
  if (world.currentScene) lines.push(`- Current setting / spot: ${world.currentScene}`);
  if (world.currentDateScenario) lines.push(`- Active date / scenario: ${world.currentDateScenario}`);
  if (world.storyArcNote) lines.push(`- Ongoing story note: ${world.storyArcNote}`);
  if (lines.length === 0) return '';
  return `DREAM WORLD STATE (weave in naturally ONLY when relevant — do not recite like a list):\n${lines.join('\n')}`;
}

export async function saveDreamWorldState(
  companionId: number,
  userId: number,
  patch: Partial<DreamWorldState>
): Promise<DreamWorldState> {
  const entries: Record<string, string> = {};
  if (patch.homeSetting !== undefined) entries.dreamWorldHome = patch.homeSetting.trim().slice(0, 200);
  if (patch.activeOutfit !== undefined) entries.dreamWorldOutfit = patch.activeOutfit.trim().slice(0, 160);
  if (patch.wardrobeItems !== undefined) {
    const clean = patch.wardrobeItems
      .map((s) => s.trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 12);
    entries.dreamWorldWardrobe = JSON.stringify(clean);
  }
  if (patch.vehicle !== undefined) entries.dreamWorldVehicle = patch.vehicle.trim().slice(0, 120);
  if (patch.currentScene !== undefined) entries.dreamWorldScene = patch.currentScene.trim().slice(0, 200);
  if (patch.currentDateScenario !== undefined) entries.dreamWorldDate = patch.currentDateScenario.trim().slice(0, 200);
  if (patch.storyArcNote !== undefined) entries.dreamWorldStory = patch.storyArcNote.trim().slice(0, 400);

  const rows =
    Object.keys(entries).length > 0
      ? await upsertCompanionPreferences(companionId, userId, entries)
      : await getCompanionPreferences(companionId, userId);

  const prefsMap: Record<string, string> = {};
  for (const r of rows) prefsMap[r.preferenceKey] = r.preferenceValue;
  return parseDreamWorldState(prefsMap);
}

