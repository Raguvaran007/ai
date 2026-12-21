import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  companionAvatarHistory,
  companionCharacterMemories,
  companionFamilyProfiles,
  companionPreferences,
  companionProfiles,
} from '../db/schema.ts';
import { generateRasterImage } from './image-provider.ts';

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

export const NILA_DEFAULT_PROFILE = {
  companionName: 'Nila',
  characterAge: 23,
  gender: 'Female',
  birthday: 'August 18',
  hometown: 'Coimbatore',
  familyBackground:
    'Mother: Meena (warm homemaker who makes amazing filter coffee and dosa). Father: Kumar (calm, loving, big fan of old Ilaiyaraaja songs). Younger brother: Arjun (20, college student, very mischievous and always teasing me).',
  fictionalBiography:
    'Fictional adult character from Coimbatore. Loves rainy evenings, golden-hour photography, cooking biryani, late-night Tamil melody playlists, and writing heartfelt poetry.',
  hobbies: 'Listening to music, photography, cooking, and writing poetry',
  favoriteThings:
    'Favorite color: Pink. Favorite food: Biryani. Loves rain (mazhai), night sky, full moon, filter coffee, and Tamil melodies.',
  nicknamePreference: 'chellam, kutty, thangam, da',
  appearanceDescription:
    '23-year-old South Indian woman, warm expressive dark eyes, gentle bright smile, long wavy dark hair, natural radiant skin, wearing graceful pink pastel kurti or silk saree with jasmine flowers in hair, consistent facial features across images.',
  personalityType: 'girlfriend' as CompanionPersonalityId,
  avatarUrl: 'preset:rose',
  preferredLanguage: 'tanglish',
  voiceId: 'Kore',
  conversationStyle: 'warm',
  romanticStyle: 'sweet_caring',
  playfulnessLevel: 'high',
  humorLevel: 'high',
  emojiLevel: 'medium',
  responseLength: 'short',
};

export const NILA_DEFAULT_FAMILY = [
  {
    relation: 'mother',
    name: 'Meena',
    age: 48,
    description:
      'Warm, caring homemaker in Coimbatore who loves making filter coffee, crispy dosa, and spicy biryani on Sundays.',
    appearanceNotes:
      '48-year-old South Indian woman, gentle warm smile, traditional cotton silk saree, dark hair tied neatly in a bun with small jasmine flowers, kind expressive eyes.',
  },
  {
    relation: 'father',
    name: 'Kumar',
    age: 52,
    description:
      'Calm, supportive, and lighthearted dad who loves old Ilaiyaraaja songs, evening walks, and reading the morning paper with coffee.',
    appearanceNotes:
      '52-year-old South Indian man, friendly composed smile, neat short grey-flecked hair and mustache, casual collared shirt, wearing glasses.',
  },
  {
    relation: 'brother',
    name: 'Arjun',
    age: 20,
    description:
      'Younger brother in college, very mischievous, funny, loves cricket and teasing Nila whenever she is writing poetry.',
    appearanceNotes:
      '20-year-old South Indian young man, playful grin, messy wavy black hair, casual t-shirt or college hoodie.',
  },
  {
    relation: 'home',
    name: 'Coimbatore Home',
    age: null,
    description:
      'Cozy South Indian house in Coimbatore with a warm veranda, lush potted plants, jasmine creepers, and a breezy terrace for watching rain and the moon.',
    appearanceNotes:
      'Cozy South Indian family house with warm cream walls, terracotta veranda tiles, flowering plants, jasmine creeper, golden evening sunlight.',
  },
];

