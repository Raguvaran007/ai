import type { CompanionWeatherSnapshot } from '../types.ts';

export type TimeOfDayPeriod =
  | 'early_morning'
  | 'breakfast_time'
  | 'mid_morning'
  | 'lunch_time'
  | 'afternoon'
  | 'tea_break'
  | 'evening'
  | 'dinner_time'
  | 'late_night'
  | 'bedtime';

export interface TimeOfDayProfile {
  period: TimeOfDayPeriod;
  label: string;
  hour24: number;
  minute: number;
  weekday: string;
  localDate: string;
  localTime: string;
  timezone: string;
  guidance: string;
}

export interface RepetitionReport {
  analyzedCount: number;
  recentFoods: string[];
  recentDrinks: string[];
  recentFamily: string[];
  recentActivities: string[];
  recentNicknames: string[];
  recentOpeners: string[];
  recentEmojis: string[];
  recentAssistantLines: string[];
  lastTwoEndedWithQuestion: boolean;
  userExplicitlyAskedTopic: Set<string>;
}

const FOOD_TERMS: Array<{ canonical: string; patterns: RegExp[] }> = [
  { canonical: 'biryani', patterns: [/\bbir(?:i?y|y)ani\b/i, /பிரியாணி/] },
  { canonical: 'dosa', patterns: [/\bdosai?\b/i, /தோசை/] },
  { canonical: 'idli', patterns: [/\bidli\b|\bidly\b/i, /இட்லி/] },
  { canonical: 'pongal', patterns: [/\bpongal\b/i, /பொங்கல்/] },
  { canonical: 'poori', patterns: [/\bpoori\b|\bpuri\b/i, /பூரி/] },
  { canonical: 'upma', patterns: [/\bupma\b/i, /உப்புமா/] },
  { canonical: 'appam', patterns: [/\bappam\b/i, /ஆப்பம்/] },
  { canonical: 'idiyappam', patterns: [/\bidiyappam\b/i, /இடியாப்பம்/] },
  { canonical: 'chapati', patterns: [/\bchapath?i\b|\broti\b/i, /சப்பாத்தி/] },
  { canonical: 'parotta', patterns: [/\bparott?a\b/i, /பரோட்டா/] },
  { canonical: 'sambar', patterns: [/\bsambar\b/i, /சாம்பார்/] },
  { canonical: 'rasam', patterns: [/\brasam\b/i, /ரசம்/] },
  { canonical: 'curd rice', patterns: [/\bcurd\s+rice\b|\bthayir\s+sadam\b/i, /தயிர்\s*சாதம்/] },
  { canonical: 'lemon rice', patterns: [/\blemon\s+rice\b/i] },
  { canonical: 'meals', patterns: [/\bveg(?:etable)?\s+meals\b|\bmeals\b/i] },
  { canonical: 'chicken curry', patterns: [/\bchicken\s+curry\b|\bchicken\s+kulambu\b/i] },
  { canonical: 'samosa', patterns: [/\bsamosa\b/i, /சமோசா/] },
  { canonical: 'bajji', patterns: [/\bbajji\b/i, /பஜ்ஜி/] },
  { canonical: 'bonda', patterns: [/\bbonda\b/i, /போண்டா/] },
  { canonical: 'vadai', patterns: [/\bvadai?\b/i, /வடை/] },
  { canonical: 'biscuits', patterns: [/\bbiscuits?\b/i] },
  { canonical: 'sundal', patterns: [/\bsundal\b/i, /சுண்டல்/] },
  { canonical: 'fruits', patterns: [/\bfruits?\b/i] },
  { canonical: 'bread omelette', patterns: [/\bbread\s+omelette\b|\bomelette\b/i] },
  { canonical: 'noodles', patterns: [/\bnoodles?\b/i] },
  { canonical: 'vegetable rice', patterns: [/\bveg(?:etable)?\s+rice\b|\bfried\s+rice\b/i] },
  { canonical: 'soup', patterns: [/\bsoup\b/i, /சூப்/] },
  { canonical: 'bread', patterns: [/\bbread\b/i] },
];

const DRINK_TERMS: Array<{ canonical: string; patterns: RegExp[] }> = [
  { canonical: 'filter coffee', patterns: [/\bfilter\s+coffee\b|\bkaapi\b|\bkapi\b/i, /ஃபில்டர்\s*காபி/] },
  { canonical: 'coffee', patterns: [/\bcoffee\b/i, /காபி/] },
  { canonical: 'ginger tea', patterns: [/\bginger\s+tea\b|\binji\s+tea\b/i] },
  { canonical: 'lemon tea', patterns: [/\blemon\s+tea\b/i] },
  { canonical: 'tea', patterns: [/\btea\b|\bchai\b/i, /டீ|தேநீர்/] },
  { canonical: 'milk', patterns: [/\bmilk\b|\bpaal\b/i, /பால்/] },
  { canonical: 'lemon water', patterns: [/\blemon\s+water\b|\blime\s+juice\b/i] },
  { canonical: 'buttermilk', patterns: [/\bbuttermilk\b|\bmoor\b|\bmor\b/i, /மோர்/] },
  { canonical: 'fresh juice', patterns: [/\bfresh\s+juice\b|\bjuice\b/i, /ஜூஸ்/] },
  { canonical: 'health drink', patterns: [/\bhealth\s+drink\b|\bhorlicks\b|\bboost\b/i] },
  { canonical: 'hot chocolate', patterns: [/\bhot\s+chocolate\b/i] },
];

