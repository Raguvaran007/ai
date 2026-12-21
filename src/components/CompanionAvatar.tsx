import { useEffect, useState } from 'react';
import { Flower2, Heart, Moon, Sparkles, Star, Waves } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { CompanionPresetAvatar } from '../types.ts';

const PRESET_MAP: Record<string, CompanionPresetAvatar> = {
  'preset:aurora': { id: 'preset:aurora', label: 'Aurora', from: '#ec4899', to: '#06b6d4', glyph: 'spark' },
  'preset:rose': { id: 'preset:rose', label: 'Rose Glow', from: '#f43f5e', to: '#ec4899', glyph: 'heart' },
  'preset:moon': { id: 'preset:moon', label: 'Night Moon', from: '#6366f1', to: '#ec4899', glyph: 'moon' },
  'preset:lotus': { id: 'preset:lotus', label: 'Lotus', from: '#d946ef', to: '#f472b6', glyph: 'lotus' },
  'preset:star': { id: 'preset:star', label: 'Starlight', from: '#0ea5e9', to: '#a855f7', glyph: 'star' },
  'preset:wave': { id: 'preset:wave', label: 'Soft Wave', from: '#14b8a6', to: '#ec4899', glyph: 'wave' },
};

function PresetIcon({ glyph, className }: { glyph: CompanionPresetAvatar['glyph']; className: string }) {
  switch (glyph) {
    case 'heart':
      return <Heart className={className} />;
    case 'moon':
      return <Moon className={className} />;
    case 'lotus':
      return <Flower2 className={className} />;
    case 'star':
      return <Star className={className} />;
    case 'wave':
      return <Waves className={className} />;
    default:
      return <Sparkles className={className} />;
  }
}

interface CompanionAvatarProps {
  avatarUrl: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CompanionAvatarProps['size']>, { box: string; icon: string }> = {
  xs: { box: 'h-6 w-6 rounded-full', icon: 'h-3 w-3' },
  sm: { box: 'h-8 w-8 rounded-full', icon: 'h-4 w-4' },
  md: { box: 'h-10 w-10 rounded-full', icon: 'h-5 w-5' },
  lg: { box: 'h-14 w-14 rounded-2xl', icon: 'h-7 w-7' },
  xl: { box: 'h-20 w-20 rounded-2xl', icon: 'h-9 w-9' },
};

export function CompanionAvatar({ avatarUrl, name, size = 'md', className = '' }: CompanionAvatarProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const isCustomApi = /^\/api\/companion\/avatars\/\d+$/.test(avatarUrl);
  const dims = SIZE_CLASSES[size];

  useEffect(() => {
    if (!isCustomApi) {
      setBlobUrl(null);
      return;
    }
    let revoked = false;
    let currentUrl: string | null = null;
    (async () => {
      try {
        const res = await authFetch(avatarUrl);
        if (!res.ok) return;
        const blob = await res.blob();
        if (revoked) return;
        currentUrl = URL.createObjectURL(blob);
        setBlobUrl(currentUrl);
      } catch {
        setBlobUrl(null);
      }
    })();
    return () => {
      revoked = true;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [avatarUrl, isCustomApi]);

  if (isCustomApi && blobUrl) {
    return (
      <img
        src={blobUrl}
        alt={name}
        className={`${dims.box} shrink-0 object-cover ring-1 ring-pink-500/30 ${className}`}
      />
    );
  }

  const preset = PRESET_MAP[avatarUrl] || PRESET_MAP['preset:aurora'];
  return (
    <div
      className={`${dims.box} flex shrink-0 items-center justify-center text-white ring-1 ring-white/15 ${className}`}
      style={{
        backgroundImage: `linear-gradient(135deg, ${preset.from}, ${preset.to})`,
      }}
      aria-label={name}
    >
      <PresetIcon glyph={preset.glyph} className={dims.icon} />
    </div>
  );
}
