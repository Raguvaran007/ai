import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Heart,
  Image as ImageIcon,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  Video,
  X,
} from 'lucide-react';
import loginBackdropUrl from '../assets/images/vektor_login_backdrop_1798100928642.jpg';
import { resolveApiUrl } from '../lib/api.ts';
import {
  COUNTRY_CODES,
  detectAuthEnvironment,
  fetchAuthProviderStatus,
  normalizeE164,
  publicApiFetch,
  readJsonResponse,
  resetPhoneRecaptcha,
  type AuthProviderAvailability,
  type CountryOption,
  type MappedAuthError,
} from '../lib/firebase.ts';
import type { WorkspaceConfig } from '../types.ts';

type AuthMode = 'signin' | 'signup' | 'forgot' | 'phone' | 'otp';

interface AuthDistributionInfo {
  version: string;
  androidApk: {
    available: boolean;
    downloadUrl: string | null;
    fileSizeBytes: number | null;
  };
}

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
const REMEMBER_EMAIL_KEY = 'vektor_remembered_email';

function formatApkSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function GoogleLogo() {
  return (
    <svg className="h-[18px] w-[18px] shrink-0" width={18} height={18} viewBox="0 0 24 24" aria-hidden="true">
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

function AndroidLogo() {
  return (
    <svg className="h-5 w-5 shrink-0 text-[#39F5A6]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M17.6 9.48l1.84-3.18c.16-.31.04-.69-.26-.85-.29-.15-.65-.06-.83.22l-1.88 3.24a11.463 11.463 0 0 0-8.94 0L5.65 5.67c-.19-.29-.58-.38-.87-.2-.28.18-.37.54-.22.83L6.4 9.48A10.78 10.78 0 0 0 1 18h22a10.78 10.78 0 0 0-5.4-8.52zM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5z" />
    </svg>
  );
}

function InfoModal({
  kind,
  appName,
  onClose,
}: {
  kind: 'terms' | 'privacy' | 'help';
  appName: string;
  onClose: () => void;
}) {
  const title = kind === 'terms' ? 'Terms of Use' : kind === 'privacy' ? 'Privacy Policy' : 'Help & Sign-In Support';
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-md rounded-2xl border border-[#235475] bg-[#041421] p-6 text-left shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-[#F1F5F9]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-[#94A3B8] hover:bg-white/5 hover:text-[#F1F5F9]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#94A3B8]">
          {kind === 'terms' ? (
            <>
              <p>By using {appName}, you agree to use the workspace responsibly and comply with applicable laws.</p>
              <p>
                AI responses and companion messages are generated software outputs and do not replace professional
                medical, legal, or financial advice.
              </p>
              <p>You can manage, export, or remove your workspace data from Settings at any time.</p>
            </>
          ) : kind === 'privacy' ? (
            <>
              <p>
                Authentication is secured by Firebase Authentication. {appName} never stores plaintext passwords or OTP
                codes.
              </p>
              <p>
                Your conversations, memories, documents, voice messages, and gallery items remain strictly isolated to
                your authenticated account.
              </p>
              <p>Checking “Remember me” only remembers your email address on this device, never your password.</p>
            </>
          ) : (
            <>
              <p>
                If Google Sign-In closes inside an embedded preview frame, open {appName} in a full browser tab and try
                again.
              </p>
              <p>
                For Email Sign-In, verify your account exists or switch to the Sign Up tab. Use “Forgot password?” to
                receive a secure reset link via Firebase.
              </p>
              <p>
                On Android, download the published APK directly from the green Android card whenever available, or open
                the Install App guide to install as a PWA.
              </p>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full rounded-xl bg-gradient-to-r from-[#00D9FF] to-[#0284C7] py-2.5 text-xs font-semibold text-[#030B16] transition-opacity hover:opacity-90"
        >
          Close
        </button>
      </div>
    </div>
  );
}

const FEATURE_BADGES = [
  { label: 'AI Chat', icon: MessageSquare, accentClass: 'text-[#00D9FF] border-[#00D9FF]/35 bg-[#041421]/65' },
  { label: 'Images', icon: ImageIcon, accentClass: 'text-[#38BDF8] border-[#38BDF8]/35 bg-[#041421]/65' },
  { label: 'Videos', icon: Video, accentClass: 'text-[#A855F7] border-[#A855F7]/35 bg-[#041421]/65' },
  { label: 'AI Companion', icon: Heart, accentClass: 'text-[#EC4899] border-[#EC4899]/40 bg-[#041421]/65' },
] as const;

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
  const [distInfo, setDistInfo] = useState<AuthDistributionInfo | null>(null);

  const [mode, setMode] = useState<AuthMode>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState(() => {
    try {
      return localStorage.getItem(REMEMBER_EMAIL_KEY) || '';
    } catch {
      return '';
    }
  });
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return Boolean(localStorage.getItem(REMEMBER_EMAIL_KEY));
    } catch {
      return true;
    }
  });
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  // Phone OTP state (preserved cleanly when enabled in Firebase)
  const [country, setCountry] = useState<CountryOption>(COUNTRY_CODES[0]);
  const [countryMenuOpen, setCountryMenuOpen] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [activeE164, setActiveE164] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);
  const [otpDigits, setOtpDigits] = useState<string[]>(Array(OTP_LENGTH).fill(''));
  const [resendTimer, setResendTimer] = useState(0);

  const [localError, setLocalError] = useState<string | null>(null);
  const [infoModal, setInfoModal] = useState<'terms' | 'privacy' | 'help' | null>(null);

  const recaptchaRef = useRef<HTMLDivElement | null>(null);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const countryMenuRef = useRef<HTMLDivElement | null>(null);

  const env = detectAuthEnvironment();
  const appName = config.appName || 'Vektor AI';

  const phoneEnabled = providerStatus ? providerStatus.providers.phone : false;
  const emailEnabled = providerStatus ? providerStatus.providers.emailPassword : false;
  const googleEnabled = providerStatus ? providerStatus.providers.google : true;

  useEffect(() => {
    let active = true;
    fetchAuthProviderStatus().then((status) => {
      if (!active) return;
      setProviderStatus(status);
      setLoadingProviders(false);
    });

    if (!env.isNative) {
      publicApiFetch('/api/distribution')
        .then((res) => (res.ok ? readJsonResponse<AuthDistributionInfo>(res, { path: '/api/distribution' }) : null))
        .then((parsed) => {
          if (active && parsed?.ok && parsed.data?.androidApk) {
            setDistInfo(parsed.data);
          }
        })
        .catch(() => {
          // Optional APK check failure should never block login
        });
    }

    return () => {
      active = false;
      resetPhoneRecaptcha();
    };
  }, [env.isNative]);

  useEffect(() => {
    if (resendTimer <= 0) return;
    const t = window.setTimeout(() => setResendTimer((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendTimer]);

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

  const switchMode = (next: AuthMode) => {
    setMode(next);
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

  const persistRememberedEmail = (cleanEmail: string) => {
    try {
      if (rememberMe && cleanEmail) {
        localStorage.setItem(REMEMBER_EMAIL_KEY, cleanEmail);
      } else {
        localStorage.removeItem(REMEMBER_EMAIL_KEY);
      }
    } catch {
      // ignore storage restrictions
    }
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearError();

    if (!emailEnabled) {
      setLocalError('Email & password sign-in is not currently enabled in Firebase. Please continue with Google.');
      return;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLocalError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setLocalError('Please enter your password.');
      return;
    }
    persistRememberedEmail(cleanEmail);

    if (mode === 'signup') {
      if (password.length < 6) {
        setLocalError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
      await onEmailSignUp(cleanEmail, password, displayName.trim());
      return;
    }
    await onEmailSignIn(cleanEmail, password);
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setResetSent(false);
    onClearError();
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLocalError('Please enter a valid email address.');
      return;
    }
    const ok = await onPasswordReset(cleanEmail);
    if (ok) setResetSent(true);
  };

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
      setMode('otp');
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
    if (digit && index < OTP_LENGTH - 1) otpRefs.current[index + 1]?.focus();
    if (next.every((d) => d.length === 1) && confirmation && !signingIn) {
      void onVerifyPhoneOtp(confirmation, next.join(''));
    }
  };

  const handleOtpKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) otpRefs.current[index - 1]?.focus();
  };

  const handleOtpPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (!pasted) return;
    e.preventDefault();
    const next = Array(OTP_LENGTH).fill('');
    for (let i = 0; i < pasted.length; i++) next[i] = pasted[i];
    setOtpDigits(next);
    otpRefs.current[Math.min(pasted.length, OTP_LENGTH - 1)]?.focus();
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

  const displayError = localError || authError?.message || null;
  const apkAvailable = Boolean(distInfo?.androidApk.available && distInfo?.androidApk.downloadUrl);
  const apkSizeLabel = formatApkSize(distInfo?.androidApk.fileSizeBytes);
  const apkMetaParts = [
    apkAvailable && distInfo?.version ? `v${distInfo.version}` : null,
    apkAvailable && apkSizeLabel ? apkSizeLabel : null,
    'Free',
  ].filter(Boolean);

  return (
    <div className="relative min-h-[100dvh] w-full overflow-x-hidden overflow-y-auto bg-[#030B16] text-[#F1F5F9]">
      {/* Full-screen cinematic background with subtle reduced-motion-safe drift */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <img
          src={loginBackdropUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="vektor-login-backdrop h-full w-full object-cover object-center"
        />
        {/* Midnight blue atmospheric scrim for crisp WCAG AA readability */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(115deg, rgba(3, 11, 22, 0.72) 0%, rgba(3, 11, 22, 0.44) 44%, rgba(3, 11, 22, 0.78) 100%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background: 'radial-gradient(circle at 80% 45%, rgba(0, 217, 255, 0.08) 0%, transparent 48%)',
          }}
        />
      </div>

      {/* Main split-column container */}
      <div className="relative z-10 mx-auto flex min-h-[100dvh] w-full max-w-[1220px] flex-col items-center justify-center gap-8 px-4 py-6 pt-safe pb-safe sm:px-8 md:flex-row md:items-center md:justify-between md:gap-10 lg:gap-16">
        {/* LEFT COLUMN: Branding */}
        <div className="flex w-full max-w-md flex-col items-center text-center md:max-w-lg md:items-start md:pb-24 md:text-left lg:pb-28">
          <div className="vektor-logo-glow mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-[#00E5FF]/50 bg-[#041421]/85 p-1.5 backdrop-blur-md sm:h-[74px] sm:w-[74px]">
            <img
              src="/vektor-icon.png"
              alt={appName}
              width={64}
              height={64}
              className="h-full w-full rounded-xl object-cover"
            />
          </div>

          <h1
            className="font-display text-4xl font-bold tracking-tight text-[#F1F5F9] sm:text-5xl lg:text-[56px]"
            style={{ textWrap: 'balance', textShadow: '0 4px 28px rgba(0, 0, 0, 0.55)' }}
          >
            {appName}
          </h1>
          <p className="mt-2.5 text-base font-medium text-[#CBD5E1] sm:text-lg">
            Your Intelligent Life Companion
          </p>

          {/* Four compact feature badges */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 md:justify-start">
            {FEATURE_BADGES.map(({ label, icon: Icon, accentClass }) => (
              <span
                key={label}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium backdrop-blur-md ${accentClass}`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
              </span>
            ))}
          </div>
        </div>

        {/* RIGHT COLUMN: Glassmorphism Authentication Card + Footer */}
        <div className="flex w-full max-w-[412px] shrink-0 flex-col items-center">
          <div
            className="w-full rounded-3xl border border-[#00D9FF]/45 bg-[#041421]/88 p-5 backdrop-blur-xl sm:p-6"
            style={{
              boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65), 0 0 36px rgba(0, 217, 255, 0.14)',
            }}
          >
            {/* Back link for secondary modes */}
            {(mode === 'forgot' || mode === 'phone' || mode === 'otp') && !hasPendingFirebaseSession && (
              <button
                type="button"
                onClick={() => {
                  if (mode === 'otp') {
                    setConfirmation(null);
                    setOtpDigits(Array(OTP_LENGTH).fill(''));
                    resetPhoneRecaptcha();
                    switchMode('phone');
                  } else {
                    switchMode('signin');
                  }
                }}
                className="mb-3 inline-flex items-center gap-1.5 text-xs text-[#94A3B8] transition-colors hover:text-[#F1F5F9]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{mode === 'otp' ? 'Change number' : 'Back to Sign In'}</span>
              </button>
            )}

            {/* Sign In / Sign Up Tabs */}
            {!hasPendingFirebaseSession && (mode === 'signin' || mode === 'signup') && (
              <div
                className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-[#235475]/60 bg-[#030B16]/75 p-1"
                role="tablist"
                aria-label="Authentication mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signin'}
                  onClick={() => switchMode('signin')}
                  className={`rounded-lg py-2 text-xs font-semibold transition-all duration-200 ${
                    mode === 'signin'
                      ? 'bg-[#10243A] text-[#00D9FF] shadow-[0_0_16px_rgba(0,217,255,0.16)]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  onClick={() => switchMode('signup')}
                  className={`rounded-lg py-2 text-xs font-semibold transition-all duration-200 ${
                    mode === 'signup'
                      ? 'bg-[#10243A] text-[#00D9FF] shadow-[0_0_16px_rgba(0,217,255,0.16)]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  Sign Up
                </button>
              </div>
            )}

            {/* Header for Pending / Forgot / Phone / OTP */}
            {(hasPendingFirebaseSession || mode === 'forgot' || mode === 'phone' || mode === 'otp') && (
              <div className="mb-4 text-center">
                <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">
                  {hasPendingFirebaseSession
                    ? 'Verifying your account'
                    : mode === 'forgot'
                      ? 'Reset password'
                      : mode === 'otp'
                        ? 'Enter verification code'
                        : 'Sign in with Phone'}
                </h2>
                <p className="mt-1 text-xs text-[#94A3B8]">
                  {hasPendingFirebaseSession
                    ? 'We could not finish syncing your session with the server.'
                    : mode === 'forgot'
                      ? 'We’ll email you a secure password reset link'
                      : mode === 'otp'
                        ? `We sent a 6-digit SMS code to ${activeE164}`
                        : 'Enter your mobile number to receive a 6-digit OTP'}
                </p>
              </div>
            )}

            {/* Error Banner */}
            {displayError && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-red-500/35 bg-red-500/12 p-3 text-left text-xs text-red-100"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF4757]" />
                  <p className="flex-1 leading-relaxed">{displayError}</p>
                </div>
                {(hasPendingFirebaseSession ||
                  (env.isNative && Boolean(authError)) ||
                  authError?.isTransientNetwork ||
                  authError?.code === 'api/not-found' ||
                  authError?.code === 'api/html-response' ||
                  (!env.isNative &&
                    env.isInIframe &&
                    (authError?.isEmbeddedRestricted || authError?.isPopupClosed || authError?.isPopupBlocked)) ||
                  (!env.isNative && authError?.canRetryWithRedirect)) && (
                  <div className="mt-2.5 flex flex-wrap gap-2 pl-6">
                    {hasPendingFirebaseSession && (
                      <>
                        <button
                          type="button"
                          disabled={signingIn}
                          onClick={onRetrySession}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#00D9FF] px-3 py-1 text-[11px] font-semibold text-[#030B16] hover:opacity-90 disabled:opacity-50"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Retry
                        </button>
                        <button
                          type="button"
                          disabled={signingIn}
                          onClick={onSignOutStuckSession}
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[11px] font-medium text-[#F1F5F9] hover:bg-white/10"
                        >
                          Sign out
                        </button>
                      </>
                    )}
                    {!hasPendingFirebaseSession && env.isNative && authError && (
                      <button
                        type="button"
                        disabled={signingIn}
                        onClick={() => onGoogleSignIn()}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#00D9FF] px-3 py-1 text-[11px] font-semibold text-[#030B16] hover:opacity-90 disabled:opacity-50"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Retry Google Sign-In
                      </button>
                    )}
                    {!hasPendingFirebaseSession &&
                      (authError?.isTransientNetwork ||
                        authError?.code === 'api/not-found' ||
                        authError?.code === 'api/html-response') && (
                        <button
                          type="button"
                          disabled={signingIn || loadingProviders}
                          onClick={() => void refreshProviderAvailability()}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#00D9FF] px-3 py-1 text-[11px] font-semibold text-[#030B16] hover:opacity-90 disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3 w-3 ${loadingProviders ? 'animate-spin' : ''}`} />
                          Retry Connection
                        </button>
                      )}
                    {!hasPendingFirebaseSession &&
                      !env.isNative &&
                      env.isInIframe &&
                      (authError?.isEmbeddedRestricted || authError?.isPopupClosed || authError?.isPopupBlocked) && (
                        <a
                          href={env.topLevelUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#00D9FF] px-3 py-1 text-[11px] font-semibold text-[#030B16] hover:opacity-90"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Open Full Tab
                        </a>
                      )}
                    {!hasPendingFirebaseSession &&
                      !env.isNative &&
                      !env.isInIframe &&
                      authError?.canRetryWithRedirect && (
                        <button
                          type="button"
                          disabled={signingIn}
                          onClick={() => onGoogleSignIn({ preferRedirect: true })}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#235475] bg-[#10243A] px-3 py-1 text-[11px] font-medium text-[#F1F5F9] hover:bg-[#123B50]"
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
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#39F5A6]/35 bg-[#39F5A6]/10 p-3 text-left text-xs text-[#DCFCE7]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#39F5A6]" />
                <p className="leading-relaxed">
                  Password reset link sent to <strong>{email.trim()}</strong>. Check your inbox.
                </p>
              </div>
            )}

            {/* Pending Firebase session loader */}
            {hasPendingFirebaseSession && !displayError && (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#94A3B8]">
                <Loader2 className="h-4 w-4 animate-spin text-[#00D9FF]" />
                <span>{signingInLabel || 'Connecting to your account…'}</span>
              </div>
            )}

            {/* SIGN IN / SIGN UP VIEW */}
            {!hasPendingFirebaseSession && (mode === 'signin' || mode === 'signup') && (
              <div className="space-y-4">
                {googleEnabled && (
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => onGoogleSignIn()}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl border border-[#235475] bg-[#10243A]/95 px-4 text-sm font-medium text-[#F1F5F9] transition-all duration-200 hover:border-[#00D9FF]/60 hover:bg-[#123B50] disabled:opacity-60"
                  >
                    {signingIn ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-[#00D9FF]" />
                        <span>{signingInLabel || 'Signing in…'}</span>
                      </>
                    ) : (
                      <>
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white">
                          <GoogleLogo />
                        </span>
                        <span>Continue with Google</span>
                      </>
                    )}
                  </button>
                )}

                {googleEnabled && (
                  <div className="flex items-center gap-3">
                    <div className="h-px flex-1 bg-[#235475]/60" />
                    <span className="text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">or</span>
                    <div className="h-px flex-1 bg-[#235475]/60" />
                  </div>
                )}

                <form onSubmit={handleAuthSubmit} className="space-y-3" noValidate>
                  {mode === 'signup' && (
                    <div className="relative">
                      <input
                        type="text"
                        autoComplete="name"
                        value={displayName}
                        disabled={!emailEnabled || signingIn}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Full name (optional)"
                        className="h-11 w-full rounded-xl border border-[#235475] bg-[#10243A] px-3.5 text-sm text-[#F1F5F9] placeholder:text-[#94A3B8]/70 transition-colors focus:border-[#00D9FF] focus:outline-none disabled:opacity-55"
                      />
                    </div>
                  )}

                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
                    <input
                      type="email"
                      autoComplete="email"
                      required
                      disabled={!emailEnabled || signingIn}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email address"
                      className="h-11 w-full rounded-xl border border-[#235475] bg-[#10243A] pl-10 pr-3.5 text-sm text-[#F1F5F9] placeholder:text-[#94A3B8]/70 transition-colors focus:border-[#00D9FF] focus:outline-none disabled:opacity-55"
                    />
                  </div>

                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      required
                      disabled={!emailEnabled || signingIn}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'signup' ? 'Create password (6+ chars)' : 'Password'}
                      className="h-11 w-full rounded-xl border border-[#235475] bg-[#10243A] pl-10 pr-10 text-sm text-[#F1F5F9] placeholder:text-[#94A3B8]/70 transition-colors focus:border-[#00D9FF] focus:outline-none disabled:opacity-55"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((s) => !s)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#94A3B8] hover:text-[#F1F5F9]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>

                  {mode === 'signup' && (
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        disabled={!emailEnabled || signingIn}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Confirm password"
                        className="h-11 w-full rounded-xl border border-[#235475] bg-[#10243A] pl-10 pr-3.5 text-sm text-[#F1F5F9] placeholder:text-[#94A3B8]/70 transition-colors focus:border-[#00D9FF] focus:outline-none disabled:opacity-55"
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-[#94A3B8] select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-[#235475] bg-[#10243A] accent-[#00D9FF]"
                      />
                      <span>Remember me</span>
                    </label>
                    {mode === 'signin' && emailEnabled && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="font-medium text-[#00D9FF] hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>

                  {!loadingProviders && !emailEnabled && (
                    <p className="rounded-lg border border-[#235475]/60 bg-[#10243A]/60 px-3 py-2 text-[11px] leading-relaxed text-[#94A3B8]">
                      Email &amp; password sign-in is disabled in Firebase right now. Please use Google above to sign in.
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={signingIn || !emailEnabled}
                    className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00D9FF] to-[#0284C7] px-4 text-sm font-semibold text-[#030B16] shadow-[0_0_24px_rgba(0,217,255,0.3)] transition-all duration-200 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {signingIn && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>{mode === 'signup' ? 'Create Account' : 'Sign In'}</span>
                  </button>
                </form>

                {phoneEnabled && (
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => switchMode('phone')}
                    className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-[#235475]/70 bg-transparent px-3 text-xs font-medium text-[#94A3B8] transition-colors hover:border-[#00D9FF]/40 hover:text-[#F1F5F9]"
                  >
                    <Phone className="h-3.5 w-3.5 text-[#00D9FF]" />
                    <span>Sign in with Phone OTP</span>
                  </button>
                )}

                {!env.isNative && env.isInIframe && !displayError && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#00D9FF]/25 bg-[#00D9FF]/8 px-3 py-2 text-[11px] text-[#CBD5E1]">
                    <span>Use a full tab if Google closes the popup.</span>
                    <a
                      href={env.topLevelUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#00D9FF] hover:underline"
                    >
                      Open
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                )}

                {/* Separate green-bordered Android APK Download card */}
                {!env.isNative && (
                  apkAvailable && distInfo?.androidApk.downloadUrl ? (
                    <a
                      href={resolveApiUrl(distInfo.androidApk.downloadUrl)}
                      download="Vektor_AI.apk"
                      className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-[#39F5A6]/55 bg-[#05201a]/75 px-3.5 py-2.5 transition-all duration-200 hover:border-[#39F5A6] hover:bg-[#063024]/85"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#39F5A6]/15 ring-1 ring-[#39F5A6]/35">
                          <AndroidLogo />
                        </div>
                        <div className="min-w-0 text-left">
                          <p className="truncate text-xs font-semibold text-[#F1F5F9]">Vektor AI for Android</p>
                          <p className="truncate text-[11px] text-[#94A3B8]">
                            Install the mobile app · {apkMetaParts.join(' · ')}
                          </p>
                        </div>
                      </div>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#39F5A6] text-[#030B16] shadow-[0_0_16px_rgba(57,245,166,0.35)] transition-transform group-hover:scale-105">
                        <Download className="h-4 w-4" />
                      </span>
                    </a>
                  ) : (
                    onOpenInstall && (
                      <button
                        type="button"
                        onClick={onOpenInstall}
                        className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-[#39F5A6]/45 bg-[#05201a]/65 px-3.5 py-2.5 text-left transition-all duration-200 hover:border-[#39F5A6] hover:bg-[#063024]/80"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#39F5A6]/12 ring-1 ring-[#39F5A6]/30">
                            <AndroidLogo />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[#F1F5F9]">Vektor AI for Android</p>
                            <p className="truncate text-[11px] text-[#94A3B8]">Install the mobile app · Free</p>
                          </div>
                        </div>
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#39F5A6] text-[#030B16] shadow-[0_0_14px_rgba(57,245,166,0.28)] transition-transform group-hover:scale-105">
                          <Download className="h-4 w-4" />
                        </span>
                      </button>
                    )
                  )
                )}
              </div>
            )}

            {/* FORGOT PASSWORD */}
            {!hasPendingFirebaseSession && mode === 'forgot' && (
              <form onSubmit={handleForgotSubmit} className="space-y-3" noValidate>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
                  <input
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email address"
                    className="h-11 w-full rounded-xl border border-[#235475] bg-[#10243A] pl-10 pr-3.5 text-sm text-[#F1F5F9] placeholder:text-[#94A3B8]/70 focus:border-[#00D9FF] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={signingIn}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00D9FF] to-[#0284C7] px-4 text-sm font-semibold text-[#030B16] hover:brightness-110 disabled:opacity-60"
                >
                  {signingIn && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>Send reset link</span>
                </button>
              </form>
            )}

            {/* PHONE OTP ENTRY */}
            {!hasPendingFirebaseSession && mode === 'phone' && (
              <form onSubmit={handleSendOtp} className="space-y-3" noValidate>
                <div className="flex gap-2">
                  <div className="relative" ref={countryMenuRef}>
                    <button
                      type="button"
                      onClick={() => setCountryMenuOpen((o) => !o)}
                      className="flex h-11 items-center gap-1.5 rounded-xl border border-[#235475] bg-[#10243A] px-3 text-sm text-[#F1F5F9] hover:border-[#00D9FF]/60"
                      aria-label="Select country code"
                    >
                      <span>{country.flag}</span>
                      <span className="font-medium tabular-nums">{country.code}</span>
                      <ChevronDown className="h-3.5 w-3.5 text-[#94A3B8]" />
                    </button>
                    {countryMenuOpen && (
                      <div className="absolute left-0 top-12 z-40 max-h-60 w-60 overflow-y-auto rounded-xl border border-[#235475] bg-[#041421] p-1 shadow-2xl">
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
                              c.iso === country.iso ? 'bg-[#00D9FF]/15 text-[#F1F5F9]' : 'text-[#94A3B8] hover:bg-white/5'
                            }`}
                          >
                            <span className="flex items-center gap-2 truncate">
                              <span>{c.flag}</span>
                              <span className="truncate">{c.name}</span>
                            </span>
                            <span className="shrink-0 font-mono text-[11px]">{c.code}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="relative flex-1">
                    <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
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
                      className="h-11 w-full rounded-xl border border-[#235475] bg-[#10243A] pl-9 pr-3 text-sm text-[#F1F5F9] placeholder:text-[#94A3B8]/70 focus:border-[#00D9FF] focus:outline-none tabular-nums"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={signingIn || !isValidPhoneLength}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00D9FF] to-[#0284C7] px-4 text-sm font-semibold text-[#030B16] hover:brightness-110 disabled:opacity-50"
                >
                  {signingIn && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{signingIn ? signingInLabel || 'Sending OTP…' : 'Send OTP'}</span>
                </button>
              </form>
            )}

            {/* OTP VERIFICATION */}
            {!hasPendingFirebaseSession && mode === 'otp' && (
              <form onSubmit={handleVerifySubmit} className="space-y-4" noValidate>
                <div className="flex items-center justify-between gap-1.5 sm:gap-2">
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
                      className="h-12 min-w-0 flex-1 rounded-xl border border-[#235475] bg-[#10243A] text-center font-display text-lg font-semibold text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none tabular-nums"
                    />
                  ))}
                </div>
                <button
                  type="submit"
                  disabled={signingIn || otpDigits.join('').length !== OTP_LENGTH}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#00D9FF] to-[#0284C7] px-4 text-sm font-semibold text-[#030B16] hover:brightness-110 disabled:opacity-50"
                >
                  {signingIn && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{signingIn ? signingInLabel || 'Verifying…' : 'Verify & Continue'}</span>
                </button>
                <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmation(null);
                      setOtpDigits(Array(OTP_LENGTH).fill(''));
                      resetPhoneRecaptcha();
                      switchMode('phone');
                    }}
                    className="hover:text-[#F1F5F9]"
                  >
                    Change number
                  </button>
                  <button
                    type="button"
                    disabled={resendTimer > 0 || signingIn}
                    onClick={() => void handleResendOtp()}
                    className="font-medium text-[#00D9FF] hover:underline disabled:text-[#94A3B8]/60 disabled:no-underline tabular-nums"
                  >
                    {resendTimer > 0 ? `Resend in ${resendTimer}s` : 'Resend OTP'}
                  </button>
                </div>
              </form>
            )}

            <div ref={recaptchaRef} id="vektor-recaptcha-container" className="hidden" />
          </div>

          {/* Footer: Terms · Privacy · Help */}
          <footer className="mt-4 flex flex-wrap items-center justify-center gap-3 text-xs text-[#94A3B8]">
            <button type="button" onClick={() => setInfoModal('terms')} className="hover:text-[#F1F5F9]">
              Terms
            </button>
            <span aria-hidden="true">·</span>
            <button type="button" onClick={() => setInfoModal('privacy')} className="hover:text-[#F1F5F9]">
              Privacy
            </button>
            <span aria-hidden="true">·</span>
            <button type="button" onClick={() => setInfoModal('help')} className="hover:text-[#F1F5F9]">
              Help
            </button>
          </footer>
        </div>
      </div>

      {infoModal && <InfoModal kind={infoModal} appName={appName} onClose={() => setInfoModal(null)} />}
    </div>
  );
}