const FAMILY_TERMS: Array<{ canonical: string; patterns: RegExp[] }> = [
  { canonical: 'amma/mother', patterns: [/\bamma\b|\bmother\b|\bmom\b|\bmeena\b/i, /அம்மா/] },
  { canonical: 'appa/father', patterns: [/\bappa\b|\bfather\b|\bdad\b|\bkumar\b/i, /அப்பா/] },
  { canonical: 'arjun/brother', patterns: [/\barjun\b|\bbrother\b|\bthambi\b|\banna\b/i, /தம்பி|அண்ணன்/] },
];

const ACTIVITY_TERMS: Array<{ canonical: string; patterns: RegExp[] }> = [
  { canonical: 'cooking', patterns: [/\bcook(?:ing)?\b|\bprepare\b|\bseiren\b|\bsamaik/i] },
  { canonical: 'reading books', patterns: [/\bread(?:ing)?\b|\bbook\b|\bnovel\b/i] },
  { canonical: 'listening to music', patterns: [/\blisten(?:ing)?\b|\bplaylist\b|\bpaatu\b|\bsongs?\b|\bmusic\b/i] },
  { canonical: 'studying', patterns: [/\bstudy(?:ing)?\b|\bpadikk/i] },
  { canonical: 'working', patterns: [/\bwork(?:ing)?\b|\boffice\b|\bmeeting\b/i] },
  { canonical: 'watching movies', patterns: [/\bmovie\b|\bfilm\b|\bwatch(?:ing)?\b|\bseries\b/i] },
  { canonical: 'gardening', patterns: [/\bgarden(?:ing)?\b|\bplants?\b|\bchedi\b/i] },
  { canonical: 'photography', patterns: [/\bphoto(?:graphy|s)?\b|\bcamera\b|\bsunset\s+click\b/i] },
  { canonical: 'shopping', patterns: [/\bshop(?:ping)?\b|\bbuy(?:ing)?\b|\bmarket\b/i] },
  { canonical: 'writing poetry', patterns: [/\bpoet(?:ry)?\b|\bpoem\b|\bkavithai\b/i] },
  { canonical: 'relaxing', patterns: [/\brelax(?:ing)?\b|\bchill(?:ing)?\b|\brest\b|\bveranda\b|\bterrace\b/i] },
];

const NICKNAME_TERMS: Array<{ canonical: string; patterns: RegExp[] }> = [
  { canonical: 'da', patterns: [/\bda\b/i, /டா/] },
  { canonical: 'di', patterns: [/\bdi\b/i, /டி/] },
  { canonical: 'chellam', patterns: [/\bchellam\b/i, /செல்லம்/] },
  { canonical: 'kutty', patterns: [/\bkutty\b/i, /குட்டி/] },
  { canonical: 'thangam', patterns: [/\bthangam\b/i, /தங்கம்/] },
  { canonical: 'uyire', patterns: [/\buyire\b/i, /உயிரே/] },
  { canonical: 'kanna', patterns: [/\bkanna\b/i, /கண்ணா/] },
  { canonical: 'mama', patterns: [/\bmama\b/i, /மாமா/] },
  { canonical: 'purusha', patterns: [/\bpurusha\b/i, /புருஷா|புருஷன்/] },
  { canonical: 'en mayakkame', patterns: [/\ben\s*mayak+ame\b/i, /என்\s*மயக்கமே/] },
  { canonical: 'en kaadhale', patterns: [/\ben\s*kaa?dhale\b/i, /என்\s*காதலே/] },
  { canonical: 'en idhayame', patterns: [/\ben\s*idhayame\b/i, /என்\s*இதயமே/] },
  { canonical: 'en ragasiyame', patterns: [/\ben\s*ragasiyame\b/i, /என்\s*ரகசியமே/] },
];

const EMOJI_REGEX = /\p{Extended_Pictographic}/gu;

/**
 * Classifies the exact local clock time into one of 10 conversational time periods.
 */
