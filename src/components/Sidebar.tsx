import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeftRight,
  Brain,
  Check,
  CheckSquare,
  ChevronUp,
  Code2,
  Compass,
  Download,
  Edit3,
  FileText,
  FolderKanban,
  GitBranch,
  Heart,
  Image as ImageIcon,
  LogOut,
  MessageSquare,
  Mic,
  MoreVertical,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Plus,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { ConversationItem, UserProfile, ViewId, WorkspaceConfig } from '../types.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

export type ChatHistoryTypeFilter = 'all' | 'ai' | 'companion';
export type ChatHistoryAgeFilter = 0 | 7 | 30 | 90;

interface SidebarProps {
  config: WorkspaceConfig;
  user: UserProfile;
  view: ViewId;
  collapsed: boolean;
  mobileOpen: boolean;
  searchQuery: string;
  conversations: ConversationItem[];
  activeConversationId: number | null;
  showArchived?: boolean;
  typeFilter?: ChatHistoryTypeFilter;
  ageFilter?: ChatHistoryAgeFilter;
  onTypeFilterChange?: (t: ChatHistoryTypeFilter) => void;
  onAgeFilterChange?: (days: ChatHistoryAgeFilter) => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onNavigate: (view: ViewId) => void;
  onNewChat: (assistantType?: 'assistant' | 'developer' | 'research') => void;
  onSelectConversation: (conv: ConversationItem) => void;
  onDeleteConversation: (id: number) => Promise<void> | void;
  onBulkDeleteConversations?: (payload: {
    ids?: number[];
    deleteAll?: boolean;
    archived?: 'true' | 'false' | 'all';
    assistantType?: ChatHistoryTypeFilter;
    olderThanDays?: number | null;
  }) => Promise<number>;
  onRenameConversation?: (id: number, title: string) => Promise<void> | void;
  onToggleShowArchived?: () => void;
  onTogglePinConversation?: (conv: ConversationItem) => void;
  onToggleArchiveConversation?: (conv: ConversationItem) => void;
  onBranchConversation?: (conv: ConversationItem) => void;
  onSearchChange: (q: string) => void;
  onSwitchAccount: () => void;
  onSignOut: () => void;
}

const NAV_ITEMS: Array<{ id: ViewId; label: string; icon: typeof MessageSquare }> = [
  { id: 'chat', label: 'AI Assistant', icon: MessageSquare },
  { id: 'developer', label: 'AI Developer', icon: Code2 },
  { id: 'companion', label: 'AI Companion', icon: Heart },
  { id: 'research', label: 'Deep Research', icon: Compass },
  { id: 'images', label: 'Images', icon: ImageIcon },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'voice', label: 'Voice Assistant', icon: Mic },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'memory', label: 'Memory', icon: Brain },
];

type PendingDeleteAction =
  | { kind: 'single'; conv: ConversationItem }
  | { kind: 'selected'; ids: number[] }
  | { kind: 'all'; scopeLabel: string };

