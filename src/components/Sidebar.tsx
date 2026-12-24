import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeftRight,
  Brain,
  CheckSquare,
  ChevronUp,
  Code2,
  Compass,
  Download,
  FileText,
  FolderKanban,
  GitBranch,
  Heart,
  Image as ImageIcon,
  LogOut,
  MessageSquare,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Plus,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { ConversationItem, UserProfile, ViewId, WorkspaceConfig } from '../types.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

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
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onNavigate: (view: ViewId) => void;
  onNewChat: (assistantType?: 'assistant' | 'developer' | 'research') => void;
  onSelectConversation: (conv: ConversationItem) => void;
  onDeleteConversation: (id: number) => void;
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
  onToggleCollapse,
  onCloseMobile,
  onNavigate,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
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

  const sidebarContent = (
    <aside
      className={`flex h-full flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] transition-[width] duration-200 ${
        collapsed ? 'w-[68px]' : 'w-[264px]'
      }`}
    >
      {/* Top logo & collapse toggle */}
      <div className="flex h-14 items-center justify-between px-3">
        <button
          type="button"
          onClick={() => onNewChat('assistant')}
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
          {!collapsed && (
            <span className="font-display text-base font-semibold tracking-tight text-[var(--text-primary)] truncate">
              {config.appName}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={mobileOpen ? onCloseMobile : onToggleCollapse}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] transition-colors"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
      </div>

      {/* New Chat button */}
      <div className="px-3 pb-2">
        <button
          type="button"
          onClick={() => {
            onNewChat(view === 'developer' ? 'developer' : view === 'research' ? 'research' : 'assistant');
            onCloseMobile();
          }}
          className={`flex w-full items-center gap-2 rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white hover:opacity-90 transition-opacity whitespace-nowrap ${
            collapsed ? 'justify-center px-0' : ''
          }`}
          title="New Chat"
        >
          <Plus className="h-4 w-4 shrink-0" />
          {!collapsed && <span>New Chat</span>}
        </button>
      </div>

      {/* Search chats */}
      {!collapsed && (
        <div className="px-3 pb-2">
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
      <div className="flex-1 overflow-y-auto px-2 py-1">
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
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--bg-surface-hover)] font-medium text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                } ${collapsed ? 'justify-center px-0' : ''}`}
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
                {!collapsed && <span className="truncate">{item.label}</span>}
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
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors whitespace-nowrap ${
                view === 'admin'
                  ? 'bg-[var(--bg-surface-hover)] font-medium text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
              } ${collapsed ? 'justify-center px-0' : ''}`}
              title="Admin Dashboard"
            >
              <Shield
                className="h-4 w-4 shrink-0"
                style={view === 'admin' ? { color: config.accentColor } : undefined}
              />
              {!collapsed && <span className="truncate">Admin</span>}
            </button>
          )}
        </nav>

        {/* Recent Chat History */}
        {!collapsed && (
          <div className="mt-5 border-t border-[var(--border-subtle)] pt-3">
            <div className="flex items-center justify-between px-2.5 pb-1.5">
              <span className="text-xs font-medium text-[var(--text-muted)]">
                {showArchived ? 'Archived' : 'Chat history'}
              </span>
              {onToggleShowArchived && (
                <button
                  type="button"
                  onClick={onToggleShowArchived}
                  className="text-[11px] text-[var(--accent)] hover:underline whitespace-nowrap"
                >
                  {showArchived ? 'Active' : 'Archived'}
                </button>
              )}
            </div>
            {conversations.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-[var(--text-muted)]">
                {showArchived ? 'No archived conversations.' : 'No conversations yet.'}
              </p>
            ) : (
              <div className="space-y-0.5">
                {conversations.map((conv) => {
                  const isCompanion = conv.assistantType === 'companion';
                  const isActive =
                    activeConversationId === conv.id &&
                    (view === 'chat' || view === 'developer' || view === 'research' || view === 'companion');
                  return (
                    <div
                      key={conv.id}
                      className={`group flex items-center gap-0.5 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                        isActive
                          ? 'bg-[var(--bg-surface-hover)] text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectConversation(conv);
                          onCloseMobile();
                        }}
                        className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-left"
                        title={conv.title}
                      >
                        {conv.isPinned && (
                          <Pin className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                        )}
                        {isCompanion && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-pink-400" />}
                        <span className="truncate">{conv.title}</span>
                      </button>
                      <div className="flex shrink-0 items-center opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        {onTogglePinConversation && !showArchived && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onTogglePinConversation(conv);
                            }}
                            className={`rounded p-1 hover:bg-[var(--bg-input)] ${
                              conv.isPinned ? 'text-[var(--accent)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                            title={conv.isPinned ? 'Unpin conversation' : 'Pin conversation'}
                          >
                            <Pin className="h-3 w-3" />
                          </button>
                        )}
                        {onBranchConversation && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onBranchConversation(conv);
                            }}
                            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]"
                            title="Branch conversation"
                          >
                            <GitBranch className="h-3 w-3" />
                          </button>
                        )}
                        {onToggleArchiveConversation && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleArchiveConversation(conv);
                            }}
                            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]"
                            title={conv.isArchived ? 'Restore conversation' : 'Archive conversation'}
                          >
                            <Archive className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteConversation(conv.id);
                          }}
                          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-input)] hover:text-red-500"
                          title="Delete conversation"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom user profile menu */}
      <div className="relative border-t border-[var(--border-subtle)] p-2" ref={profileMenuRef}>
        {!collapsed && (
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
              collapsed ? 'left-2 w-56' : 'left-2 right-2'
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
          className={`flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors hover:bg-[var(--bg-surface-hover)] ${
            collapsed ? 'justify-center px-0' : ''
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
          {!collapsed && (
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
      <div className="hidden h-full md:block">{sidebarContent}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="h-full">{sidebarContent}</div>
          <div className="flex-1 bg-black/50" onClick={onCloseMobile} />
        </div>
      )}
    </>
  );
}