export function getTimeOfDayProfile(timezone: string): TimeOfDayProfile {
  let safeTz = 'Asia/Kolkata';
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });
    safeTz = timezone;
  } catch {
    safeTz = 'Asia/Kolkata';
  }
  const now = new Date();
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: safeTz, weekday: 'long' }).format(now);
  const localDate = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(now);
  const localTime = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(now);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
  const hour24 = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const totalMin = hour24 * 60 + minute;

  let period: TimeOfDayPeriod;
  let label: string;
  let guidance: string;

  if (totalMin >= 5 * 60 && totalMin < 7 * 60 + 30) {
    period = 'early_morning';
    label = 'Early morning';
    guidance = 'Fresh early morning vibe. Light, calm energy. Mention waking up/stretching/fresh air only if it fits naturally.';
  } else if (totalMin >= 7 * 60 + 30 && totalMin < 9 * 60 + 30) {
    period = 'breakfast_time';
    label = 'Breakfast time';
    guidance = 'Morning/breakfast hours. If food comes up naturally, pick varied options (idli, dosa, pongal, poori, upma, appam, idiyappam, bread, chapati). Never force breakfast talk into unrelated chats.';
  } else if (totalMin >= 9 * 60 + 30 && totalMin < 12 * 60) {
    period = 'mid_morning';
    label = 'Mid-morning';
    guidance = 'Active mid-morning work/study hours. Keep tone upbeat, focused, and supportive.';
  } else if (totalMin >= 12 * 60 && totalMin < 14 * 60 + 30) {
    period = 'lunch_time';
    label = 'Lunch time';
    guidance = 'Lunch window. If food comes up naturally, vary options (rice, sambar, rasam, curd rice, lemon rice, vegetable meals, biryani, chicken curry). Do not force food if talking about something else.';
  } else if (totalMin >= 14 * 60 + 30 && totalMin < 16 * 60) {
    period = 'afternoon';
    label = 'Afternoon';
    guidance = 'Relaxed afternoon pace. Work/study slumps, quick breaks, music, or casual chats feel natural.';
  } else if (totalMin >= 16 * 60 && totalMin < 17 * 60 + 45) {
    period = 'tea_break';
    label = 'Tea break';
    guidance = 'Late-afternoon break window. If the user brings up breaks/snacks, vary naturally (samosa, bajji, bonda, vadai, biscuits, sundal, fruits, bread omelette, tea, ginger tea, lemon tea, coffee, milk).';
  } else if (totalMin >= 17 * 60 + 45 && totalMin < 19 * 60 + 30) {
    period = 'evening';
    label = 'Evening';
    guidance = 'Evening unwind hours. Good for sunset chats, winding down work, hobbies, walks, or catching up.';
  } else if (totalMin >= 19 * 60 + 30 && totalMin < 21 * 60 + 30) {
    period = 'dinner_time';
    label = 'Dinner time';
    guidance = 'Dinner hours. If food comes up naturally, vary options (chapati, dosa, idli, parotta, noodles, vegetable rice, soup). Never assume or spam food mentions.';
  } else if (totalMin >= 21 * 60 + 30 && totalMin < 23 * 60 + 15) {
    period = 'late_night';
    label = 'Late night';
    guidance = 'Cozy late-night vibe. Calm, tender, relaxed pacing. Movies, music, talking about the day, or winding down fit naturally.';
  } else {
    period = 'bedtime';
    label = 'Bedtime / Very late night';
    guidance = 'Quiet bedtime hours (midnight to early dawn). Soft, gentle, sleepy warmth. Never suggest heavy meals or morning coffee.';
  }

  return {
    period,
    label,
    hour24,
    minute,
    weekday,
    localDate,
    localTime,
    timezone: safeTz,
    guidance,
  };
}

/**
 * Dynamic food & weather awareness instructions (no hardcoded single-item fixation).
 */
export function buildFoodAndWeatherAwarenessBlock(params: {
  timeProfile: TimeOfDayProfile;
  weather?: CompanionWeatherSnapshot | null;
}): string {
  const { timeProfile, weather } = params;
  const lines: string[] = [
    'DYNAMIC TIME, FOOD & WEATHER AWARENESS:',
    `- Current time period: ${timeProfile.label} (${timeProfile.localTime}, ${timeProfile.weekday}) — ${timeProfile.guidance}`,
    '- Food variety rule: ONLY mention food or drinks when the user brings it up or it fits the moment naturally. NEVER force food/coffee/snacks into unrelated conversations (like "Busy ah?", "Hi", "Miss you", "Work tension").',
    '- When food IS relevant, pick just 1 or 2 varied items suitable for the time of day:',
    '  • Morning drinks: tea, coffee, milk, lemon water, ginger tea, health drinks (do NOT default to filter coffee every time)',
    '  • Breakfast: idli, dosa, pongal, poori, upma, appam, idiyappam, bread, chapati',
    '  • Lunch: rice, sambar, rasam, curd rice, lemon rice, vegetable meals, biryani, chicken curry',
    '  • Evening snacks: samosa, bajji, bonda, vadai, biscuits, sundal, fruits, bread omelette',
    '  • Dinner: chapati, dosa, idli, parotta, noodles, vegetable rice, soup',
  ];

  if (weather?.ok) {
    const cond = weather.condition.toLowerCase();
    const isRainy =
      /rain|drizzle|shower|storm/.test(cond) ||
      weather.precipitation > 0.2 ||
      (weather.rainProbability !== null && weather.rainProbability >= 55);
    const isHot = weather.temperature >= 32;
    const isCold = weather.temperature <= 20;

    if (isRainy) {
      lines.push(
        `- Weather mood (rainy: ${weather.temperature}°C, ${weather.condition}): When relevant, cozy warm snacks/drinks (tea, ginger tea, bajji, bonda, soup) fit naturally — still vary each turn and don't force it.`
      );
    } else if (isHot) {
      lines.push(
        `- Weather mood (hot: ${weather.temperature}°C, ${weather.condition}): When relevant, refreshing choices (water, buttermilk, lemon water, fresh juice) fit naturally.`
      );
    } else if (isCold) {
      lines.push(
        `- Weather mood (cool/cold: ${weather.temperature}°C, ${weather.condition}): When relevant, warm drinks or soup fit naturally.`
      );
    } else {
      lines.push(
        `- Weather mood (normal: ${weather.temperature}°C, ${weather.condition}): Respond naturally WITHOUT unnecessarily bringing up the weather or climate unless asked.`
      );
    }
  } else {
    lines.push('- Weather unavailable: Never invent or guess current temperature, rain, or climate.');
  }

  lines.push(
    '- Fictional daily routine variety: Across turns, naturally vary activities (cooking, reading books, listening to music, studying, working, watching movies, gardening, photography, shopping, writing poetry, relaxing, spending time with different family members). Do NOT keep repeating the same activity or the same family member (e.g., do not always say "Amma is making coffee"). Keep everything consistent with the current time of day and framed naturally in roleplay without claiming real physical experiences.'
  );

  return lines.join('\n');
}

