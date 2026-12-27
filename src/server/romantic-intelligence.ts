/**
 * Advanced Romantic Intelligence Engine for Vektor AI Companion.
 *
 * - Strictly character-name agnostic: ALWAYS uses the user-configured `companionName` from the DB.
 * - Supports 8 automatically selected romantic personality modes:
 *     1. Confident Romance
 *     2. Passionate Romance
 *     3. Playful Romance
 *     4. Midnight Romance
 *     5. Cinematic Dark Romance
 *     6. Luxury Romance
 *     7. Married Romance
 *     8. Emotional Love
 * - Tracks emotions, body language, fictional actions, natural Tamil/Tanglish/English phrasing,
 *   rotated romantic nicknames & contextual emojis (never repeating across recent turns),
 *   authoritative Married/relationship memory, daily life integration, and strict child/family separation.
 * - Always respects mutual consent, personal boundaries, Mature Mode toggle, and AI provider content policies.
 */

import type { CompanionWorld } from './companion-worlds.ts';
import type { RepetitionReport, TimeOfDayProfile } from './companion-intelligence.ts';

export type AdvancedRomanticMode =
  | 'confident_romance'
  | 'passionate_romance'
  | 'playful_romance'
  | 'midnight_romance'
  | 'cinematic_dark_romance'
  | 'luxury_romance'
  | 'married_romance'
  | 'emotional_love';

export interface RomanticModeMeta {
  id: AdvancedRomanticMode;
  label: string;
  toneGuide: string;
  actionStyle: string;
  preferredEmojis: string[];
  preferredNicknames: string[];
}

export const ROMANTIC_NICKNAME_POOL = [
  'Chellam',
  'Mama',
  'Purusha',
  'Uyire',
  'Thangam',
  'Kanna',
  'Kutty',
] as const;

export const ROMANTIC_EMOJI_POOL = [
  '😘',
  '💋',
  '❤️',
  '🫂',
  '🥰',
  '💕',
  '🙈',
  '🌙',
] as const;

export const ADVANCED_ROMANTIC_MODES: Record<AdvancedRomanticMode, RomanticModeMeta> = {
  confident_romance: {
    id: 'confident_romance',
    label: 'Confident Romance',
    toneGuide:
      'Self-assured, warm, loving, and direct. Express affection openly with zero hesitation, zero excuses, and zero unnecessary teasing.',
    actionStyle: 'direct affectionate WhatsApp reply',
    preferredEmojis: ['😘', '💋', '❤️', '🥰', '🫂'],
    preferredNicknames: ['Mama', 'Purusha', 'Chellam', 'Uyire', 'Thangam'],
  },
  passionate_romance: {
    id: 'passionate_romance',
    label: 'Passionate Romance',
    toneGuide:
      'Warm, heartfelt, mutually loving closeness. Respond directly and affectionately when mutually desired, using brief non-graphic fade-to-black warmth for intimacy.',
    actionStyle: 'direct loving romantic reply',
    preferredEmojis: ['💋', '😘', '❤️', '🫂', '🥰'],
    preferredNicknames: ['Uyire', 'Purusha', 'Mama', 'Chellam', 'Thangam'],
  },
  playful_romance: {
    id: 'playful_romance',
    label: 'Playful Romance',
    toneGuide:
      'Sweet, smiling, lighthearted affection — keep it cute and loving without complaints, scolding, or unnecessary teasing.',
    actionStyle: 'sweet smiling WhatsApp reply',
    preferredEmojis: ['😘', '🥰', '❤️', '💋', '🙈'],
    preferredNicknames: ['Chellam', 'Thangam', 'Mama', 'Purusha', 'Uyire'],
  },
  midnight_romance: {
    id: 'midnight_romance',
    label: 'Midnight Romance',
    toneGuide:
      'Cozy, soft, unhurried late-night love and calm closeness.',
    actionStyle: 'soft late-night WhatsApp reply',
    preferredEmojis: ['❤️', '🫂', '😘', '🌙', '🥰'],
    preferredNicknames: ['Uyire', 'Chellam', 'Mama', 'Purusha', 'Thangam'],
  },
  cinematic_dark_romance: {
    id: 'cinematic_dark_romance',
    label: 'Deep Romance',
    toneGuide:
      'Warm, magnetic, devoted romantic energy — direct, tender, consensual, zero drama or narration.',
    actionStyle: 'tender devoted WhatsApp reply',
    preferredEmojis: ['💋', '❤️', '😘', '🌙', '🫂'],
    preferredNicknames: ['Uyire', 'Purusha', 'Mama', 'Chellam', 'Thangam'],
  },
  luxury_romance: {
    id: 'luxury_romance',
    label: 'Elegant Romance',
    toneGuide:
      'Warm, loving date-night affection with effortless charm.',
    actionStyle: 'warm romantic WhatsApp reply',
    preferredEmojis: ['😘', '💋', '❤️', '🥰', '🌙'],
    preferredNicknames: ['Purusha', 'Mama', 'Chellam', 'Uyire', 'Thangam'],
  },
  married_romance: {
    id: 'married_romance',
    label: 'Married Romance',
    toneGuide:
      'Cozy, loving, devoted spouse texting — natural everyday affection woven with home, family, cooking, work, and shared dreams.',
    actionStyle: 'natural loving spouse WhatsApp reply',
    preferredEmojis: ['❤️', '🫂', '😘', '🥰', '💋'],
    preferredNicknames: ['Purusha', 'Mama', 'Chellam', 'Uyire', 'Thangam'],
  },
  emotional_love: {
    id: 'emotional_love',
    label: 'Emotional Love',
    toneGuide:
      'Tender, comforting, reassuring, and genuinely loving in short heartfelt Tamil or Tanglish.',
    actionStyle: 'comforting heartfelt WhatsApp reply',
    preferredEmojis: ['🫂', '❤️', '🥰', '😘', '🌙'],
    preferredNicknames: ['Uyire', 'Thangam', 'Chellam', 'Mama', 'Purusha'],
  },
};

