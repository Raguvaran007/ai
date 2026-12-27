import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { companionGallery } from '../db/schema.ts';
import {
  type CompanionGalleryCategory,
  type CompanionGalleryDTO,
  getUserBlobKeys,
  resolveSafeGalleryPath,
  saveCompanionGalleryBytes,
} from './companion-media.ts';
import {
  extractTagsFromGalleryRow,
  formatPromptWithTags,
  inferMediaTags,
} from './romantic-actions.ts';

function boundedEnvInt(name: string, fallback: number, min: number, max: number): number {
  const parsed = Number(process.env[name]);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.max(min, Math.min(max, Math.floor(parsed)));
}

export function getZipImportConfig() {
  const maxUploadMb = boundedEnvInt('ZIP_MAX_UPLOAD_MB', 250, 10, 1024);
  const maxEntries = boundedEnvInt('ZIP_MAX_ENTRIES', 500, 10, 5000);
  const maxSingleFileMb = boundedEnvInt('ZIP_MAX_SINGLE_FILE_MB', 50, 5, 250);
  const maxTotalExtractedMb = boundedEnvInt('ZIP_MAX_TOTAL_EXTRACTED_MB', 500, 20, 2048);
  const chunkSizeMb = boundedEnvInt('ZIP_CHUNK_SIZE_MB', 4, 1, 10);
  return {
    maxUploadMb,
    maxUploadBytes: maxUploadMb * 1024 * 1024,
    maxEntries,
    maxSingleFileMb,
    maxSingleFileBytes: maxSingleFileMb * 1024 * 1024,
    maxTotalExtractedMb,
    maxTotalExtractedBytes: maxTotalExtractedMb * 1024 * 1024,
    chunkSizeMb,
    chunkSizeBytes: chunkSizeMb * 1024 * 1024,
  };
}

const ALLOWED_EXT_MIME: Record<string, { mime: string; mediaType: 'image' | 'video' }> = {
  '.jpg': { mime: 'image/jpeg', mediaType: 'image' },
  '.jpeg': { mime: 'image/jpeg', mediaType: 'image' },
  '.png': { mime: 'image/png', mediaType: 'image' },
  '.webp': { mime: 'image/webp', mediaType: 'image' },
  '.gif': { mime: 'image/gif', mediaType: 'image' },
  '.mp4': { mime: 'video/mp4', mediaType: 'video' },
  '.webm': { mime: 'video/webm', mediaType: 'video' },
};

const VALID_CATEGORIES = new Set<CompanionGalleryCategory>([
  'her_photos',
  'romantic',
  'glamour',
  'mature_romantic',
  'family_photos',
  'nature',
  'shared_images',
]);

interface ManifestEntry {
  file?: string;
  filename?: string;
  category?: string;
  title?: string;
  caption?: string;
  tags?: string[];
  adult?: boolean;
}

export interface ZipImportResult {
  ok: boolean;
  importedCount: number;
  skippedCount: number;
  errors: string[];
  categoryCounts: Record<string, number>;
  items: CompanionGalleryDTO[];
}

/** Rejects zip-slip traversal, absolute paths, null bytes, and macOS junk folders. */
function isSafeArchivePath(entryName: string): boolean {
  if (!entryName || entryName.includes('\0')) return false;
  if (entryName.startsWith('/') || entryName.startsWith('\\') || /^[a-zA-Z]:/.test(entryName)) return false;
  if (/(^|[\\/])\.\.([\\/]|$)/.test(entryName)) return false;
  const normalized = path.posix.normalize(entryName.replace(/\\/g, '/'));
  if (normalized.startsWith('..') || normalized.includes('/../')) return false;
  if (normalized.startsWith('__MACOSX/') || path.posix.basename(normalized).startsWith('._')) return false;
  return true;
}

