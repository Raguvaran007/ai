import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Clipboard } from '@capacitor/clipboard';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Keyboard } from '@capacitor/keyboard';
import { Network } from '@capacitor/network';
import { Preferences } from '@capacitor/preferences';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { isNativeAndroid, isNativePlatform } from './api.ts';
import type { ConversationItem, MessageItem } from '../types.ts';

export async function triggerHaptic(style: 'light' | 'medium' | 'heavy' = 'light') {
  if (!isNativePlatform()) return;
  try {
    const impact =
      style === 'heavy'
        ? ImpactStyle.Heavy
        : style === 'medium'
          ? ImpactStyle.Medium
          : ImpactStyle.Light;
    await Haptics.impact({ style: impact });
  } catch {
    // ignore haptic failure
  }
}

export async function syncNativeTheme(theme: 'dark' | 'light') {
  if (!isNativePlatform()) return;
  try {
    await StatusBar.setStyle({ style: theme === 'dark' ? Style.Dark : Style.Light });
    if (isNativeAndroid()) {
      await StatusBar.setBackgroundColor({ color: theme === 'dark' ? '#030B16' : '#f4f8fc' });
    }
  } catch {
    // ignore status bar failure
  }
}

export async function hideSplashScreenSafe() {
  if (!isNativePlatform()) return;
  try {
    await SplashScreen.hide({ fadeOutDuration: 250 });
  } catch {
    // ignore
  }
}