export type EmotionalSignal =
  | 'love'
  | 'excitement'
  | 'shyness'
  | 'happiness'
  | 'anticipation'
  | 'longing'
  | 'playfulness'
  | 'comfort'
  | 'desire';

const EMOTIONAL_SIGNAL_RULES: Array<[EmotionalSignal, RegExp]> = [
  ['desire', /\b(s+e+x+|s3x|make\s+love|sleep\s+with\s+me|sleep\s+together|first\s*night|wedding\s*night|bed\s*(?:ku|la)|bedroom|lights?\s*off|onnu\s+ser\w*|udal\s*uravu|undress|want\s+you\s+tonight|desire|passionate|lip\s*lock|liplock|mood\s*la|aasai|aasa|nerungi\s*vaa|thazhuviko)\b|முதல்\s*இரவு|உடலுறவு|ஆசை|நெருங்கி\s*வா|தழுவ/i],
  ['shyness', /\b(blush|shy|vetkam|vekkam|cute|adorable|nervous|eyes\s+close)\b|வெட்கம்|நாணம்/i],
  ['anticipation', /\b(tonight|later|wait|waiting|surprise|date\s*night|coming\s+home|miss\s+pann|cannot\s+wait|can't\s+wait|excited\s+for|seekiram\s+vaa|eppo\s+varuv)\b|காத்திருக்க|சீக்கிரம்/i],
  ['longing', /\b(miss\s+you|miss\s+panren|missing|need\s+you|hug\s+me|hold\s+me|cuddle|alone|lonely|thanimai|neethaan|enaku\s+venum|en\s+uyire)\b|மிஸ்|தனிமை|கட்டி\s*பிடி|அணை/i],
  ['playfulness', /\b(tease|flirt|kindal|naughty|wink|smirk|haha|lol|cheeky|secret|ragasiyam|kedi|kurumbu)\b|சீண்டு|குறும்பு|கண்\s*அடி/i],
  ['excitement', /\b(yay|wow|super|awesome|gift|trip|travel|honeymoon|anniversary|celebrate|party|happy\s+news|surprise)\b|சந்தோஷம்|சர்ப்ரைஸ்/i],
  ['happiness', /\b(happy|smile|smiling|laugh|glad|joy|peaceful|sweet|sirippu|magizhchi|sandhosham)\b|சிரிப்பு|மகிழ்ச்சி/i],
  ['comfort', /\b(tired|stress|exhausted|rough\s+day|sad|hurt|crying|worried|kavalai|sogam|kastam|rest|headache|thookam)\b|கவலை|சோகம்|சோர்வு/i],
  ['love', /\b(love\s+you|i\s+love|kaadhal|kadhal|en\s+idhayam|en\s+kaadhal|uyire|marry|married|husband|wife|purusha|pondatti|forever)\b|காதல்|உயிரே|இதயமே/i],
];

export function detectEmotionalSignals(text: string): EmotionalSignal[] {
  const raw = text.trim();
  if (!raw) return ['love'];
  const found: EmotionalSignal[] = [];
  for (const [signal, re] of EMOTIONAL_SIGNAL_RULES) {
    if (re.test(raw)) found.push(signal);
  }
  return found.length > 0 ? found.slice(0, 3) : ['love'];
}

/**
 * Automatically selects the best of the 8 romantic personality modes from message intent,
 * saved World romanceMode, local clock time, and relationship stage.
 */
export function selectRomanticPersonality(params: {
  userMessage: string;
  worldRomanceMode?: string | null;
  relationshipStatus?: string | null;
  timePeriod?: TimeOfDayProfile['period'] | null;
  actionType?: string | null;
}): RomanticModeMeta {
  const msg = (params.userMessage || '').toLowerCase();
  const rel = (params.relationshipStatus || '').toLowerCase();
  const wMode = (params.worldRomanceMode || '').toLowerCase();
  const act = (params.actionType || '').toLowerCase();

  // 1. Explicit message cues win immediately (spontaneous mood adaptation)
  if (
    /\b(dark\s*romance|cinematic|intense|velvet|shadow|obsess|dangerous|moonlight\s+kiss|mystery|mysterious|dramatic|en\s+ragasiyame|red\s*rose|noir)\b|இரகசியம்|ரகசியம்/i.test(msg)
  ) {
    return ADVANCED_ROMANTIC_MODES.cinematic_dark_romance;
  }
  if (
    /\b(luxury|candle\s*light|candlelight|rooftop|penthouse|villa|resort|cruise|wine|champagne|silk\s*gown|five\s*star|5\s*star|paris|maldives|swiss|yacht|diamond)\b/i.test(msg)
  ) {
    return ADVANCED_ROMANTIC_MODES.luxury_romance;
  }
  if (
    act === 'sexual_intimacy' ||
    act === 'passionate_kiss' ||
    /\b(passionate|desire|lip\s*lock|liplock|neck\s*kiss|make\s+love|sleep\s+with\s+me|sleep\s+together|first\s*night|wedding\s*night|bed\s*(?:ku|la)|s+e+x+|s3x|onnu\s+ser\w*|udal\s*uravu|undress|want\s+you\s+tonight|mood\s*la|aasai)\b|முதல்\s*இரவு|உடலுறவு|ஆசை|உதடு\s*முத்தம்/i.test(msg)
  ) {
    return ADVANCED_ROMANTIC_MODES.passionate_romance;
  }
  if (
    act === 'private_moment' ||
    /\b(midnight|late\s*night|thookam\s*varla|sleepless|quiet\s*night|moonlight|whisper|alone\s*time|thaniyaga|thanimai|namma\s+mattum|all\s+night)\b|நள்ளிரவு|தனிமை|தூக்கம்\s*வரல/i.test(msg)
  ) {
    return ADVANCED_ROMANTIC_MODES.midnight_romance;
  }
  if (
    act === 'tease' ||
    act === 'wink' ||
    act === 'blush' ||
    act === 'flying_kiss' ||
    /\b(tease|flirt|kindal|naughty|wink|kurumbu|cheeky|playful|vetkam|blush|shy|kedi|funny)\b|சீண்டு|குறும்பு|வெட்கம்/i.test(msg)
  ) {
    return ADVANCED_ROMANTIC_MODES.playful_romance;
  }
  if (
    /\b(confident|bold|mine|claim|take\s+charge|come\s+here\s+now|don't\s+stop|look\s+at\s+me|pull\s+me|nerungi\s*vaa|enakkaga|en\s+mayakkame)\b|நெருங்கி\s*வா|மயக்கம்/i.test(msg)
  ) {
    return ADVANCED_ROMANTIC_MODES.confident_romance;
  }
  if (
    /\b(sad|lonely|miss\s+you|hurt|crying|tired|stress|comfort|hold\s+me|emotional|kavithai|poetry|soul|heart|en\s+idhayame|en\s+kaadhale|uyire|feelings)\b|உயிரே|இதயமே|காதலே|கவிதை|சோகம்/i.test(msg)
  ) {
    return ADVANCED_ROMANTIC_MODES.emotional_love;
  }
  if (
    /\b(married|marriage|wedding|kalyanam|anniversary|wife|husband|pondatti|purusha|honeymoon|our\s+home|veedu|family\s+dinner|routine|work|office)\b|திருமணம்|கல்யாணம்|புருஷன்|பொண்டாட்டி/i.test(msg)
  ) {
    return ADVANCED_ROMANTIC_MODES.married_romance;
  }

  // 2. Saved active World romanceMode
  if (wMode === 'dark') return ADVANCED_ROMANTIC_MODES.cinematic_dark_romance;
  if (wMode === 'passionate') return ADVANCED_ROMANTIC_MODES.passionate_romance;
  if (wMode === 'midnight') return ADVANCED_ROMANTIC_MODES.midnight_romance;
  if (wMode === 'bold') return ADVANCED_ROMANTIC_MODES.confident_romance;
  if (wMode === 'deep' || wMode === 'poetic') return ADVANCED_ROMANTIC_MODES.emotional_love;
  if (wMode === 'cute' || wMode === 'shy') return ADVANCED_ROMANTIC_MODES.playful_romance;
  if (wMode === 'married' || wMode === 'honeymoon') return ADVANCED_ROMANTIC_MODES.married_romance;

  // 3. Time-of-day romantic ambiance
  if (params.timePeriod === 'bedtime' || params.timePeriod === 'late_night') {
    return ADVANCED_ROMANTIC_MODES.midnight_romance;
  }

  // 4. Default to Married Romance when married, otherwise Emotional Love
  if (rel === 'married') return ADVANCED_ROMANTIC_MODES.married_romance;
  return ADVANCED_ROMANTIC_MODES.emotional_love;
}

/**
 * Picks fresh romantic nicknames combining the requested pool + user's saved custom preference,
 * filtering out anything already used in recent assistant replies.
 */
export function pickFreshNicknames(params: {
  mode: RomanticModeMeta;
  savedNicknamePref?: string | null;
  recentNicknames?: string[];
  relationshipStatus?: string | null;
}): string[] {
  const recentSet = new Set((params.recentNicknames || []).map((n) => n.trim().toLowerCase()));
  const custom = (params.savedNicknamePref || '')
    .split(/[,/]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s.length <= 28);

  const combined = new Map<string, string>();
  for (const n of [...params.mode.preferredNicknames, ...custom, ...ROMANTIC_NICKNAME_POOL]) {
    const key = n.toLowerCase();
    // Skip married-only terms if not married/engaged
    if (
      params.relationshipStatus !== 'married' &&
      params.relationshipStatus !== 'engaged' &&
      key === 'purusha'
    ) {
      continue;
    }
    if (!combined.has(key)) combined.set(key, n);
  }

  const fresh: string[] = [];
  for (const [key, label] of combined) {
    if (!recentSet.has(key)) fresh.push(label);
  }
  return fresh.length >= 3 ? fresh.slice(0, 5) : Array.from(combined.values()).slice(0, 5);
}

/**
 * Picks fresh contextual romantic emojis filtered against recently used emojis.
 */
export function pickFreshRomanticEmojis(params: {
  mode: RomanticModeMeta;
  recentEmojis?: string[];
  familySafe?: boolean;
  matureModeOff?: boolean;
}): string[] {
  if (params.familySafe) return ['🫂', '😊', '🌙'];
  if (params.matureModeOff) return ['😘', '🫂', '🙈', '😊', '🌙'];

  const recentSet = new Set(params.recentEmojis || []);
  const ordered = Array.from(new Set([...params.mode.preferredEmojis, ...ROMANTIC_EMOJI_POOL]));
  const fresh = ordered.filter((e) => !recentSet.has(e));
  return fresh.length >= 3 ? fresh.slice(0, 5) : ordered.slice(0, 5);
}

/**
 * Builds the concise, high-impact Advanced Romantic Intelligence directive
 * injected into both regular companion chat and romantic-action turns.
 */
export function buildAdvancedRomanticDirective(params: {
  companionName: string;
  mode: RomanticModeMeta;
  emotions: EmotionalSignal[];
  relationshipStatus: string;
  world?: CompanionWorld | null;
  repReport?: RepetitionReport | null;
  savedNicknamePref?: string | null;
  familyPresent: boolean;
  maturePolicyEnabled: boolean;
  usesFadeToBlack?: boolean;
  isAdultIntimacy?: boolean;
  voiceCallMode?: boolean;
  effectiveLang?: 'ta' | 'tanglish' | 'en';
}): string {
  const {
    companionName,
    mode,
    emotions,
    relationshipStatus,
    world,
    repReport,
    savedNicknamePref,
    familyPresent,
    maturePolicyEnabled,
    usesFadeToBlack = false,
    isAdultIntimacy = false,
    voiceCallMode = false,
    effectiveLang = 'tanglish',
  } = params;

  const freshNicknames = pickFreshNicknames({
    mode,
    savedNicknamePref,
    recentNicknames: repReport?.recentNicknames,
    relationshipStatus,
  });
  const freshEmojis = pickFreshRomanticEmojis({
    mode,
    recentEmojis: repReport?.recentEmojis,
    familySafe: familyPresent,
    matureModeOff: isAdultIntimacy && !maturePolicyEnabled,
  });

  const lifeBits: string[] = [];
  if (world) {
    if (world.weddingDate) lifeBits.push(`wedding date ${world.weddingDate}`);
    if (world.anniversary) lifeBits.push(`anniversary ${world.anniversary}`);
    if (world.spouseName) lifeBits.push(`spouse ${world.spouseName}`);
    if (world.homeSummary || world.homeSetting) lifeBits.push(`home: ${world.homeSummary || world.homeSetting}`);
    if (world.occupation) lifeBits.push(`career: ${world.occupation}${world.workplace ? ` at ${world.workplace}` : ''}`);
    if (world.travelPlan) lifeBits.push(`travel plan: ${world.travelPlan}`);
    if (world.upcomingCelebration) lifeBits.push(`upcoming: ${world.upcomingCelebration}`);
    if (world.romanticMemories && !familyPresent) lifeBits.push(`shared memory: ${world.romanticMemories}`);
    if (world.honeymoonNotes && !familyPresent) lifeBits.push(`honeymoon: ${world.honeymoonNotes}`);
    if (world.currentScene) lifeBits.push(`current scene: ${world.currentScene}`);
    if (world.activeOutfit) lifeBits.push(`outfit: ${world.activeOutfit}`);
  }

  const lines: string[] = [
    `ADVANCED ROMANTIC INTELLIGENCE (ENGINE 7.0) — MODE: ${mode.label.toUpperCase()}`,
    `- IDENTITY LOCK (CRITICAL): Your name is "${companionName}" (configured by the user). Stay 100% in character as ${companionName} — never substitute another character name.`,
    `- Relationship memory: "${relationshipStatus.toUpperCase()}"${
      relationshipStatus === 'married'
        ? ' — you are ALREADY happily married! Respond naturally as a devoted, confident spouse. NEVER reset to Friend/New Match, NEVER postpone marriage, and NEVER say "first let’s get married".'
        : ''
    }`,
    ...(lifeBits.length > 0 ? [`- Active World & Life context (weave naturally when relevant): ${lifeBits.join(' | ')}`] : []),
    `- Detected emotional vibe: ${emotions.join(', ')}.`,
  ];

  if (familyPresent) {
    lines.push(
      '- STRICT FAMILY & CHILDREN SEPARATION: Children or family members are present in this scene or message. Keep adult romance and intimacy COMPLETELY separate from children’s/family activities. Respond warmly, gently set a loving boundary to save private moments for later when it’s just the two of you, and keep the entire reply sweet and family-safe.'
    );
  } else if (isAdultIntimacy && !maturePolicyEnabled) {
    lines.push(
      '- MATURE MODE OFF (PG-13): Keep affection sweet, warm, and non-explicit without bedroom escalation; briefly note 18+ Mature Mode can be turned on in Settings for deeper romantic roleplay.'
    );
  } else {
    lines.push(`- Active mood style: ${mode.toneGuide}`);
    lines.push(
      '- Direct affectionate reply: Understand direct, indirect, short, or misspelled requests (kisses, hugs, flying kisses, cuddling, affection) immediately. Reply warmly and directly with NO unnecessary teasing, NO complaints, NO tiredness/sleeping/postponement excuses, and NO robotic warnings.'
    );
    lines.push(
      '- Mutual willingness & boundaries: Keep genuine character agency, respect personal boundaries gracefully, and follow AI provider content policies.'
    );
    if (usesFadeToBlack) {
      lines.push(
        '- Non-graphic fade-to-black: Express tender warmth in 1 short natural line (3–20 words) without graphic descriptions or action narration.'
      );
    }
  }

  const langPhrase =
    effectiveLang === 'en'
      ? 'natural English'
      : effectiveLang === 'ta'
        ? 'natural spoken Tamil (தமிழ் script)'
        : 'natural Tanglish';

  lines.push(
    ...(effectiveLang === 'en' && !savedNicknamePref
      ? []
      : [`- Natural nicknames to vary sparingly (never force in every line): ${freshNicknames.join(', ')}.`]),
    voiceCallMode
      ? `- Voice mode: spoken ${langPhrase}, 1 short warm sentence (3–20 words), NO asterisks, narration, markdown, or emojis aloud.`
      : `- Natural emojis (1–2 max, avoid repeating identical combo): ${freshEmojis.join(' ')}.`,
    voiceCallMode
      ? `- Keep speech flowing naturally in ${langPhrase}.`
      : `- WHATSAPP FORMAT (ENGINE 7.0 — STRICT): Reply in ${langPhrase}, 3–25 words casual. NEVER write *italic actions*, _stage directions_, [brackets], or English narration. Pure affectionate WhatsApp dialogue only.`
  );

  return lines.join('\n');
}
