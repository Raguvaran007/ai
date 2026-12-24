import { useEffect, useState } from 'react';
import { GoogleAuthProvider, signInWithPopup, signInWithRedirect, type UserCredential } from 'firebase/auth';
import { AlertCircle, CheckCircle2, ExternalLink, Loader2 } from 'lucide-react';
import { auth, googleAuthProvider, handleAuthRedirectResult, mapAuthError } from '../lib/firebase.ts';

const BRIDGE_NONCE_KEY = 'vektor_bridge_nonce';
const APP_CALLBACK_SCHEME = 'com.vektor.ai://auth';
const NONCE_RE = /^[a-f0-9]{24,128}$/i;

function buildAppCallbackUrl(params: Record<string, string>): string {
  const fragment = new URLSearchParams(params).toString();
  return `${APP_CALLBACK_SCHEME}#${fragment}`;
}

export function MobileAuthBridge() {
  const [status, setStatus] = useState<'ready' | 'working' | 'done' | 'error'>('ready');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deepLinkUrl, setDeepLinkUrl] = useState<string | null>(null);
  const [nonce, setNonce] = useState<string>('');

  const completeWithResult = (result: UserCredential, activeNonce: string) => {
    const oauthCred = GoogleAuthProvider.credentialFromResult(result);
    if (!oauthCred?.idToken && !oauthCred?.accessToken) {
      setStatus('error');
      setErrorMsg('Google did not return a sign-in token. Please retry.');
      return;
    }

    const payload: Record<string, string> = {
      provider: 'google',
      nonce: activeNonce,
    };
    if (oauthCred.idToken) payload.id_token = oauthCred.idToken;
    if (oauthCred.accessToken) payload.access_token = oauthCred.accessToken;

    const target = buildAppCallbackUrl(payload);
    setDeepLinkUrl(target);
    setStatus('done');
    try {
      sessionStorage.removeItem(BRIDGE_NONCE_KEY);
    } catch {
      // ignore
    }
    window.location.href = target;
  };

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const urlNonce = params.get('nonce') || '';
    let storedNonce = '';
    try {
      storedNonce = sessionStorage.getItem(BRIDGE_NONCE_KEY) || '';
    } catch {
      // ignore
    }

    const chosenNonce = NONCE_RE.test(urlNonce) ? urlNonce : NONCE_RE.test(storedNonce) ? storedNonce : '';
    if (!chosenNonce) {
      setStatus('error');
      setErrorMsg('Missing or invalid Android authentication session token. Return to Vektor AI and try again.');
      return;
    }
    setNonce(chosenNonce);
    try {
      sessionStorage.setItem(BRIDGE_NONCE_KEY, chosenNonce);
    } catch {
      // ignore
    }

    // Check if returning from signInWithRedirect inside Chrome Custom Tab
    setStatus('working');
    handleAuthRedirectResult().then(({ credential, error }) => {
      if (!active) return;
      if (credential) {
        completeWithResult(credential, chosenNonce);
        return;
      }
      if (error) {
        setStatus('error');
        setErrorMsg(error.message);
        return;
      }
      setStatus('ready');
    });

    return () => {
      active = false;
    };
  }, []);

  const handleStartGoogle = async () => {
    if (!nonce || status === 'working') return;
    setStatus('working');
    setErrorMsg(null);
    try {
      const result = await signInWithPopup(auth, googleAuthProvider);
      completeWithResult(result, nonce);
    } catch (err) {
      const mapped = mapAuthError(err);
      if (mapped.isPopupBlocked || mapped.code === 'auth/operation-not-supported-in-this-environment') {
        try {
          await signInWithRedirect(auth, googleAuthProvider);
          return;
        } catch (redirErr) {
          setStatus('error');
          setErrorMsg(mapAuthError(redirErr).message);
          return;
        }
      }
      setStatus('error');
      setErrorMsg(mapped.message);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-[#131416] px-6 py-10 text-white">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#1d1e22] p-7 text-center shadow-2xl">
        <img
          src="/vektor-icon.png"
          alt="Vektor AI"
          width={72}
          height={72}
          className="mx-auto mb-4 h-[72px] w-[72px] rounded-2xl object-cover shadow-lg shadow-purple-600/20"
        />
        <h1 className="font-display text-xl font-semibold">Vektor AI Sign-In</h1>
        <p className="mt-1.5 text-xs text-zinc-400">
          Secure Google sign-in for the Vektor AI Android app.
        </p>

        {status === 'working' && (
          <div className="mt-6 flex items-center justify-center gap-2 text-sm text-zinc-200">
            <Loader2 className="h-4 w-4 animate-spin text-[#8b5cf6]" />
            <span>Completing sign-in…</span>
          </div>
        )}

        {status === 'done' && (
          <div className="mt-6 space-y-4">
            <div className="flex items-center justify-center gap-2 text-sm text-emerald-300">
              <CheckCircle2 className="h-5 w-5" />
              <span>Signed in! Returning to Vektor AI…</span>
            </div>
            {deepLinkUrl && (
              <a
                href={deepLinkUrl}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#8b5cf6] px-4 py-2.5 text-sm font-medium text-white hover:opacity-90"
              >
                <ExternalLink className="h-4 w-4" />
                Open Vektor AI
              </a>
            )}
          </div>
        )}

        {status === 'error' && (
          <div className="mt-5 space-y-4">
            <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-left text-xs text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{errorMsg || 'Sign-in failed.'}</span>
            </div>
            {nonce && (
              <button
                type="button"
                onClick={handleStartGoogle}
                className="w-full rounded-xl bg-[#8b5cf6] px-4 py-2.5 text-sm font-medium text-white hover:opacity-90"
              >
                Retry Google Sign-In
              </button>
            )}
          </div>
        )}

        {status === 'ready' && (
          <button
            type="button"
            onClick={handleStartGoogle}
            className="mt-6 w-full rounded-xl bg-[#8b5cf6] px-4 py-2.5 text-sm font-medium text-white hover:opacity-90"
          >
            Continue with Google
          </button>
        )}
      </div>
    </div>
  );
}