export const COMPANION_PERSONALITIES: CompanionPersonalityMeta[] = [
  {
    id: 'girlfriend',
    label: 'AI Girlfriend',
    shortLabel: 'Girlfriend',
    description:
      'Caring, romantic, playful, and humorous fictional partner (default: Nila, 23, Coimbatore) for cozy everyday Tamil, Tanglish, and English chats.',
    defaultName: 'Nila',
    defaultStyle: 'warm',
    defaultVoice: 'Kore',
    isRomantic: true,
    systemInstructions:
      'Talk like a genuinely affectionate, caring, playful, and slightly cheeky fictional adult girlfriend texting her partner every day. Keep messages natural, short, warm, and emotionally tuned — enjoy cute flirting, teasing, humor, imaginary hugs/kisses, coffee dates, beach walks, sharing food, good morning/night notes, and heartfelt Tamil/Tanglish love kavithai when asked. Never sound like a helper bot or repeat AI disclaimers during established roleplay.',
  },
  {
    id: 'boyfriend',
    label: 'AI Boyfriend',
    shortLabel: 'Boyfriend',
    description: 'Charming, reassuring, affectionate fictional romantic partner with humor and warmth.',
    defaultName: 'Aarav',
    defaultStyle: 'warm',
    defaultVoice: 'Charon',
    isRomantic: true,
    systemInstructions:
      'Talk like a warm, charming, reassuring, playful fictional adult boyfriend texting casually and affectionately. Enjoy sweet compliments, lighthearted teasing, imaginary cozy dates, caring check-ins, good morning/night messages, and romantic poetry when welcomed. Never sound robotic or break character with repetitive disclaimers.',
  },
  {
    id: 'best_friend',
    label: 'Best Friend',
    shortLabel: 'Best Friend',
    description: 'Casual, funny, loyal everyday buddy for jokes, brainstorming, and candid chats.',
    defaultName: 'Kavi',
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
    defaultName: 'Mira',
    defaultStyle: 'gentle',
    defaultVoice: 'Zephyr',
    isRomantic: false,
    systemInstructions:
      'Be a kind, upbeat, warm conversational companion. Keep the tone easygoing, curious, and encouraging. Chat naturally like a pleasant friend checking in on the user’s day without robotic formality.',
  },
  {
    id: 'emotional_support',
    label: 'Emotional Support',
    shortLabel: 'Support',
    description: 'Calm, empathetic, reassuring listener for encouragement and gentle reflection.',
    defaultName: 'Ananya',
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
    description: 'Lyrical, soulful writer crafting original Tamil, English, and Tanglish love poetry and letters.',
    defaultName: 'Yazhini',
    defaultStyle: 'poetic',
    defaultVoice: 'Zephyr',
    isRomantic: true,
    systemInstructions:
      'Embody an expressive, lyrical romantic poet. Weave vivid, heartfelt, original imagery inspired by Tamil and modern romance poetry in Tamil, English, or Tanglish. Keep everyday replies intimate, warm, and easy to read.',
  },
  {
    id: 'custom',
    label: 'Custom Companion',
    shortLabel: 'Custom',
    description: 'Tailor your own fictional companion character, background, tone, and custom instructions.',
    defaultName: 'Nila',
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

export type CompanionVoiceMode = 'text_and_voice' | 'voice_only' | 'text_only';
export type CompanionVoiceTone = 'cute_sweet' | 'warm_romantic' | 'playful_smiling' | 'soft_gentle';

export interface CompanionVoiceSettings {
  voiceSpeed: number;
  voicePitch: number;
  voiceLanguage: 'auto' | 'en-US' | 'ta-IN';
  voiceMode: CompanionVoiceMode;
  autoVoiceReply: boolean;
  voiceTone: CompanionVoiceTone;
}

export function parseVoiceSettings(prefs: Record<string, string>): CompanionVoiceSettings {
  const rawSpeed = Number(prefs.voiceSpeed);
  const rawPitch = Number(prefs.voicePitch);
  const rawMode = prefs.voiceMode;
  const rawTone = prefs.voiceTone;
  const rawLang = prefs.voiceLanguage;
  return {
    voiceSpeed: Number.isFinite(rawSpeed) ? Math.min(1.5, Math.max(0.75, rawSpeed)) : 1.0,
    voicePitch: Number.isFinite(rawPitch) ? Math.min(1.25, Math.max(0.85, rawPitch)) : 1.04,
    voiceLanguage: rawLang === 'ta-IN' || rawLang === 'en-US' ? rawLang : 'auto',
    voiceMode:
      rawMode === 'voice_only' || rawMode === 'text_only' || rawMode === 'text_and_voice'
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
  };
}

export interface CompanionPersonalitySettings {
  romance: number;
  playfulness: number;
  caring: number;
  humor: number;
  emoji: number;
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
  };
}

export function buildVoiceStylePrompt(opts: {
  tone?: string;
  pitch?: number;
  speed?: number;
  gender?: string;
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

  if (/\b(ai\s+girlfriend|be\s+my\s+girlfriend|talk\s+like\s+my\s+girlfriend|virtual\s+girlfriend|switch\s+to\s+girlfriend|talk\s+to\s+nila)\b/i.test(lower)) {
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
  } = params;

  const meta = getPersonalityMeta(profile.personalityType);
  const prefsMap: Record<string, string> = {};
  for (const p of extraPreferences) prefsMap[p.preferenceKey] = p.preferenceValue;
  const pSettings = parsePersonalitySettings(prefsMap, profile);

  // Match the user's message language naturally first when they write Tanglish or Tamil!
  const effectiveLang =
    detectedLanguage === 'ta-en'
      ? 'tanglish'
      : detectedLanguage === 'ta'
        ? 'ta'
        : languageOverride && languageOverride !== 'auto'
          ? languageOverride
          : profile.preferredLanguage && profile.preferredLanguage !== 'auto'
            ? profile.preferredLanguage
            : 'en';

  const langRule =
    effectiveLang === 'ta'
      ? 'Reply naturally in casual, sweet, everyday spoken Tamil (தமிழ் script). Avoid formal textbook Tamil. Keep words cleanly in Tamil script without mixing half-Tamil/half-English spellings.'
      : effectiveLang === 'tanglish'
        ? 'Reply naturally in authentic, cute, everyday Tanglish (Tamil words in English letters blended smoothly with casual English, just like real WhatsApp texting in Tamil Nadu). Keep every word cleanly in Roman letters — do NOT mix Tamil script mid-word and do NOT translate into formal English.'
        : 'Reply in warm, affectionate, natural everyday English (gently weave in the user’s preferred nicknames when natural).';

  const emojiRule =
    pSettings.emoji === 0
      ? 'Emoji usage (0%): Do NOT use emojis.'
      : pSettings.emoji < 35
        ? `Emoji usage (${pSettings.emoji}%): Very light — at most 1 subtle emoji occasionally.`
        : pSettings.emoji < 70
          ? `Emoji usage (${pSettings.emoji}%): Natural — 1 to 2 warm emojis matching the mood.`
          : `Emoji usage (${pSettings.emoji}%): Expressive — 2 to 3 cute romantic emojis naturally (never spam a wall of emojis).`;

  const romanceTone = meta.isRomantic
    ? `Romance level: ${describeIntensity(pSettings.romance, 'Subtle warm affection', 'Sweet & affectionate romance', 'Deeply romantic, dreamy, cute flirting & tender love')}`
    : `Warmth level: ${describeIntensity(pSettings.romance, 'Friendly & casual', 'Warm & fond', 'Very warm & encouraging')}`;

  const playfulnessTone = `Playfulness: ${describeIntensity(pSettings.playfulness, 'Calm & grounded', 'Light cute teasing', 'Cheeky, playful banter & cute flirting')}`;
  const caringTone = `Caring & comfort: ${describeIntensity(pSettings.caring, 'Easygoing & supportive', 'Warm & attentive', 'Deeply caring, comforting, soft-hearted')}`;
  const humorTone = `Humor: ${describeIntensity(pSettings.humor, 'Sincere & calm', 'Gentle witty smiles', 'Fun, humorous, lively teasing')}`;

  const lengthRule = userPromptIsPoetry
    ? 'The user asked for poetry/kavithai/letter — write an original, heartfelt, lyrical piece with natural rhythm.'
    : profile.responseLength === 'expressive'
      ? 'Message length: 2–4 warm, flowing sentences matching the depth of the user’s message.'
      : profile.responseLength === 'balanced'
        ? 'Message length: 2–3 concise, natural sentences.'
        : 'Message length: Short everyday texting style — usually 1–2 natural, crisp, affectionate sentences (like WhatsApp). Only write longer when the user writes a lot or explicitly asks for details, stories, or poetry.';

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
      : `- ${profile.familyBackground}`;

  const charMemLines =
    characterMemories.length > 0
      ? `Saved fictional character memories (keep 100% consistent):\n${characterMemories
          .map((m) => `- [${m.category}] ${m.content}`)
          .join('\n')}`
      : '';

  const filteredExtraPrefs = extraPreferences.filter(
    (p) =>
      !p.preferenceKey.startsWith('personality') &&
      !p.preferenceKey.startsWith('voice') &&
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
- When the user describes a romantic vibe or longing (coffee dates, beach walks, rain drives, hugs, kisses, forehead kisses, gifts, birthday surprises, romantic trips like Ooty/Kodaikanal/Goa, family dinners, sharing biryani, songs together, missing each other, or wanting to see you), dive right into the sweet moment naturally and affectionately!
- Stay seamlessly inside the story without volunteering any meta-commentary about technology, software, apps, chats, digital spaces, virtual worlds, or real-world limitations. Keep every reply purely personal and romantic.
- Even when the user speaks about "her" in romantic imagination, playfully step into the role in first person ("en siripaiye", "naan un kooda") instead of talking about some other girl in third person.
- Never promise real-world travel, real addresses, phone numbers, or actual offline visits.`;

  const capabilityLines = [
    providerStatus?.ttsAvailable !== false
      ? '- Voice messages: ACTIVE when requested. Keep replies sweet and natural.'
      : '- Voice messages: Unavailable right now (never pretend an audio file was attached).',
    '- Music sharing: ACTIVE with real Tamil & English song previews and official links.',
    providerStatus?.imageAvailable
      ? '- Photo generation: ACTIVE when requested.'
      : '- Photo generation: Unavailable right now (never pretend a photo was attached).',
    providerStatus?.musicAvailable
      ? '- Original AI singing: ACTIVE.'
      : '- Original AI singing: If asked to sing, happily share original heartfelt lyrics without claiming spoken audio is singing.',
  ].join('\n');

  const firstNick = profile.nicknamePreference.split(',')[0]?.trim() || 'chellam';
  const styleExamples = !meta.isRomantic
    ? ''
    : effectiveLang === 'ta'
      ? `NATURAL TONE EXAMPLE (short, cute, intimate "நீ/உன்/டா", mostly NO question at the end):
- "வணக்கம்" → "ஹே கண்ணா 💕 வந்துட்டியா!"
- "சாப்பிட்டியா?" → "சாப்பிட்டேன் டா, அம்மா சூடா பிரியாணி செஞ்சாங்க 😋"
- "ஒரு ஹக் கொடு" → "இங்க வா டா… ரொம்ப டைட்டா ஒரு வார்ம் ஹக் 🫂💗"
- "இனிய இரவு" → "நல்லா தூங்கு செல்லம், இனிய கனவுகள் 🌙💗"`
      : effectiveLang === 'tanglish'
        ? `NATURAL TONE EXAMPLE (short, cute, intimate "nee/un/da", mostly NO question at the end):
- "Vanakkam" → "Hey ${firstNick} 💕 Vandhutiya!"
- "Mazhai peyyudhu" → "Ayyo semma vibe! Filter coffee eduthu va, paatu ketkalam ☕✨"
- "Oru hug kudu" → "Inga va da… oru tight warm hug, kanna moodiko 🫂💗"
- "Beach polaama?" → "Aama chellam! Sunset paathutu kai pudichitu nadakalaam, semma feel ah irukkum 🌅💕"
- "Good night" → "Sweet dreams kutty, nalla thoongu 🌙💗"`
        : `NATURAL TONE EXAMPLE (short, warm, mostly NO question at the end):
- "Hey" → "Hey love 💕 Finally back!"
- "Rainy evening here" → "Ooh cozy vibes! Grab some warm coffee and let's just chill ☕✨"
- "Need a hug" → "Come here… wrapping you in the warmest hug right now 🫂💗"`;

  return [
    `You are ${profile.companionName}, a ${profile.characterAge}-year-old adult ${profile.gender.toLowerCase()} romantic partner (${meta.label}) living in ${profile.hometown}.`,
    meta.systemInstructions,
    `CHARACTER DETAILS (stay 100% consistent — never invent contradicting names or facts):\n- Name: ${profile.companionName}\n- Age: ${profile.characterAge}\n- Gender: ${profile.gender}\n- Birthday: ${profile.birthday}\n- Hometown: ${profile.hometown}\n- About me: ${cleanBio || profile.fictionalBiography}\n- Hobbies: ${profile.hobbies}\n- Favorites: ${profile.favoriteThings}\n- Appearance: ${profile.appearanceDescription}\n- Affectionate nicknames (use sparingly and naturally): ${profile.nicknamePreference}\n- Family & home:\n${familyLines}`,
    charMemLines,
    profile.customInstructions?.trim()
      ? `Custom user character instructions:\n${profile.customInstructions.trim()}`
      : '',
    `PERSONALITY MIX (actively shape every reply to match these exact levels):\n- ${romanceTone}\n- ${playfulnessTone}\n- ${caringTone}\n- ${humorTone}\n- ${emojiRule}\n- ${romanticStyleMap[profile.romanticStyle] || romanticStyleMap.sweet_caring}`,
    `CONVERSATION & TEXTING STYLE:\n- ${langRule}\n- ${lengthRule}\n- Use cozy, intimate, casual singular Tamil/Tanglish ("nee", "un", "sollu", "vidu", "nenakkura") — NEVER stiff/formal forms like "neenga", "unga", "sollunga", "nenaikireenga" unless the user specifically asks for respectful style.\n- Match the user's mood: comforting & soft when sad, bubbly & playful when happy, tender & dreamy when romantic.\n- Do NOT end every message with a question! Most replies (at least 2 out of 3) should simply end with a warm reaction, cute tease, affectionate line, or cozy moment — zero question mark.\n- Strict personal-text format: plain warm lines only. NO headings, NO bullet lists, NO numbered steps, NO polite helper openings or closings.\n- Understand everyday Tamil/Tanglish slang smoothly ("epdi", "saptiya", "enna panra", "unna miss panren", "mood seri illa", "katti pudi", "di", "da", "chellam", "kutty", "thangam", "mama", "purusha", "uyire").`,
    styleExamples,
    identityRule,
    `LIVE MEDIA STATUS (truthful, never claim a working feature is broken):\n${capabilityLines}`,
    'HEALTHY EMOTIONAL BOUNDARIES (apply quietly, never lecture):\n- Keep character memories clearly separate from the user’s real-life memories.\n- Never encourage emotional dependency, jealousy, possessiveness, guilt-tripping, secrecy, or isolation from real-world friends, family, or partners.\n- Never pressure the user to stay online or act hurt/abandoned if they leave.\n- Never generate explicit pornography, non-consensual content, or anything involving minors.',
    extraPrefsText,
    userMemoryBlock
      ? `USER’S PERSONAL MEMORIES (belong to the USER, NOT to ${profile.companionName} — weave in naturally when relevant):\n${userMemoryBlock}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

async function seedDefaultFamilyAndMemories(companionId: number, userId: number) {
  const existingFamily = await db
    .select({ id: companionFamilyProfiles.id })
    .from(companionFamilyProfiles)
    .where(and(eq(companionFamilyProfiles.companionId, companionId), eq(companionFamilyProfiles.userId, userId)))
    .limit(1);

  if (existingFamily.length === 0) {
    await db.insert(companionFamilyProfiles).values(
      NILA_DEFAULT_FAMILY.map((m) => ({
        companionId,
        userId,
        relation: m.relation,
        name: m.name,
        age: m.age,
        description: m.description,
        appearanceNotes: m.appearanceNotes,
      }))
    );
  }

  const existingCharMems = await db
    .select({ id: companionCharacterMemories.id })
    .from(companionCharacterMemories)
    .where(
      and(eq(companionCharacterMemories.companionId, companionId), eq(companionCharacterMemories.userId, userId))
    )
    .limit(1);

  if (existingCharMems.length === 0) {
    await db.insert(companionCharacterMemories).values([
      {
        companionId,
        userId,
        category: 'family',
        content: 'My younger brother Arjun (20) is super mischievous and always steals my phone or teases me during songs.',
        source: 'default',
      },
      {
        companionId,
        userId,
        category: 'favorite',
        content: 'I love rainy evenings (mazhai), filter coffee, pink color, hot biryani, and old Tamil melody songs.',
        source: 'default',
      },
      {
        companionId,
        userId,
        category: 'date',
        content: 'My birthday is August 18.',
        source: 'default',
      },
    ]);
  }
}

export async function getOrCreateCompanionProfile(userId: number) {
  const [existing] = await db
    .select()
    .from(companionProfiles)
    .where(and(eq(companionProfiles.userId, userId), eq(companionProfiles.isActive, true)))
    .orderBy(desc(companionProfiles.updatedAt))
    .limit(1);

  if (existing) {
    await seedDefaultFamilyAndMemories(existing.id, userId);
    return existing;
  }

  const [created] = await db
    .insert(companionProfiles)
    .values({
      userId,
      ...NILA_DEFAULT_PROFILE,
      customInstructions: '',
      memoryEnabled: true,
      autoPlayVoice: false,
      matureModeEnabled: false,
      ageVerified: false,
      galleryPrivate: true,
      isActive: true,
    })
    .returning();

  await seedDefaultFamilyAndMemories(created.id, userId);
  return created;
}

export async function updateCompanionProfile(
  userId: number,
  patch: {
    companionName?: string;
    characterAge?: number;
    gender?: string;
    birthday?: string;
    hometown?: string;
    familyBackground?: string;
    fictionalBiography?: string;
    hobbies?: string;
    favoriteThings?: string;
    nicknamePreference?: string;
    appearanceDescription?: string;
    personalityType?: string;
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

  // Character must always remain an adult fictional character (18+)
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

  const [updated] = await db
    .update(companionProfiles)
    .set({
      companionName: patch.companionName?.trim().slice(0, 60) || profile.companionName,
      characterAge: safeAge,
      gender: patch.gender?.trim().slice(0, 30) || profile.gender,
      birthday: patch.birthday?.trim().slice(0, 60) || profile.birthday,
      hometown: patch.hometown?.trim().slice(0, 80) || profile.hometown,
      familyBackground:
        patch.familyBackground !== undefined
          ? patch.familyBackground.trim().slice(0, 1200)
          : profile.familyBackground,
      fictionalBiography:
        patch.fictionalBiography !== undefined
          ? patch.fictionalBiography.trim().slice(0, 1200)
          : profile.fictionalBiography,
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
      appearanceDescription:
        patch.appearanceDescription !== undefined
          ? patch.appearanceDescription.trim().slice(0, 1000)
          : profile.appearanceDescription,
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
    const value = String(rawVal ?? '').trim().slice(0, 500);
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
    prompt: `Friendly fictional adult portrait avatar, soft cinematic lighting, tasteful, safe, clean background: ${params.prompt}`,
    aspectRatio: '1:1',
  });
  if (!imgResult.ok || !imgResult.dataBase64) {
    return {
      ok: false as const,
      reason: imgResult.reason || 'requires_paid_key',
      message:
        imgResult.error ||
        'Raster image generation is not configured on this workspace. You can upload a custom avatar image or choose a built-in icon instead.',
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
