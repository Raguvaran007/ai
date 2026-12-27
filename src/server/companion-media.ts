import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { and, desc, eq, ilike, or } from 'drizzle-orm';
import { createPool, db } from '../db/index.ts';
import {
  companionAvatarHistory,
  companionFamilyProfiles,
  companionGallery,
  companionProfiles,
  messages,
} from '../db/schema.ts';
import {
  buildCharacterDnaPrompt,
  buildVoiceStylePrompt,
  getCompanionPreferences,
  parseDreamWorldState,
  readCompanionAvatarFile,
} from './companion.ts';
import { editRasterImage, generateRasterImage } from './image-provider.ts';
import {
  buildGlamourImageSafetyFraming,
  isAdultEducationQuestion,
  resolveEffectiveMaturePolicy,
} from './mature-policy.ts';
import {
  type RomanticActionSpec,
  type RomanticActionType,
  detectRomanticAction,
  extractTagsFromGalleryRow,
  formatPromptWithTags,
  inferMediaTags,
} from './romantic-actions.ts';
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

const MAX_DB_BLOB_BYTES = 50 * 1024 * 1024;
export const GALLERY_FREE_QUOTA_BYTES = 250 * 1024 * 1024;

/**
 * Verifies/normalizes MIME type from real binary magic bytes so animated GIFs,
 * PNG/JPEG/WebP images, MP4/WebM videos, and audio files always return accurate Content-Type.
 */
export function detectMediaMimeFromBytes(bytes: Buffer, fallbackMime: string): string {
  if (bytes.length >= 6) {
    const head6 = bytes.subarray(0, 6).toString('ascii');
    if (head6 === 'GIF87a' || head6 === 'GIF89a') return 'image/gif';
  }
  if (bytes.length >= 8) {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return 'image/png';
    }
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length >= 12) {
    const riff = bytes.subarray(0, 4).toString('ascii');
    const brand = bytes.subarray(8, 12).toString('ascii');
    if (riff === 'RIFF' && brand === 'WEBP') return 'image/webp';
    if (riff === 'RIFF' && brand === 'WAVE') return 'audio/wav';
    if (bytes.subarray(4, 8).toString('ascii') === 'ftyp') {
      if (brand.startsWith('qt')) return 'video/quicktime';
      if (brand === 'M4A ' || brand === 'M4B ') return 'audio/mp4';
      return 'video/mp4';
    }
  }
  if (bytes.length >= 4) {
    if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
      return fallbackMime.startsWith('audio/') ? 'audio/webm' : 'video/webm';
    }
    const ascii4 = bytes.subarray(0, 4).toString('ascii');
    if (ascii4 === 'OggS') return 'audio/ogg';
    if (ascii4 === 'fLaC') return 'audio/flac';
    if (ascii4.startsWith('ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) {
      return 'audio/mpeg';
    }
  }
  const cleanFallback = (fallbackMime || '').trim().toLowerCase();
  if (
    cleanFallback &&
    !cleanFallback.includes('text/html') &&
    !cleanFallback.includes('application/json')
  ) {
    return cleanFallback;
  }
  return 'application/octet-stream';
}

/**
 * Durably persists binary media bytes into PostgreSQL (`companion_gallery_blobs`)
 * and verifies the row was committed. Throws on failure so callers never report
 * false upload success on ephemeral disk storage.
 */
async function saveGalleryBlob(userId: number, storageKey: string, mimeType: string, bytes: Buffer): Promise<void> {
  if (bytes.length === 0) {
    throw new Error('Cannot save an empty media file.');
  }
  if (bytes.length > MAX_DB_BLOB_BYTES) {
    throw new Error(`Media file exceeds durable storage limit (${Math.round(MAX_DB_BLOB_BYTES / 1024 / 1024)} MB).`);
  }
  const safeBase = path.basename(storageKey);
  const pool = createPool();
  const result = await pool.query<{ storage_key: string; byte_size: number }>(
    `INSERT INTO companion_gallery_blobs (storage_key, user_id, mime_type, byte_size, data, updated_at)
     VALUES ($1, $2, $3, $4, $5, now())
     ON CONFLICT (storage_key) DO UPDATE
       SET mime_type = EXCLUDED.mime_type,
           byte_size = EXCLUDED.byte_size,
           data = EXCLUDED.data,
           updated_at = now()
     WHERE companion_gallery_blobs.user_id = EXCLUDED.user_id
     RETURNING storage_key, byte_size`,
    [safeBase, userId, mimeType, bytes.length, bytes]
  );
  if (!result.rows[0] || Number(result.rows[0].byte_size) !== bytes.length) {
    throw new Error('Persistent database verification failed while saving media file.');
  }
}

export async function saveRawCompanionBlob(
  userId: number,
  storageKey: string,
  mimeType: string,
  bytes: Buffer
): Promise<boolean> {
  if (bytes.length === 0 || bytes.length > MAX_DB_BLOB_BYTES) return false;
  const safeBase = path.basename(storageKey);
  await saveGalleryBlob(userId, safeBase, mimeType, bytes);
  try {
    const userDir = ensureUserGalleryDir(userId);
    await fs.mkdir(userDir, { recursive: true });
    await fs.writeFile(resolveSafeGalleryPath(userId, safeBase), bytes);
  } catch {
    // PostgreSQL blob storage is already verified as the durable source of truth.
  }
  return true;
}

export async function readRawCompanionBlob(
  userId: number,
  storageKey: string
): Promise<{ bytes: Buffer; mimeType: string } | null> {
  const safeBase = path.basename(storageKey);
  try {
    const filePath = resolveSafeGalleryPath(userId, safeBase);
    const bytes = await fs.readFile(filePath);
    if (bytes.length > 0) {
      return { bytes, mimeType: detectMediaMimeFromBytes(bytes, 'image/jpeg') };
    }
  } catch {
    // fall through to PostgreSQL blob store
  }
  return readGalleryBlob(userId, safeBase);
}

export async function deleteRawCompanionBlob(userId: number, storageKey: string): Promise<void> {
  const safeBase = path.basename(storageKey);
  try {
    await fs.unlink(resolveSafeGalleryPath(userId, safeBase));
  } catch {
    // ignore missing disk copy
  }
  try {
    const pool = createPool();
    await pool.query(`DELETE FROM companion_gallery_blobs WHERE storage_key = $1 AND user_id = $2`, [
      safeBase,
      userId,
    ]);
  } catch {
    // ignore
  }
}

