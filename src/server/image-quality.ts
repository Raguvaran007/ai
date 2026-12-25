/**
 * Pure-TypeScript image binary integrity, dimension parser, and
 * self-healing provider health/cooldown tracker (zero native deps).
 */

export interface ImageInspectionResult {
  valid: boolean;
  mimeType: string;
  width: number | null;
  height: number | null;
  byteLength: number;
  aspectRatio: string | null;
  qualityScore: number; // 0..100
  issues: string[];
}

function parsePngDimensions(buf: Buffer): { width: number; height: number; complete: boolean } | null {
  if (buf.length < 24) return null;
  if (buf.subarray(12, 16).toString('ascii') !== 'IHDR') return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  // Check for IEND chunk near the tail (allow minor trailing padding)
  const tail = buf.subarray(Math.max(0, buf.length - 64));
  const complete = tail.includes(Buffer.from('IEND'));
  return { width, height, complete };
}

function parseJpegDimensions(buf: Buffer): { width: number; height: number; complete: boolean } | null {
  let offset = 2;
  let width: number | null = null;
  let height: number | null = null;

  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buf[offset + 1];
    // Standalone markers
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      offset += 2;
      continue;
    }
    if (offset + 4 > buf.length) break;
    const len = buf.readUInt16BE(offset + 2);
    if (len < 2 || offset + 2 + len > buf.length) break;

    // SOF0 / SOF1 / SOF2 / SOF3 baseline & progressive markers
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) {
      if (offset + 9 <= buf.length) {
        height = buf.readUInt16BE(offset + 5);
        width = buf.readUInt16BE(offset + 7);
      }
      break;
    }
    offset += 2 + len;
  }

  if (width === null || height === null) return null;
  const tail = buf.subarray(Math.max(0, buf.length - 16));
  const complete = tail.includes(Buffer.from([0xff, 0xd9]));
  return { width, height, complete };
}

function parseWebpDimensions(buf: Buffer): { width: number; height: number; complete: boolean } | null {
  if (buf.length < 30) return null;
  const chunk = buf.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8X' && buf.length >= 30) {
    const width = 1 + buf.readUIntLE(24, 3);
    const height = 1 + buf.readUIntLE(27, 3);
    return { width, height, complete: buf.length >= 30 };
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height, complete: buf.length >= 25 };
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { width, height, complete: buf.length >= 30 };
  }
  return null;
}

function formatRatio(width: number, height: number): string {
  const r = width / height;
  if (Math.abs(r - 1) < 0.08) return '1:1';
  if (Math.abs(r - 16 / 9) < 0.14) return '16:9';
  if (Math.abs(r - 9 / 16) < 0.08) return '9:16';
  if (Math.abs(r - 4 / 3) < 0.12) return '4:3';
  if (Math.abs(r - 3 / 4) < 0.08) return '3:4';
  if (Math.abs(r - 3 / 2) < 0.1) return '3:2';
  if (Math.abs(r - 2 / 3) < 0.08) return '2:3';
  return `${width}x${height}`;
}

function parseExpectedRatio(ratio?: string): number | null {
  if (!ratio) return null;
  const m = ratio.match(/^(\d+):(\d+)$/);
  if (!m) return null;
  const w = Number(m[1]);
  const h = Number(m[2]);
  if (!w || !h) return null;
  return w / h;
}

export function inspectImageBuffer(
  bytes: Buffer,
  fallbackMime = 'image/png',
  expectedAspectRatio?: string
): ImageInspectionResult {
  const issues: string[] = [];
  if (!bytes || bytes.length < 128) {
    return {
      valid: false,
      mimeType: fallbackMime,
      width: null,
      height: null,
      byteLength: bytes ? bytes.length : 0,
      aspectRatio: null,
      qualityScore: 0,
      issues: ['Image payload is empty or too small (< 128 bytes).'],
    };
  }

  let detectedMime: string | null = null;
  let dims: { width: number; height: number; complete: boolean } | null = null;

  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    detectedMime = 'image/png';
    dims = parsePngDimensions(bytes);
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    detectedMime = 'image/jpeg';
    dims = parseJpegDimensions(bytes);
  } else if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    detectedMime = 'image/webp';
    dims = parseWebpDimensions(bytes);
  }

  if (!detectedMime) {
    return {
      valid: false,
      mimeType: fallbackMime,
      width: null,
      height: null,
      byteLength: bytes.length,
      aspectRatio: null,
      qualityScore: 0,
      issues: ['Unrecognized image signature (expected PNG, JPEG, or WebP).'],
    };
  }

  let score = 100;
  const width = dims?.width ?? null;
  const height = dims?.height ?? null;
  const aspectRatio = width && height ? formatRatio(width, height) : null;

  if (!dims) {
    score -= 15;
    issues.push('Could not extract pixel dimensions from image header.');
  } else {
    if (!dims.complete) {
      score -= 35;
      issues.push('Image stream appears truncated (missing end marker).');
    }
    if (width! < 64 || height! < 64) {
      score -= 50;
      issues.push(`Image dimensions too small (${width}x${height}).`);
    } else if (width! < 256 || height! < 256) {
      score -= 20;
      issues.push(`Low resolution output (${width}x${height}).`);
    }
    if (width! > 8192 || height! > 8192) {
      score -= 15;
      issues.push(`Unusually large dimensions (${width}x${height}).`);
    }

    const expected = parseExpectedRatio(expectedAspectRatio);
    if (expected && width && height) {
      const actual = width / height;
      const diff = Math.abs(actual - expected) / expected;
      if (diff > 0.35) {
        score -= 10;
        issues.push(`Aspect ratio mismatch (expected ${expectedAspectRatio}, got ${aspectRatio}).`);
      }
    }
  }

  if (bytes.length < 4096) {
    score -= 15;
    issues.push(`Suspiciously small file size (${bytes.length} bytes).`);
  }

  const clampedScore = Math.max(0, Math.min(100, score));
  const valid = Boolean(detectedMime && (dims === null || (width! >= 64 && height! >= 64)));

  return {
    valid,
    mimeType: detectedMime,
    width,
    height,
    byteLength: bytes.length,
    aspectRatio,
    qualityScore: clampedScore,
    issues,
  };
}

