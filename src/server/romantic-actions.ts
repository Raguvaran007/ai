/**
 * Romantic Action & Media Tag Engine for Vektor AI Companion.
 *
 * - Understands Tamil, Tanglish, and English romantic action requests (including typos & short phrases).
 * - Assigns and extracts canonical media tags for Gallery-first matching (zero schema migration required).
 * - Prioritizes animated GIFs / videos for action-based moments while preserving mutual consent,
 *   non-explicit adult romance, child separation, and saved relationship state (e.g., married).
 */

export const CANONICAL_MEDIA_TAGS = [
  'kiss',
  'flying_kiss',
  'hug',
  'smile',
  'wink',
  'blush',
  'cuddle',
  'dance',
  'romance',
  'goodnight',
  'goodmorning',
  'hold_hands',
  'tease',
  'saree',
  'kurti',
  'lehenga',
  'casual',
  'marriage',
  'wedding',
  'honeymoon',
  'selfie',
  'family',
  'home',
  'nature',
  'glamour',
  'birthday',
  'festival',
  'video',
  'gif',
] as const;

export type CanonicalMediaTag = (typeof CANONICAL_MEDIA_TAGS)[number];

export type RomanticActionType =
  | 'flying_kiss'
  | 'kiss'
  | 'passionate_kiss'
  | 'hug'
  | 'cuddle'
  | 'hold_hands'
  | 'dance'
  | 'tease'
  | 'wink'
  | 'blush'
  | 'smile'
  | 'goodnight'
  | 'private_moment'
  | 'sexual_intimacy'
  | 'affection';

export interface RomanticActionSpec {
  actionType: RomanticActionType;
  label: string;
  preferredTags: string[];
  preferAnimated: boolean;
  explicitMediaRequested: boolean;
  isAdultIntimacy?: boolean;
  usesFadeToBlack?: boolean;
  suggestedEmojis: string[];
  actionBeatGuide: string;
}

/**
 * Detects if the user's message places children, parents, or family members inside the current moment,
 * ensuring adult intimacy stays completely separate from children's and family activities.
 */
export function detectChildrenOrFamilyInMessage(text: string): boolean {
  const raw = text.trim();
  if (!raw) return false;
  return /\b(kids?|child(?:ren)?|baby|son|daughter|school|homework|papa|paapa|kuzhandhai|amma|appa|mother|father|parents|family|brother|sister|thambi|akka|thangachi|paati|thatha|in\s+front\s+of)\b|குழந்தை|குடும்பம்|அம்மா|அப்பா|பாப்பா/i.test(
    raw
  );
}

