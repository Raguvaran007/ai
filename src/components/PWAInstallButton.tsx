import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  compact?: boolean;
  className?: string;
  label?: string;
}

export function PWAInstallButton({
  compact = false,
  className = '',
  label = 'Install App',
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isNative, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || isNative) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          className ||
          `inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] text-white font-medium transition-opacity hover:opacity-90 ${
            compact ? 'px-2.5 py-1.5 text-xs' : 'px-4 py-2 text-sm'
          }`
        }
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>{label}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            className ||
            `inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium transition-colors hover:bg-[var(--bg-surface-hover)] ${
              compact ? 'px-2.5 py-1.5 text-xs' : 'px-4 py-2 text-sm'
            }`
          }
        >
          <Share className="h-3.5 w-3.5 shrink-0" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4"
            role="dialog"
            aria-modal="true"
            aria-label="Install Vektor AI on iPhone or iPad"
          >
            <div className="w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] bg-[#1d1e22] p-6 text-left shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-white">
                  Install on iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close"
                  className="rounded-lg p-1 text-zinc-400 hover:bg-white/5 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-xs leading-relaxed text-zinc-300">
                <li>
                  1. Tap the <strong>Share</strong> button in the Safari toolbar.
                </li>
                <li>
                  2. Scroll down and select <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  3. Tap <strong>Add</strong> to launch Vektor AI in standalone mode.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-full bg-[#8b5cf6] py-2 text-xs font-medium text-white hover:opacity-90"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
