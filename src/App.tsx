import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type ConfirmationResult, type User as FirebaseUser } from 'firebase/auth';
import { Loader2, MailCheck, WifiOff } from 'lucide-react';
import { isNativePlatform } from './lib/api.ts';
import {
  auth,
  authFetch,
  createAccountWithEmail,
  FIREBASE_PROJECT_ID,
  handleAuthRedirectResult,
  initNativeAuthDeepLinkListener,
  isTransientNetworkError,
  logOut,
  mapAuthError,
  publicApiFetch,
  readJsonResponse,
  refreshEmailVerificationStatus,
  resendVerificationEmail,
  sendPasswordReset,
  sendPhoneOtp,
  signInWithEmail,
  signInWithGoogle,
  verifyPhoneOtp,
  type MappedAuthError,
} from './lib/firebase.ts';
import {
  cacheConversationsOffline,
  cacheMessagesOffline,
  clearOfflineCacheForUser,
  hideSplashScreenSafe,
  initNativeBackButton,
  initNativeKeyboardListeners,
  initNetworkListener,
  loadCachedConversations,
  loadCachedMessages,
  syncNativeTheme,
} from './lib/native.ts';
import type {
  ConversationItem,
  DocumentItem,
  MemoryItem,
  MessageItem,
  ProjectItem,
  UserPreferences,
  UserProfile,
  ViewId,
  WorkspaceConfig,
} from './types.ts';
import { AdminView } from './components/AdminView.tsx';
import { AuthView } from './components/AuthView.tsx';
import { ChatView } from './components/ChatView.tsx';
import { CompanionView } from './components/CompanionView.tsx';
import { DocumentsView } from './components/DocumentsView.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ImagesView } from './components/ImagesView.tsx';
import { InstallView } from './components/InstallView.tsx';
import { MemoryView } from './components/MemoryView.tsx';
import { MobileAuthBridge } from './components/MobileAuthBridge.tsx';
import { ProjectsView } from './components/ProjectsView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { Sidebar, type ChatHistoryAgeFilter, type ChatHistoryTypeFilter } from './components/Sidebar.tsx';
import { TasksView } from './components/TasksView.tsx';
import { VoiceView } from './components/VoiceView.tsx';

const DEFAULT_CONFIG: WorkspaceConfig = {
  appName: 'Vektor',
  logoText: 'V',
  accentColor: '#00D9FF',
  defaultModel: 'vektor-auto',
  defaultTheme: 'dark',
  memoryEnabled: true,
  webSearchEnabled: true,
  voiceEnabled: true,
  visionEnabled: true,
  models: [
    {
      id: 'vektor-auto',
      label: 'Vektor Auto',
      displayName: 'Vektor Auto',
      role: 'Intelligent Routing',
      description: 'Automatically routes each request to the best model, tool, or file generator.',
      contextLimit: 32768,
      supportsVision: true,
      supportsSearch: true,
      tier: 'auto',
      availability: 'available',
      costTier: 'free',
    },
  ],
};