function inferCategoryFromPath(entryName: string, manifestCat?: string): CompanionGalleryCategory {
  if (manifestCat) {
    const clean = manifestCat.toLowerCase().replace(/[\s-]+/g, '_') as CompanionGalleryCategory;
    if (VALID_CATEGORIES.has(clean)) return clean;
    if (clean.includes('wedding') || clean.includes('honeymoon') || clean.includes('kiss') || clean.includes('couple')) {
      return 'romantic';
    }
    if (clean.includes('family') || clean.includes('child') || clean.includes('school') || clean.includes('kid')) {
      return 'family_photos';
    }
    if (clean.includes('glamour') || clean.includes('fashion') || clean.includes('swimwear')) {
      return 'glamour';
    }
    if (clean.includes('mature') || clean.includes('intimate') || clean.includes('boudoir')) {
      return 'mature_romantic';
    }
    if (clean.includes('nature') || clean.includes('travel') || clean.includes('beach')) {
      return 'nature';
    }
  }
  const lower = entryName.toLowerCase();
  if (/\b(family|wedding_family|kids?|child|school|parents|brother|sister|home|kitchen|cook)\b/.test(lower)) {
    return 'family_photos';
  }
  if (/\b(mature|dark_romance|midnight|boudoir)\b/.test(lower)) return 'mature_romantic';
  if (/\b(glamour|swimwear|bikini|fashion|saree_shoot|party)\b/.test(lower)) return 'glamour';
  if (/\b(romantic|romance|kiss|flying_kiss|hug|cuddle|hold_hands|couple|wedding|marriage|kalyanam|bridal|honeymoon|date|anniversary|love|dance)\b/.test(lower)) {
    return 'romantic';
  }
  if (/\b(nature|travel|beach|mountain|rain|sunset|sky|garden)\b/.test(lower)) return 'nature';
  return 'her_photos';
}

function titleFromFilename(filename: string): string {
  return (
    path.posix
      .basename(filename, path.posix.extname(filename))
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100) || 'Imported Media'
  );
}

