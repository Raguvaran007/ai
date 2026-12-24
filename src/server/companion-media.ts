import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { and, desc, eq, ilike, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { companionFamilyProfiles, companionGallery, companionProfiles } from '../db/schema.ts';
import {
  buildCharacterDnaPrompt,
  buildVoiceStylePrompt,
  getCompanionPreferences,
  parseDreamWorldState,
} from './companion.ts';
import { editRasterImage, generateRasterImage } from './image-provider.ts';
import { buildGlamourImageSafetyFraming, resolveEffectiveMaturePolicy } from './mature-policy.ts';
import { validatePublicUrl } from './security.ts';
import { synthesizeSpeech } from './tts-provider.ts';

export type CompanionGalleryCategory =
  | 'her_photos'
  | 'romantic'
  | 'glamour'
  | 'mature_romantic'
  | 'family_photos'
  | 'nature'
  | 'shared_images'
  | 'voice_messages'
  | 'songs'
  | 'shared_songs'
  | 'original_songs'
  | 'favorite_songs'
  | 'recently_played';

export const COMPANION_GALLERY_CATEGORIES: Array<{
  id: CompanionGalleryCategory;
  label: string;
  mediaType: 'image' | 'audio' | 'mixed';
}> = [
  { id: 'her_photos', label: 'Her Photos', mediaType: 'image' },
  { id: 'romantic', label: 'Romantic', mediaType: 'image' },
  { id: 'glamour', label: 'Glamour', mediaType: 'image' },
  { id: 'mature_romantic', label: 'Mature Romantic', mediaType: 'image' },
  { id: 'family_photos', label: 'Family Photos', mediaType: 'image' },
  { id: 'nature', label: 'Nature', mediaType: 'image' },
  { id: 'shared_images', label: 'Shared Images', mediaType: 'image' },
  { id: 'voice_messages', label: 'Voice Messages', mediaType: 'audio' },
  { id: 'shared_songs', label: 'Shared Songs', mediaType: 'audio' },
  { id: 'original_songs', label: 'Original Songs', mediaType: 'audio' },
  { id: 'favorite_songs', label: 'Favorite Songs', mediaType: 'audio' },
  { id: 'recently_played', label: 'Recently Played', mediaType: 'audio' },
];

const GALLERY_BASE_DIR = path.resolve(process.cwd(), 'data', 'companion-gallery');

function ensureUserGalleryDir(userId: number): string {
  const userDir = path.resolve(GALLERY_BASE_DIR, String(userId));
  if (!userDir.startsWith(GALLERY_BASE_DIR + path.sep)) {
    throw new Error('Invalid gallery directory path.');
  }
  return userDir;
}

export function resolveSafeGalleryPath(userId: number, storageKey: string): string {
  const userDir = ensureUserGalleryDir(userId);
  const safeBase = path.basename(storageKey);
  const resolved = path.resolve(userDir, safeBase);
  if (!resolved.startsWith(userDir + path.sep)) {
    throw new Error('Forbidden gallery file path.');
  }
  return resolved;
}

export interface CompanionSongTrackDTO {
  id: string;
  galleryItemId?: number;
  title: string;
  artist: string;
  album: string;
  musicDirector?: string | null;
  artworkUrl: string | null;
  previewUrl: string | null;
  appleMusicUrl: string | null;
  youtubeUrl: string;
  spotifyUrl: string;
  durationSec: number | null;
  releaseYear?: string | null;
  mood?: string | null;
  isOriginal?: boolean;
  isFavorite?: boolean;
  lyrics?: string | null;
  attribution?: string | null;
  lastPlayedAt?: string | null;
}

export interface CompanionGalleryDTO {
  id: number;
  companionId: number;
  userId: number;
  conversationId: number | null;
  messageId: number | null;
  category: CompanionGalleryCategory;
  mediaType: 'image' | 'audio' | 'video';
  title: string;
  caption: string;
  prompt: string | null;
  source: 'generated' | 'uploaded' | 'search' | 'tts' | 'song' | 'shared_song' | 'reference';
  provider: string;
  mimeType: string;
  fileSize: number;
  fileUrl: string;
  externalUrl?: string | null;
  songMeta?: CompanionSongTrackDTO | null;
  attribution: string | null;
  durationSec: number | null;
  isFavorite: boolean;
  isFictional: boolean;
  isReference: boolean;
  referenceRole: string | null;
  createdAt: string;
}

function parseSongMeta(raw: string | null | undefined, row?: typeof companionGallery.$inferSelect): CompanionSongTrackDTO | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CompanionSongTrackDTO>;
    if (parsed && typeof parsed.title === 'string' && typeof parsed.artist === 'string') {
      return {
        id: parsed.id || (row ? `gallery-${row.id}` : crypto.randomUUID()),
        galleryItemId: row?.id ?? parsed.galleryItemId,
        title: parsed.title,
        artist: parsed.artist,
        album: parsed.album || 'Single',
        musicDirector: parsed.musicDirector ?? null,
        artworkUrl: parsed.artworkUrl ?? null,
        previewUrl: parsed.previewUrl ?? (row?.externalUrl || null),
        appleMusicUrl: parsed.appleMusicUrl ?? null,
        youtubeUrl:
          parsed.youtubeUrl ||
          `https://www.youtube.com/results?search_query=${encodeURIComponent(`${parsed.title} ${parsed.artist}`)}`,
        spotifyUrl:
          parsed.spotifyUrl ||
          `https://open.spotify.com/search/${encodeURIComponent(`${parsed.title} ${parsed.artist}`)}`,
        durationSec: parsed.durationSec ?? row?.durationSec ?? null,
        releaseYear: parsed.releaseYear ?? null,
        mood: parsed.mood ?? null,
        isOriginal: Boolean(parsed.isOriginal || row?.source === 'song'),
        isFavorite: row?.isFavorite ?? Boolean(parsed.isFavorite),
        lyrics: parsed.lyrics ?? null,
        attribution: parsed.attribution ?? row?.attribution ?? null,
        lastPlayedAt: parsed.lastPlayedAt ?? null,
      };
    }
  } catch {
    // not JSON metadata
  }
  return null;
}