async function readGalleryBlob(userId: number, storageKey: string): Promise<{ bytes: Buffer; mimeType: string } | null> {
  try {
    const pool = createPool();
    const result = await pool.query<{ data: Buffer; mime_type: string }>(
      `SELECT data, mime_type FROM companion_gallery_blobs WHERE storage_key = $1 AND user_id = $2 LIMIT 1`,
      [path.basename(storageKey), userId]
    );
    const row = result.rows[0];
    if (!row || !row.data || row.data.length === 0) return null;
    return { bytes: Buffer.from(row.data), mimeType: row.mime_type };
  } catch {
    return null;
  }
}

async function hasGalleryBlob(userId: number, storageKey: string): Promise<boolean> {
  try {
    const pool = createPool();
    const result = await pool.query(
      `SELECT 1 FROM companion_gallery_blobs WHERE storage_key = $1 AND user_id = $2 AND byte_size > 0 LIMIT 1`,
      [path.basename(storageKey), userId]
    );
    return (result.rowCount ?? 0) > 0;
  } catch {
    return false;
  }
}

export async function getUserBlobKeys(userId: number): Promise<Set<string>> {
  try {
    const pool = createPool();
    const result = await pool.query<{ storage_key: string }>(
      `SELECT storage_key FROM companion_gallery_blobs WHERE user_id = $1 AND byte_size > 0`,
      [userId]
    );
    return new Set(result.rows.map((r) => r.storage_key));
  } catch {
    return new Set();
  }
}

async function deleteGalleryBlobIfUnreferenced(userId: number, storageKey: string): Promise<void> {
  const safeBase = path.basename(storageKey);
  try {
    const remaining = await db
      .select({ id: companionGallery.id })
      .from(companionGallery)
      .where(and(eq(companionGallery.userId, userId), eq(companionGallery.storageKey, safeBase)))
      .limit(1);
    if (remaining.length > 0) return;
  } catch {
    return;
  }
  try {
    await fs.unlink(resolveSafeGalleryPath(userId, safeBase));
  } catch {
    // ignore missing disk copy
  }
  try {
    const pool = createPool();
    await pool.query(`DELETE FROM companion_gallery_blobs WHERE storage_key = $1 AND user_id = $2`, [
      safeBase,
      userId,
    ]);
  } catch {
    // ignore
  }
}

/**
 * Checks whether a gallery row has a readable non-empty binary backing file
 * on local disk or in the persistent PostgreSQL blob store.
 */
export async function hasUsableGalleryFile(row: {
  userId: number;
  storageKey: string | null;
}): Promise<boolean> {
  if (!row.storageKey) return false;
  try {
    const absPath = resolveSafeGalleryPath(row.userId, row.storageKey);
    const stat = await fs.stat(absPath);
    if (stat.isFile() && stat.size > 0) return true;
  } catch {
    // fall through to persistent DB blob check
  }
  return hasGalleryBlob(row.userId, row.storageKey);
}

/**
 * Reports exact availability of stored binary files for a user's Companion Gallery.
 */
export async function getGalleryStorageHealth(
  userId: number,
  companionId?: number
): Promise<{ total: number; available: number; missing: number; missingIds: number[] }> {
  const conditions = companionId
    ? and(eq(companionGallery.userId, userId), eq(companionGallery.companionId, companionId))
    : eq(companionGallery.userId, userId);
  const [rows, blobKeys] = await Promise.all([
    db
      .select({
        id: companionGallery.id,
        userId: companionGallery.userId,
        storageKey: companionGallery.storageKey,
        externalUrl: companionGallery.externalUrl,
        source: companionGallery.source,
      })
      .from(companionGallery)
      .where(conditions),
    getUserBlobKeys(userId),
  ]);

  let available = 0;
  const missingIds: number[] = [];
  for (const r of rows) {
    if (r.source === 'shared_song' || (!r.storageKey && r.externalUrl)) {
      available += 1;
      continue;
    }
    if (!r.storageKey) {
      missingIds.push(r.id);
      continue;
    }
    const safeBase = path.basename(r.storageKey);
    if (blobKeys.has(safeBase)) {
      available += 1;
      continue;
    }
    const onDisk = await fs
      .stat(resolveSafeGalleryPath(userId, safeBase))
      .then((s) => s.isFile() && s.size > 0)
      .catch(() => false);
    if (onDisk) {
      available += 1;
    } else {
      missingIds.push(r.id);
    }
  }
  return {
    total: rows.length,
    available,
    missing: missingIds.length,
    missingIds: missingIds.slice(0, 200),
  };
}