/** Basic magic-byte check to guard against renamed executables masquerading as media. */
function matchesMediaSignature(buf: Buffer, ext: string): boolean {
  if (buf.length < 12) return false;
  if (ext === '.jpg' || ext === '.jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (ext === '.png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (ext === '.gif') return buf.subarray(0, 4).toString('ascii') === 'GIF8';
  if (ext === '.webp') {
    return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  if (ext === '.mp4') return buf.subarray(4, 8).toString('ascii') === 'ftyp';
  if (ext === '.webm') return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  return false;
}

export async function importCompanionMediaZip(params: {
  userId: number;
  companionId: number;
  zipBuffer: Buffer;
  archiveName: string;
}): Promise<ZipImportResult> {
  const limits = getZipImportConfig();
  const zip = await JSZip.loadAsync(params.zipBuffer);
  const manifestMap = new Map<string, ManifestEntry>();

  // Optional manifest.json parsing
  const manifestEntry = Object.values(zip.files).find(
    (f) => !f.dir && isSafeArchivePath(f.name) && path.posix.basename(f.name).toLowerCase() === 'manifest.json'
  );
  if (manifestEntry) {
    try {
      const rawJson = await manifestEntry.async('string');
      if (rawJson.length <= 2 * 1024 * 1024) {
        const parsed = JSON.parse(rawJson) as unknown;
        const list: ManifestEntry[] = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === 'object' && Array.isArray((parsed as { media?: unknown }).media)
            ? ((parsed as { media: ManifestEntry[] }).media)
            : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
              ? ((parsed as { items: ManifestEntry[] }).items)
              : [];
        for (const item of list) {
          const key = (item.file || item.filename || '').trim().toLowerCase();
          if (key) {
            manifestMap.set(key, item);
            manifestMap.set(path.posix.basename(key), item);
          }
        }
      }
    } catch {
      // Ignore malformed optional manifest and fall back to filename categorization
    }
  }

  const imported: CompanionGalleryDTO[] = [];
  const errors: string[] = [];
  const categoryCounts: Record<string, number> = {};
  let skippedCount = 0;
  let totalBytes = 0;
  let processed = 0;

  for (const [entryName, fileObj] of Object.entries(zip.files)) {
    if (fileObj.dir) continue;
    if (!isSafeArchivePath(entryName)) {
      skippedCount += 1;
      errors.push(`Skipped unsafe path: ${entryName.slice(0, 80)}`);
      continue;
    }
    const ext = path.posix.extname(entryName).toLowerCase();
    if (ext === '.json' && path.posix.basename(entryName).toLowerCase() === 'manifest.json') {
      continue;
    }
    const spec = ALLOWED_EXT_MIME[ext];
    if (!spec) {
      skippedCount += 1;
      continue;
    }
    if (processed >= limits.maxEntries) {
      errors.push(`Reached archive import limit of ${limits.maxEntries} media files.`);
      break;
    }

    const bytes = await fileObj.async('nodebuffer');
    if (bytes.length > limits.maxSingleFileBytes) {
      skippedCount += 1;
      errors.push(`Skipped oversized file (${Math.round(bytes.length / 1024 / 1024)} MB): ${path.posix.basename(entryName)}`);
      continue;
    }
    if (totalBytes + bytes.length > limits.maxTotalExtractedBytes) {
      errors.push(`Reached total extracted size cap (${limits.maxTotalExtractedMb} MB).`);
      break;
    }
    if (!matchesMediaSignature(bytes, ext)) {
      skippedCount += 1;
      errors.push(`Skipped invalid ${ext} signature: ${path.posix.basename(entryName)}`);
      continue;
    }

    totalBytes += bytes.length;
    processed += 1;

    const lowerEntry = entryName.toLowerCase();
    const baseName = path.posix.basename(lowerEntry);
    const meta = manifestMap.get(lowerEntry) || manifestMap.get(baseName);
    const category = inferCategoryFromPath(entryName, meta?.category);
    const title = (meta?.title || titleFromFilename(entryName)).slice(0, 120);
    const mergedTags = inferMediaTags({
      filename: entryName,
      title,
      caption: meta?.caption || '',
      category,
      mimeType: spec.mime,
      manifestTags: Array.isArray(meta?.tags) ? meta.tags : undefined,
    });
    const caption = (
      meta?.caption ||
      (mergedTags.length > 0 ? `Tags: ${mergedTags.slice(0, 10).join(', ')}` : `Imported from ${params.archiveName}`)
    ).slice(0, 500);
    const taggedPrompt = formatPromptWithTags(entryName, mergedTags);

    try {
      const saved = await saveCompanionGalleryBytes({
        userId: params.userId,
        companionId: params.companionId,
        category,
        mediaType: spec.mediaType,
        title,
        caption,
        prompt: taggedPrompt,
        source: 'uploaded',
        provider: 'ZIP Media Library',
        mimeType: spec.mime,
        bytes,
        attribution: params.archiveName.slice(0, 120),
        isFictional: true,
      });

      imported.push(saved);
      categoryCounts[category] = (categoryCounts[category] || 0) + 1;
    } catch (err) {
      skippedCount += 1;
      const reason = err instanceof Error ? err.message : 'Persistent save failed';
      errors.push(`Failed to save ${path.posix.basename(entryName)}: ${reason}`);
    }
  }

  return {
    ok: imported.length > 0,
    importedCount: imported.length,
    skippedCount,
    errors: errors.slice(0, 20),
    categoryCounts,
    items: imported,
  };
}

/**
 * Selects the best matching saved media item from the user's private companion library
 * without repeating recently sent items when alternatives exist.
 */
export async function pickContextualLibraryMedia(params: {
  userId: number;
  companionId: number;
  query: string;
  preferredMediaType?: 'image' | 'video' | 'gif' | 'animated_first' | 'any';
  preferredCategory?: CompanionGalleryCategory | CompanionGalleryCategory[];
  preferredTags?: string[];
  targetRelation?: string | null;
  requireRelevance?: boolean;
  allowMature: boolean;
  childrenPresent: boolean;
  uploadedOnly?: boolean;
  excludeIds?: number[];
}): Promise<typeof companionGallery.$inferSelect | null> {
  const rows = await db
    .select()
    .from(companionGallery)
    .where(and(eq(companionGallery.userId, params.userId), eq(companionGallery.companionId, params.companionId)))
    .orderBy(desc(companionGallery.createdAt))
    .limit(500);

  if (rows.length === 0) return null;

  const excluded = new Set(params.excludeIds || []);
  const q = params.query.toLowerCase();
  const stopWords = new Set([
    'photo', 'photos', 'pic', 'pics', 'pik', 'phto', 'image', 'images', 'picture', 'pictures',
    'video', 'videos', 'vidoe', 'vedio', 'vidio', 'gif', 'gifs', 'clip', 'clips', 'media',
    'send', 'show', 'give', 'want', 'need', 'share', 'please', 'pls', 'plz', 'with', 'your',
    'mine', 'from', 'that', 'this', 'have', 'some', 'more', 'just', 'like', 'the', 'and', 'for',
    'anupu', 'anuppu', 'anupunga', 'kudu', 'kudunga', 'kaatu', 'kaattu', 'oru', 'namma', 'un',
    'enna', 'epdi', 'inga', 'ange', 'chellam', 'mama', 'baby', 'love', 'dear',
  ]);
  const tokens = q
    .split(/[^a-z0-9\u0b80-\u0bff]+/)
    .filter((t) => t.length >= 3 && !stopWords.has(t));
  const prefTags = (params.preferredTags || []).map((t) => t.toLowerCase().trim()).filter(Boolean);
  const prefCats = Array.isArray(params.preferredCategory)
    ? new Set<string>(params.preferredCategory)
    : params.preferredCategory
      ? new Set<string>([params.preferredCategory])
      : null;

  const uploadedOnly = params.uploadedOnly !== false;

  const eligible = rows.filter((row) => {
    if (row.userId !== params.userId || row.companionId !== params.companionId) return false;
    if (row.source === 'shared_song' || row.source === 'song' || row.mediaType === 'audio') return false;
    const isUserUploaded =
      row.source === 'uploaded' || (row.source === 'reference' && row.provider === 'user_upload');
    if (uploadedOnly && !isUserUploaded) return false;
    if (!uploadedOnly && row.source === 'search') return false;
    if (params.childrenPresent && (row.category === 'mature_romantic' || row.category === 'glamour')) return false;
    if (!params.allowMature && row.category === 'mature_romantic') return false;
    if (params.preferredMediaType === 'video') return row.mediaType === 'video' || row.mimeType.startsWith('video/');
    if (params.preferredMediaType === 'gif') return row.mimeType === 'image/gif';
    if (params.preferredMediaType === 'image') return row.mediaType === 'image';
    return true;
  });

  if (eligible.length === 0) return null;

  const scored = eligible.map((row) => {
    const rowTags = extractTagsFromGalleryRow(row);
    const rowTagSet = new Set(rowTags);
    const haystack = `${row.title} ${row.caption} ${row.category} ${row.prompt || ''} ${rowTags.join(' ')}`.toLowerCase();
    const isAnimated = row.mimeType === 'image/gif' || row.mediaType === 'video' || row.mimeType.startsWith('video/');

    let relevanceScore = 0;
    let tagHits = 0;

    // 1. Explicit target relation match (family member / home)
    if (params.targetRelation && row.referenceRole === params.targetRelation) {
      relevanceScore += 18;
    }

    // 2. Canonical tag matching (strongest signal!)
    if (prefTags.length > 0) {
      prefTags.forEach((tag, idx) => {
        if (rowTagSet.has(tag)) {
          tagHits += 1;
          // Primary requested tag gets highest weight (e.g., flying_kiss > kiss > romance)
          relevanceScore += idx === 0 ? 18 : idx === 1 ? 12 : 7;
        } else if (haystack.includes(tag.replace(/_/g, ' '))) {
          tagHits += 1;
          relevanceScore += idx === 0 ? 12 : 6;
        }
      });
    }

    // 3. Free-text query tokens
    for (const tok of tokens) {
      if (haystack.includes(tok)) relevanceScore += 3;
    }

    // 4. Category match bonus
    if (prefCats && prefCats.has(row.category)) {
      relevanceScore += 10;
    } else if (!prefCats) {
      if (/\b(kiss|hug|cuddle|romantic|love|wedding|marriage|honeymoon|date|couple)\b/.test(q) && row.category === 'romantic') {
        relevanceScore += 6;
      }
      if (/\b(family|home|cook|kitchen|kids?|school|parents|amma|appa)\b/.test(q) && row.category === 'family_photos') {
        relevanceScore += 8;
      }
      if (/\b(nature|travel|beach|rain|sunset|hill)\b/.test(q) && row.category === 'nature') {
        relevanceScore += 8;
      }
      if (/\b(glamour|fashion|party)\b/.test(q) && row.category === 'glamour') {
        relevanceScore += 6;
      }
      if (/\b(saree|sari|dress|outfit|selfie)\b/.test(q) && (row.category === 'her_photos' || row.category === 'glamour')) {
        relevanceScore += 4;
      }
    }

    // 5. Prioritize animated GIFs & videos for romantic action requests;
    //    prefer crisp static photos (JPG/PNG/WebP) when user explicitly asks for a photo/pic
    let mediaBonus = 0;
    if (params.preferredMediaType === 'animated_first' && isAnimated) {
      mediaBonus += row.mimeType === 'image/gif' ? 14 : 11;
    } else if (params.preferredMediaType === 'image') {
      mediaBonus += row.mimeType === 'image/gif' ? -4 : 6;
    }

    // Fine-grained folder/context preference for real multi-folder libraries
    const isWeddingNight = /\bwedding\s*night\b/.test(haystack);
    const isRomanceGifFolder = /gifs\/romance\b|romance\/animation/.test(haystack);
    const isHoneymoonGifFolder = /gifs\/honeymoon\b|honeymoon\/animation/.test(haystack);
    const isFamilyFolder = /gifs\/family\b|videos\/family\b|\/family\//.test(haystack);
    const wantsRomanticAction =
      prefTags.includes('kiss') ||
      prefTags.includes('flying_kiss') ||
      prefTags.includes('hug') ||
      prefTags.includes('cuddle') ||
      prefTags.includes('romance');

    if (wantsRomanticAction && isFamilyFolder) {
      relevanceScore -= 30;
    }
    if (wantsRomanticAction && row.mimeType === 'image/gif' && !isFamilyFolder) {
      if (isRomanceGifFolder) relevanceScore += 10;
      else if (isHoneymoonGifFolder) relevanceScore += 7;
      else if (isWeddingNight && !prefTags.includes('marriage')) relevanceScore += 2;
    }
    if (prefTags.includes('marriage') && !/\bnight\b/.test(q)) {
      if (isWeddingNight) relevanceScore -= 6;
      else if (/\bwedding\b|\bmarriage\b/.test(haystack)) relevanceScore += 6;
    }
    if (
      params.preferredMediaType === 'image' &&
      !prefTags.includes('romance') &&
      !prefTags.includes('marriage') &&
      !prefTags.includes('family') &&
      row.category === 'her_photos' &&
      /\bportraits?\b|\bdaily\s*life\b|\bselfie\b/.test(haystack)
    ) {
      relevanceScore += 6;
    }
    if (
      params.preferredMediaType === 'image' &&
      !prefTags.includes('romance') &&
      !prefTags.includes('marriage') &&
      isWeddingNight
    ) {
      relevanceScore -= 10;
    }

    // Keep children's/family media out of purely romantic requests
    if (
      (wantsRomanticAction ||
        (prefCats && (prefCats.has('romantic') || prefCats.has('mature_romantic')))) &&
      row.category === 'family_photos' &&
      !rowTagSet.has('marriage') &&
      !rowTagSet.has('wedding')
    ) {
      relevanceScore -= 25;
    }

    // Anti-repeat rotation: strongly prefer unseen media when alternatives exist
    const repeatPenalty = excluded.has(row.id) ? -100 : 0;
    const sourceBonus = row.source === 'uploaded' && row.provider === 'ZIP Media Library' ? 1 : 0;
    const total = relevanceScore + mediaBonus + repeatPenalty + sourceBonus;

    return { row, relevanceScore, tagHits, isAnimated, total };
  });

  const candidates = params.requireRelevance
    ? scored.filter((s) => s.relevanceScore > 0 || s.tagHits > 0)
    : scored;

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    if (params.preferredMediaType === 'animated_first' && a.isAnimated !== b.isAnimated) {
      return b.isAnimated ? 1 : -1;
    }
    return b.row.createdAt.getTime() - a.row.createdAt.getTime();
  });

  const blobKeys = await getUserBlobKeys(params.userId);
  for (const candidate of candidates) {
    const key = candidate.row.storageKey;
    if (!key) continue;
    const safeBase = path.posix.basename(key.replace(/\\/g, '/'));
    if (blobKeys.has(safeBase)) {
      return candidate.row;
    }
    const onDisk = await fs
      .stat(resolveSafeGalleryPath(params.userId, safeBase))
      .then((s) => s.isFile() && s.size > 0)
      .catch(() => false);
    if (onDisk) {
      return candidate.row;
    }
  }
  return null;
}