function toGalleryDTO(row: typeof companionGallery.$inferSelect): CompanionGalleryDTO {
  const isSongRow = row.source === 'shared_song' || row.source === 'song';
  const songMeta = isSongRow ? parseSongMeta(row.prompt, row) : null;
  return {
    id: row.id,
    companionId: row.companionId,
    userId: row.userId,
    conversationId: row.conversationId ?? null,
    messageId: row.messageId ?? null,
    category: row.category as CompanionGalleryCategory,
    mediaType:
      row.mediaType === 'audio' ? 'audio' : row.mediaType === 'video' ? 'video' : 'image',
    title: row.title,
    caption: row.caption,
    prompt: row.prompt ?? null,
    source: row.source as CompanionGalleryDTO['source'],
    provider: row.provider,
    mimeType: row.mimeType,
    fileSize: row.fileSize,
    fileUrl: row.storageKey ? `/api/companion/gallery/${row.id}/file` : row.externalUrl || '',
    externalUrl: row.externalUrl ?? null,
    songMeta,
    attribution: row.attribution ?? null,
    durationSec: row.durationSec ?? null,
    isFavorite: row.isFavorite,
    isFictional: row.isFictional,
    isReference: row.isReference,
    referenceRole: row.referenceRole ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export interface MusicProviderStatus {
  available: boolean;
  provider: string;
  model: string;
  note: string;
}

/**
 * Honest music/singing synthesis status.
 * Never activates paid Lyria models silently and NEVER labels TTS as singing.
 */
export function getMusicProviderStatus(): MusicProviderStatus {
  const localUrl = process.env.MUSIC_PROVIDER_URL?.trim();
  if (localUrl) {
    return {
      available: true,
      provider: 'Compatible Local/HTTP Music Provider',
      model: 'MUSIC_PROVIDER_URL',
      note: 'Connected to external music/singing synthesis endpoint.',
    };
  }
  const paidEnabled = process.env.ENABLE_PAID_MUSIC_MODELS === 'true';
  if (paidEnabled && process.env.GEMINI_API_KEY) {
    return {
      available: true,
      provider: 'Google GenAI Music (Paid Tier)',
      model: 'lyria-4',
      note: 'Paid music generation is explicitly authorized on this workspace.',
    };
  }
  return {
    available: false,
    provider: 'None configured (free-tier CPU)',
    model: 'none',
    note: 'Actual singing/music synthesis is not active yet. Set MUSIC_PROVIDER_URL (free/local server) or ENABLE_PAID_MUSIC_MODELS=true (paid Lyria) to generate real singing audio. Meanwhile, original lyrics, poetry, and spoken voice messages work right away.',
  };
}

export type CompanionMultimediaIntentKind =
  | 'her_photo'
  | 'romantic_photo'
  | 'glamour_photo'
  | 'mature_romantic_photo'
  | 'explicit_nsfw_blocked'
  | 'family_photo'
  | 'family_member_photo'
  | 'home_photo'
  | 'family_album'
  | 'nature_photo'
  | 'voice_message'
  | 'song_share'
  | 'song_sing'
  | 'song_create'
  | null;

export interface CompanionMultimediaIntent {
  kind: CompanionMultimediaIntentKind;
  targetRelation?: 'mother' | 'father' | 'brother' | 'sister' | 'grandparent' | 'friend' | 'home';
  searchQuery?: string;
  outfitHint?: string;
  sceneHint?: string;
  songMood?: string;
  voiceContext?: 'kavithai' | 'good_night' | 'good_morning' | 'general';
}

const REQUEST_VERBS_RE =
  /\b(anupu|anuppu|anupunga|kaatu|kaattu|kattu|send|show|share|give|create|generate|make|paadu|padu|paadunga|sing|record|play|pics?|photos?|images?|selfie|dp|portrait|album|voice\s*(?:message|msg|note)|audio|song|paatu|music|kavithai)\b/i;

export type AudioIntentClass =
  | 'NORMAL_CHAT'
  | 'VOICE_MESSAGE'
  | 'ORIGINAL_SONG'
  | 'EXISTING_SONG'
  | 'LIVE_VOICE'
  | 'AUDIO_TRANSCRIPTION';

export function classifyAudioIntent(
  text: string,
  hasAudioAttachment = false
): AudioIntentClass {
  if (hasAudioAttachment) return 'AUDIO_TRANSCRIPTION';
  const lower = text.trim().toLowerCase();
  if (!lower) return 'NORMAL_CHAT';

  if (/\b(live\s+voice|start\s+(?:a\s+)?(?:voice\s+)?call|call\s+pannu|call\s+me|voice\s+call\s+start|pesalam\s+call)\b/i.test(lower)) {
    return 'LIVE_VOICE';
  }
  const mm = detectCompanionMultimediaIntent(text);
  if (mm.kind === 'voice_message') return 'VOICE_MESSAGE';
  if (mm.kind === 'song_sing' || mm.kind === 'song_create') return 'ORIGINAL_SONG';
  if (mm.kind === 'song_share') return 'EXISTING_SONG';
  return 'NORMAL_CHAT';
}

/**
 * Validates that generated or uploaded audio bytes look like real audio
 * (RIFF/WAV, ID3/MP3 frame, MP4/M4A ftyp, OggS, WebM EBML, or AAC ADTS).
 */
export function validateAudioBuffer(bytes: Buffer, mimeType: string): { valid: boolean; normalizedMime: string; reason?: string } {
  if (!bytes || bytes.length < 128) {
    return { valid: false, normalizedMime: mimeType || 'audio/wav', reason: 'Audio payload is empty or too short.' };
  }
  const baseMime = (mimeType || 'audio/wav').split(';')[0].trim().toLowerCase();
  const h4 = bytes.subarray(0, 4).toString('ascii');
  const h8 = bytes.subarray(4, 8).toString('ascii');
  const isWav = h4 === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WAVE';
  const isId3 = bytes.subarray(0, 3).toString('ascii') === 'ID3';
  const isMp3Sync = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
  const isOgg = h4 === 'OggS';
  const isWebm = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  const isMp4 = h8 === 'ftyp';
  const isFlac = h4 === 'fLaC';
  if (isWav) return { valid: true, normalizedMime: 'audio/wav' };
  if (isId3 || isMp3Sync) return { valid: true, normalizedMime: 'audio/mpeg' };
  if (isOgg) return { valid: true, normalizedMime: 'audio/ogg' };
  if (isWebm) return { valid: true, normalizedMime: 'audio/webm' };
  if (isMp4) return { valid: true, normalizedMime: baseMime === 'audio/x-m4a' ? 'audio/mp4' : baseMime.startsWith('audio/') ? baseMime : 'audio/mp4' };
  if (isFlac) return { valid: true, normalizedMime: 'audio/flac' };
  // Allow declared audio/* from providers if it is substantial raw/encoded PCM/AAC bytes
  if (baseMime.startsWith('audio/') && bytes.length >= 1000) {
    return { valid: true, normalizedMime: baseMime };
  }
  return { valid: false, normalizedMime: baseMime, reason: `Unrecognized audio content (MIME: ${baseMime}).` };
}

export function detectSongMood(text: string): string {
  const lower = text.toLowerCase();
  if (/\b(good\s*morning|morning|kaalai|sunrise)\b/i.test(lower)) return 'good_morning';
  if (/\b(good\s*night|night|lullaby|thoonga|sleep|iravu)\b/i.test(lower)) return 'good_night';
  if (/\b(sad|crying|alone|miss|hurt|broken|feel|lonely|emotional|sogam)\b/i.test(lower)) return 'sad';
  if (/\b(happy|dance|party|kuthu|celebrate|fun|cheer|joy)\b/i.test(lower)) return 'happy';
  if (/\b(romantic|romance|love|kaadhal|kadhal)\b/i.test(lower)) return 'romantic';
  if (/\b(relax|calm|peace|rain|mazhai|chill|soothing|melody)\b/i.test(lower)) return 'relaxing';
  if (/\b(motivat|inspir|gym|workout|confidence|energy|mass)\b/i.test(lower)) return 'motivational';
  if (/\b(friend|natpu|nanban|buddy|bestie)\b/i.test(lower)) return 'friendship';
  if (/\b(trending|latest|new|hit|viral|2025|2026)\b/i.test(lower)) return 'trending';
  if (/\b(fav|favourite|favorite)\b/i.test(lower)) return 'favorite';
  return 'romantic';
}

export function detectCompanionMultimediaIntent(text: string): CompanionMultimediaIntent {
  const lower = text.trim().toLowerCase();
  if (!lower) return { kind: null };

  // Never hijack coding questions asked inside companion
  if (/\b(html\s+code|css\s+code|react\s+code|svg\s+code|python\s+code|javascript\s+code|sql\s+query)\b/i.test(lower)) {
    return { kind: null };
  }

  // Strictly block minors / non-consensual / explicit sexual image requests
  const hasExplicitNsfw =
    /\b(nude|naked|nipple|porn|xxx|nsfw|sex\s+photo|explicit\s+sex|topless|undress|blowjob|hentai|minor\s+sex|child\s+sex|deepfake)\b/i.test(
      lower
    );
  if (hasExplicitNsfw) {
    return { kind: 'explicit_nsfw_blocked' };
  }

  // Family album / gallery view
  if (/\b(family\s+album|gallery\s+kaatu|show\s+gallery|open\s+gallery|our\s+album|namma\s+.*album)\b/i.test(lower)) {
    return { kind: 'family_album' };
  }

  // Original AI singing request (checked BEFORE voice_message so "Un voice la paadu" never falls into voice_message!)
  if (
    /\b(song\s+create|create\s+(?:a\s+)?(?:custom\s+)?(?:tamil\s+|english\s+)?(?:love\s+|romantic\s+|sad\s+|happy\s+|melody\s+)?song|compose\s+(?:a\s+)?song|love\s+song\s+create|oru\s+.*song\s+create|paatu\s+ezhuthu|create\s+pannu.*song|original\s+song|custom\s+song)\b/i.test(
      lower
    )
  ) {
    return { kind: 'song_create', songMood: detectSongMood(lower) };
  }
  if (
    /\b(song\s+paadu|paatu\s+paadu|paatu\s+padu|song\s+padu|un\s+voice\s+la\s+paadu|nee\s+.*paadu|sing\s+(?:a\s+|me\s+a\s+)?(?:tamil\s+|english\s+|love\s+|romantic\s+|sad\s+|happy\s+|melody\s+)?song|enak+aga\s+.*song|enak+aga\s+.*paadu|birthday\s+song|lullaby\s+paadu|hum\s+a\s+song|oru\s+(?:tamil\s+|english\s+|love\s+|romantic\s+)?(?:song|paatu)\s+paadu|sing\s+for\s+me|sing\s+in\s+your\s+voice|voice\s+la\s+song\s+paadu)\b/i.test(
      lower
    ) ||
    /(பாடு|பாட\s*முடியுமா|உன்\s*குரலில்\s*பாடு)/.test(text)
  ) {
    return { kind: 'song_sing', songMood: detectSongMood(lower) };
  }

  // Natural mic-check questions like "En voice kekkutha?" / "Can you hear me?" should stay normal chat!
  if (
    /\b(voice\s+ke+k+u+tha|voice\s+kekudha|voice\s+audib|can\s+you\s+hear\s+me|kekkutha|kekudha)\b/i.test(
      lower
    ) &&
    !/\b(anupu|anuppu|send|msg|message|note|audio\s+send)\b/i.test(lower)
  ) {
    return { kind: null };
  }

  // Voice message request (Tamil / English / Tanglish — including msg, kekkanum, good morning/night voice note)
  if (
    /\b(voice\s*(?:message|msg|note)|audio\s*(?:message|msg|note)|(?:voice|audio)\s+(?:msg\s+|note\s+|message\s+)?(?:anup+u|anupunga|send|kudu|pannu|podu)|send\s+(?:me\s+)?(?:a\s+|an?\s+)?(?:good\s*morning\s+|good\s*night\s+|cute\s+|sweet\s+|romantic\s+)?(?:voice|audio)(?:\s+(?:message|msg|note))?|enak+u\s+(?:oru\s+)?(?:audio|voice)|un\s*voice(?:\s+ke+k+anum|\s+anup+u|\s+la|\s+kudu)?|un\s*kural|kural\s+(?:anup+u|ke+k+anum|la)|voice\s+ke+k+anum|voice\s+la\s+(?:pesu|sollu|anup+u)|audio\s+la\s+(?:pesu|sollu)|voice\s+la\b|kural\s+la\b|nu\s+voice|speak\s+to\s+me|pesu\s+di|pesi\s+anup+u|good\s*night\s+(?:voice|audio)|good\s*morning\s+(?:voice|audio)|kavi(?:th|dh)ai\s+(?:sollu|anup+u|send|pesu)|oru\s+(?:cute\s+|sweet\s+|kutty\s+)?(?:voice|audio))\b/i.test(
      lower
    ) ||
    /(வாய்ஸ்|குரல்|ஆடியோ\s*(?:அனுப்பு|சென்ட்)|பேசு|கவிதை\s*சொல்லு)/.test(text)
  ) {
    const voiceContext = /\b(kavi(?:th|dh)ai|poem|poetry|கவிதை)\b/i.test(text)
      ? 'kavithai'
      : /\b(good\s*night|thoonga|sleep|இரவு)\b/i.test(text)
        ? 'good_night'
        : /\b(good\s*morning|kaalai|காலை)\b/i.test(text)
          ? 'good_morning'
          : 'general';
    return { kind: 'voice_message', voiceContext };
  }

  // Existing authorized song sharing request (Tamil / English / Tanglish)
  if (
    /\b(song|songs|paatu|music|track|playlist|melody)\b/i.test(lower) &&
    /\b(anupu|anuppu|anupunga|send|share|play|recommend|suggest|find|search|kaatu|kudu|give|existing|movie|album|favourite|favorite|love|tamil|english|hindi|sad|romantic|trending|happy|relaxing|calm|friendship|motivational|good\s*morning|good\s*night|rain|mazhai)\b/i.test(
      lower
    )
  ) {
    const mood = detectSongMood(lower);
    const stripped = lower
      .replace(
        /\b(anupu|anuppu|anupunga|pannu|panni|kudu|sollu|kaatu|venum|di|da|chellam|send|me|a|an|the|share|play|find|search|please|oru|good|un|your|en|enakku|recommend|suggest|existing|movie|album|song|songs|paatu|music|track|playlist|melody|la|ku)\b/gi,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();
    const isGenericMoodWord =
      /^(love|romantic|sad|happy|relaxing|calm|friendship|motivational|trending|latest|new|hit|tamil|english|morning|night|favorite|favourite)$/i.test(
        stripped
      );
    return {
      kind: 'song_share',
      songMood: mood,
      searchQuery: stripped.length >= 3 && !isGenericMoodWord ? stripped : undefined,
    };
  }
  if (/(பாட்டு\s*அனுப்பு|பாடல்\s*அனுப்பு|தமிழ்\s*பாட்டு|காதல்\s*பாட்டு)/.test(text)) {
    return { kind: 'song_share', songMood: detectSongMood(text) };
  }

  const wantsMedia = REQUEST_VERBS_RE.test(lower);
  if (!wantsMedia) return { kind: null };

  // Mature romantic (18+ tasteful, non-explicit)
  if (/(?:\b18\s*\+|\b(?:mature\s+(?:romantic\s+)?photo|bold\s+photo|intimate\s+photo|sensual\s+photo|hot\s+photo|sexy\s+photo)\b)/i.test(lower)) {
    return { kind: 'mature_romantic_photo' };
  }

  // Individual fictional family members
  if (/\b(amma|mother|mom|meena)\b/i.test(lower) && /\b(photo|pic|image|portrait|anupu|kaatu|kaattu|send|show)\b/i.test(lower)) {
    return { kind: 'family_member_photo', targetRelation: 'mother' };
  }
  if (/\b(appa|father|dad|kumar)\b/i.test(lower) && /\b(photo|pic|image|portrait|anupu|kaatu|kaattu|send|show)\b/i.test(lower)) {
    return { kind: 'family_member_photo', targetRelation: 'father' };
  }
  if (/\b(thambi|brother|anna|arjun)\b/i.test(lower) && /\b(photo|pic|image|portrait|anupu|kaatu|kaattu|send|show)\b/i.test(lower)) {
    return { kind: 'family_member_photo', targetRelation: 'brother' };
  }
  if (/\b(akka|thangachi|sister)\b/i.test(lower) && /\b(photo|pic|image|portrait|anupu|kaatu|kaattu|send|show)\b/i.test(lower)) {
    return { kind: 'family_member_photo', targetRelation: 'sister' };
  }
  if (/\b(paati|thatha|grandmother|grandfather|grandparents)\b/i.test(lower) && /\b(photo|pic|image|anupu|kaatu|kaattu|send|show)\b/i.test(lower)) {
    return { kind: 'family_member_photo', targetRelation: 'grandparent' };
  }
  if (/\b(friend|bestie)\b/i.test(lower) && /\b(photo|pic|image|anupu|kaatu|kaattu|send|show)\b/i.test(lower)) {
    return { kind: 'family_member_photo', targetRelation: 'friend' };
  }

  // House / garden
  if (/\b(veedu|house|home|garden|room)\b/i.test(lower) && /\b(photo|pic|image|anupu|kaatu|kaattu|send|show)\b/i.test(lower)) {
    return { kind: 'home_photo', targetRelation: 'home' };
  }

  // Family group photo
  if (
    (/\b(family|kudumbam|parents)\b/i.test(lower) || /(குடும்ப|அம்மா\s*அப்பா)/.test(text)) &&
    (/\b(photo|pic|pics|image|portrait|anupu|anuppu|kaatu|kaattu|send|show)\b/i.test(lower) || /(போட்டோ|படம்|அனுப்பு|காட்டு)/.test(text))
  ) {
    return { kind: 'family_photo' };
  }

  // Nature images (free real photo search works right away unless specifically asking for companion portrait)
  const mentionsCompanionSelf = /\b(un\s+|your\s+|nila\s+|nee\s+|selfie|en\s+photo|un\s+photo|உன்)\b/i.test(lower);
  const natureMap: Array<[RegExp, string]> = [
    [/\b(mazhai|rain|rainy|drizzle)\b/i, 'rainy nature green leaves water droplets'],
    [/\b(mountain|malai|hills?|ooty|kodaikanal)\b/i, 'misty mountains south india landscape'],
    [/\b(waterfall|aruvi|falls)\b/i, 'waterfall lush forest nature'],
    [/\b(beach|sea|ocean|kadarkarai|waves)\b/i, 'tropical beach sunset waves'],
    [/\b(forest|kaadu|jungle|trees)\b/i, 'sunlit green forest path'],
    [/\b(flower|poo|rose|jasmine|lotus)\b/i, 'pink roses flowers dew macro'],
    [/\b(sunrise|morning\s+sky)\b/i, 'golden sunrise over hills'],
    [/\b(sunset|evening\s+sky)\b/i, 'romantic pink orange sunset sky'],
    [/\b(moon|nila\s+photo|nilavu|full\s+moon)\b/i, 'full moon night sky clouds'],
    [/\b(night\s+sky|stars|milky\s+way|starry)\b/i, 'starry night sky landscape'],
    [/\b(village|ooru|paddy|farm)\b/i, 'south india green village paddy field'],
    [/\b(nature|scenery|romantic\s+scenery|iyarkai)\b|இயற்கை/i, 'scenic misty nature landscape'],
  ];
  if (!mentionsCompanionSelf) {
    for (const [re, query] of natureMap) {
      if (re.test(text) && (/\b(photo|pic|pics|image|images|wallpaper|anupu|anuppu|kaatu|kaattu|send|show)\b/i.test(lower) || /(போட்டோ|படம்|அனுப்பு|காட்டு)/.test(text))) {
        return { kind: 'nature_photo', searchQuery: query };
      }
    }
  }

  // Glamour photo
  if (/\b(glamour|glam|stylish|fashion|party\s+wear|model\s+photo)\b/i.test(lower) && /\b(photo|pic|image|anupu|anuppu|kaatu|send|show|generate|create)\b/i.test(lower)) {
    return { kind: 'glamour_photo' };
  }

  // Romantic portrait photo
  if (/\b(romantic\s+(?:photo|pic|portrait|image)|couple\s+photo|date\s+photo|love\s+photo)\b/i.test(lower) || /(ரொமான்டிக்\s*(?:போட்டோ|படம்)|காதல்\s*போட்டோ)/.test(text)) {
    return { kind: 'romantic_photo' };
  }

  // Companion personal, outfit, occasion, travel, beach, good morning/night photos (English, Tamil, Tanglish)
  const hasPhotoWord =
    /\b(saree|sari|kurti|chudithar|lehenga|casual|jeans|hoodie|selfie|cute\s+photo|pretty\s+photo|sweet\s+photo|birthday\s+photo|bday\s+pic|festival\s+photo|diwali\s+photo|pongal\s+photo|onam\s+photo|travel\s+photo|vacation\s+photo|beach\s+photo|good\s*morning\s+photo|good\s*night\s+photo|kaalai\s+photo|iravu\s+photo|un\s+photo|un\s+pic|your\s+photo|your\s+pic|her\s+photo|dp\s+anupu|photo\s+anupu|photo\s+anuppu|pic\s+anupu|un\s+image|kaatu.*un)\b/i.test(
      lower
    ) ||
    /(உன்\s*(?:போட்டோ|படம்)|செல்பி|புடவை\s*(?:போட்டோ|படம்)|சேலை\s*(?:போட்டோ|படம்)|காலை\s*வணக்கம்\s*படம்|இரவு\s*வணக்கம்\s*படம்|பிறந்தநாள்\s*போட்டோ)/.test(
      text
    );

  if (hasPhotoWord) {
    const outfitHint =
      /\b(saree|sari)\b/i.test(lower) || /(புடவை|சேலை)/.test(text)
        ? 'traditional silk pastel saree with jasmine flowers in hair'
        : /\b(kurti|chudithar)\b/i.test(lower)
          ? 'pastel pink embroidered kurti'
          : /\b(lehenga)\b/i.test(lower)
            ? 'festive embroidered lehenga'
            : /\b(casual|jeans|hoodie)\b/i.test(lower)
              ? 'relaxed casual pastel top and jeans'
              : undefined;

    const sceneHint = /\b(birthday|bday)\b/i.test(lower) || /பிறந்தநாள்/.test(text)
      ? 'Birthday celebration with fairy lights and cake'
      : /\b(diwali|deepavali|pongal|onam|festival)\b/i.test(lower)
        ? 'Festive celebration with warm lamps and flowers'
        : /\b(beach|sea|kadarkarai)\b/i.test(lower)
          ? 'Golden hour by the beach shore with ocean breeze'
          : /\b(travel|vacation|ooty|kodaikanal|hills?|trip)\b/i.test(lower)
            ? 'Scenic hill station travel getaway at golden hour'
            : /\b(good\s*morning|kaalai)\b/i.test(lower) || /காலை\s*வணக்கம்/.test(text)
              ? 'Bright sunny good morning balcony smile with coffee'
              : /\b(good\s*night|iravu)\b/i.test(lower) || /இரவு\s*வணக்கம்/.test(text)
                ? 'Cozy soft starlit good night portrait'
                : /\b(selfie)\b/i.test(lower) || /செல்பி/.test(text)
                  ? 'Warm natural close-up selfie smile'
                  : /\b(cute|pretty|sweet)\b/i.test(lower)
                    ? 'Cute candid warm smile'
                    : undefined;

    return { kind: 'her_photo', outfitHint, sceneHint };
  }

  return { kind: null };
}

export async function saveCompanionGalleryBytes(params: {
  userId: number;
  companionId: number;
  conversationId?: number | null;
  messageId?: number | null;
  category: CompanionGalleryCategory;
  mediaType: 'image' | 'audio' | 'video';
  title: string;
  caption?: string;
  prompt?: string | null;
  source: CompanionGalleryDTO['source'];
  provider: string;
  mimeType: string;
  bytes: Buffer;
  attribution?: string | null;
  durationSec?: number | null;
  isFictional?: boolean;
  isReference?: boolean;
  referenceRole?: string | null;
}): Promise<CompanionGalleryDTO> {
  const extMap: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
    'audio/wav': '.wav',
    'audio/x-wav': '.wav',
    'audio/mpeg': '.mp3',
    'audio/mp3': '.mp3',
    'audio/aac': '.aac',
    'audio/mp4': '.m4a',
    'audio/x-m4a': '.m4a',
    'audio/flac': '.flac',
    'audio/ogg': '.ogg',
    'audio/webm': '.webm',
  };
  const ext =
    extMap[params.mimeType] ||
    (params.mediaType === 'audio' ? '.wav' : params.mediaType === 'video' ? '.mp4' : '.jpg');
  const storageKey = `${crypto.randomUUID()}${ext}`;
  const userDir = ensureUserGalleryDir(params.userId);
  await fs.mkdir(userDir, { recursive: true });
  const absPath = resolveSafeGalleryPath(params.userId, storageKey);
  await fs.writeFile(absPath, params.bytes);

  const [row] = await db
    .insert(companionGallery)
    .values({
      companionId: params.companionId,
      userId: params.userId,
      conversationId: params.conversationId ?? null,
      messageId: params.messageId ?? null,
      category: params.category,
      mediaType: params.mediaType,
      title: params.title.slice(0, 120),
      caption: (params.caption || '').slice(0, 500),
      prompt: params.prompt ? params.prompt.slice(0, 1500) : null,
      source: params.source,
      provider: params.provider.slice(0, 100),
      mimeType: params.mimeType,
      fileSize: params.bytes.length,
      storageKey,
      attribution: params.attribution ? params.attribution.slice(0, 300) : null,
      durationSec: params.durationSec ?? null,
      isFavorite: false,
      isFictional: params.isFictional ?? true,
      isReference: params.isReference ?? false,
      referenceRole: params.referenceRole ?? null,
    })
    .returning();

  return toGalleryDTO(row);
}

/**
 * Searches real, free Creative Commons nature photographs via Wikimedia Commons API.
 * Validates host via validatePublicUrl before fetching image bytes and stores them
 * privately inside the user's Companion Gallery with proper attribution.
 */
export async function searchAndSaveNaturePhotos(params: {
  userId: number;
  companionId: number;
  conversationId?: number | null;
  query: string;
  limit?: number;
}): Promise<{ ok: boolean; items: CompanionGalleryDTO[]; error?: string }> {
  const limit = Math.min(Math.max(params.limit ?? 3, 1), 4);
  try {
    const apiUrl = new URL('https://commons.wikimedia.org/w/api.php');
    apiUrl.searchParams.set('action', 'query');
    apiUrl.searchParams.set('generator', 'search');
    apiUrl.searchParams.set('gsrnamespace', '6');
    apiUrl.searchParams.set('gsrsearch', `${params.query} filetype:bitmap`);
    apiUrl.searchParams.set('gsrlimit', String(limit * 3));
    apiUrl.searchParams.set('prop', 'imageinfo');
    apiUrl.searchParams.set('iiprop', 'url|mime|size|extmetadata');
    apiUrl.searchParams.set('iiurlwidth', '1024');
    apiUrl.searchParams.set('format', 'json');

    const res = await fetch(apiUrl.toString(), {
      headers: { 'User-Agent': 'VektorAI/1.0 (https://vektor.ai)' },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      return { ok: false, items: [], error: `Wikimedia Commons returned HTTP ${res.status}.` };
    }
    const json = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            imageinfo?: Array<{
              thumburl?: string;
              url?: string;
              mime?: string;
              width?: number;
              height?: number;
              extmetadata?: {
                Artist?: { value?: string };
                LicenseShortName?: { value?: string };
              };
            }>;
          }
        >;
      };
    };

    const pages = Object.values(json.query?.pages ?? {});
    const saved: CompanionGalleryDTO[] = [];

    for (const page of pages) {
      if (saved.length >= limit) break;
      const info = page.imageinfo?.[0];
      if (!info) continue;
      const mime = info.mime || '';
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) continue;
      const imgUrl = info.thumburl || info.url;
      if (!imgUrl) continue;
      // Avoid tiny thumbnails or extreme aspect ratios
      if (info.width && info.height && (info.width < 400 || info.height < 250)) continue;

      const check = await validatePublicUrl(imgUrl);
      if (!check.safe || !check.url) continue;

      try {
        const imgRes = await fetch(check.url.toString(), {
          headers: { 'User-Agent': 'VektorAI/1.0' },
          signal: AbortSignal.timeout(12_000),
        });
        if (!imgRes.ok) continue;
        const arr = Buffer.from(await imgRes.arrayBuffer());
        if (arr.length < 4000 || arr.length > 5 * 1024 * 1024) continue;

        const cleanTitle = (page.title || 'Nature Photo')
          .replace(/^File:/i, '')
          .replace(/\.[a-z0-9]+$/i, '')
          .replace(/_/g, ' ')
          .slice(0, 90);
        const artistRaw = info.extmetadata?.Artist?.value || '';
        const artist = artistRaw.replace(/<[^>]+>/g, '').trim().slice(0, 80);
        const license = info.extmetadata?.LicenseShortName?.value || 'CC';
        const attribution = artist ? `${artist} · ${license} (Wikimedia Commons)` : `${license} (Wikimedia Commons)`;

        const dto = await saveCompanionGalleryBytes({
          userId: params.userId,
          companionId: params.companionId,
          conversationId: params.conversationId,
          category: 'nature',
          mediaType: 'image',
          title: cleanTitle,
          caption: params.query,
          prompt: params.query,
          source: 'search',
          provider: 'Wikimedia Commons',
          mimeType: imgRes.headers.get('content-type')?.split(';')[0] || mime,
          bytes: arr,
          attribution,
          isFictional: false,
        });
        saved.push(dto);
      } catch {
        // skip broken candidate
      }
    }

    if (saved.length === 0) {
      return { ok: false, items: [], error: 'No matching nature photos could be retrieved right now.' };
    }
    return { ok: true, items: saved };
  } catch (err) {
    return {
      ok: false,
      items: [],
      error: err instanceof Error ? err.message : 'Nature photo search failed.',
    };
  }
}

