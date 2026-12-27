import {
  Camera,
  CheckSquare,
  Copy,
  Download,
  FileText,
  Film,
  Forward,
  Headphones,
  Image as ImageIcon,
  Music2,
  RefreshCw,
  Reply,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type { CompanionGalleryItem, MessageItem } from '../types.ts';

export const QUICK_REACTIONS = ['❤️', '😘', '🥰', '😂', '😮', '😢', '🫂'];

export function getDateSeparatorLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round((today.getTime() - target.getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
}

export function getDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function extractMessageReaction(msg: MessageItem): string | null {
  const meta = msg.attachmentMetaJson as Record<string, unknown> | null | undefined;
  return meta && typeof meta.reaction === 'string' && meta.reaction.trim() ? meta.reaction : null;
}

export function extractReplySnippet(
  msg: MessageItem
): { id: number; role: 'user' | 'assistant'; content: string } | null {
  const meta = msg.attachmentMetaJson as Record<string, unknown> | null | undefined;
  const r = meta?.replyTo as { id?: number; role?: string; content?: string } | undefined;
  if (r && typeof r.id === 'number' && typeof r.content === 'string') {
    return {
      id: r.id,
      role: r.role === 'user' ? 'user' : 'assistant',
      content: r.content,
    };
  }
  return null;
}

export function MessageActionSheet({
  message,
  mediaItems,
  onClose,
  onReact,
  onReply,
  onCopy,
  onRegenerate,
  onForward,
  onSaveMedia,
  onShareMedia,
  onSelect,
  onDelete,
}: {
  message: MessageItem;
  mediaItems: CompanionGalleryItem[];
  onClose: () => void;
  onReact: (emoji: string | null) => void;
  onReply: () => void;
  onCopy: () => void;
  onRegenerate?: () => void;
  onForward: () => void;
  onSaveMedia: (item: CompanionGalleryItem) => void;
  onShareMedia: (item: CompanionGalleryItem) => void;
  onSelect: () => void;
  onDelete: () => void;
}) {
  const currentReaction = extractMessageReaction(message);
  const firstVisual = mediaItems.find((i) => i.mediaType === 'image' || i.mediaType === 'video' || i.mediaType === 'audio');

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-t-3xl bg-[#0B192B] p-4 pb-safe shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20 sm:hidden" />

        {/* Reaction bar */}
        <div className="mb-3 flex items-center justify-between gap-1 rounded-full bg-[#142C45] px-2.5 py-1.5">
          {QUICK_REACTIONS.map((em) => {
            const active = currentReaction === em;
            return (
              <button
                key={em}
                type="button"
                onClick={() => {
                  onReact(active ? null : em);
                  onClose();
                }}
                className={`flex h-9 w-9 items-center justify-center rounded-full text-lg transition-transform active:scale-125 ${
                  active ? 'bg-[#EC4899]/30 ring-1 ring-[#EC4899]' : 'hover:bg-white/10'
                }`}
                aria-label={`React with ${em}`}
              >
                {em}
              </button>
            );
          })}
        </div>

        {/* Action rows */}
        <div className="grid grid-cols-1 divide-y divide-white/5 text-sm text-[#F1F5F9]">
          <button
            type="button"
            onClick={() => {
              onReply();
              onClose();
            }}
            className="flex h-11 items-center gap-3 px-2 hover:bg-white/5 rounded-xl"
          >
            <Reply className="h-4 w-4 text-[#00D9FF]" />
            <span>Reply</span>
          </button>

          {message.content && (
            <button
              type="button"
              onClick={() => {
                onCopy();
                onClose();
              }}
              className="flex h-11 items-center gap-3 px-2 hover:bg-white/5 rounded-xl"
            >
              <Copy className="h-4 w-4 text-[#CBD5E1]" />
              <span>Copy</span>
            </button>
          )}

          {message.role === 'assistant' && onRegenerate && (
            <button
              type="button"
              onClick={() => {
                onRegenerate();
                onClose();
              }}
              className="flex h-11 items-center gap-3 px-2 hover:bg-white/5 rounded-xl"
            >
              <RefreshCw className="h-4 w-4 text-[#00D9FF]" />
              <span>{message.status === 'error' || message.status === 'interrupted' ? 'Retry' : 'Regenerate'}</span>
            </button>
          )}

          {firstVisual && (
            <>
              <button
                type="button"
                onClick={() => {
                  onSaveMedia(firstVisual);
                  onClose();
                }}
                className="flex h-11 items-center gap-3 px-2 hover:bg-white/5 rounded-xl"
              >
                <Download className="h-4 w-4 text-[#EC4899]" />
                <span>Save</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onShareMedia(firstVisual);
                  onClose();
                }}
                className="flex h-11 items-center gap-3 px-2 hover:bg-white/5 rounded-xl"
              >
                <Share2 className="h-4 w-4 text-[#00D9FF]" />
                <span>Share</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              onForward();
              onClose();
            }}
            className="flex h-11 items-center gap-3 px-2 hover:bg-white/5 rounded-xl"
          >
            <Forward className="h-4 w-4 text-[#CBD5E1]" />
            <span>Forward</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelect();
              onClose();
            }}
            className="flex h-11 items-center gap-3 px-2 hover:bg-white/5 rounded-xl"
          >
            <CheckSquare className="h-4 w-4 text-[#CBD5E1]" />
            <span>Select</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onDelete();
              onClose();
            }}
            className="flex h-11 items-center gap-3 px-2 text-rose-400 hover:bg-rose-500/10 rounded-xl"
          >
            <Trash2 className="h-4 w-4" />
            <span>Delete</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function AttachmentPickerSheet({
  open,
  onClose,
  onPickCamera,
  onPickGallery,
  onPickVideo,
  onPickAudio,
  onPickDocument,
  onPickSongs,
}: {
  open: boolean;
  onClose: () => void;
  onPickCamera: () => void;
  onPickGallery: () => void;
  onPickVideo: () => void;
  onPickAudio: () => void;
  onPickDocument: () => void;
  onPickSongs: () => void;
}) {
  if (!open) return null;

  const actions = [
    { label: 'Camera', icon: Camera, color: 'bg-[#EC4899]/20 text-[#F472B6]', onClick: onPickCamera },
    { label: 'Gallery', icon: ImageIcon, color: 'bg-purple-500/20 text-purple-300', onClick: onPickGallery },
    { label: 'Video', icon: Film, color: 'bg-cyan-500/20 text-[#00D9FF]', onClick: onPickVideo },
    { label: 'Audio', icon: Headphones, color: 'bg-amber-500/20 text-amber-300', onClick: onPickAudio },
    { label: 'Documents', icon: FileText, color: 'bg-sky-500/20 text-sky-300', onClick: onPickDocument },
    { label: 'Songs', icon: Music2, color: 'bg-emerald-500/20 text-emerald-300', onClick: onPickSongs },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-t-3xl bg-[#0B192B] p-5 pb-safe shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">Share</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#94A3B8] hover:bg-white/10 hover:text-white"
            aria-label="Close attachment menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-4">
          {actions.map((act) => {
            const Icon = act.icon;
            return (
              <button
                key={act.label}
                type="button"
                onClick={() => {
                  onClose();
                  act.onClick();
                }}
                className="flex flex-col items-center gap-2 rounded-2xl py-2.5 hover:bg-white/5 active:scale-95 transition-transform"
              >
                <div className={`flex h-12 w-12 items-center justify-center rounded-full ${act.color}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <span className="text-xs font-medium text-[#CBD5E1]">{act.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
