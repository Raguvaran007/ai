// Global single-active-audio coordinator so only one voice note, song preview,
// TTS reply, preview test, or Read Aloud plays at a time across Companion.

type StopCallback = () => void;

let activeId: string | null = null;
let activeStop: StopCallback | null = null;

export function claimAudioPlayback(id: string, onStop: StopCallback): void {
  if (activeId && activeId !== id && activeStop) {
    try {
      activeStop();
    } catch {
      // ignore stop errors
    }
  }
  activeId = id;
  activeStop = onStop;
}

export function releaseAudioPlayback(id: string): void {
  if (activeId === id) {
    activeId = null;
    activeStop = null;
  }
}

export function stopAllCompanionAudio(): void {
  if (activeStop) {
    try {
      activeStop();
    } catch {
      // ignore
    }
  }
  activeId = null;
  activeStop = null;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

/**
 * Applies user-configured speaking speed and subtle voice pitch to an HTMLAudioElement.
 * Keeps preservesPitch=true when pitch is neutral (1.0) for crisp speech quality.
 * When pitch differs from 1.0, switches preservesPitch=false so pitch shifts naturally
 * across browsers and Android WebView.
 */
export function applyVoiceTuning(
  el: HTMLAudioElement,
  speed = 1,
  pitch = 1
): void {
  const safeSpeed = Math.min(2, Math.max(0.5, Number.isFinite(speed) ? speed : 1));
  const safePitch = Math.min(1.25, Math.max(0.85, Number.isFinite(pitch) ? pitch : 1));
  const mediaEl = el as HTMLAudioElement & {
    preservesPitch?: boolean;
    mozPreservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
  };
  const pitchNeutral = Math.abs(safePitch - 1) < 0.02;
  mediaEl.preservesPitch = pitchNeutral;
  mediaEl.mozPreservesPitch = pitchNeutral;
  mediaEl.webkitPreservesPitch = pitchNeutral;
  el.playbackRate = Number((safeSpeed * (pitchNeutral ? 1 : safePitch)).toFixed(3));
}

/**
 * Clearly-labeled browser SpeechSynthesis "Read Aloud" fallback (never disguised as AI audio or singing).
 */
export function speakReadAloud(opts: {
  id: string;
  text: string;
  lang?: string;
  speed?: number;
  pitch?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: () => void;
}): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    opts.onError?.();
    return false;
  }
  try {
    claimAudioPlayback(opts.id, () => {
      window.speechSynthesis.cancel();
      opts.onEnd?.();
    });
    window.speechSynthesis.cancel();
    const cleaned = opts.text.replace(/[*#`_~>]/g, ' ').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
    if (!cleaned) {
      releaseAudioPlayback(opts.id);
      opts.onEnd?.();
      return false;
    }
    const utt = new SpeechSynthesisUtterance(cleaned);
    utt.lang = opts.lang === 'ta' ? 'ta-IN' : 'en-IN';
    utt.rate = Math.min(1.6, Math.max(0.6, opts.speed ?? 1));
    utt.pitch = Math.min(1.4, Math.max(0.75, opts.pitch ?? 1.05));
    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => v.lang.toLowerCase().startsWith(utt.lang.toLowerCase().slice(0, 2)) && /female|google|samantha|heera|kalpana|pallavi|lekha|veena/i.test(v.name)) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(utt.lang.toLowerCase().slice(0, 2))) ||
      voices.find((v) => /female|samantha|zira|google uk english female/i.test(v.name));
    if (preferred) utt.voice = preferred;
    utt.onstart = () => opts.onStart?.();
    utt.onend = () => {
      releaseAudioPlayback(opts.id);
      opts.onEnd?.();
    };
    utt.onerror = () => {
      releaseAudioPlayback(opts.id);
      opts.onError?.();
    };
    window.speechSynthesis.speak(utt);
    return true;
  } catch {
    releaseAudioPlayback(opts.id);
    opts.onError?.();
    return false;
  }
}
