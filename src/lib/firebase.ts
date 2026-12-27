import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  RecaptchaVerifier,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type Auth,
  type ConfirmationResult,
  type User,
  type UserCredential,
} from 'firebase/auth';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  fetchWithTimeout,
  isNativePlatform,
  resolveApiUrl,
} from './api.ts';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

function createResilientAuth(): Auth {
  try {
    return initializeAuth(app, {
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    return getAuth(app);
  }
}

export const auth = createResilientAuth();
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_AUTH_DOMAIN = firebaseConfig.authDomain;

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.addScope('email');
googleAuthProvider.addScope('profile');
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export interface CountryOption {
  code: string;
  iso: string;
  name: string;
  flag: string;
  minDigits: number;
  maxDigits: number;
}

export const COUNTRY_CODES: CountryOption[] = [
  { code: '+91', iso: 'IN', name: 'India', flag: '🇮🇳', minDigits: 10, maxDigits: 10 },
  { code: '+1', iso: 'US', name: 'United States / Canada', flag: '🇺🇸', minDigits: 10, maxDigits: 10 },
  { code: '+44', iso: 'GB', name: 'United Kingdom', flag: '🇬🇧', minDigits: 10, maxDigits: 11 },
  { code: '+971', iso: 'AE', name: 'UAE', flag: '🇦🇪', minDigits: 9, maxDigits: 9 },
  { code: '+65', iso: 'SG', name: 'Singapore', flag: '🇸🇬', minDigits: 8, maxDigits: 8 },
  { code: '+60', iso: 'MY', name: 'Malaysia', flag: '🇲🇾', minDigits: 9, maxDigits: 10 },
  { code: '+61', iso: 'AU', name: 'Australia', flag: '🇦🇺', minDigits: 9, maxDigits: 9 },
  { code: '+94', iso: 'LK', name: 'Sri Lanka', flag: '🇱🇰', minDigits: 9, maxDigits: 9 },
  { code: '+966', iso: 'SA', name: 'Saudi Arabia', flag: '🇸🇦', minDigits: 9, maxDigits: 9 },
  { code: '+974', iso: 'QA', name: 'Qatar', flag: '🇶🇦', minDigits: 8, maxDigits: 8 },
  { code: '+965', iso: 'KW', name: 'Kuwait', flag: '🇰🇼', minDigits: 8, maxDigits: 8 },
  { code: '+968', iso: 'OM', name: 'Oman', flag: '🇴🇲', minDigits: 8, maxDigits: 8 },
  { code: '+49', iso: 'DE', name: 'Germany', flag: '🇩🇪', minDigits: 10, maxDigits: 11 },
  { code: '+33', iso: 'FR', name: 'France', flag: '🇫🇷', minDigits: 9, maxDigits: 9 },
  { code: '+64', iso: 'NZ', name: 'New Zealand', flag: '🇳🇿', minDigits: 8, maxDigits: 10 },
];

export interface AuthProviderAvailability {
  projectId: string;
  authDomain: string;
  providers: {
    google: boolean;
    phone: boolean;
    emailPassword: boolean;
  };
  authorizedDomains: string[];
  checkedAt?: string;
}

const REDIRECT_FLAG_KEY = 'vektor_auth_redirect_pending';
const MOBILE_NONCE_KEY = 'vektor_mobile_auth_nonce';

let pendingMobileNonce: string | null = null;
let googleSignInInFlight: Promise<GoogleSignInOutcome> | null = null;
let activeRecaptchaVerifier: RecaptchaVerifier | null = null;
let activeRecaptchaContainer: HTMLElement | null = null;

export interface MappedAuthError {
  code: string;
  message: string;
  canRetryWithRedirect: boolean;
  isPopupBlocked: boolean;
  isPopupClosed: boolean;
  isUnauthorizedDomain: boolean;
  isEmailProviderDisabled: boolean;
  isPhoneProviderDisabled: boolean;
  isEmbeddedRestricted: boolean;
  isTransientNetwork: boolean;
}

export interface AuthEnvironmentInfo {
  isNative: boolean;
  isInIframe: boolean;
  isAiStudioPreview: boolean;
  storageAvailable: boolean;
  host: string;
  topLevelUrl: string;
  authDomain: string;
}

export function isInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function detectAuthEnvironment(): AuthEnvironmentInfo {
  if (typeof window === 'undefined') {
    return {
      isNative: false,
      isInIframe: false,
      isAiStudioPreview: false,
      storageAvailable: true,
      host: '',
      topLevelUrl: '',
      authDomain: firebaseConfig.authDomain,
    };
  }

  const inIframe = isInIframe();
  const host = window.location.hostname || '';
  const referrer = typeof document !== 'undefined' ? document.referrer || '' : '';
  const isAiStudioPreview =
    /^ais-(dev|pre|mob)-.*\.run\.app$/i.test(host) ||
    referrer.includes('aistudio.google.com') ||
    referrer.includes('ai.studio');

  let storageAvailable = true;
  try {
    const k = '__vektor_storage_probe__';
    window.localStorage.setItem(k, '1');
    window.localStorage.removeItem(k);
    window.sessionStorage.setItem(k, '1');
    window.sessionStorage.removeItem(k);
  } catch {
    storageAvailable = false;
  }

  return {
    isNative: isNativePlatform(),
    isInIframe: inIframe,
    isAiStudioPreview,
    storageAvailable,
    host,
    topLevelUrl: window.location.href,
    authDomain: firebaseConfig.authDomain,
  };
}

export function isTransientNetworkError(err: unknown): boolean {
  if (!err) return false;
  const code =
    typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (
    code === 'api/network-error' ||
    code === 'api/timeout' ||
    code === 'auth/network-request-failed' ||
    code === 'api/http-502' ||
    code === 'api/http-503' ||
    code === 'api/http-504'
  ) {
    return true;
  }
  return /failed to fetch|networkerror|load failed|aborted|timed out|timeout/i.test(msg);
}

export function mapAuthError(err: unknown, context?: 'phone' | 'email' | 'google'): MappedAuthError {
  const rawCode =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';
  const rawMessage =
    err instanceof Error ? err.message : typeof err === 'string' ? err : 'Authentication failed.';

  const env = detectAuthEnvironment();
  let code = rawCode || 'auth/unknown';
  let message = rawMessage;
  let canRetryWithRedirect = false;
  let isPopupBlocked = false;
  let isPopupClosed = false;
  let isUnauthorizedDomain = false;
  let isEmailProviderDisabled = false;
  let isPhoneProviderDisabled = false;
  let isEmbeddedRestricted = false;
  let isTransientNetwork = isTransientNetworkError(err);

  if (
    !rawCode &&
    (err instanceof DOMException && err.name === 'AbortError')
  ) {
    code = 'api/timeout';
    message = 'The server took too long to respond. Please check your connection and retry.';
    isTransientNetwork = true;
  } else if (
    !rawCode &&
    /failed to fetch|networkerror|load failed/i.test(rawMessage)
  ) {
    code = 'api/network-error';
    message = 'Could not reach the server. Please check your internet connection and retry.';
    isTransientNetwork = true;
  }

  switch (code) {
    case 'auth/popup-blocked':
      isPopupBlocked = true;
      isEmbeddedRestricted = env.isInIframe;
      canRetryWithRedirect = true;
      message = env.isInIframe
        ? 'The preview frame blocked the Google sign-in popup. Open Vektor in a full browser tab to sign in.'
        : 'Your browser blocked the Google sign-in popup. Allow popups or continue with redirect sign-in.';
      break;
    case 'auth/popup-closed-by-user':
      isPopupClosed = true;
      isEmbeddedRestricted = env.isInIframe;
      canRetryWithRedirect = true;
      message = env.isInIframe
        ? 'This preview frame closed the Google popup before sign-in finished. Open Vektor in a full browser tab for reliable sign-in.'
        : 'Google sign-in was cancelled before finishing. Tap Continue with Google to try again.';
      break;
    case 'auth/cancelled-popup-request':
      isPopupClosed = true;
      message = 'Another sign-in popup interrupted this one. Tap Continue with Google once to retry.';
      break;
    case 'auth/operation-not-supported-in-this-environment':
      isEmbeddedRestricted = env.isInIframe;
      canRetryWithRedirect = true;
      message = 'Popup sign-in is not supported in this context. Open Vektor in a full browser tab or use redirect sign-in.';
      break;
    case 'auth/unauthorized-domain':
      isUnauthorizedDomain = true;
      message = `This domain (${env.host || 'current host'}) is not authorized in Firebase Console yet.`;
      break;
    case 'auth/network-request-failed':
      isTransientNetwork = true;
      message = 'Network connection lost while contacting authentication services. Check your connection and retry.';
      break;
    case 'auth/invalid-phone-number':
    case 'auth/missing-phone-number':
      message = 'Please enter a valid mobile number for the selected country.';
      break;
    case 'auth/invalid-verification-code':
      message = 'The 6-digit code is incorrect. Please check your SMS and try again.';
      break;
    case 'auth/code-expired':
    case 'auth/session-expired':
      message = 'This verification code has expired. Tap Resend OTP for a fresh code.';
      break;
    case 'auth/captcha-check-failed':
    case 'auth/missing-app-credential':
    case 'auth/invalid-app-credential':
      message = 'Security verification could not complete. Please retry in a full browser tab.';
      break;
    case 'auth/quota-exceeded':
    case 'auth/sms-unable-to-send-message':
      message = 'SMS quota has been reached temporarily. Please try again later or sign in with Google.';
      break;
    case 'auth/billing-not-enabled':
      isPhoneProviderDisabled = true;
      message = 'SMS OTP requires SMS billing to be enabled in Firebase Console. Please sign in with Google in the meantime.';
      break;
    case 'auth/account-exists-with-different-credential':
      message = 'An account already exists with a different sign-in method. Sign in with your original method first.';
      break;
    case 'auth/operation-not-allowed':
      if (context === 'phone') {
        isPhoneProviderDisabled = true;
        message = 'Phone OTP sign-in is not enabled in Firebase Console yet. Use Continue with Google below.';
      } else {
        isEmailProviderDisabled = true;
        message = 'Email/Password sign-in is not enabled in Firebase Console yet. Use Continue with Google below.';
      }
      break;
    case 'auth/invalid-email':
      message = 'Please enter a valid email address.';
      break;
    case 'auth/user-disabled':
      message = 'This account has been disabled. Contact the workspace administrator.';
      break;
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      message =
        context === 'google'
          ? 'Google sign-in credential could not be verified by Firebase. Verify your Android OAuth SHA-1/SHA-256 fingerprint and google-services.json match this APK, then tap Retry.'
          : 'Incorrect email or password. Please check your details and try again.';
      break;
    case 'auth/email-already-in-use':
      message = 'An account already exists with this email. Try logging in instead.';
      break;
    case 'auth/weak-password':
      message = 'Password must be at least 6 characters (8+ recommended).';
      break;
    case 'auth/too-many-requests':
      message = 'Too many attempts. Please wait a minute before trying again.';
      break;
    case 'auth/web-storage-unsupported':
      isEmbeddedRestricted = env.isInIframe;
      message = 'Browser storage is blocked in this frame. Open Vektor in a full browser tab.';
      break;
    case 'auth/missing-or-invalid-nonce':
      message = 'Security verification expired during sign-in. Please retry.';
      break;
    default:
      if (code.startsWith('api/') || code.startsWith('firebase/')) {
        break;
      }
      if (rawMessage.includes('PASSWORD_LOGIN_DISABLED')) {
        isEmailProviderDisabled = true;
        message = 'Email/Password sign-in is not enabled in Firebase Console yet. Use Continue with Google below.';
      } else if (rawMessage.includes('OPERATION_NOT_ALLOWED')) {
        if (context === 'phone') {
          isPhoneProviderDisabled = true;
          message = 'Phone OTP sign-in is not enabled in Firebase Console yet. Use Continue with Google below.';
        } else {
          isEmailProviderDisabled = true;
          message = 'This sign-in method is not enabled in Firebase Console yet. Use Continue with Google below.';
        }
      } else if (rawMessage.includes('INVALID_LOGIN_CREDENTIALS') || rawMessage.includes('INVALID_PASSWORD')) {
        message = 'Incorrect email or password. Please try again.';
      } else if (rawMessage.includes('EMAIL_NOT_FOUND')) {
        message = 'No account found with this email. Try creating an account.';
      } else if (rawMessage.includes('EMAIL_EXISTS')) {
        message = 'An account already exists with this email. Try signing in.';
      } else if (rawMessage.includes('WEAK_PASSWORD')) {
        message = 'Password must be at least 6 characters.';
      } else if (
        env.isNative &&
        /cancell?ed|12501|GetCredentialCancellationException|SignInCanceled|SIGN_IN_CANCELLED/i.test(
          `${code} ${rawMessage}`
        )
      ) {
        code = 'auth/native-cancelled';
        isPopupClosed = true;
        message = 'Google sign-in was cancelled. Tap Retry to select an account.';
      } else if (
        env.isNative &&
        /DEVELOPER_ERROR|\b10:\s|statusCode=10|ApiException:\s*10|12500|28444|Developer console is not set up|SHA-?1|mismatch|reauth/i.test(
          `${code} ${rawMessage}`
        )
      ) {
        const nativeDetail = `${rawCode ? `${rawCode}: ` : ''}${rawMessage}`.replace(/\s+/g, ' ').trim().slice(0, 140);
        code = 'auth/android-config-error';
        message = `Android Google Sign-In configuration does not match this APK signature. Verify com.vektor.ai SHA-1/SHA-256 and google-services.json in Firebase Console (golden-cortex-bm2sj). [${nativeDetail}]`;
      } else if (
        env.isNative &&
        /NoCredentialException|CREDENTIAL_NOT_AVAILABLE|no google account|no credentials available/i.test(
          `${code} ${rawMessage}`
        )
      ) {
        const nativeDetail = `${rawCode ? `${rawCode}: ` : ''}${rawMessage}`.replace(/\s+/g, ' ').trim().slice(0, 120);
        code = 'auth/no-native-credential';
        message = `No Google account was available on this device. Add a Google account in Android Settings and tap Retry. [${nativeDetail}]`;
      } else if (
        env.isNative &&
        /Default FirebaseApp is not initialized|default_web_client_id|missing_client_id/i.test(`${code} ${rawMessage}`)
      ) {
        const nativeDetail = `${rawCode ? `${rawCode}: ` : ''}${rawMessage}`.replace(/\s+/g, ' ').trim().slice(0, 120);
        code = 'auth/missing-google-services';
        message = `Firebase Android configuration (google-services.json) is missing from this APK. [${nativeDetail}]`;
      } else if (env.isNative) {
        const nativeDetail = `${rawCode ? `${rawCode}: ` : ''}${rawMessage}`.replace(/\s+/g, ' ').trim().slice(0, 140);
        message = `${rawMessage} [${nativeDetail}]`;
      }
      break;
  }

  return {
    code,
    message,
    canRetryWithRedirect,
    isPopupBlocked,
    isPopupClosed,
    isUnauthorizedDomain,
    isEmailProviderDisabled,
    isPhoneProviderDisabled,
    isEmbeddedRestricted,
    isTransientNetwork,
  };
}

/**
 * Safely reads a fetch Response as JSON without crashing on HTML SPA fallbacks,
 * proxy redirects, empty bodies, or malformed payloads.
 */
export async function readJsonResponse<T>(
  res: Response,
  context: { method?: string; path: string }
): Promise<
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; code: string; message: string; contentType: string }
> {
  const method = context.method || 'GET';
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isHtmlHeader = contentType.includes('text/html');
  const rawText = await res.text();
  const trimmed = rawText.trim();
  const looksLikeHtml =
    isHtmlHeader || /^<!doctype\s+html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed);

  const logDiag = (code: string) => {
    console.warn('[Vektor API Diagnostic]', {
      method,
      path: context.path,
      status: res.status,
      contentType: contentType || 'none',
      code,
      bodyPreview: trimmed.replace(/\s+/g, ' ').slice(0, 120),
    });
  };

  if (looksLikeHtml) {
    const code = 'api/html-response';
    logDiag(code);
    const isCookieGate =
      res.url.includes('__cookie_check.html') || trimmed.toLowerCase().includes('cookie_check');
    const message = isCookieGate
      ? 'The preview frame blocked session cookies for API requests. Open Vektor in a full browser tab to continue.'
      : `The backend service at ${context.path} returned a web page instead of JSON (HTTP ${res.status}). Please retry.`;
    return { ok: false, status: res.status, code, contentType, message };
  }

  if (!trimmed) {
    const code = res.ok ? 'api/empty-response' : `api/http-${res.status}`;
    logDiag(code);
    return {
      ok: false,
      status: res.status,
      code,
      contentType,
      message: res.ok
        ? `API endpoint ${context.path} returned an empty response.`
        : `Server returned HTTP ${res.status}. Please retry.`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const code = 'api/invalid-json';
    logDiag(code);
    return {
      ok: false,
      status: res.status,
      code,
      contentType,
      message: `API endpoint ${context.path} returned an unexpected response (HTTP ${res.status}). Please retry.`,
    };
  }

  if (!res.ok) {
    const obj = parsed && typeof parsed === 'object' ? (parsed as { error?: unknown; code?: unknown }) : {};
    const code =
      typeof obj.code === 'string' && obj.code.trim()
        ? obj.code
        : res.status === 404
          ? 'api/not-found'
          : `api/http-${res.status}`;
    const message =
      typeof obj.error === 'string' && obj.error.trim()
        ? obj.error
        : `Request failed with HTTP ${res.status}.`;
    logDiag(code);
    return { ok: false, status: res.status, code, contentType, message };
  }

  return { ok: true, status: res.status, data: parsed as T };
}

export async function fetchAuthProviderStatus(refresh = false): Promise<AuthProviderAvailability | null> {
  try {
    const res = await publicApiFetch(refresh ? '/api/auth/status?refresh=1' : '/api/auth/status');
    const parsed = await readJsonResponse<AuthProviderAvailability>(res, {
      method: 'GET',
      path: '/api/auth/status',
    });
    return parsed.ok ? parsed.data : null;
  } catch {
    return null;
  }
}

// ---------- Phone Number & SMS OTP Authentication ----------

export function normalizeE164(countryCode: string, localDigitsRaw: string): string {
  const digits = localDigitsRaw.replace(/\D/g, '');
  const code = countryCode.startsWith('+') ? countryCode : `+${countryCode.replace(/\D/g, '')}`;
  return `${code}${digits}`;
}

export function resetPhoneRecaptcha() {
  if (activeRecaptchaVerifier) {
    try {
      activeRecaptchaVerifier.clear();
    } catch {
      // ignore cleanup errors
    }
    activeRecaptchaVerifier = null;
    activeRecaptchaContainer = null;
  }
}

function getOrCreateRecaptcha(containerEl: HTMLElement): RecaptchaVerifier {
  if (activeRecaptchaVerifier && activeRecaptchaContainer === containerEl) {
    return activeRecaptchaVerifier;
  }
  resetPhoneRecaptcha();
  containerEl.innerHTML = '';
  const verifier = new RecaptchaVerifier(auth, containerEl, {
    size: 'invisible',
    callback: () => {
      // Verified automatically
    },
    'expired-callback': () => {
      resetPhoneRecaptcha();
    },
  });
  activeRecaptchaVerifier = verifier;
  activeRecaptchaContainer = containerEl;
  return verifier;
}

/**
 * Sends a real SMS OTP via Firebase Authentication after verifying server-side rate limits.
 * Never uses hardcoded OTP codes.
 */
export async function sendPhoneOtp(
  e164Phone: string,
  recaptchaContainer: HTMLElement
): Promise<ConfirmationResult> {
  // 1) Server-side rate limit & format check (non-blocking if offline? No — return clear error on 429/400)
  try {
    const checkRes = await publicApiFetch('/api/auth/phone-otp/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneNumber: e164Phone }),
    });
    const checkParsed = await readJsonResponse<{ ok?: boolean }>(checkRes, {
      method: 'POST',
      path: '/api/auth/phone-otp/check',
    });
    if (!checkParsed.ok && (checkParsed.status === 429 || checkParsed.status === 400)) {
      throw Object.assign(new Error(checkParsed.message), { code: checkParsed.code });
    }
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err) {
      const c = String((err as { code?: unknown }).code);
      if (c === 'auth/too-many-requests' || c === 'auth/invalid-phone-number') {
        throw err;
      }
    }
    // Proceed to Firebase if only the optional rate-limit endpoint had a transient network issue
  }

  // 2) Render invisible reCAPTCHA & invoke Firebase SMS verification
  const verifier = getOrCreateRecaptcha(recaptchaContainer);
  try {
    return await signInWithPhoneNumber(auth, e164Phone, verifier);
  } catch (err) {
    resetPhoneRecaptcha();
    throw err;
  }
}