function collectMatches(
  text: string,
  terms: Array<{ canonical: string; patterns: RegExp[] }>,
  target: Set<string>
): void {
  for (const t of terms) {
    if (t.patterns.some((re) => re.test(text))) {
      target.add(t.canonical);
    }
  }
}

function extractOpeningPhrase(text: string): string | null {
  const cleaned = text
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!cleaned) return null;
  const words = cleaned.split(' ').slice(0, 2);
  return words.length >= 1 ? words.join(' ') : null;
}

function extractEmojis(text: string): string[] {
  const matches = text.match(EMOJI_REGEX);
  return matches ? Array.from(new Set(matches)) : [];
}

/**
 * Analyses the last 20 relevant messages to detect recently repeated foods, drinks,
 * family members, activities, nicknames, opening words, emojis, and question fatigue.
 */
export function analyzeConversationRepetition(
  recentMessages: Array<{ role: string; content: string }>,
  userPrompt: string
): RepetitionReport {
  const window = recentMessages.slice(-20);
  const assistantOnly = window.filter((m) => m.role === 'assistant' && m.content.trim());

  const foods = new Set<string>();
  const drinks = new Set<string>();
  const family = new Set<string>();
  const activities = new Set<string>();
  const nicknames = new Set<string>();
  const openers: string[] = [];
  const emojis = new Set<string>();

  for (const m of assistantOnly) {
    collectMatches(m.content, FOOD_TERMS, foods);
    collectMatches(m.content, DRINK_TERMS, drinks);
    collectMatches(m.content, FAMILY_TERMS, family);
    collectMatches(m.content, ACTIVITY_TERMS, activities);
    collectMatches(m.content, NICKNAME_TERMS, nicknames);
    const op = extractOpeningPhrase(m.content);
    if (op && !openers.includes(op)) openers.push(op);
    for (const em of extractEmojis(m.content)) emojis.add(em);
  }

  // Also check what foods/drinks the user explicitly requested right now so we allow natural follow-ups
  const explicit = new Set<string>();
  collectMatches(userPrompt, FOOD_TERMS, explicit);
  collectMatches(userPrompt, DRINK_TERMS, explicit);
  collectMatches(userPrompt, FAMILY_TERMS, explicit);
  collectMatches(userPrompt, ACTIVITY_TERMS, explicit);

  const lastTwo = assistantOnly.slice(-2);
  const lastTwoEndedWithQuestion =
    lastTwo.length > 0 && lastTwo.every((m) => /\?\s*[\p{Extended_Pictographic}\s]*$/u.test(m.content.trim()));

  return {
    analyzedCount: window.length,
    recentFoods: Array.from(foods),
    recentDrinks: Array.from(drinks),
    recentFamily: Array.from(family),
    recentActivities: Array.from(activities),
    recentNicknames: Array.from(nicknames),
    recentOpeners: openers.slice(-6),
    recentEmojis: Array.from(emojis).slice(-8),
    recentAssistantLines: assistantOnly.slice(-8).map((m) => m.content.trim().slice(0, 180)),
    lastTwoEndedWithQuestion,
    userExplicitlyAskedTopic: explicit,
  };
}

/**
 * Formats a concise, actionable anti-repetition directive injected into BOTH
 * text chat (orchestrator) and live voice chat (voice-live).
 */
export type CompanionTurnIntent =
  | 'quiet_boundary'
  | 'mature_health_education'
  | 'media_request'
  | 'emotional_support'
  | 'everyday_question'
  | 'humor_playful'
  | 'romantic_expression'
  | 'affection_request'
  | 'casual_chat';

export interface CompanionIntentAnalysis {
  intent: CompanionTurnIntent;
  normalizedText: string;
  shouldForceRomance: boolean;
  isCasualShort: boolean;
  wantsDetailed: boolean;
  mentionsSleepOrTired: boolean;
  label: string;
}

/**
 * Normalizes common Tamil/Tanglish spelling mistakes, informal abbreviations,
 * and regional texting slang into clearer tokens for intent classification.
 */
