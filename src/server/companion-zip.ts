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
  saveCompanionGalleryBytes,
} from './companion-media.ts';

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
  if (/\b(romantic|kiss|hug|couple|wedding|honeymoon|date|anniversary|love)\b/.test(lower)) return 'romantic';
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
    const tagsStr = Array.isArray(meta?.tags) ? meta.tags.slice(0, 12).join(', ') : '';
    const caption = (meta?.caption || (tagsStr ? `Tags: ${tagsStr}` : `Imported from ${params.archiveName}`)).slice(0, 500);

    const saved = await saveCompanionGalleryBytes({
      userId: params.userId,
      companionId: params.companionId,
      category,
      mediaType: spec.mediaType,
      title,
      caption,
      prompt: tagsStr ? `${entryName} ${tagsStr}`.slice(0, 1000) : entryName.slice(0, 1000),
      source: 'uploaded',
      provider: 'ZIP Media Library',
      mimeType: spec.mime,
      bytes,
      attribution: params.archiveName.slice(0, 120),
      isFictional: true,
    });

    imported.push(saved);
    categoryCounts[category] = (categoryCounts[category] || 0) + 1;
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
  preferredMediaType?: 'image' | 'video' | 'gif' | 'any';
  allowMature: boolean;
  childrenPresent: boolean;
  excludeIds?: number[];
}): Promise<typeof companionGallery.$inferSelect | null> {
  const rows = await db
    .select()
    .from(companionGallery)
    .where(and(eq(companionGallery.userId, params.userId), eq(companionGallery.companionId, params.companionId)))
    .orderBy(desc(companionGallery.createdAt))
    .limit(200);

  if (rows.length === 0) return null;

  const excluded = new Set(params.excludeIds || []);
  const q = params.query.toLowerCase();
  const tokens = q.split(/[^a-z0-9\u0b80-\u0bff]+/).filter((t) => t.length >= 3);

  const eligible = rows.filter((row) => {
    if (row.source === 'shared_song' || row.source === 'song' || row.mediaType === 'audio') return false;
    if (params.childrenPresent && (row.category === 'mature_romantic' || row.category === 'glamour')) return false;
    if (!params.allowMature && row.category === 'mature_romantic') return false;
    if (params.preferredMediaType === 'video') return row.mediaType === 'video' || row.mimeType.startsWith('video/');
    if (params.preferredMediaType === 'gif') return row.mimeType === 'image/gif';
    if (params.preferredMediaType === 'image') return row.mediaType === 'image';
    return true;
  });

  if (eligible.length === 0) return null;

  const scored = eligible.map((row) => {
    const haystack = `${row.title} ${row.caption} ${row.category} ${row.prompt || ''}`.toLowerCase();
    let score = excluded.has(row.id) ? -10 : 0;
    for (const tok of tokens) {
      if (haystack.includes(tok)) score += 3;
    }
    if (/\b(kiss|hug|romantic|love|wedding|honeymoon|date|couple)\b/.test(q) && row.category === 'romantic') score += 5;
    if (/\b(family|home|cook|kitchen|kids?|school|parents)\b/.test(q) && row.category === 'family_photos') score += 5;
    if (/\b(nature|travel|beach|rain|sunset|hill)\b/.test(q) && row.category === 'nature') score += 5;
    if (/\b(glamour|saree|fashion|party|dress|outfit)\b/.test(q) && (row.category === 'glamour' || row.category === 'her_photos')) score += 4;
    if (row.source === 'uploaded' && row.provider === 'ZIP Media Library') score += 1;
    return { row, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.row || null;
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