export async function verifyPhoneOtp(
  confirmation: ConfirmationResult,
  code: string
): Promise<UserCredential> {
  const cleanCode = code.replace(/\D/g, '').slice(0, 6);
  if (cleanCode.length !== 6) {
    throw Object.assign(new Error('Please enter all 6 digits of the verification code.'), {
      code: 'auth/invalid-verification-code',
    });
  }
  return confirmation.confirm(cleanCode);
}

// ---------- Google OAuth Sign-In ----------

function generateCryptoNonce(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function setRedirectPending(pending: boolean) {
  try {
    if (pending) {
      sessionStorage.setItem(REDIRECT_FLAG_KEY, String(Date.now()));
    } else {
      sessionStorage.removeItem(REDIRECT_FLAG_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function wasRedirectRecentlyAttempted(): boolean {
  try {
    const raw = sessionStorage.getItem(REDIRECT_FLAG_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < 60_000;
  } catch {
    return false;
  }
}

export function getPendingMobileNonce(): string | null {
  if (pendingMobileNonce) return pendingMobileNonce;
  try {
    return sessionStorage.getItem(MOBILE_NONCE_KEY);
  } catch {
    return null;
  }
}

export function clearPendingMobileNonce() {
  pendingMobileNonce = null;
  try {
    sessionStorage.removeItem(MOBILE_NONCE_KEY);
  } catch {
    // ignore
  }
}

export type GoogleSignInOutcome =
  | { status: 'signed_in'; credential: UserCredential }
  | { status: 'redirecting' }
  | { status: 'native_browser_opened' };

function isNativeSignInCancelled(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /cancell?ed|12501|GetCredentialCancellationException|SIGN_IN_CANCELLED|\b16:\s/i.test(
    `${code} ${msg}`
  );
}

function shouldFallbackFromCredentialManager(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /NoCredentialException|CREDENTIAL_NOT_AVAILABLE|GetCredentialException|no provider|unsupported|not implemented|not available/i.test(
    `${code} ${msg}`
  );
}

export async function signInWithGoogle(options: { preferRedirect?: boolean } = {}): Promise<GoogleSignInOutcome> {
  if (googleSignInInFlight) {
    return googleSignInInFlight;
  }

  const run = async (): Promise<GoogleSignInOutcome> => {
    if (isNativePlatform()) {
      let nativeResult;
      try {
        nativeResult = await FirebaseAuthentication.signInWithGoogle({
          useCredentialManager: true,
        });
      } catch (cmErr) {
        if (isNativeSignInCancelled(cmErr)) {
          throw cmErr;
        }
        console.warn('[Vektor Native Auth Diagnostic] CredentialManager error:', {
          code: cmErr && typeof cmErr === 'object' && 'code' in cmErr ? String((cmErr as { code?: unknown }).code) : 'unknown',
          message: cmErr instanceof Error ? cmErr.message : String(cmErr ?? ''),
        });
        if (shouldFallbackFromCredentialManager(cmErr)) {
          // Fallback to classic Google Play Services GoogleSignInClient on older devices/emulators
          nativeResult = await FirebaseAuthentication.signInWithGoogle({
            useCredentialManager: false,
          });
        } else {
          throw cmErr;
        }
      }

      const idToken = nativeResult?.credential?.idToken ?? null;
      const accessToken = nativeResult?.credential?.accessToken ?? null;
      if (!idToken && !accessToken) {
        throw Object.assign(
          new Error(
            'Google did not return a sign-in token. Confirm google-services.json and your Android SHA-1 fingerprint are configured in Firebase Console, then retry.'
          ),
          { code: 'auth/missing-credential' }
        );
      }

      const firebaseCred = GoogleAuthProvider.credential(idToken, accessToken);
      const userCredential = await signInWithCredential(auth, firebaseCred);
      setRedirectPending(false);
      return { status: 'signed_in', credential: userCredential };
    }

    if (options.preferRedirect) {
      setRedirectPending(true);
      await signInWithRedirect(auth, googleAuthProvider);
      return { status: 'redirecting' };
    }

    try {
      const credential = await signInWithPopup(auth, googleAuthProvider);
      setRedirectPending(false);
      return { status: 'signed_in', credential };
    } catch (err) {
      const mapped = mapAuthError(err, 'google');
      const shouldAutoRedirect =
        (mapped.isPopupBlocked || mapped.code === 'auth/operation-not-supported-in-this-environment') &&
        !isInIframe() &&
        !wasRedirectRecentlyAttempted();

      if (shouldAutoRedirect) {
        setRedirectPending(true);
        await signInWithRedirect(auth, googleAuthProvider);
        return { status: 'redirecting' };
      }
      throw err;
    }
  };

  googleSignInInFlight = run().finally(() => {
    googleSignInInFlight = null;
  });
  return googleSignInInFlight;
}

export async function handleAuthRedirectResult(): Promise<{
  credential: UserCredential | null;
  error: MappedAuthError | null;
}> {
  try {
    const result = await getRedirectResult(auth);
    setRedirectPending(false);
    return { credential: result ?? null, error: null };
  } catch (err) {
    setRedirectPending(false);
    return { credential: null, error: mapAuthError(err, 'google') };
  }
}

export async function initNativeAuthDeepLinkListener(callbacks: {
  onSigningIn: () => void;
  onSuccess: (credential: UserCredential) => void;
  onError: (err: MappedAuthError) => void;
}): Promise<() => void> {
  if (!isNativePlatform()) return () => {};

  const handleUrl = async (rawUrl: string) => {
    if (
      rawUrl !== 'com.vektor.ai://auth' &&
      !rawUrl.startsWith('com.vektor.ai://auth#') &&
      !rawUrl.startsWith('com.vektor.ai://auth?')
    ) {
      return;
    }
    try {
      await Browser.close();
    } catch {
      // Custom tab may already be closed
    }

    const hashIndex = rawUrl.indexOf('#');
    const fragment = hashIndex >= 0 ? rawUrl.slice(hashIndex + 1) : '';
    const params = new URLSearchParams(fragment);

    const errParam = params.get('error');
    if (errParam) {
      clearPendingMobileNonce();
      callbacks.onError(
        mapAuthError(
          Object.assign(new Error(errParam), {
            code: params.get('error_code') || 'auth/mobile-failed',
          }),
          'google'
        )
      );
      return;
    }

    const returnedNonce = params.get('nonce') || '';
    const expectedNonce = getPendingMobileNonce() || '';
    clearPendingMobileNonce();

    if (!expectedNonce || !returnedNonce || returnedNonce !== expectedNonce) {
      callbacks.onError(mapAuthError({ code: 'auth/missing-or-invalid-nonce', message: 'Invalid login state token.' }));
      return;
    }

    const idToken = params.get('id_token') || undefined;
    const accessToken = params.get('access_token') || undefined;
    if (!idToken && !accessToken) {
      callbacks.onError(
        mapAuthError(
          Object.assign(new Error('Google did not return a valid sign-in credential. Please retry.'), {
            code: 'auth/missing-credential',
          }),
          'google'
        )
      );
      return;
    }

    callbacks.onSigningIn();
    try {
      const credential = GoogleAuthProvider.credential(idToken ?? null, accessToken ?? null);
      const userCred = await signInWithCredential(auth, credential);
      callbacks.onSuccess(userCred);
    } catch (err) {
      callbacks.onError(mapAuthError(err, 'google'));
    }
  };

  try {
    const launch = await CapApp.getLaunchUrl();
    if (launch?.url) {
      await handleUrl(launch.url);
    }
  } catch {
    // ignore
  }

  try {
    const listener = await CapApp.addListener('appUrlOpen', ({ url }) => {
      void handleUrl(url);
    });
    return () => {
      void listener.remove();
    };
  } catch {
    return () => {};
  }
}

// ---------- Email / Password Authentication ----------

export async function signInWithEmail(email: string, password: string): Promise<UserCredential> {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function createAccountWithEmail(
  email: string,
  password: string,
  displayName?: string
): Promise<{ credential: UserCredential; verificationSent: boolean }> {
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = displayName?.trim();
  if (cleanName) {
    try {
      await updateProfile(credential.user, { displayName: cleanName });
    } catch {
      // non-fatal
    }
  }
  let verificationSent = false;
  try {
    await sendEmailVerification(credential.user);
    verificationSent = true;
  } catch {
    // non-fatal
  }
  return { credential, verificationSent };
}

export async function sendPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function resendVerificationEmail(userOverride?: User | null): Promise<boolean> {
  const target = userOverride ?? auth.currentUser;
  if (!target) return false;
  await sendEmailVerification(target);
  return true;
}

export async function refreshEmailVerificationStatus(userOverride?: User | null): Promise<boolean> {
  const target = userOverride ?? auth.currentUser;
  if (!target) return false;
  await target.reload();
  if (target.emailVerified) {
    await target.getIdToken(true);
  }
  return target.emailVerified;
}

export const logOut = async () => {
  setRedirectPending(false);
  clearPendingMobileNonce();
  resetPhoneRecaptcha();
  if (isNativePlatform()) {
    try {
      await FirebaseAuthentication.signOut();
    } catch {
      // ignore native sign-out errors so JS signOut always completes
    }
  }
  await signOut(auth);
};

export async function getAuthToken(forceRefresh = false): Promise<string | null> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken(forceRefresh);
}

// ---------- Resilient API Clients (Same-Origin on Web, HTTPS on Native) ----------

export async function publicApiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  const url = resolveApiUrl(input);
  return fetchWithTimeout(url, { ...init, headers }, 15_000);
}

export async function authFetch(
  input: string,
  init: RequestInit = {},
  options: { forceRefresh?: boolean; userOverride?: User | null } = {}
): Promise<Response> {
  const user = options.userOverride ?? (await auth.authStateReady().then(() => auth.currentUser));
  if (!user) {
    throw Object.assign(new Error('Please sign in to continue.'), { code: 'auth/not-signed-in' });
  }
  const token = await user.getIdToken(options.forceRefresh ?? false);
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const url = resolveApiUrl(input);
  const res = await fetchWithTimeout(url, { ...init, headers }, 20_000);
  if (res.status === 401 && !options.forceRefresh) {
    const canRetryBody =
      !init.body ||
      typeof init.body === 'string' ||
      init.body instanceof FormData ||
      init.body instanceof Blob ||
      init.body instanceof URLSearchParams;
    if (canRetryBody) {
      const freshToken = await user.getIdToken(true);
      const retryHeaders = new Headers(init.headers);
      retryHeaders.set('Authorization', `Bearer ${freshToken}`);
      if (!retryHeaders.has('Accept')) {
        retryHeaders.set('Accept', 'application/json');
      }
      if (typeof init.body === 'string' && !retryHeaders.has('Content-Type')) {
        retryHeaders.set('Content-Type', 'application/json');
      }
      return fetchWithTimeout(url, { ...init, headers: retryHeaders }, 20_000);
    }
  }
  return res;
}
