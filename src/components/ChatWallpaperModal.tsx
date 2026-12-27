import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { isNativePlatform } from '../lib/api.ts';
import { authFetch } from '../lib/firebase.ts';
import { pickWallpaperNative } from '../lib/native.ts';
import type { ChatWallpaperSettings, CompanionGalleryItem } from '../types.ts';
import { usePrivateMediaUrl } from './CompanionMediaMessage.tsx';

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

function PrivateGalleryPickerTile({
  item,
  selected,
  onSelect,
}: {
  item: CompanionGalleryItem;
  selected: boolean;
  onSelect: (item: CompanionGalleryItem, previewBlobUrl: string | null) => void;
}) {
  const { blobUrl, error } = usePrivateMediaUrl(item.fileUrl);

  return (
    <button
      type="button"
      onClick={() => onSelect(item, blobUrl)}
      disabled={!blobUrl || Boolean(error)}
      className={`group relative aspect-[3/4] overflow-hidden rounded-xl border bg-[#071525] transition-all disabled:opacity-40 ${
        selected
          ? 'border-[#EC4899] ring-2 ring-[#EC4899]/40'
          : 'border-white/10 hover:border-[#EC4899]/50'
      }`}
    >
      {blobUrl ? (
        <img
          src={blobUrl}
          alt={item.title}
          loading="lazy"
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-[#64748B]">
          {error ? <ImageIcon className="h-4 w-4" /> : <Loader2 className="h-4 w-4 animate-spin" />}
        </div>
      )}
      {selected && (
        <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#EC4899] text-white shadow">
          <Check className="h-3 w-3" />
        </span>
      )}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent px-1.5 py-1 text-left">
        <p className="truncate text-[10px] font-medium text-white">{item.title}</p>
      </div>
    </button>
  );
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

  const [sourceTab, setSourceTab] = useState<'preview' | 'private_gallery'>('preview');
  const [galleryItems, setGalleryItems] = useState<CompanionGalleryItem[]>([]);
  const [galleryLoading, setGalleryLoading] = useState(false);

  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingGalleryId, setPendingGalleryId] = useState<number | null>(null);
  const [removedDraft, setRemovedDraft] = useState(false);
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
    setSourceTab('preview');
    setPendingFile(null);
    setPendingGalleryId(null);
    setRemovedDraft(false);
    setPreviewUrl(initialSettings.enabled ? currentImageUrl : currentImageUrl);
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

  const loadPrivateGalleryImages = useCallback(async () => {
    setGalleryLoading(true);
    try {
      const res = await authFetch('/api/companion/gallery?category=all');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load private gallery.');
      const items = (Array.isArray(data.items) ? data.items : []) as CompanionGalleryItem[];
      const eligible = items.filter(
        (it) =>
          it.mediaType === 'image' &&
          ['image/png', 'image/jpeg', 'image/webp'].includes((it.mimeType || '').toLowerCase()) &&
          it.isAvailable !== false &&
          Boolean(it.fileUrl)
      );
      setGalleryItems(eligible);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not load private gallery.', 'error');
    } finally {
      setGalleryLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    if (open && sourceTab === 'private_gallery' && galleryItems.length === 0 && !galleryLoading) {
      void loadPrivateGalleryImages();
    }
  }, [open, sourceTab, galleryItems.length, galleryLoading, loadPrivateGalleryImages]);

  if (!open) return null;

  const hasPreview = Boolean(previewUrl && !removedDraft);
  const canSave =
    hasPreview || removedDraft || initialSettings.hasImage;

  const handleOpenPhoneGallery = async () => {
    if (isNativePlatform()) {
      setPicking(true);
      try {
        const picked = await pickWallpaperNative();
        if (picked) {
          setPendingFile(picked.file);
          setPendingGalleryId(null);
          setRemovedDraft(false);
          setPreviewUrl(picked.previewUrl);
          setScale(1);
          setPosX(50);
          setPosY(50);
          setSourceTab('preview');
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
    setPendingGalleryId(null);
    setRemovedDraft(false);
    setPreviewUrl(url);
    setScale(1);
    setPosX(50);
    setPosY(50);
    setSourceTab('preview');
  };

  const handleSelectGalleryItem = (item: CompanionGalleryItem, previewBlobUrl: string | null) => {
    if (!previewBlobUrl) return;
    setPendingFile(null);
    setPendingGalleryId(item.id);
    setRemovedDraft(false);
    setPreviewUrl(previewBlobUrl);
    setScale(1);
    setPosX(50);
    setPosY(50);
    setSourceTab('preview');
  };

  const handleRemoveDraft = () => {
    setPendingFile(null);
    setPendingGalleryId(null);
    setRemovedDraft(true);
    setPreviewUrl(null);
    setSourceTab('preview');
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
    if (!canSave || saving) return;
    setSaving(true);
    try {
      if (removedDraft) {
        const res = await authFetch('/api/companion/wallpaper', { method: 'DELETE' });
        if (!res.ok) throw new Error('Could not remove wallpaper.');
        onSaved(DEFAULT_WP, null, null);
        onToast(`Custom wallpaper removed for ${companionName}'s chat.`);
      } else if (pendingFile) {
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
        onSaved(data.settings, data.fileUrl, null);
        onToast(`Chat appearance saved for ${companionName}.`);
      } else if (pendingGalleryId) {
        const res = await authFetch('/api/companion/wallpaper/from-gallery', {
          method: 'POST',
          body: JSON.stringify({
            galleryItemId: pendingGalleryId,
            scale,
            posX,
            posY,
            blur,
            dim,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not apply gallery wallpaper.');
        onSaved(data.settings, data.fileUrl, null);
        onToast(`Chat appearance saved from Private Gallery.`);
      } else {
        const res = await authFetch('/api/companion/wallpaper/settings', {
          method: 'PUT',
          body: JSON.stringify({ enabled: true, scale, posX, posY, blur, dim }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not update wallpaper.');
        onSaved(data.settings, data.fileUrl, null);
        onToast(`Chat appearance updated for ${companionName}.`);
      }
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save chat appearance.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = async () => {
    if (resetting) return;
    setResetting(true);
    try {
      const res = await authFetch('/api/companion/wallpaper', { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not reset default background.');
      setPendingFile(null);
      setPendingGalleryId(null);
      setRemovedDraft(false);
      setPreviewUrl(null);
      setScale(1);
      setPosX(50);
      setPosY(50);
      setBlur(0);
      setDim(28);
      onSaved(DEFAULT_WP, null, null);
      onToast('Chat background reset to default.');
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to reset default.', 'error');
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
            aria-label="Close chat appearance"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#F1F5F9] hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h2 className="truncate font-display text-sm font-semibold text-[#F1F5F9]">
              Chat Appearance
            </h2>
            <p className="truncate text-[11px] text-[#94A3B8]">
              {companionName}&apos;s chat · Private · Free
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {sourceTab === 'preview' && hasPreview && (
            <button
              type="button"
              onClick={() => setShowSliders((v) => !v)}
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                showSliders ? 'bg-[#EC4899]/20 text-[#EC4899]' : 'text-[#94A3B8] hover:bg-white/10 hover:text-white'
              }`}
              title="Toggle appearance sliders"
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
            <span className="hidden sm:inline">Phone Gallery</span>
            <span className="sm:hidden">Phone</span>
          </button>
        </div>
      </header>

      {/* Source Tabs */}
      <div className="flex shrink-0 items-center gap-2 border-b border-white/10 bg-[#081320] px-3 py-2 sm:px-4">
        <button
          type="button"
          onClick={() => setSourceTab('preview')}
          className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
            sourceTab === 'preview'
              ? 'bg-[#EC4899]/20 text-[#F9A8D4] border border-[#EC4899]/50'
              : 'text-[#94A3B8] hover:bg-white/5 hover:text-white border border-transparent'
          }`}
        >
          <ImagePlus className="h-3.5 w-3.5" />
          <span>Preview</span>
        </button>
        <button
          type="button"
          onClick={() => setSourceTab('private_gallery')}
          className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
            sourceTab === 'private_gallery'
              ? 'bg-[#A855F7]/20 text-[#E9D5FF] border border-[#A855F7]/50'
              : 'text-[#94A3B8] hover:bg-white/5 hover:text-white border border-transparent'
          }`}
        >
          <ImageIcon className="h-3.5 w-3.5" />
          <span>Private Gallery</span>
        </button>
        <button
          type="button"
          onClick={handleOpenPhoneGallery}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/10 px-3 text-xs font-medium text-[#CBD5E1] hover:bg-white/5"
        >
          <Smartphone className="h-3.5 w-3.5 text-[#38BDF8]" />
          <span>Change Wallpaper</span>
        </button>
        {hasPreview && (
          <button
            type="button"
            onClick={handleRemoveDraft}
            className="ml-auto inline-flex h-8 items-center gap-1 rounded-full border border-red-400/25 bg-red-500/10 px-2.5 text-[11px] font-medium text-red-300 hover:bg-red-500/20"
          >
            <Trash2 className="h-3 w-3" />
            <span className="hidden sm:inline">Remove</span>
          </button>
        )}
      </div>

      {/* Body: Preview OR Private Gallery Picker */}
      {sourceTab === 'private_gallery' ? (
        <div className="flex-1 overflow-y-auto p-3 sm:p-5">
          <div className="mx-auto max-w-3xl space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#F1F5F9]">
                  Choose from {companionName}&apos;s Private Gallery
                </h3>
                <p className="text-xs text-[#94A3B8]">
                  Only available PNG, JPEG, and WebP photos are shown. Nothing changes until you click Save Changes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadPrivateGalleryImages()}
                className="shrink-0 rounded-full bg-[#142C45] px-3 py-1.5 text-xs text-[#CBD5E1] hover:bg-[#1b3a59]"
              >
                Refresh
              </button>
            </div>

            {galleryLoading ? (
              <div className="flex items-center justify-center gap-2 py-16 text-xs text-[#94A3B8]">
                <Loader2 className="h-4 w-4 animate-spin text-[#A855F7]" />
                <span>Loading your private gallery photos…</span>
              </div>
            ) : galleryItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/15 bg-[#0B192B]/60 p-10 text-center">
                <ImageIcon className="mx-auto h-8 w-8 text-[#64748B]" />
                <p className="mt-2 text-sm font-medium text-[#CBD5E1]">No available static photos found</p>
                <p className="mt-1 text-xs text-[#94A3B8]">
                  Upload PNG/JPEG/WebP photos to your Private Gallery or choose directly from your Phone Gallery.
                </p>
                <button
                  type="button"
                  onClick={handleOpenPhoneGallery}
                  className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-full bg-[#EC4899] px-4 text-xs font-semibold text-white hover:opacity-90"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>Open Phone Gallery</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5">
                {galleryItems.map((it) => (
                  <PrivateGalleryPickerTile
                    key={it.id}
                    item={it}
                    selected={pendingGalleryId === it.id}
                    onSelect={handleSelectGalleryItem}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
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
                {removedDraft ? 'Wallpaper will be removed on Save' : 'Default Chat Background (#071018)'}
              </h3>
              <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#94A3B8]">
                {removedDraft
                  ? 'Click Save Changes below to apply the default dark navy chat background.'
                  : `Manually pick a photo from your Phone Gallery or ${companionName}'s Private Gallery. Saved privately for your account only.`}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenPhoneGallery}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-[#EC4899] px-4 text-xs font-semibold text-white hover:opacity-90"
                >
                  <Smartphone className="h-4 w-4" />
                  <span>Phone Gallery</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSourceTab('private_gallery')}
                  className="inline-flex h-10 items-center gap-2 rounded-full border border-[#A855F7]/40 bg-[#142C45] px-4 text-xs font-semibold text-[#F1F5F9] hover:bg-[#1b3a59]"
                >
                  <ImageIcon className="h-4 w-4 text-[#A855F7]" />
                  <span>Private Gallery</span>
                </button>
              </div>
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
                Drag or use sliders to position · Changes apply only on Save Changes
              </p>
            )}
          </div>
        </div>
      )}

      {/* Adjustment Sliders + Action Bar */}
      <div className="shrink-0 border-t border-white/10 bg-[#0B192B] px-4 py-3 space-y-3">
        {sourceTab === 'preview' && hasPreview && showSliders && (
          <div className="mx-auto grid max-w-xl gap-2.5 sm:grid-cols-5">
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

            <label className="space-y-1 text-[11px] text-[#CBD5E1]">
              <div className="flex items-center justify-between">
                <span>Position X</span>
                <span className="tabular-nums text-[#A855F7]">{posX}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={posX}
                onChange={(e) => setPosX(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer accent-[#A855F7]"
              />
            </label>

            <label className="space-y-1 text-[11px] text-[#CBD5E1]">
              <div className="flex items-center justify-between">
                <span>Position Y</span>
                <span className="tabular-nums text-[#A855F7]">{posY}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={posY}
                onChange={(e) => setPosY(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer accent-[#A855F7]"
              />
            </label>
          </div>
        )}

        <div className="mx-auto flex max-w-xl items-center gap-2">
          <button
            type="button"
            disabled={resetting || (!hasPreview && !initialSettings.hasImage && !removedDraft)}
            onClick={handleResetDefault}
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#142C45] px-3 text-xs font-medium text-[#F1F5F9] hover:bg-[#1b3a59] disabled:opacity-40 whitespace-nowrap"
          >
            {resetting ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
            <span>Reset Default</span>
          </button>

          <button
            type="button"
            disabled={saving || !canSave}
            onClick={handleSave}
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#EC4899] px-3 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40 whitespace-nowrap"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            <span>{saving ? 'Saving…' : 'Save Changes'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
