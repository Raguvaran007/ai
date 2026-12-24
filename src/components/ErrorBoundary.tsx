import React from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  sectionLabel?: string;
  compact?: boolean;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const label = this.props.sectionLabel ? ` (${this.props.sectionLabel})` : '';
    console.error(`[Vektor ErrorBoundary${label}]`, error, info.componentStack);
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  private handleResetCacheAndReload = async (): Promise<void> => {
    try {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map((reg) => reg.unregister()));
      }
      if (typeof window !== 'undefined' && 'caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((key) => window.caches.delete(key)));
      }
    } catch {
      // ignore cache cleanup failures in restricted browsers/iframes
    }
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const message =
      this.state.error?.message?.trim() || 'An unexpected rendering error occurred.';
    const heading = this.props.sectionLabel
      ? `Unable to display ${this.props.sectionLabel}`
      : 'Something went wrong loading Vektor';

    return (
      <div
        role="alert"
        className={`flex w-full items-center justify-center bg-[#030B16] px-5 py-8 text-[#E6F1FF] ${
          this.props.compact ? 'h-full min-h-[260px]' : 'min-h-screen'
        }`}
      >
        <div className="w-full max-w-md rounded-2xl border border-[#00D9FF]/25 bg-[#0A192D]/95 p-6 shadow-2xl shadow-black/50">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-500/10 text-amber-300">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold text-white">{heading}</h1>
              <p className="text-xs text-[#94B0CE]">
                Your saved data and sign-in session are safe.
              </p>
            </div>
          </div>

          <div className="mb-5 rounded-xl border border-[#10243A] bg-[#040E1C] p-3 text-xs leading-relaxed text-[#BFD4EC] break-words">
            {message}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#00D9FF] px-4 py-2 text-xs font-semibold text-[#03101F] transition hover:bg-[#3CE4FF] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void this.handleResetCacheAndReload();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#1E3A5F] bg-[#10243A] px-4 py-2 text-xs font-medium text-[#D6E6F7] transition hover:border-[#00D9FF]/50 hover:text-white cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reload &amp; Clear Cache</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