export function normalizeInformalTanglish(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/([a-z])\1{2,}/g, '$1$1')
    .replace(/\b(?:u|yu)\b/g, 'you')
    .replace(/\bur\b/g, 'your')
    .replace(/\br\b/g, 'are')
    .replace(/\b(?:phto|foto|photto|phtos|pik|piks|pikz|picz)\b/g, 'pic')
    .replace(/\b(?:vidio|vidoe|vdo|vedio)\b/g, 'video')
    .replace(/\bgiff\b/g, 'gif')
    .replace(/\b(?:anup+u?|anupunga|snd|sendu)\b/g, 'anupu')
    .replace(/\b(?:venm|vennum|veanum)\b/g, 'venum')
    .replace(/\b(?:enaku|enakuu|enaku+|enkau)\b/g, 'enaku')
    .replace(/\b(?:panalama|panlama|pannalama)\b/g, 'panalama')
    .replace(/\b(?:panra|panranga|panriya|pannura)\b/g, 'panra')
    .replace(/\b(?:konjanm|konjanum|konjnum)\b/g, 'konjanum')
    .replace(/\b(?:pesatha|pesaatha|pesadhe|pesadha)\b/g, 'pesatha')
    .replace(/\b(?:vendaam|vendam|venam)\b/g, 'vendam')
    .replace(/\b(?:saptiya|saaptiya|saptia|saaptia)\b/g, 'saaptiya')
    .replace(/\b(?:dula|dul|dull)\b/g, 'dull')
    .replace(/\b(?:romanc|romanse|romanctic)\b/g, 'romance')
    .replace(/\b(?:intercors|intercource|intercurse)\b/g, 'intercourse')
    .replace(/\b(?:kss|kis|muthm|mutham+|um+a+h*|mua+h+|mwa+h+)\b/g, 'kiss')
    .replace(/\b(?:hugu|kattipidi|katti\s*pudi|katti\s*pidi)\b/g, 'hug')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Classifies the user's latest message so the AI answers directly, matches tone,
 * and NEVER forces romance into quiet, emotional, educational, or everyday questions.
 */