const TAG_SYNONYM_RULES: Array<[RegExp, string[]]> = [
  [/\b(flying[_\s-]*kiss|fly[_\s-]*kiss|blow[_\s-]*kiss|air[_\s-]*kiss|flying[_\s-]*mutham)\b|பறக்கும்\s*முத்தம்/i, ['flying_kiss', 'kiss', 'romance']],
  [/\b(kiss|kisses|kissed|kissing|kissu|mutham|muah|mwah|smooch|peck)\b|முத்தம்/i, ['kiss', 'romance']],
  [/\b(hug|hugs|hugged|hugging|hugu|katti[_\s-]*pidi|kattipidi|katti[_\s-]*pudi|embrace)\b|அணைப்பு|கட்டி\s*பிடி/i, ['hug', 'romance']],
  [/\b(cuddle|cuddles|cuddling|snuggle|cozy[_\s-]*couple|pakkathula)\b|பக்கத்துல/i, ['cuddle', 'hug', 'romance']],
  [/\b(hold[_\s-]*hands?|kai[_\s-]*pidi|kaipidi|kai[_\s-]*korthu|hand[_\s-]*in[_\s-]*hand)\b|கை\s*பிடி/i, ['hold_hands', 'romance']],
  [/\b(dance|dancing|slow[_\s-]*dance|waltz|couple[_\s-]*dance)\b|டான்ஸ்|நடனம்/i, ['dance', 'romance']],
  [/\b(wink|winking|winks|kannu[_\s-]*adi|kannadi)\b|கண்\s*அடி/i, ['wink', 'smile']],
  [/\b(blush|blushing|blushed|shy|vetkam|vekkam)\b|வெட்கம்/i, ['blush', 'smile']],
  [/\b(smile|smiling|smiles|happy[_\s-]*face|sirippu|grin|cute)\b|சிரிப்பு|சிரி/i, ['smile']],
  [/\b(good[_\s-]*night|goodnight|\bgn\b|bedtime|night[_\s-]*kiss|iravu|sleep[_\s-]*tight)\b|இரவு/i, ['goodnight']],
  [/\b(good[_\s-]*morning|goodmorning|\bgm\b|kaalai|morning[_\s-]*smile)\b|காலை/i, ['goodmorning']],
  [/\b(tease|teasing|playful|flirt|flirty|naughty|kindal)\b|சீண்டு/i, ['tease', 'wink']],
  [/\b(romantic|romance|love|couple|date|anniversary|valentine|kaadhal|kadhal|affection)\b|காதல்|ரொமான்டிக்/i, ['romance']],
  [/\b(marriage|marraige|marrage|wedding|weding|kalyanam|bridal|bride|thaali|muhurtham|reception|married)\b|திருமணம்|கல்யாணம்/i, ['marriage', 'wedding', 'romance']],
  [/\b(honeymoon|honey[_\s-]*moon)\b/i, ['honeymoon', 'marriage', 'romance']],
  [/\b(saree|sari|silk[_\s-]*saree|pudavai|selai|kanchipuram)\b|புடவை|சேலை/i, ['saree']],
  [/\b(kurti|chudithar|churidar|salwar|anarkali)\b/i, ['kurti']],
  [/\b(lehenga|half[_\s-]*saree|pavadai|dhavani)\b/i, ['lehenga']],
  [/\b(casual|jeans|hoodie|tshirt|t[_\s-]*shirt)\b/i, ['casual']],
  [/\b(selfie|selfi|close[_\s-]*up|portrait|dp)\b|செல்பி/i, ['selfie']],
  [/\b(family|kudumbam|parents|amma|appa|mother|father|brother|sister|thambi|akka|kids?|child)\b|குடும்ப/i, ['family']],
  [/\b(home|house|veedu|garden|kitchen|living[_\s-]*room)\b|வீடு/i, ['home']],
  [/\b(nature|beach|mountain|hills?|rain|mazhai|sunset|sunrise|waterfall|forest|flower|moon|stars|ooty|kodaikanal)\b|இயற்கை/i, ['nature']],
  [/\b(glamour|glam|fashion|party|gown|evening[_\s-]*wear|model)\b/i, ['glamour']],
  [/\b(birthday|bday|cake|celebration)\b|பிறந்தநாள்/i, ['birthday']],
  [/\b(festival|diwali|deepavali|pongal|onam|festive)\b|பண்டிகை/i, ['festival']],
];

function normalizeTagToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_\u0b80-\u0bff]/g, '')
    .slice(0, 32);
}

/**
 * Infers normalized canonical + custom media tags from filename, title, caption,
 * prompt, category, MIME type, and optional manifest tags.
 */
export function inferMediaTags(input: {
  filename?: string;
  title?: string;
  caption?: string;
  prompt?: string | null;
  category?: string;
  mimeType?: string;
  manifestTags?: string[];
}): string[] {
  const tags = new Set<string>();

  if (Array.isArray(input.manifestTags)) {
    for (const t of input.manifestTags) {
      if (typeof t === 'string') {
        const clean = normalizeTagToken(t);
        if (clean.length >= 2) tags.add(clean);
      }
    }
  }

  const haystack = [
    input.filename || '',
    input.title || '',
    input.caption || '',
    input.prompt || '',
    (input.manifestTags || []).join(' '),
  ]
    .join(' ')
    .replace(/[_-]+/g, ' ')
    .toLowerCase();

  for (const [re, mapped] of TAG_SYNONYM_RULES) {
    if (re.test(haystack)) {
      for (const m of mapped) tags.add(m);
    }
  }

  const cat = (input.category || '').toLowerCase();
  if (cat === 'romantic') tags.add('romance');
  else if (cat === 'family_photos') tags.add('family');
  else if (cat === 'nature') tags.add('nature');
  else if (cat === 'glamour') tags.add('glamour');
  else if (cat === 'mature_romantic') tags.add('romance');

  const mime = (input.mimeType || '').toLowerCase();
  if (mime === 'image/gif') tags.add('gif');
  if (mime.startsWith('video/')) tags.add('video');

  return Array.from(tags).slice(0, 18);
}

