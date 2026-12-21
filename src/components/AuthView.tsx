import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  COUNTRY_CODES,
  detectAuthEnvironment,
  fetchAuthProviderStatus,
  normalizeE164,
  resetPhoneRecaptcha,
  type AuthProviderAvailability,
  type CountryOption,
  type MappedAuthError,
} from '../lib/firebase.ts';
import type { WorkspaceConfig } from '../types.ts';

type AuthScreen = 'phone' | 'otp' | 'email' | 'password' | 'forgot';

interface AuthViewProps {
  config: WorkspaceConfig;
  signingIn: boolean;
  signingInLabel?: string | null;
  authError: MappedAuthError | null;
  hasPendingFirebaseSession: boolean;
  initialScreen?: 'welcome' | 'login';
  onSendPhoneOtp: (e164Phone: string, recaptchaEl: HTMLElement) => Promise<ConfirmationResult | null>;
  onVerifyPhoneOtp: (confirmation: ConfirmationResult, code: string) => Promise<void>;
  onGoogleSignIn: (options?: { preferRedirect?: boolean }) => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailSignUp: (email: string, password: string, displayName: string) => Promise<void>;
  onPasswordReset: (email: string) => Promise<boolean>;
  onRetrySession: () => Promise<void>;
  onSignOutStuckSession: () => Promise<void>;
  onClearError: () => void;
  onOpenInstall?: () => void;
}

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SEC = 30;

