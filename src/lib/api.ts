import { Capacitor } from '@capacitor/core';

/**
 * Verified live published HTTPS backend URL used as fallback for native Android builds.
 * Never uses dead hosts, temporary AI Studio preview URLs, or localhost in production builds.
 */
export const PUBLIC_WEB_APP_URL = 'https://vektor-ai-workspa.ai.studio';

const DEFAULT_PRODUCTION_API_URL = PUBLIC_WEB_APP_URL;

const DEAD_OR_INVALID_HOST_RE =
  /^(vektor-a\.ai\.studio|vektor-a-1006009310920\.asia-southeast1\.run\.app|vectkor\.ai\.studio|ais-(dev|pre|mob)-.*\.run\.app)$/i;

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function isAiStudioPreviewHost(): boolean {
  if (typeof window === 'undefined') return false;
  return /^ais-(dev|pre|mob)-.*\.run\.app$/i.test(window.location.hostname || '');
}

/**
 * Validates that a candidate backend base URL is safe HTTPS and not a known dead or
 * temporary AI Studio preview host.
 */
export function sanitizeProductionBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_PRODUCTION_API_URL;
  try {
    const parsed = new URL(trimmed);
    const isLocal = /^(localhost|127\.0\.0\.1|10\.0\.2\.2)$/i.test(parsed.hostname);
    if (isLocal && import.meta.env.PROD) {
      return DEFAULT_PRODUCTION_API_URL;
    }
    if (parsed.protocol !== 'https:' && !(isLocal && !import.meta.env.PROD)) {
      return DEFAULT_PRODUCTION_API_URL;
    }
    if (DEAD_OR_INVALID_HOST_RE.test(parsed.hostname)) {
      return DEFAULT_PRODUCTION_API_URL;
    }
    return `${parsed.origin}${parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return DEFAULT_PRODUCTION_API_URL;
  }
}

/**
 * Resolves the API base URL:
 * - On Web & PWA (including preview hosts): always use same-origin relative /api/*
 *   so requests hit the running Express backend directly over HTTPS without CORS errors.
 * - On Capacitor Android APK: use configured HTTPS VITE_API_BASE_URL (rejecting localhost,
 *   dead legacy domains, and temporary AI Studio preview hosts), falling back to
 *   PUBLIC_WEB_APP_URL.
 */
export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();

  if (isNativePlatform()) {
    return configured ? sanitizeProductionBaseUrl(configured) : DEFAULT_PRODUCTION_API_URL;
  }

  return '';
}

/**
 * Probes /api/health and confirms HTTP 200 JSON before opening an external mobile auth page
 * so users never see a raw 404 or server error webpage inside Chrome Custom Tabs.
 */
export async function checkBackendHealth(timeoutMs = 8_000): Promise<{ ok: boolean; error?: string }> {
  const url = resolveApiUrl('/api/health');
  try {
    const res = await fetchWithTimeout(
      url,
      { method: 'GET', headers: { Accept: 'application/json' }, cache: 'no-store' },
      timeoutMs
    );
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !contentType.includes('application/json')) {
      return {
        ok: false,
        error: `Cannot reach the Vektor AI server right now (HTTP ${res.status}). Please check your connection and retry.`,
      };
    }
    const body = (await res.json()) as { status?: string };
    if (!body || typeof body.status !== 'string') {
      return {
        ok: false,
        error: 'The Vektor AI server returned an unexpected health response. Please retry.',
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Unable to connect to the Vektor AI server. Check your internet connection and tap Retry.',
    };
  }
}

export function resolveApiUrl(input: string): string {
  if (/^https?:\/\//i.test(input)) return input;
  const base = getApiBaseUrl();
  if (!base) return input;
  const normalizedPath = input.startsWith('/') ? input : `/${input}`;
  return `${base}${normalizedPath}`;
}

/**
 * Fetch wrapper with bounded timeout so stalled connections fail cleanly
 * with a retryable error instead of hanging the auth screen forever.
 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 15_000
): Promise<Response> {
  if (init.signal) {
    return fetch(url, init);
  }
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
  }
}