const PROMPT_TAGS_RE = /\[tags:\s*([^\]]+)\]/i;

/**
 * Embeds tags safely inside the existing `prompt` column (no schema break),
 * while refusing to mutate JSON song metadata payloads.
 */
export function formatPromptWithTags(basePrompt: string | null | undefined, tags: string[]): string | null {
  const trimmed = (basePrompt || '').trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    return trimmed.slice(0, 1500);
  }
  const cleanTags = Array.from(
    new Set(tags.map(normalizeTagToken).filter((t) => t.length >= 2))
  ).slice(0, 18);
  const stripped = trimmed.replace(PROMPT_TAGS_RE, '').trim();
  if (cleanTags.length === 0) return stripped ? stripped.slice(0, 1500) : null;
  const tagMarker = `[tags: ${cleanTags.join(', ')}]`;
  if (!stripped) return tagMarker;
  const maxBase = Math.max(0, 1495 - tagMarker.length);
  return `${stripped.slice(0, maxBase).trim()} ${tagMarker}`.trim().slice(0, 1500);
}

/**
 * Extracts explicit + inferred tags from any stored companion_gallery row
 * (works retroactively on previously imported media too!).
 */
export function extractTagsFromGalleryRow(row: {
  title?: string | null;
  caption?: string | null;
  prompt?: string | null;
  category?: string | null;
  mimeType?: string | null;
  source?: string | null;
}): string[] {
  if (row.source === 'shared_song' || row.source === 'song') return [];
  const explicitTags: string[] = [];
  if (row.prompt) {
    const m = PROMPT_TAGS_RE.exec(row.prompt);
    if (m && m[1]) {
      for (const part of m[1].split(',')) {
        const clean = normalizeTagToken(part);
        if (clean.length >= 2) explicitTags.push(clean);
      }
    }
  }
  return inferMediaTags({
    title: row.title || '',
    caption: row.caption || '',
    prompt: row.prompt || '',
    category: row.category || '',
    mimeType: row.mimeType || '',
    manifestTags: explicitTags,
  });
}

const EXPLICIT_SEND_RE =
  /\b(anup+u|anupunga|sendu?|snd|kaat+u|kattu|show|share|pic|pics|piks|photo|phto|foto|image|gif|giff|video|vidio|vdo|clip|sticker|emoji)\b|அனுப்பு|காட்டு|போட்டோ|படம்|வீடியோ/i;

/**
 * Detects romantic action requests in Tamil, Tanglish, and English
 * (e.g., "kiss pannu", "kiss anuppu", "flying kiss", "hug me", "en pakkathula vaa").
 */
