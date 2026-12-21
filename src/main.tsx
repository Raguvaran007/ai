import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register service worker on web/PWA only (Capacitor Android bundles assets natively).
if (typeof window !== 'undefined' && !Capacitor.isNativePlatform()) {
  registerSW({
    immediate: true,
    onRegisterError(err) {
      console.warn('[Vektor PWA] Service worker registration skipped:', err);
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