export async function initNativeKeyboardListeners(onChange: (heightPx: number) => void): Promise<() => void> {
  if (!isNativePlatform()) return () => {};
  try {
    const showHandle = await Keyboard.addListener('keyboardWillShow', (info) => {
      onChange(info.keyboardHeight || 0);
    });
    const showDidHandle = await Keyboard.addListener('keyboardDidShow', (info) => {
      onChange(info.keyboardHeight || 0);
    });
    const hideHandle = await Keyboard.addListener('keyboardWillHide', () => {
      onChange(0);
    });
    const hideDidHandle = await Keyboard.addListener('keyboardDidHide', () => {
      onChange(0);
    });
    return () => {
      showHandle.remove();
      showDidHandle.remove();
      hideHandle.remove();
      hideDidHandle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function initNativeBackButton(onBack: () => boolean): Promise<() => void> {
  if (!isNativeAndroid()) return () => {};
  try {
    const handle = await CapApp.addListener('backButton', ({ canGoBack }) => {
      const handled = onBack();
      if (!handled) {
        if (canGoBack) {
          window.history.back();
        } else {
          CapApp.exitApp();
        }
      }
    });
    return () => {
      handle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function initNetworkListener(onStatusChange: (connected: boolean) => void): Promise<() => void> {
  try {
    if (isNativePlatform()) {
      const status = await Network.getStatus();
      onStatusChange(status.connected);
      const handle = await Network.addListener('networkStatusChange', (next) => {
        onStatusChange(next.connected);
      });
      return () => {
        handle.remove();
      };
    }
  } catch {
    // fallback to browser events
  }

  onStatusChange(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const onOnline = () => onStatusChange(true);
  const onOffline = () => onStatusChange(false);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  return () => {
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
  };
}

export async function copyTextNative(text: string): Promise<boolean> {
  try {
    if (isNativePlatform()) {
      await Clipboard.write({ string: text });
      await triggerHaptic('light');
      return true;
    }
  } catch {
    // fallback to browser clipboard
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export async function openExternalUrl(url: string) {
  if (!/^https?:\/\//i.test(url)) return;
  if (isNativePlatform()) {
    try {
      await Browser.open({ url });
      return;
    } catch {
      // fallback
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * Compresses an image data URL on the client via Canvas before uploading,
 * keeping mobile cellular uploads fast and under backend limits.
 */
export async function compressImageDataUrl(
  dataUrl: string,
  maxEdge = 1280,
  quality = 0.82
): Promise<{ data: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; previewUrl: string }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxEdge || height > maxEdge) {
        const scale = maxEdge / Math.max(width, height);
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        const rawBase64 = dataUrl.split(',')[1] || '';
        resolve({ data: rawBase64, mimeType: 'image/jpeg', previewUrl: dataUrl });
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const outUrl = canvas.toDataURL('image/jpeg', quality);
      resolve({
        data: outUrl.split(',')[1] || '',
        mimeType: 'image/jpeg',
        previewUrl: outUrl,
      });
    };
    img.onerror = () => {
      resolve({ data: dataUrl.split(',')[1] || '', mimeType: 'image/jpeg', previewUrl: dataUrl });
    };
    img.src = dataUrl;
  });
}

export async function pickImageNative(source: 'camera' | 'gallery'): Promise<{
  name: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  data: string;
  previewUrl: string;
} | null> {
  if (!isNativePlatform()) return null;
  const photo = await Camera.getPhoto({
    quality: 85,
    allowEditing: false,
    resultType: CameraResultType.DataUrl,
    source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
    width: 1400,
    correctOrientation: true,
  });
  if (!photo.dataUrl) return null;
  const compressed = await compressImageDataUrl(photo.dataUrl);
  await triggerHaptic('light');
  return {
    name: `${source}_${Date.now()}.jpg`,
    ...compressed,
  };
}

/**
 * Opens the native phone photo gallery for chat wallpaper selection without resizing
 * or recompressing so original faces and image quality are preserved.
 */
export async function pickWallpaperNative(): Promise<{ file: File; previewUrl: string } | null> {
  if (!isNativePlatform()) return null;
  const photo = await Camera.getPhoto({
    quality: 100,
    allowEditing: false,
    resultType: CameraResultType.DataUrl,
    source: CameraSource.Photos,
    correctOrientation: true,
  });
  if (!photo.dataUrl) return null;
  const resp = await fetch(photo.dataUrl);
  const blob = await resp.blob();
  const ext = (photo.format || 'jpeg').toLowerCase() === 'png' ? 'png' : (photo.format || 'jpeg').toLowerCase() === 'webp' ? 'webp' : 'jpg';
  const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  const file = new File([blob], `wallpaper_${Date.now()}.${ext}`, { type: mime });
  await triggerHaptic('light');
  return { file, previewUrl: photo.dataUrl };
}

function sanitizeSafeFilename(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return cleaned.slice(0, 120) || `vektor_file_${Date.now()}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.split(',')[1] || '');
    };
    reader.onerror = () => reject(new Error('Failed to read file bytes.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Saves an artifact blob to cache/documents and optionally opens the native Android Share sheet.
 * Falls back to standard browser download on web.
 */
export async function saveAndShareBlob(params: {
  blob: Blob;
  filename: string;
  title?: string;
  share?: boolean;
}): Promise<{ saved: boolean; shared: boolean }> {
  const safeName = sanitizeSafeFilename(params.filename);

  if (isNativePlatform()) {
    const base64Data = await blobToBase64(params.blob);
    const written = await Filesystem.writeFile({
      path: `vektor/${safeName}`,
      data: base64Data,
      directory: params.share ? Directory.Cache : Directory.Documents,
      recursive: true,
    });
    await triggerHaptic('medium');
    if (params.share) {
      await Share.share({
        title: params.title || safeName,
        url: written.uri,
        dialogTitle: `Share ${safeName}`,
      });
      return { saved: true, shared: true };
    }
    return { saved: true, shared: false };
  }

  // Web fallback
  if (params.share && typeof navigator !== 'undefined' && navigator.share) {
    try {
      const file = new File([params.blob], safeName, { type: params.blob.type });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: params.title || safeName, files: [file] });
        return { saved: false, shared: true };
      }
    } catch {
      // fall through to download
    }
  }
  const url = URL.createObjectURL(params.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { saved: true, shared: false };
}

// -------- Non-sensitive offline conversation cache (per user) --------
const CACHE_PREFIX = 'vektor_offline_cache_v1';

async function setPref(key: string, value: string) {
  try {
    if (isNativePlatform()) {
      await Preferences.set({ key, value });
      return;
    }
    localStorage.setItem(key, value);
  } catch {
    // ignore storage quota errors
  }
}

async function getPref(key: string): Promise<string | null> {
  try {
    if (isNativePlatform()) {
      const res = await Preferences.get({ key });
      return res.value;
    }
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function removePref(key: string) {
  try {
    if (isNativePlatform()) {
      await Preferences.remove({ key });
      return;
    }
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export async function cacheConversationsOffline(userId: number, convs: ConversationItem[]) {
  await setPref(`${CACHE_PREFIX}:convs:${userId}`, JSON.stringify(convs.slice(0, 40)));
}

export async function loadCachedConversations(userId: number): Promise<ConversationItem[]> {
  const raw = await getPref(`${CACHE_PREFIX}:convs:${userId}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function cacheMessagesOffline(userId: number, convId: number, msgs: MessageItem[]) {
  // Store lightweight copy without inline huge base64 strings
  const lite = msgs.slice(-60).map((m) => ({
    ...m,
    artifactsJson: m.artifactsJson?.map((a) => ({
      ...a,
      metadata: a.metadata ? { ...a.metadata, svgMarkup: undefined } : a.metadata,
    })),
  }));
  await setPref(`${CACHE_PREFIX}:msgs:${userId}:${convId}`, JSON.stringify(lite));
}

export async function loadCachedMessages(userId: number, convId: number): Promise<MessageItem[]> {
  const raw = await getPref(`${CACHE_PREFIX}:msgs:${userId}:${convId}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function clearOfflineCacheForUser(userId: number) {
  await removePref(`${CACHE_PREFIX}:convs:${userId}`);
}