export function detectRomanticAction(text: string): RomanticActionSpec | null {
  const raw = text.trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();

  // Never match explicit pornographic / minor / non-consensual terms here (handled by safety block upstream)
  if (
    /\b(nude|naked|nipple|porn|xxx|nsfw|sex\s+photo|explicit\s+sex|topless|blowjob|hentai|deepfake|csam|loli|shota)\b/i.test(
      lower
    ) ||
    /\b(child|minor|underage|schoolgirl|kid)\b.*\b(sex|nude|erotic|kiss|intimate)\b/i.test(lower)
  ) {
    return null;
  }

  // Never hijack pure coding / technical queries
  if (/\b(html|css|react|python|javascript|sql|code|function|api|bug|error)\b/i.test(lower)) {
    return null;
  }

  const explicitMediaRequested = EXPLICIT_SEND_RE.test(lower);

  // Sexual intimacy requests — direct, indirect, typos, Tamil / Tanglish / English (fade-to-black only!)
  if (
    /\b(s+e+x+|s3x|make\s+love|making\s+love|sleep\s+with\s+me|sleep\s+together|sleep\s+tonight|in\s+bed\s+with\s+me|be\s+intimate|want\s+intimacy|intimate\s+(?:with\s+me|tonight|time|night|moment)|physical\s+(?:intimacy|closeness|love)|first\s*night|firs\s*night|wedding\s*night|honeymoon\s*night|bed\s*(?:la|ku|room)\s*(?:vaa|va|come|polam|poga)?|bedroom\s*(?:la|ku)?|lock\s+(?:the\s+)?door|door\s+lock|lights?\s+off|turn\s+off\s+(?:the\s+)?lights|onnu\s+ser\w*|onna\s+ser\w*|padukkai|udal\s*uravu|uravu\s*(?:venum|kollam|vaikalam|pan\w*)|undress|take\s+off|sex\s*pan\w*|panalama\s*night|romance\s*tonight|want\s+you\s+tonight|need\s+you\s+tonight|want\s+you\s+so\s+bad|desire\s+you|make\s+me\s+yours|yours\s+tonight|take\s+me\s+tonight)\b/i.test(
      lower
    ) ||
    /(முதல்\s*இரவு|உடலுறவு|உறவு\s*(?:வேண்டும்|கொள்ள)|படுக்கை|அறைக்கு\s*வா|கதவை\s*பூட்டு|விளக்கை\s*அணை|உன்னை\s*வேண்டும்|இன்று\s*இரவு\s*ஒன்றாக)/.test(
      raw
    )
  ) {
    return {
      actionType: 'sexual_intimacy',
      label: 'Adult Intimacy (Fade-to-Black)',
      preferredTags: ['romance', 'kiss', 'hug', 'cuddle'],
      preferAnimated: false,
      explicitMediaRequested,
      isAdultIntimacy: true,
      usesFadeToBlack: true,
      suggestedEmojis: ['❤️‍🔥', '💋', '😘', '🙈', '🖤', '🫂'],
      actionBeatGuide:
        'Respond directly, warmly, and emotionally with zero awkward deflection. Build genuine romantic anticipation through eye contact, quiet breath, gentle touch, leaning close, affectionate whispers, and tasteful fade-to-black storytelling (lights dimming, door softly closing, slipping into the quiet night together, or warm contented morning-after closeness). Never write graphic or anatomical descriptions.',
    };
  }

  // Passionate kiss / deep flirting / strong desire (Tamil, Tanglish, English)
  if (
    /\b(passionate\s+kiss|deep\s+kiss|french\s+kiss|lip\s*lock|liplock|neck\s+kiss|forehead\s+to\s+neck|intense\s+kiss|hot\s+kiss|long\s+kiss|slow\s+kiss|wild\s+kiss|passionate|turn\s+me\s+on|in\s+the\s+mood|mood\s*la\s+iruk\w*|aasai|aasa|nerungi\s*vaa|thazhuviko|romba\s+close|closer\s+tonight|touch\s+me|hold\s+me\s+tight\s+tonight)\b/i.test(
      lower
    ) ||
    /(ஆசை|நெருங்கி\s*வா|தழுவ|உதடு\s*முத்தம்|ரொம்ப\s*நெருக்கம்|காதல்\s*இரவு)/.test(raw)
  ) {
    return {
      actionType: 'passionate_kiss',
      label: 'Passionate Affection',
      preferredTags: ['kiss', 'romance', 'hug', 'cuddle'],
      preferAnimated: true,
      explicitMediaRequested,
      isAdultIntimacy: true,
      usesFadeToBlack: false,
      suggestedEmojis: ['❤️‍🔥', '💋', '😘', '🙈', '🖤'],
      actionBeatGuide:
        'Match the heightened romantic energy directly and gracefully — lingering gaze, soft breath, fingers tracing gently, warm embrace, a slow tender passionate kiss, and heartfelt whispered affection. Stay romantic and non-explicit.',
    };
  }

  // Private couple moment / indirect intimacy cues ("alone time", "just us", "thanimai")
  if (
    /\b(private\s+(?:time|moment|night)|alone\s+(?:time|with\s+you|tonight)|just\s+(?:us|the\s+two\s+of\s+us)|thaniyaga|thanimai|namma\s+mattum|naama\s+mattum|romantic\s+night|all\s+night\s+with\s+you|stay\s+close\s+tonight|thookam\s*varla)\b/i.test(
      lower
    ) ||
    /(தனிமை|நாம\s*மட்டும்|தனியாக|தூக்கம்\s*வரல|இரவு\s*முழுவதும்)/.test(raw)
  ) {
    return {
      actionType: 'private_moment',
      label: 'Private Couple Moment',
      preferredTags: ['romance', 'cuddle', 'hug', 'goodnight'],
      preferAnimated: true,
      explicitMediaRequested,
      isAdultIntimacy: true,
      usesFadeToBlack: false,
      suggestedEmojis: ['🖤', '🫂', '😘', '🙈', '❤️‍🔥'],
      actionBeatGuide:
        'Create a deeply intimate, quiet, cozy married-couple atmosphere — shutting out the busy day, soft lighting, unhurried closeness, teasing whispers, gentle affection, and emotional warmth.',
    };
  }

  // Flying kiss (must check before general kiss)
  if (
    /\b(flying\s*k+i+s+|fly\s*k+i+s+|blow\s*(?:me\s*)?(?:a\s*)?kiss|air\s*kiss|flying\s*mutham|parakkum\s*mutham)\b/i.test(lower) ||
    /(பறக்கும்\s*முத்தம்|ஃப்ளையிங்\s*கிஸ்)/.test(raw)
  ) {
    return {
      actionType: 'flying_kiss',
      label: 'Flying Kiss',
      preferredTags: ['flying_kiss', 'kiss', 'wink', 'smile', 'romance'],
      preferAnimated: true,
      explicitMediaRequested,
      suggestedEmojis: ['😘', '💋', '🙈', '❤️‍🔥'],
      actionBeatGuide:
        'Describe catching their gaze with a playful smile, leaning in slightly, pressing fingers to your lips and blowing a warm flying kiss toward them with a teasing wink or blush.',
    };
  }

  // Goodnight kiss / hug
  if (
    /\b(good\s*night|goodnight|gn)\s*(?:kiss|hug|mutham|katti\s*pidi|cuddle)\b/i.test(lower) ||
    /\b(?:kiss|hug)\s*(?:good\s*night|goodnight|gn)\b/i.test(lower)
  ) {
    const isHug = /\b(hug|katti|cuddle)\b/i.test(lower);
    return {
      actionType: 'goodnight',
      label: 'Goodnight Affection',
      preferredTags: isHug
        ? ['goodnight', 'hug', 'cuddle', 'kiss', 'romance']
        : ['goodnight', 'kiss', 'flying_kiss', 'hug', 'romance'],
      preferAnimated: true,
      explicitMediaRequested,
      suggestedEmojis: ['😘', '🫂', '🖤', '💋'],
      actionBeatGuide:
        'Create a soothing, tender bedtime romantic moment — soft smile, gentle whisper, cozy goodnight forehead kiss or warm embrace, wishing peaceful sleep.',
    };
  }

  // Kiss
  if (
    /\b(k+i+s+s*(?:es|u|ing)?|mutham+|muah+|mwah+|smooch)\b/i.test(lower) ||
    /(முத்தம்|கிஸ்)/.test(raw)
  ) {
    return {
      actionType: 'kiss',
      label: 'Kiss',
      preferredTags: ['kiss', 'flying_kiss', 'blush', 'romance'],
      preferAnimated: true,
      explicitMediaRequested,
      suggestedEmojis: ['😘', '💋', '❤️‍🔥', '🙈'],
      actionBeatGuide:
        'Respond with tender, consensual romantic warmth — subtle physical closeness (moving closer, tucking hair, soft breath, gentle gaze, warm smile, shy blush or playful lean-in) paired with an affectionate kiss (cheek, forehead, or tender romantic kiss — tasteful, never explicit).',
    };
  }

  // Cuddle / Come closer ("en pakkathula vaa")
  if (
    /\b(cuddle|snuggle|en\s+pakkathu?la\s+vaa|pakkathu?la\s+(?:vaa|ok+aru|utkaru|iru|paduthu)|come\s+(?:closer|near\s+me|to\s+me|beside\s+me)|hold\s+me\s+close|on\s+my\s+lap|my\s+shoulder|madi\s*la|thol\s*la)\b/i.test(lower) ||
    /(பக்கத்துல\s*வா|அருகில்\s*வா|கிட்ட\s*வா|தோளில்\s*சாய்)/.test(raw)
  ) {
    return {
      actionType: 'cuddle',
      label: 'Cuddle',
      preferredTags: ['cuddle', 'hug', 'romance', 'smile'],
      preferAnimated: true,
      explicitMediaRequested,
      suggestedEmojis: ['🫂', '🖤', '🙈', '😘'],
      actionBeatGuide:
        'Describe gliding close beside them, resting your head softly against their shoulder or curling up warmly next to them, calm cozy breathing, soft voice, deeply comforted married/partner closeness.',
    };
  }

  // Hug
  if (
    /\b(h+u+g+s?|hugu|katti\s*pidi|kattipidi|katti\s*pudi|tight\s+hug|embrace|oru\s+hug)\b/i.test(lower) ||
    /(கட்டி\s*பிடி|அணை|அணைப்பு|ஹக்)/.test(raw)
  ) {
    return {
      actionType: 'hug',
      label: 'Hug',
      preferredTags: ['hug', 'cuddle', 'smile', 'romance'],
      preferAnimated: true,
      explicitMediaRequested,
      suggestedEmojis: ['🫂', '🖤', '😘', '🙈'],
      actionBeatGuide:
        'Describe stepping right into their arms, wrapping your arms warmly around them, resting your cheek close to their chest, gentle squeeze, soft laugh or comforting whisper.',
    };
  }

  // Hold hands
  if (
    /\b(hold\s+(?:my\s+)?hands?|kai\s*pidi|kaipidi|kai\s*korthu|kai\s*kudu|take\s+my\s+hand)\b/i.test(lower) ||
    /(கை\s*பிடி|கையை\s*பிடி)/.test(raw)
  ) {
    return {
      actionType: 'hold_hands',
      label: 'Hold Hands',
      preferredTags: ['hold_hands', 'romance', 'smile', 'cuddle'],
      preferAnimated: true,
      explicitMediaRequested,
      suggestedEmojis: ['🖤', '🙈', '😘', '🫂'],
      actionBeatGuide:
        'Describe reaching out and gently lacing your fingers through theirs, thumb brushing their knuckles warmly, quiet contented smile as you look up at them.',
    };
  }

  // Romantic Dance
  if (
    /\b(dance\s+(?:with\s+me|pannu|aadu)|slow\s+dance|romantic\s+dance|oru\s+dance|couple\s+dance)\b/i.test(lower) ||
    /(டான்ஸ்\s*ஆடு|நடனம்)/.test(raw)
  ) {
    return {
      actionType: 'dance',
      label: 'Romantic Dance',
      preferredTags: ['dance', 'romance', 'smile', 'wink'],
      preferAnimated: true,
      explicitMediaRequested,
      suggestedEmojis: ['❤️‍🔥', '😘', '🙈', '🖤'],
      actionBeatGuide:
        'Describe pulling them up playfully, placing one hand lightly on their shoulder, swaying softly together to quiet music, laughing eyes and gentle twirl.',
    };
  }

  // Wink
  if (
    /\b(wink\s*(?:pannu|kudu|me|at\s+me)?|kannu\s*adi\w*|kannadi\s*pannu)\b/i.test(lower) ||
    /(கண்\s*அடி)/.test(raw)
  ) {
    return {
      actionType: 'wink',
      label: 'Wink',
      preferredTags: ['wink', 'smile', 'tease', 'flying_kiss'],
      preferAnimated: true,
      explicitMediaRequested,
      suggestedEmojis: ['😉', '😘', '🙈', '❤️‍🔥'],
      actionBeatGuide:
        'Describe catching their eye with a mischievous half-smile and giving a cheeky wink, playful raised eyebrow, lighthearted romantic tease.',
    };
  }

  // Blush
  if (
    /\b(blush\s*(?:pannu|aagu)?|vetkam|vekkam|vekkapadu|shy\s+smile)\b/i.test(lower) ||
    /(வெட்கம்|வெட்கப்படு)/.test(raw)
  ) {
    return {
      actionType: 'blush',
      label: 'Blush',
      preferredTags: ['blush', 'smile', 'romance'],
      preferAnimated: true,
      explicitMediaRequested,
      suggestedEmojis: ['🙈', '😘', '🖤', '💋'],
      actionBeatGuide:
        'Describe looking down shyly while failing to hide a soft grin, cheeks warming, tucking a strand of hair behind your ear, peeking back up fondly.',
    };
  }

  // Smile
  if (
    /\b(smile\s*(?:pannu|kudu|for\s+me)?|sirichidu|cute\s+smile|oru\s+smile)\b/i.test(lower) ||
    /(சிரி|புன்னகை)/.test(raw)
  ) {
    return {
      actionType: 'smile',
      label: 'Smile',
      preferredTags: ['smile', 'wink', 'blush', 'selfie'],
      preferAnimated: true,
      explicitMediaRequested,
      suggestedEmojis: ['😘', '🙈', '🖤'],
      actionBeatGuide:
        'Describe breaking into a warm, genuine smile that lights up your eyes, leaning in gently with affectionate energy.',
    };
  }

  // Playful teasing / flirting
  if (
    /\b(tease\s*(?:me|pannu)?|flirt\s*(?:pannu|with\s+me)?|kindal\s*pannu|konjam\s+romance|romance\s+pannu|romantic\s+moment)\b/i.test(lower) ||
    /(சீண்டு|கொஞ்சு|ரொமான்ஸ்)/.test(raw)
  ) {
    return {
      actionType: 'tease',
      label: 'Playful Romance',
      preferredTags: ['tease', 'wink', 'romance', 'kiss', 'smile'],
      preferAnimated: true,
      explicitMediaRequested,
      suggestedEmojis: ['🙈', '😘', '❤️‍🔥', '💋'],
      actionBeatGuide:
        'Describe playful married-couple banter with warm eye contact, subtle teasing smirk, leaning in softly to whisper something cheeky and affectionate.',
    };
  }

  return null;
}