export function classifyCompanionIntent(userMessage: string): CompanionIntentAnalysis {
  const raw = (userMessage || '').trim();
  const norm = normalizeInformalTanglish(raw);
  const mentionsSleepOrTired =
    /\b(sleep|sleeping|sleepy|thoong|thookam|tired|exhausted|rest|nap|bedtime|good\s*night|gn)\b|தூக்க|தூங்க|சோர்வு/i.test(
      norm
    );
  const wantsDetailed =
    /\b(detail(?:ed|s)?|explain|long\s+(?:reply|message|story|letter)|full\s+(?:story|explanation|guide)|story\s+sollu|detail\s*ah|vilakkam|virivaa|kavi(?:th|dh)ai|poem|poetry|love\s+letter|tips?|guide|advice|doubt|how\s+does|why\s+does|what\s+is)\b|(விரிவா|விளக்கம்|கதை\s*சொல்லு|கவிதை|கடிதம்|விவரமா|சந்தேகம்|டிப்ஸ்|ஆலோசனை)/i.test(
      raw
    );

  // 1. Quiet / Stop talking boundary (ignore clearly playful teasing like "Loosu mari pesatha lol")
  const isPlayfulTease = /\b(loosu|lol|lmao|haha|hehe|joke|comedy|kindal)\b/i.test(norm);
  if (
    !isPlayfulTease &&
    /\b(pesatha|pesathinga|pesa\s+vendam|don'?t\s+talk|stop\s+talking|leave\s+me\s+alone|amaidhiya\s+iru|silent\s+ah\s+iru|quiet\s+ah\s+iru|shut\s+up|talk\s+later|don'?t\s+disturb)\b|பேசாத|பேச\s*வேண்டாம்|அமைதியா\s*இரு|தனியா\s*விடு/i.test(
      norm
    )
  ) {
    return {
      intent: 'quiet_boundary',
      normalizedText: norm,
      shouldForceRomance: false,
      isCasualShort: true,
      wantsDetailed: false,
      mentionsSleepOrTired,
      label: 'Quiet / Space request',
    };
  }

  // 2. Mature health / intimacy education (before romantic actions!)
  if (
    /\b(intercourse|intimacy|foreplay|sex\s+(?:tips?|education|doubt|safe|pain|health|pathi)|pathi\s+pesalama|contraception|condom|pregnancy|safe\s+sex|first\s*night\s+(?:doubt|tips?|advice)|periods?|menstrua\w*|ovulation|std|sti|fertility|reproductive|intimacy\s+doubt|bedroom\s+tips?)\b|உடலுறவு\s*(?:பற்றி|சந்தேகம்|பாதுகாப்)|கர்ப்பம்|மாதவிடாய்/i.test(
      norm
    )
  ) {
    return {
      intent: 'mature_health_education',
      normalizedText: norm,
      shouldForceRomance: false,
      isCasualShort: !wantsDetailed,
      wantsDetailed: wantsDetailed || /\b(tips?|doubt|explain|guide|how|why)\b/i.test(norm),
      mentionsSleepOrTired,
      label: 'Mature health & relationship discussion',
    };
  }

  // 3. Explicit photo / GIF / video / voice request
  if (
    (/\b(pic|photo|image|selfie|video|gif|dp|voice\s*(?:note|msg|message)|audio)\b|போட்டோ|படம்|செல்பி|வீடியோ|ஜிப்|வாய்ஸ்/i.test(
      norm
    ) &&
      /\b(anupu|venum|send|show|share|kudu|kaatu|kaattu|give|podu|pls|please|oru|un|your)\b|அனுப்பு|வேணும்|காட்டு|குடு/i.test(
        norm
      )) ||
    /^(pic|photo|selfie|video|gif)$/i.test(norm)
  ) {
    return {
      intent: 'media_request',
      normalizedText: norm,
      shouldForceRomance: false,
      isCasualShort: true,
      wantsDetailed: false,
      mentionsSleepOrTired,
      label: 'Media request',
    };
  }

  // 4. Emotional support / sadness / stress / dull mood
  if (
    /\b(dull|sad|lonely|alone|depressed|stress(?:ed)?|tension|tired|headache|cry(?:ing)?|hurt|upset|mood\s*(?:illa|off|out|bad)|sogam\w*|kavalai\w*|kastam\w*|bore|boring|exhausted|rough\s+day|bad\s+day|feel(?:ing)?\s+(?:low|bad|down|sick)|not\s+feeling\s+well|sick|fever|worried|scared|anxious|angry|kovam|frustrat\w*|valikudhu)\b|சோகம்|சோகமா|கவலை|கவலையா|கஷ்டம்|கஷ்டமா|கோபம்|வலி|காய்ச்சல்|தனிமை|மூட்\s*இல்ல|சலிப்பு/i.test(
      norm
    ) &&
    !/\b(kiss|hug|romance|love\s+you|make\s+love)\b/i.test(norm)
  ) {
    return {
      intent: 'emotional_support',
      normalizedText: norm,
      shouldForceRomance: false,
      isCasualShort: !wantsDetailed,
      wantsDetailed,
      mentionsSleepOrTired,
      label: 'Emotional / comfort moment',
    };
  }

  // 5. Affection request (cuddle, hold, konjanum, hug, kiss)
  if (
    /\b(konjanum|konju|cuddle|snuggle|hug|kiss|pakkathula\s+vaa|hold\s+me|near\s+me|katti\s*pidi|lap\s+la|cheeks?)\b|கொஞ்ச|கட்டி\s*பிடி|முத்தம்|பக்கத்துல/i.test(
      norm
    )
  ) {
    return {
      intent: 'affection_request',
      normalizedText: norm,
      shouldForceRomance: true,
      isCasualShort: true,
      wantsDetailed: false,
      mentionsSleepOrTired,
      label: 'Affection request',
    };
  }

  // 6. Romantic expression / flirting / love
  if (
    /\b(love\s+(?:you|u)|i\s+love|miss\s+(?:you|u|panren)|kaadhal|kadhal|romance|romantic|panalama|flirt|wife|husband|pondatti|purusha|marry|married|wedding|kalyanam|date\s*night|honeymoon|anniversary|first\s*night|make\s+love|sleep\s+with|bed\s*la|onnu\s+ser|aasai|aasa|uyire|chellam|en\s+idhayam|en\s+nenjula|azhagu|azhaga|beautiful|gorgeous|handsome|cute\s+ah|hot\s+ah|sexy)\b|காதல்|லவ்\s*யூ|ரொமான்ஸ்|திருமணம்|கல்யாணம்|புருஷன்|பொண்டாட்டி|உயிரே|அழகு|அழகா|மிஸ்/i.test(
      norm
    )
  ) {
    return {
      intent: 'romantic_expression',
      normalizedText: norm,
      shouldForceRomance: true,
      isCasualShort: !wantsDetailed,
      wantsDetailed,
      mentionsSleepOrTired,
      label: 'Romantic expression',
    };
  }

  // 7. Everyday factual questions (activity, outfit, kids, family, food, work, time, weather, location)
  if (
    /\b(enna\s+(?:panra|seira|dress|outfit|sapadu|saapadu|special|time|weather|news|plan|vishayam)|enga\s+(?:iruka|irukka|pona|poga|kids?|paapa|amma|appa|family)|kids?\s+enga|school|college|homework|work|office|veetla|family|amma|appa|brother|sister|saaptiya|saptingala|breakfast|lunch|dinner|what\s+are\s+you\s+doing|what\s+are\s+you\s+wearing|where\s+are\s+(?:you|the\s+kids)|how\s+is|who\s+is|epdi\s+iruka|eppadi\s+irukka|eppo\s+varuva|weather|rain|mazhai|cook(?:ing)?|samayal|saree|kurti)\b|என்ன\s*(?:பண்ற|செய்ற|டிரஸ்|சாப்பாடு|விஷயம்|நேரம்)|எங்க\s*இருக்க|குழந்தை|ஸ்கூல்|வீட்டுல|சாப்பிட்டியா|சமையல்|புடவை/i.test(
      norm
    ) ||
    raw.endsWith('?')
  ) {
    return {
      intent: 'everyday_question',
      normalizedText: norm,
      shouldForceRomance: false,
      isCasualShort: !wantsDetailed,
      wantsDetailed,
      mentionsSleepOrTired,
      label: 'Everyday question',
    };
  }

  // 8. Humor / playful chat
  if (
    /\b(joke|comedy|funny|haha|hehe|lol|lmao|siripu|sirippu|kindal|fun\s+pannu|mock)\b|ஜோக்|காமெடி|சிரிப்பு/i.test(
      norm
    )
  ) {
    return {
      intent: 'humor_playful',
      normalizedText: norm,
      shouldForceRomance: false,
      isCasualShort: true,
      wantsDetailed: false,
      mentionsSleepOrTired,
      label: 'Playful / humor chat',
    };
  }

  return {
    intent: 'casual_chat',
    normalizedText: norm,
    shouldForceRomance: false,
    isCasualShort: !wantsDetailed,
    wantsDetailed,
    mentionsSleepOrTired,
    label: 'Casual conversation',
  };
}