function GoogleLogo() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function LegalModal({
  kind,
  appName,
  onClose,
}: {
  kind: 'terms' | 'privacy';
  appName: string;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4"
      role="dialog"
      aria-modal="true"
      aria-label={kind === 'terms' ? 'Terms of Use' : 'Privacy Policy'}
    >
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#1B1924] p-6 text-left shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-white">
            {kind === 'terms' ? 'Terms of Use' : 'Privacy Policy'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-zinc-400 hover:bg-white/5 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-3 space-y-2.5 text-xs leading-relaxed text-zinc-300">
          {kind === 'terms' ? (
            <>
              <p>By using {appName}, you agree to use the workspace responsibly and comply with applicable laws.</p>
              <p>AI responses and companion messages are generated software outputs and do not replace professional medical, legal, or financial advice.</p>
              <p>You can manage or remove your workspace data from Settings at any time.</p>
            </>
          ) : (
            <>
              <p>Identity verification is secured by Firebase Authentication. {appName} never stores plaintext passwords or OTP codes.</p>
              <p>Your conversations, memories, documents, voice messages, and gallery items remain strictly isolated to your authenticated account.</p>
              <p>Multiple sign-in methods are only linked after verifying ownership of your existing account.</p>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full rounded-xl bg-[#8B5CF6] py-2.5 text-xs font-medium text-white hover:opacity-90"
        >
          Close
        </button>
      </div>
    </div>
  );
}

export function AuthView({
  config,
  signingIn,
  signingInLabel,
  authError,
  hasPendingFirebaseSession,
  onSendPhoneOtp,
  onVerifyPhoneOtp,
  onGoogleSignIn,
  onEmailSignIn,
  onEmailSignUp,
  onPasswordReset,
  onRetrySession,
  onSignOutStuckSession,
  onClearError,
  onOpenInstall,
}: AuthViewProps) {
  const [providerStatus, setProviderStatus] = useState<AuthProviderAvailability | null>(null);
  const [loadingProviders, setLoadingProviders] = useState(true);

  const [screen, setScreen] = useState<AuthScreen>('phone');
  const [emailIntent, setEmailIntent] = useState<'login' | 'signup'>('login');

  // Phone OTP state (India +91 default)
  const [country, setCountry] = useState<CountryOption>(COUNTRY_CODES[0]);
  const [countryMenuOpen, setCountryMenuOpen] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [activeE164, setActiveE164] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);
  const [otpDigits, setOtpDigits] = useState<string[]>(Array(OTP_LENGTH).fill(''));
  const [resendTimer, setResendTimer] = useState(0);
  const recaptchaRef = useRef<HTMLDivElement | null>(null);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const countryMenuRef = useRef<HTMLDivElement | null>(null);

  // Email/Password state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const [localError, setLocalError] = useState<string | null>(null);
  const [legalModal, setLegalModal] = useState<'terms' | 'privacy' | null>(null);

  const env = detectAuthEnvironment();
  const appName = config.appName || 'Vektor AI';
  const accent = '#8B5CF6';

  const phoneEnabled = providerStatus ? providerStatus.providers.phone : false;
  const emailEnabled = providerStatus ? providerStatus.providers.emailPassword : false;
  const googleEnabled = providerStatus ? providerStatus.providers.google : true;

  // Fetch live Firebase Auth provider availability on mount (only shows truly enabled options as active)
  useEffect(() => {
    let active = true;
    fetchAuthProviderStatus().then((status) => {
      if (!active) return;
      setProviderStatus(status);
      setLoadingProviders(false);
    });
    return () => {
      active = false;
      resetPhoneRecaptcha();
    };
  }, []);

  // Countdown timer for Resend OTP
  useEffect(() => {
    if (resendTimer <= 0) return;
    const t = window.setTimeout(() => setResendTimer((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendTimer]);

  // Close country picker on outside click
  useEffect(() => {
    if (!countryMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (countryMenuRef.current && !countryMenuRef.current.contains(e.target as Node)) {
        setCountryMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [countryMenuOpen]);

  const navigate = (next: AuthScreen, nextEmailIntent?: 'login' | 'signup') => {
    if (nextEmailIntent) setEmailIntent(nextEmailIntent);
    setScreen(next);
    setLocalError(null);
    setResetSent(false);
    setCountryMenuOpen(false);
    onClearError();
  };

  const refreshProviderAvailability = async () => {
    setLoadingProviders(true);
    setLocalError(null);
    onClearError();
    const fresh = await fetchAuthProviderStatus(true);
    setProviderStatus(fresh);
    setLoadingProviders(false);
  };

  // Validate phone digits cleanly
  const cleanDigits = phoneInput.replace(/\D/g, '');
  const isValidPhoneLength = cleanDigits.length >= country.minDigits && cleanDigits.length <= country.maxDigits;

  const handleSendOtp = async (e?: FormEvent) => {
    e?.preventDefault();
    setLocalError(null);
    onClearError();

    if (!isValidPhoneLength) {
      setLocalError(
        country.minDigits === country.maxDigits
          ? `Enter a valid ${country.minDigits}-digit ${country.name} mobile number.`
          : `Enter a valid ${country.minDigits}–${country.maxDigits}-digit mobile number.`
      );
      return;
    }
    if (!recaptchaRef.current) {
      setLocalError('Security check could not initialize. Please reload and try again.');
      return;
    }

    const e164 = normalizeE164(country.code, cleanDigits);
    const result = await onSendPhoneOtp(e164, recaptchaRef.current);
    if (result) {
      setConfirmation(result);
      setActiveE164(e164);
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      setResendTimer(RESEND_COOLDOWN_SEC);
      setScreen('otp');
      window.setTimeout(() => otpRefs.current[0]?.focus(), 80);
    }
  };

  const handleResendOtp = async () => {
    if (resendTimer > 0 || signingIn || !activeE164 || !recaptchaRef.current) return;
    setLocalError(null);
    onClearError();
    const result = await onSendPhoneOtp(activeE164, recaptchaRef.current);
    if (result) {
      setConfirmation(result);
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      setResendTimer(RESEND_COOLDOWN_SEC);
      otpRefs.current[0]?.focus();
    }
  };

  const handleOtpChange = (index: number, raw: string) => {
    const digit = raw.replace(/\D/g, '').slice(-1);
    const next = [...otpDigits];
    next[index] = digit;
    setOtpDigits(next);
    setLocalError(null);
    if (digit && index < OTP_LENGTH - 1) {
      otpRefs.current[index + 1]?.focus();
    }
    if (next.every((d) => d.length === 1) && confirmation && !signingIn) {
      void onVerifyPhoneOtp(confirmation, next.join(''));
    }
  };

  const handleOtpKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (!pasted) return;
    e.preventDefault();
    const next = Array(OTP_LENGTH).fill('');
    for (let i = 0; i < pasted.length; i++) next[i] = pasted[i];
    setOtpDigits(next);
    const focusIdx = Math.min(pasted.length, OTP_LENGTH - 1);
    otpRefs.current[focusIdx]?.focus();
    if (pasted.length === OTP_LENGTH && confirmation && !signingIn) {
      void onVerifyPhoneOtp(confirmation, pasted);
    }
  };

  const handleVerifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearError();
    const code = otpDigits.join('');
    if (code.length !== OTP_LENGTH || !confirmation) {
      setLocalError('Please enter the 6-digit SMS code.');
      return;
    }
    await onVerifyPhoneOtp(confirmation, code);
  };

  const handleEmailContinue = (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearError();
    const clean = email.trim();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setLocalError('Please enter a valid email address.');
      return;
    }
    setEmail(clean);
    setScreen('password');
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearError();
    if (!password) {
      setLocalError('Please enter your password.');
      return;
    }
    if (emailIntent === 'signup') {
      if (password.length < 6) {
        setLocalError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
      await onEmailSignUp(email.trim(), password, name.trim());
      return;
    }
    await onEmailSignIn(email.trim(), password);
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setResetSent(false);
    onClearError();
    const clean = email.trim();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setLocalError('Please enter a valid email address.');
      return;
    }
    const ok = await onPasswordReset(clean);
    if (ok) setResetSent(true);
  };

  const displayError = localError || authError?.message || null;

  return (
    <div className="flex min-h-full w-full flex-col items-center justify-between overflow-y-auto bg-[#101016] px-4 py-8 pt-safe pb-safe text-white">
      {/* Top spacer for vertical centering */}
      <div className="h-2 shrink-0" />

      {/* Centered compact card */}
      <div className="my-auto w-full max-w-[400px] rounded-3xl border border-white/10 bg-[#1B1924] p-6 sm:p-7 shadow-2xl shadow-black/50">
        {/* Back button row for secondary screens */}
        {screen !== 'phone' && !hasPendingFirebaseSession && (
          <button
            type="button"
            onClick={() => {
              if (screen === 'otp') {
                setConfirmation(null);
                setOtpDigits(Array(OTP_LENGTH).fill(''));
                resetPhoneRecaptcha();
                navigate('phone');
              } else if (screen === 'password') {
                navigate('email', emailIntent);
              } else if (screen === 'forgot') {
                navigate('password', 'login');
              } else {
                navigate('phone');
              }
            }}
            className="mb-4 inline-flex items-center gap-1.5 text-xs text-zinc-400 transition-colors hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{screen === 'otp' ? 'Change number' : 'Back'}</span>
          </button>
        )}

        {/* Brand header */}
        <div className="flex flex-col items-center text-center">
          <img
            src="/vektor-icon.png"
            alt={appName}
            className="mb-4 h-12 w-12 rounded-2xl object-cover shadow-lg shadow-[#8B5CF6]/25"
          />
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
            {hasPendingFirebaseSession
              ? 'Verifying your account'
              : screen === 'otp'
                ? 'Enter verification code'
                : screen === 'email'
                  ? emailIntent === 'signup'
                    ? 'Create account'
                    : 'Sign in with email'
                  : screen === 'password'
                    ? emailIntent === 'signup'
                      ? 'Set your password'
                      : 'Enter password'
                    : screen === 'forgot'
                      ? 'Reset password'
                      : `Sign in to ${appName}`}
          </h1>
          <p className="mt-1.5 text-xs text-zinc-400">
            {hasPendingFirebaseSession
              ? 'We could not finish syncing your session with the server.'
              : screen === 'otp'
                ? `We sent a 6-digit SMS code to ${activeE164}`
                : screen === 'phone'
                  ? phoneEnabled
                    ? 'Enter your mobile number to receive a 6-digit OTP'
                    : 'Continue securely with your verified account'
                  : screen === 'email'
                    ? 'Enter your email address to continue'
                    : screen === 'forgot'
                      ? 'We’ll email you a link to reset your password'
                      : email}
          </p>
        </div>

        {/* Single clean error banner */}
        {displayError && (
          <div
            role="alert"
            className="mt-5 rounded-2xl border border-red-500/30 bg-red-500/10 p-3.5 text-left text-xs text-red-100"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <p className="flex-1 leading-relaxed">{displayError}</p>
            </div>
            {(hasPendingFirebaseSession ||
              authError?.isTransientNetwork ||
              authError?.code === 'api/not-found' ||
              authError?.code === 'api/html-response' ||
              (!env.isNative && env.isInIframe && (authError?.isEmbeddedRestricted || authError?.isPopupClosed || authError?.isPopupBlocked)) ||
              (!env.isNative && authError?.canRetryWithRedirect)) && (
              <div className="mt-3 flex flex-wrap gap-2 pl-6">
                {hasPendingFirebaseSession && (
                  <>
                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={onRetrySession}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#8B5CF6] px-3.5 py-1.5 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Retry
                    </button>
                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={onSignOutStuckSession}
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10"
                    >
                      Sign out
                    </button>
                  </>
                )}
                {!hasPendingFirebaseSession &&
                  (authError?.isTransientNetwork ||
                    authError?.code === 'api/not-found' ||
                    authError?.code === 'api/html-response') && (
                    <button
                      type="button"
                      disabled={signingIn || loadingProviders}
                      onClick={() => {
                        void refreshProviderAvailability();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#8B5CF6] px-3.5 py-1.5 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${loadingProviders ? 'animate-spin' : ''}`} />
                      Retry Connection
                    </button>
                  )}
                {!hasPendingFirebaseSession && !env.isNative && env.isInIframe && (authError?.isEmbeddedRestricted || authError?.isPopupClosed || authError?.isPopupBlocked) && (
                  <a
                    href={env.topLevelUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#8B5CF6] px-3.5 py-1.5 text-[11px] font-medium text-white hover:opacity-90"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Open Full Tab
                  </a>
                )}
                {!hasPendingFirebaseSession && !env.isNative && !env.isInIframe && authError?.canRetryWithRedirect && (
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => onGoogleSignIn({ preferRedirect: true })}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/15"
                  >
                    Try Redirect Sign-In
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Reset confirmation */}
        {resetSent && (
          <div className="mt-5 flex items-start gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-left text-xs text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <p className="leading-relaxed">
              Password reset link sent to <strong>{email.trim()}</strong>. Check your inbox.
            </p>
          </div>
        )}

        {/* Pending backend verification state — clean single recovery view */}
        {hasPendingFirebaseSession && !displayError && (
          <div className="mt-6 flex items-center justify-center gap-2 text-xs text-zinc-300">
            <Loader2 className="h-4 w-4 animate-spin text-[#8B5CF6]" />
            <span>{signingInLabel || 'Connecting to your account…'}</span>
          </div>
        )}

        {/* PRIMARY SCREEN: WhatsApp-style Mobile Number + OTP (when enabled) + Configured Alternatives */}
        {!hasPendingFirebaseSession && screen === 'phone' && (
          <div className="mt-6 space-y-4">
            {phoneEnabled ? (
              <form onSubmit={handleSendOtp} className="space-y-3" noValidate>
                <div className="flex gap-2">
                  {/* Country code dropdown */}
                  <div className="relative" ref={countryMenuRef}>
                    <button
                      type="button"
                      onClick={() => setCountryMenuOpen((o) => !o)}
                      className="flex h-12 items-center gap-1.5 rounded-xl border border-white/12 bg-[#101016] px-3 text-sm text-white transition-colors hover:border-white/25"
                      aria-label="Select country code"
                    >
                      <span>{country.flag}</span>
                      <span className="font-medium tabular-nums">{country.code}</span>
                      <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                    </button>
                    {countryMenuOpen && (
                      <div className="absolute left-0 top-13 z-40 max-h-60 w-60 overflow-y-auto rounded-xl border border-white/12 bg-[#1B1924] p-1 shadow-2xl">
                        {COUNTRY_CODES.map((c) => (
                          <button
                            key={`${c.iso}-${c.code}`}
                            type="button"
                            onClick={() => {
                              setCountry(c);
                              setCountryMenuOpen(false);
                              setLocalError(null);
                            }}
                            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                              c.iso === country.iso
                                ? 'bg-[#8B5CF6]/20 text-white'
                                : 'text-zinc-300 hover:bg-white/5'
                            }`}
                          >
                            <span className="flex items-center gap-2 truncate">
                              <span>{c.flag}</span>
                              <span className="truncate">{c.name}</span>
                            </span>
                            <span className="shrink-0 font-mono text-[11px] text-zinc-400">{c.code}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Local mobile number input */}
                  <div className="relative flex-1">
                    <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                    <input
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel-national"
                      value={phoneInput}
                      onChange={(e) => {
                        setPhoneInput(e.target.value.replace(/[^\d\s-]/g, '').slice(0, 15));
                        setLocalError(null);
                      }}
                      placeholder={country.iso === 'IN' ? '98765 43210' : 'Mobile number'}
                      className="h-12 w-full rounded-xl border border-white/12 bg-[#101016] pl-9 pr-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#8B5CF6] focus:outline-none tabular-nums"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={signingIn || !isValidPhoneLength}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: accent }}
                >
                  {signingIn && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{signingIn ? signingInLabel || 'Sending OTP…' : 'Send OTP'}</span>
                </button>
              </form>
            ) : (
              /* Google primary button when Phone OTP is not enabled yet in Firebase Console */
              googleEnabled && (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => onGoogleSignIn()}
                  className="flex h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-[#8B5CF6] px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                >
                  {signingIn ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{signingInLabel || 'Signing in…'}</span>
                    </>
                  ) : (
                    <>
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white">
                        <GoogleLogo />
                      </span>
                      <span>Continue with Google</span>
                    </>
                  )}
                </button>
              )
            )}

            {/* Divider when showing additional configured options */}
            {((phoneEnabled && googleEnabled) || emailEnabled) && (
              <div className="flex items-center gap-3 py-1">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-[11px] uppercase tracking-wider text-zinc-500">or</span>
                <div className="h-px flex-1 bg-white/10" />
              </div>
            )}

            {/* Secondary configured sign-in options */}
            <div className="space-y-2.5">
              {phoneEnabled && googleEnabled && (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => onGoogleSignIn()}
                  className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-white/12 bg-[#101016] px-4 text-sm font-medium text-white transition-colors hover:bg-white/5 disabled:opacity-60"
                >
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white">
                    <GoogleLogo />
                  </span>
                  <span>Continue with Google</span>
                </button>
              )}

              {emailEnabled && (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => navigate('email', 'login')}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-[#101016] px-4 text-sm font-medium text-zinc-100 transition-colors hover:bg-white/5 disabled:opacity-60"
                >
                  <Mail className="h-4 w-4 text-[#8B5CF6]" />
                  <span>Continue with Email</span>
                </button>
              )}
            </div>

            {/* Honest setup notice only when Phone OTP or Email isn't switched on yet in Console */}
            {!loadingProviders && (!phoneEnabled || !emailEnabled) && (
              <div className="rounded-2xl border border-white/10 bg-[#101016]/70 px-3.5 py-2.5 text-left text-[11px] leading-relaxed text-zinc-400">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8B5CF6]" />
                    <span>
                      {!phoneEnabled && !emailEnabled
                        ? 'Phone OTP and Email/Password are turned off in Firebase Console. Enable them there and refresh to activate them here.'
                        : !phoneEnabled
                          ? 'SMS OTP is turned off in Firebase Console. Enable Phone auth there and refresh.'
                          : 'Email/Password is turned off in Firebase Console. Enable it there and refresh.'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void refreshProviderAvailability()}
                    className="shrink-0 rounded-lg p-1 text-zinc-400 hover:bg-white/5 hover:text-white"
                    title="Re-check enabled sign-in methods"
                  >
                    <RefreshCw className="h-3 w-3" />
                  </button>
                </div>
              </div>
            )}

            {/* Embedded preview tab hint for Google popups */}
            {!env.isNative && env.isInIframe && !displayError && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#8B5CF6]/25 bg-[#8B5CF6]/10 px-3 py-2 text-[11px] text-purple-100/90">
                <span>Use a full tab if Google closes the popup.</span>
                <a
                  href={env.topLevelUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 font-medium text-white hover:underline"
                >
                  Open
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}

            {env.isNative && (
              <p className="text-center text-[11px] text-zinc-500">
                Google opens Chrome securely outside the app window.
              </p>
            )}
          </div>
        )}

        {/* OTP VERIFICATION SCREEN (6 digits) */}
        {!hasPendingFirebaseSession && screen === 'otp' && (
          <form onSubmit={handleVerifySubmit} className="mt-6 space-y-5" noValidate>
            <div className="flex items-center justify-between gap-2">
              {otpDigits.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    otpRefs.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                  maxLength={1}
                  value={digit}
                  onChange={(e) => handleOtpChange(idx, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                  onPaste={handleOtpPaste}
                  aria-label={`Digit ${idx + 1}`}
                  className="h-12 w-full rounded-xl border border-white/15 bg-[#101016] text-center font-display text-lg font-semibold text-white transition-colors focus:border-[#8B5CF6] focus:outline-none tabular-nums"
                />
              ))}
            </div>

            <button
              type="submit"
              disabled={signingIn || otpDigits.join('').length !== OTP_LENGTH}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: accent }}
            >
              {signingIn && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{signingIn ? signingInLabel || 'Verifying…' : 'Verify & Continue'}</span>
            </button>

            <div className="flex items-center justify-between text-xs text-zinc-400">
              <button
                type="button"
                onClick={() => {
                  setConfirmation(null);
                  setOtpDigits(Array(OTP_LENGTH).fill(''));
                  resetPhoneRecaptcha();
                  navigate('phone');
                }}
                className="hover:text-white"
              >
                Change number
              </button>
              <button
                type="button"
                disabled={resendTimer > 0 || signingIn}
                onClick={() => void handleResendOtp()}
                className="font-medium text-[#8B5CF6] hover:underline disabled:cursor-not-allowed disabled:text-zinc-500 disabled:no-underline tabular-nums"
              >
                {resendTimer > 0 ? `Resend in ${resendTimer}s` : 'Resend OTP'}
              </button>
            </div>
          </form>
        )}

        {/* EMAIL ENTRY */}
        {!hasPendingFirebaseSession && screen === 'email' && (
          <form onSubmit={handleEmailContinue} className="mt-6 space-y-3" noValidate>
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              className="h-12 w-full rounded-xl border border-white/12 bg-[#101016] px-4 text-sm text-white placeholder:text-zinc-500 focus:border-[#8B5CF6] focus:outline-none"
            />
            <button
              type="submit"
              disabled={signingIn}
              className="h-12 w-full rounded-xl px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              style={{ backgroundColor: accent }}
            >
              Continue
            </button>
            <p className="pt-1 text-center text-xs text-zinc-400">
              {emailIntent === 'signup' ? (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => navigate('email', 'login')}
                    className="font-medium text-[#8B5CF6] hover:underline"
                  >
                    Sign in
                  </button>
                </>
              ) : (
                <>
                  New to {appName}?{' '}
                  <button
                    type="button"
                    onClick={() => navigate('email', 'signup')}
                    className="font-medium text-[#8B5CF6] hover:underline"
                  >
                    Create account
                  </button>
                </>
              )}
            </p>
          </form>
        )}

        {/* PASSWORD / REGISTRATION */}
        {!hasPendingFirebaseSession && screen === 'password' && (
          <form onSubmit={handlePasswordSubmit} className="mt-6 space-y-3" noValidate>
            {emailIntent === 'signup' && (
              <input
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full name (optional)"
                className="h-12 w-full rounded-xl border border-white/12 bg-[#101016] px-4 text-sm text-white placeholder:text-zinc-500 focus:border-[#8B5CF6] focus:outline-none"
              />
            )}

            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete={emailIntent === 'signup' ? 'new-password' : 'current-password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={emailIntent === 'signup' ? 'Create password (6+ chars)' : 'Password'}
                className="h-12 w-full rounded-xl border border-white/12 bg-[#101016] pl-4 pr-11 text-sm text-white placeholder:text-zinc-500 focus:border-[#8B5CF6] focus:outline-none"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((s) => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-zinc-400 hover:text-white"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            {emailIntent === 'signup' && (
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm password"
                className="h-12 w-full rounded-xl border border-white/12 bg-[#101016] px-4 text-sm text-white placeholder:text-zinc-500 focus:border-[#8B5CF6] focus:outline-none"
              />
            )}

            {emailIntent === 'login' && (
              <div className="text-left">
                <button
                  type="button"
                  onClick={() => navigate('forgot', 'login')}
                  className="text-xs text-[#8B5CF6] hover:underline"
                >
                  Forgot password?
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={signingIn}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              style={{ backgroundColor: accent }}
            >
              {signingIn && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {signingIn
                  ? signingInLabel || 'Signing in…'
                  : emailIntent === 'signup'
                    ? 'Create account'
                    : 'Sign in'}
              </span>
            </button>
          </form>
        )}

        {/* FORGOT PASSWORD */}
        {!hasPendingFirebaseSession && screen === 'forgot' && (
          <form onSubmit={handleForgotSubmit} className="mt-6 space-y-3" noValidate>
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              className="h-12 w-full rounded-xl border border-white/12 bg-[#101016] px-4 text-sm text-white placeholder:text-zinc-500 focus:border-[#8B5CF6] focus:outline-none"
            />
            <button
              type="submit"
              disabled={signingIn}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              style={{ backgroundColor: accent }}
            >
              {signingIn && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Send reset link</span>
            </button>
          </form>
        )}

        {/* Invisible Firebase reCAPTCHA anchor */}
        <div ref={recaptchaRef} id="vektor-recaptcha-container" className="hidden" />
      </div>

      {/* Compact legal & install footer */}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3 text-[11px] text-zinc-500">
        <button type="button" onClick={() => setLegalModal('terms')} className="hover:text-zinc-300">
          Terms
        </button>
        <span aria-hidden="true">·</span>
        <button type="button" onClick={() => setLegalModal('privacy')} className="hover:text-zinc-300">
          Privacy
        </button>
        {onOpenInstall && (
          <>
            <span aria-hidden="true">·</span>
            <button type="button" onClick={onOpenInstall} className="hover:text-zinc-300">
              Install App
            </button>
          </>
        )}
      </div>

      {legalModal && <LegalModal kind={legalModal} appName={appName} onClose={() => setLegalModal(null)} />}
    </div>
  );
}