// ---------------- SELF-HEALING PROVIDER COOLDOWN TRACKER ----------------

export interface ProviderHealthEntry {
  key: string;
  provider: string;
  model: string;
  consecutiveFailures: number;
  lastOkAt: string | null;
  lastFailureAt: string | null;
  lastHttpCode: number | null;
  lastError: string | null;
  cooldownUntilMs: number;
  coolingDown: boolean;
}

const healthMap = new Map<string, Omit<ProviderHealthEntry, 'coolingDown'>>();

export function makeProviderHealthKey(providerKind: string, model: string): string {
  return `${providerKind}:${model}`;
}

export function isProviderCoolingDown(providerKind: string, model: string): boolean {
  const entry = healthMap.get(makeProviderHealthKey(providerKind, model));
  if (!entry) return false;
  return Date.now() < entry.cooldownUntilMs;
}

export function getProviderCooldownExpiry(providerKind: string, model: string): number {
  return healthMap.get(makeProviderHealthKey(providerKind, model))?.cooldownUntilMs ?? 0;
}

export function recordProviderOutcome(params: {
  providerKind: string;
  provider: string;
  model: string;
  ok: boolean;
  httpCode?: number | null;
  errorMessage?: string | null;
  cooldownOverrideMs?: number | null;
}): void {
  const key = makeProviderHealthKey(params.providerKind, params.model);
  const nowIso = new Date().toISOString();
  const prev = healthMap.get(key);

  if (params.ok) {
    healthMap.set(key, {
      key,
      provider: params.provider,
      model: params.model,
      consecutiveFailures: 0,
      lastOkAt: nowIso,
      lastFailureAt: prev?.lastFailureAt ?? null,
      lastHttpCode: 200,
      lastError: null,
      cooldownUntilMs: 0,
    });
    return;
  }

  const failures = (prev?.consecutiveFailures ?? 0) + 1;
  const code = params.httpCode ?? null;
  let cooldownMs = 15_000;
  if (typeof params.cooldownOverrideMs === 'number' && params.cooldownOverrideMs > 0) {
    cooldownMs = Math.min(300_000, Math.max(5_000, params.cooldownOverrideMs));
  } else if (code === 429) {
    cooldownMs = Math.min(300_000, 60_000 * failures); // 1m..5m backoff on quota/rate-limit
  } else if (code === 401 || code === 403) {
    cooldownMs = 1_800_000; // 30m cooldown on invalid/unauthorized credentials
  } else if (code === 404) {
    cooldownMs = 600_000; // 10m cooldown on invalid account/missing model
  } else if (failures >= 3) {
    cooldownMs = 60_000;
  }

  healthMap.set(key, {
    key,
    provider: params.provider,
    model: params.model,
    consecutiveFailures: failures,
    lastOkAt: prev?.lastOkAt ?? null,
    lastFailureAt: nowIso,
    lastHttpCode: code,
    lastError: params.errorMessage ? params.errorMessage.slice(0, 260) : null,
    cooldownUntilMs: Date.now() + cooldownMs,
  });
}

export function getProviderHealthSnapshot(): ProviderHealthEntry[] {
  const now = Date.now();
  return Array.from(healthMap.values()).map((entry) => ({
    ...entry,
    coolingDown: now < entry.cooldownUntilMs,
  }));
}

export function resetProviderHealth(): void {
  healthMap.clear();
}