export default function App() {
  const isMobileAuthBridge =
    typeof window !== 'undefined' && window.location.pathname === '/auth/mobile';

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [config, setConfig] = useState<WorkspaceConfig>(DEFAULT_CONFIG);
  const [signingIn, setSigningIn] = useState(false);
  const [signingInLabel, setSigningInLabel] = useState<string | null>(null);
  const [authError, setAuthError] = useState<MappedAuthError | null>(null);
  const [pendingFirebaseUser, setPendingFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authInitialScreen, setAuthInitialScreen] = useState<'welcome' | 'login'>('welcome');
  const [needsEmailVerification, setNeedsEmailVerification] = useState(false);
  const [verifyingEmail, setVerifyingEmail] = useState(false);
  const freshSignInRef = useRef(false);
  const syncingUidRef = useRef<string | null>(null);

  const [view, setView] = useState<ViewId>('chat');
  const [showPublicInstall, setShowPublicInstall] = useState(
    typeof window !== 'undefined' &&
      (window.location.pathname === '/install' || window.location.pathname === '/install/')
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [chatTypeFilter, setChatTypeFilter] = useState<ChatHistoryTypeFilter>('all');
  const [chatAgeFilter, setChatAgeFilter] = useState<ChatHistoryAgeFilter>(0);
  const [activeConversation, setActiveConversation] = useState<ConversationItem | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<number | null>(null);
  const [preselectedDocIds, setPreselectedDocIds] = useState<number[]>([]);
  const [prefilledPrompt, setPrefilledPrompt] = useState<string>('');

  const [toast, setToast] = useState<{ msg: string; kind: 'info' | 'error' } | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const userIdRef = useRef<number | null>(null);
  const backStateRef = useRef({ mobileMenuOpen: false, view: 'chat' as ViewId });

  useEffect(() => {
    userIdRef.current = user?.id ?? null;
  }, [user?.id]);

  useEffect(() => {
    backStateRef.current = { mobileMenuOpen, view };
  }, [mobileMenuOpen, view]);

  const showToast = useCallback((msg: string, kind: 'info' | 'error' = 'info') => {
    setToast({ msg, kind });
    setTimeout(() => {
      setToast((cur) => (cur?.msg === msg ? null : cur));
    }, 3500);
  }, []);

  // Native Capacitor initialization: splash hide, network status, keyboard, Android back button
  useEffect(() => {
    let cleanupNet: (() => void) | undefined;
    let cleanupKb: (() => void) | undefined;
    let cleanupBack: (() => void) | undefined;

    hideSplashScreenSafe();

    initNetworkListener((connected) => setIsOnline(connected)).then((fn) => {
      cleanupNet = fn;
    });
    initNativeKeyboardListeners((h) => setKeyboardHeight(h)).then((fn) => {
      cleanupKb = fn;
    });

    // Browser & PWA virtual keyboard awareness via visualViewport API
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const onViewportResize = () => {
      if (!vv) return;
      const delta = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setKeyboardHeight(delta > 120 ? delta : 0);
    };
    if (vv) {
      vv.addEventListener('resize', onViewportResize);
      vv.addEventListener('scroll', onViewportResize);
    }

    initNativeBackButton(() => {
      if (backStateRef.current.mobileMenuOpen) {
        setMobileMenuOpen(false);
        return true;
      }
      if (backStateRef.current.view !== 'chat') {
        setView('chat');
        return true;
      }
      return false;
    }).then((fn) => {
      cleanupBack = fn;
    });

    return () => {
      cleanupNet?.();
      cleanupKb?.();
      cleanupBack?.();
      if (vv) {
        vv.removeEventListener('resize', onViewportResize);
        vv.removeEventListener('scroll', onViewportResize);
      }
    };
  }, []);

  // Load public workspace branding/config safely (never crashes if proxy returns HTML)
  const loadConfig = useCallback(async () => {
    try {
      const res = await publicApiFetch('/api/config');
      const parsed = await readJsonResponse<WorkspaceConfig>(res, { method: 'GET', path: '/api/config' });
      if (parsed.ok) {
        setConfig(parsed.data);
        document.title = `${parsed.data.appName} Workspace`;
      }
    } catch {
      // keep defaults
    }
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  // Apply theme & accent color CSS variables globally + sync native status bar
  useEffect(() => {
    const theme = preferences?.theme ?? config.defaultTheme ?? 'dark';
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    syncNativeTheme(theme);
    const accent = preferences?.accentColor || config.accentColor || '#8B5CF6';
    root.style.setProperty('--accent', accent);
  }, [preferences?.theme, preferences?.accentColor, config.defaultTheme, config.accentColor]);

  const loadConversations = useCallback(
    async (
      q = '',
      archived = false,
      typeFilter: ChatHistoryTypeFilter = 'all',
      ageFilter: ChatHistoryAgeFilter = 0
    ) => {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      params.set('archived', archived ? 'true' : 'false');
      if (typeFilter !== 'all') params.set('assistantType', typeFilter);
      if (ageFilter > 0) params.set('olderThanDays', String(ageFilter));
      const url = `/api/conversations?${params.toString()}`;
      try {
        const res = await authFetch(url);
        const parsed = await readJsonResponse<{ conversations?: ConversationItem[] }>(res, {
          method: 'GET',
          path: '/api/conversations',
        });
        if (parsed.ok) {
          const rows: ConversationItem[] = parsed.data.conversations ?? [];
          setConversations(rows);
          if (!q.trim() && !archived && typeFilter === 'all' && ageFilter === 0 && userIdRef.current) {
            cacheConversationsOffline(userIdRef.current, rows);
          }
        }
      } catch {
        if (!q.trim() && !archived && typeFilter === 'all' && ageFilter === 0 && userIdRef.current) {
          const cached = await loadCachedConversations(userIdRef.current);
          if (cached.length > 0) setConversations(cached);
        }
      }
    },
    []
  );

  const loadDocuments = useCallback(async () => {
    try {
      const res = await authFetch('/api/documents');
      const parsed = await readJsonResponse<{ documents?: DocumentItem[] }>(res, {
        method: 'GET',
        path: '/api/documents',
      });
      if (parsed.ok) {
        setDocuments(parsed.data.documents ?? []);
      }
    } catch {
      // ignore
    }
  }, []);

  const loadMemories = useCallback(async () => {
    try {
      const res = await authFetch('/api/memories');
      const parsed = await readJsonResponse<{ memories?: MemoryItem[] }>(res, {
        method: 'GET',
        path: '/api/memories',
      });
      if (parsed.ok) {
        setMemories(parsed.data.memories ?? []);
      }
    } catch {
      // ignore
    }
  }, []);

  const loadProjects = useCallback(async () => {
    try {
      const res = await authFetch('/api/projects');
      const parsed = await readJsonResponse<{ projects?: ProjectItem[] }>(res, {
        method: 'GET',
        path: '/api/projects',
      });
      if (parsed.ok) {
        setProjects(parsed.data.projects ?? []);
      }
    } catch {
      // ignore
    }
  }, []);

  const loadersRef = useRef({ loadConversations, loadDocuments, loadMemories, loadProjects });
  useEffect(() => {
    loadersRef.current = { loadConversations, loadDocuments, loadMemories, loadProjects };
  }, [loadConversations, loadDocuments, loadMemories, loadProjects]);

  // Verify Firebase user against backend /api/me (with safe JSON parsing & 1x forced token refresh on 401)
  const syncUserSession = useCallback(
    async (
      fbUser: FirebaseUser,
      options: { isFreshSignIn?: boolean; forceRefresh?: boolean } = {}
    ) => {
      if (syncingUidRef.current === fbUser.uid) return;
      syncingUidRef.current = fbUser.uid;
      setSigningIn(true);
      setSigningInLabel('Verifying your account…');
      try {
        let res = await authFetch(
          '/api/me',
          {},
          { userOverride: fbUser, forceRefresh: options.forceRefresh ?? false }
        );
        if (res.status === 401 && !options.forceRefresh) {
          // Retry once with a freshly minted Firebase ID token
          res = await authFetch('/api/me', {}, { forceRefresh: true, userOverride: fbUser });
        }

        const parsed = await readJsonResponse<{
          user: UserProfile;
          preferences: UserPreferences;
          firebaseProjectId?: string;
          settings?: Partial<WorkspaceConfig>;
          models?: WorkspaceConfig['models'];
        }>(res, { method: 'GET', path: '/api/me' });

        if (!parsed.ok) {
          throw Object.assign(new Error(parsed.message), { code: parsed.code });
        }

        const data = parsed.data;
        if (data.firebaseProjectId && data.firebaseProjectId !== FIREBASE_PROJECT_ID) {
          throw Object.assign(
            new Error(
              `Firebase project mismatch: client (${FIREBASE_PROJECT_ID}) differs from backend (${data.firebaseProjectId}).`
            ),
            { code: 'firebase/project-mismatch' }
          );
        }

        setUser(data.user);
        setPreferences(data.preferences);
        setPendingFirebaseUser(null);
        setAuthError(null);
        const usesPassword = fbUser.providerData.some((p) => p.providerId === 'password');
        setNeedsEmailVerification(usesPassword && !fbUser.emailVerified);
        if (data.settings) {
          setConfig((cur) => ({ ...cur, ...data.settings, models: data.models ?? cur.models }));
        }
        if (options.isFreshSignIn || freshSignInRef.current) {
          freshSignInRef.current = false;
          setView('chat');
        }
        setAuthReady(true);
        // Load workspace data in parallel without blocking navigation to dashboard
        void Promise.all([
          loadersRef.current.loadConversations(),
          loadersRef.current.loadDocuments(),
          loadersRef.current.loadMemories(),
          loadersRef.current.loadProjects(),
        ]);
      } catch (err) {
        // Never kick an already-authenticated user out because of a temporary network blip
        if (isTransientNetworkError(err) && userIdRef.current !== null) {
          showToast('Connection hiccup — retrying in the background.', 'info');
        } else {
          setPendingFirebaseUser(fbUser);
          setAuthError(mapAuthError(err));
        }
      } finally {
        syncingUidRef.current = null;
        setSigningIn(false);
        setSigningInLabel(null);
        setAuthReady(true);
      }
    },
    [showToast]
  );

  // Auth listener, redirect result handler, native deep-link handler & init timeout safeguard
  useEffect(() => {
    if (isMobileAuthBridge) {
      setAuthReady(true);
      return;
    }

    let mounted = true;
    let cleanupDeepLink: (() => void) | undefined;

    const readyTimeout = window.setTimeout(() => {
      if (mounted) setAuthReady(true);
    }, 4000);

    // Handle returning redirect-based sign-in (web & mobile)
    void handleAuthRedirectResult()
      .then(({ credential, error }) => {
        if (!mounted) return;
        if (error) {
          setAuthError(error);
          setSigningIn(false);
          setSigningInLabel(null);
          setAuthReady(true);
        } else if (credential?.user) {
          freshSignInRef.current = true;
          void syncUserSession(credential.user, { isFreshSignIn: true });
        }
      })
      .catch((err) => {
        console.warn('[Vektor Auth] Redirect result check skipped:', err);
        if (mounted) {
          setSigningIn(false);
          setSigningInLabel(null);
          setAuthReady(true);
        }
      });

    // Handle Capacitor Android Chrome Custom Tab deep-link callback
    void initNativeAuthDeepLinkListener({
      onSigningIn: () => {
        if (!mounted) return;
        setAuthError(null);
        setSigningIn(true);
        setSigningInLabel('Completing Google sign-in…');
      },
      onSuccess: (cred) => {
        if (!mounted) return;
        freshSignInRef.current = true;
        void syncUserSession(cred.user, { isFreshSignIn: true });
      },
      onError: (err) => {
        if (!mounted) return;
        setSigningIn(false);
        setSigningInLabel(null);
        setAuthError(err);
      },
    })
      .then((fn) => {
        cleanupDeepLink = fn;
      })
      .catch((err) => {
        console.warn('[Vektor Auth] Deep-link listener skipped:', err);
      });

    let unsub: (() => void) | undefined;
    try {
      unsub = onAuthStateChanged(
        auth,
        (fbUser) => {
          if (!mounted) return;
          window.clearTimeout(readyTimeout);
          if (!fbUser) {
            syncingUidRef.current = null;
            setPendingFirebaseUser(null);
            setUser(null);
            setPreferences(null);
            setConversations([]);
            setActiveConversation(null);
            setMessages([]);
            setDocuments([]);
            setMemories([]);
            setProjects([]);
            setAuthReady(true);
            return;
          }
          void syncUserSession(fbUser, { isFreshSignIn: freshSignInRef.current });
        },
        (err) => {
          console.warn('[Vektor Auth] Auth listener error:', err);
          if (!mounted) return;
          window.clearTimeout(readyTimeout);
          setAuthReady(true);
        }
      );
    } catch (err) {
      console.error('[Vektor Auth] Failed to subscribe to auth state:', err);
      window.clearTimeout(readyTimeout);
      setAuthReady(true);
    }

    return () => {
      mounted = false;
      window.clearTimeout(readyTimeout);
      unsub?.();
      cleanupDeepLink?.();
    };
  }, [isMobileAuthBridge, syncUserSession]);

  useEffect(() => {
    if (!user) return;
    const t = setTimeout(() => loadConversations(searchQuery, showArchived, chatTypeFilter, chatAgeFilter), 200);
    return () => clearTimeout(t);
  }, [searchQuery, showArchived, chatTypeFilter, chatAgeFilter, user, loadConversations]);

  const handleGoogleSignIn = async (options?: { preferRedirect?: boolean }) => {
    setSigningIn(true);
    setSigningInLabel(
      options?.preferRedirect
        ? 'Redirecting to Google…'
        : 'Opening Google sign-in…'
    );
    setAuthError(null);
    freshSignInRef.current = true;
    try {
      const outcome = await signInWithGoogle(options);
      if (outcome.status === 'redirecting') {
        setSigningInLabel('Redirecting to Google…');
        return;
      }
      if (outcome.status === 'native_browser_opened') {
        setSigningIn(false);
        setSigningInLabel(null);
        return;
      }
      if (outcome.status === 'signed_in' && outcome.credential.user) {
        await syncUserSession(outcome.credential.user, { isFreshSignIn: true });
      }
    } catch (err) {
      freshSignInRef.current = false;
      setAuthError(mapAuthError(err, 'google'));
      setSigningIn(false);
      setSigningInLabel(null);
    }
  };

  const handleSendPhoneOtp = async (
    e164Phone: string,
    recaptchaEl: HTMLElement
  ): Promise<ConfirmationResult | null> => {
    setSigningIn(true);
    setSigningInLabel('Sending SMS code…');
    setAuthError(null);
    try {
      const result = await sendPhoneOtp(e164Phone, recaptchaEl);
      showToast('6-digit OTP sent via SMS.');
      return result;
    } catch (err) {
      setAuthError(mapAuthError(err, 'phone'));
      return null;
    } finally {
      setSigningIn(false);
      setSigningInLabel(null);
    }
  };

  const handleVerifyPhoneOtp = async (confirmation: ConfirmationResult, code: string) => {
    setSigningIn(true);
    setSigningInLabel('Verifying OTP…');
    setAuthError(null);
    freshSignInRef.current = true;
    try {
      const cred = await verifyPhoneOtp(confirmation, code);
      await syncUserSession(cred.user, { isFreshSignIn: true });
    } catch (err) {
      freshSignInRef.current = false;
      setAuthError(mapAuthError(err, 'phone'));
      setSigningIn(false);
      setSigningInLabel(null);
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    setSigningIn(true);
    setSigningInLabel('Signing in…');
    setAuthError(null);
    freshSignInRef.current = true;
    try {
      const cred = await signInWithEmail(email, password);
      await syncUserSession(cred.user, { isFreshSignIn: true });
    } catch (err) {
      freshSignInRef.current = false;
      setAuthError(mapAuthError(err, 'email'));
      setSigningIn(false);
      setSigningInLabel(null);
    }
  };

  const handleEmailSignUp = async (email: string, password: string, displayName: string) => {
    setSigningIn(true);
    setSigningInLabel('Creating account…');
    setAuthError(null);
    freshSignInRef.current = true;
    try {
      const { credential, verificationSent } = await createAccountWithEmail(email, password, displayName);
      if (displayName.trim()) {
        try {
          await authFetch(
            '/api/auth/profile',
            {
              method: 'POST',
              body: JSON.stringify({ displayName: displayName.trim() }),
            },
            { userOverride: credential.user }
          );
        } catch {
          // non-fatal; syncUserSession still runs
        }
      }
      await syncUserSession(credential.user, { isFreshSignIn: true });
      if (verificationSent) {
        showToast('Account created. A verification email has been sent to your inbox.');
      }
    } catch (err) {
      freshSignInRef.current = false;
      setAuthError(mapAuthError(err, 'email'));
      setSigningIn(false);
      setSigningInLabel(null);
    }
  };

  const handlePasswordReset = async (email: string): Promise<boolean> => {
    setSigningIn(true);
    setSigningInLabel('Sending reset link…');
    setAuthError(null);
    try {
      await sendPasswordReset(email);
      return true;
    } catch (err) {
      setAuthError(mapAuthError(err, 'email'));
      return false;
    } finally {
      setSigningIn(false);
      setSigningInLabel(null);
    }
  };

  const handleRetrySession = async () => {
    const target = pendingFirebaseUser ?? auth.currentUser;
    if (!target) {
      await handleGoogleSignIn();
      return;
    }
    setAuthError(null);
    await syncUserSession(target, { isFreshSignIn: true, forceRefresh: true });
  };

  const handleSignOut = async () => {
    if (user?.id) await clearOfflineCacheForUser(user.id);
    setAuthError(null);
    setPendingFirebaseUser(null);
    setNeedsEmailVerification(false);
    setAuthInitialScreen('welcome');
    await logOut();
    setActiveConversation(null);
    setMessages([]);
    setView('chat');
  };

  const handleSwitchAccount = async () => {
    if (user?.id) await clearOfflineCacheForUser(user.id);
    setAuthError(null);
    setPendingFirebaseUser(null);
    setNeedsEmailVerification(false);
    setAuthInitialScreen('login');
    await logOut();
    setActiveConversation(null);
    setMessages([]);
    setView('chat');
  };

  const handleResendVerification = async () => {
    setVerifyingEmail(true);
    try {
      const sent = await resendVerificationEmail();
      if (sent) showToast('Verification email sent. Check your inbox and spam folder.');
    } catch (err) {
      showToast(mapAuthError(err).message, 'error');
    } finally {
      setVerifyingEmail(false);
    }
  };

  const handleCheckVerified = async () => {
    setVerifyingEmail(true);
    try {
      const verified = await refreshEmailVerificationStatus();
      if (verified) {
        setNeedsEmailVerification(false);
        showToast('Email address verified.');
      } else {
        showToast('Email is not verified yet. Please click the link in your inbox.', 'error');
      }
    } catch (err) {
      showToast(mapAuthError(err).message, 'error');
    } finally {
      setVerifyingEmail(false);
    }
  };

  const handleSelectConversation = async (conv: ConversationItem) => {
    setActiveConversation(conv);
    setActiveProjectId(conv.projectId);
    setView(
      conv.assistantType === 'developer'
        ? 'developer'
        : conv.assistantType === 'research'
          ? 'research'
          : conv.assistantType === 'companion'
            ? 'companion'
            : 'chat'
    );
    try {
      const res = await authFetch(`/api/conversations/${conv.id}/messages`);
      if (res.ok) {
        const data = await res.json();
        setActiveConversation(data.conversation);
        const rows: MessageItem[] = data.messages ?? [];
        setMessages(rows);
        if (userIdRef.current) {
          cacheMessagesOffline(userIdRef.current, conv.id, rows);
        }
      }
    } catch {
      if (userIdRef.current) {
        const cached = await loadCachedMessages(userIdRef.current, conv.id);
        if (cached.length > 0) {
          setMessages(cached);
          showToast('Showing offline cached messages.');
          return;
        }
      }
      showToast('Could not load conversation messages.', 'error');
    }
  };

  const handleNewChat = (assistantType: 'assistant' | 'developer' | 'research' = 'assistant') => {
    setActiveConversation(null);
    setMessages([]);
    setView(assistantType === 'developer' ? 'developer' : assistantType === 'research' ? 'research' : 'chat');
  };

  const handleDeleteConversation = async (id: number) => {
    try {
      const res = await authFetch(`/api/conversations/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed.');
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConversation?.id === id) {
        setActiveConversation(null);
        setMessages([]);
      }
      showToast('Conversation permanently deleted.');
    } catch {
      showToast('Could not delete conversation.', 'error');
    }
  };

  const handleBulkDeleteConversations = async (payload: {
    ids?: number[];
    deleteAll?: boolean;
    archived?: 'true' | 'false' | 'all';
    assistantType?: ChatHistoryTypeFilter;
    olderThanDays?: number | null;
  }): Promise<number> => {
    try {
      const res = await authFetch('/api/conversations/bulk-delete', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Bulk delete failed.');
      const deletedIds = new Set<number>(Array.isArray(data.deletedIds) ? data.deletedIds : []);
      setConversations((prev) => prev.filter((c) => !deletedIds.has(c.id)));
      if (activeConversation && deletedIds.has(activeConversation.id)) {
        setActiveConversation(null);
        setMessages([]);
      }
      const n = Number(data.deletedCount ?? deletedIds.size);
      showToast(n > 0 ? `Deleted ${n} conversation${n === 1 ? '' : 's'}.` : 'No matching conversations to delete.');
      void loadConversations(searchQuery, showArchived, chatTypeFilter, chatAgeFilter);
      return n;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete conversations.', 'error');
      return 0;
    }
  };

  const handleRenameConversation = async (id: number, title: string) => {
    try {
      const res = await authFetch(`/api/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      });
      if (!res.ok) throw new Error('Rename failed.');
      const data = await res.json();
      setConversations((prev) => prev.map((c) => (c.id === id ? data.conversation : c)));
      if (activeConversation?.id === id) {
        setActiveConversation(data.conversation);
      }
      showToast('Conversation renamed.');
    } catch {
      showToast('Could not rename conversation.', 'error');
    }
  };

  const handleTogglePinConversation = async (conv: ConversationItem) => {
    try {
      const res = await authFetch(`/api/conversations/${conv.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isPinned: !conv.isPinned }),
      });
      if (!res.ok) throw new Error('Pin toggle failed.');
      await loadConversations(searchQuery, showArchived);
      if (activeConversation?.id === conv.id) {
        setActiveConversation((cur) => (cur ? { ...cur, isPinned: !conv.isPinned } : cur));
      }
      showToast(conv.isPinned ? 'Conversation unpinned.' : 'Conversation pinned.');
    } catch {
      showToast('Could not update pin state.', 'error');
    }
  };

  const handleToggleArchiveConversation = async (conv: ConversationItem) => {
    try {
      const nextArchived = !conv.isArchived;
      const res = await authFetch(`/api/conversations/${conv.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isArchived: nextArchived }),
      });
      if (!res.ok) throw new Error('Archive toggle failed.');
      setConversations((prev) => prev.filter((c) => c.id !== conv.id));
      if (activeConversation?.id === conv.id && nextArchived) {
        setActiveConversation(null);
        setMessages([]);
      }
      showToast(nextArchived ? 'Conversation archived.' : 'Conversation restored.');
    } catch {
      showToast('Could not update archive state.', 'error');
    }
  };

  const handleBranchConversation = async (conv: ConversationItem) => {
    try {
      const res = await authFetch(`/api/conversations/${conv.id}/branch`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Branch failed.');
      if (showArchived) setShowArchived(false);
      await loadConversations(searchQuery, false);
      if (data.conversation) {
        await handleSelectConversation(data.conversation);
      }
      showToast('Conversation branched.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not branch conversation.', 'error');
    }
  };

  const handleConversationCreated = useCallback(
    async (convId: number) => {
      await loadConversations(searchQuery, showArchived);
      try {
        const res = await authFetch(`/api/conversations/${convId}/messages`);
        if (res.ok) {
          const data = await res.json();
          setActiveConversation(data.conversation);
        }
      } catch {
        // ignore
      }
    },
    [loadConversations, searchQuery, showArchived]
  );

  const handleUpdatePreference = async (patch: Partial<UserPreferences>) => {
    try {
      const res = await authFetch('/api/preferences', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update preferences.');
      setPreferences(data.preferences);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Preference update failed.', 'error');
    }
  };

  if (isMobileAuthBridge) {
    return <MobileAuthBridge />;
  }

  if (showPublicInstall && (!user || !preferences)) {
    return (
      <InstallView
        isAuthenticated={false}
        onBack={() => {
          setShowPublicInstall(false);
          if (typeof window !== 'undefined' && window.location.pathname.startsWith('/install')) {
            window.history.replaceState({}, '', '/');
          }
        }}
      />
    );
  }

  if (!authReady) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex h-full min-h-screen flex-col items-center justify-center gap-4 bg-[#030B16] text-sm text-[#BFD4EC]"
      >
        <img
          src="/vektor-icon.png"
          alt={config.appName}
          width={72}
          height={72}
          className="h-[72px] w-[72px] rounded-2xl object-cover shadow-lg shadow-[#00D9FF]/20"
        />
        <div className="flex items-center gap-2.5 text-sm font-medium text-white">
          <Loader2 className="h-4 w-4 animate-spin text-[#00D9FF]" />
          <span>Loading {config.appName}…</span>
        </div>
        <span className="text-xs text-[#7E9AB8]">Checking your sign-in session…</span>
      </div>
    );
  }

  if (!user || !preferences) {
    return (
      <AuthView
        config={config}
        signingIn={signingIn}
        signingInLabel={signingInLabel}
        authError={authError}
        hasPendingFirebaseSession={Boolean(pendingFirebaseUser || auth.currentUser)}
        initialScreen={authInitialScreen}
        onSendPhoneOtp={handleSendPhoneOtp}
        onVerifyPhoneOtp={handleVerifyPhoneOtp}
        onGoogleSignIn={handleGoogleSignIn}
        onEmailSignIn={handleEmailSignIn}
        onEmailSignUp={handleEmailSignUp}
        onPasswordReset={handlePasswordReset}
        onRetrySession={handleRetrySession}
        onSignOutStuckSession={handleSignOut}
        onClearError={() => setAuthError(null)}
        onOpenInstall={() => {
          setShowPublicInstall(true);
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', '/install');
          }
        }}
      />
    );
  }

  const isChatView = view === 'chat' || view === 'developer' || view === 'research';
  const assistantType = view === 'developer' ? 'developer' : view === 'research' ? 'research' : 'assistant';

  return (
    <div
      className="flex h-[100dvh] w-full max-w-[100vw] overflow-hidden bg-[var(--bg-main)] text-[var(--text-primary)] pt-safe pl-safe pr-safe"
      style={keyboardHeight > 0 ? { paddingBottom: `${keyboardHeight}px` } : undefined}
    >
      <Sidebar
        config={{ ...config, accentColor: preferences.accentColor || config.accentColor }}
        user={user}
        view={view}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileMenuOpen}
        searchQuery={searchQuery}
        conversations={conversations}
        activeConversationId={activeConversation?.id ?? null}
        showArchived={showArchived}
        typeFilter={chatTypeFilter}
        ageFilter={chatAgeFilter}
        onTypeFilterChange={setChatTypeFilter}
        onAgeFilterChange={setChatAgeFilter}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onNavigate={(next) => {
          if (next === 'developer' || next === 'research' || next === 'chat' || next === 'companion') {
            const expectedType = next === 'chat' ? 'assistant' : next;
            if (activeConversation && activeConversation.assistantType !== expectedType) {
              setActiveConversation(null);
              setMessages([]);
            }
          }
          setView(next);
        }}
        onNewChat={handleNewChat}
        onSelectConversation={handleSelectConversation}
        onDeleteConversation={handleDeleteConversation}
        onBulkDeleteConversations={handleBulkDeleteConversations}
        onRenameConversation={handleRenameConversation}
        onToggleShowArchived={() => setShowArchived((v) => !v)}
        onTogglePinConversation={handleTogglePinConversation}
        onToggleArchiveConversation={handleToggleArchiveConversation}
        onBranchConversation={handleBranchConversation}
        onSearchChange={setSearchQuery}
        onSwitchAccount={handleSwitchAccount}
        onSignOut={handleSignOut}
      />

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {!isOnline && (
          <div className="flex shrink-0 items-center justify-center gap-2 border-b border-amber-500/30 bg-amber-500/15 px-3 py-1.5 text-[11px] font-medium text-amber-200">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>Offline — cached chat history is available to read. Cloud AI requires an internet connection.</span>
          </div>
        )}
        {needsEmailVerification && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-purple-500/25 bg-purple-500/10 px-4 py-2 text-[11px] text-purple-100">
            <span className="inline-flex items-center gap-1.5">
              <MailCheck className="h-3.5 w-3.5 shrink-0 text-purple-300" />
              Please verify your email address ({user.email}).
            </span>
            <span className="inline-flex items-center gap-2">
              <button
                type="button"
                disabled={verifyingEmail}
                onClick={handleResendVerification}
                className="rounded-full border border-purple-400/40 bg-purple-500/20 px-2.5 py-0.5 font-medium text-white hover:bg-purple-500/30 disabled:opacity-50"
              >
                Resend
              </button>
              <button
                type="button"
                disabled={verifyingEmail}
                onClick={handleCheckVerified}
                className="rounded-full bg-[#8b5cf6] px-2.5 py-0.5 font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                I&apos;ve verified
              </button>
            </span>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-hidden">
        <ErrorBoundary key={view} sectionLabel={view} compact>
        {isChatView && (
          <ChatView
            config={{ ...config, accentColor: preferences.accentColor || config.accentColor }}
            preferences={preferences}
            assistantType={assistantType}
            conversation={activeConversation}
            messages={messages}
            documents={documents}
            projects={projects}
            activeProjectId={activeProjectId}
            preselectedDocIds={preselectedDocIds}
            onClearPreselectedDocs={() => setPreselectedDocIds([])}
            initialPrompt={prefilledPrompt}
            onClearInitialPrompt={() => setPrefilledPrompt('')}
            onSelectProject={setActiveProjectId}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onConversationCreated={handleConversationCreated}
            onRenameConversation={handleRenameConversation}
            onUpdatePreference={handleUpdatePreference}
            onMessagesChange={setMessages}
            onDocumentsRefresh={loadDocuments}
            onMemorySaved={loadMemories}
            onToast={showToast}
          />
        )}
        {view === 'companion' && (
          <CompanionView
            conversation={activeConversation?.assistantType === 'companion' ? activeConversation : null}
            messages={messages}
            memories={memories}
            onMessagesChange={setMessages}
            onConversationCreated={handleConversationCreated}
            onNewConversation={() => {
              setActiveConversation(null);
              setMessages([]);
            }}
            onDeleteConversation={handleDeleteConversation}
            onMemoriesRefresh={loadMemories}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onToast={showToast}
          />
        )}
        {view === 'documents' && (
          <DocumentsView
            documents={documents}
            projects={projects}
            onRefresh={loadDocuments}
            onAskDocument={(docId) => {
              setActiveConversation(null);
              setMessages([]);
              setPreselectedDocIds([docId]);
              setView('chat');
            }}
            onCompareDocuments={(docIds) => {
              setActiveConversation(null);
              setMessages([]);
              setPreselectedDocIds(docIds);
              setPrefilledPrompt(
                'Compare the attached documents. Highlight key similarities, differences, contradictions, and a concise summary table with document and section citations.'
              );
              setView('chat');
            }}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onToast={showToast}
          />
        )}
        {view === 'memory' && (
          <MemoryView
            memories={memories}
            preferences={preferences}
            onRefresh={loadMemories}
            onUpdatePreference={handleUpdatePreference}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onToast={showToast}
          />
        )}
        {view === 'projects' && (
          <ProjectsView
            projects={projects}
            onRefresh={loadProjects}
            onStartProjectChat={(projId) => {
              setActiveProjectId(projId);
              setActiveConversation(null);
              setMessages([]);
              setView('chat');
            }}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onToast={showToast}
          />
        )}
        {view === 'tasks' && (
          <TasksView
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onRunInChat={(promptText) => {
              setActiveConversation(null);
              setMessages([]);
              setPrefilledPrompt(promptText);
              setView('chat');
            }}
            onToast={showToast}
          />
        )}
        {view === 'voice' && (
          <VoiceView
            preferences={preferences}
            onUpdatePreference={handleUpdatePreference}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onToast={showToast}
          />
        )}
        {view === 'images' && (
          <ImagesView
            config={config}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onStartSvgPrompt={(p) => {
              setActiveConversation(null);
              setMessages([]);
              setPrefilledPrompt(p);
              setView('chat');
            }}
          />
        )}
        {view === 'settings' && (
          <SettingsView
            config={config}
            user={user}
            preferences={preferences}
            onUpdatePreference={handleUpdatePreference}
            onAccountDeleted={handleSignOut}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onOpenInstall={() => setView('install')}
            onToast={showToast}
          />
        )}
        {view === 'install' && (
          <InstallView
            isAuthenticated
            onBack={() => setView('chat')}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
          />
        )}
        {view === 'admin' && user.role === 'admin' && (
          <AdminView
            onConfigUpdated={loadConfig}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onToast={showToast}
          />
        )}
        </ErrorBoundary>
        </div>
      </main>

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-lg ${
            toast.kind === 'error'
              ? 'border-red-500/30 bg-red-950 text-red-100'
              : 'border-[var(--border-strong)] bg-[var(--bg-sidebar)] text-[var(--text-primary)]'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