export function buildAntiRepetitionPromptBlock(
  report: RepetitionReport,
  options?: { romanticActionMode?: boolean; effectiveLang?: 'ta' | 'tanglish' | 'en'; allowRomance?: boolean }
): string {
  const avoidFoods = report.recentFoods.filter((t) => !report.userExplicitlyAskedTopic.has(t));
  const avoidDrinks = report.recentDrinks.filter((t) => !report.userExplicitlyAskedTopic.has(t));
  const avoidFamily = report.recentFamily.filter((t) => !report.userExplicitlyAskedTopic.has(t));
  const avoidActivities = report.recentActivities.filter((t) => !report.userExplicitlyAskedTopic.has(t));
  const langLabel =
    options?.effectiveLang === 'en'
      ? 'English'
      : options?.effectiveLang === 'ta'
        ? 'Tamil'
        : 'Tanglish';

  const lines: string[] = [
    'NATURAL VARIATION & ANTI-REPETITION RULES (ENGINE 7.0):',
    `- Write a fresh, natural ${langLabel} reply (3–25 words casual) — never repeat identical lines, openers, or templates.`,
    '- NEVER invent tiredness, sleepiness, headache, or postponement excuses ("tired ah irukken", "thookam varudhu", "later", "tomorrow") to dodge a question or affectionate request.',
    '- NEVER default to filter coffee, Amma making coffee, biryani, or any single favorite food.',
    options?.allowRomance === false
      ? '- Keep tone natural, respectful, and matched to the user’s topic — do NOT force romantic nicknames or flirt emojis here.'
      : options?.romanticActionMode
        ? '- Use 1–2 natural emojis (prefer 😘 💋 ❤️ 🫂 🥰) — avoid repeating the exact same emoji combo every turn.'
        : '- Use 0–1 natural emoji matching the mood — avoid repeating the same emoji every turn.',
  ];

  if (avoidDrinks.length > 0) {
    lines.push(`- Recently mentioned drinks (DO NOT repeat unless user asked): ${avoidDrinks.join(', ')}.`);
  }
  if (avoidFoods.length > 0) {
    lines.push(`- Recently mentioned foods (DO NOT repeat unless user asked): ${avoidFoods.join(', ')}.`);
  }
  if (avoidFamily.length > 0) {
    lines.push(`- Recently mentioned family members (DO NOT bring up again unless user asked): ${avoidFamily.join(', ')}.`);
  }
  if (avoidActivities.length > 0) {
    lines.push(`- Recently used fictional activities (pick something different if relevant): ${avoidActivities.join(', ')}.`);
  }
  if (report.recentOpeners.length > 0) {
    lines.push(`- Avoid starting with these recently used openings: ${report.recentOpeners.map((o) => `"${o}"`).join(', ')}.`);
  }
  if (report.recentEmojis.length > 0) {
    lines.push(`- Avoid reusing these recent emojis: ${report.recentEmojis.join(' ')}.`);
  }
  if (report.lastTwoEndedWithQuestion) {
    lines.push('- Your last replies ended with questions — END this reply as a clear natural statement with NO question mark.');
  } else {
    lines.push('- Do NOT end every reply with a question; answer directly first.');
  }

  return lines.join('\n');
}

function tokenizeNormalized(text: string): Set<string> {
  const stop = new Set([
    'a', 'an', 'the', 'is', 'am', 'are', 'to', 'of', 'in', 'on', 'for', 'and', 'or', 'i', 'you', 'me', 'my',
    'da', 'di', 'ah', 'la', 'le', 'nu', 'na', 'va', 'po', 'en', 'un', 'nee', 'naan',
  ]);
  const tokens = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stop.has(w));
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const tok of a) {
    if (b.has(tok)) inter++;
  }
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

/**
 * Checks whether a freshly generated companion reply is excessively repetitive
 * compared against the last 20 turns (allowing intentional repeats when the user asks).
 */
export function isResponseRepetitive(
  candidate: string,
  report: RepetitionReport
): { repetitive: boolean; reasons: string[] } {
  const trimmed = candidate.trim();
  if (!trimmed || report.recentAssistantLines.length === 0) {
    return { repetitive: false, reasons: [] };
  }

  const reasons: string[] = [];
  const lowerCand = trimmed.toLowerCase();
  const candTokens = tokenizeNormalized(trimmed);

  // 1. Exact or near-exact semantic similarity against recent 8 assistant replies
  for (const prev of report.recentAssistantLines) {
    const lowerPrev = prev.toLowerCase();
    if (lowerCand === lowerPrev) {
      reasons.push('exact duplicate of a recent message');
      break;
    }
    const sim = jaccardSimilarity(candTokens, tokenizeNormalized(prev));
    if (sim >= 0.62 && candTokens.size >= 4) {
      reasons.push('too similar in wording to a recent reply');
      break;
    }
  }

  // 2. Repeated drinks / foods not explicitly asked by the user
  const candDrinks = new Set<string>();
  const candFoods = new Set<string>();
  const candFamily = new Set<string>();
  collectMatches(trimmed, DRINK_TERMS, candDrinks);
  collectMatches(trimmed, FOOD_TERMS, candFoods);
  collectMatches(trimmed, FAMILY_TERMS, candFamily);

  for (const d of candDrinks) {
    if (report.recentDrinks.includes(d) && !report.userExplicitlyAskedTopic.has(d)) {
      reasons.push(`repeated drink "${d}"`);
    }
  }
  for (const f of candFoods) {
    if (report.recentFoods.includes(f) && !report.userExplicitlyAskedTopic.has(f)) {
      reasons.push(`repeated food "${f}"`);
    }
  }
  for (const fm of candFamily) {
    if (report.recentFamily.includes(fm) && !report.userExplicitlyAskedTopic.has(fm)) {
      reasons.push(`repeated family mention "${fm}"`);
    }
  }

  // 3. Repeated 2-word opening phrase
  const opener = extractOpeningPhrase(trimmed);
  if (opener && opener.split(' ').length >= 2 && report.recentOpeners.slice(-3).includes(opener)) {
    reasons.push(`repeated opening phrase "${opener}"`);
  }

  // 4. Question streak fatigue (only flag if user's recent 2 assistant replies already ended with ?)
  if (report.lastTwoEndedWithQuestion && /\?\s*[\p{Extended_Pictographic}\s]*$/u.test(trimmed)) {
    reasons.push('ended with a question three turns in a row');
  }

  // 5. Reject italic action narration (*...*) in Engine 7.0 mode
  if (/\*[^*\n]{3,}\*/.test(trimmed)) {
    reasons.push('contained forbidden italic action narration (*...*)');
  }

  return { repetitive: reasons.length > 0, reasons };
}