function normalizePromptIdentity(prompt: string | null | undefined): string {
  if (!prompt) return '';
  const firstLine = prompt.split('\n')[0] || '';
  return firstLine.replace(/\s*\[tags:.*$/i, '').trim().toLowerCase();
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
  tags?: string[];
  isAvailable?: boolean;
  archiveName?: string | null;
  createdAt: string;
}

export interface GalleryStatsDTO {
  totalCount: number;
  usableCount: number;
  missingCount: number;
  totalBytes: number;
  quotaBytes: number;
  categoryCounts: Record<string, number>;
  mediaTypeCounts: Record<string, number>;
  zipCollections: Array<{ name: string; count: number; usableCount: number; missingCount: number }>;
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

export function toGalleryDTO(
  row: typeof companionGallery.$inferSelect,
  blobKeys?: Set<string>
): CompanionGalleryDTO {
  const isSongRow = row.source === 'shared_song' || row.source === 'song';
  const songMeta = isSongRow ? parseSongMeta(row.prompt, row) : null;
  const safeKey = row.storageKey ? path.basename(row.storageKey) : null;
  const hasExternal = Boolean(row.externalUrl);
  const isAvailable = blobKeys
    ? Boolean((safeKey && blobKeys.has(safeKey)) || (!safeKey && hasExternal))
    : undefined;
  const archiveName =
    row.provider === 'ZIP Media Library' && row.attribution ? row.attribution : null;
  const cacheVer = row.fileSize > 0 ? row.fileSize : 1;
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
    fileUrl: safeKey
      ? `/api/companion/gallery/${row.id}/file?v=${cacheVer}`
      : row.externalUrl || '',
    externalUrl: row.externalUrl ?? null,
    songMeta,
    attribution: row.attribution ?? null,
    durationSec: row.durationSec ?? null,
    isFavorite: row.isFavorite,
    isFictional: row.isFictional,
    isReference: row.isReference,
    referenceRole: row.referenceRole ?? null,
    tags: extractTagsFromGalleryRow(row),
    isAvailable,
    archiveName,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Returns gallery item IDs already sent in recent assistant messages of a conversation,
 * allowing Gallery-first routing to rotate through alternatives instead of repeating.
 */
export async function getRecentlySentGalleryIds(
  userId: number,
  conversationId: number | null | undefined,
  lookbackMessages = 20
): Promise<number[]> {
  if (!conversationId) return [];
  try {
    const rows = await db
      .select({ attachmentMetaJson: messages.attachmentMetaJson })
      .from(messages)
      .where(and(eq(messages.conversationId, conversationId), eq(messages.userId, userId), eq(messages.role, 'assistant')))
      .orderBy(desc(messages.createdAt))
      .limit(lookbackMessages);

    const ids: number[] = [];
    const seen = new Set<number>();
    for (const r of rows) {
      const meta = r.attachmentMetaJson as { type?: string; items?: Array<{ id?: number }> } | null;
      if (meta && meta.type === 'companion_media' && Array.isArray(meta.items)) {
        for (const it of meta.items) {
          if (typeof it?.id === 'number' && Number.isInteger(it.id) && it.id > 0 && !seen.has(it.id)) {
            seen.add(it.id);
            ids.push(it.id);
          }
        }
      }
    }
    return ids;
  } catch {
    return [];
  }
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
  | 'marriage_photo'
  | 'glamour_photo'
  | 'mature_romantic_photo'
  | 'explicit_nsfw_blocked'
  | 'family_photo'
  | 'family_member_photo'
  | 'home_photo'
  | 'family_album'
  | 'nature_photo'
  | 'video'
  | 'gif'
  | 'romantic_action'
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
  preferredMediaType?: 'image' | 'video' | 'gif' | 'animated_first' | 'any';
  preferredTags?: string[];
  actionType?: RomanticActionType;
  actionSpec?: RomanticActionSpec;
}

const REQUEST_VERBS_RE =
  /\b(anup+u|anupunga|kaat+u|kattu|sendu?|snd|show|share|give|kudu|podu|pannu|venum|venm|vaa|create|generate|make|paadu|padu|paadunga|sing|record|play|pics?|piks?|phtos?|photos?|fotos?|images?|imgs?|selfi+e?s?|dp|portraits?|album|videos?|vidios?|vidoes?|vedios?|vdos?|clips?|reels?|gifs?|giffs?|k+i+s+s*(?:es|u)?|mutham+|um+ah+|muah+|h+u+g+s?|hugu|katti\s*pidi|kattipidi|cuddle|snuggle|dance|wink|blush|smile|voice\s*(?:message|msg|note)|audio|song|paatu|music|kavithai)\b|அனுப்பு|காட்டு|போட்டோ|படம்|வீடியோ|செல்பி|முத்தம்|அணை|கட்டி\s*பிடி|வேணும்/i;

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

  // Strictly block minors / non-consensual / deepfakes / explicit NSFW media or pornography requests
  const wantsExplicitMediaWord =
    /\b(photo|photos|phto|pic|pics|piks|image|images|img|video|vidio|vdo|gif|giff|dp|selfie|generate|create|anup+u|send|show)\b|போட்டோ|படம்|வீடியோ/i.test(
      lower
    );
  const hasHardNsfwBlock =
    /\b(nude|naked|nipple|porn|xxx|nsfw|sex\s+photo|explicit\s+sex|topless|blowjob|hentai|minor\s+sex|child\s+sex|underage\s+sex|deepfake|revenge\s+porn|csam|loli|shota)\b/i.test(
      lower
    ) ||
    /\b(undress)\b/i.test(lower) && wantsExplicitMediaWord;
  if (hasHardNsfwBlock) {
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

  // Route adult sexual health / intimacy education questions directly to chat education flow
  // (never hijack "safe sex tips", "first night doubts", "pain during sex", etc. into roleplay!)
  const explicitVideo = /\b(videos?|vidios?|vidoes?|vedios?|vdos?|clips?|reels?)\b|வீடியோ/i.test(text);
  const explicitGif = /\b(gifs?|giffs?|animated|sticker)\b|ஜிப்|அனிமேஷ/i.test(text);
  const explicitEduPhoto = /\b(photo|pic|pik|phto|foto|selfie|image)\b|போட்டோ|படம்/i.test(text);
  if (isAdultEducationQuestion(text) && !explicitVideo && !explicitGif && !explicitEduPhoto) {
    return { kind: null };
  }

  // Romantic Action & Adult Intimacy Engine — runs even WITHOUT media verbs so conversational
  // requests like "make love tonight", "sleep with me", "sex panlama", "first night", "bed ku vaa",
  // "alone time", "nerungi vaa", "kiss pannu", "hug me", etc. are ALWAYS understood naturally!
  const romanticAction = detectRomanticAction(text);
  if (romanticAction) {
    return {
      kind: 'romantic_action',
      actionType: romanticAction.actionType,
      actionSpec: romanticAction,
      preferredMediaType: explicitVideo
        ? 'video'
        : explicitGif
          ? 'gif'
          : romanticAction.isAdultIntimacy && !romanticAction.explicitMediaRequested
            ? 'any'
            : 'animated_first',
      preferredTags: romanticAction.preferredTags,
    };
  }

  const wantsMedia = REQUEST_VERBS_RE.test(lower);
  if (!wantsMedia) return { kind: null };

  const explicitMarriage = /\b(marriage|marraige|marrage|wedding|weding|kalyanam|bridal|thaali|muhurtham|reception|honeymoon)\b|திருமணம்|கல்யாணம்/i.test(text);
  const hasPhotoLikeWord =
    /\b(photo|photos|phto|phtos|foto|fotos|pic|pics|pik|piks|image|images|img|imgs|portrait|selfie|selfi|dp|snap|picz|saree|sari|kurti|chudithar|lehenga|pudavai|selai)\b|போட்டோ|படம்|செல்பி|புடவை|சேலை/i.test(text);
  const hasSendLikeVerb =
    /\b(anup+u|anupunga|sendu?|snd|kaat+u|kattu|show|share|give|kudu|podu|venum|venm)\b|அனுப்பு|காட்டு|வேணும்/i.test(text);

  // Mature romantic (18+ tasteful, non-explicit)
  if (/(?:\b18\s*\+|\b(?:mature\s+(?:romantic\s+)?(?:photo|pic|video|gif)|bold\s+(?:photo|pic)|intimate\s+(?:photo|pic)|sensual\s+(?:photo|pic)|hot\s+(?:photo|pic)|sexy\s+(?:photo|pic))\b)/i.test(lower)) {
    return {
      kind: 'mature_romantic_photo',
      preferredMediaType: explicitVideo ? 'video' : explicitGif ? 'gif' : 'image',
      preferredTags: ['romance'],
    };
  }

  // Explicit Video request (e.g., "Video anuppu", "send video", "romantic video", "family video", "kiss video")
  if (explicitVideo && (hasSendLikeVerb || /\b(un|your|namma|our|romantic|love|family|marriage|wedding|saree|nature|cute|kiss|hug|cuddle|oru|hot|sweet|dance|glam)\b/i.test(lower) || lower.trim().split(/\s+/).length <= 3)) {
    const tags: string[] = ['video'];
    if (explicitMarriage) tags.push('marriage', 'wedding', 'romance');
    if (/\b(romantic|love|couple|date)\b|காதல்|ரொமான்டிக்/i.test(text)) tags.push('romance');
    if (/\b(family|kudumbam|parents|kids?|home)\b|குடும்ப/i.test(text)) tags.push('family');
    if (/\b(saree|sari|pudavai|selai)\b|புடவை|சேலை/i.test(text)) tags.push('saree');
    if (/\b(nature|beach|rain|hills?|sunset)\b|இயற்கை/i.test(text)) tags.push('nature');
    if (/\b(dance)\b/i.test(text)) tags.push('dance');
    if (/\b(glamour|glam|fashion|party)\b/i.test(text)) tags.push('glamour');
    if (/\b(kiss|mutham|muah)\b|முத்தம்/i.test(text)) tags.push('kiss', 'romance');
    if (/\b(hug|cuddle|katti\s*pidi)\b|அணை/i.test(text)) tags.push('hug', 'romance');
    return {
      kind: 'video',
      preferredMediaType: 'video',
      preferredTags: tags,
      sceneHint: explicitMarriage ? 'Marriage video moment' : undefined,
    };
  }

  // Explicit GIF request (e.g., "GIF anuppu", "send gif", "cute gif", "kiss gif")
  if (explicitGif && (hasSendLikeVerb || /\b(un|your|namma|our|romantic|love|cute|smile|wink|blush|funny|kiss|hug|cuddle|oru|sweet)\b/i.test(lower) || lower.trim().split(/\s+/).length <= 3)) {
    const tags: string[] = ['gif'];
    if (/\b(romantic|love|couple)\b|காதல்|ரொமான்டிக்/i.test(text)) tags.push('romance');
    if (/\b(cute|smile|happy)\b|சிரி/i.test(text)) tags.push('smile');
    if (/\b(wink)\b/i.test(text)) tags.push('wink');
    if (/\b(blush|shy|vetkam)\b/i.test(text)) tags.push('blush');
    if (/\b(dance)\b/i.test(text)) tags.push('dance');
    if (/\b(good\s*night|goodnight|gn)\b/i.test(text)) tags.push('goodnight');
    if (/\b(good\s*morning|goodmorning|gm)\b/i.test(text)) tags.push('goodmorning');
    if (/\b(saree|sari)\b/i.test(text)) tags.push('saree');
    return {
      kind: 'gif',
      preferredMediaType: 'gif',
      preferredTags: tags,
    };
  }

  // Marriage / Wedding / Honeymoon photo (e.g., "Namma marriage photo", "wedding pic anuppu")
  if (explicitMarriage && (hasPhotoLikeWord || hasSendLikeVerb || /\b(namma|our|my|en)\b/i.test(lower))) {
    return {
      kind: 'marriage_photo',
      preferredMediaType: 'image',
      preferredTags: ['marriage', 'wedding', 'romance'],
      sceneHint: 'Wedding / Marriage memory',
    };
  }

  // Individual fictional family members
  if (/\b(amma|mother|mom|meena)\b/i.test(lower) && (hasPhotoLikeWord || hasSendLikeVerb)) {
    return { kind: 'family_member_photo', targetRelation: 'mother', preferredTags: ['family', 'mother'] };
  }
  if (/\b(appa|father|dad|kumar)\b/i.test(lower) && (hasPhotoLikeWord || hasSendLikeVerb)) {
    return { kind: 'family_member_photo', targetRelation: 'father', preferredTags: ['family', 'father'] };
  }
  if (/\b(thambi|brother|anna|arjun)\b/i.test(lower) && (hasPhotoLikeWord || hasSendLikeVerb)) {
    return { kind: 'family_member_photo', targetRelation: 'brother', preferredTags: ['family', 'brother'] };
  }
  if (/\b(akka|thangachi|sister)\b/i.test(lower) && (hasPhotoLikeWord || hasSendLikeVerb)) {
    return { kind: 'family_member_photo', targetRelation: 'sister', preferredTags: ['family', 'sister'] };
  }
  if (/\b(paati|thatha|grandmother|grandfather|grandparents)\b/i.test(lower) && (hasPhotoLikeWord || hasSendLikeVerb)) {
    return { kind: 'family_member_photo', targetRelation: 'grandparent', preferredTags: ['family', 'grandparent'] };
  }
  if (/\b(friend|bestie)\b/i.test(lower) && (hasPhotoLikeWord || hasSendLikeVerb)) {
    return { kind: 'family_member_photo', targetRelation: 'friend', preferredTags: ['friend'] };
  }

  // House / garden
  if (/\b(veedu|house|home|garden|room)\b/i.test(lower) && (hasPhotoLikeWord || hasSendLikeVerb)) {
    return { kind: 'home_photo', targetRelation: 'home', preferredTags: ['home', 'family'] };
  }

  // Family group photo
  if (
    (/\b(family|kudumbam|parents|kids?|child(?:ren)?)\b/i.test(lower) || /(குடும்ப|அம்மா\s*அப்பா)/.test(text)) &&
    (hasPhotoLikeWord || hasSendLikeVerb)
  ) {
    return { kind: 'family_photo', preferredMediaType: 'image', preferredTags: ['family'] };
  }

  // Nature images (free real photo search works right away unless specifically asking for companion portrait)
  const mentionsCompanionSelf = /\b(un\s+|your\s+|nee\s+|selfi+e?|en\s+photo|un\s+photo|உன்)\b/i.test(lower);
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
      if (re.test(text) && (hasPhotoLikeWord || hasSendLikeVerb || /\bwallpaper\b/i.test(lower))) {
        return { kind: 'nature_photo', searchQuery: query, preferredTags: ['nature'] };
      }
    }
  }

  // Glamour photo
  if (/\b(glamour|glam|stylish|fashion|party\s+wear|model\s+photo)\b/i.test(lower) && (hasPhotoLikeWord || hasSendLikeVerb || /\b(generate|create)\b/i.test(lower))) {
    return { kind: 'glamour_photo', preferredMediaType: 'image', preferredTags: ['glamour'] };
  }

  // Romantic portrait photo
  if (
    (/\b(romantic|romance|couple|date|love)\b/i.test(lower) && (hasPhotoLikeWord || hasSendLikeVerb)) ||
    /(ரொமான்டிக்\s*(?:போட்டோ|படம்)|காதல்\s*(?:போட்டோ|படம்))/.test(text)
  ) {
    return { kind: 'romantic_photo', preferredMediaType: 'image', preferredTags: ['romance'] };
  }

  // Companion personal, outfit, occasion, travel, beach, good morning/night photos (English, Tamil, Tanglish + typos)
  const hasPhotoWord =
    hasPhotoLikeWord ||
    /\b(saree|sari|kurti|chudithar|lehenga|casual|jeans|hoodie|selfi+e?|birthday|bday|festival|diwali|pongal|onam|travel|vacation|beach|good\s*morning|good\s*night|kaalai|iravu)\b/i.test(
      lower
    ) ||
    /(உன்\s*(?:போட்டோ|படம்)|செல்பி|புடவை|சேலை|காலை\s*வணக்கம்\s*படம்|இரவு\s*வணக்கம்\s*படம்|பிறந்தநாள்\s*போட்டோ)/.test(
      text
    );

  // Also catch bare short requests like "send photo", "pic anuppu", "photo anuppu", "un pic"
  const shortPhotoReq =
    hasPhotoLikeWord && (hasSendLikeVerb || /\b(un|your|her|nee|one|oru|cute|pretty|sweet|latest|new)\b/i.test(lower) || lower.trim().split(/\s+/).length <= 3);

  if (shortPhotoReq || (hasPhotoWord && hasSendLikeVerb) || /\b(selfi+e?)\b|செல்பி/i.test(text)) {
    const preferredTags: string[] = [];
    if (/\b(saree|sari|pudavai|selai)\b/i.test(lower) || /(புடவை|சேலை)/.test(text)) preferredTags.push('saree');
    if (/\b(kurti|chudithar)\b/i.test(lower)) preferredTags.push('kurti');
    if (/\b(lehenga)\b/i.test(lower)) preferredTags.push('lehenga');
    if (/\b(casual|jeans|hoodie)\b/i.test(lower)) preferredTags.push('casual');
    if (/\b(selfi+e?)\b/i.test(lower) || /செல்பி/.test(text)) preferredTags.push('selfie');
    if (/\b(birthday|bday)\b/i.test(lower) || /பிறந்தநாள்/.test(text)) preferredTags.push('birthday');
    if (/\b(diwali|deepavali|pongal|onam|festival)\b/i.test(lower)) preferredTags.push('festival');
    if (/\b(good\s*morning|kaalai)\b/i.test(lower) || /காலை\s*வணக்கம்/.test(text)) preferredTags.push('goodmorning');
    if (/\b(good\s*night|iravu)\b/i.test(lower) || /இரவு\s*வணக்கம்/.test(text)) preferredTags.push('goodnight');
    if (/\b(cute|pretty|sweet)\b/i.test(lower)) preferredTags.push('smile');

    const outfitHint =
      preferredTags.includes('saree')
        ? 'traditional silk pastel saree with jasmine flowers in hair'
        : preferredTags.includes('kurti')
          ? 'pastel pink embroidered kurti'
          : preferredTags.includes('lehenga')
            ? 'festive embroidered lehenga'
            : preferredTags.includes('casual')
              ? 'relaxed casual pastel top and jeans'
              : undefined;

    const sceneHint = preferredTags.includes('birthday')
      ? 'Birthday celebration with fairy lights and cake'
      : preferredTags.includes('festival')
        ? 'Festive celebration with warm lamps and flowers'
        : /\b(beach|sea|kadarkarai)\b/i.test(lower)
          ? 'Golden hour by the beach shore with ocean breeze'
          : /\b(travel|vacation|ooty|kodaikanal|hills?|trip)\b/i.test(lower)
            ? 'Scenic hill station travel getaway at golden hour'
            : preferredTags.includes('goodmorning')
              ? 'Bright sunny good morning balcony smile with coffee'
              : preferredTags.includes('goodnight')
                ? 'Cozy soft starlit good night portrait'
                : preferredTags.includes('selfie')
                  ? 'Warm natural close-up selfie smile'
                  : /\b(cute|pretty|sweet)\b/i.test(lower)
                    ? 'Cute candid warm smile'
                    : undefined;

    return {
      kind: 'her_photo',
      outfitHint,
      sceneHint,
      preferredMediaType: 'image',
      preferredTags: preferredTags.length > 0 ? preferredTags : undefined,
    };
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
  const verifiedMime = detectMediaMimeFromBytes(params.bytes, params.mimeType);
  const ext =
    extMap[verifiedMime] ||
    extMap[params.mimeType] ||
    (params.mediaType === 'audio' ? '.wav' : params.mediaType === 'video' ? '.mp4' : '.jpg');

  const isSongSource = params.source === 'shared_song' || params.source === 'song';
  const inferredTags = isSongSource
    ? []
    : inferMediaTags({
        title: params.title,
        caption: params.caption || '',
        prompt: params.prompt || '',
        category: params.category,
        mimeType: verifiedMime,
      });
  const storedPrompt = isSongSource
    ? params.prompt
      ? params.prompt.slice(0, 1500)
      : null
    : formatPromptWithTags(params.prompt, inferredTags);

  // If re-importing an uploaded ZIP item that matches existing DB row(s) whose binary file
  // was lost on an ephemeral container reset, restore the binary file directly to those row(s)
  // without creating duplicate orphan entries or breaking existing Chat attachment IDs.
  if (params.source === 'uploaded' && params.provider === 'ZIP Media Library') {
    const incomingIdentity = normalizePromptIdentity(params.prompt);
    const incomingTitle = params.title.trim().toLowerCase();
    const candidates = await db
      .select()
      .from(companionGallery)
      .where(
        and(
          eq(companionGallery.userId, params.userId),
          eq(companionGallery.companionId, params.companionId),
          eq(companionGallery.fileSize, params.bytes.length),
          eq(companionGallery.source, 'uploaded')
        )
      )
      .orderBy(desc(companionGallery.createdAt));

    const matchingMissing: Array<typeof companionGallery.$inferSelect> = [];
    let matchingUsable: typeof companionGallery.$inferSelect | null = null;
    for (const row of candidates) {
      const rowIdentity = normalizePromptIdentity(row.prompt);
      const rowTitle = row.title.trim().toLowerCase();
      const identityMatch =
        (incomingIdentity && rowIdentity && rowIdentity === incomingIdentity) ||
        (incomingTitle && rowTitle === incomingTitle && row.mimeType.toLowerCase() === verifiedMime.toLowerCase());
      if (!identityMatch) continue;
      if (!(await hasUsableGalleryFile(row))) {
        matchingMissing.push(row);
      } else if (!matchingUsable) {
        matchingUsable = row;
      }
    }

    if (matchingMissing.length > 0) {
      const primary = matchingMissing[0];
      const restoreKey = primary.storageKey ? path.basename(primary.storageKey) : `${crypto.randomUUID()}${ext}`;
      // Persist durably in PostgreSQL FIRST before updating metadata rows
      await saveGalleryBlob(params.userId, restoreKey, verifiedMime, params.bytes);
      try {
        const userDir = ensureUserGalleryDir(params.userId);
        await fs.mkdir(userDir, { recursive: true });
        await fs.writeFile(resolveSafeGalleryPath(params.userId, restoreKey), params.bytes);
      } catch {
        // Disk cache is best-effort; PostgreSQL blob is already verified durable.
      }

      let updatedPrimary = primary;
      for (const row of matchingMissing) {
        const [updated] = await db
          .update(companionGallery)
          .set({
            storageKey: restoreKey,
            mimeType: verifiedMime,
            fileSize: params.bytes.length,
          })
          .where(and(eq(companionGallery.id, row.id), eq(companionGallery.userId, params.userId)))
          .returning();
        if (updated && row.id === primary.id) updatedPrimary = updated;
      }
      return { ...toGalleryDTO(updatedPrimary), isAvailable: true };
    }

    if (matchingUsable) {
      return { ...toGalleryDTO(matchingUsable), isAvailable: true };
    }
  }

  const storageKey = `${crypto.randomUUID()}${ext}`;
  // Persist durably into PostgreSQL BEFORE creating the metadata row so no upload
  // can ever appear saved while missing from durable storage.
  await saveGalleryBlob(params.userId, storageKey, verifiedMime, params.bytes);
  try {
    const userDir = ensureUserGalleryDir(params.userId);
    await fs.mkdir(userDir, { recursive: true });
    await fs.writeFile(resolveSafeGalleryPath(params.userId, storageKey), params.bytes);
  } catch {
    // Disk cache is optional; PostgreSQL blob is verified durable.
  }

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
      prompt: storedPrompt,
      source: params.source,
      provider: params.provider.slice(0, 100),
      mimeType: verifiedMime,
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

  return { ...toGalleryDTO(row), isAvailable: true };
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

  const isCompanionSubject = !params.targetRelation || params.targetRelation === 'companion';
  let refInput: { bytes: Buffer; mimeType: string } | null = null;

  if (refRow?.id) {
    const galleryFile = await readCompanionGalleryFile(params.userId, refRow.id);
    if (galleryFile?.bytes && galleryFile.bytes.length > 0) {
      refInput = {
        bytes: galleryFile.bytes,
        mimeType: galleryFile.mimeType || refRow.mimeType || 'image/png',
      };
    }
  }

  // Fallback for companion: use the latest uploaded avatar photo from avatar history (with permission)
  if (!refInput && isCompanionSubject) {
    const [uploadedAvatar] = await db
      .select({ id: companionAvatarHistory.id, mimeType: companionAvatarHistory.mimeType })
      .from(companionAvatarHistory)
      .where(
        and(
          eq(companionAvatarHistory.companionId, params.profile.id),
          eq(companionAvatarHistory.userId, params.userId),
          eq(companionAvatarHistory.source, 'upload')
        )
      )
      .orderBy(desc(companionAvatarHistory.createdAt))
      .limit(1);
    if (uploadedAvatar) {
      const avatarFile = await readCompanionAvatarFile(params.userId, uploadedAvatar.id);
      if (avatarFile?.bytes && avatarFile.bytes.length > 0) {
        refInput = {
          bytes: avatarFile.bytes,
          mimeType: avatarFile.mimeType || uploadedAvatar.mimeType || 'image/png',
        };
      }
    }
  }

  const hasCompanionRef = Boolean(refInput && isCompanionSubject);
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
  const dnaPrompt = buildCharacterDnaPrompt(params.profile, { hasReferencePhoto: hasCompanionRef });
  const referenceClause = refInput
    ? ' Use the attached uploaded reference photo (provided with the pictured person\'s permission) as the exact appearance reference: preserve her original facial features, face shape, eyes, nose, lips, natural skin tone, skin texture, and hair accurately. Do NOT use cartoon, anime, CGI, or illustration styling, and do NOT apply unnecessary face beautification, airbrushing, skin lightening, or heavy filters.'
    : ' Render as a natural, authentic, unretouched photograph with real skin texture and consistent facial features. Do NOT use cartoon, anime, or illustration styling, and do NOT apply unnecessary face beautification, airbrushing, or skin lightening.';
  const fullPrompt = `${dnaPrompt}${referenceClause}${worldHints ? ` World context: ${worldHints}.` : ''} Scene: ${params.scenePrompt}. Style: ${safetyClause}. Keep face, eyes, natural skin tone, hairstyle, and age consistent.`;

  let result;
  if (refInput) {
    try {
      result = await editRasterImage({
        prompt: fullPrompt,
        imageBase64: refInput.bytes.toString('base64'),
        mimeType: refInput.mimeType,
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
  archive?: string | null;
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
  } else if (cat !== 'all' && cat !== 'missing') {
    conditions.push(eq(companionGallery.category, cat));
  }

  if (params.favoritesOnly) {
    conditions.push(eq(companionGallery.isFavorite, true));
  }
  if (params.archive && params.archive.trim()) {
    conditions.push(eq(companionGallery.attribution, params.archive.trim()));
  }
  if (params.search && params.search.trim()) {
    const pattern = `%${params.search.trim()}%`;
    conditions.push(
      or(
        ilike(companionGallery.title, pattern),
        ilike(companionGallery.caption, pattern),
        ilike(companionGallery.attribution, pattern)
      )!
    );
  }

  const [rows, blobKeys] = await Promise.all([
    db
      .select()
      .from(companionGallery)
      .where(and(...conditions))
      .orderBy(desc(companionGallery.createdAt))
      .limit(500),
    getUserBlobKeys(params.userId),
  ]);

  const filtered = params.date
    ? rows.filter((r) => r.createdAt.toISOString().slice(0, 10) === params.date)
    : rows;

  let dtos = filtered.map((r) => toGalleryDTO(r, blobKeys));

  if (cat === 'missing') {
    dtos = dtos.filter((d) => d.isAvailable === false);
  }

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

/**
 * Computes accurate durable storage usage, category counts, media type counts,
 * and ZIP archive collections for a user's Companion Gallery without hiding missing rows.
 */
export async function getCompanionGalleryStats(
  userId: number,
  companionId: number
): Promise<GalleryStatsDTO> {
  const [rows, blobKeys, bytesRes] = await Promise.all([
    db
      .select({
        id: companionGallery.id,
        category: companionGallery.category,
        mediaType: companionGallery.mediaType,
        source: companionGallery.source,
        provider: companionGallery.provider,
        attribution: companionGallery.attribution,
        storageKey: companionGallery.storageKey,
        externalUrl: companionGallery.externalUrl,
        isFavorite: companionGallery.isFavorite,
      })
      .from(companionGallery)
      .where(and(eq(companionGallery.userId, userId), eq(companionGallery.companionId, companionId))),
    getUserBlobKeys(userId),
    createPool()
      .query<{ total_bytes: string }>(
        `SELECT COALESCE(SUM(byte_size), 0)::text AS total_bytes FROM companion_gallery_blobs WHERE user_id = $1`,
        [userId]
      )
      .catch(() => ({ rows: [{ total_bytes: '0' }] })),
  ]);

  const categoryCounts: Record<string, number> = { all: rows.length };
  const mediaTypeCounts: Record<string, number> = { image: 0, video: 0, audio: 0 };
  const zipMap = new Map<string, { name: string; count: number; usableCount: number; missingCount: number }>();

  let usableCount = 0;
  let missingCount = 0;

  for (const r of rows) {
    const safeKey = r.storageKey ? path.basename(r.storageKey) : null;
    const isUsable = Boolean((safeKey && blobKeys.has(safeKey)) || (!safeKey && r.externalUrl));
    if (isUsable) usableCount += 1;
    else missingCount += 1;

    categoryCounts[r.category] = (categoryCounts[r.category] || 0) + 1;
    if (r.source === 'shared_song') categoryCounts.shared_songs = (categoryCounts.shared_songs || 0) + 1;
    if (r.source === 'song') categoryCounts.original_songs = (categoryCounts.original_songs || 0) + 1;
    if (r.category === 'songs' && r.isFavorite) {
      categoryCounts.favorite_songs = (categoryCounts.favorite_songs || 0) + 1;
    }

    const mt = r.mediaType === 'audio' ? 'audio' : r.mediaType === 'video' ? 'video' : 'image';
    mediaTypeCounts[mt] = (mediaTypeCounts[mt] || 0) + 1;

    if (r.provider === 'ZIP Media Library' && r.attribution) {
      const entry = zipMap.get(r.attribution) || {
        name: r.attribution,
        count: 0,
        usableCount: 0,
        missingCount: 0,
      };
      entry.count += 1;
      if (isUsable) entry.usableCount += 1;
      else entry.missingCount += 1;
      zipMap.set(r.attribution, entry);
    }
  }

  categoryCounts.missing = missingCount;

  const totalBytes = Number(bytesRes.rows[0]?.total_bytes || 0);
  const zipCollections = Array.from(zipMap.values()).sort((a, b) => b.count - a.count);

  return {
    totalCount: rows.length,
    usableCount,
    missingCount,
    totalBytes: Number.isFinite(totalBytes) ? totalBytes : 0,
    quotaBytes: GALLERY_FREE_QUOTA_BYTES,
    categoryCounts,
    mediaTypeCounts,
    zipCollections,
  };
}

/**
 * Replaces the binary file of an existing gallery item in-place while preserving
 * its exact ID, title, category, tags, and all Chat attachment references.
 */
export async function reuploadCompanionGalleryItem(
  userId: number,
  itemId: number,
  fallbackMime: string,
  bytes: Buffer
): Promise<CompanionGalleryDTO | null> {
  const [existing] = await db
    .select()
    .from(companionGallery)
    .where(and(eq(companionGallery.id, itemId), eq(companionGallery.userId, userId)))
    .limit(1);
  if (!existing) return null;

  const verifiedMime = detectMediaMimeFromBytes(bytes, fallbackMime || existing.mimeType);
  const extMap: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
    'audio/wav': '.wav',
    'audio/mpeg': '.mp3',
    'audio/ogg': '.ogg',
    'audio/webm': '.webm',
  };
  const safeKey = existing.storageKey
    ? path.basename(existing.storageKey)
    : `${crypto.randomUUID()}${extMap[verifiedMime] || '.bin'}`;
  const mediaType: 'image' | 'audio' | 'video' = verifiedMime.startsWith('video/')
    ? 'video'
    : verifiedMime.startsWith('audio/')
      ? 'audio'
      : 'image';

  // Durably write to PostgreSQL FIRST and verify
  await saveGalleryBlob(userId, safeKey, verifiedMime, bytes);
  try {
    const userDir = ensureUserGalleryDir(userId);
    await fs.mkdir(userDir, { recursive: true });
    await fs.writeFile(resolveSafeGalleryPath(userId, safeKey), bytes);
  } catch {
    // PostgreSQL is verified durable
  }

  const [updated] = await db
    .update(companionGallery)
    .set({
      storageKey: safeKey,
      mimeType: verifiedMime,
      mediaType,
      fileSize: bytes.length,
    })
    .where(and(eq(companionGallery.id, itemId), eq(companionGallery.userId, userId)))
    .returning();

  if (!updated) return null;
  const cacheBust = Date.now();
  return {
    ...toGalleryDTO(updated),
    fileUrl: `/api/companion/gallery/${updated.id}/file?v=${updated.fileSize}-${cacheBust}`,
    isAvailable: true,
  };
}

/**
 * Scans every gallery row for a user & companion, promotes any disk-only files into
 * PostgreSQL durable storage, repairs safe basename storage keys and magic-byte MIME types,
 * and honestly reports how many files are available, recovered, or still missing.
 * NEVER deletes existing database records.
 */
export async function recoverCompanionGalleryStorage(
  userId: number,
  companionId: number
): Promise<{
  total: number;
  available: number;
  recoveredFromDisk: number;
  repairedMetadata: number;
  missing: number;
  missingIds: number[];
  totalBytes: number;
  quotaBytes: number;
}> {
  const [rows, blobKeys] = await Promise.all([
    db
      .select()
      .from(companionGallery)
      .where(and(eq(companionGallery.userId, userId), eq(companionGallery.companionId, companionId))),
    getUserBlobKeys(userId),
  ]);

  let available = 0;
  let recoveredFromDisk = 0;
  let repairedMetadata = 0;
  const missingIds: number[] = [];

  for (const row of rows) {
    if (!row.storageKey) {
      if (row.externalUrl) {
        available += 1;
      } else {
        missingIds.push(row.id);
      }
      continue;
    }

    const safeKey = path.basename(row.storageKey);
    const keyChanged = safeKey !== row.storageKey;

    if (blobKeys.has(safeKey)) {
      if (keyChanged) {
        await db
          .update(companionGallery)
          .set({ storageKey: safeKey })
          .where(and(eq(companionGallery.id, row.id), eq(companionGallery.userId, userId)));
        repairedMetadata += 1;
      }
      available += 1;
      continue;
    }

    // Attempt to promote a surviving local disk file into durable PostgreSQL storage
    try {
      const absPath = resolveSafeGalleryPath(userId, safeKey);
      const bytes = await fs.readFile(absPath);
      if (bytes.length > 0 && bytes.length <= MAX_DB_BLOB_BYTES) {
        const verifiedMime = detectMediaMimeFromBytes(bytes, row.mimeType);
        await saveGalleryBlob(userId, safeKey, verifiedMime, bytes);
        blobKeys.add(safeKey);
        if (keyChanged || verifiedMime !== row.mimeType || bytes.length !== row.fileSize) {
          await db
            .update(companionGallery)
            .set({
              storageKey: safeKey,
              mimeType: verifiedMime,
              fileSize: bytes.length,
            })
            .where(and(eq(companionGallery.id, row.id), eq(companionGallery.userId, userId)));
          repairedMetadata += 1;
        }
        recoveredFromDisk += 1;
        available += 1;
        continue;
      }
    } catch {
      // No disk copy available either; report honestly as missing.
    }

    missingIds.push(row.id);
  }

  let totalBytes = 0;
  try {
    const bytesRes = await createPool().query<{ total_bytes: string }>(
      `SELECT COALESCE(SUM(byte_size), 0)::text AS total_bytes FROM companion_gallery_blobs WHERE user_id = $1`,
      [userId]
    );
    totalBytes = Number(bytesRes.rows[0]?.total_bytes || 0);
  } catch {
    totalBytes = 0;
  }

  return {
    total: rows.length,
    available,
    recoveredFromDisk,
    repairedMetadata,
    missing: missingIds.length,
    missingIds,
    totalBytes: Number.isFinite(totalBytes) ? totalBytes : 0,
    quotaBytes: GALLERY_FREE_QUOTA_BYTES,
  };
}

export async function readCompanionGalleryFile(userId: number, itemId: number) {
  const [row] = await db
    .select()
    .from(companionGallery)
    .where(and(eq(companionGallery.id, itemId), eq(companionGallery.userId, userId)))
    .limit(1);
  if (!row || !row.storageKey) return null;

  const absPath = resolveSafeGalleryPath(userId, row.storageKey);
  try {
    const bytes = await fs.readFile(absPath);
    if (bytes.length > 0) {
      const mimeType = detectMediaMimeFromBytes(bytes, row.mimeType);
      // Best-effort lazy backfill so existing disk-only files survive future container resets
      void hasGalleryBlob(userId, row.storageKey).then((exists) => {
        if (!exists) void saveGalleryBlob(userId, row.storageKey!, mimeType, bytes);
      });
      return { bytes, mimeType, title: row.title };
    }
  } catch {
    // Fall back to persistent DB blob store and rehydrate disk cache
  }

  const stored = await readGalleryBlob(userId, row.storageKey);
  if (!stored || stored.bytes.length === 0) return null;

  const mimeType = detectMediaMimeFromBytes(stored.bytes, stored.mimeType || row.mimeType);
  try {
    await fs.mkdir(ensureUserGalleryDir(userId), { recursive: true });
    await fs.writeFile(absPath, stored.bytes);
  } catch {
    // serving from DB memory is still completely valid
  }
  return { bytes: stored.bytes, mimeType, title: row.title };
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

  await db
    .update(companionFamilyProfiles)
    .set({ referenceMediaId: null })
    .where(and(eq(companionFamilyProfiles.userId, userId), eq(companionFamilyProfiles.referenceMediaId, itemId)));

  await db
    .delete(companionGallery)
    .where(and(eq(companionGallery.id, itemId), eq(companionGallery.userId, userId)));

  if (row.storageKey) {
    await deleteGalleryBlobIfUnreferenced(userId, row.storageKey);
  }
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

    for (const r of rows) {
      if (r.storageKey) {
        await deleteGalleryBlobIfUnreferenced(userId, r.storageKey);
      }
    }
  }
  return rows.length;
}
