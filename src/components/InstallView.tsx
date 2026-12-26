import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  Globe,
  Laptop,
  Menu,
  RefreshCw,
  Share,
  ShieldCheck,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { PUBLIC_WEB_APP_URL, resolveApiUrl, sanitizeProductionBaseUrl } from '../lib/api.ts';
import { publicApiFetch, readJsonResponse } from '../lib/firebase.ts';

interface DistributionInfo {
  webAppUrl: string;
  appName: string;
  packageId: string;
  version: string;
  firebaseProjectId: string;
  androidApk: {
    available: boolean;
    downloadUrl: string | null;
    source: 'hosted-file' | 'external-release' | 'none';
    fileSizeBytes: number | null;
    workflowName: string;
    artifactName: string;
  };
}

interface HealthInfo {
  status: string;
  database: string;
  firebaseProjectId?: string;
}

interface InstallViewProps {
  isAuthenticated?: boolean;
  onBack?: () => void;
  onOpenMobileMenu?: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function InstallView({ isAuthenticated = false, onBack, onOpenMobileMenu }: InstallViewProps) {
  const { isInstallable, isInstalled, isIOS, isNative, install } = usePWAInstall();
  const [dist, setDist] = useState<DistributionInfo | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [installNotice, setInstallNotice] = useState<string | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const loadStatus = async () => {
    setLoading(true);
    try {
      const [distRes, healthRes] = await Promise.all([
        publicApiFetch('/api/distribution'),
        publicApiFetch('/api/health'),
      ]);
      const parsedDist = await readJsonResponse<DistributionInfo>(distRes, {
        method: 'GET',
        path: '/api/distribution',
      });
      if (parsedDist.ok) setDist(parsedDist.data);

      const parsedHealth = await readJsonResponse<HealthInfo>(healthRes, {
        method: 'GET',
        path: '/api/health',
      });
      if (parsedHealth.ok) setHealth(parsedHealth.data);
      else setHealth(null);
    } catch {
      setHealth(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const webUrl = dist?.webAppUrl ? sanitizeProductionBaseUrl(dist.webAppUrl) : PUBLIC_WEB_APP_URL;
  const apkAvailable = Boolean(dist?.androidApk.available && dist?.androidApk.downloadUrl);

  const handleInstallWebApp = async () => {
    setInstallNotice(null);
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        setInstallNotice('Vektor AI has been installed on your device.');
      }
      return;
    }
    if (isIOS) {
      setInstallNotice('On iPhone or iPad, tap Share in Safari and choose "Add to Home Screen".');
      return;
    }
    setInstallNotice(
      'Open this page in Chrome, Edge, or Brave and click the Install icon in the address bar (or browser menu → Install Vektor AI).'
    );
  };

  return (
    <div className="flex h-full w-full flex-col bg-[#131416] text-white">
      <header className="flex h-[56px] min-h-[56px] shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 pt-safe sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
          {onOpenMobileMenu && (
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/5 hover:text-white lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
          )}
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-zinc-400 hover:bg-white/5 hover:text-white transition-colors"
              aria-label={isAuthenticated ? 'Back to Workspace' : 'Back to Sign In'}
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">{isAuthenticated ? 'Back to Workspace' : 'Back to Sign In'}</span>
            </button>
          )}
          <h1 className="min-w-0 truncate font-display text-sm font-semibold text-white">Install Vektor AI</h1>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/10 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-8 pb-safe">
        <div className="mx-auto max-w-4xl space-y-6">
          {/* Hero */}
          <div className="flex flex-col items-center text-center sm:flex-row sm:items-center sm:text-left gap-5 rounded-2xl border border-white/10 bg-[#1b1c20] p-6">
            <img
              src="/vektor-icon.png"
              alt="Vektor AI"
              width={72}
              height={72}
              className="h-[72px] w-[72px] shrink-0 rounded-2xl border border-white/10 object-cover shadow-lg"
            />
            <div className="flex-1">
              <h2 className="font-display text-xl font-semibold tracking-tight text-white">
                One Account Across Every Device
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                Access the same Vektor AI chats, AI Companion, memory, documents, generated files, private gallery, projects, and settings on desktop browsers, mobile web, installed PWA, and Android APK.
              </p>
              {!isOnline && (
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-200">
                  <WifiOff className="h-3.5 w-3.5" />
                  <span>You are offline. Install status checks require a network connection.</span>
                </div>
              )}
            </div>
          </div>

          {/* 3 Primary Action Cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {/* Open Web Application */}
            <section className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
              <div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-[var(--accent)]">
                  <Globe className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-display text-sm font-semibold text-white">
                  Open Web Application
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                  Run Vektor AI directly in any modern desktop or mobile browser over HTTPS with zero installation.
                </p>
                <p className="mt-3 truncate rounded-lg bg-black/30 px-2.5 py-1.5 font-mono text-[11px] text-zinc-300">
                  {webUrl}
                </p>
              </div>
              <div className="mt-5">
                {isAuthenticated && onBack ? (
                  <button
                    type="button"
                    onClick={onBack}
                    className="btn-neon-cyan inline-flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold transition-all"
                  >
                    <Laptop className="h-3.5 w-3.5" />
                    <span>Open Dashboard</span>
                  </button>
                ) : (
                  <a
                    href={webUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-neon-cyan inline-flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold transition-all"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Open Web Application</span>
                  </a>
                )}
              </div>
            </section>

            {/* Install Web App (PWA) */}
            <section className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#1b1c20] p-5">
              <div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-300">
                  <Download className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-display text-sm font-semibold text-white">
                  Install Web App (PWA)
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                  Add Vektor AI to your home screen or desktop dock for standalone fullscreen launch and offline app shell support.
                </p>
                {installNotice && (
                  <p className="mt-3 rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-cyan-100">
                    {installNotice}
                  </p>
                )}
              </div>
              <div className="mt-5">
                {isInstalled || isNative ? (
                  <div className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-200">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{isNative ? 'Running in Android App' : 'Already Installed'}</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleInstallWebApp()}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2.5 text-xs font-medium text-white hover:bg-white/15 transition-colors"
                  >
                    {isIOS ? <Share className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
                    <span>{isIOS ? 'Install on iOS' : 'Install Web App'}</span>
                  </button>
                )}
              </div>
            </section>

            {/* Download Android APK */}
            <section className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#1b1c20] p-5">
              <div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
                  <Smartphone className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-display text-sm font-semibold text-white">
                  Download Android APK
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                  Install the Capacitor Android app (<span className="font-mono text-zinc-300">com.vektor.ai</span>) connected to the same live HTTPS backend.
                </p>
                {apkAvailable && dist?.androidApk.fileSizeBytes ? (
                  <p className="mt-3 text-[11px] text-emerald-300">
                    Ready · {formatBytes(dist.androidApk.fileSizeBytes)} · v{dist.version}
                  </p>
                ) : (
                  <p className="mt-3 rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-[11px] leading-relaxed text-zinc-300">
                    APK Coming Soon. You can also run the GitHub Actions workflow <strong>Build Vektor AI Android APK</strong> anytime to compile <span className="font-mono">Vektor_AI.apk</span>.
                  </p>
                )}
              </div>
              <div className="mt-5">
                {apkAvailable && dist?.androidApk.downloadUrl ? (
                  <a
                    href={resolveApiUrl(dist.androidApk.downloadUrl)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-emerald-500 transition-colors"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download Android APK</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="inline-flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2.5 text-xs font-medium text-zinc-400"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>APK Coming Soon</span>
                  </button>
                )}
              </div>
            </section>
          </div>

          {/* Security & Live Connectivity Summary */}
          <div className="rounded-2xl border border-white/10 bg-[#1b1c20] p-5">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-[#a78bfa]" />
              <span>Shared Backend & Security</span>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 text-xs text-zinc-400 sm:grid-cols-3">
              <div className="rounded-xl bg-black/25 px-3.5 py-3">
                <p className="text-[11px] text-zinc-500">Backend API</p>
                <p className="mt-1 font-medium text-zinc-200">
                  {loading
                    ? 'Checking…'
                    : health?.status === 'healthy'
                      ? 'Healthy (HTTPS JSON)'
                      : health
                        ? `Degraded (${health.database})`
                        : 'Unreachable'}
                </p>
              </div>
              <div className="rounded-xl bg-black/25 px-3.5 py-3">
                <p className="text-[11px] text-zinc-500">Database Sync</p>
                <p className="mt-1 font-medium text-zinc-200">
                  {loading ? 'Checking…' : health?.database === 'connected' ? 'Connected (Per-user isolation)' : 'Unavailable'}
                </p>
              </div>
              <div className="rounded-xl bg-black/25 px-3.5 py-3">
                <p className="text-[11px] text-zinc-500">Offline Caching Policy</p>
                <p className="mt-1 font-medium text-zinc-200">
                  App shell only — auth &amp; API never cached
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
