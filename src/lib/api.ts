import { Capacitor } from '@capacitor/core';

/**
 * Published HTTPS backend URL used as fallback for native Android builds.
 * Never uses localhost in production builds.
 */
export const PUBLIC_WEB_APP_URL = 'https://vektor-a.ai.studio';

const DEFAULT_PRODUCTION_API_URL = PUBLIC_WEB_APP_URL;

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
 * Resolves the API base URL:
 * - On Web & PWA (including preview hosts): always use same-origin relative /api/*
 *   unless an explicit HTTPS VITE_API_BASE_URL is intentionally configured and is NOT
 *   an unpublished cross-origin placeholder on a preview host.
 * - On Capacitor Android APK: use configured HTTPS VITE_API_BASE_URL (never localhost in prod),
 *   falling back to PUBLIC_WEB_APP_URL.
 */
export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();

  if (isNativePlatform()) {
    if (configured) {
      const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?/i.test(configured);
      if (isLocal && import.meta.env.PROD) {
        return DEFAULT_PRODUCTION_API_URL;
      }
      return configured.replace(/\/+$/, '');
    }
    return DEFAULT_PRODUCTION_API_URL;
  }

  // On web, always keep relative same-origin routes so /api/* hits the running Express backend
  // directly over HTTPS without cross-origin CORS errors or 404 redirects to unpublished hosts.
  return '';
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
