import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

const PRELOAD_RETRY_KEY = 'vektor:preload-retry-once';

function showFatalMountFallback(err: unknown): void {
  const rootEl = document.getElementById('root');
  if (!rootEl) return;
  const message =
    err instanceof Error && err.message ? err.message : 'Unable to start the application.';

  rootEl.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.style.cssText =
    'min-height:100vh;display:flex;align-items:center;justify-content:center;background:#030B16;color:#E6F1FF;padding:24px;font-family:Inter,system-ui,sans-serif;';

  const card = document.createElement('div');
  card.style.cssText =
    'max-width:420px;width:100%;background:#0A192D;border:1px solid rgba(0,217,255,0.28);border-radius:16px;padding:24px;box-shadow:0 24px 60px rgba(0,0,0,0.45);';

  const title = document.createElement('h1');
  title.textContent = 'Vektor failed to start';
  title.style.cssText = 'margin:0 0 8px;font-size:18px;font-weight:600;color:#fff;';

  const desc = document.createElement('p');
  desc.textContent = message;
  desc.style.cssText =
    'margin:0 0 18px;font-size:13px;line-height:1.5;color:#BFD4EC;background:#040E1C;border:1px solid #10243A;border-radius:10px;padding:10px 12px;word-break:break-word;';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'Retry';
  btn.style.cssText =
    'background:#00D9FF;color:#03101F;border:0;border-radius:10px;padding:9px 18px;font-size:13px;font-weight:600;cursor:pointer;';
  btn.onclick = () => {
    window.location.reload();
  };

  card.appendChild(title);
  card.appendChild(desc);
  card.appendChild(btn);
  wrap.appendChild(card);
  rootEl.appendChild(wrap);
}

// Guard against stale hashed chunk imports after a fresh deployment (at most once per session).
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    try {
      if (window.sessionStorage.getItem(PRELOAD_RETRY_KEY) === '1') {
        return;
      }
      window.sessionStorage.setItem(PRELOAD_RETRY_KEY, '1');
      event.preventDefault();
      window.location.reload();
    } catch {
      // ignore storage errors in restricted iframes
    }
  });
}

// Register service worker on production web/PWA builds only (Capacitor Android bundles assets natively).
if (typeof window !== 'undefined' && !Capacitor.isNativePlatform()) {
  if (import.meta.env.PROD) {
    let notifiedRefresh = false;
    registerSW({
      immediate: false,
      onNeedRefresh() {
        if (notifiedRefresh) return;
        notifiedRefresh = true;
        // Avoid abrupt forced reloads inside preview iframes or active sessions; the updated worker activates on next navigation/reload.
        console.info('[Vektor PWA] A new version is ready and will activate on the next reload.');
      },
      onRegisteredSW(_swUrl, registration) {
        if (registration) {
          void registration.update().catch(() => {});
          window.setInterval(() => {
            void registration.update().catch(() => {});
          }, 15 * 60 * 1000);
        }
      },
      onRegisterError(err) {
        console.warn('[Vektor PWA] Service worker registration skipped:', err);
      },
    });
  } else if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {
        // ignore cleanup errors in restricted iframes
      });
  }
}

try {
  const rootEl = document.getElementById('root');
  if (!rootEl) {
    throw new Error('Root mount element (#root) was not found.');
  }
  createRoot(rootEl).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
  // Clear one-shot preload retry guard once the app successfully mounts.
  try {
    window.sessionStorage.removeItem(PRELOAD_RETRY_KEY);
  } catch {
    // ignore
  }
} catch (err) {
  console.error('[Vektor] Fatal root mount error:', err);
  showFatalMountFallback(err);
}