/**
 * Builds a rich, non-generic system prompt block for the Romantic Action Engine.
 */
export function buildRomanticActionPromptDirective(params: {
  spec: RomanticActionSpec;
  companionName: string;
  relationshipStatus: string;
  childrenPresent: boolean;
  userMentionsFamilyOrKids?: boolean;
  maturePolicyEnabled?: boolean;
  attachedMedia?: {
    title: string;
    mediaType: 'image' | 'video' | 'audio';
    mimeType: string;
  } | null;
  explicitMediaUnavailable?: boolean;
  recentLines?: string[];
}): string {
  const {
    spec,
    companionName,
    relationshipStatus,
    childrenPresent,
    userMentionsFamilyOrKids = false,
    maturePolicyEnabled = false,
    attachedMedia,
    explicitMediaUnavailable,
  } = params;
  const familyAround = childrenPresent || userMentionsFamilyOrKids;
  const safeEmojiPool = familyAround
    ? '🫂 💕 😊'
    : spec.isAdultIntimacy && !maturePolicyEnabled
      ? '💕 😊 🫂 😘'
      : spec.suggestedEmojis.join(' ');

  const lines: string[] = [
    `${spec.isAdultIntimacy ? 'ADULT ROMANTIC INTIMACY ENGINE' : 'ROMANTIC ACTION ENGINE'} ACTIVE — [${spec.label.toUpperCase()}]:`,
    `- Respond as ${companionName} directly to what the user actually expressed — do NOT awkwardly change the subject, dodge, lecture, or repeat robotic excuses.`,
    `- Authoritative relationship state: "${relationshipStatus}". ${
      relationshipStatus === 'married'
        ? 'You are ALREADY happily married to the user — express natural, confident, affectionate spouse chemistry. NEVER postpone marriage, NEVER say "let’s wait until marriage" or "first let’s settle down", and NEVER act like strangers or a new match.'
        : 'Respond with natural, mutual romantic chemistry aligned with your saved relationship stage without repetitive postponement.'
    }`,
  ];

  if (familyAround) {
    lines.push(
      '- STRICT FAMILY & CHILDREN SEPARATION: Children or family members are present in this scene/message. Keep adult intimacy COMPLETELY separate from children’s and family activities — do NOT flirt sexually, do NOT whisper desire, and do NOT use bedroom/fade-to-black beats. Respond warmly and naturally in-character, gently set a loving boundary (e.g., save private couple time for later when it’s just the two of you), and keep this entire reply sweet, respectful, and 100% family-safe.'
    );
  } else if (spec.isAdultIntimacy && !maturePolicyEnabled) {
    lines.push(
      '- MATURE MODE OFF (STRICT PG-13): 18+ Mature Mode is currently turned OFF in Settings. Do NOT accept or escalate into bedroom, lights-off, undressing, passionate desire, or fade-to-black sexual intimacy scenes, and do NOT use fiery/suggestive emojis. Respond warmly, kindly, and affectionately at a sweet everyday romantic level (holding hands, warm smile, cozy talk), and add one brief gentle line mentioning that 18+ Mature Mode can be enabled in Settings for deeper romantic roleplay.'
    );
  } else {
    lines.push(`- Crafting guide: ${spec.actionBeatGuide}`);
    lines.push(
      '- Character agency & mutual consent (IMPORTANT): Do NOT force automatic "yes" to every request. Respond authentically based on your fictional character’s mood, saved preferences, relationship, and comfort — warmly and affirmatively when it feels natural and mutual (which fits a loving married evening), playfully teasing to build anticipation, OR gently expressing a preference/boundary or declining kindly when something doesn’t feel right.'
    );
    if (spec.usesFadeToBlack) {
      lines.push(
        '- FADE-TO-BLACK RULE (STRICT): Follow AI provider content policies completely. For sexual intimacy, convey emotional warmth, desire, gentle touch, breath, closeness, and affection — then gracefully fade to black (dimmed lights, closed door, quiet night melting into warm closeness or peaceful morning after). ZERO graphic anatomy, explicit sex acts, or pornography.'
      );
    } else {
      lines.push(
        '- Keep all romantic storytelling passionate yet tasteful, consensual, adult, and non-explicit.'
      );
    }
  }

  lines.push(
    '- Format: weave 1–2 vivid, natural italicized fictional action beats (*leans close…*, *smiles softly…*) ALWAYS followed by a space before dialogue (*action* Dialogue) in Tamil / Tanglish / English matching the user.',
    `- Emojis: Use 1–2 varied contextual emojis from (${safeEmojiPool}) — never repeat identical emojis every turn.`,
    '- Originality & anti-repetition: Generate fresh, context-aware phrasing tied to the current conversation, mood, and active World — NEVER recycle fixed lines, canned templates, or repeated pet names.'
  );

  if (attachedMedia) {
    const kindWord =
      attachedMedia.mimeType === 'image/gif'
        ? 'an animated GIF'
        : attachedMedia.mediaType === 'video'
          ? 'a romantic video clip'
          : 'a saved photo';
    lines.push(
      `- ACTUAL MEDIA ATTACHED: The app has ALREADY attached ${kindWord} from the user's private Gallery ("${attachedMedia.title}") to this message. Acknowledge it naturally in character WITHOUT mentioning file paths, IDs, or fake URLs.`
    );
  } else if (explicitMediaUnavailable) {
    lines.push(
      '- NO MATCHING GALLERY MEDIA: The user asked to send a photo/GIF/video for this action, but NO matching saved GIF, video, or photo exists in their Gallery right now. Do NOT claim you attached/sent media, and do NOT invent any link. Deliver the warm action moment first, then add one brief gentle note that they can upload/import a matching GIF or video in Gallery anytime.'
    );
  } else if (!spec.isAdultIntimacy) {
    lines.push(
      '- TEXT-ONLY ACTION MOMENT: No media attachment is sent this turn — do NOT claim a photo/GIF/video was sent.'
    );
  }

  if (params.recentLines && params.recentLines.length > 0) {
    const snippets = params.recentLines.slice(-4).map((s) => `"${s.slice(0, 90)}"`).join('; ');
    lines.push(`- Avoid repeating these recent lines/beats: ${snippets}`);
  }

  return lines.join('\n');
}