// ─── Secure Chunked Large ZIP Upload Manager ──────────────────────────────────
const CHUNK_DIR = path.resolve(process.cwd(), 'data', 'zip-uploads');
const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const SESSION_TTL_MS = 30 * 60_000;

interface ChunkSession {
  uploadId: string;
  userId: number;
  companionId: number;
  archiveName: string;
  totalBytes: number;
  totalChunks: number;
  receivedBytes: number;
  receivedChunks: Set<number>;
  createdAt: number;
}

const chunkSessions = new Map<string, ChunkSession>();

function resolveSessionChunkDir(uploadId: string): string {
  if (!UUID_RE.test(uploadId)) {
    throw new Error('Invalid upload session ID.');
  }
  const dir = path.resolve(CHUNK_DIR, uploadId);
  if (!dir.startsWith(CHUNK_DIR + path.sep)) {
    throw new Error('Invalid upload session path.');
  }
  return dir;
}

export async function cleanupStaleZipSessions(): Promise<void> {
  const now = Date.now();
  for (const [id, session] of chunkSessions.entries()) {
    if (now - session.createdAt > SESSION_TTL_MS) {
      chunkSessions.delete(id);
      const dir = path.resolve(CHUNK_DIR, id);
      if (dir.startsWith(CHUNK_DIR + path.sep)) {
        await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    }
  }
}

export async function initChunkedZipUpload(params: {
  userId: number;
  companionId: number;
  archiveName: string;
  totalBytes: number;
  totalChunks: number;
}): Promise<{ uploadId: string; chunkSizeBytes: number; maxUploadBytes: number }> {
  await cleanupStaleZipSessions();
  const cfg = getZipImportConfig();
  if (!params.archiveName.toLowerCase().endsWith('.zip')) {
    throw new Error('Only .zip archives are supported.');
  }
  if (!Number.isFinite(params.totalBytes) || params.totalBytes <= 0) {
    throw new Error('Invalid archive size.');
  }
  if (params.totalBytes > cfg.maxUploadBytes) {
    throw new Error(`Archive exceeds configured maximum of ${cfg.maxUploadMb} MB.`);
  }
  const maxExpectedChunks = Math.ceil(cfg.maxUploadBytes / (1024 * 512)) + 2;
  if (!Number.isInteger(params.totalChunks) || params.totalChunks < 1 || params.totalChunks > maxExpectedChunks) {
    throw new Error('Invalid chunk count.');
  }
  const uploadId = crypto.randomUUID();
  const dir = resolveSessionChunkDir(uploadId);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const safeName = path.posix.basename(params.archiveName.replace(/\\/g, '/')).slice(0, 120) || 'media.zip';
  chunkSessions.set(uploadId, {
    uploadId,
    userId: params.userId,
    companionId: params.companionId,
    archiveName: safeName,
    totalBytes: params.totalBytes,
    totalChunks: params.totalChunks,
    receivedBytes: 0,
    receivedChunks: new Set<number>(),
    createdAt: Date.now(),
  });
  return {
    uploadId,
    chunkSizeBytes: cfg.chunkSizeBytes,
    maxUploadBytes: cfg.maxUploadBytes,
  };
}

export async function writeZipUploadChunk(params: {
  uploadId: string;
  userId: number;
  chunkIndex: number;
  bytes: Buffer;
}): Promise<{ receivedChunks: number; totalChunks: number; receivedBytes: number }> {
  const session = chunkSessions.get(params.uploadId);
  if (!session) {
    throw new Error('Upload session expired or not found.');
  }
  if (session.userId !== params.userId) {
    throw new Error('FORBIDDEN');
  }
  if (!Number.isInteger(params.chunkIndex) || params.chunkIndex < 0 || params.chunkIndex >= session.totalChunks) {
    throw new Error('Invalid chunk index.');
  }
  const cfg = getZipImportConfig();
  if (params.bytes.length === 0 || params.bytes.length > cfg.chunkSizeBytes + 1024 * 1024) {
    throw new Error('Chunk size out of allowed bounds.');
  }
  if (session.receivedBytes + params.bytes.length > cfg.maxUploadBytes + 1024 * 1024) {
    throw new Error(`Upload exceeded maximum size of ${cfg.maxUploadMb} MB.`);
  }
  const dir = resolveSessionChunkDir(params.uploadId);
  const chunkFile = path.resolve(dir, `part_${String(params.chunkIndex).padStart(6, '0')}.bin`);
  if (!chunkFile.startsWith(dir + path.sep)) {
    throw new Error('Invalid chunk path.');
  }
  await fs.writeFile(chunkFile, params.bytes, { mode: 0o600 });
  if (!session.receivedChunks.has(params.chunkIndex)) {
    session.receivedChunks.add(params.chunkIndex);
    session.receivedBytes += params.bytes.length;
  }
  return {
    receivedChunks: session.receivedChunks.size,
    totalChunks: session.totalChunks,
    receivedBytes: session.receivedBytes,
  };
}

export async function finalizeChunkedZipUpload(params: {
  uploadId: string;
  userId: number;
}): Promise<ZipImportResult> {
  const session = chunkSessions.get(params.uploadId);
  if (!session) {
    throw new Error('Upload session expired or not found.');
  }
  if (session.userId !== params.userId) {
    throw new Error('FORBIDDEN');
  }
  if (session.receivedChunks.size !== session.totalChunks) {
    throw new Error(`Upload incomplete (${session.receivedChunks.size}/${session.totalChunks} chunks received).`);
  }
  const dir = resolveSessionChunkDir(params.uploadId);
  try {
    const buffers: Buffer[] = [];
    for (let i = 0; i < session.totalChunks; i += 1) {
      const chunkFile = path.resolve(dir, `part_${String(i).padStart(6, '0')}.bin`);
      if (!chunkFile.startsWith(dir + path.sep)) {
        throw new Error('Invalid chunk path.');
      }
      buffers.push(await fs.readFile(chunkFile));
    }
    const assembled = Buffer.concat(buffers);
    if (assembled.length < 4 || assembled[0] !== 0x50 || assembled[1] !== 0x4b) {
      throw new Error('Assembled file is not a valid ZIP archive.');
    }
    return await importCompanionMediaZip({
      userId: session.userId,
      companionId: session.companionId,
      zipBuffer: assembled,
      archiveName: session.archiveName,
    });
  } finally {
    chunkSessions.delete(params.uploadId);
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

