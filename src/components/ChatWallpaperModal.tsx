import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ImagePlus,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { isNativePlatform } from '../lib/api.ts';
import { authFetch } from '../lib/firebase.ts';
import { pickWallpaperNative } from '../lib/native.ts';
import type { ChatWallpaperSettings } from '../types.ts';

interface ChatWallpaperModalProps {
  open: boolean;
  companionName: string;
  initialSettings: ChatWallpaperSettings;
  currentImageUrl: string | null;
  onClose: () => void;
  onSaved: (settings: ChatWallpaperSettings, fileUrl: string | null, previewObjectUrl?: string | null) => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

const DEFAULT_WP: ChatWallpaperSettings = {
  enabled: false,
  hasImage: false,
  scale: 1,
  posX: 50,
  posY: 50,
  blur: 0,
  dim: 28,
};

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function ChatWallpaperModal({
  open,
  companionName,
  initialSettings,
  currentImageUrl,
  onClose,
  onSaved,
  onToast,
}: ChatWallpaperModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; posX: number; posY: number } | null>(null);
  const pinchStartRef = useRef<{ dist: number; scale: number } | null>(null);

  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(currentImageUrl);
  const [scale, setScale] = useState(initialSettings.scale || 1);
  const [posX, setPosX] = useState(initialSettings.posX ?? 50);
  const [posY, setPosY] = useState(initialSettings.posY ?? 50);
  const [blur, setBlur] = useState(initialSettings.blur ?? 0);
  const [dim, setDim] = useState(initialSettings.dim ?? 28);
  const [showSliders, setShowSliders] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPendingFile(null);
    setPreviewUrl(currentImageUrl);
    setScale(initialSettings.scale || 1);
    setPosX(initialSettings.posX ?? 50);
    setPosY(initialSettings.posY ?? 50);
    setBlur(initialSettings.blur ?? 0);
    setDim(initialSettings.dim ?? 28);
  }, [open, currentImageUrl, initialSettings]);

  useEffect(() => {
    return () => {
      if (pendingFile && previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [pendingFile, previewUrl]);

  if (!open) return null;

  const hasPreview = Boolean(previewUrl);

  const handleOpenPhoneGallery = async () => {
    if (isNativePlatform()) {
      setPicking(true);
      try {
        const picked = await pickWallpaperNative();
        if (picked) {
          setPendingFile(picked.file);
          setPreviewUrl(picked.previewUrl);
          setScale(1);
          setPosX(50);
          setPosY(50);
        }
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Photo selection cancelled.', 'info');
      } finally {
        setPicking(false);
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleWebFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      onToast('Please select a PNG, JPEG, or WebP photo.', 'error');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      onToast('Please choose a photo smaller than 15 MB.', 'error');
      return;
    }
    const url = URL.createObjectURL(file);
    setPendingFile(file);
    setPreviewUrl(url);
    setScale(1);
    setPosX(50);
    setPosY(50);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasPreview || e.pointerType === 'touch') return;
    dragStartRef.current = { x: e.clientX, y: e.clientY, posX, posY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStartRef.current;
    if (!drag || !previewRef.current) return;
    const rect = previewRef.current.getBoundingClientRect();
    const dxPct = ((e.clientX - drag.x) / Math.max(1, rect.width)) * 100;
    const dyPct = ((e.clientY - drag.y) / Math.max(1, rect.height)) * 100;
    setPosX(clamp(Math.round(drag.posX - dxPct), 0, 100));
    setPosY(clamp(Math.round(drag.posY - dyPct), 0, 100));
  };

  const handlePointerUp = () => {
    dragStartRef.current = null;
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!hasPreview) return;
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartRef.current = { dist: Math.hypot(dx, dy), scale };
      dragStartRef.current = null;
    } else if (e.touches.length === 1) {
      dragStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        posX,
        posY,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!hasPreview || !previewRef.current) return;
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const ratio = dist / Math.max(1, pinchStartRef.current.dist);
      setScale(clamp(Number((pinchStartRef.current.scale * ratio).toFixed(2)), 1, 3));
    } else if (e.touches.length === 1 && dragStartRef.current) {
      const rect = previewRef.current.getBoundingClientRect();
      const dxPct = ((e.touches[0].clientX - dragStartRef.current.x) / Math.max(1, rect.width)) * 100;
      const dyPct = ((e.touches[0].clientY - dragStartRef.current.y) / Math.max(1, rect.height)) * 100;
      setPosX(clamp(Math.round(dragStartRef.current.posX - dxPct), 0, 100));
      setPosY(clamp(Math.round(dragStartRef.current.posY - dyPct), 0, 100));
    }
  };

  const handleTouchEnd = () => {
    dragStartRef.current = null;
    pinchStartRef.current = null;
  };

  const handleSave = async () => {
    if (!hasPreview || saving) return;
    setSaving(true);
    try {
      if (pendingFile) {
        const fd = new FormData();
        fd.append('file', pendingFile);
        fd.append('scale', String(scale));
        fd.append('posX', String(posX));
        fd.append('posY', String(posY));
        fd.append('blur', String(blur));
        fd.append('dim', String(dim));
        const res = await authFetch('/api/companion/wallpaper/upload', {
          method: 'POST',
          body: fd,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not save wallpaper.');
        onSaved(data.settings, data.fileUrl, previewUrl);
        onToast(`Wallpaper updated for ${companionName}'s chat.`);
      } else {
        const res = await authFetch('/api/companion/wallpaper/settings', {
          method: 'PUT',
          body: JSON.stringify({ enabled: true, scale, posX, posY, blur, dim }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not update wallpaper.');
        onSaved(data.settings, data.fileUrl, previewUrl);
        onToast(`Wallpaper adjusted for ${companionName}'s chat.`);
      }
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save wallpaper.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (resetting) return;
    setResetting(true);
    try {
      const res = await authFetch('/api/companion/wallpaper', { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not reset wallpaper.');
      setPendingFile(null);
      setPreviewUrl(null);
      setScale(1);
      setPosX(50);
      setPosY(50);
      setBlur(0);
      setDim(28);
      onSaved(DEFAULT_WP, null, null);
      onToast('Chat wallpaper reset to default.');
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to reset wallpaper.', 'error');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#071018] text-[#F1F5F9] pt-safe pb-safe">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handleWebFilePick}
      />

      {/* Header */}
      <header className="flex h-[56px] shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#0B192B] px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wallpaper preview"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#F1F5F9] hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h2 className="truncate font-display text-sm font-semibold text-[#F1F5F9]">
              Chat Wallpaper
            </h2>
            <p className="truncate text-[11px] text-[#94A3B8]">
              {companionName}&apos;s chat · Private
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {hasPreview && (
            <button
              type="button"
              onClick={() => setShowSliders((v) => !v)}
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                showSliders ? 'bg-[#EC4899]/20 text-[#EC4899]' : 'text-[#94A3B8] hover:bg-white/10 hover:text-white'
              }`}
              title="Adjust blur, dimming & zoom"
              aria-label="Toggle adjustments"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenPhoneGallery}
            disabled={picking}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#142C45] px-3 text-xs font-medium text-[#F1F5F9] hover:bg-[#1b3a59] whitespace-nowrap"
          >
            {picking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Smartphone className="h-3.5 w-3.5 text-[#EC4899]" />}
            <span>My Phone Gallery</span>
          </button>
        </div>
      </header>

      {/* Live Fullscreen Chat Preview */}
      <div
        ref={previewRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className={`relative flex-1 overflow-hidden bg-[#071018] select-none ${hasPreview ? 'cursor-grab active:cursor-grabbing touch-none' : ''}`}
      >
        {hasPreview && previewUrl ? (
          <>
            <img
              src={previewUrl}
              alt="Wallpaper preview"
              draggable={false}
              className="pointer-events-none h-full w-full object-cover"
              style={{
                objectPosition: `${posX}% ${posY}%`,
                transform: `scale(${scale})`,
                transformOrigin: `${posX}% ${posY}%`,
                filter: blur > 0 ? `blur(${blur}px)` : undefined,
              }}
            />
            <div
              className="pointer-events-none absolute inset-0"
              style={{ backgroundColor: `rgba(7, 16, 24, ${dim / 100})` }}
            />
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#0B192B] text-[#EC4899]">
              <ImagePlus className="h-7 w-7" />
            </div>
            <h3 className="mt-4 font-display text-base font-semibold text-[#F1F5F9]">
              Pick a photo from your phone
            </h3>
            <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#94A3B8]">
              Choose any personal photo directly from your gallery. Original faces and full quality stay untouched, saved privately behind {companionName}&apos;s chat only.
            </p>
            <button
              type="button"
              onClick={handleOpenPhoneGallery}
              className="mt-5 inline-flex h-11 items-center gap-2 rounded-full bg-[#EC4899] px-5 text-xs font-semibold text-white hover:opacity-90"
            >
              <Smartphone className="h-4 w-4" />
              <span>Open My Phone Gallery</span>
            </button>
          </div>
        )}

        {/* Sample WhatsApp-style bubbles over live wallpaper */}
        <div className="pointer-events-none relative z-10 mx-auto flex h-full max-w-lg flex-col justify-center gap-2.5 px-4">
          <div className="mx-auto rounded-full bg-[#0B192B]/80 px-3 py-1 text-[10px] font-medium text-[#CBD5E1] backdrop-blur-sm">
            Today
          </div>
          <div className="flex justify-start">
            <div className="max-w-[78%] rounded-2xl rounded-bl-sm bg-[#302039]/95 px-3 py-2 text-[13.5px] leading-snug text-[#F1F5F9] shadow-md">
              Hey chellam 😘 saaptiya?
              <span className="ml-2 inline-block align-bottom text-[10px] text-[#CBD5E1]/80 tabular-nums">
                8:14 PM
              </span>
            </div>
          </div>
          <div className="flex justify-end">
            <div className="max-w-[78%] rounded-2xl rounded-br-sm bg-[#064456]/95 px-3 py-2 text-[13.5px] leading-snug text-[#F1F5F9] shadow-md">
              Ippo dhaan di, unga voice kekkanum ❤️
              <span className="ml-2 inline-block align-bottom text-[10px] text-[#CBD5E1]/80 tabular-nums">
                8:15 PM
              </span>
            </div>
          </div>
          {hasPreview && (
            <p className="mt-2 text-center text-[11px] font-medium text-white/80 drop-shadow">
              Drag to reposition · Pinch or use sliders to zoom
            </p>
          )}
        </div>
      </div>

      {/* Adjustment Sliders + Action Bar */}
      <div className="shrink-0 border-t border-white/10 bg-[#0B192B] px-4 py-3 space-y-3">
        {hasPreview && showSliders && (
          <div className="mx-auto grid max-w-lg gap-2.5 sm:grid-cols-3">
            <label className="space-y-1 text-[11px] text-[#CBD5E1]">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1">
                  <ZoomOut className="h-3 w-3 text-[#94A3B8]" />
                  Zoom
                  <ZoomIn className="h-3 w-3 text-[#94A3B8]" />
                </span>
                <span className="tabular-nums text-[#EC4899]">{Math.round(scale * 100)}%</span>
              </div>
              <input
                type="range"
                min={1}
                max={3}
                step={0.05}
                value={scale}
                onChange={(e) => setScale(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer accent-[#EC4899]"
              />
            </label>

            <label className="space-y-1 text-[11px] text-[#CBD5E1]">
              <div className="flex items-center justify-between">
                <span>Blur</span>
                <span className="tabular-nums text-[#EC4899]">{blur}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={20}
                step={1}
                value={blur}
                onChange={(e) => setBlur(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer accent-[#EC4899]"
              />
            </label>

            <label className="space-y-1 text-[11px] text-[#CBD5E1]">
              <div className="flex items-center justify-between">
                <span>Dimming</span>
                <span className="tabular-nums text-[#EC4899]">{dim}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={85}
                step={1}
                value={dim}
                onChange={(e) => setDim(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer accent-[#EC4899]"
              />
            </label>
          </div>
        )}

        <div className="mx-auto flex max-w-lg items-center gap-2.5">
          <button
            type="button"
            disabled={resetting || (!hasPreview && !initialSettings.hasImage)}
            onClick={handleReset}
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#142C45] px-4 text-xs font-medium text-[#F1F5F9] hover:bg-[#1b3a59] disabled:opacity-40 whitespace-nowrap"
          >
            {resetting ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
            <span>Reset Wallpaper</span>
          </button>

          <button
            type="button"
            disabled={saving || !hasPreview}
            onClick={handleSave}
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#EC4899] px-4 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40 whitespace-nowrap"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            <span>{saving ? 'Saving…' : 'Set Wallpaper'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