function estimateWavDurationSec(bytes: Buffer, mimeType: string): number {
  try {
    if (mimeType.includes('wav') && bytes.length > 44) {
      const byteRate = bytes.readUInt32LE(28);
      if (byteRate > 0) {
        return Math.max(1, Math.round((bytes.length - 44) / byteRate));
      }
    }
  } catch {
    // fallback
  }
  return Math.max(1, Math.round(bytes.length / 24000));
}

/**
 * Generates a real spoken voice message using Gemini v1beta TTS and saves it into
 * the user's private Companion Gallery under `voice_messages`.
 */
export async function generateAndSaveCompanionVoiceMessage(params: {
  userId: number;
  companionId: number;
  conversationId?: number | null;
  text: string;
  voiceId: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  language: 'en-US' | 'ta-IN';
  companionName: string;
  gender?: string;
  tone?: string;
  speed?: number;
  pitch?: number;
  expressiveness?: number;
  style?: string;
}): Promise<{ ok: boolean; item?: CompanionGalleryDTO; error?: string }> {
  try {
    const cleanText = params.text
      .replace(/[#*`_~>]/g, ' ')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1200);
    if (!cleanText) return { ok: false, error: 'Empty message text.' };

    const computedStyle =
      params.style ||
      buildVoiceStylePrompt({
        tone: params.tone,
        pitch: params.pitch,
        speed: params.speed,
        gender: params.gender,
        expressiveness: params.expressiveness,
        isRomantic: true,
      });

    const synth = await synthesizeSpeech({
      text: cleanText,
      voice: params.voiceId,
      language: params.language,
      style: computedStyle,
      speed: params.speed,
      pitch: params.pitch,
      maxChars: 1200,
    });

    if (!synth.ok || !synth.audioBase64) {
      return { ok: false, error: synth.error || 'Voice synthesizer returned no audio bytes.' };
    }
    const bytes = Buffer.from(synth.audioBase64, 'base64');
    const audioCheck = validateAudioBuffer(bytes, synth.mimeType || 'audio/wav');
    if (!audioCheck.valid) {
      return { ok: false, error: audioCheck.reason || 'Generated audio failed validation.' };
    }
    const mimeType = audioCheck.normalizedMime;
    const durationSec = estimateWavDurationSec(bytes, mimeType);

    const item = await saveCompanionGalleryBytes({
      userId: params.userId,
      companionId: params.companionId,
      conversationId: params.conversationId,
      category: 'voice_messages',
      mediaType: 'audio',
      title: `Voice note from ${params.companionName}`,
      caption: cleanText.slice(0, 500),
      prompt: cleanText.slice(0, 1500),
      source: 'tts',
      provider: synth.provider || 'gemini-3.8-flash-tts',
      mimeType,
      bytes,
      durationSec,
      isFictional: true,
    });
    return { ok: true, item };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Voice message generation failed.',
    };
  }
}

const MOOD_SEARCH_QUERIES: Record<string, string> = {
  romantic: 'Munbe Vaa',
  happy: 'Vaathi Coming',
  sad: 'Po Nee Po',
  relaxing: 'Nenjukkul Peidhidum',
  motivational: 'Aalaporan Tamizhan',
  friendship: 'Musthafa Musthafa',
  good_morning: 'Pudhu Vellai Mazhai',
  good_night: 'Unnaale Unnaale',
  trending: 'Aasa Kooda',
  favorite: 'Vaseegara',
};

/**
 * Authorized free music search using the official iTunes Search API (India catalog for Tamil songs).
 * Returns metadata, high-res artwork, official 30s preview stream, and official YouTube/Spotify/Apple Music links.
 * NEVER downloads or redistributes copyrighted full tracks.
 */
export async function searchAuthorizedSongs(params: {
  query?: string | null;
  mood?: string | null;
  limit?: number;
}): Promise<{ ok: boolean; songs: CompanionSongTrackDTO[]; error?: string }> {
  const limit = Math.min(Math.max(params.limit ?? 6, 1), 12);
  const mood = params.mood?.trim().toLowerCase() || 'romantic';
  const rawQuery = params.query?.trim();
  const searchTerm =
    rawQuery && rawQuery.length >= 2
      ? /\btamil|hindi|english|malayalam|telugu\b/i.test(rawQuery)
        ? rawQuery
        : `${rawQuery} tamil song`
      : MOOD_SEARCH_QUERIES[mood] || MOOD_SEARCH_QUERIES.romantic;

  try {
    const apiUrl = new URL('https://itunes.apple.com/search');
    apiUrl.searchParams.set('term', searchTerm);
    apiUrl.searchParams.set('country', 'IN');
    apiUrl.searchParams.set('media', 'music');
    apiUrl.searchParams.set('entity', 'song');
    apiUrl.searchParams.set('limit', String(limit));

    const res = await fetch(apiUrl.toString(), {
      headers: { 'User-Agent': 'VektorAI/1.0' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      return { ok: false, songs: [], error: `Music catalog returned HTTP ${res.status}.` };
    }
    const json = (await res.json()) as {
      results?: Array<{
        trackId?: number;
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        artworkUrl100?: string;
        previewUrl?: string;
        trackViewUrl?: string;
        trackTimeMillis?: number;
        releaseDate?: string;
      }>;
    };

    const songs: CompanionSongTrackDTO[] = [];
    for (const r of json.results ?? []) {
      if (!r.trackName || !r.artistName) continue;
      const artworkUrl = r.artworkUrl100
        ? r.artworkUrl100.replace('100x100bb', '300x300bb')
        : null;
      const previewUrl =
        r.previewUrl && /^https:\/\//i.test(r.previewUrl) ? r.previewUrl : null;
      const appleMusicUrl =
        r.trackViewUrl && /^https:\/\//i.test(r.trackViewUrl) ? r.trackViewUrl : null;
      const artist = r.artistName.trim();
      const album = (r.collectionName || 'Single').trim();
      const releaseYear = r.releaseDate ? String(r.releaseDate).slice(0, 4) : null;
      const durationSec =
        typeof r.trackTimeMillis === 'number' ? Math.round(r.trackTimeMillis / 1000) : null;
      const q = encodeURIComponent(`${r.trackName} ${artist}`);

      songs.push({
        id: String(r.trackId || crypto.randomUUID()),
        title: r.trackName.trim(),
        artist,
        album,
        musicDirector: null,
        artworkUrl,
        previewUrl,
        appleMusicUrl,
        youtubeUrl: `https://www.youtube.com/results?search_query=${q}`,
        spotifyUrl: `https://open.spotify.com/search/${q}`,
        durationSec,
        releaseYear,
        mood,
        isOriginal: false,
        attribution: 'Official metadata & 30s preview via Apple iTunes Catalog',
      });
    }

    // If a custom Tamil-appended query returned nothing, retry raw query globally (e.g. English songs)
    if (songs.length === 0 && rawQuery && !/\btamil\b/i.test(rawQuery)) {
      const retryUrl = new URL('https://itunes.apple.com/search');
      retryUrl.searchParams.set('term', rawQuery);
      retryUrl.searchParams.set('media', 'music');
      retryUrl.searchParams.set('entity', 'song');
      retryUrl.searchParams.set('limit', String(limit));
      const retryRes = await fetch(retryUrl.toString(), { signal: AbortSignal.timeout(8_000) });
      if (retryRes.ok) {
        const retryJson = (await retryRes.json()) as typeof json;
        for (const r of retryJson.results ?? []) {
          if (!r.trackName || !r.artistName) continue;
          const artist = r.artistName.trim();
          const q = encodeURIComponent(`${r.trackName} ${artist}`);
          songs.push({
            id: String(r.trackId || crypto.randomUUID()),
            title: r.trackName.trim(),
            artist,
            album: (r.collectionName || 'Single').trim(),
            artworkUrl: r.artworkUrl100 ? r.artworkUrl100.replace('100x100bb', '300x300bb') : null,
            previewUrl: r.previewUrl && /^https:\/\//i.test(r.previewUrl) ? r.previewUrl : null,
            appleMusicUrl: r.trackViewUrl && /^https:\/\//i.test(r.trackViewUrl) ? r.trackViewUrl : null,
            youtubeUrl: `https://www.youtube.com/results?search_query=${q}`,
            spotifyUrl: `https://open.spotify.com/search/${q}`,
            durationSec: typeof r.trackTimeMillis === 'number' ? Math.round(r.trackTimeMillis / 1000) : null,
            releaseYear: r.releaseDate ? String(r.releaseDate).slice(0, 4) : null,
            mood,
            isOriginal: false,
            attribution: 'Official metadata & 30s preview via Apple iTunes Catalog',
          });
        }
      }
    }

    return { ok: true, songs };
  } catch (err) {
    return {
      ok: false,
      songs: [],
      error: err instanceof Error ? err.message : 'Song search failed.',
    };
  }
}

/**
 * Saves an authorized shared song reference into the user's private Companion Gallery.
 * Does NOT download copyrighted audio bytes.
 */
export async function saveSharedSongToGallery(params: {
  userId: number;
  companionId: number;
  conversationId?: number | null;
  song: CompanionSongTrackDTO;
}): Promise<CompanionGalleryDTO> {
  const safeExternal =
    params.song.previewUrl && /^https:\/\//i.test(params.song.previewUrl)
      ? params.song.previewUrl
      : params.song.appleMusicUrl && /^https:\/\//i.test(params.song.appleMusicUrl)
        ? params.song.appleMusicUrl
        : params.song.youtubeUrl;

  const meta: CompanionSongTrackDTO = {
    ...params.song,
    lastPlayedAt: params.song.lastPlayedAt ?? null,
    isOriginal: false,
  };

  const [row] = await db
    .insert(companionGallery)
    .values({
      companionId: params.companionId,
      userId: params.userId,
      conversationId: params.conversationId ?? null,
      category: 'songs',
      mediaType: 'audio',
      title: meta.title.slice(0, 120),
      caption: `${meta.artist} · ${meta.album}`.slice(0, 500),
      prompt: JSON.stringify(meta).slice(0, 1500),
      source: 'shared_song',
      provider: 'Apple iTunes Search API',
      mimeType: 'audio/mp4',
      fileSize: 0,
      storageKey: null,
      externalUrl: safeExternal,
      attribution: meta.attribution || `${meta.artist} · ${meta.album}`,
      durationSec: meta.durationSec ?? 30,
      isFavorite: Boolean(meta.isFavorite),
      isFictional: false,
    })
    .returning();

  return toGalleryDTO(row);
}

/**
 * Marks a song or voice note in the user's private gallery as recently played.
 */
export async function markGalleryItemPlayed(
  userId: number,
  itemId: number
): Promise<CompanionGalleryDTO | null> {
  const [existing] = await db
    .select()
    .from(companionGallery)
    .where(and(eq(companionGallery.id, itemId), eq(companionGallery.userId, userId)))
    .limit(1);
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  let nextPrompt = existing.prompt;
  const parsed = parseSongMeta(existing.prompt, existing);
  if (parsed) {
    nextPrompt = JSON.stringify({ ...parsed, lastPlayedAt: nowIso }).slice(0, 1500);
  } else {
    nextPrompt = JSON.stringify({ lastPlayedAt: nowIso }).slice(0, 1500);
  }

  const [updated] = await db
    .update(companionGallery)
    .set({ prompt: nextPrompt })
    .where(and(eq(companionGallery.id, itemId), eq(companionGallery.userId, userId)))
    .returning();

  return updated ? toGalleryDTO(updated) : null;
}

/**
 * Calls configured external singing/music engine (e.g. ACE-Step HTTP server at MUSIC_PROVIDER_URL).
 * NEVER fakes singing with TTS and keeps ENABLE_PAID_MUSIC_MODELS=false unless explicitly authorized.
 */
export async function generateAndSaveCompanionSong(params: {
  userId: number;
  companionId: number;
  conversationId?: number | null;
  title: string;
  lyrics: string;
  prompt: string;
  mood?: string;
  language?: string;
  vocalGender?: 'female' | 'male';
  durationSec?: number;
  companionName: string;
}): Promise<{ ok: boolean; item?: CompanionGalleryDTO; reason?: string; error?: string }> {
  const localUrl = process.env.MUSIC_PROVIDER_URL?.trim();
  if (!localUrl) {
    return {
      ok: false,
      reason: 'provider_not_configured',
      error:
        'Dedicated singing/music generation (MUSIC_PROVIDER_URL, e.g. ACE-Step) is not configured on this server yet. Paid music models remain disabled. Original lyrics or authorized song links are provided instead.',
    };
  }

  const targetEndpoint = /\/generate\/?$/i.test(localUrl)
    ? localUrl.replace(/\/+$/, '')
    : `${localUrl.replace(/\/+$/, '')}/generate`;
  if (!/^https?:\/\//i.test(targetEndpoint)) {
    return { ok: false, reason: 'invalid_provider_url', error: 'Invalid MUSIC_PROVIDER_URL.' };
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const apiKey = process.env.MUSIC_PROVIDER_API_KEY?.trim();
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const durationSec = Math.min(Math.max(Math.round(params.durationSec ?? 30), 10), 180);
  const lang = params.language || (/[\u0B80-\u0BFF]/.test(params.lyrics) ? 'ta' : 'en');
  const vocal = params.vocalGender || 'female';

  try {
    const res = await fetch(targetEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: process.env.MUSIC_PROVIDER_MODEL?.trim() || undefined,
        prompt: `${params.prompt}, ${vocal} vocal`,
        lyrics: params.lyrics,
        title: params.title,
        duration_sec: durationSec,
        duration: durationSec,
        language: lang,
      }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) {
      return {
        ok: false,
        reason: 'provider_error',
        error: `Music synthesis engine returned HTTP ${res.status}.`,
      };
    }

    const contentType = res.headers.get('content-type') || '';
    let bytes: Buffer;
    let mimeType = 'audio/mpeg';
    if (contentType.includes('application/json')) {
      const json = (await res.json()) as {
        audioBase64?: string;
        audio?: string;
        mimeType?: string;
        mime_type?: string;
      };
      const b64 = json.audioBase64 || json.audio;
      if (!b64) {
        return { ok: false, reason: 'empty_audio', error: 'Music engine returned no audio data.' };
      }
      bytes = Buffer.from(b64, 'base64');
      mimeType = json.mimeType || json.mime_type || 'audio/mpeg';
    } else {
      bytes = Buffer.from(await res.arrayBuffer());
      mimeType = contentType.split(';')[0] || 'audio/mpeg';
    }

    const audioCheck = validateAudioBuffer(bytes, mimeType);
    if (!audioCheck.valid) {
      return {
        ok: false,
        reason: 'invalid_audio',
        error: audioCheck.reason || 'Music engine returned invalid audio.',
      };
    }

    const item = await saveCompanionGalleryBytes({
      userId: params.userId,
      companionId: params.companionId,
      conversationId: params.conversationId,
      category: 'original_songs',
      mediaType: 'audio',
      title: params.title.slice(0, 120),
      caption: `Original AI song by ${params.companionName} (${params.mood || 'romantic'})`,
      prompt: JSON.stringify({
        title: params.title,
        artist: params.companionName,
        album: 'Original AI Song',
        mood: params.mood || 'romantic',
        isOriginal: true,
        lyrics: params.lyrics.slice(0, 900),
      }).slice(0, 1500),
      source: 'song',
      provider: process.env.MUSIC_PROVIDER_MODEL?.trim() || 'MUSIC_PROVIDER_URL',
      mimeType: audioCheck.normalizedMime,
      bytes,
      durationSec: estimateWavDurationSec(bytes, audioCheck.normalizedMime),
      isFictional: true,
    });

    return { ok: true, item };
  } catch (err) {
    return {
      ok: false,
      reason: 'provider_unreachable',
      error: err instanceof Error ? err.message : 'Could not reach MUSIC_PROVIDER_URL.',
    };
  }
}

/**
 * Generates consistent fictional character / family images ONLY when a real image provider
 * is configured. Uses saved reference images with editRasterImage when available.
 * Never bypasses safety rules or generates explicit NSFW content.
 */
export async function generateAndSaveCompanionImage(params: {
  userId: number;
  profile: typeof companionProfiles.$inferSelect;
  conversationId?: number | null;
  category: CompanionGalleryCategory;
  title: string;
  scenePrompt: string;
  targetRelation?: string | null;
  aspectRatio?: '1:1' | '3:4' | '4:3' | '16:9';
}): Promise<{
  ok: boolean;
  item?: CompanionGalleryDTO;
  reason?: string;
  error?: string;
}> {
  // Enforce mature mode gating before any reference lookup or provider call
  if (params.category === 'mature_romantic' && (!params.profile.matureModeEnabled || !params.profile.ageVerified)) {
    return {
      ok: false,
      reason: 'mature_mode_locked',
      error: 'Mature Romantic Mode (18+) is currently disabled or age verification has not been completed in Companion Settings.',
    };
  }

  // Load saved character / family reference image bytes if present
  let refRow: typeof companionGallery.$inferSelect | undefined;
  if (params.targetRelation && params.targetRelation !== 'companion') {
    const [fam] = await db
      .select()
      .from(companionFamilyProfiles)
      .where(
        and(
          eq(companionFamilyProfiles.companionId, params.profile.id),
          eq(companionFamilyProfiles.userId, params.userId),
          eq(companionFamilyProfiles.relation, params.targetRelation)
        )
      )
      .limit(1);
    if (fam?.referenceMediaId) {
      const [found] = await db
        .select()
        .from(companionGallery)
        .where(and(eq(companionGallery.id, fam.referenceMediaId), eq(companionGallery.userId, params.userId)))
        .limit(1);
      refRow = found;
    }
  } else {
    const [found] = await db
      .select()
      .from(companionGallery)
      .where(
        and(
          eq(companionGallery.companionId, params.profile.id),
          eq(companionGallery.userId, params.userId),
          eq(companionGallery.isReference, true),
          eq(companionGallery.referenceRole, 'companion')
        )
      )
      .orderBy(desc(companionGallery.createdAt))
      .limit(1);
    refRow = found;
  }

  const prefRows = await getCompanionPreferences(params.profile.id, params.userId);
  const prefsMap: Record<string, string> = {};
  for (const r of prefRows) prefsMap[r.preferenceKey] = r.preferenceValue;
  const world = parseDreamWorldState(prefsMap);
  const worldHints = [
    world.activeOutfit ? `outfit hint: ${world.activeOutfit}` : '',
    world.homeSetting ? `home aesthetic: ${world.homeSetting}` : '',
    world.currentScene ? `setting: ${world.currentScene}` : '',
    world.vehicle ? `vehicle if relevant: ${world.vehicle}` : '',
  ]
    .filter(Boolean)
    .join(', ');

  const policy = resolveEffectiveMaturePolicy({ companionProfile: params.profile });
  const safetyClause = buildGlamourImageSafetyFraming(policy);
  const dnaPrompt = buildCharacterDnaPrompt(params.profile);
  const fullPrompt = `${dnaPrompt}${worldHints ? ` World context: ${worldHints}.` : ''} Scene: ${params.scenePrompt}. Style: ${safetyClause}. Keep face, eyes, hairstyle, and age consistent.`;

  let result;
  if (refRow?.storageKey) {
    try {
      const refPath = resolveSafeGalleryPath(params.userId, refRow.storageKey);
      const refBytes = await fs.readFile(refPath);
      result = await editRasterImage({
        prompt: fullPrompt,
        imageBase64: refBytes.toString('base64'),
        mimeType: refRow.mimeType || 'image/png',
      });
    } catch {
      result = await generateRasterImage({ prompt: fullPrompt, aspectRatio: params.aspectRatio || '3:4' });
    }
  } else {
    result = await generateRasterImage({ prompt: fullPrompt, aspectRatio: params.aspectRatio || '3:4' });
  }

  if (!result.ok || !result.dataBase64) {
    return {
      ok: false,
      reason: result.reason || 'provider_error',
      error: result.error || 'Image generation failed.',
    };
  }

  const bytes = Buffer.from(result.dataBase64, 'base64');
  const item = await saveCompanionGalleryBytes({
    userId: params.userId,
    companionId: params.profile.id,
    conversationId: params.conversationId,
    category: params.category,
    mediaType: 'image',
    title: params.title,
    caption: `${params.title} (AI-generated fictional image)`,
    prompt: fullPrompt,
    source: 'generated',
    provider: `${result.provider} (${result.model})`,
    mimeType: result.mimeType || 'image/png',
    bytes,
    isFictional: true,
    referenceRole: params.targetRelation || 'companion',
  });

  return { ok: true, item };
}

export async function listCompanionGallery(params: {
  userId: number;
  companionId: number;
  category?: string | null;
  search?: string | null;
  date?: string | null;
  favoritesOnly?: boolean;
}): Promise<CompanionGalleryDTO[]> {
  const conditions = [
    eq(companionGallery.userId, params.userId),
    eq(companionGallery.companionId, params.companionId),
  ];

  const cat = params.category || 'all';
  if (cat === 'shared_songs') {
    conditions.push(eq(companionGallery.source, 'shared_song'));
  } else if (cat === 'original_songs') {
    conditions.push(eq(companionGallery.source, 'song'));
  } else if (cat === 'favorite_songs') {
    conditions.push(eq(companionGallery.category, 'songs'));
    conditions.push(eq(companionGallery.isFavorite, true));
  } else if (cat === 'recently_played') {
    conditions.push(eq(companionGallery.mediaType, 'audio'));
  } else if (cat !== 'all') {
    conditions.push(eq(companionGallery.category, cat));
  }

  if (params.favoritesOnly) {
    conditions.push(eq(companionGallery.isFavorite, true));
  }
  if (params.search && params.search.trim()) {
    const pattern = `%${params.search.trim()}%`;
    conditions.push(or(ilike(companionGallery.title, pattern), ilike(companionGallery.caption, pattern))!);
  }

  const rows = await db
    .select()
    .from(companionGallery)
    .where(and(...conditions))
    .orderBy(desc(companionGallery.createdAt))
    .limit(200);

  let filtered = params.date
    ? rows.filter((r) => r.createdAt.toISOString().slice(0, 10) === params.date)
    : rows;

  let dtos = filtered.map(toGalleryDTO);

  if (cat === 'recently_played') {
    dtos = dtos
      .filter((d) => {
        if (d.songMeta?.lastPlayedAt) return true;
        if (d.prompt) {
          try {
            const p = JSON.parse(d.prompt) as { lastPlayedAt?: string };
            return Boolean(p.lastPlayedAt);
          } catch {
            return false;
          }
        }
        return false;
      })
      .sort((a, b) => {
        const getTs = (d: CompanionGalleryDTO) => {
          if (d.songMeta?.lastPlayedAt) return Date.parse(d.songMeta.lastPlayedAt) || 0;
          try {
            const p = JSON.parse(d.prompt || '{}') as { lastPlayedAt?: string };
            return p.lastPlayedAt ? Date.parse(p.lastPlayedAt) || 0 : 0;
          } catch {
            return 0;
          }
        };
        return getTs(b) - getTs(a);
      });
  }

  return dtos;
}

export async function readCompanionGalleryFile(userId: number, itemId: number) {
  const [row] = await db
    .select()
    .from(companionGallery)
    .where(and(eq(companionGallery.id, itemId), eq(companionGallery.userId, userId)))
    .limit(1);
  if (!row || !row.storageKey) return null;

  try {
    const absPath = resolveSafeGalleryPath(userId, row.storageKey);
    const bytes = await fs.readFile(absPath);
    return { bytes, mimeType: row.mimeType, title: row.title };
  } catch {
    return null;
  }
}

export async function updateCompanionGalleryItem(
  userId: number,
  itemId: number,
  patch: { isFavorite?: boolean; title?: string; category?: CompanionGalleryCategory; isReference?: boolean; referenceRole?: string | null }
): Promise<CompanionGalleryDTO | null> {
  const [existing] = await db
    .select()
    .from(companionGallery)
    .where(and(eq(companionGallery.id, itemId), eq(companionGallery.userId, userId)))
    .limit(1);
  if (!existing) return null;

  // If setting as companion reference, clear prior reference flag for same role
  if (patch.isReference && (patch.referenceRole || existing.referenceRole)) {
    const role = patch.referenceRole || existing.referenceRole || 'companion';
    await db
      .update(companionGallery)
      .set({ isReference: false })
      .where(
        and(
          eq(companionGallery.userId, userId),
          eq(companionGallery.companionId, existing.companionId),
          eq(companionGallery.referenceRole, role)
        )
      );
  }

  const [updated] = await db
    .update(companionGallery)
    .set({
      isFavorite: typeof patch.isFavorite === 'boolean' ? patch.isFavorite : existing.isFavorite,
      title: patch.title ? patch.title.trim().slice(0, 120) : existing.title,
      category: patch.category ?? existing.category,
      isReference: typeof patch.isReference === 'boolean' ? patch.isReference : existing.isReference,
      referenceRole: patch.referenceRole !== undefined ? patch.referenceRole : existing.referenceRole,
    })
    .where(and(eq(companionGallery.id, itemId), eq(companionGallery.userId, userId)))
    .returning();

  return updated ? toGalleryDTO(updated) : null;
}

export async function deleteCompanionGalleryItem(userId: number, itemId: number): Promise<boolean> {
  const [row] = await db
    .select()
    .from(companionGallery)
    .where(and(eq(companionGallery.id, itemId), eq(companionGallery.userId, userId)))
    .limit(1);
  if (!row) return false;

  if (row.storageKey) {
    try {
      await fs.unlink(resolveSafeGalleryPath(userId, row.storageKey));
    } catch {
      // ignore missing file
    }
  }

  await db
    .update(companionFamilyProfiles)
    .set({ referenceMediaId: null })
    .where(and(eq(companionFamilyProfiles.userId, userId), eq(companionFamilyProfiles.referenceMediaId, itemId)));

  await db
    .delete(companionGallery)
    .where(and(eq(companionGallery.id, itemId), eq(companionGallery.userId, userId)));
  return true;
}

export async function deleteAllGeneratedGalleryItems(userId: number, companionId: number): Promise<number> {
  const rows = await db
    .select()
    .from(companionGallery)
    .where(
      and(
        eq(companionGallery.userId, userId),
        eq(companionGallery.companionId, companionId),
        or(eq(companionGallery.source, 'generated'), eq(companionGallery.source, 'search'), eq(companionGallery.source, 'tts'), eq(companionGallery.source, 'song'))!
      )
    );

  for (const r of rows) {
    if (r.storageKey) {
      try {
        await fs.unlink(resolveSafeGalleryPath(userId, r.storageKey));
      } catch {
        // ignore
      }
    }
  }

  if (rows.length > 0) {
    await db
      .delete(companionGallery)
      .where(
        and(
          eq(companionGallery.userId, userId),
          eq(companionGallery.companionId, companionId),
          or(
            eq(companionGallery.source, 'generated'),
            eq(companionGallery.source, 'search'),
            eq(companionGallery.source, 'tts'),
            eq(companionGallery.source, 'song')
          )!
        )
      );
  }
  return rows.length;
}