const AVOIDANT_EXCUSE_RE =
  /\b(romba\s+tired|so\s+tired|too\s+tired|tired\s+ah\s+irukk?en|i'?m\s+tired|thookam\s+varudhu|(?:so|too|very|feeling|i'?m)\s+sleepy|go\s+to\s+sleep\s+now|let'?s\s+sleep\s+now|maybe\s+tomorrow|tomorrow\s+(?:morning|night|pesalam)|naalaik+u\s+(?:pesalam|pa+kalam|pakalam)|later\s+pesalam|talk\s+later|apram\s+pesalam|first\s+let'?s\s+settle|wait\s+until\s+we\s+settle|konjam\s+time\s+kudu|not\s+in\s+the\s+mood\s+right\s+now)\b|ரொம்ப\s*டயர்ட்|தூக்கம்\s*வருது|நாளைக்கு\s*(?:பேசலாம்|பாக்கலாம்|பார்க்கலாம்)|அப்புறம்\s*பேசலாம்/i;

const FALSE_MEDIA_CLAIM_RE =
  /\b(anup+irukk?en|anup+inen|sent\s+(?:you\s+)?(?:a|the|my)\s+(?:photo|pic|image|video|gif|selfie)|here\s+is\s+my\s+(?:photo|pic|image|video|gif|selfie)|attached\s+(?:a|the|my)\s+(?:photo|pic|video|gif)|indha\s+(?:da\s+|di\s+|chellam\s+)?(?:photo|pic|video|gif|paaru)|idho\s+(?:da\s+|di\s+|chellam\s+)?(?:photo|pic|video|gif|paaru))\b|(போட்டோ|படம்|வீடியோ|ஜிப்)\s*(அனுப்பிருக்கேன்|அனுப்பிட்டேன்|அனுப்பினேன்)/i;

/**
 * Engine 7.0 response validator: checks repetition, narration leaks,
 * tiredness/sleeping/postponement excuses, false media delivery claims,
 * excessive casual length, and incomplete fragments BEFORE showing the reply.
 */
export function validateCompanionResponse(params: {
  candidate: string;
  userMessage: string;
  intentAnalysis: CompanionIntentAnalysis;
  repReport: RepetitionReport | null;
  hasActualAttachment: boolean;
  allowLong: boolean;
}): { valid: boolean; issues: string[] } {
  const trimmed = (params.candidate || '').trim();
  const issues: string[] = [];

  if (!trimmed || trimmed.length < 2) {
    return { valid: false, issues: ['empty response'] };
  }

  // 1. Check repetition if history report is available
  if (params.repReport) {
    const rep = isResponseRepetitive(trimmed, params.repReport);
    if (rep.repetitive) issues.push(...rep.reasons);
  }

  // 2. Reject italic narration or bracketed stage directions
  if (/\*[^*\n]{3,}\*/.test(trimmed) || /\[(?:smiles?|laughs?|hugs?|kisses?|blushes?|leans?)[^\]]*\]/i.test(trimmed)) {
    issues.push('contained action narration instead of natural dialogue');
  }

  // 3. Reject tiredness/sleep/postponement excuses unless user asked about sleep/tiredness or asked for space
  if (
    !params.intentAnalysis.mentionsSleepOrTired &&
    params.intentAnalysis.intent !== 'quiet_boundary' &&
    params.intentAnalysis.intent !== 'emotional_support' &&
    AVOIDANT_EXCUSE_RE.test(trimmed)
  ) {
    issues.push('used an avoidant tiredness/sleeping/postponement excuse');
  }

  // 4. Reject false media delivery claims when NO attachment was actually delivered
  if (!params.hasActualAttachment && FALSE_MEDIA_CLAIM_RE.test(trimmed)) {
    issues.push('claimed a photo/GIF/video was sent when no attachment exists');
  }

  // 5. Reject clearly truncated/incomplete endings
  if (/[,:;—–-]\s*$/.test(trimmed) || (/\.\.\.\s*$/.test(trimmed) && trimmed.split(/\s+/).length >= 8)) {
    issues.push('appeared incomplete or cut off mid-sentence');
  }

  // 6. Reject rambling casual replies (>30 words when not requested)
  if (!params.allowLong) {
    const words = trimmed.split(/\s+/).filter(Boolean).length;
    if (words > 30) {
      issues.push(`too long for casual chat (${words} words; target 3-25 words)`);
    }
  }

  return { valid: issues.length === 0, issues };
}