export function Sidebar({
  config,
  user,
  view,
  collapsed,
  mobileOpen,
  searchQuery,
  conversations,
  activeConversationId,
  showArchived = false,
  typeFilter = 'all',
  ageFilter = 0,
  onTypeFilterChange,
  onAgeFilterChange,
  onToggleCollapse,
  onCloseMobile,
  onNavigate,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
  onBulkDeleteConversations,
  onRenameConversation,
  onToggleShowArchived,
  onTogglePinConversation,
  onToggleArchiveConversation,
  onBranchConversation,
  onSearchChange,
  onSwitchAccount,
  onSignOut,
}: SidebarProps) {
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  // Chat history management state
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [pendingDelete, setPendingDelete] = useState<PendingDeleteAction | null>(null);
  const [deleting, setDeleting] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  // Prune stale selections when list changes
  useEffect(() => {
    const valid = new Set(conversations.map((c) => c.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<number>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [conversations]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    if (openMenuId === null) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuId]);

  const toggleSelectId = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected = conversations.length > 0 && selectedIds.size === conversations.length;
  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(conversations.map((c) => c.id)));
    }
  };

  const commitRename = async () => {
    const id = renamingId;
    const title = renameValue.trim();
    setRenamingId(null);
    if (!id || !title || !onRenameConversation) return;
    await onRenameConversation(id, title);
  };

  const scopeDescription = (() => {
    const parts: string[] = [];
    parts.push(showArchived ? 'archived' : 'active');
    if (typeFilter === 'ai') parts.push('AI Chat');
    else if (typeFilter === 'companion') parts.push('Companion');
    else parts.push('all');
    if (ageFilter > 0) parts.push(`older than ${ageFilter} days`);
    return parts.join(' ');
  })();

  const confirmPermanentDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      if (pendingDelete.kind === 'single') {
        await onDeleteConversation(pendingDelete.conv.id);
      } else if (pendingDelete.kind === 'selected' && onBulkDeleteConversations) {
        await onBulkDeleteConversations({ ids: pendingDelete.ids });
        setSelectedIds(new Set());
        setSelectMode(false);
      } else if (pendingDelete.kind === 'all' && onBulkDeleteConversations) {
        await onBulkDeleteConversations({
          deleteAll: true,
          archived: showArchived ? 'true' : 'false',
          assistantType: typeFilter,
          olderThanDays: ageFilter > 0 ? ageFilter : null,
        });
        setSelectedIds(new Set());
        setSelectMode(false);
      }
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const sidebarContent = (
    <aside
      className={`flex h-full flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] transition-[width] duration-200 ${
        collapsed && !mobileOpen ? 'w-[68px]' : 'w-[276px] max-w-[88vw]'
      }`}
    >
      {/* Top logo & collapse toggle */}
      <div className="flex h-14 shrink-0 items-center justify-between px-3">
        <button
          type="button"
          onClick={() => {
            onNewChat('assistant');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 overflow-hidden text-left whitespace-nowrap shrink-0"
          title={config.appName}
        >
          <img
            src="/vektor-icon.png"
            alt={config.appName}
            width={32}
            height={32}
            className="h-8 w-8 shrink-0 rounded-lg object-cover"
          />
          {(!collapsed || mobileOpen) && (
            <span className="font-display text-base font-semibold tracking-tight text-[var(--text-primary)] truncate">
              {config.appName}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={mobileOpen ? onCloseMobile : onToggleCollapse}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] transition-colors"
          title={mobileOpen ? 'Close menu' : collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {mobileOpen ? (
            <X className="h-4 w-4" />
          ) : collapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </button>
      </div>

      {/* New Chat button */}
      <div className="shrink-0 px-3 pb-2">
        <button
          type="button"
          onClick={() => {
            onNewChat(view === 'developer' ? 'developer' : view === 'research' ? 'research' : 'assistant');
            onCloseMobile();
          }}
          className={`flex min-h-[40px] w-full items-center gap-2 rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white hover:opacity-90 transition-opacity whitespace-nowrap ${
            collapsed && !mobileOpen ? 'justify-center px-0' : ''
          }`}
          title="New Chat"
        >
          <Plus className="h-4 w-4 shrink-0" />
          {(!collapsed || mobileOpen) && <span>New Chat</span>}
        </button>
      </div>

      {/* Search chats */}
      {(!collapsed || mobileOpen) && (
        <div className="shrink-0 px-3 pb-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search chats"
              className="w-full rounded-lg bg-[var(--bg-input)] py-1.5 pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
            />
          </div>
        </div>
      )}

      {/* Navigation & history */}
      <div className="flex-1 overflow-y-auto px-2 py-1" ref={menuContainerRef}>
        <nav className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onNavigate(item.id);
                  onCloseMobile();
                }}
                className={`flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--bg-surface-hover)] font-medium text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                } ${collapsed && !mobileOpen ? 'justify-center px-0' : ''}`}
                title={item.label}
              >
                <Icon
                  className="h-4 w-4 shrink-0"
                  style={
                    active
                      ? { color: item.id === 'companion' ? '#f472b6' : config.accentColor }
                      : item.id === 'companion'
                        ? { color: 'rgba(244, 114, 182, 0.7)' }
                        : undefined
                  }
                />
                {(!collapsed || mobileOpen) && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
          {user.role === 'admin' && (
            <button
              type="button"
              onClick={() => {
                onNavigate('admin');
                onCloseMobile();
              }}
              className={`flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors whitespace-nowrap ${
                view === 'admin'
                  ? 'bg-[var(--bg-surface-hover)] font-medium text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
              } ${collapsed && !mobileOpen ? 'justify-center px-0' : ''}`}
              title="Admin Dashboard"
            >
              <Shield
                className="h-4 w-4 shrink-0"
                style={view === 'admin' ? { color: config.accentColor } : undefined}
              />
              {(!collapsed || mobileOpen) && <span className="truncate">Admin</span>}
            </button>
          )}
        </nav>

        {/* Chat History Management */}
        {(!collapsed || mobileOpen) && (
          <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
            {/* Heading + Select Chats + Active/Archived */}
            <div className="flex items-center justify-between gap-1 px-2 pb-1.5">
              <span className="truncate text-xs font-medium text-[var(--text-muted)]">
                {showArchived ? 'Archived' : 'Chat history'}
              </span>
              <div className="flex shrink-0 items-center gap-2">
                {conversations.length > 0 && onBulkDeleteConversations && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectMode((v) => !v);
                      setSelectedIds(new Set());
                      setOpenMenuId(null);
                    }}
                    className={`text-[11px] font-medium whitespace-nowrap ${
                      selectMode ? 'text-[#A855F7]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {selectMode ? 'Done' : 'Select'}
                  </button>
                )}
                {onToggleShowArchived && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIds(new Set());
                      onToggleShowArchived();
                    }}
                    className="text-[11px] text-[var(--accent)] hover:underline whitespace-nowrap"
                  >
                    {showArchived ? 'Active' : 'Archived'}
                  </button>
                )}
              </div>
            </div>

            {/* Type filter & Age filter chips */}
            {(onTypeFilterChange || onAgeFilterChange) && (
              <div className="space-y-1.5 px-2 pb-2">
                {onTypeFilterChange && (
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--bg-input)] p-0.5 text-[10px]">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'ai', label: 'AI Chat' },
                        { id: 'companion', label: 'Companion' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSelectedIds(new Set());
                          onTypeFilterChange(opt.id);
                        }}
                        className={`rounded-md py-1 font-medium transition-colors whitespace-nowrap ${
                          typeFilter === opt.id
                            ? opt.id === 'companion'
                              ? 'bg-pink-500/25 text-pink-300'
                              : 'bg-[#A855F7]/25 text-white'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
                {onAgeFilterChange && (
                  <div className="flex items-center gap-1 text-[10px]">
                    {([0, 7, 30, 90] as const).map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => {
                          setSelectedIds(new Set());
                          onAgeFilterChange(days);
                        }}
                        className={`flex-1 rounded-md border py-0.5 font-medium transition-colors whitespace-nowrap ${
                          ageFilter === days
                            ? 'border-[#A855F7]/60 bg-[#A855F7]/20 text-purple-200'
                            : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                        title={days === 0 ? 'All dates' : `Chats older than ${days} days`}
                      >
                        {days === 0 ? 'Any' : `>${days}d`}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Multi-select action bar */}
            {selectMode && conversations.length > 0 && (
              <div className="mx-1.5 mb-2 flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-[#A855F7]/30 bg-[#A855F7]/10 px-2 py-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)] hover:text-[#A855F7]"
                >
                  {allSelected ? (
                    <CheckSquare className="h-3.5 w-3.5 text-[#A855F7]" />
                  ) : (
                    <Square className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  )}
                  <span>{allSelected ? 'Clear' : 'Select All'}</span>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={selectedIds.size === 0}
                    onClick={() => setPendingDelete({ kind: 'selected', ids: Array.from(selectedIds) })}
                    className="rounded-md bg-red-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-red-500 disabled:opacity-40"
                  >
                    Delete ({selectedIds.size})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDelete({ kind: 'all', scopeLabel: scopeDescription })}
                    className="rounded-md border border-red-500/40 bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold text-red-300 hover:bg-red-500/25"
                  >
                    Delete All
                  </button>
                </div>
              </div>
            )}

            {conversations.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-[var(--text-muted)]">
                {showArchived
                  ? 'No archived conversations.'
                  : ageFilter > 0
                    ? `No chats older than ${ageFilter} days.`
                    : 'No conversations yet.'}
              </p>
            ) : (
              <div className="space-y-0.5">
                {conversations.map((conv) => {
                  const isCompanion = conv.assistantType === 'companion';
                  const isActive =
                    activeConversationId === conv.id &&
                    (view === 'chat' || view === 'developer' || view === 'research' || view === 'companion');
                  const isSelected = selectedIds.has(conv.id);
                  const isRenaming = renamingId === conv.id;
                  const menuOpen = openMenuId === conv.id;

                  return (
                    <div
                      key={conv.id}
                      className={`group relative flex min-h-[36px] items-center gap-1 rounded-lg px-2 py-1 text-xs transition-colors ${
                        isSelected
                          ? 'bg-[#A855F7]/20 text-white'
                          : isActive
                            ? 'bg-[var(--bg-surface-hover)] text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {selectMode && (
                        <button
                          type="button"
                          onClick={() => toggleSelectId(conv.id)}
                          aria-label={isSelected ? `Deselect ${conv.title}` : `Select ${conv.title}`}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:text-white"
                        >
                          {isSelected ? (
                            <CheckSquare className="h-3.5 w-3.5 text-[#A855F7]" />
                          ) : (
                            <Square className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}

                      {isRenaming ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void commitRename();
                          }}
                          className="flex min-w-0 flex-1 items-center gap-1"
                        >
                          <input
                            autoFocus
                            type="text"
                            value={renameValue}
                            maxLength={160}
                            onChange={(e) => setRenameValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') setRenamingId(null);
                            }}
                            className="min-w-0 flex-1 rounded bg-[var(--bg-input)] px-1.5 py-0.5 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[#A855F7]"
                          />
                          <button
                            type="submit"
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[#A855F7] text-white"
                            title="Save title"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingId(null)}
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-muted)] hover:text-white"
                            title="Cancel"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              if (selectMode) {
                                toggleSelectId(conv.id);
                              } else {
                                onSelectConversation(conv);
                                onCloseMobile();
                              }
                            }}
                            className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-left"
                            title={conv.title}
                          >
                            {conv.isPinned && (
                              <Pin className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                            )}
                            {isCompanion && (
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-pink-400" />
                            )}
                            <span className="truncate">{conv.title}</span>
                          </button>

                          {!selectMode && (
                            <div className="flex shrink-0 items-center">
                              <button
                                type="button"
                                aria-haspopup="menu"
                                aria-expanded={menuOpen}
                                aria-label={`Options for ${conv.title}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenMenuId(menuOpen ? null : conv.id);
                                }}
                                className={`flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-opacity hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)] ${
                                  menuOpen
                                    ? 'opacity-100 text-[var(--text-primary)] bg-[var(--bg-input)]'
                                    : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100'
                                }`}
                              >
                                <MoreVertical className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}

                          {menuOpen && (
                            <div
                              role="menu"
                              className="absolute right-1 top-full z-40 mt-0.5 w-36 overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1 shadow-xl shadow-black/50"
                            >
                              {onRenameConversation && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenMenuId(null);
                                    setRenameValue(conv.title);
                                    setRenamingId(conv.id);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                                >
                                  <Edit3 className="h-3.5 w-3.5 text-[#A855F7]" />
                                  <span>Rename</span>
                                </button>
                              )}
                              {onTogglePinConversation && !showArchived && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenMenuId(null);
                                    onTogglePinConversation(conv);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                                >
                                  <Pin className="h-3.5 w-3.5 text-[var(--accent)]" />
                                  <span>{conv.isPinned ? 'Unpin' : 'Pin'}</span>
                                </button>
                              )}
                              {onBranchConversation && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenMenuId(null);
                                    onBranchConversation(conv);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                                >
                                  <GitBranch className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                                  <span>Branch</span>
                                </button>
                              )}
                              {onToggleArchiveConversation && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenMenuId(null);
                                    onToggleArchiveConversation(conv);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                                >
                                  <Archive className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                                  <span>{conv.isArchived ? 'Restore' : 'Archive'}</span>
                                </button>
                              )}
                              <div className="my-1 h-px bg-[var(--border-subtle)]" />
                              <button
                                type="button"
                                role="menuitem"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenMenuId(null);
                                  setPendingDelete({ kind: 'single', conv });
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-red-400 hover:bg-red-500/15"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Delete</span>
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom user profile menu */}
      <div className="relative shrink-0 border-t border-[var(--border-subtle)] p-2" ref={profileMenuRef}>
        {(!collapsed || mobileOpen) && (
          <div className="mb-1.5 empty:hidden">
            <PWAInstallButton
              compact
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-2.5 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/15 transition-colors"
            />
          </div>
        )}
        {profileMenuOpen && (
          <div
            role="menu"
            className={`absolute bottom-full z-50 mb-2 overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 shadow-2xl shadow-black/50 ${
              collapsed && !mobileOpen ? 'left-2 w-56' : 'left-2 right-2'
            }`}
          >
            <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-2.5 py-2">
              {user.photoUrl ? (
                <img
                  src={user.photoUrl}
                  alt={user.displayName || user.email || user.phoneNumber || 'User'}
                  referrerPolicy="no-referrer"
                  className="h-8 w-8 shrink-0 rounded-full object-cover"
                />
              ) : (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent)]/20 text-xs font-semibold text-[var(--accent)]">
                  {(user.displayName || user.email || user.phoneNumber || 'U').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                  {user.displayName || user.phoneNumber || 'User'}
                </p>
                <p className="truncate text-[11px] text-[var(--text-muted)]">
                  {user.email || user.phoneNumber || ''}
                </p>
              </div>
            </div>

            <div className="mt-1 space-y-0.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(false);
                  onNavigate('settings');
                  onCloseMobile();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
              >
                <Settings className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                <span>Settings</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(false);
                  onNavigate('settings');
                  onCloseMobile();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                <span>Personalization</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(false);
                  onNavigate('memory');
                  onCloseMobile();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
              >
                <Brain className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                <span>Memory</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(false);
                  onNavigate('install');
                  onCloseMobile();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
              >
                <Download className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                <span>Install App</span>
              </button>
            </div>

            <div className="my-1 h-px bg-[var(--border-subtle)]" />

            <div className="space-y-0.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(false);
                  onCloseMobile();
                  onSwitchAccount();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                <span>Switch Account</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(false);
                  onCloseMobile();
                  onSignOut();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs text-red-400 hover:bg-red-500/10 transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Log out</span>
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setProfileMenuOpen((open) => !open)}
          aria-expanded={profileMenuOpen}
          aria-haspopup="menu"
          className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors hover:bg-[var(--bg-surface-hover)] ${
            collapsed && !mobileOpen ? 'justify-center px-0' : ''
          }`}
          title={user.displayName || user.email || user.phoneNumber || 'User'}
        >
          {user.photoUrl ? (
            <img
              src={user.photoUrl}
              alt={user.displayName || user.email || user.phoneNumber || 'User'}
              referrerPolicy="no-referrer"
              className="h-8 w-8 shrink-0 rounded-full object-cover"
            />
          ) : (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent)]/20 text-xs font-semibold text-[var(--accent)]">
              {(user.displayName || user.email || user.phoneNumber || 'U').slice(0, 1).toUpperCase()}
            </div>
          )}
          {(!collapsed || mobileOpen) && (
            <>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                  {user.displayName || user.phoneNumber || 'User'}
                </p>
                <p className="truncate text-[11px] text-[var(--text-muted)]">
                  {user.email || user.phoneNumber || ''}
                </p>
              </div>
              <ChevronUp
                className={`h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform ${
                  profileMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </>
          )}
        </button>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden h-full lg:block">{sidebarContent}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="h-full">{sidebarContent}</div>
          <div className="flex-1 bg-black/55 backdrop-blur-[1px]" onClick={onCloseMobile} />
        </div>
      )}

      {/* Permanent Deletion Confirmation Dialog */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => !deleting && setPendingDelete(null)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 text-[var(--text-primary)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-base font-semibold">
              {pendingDelete.kind === 'single'
                ? 'Delete conversation?'
                : pendingDelete.kind === 'selected'
                  ? `Delete ${pendingDelete.ids.length} selected chat${pendingDelete.ids.length === 1 ? '' : 's'}?`
                  : `Delete all ${pendingDelete.scopeLabel} chats?`}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
              {pendingDelete.kind === 'single'
                ? `"${pendingDelete.conv.title}" and its messages will be permanently deleted.`
                : 'Matching conversations and their messages will be permanently removed from the database.'}{' '}
              Gallery files, My World, Our Life, character settings, and independent saved memories will be preserved.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
                className="min-h-[40px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-4 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void confirmPermanentDelete()}
                className="min-h-[40px] rounded-xl bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
              >
                {deleting ? 'Deleting…' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
